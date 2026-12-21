/**
 * Detector de Tonalidade Vocal em Tempo Real (Web Audio API + Algoritmo YIN CMNDF)
 * - Escuta o microfone (quando autorizado pelo jogador) sem enviar áudio a nenhum servidor.
 * - Identifica as 12 notas cromáticas da voz humana / assobio (Dó, Dó#, Ré, Ré#, Mi, Fá, Fá#,
 *   Sol, Sol#, Lá, Lá#, Si) independente da oitava (voz grave, média, aguda ou falsete).
 * - Mapeia cada semitom para uma cor gemológica luminosa dedicada para ressoar nos cristais!
 */

export const CHROMATIC_NOTES = [
  { index: 0, solfege: 'Dó', code: 'C', sharp: false, color: '#ff3b5c', emissive: '#c91236' },
  { index: 1, solfege: 'Dó#', code: 'C#', sharp: true, color: '#ff6d2e', emissive: '#c93c06' },
  { index: 2, solfege: 'Ré', code: 'D', sharp: false, color: '#ffab26', emissive: '#c77204' },
  { index: 3, solfege: 'Ré#', code: 'D#', sharp: true, color: '#ffe838', emissive: '#baa006' },
  { index: 4, solfege: 'Mi', code: 'E', sharp: false, color: '#8cff3d', emissive: '#4ab508' },
  { index: 5, solfege: 'Fá', code: 'F', sharp: false, color: '#1ef07c', emissive: '#07a64a' },
  { index: 6, solfege: 'Fá#', code: 'F#', sharp: true, color: '#1cf2cb', emissive: '#06a385' },
  { index: 7, solfege: 'Sol', code: 'G', sharp: false, color: '#2ee6ff', emissive: '#0992c4' },
  { index: 8, solfege: 'Sol#', code: 'G#', sharp: true, color: '#2e82ff', emissive: '#0c4cc2' },
  { index: 9, solfege: 'Lá', code: 'A', sharp: false, color: '#6654ff', emissive: '#3422bd' },
  { index: 10, solfege: 'Lá#', code: 'A#', sharp: true, color: '#b34cff', emissive: '#7614c4' },
  { index: 11, solfege: 'Si', code: 'B', sharp: false, color: '#ff47ba', emissive: '#c2107c' },
];

/**
 * Converte uma frequência fundamental em Hz (ex.: 440 Hz -> Lá4, 261.63 Hz -> Dó4)
 * para a nota cromática correspondente (0..11) + oitava + desvio em cents.
 */
export function frequencyToMusicalNote(freqHz) {
  if (!Number.isFinite(freqHz) || freqHz < 65 || freqHz > 1350) return null;

  const midiFloat = 12 * Math.log2(freqHz / 440.0) + 69.0;
  const midiNearest = Math.round(midiFloat);
  const centsOff = Math.round((midiFloat - midiNearest) * 100);
  const noteIndex = ((midiNearest % 12) + 12) % 12;
  const octave = Math.floor(midiNearest / 12) - 1;
  const spec = CHROMATIC_NOTES[noteIndex];

  return {
    ...spec,
    octave,
    midi: midiNearest,
    frequency: freqHz,
    cents: centsOff,
    label: `${spec.solfege} (${spec.code}${octave})`,
  };
}

/**
 * Algoritmo YIN (Cumulative Mean Normalized Difference Function) com interpolação parabólica
 * para extrair a frequência fundamental exata da voz sem erros de oitava.
 */
export function detectPitchYIN(buffer, sampleRate = 48000, rmsGate = 0.012) {
  const n = buffer.length;
  if (n < 512) return null;

  // 1. Energia RMS (ignora silêncio ou ruído ambiente fraco)
  let sumSq = 0;
  let mean = 0;
  for (let i = 0; i < n; i++) {
    mean += buffer[i];
  }
  mean /= n;

  for (let i = 0; i < n; i++) {
    const v = buffer[i] - mean;
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / n);
  if (rms < rmsGate) return null;

  // Faixa vocal humana + assobio confortável: ~75 Hz (Ré2) até ~1100 Hz (Dó#6)
  const minLag = Math.max(8, Math.floor(sampleRate / 1120));
  const maxLag = Math.min(Math.floor(n * 0.5), Math.ceil(sampleRate / 74));
  const windowSize = Math.min(640, n - maxLag - 1);
  if (windowSize < 128 || maxLag <= minLag) return null;

  const yin = new Float32Array(maxLag + 1);
  yin[0] = 1.0;

  let runningSum = 0;
  for (let tau = 1; tau <= maxLag; tau++) {
    let diffSum = 0;
    for (let i = 0; i < windowSize; i++) {
      const delta = buffer[i] - buffer[i + tau];
      diffSum += delta * delta;
    }
    runningSum += diffSum;
    yin[tau] = runningSum > 1e-12 ? (diffSum * tau) / runningSum : 1.0;
  }

  // Busca o primeiro vale claro abaixo do limiar YIN (evita harmônicos superiores/inferiores)
  const threshold = 0.18;
  let bestTau = -1;

  for (let tau = minLag; tau <= maxLag - 1; tau++) {
    if (yin[tau] < threshold) {
      while (tau + 1 <= maxLag - 1 && yin[tau + 1] < yin[tau]) {
        tau++;
      }
      bestTau = tau;
      break;
    }
  }

  // Fallback para o mínimo global caso a voz seja muito soprosa, exigindo confiança mínima
  if (bestTau === -1) {
    let minVal = 1.0;
    for (let tau = minLag; tau <= maxLag - 1; tau++) {
      if (yin[tau] < minVal) {
        minVal = yin[tau];
        bestTau = tau;
      }
    }
    if (minVal > 0.30) return null;
  }

  const clarity = 1.0 - yin[bestTau];
  if (clarity < 0.68) return null;

  // Interpolação parabólica sub-amostra para precisão fina de semitom
  let refinedTau = bestTau;
  if (bestTau > 1 && bestTau < maxLag) {
    const s0 = yin[bestTau - 1];
    const s1 = yin[bestTau];
    const s2 = yin[bestTau + 1];
    const denom = 2 * (2 * s1 - s2 - s0);
    if (Math.abs(denom) > 1e-8) {
      refinedTau = bestTau + (s2 - s0) / denom;
    }
  }

  const freq = sampleRate / refinedTau;
  const note = frequencyToMusicalNote(freq);
  if (!note) return null;

  return {
    ...note,
    rms,
    clarity,
    volume01: Math.min(1, Math.max(0, (rms - rmsGate) / 0.12)),
  };
}

