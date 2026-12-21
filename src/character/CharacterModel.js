import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clamp, damp, dampAngle } from '../core/MathUtils.js';
import { CapePhysics } from './CapePhysics.js';

/**
 * Representação visual do personagem:
 * - Rig procedural gracioso estilo Sky (zero formas quadradas) com capa física Verlet
 * - Animações procedurais de andar, correr, pular, planar, nadar e beber água de coco!
 * - Suporte plug-and-play para modelo 3D externo em .GLB via GLTFLoader.
 */
export class CharacterModel {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.visualPivot = new THREE.Group();
    this.root.add(this.visualPivot);

    this.placeholderGroup = new THREE.Group();
    this.visualPivot.add(this.placeholderGroup);

    this.glbGroup = new THREE.Group();
    this.glbGroup.visible = false;
    this.visualPivot.add(this.glbGroup);
    this.usingGLB = false;
    this.mixer = null;
    this.glbActions = {};
    this.currentGlbAction = null;

    this.cape = new CapePhysics(7, 8);
    this.scene.add(this.cape.mesh);

    this.contactShadow = this._createContactShadow();
    this.scene.add(this.contactShadow);

    this.shoulderAnchor = new THREE.Object3D();
    this.handAttachPoint = new THREE.Object3D();
    this.glbTorchAnchor = new THREE.Object3D();
    this.glbTorchAnchor.position.set(0.32, 1.18, 0.36);
    this.visualPivot.add(this.glbTorchAnchor);

    // Estado da animação de beber água de coco e posse de tocha
    this.drinkTimer = 0;
    this.drinkDuration = 2.6;
    this.heldItem = null;
    this.onDrinkFinished = null;
    this.equippedTorch = null;
    this.hasTorch = false;
    this.onTorchChange = null;

    this._buildPlaceholderRig();
    this.scene.add(this.root);

