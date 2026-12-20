import * as THREE from 'three';
import { clamp, damp, dampAngle, shortestAngleDiff } from '../core/MathUtils.js';

/**
 * Controlador de Física do Personagem (timestep fixo 120Hz).
 * Inclui:
 * - Locomoção terrestre orgânica (aceleração, tração, banking em curvas, degraus)
 * - Pulo variável, coyote time, jump buffer e planagem suave estilo Sky
 * - Física real de água: arrasto hidrodinâmico proporcional à profundidade no raso,
 *   empuxo de Arquimedes acompanhando as ondas vivas e nado fluido em águas fundas!
 */
export class CharacterPhysics {
  constructor(callbacks = {}) {
    this.FIXED_DT = 1 / 120;
    this.accumulator = 0;

    // Dimensões da cápsula
    this.radius = 0.38;
    this.height = 1.65;
    this.maxStepHeight = 0.42;

    // Parâmetros terrestres
    this.maxRunSpeed = 7.2;
    this.maxSwimSpeed = 4.45;
    this.groundAccel = 26.0;
    this.groundDecel = 19.5;
    this.airAccel = 11.5;
    this.airDrag = 1.8;
    this.glideHorizontalBoost = 1.15;

    // Pulo e gravidade
    this.jumpSpeed = 9.2;
    this.waterJumpSpeed = 7.35;
    this.gravityUp = -21.5;
    this.gravityDown = -27.5;
    this.glideMaxFallSpeed = -2.45;
    this.coyoteDuration = 0.13;
    this.jumpBufferDuration = 0.13;

    // Estado cinemático principal
    this.position = new THREE.Vector3(0, 0, 8);
    this.prevPosition = new THREE.Vector3(0, 0, 8);
    this.velocity = new THREE.Vector3(0, 0, 0);
    this.facingYaw = Math.PI;

    // Estado físico secundário
    this.isGrounded = true;
    this.isGliding = false;
    this.isInWater = false;
    this.isSwimming = false;
    this.waterDepth = 0;
    this.waterSurfaceY = -999;

    this.horizontalSpeed = 0;
    this.speedRatio = 0;
    this.groundHeight = 0;
    this.groundNormal = new THREE.Vector3(0, 1, 0);

    // Inclinações físicas e squash-and-stretch
    this.leanRoll = 0;
    this.leanPitch = 0;
    this.turnAngularVel = 0;
    this.squash = 0;
    this.squashVel = 0;

    // Timers
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.airTime = 0;
    this.stridePhase = 0;
    this.swimPhase = 0;
    this.lastStepSign = 1;
    this.waterRippleTimer = 0;

    // Callbacks
    this.onJump = callbacks.onJump || null;
    this.onLand = callbacks.onLand || null;
    this.onFootstep = callbacks.onFootstep || null;
    this.onWaterSplash = callbacks.onWaterSplash || null;

    this.controlsLocked = false;
    this.autoWalkVector = new THREE.Vector3();
    this._elapsedTime = 0;
  }

  teleport(position, facingYaw, preserveVelocity = null) {
    this.position.copy(position);
    this.prevPosition.copy(position);
    this.facingYaw = facingYaw;
    if (preserveVelocity) {
      this.velocity.copy(preserveVelocity);
    } else {
      this.velocity.set(0, 0, 0);
    }
    this.isGrounded = true;
    this.isGliding = false;
    this.isInWater = false;
    this.isSwimming = false;
    this.waterDepth = 0;
    this.coyoteTimer = this.coyoteDuration;
    this.jumpBufferTimer = 0;
    this.leanRoll = 0;
    this.leanPitch = 0;
    this.squash = 0;
    this.squashVel = 0;
    this.accumulator = 0;
  }

  update(frameDt, moveInput, camForwardXZ, camRightXZ, jumpPressed, jumpHeld, physicsWorld, elapsedTime = 0) {
    const dt = Math.min(frameDt, 0.05);
    this.prevPosition.copy(this.position);
    this._elapsedTime = elapsedTime;

    if (jumpPressed && !this.controlsLocked) {
      this.jumpBufferTimer = this.jumpBufferDuration;
    }

    this.accumulator += dt;
    let steps = 0;
    const maxSteps = 8;

    while (this.accumulator >= this.FIXED_DT && steps < maxSteps) {
      this._stepPhysics(
        this.FIXED_DT,
        moveInput,
        camForwardXZ,
        camRightXZ,
        jumpHeld,
        physicsWorld
      );
      this.accumulator -= this.FIXED_DT;
      steps++;
    }

    if (!Number.isFinite(this.position.x) || !Number.isFinite(this.position.y) || !Number.isFinite(this.position.z)) {
      this.teleport(new THREE.Vector3(0, 0, 6), Math.PI);
    }
  }

