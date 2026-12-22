/**
 * 조형 도구. 여러 도형을 색·거칠기·금속성을 담은 도형 하나로 합쳐,
 * 기물 하나를 관절 수만큼의 그리기로 끝낸다.
 */
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export interface Finish { color: number; rough: number; metal: number }
export const finish = (color: number, rough = 0.75, metal = 0): Finish => ({ color, rough, metal });

export const GOLD = finish(0xd9ab42, 0.22, 1);
export const GOLD_OLD = finish(0x9a7836, 0.42, 1);
export const STEEL = finish(0x9ea6b4, 0.24, 1);
export const IRON = finish(0x55585f, 0.45, 1);
export const WOOD = finish(0x6f4f2f, 0.7);
export const WOOD_DARK = finish(0x3a281a, 0.65);
export const PORCELAIN = finish(0xe9dfc8, 0.32);
export const INK = finish(0x0c0b0e, 0.6);
export const IVORY = finish(0xe2d8bd, 0.8);
export const LEATHER = finish(0x4a3120, 0.6);
export const STRAW = finish(0xc2a055, 0.9);

export interface House { cloth: Finish; deep: Finish; enamel: Finish; trim: Finish; glow: number }
export const HOUSE: Record<'blue' | 'red', House> = {
  blue: { cloth: finish(0x2f4f8f, 0.82), deep: finish(0x16264a, 0.85), enamel: finish(0x2c5aa8, 0.25, 0.2), trim: finish(0x8fb0e6, 0.6), glow: 0x7fa8f0 },
  red: { cloth: finish(0x96243a, 0.82), deep: finish(0x480e1b, 0.85), enamel: finish(0xb0243c, 0.25, 0.2), trim: finish(0xe79aa6, 0.6), glow: 0xf07088 },
};

type V3 = [number, number, number];
export interface Place { p?: V3; r?: V3; s?: V3 | number }

export class Sculpt {
  private parts: T.BufferGeometry[] = [];
  private stack: T.Matrix4[] = [new T.Matrix4()];

  /** 안쪽에서 더하는 도형을 모두 이만큼 옮긴다 */
  within(place: Place, fn: () => void) {
    this.stack.push(this.stack.at(-1)!.clone().multiply(matrix(place)));
    fn();
    this.stack.pop();
    return this;
  }
  add(geo: T.BufferGeometry, f: Finish, place: Place = {}) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.applyMatrix4(this.stack.at(-1)!.clone().multiply(matrix(place)));
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    const n = g.attributes.position.count;
    const c = new T.Color(f.color);
    const color = new Float32Array(n * 3), surf = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { color.set([c.r, c.g, c.b], i * 3); surf.set([f.rough, f.metal], i * 2); }
    g.setAttribute('color', new T.BufferAttribute(color, 3));
    g.setAttribute('surf', new T.BufferAttribute(surf, 2));
    this.parts.push(g);
    return this;
  }
  ball(r: number, f: Finish, place?: Place) { return this.add(new T.SphereGeometry(r, 20, 14), f, place); }
  box(w: number, h: number, d: number, f: Finish, place?: Place) { return this.add(new T.BoxGeometry(w, h, d), f, place); }
  rod(r: number, h: number, f: Finish, place?: Place, top = r) { return this.add(new T.CylinderGeometry(top, r, h, 14), f, place); }
  cone(r: number, h: number, f: Finish, place?: Place, seg = 16) { return this.add(new T.ConeGeometry(r, h, seg), f, place); }
  ring(r: number, tube: number, f: Finish, place?: Place, arc = Math.PI * 2) { return this.add(new T.TorusGeometry(r, tube, 8, r > 1 ? 128 : 32, arc), f, place); }
  limb(a: V3, b: V3, r: number, f: Finish, r2 = r) {
    const A = new T.Vector3(...a), B = new T.Vector3(...b);
    const g = new T.CylinderGeometry(r2, r, A.distanceTo(B), 10);
    const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), B.clone().sub(A).normalize());
    g.applyMatrix4(new T.Matrix4().compose(A.clone().add(B).multiplyScalar(0.5), q, new T.Vector3(1, 1, 1)));
    this.add(g, f);
    this.ball(r * 1.12, f, { p: a });
    return this.ball(r2 * 1.12, f, { p: b });
  }
  /** 돌림 조형. fold를 주면 아래로 갈수록 옷 주름이 잡힌다. */
  turn(profile: [number, number][], f: Finish, o: { fold?: number; folds?: number; from?: number; arc?: number; seg?: number; place?: Place } = {}) {
    const g = new T.LatheGeometry(profile.map(([x, y]) => new T.Vector2(x, y)), o.seg ?? 40, o.from ?? 0, o.arc ?? Math.PI * 2);
    if (o.fold) {
      const pos = g.attributes.position;
      const top = profile.at(-1)![1], bottom = profile[0][1];
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        const a = Math.atan2(x, z);
        const k = 1 + o.fold * ((top - y) / (top - bottom)) * (Math.cos(a * (o.folds ?? 11)) + 0.4 * Math.cos(a * 5 + 1));
        pos.setXYZ(i, x * k, y, z * k);
      }
      g.computeVertexNormals();
    }
    return this.add(g, f, o.place);
  }
  plate(shape: T.Shape, depth: number, f: Finish, place?: Place, bevel = 0.006) {
    return this.add(new T.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 14 }), f, place);
  }
  tube(points: V3[], r: number, f: Finish, seg = 24) {
    return this.add(new T.TubeGeometry(new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p))), seg, r, 7), f);
  }
  done(): T.BufferGeometry {
    const g = mergeGeometries(this.parts)!;
    this.parts.forEach((p) => p.dispose());
    this.parts = [];
    g.computeBoundingSphere();
    return g;
  }
}
function matrix({ p = [0, 0, 0], r = [0, 0, 0], s = 1 }: Place) {
  return new T.Matrix4().compose(new T.Vector3(...p), new T.Quaternion().setFromEuler(new T.Euler(...r)), typeof s === 'number' ? new T.Vector3(s, s, s) : new T.Vector3(...s));
}

