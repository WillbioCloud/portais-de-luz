import * as THREE from 'three';
import { damp } from '../core/MathUtils.js';

/**
 * Portal Esculpido (estilo arco de porta orgânico, zero formas quadradas).
 * Suporta:
 * - Portal aberto sem porta (Mapa 1: Sala Branca -> Ilha de Praia)
 * - Portal com PORTA arqueada de madeira interativa (Mapa 2: Ilha de Praia -> Caverna)
 *   com colisão física dinâmica enquanto fechada e abertura suave por dobradiça.
 */
export class Portal {
  constructor(config) {
    this.id = config.id;
    this.targetMapId = config.targetMapId;
    this.targetSpawnId = config.targetSpawnId || 'default';
    this.label = config.label || 'Portal';
    this.hasDoor = Boolean(config.hasDoor);
    this.isOpen = !this.hasDoor;

    // Estado da porta articulada (quando hasDoor = true)
    this.doorTargetOpen = this.isOpen;
    this.doorAngle = this.isOpen ? -1.92 : 0;
    this.doorOpenProgress = this.isOpen ? 1 : 0;
    this.doorPivot = null;
    this.doorCollider = null;
    this.doorLabel = config.doorLabel || 'Abrir porta do portal';

    // Dimensões da abertura
    this.openHalfWidth = config.openHalfWidth || 1.12;
    this.sideHeight = config.sideHeight || 2.15;
    this.archRadius = this.openHalfWidth;
    this.totalOpenHeight = this.sideHeight + this.archRadius;

    // Paleta
    this.colorPrimary = new THREE.Color(config.colorPrimary || '#47c8cf');
    this.colorSecondary = new THREE.Color(config.colorSecondary || '#ffd98e');
    this.colorRim = new THREE.Color(config.colorRim || '#ffffff');
    this.stoneColor = new THREE.Color(config.stoneColor || '#e8e0d4');
    this.accentColor = new THREE.Color(config.accentColor || '#c8a566');
    this.doorWoodColor = new THREE.Color(config.doorWoodColor || '#6e4a31');

    this.group = new THREE.Group();
    this.position = new THREE.Vector3(...(config.position || [0, 0, -12]));
    this.rotationY = config.rotationY || 0;

    this.group.position.copy(this.position);
    this.group.rotation.y = this.rotationY;

    this.step1RadiusX = 2.65;
    this.step1RadiusZ = 1.65;
    this.step1Height = 0.14;
    this.step2RadiusX = 2.08;
    this.step2RadiusZ = 1.18;
    this.step2Height = 0.28;

    this.veilUniforms = {
      uTime: { value: 0 },
      uProximity: { value: 0 },
      uOpenFactor: { value: this.isOpen ? 1.0 : 0.25 },
      uColorA: { value: this.colorPrimary },
      uColorB: { value: this.colorSecondary },
      uColorRim: { value: this.colorRim },
    };

    this.proximity = 0;
    this._invMatrix = new THREE.Matrix4();
    this._localPrev = new THREE.Vector3();
    this._localCurr = new THREE.Vector3();

    this._buildSculptedDoorway();
    this._buildPortalVeil();
    if (this.hasDoor) {
      this._buildSculptedArchedDoor();
    }
    this._buildFloatingMotes();
    this._buildPortalLight();

    this.group.updateMatrixWorld(true);
    this._invMatrix.copy(this.group.matrixWorld).invert();
  }

