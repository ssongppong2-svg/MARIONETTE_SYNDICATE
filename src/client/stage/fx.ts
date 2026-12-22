/** 한 번 터지고 사라지는 것들: 입자, 핏자국, 동전, 실, 가위, 부서진 인형 */
import * as T from 'three';
import type { Cell } from '../../rules/types.ts';
import { GOLD, GOLD_OLD, IRON, STEEL, Sculpt, WOOD, finish, paint } from './material.ts';
import type { Joint, Puppet } from './puppets.ts';
import { bloodAtlas, canvas, texture } from './textures.ts';
import { clamp, ease, lerp, type Time } from './time.ts';
import { cellPos, cellY } from './world.ts';

const R = Math.random;
const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const spread = (k: number) => (R() - 0.5) * 2 * k;

/* ── 입자 ─────────────────────────────────────────── */
export type Shape = 'soft' | 'spark' | 'smoke' | 'drop' | 'shard';
const SHAPES: Shape[] = ['soft', 'spark', 'smoke', 'drop', 'shard'];
interface Mote { p: T.Vector3; v: T.Vector3; life: number; age: number; a: number; b: number; color: T.Color; alpha: number; g: number; drag: number; shape: number; spin: number }

class Motes {
  readonly points: T.Points;
  private list: Mote[] = [];
  private geo = new T.BufferGeometry();
  constructor(private max: number, glow: boolean) {
    for (const [k, n] of [['position', 3], ['tint', 4], ['look', 3]] as const) this.geo.setAttribute(k, new T.BufferAttribute(new Float32Array(max * n), n).setUsage(T.DynamicDrawUsage));
    this.points = new T.Points(this.geo, new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: glow ? T.AdditiveBlending : T.NormalBlending, uniforms: { uScale: { value: 600 } },
      vertexShader: `attribute vec4 tint; attribute vec3 look; varying vec4 vT; varying vec3 vL; uniform float uScale;
        void main(){ vT = tint; vL = look; vec4 m = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * m; gl_PointSize = min(420., look.x * uScale / -m.z); }`,
      fragmentShader: `varying vec4 vT; varying vec3 vL;
        float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        void main(){ vec2 q = gl_PointCoord - .5; float c = cos(vL.z), s = sin(vL.z); q = mat2(c, -s, s, c) * q; float d = length(q) * 2., a;
          if (vL.y < .5) a = pow(max(0., 1. - d), 1.6);
          else if (vL.y < 1.5) a = pow(max(0., 1. - d), 4.) * 2.2 + max(0., 1. - abs(q.x) * 26.) * max(0., 1. - d) * .7 + max(0., 1. - abs(q.y) * 26.) * max(0., 1. - d) * .7;
          else if (vL.y < 2.5) a = smoothstep(1., .1, d + (n(q * 7. + vL.z * 3.) - .5) * .9) * .8;
          else if (vL.y < 3.5) a = smoothstep(1., .82, d);
          else a = step(abs(q.x) * 1.8 + abs(q.y), .42);
          if (a < .004) discard; gl_FragColor = vec4(vT.rgb, vT.a * min(a, 1.4)); }`,
    }));
    this.points.frustumCulled = false; this.points.renderOrder = 5;
  }
  get alive() { return this.list.length > 0; }
  add(p: T.Vector3, v: T.Vector3, o: { life?: number; size?: number; grow?: number; color?: number; power?: number; alpha?: number; gravity?: number; drag?: number; shape?: Shape }) {
    if (this.list.length >= this.max) this.list.shift();
    this.list.push({ p: p.clone(), v, life: o.life ?? 1, age: 0, a: o.size ?? 0.1, b: (o.size ?? 0.1) * (o.grow ?? 1), color: new T.Color(o.color ?? 0xffffff).multiplyScalar(o.power ?? 1), alpha: o.alpha ?? 1, g: o.gravity ?? 0, drag: o.drag ?? 0, shape: SHAPES.indexOf(o.shape ?? 'soft'), spin: R() * 6.28 });
  }
  tick(dt: number) {
    let i = 0;
    const pos = this.geo.attributes.position as T.BufferAttribute, tint = this.geo.attributes.tint as T.BufferAttribute, look = this.geo.attributes.look as T.BufferAttribute;
    this.list = this.list.filter((m) => (m.age += dt) < m.life);
    for (const m of this.list) {
      m.v.y -= m.g * dt; m.v.multiplyScalar(Math.exp(-m.drag * dt)); m.p.addScaledVector(m.v, dt);
      const k = m.age / m.life;
      pos.setXYZ(i, m.p.x, m.p.y, m.p.z);
      tint.setXYZW(i, m.color.r, m.color.g, m.color.b, m.alpha * Math.min(1, k * 12) * (1 - k ** 2));
      look.setXYZ(i, lerp(m.a, m.b, ease.out(k)), m.shape, m.spin + k * (m.shape === 2 ? 0.6 : 0));
      i++;
    }
    this.geo.setDrawRange(0, i);
    pos.needsUpdate = tint.needsUpdate = look.needsUpdate = true;
  }
  clear() { this.list = []; this.geo.setDrawRange(0, 0); }
  scale(px: number) { (this.points.material as T.ShaderMaterial).uniforms.uScale.value = px; }
}

