/** 연출의 시간. 느린 화면, 건너뛰기, 애니메이션 줄이기를 한곳에서 다룬다. */
export type Ease = (t: number) => number;
export const ease = {
  linear: (t: number) => t,
  in: (t: number) => t * t * t,
  out: (t: number) => 1 - (1 - t) ** 3,
  inOut: (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2),
  back: (t: number) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2,
  bounce: (t: number) => {
    const n = 7.5625, d = 2.75;
    if (t < 1 / d) return n * t * t;
    if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
    if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
    return n * (t -= 2.625 / d) * t + 0.984375;
  },
};
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));

interface Tween { t: number; dur: number; step: (k: number) => void; done: () => void; real: boolean }

export class Time {
  now = 0;
  /** 1보다 작으면 느린 화면 */
  scale = 1;
  /** 연출 전체의 빠르기 (짧은 연출은 1보다 크다) */
  rate = 1;
  private tweens = new Set<Tween>();
  private rushing = false;

  get busy() { return this.tweens.size > 0; }

  /** real이면 느린 화면의 영향을 받지 않는다 (카메라, 글자) */
  run(dur: number, step: (k: number) => void, e: Ease = ease.inOut, real = false): Promise<void> {
    if (this.rushing || dur <= 0) { step(1); return Promise.resolve(); }
    step(e(0));
    return new Promise((done) => this.tweens.add({ t: 0, dur, step: (k) => step(e(k)), done, real }));
  }
  wait(dur: number, real = false) { return this.run(dur, () => {}, ease.linear, real); }

  tick(raw: number) {
    const dt = raw * this.rate;
    this.now += dt * this.scale;
    for (const w of [...this.tweens]) {
      w.t += w.real ? dt : dt * this.scale;
      const k = clamp(w.t / w.dur);
      w.step(k);
      if (k >= 1) { this.tweens.delete(w); w.done(); }
    }
  }
  /** 지금 연출을 끝까지 건너뛴다. calm()을 부를 때까지 새 연출도 바로 끝난다. */
  rush() {
    this.rushing = true;
    this.scale = 1;
    for (const w of [...this.tweens]) { this.tweens.delete(w); w.step(1); w.done(); }
  }
  calm() { this.rushing = false; this.scale = 1; }
  get skipping() { return this.rushing; }
}