  _buildSculptedDoorway() {
    const stoneMat = new THREE.MeshStandardMaterial({
      color: this.stoneColor,
      roughness: 0.58,
      metalness: 0.06,
    });

    const carvedStoneMat = new THREE.MeshStandardMaterial({
      color: this.stoneColor.clone().multiplyScalar(0.94),
      roughness: 0.52,
      metalness: 0.08,
    });

    const bronzeMat = new THREE.MeshStandardMaterial({
      color: this.accentColor,
      roughness: 0.34,
      metalness: 0.55,
      emissive: this.accentColor.clone().multiplyScalar(0.18),
      emissiveIntensity: 0.35,
    });
    this._bronzeMat = bronzeMat;

    const makeOvalStep = (rx, rz, depth, yPos, mat) => {
      const shape = new THREE.Shape();
      shape.absellipse(0, 0, rx, rz, 0, Math.PI * 2, false, 0);
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth,
        bevelEnabled: true,
        bevelThickness: 0.045,
        bevelSize: 0.055,
        bevelSegments: 6,
        curveSegments: 48,
      });
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = yPos;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      return mesh;
    };

    this.group.add(makeOvalStep(this.step1RadiusX, this.step1RadiusZ, 0.1, 0.0, stoneMat));
    this.group.add(makeOvalStep(this.step2RadiusX, this.step2RadiusZ, 0.12, 0.12, carvedStoneMat));

    const sillCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-this.openHalfWidth - 0.1, this.step2Height + 0.005, 0),
      new THREE.Vector3(0, this.step2Height + 0.015, 0),
      new THREE.Vector3(this.openHalfWidth + 0.1, this.step2Height + 0.005, 0),
    ]);
    const sillMesh = new THREE.Mesh(new THREE.TubeGeometry(sillCurve, 24, 0.032, 12, false), bronzeMat);
    sillMesh.receiveShadow = true;
    this.group.add(sillMesh);

    const columnBaseY = this.step2Height;
    const colH = this.sideHeight;
    const colProfile = [
      new THREE.Vector2(0.01, 0.0),
      new THREE.Vector2(0.32, 0.0),
      new THREE.Vector2(0.33, 0.07),
      new THREE.Vector2(0.28, 0.14),
      new THREE.Vector2(0.23, 0.22),
      new THREE.Vector2(0.25, 0.28),
      new THREE.Vector2(0.21, 0.36),
      new THREE.Vector2(0.195, colH * 0.55),
      new THREE.Vector2(0.185, colH - 0.32),
      new THREE.Vector2(0.21, colH - 0.24),
      new THREE.Vector2(0.27, colH - 0.14),
      new THREE.Vector2(0.30, colH - 0.05),
      new THREE.Vector2(0.26, colH),
      new THREE.Vector2(0.01, colH),
    ];
    const colGeo = new THREE.LatheGeometry(colProfile, 32);

    const pillarOffsetX = this.openHalfWidth + 0.23;
    [-pillarOffsetX, pillarOffsetX].forEach((px) => {
      const pillar = new THREE.Mesh(colGeo, stoneMat);
      pillar.position.set(px, columnBaseY, 0);
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      this.group.add(pillar);

      [0.29, colH - 0.24, colH - 0.06].forEach((ringY, idx) => {
        const ringR = idx === 1 ? 0.215 : idx === 2 ? 0.285 : 0.245;
        const ring = new THREE.Mesh(new THREE.TorusGeometry(ringR, 0.022, 12, 32), bronzeMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(px, columnBaseY + ringY, 0);
        ring.castShadow = true;
        this.group.add(ring);
      });
    });

    const archCenterY = columnBaseY + this.sideHeight;
    const buildArchCurve = (radius, zOffset = 0, extraTail = 0.08) => {
      const pts = [];
      const segs = 28;
      pts.push(new THREE.Vector3(-radius, archCenterY - extraTail, zOffset));
      for (let i = 0; i <= segs; i++) {
        const theta = Math.PI - (i / segs) * Math.PI;
        const lift = Math.sin(theta) * 0.14;
        const x = Math.cos(theta) * radius;
        const y = archCenterY + Math.sin(theta) * radius + lift;
        pts.push(new THREE.Vector3(x, y, zOffset));
      }
      pts.push(new THREE.Vector3(radius, archCenterY - extraTail, zOffset));
      return new THREE.CatmullRomCurve3(pts);
    };

    const mainArchCurve = buildArchCurve(pillarOffsetX, 0, 0.12);
    const mainArchMesh = new THREE.Mesh(
      new THREE.TubeGeometry(mainArchCurve, 56, 0.22, 20, false),
      stoneMat
    );
    mainArchMesh.castShadow = true;
    mainArchMesh.receiveShadow = true;
    this.group.add(mainArchMesh);

    [-0.17, 0.17].forEach((zOff) => {
      const rimCurve = buildArchCurve(pillarOffsetX + 0.12, zOff, 0.06);
      const rimMesh = new THREE.Mesh(
        new THREE.TubeGeometry(rimCurve, 52, 0.072, 14, false),
        carvedStoneMat
      );
      rimMesh.castShadow = true;
      this.group.add(rimMesh);

      const innerFilletCurve = buildArchCurve(this.openHalfWidth + 0.04, zOff * 0.55, 0.18);
      const innerFilletMesh = new THREE.Mesh(
        new THREE.TubeGeometry(innerFilletCurve, 48, 0.024, 10, false),
        bronzeMat
      );
      this.group.add(innerFilletMesh);
    });

    const apexY = archCenterY + pillarOffsetX + 0.16;
    const keystoneGeo = new THREE.SphereGeometry(0.24, 24, 18);
    keystoneGeo.scale(0.85, 1.25, 1.18);
    const keystone = new THREE.Mesh(keystoneGeo, carvedStoneMat);
    keystone.position.set(0, apexY, 0);
    keystone.castShadow = true;
    this.group.add(keystone);

    const haloRing = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.022, 14, 32), bronzeMat);
    haloRing.position.set(0, apexY + 0.32, 0);
    haloRing.castShadow = true;
    this.group.add(haloRing);

    const haloGem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.085, 1),
      new THREE.MeshStandardMaterial({
        color: '#fff9e6',
        emissive: this.colorSecondary,
        emissiveIntensity: 1.5,
        roughness: 0.15,
      })
    );
    haloGem.position.set(0, apexY + 0.32, 0);
    this.haloGem = haloGem;
    this.group.add(haloGem);
  }

  /**
   * Constrói uma porta arqueada orgânica de madeira esculpida com ferragens de bronze
   * que gira suavemente na dobradiça esquerda ao interagir.
   */
  _buildSculptedArchedDoor() {
    const w = this.openHalfWidth * 2 - 0.08;
    const halfW = w / 2;
    const sideH = this.sideHeight - 0.03;

    // Pivô posicionado exatamente na dobradiça esquerda da abertura
    this.doorPivot = new THREE.Group();
    this.doorPivot.position.set(-this.openHalfWidth + 0.04, this.step2Height + 0.01, 0.06);
    this.group.add(this.doorPivot);

    // Folha arqueada extrudada com chanfro suave (zero BoxGeometry!)
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(w, 0);
    shape.lineTo(w, sideH);

    const segs = 28;
    for (let i = 0; i <= segs; i++) {
      const theta = (i / segs) * Math.PI;
      const lift = Math.sin(theta) * 0.11;
      const x = halfW + Math.cos(theta) * halfW;
      const y = sideH + Math.sin(theta) * halfW + lift;
      shape.lineTo(x, y);
    }
    shape.lineTo(0, 0);

    const doorGeo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.09,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.022,
      bevelSegments: 5,
      curveSegments: 32,
    });
    doorGeo.translate(0, 0, -0.045);

    const woodMat = new THREE.MeshStandardMaterial({
      color: this.doorWoodColor,
      roughness: 0.72,
      metalness: 0.05,
    });

    const trimWoodMat = new THREE.MeshStandardMaterial({
      color: this.doorWoodColor.clone().multiplyScalar(0.76),
      roughness: 0.78,
      metalness: 0.04,
    });

    const doorLeaf = new THREE.Mesh(doorGeo, woodMat);
    doorLeaf.castShadow = true;
    doorLeaf.receiveShadow = true;
    this.doorPivot.add(doorLeaf);

    // Detalhes curvos esculpidos em relevo nos dois lados da porta (frente e verso)
    [-0.068, 0.068].forEach((zSide) => {
      // Medalhão circular central estilo Sky
      const medallion = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.032, 12, 32), this._bronzeMat);
      medallion.position.set(halfW, 1.85, zSide);
      this.doorPivot.add(medallion);

      const innerMedallion = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.02, 10, 24), this._bronzeMat);
      innerMedallion.position.set(halfW, 1.85, zSide);
      this.doorPivot.add(innerMedallion);

      // Gema central que acende sutilmente convidando o jogador a abrir a porta
      const doorGem = new THREE.Mesh(
        new THREE.SphereGeometry(0.08, 16, 12),
        new THREE.MeshStandardMaterial({
          color: '#ffeec6',
          emissive: this.colorSecondary,
          emissiveIntensity: 1.2,
          roughness: 0.2,
        })
      );
      doorGem.scale.set(1, 1, 0.55);
      doorGem.position.set(halfW, 1.85, zSide);
      this.doorPivot.add(doorGem);

      // Ripas verticais torneadas sutis (cilindros finos sem quinas)
      for (let i = 1; i <= 3; i++) {
        const rx = (i / 4) * w;
        const rib = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, sideH - 0.12, 10), trimWoodMat);
        rib.position.set(rx, sideH * 0.5, zSide * 0.85);
        this.doorPivot.add(rib);
      }

      // Alça / Argola de bronze de puxar à direita
      const handleBase = new THREE.Mesh(new THREE.SphereGeometry(0.065, 14, 12), this._bronzeMat);
      handleBase.scale.set(1, 1, 0.65);
      handleBase.position.set(w - 0.26, 1.22, zSide);
      this.doorPivot.add(handleBase);

      const handleRing = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.022, 10, 24), this._bronzeMat);
      handleRing.position.set(w - 0.26, 1.11, zSide + Math.sign(zSide) * 0.035);
      this.doorPivot.add(handleRing);
    });

    // Dobradiças cilíndricas curvas de bronze na lateral esquerda
    [0.55, 1.65].forEach((hy) => {
      const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.22, 12), this._bronzeMat);
      hinge.position.set(0.02, hy, 0);
      this.doorPivot.add(hinge);
    });

    this.doorPivot.rotation.y = this.doorAngle;
  }

  _buildPortalVeil() {
    const baseY = this.step2Height;
    const w = this.openHalfWidth + 0.02;
    const sideH = this.sideHeight;

    const shape = new THREE.Shape();
    shape.moveTo(-w, 0);
    shape.lineTo(w, 0);
    shape.lineTo(w, sideH);

    const segs = 32;
    for (let i = 0; i <= segs; i++) {
      const theta = (i / segs) * Math.PI;
      const lift = Math.sin(theta) * 0.13;
      const x = Math.cos(theta) * w;
      const y = sideH + Math.sin(theta) * w + lift;
      shape.lineTo(x, y);
    }
    shape.lineTo(-w, 0);

    const geo = new THREE.ShapeGeometry(shape, 36);
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    const maxH = sideH + w + 0.14;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      uv.setXY(i, (x + w) / (2 * w), y / maxH);
    }
    uv.needsUpdate = true;

    const veilMat = new THREE.ShaderMaterial({
      uniforms: this.veilUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        uniform float uTime;
        uniform float uProximity;

        void main() {
          vUv = uv;
          vec3 p = position;
          float wave = sin(p.y * 2.8 - uTime * 2.1 + p.x * 1.9) * (0.032 + uProximity * 0.045);
          float edgeMask = sin(uv.x * 3.14159265) * sin(uv.y * 3.14159265);
          p.z += wave * edgeMask;
          vec4 worldPosition = modelMatrix * vec4(p, 1.0);
          vWorldPos = worldPosition.xyz;
          gl_Position = projectionMatrix * viewMatrix * worldPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        uniform float uTime;
        uniform float uProximity;
        uniform float uOpenFactor;
        uniform vec3 uColorA;
        uniform vec3 uColorB;
        uniform vec3 uColorRim;

        float softWave(vec2 p, float t) {
          float v = 0.0;
          v += sin(p.x * 4.2 + t * 1.3 + sin(p.y * 3.1 - t * 0.9)) * 0.45;
          v += sin(p.y * 5.8 - t * 1.7 + cos(p.x * 4.5 + t * 1.1)) * 0.35;
          v += cos((p.x + p.y) * 6.4 - t * 1.2) * 0.2;
          return v * 0.5 + 0.5;
        }

        void main() {
          vec2 uv = vUv;
          vec2 centered = (uv - vec2(0.5, 0.45)) * vec2(1.0, 1.45);
          float radial = length(centered);

          float angle = atan(centered.y, centered.x);
          vec2 swirlUv = uv + vec2(cos(angle + radial * 2.5 - uTime * 0.55), sin(angle + radial * 2.5 - uTime * 0.55)) * 0.04;

          float n1 = softWave(swirlUv * 1.35, uTime * 0.75);
          float n2 = softWave(swirlUv * 2.6 + vec2(1.7, -0.9), -uTime * 0.6);
          float caustic = smoothstep(0.45, 0.92, n1 * 0.65 + n2 * 0.45);

          float skyGrad = smoothstep(0.12, 0.88, uv.y);
          vec3 col = mix(uColorA, uColorB, skyGrad * 0.75 + caustic * 0.32);

          float centerGlow = exp(-radial * (2.2 - uProximity * 0.65));
          col += uColorRim * (centerGlow * (0.28 + uProximity * 0.42) + caustic * 0.18);

          float edgeX = min(uv.x, 1.0 - uv.x);
          float edgeY = min(uv.y, 1.0 - uv.y);
          float edge = smoothstep(0.0, 0.14, min(edgeX, edgeY));
          float rim = 1.0 - edge;
          col = mix(col, uColorRim, rim * 0.68);
          col *= (1.14 + uProximity * 0.24 + rim * 0.18) * mix(0.55, 1.0, uOpenFactor);

          float alpha = (mix(0.78, 0.96, rim) + uProximity * 0.12) * mix(0.28, 1.0, uOpenFactor);
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.96));
        }
      `,
    });

    this.veilMesh = new THREE.Mesh(geo, veilMat);
    this.veilMesh.position.y = baseY;
    this.veilMesh.position.z = -0.02;
    this.group.add(this.veilMesh);
  }

  _buildFloatingMotes() {
    const count = 84;
    const positions = new Float32Array(count * 3);
    const phases = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const r = 0.75 + Math.random() * 1.15;
      positions[i * 3] = Math.cos(angle) * r;
      positions[i * 3 + 1] = 0.35 + Math.random() * 3.3;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 1.3;
      phases[i] = Math.random() * Math.PI * 2;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    const mat = new THREE.PointsMaterial({
      color: this.colorSecondary,
      size: 0.085,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.motes = new THREE.Points(geo, mat);
    this.motePhases = phases;
    this.group.add(this.motes);
  }

  _buildPortalLight() {
    this.glowLight = new THREE.PointLight(this.colorPrimary, 2.2, 9.5, 1.8);
    this.glowLight.position.set(0, 1.85, 0.4);
    this.group.add(this.glowLight);
  }

  openDoor(soundEngine = null) {
    if (!this.hasDoor || this.doorTargetOpen) return;
    this.doorTargetOpen = true;
    soundEngine?.playDoorOpen();
  }

  /**
   * Retorna um descritor interativo para o InteractionSystem quando o portal possui porta fechada.
   */
  getDoorInteractable() {
    if (!this.hasDoor) return null;
    return {
      id: `${this.id}_door`,
      radius: 3.2,
      priority: 1.0,
      icon: 'door',
      getPosition: () => this.getWorldCenter(new THREE.Vector3()),
      canInteract: () => !this.doorTargetOpen,
      getLabel: () => this.doorLabel,
      onInteract: (ctx) => {
        this.openDoor(ctx?.soundEngine);
      },
    };
  }

  registerColliders(physicsWorld) {
    this.group.updateMatrixWorld(true);
    const pillarOffsetX = this.openHalfWidth + 0.25;
    const leftLocal = new THREE.Vector3(-pillarOffsetX, 0, 0).applyMatrix4(this.group.matrixWorld);
    const rightLocal = new THREE.Vector3(pillarOffsetX, 0, 0).applyMatrix4(this.group.matrixWorld);

    physicsWorld.addCylinder(leftLocal.x, leftLocal.z, 0.31, this.position.y, this.position.y + 3.6, `${this.id}_left_pillar`);
    physicsWorld.addCylinder(rightLocal.x, rightLocal.z, 0.31, this.position.y, this.position.y + 3.6, `${this.id}_right_pillar`);

    if (this.hasDoor) {
      // Colisor fino bloqueando o vão central enquanto a porta estiver fechada
      this.doorCollider = physicsWorld.addBox(
        this.position.x,
        this.position.y + this.step2Height + 1.5,
        this.position.z,
        this.openHalfWidth,
        1.5,
        0.16,
        this.rotationY,
        `${this.id}_door_blocker`
      );
      this.doorCollider.enabled = !this.isOpen;
    }
  }

  getStepElevation(worldX, worldZ) {
    const dx = worldX - this.position.x;
    const dz = worldZ - this.position.z;
    const cos = Math.cos(-this.rotationY);
    const sin = Math.sin(-this.rotationY);
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;

    const e2 = (lx * lx) / (this.step2RadiusX * this.step2RadiusX) + (lz * lz) / (this.step2RadiusZ * this.step2RadiusZ);
    if (e2 <= 1.0) return this.position.y + this.step2Height;

    const e1 = (lx * lx) / (this.step1RadiusX * this.step1RadiusX) + (lz * lz) / (this.step1RadiusZ * this.step1RadiusZ);
    if (e1 <= 1.0) return this.position.y + this.step1Height;

    return -Infinity;
  }

  getWorldCenter(out = new THREE.Vector3()) {
    return out.set(0, this.step2Height + this.sideHeight * 0.65, 0).applyMatrix4(this.group.matrixWorld);
  }

  getExitSpawn(distance = 2.6) {
    const forward = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.rotationY);
    const spawnPos = this.position.clone().addScaledVector(forward, distance);
    const stepY = this.getStepElevation(spawnPos.x, spawnPos.z);
    spawnPos.y = Number.isFinite(stepY) ? stepY : this.position.y;
    const facingYaw = Math.atan2(forward.x, forward.z);
    return { position: spawnPos, facingYaw, forward };
  }

  checkCrossing(prevWorldPos, currWorldPos) {
    if (!this.isOpen) return null;

    this._localPrev.copy(prevWorldPos).applyMatrix4(this._invMatrix);
    this._localCurr.copy(currWorldPos).applyMatrix4(this._invMatrix);

    const crossedPlane =
      (this._localPrev.z > 0 && this._localCurr.z <= 0) ||
      (this._localPrev.z < 0 && this._localCurr.z >= 0);

    if (!crossedPlane) return null;

    const denom = this._localPrev.z - this._localCurr.z;
    const t = Math.abs(denom) > 1e-6 ? this._localPrev.z / denom : 0.5;
    const hitX = THREE.MathUtils.lerp(this._localPrev.x, this._localCurr.x, t);
    const hitY = THREE.MathUtils.lerp(this._localPrev.y, this._localCurr.y, t);

    const insideWidth = Math.abs(hitX) <= this.openHalfWidth - 0.06;
    const insideHeight = hitY >= this.step2Height - 0.35 && hitY <= this.step2Height + this.totalOpenHeight;

    if (insideWidth && insideHeight) {
      return {
        portal: this,
        direction: this._localPrev.z > 0 ? -1 : 1,
      };
    }
    return null;
  }

  update(dt, elapsedTime, playerPos) {
    this.veilUniforms.uTime.value = elapsedTime;

    // Animação suave da porta articulada
    if (this.hasDoor && this.doorPivot) {
      const targetAngle = this.doorTargetOpen ? -1.95 : 0;
      this.doorAngle = damp(this.doorAngle, targetAngle, 4.6, dt);
      this.doorPivot.rotation.y = this.doorAngle;

      this.doorOpenProgress = THREE.MathUtils.clamp(Math.abs(this.doorAngle) / 1.9, 0, 1);
      this.veilUniforms.uOpenFactor.value = this.doorOpenProgress;

      if (this.doorOpenProgress > 0.45) {
        this.isOpen = true;
        if (this.doorCollider) this.doorCollider.enabled = false;
      } else {
        this.isOpen = false;
        if (this.doorCollider) this.doorCollider.enabled = true;
      }
    }

    const center = this.getWorldCenter(this._localCurr);
    const dist = playerPos ? playerPos.distanceTo(center) : 99;
    const targetProx = THREE.MathUtils.clamp(1 - (dist - 1.2) / 5.5, 0, 1);
    this.proximity += (targetProx - this.proximity) * Math.min(1, dt * 5);
    this.veilUniforms.uProximity.value = this.proximity;

    if (this.glowLight) {
      const openBoost = this.hasDoor ? 0.35 + this.doorOpenProgress * 0.65 : 1.0;
      this.glowLight.intensity = (2.0 + Math.sin(elapsedTime * 2.2) * 0.25 + this.proximity * 2.4) * openBoost;
    }

    if (this.haloGem) {
      this.haloGem.rotation.y = elapsedTime * 0.9;
      this.haloGem.position.y =
        this.step2Height + this.sideHeight + (this.openHalfWidth + 0.23) + 0.48 + Math.sin(elapsedTime * 2.0) * 0.04;
    }

    if (this.motes) {
      const posAttr = this.motes.geometry.attributes.position;
      for (let i = 0; i < posAttr.count; i++) {
        let y = posAttr.getY(i) + dt * (0.28 + this.proximity * 0.35);
        if (y > 3.7) y = 0.25;
        const ph = this.motePhases[i];
        const x = posAttr.getX(i) + Math.sin(elapsedTime * 1.4 + ph) * dt * 0.12;
        posAttr.setXY(i, x, y);
      }
      posAttr.needsUpdate = true;
    }
  }
}
