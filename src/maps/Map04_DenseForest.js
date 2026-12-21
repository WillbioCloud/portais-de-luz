import * as THREE from 'three';
import { BaseMap } from './BaseMap.js';
import { Portal } from '../portals/Portal.js';
import { ForestFauna } from './ForestFauna.js';
import { clamp, damp, smoothstep } from '../core/MathUtils.js';
import {
  createForestGroundTextures,
  createTreeBarkTextures,
  createCaveRockTextures,
  createWaterRippleTexture,
} from '../core/ProceduralTextures.js';

// ============================================================================
// PLANTA FIEL AO DESENHO (SUL +Z -> NORTE -Z)
// Base Sul (Portal Caverna) -> Trilha em S -> Desvio Leste (Ruínas Antigas) ->
// Riacho Sombreado -> Desvio Oeste (Clareira Circular + Altar) -> Mirante Norte
// com Precipício, Mar de Nuvens e Porta Dupla de Cinema!
// ============================================================================

export const SOUTH_PORTAL_POS = [0.0, 0.92, 56.0];
export const CLIFF_PORTAL_POS = [0.0, 5.62, -62.2];

export const MAIN_TRAIL_WAYPOINTS = [
  [0.0, 55.2],
  [-2.2, 46.5],
  [-9.8, 36.5],   // Curva 1 para Oeste
  [-12.6, 25.5],  // Ápice Oeste
  [-4.6, 15.0],   // Trecho intermediário ao lado do riacho sombreado
  [7.6, 5.5],     // Curva 2 voltando para Leste
  [12.2, -5.5],   // Ápice Leste (saída do Desvio 1 -> Ruínas Antigas)
  [6.5, -16.5],
  [-4.5, -25.5],  // Saída do Desvio 2 -> Clareira do Altar
  [2.6, -37.0],
  [-1.6, -48.0],
  [0.0, -57.2],   // Chegada ao Mirante do Precipício
  [0.0, -61.8],
];

export const RUINS_CENTER = [28.0, -6.5];
export const RUINS_BRANCH_WAYPOINTS = [
  [12.2, -5.5],
  [19.8, -6.2],
  [26.8, -6.5],
];

export const ALTAR_CENTER = [-25.5, -26.5];
export const ALTAR_RING_RADIUS = 6.4;
export const ALTAR_BRANCH_WAYPOINTS = [
  [-4.5, -25.5],
  [-12.2, -26.0],
  [-19.1, -26.5],
];

export const POND_CENTER = [-12.0, 14.8];
export const POND_RX = 6.2;
export const POND_RZ = 4.6;
export const POND_WATER_Y = 1.56;

export const MIRANTE_CENTER = [0.0, -59.5];

export const FELINE_PROWL_PATH = [
  [16.5, 22.0],
  [21.5, 14.0],
  [19.5, 5.5],
  [15.0, 12.5],
];

function distToSegment2D(px, pz, ax, az, bx, bz) {
  const vx = px - ax;
  const vz = pz - az;
  const ux = bx - ax;
  const uz = bz - az;
  const lenSq = ux * ux + uz * uz || 1e-6;
  const t = clamp((vx * ux + vz * uz) / lenSq, 0, 1);
  return Math.hypot(vx - ux * t, vz - uz * t);
}

function minPolylineDist(px, pz, pts) {
  let minD = 1e9;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = distToSegment2D(px, pz, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
    if (d < minD) minD = d;
  }
  return minD;
}

/**
 * Mescla um array de BufferGeometries simples (position + normal) em uma única geometria
 * para permitir flora rica em uma única draw call via THREE.InstancedMesh!
 */
function mergeSimpleGeometries(geometries) {
  const nonIndexed = geometries.map((g) => (g.index ? g.toNonIndexed() : g));
  let totalVerts = 0;
  for (let i = 0; i < nonIndexed.length; i++) {
    totalVerts += nonIndexed[i].attributes.position.count;
  }

  const posArr = new Float32Array(totalVerts * 3);
  const normArr = new Float32Array(totalVerts * 3);
  let offset = 0;

  for (let i = 0; i < nonIndexed.length; i++) {
    const g = nonIndexed[i];
    if (!g.attributes.normal) g.computeVertexNormals();
    const p = g.attributes.position.array;
    const n = g.attributes.normal.array;
    posArr.set(p, offset);
    normArr.set(n, offset);
    offset += p.length;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
  return merged;
}

/**
 * Cria um bloco de pedra musgoso chanfrado com cantos suavizados (100% ExtrudeGeometry).
 */
function createCarvedStoneSlabGeometry(width, height, depth, radius = 0.08, bevel = 0.03) {
  const hw = Math.max(0.04, width * 0.5 - bevel);
  const hh = Math.max(0.04, height * 0.5 - bevel);
  const r = Math.min(radius, hw * 0.45, hh * 0.45);

  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const innerDepth = Math.max(0.02, depth - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 10,
  });
  geo.translate(0, 0, -innerDepth * 0.5);
  return geo;
}

/**
 * Cria o ShaderMaterial volumétrico suave dos Raios de Sol (God Rays) com fade nas bordas
 * por ângulo de câmera (Fresnel) e fade longitudinal suave (sem bordas duras!).
 */
function createGodRayMaterial(colorHex = '#ffe89c', baseOpacity = 0.22) {
  const uniforms = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(colorHex) },
    uOpacity: { value: baseOpacity },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;

      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float ndotv = abs(dot(normalize(vWorldNormal), viewDir));
        // Fade suave por Fresnel nas bordas laterais do cone volumétrico
        float edgeFade = pow(ndotv, 1.85);

        // Fade longitudinal suave na base e no topo (zero cortes retos!)
        float verticalFade = smoothstep(0.0, 0.26, vUv.y) * smoothstep(1.0, 0.16, vUv.y);

        // Fios sutis de luz solar filtrados pelas folhas da copa
        float angleRay = 0.78 + 0.22 * sin(vUv.x * 25.1327 + uTime * 0.45) * cos(vUv.x * 12.566 - uTime * 0.28);

        float alpha = uOpacity * edgeFade * verticalFade * angleRay;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });

  return { mat, uniforms };
}

/**
 * ETAPA 4 — MAPA 4: FLORESTA DENSA
 */
export class Map04_DenseForest extends BaseMap {
  constructor() {
    super({
      id: 'dense-forest',
      name: 'Floresta Densa',
      subtitle: 'Trilha Ancestral, Ruínas, Altar Solar e Mirante das Nuvens • Siga rumo ao Norte',
      ambience: 'dense-forest',
      surfaceType: 'forest',
      worldRadiusLimit: 112.0,
    });

    this.returnPortal = null;
    this.cinemaPortal = null;
    this.fauna = null;

    this.instancedMeshes = [];
    this.treeColliders = [];
    this.ruinColliders = [];
    this.climbableRuinsSteps = [];
    this.southStairSteps = [];
    this.godRayUniforms = [];
    this.altarGodRayUniform = null;
    this.altarLight = null;
    this.altarBlessingBoost = 0;
    this.altarBlessingCount = 0;
    this.altarWaves = [];
    this.altarPollenBursts = [];

    this.pondUniforms = null;
    this.waterRipples = [];
    this._rippleTex = null;

    this.pollenMotes = null;
    this.pollenSeeds = null;

    // Proteção suave de vento ascendente no precipício Norte
    this.updraftActive = false;
    this.updraftTriggerCount = 0;
    this.updraftWindParticles = [];
    this._updraftSpawnTimer = 0;

    // Elementos da vista cinematográfica do horizonte
    this.skyDome = null;
    this.mountainLayers = [];
    this.cloudSeaMesh = null;
    this.cloudSeaUniforms = null;

    this._playerPosRef = new THREE.Vector3(0, 1, 52);
  }

  // ==========================================================================
  // MATEMÁTICA DO TERRENO, TRILHA EM S, BACIA DO RIACHO E BORDA DO PRECIPÍCIO
  // ==========================================================================

  getCliffEdgeZ(x) {
    // Borda rochosa curva do Mirante Norte ao redor de z ≈ -66.0m
    const clampedX = clamp(x, -26, 26);
    return -65.8 - Math.cos(clampedX * 0.13) * 1.4 + Math.sin(clampedX * 0.27) * 0.45;
  }

  /**
   * Retorna fator [0..1] indicando se (x, z) pertence à trilha principal em S,
   * ao ramal das Ruínas, ao ramal/anel do Altar ou ao platô do Mirante.
   */
  getTrailBlend(x, z) {
    const dMain = minPolylineDist(x, z, MAIN_TRAIL_WAYPOINTS);
    const dRuins = minPolylineDist(x, z, RUINS_BRANCH_WAYPOINTS);
    const dAltarBranch = minPolylineDist(x, z, ALTAR_BRANCH_WAYPOINTS);

    // Anel circular ao redor do Altar + acesso central até o pedestal
    const rAltar = Math.hypot(x - ALTAR_CENTER[0], z - ALTAR_CENTER[1]);
    const dAltarRing = Math.min(Math.abs(rAltar - ALTAR_RING_RADIUS), Math.max(0, rAltar - 2.3));

    const wMain = smoothstep(2.85, 1.35, dMain);
    const wRuins = smoothstep(2.35, 1.05, dRuins);
    const wAltarB = smoothstep(2.25, 1.0, dAltarBranch);
    const wAltarRing = smoothstep(1.95, 0.85, dAltarRing);

    const dRuinsPlaza = Math.hypot(x - RUINS_CENTER[0], z - RUINS_CENTER[1]);
    const wRuinsPlaza = smoothstep(7.2, 3.8, dRuinsPlaza) * 0.75;

    return Math.max(wMain, wRuins, wAltarB, wAltarRing, wRuinsPlaza);
  }

  evaluatePondFactor(x, z) {
    const dx = x - POND_CENTER[0];
    const dz = z - POND_CENTER[1];
    const ang = Math.atan2(dz, dx);
    const organicLobe = 1.0 + 0.12 * Math.sin(ang * 2.0 + 0.5) + 0.08 * Math.cos(ang * 3.0 - 0.7);
    const norm = Math.hypot(dx / (POND_RX * organicLobe), dz / (POND_RZ * organicLobe));
    return norm;
  }

  _computeRawTerrainHeight(x, z) {
    // 1. Subida suave de Sul (+56 -> ~0.35m) até Norte (-62 -> ~5.55m),
    // com um terraço plano natural na faixa z ∈ [7..22] para abrigar o riacho/lagoa nivelado!
    const northProgress = clamp((56.0 - z) / 118.0, 0, 1);
    let h = 0.35 + northProgress * 5.25;

    // Nivelamento suave na faixa do riacho (z ≈ 14.8, altura natural ~1.82m)
    const pondZoneZ = smoothstep(12.5, 4.5, Math.abs(z - POND_CENTER[1]));
    h = THREE.MathUtils.lerp(h, 1.76, pondZoneZ * 0.88);

    // Nivelamento suave na clareira circular do Altar (platô sagrado ~3.95m)
    const dAltar = Math.hypot(x - ALTAR_CENTER[0], z - ALTAR_CENTER[1]);
    const altarFlat = smoothstep(11.5, 7.2, dAltar);
    h = THREE.MathUtils.lerp(h, 3.96, altarFlat * 0.9);

    // Nivelamento suave no santuário das Ruínas Antigas (~3.15m)
    const dRuins = Math.hypot(x - RUINS_CENTER[0], z - RUINS_CENTER[1]);
    const ruinsFlat = smoothstep(11.0, 6.2, dRuins);
    h = THREE.MathUtils.lerp(h, 3.16, ruinsFlat * 0.88);

    // Nivelamento amplo do Mirante Rochoso do Precipício ao Norte (~5.55m)
    const dMirante = Math.hypot(x * 0.65, z - MIRANTE_CENTER[1]);
    const miranteFlat = smoothstep(13.5, 6.5, dMirante);
    h = THREE.MathUtils.lerp(h, 5.55, miranteFlat * 0.92);

    // 2. Relevos orgânicos laterais fora da trilha, das clareiras e da bacia do riacho
    const trailBlend = this.getTrailBlend(x, z);
    const pondNorm = this.evaluatePondFactor(x, z);
    const clearMask =
      (1.0 - trailBlend) *
      (1.0 - altarFlat * 0.92) *
      (1.0 - ruinsFlat * 0.88) *
      (1.0 - miranteFlat * 0.9) *
      smoothstep(0.95, 1.55, pondNorm);

    const hills =
      Math.sin(x * 0.11 + z * 0.08) * 0.62 +
      Math.cos(x * 0.07 - z * 0.12) * 0.48 +
      Math.sin(x * 0.23 + z * 0.19) * 0.18;
    // Elevação suave nas bordas Leste/Oeste do corredor florestal para abraçar o vale
    const valleyWall = smoothstep(26.0, 44.0, Math.abs(x)) * 3.2;
    const southBerm = smoothstep(55.5, 63.0, z) * 2.8;

    h += hills * clearMask + valleyWall + southBerm;

    // Trilha levemente assentada no chão da floresta
    h -= trailBlend * 0.08;

    // 3. Escavação suave da bacia do Riacho / Lagoa Sombreada (água nivelada em POND_WATER_Y = 1.56m)
    if (pondNorm < 1.28) {
      const basinDepth = smoothstep(1.25, 0.35, pondNorm);
      const targetBedY = POND_WATER_Y - 0.48;
      h = THREE.MathUtils.lerp(h, targetBedY, basinDepth);
    }

    // 4. Queda abrupta do Penhasco Norte além de getCliffEdgeZ(x)
    const cliffZ = this.getCliffEdgeZ(x);
    if (z < cliffZ) {
      const overDist = cliffZ - z;
      const drop = smoothstep(0.0, 4.2, overDist) * 32.0;
      h -= drop;
    }

    // Queda lateral nas abas rochosas do Mirante (z < -55 e |x| > 14.5)
    if (z < -54.0 && Math.abs(x) > 14.5) {
      const sideDrop = smoothstep(14.5, 22.0, Math.abs(x)) * smoothstep(-54.0, -60.0, z) * 18.0;
      h -= sideDrop;
    }

    return h;
  }

