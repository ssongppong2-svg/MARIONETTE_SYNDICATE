/** 대전 바깥의 화면: 타이틀, 로비, 지령서, 막간, 법전, 설정 */
import { LEVELS, type Level } from '../../rules/ai.ts';
import { AP, CARDS, COURT_EVENTS, FACTION_NAME, MOVE_NAME, PIECES, WINS } from '../../rules/data.ts';
import type { CardId, Faction, PieceType, View } from '../../rules/types.ts';
import type { Sound } from '../audio.ts';
import { icon, pieceGlyph } from '../icons.ts';
import { change, settings, type Settings } from '../settings.ts';
import { cardFace, pieceName, side } from './bits.ts';
import { $, el, esc } from './dom.ts';

export interface Modal { root: HTMLElement; close(): void; note?(t: string): void }
export const layer = () => $('#screen');

export function modal(html: string, o: { act?: (a: string, m: Modal) => void; dismiss?: boolean; cls?: string; onClose?: () => void } = {}): Modal {
  const root = el(`<div class="modal ${o.cls ?? ''}" role="dialog" aria-modal="true" tabindex="-1">${html}</div>`);
  const past = document.activeElement as HTMLElement | null;
  const m: Modal = { root, close() { if (!root.isConnected) return; removeEventListener('keydown', key, true); root.remove(); o.onClose?.(); past?.focus?.({ preventScroll: true }); }, note(t) { const n = root.querySelector('.modal-note'); if (n) n.textContent = t; } };
  const key = (e: KeyboardEvent) => {
    if (root !== layer().lastElementChild) return;
    if (e.key === 'Escape' && o.dismiss) { e.stopPropagation(); m.close(); }
    if (e.key === 'Tab') {
      const f = [...root.querySelectorAll<HTMLElement>('button:not([disabled]),input')].filter((x) => x.offsetParent);
      if (!f.length) return;
      const i = f.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey ? i <= 0 : i === f.length - 1) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); }
    }
  };
  addEventListener('keydown', key, true);
  root.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-do]');
    if (b && !b.hasAttribute('disabled')) { if (b.dataset.do === 'close') m.close(); else o.act?.(b.dataset.do!, m); } else if (o.dismiss && e.target === root) m.close();
  });
  layer().append(root); (root.querySelector<HTMLElement>('[autofocus]') ?? root).focus({ preventScroll: true });
  return m;
}

/* ── 타이틀과 로비 ─────────────────────────────────── */
export function showTitle(go: () => void) {
  return modal(`<div class="title-in"><p class="eyebrow">Court · Gold · Blood</p><h1><span>Marionette</span><span>Syndicate</span></h1><h2>마리오네트 신디케이트</h2>
    <button class="btn main huge" data-do="go" autofocus>막을 올린다</button><p class="tiny">누르면 소리가 켜집니다</p></div>`, { cls: 'title', act: () => go() });
}
export interface LobbyActs { ai: (l: Level) => void; resume: (() => void) | null; quick: () => void; create: () => void; join: (code: string) => void; codex: () => void; settings: () => void }
export function showLobby(a: LobbyActs, solo: boolean) {
  const m = modal(`<div class="lobby panel">
    <header><h2>인형사의 방</h2><nav><button class="ib" data-do="codex" aria-label="궁정 법전" title="궁정 법전">${icon('book')}</button><button class="ib" data-do="settings" aria-label="설정" title="설정">${icon('gear')}</button></nav></header>
    ${a.resume ? `<button class="btn main wide" data-do="resume">두던 대전 이어 하기</button>` : ''}
    <section><h3>AI 대전</h3><div class="levels">${(Object.keys(LEVELS) as Level[]).map((l, i) => `<button class="level l${i}" data-do="ai:${l}">${icon((['serf', 'lord', 'mask'] as const)[i])}<b>${LEVELS[l].name}</b><small>${LEVELS[l].label}</small><p>${LEVELS[l].text}</p></button>`).join('')}</div></section>
    ${solo ? '' : `<section><h3>온라인 대전</h3><label class="field">이름<input id="nick" maxlength="12" value="${esc(settings.name)}" placeholder="이름 없는 인형사" autocomplete="off"></label>
      <div class="online"><button class="btn main" data-do="quick">빠른 대전</button><button class="btn" data-do="create">방 만들기</button>
      <form class="join"><input id="code" maxlength="6" placeholder="방 코드" aria-label="방 코드" autocapitalize="characters" autocomplete="off" spellcheck="false"><button class="btn" data-do="join">들어가기</button></form></div></section>`}
    <p class="modal-note"></p></div>`, {
    cls: 'over-stage',
    act: (x) => {
      const nick = m.root.querySelector<HTMLInputElement>('#nick'); if (nick) change({ name: nick.value.trim().slice(0, 12) });
      if (x.startsWith('ai:')) a.ai(x.slice(3) as Level);
      else if (x === 'join') { const c = $<HTMLInputElement>('#code', m.root).value.trim().toUpperCase(); if (/^[A-Z0-9]{6}$/.test(c)) a.join(c); else m.note!('방 코드는 여섯 글자다.'); }
      else if (x === 'resume') a.resume?.(); else (a as unknown as Record<string, () => void>)[x]?.();
    },
  });
  m.root.querySelector('form')?.addEventListener('submit', (e) => e.preventDefault());
  return m;
}
export function showWaiting(text: string, code: string | null, cancel: () => void) {
  const m = modal(`<div class="waiting panel">${icon('strings', 'huge-ico')}<h2>${text}</h2>${code ? `<p>이 코드를 상대에게 알려 준다</p><button class="code" data-do="copy" title="복사">${code}</button>` : ''}<p class="modal-note"></p><button class="btn" data-do="cancel">취소</button></div>`, {
    cls: 'over-stage', act: (x) => { if (x === 'cancel') cancel(); else void navigator.clipboard?.writeText(code ?? '').then(() => m.note!('복사했다.'), () => m.note!('길게 눌러 복사한다.')); },
  });
  return m;
}

