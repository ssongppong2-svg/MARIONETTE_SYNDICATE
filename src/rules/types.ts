/** 규칙 전체가 함께 쓰는 자료형. 서버, 화면, AI가 모두 이 파일을 본다. */

export type Faction = 'blue' | 'red';
export type PieceType = 'lord' | 'paladin' | 'assassin' | 'spy' | 'archer' | 'priest' | 'serf';
export type Zone = 'outer' | 'field' | 'court';
export type Axis = 'intel' | 'economy' | 'loyalty' | 'assassination';
export type CardId =
  | 'switch' | 'report' | 'forgery' | 'censor' | 'decree'
  | 'tax' | 'famine' | 'conscript'
  | 'oath' | 'silver'
  | 'poison' | 'shadow' | 'double' | 'curfew';
export type CourtEventId = 'harvest' | 'amnesty' | 'caravan' | 'banquet';

export interface Cell { r: number; c: number }

/** 양쪽 모두에게 보이는 기물 정보 */
export interface PublicPiece extends Cell {
  id: string;
  type: PieceType;
  owner: Faction;
  /** 매수된 적이 있으면 실이 달린다 */
  puppet: boolean;
  militia: boolean;
  blessed: boolean;
  poisoned: boolean;
  rooted: boolean;
  /** 군주의 지휘를 받은 성기사 (이번 차례 동안 사거리 +1) */
  commanded: boolean;
}

/** 주인만 보는 표식까지 포함한 기물 */
export interface Piece extends PublicPiece {
  oath: boolean;
  double: boolean;
  poisonedBy: Faction | null;
}

/** 내가 직접 얻은 정보. 화면의 수첩과 AI의 추리가 같은 기록을 쓴다. */
export type Note =
  | { kind: 'interrogate'; turn: number; piece: string; vip: boolean; stale: boolean }
  | { kind: 'report'; turn: number; pieces: string[]; any: boolean; stale: boolean }
  | { kind: 'bribeVip'; turn: number; piece: string; stale: boolean }
  | { kind: 'loyal'; turn: number; piece: string; stale: boolean };

export interface PlayerState {
  ruren: number;
  vip: string;
  target: string | null;
  targetDone: boolean;
  /** 상대 VIP를 처형했는가 */
  vipDone: boolean;
  /** 검열 때문에 VIP 처형 여부를 모르게 된 적이 있는가 */
  vipUncertain: boolean;
  /** 내 VIP가 상대에게 알려졌는가 */
  exposed: boolean;
  hand: CardId[];
  deck: CardId[];
  market: (CardId | null)[];
  cardUsed: boolean;
  bought: boolean;
  silver: boolean;
  censor: boolean;
  /** 상대가 걸어 둔 위조 서신: 내 다음 정보가 뒤집힌다 */
  misled: boolean;
  famine: boolean;
  curfew: boolean;
  /** 마친 차례 수 */
  turns: number;
  deployed: boolean;
  notes: Note[];
}

export type Condition = 'open' | 'done' | 'unknown';
export type WinReason = 'double' | 'judgement' | 'timeout' | 'forfeit';
export interface RoundResult { winner: Faction | null; reason: WinReason }

export interface GameState {
  seed: number;
  rng: number;
  phase: 'deploy' | 'play' | 'over';
  first: Faction;
  current: Faction;
  ap: number;
  /** 지금까지 시작된 차례 수 (양쪽 합계) */
  turn: number;
  pieces: Piece[];
  fallen: PublicPiece[];
  players: Record<Faction, PlayerState>;
  result: RoundResult | null;
}

export type Action =
  | { kind: 'deploy'; layout: Record<string, Cell> }
  | { kind: 'move'; piece: string; to: Cell }
  | { kind: 'execute'; piece: string; target: string }
  | { kind: 'snipe'; piece: string; target: string }
  | { kind: 'bribe'; piece: string; target: string }
  | { kind: 'royal'; piece: string }
  | { kind: 'interrogate'; piece: string; target: string }
  | { kind: 'bless'; piece: string; target: string }
  | { kind: 'card'; card: CardId; pieces?: string[]; to?: Cell }
  | { kind: 'buy'; slot: number }
  | { kind: 'end' };