  _stepPhysics(dt, moveInput, camForwardXZ, camRightXZ, jumpHeld, physicsWorld) {
    // 1. Direção desejada no plano XZ
    let wishX = 0;
    let wishZ = 0;
    let inputMag = 0;

    if (this.controlsLocked) {
      wishX = this.autoWalkVector.x;
      wishZ = this.autoWalkVector.z;
      inputMag = Math.min(1, Math.hypot(wishX, wishZ));
    } else {
      const mx = moveInput.x;
      const my = moveInput.y;
      inputMag = clamp(Math.hypot(mx, my), 0, 1);
      if (inputMag > 0.001) {
        const dirX = camRightXZ.x * mx + camForwardXZ.x * my;
        const dirZ = camRightXZ.z * mx + camForwardXZ.z * my;
        const len = Math.hypot(dirX, dirZ) || 1;
        wishX = (dirX / len) * inputMag;
        wishZ = (dirZ / len) * inputMag;
      }
    }

    // 2. Consulta à superfície da água viva (se o mapa tiver oceano/lago)
    const waterY = physicsWorld ? physicsWorld.getWaterHeight(this.position.x, this.position.z, this._elapsedTime) : null;
    const wasInWater = this.isInWater;

    if (waterY !== null) {
      this.waterSurfaceY = waterY;
      this.waterDepth = Math.max(0, waterY - this.position.y);
      this.isInWater = this.waterDepth > 0.06;
    } else {
      this.waterSurfaceY = -999;
      this.waterDepth = 0;
      this.isInWater = false;
    }

    // Splash ao mergulhar / entrar na água vindo de fora
    if (this.isInWater && !wasInWater) {
      const entryIntensity = clamp(Math.abs(this.velocity.y) / 9 + this.horizontalSpeed / 8, 0.25, 1.0);
      this.onWaterSplash?.(
        new THREE.Vector3(this.position.x, this.waterSurfaceY, this.position.z),
        entryIntensity
      );
      // Amortecimento suave ao cair na água (evita bater duro no fundo)
      if (this.velocity.y < -3.0) {
        this.velocity.y *= 0.48;
      }
    }

    // Histerese suave entre caminhar no raso e nadar/flutuar em águas fundas
    const swimEnterDepth = 0.94;
    const swimExitDepth = 0.78;
    const groundYNow = physicsWorld ? physicsWorld.getGroundHeight(this.position.x, this.position.z) : 0;
    const waterOverGround = waterY !== null ? waterY - groundYNow : 0;

    if (this.isInWater && (this.waterDepth > swimEnterDepth || (this.isSwimming && waterOverGround > swimExitDepth))) {
      this.isSwimming = true;
      this.isGrounded = false;
      this.isGliding = false;
    } else {
      this.isSwimming = false;
    }

    // 3. Timers de Coyote Time e Jump Buffer
    if (this.isGrounded) {
      this.coyoteTimer = this.coyoteDuration;
      this.airTime = 0;
      this.isGliding = false;
    } else if (this.isSwimming) {
      this.coyoteTimer = 0.08;
      this.airTime = 0;
      this.isGliding = false;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
      this.airTime += dt;
    }

    if (this.jumpBufferTimer > 0) {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
    }

    // 4. Pulo terrestre ou salto para fora d'água (dolphin hop)
    if (!this.controlsLocked && this.jumpBufferTimer > 0) {
      if (this.isSwimming) {
        this.velocity.y = this.waterJumpSpeed;
        this.isSwimming = false;
        this.isGrounded = false;
        this.jumpBufferTimer = 0;
        this.squashVel += 2.6;
        this.onJump?.();
        this.onWaterSplash?.(
          new THREE.Vector3(this.position.x, this.waterSurfaceY, this.position.z),
          0.75
        );
      } else if (this.coyoteTimer > 0) {
        // Pular na água rasa perde um pouco de impulso pelo arrasto real
        const wadePenalty = this.isInWater ? clamp(1 - this.waterDepth * 0.22, 0.78, 1) : 1;
        this.velocity.y = this.jumpSpeed * wadePenalty;
        this.isGrounded = false;
        this.isGliding = false;
        this.coyoteTimer = 0;
        this.jumpBufferTimer = 0;
        this.squashVel += 3.2;
        this.onJump?.();
      }
    }

    // Altura variável do pulo
    if (!this.isGrounded && !this.isSwimming && this.velocity.y > 2.5 && !jumpHeld && !this.controlsLocked) {
      this.velocity.y += this.gravityUp * 1.45 * dt;
    }

    // Planagem suave estilo Sky
    const canGlide =
      !this.isGrounded &&
      !this.isSwimming &&
      !this.isInWater &&
      !this.controlsLocked &&
      jumpHeld &&
      this.velocity.y < -0.5 &&
      this.airTime > 0.18;
    this.isGliding = canGlide;

    // 5. Física Horizontal (Nado vs Água Rasa vs Terra vs Ar)
    if (this.isSwimming) {
      // Nado fluido com arrasto hidrodinâmico realista + empurrão sutil das ondas
      const targetVx = wishX * this.maxSwimSpeed;
      const targetVz = wishZ * this.maxSwimSpeed;
      const swimLambda = inputMag > 0.01 ? 5.2 : 3.2;
      this.velocity.x = damp(this.velocity.x, targetVx, swimLambda, dt);
      this.velocity.z = damp(this.velocity.z, targetVz, swimLambda, dt);

      // Empuxo de Arquimedes: mola amortecida mantém os ombros flutuando sobre a onda viva!
      const targetSwimY = this.waterSurfaceY - 1.02;
      const buoyancySpring = 26.0;
      const waterVerticalDrag = 5.4;
      const ay = (targetSwimY - this.position.y) * buoyancySpring - this.velocity.y * waterVerticalDrag;
      this.velocity.y += ay * dt;
      this.velocity.y = clamp(this.velocity.y, -5.5, 6.0);

      // Ondulações contínuas enquanto nada
      this.swimPhase += (2.4 + (this.horizontalSpeed / this.maxSwimSpeed) * 4.5) * dt;
      this.waterRippleTimer -= dt;
      if (this.waterRippleTimer <= 0) {
        this.waterRippleTimer = inputMag > 0.1 ? 0.34 : 0.72;
        this.onWaterSplash?.(
          new THREE.Vector3(this.position.x, this.waterSurfaceY, this.position.z),
          inputMag > 0.1 ? 0.42 : 0.18
        );
      }
    } else {
      // Arrasto realista na água rasa (tornozelo -> cintura reduz suavemente velocidade)
      const wadeFactor = this.isInWater ? clamp(1 - this.waterDepth * 0.42, 0.58, 1.0) : 1.0;
      const targetSpeed =
        this.maxRunSpeed * wadeFactor * (this.isGliding ? this.glideHorizontalBoost : 1.0);
      const targetVx = wishX * targetSpeed;
      const targetVz = wishZ * targetSpeed;

      if (this.isGrounded) {
        const hasInput = inputMag > 0.01;
        const currentDotWish = this.velocity.x * wishX + this.velocity.z * wishZ;
        const turningSharp = hasInput && currentDotWish < -0.2 && this.horizontalSpeed > 2.5;
        const accel = (hasInput ? (turningSharp ? this.groundAccel * 1.25 : this.groundAccel) : this.groundDecel) * wadeFactor;

        const dvx = targetVx - this.velocity.x;
        const dvz = targetVz - this.velocity.z;
        const dist = Math.hypot(dvx, dvz);
        const maxDelta = accel * dt;
        if (dist <= maxDelta) {
          this.velocity.x = targetVx;
          this.velocity.z = targetVz;
        } else {
          this.velocity.x += (dvx / dist) * maxDelta;
          this.velocity.z += (dvz / dist) * maxDelta;
        }

        if (this.groundNormal.y < 0.74) {
          this.velocity.x += this.groundNormal.x * 14 * dt;
          this.velocity.z += this.groundNormal.z * 14 * dt;
        }

        // Ondulações sutis ao caminhar dentro da água rasa
        if (this.isInWater && this.horizontalSpeed > 0.45) {
          this.waterRippleTimer -= dt;
          if (this.waterRippleTimer <= 0) {
            this.waterRippleTimer = 0.28;
            this.onWaterSplash?.(
              new THREE.Vector3(this.position.x, this.waterSurfaceY, this.position.z),
              clamp(this.speedRatio * 0.55, 0.2, 0.65)
            );
          }
        }
      } else {
        const airRate = this.isGliding ? this.airAccel * 1.35 : this.airAccel;
        if (inputMag > 0.01) {
          this.velocity.x = damp(this.velocity.x, targetVx, airRate * 0.42, dt);
          this.velocity.z = damp(this.velocity.z, targetVz, airRate * 0.42, dt);
        } else {
          this.velocity.x = damp(this.velocity.x, 0, this.airDrag, dt);
          this.velocity.z = damp(this.velocity.z, 0, this.airDrag, dt);
        }
      }

      // Gravidade normal ou planagem
      if (!this.isGrounded) {
        if (this.isGliding) {
          this.velocity.y = damp(this.velocity.y, this.glideMaxFallSpeed, 6.5, dt);
        } else {
          const g = this.velocity.y > 0 ? this.gravityUp : this.gravityDown;
          // Se atravessando água em queda livre, aplica arrasto vertical da água
          const waterDamp = this.isInWater ? 0.55 : 1.0;
          this.velocity.y += g * waterDamp * dt;
          if (this.velocity.y < -26) this.velocity.y = -26;
        }
      }
    }

    // Limite de segurança de velocidade horizontal
    const hSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (hSpeed > 18) {
      const scale = 18 / hSpeed;
      this.velocity.x *= scale;
      this.velocity.z *= scale;
    }

    // 6. Integração de Posição
    this.position.x += this.velocity.x * dt;
    this.position.y += this.velocity.y * dt;
    this.position.z += this.velocity.z * dt;

    // 7. Resolução de Colisões 3D
    if (physicsWorld) {
      physicsWorld.resolveCapsuleCollisions(this.position, this.velocity, this.radius, this.height, 3);
    }

    // 8. Terreno, Pedras Escaláveis, Píer e Aterrissagem
    const groundY = physicsWorld
      ? physicsWorld.getGroundHeight(this.position.x, this.position.z, this.position.y)
      : 0;
    this.groundHeight = groundY;
    if (physicsWorld) {
      physicsWorld.getGroundNormal(this.position.x, this.position.z, this.groundNormal, this.position.y);
    }

    if (this.isSwimming) {
      if (this.position.y < groundY) {
        this.position.y = groundY;
        if (this.velocity.y < 0) this.velocity.y = 0;
      }
    } else {
      const wasGrounded = this.isGrounded;
      const snapTolerance = wasGrounded ? 0.56 : 0.06;

      if (this.velocity.y <= 0 && this.position.y <= groundY + snapTolerance) {
        const impactSpeed = -this.velocity.y;
        if (this.position.y < groundY || (wasGrounded && this.position.y - groundY <= 0.56)) {
          if (wasGrounded && groundY > this.position.y && groundY - this.position.y <= 0.56) {
            this.position.y = damp(this.position.y, groundY, 26, dt);
          } else {
            this.position.y = groundY;
          }
          this.velocity.y = 0;
          this.isGrounded = true;

          if (!wasGrounded && impactSpeed > 1.8) {
            const compression = clamp(impactSpeed / 13, 0.12, 0.42);
            this.squashVel -= compression * 18;
            this.onLand?.(impactSpeed);
          }
        }
      } else if (this.position.y > groundY + snapTolerance) {
        this.isGrounded = false;
      }
    }

    // 9. Orientação, Banking e Inclinação
    this.horizontalSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    this.speedRatio = clamp(this.horizontalSpeed / this.maxRunSpeed, 0, 1);

    const prevYaw = this.facingYaw;
    if (this.horizontalSpeed > 0.25) {
      const targetYaw = Math.atan2(this.velocity.x, this.velocity.z);
      const turnLambda = this.isSwimming ? 7.0 : this.isGrounded ? 12.5 : 6.5;
      this.facingYaw = dampAngle(this.facingYaw, targetYaw, turnLambda, dt);
    }
    const rawAngVel = shortestAngleDiff(prevYaw, this.facingYaw) / dt;
    this.turnAngularVel = damp(this.turnAngularVel, clamp(rawAngVel, -8, 8), 12, dt);

    const targetRoll = clamp(-this.turnAngularVel * 0.065 * this.speedRatio, -0.28, 0.28);
    const targetPitch = this.isSwimming
      ? clamp(0.18 + (this.horizontalSpeed / this.maxSwimSpeed) * 0.36, 0.12, 0.56)
      : this.isGliding
        ? 0.34
        : clamp(this.speedRatio * 0.16, 0, 0.22);

    this.leanRoll = damp(this.leanRoll, targetRoll, 10, dt);
    this.leanPitch = damp(this.leanPitch, targetPitch, 8.5, dt);

    // 10. Mola de Squash-and-Stretch
    const squashK = 160;
    const squashC = 17;
    const squashAcc = -squashK * this.squash - squashC * this.squashVel;
    this.squashVel += squashAcc * dt;
    this.squash = clamp(this.squash + this.squashVel * dt, -0.22, 0.22);

    // 11. Passos terrestres sincronizados
    if (this.isGrounded && !this.isSwimming && this.horizontalSpeed > 0.45) {
      const stepFreq = 2.6 + this.speedRatio * 5.8;
      this.stridePhase += stepFreq * dt;
      const sinVal = Math.sin(this.stridePhase);
      const currentSign = sinVal >= 0 ? 1 : -1;
      if (currentSign !== this.lastStepSign) {
        this.lastStepSign = currentSign;
        this.onFootstep?.(this.speedRatio, currentSign);
      }
    } else if (!this.isGrounded) {
      this.stridePhase = damp(this.stridePhase, 0, 3, dt);
    }
  }
}
