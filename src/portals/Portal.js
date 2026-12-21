import * as THREE from 'three';
import { damp } from '../core/MathUtils.js';

let cachedPortalWoodTex = null;

function getPortalWoodTexture() {
  if (cachedPortalWoodTex) return cachedPortalWoodTex;
  if (typeof document === 'undefined') return null;

  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#c8a682';
  ctx.fillRect(0, 0, w, h);

  // Veios longitudinais suaves de madeira natural
  for (let i = 0; i < 150; i++) {
    const x = (i / 150) * w;
    const alpha = 0.04 + (i % 5) * 0.014;
    ctx.strokeStyle = i % 2 === 0 ? `rgba(72, 44, 24, ${alpha})` : `rgba(238, 214, 184, ${alpha * 0.75})`;
    ctx.lineWidth = 1 + (i % 3);
    ctx.beginPath();
    for (let y = 0; y <= h; y += 24) {
      const wave = Math.sin(y * 0.022 + i * 0.45) * 3.2;
      if (y === 0) ctx.moveTo(x + wave, y);
      else ctx.lineTo(x + wave, y);
    }
    ctx.stroke();
  }

  // Divisões sutis de tábuas
  ctx.strokeStyle = 'rgba(58, 34, 18, 0.16)';
  ctx.lineWidth = 2;
  [64, 128, 192].forEach((px) => {
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, h);
    ctx.stroke();
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedPortalWoodTex = tex;
  return tex;
}

/**
 * Cria uma peça de madeira/pedra retangular com cantos arredondados e chanfro suave
 * via ExtrudeGeometry (100% orgânico, zero BoxGeometry!).
 */
function createBeveledTimberGeometry(width, height, depth, radius = 0.018, bevel = 0.012) {
  const hw = Math.max(0.02, width * 0.5 - bevel);
  const hh = Math.max(0.02, height * 0.5 - bevel);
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

  const innerDepth = Math.max(0.008, depth - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 8,
  });
  geo.translate(0, 0, -innerDepth * 0.5);

  // Normaliza UVs para alinhamento limpo dos veios da madeira
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  if (uv) {
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      uv.setXY(i, (x + z) * 0.85 + 0.5, y * 0.65 + 0.5);
    }
    uv.needsUpdate = true;
  }
  return geo;
}

/**
 * Cria uma folha de porta chanfrada com recorte circular real de vigia (porthole)
 * via ExtrudeGeometry + Shape.holes (zero BoxGeometry!).
 */
function createCinemaDoorLeafGeometry(width, height, depth, holeOffsetX, holeOffsetY, holeRadius) {
  const bevel = 0.009;
  const radius = 0.012;
  const hw = Math.max(0.04, width * 0.5 - bevel);
  const hh = Math.max(0.04, height * 0.5 - bevel);
  const r = Math.min(radius, hw * 0.4, hh * 0.4);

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

  if (holeRadius > 0.02) {
    const hole = new THREE.Path();
    hole.absarc(holeOffsetX, holeOffsetY, holeRadius, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }

  const innerDepth = Math.max(0.01, depth - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 24,
  });
  geo.translate(0, 0, -innerDepth * 0.5);
  return geo;
}

/**
 * Portal do mundo Portais de Luz (zero BoxGeometry!).
 * Suporta duas arquiteturas:
 * - 'arch' (padrão): Arco esculpido etéreo (Sala Branca / Caverna)
 * - 'wood-house': Portal simples e acolhedor de madeira estilo porta de casa real
 *   (batentes, alizar, verga de madeira, soleira baixa e porta de madeira almofadada com maçaneta)
 */
export class Portal {
  constructor(config) {
    this.id = config.id;
    this.targetMapId = config.targetMapId;
    this.targetSpawnId = config.targetSpawnId || 'default';
    this.label = config.label || 'Portal';
    this.variant = config.variant || 'arch';
    this.isWoodHouse = this.variant === 'wood-house';
    this.isStoneWall = this.variant === 'stone-wall';
    this.isCinemaDoubleDoor = this.variant === 'cinema-double-door';

    this.hasDoor = Boolean(config.hasDoor);
    this.staticOpenDoor = Boolean(config.staticOpenDoor) && !this.hasDoor;
    this.isOpen = !this.hasDoor;

    // Estado da porta articulada (quando hasDoor = true)
    this.doorTargetOpen = this.isOpen;
    this.doorAngle = this.isOpen ? -1.86 : 0;
    this.leftDoorAngle = this.isOpen ? 1.62 : 0;
    this.rightDoorAngle = this.isOpen ? -1.62 : 0;
    this.doorOpenProgress = this.isOpen ? 1 : 0;
    this.doorPivot = null;
    this.leftDoorPivot = null;
    this.rightDoorPivot = null;
    this.portholeMaterials = [];
    this.doorCollider = null;
    this.doorLabel = config.doorLabel || (this.isCinemaDoubleDoor ? 'Abrir portas do cinema' : 'Abrir porta do portal');

    // Dimensões da abertura por variante arquitetônica
    if (this.isWoodHouse) {
      this.openHalfWidth = config.openHalfWidth || 0.94;
      this.sideHeight = config.sideHeight || 2.46;
      this.archRadius = 0;
      this.totalOpenHeight = this.sideHeight;
      this.step1RadiusX = 1.52;
      this.step1RadiusZ = 0.88;
      this.step1Height = 0.06;
      this.step2RadiusX = 1.22;
      this.step2RadiusZ = 0.54;
      this.step2Height = 0.12;
    } else if (this.isCinemaDoubleDoor) {
      this.openHalfWidth = config.openHalfWidth || 1.16;
      this.sideHeight = config.sideHeight || 2.68;
      this.archRadius = 0;
      this.totalOpenHeight = this.sideHeight;
      this.step1RadiusX = 1.66;
      this.step1RadiusZ = 0.72;
      this.step1Height = 0.035;
      this.step2RadiusX = 1.38;
      this.step2RadiusZ = 0.42;
      this.step2Height = 0.07;
    } else if (this.isStoneWall) {
      this.openHalfWidth = config.openHalfWidth || 1.22;
      this.sideHeight = config.sideHeight || 2.25;
      this.archRadius = this.openHalfWidth;
      this.totalOpenHeight = this.sideHeight + this.archRadius;
      this.step1RadiusX = 2.35;
      this.step1RadiusZ = 1.25;
      this.step1Height = 0.08;
      this.step2RadiusX = 1.82;
      this.step2RadiusZ = 0.82;
      this.step2Height = 0.16;
    } else {
      this.openHalfWidth = config.openHalfWidth || 1.12;
      this.sideHeight = config.sideHeight || 2.15;
      this.archRadius = this.openHalfWidth;
      this.totalOpenHeight = this.sideHeight + this.archRadius;
      this.step1RadiusX = 2.65;
      this.step1RadiusZ = 1.65;
      this.step1Height = 0.14;
      this.step2RadiusX = 2.08;
      this.step2RadiusZ = 1.18;
      this.step2Height = 0.28;
    }

    // Paleta
    this.colorPrimary = new THREE.Color(config.colorPrimary || '#47c8cf');
    this.colorSecondary = new THREE.Color(config.colorSecondary || '#ffd98e');
    this.colorRim = new THREE.Color(config.colorRim || '#ffffff');
    this.stoneColor = new THREE.Color(config.stoneColor || '#e8e0d4');
    this.accentColor = new THREE.Color(config.accentColor || '#c8a566');
    this.doorWoodColor = new THREE.Color(config.doorWoodColor || '#7d5335');
    this.frameWoodColor = new THREE.Color(config.frameWoodColor || '#6b452a');

    this.group = new THREE.Group();
    this.position = new THREE.Vector3(...(config.position || [0, 0, -12]));
    this.rotationY = config.rotationY || 0;

    this.group.position.copy(this.position);
    this.group.rotation.y = this.rotationY;

    this.veilUniforms = {
      uTime: { value: 0 },
      uProximity: { value: 0 },
      uOpenFactor: { value: this.isOpen ? 1.0 : this.isCinemaDoubleDoor ? 0.34 : 0.22 },
      uColorA: { value: this.colorPrimary },
      uColorB: { value: this.colorSecondary },
      uColorRim: { value: this.colorRim },
    };

    this._moteUniforms = {
      uTime: { value: 0 },
      uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1 },
      uColor: { value: this.colorSecondary.clone() },
      uOpacity: { value: this.isWoodHouse || this.isCinemaDoubleDoor ? 0.58 : 0.78 },
    };

