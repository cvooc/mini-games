/** Immediate-mode Canvas2D drawing + hit-region collection helpers. */
import { UI, type Ctx, type Rect, roundRect, fillRound, strokeRound, text, wrapLines, setFont } from '../ui/canvas-kit';

export interface Region { id: string; rect: Rect; clip?: Rect; onUp?: () => void; }
export interface ScrollRegion { id: string; rect: Rect; contentHeight: number; }

export function inset(r: Rect, d: number): Rect { return { x: r.x + d, y: r.y + d, w: r.w - d * 2, h: r.h - d * 2 }; }
export function hit(r: Rect, p: { x: number; y: number }): boolean { return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h; }
export function intersects(a: Rect, b: Rect): boolean { return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y; }

export function shade(hex: string, factor: number): string {
  // Darken/lighten a #RRGGBB color by factor (0.92 = 8% darker).
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v * factor)));
  const r = ch((n >> 16) & 255), g = ch((n >> 8) & 255), b = ch(n & 255);
  return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
}

export interface DrawOptions { reducedMotion?: boolean; pressedId?: string | null; }

export class Draw {
  ctx: Ctx;
  regions: Region[] = [];
  scrolls: ScrollRegion[] = [];
  interactive = true;
  collect = true;
  pressedId: string | null = null;
  clip: Rect | undefined;
  now = 0;
  reducedMotion = false;

  constructor(ctx: Ctx) { this.ctx = ctx; }

  beginFrame(now: number, reducedMotion: boolean): void {
    this.regions = []; this.scrolls = []; this.interactive = true; this.collect = true; this.pressedId = null;
    this.clip = undefined; this.now = now; this.reducedMotion = reducedMotion;
  }
  /** Stop the previously-rendered layer from receiving input (called before drawing a modal/overlay). */
  blockUnderlying(): void { this.regions = []; this.scrolls = []; this.interactive = true; }
  region(id: string, rect: Rect, onUp: () => void): void {
    if (!this.collect) return;
    this.regions.push({ id, rect: { ...rect }, clip: this.clip ? { ...this.clip } : undefined, onUp });
  }
  scrollArea(id: string, rect: Rect, contentHeight: number): void {
    if (!this.collect) return;
    this.scrolls.push({ id, rect: { ...rect }, contentHeight });
  }

  withClip<T>(rect: Rect, fn: () => T): T {
    const prev = this.clip; this.clip = rect;
    const c = this.ctx; c.save(); c.beginPath(); c.rect(rect.x, rect.y, rect.w, rect.h); c.clip();
    try { return fn(); } finally { c.restore(); this.clip = prev; }
  }

  fill(rect: Rect, color: string): void { this.ctx.fillStyle = color; this.ctx.fillRect(rect.x, rect.y, rect.w, rect.h); }
  round(rect: Rect, radius: number, color: string): void { fillRound(this.ctx, rect, radius, color); }
  roundOutline(rect: Rect, radius: number, color: string, width = 2): void { strokeRound(this.ctx, rect, radius, color, width); }
  roundBoth(rect: Rect, radius: number, fill: string, stroke: string, width = 2): void { fillRound(this.ctx, rect, radius, fill); strokeRound(this.ctx, rect, radius, stroke, width); }

  text(value: string, x: number, y: number, opts: { size?: number; weight?: number | string; color?: string; align?: CanvasTextAlign; baseline?: CanvasTextBaseline; maxWidth?: number } = {}): void {
    text(this.ctx, value, x, y, opts);
  }
  /** Draws wrapped text lines, returns the height used. */
  wrapped(value: string, x: number, y: number, maxWidth: number, size: number, lineHeight: number, color: string, weight: number | string = 400, maxLines?: number): number {
    const lines = wrapLines(this.ctx, value, maxWidth, size, weight);
    const show = maxLines ? lines.slice(0, maxLines) : lines;
    show.forEach((line, i) => text(this.ctx, line, x, y + i * lineHeight + lineHeight / 2, { size, weight, color }));
    return show.length * lineHeight;
  }
  measure(value: string, size: number, weight: number | string = 400): number { setFont(this.ctx, size, weight); return this.ctx.measureText(value).width; }

