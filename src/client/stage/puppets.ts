/** 꼭두각시 일곱 종. 앞은 -z를 본다. 도형은 (종류, 진영, 민병)마다 한 번만 만든다. */
import * as T from 'three';
import type { Faction, PieceType } from '../../rules/types.ts';
import { drawGlyph, pieceGlyph } from '../icons.ts';
import {
  GOLD, GOLD_OLD, HOUSE, INK, IRON, IVORY, LEATHER, PORCELAIN, STEEL, STRAW, Sculpt, WOOD, WOOD_DARK, finish, paint, type Finish, type House, type Paint,
} from './material.ts';

export type Joint = 'base' | 'body' | 'head' | 'armL' | 'armR';
const JOINTS: Joint[] = ['base', 'body', 'head', 'armL', 'armR'];
type V3 = [number, number, number];
interface Mould { parts: Record<Joint, T.BufferGeometry>; pivot: Record<Joint, V3>; hands: { L: V3; R: V3 }; top: number }

const HEAD_Y = 1.0;
const SHOULDER: V3 = [0.17, 0.86, 0];

/* ── 공통 부위 ─────────────────────────────────────── */
function pedestal(h: House, humble: boolean): T.BufferGeometry {
  const s = new Sculpt();
  const rim = humble ? finish(0x8a6a3e, 0.55, 0.4) : GOLD;
  s.turn([[0, 0], [0.4, 0], [0.405, 0.03], [0.385, 0.05]], humble ? WOOD_DARK : GOLD_OLD);
  s.turn([[0.385, 0.05], [0.37, 0.06], [0.3, 0.135], [0.29, 0.15]], h.enamel);
  s.turn([[0.29, 0.15], [0.275, 0.17], [0, 0.175]], humble ? WOOD : INK);
  s.ring(0.388, 0.016, rim, { p: [0, 0.052, 0], r: [Math.PI / 2, 0, 0] });
  s.ring(0.288, 0.014, rim, { p: [0, 0.155, 0], r: [Math.PI / 2, 0, 0] });
  if (!humble) for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    s.ball(0.011, GOLD, { p: [Math.sin(a) * 0.402, 0.02, Math.cos(a) * 0.402] });
  }
  return s.done();
}

/** 나무 인형의 얼굴: 도자기 가면, 눈구멍, 턱의 이음매 */
function face(s: Sculpt, o: { mask?: Finish; eye?: Finish; r?: number } = {}) {
  const r = o.r ?? 0.125;
  s.add(new T.SphereGeometry(r, 26, 20), o.mask ?? PORCELAIN, { s: [0.92, 1.12, 0.96] });
  const eye = o.eye ?? INK;
  for (const x of [-1, 1]) {
    s.ball(r * 0.17, eye, { p: [x * r * 0.38, r * 0.14, -r * 0.87], s: [1.5, 0.75, 0.45] });
    s.box(r * 0.05, r * 0.62, r * 0.05, INK, { p: [x * r * 0.25, -r * 0.68, -r * 0.71], r: [0.62, 0, 0] });
  }
  s.cone(r * 0.12, r * 0.38, o.mask ?? PORCELAIN, { p: [0, -r * 0.08, -r * 0.98], r: [-0.25, 0, 0] }, 8);
  s.rod(0.035, 0.1, WOOD, { p: [0, -r * 1.25, 0] });
}
/** 어깨에서 손까지. 관절마다 놋쇠 구슬이 보인다. 좌표는 어깨 기준. */
function arm(s: Sculpt, elbow: V3, hand: V3, sleeve: Finish, r = 0.042, glove: Finish = PORCELAIN) {
  s.ball(r * 1.55, sleeve);
  s.limb([0, 0, 0], elbow, r * 1.15, sleeve, r);
  s.ball(r * 0.95, GOLD_OLD, { p: elbow });
  s.limb(elbow, hand, r * 0.85, sleeve, r * 0.72);
  s.ball(r * 1.05, glove, { p: hand });
}
const blade = (len: number, w: number) => {
  const sh = new T.Shape();
  sh.moveTo(-w, 0); sh.lineTo(-w * 0.85, len * 0.75); sh.lineTo(0, len); sh.lineTo(w * 0.85, len * 0.75); sh.lineTo(w, 0);
  return sh;
};
function sword(s: Sculpt, at: V3, r: V3, len: number, w: number) {
  s.within({ p: at, r }, () => {
    s.plate(blade(len, w), 0.006, STEEL, { p: [0, 0.05, -0.003] }, 0.008);
    s.box(w * 6, 0.022, 0.034, GOLD, { p: [0, 0.045, 0] });
    s.rod(0.012, 0.1, LEATHER, { p: [0, -0.01, 0] });
    s.ball(0.02, GOLD, { p: [0, -0.07, 0] });
  });
}

