/**
 * 판 하나를 진행하는 순수한 규칙. 같은 씨앗과 같은 행동이면 언제나 같은 결과가 나온다.
 * act()는 상태를 직접 바꾸고, 일어난 일을 차례대로 돌려준다.
 */
import {
  AP, BANQUET, CARDS, DECK_CARDS, EVENT_EVERY, FACTIONS, HAND_START, HARVEST, HOME, INFLUENCE, MARKET_COST, MARKET_SIZE,
  MAX_TURNS, PIECES, RESTOCK_EVERY, ROSTER, SERF_INCOME, TAX, other,
} from './data.ts';
import { bribeCost, commandOf, dist, find, influence, payingSerfs, why } from './legal.ts';
import type {
  Action, CardId, CourtEventId, DeathCause, Faction, GameEvent, GameState, Piece, PlayerState, PublicPiece, WinReason,
} from './types.ts';
import { viewFor } from './view.ts';

/* ── 난수 ─────────────────────────────────────────── */
function random(s: GameState): number {
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = Math.imul(s.rng ^ (s.rng >>> 15), 1 | s.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const choose = <T>(s: GameState, xs: T[]): T => xs[Math.floor(random(s) * xs.length)];
function shuffle<T>(s: GameState, xs: T[]): T[] {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(random(s) * (i + 1));
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return xs;
}

/* ── 새 판 ────────────────────────────────────────── */
export function newRound(seed: number, first: Faction): GameState {
  const s: GameState = {
    seed, rng: seed | 0, phase: 'deploy', first, current: first, ap: 0, turn: 0, pieces: [], fallen: [],
    players: {} as Record<Faction, PlayerState>, result: null,
  };
  for (const f of FACTIONS) {
    const count: Record<string, number> = {};
    for (const { type, at } of ROSTER) {
      const n = (count[type] = (count[type] ?? 0) + 1);
      s.pieces.push({
        id: `${f}-${type}${type === 'serf' ? n : ''}`, type, owner: f,
        r: HOME[f][at[0]], c: f === 'blue' ? at[1] : 9 - at[1],
        puppet: false, militia: false, blessed: false, poisoned: false, rooted: false, commanded: false,
        oath: false, double: false, poisonedBy: null,
      });
    }
  }
  const courtOf = (f: Faction) => s.pieces.filter((p) => p.owner === f && PIECES[p.type].court);
  for (const f of FACTIONS) {
    const deck = shuffle(s, [...DECK_CARDS, ...DECK_CARDS]);
    // 처음 손패에는 같은 카드가 겹치지 않게 한다
    const hand: CardId[] = ['switch'];
    for (let i = 0; hand.length < HAND_START; ) {
      if (hand.includes(deck[i])) i++;
      else hand.push(...deck.splice(i, 1));
    }
    s.players[f] = {
      ruren: 0, vip: choose(s, courtOf(f)).id, target: choose(s, courtOf(other(f))).id,
      targetDone: false, vipDone: false, vipUncertain: false, exposed: false,
      hand, market: deck.splice(0, MARKET_SIZE), deck, cardUsed: false, bought: false, silver: false,
      censor: false, misled: false, famine: false, curfew: false, turns: 0, deployed: false, notes: [],
    };
  }
  return s;
}

/* ── 죽음, 지령, 승패 ─────────────────────────────── */
const strip = (p: Piece): PublicPiece => ({
  id: p.id, type: p.type, owner: p.owner, r: p.r, c: p.c, puppet: p.puppet, militia: p.militia,
  blessed: p.blessed, poisoned: p.poisoned, rooted: p.rooted, commanded: p.commanded,
});

function finish(s: GameState, out: GameEvent[], winner: Faction | null, reason: WinReason) {
  if (s.result) return;
  s.phase = 'over';
  s.result = { winner, reason };
  out.push({
    t: 'over', result: s.result,
    orders: {
      blue: { vip: s.players.blue.vip, target: s.players.blue.target },
      red: { vip: s.players.red.vip, target: s.players.red.target },
    },
  });
}

function assignTarget(s: GameState, out: GameEvent[], f: Faction, not?: string) {
  const options = s.pieces.filter((p) => p.owner !== f && PIECES[p.type].court && p.id !== not);
  const pl = s.players[f];
  if (options.length) {
    pl.target = choose(s, options).id;
    out.push({ t: 'newTarget', faction: f, piece: pl.target });
  } else {
    // 남은 적 궁정 기물이 없으면 더 노릴 대상도 없다
    pl.target = null;
    completeTarget(s, out, f);
  }
}
function completeTarget(s: GameState, out: GameEvent[], f: Faction) {
  if (s.players[f].targetDone) return;
  s.players[f].targetDone = true;
  out.push({ t: 'condition', faction: f, which: 'target' });
}
function checkWin(s: GameState, out: GameEvent[]) {
  for (const f of FACTIONS) if (s.players[f].targetDone && s.players[f].vipDone) finish(s, out, f, 'double');
}

/** 기물을 판에서 치운다. killer는 그 죽음의 공을 가져가는 진영이다. */
function kill(s: GameState, out: GameEvent[], p: Piece, killer: Faction, cause: DeathCause) {
  const owner = p.owner;
  const enemy = other(owner);
  const own = s.players[owner];
  const foe = s.players[enemy];
  s.pieces.splice(s.pieces.indexOf(p), 1);
  s.fallen.push(strip(p));
  const byEnemy = killer === enemy;
  const wasVip = own.vip === p.id && cause !== 'switch';
  const censored = byEnemy && own.censor;
  if (censored) own.censor = false;
  out.push({ t: 'death', piece: strip(p), cause, vip: own.vip === p.id, censored });

  if (censored && PIECES[p.type].court && !foe.vipDone) foe.vipUncertain = true;
  if (wasVip) {
    if (byEnemy) foe.vipDone = true;
    if (!censored) {
      foe.vipUncertain = false;
      if (byEnemy) out.push({ t: 'condition', faction: enemy, which: 'vip' });
      if (!own.exposed) {
        own.exposed = true;
        out.push({ t: 'exposed', faction: owner });
      }
    }
  }
  if (foe.target === p.id && !foe.targetDone) {
    if (byEnemy) completeTarget(s, out, enemy);
    else assignTarget(s, out, enemy);
  }
  checkWin(s, out);
}

function strike(s: GameState, out: GameEvent[], by: Piece, target: Piece, sniped: boolean) {
  const sneak = by.type === 'assassin';
  const base = {
    t: 'strike' as const, by: by.id, faction: by.owner, target: target.id,
    ranged: by.type === 'archer',
  };
  if (target.blessed && !sneak) {
    target.blessed = false;
    out.push({ ...base, outcome: 'blessed' });
    return;
  }
  if (target.double && !sneak) {
    target.double = false;
    const stand = s.pieces.find((q) => q.owner === target.owner && q.type === 'serf' && q.id !== target.id && dist(q, target) === 1);
    if (stand) {
      out.push({ ...base, outcome: 'double' });
      kill(s, out, stand, by.owner, 'double');
      return;
    }
  }
  out.push({ ...base, outcome: 'killed' });
  kill(s, out, target, by.owner, sniped ? 'snipe' : 'execute');
}

/* ── 차례 ─────────────────────────────────────────── */
function restock(s: GameState, out: GameEvent[], f: Faction) {
  const pl = s.players[f];
  pl.deck.push(...pl.market.filter((c): c is CardId => !!c));
  pl.market = pl.deck.splice(0, MARKET_SIZE);
  out.push({ t: 'restock', faction: f });
}

function startTurn(s: GameState, out: GameEvent[], f: Faction) {
  const pl = s.players[f];
  s.current = f;
  s.turn++;
  s.ap = AP - (pl.curfew ? 1 : 0);
  pl.cardUsed = pl.bought = pl.silver = false;
  // 축복은 상대의 차례 한 번을 버티고 사라진다
  for (const p of s.pieces) if (p.owner === f) p.blessed = false;
  const serfs = pl.famine ? 0 : payingSerfs(s.pieces, f) * SERF_INCOME;
  const infl = pl.famine ? 0 : influence(s.pieces, f) * INFLUENCE;
  pl.ruren += serfs + infl;
  out.push({ t: 'turn', faction: f, serfs, influence: infl, income: serfs + infl, famine: pl.famine, ap: s.ap, curfew: pl.curfew });
  pl.famine = pl.curfew = false;
}

function courtEvent(s: GameState, out: GameEvent[]) {
  const event = choose<CourtEventId>(s, ['harvest', 'amnesty', 'caravan', 'banquet']);
  let blue = 0, red = 0;
  if (event === 'harvest') {
    blue = payingSerfs(s.pieces, 'blue') * HARVEST;
    red = payingSerfs(s.pieces, 'red') * HARVEST;
  } else if (event === 'banquet') {
    const b = influence(s.pieces, 'blue'), r = influence(s.pieces, 'red');
    if (b > r) blue = BANQUET;
    if (r > b) red = BANQUET;
  } else if (event === 'amnesty') {
    for (const p of s.pieces) {
      p.rooted = p.blessed = p.poisoned = p.commanded = false;
      p.poisonedBy = null;
    }
  }
  s.players.blue.ruren += blue;
  s.players.red.ruren += red;
  out.push({ t: 'court', event, blue, red });
  if (event === 'caravan') for (const f of FACTIONS) restock(s, out, f);
}

function judge(s: GameState, out: GameEvent[]) {
  const score = (f: Faction) => {
    const pl = s.players[f];
    return [
      Number(pl.targetDone) + Number(pl.vipDone),
      s.pieces.filter((p) => p.owner === f && PIECES[p.type].court).length,
      pl.ruren,
    ];
  };
  const b = score('blue'), r = score('red');
  const i = b.findIndex((x, k) => x !== r[k]);
  finish(s, out, i < 0 ? null : b[i] > r[i] ? 'blue' : 'red', 'judgement');
}

function endTurn(s: GameState, out: GameEvent[]) {
  const f = s.current;
  const pl = s.players[f];
  out.push({ t: 'turnEnd', faction: f });
  for (const p of s.pieces) {
    p.commanded = false;
    if (p.owner === f) p.rooted = false;
  }
  for (const p of s.pieces.filter((q) => q.owner === f && q.poisoned)) {
    if (s.result) return;
    kill(s, out, p, p.poisonedBy ?? other(f), 'poison');
  }
  if (s.result) return;
  pl.silver = false;
  pl.turns++;
  if (pl.turns % RESTOCK_EVERY === 0) restock(s, out, f);
  if (FACTIONS.every((x) => s.players[x].turns >= MAX_TURNS)) return judge(s, out);
  if (s.turn % EVENT_EVERY === 0) courtEvent(s, out);
  startTurn(s, out, other(f));
}

/* ── 카드 ─────────────────────────────────────────── */
function playCard(s: GameState, out: GameEvent[], me: Faction, a: Extract<Action, { kind: 'card' }>) {
  const pl = s.players[me];
  const foe = s.players[other(me)];
  const info = CARDS[a.card];
  pl.hand.splice(pl.hand.indexOf(a.card), 1);
  pl.ruren -= info.cost;
  s.ap -= info.ap;
  pl.cardUsed = true;
  const ids = a.pieces ?? [];
  const p = ids.length ? find(s.pieces, ids[0]) : undefined;
  out.push({ t: 'card', faction: me, card: a.card, pieces: info.targeting === 'none' ? [] : [...ids] });
  switch (a.card) {
    case 'switch': {
      const old = find(s.pieces, pl.vip)!;
      kill(s, out, old, me, 'switch');
      if (s.result) return;
      pl.vip = choose(s, s.pieces.filter((q) => q.owner === me && PIECES[q.type].court)).id;
      pl.exposed = false;
      foe.vipDone = foe.vipUncertain = false;
      for (const n of foe.notes) n.stale = true;
      out.push({ t: 'newVip', faction: me, piece: pl.vip });
      break;
    }
    case 'report': {
      const truth = ids.includes(foe.vip);
      const any = truth !== pl.misled;
      pl.misled = false;
      pl.notes.push({ kind: 'report', turn: s.turn, pieces: [...ids], any, stale: false });
      out.push({ t: 'report', faction: me, pieces: [...ids], any });
      break;
    }
    case 'forgery': foe.misled = true; break;
    case 'censor': pl.censor = true; break;
    case 'decree': assignTarget(s, out, me, pl.target ?? undefined); checkWin(s, out); break;
    case 'tax': {
      const amount = payingSerfs(s.pieces, me) * TAX;
      pl.ruren += amount;
      out.push({ t: 'tax', faction: me, amount });
      break;
    }
    case 'famine': foe.famine = true; break;
    case 'curfew': foe.curfew = true; break;
    case 'silver': pl.silver = true; break;
    case 'conscript': p!.militia = true; out.push({ t: 'militia', piece: p!.id }); break;
    case 'oath': p!.oath = true; break;
    case 'double': p!.double = true; break;
    case 'poison': p!.poisoned = true; p!.poisonedBy = me; out.push({ t: 'poisoned', piece: p!.id }); break;
    case 'shadow': {
      const from = { r: p!.r, c: p!.c };
      p!.r = a.to!.r; p!.c = a.to!.c;
      out.push({ t: 'move', piece: p!.id, from, to: { ...a.to! }, shadow: true });
      break;
    }
  }
}

function bribe(s: GameState, out: GameEvent[], me: Faction, by: Piece, target: Piece) {
  const pl = s.players[me];
  const foe = s.players[other(me)];
  const cost = bribeCost(viewFor(s, me), by, target);
  s.ap -= 1;
  pl.silver = false;
  const base = { t: 'bribe' as const, by: by.id, target: target.id, faction: me, cost };
  if (target.oath) {
    pl.notes.push({ kind: 'loyal', turn: s.turn, piece: target.id, stale: false });
    out.push({ ...base, cost: 0, outcome: 'oath' });
    return;
  }
  if (foe.vip === target.id) {
    pl.notes.push({ kind: 'bribeVip', turn: s.turn, piece: target.id, stale: false });
    out.push({ ...base, cost: 0, outcome: 'vip' });
    expose(foe, out, other(me));
    return;
  }
  pl.ruren -= cost;
  target.owner = me;
  target.puppet = true;
  target.double = target.rooted = target.blessed = target.commanded = false;
  if (target.poisonedBy === me) { target.poisoned = false; target.poisonedBy = null; }
  out.push({ ...base, outcome: 'ok' });
  if (pl.target === target.id) completeTarget(s, out, me);
  checkWin(s, out);
}
function expose(pl: PlayerState, out: GameEvent[], f: Faction) {
  if (pl.exposed) return;
  pl.exposed = true;
  out.push({ t: 'exposed', faction: f });
}

/* ── 행동 ─────────────────────────────────────────── */
/** 할 수 없는 행동이면 이유를, 했으면 일어난 일을 돌려준다. */
export function act(s: GameState, me: Faction, a: Action): { error: string } | { events: GameEvent[] } {
  const v = viewFor(s, me);
  const error = why(v, a);
  if (error) return { error };
  const out: GameEvent[] = [];
  const pl = s.players[me];
  const piece = 'piece' in a ? find(s.pieces, a.piece)! : null!;
  const target = 'target' in a ? find(s.pieces, a.target)! : null!;
  switch (a.kind) {
    case 'deploy':
      for (const p of s.pieces) if (p.owner === me) { p.r = a.layout[p.id].r; p.c = a.layout[p.id].c; }
      pl.deployed = true;
      out.push({ t: 'deployed', faction: me });
      if (FACTIONS.every((f) => s.players[f].deployed)) {
        s.phase = 'play';
        out.push({ t: 'begin', first: s.first });
        startTurn(s, out, s.first);
      }
      break;
    case 'move': {
      const from = { r: piece.r, c: piece.c };
      s.ap -= 1;
      piece.r = a.to.r; piece.c = a.to.c;
      out.push({ t: 'move', piece: piece.id, from, to: { r: a.to.r, c: a.to.c }, shadow: false });
      break;
    }
    case 'execute': s.ap -= 1; strike(s, out, piece, target, false); break;
    case 'snipe': s.ap -= 2; strike(s, out, piece, target, true); break;
    case 'bribe': bribe(s, out, me, piece, target); break;
    case 'royal': {
      s.ap -= 2;
      const { rooted, commanded } = commandOf(s.pieces, piece);
      for (const q of rooted) find(s.pieces, q.id)!.rooted = true;
      for (const q of commanded) find(s.pieces, q.id)!.commanded = true;
      out.push({ t: 'royal', piece: piece.id, rooted: rooted.map((q) => q.id), commanded: commanded.map((q) => q.id) });
      break;
    }
    case 'interrogate': {
      s.ap -= 2;
      const foe = s.players[other(me)];
      const truth = foe.vip === target.id;
      const vip = truth !== pl.misled;
      const honest = !pl.misled;
      pl.misled = false;
      pl.notes.push({ kind: 'interrogate', turn: s.turn, piece: target.id, vip, stale: false });
      out.push({ t: 'interrogate', by: piece.id, target: target.id, faction: me, vip });
      if (truth && honest) expose(foe, out, other(me));
      break;
    }
    case 'bless': {
      s.ap -= 1;
      const cured = target.poisoned;
      target.blessed = true;
      target.poisoned = false;
      target.poisonedBy = null;
      out.push({ t: 'bless', by: piece.id, target: target.id, cured });
      break;
    }
    case 'card': playCard(s, out, me, a); break;
    case 'buy': {
      s.ap -= 1;
      pl.ruren -= MARKET_COST;
      pl.bought = true;
      const card = pl.market[a.slot]!;
      pl.market[a.slot] = null;
      pl.hand.push(card);
      out.push({ t: 'bought', faction: me, card });
      break;
    }
    case 'end': endTurn(s, out); break;
  }
  return { events: out };
}

/** 시간 초과나 기권으로 판을 끝낸다. */
export function concede(s: GameState, loser: Faction, reason: 'timeout' | 'forfeit'): GameEvent[] {
  const out: GameEvent[] = [];
  finish(s, out, other(loser), reason);
  return out;
}
