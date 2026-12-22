/** 대전 화면의 글자와 패널. 상태를 받아 그리기만 하고, 판단은 game.ts가 한다. */
import { AP, FACTION_NAME, MARKET_COST, MAX_TURNS, PIECES, SERF_INCOME, WINS } from '../../rules/data.ts';
import { influence, payingSerfs, whyBuy, whyCard } from '../../rules/legal.ts';
import type { Article } from '../../rules/news.ts';
import type { Faction, GameEvent, PieceType, View } from '../../rules/types.ts';
import { CARD_GLYPH, icon, pieceGlyph } from '../icons.ts';
import type { Overlay, Tone } from '../stage/director.ts';
import { cardBack, cardFace, coin, noteText, pieceName, side, states, stats, suspects, tag } from './bits.ts';
import { $, el, esc, paint } from './dom.ts';
import { CARDS } from '../../rules/data.ts';

export interface HudState {
  view: View; foe: string; round: number; score: Record<Faction, number>;
  selected: string | null; prompt: string; busy: boolean; tab: 'news' | 'notes'; news: { turn: number; a: Article }[]; unread: number;
  abilities: { act: string; name: string; cost: string; why: string | null; on: boolean; text: string }[];
  open: string | null; left: number | null; drawer: 'news' | 'market' | null; deployReady: boolean; turned: boolean; card: string | null; local: boolean;
}

export class Hud implements Overlay {
  readonly root: HTMLElement;
  private toastTimer = 0;
  constructor(parent: HTMLElement, private reduced: () => boolean) {
    this.root = el(`<div id="game">
      <div id="hud">
        <header id="bar"></header>
        <aside id="orders" class="panel"></aside>
        <aside id="paper" class="panel"></aside>
        <section id="chosen" class="panel"></section>
        <section id="hand"></section>
        <section id="side"></section>
      </div>
      <div id="cine" aria-live="polite">
        <div class="lb top"></div><div class="lb bot"></div>
        <div id="caption"></div><div id="banner"></div><div id="played"></div><div id="floats"></div><div id="skip">눌러서 건너뛰기</div>
      </div>
      <div id="tip" class="panel"></div><div id="pop" class="panel" role="menu"></div><div id="sheet"></div><div id="toast" role="status"></div>
    </div>`);
    parent.append(this.root);
  }

