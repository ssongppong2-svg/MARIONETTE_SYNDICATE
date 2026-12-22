/** 대전 한 매치: 상대에게서 온 소식을 차례대로 무대에 올리고, 누른 것을 행동으로 바꾼다. */
import { Vector3 } from 'three';
import { decide } from '../rules/ai.ts';
import { CARDS, HOME, MARKET_COST, N, PIECES } from '../rules/data.ts';
import {
  blessingsOf, bribeCost, bribesOf, cardTargets, dist, find, movesOf, questionsOf, reachOf, shadowCells, snipesOf, strikesOf, why, whyBuy, whyCard,
} from '../rules/legal.ts';
import { article } from '../rules/news.ts';
import type { Action, CardId, Cell, Faction, View } from '../rules/types.ts';
import type { Sound } from './audio.ts';
import type { Msg, Session } from './session.ts';
import { settings } from './settings.ts';
import { Director } from './stage/director.ts';
import type { Mark } from './stage/fx.ts';
import type { Stage } from './stage/stage.ts';
import { ease } from './stage/time.ts';
import { cardFace, pieceName } from './ui/bits.ts';
import { icon, pieceGlyph } from './icons.ts';
import { Hud, type HudState } from './ui/hud.ts';
import { showLetter, showResult, type Modal } from './ui/screens.ts';

type Ability = 'royal' | 'interrogate' | 'snipe' | 'bless' | 'bribe';
type Mode = { k: 'idle' } | { k: 'aim'; id: Ability } | { k: 'card'; card: CardId; picked: string[] };
const ABILITY: Record<Ability, { name: string; cost: string; text: string }> = {
  royal: { name: '왕가의 지휘', cost: '2 AP', text: PIECES.lord.active!.text },
  interrogate: { name: '심문', cost: '2 AP', text: PIECES.spy.active!.text },
  snipe: { name: '저격', cost: '2 AP', text: PIECES.archer.active!.text },
  bless: { name: '축복', cost: '1 AP', text: PIECES.priest.active!.text },
  bribe: { name: '매수', cost: '1 AP', text: '붙어 있는 적을 루렌으로 내 편으로 돌린다.' },
};
const coarse = matchMedia('(pointer: coarse)');

export class Game {
  readonly hud: Hud;
  readonly director: Director;
  private view!: View;
  private round = 0;
  private score: Record<Faction, number> = { blue: 0, red: 0 };
  private queue: Msg[] = [];
  private working = false;
  private sel: string | null = null;
  private mode: Mode = { k: 'idle' };
  private foeSel: string | null = null;
  private tab: 'news' | 'notes' = 'news';
  private drawer: HudState['drawer'] = null;
  private news: HudState['news'] = [];
  private unread = 0;
  private deadline: number | null = null;
  private pending: { kind: 'card'; card: CardId } | { kind: 'buy'; slot: number } | null = null;
  private modal: Modal | null = null;
  private hurry: (() => void) | null = null;
  private ended = false;
  private ticker: number;
  private off = new AbortController();

  constructor(private stage: Stage, private sound: Sound, private session: Session, root: HTMLElement, private ask: { leave: () => void; codex: () => void; settings: () => void; quit: (yes: () => void) => void; blocked: () => boolean }) {
    this.hud = new Hud(root, () => settings.reduce);
    this.director = new Director(stage, this.hud, (k) => sound.play(k));
    session.onMsg = (m) => { if (this.ended) return;
      // 지령서를 읽는 사이에 판이 시작되면 기다리지 않는다
      if (m.t === 'round' || (m.t === 'update' && m.view.phase !== 'deploy') || m.t === 'matchOver') this.hurry?.();
      this.queue.push(m); void this.drain();
    };
    this.listen();
    this.ticker = window.setInterval(() => this.hud.clock(this.deadline === null ? null : Math.max(0, this.deadline - Date.now())), 250);
    stage.title = false;
  }
  private get busy() { return this.working || this.director.playing; }
  /** 막이 오르는 중. 누르면 바로 열고, 누른 버튼은 열린 뒤에 실행한다. */
  private opening = false;
  private again: (() => void) | null = null;
  private skip(then: (() => void) | null = null) {
    if (this.opening) { this.again = then; this.stage.time.rush(); } else this.director.skip();
  }
  private get mine() { return this.view?.phase === 'play' && this.view.current === this.view.you; }
  private piece(id: string | null) { return id ? find(this.view.pieces, id) : undefined; }

