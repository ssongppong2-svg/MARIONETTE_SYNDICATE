/** 각 플레이어가 봐도 되는 것만 남긴다. 상대 화면으로 나가는 모든 것은 이 파일을 거친다. */
import { CARDS, other } from './data.ts';
import type { Condition, Faction, GameEvent, GameState, View } from './types.ts';

export function viewFor(s: GameState, you: Faction): View {
  const me = s.players[you];
  const foe = s.players[other(you)];
  const over = s.phase === 'over';
  const hidden = s.phase === 'deploy';
  const vipCond: Condition = over ? (me.vipDone ? 'done' : 'open') : me.vipUncertain ? 'unknown' : me.vipDone ? 'done' : 'open';
  return {
    you, phase: s.phase, first: s.first, current: s.current, turn: s.turn,
    ap: s.current === you ? s.ap : 0,
    pieces: s.pieces
      .filter((p) => !hidden || p.owner === you)
      .map(({ oath, double, poisonedBy: _by, ...p }) => (p.owner === you ? { ...p, oath, double } : p)),
    fallen: s.fallen.map((p) => ({ ...p })),
    me: {
      ruren: me.ruren, vip: me.vip, target: me.target, targetCond: me.targetDone ? 'done' : 'open', vipCond,
      exposed: me.exposed, hand: [...me.hand], market: [...me.market], deckLeft: me.deck.length,
      cardUsed: me.cardUsed, bought: me.bought, silver: me.silver, censor: me.censor, forgery: foe.misled,
      famine: me.famine, curfew: me.curfew, turns: me.turns, deployed: me.deployed, notes: me.notes.map((n) => ({ ...n })),
    },
    foe: { ruren: foe.ruren, hand: foe.hand.length, famine: foe.famine, curfew: foe.curfew, turns: foe.turns, deployed: foe.deployed },
    result: s.result,
    reveal: over
      ? { blue: { vip: s.players.blue.vip, target: s.players.blue.target }, red: { vip: s.players.red.vip, target: s.players.red.target } }
      : null,
  };
}

/** 볼 수 없는 일이면 null, 일부만 볼 수 있으면 그만큼 지운 사건을 돌려준다. */
export function maskEvent(e: GameEvent, you: Faction): GameEvent | null {
  switch (e.t) {
    case 'strike': return e.faction === you ? e : { ...e, by: null, ranged: false };
    case 'death': {
      const mine = e.piece.owner === you;
      // 내 기물이 VIP였는지는 나는 언제나 안다. 상대 것은 검열되지 않았을 때만 안다.
      // 저격으로 죽었다고 알려 주면 범인이 궁수라는 뜻이 되므로 사인도 가린다.
      if (mine) return e.cause === 'snipe' ? { ...e, cause: 'execute' } : e;
      return e.censored ? { ...e, vip: null } : e;
    }
    case 'interrogate': return e.faction === you ? e : { ...e, vip: null };
    case 'card':
      return e.faction === you || !e.card || !CARDS[e.card].secret ? e : { ...e, card: null, pieces: [] };
    case 'bought': return e.faction === you ? e : { ...e, card: null };
    case 'report': case 'exposed': case 'newVip': case 'newTarget': case 'condition': case 'restock':
      return e.faction === you ? e : null;
    default: return e;
  }
}