/* ── 기물별 조형 ───────────────────────────────────── */
type Build = (h: House, p: Record<Joint, Sculpt>) => { hands: { L: V3; R: V3 }; top: number; headY?: number; shoulder?: V3 };

const BUILD: Record<PieceType, Build> = {
  lord(h, { body, head, armL, armR }) {
    body.turn([[0.27, 0.17], [0.25, 0.3], [0.17, 0.6], [0.165, 0.78], [0.12, 0.88], [0.05, 0.9]], h.cloth, { fold: 0.07, folds: 12 });
    // 앞섶과 금실 자락
    body.turn([[0.283, 0.17], [0.262, 0.3], [0.18, 0.6], [0.172, 0.78]], IVORY, { from: Math.PI - 0.3, arc: 0.6, seg: 8 });
    body.turn([[0.3, 0.17], [0.295, 0.205]], GOLD, { fold: 0.05, folds: 12 });
    // 망토
    body.turn([[0.34, 0.175], [0.32, 0.3], [0.23, 0.66], [0.2, 0.86], [0.1, 0.93]], h.deep, { from: -1.35, arc: 2.7, fold: 0.06, folds: 9 });
    body.turn([[0.352, 0.175], [0.345, 0.225]], GOLD, { from: -1.35, arc: 2.7, fold: 0.05, folds: 9 });
    // 흰 담비 깃
    body.ring(0.145, 0.052, IVORY, { p: [0, 0.875, 0], r: [Math.PI / 2, 0, 0], s: [1.15, 1, 1] });
    for (let i = 0; i < 12; i++) { const a = i * 0.52; body.ball(0.011, INK, { p: [Math.sin(a) * 0.185, 0.905, Math.cos(a) * 0.17], s: [1, 1.6, 1] }); }
    body.ring(0.09, 0.012, GOLD, { p: [0, 0.76, -0.13], r: [0.2, 0, 0] });
    face(head);
    head.turn([[0.128, 0.05], [0.134, 0.1], [0.142, 0.17]], GOLD, { seg: 32 });
    head.ring(0.13, 0.013, GOLD, { p: [0, 0.06, 0], r: [Math.PI / 2, 0, 0] });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2, big = i % 2 === 0;
      head.cone(0.034, big ? 0.13 : 0.08, GOLD, { p: [Math.sin(a) * 0.142, big ? 0.225 : 0.2, Math.cos(a) * 0.142] }, 6);
      if (big) head.ball(0.019, GOLD, { p: [Math.sin(a) * 0.142, 0.3, Math.cos(a) * 0.142] });
      head.ball(0.017, i % 2 ? finish(0xb01828, 0.12) : finish(0xe8dcc0, 0.15), { p: [Math.sin(a) * 0.145, 0.115, Math.cos(a) * 0.145] });
    }
    head.ball(0.12, h.cloth, { p: [0, 0.13, 0], s: [1, 0.8, 1] });
    arm(armR, [0.1, -0.13, -0.03], [0.13, -0.1, -0.2], h.cloth, 0.05);
    armR.within({ p: [0.13, -0.1, -0.2], r: [-0.12, 0, -0.08] }, () => {
      armR.rod(0.014, 0.74, GOLD, { p: [0, 0.05, 0] });
      armR.ball(0.045, finish(0xa01424, 0.1), { p: [0, 0.46, 0] });
      armR.ring(0.05, 0.009, GOLD, { p: [0, 0.46, 0] }); armR.ring(0.05, 0.009, GOLD, { p: [0, 0.46, 0], r: [0, Math.PI / 2, 0] });
      armR.cone(0.02, 0.06, GOLD, { p: [0, 0.54, 0] });
    });
    arm(armL, [-0.1, -0.15, -0.02], [-0.06, -0.24, -0.15], h.cloth, 0.05);
    return { hands: { L: [-0.06, -0.24, -0.15], R: [0.13, -0.1, -0.2] }, top: 1.35 };
  },

  paladin(h, { body, head, armL, armR }) {
    body.turn([[0.25, 0.17], [0.235, 0.28], [0.17, 0.5]], h.cloth, { fold: 0.06, folds: 10 });
    for (let i = 0; i < 3; i++) body.turn([[0.225 - i * 0.022, 0.4 + i * 0.055], [0.19 - i * 0.012, 0.475 + i * 0.05]], i % 2 ? IRON : STEEL, { seg: 28 });
    body.turn([[0.155, 0.52], [0.195, 0.68], [0.19, 0.8], [0.1, 0.89], [0.05, 0.9]], STEEL, { seg: 36, place: { s: [1, 1, 0.86] } });
    body.box(0.026, 0.2, 0.02, GOLD, { p: [0, 0.71, -0.168] }); body.box(0.12, 0.026, 0.02, GOLD, { p: [0, 0.745, -0.168] });
    body.ring(0.165, 0.016, GOLD, { p: [0, 0.525, 0], r: [Math.PI / 2, 0, 0] });
    body.turn([[0.27, 0.2], [0.24, 0.5], [0.18, 0.84]], h.cloth, { from: -0.95, arc: 1.9, fold: 0.07, folds: 8 });
    // 투구
    head.turn([[0.115, -0.13], [0.135, -0.08], [0.14, 0.04], [0.11, 0.13], [0.05, 0.175], [0, 0.18]], STEEL, { seg: 32 });
    head.box(0.19, 0.022, 0.05, INK, { p: [0, 0.015, -0.122] }); head.box(0.02, 0.14, 0.05, INK, { p: [0, -0.03, -0.122] });
    head.box(0.022, 0.2, 0.016, GOLD, { p: [0, 0.1, -0.128], r: [0.55, 0, 0] });
    head.ring(0.138, 0.01, GOLD, { p: [0, 0.055, 0], r: [Math.PI / 2, 0, 0] });
    for (let i = 0; i < 9; i++) head.ball(0.045 - i * 0.002, i % 2 ? h.cloth : h.trim, { p: [0, 0.225 - Math.max(0, i - 3) ** 1.7 * 0.018, -0.06 + i * 0.034], s: [0.55, 1.2, 0.9] });
    arm(armR, [0.09, -0.15, -0.02], [0.13, -0.12, -0.19], STEEL, 0.05, IRON);
    armR.ball(0.075, STEEL, { p: [0.005, 0.01, 0], s: [1, 0.75, 1.05] }); armR.ring(0.07, 0.009, GOLD, { p: [0.02, -0.005, 0], r: [1.4, 0.3, 0] });
    sword(armR, [0.13, -0.1, -0.2], [-0.25, 0.4, -0.14], 0.56, 0.026);
    arm(armL, [-0.09, -0.15, -0.03], [-0.06, -0.2, -0.17], STEEL, 0.05, IRON);
    armL.ball(0.075, STEEL, { p: [-0.005, 0.01, 0], s: [1, 0.75, 1.05] });
    const sh = new T.Shape();
    sh.moveTo(0, 0.2); sh.quadraticCurveTo(0.09, 0.17, 0.16, 0.17); sh.lineTo(0.16, -0.02); sh.quadraticCurveTo(0.14, -0.2, 0, -0.29); sh.quadraticCurveTo(-0.14, -0.2, -0.16, -0.02); sh.lineTo(-0.16, 0.17); sh.quadraticCurveTo(-0.09, 0.17, 0, 0.2);
    armL.within({ p: [-0.08, -0.19, -0.23], r: [0.06, 0.35, 0] }, () => {
      armL.plate(sh, 0.02, GOLD, { s: [1.09, 1.09, 1] }, 0.01);
      armL.plate(sh, 0.02, h.enamel, { p: [0, 0, -0.016] }, 0.008);
      armL.box(0.036, 0.36, 0.02, GOLD, { p: [0, -0.03, -0.03] }); armL.box(0.23, 0.036, 0.02, GOLD, { p: [0, 0.04, -0.03] });
      armL.ball(0.03, GOLD, { p: [0, 0.04, -0.04] });
    });
    return { hands: { L: [-0.06, -0.2, -0.17], R: [0.13, -0.12, -0.19] }, top: 1.28 };
  },

  assassin(h, { body, head, armL, armR }) {
    const black = finish(0x1c1a22, 0.88);
    body.turn([[0.2, 0.17], [0.15, 0.34], [0.115, 0.56], [0.14, 0.76], [0.08, 0.87], [0.04, 0.9]], black, { fold: 0.12, folds: 9 });
    body.turn([[0.31, 0.19], [0.22, 0.42], [0.165, 0.72], [0.1, 0.9]], black, { from: -1.1, arc: 2.2, fold: 0.14, folds: 7 });
    body.turn([[0.322, 0.19], [0.305, 0.225]], h.cloth, { from: -1.1, arc: 2.2, fold: 0.14, folds: 7 });
    body.box(0.3, 0.035, 0.018, LEATHER, { p: [0, 0.69, -0.128], r: [0.1, 0, 0.75] });
    for (let i = -1; i < 2; i++) body.plate(blade(0.075, 0.01), 0.004, STEEL, { p: [i * 0.055, 0.7 + i * 0.05, -0.148], r: [0, 0, Math.PI] }, 0.003);
    body.ring(0.118, 0.018, h.cloth, { p: [0, 0.56, 0], r: [Math.PI / 2, 0, 0] });
    // 목도리 자락이 뒤로 날린다
    body.ring(0.095, 0.042, h.cloth, { p: [0, 0.87, 0], r: [Math.PI / 2, 0, 0] });
    for (const [x, d] of [[0.03, 0], [-0.05, 0.05]]) body.tube([[x, 0.87, 0.08], [x + 0.04, 0.84, 0.2], [x - 0.02, 0.8 - d, 0.32], [x + 0.06, 0.8 - d, 0.42]], 0.024, h.cloth);
    face(head, { mask: finish(0x201d27, 0.4), eye: finish(0xf4e8c8, 0.3) });
    head.turn([[0.155, -0.12], [0.158, 0.02], [0.13, 0.13], [0.06, 0.21], [0, 0.26]], black, { from: -2.3, arc: 4.6, seg: 30, place: { r: [0.1, 0, 0] } });
    head.turn([[0.162, -0.12], [0.166, 0.02], [0.137, 0.135]], h.cloth, { from: 2.2, arc: 0.12, seg: 2 });
    head.turn([[0.162, -0.12], [0.166, 0.02], [0.137, 0.135]], h.cloth, { from: -2.32, arc: 0.12, seg: 2 });
    for (const [s, x] of [[armR, 1], [armL, -1]] as const) {
      arm(s, [x * 0.12, -0.1, 0.02], [x * 0.21, -0.2, -0.12], black, 0.038, LEATHER);
      s.within({ p: [x * 0.21, -0.2, -0.13], r: [-1.75, x * -0.35, 0] }, () => {
        s.plate(blade(0.33, 0.021), 0.005, STEEL, { p: [0, 0.03, 0] }, 0.006);
        s.box(0.085, 0.016, 0.022, GOLD_OLD, { p: [0, 0.025, 0] }); s.rod(0.012, 0.09, LEATHER, { p: [0, -0.03, 0] });
      });
    }
    return { hands: { L: [-0.21, -0.2, -0.12], R: [0.21, -0.2, -0.12] }, top: 1.24, headY: 0.98 };
  },

  spy(h, { body, head, armL, armR }) {
    body.turn([[0.28, 0.17], [0.25, 0.32], [0.18, 0.62], [0.17, 0.8], [0.09, 0.89], [0.04, 0.9]], h.deep, { fold: 0.09, folds: 10 });
    body.turn([[0.29, 0.17], [0.262, 0.32], [0.19, 0.62], [0.18, 0.8]], h.cloth, { from: Math.PI - 0.24, arc: 0.48, seg: 6 });
    for (let i = 0; i < 5; i++) body.ball(0.013, GOLD, { p: [0, 0.36 + i * 0.1, -0.262 + i * 0.021] });
    body.turn([[0.2, 0.78], [0.17, 0.9], [0.185, 0.98]], h.cloth, { from: -2.2, arc: 4.4, seg: 30 });
    face(head, { mask: IVORY });
    // 베네치아 가면의 긴 코
    head.cone(0.045, 0.2, GOLD, { p: [0, -0.02, -0.19], r: [-1.85, 0, 0] }, 10);
    head.ring(0.045, 0.011, GOLD, { p: [-0.05, 0.02, -0.112] }); head.ring(0.045, 0.011, GOLD, { p: [0.05, 0.02, -0.112] });
    head.within({ p: [0, 0.075, 0], r: [-0.08, 0, 0.12] }, () => {
      head.turn([[0.12, 0.02], [0.3, 0.0], [0.315, 0.012], [0.3, 0.022], [0.13, 0.05]], INK, { seg: 40 });
      head.turn([[0.13, 0.02], [0.12, 0.13], [0.1, 0.175], [0, 0.17]], INK, { seg: 30 });
      head.ring(0.127, 0.02, h.cloth, { p: [0, 0.05, 0], r: [Math.PI / 2, 0, 0] });
      head.tube([[0.12, 0.06, 0.02], [0.2, 0.17, 0.09], [0.2, 0.26, 0.2], [0.13, 0.27, 0.32]], 0.021, h.trim);
      head.tube([[0.12, 0.06, 0.02], [0.22, 0.15, 0.1], [0.24, 0.21, 0.21], [0.2, 0.2, 0.3]], 0.015, h.trim);
    });
    arm(armR, [0.09, -0.16, 0.02], [0.05, -0.24, -0.14], h.deep, 0.046, LEATHER);
    armR.within({ p: [0.05, -0.24, -0.15], r: [-1.2, 0.2, 0] }, () => { armR.plate(blade(0.22, 0.014), 0.004, STEEL, {}, 0.004); armR.box(0.06, 0.013, 0.02, GOLD, {}); });
    arm(armL, [-0.12, -0.12, -0.02], [-0.14, -0.05, -0.19], h.deep, 0.046, LEATHER);
    armL.within({ p: [-0.14, 0, -0.22], r: [-0.35, 0.3, 0.12] }, () => { armL.box(0.17, 0.12, 0.012, IVORY); armL.rod(0.026, 0.014, finish(0xa01420, 0.35), { p: [0, 0, -0.01], r: [Math.PI / 2, 0, 0] }); });
    return { hands: { L: [-0.14, -0.05, -0.19], R: [0.05, -0.24, -0.14] }, top: 1.3 };
  },

  archer(h, { body, head, armL, armR }) {
    body.turn([[0.21, 0.17], [0.19, 0.3], [0.13, 0.55], [0.155, 0.76], [0.08, 0.88], [0.04, 0.9]], h.cloth, { fold: 0.09, folds: 9 });
    body.turn([[0.142, 0.52], [0.165, 0.66], [0.17, 0.79]], LEATHER, { seg: 26 });
    body.ring(0.138, 0.02, LEATHER, { p: [0, 0.545, 0], r: [Math.PI / 2, 0, 0] }); body.box(0.05, 0.045, 0.02, GOLD, { p: [0, 0.545, -0.15] });
    body.turn([[0.24, 0.5], [0.2, 0.7], [0.12, 0.9]], h.deep, { from: -1.3, arc: 2.6, fold: 0.1, folds: 7 });
    body.within({ p: [0.09, 0.76, 0.2], r: [0.12, 0, -0.42] }, () => {
      body.rod(0.05, 0.34, LEATHER, {}, 0.058); body.ring(0.056, 0.009, GOLD, { p: [0, 0.165, 0], r: [Math.PI / 2, 0, 0] });
      for (const [x, z] of [[0, 0.02], [0.026, -0.015], [-0.026, -0.012]]) {
        body.rod(0.006, 0.16, WOOD, { p: [x, 0.22, z] });
        body.box(0.036, 0.07, 0.003, h.trim, { p: [x, 0.285, z] }); body.box(0.003, 0.07, 0.036, h.trim, { p: [x, 0.285, z] });
      }
    });
    face(head);
    head.turn([[0.165, -0.13], [0.16, 0], [0.135, 0.1], [0.07, 0.2], [0, 0.3]], h.cloth, { from: -2.45, arc: 4.9, seg: 30, place: { r: [0.35, 0, 0], p: [0, 0.0, 0.02] } });
    head.tube([[0.1, 0.12, 0.04], [0.17, 0.2, 0.12], [0.15, 0.24, 0.25]], 0.014, IVORY);
    // 활: 왼손에 세워 들었다
    arm(armL, [-0.11, -0.05, -0.1], [-0.12, -0.02, -0.27], h.cloth, 0.042, LEATHER);
    armL.within({ p: [-0.12, -0.02, -0.28], r: [0, 0.25, 0.1] }, () => {
      armL.tube([[0, 0.44, 0.12], [0, 0.4, 0.075], [0, 0.25, 0.0], [0, 0.08, 0.01], [0, 0, 0.0], [0, -0.08, 0.01], [0, -0.25, 0.0], [0, -0.4, 0.075], [0, -0.44, 0.12]], 0.017, WOOD, 40);
      armL.rod(0.022, 0.12, LEATHER);
      for (const y of [-0.41, 0.41]) armL.ball(0.021, GOLD, { p: [0, y, 0.09] });
      armL.rod(0.0035, 0.84, IVORY, { p: [0, 0, 0.105] });
    });
    arm(armR, [0.12, -0.12, 0.02], [0.05, -0.16, -0.16], h.cloth, 0.042, LEATHER);
    armR.within({ p: [0.05, -0.16, -0.17], r: [-1.3, 0.35, 0] }, () => { armR.rod(0.007, 0.42, WOOD, { p: [0, 0.08, 0] }); armR.cone(0.018, 0.05, STEEL, { p: [0, 0.31, 0] }, 6); });
    return { hands: { L: [-0.12, -0.02, -0.27], R: [0.05, -0.16, -0.16] }, top: 1.28 };
  },

  priest(h, { body, head, armL, armR }) {
    const white = finish(0xd9ceb2, 0.86);
    body.turn([[0.27, 0.17], [0.245, 0.3], [0.17, 0.64], [0.165, 0.8], [0.09, 0.89], [0.04, 0.9]], white, { fold: 0.09, folds: 13 });
    body.turn([[0.29, 0.17], [0.285, 0.215]], GOLD, { fold: 0.08, folds: 13 });
    // 영대
    for (const x of [-1, 1]) {
      body.turn([[0.288, 0.23], [0.257, 0.32], [0.183, 0.64], [0.178, 0.82]], h.cloth, { from: Math.PI + x * 0.34 - 0.13, arc: 0.26, seg: 4 });
      body.box(0.045, 0.012, 0.01, GOLD, { p: [x * 0.09, 0.3, -0.262], r: [0.2, 0, 0] });
    }
    body.turn([[0.225, 0.62], [0.2, 0.78], [0.1, 0.9]], h.cloth, { fold: 0.03, folds: 13 }); body.ring(0.225, 0.011, GOLD, { p: [0, 0.625, 0], r: [Math.PI / 2, 0, 0] });
    face(head);
    const m = new T.Shape(); m.moveTo(-0.13, 0); m.lineTo(-0.145, 0.13); m.quadraticCurveTo(-0.1, 0.27, 0, 0.35); m.quadraticCurveTo(0.1, 0.27, 0.145, 0.13); m.lineTo(0.13, 0); m.closePath();
    head.plate(m, 0.03, white, { p: [0, 0.06, -0.1], r: [0.14, 0, 0] }); head.plate(m, 0.03, white, { p: [0, 0.06, 0.07], r: [-0.14, 0, 0] });
    head.turn([[0.128, 0.05], [0.137, 0.17]], h.cloth, { seg: 28 }); head.ring(0.132, 0.013, GOLD, { p: [0, 0.07, 0], r: [Math.PI / 2, 0, 0] });
    for (const z of [-0.09, 0.105]) { head.box(0.024, 0.19, 0.012, GOLD, { p: [0, 0.22, z], r: [z < 0 ? 0.14 : -0.14, 0, 0] }); head.box(0.12, 0.024, 0.012, GOLD, { p: [0, 0.25, z], r: [z < 0 ? 0.14 : -0.14, 0, 0] }); }
    arm(armR, [0.1, -0.13, -0.03], [0.12, -0.08, -0.21], white, 0.055);
    armR.within({ p: [0.12, -0.08, -0.21] }, () => {
      armR.rod(0.014, 1.12, WOOD, { p: [0, -0.05, 0] });
      armR.ring(0.095, 0.013, GOLD, { p: [0, 0.6, 0] });
      armR.box(0.02, 0.3, 0.02, GOLD, { p: [0, 0.6, 0] }); armR.box(0.2, 0.02, 0.02, GOLD, { p: [0, 0.6, 0] });
      armR.ball(0.024, GOLD, { p: [0, 0.6, 0] });
    });
    arm(armL, [-0.1, -0.13, -0.03], [-0.03, -0.14, -0.2], white, 0.055);
    armL.box(0.13, 0.17, 0.045, h.deep, { p: [-0.03, -0.12, -0.25], r: [0.25, 0.2, 0] }); armL.box(0.02, 0.1, 0.05, GOLD, { p: [-0.032, -0.12, -0.255], r: [0.25, 0.2, 0] });
    return { hands: { L: [-0.03, -0.14, -0.2], R: [0.12, -0.08, -0.21] }, top: 1.42 };
  },

  serf(h, { body, head, armL, armR }) {
    const sack = finish(0x8c7350, 0.95), rag = finish(0x5f5138, 0.95);
    body.turn([[0.22, 0.17], [0.205, 0.28], [0.145, 0.5], [0.15, 0.64], [0.08, 0.74], [0.04, 0.76]], sack, { fold: 0.08, folds: 8 });
    body.ring(0.15, 0.016, STRAW, { p: [0, 0.49, 0], r: [Math.PI / 2, 0, 0] });
    body.turn([[0.225, 0.2], [0.21, 0.29], [0.155, 0.48]], h.cloth, { from: Math.PI - 0.5, arc: 1.0, seg: 8 });
    body.box(0.075, 0.07, 0.01, rag, { p: [0.1, 0.36, 0.165], r: [-0.2, 0.55, 0.2] });
    body.ring(0.09, 0.036, h.cloth, { p: [0, 0.735, 0], r: [Math.PI / 2, 0, 0] });
    face(head, { mask: finish(0xb08d62, 0.6), r: 0.112 });
    head.turn([[0.1, 0.075], [0.29, 0.02], [0.3, 0.03], [0.12, 0.115], [0.085, 0.19], [0, 0.205]], STRAW, { seg: 30, fold: 0.03, folds: 5 });
    head.ring(0.108, 0.014, h.cloth, { p: [0, 0.115, 0], r: [Math.PI / 2, 0, 0] });
    arm(armR, [0.09, -0.12, -0.03], [0.1, -0.1, -0.17], sack, 0.04, finish(0xb08d62, 0.6));
    armR.within({ p: [0.1, -0.1, -0.18], r: [-0.06, 0, -0.06] }, () => {
      armR.rod(0.013, 0.86, WOOD, { p: [0, 0.03, 0] });
      armR.ring(0.055, 0.009, IRON, { p: [0, 0.51, 0], r: [0, 0, Math.PI] }, Math.PI);
      for (const x of [-0.055, 0, 0.055]) armR.cone(0.01, 0.17, IRON, { p: [x, 0.59, 0] }, 6);
    });
    arm(armL, [-0.09, -0.14, 0], [-0.06, -0.25, -0.1], sack, 0.04, finish(0xb08d62, 0.6));
    return { hands: { L: [-0.06, -0.25, -0.1], R: [0.1, -0.1, -0.17] }, top: 1.1, headY: 0.86, shoulder: [0.15, 0.7, 0] };
  },
};

