/** 카메라: 평소에는 보드를 화면의 빈 자리에 꼭 맞추고, 연출 때는 정해진 자리로 날아간다. */
import * as T from 'three';
import { clamp, ease, lerp, type Ease, type Time } from './time.ts';

export interface Shot { pos: T.Vector3; look: T.Vector3; fov?: number; roll?: number }
interface State { pos: T.Vector3; look: T.Vector3; fov: number; roll: number; sx: number; sy: number }
/** 화면에서 보드가 쓸 수 있는 자리 (CSS 픽셀) */
export interface Safe { left: number; right: number; top: number; bottom: number }

const FOV = 30;
const UP = new T.Vector3(0, 1, 0);
export class Rig {
  readonly camera = new T.PerspectiveCamera(FOV, 1, 0.1, 90);
  private w = 1; private h = 1;
  private safe: Safe = { left: 0, right: 0, top: 0, bottom: 0 };
  private side = 0;
  private yaw = 0; private pitch = 0.92; private zoom = 1;
  private pan = new T.Vector3();
  private cur: State = { pos: new T.Vector3(0, 12, 12), look: new T.Vector3(), fov: FOV, roll: 0, sx: 0, sy: 0 };
  private home: State = { ...this.cur };
  private jolt = 0;
  /** 연출 중에는 사용자가 카메라를 돌릴 수 없다 */
  away = false;
  private flight = 0;
  steady = false;
  dirty = true;

  constructor(private time: Time) {}

  resize(w: number, h: number) { this.w = w; this.h = h; this.camera.aspect = w / h; this.fit(); }
  setSafe(s: Safe) { this.safe = s; this.fit(); }
  setViewer(blue: boolean) { this.side = blue ? 0 : Math.PI; this.reset(); }
  reset() { this.yaw = 0; this.zoom = 1; this.pan.set(0, 0, 0); this.pitch = this.w / this.h < 0.8 ? 1.12 : 0.95; this.fit(); }
  get turned() { return this.yaw !== 0 || this.zoom !== 1; }

  drag(dx: number, dy: number) {
    if (this.away) return;
    this.yaw = clamp(this.yaw - dx * 0.005, -1.1, 1.1);
    this.pitch = clamp(this.pitch + dy * 0.004, 0.4, 1.45);
    this.fit();
  }
  scroll(k: number, at: T.Vector3 | null) {
    if (this.away) return;
    const z = clamp(this.zoom * k, 0.38, 1.15);
    if (at && z < this.zoom) this.pan.lerp(at.setY(0), 0.22);
    this.zoom = z;
    this.pan.multiplyScalar(clamp((1 - z) * 4));
    this.pan.clampLength(0, 5);
    this.fit();
  }

