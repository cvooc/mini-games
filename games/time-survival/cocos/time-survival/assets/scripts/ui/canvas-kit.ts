/** Shared visual tokens from docs/13. Geometry getters follow the live responsive viewport (logical width 720). */
import { getViewport } from './viewport';
export const UI = {
  get width(): number { return getViewport().width; },
  get height(): number { return getViewport().height; },
  get safeTop(): number { return getViewport().safeTop; },
  get safeBottom(): number { return getViewport().safeBottom; },
  pad: 32,
  radius: 20,
  colors: {
    bg: '#10161C', bgDeep: '#0B1015', panel: '#172026', surface: '#EFE5D2', raised: '#F8F1E2',
    line: '#6B4A2F', gold: '#C99645', warm: '#E6A845', danger: '#B94B3A', success: '#6FA88A',
    warning: '#E6A845', text: '#F8F0DE', textDark: '#231F1A', sub: '#CBD0D2', subDark: '#594F43',
    muted: '#8B98A1', scrim: 'rgba(6,10,14,0.60)', white: '#FFFFFF', black: '#000000',
  },
  font: "'Noto Sans SC','Microsoft YaHei','PingFang SC',sans-serif",
} as const;

export type Ctx = CanvasRenderingContext2D;
export interface Rect { x: number; y: number; w: number; h: number; }
export interface Point { x: number; y: number; }

export function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function fillRound(ctx: Ctx, r: Rect, radius: number, color: string): void {
  ctx.fillStyle = color;
  roundRect(ctx, r.x, r.y, r.w, r.h, radius);
  ctx.fill();
}

export function strokeRound(ctx: Ctx, r: Rect, radius: number, color: string, width = 2): void {
  ctx.strokeStyle = color; ctx.lineWidth = width;
  roundRect(ctx, r.x, r.y, r.w, r.h, radius); ctx.stroke();
}

export function panel(ctx: Ctx, r: Rect, opts: { fill?: string; stroke?: string; radius?: number; shadow?: boolean } = {}): void {
  if (opts.shadow) {
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.32)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 8;
    fillRound(ctx, r, opts.radius ?? UI.radius, opts.fill ?? UI.colors.panel); ctx.restore();
  } else fillRound(ctx, r, opts.radius ?? UI.radius, opts.fill ?? UI.colors.panel);
  if (opts.stroke !== '') strokeRound(ctx, r, opts.radius ?? UI.radius, opts.stroke ?? 'rgba(255,255,255,0.10)', 2);
}

export function setFont(ctx: Ctx, size: number, weight: number | string = 400, family = UI.font): void {
  ctx.font = weight + ' ' + size + 'px ' + family;
  ctx.textBaseline = 'middle';
}

export interface TextOpts { size?: number; weight?: number | string; color?: string; align?: CanvasTextAlign; baseline?: CanvasTextBaseline; maxWidth?: number; }
export function text(ctx: Ctx, value: string, x: number, y: number, opts: TextOpts = {}): void {
  setFont(ctx, opts.size ?? 28, opts.weight ?? 400);
  ctx.fillStyle = opts.color ?? UI.colors.text;
  ctx.textAlign = opts.align ?? 'left';
  ctx.textBaseline = opts.baseline ?? 'middle';
  if (opts.maxWidth !== undefined) ctx.fillText(value, x, y, opts.maxWidth); else ctx.fillText(value, x, y);
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
}

export function wrapLines(ctx: Ctx, value: string, maxWidth: number, size: number, weight: number | string = 400): string[] {
  setFont(ctx, size, weight);
  const out: string[] = [];
  for (const paragraph of value.split('\n')) {
    if (!paragraph) { out.push(''); continue; }
    let line = '';
    for (const ch of Array.from(paragraph)) {
      const test = line + ch;
      if (line && ctx.measureText(test).width > maxWidth) { out.push(line); line = ch; } else line = test;
    }
    if (line) out.push(line);
  }
  return out;
}

export function paragraph(ctx: Ctx, value: string, x: number, y: number, maxWidth: number, opts: TextOpts & { lineHeight?: number } = {}): number {
  const size = opts.size ?? 26; const lineHeight = opts.lineHeight ?? Math.round(size * 1.45);
  const lines = wrapLines(ctx, value, maxWidth, size, opts.weight ?? 400);
  lines.forEach((line, i) => text(ctx, line, x, y + i * lineHeight, opts));
  return lines.length * lineHeight;
}

export function clamp(v: number, lo: number, hi: number): number { return Math.max(lo, Math.min(hi, v)); }
export function lerp(a: number, b: number, t: number): number { return a + (b - a) * t; }
export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}
export function formatNumber(n: number): string {
  const v = Math.floor(n);
  return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
export function pointerIn(p: Point, r: Rect): boolean { return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h; }
