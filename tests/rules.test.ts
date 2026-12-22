import { describe, expect, it } from 'vitest';
import { CARDS } from '../src/rules/data.ts';
import { act, newRound } from '../src/rules/engine.ts';
import { movesOf, whyCard } from '../src/rules/legal.ts';
import { article } from '../src/rules/news.ts';
import type { CardId, Cell, GameState } from '../src/rules/types.ts';
import { maskEvent, viewFor } from '../src/rules/view.ts';
import { alive, deploy, get, no, ok, pass, scene, seen, started } from './helpers.ts';

const give = (s: GameState, ...cards: CardId[]) => { s.players[s.current].hand = cards; };
const openBribes = (s: GameState) => { s.players.blue.turns = s.players.red.turns = 3; };

describe('판 시작과 배치', () => {
  it('궁정 기물 6, 농노 4, 카드 5장(암살 후 변경 포함), 상점 3장, 덱은 모두 26장', () => {
    const s = newRound(7, 'red');
    for (const f of ['blue', 'red'] as const) {
      const mine = s.pieces.filter((p) => p.owner === f);
      expect(mine.filter((p) => p.type !== 'serf')).toHaveLength(6);
      expect(mine.filter((p) => p.type === 'serf')).toHaveLength(4);
      const pl = s.players[f];
      expect(pl.hand).toHaveLength(5);
      expect(new Set(pl.hand).size).toBe(5);
      expect(pl.hand).toContain('switch');
      expect(pl.market).toHaveLength(3);
      expect(pl.hand.length - 1 + pl.market.length + pl.deck.length).toBe(26);
      expect(pl.vip.startsWith(f)).toBe(true);
      expect(pl.vip).not.toContain('serf');
      expect(pl.target).not.toContain('serf');
      expect(pl.target!.startsWith(f)).toBe(false);
    }
  });
  it('같은 씨앗이면 같은 판', () => expect(newRound(42, 'blue')).toEqual(newRound(42, 'blue')));
  it('상대 배치는 둘 다 마칠 때까지 보이지 않는다', () => {
    const s = newRound(3, 'blue');
    deploy(s, 'blue');
    expect(viewFor(s, 'red').pieces.every((p) => p.owner === 'red')).toBe(true);
    deploy(s, 'red');
    expect(viewFor(s, 'red').pieces).toHaveLength(20);
    expect(s.phase).toBe('play');
  });
  it('진영 밖, 겹침, 빠진 기물은 막는다', () => {
    const s = newRound(3, 'blue');
    const base = Object.fromEntries(s.pieces.filter((p) => p.owner === 'blue').map((p) => [p.id, { r: p.r, c: p.c } as Cell]));
    no(s, 'blue', { kind: 'deploy', layout: { ...base, 'blue-lord': { r: 2, c: 0 } } });
    no(s, 'blue', { kind: 'deploy', layout: { ...base, 'blue-lord': base['blue-spy'] } });
    const { ['blue-spy']: _, ...missing } = base;
    no(s, 'blue', { kind: 'deploy', layout: missing });
    no(s, 'blue', { kind: 'deploy', layout: { ...missing, 'red-spy': { r: 0, c: 0 } } });
  });
});

describe('차례와 경제', () => {
  it('AP 3, 외곽 농노 2루렌씩', () => {
    const s = started();
    expect(s.ap).toBe(3);
    expect(s.players.blue.ruren).toBe(8);
    expect(s.players.red.ruren).toBe(0);
  });
  it('외곽을 벗어난 농노는 수입이 없고, 궁정에 선 궁정 기물은 1루렌', () => {
    const s = scene({ 'blue-serf1': [1, 1], 'blue-serf2': [2, 2], 'blue-spy': [4, 4], 'blue-serf3': [5, 5] });
    const before = s.players.blue.ruren;
    pass(s, 2);
    expect(s.players.blue.ruren - before).toBe(3);
  });
  it('내 차례가 아니면 못 둔다', () => { no(started(), 'red', { kind: 'end' }); });
  it('8차례마다 궁정 사건', () => {
    const s = started();
    pass(s, 7);
    expect(seen(ok(s, s.current, { kind: 'end' }), 'court')).toHaveLength(1);
  });
  it('3차례를 마칠 때마다 상점이 새로 깔린다', () => {
    const s = started();
    pass(s, 4);
    expect(seen(ok(s, 'blue', { kind: 'end' }), 'restock')).toHaveLength(1);
    expect(s.players.blue.market).toHaveLength(3);
  });
  it('상점: 1 AP와 3루렌, 차례마다 한 장, 손패 6장까지', () => {
    const s = started();
    const card = s.players.blue.market[1];
    ok(s, 'blue', { kind: 'buy', slot: 1 });
    expect([s.ap, s.players.blue.ruren, s.players.blue.hand.at(-1)]).toEqual([2, 5, card]);
    no(s, 'blue', { kind: 'buy', slot: 0 });
    pass(s, 2);
    expect(no(s, 'blue', { kind: 'buy', slot: 0 })).toContain('6장');
  });
});