/* ── 무너지는 조각 ─────────────────────────────────── */
interface Chunk { o: T.Object3D; v: T.Vector3; w: T.Vector3; r: number; floor: number; still: number; lie: T.Quaternion }
interface Coin { p: T.Vector3; v: T.Vector3; q: T.Quaternion; w: T.Vector3; age: number; life: number; floor: number }

export class Fx {
  readonly group = new T.Group();
  readonly glow = new Motes(1400, true);
  readonly dust = new Motes(1000, false);
  private chunks: Chunk[] = [];
  private coins: Coin[] = [];
  private coinMesh: T.InstancedMesh;
  private stains: T.Mesh[] = [];
  private stainMat: T.MeshStandardMaterial[] = [];
  private stainAt = 0;
  readonly shears = new T.Group();
  private blades: T.Mesh[] = [];
  private beam: T.Mesh;

  constructor(private time: Time) {
    this.group.add(this.glow.points, this.dust.points);

    const coin = new Sculpt().rod(0.075, 0.016, GOLD).ring(0.07, 0.009, GOLD, { r: [Math.PI / 2, 0, 0] }).done();
    this.coinMesh = new T.InstancedMesh(coin, paint(), 90);
    this.coinMesh.castShadow = true; this.coinMesh.count = 0; this.coinMesh.frustumCulled = false;
    this.group.add(this.coinMesh);

    // 핏자국: 판이 끝날 때까지 바닥에 남는다
    const atlas = bloodAtlas();
    const quad = new T.PlaneGeometry(1, 1); quad.rotateX(-Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const map = atlas.clone(); map.repeat.set(0.5, 0.5); map.offset.set((i % 2) / 2, Math.floor(i / 2) / 2);
      this.stainMat.push(new T.MeshStandardMaterial({ color: 0x5c0509, alphaMap: map, map: null, transparent: true, roughness: 0.16, metalness: 0.1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    }
    for (let i = 0; i < 26; i++) { const m = new T.Mesh(quad, this.stainMat[i % 4]); m.visible = false; m.receiveShadow = true; m.renderOrder = 1; this.stains.push(m); this.group.add(m); }

    this.buildShears();
    this.beam = new T.Mesh(new T.CylinderGeometry(0.35, 1.25, 9, 40, 1, true), new T.ShaderMaterial({
      transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, uniforms: { uColor: { value: new T.Color(1, 0.86, 0.6) }, uPower: { value: 0 } },
      vertexShader: 'varying vec2 vUv; varying vec3 vN, vV; void main(){ vUv = uv; vec4 m = modelViewMatrix * vec4(position,1.); vN = normalMatrix * normal; vV = -m.xyz; gl_Position = projectionMatrix * m; }',
      fragmentShader: 'varying vec2 vUv; varying vec3 vN, vV; uniform vec3 uColor; uniform float uPower; void main(){ float f = pow(abs(dot(normalize(vN), normalize(vV))), 2.2); gl_FragColor = vec4(uColor, f * uPower * smoothstep(0., .25, vUv.y) * (1. - vUv.y * .35)); }',
    }));
    this.beam.visible = false;
    this.group.add(this.beam);
  }

  get active() { return this.glow.alive || this.dust.alive || this.chunks.length > 0 || this.coins.length > 0; }

  /* ── 뿜기 ────────────────────────────────────────── */
  burst(at: T.Vector3, n: number, color: number, o: { speed?: number; size?: number; life?: number; shape?: Shape; gravity?: number; power?: number; up?: number; drag?: number; grow?: number } = {}) {
    if (this.time.skipping) return;
    for (let i = 0; i < n; i++) {
      const v = V(spread(1), spread(1) + (o.up ?? 0.2), spread(1)).normalize().multiplyScalar((o.speed ?? 2) * (0.25 + R()));
      this.glow.add(at, v, { life: (o.life ?? 0.9) * (0.5 + R() * 0.7), size: (o.size ?? 0.09) * (0.5 + R()), color, power: o.power ?? 1.8, shape: o.shape ?? 'spark', gravity: o.gravity ?? 2, drag: o.drag ?? 1.6, grow: o.grow ?? 0.2 });
    }
  }
  smoke(at: T.Vector3, n: number, color = 0x1a141f, o: { size?: number; speed?: number; life?: number; alpha?: number; rise?: number } = {}) {
    if (this.time.skipping) return;
    for (let i = 0; i < n; i++) this.dust.add(at.clone().add(V(spread(0.18), R() * 0.5, spread(0.18))), V(spread(o.speed ?? 0.5), R() * (o.rise ?? 0.6), spread(o.speed ?? 0.5)), { life: (o.life ?? 1.1) * (0.6 + R() * 0.7), size: (o.size ?? 0.5) * (0.6 + R() * 0.7), grow: 2.1, color, alpha: o.alpha ?? 0.7, shape: 'smoke', drag: 1.8 });
  }
  /** 화면에서 가장 붉은 것 */
  blood(at: T.Vector3, dir: T.Vector3, n = 110) {
    if (this.time.skipping) return;
    for (let i = 0; i < n; i++) {
      const v = dir.clone().multiplyScalar(0.6 + R() * 3).add(V(spread(1.1), 0.4 + R() * 2.4, spread(1.1)));
      this.dust.add(at.clone().add(V(spread(0.06), spread(0.12), spread(0.06))), v, { life: 0.55 + R() * 0.6, size: 0.016 + R() ** 4 * 0.07, grow: 0.7, color: R() < 0.6 ? 0x8a060c : 0x4a0206, power: 1.1, alpha: 1, shape: 'drop', gravity: 7.5, drag: 0.6 });
    }
    for (let i = 0; i < 9; i++) this.dust.add(at, dir.clone().multiplyScalar(R() * 1.1).add(V(spread(0.4), R() * 0.6, spread(0.4))), { life: 0.45 + R() * 0.4, size: 0.16, grow: 3, color: 0x5a0308, alpha: 0.26, shape: 'smoke', drag: 2 });
  }
  stain(cell: Cell, dir: T.Vector3, size = 1.15) {
    const m = this.stains[this.stainAt++ % this.stains.length];
    const p = cellPos(cell).addScaledVector(dir, 0.16);
    m.visible = true; m.position.set(clamp(p.x, -4.6, 4.6), cellY(cell.r) + 0.006 + (this.stainAt % 26) * 0.0002, p.z);
    m.rotation.y = R() * 6.28;
    // 단의 가장자리를 넘지 않게 칸 크기에 맞춘다
    void this.time.run(0.9, (k) => m.scale.setScalar(Math.max(0.01, size * k)), ease.out);
  }
  shock(at: T.Vector3, color: number, size = 1.6, dur = 0.7, power = 2) {
    if (this.time.skipping) return;
    const m = new T.Mesh(new T.RingGeometry(0.72, 1, 64), new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(power), transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }));
    m.rotation.x = -Math.PI / 2; m.position.copy(at); this.group.add(m);
    void this.time.run(dur, (k) => { m.scale.setScalar(0.15 + size * k); (m.material as T.MeshBasicMaterial).opacity = (1 - k) ** 1.4; }, ease.out).then(() => { m.removeFromParent(); m.geometry.dispose(); (m.material as T.Material).dispose(); });
  }
  /** 칼이 지나간 초승달 */
  slash(at: T.Vector3, facing: T.Quaternion, roll: number, color: number, size = 0.75, dur = 0.32) {
    if (this.time.skipping) return;
    const m = new T.Mesh(new T.RingGeometry(0.5, 1, 48, 1, 0, Math.PI * 1.1), new T.ShaderMaterial({
      transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, uniforms: { k: { value: 0 }, c: { value: new T.Color(color).multiplyScalar(1.7) } },
      vertexShader: 'varying vec2 p; void main(){ p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: 'varying vec2 p; uniform float k; uniform vec3 c; void main(){ float a = atan(p.y, p.x) / 3.455; if (a < -.01) a += 1.818; float r = length(p); float body = smoothstep(.5, .97, r) * smoothstep(1., .985, r); float head = smoothstep(k * 1.5 - .55, k * 1.5, a) * step(a, k * 1.5); gl_FragColor = vec4(c, body * head * (1. - k * k)); }',
    }));
    m.position.copy(at); m.quaternion.copy(facing); m.rotateZ(roll); m.scale.setScalar(size); this.group.add(m);
    void this.time.run(dur, (k) => { (m.material as T.ShaderMaterial).uniforms.k.value = k; }, ease.out).then(() => { m.removeFromParent(); m.geometry.dispose(); (m.material as T.Material).dispose(); });
  }
  spotlight(at: T.Vector3 | null, power = 0.5, color = 0xffd9a0) {
    this.beam.visible = !!at && power > 0;
    if (!at) return;
    this.beam.position.set(at.x, at.y + 4.5, at.z);
    const u = (this.beam.material as T.ShaderMaterial).uniforms;
    u.uPower.value = power; u.uColor.value.setHex(color);
  }

  /* ── 동전 ────────────────────────────────────────── */
  pay(from: T.Vector3, to: T.Vector3, n: number, floor: number, scatter = 0) {
    if (this.time.skipping) return;
    for (let i = 0; i < n; i++) {
      const t = 0.62 + R() * 0.2;
      const goal = to.clone().add(V(spread(0.14 + scatter), 0, spread(0.14 + scatter)));
      const v = goal.sub(from).divideScalar(t); v.y += 4.9 * t;
      this.coins.push({ p: from.clone().add(V(spread(0.08), spread(0.08), spread(0.08))), v, q: new T.Quaternion().random(), w: V(spread(14), spread(14), spread(14)), age: -i * 0.035, life: 2.3 + R(), floor });
    }
    if (this.coins.length > 90) this.coins.splice(0, this.coins.length - 90);
  }

  /* ── 실 ──────────────────────────────────────────── */
  /** 기물에서 천장으로 뻗은 실. cut()을 부르면 끊겨 튀어 오른다. */
  strings(p: Puppet, height = 5.5, color = 0xffd98a) {
    const g = new T.Group();
    const mat = new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(1.6), transparent: true, opacity: 0 });
    const bars = p.anchors().map((a) => {
      const m = new T.Mesh(new T.CylinderGeometry(0.0065, 0.0065, 1, 5).translate(0, 0.5, 0), mat);
      m.position.copy(a); m.scale.y = height; g.add(m); return m;
    });
    p.doll.add(g);
    return {
      show: (dur: number, o = 0.85) => this.time.run(dur, (k) => { mat.opacity = o * k; }, ease.out),
      drop: (dur: number) => { mat.opacity = 0.85; return this.time.run(dur, (k) => bars.forEach((b, i) => { b.position.y = p.anchors()[i].y + (1 - k) * 5; }), ease.out); },
      cut: (at = 1.1) => {
        mat.opacity = 1;
        const lows = bars.map((b) => { const low = b.clone(); low.scale.y = at; this.group.attach(low); return low; });
        for (const b of bars) { b.position.y += at; this.group.attach(b); }
        const spin = bars.map(() => [spread(0.9), spread(0.9)]);
        for (const b of bars) this.burst(b.position, 5, 0xffe2a0, { speed: 1.2, size: 0.07, life: 0.4 });
        void this.time.run(0.55, (k) => {
          bars.forEach((b, i) => { b.position.y += 0.28 * k; b.rotation.set(spin[i][0] * k, 0, spin[i][1] * k); });
          lows.forEach((b, i) => { b.scale.y = Math.max(0.01, at * (1 - k)); b.rotation.set(spin[i][1] * k * 2, 0, spin[i][0] * k * 2); });
          mat.opacity = 1 - k;
        }, ease.in).then(() => { [...bars, ...lows].forEach((b) => { b.removeFromParent(); b.geometry.dispose(); }); mat.dispose(); g.removeFromParent(); });
      },
      remove: () => { bars.forEach((b) => b.geometry.dispose()); mat.dispose(); g.removeFromParent(); },
    };
  }

  /* ── 가위 ────────────────────────────────────────── */
  private buildShears() {
    for (const side of [1, -1]) {
      const s = new Sculpt();
      const edge = new T.Shape();
      edge.moveTo(0.0, -0.12); edge.lineTo(0.11, 0.05); edge.quadraticCurveTo(0.1, 0.8, 0.0, 1.35); edge.lineTo(-0.028, 0.6); edge.lineTo(-0.045, 0); edge.closePath();
      s.plate(edge, 0.03, STEEL, { p: [0, 0, side * 0.02 - 0.015] }, 0.012);
      s.box(0.02, 0.8, 0.045, GOLD, { p: [0.05, 0.42, side * 0.02], r: [0, 0, 0.05] });
      s.tube([[0.02, 0, side * 0.02], [-0.07, -0.25, side * 0.02], [-0.18, -0.5, side * 0.01], [-0.22, -0.62, 0]], 0.042, GOLD_OLD, 20);
      s.ring(0.21, 0.042, GOLD, { p: [-0.29, -0.82, 0], s: [0.85, 1.12, 1] });
      s.ball(0.045, GOLD, { p: [-0.29, -1.09, 0] });
      if (side > 0) { s.rod(0.06, 0.12, GOLD, { r: [Math.PI / 2, 0, 0] }); s.ball(0.045, finish(0x9c1020, 0.08), { p: [0, 0, 0.06] }); }
      const m = new T.Mesh(s.done(), paint()); m.castShadow = true;
      if (side < 0) m.scale.x = -1;
      (m.material as T.MeshStandardMaterial).side = T.DoubleSide;
      const hinge = new T.Group(); hinge.add(m); this.shears.add(hinge); this.blades.push(m);
    }
    this.shears.visible = false;
    this.group.add(this.shears);
  }
  openShears(angle: number) { this.blades[0].rotation.z = -angle; this.blades[1].rotation.z = angle; }
  shearsGlow(k: number) { for (const b of this.blades) { const u = (b.material as ReturnType<typeof paint>).fx; u.uRim.value.setHex(0xffb060).multiplyScalar(k); } }

  /* ── 무너뜨리기 ───────────────────────────────────── */
  /** 실이 끊긴 인형이 관절마다 흩어져 떨어진다. */
  collapse(p: Puppet, push: T.Vector3, floor: number, power = 1) {
    if (this.time.skipping) { p.dispose(); return; }
    p.root.updateMatrixWorld(true);
    const parts: Joint[] = ['body', 'head', 'armL', 'armR'];
    for (const j of parts) {
      const o = p.joint[j];
      const c = o.geometry.boundingSphere!.center.clone().applyMatrix4(o.matrixWorld);
      // 조각의 중심을 회전축으로 삼는다
      const holder = new T.Group(); holder.position.copy(c);
      this.group.add(holder); holder.attach(o);
      const heavy = j === 'body';
      const side = push.clone().multiplyScalar((heavy ? 0.7 : 1.3) * power * (0.7 + R() * 0.6));
      const fall = new T.Quaternion().setFromAxisAngle(push.lengthSq() > 0.01 ? V(push.z, 0, -push.x).normalize() : V(R() - 0.5, 0, R() - 0.5).normalize(), Math.PI / 2 * (heavy ? 0.98 : 1.1));
      this.chunks.push({ o: holder, v: side.add(V(spread(0.6), (j === 'head' ? 2.4 : heavy ? 0.5 : 1.5) * power, spread(0.6))), w: V(spread(heavy ? 1 : 7), spread(3), spread(heavy ? 1 : 7)).addScaledVector(V(push.z, 0, -push.x), heavy ? 1.8 : 4), r: heavy ? 0.17 : j === 'head' ? 0.13 : 0.06, floor, still: 0, lie: heavy ? fall : new T.Quaternion() });
      o.userData.holder = holder;
    }
  }
  /** 흩어진 조각을 재로 지운다 */
  async ashes(p: Puppet, dur = 0.9) {
    const holders = new Set(Object.values(p.joint).map((m) => m.userData.holder as T.Object3D | undefined).filter((h): h is T.Object3D => !!h));
    p.paint.fx.uFadeColor.value.setHex(0xc04818);
    for (const h of holders) for (let i = 0; i < 7; i++) this.glow.add(h.position.clone().add(V(spread(0.18), spread(0.1), spread(0.18))), V(spread(0.2), 0.3 + R() * 0.6, spread(0.2)), { life: 0.9 + R(), size: 0.035, color: 0xff7a30, power: 2, shape: 'soft', drag: 0.4 });
    await this.time.run(dur, (k) => { p.paint.fx.uFade.value = k; }, ease.linear);
    for (const h of holders) h.removeFromParent();
    this.chunks = this.chunks.filter((c) => !holders.has(c.o));
    p.dispose();
  }

  tick(dt: number) {
    if (this.glow.alive) this.glow.tick(dt);
    if (this.dust.alive) this.dust.tick(dt);
    for (const c of this.chunks) {
      if (c.still > 0.5) continue;
      c.v.y -= 9.8 * dt; c.o.position.addScaledVector(c.v, dt);
      const w = c.w.length();
      if (w > 0.01) c.o.quaternion.premultiply(new T.Quaternion().setFromAxisAngle(c.w.clone().divideScalar(w), w * dt));
      const outside = Math.max(Math.abs(c.o.position.x), Math.abs(c.o.position.z)) > 5.9;
      const floor = (outside ? -1.6 : c.floor) + c.r;
      if (c.o.position.y < floor) {
        c.o.position.y = floor;
        if (c.v.y < -1.2) { c.v.y *= -0.32; c.w.multiplyScalar(0.6); this.thud?.(Math.min(1, -c.v.y)); } else c.v.y = 0;
        c.v.x *= Math.exp(-7 * dt); c.v.z *= Math.exp(-7 * dt); c.w.multiplyScalar(Math.exp(-6 * dt));
        if (c.r > 0.15) c.o.quaternion.slerp(c.lie, 1 - Math.exp(-9 * dt));
        c.still = c.v.lengthSq() + c.w.lengthSq() < 0.02 ? c.still + dt : 0;
      } else if (c.r > 0.15) c.o.quaternion.slerp(c.lie, 1 - Math.exp(-3 * dt));
    }
    if (this.coins.length) this.tickCoins(dt);
  }
  crown() { return crownMesh(); }
  thud: ((k: number) => void) | null = null;
  private tickCoins(dt: number) {
    const m = new T.Matrix4(), one = V(1, 1, 1), none = V(0, 0, 0), flat = new T.Quaternion();
    this.coins = this.coins.filter((c) => (c.age += dt) < c.life);
    this.coins.forEach((c, i) => {
      if (c.age > 0) {
        c.v.y -= 9.8 * dt; c.p.addScaledVector(c.v, dt);
        if (c.p.y < c.floor + 0.02) { c.p.y = c.floor + 0.02; c.v.set(c.v.x * 0.5, c.v.y < -0.6 ? -c.v.y * 0.38 : 0, c.v.z * 0.5); c.w.multiplyScalar(0.5); if (!c.v.y) c.q.slerp(flat, 0.3); }
        const w = c.w.length(); if (w > 0.05) c.q.premultiply(new T.Quaternion().setFromAxisAngle(c.w.clone().divideScalar(w), w * dt));
      }
      const end = clamp((c.life - c.age) * 3);
      this.coinMesh.setMatrixAt(i, m.compose(c.p, c.q, c.age > 0 ? one.clone().multiplyScalar(end) : none));
    });
    this.coinMesh.count = this.coins.length; this.coinMesh.instanceMatrix.needsUpdate = true;
  }

  /** 판이 바뀔 때 모두 치운다 */
  clear() {
    this.glow.clear(); this.dust.clear();
    for (const c of this.chunks) c.o.removeFromParent();
    this.chunks = []; this.coins = []; this.coinMesh.count = 0;
    for (const s of this.stains) s.visible = false;
    this.shears.visible = false; this.spotlight(null);
  }
}