/* ── 지령서 ───────────────────────────────────────── */
const NAMES: Record<PieceType, string> = { lord: '왕관을 쓴 자', paladin: '방패를 든 자', assassin: '두 자루의 칼', spy: '궁정의 귀', archer: '세 칸 밖의 화살', priest: '칼을 들지 않는 자', serf: '' };
export function showLetter(v: View, round: number, sound: Sound, done: () => void): Modal {
  const vip = v.pieces.find((p) => p.id === v.me.vip)!, target = (v.me.target ?? '').split('-')[1] as PieceType, foe: Faction = v.you === 'blue' ? 'red' : 'blue';
  const m = modal(`<div class="letter-scene"><p class="round">제${round}막 · 당신은 ${side(v.you)}</p>
    <div class="envelope" data-do="open" role="button" tabindex="0" autofocus aria-label="지령서 뜯기">
      <div class="env-back"></div>
      <div class="paper"><small>봉인된 지령</small>
        <div class="names"><div class="nm gold">${icon(pieceGlyph(vip.type))}<small>지켜라</small><b>${PIECES[vip.type].name}</b><i>${NAMES[vip.type]}</i></div>
        <div class="nm blood">${icon(pieceGlyph(target))}<small>지워라</small><b>${PIECES[target].name}</b><i>${FACTION_NAME[foe]}, ${NAMES[target]}</i></div></div>
        <p>타겟을 지우고, 상대가 숨긴 VIP까지 찾아 처형하면 이긴다.<br>상대도 당신의 이름 하나를 노리고 있다.</p></div>
      <div class="env-front"></div><div class="env-flap"></div><div class="env-wax ${v.you}">${icon('seal')}</div></div>
    <button class="btn main big go" data-do="done">명을 받든다</button><p class="tiny open-hint">봉랍을 눌러 뜯는다</p></div>`, {
    cls: 'letter',
    act: (x) => {
      if (x === 'open') open(); else if (opened) { m.close(); done(); }
    },
  });
  let opened = false;
  const open = () => { if (opened) return; opened = true; sound.play('seal'); setTimeout(() => sound.play('card'), 350); m.root.classList.add('opened'); $('.open-hint', m.root).textContent = '이 내용은 화면 왼쪽 위에서 다시 볼 수 있다'; setTimeout(() => $('.go', m.root)?.focus(), settings.reduce ? 0 : 1100); };
  $('.envelope', m.root).addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  return m;
}

