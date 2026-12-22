import { describe, expect, it } from 'vitest';
import { decide } from '../src/rules/ai.ts';
import type { MatchMsg } from '../src/rules/match.ts';
import type { View } from '../src/rules/types.ts';
import { Hub, type Conn } from '../src/server/hub.ts';

type Any = { t: string } & Record<string, any>;
class Client implements Conn {
  got: Any[] = []; view: View | null = null; closed = false; token = '';
  constructor(private hub: Hub, name = '손님', token = '') { this.say({ t: 'hello', name, token }); }
  send(m: object) { const x = JSON.parse(JSON.stringify(m)) as Any; this.got.push(x); if (x.t === 'welcome') this.token = x.token; if (x.view) this.view = x.view; }
  close() { this.closed = true; }
  say(m: object) { this.hub.receive(this, JSON.stringify(m)); }
  drop() { this.hub.close(this); }
  last(t: string) { return this.got.filter((m) => m.t === t).at(-1); }
}
let clock = 0;
const setup = (time?: ConstructorParameters<typeof Hub>[0]) => { clock = 1e6; const hub = new Hub({ now: () => clock, seed: () => 11, ...time }); return hub; };
const pair = (hub: Hub) => { const a = new Client(hub, '가'), b = new Client(hub, '나'); a.say({ t: 'quick' }); b.say({ t: 'quick' }); return [a, b] as const; };
const ready = (cs: readonly Client[]) => { for (const c of cs) c.say({ t: 'act', action: decide(c.view!, 'easy', () => 0.5) }); };
const wait = (hub: Hub, s: number) => { clock += s * 1000; hub.tick(); };

