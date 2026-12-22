/**
 * "무엇을 할 수 있는가". 모두 View만 보고 판단하므로 화면, AI, 서버가 같은 답을 낸다.
 * why()는 못 하는 이유를 문장으로 돌려주고, 할 수 있으면 null이다.
 */
import {
  BRIBE_AFTER, BRIBE_COST, BRIBE_MIN, CARDS, HAND_MAX, HOME, MARKET_COST, N, PIECES, SHADOW_RANGE, SNIPE_RANGE, SPY_DISCOUNT, zoneOf,
} from './data.ts';
import { topic } from './korean.ts';
import type { Action, CardId, Cell, Faction, PublicPiece, View } from './types.ts';

type P = View['pieces'][number];

export const dist = (a: Cell, b: Cell) => Math.max(Math.abs(a.r - b.r), Math.abs(a.c - b.c));
export const inside = (r: number, c: number) => r >= 0 && r < N && c >= 0 && c < N;
export const find = <T extends { id: string }>(ps: T[], id: string) => ps.find((p) => p.id === id);
export const at = <T extends Cell>(ps: T[], r: number, c: number) => ps.find((p) => p.r === r && p.c === c);

const DIRS = {
  line: [[1, 0], [-1, 0], [0, 1], [0, -1]],
  diag: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
  any: [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]],
};

export const isWorker = (p: PublicPiece) => p.type === 'serf' && !p.militia;
export const pays = (p: PublicPiece) => isWorker(p) && zoneOf(p.r) === 'outer';
export const payingSerfs = (ps: PublicPiece[], f: Faction) => ps.filter((p) => p.owner === f && pays(p)).length;
export const influence = (ps: PublicPiece[], f: Faction) =>
  ps.filter((p) => p.owner === f && PIECES[p.type].court && zoneOf(p.r) === 'court').length;

/** 농노의 결집: 다른 아군 농노 둘 이상과 붙어 있다 */
export const rallied = (ps: PublicPiece[], p: PublicPiece) =>
  p.type === 'serf' && ps.filter((q) => q !== p && q.id !== p.id && q.owner === p.owner && q.type === 'serf' && dist(p, q) === 1).length >= 2;

/** 성기사의 호위: 매수할 수 없다 */
export const guarded = (ps: PublicPiece[], p: PublicPiece) =>
  p.type === 'paladin' || ps.some((q) => q.type === 'paladin' && q.owner === p.owner && dist(p, q) === 1);

export function reachOf(ps: PublicPiece[], p: PublicPiece): number {
  if (p.militia) return 1;
  if (p.type === 'serf') return rallied(ps, p) ? 1 : 0;
  return PIECES[p.type].reach + (p.type === 'paladin' && p.commanded ? 1 : 0);
}

export function movesOf(ps: PublicPiece[], p: PublicPiece): Cell[] {
  if (p.rooted) return [];
  const { pattern, range } = PIECES[p.type].move;
  const out: Cell[] = [];
  for (const [dr, dc] of DIRS[pattern]) {
    for (let k = 1; k <= range; k++) {
      const r = p.r + dr * k, c = p.c + dc * k;
      if (!inside(r, c) || at(ps, r, c)) break;
      out.push({ r, c });
    }
  }
  return out;
}

const foesIn = (ps: P[], p: PublicPiece, range: number) => ps.filter((q) => q.owner !== p.owner && dist(p, q) <= range);
export const strikesOf = (ps: P[], p: PublicPiece) => { const k = reachOf(ps, p); return k > 0 ? foesIn(ps, p, k) : []; };
export const snipesOf = (ps: P[], p: PublicPiece) => (p.type === 'archer' ? foesIn(ps, p, SNIPE_RANGE) : []);
export const questionsOf = (ps: P[], p: PublicPiece) => (p.type === 'spy' ? foesIn(ps, p, 1).filter((q) => PIECES[q.type].court) : []);
export const blessingsOf = (ps: P[], p: PublicPiece) =>
  p.type === 'priest' ? ps.filter((q) => q.id !== p.id && q.owner === p.owner && dist(p, q) === 1) : [];
export const commandOf = (ps: P[], p: PublicPiece) => ({
  rooted: ps.filter((q) => q.owner !== p.owner && dist(p, q) === 1),
  commanded: ps.filter((q) => q.owner === p.owner && q.type === 'paladin' && dist(p, q) === 1),
});
export function shadowCells(ps: P[], p: PublicPiece): Cell[] {
  const out: Cell[] = [];
  for (let r = p.r - SHADOW_RANGE; r <= p.r + SHADOW_RANGE; r++)
    for (let c = p.c - SHADOW_RANGE; c <= p.c + SHADOW_RANGE; c++) if (inside(r, c) && !at(ps, r, c)) out.push({ r, c });
  return out;
}

