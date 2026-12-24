/** Bounded offscreen-canvas LRU cache charged against docs/02 §8 budgets (counted w*h*4). */
import type { OffscreenFactory, OffscreenSurface } from './contract';
export const ATLAS_DECODED_MEMORY_BUDGET = 8 * 1024 * 1024;
export const OFFSCREEN_CACHE_MEMORY_BUDGET = 12 * 1024 * 1024;
export const OFFSCREEN_CACHE_ENTRY_BUDGET = 4 * 1024 * 1024;
export interface CacheEntry { readonly key: string; readonly surface: OffscreenSurface; readonly bytes: number; readonly width: number; readonly height: number }
export interface OffscreenCache {
  readonly totalBytes: number; readonly count: number; readonly budget: number; readonly singleBudget: number;
  get(key: string): OffscreenSurface | null; acquire(key: string, width: number, height: number): OffscreenSurface | null; clear(): void;
}
export function offscreenBytes(width: number, height: number): number { return Math.max(0, width) * Math.max(0, height) * 4; }
export function createOffscreenCache(factory: OffscreenFactory, budget = OFFSCREEN_CACHE_MEMORY_BUDGET, singleBudget = OFFSCREEN_CACHE_ENTRY_BUDGET): OffscreenCache {
  const map = new Map<string, CacheEntry>();
  let total = 0;
  const evict = (): void => { while (map.size > 0) { const first = map.keys().next(); if (first.done) break; const e = map.get(first.value); map.delete(first.value); if (e) total -= e.bytes; if (total <= budget) break; } };
  const api: OffscreenCache = {
    get totalBytes() { return total; }, get count() { return map.size; }, budget, singleBudget,
    get(key) { const e = map.get(key); if (!e) return null; map.delete(key); map.set(key, e); return e.surface; },
    acquire(key, width, height) {
      const existing = map.get(key);
      if (existing) { map.delete(key); map.set(key, existing); return existing.surface; }
      const bytes = offscreenBytes(width, height);
      if (!(width > 0) || !(height > 0) || bytes > singleBudget || bytes > budget) return null;
      while (total + bytes > budget && map.size > 0) { const first = map.keys().next(); if (first.done) break; const old = map.get(first.value); map.delete(first.value); if (old) total -= old.bytes; }
      if (total + bytes > budget) return null;
      const surface = factory(width, height);
      if (!surface) return null;
      map.set(key, { key, surface, bytes, width, height }); total += bytes; return surface;
    },
    clear() { map.clear(); total = 0; },
  };
  void evict;
  return api;
}