/* ── 소품 ─────────────────────────────────────────── */
export function arrowMesh(): T.Mesh {
  const s = new Sculpt();
  s.rod(0.009, 0.62, WOOD, { r: [Math.PI / 2, 0, 0] }); s.cone(0.026, 0.09, STEEL, { p: [0, 0, -0.35], r: [-Math.PI / 2, 0, 0] }, 6);
  for (const a of [0, 2.09, 4.19]) s.box(0.003, 0.036, 0.12, finish(0xb8483a, 0.9), { p: [Math.sin(a) * 0.024, Math.cos(a) * 0.024, 0.25], r: [0, 0, -a] });
  const m = new T.Mesh(s.done(), paint()); m.castShadow = true; return m;
}
export function gobletMesh(): T.Mesh {
  const s = new Sculpt();
  s.turn([[0, -0.2], [0.1, -0.2], [0.09, -0.17], [0.025, -0.14], [0.02, -0.03], [0.07, 0], [0.11, 0.08], [0.115, 0.18], [0.1, 0.18], [0.09, 0.09], [0, 0.03]], GOLD, { seg: 30 });
  s.rod(0.098, 0.004, finish(0x3f7a28, 0.1), { p: [0, 0.14, 0] });
  for (let i = 0; i < 6; i++) s.ball(0.014, finish(0x2a7a3a, 0.1), { p: [Math.cos(i * 1.047) * 0.116, 0.1, Math.sin(i * 1.047) * 0.116] });
  return new T.Mesh(s.done(), paint());
}
/** 머리 위에 떠 있는 작은 왕관(내 VIP)과 단검(내 타겟) */
export function crownMesh(): T.Mesh {
  const s = new Sculpt();
  s.turn([[0.1, 0], [0.105, 0.045], [0.115, 0.09]], GOLD, { seg: 28 }); s.ring(0.103, 0.012, GOLD, { r: [Math.PI / 2, 0, 0] });
  for (let i = 0; i < 6; i++) { const a = i * 1.047; s.cone(0.03, 0.1, GOLD, { p: [Math.sin(a) * 0.115, 0.13, Math.cos(a) * 0.115] }, 6); s.ball(0.016, GOLD, { p: [Math.sin(a) * 0.115, 0.19, Math.cos(a) * 0.115] }); }
  return new T.Mesh(s.done(), paint());
}
export function daggerMesh(): T.Mesh {
  const s = new Sculpt(); const red = finish(0xc01828, 0.2, 0.6);
  s.cone(0.05, 0.24, red, { p: [0, -0.06, 0], r: [Math.PI, 0, 0], s: [1, 1, 0.4] }, 4); s.box(0.16, 0.026, 0.04, GOLD, { p: [0, 0.07, 0] }); s.rod(0.016, 0.09, IRON, { p: [0, 0.12, 0] }); s.ball(0.025, GOLD, { p: [0, 0.18, 0] });
  return new T.Mesh(s.done(), paint());
}
export function chainRing(): T.Mesh {
  const s = new Sculpt();
  for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2; s.ring(0.052, 0.014, i % 2 ? IRON : finish(0x8a8070, 0.35, 1), { p: [Math.sin(a) * 0.43, 0.09 + (i % 3) * 0.012, Math.cos(a) * 0.43], r: [i % 2 ? Math.PI / 2 : 0.3, a + Math.PI / 2, 0], s: [1.35, 1, 1] }); }
  const m = new T.Mesh(s.done(), paint()); m.castShadow = true; return m;
}
/** 매수된 인형 위에 늘 떠 있는 조종대 */
export function controlBar(): T.Mesh {
  const s = new Sculpt();
  s.box(0.4, 0.028, 0.045, WOOD); s.box(0.045, 0.028, 0.28, WOOD); s.ball(0.026, GOLD, { p: [0, 0.02, 0] });
  for (const x of [-0.19, 0.19]) s.ball(0.017, GOLD, { p: [x, 0, 0] });
  return new T.Mesh(s.done(), paint());
}

