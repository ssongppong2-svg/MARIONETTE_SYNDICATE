/** 조형과 무대를 따로 보는 작업용 페이지 (배포본에는 들어가지 않는다) */
import * as T from 'three';
import { ROSTER } from '../rules/data.ts';
import { Post } from './stage/post.ts';
import { Puppet } from './stage/puppets.ts';
import { World, cellPos } from './stage/world.ts';

const q = new URLSearchParams(location.search);
const r = new T.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
r.setSize(innerWidth, innerHeight); r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap; r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 1.15;
document.body.append(r.domElement);
const w = new World(r); w.setViewer('blue');
const cam = new T.PerspectiveCamera(34, innerWidth / innerHeight, 0.1, 80);
const n = (k: string, d: number) => Number(q.get(k) ?? d);
cam.position.set(n('x', 0), n('y', 12), n('z', 11.5)); cam.lookAt(n('tx', 0), n('ty', 0), n('tz', 0.4));
const types = ['lord', 'paladin', 'assassin', 'spy', 'archer', 'priest', 'serf'] as const;
if (q.has('line')) types.forEach((t, i) => { for (const [f, row] of [['blue', 3], ['red', 5]] as const) { const p = new Puppet(t + f, t, f, false); p.root.position.copy(cellPos({ r: row, c: i + 1.5 })); if (q.has('turn')) p.root.rotation.y += n('turn', 0); w.scene.add(p.root); } });
else for (const f of ['blue', 'red'] as const) for (const { type, at } of ROSTER) { const p = new Puppet(type, type, f); p.root.position.copy(cellPos({ r: f === 'blue' ? at[0] : 9 - at[0], c: f === 'blue' ? at[1] : 9 - at[1] })); w.scene.add(p.root); }
const post = new Post(r, w.scene, cam); post.resize(innerWidth, innerHeight);
post.render();
document.title = 'ready ' + JSON.stringify(r.info.render);
