/** 대전장: 짝짓기, 방 코드, 재접속, 다시 겨루기. 소켓을 모르므로 시험하기 쉽다. */
import { randomBytes, randomInt } from 'node:crypto';
import { TIME, other } from '../rules/data.ts';
import { Match, type MatchOptions } from '../rules/match.ts';
import type { Action, Faction } from '../rules/types.ts';

export interface Conn { send(m: object): void; close(): void }
interface Player { token: string; name: string; conn: Conn | null; room: Room | null; side: Faction; goneAt: number | null; again: boolean }
interface Room { code: string; players: Player[]; match: Match | null }

const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export class Hub {
  private players = new Map<string, Player>();
  private byConn = new Map<Conn, Player>();
  private rooms = new Map<string, Room>();
  private queue: Player[] = [];
  private spent = new Map<Conn, { left: number; at: number }>();

  constructor(private opts: { now?: () => number; time?: MatchOptions['time']; seed?: () => number } = {}) {}
  private get now() { return (this.opts.now ?? Date.now)(); }
  get size() { return { players: this.players.size, rooms: this.rooms.size, waiting: this.queue.length }; }

  /* ── 받기 ─────────────────────────────────────────── */
  /** 1초에 12개, 한꺼번에 30개까지. 넘치면 버리고, 계속되면 끊는다. */
  private allowed(c: Conn) {
    const b = this.spent.get(c) ?? { left: 30, at: this.now };
    b.left = Math.min(30, b.left + ((this.now - b.at) / 1000) * 12) - 1; b.at = this.now;
    this.spent.set(c, b);
    if (b.left < -60) { c.close(); this.close(c); }
    return b.left >= 0;
  }
  receive(c: Conn, raw: string) {
    if (!this.allowed(c)) return;
    let m: Record<string, unknown>;
    try { m = JSON.parse(raw) as typeof m; } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'hello') return this.hello(c, m);
    const p = this.byConn.get(c);
    if (!p) return;
    const match = p.room?.match;
    switch (m.t) {
      case 'quick': return this.quick(p);
      case 'create': return this.create(p);
      case 'join': return this.join(p, String(m.code ?? '').toUpperCase());
      case 'leave': return this.leave(p);
      case 'act': {
        if (!match || !m.action || typeof m.action !== 'object') return;
        let no: string | null;
        try { no = match.act(p.side, m.action as Action); } catch { no = '알 수 없는 행동이다.'; }
        if (no) this.tell(p, { t: 'denied', text: no });
        return;
      }
      case 'next': return match?.next(p.side);
      case 'forfeit': return match?.forfeit(p.side);
      case 'rematch': return this.rematch(p);
    }
  }
  private tell(p: Player, m: object) { p.conn?.send(m); }

  private hello(c: Conn, m: Record<string, unknown>) {
    if (this.byConn.has(c)) return;
    const name = String(m.name ?? '').replace(/[\p{C}<>]/gu, '').trim().slice(0, 12) || '이름 없는 인형사';
    const old = typeof m.token === 'string' ? this.players.get(m.token) : undefined;
    if (old) {
      if (old.conn) { this.byConn.delete(old.conn); old.conn.close(); }
      old.conn = c; old.goneAt = null; this.byConn.set(c, old);
      const live = old.room?.match;
      c.send({ t: 'welcome', token: old.token, resumed: !!live });
      if (live && old.room) {
        const foe = old.room.players.find((q) => q !== old);
        c.send({ t: 'matched', foe: foe?.name ?? '' });
        live.resend(old.side);
        if (live.winner) c.send({ t: 'matchOver', winner: live.winner, score: { ...live.score }, reason: 'score' });
        if (foe) this.tell(foe, { t: 'foe', online: true, seconds: 0 });
      }
      return;
    }
    const p: Player = { token: randomBytes(18).toString('base64url'), name, conn: c, room: null, side: 'blue', goneAt: null, again: false };
    this.players.set(p.token, p); this.byConn.set(c, p);
    c.send({ t: 'welcome', token: p.token, resumed: false });
  }

  /* ── 짝짓기 ────────────────────────────────────────── */
  private quick(p: Player) {
    if (p.room || this.queue.includes(p)) return;
    const foe = this.queue.shift();
    if (!foe) { this.queue.push(p); this.tell(p, { t: 'queued' }); return; }
    const room = this.open(); room.players = [foe, p];
    this.begin(room);
  }
  private open(): Room {
    let code: string;
    do code = Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (this.rooms.has(code));
    const room: Room = { code, players: [], match: null };
    this.rooms.set(code, room);
    return room;
  }
  private create(p: Player) {
    if (p.room) return;
    this.queue = this.queue.filter((q) => q !== p);
    const room = this.open(); room.players = [p]; p.room = room;
    this.tell(p, { t: 'room', code: room.code });
  }
  private join(p: Player, code: string) {
    if (p.room) return;
    const room = this.rooms.get(code);
    if (!room || room.players.length !== 1 || room.match) return this.tell(p, { t: 'error', text: '그 코드의 방이 없다.' });
    room.players.push(p);
    this.begin(room);
  }
  private begin(room: Room, swap = false) {
    const [a, b] = room.players;
    if (swap) for (const p of room.players) p.side = other(p.side);
    else { a.side = randomInt(2) ? 'blue' : 'red'; b.side = other(a.side); }
    for (const p of room.players) { p.room = room; p.again = false; }
    const seed = this.opts.seed?.() ?? randomInt(2 ** 31);
    room.match = new Match((to, m) => { const p = room.players.find((q) => q.side === to); if (p) this.tell(p, m); }, { seed, timed: true, now: this.opts.now, time: this.opts.time });
    if (!swap) { this.tell(a, { t: 'matched', foe: b.name }); this.tell(b, { t: 'matched', foe: a.name }); }
    room.match.start();
  }
  private rematch(p: Player) {
    const room = p.room;
    if (!room?.match?.winner) return;
    if (room.players.length < 2) return this.tell(p, { t: 'left' });
    p.again = true;
    if (room.players.every((q) => q.again)) this.begin(room, true);
    else for (const q of room.players) if (q !== p) this.tell(q, { t: 'rematch' });
  }

  /* ── 떠나기 ────────────────────────────────────────── */
  private leave(p: Player) {
    this.queue = this.queue.filter((q) => q !== p);
    const room = p.room;
    if (!room) return;
    if (room.match && !room.match.winner) room.match.forfeit(p.side);
    room.players = room.players.filter((q) => q !== p); p.room = null;
    for (const q of room.players) this.tell(q, { t: 'left' });
    if (!room.players.length) this.rooms.delete(room.code);
    if (!p.conn) this.players.delete(p.token);
  }
  close(c: Conn) {
    this.spent.delete(c);
    const p = this.byConn.get(c);
    if (!p) return;
    this.byConn.delete(c);
    p.conn = null;
    if (p.room?.match && !p.room.match.winner) {
      p.goneAt = this.now;
      for (const q of p.room.players) if (q !== p) this.tell(q, { t: 'foe', online: false, seconds: this.away });
    } else { this.leave(p); this.players.delete(p.token); }
  }
  private get away() { return this.opts.time?.away ?? TIME.away; }
  /** 서버가 자주 부른다: 차례 시간과 끊긴 사람을 살핀다 */
  tick() {
    for (const room of [...this.rooms.values()]) room.match?.tick();
    for (const p of [...this.players.values()]) if (p.goneAt !== null && this.now - p.goneAt >= this.away * 1000) { p.goneAt = null; this.leave(p); this.players.delete(p.token); }
  }
}
