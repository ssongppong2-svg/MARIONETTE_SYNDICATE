/** 궁정 무대: 조명, 기둥과 장막, 층진 보드. 판이 도는 동안 가만히 있다. */
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { N, ZONE_NAME, zoneOf } from '../../rules/data.ts';
import type { Cell, Faction, Zone } from '../../rules/types.ts';
import { GOLD, GOLD_OLD, IRON, IVORY, Sculpt, finish, paint } from './material.ts';
import { canvas, marble, planks, relief, rng, stone, texture } from './textures.ts';

/** 구역마다 바닥 높이가 다르다: 궁정이 가장 높다 */
const LEVEL: Record<Zone, number> = { outer: 0, field: 0.09, court: 0.2 };
export const cellY = (r: number) => LEVEL[zoneOf(r)];
export const cellPos = (c: Cell, lift = 0) => new T.Vector3(c.c - (N - 1) / 2, cellY(c.r) + lift, (N - 1) / 2 - c.r);

/** 금속이 비출 어두운 궁정. 촛불 빛의 판 몇 장이면 충분하다. */
function reflections(renderer: T.WebGLRenderer): T.Texture {
  const s = new T.Scene();
  const panel = (color: number, power: number, w: number, h: number, p: [number, number, number]) => {
    const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(power), side: T.DoubleSide }));
    m.position.set(...p); m.lookAt(0, 0, 0); s.add(m);
  };
  s.add(new T.Mesh(new T.SphereGeometry(20, 24, 16), new T.MeshBasicMaterial({ color: 0x17131b, side: T.BackSide })));
  panel(0xffc27a, 9, 5, 3, [0, 10, 0]);
  panel(0xffa654, 7, 1.2, 7, [-9, 2, -5]); panel(0xffa654, 7, 1.2, 7, [9, 2, -5]);
  panel(0xffb870, 5, 1, 6, [-8, 2, 7]); panel(0xffb870, 5, 1, 6, [8, 2, 7]);
  panel(0x6a80c0, 1.5, 7, 1.6, [0, 6, -11]); panel(0x7a5cb0, 1, 7, 1.6, [0, 4, 12]);
  const pm = new T.PMREMGenerator(renderer);
  const env = pm.fromScene(s, 0.03).texture;
  pm.dispose();
  return env;
}

export class World {
  readonly scene = new T.Scene();
  /** 보는 사람 쪽으로 돌려 놓는 무대 장치 */
  readonly hall = new T.Group();
  readonly board = new T.Group();
  readonly key: T.SpotLight;
  readonly fill: T.HemisphereLight;
  readonly back: T.DirectionalLight;
  /** 장면의 주인공을 따라가는 조명. 평소에는 꺼져 있다. */
  readonly star: T.SpotLight;
  readonly candles: T.PointLight[] = [];
  private flames: T.Sprite[] = [];
  readonly curtains: { mesh: T.Mesh; side: number }[] = [];
  private frameText: T.Mesh | null = null;
  private rest = { key: 760, fill: 0.7, back: 0.8, candle: 30 };
  /** 0이면 평소, 1이면 불이 꺼진 무대 */
  dim = 0;

  constructor(renderer: T.WebGLRenderer) {
    const { scene } = this;
    scene.background = new T.Color(0x09080b);
    scene.fog = new T.FogExp2(0x0b090d, 0.03);
    scene.environment = reflections(renderer);
    scene.environmentIntensity = 0.95;
    scene.add(this.board, this.hall);

    this.key = new T.SpotLight(0xffdcae, this.rest.key, 40, 0.62, 0.55, 2);
    this.key.position.set(-5.5, 13, 5);
    this.key.target.position.set(0, 0, 0);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.camera.near = 6; this.key.shadow.camera.far = 24;
    this.key.shadow.bias = -0.0004; this.key.shadow.normalBias = 0.02; this.key.shadow.radius = 5;
    this.fill = new T.HemisphereLight(0x9aa6d8, 0x4a3020, this.rest.fill);
    this.back = new T.DirectionalLight(0x7c9cff, this.rest.back);
    this.back.position.set(5, 6, -9);
    this.star = new T.SpotLight(0xffe6c4, 0, 16, 0.42, 0.9, 1.6);
    scene.add(this.star, this.star.target);
    this.hall.add(this.key, this.key.target, this.back, this.back.target);
    scene.add(this.fill);

    this.buildBoard();
    this.buildFrame();
    this.buildHall();
  }