describe('이동과 처형', () => {
  it('이동 방식: 직선 2, 대각선 3, 막히면 못 넘는다', () => {
    const s = scene({ 'blue-paladin': [4, 4], 'blue-assassin': [5, 0], 'red-serf1': [5, 4] });
    const v = viewFor(s, 'blue');
    const cells = (id: string) => movesOf(v.pieces, v.pieces.find((p) => p.id === id)!).map((c) => `${c.r}${c.c}`).sort();
    expect(cells('blue-paladin')).toEqual(['24', '34', '42', '43', '45', '46']);
    expect(cells('blue-assassin')).toEqual(['23', '32', '41', '61', '72', '83']);
  });
  it('사거리 안이면 한 방에 죽고, 밖이면 못 친다', () => {
    const s = scene({ 'blue-archer': [4, 4], 'red-spy': [4, 7], 'red-assassin': [4, 8] });
    no(s, 'blue', { kind: 'execute', piece: 'blue-archer', target: 'red-assassin' });
    ok(s, 'blue', { kind: 'execute', piece: 'blue-archer', target: 'red-spy' });
    expect(alive(s, 'red-spy')).toBe(false);
    expect(s.ap).toBe(2);
    ok(s, 'blue', { kind: 'snipe', piece: 'blue-archer', target: 'red-assassin' });
    expect(alive(s, 'red-assassin')).toBe(false);
    expect(s.ap).toBe(0);
  });
  it('사제는 처형하지 않고, 농노는 셋이 뭉쳐야 싸운다', () => {
    const s = scene({ 'blue-serf1': [4, 4], 'blue-serf2': [4, 5], 'red-spy': [5, 4], 'blue-priest': [5, 5] });
    no(s, 'blue', { kind: 'execute', piece: 'blue-priest', target: 'red-spy' });
    no(s, 'blue', { kind: 'execute', piece: 'blue-serf1', target: 'red-spy' });
    s.pieces.push({ ...get(s, 'blue-serf2'), id: 'blue-serf3', r: 3, c: 4 });
    ok(s, 'blue', { kind: 'execute', piece: 'blue-serf1', target: 'red-spy' });
  });
  it('축복은 한 번 막고, 자객은 무시한다', () => {
    const s = scene({ 'blue-archer': [4, 4], 'blue-assassin': [6, 4], 'red-spy': [5, 5], 'red-archer': [5, 6] });
    get(s, 'red-spy').blessed = get(s, 'red-archer').blessed = true;
    ok(s, 'blue', { kind: 'execute', piece: 'blue-archer', target: 'red-spy' });
    expect(alive(s, 'red-spy')).toBe(true);
    ok(s, 'blue', { kind: 'execute', piece: 'blue-archer', target: 'red-spy' });
    expect(alive(s, 'red-spy')).toBe(false);
    ok(s, 'blue', { kind: 'execute', piece: 'blue-assassin', target: 'red-archer' });
    expect(alive(s, 'red-archer')).toBe(false);
  });
  it('축복은 상대의 다음 차례까지만 간다', () => {
    const s = scene({ 'blue-spy': [0, 8] });
    ok(s, 'blue', { kind: 'bless', piece: 'blue-priest', target: 'blue-spy' });
    ok(s, 'blue', { kind: 'end' });
    expect(get(s, 'blue-spy').blessed).toBe(true);
    ok(s, 'red', { kind: 'end' });
    expect(get(s, 'blue-spy').blessed).toBe(false);
  });
  it('왕가의 지휘: 적은 다음 차례에 묶이고, 성기사는 이번 차례 두 칸을 친다', () => {
    const s = scene({ 'blue-lord': [4, 4], 'blue-paladin': [4, 5], 'red-spy': [5, 4], 'red-archer': [4, 7] });
    ok(s, 'blue', { kind: 'royal', piece: 'blue-lord' });
    ok(s, 'blue', { kind: 'execute', piece: 'blue-paladin', target: 'red-archer' });
    ok(s, 'blue', { kind: 'end' });
    expect(no(s, 'red', { kind: 'move', piece: 'red-spy', to: { r: 6, c: 4 } })).toContain('지휘');
    pass(s, 2);
    ok(s, 'red', { kind: 'move', piece: 'red-spy', to: { r: 6, c: 4 } });
  });
});

