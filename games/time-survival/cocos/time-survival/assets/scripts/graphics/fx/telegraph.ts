/** Pure procedural warning telegraphs (docs/20/21): area shapes drawn with the minimal Canvas2D subset, never removed by degradation budgets. */
import type { Ctx2D } from '../contract';
import type { ThemeTokens } from '../theme/skin01';

export type TelegraphShape = 'circle' | 'cone' | 'rect' | 'line';
export interface TelegraphSpec {
  readonly shape: TelegraphShape; readonly x: number; readonly y: number;
  /** circle/cone radius */ readonly radius?: number; readonly radiusInner?: number;
  /** cone */ readonly angle?: number; readonly spread?: number;
  /** rect */ readonly width?: number; readonly height?: number;
  /** line */ readonly x2?: number; readonly y2?: number; readonly lineWidth?: number;
  /** 0..1 warning fill progress */ readonly progress?: number;
  /** danger uses stronger warning tokens; normal uses neutral telegraph tokens */ readonly danger?: boolean;
  readonly alpha?: number;
  /** Instant attack shapes (slashes, nova pulses) show their complete true range from the first frame; no synthetic fill-up over the 0..1 progress range. */
  readonly instant?: boolean;
  /** Radius is a full 360° circle (all-around nova) instead of a wedge; never reduced to a partial arc. */
  readonly fullCircle?: boolean;
}
export function drawTelegraph(ctx: Ctx2D, spec: TelegraphSpec, theme: ThemeTokens): void {
  // Instant presentations are always complete: progress cannot animate/grow them, while persistent
  // warnings and damage-over-time zones keep their timed 0..1 fill semantics unchanged.
  const progress = spec.instant === true ? 1 : Math.max(0, Math.min(1, spec.progress ?? 1));
  const alpha = Math.max(0, Math.min(1, spec.alpha ?? 1));
  const fill = spec.danger ? theme.colors.telegraphDanger : theme.colors.telegraphFill;
  const edge = spec.danger ? theme.colors.telegraphDangerEdge : theme.colors.telegraphEdge;
  if (alpha <= 0) return;
  ctx.save(); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = ctx.globalAlpha * alpha; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  if (spec.shape === 'circle' || spec.fullCircle === true) {
    const r = Math.max(0, spec.radius ?? 0); const ri = Math.max(spec.radiusInner ?? 0, r * progress);
    ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(spec.x, spec.y, r, 0, Math.PI * 2); ctx.fill();
    if (ri > 0) { ctx.beginPath(); ctx.arc(spec.x, spec.y, ri, 0, Math.PI * 2); ctx.fillStyle = edge; ctx.fill(); }
    ctx.strokeStyle = edge; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(spec.x, spec.y, r, 0, Math.PI * 2); ctx.stroke();
  } else if (spec.shape === 'cone') {
    const r = Math.max(0, spec.radius ?? 0); const a = spec.angle ?? 0; const half = Math.max(0, (spec.spread ?? 0) / 2);
    ctx.fillStyle = fill; ctx.beginPath(); ctx.moveTo(spec.x, spec.y); ctx.arc(spec.x, spec.y, r, a - half, a + half); ctx.closePath(); ctx.fill();
    ctx.fillStyle = edge; ctx.beginPath(); ctx.moveTo(spec.x, spec.y);
    const rp = r * progress; ctx.arc(spec.x, spec.y, rp, a - half, a + half); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = edge; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(spec.x, spec.y); ctx.arc(spec.x, spec.y, r, a - half, a + half); ctx.closePath(); ctx.stroke();
  } else if (spec.shape === 'rect') {
    const w = Math.max(0, spec.width ?? 0); const h = Math.max(0, spec.height ?? 0);
    const x = spec.x - w / 2; const y = spec.y - h / 2;
    ctx.fillStyle = fill; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = edge; ctx.fillRect(x, y, Math.round(w * progress), h);
    ctx.strokeStyle = edge; ctx.lineWidth = 2; ctx.strokeRect(x, y, w, h);
  } else {
    const x2 = spec.x2 ?? spec.x; const y2 = spec.y2 ?? spec.y; const lw = Math.max(1, spec.lineWidth ?? 3);
    ctx.strokeStyle = fill; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(spec.x, spec.y); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = edge; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(spec.x, spec.y);
    ctx.lineTo(spec.x + (x2 - spec.x) * progress, spec.y + (y2 - spec.y) * progress); ctx.stroke();
  }
  ctx.restore();
}