  /* ── 소식 ─────────────────────────────────────────── */
  private async drain() {
    if (this.working) return;
    this.working = true;
    try { while (this.queue.length && !this.ended) await this.take(this.queue.shift()!); } finally { this.working = false; }
    if (this.ended) return;
    this.refresh();
    if (!this.modal) this.session.settled();
    const again = this.again; this.again = null; again?.();
  }
  private async take(m: Msg): Promise<void> {
    switch (m.t) {
      case 'round': return this.open(m);
      case 'update': {
        this.time(m.left);
        const before = this.view;
        const deploying = before.phase === 'deploy' && m.view.phase === 'deploy';
        this.cancel(false); this.hud.pop(null); this.hud.tip(null, null); this.score = m.score;
        if (deploying) {
          // 아직 보내지 않은 내 배치는 그대로 둔다
          if (!m.view.me.deployed) for (const p of m.view.pieces) { const q = find(before.pieces, p.id); if (q) { p.r = q.r; p.c = q.c; } }
          this.view = m.view; if (m.events.some((e) => e.t === 'deployed' && e.faction !== m.view.you)) this.hud.toast('상대가 배치를 마쳤다.'); this.stage.sync(m.view); this.refresh(); return; }
        // 돈이나 손패는 먼저 바꾸고, 판 위의 일은 연출이 끝난 뒤 맞춘다
        this.view = m.view;
        const known = [...before.pieces, ...before.fallen, ...m.view.pieces, ...m.view.fallen];
        let turn = before.turn;
        for (const e of m.events) {
          if (e.t === 'turn') turn++;
          const a = article(e, m.view.you, (id) => { const old = find(before.pieces, id) ?? find(known, id); return old && { type: old.type, owner: old.owner }; }, turn);
          if (a) { this.news.unshift({ turn, a }); this.unread++; }
        }
        this.refresh();
        this.hud.clock(null);
        await this.director.play(m.events, before, m.view);
        if (this.sel && (!this.piece(this.sel) || this.piece(this.sel)!.owner !== m.view.you)) this.sel = null;
        if (m.view.phase === 'over') await this.finish();
        return;
      }
      case 'waiting': this.modal?.note?.('상대를 기다리는 중…'); return;
      case 'denied': this.hud.toast(m.text); this.sound.play('error'); this.stage.sync(this.view); return;
      case 'foe': this.hud.toast(m.online ? '상대가 돌아왔다.' : `상대의 연결이 끊겼다. ${m.seconds}초를 기다린다.`); return;
      case 'rematch': this.modal?.note?.('상대가 다시 겨루기를 청했다.'); return;
      case 'left': this.modal?.note?.('상대가 떠났다.'); this.hud.toast('상대가 떠났다.'); return;
      case 'matchOver': {
        this.deadline = null;
        const won = m.winner === this.view.you;
        this.sound.play(won ? 'win' : 'lose');
        this.modal?.close();
        this.modal = showResult({ view: this.view, score: m.score, round: this.round, foe: this.session.foe, match: { won, forfeit: m.reason === 'forfeit' } }, {
          again: () => { this.modal?.note?.('다시 겨루기를 청했다.'); this.session.rematch(); }, leave: () => this.ask.leave(),
        });
        return;
      }
    }
  }
  private time(left: number | null) { this.deadline = left === null ? null : Date.now() + left; }

