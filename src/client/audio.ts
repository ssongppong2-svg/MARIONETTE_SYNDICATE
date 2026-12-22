/** 모든 소리를 코드로 합성한다 (Web Audio). 첫 클릭 전에는 소리를 낼 수 없다. */
type Wave = OscillatorType;

export type Sfx =
  | 'click' | 'hover' | 'pick' | 'hop' | 'draw' | 'slash' | 'thrust' | 'arrow' | 'impact' | 'snap' | 'thud' | 'shears' | 'descend'
  | 'shield' | 'coin' | 'coins' | 'spurn' | 'strings' | 'horn' | 'chain' | 'whisper' | 'truth' | 'bless' | 'card' | 'seal' | 'exposed'
  | 'smoke' | 'poison' | 'bell' | 'turn' | 'crown' | 'curtain' | 'win' | 'lose' | 'error' | 'dread';

export class Sound {
  private ctx: AudioContext | null = null;
  private fx!: GainNode;
  private music!: GainNode;
  private hall!: ConvolverNode;
  private noiseBuf!: AudioBuffer;
  private vol = { sfx: 0.8, music: 0.45 };
  private song = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** 건너뛰는 동안 소리가 한꺼번에 터지지 않게 막는다 */
  muted = () => false;
  private lastAt = new Map<Sfx, number>();