describe('매수', () => {
  const s0 = () => { const s = scene({ 'blue-spy': [4, 4], 'blue-archer': [4, 6], 'red-archer': [5, 5], 'red-serf1': [5, 4] }); return s; };
  it('네 번째 차례부터, 첩자는 3 할인(최소 2)', () => {
    const s = s0();
    expect(no(s, 'blue', { kind: 'bribe', piece: 'blue-spy', target: 'red-archer' })).toContain('네 번째');
    openBribes(s);
    ok(s, 'blue', { kind: 'bribe', piece: 'blue-spy', target: 'red-serf1' });
    expect(s.players.blue.ruren).toBe(28);
    ok(s, 'blue', { kind: 'bribe', piece: 'blue-archer', target: 'red-archer' });
    expect(s.players.blue.ruren).toBe(22);
    expect(get(s, 'red-archer')).toMatchObject({ owner: 'blue', puppet: true });
  });
  it('군주와 성기사 곁은 매수되지 않는다', () => {
    const s = scene({ 'blue-spy': [4, 4], 'red-lord': [5, 4], 'red-archer': [5, 5], 'red-paladin': [6, 6] });
    openBribes(s);
    expect(no(s, 'blue', { kind: 'bribe', piece: 'blue-spy', target: 'red-lord' })).toContain('군주');
    expect(no(s, 'blue', { kind: 'bribe', piece: 'blue-spy', target: 'red-archer' })).toContain('성기사');
  });
  it('VIP를 매수하려 하면 AP만 잃고 정체가 드러난다', () => {
    const s = s0(); openBribes(s);
    s.players.red.vip = 'red-archer';
    const es = ok(s, 'blue', { kind: 'bribe', piece: 'blue-spy', target: 'red-archer' });
    expect([s.players.blue.ruren, s.ap, s.players.red.exposed]).toEqual([30, 2, true]);
    expect(seen(es, 'exposed')).toHaveLength(1);
    expect(get(s, 'red-archer').owner).toBe('red');
  });
  it('충성 서약이면 실패하지만 VIP인지는 드러나지 않는다', () => {
    const s = s0(); openBribes(s);
    s.players.red.vip = 'red-archer'; get(s, 'red-archer').oath = true;
    ok(s, 'blue', { kind: 'bribe', piece: 'blue-spy', target: 'red-archer' });
    expect(s.players.red.exposed).toBe(false);
  });
  it('타겟을 매수하면 타겟 조건을 이룬다', () => {
    const s = s0(); openBribes(s);
    s.players.blue.target = 'red-archer';
    ok(s, 'blue', { kind: 'bribe', piece: 'blue-spy', target: 'red-archer' });
    expect(s.players.blue.targetDone).toBe(true);
  });
  it('은화 서른 닢: 반값, 두 칸, 한 번만', () => {
    const s = scene({ 'blue-archer': [4, 4], 'red-archer': [4, 6], 'red-spy': [6, 4] }); openBribes(s);
    give(s, 'silver');
    ok(s, 'blue', { kind: 'card', card: 'silver' });
    ok(s, 'blue', { kind: 'bribe', piece: 'blue-archer', target: 'red-archer' });
    expect(s.players.blue.ruren).toBe(25);
    no(s, 'blue', { kind: 'bribe', piece: 'blue-archer', target: 'red-spy' });
  });
});