  private async open(m: Extract<Msg, { t: 'round' }>) {
    this.modal?.close(); this.modal = null;
    const fresh = m.round !== this.round || m.view.phase === 'deploy';
    this.round = m.round; this.score = m.score; this.view = m.view; this.time(m.left);
    if (fresh && m.view.turn === 0) { this.news = []; this.unread = 0; }
    this.sel = null; this.mode = { k: 'idle' };
    this.stage.clear(); this.stage.setViewer(m.view.you); this.layout(); this.stage.sync(m.view);
    this.refresh();
    if (m.view.phase !== 'deploy' || m.view.me.deployed) { this.stage.world.curtain(1); if (m.view.phase === 'over') await this.finish(); return; }
    // 닫힌 장막 앞에서 지령서를 뜯고, 읽고 나면 막이 오른다
    this.stage.world.curtain(0); this.stage.world.light(0.35);
    const d = this.stage.rig.homeDir;
    if (settings.cine === 'full' && !settings.reduce) void this.stage.rig.to({ pos: d.clone().multiplyScalar(15.5).add(new Vector3(0, 2.6, 0)), look: d.clone().multiplyScalar(7).add(new Vector3(0, 2.4, 0)), fov: 42 }, 0);
    this.hud.root.classList.add('veiled');
    await new Promise<void>((done) => {
      const end = () => { this.hurry = null; this.modal = null; done(); };
      const letter = (this.modal = showLetter(m.view, m.round, this.sound, end));
      this.hurry = () => { letter.close(); end(); };
    });
    this.hud.root.classList.remove('veiled');
    if (this.ended) return;
    this.sound.play('curtain'); this.opening = true;
    const quick = settings.reduce || settings.cine === 'off';
    void this.stage.time.run(quick ? 0.01 : 1.7, (k) => { this.stage.world.curtain(k); this.stage.world.light(0.35 * (1 - k)); }, ease.inOut);
    await this.stage.time.wait(quick ? 0.01 : 0.7);
    await this.stage.rig.back(1.7);
    this.opening = false; this.stage.time.calm();
  }
  private async finish() {
    const v = this.view;
    if (!v.result) return;
    // 매치까지 끝났다면 곧바로 최종 결과가 온다
    if (this.score[v.you] >= 2 || this.score[v.you === 'blue' ? 'red' : 'blue'] >= 2) return;
    this.modal = showResult({ view: v, score: this.score, round: this.round, foe: this.session.foe }, { next: () => { this.modal?.note?.('상대를 기다리는 중…'); this.session.next(); }, leave: () => this.ask.leave() });
  }

