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
    this.torchEquipped = false;
    this.torchCrackleGain = null;
    this._torchNodes = [];
    this._lastDripTime = 0;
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
}
