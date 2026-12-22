/**
 * AI 상대. 사람과 똑같이 View만 받고, 자기가 얻은 기록(notes)으로 상대 VIP를 추리한다.
 */
import {
  BRIBE_AFTER, CARDS, HAND_MAX, HOME, MARKET_COST, N, PIECES, TAX, other,
} from './data.ts';
import {
  at, blessingsOf, bribeCost, bribeRange, cardTargets, commandOf, dist, find, guarded, influence, isWorker, movesOf, payingSerfs, questionsOf, reachOf,
  shadowCells, snipesOf, strikesOf, why, whyBuy, whyCard,
} from './legal.ts';
import type { Action, CardId, Cell, PieceType, View } from './types.ts';

export type Level = 'easy' | 'normal' | 'hard';
export const LEVELS: Record<Level, { name: string; label: string; text: string }> = {
  easy: { name: '견습 인형사', label: '쉬움', text: '욕심껏 두다가 가끔 실수한다' },
  normal: { name: '궁정 인형사', label: '보통', text: '지금 가장 좋은 수를 고른다' },
  hard: { name: '그림자 인형사', label: '어려움', text: '세 수 앞까지 읽는다' },
};

type P = View['pieces'][number];
type Rand = () => number;
const VALUE: Record<PieceType, number> = { lord: 15, paladin: 15, assassin: 21, spy: 17, archer: 21, priest: 11, serf: 7 };

/* ── 추리 ─────────────────────────────────────────── */
/** 상대 궁정 기물마다 VIP일 확률 */
export function suspect(v: View): Map<string, number> {
  const foes = v.pieces.filter((p) => p.owner !== v.you && PIECES[p.type].court);
  const odds = new Map(foes.map((p) => [p.id, 1]));
  if (v.me.vipCond === 'done' || v.phase !== 'play') return new Map(foes.map((p) => [p.id, 0]));
  const mul = (id: string, k: number) => { if (odds.has(id)) odds.set(id, odds.get(id)! * k); };
  for (const n of v.me.notes) {
    if (n.stale) continue;
    if (n.kind === 'bribeVip') for (const p of foes) mul(p.id, p.id === n.piece ? 1 : 0);
    else if (n.kind === 'interrogate') for (const p of foes) mul(p.id, (p.id === n.piece) === n.vip ? 1 : 0.06);
    else if (n.kind === 'report') for (const p of foes) mul(p.id, n.pieces.includes(p.id) === n.any ? 1 : 0.12);
  }
  // 매수된 기물은 처음부터 VIP가 아니었다 (암살 후 변경으로만 VIP가 될 수 있다)
  for (const p of foes) if (p.puppet) mul(p.id, 0.1);
  const sum = [...odds.values()].reduce((a, b) => a + b, 0) || 1;
  const alive = v.me.vipCond === 'unknown' ? 0.6 : 1;
  for (const [id, x] of odds) odds.set(id, (x / sum) * alive);
  return odds;
}

/** 이 적을 쓰러뜨리면 얼마나 이득인가 */
function killValue(v: View, q: P, odds: Map<string, number>): number {
  const pv = v.me.vipCond === 'done' ? 0 : odds.get(q.id) ?? 0;
  const isTarget = q.id === v.me.target && v.me.targetCond !== 'done';
  const wins = isTarget ? (v.me.vipCond === 'done' ? 1 : pv) : v.me.targetCond === 'done' ? pv : 0;
  return VALUE[q.type] * 1.1 + (isTarget ? 90 : 0) + pv * 95 + wins * WIN;
}

/* ── 상상: 행동 뒤의 판을 어림한다 ─────────────────── */
interface Node { v: View; gain: number }
const WIN = 1000;

