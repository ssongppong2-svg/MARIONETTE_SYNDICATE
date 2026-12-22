/** 마지막 화면 처리: 빛 번짐, 색 보정, 초점 흐림, "피만 튀는" 탈색 */
import * as T from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

const Grade = {
  uniforms: {
    tDiffuse: { value: null as T.Texture | null }, uSize: { value: new T.Vector2(1, 1) }, uSeed: { value: 0 },
    uVignette: { value: 0.42 }, uGrain: { value: 0.035 }, uFocus: { value: new T.Vector2(0.5, 0.5) }, uBlur: { value: 0 },
    uDrain: { value: 0 }, uFlash: { value: new T.Vector4(1, 1, 1, 0) }, uSplit: { value: 0 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: /* glsl */ `
    varying vec2 vUv; uniform sampler2D tDiffuse; uniform vec2 uSize, uFocus; uniform vec4 uFlash;
    uniform float uSeed, uVignette, uGrain, uBlur, uDrain, uSplit;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uSeed) * 43758.5453); }
    vec3 tap(vec2 uv){ vec2 d = (uv - .5) * uSplit; return vec3(texture2D(tDiffuse, uv + d).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - d).b); }
    void main(){
      float asp = uSize.x / uSize.y;
      vec2 off = (vUv - uFocus) * vec2(asp, 1.);
      float soft = uBlur * smoothstep(.2, .85, length(off));
      vec3 c = tap(vUv);
      if (soft > .002) {
        float a = h(vUv * uSize) * 6.283, w = 1.;
        for (int i = 0; i < 14; i++) {
          a += 2.39996; float r = sqrt((float(i) + .5) / 14.) * soft * .016;
          c += tap(vUv + vec2(cos(a) / asp, sin(a)) * r); w += 1.;
        }
        c /= w;
      }
      float l = dot(c, vec3(.2126, .7152, .0722));
      // 붉은 것만 색을 남긴다
      float red = smoothstep(.08, .3, c.r - max(c.g, c.b) * 1.35);
      c = mix(c, mix(vec3(l) * vec3(.9, .93, 1.02), c * vec3(1.02, .8, .8), red), uDrain);
      // 어두운 곳은 자줏빛, 밝은 곳은 낡은 금빛
      c += vec3(.012, .004, .018) * (1. - smoothstep(0., .35, l));
      c *= mix(vec3(1.), vec3(1.035, 1.0, .95), smoothstep(.2, .9, l));
      c = mix(c, c * c * (3. - 2. * c), .22);
      vec2 q = vUv - .5; c *= 1. - uVignette * smoothstep(.12, .62, dot(q, q) * 1.6);
      c += (h(vUv * uSize + 7.) - .5) * uGrain;
      c = mix(c, uFlash.rgb, uFlash.a);
      gl_FragColor = vec4(c, 1.);
    }`,
};

export type Quality = 'low' | 'medium' | 'high';
export class Post {
  readonly composer: EffectComposer;
  readonly bloom: UnrealBloomPass;
  readonly grade: ShaderPass;
  constructor(private renderer: T.WebGLRenderer, scene: T.Scene, camera: T.Camera) {
    this.composer = new EffectComposer(renderer, new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: 4 }));
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new T.Vector2(4, 4), 0.42, 0.55, 0.92);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass(Grade);
    this.composer.addPass(this.grade);
  }
  get u() { return this.grade.uniforms as unknown as typeof Grade.uniforms; }
  quality(q: Quality) {
    this.bloom.enabled = q !== 'low';
    const samples = q === 'low' ? 0 : 4;
    for (const t of [this.composer.renderTarget1, this.composer.renderTarget2]) if (t.samples !== samples) { t.samples = samples; t.dispose(); }
  }
  resize(w: number, h: number) {
    const r = this.renderer.getPixelRatio();
    this.composer.setPixelRatio(r);
    this.composer.setSize(w, h);
    this.bloom.setSize((w * r) / 2, (h * r) / 2);
    this.u.uSize.value.set(w * r, h * r);
  }
  render() { this.u.uSeed.value = (this.u.uSeed.value + 1.37) % 97; this.composer.render(); }
}
