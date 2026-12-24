/**
 * Pure static solid-obstacle geometry for the autoplay movement/chest policies.
 * All coordinates are runtime WORLD CENTRES (as exposed by production SimContent maps and
 * simulation obstacle state), never raw JSON top-left corners. No DOM/runtime imports.
 *
 * The local simulated response is a swept circle against solid colliders: the hero body radius
 * is measured from the current centre and a forward clearance margin is required only ahead of
 * the current position. This keeps tangent/away motion at contact legal instead of trapping the
 * hero inside an inflated copy of the collider.
 */

export type SolidObstacle =
  | { shape: 'rect'; x: number; y: number; w: number; h: number }
  | { shape: 'circle'; x: number; y: number; r: number }
  | { shape: 'ellipse'; x: number; y: number; rx: number; ry: number };

export interface SolidHeadingOptions {
  /** Hero collision radius (world px). Default 14. */
  bodyRadius?: number;
  /** Extra forward braking margin beyond the body radius (world px). Default 3.5. */
  margin?: number;
  /** Walking speed used to turn the horizon into distance (world px/s). Default 160. */
  speed?: number;
  /** How far ahead a heading must stay collision-free (seconds). Default 0.72. */
  horizonSeconds?: number;
}

export interface SolidHeadingClearance {
  allowed: boolean;
  /** Forward travel available before the body touches any solid; Infinity when unobstructed. */
  freeDistance: number;
  /** speed * horizonSeconds + margin. */
  requiredDistance: number;
}

export interface RuntimeSolidLike {
  x?: number; y?: number; w?: number; h?: number; r?: number; rx?: number; ry?: number;
  solid?: boolean; active?: boolean; dead?: boolean;
}

export const DEFAULT_SOLID_BODY_RADIUS = 14;
export const DEFAULT_SOLID_MARGIN = 3.5;
export const DEFAULT_SOLID_HORIZON_SECONDS = 0.72;
const EPS = 1e-12;

function finite(n: unknown): n is number { return typeof n === 'number' && Number.isFinite(n); }
function nonNegative(n: unknown, fallback: number): number { return finite(n) ? Math.max(0, n) : fallback; }

/**
 * Collect immutable solid geometry from production SimContent map obstacles.
 * Runtime snapshot obstacle views intentionally omit `solid`/`rx`/`ry`; such views are skipped
 * unless these explicit fields are present, so transient decorative objects are never mistaken
 * for hard colliders. Geometry stays in runtime centre coordinates.
 */
export function solidObstaclesFromSimObstacles(obstacles: readonly RuntimeSolidLike[] | undefined | null): SolidObstacle[] {
  const out: SolidObstacle[] = [];
  if (!Array.isArray(obstacles)) return out;
  for (const o of obstacles) {
    if (!o || o.solid !== true || o.dead === true || o.active === false) continue;
    if (!finite(o.x) || !finite(o.y)) continue;
    if (finite(o.rx) && finite(o.ry) && o.rx > 0 && o.ry > 0) {
      out.push({ shape: 'ellipse', x: o.x, y: o.y, rx: o.rx, ry: o.ry });
    } else if (finite(o.w) && finite(o.h) && o.w > 0 && o.h > 0) {
      out.push({ shape: 'rect', x: o.x, y: o.y, w: o.w, h: o.h });
    } else if (finite(o.r) && o.r > 0) {
      out.push({ shape: 'circle', x: o.x, y: o.y, r: o.r });
    }
  }
  return out;
}

// Strict interior intersection of a ray (origin + unit direction * t, t > 0) with an axis box.
// Returns the infimum entry distance, 0 when already strictly inside, Infinity when no interior
// is entered. Origin exactly on a face moving outward/tangent is free; moving inward enters at 0.
function rayStrictBox(ox: number, oy: number, ux: number, uy: number, xmin: number, ymin: number, xmax: number, ymax: number): number {
  let xlo: number, xhi: number, ylo: number, yhi: number;
  if (Math.abs(ux) <= EPS) {
    if (!(ox > xmin && ox < xmax)) return Infinity;
    xlo = -Infinity; xhi = Infinity;
  } else {
    const a = (xmin - ox) / ux, b = (xmax - ox) / ux;
    xlo = Math.min(a, b); xhi = Math.max(a, b);
  }
  if (Math.abs(uy) <= EPS) {
    if (!(oy > ymin && oy < ymax)) return Infinity;
    ylo = -Infinity; yhi = Infinity;
  } else {
    const a = (ymin - oy) / uy, b = (ymax - oy) / uy;
    ylo = Math.min(a, b); yhi = Math.max(a, b);
  }
  const enter = Math.max(xlo, ylo);
  const exit = Math.min(xhi, yhi);
  if (!(exit > enter) || exit <= 0) return Infinity;
  return Math.max(0, enter);
}

function rayStrictDisk(ox: number, oy: number, ux: number, uy: number, cx: number, cy: number, radius: number): number {
  const dx = ox - cx, dy = oy - cy;
  const c = dx * dx + dy * dy - radius * radius;
  if (c < 0) return 0;
  const b = dx * ux + dy * uy;
  if (b >= 0) return Infinity; // outside/boundary moving away or tangent at the origin
  const disc = b * b - c;
  if (disc <= 0) return Infinity; // tangent contact only: runtime uses strict interior
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : Infinity;
}

