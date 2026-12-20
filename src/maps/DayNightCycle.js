import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clamp, lerp, smoothstep } from '../core/MathUtils.js';

/**
 * Diâmetro angular astronômico real da Lua vista da Terra (~0.52°:
 * 1.737 km de raio lunar médio a 384.400 km de distância orbital).
 */
export const REAL_MOON_ANGULAR_DIAMETER_DEG = 0.52;

/**
 * Multiplicador visual do diâmetro aparente da Lua:
 * - 1.0  = escala astronômica real 1:1 (0.52° — minúscula na tela).
 * - 16.0 = Superlua cinematográfica grande, detalhada e imponente (~8.3° no céu).
 */
export const MOON_VISUAL_MULTIPLIER = 16.0;

/**
 * Distância orbital da Lua no domo celeste (dentro do skyDome de 380m e camera.far = 540m).
 */
export const MOON_ORBIT_DISTANCE = 335;

/**
 * Inclinação real da órbita lunar em relação à eclíptica (5.14° astronômicos,
 * levemente realçada com a obliquidade tropical para paralaxe orbital visível)
 * e razão real de distância Sol/Lua (~1 UA / 384.400 km ≈ 389).
 */
export const EARTH_OBLIQUITY_DEG = 23.44;
export const MOON_ORBIT_INCLINATION_DEG = 5.14;
export const SUN_TO_MOON_DISTANCE_RATIO = 389.0;

/**
 * Defasagem orbital sinódica base em relação à oposição exata (em graus):
 * mantém a Lua visível durante a noite em fase gibosa/quase cheia (~90-96% iluminada),
 * oscilando suavemente conforme a órbita Sol-Terra-Lua evolui e evitando eclipses artificiais.
 */
export const MOON_PHASE_ANGLE_DEG = 24;

const DEFAULT_MOON_GLB_URL = '/assets/models/celestial/moon.glb';

const TEXTURE_SLOTS = [
  'map',
  'normalMap',
  'bumpMap',
  'roughnessMap',
  'metalnessMap',
  'aoMap',
  'emissiveMap',
  'alphaMap',
  'lightMap',
];

/**
 * Ciclo Dia e Noite Cinematográfico estilo Sky: Children of the Light.
 * - Domo celeste de 380m acompanhando a câmera (paralaxe astronômica infinita real):
 *   - Gradientes poéticos de Amanhecer, Dia Tropical, Pôr do Sol Dourado-Coral e Noite Estrelada Profunda
 *   - Via Láctea / nebulosa suave em FBM cruzando o céu noturno + nuvens suaves iluminadas pelo sol/lua
 *   - Lua 3D real em GLB com escala angular astronômica (0.52°), acoplamento de maré (tidal locking),
 *     iluminação solar de fase gibosa com relevo de crateras no terminador, earthshine azul-escuro,
 *     avermelhamento/dourado atmosférico perto do horizonte e corona sutil em Sprite
 *   - 1.400+ estrelas CIRCULARES cintilantes com variação de cor e brilho (zero quadrados!)
 *   - Estrelas cadentes cruzando o céu noturno periodicamente!
 */
export class DayNightCycle {
  constructor(parentGroup, options = {}) {
    this.timeOfDay = options.initialTime ?? 0.38;
    this.cycleDurationSeconds = options.cycleDurationSeconds ?? 180;
    this.paused = false;
    this.moonModelUrl = options.moonModelUrl ?? DEFAULT_MOON_GLB_URL;
    this._disposed = false;

    this.moonRadius =
      MOON_ORBIT_DISTANCE *
      Math.tan(THREE.MathUtils.degToRad((REAL_MOON_ANGULAR_DIAMETER_DEG * MOON_VISUAL_MULTIPLIER) / 2));

    this.sunDirection = new THREE.Vector3(0.4, 0.7, -0.5).normalize();
    this.moonDirection = new THREE.Vector3(-0.4, -0.7, 0.5).normalize();
    this.lunarSunDirection = new THREE.Vector3(0.4, 0.7, -0.5).normalize();
    this.sunColor = new THREE.Color('#fff4d8');
    this.fogColor = new THREE.Color('#e8f2fa');
    this.nightFactor = 0;
    this.sunsetFactor = 0;

    this._cameraWorldPos = new THREE.Vector3(0, 0, 0);
    this._tmpOrbitTangent = new THREE.Vector3();
    this._tmpEclipticNormal = new THREE.Vector3();
    this._tmpHorizonTint = new THREE.Color('#ffdca6');
    this._tmpZenithTint = new THREE.Color('#f7faff');
    this._tmpSolarDirectColor = new THREE.Color('#fffcf4');
    this._tmpHaloWarm = new THREE.Color('#ffe0ad');
    this._tmpHaloCool = new THREE.Color('#cfe2ff');
    this._tmpMoonSkyCol = new THREE.Color();

    this._skyUniforms = {
      uZenithColor: { value: new THREE.Color('#4389d6') },
      uMidColor: { value: new THREE.Color('#97d3f5') },
      uHorizonColor: { value: new THREE.Color('#ffeed4') },
      uSunDir: { value: this.sunDirection.clone() },
      uMoonDir: { value: this.moonDirection.clone() },
      uSunGlowColor: { value: new THREE.Color('#ffe29c') },
      uMoonGlowColor: { value: new THREE.Color('#9ec0ff') },
      uCloudColor: { value: new THREE.Color('#ffffff') },
      uNightFactor: { value: 0 },
      uSunsetFactor: { value: 0 },
      uTime: { value: 0 },
    };

    this._starUniforms = {
      uTime: { value: 0 },
      uNightFactor: { value: 0 },
      uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1 },
    };

    this._lunarUniforms = {
      uLunarSunDirWorld: { value: this.lunarSunDirection.clone() },
      uLunarTint: { value: new THREE.Color('#f5f8ff') },
      uLunarEarthshine: { value: new THREE.Color('#081326') },
      uLunarSkyVeil: { value: new THREE.Color('#050c1d') },
      uLunarSunIntensity: { value: 1.08 },
      uLunarVisibility: { value: 1.0 },
    };

    this.group = new THREE.Group();
    parentGroup.add(this.group);