describe('승리', () => {
  it('타겟과 VIP를 모두 처형하면 바로 이긴다', () => {
    const s = scene({ 'blue-archer': [6, 6], 'red-lord': [6, 8], 'red-priest': [6, 9] });
    ok(s, 'blue', { kind: 'execute', piece: 'blue-archer', target: 'red-priest' });
    expect(s.result).toBeNull();
    ok(s, 'blue', { kind: 'execute', piece: 'blue-archer', target: 'red-lord' });
    expect(s.result).toEqual({ winner: 'blue', reason: 'double' });
    no(s, 'blue', { kind: 'end' });
  });
  it('타겟이 곧 VIP면 한 번에 이긴다', () => {
    const s = scene({ 'blue-archer': [6, 6], 'red-lord': [6, 8] });
    s.players.blue.target = 'red-lord';
    ok(s, 'blue', { kind: 'execute', piece: 'blue-archer', target: 'red-lord' });
    expect(s.result?.winner).toBe('blue');
  });
  it('20차례가 지나면 궁정 심판: 조건 → 궁정 기물 → 루렌', () => {
    const run = (setup: (s: GameState) => void) => { const s = scene({}); setup(s); pass(s, 40); return s.result; };
    expect(run((s) => { s.players.red.targetDone = true; })).toEqual({ winner: 'red', reason: 'judgement' });
    expect(run((s) => { s.pieces = s.pieces.filter((p) => p.id !== 'red-priest'); })).toEqual({ winner: 'blue', reason: 'judgement' });
    expect(run((s) => { s.players.red.ruren += 9; })).toEqual({ winner: 'red', reason: 'judgement' });
    expect(run(() => {})).toEqual({ winner: null, reason: 'judgement' });
  });
});

