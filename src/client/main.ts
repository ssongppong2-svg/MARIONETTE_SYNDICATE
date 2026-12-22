import * as T from 'three';
import './style.css';
import type { Level } from '../rules/ai.ts';
import { Sound } from './audio.ts';
import { Game } from './game.ts';
import { LocalSession, Net, NetSession, savedGame, type Session } from './session.ts';
import { onSettings, settings } from './settings.ts';
import { controlBar } from './stage/fx.ts';
import { Puppet } from './stage/puppets.ts';
import { Stage } from './stage/stage.ts';
import { $ } from './ui/dom.ts';
import { confirmBox, layer, modal, showCodex, showLobby, showSettings, showTitle, showWaiting, type Modal } from './ui/screens.ts';

async function main() {
  if (!__SOLO__) await import('./fonts.ts');
  const font = (f: string, t: string) => document.fonts.load(f, t).catch(() => []);
  await Promise.race([Promise.all([font('800 68px "Nanum Myeongjo"', '외곽전장궁정'), font('700 40px Cinzel', 'MARIONETTE')]), new Promise((r) => setTimeout(r, 2500))]);

  let stage: Stage;
  try { stage = new Stage($<HTMLCanvasElement>('#stage')); } catch (e) {
    console.error(e);
    $('#loading').innerHTML = '<b>무대를 열 수 없다</b><span>이 브라우저에서 WebGL(3D 그래픽)이 꺼져 있다. 하드웨어 가속을 켜거나 다른 브라우저로 열어 주세요.</span>';
    return;
  }
  const sound = new Sound();
  sound.muted = () => stage.time.skipping;
  let game: Game | null = null, net: Net | null = null, screen: Modal | null = null, look = '';
  onSettings(() => {
    sound.volumes(settings.sfx, settings.music);
    stage.rig.steady = !settings.shake || settings.reduce;
    if (look !== settings.quality) { look = settings.quality; stage.quality(settings.quality); }
    if (game) game.director.level = level();
    document.documentElement.classList.toggle('reduce', settings.reduce);
  });
  const level = () => (settings.reduce && settings.cine === 'full' ? 'short' : settings.cine);

  /* ── 타이틀 무대: 실에 매달린 군주와 어둠 속의 궁정 ───────── */
  let props: T.Object3D[] = [];
  const cast = () => {
    stage.clear(); stage.setViewer('blue'); stage.title = true; stage.world.curtain(1); stage.world.light(0.42);
    const put = (type: ConstructorParameters<typeof Puppet>[1], f: 'blue' | 'red', x: number, y: number, z: number, yaw: number, bar = false) => {
      const p = new Puppet(`cast-${type}-${f}-${x}`, type, f); p.root.position.set(x, y, z); p.root.rotation.y = yaw; stage.tint(p, 'none');
      stage.world.scene.add(p.root); props.push(p.root);
      if (bar) {
        const b = controlBar(); b.scale.setScalar(1.9); b.position.set(0, p.top + 0.62, 0); p.root.add(b);
        const mat = new T.MeshBasicMaterial({ color: new T.Color(0xffd98a).multiplyScalar(1.3), transparent: true, opacity: 0.8 });
        const ends = [[0, 0], [-0.4, 0], [0.4, 0]];
        p.pose({ head: [-0.28, 0.2, 0.12], armL: [1.15, 0, -0.85], armR: [0.9, 0, 0.7] }); p.doll.position.y = 0.05; p.doll.rotation.z = 0.05;
        p.anchors().forEach((a, i) => { const e = new T.Vector3(ends[i][0], p.top + 0.62, 0), d = e.clone().sub(a); const s = new T.Mesh(new T.CylinderGeometry(0.005, 0.005, d.length(), 5), mat); s.position.copy(a).addScaledVector(d, 0.5); s.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize()); p.root.add(s); });
      }
    };
    put('lord', 'blue', 0.5, 0.2, 0.5, Math.PI - 0.12, true);
    put('assassin', 'red', 1.75, 0.2, -0.6, Math.PI + 0.55); put('priest', 'blue', -1.5, 0.09, -1.6, Math.PI - 0.5);
    put('spy', 'red', 3.1, 0.09, -2.0, Math.PI + 0.5); put('paladin', 'blue', -0.35, 0.09, -2.5, Math.PI);
    stage.fx.spotlight(new T.Vector3(0.5, 0.2, 0.5), 0.13, 0xffd9a0);
    frameTitle();
  };
  const frameTitle = () => {
    const asp = innerWidth / innerHeight, tall = asp < 0.9, wide = !tall;
    // 가로 폰처럼 납작한 화면에서는 군주를 오른쪽으로 더 비켜 세워 제목과 겹치지 않게 한다
    const off = asp > 1.95 ? 0.55 : 0;
    void stage.rig.to({ pos: new T.Vector3(wide ? -1.1 - off : 0.5, 1.05, wide ? 4.7 : 4.6), look: new T.Vector3(wide ? -0.45 - off : 0.5, wide ? 1.1 : 0.55, 0), fov: tall ? 34 : 36 }, 0);
  };
  const strike = () => { for (const p of props) p.removeFromParent(); props = []; stage.title = false; stage.fx.spotlight(null); stage.world.light(0); stage.rig.away = false; stage.rig.reset(); };
  addEventListener('resize', () => { if (!game) { stage.resize(); if (props.length) frameTitle(); } });

  /* ── 화면 흐름 ───────────────────────────────────────── */
  const swap = (m: Modal | null) => { screen?.close(); screen = m; };
  const lobby = (note = '') => {
    game?.destroy(); game = null; net?.close(); net = null;
    if (!props.length) cast();
    const saved = savedGame();
    swap(showLobby({
      ai: (l: Level) => { const s = new LocalSession(l); play(s); s.start(); },
      resume: saved ? () => { const s = new LocalSession(saved.level, saved.you); play(s); s.start(saved); } : null,
      quick: () => connect({ t: 'quick' }, '상대를 찾는 중'), create: () => connect({ t: 'create' }, '방을 만드는 중'), join: (code) => connect({ t: 'join', code }, '방에 들어가는 중'),
      codex: showCodex, settings: showSettings,
    }, __SOLO__));
    if (note) screen!.note!(note);
  };
  const play = (s: Session) => {
    swap(null); strike();
    game = new Game(stage, sound, s, $('#ui'), {
      leave: () => lobby(), codex: showCodex, settings: showSettings, blocked: () => layer().childElementCount > 0,
      quit: (yes) => confirmBox('실을 놓겠는가', '이 매치에서 진다.', '기권한다', yes),
    });
    game.director.level = level();
  };
  const connect = (ask: object | null, text: string) => {
    net?.close();
    const line = (net = new Net(settings.name)); let session: NetSession | null = null, asked = false;
    if (ask) swap(showWaiting(text, null, () => lobby()));
    line.onState = (s) => {
      if (line !== net) return;
      if (s === 'open') { if (!asked) { asked = true; if (ask) line.send(ask); } else game?.hud.toast('다시 이어졌다.'); }
      else if (s === 'retry') { if (session) game?.hud.toast('연결이 끊겼다. 다시 잇는 중…'); } else if (session || ask) lobby(session ? '연결이 끊어져 대전을 이어 가지 못했다.' : '서버에 닿지 못했다. AI 대전은 언제나 할 수 있다.');
    };
    line.onMsg = (m) => {
      if (line !== net) return;
      switch (m.t) {
        case 'welcome':
          if (session && !m.resumed) return lobby('자리를 비운 사이 대전이 끝났다.');
          if (!session && !m.resumed && !ask) { net = null; line.close(); }
          return;
        case 'queued': return swap(showWaiting('상대를 기다린다', null, () => lobby()));
        case 'room': return swap(showWaiting('방을 열었다', m.code, () => lobby()));
        case 'error': return session ? game?.hud.toast(m.text) : lobby(m.text);
        case 'matched': if (session) return; asked = true; session = new NetSession(line, m.foe); return play(session);
        default: session?.onMsg(m);
      }
    };
  };

  cast();
  $('#loading').classList.add('gone'); setTimeout(() => $('#loading').remove(), 900);
  const wake = () => sound.wake();
  addEventListener('pointerdown', wake, { capture: true }); addEventListener('keydown', wake, { capture: true });
  screen = showTitle(() => { sound.play('horn'); lobby(); });
  // 대전 중에 새로 고쳤다면 그 자리로 돌아간다
  if (!__SOLO__ && Net.saved()) connect(null, '');
  if (import.meta.env.DEV && location.hash === '#test') Object.assign(window, { __ms: { stage, sound, lobby, play, LocalSession, get game() { return game; }, modal } });
}
void main();
