import * as THREE from 'three';

/**
 * Gerador leve de texturas procedurais (CanvasTexture) — zero imagens externas.
 * Seguro para execução headless (retorna null graciosamente quando não há DOM/Canvas).
 */
function createCanvas(w, h) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

function finalizeRepeatTexture(canvas, repeatX = 1, repeatY = 1, isColor = true) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Textura orgânica de areia com micro-grãos e ondulações suaves sopradas pelo vento.
 */
export function createSandTextures() {
  const canvas = createCanvas(256, 256);
  const bumpCanvas = createCanvas(256, 256);
  if (!canvas || !bumpCanvas) return { map: null, bumpMap: null };

  const ctx = canvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const img = ctx.createImageData(256, 256);
  const bImg = bCtx.createImageData(256, 256);

  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const u = (x / 256) * Math.PI * 2;
      const v = (y / 256) * Math.PI * 2;
      const ripple = Math.sin(v * 6 + Math.sin(u * 2) * 0.9) * 0.5 + 0.5;
      const grain = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
      const gAbs = Math.abs(grain);

      const shade = 232 + ripple * 16 + (gAbs - 0.5) * 18;
      const idx = (y * 256 + x) * 4;
      img.data[idx] = Math.min(255, Math.max(200, shade));
      img.data[idx + 1] = Math.min(255, Math.max(195, shade - 4));
      img.data[idx + 2] = Math.min(255, Math.max(185, shade - 12));
      img.data[idx + 3] = 255;

      const bump = Math.min(255, Math.max(0, 110 + ripple * 90 + (gAbs - 0.5) * 55));
      bImg.data[idx] = bump;
      bImg.data[idx + 1] = bump;
      bImg.data[idx + 2] = bump;
      bImg.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  return {
    map: finalizeRepeatTexture(canvas, 14, 14, true),
    bumpMap: finalizeRepeatTexture(bumpCanvas, 14, 14, false),
  };
}

/**
 * Casca detalhada de coqueiro com anéis horizontais de folhas antigas e fibras naturais.
 */
export function createPalmBarkTextures() {
  const canvas = createCanvas(128, 256);
  const bumpCanvas = createCanvas(128, 256);
  if (!canvas || !bumpCanvas) return { map: null, bumpMap: null };

  const ctx = canvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');

  ctx.fillStyle = '#8b6a4b';
  ctx.fillRect(0, 0, 128, 256);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 128, 256);

  const ringCount = 16;
  for (let i = 0; i < ringCount; i++) {
    const y = (i / ringCount) * 256;
    const h = 256 / ringCount;

    const grad = ctx.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0.0, '#624730');
    grad.addColorStop(0.22, '#a38160');
    grad.addColorStop(0.7, '#89684a');
    grad.addColorStop(1.0, '#5a412b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, y, 128, h);

    const bGrad = bCtx.createLinearGradient(0, y, 0, y + h);
    bGrad.addColorStop(0.0, '#383838');
    bGrad.addColorStop(0.25, '#dcdcdc');
    bGrad.addColorStop(0.75, '#929292');
    bGrad.addColorStop(1.0, '#303030');
    bCtx.fillStyle = bGrad;
    bCtx.fillRect(0, y, 128, h);
  }

  for (let s = 0; s < 220; s++) {
    const x = (s * 37) % 128;
    const y = (s * 73) % 256;
    ctx.fillStyle = s % 2 === 0 ? 'rgba(65,42,26,0.22)' : 'rgba(186,154,118,0.18)';
    ctx.fillRect(x, y, 1.5, 14 + (s % 16));
  }

  return {
    map: finalizeRepeatTexture(canvas, 1, 2.5, true),
    bumpMap: finalizeRepeatTexture(bumpCanvas, 1, 2.5, false),
  };
}

/**
 * Textura mineral orgânica para pedras costeiras (veios, manchas salinas e porosidade).
 */
