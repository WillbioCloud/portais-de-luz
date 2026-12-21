/**
 * Motor de Áudio Procedural (Web Audio API) — zero arquivos externos.
 * Inclui: ambiência da Sala Branca, ondas da Ilha de Praia, eco da Caverna,
 * passos por superfície, splashes na água, balanço de coqueiro, quique de coco,
 * gole de água de coco, porta do portal e travessia luminosa.
 */
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.ambientGain = null;
    this.portalHumGain = null;
    this.portalHumFilter = null;
    this.muted = false;
    this.initialized = false;
    this.currentAmbience = 'none';
    this.ambientNodes = [];
    this._forestIntervals = [];
    this.torchEquipped = false;
    this.torchCrackleGain = null;
    this._torchNodes = [];
    this._lastDripTime = 0;
    this._lastCroakTime = 0;
    this._lastUpdraftTime = 0;
  }

  unlock() {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.42;
      this.masterGain.connect(this.ctx.destination);

      this.ambientGain = this.ctx.createGain();
      this.ambientGain.gain.value = 0.25;
      this.ambientGain.connect(this.masterGain);

      this._setupPortalHum();
      this._setupTorchLoop();

      this.initialized = true;
      if (this.currentAmbience !== 'none') {
        const target = this.currentAmbience;
        this.currentAmbience = 'none';
        this.setAmbience(target);
      }
    } catch {
      // Segue silencioso
    }
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.42, this.ctx.currentTime, 0.08);
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  _setupPortalHum() {
    if (!this.ctx) return;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 320;

    const gain = this.ctx.createGain();
    gain.gain.value = 0.0001;

    const freqs = [261.63, 392.0, 523.25];
    freqs.forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      osc.type = idx === 1 ? 'triangle' : 'sine';
      osc.frequency.value = f;
      const g = this.ctx.createGain();
      g.gain.value = idx === 0 ? 0.16 : 0.08;
      osc.connect(g);
      g.connect(filter);
      osc.start();
    });

    filter.connect(gain);
    gain.connect(this.masterGain);

    this.portalHumGain = gain;
    this.portalHumFilter = filter;
  }

  updatePortalProximity(proximity01) {
    if (!this.initialized || !this.portalHumGain || !this.ctx) return;
    const p = Math.max(0, Math.min(1, proximity01));
    const now = this.ctx.currentTime;
    this.portalHumGain.gain.setTargetAtTime(0.0001 + p * p * 0.24, now, 0.18);
    this.portalHumFilter.frequency.setTargetAtTime(260 + p * 1400, now, 0.18);
  }

  setAmbience(type) {
    if (this.currentAmbience === type) return;
    this.currentAmbience = type;
    if (!this.initialized || !this.ctx) return;

    this.ambientNodes.forEach((n) => {
      try {
        n.stop?.();
        n.disconnect?.();
      } catch {
        // ignore
      }
    });
    this.ambientNodes = [];
    if (this._forestIntervals && this._forestIntervals.length > 0) {
      this._forestIntervals.forEach((id) => clearTimeout(id));
      this._forestIntervals = [];
    }

    if (type === 'white-room') {
      const notes = [196.0, 293.66, 392.0, 493.88];
      notes.forEach((freq, idx) => {
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq;

        const lfo = this.ctx.createOscillator();
        lfo.type = 'sine';
        lfo.frequency.value = 0.07 + idx * 0.025;
        const lfoGain = this.ctx.createGain();
        lfoGain.gain.value = 0.015;

        const g = this.ctx.createGain();
        g.gain.value = 0.032 / (idx * 0.35 + 1);

        lfo.connect(lfoGain);
        lfoGain.connect(g.gain);
        osc.connect(g);
        g.connect(this.ambientGain);

        osc.start();
        lfo.start();
        this.ambientNodes.push(osc, lfo, lfoGain, g);
      });
    } else if (type === 'beach-island' || type === 'beach-preview') {
      // Ondas suaves do oceano com cadência orgânica de fluxo e refluxo
      const bufferSize = this.ctx.sampleRate * 4;
      const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        data[i] = (b0 + b1 + b2) * 0.6;
      }

      const noise = this.ctx.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 390;

      const waveLfo = this.ctx.createOscillator();
      waveLfo.type = 'sine';
      waveLfo.frequency.value = 0.13;
      const waveDepth = this.ctx.createGain();
      waveDepth.gain.value = 210;
      waveLfo.connect(waveDepth);
      waveDepth.connect(filter.frequency);

      const g = this.ctx.createGain();
      g.gain.value = 0.24;

      noise.connect(filter);
      filter.connect(g);
      g.connect(this.ambientGain);

      noise.start();
      waveLfo.start();
      this.ambientNodes.push(noise, filter, waveLfo, waveDepth, g);
    } else if (type === 'dark-cave') {
      // Ambiência subterrânea minimalista e quase silenciosa ("pouco barulho"):
      // apenas um sopro de ar profundo quase imperceptível para dar espaço às gotas d'água e passos
      const bufferSize = this.ctx.sampleRate * 3;
      const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let last = 0;
      for (let i = 0; i < bufferSize; i++) {
        const w = Math.random() * 2 - 1;
        last = 0.992 * last + w * 0.018;
        data[i] = last;
      }
      const air = this.ctx.createBufferSource();
      air.buffer = buffer;
      air.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 135;

      const airGain = this.ctx.createGain();
      airGain.gain.value = 0.045;

      air.connect(filter);
      filter.connect(airGain);
      airGain.connect(this.ambientGain);
      air.start();

      // Harmônico grave sub-audível super discreto
      const subOsc = this.ctx.createOscillator();
      subOsc.type = 'sine';
      subOsc.frequency.value = 73.42;
      const subGain = this.ctx.createGain();
      subGain.gain.value = 0.014;
      subOsc.connect(subGain);
      subGain.connect(this.ambientGain);
      subOsc.start();

      this.ambientNodes.push(air, filter, airGain, subOsc, subGain);
    } else if (type === 'dense-forest') {
      // 1. Brisa suave em duas camadas atravessando a folhagem densa (copa alta + samambaias baixas)
      const bufferSize = this.ctx.sampleRate * 4;
      const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.986 * b0 + w * 0.024;
        b1 = 0.945 * b1 + w * 0.036;
        data[i] = (b0 + b1) * 0.72;
      }

      const canopyWind = this.ctx.createBufferSource();
      canopyWind.buffer = buffer;
      canopyWind.loop = true;

      const canopyFilter = this.ctx.createBiquadFilter();
      canopyFilter.type = 'bandpass';
      canopyFilter.frequency.value = 480;
      canopyFilter.Q.value = 0.65;

      const breezeLfo = this.ctx.createOscillator();
      breezeLfo.type = 'sine';
      breezeLfo.frequency.value = 0.11;
      const breezeDepth = this.ctx.createGain();
      breezeDepth.gain.value = 180;
      breezeLfo.connect(breezeDepth);
      breezeDepth.connect(canopyFilter.frequency);

      const canopyGain = this.ctx.createGain();
      canopyGain.gain.value = 0.13;

      canopyWind.connect(canopyFilter);
      canopyFilter.connect(canopyGain);
      canopyGain.connect(this.ambientGain);

      // Farfalhar agudo sutil de folhas ao vento
      const leafRustle = this.ctx.createBufferSource();
      leafRustle.buffer = buffer;
      leafRustle.loop = true;
      leafRustle.playbackRate.value = 1.35;

      const leafFilter = this.ctx.createBiquadFilter();
      leafFilter.type = 'highpass';
      leafFilter.frequency.value = 1850;

      const leafGain = this.ctx.createGain();
      leafGain.gain.value = 0.026;
      const leafLfo = this.ctx.createOscillator();
      leafLfo.type = 'sine';
      leafLfo.frequency.value = 0.19;
      const leafLfoGain = this.ctx.createGain();
      leafLfoGain.gain.value = 0.016;
      leafLfo.connect(leafLfoGain);
      leafLfoGain.connect(leafGain.gain);

      leafRustle.connect(leafFilter);
      leafFilter.connect(leafGain);
      leafGain.connect(this.ambientGain);

      canopyWind.start();
      breezeLfo.start();
      leafRustle.start();
      leafLfo.start();
      this.ambientNodes.push(
        canopyWind,
        canopyFilter,
        breezeLfo,
        breezeDepth,
        canopyGain,
        leafRustle,
        leafFilter,
        leafGain,
        leafLfo,
        leafLfoGain
      );

      // 2. Cantos variados e melódicos de pássaros + farfalhar esparso em intervalos naturais com estéreo
      const scheduleNextBird = () => {
        if (this.currentAmbience !== 'dense-forest' || !this.ctx) return;
        const delayMs = 1700 + Math.random() * 2600;
        const tid = setTimeout(() => {
          if (this.currentAmbience !== 'dense-forest') return;
          if (!this.muted) {
            const pan = (Math.random() * 2 - 1) * 0.82;
            const distGain = 0.28 + Math.random() * 0.55;
            this.playBirdCall(pan, distGain);
            if (Math.random() < 0.34) {
              this._playFoliageRustle((Math.random() * 2 - 1) * 0.75, 0.35);
            }
          }
          scheduleNextBird();
        }, delayMs);
        this._forestIntervals.push(tid);
      };
      scheduleNextBird();
    } else if (type === 'cinema-preview') {
      // Sala escura acolhedora de cinema: acorde aveludado super suave + sussurro distante de projetor
      [130.81, 196.0, 246.94].forEach((freq, idx) => {
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq;
        const g = this.ctx.createGain();
        g.gain.value = idx === 0 ? 0.042 : 0.022;
        osc.connect(g);
        g.connect(this.ambientGain);
        osc.start();
        this.ambientNodes.push(osc, g);
      });
    } else if (type === 'forest-preview') {
      // Brisa suave entre folhas da clareira de preview da Floresta Densa
      const bufferSize = this.ctx.sampleRate * 3;
      const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let b0 = 0;
      for (let i = 0; i < bufferSize; i++) {
        b0 = 0.96 * b0 + (Math.random() * 2 - 1) * 0.04;
        data[i] = b0;
      }
      const wind = this.ctx.createBufferSource();
      wind.buffer = buffer;
      wind.loop = true;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.value = 520;
      flt.Q.value = 0.7;
      const g = this.ctx.createGain();
      g.gain.value = 0.09;
      wind.connect(flt);
      flt.connect(g);
      g.connect(this.ambientGain);
      wind.start();
      this.ambientNodes.push(wind, flt, g);
    } else if (type === 'cave-preview') {
      // Drone grave e misterioso de caverna
      [98.0, 146.83].forEach((freq, idx) => {
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq;
        const g = this.ctx.createGain();
        g.gain.value = idx === 0 ? 0.065 : 0.028;
        osc.connect(g);
        g.connect(this.ambientGain);
        osc.start();
        this.ambientNodes.push(osc, g);
      });
    }
  }

  playFootstep(surface = 'porcelain', intensity = 0.6) {
    if (!this.initialized || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;

    if (surface === 'water') {
      this.playWaterSplash(intensity * 0.55);
      return;
    }

    if (surface === 'forest') {
      // Passo orgânico em terra batida + estalido macio de folhas secas
      const thudOsc = this.ctx.createOscillator();
      const thudGain = this.ctx.createGain();
      thudOsc.type = 'sine';
      thudOsc.frequency.setValueAtTime(132 + Math.random() * 24, now);
      thudOsc.frequency.exponentialRampToValueAtTime(48, now + 0.065);
      thudGain.gain.setValueAtTime(0.052 * intensity, now);
      thudGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.072);
      thudOsc.connect(thudGain);
      thudGain.connect(this.masterGain);
      thudOsc.start(now);
      thudOsc.stop(now + 0.076);

      // Textura crocante delicada de folhas secas sob os pés
      const dur = 0.085;
      const len = Math.floor(this.ctx.sampleRate * dur);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const grainBurst = Math.random() < 0.38 ? 1.0 : 0.25;
        ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 1.35) * grainBurst;
      }
      const leafSrc = this.ctx.createBufferSource();
      leafSrc.buffer = buf;
      const leafFlt = this.ctx.createBiquadFilter();
      leafFlt.type = 'bandpass';
      leafFlt.frequency.value = 2100 + Math.random() * 750;
      leafFlt.Q.value = 1.15;
      const leafGain = this.ctx.createGain();
      leafGain.gain.setValueAtTime(0.058 * intensity, now);
      leafGain.gain.exponentialRampToValueAtTime(0.0008, now + dur);
      leafSrc.connect(leafFlt);
      leafFlt.connect(leafGain);
      leafGain.connect(this.masterGain);
      leafSrc.start(now);
      return;
    }

    if (surface === 'carpet') {
      // Passo abafado e aveludado em tapete de cinema
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(104 + Math.random() * 16, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.06);
      gain.gain.setValueAtTime(0.034 * intensity, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.068);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.072);
      return;
    }

    if (surface === 'sand') {
      const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * 0.075), this.ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < ch.length; i++) {
        ch[i] = (Math.random() * 2 - 1) * (1 - i / ch.length);
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.value = 1150 + Math.random() * 360;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.065 * intensity, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      src.connect(flt);
      flt.connect(gain);
      gain.connect(this.masterGain);
      src.start(now);
      return;
    }

    if (surface === 'wet-stone' || surface === 'stone') {
      // Passo sutil em pedra úmida com leve reverberação curta de caverna
      const baseFreq = 148 + Math.random() * 32;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(68, now + 0.055);
      gain.gain.setValueAtTime(0.036 * intensity, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.068);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.072);

      if (surface === 'wet-stone') {
        // Estalo finíssimo de película d'água + eco distante muito baixo
        const echoOsc = this.ctx.createOscillator();
        const echoGain = this.ctx.createGain();
        echoOsc.type = 'sine';
        echoOsc.frequency.setValueAtTime(baseFreq * 1.45, now + 0.11);
        echoOsc.frequency.exponentialRampToValueAtTime(95, now + 0.18);
        echoGain.gain.setValueAtTime(0.009 * intensity, now + 0.11);
        echoGain.gain.exponentialRampToValueAtTime(0.0004, now + 0.19);
        echoOsc.connect(echoGain);
        echoGain.connect(this.masterGain);
        echoOsc.start(now + 0.11);
        echoOsc.stop(now + 0.2);
      }
      return;
    }

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    const baseFreq = 165 + Math.random() * 35;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(62, now + 0.065);
    gain.gain.setValueAtTime(0.048 * intensity, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.075);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  playWaterSplash(intensity = 0.6) {
    if (!this.initialized || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const dur = 0.16 + intensity * 0.18;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.pow(1 - i / len, 1.8);
      ch[i] = (Math.random() * 2 - 1) * env;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(950 + intensity * 650, now);
    filter.frequency.exponentialRampToValueAtTime(340, now + dur);
    filter.Q.value = 1.4;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.11 * Math.min(1, intensity), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
  }

  playPalmShake() {
    if (!this.initialized || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;

    // Batida grave no tronco
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.12);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.15);

    // Farfalhar das folhas lá no alto
    const dur = 0.42;
    const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) {
      const t = i / ch.length;
      ch[i] = (Math.random() * 2 - 1) * Math.sin(t * Math.PI) * 0.7;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'highpass';
    flt.frequency.value = 1600;
    const ng = this.ctx.createGain();
    ng.gain.value = 0.08;
    src.connect(flt);
    flt.connect(ng);
    ng.connect(this.masterGain);
    src.start(now + 0.04);
  }

  playCoconutBounce(impactSpeed = 4) {
    if (!this.initialized || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const strength = Math.min(1, Math.max(0.18, impactSpeed / 9));

    // Som oco característico de coco caindo na areia ("tok!")
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(290 + Math.random() * 45, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.085);
    gain.gain.setValueAtTime(0.14 * strength, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  playDrinkSip() {
    if (!this.initialized || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Bolhinhas refrescantes do canudo + acorde feliz estilo Sky
    [480, 620, 740, 920].forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      const t0 = now + idx * 0.14;
      osc.frequency.setValueAtTime(freq * 0.85, t0);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.15, t0 + 0.09);
      g.gain.setValueAtTime(0.06, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.13);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.14);
    });
  }

  playDoorOpen() {
    if (!this.initialized || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Rangido suave amadeirado + sino cristalino do portal se abrindo
    const wood = this.ctx.createOscillator();
    const wg = this.ctx.createGain();
    wood.type = 'sawtooth';
    wood.frequency.setValueAtTime(105, now);
    wood.frequency.exponentialRampToValueAtTime(148, now + 0.45);
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = 340;
    wg.gain.setValueAtTime(0.04, now);
    wg.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    wood.connect(flt);
    flt.connect(wg);
    wg.connect(this.masterGain);
    wood.start(now);
    wood.stop(now + 0.52);

    [440, 659.25, 880].forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = f;
      g.gain.setValueAtTime(0.055 / (idx * 0.4 + 1), now + 0.12 + idx * 0.07);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 1.1 + idx * 0.07);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + 0.12 + idx * 0.07);
      osc.stop(now + 1.15 + idx * 0.07);
    });
  }

  playFireToggle(isLit) {
    if (!this.initialized || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const dur = 0.25;
    const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) {
      ch[i] = (Math.random() * 2 - 1) * (1 - i / ch.length);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(isLit ? 650 : 280, now);
    flt.frequency.exponentialRampToValueAtTime(isLit ? 220 : 120, now + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.masterGain);
    src.start(now);
  }

  _setupTorchLoop() {
    if (!this.ctx) return;
    const len = this.ctx.sampleRate * 3;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    let warm = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      warm = 0.93 * warm + w * 0.06;
      // Micro-estalinhos esparsos e super suaves da resina queimando
      const pop = Math.random() < 0.0007 ? (Math.random() * 2 - 1) * 0.35 : 0;
      ch[i] = warm + pop;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 460;
    filter.Q.value = 0.85;

    const gain = this.ctx.createGain();
    gain.gain.value = this.torchEquipped ? 0.022 : 0.0001;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start();

    this.torchCrackleGain = gain;
    this._torchNodes.push(src, filter, gain);
  }

  setTorchEquipped(equipped) {
    this.torchEquipped = Boolean(equipped);
    if (!this.initialized || !this.torchCrackleGain || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.torchCrackleGain.gain.setTargetAtTime(this.torchEquipped ? 0.022 : 0.0001, now, 0.22);
  }

  playTorchPickup() {
    if (!this.initialized || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Sopro quente da chama + nota acolhedora sutil
    const dur = 0.28;
    const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) {
      const t = i / ch.length;
      ch[i] = (Math.random() * 2 - 1) * Math.sin(t * Math.PI) * 0.7;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(320, now);
    flt.frequency.exponentialRampToValueAtTime(680, now + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.085, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.masterGain);
    src.start(now);

    const chime = this.ctx.createOscillator();
    const cg = this.ctx.createGain();
    chime.type = 'sine';
    chime.frequency.setValueAtTime(523.25, now + 0.04);
    chime.frequency.exponentialRampToValueAtTime(659.25, now + 0.35);
    cg.gain.setValueAtTime(0.038, now + 0.04);
    cg.gain.exponentialRampToValueAtTime(0.0006, now + 0.55);
    chime.connect(cg);
    cg.connect(this.masterGain);
    chime.start(now + 0.04);
    chime.stop(now + 0.58);
  }

  /**
   * Som cristalino, esparso e reverberado de gota d'água caindo em poça na caverna.
   */
  playCaveDrip(proximity01 = 0.6) {
    if (!this.initialized || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Evita sobreposição excessiva mantendo atmosfera silenciosa e contemplativa
    if (now - this._lastDripTime < 0.85) return;
    this._lastDripTime = now;

    const p = Math.max(0.08, Math.min(1, proximity01));
    const basePitch = 980 + Math.random() * 420;

    [0, 0.19, 0.38].forEach((delay, idx) => {
      const atten = idx === 0 ? 1.0 : idx === 1 ? 0.28 : 0.09;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      const t0 = now + delay;
      osc.frequency.setValueAtTime(basePitch * 0.78, t0);
      osc.frequency.exponentialRampToValueAtTime(basePitch * 1.32, t0 + 0.045);
      g.gain.setValueAtTime(0.042 * p * atten, t0);
      g.gain.exponentialRampToValueAtTime(0.0004, t0 + 0.095);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.11);
    });
  }

  playJump() {
    if (!this.initialized || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(460, now + 0.14);
    gain.gain.setValueAtTime(0.065, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  playLand(impactSpeed = 5) {
    if (!this.initialized || this.muted || !this.ctx) return;
    const strength = Math.min(1, Math.max(0.2, impactSpeed / 12));
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(120, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.11);
    gain.gain.setValueAtTime(0.085 * strength, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  playPortalTraverse() {
    if (!this.initialized || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const chord = [523.25, 659.25, 783.99, 987.77, 1174.66];
    chord.forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq * 0.98, now + idx * 0.045);
      osc.frequency.exponentialRampToValueAtTime(freq, now + idx * 0.045 + 0.35);

      gain.gain.setValueAtTime(0.0001, now + idx * 0.045);
      gain.gain.linearRampToValueAtTime(0.075 / (idx * 0.25 + 1), now + idx * 0.045 + 0.12);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + idx * 0.045 + 1.6);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + idx * 0.045);
      osc.stop(now + idx * 0.045 + 1.65);
    });
  }

  _connectStereo(node, pan = 0, dest = this.masterGain) {
    if (!this.ctx || !dest) return;
    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      node.connect(panner);
      panner.connect(dest);
    } else {
      node.connect(dest);
    }
  }

  _playFoliageRustle(pan = 0, intensity = 0.4) {
    if (!this.initialized || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const dur = 0.32;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      ch[i] = (Math.random() * 2 - 1) * Math.sin(t * Math.PI);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.value = 2400 + Math.random() * 600;
    flt.Q.value = 1.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.026 * intensity, now);
    g.gain.exponentialRampToValueAtTime(0.0006, now + dur);
    src.connect(flt);
    flt.connect(g);
    this._connectStereo(g, pan, this.ambientGain || this.masterGain);
    src.start(now);
  }

  /**
   * Canto melódico variado de pássaros silvestres (trinados suaves com variação de altura e estéreo).
   */
  playBirdCall(pan = 0, proximity01 = 0.65) {
    if (!this.initialized || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const vol = Math.max(0.08, Math.min(1, proximity01)) * 0.048;

    // Escolhe entre 3 padrões melódicos naturais (sabiá, uirapuru cristalino ou trinado duplo)
    const motifType = Math.floor(Math.random() * 3);
    const baseHz = 1580 + Math.random() * 980;
    const notes =
      motifType === 0
        ? [
            { dt: 0.0, f0: baseHz, f1: baseHz * 1.26, dur: 0.09 },
            { dt: 0.11, f0: baseHz * 1.18, f1: baseHz * 1.48, dur: 0.11 },
            { dt: 0.25, f0: baseHz * 1.42, f1: baseHz * 1.12, dur: 0.15 },
          ]
        : motifType === 1
          ? [
              { dt: 0.0, f0: baseHz * 1.1, f1: baseHz * 1.35, dur: 0.07 },
              { dt: 0.085, f0: baseHz * 1.35, f1: baseHz * 1.05, dur: 0.07 },
              { dt: 0.17, f0: baseHz * 1.25, f1: baseHz * 1.58, dur: 0.08 },
              { dt: 0.27, f0: baseHz * 1.5, f1: baseHz * 1.32, dur: 0.14 },
            ]
          : [
              { dt: 0.0, f0: baseHz * 1.3, f1: baseHz * 0.94, dur: 0.12 },
              { dt: 0.15, f0: baseHz * 1.02, f1: baseHz * 1.38, dur: 0.16 },
            ];

    const outBus = this.ctx.createGain();
    outBus.gain.value = 1.0;
    this._connectStereo(outBus, pan, this.masterGain);

    notes.forEach((n) => {
      const t0 = now + n.dt;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.f0, t0);
      osc.frequency.exponentialRampToValueAtTime(n.f1, t0 + n.dur);
      g.gain.setValueAtTime(0.0005, t0);
      g.gain.linearRampToValueAtTime(vol, t0 + n.dur * 0.24);
      g.gain.exponentialRampToValueAtTime(0.0004, t0 + n.dur);
      osc.connect(g);
      g.connect(outBus);
      osc.start(t0);
      osc.stop(t0 + n.dur + 0.015);
    });
  }

  /**
   * Coaxar sutil e orgânico de sapo quando próximo ao riacho/lagoa.
   */
  playFrogCroak(pan = 0, proximity01 = 0.55) {
    if (!this.initialized || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this._lastCroakTime < 0.75) return;
    this._lastCroakTime = now;

    const p = Math.max(0.08, Math.min(1, proximity01));
    const baseFreq = 195 + Math.random() * 55;

    [0, 0.18].forEach((offset, idx) => {
      const t0 = now + offset;
      const dur = idx === 0 ? 0.12 : 0.15;

      const carrier = this.ctx.createOscillator();
      carrier.type = 'sawtooth';
      carrier.frequency.setValueAtTime(baseFreq * (idx === 0 ? 0.94 : 1.04), t0);
      carrier.frequency.exponentialRampToValueAtTime(baseFreq * 1.24, t0 + dur * 0.75);

      // Modulação rápida de papo ("ribbit")
      const mod = this.ctx.createOscillator();
      mod.type = 'sine';
      mod.frequency.value = 34;
      const modGain = this.ctx.createGain();
      modGain.gain.value = 0.018 * p;

      const flt = this.ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.value = 460;
      flt.Q.value = 3.2;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0005, t0);
      g.gain.linearRampToValueAtTime(0.026 * p, t0 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);

      mod.connect(modGain);
      modGain.connect(g.gain);
      carrier.connect(flt);
      flt.connect(g);
      this._connectStereo(g, pan, this.masterGain);

      carrier.start(t0);
      mod.start(t0);
      carrier.stop(t0 + dur + 0.01);
      mod.stop(t0 + dur + 0.01);
    });
  }

  /**
   * Acorde harmônico luminoso estilo Sky ao tocar o Altar Antigo da Floresta.
   */
  playAltarResonance() {
    if (!this.initialized || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Acorde aberto em Sol Maior com 9ª adicionada (G4, B4, D5, A5, D6)
    const notes = [392.0, 493.88, 587.33, 880.0, 1174.66];
    notes.forEach((freq, idx) => {
      const t0 = now + idx * 0.065;
      const osc = this.ctx.createOscillator();
      const sub = this.ctx.createOscillator();
      const g = this.ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq * 0.996, t0);
      osc.frequency.exponentialRampToValueAtTime(freq, t0 + 0.28);

      sub.type = 'triangle';
      sub.frequency.value = freq * 0.5;

      const subG = this.ctx.createGain();
      subG.gain.value = 0.25;

      g.gain.setValueAtTime(0.0004, t0);
      g.gain.linearRampToValueAtTime(0.068 / (idx * 0.28 + 1), t0 + 0.14);
      g.gain.exponentialRampToValueAtTime(0.0005, t0 + 2.35);

      osc.connect(g);
      sub.connect(subG);
      subG.connect(g);
      g.connect(this.masterGain);

      osc.start(t0);
      sub.start(t0);
      osc.stop(t0 + 2.4);
      sub.stop(t0 + 2.4);
    });
  }

  /**
   * Abertura pesada das portas duplas acolchoadas de cinema + acorde cinematográfico quente.
   */
  playCinemaDoorsOpen() {
    if (!this.initialized || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;

    // 1. Destravamento metálico das barras/dobradiças duplas ("clack-thump")
    const latch = this.ctx.createOscillator();
    const lg = this.ctx.createGain();
    latch.type = 'triangle';
    latch.frequency.setValueAtTime(185, now);
    latch.frequency.exponentialRampToValueAtTime(64, now + 0.11);
    lg.gain.setValueAtTime(0.095, now);
    lg.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    latch.connect(lg);
    lg.connect(this.masterGain);
    latch.start(now);
    latch.stop(now + 0.13);

    // 2. Sopro hidráulico suave das duas folhas pesadas abrindo
    const dur = 0.62;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      ch[i] = (Math.random() * 2 - 1) * Math.sin(t * Math.PI);
    }
    const airSrc = this.ctx.createBufferSource();
    airSrc.buffer = buf;
    const airFlt = this.ctx.createBiquadFilter();
    airFlt.type = 'lowpass';
    airFlt.frequency.setValueAtTime(240, now + 0.05);
    airFlt.frequency.exponentialRampToValueAtTime(520, now + 0.35);
    const airG = this.ctx.createGain();
    airG.gain.setValueAtTime(0.055, now + 0.05);
    airG.gain.exponentialRampToValueAtTime(0.0008, now + dur);
    airSrc.connect(airFlt);
    airFlt.connect(airG);
    airG.connect(this.masterGain);
    airSrc.start(now + 0.05);

    // 3. Toque cinematográfico aveludado e nostálgico (Fmaj7 quente)
    [174.61, 261.63, 329.63, 440.0, 523.25].forEach((freq, idx) => {
      const t0 = now + 0.14 + idx * 0.055;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = idx < 2 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq * 0.992, t0);
      osc.frequency.exponentialRampToValueAtTime(freq, t0 + 0.25);
      g.gain.setValueAtTime(0.0004, t0);
      g.gain.linearRampToValueAtTime(0.052 / (idx * 0.22 + 1), t0 + 0.18);
      g.gain.exponentialRampToValueAtTime(0.0006, t0 + 1.75);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + 1.8);
    });
  }

  /**
   * Sopro ascendente etéreo quando o vento do precipício ergue o jogador de volta ao mirante.
   */
  playWindUpdraft() {
    if (!this.initialized || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this._lastUpdraftTime < 1.1) return;
    this._lastUpdraftTime = now;

    const dur = 0.85;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      ch[i] = (Math.random() * 2 - 1) * Math.sin(t * Math.PI);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(320, now);
    flt.frequency.exponentialRampToValueAtTime(1050, now + dur * 0.75);
    flt.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.075, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + dur);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.masterGain);
    src.start(now);

    [587.33, 880.0].forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const og = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f * 0.92, now + idx * 0.08);
      osc.frequency.exponentialRampToValueAtTime(f * 1.06, now + 0.55);
      og.gain.setValueAtTime(0.026, now + idx * 0.08);
      og.gain.exponentialRampToValueAtTime(0.0005, now + 0.65);
      osc.connect(og);
      og.connect(this.masterGain);
      osc.start(now + idx * 0.08);
      osc.stop(now + 0.7);
    });
  }
}
