import type { Axis, CardId, CourtEventId, Faction, PieceType, Zone } from './types.ts';

/* ── 수치: 기획서의 숫자는 모두 여기에 모은다 ─────────────── */
export const N = 10;
export const AP = 3;
export const WINS = 2;
export const MAX_TURNS = 20;
export const SERF_INCOME = 2;
export const INFLUENCE = 1;
export const TAX = 3;
export const HARVEST = 3;
export const BANQUET = 5;
export const EVENT_EVERY = 8;
/** 이만큼 차례를 마친 뒤부터 매수할 수 있다 (= 자기 4번째 차례) */
export const BRIBE_AFTER = 3;
export const BRIBE_COST = { serf: 3, court: 6 };
export const SPY_DISCOUNT = 3;
export const BRIBE_MIN = 2;
export const HAND_START = 5;
export const HAND_MAX = 6;
export const MARKET_SIZE = 3;
export const MARKET_COST = 3;
export const RESTOCK_EVERY = 3;
export const SNIPE_RANGE = 4;
export const SHADOW_RANGE = 4;
export const TIME = { deploy: 45, turn: 60, away: 60, strikes: 3 };

export const FACTIONS: Faction[] = ['blue', 'red'];
export const other = (f: Faction): Faction => (f === 'blue' ? 'red' : 'blue');
export const FACTION_NAME: Record<Faction, string> = { blue: '청실', red: '홍실' };
export const HOME: Record<Faction, [number, number]> = { blue: [0, 1], red: [9, 8] };

export const zoneOf = (r: number): Zone => (r <= 1 || r >= 8 ? 'outer' : r <= 3 || r >= 6 ? 'field' : 'court');
export const ZONE_NAME: Record<Zone, string> = { outer: '외곽', field: '전장', court: '궁정' };
/** 신문에 실리는 장소. 정확한 칸은 알려 주지 않는다. */
export const PLACES: Record<Zone, string[]> = {
  outer: ['성문 밖 들녘', '물방앗간 길', '진흙 장터', '버려진 곡물 창고'],
  field: ['성벽 회랑', '중앙 연병장', '무기고 뒤뜰', '회색 계단'],
  court: ['왕좌의 그림자', '대회랑', '거울의 방', '향 피우는 예배당'],
};

/* ── 기물 ─────────────────────────────────────────── */
export type MovePattern = 'any' | 'line' | 'diag';
export interface PieceInfo {
  name: string;
  move: { pattern: MovePattern; range: number };
  /** 처형 사거리. 0이면 처형하지 않는다. */
  reach: number;
  court: boolean;
  role: string;
  active?: { id: 'royal' | 'interrogate' | 'snipe' | 'bless'; name: string; ap: number; text: string };
  passive?: { name: string; text: string };
}

export const PIECES: Record<PieceType, PieceInfo> = {
  lord: {
    name: '군주', move: { pattern: 'any', range: 1 }, reach: 1, court: true,
    role: '전장의 규칙을 바꾸는 자',
    active: { id: 'royal', name: '왕가의 지휘', ap: 2, text: '주변 8칸의 적은 다음 차례에 움직이지 못하고, 붙어 있는 성기사는 이번 차례 사거리가 1 늘어난다.' },
    passive: { name: '왕관', text: '매수되지 않는다.' },
  },
  paladin: {
    name: '성기사', move: { pattern: 'line', range: 2 }, reach: 1, court: true,
    role: '충성의 방패',
    passive: { name: '호위', text: '성기사와, 성기사에 붙어 있는 아군은 매수되지 않는다.' },
  },
  assassin: {
    name: '자객', move: { pattern: 'diag', range: 3 }, reach: 2, court: true,
    role: '대각선의 그림자',
    passive: { name: '암습', text: '처형이 축복과 대역을 무시한다.' },
  },
  spy: {
    name: '첩자', move: { pattern: 'any', range: 2 }, reach: 1, court: true,
    role: '궁정의 귀',
    active: { id: 'interrogate', name: '심문', ap: 2, text: '붙어 있는 적 궁정 기물 하나가 VIP인지 캐낸다.' },
    passive: { name: '뒷돈', text: '첩자가 매수하면 비용이 3 깎인다.' },
  },
  archer: {
    name: '궁수', move: { pattern: 'line', range: 1 }, reach: 3, court: true,
    role: '세 칸 밖의 화살',
    active: { id: 'snipe', name: '저격', ap: 2, text: '네 칸 안의 적 하나를 처형한다.' },
  },
  priest: {
    name: '사제', move: { pattern: 'any', range: 1 }, reach: 0, court: true,
    role: '칼을 들지 않는 자',
    active: { id: 'bless', name: '축복', ap: 1, text: '붙어 있는 아군 하나에 대한 처형을 상대의 다음 차례 동안 한 번 막는다. 독도 푼다.' },
  },
  serf: {
    name: '농노', move: { pattern: 'any', range: 1 }, reach: 0, court: false,
    role: '사람이 곧 돈이다',
    passive: { name: '결집', text: '다른 농노 둘 이상과 붙어 있으면 처형 사거리 1이 생긴다. 외곽에 있으면 차례마다 2 루렌을 낸다.' },
  },
};
export const MOVE_NAME: Record<MovePattern, string> = { any: '모든 방향', line: '직선', diag: '대각선' };

/** 진영마다 기물 10개와 기본 자리 [줄(0=맨 뒤), 칸] */
export const ROSTER: { type: PieceType; at: [number, number] }[] = [
  { type: 'lord', at: [0, 4] }, { type: 'priest', at: [0, 5] }, { type: 'archer', at: [0, 2] },
  { type: 'spy', at: [0, 7] }, { type: 'paladin', at: [1, 4] }, { type: 'assassin', at: [1, 6] },
  { type: 'serf', at: [1, 1] }, { type: 'serf', at: [1, 2] }, { type: 'serf', at: [1, 3] }, { type: 'serf', at: [1, 8] },
];