  render(s: HudState) {
    const v = s.view, mine = v.current === v.you && v.phase === 'play', foe: Faction = v.you === 'blue' ? 'red' : 'blue';
    this.root.classList.toggle('busy', s.busy);
    this.root.dataset.phase = v.phase; this.root.dataset.drawer = s.drawer ?? '';
    const pips = (f: Faction) => Array.from({ length: WINS }, (_, i) => `<i class="pip ${f} ${i < s.score[f] ? 'on' : ''}"></i>`).join('');
    paint($('#bar', this.root), `
      <div class="who ${v.you}"><span class="seal-dot"></span><b>나</b>${side(v.you)}<span class="pips">${pips(v.you)}</span></div>
      <div class="middle"><span class="act">제${s.round}막</span><b class="${mine ? 'mine' : ''}">${v.phase === 'deploy' ? '배치' : mine ? '당신의 차례' : `${FACTION_NAME[v.current]}의 차례`}</b>
        <span class="act">${v.phase === 'play' ? `${Math.ceil(v.turn / 2)} / ${MAX_TURNS}` : ''}</span><span id="clock"></span></div>
      <div class="who ${foe}"><span class="pips">${pips(foe)}</span>${side(foe)}<b>${esc(s.foe)}</b><span class="seal-dot"></span></div>
      <nav>${s.turned ? `<button class="ib" data-act="view" title="시점 되돌리기" aria-label="시점 되돌리기">${icon('view')}</button>` : ''}
        <button class="ib" data-act="codex" title="궁정 법전" aria-label="궁정 법전">${icon('book')}</button>
        <button class="ib" data-act="settings" title="설정" aria-label="설정">${icon('gear')}</button>
        <button class="ib" data-act="quit" title="기권" aria-label="기권">${icon('flag')}</button></nav>`);

    const vip = [...v.pieces, ...v.fallen].find((p) => p.id === v.me.vip), aim = [...v.pieces, ...v.fallen].find((p) => p.id === v.me.target);
    // 배치 중에는 상대 기물이 보이지 않으므로 지령서에 적힌 종류만 쓴다
    const target = aim ?? (v.me.target ? { type: v.me.target.split('-')[1] as PieceType } : undefined);
    const cond = (c: string) => (c === 'done' ? `<em class="ok">완수</em>` : c === 'unknown' ? `<em class="un">검열됨</em>` : `<em>미완</em>`);
    const serfs = payingSerfs(v.pieces, v.you), infl = influence(v.pieces, v.you);
    paint($('#orders', this.root), `
      <h3>지령</h3>
      <div class="order gold" title="반드시 지켜야 하는 내 기물">${icon(vip ? pieceGlyph(vip.type) : 'crown')}<div><small>지킬 자 · VIP</small><b>${vip ? pieceName(vip) : '—'}</b></div>${v.me.exposed ? '<em class="bad">노출</em>' : '<em class="ok">비밀</em>'}</div>
      <div class="order blood" title="내 타겟을 처형하거나 매수한다">${icon(target ? pieceGlyph(target.type) : 'target')}<div><small>① 타겟 처형</small><b>${target ? PIECES[target.type].name : '—'}</b></div>${cond(v.me.targetCond)}</div>
      <div class="order blood" title="상대가 숨긴 VIP를 찾아 처형한다">${icon('mask')}<div><small>② 상대 VIP 처형</small><b>${v.reveal ? pieceName([...v.pieces, ...v.fallen].find((p) => p.id === v.reveal![foe].vip)!) : '누구인가'}</b></div>${cond(v.me.vipCond)}</div>
      <h3>금고</h3>
      <div class="purse"><div>${coin(v.me.ruren)}<small>차례마다 +${serfs * SERF_INCOME + infl}</small></div><div class="foe">${coin(v.foe.ruren)}<small>상대 · 손패 ${v.foe.hand}</small></div></div>
      ${[v.me.famine ? '다음 수입이 0 (흉년)' : '', v.me.curfew ? '다음 AP −1 (통금령)' : '', v.foe.famine ? '상대: 흉년' : '', v.foe.curfew ? '상대: 통금령' : '', v.me.silver ? '은화 서른 닢: 매수 반값, 두 칸' : '', v.me.censor ? '검열이 기다린다' : '', v.me.forgery ? '위조 서신이 기다린다' : ''].filter(Boolean).map((t) => tag({ text: t, tone: 'shadow' })).join('')}`);

    paint($('#paper', this.root), `
      <div class="tabs"><button data-act="tab:news" class="${s.tab === 'news' ? 'on' : ''}">궁정 신문</button><button data-act="tab:notes" class="${s.tab === 'notes' ? 'on' : ''}">수첩</button><button class="ib x" data-act="drawer:" aria-label="닫기">${icon('close')}</button></div>
      <div class="scroll">${s.tab === 'news'
        ? s.news.length ? s.news.map(({ turn, a }) => `<article class="n-${a.tone} ${a.big ? 'big' : ''}"><small>${turn ? `${turn}번째 차례` : '개막'} · ${a.tag}</small><b>${a.title}</b><p>${a.body}</p></article>`).join('') : '<p class="empty">아직 아무 일도 일어나지 않았다.</p>'
        : `${suspects(v)}${v.me.notes.length ? [...v.me.notes].reverse().map((n) => `<div class="note ${n.stale ? 'old' : ''}">${noteText(v, n)}</div>`).join('') : '<p class="empty">심문하거나 보고를 받으면 여기에 적힌다.</p>'}`}</div>`);

    const p = v.pieces.find((x) => x.id === s.selected);
    paint($('#chosen', this.root), v.phase === 'deploy'
      ? `<div class="hint">${v.me.deployed ? '<b>배치를 마쳤다.</b> 상대를 기다린다.' : p ? `<b>${pieceName(p)}</b>${p.id === v.me.vip ? ' <span class="tag t-gold">내 VIP</span>' : ''} — 옮길 칸이나 바꿀 기물을 누른다.` : '<b>기물을 놓는다.</b> 기물을 누르고, 두 줄 안의 칸을 누른다. 상대에게는 보이지 않는다.'}</div>`
      : p ? `<div class="head">${icon(pieceGlyph(p.type, p.militia))}<div><b>${pieceName(p)}</b><small>${stats(v, p)}</small></div></div>
        <div class="tags">${states(v, p).map(tag).join('')}</div>
        <div class="abil">${s.abilities.map((a) => `<button data-act="${a.act}" class="btn ${a.on ? 'on' : ''} ${a.why ? 'no' : ''}" title="${a.why ?? a.text}"><b>${a.name}</b><small>${a.cost}</small></button>`).join('')}</div>
        ${s.prompt ? `<div class="hint">${s.prompt}</div>` : ''}`
      : `<div class="hint">${s.prompt || (v.phase === 'over' ? '막이 내렸다.' : mine ? '<b>내 기물을 누르면</b> 갈 수 있는 칸과 칠 수 있는 적이 보인다. 적을 누르면 할 수 있는 일이 나온다.' : '상대가 실을 고르는 중이다.')}</div>`);

    paint($('#hand', this.root), v.phase === 'deploy' && !v.me.hand.length ? '' : v.me.hand.map((c, i) => {
      const no = mine && !s.busy ? whyCard(v, c) : null, n = v.me.hand.length, a = (i - (n - 1) / 2);
      return `<button class="slot ${no ? 'no' : ''} ${s.card === c ? 'on' : ''}" style="--a:${a};--i:${i}" data-act="card:${c}" aria-label="${CARDS[c].name}">${cardFace(c)}<kbd>${i + 1}</kbd></button>`;
    }).join(''));

    const no = whyBuy(v), idle = v.phase === 'play' && mine;
    const pearls = Array.from({ length: Math.max(AP, v.ap) }, (_, i) => `<i class="${mine && i < v.ap ? 'on' : ''}"></i>`).join('');
    paint($('#side', this.root), v.phase === 'deploy'
      ? `<div class="enders"><button class="btn" data-act="suggest" ${v.me.deployed ? 'disabled' : ''}>추천 배치</button><button class="btn main big" data-act="deploy" ${v.me.deployed ? 'disabled' : ''}>배치 완료<kbd>E</kbd></button></div>`
      : `<div id="market" class="panel"><div class="m-head"><b>궁정 상점</b><small>1 AP · ${coin(MARKET_COST)}</small><button class="ib x" data-act="drawer:" aria-label="닫기">${icon('close')}</button></div>
          <div class="wares">${v.me.market.map((c, i) => c ? `<button data-act="buy:${i}" class="ware ax-${CARDS[c].axis} ${no ? 'no' : ''}" title="${no ?? CARDS[c].text}">${icon(CARD_GLYPH[c])}<b>${CARDS[c].name}</b></button>` : '<div class="ware sold">팔림</div>').join('')}</div></div>
        <div class="enders"><div class="pearls" title="남은 행동력">${pearls}<small>AP</small></div>
          <button class="btn only-m" data-act="drawer:market" aria-label="궁정 상점">${icon('coins')}<span>상점</span></button>
          <button class="btn only-m" data-act="drawer:news" aria-label="궁정 신문">${icon('quill')}<span>신문</span>${s.unread ? `<u>${s.unread}</u>` : ''}</button>
          <button class="btn main big ${idle && v.ap === 0 ? 'glow' : ''}" data-act="end" ${idle ? '' : 'disabled'}>차례 종료<kbd>E</kbd></button></div>`);
  }
  clock(left: number | null) {
    const c = this.root.querySelector('#clock'); if (!c) return;
    const n = left === null ? '' : String(Math.ceil(left / 1000));
    if (c.textContent !== n) { c.textContent = n; c.classList.toggle('late', left !== null && left < 11000); }
  }