  hasWater() {
    return true;
  }

  getWaterHeight(x, z, elapsedTime = 0) {
    const pondNorm = this.evaluatePondFactor(x, z);
    if (pondNorm > 1.02) return null;
    const calmWave = Math.sin(x * 1.4 + elapsedTime * 1.5) * 0.012 + Math.cos(z * 1.6 - elapsedTime * 1.2) * 0.01;
    return POND_WATER_Y + calmWave;
  }

  getGroundHeight(x, z) {
    let h = this._computeRawTerrainHeight(x, z);
    if (this.returnPortal) {
      const s = this.returnPortal.getStepElevation(x, z);
      if (s > h) h = s;
    }
    if (this.cinemaPortal) {
      const s = this.cinemaPortal.getStepElevation(x, z);
      if (s > h) h = s;
    }
    for (let i = 0; i < this.southStairSteps.length; i++) {
      const st = this.southStairSteps[i];
      if (Math.abs(x - st.x) <= st.hx && Math.abs(z - st.z) <= st.hz) {
        if (st.topY > h) h = st.topY;
      }
    }
    return h;
  }

  // ==========================================================================
  // CONSTRUÇÃO COMPLETA DA CENA
  // ==========================================================================

  build(scene) {
    super.build(scene);
    this._rippleTex = createWaterRippleTexture();

    this._buildLightingAndSkyVista();
    this._buildOrganicForestTerrain();
    this._buildSouthMossyArchEntrance();
    this._buildAncientRuinsEast();
    this._buildShadedBaliPond();
    this._buildAncientAltarWest();
    this._buildNorthCliffMiranteAndCinemaDoor();
    this._buildInstancedForestAndHeroTrees();
    this._buildVolumetricGodRaysAndPollen();
    this._buildForestFauna();
  }