/** 처형이 어떻게 끝났는가 */
export type StrikeOutcome = 'killed' | 'blessed' | 'double';
export type DeathCause = 'execute' | 'snipe' | 'poison' | 'switch' | 'double';

/**
 * 판에서 일어난 일. 엔진은 빠짐없이 기록하고, view.ts의 maskEvent가
 * 플레이어마다 볼 수 있는 만큼만 남긴다.
 */
export type GameEvent =
  | { t: 'deployed'; faction: Faction }
  | { t: 'begin'; first: Faction }
  | { t: 'turn'; faction: Faction; serfs: number; influence: number; income: number; famine: boolean; ap: number; curfew: boolean }
  | { t: 'turnEnd'; faction: Faction }
  | { t: 'move'; piece: string; from: Cell; to: Cell; shadow: boolean }
  /** by가 null이면 누가 쳤는지 모른다 (당한 쪽 화면) */
  | { t: 'strike'; by: string | null; faction: Faction; target: string; ranged: boolean; outcome: StrikeOutcome }
  | { t: 'death'; piece: PublicPiece; cause: DeathCause; vip: boolean | null; censored: boolean }
  | { t: 'bribe'; by: string; target: string; faction: Faction; cost: number; outcome: 'ok' | 'vip' | 'oath' }
  | { t: 'royal'; piece: string; rooted: string[]; commanded: string[] }
  | { t: 'interrogate'; by: string; target: string; faction: Faction; vip: boolean | null }
  | { t: 'bless'; by: string; target: string; cured: boolean }
  /** card가 null이면 비밀 카드라는 것만 안다 */
  | { t: 'card'; faction: Faction; card: CardId | null; pieces: string[] }
  | { t: 'report'; faction: Faction; pieces: string[]; any: boolean }
  | { t: 'tax'; faction: Faction; amount: number }
  | { t: 'militia'; piece: string }
  | { t: 'poisoned'; piece: string }
  | { t: 'bought'; faction: Faction; card: CardId | null }
  | { t: 'restock'; faction: Faction }
  | { t: 'exposed'; faction: Faction }
  | { t: 'newVip'; faction: Faction; piece: string }
  | { t: 'newTarget'; faction: Faction; piece: string | null }
  | { t: 'condition'; faction: Faction; which: 'target' | 'vip' }
  | { t: 'court'; event: CourtEventId; blue: number; red: number }
  | { t: 'over'; result: RoundResult; orders: Record<Faction, { vip: string; target: string | null }> };

/** 한 플레이어가 봐도 되는 것만 담은 판 */
export interface View {
  you: Faction;
  phase: GameState['phase'];
  first: Faction;
  current: Faction;
  turn: number;
  /** 내 차례일 때만 의미가 있다 */
  ap: number;
  pieces: (PublicPiece & { oath?: boolean; double?: boolean })[];
  fallen: PublicPiece[];
  me: {
    ruren: number; vip: string; target: string | null;
    targetCond: Condition; vipCond: Condition;
    exposed: boolean; hand: CardId[]; market: (CardId | null)[]; deckLeft: number;
    cardUsed: boolean; bought: boolean; silver: boolean; censor: boolean; forgery: boolean;
    famine: boolean; curfew: boolean; turns: number; deployed: boolean; notes: Note[];
  };
  foe: { ruren: number; hand: number; famine: boolean; curfew: boolean; turns: number; deployed: boolean };
  result: RoundResult | null;
  /** 판이 끝난 뒤에만 채워진다 */
  reveal: Record<Faction, { vip: string; target: string | null }> | null;
}