/* ── 칸 표시 ──────────────────────────────────────── */
export type Mark = 'move' | 'strike' | 'select' | 'bribe' | 'aim' | 'reach' | 'home' | 'target' | 'vip' | 'last' | 'hover';
const STYLE: Record<Mark, { color: string; power: number; draw: (x: CanvasRenderingContext2D) => void }> = (() => {
  const corners = (x: CanvasRenderingContext2D, m: number, l: number, w: number) => { x.lineWidth = w; for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { x.beginPath(); x.moveTo(128 + sx * (128 - m), 128 + sy * (128 - m - l)); x.lineTo(128 + sx * (128 - m), 128 + sy * (128 - m)); x.lineTo(128 + sx * (128 - m - l), 128 + sy * (128 - m)); x.stroke(); } };
  const circle = (x: CanvasRenderingContext2D, r: number, w: number) => { x.lineWidth = w; x.beginPath(); x.arc(128, 128, r, 0, 7); x.stroke(); };
  const diamond = (x: CanvasRenderingContext2D, r: number, fill = false) => { x.beginPath(); x.moveTo(128, 128 - r); x.lineTo(128 + r, 128); x.lineTo(128, 128 + r); x.lineTo(128 - r, 128); x.closePath(); fill ? x.fill() : x.stroke(); };
  const wash = (x: CanvasRenderingContext2D, a: number) => { x.globalAlpha = a; x.fillRect(12, 12, 232, 232); x.globalAlpha = 1; };
  return {
    move: { color: '#ffd77a', power: 1.25, draw: (x) => { wash(x, 0.13); x.lineWidth = 6; diamond(x, 46); diamond(x, 20, true); corners(x, 18, 26, 6); } },
    strike: { color: '#ff3b34', power: 1.7, draw: (x) => { wash(x, 0.2); corners(x, 14, 62, 13); } },
    select: { color: '#ffe6a4', power: 1.6, draw: (x) => { wash(x, 0.1); circle(x, 112, 9); circle(x, 98, 3); } },
    bribe: { color: '#8dff6a', power: 1.4, draw: (x) => { wash(x, 0.16); circle(x, 112, 12); } },
    aim: { color: '#c79bff', power: 1.5, draw: (x) => { wash(x, 0.15); corners(x, 16, 46, 10); circle(x, 104, 5); } },
    reach: { color: '#ff5a48', power: 0.7, draw: (x) => { wash(x, 0.24); } },
    home: { color: '#ffd77a', power: 0.75, draw: (x) => { wash(x, 0.12); corners(x, 20, 22, 5); } },
    target: { color: '#ff2a2a', power: 1.35, draw: (x) => { x.lineWidth = 8; x.strokeRect(14, 14, 228, 228); x.lineWidth = 2; x.strokeRect(28, 28, 200, 200); } },
    vip: { color: '#ffd05a', power: 1.2, draw: (x) => { x.lineWidth = 8; x.strokeRect(14, 14, 228, 228); x.lineWidth = 2; x.strokeRect(28, 28, 200, 200); } },
    last: { color: '#b9c6ff', power: 0.55, draw: (x) => { wash(x, 0.2); corners(x, 14, 34, 5); } },
    hover: { color: '#ffffff', power: 0.7, draw: (x) => { corners(x, 10, 34, 6); } },
  };
})();