  /** 사용자가 처음 누른 순간 부른다 */
  wake() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    try { this.ctx = new AudioContext(); } catch { return; }
    const c = this.ctx;
    const limit = c.createDynamicsCompressor(); limit.threshold.value = -14; limit.ratio.value = 6; limit.connect(c.destination);
    this.fx = c.createGain(); this.music = c.createGain();
    this.fx.connect(limit); this.music.connect(limit);
    this.noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // 돌로 된 홀의 울림
    const ir = c.createBuffer(2, c.sampleRate * 2.6, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const x = ir.getChannelData(ch); for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * (1 - i / x.length) ** 3.4; }
    this.hall = c.createConvolver(); this.hall.buffer = ir;
    const wet = c.createGain(); wet.gain.value = 0.32; this.hall.connect(wet); wet.connect(limit);
    this.volumes(this.vol.sfx, this.vol.music);
    this.play_music();
    document.addEventListener('visibilitychange', () => { if (document.hidden) void c.suspend(); else void c.resume(); });
  }
  volumes(sfx: number, music: number) {
    this.vol = { sfx, music };
    if (!this.ctx) return;
    this.fx.gain.setTargetAtTime(sfx * 0.9, this.ctx.currentTime, 0.05);
    this.music.gain.setTargetAtTime(music * 0.5, this.ctx.currentTime, 0.2);
  }

  /* ── 재료 ─────────────────────────────────────────── */
  private env(at: number, dur: number, peak: number, attack: number, out: AudioNode, wet: number) {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + attack); g.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(attack + 0.01, dur));
    g.connect(out);
    if (wet > 0) { const s = this.ctx!.createGain(); s.gain.value = wet * (out === this.music ? this.vol.music * 0.5 : this.vol.sfx); g.connect(s); s.connect(this.hall); }
    return g;
  }
  private tone(f: number, dur: number, o: { type?: Wave; peak?: number; to?: number; at?: number; attack?: number; wet?: number; cut?: number; out?: GainNode } = {}) {
    const c = this.ctx!, t = c.currentTime + (o.at ?? 0), v = c.createOscillator();
    v.type = o.type ?? 'sine'; v.frequency.setValueAtTime(f, t); if (o.to) v.frequency.exponentialRampToValueAtTime(o.to, t + dur);
    const g = this.env(t, dur, o.peak ?? 0.2, o.attack ?? 0.004, o.out ?? this.fx, o.wet ?? 0.3);
    if (o.cut) { const l = c.createBiquadFilter(); l.type = 'lowpass'; l.frequency.value = o.cut; v.connect(l); l.connect(g); } else v.connect(g);
    v.start(t); v.stop(t + dur + 0.05);
  }
  private noise(dur: number, o: { peak?: number; from?: number; to?: number; q?: number; type?: BiquadFilterType; at?: number; attack?: number; wet?: number } = {}) {
    const c = this.ctx!, t = c.currentTime + (o.at ?? 0), s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    const f = c.createBiquadFilter(); f.type = o.type ?? 'bandpass'; f.Q.value = o.q ?? 1; f.frequency.setValueAtTime(o.from ?? 1000, t); if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + dur);
    s.connect(f); f.connect(this.env(t, dur, o.peak ?? 0.2, o.attack ?? 0.003, this.fx, o.wet ?? 0.3)); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  /** 쇳소리: 어긋난 배음 */
  private metal(f: number, dur: number, peak: number, at = 0, wet = 0.6) { [1, 2.76, 5.4, 8.93].forEach((k, i) => f * k < 18000 && this.tone(f * k, dur / (1 + i * 0.6), { peak: peak / (1 + i), at, wet })); }
  /** 뜯는 현: 류트 */
  private pluck(f: number, at: number, peak: number, dur = 1.6, out?: GainNode) { this.tone(f, dur, { type: 'triangle', peak, at, wet: 0.7, cut: 1900, out }); this.tone(f * 2.003, dur * 0.5, { type: 'sawtooth', peak: peak * 0.22, at, wet: 0.4, cut: 1500, out }); }

  play(k: Sfx) {
    if (!this.ctx || this.ctx.state !== 'running' || this.vol.sfx <= 0 || this.muted()) return;
    const now = performance.now();
    if (now - (this.lastAt.get(k) ?? 0) < 35) return;
    this.lastAt.set(k, now);
    const r = Math.random();
    switch (k) {
      case 'click': this.tone(420, 0.06, { type: 'triangle', peak: 0.12, to: 260, wet: 0.1 }); this.noise(0.03, { peak: 0.05, from: 3000, wet: 0 }); break;
      case 'hover': this.tone(900, 0.03, { peak: 0.018, wet: 0 }); break;
      case 'pick': this.tone(210, 0.12, { type: 'triangle', peak: 0.2, to: 320 }); this.noise(0.05, { peak: 0.1, from: 1600 }); break;
      case 'hop': this.tone(150 + r * 30, 0.11, { type: 'triangle', peak: 0.32, to: 80, wet: 0.35 }); this.noise(0.06, { peak: 0.2, from: 900 + r * 400, q: 2 }); break;
      case 'draw': this.noise(0.4, { peak: 0.13, from: 2200, to: 6800, q: 5, attack: 0.15 }); break;
      case 'slash': this.noise(0.22, { peak: 0.5, from: 5200, to: 700, q: 1.2, attack: 0.02 }); this.metal(1450, 0.35, 0.05); break;
      case 'thrust': this.noise(0.13, { peak: 0.4, from: 2600, to: 900, q: 1.5 }); break;
      case 'arrow': this.noise(0.55, { peak: 0.2, from: 3000, to: 5600, q: 9, attack: 0.03 }); this.tone(130, 0.2, { type: 'sawtooth', peak: 0.14, to: 90, cut: 900 }); break;
      case 'impact': this.tone(96, 0.55, { peak: 0.75, to: 34, wet: 0.5 }); this.noise(0.16, { peak: 0.5, from: 420, to: 160, type: 'lowpass' }); this.noise(0.3, { peak: 0.16, from: 1800, to: 500, at: 0.03 }); break;
      case 'snap': for (let i = 0; i < 3; i++) { this.tone(1300 + i * 420 + r * 200, 0.24, { type: 'triangle', peak: 0.14, to: 260, at: i * 0.035, wet: 0.8 }); this.noise(0.02, { peak: 0.25, from: 6000, at: i * 0.035, wet: 0.5 }); } break;
      case 'thud': this.tone(120 + r * 60, 0.1, { type: 'triangle', peak: 0.2, to: 60 }); this.noise(0.05, { peak: 0.14, from: 700 + r * 500 }); break;
      case 'descend': for (let i = 0; i < 4; i++) this.metal(300 + r * 40, 0.12, 0.03, i * 0.17, 0.9); this.tone(52, 1.3, { type: 'sawtooth', peak: 0.12, to: 70, attack: 0.6, cut: 260 }); break;
      case 'shears': this.metal(2300, 0.9, 0.16); this.noise(0.11, { peak: 0.5, from: 7000, to: 2600, q: 2 }); this.tone(70, 0.6, { peak: 0.6, to: 32 }); break;
      case 'shield': this.metal(880, 1.6, 0.2); this.metal(1318, 1.3, 0.1, 0.03); this.noise(0.2, { peak: 0.2, from: 4000, to: 9000 }); break;
      case 'coin': this.metal(2600 + r * 900, 0.35, 0.06); break;
      case 'coins': for (let i = 0; i < 9; i++) this.metal(2300 + Math.random() * 1500, 0.3, 0.05, i * 0.055 + Math.random() * 0.03); break;
      case 'spurn': this.noise(0.1, { peak: 0.35, from: 900, to: 300 }); for (let i = 0; i < 11; i++) this.metal(1900 + Math.random() * 1900, 0.25, 0.05, 0.05 + i * 0.045 * (1 + Math.random())); break;
      case 'strings': [293.7, 349.2, 440, 587.3].forEach((f, i) => this.pluck(f, i * 0.09, 0.15, 1.8)); this.noise(0.8, { peak: 0.05, from: 4000, to: 8000, q: 6, attack: 0.3 }); break;
      case 'horn': for (const [f, a] of [[146.8, 0], [220, 0.02], [293.7, 0.22], [440, 0.24]]) this.tone(f, 1.3, { type: 'sawtooth', peak: 0.1, at: a, attack: 0.09, cut: 1300, wet: 0.9 }); break;
      case 'chain': for (let i = 0; i < 8; i++) this.metal(560 + Math.random() * 500, 0.14, 0.09, i * 0.06, 0.4); this.tone(80, 0.3, { peak: 0.35, to: 45, at: 0.42 }); break;
      case 'whisper': for (let i = 0; i < 6; i++) this.noise(0.13, { peak: 0.1, from: 2600 + Math.random() * 2600, q: 4, at: i * 0.12 + Math.random() * 0.04, attack: 0.04, wet: 0.9 }); break;
      case 'truth': this.metal(392, 2.2, 0.16, 0, 0.9); this.tone(98, 1.6, { peak: 0.3, attack: 0.02 }); break;
      case 'bless': [440, 554.4, 659.3, 880].forEach((f, i) => { this.tone(f, 1.9, { peak: 0.07, at: i * 0.08, attack: 0.35, wet: 1 }); this.tone(f * 1.004, 1.9, { peak: 0.05, at: i * 0.08, attack: 0.4, wet: 1 }); }); break;
      case 'card': this.noise(0.16, { peak: 0.22, from: 1500, to: 4800, q: 1.4, attack: 0.03 }); this.tone(330, 0.1, { type: 'triangle', peak: 0.07, at: 0.1 }); break;
      case 'seal': this.tone(110, 0.22, { peak: 0.5, to: 55 }); this.noise(0.1, { peak: 0.2, from: 500, type: 'lowpass' }); break;
      case 'exposed': for (const [i, f] of [233.1, 220, 164.8].entries()) this.tone(f, 1.1, { type: 'sawtooth', peak: 0.13, at: i * 0.2, cut: 1100, wet: 0.8 }); this.tone(55, 1.4, { peak: 0.45 }); break;
      case 'smoke': this.noise(0.55, { peak: 0.26, from: 300, to: 1500, q: 0.7, attack: 0.12 }); break;
      case 'poison': for (let i = 0; i < 6; i++) this.tone(240 + Math.random() * 260, 0.09, { peak: 0.12, to: 640, at: i * 0.1 + Math.random() * 0.05 }); this.tone(116.5, 1.2, { type: 'triangle', peak: 0.16, to: 104 }); break;
      case 'bell': this.metal(174.6, 3.4, 0.3, 0, 0.9); break;
      case 'turn': this.pluck(293.7, 0, 0.16); this.pluck(440, 0.11, 0.16); break;
      case 'crown': this.metal(1174, 1.6, 0.14); this.metal(1568, 1.4, 0.1, 0.12); this.tone(65, 1.2, { peak: 0.5, to: 36 }); break;
      case 'curtain': this.noise(1.7, { peak: 0.2, from: 380, to: 900, q: 0.8, attack: 0.5 }); break;
      case 'win': [293.7, 370, 440, 587.3, 740].forEach((f, i) => { this.pluck(f, i * 0.14, 0.2, 2.4); this.tone(f / 2, 2.4, { type: 'sawtooth', peak: 0.05, at: 0.6, attack: 0.3, cut: 1200, wet: 0.9 }); }); break;
      case 'lose': [293.7, 277.2, 233.1, 146.8].forEach((f, i) => this.pluck(f, i * 0.32, 0.2, 2.4)); this.tone(49, 2.8, { peak: 0.4, attack: 0.4 }); break;
      case 'error': this.tone(150, 0.14, { type: 'square', peak: 0.07, to: 110, cut: 700, wet: 0 }); break;
      case 'dread': this.tone(43.7, 1.8, { type: 'sawtooth', peak: 0.2, attack: 0.5, cut: 240, wet: 0.8 }); this.tone(46.2, 1.8, { type: 'sawtooth', peak: 0.16, attack: 0.6, cut: 240, wet: 0.8 }); break;
    }
  }

  /** 배경음: 라단조의 느린 류트와 낮은 지속음. 같은 악절이 이어지지 않게 섞는다. */
  private play_music() {
    const c = this.ctx!;
    const bars = [[146.8, 220, 293.7, 349.2], [116.5, 174.6, 293.7, 349.2], [98, 196, 293.7, 392], [110, 220, 277.2, 329.6], [130.8, 196, 261.6, 329.6], [116.5, 233.1, 293.7, 440]];
    const loop = () => {
      if (c.state === 'running' && this.vol.music > 0 && !document.hidden) {
        const b = bars[this.song % 4 === 3 ? 3 : Math.floor(Math.random() * bars.length)]; this.song++;
        this.tone(b[0] / 2, 7.5, { type: 'sawtooth', peak: 0.1, attack: 2.2, cut: 230, wet: 0.9, out: this.music });
        this.tone(b[1], 7, { type: 'triangle', peak: 0.035, attack: 2.6, wet: 1, out: this.music });
        [0, 1, 2, 3, 2, 1].forEach((n, i) => { if (i && Math.random() < 0.28) return; this.pluck(b[n], i * 0.82 + Math.random() * 0.03, 0.15 - i * 0.012, 2.6, this.music); });
        if (Math.random() < 0.35) this.pluck(b[3] * 2, 4.1, 0.05, 3, this.music);
      }
      this.timer = setTimeout(loop, 6600);
    };
    if (!this.timer) loop();
  }
}
