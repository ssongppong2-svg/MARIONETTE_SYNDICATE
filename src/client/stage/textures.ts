/** 외부 그림 없이 캔버스로 만드는 바닥과 나무, 천의 질감 */
import * as T from 'three';

export function rng(seed: number) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
type Ctx = CanvasRenderingContext2D;
export function canvas(w: number, h: number, draw: (x: Ctx, w: number, h: number) => void) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d', { willReadFrequently: false })!, w, h);
  return c;
}
export function texture(c: HTMLCanvasElement, srgb = true, repeat = true) {
  const t = new T.CanvasTexture(c);
  if (srgb) t.colorSpace = T.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = T.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
/** 이어 붙여도 이음매가 없게, 가장자리를 넘는 것은 반대편에도 그린다 */
function wrap(x: Ctx, n: number, px: number, py: number, reach: number, draw: () => void) {
  for (const dx of [-n, 0, n]) for (const dy of [-n, 0, n]) {
    if (px + dx < -reach || px + dx > n + reach || py + dy < -reach || py + dy > n + reach) continue;
    x.save(); x.translate(px + dx, py + dy); draw(); x.restore();
  }
}
function blots(x: Ctx, n: number, r: () => number, count: number, size: [number, number], colors: string[], alpha: [number, number]) {
  for (let i = 0; i < count; i++) {
    const s = size[0] + r() * (size[1] - size[0]), a = alpha[0] + r() * (alpha[1] - alpha[0]), c = colors[Math.floor(r() * colors.length)], k = 0.5 + r() * 0.5, rot = r() * 3;
    wrap(x, n, r() * n, r() * n, s, () => {
      const g = x.createRadialGradient(0, 0, 0, 0, 0, s);
      g.addColorStop(0, c); g.addColorStop(1, 'transparent');
      x.globalAlpha = a; x.rotate(rot); x.scale(1, k); x.fillStyle = g; x.fillRect(-s, -s, s * 2, s * 2);
    });
  }
}
function vein(x: Ctx, n: number, r: () => number, color: string, width: number, alpha: number, len = 26) {
  let a = r() * 6.28; const pts: [number, number][] = [[0, 0]];
  for (let i = 0; i < len; i++) { a += (r() - 0.5) * 1.1; const p = pts.at(-1)!; pts.push([p[0] + Math.cos(a) * n * 0.022, p[1] + Math.sin(a) * n * 0.022]); }
  wrap(x, n, r() * n, r() * n, n * 0.6, () => {
    x.globalAlpha = alpha; x.strokeStyle = color; x.lineWidth = width; x.lineCap = 'round'; x.beginPath();
    pts.forEach((p, i) => (i ? x.lineTo(...p) : x.moveTo(...p))); x.stroke();
  });
}

export function marble(base: string, shades: string[], veins: string[], seed: number, n = 1024) {
  const r = rng(seed);
  return canvas(n, n, (x) => {
    x.fillStyle = base; x.fillRect(0, 0, n, n);
    blots(x, n, r, 90, [n * 0.05, n * 0.26], shades, [0.1, 0.42]);
    for (let i = 0; i < 34; i++) vein(x, n, r, veins[i % veins.length], 0.6 + r() * 3.2, 0.12 + r() * 0.4);
    for (let i = 0; i < 40; i++) vein(x, n, r, veins[0], 0.5, 0.2, 12);
  });
}
export function stone(base: string, shades: string[], seed: number, n = 1024) {
  const r = rng(seed);
  return canvas(n, n, (x) => {
    x.fillStyle = base; x.fillRect(0, 0, n, n);
    blots(x, n, r, 160, [n * 0.02, n * 0.16], shades, [0.1, 0.4]);
    for (let i = 0; i < 9000; i++) { x.globalAlpha = 0.08 + r() * 0.24; x.fillStyle = r() < 0.55 ? '#000' : '#e8dcc0'; const s = 0.6 + r() * 2.6; x.fillRect(r() * n, r() * n, s, s); }
    for (let i = 0; i < 22; i++) vein(x, n, r, '#0a0a0c', 0.8 + r() * 1.5, 0.35, 16);
  });
}
export function planks(base: string, seed: number, n = 1024) {
  const r = rng(seed);
  return canvas(n, n, (x) => {
    x.fillStyle = base; x.fillRect(0, 0, n, n);
    const rows = 8, h = n / rows;
    for (let i = 0; i < rows; i++) {
      x.globalAlpha = 0.28 * r(); x.fillStyle = r() < 0.5 ? '#000' : '#c09a62'; x.fillRect(0, i * h, n, h);
      for (let k = 0; k < 34; k++) {
        const y = i * h + r() * h, amp = r() * 5, f = (1 + Math.floor(r() * 3)) * 6.283 / n, ph = r() * 6;
        x.globalAlpha = 0.06 + r() * 0.26; x.strokeStyle = r() < 0.72 ? '#160c05' : '#d8b47c'; x.lineWidth = 0.5 + r() * 1.8; x.beginPath();
        for (let q = 0; q <= n; q += 16) x[q ? 'lineTo' : 'moveTo'](q, y + Math.sin(q * f + ph) * amp); x.stroke();
      }
      x.globalAlpha = 0.85; x.fillStyle = '#0a0603'; x.fillRect(0, i * h, n, 2.5);
    }
  });
}
/** 밝기로 높낮이를 만든다 */
export const relief = (c: HTMLCanvasElement) => texture(canvas(c.width, c.height, (x) => { x.filter = 'grayscale(1) contrast(1.5)'; x.drawImage(c, 0, 0); }), false);

/** 핏자국 네 가지를 한 장에 */
export function bloodAtlas() {
  const r = rng(77);
  return texture(canvas(1024, 1024, (x) => {
    for (let i = 0; i < 4; i++) {
      const cx = (i % 2) * 512 + 256, cy = Math.floor(i / 2) * 512 + 256;
      x.save(); x.beginPath(); x.rect(cx - 256, cy - 256, 512, 512); x.clip();
      x.fillStyle = '#fff';
      for (let k = 0; k < 34; k++) { const a = r() * 6.28, d = r() ** 1.6 * 100; x.beginPath(); x.ellipse(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 20 + r() * 44, 16 + r() * 36, a, 0, 7); x.fill(); }
      for (let k = 0; k < 26; k++) {
        const a = r() * 6.28, d = 110 + r() * 110, s = 2 + r() * 11 * (1 - (d - 110) / 160);
        x.beginPath(); x.ellipse(cx + Math.cos(a) * d, cy + Math.sin(a) * d, s * 2.2, s, a, 0, 7); x.fill();
        x.lineWidth = s * 0.8; x.strokeStyle = '#fff'; x.beginPath(); x.moveTo(cx + Math.cos(a) * 60, cy + Math.sin(a) * 60); x.lineTo(cx + Math.cos(a) * d * 0.86, cy + Math.sin(a) * d * 0.86); if (r() < 0.6) x.stroke();
      }
      x.restore();
    }
  }), true, false);
}