  setViewer(f: Faction) {
    this.hall.rotation.y = f === 'blue' ? 0 : Math.PI;
    this.engrave(f);
  }

  /** 불을 낮춘다: 0 평소 → 1 어둠. tint를 주면 남은 빛의 색도 바뀐다. */
  light(dim: number, tint = 0xffdcae) {
    this.dim = dim;
    this.key.intensity = this.rest.key * (1 - dim * 0.93);
    this.key.color.setHex(0xffdcae).lerp(new T.Color(tint), Math.min(1, dim * 1.5));
    this.fill.intensity = this.rest.fill * (1 - dim * 0.8);
    this.back.intensity = this.rest.back * (1 - dim * 0.55);
    for (const c of this.candles) c.intensity = this.rest.candle * (1 - dim * 0.75);
    this.scene.environmentIntensity = 0.95 * (1 - dim * 0.72);
  }
  /** 보드까지의 거리가 14를 넘으면 그만큼 안개를 걷는다 */
  haze(far: number) { (this.scene.fog as T.FogExp2).density = 0.03 * Math.min(1, 14 / far); }
  /** 촛불의 일렁임. 타이틀에서만 부른다. */
  flicker(t: number) {
    this.candles.forEach((c, i) => { c.intensity = this.rest.candle * (0.9 + 0.1 * Math.sin(t * 7 + i * 2) * Math.sin(t * 3.1 + i)); });
    this.flames.forEach((s, i) => { const k = 1 + 0.12 * Math.sin(t * 9 + i * 1.7) * Math.sin(t * 5 + i); s.scale.set(0.34 * (2 - k), 0.62 * k, 1); });
  }
  /** 장막: 0 닫힘 → 1 걷힘 */
  curtain(open: number) {
    for (const { mesh, side } of this.curtains) { mesh.scale.x = 1 - open * 0.82; mesh.position.x = side * (0.1 + open * 8.6); mesh.visible = open < 0.995; }
  }