/** 징집된 농노: 투구와 방패, 창 */
const buildMilitia: Build = (h, p) => {
  const { body, head, armL, armR } = p;
  body.turn([[0.22, 0.17], [0.205, 0.28], [0.145, 0.5]], h.cloth, { fold: 0.08, folds: 8 });
  body.turn([[0.16, 0.46], [0.17, 0.62], [0.08, 0.74], [0.04, 0.76]], IRON, { seg: 26 });
  body.ring(0.15, 0.02, LEATHER, { p: [0, 0.48, 0], r: [Math.PI / 2, 0, 0] });
  face(head, { mask: finish(0xb08d62, 0.6), r: 0.112 });
  head.turn([[0.2, 0.045], [0.125, 0.065], [0.12, 0.13], [0.06, 0.19], [0, 0.2]], IRON, { seg: 30 }); head.ball(0.02, GOLD_OLD, { p: [0, 0.205, 0] });
  arm(armR, [0.09, -0.12, -0.03], [0.1, -0.1, -0.17], IRON, 0.04, LEATHER);
  armR.within({ p: [0.1, -0.1, -0.18], r: [-0.1, 0, -0.05] }, () => {
    armR.rod(0.014, 1.08, WOOD, { p: [0, 0.08, 0] }); armR.plate(blade(0.2, 0.03), 0.006, STEEL, { p: [0, 0.6, 0] }, 0.008); armR.box(0.07, 0.07, 0.004, h.cloth, { p: [0.04, 0.55, 0] });
  });
  arm(armL, [-0.09, -0.12, -0.02], [-0.08, -0.16, -0.15], IRON, 0.04, LEATHER);
  armL.within({ p: [-0.09, -0.16, -0.19], r: [Math.PI / 2, 0, 0.3] }, () => { armL.rod(0.14, 0.024, WOOD); armL.rod(0.115, 0.03, h.enamel); armL.ball(0.035, IRON, { p: [0, -0.012, 0], s: [1, 0.7, 1] }); armL.ring(0.138, 0.011, IRON, { r: [Math.PI / 2, 0, 0] }); });
  return { hands: { L: [-0.08, -0.16, -0.15], R: [0.1, -0.1, -0.17] }, top: 1.12, headY: 0.86, shoulder: [0.15, 0.7, 0] };
};