/* ── 막간 ─────────────────────────────────────────── */
export function showResult(s: { view: View; score: Record<Faction, number>; round: number; foe: string; match?: { won: boolean; forfeit: boolean } }, on: { next?: () => void; again?: () => void; leave: () => void }): Modal {
  const v = s.view, r = v.result, you = v.you, foe: Faction = you === 'blue' ? 'red' : 'blue', won = s.match ? s.match.won : r?.winner === you;
  const reason = s.match?.forfeit ? (won ? '상대가 자리를 떠났다' : '스스로 실을 놓았다') : !r ? '' : r.winner === null ? '모든 것이 같았다' : { double: '이중 승리 — 타겟과 VIP를 모두 처형했다', judgement: '궁정 심판 — 스무 차례가 지나 저울에 달았다', timeout: '시간 초과가 세 번 이어졌다', forfeit: '기권' }[r.reason];
  const all = [...v.pieces, ...v.fallen], name = (id: string | null) => { const p = all.find((x) => x.id === id); return p ? `${icon(pieceGlyph(p.type))}<b>${pieceName(p)}</b>${v.fallen.some((x) => x.id === id) ? '<em>쓰러짐</em>' : ''}` : '<b>—</b>'; };
  const orders = (f: Faction) => (v.reveal ? `<div class="rv ${f}"><h4>${f === you ? '나' : esc(s.foe)} ${side(f)}</h4><p><small>지키던 VIP</small>${name(v.reveal[f].vip)}</p><p><small>노리던 타겟</small>${name(v.reveal[f].target)}</p></div>` : '');
  const pips = (f: Faction) => Array.from({ length: WINS }, (_, i) => `<i class="pip ${f} ${i < s.score[f] ? 'on' : ''}"></i>`).join('');
  return modal(`<div class="result panel ${won ? 'won' : r?.winner === null && !s.match ? 'draw' : 'lost'}">
    <small>${s.match ? '매치 종료' : `제${s.round}막이 내렸다`}</small><h2>${s.match ? (won ? '궁정은 당신의 것' : '실이 모두 끊어졌다') : r?.winner === null ? '무승부' : won ? '승리' : '패배'}</h2><p class="why">${reason}</p>
    <div class="score"><span class="pips">${pips(you)}</span><b>${s.score[you]} : ${s.score[foe]}</b><span class="pips">${pips(foe)}</span></div>
    ${v.reveal ? `<div class="reveal">${orders(you)}${orders(foe)}</div>` : ''}
    <div class="row-btn">${on.next ? `<button class="btn main big" data-do="next" autofocus>다음 막으로</button>` : ''}${on.again ? `<button class="btn main big" data-do="again" autofocus>진영을 바꿔 다시</button>` : ''}<button class="btn" data-do="leave">로비로</button></div><p class="modal-note"></p></div>`, {
    cls: 'over-stage end', act: (x, m) => { if (x !== 'leave') m.root.querySelectorAll('.row-btn .main').forEach((b) => b.setAttribute('disabled', '')); (on as Record<string, () => void>)[x]?.(); },
  });
}
export const confirmBox = (title: string, text: string, yes: string, ok: () => void) =>
  modal(`<div class="confirm panel"><h2>${title}</h2><p>${text}</p><div class="row-btn"><button class="btn main" data-do="yes">${yes}</button><button class="btn" data-do="close" autofocus>그만두기</button></div></div>`, { dismiss: true, act: (_x, m) => { m.close(); ok(); } });

/* ── 설정 ─────────────────────────────────────────── */
export function showSettings() {
  const pick = <K extends keyof Settings>(k: K, opts: [Settings[K], string][]) => `<div class="seg" role="group">${opts.map(([v, t]) => `<button data-do="set:${k}:${v}" class="${settings[k] === v ? 'on' : ''}" aria-pressed="${settings[k] === v}">${t}</button>`).join('')}</div>`;
  const range = (k: 'sfx' | 'music') => `<input type="range" min="0" max="100" value="${Math.round(settings[k] * 100)}" data-range="${k}" aria-label="${k === 'sfx' ? '효과음' : '배경음'}">`;
  const body = () => `<header><h2>설정</h2><button class="ib" data-do="close" aria-label="닫기">${icon('close')}</button></header>
    <div class="opt"><span>효과음</span>${range('sfx')}</div><div class="opt"><span>배경음</span>${range('music')}</div>
    <div class="opt"><span>3D 연출<small>처형과 매수 장면</small></span>${pick('cine', [['full', '전부'], ['short', '짧게'], ['off', '끄기']])}</div>
    <div class="opt"><span>화면 흔들림</span>${pick('shake', [[true, '켜기'], [false, '끄기']])}</div>
    <div class="opt"><span>애니메이션 줄이기<small>카메라가 움직이지 않는다</small></span>${pick('reduce', [[true, '켜기'], [false, '끄기']])}</div>
    <div class="opt"><span>그래픽</span>${pick('quality', [['high', '높음'], ['medium', '보통'], ['low', '낮음']])}</div>`;
  const m = modal(`<div class="settings panel">${body()}</div>`, {
    dismiss: true, act: (x) => { const [, k, v] = x.split(':'); change({ [k]: v === 'true' ? true : v === 'false' ? false : v }); $('.settings', m.root).innerHTML = body(); wire(); m.root.querySelector<HTMLElement>(`[data-do="${x}"]`)?.focus(); },
  });
  const wire = () => m.root.querySelectorAll<HTMLInputElement>('[data-range]').forEach((r) => r.addEventListener('input', () => change({ [r.dataset.range!]: Number(r.value) / 100 })));
  wire(); return m;
}

