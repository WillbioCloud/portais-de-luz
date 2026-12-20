import * as THREE from 'three';
import { BaseMap } from './BaseMap.js';
import { Portal } from '../portals/Portal.js';

/**
 * MAPA 1 — SALA BRANCA (Etapa 1)
 * - Tudo puro e branco: chão infinito, céu sem emendas e neblina luminosa branca.
 * - Somente o personagem e o Portal aberto (sem porta) se destacam no espaço.
 * - Ondulações sutis e efêmeras sob os passos + partículas de luz delicadas garantem
 *   percepção espacial impecável sem quebrar a pureza totalmente branca.
 */
export class Map01_WhiteRoom extends BaseMap {
  constructor() {
    super({
      id: 'white-room',
      name: 'Sala Branca',
      subtitle: 'O Limiar • Atravesse o portal aberto',
      ambience: 'white-room',
      surfaceType: 'porcelain',
      worldRadiusLimit: 48,
    });

    this.ripples = [];
    this.airMotes = null;
    this.mainPortal = null;
  }

  build(scene) {
    super.build(scene);

    // 1. Domo de Céu Branco Luminoso Infinito (sem horizonte marcado)
    const skyGeo = new THREE.SphereGeometry(160, 40, 24);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uHorizon: { value: new THREE.Color('#ffffff') },
        uZenith: { value: new THREE.Color('#f6f9fe') },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vWorldPos;
        uniform vec3 uHorizon;
        uniform vec3 uZenith;
        void main() {
          float h = clamp(normalize(vWorldPos).y, 0.0, 1.0);
          vec3 col = mix(uHorizon, uZenith, pow(h, 1.4) * 0.45);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.root.add(skyDome);

    // 2. Chão Circular Totalmente Branco que se funde ao horizonte na neblina branca
    const floorGeo = new THREE.CircleGeometry(145, 72);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.92,
      metalness: 0.0,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0.22, // branco puro e limpo sem disparar bloom excessivo no chão
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.receiveShadow = true;
    this.root.add(floorMesh);

    // Plano dedicado para receber sombras suaves etéreas (sem escurecer o chão branco!)
    const shadowMat = new THREE.ShadowMaterial({
      color: '#7a8da8',
      opacity: 0.22,
    });
    const shadowPlane = new THREE.Mesh(floorGeo, shadowMat);
    shadowPlane.position.y = 0.004;
    shadowPlane.receiveShadow = true;
    this.root.add(shadowPlane);

    // 3. Iluminação Suave Estilo Sky (estúdio etéreo + sol difuso)
    const hemiLight = new THREE.HemisphereLight('#ffffff', '#f2f6fc', 1.28);
    this.root.add(hemiLight);

    const sunLight = new THREE.DirectionalLight('#fffbf2', 1.18);
    sunLight.position.set(12, 24, 14);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 65;
    sunLight.shadow.camera.left = -24;
    sunLight.shadow.camera.right = 24;
    sunLight.shadow.camera.top = 24;
    sunLight.shadow.camera.bottom = -24;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.radius = 4;
    this.root.add(sunLight);

    // Luz suave de preenchimento vinda de trás do portal
    const rimLight = new THREE.DirectionalLight('#e8f6ff', 0.38);
    rimLight.position.set(-10, 12, -20);
    this.root.add(rimLight);

    // 4. Partículas sutis de luz flutuando no espaço branco (para profundidade e paralaxe)
    const moteCount = 110;
    const motePos = new Float32Array(moteCount * 3);
    this.moteSeeds = new Float32Array(moteCount);
    for (let i = 0; i < moteCount; i++) {
      const r = 4 + Math.random() * 34;
      const theta = Math.random() * Math.PI * 2;
      motePos[i * 3] = Math.cos(theta) * r;
      motePos[i * 3 + 1] = 0.6 + Math.random() * 7.5;
      motePos[i * 3 + 2] = Math.sin(theta) * r - 4;
      this.moteSeeds[i] = Math.random() * Math.PI * 2;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    const moteMat = new THREE.PointsMaterial({
      color: '#cfdcf0',
      size: 0.085,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    this.airMotes = new THREE.Points(moteGeo, moteMat);
    this.root.add(this.airMotes);

    // 5. O PORTAL (Aberto, sem porta, esculpido organicamente, levando para a Ilha de Praia!)
    this.mainPortal = new Portal({
      id: 'portal-white-to-beach',
      targetMapId: 'beach-island',
      targetSpawnId: 'from-white-room',
      label: 'Portal para a Ilha de Praia',
      hasDoor: false,
      position: [0, 0, -13],
      rotationY: 0,
      colorPrimary: '#36bcc9', // turquesa oceânico convidativo
      colorSecondary: '#ffdc92', // luz solar quente
      colorRim: '#ffffff',
      stoneColor: '#eae3d7', // alabastro aquecido que se destaca com classe no branco
      accentColor: '#cda766',
    });
    this.root.add(this.mainPortal.group);
    this.portals.push(this.mainPortal);
  }

  configureEnvironment(scene, renderer, bloomPass) {
    scene.background = new THREE.Color('#ffffff');
    scene.fog = new THREE.FogExp2('#ffffff', 0.0145);
    renderer.toneMappingExposure = 1.04;
    if (bloomPass) {
      bloomPass.strength = 0.36;
      bloomPass.radius = 0.68;
      bloomPass.threshold = 1.18; // somente a luz HDR do portal e gemas fazem bloom etéreo
    }
  }

  getGroundHeight(x, z) {
    return this.mainPortal ? Math.max(0, this.mainPortal.getStepElevation(x, z)) : 0;
  }

  getSpawnPoint(spawnId = 'default') {
    if (spawnId === 'from-beach' && this.mainPortal) {
      return this.mainPortal.getExitSpawn(2.9);
    }
    return {
      position: new THREE.Vector3(0, 0, 5.5),
      facingYaw: Math.PI, // olhando direto para o portal à frente (-Z)
    };
  }

  onFootstep(worldPos, intensity = 0.6) {
    // Cria uma ondulação circular super delicada que nasce sob o pé e some no branco
    const ringGeo = new THREE.RingGeometry(0.1, 0.16, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#c9d7ea',
      transparent: true,
      opacity: 0.28 * Math.min(1, intensity + 0.25),
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(worldPos.x, worldPos.y + 0.012, worldPos.z);
    this.root.add(ring);

    this.ripples.push({
      mesh: ring,
      age: 0,
      duration: 0.85,
      maxScale: 4.5 + intensity * 3.5,
      baseOpacity: ringMat.opacity,
    });
  }

  update(dt, elapsedTime) {
    // Atualiza ondulações de passos
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.age += dt;
      const t = r.age / r.duration;
      if (t >= 1) {
        this.root.remove(r.mesh);
        r.mesh.geometry.dispose();
        r.mesh.material.dispose();
        this.ripples.splice(i, 1);
      } else {
        const ease = 1 - Math.pow(1 - t, 2.2);
        r.mesh.scale.setScalar(1 + ease * r.maxScale);
        r.mesh.material.opacity = r.baseOpacity * (1 - t);
      }
    }

    // Movimento lento e poético das partículas no ar
    if (this.airMotes) {
      const pos = this.airMotes.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const seed = this.moteSeeds[i];
        const y = pos.getY(i) + Math.sin(elapsedTime * 0.65 + seed) * dt * 0.14;
        const x = pos.getX(i) + Math.cos(elapsedTime * 0.4 + seed) * dt * 0.09;
        pos.setXY(i, x, y);
      }
      pos.needsUpdate = true;
    }
  }
}