  /* ── 보드 ────────────────────────────────────────── */
  private buildBoard() {
    const looks: Record<Zone, { c: HTMLCanvasElement; rough: number; bump: number; tint: [number, number] }> = {
      outer: { c: planks('#5b4b2e', 5), rough: 0.88, bump: 2.2, tint: [0xa4a07a, 0x7d7c5c] },
      field: { c: stone('#66646a', ['#3c3b42', '#8a857c', '#4c4a50', '#776c50'], 9), rough: 0.72, bump: 2.6, tint: [0xb4b2b8, 0x7c7a82] },
      court: { c: marble('#d9cba6', ['#b29a66', '#efe6cc', '#8d7647', '#c8b27c'], ['#6f5526', '#caa24a', '#4c3a1c'], 3), rough: 0.24, bump: 0.5, tint: [0xffffff, 0x75654a] },
    };
    const r = rng(12);
    for (const zone of ['outer', 'field', 'court'] as Zone[]) {
      const geos: T.BufferGeometry[] = [];
      for (let row = 0; row < N; row++) for (let c = 0; c < N; c++) {
        if (zoneOf(row) !== zone) continue;
        const h = 0.34;
        const g = new RoundedBoxGeometry(0.972, h, 0.972, 3, 0.035);
        const uv = g.attributes.uv, pos = g.attributes.position, n = pos.count;
        const flip = r() < 0.5, ou = r(), ov = r(), scale = zone === 'outer' ? 0.42 : 0.36;
        const tint = new T.Color(looks[zone].tint[(row + c) % 2]).multiplyScalar(0.9 + r() * 0.2);
        const col = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
          const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
          const a = (Math.abs(x) > 0.484 ? y + z : x) * scale + ou, b = (Math.abs(z) > 0.484 ? y + x : z) * scale + ov;
          uv.setXY(i, flip ? b : a, flip ? a : b);
          col.set([tint.r, tint.g, tint.b], i * 3);
        }
        g.setAttribute('color', new T.BufferAttribute(col, 3));
        const p = cellPos({ r: row, c });
        // 오래된 바닥이라 높이가 아주 조금씩 다르다
        g.translate(p.x, p.y - h / 2 - (zone === 'court' ? 0 : r() * 0.012), p.z);
        geos.push(g);
      }
      const look = looks[zone];
      const mesh = new T.Mesh(mergeGeometries(geos)!, new T.MeshStandardMaterial({
        map: texture(look.c), bumpMap: relief(look.c), bumpScale: look.bump, roughness: look.rough, metalness: zone === 'court' ? 0.05 : 0, vertexColors: true,
      }));
      mesh.receiveShadow = true; mesh.castShadow = true; mesh.name = 'tiles';
      this.board.add(mesh);
    }
    // 타일 틈으로 보이는 금빛 바탕
    const s = new Sculpt();
    for (const [zone, z, d] of [['outer', 4, 2], ['field', 2, 2], ['court', 0, 2], ['field', -2, 2], ['outer', -4, 2]] as const)
      s.box(10, 0.2, d, zone === 'court' ? GOLD : finish(0x2b2116, 0.8), { p: [0, LEVEL[zone] - 0.125, z] });
    // 구역이 바뀌는 단에는 금띠를 두른다
    for (const [z, y] of [[3, LEVEL.field], [1, LEVEL.court], [-1, LEVEL.court], [-3, LEVEL.field]]) s.box(10.02, 0.026, 0.03, GOLD, { p: [0, y - 0.012, z] });
    const bed = new T.Mesh(s.done(), paint());
    bed.receiveShadow = true;
    this.board.add(bed);
  }

  private buildFrame() {
    const wood = planks('#3c2614', 21);
    const mat = new T.MeshStandardMaterial({ map: texture(wood), bumpMap: relief(wood), bumpScale: 1.4, roughness: 0.42, metalness: 0.05, color: 0xb89a7c });
    const half = 5.03, w = 0.82;
    const prof = new T.Shape();
    prof.moveTo(0, -0.55); prof.lineTo(0, 0.05); prof.quadraticCurveTo(0.02, 0.12, 0.09, 0.12); prof.lineTo(0.6, 0.12); prof.quadraticCurveTo(0.68, 0.1, 0.7, 0.02); prof.quadraticCurveTo(0.72, -0.14, 0.82, -0.18); prof.lineTo(0.82, -0.55); prof.closePath();
    const gold = new Sculpt();
    for (let i = 0; i < 4; i++) {
      const len = (half + w) * 2;
      const g = new T.ExtrudeGeometry(prof, { depth: len, bevelEnabled: false, curveSegments: 8 });
      const p = g.attributes.position, uv = g.attributes.uv;
      for (let k = 0; k < p.count; k++) {
        // 모서리를 45도로 잘라 맞춘다
        const x = p.getX(k), z = p.getZ(k);
        const cut = half + x;
        p.setZ(k, z < len / 2 ? -cut : cut);
        uv.setXY(k, p.getZ(k) * 0.22 + i * 0.3, (x + p.getY(k)) * 0.35 + i * 0.2);
      }
      g.computeVertexNormals();
      g.translate(half, 0, 0); g.rotateY((i * Math.PI) / 2);
      const m = new T.Mesh(g, mat); m.castShadow = m.receiveShadow = true;
      this.board.add(m);
      gold.within({ r: [0, (i * Math.PI) / 2, 0] }, () => {
        gold.box(0.022, 0.02, half * 2 + 0.1, GOLD, { p: [half + 0.06, 0.122, 0] });
        gold.box(0.022, 0.02, half * 2 + 1.2, GOLD, { p: [half + 0.62, 0.122, 0] });
        gold.box(0.05, 0.05, half * 2 + 1.6, GOLD_OLD, { p: [half + w - 0.02, -0.2, 0] });
        // 모서리 장식
        gold.within({ p: [half + 0.34, 0.12, half + 0.34] }, () => {
          gold.turn([[0, 0], [0.27, 0], [0.27, 0.03], [0.2, 0.055], [0.15, 0.05], [0.1, 0.1], [0, 0.13]], GOLD, { seg: 32 });
          gold.ring(0.2, 0.022, GOLD, { p: [0, 0.05, 0], r: [Math.PI / 2, 0, 0] });
          for (let k = 0; k < 8; k++) gold.ball(0.035, GOLD, { p: [Math.cos(k * 0.785) * 0.2, 0.06, Math.sin(k * 0.785) * 0.2], s: [1, 0.7, 1] });
          gold.ball(0.075, finish(0x8c1020, 0.08, 0.1), { p: [0, 0.12, 0], s: [1, 0.75, 1] });
        });
      });
    }
    const m = new T.Mesh(gold.done(), paint()); m.castShadow = m.receiveShadow = true;
    this.board.add(m);
  }

  /** 보드 틀에 구역 이름을 새긴다. 언제나 보는 사람의 오른쪽에 온다. */
  private engrave(f: Faction) {
    this.frameText?.removeFromParent();
    const c = canvas(128, 2048, (x, w, h) => {
      const rows: Zone[] = ['outer', 'field', 'court', 'field', 'outer'];
      rows.forEach((z, i) => {
        const y = (i + 0.5) * (h / 5);
        x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '800 68px "Nanum Myeongjo", serif';
        [...ZONE_NAME[z]].forEach((ch, k) => {
          x.fillStyle = 'rgba(0,0,0,.8)'; x.fillText(ch, w / 2 + 2, y + (k - 0.5) * 86 + 3);
          x.fillStyle = z === 'court' ? '#f4d98c' : '#c9a75c'; x.fillText(ch, w / 2, y + (k - 0.5) * 86);
        });
        if (i) { x.fillStyle = '#a07c36'; x.fillRect(w * 0.2, i * (h / 5) - 2, w * 0.6, 4); }
      });
    });
    const m = new T.Mesh(new T.PlaneGeometry(0.46, 10), new T.MeshStandardMaterial({ map: texture(c, true, false), transparent: true, roughness: 0.35, metalness: 0.6, emissive: 0xffffff, emissiveMap: texture(c, true, false), emissiveIntensity: 0.32 }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(5.37, 0.127, 0);
    const g = new T.Group(); g.add(m); g.rotation.y = f === 'blue' ? 0 : Math.PI;
    this.frameText = g as unknown as T.Mesh;
    this.scene.add(g);
  }

  /* ── 궁정 ────────────────────────────────────────── */
  private buildHall() {
    // 바둑무늬 대리석 바닥
    const floorTex = canvas(1024, 1024, (x, n) => {
      const a = marble('#2c262c', ['#171318', '#463a40', '#241d24'], ['#7d6640', '#584a50'], 41, 512), b = marble('#131116', ['#08070a', '#241e28'], ['#4b3c26', '#2d2630'], 42, 512);
      for (const [px, py, s] of [[0, 0, a], [1, 0, b], [0, 1, b], [1, 1, a]] as const) x.drawImage(s, (px * n) / 2, (py * n) / 2, n / 2, n / 2);
      x.strokeStyle = '#8a6a30'; x.lineWidth = 5; for (const k of [0, 0.5, 1]) { x.strokeRect(-10, k * n, n + 20, 0.1); x.strokeRect(k * n, -10, 0.1, n + 20); }
    });
    const ft = texture(floorTex); ft.repeat.set(9, 9);
    const floor = new T.Mesh(new T.CircleGeometry(26, 64), new T.MeshStandardMaterial({ map: ft, roughness: 0.46, metalness: 0.1, color: 0xa89c98, envMapIntensity: 0.5 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -2.1; floor.receiveShadow = true;
    this.hall.add(floor);

    const s = new Sculpt();
    // 보드를 받치는 단
    s.turn([[0, -2.1], [9.1, -2.1], [9.1, -1.86], [8.75, -1.82], [8.75, -1.6], [0, -1.6]], finish(0x2a1c22, 0.35), { seg: 96 });
    s.ring(9.08, 0.05, GOLD_OLD, { p: [0, -1.86, 0], r: [Math.PI / 2, 0, 0], s: [1, 1, 1] }); s.ring(8.74, 0.035, GOLD, { p: [0, -1.6, 0], r: [Math.PI / 2, 0, 0] });
    s.box(10.6, 1.2, 10.6, finish(0x24161a, 0.6), { p: [0, -1.05, 0] });
    for (const x of [-1, 1]) for (const z of [-1, 1]) {
      s.turn([[0.62, -1.6], [0.62, -1.45], [0.4, -1.36], [0.5, -0.9], [0.38, -0.6], [0.6, -0.5], [0.6, -0.4]], GOLD_OLD, { seg: 24, place: { p: [x * 5.25, 0, z * 5.25] } });
    }
    // 기둥
    const pillar = finish(0x4c4248, 0.5);
    for (const [x, z] of [[-10.5, -7], [10.5, -7], [-12.5, 0], [12.5, 0], [-10.5, 7], [10.5, 7], [-5.6, -11.5], [5.6, -11.5]]) {
      s.within({ p: [x, -2.1, z] }, () => {
        s.box(2, 0.5, 2, pillar, { p: [0, 0.25, 0] }); s.box(1.9, 0.06, 1.9, GOLD_OLD, { p: [0, 0.53, 0] });
        s.turn([[0.9, 0.55], [0.95, 0.7], [0.78, 0.85], [0.7, 1], [0.64, 9.4], [0.8, 9.7], [0.95, 10]], pillar, { fold: 0.035, folds: 16, seg: 64 });
        s.ring(0.82, 0.07, GOLD, { p: [0, 0.82, 0], r: [Math.PI / 2, 0, 0] }); s.ring(0.74, 0.07, GOLD, { p: [0, 9.4, 0], r: [Math.PI / 2, 0, 0] });
        s.box(2.1, 0.5, 2.1, GOLD_OLD, { p: [0, 10.2, 0] });
      });
    }
    // 왕좌
    s.within({ p: [0, -2.1, -12] }, () => {
      for (let i = 0; i < 3; i++) s.box(6 - i, 0.35, 3.4 - i * 0.7, finish(0x35242a, 0.4), { p: [0, 0.17 + i * 0.35, 0] });
      s.box(1.9, 0.9, 1.5, finish(0x6a1424, 0.7), { p: [0, 1.5, 0] }); s.box(2.1, 3.6, 0.3, finish(0x5a1020, 0.7), { p: [0, 3, -0.75] });
      for (const x of [-1.1, 1.1]) { s.rod(0.13, 4.4, GOLD, { p: [x, 3, -0.75] }); s.ball(0.24, GOLD, { p: [x, 5.3, -0.75] }); s.box(0.24, 0.24, 1.6, GOLD, { p: [x, 2.2, 0] }); }
      for (let i = -3; i <= 3; i++) s.cone(0.16, 1.5 - Math.abs(i) * 0.26, GOLD, { p: [i * 0.3, 5.3 - Math.abs(i) * 0.12, -0.75] }, 6);
    });
    // 촛대
    const spots: [number, number][] = [[-7.4, -5.6], [7.4, -5.6], [-7.4, 4.6], [7.4, 4.6]];
    for (const [x, z] of spots) {
      s.within({ p: [x, -1.6, z] }, () => {
        s.turn([[0.5, 0], [0.5, 0.08], [0.2, 0.18], [0.09, 0.4], [0.07, 1], [0.13, 1.1], [0.07, 1.2], [0.06, 2.1], [0.16, 2.2], [0.05, 2.3]], GOLD_OLD, { seg: 24 });
        for (let i = 0; i < 5; i++) {
          const a = (i / 4) * Math.PI * 2, d = i === 4 ? 0 : 0.42, y = i === 4 ? 2.45 : 2.2;
          const px = Math.cos(a) * d, pz = Math.sin(a) * d;
          if (d) s.tube([[0, 1.75, 0], [px * 0.7, 1.7, pz * 0.7], [px, 1.95, pz], [px, 2.15, pz]], 0.035, GOLD_OLD, 14);
          s.turn([[0.03, 0], [0.12, 0.05], [0.13, 0.08]], GOLD, { seg: 16, place: { p: [px, y - 0.08, pz] } });
          s.rod(0.05, 0.34, IVORY, { p: [px, y + 0.17, pz] });
          this.flame(x + px, -1.6 + y + 0.52, z + pz);
        }
      });
      const l = new T.PointLight(0xff9a48, this.rest.candle, 11, 2); l.position.set(x * 0.94, 1.7, z * 0.94);
      this.hall.add(l); this.candles.push(l);
    }
    // 보이지 않는 인형사의 조종대: 보드 위 어둠에 걸려 있다
    for (const [x, z, a] of [[-3.4, -6.4, 0.4], [3.6, -6.9, -0.5], [0.2, -8, 0.1]]) s.within({ p: [x, 4.9, z], r: [0.12, a, 0.08] }, () => {
      s.box(1.7, 0.1, 0.17, finish(0x5a3c22, 0.5)); s.box(0.17, 0.1, 1.1, finish(0x5a3c22, 0.5)); s.ball(0.08, GOLD); s.ring(0.12, 0.018, GOLD, { p: [0, 0.16, 0] });
      for (const [px, pz] of [[-0.8, 0], [0.8, 0], [0, -0.5], [0, 0.5]]) s.rod(0.008, 4.2, IRON, { p: [px * (1 - 0.1), -2.1, pz] });
    });
    const m = new T.Mesh(s.done(), paint()); m.castShadow = m.receiveShadow = true;
    this.hall.add(m);

    // 장막
    const velvet = new T.MeshStandardMaterial({ color: 0x7c1020, roughness: 0.78, side: T.DoubleSide });
    const cloth = (w: number, h: number, folds: number, depth: number) => {
      const g = new T.PlaneGeometry(w, h, 150, 14), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const u = p.getX(i) / w + 0.5, v = p.getY(i) / h + 0.5; p.setZ(i, Math.sin(u * folds * 6.283 + Math.sin(v * 3 + u * 9) * 0.5) * depth * (1.25 - v * 0.45) + Math.sin(u * folds * 13) * depth * 0.18); }
      g.computeVertexNormals(); return g;
    };
    for (const [x, z, w, r] of [[-9.5, -11.5, 6, 0.25], [9.5, -11.5, 6, -0.25], [-14.2, -4, 7, 1.2], [14.2, -4, 7, -1.2], [-14.2, 5, 7, 1.9], [14.2, 5, 7, -1.9]]) {
      const d = new T.Mesh(cloth(w, 12, 7, 0.26), velvet); d.position.set(x, 3.8, z); d.rotation.y = r; d.receiveShadow = true; this.hall.add(d);
    }
    // 판이 열릴 때 걷히는 앞 장막
    for (const side of [-1, 1]) {
      const g = cloth(9.4, 13, 11, 0.3); g.translate(side * 4.7, 0, 0);
      const d = new T.Mesh(g, velvet); d.position.set(side * 0.1, 4, 7.3); d.visible = false;
      this.hall.add(d); this.curtains.push({ mesh: d, side });
    }
  }

  private static glow: T.Texture | null = null;
  private flame(x: number, y: number, z: number) {
    World.glow ??= texture(canvas(64, 128, (c, w, h) => {
      const g = c.createRadialGradient(w / 2, h * 0.62, 2, w / 2, h * 0.6, w * 0.5);
      g.addColorStop(0, '#fffbe8'); g.addColorStop(0.22, '#ffd98a'); g.addColorStop(0.5, 'rgba(255,130,40,.45)'); g.addColorStop(1, 'rgba(255,80,10,0)');
      c.fillStyle = g; c.save(); c.translate(0, -h * 0.1); c.scale(1, 1.1); c.fillRect(0, 0, w, h); c.restore();
    }), true, false);
    const s = new T.Sprite(new T.SpriteMaterial({ map: World.glow, blending: T.AdditiveBlending, depthWrite: false, color: new T.Color(2.4, 2, 1.6) }));
    s.scale.set(0.34, 0.62, 1); s.position.set(x, y, z);
    this.hall.add(s); this.flames.push(s);
  }
}