/* ── 궁정 법전 ─────────────────────────────────────── */
export function showCodex() {
  const pages: Record<string, [string, () => string]> = {
    win: ['승리', () => `<p class="lead"><b>내 타겟</b>을 처형하고, 상대가 숨긴 <b>VIP</b>까지 처형하는 순간 이긴다. 세 판 중 두 판을 먼저 이기면 매치를 가져간다.</p>
      <ul><li>타겟은 매수로 포섭해도 처형한 것으로 친다.</li><li>한 번 이룬 조건은 판이 끝날 때까지 남는다. 단, 상대가 <b>암살 후 변경</b>으로 VIP를 갈아 치우면 VIP는 다시 찾아야 한다.</li><li>내 타겟이 내 손이 아닌 이유로 죽으면 새 타겟을 받는다.</li><li>각자 스무 차례가 지나면 이룬 조건, 살아 있는 궁정 기물, 루렌 순으로 가린다.</li></ul>
      <h3>한 차례</h3><p>차례마다 AP ${AP}를 받는다. 이동, 처형, 매수, 상점은 1, 저격과 심문과 왕가의 지휘는 2가 든다. 남은 AP는 사라진다. 카드는 차례마다 한 장만 쓴다.</p>
      <h3>노출</h3><p>심문당하거나, VIP에게 매수를 시도했거나, VIP가 처형되면 정체가 드러난다. 노출된 쪽에만 알림이 온다. 당한 쪽 화면에는 <b>누가 쳤는지 나오지 않는다.</b></p>`],
    pieces: ['기물', () => `<div class="pc-list">${(Object.keys(PIECES) as PieceType[]).map((t) => { const i = PIECES[t]; return `<div class="pc">${icon(t)}<div><b>${i.name}</b><small>이동 ${MOVE_NAME[i.move.pattern]} ${i.move.range} · 처형 ${i.reach || '없음'}</small>${i.active ? `<p><b>${i.active.name}</b> (${i.active.ap} AP) ${i.active.text}</p>` : ''}${i.passive ? `<p><b>${i.passive.name}</b> ${i.passive.text}</p>` : ''}</div></div>`; }).join('')}</div>`],
    money: ['돈과 매수', () => `<ul><li><b>외곽</b>에 있는 농노는 차례마다 2 루렌을 낸다.</li><li><b>궁정</b>(가운데 두 줄)에 선 내 궁정 기물은 하나마다 1 루렌을 낸다.</li></ul>
      <h3>매수</h3><p>네 번째 차례부터, 붙어 있는 적을 1 AP와 루렌으로 내 편으로 돌린다. 농노 3, 궁정 기물 6. 첩자가 하면 3 깎이고 최소 2다. 매수할 수 있는 적은 녹색으로 깜빡인다.</p>
      <ul><li>군주, 성기사, 성기사에 붙어 있는 아군은 매수되지 않는다.</li><li>상대 VIP에게 시도하면 실패하지만, 그가 VIP라는 것이 드러난다. 돈은 돌아온다.</li><li>충성 서약을 한 기물도 실패한다. VIP인지는 알 수 없다.</li></ul>
      <h3>궁정 상점</h3><p>내 덱에서 펼친 석 장이다. 1 AP와 3 루렌으로 차례마다 한 장 산다. 세 차례마다 새로 깔린다. 손패는 여섯 장까지다.</p>`],
    cards: ['카드', () => `<div class="cd-list">${(Object.keys(CARDS) as CardId[]).map((c) => cardFace(c)).join('')}</div>`],
    events: ['궁정 사건', () => `<p class="lead">여덟 차례마다 넷 중 하나가 일어난다. 무엇일지는 아무도 모른다.</p>${Object.values(COURT_EVENTS).map((e) => `<h3>${e.name}</h3><p>${e.text}</p>`).join('')}`],
    keys: ['조작', () => `<dl class="keys"><dt>기물 누르기</dt><dd>갈 수 있는 칸(금빛)과 칠 수 있는 적(붉은빛)이 보인다</dd><dt>적 누르기</dt><dd>할 수 있는 일과 못 하는 이유가 나온다</dd><dt>1 – 6</dt><dd>손패의 카드</dd><dt>E</dt><dd>배치 완료, 차례 종료</dd><dt>Esc · 오른쪽 클릭</dt><dd>취소, 연출 건너뛰기</dd><dt>끌기</dt><dd>보드 돌려 보기</dd><dt>휠 · 두 손가락</dt><dd>확대와 축소</dd></dl>`],
  };
  const page = (k: string) => `<header><h2>궁정 법전</h2><button class="ib" data-do="close" aria-label="닫기">${icon('close')}</button></header><div class="tabs">${Object.entries(pages).map(([id, [t]]) => `<button data-do="${id}" class="${id === k ? 'on' : ''}">${t}</button>`).join('')}</div><div class="scroll">${pages[k][1]()}</div>`;
  const m = modal(`<div class="codex panel">${page('win')}</div>`, { dismiss: true, act: (x) => { $('.codex', m.root).innerHTML = page(x); m.root.querySelector<HTMLElement>(`[data-do="${x}"]`)?.focus(); } });
  return m;
}