  /* ── 그리기 ───────────────────────────────────────── */
  private abilities(): HudState['abilities'] {
    const v = this.view, p = this.piece(this.sel);
    if (!p || p.owner !== v.you || v.phase !== 'play') return [];
    const ids: Ability[] = [...(PIECES[p.type].active ? [PIECES[p.type].active!.id] : []), 'bribe'];
    return ids.map((id) => {
      let no: string | null;
      if (id === 'royal') no = why(v, { kind: 'royal', piece: p.id });
      else {
        const foes = v.pieces.filter((q) => (id === 'bless' ? q.owner === v.you && q.id !== p.id : q.owner !== v.you));
        const all = foes.map((q) => why(v, { kind: id, piece: p.id, target: q.id }));
        // 가장 가까이 있는 상대에게 못 하는 이유를 대표로 보여 준다
        no = all.some((x) => x === null) || !foes.length ? null : all[foes.indexOf([...foes].sort((a, b) => dist(p, a) - dist(p, b))[0])];
      }
      return { act: `do:${id}`, name: ABILITY[id].name, cost: ABILITY[id].cost, text: ABILITY[id].text, why: no, on: this.mode.k === 'aim' && this.mode.id === id };
    });
  }
  private get prompt(): string {
    const m = this.mode;
    if (m.k === 'aim') return `<b>${ABILITY[m.id].name}</b> — ${m.id === 'bless' ? '축복할 아군을' : '대상을'} 누른다. <button class="link" data-act="cancel">취소</button>`;
    if (m.k === 'card') {
      const how = CARDS[m.card].targeting;
      const t = how === 'enemy3' ? `적 기물 셋을 고른다 (${m.picked.length}/3).` : how === 'assassinCell' ? (m.picked.length ? '자객이 나타날 칸을 누른다.' : '움직일 자객을 누른다.') : how === 'own' ? '내 기물 하나를 누른다.' : how === 'ownSerf' ? '징집할 농노를 누른다.' : '독을 탈 적을 누른다.';
      return `<b>${CARDS[m.card].name}</b> — ${t} <button class="link" data-act="cancel">취소</button>`;
    }
    return '';
  }
  refresh() {
    if (!this.view || this.ended) return;
    this.hud.render({
      view: this.view, foe: this.session.foe, round: this.round, score: this.score, selected: this.sel, prompt: this.prompt, busy: this.busy, tab: this.tab,
      news: this.news, unread: this.unread, abilities: this.abilities(), open: null, left: null, drawer: this.drawer, deployReady: true, turned: this.stage.rig.turned,
      card: this.mode.k === 'card' ? this.mode.card : this.pending?.kind === 'card' ? this.pending.card : null, local: this.session.local,
    });
    this.paintSheet();
    this.paintBoard();
  }
  /** 고른 것에 따라 칸에 불을 켠다 */
  private paintBoard() {
    const v = this.view, marks: { at: Cell; mark: Mark }[] = [], select: { at: Cell; mark: Mark }[] = [];
    const p = this.piece(this.sel);
    if (p) select.push({ at: p, mark: 'select' });
    if (v.phase === 'deploy' && p && !v.me.deployed) {
      for (const r of HOME[v.you]) for (let c = 0; c < N; c++) if (!v.pieces.some((q) => q.r === r && q.c === c)) marks.push({ at: { r, c }, mark: 'home' });
    } else if (!this.busy && this.mode.k === 'card') {
      const m = this.mode, how = CARDS[m.card].targeting;
      if (how === 'assassinCell' && m.picked.length) for (const c of shadowCells(v.pieces, this.piece(m.picked[0])!)) marks.push({ at: c, mark: 'move' });
      else for (const q of cardTargets(v, m.card)) marks.push({ at: q, mark: m.picked.includes(q.id) ? 'strike' : 'aim' });
    } else if (!this.busy && this.mine && p && p.owner === v.you) {
      if (this.mode.k === 'aim') for (const q of this.targets(this.mode.id, p.id)) marks.push({ at: q, mark: this.mode.id === 'bribe' ? 'bribe' : this.mode.id === 'snipe' ? 'strike' : 'aim' });
      else if (v.ap > 0) {
        if (!p.rooted) for (const c of movesOf(v.pieces, p)) marks.push({ at: c, mark: 'move' });
        const hit = new Set(strikesOf(v.pieces, p).map((q) => q.id)); if (v.ap >= 2) for (const q of snipesOf(v.pieces, p)) hit.add(q.id);
        for (const id of hit) marks.push({ at: this.piece(id)!, mark: 'strike' });
        for (const q of bribesOf(v, p)) marks.push({ at: q, mark: 'bribe' });
      }
    }
    // 적을 고르면 그 기물이 칠 수 있는 범위를 보여 준다
    const foe = this.piece(this.foeSel);
    if (foe && this.mode.k === 'idle') {
      select.push({ at: foe, mark: 'aim' });
      const k = reachOf(v.pieces, foe);
      if (k) for (let r = Math.max(0, foe.r - k); r <= Math.min(N - 1, foe.r + k); r++) for (let c = Math.max(0, foe.c - k); c <= Math.min(N - 1, foe.c + k); c++) if (r !== foe.r || c !== foe.c) marks.push({ at: { r, c }, mark: 'reach' });
    }
    this.stage.marks.set('moves', marks); this.stage.marks.set('select', select);
    this.stage.touch();
  }
  private targets(id: Ability, by: string) {
    const v = this.view, p = this.piece(by)!;
    return id === 'bribe' ? bribesOf(v, p) : id === 'snipe' ? snipesOf(v.pieces, p) : id === 'interrogate' ? questionsOf(v.pieces, p) : id === 'bless' ? blessingsOf(v.pieces, p) : [];
  }

