// Tiny synthesised sound engine (Web Audio) – no audio files needed.
export class Sfx {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  volume = 0.6;
  private noiseBuf: AudioBuffer | null = null;
  private rainNode: { src: AudioBufferSourceNode; gain: GainNode } | null = null;

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 2;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch { this.ctx = null; }
  }
  setVolume(v: number) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }
  private env(g: GainNode, t: number, a: number, peak: number, dec: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
  }
  tone(freq: number, dur: number, type: OscillatorType = 'square', vol = 0.1, slide = 0) {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
    this.env(g, t, 0.005, vol, dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  noise(dur: number, vol: number, filterFreq: number, type: BiquadFilterType = 'lowpass', q = 1, delay = 0) {
    if (!this.ctx || !this.master || !this.noiseBuf) return;
    const t = this.ctx.currentTime + delay;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = filterFreq;
    f.Q.value = q;
    const g = this.ctx.createGain();
    this.env(g, t, 0.004, vol, dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random());
    s.stop(t + dur + 0.1);
  }
  swing() { this.noise(0.18, 0.25, 1800, 'bandpass', 0.8); }
  hit() { this.noise(0.12, 0.4, 600); this.tone(140, 0.12, 'triangle', 0.15, -60); }
  shoot() { this.noise(0.35, 0.9, 900); this.tone(90, 0.25, 'sawtooth', 0.25, -50); this.noise(0.08, 0.5, 4000, 'highpass'); }
  click() { this.tone(1800, 0.03, 'square', 0.05); }
  reload() { this.click(); setTimeout(() => this.tone(600, 0.05, 'square', 0.06), 350); setTimeout(() => { this.click(); this.tone(900, 0.06, 'square', 0.05); }, 900); }
  empty() { this.tone(2200, 0.02, 'square', 0.04); }
  dig(hard: boolean) { this.noise(0.08, 0.22, hard ? 2400 : 700, 'bandpass', 1.4); }
  breakBlock() { this.noise(0.2, 0.35, 1200, 'bandpass', 0.7); }
  place() { this.noise(0.07, 0.3, 500); this.tone(220, 0.06, 'triangle', 0.08); }
  squish() { this.tone(300, 0.15, 'sine', 0.2, -200); this.noise(0.12, 0.15, 500); }
  pop() { this.tone(520, 0.1, 'sine', 0.2, 600); this.noise(0.15, 0.2, 2000, 'bandpass'); }
  coin() { this.tone(1320, 0.07, 'square', 0.06); setTimeout(() => this.tone(1760, 0.12, 'square', 0.06), 70); }
  hurt() { this.tone(180, 0.2, 'sawtooth', 0.18, -90); }
  eat() { for (let i = 0; i < 3; i++) setTimeout(() => this.noise(0.06, 0.25, 900 + i * 200, 'bandpass', 2), i * 110); }
  quest() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.tone(f, 0.18, 'triangle', 0.12), i * 110)); }
  ui() { this.tone(880, 0.04, 'triangle', 0.06); }
  step(soft: boolean) { this.noise(0.05, soft ? 0.05 : 0.08, soft ? 500 : 1100, 'bandpass', 1.2); }
  splash() { this.noise(0.3, 0.3, 1200, 'bandpass', 0.5); }
  thunder(dist: number) {
    const delay = Math.min(2.5, dist / 120);
    this.noise(2.6, 0.9 * Math.max(0.3, 1 - dist / 200), 180, 'lowpass', 0.5, delay);
    this.noise(1.2, 0.5, 600, 'lowpass', 0.5, delay);
  }
  block() { this.tone(820, 0.12, 'square', 0.07, -300); this.noise(0.08, 0.12, 3200, 'bandpass', 3); }
  drink() { for (let i = 0; i < 3; i++) setTimeout(() => this.tone(300 + i * 90, 0.08, 'sine', 0.06, 120), i * 110); }
  roar() { this.tone(70, 1.4, 'sawtooth', 0.16, -30); this.noise(1.2, 0.18, 400); }
  victory() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => setTimeout(() => this.tone(f, 0.25, 'triangle', 0.08), i * 160)); }
  door() { this.noise(0.9, 0.12, 300); this.tone(110, 0.6, 'square', 0.03, -40); }
  voice(pitch: number) { this.tone(pitch * (0.85 + Math.random() * 0.3), 0.05, 'square', 0.035); }
  rain(amount: number) {
    if (!this.ctx || !this.master || !this.noiseBuf) return;
    if (!this.rainNode) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 1400;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      src.connect(f).connect(gain).connect(this.master);
      src.start();
      this.rainNode = { src, gain };
    }
    this.rainNode.gain.gain.setTargetAtTime(Math.min(0.35, amount * 0.22), this.ctx.currentTime, 0.5);
  }
}
export const sfx = new Sfx();