const moulds = new Map<string, Mould>();
function mould(type: PieceType, f: Faction, militia: boolean): Mould {
  const key = `${type}/${f}/${militia}`;
  let m = moulds.get(key);
  if (m) return m;
  const h = HOUSE[f];
  const s = { base: new Sculpt(), body: new Sculpt(), head: new Sculpt(), armL: new Sculpt(), armR: new Sculpt() };
  const o = (militia ? buildMilitia : BUILD[type])(h, s);
  const [sx, sy, sz] = o.shoulder ?? SHOULDER;
  m = {
    parts: { base: pedestal(h, type === 'serf'), body: s.body.done(), head: s.head.done(), armL: s.armL.done(), armR: s.armR.done() },
    pivot: { base: [0, 0, 0], body: [0, 0, 0], head: [0, o.headY ?? HEAD_Y, 0], armL: [-sx, sy, sz], armR: [sx, sy, sz] },
    hands: o.hands, top: o.top,
  };
  moulds.set(key, m);
  return m;
}

/* ── 받침의 문양 ───────────────────────────────────── */
let badgeMat: T.MeshStandardMaterial | null = null;
const badgeGeo = new Map<string, T.BufferGeometry>();
const BADGES = ['lord', 'paladin', 'assassin', 'spy', 'archer', 'priest', 'serf', 'militia'] as const;
function badge(type: PieceType, militia: boolean): T.Mesh {
  if (!badgeMat) {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
    const x = c.getContext('2d')!;
    BADGES.forEach((g, i) => {
      const cx = (i % 4) * 256 + 128, cy = Math.floor(i / 4) * 256 + 128;
      x.fillStyle = '#17130f'; x.beginPath(); x.arc(cx, cy, 124, 0, 7); x.fill();
      x.strokeStyle = '#e2bd62'; x.lineWidth = 12; x.beginPath(); x.arc(cx, cy, 114, 0, 7); x.stroke();
      x.fillStyle = '#f7e2a4'; drawGlyph(x, g, cx, cy, 146);
    });
    const map = new T.CanvasTexture(c); map.colorSpace = T.SRGBColorSpace; map.anisotropy = 8;
    badgeMat = new T.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.4, roughness: 0.95, metalness: 0, envMapIntensity: 0.3, alphaTest: 0.5 });
  }
  const g = pieceGlyph(type, militia);
  let geo = badgeGeo.get(g);
  if (!geo) {
    const i = BADGES.indexOf(g as (typeof BADGES)[number]);
    const u = (i % 4) / 4, v = 1 - Math.floor(i / 4) / 2;
    const quads: number[] = [], uvs: number[] = [], normals: number[] = [];
    // 앞뒤 어느 쪽에서 봐도 읽히게 두 장을 붙인다
    for (const yaw of [0, Math.PI]) {
      const m = new T.Matrix4().makeRotationY(yaw).multiply(new T.Matrix4().makeTranslation(0, 0.118, 0.352)).multiply(new T.Matrix4().makeRotationX(-0.72));
      const n = new T.Vector3(0, 0, 1).transformDirection(m);
      for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
        quads.push(...new T.Vector3(x * 0.122, y * 0.122, 0).applyMatrix4(m).toArray());
        uvs.push(u + ((x + 1) / 2) / 4, v - (1 - (y + 1) / 2) / 2);
        normals.push(n.x, n.y, n.z);
      }
    }
    geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(quads, 3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('normal', new T.Float32BufferAttribute(normals, 3));
    badgeGeo.set(g, geo);
  }
  return new T.Mesh(geo, badgeMat);
}

