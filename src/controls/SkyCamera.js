import * as THREE from 'three';
import { clamp, damp, dampAngle, shortestAngleDiff } from '../core/MathUtils.js';

/**
 * Câmera em terceira pessoa inspirada em Sky: Children of the Light.
 * - Permite olhar livremente de -56° (olhando bem para cima, céu/estrelas/copas)
 *   até +78° (olhando quase de cima para baixo)
 * - Spring-arm inteligente: ao inclinar para olhar para cima, a câmera desliza
 *   suavemente para mais perto do personagem antes de encostar no chão, preservando
 *   totalmente o ângulo de visão para cima sem nunca atravessar o terreno!
 * - Inércia delicada, auto-acompanhamento gentil e FOV dinâmico.
 */
export class SkyCamera {
  constructor(camera) {
    this.camera = camera;

    this.yaw = 0;
    this.pitch = 0.24;
    this.yawVelocity = 0;
    this.pitchVelocity = 0;

    // Limites amplos e confortáveis de inclinação vertical
    this.minPitch = -0.98; // ~ -56° (olhando bem para cima!)
    this.maxPitch = 1.36;  // ~ +78° (olhando quase reto para baixo!)

    this.targetDistance = 6.1;
    this.currentDistance = 6.1;
    this.minDistance = 1.35;
    this.minManualDistance = 3.5;
    this.maxDistance = 9.5;

    this.targetOffset = new THREE.Vector3(0, 1.48, 0);
    this.currentLookAt = new THREE.Vector3(0, 1.48, 0);
    this.currentPosition = new THREE.Vector3(0, 3.0, 6.2);

    this.landingDip = 0;
    this.landingDipVel = 0;
    this.timeSinceManualOrbit = 5;

    this.baseFov = 54;
    this.currentFov = 54;
  }

  snapBehind(targetPosition, facingYaw, distance = 6.1) {
    this.yaw = facingYaw + Math.PI;
    this.pitch = 0.22;
    this.yawVelocity = 0;
    this.pitchVelocity = 0;
    this.targetDistance = distance;
    this.currentDistance = distance;

    const lookTarget = new THREE.Vector3(
      targetPosition.x,
      targetPosition.y + this.targetOffset.y,
      targetPosition.z
    );
    this.currentLookAt.copy(lookTarget);

    const dir = this._computeSphericalDir(this.yaw, this.pitch);
    this.currentPosition.copy(lookTarget).addScaledVector(dir, this.currentDistance);
    this.camera.position.copy(this.currentPosition);
    this.camera.lookAt(this.currentLookAt);
  }

  triggerLandingImpulse(impactSpeed) {
    const strength = clamp(impactSpeed / 15, 0, 0.32);
    this.landingDipVel -= strength * 2.4;
  }

