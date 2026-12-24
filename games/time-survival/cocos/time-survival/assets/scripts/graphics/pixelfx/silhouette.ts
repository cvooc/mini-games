/** Optional pixel-bridge silhouette (docs/21 §5.2). Builds a cached 16x16 white silhouette per query_id, preserving source alpha. */
import type { GfxImage, PixelBridge, PixelImageData } from '../contract';
import type { AtlasIndex } from '../atlas';

export const SILHOUETTE_TILE_SIZE = 16;
export const SILHOUETTE_BYTES = SILHOUETTE_TILE_SIZE * SILHOUETTE_TILE_SIZE * 4; // 1024 B per cached silhouette
export const SILHOUETTE_CACHE_CAP = 64; // 64 KiB worst case

export type SilhouetteStatus = 'ready' | 'missing' | 'failed';
export interface SilhouetteStats { readonly status: SilhouetteStatus; readonly entries: number; readonly bytes: number }
export interface SilhouetteCache {
  readonly status: SilhouetteStatus;
  readonly stats: SilhouetteStats;
  /** Returns a 16x16 white silhouette image uploaded to the bridge scratch (or null → fallback pulse). */
  getImage(queryId: string, tilePixels: Uint8ClampedArray | null | undefined): GfxImage | null;
  clear(): void;
}

/** White RGB, original alpha, from a 16x16 RGBA tile. */
export function buildWhiteSilhouettePixels(source: Uint8ClampedArray): Uint8ClampedArray {
  if (source.length < SILHOUETTE_BYTES) throw new RangeError('silhouette needs a 16x16 RGBA tile (' + SILHOUETTE_BYTES + ' bytes)');
  const out = new Uint8ClampedArray(SILHOUETTE_BYTES);
  for (let i = 0; i < SILHOUETTE_TILE_SIZE * SILHOUETTE_TILE_SIZE; i++) {
    const o = i * 4;
    out[o] = 255; out[o + 1] = 255; out[o + 2] = 255; out[o + 3] = source[o + 3] ?? 0;
  }
  return out;
}

export function createSilhouetteCache(bridge: PixelBridge | null | undefined): SilhouetteCache {
  let status: SilhouetteStatus = !bridge ? 'missing' : bridge.surface ? 'ready' : 'missing';
  const cache = new Map<string, PixelImageData>();
  const clear = (): void => { cache.clear(); };
  const fail = (): void => { status = 'failed'; cache.clear(); };
  const stats = (): SilhouetteStats => ({ status, entries: cache.size, bytes: cache.size * SILHOUETTE_BYTES });
  return {
    get status() { return status; },
    get stats() { return stats(); },
    clear,
    getImage(queryId, tilePixels) {
      if (status !== 'ready' || !bridge || !bridge.surface) return null;
      if (!tilePixels || tilePixels.length < SILHOUETTE_BYTES) return null;
      let img = cache.get(queryId);
      if (img) {
        cache.delete(queryId);
        cache.set(queryId, img);
      } else {
        try {
          img = bridge.createImageData(SILHOUETTE_TILE_SIZE, SILHOUETTE_TILE_SIZE);
          if (!img || !img.data || img.data.length !== SILHOUETTE_BYTES) throw new Error('createImageData returned wrong size');
        } catch { fail(); return null; }
        const white = buildWhiteSilhouettePixels(tilePixels);
        img.data.set(white);
        cache.set(queryId, img);
        if (cache.size > SILHOUETTE_CACHE_CAP) {
          const oldest = cache.keys().next();
          if (!oldest.done) cache.delete(oldest.value);
        }
      }
      try {
        bridge.putImageData(img, 0, 0);
      } catch { fail(); return null; }
      return bridge.surface;
    },
  };
}

/** Reads one 16x16 tile from the bridge's source image (atlas). Bridge getImageData failures only disable the silhouette. */
export function readTilePixels(bridge: PixelBridge | null | undefined, index: AtlasIndex, queryId: string): Uint8ClampedArray | null {
  if (!bridge) return null;
  const rect = index.sprites.get(queryId);
  if (!rect) return null;
  try {
    const img = bridge.getImageData(rect.x, rect.y, rect.w, rect.h);
    if (!img || img.width !== rect.w || img.height !== rect.h || img.data.length !== SILHOUETTE_BYTES) return null;
    return img.data;
  } catch { return null; }
}
