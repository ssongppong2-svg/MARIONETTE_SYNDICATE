/** 무대 전체: 그리기 고리, 인형과 표식, 화면에서 칸 찾기 */
import * as T from 'three';
import type { Cell, Faction, View } from '../../rules/types.ts';
import { N } from '../../rules/data.ts';
import { Rig } from './camera.ts';
import { Fx, Marks, chainRing, controlBar, crownMesh, daggerMesh } from './fx.ts';
import { Post, type Quality } from './post.ts';
import { Puppet } from './puppets.ts';
import { Time, ease } from './time.ts';
import { World, cellPos, cellY } from './world.ts';

export type Badge = 'crown' | 'dagger' | 'halo' | 'chain' | 'strings';
const GREEN = 0x4f9a2c;

export class Stage {
  readonly time = new Time();
  readonly rig = new Rig(this.time);
  readonly renderer: T.WebGLRenderer;
  readonly world: World;
  readonly post: Post;
  readonly fx: Fx;
  readonly marks = new Marks();
  readonly puppets = new Map<string, Puppet>();
  private badges = new Map<string, Map<Badge, T.Object3D>>();
  viewer: Faction = 'blue';
  /** 타이틀에서만 촛불이 일렁인다 */
  title = false;
  private last = 0;
  /** 시험할 때 시간을 손으로 넘긴다 */
  manual = false;
  private dirty = true;
  private ray = new T.Raycaster();
  private grade: Quality = 'high';
  private focus: T.Vector3 | null = null;
  onFrame: ((dt: number) => void) | null = null;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.world = new World(this.renderer);
    this.fx = new Fx(this.time);
    this.world.scene.add(this.fx.group, this.marks.group, this.rig.camera);
    this.post = new Post(this.renderer, this.world.scene, this.rig.camera);
    this.resize();
    canvas.addEventListener('webglcontextrestored', () => this.touch());
    requestAnimationFrame(this.loop);
  }

  /* ── 그리기 ───────────────────────────────────────── */
  touch() { this.dirty = true; }
  private loop = (now: number) => {
    requestAnimationFrame(this.loop);
    const raw = (now - this.last) / 1000 || 0.016;
    this.last = now;
    if (this.manual) return;
    if (this.step(Math.min(0.05, raw))) this.relieve(raw);
  };
  /** 느린 기기: 화면이 계속 끊기면 해상도를 한 단계씩 낮춘다. 연출의 길이가 늘어지지 않게 한다. */
  private relief = 1;
  private slow = 0;
  private relieve(raw: number) {
    if (raw > 2) return; // 탭을 다녀온 것은 느린 것이 아니다
    this.slow = raw > 0.036 ? this.slow + (raw > 0.1 ? 4 : 1) : Math.max(0, this.slow - 2);
    if (this.slow < 24 || this.relief < 0.5) return;
    this.slow = 0; this.relief *= 0.8; this.resize();
  }
  /** 아무 일도 없으면 그리지 않는다. 판이 가만히 있는 동안 배터리를 아낀다. */
  step(dt: number, draw = true): boolean {
    const busy = this.time.busy;
    this.time.tick(dt);
    const moving = this.fx.active;
    if (moving) this.fx.tick(dt * this.time.scale);
    if (this.title) this.world.flicker(performance.now() / 1000);
    this.marks.tick(performance.now() / 1000);
    this.onFrame?.(dt);
    const cam = this.rig.tick(dt);
    if (!(busy || moving || cam || this.dirty || this.title || this.marks.blinking)) return false;
    if (!draw) { this.dirty = true; return false; }
    this.dirty = false;
    // 화면이 작을수록 카메라가 멀어진다. 안개를 거리에 맞춰 폰에서도 판이 어두워지지 않게 한다.
    this.world.haze(this.rig.camera.position.length());
    if (this.focus) { const p = this.focus.clone().project(this.rig.camera); this.post.u.uFocus.value.set((p.x + 1) / 2, (p.y + 1) / 2); }
    this.post.render();
    return true;
  }
  resize() {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    const cap = this.grade === 'high' ? 2 : this.grade === 'medium' ? 1.5 : 1;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, cap, Math.sqrt(3.6e6 / (w * h))) * this.relief);
    this.renderer.setSize(w, h, false);
    this.post.resize(w, h);
    const px = h * this.renderer.getPixelRatio() * 1.75;
    this.fx.glow.scale(px); this.fx.dust.scale(px);
    this.rig.resize(w, h);
    this.touch();
  }
  quality(q: Quality) {
    this.grade = q; this.relief = 1; this.slow = 0;
    this.post.quality(q);
    const size = q === 'high' ? 2048 : q === 'medium' ? 1536 : 1024;
    const sh = this.world.key.shadow;
    if (sh.mapSize.x !== size) { sh.mapSize.set(size, size); sh.map?.dispose(); sh.map = null; }
    this.resize();
  }
  /** 초점: 이곳만 또렷하고 가장자리가 흐려진다 */
  blur(at: T.Vector3 | null, k = 1) { this.focus = at; this.post.u.uBlur.value = at ? k : 0; this.touch(); }

  /* ── 인형 ─────────────────────────────────────────── */
  setViewer(f: Faction) { this.viewer = f; this.world.setViewer(f); this.rig.setViewer(f === 'blue'); this.touch(); }

  add(p: View['pieces'][number]): Puppet {
    const u = new Puppet(p.id, p.type, p.owner, p.militia);
    u.root.position.copy(cellPos(p));
    this.world.scene.add(u.root);
    this.puppets.set(p.id, u);
    return u;
  }
  drop(id: string) {
    this.puppets.get(id)?.dispose();
    this.puppets.delete(id);
    this.badges.delete(id);
  }
  /** 연출이 치운 인형을 목록에서만 뺀다 */
  forget(id: string) { this.puppets.delete(id); this.badges.delete(id); }
  clear() {
    for (const id of [...this.puppets.keys()]) this.drop(id);
    this.fx.clear();
    for (const l of ['orders', 'moves', 'select', 'hover', 'last']) this.marks.set(l, []);
    this.world.light(0); this.world.star.intensity = 0; this.blur(null); this.post.u.uDrain.value = 0; this.post.u.uFlash.value.w = 0; this.post.u.uSplit.value = 0;
    this.touch();
  }

  /** 표식을 인형 위에 단다. 인형이 움직이면 함께 움직인다. */
  badge(id: string, kind: Badge, on: boolean): T.Object3D | undefined {
    const p = this.puppets.get(id);
    if (!p) return;
    let set = this.badges.get(id);
    if (!set) this.badges.set(id, (set = new Map()));
    const old = set.get(kind);
    if (!on) { old?.removeFromParent(); set.delete(kind); return; }
    if (old) return old;
    let o: T.Object3D;
    if (kind === 'crown') { o = crownMesh(); o.position.y = p.top + 0.14; }
    else if (kind === 'dagger') { o = daggerMesh(); o.position.y = p.top + 0.3; }
    else if (kind === 'chain') { o = chainRing(); }
    else if (kind === 'halo') {
      o = new T.Mesh(new T.TorusGeometry(0.2, 0.014, 10, 48), new T.MeshBasicMaterial({ color: new T.Color(2.2, 1.7, 0.8) }));
      o.rotation.x = Math.PI / 2 - 0.12; o.position.y = p.top + 0.05;
    } else {
      // 매수된 인형: 어둠에서 내려온 조종대와 실
      o = new T.Group();
      const bar = controlBar(); bar.position.y = p.top + 0.55; o.add(bar);
      const mat = new T.MeshBasicMaterial({ color: new T.Color(0xffd98a).multiplyScalar(1.25), transparent: true, opacity: 0.75 });
      const ends = [new T.Vector3(0, p.top + 0.55, 0), new T.Vector3(-0.19, p.top + 0.55, 0), new T.Vector3(0.19, p.top + 0.55, 0)];
      p.anchors().forEach((a, i) => {
        const d = ends[i].clone().sub(a), len = d.length();
        const s = new T.Mesh(new T.CylinderGeometry(0.0055, 0.0055, len, 5), mat);
        s.position.copy(a).addScaledVector(d, 0.5); s.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize());
        o.add(s);
      });
    }
    p.root.add(o); set.set(kind, o);
    return o;
  }

  /** 판의 상태와 화면을 맞춘다. 연출이 빠뜨린 것이 있어도 여기서 바로잡힌다. */
  sync(v: View) {
    const alive = new Set(v.pieces.map((p) => p.id));
    for (const id of [...this.puppets.keys()]) if (!alive.has(id)) this.drop(id);
    for (const p of v.pieces) {
      const u = this.puppets.get(p.id) ?? this.add(p);
      if (u.faction !== p.owner || u.militia !== p.militia) u.dress(p.owner, p.militia);
      u.root.position.copy(cellPos(p)); u.root.rotation.y = p.owner === 'blue' ? 0 : Math.PI; u.root.scale.setScalar(1);
      u.doll.position.set(0, 0, 0); u.doll.rotation.set(0, 0, 0); u.pose({ body: [0, 0, 0], head: [0, 0, 0], armL: [0, 0, 0], armR: [0, 0, 0] });
      u.paint.fx.uFade.value = 0;
      this.tint(u, p.poisoned ? 'poison' : p.commanded ? 'command' : 'none');
      this.badge(p.id, 'strings', p.puppet); this.badge(p.id, 'chain', p.rooted); this.badge(p.id, 'halo', p.blessed);
      this.badge(p.id, 'crown', p.id === v.me.vip); this.badge(p.id, 'dagger', p.id === v.me.target && v.me.targetCond !== 'done');
    }
    const at = (id: string | null) => v.pieces.find((p) => p.id === id);
    const vip = at(v.me.vip), target = v.me.targetCond === 'done' ? undefined : at(v.me.target);
    this.marks.set('orders', [...(vip ? [{ at: vip, mark: 'vip' as const }] : []), ...(target ? [{ at: target, mark: 'target' as const }] : [])]);
    this.touch();
  }
  tint(u: Puppet, k: 'none' | 'poison' | 'command' | 'expose') {
    u.paint.fx.uRimPower.value = k === 'none' ? 2.6 : 1.7;
    if (k === 'none') u.rim(0x4a4668, u.type === 'assassin' ? 1.1 : 0.4);
    else u.rim(k === 'poison' ? GREEN : k === 'command' ? 0xffb63c : 0xff2020, 1.5);
    this.touch();
  }
  /** 배치 중에 기물을 옮긴다 */
  slide(id: string, to: Cell, dur = 0.28) {
    const u = this.puppets.get(id); if (!u) return;
    const a = u.root.position.clone(), b = cellPos(to);
    void this.time.run(dur, (k) => { u.root.position.lerpVectors(a, b, k); u.root.position.y += Math.sin(k * Math.PI) * 0.45; }, ease.inOut);
  }

  /* ── 화면에서 찾기 ─────────────────────────────────── */
  private aim(x: number, y: number) {
    const r = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new T.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), this.rig.camera);
    return this.ray;
  }
  ground(x: number, y: number): T.Vector3 | null {
    return this.aim(x, y).ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), -0.05), new T.Vector3());
  }
  pick(x: number, y: number): { piece: string | null; cell: Cell | null } {
    const ray = this.aim(x, y);
    const meshes = [...this.puppets.values()].flatMap((p) => Object.values(p.joint));
    const hit = ray.intersectObjects(meshes, false)[0];
    let cell: Cell | null = null, best = Infinity;
    for (const level of [0.2, 0.09, 0]) {
      const p = ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), -level), new T.Vector3());
      if (!p) continue;
      const c = Math.floor(p.x + N / 2), r = Math.floor(N / 2 - p.z);
      if (r < 0 || r >= N || c < 0 || c >= N || cellY(r) !== level) continue;
      const d = ray.ray.origin.distanceTo(p);
      if (d < best) { best = d; cell = { r, c }; }
    }
    // 몸통 사이의 빈틈을 눌렀으면 그 칸에 선 기물로 본다. 손가락은 바늘이 아니다.
    const on = cell && [...this.puppets.values()].find((p) => { const q = p.root.position; return Math.floor(q.x + N / 2) === cell!.c && Math.floor(N / 2 - q.z) === cell!.r; });
    const piece = hit ? (hit.object.userData.piece as string) : on ? on.id : null;
    return { piece, cell };
  }
  /** 칸 위의 화면 좌표. 말풍선을 붙일 때 쓴다. */
  screen(c: Cell, lift = 0.8) {
    const p = cellPos(c, lift).project(this.rig.camera);
    const r = this.canvas.getBoundingClientRect();
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
  }
}
