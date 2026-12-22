/** 3판 2선승 매치 진행. 서버와 AI 대전이 같은 코드를 쓴다. */
import { FACTIONS, TIME, WINS, other } from './data.ts';
import { act, concede, newRound } from './engine.ts';
import type { Action, Faction, GameEvent, GameState, View } from './types.ts';
import { maskEvent, viewFor } from './view.ts';

export type Score = Record<Faction, number>;
export type MatchMsg =
  | { t: 'round'; round: number; score: Score; view: View; left: number | null }
  | { t: 'update'; view: View; events: GameEvent[]; score: Score; left: number | null }
  | { t: 'waiting'; ready: Faction[] }
  | { t: 'matchOver'; winner: Faction; score: Score; reason: 'score' | 'forfeit' };

export interface MatchOptions {
  seed: number;
  /** 시간 제한을 둘지. AI 대전은 두지 않는다. */
  timed: boolean;
  now?: () => number;
  /** 시험에서 시간을 줄일 때 쓴다 (초) */
  time?: typeof TIME & { next?: number };
}

export class Match {
  round = 0;
  score: Score = { blue: 0, red: 0 };
  state!: GameState;
  winner: Faction | null = null;
  private deadline: number | null = null;
  private strikes: Score = { blue: 0, red: 0 };
  private ready = new Set<Faction>();
  private first: Faction;
  private seed: number;
  private now: () => number;
  private time: typeof TIME & { next?: number };

  constructor(private emit: (to: Faction, m: MatchMsg) => void, private opts: MatchOptions) {
    this.seed = opts.seed | 0;
    this.first = this.seed & 1 ? 'red' : 'blue';
    this.now = opts.now ?? Date.now;
    this.time = opts.time ?? TIME;
  }

  start() { this.nextRound(); }

  /** 혼자 두던 대전을 저장했다가 이어 둔다 */
  dump() { return { seed: this.seed, round: this.round, score: { ...this.score }, first: this.first, state: this.state }; }
  restore(d: ReturnType<Match['dump']>) {
    Object.assign(this, { seed: d.seed, round: d.round, score: { ...d.score }, first: d.first, state: d.state });
    if (this.state.phase === 'over') this.nextRound();
    else for (const f of FACTIONS) this.resend(f);
  }

  private setClock(seconds: number) { this.deadline = this.opts.timed ? this.now() + seconds * 1000 : null; }
  private get left() { return this.deadline === null ? null : Math.max(0, this.deadline - this.now()); }

  private nextRound() {
    this.round++;
    this.ready.clear();
    this.strikes = { blue: 0, red: 0 };
    this.state = newRound((this.seed + this.round * 7919) | 0, this.first);
    this.first = other(this.first);
    this.setClock(this.time.deploy);
    for (const f of FACTIONS) this.resend(f);
  }

  /** 다시 접속한 사람에게 지금 상태를 보낸다. */
  resend(f: Faction) {
    this.emit(f, { t: 'round', round: this.round, score: { ...this.score }, view: viewFor(this.state, f), left: this.left });
  }

  act(f: Faction, a: Action): string | null {
    if (this.winner) return '매치가 끝났다.';
    const res = act(this.state, f, a);
    if ('error' in res) return res.error;
    if (a.kind === 'end') this.strikes[f] = 0;
    this.publish(res.events);
    return null;
  }

  private publish(events: GameEvent[]) {
    const over = events.find((e) => e.t === 'over');
    if (over && over.t === 'over') {
      if (over.result.winner) this.score[over.result.winner]++;
      this.setClock(this.time.next ?? 40);
    } else if (events.some((e) => e.t === 'turn')) this.setClock(this.time.turn);
    for (const f of FACTIONS) {
      const mine = events.map((e) => maskEvent(e, f)).filter((e): e is GameEvent => !!e);
      this.emit(f, { t: 'update', view: viewFor(this.state, f), events: mine, score: { ...this.score }, left: this.left });
    }
    const won = FACTIONS.find((f) => this.score[f] >= WINS);
    if (won) this.finish(won, 'score');
  }

  private finish(winner: Faction, reason: 'score' | 'forfeit') {
    this.winner = winner;
    this.deadline = null;
    for (const f of FACTIONS) this.emit(f, { t: 'matchOver', winner, score: { ...this.score }, reason });
  }

  /** 판이 끝난 뒤 다음 판으로 갈 준비가 됐다. */
  next(f: Faction) {
    if (this.winner || this.state.phase !== 'over') return;
    this.ready.add(f);
    if (this.ready.size === 2) this.nextRound();
    else for (const x of FACTIONS) this.emit(x, { t: 'waiting', ready: [...this.ready] });
  }

  forfeit(f: Faction) {
    if (!this.winner) this.finish(other(f), 'forfeit');
  }

  /** 시간이 다 됐는지 확인한다. 서버가 주기적으로 부른다. */
  tick() {
    if (this.winner || this.deadline === null || this.now() < this.deadline) return;
    const s = this.state;
    if (s.phase === 'over') return this.nextRound();
    if (s.phase === 'deploy') {
      // 놓인 그대로 시작한다
      for (const f of FACTIONS) {
        if (s.players[f].deployed) continue;
        const layout = Object.fromEntries(s.pieces.filter((p) => p.owner === f).map((p) => [p.id, { r: p.r, c: p.c }]));
        this.act(f, { kind: 'deploy', layout });
      }
      return;
    }
    const f = s.current;
    if (++this.strikes[f] >= this.time.strikes) return this.publish(concede(s, f, 'timeout'));
    const res = act(s, f, { kind: 'end' });
    if ('events' in res) this.publish(res.events);
  }
}
