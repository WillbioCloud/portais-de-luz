import * as THREE from 'three';
import { BaseMap } from './BaseMap.js';
import { DayNightCycle } from './DayNightCycle.js';
import { Portal } from '../portals/Portal.js';
import { clamp, damp } from '../core/MathUtils.js';
import {
  createSandTextures,
  createPalmBarkTextures,
  createCoastalRockTextures,
  createWeatheredWoodTexture,
  createWovenMatTexture,
  createSoftSmokeTexture,
  createWaterRippleTexture,
} from '../core/ProceduralTextures.js';

/**
 * MAPA 2 — ILHA DE PRAIA COMPLETA E REFINADA (Etapa 2)
 * - Areia texturizada com ondulações de vento + areia molhada brilhante na maré + gramado tropical
 * - Oceano cristalino vasto (340m até o horizonte) com profundidade real (waterY - seabedY),
 *   transparência no raso, cáusticas solares animadas no fundo, micro-ondas brilhantes,
 *   espuma orgânica abraçando toda a costa e pedras, e física sincronizada (arrasto + empuxo + nado)
 * - Pedras costeiras esculpidas EM DEGRAUS ESCALÁVEIS (dá para subir e pular em cima de todas!)
 * - Píer de madeira orgânico caminhável sobre a água (ótimo para pular direto no mar!)
 * - Coqueiros detalhados com casca anelada, raízes, copa fibrosa e palmas com folíolos individuais;
 *   balançar derruba coco físico com canudo listrado para beber água de coco
 * - Fogueira detalhada com braseiro pulsante em shader, troncos em brasa, chamas GLSL multi-camadas,
 *   faíscas subindo, fumaça suave ao vento, bancos de tronco e esteira trançada
 * - Ciclo Dia/Noite completo estilo Sky (Via Láctea, nuvens, 1450 estrelas redondas e estrelas cadentes)
 */
