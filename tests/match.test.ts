import { describe, expect, it } from 'vitest';
import { decide, suspect, type Level } from '../src/rules/ai.ts';
import { Match, type MatchMsg } from '../src/rules/match.ts';
import type { Faction } from '../src/rules/types.ts';
import { viewFor } from '../src/rules/view.ts';
import { get, scene } from './helpers.ts';

const rng = (seed: number) => () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

/** AI끼리 매치를 끝까지 둔다. */
export function selfPlay(levels: Record<Faction, Level>, seed: number) {
  let result: Extract<MatchMsg, { t: 'matchOver' }> | null = null;
  const reasons: string[] = [];
  const m = new Match((f, msg) => {
    if (msg.t === 'matchOver') result = msg;
    if (f === 'blue' && msg.t === 'update') for (const e of msg.events) if (e.t === 'over') reasons.push(`${e.result.winner}/${e.result.reason}/${m.state.turn}`);
  }, { seed, timed: false });
  m.start();
  const rand = rng(seed + 5);
  for (let i = 0; i < 4000 && !result; i++) {
    if (m.state.phase === 'over') { m.next('blue'); m.next('red'); continue; }
    const f: Faction = m.state.phase === 'deploy' ? (m.state.players.blue.deployed ? 'red' : 'blue') : m.state.current;
    const err = m.act(f, decide(viewFor(m.state, f), levels[f], rand));
    if (err) throw new Error(err);
  }
  return { result: result as Extract<MatchMsg, { t: 'matchOver' }> | null, reasons };
}

describe('매치', () => {
  it.each(['easy', 'normal', 'hard'] as Level[])('%s AI가 규칙에 맞는 수만 두고 3판 2선승을 끝낸다', (level) => {
    const { result } = selfPlay({ blue: level, red: level }, 21);
    expect(result).not.toBeNull();
    expect(Math.max(result!.score.blue, result!.score.red)).toBe(2);
  });

  it('시간 규칙: 배치는 그대로 시작, 차례는 넘어가고, 세 번 연속이면 판을 진다', () => {
    let now = 0;
    const m = new Match(() => {}, { seed: 2, timed: true, now: () => now });
    m.start();
    now += 45_000; m.tick();
    expect(m.state.phase).toBe('play');
    const first = m.state.current;
    for (let i = 0; i < 2; i++) { now += 60_000; m.tick(); expect(m.act(m.state.current, { kind: 'end' })).toBeNull(); }
    expect(m.state.result).toBeNull();
    now += 60_000; m.tick();
    expect(m.state.result).toEqual({ winner: first === 'blue' ? 'red' : 'blue', reason: 'timeout' });
  });

  it('기권하면 매치를 진다', () => {
    const got: MatchMsg[] = [];
    const m = new Match((_, x) => got.push(x), { seed: 2, timed: false });
    m.start(); m.forfeit('blue');
    expect(got.at(-1)).toMatchObject({ t: 'matchOver', winner: 'red', reason: 'forfeit' });
  });
});

describe('AI', () => {
  it('이길 수 있으면 바로 이긴다', () => {
    const s = scene({ 'blue-archer': [6, 6], 'red-lord': [6, 8] });
    s.players.blue.targetDone = true;
    s.players.blue.notes.push({ kind: 'bribeVip', turn: 1, piece: 'red-lord', stale: false });
    for (const level of ['normal', 'hard'] as Level[]) expect(decide(viewFor(s, 'blue'), level, () => 0.5)).toMatchObject({ kind: 'execute', target: 'red-lord' });
  });
  it('얻은 정보로 의심이 바뀌고, 실제 VIP를 엿보지 않는다', () => {
    const s = scene({ 'red-spy': [5, 5], 'red-archer': [5, 6] });
    const before = suspect(viewFor(s, 'blue'));
    s.players.red.vip = 'red-spy';
    expect(suspect(viewFor(s, 'blue'))).toEqual(before);
    s.players.blue.notes.push({ kind: 'interrogate', turn: 1, piece: 'red-spy', vip: false, stale: false });
    expect(suspect(viewFor(s, 'blue')).get('red-spy')!).toBeLessThan(before.get('red-spy')!);
    expect(get(s, 'red-spy')).toBeTruthy();
  });
});