  /**
   * Céu dourado-esmeralda de fim de tarde + Montanhas em camadas com perspectiva atmosférica
   * + Mar de nuvens suaves em profundidade no vale Norte!
   */
  _buildLightingAndSkyVista() {
    // Iluminação natural rica (sombra fresca esmeralda + sol dourado quente em diagonal)
    const hemi = new THREE.HemisphereLight('#d4f0c4', '#1d3322', 0.92);
    this.root.add(hemi);
    this.lights.push(hemi);

    const sun = new THREE.DirectionalLight('#ffe49e', 2.05);
    sun.position.set(-28, 48, -52);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 8;
    sun.shadow.camera.far = 165;
    sun.shadow.camera.left = -56;
    sun.shadow.camera.right = 56;
    sun.shadow.camera.top = 68;
    sun.shadow.camera.bottom = -68;
    sun.shadow.bias = -0.0005;
    this.root.add(sun);
    this.lights.push(sun);

    // Luz de preenchimento suave vinda do horizonte dourado Norte para iluminar o Mirante e a Porta Dupla
    const cliffHorizonFill = new THREE.DirectionalLight('#ffd18c', 0.65);
    cliffHorizonFill.position.set(8, 16, -95);
    this.root.add(cliffHorizonFill);

    // 1. Domo Celeste Cinematográfico (ouro-âmbar no horizonte Norte, verde-esmeralda suave e azul-celeste no zênite)
    this.skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(410, 40, 28),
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
            float h = clamp(vDir.y, -0.15, 1.0);
            float northGlow = pow(clamp(-vDir.z * 0.85 + 0.25, 0.0, 1.0), 2.2);

            vec3 valleyMist = vec3(0.84, 0.76, 0.58);
            vec3 horizonGold = mix(vec3(0.56, 0.78, 0.62), vec3(1.0, 0.82, 0.48), northGlow);
            vec3 midEmerald = vec3(0.32, 0.64, 0.56);
            vec3 zenithSky = vec3(0.24, 0.48, 0.58);

            vec3 col = mix(valleyMist, horizonGold, smoothstep(-0.12, 0.08, h));
            col = mix(col, midEmerald, smoothstep(0.06, 0.42, h));
            col = mix(col, zenithSky, smoothstep(0.38, 0.95, h));

            // Sol dourado suave próximo ao horizonte Noroeste
            vec3 sunDir = normalize(vec3(-0.22, 0.19, -0.95));
            float sunDot = max(0.0, dot(vDir, sunDir));
            col += vec3(1.0, 0.88, 0.58) * pow(sunDot, 28.0) * 0.62;
            col += vec3(1.0, 0.96, 0.82) * pow(sunDot, 240.0) * 1.15;

            gl_FragColor = vec4(col, 1.0);
          }
        `,
      })
    );
    this.root.add(this.skyDome);

    // 2. Montanhas Distantes em 3 Camadas com Perspectiva Atmosférica (ao Norte além do precipício!)
    const mountainSpecs = [
      { zDist: -145, width: 280, baseH: -26, peakAmp: 28, color: '#2b544c', freq1: 0.032, freq2: 0.075, seed: 0.4 },
      { zDist: -220, width: 360, baseH: -24, peakAmp: 42, color: '#4d786c', freq1: 0.024, freq2: 0.058, seed: 1.9 },
      { zDist: -305, width: 450, baseH: -22, peakAmp: 58, color: '#84a08d', freq1: 0.018, freq2: 0.044, seed: 3.5 },
    ];

    mountainSpecs.forEach((ms) => {
      const segs = 96;
      const shape = new THREE.Shape();
      shape.moveTo(-ms.width * 0.5, ms.baseH);
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const x = (u - 0.5) * ms.width;
        const envelope = Math.sin(u * Math.PI);
        const ridge =
          Math.abs(Math.sin(x * ms.freq1 + ms.seed)) * 0.55 +
          Math.abs(Math.cos(x * ms.freq2 - ms.seed * 1.4)) * 0.3 +
          Math.sin(x * ms.freq1 * 0.45 + 1.1) * 0.15;
        const y = ms.baseH + (6.0 + ridge * ms.peakAmp) * (0.35 + 0.65 * envelope);
        shape.lineTo(x, y);
      }
      shape.lineTo(ms.width * 0.5, ms.baseH);
      shape.closePath();

      const mGeo = new THREE.ShapeGeometry(shape, 1);
      // Curva suavemente em arco panorâmico abraçando o horizonte Norte
      const pos = mGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const px = pos.getX(i);
        const curveZ = (px * px) * 0.0014;
        pos.setZ(i, curveZ);
      }
      mGeo.computeVertexNormals();

      const mMat = new THREE.MeshBasicMaterial({
        color: ms.color,
        fog: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(mGeo, mMat);
      mesh.position.set(0, 0, ms.zDist);
      this.root.add(mesh);
      this.mountainLayers.push(mesh);
    });

    // 3. Mar de Nuvens Suaves em Profundidade no Vale Abaixo do Precipício
    const cloudGeo = new THREE.PlaneGeometry(360, 240, 72, 48);
    cloudGeo.rotateX(-Math.PI / 2);

    this.cloudSeaUniforms = {
      uTime: { value: 0 },
    };

    const cloudMat = new THREE.ShaderMaterial({
      uniforms: this.cloudSeaUniforms,
      transparent: true,
      depthWrite: false,
      fog: false,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying float vBillow;
        uniform float uTime;

        void main() {
          vUv = uv;
          vec3 p = position;
          float b1 = sin(p.x * 0.055 + uTime * 0.16) * cos(p.z * 0.06 - uTime * 0.12);
          float b2 = sin(p.x * 0.12 - uTime * 0.09 + p.z * 0.09) * 0.5;
          float billow = b1 + b2;
          vBillow = billow;
          p.y += billow * 2.8;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying float vBillow;

        void main() {
          float crest = clamp(vBillow * 0.38 + 0.52, 0.0, 1.0);
          vec3 shadowCol = vec3(0.46, 0.62, 0.64);
          vec3 litGoldCol = vec3(1.0, 0.91, 0.72);
          vec3 col = mix(shadowCol, litGoldCol, smoothstep(0.22, 0.85, crest));

          // Dissolve suavemente nas bordas sul (sob o penhasco) e no horizonte distante
          float edgeSouth = smoothstep(0.0, 0.16, 1.0 - vUv.y);
          float edgeFar = smoothstep(0.0, 0.25, vUv.y);
          float edgeSides = smoothstep(0.0, 0.15, min(vUv.x, 1.0 - vUv.x));
          float alpha = 0.92 * edgeSouth * edgeFar * edgeSides;

          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    this.cloudSeaMesh = new THREE.Mesh(cloudGeo, cloudMat);
    this.cloudSeaMesh.position.set(0, -11.5, -182);
    this.root.add(this.cloudSeaMesh);

    // Bancos volumétricos macios de nuvens flutuando mais perto da parede do penhasco
    const puffGeo = new THREE.IcosahedronGeometry(1.0, 2);
    const puffMat = new THREE.MeshBasicMaterial({
      color: '#f6ebd2',
      transparent: true,
      opacity: 0.52,
      fog: false,
      depthWrite: false,
    });
    const puffInst = new THREE.InstancedMesh(puffGeo, puffMat, 28);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 28; i++) {
      const px = -95 + (i / 27) * 190 + Math.sin(i * 2.3) * 8;
      const pz = -78 - (i % 5) * 24 - Math.cos(i * 1.7) * 9;
      const py = -9.5 - (i % 3) * 2.4;
      dummy.position.set(px, py, pz);
      dummy.scale.set(14 + (i % 4) * 4, 3.8 + (i % 3) * 1.1, 10 + (i % 3) * 3.5);
      dummy.rotation.set(0, i * 0.6, 0);
      dummy.updateMatrix();
      puffInst.setMatrixAt(i, dummy.matrix);
    }
    puffInst.instanceMatrix.needsUpdate = true;
    this.root.add(puffInst);
    this.instancedMeshes.push(puffInst);
  }

  /**
   * Malha orgânica do terreno com Vertex Colors pintando suavemente:
   * - Terra batida quente com folhas secas na Trilha em S, Desvios e Anel do Altar
   * - Musgo verde-esmeralda profundo e sombreado sob a mata fechada
   * - Rocha cinza-dourada no Mirante do Precipício e paredão Norte
   */
  _buildOrganicForestTerrain() {
    const groundTex = createForestGroundTextures(22, 26);

    const width = 104;
    const length = 142;
    const segX = 128;
    const segZ = 172;

    const geo = new THREE.PlaneGeometry(width, length, segX, segZ);
    geo.rotateX(-Math.PI / 2);
    // Centraliza em z = -5 (cobrindo de z = -76 ao Norte até z = +66 ao Sul)
    geo.translate(0, 0, -5);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);

    const mossDark = new THREE.Color('#2d5630');
    const mossLush = new THREE.Color('#447839');
    const trailEarth = new THREE.Color('#7c5a3b');
    const trailLeaf = new THREE.Color('#986f44');
    const pondBedCol = new THREE.Color('#4f4736');
    const cliffRockCol = new THREE.Color('#6b6c66');
    const tmpCol = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      const vy = this._computeRawTerrainHeight(vx, vz);
      pos.setY(i, vy);

      const trailW = this.getTrailBlend(vx, vz);
      const pondNorm = this.evaluatePondFactor(vx, vz);
      const dMirante = Math.hypot(vx * 0.65, vz - MIRANTE_CENTER[1]);
      const rockW = Math.max(
        smoothstep(14.0, 5.5, dMirante) * 0.78,
        smoothstep(this.getCliffEdgeZ(vx) + 2.5, this.getCliffEdgeZ(vx) - 1.5, vz)
      );

      const dapple = Math.sin(vx * 0.28 + vz * 0.24) * 0.5 + 0.5;
      tmpCol.copy(mossDark).lerp(mossLush, dapple);

      // Mistura da trilha de terra batida e folhas secas
      if (trailW > 0.01) {
        const earthTone = trailEarth.clone().lerp(trailLeaf, Math.sin(vx * 0.7 - vz * 0.6) * 0.5 + 0.5);
        tmpCol.lerp(earthTone, trailW * 0.92);
      }

      // Fundo pedregoso suave do riacho
      if (pondNorm < 1.18) {
        tmpCol.lerp(pondBedCol, smoothstep(1.18, 0.65, pondNorm) * 0.88);
      }

      // Rocha panorâmica do Mirante do Precipício
      if (rockW > 0.01) {
        tmpCol.lerp(cliffRockCol, rockW * (1 - trailW * 0.35));
      }

      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: groundTex.map,
      bumpMap: groundTex.bumpMap,
      bumpScale: 0.16,
      roughness: 0.93,
      metalness: 0.02,
    });

    const terrainMesh = new THREE.Mesh(geo, terrainMat);
    terrainMesh.receiveShadow = true;
    this.root.add(terrainMesh);
  }

  /**
   * Base Sul (Entrada): Portal de retorno à Caverna Escura estilizado como o arco antigo
   * de pedras coberto de musgo e raízes da imagem de referência, sobre pequenos degraus de pedra!
   */
  _buildSouthMossyArchEntrance() {
    const px = SOUTH_PORTAL_POS[0];
    const py = SOUTH_PORTAL_POS[1];
    const pz = SOUTH_PORTAL_POS[2];

    this.returnPortal = new Portal({
      id: 'portal-forest-to-cave',
      variant: 'stone-wall',
      targetMapId: 'dark-cave',
      targetSpawnId: 'from-forest',
      label: 'Retornar à Caverna Escura',
      hasDoor: false,
      position: [px, py, pz],
      rotationY: Math.PI,
      colorPrimary: '#e8a948',
      colorSecondary: '#fff2a6',
      colorRim: '#ffffff',
      stoneColor: '#4c5b48',
    });
    this.root.add(this.returnPortal.group);
    this.portals.push(this.returnPortal);

    const stoneTex = createCaveRockTextures(2, 2);
    const mossyStoneMat = new THREE.MeshStandardMaterial({
      color: '#4f6249',
      map: stoneTex.map,
      bumpMap: stoneTex.bumpMap,
      bumpScale: 0.12,
      roughness: 0.9,
      flatShading: true,
    });
    const lushMossMat = new THREE.MeshStandardMaterial({ color: '#396e32', roughness: 0.88 });
    const rootBarkMat = new THREE.MeshStandardMaterial({ color: '#4a3524', roughness: 0.92 });

    // 5 Degraus largos de pedra antiga descendo do arco musgoso até a trilha (fiéis à imagem!)
    const stepCount = 5;
    for (let s = 0; s < stepCount; s++) {
      const t = s / (stepCount - 1);
      const sz = 54.4 - s * 0.82;
      const topY = THREE.MathUtils.lerp(py + 0.06, this._computeRawTerrainHeight(0, 50.5) + 0.08, t);
      const sw = 3.1 + s * 0.24;
      const sd = 0.92;

      const stepGeo = createCarvedStoneSlabGeometry(sw, sd, 0.22, 0.14, 0.035);
      stepGeo.rotateX(-Math.PI / 2);
      const stepMesh = new THREE.Mesh(stepGeo, mossyStoneMat);
      stepMesh.position.set(0, topY - 0.11, sz);
      stepMesh.rotation.y = ((s % 2) - 0.5) * 0.03;
      stepMesh.castShadow = true;
      stepMesh.receiveShadow = true;
      this.root.add(stepMesh);

      this.southStairSteps.push({ x: 0, z: sz, hx: sw * 0.5, hz: sd * 0.52, topY });
    }

    // Arco externo monumental de musgo, pedras laterais e raízes entrelaçadas
    const overArchCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-3.4, py + 0.2, pz + 0.1),
      new THREE.Vector3(-2.6, py + 2.5, pz),
      new THREE.Vector3(0.0, py + 4.05, pz - 0.08),
      new THREE.Vector3(2.6, py + 2.5, pz),
      new THREE.Vector3(3.4, py + 0.2, pz + 0.1),
    ]);
    const mossMantle = new THREE.Mesh(new THREE.TubeGeometry(overArchCurve, 32, 0.52, 12, false), lushMossMat);
    mossMantle.castShadow = true;
    this.root.add(mossMantle);

    // Raízes retorcidas abraçando o arco e descendo pelas pedras laterais
    [-1, 1].forEach((side) => {
      const rootCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 1.1, py + 3.9, pz - 0.25),
        new THREE.Vector3(side * 2.3, py + 2.7, pz - 0.35),
        new THREE.Vector3(side * 2.8, py + 1.2, pz - 0.6),
        new THREE.Vector3(side * 3.5, py - 0.2, pz - 1.5),
      ]);
      const rootMesh = new THREE.Mesh(new THREE.TubeGeometry(rootCurve, 22, 0.11, 8, false), rootBarkMat);
      rootMesh.castShadow = true;
      this.root.add(rootMesh);

      const flankBoulder = new THREE.Mesh(new THREE.DodecahedronGeometry(1.35, 1), mossyStoneMat);
      flankBoulder.scale.set(1.25, 0.9, 1.1);
      flankBoulder.position.set(side * 3.6, py + 0.55, pz - 0.8);
      flankBoulder.castShadow = true;
      flankBoulder.receiveShadow = true;
      this.root.add(flankBoulder);
      this.ruinColliders.push({ x: side * 3.6, z: pz - 0.8, r: 1.35, minY: 0, maxY: py + 2.2 });
    });
  }

  /**
   * Desvio 1 à Direita (Leste) -> Ruínas Antigas tomadas por musgo, cipós pendurados,
   * colunas partidas, arcos quebrados e degraus de pedra escaláveis!
   */
  _buildAncientRuinsEast() {
    const cx = RUINS_CENTER[0];
    const cz = RUINS_CENTER[1];
    const baseY = this._computeRawTerrainHeight(cx, cz);

    const stoneTex = createCaveRockTextures(2, 2);
    const ruinStoneMat = new THREE.MeshStandardMaterial({
      color: '#697364',
      map: stoneTex.map,
      bumpMap: stoneTex.bumpMap,
      bumpScale: 0.14,
      roughness: 0.88,
    });
    const mossyCapMat = new THREE.MeshStandardMaterial({ color: '#3f6f36', roughness: 0.9 });
    const vineMat = new THREE.MeshStandardMaterial({ color: '#2e6329', roughness: 0.85 });

    // 1. Piso circular de lajes antigas rachadas no centro das ruínas
    const daisGeo = new THREE.CylinderGeometry(5.6, 6.1, 0.24, 24);
    const dais = new THREE.Mesh(daisGeo, ruinStoneMat);
    dais.position.set(cx, baseY + 0.06, cz);
    dais.receiveShadow = true;
    this.root.add(dais);

    // 2. Degraus e plataformas de pedra ESCALÁVEIS (addClimbableRock) subindo ao terraço leste!
    const stepSpecs = [
      { ox: -3.2, oz: 1.8, rx: 1.45, rz: 1.25, h: 0.44, rot: 0.2 },
      { ox: -1.4, oz: 2.4, rx: 1.55, rz: 1.3, h: 0.88, rot: -0.15 },
      { ox: 0.9, oz: 2.2, rx: 1.85, rz: 1.55, h: 1.34, rot: 0.1 },
      { ox: 2.9, oz: 0.4, rx: 2.15, rz: 1.85, h: 1.72, rot: 0.0 },
    ];

    stepSpecs.forEach((st, idx) => {
      const sx = cx + st.ox;
      const sz = cz + st.oz;
      const sy = this._computeRawTerrainHeight(sx, sz);

      const blockGeo = createCarvedStoneSlabGeometry(st.rx * 1.75, st.rz * 1.75, st.h, 0.22, 0.045);
      blockGeo.rotateX(-Math.PI / 2);
      const block = new THREE.Mesh(blockGeo, ruinStoneMat);
      block.position.set(sx, sy + st.h * 0.5 - 0.05, sz);
      block.rotation.y = st.rot;
      block.castShadow = true;
      block.receiveShadow = true;
      this.root.add(block);

      // Almofada orgânica de musgo no topo de cada degrau escalável
      const mossPad = new THREE.Mesh(new THREE.CylinderGeometry(st.rx * 0.72, st.rx * 0.8, 0.06, 14), mossyCapMat);
      mossPad.scale.set(1, 1, st.rz / st.rx);
      mossPad.position.set(sx, sy + st.h - 0.01, sz);
      this.root.add(mossPad);

      this.climbableRuinsSteps.push({
        x: sx,
        z: sz,
        baseY: sy,
        rx: st.rx,
        rz: st.rz,
        h: st.h,
        rot: st.rot,
        tag: `ruins_step_${idx}`,
      });
    });

    // 3. Colunas antigas caneladas (inteiras e partidas) ao redor do santuário
    const colPositions = [
      { ox: -3.6, oz: -3.2, h: 3.8, broken: true },
      { ox: 0.2, oz: -4.1, h: 4.4, broken: false },
      { ox: 3.8, oz: -2.6, h: 4.4, broken: false },
      { ox: 4.3, oz: 2.5, h: 2.9, broken: true },
      { ox: -1.8, oz: -0.8, h: 1.9, broken: true },
    ];

    colPositions.forEach((cp) => {
      const px = cx + cp.ox;
      const pz = cz + cp.oz;
      const py = this._computeRawTerrainHeight(px, pz);

      const basePlinth = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.56, 0.32, 14), ruinStoneMat);
      basePlinth.position.set(px, py + 0.16, pz);
      basePlinth.castShadow = true;
      basePlinth.receiveShadow = true;
      this.root.add(basePlinth);

      const shaftGeo = new THREE.CylinderGeometry(0.33, 0.38, cp.h, 14, 4);
      if (cp.broken) {
        // Topo fraturado diagonalmente de forma orgânica
        const sPos = shaftGeo.attributes.position;
        for (let i = 0; i < sPos.count; i++) {
          if (sPos.getY(i) > cp.h * 0.35) {
            sPos.setY(i, sPos.getY(i) - Math.max(0, sPos.getX(i)) * 0.55);
          }
        }
        shaftGeo.computeVertexNormals();
      }
      const shaft = new THREE.Mesh(shaftGeo, ruinStoneMat);
      shaft.position.set(px, py + 0.3 + cp.h * 0.5, pz);
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      this.root.add(shaft);

      this.ruinColliders.push({ x: px, z: pz, r: 0.46, minY: py, maxY: py + cp.h + 0.4 });
    });

    // 4. Grande Arco Quebrado + Verga de Pedra Musgosa (onde o Felino 1 repousa e observa!)
    const archA = new THREE.Vector3(cx + 0.2, baseY + 4.65, cz - 4.1);
    const archB = new THREE.Vector3(cx + 3.8, baseY + 4.65, cz - 2.6);
    const midArch = archA.clone().lerp(archB, 0.5);
    midArch.y += 0.55;

    const lintelCurve = new THREE.CatmullRomCurve3([archA, midArch, archB]);
    const lintelMesh = new THREE.Mesh(new THREE.TubeGeometry(lintelCurve, 20, 0.38, 10, false), ruinStoneMat);
    lintelMesh.castShadow = true;
    this.root.add(lintelMesh);

    // Pedestal largo de observação do Felino 1 (em cima do terraço leste + verga baixa a 2.35m)
    const perchX = cx + 3.3;
    const perchZ = cz - 0.9;
    const perchY = baseY + 2.25;
    const felineLedgeGeo = createCarvedStoneSlabGeometry(1.5, 1.3, 0.42, 0.16, 0.04);
    felineLedgeGeo.rotateX(-Math.PI / 2);
    const felineLedge = new THREE.Mesh(felineLedgeGeo, ruinStoneMat);
    felineLedge.position.set(perchX, perchY - 0.2, perchZ);
    felineLedge.castShadow = true;
    this.root.add(felineLedge);

    const pillarUnderLedge = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 2.1, 12), ruinStoneMat);
    pillarUnderLedge.position.set(perchX, baseY + 1.0, perchZ);
    pillarUnderLedge.castShadow = true;
    this.root.add(pillarUnderLedge);
    this.ruinColliders.push({ x: perchX, z: perchZ, r: 0.52, minY: baseY, maxY: perchY });

    this._ruinsFelinePerch = {
      x: perchX,
      y: perchY + 0.02,
      z: perchZ,
      yaw: Math.atan2(-1, 0.15), // Olhando para Oeste rumo a quem chega pelo ramal!
    };

    // Segundo meio-arco partido dramático a Oeste das ruínas
    const brokenArchCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(cx - 3.6, baseY + 4.0, cz - 3.2),
      new THREE.Vector3(cx - 2.6, baseY + 5.05, cz - 3.5),
      new THREE.Vector3(cx - 1.5, baseY + 5.25, cz - 3.75),
    ]);
    const brokenArch = new THREE.Mesh(new THREE.TubeGeometry(brokenArchCurve, 16, 0.32, 10, false), ruinStoneMat);
    brokenArch.castShadow = true;
    this.root.add(brokenArch);

    // 5. Cipós orgânicos pendurados nos arcos das ruínas
    for (let v = 0; v < 6; v++) {
      const t = (v + 0.5) / 6;
      const topPt = lintelCurve.getPoint(t);
      const dropLen = 1.4 + (v % 3) * 0.75;
      const vCurve = new THREE.CatmullRomCurve3([
        topPt.clone(),
        new THREE.Vector3(topPt.x + Math.sin(v * 2) * 0.16, topPt.y - dropLen * 0.5, topPt.z + 0.12),
        new THREE.Vector3(topPt.x - Math.cos(v * 2) * 0.12, topPt.y - dropLen, topPt.z + 0.05),
      ]);
      const vine = new THREE.Mesh(new THREE.TubeGeometry(vCurve, 12, 0.026, 6, false), vineMat);
      this.root.add(vine);
    }
  }

  /**
   * Riacho Raso / Lagoa Orgânica Sombreada (inspirada em Bali):
   * Água translúcida calma com cáusticas suaves, pedras lisas nas margens e vitórias-régias para os sapos!
   */
  _buildShadedBaliPond() {
    const px = POND_CENTER[0];
    const pz = POND_CENTER[1];

    // Malha elíptica orgânica da superfície da água
    const shape = new THREE.Shape();
    const segs = 56;
    for (let i = 0; i <= segs; i++) {
      const ang = (i / segs) * Math.PI * 2;
      const lobe = 1.0 + 0.12 * Math.sin(ang * 2.0 + 0.5) + 0.08 * Math.cos(ang * 3.0 - 0.7);
      const x = Math.cos(ang) * POND_RX * lobe * 1.03;
      const y = Math.sin(ang) * POND_RZ * lobe * 1.03;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }

    const waterGeo = new THREE.ShapeGeometry(shape, 24);
    waterGeo.rotateX(-Math.PI / 2);

    this.pondUniforms = {
      uTime: { value: 0 },
    };

    const waterMat = new THREE.ShaderMaterial({
      uniforms: this.pondUniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        varying vec2 vLocalXZ;
        uniform float uTime;

        void main() {
          vec3 p = position;
          vLocalXZ = p.xz;
          p.y += sin(p.x * 1.8 + uTime * 1.6) * 0.01 + cos(p.z * 2.1 - uTime * 1.3) * 0.01;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vWorldPos;
        varying vec2 vLocalXZ;
        uniform float uTime;

        void main() {
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          float fresnel = pow(1.0 - max(0.0, viewDir.y), 2.6);

          float r1 = sin(vLocalXZ.x * 2.6 + uTime * 1.1 + sin(vLocalXZ.y * 2.2)) * 0.5 + 0.5;
          float r2 = cos(vLocalXZ.y * 3.1 - uTime * 0.9 + cos(vLocalXZ.x * 2.4)) * 0.5 + 0.5;
          float shimmer = smoothstep(0.55, 0.95, r1 * 0.55 + r2 * 0.5);

          vec3 shallowAmber = vec3(0.24, 0.36, 0.24);
          vec3 emeraldReflect = vec3(0.18, 0.48, 0.38);
          vec3 sunFlecks = vec3(0.95, 0.88, 0.56);

          vec3 col = mix(shallowAmber, emeraldReflect, clamp(fresnel * 1.35, 0.0, 1.0));
          col += sunFlecks * shimmer * 0.22;

          float radialEdge = length(vLocalXZ / vec2(6.2, 4.6));
          float shoreFade = smoothstep(1.08, 0.72, radialEdge);
          gl_FragColor = vec4(col, clamp(0.76 * shoreFade + fresnel * 0.16, 0.0, 0.88));
        }
      `,
    });

    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.position.set(px, POND_WATER_Y, pz);
    this.root.add(waterMesh);

    // Pedras lisas úmidas nas margens + vitórias-régias (poleiros dos sapos!)
    const smoothRockMat = new THREE.MeshStandardMaterial({
      color: '#4c544b',
      roughness: 0.38,
      metalness: 0.06,
    });
    const padMat = new THREE.MeshStandardMaterial({
      color: '#2e7c3d',
      roughness: 0.52,
      side: THREE.DoubleSide,
    });
    const lotusMat = new THREE.MeshStandardMaterial({
      color: '#ffdce6',
      emissive: new THREE.Color('#6b2d42'),
      emissiveIntensity: 0.22,
      roughness: 0.45,
    });

    // Formato entalhado orgânico de vitória-régia
    const padShape = new THREE.Shape();
    padShape.absarc(0, 0, 0.48, 0.14, Math.PI * 2 - 0.14, false);
    padShape.lineTo(0, 0);
    const padGeo = new THREE.ShapeGeometry(padShape, 24);
    padGeo.rotateX(-Math.PI / 2);

    const frogPerches = [];

    // 14 pedras lisas de rio contornando a margem do riacho (especialmente junto à trilha a Leste!)
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 2 + 0.2;
      const lobe = 1.0 + 0.12 * Math.sin(ang * 2.0 + 0.5) + 0.08 * Math.cos(ang * 3.0 - 0.7);
      const sx = px + Math.cos(ang) * POND_RX * lobe * 0.96;
      const sz = pz + Math.sin(ang) * POND_RZ * lobe * 0.96;
      const sy = this._computeRawTerrainHeight(sx, sz);

      const pebble = new THREE.Mesh(new THREE.SphereGeometry(0.42 + (i % 3) * 0.14, 12, 10), smoothRockMat);
      pebble.scale.set(1.25, 0.46, 1.05);
      pebble.position.set(sx, Math.max(sy, POND_WATER_Y - 0.06), sz);
      pebble.rotation.y = ang;
      pebble.receiveShadow = true;
      this.root.add(pebble);

      if (i % 4 === 0) {
        frogPerches.push({ x: sx, y: pebble.position.y + 0.18, z: sz });
      }
    }

    // 6 vitórias-régias flutuando na água calma (com flores de lótus em algumas)
    const padOffsets = [
      [-2.1, -0.8, 0.4],
      [-0.6, 1.3, 1.9],
      [1.4, 0.6, -0.8],
      [2.5, -1.1, 2.4],
      [-3.1, 1.1, -2.1],
      [0.5, -1.8, 1.1],
    ];

    padOffsets.forEach(([ox, oz, rot], idx) => {
      const lx = px + ox;
      const lz = pz + oz;
      const pad = new THREE.Mesh(padGeo, padMat);
      pad.position.set(lx, POND_WATER_Y + 0.014, lz);
      pad.rotation.y = rot;
      pad.receiveShadow = true;
      this.root.add(pad);

      if (idx % 2 === 1) {
        const flower = new THREE.Group();
        flower.position.set(lx + 0.12, POND_WATER_Y + 0.04, lz + 0.08);
        for (let p = 0; p < 6; p++) {
          const pa = (p / 6) * Math.PI * 2;
          const petal = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.11, 6), lotusMat);
          petal.position.set(Math.cos(pa) * 0.04, 0.03, Math.sin(pa) * 0.04);
          petal.rotation.set(Math.sin(pa) * 0.55, 0, -Math.cos(pa) * 0.55);
          flower.add(petal);
        }
        this.root.add(flower);
      } else {
        frogPerches.push({ x: lx, y: POND_WATER_Y + 0.02, z: lz });
      }
    });

    this._pondFaunaSpec = {
      center: [px, pz],
      waterY: POND_WATER_Y,
      perches: frogPerches,
    };
  }

  /**
   * Desvio 2 à Esquerda (Oeste) -> Clareira circular com trilha em anel ao redor
   * de um Altar Antigo esculpido no centro, banhado por feixe dourado de sol + interação "Tocar o Altar"!
   */
  _buildAncientAltarWest() {
    const ax = ALTAR_CENTER[0];
    const az = ALTAR_CENTER[1];
    const ay = this._computeRawTerrainHeight(ax, az);

    const carvedStoneMat = new THREE.MeshStandardMaterial({
      color: '#827e70',
      roughness: 0.72,
      metalness: 0.06,
    });
    const goldRuneMat = new THREE.MeshStandardMaterial({
      color: '#ffe89c',
      emissive: new THREE.Color('#ffbd42'),
      emissiveIntensity: 1.35,
      roughness: 0.26,
      metalness: 0.55,
    });
    this._altarRuneMat = goldRuneMat;

    const altarGroup = new THREE.Group();
    altarGroup.position.set(ax, ay, az);
    this.root.add(altarGroup);

    // 1. Dois degraus circulares rúnicos sob o Altar
    const dais1 = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.6, 0.18, 32), carvedStoneMat);
    dais1.position.y = 0.09;
    dais1.receiveShadow = true;
    altarGroup.add(dais1);

    const dais2 = new THREE.Mesh(new THREE.CylinderGeometry(1.65, 1.85, 0.2, 32), carvedStoneMat);
    dais2.position.y = 0.26;
    dais2.receiveShadow = true;
    altarGroup.add(dais2);

    const floorHaloRing = new THREE.Mesh(new THREE.TorusGeometry(1.72, 0.028, 10, 40), goldRuneMat);
    floorHaloRing.rotation.x = Math.PI * 0.5;
    floorHaloRing.position.y = 0.36;
    altarGroup.add(floorHaloRing);

    // 2. Pedestal central esculpido via LatheGeometry (cálice ancestral do Sol)
    const profile = [
      new THREE.Vector2(0.01, 0.35),
      new THREE.Vector2(0.78, 0.35),
      new THREE.Vector2(0.82, 0.48),
      new THREE.Vector2(0.58, 0.65),
      new THREE.Vector2(0.42, 1.05),
      new THREE.Vector2(0.48, 1.35),
      new THREE.Vector2(0.72, 1.56),
      new THREE.Vector2(0.66, 1.68),
      new THREE.Vector2(0.01, 1.68),
    ];
    const pedestal = new THREE.Mesh(new THREE.LatheGeometry(profile, 28), carvedStoneMat);
    pedestal.castShadow = true;
    pedestal.receiveShadow = true;
    altarGroup.add(pedestal);

    // 4 pequenas estelas arqueadas cercando a clareira fora do anel da trilha
    for (let k = 0; k < 4; k++) {
      const ang = (k / 4) * Math.PI * 2 + Math.PI * 0.25;
      const sx = ax + Math.cos(ang) * (ALTAR_RING_RADIUS + 2.2);
      const sz = az + Math.sin(ang) * (ALTAR_RING_RADIUS + 2.2);
      const sy = this._computeRawTerrainHeight(sx, sz);

      const stele = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 2.2, 8), carvedStoneMat);
      stele.position.set(sx, sy + 1.05, sz);
      stele.rotation.z = -Math.cos(ang) * 0.08;
      stele.rotation.x = Math.sin(ang) * 0.08;
      stele.castShadow = true;
      this.root.add(stele);
      this.ruinColliders.push({ x: sx, z: sz, r: 0.38, minY: sy, maxY: sy + 2.3 });
    }

    // Emblema solar flutuante sobre o cálice do Altar
    this.altarSunCrest = new THREE.Group();
    this.altarSunCrest.position.set(0, 2.18, 0);
    altarGroup.add(this.altarSunCrest);

    const sunRing = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.026, 12, 32), goldRuneMat);
    this.altarSunCrest.add(sunRing);

    const sunCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 1), goldRuneMat);
    this.altarSunCrest.add(sunCore);

    this.altarLight = new THREE.PointLight('#ffd875', 6.5, 16.0, 1.45);
    this.altarLight.position.set(ax, ay + 2.4, az);
    this.root.add(this.altarLight);

    // Colisor suave do pedestal central + superfície baixa dos degraus
    this.ruinColliders.push({ x: ax, z: az, r: 0.85, minY: ay, maxY: ay + 2.4 });
    this.climbableRuinsSteps.push({
      x: ax,
      z: az,
      baseY: ay,
      rx: 2.55,
      rz: 2.55,
      h: 0.34,
      rot: 0,
      tag: 'altar_dais',
    });

    // Interação opcional estilo Sky: "Tocar o Altar"
    const altarPos = new THREE.Vector3(ax, ay + 1.2, az);
    this.interactables.push({
      id: 'ancient_altar',
      icon: 'altar',
      radius: 3.6,
      priority: 1.2,
      getPosition: () => altarPos,
      canInteract: () => true,
      getLabel: () => 'Tocar o Altar',
      onInteract: (ctx) => {
        this.triggerAltarBlessing(ctx?.soundEngine || this._latestSoundEngine);
      },
    });
  }

  /**
   * Dispara a onda suave de luz dourada, partículas de pólen subindo e acorde harmônico estilo Sky!
   */
  triggerAltarBlessing(soundEngine = null) {
    this.altarBlessingCount++;
    this.altarBlessingBoost = 1.0;
    soundEngine?.playAltarResonance?.();

    const ax = ALTAR_CENTER[0];
    const az = ALTAR_CENTER[1];
    const ay = this._computeRawTerrainHeight(ax, az);

    // 1. Onda circular dupla de luz dourada se expandindo pela clareira
    [0, 0.22].forEach((delay, idx) => {
      const ringGeo = new THREE.RingGeometry(0.45, 0.72, 48);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: idx === 0 ? '#ffe794' : '#fff7cf',
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(ringGeo, ringMat);
      mesh.position.set(ax, ay + 0.14 + idx * 0.08, az);
      this.root.add(mesh);
      this.altarWaves.push({
        mesh,
        age: -delay,
        duration: 1.85,
        maxScale: 16.5,
      });
    });

    // 2. Nuvem ascendente de partículas douradas de pólen sagrado
    const burstCount = 34;
    for (let i = 0; i < burstCount; i++) {
      const ang = (i / burstCount) * Math.PI * 2 + Math.random() * 0.35;
      const rad = 0.45 + Math.random() * 2.6;
      const mote = new THREE.Mesh(
        new THREE.SphereGeometry(0.042 + Math.random() * 0.025, 7, 7),
        new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? '#ffe680' : '#fff9d2',
          transparent: true,
          opacity: 0.95,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      mote.position.set(ax + Math.cos(ang) * rad, ay + 0.4 + Math.random() * 0.8, az + Math.sin(ang) * rad);
      this.root.add(mote);
      this.altarPollenBursts.push({
        mesh: mote,
        vy: 1.45 + Math.random() * 1.65,
        swirlAngle: ang,
        swirlRadius: rad,
        centerX: ax,
        centerZ: az,
        age: 0,
        duration: 2.2 + Math.random() * 0.9,
      });
    }
  }

  /**
   * Mirante Rochoso do Precipício ao Norte + Paredão Rochoso + Porta Dupla Preta de Cinema na Beira!
   */
  _buildNorthCliffMiranteAndCinemaDoor() {
    const stoneTex = createCaveRockTextures(3, 3);
    const cliffStoneMat = new THREE.MeshStandardMaterial({
      color: '#676b63',
      map: stoneTex.map,
      bumpMap: stoneTex.bumpMap,
      bumpScale: 0.18,
      roughness: 0.88,
      flatShading: true,
    });

    // Lajes rochosas naturais aflorando na borda do Mirante Norte (dando acabamento épico à escarpa)
    for (let i = -5; i <= 5; i++) {
      const rx = i * 2.65;
      const rz = this.getCliffEdgeZ(rx) + 0.65;
      const ry = this._computeRawTerrainHeight(rx, rz + 1.0);

      const crag = new THREE.Mesh(new THREE.DodecahedronGeometry(1.75 + (Math.abs(i) % 2) * 0.45, 1), cliffStoneMat);
      crag.scale.set(1.35, 2.35, 1.15);
      crag.position.set(rx, ry - 2.35, rz);
      crag.rotation.set(0.1, i * 0.4, 0.06);
      crag.receiveShadow = true;
      this.root.add(crag);
    }

    // Rochas panorâmicas baixas escaláveis nas laterais do Mirante (sem obstruir o centro nem o horizonte!)
    [-8.6, 8.8].forEach((sx, idx) => {
      const sz = -59.5 + idx * 0.8;
      const sy = this._computeRawTerrainHeight(sx, sz);
      const lookoutRock = new THREE.Mesh(new THREE.DodecahedronGeometry(1.45, 1), cliffStoneMat);
      lookoutRock.scale.set(1.4, 0.62, 1.25);
      lookoutRock.position.set(sx, sy + 0.32, sz);
      lookoutRock.castShadow = true;
      lookoutRock.receiveShadow = true;
      this.root.add(lookoutRock);

      this.climbableRuinsSteps.push({
        x: sx,
        z: sz,
        baseY: sy,
        rx: 1.9,
        rz: 1.7,
        h: 0.78,
        rot: 0,
        tag: `mirante_rock_${idx}`,
      });
    });

    // PORTAL FINAL: Porta Dupla Preta de Cinema de pé sozinha na beira do precipício!
    const doorX = CLIFF_PORTAL_POS[0];
    const doorZ = CLIFF_PORTAL_POS[2];
    const doorY = this._computeRawTerrainHeight(doorX, doorZ);

    this.cinemaPortal = new Portal({
      id: 'portal-forest-to-cinema',
      variant: 'cinema-double-door',
      targetMapId: 'cinema',
      targetSpawnId: 'from-forest',
      label: 'Entrar no Cinema',
      doorLabel: 'Abrir portas do cinema',
      hasDoor: true,
      position: [doorX, doorY, doorZ],
      rotationY: 0, // Frente voltada para Sul (+Z), abrindo sobre o horizonte Norte (-Z)!
      colorPrimary: '#b81d2a',
      colorSecondary: '#ffd275',
      colorRim: '#fff4d2',
    });
    this.root.add(this.cinemaPortal.group);
    this.portals.push(this.cinemaPortal);

    const doorInteract = this.cinemaPortal.getDoorInteractable();
    if (doorInteract) {
      this.interactables.push(doorInteract);
    }
  }

  /**
   * Floresta Densa otimizada para 60fps Mobile via THREE.InstancedMesh:
   * - Troncos verticais altos (referência europeia/fechada)
   * - Copas em duas camadas esmeralda/jade com aberturas sobre o Altar, Riacho e Mirante Norte
   * - Samambaias densas, arbustos tropicais de folhas largas, tufos de grama, folhas secas na trilha e cogumelos
   * + Árvores ancestrais esculturais perto da trilha com raízes aparentes e cipós curvos (TubeGeometry)!
   */
  _buildInstancedForestAndHeroTrees() {
    const barkTex = createTreeBarkTextures(2, 5);

    const trunkMat = new THREE.MeshStandardMaterial({
      color: '#6b533e',
      map: barkTex.map,
      bumpMap: barkTex.bumpMap,
      bumpScale: 0.14,
      roughness: 0.92,
      metalness: 0.01,
    });

    const canopyLowerMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.84,
      metalness: 0.01,
      flatShading: true,
    });

    const canopyUpperMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.8,
      metalness: 0.01,
      flatShading: true,
    });

    // PRNG determinístico para posicionamento orgânico reproduzível
    let seed = 7331;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const isClearZoneForTrees = (x, z, minTrailClearance = 3.6) => {
      // Nunca obstrui o Mirante Norte nem a vista aberta para o horizonte!
      if (z < -52.5 && Math.abs(x) < 17.5) return true;
      if (z < this.getCliffEdgeZ(x) + 1.8) return true;
      // Respeita a Entrada Sul
      if (Math.hypot(x - SOUTH_PORTAL_POS[0], z - SOUTH_PORTAL_POS[2]) < 6.2) return true;
      // Respeita Trilha Principal em S e Ramais (câmera livre!)
      if (minPolylineDist(x, z, MAIN_TRAIL_WAYPOINTS) < minTrailClearance) return true;
      if (minPolylineDist(x, z, RUINS_BRANCH_WAYPOINTS) < minTrailClearance - 0.3) return true;
      if (minPolylineDist(x, z, ALTAR_BRANCH_WAYPOINTS) < minTrailClearance - 0.3) return true;
      // Respeita Clareira Circular do Altar
      if (Math.hypot(x - ALTAR_CENTER[0], z - ALTAR_CENTER[1]) < ALTAR_RING_RADIUS + 3.4) return true;
      // Respeita Ruínas Antigas
      if (Math.hypot(x - RUINS_CENTER[0], z - RUINS_CENTER[1]) < 7.8) return true;
      // Respeita Bacia do Riacho Sombreado
      if (this.evaluatePondFactor(x, z) < 1.24) return true;
      // Mantém trilha limpa para a caminhada orgânica do segundo felino
      if (minPolylineDist(x, z, FELINE_PROWL_PATH) < 1.9) return true;
      return false;
    };

    // ------------------------------------------------------------------------
    // A) TRONCOS ALTOS VERTICAIS + COPAS EM CAMADAS (InstancedMesh)
    // ------------------------------------------------------------------------
    const trunkGeo = new THREE.CylinderGeometry(0.26, 0.48, 16.5, 10, 5);
    trunkGeo.translate(0, 8.0, 0);
    const tPos = trunkGeo.attributes.position;
    for (let i = 0; i < tPos.count; i++) {
      const y = tPos.getY(i);
      const rootFlare = y < 1.4 ? 1.0 + Math.pow((1.4 - y) / 1.4, 2) * 0.42 : 1.0;
      const sway = Math.sin(y * 0.32) * 0.08;
      tPos.setX(i, tPos.getX(i) * rootFlare + sway);
      tPos.setZ(i, tPos.getZ(i) * rootFlare);
    }
    trunkGeo.computeVertexNormals();

    const crownGeo = new THREE.IcosahedronGeometry(3.6, 2);
    const cPos = crownGeo.attributes.position;
    for (let i = 0; i < cPos.count; i++) {
      const vx = cPos.getX(i);
      const vy = cPos.getY(i);
      const vz = cPos.getZ(i);
      const puff = 1.0 + 0.14 * Math.sin(vx * 1.4 + vz * 1.2) * Math.cos(vy * 1.3);
      cPos.setXYZ(i, vx * 1.28 * puff, vy * 0.72 * puff, vz * 1.28 * puff);
    }
    crownGeo.computeVertexNormals();

    const treeSpots = [];
    let attempts = 0;
    while (treeSpots.length < 210 && attempts < 2600) {
      attempts++;
      const tx = (rand() - 0.5) * 86.0;
      const tz = -62.0 + rand() * 124.0;
      if (isClearZoneForTrees(tx, tz, 4.1)) continue;

      let tooClose = false;
      for (let k = 0; k < treeSpots.length; k++) {
        if (Math.hypot(tx - treeSpots[k].x, tz - treeSpots[k].z) < 3.5) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const ty = this._computeRawTerrainHeight(tx, tz);
      const hScale = 0.85 + rand() * 0.48;
      const rScale = 0.8 + rand() * 0.55;
      treeSpots.push({ x: tx, y: ty - 0.25, z: tz, hScale, rScale, yaw: rand() * Math.PI * 2 });
    }

    const trunksInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeSpots.length);
    trunksInst.castShadow = true;
    trunksInst.receiveShadow = true;

    const lowerCanopyInst = new THREE.InstancedMesh(crownGeo, canopyLowerMat, treeSpots.length);
    lowerCanopyInst.castShadow = true;

    const upperCanopyInst = new THREE.InstancedMesh(crownGeo, canopyUpperMat, treeSpots.length);

    const dummy = new THREE.Object3D();
    const colTmp = new THREE.Color();
    const canopyShadesLower = ['#1e4d28', '#255c2e', '#2d6833', '#1a4424'];
    const canopyShadesUpper = ['#357a38', '#458c3c', '#2d6e35', '#529940'];

    for (let i = 0; i < treeSpots.length; i++) {
      const ts = treeSpots[i];
      dummy.position.set(ts.x, ts.y, ts.z);
      dummy.rotation.set((rand() - 0.5) * 0.05, ts.yaw, (rand() - 0.5) * 0.05);
      dummy.scale.set(ts.rScale, ts.hScale, ts.rScale);
      dummy.updateMatrix();
      trunksInst.setMatrixAt(i, dummy.matrix);

      // Registra colisor apenas para árvores alcançáveis pelo jogador (dentro da faixa jogável)
      if (Math.abs(ts.x) < 40 && ts.z > -66 && ts.z < 58) {
        this.treeColliders.push({
          x: ts.x,
          z: ts.z,
          r: 0.38 * ts.rScale,
          minY: ts.y,
          maxY: ts.y + 8.0,
        });
      }

      // Copa inferior densa
      const crownY = ts.y + 13.2 * ts.hScale;
      dummy.position.set(ts.x, crownY, ts.z);
      dummy.rotation.set(0, ts.yaw * 1.3, 0);
      const cs = 0.88 + rand() * 0.45;
      dummy.scale.set(cs, cs * 0.85, cs);
      dummy.updateMatrix();
      lowerCanopyInst.setMatrixAt(i, dummy.matrix);
      colTmp.set(canopyShadesLower[i % canopyShadesLower.length]);
      lowerCanopyInst.setColorAt(i, colTmp);

      // Copa superior banhada de sol
      dummy.position.set(ts.x + (rand() - 0.5) * 1.2, crownY + 2.6, ts.z + (rand() - 0.5) * 1.2);
      dummy.scale.set(cs * 0.92, cs * 0.78, cs * 0.92);
      dummy.updateMatrix();
      upperCanopyInst.setMatrixAt(i, dummy.matrix);
      colTmp.set(canopyShadesUpper[i % canopyShadesUpper.length]);
      upperCanopyInst.setColorAt(i, colTmp);
    }

    trunksInst.instanceMatrix.needsUpdate = true;
    lowerCanopyInst.instanceMatrix.needsUpdate = true;
    upperCanopyInst.instanceMatrix.needsUpdate = true;
    if (lowerCanopyInst.instanceColor) lowerCanopyInst.instanceColor.needsUpdate = true;
    if (upperCanopyInst.instanceColor) upperCanopyInst.instanceColor.needsUpdate = true;

    this.root.add(trunksInst, lowerCanopyInst, upperCanopyInst);
    this.instancedMeshes.push(trunksInst, lowerCanopyInst, upperCanopyInst);

    // ------------------------------------------------------------------------
    // B) ÁRVORES ANCESTRAIS ESCULTURAIS COM RAÍZES APARENTES, GALHOS PARA NINHOS E CIPÓS!
    // ------------------------------------------------------------------------
    const vineMat = new THREE.MeshStandardMaterial({ color: '#2b5e28', roughness: 0.86 });
    const heroCanopyMat = new THREE.MeshStandardMaterial({ color: '#2b6b32', roughness: 0.82, flatShading: true });

    const heroTreeSpecs = [
      { x: -6.2, z: 43.0, hasNest: true, nestYaw: 0.6 },
      { x: 6.4, z: 31.5, hasNest: false },
      { x: -17.5, z: 21.0, hasNest: false },
      { x: 2.2, z: 13.8, hasNest: true, nestYaw: -1.1 }, // Perto da curva do riacho!
      { x: 17.5, z: -1.2, hasNest: true, nestYaw: 2.4 }, // No caminho das Ruínas Antigas!
      { x: -11.5, z: -18.5, hasNest: true, nestYaw: 0.3 }, // Perto da entrada do Altar!
      { x: 9.8, z: -32.5, hasNest: false },
      { x: -8.8, z: -44.5, hasNest: false },
    ];

    this._nestAnchors = [];

    heroTreeSpecs.forEach((ht, idx) => {
      const hy = this._computeRawTerrainHeight(ht.x, ht.z) - 0.15;
      const group = new THREE.Group();
      group.position.set(ht.x, hy, ht.z);
      this.root.add(group);

      // Tronco grosso ancestral levemente sinuoso
      const trunkCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(Math.sin(idx) * 0.35, 4.5, Math.cos(idx) * 0.25),
        new THREE.Vector3(-Math.sin(idx) * 0.25, 9.5, 0),
        new THREE.Vector3(0, 14.5, 0),
      ]);
      const mainTrunk = new THREE.Mesh(new THREE.TubeGeometry(trunkCurve, 18, 0.62, 10, false), trunkMat);
      mainTrunk.castShadow = true;
      mainTrunk.receiveShadow = true;
      group.add(mainTrunk);

      this.treeColliders.push({ x: ht.x, z: ht.z, r: 0.72, minY: hy, maxY: hy + 9.0 });

      // 4 Raízes tabulares aparentes mergulhando no solo musgoso
      for (let r = 0; r < 4; r++) {
        const ra = (r / 4) * Math.PI * 2 + idx * 0.5;
        const rCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(Math.cos(ra) * 0.35, 1.55, Math.sin(ra) * 0.35),
          new THREE.Vector3(Math.cos(ra) * 0.95, 0.55, Math.sin(ra) * 0.95),
          new THREE.Vector3(Math.cos(ra) * 1.65, -0.15, Math.sin(ra) * 1.65),
        ]);
        const rootMesh = new THREE.Mesh(new THREE.TubeGeometry(rCurve, 10, 0.16, 7, false), trunkMat);
        rootMesh.castShadow = true;
        group.add(rootMesh);
      }

      // Galho baixo escultural (suporta Ninho de Pássaros nas 4 árvores marcadas!)
      const branchDirAngle = Math.atan2(-ht.x, 0) + (idx % 2 === 0 ? 0.35 : -0.35);
      const bx = Math.cos(branchDirAngle) * 1.65;
      const bz = Math.sin(branchDirAngle) * 1.65;
      const branchCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 2.35, 0),
        new THREE.Vector3(bx * 0.55, 2.65, bz * 0.55),
        new THREE.Vector3(bx, 2.58, bz),
      ]);
      const branchMesh = new THREE.Mesh(new THREE.TubeGeometry(branchCurve, 12, 0.13, 8, false), trunkMat);
      branchMesh.castShadow = true;
      group.add(branchMesh);

      if (ht.hasNest) {
        this._nestAnchors.push({
          x: ht.x + bx * 0.85,
          y: hy + 2.74,
          z: ht.z + bz * 0.85,
          yaw: ht.nestYaw || 0,
        });
      }

      // Copa larga ancestral
      const bigCrown = new THREE.Mesh(crownGeo, heroCanopyMat);
      bigCrown.position.set(0, 14.2, 0);
      bigCrown.scale.set(1.55, 1.05, 1.55);
      bigCrown.castShadow = true;
      group.add(bigCrown);

      // Cipó curvado pendendo suavemente fora da rota da câmera
      const vineAng = branchDirAngle + Math.PI * 0.65;
      const vx = Math.cos(vineAng) * 1.8;
      const vz = Math.sin(vineAng) * 1.8;
      const lianaCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(vx * 0.4, 11.5, vz * 0.4),
        new THREE.Vector3(vx * 0.85, 7.2, vz * 0.85),
        new THREE.Vector3(vx * 0.65, 4.1, vz * 0.65),
      ]);
      const liana = new THREE.Mesh(new THREE.TubeGeometry(lianaCurve, 14, 0.036, 6, false), vineMat);
      group.add(liana);
    });

    // ------------------------------------------------------------------------
    // C) SAMAMBAIAS DENSAS (InstancedMesh — 340 tufos multi-folhas)
    // ------------------------------------------------------------------------
    const frondParts = [];
    for (let f = 0; f < 7; f++) {
      const a = (f / 7) * Math.PI * 2;
      const blade = new THREE.PlaneGeometry(0.28, 1.05, 2, 5);
      const bp = blade.attributes.position;
      for (let v = 0; v < bp.count; v++) {
        const y01 = (bp.getY(v) + 0.525) / 1.05;
        const taper = Math.sin(y01 * Math.PI * 0.92);
        bp.setX(v, bp.getX(v) * taper);
        const archZ = y01 * y01 * 0.58;
        const liftY = y01 * 0.72 - y01 * y01 * 0.22;
        bp.setY(v, liftY);
        bp.setZ(v, archZ);
      }
      blade.rotateY(a);
      blade.computeVertexNormals();
      frondParts.push(blade);
    }
    const fernClusterGeo = mergeSimpleGeometries(frondParts);
    const fernMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.76,
      side: THREE.DoubleSide,
    });

    const fernSpots = [];
    let fTries = 0;
    while (fernSpots.length < 340 && fTries < 2200) {
      fTries++;
      const fx = (rand() - 0.5) * 76;
      const fz = -58 + rand() * 116;
      if (fz < this.getCliffEdgeZ(fx) + 2.0) continue;
      if (this.getTrailBlend(fx, fz) > 0.28) continue;
      if (this.evaluatePondFactor(fx, fz) < 1.08) continue;
      if (Math.hypot(fx - ALTAR_CENTER[0], fz - ALTAR_CENTER[1]) < 3.4) continue;
      fernSpots.push({
        x: fx,
        y: this._computeRawTerrainHeight(fx, fz) - 0.03,
        z: fz,
        s: 0.75 + rand() * 0.65,
        yaw: rand() * Math.PI * 2,
      });
    }

    const fernsInst = new THREE.InstancedMesh(fernClusterGeo, fernMat, fernSpots.length);
    const fernPalette = ['#2f8236', '#3d963a', '#266f31', '#4aa43f'];
    for (let i = 0; i < fernSpots.length; i++) {
      const fs = fernSpots[i];
      dummy.position.set(fs.x, fs.y, fs.z);
      dummy.rotation.set(0, fs.yaw, 0);
      dummy.scale.setScalar(fs.s);
      dummy.updateMatrix();
      fernsInst.setMatrixAt(i, dummy.matrix);
      colTmp.set(fernPalette[i % fernPalette.length]);
      fernsInst.setColorAt(i, colTmp);
    }
    fernsInst.instanceMatrix.needsUpdate = true;
    if (fernsInst.instanceColor) fernsInst.instanceColor.needsUpdate = true;
    this.root.add(fernsInst);
    this.instancedMeshes.push(fernsInst);

    // ------------------------------------------------------------------------
    // D) ARBUSTOS TROPICAIS DE FOLHAS LARGAS (InstancedMesh — 190 arbustos)
    // ------------------------------------------------------------------------
    const bushLobes = [];
    for (let b = 0; b < 5; b++) {
      const a = (b / 5) * Math.PI * 2;
      const lobe = new THREE.SphereGeometry(0.42, 8, 7);
      lobe.scale(1.15, 0.68, 0.95);
      lobe.translate(Math.cos(a) * 0.28, 0.34 + (b % 2) * 0.14, Math.sin(a) * 0.28);
      bushLobes.push(lobe);
    }
    const bushGeo = mergeSimpleGeometries(bushLobes);
    const bushMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.78, flatShading: true });

    const bushSpots = [];
    let bTries = 0;
    while (bushSpots.length < 190 && bTries < 1600) {
      bTries++;
      const bx = (rand() - 0.5) * 74;
      const bz = -56 + rand() * 114;
      if (bz < -53 && Math.abs(bx) < 16) continue;
      if (this.getTrailBlend(bx, bz) > 0.14) continue;
      if (this.evaluatePondFactor(bx, bz) < 1.12) continue;
      if (Math.hypot(bx - ALTAR_CENTER[0], bz - ALTAR_CENTER[1]) < ALTAR_RING_RADIUS + 1.8) continue;
      bushSpots.push({
        x: bx,
        y: this._computeRawTerrainHeight(bx, bz) - 0.05,
        z: bz,
        s: 0.75 + rand() * 0.75,
        yaw: rand() * Math.PI * 2,
      });
    }

    const bushesInst = new THREE.InstancedMesh(bushGeo, bushMat, bushSpots.length);
    const bushPalette = ['#23642b', '#2e7832', '#398838', '#1f5827'];
    for (let i = 0; i < bushSpots.length; i++) {
      const bs = bushSpots[i];
      dummy.position.set(bs.x, bs.y, bs.z);
      dummy.rotation.set(0, bs.yaw, 0);
      dummy.scale.setScalar(bs.s);
      dummy.updateMatrix();
      bushesInst.setMatrixAt(i, dummy.matrix);
      colTmp.set(bushPalette[i % bushPalette.length]);
      bushesInst.setColorAt(i, colTmp);
    }
    bushesInst.instanceMatrix.needsUpdate = true;
    if (bushesInst.instanceColor) bushesInst.instanceColor.needsUpdate = true;
    this.root.add(bushesInst);
    this.instancedMeshes.push(bushesInst);

    // ------------------------------------------------------------------------
    // E) TUFOS DE GRAMA MUSGOSA (InstancedMesh — 460 tufos)
    // ------------------------------------------------------------------------
    const grassBlades = [];
    for (let g = 0; g < 5; g++) {
      const a = (g / 5) * Math.PI * 2;
      const cone = new THREE.ConeGeometry(0.048, 0.44, 4);
      cone.translate(0, 0.22, 0);
      cone.rotateX(0.24);
      cone.rotateY(a);
      cone.translate(Math.cos(a) * 0.06, 0, Math.sin(a) * 0.06);
      grassBlades.push(cone);
    }
    const grassGeo = mergeSimpleGeometries(grassBlades);
    const grassMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85 });

    const grassSpots = [];
    for (let i = 0; i < 460; i++) {
      const gx = (rand() - 0.5) * 72;
      const gz = -62 + rand() * 118;
      if (gz < this.getCliffEdgeZ(gx) + 1.2) continue;
      if (this.getTrailBlend(gx, gz) > 0.55) continue;
      if (this.evaluatePondFactor(gx, gz) < 1.05) continue;
      grassSpots.push({
        x: gx,
        y: this._computeRawTerrainHeight(gx, gz) - 0.02,
        z: gz,
        s: 0.65 + rand() * 0.7,
        yaw: rand() * Math.PI * 2,
      });
    }

    const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, grassSpots.length);
    const grassPalette = ['#428c38', '#56a33f', '#367830', '#69b246'];
    for (let i = 0; i < grassSpots.length; i++) {
      const gs = grassSpots[i];
      dummy.position.set(gs.x, gs.y, gs.z);
      dummy.rotation.set(0, gs.yaw, 0);
      dummy.scale.setScalar(gs.s);
      dummy.updateMatrix();
      grassInst.setMatrixAt(i, dummy.matrix);
      colTmp.set(grassPalette[i % grassPalette.length]);
      grassInst.setColorAt(i, colTmp);
    }
    grassInst.instanceMatrix.needsUpdate = true;
    if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
    this.root.add(grassInst);
    this.instancedMeshes.push(grassInst);

    // ------------------------------------------------------------------------
    // F) FOLHAS SECAS CAÍDAS NA TRILHA + COGUMELOS SILVESTRES (InstancedMesh)
    // ------------------------------------------------------------------------
    const leafShape = new THREE.Shape();
    leafShape.moveTo(0, -0.11);
    leafShape.quadraticCurveTo(0.085, -0.02, 0, 0.12);
    leafShape.quadraticCurveTo(-0.085, -0.02, 0, -0.11);
    const leafGeo = new THREE.ShapeGeometry(leafShape, 6);
    leafGeo.rotateX(-Math.PI / 2);

    const leafMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.88,
      side: THREE.DoubleSide,
    });

    const leafCount = 340;
    const leavesInst = new THREE.InstancedMesh(leafGeo, leafMat, leafCount);
    const leafPalette = ['#b87e3e', '#9c6232', '#cfa04c', '#7d522c'];

    for (let i = 0; i < leafCount; i++) {
      // Espalha folhas caídas ao longo da trilha principal, desvios e anel do Altar
      const segIdx = Math.floor(rand() * (MAIN_TRAIL_WAYPOINTS.length - 1));
      const a = MAIN_TRAIL_WAYPOINTS[segIdx];
      const b = MAIN_TRAIL_WAYPOINTS[segIdx + 1];
      const t = rand();
      let lx = THREE.MathUtils.lerp(a[0], b[0], t) + (rand() - 0.5) * 4.2;
      let lz = THREE.MathUtils.lerp(a[1], b[1], t) + (rand() - 0.5) * 4.2;
      if (i % 5 === 0) {
        const ra = rand() * Math.PI * 2;
        lx = ALTAR_CENTER[0] + Math.cos(ra) * (ALTAR_RING_RADIUS + (rand() - 0.5) * 2.2);
        lz = ALTAR_CENTER[1] + Math.sin(ra) * (ALTAR_RING_RADIUS + (rand() - 0.5) * 2.2);
      }
      const ly = this._computeRawTerrainHeight(lx, lz) + 0.018;
      dummy.position.set(lx, ly, lz);
      dummy.rotation.set((rand() - 0.5) * 0.12, rand() * Math.PI * 2, (rand() - 0.5) * 0.12);
      dummy.scale.setScalar(0.8 + rand() * 0.85);
      dummy.updateMatrix();
      leavesInst.setMatrixAt(i, dummy.matrix);
      colTmp.set(leafPalette[i % leafPalette.length]);
      leavesInst.setColorAt(i, colTmp);
    }
    leavesInst.instanceMatrix.needsUpdate = true;
    if (leavesInst.instanceColor) leavesInst.instanceColor.needsUpdate = true;
    this.root.add(leavesInst);
    this.instancedMeshes.push(leavesInst);

    // Cogumelos silvestres orgânicos junto às raízes e margens da trilha
    const stemGeo = new THREE.CylinderGeometry(0.022, 0.032, 0.14, 7);
    stemGeo.translate(0, 0.07, 0);
    const capGeo = new THREE.SphereGeometry(0.085, 9, 7, 0, Math.PI * 2, 0, Math.PI * 0.55);
    capGeo.translate(0, 0.12, 0);
    const mushroomGeo = mergeSimpleGeometries([stemGeo, capGeo]);
    const mushroomMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.65,
    });

    const mushCount = 72;
    const mushInst = new THREE.InstancedMesh(mushroomGeo, mushroomMat, mushCount);
    const mushPalette = ['#e6b87c', '#d9764a', '#f2dfc2', '#c88b4b'];
    let mPlaced = 0;
    let mTries = 0;
    while (mPlaced < mushCount && mTries < 600) {
      mTries++;
      const mx = (rand() - 0.5) * 58;
      const mz = -50 + rand() * 102;
      const tb = this.getTrailBlend(mx, mz);
      if (tb > 0.22 || this.evaluatePondFactor(mx, mz) < 1.1) continue;
      const my = this._computeRawTerrainHeight(mx, mz);
      dummy.position.set(mx, my, mz);
      dummy.rotation.set((rand() - 0.5) * 0.15, rand() * Math.PI * 2, (rand() - 0.5) * 0.15);
      dummy.scale.setScalar(0.75 + rand() * 0.85);
      dummy.updateMatrix();
      mushInst.setMatrixAt(mPlaced, dummy.matrix);
      colTmp.set(mushPalette[mPlaced % mushPalette.length]);
      mushInst.setColorAt(mPlaced, colTmp);
      mPlaced++;
    }
    mushInst.count = mPlaced;
    mushInst.instanceMatrix.needsUpdate = true;
    if (mushInst.instanceColor) mushInst.instanceColor.needsUpdate = true;
    this.root.add(mushInst);
    this.instancedMeshes.push(mushInst);
  }

  /**
   * Raios de Sol Volumétricos (God Rays) em diagonal sem bordas duras + Pólen Dourado flutuando!
   */
  _buildVolumetricGodRaysAndPollen() {
    const raySpecs = [
      // Feixe sagrado principal banhando diretamente o Altar Antigo!
      { x: ALTAR_CENTER[0], z: ALTAR_CENTER[1], topR: 1.5, botR: 3.8, h: 21.0, opacity: 0.28, isAltar: true },
      // Feixe filtrando pelas copas sobre o Riacho Sombreado de Bali
      { x: POND_CENTER[0] + 1.2, z: POND_CENTER[1] - 0.4, topR: 1.2, botR: 3.1, h: 19.5, opacity: 0.21 },
      // Feixes ao longo da Trilha em S e sobre as Ruínas Antigas
      { x: -1.8, z: 48.0, topR: 1.1, botR: 2.8, h: 18.5, opacity: 0.19 },
      { x: -10.8, z: 29.0, topR: 1.2, botR: 3.0, h: 19.0, opacity: 0.18 },
      { x: 9.5, z: 1.0, topR: 1.2, botR: 3.0, h: 19.0, opacity: 0.19 },
      { x: RUINS_CENTER[0] - 0.5, z: RUINS_CENTER[1] - 0.5, topR: 1.4, botR: 3.4, h: 20.0, opacity: 0.22 },
      { x: -1.2, z: -38.0, topR: 1.2, botR: 2.9, h: 18.5, opacity: 0.18 },
    ];

    // Direção diagonal do sol de fim de tarde vinda do Noroeste alto
    const tiltX = 0.22;
    const tiltZ = -0.18;

    raySpecs.forEach((rs) => {
      const groundY = this._computeRawTerrainHeight(rs.x, rs.z);
      const coneGeo = new THREE.CylinderGeometry(rs.topR, rs.botR, rs.h, 28, 1, true);
      const { mat, uniforms } = createGodRayMaterial('#ffe898', rs.opacity);

      const beam = new THREE.Mesh(coneGeo, mat);
      // Posiciona o centro do cone inclinado de modo que a base toque exatamente o alvo!
      beam.position.set(
        rs.x - Math.sin(tiltZ) * rs.h * 0.45,
        groundY + rs.h * 0.44,
        rs.z + Math.sin(tiltX) * rs.h * 0.45
      );
      beam.rotation.set(tiltX, 0, tiltZ);
      this.root.add(beam);

      this.godRayUniforms.push(uniforms);
      if (rs.isAltar) {
        this.altarGodRayUniform = uniforms;
      }
    });

    // Partículas circulares douradas de pólen flutuando sob os raios de sol em toda a floresta
    const pCount = 220;
    const pArr = new Float32Array(pCount * 3);
    this.pollenSeeds = new Float32Array(pCount);

    for (let i = 0; i < pCount; i++) {
      const targetRay = raySpecs[i % raySpecs.length];
      const ang = (i * 2.39996) % (Math.PI * 2);
      const rad = ((i * 0.618) % 1) * 5.8;
      const px = targetRay.x + Math.cos(ang) * rad;
      const pz = targetRay.z + Math.sin(ang) * rad;
      const py = this._computeRawTerrainHeight(px, pz) + 0.45 + ((i * 0.37) % 1) * 5.2;

      pArr[i * 3] = px;
      pArr[i * 3 + 1] = py;
      pArr[i * 3 + 2] = pz;
      this.pollenSeeds[i] = (i * 1.73) % (Math.PI * 2);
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
          gl_PointSize = clamp(52.0 / max(1.5, -mvPos.z), 2.5, 13.0);
        }
      `,
      fragmentShader: /* glsl */ `
        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          if (d > 0.5) discard;
          float glow = exp(-d * d * 19.0) * 0.78;
          gl_FragColor = vec4(vec3(1.0, 0.93, 0.62), glow);
        }
      `,
    });

    this.pollenMotes = new THREE.Points(pGeo, pMat);
    this.root.add(this.pollenMotes);
  }

  /**
   * Instancia toda a Fauna Viva Estilizada + Ninhos de Pássaros via ForestFauna!
   */
  _buildForestFauna() {
    const rabbitZones = [
      { center: [-5.8, 39.5], radius: 2.2, safeBush: [-11.5, 41.5] },
      { center: [4.2, 8.8], radius: 2.4, safeBush: [9.8, 11.2] },
      { center: [9.5, -13.5], radius: 2.2, safeBush: [15.2, -14.8] },
      { center: [ALTAR_CENTER[0] + 4.8, ALTAR_CENTER[1] + 3.6], radius: 2.1, safeBush: [ALTAR_CENTER[0] + 8.8, ALTAR_CENTER[1] + 5.8] },
      { center: [ALTAR_CENTER[0] - 4.6, ALTAR_CENTER[1] - 3.8], radius: 2.1, safeBush: [ALTAR_CENTER[0] - 9.2, ALTAR_CENTER[1] - 5.6] },
    ];

    this.fauna = new ForestFauna({
      parent: this.root,
      getGroundHeight: (x, z) => this._computeRawTerrainHeight(x, z),
      pondSpec: this._pondFaunaSpec,
      rabbitZones,
      ruinsPerch: this._ruinsFelinePerch,
      prowlPath: FELINE_PROWL_PATH,
      nestAnchors: this._nestAnchors,
      canopyFlightCenter: [0, 15.5, 4],
      cliffFlightCenter: [0, 11.5, -78],
      onSplash: (x, y, z, intensity) => {
        this._spawnWaterRipple(x, y, z, intensity);
      },
    });
  }

  // ==========================================================================
  // REGISTRO DE FÍSICA, CÂMERA E SPAWNS
  // ==========================================================================

  evaluateForestBoundary(x, z) {
    // Mantém o jogador organicamente dentro do amplo corredor florestal Leste/Oeste/Sul,
    // deixando a borda Norte do precipício aberta (z ≈ -65.8 até -73.5) para a corrente de vento atuar!
    const maxAbsX = 39.5;
    const maxSouthZ = 58.2;
    const minNorthZ = -73.5;

    const overEast = x - maxAbsX;
    const overWest = -maxAbsX - x;
    const overSouth = z - maxSouthZ;
    const overNorth = minNorthZ - z;

    const sdf = Math.max(overEast, overWest, overSouth, overNorth);
    let nx = 0;
    let nz = 0;
    if (overEast === sdf) nx = -1;
    else if (overWest === sdf) nx = 1;
    else if (overSouth === sdf) nz = -1;
    else nz = 1;

    return { sdf, nx, nz };
  }

  registerPhysics(physicsWorld) {
    super.registerPhysics(physicsWorld);

    physicsWorld.addBoundaryConstraint((x, z) => this.evaluateForestBoundary(x, z));

    // Degraus de pedra da Entrada Sul
    for (let i = 0; i < this.southStairSteps.length; i++) {
      const st = this.southStairSteps[i];
      physicsWorld.addWalkableSurface((wx, wz) => {
        if (Math.abs(wx - st.x) <= st.hx && Math.abs(wz - st.z) <= st.hz) {
          return st.topY;
        }
        return -Infinity;
      }, `south_step_${i}`);
    }

    // Degraus e blocos escaláveis das Ruínas Antigas, Altar e Mirante
    for (let i = 0; i < this.climbableRuinsSteps.length; i++) {
      const r = this.climbableRuinsSteps[i];
      physicsWorld.addClimbableRock(r.x, r.z, r.baseY, r.rx, r.rz, r.h, r.rot, r.tag);
    }

    // Colisores dos troncos e colunas das ruínas
    for (let i = 0; i < this.treeColliders.length; i++) {
      const tc = this.treeColliders[i];
      physicsWorld.addCylinder(tc.x, tc.z, tc.r, tc.minY, tc.maxY, `tree_${i}`);
    }
    for (let i = 0; i < this.ruinColliders.length; i++) {
      const rc = this.ruinColliders[i];
      physicsWorld.addCylinder(rc.x, rc.z, rc.r, rc.minY, rc.maxY, `ruin_col_${i}`);
    }
  }

  configureEnvironment(scene, renderer, bloomPass) {
    scene.background = new THREE.Color('#274a35');
    // Neblina verde-dourada atmosférica suave que preserva o clima fechado da mata sem esconder o horizonte fog:false!
    scene.fog = new THREE.FogExp2('#2b5239', 0.0115);
    if (renderer) {
      renderer.toneMappingExposure = 1.05;
    }
    if (bloomPass) {
      bloomPass.strength = 0.36;
      bloomPass.radius = 0.65;
      bloomPass.threshold = 0.82;
    }
  }

  syncCamera(camera) {
    if (this.skyDome && camera) {
      this.skyDome.position.copy(camera.position);
    }
  }

  getSpawnPoint(spawnId = 'default') {
    if (spawnId === 'from-cinema' && this.cinemaPortal) {
      const sp = this.cinemaPortal.getExitSpawn(3.4);
      sp.position.y = this.getGroundHeight(sp.position.x, sp.position.z);
      return sp;
    }
    if (this.returnPortal) {
      const sp = this.returnPortal.getExitSpawn(3.6);
      sp.position.y = this.getGroundHeight(sp.position.x, sp.position.z);
      return sp;
    }
    const z0 = 51.5;
    return {
      position: new THREE.Vector3(0, this.getGroundHeight(0, z0), z0),
      facingYaw: Math.PI,
    };
  }

  onWaterSplash(worldPos, intensity = 0.5) {
    this._spawnWaterRipple(worldPos.x, POND_WATER_Y, worldPos.z, intensity);
  }

  _spawnWaterRipple(x, y, z, intensity = 0.5) {
    if (!this._rippleTex || this.waterRipples.length >= 16) return;
    const geo = new THREE.PlaneGeometry(0.55, 0.55);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: this._rippleTex,
      color: '#dff8ea',
      transparent: true,
      opacity: clamp(0.35 + intensity * 0.4, 0.3, 0.78),
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y + 0.018, z);
    this.root.add(mesh);
    this.waterRipples.push({
      mesh,
      age: 0,
      duration: 0.95,
      maxScale: 2.8 + intensity * 2.2,
      baseOpacity: mat.opacity,
    });
  }

  // ==========================================================================
  // CORRENTE ASCENDENTE DE VENTO NO PRECIPÍCIO (PROTEÇÃO SUAVE SEM QUEDA INFINITA)
  // ==========================================================================

  _spawnUpdraftWindParticle(origin) {
    if (this.updraftWindParticles.length >= 36) return;
    const geo = new THREE.CapsuleGeometry(0.028, 0.55, 4, 6);
    const mat = new THREE.MeshBasicMaterial({
      color: '#fff9dc',
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const streak = new THREE.Mesh(geo, mat);
    const ang = Math.random() * Math.PI * 2;
    const rad = 0.7 + Math.random() * 2.2;
    streak.position.set(
      origin.x + Math.cos(ang) * rad,
      origin.y - 1.2 + Math.random() * 1.4,
      origin.z + Math.sin(ang) * rad
    );
    streak.rotation.x = -0.35;
    this.root.add(streak);
    this.updraftWindParticles.push({
      mesh: streak,
      vy: 7.5 + Math.random() * 4.5,
      vz: 4.2 + Math.random() * 2.5,
      swirl: ang,
      age: 0,
      duration: 0.65 + Math.random() * 0.35,
    });
  }

  _updateCliffUpdraft(dt, playerPhysics) {
    if (!playerPhysics) return;
    const pos = playerPhysics.position;
    const vel = playerPhysics.velocity;

    const miranteSafeY = 5.55;
    const cliffZ = this.getCliffEdgeZ(pos.x);
    const beyondNorthEdge =
      pos.z < cliffZ - 0.55 && ((pos.y < miranteSafeY + 0.15 && vel.y <= 1.5) || pos.z < cliffZ - 2.4);
    const beyondSideMirante = pos.z < -54.5 && Math.abs(pos.x) > 14.8 && pos.y < miranteSafeY - 0.6;

    if (beyondNorthEdge || beyondSideMirante || this.updraftActive) {
      if (!this.updraftActive) {
        this.updraftActive = true;
        this.updraftTriggerCount++;
        this._latestSoundEngine?.playWindUpdraft?.();
      }

      // Piso de segurança absoluta no colchão de vento (nunca cai no vazio infinito!)
      if (pos.y < miranteSafeY - 4.2) {
        pos.y = miranteSafeY - 4.2;
        if (vel.y < 0) vel.y = 0;
      }

      // Ergue suavemente acima do nível do Mirante e sopra de volta para terra firme ao Sul (+Z)
      const targetLiftY = miranteSafeY + 2.1;
      if (pos.y < targetLiftY) {
        vel.y = Math.max(vel.y + 46.0 * dt, 9.4);
      } else {
        vel.y = damp(vel.y, 1.2, 6.0, dt);
      }

      vel.z = Math.max(vel.z + 34.0 * dt, 7.2);
      // Centraliza suavemente em X para pousar na área ampla do Mirante
      const targetCenterVx = clamp(-pos.x * 0.85, -5.5, 5.5);
      vel.x = damp(vel.x, targetCenterVx, 4.5, dt);
      playerPhysics.isGrounded = false;

      this._updraftSpawnTimer -= dt;
      if (this._updraftSpawnTimer <= 0) {
        this._updraftSpawnTimer = 0.035;
        this._spawnUpdraftWindParticle(pos);
        this._spawnUpdraftWindParticle(pos);
      }

      // Libera suavemente assim que o jogador já estiver de volta sobre o platô seguro do Mirante!
      if (pos.z >= cliffZ + 2.6 && Math.abs(pos.x) <= 12.5 && pos.y >= miranteSafeY + 0.35) {
        this.updraftActive = false;
      }
    }

    for (let i = this.updraftWindParticles.length - 1; i >= 0; i--) {
      const wp = this.updraftWindParticles[i];
      wp.age += dt;
      const t = wp.age / wp.duration;
      if (t >= 1) {
        this.root.remove(wp.mesh);
        wp.mesh.geometry.dispose();
        wp.mesh.material.dispose();
        this.updraftWindParticles.splice(i, 1);
      } else {
        wp.mesh.position.y += wp.vy * dt;
        wp.mesh.position.z += wp.vz * dt;
        wp.mesh.position.x += Math.sin(wp.age * 10 + wp.swirl) * dt * 1.4;
        wp.mesh.material.opacity = 0.72 * (1 - t);
      }
    }
  }

  // ==========================================================================
  // LOOP DE ATUALIZAÇÃO DO MAPA 4
  // ==========================================================================

  update(dt, elapsedTime, playerPhysics) {
    const playerSpeed = playerPhysics?.horizontalSpeed || 0;
    if (playerPhysics?.position) {
      this._playerPosRef.copy(playerPhysics.position);
    }

    for (let i = 0; i < this.portals.length; i++) {
      this.portals[i].update(dt, elapsedTime, this._playerPosRef);
    }

    // 1. Proteção de corrente ascendente de vento no Precipício Norte
    this._updateCliffUpdraft(dt, playerPhysics);

    // 2. Raios de sol volumétricos, água do riacho e mar de nuvens
    for (let i = 0; i < this.godRayUniforms.length; i++) {
      this.godRayUniforms[i].uTime.value = elapsedTime;
    }
    if (this.pondUniforms) {
      this.pondUniforms.uTime.value = elapsedTime;
    }
    if (this.cloudSeaUniforms) {
      this.cloudSeaUniforms.uTime.value = elapsedTime;
    }

    // 3. Animação do Altar Antigo + Onda Dourada e Pólen ao interagir
    if (this.altarSunCrest) {
      this.altarSunCrest.rotation.y = elapsedTime * 0.75;
      this.altarSunCrest.position.y = 2.18 + Math.sin(elapsedTime * 2.1) * 0.06;
    }
    if (this.altarBlessingBoost > 0) {
      this.altarBlessingBoost = Math.max(0, this.altarBlessingBoost - dt * 0.55);
    }
    if (this.altarGodRayUniform) {
      this.altarGodRayUniform.uOpacity.value = 0.28 + this.altarBlessingBoost * 0.34;
    }
    if (this.altarLight) {
      this.altarLight.intensity = 6.5 + Math.sin(elapsedTime * 2.4) * 0.6 + this.altarBlessingBoost * 12.0;
    }

    for (let i = this.altarWaves.length - 1; i >= 0; i--) {
      const w = this.altarWaves[i];
      w.age += dt;
      if (w.age < 0) continue;
      const t = w.age / w.duration;
      if (t >= 1) {
        this.root.remove(w.mesh);
        w.mesh.geometry.dispose();
        w.mesh.material.dispose();
        this.altarWaves.splice(i, 1);
      } else {
        const ease = 1 - Math.pow(1 - t, 2.4);
        w.mesh.scale.setScalar(1 + ease * w.maxScale);
        w.mesh.material.opacity = 0.85 * Math.pow(1 - t, 1.6);
      }
    }

    for (let i = this.altarPollenBursts.length - 1; i >= 0; i--) {
      const b = this.altarPollenBursts[i];
      b.age += dt;
      const t = b.age / b.duration;
      if (t >= 1) {
        this.root.remove(b.mesh);
        b.mesh.geometry.dispose();
        b.mesh.material.dispose();
        this.altarPollenBursts.splice(i, 1);
      } else {
        b.swirlAngle += dt * 1.6;
        const r = b.swirlRadius * (1 + t * 0.45);
        b.mesh.position.x = b.centerX + Math.cos(b.swirlAngle) * r;
        b.mesh.position.z = b.centerZ + Math.sin(b.swirlAngle) * r;
        b.mesh.position.y += b.vy * dt;
        b.mesh.material.opacity = 0.95 * (1 - t);
      }
    }

    // 4. Pólen ambiente flutuando nos feixes de sol
    if (this.pollenMotes) {
      const pos = this.pollenMotes.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const s = this.pollenSeeds[i];
        pos.setY(i, pos.getY(i) + Math.sin(elapsedTime * 1.15 + s) * dt * 0.15);
        pos.setX(i, pos.getX(i) + Math.cos(elapsedTime * 0.8 + s) * dt * 0.08);
      }
      pos.needsUpdate = true;
    }

    // 5. Ondulações de água no riacho
    for (let i = this.waterRipples.length - 1; i >= 0; i--) {
      const rp = this.waterRipples[i];
      rp.age += dt;
      const t = rp.age / rp.duration;
      if (t >= 1) {
        this.root.remove(rp.mesh);
        rp.mesh.geometry.dispose();
        rp.mesh.material.dispose();
        this.waterRipples.splice(i, 1);
      } else {
        const ease = 1 - Math.pow(1 - t, 2);
        rp.mesh.scale.setScalar(1 + ease * rp.maxScale);
        rp.mesh.material.opacity = rp.baseOpacity * (1 - t);
      }
    }

    // 6. Fauna Viva Estilizada + Ninhos e Bandos de Pássaros
    if (this.fauna) {
      this.fauna.update(dt, elapsedTime, this._playerPosRef, playerSpeed, this._latestSoundEngine);
    }
  }
}