  /** 카드를 크게 보여 주고 쓸지 묻는다 */
  private paintSheet() {
    const v = this.view, q = this.pending;
    if (!q || (q.kind === 'card' && !v.me.hand.includes(q.card)) || (q.kind === 'buy' && !v.me.market[q.slot])) { this.pending = null; this.hud.sheet(null); return; }
    const card = q.kind === 'card' ? q.card : v.me.market[q.slot]!;
    const no = q.kind === 'card' ? whyCard(v, card) : whyBuy(v);
    const label = q.kind === 'buy' ? `사기 · 1 AP · ${MARKET_COST} 루렌` : CARDS[card].targeting === 'none' ? '쓰기' : '대상 고르기';
    this.hud.sheet(`<div class="sheet-in">${cardFace(card, 'large')}<div class="sheet-act">${no ? `<p class="no-why">${no}</p>` : ''}<button class="btn main" data-act="ok" ${no ? 'disabled' : ''}>${label}</button><button class="btn" data-act="cancel">닫기</button></div></div>`);
  }

  /* ── 누르기 ───────────────────────────────────────── */
  private send(a: Action) {
    const no = why(this.view, a);
    if (no) { this.hud.toast(no); this.sound.play('error'); return; }
    this.mode = { k: 'idle' }; this.pending = null; this.foeSel = null; this.hud.pop(null);
    this.session.act(a);
  }
  cancel(draw = true) {
    this.mode = { k: 'idle' }; this.pending = null; this.foeSel = null; this.drawer = null; this.hud.pop(null);
    if (draw) this.refresh();
  }
  private back() {
    if (this.mode.k === 'idle' && !this.pending && !this.foeSel && !this.drawer) this.sel = null;
    this.cancel();
  }
  act(name: string) {
    const [k, x] = name.split(':');
    if (k === 'codex') return this.ask.codex();
    if (k === 'settings') return this.ask.settings();
    if (k === 'quit') return this.ask.quit(() => this.session.forfeit());
    if (k === 'view') { this.stage.rig.reset(); return this.refresh(); }
    if (k === 'tab') { this.tab = x as 'news' | 'notes'; return this.refresh(); }
    if (k === 'drawer') { this.drawer = this.drawer === x ? null : ((x || null) as HudState['drawer']); if (x === 'news') this.unread = 0; return this.refresh(); }
    if (this.busy) { this.skip(() => this.act(name)); return; }
    this.sound.play('click');
    const v = this.view;
    switch (k) {
      case 'cancel': return this.back();
      case 'deploy': return this.deploy();
      case 'suggest': return this.suggest();
      case 'end': if (this.mine) this.send({ kind: 'end' }); return;
      case 'card': this.mode = { k: 'idle' }; this.hud.pop(null); this.foeSel = null; this.pending = this.pending?.kind === 'card' && this.pending.card === x ? null : { kind: 'card', card: x as CardId }; this.sound.play('card'); return this.refresh();
      case 'buy': this.mode = { k: 'idle' }; this.drawer = null; this.pending = { kind: 'buy', slot: Number(x) }; this.sound.play('card'); return this.refresh();
      case 'ok': {
        const q = this.pending; if (!q) return;
        if (q.kind === 'buy') return this.send({ kind: 'buy', slot: q.slot });
        if (CARDS[q.card].targeting === 'none') return this.send({ kind: 'card', card: q.card });
        const opts = cardTargets(v, q.card);
        this.pending = null; this.sel = null;
        this.mode = { k: 'card', card: q.card, picked: CARDS[q.card].targeting === 'assassinCell' && opts.length === 1 ? [opts[0].id] : [] };
        return this.refresh();
      }
      case 'do': {
        const id = x as Ability, p = this.piece(this.sel); if (!p) return;
        if (id === 'royal') return this.send({ kind: 'royal', piece: p.id });
        const no = this.abilities().find((a) => a.act === name)?.why;
        const can = this.targets(id, p.id).filter((q) => !why(v, { kind: id, piece: p.id, target: q.id }));
        if (!can.length) { this.hud.toast(no ?? '대상이 없다.'); this.sound.play('error'); return; }
        if (this.mode.k === 'aim' && this.mode.id === id) { this.mode = { k: 'idle' }; return this.refresh(); }
        this.mode = { k: 'aim', id }; return this.refresh();
      }
      case 'hit': { const [kind, by, target] = x.split('/'); return this.send({ kind: kind as 'execute', piece: by, target }); }
    }
  }
  private deploy() {
    if (this.view.phase !== 'deploy' || this.view.me.deployed) return;
    this.sel = null;
    this.send({ kind: 'deploy', layout: Object.fromEntries(this.view.pieces.map((p) => [p.id, { r: p.r, c: p.c }])) });
  }
  private suggest() {
    const a = decide(this.view, 'hard');
    if (a.kind !== 'deploy') return;
    this.sel = null;
    for (const p of this.view.pieces) { const to = a.layout[p.id]; if (to.r !== p.r || to.c !== p.c) this.stage.slide(p.id, to, 0.35); p.r = to.r; p.c = to.c; }
    this.relabel(); this.sound.play('hop'); this.refresh();
  }
  /** 배치 중에 VIP 테두리가 기물을 따라가게 한다 */
  private relabel() { const vip = this.piece(this.view.me.vip); this.stage.marks.set('orders', vip ? [{ at: { r: vip.r, c: vip.c }, mark: 'vip' }] : []); }

