export class AudioManager {
  public muted = false;

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private bathGain: GainNode | null = null;
  private bathSource: AudioBufferSourceNode | null = null;
  private bathActive = false;

  unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.35;
      this.masterGain.connect(this.ctx.destination);

      // Engine synthesizer
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;

      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 220;

      this.engineOsc1 = this.ctx.createOscillator();
      this.engineOsc1.type = 'sawtooth';
      this.engineOsc1.frequency.value = 48;

      this.engineOsc2 = this.ctx.createOscillator();
      this.engineOsc2.type = 'triangle';
      this.engineOsc2.frequency.value = 96;

      this.engineOsc1.connect(this.engineFilter);
      this.engineOsc2.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);
      this.engineOsc1.start();
      this.engineOsc2.start();

      // Prebuild 0.15s white noise buffer for snow footsteps
      const sampleRate = this.ctx.sampleRate;
      const len = Math.floor(sampleRate * 0.12);
      this.noiseBuffer = this.ctx.createBuffer(1, len, sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.35));
      }
    }

    if (this.ctx?.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.35, this.ctx.currentTime, 0.05);
    }
  }

  updateEngine(active: boolean, speedKmh: number, throttleNorm: number): void {
    if (!this.ctx || !this.engineGain || !this.engineOsc1 || !this.engineOsc2 || !this.engineFilter) return;
    const now = this.ctx.currentTime;
    if (!active || this.muted) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    const rpmRatio = Math.min(1, speedKmh / 95 + throttleNorm * 0.28);
    const baseFreq = 44 + rpmRatio * 88;
    this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.06);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * 1.98, now, 0.06);
    this.engineFilter.frequency.setTargetAtTime(190 + rpmRatio * 520, now, 0.06);
    this.engineGain.gain.setTargetAtTime(0.1 + throttleNorm * 0.09, now, 0.06);
  }

  playFootstep(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1400 + Math.random() * 600;
    filter.Q.value = 1.6;

    const gain = this.ctx.createGain();
    gain.gain.value = 0.22;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start();
  }

  playHorn(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    this.unlock();
    const now = this.ctx.currentTime;
    for (const freq of [340, 425]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.27);
    }
  }

  playChime(kind: 'start' | 'cash' | 'house' | 'bath'): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes =
      kind === 'start'
        ? [523.25, 659.25]
        : kind === 'cash'
          ? [587.33, 783.99, 1046.5]
          : kind === 'bath'
            ? [440, 554.37, 659.25, 880]
            : [523.25, 659.25, 783.99, 1046.5, 1318.5];

    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t0 = now + idx * 0.075;
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.24, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.24);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.25);
    });
  }

  /** 开关浴池舒缓水声/蒸汽白噪音。 */
  setBathAmbient(active: boolean): void {
    if (this.bathActive === active) return;
    this.bathActive = active;
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    if (active && !this.bathSource) {
      const sampleRate = this.ctx.sampleRate;
      const len = sampleRate * 2;
      const buf = this.ctx.createBuffer(1, len, sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.04 * white) / 1.04;
        data[i] = last * 3.2;
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 460;
      filter.Q.value = 0.7;

      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      src.start();
      this.bathSource = src;
      this.bathGain = gain;
    }

    if (this.bathGain) {
      this.bathGain.gain.setTargetAtTime(active && !this.muted ? 0.16 : 0, now, 0.35);
    }
  }

  dispose(): void {
    try {
      this.bathSource?.stop();
    } catch {
      // ignore
    }
    this.bathSource = null;
    this.bathGain = null;
    void this.ctx?.close();
    this.ctx = null;
  }
}