  /** Full-screen scrim */
  scrim(alpha?: number): void {
    this.ctx.fillStyle = alpha === undefined ? UI.colors.scrim : 'rgba(6,10,14,' + alpha + ')';
    this.ctx.fillRect(0, 0, UI.width, UI.height);
  }
  overlay(color: string): void { this.ctx.fillStyle = color; this.ctx.fillRect(0, 0, UI.width, UI.height); }
}

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'dark' | 'ghost' | 'lightDanger';
export interface ButtonOpts {
  variant?: ButtonVariant;
  disabled?: boolean;
  fontSize?: number;
  icon?: string;
  sub?: string;
  radius?: number;
  spinner?: boolean;
  selected?: boolean;
}

/** Draws a button and registers its hit region when enabled. */
export function drawButton(d: Draw, id: string, rect: Rect, label: string, onPress: (() => void) | undefined, opts: ButtonOpts = {}): void {
  const variant = opts.variant ?? 'primary';
  const pressed = d.pressedId === id && !opts.disabled;
  const r = pressed ? { ...rect, y: rect.y + 2 } : rect;
  const radius = opts.radius ?? 20;
  const c = d.ctx;
  let fill: string = UI.colors.warm;
  let fg: string = '#1E1711';
  let stroke: string | null = null;
  if (variant === 'secondary') { fill = '#2A343C'; fg = UI.colors.text; stroke = '#D9CFB8'; }
  else if (variant === 'dark') { fill = '#1E282F'; fg = UI.colors.text; stroke = '#4A5A63'; }
  else if (variant === 'ghost') { fill = 'rgba(0,0,0,0)'; fg = UI.colors.text; stroke = '#6D7A80'; }
  else if (variant === 'danger') { fill = UI.colors.danger; fg = '#FFFFFF'; }
  else if (variant === 'lightDanger') { fill = '#F3DDD6'; fg = '#8F2F21'; stroke = '#B94B3A'; }
  if (opts.selected) { stroke = UI.colors.warm; }
  if (opts.disabled) { fill = 'rgba(255,255,255,0.10)'; fg = 'rgba(248,240,222,0.55)'; stroke = 'rgba(255,255,255,0.18)'; }
  else if (pressed) { fill = shade(fill, 0.92); }
  if (fill !== 'rgba(0,0,0,0)') fillRound(c, r, radius, fill);
  if (opts.selected) strokeRound(c, r, radius, UI.colors.warm, 4);
  else if (stroke) strokeRound(c, r, radius, stroke, 2);
  if (opts.disabled) { c.save(); c.globalAlpha = 0.6; strokeRound(c, r, radius, 'rgba(248,240,222,0.5)', 1.5); c.restore(); }
  const size = opts.fontSize ?? 28;
  setFont(c, size, 600);
  let labelWidth = c.measureText(label).width;
  if (opts.icon) labelWidth += 40;
  if (opts.spinner) labelWidth += 36;
  const maxW = r.w - 28;
  let fs = size;
  while (labelWidth > maxW && fs > 20) { fs -= 1; setFont(c, fs, 600); labelWidth = c.measureText(label).width + (opts.icon ? 40 : 0) + (opts.spinner ? 36 : 0); }
  const totalW = Math.min(maxW, labelWidth);
  let startX = r.x + (r.w - totalW) / 2;
  const cy = r.y + r.h / 2 + (opts.sub ? -12 : 0);
  if (opts.disabled && !opts.spinner) { drawLockIcon(d, startX, cy, 24, fg); startX += 32; }
  else if (opts.spinner) { drawSpinner(d, startX + 12, cy, 12, fg); startX += 34; }
  else if (opts.icon) { startX += 6; }
  text(c, label, startX, cy, { size: fs, weight: 700, color: fg, align: 'left', maxWidth: r.w - 28 - (startX - r.x) });
  if (opts.sub) text(c, opts.sub, r.x + r.w / 2, r.y + r.h / 2 + 22, { size: 22, color: fg, align: 'center' });
  if (!opts.disabled && onPress) d.region(id, rect, onPress);
}

export function drawSpinner(d: Draw, cx: number, cy: number, r: number, color: string): void {
  const c = d.ctx;
  const a = d.reducedMotion ? 0 : (d.now / 300) * Math.PI * 2;
  c.save(); c.strokeStyle = color; c.lineWidth = 4; c.lineCap = 'round';
  c.beginPath(); c.arc(cx, cy, r, a, a + Math.PI * 1.4); c.stroke(); c.restore();
}