  private tap(x: number, y: number) {
    if (!this.view) return;
    if (this.busy) { this.skip(); return; }
    if (this.hud.popOpen) { this.hud.pop(null); }
    const hit = this.stage.pick(x, y), v = this.view;
    const p = this.piece(hit.piece), cell = hit.cell;
    this.pending = null; this.drawer = null;
    if (v.phase === 'deploy') return this.tapDeploy(p, cell);
    if (this.mode.k === 'card') return this.tapCard(p, cell);
    const me = this.piece(this.sel);
    if (this.mode.k === 'aim' && me) {
      const id = this.mode.id as Exclude<Ability, 'royal'>, q = p;
      if (q && q.id !== me.id) return this.send({ kind: id, piece: me.id, target: q.id });
      this.mode = { k: 'idle' }; return this.refresh();
    }
    // 고른 기물이 갈 수 있는 빈 칸이면 바로 옮긴다
    if (!p && cell && me && this.mine && me.owner === v.you && !me.rooted && movesOf(v.pieces, me).some((c) => c.r === cell.r && c.c === cell.c)) return this.send({ kind: 'move', piece: me.id, to: cell });
    if (!p) { this.foeSel = null; this.sel = null; return this.refresh(); }
    this.sound.play('pick');
    if (p.owner === v.you) { this.foeSel = null; this.sel = this.sel === p.id ? null : p.id; return this.refresh(); }
    this.foeSel = p.id; this.refresh(); this.menu(p.id);
  }
  /** 적을 누르면: 할 수 있는 일과 못 하는 이유 */
  private menu(id: string) {
    const v = this.view, q = this.piece(id)!, me = this.piece(this.sel);
    const at = this.stage.screen(q, 0.7);
    type Row = { act: string; name: string; cost: string; no: string | null };
    const rows: Row[] = [];
    const add = (by: string, kind: 'execute' | 'snipe' | 'bribe' | 'interrogate', name: string, cost: string) => rows.push({ act: `hit:${kind}/${by}/${id}`, name, cost, no: why(v, { kind, piece: by, target: id }) });
    if (me && me.owner === v.you) {
      add(me.id, 'execute', '처형', '1 AP');
      if (me.type === 'archer') add(me.id, 'snipe', '저격', '2 AP');
      add(me.id, 'bribe', '매수', `1 AP · ${bribeCost(v, me, q)} 루렌`);
      if (me.type === 'spy') add(me.id, 'interrogate', '심문', '2 AP');
    } else if (this.mine) {
      // 기물을 고르지 않았으면, 이 적에게 손댈 수 있는 내 기물을 찾아 준다
      for (const p of v.pieces.filter((x) => x.owner === v.you)) {
        const n = pieceName(p);
        add(p.id, 'execute', `${n} — 처형`, '1 AP'); if (p.type === 'archer') add(p.id, 'snipe', `${n} — 저격`, '2 AP');
        if (p.type === 'spy') add(p.id, 'interrogate', `${n} — 심문`, '2 AP'); add(p.id, 'bribe', `${n} — 매수`, `1 AP · ${bribeCost(v, p, q)} 루렌`);
      }
      const can = rows.filter((r) => !r.no); rows.splice(0, rows.length, ...can.slice(0, 7));
    }
    const known = q.id === v.me.target && v.me.targetCond !== 'done' ? '<span class="tag t-blood">내 타겟</span>' : '';
    this.hud.tip(null, null);
    this.hud.pop(`<div class="head">${icon(pieceGlyph(q.type, q.militia))}<div><b>${me ? `${pieceName(me)} → ` : ''}${pieceName(q)}</b> ${known}<small>처형 사거리 ${reachOf(v.pieces, q) || '없음'} (붉은 칸)</small></div></div>
      ${rows.map((r) => `<button role="menuitem" class="row ${r.no ? 'no' : ''}" ${r.no ? 'disabled' : `data-act="${r.act}"`}><b>${r.name}</b><small>${r.no ?? r.cost}</small></button>`).join('') || `<p class="empty">${this.mine ? '지금 이 기물에 닿는 내 기물이 없다.' : '상대의 차례다.'}</p>`}`, at.x, at.y);
  }
  private tapCard(p: View['pieces'][number] | undefined, cell: Cell | null) {
    if (this.mode.k !== 'card') return;
    const m = this.mode, v = this.view, how = CARDS[m.card].targeting;
    if (how === 'assassinCell' && m.picked.length) {
      if (cell && !p && shadowCells(v.pieces, this.piece(m.picked[0])!).some((c) => c.r === cell.r && c.c === cell.c)) return this.send({ kind: 'card', card: m.card, pieces: m.picked, to: cell });
      if (!p) { this.hud.toast('네 칸 안의 빈칸을 고른다.'); return; }
    }
    const q = p;
    if (!q || !cardTargets(v, m.card).some((o) => o.id === q.id)) { this.hud.toast('고를 수 없는 대상이다.'); this.sound.play('error'); return; }
    this.sound.play('pick');
    if (how === 'enemy3') { m.picked = m.picked.includes(q.id) ? m.picked.filter((x) => x !== q.id) : [...m.picked, q.id]; if (m.picked.length < 3) return this.refresh(); }
    else m.picked = [q.id];
    if (how === 'assassinCell') return this.refresh();
    this.send({ kind: 'card', card: m.card, pieces: m.picked });
  }
  private tapDeploy(p: View['pieces'][number] | undefined, cell: Cell | null) {
    const v = this.view, me = this.piece(this.sel);
    if (v.me.deployed) return;
    const q = p;
    if (!me) { this.sel = q?.id ?? null; if (q) this.sound.play('pick'); return this.refresh(); }
    if (q && q.id !== me.id) { const a = { r: me.r, c: me.c }; Object.assign(me, { r: q.r, c: q.c }); Object.assign(q, a); this.stage.slide(me.id, me); this.stage.slide(q.id, q); }
    else if (q) { this.sel = null; return this.refresh(); }
    else if (cell && HOME[v.you].includes(cell.r)) { Object.assign(me, cell); this.stage.slide(me.id, cell); }
    else { this.sel = null; return this.refresh(); }
    this.sound.play('hop'); this.sel = null; this.relabel(); this.refresh();
  }

