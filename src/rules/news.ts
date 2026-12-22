/** 궁정 신문: 사건을 기사로 옮긴다. 받는 사람에게 가려진 정보는 이미 지워져 있다. */
import { CARDS, COURT_EVENTS, FACTION_NAME, PIECES, PLACES, zoneOf } from './data.ts';
import { object, subject, toward } from './korean.ts';
import type { Faction, GameEvent, PieceType } from './types.ts';

export type Tone = 'blood' | 'gold' | 'shadow' | 'earth' | 'censored';
export interface Article { tag: string; title: string; body: string; tone: Tone; big: boolean }
export type Who = (id: string) => { type: PieceType; owner: Faction } | undefined;

export function article(e: GameEvent, you: Faction, who: Who, turn: number): Article | null {
  const name = (id: string) => {
    const p = who(id);
    return p ? `${FACTION_NAME[p.owner]}의 ${PIECES[p.type].name}` : '이름 모를 자';
  };
  const make = (tone: Tone, tag: string, title: string, body: string, big = false): Article => ({ tone, tag, title, body, big });
  switch (e.t) {
    case 'strike':
      if (e.outcome === 'blessed')
        return make('gold', '기적', '칼이 멈췄다', e.by ? `${name(e.target)}에게 닿기 전에 축복이 칼을 막았다.` : `누군가 ${object(name(e.target))} 노렸으나 축복이 막았다.`, true);
      return null;
    case 'death': {
      const p = e.piece;
      const full = `${FACTION_NAME[p.owner]}의 ${PIECES[p.type].name}`;
      const zone = PLACES[zoneOf(p.r)];
      const place = zone[(turn + p.c) % zone.length];
      if (e.cause === 'switch') return make('shadow', '궁정 공고', `${PIECES[p.type].name} 숙청`, `${subject(full)} 자기 편의 손에 사라졌다. 새 이름은 봉투 안에 있다.`, true);
      if (e.vip === null) return make('censored', '검열됨', '██ 사망', `${subject(full)} ${place}에서 쓰러졌다. ██████ 여부는 ████.`, true);
      if (e.vip) return make('blood', '암살 확인', `VIP ${PIECES[p.type].name} 암살`, `${subject(full)} ${place}에서 쓰러졌다. 그가 봉투 속의 이름이었다.`, true);
      if (e.cause === 'poison') return make('blood', '부고', `독배에 쓰러지다`, `${subject(full)} ${place}에서 잔을 떨어뜨렸다.`, true);
      if (e.cause === 'double') return make('shadow', '실종 처리', '대신 죽은 농노', `${full} 하나가 남의 옷을 입고 죽었다.`, true);
      if (p.owner === you) return make('blood', p.type === 'serf' ? '실종 처리' : '긴급 보도', `${PIECES[p.type].name} 피살`, `${subject(full)} ${place}에서 쓰러졌다. 범인은 알려지지 않았다.`, true);
      return make('blood', p.type === 'serf' ? '실종 처리' : '긴급 보도', `${PIECES[p.type].name} 피살`, `${subject(full)} ${place}에서 쓰러졌다.`, true);
    }
    case 'bribe':
      if (e.outcome === 'ok') return make('gold', '추문', '실을 갈아 끼우다', `${PIECES[who(e.target)?.type ?? 'serf'].name} 하나가 ${FACTION_NAME[e.faction]}의 금화를 받았다.`, true);
      return make('gold', '추문', '거절당한 금화', e.outcome === 'vip' && e.faction === you
        ? `${subject(name(e.target))} 금화를 짓밟았다. 충성이 너무 깊다. 그가 VIP다.`
        : `${subject(name(e.target))} ${FACTION_NAME[e.faction]}의 금화를 돌려보냈다.`, true);
    case 'royal': return make('gold', '왕명', '왕가의 지휘', `${subject(name(e.piece))} 손을 들자 ${e.rooted.length ? '적의 발이 묶였다' : '전열이 갖춰졌다'}.`);
    case 'interrogate': return make('shadow', '밀실', '심문', e.vip === null
      ? `${subject(name(e.target))} 심문을 받았다. 무엇을 말했는지는 모른다.`
      : `${subject(name(e.target))} ${e.vip ? 'VIP라고 털어놓았다' : 'VIP가 아니라고 말했다'}.`);
    case 'report': return make('shadow', '밀서', '밀정의 보고', `지목한 셋 중에 VIP가 ${e.any ? '있다' : '없다'}.`);
    case 'bless': return make('gold', '예배당', '축복', `${subject(name(e.target))} 축복을 받았다.${e.cured ? ' 독도 풀렸다.' : ''}`);
    case 'card':
      if (!e.card) return make('shadow', '봉인', '봉인된 칙령', '봉인된 칙령이 집행되었다.');
      if (e.faction !== you && e.card === 'switch') return null;
      return make(CARDS[e.card].secret ? 'shadow' : 'gold', CARDS[e.card].secret ? '봉인' : '칙령', CARDS[e.card].name, `${subject(FACTION_NAME[e.faction])} ${object(CARDS[e.card].name)} 썼다.`);
    case 'bought': return make('shadow', '뒷골목', '밀서 거래', e.card ? `${object(CARDS[e.card].name)} 손에 넣었다.` : `${subject(FACTION_NAME[e.faction])} 밀서를 샀다.`);
    case 'exposed': return make('blood', '경고', '당신의 VIP가 노출되었다', '상대가 봉투 속의 이름을 알아냈다. 숨기거나, 바꾸거나, 먼저 쳐라.', true);
    case 'newVip': return make('gold', '밀서', '새 VIP', `${subject(name(e.piece))} 이제 지켜야 할 이름이다.`);
    case 'newTarget': return e.piece ? make('blood', '밀서', '새 타겟', `명단의 이름이 ${toward(name(e.piece))} 바뀌었다.`) : null;
    case 'court': {
      const info = COURT_EVENTS[e.event];
      const tail = e.event === 'harvest' || e.event === 'banquet' ? ` 청실 ${e.blue}, 홍실 ${e.red} 루렌.` : '';
      return make('earth', '궁정 사건', info.name, info.text + tail, true);
    }
    default: return null;
  }
}