/* ── 카드 ─────────────────────────────────────────── */
export type Targeting = 'none' | 'own' | 'ownSerf' | 'enemy3' | 'enemyAdjacent' | 'assassinCell';
export interface CardInfo {
  name: string; axis: Axis; cost: number; ap: number; secret: boolean; targeting: Targeting; text: string; flavor: string;
}
export const AXIS_NAME: Record<Axis, string> = { intel: '정보', economy: '경제', loyalty: '충성', assassination: '암살' };

export const CARDS: Record<CardId, CardInfo> = {
  switch: { name: '암살 후 변경', axis: 'intel', cost: 8, ap: 1, secret: false, targeting: 'none', text: '내 VIP가 노출됐을 때만 쓸 수 있다. 노출된 VIP를 처단하고 새 VIP를 비공개로 받는다.', flavor: '너무 많이 알려진 얼굴은 지워야 한다.' },
  report: { name: '밀정의 보고', axis: 'intel', cost: 4, ap: 1, secret: true, targeting: 'enemy3', text: '적 기물 셋을 고른다. 그중에 VIP가 있는지만 알려 준다.', flavor: '셋 중 하나는 거짓말을 하고 있다.' },
  forgery: { name: '위조 서신', axis: 'intel', cost: 5, ap: 0, secret: true, targeting: 'none', text: '상대가 다음에 얻는 정보(보고, 심문)의 결과가 뒤집힌다. 상대는 모른다.', flavor: '봉랍은 진짜다. 내용은 아니다.' },
  censor: { name: '검열', axis: 'intel', cost: 4, ap: 0, secret: true, targeting: 'none', text: '다음에 내 기물이 처형되면, 그 기물이 VIP였는지 상대가 알 수 없다.', flavor: '잉크는 피보다 빨리 마른다.' },
  decree: { name: '봉인된 칙령', axis: 'intel', cost: 4, ap: 0, secret: true, targeting: 'none', text: '내 타겟을 다른 적 궁정 기물로 바꾼다.', flavor: '명단의 이름이 바뀌었다. 칼은 그대로다.' },
  tax: { name: '세금 징수', axis: 'economy', cost: 0, ap: 1, secret: false, targeting: 'none', text: '외곽에 있는 내 농노 하나마다 3 루렌을 걷는다.', flavor: '들녘은 마르고, 금고는 찬다.' },
  famine: { name: '흉년', axis: 'economy', cost: 5, ap: 0, secret: false, targeting: 'none', text: '상대의 다음 차례 수입이 0이 된다.', flavor: '곳간의 쥐도 굶는 해.' },
  conscript: { name: '징집령', axis: 'economy', cost: 2, ap: 1, secret: false, targeting: 'ownSerf', text: '내 농노 하나가 민병이 된다. 처형 사거리 1이 생기지만 수입은 내지 않는다.', flavor: '쟁기를 놓고 창을 들어라.' },
  oath: { name: '충성 서약', axis: 'loyalty', cost: 4, ap: 0, secret: true, targeting: 'own', text: '내 기물 하나는 이 판 동안 매수되지 않는다.', flavor: '피로 쓴 이름은 금으로 지울 수 없다.' },
  silver: { name: '은화 서른 닢', axis: 'loyalty', cost: 2, ap: 0, secret: false, targeting: 'none', text: '이번 차례의 매수 한 번은 비용이 절반이고, 두 칸 거리까지 닿는다.', flavor: '값은 늘 서른 닢이었다.' },
  poison: { name: '독배', axis: 'assassination', cost: 7, ap: 1, secret: false, targeting: 'enemyAdjacent', text: '내 기물에 붙어 있는 적 하나에 독을 탄다. 상대의 다음 차례가 끝날 때 죽는다. 축복을 받으면 풀린다.', flavor: '건배는 두 번 하지 않는다.' },
  shadow: { name: '그림자 걸음', axis: 'assassination', cost: 3, ap: 0, secret: false, targeting: 'assassinCell', text: '내 자객을 네 칸 안의 빈칸으로 옮긴다. 막힌 길도 넘는다.', flavor: '등불이 꺼진 사이에.' },
  double: { name: '대역', axis: 'assassination', cost: 5, ap: 0, secret: true, targeting: 'own', text: '내 기물 하나가 처음 처형될 때, 붙어 있는 내 농노가 대신 죽는다.', flavor: '같은 옷, 다른 목숨.' },
  curfew: { name: '통금령', axis: 'assassination', cost: 6, ap: 0, secret: false, targeting: 'none', text: '상대의 다음 차례 AP가 1 줄어든다.', flavor: '해가 지면 아무도 문을 열지 않는다.' },
};
export const DECK_CARDS = (Object.keys(CARDS) as CardId[]).filter((c) => c !== 'switch');

export const COURT_EVENTS: Record<CourtEventId, { name: string; text: string }> = {
  harvest: { name: '수확제', text: '외곽에 있는 농노 하나마다 양쪽 모두 3 루렌을 받는다.' },
  amnesty: { name: '대사면', text: '모든 구속, 독, 축복이 풀린다.' },
  caravan: { name: '상단 도착', text: '양쪽 궁정 상점이 새 카드로 채워진다.' },
  banquet: { name: '왕의 연회', text: '궁정 구역에 궁정 기물을 더 많이 세운 쪽이 5 루렌을 받는다.' },
};
