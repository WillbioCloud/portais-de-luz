import * as THREE from 'three';
import { BaseMap } from './BaseMap.js';
import { Portal } from '../portals/Portal.js';
import { clamp, damp, smoothstep } from '../core/MathUtils.js';
import { CHROMATIC_NOTES } from '../audio/VoicePitchDetector.js';
import {
  createCaveRockTextures,
  createWeatheredWoodTexture,
  createWaterRippleTexture,
} from '../core/ProceduralTextures.js';

// ============================================================================
// PLANTA FIEL AO DESENHO ("Caminho da caverna.png") EM ESCALA AMPLIADA (1.38x)
// COM GRANDE SALÃO DOS CRISTAIS (~38m × 31m, abóbada de 18.6m com claraboia celeste!)
// ============================================================================

const CAVE_SCALE = 1.38;
const scaleWaypoints = (pts) =>
  pts.map(([x, z]) => [Number((x * CAVE_SCALE).toFixed(2)), Number((z * CAVE_SCALE).toFixed(2))]);

const ENTRANCE_PORTAL_POS = [-12.0 * CAVE_SCALE, 29.0 * CAVE_SCALE];
const FINAL_PORTAL_POS = [58.0 * CAVE_SCALE, 29.0 * CAVE_SCALE];

// Grande Salão Amplo dos Cristais (~37.6m × 31.2m)
const CRYSTAL_HALL_CENTER = [-7.5 * CAVE_SCALE, 2.0 * CAVE_SCALE];
const CRYSTAL_HALL_RX = 18.8;
const CRYSTAL_HALL_RZ = 15.6;

// Claraboia natural no alto da abóbada do Salão dos Cristais (buraco de onde desce a luz solar/lunar)
const SKYLIGHT_CENTER = [CRYSTAL_HALL_CENTER[0] - 1.2, CRYSTAL_HALL_CENTER[1] + 0.8];
const SKYLIGHT_RADIUS = 4.35;

// Raio de ressonância vocal ao redor do personagem (cristais mais próximos mudam de cor com a voz!)
export const VOICE_CRYSTAL_RADIUS = 16.0;

// Trecho 1: Entrada -> curva oeste -> S rochosos subindo até o topo centro-norte
const TUNNEL_WEST_TO_NORTH = scaleWaypoints([
  [-12.0, 30.2],
  [-12.0, 23.0],
  [-16.5, 19.5],
  [-25.5, 20.0],
  [-34.5, 23.2],
  [-43.0, 21.5],
  [-49.0, 14.0],
  [-50.0, 4.0],
  [-45.0, -2.0],
  [-38.0, 0.0],
  [-36.0, -9.5],
  [-29.0, -9.2],
  [-26.0, -16.8],
  [-19.0, -16.5],
  [-16.0, -24.5],
  [-8.0, -27.5],
  [0.0, -25.5],
  [6.0, -20.5],
]);

// Bifurcação norte abrindo no Grande Salão dos Cristais
const TUNNEL_NECK_TO_CRYSTALS = scaleWaypoints([
  [6.0, -20.5],
  [2.0, -14.2],
  [-3.2, -8.2],
  [-6.2, -2.5],
]);

// Trecho 2: Topo norte -> curvas S a sudeste -> volta sul -> subida leste -> pico nordeste -> corredor reto final
const TUNNEL_NORTH_TO_EXIT = scaleWaypoints([
  [6.0, -20.5],
  [13.5, -15.5],
  [20.0, -9.0],
  [20.0, -3.0],
  [14.5, 1.0],
  [13.5, 8.5],
  [17.0, 15.5],
  [21.0, 22.5],
  [30.0, 22.5],
  [37.5, 17.0],
  [39.5, 9.0],
  [38.5, 0.0],
  [37.5, -10.0],
  [40.5, -17.0],
  [46.5, -18.2],
  [49.5, -13.2],
  [53.5, -24.2],
  [58.0, -25.0],
  [58.0, 30.2],
]);

// Paleta natural dos cristais: GRANDE MAIORIA (~70%) em tons ricos de AZUL,
// mais ~30% em gemas raras (ametista, turmalina rosa, esmeralda, citrino dourado e pérola)
const NATURAL_CRYSTAL_PALETTE = [
  { name: 'sapphire', isBlue: true, weight: 0.24, color: '#2b8aff', emissive: '#0c4eb8' },
  { name: 'celestial-cyan', isBlue: true, weight: 0.24, color: '#47e6ff', emissive: '#1192bd' },
  { name: 'glacial-blue', isBlue: true, weight: 0.14, color: '#8af2ff', emissive: '#2ca4c9' },
  { name: 'cobalt-indigo', isBlue: true, weight: 0.10, color: '#4f64ff', emissive: '#1f2eb8' },
  { name: 'amethyst', isBlue: false, weight: 0.09, color: '#ae59ff', emissive: '#6218b5' },
  { name: 'rose-quartz', isBlue: false, weight: 0.06, color: '#ff63b8', emissive: '#b8186b' },
  { name: 'emerald', isBlue: false, weight: 0.06, color: '#35f0a2', emissive: '#0a9958' },
  { name: 'citrine-gold', isBlue: false, weight: 0.04, color: '#ffd257', emissive: '#b87c0c' },
  { name: 'moonstone', isBlue: false, weight: 0.03, color: '#e6f6ff', emissive: '#649ab8' },
];

function pickWeightedPalette(u01) {
  let acc = 0;
  for (let i = 0; i < NATURAL_CRYSTAL_PALETTE.length; i++) {
    acc += NATURAL_CRYSTAL_PALETTE[i].weight;
    if (u01 <= acc) return NATURAL_CRYSTAL_PALETTE[i];
  }
  return NATURAL_CRYSTAL_PALETTE[0];
}

function smin(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function sdCapsule2D(px, pz, ax, az, bx, bz, radius) {
  const vx = px - ax;
  const vz = pz - az;
  const ux = bx - ax;
  const uz = bz - az;
  const lenSq = ux * ux + uz * uz || 1e-6;
  const t = clamp((vx * ux + vz * uz) / lenSq, 0, 1);
  return Math.hypot(vx - ux * t, vz - uz * t) - radius;
}

function polylineSDF(px, pz, pts, radius, smoothK = 2.5) {
  let d = 1e9;
  for (let i = 0; i < pts.length - 1; i++) {
    const segD = sdCapsule2D(px, pz, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], radius);
    d = i === 0 ? segD : smin(d, segD, smoothK);
  }
  return d;
}

function evaluateCrystalChamberSDF(x, z) {
  const dx = x - CRYSTAL_HALL_CENTER[0];
  const dz = z - CRYSTAL_HALL_CENTER[1];
  const ang = Math.atan2(dz, dx);
  const lobe =
    1.0 +
    0.065 * Math.sin(ang * 3.0 + 0.6) +
    0.042 * Math.cos(ang * 5.0 - 0.8) +
    0.025 * Math.sin(ang * 7.0 + 1.2);
  const nx = dx / (CRYSTAL_HALL_RX * lobe);
  const nz = dz / (CRYSTAL_HALL_RZ * lobe);
  return (Math.hypot(nx, nz) - 1.0) * 16.5;
}

/**
 * SDF 2D principal da Caverna Escura (< 0 interior caminhável, >= 0 rocha sólida).
 */
export function evaluateCaveSDF(x, z) {
  const d1 = polylineSDF(x, z, TUNNEL_WEST_TO_NORTH, 3.55, 2.5);
  const dNeck = polylineSDF(x, z, TUNNEL_NECK_TO_CRYSTALS, 3.85, 2.8);
  const d2 = polylineSDF(x, z, TUNNEL_NORTH_TO_EXIT, 3.50, 2.4);
  const dChamber = evaluateCrystalChamberSDF(x, z);

  let d = smin(d1, dNeck, 2.6);
  d = smin(d, d2, 2.4);
  d = smin(d, dChamber, 3.2);

  const nearEntrance = smoothstep(5.0, 2.0, Math.hypot(x - ENTRANCE_PORTAL_POS[0], z - ENTRANCE_PORTAL_POS[1]));
  const nearExit = smoothstep(5.2, 2.2, Math.hypot(x - FINAL_PORTAL_POS[0], z - FINAL_PORTAL_POS[1]));
  const wallOrganicScale = (1 - nearEntrance) * (1 - nearExit);

  const rockWave =
    (Math.sin(x * 0.44 + z * 0.33) * 0.24 + Math.cos(x * 0.98 - z * 0.82) * 0.11) * wallOrganicScale;

  return d + rockWave;
}

/**
 * Prisma hexagonal facetado com ponta piramidal assimétrica natural (zero BoxGeometry!).
 */
function createHexCrystalGeometry(radius = 0.15, shaftHeight = 0.85, tipHeight = 0.34, skewX = 0.02, skewZ = -0.015) {
  const sides = 6;
  const baseRing = [];
  const shoulderRing = [];

  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + (i % 2) * 0.05;
    const rScale = 1.0 + (((i * 37) % 5) - 2) * 0.045;
    const bx = Math.cos(a) * radius * rScale;
    const bz = Math.sin(a) * radius * rScale;
    baseRing.push([bx, -0.05, bz]);
    shoulderRing.push([bx * 0.86 + skewX * 0.5, shaftHeight + ((i % 2) * 0.03 - 0.015), bz * 0.86 + skewZ * 0.5]);
  }

  const apex = [skewX, shaftHeight + tipHeight, skewZ];
  const positions = [];

  const pushTri = (p0, p1, p2) => {
    positions.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
  };

  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    pushTri(baseRing[i], baseRing[next], shoulderRing[next]);
    pushTri(baseRing[i], shoulderRing[next], shoulderRing[i]);
    pushTri(shoulderRing[i], shoulderRing[next], apex);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

