import { act, newRound } from '../src/rules/engine.ts';
import type { Action, Faction, GameEvent, GameState, Piece } from '../src/rules/types.ts';

/** 배치를 마치고 청실부터 시작하는 판 */
export function started(seed = 1): GameState {
  const s = newRound(seed, 'blue');
  for (const f of ['blue', 'red'] as const) deploy(s, f);
  return s;
}
export function deploy(s: GameState, f: Faction) {
  return act(s, f, { kind: 'deploy', layout: Object.fromEntries(s.pieces.filter((p) => p.owner === f).map((p) => [p.id, { r: p.r, c: p.c }])) });
}
export function ok(s: GameState, f: Faction, a: Action): GameEvent[] {
  const r = act(s, f, a);
  if ('error' in r) throw new Error(r.error);
  return r.events;
}
export function no(s: GameState, f: Faction, a: Action): string {
  const before = JSON.stringify(s);
  const r = act(s, f, a);
  if (!('error' in r)) throw new Error('막혀야 하는 행동이 통과했다');
  if (JSON.stringify(s) !== before) throw new Error('막힌 행동이 판을 바꿨다');
  return r.error;
}
/** 판을 비우고 필요한 기물만 놓는다. 지령은 멀리 떨어진 군주들로 둔다. */
export function scene(put: Record<string, [number, number]>, seed = 1): GameState {
  const s = started(seed);
  const all: Record<string, [number, number]> = { 'blue-lord': [0, 0], 'red-lord': [9, 9], 'blue-priest': [0, 9], 'red-priest': [9, 0], ...put };
  s.pieces = s.pieces.filter((p) => all[p.id]);
  for (const p of s.pieces) [p.r, p.c] = all[p.id];
  Object.assign(s.players.blue, { vip: 'blue-lord', target: 'red-priest', ruren: 30 });
  Object.assign(s.players.red, { vip: 'red-lord', target: 'blue-priest', ruren: 30 });
  return s;
}
export const get = (s: GameState, id: string): Piece => {
  const p = s.pieces.find((q) => q.id === id);
  if (!p) throw new Error(`${id} 없음`);
  return p;
};
export const alive = (s: GameState, id: string) => s.pieces.some((p) => p.id === id);
export const seen = (es: GameEvent[], t: GameEvent['t']) => es.filter((e) => e.t === t);
/** 두 사람이 차례를 n번씩 넘긴다 */
export function pass(s: GameState, times: number) { for (let i = 0; i < times && !s.result; i++) ok(s, s.current, { kind: 'end' }); }