describe('카드', () => {
  const near = () => scene({ 'blue-spy': [4, 4], 'blue-assassin': [4, 5], 'blue-serf1': [1, 1], 'blue-serf2': [2, 2], 'red-archer': [5, 4], 'red-spy': [5, 6], 'red-serf1': [5, 7] });
  it('차례마다 한 장, 비용을 낸다', () => {
    const s = near(); give(s, 'curfew', 'famine');
    ok(s, 'blue', { kind: 'card', card: 'curfew' });
    expect(s.players.blue.ruren).toBe(24);
    no(s, 'blue', { kind: 'card', card: 'famine' });
    expect(seen(ok(s, 'blue', { kind: 'end' }), 'turn')[0]).toMatchObject({ ap: 2 });
  });
  it('세금 징수는 외곽 농노만 세고, 외곽 농노가 없으면 쓸 수 없다', () => {
    const s = near(); give(s, 'tax');
    const t = structuredClone(s);
    ok(s, 'blue', { kind: 'card', card: 'tax' });
    expect(s.players.blue.ruren).toBe(33);
    get(t, 'blue-serf1').r = 3;
    expect(no(t, 'blue', { kind: 'card', card: 'tax' })).toContain('외곽');
    expect(CARDS.tax.text).toContain('외곽');
  });
  it('흉년: 다음 차례 수입 0', () => {
    const s = scene({ 'red-serf1': [8, 8] }); give(s, 'famine');
    ok(s, 'blue', { kind: 'card', card: 'famine' });
    ok(s, 'blue', { kind: 'end' });
    expect(s.players.red.ruren).toBe(30);
    pass(s, 2);
    expect(s.players.red.ruren).toBe(32);
  });
  it('징집령: 사거리 1, 수입 없음', () => {
    const s = near(); give(s, 'conscript');
    ok(s, 'blue', { kind: 'card', card: 'conscript', pieces: ['blue-serf1'] });
    pass(s, 2);
    expect(s.players.blue.ruren).toBe(28 + 2);
  });
  it('밀정의 보고와 위조 서신', () => {
    const s = near(); s.players.red.vip = 'red-spy';
    const pieces = ['red-spy', 'red-archer', 'red-serf1'];
    const t = structuredClone(s);
    give(s, 'report');
    expect(seen(ok(s, 'blue', { kind: 'card', card: 'report', pieces }), 'report')[0]).toMatchObject({ any: true });
    expect(s.players.red.exposed).toBe(false);
    give(t, 'report'); t.players.blue.misled = true;
    expect(seen(ok(t, 'blue', { kind: 'card', card: 'report', pieces }), 'report')[0]).toMatchObject({ any: false });
    expect(t.players.blue.misled).toBe(false);
    no(near(), 'blue', { kind: 'card', card: 'report', pieces: ['red-spy', 'red-spy', 'red-archer'] });
  });
  it('심문은 VIP를 노출시키고, 위조됐으면 노출되지 않는다', () => {
    const s = near(); s.players.red.vip = 'red-archer';
    const t = structuredClone(s);
    ok(s, 'blue', { kind: 'interrogate', piece: 'blue-spy', target: 'red-archer' });
    expect(s.players.red.exposed).toBe(true);
    t.players.blue.misled = true;
    expect(ok(t, 'blue', { kind: 'interrogate', piece: 'blue-spy', target: 'red-archer' })[0]).toMatchObject({ vip: false });
    expect(t.players.red.exposed).toBe(false);
  });
  it('암살 후 변경: 노출된 뒤에만, 새 VIP와 새 타겟', () => {
    const s = near(); give(s, 'switch');
    s.players.blue.vip = 'blue-spy'; s.players.red.target = 'blue-spy';
    no(s, 'blue', { kind: 'card', card: 'switch' });
    s.players.blue.exposed = true;
    ok(s, 'blue', { kind: 'card', card: 'switch' });
    expect(alive(s, 'blue-spy')).toBe(false);
    expect(alive(s, s.players.blue.vip)).toBe(true);
    expect(s.players.blue.exposed).toBe(false);
    expect(s.players.red.vipDone || s.players.red.targetDone).toBe(false);
    expect(s.players.red.target).not.toBe('blue-spy');
  });
  it('봉인된 칙령: 타겟이 다른 적으로 바뀐다', () => {
    const s = near(); give(s, 'decree');
    ok(s, 'blue', { kind: 'card', card: 'decree' });
    expect(s.players.blue.target).not.toBe('red-priest');
  });
  it('검열: VIP가 죽어도 상대는 모른다', () => {
    const s = near();
    s.players.red.vip = 'red-archer'; s.players.red.censor = true;
    const es = ok(s, 'blue', { kind: 'execute', piece: 'blue-spy', target: 'red-archer' });
    expect(s.players.blue.vipDone).toBe(true);
    expect(viewFor(s, 'blue').me.vipCond).toBe('unknown');
    const shown = es.map((e) => maskEvent(e, 'blue')).filter(Boolean);
    expect(shown.some((e) => e!.t === 'condition')).toBe(false);
    expect(shown.find((e) => e!.t === 'death')).toMatchObject({ vip: null });
  });
  it('검열된 죽음은 VIP가 아니었어도 똑같이 보인다', () => {
    const look = (vip: string) => {
      const s = near();
      s.players.red.vip = vip; s.players.red.censor = true;
      const es = ok(s, 'blue', { kind: 'execute', piece: 'blue-spy', target: 'red-archer' });
      return JSON.stringify([es.map((e) => maskEvent(e, 'blue')), viewFor(s, 'blue')]);
    };
    expect(look('red-archer')).toBe(look('red-spy'));
  });
  it('독배: 상대의 다음 차례 끝에 죽고, 축복으로 풀린다', () => {
    const s = near(); give(s, 'poison');
    ok(s, 'blue', { kind: 'card', card: 'poison', pieces: ['red-archer'] });
    const t = structuredClone(s);
    pass(s, 1);
    expect(alive(s, 'red-archer')).toBe(true);
    pass(s, 1);
    expect(alive(s, 'red-archer')).toBe(false);
    pass(t, 1);
    Object.assign(get(t, 'red-priest'), { r: 6, c: 4 });
    ok(t, 'red', { kind: 'bless', piece: 'red-priest', target: 'red-archer' });
    pass(t, 1);
    expect(alive(t, 'red-archer')).toBe(true);
  });
  it('그림자 걸음: 네 칸 안의 빈칸, 막힌 길도 넘는다', () => {
    const s = near(); give(s, 'shadow');
    no(s, 'blue', { kind: 'card', card: 'shadow', pieces: ['blue-assassin'], to: { r: 9, c: 5 } });
    no(s, 'blue', { kind: 'card', card: 'shadow', pieces: ['blue-assassin'], to: { r: 5, c: 6 } });
    ok(s, 'blue', { kind: 'card', card: 'shadow', pieces: ['blue-assassin'], to: { r: 7, c: 7 } });
    expect(get(s, 'blue-assassin')).toMatchObject({ r: 7, c: 7 });
  });
  it('대역: 붙어 있는 농노가 대신 죽고, 자객에게는 소용없다', () => {
    const s = near(); get(s, 'red-spy').double = true;
    const t = structuredClone(s);
    Object.assign(get(s, 'blue-spy'), { r: 6, c: 5 });
    ok(s, 'blue', { kind: 'execute', piece: 'blue-spy', target: 'red-spy' });
    expect([alive(s, 'red-spy'), alive(s, 'red-serf1')]).toEqual([true, false]);
    ok(t, 'blue', { kind: 'execute', piece: 'blue-assassin', target: 'red-spy' });
    expect(alive(t, 'red-spy')).toBe(false);
  });
  it('모든 카드에 못 쓰는 이유나 쓸 수 있다는 답이 있다', () => {
    const s = near();
    for (const c of Object.keys(CARDS) as CardId[]) {
      s.players.blue.hand = [c];
      const r = whyCard(viewFor(s, 'blue'), c);
      expect(r === null || r.length > 3).toBe(true);
    }
  });
});