export function createCoastalRockTextures() {
  const canvas = createCanvas(256, 256);
  const bumpCanvas = createCanvas(256, 256);
  if (!canvas || !bumpCanvas) return { map: null, bumpMap: null };

  const ctx = canvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const img = ctx.createImageData(256, 256);
  const bImg = bCtx.createImageData(256, 256);

  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const u = (x / 256) * Math.PI * 2;
      const v = (y / 256) * Math.PI * 2;
      const f1 = Math.sin(u * 3 + Math.cos(v * 2)) * 0.5 + 0.5;
      const f2 = Math.cos(v * 5 - Math.sin(u * 4)) * 0.5 + 0.5;
      const speckle = Math.abs((Math.sin(x * 19.13 + y * 57.71) * 43758.5453) % 1);
      const val = f1 * 0.45 + f2 * 0.35 + speckle * 0.2;

      const idx = (y * 256 + x) * 4;
      img.data[idx] = Math.floor(118 + val * 62);
      img.data[idx + 1] = Math.floor(115 + val * 58);
      img.data[idx + 2] = Math.floor(108 + val * 50);
      img.data[idx + 3] = 255;

      const b = Math.floor(60 + val * 175);
      bImg.data[idx] = b;
      bImg.data[idx + 1] = b;
      bImg.data[idx + 2] = b;
      bImg.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  return {
    map: finalizeRepeatTexture(canvas, 2, 2, true),
    bumpMap: finalizeRepeatTexture(bumpCanvas, 2, 2, false),
  };
}

/**
 * Textura de madeira praiana envelhecida pelo sol (para o píer, tocha e troncos).
 */
export function createWeatheredWoodTexture() {
  const canvas = createCanvas(256, 128);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#9c7c5c';
  ctx.fillRect(0, 0, 256, 128);

  for (let y = 0; y < 128; y += 2) {
    const wave = Math.sin(y * 0.28) * 14;
    const tone = 135 + wave + ((y * 17) % 18) - 9;
    ctx.fillStyle = `rgb(${Math.floor(tone + 18)}, ${Math.floor(tone - 4)}, ${Math.floor(tone - 26)})`;
    ctx.fillRect(0, y, 256, 2);
  }
  for (let i = 0; i < 45; i++) {
    ctx.fillStyle = 'rgba(65, 44, 28, 0.22)';
    ctx.fillRect((i * 41) % 256, (i * 23) % 128, 38 + (i % 40), 1.5);
  }
  return finalizeRepeatTexture(canvas, 1, 1, true);
}

/**
 * Textura circular de esteira/tapete trançado de palha para a área da fogueira.
 */
