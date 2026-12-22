/**
 * 연출가. 이미 가려진 사건만 받아 차례대로 무대에 올린다.
 * 누가 쳤는지 모르는 사건(by === null)은 어둠에서 내려온 황금 가위가 실을 끊는 장면이 된다.
 */
import * as T from 'three';
import { COURT_EVENTS, FACTION_NAME, PIECES, zoneOf } from '../../rules/data.ts';
import { dist, pays } from '../../rules/legal.ts';
import { subject } from '../../rules/korean.ts';
import type { Cell, Faction, GameEvent, View } from '../../rules/types.ts';
import type { Sfx } from '../audio.ts';
import type { Shot } from './camera.ts';
import { arrowMesh, gobletMesh } from './fx.ts';
import type { Puppet } from './puppets.ts';
import type { Stage } from './stage.ts';
import { ease, lerp, type Ease } from './time.ts';
import { cellPos, cellY } from './world.ts';

export type CineLevel = 'full' | 'short' | 'off';
export type Tone = 'gold' | 'blood' | 'shadow' | 'green' | 'plain';
/** 무대 위에 얹히는 글자와 카드. 화면(HUD)이 맡는다. */
export interface Overlay {
  letterbox(on: boolean): void;
  caption(title: string, sub: string, tone: Tone): void;
  hush(): void;
  banner(title: string, sub: string, mine: boolean): void;
  card(e: Extract<GameEvent, { t: 'card' }>, mine: boolean): void;
  uncard(): void;
  float(at: { x: number; y: number }, text: string, tone: Tone): void;
}
type V3 = [number, number, number];
type Limb = 'body' | 'head' | 'armL' | 'armR';
type Pose = Partial<Record<Limb | 'lean', V3>>;
type Of<K extends GameEvent['t']> = Extract<GameEvent, { t: K }>;

const v3 = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const flat = (v: T.Vector3) => v.clone().setY(0);

export class Director {
  level: CineLevel = 'full';
  playing = false;
  private view!: View;
  private cam = false;
  private shaded: Puppet[] = [];
  /** 처형 장면에서 이미 치운 기물 */
  private gone = new Set<string>();

  constructor(private stage: Stage, private ui: Overlay, private sfx: (k: Sfx) => void) {
    stage.fx.thud = () => sfx('thud');
  }
  private get t() { return this.stage.time; }
  private get fx() { return this.stage.fx; }
  private get full() { return this.level === 'full' && !this.t.skipping; }
  private who(id: string) { return this.stage.puppets.get(id); }

  skip() { if (this.playing) this.t.rush(); }

  /** 사건을 모두 보여 준 뒤 판을 after에 맞춘다. */
  async play(events: GameEvent[], before: View, after: View) {
    this.playing = true;
    this.view = before;
    this.t.rate = this.level === 'short' ? 1.75 : 1;
    if (this.level === 'off') this.t.rush();
    try {
      for (let i = 0; i < events.length; i++) await this.event(events[i], events.slice(i + 1), after);
    } finally {
      await this.home(0.7);
      this.gone.clear();
      this.t.calm(); this.t.rate = 1;
      this.stage.sync(after);
      this.playing = false;
    }
  }

  private async event(e: GameEvent, rest: GameEvent[], after: View): Promise<void> {
    const you = after.you;
    switch (e.t) {
      case 'begin': return this.begin(after);
      case 'turn': return this.turn(e, you, after);
      case 'move': return e.shadow ? this.shadow(e) : this.move(e);
      case 'strike': return this.strike(e, rest);
      case 'death': return this.death(e, you);
      case 'bribe': return this.bribe(e, you);
      case 'royal': return this.royal(e);
      case 'interrogate': return this.interrogate(e, you);
      case 'bless': return this.bless(e);
      case 'card': return this.card(e, you);
      case 'report': return this.report(e);
      case 'tax': return this.tax(e.faction, e.amount, you);
      case 'militia': return this.militia(e.piece);
      case 'poisoned': return this.poison(e.piece);
      case 'exposed': return this.exposed(after);
      case 'newVip': return this.name(e.piece, 'crown', '새 VIP', '이 이름을 지켜라.', 'gold');
      case 'newTarget': return e.piece ? this.name(e.piece, 'dagger', '새 타겟', '명단의 이름이 바뀌었다.', 'blood') : undefined;
      case 'condition': this.ui.caption(e.which === 'target' ? '타겟 조건 완수' : 'VIP 조건 완수', e.which === 'target' ? '이제 남은 것은 상대의 VIP.' : '봉투 속의 이름을 지웠다.', 'gold'); this.sfx('crown'); await this.t.wait(1.1, true); this.ui.hush(); return;
      case 'court': return this.court(e, after);
      case 'over': return this.over(e, after);
      default: return;
    }
  }

  /* ── 화면 잡기 ─────────────────────────────────────── */
  private at(p: Puppet, y = 0.65) { return p.root.position.clone().add(v3(0, y, 0)); }
  /** 카메라와 피사체 사이를 막는 인형 */
  private blockers(pos: T.Vector3, subjects: T.Vector3[], keep: Set<string>) {
    const out: Puppet[] = [];
    for (const [id, p] of this.stage.puppets) {
      if (keep.has(id)) continue;
      const c = this.at(p, 0.6);
      if (c.distanceTo(pos) < 1.7) { out.push(p); continue; }
      for (const s of subjects) {
        const d = s.clone().sub(pos), len = d.length(); d.divideScalar(len);
        const t = c.clone().sub(pos).dot(d);
        if (t <= 0.2 || t >= len - 0.2) continue;
        const near = pos.clone().addScaledVector(d, t);
        if (Math.hypot(near.x - c.x, near.z - c.z) < 0.72 && near.y < 1.6) { out.push(p); break; }
      }
    }
    return out;
  }
  /** 둘을 옆에서 낮게 잡는 화면. 덜 가려지는 쪽을 고르고, 그래도 가리는 인형은 그림자로 물러난다. */
  private shot(a: T.Vector3, b: T.Vector3, keep: string[], o: { far?: number; high?: number; fov?: number; turn?: number[]; y?: number } = {}): Shot {
    const home = this.stage.rig.homeDir;
    let line = flat(b.clone().sub(a)); if (line.lengthSq() < 0.01) line = v3(home.z, 0, -home.x); line.normalize();
    const side = v3(-line.z, 0, line.x); if (side.dot(home) < 0) side.negate();
    const look = a.clone().add(b).multiplyScalar(0.5); look.y = Math.max(a.y, b.y) - 0.65 + (o.y ?? 0.62);
    const gap = flat(b.clone().sub(a)).length();
    const far = (o.far ?? 3) + gap * 0.8, set = new Set(keep);
    let best: Shot | null = null, cost = Infinity;
    for (const turn of o.turn ?? [0.25, -0.25, 0.6, -0.6, 0.95, -0.95]) {
      const dir = side.clone().applyAxisAngle(v3(0, 1, 0), turn);
      const pos = look.clone().addScaledVector(dir, far); pos.y = look.y + (o.high ?? 0.75);
      const c = this.blockers(pos, [a, b], set).length + Math.abs(turn) * 0.35;
      if (c < cost) { cost = c; best = { pos, look, fov: o.fov ?? 32 }; }
    }
    return best!;
  }
  private async frame(s: Shot, focus: T.Vector3[], keep: string[], dur: number, dark: number, tint?: number) {
    if (!this.full) { if (dark) await this.dark(dark * 0.45, 0.2, tint); return; }
    this.cam = true;
    this.ui.letterbox(true);
    const back = Math.max(1, 1.15 / this.stage.rig.camera.aspect);
    const pos = s.look.clone().add(s.pos.clone().sub(s.look).multiplyScalar(back));
    const hide = this.blockers(pos, focus, new Set(keep)).filter((p) => !this.shaded.includes(p));
    this.shaded.push(...hide);
    for (const p of hide) p.paint.fx.uFadeColor.value.setHex(0x1a0e2a);
    const mid = focus.reduce((m, f) => m.add(f), v3()).divideScalar(focus.length);
    this.stage.blur(mid, 0);
    // 주인공만 비추는 빛: 카메라 옆 위에서 내려온다
    const star = this.stage.world.star, away = pos.clone().sub(mid);
    star.position.copy(mid).add(v3(away.z, 0, -away.x).multiplyScalar(0.55)).addScaledVector(away, 0.6).setY(mid.y + 4.6); star.target.position.copy(mid);
    star.color.setHex(tint ?? 0xffe6c4).lerp(new T.Color(0xfff2e0), 0.6);
    const lit = star.intensity;
    await Promise.all([
      this.t.run(dur, (k) => { star.intensity = lerp(lit, 95 * dark, k); }, ease.inOut, true),
      this.stage.rig.to(s, dur),
      this.t.run(dur * 0.8, (k) => { for (const p of hide) this.fade(p, k); }, ease.linear, true),
      this.t.run(dur, (k) => { this.stage.post.u.uBlur.value = k * 0.85; }, ease.out, true),
      this.dark(dark, dur, tint),
    ]);
  }
  private fade(p: Puppet, k: number) { p.paint.fx.uFade.value = k; p.root.visible = k < 0.98; }
  private dark(k: number, dur: number, tint?: number) { const w = this.stage.world, from = w.dim; return this.t.run(dur, (x) => { w.light(lerp(from, k, x), tint); }, ease.inOut, true); }
  /** 평소 화면으로 돌아온다 */
  private async home(dur = 0.8) {
    this.ui.hush();
    const w = this.stage.world, u = this.stage.post.u;
    if (!this.cam && w.dim === 0 && !this.shaded.length) return;
    this.ui.letterbox(false);
    const hidden = this.shaded; this.shaded = [];
    const blur = u.uBlur.value, drain = u.uDrain.value, star = this.stage.world.star, lit = star.intensity;
    this.fx.spotlight(null);
    await Promise.all([
      this.cam ? this.stage.rig.back(dur) : null,
      this.dark(0, dur),
      this.t.run(dur, (k) => { star.intensity = lit * (1 - k); u.uBlur.value = blur * (1 - k); u.uDrain.value = drain * (1 - k); for (const p of hidden) this.fade(p, 1 - k); }, ease.linear, true),
    ]);
    for (const p of hidden) { p.paint.fx.uFade.value = 0; p.paint.fx.uFadeColor.value.setHex(0x6a4a90); p.root.visible = true; }
    this.stage.blur(null);
    this.cam = false;
  }
  private flash(color: number, power: number, dur = 0.25) {
    if (this.t.skipping || this.stage.rig.steady) return;
    const f = this.stage.post.u.uFlash.value, c = new T.Color(color);
    f.set(c.r, c.g, c.b, power);
    void this.t.run(dur, (k) => { f.w = power * (1 - k); }, ease.out, true);
  }