    this.headYaw = 0;
    this.blinkTimer = 3.2;
    this.blinkProgress = 0;
  }

  _createContactShadow() {
    let tex = null;
    if (typeof document !== 'undefined') {
      const size = 128;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
      grad.addColorStop(0, 'rgba(30, 44, 72, 0.34)');
      grad.addColorStop(0.55, 'rgba(40, 58, 92, 0.14)');
      grad.addColorStop(1, 'rgba(40, 58, 92, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
      tex = new THREE.CanvasTexture(canvas);
    }

    const geo = new THREE.PlaneGeometry(1.35, 1.35);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: tex ? 1.0 : 0.18,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = 0.015;
    return mesh;
  }

  _buildPlaceholderRig() {
    const tunicMat = new THREE.MeshStandardMaterial({
      color: '#253147',
      roughness: 0.68,
      metalness: 0.06,
    });
    const creamMat = new THREE.MeshStandardMaterial({
      color: '#f5ede0',
      roughness: 0.42,
      metalness: 0.05,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: '#e5c17b',
      roughness: 0.32,
      metalness: 0.45,
      emissive: new THREE.Color('#7a5b24'),
      emissiveIntensity: 0.18,
    });
    const eyeMat = new THREE.MeshBasicMaterial({
      color: '#fff6d8',
    });

    this.hips = new THREE.Group();
    this.hips.position.y = 0.72;
    this.placeholderGroup.add(this.hips);

    const tunicPoints = [
      new THREE.Vector2(0.02, -0.34),
      new THREE.Vector2(0.29, -0.33),
      new THREE.Vector2(0.27, -0.18),
      new THREE.Vector2(0.21, 0.14),
      new THREE.Vector2(0.19, 0.36),
      new THREE.Vector2(0.13, 0.48),
      new THREE.Vector2(0.01, 0.49),
    ];
    const tunicMesh = new THREE.Mesh(new THREE.LatheGeometry(tunicPoints, 24), tunicMat);
    tunicMesh.castShadow = true;
    tunicMesh.receiveShadow = true;
    this.hips.add(tunicMesh);

    const collarMesh = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.036, 14, 28), goldMat);
    collarMesh.rotation.x = Math.PI / 2;
    collarMesh.position.y = 0.45;
    collarMesh.castShadow = true;
    this.hips.add(collarMesh);

    this.shoulderAnchor.position.set(0, 0.46, 0);
    this.hips.add(this.shoulderAnchor);

    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, 0.65, 0.01);
    this.hips.add(this.headGroup);

    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.205, 24, 20), tunicMat);
    headMesh.scale.set(0.95, 1.03, 1.0);
    headMesh.castShadow = true;
    this.headGroup.add(headMesh);

    const maskMesh = new THREE.Mesh(new THREE.SphereGeometry(0.188, 22, 18), creamMat);
    maskMesh.scale.set(0.86, 0.92, 0.68);
    maskMesh.position.set(0, -0.01, 0.095);
    this.headGroup.add(maskMesh);

    this.leftEye = new THREE.Mesh(new THREE.SphereGeometry(0.025, 12, 10), eyeMat);
    this.leftEye.scale.set(1.15, 0.78, 0.5);
    this.leftEye.position.set(-0.062, 0.01, 0.212);
    this.headGroup.add(this.leftEye);

    this.rightEye = new THREE.Mesh(new THREE.SphereGeometry(0.025, 12, 10), eyeMat);
    this.rightEye.scale.set(1.15, 0.78, 0.5);
    this.rightEye.position.set(0.062, 0.01, 0.212);
    this.headGroup.add(this.rightEye);

    const crestMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.026, 0), goldMat);
    crestMesh.scale.set(0.7, 1.35, 0.5);
    crestMesh.position.set(0, 0.095, 0.195);
    this.headGroup.add(crestMesh);

    const armGeo = new THREE.CapsuleGeometry(0.048, 0.34, 8, 14);
    this.leftArmPivot = new THREE.Group();
    this.leftArmPivot.position.set(-0.22, 0.39, 0);
    const leftArmMesh = new THREE.Mesh(armGeo, tunicMat);
    leftArmMesh.position.y = -0.18;
    leftArmMesh.castShadow = true;
    this.leftArmPivot.add(leftArmMesh);
    this.hips.add(this.leftArmPivot);

    this.rightArmPivot = new THREE.Group();
    this.rightArmPivot.position.set(0.22, 0.39, 0);
    const rightArmMesh = new THREE.Mesh(armGeo, tunicMat);
    rightArmMesh.position.y = -0.18;
    rightArmMesh.castShadow = true;
    this.rightArmPivot.add(rightArmMesh);
    this.handAttachPoint.position.set(0, -0.37, 0.06);
    this.rightArmPivot.add(this.handAttachPoint);
    this.hips.add(this.rightArmPivot);

    const legGeo = new THREE.CapsuleGeometry(0.056, 0.44, 8, 14);
    this.leftLegPivot = new THREE.Group();
    this.leftLegPivot.position.set(-0.105, -0.16, 0);
    const leftLegMesh = new THREE.Mesh(legGeo, tunicMat);
    leftLegMesh.position.y = -0.26;
    leftLegMesh.castShadow = true;
    this.leftLegPivot.add(leftLegMesh);
    this.hips.add(this.leftLegPivot);

    this.rightLegPivot = new THREE.Group();
    this.rightLegPivot.position.set(0.105, -0.16, 0);
    const rightLegMesh = new THREE.Mesh(legGeo, tunicMat);
    rightLegMesh.position.y = -0.26;
    rightLegMesh.castShadow = true;
    this.rightLegPivot.add(rightLegMesh);
    this.hips.add(this.rightLegPivot);
  }

  /**
   * Inicia a animação alegre de segurar e beber o coco com canudo!
   */
  startDrinkingItem(itemGroup, onFinished = null) {
    this.clearHeldItem();
    this.heldItem = itemGroup;
    this.onDrinkFinished = onFinished;
    this.drinkTimer = this.drinkDuration;

    if (itemGroup) {
      itemGroup.position.set(0, 0.03, 0.06);
      itemGroup.rotation.set(0.3, 0, 0);
      this.handAttachPoint.add(itemGroup);
    }
  }

  clearHeldItem() {
    if (this.heldItem && this.heldItem.parent === this.handAttachPoint) {
      this.handAttachPoint.remove(this.heldItem);
    }
    this.heldItem = null;
    this.drinkTimer = 0;
    this.onDrinkFinished = null;
    if (!this.hasTorch) {
      this.handAttachPoint.rotation.set(0, 0, 0);
    }
  }

  /**
   * Equipa a tocha coletável na mão direita do personagem, mantendo o braço erguido à frente
   * para iluminar os túneis da caverna mesmo correndo, pulando ou planando.
   */
  equipTorch(torchGroup) {
    if (!torchGroup) return;
    if (this.equippedTorch && this.equippedTorch !== torchGroup) {
      this.unequipTorch();
    }
    if (torchGroup.parent) {
      torchGroup.parent.remove(torchGroup);
    }

    const mount = this.usingGLB ? this.glbTorchAnchor : this.handAttachPoint;
    torchGroup.position.set(0, -0.02, 0.04);
    torchGroup.rotation.set(0, 0, 0);
    torchGroup.scale.setScalar(1);
    mount.add(torchGroup);

    this.equippedTorch = torchGroup;
    this.hasTorch = true;
    this.onTorchChange?.(true);
  }

  unequipTorch() {
    if (this.equippedTorch) {
      if (this.equippedTorch.parent) {
        this.equippedTorch.parent.remove(this.equippedTorch);
      }
      this.equippedTorch = null;
    }
    const hadTorch = this.hasTorch;
    this.hasTorch = false;
    this.handAttachPoint.rotation.set(0, 0, 0);
    if (hadTorch) {
      this.onTorchChange?.(false);
    }
  }

  async loadGLB(source) {
    const loader = new GLTFLoader();
    let url = source;
    let revoke = false;

    if (source instanceof File || source instanceof Blob) {
      url = URL.createObjectURL(source);
      revoke = true;
    }

    try {
      const gltf = await loader.loadAsync(url);

      while (this.glbGroup.children.length > 0) {
        this.glbGroup.remove(this.glbGroup.children[0]);
      }

      const model = gltf.scene;
      model.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
        }
      });

      const box = new THREE.Box3().setFromObject(model);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      const height = Math.max(size.y, 0.01);
      const scale = 1.65 / height;
      model.scale.setScalar(scale);
      model.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
      this.glbGroup.add(model);

      this.glbActions = {};
      this.currentGlbAction = null;
      if (gltf.animations && gltf.animations.length > 0) {
        this.mixer = new THREE.AnimationMixer(model);
        gltf.animations.forEach((clip) => {
          const name = clip.name.toLowerCase();
          const action = this.mixer.clipAction(clip);
          if (name.includes('idle')) this.glbActions.idle = action;
          else if (name.includes('run') || name.includes('sprint')) this.glbActions.run = action;
          else if (name.includes('walk')) this.glbActions.walk = action;
          else if (name.includes('jump')) this.glbActions.jump = action;
          else if (name.includes('fall') || name.includes('glide') || name.includes('swim')) {
            this.glbActions.fall = action;
          }
          if (!this.glbActions.idle) this.glbActions.idle = action;
        });
        this._switchGlbAction('idle');
      } else {
        this.mixer = null;
      }

      this.placeholderGroup.visible = false;
      this.cape.mesh.visible = false;
      this.glbGroup.visible = true;
      this.usingGLB = true;

      return { ok: true, animations: gltf.animations.map((a) => a.name) };
    } finally {
      if (revoke) URL.revokeObjectURL(url);
    }
  }

  restorePlaceholder() {
    this.usingGLB = false;
    this.glbGroup.visible = false;
    this.placeholderGroup.visible = true;
    this.cape.mesh.visible = true;
    this.resetCape();
  }

  _switchGlbAction(key) {
    if (!this.mixer) return;
    const next = this.glbActions[key] || this.glbActions.walk || this.glbActions.idle;
    if (!next || next === this.currentGlbAction) return;
    next.reset().fadeIn(0.18).play();
    if (this.currentGlbAction) {
      this.currentGlbAction.fadeOut(0.18);
    }
    this.currentGlbAction = next;
  }

  resetCape() {
    this.root.updateMatrixWorld(true);
    this.cape.resetAtShoulder(this.shoulderAnchor.matrixWorld);
  }

  update(dt, elapsedTime, physics, lookTargetWorld = null) {
    this.root.position.copy(physics.position);
    this.root.rotation.y = physics.facingYaw;

    this.visualPivot.rotation.z = physics.leanRoll;
    this.visualPivot.rotation.x = physics.leanPitch;

    const stretchY = 1 + physics.squash;
    const stretchXZ = 1 / Math.sqrt(Math.max(0.5, stretchY));
    this.visualPivot.scale.set(stretchXZ, stretchY, stretchXZ);

    // Sombra de contato (suaviza e some quando nadando em água funda)
    const heightAboveGround = Math.max(0, physics.position.y - physics.groundHeight);
    const shadowScale = clamp(1 - heightAboveGround * 0.14, 0.35, 1.0);
    this.contactShadow.position.set(
      physics.position.x,
      physics.groundHeight + 0.015,
      physics.position.z
    );
    this.contactShadow.scale.setScalar(shadowScale);
    this.contactShadow.material.opacity = physics.isSwimming
      ? 0.08
      : clamp(1 - heightAboveGround * 0.22, 0.15, 0.95);

    // Atualiza timer de beber água de coco
    const isDrinking = this.drinkTimer > 0;
    if (isDrinking) {
      this.drinkTimer -= dt;
      if (this.drinkTimer <= 0) {
        const doneCb = this.onDrinkFinished;
        this.clearHeldItem();
        doneCb?.();
      }
    }

    if (this.usingGLB) {
      if (this.equippedTorch && this.equippedTorch.parent !== this.glbTorchAnchor) {
        this.glbTorchAnchor.add(this.equippedTorch);
      }
      if (this.mixer) {
        if (physics.isSwimming) {
          this._switchGlbAction('fall');
        } else if (!physics.isGrounded) {
          this._switchGlbAction(physics.velocity.y > 0.5 ? 'jump' : 'fall');
        } else if (physics.speedRatio > 0.55) {
          this._switchGlbAction('run');
        } else if (physics.speedRatio > 0.08) {
          this._switchGlbAction('walk');
        } else {
          this._switchGlbAction('idle');
        }
        this.mixer.update(dt);
      }
      return;
    }

    const speed = physics.speedRatio;
    const phase = physics.stridePhase;
    const breath = Math.sin(elapsedTime * 2.3);

    if (physics.isSwimming) {
      // Nado fluido com braçadas e pernadas suaves na água
      const sp = physics.swimPhase;
      const moveScale = clamp(physics.horizontalSpeed / 3.5, 0.25, 1.0);
      this.hips.position.y = damp(this.hips.position.y, 0.72 + Math.sin(sp) * 0.035, 12, dt);
      this.leftArmPivot.rotation.x = damp(this.leftArmPivot.rotation.x, -0.85 + Math.cos(sp) * 0.55 * moveScale, 10, dt);
      this.rightArmPivot.rotation.x = damp(this.rightArmPivot.rotation.x, -0.85 - Math.cos(sp) * 0.55 * moveScale, 10, dt);
      this.leftArmPivot.rotation.z = damp(this.leftArmPivot.rotation.z, 0.55 + Math.sin(sp) * 0.35 * moveScale, 10, dt);
      this.rightArmPivot.rotation.z = damp(this.rightArmPivot.rotation.z, -(0.55 + Math.sin(sp) * 0.35 * moveScale), 10, dt);
      this.leftLegPivot.rotation.x = damp(this.leftLegPivot.rotation.x, 0.35 + Math.sin(sp * 1.4) * 0.45 * moveScale, 12, dt);
      this.rightLegPivot.rotation.x = damp(this.rightLegPivot.rotation.x, 0.35 - Math.sin(sp * 1.4) * 0.45 * moveScale, 12, dt);
    } else if (physics.isGrounded) {
      const strideAmp = speed > 0.05 ? 0.15 + speed * 0.72 : 0;
      const legSwing = Math.sin(phase) * strideAmp;
      const bob = speed > 0.05 ? Math.abs(Math.sin(phase)) * 0.075 * speed : breath * 0.014;

      this.hips.position.y = damp(this.hips.position.y, 0.72 + bob, 18, dt);
      this.leftLegPivot.rotation.x = damp(this.leftLegPivot.rotation.x, legSwing, 18, dt);
      this.rightLegPivot.rotation.x = damp(this.rightLegPivot.rotation.x, -legSwing, 18, dt);

      this.leftArmPivot.rotation.x = damp(this.leftArmPivot.rotation.x, -legSwing * 0.85, 16, dt);
      this.leftArmPivot.rotation.z = damp(this.leftArmPivot.rotation.z, 0.12 + speed * 0.12, 12, dt);

      if (!isDrinking && !this.hasTorch) {
        this.rightArmPivot.rotation.x = damp(this.rightArmPivot.rotation.x, legSwing * 0.85, 16, dt);
        this.rightArmPivot.rotation.z = damp(this.rightArmPivot.rotation.z, -(0.12 + speed * 0.12), 12, dt);
      }
    } else if (physics.isGliding) {
      this.hips.position.y = damp(this.hips.position.y, 0.76 + Math.sin(elapsedTime * 5) * 0.02, 12, dt);
      this.leftArmPivot.rotation.z = damp(this.leftArmPivot.rotation.z, 1.05, 10, dt);
      this.leftArmPivot.rotation.x = damp(this.leftArmPivot.rotation.x, -0.25, 10, dt);
      if (!this.hasTorch) {
        this.rightArmPivot.rotation.z = damp(this.rightArmPivot.rotation.z, -1.05, 10, dt);
        this.rightArmPivot.rotation.x = damp(this.rightArmPivot.rotation.x, -0.25, 10, dt);
      }
      this.leftLegPivot.rotation.x = damp(this.leftLegPivot.rotation.x, 0.38, 10, dt);
      this.rightLegPivot.rotation.x = damp(this.rightLegPivot.rotation.x, 0.22, 10, dt);
    } else {
      const rising = physics.velocity.y > 0;
      this.leftLegPivot.rotation.x = damp(this.leftLegPivot.rotation.x, rising ? -0.45 : 0.25, 12, dt);
      this.rightLegPivot.rotation.x = damp(this.rightLegPivot.rotation.x, rising ? 0.35 : -0.15, 12, dt);
      this.leftArmPivot.rotation.z = damp(this.leftArmPivot.rotation.z, 0.55, 10, dt);
      this.leftArmPivot.rotation.x = damp(this.leftArmPivot.rotation.x, rising ? -0.55 : -0.2, 10, dt);
      if (!isDrinking && !this.hasTorch) {
        this.rightArmPivot.rotation.z = damp(this.rightArmPivot.rotation.z, -0.55, 10, dt);
        this.rightArmPivot.rotation.x = damp(this.rightArmPivot.rotation.x, rising ? -0.55 : -0.2, 10, dt);
      }
    }

    // Pose fofa de beber água de coco com canudo (braço direito levanta o coco até a boca!)
    if (isDrinking && !physics.isSwimming) {
      const sipWave = Math.sin(elapsedTime * 7.5) * 0.08;
      this.rightArmPivot.rotation.x = damp(this.rightArmPivot.rotation.x, -1.55 + sipWave, 14, dt);
      this.rightArmPivot.rotation.z = damp(this.rightArmPivot.rotation.z, 0.28, 14, dt);
      this.handAttachPoint.rotation.set(0, 0, 0);
    } else if (this.hasTorch && !physics.isSwimming) {
      // Braço direito erguido suavemente à frente segurando a tocha vertical para iluminar o caminho!
      const walkBob = Math.sin(phase) * 0.065 * speed;
      const targetArmX = -1.18 + walkBob + breath * 0.02;
      const targetArmZ = -0.22;
      this.rightArmPivot.rotation.x = damp(this.rightArmPivot.rotation.x, targetArmX, 14, dt);
      this.rightArmPivot.rotation.z = damp(this.rightArmPivot.rotation.z, targetArmZ, 12, dt);
      // Compensa a rotação do braço para manter o cabo da tocha firme e levemente inclinado à frente
      this.handAttachPoint.rotation.set(
        -this.rightArmPivot.rotation.x - physics.leanPitch + 0.18,
        0,
        -this.rightArmPivot.rotation.z * 0.65
      );
    } else if (!isDrinking) {
      this.handAttachPoint.rotation.set(0, 0, 0);
    }

    // Olhar suave da cabeça
    let desiredHeadYaw = 0;
    if (lookTargetWorld && !isDrinking) {
      const dx = lookTargetWorld.x - physics.position.x;
      const dz = lookTargetWorld.z - physics.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 11 && dist > 0.6) {
        const worldAngle = Math.atan2(dx, dz);
        let rel = worldAngle - physics.facingYaw;
        while (rel > Math.PI) rel -= Math.PI * 2;
        while (rel < -Math.PI) rel += Math.PI * 2;
        if (Math.abs(rel) < 1.15) {
          desiredHeadYaw = clamp(rel * 0.65, -0.55, 0.55);
        }
      }
    }
    this.headYaw = dampAngle(this.headYaw, desiredHeadYaw, 6, dt);
    this.headGroup.rotation.y = this.headYaw;
    const headPitchTarget = isDrinking ? -0.18 + Math.sin(elapsedTime * 7.5) * 0.04 : breath * 0.025;
    this.headGroup.rotation.x = damp(this.headGroup.rotation.x, headPitchTarget, 8, dt);

    // Piscada natural
    this.blinkTimer -= dt;
    if (this.blinkTimer <= 0) {
      this.blinkProgress += dt * 9;
      const scaleY = Math.max(0.08, Math.abs(Math.cos(this.blinkProgress * Math.PI)) * 0.78);
      this.leftEye.scale.y = scaleY;
      this.rightEye.scale.y = scaleY;
      if (this.blinkProgress >= 1) {
        this.blinkProgress = 0;
        this.blinkTimer = 2.6 + Math.random() * 3.8;
        this.leftEye.scale.y = 0.78;
        this.rightEye.scale.y = 0.78;
      }
    }

    this.root.updateMatrixWorld(true);
    this.cape.update(
      dt,
      elapsedTime,
      this.shoulderAnchor.matrixWorld,
      physics.position,
      physics.velocity,
      physics.isGliding || physics.isSwimming
    );
  }
}
