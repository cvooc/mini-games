/** Responsive logical<->client coordinate transforms derived only from the live viewport state and canvas rectangle. */
import type { HitRegion, Vec2, ViewportState } from './types';

export interface ClientRect { x: number; y: number; width: number; height: number }

export interface Geometry {
  viewport: ViewportState;
  canvasRect: ClientRect;
  /** CSS size of the canvas drawing surface (normally equals canvasRect width/height). */
  cssWidth: number;
  cssHeight: number;
  scale: number;
  /** Canvas offsets in CSS pixels before viewport scaling. */
  offsetX: number;
  offsetY: number;
  /** Canvas CSS size / logical-origin CSS size (usually 1; protects against CSS scaling). */
  cssScaleX: number;
  cssScaleY: number;
  /** Logical rectangle currently visible inside the canvas. */
  visibleLogical: { x0: number; y0: number; x1: number; y1: number };
}

function finite(n: unknown): n is number { return typeof n === 'number' && Number.isFinite(n); }

/**
 * Resolve the coordinate frame. CanvasApp maps client->logical as
 *   logical = ((client - rect.left) - offset) / scale
 * so the inverse is client = rect.left + offset + logical * scale.
 * When offsetX/offsetY are not exposed we derive the centered letterbox offset from
 * viewport.presented (landscape/tablet presentation); portrait uses zero offsets.
 */
export function resolveGeometry(viewport: ViewportState, canvasRect: ClientRect): Geometry {
  if (!finite(viewport.scale) || viewport.scale <= 0) throw new Error('resolveGeometry: invalid viewport.scale ' + String(viewport.scale));
  if (!finite(viewport.width) || !finite(viewport.height) || viewport.width <= 0 || viewport.height <= 0) {
    throw new Error('resolveGeometry: invalid viewport size');
  }
  if (!finite(canvasRect.width) || !finite(canvasRect.height) || canvasRect.width <= 0 || canvasRect.height <= 0) {
    throw new Error('resolveGeometry: invalid canvas rect ' + JSON.stringify(canvasRect));
  }
  const cssWidth = finite(viewport.cssWidth) && viewport.cssWidth > 0 ? viewport.cssWidth : canvasRect.width;
  const cssHeight = finite(viewport.cssHeight) && viewport.cssHeight > 0 ? viewport.cssHeight : canvasRect.height;
  let offsetX = 0;
  let offsetY = 0;
  if (finite(viewport.offsetX) && finite(viewport.offsetY)) {
    offsetX = viewport.offsetX;
    offsetY = viewport.offsetY;
  } else if (viewport.presented) {
    offsetX = (cssWidth - viewport.width * viewport.scale) / 2;
    offsetY = (cssHeight - viewport.height * viewport.scale) / 2;
  }
  const cssScaleX = canvasRect.width / cssWidth;
  const cssScaleY = canvasRect.height / cssHeight;
  const scale = viewport.scale;
  const visibleLogical = {
    x0: Math.max(0, -offsetX / scale),
    y0: Math.max(0, -offsetY / scale),
    x1: Math.min(viewport.width, (cssWidth - offsetX) / scale),
    y1: Math.min(viewport.height, (cssHeight - offsetY) / scale),
  };
  return { viewport, canvasRect: { ...canvasRect }, cssWidth, cssHeight, scale, offsetX, offsetY, cssScaleX, cssScaleY, visibleLogical };
}

export function logicalToClient(p: Vec2, g: Geometry): Vec2 {
  return {
    x: g.canvasRect.x + (g.offsetX + p.x * g.scale) * g.cssScaleX,
    y: g.canvasRect.y + (g.offsetY + p.y * g.scale) * g.cssScaleY,
  };
}

export function clientToLogical(p: { x: number; y: number }, g: Geometry): Vec2 {
  return {
    x: ((p.x - g.canvasRect.x) / g.cssScaleX - g.offsetX) / g.scale,
    y: ((p.y - g.canvasRect.y) / g.cssScaleY - g.offsetY) / g.scale,
  };
}

export function round2(n: number): number { return Math.round(n * 100) / 100; }

/** Visible logical intersection of a region (clipped by the viewport/canvas). */
export function regionVisibleLogical(region: HitRegion, g: Geometry): { x0: number; y0: number; x1: number; y1: number } | null {
  const x0 = Math.max(region.x, g.visibleLogical.x0);
  const y0 = Math.max(region.y, g.visibleLogical.y0);
  const x1 = Math.min(region.x + region.w, g.visibleLogical.x1);
  const y1 = Math.min(region.y + region.h, g.visibleLogical.y1);
  if (x1 - x0 <= 0.01 || y1 - y0 <= 0.01) return null;
  return { x0, y0, x1, y1 };
}