  private listen() {
    const { signal } = this.off, c = this.stage.canvas, on = { signal };
    this.hud.root.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act]'); if (b && !b.hasAttribute('disabled')) this.act(b.dataset.act!); }, on);
    const down = new Map<number, { x: number; y: number }>(); let moved = 0, pinch = 0;
    c.addEventListener('pointerdown', (e) => { if (e.button === 2) return; down.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (down.size === 1) moved = 0; try { c.setPointerCapture(e.pointerId); } catch { /* 이미 떨어진 손가락 */ } }, on);
    c.addEventListener('pointermove', (e) => {
      const d = down.get(e.pointerId);
      if (!d) { this.hover(e); return; }
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (down.size === 2) {
        d.x = e.clientX; d.y = e.clientY;
        const [a, b] = [...down.values()], len = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) this.stage.rig.scroll(pinch / len, this.stage.ground((a.x + b.x) / 2, (a.y + b.y) / 2));
        pinch = len; moved = 99; return;
      }
      if (moved < 9) { moved = Math.max(moved, Math.hypot(dx, dy)); if (moved < 9) return; }
      d.x = e.clientX; d.y = e.clientY;
      this.hud.tip(null, null); this.hud.pop(null);
      this.stage.rig.drag(dx, dy);
    }, on);
    const up = (e: PointerEvent) => { const was = down.delete(e.pointerId); if (down.size < 2) pinch = 0; if (was && !down.size) { if (moved < 9 && e.type === 'pointerup') this.tap(e.clientX, e.clientY); else this.refresh(); } };
    c.addEventListener('pointerup', up, on); c.addEventListener('pointercancel', up, on);
    // 손가락을 뗀 뒤 따라오는 가짜 클릭을 막는다. 두면 방금 열린 메뉴가 같은 터치로 눌린다.
    c.addEventListener('touchend', (e) => { if (e.cancelable) e.preventDefault(); }, { signal, passive: false });
    c.addEventListener('pointerleave', () => { this.hud.tip(null, null); this.stage.marks.set('hover', []); this.stage.touch(); }, on);
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.stage.rig.scroll(Math.exp(e.deltaY * 0.001), this.stage.ground(e.clientX, e.clientY)); this.refresh(); }, { signal, passive: false });
    c.addEventListener('contextmenu', (e) => { e.preventDefault(); if (this.busy) this.skip(); else this.back(); }, on);
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).tagName === 'INPUT' || this.modal || this.ask.blocked() || !this.view) return;
      if (e.key === 'Escape') { e.preventDefault(); if (this.busy) this.skip(); else this.back(); return; }
      if (e.code === 'KeyE') { this.act(this.view.phase === 'deploy' ? 'deploy' : 'end'); return; }
      const n = /^Digit([1-6])$/.exec(e.code);
      if (n && this.view.me.hand[+n[1] - 1] && this.view.phase === 'play') this.act(`card:${this.view.me.hand[+n[1] - 1]}`);
    }, on);
    addEventListener('resize', () => { this.stage.resize(); this.layout(); this.hud.pop(null); }, on);
  }
  private lastHover = '';
  private hoverAt = 0;
  private hover(e: PointerEvent) {
    if (coarse.matches || e.pointerType !== 'mouse' || !this.view || this.busy) { this.hud.tip(null, null); return; }
    const now = performance.now(); if (now - this.hoverAt < 40) return; this.hoverAt = now;
    const h = this.stage.pick(e.clientX, e.clientY), p = this.piece(h.piece);
    const at = p ?? h.cell, key = at ? `${at.r},${at.c}` : '';
    this.stage.canvas.style.cursor = p || (h.cell && this.sel) ? 'pointer' : 'grab';
    this.hud.tip(this.hud.popOpen ? null : this.view, p?.id ?? null, e.clientX, e.clientY);
    if (key !== this.lastHover) { this.lastHover = key; this.stage.marks.set('hover', at ? [{ at: { r: at.r, c: at.c }, mark: 'hover' }] : []); this.stage.touch(); }
  }

  /** 패널이 차지하고 남은 자리에 보드를 맞춘다 */
  layout() {
    const w = innerWidth, h = innerHeight, narrow = w < 900;
    if (narrow && h > w) this.stage.rig.setSafe({ left: 4, right: 4, top: 118, bottom: 236 });
    else if (h < 520) this.stage.rig.setSafe({ left: 150, right: 150, top: 40, bottom: 92 });
    else this.stage.rig.setSafe({ left: narrow ? 8 : 236, right: narrow ? 8 : 262, top: narrow ? 118 : 60, bottom: narrow ? 236 : 176 });
  }
  destroy() { this.ended = true; this.hurry?.(); clearInterval(this.ticker); this.off.abort(); this.stage.time.rush(); this.stage.time.calm(); this.modal?.close(); this.hud.remove(); this.session.leave(); }
}
