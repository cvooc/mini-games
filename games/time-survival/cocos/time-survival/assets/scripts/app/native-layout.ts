/**
 * Pure responsive layout helpers for the native Cocos front end.
 * No cc imports and no mutable module state: callers always pass the live
 * viewport / bounds so resize never needs a module reload.
 *
 * The logical viewport fills the real CSS aspect ratio instead of letterboxing
 * a fixed 720x1280 box. Portrait/square screens hold width at 720 and grow
 * height; landscape screens hold height at 720 and grow width. Cocos SHOW_ALL
 * with these design dimensions therefore fills the window without bars.
 * All public rectangles are top-left origin in logical pixels.
 */

export const STAGE_WIDTH = 720;
export const STAGE_HEIGHT = 1280;
export const MIN_PORTRAIT_HEIGHT = 900;
export const MAX_CONTENT_WIDTH = 1320;
export const BASE_GUTTER = 40;
export const MIN_TOUCH_TARGET = 48;

export interface NativeViewport {
  width: number;
  height: number;
  scale: number;
  portrait: boolean;
  landscape: boolean;
  cssWidth: number;
  cssHeight: number;
  dpr: number;
  designWidth: number;
  designHeight: number;
  safeTop: number;
  safeBottom: number;
}

export interface SafeInsetsCss {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface PageLayout {
  viewport: NativeViewport;
  safeTop: number;
  safeBottom: number;
  gutter: number;
  gap: number;
  content: Rect;
  header: Rect;
  body: Rect;
  footer: Rect;
}

export interface GridOptions {
  columns?: number;
  minColumnWidth?: number;
  gap?: number;
  rowGap?: number;
  maxCardWidth?: number;
  maxCardHeight?: number;
}

export interface GridLayout {
  cells: Rect[];
  columns: number;
  rows: number;
  cellWidth: number;
  cellHeight: number;
  gap: number;
  rowGap: number;
  contentWidth: number;
  contentHeight: number;
  content: Rect;
}

export type StackAlign = 'start' | 'center' | 'end';

export interface StackOptions {
  direction?: 'vertical' | 'horizontal';
  gap?: number;
  padding?: number;
  align?: StackAlign;
  maxItemSize?: number;
}

function finite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function roundPx(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Convert CSS-pixel insets into logical pixels using the live scale. */
export function getSafeInsetsCss(safe?: SafeInsetsCss): { top: number; bottom: number; left: number; right: number } {
  return {
    top: Math.max(0, finite(safe?.top ?? 0, 0)),
    bottom: Math.max(0, finite(safe?.bottom ?? 0, 0)),
    left: Math.max(0, finite(safe?.left ?? 0, 0)),
    right: Math.max(0, finite(safe?.right ?? 0, 0)),
  };
}

/**
 * Resolve the real viewport into logical pixels that fill the window.
 * - portrait/square (cssWidth <= cssHeight): width = 720,
 *   height = clamp(720 * cssHeight / cssWidth, 900, 2400), scale = 720/cssWidth.
 *   Examples: 360x640 -> 720x1280, 390x844 -> 720x1558.154,
 *   430x932 -> 720x1560.558, 768x1024 -> 720x960.
 * - landscape (cssWidth > cssHeight): height = 720,
 *   width = clamp(720 * cssWidth / cssHeight, 960, 3600),
 *   scale = cssHeight / 720. Examples: 844x390 -> 1558.154x720,
 *   1024x768 -> 960x720, 1366x768 -> 1280.625x720, 1440x900 -> 1152x720.
 * - safe insets are supplied as CSS pixels and converted to logical pixels,
 *   clamped so the usable content never collapses.
 */
export function computeNativeViewport(cssWidth: number, cssHeight: number, dpr = 1, safe?: SafeInsetsCss): NativeViewport {
  let w = finite(cssWidth, STAGE_WIDTH);
  let h = finite(cssHeight, STAGE_HEIGHT);
  if (w <= 0) w = STAGE_WIDTH;
  if (h <= 0) h = STAGE_HEIGHT;
  const density = dpr > 0 && Number.isFinite(dpr) ? dpr : 1;
  const portrait = w <= h;
  const width = portrait
    ? STAGE_WIDTH
    : roundPx(clamp(STAGE_WIDTH * w / h, 960, 3600));
  const height = portrait
    ? roundPx(clamp(STAGE_WIDTH * h / w, 900, 2400))
    : STAGE_WIDTH;
  const scale = portrait ? STAGE_WIDTH / w : h / STAGE_WIDTH;
  const insets = getSafeInsetsCss(safe);
  const maxInset = height * 0.22;
  const safeTop = roundPx(clamp(insets.top * scale, 0, maxInset));
  const safeBottom = roundPx(clamp(insets.bottom * scale, 0, maxInset));
  return {
    width,
    height,
    scale: roundPx(scale * 10000) / 10000,
    portrait,
    landscape: !portrait,
    cssWidth: w,
    cssHeight: h,
    dpr: density,
    designWidth: width,
    designHeight: height,
    safeTop,
    safeBottom,
  };
}

export function normalizeViewport(vp: NativeViewport): NativeViewport {
  const width = finite(vp.width, STAGE_WIDTH) > 0 ? finite(vp.width, STAGE_WIDTH) : STAGE_WIDTH;
  const rawHeight = finite(vp.height, STAGE_HEIGHT) > 0 ? finite(vp.height, STAGE_HEIGHT) : STAGE_HEIGHT;
  const insetMax = rawHeight * 0.3;
  const safeTop = clamp(finite(vp.safeTop ?? 0, 0), 0, insetMax);
  const safeBottom = clamp(finite(vp.safeBottom ?? 0, 0), 0, insetMax);
  return { ...vp, width, height: rawHeight, safeTop, safeBottom };
}

/**
 * Split the safe area into top header, flexible body and bottom footer.
 * Header/footer sizes scale with height but are capped; extra height goes
 * to the body. Insets passed here are logical pixels and override viewport
 * safe values (pass 0 to ignore).
 */
export function computePageLayout(viewport: NativeViewport, insets?: { top?: number; bottom?: number }): PageLayout {
  const vp = normalizeViewport(viewport);
  const safeTop = Math.max(0, finite(insets?.top ?? vp.safeTop, 0));
  const safeBottom = Math.max(0, finite(insets?.bottom ?? vp.safeBottom, 0));
  const usableTop = Math.min(safeTop, vp.height * 0.3);
  const usableBottom = Math.min(safeBottom, vp.height * 0.3);
  const outer = clamp(Math.round(vp.width * 0.055), 20, BASE_GUTTER);
  const edge = clamp(Math.round(vp.height * 0.0125), 8, 18);
  const top = usableTop + edge;
  const bottom = vp.height - usableBottom - edge;
  const contentWidth = Math.max(0, Math.min(vp.width - outer * 2, MAX_CONTENT_WIDTH));
  const content: Rect = { x: (vp.width - contentWidth) / 2, y: top, width: contentWidth, height: Math.max(0, bottom - top) };
  const gap = clamp(Math.round(content.height * 0.022), 10, 28);
  const headerH = clamp(Math.round(content.height * 0.19), 92, 230);
  const footerH = clamp(Math.round(content.height * 0.18), 96, 224);
  const header: Rect = { x: content.x, y: content.y, width: content.width, height: Math.min(headerH, content.height) };
  const footerY = Math.max(header.y + header.height, content.y + content.height - footerH);
  const footer: Rect = { x: content.x, y: footerY, width: content.width, height: Math.max(0, content.y + content.height - footerY) };
  const bodyY = header.y + header.height + gap;
  const bodyBottom = footer.y - gap;
  const body: Rect = { x: content.x, y: bodyY, width: content.width, height: Math.max(0, bodyBottom - bodyY) };
  return { viewport: vp, safeTop, safeBottom, gutter: outer, gap, content, header, body, footer };
}

/** Convert a top-left logical rectangle to a centre point in Cocos local space. */
export function rectToCocosCenter(rect: Rect, viewport: NativeViewport): Point {
  const vp = normalizeViewport(viewport);
  return {
    x: rect.x + rect.width / 2 - vp.width / 2,
    y: vp.height / 2 - (rect.y + rect.height / 2),
  };
}

export function cocosToRect(x: number, y: number, width: number, height: number, viewport: NativeViewport): Rect {
  const vp = normalizeViewport(viewport);
  return { x: x + vp.width / 2 - width / 2, y: vp.height / 2 - y - height / 2, width, height };
}

export function insetRect(rect: Rect, dx: number, dy = dx): Rect {
  const ix = Math.min(dx, rect.width / 2);
  const iy = Math.min(dy, rect.height / 2);
  return { x: rect.x + ix, y: rect.y + iy, width: Math.max(0, rect.width - ix * 2), height: Math.max(0, rect.height - iy * 2) };
}

/** Anchor a box inside bounds; never lets it leave the bounds. */
export function anchorRect(bounds: Rect, width: number, height: number, horizontal: StackAlign = 'center', vertical: StackAlign = 'center', margin = 0): Rect {
  const w = clamp(width, 0, Math.max(0, bounds.width - margin * 2));
  const h = clamp(height, 0, Math.max(0, bounds.height - margin * 2));
  const x = horizontal === 'start' ? bounds.x + margin : horizontal === 'end' ? bounds.x + bounds.width - margin - w : bounds.x + (bounds.width - w) / 2;
  const y = vertical === 'start' ? bounds.y + margin : vertical === 'end' ? bounds.y + bounds.height - margin - h : bounds.y + (bounds.height - h) / 2;
  return { x, y, width: w, height: h };
}

/** Number of columns that fit at minimum card width, capped by preferred. */
export function responsiveColumns(availableWidth: number, options: { preferred?: number; minCardWidth?: number; gap?: number } = {}): number {
  const preferred = Math.max(1, Math.floor(options.preferred ?? 3));
  const minCard = Math.max(1, options.minCardWidth ?? 150);
  const gap = Math.max(0, options.gap ?? 16);
  const fit = Math.floor((Math.max(0, availableWidth) + gap) / (minCard + gap));
  return clamp(fit, 1, preferred);
}

export function computeGridLayout(count: number, bounds: Rect, options: GridOptions = {}): GridLayout {
  const n = Math.max(0, Math.floor(count));
  const gap = Math.max(0, options.gap ?? 16);
  const rowGap = Math.max(0, options.rowGap ?? gap);
  let columns = options.columns ?? responsiveColumns(bounds.width, { gap, minCardWidth: options.minColumnWidth ?? 150, preferred: Math.max(1, n) });
  columns = Math.max(1, Math.floor(columns));
  const rows = Math.max(1, Math.ceil(n / columns));
  const rawW = (bounds.width - gap * (columns - 1)) / columns;
  const rawH = (bounds.height - rowGap * (rows - 1)) / rows;
  const cellWidth = Math.max(0, Math.min(rawW, options.maxCardWidth ?? Infinity));
  const cellHeight = Math.max(0, Math.min(rawH, options.maxCardHeight ?? Infinity));
  const contentWidth = cellWidth * columns + gap * (columns - 1);
  const contentHeight = cellHeight * rows + rowGap * (rows - 1);
  const startX = bounds.x + Math.max(0, (bounds.width - contentWidth) / 2);
  const startY = bounds.y + Math.max(0, (bounds.height - contentHeight) / 2);
  const cells: Rect[] = [];
  for (let i = 0; i < n; i += 1) {
    const col = i % columns;
    const row = Math.floor(i / columns);
    cells.push({ x: startX + col * (cellWidth + gap), y: startY + row * (cellHeight + rowGap), width: cellWidth, height: cellHeight });
  }
  return {
    cells,
    columns,
    rows: n === 0 ? 0 : rows,
    cellWidth,
    cellHeight,
    gap,
    rowGap,
    contentWidth,
    contentHeight,
    content: { x: startX, y: startY, width: contentWidth, height: contentHeight },
  };
}

/** Deterministic stack of fixed-thickness bands inside bounds. */
export function computeStackLayout(count: number, bounds: Rect, options: StackOptions = {}): Rect[] {
  const n = Math.max(0, Math.floor(count));
  if (n === 0) return [];
  const vertical = (options.direction ?? 'vertical') === 'vertical';
  const gap = Math.max(0, options.gap ?? 12);
  const padding = Math.max(0, options.padding ?? 0);
  const avail = Math.max(0, (vertical ? bounds.height : bounds.width) - padding * 2 - gap * (n - 1));
  const each = Math.min(avail / n, options.maxItemSize ?? Infinity);
  const total = each * n + gap * (n - 1);
  const align = options.align ?? 'center';
  const offset = padding + Math.max(0, ((vertical ? bounds.height : bounds.width) - padding * 2 - total) / 2);
  const crossPad = padding;
  const out: Rect[] = [];
  for (let i = 0; i < n; i += 1) {
    const start = offset + i * (each + gap);
    const cross = vertical ? bounds.width - crossPad * 2 : bounds.height - crossPad * 2;
    const crossStart = vertical ? bounds.x + crossPad : bounds.y + crossPad;
    out.push(vertical
      ? { x: bounds.x + crossPad, y: bounds.y + start, width: cross, height: each }
      : { x: bounds.x + start, y: bounds.y + crossPad, width: each, height: cross });
  }
  return out;
}