/* ── 칠 ──────────────────────────────────────────── */
export interface PaintUniforms { uRim: { value: T.Color }; uRimPower: { value: number }; uFade: { value: number }; uFadeColor: { value: T.Color } }
export type Paint = T.MeshStandardMaterial & { fx: PaintUniforms };

/** 꼭짓점 색을 쓰는 재질. 결 무늬, 가장자리 빛, 연기처럼 사라지는 효과가 들어 있다. */
export function paint(): Paint {
  const m = new T.MeshStandardMaterial({ vertexColors: true, envMapIntensity: 1 }) as Paint;
  m.fx = { uRim: { value: new T.Color(0) }, uRimPower: { value: 2.6 }, uFade: { value: 0 }, uFadeColor: { value: new T.Color(0x6a4a90) } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, m.fx);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 surf; varying vec2 vSurf; varying vec3 vObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf = surf; vObj = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vSurf; varying vec3 vObj;
        uniform vec3 uRim; uniform float uRimPower; uniform float uFade; uniform vec3 uFadeColor;
        float hash3(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float noise3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
          return mix(mix(mix(hash3(i), hash3(i+vec3(1,0,0)), f.x), mix(hash3(i+vec3(0,1,0)), hash3(i+vec3(1,1,0)), f.x), f.y),
                     mix(mix(hash3(i+vec3(0,0,1)), hash3(i+vec3(1,0,1)), f.x), mix(hash3(i+vec3(0,1,1)), hash3(i+vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float grain = noise3(vObj * vec3(26., 9., 26.)) * .6 + noise3(vObj * 70.) * .4;
        diffuseColor.rgb *= mix(.8 + grain * .4, .96 + grain * .08, vSurf.y);
        float veil = noise3(vObj * 9.) * .7 + noise3(vObj * 31.) * .3;
        if (uFade > 0. && veil < uFade * 1.15) discard;`)
      .replace('float roughnessFactor = roughness;', 'float roughnessFactor = clamp(vSurf.x + (grain - .5) * mix(.16, .07, vSurf.y), .05, 1.);')
      .replace('float metalnessFactor = metalness;', 'float metalnessFactor = vSurf.y;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float edge = pow(1. - clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0., 1.), uRimPower);
        totalEmissiveRadiance += uRim * edge;
        if (uFade > 0.) totalEmissiveRadiance += uFadeColor * 5. * (1. - smoothstep(0., .1, veil - uFade * 1.15));`);
  };
  m.customProgramCacheKey = () => 'puppet';
  return m;
}
