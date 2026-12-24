/** Procedural UI primitives on the minimal Canvas2D target (docs/20). All colours/sizes come from theme tokens. */
import type { Ctx2D } from '../contract';
import type { ThemeTokens } from '../theme/skin01';

export interface RectStyle { readonly radius?: number; readonly raised?: boolean; readonly pressed?: boolean; readonly disabled?: boolean; readonly alpha?: number }
function rr(ctx: Ctx2D, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.max(0, Math.min(r, Math.floor(Math.min(w, h) / 2)));
  const x2 = x + w; const y2 = y + h;
  ctx.beginPath(); ctx.moveTo(x + rad, y); ctx.lineTo(x2 - rad, y); ctx.arc(x2 - rad, y + rad, rad, -Math.PI / 2, 0);
  ctx.lineTo(x2, y2 - rad); ctx.arc(x2 - rad, y2 - rad, rad, 0, Math.PI / 2); ctx.lineTo(x + rad, y2);
  ctx.arc(x + rad, y2 - rad, rad, Math.PI / 2, Math.PI); ctx.lineTo(x, y + rad); ctx.arc(x + rad, y + rad, rad, Math.PI, Math.PI * 1.5); ctx.closePath();
}
export function drawPanel(ctx: Ctx2D, x: number, y: number, w: number, h: number, theme: ThemeTokens, style: RectStyle = {}): void {
  const r = style.radius ?? theme.sizes.radiusMd; const b = theme.sizes.border;
  ctx.save(); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = ctx.globalAlpha * (style.alpha ?? 1);
  ctx.fillStyle = theme.colors.panelShadow; rr(ctx, x + 2, y + 3, w, h, r); ctx.fill();
  ctx.fillStyle = style.raised === true ? theme.colors.panelRaised : theme.colors.panel; rr(ctx, x, y, w, h, r); ctx.fill();
  ctx.strokeStyle = theme.colors.panelEdge; ctx.lineWidth = b; rr(ctx, x + b / 2, y + b / 2, w - b, h - b, Math.max(0, r - b / 2)); ctx.stroke();
  ctx.restore();
}
export type ButtonState = 'normal' | 'pressed' | 'disabled' | 'focus';
export function drawButton(ctx: Ctx2D, x: number, y: number, w: number, h: number, label: string, theme: ThemeTokens, state: ButtonState = 'normal'): void {
  const disabled = state === 'disabled'; const pressed = state === 'pressed';
  ctx.save(); ctx.globalCompositeOperation = 'source-over';
  const r = theme.sizes.radiusSm;
  ctx.fillStyle = disabled ? theme.colors.disabled : pressed ? theme.colors.slot : theme.colors.buttonFill;
  rr(ctx, x, y + (pressed ? 2 : 0), w, h, r); ctx.fill();
  ctx.strokeStyle = state === 'focus' ? theme.colors.focus : theme.colors.buttonEdge; ctx.lineWidth = theme.sizes.border;
  rr(ctx, x + 1, y + 1 + (pressed ? 2 : 0), w - 2, h - 2, Math.max(0, r - 1)); ctx.stroke();
  ctx.fillStyle = disabled ? theme.colors.textMuted : theme.colors.buttonText;
  ctx.font = 'bold ' + theme.sizes.fontSm + 'px ' + theme.fontFamily; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(label, Math.round(x + w / 2), Math.round(y + h / 2 + (pressed ? 2 : 0)));
  ctx.restore();
}
export interface ProgressStyle { readonly kind?: 'hp' | 'xp' | 'accent'; readonly label?: string; readonly alpha?: number }
/** Clamped fill ratio; draws background track, fill and optional label via fillText only. */
export function drawProgressBar(ctx: Ctx2D, x: number, y: number, w: number, h: number, value: number, theme: ThemeTokens, style: ProgressStyle = {}): void {
  const ratio = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const fillColor = style.kind === 'xp' ? theme.colors.xpFill : style.kind === 'accent' ? theme.colors.gold : theme.colors.hpFill;
  const track = style.kind === 'xp' ? theme.colors.xpTrack : theme.colors.hpTrack;
  const r = Math.max(1, Math.min(theme.sizes.radiusSm, Math.floor(h / 2)));
  ctx.save(); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = ctx.globalAlpha * (style.alpha ?? 1);
  ctx.fillStyle = track; rr(ctx, x, y, w, h, r); ctx.fill();
  if (ratio > 0) { ctx.fillStyle = fillColor; rr(ctx, x, y, Math.max(2, Math.round(w * ratio)), h, r); ctx.fill(); }
  ctx.strokeStyle = theme.colors.slotEdge; ctx.lineWidth = 1; rr(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r); ctx.stroke();
  if (style.label) {
    ctx.fillStyle = theme.colors.text; ctx.font = 'bold ' + Math.min(theme.sizes.fontSm, Math.max(12, h - 6)) + 'px ' + theme.fontFamily;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(style.label, Math.round(x + w / 2), Math.round(y + h / 2));
  }
  ctx.restore();
}
export interface TextOptions { readonly size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'; readonly color?: string; readonly align?: 'left' | 'center' | 'right'; readonly baseline?: 'top' | 'middle' | 'bottom'; readonly stroke?: boolean; readonly alpha?: number }
export function drawText(ctx: Ctx2D, text: string, x: number, y: number, theme: ThemeTokens, opts: TextOptions = {}): void {
  const size = theme.sizes[('font' + (opts.size ?? 'md').replace(/^./, (c) => c.toUpperCase())) as keyof typeof theme.sizes] ?? theme.sizes.fontMd;
  ctx.save(); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = ctx.globalAlpha * (opts.alpha ?? 1);
  ctx.font = 'bold ' + size + 'px ' + theme.fontFamily; ctx.textAlign = opts.align ?? 'left'; ctx.textBaseline = opts.baseline ?? 'top';
  ctx.fillStyle = opts.color ?? theme.colors.text;
  if (opts.stroke === true) { ctx.strokeStyle = theme.colors.damageStroke; ctx.lineWidth = 3; ctx.strokeText(text, x, y); }
  ctx.fillText(text, x, y); ctx.restore();
}
/** Vertical night-sky band backdrop with deterministic ember specks; tick only for optional gentle drift. */
export function drawBackdrop(ctx: Ctx2D, width: number, height: number, theme: ThemeTokens, tick = 0): void {
  const colors = [theme.colors.backdropTop, theme.colors.backdropMid, theme.colors.backdropBottom];
  ctx.save(); ctx.globalCompositeOperation = 'source-over';
  const bands = 24;
  for (let i = 0; i < bands; i++) {
    ctx.fillStyle = colors[Math.min(2, Math.floor((i / bands) * 3))]!;
    ctx.fillRect(0, Math.floor((i * height) / bands), width, Math.ceil(height / bands) + 1);
  }
  // horizon ground plane bands
  ctx.fillStyle = theme.colors.bg; ctx.fillRect(0, Math.round(height * 0.72), width, height - Math.round(height * 0.72));
  ctx.fillStyle = theme.colors.dust;
  for (let i = 0; i < 28; i++) {
    let h = (Math.imul(i + 1, 0x9e3779b1) ^ 0x85ebca6b) >>> 0; h = Math.imul(h ^ (h >>> 15), 0xc2b2ae35) >>> 0;
    const px = h % Math.max(1, width); const py = (h >>> 11) % Math.max(1, Math.round(height * 0.62));
    const tw = ((h + tick + i) % 37) < 2; ctx.globalAlpha = tw ? 0.55 : 0.22; ctx.fillRect(px, py, tw ? 2 : 1, tw ? 2 : 1);
  }
  ctx.restore();
}
export function withAlpha(hex: string, alpha: number): string { return hex; }
