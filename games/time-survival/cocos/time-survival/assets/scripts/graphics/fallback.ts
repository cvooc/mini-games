/** Neutral silhouette + visible anomaly hint for a single missing query_id (docs/14 §8.3, docs/20 §5/§6). */
import { type AnchorKind, type Ctx2D } from './contract';
import type { ThemeTokens } from './theme/skin01';

export interface AnomalyEvent { readonly kind: 'missing-sprite'; readonly queryId: string; readonly x: number; readonly y: number; readonly scale: number }

/** Draws a neutral 16x16-grid humanoid silhouette as crisp rectangles (no atlas data, no text). */
export function drawNeutralSilhouette(ctx: Ctx2D, x: number, y: number, scale: number, anchor: AnchorKind, theme: ThemeTokens, alpha = 1): void {
  const px = 16 * scale;
  const left = anchor === 'center' ? x - px / 2 : anchor === 'foot' ? x - px / 2 : x;
  const top = anchor === 'center' ? y - px / 2 : anchor === 'foot' ? y - px : y;
  const u = (scale * 16) / 16;
  const block = (gx: number, gy: number, gw: number, gh: number, color: string): void => {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(left + gx * u), Math.round(top + gy * u), Math.max(1, Math.round(gw * u)), Math.max(1, Math.round(gh * u)));
  };
  ctx.save();
  ctx.globalAlpha = ctx.globalAlpha * alpha;
  ctx.globalCompositeOperation = 'source-over';
  block(5, 2, 6, 6, theme.colors.textMuted);
  block(4, 8, 8, 5, theme.colors.slotEdge);
  block(4, 13, 3, 2, theme.colors.slotEdge);
  block(9, 13, 3, 2, theme.colors.slotEdge);
  block(4, 8, 8, 1, theme.colors.gold);
  ctx.restore();
}

/** Small high-contrast warning glyph rendered with shapes (never a swapped sprite). */
export function drawAnomalyHint(ctx: Ctx2D, x: number, y: number, theme: ThemeTokens, size = 14): void {
  const half = size / 2;
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.fillStyle = theme.colors.danger;
  ctx.beginPath();
  ctx.moveTo(x, y - half); ctx.lineTo(x + half, y + half); ctx.lineTo(x - half, y + half); ctx.closePath(); ctx.fill();
  ctx.fillStyle = theme.colors.white;
  ctx.fillRect(Math.round(x - 1), Math.round(y - half * 0.45), 2, Math.max(3, Math.round(size * 0.36)));
  ctx.fillRect(Math.round(x - 1), Math.round(y + half * 0.42), 2, 2);
  ctx.restore();
}