  /** 보드의 네 모서리와 뒷줄 기물의 머리가 모두 보이는 거리를 찾는다. */
  private fit() {
    const { w, h, safe } = this;
    const dir = new T.Vector3(Math.sin(this.yaw + this.side) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw + this.side) * Math.cos(this.pitch));
    const sw = Math.max(80, w - safe.left - safe.right) / w, sh = Math.max(80, h - safe.top - safe.bottom) / h;
    const cam = this.camera.clone(); cam.fov = FOV; cam.aspect = w / h; cam.updateProjectionMatrix();
    const pts: T.Vector3[] = [];
    for (const x of [-5.75, 5.75]) for (const z of [-5.75, 5.75]) pts.push(new T.Vector3(x, 0, z));
    for (const x of [-4.8, 4.8]) for (const z of [-4.6, 4.6]) pts.push(new T.Vector3(x, 1.35, z));
    const v = new T.Vector3();
    const box = (d: number) => {
      cam.position.copy(dir).multiplyScalar(d); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(); cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
      let a = 9, b = -9, c = 9, e = -9;
      for (const p of pts) { v.copy(p).project(cam); a = Math.min(a, v.x); b = Math.max(b, v.x); c = Math.min(c, v.y); e = Math.max(e, v.y); }
      return { x: (a + b) / 2, y: (c + e) / 2, w: (b - a) / 2, h: (e - c) / 2 };
    };
    let near = 8, far = 80;
    for (let i = 0; i < 22; i++) { const m = (near + far) / 2, b = box(m); if (b.w > sw || b.h > sh) near = m; else far = m; }
    const b = box(far);
    this.home = {
      pos: dir.multiplyScalar(far * this.zoom).add(this.pan), look: this.pan.clone(), fov: FOV, roll: 0,
      sx: ((safe.left - safe.right) / w - b.x) * Math.min(1, this.zoom), sy: ((safe.bottom - safe.top) / h - b.y) * Math.min(1, this.zoom),
    };
    if (!this.away && !this.time.busy) this.cur = { ...this.home, pos: this.home.pos.clone(), look: this.home.look.clone() };
    else if (!this.away) this.cur = this.home;
    this.dirty = true;
  }
  /** 평소 자리의 수평 방향 */
  get homeDir() { return this.home.pos.clone().sub(this.home.look).setY(0).normalize(); }

  private fly(goal: () => State, dur: number, e: Ease) {
    const id = ++this.flight;
    const from = { ...this.cur, pos: this.cur.pos.clone(), look: this.cur.look.clone() };
    return this.time.run(dur, (k) => {
      if (id !== this.flight) return;
      const g = goal();
      // 보드를 뚫지 않도록 살짝 떠올라 날아간다
      const pos = from.pos.clone().lerp(g.pos, k); pos.y += Math.sin(k * Math.PI) * Math.min(1.4, from.pos.distanceTo(g.pos) * 0.06);
      this.cur = { pos, look: from.look.clone().lerp(g.look, k), fov: lerp(from.fov, g.fov, k), roll: lerp(from.roll, g.roll, k), sx: lerp(from.sx, g.sx, k), sy: lerp(from.sy, g.sy, k) };
      this.dirty = true;
    }, e, true);
  }
  to(s: Shot, dur: number, e: Ease = ease.inOut) {
    this.away = true;
    // 세로 화면에서는 좌우가 좁으니 더 물러난다
    const back = Math.max(1, 1.15 / this.camera.aspect);
    const pos = s.look.clone().add(s.pos.clone().sub(s.look).multiplyScalar(back));
    const g: State = { pos, look: s.look.clone(), fov: s.fov ?? 34, roll: s.roll ?? 0, sx: 0, sy: 0 };
    return this.fly(() => g, dur, e);
  }
  /** 움직이는 것을 따라가는 화면 */
  follow(f: () => Shot, dur: number, e: Ease = ease.linear) {
    this.away = true;
    return this.fly(() => { const s = f(); return { pos: s.pos, look: s.look, fov: s.fov ?? 34, roll: s.roll ?? 0, sx: 0, sy: 0 }; }, dur, e);
  }
  async back(dur = 0.8) {
    if (!this.away) return;
    await this.fly(() => this.home, dur, ease.inOut);
    this.away = false;
  }
  shake(k: number) { if (!this.steady && !this.time.skipping) this.jolt = Math.max(this.jolt, k); }

  tick(dt: number): boolean {
    if (this.jolt > 0.001) { this.jolt *= Math.exp(-7 * dt); this.dirty = true; if (this.jolt <= 0.001) this.jolt = 0; }
    if (!this.dirty) return false;
    this.dirty = this.jolt > 0;
    const c = this.camera, s = this.cur;
    c.position.copy(s.pos);
    if (this.jolt) { const k = this.jolt * 0.02 * s.pos.distanceTo(s.look); c.position.add(new T.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(k * 2)); }
    c.up.copy(UP); c.lookAt(s.look);
    if (s.roll) c.rotateZ(s.roll);
    c.fov = s.fov; c.updateProjectionMatrix();
    c.projectionMatrix.elements[8] = -s.sx; c.projectionMatrix.elements[9] = -s.sy;
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    c.updateMatrixWorld();
    return true;
  }
}