export class VoicePitchDetector {
  constructor(options = {}) {
    this.onNoteChange = options.onNoteChange || null;
    this.onStateChange = options.onStateChange || null;

    this.active = false;
    this.starting = false;
    this.supported =
      typeof window !== 'undefined' &&
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia);

    this.audioCtx = null;
    this.stream = null;
    this.sourceNode = null;
    this.analyser = null;
    this.timeBuffer = null;

    this.currentNote = null;
    this._recentNotes = [];
    this._frameToggle = 0;
    this._silenceTimer = 0;
  }

  async start() {
    if (this.active || this.starting || !this.supported) return this.active;
    this.starting = true;

    try {
      let stream;
      try {
        // Desativa filtros agressivos de chamada telefônica para captar notas cantadas sustentadas com pureza
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
          video: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      }

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new AudioCtx();
      if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume().catch(() => {});
      }

      this.stream = stream;
      this.sourceNode = this.audioCtx.createMediaStreamSource(stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.0;
      // Conecta apenas ao AnalyserNode (NUNCA ao destination, evitando microfonia!)
      this.sourceNode.connect(this.analyser);

      this.timeBuffer = new Float32Array(this.analyser.fftSize);
      this.active = true;
      this.starting = false;
      this.onStateChange?.(true);
      return true;
    } catch (err) {
      console.warn('[VoicePitchDetector] Microfone não autorizado ou indisponível:', err?.message || err);
      this.starting = false;
      this.active = false;
      this.onStateChange?.(false);
      return false;
    }
  }

  stop() {
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // ignore
      }
      this.sourceNode = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.analyser = null;
    this.timeBuffer = null;
    this.currentNote = null;
    this._recentNotes.length = 0;

    if (this.active) {
      this.active = false;
      this.onStateChange?.(false);
      this.onNoteChange?.(null);
    }
  }

  async toggle() {
    if (this.active) {
      this.stop();
      return false;
    }
    return this.start();
  }

  update(dt) {
    if (!this.active || !this.analyser || !this.timeBuffer || !this.audioCtx) return null;

    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
      return this.currentNote;
    }

    // Executa YIN a ~30Hz (a cada 2 frames) para custo de CPU quase zero no mobile
    this._frameToggle = (this._frameToggle + 1) % 2;
    if (this._frameToggle !== 0) return this.currentNote;

    this.analyser.getFloatTimeDomainData(this.timeBuffer);
    const detected = detectPitchYIN(this.timeBuffer, this.audioCtx.sampleRate);

    if (detected) {
      this._silenceTimer = 0;
      this._recentNotes.push(detected.index);
      if (this._recentNotes.length > 5) {
        this._recentNotes.shift();
      }

      // Filtro de estabilidade por maioria nas últimas janelas (~80ms) para evitar oscilação de vibrato
      const counts = new Int8Array(12);
      let winnerIdx = detected.index;
      let winnerCount = 0;
      for (let i = 0; i < this._recentNotes.length; i++) {
        const ni = this._recentNotes[i];
        counts[ni]++;
        if (counts[ni] >= winnerCount) {
          winnerCount = counts[ni];
          winnerIdx = ni;
        }
      }

      const spec = CHROMATIC_NOTES[winnerIdx];
      const prevIdx = this.currentNote?.index ?? -1;
      this.currentNote = {
        ...detected,
        index: spec.index,
        solfege: spec.solfege,
        code: spec.code,
        sharp: spec.sharp,
        color: spec.color,
        emissive: spec.emissive,
      };

      if (prevIdx !== winnerIdx) {
        this.onNoteChange?.(this.currentNote);
      }
    } else {
      this._silenceTimer += dt * 2;
      if (this._silenceTimer > 0.45 && this.currentNote !== null) {
        this._recentNotes.length = 0;
        this.currentNote = null;
        this.onNoteChange?.(null);
      }
    }

    return this.currentNote;
  }
}
