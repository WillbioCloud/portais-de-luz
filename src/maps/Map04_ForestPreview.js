import * as THREE from 'three';
import { BaseMap } from './BaseMap.js';
import { Portal } from '../portals/Portal.js';

/**
 * MAPA 4 — FLORESTA DENSA (Preview de Chegada para travessia de ida e volta a partir da Caverna Escura)
 * Clareira musgosa serena cercada por troncos ancestrais e copas esmeralda filtrando luz dourada,
 * com portal de pedras para retornar ao corredor final da Caverna Escura.
 */
export class Map04_ForestPreview extends BaseMap {
  constructor() {
    super({
      id: 'dense-forest',
      name: 'Floresta Densa',
      subtitle: 'Preview da Clareira Ancestral (Etapa 4 expandirá a trilha e a fauna) • Retorne à Caverna pelo portal',
      ambience: 'forest-preview',
      surfaceType: 'sand',
      worldRadiusLimit: 17.5,
    });
    this.returnPortal = null;
    this.pollenMotes = null;
    this.pollenSeeds = null;
  }

  build(scene) {
    super.build(scene);

    // Domo celeste verde-dourado filtrado pelas copas da floresta
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(95, 32, 20),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            float h = clamp(vDir.y, 0.0, 1.0);
            vec3 low = vec3(0.11, 0.24, 0.16);
            vec3 mid = vec3(0.22, 0.44, 0.28);
            vec3 top = vec3(0.66, 0.84, 0.62);
            vec3 col = mix(low, mid, smoothstep(0.0, 0.38, h));
            col = mix(col, top, smoothstep(0.32, 0.95, h));
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      })
    );
    this.root.add(skyDome);

    // Chão circular de musgo macio da clareira
    const floorGeo = new THREE.CircleGeometry(28, 56);
    floorGeo.rotateX(-Math.PI / 2);
    const floor = new THREE.Mesh(
      floorGeo,
      new THREE.MeshStandardMaterial({
        color: '#3f6c3d',
        roughness: 0.92,
        metalness: 0.02,
      })
    );
    floor.receiveShadow = true;
    this.root.add(floor);

    // Luz natural suave filtrada pelas árvores
    this.root.add(new THREE.HemisphereLight('#cdeac0', '#233b24', 1.05));
    const sun = new THREE.DirectionalLight('#fff2c6', 1.45);
    sun.position.set(10, 22, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    this.root.add(sun);

    // Anel de árvores ancestrais cercando a clareira
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#563d29', roughness: 0.92 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: '#2f6a39', roughness: 0.78 });
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + 0.22;
      const r = 15.5 + (i % 3) * 2.2;
      const tx = Math.cos(a) * r;
      const tz = Math.sin(a) * r;

      const h = 8.5 + (i % 3) * 1.8;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.62, h, 10), trunkMat);
      trunk.position.set(tx, h * 0.5 - 0.1, tz);
      trunk.castShadow = true;
      trunk.receiveShadow = true;
      this.root.add(trunk);

      const canopy = new THREE.Mesh(new THREE.IcosahedronGeometry(2.8 + (i % 2) * 0.6, 2), canopyMat);
      canopy.scale.set(1.25, 0.82, 1.25);
      canopy.position.set(tx, h + 1.1, tz);
      canopy.castShadow = true;
      this.root.add(canopy);
    }

    // Partículas circulares douradas de pólen flutuando na luz da clareira
    const count = 48;
    const pArr = new Float32Array(count * 3);
    this.pollenSeeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 1.5 + Math.random() * 12;
      pArr[i * 3] = Math.cos(a) * r;
      pArr[i * 3 + 1] = 0.6 + Math.random() * 3.8;
      pArr[i * 3 + 2] = Math.sin(a) * r;
      this.pollenSeeds[i] = Math.random() * Math.PI * 2;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pArr, 3));
    const pMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPos;
          gl_PointSize = clamp(42.0 / max(1.5, -mvPos.z), 3.0, 12.0);
        }
      `,
      fragmentShader: /* glsl */ `
        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          if (d > 0.5) discard;
          float a = exp(-d * d * 18.0) * 0.72;
          gl_FragColor = vec4(vec3(0.95, 1.0, 0.68), a);
        }
      `,
    });
    this.pollenMotes = new THREE.Points(pGeo, pMat);
    this.root.add(this.pollenMotes);

    // Portal ancestral de pedras levando de volta ao corredor final da Caverna Escura
    this.returnPortal = new Portal({
      id: 'portal-forest-to-cave',
      variant: 'stone-wall',
      targetMapId: 'dark-cave',
      targetSpawnId: 'from-forest',
      label: 'Retornar à Caverna Escura',
      hasDoor: false,
      position: [0, 0, -8.5],
      rotationY: 0,
      colorPrimary: '#2ca89a',
      colorSecondary: '#74d4ff',
      colorRim: '#e6fbff',
      stoneColor: '#586259',
    });
    this.root.add(this.returnPortal.group);
    this.portals.push(this.returnPortal);
  }

  configureEnvironment(scene, renderer, bloomPass) {
    scene.background = new THREE.Color('#1d3826');
    scene.fog = new THREE.FogExp2('#24442d', 0.024);
    if (renderer) {
      renderer.toneMappingExposure = 1.02;
    }
    if (bloomPass) {
      bloomPass.strength = 0.34;
      bloomPass.radius = 0.62;
      bloomPass.threshold = 0.85;
    }
  }

  getGroundHeight(x, z) {
    return this.returnPortal ? Math.max(0, this.returnPortal.getStepElevation(x, z)) : 0;
  }

  getSpawnPoint() {
    return this.returnPortal
      ? this.returnPortal.getExitSpawn(3.1)
      : { position: new THREE.Vector3(0, 0, 2.5), facingYaw: 0 };
  }

  update(dt, elapsedTime) {
    if (this.returnPortal) {
      this.returnPortal.update(dt, elapsedTime, null);
    }
    if (this.pollenMotes) {
      const pos = this.pollenMotes.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const s = this.pollenSeeds[i];
        pos.setY(i, pos.getY(i) + Math.sin(elapsedTime * 1.1 + s) * dt * 0.16);
      }
      pos.needsUpdate = true;
    }
  }
}
