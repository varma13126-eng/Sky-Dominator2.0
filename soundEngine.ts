export class SoundEngine {
  private ctx: AudioContext | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private noiseNode: AudioBufferSourceNode | null = null;
  private muted = false;
  private started = false;
  private lastLockBeep = 0;
  private lastWarningBeep = 0;

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (this.engineGain && this.ctx) {
      this.engineGain.gain.setTargetAtTime(muted ? 0 : 0.08, this.ctx.currentTime, 0.08);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public unlock() {
    if (this.started) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.started = true;

      // Jet turbine ambient bed (filtered noise + low turbine hum)
      const bufferSize = this.ctx.sampleRate * 2;
      const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      const noise = this.ctx.createBufferSource();
      noise.buffer = noiseBuffer;
      noise.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 320;
      filter.Q.value = 0.9;

      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 95;

      const oscGain = this.ctx.createGain();
      oscGain.gain.value = 0.18;

      const masterEngine = this.ctx.createGain();
      masterEngine.gain.value = this.muted ? 0 : 0.06;

      noise.connect(filter);
      filter.connect(masterEngine);
      osc.connect(oscGain);
      oscGain.connect(masterEngine);
      masterEngine.connect(this.ctx.destination);

      noise.start();
      osc.start();

      this.noiseNode = noise;
      this.engineFilter = filter;
      this.engineOsc = osc;
      this.engineGain = masterEngine;
    } catch {
      // Audio blocked or unavailable
    }
  }

  public updateEngine(throttle01: number, inFlight: boolean) {
    if (!this.ctx || !this.engineGain || !this.engineFilter || !this.engineOsc) return;
    const now = this.ctx.currentTime;
    if (this.muted || !inFlight) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.12);
      return;
    }
    const targetVol = 0.045 + throttle01 * 0.075;
    const targetFreq = 260 + throttle01 * 560;
    const targetPitch = 82 + throttle01 * 90;
    this.engineGain.gain.setTargetAtTime(targetVol, now, 0.1);
    this.engineFilter.frequency.setTargetAtTime(targetFreq, now, 0.1);
    this.engineOsc.frequency.setTargetAtTime(targetPitch, now, 0.1);
  }

  public playGunShot() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240 + Math.random() * 40, now);
    osc.frequency.exponentialRampToValueAtTime(55, now + 0.06);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  public playMissileLaunch(isSpecial: boolean) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const duration = isSpecial ? 0.85 : 0.45;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(isSpecial ? 140 : 220, now);
    osc.frequency.exponentialRampToValueAtTime(isSpecial ? 520 : 680, now + duration * 0.4);
    osc.frequency.exponentialRampToValueAtTime(110, now + duration);
    gain.gain.setValueAtTime(isSpecial ? 0.22 : 0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playExplosion(isBig: boolean) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const duration = isBig ? 1.4 : 0.55;

    // Low boom
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isBig ? 95 : 130, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + duration);
    gain.gain.setValueAtTime(isBig ? 0.42 : 0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.05);

    // Filtered noise burst
    const len = Math.floor(this.ctx.sampleRate * duration);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const arr = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      arr[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.35));
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(isBig ? 900 : 1200, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + duration);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(isBig ? 0.35 : 0.18, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.ctx.destination);
    src.start(now);
  }

  public playLockChirp() {
    if (this.muted || !this.ctx) return;
    const t = performance.now();
    if (t - this.lastLockBeep < 550) return;
    this.lastLockBeep = t;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1180, now);
    gain.gain.setValueAtTime(0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  public playMissileWarning() {
    if (this.muted || !this.ctx) return;
    const t = performance.now();
    if (t - this.lastWarningBeep < 650) return;
    this.lastWarningBeep = t;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.setValueAtTime(1320, now + 0.08);
    gain.gain.setValueAtTime(0.065, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playHitConfirm() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.045);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  public dispose() {
    try {
      this.noiseNode?.stop();
      this.engineOsc?.stop();
      this.ctx?.close();
    } catch {
      // Ignore cleanup errors
    }
    this.ctx = null;
    this.started = false;
  }
}