    // Subgrupo celeste que acompanha camera.position a cada frame (paralaxe infinita real),
    // mantendo as luzes direcional/hemisférica ancoradas à ilha em this.group.
    this.skyGroup = new THREE.Group();
    this.group.add(this.skyGroup);

    this.moonGroup = null;
    this.moonBodyGroup = null;
    this.moonFallbackMesh = null;
    this.moonGlbScene = null;
    this.moonMesh = null;
    this.moonHaloSprite = null;
    this.moonUsingGLB = false;
    this._fallbackMoonTex = null;
    this._moonHaloTex = null;

    this._buildSkyDome();
    this._buildCircularTwinklingStars();
    this._buildCelestialDiscs();
    this._buildShootingStars();
    this._buildLights();
    this._loadRealMoonModel();
  }

  _buildSkyDome() {
    const geo = new THREE.SphereGeometry(380, 56, 36);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: this._skyUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        uniform vec3 uZenithColor;
        uniform vec3 uMidColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunDir;
        uniform vec3 uMoonDir;
        uniform vec3 uSunGlowColor;
        uniform vec3 uMoonGlowColor;
        uniform vec3 uCloudColor;
        uniform float uNightFactor;
        uniform float uSunsetFactor;
        uniform float uTime;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float noise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 4; i++) {
            v += a * noise2(p);
            p = rot * p * 2.05;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 dir = normalize(vDir);
          float h = clamp(dir.y, 0.0, 1.0);

          vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.25, h));
          col = mix(col, uZenithColor, smoothstep(0.18, 0.86, h));

          // Halo solar suave estilo Sky
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          float sunHalo = pow(sunDot, 8.0) * 0.42 + pow(sunDot, 84.0) * 0.95;
          float sunAbove = smoothstep(-0.15, 0.15, uSunDir.y);
          col += uSunGlowColor * sunHalo * sunAbove;

          // Difusão atmosférica prateada ao redor da Superlua banhando o céu noturno
          float moonDot = max(dot(dir, normalize(uMoonDir)), 0.0);
          float moonAbove = smoothstep(-0.12, 0.16, uMoonDir.y);
          float moonGlow = pow(moonDot, 6.0) * 0.15 + pow(moonDot, 24.0) * 0.22 + pow(moonDot, 90.0) * 0.18;
          col += uMoonGlowColor * moonGlow * uNightFactor * moonAbove;

          // Via Láctea & Nebulosa etérea cruzando a abóbada noturna!
          if (uNightFactor > 0.02 && h > 0.02) {
            // Coordenadas inclinadas ao longo do arco galáctico
            vec3 galAxis = normalize(vec3(0.55, 0.35, -0.75));
            float galDist = abs(dot(dir, galAxis));
            float galBand = exp(-galDist * galDist * 13.0);

            vec2 skyUv = dir.xz / (h + 0.32);
            float neb1 = fbm(skyUv * 2.1 + vec2(1.4, -0.8));
            float neb2 = fbm(skyUv * 4.5 - vec2(0.7, 2.3));
            float dustLane = smoothstep(0.38, 0.72, neb2);

            vec3 mwBlue = vec3(0.14, 0.24, 0.48);
            vec3 mwViolet = vec3(0.24, 0.16, 0.44);
            vec3 mwCyan = vec3(0.10, 0.36, 0.46);
            vec3 mwCol = mix(mwBlue, mwViolet, neb1);
            mwCol = mix(mwCol, mwCyan, smoothstep(0.52, 0.88, neb2) * 0.45);

            // Faixa escura sutil de poeira estelar no coração da Via Láctea
            float rift = 1.0 - exp(-galDist * galDist * 65.0) * dustLane * 0.55;
            float horizonFade = smoothstep(0.03, 0.32, h);
            col += mwCol * galBand * (0.45 + neb1 * 0.85) * rift * horizonFade * uNightFactor * 0.95;

            // Aurora sutil azul-turquesa dançando muito delicadamente perto do horizonte norte
            float auroraWave = sin(dir.x * 5.0 + uTime * 0.22 + neb1 * 2.4) * 0.5 + 0.5;
            float auroraBand = smoothstep(0.04, 0.22, h) * smoothstep(0.46, 0.18, h) * smoothstep(0.1, 0.85, -dir.z);
            col += vec3(0.08, 0.44, 0.48) * auroraBand * auroraWave * uNightFactor * 0.26;
          }

          // Nuvens suaves e sonhadoras estilo Sky deslizando devagar no alto
          if (h > 0.04) {
            vec2 cloudUv = dir.xz / (h + 0.22) * 0.65 + vec2(uTime * 0.008, uTime * 0.003);
            float c1 = fbm(cloudUv * 1.9);
            float c2 = fbm(cloudUv * 3.8 + vec2(2.3, -1.7));
            float cloudMask = smoothstep(0.52, 0.80, c1 * 0.72 + c2 * 0.35);
            cloudMask *= smoothstep(0.04, 0.22, h) * smoothstep(0.95, 0.45, h);

            // Borda iluminada pelo sol no pôr do sol ou prateada pela lua à noite
            vec3 cloudTint = uCloudColor;
            cloudTint += uSunGlowColor * pow(sunDot, 4.0) * uSunsetFactor * 0.55;
            cloudTint += uMoonGlowColor * pow(moonDot, 6.0) * uNightFactor * 0.42;

            float cloudOpacity = mix(0.48, 0.22, uNightFactor);
            col = mix(col, cloudTint, cloudMask * cloudOpacity);
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.skyDome = new THREE.Mesh(geo, mat);
    this.skyDome.renderOrder = -10;
    this.skyGroup.add(this.skyDome);
  }

  /**
   * 1.400 estrelas perfeitamente CIRCULARES e cintilantes via ShaderMaterial (zero quadrados!),
   * com variação realista de tamanho, brilho, temperatura de cor e estrela-cruz nas mais brilhantes!
   */
  _buildCircularTwinklingStars() {
    const count = 1450;
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const colors = new Float32Array(count * 3);

    const palette = [
      new THREE.Color('#ffffff'),
      new THREE.Color('#d6e8ff'), // azul estelar
      new THREE.Color('#fff2d4'), // dourado suave
      new THREE.Color('#c8f0ff'), // ciano cristalino
      new THREE.Color('#ffe0c2'), // âmbar delicado
    ];

    for (let i = 0; i < count; i++) {
      // 35% das estrelas concentram-se sutilmente ao longo da faixa da Via Láctea!
      let x, y, z;
      const r = 345;
      if (i < count * 0.35) {
        const t = Math.random() * Math.PI * 2;
        const spread = (Math.random() - 0.5) * 0.42;
        const bx = Math.cos(t);
        const by = Math.sin(t) * 0.82 + 0.18;
        const bz = Math.sin(t) * 0.55;
        const v = new THREE.Vector3(bx + spread * 0.5, Math.abs(by) + 0.04, bz + spread).normalize();
        x = v.x * r;
        y = v.y * r;
        z = v.z * r;
      } else {
        const u = Math.random();
        const v = Math.random();
        const theta = u * Math.PI * 2;
        const phi = Math.acos(clamp(v * 0.96 + 0.03, 0.03, 1));
        x = r * Math.sin(phi) * Math.cos(theta);
        y = r * Math.cos(phi);
        z = r * Math.sin(phi) * Math.sin(theta);
      }

      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;

      // Algumas estrelas principais maiores com halo em cruz suave, maioria delicada
      const isHero = i % 38 === 0;
      sizes[i] = isHero ? 8.5 + Math.random() * 5.0 : 2.2 + Math.random() * 3.8;
      phases[i] = Math.random() * Math.PI * 2;

      const c = palette[i % palette.length];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.ShaderMaterial({
      uniforms: this._starUniforms,
      transparent: true,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aPhase;
        attribute vec3 aColor;
        varying vec3 vColor;
        varying float vTwinkle;
        varying float vHero;
        uniform float uTime;
        uniform float uPixelRatio;

        void main() {
          vColor = aColor;
          vHero = step(7.5, aSize);
          float speed = 1.4 + fract(aPhase * 3.7) * 2.2;
          vTwinkle = 0.62 + 0.38 * sin(uTime * speed + aPhase);
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPos;
          gl_PointSize = aSize * uPixelRatio * (0.85 + vTwinkle * 0.28);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vTwinkle;
        varying float vHero;
        uniform float uNightFactor;

        void main() {
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          if (d > 0.5) discard;

          // Núcleo circular macio e luminoso (zero quinas!)
          float core = exp(-d * d * 26.0);
          float halo = exp(-d * 6.0) * 0.55;

          // Brilho sutil em cruz de 4 pontas apenas nas estrelas mais brilhantes
          float rays = (exp(-abs(uv.x) * 28.0) * exp(-abs(uv.y) * 5.0) +
                        exp(-abs(uv.y) * 28.0) * exp(-abs(uv.x) * 5.0)) * 0.55 * vHero;

          float alpha = (core + halo + rays) * vTwinkle * smoothstep(0.08, 0.85, uNightFactor);
          gl_FragColor = vec4(vColor * (1.1 + core * 0.7), clamp(alpha, 0.0, 1.0));
        }
      `,
    });

    this.starMat = mat;
    this.stars = new THREE.Points(geo, mat);
    this.stars.renderOrder = 0;
    this.skyGroup.add(this.stars);
  }

  /**
   * Injeta modelo físico de reflexão de regolito lunar (Lommel-Seeliger + sombras nítidas de crateras
   * no terminador + earthshine azul-escuro sutil + véu atmosférico), isolando a Lua da luz ambiente
   * e das luzes pontuais da ilha.
   */
  _applyLunarMaterialShader(mat) {
    mat.fog = false;
    mat.roughness = Math.max(mat.roughness ?? 1.0, 0.92);
    mat.metalness = 0.0;
    mat.customProgramCacheKey = () => 'portais-lunar-regolith-v1';

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uLunarSunDirWorld = this._lunarUniforms.uLunarSunDirWorld;
      shader.uniforms.uLunarTint = this._lunarUniforms.uLunarTint;
      shader.uniforms.uLunarEarthshine = this._lunarUniforms.uLunarEarthshine;
      shader.uniforms.uLunarSkyVeil = this._lunarUniforms.uLunarSkyVeil;
      shader.uniforms.uLunarSunIntensity = this._lunarUniforms.uLunarSunIntensity;
      shader.uniforms.uLunarVisibility = this._lunarUniforms.uLunarVisibility;

      shader.vertexShader = shader.vertexShader.replace(
        'void main() {',
        /* glsl */ `
        uniform vec3 uLunarSunDirWorld;
        varying vec3 vLunarSunDirView;
        void main() {
          vLunarSunDirView = normalize((viewMatrix * vec4(uLunarSunDirWorld, 0.0)).xyz);
        `
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        'void main() {',
        /* glsl */ `
        varying vec3 vLunarSunDirView;
        uniform vec3 uLunarTint;
        uniform vec3 uLunarEarthshine;
        uniform vec3 uLunarSkyVeil;
        uniform float uLunarSunIntensity;
        uniform float uLunarVisibility;
        void main() {
        `
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        /#include <lights_fragment_begin>[\s\S]*?#include <lights_fragment_end>/,
        /* glsl */ `
        {
          vec3 lunarL = normalize(vLunarSunDirView);
          vec3 lunarV = normalize(vViewPosition);

          // Albedo de regolito calibrado para a textura 8K: mares lunares com tom natural e crateras nítidas
          vec3 regolithAlbedo = mix(vec3(0.26, 0.28, 0.32), vec3(0.98, 0.99, 1.0), smoothstep(0.06, 0.64, diffuseColor.rgb));

          // Iluminação esférica solar contínua (Lambert + espalhamento Lommel-Seeliger do regolito poroso)
          // usando a direção 3D REAL do Sol na cena — transição suave no terminador, sem anel escuro na borda!
          float geoDotL = dot(nonPerturbedNormal, lunarL);
          float pertDotL = dot(normal, lunarL);

          float mu0 = max(pertDotL, 0.0);
          float geoMu0 = max(geoDotL, 0.0);
          float mu = max(dot(nonPerturbedNormal, lunarV), 0.08);

          // Penumbra solar física suave ao cruzar o terminador (sem degrau brusco)
          float solarPenumbra = smoothstep(-0.06, 0.14, geoDotL);
          float lommelSeeliger = mu0 / (mu0 + mu * 0.62 + 1e-4);

          // Combina volume esférico natural (Lambert) com retroespalhamento lunar e relevo sutil de crateras
          float craterRelief = mix(geoMu0, mu0, 0.65);
          float lunarIrradiance = mix(pow(craterRelief, 0.86), lommelSeeliger * 1.08, 0.46) * solarPenumbra;

          // Brilho atmosférico suave restrito APENAS ao limbo realmente iluminado pelo Sol (zero borda falsa no escuro)
          float sunlitLimb = pow(1.0 - clamp(dot(nonPerturbedNormal, lunarV), 0.0, 1.0), 2.4) * pow(geoMu0, 1.35) * 0.16;
          vec3 sunlitMoon = (regolithAlbedo * lunarIrradiance + sunlitLimb) * uLunarTint * uLunarSunIntensity;

          // Earthshine (luz cinérea refletida pela Terra) suave no lado não alcançado pelo Sol
          float nightSideMask = 1.0 - smoothstep(-0.08, 0.22, geoDotL);
          vec3 earthshine = uLunarEarthshine * (0.48 + 0.52 * regolithAlbedo) * nightSideMask;

          // Fusão atmosférica contínua com o céu estrelado/crepúsculo (sem contorno escuro artificial)
          reflectedLight.directDiffuse = (sunlitMoon + earthshine) * uLunarVisibility + uLunarSkyVeil;
          reflectedLight.indirectDiffuse = vec3(0.0);
          reflectedLight.directSpecular = vec3(0.0);
          reflectedLight.indirectSpecular = vec3(0.0);
          totalEmissiveRadiance = vec3(0.0);
        }
        `
      );
    };

    mat.needsUpdate = true;
    return mat;
  }

  _createMoonHaloTexture() {
    if (typeof document === 'undefined') return null;
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const half = size * 0.5;

    const grad = ctx.createRadialGradient(half, half, half * 0.18, half, half, half);
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.95)');
    grad.addColorStop(0.24, 'rgba(235, 245, 255, 0.58)');
    grad.addColorStop(0.48, 'rgba(198, 224, 255, 0.22)');
    grad.addColorStop(0.75, 'rgba(165, 202, 255, 0.06)');
    grad.addColorStop(1.0, 'rgba(165, 202, 255, 0.0)');

    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _buildCelestialDiscs() {
    // Disco suave do Sol
    this.sunMesh = new THREE.Mesh(
      new THREE.SphereGeometry(12.5, 24, 18),
      new THREE.MeshBasicMaterial({
        color: '#fff6da',
        transparent: true,
        opacity: 0.96,
        fog: false,
      })
    );
    this.skyGroup.add(this.sunMesh);

    // Grupo orbital da Lua (distância real de paralaxe infinita + acoplamento de maré)
    this.moonGroup = new THREE.Group();
    this.skyGroup.add(this.moonGroup);

    // Corona / halo atmosférico sutil atrás da Lua
    this._moonHaloTex = this._createMoonHaloTexture();
    const haloMat = new THREE.SpriteMaterial({
      map: this._moonHaloTex,
      color: '#cfe2ff',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    this.moonHaloSprite = new THREE.Sprite(haloMat);
    // Posicionado logo atrás do hemisfério visível da Lua (343.5m < estrelas a 345m < skyDome a 380m)
    this.moonHaloSprite.position.set(0, 0, -this.moonRadius * 0.35);
    const haloDiameter = this.moonRadius * 4.8;
    this.moonHaloSprite.scale.set(haloDiameter, haloDiameter, 1);
    this.moonHaloSprite.renderOrder = 1;
    this.moonGroup.add(this.moonHaloSprite);

    // Pivô escalado pelo raio angular astronômico exato (acomoda fallback unitário ou GLB normalizado a raio 1.0)
    this.moonBodyGroup = new THREE.Group();
    this.moonBodyGroup.scale.setScalar(this.moonRadius);
    this.moonGroup.add(this.moonBodyGroup);

    // Textura procedural para a esfera fallback instantânea (enquanto o GLB carrega ou em Node headless)
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#d9dee6';
      ctx.fillRect(0, 0, 256, 256);

      const maria = [
        [95, 90, 38],
        [148, 102, 32],
        [116, 148, 28],
        [164, 144, 22],
        [78, 132, 20],
      ];
      maria.forEach(([mx, my, mr]) => {
        const mg = ctx.createRadialGradient(mx, my, 2, mx, my, mr);
        mg.addColorStop(0, 'rgba(112, 122, 138, 0.52)');
        mg.addColorStop(1, 'rgba(112, 122, 138, 0.0)');
        ctx.fillStyle = mg;
        ctx.beginPath();
        ctx.arc(mx, my, mr, 0, Math.PI * 2);
        ctx.fill();
      });
      this._fallbackMoonTex = new THREE.CanvasTexture(c);
      this._fallbackMoonTex.colorSpace = THREE.SRGBColorSpace;
    }

    const fallbackMat = this._applyLunarMaterialShader(
      new THREE.MeshStandardMaterial({
        map: this._fallbackMoonTex,
        bumpMap: this._fallbackMoonTex,
        bumpScale: 0.9,
        color: '#ffffff',
        roughness: 0.95,
        metalness: 0.0,
        fog: false,
      })
    );

    this.moonFallbackMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), fallbackMat);
    this.moonFallbackMesh.castShadow = false;
    this.moonFallbackMesh.receiveShadow = false;
    this.moonBodyGroup.add(this.moonFallbackMesh);
    this.moonMesh = this.moonFallbackMesh;
  }

  /**
   * Carrega `/assets/models/celestial/moon.glb` de forma assíncrona apenas no navegador,
   * preservando a esfera fallback em Node headless (`npm run verify`) ou durante o download.
   */
  _loadRealMoonModel() {
    if (typeof window === 'undefined' || !this.moonModelUrl) return;

    const loader = new GLTFLoader();

    // Suporte transparente a GLBs exportados com a extensão KHR_materials_pbrSpecularGlossiness
    // (ex.: modelos astronômicos do Sketchfab/NASA), convertendo diffuseTexture -> MeshStandardMaterial.map.
    loader.register((parser) => ({
      name: 'KHR_materials_pbrSpecularGlossiness',
      getMaterialType(materialIndex) {
        const materialDef = parser.json.materials?.[materialIndex];
        if (!materialDef?.extensions?.KHR_materials_pbrSpecularGlossiness) return null;
        return THREE.MeshStandardMaterial;
      },
      extendMaterialParams(materialIndex, materialParams) {
        const materialDef = parser.json.materials?.[materialIndex];
        const ext = materialDef?.extensions?.KHR_materials_pbrSpecularGlossiness;
        if (!ext) return Promise.resolve();

        const pending = [];
        materialParams.color = new THREE.Color(1, 1, 1);
        materialParams.opacity = 1.0;

        if (Array.isArray(ext.diffuseFactor)) {
          materialParams.color.setRGB(
            ext.diffuseFactor[0],
            ext.diffuseFactor[1],
            ext.diffuseFactor[2],
            THREE.LinearSRGBColorSpace
          );
          if (ext.diffuseFactor[3] !== undefined) {
            materialParams.opacity = ext.diffuseFactor[3];
          }
        }

        materialParams.metalness = 0.0;
        materialParams.roughness =
          ext.glossinessFactor !== undefined ? clamp(1.0 - ext.glossinessFactor, 0.92, 1.0) : 0.96;

        if (ext.diffuseTexture !== undefined) {
          pending.push(parser.assignTexture(materialParams, 'map', ext.diffuseTexture, THREE.SRGBColorSpace));
        }

        return Promise.all(pending);
      },
    }));

    loader
      .loadAsync(this.moonModelUrl)
      .then((gltf) => {
        if (this._disposed || !gltf?.scene) {
          if (gltf?.scene) this._disposeObjectTree(gltf.scene);
          return;
        }

        const model = gltf.scene;
        model.position.set(0, 0, 0);
        model.rotation.set(0, 0, 0);
        model.scale.set(1, 1, 1);
        model.updateMatrixWorld(true);

        // 1. Calcula Box3 e BoundingSphere exata dos vértices para centralizar em (0, 0, 0) e normalizar raio = 1.0
        const box = new THREE.Box3().setFromObject(model);
        const center = new THREE.Vector3();
        const size = new THREE.Vector3();
        box.getCenter(center);
        box.getSize(size);

        let maxSqRadius = 0;
        const vtx = new THREE.Vector3();
        model.traverse((child) => {
          if (child.isMesh && child.geometry?.attributes?.position) {
            const posAttr = child.geometry.attributes.position;
            for (let i = 0; i < posAttr.count; i++) {
              vtx.fromBufferAttribute(posAttr, i).applyMatrix4(child.matrixWorld);
              const sq = vtx.distanceToSquared(center);
              if (sq > maxSqRadius) maxSqRadius = sq;
            }
          }
        });

        let rawRadius = Math.sqrt(maxSqRadius);
        if (!(rawRadius > 1e-5)) {
          const sphere = new THREE.Sphere();
          box.getBoundingSphere(sphere);
          rawRadius = Math.max(size.x, size.y, size.z) * 0.5 || sphere.radius || 1.0;
        }

        const normScale = 1.0 / rawRadius;
        model.scale.setScalar(normScale);
        model.position.set(-center.x * normScale, -center.y * normScale, -center.z * normScale);

        // 2. Configura meshes e materiais de regolito lunar fosco realista
        const adaptMaterial = (origMat) => {
          if (!origMat) {
            return this._applyLunarMaterialShader(
              new THREE.MeshStandardMaterial({
                color: '#e6ebf2',
                roughness: 0.95,
                metalness: 0.0,
                fog: false,
              })
            );
          }

          let stdMat = origMat;
          if (!origMat.isMeshStandardMaterial) {
            stdMat = new THREE.MeshStandardMaterial({
              color: origMat.color ? origMat.color.clone() : new THREE.Color('#ffffff'),
              map: origMat.map || null,
              normalMap: origMat.normalMap || null,
              bumpMap: origMat.bumpMap || null,
              roughnessMap: origMat.roughnessMap || null,
              roughness: 0.95,
              metalness: 0.0,
              fog: false,
            });
            origMat.dispose();
          }

          // Se o GLB possui apenas mapa difuso sem normalMap/bumpMap dedicado, reutiliza o próprio
          // mapa lunar (zero VRAM extra!) como relevo equilibrado de crateras ao longo do terminador.
          if (!stdMat.normalMap && !stdMat.bumpMap && stdMat.map) {
            stdMat.bumpMap = stdMat.map;
            stdMat.bumpScale = 0.85;
          }

          if (stdMat.map) {
            stdMat.map.colorSpace = THREE.SRGBColorSpace;
            stdMat.map.anisotropy = Math.max(stdMat.map.anisotropy || 1, 4);
          }

          stdMat.transparent = false;
          stdMat.depthWrite = true;
          stdMat.fog = false;
          stdMat.roughness = Math.max(stdMat.roughness ?? 1.0, 0.92);
          stdMat.metalness = 0.0;

          return this._applyLunarMaterialShader(stdMat);
        };

        model.traverse((child) => {
          if (!child.isMesh) return;
          child.castShadow = false;
          child.receiveShadow = false;
          if (Array.isArray(child.material)) {
            child.material = child.material.map((m) => adaptMaterial(m));
          } else {
            child.material = adaptMaterial(child.material);
          }
        });

        this.moonGlbScene = model;
        this.moonBodyGroup.add(model);
        this.moonUsingGLB = true;

        // 3. Oculta e remove a esfera fallback assim que o modelo 3D real está montado
        if (this.moonFallbackMesh) {
          this.moonFallbackMesh.visible = false;
          this.moonBodyGroup.remove(this.moonFallbackMesh);
        }
        this.moonMesh = model;
      })
      .catch((err) => {
        console.warn('[DayNightCycle] Mantendo esfera lunar fallback (falha ao carregar moon.glb):', err);
      });
  }

  /**
   * Estrelas cadentes poéticas que riscam suavemente o céu estrelado durante a noite!
   */
  _buildShootingStars() {
    this.shootingStar = {
      active: false,
      timer: 3.5,
      age: 0,
      duration: 1.05,
      start: new THREE.Vector3(),
      dir: new THREE.Vector3(),
      mesh: null,
    };

    const geo = new THREE.CylinderGeometry(0.08, 0.62, 18, 8, 1, true);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: '#e8f6ff',
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
    });
    this.shootingStar.mesh = new THREE.Mesh(geo, mat);
    this.shootingStar.mesh.visible = false;
    this.skyGroup.add(this.shootingStar.mesh);
  }

  _buildLights() {
    this.hemiLight = new THREE.HemisphereLight('#bfe6ff', '#f3d9a8', 1.1);
    this.group.add(this.hemiLight);

    this.dirLight = new THREE.DirectionalLight('#fff2d4', 1.85);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(2048, 2048);
    this.dirLight.shadow.camera.near = 2;
    this.dirLight.shadow.camera.far = 105;
    this.dirLight.shadow.camera.left = -32;
    this.dirLight.shadow.camera.right = 32;
    this.dirLight.shadow.camera.top = 32;
    this.dirLight.shadow.camera.bottom = -32;
    this.dirLight.shadow.bias = -0.0005;
    this.dirLight.shadow.radius = 3.5;
    this.group.add(this.dirLight);
  }

  advancePhase() {
    const phases = [0.36, 0.72, 0.94, 0.25];
    let next = phases[0];
    for (let i = 0; i < phases.length; i++) {
      const diff = (phases[i] - this.timeOfDay + 1) % 1;
      if (diff > 0.08) {
        next = phases[i];
        break;
      }
    }
    this.timeOfDay = next;
  }

  getPhaseLabel() {
    const t = this.timeOfDay;
    if (t >= 0.21 && t < 0.32) return 'Amanhecer';
    if (t >= 0.32 && t < 0.66) return 'Dia';
    if (t >= 0.66 && t < 0.80) return 'Pôr do Sol';
    return 'Noite';
  }

  /**
   * Sincroniza o domo celeste e o acoplamento de maré da Lua com a posição exata da câmera,
   * garantindo paralaxe astronômica infinita (distância constante = MOON_ORBIT_DISTANCE).
   */
  syncToCamera(cameraOrPos) {
    if (cameraOrPos) {
      if (cameraOrPos.isVector3) {
        this._cameraWorldPos.copy(cameraOrPos);
      } else if (cameraOrPos.position?.isVector3) {
        this._cameraWorldPos.copy(cameraOrPos.position);
      }
    }

    this.skyGroup.position.copy(this._cameraWorldPos);

    if (this.moonGroup) {
      this.moonGroup.position.copy(this.moonDirection).multiplyScalar(MOON_ORBIT_DISTANCE);
      // Acoplamento de maré (tidal locking): a mesma face lunar sempre voltada para o observador
      this.moonGroup.lookAt(this._cameraWorldPos);
    }
  }

  update(dt, elapsedTime, scene, renderer, bloomPass, camera = null) {
    if (!this.paused) {
      this.timeOfDay = (this.timeOfDay + dt / this.cycleDurationSeconds) % 1;
    }

    // =========================================================================
    // Mecânica Orbital Sol - Terra - Lua:
    // 1. Rotação diurna da Terra (earthSpinAngle) + inclinação axial da eclíptica
    // 2. Movimento orbital da Lua em plano inclinado (5.14° astronômicos + precessão nodal)
    // 3. Vetor de iluminação lunar vindo FISICAMENTE da posição 3D real do Sol (P_sun - P_moon)
    // =========================================================================
    const earthSpinAngle = (this.timeOfDay - 0.25) * Math.PI * 2;
    const seasonalAnomaly = elapsedTime * 0.0014;
    const eclipticTilt = THREE.MathUtils.degToRad(EARTH_OBLIQUITY_DEG) * 0.82 + Math.sin(seasonalAnomaly) * 0.04;

    // Posição unitária do Sol na esfera celeste vista da ilha em rotação
    this.sunDirection
      .set(
        Math.cos(earthSpinAngle),
        Math.sin(earthSpinAngle),
        -Math.sin(eclipticTilt) * Math.cos(earthSpinAngle) - 0.30
      )
      .normalize();

    // Base ortonormal do plano da eclíptica (tangente orbital + polo norte da eclíptica)
    this._tmpOrbitTangent
      .set(-Math.sin(earthSpinAngle), Math.cos(earthSpinAngle), Math.sin(eclipticTilt) * Math.sin(earthSpinAngle))
      .addScaledVector(this.sunDirection, -0)
      .normalize();
    this._tmpOrbitTangent
      .addScaledVector(this.sunDirection, -this._tmpOrbitTangent.dot(this.sunDirection))
      .normalize();
    this._tmpEclipticNormal.crossVectors(this.sunDirection, this._tmpOrbitTangent).normalize();

    // Elongação sinódica + inclinação orbital lunar (5.14° reais + oscilação nodal lenta):
    // a Lua não fica travada a 180° exatos do Sol, permitindo ver a luz do Sol batendo lateralmente
    // na esfera lunar conforme Sol e Lua giram ao redor da Terra!
    const nodalAngle = elapsedTime * 0.008 + 0.65;
    const basePhaseRad = THREE.MathUtils.degToRad(MOON_PHASE_ANGLE_DEG);
    const orbitalLonOffset = THREE.MathUtils.degToRad(8.5) + Math.sin(nodalAngle) * THREE.MathUtils.degToRad(3.5);
    const orbitalLatOffset =
      Math.sqrt(Math.max(0.001, basePhaseRad * basePhaseRad - orbitalLonOffset * orbitalLonOffset)) +
      Math.cos(nodalAngle * 0.7) * THREE.MathUtils.degToRad(MOON_ORBIT_INCLINATION_DEG * 0.35);

    // Posição orbital 3D da Lua na abóbada celeste (oposição deslocada ao longo do plano orbital inclinado)
    this.moonDirection
      .copy(this.sunDirection)
      .negate()
      .multiplyScalar(Math.cos(orbitalLonOffset) * Math.cos(orbitalLatOffset))
      .addScaledVector(this._tmpOrbitTangent, Math.sin(orbitalLonOffset) * Math.cos(orbitalLatOffset))
      .addScaledVector(this._tmpEclipticNormal, Math.sin(orbitalLatOffset))
      .normalize();

    // Vetor 3D REAL da luz solar atingindo a Lua: normalize(Posição_Sol - Posição_Lua)
    // Como o Sol está 389x mais distante que a Lua, os raios vêm diretamente do Sol da nossa cena!
    const heliocentricSunDist = MOON_ORBIT_DISTANCE * SUN_TO_MOON_DISTANCE_RATIO;
    this.lunarSunDirection
      .copy(this.sunDirection)
      .multiplyScalar(heliocentricSunDist)
      .addScaledVector(this.moonDirection, -MOON_ORBIT_DISTANCE)
      .normalize();

    const sunElevation = this.sunDirection.y;
    const dayFactor = smoothstep(-0.08, 0.24, sunElevation);
    this.nightFactor = 1 - dayFactor;
    this.sunsetFactor = clamp(1 - Math.abs(sunElevation - 0.05) / 0.26, 0, 1);

    // Paletas ricas inspiradas em Sky: Children of the Light (noite profunda e aveludada!)
    const zenithDay = new THREE.Color('#3b84d6');
    const zenithSunset = new THREE.Color('#3c3272');
    const zenithNight = new THREE.Color('#040817');

    const midDay = new THREE.Color('#95d5f7');
    const midSunset = new THREE.Color('#df7466');
    const midNight = new THREE.Color('#0c1936');

    const horizonDay = new THREE.Color('#ffefd6');
    const horizonSunset = new THREE.Color('#ff9452');
    const horizonNight = new THREE.Color('#172c50');

    const zenith = zenithNight.clone().lerp(zenithDay, dayFactor).lerp(zenithSunset, this.sunsetFactor * 0.72);
    const mid = midNight.clone().lerp(midDay, dayFactor).lerp(midSunset, this.sunsetFactor * 0.85);
    const horizon = horizonNight.clone().lerp(horizonDay, dayFactor).lerp(horizonSunset, this.sunsetFactor * 0.92);

    const cloudCol = new THREE.Color('#273a62')
      .lerp(new THREE.Color('#ffffff'), dayFactor)
      .lerp(new THREE.Color('#ffbe8f'), this.sunsetFactor * 0.8);

    // Espalhamento atmosférico lunar + temperatura real da luz do Sol (quente no pôr do sol / horizonte)
    const moonElev = this.moonDirection.y;
    const horizonWarmth = 1 - smoothstep(0.02, 0.36, Math.max(0, moonElev));
    this._tmpSolarDirectColor
      .copy(this._tmpZenithTint)
      .lerp(new THREE.Color('#ffe8c2'), this.sunsetFactor * 0.45);
    this._lunarUniforms.uLunarTint.value
      .copy(this._tmpSolarDirectColor)
      .lerp(this._tmpHorizonTint, horizonWarmth * 0.8);

    // Cor do céu exatamente na elevação atual da Lua para fundir o lado escuro sem recorte preto duro
    const moonH = clamp(moonElev, 0, 1);
    this._tmpMoonSkyCol
      .copy(horizon)
      .lerp(mid, smoothstep(0.0, 0.25, moonH))
      .lerp(zenith, smoothstep(0.18, 0.86, moonH));

    this._skyUniforms.uMoonGlowColor.value
      .copy(this._tmpHaloCool)
      .lerp(this._tmpHaloWarm, horizonWarmth * 0.72);

    this._skyUniforms.uZenithColor.value.copy(zenith);
    this._skyUniforms.uMidColor.value.copy(mid);
    this._skyUniforms.uHorizonColor.value.copy(horizon);
    this._skyUniforms.uSunDir.value.copy(this.sunDirection);
    this._skyUniforms.uMoonDir.value.copy(this.moonDirection);
    this._skyUniforms.uCloudColor.value.copy(cloudCol);
    this._skyUniforms.uNightFactor.value = this.nightFactor;
    this._skyUniforms.uSunsetFactor.value = this.sunsetFactor;
    this._skyUniforms.uTime.value = elapsedTime;

    const sunGlow = new THREE.Color('#ffe9ad').lerp(new THREE.Color('#ff7a3d'), this.sunsetFactor);
    this._skyUniforms.uSunGlowColor.value.copy(sunGlow);

    // Estrelas circulares cintilantes
    this._starUniforms.uTime.value = elapsedTime;
    this._starUniforms.uNightFactor.value = this.nightFactor;
    this.stars.rotation.y = elapsedTime * 0.003;

    // Estrelas cadentes noturnas
    const ss = this.shootingStar;
    if (this.nightFactor > 0.55) {
      if (!ss.active) {
        ss.timer -= dt;
        if (ss.timer <= 0) {
          ss.active = true;
          ss.age = 0;
          ss.timer = 5.5 + Math.random() * 6.5;
          const az = Math.random() * Math.PI * 2;
          ss.start.set(Math.cos(az) * 260, 125 + Math.random() * 95, Math.sin(az) * 260);
          ss.dir.set(-Math.sin(az) * 0.85, -0.35 - Math.random() * 0.2, Math.cos(az) * 0.85).normalize();
          ss.mesh.visible = true;
          ss.mesh.position.copy(ss.start);
          ss.mesh.lookAt(
            ss.start.x + ss.dir.x + this._cameraWorldPos.x,
            ss.start.y + ss.dir.y + this._cameraWorldPos.y,
            ss.start.z + ss.dir.z + this._cameraWorldPos.z
          );
        }
      } else {
        ss.age += dt;
        const t = ss.age / ss.duration;
        if (t >= 1) {
          ss.active = false;
          ss.mesh.visible = false;
        } else {
          ss.mesh.position.copy(ss.start).addScaledVector(ss.dir, t * 145);
          ss.mesh.material.opacity = Math.sin(t * Math.PI) * 0.92 * this.nightFactor;
        }
      }
    } else if (ss.active) {
      ss.active = false;
      ss.mesh.visible = false;
    }

    // Sincroniza skyGroup e acoplamento de maré da Lua com a câmera
    this.syncToCamera(camera);

    // Disco do Sol
    this.sunMesh.position.copy(this.sunDirection).multiplyScalar(325);
    this.sunMesh.visible = sunElevation > -0.18;
    this.sunMesh.material.color.copy(sunGlow);

    // Lua 3D + libração astronômica sutil + earthshine + halo atmosférico
    const moonAboveHorizon = smoothstep(-0.12, 0.04, moonElev);
    this.moonGroup.visible = moonElev > -0.14;

    if (this.moonBodyGroup) {
      // Libração óptica/física sutil acoplada à anomalia orbital lunar
      const librationLon = Math.sin(nodalAngle * 1.3) * 0.052;
      const librationLat = Math.cos(nodalAngle * 0.95) * 0.032;
      this.moonBodyGroup.rotation.set(librationLat, -Math.PI * 0.5 + librationLon, 0);
    }

    this._lunarUniforms.uLunarSunDirWorld.value.copy(this.lunarSunDirection);
    this._lunarUniforms.uLunarSunIntensity.value =
      lerp(0.95, 1.34, this.nightFactor) * lerp(0.90, 1.0, 1 - horizonWarmth);
    this._lunarUniforms.uLunarVisibility.value =
      moonAboveHorizon * lerp(0.45, 1.0, smoothstep(0.02, 0.46, this.nightFactor));
    this._lunarUniforms.uLunarEarthshine.value.setRGB(0.016, 0.030, 0.062).multiplyScalar(this.nightFactor);
    this._lunarUniforms.uLunarSkyVeil.value.copy(this._tmpMoonSkyCol);

    if (this.moonHaloSprite) {
      const haloElevFactor = smoothstep(-0.04, 0.24, moonElev);
      const haloNight = smoothstep(0.08, 0.78, this.nightFactor);
      this.moonHaloSprite.material.opacity = 0.52 * haloNight * haloElevFactor;
      this.moonHaloSprite.material.color
        .copy(this._tmpHaloCool)
        .lerp(this._tmpHaloWarm, horizonWarmth * 0.8);
      this.moonHaloSprite.visible = this.moonHaloSprite.material.opacity > 0.004;
    }

    // Luz direcional Sol / Lua para a ilha
    if (sunElevation >= -0.02) {
      this.dirLight.position.copy(this.sunDirection).multiplyScalar(42);
      this.sunColor.set('#fff3d4').lerp(new THREE.Color('#ff9457'), this.sunsetFactor * 0.85);
      this.dirLight.color.copy(this.sunColor);
      this.dirLight.intensity = lerp(0.38, 1.85, dayFactor);
    } else {
      this.dirLight.position.copy(this.moonDirection).multiplyScalar(42);
      this.sunColor.set('#a8ccff').lerp(this._tmpHorizonTint, horizonWarmth * 0.35);
      this.dirLight.color.copy(this.sunColor);
      this.dirLight.intensity = lerp(0.35, 0.72, this.nightFactor);
    }

    // Luz ambiente hemisférica
    this.hemiLight.color.copy(mid);
    this.hemiLight.groundColor
      .set('#233455')
      .lerp(new THREE.Color('#f2d6a2'), dayFactor)
      .lerp(new THREE.Color('#c77b59'), this.sunsetFactor * 0.45);
    this.hemiLight.intensity = lerp(0.62, 1.15, dayFactor);

    this.fogColor.copy(horizon).lerp(mid, 0.22);
    if (scene) {
      scene.background = this.fogColor;
      if (scene.fog) {
        scene.fog.color.copy(this.fogColor);
      }
    }
    if (renderer) {
      renderer.toneMappingExposure = lerp(0.98, 1.06, dayFactor);
    }
    if (bloomPass) {
      bloomPass.strength = lerp(0.36, 0.26, dayFactor) + this.sunsetFactor * 0.1;
      bloomPass.threshold = lerp(0.86, 0.94, dayFactor);
    }
  }

  _disposeMaterialAndTextures(mat, disposedTextures) {
    if (!mat) return;
    for (let i = 0; i < TEXTURE_SLOTS.length; i++) {
      const tex = mat[TEXTURE_SLOTS[i]];
      if (tex && tex.isTexture && !disposedTextures.has(tex)) {
        disposedTextures.add(tex);
        tex.dispose();
      }
    }
    mat.dispose();
  }

  _disposeObjectTree(rootObj, disposedTextures = new Set()) {
    if (!rootObj) return;
    rootObj.traverse((obj) => {
      if (obj.geometry) {
        obj.geometry.dispose();
      }
      if (obj.material) {
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => this._disposeMaterialAndTextures(m, disposedTextures));
        } else {
          this._disposeMaterialAndTextures(obj.material, disposedTextures);
        }
      }
    });
  }

  /**
   * Libera todas as geometrias, materiais e texturas (incluindo texturas 8K do moon.glb,
   * esfera fallback mesmo se já removida da árvore e sprite do halo lunar).
   */
  dispose() {
    if (this._disposed) return;
    this._disposed = true;

    const disposedTextures = new Set();

    if (this._fallbackMoonTex) {
      disposedTextures.add(this._fallbackMoonTex);
      this._fallbackMoonTex.dispose();
      this._fallbackMoonTex = null;
    }
    if (this._moonHaloTex) {
      disposedTextures.add(this._moonHaloTex);
      this._moonHaloTex.dispose();
      this._moonHaloTex = null;
    }

    if (this.moonFallbackMesh) {
      this._disposeObjectTree(this.moonFallbackMesh, disposedTextures);
      this.moonFallbackMesh = null;
    }
    if (this.moonGlbScene) {
      this._disposeObjectTree(this.moonGlbScene, disposedTextures);
      this.moonGlbScene = null;
    }

    this._disposeObjectTree(this.group, disposedTextures);

    if (this.group.parent) {
      this.group.parent.remove(this.group);
    }
  }
}