  /* ── 몸짓 ─────────────────────────────────────────── */
  private limb(p: Puppet, to: Pose, dur: number, e: Ease = ease.inOut) {
    const from: [T.Euler, V3, V3][] = Object.entries(to).map(([k, r]) => { const o = k === 'lean' ? p.doll.rotation : p.joint[k as Limb].rotation; return [o, [o.x, o.y, o.z], r]; });
    return this.t.run(dur, (k) => { for (const [o, a, b] of from) o.set(lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)); }, e);
  }
  private rest(p: Puppet, dur = 0.35) { return this.limb(p, { lean: [0, 0, 0], body: [0, 0, 0], head: [0, 0, 0], armL: [0, 0, 0], armR: [0, 0, 0] }, dur); }
  private yaw(from: T.Vector3, to: T.Vector3) { return Math.atan2(-(to.x - from.x), -(to.z - from.z)); }
  private turnTo(p: Puppet, yaw: number, dur: number) {
    const a = p.root.rotation.y; let d = (yaw - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2;
    return this.t.run(dur, (k) => { p.root.rotation.y = a + d * k; });
  }
  private face(p: Puppet, to: T.Vector3, dur = 0.3) { return this.turnTo(p, this.yaw(p.root.position, to), dur); }
  private front(p: Puppet, dur = 0.3) { return this.turnTo(p, p.faction === 'blue' ? 0 : Math.PI, dur); }
  private toCamera(p: Puppet, s: Shot, dur: number) { return this.full ? this.turnTo(p, this.yaw(p.root.position, s.pos) + 0.45, dur) : null; }
  private go(p: Puppet, to: T.Vector3, dur: number, lift = 0, e: Ease = ease.inOut) {
    const a = p.root.position.clone();
    return this.t.run(dur, (k) => { p.root.position.lerpVectors(a, to, k); p.root.position.y += Math.sin(k * Math.PI) * lift; }, e);
  }

  /* ── 이동 ─────────────────────────────────────────── */
  private async move(e: Of<'move'>) {
    const p = this.who(e.piece); if (!p) return;
    this.stage.marks.set('last', p.faction === this.view.you ? [] : [{ at: e.from, mark: 'last' }, { at: e.to, mark: 'last' }]);
    const goal = cellPos(e.to), n = dist(e.from, e.to);
    // 실에 들려 한 번에 건너간다
    this.sfx('pick');
    const s = this.fx.strings(p, 4.5); void s.show(0.12, 0.5);
    void this.limb(p, { lean: [-0.16, 0, 0], armL: [0.5, 0, -0.35], armR: [0.4, 0, 0.35] }, 0.16);
    await this.go(p, goal, 0.34 + n * 0.09, 0.5 + n * 0.1);
    this.sfx('hop');
    this.fx.smoke(goal, 4, 0x6a5a48, { size: 0.22, speed: 0.9, life: 0.5, alpha: 0.28, rise: 0.15 });
    this.stage.rig.shake(0.12);
    s.remove();
    await this.rest(p, 0.16);
  }
  private async shadow(e: Of<'move'>) {
    const p = this.who(e.piece); if (!p) return;
    this.stage.marks.set('last', p.faction === this.view.you ? [] : [{ at: e.from, mark: 'last' }, { at: e.to, mark: 'last' }]);
    const goal = cellPos(e.to), a = this.at(p, 0.5), b = goal.clone().add(v3(0, 0.5, 0));
    await this.frame(this.shot(a, b, [e.piece], { far: 4, high: 2.4 }), [a, b], [e.piece], 0.55, 0.75, 0x6a5ac0);
    await this.vanish(p);
    p.root.position.copy(goal);
    await this.appear(p);
    await this.t.wait(0.25);
    await this.home();
  }
  private async vanish(p: Puppet) {
    this.sfx('smoke');
    p.paint.fx.uFadeColor.value.setHex(0x5a3a90);
    this.fx.smoke(this.at(p, 0.2), 22, 0x120e18, { size: 0.55, alpha: 0.85 });
    this.fx.burst(this.at(p), 10, 0x8a5ae0, { shape: 'soft', speed: 0.8, gravity: -0.6, size: 0.1 });
    await this.t.run(0.42, (k) => { p.paint.fx.uFade.value = k; p.root.scale.set(1 - k * 0.25, 1 + k * 0.25, 1 - k * 0.25); }, ease.in);
    p.root.visible = false;
  }
  private async appear(p: Puppet) {
    this.sfx('smoke');
    p.root.visible = true;
    this.fx.smoke(this.at(p, 0.2), 20, 0x120e18, { size: 0.5, alpha: 0.85 });
    await this.t.run(0.32, (k) => { p.paint.fx.uFade.value = 1 - k; p.root.scale.set(0.75 + k * 0.25, 1.25 - k * 0.25, 0.75 + k * 0.25); }, ease.out);
    p.paint.fx.uFade.value = 0;
  }

  /* ── 처형 ─────────────────────────────────────────── */
  private async strike(e: Of<'strike'>, rest: GameEvent[]) {
    const victim = this.who(e.target); if (!victim) return;
    const dead = rest.find((x): x is Of<'death'> => x.t === 'death');
    if (!e.by) return this.unseen(e, victim, dead);
    const by = this.who(e.by); if (!by) return;
    const keep = [e.by, e.target, ...(e.outcome === 'double' && dead ? [dead.piece.id] : [])];
    const a = this.at(by), b = this.at(victim), origin = by.root.position.clone();
    const dir = flat(b.clone().sub(a)).normalize();
    this.sfx('dread');
    await Promise.all([this.frame(this.shot(a, b, keep), [a, b], keep, 0.75, 0.72, 0xffb070), this.face(by, b, 0.5), this.face(victim, a, 0.6)]);
    const strings = this.fx.strings(victim); void strings.show(0.3);

    const finish = () => this.land(e, victim, dead, strings, dir);
    const sniped = by.type === 'archer';
    if (sniped) await this.shoot(by, victim, finish);
    else if (by.type === 'assassin') await this.backstab(by, victim, dir, finish);
    else await this.melee(by, victim, dir, finish);

    await this.t.wait(0.35);
    await Promise.all([by.type === 'archer' ? null : this.go(by, origin, 0.4, 0.3), this.rest(by, 0.35), this.front(by, 0.4), this.gone.has(e.target) ? null : this.rest(victim, 0.3), this.gone.has(e.target) ? null : this.front(victim, 0.4)]);
    if (!(dead?.vip)) await this.home();
  }

  /** 칼이 닿는 순간. 시간이 느려지고, 색이 빠지고, 붉은 것만 남는다. */
  private async land(e: Of<'strike'>, victim: Puppet, dead: Of<'death'> | undefined, strings: ReturnType<Director['fx']['strings']>, dir: T.Vector3) {
    if (e.outcome === 'blessed') { strings.remove(); return this.ward(victim, dir); }
    if (e.outcome === 'double' && dead) { strings.remove(); return this.understudy(victim, dead, dir); }
    await this.kill(victim, dir, strings, dead?.vip === true);
  }
  private async kill(p: Puppet, dir: T.Vector3, strings: ReturnType<Director['fx']['strings']>, vip = false) {
    const u = this.stage.post.u, cell = this.cell(p), at = this.at(p, 0.72);
    this.gone.add(p.id);
    this.sfx('impact'); this.flash(0xfff0e0, 0.5, 0.14); this.stage.rig.shake(vip ? 2 : 1.3);
    this.fx.blood(at, dir, vip ? 230 : 150);
    this.stage.fx.stain(cell, dir, vip ? 1.5 : 1.2);
    if (this.full) {
      u.uDrain.value = 1; u.uSplit.value = 0.02;
      void this.t.run(0.5, (k) => { u.uSplit.value = 0.02 * (1 - k); }, ease.out, true);
      this.t.scale = 0.1;
      await this.limb(p, { lean: [0.25, 0, 0.12], head: [0.5, 0, 0.2], armL: [0.3, 0, -1], armR: [0.3, 0, 1] }, 0.05, ease.out);
      await this.t.wait(vip ? 0.55 : 0.32, true);
    }
    this.sfx('snap'); strings.cut();
    if (this.full) await this.t.wait(0.12, true);
    this.t.scale = 1;
    this.stage.forget(p.id);
    this.fx.collapse(p, dir.clone().multiplyScalar(1.5), cellY(cell.r), vip ? 1.25 : 1);
    await this.t.wait(0.75);
    void this.t.run(0.6, (k) => { u.uDrain.value = Math.min(u.uDrain.value, 1 - k); }, ease.linear, true);
    void this.t.wait(0.5).then(() => this.fx.ashes(p, 1.1));
  }
  private cell(p: Puppet): Cell { const q = p.root.position; return { r: Math.round(4.5 - q.z), c: Math.round(q.x + 4.5) }; }

  /** 축복: 빛의 돔이 칼을 튕겨 낸다 */
  private async ward(p: Puppet, dir: T.Vector3) {
    this.sfx('shield'); this.flash(0xfff0d0, 0.4, 0.3); this.stage.rig.shake(0.9);
    const m = new T.Mesh(new T.IcosahedronGeometry(0.85, 2), new T.MeshBasicMaterial({ color: new T.Color(2.4, 1.8, 0.8), wireframe: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false }));
    m.position.copy(this.at(p, 0.65)); this.stage.world.scene.add(m);
    this.fx.burst(this.at(p, 0.7).addScaledVector(dir, -0.6), 70, 0xffd070, { speed: 3.4, size: 0.1, life: 1 });
    this.fx.shock(p.root.position.clone().add(v3(0, 0.05, 0)), 0xffd070, 1.8);
    if (this.full) { this.t.scale = 0.2; await this.t.wait(0.4, true); this.t.scale = 1; }
    this.stage.badge(p.id, 'halo', false);
    this.fx.burst(this.at(p, 0.7), 60, 0xffe6a0, { speed: 2.6, size: 0.09, shape: 'shard', gravity: 5, life: 1.1 });
    await this.t.run(0.55, (k) => { m.scale.setScalar(1 + k * 0.5); (m.material as T.MeshBasicMaterial).opacity = 1 - k; m.rotation.y = k * 0.6; }, ease.out);
    m.removeFromParent(); m.geometry.dispose(); (m.material as T.Material).dispose();
    this.ui.caption('축복이 칼을 막았다', '기적은 한 번뿐이다.', 'gold');
    await this.t.wait(0.7);
  }
  /** 대역: 옷만 같은 농노가 자리를 바꿔 선다 */
  private async understudy(p: Puppet, dead: Of<'death'>, dir: T.Vector3) {
    const serf = this.who(dead.piece.id); if (!serf) return;
    const a = p.root.position.clone(), b = serf.root.position.clone();
    this.sfx('smoke');
    for (const x of [a, b]) this.fx.smoke(x.clone().add(v3(0, 0.3, 0)), 22, 0x16121c, { size: 0.55, alpha: 0.9 });
    await this.t.wait(0.14);
    p.root.position.copy(b); serf.root.position.copy(a);
    const s = this.fx.strings(serf); void s.show(0.1);
    this.ui.caption('대역', '남의 옷을 입은 농노였다.', 'shadow');
    await this.t.wait(0.25);
    await this.kill(serf, dir, s);
    await this.go(p, a, 0.3, 0.2);
    p.root.position.copy(a);
  }

  /** 붙어서 치기: 기물마다 무기와 몸짓이 다르다 */
  private async melee(p: Puppet, victim: Puppet, dir: T.Vector3, hit: () => Promise<void>) {
    const near = victim.root.position.clone().addScaledVector(dir, -0.8); near.y = p.root.position.y;
    const crowd: Puppet[] = [];
    if (p.type === 'serf' && !p.militia) for (const q of this.stage.puppets.values()) if (q !== p && q.type === 'serf' && q.faction === p.faction && q.root.position.distanceTo(p.root.position) < 1.6) crowd.push(q);
    let wind: Pose, blow: Pose, color = 0xffe0a0, rolls = [0.4], sound: Sfx = 'slash';
    if (p.type === 'lord') { wind = { armR: [2.7, 0, 0.25], armL: [0.2, 0, -0.5], lean: [0.2, 0, 0] }; blow = { armR: [0.35, 0, -0.1], lean: [-0.34, 0, 0] }; rolls = [1.5]; color = 0xffc850; }
    else if (p.type === 'paladin') { wind = { armR: [1.9, 0.9, 0.7], armL: [0.6, 0, 0.1], lean: [0.12, -0.4, 0] }; blow = { armR: [0.9, -1.1, -0.3], lean: [-0.26, 0.45, 0] }; rolls = [0.15]; color = 0xe8f0ff; }
    else if (p.type === 'spy') { wind = { armR: [-0.7, 0, 0.3], head: [0.15, 0, 0.25], lean: [0.05, 0.3, 0] }; blow = { armR: [1.35, 0, -0.25], lean: [-0.3, -0.25, 0] }; rolls = []; sound = 'thrust'; }
    else { wind = { armR: [-0.5, 0, 0], lean: [0.16, 0, 0] }; blow = { armR: [1.15, 0, -0.1], lean: [-0.36, 0, 0] }; rolls = []; sound = 'thrust'; }
    this.sfx('draw');
    await Promise.all([this.limb(p, wind, 0.42), ...crowd.map((q) => Promise.all([this.face(q, victim.root.position, 0.35), this.limb(q, { armR: [1.1, 0, 0], lean: [-0.15, 0, 0] }, 0.4)]))]);
    await this.t.wait(p.type === 'lord' ? 0.28 : 0.15);
    this.sfx(sound);
    const facing = p.root.quaternion.clone();
    for (const r of rolls) this.fx.slash(this.at(victim, 0.75).addScaledVector(dir, -0.25), facing.clone().multiply(new T.Quaternion().setFromEuler(new T.Euler(-0.3, 0, 0))), r, color, 0.95);
    if (p.type === 'lord') { this.fx.shock(near.clone().add(v3(0, 0.06, 0)), 0xffb840, 2.2); this.fx.burst(this.at(victim, 1), 26, 0xffc850, { speed: 3 }); }
    if (p.type === 'paladin') this.fx.burst(this.at(victim, 0.8), 30, 0xdfe8ff, { speed: 3.2, size: 0.07 });
    if (p.type === 'spy') this.fx.burst(this.at(victim, 0.7), 14, 0xb07aff, { speed: 1.6, shape: 'soft' });
    await Promise.all([this.go(p, near, 0.13, 0, ease.in), this.limb(p, blow, 0.13, ease.in)]);
    await hit();
    for (const q of crowd) { void this.rest(q); void this.front(q); }
  }
  /** 자객: 연기로 사라졌다가 등 뒤에서 나타난다 */
  private async backstab(p: Puppet, victim: Puppet, dir: T.Vector3, hit: () => Promise<void>) {
    await this.limb(p, { lean: [-0.25, 0, 0], armL: [0.7, 0, -0.4], armR: [0.7, 0, 0.4], head: [0.2, 0, 0] }, 0.28);
    await this.vanish(p);
    await this.t.wait(0.3);
    // 등 뒤 허공. 그 칸이 막혀 있어도 그림자는 선다.
    p.root.position.copy(victim.root.position).addScaledVector(dir, 0.72); p.root.position.y = victim.root.position.y + 0.12;
    p.root.rotation.y = this.yaw(p.root.position, victim.root.position);
    p.pose({ armR: [2.2, 0, 0.8], armL: [2.2, 0, -0.8] });
    await this.appear(p);
    void this.limb(victim, { head: [0, 0.7, 0] }, 0.12);
    await this.t.wait(0.16);
    const q = p.root.quaternion.clone();
    this.sfx('slash');
    for (const r of [0.75, 2.4]) this.fx.slash(this.at(victim, 0.78).addScaledVector(dir, 0.2), q, r, 0xff5a50, 0.95, 0.36);
    await this.limb(p, { armR: [0.6, 0, -0.9], armL: [0.6, 0, 0.9], lean: [-0.3, 0, 0] }, 0.1, ease.in);
    await hit();
    await this.vanish(p);
    p.root.scale.setScalar(1);
    p.root.visible = true; p.paint.fx.uFade.value = 0;
  }
  /** 궁수: 화살의 눈으로 날아간다 */
  private async shoot(p: Puppet, victim: Puppet, hit: () => Promise<void>) {
    this.sfx('draw');
    await this.limb(p, { armL: [0.35, 0, 0], armR: [0.75, -0.5, 0.2], lean: [0.08, -0.25, 0] }, 0.5);
    await this.t.wait(0.3);
    const hand = p.joint.armL.localToWorld(v3(...p.hands.L));
    const goal = this.at(victim, 0.78), way = goal.clone().sub(hand), len = way.length(), dir = way.clone().normalize();
    const arrow = arrowMesh(); arrow.position.copy(hand); arrow.quaternion.setFromUnitVectors(v3(0, 0, -1), dir); this.stage.world.scene.add(arrow);
    const side = v3(-dir.z, 0, dir.x); if (side.dot(this.stage.rig.homeDir) < 0) side.negate();
    this.sfx('arrow');
    void this.limb(p, { armR: [0.4, 0.5, 0.5], lean: [0, 0.1, 0] }, 0.12, ease.out);
    const dur = this.full ? 0.75 : 0.22, prev = hand.clone();
    this.stage.blur(goal, this.stage.post.u.uBlur.value);
    const fly = this.t.run(dur, (k) => {
      arrow.position.copy(hand).addScaledVector(way, k); arrow.position.y += Math.sin(k * Math.PI) * 0.05 * len;
      if (!this.t.skipping) for (let i = 0; i < 5; i++) this.fx.glow.add(arrow.position.clone().lerp(prev, i / 5), v3(), { life: 0.32, size: 0.045, grow: 0.1, color: 0xffc870, shape: 'soft', power: 0.8 });
      prev.copy(arrow.position);
    }, (t) => (t < 0.75 ? t * 0.8 : 0.6 + ((t - 0.75) / 0.25) * 0.4));
    if (this.full) void this.stage.rig.follow(() => ({ pos: arrow.position.clone().addScaledVector(dir, -1.5).addScaledVector(side, 0.75).add(v3(0, 0.42, 0)), look: arrow.position.clone().addScaledVector(dir, 1.6), fov: 46 }), dur, (t) => Math.min(1, t * 2.6));
    await fly;
    arrow.removeFromParent();
    await hit();
  }

  /** 당한 쪽의 화면: 범인은 보이지 않는다. 어둠에서 가위가 내려와 실을 끊는다. */
  private async unseen(e: Of<'strike'>, victim: Puppet, dead: Of<'death'> | undefined) {
    await this.snip(victim, dead, async (strings) => {
      const dir = this.stage.rig.homeDir.negate().add(v3((Math.random() - 0.5) * 0.8, 0, 0)).normalize();
      await this.land(e, victim, dead, strings, dir);
    });
    if (!dead?.vip) await this.home();
  }
  private async snip(p: Puppet, dead: Of<'death'> | undefined, cut: (s: ReturnType<Director['fx']['strings']>) => Promise<void>) {
    const at = this.at(p), home = this.stage.rig.homeDir;
    const keep = [p.id, ...(dead ? [dead.piece.id] : [])];
    const right = v3(home.z, 0, -home.x);
    this.sfx('dread');
    const shot = this.shot(at, at, keep, { far: 4.5, high: 0.1, fov: 37, y: 1.28, turn: [0, 0.35, -0.35, 0.7, -0.7] });
    // 쓰러질 인형이 객석을 돌아본다
    await Promise.all([this.frame(shot, [at], keep, 0.8, 0.93, 0x9aa8ff), this.toCamera(p, shot, 0.7)]);
    this.fx.spotlight(p.root.position, this.full ? 0.14 : 0.1, 0xffe2b0);
    const strings = this.fx.strings(p); void strings.show(0.35);
    void this.limb(p, { head: [-0.25, 0, 0] }, 0.5);
    const g = this.fx.shears;
    const cutAt = p.root.position.clone().add(v3(0, p.top + 0.62, 0));
    // 날이 옆으로 누워 실을 문다
    const face = this.full ? flat(shot.pos.clone().sub(shot.look)).normalize() : home;
    const across = v3(face.z, 0, -face.x); if (across.dot(right) < 0) across.negate();
    const up = across.clone().negate();
    const m = new T.Matrix4().makeBasis(new T.Vector3().crossVectors(up, face), up, face);
    g.quaternion.setFromRotationMatrix(m); g.scale.setScalar(1.15);
    const hinge = cutAt.clone().addScaledVector(up, -0.75);
    g.visible = !this.t.skipping; this.fx.shearsGlow(0.9); this.fx.openShears(0.42);
    this.sfx('descend');
    await this.t.run(0.85, (k) => { g.position.copy(hinge).add(v3(0, (1 - k) * 4.5, 0)).addScaledVector(across, (1 - k) * 1.4); }, ease.out);
    await this.t.run(0.22, (k) => { this.fx.openShears(0.42 + k * 0.12); });
    await this.t.run(0.06, (k) => { this.fx.openShears(0.54 * (1 - k)); }, ease.in);
    this.sfx('shears');
    this.fx.burst(cutAt, 34, 0xffd890, { speed: 3, size: 0.09, life: 0.7 });
    await cut(strings);
    void this.t.run(0.7, (k) => { g.position.y = hinge.y + k * 5; this.fx.openShears(k * 0.3); }, ease.in).then(() => { g.visible = false; });
    this.fx.spotlight(null);
    if (!this.gone.has(p.id)) await Promise.all([this.rest(p, 0.25), this.front(p)]);
  }

  private async death(e: Of<'death'>, you: Faction) {
    const mine = e.piece.owner === you, name = PIECES[e.piece.type].name;
    if (!this.gone.has(e.piece.id)) {
      const p = this.who(e.piece.id); if (!p) return;
      if (e.cause === 'poison') await this.succumb(p);
      else await this.snip(p, e, (s) => this.kill(p, this.stage.rig.homeDir.negate(), s, false));
    }
    if (e.cause === 'switch') { this.ui.caption(`${name} 숙청`, mine ? '알려진 이름을 스스로 지웠다.' : `${FACTION_NAME[e.piece.owner]}이 자기 인형의 실을 끊었다.`, 'shadow'); await this.t.wait(1.2, true); return this.home(); }
    if (e.censored && !mine) { this.ui.caption('██████', '검열되었다. VIP였는지는 알 수 없다.', 'shadow'); this.sfx('seal'); await this.t.wait(1.2, true); return this.home(); }
    if (e.vip) {
      // 봉투 속의 이름이 드러난다: 왕관이 솟아 깨진다
      const at = cellPos(e.piece, 0.9);
      const crown = this.crown(at);
      this.sfx('crown');
      this.ui.caption(mine ? '당신의 VIP가 쓰러졌다' : 'VIP 암살', `${subject(`${FACTION_NAME[e.piece.owner]}의 ${name}`)} 봉투 속의 이름이었다.`, mine ? 'blood' : 'gold');
      this.fx.burst(at, 50, 0xffc850, { speed: 2.6, up: 0.7, life: 1.3 }); this.fx.shock(cellPos(e.piece, 0.06), mine ? 0xff3020 : 0xffc850, 2.8, 0.9);
      await this.t.run(1.1, (k) => { crown.position.y = at.y + k * 0.5; crown.rotation.y = k * 5; crown.scale.setScalar(1.4 + k * 0.8); }, ease.out);
      this.fx.burst(crown.position, 70, 0xffd070, { shape: 'shard', speed: 3.2, gravity: 6, life: 1.2 }); this.sfx('snap');
      crown.removeFromParent();
      await this.t.wait(0.7, true);
      return this.home();
    }
  }
  private crown(at: T.Vector3) {
    const holder = new T.Group(); holder.position.copy(at);
    const c = this.fx.crown(); holder.add(c); this.stage.world.scene.add(holder);
    return holder;
  }

  /* ── 매수 ─────────────────────────────────────────── */
  private async bribe(e: Of<'bribe'>, you: Faction) {
    const by = this.who(e.by), p = this.who(e.target); if (!by || !p) return;
    const a = this.at(by), b = this.at(p), keep = [e.by, e.target];
    await Promise.all([this.frame(this.shot(a, b, keep, { far: 3.1, high: 0.6 }), [a, b], keep, 0.75, 0.6, 0xffc060), this.face(by, b, 0.4), this.face(p, a, 0.5)]);
    await this.limb(by, { armR: [1.3, 0, 0.1], lean: [-0.12, 0, 0] }, 0.3);
    const hand = by.joint.armR.localToWorld(v3(...by.hands.R)), floor = cellY(this.cell(p).r);
    this.sfx('coins');
    const n = Math.min(26, 8 + e.cost * 3);
    this.fx.pay(hand, p.root.position.clone().add(v3(0, 0.1, 0)).addScaledVector(flat(a.clone().sub(b)).normalize(), 0.42), n, floor, 0.12);
    await this.t.wait(0.75);
    await this.limb(p, { head: [-0.45, 0, 0] }, 0.25);
    await this.t.wait(0.25);
    if (e.outcome === 'ok') {
      const s = this.fx.strings(p, 5.5, 0xffd060);
      this.sfx('strings');
      await s.drop(0.45);
      for (const x of p.anchors()) this.fx.burst(p.doll.localToWorld(x), 12, 0xffd070, { speed: 1.2, life: 0.6 });
      this.stage.rig.shake(0.5);
      // 실이 당겨지며 몸이 들린다
      await Promise.all([this.t.run(0.22, (k) => { p.doll.position.y = k * 0.16; }, ease.back), this.limb(p, { head: [0.35, 0, 0], armL: [1.7, 0, -0.9], armR: [1.7, 0, 0.9], lean: [0.1, 0, 0] }, 0.22, ease.back)]);
      this.flash(0xffe8c0, 0.32, 0.35); this.sfx('truth');
      this.fx.burst(this.at(p), 70, 0xffc850, { speed: 2.4, up: 0.6, life: 1.1 }); this.fx.shock(p.root.position.clone().add(v3(0, 0.05, 0)), 0xffc850, 1.9);
      const yaw = p.root.rotation.y;
      p.dress(e.faction); p.root.rotation.y = yaw;
      p.pose({ head: [0.35, 0, 0], armL: [1.7, 0, -0.9], armR: [1.7, 0, 0.9] });
      this.ui.caption('매수 성공', `${subject(PIECES[p.type].name)} ${FACTION_NAME[e.faction]}의 실을 받았다.`, 'gold');
      await Promise.all([this.t.run(0.7, (k) => { p.root.rotation.y = lerp(yaw, e.faction === 'blue' ? 0 : Math.PI, k); }), this.t.run(0.5, (k) => { p.doll.position.y = 0.16 * (1 - k); }, ease.bounce), this.rest(p, 0.5)]);
      this.stage.badge(p.id, 'strings', true);
      s.remove();
      await this.t.wait(0.4, true);
    } else {
      // 금화를 쳐낸다
      await this.limb(p, { armR: [1.2, 1, 0.6], lean: [0, 0.35, 0], head: [0, 0.3, 0] }, 0.18);
      this.sfx('spurn'); this.stage.rig.shake(0.7);
      void this.limb(p, { armR: [1, -1, -0.2], lean: [-0.15, -0.4, 0], head: [0.1, 0, 0] }, 0.1, ease.in);
      this.fx.pay(this.at(p, 0.35), a.clone().setY(floor), n, floor, 0.9);
      void this.limb(by, { lean: [0.25, 0, 0], armR: [0.6, 0, 0.5] }, 0.2);
      const known = e.outcome === 'vip';
      if (known) {
        await this.t.wait(0.3);
        this.stage.tint(p, 'expose'); this.sfx('crown'); this.flash(0xff4030, 0.35, 0.4);
        const c = this.crown(this.at(p, p.top + 0.25)); this.fx.burst(this.at(p, p.top + 0.3), 40, 0xffd070, { speed: 1.8 });
        this.ui.caption(e.faction === you ? 'VIP를 찾았다' : '금화를 짓밟았다', e.faction === you ? '충성이 너무 깊다. 이 자가 봉투 속의 이름이다.' : '충성이 너무 깊어, 정체를 들켰다.', e.faction === you ? 'gold' : 'blood');
        await this.t.run(1.3, (k) => { c.rotation.y = k * 4; c.scale.setScalar(1 + ease.back(Math.min(1, k * 2)) * 0.5); }, ease.linear);
        c.removeFromParent(); this.stage.tint(p, 'none');
      } else { this.ui.caption('거절당했다', '피로 쓴 서약은 금으로 지울 수 없다.', 'blood'); await this.t.wait(1.2, true); }
      await Promise.all([this.rest(p), this.front(p)]);
    }
    await Promise.all([this.rest(by), this.front(by)]);
    await this.home();
  }

  /* ── 능력 ─────────────────────────────────────────── */
  private async royal(e: Of<'royal'>) {
    const p = this.who(e.piece); if (!p) return;
    const at = this.at(p), ids = [e.piece, ...e.rooted, ...e.commanded];
    const shot = this.shot(at, at, ids, { far: 5, high: 2.1, fov: 34 });
    await Promise.all([this.frame(shot, [at], ids, 0.7, 0.5), this.toCamera(p, shot, 0.6)]);
    this.sfx('horn');
    await this.limb(p, { armR: [2.6, 0, 0.2], armL: [0.8, 0, -0.9], lean: [0.12, 0, 0], head: [0.15, 0, 0] }, 0.45, ease.back);
    const orb = p.joint.armR.localToWorld(v3(0.13, 0.36, -0.24));
    this.fx.burst(orb, 40, 0xffd060, { speed: 2.2, life: 0.9 });
    await this.t.wait(0.25);
    await this.limb(p, { armR: [1.1, 0, 0], lean: [-0.2, 0, 0] }, 0.12, ease.in);
    this.stage.rig.shake(1); this.flash(0xffe0a0, 0.35, 0.35);
    for (const [k, s] of [[0, 2.4], [0.1, 1.7], [0.2, 1.1]]) void this.t.wait(k).then(() => this.fx.shock(p.root.position.clone().add(v3(0, 0.06, 0)), 0xffc040, s, 0.8, 2.4));
    await this.t.wait(0.2);
    if (e.rooted.length) this.sfx('chain');
    for (const id of e.rooted) {
      const q = this.who(id), o = this.stage.badge(id, 'chain', true); if (!q || !o) continue;
      void this.limb(q, { lean: [-0.2, 0, 0], head: [-0.35, 0, 0] }, 0.3);
      void this.t.run(0.45, (k) => { o.position.y = (1 - k) * 1.6; o.rotation.y = (1 - k) * 5; o.scale.setScalar(1 + (1 - k) * 0.7); }, ease.bounce);
    }
    for (const id of e.commanded) { const q = this.who(id); if (!q) continue; this.stage.tint(q, 'command'); this.fx.burst(this.at(q), 26, 0xffc850, { speed: 1.5, up: 0.8 }); void this.limb(q, { armR: [2.4, 0, 0.2] }, 0.3); }
    this.ui.caption('왕가의 지휘', e.rooted.length ? `적 ${e.rooted.length}명의 발이 묶였다.` : '전열이 갖춰졌다.', 'gold');
    await this.t.wait(1);
    for (const id of [...e.rooted, ...e.commanded, e.piece]) { const q = this.who(id); if (q) void this.rest(q); }
    void this.front(p);
    await this.home();
  }
  private async interrogate(e: Of<'interrogate'>, you: Faction) {
    const by = this.who(e.by), p = this.who(e.target); if (!by || !p) return;
    const a = this.at(by), b = this.at(p), keep = [e.by, e.target];
    await Promise.all([this.frame(this.shot(a, b, keep, { far: 3.1, high: 0.4, fov: 32, y: 0.78 }), [a, b], keep, 0.8, 0.94, 0x8a7ad0), this.face(by, b), this.face(p, a)]);
    this.fx.spotlight(p.root.position, this.full ? 0.2 : 0.12, 0xfff0d0);
    this.sfx('whisper');
    void this.limb(p, { head: [-0.2, 0.4, 0] }, 0.6);
    await this.limb(by, { lean: [-0.32, 0, 0], armL: [1.1, 0, 0.3], armR: [0.9, 0, 0], head: [0, 0, 0.2] }, 0.5);
    for (let i = 0; i < 3; i++) { this.fx.shock(p.root.position.clone().add(v3(0, 0.05, 0)), 0x9a78ff, 1.2, 0.6, 1.3); await this.t.wait(0.33); }
    if (e.faction === you && e.vip !== null) {
      this.sfx('truth');
      if (e.vip) {
        const c = this.crown(this.at(p, p.top + 0.25));
        this.flash(0xffe0a0, 0.4); this.fx.burst(this.at(p, p.top + 0.3), 50, 0xffd070, { speed: 2 });
        this.ui.caption('이 자가 VIP다', '첩자의 귀에 이름이 흘러들었다.', 'gold');
        await this.t.run(1.4, (k) => { c.rotation.y = k * 4; }, ease.linear); c.removeFromParent();
      } else { this.ui.caption('VIP가 아니다', '적어도, 그렇게 말했다.', 'shadow'); await this.t.wait(1.2, true); }
    } else { this.ui.caption('심문', e.faction === you ? '' : '당신의 인형이 무언가를 말했다. 무엇인지는 알 수 없다.', 'shadow'); await this.t.wait(1.1, true); }
    this.fx.spotlight(null);
    await Promise.all([this.rest(by), this.rest(p), this.front(by), this.front(p)]);
    await this.home();
  }
  private async bless(e: Of<'bless'>) {
    const by = this.who(e.by), p = this.who(e.target); if (!by || !p) return;
    const a = this.at(by), b = this.at(p), keep = [e.by, e.target];
    await Promise.all([this.frame(this.shot(a, b, keep, { far: 3.4, high: 0.9 }), [a, b], keep, 0.65, 0.62, 0xffe8c0), this.face(by, b)]);
    this.sfx('bless');
    void this.limb(by, { armR: [1.5, 0, 0.1], armL: [1.4, 0, -0.3], head: [0.3, 0, 0] }, 0.5);
    this.fx.spotlight(p.root.position, 0.01, 0xffe2a0);
    void this.limb(p, { head: [-0.4, 0, 0] }, 0.5);
    await this.t.run(0.6, (k) => { this.fx.spotlight(p.root.position, k * 0.28, 0xffe2a0); }, ease.out);
    for (let i = 0; i < 34 && !this.t.skipping; i++) this.fx.glow.add(p.root.position.clone().add(v3((Math.random() - 0.5) * 0.9, Math.random() * 2.8, (Math.random() - 0.5) * 0.9)), v3(0, -0.35 - Math.random() * 0.4, 0), { life: 1 + Math.random(), size: 0.045, color: 0xffe0a0, power: 1.9, shape: 'spark' });
    const halo = this.stage.badge(p.id, 'halo', true);
    if (halo) { const y = halo.position.y; await this.t.run(0.6, (k) => { halo.position.y = y + (1 - k) * 2; halo.scale.setScalar(1 + (1 - k) * 1.6); }, ease.out); }
    if (e.cured) { this.stage.tint(p, 'none'); this.fx.burst(this.at(p), 40, 0x7ad050, { shape: 'soft', gravity: -1, speed: 1 }); }
    this.fx.shock(p.root.position.clone().add(v3(0, 0.05, 0)), 0xffe0a0, 1.5, 0.8);
    await this.t.wait(0.5);
    await Promise.all([this.rest(by), this.rest(p), this.front(by)]);
    await this.home();
  }

  /* ── 카드 ─────────────────────────────────────────── */
  private async card(e: Of<'card'>, you: Faction) {
    if (this.t.skipping) return;
    this.sfx('card');
    this.ui.card(e, e.faction === you);
    await this.t.wait(0.55, true);
    this.sfx('seal');
    await this.t.wait(e.faction === you ? 0.75 : 1.35, true);
    this.ui.uncard();
    await this.t.wait(0.2, true);
    if (!e.card) return;
    if (e.card === 'famine') await this.mood(0x6a7a40, 'bell', () => { for (let i = 0; i < 60; i++) this.fx.dust.add(v3((Math.random() - 0.5) * 11, 2.5 + Math.random() * 2, (Math.random() - 0.5) * 11), v3(0.5, -1.1, 0.2), { life: 1.8, size: 0.07, color: 0x7a6a3a, shape: 'shard', alpha: 0.9 }); });
    if (e.card === 'curfew') await this.mood(0x4a66c0, 'bell');
    if (e.card === 'silver') { this.sfx('coins'); await this.t.wait(0.4); }
    if (e.card === 'oath' || e.card === 'double') { const p = this.who(e.pieces[0]); if (p) { this.sfx(e.card === 'oath' ? 'seal' : 'smoke'); this.fx.shock(p.root.position.clone().add(v3(0, 0.05, 0)), e.card === 'oath' ? 0xff4030 : 0x9a78ff, 1.3); this.fx.burst(this.at(p), 26, e.card === 'oath' ? 0xff6040 : 0x9a78ff, { speed: 1.5 }); await this.t.wait(0.5); } }
  }
  /** 무대 전체의 빛이 한 번 바뀌었다 돌아온다 */
  private async mood(tint: number, s: Sfx, more?: () => void) {
    this.sfx(s);
    if (!this.t.skipping) more?.();
    await this.dark(0.72, 0.5, tint); await this.t.wait(0.7, true); await this.dark(0, 0.6);
  }
  private async report(e: Of<'report'>) {
    const ps = e.pieces.map((id) => this.who(id)).filter((p): p is Puppet => !!p);
    this.sfx('whisper');
    await this.dark(0.75, 0.4, 0x8a7ad0);
    for (const p of ps) { this.stage.tint(p, 'expose'); this.fx.shock(p.root.position.clone().add(v3(0, 0.05, 0)), e.any ? 0xff5040 : 0x9a78ff, 1.2, 0.8); await this.t.wait(0.3); }
    this.sfx('truth');
    this.ui.caption(e.any ? '셋 중에 VIP가 있다' : '셋 중에 VIP는 없다', '밀정의 보고', e.any ? 'gold' : 'shadow');
    await this.t.wait(1.6, true);
    for (const p of ps) this.stage.tint(p, 'none');
    await this.home(0.5);
  }
  private purse(f: Faction) { return v3(f === 'blue' ? 5.4 : -5.4, 0.3, f === 'blue' ? 5.3 : -5.3); }
  private async tax(f: Faction, amount: number, you: Faction) {
    this.sfx('coins');
    for (const p of this.view.pieces) if (p.owner === f && pays(p)) this.fx.pay(cellPos(p, 0.8), this.purse(f), 3, 0.1, 0.1);
    this.gain(f, amount, you);
    await this.t.wait(0.9);
  }
  private gain(f: Faction, n: number, you: Faction) {
    if (!n || this.t.skipping) return;
    const p = this.stage.screen({ r: f === 'blue' ? 0 : 9, c: f === 'blue' ? 9 : 0 }, 0.6);
    this.ui.float(p, `+${n}`, f === you ? 'gold' : 'plain');
  }
  private async militia(id: string) {
    const p = this.who(id); if (!p) return;
    this.sfx('horn');
    this.fx.smoke(this.at(p, 0.2), 20, 0x5a4a38, { size: 0.5 });
    await this.t.wait(0.14);
    p.dress(p.faction, true); this.fx.burst(this.at(p), 24, 0xffd080, { speed: 1.8 });
    await this.limb(p, { armR: [1.8, 0, 0.1] }, 0.25, ease.back); await this.t.wait(0.3); await this.rest(p);
  }
  private async poison(id: string) {
    const p = this.who(id); if (!p) return;
    const at = this.at(p);
    const shot = this.shot(at, at, [id], { far: 3.7, high: 0.45, y: 1.05, turn: [0.2, -0.2, 0.6, -0.6] });
    await Promise.all([this.frame(shot, [at], [id], 0.65, 0.8, 0x8ac060), this.toCamera(p, shot, 0.6)]);
    const cup = gobletMesh(); const top = this.at(p, p.top + 0.55), right = v3(this.stage.rig.homeDir.z, 0, -this.stage.rig.homeDir.x);
    cup.position.copy(top).addScaledVector(right, 0.22); this.stage.world.scene.add(cup);
    await this.t.run(0.4, (k) => { cup.scale.setScalar(Math.max(0.01, k)); }, ease.back);
    this.sfx('poison');
    const q = new T.Quaternion().setFromAxisAngle(flat(this.stage.rig.homeDir), 1.9);
    void this.limb(p, { head: [0.55, 0, 0] }, 0.3);
    await this.t.run(0.45, (k) => { cup.quaternion.slerpQuaternions(new T.Quaternion(), q, k); });
    for (let i = 0; i < 26 && !this.t.skipping; i++) { this.fx.dust.add(top.clone().add(v3((Math.random() - 0.5) * 0.05, 0, (Math.random() - 0.5) * 0.05)), v3((Math.random() - 0.5) * 0.15, -0.4, 0), { life: 0.4, size: 0.05, color: 0x5ab030, shape: 'drop', gravity: 6 }); await this.t.wait(0.018); }
    this.stage.tint(p, 'poison'); this.fx.burst(this.at(p), 34, 0x6ac83a, { shape: 'soft', gravity: -0.8, speed: 0.9, life: 1.3 });
    this.ui.caption('독배', '다음 차례가 끝날 때 숨이 멎는다.', 'green');
    await this.t.run(0.35, (k) => { cup.scale.setScalar(Math.max(0.01, 1 - k)); }); cup.removeFromParent();
    await this.t.wait(0.7, true);
    await Promise.all([this.rest(p), this.front(p)]); await this.home();
  }
  /** 독이 다 퍼졌다 */
  private async succumb(p: Puppet) {
    const at = this.at(p);
    const shot = this.shot(at, at, [p.id], { far: 3.2, high: 0.5, turn: [0.2, -0.2, 0.6, -0.6] });
    await Promise.all([this.frame(shot, [at], [p.id], 0.65, 0.85, 0x7ab050), this.toCamera(p, shot, 0.6)]);
    this.sfx('poison');
    const s = this.fx.strings(p); void s.show(0.2);
    this.fx.burst(at, 40, 0x6ac83a, { shape: 'soft', gravity: -0.6, speed: 0.8, life: 1.4 }); this.fx.smoke(this.at(p, 0.4), 12, 0x2a4a18, { size: 0.5, alpha: 0.5 });
    for (const r of [0.16, -0.2, 0.24]) await this.limb(p, { lean: [0.05, 0, r], head: [0.5, 0, -r * 2], armL: [1.6, 0, 0.6], armR: [1.6, 0, -0.6] }, 0.2);
    this.gone.add(p.id); this.sfx('snap'); s.cut();
    this.stage.forget(p.id);
    this.fx.collapse(p, v3(Math.random() - 0.5, 0, Math.random() - 0.5).normalize().multiplyScalar(0.7), cellY(this.cell(p).r), 0.7);
    this.ui.caption('독배에 쓰러지다', '잔이 바닥을 굴렀다.', 'green');
    await this.t.wait(1.1);
    void this.fx.ashes(p, 1);
    await this.home();
  }
  private async exposed(v: View) {
    const p = this.who(v.me.vip);
    this.sfx('exposed'); this.flash(0xa01010, 0.3, 0.6);
    if (p) { this.stage.tint(p, 'expose'); this.fx.shock(p.root.position.clone().add(v3(0, 0.06, 0)), 0xff2018, 2, 1); }
    this.ui.caption('당신의 VIP가 노출되었다', '상대가 봉투 속의 이름을 알고 있다.', 'blood');
    await this.t.wait(1.7, true); this.ui.hush();
    if (p && this.stage.puppets.has(p.id)) this.stage.tint(p, 'none');
  }
  private async name(id: string, kind: 'crown' | 'dagger', title: string, sub: string, tone: Tone) {
    const p = this.who(id); if (!p) return;
    for (const x of this.stage.puppets.keys()) this.stage.badge(x, kind, false);
    const o = this.stage.badge(id, kind, true); if (!o) return;
    const y = o.position.y;
    this.sfx('seal'); this.ui.caption(title, `${PIECES[p.type].name}. ${sub}`, tone);
    await this.t.run(0.6, (k) => { o.position.y = y + (1 - k) * 3; }, ease.bounce);
    this.fx.shock(p.root.position.clone().add(v3(0, 0.05, 0)), kind === 'crown' ? 0xffc850 : 0xff3030, 1.5);
    await this.t.wait(0.9, true); this.ui.hush();
  }

  /* ── 판의 흐름 ─────────────────────────────────────── */
  /** 상대 인형이 실에 매달려 내려온다 */
  private async begin(after: View) {
    this.sfx('curtain');
    const foes = after.pieces.filter((p) => p.owner !== after.you);
    const list = foes.map((p) => { const u = this.who(p.id) ?? this.stage.add(p); u.root.position.y += 9; this.stage.tint(u, 'none'); return { p, u }; });
    if (this.full) { this.cam = true; this.ui.letterbox(true); const d = this.stage.rig.homeDir; await this.stage.rig.to({ pos: d.clone().multiplyScalar(1).add(v3(0, 2.6, 0)), look: d.clone().multiplyScalar(-4.4).add(v3(0, 0.9, 0)), fov: 52 }, 1); }
    await Promise.all(list.sort((a, b) => a.p.c - b.p.c).map(async ({ p, u }, i) => {
      await this.t.wait(i * 0.07);
      const s = this.fx.strings(u, 6); void s.show(0.05, 0.7);
      u.pose({ armL: [0.9, 0, -0.7], armR: [0.9, 0, 0.7] });
      await this.go(u, cellPos(p), 0.5, 0, ease.in);
      this.sfx('hop'); this.stage.rig.shake(0.35);
      this.fx.smoke(cellPos(p), 5, 0x6a5a48, { size: 0.3, speed: 1.1, life: 0.6, alpha: 0.35, rise: 0.2 });
      s.cut(3); await this.rest(u, 0.25);
    }));
    this.ui.caption('막이 올랐다', '적의 진영이 드러났다.', 'plain');
    await this.t.wait(0.8, true);
    await this.home(1);
  }
  private async turn(e: Of<'turn'>, you: Faction, after: View) {
    const mine = e.faction === you;
    this.stage.marks.set('moves', []);
    this.sfx('turn');
    const notes = [e.famine ? '흉년으로 수입이 없다' : `수입 ${e.income} 루렌`, ...(e.curfew ? ['통금령으로 AP가 줄었다'] : [])];
    this.ui.banner(mine ? '당신의 차례' : `${FACTION_NAME[e.faction]}의 차례`, mine ? notes.join(' · ') : '', mine);
    if (e.income) {
      this.sfx('coin');
      for (const p of after.pieces) if (p.owner === e.faction && (pays(p) || (PIECES[p.type].court && zoneOf(p.r) === 'court'))) this.fx.pay(cellPos(p, 0.8), this.purse(e.faction), 1, 0.1, 0.1);
      this.gain(e.faction, e.income, you);
    }
    await this.t.wait(mine ? 0.75 : 0.5);
  }
  private async court(e: Of<'court'>, after: View) {
    const info = COURT_EVENTS[e.event];
    this.sfx('bell');
    if (this.full) { this.cam = true; this.ui.letterbox(true); const d = this.stage.rig.homeDir.applyAxisAngle(v3(0, 1, 0), 0.5); void this.stage.rig.to({ pos: d.multiplyScalar(9.5).add(v3(0, 5.6, 0)), look: v3(0, 0.3, 0), fov: 40 }, 1.1); }
    this.ui.caption(info.name, info.text, 'gold');
    const rain = (n: number, color: number, o: { shape?: 'spark' | 'shard' | 'soft'; size?: number; dust?: boolean; power?: number }) => {
      if (this.t.skipping) return;
      for (let i = 0; i < n; i++) (o.dust ? this.fx.dust : this.fx.glow).add(v3((Math.random() - 0.5) * 11, 2 + Math.random() * 4, (Math.random() - 0.5) * 11), v3((Math.random() - 0.5) * 0.5, -0.9 - Math.random() * 0.8, (Math.random() - 0.5) * 0.5), { life: 2 + Math.random() * 1.2, size: o.size ?? 0.08, color, power: o.power ?? 1.6, shape: o.shape ?? 'spark' });
    };
    if (e.event === 'harvest') {
      void this.dark(0.35, 0.6, 0xffc040); rain(170, 0xd8a030, { shape: 'shard', size: 0.1, dust: true, power: 1.2 }); await this.t.wait(0.8);
      this.sfx('coins');
      for (const p of after.pieces) if (pays(p)) this.fx.pay(cellPos(p, 0.8), this.purse(p.owner), 3, 0.1, 0.1);
    } else if (e.event === 'amnesty') {
      void this.dark(0.3, 0.5, 0xe8f0ff); await this.t.wait(0.7); this.sfx('bless'); this.flash(0xfff4d8, 0.45, 0.8); rain(150, 0xfff0d0, {});
      for (const [id, p] of this.stage.puppets) { for (const b of ['chain', 'halo'] as const) this.stage.badge(id, b, false); this.stage.tint(p, 'none'); }
    } else if (e.event === 'caravan') {
      void this.dark(0.5, 0.6, 0xc080ff); rain(120, 0xc890ff, { shape: 'soft', size: 0.09 }); await this.t.wait(0.7); this.sfx('card');
    } else {
      this.sfx('horn'); void this.dark(0.2, 0.6, 0xff9040); rain(130, 0xb01828, { shape: 'shard', size: 0.1, dust: true, power: 1.4 }); rain(60, 0xffd070, {}); await this.t.wait(0.8);
      const win = e.blue ? 'blue' : e.red ? 'red' : null;
      if (win) { this.sfx('coins'); for (const p of after.pieces) if (p.owner === win && PIECES[p.type].court && zoneOf(p.r) === 'court') this.fx.pay(cellPos(p, 0.9), this.purse(win), 4, 0.2, 0.1); }
    }
    this.gain('blue', e.blue, after.you); this.gain('red', e.red, after.you);
    await this.t.wait(1.5, true);
    await this.home(0.9);
  }
  /** 진 쪽 인형의 실이 하나씩 끊기고, 카메라가 이긴 쪽을 돈다 */
  private async over(e: Of<'over'>, after: View) {
    const win = e.result.winner, you = after.you;
    this.ui.hush();
    if (!win) { this.sfx('bell'); this.ui.caption('무승부', '이 판은 다시 한다.', 'plain'); await this.t.wait(1.6, true); return; }
    const won = win === you;
    const losers = [...this.stage.puppets.values()].filter((p) => p.faction !== win);
    const heroes = [...this.stage.puppets.values()].filter((p) => p.faction === win);
    const hero = heroes.find((p) => p.id === e.orders[win].vip) ?? heroes.find((p) => p.type === 'lord') ?? heroes[0];
    const d = this.stage.rig.homeDir;
    if (this.full) { this.cam = true; this.ui.letterbox(true); void this.dark(0.6, 0.8); await this.stage.rig.to({ pos: d.clone().multiplyScalar(8.5).add(v3(0, 5.2, 0)), look: v3(0, 0.2, 0), fov: 40 }, 0.9); }
    this.sfx('dread');
    for (const p of losers.sort((a, b) => a.root.position.x - b.root.position.x)) {
      const s = this.fx.strings(p); void s.show(0.01); this.sfx('snap'); s.cut();
      this.stage.forget(p.id);
      this.fx.collapse(p, v3((Math.random() - 0.5) * 1.4, 0, (Math.random() - 0.5) * 1.4), cellY(this.cell(p).r), 0.7);
      await this.t.wait(0.13);
    }
    await this.t.wait(0.5);
    this.sfx(won ? 'win' : 'lose');
    if (hero) {
      const at = this.at(hero, 0.75);
      let orbit = 0;
      if (this.full) {
        for (const p of this.stage.puppets.values()) if (p !== hero && p.root.position.distanceTo(hero.root.position) < 3.2) { this.shaded.push(p); this.fade(p, 1); }
        this.fx.spotlight(hero.root.position, 0.16, won ? 0xffe0a0 : 0xff9080);
        // 이긴 인형의 정면에서 시작해 천천히 돈다
        const front = hero.faction === 'blue' ? Math.PI : 0;
        void this.limb(hero, { armR: [2.5, 0, 0.3], armL: [2.2, 0, -0.5], head: [0.2, 0, 0] }, 0.8, ease.back);
        this.ui.caption(won ? '승리' : '패배', won ? '실은 아직 당신의 손에 있다.' : '당신의 실이 모두 끊어졌다.', won ? 'gold' : 'blood');
        if (won) this.fx.burst(at, 90, 0xffd070, { speed: 3, up: 0.9, life: 1.6 });
        await this.stage.rig.follow(() => { const k = Math.min(1, orbit / 3.2); const a = front - 0.55 + k * 1.1; return { pos: at.clone().add(v3(Math.sin(a) * 2.9, 0.45 + k * 0.4, Math.cos(a) * 2.9)), look: at, fov: 34 }; }, 3.2, (t) => { orbit = t * 3.2; return Math.min(1, t * 3); });
      } else { this.ui.caption(won ? '승리' : '패배', '', won ? 'gold' : 'blood'); await this.t.wait(1.2, true); }
    }
    this.fx.spotlight(null);
  }
}
