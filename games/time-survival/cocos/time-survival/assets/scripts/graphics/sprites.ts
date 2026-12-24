/** Nearest-neighbour sprite drawing: integer battlefield scales, UI slot table, anchors, flip, deformation and fallback. */
import { GraphicsError, type AnchorKind, type Ctx2D, type GfxImage } from './contract';
import { QUERY_ID_PATTERN, RUNTIME_TILE_SIZE, type SpriteStore } from './atlas';
import { drawAnomalyHint, drawNeutralSilhouette, type AnomalyEvent } from './fallback';
import { SKIN01, type ThemeTokens } from './theme/skin01';

export const TILE_SIZE = RUNTIME_TILE_SIZE;
export const BATTLEFIELD_INTEGER_SCALES: readonly number[] = [1, 2, 3, 4, 5, 6, 8, 10, 12];
export const UI_SLOT_SCALES: readonly { readonly slot: number; readonly scale: number }[] = [
  { slot: 24, scale: 1.5 }, { slot: 32, scale: 2 }, { slot: 36, scale: 2.25 }, { slot: 40, scale: 2.5 },
  { slot: 48, scale: 3 }, { slot: 56, scale: 3.5 }, { slot: 64, scale: 4 }, { slot: 72, scale: 4 },
  { slot: 80, scale: 5 }, { slot: 88, scale: 5 }, { slot: 96, scale: 6 }, { slot: 112, scale: 7 }, { slot: 160, scale: 10 },
];
export function displayEdge(scale: number): number { return TILE_SIZE * scale; }
export function isBattlefieldIntegerScale(scale: number): boolean { return BATTLEFIELD_INTEGER_SCALES.includes(scale); }
export function assertBattlefieldScale(scale: number): number {
  if (!isBattlefieldIntegerScale(scale)) throw new RangeError('battlefield sprites require integer scales ' + BATTLEFIELD_INTEGER_SCALES.join('/') + ', got ' + scale);
  return scale;
}
export interface UiSlotPlacement { readonly slot: number; readonly scale: number; readonly drawEdge: number; readonly inset: number }
/** Exact docs/14 §5.3 table: 72 and 88 slots center a 64/80px render; all others fill the slot exactly. */
export function resolveUiSlot(slot: number): UiSlotPlacement {
  const row = UI_SLOT_SCALES.find((r) => r.slot === slot);
  if (!row) throw new RangeError('unsupported UI icon slot ' + slot);
  const drawEdgePx = Math.round(displayEdge(row.scale));
  return Object.freeze({ slot, scale: row.scale, drawEdge: drawEdgePx, inset: (slot - drawEdgePx) / 2 });
}
export interface PixelPoint { readonly x: number; readonly y: number }
/** Rounds to whole canvas pixels: foot = bottom-center, center = middle, top-left = corner. */
export function resolveAnchorTopLeft(anchor: AnchorKind, x: number, y: number, drawW: number, drawH: number): PixelPoint {
  const rx = Math.round(x); const ry = Math.round(y);
  if (anchor === 'center') return { x: Math.round(rx - drawW / 2), y: Math.round(ry - drawH / 2) };
  if (anchor === 'foot') return { x: Math.round(rx - drawW / 2), y: Math.round(ry - drawH) };
  return { x: rx, y: ry };
}

/** All deformation fields are visual multipliers around the anchor; identity unless set. */
export interface SpriteDeformation {
  readonly scaleAlong?: number; readonly scalePerp?: number; readonly axisRad?: number;
  readonly scaleX?: number; readonly scaleY?: number;
  /** Outer screen-axis multipliers (hit squash / fallback pulse) applied before the motion transform. */
  readonly squashX?: number; readonly squashY?: number;
  readonly rotationRad?: number;
}
export interface FrameDrawOptions {
  readonly anchor?: AnchorKind; readonly flipX?: boolean; readonly alpha?: number; readonly deformation?: SpriteDeformation;
}
export interface DrawSpriteOptions extends FrameDrawOptions {
  readonly store: SpriteStore; readonly image: GfxImage; readonly queryId: string;
  readonly x: number; readonly y: number; readonly scale: number; readonly theme?: ThemeTokens;
  /** Called when the single query_id is absent; the silhouette + hint are still drawn. */
  readonly onAnomaly?: (event: AnomalyEvent) => void;
}
export interface DrawSpriteResult { readonly drawn: boolean; readonly fallback: boolean; readonly anomaly: AnomalyEvent | null }