  getForwardXZ(out = new THREE.Vector3()) {
    out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).normalize();
    return out;
  }

  getRightXZ(out = new THREE.Vector3()) {
    out.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).normalize();
    return out;
  }

  _computeSphericalDir(yaw, pitch) {
    const cosPitch = Math.cos(pitch);
    return new THREE.Vector3(
      Math.sin(yaw) * cosPitch,
      Math.sin(pitch),
      Math.cos(yaw) * cosPitch
    );
  }

  /**
   * Calcula a distância máxima livre ao longo do raio da câmera sem atravessar o terreno/água.
   * Quando o jogador olha para cima (pitch < 0), o braço da câmera encurta suavemente
   * aproximando-se do personagem em vez de achatar o ângulo contra o chão!
   */
  _computeClearDistance(lookAt, dir, desiredDist, physicsWorld, playerY) {
    if (!physicsWorld) return desiredDist;

    let maxSafeDist = desiredDist;
    const samples = 10;
    const clearance = 0.34;

    for (let i = 1; i <= samples; i++) {
      const frac = i / samples;
      const d = desiredDist * frac;
      const sx = lookAt.x + dir.x * d;
      const sy = lookAt.y + dir.y * d;
      const sz = lookAt.z + dir.z * d;

      const groundY = physicsWorld.getGroundHeight(sx, sz, playerY + 1.0);
      const waterY = physicsWorld.getWaterHeight(sx, sz, 0);
      const floorY = waterY !== null ? Math.max(groundY, waterY - 0.1) : groundY;
      const minAllowedY = floorY + clearance;

      if (sy < minAllowedY) {
        if (dir.y < -0.04) {
          // Resolve exatamente onde o raio encontraria minAllowedY
          const exactDist = (minAllowedY - lookAt.y) / dir.y;
          maxSafeDist = Math.min(maxSafeDist, Math.max(this.minDistance, exactDist));
        } else {
          // Terreno sobe atrás do jogador mesmo em pitch neutro
          maxSafeDist = Math.min(maxSafeDist, Math.max(this.minDistance, d * 0.78));
        }
        break;
      }
    }

    return clamp(maxSafeDist, this.minDistance, desiredDist);
  }

  update(dt, playerState, frameInput, physicsWorld, portalProximity = 0) {
    // 1. Rotação manual com resposta suave e ampla amplitude vertical
    const hasLookInput = Math.abs(frameInput.lookDeltaX) > 1e-5 || Math.abs(frameInput.lookDeltaY) > 1e-5;
    if (hasLookInput) {
      this.yawVelocity = (-frameInput.lookDeltaX / Math.max(dt, 0.008)) * 0.42;
      this.pitchVelocity = (frameInput.lookDeltaY / Math.max(dt, 0.008)) * 0.4;
      this.yaw -= frameInput.lookDeltaX;
      this.pitch = clamp(this.pitch + frameInput.lookDeltaY, this.minPitch, this.maxPitch);
      this.timeSinceManualOrbit = 0;
    } else {
      this.timeSinceManualOrbit += dt;
      this.yaw += this.yawVelocity * dt;
      this.pitch = clamp(this.pitch + this.pitchVelocity * dt, this.minPitch, this.maxPitch);
      this.yawVelocity = damp(this.yawVelocity, 0, 10, dt);
      this.pitchVelocity = damp(this.pitchVelocity, 0, 10, dt);

      if (this.timeSinceManualOrbit > 1.5 && playerState.horizontalSpeed > 1.2) {
        const behindYaw = playerState.facingYaw + Math.PI;
        const diff = shortestAngleDiff(this.yaw, behindYaw);
        if (Math.abs(diff) < Math.PI * 0.72) {
          this.yaw = dampAngle(this.yaw, behindYaw, 0.62, dt);
        }
      }
    }

    if (Math.abs(frameInput.zoomDelta) > 1e-5) {
      this.targetDistance = clamp(
        this.targetDistance + frameInput.zoomDelta,
        this.minManualDistance,
        this.maxDistance
      );
    }

    // 2. Mola de impacto de aterrissagem
    const springK = 85;
    const dampingC = 14;
    const acc = -springK * this.landingDip - dampingC * this.landingDipVel;
    this.landingDipVel += acc * dt;
    this.landingDip += this.landingDipVel * dt;

    // 3. Foco inteligente: ao olhar muito para cima, eleva levemente o foco para abrir o céu;
    //    ao olhar de cima para baixo, centraliza bem o personagem no enquadramento
    const lookUpFactor = clamp(-this.pitch / Math.abs(this.minPitch), 0, 1);
    const lookDownFactor = clamp((this.pitch - 0.55) / (this.maxPitch - 0.55), 0, 1);
    const dynamicFocusY = this.targetOffset.y + lookUpFactor * 0.42 - lookDownFactor * 0.25;

    const lookAheadScale = 0.2 * (1 - lookUpFactor * 0.6);
    const desiredLookAt = new THREE.Vector3(
      playerState.position.x + playerState.velocity.x * lookAheadScale,
      playerState.position.y + dynamicFocusY + this.landingDip,
      playerState.position.z + playerState.velocity.z * lookAheadScale
    );

    this.currentLookAt.x = damp(this.currentLookAt.x, desiredLookAt.x, 11.5, dt);
    this.currentLookAt.y = damp(this.currentLookAt.y, desiredLookAt.y, 9.5, dt);
    this.currentLookAt.z = damp(this.currentLookAt.z, desiredLookAt.z, 11.5, dt);

    // 4. Distância dinâmica + encurtamento suave ao olhar para cima/baixo + spring-arm anticolisão
    const speedRatio = clamp(playerState.horizontalSpeed / 7.2, 0, 1);
    const baseDesiredDist =
      this.targetDistance +
      speedRatio * 0.5 +
      (playerState.isGliding ? 0.85 : 0) -
      portalProximity * 0.7 -
      lookUpFactor * 1.45 - // aproxima intencionalmente ao olhar para cima (sensação cinematográfica Sky)
      lookDownFactor * 0.65;

    const dir = this._computeSphericalDir(this.yaw, this.pitch);
    const clearDist = this._computeClearDistance(
      this.currentLookAt,
      dir,
      Math.max(this.minDistance, baseDesiredDist),
      physicsWorld,
      playerState.position.y
    );

    // Aproxima rápido se houver chão atrás (para nunca atravessar), e volta suavemente ao afastar
    const distLambda = clearDist < this.currentDistance ? 16.0 : 5.5;
    this.currentDistance = damp(this.currentDistance, clearDist, distLambda, dt);

    const desiredCamPos = this.currentLookAt.clone().addScaledVector(dir, this.currentDistance);

    // Guarda final absoluta de segurança (caso terreno mude abruptamente)
    if (physicsWorld) {
      const groundAtCam = physicsWorld.getGroundHeight(desiredCamPos.x, desiredCamPos.z, playerState.position.y + 1.0);
      const minSafeY = groundAtCam + 0.28;
      if (desiredCamPos.y < minSafeY) {
        desiredCamPos.y = minSafeY;
      }
    }

    // Interpola posição mantendo a nitidez do ângulo vertical
    this.currentPosition.x = damp(this.currentPosition.x, desiredCamPos.x, 15, dt);
    this.currentPosition.y = damp(this.currentPosition.y, desiredCamPos.y, 15, dt);
    this.currentPosition.z = damp(this.currentPosition.z, desiredCamPos.z, 15, dt);

    // FOV abre levemente ao olhar para o céu amplo ou correr/planar
    const desiredFov =
      this.baseFov +
      speedRatio * 5.5 +
      (playerState.isGliding ? 4.5 : 0) +
      lookUpFactor * 5.0 -
      portalProximity * 2.5;
    this.currentFov = damp(this.currentFov, desiredFov, 4.5, dt);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.02) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    this.camera.position.copy(this.currentPosition);
    this.camera.lookAt(this.currentLookAt);
  }
}