export class Map02_BeachIsland extends BaseMap {
  constructor() {
    super({
      id: 'beach-island',
      name: 'Ilha de Praia',
      subtitle: 'Suba nas pedras, mergulhe do píer, balance os coqueiros e abra o portal da caverna',
      ambience: 'beach-island',
      surfaceType: 'sand',
      worldRadiusLimit: 58,
      supportsDayNight: true,
    });

    this.dayNight = null;
    this.returnPortal = null;
    this.cavePortal = null;
    this.oceanMesh = null;

    this.waterBaseY = 0.0;
    this.oceanUniforms = {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.4, 0.7, -0.5) },
      uMoonDir: { value: new THREE.Vector3(-0.4, -0.7, 0.5) },
      uSunColor: { value: new THREE.Color('#fff2d4') },
      uNightFactor: { value: 0 },
      uFogColor: { value: new THREE.Color('#e8f2fa') },
    };

    this.palms = [];
    this.coconuts = [];
    this.climbableRocks = [];
    this.pierSpec = null;
    this.waterRipples = [];
    this.splashParticles = [];
    this.sandPuffs = [];
    this.drinkSparkles = [];
    this.fireSparks = [];
    this.fireSmoke = [];
    this.seagulls = [];
    this.lanternLights = [];
    this.fireflies = null;
    this.fireflyUniforms = null;
    this.campfire = null;
    this.solidColliders = [];
    this._coconutCounter = 0;
    this._latestSoundEngine = null;
  }

  hasWater() {
    return true;
  }

  /**
   * Equação de ondas sincronizada 1:1 entre CPU (física de nado e cocos) e GPU (vertex shader).
   */
  getWaterHeight(x, z, elapsedTime = 0) {
    const w1 = Math.sin(x * 0.22 + elapsedTime * 1.35) * Math.cos(z * 0.19 + elapsedTime * 1.05) * 0.13;
    const w2 = Math.sin(x * 0.38 - z * 0.31 + elapsedTime * 1.85) * 0.06;
    const w3 = Math.cos(x * 0.14 + z * 0.42 - elapsedTime * 1.15) * 0.048;
    return this.waterBaseY + w1 + w2 + w3;
  }

  _computeTerrainHeight(x, z) {
    const r = Math.hypot(x, z);
    const angle = Math.atan2(z, x);

    const coastMod =
      1.0 +
      Math.sin(angle * 2.0 + 0.6) * 0.11 +
      Math.cos(angle * 3.0 - 0.8) * 0.07 +
      Math.sin(angle * 5.0 + 1.4) * 0.03;

    const effR = r / (22.5 * coastMod);

    let h;
    if (effR < 1.0) {
      const t = Math.cos(effR * Math.PI * 0.5);
      h = Math.pow(t, 1.35) * 2.55 - 0.08;
    } else {
      const beyond = effR - 1.0;
      h = -0.08 - Math.min(4.2, beyond * 4.4);
    }

    const dunes = Math.sin(x * 0.15 + 0.4) * Math.cos(z * 0.14 - 0.3) * 0.22 * clamp(1 - effR, 0, 1);
    const knollDist = Math.hypot(x - 6.5, z + 7.5);
    const knoll = Math.exp(-(knollDist * knollDist) / 48) * 1.25;

    return h + dunes + knoll;
  }

  getGroundHeight(x, z) {
    let h = this._computeTerrainHeight(x, z);
    if (this.returnPortal) h = Math.max(h, this.returnPortal.getStepElevation(x, z));
    if (this.cavePortal) h = Math.max(h, this.cavePortal.getStepElevation(x, z));
    return h;
  }

  build(scene) {
    super.build(scene);

    this._sandTex = createSandTextures();
    this._barkTex = createPalmBarkTextures();
    this._rockTex = createCoastalRockTextures();
    this._woodTex = createWeatheredWoodTexture();
    this._matTex = createWovenMatTexture();
    this._smokeTex = createSoftSmokeTexture();
    this._rippleTex = createWaterRippleTexture();

    // 1. Ciclo Dia e Noite completo
    this.dayNight = new DayNightCycle(this.root, {
      initialTime: 0.37,
      cycleDurationSeconds: 180,
    });

    // 2. Terreno orgânico texturizado com areia com ondulações de vento + gramado
    this._buildIslandTerrain();

    // 3. Pedras costeiras escaláveis em agrupamentos naturais de degraus (antes do oceano para espuma abraçar!)
    this._buildClimbableCoastalRocks();

    // 4. Píer orgânico de madeira caminhável avançando sobre a lagoa turquesa
    this._buildOrganicWoodenPier();

    // 5. Oceano cristalino de alta densidade com profundidade real, cáusticas e micro-ondas
    this._buildCrystalOcean();

    // 6. Coqueiros detalhados com casca anelada, raízes e folíolos individuais
    const palmSpecs = [
      { x: -6.8, z: 3.4, scale: 1.08, rot: 0.45 },
      { x: -11.4, z: -2.2, scale: 0.96, rot: 1.8 },
      { x: 11.2, z: 4.5, scale: 1.05, rot: -1.1 },
      { x: 13.5, z: -4.2, scale: 0.94, rot: 2.3 },
      { x: 1.8, z: -12.6, scale: 1.12, rot: -0.35 },
      { x: -2.6, z: 12.2, scale: 0.92, rot: 0.95 },
      { x: 5.5, z: 10.6, scale: 1.0, rot: -2.1 },
    ];
    palmSpecs.forEach((spec, idx) => this._addDetailedPalm(spec, idx));

    // 7. Fogueira hiper-detalhada com shader de chamas, braseiro, faíscas, fumaça, bancos e tapete
    this._buildDetailedCampfire(-1.2, 1.8);
    this._buildCoastalLanterns();

    // 8. Flora tropical com flores de hibisco, samambaias, conchas, estrelas-do-mar e seixos
    this._buildFloraAndBeachMicroDetails();

    // 9. Fauna ambiental
    this._buildSeagulls();
    this._buildFireflies();

    // 10. Portais da ilha (Retorno Sala Branca + Portal com Porta Interativa para Caverna)
    const retX = -9.5;
    const retZ = 8.8;
    const retY = this._computeTerrainHeight(retX, retZ);
    this.returnPortal = new Portal({
      id: 'portal-beach-to-white',
      targetMapId: 'white-room',
      targetSpawnId: 'from-beach',
      label: 'Retornar à Sala Branca',
      hasDoor: false,
      position: [retX, retY, retZ],
      rotationY: 0.72,
      colorPrimary: '#ffffff',
      colorSecondary: '#dce9fa',
      colorRim: '#ffffff',
      stoneColor: '#e8dec9',
      accentColor: '#d0a864',
    });
    this.root.add(this.returnPortal.group);
    this.portals.push(this.returnPortal);

    const caveX = 6.8;
    const caveZ = -7.8;
    const caveY = this._computeTerrainHeight(caveX, caveZ);
    this.cavePortal = new Portal({
      id: 'portal-beach-to-cave',
      targetMapId: 'dark-cave',
      targetSpawnId: 'from-beach',
      label: 'Portal para a Caverna',
      doorLabel: 'Abrir porta do portal',
      hasDoor: true,
      position: [caveX, caveY, caveZ],
      rotationY: -0.62,
      colorPrimary: '#6d54a8',
      colorSecondary: '#ffaa55',
      colorRim: '#ffe8c2',
      stoneColor: '#cfc4b4',
      accentColor: '#c99352',
      doorWoodColor: '#6f482b',
    });
    this.root.add(this.cavePortal.group);
    this.portals.push(this.cavePortal);

    const doorInteractable = this.cavePortal.getDoorInteractable();
    if (doorInteractable) {
      this.interactables.push(doorInteractable);
    }
  }

  _buildIslandTerrain() {
    // Malha circular polar (raio 85m, ZERO cantos quadrados no fundo do mar!)
    const rings = 68;
    const segs = 112;
    const positions = [];
    const uvs = [];
    const colors = [];
    const indices = [];

    const cDeepBed = new THREE.Color('#3b6e78');
    const cShallowSand = new THREE.Color('#c8ae7d');
    const cWetSand = new THREE.Color('#c4a168');
    const cDrySand = new THREE.Color('#f7e6c2');
    const cGrass = new THREE.Color('#6ca35d');
    const cLush = new THREE.Color('#4a8347');
    const tmpCol = new THREE.Color();

    const pushVertex = (x, z) => {
      const y = this._computeTerrainHeight(x, z);
      positions.push(x, y, z);
      uvs.push(x * 0.08 + 0.5, z * 0.08 + 0.5);

      const noiseTint = Math.sin(x * 0.42) * Math.cos(z * 0.42) * 0.09;
      if (y < -0.55) {
        tmpCol.copy(cDeepBed).lerp(cShallowSand, clamp((y + 3.2) / 2.65, 0, 1));
      } else if (y < 0.36) {
        tmpCol.copy(cWetSand).lerp(cDrySand, clamp((y + 0.15) / 0.51, 0, 1));
      } else if (y < 1.55) {
        const gBlend = clamp((y - 1.12 + noiseTint) / 0.55, 0, 1);
        tmpCol.copy(cDrySand).lerp(cGrass, gBlend);
      } else {
        const lushBlend = clamp((y - 1.55 + noiseTint) / 1.15, 0, 1);
        tmpCol.copy(cGrass).lerp(cLush, lushBlend);
      }
      colors.push(tmpCol.r, tmpCol.g, tmpCol.b);
    };

    // Centro da ilha
    pushVertex(0, 0);

    for (let r = 1; r <= rings; r++) {
      const t = r / rings;
      // Mais detalhe na ilha e praia (0..32m), expandindo até 85m no fundo do oceano
      const rad = t < 0.72 ? (t / 0.72) * 32.0 : 32.0 + Math.pow((t - 0.72) / 0.28, 1.5) * 53.0;
      for (let s = 0; s < segs; s++) {
        const theta = (s / segs) * Math.PI * 2;
        pushVertex(Math.cos(theta) * rad, Math.sin(theta) * rad);
      }
    }

    // Winding +Y (para cima): (0, nextS, s) no centro e (a, b, c) / (b, d, c) nos anéis
    for (let s = 0; s < segs; s++) {
      const nextS = (s + 1) % segs;
      indices.push(0, 1 + nextS, 1 + s);
    }
    for (let r = 0; r < rings - 1; r++) {
      const rowA = 1 + r * segs;
      const rowB = 1 + (r + 1) * segs;
      for (let s = 0; s < segs; s++) {
        const nextS = (s + 1) % segs;
        const a = rowA + s;
        const b = rowA + nextS;
        const c = rowB + s;
        const d = rowB + nextS;
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: this._sandTex.map,
      bumpMap: this._sandTex.bumpMap,
      bumpScale: 0.06,
      roughness: 0.88,
      metalness: 0.02,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.renderOrder = 0;
    this.root.add(mesh);
  }

  /**
   * Constrói pedras costeiras orgânicas com topo suavizado e degraus naturais para que o jogador
   * consiga SUBIR, pular em cima e contemplar o oceano de cima de cada formação rochosa!
   */
  _buildClimbableCoastalRocks() {
    // Agrupamentos em degraus (pedra baixa de apoio -> pedra média -> mirante alto!)
    const rockSpecs = [
      // Formação Leste (Mirante do Nascer do Sol na água rasa)
      { x: 14.8, z: 2.6, rx: 1.5, rz: 1.35, h: 0.72, rot: 0.2 },
      { x: 16.4, z: 1.1, rx: 2.15, rz: 1.9, h: 1.45, rot: 0.65 },
      { x: 17.5, z: -0.9, rx: 1.6, rz: 1.4, h: 1.05, rot: -0.4 },
      // Formação Noroeste (Pedras de mergulho no mar)
      { x: -14.2, z: -6.0, rx: 1.55, rz: 1.35, h: 0.68, rot: -0.3 },
      { x: -15.8, z: -7.5, rx: 2.35, rz: 1.95, h: 1.55, rot: 0.5 },
      { x: -13.2, z: -8.6, rx: 1.45, rz: 1.3, h: 0.95, rot: 1.1 },
      // Formação Sul (Pedra baixa na beira da praia)
      { x: 2.8, z: 15.2, rx: 1.95, rz: 1.6, h: 0.92, rot: 0.25 },
      { x: 4.5, z: 16.5, rx: 1.45, rz: 1.25, h: 0.58, rot: -0.5 },
      // Formação junto à Colina do Portal da Caverna
      { x: 10.6, z: -9.8, rx: 1.85, rz: 1.6, h: 1.18, rot: 0.4 },
      { x: 9.2, z: -11.0, rx: 1.3, rz: 1.15, h: 0.62, rot: -0.8 },
      { x: 2.6, z: -9.5, rx: 1.5, rz: 1.3, h: 0.78, rot: 0.15 },
    ];

    const rockMat = new THREE.MeshStandardMaterial({
      color: '#b7afa2',
      map: this._rockTex.map,
      bumpMap: this._rockTex.bumpMap,
      bumpScale: 0.14,
      roughness: 0.86,
      metalness: 0.04,
      vertexColors: true,
    });

    const topTint = new THREE.Color('#c8c1b1');
    const mossTint = new THREE.Color('#8e9d7d');
    const wetBaseTint = new THREE.Color('#6f6c66');

    rockSpecs.forEach((spec, idx) => {
      const baseY = this._computeTerrainHeight(spec.x, spec.z) - 0.16;

      // Constrói malha cuja superfície superior segue a EXATA função matemática do colisor escalável!
      const radialSegs = 28;
      const ringSegs = 12;
      const positions = [];
      const uvs = [];
      const colors = [];
      const indices = [];

      // Centro do topo
      positions.push(0, spec.h, 0);
      uvs.push(0.5, 0.5);
      colors.push(topTint.r, topTint.g, topTint.b);

      for (let r = 1; r <= ringSegs; r++) {
        const frac = r / ringSegs; // 0..1 do centro à saia
        const profile = frac < 0.99 ? Math.pow(1 - frac * frac, 0.42) : 0;
        const yRing = frac < 0.99 ? spec.h * profile : -0.45; // saia afunda na areia/água

        for (let s = 0; s < radialSegs; s++) {
          const theta = (s / radialSegs) * Math.PI * 2;
          // Ligeira organicidade nas bordas (sem descolar da altura caminhável no topo!)
          const edgeJagged = 1 + (Math.sin(theta * 3 + idx * 1.7) * 0.06 + Math.cos(theta * 5 - idx) * 0.035) * frac;
          const px = Math.cos(theta) * spec.rx * frac * edgeJagged;
          const pz = Math.sin(theta) * spec.rz * frac * edgeJagged;
          const microY = Math.sin(px * 2.4 + idx) * Math.cos(pz * 2.4) * 0.035 * (1 - frac * 0.5);

          positions.push(px, yRing + microY, pz);
          uvs.push(0.5 + (px / (spec.rx * 2.2)), 0.5 + (pz / (spec.rz * 2.2)));

          const col = new THREE.Color().copy(topTint);
          if (frac > 0.72) {
            col.lerp(wetBaseTint, (frac - 0.72) / 0.28);
          } else if (baseY > 0.4 && Math.sin(theta * 2 + idx) > 0.25) {
            col.lerp(mossTint, 0.35);
          }
          colors.push(col.r, col.g, col.b);
        }
      }

      // Triângulos do centro ao 1º anel
      for (let s = 0; s < radialSegs; s++) {
        const next = (s + 1) % radialSegs;
        indices.push(0, 1 + next, 1 + s);
      }
      // Triângulos entre anéis
      for (let r = 1; r < ringSegs; r++) {
        const rowA = 1 + (r - 1) * radialSegs;
        const rowB = 1 + r * radialSegs;
        for (let s = 0; s < radialSegs; s++) {
          const next = (s + 1) % radialSegs;
          indices.push(rowA + s, rowA + next, rowB + s);
          indices.push(rowA + next, rowB + next, rowB + s);
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geo.setIndex(indices);
      geo.computeVertexNormals();

      const mesh = new THREE.Mesh(geo, rockMat);
      mesh.position.set(spec.x, baseY, spec.z);
      mesh.rotation.y = spec.rot;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.root.add(mesh);

      this.climbableRocks.push({
        x: spec.x,
        z: spec.z,
        baseY,
        rx: spec.rx,
        rz: spec.rz,
        h: spec.h,
        rot: spec.rot,
        tag: `climb_rock_${idx}`,
      });
    });
  }

  /**
   * Píer orgânico de madeira praiana avançando sobre a água cristalina (totalmente caminhável!).
   * Construído com tábuas chanfradas arredondadas, estacas cilíndricas e cordas curvas (zero BoxGeometry!).
   */
  _buildOrganicWoodenPier() {
    const pierAngle = 2.42; // direcionado para a enseada sudoeste de águas calmas
    const startR = 16.0;
    const endR = 26.8;
    const deckY = 1.08;
    const halfWidth = 1.28;

    const dirX = Math.cos(pierAngle);
    const dirZ = Math.sin(pierAngle);
    const rightX = -dirZ;
    const rightZ = dirX;

    const pierGroup = new THREE.Group();
    this.root.add(pierGroup);

    const woodMat = new THREE.MeshStandardMaterial({
      color: '#b49470',
      map: this._woodTex,
      roughness: 0.85,
      metalness: 0.03,
    });
    const pilingMat = new THREE.MeshStandardMaterial({
      color: '#785e46',
      map: this._woodTex,
      roughness: 0.9,
    });
    const ropeMat = new THREE.MeshStandardMaterial({
      color: '#d4bd91',
      roughness: 0.92,
    });

    // Rampa de acesso suave da areia até o deck do píer + tábuas arredondadas chanfradas
    const plankShape = new THREE.Shape();
    const pw = halfWidth * 2;
    const pd = 0.44;
    const cr = 0.07;
    plankShape.moveTo(-pw / 2 + cr, -pd / 2);
    plankShape.lineTo(pw / 2 - cr, -pd / 2);
    plankShape.quadraticCurveTo(pw / 2, -pd / 2, pw / 2, -pd / 2 + cr);
    plankShape.lineTo(pw / 2, pd / 2 - cr);
    plankShape.quadraticCurveTo(pw / 2, pd / 2, pw / 2 - cr, pd / 2);
    plankShape.lineTo(-pw / 2 + cr, pd / 2);
    plankShape.quadraticCurveTo(-pw / 2, pd / 2, -pw / 2, pd / 2 - cr);
    plankShape.lineTo(-pw / 2, -pd / 2 + cr);
    plankShape.quadraticCurveTo(-pw / 2, -pd / 2, -pw / 2 + cr, -pd / 2);

    const plankGeo = new THREE.ExtrudeGeometry(plankShape, {
      depth: 0.09,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.02,
      bevelSegments: 3,
    });
    plankGeo.rotateX(Math.PI / 2);

    const plankCount = 20;
    for (let i = 0; i < plankCount; i++) {
      const t = i / (plankCount - 1);
      const r = THREE.MathUtils.lerp(startR, endR, t);
      const px = dirX * r;
      const pz = dirZ * r;
      // Primeiras 4 tábuas descem suavemente em rampa até a areia
      const rampFactor = clamp(t / 0.22, 0, 1);
      const sandY = this._computeTerrainHeight(px, pz);
      const py = THREE.MathUtils.lerp(Math.max(sandY + 0.05, 0.55), deckY, rampFactor);

      const plank = new THREE.Mesh(plankGeo, woodMat);
      plank.position.set(px, py, pz);
      plank.rotation.y = -pierAngle + Math.PI / 2 + (Math.sin(i * 2.1) * 0.015);
      plank.castShadow = true;
      plank.receiveShadow = true;
      pierGroup.add(plank);
    }

    // Estacas cilíndricas de madeira + cordas curvas laterais + lanterna na ponta
    const postCount = 5;
    const leftTopPts = [];
    const rightTopPts = [];

    for (let i = 0; i < postCount; i++) {
      const t = i / (postCount - 1);
      const r = THREE.MathUtils.lerp(startR + 1.4, endR - 0.2, t);
      const isEnd = i === postCount - 1;
      const postH = isEnd ? 3.55 : 3.05;

      [-1, 1].forEach((side) => {
        const px = dirX * r + rightX * (halfWidth + 0.12) * side;
        const pz = dirZ * r + rightZ * (halfWidth + 0.12) * side;
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.135, postH, 12), pilingMat);
        post.position.set(px, deckY + (isEnd ? 0.65 : 0.35) - postH * 0.5 + 0.45, pz);
        post.castShadow = true;
        post.receiveShadow = true;
        pierGroup.add(post);

        // Corda enrolada no topo da estaca
        const coil = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.032, 8, 16), ropeMat);
        coil.rotation.x = Math.PI / 2;
        coil.position.set(px, deckY + 0.68, pz);
        pierGroup.add(coil);

        const pt = new THREE.Vector3(px, deckY + 0.68, pz);
        if (side === -1) leftTopPts.push(pt);
        else rightTopPts.push(pt);
      });
    }

    // Cordas laterais com caimento natural (catenária) entre as estacas
    [leftTopPts, rightTopPts].forEach((pts) => {
      for (let i = 0; i < pts.length - 1; i++) {
        const mid = pts[i].clone().lerp(pts[i + 1], 0.5);
        mid.y -= 0.24;
        const ropeCurve = new THREE.CatmullRomCurve3([pts[i], mid, pts[i + 1]]);
        const rope = new THREE.Mesh(new THREE.TubeGeometry(ropeCurve, 14, 0.026, 8, false), ropeMat);
        rope.castShadow = true;
        pierGroup.add(rope);
      }
    });

    // Lanterna aconchegante pendurada na estaca final do píer (acende no pôr do sol/noite!)
    const endPost = rightTopPts[rightTopPts.length - 1];
    const orbMat = new THREE.MeshStandardMaterial({
      color: '#fff4d2',
      emissive: new THREE.Color('#ffbe66'),
      emissiveIntensity: 0.25,
      roughness: 0.2,
    });
    const pierOrb = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 14), orbMat);
    pierOrb.position.set(endPost.x, endPost.y + 0.42, endPost.z);
    pierGroup.add(pierOrb);

    const pierLight = new THREE.PointLight('#ffbf69', 0, 12, 1.7);
    pierLight.position.copy(pierOrb.position);
    pierGroup.add(pierLight);
    this.lanternLights.push({ light: pierLight, orbMat });

    this.pierSpec = {
      dirX,
      dirZ,
      rightX,
      rightZ,
      startR,
      endR,
      deckY,
      halfWidth: halfWidth + 0.12,
    };
  }

  /**
   * Oceano Cristalino Vasto de Alta Qualidade (raio 350m até o horizonte!):
   * - Malha polar radial com alta densidade perto da ilha (8m..64m) expandindo até o horizonte (350m)
   * - Normais apontando corretamente para cima (+Y) + DoubleSide
   * - Profundidade real (waterY - seabedY), transparência cristalina no raso, cáusticas solares,
   *   micro-ondulações brilhantes, espuma orgânica na costa/pedras e bioluminescência noturna!
   */
  _buildCrystalOcean() {
    const radialRings = 96;
    const angularSegs = 128;
    const positions = [];
    const seabedYArr = [];
    const indices = [];

    // Distribuição não-linear: ultra-denso na praia e área de nado (8m..64m), estendendo até 350m!
    const ringRadii = [];
    for (let r = 0; r <= radialRings; r++) {
      const t = r / radialRings;
      let rad;
      if (t < 0.72) {
        rad = 8.0 + (t / 0.72) * 56.0; // 8m .. 64m (passo ~0.8m!)
      } else {
        const u = (t - 0.72) / 0.28;
        rad = 64.0 + Math.pow(u, 2.0) * 286.0; // 64m .. 350m até o horizonte!
      }
      ringRadii.push(rad);
    }

    for (let r = 0; r <= radialRings; r++) {
      const rad = ringRadii[r];
      for (let s = 0; s < angularSegs; s++) {
        const theta = (s / angularSegs) * Math.PI * 2;
        const x = Math.cos(theta) * rad;
        const z = Math.sin(theta) * rad;
        positions.push(x, 0, z);

        let bedY = this._computeTerrainHeight(x, z);
        for (let k = 0; k < this.climbableRocks.length; k++) {
          const rk = this.climbableRocks[k];
          const d = Math.hypot(x - rk.x, z - rk.z);
          if (d < Math.max(rk.rx, rk.rz) * 1.18) {
            bedY = Math.max(bedY, 0.28);
          }
        }
        seabedYArr.push(bedY);
      }
    }

    // Winding +Y (para cima): (b - a) x (c - a) = (0, +1, 0) -> 100% visível de cima!
    for (let r = 0; r < radialRings; r++) {
      for (let s = 0; s < angularSegs; s++) {
        const nextS = (s + 1) % angularSegs;
        const a = r * angularSegs + s;
        const b = r * angularSegs + nextS;
        const c = (r + 1) * angularSegs + s;
        const d = (r + 1) * angularSegs + nextS;
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('aSeabedY', new THREE.Float32BufferAttribute(seabedYArr, 1));
    geo.setIndex(indices);

    const mat = new THREE.ShaderMaterial({
      uniforms: this.oceanUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute float aSeabedY;
        varying vec3 vWorldPos;
        varying vec3 vNormal;
        varying float vSeabedY;
        uniform float uTime;

        float waveHeight(vec2 p, float t) {
          float w1 = sin(p.x * 0.22 + t * 1.35) * cos(p.y * 0.19 + t * 1.05) * 0.13;
          float w2 = sin((p.x * 0.38 - p.y * 0.31) + t * 1.85) * 0.06;
          float w3 = cos((p.x * 0.14 + p.y * 0.42) - t * 1.15) * 0.048;
          return w1 + w2 + w3;
        }

        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          float shoreAtten = smoothstep(-0.15, 0.75, -aSeabedY);
          float h = waveHeight(wp.xz, uTime) * mix(0.28, 1.0, shoreAtten);
          wp.y += h;

          float eps = 0.28;
          float hX = waveHeight(wp.xz + vec2(eps, 0.0), uTime) * mix(0.28, 1.0, shoreAtten);
          float hZ = waveHeight(wp.xz + vec2(0.0, eps), uTime) * mix(0.28, 1.0, shoreAtten);
          vNormal = normalize(vec3(h - hX, eps, h - hZ));

          vWorldPos = wp.xyz;
          vSeabedY = aSeabedY;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vWorldPos;
        varying vec3 vNormal;
        varying float vSeabedY;
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uMoonDir;
        uniform vec3 uSunColor;
        uniform float uNightFactor;
        uniform vec3 uFogColor;

        vec2 microRippleGrad(vec2 p, float t) {
          vec2 g = vec2(0.0);
          float a1 = p.x * 1.35 + p.y * 0.92 + t * 1.65;
          float a2 = -p.x * 1.75 + p.y * 1.55 + t * 2.05;
          float a3 = p.x * 2.90 - p.y * 2.25 - t * 2.45;
          g += vec2(cos(a1) * 1.35, cos(a1) * 0.92) * 0.036;
          g += vec2(-cos(a2) * 1.75, cos(a2) * 1.55) * 0.026;
          g += vec2(cos(a3) * 2.90, -cos(a3) * 2.25) * 0.015;
          return g;
        }

        float caustics(vec2 p, float t) {
          vec2 uv1 = p * 0.72 + vec2(t * 0.22, -t * 0.16);
          vec2 uv2 = p * 0.90 + vec2(-t * 0.18, t * 0.24);
          float c1 = sin(uv1.x * 3.1 + sin(uv1.y * 2.7)) * cos(uv1.y * 3.3 + cos(uv1.x * 2.3));
          float c2 = sin(uv2.x * 3.5 - cos(uv2.y * 2.9)) * cos(uv2.y * 3.1 + sin(uv2.x * 2.5));
          return pow(clamp(0.5 + 0.5 * (c1 + c2) * 0.55, 0.0, 1.0), 3.1);
        }

        void main() {
          float depth = vWorldPos.y - vSeabedY;
          if (depth < -0.05) discard;
          float d = max(0.0, depth);

          vec2 mg = microRippleGrad(vWorldPos.xz, uTime);
          vec3 N = normalize(vec3(vNormal.x - mg.x, vNormal.y, vNormal.z - mg.y));
          vec3 V = normalize(cameraPosition - vWorldPos);

          // Paleta tropical paradisíaca: raso cristalino -> lagoa turquesa -> oceano safira profundo
          vec3 crystalDay = vec3(0.42, 0.94, 0.90);
          vec3 lagoonDay = vec3(0.09, 0.68, 0.79);
          vec3 deepDay = vec3(0.03, 0.24, 0.54);

          vec3 crystalNight = vec3(0.08, 0.28, 0.40);
          vec3 lagoonNight = vec3(0.03, 0.15, 0.30);
          vec3 deepNight = vec3(0.012, 0.05, 0.16);

          vec3 cCrystal = mix(crystalDay, crystalNight, uNightFactor);
          vec3 cLagoon = mix(lagoonDay, lagoonNight, uNightFactor);
          vec3 cDeep = mix(deepDay, deepNight, uNightFactor);

          float tShallow = smoothstep(0.04, 1.25, d);
          float tDeep = smoothstep(1.05, 3.6, d);
          vec3 col = mix(cCrystal, cLagoon, tShallow);
          col = mix(col, cDeep, tDeep);

          // Cáusticas luminosas dançando na areia submersa no raso
          float caust = caustics(vWorldPos.xz, uTime);
          float caustMask = smoothstep(2.6, 0.15, d) * smoothstep(0.0, 0.16, d) * (1.0 - uNightFactor * 0.78);
          col += vec3(0.52, 0.98, 0.95) * caust * caustMask * 0.52;

          // Subsurface scattering turquesa brilhando nas cristas iluminadas
          vec3 Lsun = normalize(uSunDir);
          float sss = pow(clamp(dot(V, -Lsun + N * 0.45), 0.0, 1.0), 3.0) * smoothstep(-0.05, 0.25, Lsun.y);
          col += vec3(0.14, 0.80, 0.78) * sss * (0.28 + smoothstep(0.0, 0.18, vWorldPos.y) * 0.30);

          // Reflexo Fresnel do céu (espelho de água suave ao longe)
          float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.8);
          col = mix(col, uFogColor, clamp(fresnel * 0.58, 0.0, 0.72));

          // Brilhos solares cintilantes
          vec3 Hsun = normalize(Lsun + V);
          float sunAbove = smoothstep(-0.08, 0.16, Lsun.y);
          float specBroad = pow(max(dot(N, Hsun), 0.0), 44.0) * 0.48;
          float specGlint = pow(max(dot(N, Hsun), 0.0), 300.0) * 1.95;
          col += uSunColor * (specBroad + specGlint) * sunAbove;

          // Caminho prateado mágico da Lua nas ondas à noite
          vec3 Lmoon = normalize(uMoonDir);
          vec3 Hmoon = normalize(Lmoon + V);
          float specMoon = (pow(max(dot(N, Hmoon), 0.0), 68.0) * 0.42 + pow(max(dot(N, Hmoon), 0.0), 260.0) * 1.65) * uNightFactor;
          col += vec3(0.76, 0.90, 1.0) * specMoon;

          // Espuma orgânica de arrebentação abraçando a linha real da praia e das pedras
          float shoreWave = sin(d * 10.0 - uTime * 2.6 + sin(vWorldPos.x * 0.65 + vWorldPos.z * 0.65) * 1.8) * 0.5 + 0.5;
          float laceNoise = caustics(vWorldPos.xz * 1.5, uTime * 0.8);
          float edgeFoam = smoothstep(0.28, 0.0, d) * 0.9;
          float surfBands = smoothstep(1.05, 0.08, d) * smoothstep(0.50, 0.86, shoreWave * 0.7 + laceNoise * 0.45) * 0.75;
          float totalFoam = clamp(edgeFoam + surfBands, 0.0, 1.0);
          vec3 foamCol = mix(vec3(0.97, 0.995, 1.0), vec3(0.54, 0.74, 0.90), uNightFactor * 0.65);
          col = mix(col, foamCol, totalFoam);

          // Bioluminescência ciano-mágica na espuma costeira à noite
          col += vec3(0.18, 0.94, 1.0) * surfBands * uNightFactor * 0.55;

          // Neblina suave fundindo o oceano de 350m perfeitamente ao céu no horizonte
          float viewDist = length(cameraPosition - vWorldPos);
          float fogAmount = 1.0 - exp(-pow(viewDist * 0.0036, 2.0));
          col = mix(col, uFogColor, clamp(fogAmount, 0.0, 1.0));

          // Transparência cristalina no raso -> azul profundo encorpado no oceano aberto
          float alpha = mix(0.32, 0.96, smoothstep(0.02, 1.4, d));
          alpha = max(alpha, totalFoam * 0.94);
          alpha *= smoothstep(0.0, 0.05, d + totalFoam * 0.08);
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.97));
        }
      `,
    });

    this.oceanMesh = new THREE.Mesh(geo, mat);
    this.oceanMesh.position.y = this.waterBaseY;
    this.oceanMesh.renderOrder = 2;
    this.root.add(this.oceanMesh);
  }

  /**
   * Coqueiro detalhado com casca texturizada anelada, raízes orgânicas na base,
   * coração fibroso da copa e 10 palmas reais com folíolos individuais (zero tubos lisos!).
   */
  _addDetailedPalm(spec, idx) {
    const baseY = this._computeTerrainHeight(spec.x, spec.z) - 0.14;
    const pivot = new THREE.Group();
    pivot.position.set(spec.x, baseY, spec.z);
    pivot.rotation.y = spec.rot;
    pivot.scale.setScalar(spec.scale);
    this.root.add(pivot);

    const leanX = 1.5 + (idx % 3) * 0.24;
    const height = 6.0 + (idx % 2) * 0.6;
    const trunkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(leanX * 0.22, height * 0.34, 0.12),
      new THREE.Vector3(leanX * 0.66, height * 0.72, 0.24),
      new THREE.Vector3(leanX, height, 0.16),
    ]);

    const trunkGeo = new THREE.TubeGeometry(trunkCurve, 32, 0.26, 16, false);
    const tPos = trunkGeo.attributes.position;
    for (let i = 0; i < tPos.count; i++) {
      const y = tPos.getY(i);
      const t = clamp(y / height, 0, 1);
      const center = trunkCurve.getPoint(t);
      const ringWave = 1 + Math.sin(t * Math.PI * 22) * 0.065;
      const baseFlare = Math.exp(-t * 8.0) * 0.42; // base alargada orgânica
      const taper = (THREE.MathUtils.lerp(1.18, 0.5, t) + baseFlare) * ringWave;
      tPos.setXYZ(
        i,
        center.x + (tPos.getX(i) - center.x) * taper,
        y,
        center.z + (tPos.getZ(i) - center.z) * taper
      );
    }
    trunkGeo.computeVertexNormals();

    const trunkMat = new THREE.MeshStandardMaterial({
      color: '#a78360',
      map: this._barkTex.map,
      bumpMap: this._barkTex.bumpMap,
      bumpScale: 0.09,
      roughness: 0.9,
    });
    const trunkMesh = new THREE.Mesh(trunkGeo, trunkMat);
    trunkMesh.castShadow = true;
    trunkMesh.receiveShadow = true;
    pivot.add(trunkMesh);

    // Raízes orgânicas se entrelaçando na areia na base do coqueiro
    for (let r = 0; r < 5; r++) {
      const ra = (r / 5) * Math.PI * 2 + idx * 0.5;
      const rootCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(Math.cos(ra) * 0.15, 0.42, Math.sin(ra) * 0.15),
        new THREE.Vector3(Math.cos(ra) * 0.48, 0.16, Math.sin(ra) * 0.48),
        new THREE.Vector3(Math.cos(ra) * 0.78, -0.08, Math.sin(ra) * 0.78),
      ]);
      const rootMesh = new THREE.Mesh(new THREE.TubeGeometry(rootCurve, 8, 0.065, 7, false), trunkMat);
      rootMesh.castShadow = true;
      pivot.add(rootMesh);
    }

    const crownPos = trunkCurve.getPoint(1);
    const crownGroup = new THREE.Group();
    crownGroup.position.copy(crownPos);
    pivot.add(crownGroup);

    // Coração fibroso da copa (onde as palmas e cocos brotam)
    const heartMat = new THREE.MeshStandardMaterial({ color: '#5c432b', roughness: 0.95 });
    const heart = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 14), heartMat);
    heart.scale.set(1.0, 1.25, 1.0);
    heart.position.y = -0.05;
    crownGroup.add(heart);

    // Constrói 10 palmas ricas com nervura central curva + folíolos individuais inclinados!
    const frondPositions = [];
    const frondColors = [];
    const frondIndices = [];
    let vertOffset = 0;

    const cStem = new THREE.Color('#6f9642');
    const cLeafMid = new THREE.Color('#478f48');
    const cLeafSun = new THREE.Color('#74b554');
    const cLeafTip = new THREE.Color('#3c783f');
    const tmpC = new THREE.Color();

    const frondCount = 10;
    const stemMat = new THREE.MeshStandardMaterial({ color: '#6b8e43', roughness: 0.75 });

    for (let f = 0; f < frondCount; f++) {
      const isLower = f % 2 === 0;
      const angle = (f / frondCount) * Math.PI * 2 + idx * 0.37;
      const dirX = Math.cos(angle);
      const dirZ = Math.sin(angle);
      const sideX = -dirZ;
      const sideZ = dirX;

      const len = isLower ? 2.85 : 2.35;
      const peakY = isLower ? 0.68 : 1.05;
      const tipY = isLower ? -0.78 : -0.15;

      const spineCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.06, 0),
        new THREE.Vector3(dirX * len * 0.35, peakY, dirZ * len * 0.35),
        new THREE.Vector3(dirX * len * 0.74, peakY * 0.35 + tipY * 0.3, dirZ * len * 0.74),
        new THREE.Vector3(dirX * len, tipY, dirZ * len),
      ]);

      // Nervura central fina da palma
      const spineMesh = new THREE.Mesh(new THREE.TubeGeometry(spineCurve, 12, 0.032, 6, false), stemMat);
      spineMesh.castShadow = true;
      crownGroup.add(spineMesh);

      // 15 pares de folíolos individuais ao longo da nervura (30 folíolos por palma!)
      const pairCount = 15;
      for (let p = 1; p <= pairCount; p++) {
        const t = p / (pairCount + 1);
        const pt = spineCurve.getPoint(t);
        const tang = spineCurve.getTangent(t);
        // Largura dos folíolos cresce no meio da palma e afina perto da ponta e da base
        const envelope = Math.sin(t * Math.PI);
        const leafLen = (0.28 + envelope * 0.76) * (isLower ? 1.0 : 0.88);
        const leafHalfW = 0.048 + envelope * 0.036;

        for (const side of [-1, 1]) {
          // Direção do folíolo: abre lateralmente, aponta levemente para frente e cai delicadamente
          const outX = sideX * side * 0.82 + tang.x * 0.42;
          const outZ = sideZ * side * 0.82 + tang.z * 0.42;
          const outLen = Math.hypot(outX, outZ) || 1;
          const lx = outX / outLen;
          const lz = outZ / outLen;

          const baseA = [pt.x - tang.x * leafHalfW, pt.y - tang.y * leafHalfW, pt.z - tang.z * leafHalfW];
          const baseB = [pt.x + tang.x * leafHalfW, pt.y + tang.y * leafHalfW, pt.z + tang.z * leafHalfW];
          const midPt = [
            pt.x + lx * leafLen * 0.55,
            pt.y - leafLen * 0.12 + 0.04,
            pt.z + lz * leafLen * 0.55,
          ];
          const tipPt = [
            pt.x + lx * leafLen,
            pt.y - leafLen * 0.48,
            pt.z + lz * leafLen,
          ];

          frondPositions.push(...baseA, ...baseB, ...midPt, ...tipPt);

          tmpC.copy(cLeafMid).lerp(isLower ? cLeafTip : cLeafSun, t * 0.7 + (side > 0 ? 0.15 : 0));
          frondColors.push(
            cStem.r, cStem.g, cStem.b,
            cStem.r, cStem.g, cStem.b,
            tmpC.r, tmpC.g, tmpC.b,
            cLeafTip.r, cLeafTip.g, cLeafTip.b
          );

          // 2 triângulos formando cada folíolo curvado e afilado
          frondIndices.push(vertOffset, vertOffset + 1, vertOffset + 2);
          frondIndices.push(vertOffset + 1, vertOffset + 3, vertOffset + 2);
          frondIndices.push(vertOffset, vertOffset + 2, vertOffset + 3);
          vertOffset += 4;
        }
      }
    }

    const leavesGeo = new THREE.BufferGeometry();
    leavesGeo.setAttribute('position', new THREE.Float32BufferAttribute(frondPositions, 3));
    leavesGeo.setAttribute('color', new THREE.Float32BufferAttribute(frondColors, 3));
    leavesGeo.setIndex(frondIndices);
    leavesGeo.computeVertexNormals();

    const leavesMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.62,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const leavesMesh = new THREE.Mesh(leavesGeo, leavesMat);
    leavesMesh.castShadow = true;
    leavesMesh.receiveShadow = true;
    crownGroup.add(leavesMesh);

    // Cacho detalhado de 5 cocos verdes e maduros sob a copa
    const greenCocoMat = new THREE.MeshStandardMaterial({ color: '#56913b', roughness: 0.45 });
    const ripeCocoMat = new THREE.MeshStandardMaterial({ color: '#7a8a38', roughness: 0.52 });
    for (let c = 0; c < 5; c++) {
      const ca = (c / 5) * Math.PI * 2 + idx;
      const coco = new THREE.Mesh(new THREE.SphereGeometry(0.185, 14, 12), c % 3 === 0 ? ripeCocoMat : greenCocoMat);
      coco.scale.set(0.9, 1.15, 0.9);
      coco.position.set(Math.cos(ca) * 0.28, -0.24 - (c % 2) * 0.07, Math.sin(ca) * 0.28);
      coco.castShadow = true;
      crownGroup.add(coco);
    }

    const palmObj = {
      id: `palm_${idx}`,
      x: spec.x,
      z: spec.z,
      baseY,
      pivot,
      crownGroup,
      shakeAngle: 0,
      shakeVel: 0,
      cooldown: 0,
      windPhase: idx * 1.37,
    };
    this.palms.push(palmObj);

    this.interactables.push({
      id: `interact_palm_${idx}`,
      radius: 2.75,
      priority: 0.3,
      icon: 'palm',
      getPosition: () => new THREE.Vector3(palmObj.x, palmObj.baseY + 1.1, palmObj.z),
      canInteract: () => palmObj.cooldown <= 0,
      getLabel: () => 'Balançar coqueiro',
      onInteract: (ctx) => {
        this.shakePalmAndDropCoconut(palmObj, ctx?.soundEngine);
      },
    });
  }

  shakePalmAndDropCoconut(palmObj, soundEngine = null) {
    if (soundEngine) this._latestSoundEngine = soundEngine;
    palmObj.shakeVel = 3.8;
    palmObj.cooldown = 1.4;
    soundEngine?.playPalmShake();

    palmObj.crownGroup.updateMatrixWorld(true);
    const dropPos = new THREE.Vector3(0, -0.35, 0).applyMatrix4(palmObj.crownGroup.matrixWorld);

    if (this.coconuts.length >= 12) {
      const oldest = this.coconuts.shift();
      this._removeCoconutEntity(oldest);
    }

    const cocoGroup = this._createCoconutWithStrawMesh();
    cocoGroup.position.copy(dropPos);
    this.root.add(cocoGroup);

    const angle = Math.random() * Math.PI * 2;
    const speed = 1.4 + Math.random() * 1.4;
    const cocoId = `coconut_${++this._coconutCounter}`;

    const entity = {
      id: cocoId,
      mesh: cocoGroup,
      position: dropPos.clone(),
      velocity: new THREE.Vector3(Math.cos(angle) * speed, 0.8, Math.sin(angle) * speed),
      radius: 0.21,
      settled: false,
      inWater: false,
      consumed: false,
      bounces: 0,
      interactable: null,
    };

    entity.interactable = {
      id: `drink_${cocoId}`,
      radius: 2.35,
      priority: 1.4,
      icon: 'coconut',
      getPosition: () => entity.position.clone(),
      canInteract: () => !entity.consumed && entity.position.y < this.getGroundHeight(entity.position.x, entity.position.z) + 1.2,
      getLabel: () => 'Beber água de coco',
      onInteract: (ctx) => {
        this._drinkCoconut(entity, ctx);
      },
    };

    this.coconuts.push(entity);
    this.interactables.push(entity.interactable);
    return entity;
  }

  _createCoconutWithStrawMesh() {
    const group = new THREE.Group();

    const shellPts = [
      new THREE.Vector2(0.01, -0.21),
      new THREE.Vector2(0.13, -0.19),
      new THREE.Vector2(0.20, -0.07),
      new THREE.Vector2(0.205, 0.05),
      new THREE.Vector2(0.16, 0.16),
      new THREE.Vector2(0.105, 0.19),
    ];
    const shell = new THREE.Mesh(
      new THREE.LatheGeometry(shellPts, 20),
      new THREE.MeshStandardMaterial({ color: '#538e3d', roughness: 0.45 })
    );
    shell.castShadow = true;
    shell.receiveShadow = true;
    group.add(shell);

    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.095, 0.022, 10, 20),
      new THREE.MeshStandardMaterial({ color: '#f7f3e8', roughness: 0.65 })
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.185;
    group.add(rim);

    const waterDisc = new THREE.Mesh(
      new THREE.CircleGeometry(0.088, 16),
      new THREE.MeshStandardMaterial({
        color: '#b8f4f7',
        roughness: 0.12,
        metalness: 0.1,
        emissive: new THREE.Color('#47c8cf'),
        emissiveIntensity: 0.25,
      })
    );
    waterDisc.rotation.x = -Math.PI / 2;
    waterDisc.position.y = 0.18;
    group.add(waterDisc);

    const strawCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.01, 0.12, 0),
      new THREE.Vector3(0.02, 0.34, 0),
      new THREE.Vector3(0.05, 0.42, 0.02),
      new THREE.Vector3(0.16, 0.46, 0.04),
    ]);
    const strawMesh = new THREE.Mesh(
      new THREE.TubeGeometry(strawCurve, 18, 0.016, 10, false),
      new THREE.MeshStandardMaterial({ color: '#ff6b57', roughness: 0.35 })
    );
    strawMesh.castShadow = true;
    group.add(strawMesh);

    const strawStripe = new THREE.Mesh(
      new THREE.TorusGeometry(0.018, 0.007, 8, 14),
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.3 })
    );
    strawStripe.position.set(0.036, 0.385, 0.01);
    strawStripe.rotation.x = Math.PI / 2.6;
    group.add(strawStripe);

    const umbrella = new THREE.Mesh(
      new THREE.ConeGeometry(0.075, 0.038, 12),
      new THREE.MeshStandardMaterial({ color: '#ffd45e', roughness: 0.45, side: THREE.DoubleSide })
    );
    umbrella.position.set(-0.07, 0.31, -0.02);
    umbrella.rotation.z = 0.35;
    group.add(umbrella);

    return group;
  }

  _drinkCoconut(entity, ctx) {
    if (entity.consumed) return;
    entity.consumed = true;

    const idx = this.coconuts.indexOf(entity);
    if (idx !== -1) this.coconuts.splice(idx, 1);
    const iIdx = this.interactables.indexOf(entity.interactable);
    if (iIdx !== -1) this.interactables.splice(iIdx, 1);

    this.root.remove(entity.mesh);
    ctx?.soundEngine?.playDrinkSip();

    if (ctx?.playerPhysics) {
      this._spawnDrinkSparkles(ctx.playerPhysics.position);
    }

    if (ctx?.characterModel) {
      ctx.characterModel.startDrinkingItem(entity.mesh, () => {
        entity.mesh.traverse((o) => {
          if (o.geometry) o.geometry.dispose();
          if (o.material) o.material.dispose();
        });
      });
    }
  }

  _removeCoconutEntity(entity) {
    this.root.remove(entity.mesh);
    const iIdx = this.interactables.indexOf(entity.interactable);
    if (iIdx !== -1) this.interactables.splice(iIdx, 1);
    entity.mesh.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
  }

  _spawnDrinkSparkles(pos) {
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.055, 0),
        new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? '#7ef3f0' : '#ffe38f',
          transparent: true,
          opacity: 0.95,
        })
      );
      const a = Math.random() * Math.PI * 2;
      m.position.set(
        pos.x + Math.cos(a) * (0.3 + Math.random() * 0.45),
        pos.y + 1.0 + Math.random() * 0.6,
        pos.z + Math.sin(a) * (0.3 + Math.random() * 0.45)
      );
      this.root.add(m);
      this.drinkSparkles.push({
        mesh: m,
        velY: 0.9 + Math.random() * 0.9,
        age: 0,
        duration: 1.4 + Math.random() * 0.5,
      });
    }
  }

  /**
   * Fogueira praiana super detalhada:
   * - Anel de pedras lisas texturizadas + leito de cinzas e brasas pulsantes em GLSL
   * - Troncos retorcidos com pontas carbonizadas brilhando em brasa
   * - 3 camadas de línguas de fogo em ShaderMaterial orgânico animado (núcleo branco-ouro -> laranja -> pontas dançantes)
   * - Faíscas luminosas subindo e espiralando + fumaça suave ao vento
   * - Troncos-banco curvos ao redor e tapete circular de palha trançada!
   */
  _buildDetailedCampfire(x, z) {
    const y = this._computeTerrainHeight(x, z);
    const group = new THREE.Group();
    group.position.set(x, y, z);
    this.root.add(group);

    // 1. Anel orgânico de 13 pedras de rio texturizadas com variação de tamanho e altura
    const stoneMat = new THREE.MeshStandardMaterial({
      color: '#8f897f',
      map: this._rockTex.map,
      bumpMap: this._rockTex.bumpMap,
      bumpScale: 0.08,
      roughness: 0.92,
    });
    for (let i = 0; i < 13; i++) {
      const a = (i / 13) * Math.PI * 2;
      const rad = 0.2 + (i % 3) * 0.045;
      const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(rad, 2), stoneMat);
      rock.scale.set(1.25, 0.72 + (i % 2) * 0.14, 0.95);
      rock.position.set(Math.cos(a) * 0.92, 0.08, Math.sin(a) * 0.92);
      rock.rotation.set(0.15 * (i % 2), a + 0.3, 0.1);
      rock.castShadow = true;
      rock.receiveShadow = true;
      group.add(rock);
    }

    // 2. Leito de brasas pulsantes em shader GLSL
    const emberUniforms = {
      uTime: { value: 0 },
      uLit: { value: 1.0 },
    };
    const emberGeo = new THREE.CircleGeometry(0.84, 32);
    emberGeo.rotateX(-Math.PI / 2);
    const ePos = emberGeo.attributes.position;
    for (let i = 0; i < ePos.count; i++) {
      const ex = ePos.getX(i);
      const ez = ePos.getZ(i);
      const dist = Math.hypot(ex, ez);
      const mound = Math.cos(clamp(dist / 0.84, 0, 1) * Math.PI * 0.5) * 0.16;
      ePos.setY(i, mound + Math.sin(ex * 12) * Math.cos(ez * 12) * 0.015);
    }
    emberGeo.computeVertexNormals();

    const emberMat = new THREE.ShaderMaterial({
      uniforms: emberUniforms,
      vertexShader: /* glsl */ `
        varying vec2 vPos;
        void main() {
          vPos = position.xz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vPos;
        uniform float uTime;
        uniform float uLit;
        void main() {
          float r = length(vPos) / 0.84;
          float n = sin(vPos.x * 16.0 + uTime * 1.2) * cos(vPos.y * 15.0 - uTime * 0.9) * 0.5 + 0.5;
          float crack = smoothstep(0.35, 0.85, n) * (1.0 - r * 0.85);
          float pulse = 0.78 + 0.22 * sin(uTime * 3.8 + r * 5.0);
          vec3 ash = vec3(0.11, 0.09, 0.09);
          vec3 glow = mix(vec3(0.95, 0.24, 0.04), vec3(1.5, 0.85, 0.25), crack);
          vec3 col = mix(ash, glow * pulse, crack * uLit);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const emberBed = new THREE.Mesh(emberGeo, emberMat);
    emberBed.position.y = 0.02;
    group.add(emberBed);

    // 3. Troncos curvos de madeira carbonizada com pontas em brasa
    const logMat = new THREE.MeshStandardMaterial({
      color: '#4e3522',
      map: this._woodTex,
      roughness: 0.94,
    });
    const charredTipMat = new THREE.MeshStandardMaterial({
      color: '#2a1a12',
      emissive: new THREE.Color('#ff4d0a'),
      emissiveIntensity: 1.1,
      roughness: 0.85,
    });

    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.2;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(Math.cos(a) * 0.68, 0.08, Math.sin(a) * 0.68),
        new THREE.Vector3(Math.cos(a) * 0.34, 0.22 + (i % 2) * 0.05, Math.sin(a) * 0.34),
        new THREE.Vector3(Math.cos(a + 0.3) * 0.08, 0.44 + (i % 3) * 0.05, Math.sin(a + 0.3) * 0.08),
      ]);
      const logMesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.068, 9, false), logMat);
      logMesh.castShadow = true;
      group.add(logMesh);

      // Pontinha incandescente no centro da fogueira
      const tipPos = curve.getPoint(0.95);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.068, 8, 8), charredTipMat);
      tip.position.copy(tipPos);
      group.add(tip);
    }

    // 4. Chamas orgânicas vivas em ShaderMaterial (3 línguas entrelaçadas de fogo real!)
    const flameGroup = new THREE.Group();
    group.add(flameGroup);

    const flameUniforms = {
      uTime: { value: 0 },
    };

    const flameMat = new THREE.ShaderMaterial({
      uniforms: flameUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying float vHeight;
        uniform float uTime;
        void main() {
          vUv = uv;
          vec3 p = position;
          float h = clamp(p.y / 1.15, 0.0, 1.0);
          vHeight = h;
          float swayX = sin(uTime * 6.8 + p.y * 5.2 + p.z * 4.0) * 0.14 * h * h;
          float swayZ = cos(uTime * 5.9 + p.y * 4.8 + p.x * 4.0) * 0.12 * h * h;
          float pinch = mix(1.0, 0.22, pow(h, 1.35));
          p.x = p.x * pinch + swayX;
          p.z = p.z * pinch + swayZ;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying float vHeight;
        uniform float uTime;
        void main() {
          float n1 = sin(vUv.x * 18.0 + uTime * 7.5 + vHeight * 8.0) * 0.5 + 0.5;
          float n2 = cos(vHeight * 12.0 - uTime * 9.2 + sin(vUv.x * 10.0)) * 0.5 + 0.5;
          float shape = (1.0 - vHeight) * (0.68 + n1 * 0.25 + n2 * 0.22);
          float alpha = smoothstep(0.22, 0.68, shape) * smoothstep(0.0, 0.14, vHeight);

          vec3 coreCol = vec3(1.18, 0.96, 0.45); // dourado quente sem estourar tudo em branco
          vec3 midCol = vec3(1.05, 0.42, 0.06);  // laranja fogo rico
          vec3 tipCol = vec3(0.72, 0.12, 0.02);  // pontas rubi

          vec3 col = mix(coreCol, midCol, smoothstep(0.08, 0.48, vHeight));
          col = mix(col, tipCol, smoothstep(0.45, 0.90, vHeight));
          gl_FragColor = vec4(col, alpha * 0.88);
        }
      `,
    });

    // Geometria em gota orgânica via LatheGeometry (zero cones rígidos!)
    const flameProfile = [
      new THREE.Vector2(0.01, 0.0),
      new THREE.Vector2(0.32, 0.14),
      new THREE.Vector2(0.34, 0.32),
      new THREE.Vector2(0.24, 0.62),
      new THREE.Vector2(0.11, 0.92),
      new THREE.Vector2(0.01, 1.15),
    ];
    const flameGeo = new THREE.LatheGeometry(flameProfile, 18);

    const fMain = new THREE.Mesh(flameGeo, flameMat);
    fMain.position.y = 0.12;
    flameGroup.add(fMain);

    const fSide1 = new THREE.Mesh(flameGeo, flameMat);
    fSide1.scale.set(0.68, 0.78, 0.68);
    fSide1.position.set(0.14, 0.12, -0.09);
    fSide1.rotation.y = 2.1;
    flameGroup.add(fSide1);

    const fSide2 = new THREE.Mesh(flameGeo, flameMat);
    fSide2.scale.set(0.62, 0.72, 0.62);
    fSide2.position.set(-0.14, 0.12, 0.11);
    fSide2.rotation.y = 4.2;
    flameGroup.add(fSide2);

    const fireLight = new THREE.PointLight('#ff8f3a', 3.6, 17, 1.55);
    fireLight.position.set(0, 1.15, 0);
    group.add(fireLight);

    // 5. Dois bancos aconchegantes de tronco praiano ao redor da fogueira + esteira circular trançada
    const benchMat = new THREE.MeshStandardMaterial({
      color: '#b79c7d',
      map: this._woodTex,
      roughness: 0.88,
    });
    [
      { dx: -2.25, dz: 1.45, rot: 0.62 },
      { dx: 2.35, dz: 1.35, rot: -0.55 },
    ].forEach((b, idx) => {
      const bx = x + b.dx;
      const bz = z + b.dz;
      const by = this._computeTerrainHeight(bx, bz);
      const benchCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.95, 0.16, 0.06),
        new THREE.Vector3(0, 0.22, -0.05),
        new THREE.Vector3(0.95, 0.16, 0.05),
      ]);
      const bench = new THREE.Mesh(new THREE.TubeGeometry(benchCurve, 14, 0.22, 12, false), benchMat);
      bench.position.set(bx, by, bz);
      bench.rotation.y = b.rot;
      bench.castShadow = true;
      bench.receiveShadow = true;
      this.root.add(bench);
      // Bancos também são baixinhos e escaláveis!
      this.climbableRocks.push({
        x: bx,
        z: bz,
        baseY: by,
        rx: 1.05,
        rz: 0.42,
        h: 0.42,
        rot: b.rot,
        tag: `campfire_bench_${idx}`,
      });
    });

    // Esteira trançada circular de palha perto da fogueira
    const matX = x + 0.2;
    const matZ = z + 3.0;
    const matY = this._computeTerrainHeight(matX, matZ);
    const wovenMat = new THREE.Mesh(
      new THREE.CircleGeometry(1.38, 36),
      new THREE.MeshStandardMaterial({
        map: this._matTex,
        color: '#f2e4c7',
        roughness: 0.92,
      })
    );
    wovenMat.rotation.x = -Math.PI / 2;
    wovenMat.position.set(matX, matY + 0.03, matZ);
    wovenMat.receiveShadow = true;
    this.root.add(wovenMat);

    this.campfire = {
      x,
      y,
      z,
      lit: true,
      flameGroup,
      flameUniforms,
      emberUniforms,
      charredTipMat,
      light: fireLight,
      sparkTimer: 0,
      smokeTimer: 0,
    };

    this.solidColliders.push({ x, z, r: 0.92, minY: y, maxY: y + 0.95 });

    this.interactables.push({
      id: 'interact_campfire',
      radius: 2.85,
      priority: 0.45,
      icon: 'fire',
      getPosition: () => new THREE.Vector3(x, y + 0.5, z),
      canInteract: () => true,
      getLabel: () => (this.campfire.lit ? 'Apagar fogueira' : 'Acender fogueira'),
      onInteract: (ctx) => {
        this.campfire.lit = !this.campfire.lit;
        this.campfire.flameGroup.visible = this.campfire.lit;
        ctx?.soundEngine?.playFireToggle(this.campfire.lit);
      },
    });
  }

  _buildCoastalLanterns() {
    const spots = [
      { x: -3.5, z: 4.5 },
      { x: 1.5, z: -1.8 },
      { x: 4.2, z: -5.2 },
    ];
    const postMat = new THREE.MeshStandardMaterial({ color: '#8d6e4c', map: this._woodTex, roughness: 0.85 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: '#fff4d2',
      emissive: new THREE.Color('#ffbe66'),
      emissiveIntensity: 0.2,
      roughness: 0.22,
    });

    spots.forEach((s) => {
      const y = this._computeTerrainHeight(s.x, s.z);
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.08, 0.9, 0),
        new THREE.Vector3(0.28, 1.58, 0),
        new THREE.Vector3(0.52, 1.44, 0),
      ]);
      const post = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.055, 10, false), postMat);
      post.position.set(s.x, y - 0.05, s.z);
      post.castShadow = true;
      this.root.add(post);

      const orbMat = glassMat.clone();
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 14), orbMat);
      orb.position.set(s.x + 0.52, y + 1.28, s.z);
      this.root.add(orb);

      const light = new THREE.PointLight('#ffbd69', 0, 9.5, 1.8);
      light.position.copy(orb.position);
      this.root.add(light);

      this.lanternLights.push({ light, orbMat });
    });
  }

  _buildFloraAndBeachMicroDetails() {
    // 1. Arbustos tropicais de folhas largas + flores de hibisco coral/amarelas
    const bushMat = new THREE.MeshStandardMaterial({ color: '#458a48', roughness: 0.68, side: THREE.DoubleSide });
    const coralFlowerMat = new THREE.MeshStandardMaterial({ color: '#ff6f69', roughness: 0.48, side: THREE.DoubleSide });
    const goldFlowerMat = new THREE.MeshStandardMaterial({ color: '#ffd35a', roughness: 0.48, side: THREE.DoubleSide });

    for (let b = 0; b < 24; b++) {
      const a = (b / 24) * Math.PI * 2 + 0.18;
      const r = 4.2 + (b % 5) * 2.3;
      const bx = Math.cos(a) * r + 1.5;
      const bz = Math.sin(a) * r - 1.5;
      const by = this._computeTerrainHeight(bx, bz);
      if (by < 1.02) continue;

      const tuft = new THREE.Group();
      tuft.position.set(bx, by - 0.04, bz);
      for (let leaf = 0; leaf < 7; leaf++) {
        const la = (leaf / 7) * Math.PI * 2 + b;
        const c = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 0, 0),
          new THREE.Vector3(Math.cos(la) * 0.36, 0.46, Math.sin(la) * 0.36),
          new THREE.Vector3(Math.cos(la) * 0.72, 0.16, Math.sin(la) * 0.72),
        ]);
        const lg = new THREE.TubeGeometry(c, 8, 0.095, 6, false);
        lg.scale(1, 0.28, 1);
        const lm = new THREE.Mesh(lg, bushMat);
        lm.castShadow = true;
        tuft.add(lm);
      }

      // Flores tropicais orgânicas em parte dos arbustos
      if (b % 3 === 0) {
        const fMat = b % 6 === 0 ? coralFlowerMat : goldFlowerMat;
        for (let fl = 0; fl < 2; fl++) {
          const flower = new THREE.Group();
          flower.position.set((fl - 0.5) * 0.38, 0.42 + fl * 0.08, (fl === 0 ? 0.2 : -0.18));
          for (let p = 0; p < 5; p++) {
            const pa = (p / 5) * Math.PI * 2;
            const petal = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), fMat);
            petal.scale.set(1.3, 0.35, 0.9);
            petal.position.set(Math.cos(pa) * 0.08, 0, Math.sin(pa) * 0.08);
            petal.rotation.y = -pa;
            flower.add(petal);
          }
          tuft.add(flower);
        }
      }
      this.root.add(tuft);
    }

    // 2. Estrelas-do-mar, conchas espirais e seixos lisos espalhados pela areia úmida
    const starMat = new THREE.MeshStandardMaterial({ color: '#ec775c', roughness: 0.62 });
    const shellMat = new THREE.MeshStandardMaterial({ color: '#f8efe6', roughness: 0.42 });
    const pebbleMat = new THREE.MeshStandardMaterial({ color: '#a59e93', roughness: 0.78 });

    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2 + 0.22;
      const r = 15.2 + (i % 4) * 1.35;
      const sx = Math.cos(a) * r;
      const sz = Math.sin(a) * r;
      const sy = this._computeTerrainHeight(sx, sz);
      if (sy < 0.04 || sy > 1.25) continue;

      if (i % 3 === 0) {
        const shape = new THREE.Shape();
        for (let k = 0; k < 10; k++) {
          const ang = (k / 10) * Math.PI * 2;
          const rad = k % 2 === 0 ? 0.24 : 0.095;
          const px = Math.cos(ang) * rad;
          const py = Math.sin(ang) * rad;
          if (k === 0) shape.moveTo(px, py);
          else shape.lineTo(px, py);
        }
        shape.closePath();
        const sg = new THREE.ExtrudeGeometry(shape, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 3 });
        sg.rotateX(-Math.PI / 2);
        const star = new THREE.Mesh(sg, starMat);
        star.position.set(sx, sy + 0.02, sz);
        star.rotation.y = i;
        this.root.add(star);
      } else if (i % 3 === 1) {
        const shell = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.25, 14), shellMat);
        shell.position.set(sx, sy + 0.06, sz);
        shell.rotation.set(Math.PI / 2.2, i * 1.2, 0.4);
        this.root.add(shell);
      } else {
        const peb = new THREE.Mesh(new THREE.SphereGeometry(0.12 + (i % 3) * 0.04, 10, 8), pebbleMat);
        peb.scale.set(1.3, 0.48, 1.0);
        peb.position.set(sx, sy + 0.02, sz);
        peb.rotation.y = i;
        this.root.add(peb);
      }
    }
  }

  _buildSeagulls() {
    const birdMat = new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide });
    for (let i = 0; i < 6; i++) {
      const bird = new THREE.Group();
      const wingL = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.65, 6), birdMat);
      wingL.rotation.z = Math.PI / 2;
      wingL.position.x = -0.3;
      const wingR = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.65, 6), birdMat);
      wingR.rotation.z = -Math.PI / 2;
      wingR.position.x = 0.3;
      bird.add(wingL, wingR);
      this.root.add(bird);

      this.seagulls.push({
        group: bird,
        wingL,
        wingR,
        orbitR: 13 + i * 3.5,
        height: 12.0 + (i % 3) * 2.4,
        speed: 0.22 + (i % 3) * 0.05,
        phase: i * 1.2,
      });
    }
  }

  _buildFireflies() {
    const count = 80;
    const pos = new Float32Array(count * 3);
    this.fireflySeeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 2 + Math.random() * 15;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      pos[i * 3] = x;
      pos[i * 3 + 1] = Math.max(0.6, this._computeTerrainHeight(x, z)) + 0.45 + Math.random() * 2.6;
      pos[i * 3 + 2] = z;
      this.fireflySeeds[i] = Math.random() * Math.PI * 2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(this.fireflySeeds, 1));

    this.fireflyUniforms = {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1 },
    };

    // Vaga-lumes perfeitamente circulares com aura dourada-esverdeada suave (ZERO quadrados!)
    this.fireflyMat = new THREE.ShaderMaterial({
      uniforms: this.fireflyUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float aPhase;
        varying float vPulse;
        uniform float uTime;
        uniform float uPixelRatio;
        void main() {
          vPulse = 0.45 + 0.55 * sin(uTime * 2.4 + aPhase * 3.1);
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPos;
          gl_PointSize = clamp((130.0 / max(1.5, -mvPos.z)) * uPixelRatio * (0.75 + vPulse * 0.4), 4.0, 26.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vPulse;
        uniform float uOpacity;
        void main() {
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          if (d > 0.5) discard;
          float core = exp(-d * d * 28.0);
          float glow = exp(-d * 5.8) * 0.65;
          vec3 col = mix(vec3(0.85, 1.0, 0.48), vec3(1.0, 0.94, 0.62), core);
          float alpha = (core + glow) * vPulse * uOpacity;
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
        }
      `,
    });
    this.fireflies = new THREE.Points(geo, this.fireflyMat);
    this.root.add(this.fireflies);
  }

  registerPhysics(physicsWorld) {
    super.registerPhysics(physicsWorld);

    // Troncos dos coqueiros
    this.palms.forEach((p) => {
      physicsWorld.addCylinder(p.x, p.z, 0.34, p.baseY, p.baseY + 5.0, p.id);
    });

    // Fogueira (anel de pedras bloqueia entrar dentro do fogo)
    this.solidColliders.forEach((c, idx) => {
      physicsWorld.addCylinder(c.x, c.z, c.r, c.minY, c.maxY, `solid_beach_${idx}`);
    });

    // Pedras costeiras ESCALÁVEIS + bancos da fogueira!
    this.climbableRocks.forEach((r) => {
      physicsWorld.addClimbableRock(r.x, r.z, r.baseY, r.rx, r.rz, r.h, r.rot, r.tag);
    });

    // Píer orgânico de madeira totalmente caminhável!
    if (this.pierSpec) {
      const ps = this.pierSpec;
      physicsWorld.addWalkableSurface((wx, wz) => {
        const along = wx * ps.dirX + wz * ps.dirZ;
        if (along < ps.startR - 0.3 || along > ps.endR + 0.3) return -Infinity;
        const across = wx * ps.rightX + wz * ps.rightZ;
        if (Math.abs(across) > ps.halfWidth) return -Infinity;
        const t = clamp((along - ps.startR) / (ps.endR - ps.startR), 0, 1);
        const rampFactor = clamp(t / 0.22, 0, 1);
        const sandY = this._computeTerrainHeight(wx, wz);
        return THREE.MathUtils.lerp(Math.max(sandY + 0.05, 0.55), ps.deckY, rampFactor) + 0.06;
      }, 'wooden_pier');
    }
  }

  configureEnvironment(scene, renderer, bloomPass) {
    scene.fog = new THREE.FogExp2('#e8f2fa', 0.0052);
    if (this.dayNight) {
      this.dayNight.update(0, 0, scene, renderer, bloomPass);
    }
  }

  getSpawnPoint(spawnId = 'default') {
    if (spawnId === 'from-cave' && this.cavePortal) {
      const sp = this.cavePortal.getExitSpawn(3.1);
      sp.position.y = this.getGroundHeight(sp.position.x, sp.position.z);
      return sp;
    }
    if (this.returnPortal) {
      const sp = this.returnPortal.getExitSpawn(3.1);
      sp.position.y = this.getGroundHeight(sp.position.x, sp.position.z);
      return sp;
    }
    return {
      position: new THREE.Vector3(-6, this.getGroundHeight(-6, 6), 6),
      facingYaw: 0.7,
    };
  }

  advanceTimeOfDay() {
    if (!this.dayNight) return null;
    this.dayNight.advancePhase();
    return this.dayNight.getPhaseLabel();
  }

  getTimeOfDayLabel() {
    return this.dayNight ? this.dayNight.getPhaseLabel() : '';
  }

  onFootstep(worldPos, intensity = 0.5) {
    // Poeirinha suave de areia seca ao correr na praia
    if (worldPos.y < 0.25 || worldPos.y > 1.35 || intensity < 0.45) return;
    if (this.sandPuffs.length > 24) return;
    const puff = new THREE.Mesh(
      new THREE.SphereGeometry(0.065, 6, 6),
      new THREE.MeshBasicMaterial({ color: '#f3e1ba', transparent: true, opacity: 0.45 })
    );
    puff.position.set(worldPos.x, worldPos.y + 0.08, worldPos.z);
    this.root.add(puff);
    this.sandPuffs.push({
      mesh: puff,
      vy: 0.45 + Math.random() * 0.35,
      age: 0,
      duration: 0.48,
    });
  }

  onWaterSplash(worldPos, intensity = 0.5) {
    const rippleGeo = new THREE.PlaneGeometry(0.95, 0.95);
    rippleGeo.rotateX(-Math.PI / 2);
    const rippleMat = new THREE.MeshBasicMaterial({
      map: this._rippleTex,
      color: '#e8fbff',
      transparent: true,
      opacity: clamp(0.45 * intensity + 0.14, 0.16, 0.62),
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const ring = new THREE.Mesh(rippleGeo, rippleMat);
    ring.position.set(worldPos.x, worldPos.y + 0.04, worldPos.z);
    ring.renderOrder = 3;
    this.root.add(ring);
    this.waterRipples.push({
      mesh: ring,
      age: 0,
      duration: 1.05,
      maxScale: 2.8 + intensity * 2.4,
      baseOpacity: rippleMat.opacity,
    });

    const dropCount = Math.min(9, Math.floor(3 + intensity * 6));
    for (let i = 0; i < dropCount; i++) {
      const d = new THREE.Mesh(
        new THREE.SphereGeometry(0.048, 6, 6),
        new THREE.MeshBasicMaterial({ color: '#e4fbff', transparent: true, opacity: 0.85 })
      );
      const a = Math.random() * Math.PI * 2;
      const spd = (0.7 + Math.random() * 1.5) * intensity;
      d.position.set(worldPos.x, worldPos.y + 0.08, worldPos.z);
      this.root.add(d);
      this.splashParticles.push({
        mesh: d,
        vx: Math.cos(a) * spd,
        vy: (1.6 + Math.random() * 2.0) * intensity,
        vz: Math.sin(a) * spd,
        age: 0,
        duration: 0.58,
      });
    }
  }

  update(dt, elapsedTime, _playerPhysics, scene, renderer, bloomPass) {
    // 1. Ciclo Dia e Noite
    if (this.dayNight) {
      this.dayNight.update(dt, elapsedTime, scene, renderer, bloomPass);
      this.oceanUniforms.uSunDir.value.copy(this.dayNight.sunDirection);
      this.oceanUniforms.uMoonDir.value.copy(this.dayNight.moonDirection);
      this.oceanUniforms.uSunColor.value.copy(this.dayNight.sunColor);
      this.oceanUniforms.uNightFactor.value = this.dayNight.nightFactor;
      this.oceanUniforms.uFogColor.value.copy(this.dayNight.fogColor);
    }
    this.oceanUniforms.uTime.value = elapsedTime;

    const nightFactor = this.dayNight ? this.dayNight.nightFactor : 0;

    // 2. Balanço orgânico dos coqueiros
    for (let i = 0; i < this.palms.length; i++) {
      const p = this.palms[i];
      if (p.cooldown > 0) p.cooldown = Math.max(0, p.cooldown - dt);

      const springAcc = -42 * p.shakeAngle - 4.8 * p.shakeVel;
      p.shakeVel += springAcc * dt;
      p.shakeAngle += p.shakeVel * dt;

      const breeze = Math.sin(elapsedTime * 1.15 + p.windPhase) * 0.025;
      p.pivot.rotation.z = breeze + p.shakeAngle * 0.14;
      p.pivot.rotation.x = Math.cos(elapsedTime * 0.9 + p.windPhase) * 0.018;
    }

    // 3. Física real dos cocos caídos (areia + flutuação no mar)
    for (let i = 0; i < this.coconuts.length; i++) {
      const c = this.coconuts[i];
      if (c.consumed) continue;

      const groundY = this.getGroundHeight(c.position.x, c.position.z);
      const waterY = this.getWaterHeight(c.position.x, c.position.z, elapsedTime);
      const isFloatingZone = waterY > groundY + 0.08 && c.position.y <= waterY + 0.06;

      if (isFloatingZone) {
        if (!c.inWater) {
          c.inWater = true;
          this.onWaterSplash(new THREE.Vector3(c.position.x, waterY, c.position.z), 0.45);
          this._latestSoundEngine?.playWaterSplash(0.45);
        }
        const targetY = waterY - 0.04;
        const buoyAcc = (targetY - c.position.y) * 24 - c.velocity.y * 4.5;
        c.velocity.y += buoyAcc * dt;
        c.velocity.x = damp(c.velocity.x, 0, 2.5, dt);
        c.velocity.z = damp(c.velocity.z, 0, 2.5, dt);
        c.mesh.rotation.x = damp(c.mesh.rotation.x, Math.sin(elapsedTime * 2.2 + i) * 0.14, 5, dt);
        c.mesh.rotation.z = damp(c.mesh.rotation.z, Math.cos(elapsedTime * 1.9 + i) * 0.14, 5, dt);
      } else {
        c.inWater = false;
        c.velocity.y -= 18.5 * dt;

        if (c.position.y - c.radius <= groundY && c.velocity.y < 0) {
          const impact = -c.velocity.y;
          c.position.y = groundY + c.radius;
          if (impact > 1.35) {
            c.velocity.y = impact * 0.36;
            c.bounces++;
            this._latestSoundEngine?.playCoconutBounce(impact);
          } else {
            c.velocity.y = 0;
            c.settled = true;
          }
          const eps = 0.25;
          const slopeX = (this.getGroundHeight(c.position.x - eps, c.position.z) - this.getGroundHeight(c.position.x + eps, c.position.z)) / (2 * eps);
          const slopeZ = (this.getGroundHeight(c.position.x, c.position.z - eps) - this.getGroundHeight(c.position.x, c.position.z + eps)) / (2 * eps);
          c.velocity.x += slopeX * 4.5 * dt;
          c.velocity.z += slopeZ * 4.5 * dt;
          c.velocity.x = damp(c.velocity.x, 0, 3.8, dt);
          c.velocity.z = damp(c.velocity.z, 0, 3.8, dt);

          const hSpeed = Math.hypot(c.velocity.x, c.velocity.z);
          if (hSpeed < 0.35) {
            c.mesh.rotation.x = damp(c.mesh.rotation.x, 0, 6, dt);
            c.mesh.rotation.z = damp(c.mesh.rotation.z, 0, 6, dt);
          } else {
            c.mesh.rotation.x += c.velocity.z * dt * 2.2;
            c.mesh.rotation.z -= c.velocity.x * dt * 2.2;
          }
        } else {
          c.mesh.rotation.x += dt * 1.4;
          c.mesh.rotation.z += dt * 0.9;
        }
      }

      c.position.addScaledVector(c.velocity, dt);
      c.mesh.position.copy(c.position);
    }

    // 4. Fogueira viva (shader de chamas, braseiro, faíscas subindo e fumaça suave)
    if (this.campfire) {
      this.campfire.flameUniforms.uTime.value = elapsedTime;
      this.campfire.emberUniforms.uTime.value = elapsedTime;
      this.campfire.emberUniforms.uLit.value = damp(
        this.campfire.emberUniforms.uLit.value,
        this.campfire.lit ? 1.0 : 0.08,
        3.5,
        dt
      );
      this.campfire.charredTipMat.emissiveIntensity = this.campfire.emberUniforms.uLit.value * 1.25;

      if (this.campfire.lit) {
        const flicker = 0.88 + Math.sin(elapsedTime * 14.2) * 0.08 + Math.cos(elapsedTime * 23.0) * 0.05;
        this.campfire.light.intensity = (3.1 + nightFactor * 3.0) * flicker;

        // Faíscas luminosas subindo em espiral
        this.campfire.sparkTimer -= dt;
        if (this.campfire.sparkTimer <= 0 && this.fireSparks.length < 28) {
          this.campfire.sparkTimer = 0.09 + Math.random() * 0.1;
          const spark = new THREE.Mesh(
            new THREE.SphereGeometry(0.026, 5, 5),
            new THREE.MeshBasicMaterial({ color: '#ffcb66', transparent: true, opacity: 1.0 })
          );
          spark.position.set(
            this.campfire.x + (Math.random() - 0.5) * 0.4,
            this.campfire.y + 0.48,
            this.campfire.z + (Math.random() - 0.5) * 0.4
          );
          this.root.add(spark);
          this.fireSparks.push({
            mesh: spark,
            vy: 1.15 + Math.random() * 0.9,
            swirl: Math.random() * Math.PI * 2,
            age: 0,
            duration: 1.3 + Math.random() * 0.9,
          });
        }

        // Fumaça difusa macia em Sprite radial (sem bolhas cinzas!)
        this.campfire.smokeTimer -= dt;
        if (this.campfire.smokeTimer <= 0 && this.fireSmoke.length < 12) {
          this.campfire.smokeTimer = 0.34 + Math.random() * 0.14;
          const smokeMat = new THREE.SpriteMaterial({
            map: this._smokeTex,
            color: '#d9d3ce',
            transparent: true,
            opacity: 0.22,
            depthWrite: false,
          });
          const smoke = new THREE.Sprite(smokeMat);
          smoke.scale.set(0.55, 0.55, 1);
          smoke.position.set(
            this.campfire.x + (Math.random() - 0.5) * 0.22,
            this.campfire.y + 1.05,
            this.campfire.z + (Math.random() - 0.5) * 0.22
          );
          this.root.add(smoke);
          this.fireSmoke.push({
            mesh: smoke,
            driftX: 0.18 + Math.random() * 0.18,
            driftZ: (Math.random() - 0.5) * 0.18,
            age: 0,
            duration: 2.8 + Math.random() * 0.6,
          });
        }
      } else {
        this.campfire.light.intensity = damp(this.campfire.light.intensity, 0, 8, dt);
      }
    }

    // Atualiza faíscas e fumaça da fogueira
    for (let i = this.fireSparks.length - 1; i >= 0; i--) {
      const s = this.fireSparks[i];
      s.age += dt;
      if (s.age >= s.duration) {
        this.root.remove(s.mesh);
        s.mesh.geometry.dispose();
        s.mesh.material.dispose();
        this.fireSparks.splice(i, 1);
      } else {
        const t = s.age / s.duration;
        s.mesh.position.y += s.vy * dt;
        s.mesh.position.x += Math.sin(elapsedTime * 3.5 + s.swirl) * dt * 0.45;
        s.mesh.position.z += Math.cos(elapsedTime * 3.1 + s.swirl) * dt * 0.45;
        s.mesh.material.opacity = 1 - t;
        s.mesh.scale.setScalar(1 - t * 0.6);
      }
    }

    for (let i = this.fireSmoke.length - 1; i >= 0; i--) {
      const sm = this.fireSmoke[i];
      sm.age += dt;
      if (sm.age >= sm.duration) {
        this.root.remove(sm.mesh);
        sm.mesh.material.dispose();
        this.fireSmoke.splice(i, 1);
      } else {
        const t = sm.age / sm.duration;
        sm.mesh.position.y += dt * (0.72 - t * 0.2);
        sm.mesh.position.x += dt * sm.driftX;
        sm.mesh.position.z += dt * sm.driftZ;
        const sc = 0.55 + t * 1.9;
        sm.mesh.scale.set(sc, sc, 1);
        sm.mesh.material.opacity = Math.sin(t * Math.PI) * 0.22;
      }
    }

    // 5. Lanternas costeiras e lanterna do píer
    const lanternGlow = clamp(nightFactor * 1.35 + (this.dayNight ? this.dayNight.sunsetFactor * 0.65 : 0), 0, 1);
    for (let i = 0; i < this.lanternLights.length; i++) {
      const l = this.lanternLights[i];
      l.light.intensity = lanternGlow * (2.6 + Math.sin(elapsedTime * 3.1 + i) * 0.2);
      l.orbMat.emissiveIntensity = 0.18 + lanternGlow * 1.35;
    }

    // 6. Gaivotas diurnas e vaga-lumes noturnos circulares
    for (let i = 0; i < this.seagulls.length; i++) {
      const b = this.seagulls[i];
      b.group.visible = nightFactor < 0.72;
      const ang = elapsedTime * b.speed + b.phase;
      b.group.position.set(
        Math.cos(ang) * b.orbitR,
        b.height + Math.sin(elapsedTime * 0.9 + b.phase) * 0.8,
        Math.sin(ang) * b.orbitR
      );
      b.group.rotation.y = -ang;
      const flap = Math.sin(elapsedTime * 5.5 + b.phase) * 0.42;
      b.wingL.rotation.z = Math.PI / 2 + flap;
      b.wingR.rotation.z = -Math.PI / 2 - flap;
    }

    if (this.fireflies && this.fireflyUniforms) {
      const fOpacity = clamp((nightFactor - 0.15) * 1.3, 0, 0.95);
      this.fireflyUniforms.uTime.value = elapsedTime;
      this.fireflyUniforms.uOpacity.value = fOpacity;
      if (fOpacity > 0.01) {
        const pos = this.fireflies.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          const s = this.fireflySeeds[i];
          pos.setY(i, pos.getY(i) + Math.sin(elapsedTime * 1.4 + s) * dt * 0.26);
          pos.setX(i, pos.getX(i) + Math.cos(elapsedTime * 0.9 + s) * dt * 0.22);
        }
        pos.needsUpdate = true;
      }
    }

    // 7. Ondulações de água, gotas, poeira de areia e brilhos de beber coco
    for (let i = this.waterRipples.length - 1; i >= 0; i--) {
      const r = this.waterRipples[i];
      r.age += dt;
      const t = r.age / r.duration;
      if (t >= 1) {
        this.root.remove(r.mesh);
        r.mesh.geometry.dispose();
        r.mesh.material.dispose();
        this.waterRipples.splice(i, 1);
      } else {
        const ease = 1 - Math.pow(1 - t, 2);
        r.mesh.scale.setScalar(1 + ease * r.maxScale);
        r.mesh.position.y = this.getWaterHeight(r.mesh.position.x, r.mesh.position.z, elapsedTime) + 0.03;
        r.mesh.material.opacity = r.baseOpacity * (1 - t);
      }
    }

    for (let i = this.splashParticles.length - 1; i >= 0; i--) {
      const p = this.splashParticles[i];
      p.age += dt;
      if (p.age >= p.duration) {
        this.root.remove(p.mesh);
        p.mesh.geometry.dispose();
        p.mesh.material.dispose();
        this.splashParticles.splice(i, 1);
      } else {
        p.vy -= 9.5 * dt;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        p.mesh.material.opacity = 0.85 * (1 - p.age / p.duration);
      }
    }

    for (let i = this.sandPuffs.length - 1; i >= 0; i--) {
      const sp = this.sandPuffs[i];
      sp.age += dt;
      if (sp.age >= sp.duration) {
        this.root.remove(sp.mesh);
        sp.mesh.geometry.dispose();
        sp.mesh.material.dispose();
        this.sandPuffs.splice(i, 1);
      } else {
        const t = sp.age / sp.duration;
        sp.mesh.position.y += sp.vy * dt;
        sp.mesh.scale.setScalar(1 + t * 2.0);
        sp.mesh.material.opacity = 0.45 * (1 - t);
      }
    }

    for (let i = this.drinkSparkles.length - 1; i >= 0; i--) {
      const s = this.drinkSparkles[i];
      s.age += dt;
      if (s.age >= s.duration) {
        this.root.remove(s.mesh);
        s.mesh.geometry.dispose();
        s.mesh.material.dispose();
        this.drinkSparkles.splice(i, 1);
      } else {
        s.mesh.position.y += s.velY * dt;
        s.mesh.rotation.y += dt * 4;
        s.mesh.material.opacity = 1 - s.age / s.duration;
      }
    }
  }
}