/* ── 무대에 서는 인형 하나 ──────────────────────────── */
export class Puppet {
  readonly root = new T.Group();
  /** 받침 위의 몸. 넘어지거나 휘청일 때 이것만 움직인다. */
  readonly doll = new T.Group();
  readonly joint = {} as Record<Joint, T.Mesh>;
  readonly paint: Paint = paint();
  private seal: T.Mesh;
  hands!: { L: V3; R: V3 };
  top = 1.3;

  constructor(public id: string, public type: PieceType, public faction: Faction, public militia = false) {
    for (const j of JOINTS) {
      const mesh = (this.joint[j] = new T.Mesh(undefined, this.paint));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      (j === 'base' ? this.root : this.doll).add(mesh);
      mesh.userData.piece = id;
    }
    this.root.add(this.doll);
    this.seal = badge(type, militia);
    this.root.add(this.seal);
    this.dress(faction, militia);
  }
  /** 옷을 갈아입힌다: 매수와 징집 */
  dress(f: Faction, militia = this.militia) {
    this.faction = f;
    this.militia = militia;
    const m = mould(this.type, f, militia);
    for (const j of JOINTS) { this.joint[j].geometry = m.parts[j]; this.joint[j].position.set(...m.pivot[j]); this.joint[j].rotation.set(0, 0, 0); }
    this.hands = m.hands;
    this.top = m.top;
    this.seal.geometry = badge(this.type, militia).geometry;
    this.root.rotation.y = f === 'blue' ? 0 : Math.PI;
  }
  /** 실이 달리는 자리 (몸 기준) */
  anchors(): T.Vector3[] {
    const a = (j: Joint, v: V3) => new T.Vector3(...v).applyEuler(this.joint[j].rotation).add(this.joint[j].position);
    return [a('head', [0, 0.16, 0]), a('armL', this.hands.L), a('armR', this.hands.R)];
  }
  pose(p: Partial<Record<'body' | 'head' | 'armL' | 'armR', V3>>, k = 1) {
    for (const [j, r] of Object.entries(p)) this.joint[j as Joint].rotation.set(r[0] * k, r[1] * k, r[2] * k);
  }
  rim(color: number, power = 1) { this.paint.fx.uRim.value.setHex(color).multiplyScalar(power); }
  dispose() { this.root.removeFromParent(); this.paint.dispose(); }
}