describe('정보 가리기', () => {
  it('당한 쪽은 누가 쳤는지, 저격이었는지 모른다', () => {
    const s = scene({ 'blue-archer': [4, 4], 'red-spy': [4, 8] });
    const shown = ok(s, 'blue', { kind: 'snipe', piece: 'blue-archer', target: 'red-spy' }).map((e) => maskEvent(e, 'red'));
    expect(JSON.stringify(shown)).not.toMatch(/archer|snipe|"ranged":true/);
  });
  it('상대 화면에는 지령, 손패, 상점, 표식이 실리지 않는다', () => {
    const s = started(11);
    get(s, 'blue-archer').oath = get(s, 'blue-archer').double = true;
    const v = viewFor(s, 'red');
    expect(v.pieces.filter((p) => p.owner === 'blue').every((p) => !('oath' in p) && !('double' in p) && !('poisonedBy' in p))).toBe(true);
    expect(v.reveal).toBeNull();
    const t = structuredClone(s);
    Object.assign(t.players.blue, { vip: 'blue-spy', target: 'red-spy', hand: s.players.blue.hand.map(() => 'oath'), market: [], deck: [], censor: true, exposed: true });
    expect(viewFor(t, 'red')).toEqual(v);
  });
  it('비밀 카드는 봉인된 칙령으로만 보인다', () => {
    const s = started(); s.players.blue.hand = ['oath'];
    const es = ok(s, 'blue', { kind: 'card', card: 'oath', pieces: ['blue-spy'] });
    const shown = maskEvent(es[0], 'red')!;
    expect(shown).toMatchObject({ card: null, pieces: [] });
    expect(article(shown, 'red', () => undefined, 1)?.body).toBe('봉인된 칙령이 집행되었다.');
  });
  it('엉뚱한 입력을 보내도 판이 망가지지 않는다', () => {
    const s = started();
    const junk: unknown[] = [
      { kind: 'move', piece: 'blue-lord' }, { kind: 'move', piece: 'nobody', to: { r: 1, c: 1 } }, { kind: 'card', card: 'toString' },
      { kind: 'card', card: 'oath', pieces: 'x' }, { kind: 'buy', slot: 'length' }, { kind: 'buy', slot: -1 }, { kind: 'hack' }, { kind: 'execute', piece: 'red-lord', target: 'blue-lord' },
    ];
    for (const j of junk) expect('error' in act(s, 'blue', j as never)).toBe(true);
  });
});
