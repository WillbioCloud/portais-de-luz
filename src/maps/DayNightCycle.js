import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../core/MathUtils.js';

/**
 * Ciclo Dia e Noite Cinematográfico estilo Sky: Children of the Light.
 * - Domo celeste de 380m com:
 *   - Gradientes poéticos de Amanhecer, Dia Tropical, Pôr do Sol Dourado-Coral e Noite Estrelada Profunda
 *   - Via Láctea / nebulosa suave em FBM cruzando o céu noturno + nuvens suaves iluminadas pelo sol/lua
 *   - Lua detalhada com textura suave de mares lunares e halo prateado atmosférico
 *   - 1.400+ estrelas CIRCULARES cintilantes com variação de cor e brilho (zero quadrados!)
 *   - Estrelas cadentes cruzando o céu noturno periodicamente!
 */
export class DayNightCycle {
  constructor(parentGroup, options = {}) {
    this.timeOfDay = options.initialTime ?? 0.38;
    this.cycleDurationSeconds = options.cycleDurationSeconds ?? 180;
    this.paused = false;

    this.sunDirection = new THREE.Vector3(0.4, 0.7, -0.5).normalize();
    this.moonDirection = new THREE.Vector3(-0.4, -0.7, 0.5).normalize();
    this.sunColor = new THREE.Color('#fff4d8');
    this.fogColor = new THREE.Color('#e8f2fa');
    this.nightFactor = 0;
    this.sunsetFactor = 0;

    this._skyUniforms = {
      uZenithColor: { value: new THREE.Color('#4389d6') },
      uMidColor: { value: new THREE.Color('#97d3f5') },
      uHorizonColor: { value: new THREE.Color('#ffeed4') },
      uSunDir: { value: this.sunDirection.clone() },
      uMoonDir: { value: this.moonDirection.clone() },
      uSunGlowColor: { value: new THREE.Color('#ffe29c') },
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

    this.group = new THREE.Group();
    parentGroup.add(this.group);

    this._buildSkyDome();
    this._buildCircularTwinklingStars();
    this._buildCelestialDiscs();
    this._buildShootingStars();
    this._buildLights();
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

          // Brilho atmosférico prateado-celeste amplo ao redor da Lua à noite
          float moonDot = max(dot(dir, normalize(uMoonDir)), 0.0);
          float moonGlow = pow(moonDot, 10.0) * 0.26 + pow(moonDot, 64.0) * 0.45 + pow(moonDot, 360.0) * 0.8;
          col += vec3(0.62, 0.78, 1.0) * moonGlow * uNightFactor;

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
            cloudTint += vec3(0.45, 0.62, 0.88) * pow(moonDot, 6.0) * uNightFactor * 0.45;

            float cloudOpacity = mix(0.48, 0.22, uNightFactor);
            col = mix(col, cloudTint, cloudMask * cloudOpacity);
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.skyDome = new THREE.Mesh(geo, mat);
    this.group.add(this.skyDome);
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
    this.group.add(this.stars);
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
    this.group.add(this.sunMesh);

    // Lua detalhada com textura procedural suave de mares lunares (zero bola branca chapada!)
    let moonTex = null;
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const ctx = c.getContext('2d');
      const g = ctx.createRadialGradient(112, 108, 12, 128, 128, 128);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.65, '#e8f0ff');
      g.addColorStop(1, '#c3d5f2');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 256);

      // Mares lunares suaves e delicados
      const maria = [
        [95, 90, 38], [148, 102, 32], [116, 148, 28], [164, 144, 22], [78, 132, 20],
      ];
      maria.forEach(([mx, my, mr]) => {
        const mg = ctx.createRadialGradient(mx, my, 2, mx, my, mr);
        mg.addColorStop(0, 'rgba(138, 158, 192, 0.34)');
        mg.addColorStop(1, 'rgba(138, 158, 192, 0.0)');
        ctx.fillStyle = mg;
        ctx.beginPath();
        ctx.arc(mx, my, mr, 0, Math.PI * 2);
        ctx.fill();
      });
      moonTex = new THREE.CanvasTexture(c);
      moonTex.colorSpace = THREE.SRGBColorSpace;
    }

    this.moonMesh = new THREE.Mesh(
      new THREE.SphereGeometry(10.5, 28, 20),
      new THREE.MeshBasicMaterial({
        map: moonTex,
        color: '#f2f7ff',
        transparent: true,
        opacity: 0.96,
        fog: false,
      })
    );
    this.group.add(this.moonMesh);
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
    this.group.add(this.shootingStar.mesh);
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

  update(dt, elapsedTime, scene, renderer, bloomPass) {
    if (!this.paused) {
      this.timeOfDay = (this.timeOfDay + dt / this.cycleDurationSeconds) % 1;
    }

    const sunAngle = (this.timeOfDay - 0.25) * Math.PI * 2;
    const tilt = 0.34;
    this.sunDirection.set(
      Math.cos(sunAngle),
      Math.sin(sunAngle),
      -Math.sin(tilt) * Math.cos(sunAngle) - 0.32
    ).normalize();
    this.moonDirection.copy(this.sunDirection).negate();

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
          ss.mesh.lookAt(ss.start.clone().add(ss.dir));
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

    // Discos do Sol e da Lua
    this.sunMesh.position.copy(this.sunDirection).multiplyScalar(325);
    this.sunMesh.visible = sunElevation > -0.18;
    this.sunMesh.material.color.copy(sunGlow);

    this.moonMesh.position.copy(this.moonDirection).multiplyScalar(325);
    this.moonMesh.visible = this.moonDirection.y > -0.18;

    // Luz direcional Sol / Lua
    if (sunElevation >= -0.02) {
      this.dirLight.position.copy(this.sunDirection).multiplyScalar(42);
      this.sunColor.set('#fff3d4').lerp(new THREE.Color('#ff9457'), this.sunsetFactor * 0.85);
      this.dirLight.color.copy(this.sunColor);
      this.dirLight.intensity = lerp(0.38, 1.85, dayFactor);
    } else {
      this.dirLight.position.copy(this.moonDirection).multiplyScalar(42);
      this.sunColor.set('#a8ccff');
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
}