export function drawLockIcon(d: Draw, x: number, cy: number, size: number, color: string): void {
  const c = d.ctx; c.save(); c.strokeStyle = color; c.fillStyle = color; c.lineWidth = 3;
  const s = size / 24;
  c.beginPath(); c.arc(x + 12 * s, cy - 3 * s, 6 * s, Math.PI, 0); c.stroke();
  roundRect(c, x + 3 * s, cy - 1 * s, 18 * s, 14 * s, 3 * s); c.fill(); c.restore();
}

/** Small vector glyphs for transient badges (not UI art). */
export function drawGlyph(d: Draw, glyph: string, cx: number, cy: number, size: number, color: string): void {
  const c = d.ctx; const s = size; c.save(); c.strokeStyle = color; c.fillStyle = color; c.lineWidth = Math.max(2, s * 0.12); c.lineCap = 'round'; c.lineJoin = 'round';
  if (glyph === 'heart') { c.beginPath(); c.moveTo(cx, cy + s * 0.36); c.bezierCurveTo(cx - s * 0.6, cy - s * 0.08, cx - s * 0.28, cy - s * 0.5, cx, cy - s * 0.16); c.bezierCurveTo(cx + s * 0.28, cy - s * 0.5, cx + s * 0.6, cy - s * 0.08, cx, cy + s * 0.36); c.fill(); }
  else if (glyph === 'coin') { c.beginPath(); c.arc(cx, cy, s * 0.42, 0, Math.PI * 2); c.fill(); c.fillStyle = '#8A5F23'; c.beginPath(); c.arc(cx, cy, s * 0.22, 0, Math.PI * 2); c.fill(); }
  else if (glyph === 'gear') { c.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; const r1 = s * 0.44, r2 = s * 0.3; c.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); c.lineTo(cx + Math.cos(a + Math.PI / 8) * r2, cy + Math.sin(a + Math.PI / 8) * r2); } c.closePath(); c.fill(); c.beginPath(); c.arc(cx, cy, s * 0.16, 0, Math.PI * 2); c.fillStyle = '#172026'; c.fill(); }
  else if (glyph === 'back') { c.beginPath(); c.moveTo(cx + s * 0.2, cy - s * 0.32); c.lineTo(cx - s * 0.2, cy); c.lineTo(cx + s * 0.2, cy + s * 0.32); c.stroke(); }
  else if (glyph === 'next') { c.beginPath(); c.moveTo(cx - s * 0.12, cy - s * 0.28); c.lineTo(cx + s * 0.18, cy); c.lineTo(cx - s * 0.12, cy + s * 0.28); c.stroke(); }
  else if (glyph === 'close') { c.beginPath(); c.moveTo(cx - s * 0.28, cy - s * 0.28); c.lineTo(cx + s * 0.28, cy + s * 0.28); c.moveTo(cx + s * 0.28, cy - s * 0.28); c.lineTo(cx - s * 0.28, cy + s * 0.28); c.stroke(); }
  else if (glyph === 'help') { c.beginPath(); c.arc(cx, cy, s * 0.42, 0, Math.PI * 2); c.stroke(); setFont(c, s * 0.55, 700); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('?', cx, cy + s * 0.03); }
  else if (glyph === 'pause') { c.fillRect(cx - s * 0.24, cy - s * 0.3, s * 0.16, s * 0.6); c.fillRect(cx + s * 0.08, cy - s * 0.3, s * 0.16, s * 0.6); }
  else if (glyph === 'clock') { c.beginPath(); c.arc(cx, cy, s * 0.4, 0, Math.PI * 2); c.stroke(); c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx, cy - s * 0.24); c.moveTo(cx, cy); c.lineTo(cx + s * 0.18, cy + s * 0.08); c.stroke(); }
  else if (glyph === 'lock') { c.beginPath(); c.arc(cx, cy - s * 0.12, s * 0.2, Math.PI, 0); c.stroke(); roundRect(c, cx - s * 0.28, cy - s * 0.1, s * 0.56, s * 0.44, s * 0.08); c.fill(); }
  else if (glyph === 'check') { c.beginPath(); c.moveTo(cx - s * 0.3, cy); c.lineTo(cx - s * 0.06, cy + s * 0.24); c.lineTo(cx + s * 0.32, cy - s * 0.24); c.stroke(); }
  else if (glyph === 'danger') { c.beginPath(); c.moveTo(cx, cy - s * 0.36); c.lineTo(cx + s * 0.38, cy + s * 0.3); c.lineTo(cx - s * 0.38, cy + s * 0.3); c.closePath(); c.stroke(); c.beginPath(); c.moveTo(cx, cy - s * 0.12); c.lineTo(cx, cy + s * 0.1); c.stroke(); c.beginPath(); c.arc(cx, cy + s * 0.2, s * 0.035, 0, Math.PI * 2); c.fill(); }
  else if (glyph === 'star') { c.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5; const r = i % 2 === 0 ? s * 0.44 : s * 0.2; if (i === 0) c.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); else c.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); } c.closePath(); c.fill(); }
  else if (glyph === 'info') { c.beginPath(); c.arc(cx, cy, s * 0.42, 0, Math.PI * 2); c.stroke(); setFont(c, s * 0.55, 700); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('i', cx, cy + s * 0.03); }
  c.restore();
}

