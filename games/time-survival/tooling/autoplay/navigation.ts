/**
 * Online wall/obstacle-plane learning from real movement feedback only.
 *
 * Shared by the browser driver and the offline policy diagnostic harness so both see the same
 * locally observed blocking planes. Nothing here reads map data or simulator internals: the only
 * inputs are consecutive public player positions and the intended joystick heading.
 */
import type { Vec2 } from './types';
import type { NavContact } from './policy';

interface MotionSample {
  x: number; y: number;
  dx: number; dy: number;
  wall: number;
}

interface PendingContact {
  cx: number; cy: number; nx: number; ny: number; at: number; hits: number;
}

export interface LearnedWallContact {
  contact: NavContact;
  /** True only the first time this contact is confirmed; adjacent observations refresh it instead. */
  learned: boolean;
}

/**
 * Learn blocking half-planes from how the eight-way joystick actually moved the hero.
 * - A sustained stall (commanded motion, actual speed below 38 px/s) reveals the outward normal
 *   directly from the intended heading.
 * - Sliding along a wall makes the actual displacement tangent while the lost component points
 *   into the wall; the perpendicular with a positive dot into the intended heading is the normal.
 * Two consecutive matching observations within 500 ms are required before a plane is trusted.
 */
export class OnlineWallLearner {
  private list: NavContact[] = [];
  private prev: MotionSample | null = null;
  private stallMs = 0;
  private pending: PendingContact | null = null;

  /** Live contacts; callers must treat the returned array as read-only. */
  get contacts(): NavContact[] { return this.list; }

  reset(): void {
    this.list = [];
    this.prev = null;
    this.stallMs = 0;
    this.pending = null;
  }

  /** Forget the last motion sample and partial evidence, e.g. when the joystick is released. */
  clearInput(): void {
    this.prev = null;
    this.stallMs = 0;
    this.pending = null;
  }

  /** Remember the current observed position and the heading the joystick is being driven toward. */
  record(pos: Vec2, intended: Vec2 | null, nowMs: number): void {
    if (!intended || !isFiniteNumber(pos.x) || !isFiniteNumber(pos.y) || !isFiniteNumber(intended.x) || !isFiniteNumber(intended.y)) {
      this.prev = null;
      return;
    }
    this.prev = { x: pos.x, y: pos.y, dx: intended.x, dy: intended.y, wall: nowMs };
  }

  /**
   * Feed the next observed player position at wall-clock time nowMs. The previous recorded
   * position/heading supplies the commanded displacement. Returns a contact when this sample
   * confirms or refreshes one, otherwise null.
   */
  observe(pos: Vec2, radius: number, nowMs: number): LearnedWallContact | null {
    const prev = this.prev;
    if (!prev || !isFiniteNumber(pos.x) || !isFiniteNumber(pos.y)) { this.stallMs = 0; return null; }
    const dtMs = nowMs - prev.wall;
    if (dtMs < 25 || dtMs > 450) { this.stallMs = 0; return null; }
    const dx = pos.x - prev.x, dy = pos.y - prev.y;
    const dist = Math.hypot(dx, dy);
    const il = Math.hypot(prev.dx, prev.dy);
    if (il < 0.2 || dist > 90) { this.stallMs = 0; return null; }
    const ix = prev.dx / il, iy = prev.dy / il;
    const speed = dist / (dtMs / 1000);
    let normal: Vec2 | null = null;
    if (speed < 38) {
      this.stallMs += dtMs;
      if (this.stallMs >= 150) { normal = { x: ix, y: iy }; this.stallMs = 0; }
    } else {
      this.stallMs = 0;
      const tx = dx / dist, ty = dy / dist;
      const alignment = tx * ix + ty * iy;
      if (alignment < 0.94 && alignment > -0.2) {
        let nx = -ty, ny = tx;
        if (nx * ix + ny * iy < 0) { nx = -nx; ny = -ny; }
        const into = nx * ix + ny * iy;
        if (into >= 0.3) normal = { x: nx, y: ny };
      }
    }
    if (!normal) return null;
    const pad = Math.max(10, isFiniteNumber(radius) ? radius : 14);
    const cx = pos.x + normal.x * pad, cy = pos.y + normal.y * pad;
    const pend = this.pending;
    if (pend && nowMs - pend.at <= 500 && pend.nx * normal.x + pend.ny * normal.y > 0.94 && Math.hypot(pend.cx - cx, pend.cy - cy) < 70) {
      pend.hits++; pend.cx = cx; pend.cy = cy; pend.at = nowMs; pend.nx = normal.x; pend.ny = normal.y;
    } else {
      this.pending = { cx, cy, nx: normal.x, ny: normal.y, at: nowMs, hits: 1 };
      return null;
    }
    if (pend.hits < 2) return null;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const c = this.list[i];
      if (nowMs - c.at > 18000) { this.list.splice(i, 1); continue; }
      if (nowMs - c.at <= 2500 && Math.hypot(c.x - cx, c.y - cy) < 52 && c.nx * normal.x + c.ny * normal.y > 0.94) {
        c.x = cx; c.y = cy; c.at = nowMs;
        return { contact: { ...c }, learned: false };
      }
    }
    this.list.push({ x: cx, y: cy, nx: normal.x, ny: normal.y, at: nowMs });
    if (this.list.length > 56) this.list.splice(0, this.list.length - 56);
    return { contact: { ...this.list[this.list.length - 1] }, learned: true };
  }
}

function isFiniteNumber(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n);
}