/** Fraction (0..1) of the region that is inside the visible logical area. */
export function regionVisibleFraction(region: HitRegion, g: Geometry): number {
  const vis = regionVisibleLogical(region, g);
  const area = Math.max(1e-6, region.w * region.h);
  if (!vis) return 0;
  return ((vis.x1 - vis.x0) * (vis.y1 - vis.y0)) / area;
}

/**
 * Choose a client-space tap point inside the region's visible, clipped part.
 * The preferred point is the region's declared center (cx,cy); if clipped offscreen we clamp
 * into the visible intersection with a safe inset. Returns null when too little is visible.
 */
export function regionTapPoint(region: HitRegion, g: Geometry, inset = 4): Vec2 | null {
  const vis = regionVisibleLogical(region, g);
  if (!vis) return null;
  const visW = vis.x1 - vis.x0;
  const visH = vis.y1 - vis.y0;
  const effInsetX = Math.min(inset, Math.max(0, (visW - 2) / 2));
  const effInsetY = Math.min(inset, Math.max(0, (visH - 2) / 2));
  if (visW <= 2 || visH <= 2) return null;
  const prefX = finite(region.cx) ? region.cx : region.x + region.w / 2;
  const prefY = finite(region.cy) ? region.cy : region.y + region.h / 2;
  const lx = Math.min(Math.max(prefX, vis.x0 + effInsetX), vis.x1 - effInsetX);
  const ly = Math.min(Math.max(prefY, vis.y0 + effInsetY), vis.y1 - effInsetY);
  if (lx < region.x || lx > region.x + region.w || ly < region.y || ly > region.y + region.h) return null;
  return logicalToClient({ x: lx, y: ly }, g);
}

/** Joystick drag is accepted only when pointerdown misses all regions on UI13 and lands inside this area. */
export function joystickArea(g: Geometry): { x0: number; y0: number; x1: number; y1: number } {
  const vp = g.viewport;
  return { x0: 0, y0: vp.safeTop + 316, x1: vp.width, y1: vp.height - vp.safeBottom - 16 };
}

export function inJoystickArea(p: Vec2, g: Geometry): boolean {
  const a = joystickArea(g);
  return p.x >= a.x0 && p.x < a.x1 - 1e-6 && p.y >= a.y0 && p.y <= a.y1 + 1e-6;
}

/** Safe neutral drag base inside the joystick area, away from HUD hit regions. */
export function joystickBase(g: Geometry): Vec2 {
  const a = joystickArea(g);
  const y = (a.y0 + a.y1) / 2;
  return { x: round2(g.viewport.width / 2), y: round2(y) };
}

/**
 * Drag target for a desired direction. The app dead-zones joystick deltas <= 8 logical px and
 * quantizes to 8 directions via atan2; a reach of 48px gives a clear input while staying within
 * the joystick area.
 */
export function joystickTarget(base: Vec2, dir: Vec2, g: Geometry, reach = 48): Vec2 {
  const len = Math.hypot(dir.x, dir.y);
  if (!(len > 1e-6)) return { ...base };
  const a = joystickArea(g);
  const minX = a.x0 + 4, maxX = a.x1 - 4, minY = a.y0 + 2, maxY = a.y1 - 2;
  const tx = base.x + (dir.x / len) * reach;
  const ty = base.y + (dir.y / len) * reach;
  return { x: round2(Math.min(maxX, Math.max(minX, tx))), y: round2(Math.min(maxY, Math.max(minY, ty))) };
}

/** Pick the hit region with the smallest area covering a logical point (topmost last registration wins). */
export function regionAtLogical(regions: HitRegion[], p: Vec2): HitRegion | null {
  for (let i = regions.length - 1; i >= 0; i--) {
    const r = regions[i];
    if (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) return r;
  }
  return null;
}

/** Evenly-spaced drag samples; includes both endpoints. */
export function interpolatePath(from: Vec2, to: Vec2, steps: number): Vec2[] {
  const n = Math.max(1, Math.floor(steps));
  const out: Vec2[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    out.push({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t });
  }
  return out;
}

/** Logical distance helper. */
export function logicalDistance(a: Vec2, b: Vec2): number { return Math.hypot(a.x - b.x, a.y - b.y); }
