/** Adapter for the pinned MIT pixelfx runtime: pure arrays -> one shared RGBA ImageData -> Canvas2D drawImage. No DOM APIs, no per-instance RGBA buffers and no upstream edits. */
import { clamp01, type Ctx2D, type GfxImage, type PixelBridge, type PixelImageData } from '../contract';
import type { ThemeTokens } from '../theme/skin01';
import {
  UPSTREAM_CORE, UPSTREAM_FX_MAX_HEIGHT, UPSTREAM_FX_MAX_WIDTH, UPSTREAM_FX_SCRATCH_BYTES,
  getUpstreamFxMeta, getUpstreamFxModule, type UpstreamEffect, type UpstreamFrame, type UpstreamFxMeta,
} from './upstream';
import type { PixelFxId } from './whitelist';

/** The normal path needs a pixel surface big enough for the largest whitelisted frame and the three bridge methods. The old 16x16-only bridge keeps using the explicit recipe fallback. */
export function canUseUpstreamRenderer(bridge: PixelBridge | null | undefined): bridge is PixelBridge {
  if (!bridge || !bridge.surface) return false;
  return bridge.surface.width >= UPSTREAM_FX_MAX_WIDTH && bridge.surface.height >= UPSTREAM_FX_MAX_HEIGHT &&
    typeof bridge.createImageData === 'function' && typeof bridge.putImageData === 'function' && typeof bridge.getImageData === 'function';
}

const PALETTE_BY_THEME = new WeakMap<ThemeTokens, readonly string[]>();
/** Palette comes only from public semantic theme tokens; upstream receives it through its documented palette option. */
export function themeFxPalette(theme: ThemeTokens): readonly string[] {
  let palette = PALETTE_BY_THEME.get(theme);
  if (!palette) {
    const c = theme.colors;
    palette = Object.freeze([c.bgDeep, c.cinnabar, c.ember, c.warm, c.amber, c.paper, c.white]);
    PALETTE_BY_THEME.set(theme, palette);
  }
  return palette;
}

/** One upstream simulation. Its pure pixel frame is composed on demand; the adapter never caches extra RGBA copies per instance. */
export class UpstreamFxPlayer {
  readonly id: PixelFxId; readonly meta: UpstreamFxMeta;
  private readonly effect: UpstreamEffect; private readonly frame: UpstreamFrame;
  private lastAdvancedAge = 0; private stopped = false; private updateTicks = 0; private paintCount = 0;
  constructor(id: PixelFxId, seed: number, theme: ThemeTokens) {
    this.id = id; this.meta = getUpstreamFxMeta(id);
    const module = getUpstreamFxModule(id);
    this.frame = UPSTREAM_CORE.createFrame(this.meta.width, this.meta.height);
    this.effect = UPSTREAM_CORE.createFx(module, { x: this.meta.originX, y: this.meta.originY, seed: seed | 0, palette: themeFxPalette(theme) });
  }
  get age(): number { return this.lastAdvancedAge; }
  get t(): number { return this.effect.t; }
  get done(): boolean { return this.effect.done(); }
  get updates(): number { return this.updateTicks; }
  get paints(): number { return this.paintCount; }
  /** Tick-quantized simulation makes skipped frames bit-identical to incremental frames (upstream substeps internally). */
  advanceTo(age: number): boolean {
    if (!Number.isInteger(age) || age < 0) throw new RangeError('pixelfx age must be a non-negative integer tick');
    if (age < this.lastAdvancedAge) throw new RangeError('pixelfx age cannot go backwards');
    if (this.stopped || age === this.lastAdvancedAge) return false;
    while (this.lastAdvancedAge < age) { this.effect.update(1 / 60); this.lastAdvancedAge++; this.updateTicks++; }
    return true;
  }
  /** Stop-fade: no further simulation updates; the last composed frame is reused while the adapter fades it. */
  stop(): void { if (!this.stopped) { this.stopped = true; this.effect.stop(); } }
  get isStopped(): boolean { return this.stopped; }
  /** Compose back then front layers into the shared bridge scratch slice. Caller owns upload/draw. */
  renderInto(out: PixelImageData): void {
    if (out.width < this.meta.width || out.height < this.meta.height) throw new RangeError('pixelfx scratch is smaller than this frame');
    const slice = out.data.subarray(0, this.meta.width * this.meta.height * 4);
    if (slice.byteLength !== this.meta.width * this.meta.height * 4) throw new RangeError('pixelfx scratch RGBA slice is invalid');
    UPSTREAM_CORE.clearFrame(this.frame);
    this.effect.draw(this.frame, 'back');
    this.effect.draw(this.frame, 'front');
    UPSTREAM_CORE.composite(this.frame, slice, null, 1);
    this.paintCount++;
  }
}