describe('대전장', () => {
  it('빠른 대전은 먼저 온 두 사람을 다른 진영으로 짝짓는다', () => {
    const [a, b] = pair(setup());
    expect(a.last('matched')!.foe).toBe('나'); expect(b.last('matched')!.foe).toBe('가');
    expect(new Set([a.view!.you, b.view!.you]).size).toBe(2);
  });
  it('방 코드로 만나고, 없는 코드와 찬 방은 거절한다', () => {
    const hub = setup(), a = new Client(hub), b = new Client(hub), c = new Client(hub);
    a.say({ t: 'create' });
    const code = a.last('room')!.code;
    expect(code).toMatch(/^[A-Z2-9]{6}$/);
    b.say({ t: 'join', code: 'ZZZZZZ' }); expect(b.last('error')).toBeTruthy();
    b.say({ t: 'join', code: code.toLowerCase() }); expect(b.last('matched')).toBeTruthy();
    c.say({ t: 'join', code }); expect(c.last('error')).toBeTruthy();
  });
  it('봇 둘이 규칙대로 매치를 끝까지 둔다', () => {
    const hub = setup(), cs = pair(hub);
    for (let i = 0; i < 3000 && !cs[0].last('matchOver'); i++) {
      clock += 200;
      for (const c of cs) {
        const v = c.view!;
        if (v.phase === 'over') c.say({ t: 'next' });
        else if (v.phase === 'deploy' ? !v.me.deployed : v.current === v.you) c.say({ t: 'act', action: decide(v, 'normal', () => 0.4) });
      }
    }
    expect(cs[0].last('matchOver')).toBeTruthy();
    expect(cs.flatMap((c) => c.got).filter((m) => m.t === 'denied')).toEqual([]);
  }, 60000);
  it('상대에게 가는 어떤 소식에도 내 지령, 손패, 처형한 기물이 없다', () => {
    const hub = setup(), cs = pair(hub);
    ready(cs);
    for (let i = 0; i < 160 && cs[0].view!.phase === 'play'; i++) { clock += 200; const c = cs.find((x) => x.view!.current === x.view!.you)!; c.say({ t: 'act', action: decide(c.view!, 'normal', () => 0.3) }); }
    for (const c of cs) {
      const you = c.view!.you;
      for (const m of c.got as unknown as MatchMsg[]) {
        if (m.t !== 'round' && m.t !== 'update') continue;
        if (m.view.phase !== 'over') { expect(m.view.reveal).toBeNull(); expect(Object.keys(m.view.foe).sort()).toEqual(['curfew', 'deployed', 'famine', 'hand', 'ruren', 'turns']); }
        for (const p of m.view.pieces) if (p.owner !== you) { expect(p).not.toHaveProperty('oath'); expect(p).not.toHaveProperty('double'); }
        if (m.t !== 'update') continue;
        for (const e of m.events) {
          if (e.t === 'strike' && e.faction !== you) { expect(e.by).toBeNull(); expect(e.ranged).toBe(false); }
          if (e.t === 'death' && e.piece.owner === you) expect(e.cause).not.toBe('snipe');
          if (e.t === 'bought' && e.faction !== you) expect(e.card).toBeNull();
          if (['report', 'exposed', 'newVip', 'newTarget', 'condition', 'restock'].includes(e.t)) expect((e as { faction: string }).faction).toBe(you);
        }
      }
    }
  });
  it('끊겼다 돌아오면 두던 판을 그대로 받는다', () => {
    const hub = setup(), [a, b] = pair(hub);
    ready([a, b]);
    a.drop(); expect(b.last('foe')!.online).toBe(false);
    wait(hub, 30);
    const back = new Client(hub, '가', a.token);
    expect(back.last('welcome')!.resumed).toBe(true); expect(back.view!.phase).toBe('play'); expect(back.view!.you).toBe(a.view!.you);
    expect(b.last('foe')!.online).toBe(true);
    wait(hub, 40); expect(b.last('matchOver')).toBeUndefined();
  });
  it('1분 안에 돌아오지 않으면 매치에서 진다', () => {
    const hub = setup(), [a, b] = pair(hub);
    a.drop(); wait(hub, 59); expect(b.last('matchOver')).toBeUndefined();
    wait(hub, 2); expect(b.last('matchOver')).toMatchObject({ winner: b.view!.you, reason: 'forfeit' });
    expect(hub.size.players).toBe(1);
  });
  it('배치 시간이 지나면 놓인 그대로 시작하고, 차례를 세 번 넘기면 판을 잃는다', () => {
    const hub = setup(), [a, b] = pair(hub);
    wait(hub, 46); expect(a.view!.phase).toBe('play');
    const idle = [a, b].find((c) => c.view!.current === c.view!.you)!, other = idle === a ? b : a;
    for (let i = 0; i < 3 && a.view!.phase === 'play'; i++) { wait(hub, 61); if (a.view!.phase === 'play') other.say({ t: 'act', action: { kind: 'end' } }); }
    expect(a.view!.result).toEqual({ winner: other.view!.you, reason: 'timeout' });
  });
  it('다시 겨루면 진영이 바뀐다', () => {
    const hub = setup(), [a, b] = pair(hub);
    const was = a.view!.you;
    a.say({ t: 'forfeit' }); a.say({ t: 'rematch' }); expect(b.last('rematch')).toBeTruthy();
    b.say({ t: 'rematch' }); expect(a.view!.you).not.toBe(was); expect(a.view!.phase).toBe('deploy');
  });
  it('엉터리 입력에 죽지 않고, 쏟아 부으면 끊는다', () => {
    const hub = setup(), [a, b] = pair(hub);
    ready([a, b]);
    for (const x of ['', '{', 'null', '[]', '1', '{"t":"act"}', '{"t":"act","action":null}', '{"t":"act","action":{"kind":"move"}}', '{"t":"act","action":{"kind":"move","piece":"__proto__","to":7}}', '{"t":"act","action":{"kind":"card","card":"constructor","pieces":{}}}', '{"t":"act","action":{"kind":"buy","slot":"length"}}', '{"t":"join","code":{}}']) { clock += 500; hub.receive(a, x); }
    clock += 5000; b.say({ t: 'act', action: { kind: 'execute', piece: {}, target: [] } });
    expect(a.view!.phase).toBe('play');
    for (let i = 0; i < 200 && !a.closed; i++) a.say({ t: 'quick' });
    expect(a.closed).toBe(true);
  });
});
