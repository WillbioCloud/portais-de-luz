import * as THREE from 'three';
import { BaseMap } from './BaseMap.js';
import { Portal } from '../portals/Portal.js';

/**
 * MAPA 5 — CINEMA (Preview acolhedor de Foyer / Entrada da Sala de Cinema)
 * Permite validar a travessia completa de ida e volta pelas Portas Duplas de Cinema
 * no Mirante do Precipício da Floresta Densa (Etapa 4). Zero BoxGeometry!
 */
export class Map05_CinemaPreview extends BaseMap {
  constructor() {
    super({
      id: 'cinema',
      name: 'Cinema',
      subtitle: 'Foyer Acolhedor (Etapa 5 abrirá as Poltronas e o Telão) • Retorne ao Mirante pelas portas',
      ambience: 'cinema-preview',
      surfaceType: 'carpet',
      worldRadiusLimit: 13.0,
    });
    this.returnPortal = null;
    this.projectorDust = null;
    this.dustSeeds = null;
    this.sconceLights = [];
  }

  build(scene) {
    super.build(scene);

    // 1. Parede circular acústica escura + abóbada suave do Foyer (zero BoxGeometry!)
    const rotundaMat = new THREE.MeshStandardMaterial({
      color: '#171118',
      roughness: 0.92,
      metalness: 0.04,
      side: THREE.BackSide,
    });
    const rotundaWall = new THREE.Mesh(new THREE.CylinderGeometry(14.5, 14.5, 8.6, 48, 1, false), rotundaMat);
    rotundaWall.position.y = 4.2;
    this.root.add(rotundaWall);

    // 2. Tapete aveludado carmesim-bordô com passadeira central dourada
    const carpetGeo = new THREE.CircleGeometry(14.6, 56);
    carpetGeo.rotateX(-Math.PI / 2);
    const carpet = new THREE.Mesh(
      carpetGeo,
      new THREE.MeshStandardMaterial({
        color: '#5b1420',
        roughness: 0.95,
        metalness: 0.02,
      })
    );
    carpet.receiveShadow = true;
    this.root.add(carpet);

    // Tapete medalhão central em tom vinho-ouro
    const innerRugGeo = new THREE.RingGeometry(2.6, 2.95, 48);
    innerRugGeo.rotateX(-Math.PI / 2);
    const innerRug = new THREE.Mesh(
      innerRugGeo,
      new THREE.MeshStandardMaterial({
        color: '#cfa15a',
        roughness: 0.68,
        metalness: 0.25,
      })
    );
    innerRug.position.y = 0.008;
    this.root.add(innerRug);

    // 3. Cortina pesada de veludo vermelho ao fundo (prelúdio da Sala de Projeção da Etapa 5)
    const curtainGeo = new THREE.PlaneGeometry(11.5, 6.2, 48, 12);
    const cPos = curtainGeo.attributes.position;
    for (let i = 0; i < cPos.count; i++) {
      const x = cPos.getX(i);
      const y = cPos.getY(i);
      const pleat = Math.sin(x * 4.8) * 0.16 + Math.cos(x * 2.4 + y * 0.4) * 0.05;
      const archCurve = -Math.cos((x / 11.5) * Math.PI) * 0.55;
      cPos.setZ(i, pleat + archCurve);
    }
    curtainGeo.computeVertexNormals();
    const curtain = new THREE.Mesh(
      curtainGeo,
      new THREE.MeshStandardMaterial({
        color: '#7a1222',
        roughness: 0.88,
        metalness: 0.04,
        side: THREE.DoubleSide,
      })
    );
    curtain.position.set(0, 3.1, -9.8);
    this.root.add(curtain);

    // Fresta quente dourada de luz de cinema vazando sob/atrás das cortinas
    const screenGlow = new THREE.PointLight('#ffcf7c', 7.5, 18.0, 1.5);
    screenGlow.position.set(0, 2.6, -8.6);
    this.root.add(screenGlow);
    this.sconceLights.push(screenGlow);

    // 4. Pedestais dourados com cordão de veludo guiando o corredor
    const brassMat = new THREE.MeshStandardMaterial({ color: '#cfa258', roughness: 0.32, metalness: 0.78 });
    const ropeMat = new THREE.MeshStandardMaterial({ color: '#8f1928', roughness: 0.84, metalness: 0.05 });

    [-2.8, 2.8].forEach((sx) => {
      const zPosts = [-5.2, -1.2, 2.8];
      zPosts.forEach((sz) => {
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.06, 18), brassMat);
        base.position.set(sx, 0.03, sz);
        this.root.add(base);

        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.92, 14), brassMat);
        pole.position.set(sx, 0.48, sz);
        this.root.add(pole);

        const finial = new THREE.Mesh(new THREE.SphereGeometry(0.065, 14, 12), brassMat);
        finial.position.set(sx, 0.96, sz);
        this.root.add(finial);
      });

      for (let i = 0; i < zPosts.length - 1; i++) {
        const zA = zPosts[i];
        const zB = zPosts[i + 1];
        const ropeCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(sx, 0.88, zA),
          new THREE.Vector3(sx, 0.64, (zA + zB) * 0.5),
          new THREE.Vector3(sx, 0.88, zB),
        ]);
        const rope = new THREE.Mesh(new THREE.TubeGeometry(ropeCurve, 18, 0.026, 10, false), ropeMat);
        this.root.add(rope);
      }
    });

    // 5. Arandelas quentes âmbar nas paredes curvas do foyer
    this.root.add(new THREE.HemisphereLight('#ffdcb0', '#1a0c12', 0.42));

    const sconceAngles = [-2.2, -1.1, 1.1, 2.2];
    const bulbMat = new THREE.MeshStandardMaterial({
      color: '#fff1d0',
      emissive: new THREE.Color('#ffae48'),
      emissiveIntensity: 1.8,
      roughness: 0.2,
    });

    sconceAngles.forEach((ang) => {
      const rx = Math.sin(ang) * 13.8;
      const rz = Math.cos(ang) * 13.8;

      const mount = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.06, 0.28, 14), brassMat);
      mount.position.set(rx, 2.85, rz);
      this.root.add(mount);

      const globe = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 14), bulbMat);
      globe.position.set(rx * 0.96, 3.04, rz * 0.96);
      this.root.add(globe);

      const light = new THREE.PointLight('#ffb65c', 4.6, 14.5, 1.5);
      light.position.set(rx * 0.9, 3.05, rz * 0.9);
      this.root.add(light);
      this.sconceLights.push(light);
    });

    // 6. Poeira dourada circular flutuando na meia-luz cinematográfica
    const dustCount = 54;
    const dArr = new Float32Array(dustCount * 3);
    this.dustSeeds = new Float32Array(dustCount);
    for (let i = 0; i < dustCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 1.0 + Math.random() * 9.5;
      dArr[i * 3] = Math.cos(a) * r;
      dArr[i * 3 + 1] = 0.6 + Math.random() * 4.2;
      dArr[i * 3 + 2] = Math.sin(a) * r;
      this.dustSeeds[i] = Math.random() * Math.PI * 2;
    }
    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.BufferAttribute(dArr, 3));
    const dMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPos;
          gl_PointSize = clamp(38.0 / max(1.5, -mvPos.z), 2.5, 10.0);
        }
      `,
      fragmentShader: /* glsl */ `
        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          if (d > 0.5) discard;
          float a = exp(-d * d * 18.0) * 0.65;
          gl_FragColor = vec4(vec3(1.0, 0.86, 0.58), a);
        }
      `,
    });
    this.projectorDust = new THREE.Points(dGeo, dMat);
    this.root.add(this.projectorDust);

    // 7. Porta Dupla de Cinema de retorno ao Mirante do Precipício da Floresta Densa
    this.returnPortal = new Portal({
      id: 'portal-cinema-to-forest',
      variant: 'cinema-double-door',
      targetMapId: 'dense-forest',
      targetSpawnId: 'from-cinema',
      label: 'Retornar ao Mirante da Floresta',
      hasDoor: false,
      staticOpenDoor: true,
      position: [0, 0, 8.2],
      rotationY: Math.PI,
      colorPrimary: '#2ca86e',
      colorSecondary: '#ffd97d',
      colorRim: '#fff9dc',
    });
    this.root.add(this.returnPortal.group);
    this.portals.push(this.returnPortal);
  }

  registerPhysics(physicsWorld) {
    super.registerPhysics(physicsWorld);
    [-2.8, 2.8].forEach((sx, sIdx) => {
      [-5.2, -1.2, 2.8].forEach((sz, zIdx) => {
        physicsWorld.addCylinder(sx, sz, 0.24, 0, 1.1, `stanchion_${sIdx}_${zIdx}`);
      });
    });
    // Impede atravessar a cortina do fundo nesta versão de preview
    physicsWorld.addBox(0, 2.5, -9.6, 12.0, 3.0, 0.5, 0, 'cinema_curtain_wall');
  }

  configureEnvironment(scene, renderer, bloomPass) {
    scene.background = new THREE.Color('#0d080c');
    scene.fog = new THREE.FogExp2('#120b10', 0.028);
    if (renderer) {
      renderer.toneMappingExposure = 1.04;
    }
    if (bloomPass) {
      bloomPass.strength = 0.38;
      bloomPass.radius = 0.64;
      bloomPass.threshold = 0.80;
    }
  }

  getGroundHeight(x, z) {
    return this.returnPortal ? Math.max(0, this.returnPortal.getStepElevation(x, z)) : 0;
  }

  getSpawnPoint() {
    return this.returnPortal
      ? this.returnPortal.getExitSpawn(3.2)
      : { position: new THREE.Vector3(0, 0, 4.8), facingYaw: Math.PI };
  }

  update(dt, elapsedTime, playerPhysics) {
    const pPos = playerPhysics?.position || null;
    if (this.returnPortal) {
      this.returnPortal.update(dt, elapsedTime, pPos);
    }
    if (this.projectorDust) {
      const pos = this.projectorDust.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const s = this.dustSeeds[i];
        pos.setY(i, pos.getY(i) + Math.sin(elapsedTime * 0.9 + s) * dt * 0.12);
      }
      pos.needsUpdate = true;
    }
  }
}