export function drawBar(d: Draw, rect: Rect, ratio: number, color: string, bg = '#0C1116'): void {
  const r = clamp01(ratio);
  fillRound(d.ctx, rect, rect.h / 2, bg);
  if (r > 0) {
    const inner = { x: rect.x, y: rect.y, w: Math.max(rect.h, rect.w * r), h: rect.h };
    d.ctx.save(); roundRect(d.ctx, rect.x, rect.y, rect.w, rect.h, rect.h / 2); d.ctx.clip(); fillRound(d.ctx, inner, rect.h / 2, color); d.ctx.restore();
  }
  strokeRound(d.ctx, rect, rect.h / 2, 'rgba(255,255,255,0.18)', 2);
}
export function clamp01(v: number): number { return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0; }

export function drawChip(d: Draw, x: number, y: number, label: string, color: string, opts: { filled?: boolean; size?: number; align?: 'left' | 'center' | 'right' } = {}): number {
  const size = opts.size ?? 22;
  d.ctx.font = '600 ' + size + 'px ' + UI.font;
  const w = Math.ceil(d.ctx.measureText(label).width) + 24;
  const h = 36;
  let bx = x; if (opts.align === 'center') bx = x - w / 2; else if (opts.align === 'right') bx = x - w;
  if (opts.filled) { fillRound(d.ctx, { x: bx, y, w, h }, 12, color); text(d.ctx, label, bx + w / 2, y + h / 2, { size, weight: 600, color: '#182026', align: 'center' }); }
  else { strokeRound(d.ctx, { x: bx, y, w, h }, 12, color, 2); text(d.ctx, label, bx + w / 2, y + h / 2, { size, weight: 600, color, align: 'center' }); }
  return w;
}

export function drawIconBadge(d: Draw, cx: number, cy: number, size: number, color: string, glyph?: string): void {
  const r: Rect = { x: cx - size / 2, y: cy - size / 2, w: size, h: size };
  d.roundBoth(r, size * 0.22, 'rgba(0,0,0,0.25)', color, 2);
  drawGlyph(d, glyph ?? 'star', cx, cy, size * 0.55, color);
}

export function drawToast(d: Draw, rect: Rect, message: string): void {
  d.roundBoth(rect, 20, '#11191F', 'rgba(255,255,255,0.22)', 2);
  d.text(message, rect.x + 28, rect.y + rect.h / 2, { size: 24, color: UI.colors.text, maxWidth: rect.w - 56 });
}

/** Shared secondary-page header with a back hit target. Pure drawing only: page-specific right-hand actions are registered by the page itself (never invoked while rendering). */
export function drawHeader(d: Draw, title: string, onBack: (() => void) | undefined, opts: { top?: number; subtitle?: string } = {}): void {
  const top = opts.top ?? UI.safeTop;
  const back: Rect = { x: 24, y: top + 8, w: 96, h: 96 };
  d.roundBoth({ x: 36, y: top + 20, w: 72, h: 72 }, 20, 'rgba(255,255,255,0.06)', 'rgba(255,255,255,0.16)', 2);
  drawGlyph(d, 'back', 72, top + 56, 36, UI.colors.text);
  if (onBack) d.region('hdr-back', back, onBack);
  d.text(title, 136, top + 56, { size: 40, weight: 700, color: UI.colors.text, maxWidth: 540 });
  if (opts.subtitle) d.text(opts.subtitle, 138, top + 100, { size: 22, color: UI.colors.sub });
}