function imagine(n: Node, a: Action, odds: Map<string, number>): Node {
  const v: View = { ...n.v, pieces: n.v.pieces.map((p) => ({ ...p })), me: { ...n.v.me, hand: [...n.v.me.hand] } };
  let gain = n.gain;
  const p = 'piece' in a ? find(v.pieces, a.piece)! : null!;
  const remove = (q: P) => { v.pieces = v.pieces.filter((x) => x.id !== q.id); };
  const down = (q: P, sure = 1) => {
    gain += sure * killValue(v, q, odds);
    if (sure === 1 && q.id === v.me.target) v.me.targetCond = 'done';
  };
  const strike = (q: P) => {
    if (q.blessed && p.type !== 'assassin') { q.blessed = false; gain -= 2; return; }
    down(q); remove(q);
  };
  switch (a.kind) {
    case 'move': v.ap--; p.r = a.to.r; p.c = a.to.c; break;
    case 'execute': v.ap--; strike(find(v.pieces, a.target)!); break;
    case 'snipe': v.ap -= 2; strike(find(v.pieces, a.target)!); break;
    case 'bribe': {
      const q = find(v.pieces, a.target)!;
      const pv = odds.get(q.id) ?? 0;
      const cost = bribeCost(v, p, q);
      v.ap--;
      v.me.ruren -= cost * (1 - pv);
      gain += (1 - pv) * VALUE[q.type] * 0.9 + pv * 14;
      if (q.id === v.me.target && v.me.targetCond !== 'done') {
        gain += (1 - pv) * (90 + (v.me.vipCond === 'done' ? WIN : 0));
        v.me.targetCond = 'done';
      }
      q.owner = v.you;
      break;
    }
    case 'royal': {
      v.ap -= 2;
      const { rooted, commanded } = commandOf(v.pieces, p);
      for (const q of rooted) { find(v.pieces, q.id)!.rooted = true; gain += 1.2; }
      for (const q of commanded) find(v.pieces, q.id)!.commanded = true;
      break;
    }
    case 'interrogate': { v.ap -= 2; const pv = odds.get(a.target) ?? 0; gain += 4 + 46 * pv * (1 - pv); break; }
    case 'bless': { v.ap--; const q = find(v.pieces, a.target)!; if (q.poisoned) gain += VALUE[q.type] + (q.id === v.me.vip ? 90 : 0); q.blessed = true; q.poisoned = false; break; }
    case 'buy': v.ap--; v.me.ruren -= MARKET_COST; v.me.bought = true; gain += v.me.hand.length <= 3 ? 7 : 5; v.me.hand.push('tax'); break;
    case 'card': {
      const info = CARDS[a.card];
      v.ap -= info.ap; v.me.ruren -= info.cost; v.me.cardUsed = true;
      v.me.hand.splice(v.me.hand.indexOf(a.card), 1);
      const q = a.pieces?.[0] ? find(v.pieces, a.pieces[0]) : undefined;
      switch (a.card) {
        case 'switch': gain += 30 + (find(v.pieces, v.me.vip) ? danger(v, find(v.pieces, v.me.vip)!) * 60 : 0) - VALUE[find(v.pieces, v.me.vip)?.type ?? 'serf']; v.me.exposed = false; v.me.vip = ''; break;
        case 'report': { const pv = a.pieces!.reduce((x, id) => x + (odds.get(id) ?? 0), 0); gain += 2 + 40 * pv * (1 - pv); break; }
        case 'forgery': gain += v.me.exposed ? 2 : 9; break;
        case 'censor': gain += v.me.exposed ? 1 : 8; break;
        case 'decree': gain += v.me.target && !v.pieces.some((x) => x.owner === v.you && dist(x, find(v.pieces, v.me.target!) ?? { r: 99, c: 99 }) <= 3) ? 5 : -10; break;
        case 'tax': { const x = payingSerfs(v.pieces, v.you) * TAX; v.me.ruren += x; gain += x * 0.35; break; }
        case 'famine': gain += payingSerfs(v.pieces, other(v.you)) * 2.4 + influence(v.pieces, other(v.you)); break;
        case 'curfew': gain += 11; break;
        case 'silver': v.me.silver = true; gain -= 1; break;
        case 'conscript': q!.militia = true; gain += 3; break;
        case 'oath': gain += q!.id === v.me.target ? 0 : v.foe.turns >= BRIBE_AFTER - 1 ? 5 + VALUE[q!.type] * 0.1 : 1; q!.oath = true; break;
        case 'double': gain += (q!.id === v.me.vip ? 13 : 5) - (v.pieces.some((x) => x.owner === v.you && x.type === 'serf' && x.id !== q!.id && dist(x, q!) === 1) ? 0 : 9); q!.double = true; break;
        case 'poison': q!.poisoned = true; { const before = gain; down(q!, 0.78); if (before === gain) gain += 1; } break;
        case 'shadow': q!.r = a.to!.r; q!.c = a.to!.c; break;
      }
      break;
    }
    default: break;
  }
  return { v, gain };
}

/** p가 q를 치려면 몇 번 움직여야 하는가 (장애물은 무시한 어림) */
function steps(ps: P[], p: P, q: Cell): number {
  const reach = reachOf(ps, p);
  if (!reach) return 9;
  const a = Math.max(0, Math.abs(p.r - q.r) - reach), b = Math.max(0, Math.abs(p.c - q.c) - reach);
  if (!a && !b) return 0;
  if (p.rooted) return 9;
  const { pattern, range } = PIECES[p.type].move;
  if (pattern === 'any') return Math.ceil(Math.max(a, b) / range);
  if (pattern === 'line') return Math.ceil(a / range) + Math.ceil(b / range);
  return Math.max(1, Math.ceil(Math.max(a, b) / range));
}