    this.proximity = 0;
    this._invMatrix = new THREE.Matrix4();
    this._localPrev = new THREE.Vector3();
    this._localCurr = new THREE.Vector3();

    if (this.isWoodHouse) {
      this._buildWoodenHouseDoorway();
      this._buildPortalVeil();
      if (this.hasDoor || this.staticOpenDoor) {
        this._buildWoodenHouseDoor();
      }
    } else if (this.isCinemaDoubleDoor) {
      this._buildCinemaDoubleDoorway();
      this._buildPortalVeil();
      if (this.hasDoor || this.staticOpenDoor) {
        this._buildCinemaDoubleDoors();
      }
    } else if (this.isStoneWall) {
      this._buildStoneWallEmbeddedDoorway();
      this._buildPortalVeil();
    } else {
      this._buildSculptedDoorway();
      this._buildPortalVeil();
      if (this.hasDoor) {
        this._buildSculptedArchedDoor();
      }
    }

    this._buildFloatingMotes();
    this._buildPortalLight();

    this.group.updateMatrixWorld(true);
    this._invMatrix.copy(this.group.matrixWorld).invert();
  }

  /**
   * Portal simples e natural de madeira estilo porta de casa:
   * soleira baixa de tábuas chanfradas, batentes laterais, alizares (molduras retas)
   * e verga/pestana superior limpa em madeira com veios naturais.
   */
  _buildWoodenHouseDoorway() {
    const woodTex = getPortalWoodTexture();

    const frameMat = new THREE.MeshStandardMaterial({
      color: this.frameWoodColor,
      map: woodTex,
      roughness: 0.84,
      metalness: 0.03,
    });

    const casingMat = new THREE.MeshStandardMaterial({
      color: this.frameWoodColor.clone().multiplyScalar(1.12),
      map: woodTex,
      roughness: 0.80,
      metalness: 0.03,
    });

    const sillStoneMat = new THREE.MeshStandardMaterial({
      color: '#a89f92',
      roughness: 0.90,
      metalness: 0.03,
    });

    this._hardwareMat = new THREE.MeshStandardMaterial({
      color: '#b89258',
      roughness: 0.38,
      metalness: 0.68,
    });

    // 1. Base baixa discreta sob a porta (pedra rústica rasa + degrau/soleira de madeira)
    const basePadGeo = createBeveledTimberGeometry(
      this.step1RadiusX * 1.85,
      this.step1RadiusZ * 1.65,
      this.step1Height + 0.04,
      0.16,
      0.018
    );
    basePadGeo.rotateX(-Math.PI / 2);
    const basePad = new THREE.Mesh(basePadGeo, sillStoneMat);
    basePad.position.y = this.step1Height * 0.5 - 0.01;
    basePad.castShadow = true;
    basePad.receiveShadow = true;
    this.group.add(basePad);

    const woodStepGeo = createBeveledTimberGeometry(
      this.openHalfWidth * 2 + 0.56,
      0.86,
      0.075,
      0.06,
      0.014
    );
    woodStepGeo.rotateX(-Math.PI / 2);
    const woodStep = new THREE.Mesh(woodStepGeo, frameMat);
    woodStep.position.y = this.step2Height - 0.032;
    woodStep.castShadow = true;
    woodStep.receiveShadow = true;
    this.group.add(woodStep);

    // Soleira elevada interna onde a folha da porta encosta
    const thresholdGeo = createBeveledTimberGeometry(this.openHalfWidth * 2 + 0.30, 0.28, 0.036, 0.02, 0.008);
    thresholdGeo.rotateX(-Math.PI / 2);
    const threshold = new THREE.Mesh(thresholdGeo, casingMat);
    threshold.position.y = this.step2Height + 0.008;
    threshold.receiveShadow = true;
    this.group.add(threshold);

    // 2. Batentes verticais de madeira (jambs) + alizares (guarnições frente e verso)
    const jambW = 0.15;
    const jambDepth = 0.24;
    const jambH = this.sideHeight + 0.06;
    const jambX = this.openHalfWidth + jambW * 0.5;
    const baseY = this.step2Height;

    const jambGeo = createBeveledTimberGeometry(jambW, jambH, jambDepth, 0.016, 0.01);
    const sideCasingGeo = createBeveledTimberGeometry(0.115, jambH + 0.08, 0.032, 0.01, 0.007);

    [-jambX, jambX].forEach((px) => {
      const jamb = new THREE.Mesh(jambGeo, frameMat);
      jamb.position.set(px, baseY + jambH * 0.5, 0);
      jamb.castShadow = true;
      jamb.receiveShadow = true;
      this.group.add(jamb);

      // Alizar (moldura clássica de porta de casa) nos dois lados
      const casingX = px + Math.sign(px) * 0.025;
      [-1, 1].forEach((zSign) => {
        const casing = new THREE.Mesh(sideCasingGeo, casingMat);
        casing.position.set(casingX, baseY + (jambH + 0.08) * 0.5, zSign * (jambDepth * 0.5 + 0.012));
        casing.castShadow = true;
        casing.receiveShadow = true;
        this.group.add(casing);
      });
    });

    // 3. Verga superior horizontal (lintel) + alizar superior + pestana simples de porta de casa
    const headerW = (this.openHalfWidth + jambW) * 2 + 0.06;
    const headerH = 0.17;
    const headerY = baseY + this.sideHeight + headerH * 0.5;

    const headerGeo = createBeveledTimberGeometry(headerW, headerH, jambDepth + 0.02, 0.016, 0.01);
    const headerMesh = new THREE.Mesh(headerGeo, frameMat);
    headerMesh.position.set(0, headerY, 0);
    headerMesh.castShadow = true;
    headerMesh.receiveShadow = true;
    this.group.add(headerMesh);

    const topCasingW = headerW + 0.14;
    const topCasingGeo = createBeveledTimberGeometry(topCasingW, 0.125, 0.036, 0.012, 0.008);
    [-1, 1].forEach((zSign) => {
      const topCasing = new THREE.Mesh(topCasingGeo, casingMat);
      topCasing.position.set(0, headerY + 0.01, zSign * (jambDepth * 0.5 + 0.016));
      topCasing.castShadow = true;
      this.group.add(topCasing);
    });

    // Pestana superior discreta (acabamento reto de madeira no topo do portal)
    const capGeo = createBeveledTimberGeometry(topCasingW + 0.14, 0.068, jambDepth + 0.14, 0.018, 0.012);
    const capMesh = new THREE.Mesh(capGeo, frameMat);
    capMesh.position.set(0, headerY + headerH * 0.5 + 0.032, 0);
    capMesh.castShadow = true;
    capMesh.receiveShadow = true;
    this.group.add(capMesh);
  }

  /**
   * Porta clássica de madeira de casa (4 almofadas entalhadas + maçaneta redonda tradicional + espelho + dobradiças).
   */
  _buildWoodenHouseDoor() {
    const woodTex = getPortalWoodTexture();
    const w = this.openHalfWidth * 2 - 0.03;
    const doorH = this.sideHeight - 0.02;
    const doorThick = 0.068;

    this.doorPivot = new THREE.Group();
    this.doorPivot.position.set(-this.openHalfWidth + 0.015, this.step2Height + 0.015, 0.045);
    this.group.add(this.doorPivot);

    const doorLeafMat = new THREE.MeshStandardMaterial({
      color: this.doorWoodColor,
      map: woodTex,
      roughness: 0.78,
      metalness: 0.03,
    });

    const panelInsetMat = new THREE.MeshStandardMaterial({
      color: this.doorWoodColor.clone().multiplyScalar(0.84),
      map: woodTex,
      roughness: 0.82,
      metalness: 0.03,
    });

    // Folha principal retangular chanfrada da porta
    const slabGeo = createBeveledTimberGeometry(w, doorH, doorThick, 0.014, 0.01);
    const slab = new THREE.Mesh(slabGeo, doorLeafMat);
    slab.position.set(w * 0.5, doorH * 0.5, 0);
    slab.castShadow = true;
    slab.receiveShadow = true;
    this.doorPivot.add(slab);

    // 4 almofadas clássicas de porta de madeira residencial (2 superiores altas + 2 inferiores)
    const colCenters = [w * 0.285, w * 0.715];
    const panelW = w * 0.31;
    const upperPanelH = doorH * 0.42;
    const lowerPanelH = doorH * 0.28;
    const upperPanelY = doorH * 0.69;
    const lowerPanelY = doorH * 0.24;

    const upperPanelGeo = createBeveledTimberGeometry(panelW, upperPanelH, 0.026, 0.012, 0.009);
    const lowerPanelGeo = createBeveledTimberGeometry(panelW, lowerPanelH, 0.026, 0.012, 0.009);

    [-1, 1].forEach((zSign) => {
      const zOff = zSign * (doorThick * 0.5 + 0.004);
      colCenters.forEach((cx) => {
        const upP = new THREE.Mesh(upperPanelGeo, panelInsetMat);
        upP.position.set(cx, upperPanelY, zOff);
        upP.castShadow = true;
        upP.receiveShadow = true;
        this.doorPivot.add(upP);

        const lowP = new THREE.Mesh(lowerPanelGeo, panelInsetMat);
        lowP.position.set(cx, lowerPanelY, zOff);
        lowP.castShadow = true;
        lowP.receiveShadow = true;
        this.doorPivot.add(lowP);
      });

      // Espelho vertical da fechadura + maçaneta redonda clássica de porta de casa
      const handleX = w - 0.145;
      const handleY = 1.06;

      const plateGeo = createBeveledTimberGeometry(0.056, 0.21, 0.014, 0.018, 0.004);
      const plate = new THREE.Mesh(plateGeo, this._hardwareMat);
      plate.position.set(handleX, handleY - 0.02, zSign * (doorThick * 0.5 + 0.006));
      this.doorPivot.add(plate);

      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.055, 12), this._hardwareMat);
      stem.rotation.x = Math.PI / 2;
      stem.position.set(handleX, handleY + 0.02, zSign * (doorThick * 0.5 + 0.032));
      this.doorPivot.add(stem);

      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.042, 16, 14), this._hardwareMat);
      knob.scale.set(1.0, 1.0, 0.82);
      knob.position.set(handleX, handleY + 0.02, zSign * (doorThick * 0.5 + 0.068));
      knob.castShadow = true;
      this.doorPivot.add(knob);
    });

    // 3 dobradiças discretas na lateral esquerda
    [0.36, 1.22, 2.08].forEach((hy) => {
      const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.14, 10), this._hardwareMat);
      hinge.position.set(0.005, hy, 0);
      this.doorPivot.add(hinge);
    });

    this.doorPivot.rotation.y = this.staticOpenDoor ? -1.72 : this.doorAngle;
  }

  /**
   * Batente preto fosco imponente de pé sozinho na beira do precipício (sem paredes ao redor, zero BoxGeometry!).
   */
  _buildCinemaDoubleDoorway() {
    const matteBlackFrameMat = new THREE.MeshStandardMaterial({
      color: '#16181d',
      roughness: 0.72,
      metalness: 0.22,
    });

    const darkTrimMat = new THREE.MeshStandardMaterial({
      color: '#20232a',
      roughness: 0.58,
      metalness: 0.30,
    });

    const sillSlateMat = new THREE.MeshStandardMaterial({
      color: '#2c3038',
      roughness: 0.82,
      metalness: 0.18,
    });

    const brushedSteelMat = new THREE.MeshStandardMaterial({
      color: '#cfd5dd',
      roughness: 0.28,
      metalness: 0.84,
    });
    this._cinemaSteelMat = brushedSteelMat;
    this._cinemaDoorBlackMat = new THREE.MeshStandardMaterial({
      color: '#14161a',
      roughness: 0.68,
      metalness: 0.16,
    });

    // 1. Soleira discreta de ardósia escura + friso metálico sob a porta (ancorando o batente na rocha do penhasco)
    const basePadGeo = createBeveledTimberGeometry(
      this.step1RadiusX * 1.82,
      this.step1RadiusZ * 1.55,
      this.step1Height + 0.03,
      0.1,
      0.012
    );
    basePadGeo.rotateX(-Math.PI / 2);
    const basePad = new THREE.Mesh(basePadGeo, sillSlateMat);
    basePad.position.y = this.step1Height * 0.5;
    basePad.castShadow = true;
    basePad.receiveShadow = true;
    this.group.add(basePad);

    const metalThresholdGeo = createBeveledTimberGeometry(
      this.openHalfWidth * 2 + 0.36,
      0.32,
      0.036,
      0.02,
      0.007
    );
    metalThresholdGeo.rotateX(-Math.PI / 2);
    const metalThreshold = new THREE.Mesh(metalThresholdGeo, brushedSteelMat);
    metalThreshold.position.y = this.step2Height - 0.01;
    metalThreshold.receiveShadow = true;
    this.group.add(metalThreshold);

    // 2. Batentes verticais pretos foscos (jambs) + guarnições retas minimalistas de cinema (sem paredes ao redor!)
    const jambW = 0.145;
    const jambDepth = 0.22;
    const jambH = this.sideHeight + 0.05;
    const jambX = this.openHalfWidth + jambW * 0.5;
    const baseY = this.step2Height;

    const jambGeo = createBeveledTimberGeometry(jambW, jambH, jambDepth, 0.012, 0.008);
    const casingGeo = createBeveledTimberGeometry(0.11, jambH + 0.09, 0.028, 0.008, 0.006);

    [-jambX, jambX].forEach((px) => {
      const jamb = new THREE.Mesh(jambGeo, matteBlackFrameMat);
      jamb.position.set(px, baseY + jambH * 0.5, 0);
      jamb.castShadow = true;
      jamb.receiveShadow = true;
      this.group.add(jamb);

      [-1, 1].forEach((zSign) => {
        const casing = new THREE.Mesh(casingGeo, darkTrimMat);
        casing.position.set(
          px + Math.sign(px) * 0.016,
          baseY + (jambH + 0.09) * 0.5,
          zSign * (jambDepth * 0.5 + 0.012)
        );
        casing.castShadow = true;
        casing.receiveShadow = true;
        this.group.add(casing);
      });
    });

    // 3. Verga superior preta fosca (header reto fiel à referência image-4.png)
    const headerW = (this.openHalfWidth + jambW) * 2 + 0.04;
    const headerH = 0.155;
    const headerY = baseY + this.sideHeight + headerH * 0.5;

    const headerGeo = createBeveledTimberGeometry(headerW, headerH, jambDepth + 0.015, 0.012, 0.008);
    const headerMesh = new THREE.Mesh(headerGeo, matteBlackFrameMat);
    headerMesh.position.set(0, headerY, 0);
    headerMesh.castShadow = true;
    headerMesh.receiveShadow = true;
    this.group.add(headerMesh);

    const topCasingGeo = createBeveledTimberGeometry(headerW + 0.07, 0.115, 0.03, 0.008, 0.006);
    [-1, 1].forEach((zSign) => {
      const topCasing = new THREE.Mesh(topCasingGeo, darkTrimMat);
      topCasing.position.set(0, headerY + 0.005, zSign * (jambDepth * 0.5 + 0.014));
      topCasing.castShadow = true;
      topCasing.receiveShadow = true;
      this.group.add(topCasing);
    });
  }

  /**
   * Porta dupla preta de cinema fiel à referência image-4.png (zero BoxGeometry!):
   * - Duas folhas simétricas (leftDoorPivot, rightDoorPivot)
   * - Vigias circulares superiores com aro metálico prateado e vidro luminoso quente de projetor
   * - Placas verticais centrais de empurrar em aço escovado
   * - Rodapés metálicos largos na base + 3 dobradiças cilíndricas em cada lateral
   */
  _buildCinemaDoubleDoors() {
    const seamHalfGap = 0.009;
    const outerInset = 0.012;
    const leafW = this.openHalfWidth - outerInset - seamHalfGap;
    const doorH = this.sideHeight - 0.022;
    const doorThick = 0.068;
    const pivotY = this.step2Height + 0.012;
    const pivotZ = 0.036;

    this.leftDoorPivot = new THREE.Group();
    this.leftDoorPivot.position.set(-this.openHalfWidth + outerInset, pivotY, pivotZ);
    this.group.add(this.leftDoorPivot);

    this.rightDoorPivot = new THREE.Group();
    this.rightDoorPivot.position.set(this.openHalfWidth - outerInset, pivotY, pivotZ);
    this.group.add(this.rightDoorPivot);

    // Vigia circular centrada horizontalmente em cada folha, no terço superior
    const portholeR = 0.215;
    const portholeCenterY = doorH * 0.725;
    const holeOffsetY = portholeCenterY - doorH * 0.5;

    const leafGeo = createCinemaDoorLeafGeometry(leafW, doorH, doorThick, 0, holeOffsetY, portholeR);
    const pushPlateGeo = createBeveledTimberGeometry(0.255, 0.56, 0.014, 0.008, 0.004);
    const kickPlateGeo = createBeveledTimberGeometry(leafW - 0.075, 0.295, 0.014, 0.008, 0.004);
    const portholeBezelGeo = new THREE.TorusGeometry(portholeR + 0.022, 0.032, 16, 40);
    portholeBezelGeo.scale(1.0, 1.0, 0.48);
    const portholeGlassGeo = new THREE.CircleGeometry(portholeR + 0.006, 32);
    const centerAstragalGeo = new THREE.CylinderGeometry(0.008, 0.008, doorH - 0.01, 10);
    const hingeBarrelGeo = new THREE.CylinderGeometry(0.019, 0.019, 0.165, 12);
    const hingeRingGeo = new THREE.TorusGeometry(0.021, 0.0045, 8, 16);
    hingeRingGeo.rotateX(Math.PI / 2);

    const buildSingleLeaf = (pivotGroup, sideSign) => {
      // sideSign = -1 para folha esquerda (cresce +X), +1 para folha direita (cresce -X)
      const dirToCenter = -sideSign;
      const leafCenterX = dirToCenter * (leafW * 0.5);

      const slab = new THREE.Mesh(leafGeo, this._cinemaDoorBlackMat);
      slab.position.set(leafCenterX, doorH * 0.5, 0);
      slab.castShadow = true;
      slab.receiveShadow = true;
      pivotGroup.add(slab);

      // Friso metálico fino na borda central de encontro das duas folhas
      const astragal = new THREE.Mesh(centerAstragalGeo, this._cinemaSteelMat);
      astragal.position.set(dirToCenter * (leafW + 0.004), doorH * 0.5, 0);
      pivotGroup.add(astragal);

      // Vidro luminoso quente da vigia deixando vazar luz dourada-âmbar do projetor/cinema mesmo fechada!
      const glassMat = new THREE.MeshStandardMaterial({
        color: '#fff6df',
        emissive: new THREE.Color('#ffbe58'),
        emissiveIntensity: 1.95,
        roughness: 0.14,
        metalness: 0.05,
        transparent: true,
        opacity: 0.93,
        side: THREE.DoubleSide,
      });
      this.portholeMaterials.push(glassMat);

      const glassDisc = new THREE.Mesh(portholeGlassGeo, glassMat);
      glassDisc.position.set(leafCenterX, portholeCenterY, 0);
      pivotGroup.add(glassDisc);

      // Aros circulares prateados da vigia + placas de empurrar + rodapés metálicos (frente e verso)
      const pushPlateX = dirToCenter * (leafW - 0.205);
      const pushPlateY = doorH * 0.455;
      const kickPlateY = 0.175;

      [-1, 1].forEach((zSign) => {
        const faceZ = zSign * (doorThick * 0.5 + 0.004);

        const bezel = new THREE.Mesh(portholeBezelGeo, this._cinemaSteelMat);
        bezel.position.set(leafCenterX, portholeCenterY, faceZ + zSign * 0.004);
        bezel.castShadow = true;
        pivotGroup.add(bezel);

        const pushPlate = new THREE.Mesh(pushPlateGeo, this._cinemaSteelMat);
        pushPlate.position.set(pushPlateX, pushPlateY, faceZ);
        pushPlate.receiveShadow = true;
        pivotGroup.add(pushPlate);

        const kickPlate = new THREE.Mesh(kickPlateGeo, this._cinemaSteelMat);
        kickPlate.position.set(leafCenterX, kickPlateY, faceZ);
        kickPlate.receiveShadow = true;
        pivotGroup.add(kickPlate);
      });

      // 3 dobradiças cilíndricas prateadas na lateral externa (topo, meio e base como na referência!)
      [0.24, doorH * 0.5, doorH - 0.30].forEach((hy) => {
        const barrel = new THREE.Mesh(hingeBarrelGeo, this._cinemaSteelMat);
        barrel.position.set(0, hy, 0.012);
        barrel.castShadow = true;
        pivotGroup.add(barrel);

        [-0.045, 0.045].forEach((ry) => {
          const hRing = new THREE.Mesh(hingeRingGeo, this._cinemaSteelMat);
          hRing.position.set(0, hy + ry, 0.012);
          pivotGroup.add(hRing);
        });
      });
    };

    buildSingleLeaf(this.leftDoorPivot, -1);
    buildSingleLeaf(this.rightDoorPivot, 1);

    this.leftDoorPivot.rotation.y = this.staticOpenDoor ? 1.48 : this.leftDoorAngle;
    this.rightDoorPivot.rotation.y = this.staticOpenDoor ? -1.48 : this.rightDoorAngle;
  }

  /**
   * Portal ancestral de pedras irregulares esculpidas e embutidas diretamente na parede rochosa
   * (zero BoxGeometry!): aduelas megalíticas facetadas, ombreiras rochosas fundidas ao paredão,
   * soleira de laje bruta e fissuras/runas sutis brilhando em verde-esmeralda e ouro da Floresta!
   */
  _buildStoneWallEmbeddedDoorway() {
    const darkRockMat = new THREE.MeshStandardMaterial({
      color: this.stoneColor,
      roughness: 0.90,
      metalness: 0.04,
      flatShading: true,
    });

    const mossRockMat = new THREE.MeshStandardMaterial({
      color: this.stoneColor.clone().lerp(new THREE.Color('#3a5743'), 0.32),
      roughness: 0.88,
      metalness: 0.03,
      flatShading: true,
    });

    const runeMat = new THREE.MeshStandardMaterial({
      color: '#a8ffcf',
      emissive: this.colorPrimary.clone().lerp(this.colorSecondary, 0.35),
      emissiveIntensity: 1.35,
      roughness: 0.25,
    });

    // Helper para esculpir um bloco de pedra irregular orgânico (Icosahedron deformado deterministicamente)
    const createSculptedStoneBlock = (rx, ry, rz, seed, mat = darkRockMat) => {
      const geo = new THREE.IcosahedronGeometry(1.0, 2);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const vz = pos.getZ(i);
        // Achata suavemente os polos/faces para aspecto de bloco megalítico talhado à mão
        const flatten = 0.86 + 0.14 * Math.cos(vx * 3.1 + seed) * Math.sin(vy * 2.7 - seed * 1.3);
        const crag = 1.0 + Math.sin(vx * 5.2 + vz * 4.4 + seed * 2.1) * 0.08;
        pos.setXYZ(i, vx * rx * flatten * crag, vy * ry * flatten, vz * rz * crag);
      }
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      return mesh;
    };

    // 1. Lajes brutas de soleira encaixadas no chão da caverna
    const slab1Geo = createBeveledTimberGeometry(this.step1RadiusX * 1.9, this.step1RadiusZ * 1.6, 0.10, 0.28, 0.025);
    slab1Geo.rotateX(-Math.PI / 2);
    const slab1 = new THREE.Mesh(slab1Geo, darkRockMat);
    slab1.position.set(0, 0.04, 0.12);
    slab1.receiveShadow = true;
    this.group.add(slab1);

    const slab2Geo = createBeveledTimberGeometry(this.step2RadiusX * 1.85, this.step2RadiusZ * 1.55, 0.11, 0.22, 0.024);
    slab2Geo.rotateX(-Math.PI / 2);
    const slab2 = new THREE.Mesh(slab2Geo, mossRockMat);
    slab2.position.set(0, 0.11, 0.05);
    slab2.receiveShadow = true;
    this.group.add(slab2);

    // 2. Paredão rochoso envolvente atrás/ao redor do vão (funde o portal diretamente na rocha do corredor!)
    [-1, 1].forEach((side) => {
      for (let tier = 0; tier < 4; tier++) {
        const by = 0.48 + tier * 0.92;
        const bx = side * (this.openHalfWidth + 0.95 + (tier % 2) * 0.22);
        const wallBoulder = createSculptedStoneBlock(
          0.95 + (tier % 2) * 0.22,
          0.68,
          0.78,
          side * 3.1 + tier * 1.7,
          tier % 2 === 0 ? darkRockMat : mossRockMat
        );
        wallBoulder.position.set(bx, by, -0.28);
        wallBoulder.rotation.set(0.05 * side, side * 0.12, (tier % 2 - 0.5) * 0.08);
        this.group.add(wallBoulder);
      }
    });

    // Massa rochosa superior fechando entre o arco de pedras e o teto do corredor
    for (let k = -2; k <= 2; k++) {
      const crownMass = createSculptedStoneBlock(
        1.05,
        0.78,
        0.85,
        k * 2.3 + 9.1,
        Math.abs(k) === 1 ? mossRockMat : darkRockMat
      );
      crownMass.position.set(k * 0.95, this.step2Height + this.sideHeight + this.openHalfWidth + 0.65 - Math.abs(k) * 0.18, -0.32);
      this.group.add(crownMass);
    }

    // 3. Ombreiras laterais (4 blocos megalíticos empilhados de cada lado do vão)
    const baseY = this.step2Height;
    const jambX = this.openHalfWidth + 0.34;
    [-1, 1].forEach((side) => {
      for (let j = 0; j < 4; j++) {
        const hStep = this.sideHeight / 4;
        const block = createSculptedStoneBlock(
          0.38 + (j === 0 ? 0.07 : 0),
          hStep * 0.56,
          0.46,
          side * 5.4 + j * 2.2,
          j === 1 ? mossRockMat : darkRockMat
        );
        block.position.set(side * jambX, baseY + (j + 0.5) * hStep, 0.02);
        block.rotation.y = side * (j % 2 === 0 ? 0.06 : -0.05);
        this.group.add(block);

        // Fissura rúnica sutil iluminada entre os blocos de pedra
        if (j < 3) {
          const runeCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(side * (jambX - 0.22), baseY + (j + 1) * hStep, 0.36),
            new THREE.Vector3(side * jambX, baseY + (j + 1) * hStep + 0.03, 0.40),
            new THREE.Vector3(side * (jambX + 0.18), baseY + (j + 1) * hStep - 0.02, 0.35),
          ]);
          const fissure = new THREE.Mesh(new THREE.TubeGeometry(runeCurve, 8, 0.014, 6, false), runeMat);
          this.group.add(fissure);
        }
      }
    });

    // 4. Arco superior de 9 aduelas (voussoirs) de pedra esculpida + pedra-chave (keystone) central
    const archCenterY = baseY + this.sideHeight;
    const archR = this.openHalfWidth + 0.30;
    const voussoirCount = 9;
    for (let i = 0; i < voussoirCount; i++) {
      const t = (i + 0.5) / voussoirCount;
      const theta = Math.PI * (1 - t);
      const isKeystone = i === Math.floor(voussoirCount / 2);
      const vx = Math.cos(theta) * archR;
      const vy = archCenterY + Math.sin(theta) * archR + (isKeystone ? 0.06 : 0);

      const block = createSculptedStoneBlock(
        isKeystone ? 0.34 : 0.28,
        isKeystone ? 0.44 : 0.34,
        isKeystone ? 0.52 : 0.44,
        i * 3.7 + 1.2,
        isKeystone || i % 3 === 0 ? mossRockMat : darkRockMat
      );
      block.position.set(vx, vy, isKeystone ? 0.06 : 0.02);
      block.rotation.z = theta - Math.PI * 0.5;
      this.group.add(block);

      // Runas verticais sutis na pedra-chave e aduelas principais
      if (isKeystone || i === 2 || i === 6) {
        const rCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(vx * 0.94, vy - 0.12, 0.42),
          new THREE.Vector3(vx, vy + 0.02, 0.46),
          new THREE.Vector3(vx * 1.04, vy + 0.15, 0.42),
        ]);
        const rune = new THREE.Mesh(new THREE.TubeGeometry(rCurve, 8, 0.016, 6, false), runeMat);
        this.group.add(rune);
      }
    }

    // Fechamento escuro atrás do véu para que não vaze nada pelo fundo da parede
    const backSealGeo = new THREE.CircleGeometry(this.openHalfWidth + 0.65, 24);
    const backSeal = new THREE.Mesh(
      backSealGeo,
      new THREE.MeshBasicMaterial({ color: '#07140e' })
    );
    backSeal.position.set(0, baseY + this.sideHeight * 0.68, -0.18);
    this.group.add(backSeal);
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

  _buildSculptedArchedDoor() {
    const w = this.openHalfWidth * 2 - 0.08;
    const halfW = w / 2;
    const sideH = this.sideHeight - 0.03;

    this.doorPivot = new THREE.Group();
    this.doorPivot.position.set(-this.openHalfWidth + 0.04, this.step2Height + 0.01, 0.06);
    this.group.add(this.doorPivot);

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

    [-0.068, 0.068].forEach((zSide) => {
      const medallion = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.032, 12, 32), this._bronzeMat);
      medallion.position.set(halfW, 1.85, zSide);
      this.doorPivot.add(medallion);

      const innerMedallion = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.02, 10, 24), this._bronzeMat);
      innerMedallion.position.set(halfW, 1.85, zSide);
      this.doorPivot.add(innerMedallion);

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

      for (let i = 1; i <= 3; i++) {
        const rx = (i / 4) * w;
        const rib = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, sideH - 0.12, 10), trimWoodMat);
        rib.position.set(rx, sideH * 0.5, zSide * 0.85);
        this.doorPivot.add(rib);
      }

      const handleBase = new THREE.Mesh(new THREE.SphereGeometry(0.065, 14, 12), this._bronzeMat);
      handleBase.scale.set(1, 1, 0.65);
      handleBase.position.set(w - 0.26, 1.22, zSide);
      this.doorPivot.add(handleBase);

      const handleRing = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.022, 10, 24), this._bronzeMat);
      handleRing.position.set(w - 0.26, 1.11, zSide + Math.sign(zSide) * 0.035);
      this.doorPivot.add(handleRing);
    });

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

    let geo;
    if (this.isWoodHouse || this.isCinemaDoubleDoor) {
      geo = new THREE.PlaneGeometry(w * 2, sideH + 0.03, 18, 22);
      geo.translate(0, (sideH + 0.03) * 0.5, 0);
    } else {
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

      geo = new THREE.ShapeGeometry(shape, 36);
      const pos = geo.attributes.position;
      const uv = geo.attributes.uv;
      const maxH = sideH + w + 0.14;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        uv.setXY(i, (x + w) / (2 * w), y / maxH);
      }
      uv.needsUpdate = true;
    }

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
          float wave = sin(p.y * 2.8 - uTime * 2.1 + p.x * 1.9) * (0.026 + uProximity * 0.04);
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
          col *= (1.12 + uProximity * 0.24 + rim * 0.16) * mix(0.45, 1.0, uOpenFactor);

          float alpha = (mix(0.78, 0.96, rim) + uProximity * 0.12) * mix(0.18, 1.0, uOpenFactor);
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.96));
        }
      `,
    });

    this.veilMesh = new THREE.Mesh(geo, veilMat);
    this.veilMesh.position.y = baseY;
    this.veilMesh.position.z = -0.02;
    this.group.add(this.veilMesh);
  }

  /**
   * Partículas luminosas perfeitamente CIRCULARES e suaves (zero quadrados pixelados!).
   */
  _buildFloatingMotes() {
    const isCompact = this.isWoodHouse || this.isCinemaDoubleDoor;
    const count = isCompact ? 38 : 72;
    const positions = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const sizes = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const r = (isCompact ? 0.55 : 0.75) + Math.random() * (isCompact ? 0.9 : 1.15);
      positions[i * 3] = Math.cos(angle) * r;
      positions[i * 3 + 1] = 0.25 + Math.random() * 2.65;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 0.95;
      phases[i] = Math.random() * Math.PI * 2;
      sizes[i] = (isCompact ? 3.5 : 4.5) + Math.random() * 4.0;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

    const mat = new THREE.ShaderMaterial({
      uniforms: this._moteUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float aPhase;
        attribute float aSize;
        varying float vAlpha;
        uniform float uTime;
        uniform float uPixelRatio;
        void main() {
          vAlpha = 0.45 + 0.55 * (0.5 + 0.5 * sin(uTime * 2.2 + aPhase));
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPos;
          gl_PointSize = aSize * uPixelRatio * (5.5 / max(1.5, -mvPos.z));
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        uniform vec3 uColor;
        uniform float uOpacity;
        void main() {
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          if (d > 0.5) discard;
          float glow = exp(-d * d * 20.0);
          gl_FragColor = vec4(uColor * 1.25, glow * vAlpha * uOpacity);
        }
      `,
    });

    this.motes = new THREE.Points(geo, mat);
    this.motePhases = phases;
    this.group.add(this.motes);
  }

  _buildPortalLight() {
    this.glowLight = new THREE.PointLight(this.colorPrimary, this.isWoodHouse ? 1.7 : 2.2, 8.5, 1.8);
    this.glowLight.position.set(0, 1.55, 0.38);
    this.group.add(this.glowLight);
  }

  openDoor(soundEngine = null) {
    if (!this.hasDoor || this.doorTargetOpen) return;
    this.doorTargetOpen = true;
    if (this.isCinemaDoubleDoor && soundEngine?.playCinemaDoorsOpen) {
      soundEngine.playCinemaDoorsOpen();
    } else {
      soundEngine?.playDoorOpen();
    }
  }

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
    const isRectFrame = this.isWoodHouse || this.isCinemaDoubleDoor;
    const pillarOffsetX = isRectFrame ? this.openHalfWidth + 0.12 : this.openHalfWidth + 0.25;
    const pillarRadius = isRectFrame ? 0.18 : 0.31;
    const leftLocal = new THREE.Vector3(-pillarOffsetX, 0, 0).applyMatrix4(this.group.matrixWorld);
    const rightLocal = new THREE.Vector3(pillarOffsetX, 0, 0).applyMatrix4(this.group.matrixWorld);

    physicsWorld.addCylinder(
      leftLocal.x,
      leftLocal.z,
      pillarRadius,
      this.position.y,
      this.position.y + 3.2,
      `${this.id}_left_pillar`
    );
    physicsWorld.addCylinder(
      rightLocal.x,
      rightLocal.z,
      pillarRadius,
      this.position.y,
      this.position.y + 3.2,
      `${this.id}_right_pillar`
    );

    if (this.hasDoor) {
      this.doorCollider = physicsWorld.addBox(
        this.position.x,
        this.position.y + this.step2Height + 1.35,
        this.position.z,
        this.openHalfWidth,
        1.35,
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

    if (this.isWoodHouse || this.isCinemaDoubleDoor) {
      if (Math.abs(lx) <= this.step2RadiusX && Math.abs(lz) <= this.step2RadiusZ) {
        return this.position.y + this.step2Height;
      }
      if (Math.abs(lx) <= this.step1RadiusX && Math.abs(lz) <= this.step1RadiusZ) {
        return this.position.y + this.step1Height;
      }
      return -Infinity;
    }

    const e2 = (lx * lx) / (this.step2RadiusX * this.step2RadiusX) + (lz * lz) / (this.step2RadiusZ * this.step2RadiusZ);
    if (e2 <= 1.0) return this.position.y + this.step2Height;

    const e1 = (lx * lx) / (this.step1RadiusX * this.step1RadiusX) + (lz * lz) / (this.step1RadiusZ * this.step1RadiusZ);
    if (e1 <= 1.0) return this.position.y + this.step1Height;

    return -Infinity;
  }

  getWorldCenter(out = new THREE.Vector3()) {
    return out.set(0, this.step2Height + this.sideHeight * 0.55, 0).applyMatrix4(this.group.matrixWorld);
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
    this._moteUniforms.uTime.value = elapsedTime;

    if (this.hasDoor && this.isCinemaDoubleDoor && this.leftDoorPivot && this.rightDoorPivot) {
      const targetLeft = this.doorTargetOpen ? 1.62 : 0;
      const targetRight = this.doorTargetOpen ? -1.62 : 0;
      this.leftDoorAngle = damp(this.leftDoorAngle, targetLeft, 4.2, dt);
      this.rightDoorAngle = damp(this.rightDoorAngle, targetRight, 4.2, dt);
      this.leftDoorPivot.rotation.y = this.leftDoorAngle;
      this.rightDoorPivot.rotation.y = this.rightDoorAngle;

      this.doorOpenProgress = THREE.MathUtils.clamp(Math.abs(this.leftDoorAngle) / 1.56, 0, 1);
      this.veilUniforms.uOpenFactor.value = 0.34 + this.doorOpenProgress * 0.66;
      this._moteUniforms.uOpacity.value = 0.22 + this.doorOpenProgress * 0.56;

      if (this.doorOpenProgress > 0.45) {
        this.isOpen = true;
        if (this.doorCollider) this.doorCollider.enabled = false;
      } else {
        this.isOpen = false;
        if (this.doorCollider) this.doorCollider.enabled = true;
      }
    } else if (this.hasDoor && this.doorPivot) {
      const targetAngle = this.doorTargetOpen ? -1.92 : 0;
      this.doorAngle = damp(this.doorAngle, targetAngle, 4.6, dt);
      this.doorPivot.rotation.y = this.doorAngle;

      this.doorOpenProgress = THREE.MathUtils.clamp(Math.abs(this.doorAngle) / 1.88, 0, 1);
      this.veilUniforms.uOpenFactor.value = this.doorOpenProgress;
      this._moteUniforms.uOpacity.value = (this.isWoodHouse ? 0.16 : 0.35) + this.doorOpenProgress * 0.52;

      if (this.doorOpenProgress > 0.45) {
        this.isOpen = true;
        if (this.doorCollider) this.doorCollider.enabled = false;
      } else {
        this.isOpen = false;
        if (this.doorCollider) this.doorCollider.enabled = true;
      }
    }

    if (this.portholeMaterials.length > 0) {
      const flicker = 1.85 + Math.sin(elapsedTime * 5.4) * 0.14 + Math.cos(elapsedTime * 11.3) * 0.07 + this.proximity * 0.45;
      for (let i = 0; i < this.portholeMaterials.length; i++) {
        this.portholeMaterials[i].emissiveIntensity = flicker;
      }
    }

    const center = this.getWorldCenter(this._localCurr);
    const dist = playerPos ? playerPos.distanceTo(center) : 99;
    const targetProx = THREE.MathUtils.clamp(1 - (dist - 1.2) / 5.5, 0, 1);
    this.proximity += (targetProx - this.proximity) * Math.min(1, dt * 5);
    this.veilUniforms.uProximity.value = this.proximity;

    if (this.glowLight) {
      const openBoost = this.hasDoor ? 0.18 + this.doorOpenProgress * 0.82 : 1.0;
      const baseGlow = this.isWoodHouse ? 1.5 : 2.0;
      this.glowLight.intensity = (baseGlow + Math.sin(elapsedTime * 2.2) * 0.2 + this.proximity * 2.0) * openBoost;
    }

    if (this.haloGem) {
      this.haloGem.rotation.y = elapsedTime * 0.9;
      this.haloGem.position.y =
        this.step2Height + this.sideHeight + (this.openHalfWidth + 0.23) + 0.48 + Math.sin(elapsedTime * 2.0) * 0.04;
    }

    if (this.motes) {
      const posAttr = this.motes.geometry.attributes.position;
      const maxMoteY = this.isWoodHouse ? 2.7 : 3.7;
      for (let i = 0; i < posAttr.count; i++) {
        let y = posAttr.getY(i) + dt * (0.22 + this.proximity * 0.3);
        if (y > maxMoteY) y = 0.22;
        const ph = this.motePhases[i];
        const x = posAttr.getX(i) + Math.sin(elapsedTime * 1.4 + ph) * dt * 0.1;
        posAttr.setXY(i, x, y);
      }
      posAttr.needsUpdate = true;
    }
  }
}
