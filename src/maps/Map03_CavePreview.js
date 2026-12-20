import * as THREE from 'three';
import { BaseMap } from './BaseMap.js';
import { Portal } from '../portals/Portal.js';

/**
 * MAPA 3 — CAVERNA ESCURA (Preview de Chegada para validar a abertura da porta do Mapa 2)
 * Na Etapa 3 construiremos a caverna completa com a tocha coletável logo na entrada,
 * túnel orgânico escuro e o portal de pedras embutido na parede levando à Floresta Densa.
 */
export class Map03_CavePreview extends BaseMap {
  constructor() {
    super({
      id: 'dark-cave',
      name: 'Caverna Escura',
      subtitle: 'Preview de Chegada (Etapa 3 construirá a Tocha e o Túnel) • Retorne à Ilha pelo portal',
      ambience: 'cave-preview',
      surfaceType: 'stone',
      worldRadiusLimit: 13.5,
    });
    this.returnPortal = null;
  }

  build(scene) {
    super.build(scene);

    // Abóbada rochosa orgânica fechada
    const domeGeo = new THREE.SphereGeometry(18, 36, 24);
    const p = domeGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i);
      const vy = p.getY(i);
      const vz = p.getZ(i);
      const n = 1 + Math.sin(vx * 0.45 + vy * 0.35) * 0.08 + Math.cos(vz * 0.4) * 0.07;
      p.setXYZ(i, vx * n, vy * 0.62 * n + 2.2, vz * n);
    }
    domeGeo.computeVertexNormals();
    const rockMat = new THREE.MeshStandardMaterial({
      color: '#2d2b35',
      roughness: 0.94,
      metalness: 0.04,
      side: THREE.BackSide,
    });
    this.root.add(new THREE.Mesh(domeGeo, rockMat));

    // Chão orgânico de pedra úmida
    const floorGeo = new THREE.CircleGeometry(18, 48);
    floorGeo.rotateX(-Math.PI / 2);
    const floor = new THREE.Mesh(
      floorGeo,
      new THREE.MeshStandardMaterial({ color: '#33313d', roughness: 0.85, metalness: 0.08 })
    );
    floor.receiveShadow = true;
    this.root.add(floor);

    // Iluminação misteriosa sutil + cristais luminosos provisórios
    this.root.add(new THREE.HemisphereLight('#5c638c', '#181620', 0.55));
    const crystalMat = new THREE.MeshStandardMaterial({
      color: '#8ce6e8',
      emissive: new THREE.Color('#3dbdc7'),
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });

    [
      [-5.2, -3.5],
      [5.4, -2.8],
      [0.4, -8.2],
    ].forEach(([cx, cz]) => {
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.35, 7), crystalMat);
      c.position.set(cx, 0.55, cz);
      c.rotation.z = (cx > 0 ? -1 : 1) * 0.18;
      this.root.add(c);
      const l = new THREE.PointLight('#55d8e0', 1.8, 10, 1.8);
      l.position.set(cx, 1.2, cz);
      this.root.add(l);
    });

    // Portal de retorno à Ilha de Praia
    this.returnPortal = new Portal({
      id: 'portal-cave-to-beach',
      targetMapId: 'beach-island',
      targetSpawnId: 'from-cave',
      label: 'Retornar à Ilha de Praia',
      hasDoor: false,
      position: [0, 0, -5.8],
      rotationY: 0,
      colorPrimary: '#47c8cf',
      colorSecondary: '#ffdc92',
      colorRim: '#ffffff',
      stoneColor: '#6b6570',
      accentColor: '#c99352',
    });
    this.root.add(this.returnPortal.group);
    this.portals.push(this.returnPortal);
  }

  configureEnvironment(scene, renderer, bloomPass) {
    scene.background = new THREE.Color('#14131c');
    scene.fog = new THREE.FogExp2('#14131c', 0.042);
    renderer.toneMappingExposure = 0.98;
    if (bloomPass) {
      bloomPass.strength = 0.45;
      bloomPass.radius = 0.65;
      bloomPass.threshold = 0.72;
    }
  }

  getGroundHeight(x, z) {
    return this.returnPortal ? Math.max(0, this.returnPortal.getStepElevation(x, z)) : 0;
  }

  getSpawnPoint() {
    return this.returnPortal
      ? this.returnPortal.getExitSpawn(3.0)
      : { position: new THREE.Vector3(0, 0, 2), facingYaw: 0 };
  }
}