export const bribeOpen = (v: View) => v.me.turns >= BRIBE_AFTER;
export const bribeRange = (v: View) => (v.me.silver ? 2 : 1);
export function bribeCost(v: View, by: PublicPiece, target: PublicPiece): number {
  let cost = PIECES[target.type].court ? BRIBE_COST.court : BRIBE_COST.serf;
  if (by.type === 'spy') cost = Math.max(BRIBE_MIN, cost - SPY_DISCOUNT);
  return v.me.silver ? Math.ceil(cost / 2) : cost;
}
/** 지금 당장 매수를 시도할 수 있는 적 */
export const bribesOf = (v: View, p: P) =>
  v.pieces.filter((q) => q.owner !== p.owner && !why(v, { kind: 'bribe', piece: p.id, target: q.id }));

/** 카드 대상 후보 */
export function cardTargets(v: View, card: CardId): P[] {
  const mine = v.pieces.filter((p) => p.owner === v.you);
  const foes = v.pieces.filter((p) => p.owner !== v.you);
  switch (CARDS[card].targeting) {
    case 'own': return mine.filter((p) => (card === 'oath' ? !p.oath : !p.double));
    case 'ownSerf': return mine.filter(isWorker);
    case 'enemy3': return foes;
    case 'enemyAdjacent': return foes.filter((q) => !q.poisoned && mine.some((p) => dist(p, q) === 1));
    case 'assassinCell': return mine.filter((p) => p.type === 'assassin' && !p.rooted && shadowCells(v.pieces, p).length > 0);
    default: return [];
  }
}

/** 대상을 고르기 전에, 카드를 꺼낼 수 있는지 */
export function whyCard(v: View, card: CardId): string | null {
  const info = CARDS[card];
  if (v.phase !== 'play') return '아직 판이 시작되지 않았다.';
  if (v.current !== v.you) return '상대의 차례다.';
  if (!v.me.hand.includes(card)) return '손에 없는 카드다.';
  if (v.me.cardUsed) return '카드는 차례마다 한 장만 쓸 수 있다.';
  if (v.me.ruren < info.cost) return `루렌이 ${info.cost - v.me.ruren} 모자란다.`;
  if (v.ap < info.ap) return 'AP가 모자란다.';
  const mine = v.pieces.filter((p) => p.owner === v.you);
  switch (card) {
    case 'switch':
      if (!find(v.pieces, v.me.vip)) return 'VIP가 이미 쓰러졌다.';
      if (!v.me.exposed) return '내 VIP가 아직 노출되지 않았다.';
      return mine.some((p) => PIECES[p.type].court && p.id !== v.me.vip) ? null : '새 VIP로 세울 궁정 기물이 없다.';
    case 'report': return v.pieces.length - mine.length >= 3 ? null : '고를 적 기물이 셋보다 적다.';
    case 'forgery': return v.me.forgery ? '이미 위조 서신이 기다리고 있다.' : null;
    case 'censor': return v.me.censor ? '이미 검열을 걸어 두었다.' : null;
    case 'decree':
      if (v.me.targetCond === 'done') return '타겟은 이미 처리했다.';
      return v.pieces.some((p) => p.owner !== v.you && PIECES[p.type].court && p.id !== v.me.target) ? null : '바꿀 수 있는 적 궁정 기물이 없다.';
    case 'tax': return payingSerfs(v.pieces, v.you) ? null : '외곽에서 세금을 낼 농노가 없다.';
    case 'famine': return v.foe.famine ? '상대는 이미 흉년이다.' : null;
    case 'curfew': return v.foe.curfew ? '이미 통금령이 내려져 있다.' : null;
    case 'silver': return !bribeOpen(v) ? '매수는 네 번째 차례부터 할 수 있다.' : v.me.silver ? '이미 은화를 풀었다.' : null;
    default: return cardTargets(v, card).length ? null : '고를 수 있는 기물이 없다.';
  }
}

export function whyBuy(v: View): string | null {
  if (v.phase !== 'play') return '아직 판이 시작되지 않았다.';
  if (v.current !== v.you) return '상대의 차례다.';
  if (v.me.bought) return '상점에서는 차례마다 한 장만 살 수 있다.';
  if (v.ap < 1) return 'AP가 모자란다.';
  if (v.me.ruren < MARKET_COST) return `루렌이 ${MARKET_COST - v.me.ruren} 모자란다.`;
  if (v.me.hand.length >= HAND_MAX) return `손패는 ${HAND_MAX}장까지다.`;
  return v.me.market.some(Boolean) ? null : '상점이 비었다.';
}

