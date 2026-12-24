/** Builds Cocos SpriteFrames from the bundled runtime pixel atlas (index JSON + ImageAsset).
 * Only query_id -> rect lookups are used; row_id never appears here. */
import { ImageAsset, Rect, Size, SpriteFrame, Texture2D, Vec2 } from 'cc';

export interface NativeAtlasRect { x: number; y: number; w: number; h: number }
interface NativeAtlasIndex { sprites?: Record<string, NativeAtlasRect> }

export class NativeAtlas {
  private readonly frames = new Map<string, SpriteFrame>();
  private readonly missing = new Set<string>();
  readonly ready: boolean;
  readonly reason: string;
  private readonly texture: Texture2D | null = null;

  constructor(rawIndex: unknown, image: ImageAsset | null | undefined) {
    let index: NativeAtlasIndex | null = null;
    try {
      if (typeof rawIndex === 'string') index = JSON.parse(rawIndex) as NativeAtlasIndex;
      else if (rawIndex && typeof rawIndex === 'object') index = rawIndex as NativeAtlasIndex;
    } catch (_e) { index = null; }
    const sprites = index && index.sprites && typeof index.sprites === 'object' ? index.sprites : null;
    if (!sprites) { this.ready = false; this.reason = 'atlas index is empty'; return; }
    if (!image) { this.ready = false; this.reason = 'atlas image is missing'; return; }
    try {
      const texture = new Texture2D();
      texture.image = image;
      try { texture.setFilters(Texture2D.Filter.NEAREST, Texture2D.Filter.NEAREST); } catch (_e) { /* filter is best-effort */ }
      this.texture = texture;
      for (const key of Object.keys(sprites)) {
        const r = sprites[key];
        if (!r || !(r.w > 0) || !(r.h > 0)) continue;
        const sf = new SpriteFrame();
        sf.texture = texture;
        sf.rect = new Rect(r.x, r.y, r.w, r.h);
        sf.originalSize = new Size(r.w, r.h);
        sf.offset = new Vec2(0, 0);
        try { sf.packable = false; } catch (_e) { /* optional */ }
        this.frames.set(key, sf);
      }
      this.ready = this.frames.size > 0;
      this.reason = this.ready ? '' : 'atlas has no sprite rects';
    } catch (e) {
      this.ready = false;
      this.reason = e instanceof Error ? e.message : String(e);
    }
  }

  frame(queryId: string | null | undefined): SpriteFrame | null {
    if (!queryId) return null;
    const f = this.frames.get(queryId);
    if (!f) { this.missing.add(queryId); return null; }
    return f;
  }

  missingIds(): string[] { return Array.from(this.missing); }
  /** Every query_id currently backed by a SpriteFrame (used to build themed world recipes). */
  queryIds(): string[] { return Array.from(this.frames.keys()); }
  size(): number { return this.frames.size; }
}
