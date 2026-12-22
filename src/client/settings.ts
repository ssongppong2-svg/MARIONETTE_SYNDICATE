import type { Quality } from './stage/post.ts';
import type { CineLevel } from './stage/director.ts';

export interface Settings { sfx: number; music: number; shake: boolean; reduce: boolean; cine: CineLevel; quality: Quality; name: string }
const phone = () => matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600;
const base = (): Settings => ({
  sfx: 0.8, music: 0.45, shake: true, reduce: matchMedia('(prefers-reduced-motion: reduce)').matches, cine: 'full', quality: phone() ? 'medium' : 'high', name: '',
});

export function load<T>(key: string): T | null { try { return JSON.parse(localStorage.getItem(`ms.${key}`) ?? 'null') as T | null; } catch { return null; } }
export function save(key: string, v: unknown) { try { if (v === null) localStorage.removeItem(`ms.${key}`); else localStorage.setItem(`ms.${key}`, JSON.stringify(v)); } catch { /* 저장할 수 없는 곳에서는 이번에만 쓴다 */ } }

export const settings: Settings = { ...base(), ...(load<Partial<Settings>>('settings') ?? {}) };
const watchers = new Set<() => void>();
export const onSettings = (f: () => void) => { watchers.add(f); f(); };
export function change(p: Partial<Settings>) { Object.assign(settings, p); save('settings', settings); watchers.forEach((f) => f()); }
