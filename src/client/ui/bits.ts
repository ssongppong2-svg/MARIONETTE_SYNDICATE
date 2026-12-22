/** 여러 화면이 함께 쓰는 조각: 카드, 기물 이름, 상태 이름표 */
import { AXIS_NAME, CARDS, FACTION_NAME, HAND_MAX, MOVE_NAME, PIECES } from '../../rules/data.ts';
import { guarded, rallied, reachOf } from '../../rules/legal.ts';
import type { CardId, Note, PublicPiece, View } from '../../rules/types.ts';
import { CARD_GLYPH, icon, pieceGlyph } from '../icons.ts';

export const pieceName = (p: PublicPiece) => (p.militia ? '민병' : PIECES[p.type].name);
export const coin = (n: number | string) => `<span class="ru">${icon('coin')}${n}</span>`;

export function cardFace(id: CardId, cls = '') {
  const c = CARDS[id];
  return `<div class="card ax-${c.axis} ${cls}"><div class="card-in">
    <div class="card-top"><span class="ru">${icon('coin')}${c.cost}</span><span class="ap">${c.ap ? `${c.ap} AP` : '0 AP'}</span></div>
    <div class="card-art">${icon(CARD_GLYPH[id])}</div>
    <b class="card-name">${c.name}</b><span class="card-kind">${AXIS_NAME[c.axis]} · ${c.secret ? '비밀' : '공개'}</span>
    <p class="card-text">${c.text}</p><i class="card-say">${c.flavor}</i></div></div>`;
}
export const cardBack = (cls = '') => `<div class="card back ${cls}"><div class="card-in"><div class="wax">${icon('seal')}</div></div></div>`;

export function states(v: View, p: View['pieces'][number]): { text: string; tone: string }[] {
  const out: { text: string; tone: string }[] = [];
  const add = (text: string, tone: string) => out.push({ text, tone });
  if (p.id === v.me.vip) add(v.me.exposed ? '내 VIP · 노출됨' : '내 VIP', v.me.exposed ? 'blood' : 'gold');
  if (p.id === v.me.target && v.me.targetCond !== 'done') add('내 타겟', 'blood');
  if (p.puppet) add('매수된 기물', 'gold');
  if (p.blessed) add('축복: 처형을 한 번 막는다', 'gold');
  if (p.poisoned) add('독: 주인의 차례가 끝나면 죽는다', 'green');
  if (p.rooted) add('묶임: 다음 차례에 움직이지 못한다', 'blood');
  if (p.commanded) add('지휘: 사거리 +1', 'gold');
  if (p.oath) add('충성 서약: 매수되지 않는다', 'shadow');
  if (p.double) add('대역이 기다린다', 'shadow');
  if (rallied(v.pieces, p)) add('결집: 사거리 1', 'gold');
  if (p.type !== 'lord' && guarded(v.pieces, p)) add('호위: 매수되지 않는다', 'shadow');
  return out;
}
export const stats = (v: View, p: PublicPiece) => {
  const i = PIECES[p.type], r = reachOf(v.pieces, p);
  return `<span>이동 <b>${MOVE_NAME[i.move.pattern]} ${i.move.range}</b></span><span>처형 <b>${r || '없음'}</b></span>`;
};
export const tag = (s: { text: string; tone: string }) => `<span class="tag t-${s.tone}">${s.text}</span>`;
export const side = (f: 'blue' | 'red') => `<span class="side ${f}">${FACTION_NAME[f]}</span>`;

const who = (v: View, id: string) => [...v.pieces, ...v.fallen].find((p) => p.id === id);
export function noteText(v: View, n: Note): string {
  const nm = (id: string) => { const p = who(v, id); return p ? pieceName(p) : '이름 모를 자'; };
  const old = n.stale ? ' <s>지난 정보</s>' : '';
  switch (n.kind) {
    case 'interrogate': return `${icon('spy')}<span>심문 — ${nm(n.piece)}: <b>${n.vip ? 'VIP다' : 'VIP가 아니다'}</b>${old}</span>`;
    case 'report': return `${icon('scroll')}<span>보고 — ${n.pieces.map(nm).join(', ')} 중에 VIP가 <b>${n.any ? '있다' : '없다'}</b>${old}</span>`;
    case 'bribeVip': return `${icon('crown')}<span>매수 실패 — ${nm(n.piece)}: <b>VIP가 틀림없다</b>${old}</span>`;
    case 'loyal': return `${icon('seal')}<span>매수 실패 — ${nm(n.piece)}: 충성 서약을 했다</span>`;
  }
}
/** 상대 궁정 기물 여섯의 의심 상태를 한눈에 */
export function suspects(v: View): string {
  const foes = [...v.pieces, ...v.fallen].filter((p) => p.id.split('-')[0] !== v.you && PIECES[p.type].court);
  const live = v.me.notes.filter((n) => !n.stale);
  return `<div class="suspects">${foes.map((p) => {
    const gone = v.fallen.some((x) => x.id === p.id), mine = p.owner === v.you;
    let s = '모름', k = '';
    if (live.some((n) => (n.kind === 'bribeVip' && n.piece === p.id))) { s = 'VIP'; k = 'yes'; }
    else if (live.some((n) => n.kind === 'interrogate' && n.piece === p.id && n.vip)) { s = 'VIP라 함'; k = 'yes'; }
    else if (live.some((n) => (n.kind === 'interrogate' && n.piece === p.id && !n.vip) || (n.kind === 'report' && !n.any && n.pieces.includes(p.id)))) { s = '아니라 함'; k = 'no'; }
    else if (live.some((n) => n.kind === 'report' && n.any && n.pieces.includes(p.id))) { s = '의심'; k = 'may'; }
    if (mine) { s = '포섭'; k = 'no'; }
    if (gone) { s = '사망'; k = 'dead'; }
    return `<div class="sus ${k}">${icon(pieceGlyph(p.type))}<b>${PIECES[p.type].name}</b><span>${s}</span></div>`;
  }).join('')}</div>`;
}
export { HAND_MAX };