function whyDeploy(v: View, layout: Record<string, Cell>): string | null {
  if (v.phase !== 'deploy') return '배치할 때가 아니다.';
  if (v.me.deployed) return '이미 배치를 마쳤다.';
  const mine = v.pieces.filter((p) => p.owner === v.you);
  if (!layout || typeof layout !== 'object' || Object.keys(layout).length !== mine.length) return '기물을 모두 놓아야 한다.';
  const seen = new Set<string>();
  for (const p of mine) {
    const cell = Object.hasOwn(layout, p.id) ? layout[p.id] : null;
    if (!cell || !Number.isInteger(cell.r) || !Number.isInteger(cell.c)) return '기물을 모두 놓아야 한다.';
    if (!HOME[v.you].includes(cell.r) || cell.c < 0 || cell.c >= N) return '내 진영 두 줄 안에만 놓을 수 있다.';
    const key = `${cell.r},${cell.c}`;
    if (seen.has(key)) return '한 칸에 둘을 놓을 수 없다.';
    seen.add(key);
  }
  return null;
}

const has = (ps: { id: string }[], id: unknown) => ps.some((p) => p.id === id);
const hasCell = (cs: Cell[], c: Cell | undefined) => !!c && cs.some((x) => x.r === c.r && x.c === c.c);

export function why(v: View, a: Action): string | null {
  if (v.phase === 'over') return '이 판은 끝났다.';
  if (a.kind === 'deploy') return whyDeploy(v, a.layout);
  if (v.phase !== 'play') return '아직 배치 중이다.';
  if (v.current !== v.you) return '상대의 차례다.';
  if (a.kind === 'end') return null;
  if (a.kind === 'buy') return whyBuy(v) ?? (Number.isInteger(a.slot) && v.me.market[a.slot] ? null : '그 자리는 비었다.');
  if (a.kind === 'card') {
    if (typeof a.card !== 'string' || !Object.hasOwn(CARDS, a.card)) return '없는 카드다.';
    const no = whyCard(v, a.card);
    if (no) return no;
    const how = CARDS[a.card].targeting;
    if (how === 'none') return null;
    const ids = Array.isArray(a.pieces) ? a.pieces : [];
    const options = cardTargets(v, a.card);
    const need = how === 'enemy3' ? 3 : 1;
    if (ids.length !== need || new Set(ids).size !== need || !ids.every((id) => has(options, id)))
      return need === 3 ? '적 기물 셋을 골라야 한다.' : '대상을 하나 골라야 한다.';
    if (how === 'assassinCell' && !hasCell(shadowCells(v.pieces, find(v.pieces, ids[0])!), a.to)) return '그 칸으로는 갈 수 없다.';
    return null;
  }

  const p = find(v.pieces, a.piece);
  if (!p || p.owner !== v.you) return '내 기물이 아니다.';
  const cost = a.kind === 'royal' || a.kind === 'interrogate' || a.kind === 'snipe' ? 2 : 1;
  const poor = v.ap < cost ? (cost === 2 ? 'AP가 2 필요하다.' : 'AP가 모자란다.') : null;
  switch (a.kind) {
    case 'move':
      if (p.rooted) return '왕가의 지휘에 묶여 움직일 수 없다.';
      return poor ?? (hasCell(movesOf(v.pieces, p), a.to) ? null : '그 칸으로는 갈 수 없다.');
    case 'execute':
      if (reachOf(v.pieces, p) === 0)
        return p.type === 'serf' ? '농노는 다른 농노 둘과 붙어 있어야 싸운다.' : `${topic(PIECES[p.type].name)} 처형하지 않는다.`;
      return poor ?? (has(strikesOf(v.pieces, p), a.target) ? null : '사거리 밖이다.');
    case 'snipe':
      if (p.type !== 'archer') return '궁수만 저격할 수 있다.';
      return poor ?? (has(snipesOf(v.pieces, p), a.target) ? null : '저격은 네 칸까지 닿는다.');
    case 'bribe': {
      const q = find(v.pieces, a.target);
      if (!q || q.owner === v.you) return '적이 아니다.';
      if (!bribeOpen(v)) return '매수는 네 번째 차례부터 할 수 있다.';
      if (q.type === 'lord') return '군주는 매수되지 않는다.';
      if (guarded(v.pieces, q)) return '성기사가 지키고 있어 매수되지 않는다.';
      if (dist(p, q) > bribeRange(v)) return v.me.silver ? '두 칸 안의 적만 매수할 수 있다.' : '붙어 있는 적만 매수할 수 있다.';
      if (poor) return poor;
      const need = bribeCost(v, p, q);
      return v.me.ruren < need ? `루렌이 ${need - v.me.ruren} 모자란다.` : null;
    }
    case 'royal': return p.type !== 'lord' ? '군주만 쓸 수 있다.' : poor;
    case 'interrogate':
      if (p.type !== 'spy') return '첩자만 심문할 수 있다.';
      return poor ?? (has(questionsOf(v.pieces, p), a.target) ? null : '붙어 있는 적 궁정 기물만 심문할 수 있다.');
    case 'bless':
      if (p.type !== 'priest') return '사제만 축복할 수 있다.';
      return poor ?? (has(blessingsOf(v.pieces, p), a.target) ? null : '붙어 있는 아군만 축복할 수 있다.');
    default: return '알 수 없는 행동이다.';
  }
}