/** 상대의 다음 차례에 p가 맞을 위험 0~1 */
function danger(v: View, p: P): number {
  let safe = 1;
  for (const q of v.pieces) {
    if (q.owner === p.owner) continue;
    const s = steps(v.pieces, q, p);
    if (q.type === 'archer' && dist(q, p) <= 4) safe *= 0.3;
    else if (s === 0) safe *= 0.3;
    else if (s === 1) safe *= 0.45;
    else if (s === 2) safe *= 0.8;
  }
  let d = 1 - safe;
  if (p.blessed) d *= 0.4;
  if (p.double) d *= 0.6;
  return d;
}

function evaluate(n: Node, odds: Map<string, number>): number {
  const { v } = n;
  let x = n.gain;
  const mine = v.pieces.filter((p) => p.owner === v.you);
  const foes = v.pieces.filter((p) => p.owner !== v.you);
  x += Math.min(v.me.ruren, 16) * 0.75 + Math.max(0, v.me.ruren - 16) * 0.15;
  x += payingSerfs(v.pieces, v.you) * 3 + influence(v.pieces, v.you) * 1.8;

  for (const p of mine) {
    const d = danger(v, p);
    if (p.id === v.me.vip) x -= d * (v.me.exposed ? 90 : 52) + (p.r >= 2 && p.r <= 7 ? 6 : 0);
    else x -= d * VALUE[p.type] * 0.42;
    if (p.poisoned) x -= VALUE[p.type] * 0.6 + (p.id === v.me.vip ? 60 : 0);
    if (v.foe.turns >= BRIBE_AFTER - 1 && p.type !== 'lord' && !p.oath && !guarded(v.pieces, p) && foes.some((q) => dist(p, q) <= 2)) x -= VALUE[p.type] * 0.12;
  }
  // 남은 AP로 지금 칠 수 있는 가장 큰 먹잇감
  if (v.ap >= 1) {
    let chance = 0;
    for (const p of mine) for (const q of strikesOf(v.pieces, p)) if (!q.blessed || p.type === 'assassin') chance = Math.max(chance, Math.min(killValue(v, q, odds), 400));
    x += chance * 0.7;
  }
  // 노릴 상대에게 얼마나 다가섰는가. 판이 길어질수록 서두른다.
  const haste = 1 + v.me.turns / 10;
  const hunt = (q: P, w: number) => {
    const s = mine.map((p) => steps(v.pieces, p, q)).sort((a, b) => a - b);
    x += w * haste * ((s[0] <= 4 ? 5 - s[0] : 0) + (s[1] <= 4 ? (5 - s[1]) * 0.35 : 0));
  };
  for (const q of foes) {
    if (q.id === v.me.target && v.me.targetCond !== 'done') hunt(q, 3.4);
    const pv = odds.get(q.id) ?? 0;
    if (pv > 0.05) hunt(q, pv * (v.me.targetCond === 'done' ? 6 : 3.2));
  }
  return x;
}

/* ── 둘 수 있는 수 ─────────────────────────────────── */
function options(v: View, odds: Map<string, number>): Action[] {
  const out: Action[] = [];
  if (v.ap <= 0 && v.me.cardUsed) return out;
  const mine = v.pieces.filter((p) => p.owner === v.you);
  if (v.ap >= 1) {
    for (const p of mine) {
      for (const to of movesOf(v.pieces, p)) out.push({ kind: 'move', piece: p.id, to });
      for (const q of strikesOf(v.pieces, p)) out.push({ kind: 'execute', piece: p.id, target: q.id });
      if (v.ap >= 2) {
        for (const q of snipesOf(v.pieces, p)) if (dist(p, q) > reachOf(v.pieces, p)) out.push({ kind: 'snipe', piece: p.id, target: q.id });
        for (const q of questionsOf(v.pieces, p)) out.push({ kind: 'interrogate', piece: p.id, target: q.id });
        if (p.type === 'lord' && commandOf(v.pieces, p).rooted.length) out.push({ kind: 'royal', piece: p.id });
      }
      for (const q of blessingsOf(v.pieces, p)) if (!q.blessed) out.push({ kind: 'bless', piece: p.id, target: q.id });
      if (v.me.turns >= BRIBE_AFTER) for (const q of v.pieces) {
        if (q.owner === v.you || dist(p, q) > bribeRange(v)) continue;
        const a: Action = { kind: 'bribe', piece: p.id, target: q.id };
        if ((odds.get(q.id) ?? 0) < 0.7 && !v.me.notes.some((n) => n.kind === 'loyal' && n.piece === q.id) && !why(v, a)) out.push(a);
      }
    }
    if (!whyBuy(v) && (v.me.hand.length <= 3 || v.me.ruren >= 14) && v.me.hand.length < HAND_MAX) {
      const best = v.me.market.map((c, i) => ({ i, w: c ? CARD_TASTE[c] : -1 })).sort((a, b) => b.w - a.w)[0];
      out.push({ kind: 'buy', slot: best.i });
    }
  }
  for (const card of new Set(v.me.hand)) {
    if (whyCard(v, card)) continue;
    const how = CARDS[card].targeting;
    if (how === 'none') { out.push({ kind: 'card', card }); continue; }
    const ts = cardTargets(v, card);
    if (how === 'enemy3') {
      const top = ts.filter((p) => PIECES[p.type].court).sort((a, b) => (odds.get(b.id) ?? 0) - (odds.get(a.id) ?? 0)).slice(0, 3);
      if (top.length === 3) out.push({ kind: 'card', card, pieces: top.map((p) => p.id) });
    } else if (how === 'assassinCell') {
      for (const p of ts) for (const to of shadowCells(v.pieces, p)) out.push({ kind: 'card', card, pieces: [p.id], to });
    } else for (const p of ts) out.push({ kind: 'card', card, pieces: [p.id] });
  }
  return out;
}
const CARD_TASTE: Record<CardId, number> = {
  poison: 9, report: 8, shadow: 8, curfew: 7, tax: 7, silver: 6, double: 6, famine: 5, censor: 5, forgery: 4, oath: 4, conscript: 3, decree: 3, switch: 0,
};