function isIdentityDeform(d: SpriteDeformation | undefined): boolean {
  if (!d) return true;
  return (d.scaleAlong ?? 1) === 1 && (d.scalePerp ?? 1) === 1 && (d.scaleX ?? 1) === 1 && (d.scaleY ?? 1) === 1 && (d.squashX ?? 1) === 1 && (d.squashY ?? 1) === 1 && (d.rotationRad ?? 0) === 0;
}

/** Draws one source rectangle through the shared nearest-neighbour transform. Used by sprites and the optional white silhouette bridge. */
export function drawFrame(ctx: Ctx2D, image: GfxImage, src: { readonly x: number; readonly y: number; readonly w: number; readonly h: number }, x: number, y: number, scale: number, opts: FrameDrawOptions = {}): void {
  const anchor = opts.anchor ?? 'foot'; const flip = opts.flipX === true; const d = opts.deformation;
  const w = displayEdge(scale); const h = w;
  const px = Math.round(x); const py = Math.round(y);
  ctx.imageSmoothingEnabled = false;
  ctx.save();
  ctx.globalAlpha = ctx.globalAlpha * (opts.alpha ?? 1);
  ctx.globalCompositeOperation = 'source-over';
  if (isIdentityDeform(d) && !flip) {
    const p = resolveAnchorTopLeft(anchor, x, y, w, h);
    ctx.drawImage(image, src.x, src.y, src.w, src.h, p.x, p.y, w, h);
    ctx.restore(); return;
  }
  ctx.translate(px, py);
  const sqx = d?.squashX ?? 1; const sqy = d?.squashY ?? 1;
  if (sqx !== 1 || sqy !== 1) ctx.scale(sqx, sqy);
  if (d && d.axisRad !== undefined) {
    if (d.axisRad !== 0) ctx.rotate(d.axisRad);
    ctx.scale((d.scaleAlong ?? 1) * (flip ? -1 : 1), d.scalePerp ?? 1);
    if (d.axisRad !== 0) ctx.rotate(-d.axisRad);
  } else {
    ctx.scale((d?.scaleX ?? 1) * (flip ? -1 : 1), d?.scaleY ?? 1);
  }
  if (d && d.rotationRad) ctx.rotate(d.rotationRad);
  const localX = anchor === 'top-left' ? 0 : -w / 2;
  const localY = anchor === 'top-left' ? 0 : anchor === 'center' ? -h / 2 : -h;
  // Tile is always drawn at its 16px base edge; transforms above provide deformation without resampling the source asset.
  ctx.drawImage(image, src.x, src.y, src.w, src.h, Math.round(localX), Math.round(localY), w, h);
  ctx.restore();
}

export function drawSprite(ctx: Ctx2D, opts: DrawSpriteOptions): DrawSpriteResult {
  const { store, image, queryId, scale } = opts;
  const anchor = opts.anchor ?? 'foot'; const alpha = opts.alpha ?? 1;
  const rect = store.resolve(queryId);
  ctx.imageSmoothingEnabled = false;
  if (!rect) {
    const anomaly: AnomalyEvent = Object.freeze({ kind: 'missing-sprite', queryId, x: Math.round(opts.x), y: Math.round(opts.y), scale });
    const theme = opts.theme ?? SKIN01;
    drawNeutralSilhouette(ctx, Math.round(opts.x), Math.round(opts.y), scale, anchor, theme, alpha);
    const px = displayEdge(scale);
    drawAnomalyHint(ctx, Math.round(opts.x) + Math.round(px / 2) - 8, Math.round(opts.y) - px - 8, theme);
    if (opts.onAnomaly) opts.onAnomaly(anomaly);
    return { drawn: true, fallback: true, anomaly };
  }
  if (image.width < rect.x + rect.w || image.height < rect.y + rect.h) throw new GraphicsError('TEXTURE_MISMATCH', 'sprite ' + queryId + ' lies outside the supplied texture');
  drawFrame(ctx, image, rect, opts.x, opts.y, scale, { anchor, flipX: opts.flipX, alpha, deformation: opts.deformation });
  return { drawn: true, fallback: false, anomaly: null };
}

export function isValidQueryId(id: string): boolean { return QUERY_ID_PATTERN.test(id); }