export interface UpstreamRendererDiagnostics {
  readonly created: number; readonly framesComposed: number; readonly framesUploaded: number; readonly framesDrawn: number;
  readonly scratchBytes: number; readonly scratchWidth: number; readonly scratchHeight: number;
}
/** Owns exactly one max-size shared scratch (300x256 RGBA = 307,200 B) per bridge. */
export class UpstreamFxRenderer {
  readonly bridge: PixelBridge;
  private imageData: PixelImageData | null = null;
  private created = 0; private framesComposed = 0; private framesUploaded = 0; private framesDrawn = 0;
  constructor(bridge: PixelBridge) { this.bridge = bridge; }
  get diagnostics(): UpstreamRendererDiagnostics {
    return { created: this.created, framesComposed: this.framesComposed, framesUploaded: this.framesUploaded, framesDrawn: this.framesDrawn,
      scratchBytes: this.imageData ? this.imageData.data.byteLength : 0, scratchWidth: this.imageData ? this.imageData.width : 0, scratchHeight: this.imageData ? this.imageData.height : 0 };
  }
  private ensureScratch(): PixelImageData {
    if (this.imageData) return this.imageData;
    const image = this.bridge.createImageData(UPSTREAM_FX_MAX_WIDTH, UPSTREAM_FX_MAX_HEIGHT);
    if (!image || image.width !== UPSTREAM_FX_MAX_WIDTH || image.height !== UPSTREAM_FX_MAX_HEIGHT || !(image.data instanceof Uint8ClampedArray) || image.data.byteLength !== UPSTREAM_FX_SCRATCH_BYTES) {
      throw new Error('pixelfx pixel bridge returned an invalid RGBA scratch');
    }
    this.imageData = image;
    return image;
  }
  createPlayer(id: PixelFxId, seed: number, theme: ThemeTokens): UpstreamFxPlayer {
    const player = new UpstreamFxPlayer(id, seed, theme); this.created++; return player;
  }
  /** Upload one composed frame and draw it nearest-neighbour at an integer scale around the authored pixel origin. */
  render(ctx: Ctx2D, player: UpstreamFxPlayer, x: number, y: number, alpha = 1, scale = 1): void {
    if (!Number.isInteger(scale) || scale < 1) throw new RangeError('pixelfx display scale must be a positive integer');
    const surface: GfxImage | undefined = this.bridge.surface;
    if (!surface || surface.width < UPSTREAM_FX_MAX_WIDTH || surface.height < UPSTREAM_FX_MAX_HEIGHT) throw new Error('pixelfx pixel bridge surface is too small');
    const scratch = this.ensureScratch();
    const meta = player.meta;
    player.renderInto(scratch); this.framesComposed++;
    this.bridge.putImageData(scratch, 0, 0); this.framesUploaded++;
    const dx = Math.round(x) - meta.originX * scale; const dy = Math.round(y) - meta.originY * scale;
    ctx.save();
    ctx.imageSmoothingEnabled = false; ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = clamp01(ctx.globalAlpha * clamp01(alpha));
    ctx.drawImage(surface, 0, 0, meta.width, meta.height, dx, dy, meta.width * scale, meta.height * scale);
    ctx.restore();
    this.framesDrawn++;
  }
  releaseScratch(): void { this.imageData = null; }
}