/* ── 고르기 ───────────────────────────────────────── */
export function decide(v: View, level: Level, rand: Rand = Math.random): Action {
  if (v.phase === 'deploy') return { kind: 'deploy', layout: deploy(v, rand) };
  const odds = suspect(v);
  const root: Node = { v, gain: 0 };
  const base = evaluate(root, odds);
  const noise = level === 'easy' ? 38 : level === 'normal' ? 1.5 : 0.3;

  const rank = (n: Node) => options(n.v, odds)
    .map((a) => { const m = imagine(n, a, odds); return { a, m, x: evaluate(m, odds) }; })
    .sort((p, q) => q.x - p.x);

  const first = rank(root);
  if (!first.length) return { kind: 'end' };
  // 이기는 수가 보이면 다른 것은 볼 필요가 없다
  const win = first.filter((o) => o.m.gain >= WIN * 0.9).sort((p, q) => q.m.gain - p.m.gain)[0];
  if (win && level !== 'easy') return win.a;
  if (level === 'easy' && rand() < 0.38) return first[Math.floor(rand() * Math.min(first.length, 40))].a;

  let best: { a: Action; x: number } = { a: { kind: 'end' }, x: base + 0.4 };
  const width = level === 'hard' ? 10 : first.length;
  const look = (n: Node, x: number, depth: number): number => {
    let top = x;
    if (depth === 0 || n.gain >= WIN) return top;
    for (const o of rank(n).slice(0, 10)) top = Math.max(top, look(o.m, o.x, depth - 1));
    return top;
  };
  for (const o of first.slice(0, width)) {
    const x = (level === 'hard' ? look(o.m, o.x, Math.min(2, o.m.v.ap)) : o.x) + (rand() - 0.5) * noise;
    if (x > best.x) best = { a: o.a, x };
  }
  return why(v, best.a) ? { kind: 'end' } : best.a;
}

/** VIP를 뒷줄에 두고 성기사와 사제로 감싸며, 농노를 앞에 세운다. */
function deploy(v: View, rand: Rand): Record<string, Cell> {
  const [back, front] = HOME[v.you];
  const mine = v.pieces.filter((p) => p.owner === v.you);
  const taken: P[] = [];
  const put = (p: P | undefined, r: number, c: number) => {
    if (!p || taken.some((q) => q.id === p.id)) return;
    for (let k = 0; k < N * 2; k++) {
      const cc = c + (k % 2 ? 1 : -1) * Math.ceil(k / 2);
      if (cc < 0 || cc >= N) continue;
      for (const rr of [r, r === back ? front : back]) if (!at(taken, rr, cc)) { taken.push({ ...p, r: rr, c: cc }); return; }
    }
  };
  const get = (t: PieceType) => mine.find((p) => p.type === t);
  const center = 2 + Math.floor(rand() * 6);
  const side = rand() < 0.5 ? 1 : -1;
  const vip = find(mine, v.me.vip)!;
  put(vip, vip.type === 'paladin' ? front : back, center);
  put(get('paladin'), front, center);
  put(get('priest'), back, center + side);
  // 상대가 진형만 보고 VIP를 알아채지 못하게, 나머지는 섞어 놓는다
  put(get('lord'), back, center - side);
  put(get('archer'), rand() < 0.5 ? back : front, center + side * 3);
  put(get('spy'), front, center - side * 3);
  put(get('assassin'), front, center + side * 2);
  mine.filter(isWorker).forEach((p, i) => put(p, front, center + [-1, 1, -2, 2][i]));
  return Object.fromEntries(taken.map((p) => [p.id, { r: p.r, c: p.c }]));
}