export function createWovenMatTexture() {
  const canvas = createCanvas(256, 256);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#e5cfa5';
  ctx.fillRect(0, 0, 256, 256);

  const cx = 128;
  const cy = 128;
  const ringColors = ['#dec393', '#d4b37d', '#c97856', '#e6d3ae', '#5ea19e', '#d9bc8a'];
  for (let r = 124; r > 6; r -= 7) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = ringColors[Math.floor(r / 18) % ringColors.length];
    ctx.lineWidth = 5;
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(130, 92, 54, 0.16)';
  ctx.lineWidth = 1.5;
  for (let a = 0; a < 36; a++) {
    const ang = (a / 36) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(ang) * 126, cy + Math.sin(ang) * 126);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Textura radial macia de fumaça difusa (sem bordas duras nem aspecto de bolha!).
 */
export function createSoftSmokeTexture() {
  const canvas = createCanvas(128, 128);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);

  const puffs = [
    [64, 64, 58, 0.34],
    [50, 56, 38, 0.22],
    [76, 62, 36, 0.2],
    [62, 76, 34, 0.18],
  ];
  puffs.forEach(([px, py, r, a]) => {
    const g = ctx.createRadialGradient(px, py, 2, px, py, r);
    g.addColorStop(0, `rgba(218, 212, 206, ${a})`);
    g.addColorStop(0.5, `rgba(186, 182, 180, ${a * 0.45})`);
    g.addColorStop(1, 'rgba(160, 160, 168, 0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Textura esfumaçada delicada de ondulação concêntrica na superfície da água.
 */
export function createWaterRippleTexture() {
  const canvas = createCanvas(128, 128);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);

  const g = ctx.createRadialGradient(64, 64, 34, 64, 64, 62);
  g.addColorStop(0.0, 'rgba(235, 252, 255, 0.0)');
  g.addColorStop(0.35, 'rgba(235, 252, 255, 0.14)');
  g.addColorStop(0.62, 'rgba(255, 255, 255, 0.58)');
  g.addColorStop(0.82, 'rgba(210, 248, 255, 0.16)');
  g.addColorStop(1.0, 'rgba(210, 248, 255, 0.0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(64, 64, 62, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Textura procedural de rocha calcária/ardósia úmida de caverna (estratos minerais,
 * fissuras escuras, manchas úmidas e mapa de relevo profundo que reage à luz quente da tocha).
 */
export function createCaveRockTextures(repeatX = 1, repeatY = 1) {
  const canvas = createCanvas(256, 256);
  const bumpCanvas = createCanvas(256, 256);
  if (!canvas || !bumpCanvas) return { map: null, bumpMap: null };

  const ctx = canvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const img = ctx.createImageData(256, 256);
  const bImg = bCtx.createImageData(256, 256);

  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const u = (x / 256) * Math.PI * 2;
      const v = (y / 256) * Math.PI * 2;

      const strata = Math.sin(v * 5.0 + Math.sin(u * 2.0) * 1.15 + Math.cos(u * 5.0 + v * 2.0) * 0.45) * 0.5 + 0.5;
      const ridge = Math.cos(u * 4.0 - Math.sin(v * 6.0) * 0.8) * 0.5 + 0.5;
      const crackRaw = Math.abs(Math.sin(u * 3.0 + v * 4.0 + Math.sin(u * 7.0) * 0.5));
      const crack = Math.pow(crackRaw, 0.35);
      const grain = Math.abs((Math.sin(x * 17.23 + y * 63.91) * 43758.5453) % 1);

      const hVal = (strata * 0.42 + ridge * 0.34 + grain * 0.24) * crack;
      const idx = (y * 256 + x) * 4;

      const warmVein = Math.max(0, Math.sin(u * 2.0 - v * 3.0)) * 0.28;
      const base = 118 + hVal * 108;
      img.data[idx] = Math.min(255, Math.floor(base + warmVein * 44));
      img.data[idx + 1] = Math.min(255, Math.floor(base * 0.94 + warmVein * 22));
      img.data[idx + 2] = Math.min(255, Math.floor(base * 0.90));
      img.data[idx + 3] = 255;

      const b = Math.min(255, Math.max(0, Math.floor(24 + hVal * 220)));
      bImg.data[idx] = b;
      bImg.data[idx + 1] = b;
      bImg.data[idx + 2] = b;
      bImg.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  return {
    map: finalizeRepeatTexture(canvas, repeatX, repeatY, true),
    bumpMap: finalizeRepeatTexture(bumpCanvas, repeatX, repeatY, false),
  };
}

/**
 * Textura procedural de chão de floresta (húmus rico, musgo suave, micro-gravetos e folhas secas)
 * desenhada em tons neutros-claros para multiplicar perfeitamente com vertex colors (trilha vs musgo vs rocha).
 */
export function createForestGroundTextures(repeatX = 18, repeatY = 18) {
  const canvas = createCanvas(256, 256);
  const bumpCanvas = createCanvas(256, 256);
  if (!canvas || !bumpCanvas) return { map: null, bumpMap: null };

  const ctx = canvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const img = ctx.createImageData(256, 256);
  const bImg = bCtx.createImageData(256, 256);

  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const u = (x / 256) * Math.PI * 2;
      const v = (y / 256) * Math.PI * 2;

      const clump = Math.sin(u * 4 + Math.cos(v * 3) * 1.2) * 0.5 + 0.5;
      const fine = Math.cos(u * 9 - Math.sin(v * 8) * 0.9) * 0.5 + 0.5;
      const grain = Math.abs((Math.sin(x * 15.73 + y * 81.19) * 43758.5453) % 1);
      const litter = Math.pow(Math.abs(Math.sin(u * 7 + v * 5 + grain * 1.4)), 2.2);

      const shade = 192 + clump * 32 + fine * 18 + (grain - 0.5) * 26;
      const idx = (y * 256 + x) * 4;
      img.data[idx] = Math.min(255, Math.max(135, Math.floor(shade + litter * 18)));
      img.data[idx + 1] = Math.min(255, Math.max(135, Math.floor(shade + clump * 8)));
      img.data[idx + 2] = Math.min(255, Math.max(125, Math.floor(shade - 10 - litter * 12)));
      img.data[idx + 3] = 255;

      const bump = Math.min(255, Math.max(0, Math.floor(68 + clump * 88 + fine * 52 + litter * 45)));
      bImg.data[idx] = bump;
      bImg.data[idx + 1] = bump;
      bImg.data[idx + 2] = bump;
      bImg.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  // Pequenas silhuetas sutis de folhas caídas e gravetos sobre o húmus
  for (let i = 0; i < 65; i++) {
    const lx = (i * 53) % 256;
    const ly = (i * 97) % 256;
    const ang = (i * 1.37) % (Math.PI * 2);
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(ang);
    ctx.fillStyle = i % 3 === 0 ? 'rgba(168, 128, 76, 0.22)' : 'rgba(92, 118, 68, 0.18)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 5 + (i % 4), 2.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  return {
    map: finalizeRepeatTexture(canvas, repeatX, repeatY, true),
    bumpMap: finalizeRepeatTexture(bumpCanvas, repeatX, repeatY, false),
  };
}

/**
 * Casca de árvore escura de floresta fechada com sulcos longitudinais profundos e manchas de musgo/líquen.
 */
export function createTreeBarkTextures(repeatX = 2, repeatY = 4) {
  const canvas = createCanvas(128, 256);
  const bumpCanvas = createCanvas(128, 256);
  if (!canvas || !bumpCanvas) return { map: null, bumpMap: null };

  const ctx = canvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const img = ctx.createImageData(128, 256);
  const bImg = bCtx.createImageData(128, 256);

  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 128; x++) {
      const u = (x / 128) * Math.PI * 2;
      const v = (y / 256) * Math.PI * 2;

      const furrow = Math.sin(u * 11 + Math.sin(v * 3) * 1.1) * 0.5 + 0.5;
      const plate = Math.cos(u * 5 - Math.cos(v * 6) * 0.7) * 0.5 + 0.5;
      const grain = Math.abs((Math.sin(x * 23.17 + y * 41.89) * 43758.5453) % 1);

      // Manchas orgânicas de musgo verde-esmeralda mais intensas na base e nos sulcos
      const mossPatch = Math.max(
        0,
        Math.sin(u * 2.0 + 0.8) * Math.cos(v * 2.0 - 0.4) + (1 - y / 256) * 0.35 - 0.28
      );
      const mossMix = Math.min(0.68, mossPatch * 0.95);

      const barkVal = furrow * 0.52 + plate * 0.3 + grain * 0.18;
      const rBark = 68 + barkVal * 66;
      const gBark = 50 + barkVal * 50;
      const bBark = 36 + barkVal * 36;

      const rMoss = 56 + barkVal * 52;
      const gMoss = 104 + barkVal * 72;
      const bMoss = 48 + barkVal * 38;

      const idx = (y * 128 + x) * 4;
      img.data[idx] = Math.min(255, Math.floor(rBark * (1 - mossMix) + rMoss * mossMix));
      img.data[idx + 1] = Math.min(255, Math.floor(gBark * (1 - mossMix) + gMoss * mossMix));
      img.data[idx + 2] = Math.min(255, Math.floor(bBark * (1 - mossMix) + bMoss * mossMix));
      img.data[idx + 3] = 255;

      const bump = Math.min(255, Math.max(0, Math.floor(28 + barkVal * 212)));
      bImg.data[idx] = bump;
      bImg.data[idx + 1] = bump;
      bImg.data[idx + 2] = bump;
      bImg.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  return {
    map: finalizeRepeatTexture(canvas, repeatX, repeatY, true),
    bumpMap: finalizeRepeatTexture(bumpCanvas, repeatX, repeatY, false),
  };
}