export class Marks {
  readonly group = new T.Group();
  private mats = new Map<Mark, T.MeshBasicMaterial>();
  private pool: T.Mesh[] = [];
  private layers = new Map<string, T.Mesh[]>();
  private geo = new T.PlaneGeometry(0.98, 0.98).rotateX(-Math.PI / 2);
  /** 매수할 수 있는 기물의 깜빡임이 켜져 있는가 */
  blinking = false;

  private mat(m: Mark) {
    let t = this.mats.get(m);
    if (!t) {
      const s = STYLE[m];
      const c = canvas(256, 256, (x) => { x.fillStyle = x.strokeStyle = '#fff'; x.shadowColor = '#fff'; x.shadowBlur = 12; s.draw(x); });
      t = new T.MeshBasicMaterial({ map: texture(c, true, false), color: new T.Color(s.color).multiplyScalar(s.power), transparent: true, blending: T.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
      this.mats.set(m, t);
    }
    return t;
  }
  /** 이름 붙인 층 하나를 통째로 갈아 끼운다 */
  set(layer: string, items: { at: Cell; mark: Mark }[]) {
    for (const m of this.layers.get(layer) ?? []) { m.visible = false; this.pool.push(m); }
    this.layers.set(layer, items.map(({ at, mark }) => {
      const m = this.pool.pop() ?? new T.Mesh(this.geo);
      m.material = this.mat(mark); m.visible = true; m.renderOrder = mark === 'reach' ? 2 : 3;
      m.position.copy(cellPos(at, 0.012 + (mark === 'reach' ? 0 : 0.004)));
      if (!m.parent) this.group.add(m);
      return m;
    }));
    this.blinking = [...this.layers.values()].some((l) => l.some((m) => m.material === this.mats.get('bribe')));
  }
  tick(t: number) { if (this.blinking) this.mat('bribe').opacity = 0.45 + 0.55 * Math.abs(Math.sin(t * 3)); }
}