function createSoftGlowSpriteTexture(innerRgba = 'rgba(255, 226, 162, 0.95)', midRgba = 'rgba(255, 148, 56, 0.35)') {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0.0, innerRgba);
  g.addColorStop(0.38, midRgba);
  g.addColorStop(1.0, 'rgba(255, 120, 30, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * MAPA 3 — CAVERNA ESCURA REFINADA
 * - Planta SDF fiel a "Caminho da caverna.png" com Grande Salão dos Cristais (~38m × 31m)
 * - Claraboia rochosa aberta no alto do salão com feixes volumétricos de luz solar/lunar, raízes e espelho d'água
 * - ~72 drusas de cristais (chão, pedras e TETO!) de tamanhos e quantidades variadas, maioria em tons de azul + gemas coloridas
 * - Ressonância Vocal Cromática (Dó, Dó#, Ré... Si): cantar no microfone muda a cor dos cristais próximos!
 * - Tocha forte e radiante iluminando amplamente as paredes calcárias quentes, cogumelos bioluminescentes e poças
 */
export class Map03_DarkCave extends BaseMap {
  constructor() {
    super({
      id: 'dark-cave',
      name: 'Caverna Escura',
      subtitle: 'Pegue a tocha, explore os túneis até a Claraboia dos Cristais e cante para mudar suas cores',
      ambience: 'dark-cave',
      surfaceType: 'wet-stone',
      worldRadiusLimit: 135,
    });

    this.entrancePortal = null;
    this.finalPortal = null;

    this.torchGroup = null;
    this.torchLight = null;
    this.torchFillLight = null;
    this.torchFlameUniforms = null;
    this.torchHaloSprite = null;
    this.torchCollected = false;
    this.torchSparks = [];
    this._torchSparkTimer = 0;
    this._torchTipLocal = new THREE.Vector3(0, 0.68, 0);
    this._torchTipWorld = new THREE.Vector3();

    this.crystalClusters = [];
    this.floorCrystalClusters = [];
    this.ceilingCrystalClusters = [];
    this.crystalHallLights = [];
    this.skylightGroup = null;
    this.skylightBeamUniforms = null;
    this.skylightSpot = null;
    this.crystalMotes = null;
    this.crystalMoteSeeds = null;

    // Estado de ressonância musical pela voz do jogador
    this.activeVoiceNote = null;
    this._voiceHoldTimer = 0;
    this._voiceTargetColor = new THREE.Color('#2ee6ff');
    this._voiceTargetEmissive = new THREE.Color('#0992c4');
    this._voiceWaveCooldown = 0;
    this.voiceWaves = [];
    this._tmpColor = new THREE.Color();
    this._tmpEmissive = new THREE.Color();

    this.puddles = [];
    this.steppingStones = [];
    this.sanctuaryPillars = [];
    this.dripEmitters = [];
    this.waterDrops = [];
    this.dripRipples = [];

    this.batRoostPoints = [];
    this._latestSoundEngine = null;
    this._playerPosRef = new THREE.Vector3(ENTRANCE_PORTAL_POS[0], 0, ENTRANCE_PORTAL_POS[1] - 3.5);
  }

  evaluateCaveSDF(x, z) {
    return evaluateCaveSDF(x, z);
  }

  evaluateCaveNormal(x, z) {
    const eps = 0.20;
    const d = evaluateCaveSDF(x, z);
    const gx = evaluateCaveSDF(x + eps, z) - evaluateCaveSDF(x - eps, z);
    const gz = evaluateCaveSDF(x, z + eps) - evaluateCaveSDF(x, z - eps);
    const len = Math.hypot(gx, gz) || 1;
    return {
      sdf: d,
      nx: -gx / len,
      nz: -gz / len,
    };
  }

  _computeRawFloorHeight(x, z) {
    const dEnt = Math.hypot(x - ENTRANCE_PORTAL_POS[0], z - ENTRANCE_PORTAL_POS[1]);
    const dFin = Math.hypot(x - FINAL_PORTAL_POS[0], z - FINAL_PORTAL_POS[1]);
    const flatMask = smoothstep(2.0, 6.2, dEnt) * smoothstep(2.2, 6.5, dFin);

    const undulation =
      Math.sin(x * 0.11 + 0.5) * Math.cos(z * 0.12 - 0.3) * 0.28 +
      Math.sin(x * 0.34 - z * 0.31) * 0.075;

    const chD = evaluateCrystalChamberSDF(x, z);
    const chamberBowl = smoothstep(2.0, -13.0, chD) * -0.24;

    let h = (undulation + chamberBowl + 0.18) * flatMask;

    for (let i = 0; i < this.puddles.length; i++) {
      const p = this.puddles[i];
      const pd = Math.hypot(x - p.x, z - p.z);
      if (pd < p.radius * 1.2) {
        h -= (1 - clamp(pd / (p.radius * 1.2), 0, 1)) * (p.isCentralPool ? 0.08 : 0.035);
      }
    }
    return h;
  }

  getCeilingHeight(x, z) {
    const floorY = this._computeRawFloorHeight(x, z);
    const d = evaluateCaveSDF(x, z);
    const chD = evaluateCrystalChamberSDF(x, z);
    const chamberBlend = smoothstep(2.6, -7.5, chD);

    const peakClearance = THREE.MathUtils.lerp(6.25, 18.6, chamberBlend);
    const wallSpan = THREE.MathUtils.lerp(3.1, 8.8, chamberBlend);
    const archFactor = Math.pow(clamp(-d / wallSpan, 0, 1), 0.44);
    const domeNoise =
      Math.sin(x * 0.28 + z * 0.24) * 0.32 + Math.cos(x * 0.65 - z * 0.54) * 0.15;

    return floorY + 2.55 + (peakClearance - 2.55) * archFactor + domeNoise * archFactor;
  }

  getGroundHeight(x, z) {
    let h = this._computeRawFloorHeight(x, z);
    if (this.entrancePortal) h = Math.max(h, this.entrancePortal.getStepElevation(x, z));
    if (this.finalPortal) h = Math.max(h, this.finalPortal.getStepElevation(x, z));
    for (let i = 0; i < this.steppingStones.length; i++) {
      const st = this.steppingStones[i];
      const d = Math.hypot(x - st.x, z - st.z);
      if (d < st.r) {
        h = Math.max(h, st.topY);
      }
    }
    return h;
  }

  build(scene) {
    super.build(scene);

    this._caveRockTex = createCaveRockTextures(1, 1);
    this._woodTex = createWeatheredWoodTexture();
    this._rippleTex = createWaterRippleTexture();
    this._torchGlowTex = createSoftGlowSpriteTexture();

    this._initPuddleSpecs();

    // Silhueta ambiente sutilíssima nos túneis (toda iluminação rica dos corredores vem da Tocha!)
    this.ambientHemi = new THREE.HemisphereLight('#28324c', '#121016', 0.11);
    this.root.add(this.ambientHemi);

    // 1. Geometria 3D fechada da caverna (com abertura real da claraboia no teto do Salão dos Cristais!)
    this._buildCaveFloorAndCeilingShell();
    this._buildSculptedCaveWalls();
    this._buildSkylightOculusAndSunMoonBeams();
    this._buildSanctuaryColumnsAndTunnelDetails();
    this._buildStalactitesStalagmitesAndPuddles();

    // 2. Portal de Entrada + Tocha coletável forte e radiante logo ao lado!
    this._buildEntrancePortalAndCollectibleTorch();

    // 3. Grande Salão dos Cristais (~72 drusas no chão, pedras e TETO, tamanhos/quantidades/cores variados, maioria azul!)
    this._buildCrystalCavernSanctuary();

    // 4. Portal Final de Pedras Embutido na Parede -> Floresta Densa
    this._buildEmbeddedStoneExitPortal();
  }

  _initPuddleSpecs() {
    this.puddles = [
      // Espelho d'água central sob o feixe de luz da claraboia no Salão dos Cristais!
      { x: SKYLIGHT_CENTER[0] + 1.1, z: SKYLIGHT_CENTER[1] + 0.6, radius: 4.35, isCentralPool: true },
      { x: CRYSTAL_HALL_CENTER[0] - 8.2, z: CRYSTAL_HALL_CENTER[1] - 4.8, radius: 1.75 },
      { x: CRYSTAL_HALL_CENTER[0] + 7.4, z: CRYSTAL_HALL_CENTER[1] + 5.2, radius: 1.60 },
      // Poças nos túneis
      { x: -27.0, z: 27.4, radius: 1.35 },
      { x: -64.0, z: 12.0, radius: 1.45 },
      { x: -44.0, z: -12.6, radius: 1.25 },
      { x: -11.0, z: -36.5, radius: 1.35 },
      { x: 25.5, z: -8.0, radius: 1.25 },
      { x: 34.5, z: 30.5, radius: 1.45 },
      { x: 53.0, z: -5.0, radius: 1.25 },
      { x: 79.8, z: -11.0, radius: 1.30 },
      { x: 80.2, z: 16.5, radius: 1.35 },
    ];
  }

  _buildCaveFloorAndCeilingShell() {
    const minX = -77.5;
    const maxX = 88.5;
    const minZ = -45.5;
    const maxZ = 46.5;
    const step = 1.02;

    const nx = Math.ceil((maxX - minX) / step) + 1;
    const nz = Math.ceil((maxZ - minZ) / step) + 1;

    const sdfGrid = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) {
      const z = minZ + j * step;
      for (let i = 0; i < nx; i++) {
        sdfGrid[j * nx + i] = evaluateCaveSDF(minX + i * step, z);
      }
    }

    // --- A. Piso calcário quente e úmido (reage intensamente à luz dourada da tocha!) ---
    const floorPos = [];
    const floorUv = [];
    const floorCol = [];
    const floorIdx = [];
    const floorVertMap = new Int32Array(nx * nz).fill(-1);

    const cDeepEdge = new THREE.Color('#524842');
    const cWarmLimestone = new THREE.Color('#96826e');
    const cWetCrevice = new THREE.Color('#3b4659');
    const cSanctuaryStone = new THREE.Color('#5a758c');
    const tmpCol = new THREE.Color();

    const getFloorVert = (i, j) => {
      const gIdx = j * nx + i;
      if (floorVertMap[gIdx] !== -1) return floorVertMap[gIdx];

      const x = minX + i * step;
      const z = minZ + j * step;
      const d = sdfGrid[gIdx];
      const y = this._computeRawFloorHeight(x, z);

      const vIndex = floorPos.length / 3;
      floorPos.push(x, y, z);
      floorUv.push(x * 0.22, z * 0.22);

      const centerFactor = smoothstep(-0.15, -2.6, d);
      const chFactor = smoothstep(2.5, -6.0, evaluateCrystalChamberSDF(x, z));
      const grain = Math.sin(x * 0.75 + z * 0.62) * 0.5 + 0.5;

      tmpCol.copy(cDeepEdge).lerp(cWarmLimestone, centerFactor * (0.76 + grain * 0.24));
      tmpCol.lerp(cSanctuaryStone, chFactor * 0.55);

      for (let p = 0; p < this.puddles.length; p++) {
        const pd = Math.hypot(x - this.puddles[p].x, z - this.puddles[p].z);
        if (pd < this.puddles[p].radius * 1.3) {
          tmpCol.lerp(cWetCrevice, smoothstep(this.puddles[p].radius * 1.3, 0, pd) * 0.65);
        }
      }

      floorCol.push(tmpCol.r, tmpCol.g, tmpCol.b);
      floorVertMap[gIdx] = vIndex;
      return vIndex;
    };

    // --- B. Abóbada rochosa com ABERTURA REAL DA CLARABOIA no Salão dos Cristais ---
    const ceilPos = [];
    const ceilUv = [];
    const ceilCol = [];
    const ceilIdx = [];
    const ceilVertMap = new Int32Array(nx * nz).fill(-1);

    const cCeilDark = new THREE.Color('#473f3c');
    const cCeilWarm = new THREE.Color('#7d6b5b');
    const cCeilSkyRim = new THREE.Color('#8cb2d6');

    const getCeilVert = (i, j) => {
      const gIdx = j * nx + i;
      if (ceilVertMap[gIdx] !== -1) return ceilVertMap[gIdx];

      const x = minX + i * step;
      const z = minZ + j * step;
      const d = sdfGrid[gIdx];
      const fy = this._computeRawFloorHeight(x, z);
      const distSky = Math.hypot(x - SKYLIGHT_CENTER[0], z - SKYLIGHT_CENTER[1]);

      let cy;
      if (d >= 0.18) {
        cy = fy + 2.3;
      } else {
        cy = this.getCeilingHeight(x, z) + 0.25;
        // Borda da claraboia curva suavemente para cima formando chaminé natural na rocha!
        const rimFlare = smoothstep(SKYLIGHT_RADIUS + 3.2, SKYLIGHT_RADIUS - 0.3, distSky);
        cy += rimFlare * 2.4;
      }

      const vIndex = ceilPos.length / 3;
      ceilPos.push(x, cy, z);
      ceilUv.push(x * 0.17, z * 0.17);

      const skyRimGlow = smoothstep(SKYLIGHT_RADIUS + 5.5, SKYLIGHT_RADIUS, distSky);
      tmpCol.copy(cCeilDark).lerp(cCeilWarm, smoothstep(0.0, -2.6, d) * 0.85);
      tmpCol.lerp(cCeilSkyRim, skyRimGlow * 0.72);
      ceilCol.push(tmpCol.r, tmpCol.g, tmpCol.b);

      ceilVertMap[gIdx] = vIndex;
      return vIndex;
    };

    for (let j = 0; j < nz - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const d00 = sdfGrid[j * nx + i];
        const d10 = sdfGrid[j * nx + (i + 1)];
        const d01 = sdfGrid[(j + 1) * nx + i];
        const d11 = sdfGrid[(j + 1) * nx + (i + 1)];

        if (Math.min(d00, d10, d01, d11) > 1.15) continue;

        const f00 = getFloorVert(i, j);
        const f10 = getFloorVert(i + 1, j);
        const f01 = getFloorVert(i, j + 1);
        const f11 = getFloorVert(i + 1, j + 1);
        floorIdx.push(f00, f01, f10, f10, f01, f11);

        // Recorta o buraco real da claraboia no alto do Salão dos Cristais!
        const cellCx = minX + (i + 0.5) * step;
        const cellCz = minZ + (j + 0.5) * step;
        const skyAng = Math.atan2(cellCz - SKYLIGHT_CENTER[1], cellCx - SKYLIGHT_CENTER[0]);
        const jaggedSkyR = SKYLIGHT_RADIUS * (1.0 + 0.11 * Math.sin(skyAng * 5 + 0.4) + 0.07 * Math.cos(skyAng * 8));
        if (Math.hypot(cellCx - SKYLIGHT_CENTER[0], cellCz - SKYLIGHT_CENTER[1]) < jaggedSkyR) {
          continue;
        }

        const c00 = getCeilVert(i, j);
        const c10 = getCeilVert(i + 1, j);
        const c01 = getCeilVert(i, j + 1);
        const c11 = getCeilVert(i + 1, j + 1);
        ceilIdx.push(c00, c10, c01, c10, c11, c01);
      }
    }

    const floorGeo = new THREE.BufferGeometry();
    floorGeo.setAttribute('position', new THREE.Float32BufferAttribute(floorPos, 3));
    floorGeo.setAttribute('uv', new THREE.Float32BufferAttribute(floorUv, 2));
    floorGeo.setAttribute('color', new THREE.Float32BufferAttribute(floorCol, 3));
    floorGeo.setIndex(floorIdx);
    floorGeo.computeVertexNormals();

    this.floorMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: this._caveRockTex.map,
      bumpMap: this._caveRockTex.bumpMap,
      bumpScale: 0.15,
      roughness: 0.52,
      metalness: 0.10,
    });
    const floorMesh = new THREE.Mesh(floorGeo, this.floorMat);
    floorMesh.receiveShadow = true;
    this.root.add(floorMesh);

    const ceilGeo = new THREE.BufferGeometry();
    ceilGeo.setAttribute('position', new THREE.Float32BufferAttribute(ceilPos, 3));
    ceilGeo.setAttribute('uv', new THREE.Float32BufferAttribute(ceilUv, 2));
    ceilGeo.setAttribute('color', new THREE.Float32BufferAttribute(ceilCol, 3));
    ceilGeo.setIndex(ceilIdx);
    ceilGeo.computeVertexNormals();

    this.rockWallMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: this._caveRockTex.map,
      bumpMap: this._caveRockTex.bumpMap,
      bumpScale: 0.22,
      roughness: 0.78,
      metalness: 0.05,
      side: THREE.DoubleSide,
    });

    const ceilMesh = new THREE.Mesh(ceilGeo, this.rockWallMat);
    this.root.add(ceilMesh);
  }

  _buildSculptedCaveWalls() {
    const minX = -77.0;
    const maxX = 88.0;
    const minZ = -45.0;
    const maxZ = 46.0;
    const step = 0.92;
    const isoLevel = 0.08;

    const nx = Math.ceil((maxX - minX) / step) + 1;
    const nz = Math.ceil((maxZ - minZ) / step) + 1;

    const grid = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) {
      const z = minZ + j * step;
      for (let i = 0; i < nx; i++) {
        grid[j * nx + i] = evaluateCaveSDF(minX + i * step, z) - isoLevel;
      }
    }

    const ringProfile = [
      { hFrac: -0.08, inOff: -0.28, strataAmp: 0.0 },
      { hFrac: 0.06, inOff: 0.06, strataAmp: 0.18 },
      { hFrac: 0.22, inOff: -0.04, strataAmp: 0.28 },
      { hFrac: 0.40, inOff: 0.16, strataAmp: 0.34 },
      { hFrac: 0.58, inOff: 0.32, strataAmp: 0.30 },
      { hFrac: 0.76, inOff: 0.65, strataAmp: 0.24 },
      { hFrac: 0.92, inOff: 1.18, strataAmp: 0.16 },
      { hFrac: 1.05, inOff: 1.85, strataAmp: 0.06 },
    ];
    const rings = ringProfile.length;

    const positions = [];
    const uvs = [];
    const colors = [];
    const indices = [];
    const edgeCache = new Map();

    // Tons calcários/arenito ricos que ficam dourados sob a luz da tocha e prateados sob o luar!
    const cBaseRock = new THREE.Color('#52463f');
    const cMidRock = new THREE.Color('#9c8671');
    const cUpperRock = new THREE.Color('#6e6158');
    const cCrystalWall = new THREE.Color('#5a7a94');
    const tmpCol = new THREE.Color();

    const buildEdgeColumn = (edgeKey, px, pz) => {
      const cached = edgeCache.get(edgeKey);
      if (cached !== undefined) return cached;

      const baseIdx = positions.length / 3;
      const nInfo = this.evaluateCaveNormal(px, pz);
      const fy = this._computeRawFloorHeight(px, pz);
      const chD = evaluateCrystalChamberSDF(px, pz);
      const chBlend = smoothstep(2.8, -6.5, chD);
      const wallSpanH = THREE.MathUtils.lerp(5.35, 14.8, chBlend);

      const portalCalm =
        smoothstep(1.8, 4.4, Math.hypot(px - ENTRANCE_PORTAL_POS[0], pz - ENTRANCE_PORTAL_POS[1])) *
        smoothstep(2.0, 4.8, Math.hypot(px - FINAL_PORTAL_POS[0], pz - FINAL_PORTAL_POS[1]));

      const arcU = (px + pz) * 0.20 + Math.atan2(nInfo.nz, nInfo.nx) * 0.65;

      for (let r = 0; r < rings; r++) {
        const rp = ringProfile[r];
        const wy = fy + rp.hFrac * wallSpanH;
        const strataNoise =
          (Math.sin(px * 0.75 + wy * 1.45 + pz * 0.66) * 0.62 +
            Math.cos(px * 1.65 - wy * 2.5 + pz * 1.45) * 0.38) *
          rp.strataAmp *
          portalCalm;

        const inward = rp.inOff * (1 + chBlend * 0.45) + strataNoise;
        const wx = px + nInfo.nx * inward;
        const wz = pz + nInfo.nz * inward;

        positions.push(wx, wy, wz);
        uvs.push(arcU, wy * 0.24);

        const hNorm = clamp(rp.hFrac, 0, 1);
        tmpCol
          .copy(cBaseRock)
          .lerp(cMidRock, Math.sin(hNorm * Math.PI) * 0.92)
          .lerp(cUpperRock, smoothstep(0.6, 1.0, hNorm) * 0.55);
        tmpCol.lerp(cCrystalWall, chBlend * 0.42);
        colors.push(tmpCol.r, tmpCol.g, tmpCol.b);
      }

      edgeCache.set(edgeKey, baseIdx);
      return baseIdx;
    };

    const emitWallStrip = (colA, colB) => {
      for (let r = 0; r < rings - 1; r++) {
        const a0 = colA + r;
        const a1 = colA + r + 1;
        const b0 = colB + r;
        const b1 = colB + r + 1;
        indices.push(a0, b0, b1, a0, b1, a1);
      }
    };

    const interp = (v1, v2) => {
      const denom = v1 - v2;
      return Math.abs(denom) > 1e-6 ? clamp(v1 / denom, 0, 1) : 0.5;
    };

    for (let j = 0; j < nz - 1; j++) {
      const z0 = minZ + j * step;
      const z1 = z0 + step;
      for (let i = 0; i < nx - 1; i++) {
        const x0 = minX + i * step;
        const x1 = x0 + step;

        const v0 = grid[j * nx + i];
        const v1 = grid[j * nx + (i + 1)];
        const v2 = grid[(j + 1) * nx + (i + 1)];
        const v3 = grid[(j + 1) * nx + i];

        let mask = 0;
        if (v0 < 0) mask |= 1;
        if (v1 < 0) mask |= 2;
        if (v2 < 0) mask |= 4;
        if (v3 < 0) mask |= 8;
        if (mask === 0 || mask === 15) continue;

        const getTopCol = () => buildEdgeColumn(`H_${i}_${j}`, x0 + interp(v0, v1) * step, z0);
        const getRightCol = () => buildEdgeColumn(`V_${i + 1}_${j}`, x1, z0 + interp(v1, v2) * step);
        const getBottomCol = () => buildEdgeColumn(`H_${i}_${j + 1}`, x0 + interp(v3, v2) * step, z1);
        const getLeftCol = () => buildEdgeColumn(`V_${i}_${j}`, x0, z0 + interp(v0, v3) * step);

        switch (mask) {
          case 1:
            emitWallStrip(getTopCol(), getLeftCol());
            break;
          case 2:
            emitWallStrip(getRightCol(), getTopCol());
            break;
          case 3:
            emitWallStrip(getRightCol(), getLeftCol());
            break;
          case 4:
            emitWallStrip(getBottomCol(), getRightCol());
            break;
          case 5:
            emitWallStrip(getTopCol(), getRightCol());
            emitWallStrip(getBottomCol(), getLeftCol());
            break;
          case 6:
            emitWallStrip(getBottomCol(), getTopCol());
            break;
          case 7:
            emitWallStrip(getBottomCol(), getLeftCol());
            break;
          case 8:
            emitWallStrip(getLeftCol(), getBottomCol());
            break;
          case 9:
            emitWallStrip(getTopCol(), getBottomCol());
            break;
          case 10:
            emitWallStrip(getLeftCol(), getTopCol());
            emitWallStrip(getRightCol(), getBottomCol());
            break;
          case 11:
            emitWallStrip(getRightCol(), getBottomCol());
            break;
          case 12:
            emitWallStrip(getLeftCol(), getRightCol());
            break;
          case 13:
            emitWallStrip(getTopCol(), getRightCol());
            break;
          case 14:
            emitWallStrip(getLeftCol(), getTopCol());
            break;
          default:
            break;
        }
      }
    }

    const wallGeo = new THREE.BufferGeometry();
    wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    wallGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    wallGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    wallGeo.setIndex(indices);
    wallGeo.computeVertexNormals();

    const wallMesh = new THREE.Mesh(wallGeo, this.rockWallMat);
    wallMesh.receiveShadow = true;
    this.root.add(wallMesh);
  }

  /**
   * Constrói a Claraboia Natural (buraco aberto no alto da caverna) com:
   * - Borda rochosa irregular esculpida + raízes e cipós pendurados
   * - Domo de céu estrelado / luar prateado-dourado visível lá em cima através da abertura
   * - Feixes volumétricos (God Rays) descendo diagonalmente sobre o espelho d'água e pedras de travessia!
   */
  _buildSkylightOculusAndSunMoonBeams() {
    this.skylightGroup = new THREE.Group();
    this.root.add(this.skylightGroup);

    const sx = SKYLIGHT_CENTER[0];
    const sz = SKYLIGHT_CENTER[1];
    const rimY = 18.8;

    // 1. Anel rochoso natural esculpido contornando o buraco no teto
    const rimRockMat = new THREE.MeshStandardMaterial({
      color: '#76899e',
      map: this._caveRockTex.map,
      bumpMap: this._caveRockTex.bumpMap,
      bumpScale: 0.16,
      roughness: 0.82,
    });
    const mossMat = new THREE.MeshStandardMaterial({
      color: '#3f7852',
      roughness: 0.78,
    });

    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const r = SKYLIGHT_RADIUS + 0.55 + (i % 3) * 0.25;
      const boulder = new THREE.Mesh(new THREE.DodecahedronGeometry(1.35 + (i % 2) * 0.35, 1), i % 4 === 0 ? mossMat : rimRockMat);
      boulder.scale.set(1.25, 0.95, 1.15);
      boulder.position.set(sx + Math.cos(a) * r, rimY + 0.4 + (i % 2) * 0.35, sz + Math.sin(a) * r);
      boulder.rotation.set(a * 0.3, a, 0.2);
      this.skylightGroup.add(boulder);
    }

    // Cipós e raízes orgânicas pendendo da claraboia iluminados pelo feixe celeste
    const vineMat = new THREE.MeshStandardMaterial({ color: '#3b6b45', roughness: 0.75 });
    for (let v = 0; v < 14; v++) {
      const va = (v / 14) * Math.PI * 2 + 0.2;
      const vr = SKYLIGHT_RADIUS - 0.15 + (v % 3) * 0.25;
      const vLen = 2.2 + (v % 4) * 1.05;
      const vx = sx + Math.cos(va) * vr;
      const vz = sz + Math.sin(va) * vr;
      const vCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(vx, rimY + 0.5, vz),
        new THREE.Vector3(vx - Math.cos(va) * 0.28, rimY - vLen * 0.5, vz - Math.sin(va) * 0.28),
        new THREE.Vector3(vx - Math.cos(va) * 0.14, rimY - vLen, vz - Math.sin(va) * 0.14),
      ]);
      const vine = new THREE.Mesh(new THREE.TubeGeometry(vCurve, 10, 0.038, 6, false), vineMat);
      this.skylightGroup.add(vine);
    }

    // 2. Domo de Céu Celeste acima do buraco (visível ao olhar para cima pelo vão da rocha!)
    const skyCapGeo = new THREE.SphereGeometry(11.5, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.52);
    const skyCapMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vLocalPos;
        void main() {
          vLocalPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vLocalPos;
        float hash21(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }
        void main() {
          vec3 dir = normalize(vLocalPos);
          // Céu crepuscular/lunar mágico visto pela abertura da caverna
          vec3 deepSky = vec3(0.08, 0.18, 0.36);
          vec3 glowSky = vec3(0.45, 0.72, 0.98);
          vec3 sunMoonDisc = vec3(1.15, 1.08, 0.92);

          vec3 lightDir = normalize(vec3(-0.18, 0.96, -0.14));
          float dDot = max(dot(dir, lightDir), 0.0);
          vec3 col = mix(deepSky, glowSky, pow(dDot, 3.0) * 0.85);
          col += sunMoonDisc * (pow(dDot, 42.0) * 0.85 + pow(dDot, 220.0) * 1.2);

          // Estrelas delicadas no céu acima da claraboia
          vec2 cell = floor(dir.xz * 48.0);
          float star = step(0.965, hash21(cell));
          col += vec3(0.9, 0.96, 1.0) * star * 0.85;

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const skyCap = new THREE.Mesh(skyCapGeo, skyCapMat);
    skyCap.position.set(sx, rimY - 1.2, sz);
    this.skylightGroup.add(skyCap);

    // 3. Feixes Volumétricos de Luz (God Rays celestes entrando pelo buraco até o espelho d'água!)
    this.skylightBeamUniforms = {
      uTime: { value: 0 },
      uOpacity: { value: 1.0 },
    };

    const beamMat = new THREE.ShaderMaterial({
      uniforms: this.skylightBeamUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormalView = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        uniform float uTime;
        uniform float uOpacity;
        void main() {
          // Suavização Fresnel para zero bordas duras nas laterais do cone de luz!
          float fresnel = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 1.75);
          float vertFade = smoothstep(0.0, 0.20, vUv.y) * smoothstep(1.0, 0.62, vUv.y);

          // Raios finos de luz e poeira suspensa deslizando lentamente
          float streak1 = sin(vUv.x * 37.699 + uTime * 0.35 + vUv.y * 4.0) * 0.5 + 0.5;
          float streak2 = cos(vUv.x * 62.831 - uTime * 0.24 - vUv.y * 3.0) * 0.5 + 0.5;
          float rays = 0.58 + 0.42 * (streak1 * 0.6 + streak2 * 0.4);

          vec3 topColor = vec3(0.88, 0.95, 1.0);   // luar prateado-celeste
          vec3 warmHint = vec3(1.0, 0.92, 0.76);   // toque solar perolado
          vec3 col = mix(warmHint, topColor, vUv.y * 0.7);

          float alpha = fresnel * vertFade * rays * 0.22 * uOpacity;
          gl_FragColor = vec4(col * alpha * 1.6, alpha);
        }
      `,
    });

    const beamHeight = 20.2;
    const beamConfigs = [
      { topR: 3.1, botR: 5.4, ox: 0.0, oz: 0.0, rotZ: -0.09, rotX: 0.05 },
      { topR: 1.9, botR: 3.6, ox: -0.6, oz: 0.3, rotZ: -0.11, rotX: 0.03 },
      { topR: 1.2, botR: 2.4, ox: 0.5, oz: -0.2, rotZ: -0.07, rotX: 0.07 },
    ];
    beamConfigs.forEach((bc) => {
      const coneGeo = new THREE.CylinderGeometry(bc.topR, bc.botR, beamHeight, 28, 1, true);
      const beam = new THREE.Mesh(coneGeo, beamMat);
      beam.position.set(sx + bc.ox + 0.9, rimY - beamHeight * 0.46, sz + bc.oz + 0.5);
      beam.rotation.set(bc.rotX, 0, bc.rotZ);
      this.skylightGroup.add(beam);
    });

    // Pedras chatas musgosas caminháveis cruzando o espelho d'água sob o feixe de luz!
    const poolCenter = this.puddles[0];
    const stepCoords = [
      [poolCenter.x - 1.6, poolCenter.z - 0.9, 0.68],
      [poolCenter.x - 0.1, poolCenter.z + 0.1, 0.82],
      [poolCenter.x + 1.5, poolCenter.z + 0.9, 0.64],
    ];
    stepCoords.forEach(([stX, stZ, stR], idx) => {
      const baseF = this._computeRawFloorHeight(stX, stZ);
      const stoneGeo = new THREE.CylinderGeometry(stR * 0.92, stR * 1.05, 0.18, 12);
      const stone = new THREE.Mesh(stoneGeo, idx === 1 ? mossMat : rimRockMat);
      stone.position.set(stX, baseF + 0.06, stZ);
      stone.receiveShadow = true;
      this.skylightGroup.add(stone);
      this.steppingStones.push({ x: stX, z: stZ, r: stR, topY: baseF + 0.15 });
    });

    // Luz real vinda do buraco da claraboia iluminando o centro do Salão dos Cristais!
    this.skylightSpot = new THREE.PointLight('#dceeff', 32.0, 29.0, 1.45);
    this.skylightSpot.position.set(sx + 0.6, 14.5, sz + 0.4);
    this.root.add(this.skylightSpot);
  }

  /**
   * Colunas rochosas naturais no Salão dos Cristais + cogumelos bioluminescentes e matacões nos túneis!
   */
  _buildSanctuaryColumnsAndTunnelDetails() {
    const colMat = new THREE.MeshStandardMaterial({
      color: '#7d6e62',
      map: this._caveRockTex.map,
      bumpMap: this._caveRockTex.bumpMap,
      bumpScale: 0.20,
      roughness: 0.76,
    });

    // 3 imponentes colunas naturais calcárias (estalagnatos) emoldurando o Salão Amplo (como nas fotos de referência!)
    const columnSpots = [
      { x: CRYSTAL_HALL_CENTER[0] - 9.2, z: CRYSTAL_HALL_CENTER[1] + 5.8, r: 1.05 },
      { x: CRYSTAL_HALL_CENTER[0] + 8.8, z: CRYSTAL_HALL_CENTER[1] - 4.6, r: 0.98 },
      { x: CRYSTAL_HALL_CENTER[0] - 6.8, z: CRYSTAL_HALL_CENTER[1] - 8.2, r: 0.92 },
    ];

    columnSpots.forEach((cs, idx) => {
      const fy = this._computeRawFloorHeight(cs.x, cs.z);
      const cy = this.getCeilingHeight(cs.x, cs.z);
      const h = Math.max(6.0, cy - fy + 0.6);

      const profile = [];
      for (let k = 0; k <= 12; k++) {
        const t = k / 12;
        // Afinamento ampulheta natural de coluna de caverna (larga na base e no teto, esculpida no meio!)
        const waist = 0.68 + 0.72 * Math.pow(Math.abs(t - 0.5) * 2.0, 1.8);
        const crag = 1.0 + Math.sin(t * Math.PI * 5 + idx) * 0.08;
        profile.push(new THREE.Vector2(cs.r * waist * crag, t * h));
      }
      const colMesh = new THREE.Mesh(new THREE.LatheGeometry(profile, 16), colMat);
      colMesh.position.set(cs.x, fy - 0.25, cs.z);
      colMesh.castShadow = true;
      colMesh.receiveShadow = true;
      this.root.add(colMesh);

      this.sanctuaryPillars.push({ x: cs.x, z: cs.z, r: cs.r * 0.85, minY: fy - 0.5, maxY: cy });
    });

    // Pequenos aglomerados de cogumelos bioluminescentes delicados nas bordas úmidas dos túneis!
    const stemMat = new THREE.MeshStandardMaterial({ color: '#d8e6ec', roughness: 0.6 });
    const capMats = [
      new THREE.MeshStandardMaterial({
        color: '#5cf2ff',
        emissive: new THREE.Color('#14a8c9'),
        emissiveIntensity: 0.95,
        roughness: 0.3,
      }),
      new THREE.MeshStandardMaterial({
        color: '#6bffb8',
        emissive: new THREE.Color('#14b56d'),
        emissiveIntensity: 0.90,
        roughness: 0.3,
      }),
      new THREE.MeshStandardMaterial({
        color: '#ffc66b',
        emissive: new THREE.Color('#c77414'),
        emissiveIntensity: 0.85,
        roughness: 0.3,
      }),
    ];

    const capGeo = new THREE.SphereGeometry(0.085, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58);
    let mSeed = 91;
    const nextRand = () => {
      mSeed = (mSeed * 16807) % 2147483647;
      return (mSeed - 1) / 2147483646;
    };

    for (let i = 0; i < 190; i++) {
      const mx = -72 + nextRand() * 156;
      const mz = -42 + nextRand() * 84;
      const d = evaluateCaveSDF(mx, mz);
      // Nasce apenas colado ao rodapé úmido das paredes (nunca no meio do caminho!)
      if (d > -0.22 || d < -0.72) continue;
      if (Math.hypot(mx - ENTRANCE_PORTAL_POS[0], mz - ENTRANCE_PORTAL_POS[1]) < 6) continue;
      if (Math.hypot(mx - FINAL_PORTAL_POS[0], mz - FINAL_PORTAL_POS[1]) < 6) continue;

      const fy = this._computeRawFloorHeight(mx, mz);
      const colony = new THREE.Group();
      colony.position.set(mx, fy, mz);
      const mat = capMats[i % capMats.length];
      const count = 2 + (i % 3);

      for (let c = 0; c < count; c++) {
        const ca = (c / count) * Math.PI * 2 + i;
        const sc = 0.55 + c * 0.25;
        const sh = 0.14 * sc;
        const ox = Math.cos(ca) * 0.10;
        const oz = Math.sin(ca) * 0.10;

        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012 * sc, 0.02 * sc, sh, 6), stemMat);
        stem.position.set(ox, sh * 0.5, oz);
        colony.add(stem);

        const cap = new THREE.Mesh(capGeo, mat);
        cap.scale.set(sc, sc * 0.85, sc);
        cap.position.set(ox, sh - 0.01, oz);
        colony.add(cap);
      }
      this.root.add(colony);
    }
  }

  _buildStalactitesStalagmitesAndPuddles() {
    const formationMat = new THREE.MeshStandardMaterial({
      color: '#7e6f63',
      map: this._caveRockTex.map,
      bumpMap: this._caveRockTex.bumpMap,
      bumpScale: 0.14,
      roughness: 0.68,
      metalness: 0.06,
    });

    const puddleMat = new THREE.MeshStandardMaterial({
      color: '#102436',
      roughness: 0.03,
      metalness: 0.82,
      transparent: true,
      opacity: 0.78,
    });

    const makeSpireGeo = (radius, length, seed) => {
      const geo = new THREE.ConeGeometry(radius, length, 9, 5);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const vz = pos.getZ(i);
        const rib = 1.0 + Math.sin(Math.atan2(vz, vx) * 4 + vy * 2.2 + seed) * 0.15;
        pos.setXYZ(i, vx * rib, vy, vz * rib);
      }
      geo.computeVertexNormals();
      return geo;
    };

    const spireVariants = [
      makeSpireGeo(0.26, 1.45, 0.5),
      makeSpireGeo(0.35, 2.15, 2.1),
      makeSpireGeo(0.19, 1.05, 4.3),
    ];

    this.puddles.forEach((p, idx) => {
      const fy = this._computeRawFloorHeight(p.x, p.z);
      const puddleGeo = new THREE.CircleGeometry(p.radius, 28);
      puddleGeo.rotateX(-Math.PI / 2);
      const pPos = puddleGeo.attributes.position;
      for (let i = 1; i < pPos.count; i++) {
        const ang = Math.atan2(pPos.getZ(i), pPos.getX(i));
        const organic = 1.0 + Math.sin(ang * 3 + idx) * 0.12 + Math.cos(ang * 5 - idx) * 0.07;
        pPos.setX(i, pPos.getX(i) * organic);
        pPos.setZ(i, pPos.getZ(i) * organic);
      }

      const puddleMesh = new THREE.Mesh(puddleGeo, puddleMat);
      puddleMesh.position.set(p.x, fy + 0.022, p.z);
      puddleMesh.receiveShadow = true;
      this.root.add(puddleMesh);

      // Na piscina central há a claraboia aberta acima, então a gota cai da borda da claraboia!
      const dropX = p.isCentralPool ? SKYLIGHT_CENTER[0] + SKYLIGHT_RADIUS * 0.72 : p.x;
      const dropZ = p.isCentralPool ? SKYLIGHT_CENTER[1] : p.z;
      const ceilY = this.getCeilingHeight(dropX, dropZ);
      const stalLen = p.isCentralPool ? 1.8 : 1.5;

      if (!p.isCentralPool) {
        const stal = new THREE.Mesh(spireVariants[idx % spireVariants.length], formationMat);
        stal.rotation.x = Math.PI;
        stal.scale.set(1.0, stalLen / 1.45, 1.0);
        stal.position.set(dropX, ceilY - stalLen * 0.42, dropZ);
        this.root.add(stal);
      }

      this.dripEmitters.push({
        x: dropX,
        z: dropZ,
        startY: p.isCentralPool ? 18.2 : ceilY - stalLen * 0.88,
        floorY: fy + 0.026,
        timer: 0.5 + ((idx * 0.73) % 3.2),
        interval: 2.5 + (idx % 4) * 0.8,
      });
    });

    let seed = 23;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let k = 0; k < 280; k++) {
      const rx = -74 + rand() * 158;
      const rz = -43 + rand() * 86;
      const d = evaluateCaveSDF(rx, rz);
      if (Math.hypot(rx - SKYLIGHT_CENTER[0], rz - SKYLIGHT_CENTER[1]) < SKYLIGHT_RADIUS + 1.2) continue;

      if (d < -0.6) {
        const ceilY = this.getCeilingHeight(rx, rz);
        const isChamber = evaluateCrystalChamberSDF(rx, rz) < -1.0;
        const lenScale = isChamber ? 1.2 + rand() * 1.15 : 0.7 + rand() * 0.8;

        const stal = new THREE.Mesh(spireVariants[k % spireVariants.length], formationMat);
        stal.rotation.x = Math.PI;
        stal.rotation.y = rand() * Math.PI * 2;
        stal.scale.set(0.85 + rand() * 0.45, lenScale, 0.85 + rand() * 0.45);
        stal.position.set(rx, ceilY - 0.55 * lenScale, rz);
        this.root.add(stal);

        if (this.batRoostPoints.length < 28 && d < -1.5) {
          this.batRoostPoints.push({
            position: new THREE.Vector3(rx, ceilY - 0.18, rz),
            normal: new THREE.Vector3(0, -1, 0),
            zone: isChamber ? 'crystal-hall' : 'tunnel',
          });
        }
      } else if (d < -0.20 && d >= -0.58 && k % 2 === 0) {
        const nearPortal =
          Math.hypot(rx - ENTRANCE_PORTAL_POS[0], rz - ENTRANCE_PORTAL_POS[1]) < 5.0 ||
          Math.hypot(rx - FINAL_PORTAL_POS[0], rz - FINAL_PORTAL_POS[1]) < 5.0;
        if (!nearPortal) {
          const fy = this._computeRawFloorHeight(rx, rz);
          const stag = new THREE.Mesh(spireVariants[2], formationMat);
          const sScale = 0.7 + rand() * 0.65;
          stag.scale.set(sScale, sScale, sScale);
          stag.position.set(rx, fy + 0.38 * sScale, rz);
          stag.rotation.y = rand() * Math.PI * 2;
          this.root.add(stag);
        }
      }
    }
  }

  _buildEntrancePortalAndCollectibleTorch() {
    const ex = ENTRANCE_PORTAL_POS[0];
    const ez = ENTRANCE_PORTAL_POS[1];
    const ey = this._computeRawFloorHeight(ex, ez);

    this.entrancePortal = new Portal({
      id: 'portal-cave-to-beach',
      variant: 'wood-house',
      targetMapId: 'beach-island',
      targetSpawnId: 'from-cave',
      label: 'Retornar à Ilha de Praia',
      hasDoor: false,
      position: [ex, ey, ez],
      rotationY: Math.PI,
      colorPrimary: '#3fc6cf',
      colorSecondary: '#ffdc92',
      colorRim: '#ffffff',
      frameWoodColor: '#69462c',
      doorWoodColor: '#7d5335',
    });
    this.root.add(this.entrancePortal.group);
    this.portals.push(this.entrancePortal);

    const sconceX = ex + 2.15;
    const sconceZ = ez - 5.4;
    const sconceY = this._computeRawFloorHeight(sconceX, sconceZ);

    const sconcePedestal = new THREE.Group();
    sconcePedestal.position.set(sconceX, sconceY, sconceZ);
    this.root.add(sconcePedestal);

    const pedRockMat = new THREE.MeshStandardMaterial({
      color: '#7c6d60',
      map: this._caveRockTex.map,
      bumpMap: this._caveRockTex.bumpMap,
      bumpScale: 0.12,
      roughness: 0.82,
    });
    const ironMat = new THREE.MeshStandardMaterial({
      color: '#2c2f36',
      roughness: 0.45,
      metalness: 0.75,
    });

    const baseStone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.48, 1), pedRockMat);
    baseStone.scale.set(1.15, 0.95, 1.1);
    baseStone.position.y = 0.34;
    sconcePedestal.add(baseStone);

    const upperStone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.33, 1), pedRockMat);
    upperStone.scale.set(1.0, 1.15, 1.0);
    upperStone.position.y = 0.78;
    sconcePedestal.add(upperStone);

    const ironCradle = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.022, 10, 20), ironMat);
    ironCradle.rotation.x = Math.PI / 2;
    ironCradle.position.y = 1.08;
    sconcePedestal.add(ironCradle);

    this.torchGroup = this._createDetailedTorchMesh(ironMat);
    this.torchGroup.position.set(0, 1.05, 0);
    this.torchGroup.rotation.z = 0.10;
    sconcePedestal.add(this.torchGroup);

    this._sconceWorldPos = new THREE.Vector3(sconceX, sconceY + 1.15, sconceZ);
    this._sconceCollider = { x: sconceX, z: sconceZ, r: 0.46, minY: sconceY, maxY: sconceY + 1.2 };

    this.interactables.push({
      id: 'pickup_cave_torch',
      label: 'Pegar tocha',
      icon: 'torch',
      radius: 3.1,
      priority: 2.0,
      getPosition: () => this._sconceWorldPos.clone(),
      canInteract: () => !this.torchCollected,
      getLabel: () => 'Pegar tocha',
      onInteract: (ctx) => {
        if (this.torchCollected) return;
        this.torchCollected = true;
        if (ctx?.soundEngine) {
          this._latestSoundEngine = ctx.soundEngine;
          ctx.soundEngine.playTorchPickup();
        }
        if (ctx?.characterModel) {
          ctx.characterModel.equipTorch(this.torchGroup);
        }
      },
    });
  }

  _createDetailedTorchMesh(ironMat) {
    const group = new THREE.Group();

    const handleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.14, 0),
      new THREE.Vector3(0.008, 0.12, -0.006),
      new THREE.Vector3(-0.006, 0.34, 0.008),
      new THREE.Vector3(0, 0.54, 0),
    ]);
    const handleGeo = new THREE.TubeGeometry(handleCurve, 16, 0.038, 10, false);
    const hPos = handleGeo.attributes.position;
    for (let i = 0; i < hPos.count; i++) {
      const hy = hPos.getY(i);
      const t = clamp((hy + 0.14) / 0.68, 0, 1);
      const flare = THREE.MathUtils.lerp(0.74, 1.54, Math.pow(t, 1.35));
      hPos.setX(i, hPos.getX(i) * flare);
      hPos.setZ(i, hPos.getZ(i) * flare);
    }
    handleGeo.computeVertexNormals();

    const woodMat = new THREE.MeshStandardMaterial({
      color: '#9a6d45',
      map: this._woodTex,
      roughness: 0.85,
    });
    group.add(new THREE.Mesh(handleGeo, woodMat));

    const ropeMat = new THREE.MeshStandardMaterial({ color: '#d4b888', roughness: 0.90 });
    for (let r = 0; r < 6; r++) {
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.048 + r * 0.002, 0.0105, 8, 16), ropeMat);
      coil.rotation.x = Math.PI / 2 + (r % 2 === 0 ? 0.05 : -0.05);
      coil.position.y = 0.36 + r * 0.016;
      group.add(coil);
    }

    const ironBand = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.010, 8, 16), ironMat);
    ironBand.rotation.x = Math.PI / 2;
    ironBand.position.y = 0.47;
    group.add(ironBand);

    const resinHead = new THREE.Mesh(
      new THREE.SphereGeometry(0.064, 12, 10),
      new THREE.MeshStandardMaterial({
        color: '#341e14',
        emissive: new THREE.Color('#ff6a18'),
        emissiveIntensity: 1.35,
        roughness: 0.82,
      })
    );
    resinHead.scale.set(1.0, 1.28, 1.0);
    resinHead.position.y = 0.54;
    group.add(resinHead);

    this.torchFlameUniforms = {
      uTime: { value: 0 },
    };
    const flameMat = new THREE.ShaderMaterial({
      uniforms: this.torchFlameUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying float vH;
        varying vec3 vN;
        varying vec3 vV;
        uniform float uTime;
        void main() {
          vUv = uv;
          vec3 p = position;
          float h = clamp(p.y / 0.48, 0.0, 1.0);
          vH = h;
          float flickerX = sin(uTime * 11.8 + p.y * 13.0 + p.z * 9.0) * 0.048 * h * h;
          float flickerZ = cos(uTime * 10.2 + p.y * 11.5 + p.x * 9.0) * 0.042 * h * h;
          float taper = mix(1.0, 0.14, pow(h, 1.25));
          p.x = p.x * taper + flickerX;
          p.z = p.z * taper + flickerZ;
          vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying float vH;
        varying vec3 vN;
        varying vec3 vV;
        uniform float uTime;
        void main() {
          float facing = pow(abs(dot(normalize(vN), normalize(vV))), 0.7);
          float n1 = sin(vUv.x * 18.849 + uTime * 12.5 + vH * 10.0) * 0.5 + 0.5;
          float n2 = cos(vH * 15.0 - uTime * 14.5) * 0.5 + 0.5;
          float shape = smoothstep(0.18, 0.78, (1.0 - vH * 0.86) * (0.65 + n1 * 0.28 + n2 * 0.22));
          float alpha = shape * facing * smoothstep(0.0, 0.14, vH) * smoothstep(1.0, 0.50, vH);

          vec3 core = vec3(1.45, 1.12, 0.58);
          vec3 mid = vec3(1.18, 0.52, 0.10);
          vec3 tip = vec3(0.85, 0.18, 0.03);
          vec3 col = mix(core, mid, smoothstep(0.08, 0.48, vH));
          col = mix(col, tip, smoothstep(0.45, 0.92, vH));
          gl_FragColor = vec4(col * alpha, alpha * 0.95);
        }
      `,
    });

    const flameProfile = [
      new THREE.Vector2(0.01, 0.0),
      new THREE.Vector2(0.095, 0.06),
      new THREE.Vector2(0.108, 0.15),
      new THREE.Vector2(0.072, 0.29),
      new THREE.Vector2(0.028, 0.40),
      new THREE.Vector2(0.005, 0.48),
    ];
    const flameGeo = new THREE.LatheGeometry(flameProfile, 16);

    const flameMain = new THREE.Mesh(flameGeo, flameMat);
    flameMain.position.y = 0.54;
    group.add(flameMain);

    const flameSub = new THREE.Mesh(flameGeo, flameMat);
    flameSub.scale.set(0.78, 0.86, 0.78);
    flameSub.position.set(0.022, 0.54, -0.016);
    flameSub.rotation.y = 2.2;
    group.add(flameSub);

    // Aura dourada quente em volta da chama da tocha
    this.torchHaloSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this._torchGlowTex,
        color: '#ffb454',
        transparent: true,
        opacity: 0.62,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.torchHaloSprite.scale.set(0.85, 0.85, 1);
    this.torchHaloSprite.position.set(0, 0.72, 0);
    group.add(this.torchHaloSprite);

    // ILUMINAÇÃO FORTE E AMPLA DA TOCHA (candelas físicas calibradas para Three.js r178!):
    // Revela paredes, estalactites, poças e o caminho bem longe à frente!
    this.torchLight = new THREE.PointLight('#ff9e44', 44.0, 35.0, 1.28);
    this.torchLight.position.set(0, 0.82, 0.12);
    group.add(this.torchLight);

    this.torchFillLight = new THREE.PointLight('#ffc57a', 9.5, 11.5, 1.05);
    this.torchFillLight.position.set(0, 0.65, 0.22);
    group.add(this.torchFillLight);

    return group;
  }

  /**
   * Grande Salão dos Cristais:
   * - ~42 aglomerados espalhados organicamente pelo chão, pedras e recantos + ~30 aglomerados pendurados no TETO!
   * - Tamanhos menores e variados (micro, pequeno, médio e destaque) e quantidades diferentes (1 a 11 cristais por drusa)
   * - Múltiplas cores naturais (70% em tons ricos de azul + 30% ametista, rosa, esmeralda, citrino, pérola)
   * - Material individual por aglomerado para mudar de cor suavemente conforme a nota cantada no microfone!
   */
  _buildCrystalCavernSanctuary() {
    const matrixRockMat = new THREE.MeshStandardMaterial({
      color: '#344659',
      roughness: 0.78,
      metalness: 0.08,
      flatShading: true,
    });

    // Geometrias menores, delicadas e variadas de prismas hexagonais
    const prismTemplates = [
      createHexCrystalGeometry(0.17, 1.18, 0.40, 0.025, -0.015), // destaque elegante (~1.58m)
      createHexCrystalGeometry(0.135, 0.84, 0.30, -0.02, 0.02),  // médio (~1.14m)
      createHexCrystalGeometry(0.10, 0.56, 0.21, 0.015, 0.015),  // pequeno (~0.77m)
      createHexCrystalGeometry(0.068, 0.32, 0.13, -0.01, 0.01),  // broto delicado (~0.45m)
    ];

    let seed = 409;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const spawnCluster = ({ x, y, z, isCeiling, sizeTier, prismCount, paletteSpec }) => {
      const baseColor = new THREE.Color(paletteSpec.color);
      const baseEmissive = new THREE.Color(paletteSpec.emissive);

      const mat = new THREE.MeshPhysicalMaterial({
        color: baseColor.clone(),
        emissive: baseEmissive.clone(),
        emissiveIntensity: 0.82,
        roughness: 0.08,
        metalness: 0.1,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        reflectivity: 1.0,
        flatShading: true,
      });
      mat.customProgramCacheKey = () => 'cave-polished-crystal-v2';

      const clusterGroup = new THREE.Group();
      clusterGroup.position.set(x, y, z);
      if (isCeiling) {
        // Pendurado de cabeça para baixo na abóbada com leve inclinação natural!
        clusterGroup.rotation.x = Math.PI + (rand() - 0.5) * 0.36;
        clusterGroup.rotation.z = (rand() - 0.5) * 0.36;
      } else {
        clusterGroup.rotation.y = rand() * Math.PI * 2;
      }
      this.root.add(clusterGroup);

      const tierScale =
        sizeTier === 0 ? 0.52 + rand() * 0.22 : sizeTier === 1 ? 0.78 + rand() * 0.25 : 1.02 + rand() * 0.26;

      // Pedra-mãe discreta na base da drusa
      const baseR = (0.22 + prismCount * 0.042) * tierScale;
      const geodeBase = new THREE.Mesh(new THREE.DodecahedronGeometry(baseR, 1), matrixRockMat);
      geodeBase.scale.set(1.2, 0.46, 1.15);
      geodeBase.position.y = 0.04;
      clusterGroup.add(geodeBase);

      const prisms = [];
      for (let p = 0; p < prismCount; p++) {
        const tIdx =
          p === 0 && sizeTier >= 2
            ? 0
            : p < Math.ceil(prismCount * 0.4)
              ? 1
              : p < Math.ceil(prismCount * 0.78)
                ? 2
                : 3;

        const mesh = new THREE.Mesh(prismTemplates[tIdx], mat);
        const ringA = (p / Math.max(1, prismCount)) * Math.PI * 2 + rand() * 0.55;
        const spread = p === 0 ? 0.02 : (0.08 + rand() * 0.22) * tierScale;
        const tilt = p === 0 ? rand() * 0.10 : 0.18 + rand() * 0.46;
        const hVar = tierScale * (0.72 + rand() * 0.46);
        const wVar = tierScale * (0.80 + rand() * 0.32);

        mesh.position.set(Math.cos(ringA) * spread, 0.04, Math.sin(ringA) * spread);
        mesh.scale.set(wVar, hVar, wVar);
        mesh.rotation.order = 'YXZ';
        mesh.rotation.y = ringA;
        mesh.rotation.x = tilt;
        mesh.receiveShadow = true;

        clusterGroup.add(mesh);
        prisms.push(mesh);
      }

      const descriptor = {
        id: `crystal_${this.crystalClusters.length}`,
        group: clusterGroup,
        x,
        y,
        z,
        isCeiling,
        sizeTier,
        prismCount,
        isBlue: paletteSpec.isBlue,
        paletteName: paletteSpec.name,
        baseColor,
        baseEmissive,
        material: mat,
        colliderRadius: !isCeiling && sizeTier >= 1 ? Math.max(0.36, baseR * 0.95) : 0,
        prisms,
        voiceBlend: 0,
      };

      this.crystalClusters.push(descriptor);
      if (isCeiling) this.ceilingCrystalClusters.push(descriptor);
      else this.floorCrystalClusters.push(descriptor);
    };

    // 1. Espalha ~44 aglomerados aleatórios orgânicos pelo CHÃO e BORDAS do Grande Salão
    let attempts = 0;
    while (this.floorCrystalClusters.length < 44 && attempts < 500) {
      attempts++;
      const angle = rand() * Math.PI * 2;
      // Distribui tanto no interior quanto perto das paredes, evitando o gargalo de entrada e o centro exato da piscina
      const rFrac = 0.18 + Math.pow(rand(), 0.72) * 0.78;
      const cx = CRYSTAL_HALL_CENTER[0] + Math.cos(angle) * CRYSTAL_HALL_RX * rFrac;
      const cz = CRYSTAL_HALL_CENTER[1] + Math.sin(angle) * CRYSTAL_HALL_RZ * rFrac;

      if (evaluateCrystalChamberSDF(cx, cz) > -0.8) continue;
      // Deixa livre a boca de entrada nordeste e o centro da piscina da claraboia
      if (Math.hypot(cx - -6.5, cz - -6.5) < 3.6) continue;
      if (Math.hypot(cx - this.puddles[0].x, cz - this.puddles[0].z) < this.puddles[0].radius - 0.3) continue;

      // Evita sobreposição com colunas ou outros cristais, mantendo passagens livres para caminhar!
      let tooClose = false;
      for (let i = 0; i < this.sanctuaryPillars.length; i++) {
        if (Math.hypot(cx - this.sanctuaryPillars[i].x, cz - this.sanctuaryPillars[i].z) < 2.2) {
          tooClose = true;
          break;
        }
      }
      for (let i = 0; i < this.floorCrystalClusters.length && !tooClose; i++) {
        const other = this.floorCrystalClusters[i];
        if (Math.hypot(cx - other.x, cz - other.z) < 2.35) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const fy = this._computeRawFloorHeight(cx, cz);
      const sizeRoll = rand();
      const sizeTier = sizeRoll < 0.38 ? 0 : sizeRoll < 0.80 ? 1 : 2;
      const prismCount =
        sizeTier === 0
          ? 2 + Math.floor(rand() * 3) // 2..4 cristais pequenos
          : sizeTier === 1
            ? 4 + Math.floor(rand() * 4) // 4..7 cristais médios
            : 6 + Math.floor(rand() * 5); // 6..10 cristais maiores

      const paletteSpec = pickWeightedPalette(rand());
      spawnCluster({ x: cx, y: fy, z: cz, isCeiling: false, sizeTier, prismCount, paletteSpec });
    }

    // 2. Espalha ~30 aglomerados de cristais cintilantes pelo TETO ABOBADADO (fora do buraco da claraboia!)
    let ceilAttempts = 0;
    while (this.ceilingCrystalClusters.length < 30 && ceilAttempts < 400) {
      ceilAttempts++;
      const angle = rand() * Math.PI * 2;
      const rFrac = 0.15 + rand() * 0.76;
      const cx = CRYSTAL_HALL_CENTER[0] + Math.cos(angle) * CRYSTAL_HALL_RX * rFrac;
      const cz = CRYSTAL_HALL_CENTER[1] + Math.sin(angle) * CRYSTAL_HALL_RZ * rFrac;

      if (evaluateCrystalChamberSDF(cx, cz) > -1.4) continue;
      // Não coloca no meio do buraco aberto da claraboia (mas permite ao redor da borda!)
      if (Math.hypot(cx - SKYLIGHT_CENTER[0], cz - SKYLIGHT_CENTER[1]) < SKYLIGHT_RADIUS + 0.6) continue;

      let tooClose = false;
      for (let i = 0; i < this.ceilingCrystalClusters.length; i++) {
        if (Math.hypot(cx - this.ceilingCrystalClusters[i].x, cz - this.ceilingCrystalClusters[i].z) < 2.6) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const ceilY = this.getCeilingHeight(cx, cz);
      const sizeTier = rand() < 0.5 ? 0 : 1;
      const prismCount = 2 + Math.floor(rand() * 6); // 2..7 cristais pendentes
      const paletteSpec = pickWeightedPalette(rand());

      spawnCluster({
        x: cx,
        y: ceilY + 0.05,
        z: cz,
        isCeiling: true,
        sizeTier,
        prismCount,
        paletteSpec,
      });
    }

    // Referência principal de compatibilidade
    this.crystalMaterial = this.crystalClusters[0]?.material || null;

    // 4 PointLights atmosféricas no Grande Salão (acompanham também a ressonância da voz!)
    const lightSpecs = [
      { x: CRYSTAL_HALL_CENTER[0] - 8.5, y: 3.8, z: CRYSTAL_HALL_CENTER[1] - 5.5, color: '#38d6ff', baseInt: 14.0 },
      { x: CRYSTAL_HALL_CENTER[0] + 8.5, y: 3.6, z: CRYSTAL_HALL_CENTER[1] - 4.2, color: '#529dff', baseInt: 13.5 },
      { x: CRYSTAL_HALL_CENTER[0] - 6.5, y: 3.6, z: CRYSTAL_HALL_CENTER[1] + 6.8, color: '#45e6ff', baseInt: 13.5 },
      { x: CRYSTAL_HALL_CENTER[0] + 6.2, y: 11.5, z: CRYSTAL_HALL_CENTER[1] + 4.5, color: '#6cb8ff', baseInt: 15.0 },
    ];

    lightSpecs.forEach((ls, idx) => {
      const baseColor = new THREE.Color(ls.color);
      const pl = new THREE.PointLight(ls.color, ls.baseInt, 28.0, 1.45);
      pl.position.set(ls.x, ls.y, ls.z);
      this.root.add(pl);
      this.crystalHallLights.push({
        light: pl,
        baseColor,
        baseIntensity: ls.baseInt,
        phase: idx * 1.5,
      });
    });

    // Partículas mágicas flutuando no feixe da claraboia e entre os cristais do teto
    const moteCount = 96;
    const mPos = new Float32Array(moteCount * 3);
    this.crystalMoteSeeds = new Float32Array(moteCount);
    for (let i = 0; i < moteCount; i++) {
      const a = rand() * Math.PI * 2;
      const r = rand() * 14.5;
      mPos[i * 3] = CRYSTAL_HALL_CENTER[0] + Math.cos(a) * r;
      mPos[i * 3 + 1] = 0.8 + rand() * 16.2;
      mPos[i * 3 + 2] = CRYSTAL_HALL_CENTER[1] + Math.sin(a) * r * 0.84;
      this.crystalMoteSeeds[i] = rand() * Math.PI * 2;
    }
    const mGeo = new THREE.BufferGeometry();
    mGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
    this._moteColorUniform = { value: new THREE.Color('#6eeeff') };
    const mMat = new THREE.ShaderMaterial({
      uniforms: { uColor: this._moteColorUniform },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPos;
          gl_PointSize = clamp(62.0 / max(1.5, -mvPos.z), 2.5, 14.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          if (d > 0.5) discard;
          float glow = exp(-d * d * 20.0) * 0.82;
          gl_FragColor = vec4(uColor, glow);
        }
      `,
    });
    this.crystalMotes = new THREE.Points(mGeo, mMat);
    this.root.add(this.crystalMotes);
  }

  _buildEmbeddedStoneExitPortal() {
    const fx = FINAL_PORTAL_POS[0];
    const fz = FINAL_PORTAL_POS[1];
    const fy = this._computeRawFloorHeight(fx, fz);

    this.finalPortal = new Portal({
      id: 'portal-cave-to-forest',
      variant: 'stone-wall',
      targetMapId: 'dense-forest',
      targetSpawnId: 'from-cave',
      label: 'Portal para a Floresta Densa',
      hasDoor: false,
      position: [fx, fy, fz],
      rotationY: Math.PI,
      colorPrimary: '#24b87a',
      colorSecondary: '#dff57a',
      colorRim: '#fff8cf',
      stoneColor: '#5c5956',
    });
    this.root.add(this.finalPortal.group);
    this.portals.push(this.finalPortal);
  }

  registerPhysics(physicsWorld) {
    super.registerPhysics(physicsWorld);

    physicsWorld.setCaveBoundsFn((x, z) => this.evaluateCaveNormal(x, z));
    physicsWorld.setCeilingHeightFn((x, z) => this.getCeilingHeight(x, z));

    if (this._sconceCollider) {
      const sc = this._sconceCollider;
      physicsWorld.addCylinder(sc.x, sc.z, sc.r, sc.minY, sc.maxY, 'torch_pedestal');
    }

    this.sanctuaryPillars.forEach((p, idx) => {
      physicsWorld.addCylinder(p.x, p.z, p.r, p.minY, p.maxY, `cave_column_${idx}`);
    });

    this.floorCrystalClusters.forEach((cc) => {
      if (cc.colliderRadius > 0) {
        physicsWorld.addCylinder(cc.x, cc.z, cc.colliderRadius, cc.y - 0.2, cc.y + 2.2, cc.id);
      }
    });
  }

  configureEnvironment(scene, renderer, bloomPass) {
    scene.background = new THREE.Color('#040508');
    scene.fog = new THREE.FogExp2('#060810', 0.019);
    if (renderer) {
      renderer.toneMappingExposure = 1.08;
    }
    if (bloomPass) {
      bloomPass.strength = 0.40;
      bloomPass.radius = 0.64;
      bloomPass.threshold = 0.78;
    }
  }

  getSpawnPoint(spawnId = 'default') {
    if (spawnId === 'from-forest' && this.finalPortal) {
      const sp = this.finalPortal.getExitSpawn(3.1);
      sp.position.y = this.getGroundHeight(sp.position.x, sp.position.z);
      return sp;
    }
    if (this.entrancePortal) {
      const sp = this.entrancePortal.getExitSpawn(3.0);
      sp.position.y = this.getGroundHeight(sp.position.x, sp.position.z);
      return sp;
    }
    return {
      position: new THREE.Vector3(ENTRANCE_PORTAL_POS[0], 0, ENTRANCE_PORTAL_POS[1] - 3.2),
      facingYaw: Math.PI,
    };
  }

  /**
   * Recebe a nota musical detectada pelo microfone (Dó, Dó#, Ré, Ré#, Mi, Fá, Fá#, Sol, Sol#, Lá, Lá#, Si)
   * e faz os cristais mais próximos do personagem brilharem na cor exata daquela nota!
   */
  setVoiceNote(noteInfo) {
    if (noteInfo && typeof noteInfo.index === 'number') {
      const spec = CHROMATIC_NOTES[noteInfo.index] || noteInfo;
      this.activeVoiceNote = spec;
      this._voiceHoldTimer = 1.65;
      this._voiceTargetColor.set(spec.color);
      this._voiceTargetEmissive.set(spec.emissive);
    } else if (!noteInfo) {
      // Deixa decair suavemente pelo _voiceHoldTimer
    }
  }

  /**
   * Atualiza imediatamente ou por interpolação a cor dos cristais próximos a uma posição de referência.
   */
  applyVoiceNoteToNearbyCrystals(noteOrIndex, originPos = this._playerPosRef, instant = false, dt = 0.016) {
    const spec =
      typeof noteOrIndex === 'number'
        ? CHROMATIC_NOTES[((noteOrIndex % 12) + 12) % 12]
        : noteOrIndex;

    if (spec) {
      this.activeVoiceNote = spec;
      this._voiceHoldTimer = 1.65;
      this._voiceTargetColor.set(spec.color);
      this._voiceTargetEmissive.set(spec.emissive);
    }

    const hasActiveVoice = this._voiceHoldTimer > 0 && this.activeVoiceNote !== null;
    const rate = instant ? 1.0 : Math.min(1, dt * (hasActiveVoice ? 6.5 : 1.8));

    for (let i = 0; i < this.crystalClusters.length; i++) {
      const cc = this.crystalClusters[i];
      // Distância horizontal XZ para que tanto os cristais do chão quanto os do TETO logo acima do jogador ressoem juntos!
      const distXZ = Math.hypot(cc.x - originPos.x, cc.z - originPos.z);
      const proximityWeight = hasActiveVoice ? smoothstep(VOICE_CRYSTAL_RADIUS, 3.2, distXZ) : 0;

      if (instant) {
        cc.voiceBlend = proximityWeight;
      } else {
        cc.voiceBlend += (proximityWeight - cc.voiceBlend) * rate;
      }

      if (cc.voiceBlend > 0.004) {
        this._tmpColor.copy(cc.baseColor).lerp(this._voiceTargetColor, cc.voiceBlend);
        this._tmpEmissive.copy(cc.baseEmissive).lerp(this._voiceTargetEmissive, cc.voiceBlend);
        cc.material.color.copy(this._tmpColor);
        cc.material.emissive.copy(this._tmpEmissive);
        cc.material.emissiveIntensity = 0.82 + cc.voiceBlend * 0.72;
      } else if (cc.material.emissiveIntensity !== 0.82) {
        cc.material.color.copy(cc.baseColor);
        cc.material.emissive.copy(cc.baseEmissive);
        cc.material.emissiveIntensity = 0.82;
      }
    }
  }

  _spawnVoiceResonanceRing(pos, colorHex) {
    if (this.voiceWaves.length >= 6) return;
    const ringGeo = new THREE.RingGeometry(0.28, 0.42, 36);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(ringGeo, ringMat);
    mesh.position.set(pos.x, pos.y + 0.05, pos.z);
    this.root.add(mesh);
    this.voiceWaves.push({ mesh, age: 0, duration: 1.35, maxScale: 24.0 });
  }

  _spawnDripRipple(x, y, z) {
    const rippleGeo = new THREE.PlaneGeometry(0.45, 0.45);
    rippleGeo.rotateX(-Math.PI / 2);
    const rippleMat = new THREE.MeshBasicMaterial({
      map: this._rippleTex,
      color: '#bfefff',
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const ring = new THREE.Mesh(rippleGeo, rippleMat);
    ring.position.set(x, y + 0.008, z);
    this.root.add(ring);
    this.dripRipples.push({ mesh: ring, age: 0, duration: 0.95, maxScale: 3.6 });
  }

  update(dt, elapsedTime, playerPhysics) {
    if (playerPhysics?.position) {
      this._playerPosRef.copy(playerPhysics.position);
    }

    for (let i = 0; i < this.portals.length; i++) {
      this.portals[i].update(dt, elapsedTime, this._playerPosRef);
    }

    // 1. Tocha forte e radiante + cintilação viva + faíscas
    if (this.torchFlameUniforms) {
      this.torchFlameUniforms.uTime.value = elapsedTime;
    }
    if (this.torchLight) {
      const flicker =
        0.93 +
        Math.sin(elapsedTime * 13.2) * 0.05 +
        Math.cos(elapsedTime * 21.1) * 0.035 +
        Math.sin(elapsedTime * 5.4) * 0.025;
      this.torchLight.intensity = (this.torchCollected ? 46.0 : 38.0) * flicker;
      if (this.torchFillLight) {
        this.torchFillLight.intensity = (this.torchCollected ? 10.5 : 7.5) * flicker;
      }
      if (this.torchHaloSprite) {
        const s = 0.82 + (flicker - 0.93) * 1.4;
        this.torchHaloSprite.scale.set(s, s, 1);
      }
    }

    if (this.torchGroup) {
      this._torchSparkTimer -= dt;
      if (this._torchSparkTimer <= 0 && this.torchSparks.length < 20) {
        this._torchSparkTimer = 0.12 + Math.random() * 0.12;
        this.torchGroup.updateWorldMatrix(true, false);
        this._torchTipWorld.copy(this._torchTipLocal).applyMatrix4(this.torchGroup.matrixWorld);

        const spark = new THREE.Mesh(
          new THREE.SphereGeometry(0.02, 5, 5),
          new THREE.MeshBasicMaterial({ color: '#ffd378', transparent: true, opacity: 0.95 })
        );
        spark.position.set(
          this._torchTipWorld.x + (Math.random() - 0.5) * 0.09,
          this._torchTipWorld.y,
          this._torchTipWorld.z + (Math.random() - 0.5) * 0.09
        );
        this.root.add(spark);
        this.torchSparks.push({
          mesh: spark,
          vy: 0.75 + Math.random() * 0.6,
          swirl: Math.random() * Math.PI * 2,
          age: 0,
          duration: 0.8 + Math.random() * 0.45,
        });
      }
    }

    for (let i = this.torchSparks.length - 1; i >= 0; i--) {
      const s = this.torchSparks[i];
      s.age += dt;
      if (s.age >= s.duration) {
        this.root.remove(s.mesh);
        s.mesh.geometry.dispose();
        s.mesh.material.dispose();
        this.torchSparks.splice(i, 1);
      } else {
        const t = s.age / s.duration;
        s.mesh.position.y += s.vy * dt;
        s.mesh.position.x += Math.sin(elapsedTime * 5.0 + s.swirl) * dt * 0.18;
        s.mesh.position.z += Math.cos(elapsedTime * 4.6 + s.swirl) * dt * 0.18;
        s.mesh.material.opacity = (1 - t) * 0.95;
        s.mesh.scale.setScalar(1 - t * 0.55);
      }
    }

    // 2. Ressonância Vocal Cromática nos cristais próximos + onda sonora luminosa no chão!
    if (this._voiceHoldTimer > 0) {
      this._voiceHoldTimer = Math.max(0, this._voiceHoldTimer - dt);
      this._voiceWaveCooldown -= dt;
      if (this._voiceWaveCooldown <= 0 && this.activeVoiceNote) {
        this._voiceWaveCooldown = 0.52;
        this._spawnVoiceResonanceRing(this._playerPosRef, this.activeVoiceNote.color);
      }
    }
    this.applyVoiceNoteToNearbyCrystals(null, this._playerPosRef, false, dt);

    for (let i = this.voiceWaves.length - 1; i >= 0; i--) {
      const vw = this.voiceWaves[i];
      vw.age += dt;
      const t = vw.age / vw.duration;
      if (t >= 1) {
        this.root.remove(vw.mesh);
        vw.mesh.geometry.dispose();
        vw.mesh.material.dispose();
        this.voiceWaves.splice(i, 1);
      } else {
        const ease = 1 - Math.pow(1 - t, 2.2);
        vw.mesh.scale.setScalar(1 + ease * vw.maxScale);
        vw.mesh.material.opacity = 0.55 * Math.pow(1 - t, 1.5);
      }
    }

    // 3. Iluminação do Grande Salão dos Cristais + Feixe da Claraboia
    const chDist = evaluateCrystalChamberSDF(this._playerPosRef.x, this._playerPosRef.z);
    const neckDist = polylineSDF(this._playerPosRef.x, this._playerPosRef.z, TUNNEL_NECK_TO_CRYSTALS, 3.85, 2.6);
    const inCrystalZone = Math.min(chDist, neckDist - 2.8);
    const targetHallGlow = smoothstep(7.5, -0.5, inCrystalZone);

    if (this.skylightBeamUniforms) {
      this.skylightBeamUniforms.uTime.value = elapsedTime;
      this.skylightBeamUniforms.uOpacity.value = playerPhysics ? Math.max(0.25, targetHallGlow) : 1.0;
    }
    if (this.skylightSpot) {
      this.skylightSpot.intensity = 32.0 * (playerPhysics ? targetHallGlow : 1.0);
    }

    const voiceActive = this._voiceHoldTimer > 0 && this.activeVoiceNote !== null;
    if (this._moteColorUniform) {
      this._moteColorUniform.value.lerp(
        voiceActive ? this._voiceTargetColor : new THREE.Color('#6eeeff'),
        Math.min(1, dt * 4.0)
      );
    }

    for (let i = 0; i < this.crystalHallLights.length; i++) {
      const cl = this.crystalHallLights[i];
      const shimmer = 0.94 + Math.sin(elapsedTime * 1.8 + cl.phase) * 0.06;
      const desired = cl.baseIntensity * shimmer * (playerPhysics ? targetHallGlow : 1.0);
      cl.light.intensity = damp(cl.light.intensity, desired, 4.5, dt);

      const dLight = Math.hypot(cl.light.position.x - this._playerPosRef.x, cl.light.position.z - this._playerPosRef.z);
      const lightVoiceMix = voiceActive ? smoothstep(18.0, 4.0, dLight) * 0.78 : 0;
      this._tmpColor.copy(cl.baseColor).lerp(this._voiceTargetColor, lightVoiceMix);
      cl.light.color.lerp(this._tmpColor, Math.min(1, dt * 5.0));
    }

    if (this.crystalMotes) {
      const pos = this.crystalMotes.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const seed = this.crystalMoteSeeds[i];
        let y = pos.getY(i) + dt * 0.22;
        if (y > 17.5) y = 0.7;
        const x = pos.getX(i) + Math.sin(elapsedTime * 0.8 + seed) * dt * 0.09;
        pos.setXY(i, x, y);
      }
      pos.needsUpdate = true;
    }

    // 4. Gotas d'água caindo das estalactites nas poças
    for (let i = 0; i < this.dripEmitters.length; i++) {
      const em = this.dripEmitters[i];
      em.timer -= dt;
      if (em.timer <= 0 && this.waterDrops.length < 16) {
        em.timer = em.interval + Math.random() * 1.4;
        const drop = new THREE.Mesh(
          new THREE.SphereGeometry(0.034, 7, 7),
          new THREE.MeshBasicMaterial({
            color: '#c8f2ff',
            transparent: true,
            opacity: 0.9,
          })
        );
        drop.scale.set(0.68, 1.95, 0.68);
        drop.position.set(em.x, em.startY, em.z);
        this.root.add(drop);
        this.waterDrops.push({
          mesh: drop,
          vy: -0.4,
          floorY: em.floorY,
        });
      }
    }

    for (let i = this.waterDrops.length - 1; i >= 0; i--) {
      const d = this.waterDrops[i];
      d.vy -= 9.8 * dt;
      d.mesh.position.y += d.vy * dt;
      if (d.mesh.position.y <= d.floorY) {
        const dx = d.mesh.position.x;
        const dz = d.mesh.position.z;
        this._spawnDripRipple(dx, d.floorY, dz);

        const distToPlayer = Math.hypot(dx - this._playerPosRef.x, dz - this._playerPosRef.z);
        if (distToPlayer < 15.0 && this._latestSoundEngine) {
          this._latestSoundEngine.playCaveDrip(1 - distToPlayer / 15.0);
        }

        this.root.remove(d.mesh);
        d.mesh.geometry.dispose();
        d.mesh.material.dispose();
        this.waterDrops.splice(i, 1);
      }
    }

    for (let i = this.dripRipples.length - 1; i >= 0; i--) {
      const r = this.dripRipples[i];
      r.age += dt;
      const t = r.age / r.duration;
      if (t >= 1) {
        this.root.remove(r.mesh);
        r.mesh.geometry.dispose();
        r.mesh.material.dispose();
        this.dripRipples.splice(i, 1);
      } else {
        const ease = 1 - Math.pow(1 - t, 2);
        r.mesh.scale.setScalar(1 + ease * r.maxScale);
        r.mesh.material.opacity = 0.58 * (1 - t);
      }
    }
  }
}
