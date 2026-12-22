/** 대전 상대와 이어 주는 길. 화면은 AI와 두는지 사람과 두는지 구분하지 않는다. */
import { decide, LEVELS, type Level } from '../rules/ai.ts';
import { other } from '../rules/data.ts';
import { Match, type MatchMsg } from '../rules/match.ts';
import type { Action, Faction } from '../rules/types.ts';
import { viewFor } from '../rules/view.ts';
import { load, save } from './settings.ts';

export type Msg =
  | MatchMsg
  | { t: 'denied'; text: string }
  | { t: 'foe'; online: boolean; seconds: number }
  | { t: 'rematch' }
  | { t: 'left' };
export interface Session {
  readonly foe: string;
  readonly local: boolean;
  onMsg: (m: Msg) => void;
  act(a: Action): void;
  next(): void;
  forfeit(): void;
  rematch(): void;
  leave(): void;
  /** 화면이 연출을 마쳤다. AI는 그제야 다음 수를 둔다. */
  settled(): void;
}

interface Saved { level: Level; you: Faction; match: ReturnType<Match['dump']> }
export const savedGame = () => load<Saved>('game');

export class LocalSession implements Session {
  readonly local = true;
  readonly foe: string;
  onMsg: (m: Msg) => void = () => {};
  private match!: Match;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private dead = false;

  constructor(readonly level: Level, public you: Faction = Math.random() < 0.5 ? 'blue' : 'red') { this.foe = LEVELS[level].name; }

  start(saved?: Saved | null) {
    this.match = new Match((to, m) => { if (to === this.you) { this.keep(m); this.onMsg(m); } }, { seed: Math.floor(Math.random() * 2 ** 31), timed: false });
    if (saved) this.match.restore(saved.match); else this.match.start();
  }
  private keep(m: MatchMsg) {
    // 판이 끝난 순간은 저장하지 않는다: 이어 하면 다음 판부터 시작한다
    if (m.t === 'matchOver') save('game', null);
    else queueMicrotask(() => { if (!this.dead && !this.match.winner) save('game', { level: this.level, you: this.you, match: this.match.dump() } satisfies Saved); });
  }
  settled() {
    if (this.dead || this.timer) return;
    const s = this.match.state, ai = other(this.you);
    if (this.match.winner) return;
    const waiting = s.phase === 'deploy' ? !s.players[ai].deployed : s.phase === 'play' && s.current === ai;
    if (!waiting) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.dead || this.match.winner) return;
      const bad = this.match.act(ai, decide(viewFor(this.match.state, ai), this.level));
      if (bad) this.match.act(ai, { kind: 'end' });
    }, s.phase === 'deploy' ? 1400 : 420);
  }
  act(a: Action) { const no = this.match.act(this.you, a); if (no) this.onMsg({ t: 'denied', text: no }); }
  next() { this.match.next(other(this.you)); this.match.next(this.you); }
  forfeit() { this.match.forfeit(this.you); }
  rematch() { this.stop(); this.dead = false; this.you = other(this.you); this.start(); }
  private stop() { this.dead = true; if (this.timer) clearTimeout(this.timer); this.timer = null; }
  leave() { this.stop(); }
}

/* ── 온라인 ───────────────────────────────────────── */
export type ServerMsg =
  | Msg
  | { t: 'welcome'; token: string; resumed: boolean }
  | { t: 'queued' }
  | { t: 'room'; code: string }
  | { t: 'matched'; foe: string }
  | { t: 'error'; text: string };

/** 서버와의 연결. 끊기면 1분 동안 다시 잇는다. */
export class Net {
  private ws: WebSocket | null = null;
  private token = Net.saved();
  private closed = false;
  private tries = 0;
  onMsg: (m: ServerMsg) => void = () => {};
  onState: (s: 'open' | 'retry' | 'dead') => void = () => {};

  constructor(private name: string) { this.open(); }
  /** 새로 고쳐도 두던 대전으로 돌아올 수 있게 탭마다 기억한다 */
  static saved() { try { return sessionStorage.getItem('ms.token') ?? ''; } catch { return ''; } }
  private static keep(t: string) { try { if (t) sessionStorage.setItem('ms.token', t); else sessionStorage.removeItem('ms.token'); } catch { /* 기억하지 못해도 대전은 된다 */ } }
  private url() {
    const q = new URLSearchParams(location.search).get('server');
    if (q && /^wss?:\/\//.test(q)) return q;
    return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  }
  private open() {
    const ws = (this.ws = new WebSocket(this.url()));
    ws.onopen = () => { ws.send(JSON.stringify({ t: 'hello', name: this.name, token: this.token })); };
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as ServerMsg;
      if (m.t === 'welcome') { this.token = m.token; Net.keep(m.token); this.tries = 0; this.onState('open'); }
      this.onMsg(m);
    };
    ws.onclose = () => {
      if (this.closed) return;
      if (++this.tries > 30 || (!this.token && this.tries > 2)) { this.closed = true; this.onState('dead'); return; }
      this.onState('retry'); setTimeout(() => this.open(), Math.min(4000, 400 * this.tries));
    };
  }
  send(m: object) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  close() { this.closed = true; this.send({ t: 'leave' }); Net.keep(''); this.ws?.close(); }
}

export class NetSession implements Session {
  readonly local = false;
  onMsg: (m: Msg) => void = () => {};
  constructor(private net: Net, readonly foe: string) {}
  act(action: Action) { this.net.send({ t: 'act', action }); }
  next() { this.net.send({ t: 'next' }); }
  forfeit() { this.net.send({ t: 'forfeit' }); }
  rematch() { this.net.send({ t: 'rematch' }); }
  leave() { this.net.close(); }
  settled() {}
}