  /* ── 말풍선과 알림 ─────────────────────────────────── */
  toast(text: string) {
    const t = $('#toast', this.root); t.textContent = text; t.classList.add('on');
    clearTimeout(this.toastTimer); this.toastTimer = window.setTimeout(() => t.classList.remove('on'), 2200);
  }
  tip(v: View | null, id: string | null, x = 0, y = 0) {
    const t = $('#tip', this.root), p = v?.pieces.find((q) => q.id === id);
    if (!v || !p) { t.classList.remove('on'); return; }
    const i = PIECES[p.type], ab = [i.active && `<p><b>${i.active.name}</b> (${i.active.ap} AP) ${i.active.text}</p>`, !p.militia && i.passive && `<p><b>${i.passive.name}</b> ${i.passive.text}</p>`].filter(Boolean).join('');
    paint(t, `<div class="head">${icon(pieceGlyph(p.type, p.militia))}<div><b>${pieceName(p)}</b> ${side(p.owner)}<small>${stats(v, p)}</small></div></div>${ab}<div class="tags">${states(v, p).map(tag).join('')}</div>`);
    t.classList.add('on');
    const r = t.getBoundingClientRect();
    t.style.transform = `translate(${Math.min(innerWidth - r.width - 12, x + 22)}px, ${Math.max(60, Math.min(innerHeight - r.height - 12, y - r.height - 14))}px)`;
  }
  pop(html: string | null, x = 0, y = 0) {
    const t = $('#pop', this.root);
    if (!html) { t.classList.remove('on'); return; }
    $('#banner', this.root).classList.remove('on');
    paint(t, html); t.classList.add('on');
    const w = t.offsetWidth, h = t.offsetHeight;
    if (innerWidth < 700) {
      // 좁은 화면: 누른 기물을 가리지 않게 아래나 위에 띄운다
      const below = y + 34 + h < innerHeight - 70;
      t.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, x - w / 2))}px`; t.style.top = `${below ? y + 34 : Math.max(56, y - h - 34)}px`; return;
    }
    t.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, x + 30))}px`; t.style.top = `${Math.max(56, Math.min(innerHeight - h - 8, y - h / 2))}px`;
  }
  get popOpen() { return $('#pop', this.root).classList.contains('on'); }
  sheet(html: string | null) { const t = $('#sheet', this.root); if (html) paint(t, html); t.classList.toggle('on', !!html); }

  /* ── 연출 위의 글자 ─────────────────────────────────── */
  letterbox(on: boolean) { this.root.classList.toggle('cinema', on); }
  private replay(q: string, html: string, cls: string) {
    const n = $(q, this.root); n.className = ''; n.innerHTML = html; void n.offsetWidth; n.className = `on ${cls} ${this.reduced() ? 'still' : ''}`; return n;
  }
  caption(title: string, sub: string, tone: Tone) { this.replay('#caption', `<b>${[...title].map((c, i) => `<span style="--i:${i}">${c === ' ' ? '&nbsp;' : c}</span>`).join('')}</b>${sub ? `<p>${sub}</p>` : ''}`, `t-${tone}`); }
  hush() { $('#caption', this.root).classList.remove('on'); }
  banner(title: string, sub: string, mine: boolean) {
    const n = this.replay('#banner', `<b>${title}</b>${sub ? `<p>${sub}</p>` : ''}`, mine ? 'mine' : '');
    setTimeout(() => n.classList.remove('on'), 1500);
  }
  card(e: Extract<GameEvent, { t: 'card' }>, mine: boolean) {
    this.replay('#played', `<div class="flip ${e.card ? 'open' : ''}">${cardBack()}${e.card ? cardFace(e.card) : ''}</div><p>${mine ? '당신이' : `${FACTION_NAME[e.faction]}이`} ${e.card ? '카드를 썼다' : '봉인된 칙령을 집행했다'}</p>`, mine ? 'mine' : 'foe');
  }
  uncard() { $('#played', this.root).classList.remove('on'); }
  float(at: { x: number; y: number }, text: string, tone: Tone) {
    const n = el(`<span class="float t-${tone}" style="left:${at.x}px;top:${at.y}px">${icon('coin')}${text}</span>`);
    $('#floats', this.root).append(n); setTimeout(() => n.remove(), 1500);
  }
  remove() { this.root.remove(); }
}