function roundedRectFreeDistance(ox: number, oy: number, ux: number, uy: number, s: Extract<SolidObstacle, { shape: 'rect' }>, radius: number): number {
  const xmin = s.x - s.w / 2, xmax = s.x + s.w / 2, ymin = s.y - s.h / 2, ymax = s.y + s.h / 2;
  // Minkowski sum of an axis-aligned rectangle and a disk = two through-rectangle strips plus
  // four corner disks. Rectangles have square map corners; this matches runtime circle-vs-AABB.
  let best = Math.min(
    rayStrictBox(ox, oy, ux, uy, xmin - radius, ymin, xmax + radius, ymax),
    rayStrictBox(ox, oy, ux, uy, xmin, ymin - radius, xmax, ymax + radius),
  );
  if (best === 0) return 0;
  for (const [cx, cy] of [[xmin, ymin], [xmax, ymin], [xmin, ymax], [xmax, ymax]] as const) {
    const hit = rayStrictDisk(ox, oy, ux, uy, cx, cy, radius);
    if (hit < best) best = hit;
  }
  return best;
}

function ellipseFreeDistance(ox: number, oy: number, ux: number, uy: number, s: Extract<SolidObstacle, { shape: 'ellipse' }>, radius: number): number {
  // Runtime collision uses normalized ellipse coordinates with radii (rx + bodyRadius, ry + bodyRadius).
  const rx = s.rx + radius, ry = s.ry + radius;
  if (!(rx > 0) || !(ry > 0)) return Infinity;
  const dx = ox - s.x, dy = oy - s.y;
  const c = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) - 1;
  if (c < 0) return 0;
  const a = (ux * ux) / (rx * rx) + (uy * uy) / (ry * ry);
  const b = 2 * ((dx * ux) / (rx * rx) + (dy * uy) / (ry * ry));
  if (a <= EPS) return Infinity;
  const disc = b * b - 4 * a * c;
  if (disc <= 0) return Infinity;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 ? t : Infinity;
}

/**
 * Forward travel (world px) before the centre of a body sphere of `bodyRadius` first enters the
 * strict interior of any supplied solid. Infinity means no collision ahead along the straight ray.
 * Invalid directions return 0; invalid solid records are ignored defensively.
 */
export function solidFreeTravel(origin: { x: number; y: number }, dir: { x: number; y: number }, solids: readonly SolidObstacle[] | undefined, bodyRadius = DEFAULT_SOLID_BODY_RADIUS): number {
  if (!origin || !dir || !finite(origin.x) || !finite(origin.y) || !finite(dir.x) || !finite(dir.y)) return 0;
  const dl = Math.hypot(dir.x, dir.y);
  if (!(dl > EPS) || !Array.isArray(solids) || solids.length === 0) return dl > EPS ? Infinity : 0;
  const ux = dir.x / dl, uy = dir.y / dl;
  const radius = nonNegative(bodyRadius, DEFAULT_SOLID_BODY_RADIUS);
  let best = Infinity;
  for (const s of solids) {
    if (!s || !finite(s.x) || !finite(s.y)) continue;
    let hit = Infinity;
    if (s.shape === 'circle' && finite(s.r) && s.r > 0) {
      hit = rayStrictDisk(origin.x, origin.y, ux, uy, s.x, s.y, s.r + radius);
    } else if (s.shape === 'rect' && finite(s.w) && finite(s.h) && s.w > 0 && s.h > 0) {
      hit = roundedRectFreeDistance(origin.x, origin.y, ux, uy, s, radius);
    } else if (s.shape === 'ellipse' && finite(s.rx) && finite(s.ry) && s.rx > 0 && s.ry > 0) {
      hit = ellipseFreeDistance(origin.x, origin.y, ux, uy, s, radius);
    }
    if (hit < best) best = hit;
  }
  return best;
}

/** Swept-circle heading check: forward collision-free travel must cover speed*horizon + margin. */
export function solidHeadingClearance(origin: { x: number; y: number }, dir: { x: number; y: number }, solids: readonly SolidObstacle[] | undefined, options: SolidHeadingOptions = {}): SolidHeadingClearance {
  const bodyRadius = nonNegative(options.bodyRadius, DEFAULT_SOLID_BODY_RADIUS);
  const margin = nonNegative(options.margin, DEFAULT_SOLID_MARGIN);
  const speed = nonNegative(options.speed, 160);
  const horizonSeconds = nonNegative(options.horizonSeconds, DEFAULT_SOLID_HORIZON_SECONDS);
  const freeDistance = solidFreeTravel(origin, dir, solids, bodyRadius);
  const requiredDistance = speed * horizonSeconds + margin;
  return { allowed: freeDistance >= requiredDistance - 1e-9, freeDistance, requiredDistance };
}

export function solidHeadingAllowed(origin: { x: number; y: number }, dir: { x: number; y: number }, solids: readonly SolidObstacle[] | undefined, options: SolidHeadingOptions = {}): boolean {
  return solidHeadingClearance(origin, dir, solids, options).allowed;
}
