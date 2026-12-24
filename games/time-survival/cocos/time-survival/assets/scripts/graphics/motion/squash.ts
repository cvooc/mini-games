/** Generic deterministic hero motion evaluator (docs/20 §3.2). No RNG, no rule state, visual ticks only. */
import type { Vec2 } from '../contract';
import type { DustKind, HeroMotionProfile } from './hero-profiles';

export const HERO_MOTION_HZ = 60;
const LIFT_END = 0.20;
const LAND_PHASE = 0.50;
const SETTLE_TICKS = 4;
const REBOUND_DAMPING = 0.45;

export interface MotionInput { readonly moving: boolean; readonly dirX: number; readonly dirY: number; readonly reducedMotion?: boolean }
export interface DustEvent { readonly kind: DustKind; readonly count: number; readonly atFoot: true }
export interface MotionFrame {
  readonly tick: number;
  readonly moving: boolean;
  readonly facing: -1 | 1;
  readonly beatIndex: number;
  /** -1 while idle; otherwise 0..periodTicks-1 within the current step beat. */
  readonly beatTick: number;
  readonly beatPhase: number;
 /** Anisotropic stretch about `axisRad`; `scaleAlong * scalePerp === 1` for pure stretch/squash. */
  readonly scaleAlong: number;
  readonly scalePerp: number;
  /** Screen-space axis along which the anisotropic scale is applied (radians); always vertical (-PI/2). */
  readonly axisRad: number;
  /** Always 0: heroes stay upright (no roll/tilt); direction is expressed by facing mirror only. */
  readonly rotationRad: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly landed: boolean;
  readonly dust: DustEvent | null;
  readonly afterimageLayers: number;
}

function smoothstep(t: number): number { return t * t * (3 - 2 * t); }
function frac(x: number): number { return x - Math.floor(x); }

function landTickOf(profile: HeroMotionProfile): number { return Math.ceil(profile.periodTicks * LAND_PHASE); }

export class HeroMotion {
  readonly profile: HeroMotionProfile;
  private tick = 0;
  private beatIndex = 0;
  private beatStart = 0;
  private active = false;
  private facing: -1 | 1 = 1;
  private dirX = 0;
  private dirY = -1;
  private idleTicks = SETTLE_TICKS;
  private settleFrom: { along: number; perp: number; axisRad: number; rot: number; offX: number; offY: number } = { along: 1, perp: 1, axisRad: -Math.PI / 2, rot: 0, offX: 0, offY: 0 };
  private lastDustTick = -1;
  private lastTickWasMoving = false;

  constructor(profile: HeroMotionProfile) { this.profile = profile; }

  /** Reset after background/foreground switch: next movement starts from a fresh beat at 1.0. */
  reset(): void {
    this.active = false; this.idleTicks = SETTLE_TICKS; this.beatStart = 0; this.beatIndex = 0;
    this.dirX = 0; this.dirY = -1; this.lastDustTick = -1; this.lastTickWasMoving = false;
    this.settleFrom = { along: 1, perp: 1, axisRad: -Math.PI / 2, rot: 0, offX: 0, offY: 0 };
  }

  /** Advance exactly one visual tick (1/60 s); visual-only, deterministic. */
  step(input: MotionInput): MotionFrame {
    this.tick++;
    const profile = this.profile;
    const reduced = input.reducedMotion === true;
    if (input.moving) {
      const len = Math.hypot(input.dirX, input.dirY);
      // Facing is a horizontal mirror only: vertical/diagonal input never flips by its Y sign, and pure
      // vertical movement keeps the previous left/right facing instead of snapping back to default.
      if (len > 1e-6) { this.dirX = input.dirX / len; this.dirY = input.dirY / len; if (Math.abs(this.dirX) > 1e-6) this.facing = this.dirX < 0 ? -1 : 1; }
      if (!this.active) { this.active = true; this.beatStart = this.tick; }
      this.idleTicks = 0;
      this.lastTickWasMoving = true;
      const elapsed = this.tick - this.beatStart;
      const period = profile.periodTicks;
      if (elapsed >= period) {
        const skip = Math.floor(elapsed / period);
        this.beatIndex += skip; this.beatStart += skip * period;
      }
      const beatTick = this.tick - this.beatStart;
      return this.evaluateBeat(beatTick, reduced);
    }
    // Idle: settle within 4 ticks; abandon the beat without emitting landing dust.
    if (this.active) {
      const last = this.lastMovingFrame;
      this.settleFrom = { along: last.along, perp: last.perp, axisRad: last.axisRad, rot: last.rot, offX: last.offX, offY: last.offY };
      this.active = false; this.idleTicks = 0;
    }
    this.lastTickWasMoving = false;
    this.idleTicks = Math.min(SETTLE_TICKS, this.idleTicks + 1);
    const k = smoothstep(this.idleTicks / SETTLE_TICKS);
    const from = this.settleFrom;
    const e = 1 - k;
    return Object.freeze({
      tick: this.tick, moving: false, facing: this.facing, beatIndex: this.beatIndex, beatTick: -1, beatPhase: -1,
      scaleAlong: 1 + (from.along - 1) * e, scalePerp: 1 + (from.perp - 1) * e, axisRad: from.axisRad,
      rotationRad: from.rot * e, offsetX: from.offX * e, offsetY: from.offY * e,
      landed: false, dust: null, afterimageLayers: 0,
    });
  }

  private lastMovingFrame: { along: number; perp: number; axisRad: number; rot: number; offX: number; offY: number } = { along: 1, perp: 1, axisRad: -Math.PI / 2, rot: 0, offX: 0, offY: 0 };

  private evaluateBeat(beatTick: number, reduced: boolean): MotionFrame {
    const p = this.profile;
    const T = p.periodTicks;
    const phase = beatTick / T;
    const landTick = landTickOf(p);
    // Every beat deforms on the screen-vertical axis only (lift/stretch, landing squash, rebound).
    // Never rotate around the movement direction: eight-way movement must not roll or flip the sprite.
    let along = 1; let perp = 1; const axisRad = -Math.PI / 2;
    let offX = 0; let offY = 0; let landed = false; let dust: DustEvent | null = null;
    if (beatTick === landTick) {
      // Touchdown: screen-vertical squash, foot anchor fixed, volume conserved.
      landed = true;
      const q = p.squash;
      along = 1 - q; perp = 1 / (1 - q);
      let count = p.dustCount;
      if (reduced) count = Math.floor(count / 2);
      if (count > 0 && this.lastDustTick !== this.tick) {
        dust = Object.freeze({ kind: p.dustKind, count, atFoot: true });
        this.lastDustTick = this.tick;
      }
    } else if (beatTick > landTick) {
      // Rebound: exactly `rebounds` damped overshoot peaks over the remaining ticks, ending at 1.0.
      const remaining = T - landTick;
      const j = beatTick - landTick; // 1..remaining-1 within the beat; next beat starts fresh.
      const u = j / (remaining - 1); // first rebound tick .. last tick of beat (=1.0 settle)
      const scaled = u * p.rebounds;
      const i = Math.min(p.rebounds - 1, Math.floor(scaled));
      let local = scaled - i;
      if (i === p.rebounds - 1) local = Math.min(1, local);
      const amp = p.squash * Math.pow(REBOUND_DAMPING, i);
      const sign = i % 2 === 0 ? 1 : -1;
      const d = sign * amp * Math.sin(Math.PI * local);
      along = 1 + d; perp = 1 / (1 + d);
      if (Math.abs(d) < 1e-9) { along = 1; perp = 1; }
    } else if (phase < LIFT_END) {
      const e = smoothstep(phase / LIFT_END);
      along = 1 + p.stretch * e; perp = 1 / along;
      offY = -p.hopPx * e;
    } else {
      // Airborne: hold the stretch, lower the visual hop along a parabola back to 0.
      const u = (phase - LIFT_END) / (LAND_PHASE - LIFT_END);
      along = 1 + p.stretch; perp = 1 / along;
      offY = -p.hopPx * (1 - u * u);
    }
    this.lastMovingFrame = { along, perp, axisRad, rot: 0, offX, offY };
    const layers = reduced ? 0 : p.afterimageLayers;
    return Object.freeze({
      tick: this.tick, moving: true, facing: this.facing, beatIndex: this.beatIndex, beatTick, beatPhase: phase,
      scaleAlong: along, scalePerp: perp, axisRad, rotationRad: 0, offsetX: offX, offsetY: offY,
      landed, dust, afterimageLayers: layers,
    });
  }
}

/** Shadow stays at the logical foot position; only its width follows squash mildly. */
export function shadowWidthFor(frame: MotionFrame, baseWidth: number): number {
  if (frame.landed) return baseWidth * 1.12;
  return baseWidth * (1 - Math.min(0.35, Math.abs(frame.offsetY) / 24) * 0.5);
}

/** Logical position is never changed by motion; this is the visual draw offset only. */
export function visualPosition(logical: Vec2, frame: MotionFrame): Vec2 {
  return { x: logical.x + frame.offsetX, y: logical.y + frame.offsetY };
}

export function beatsPerSecond(profile: HeroMotionProfile): number { return HERO_MOTION_HZ / profile.periodTicks; }
export function afterimageLagTicks(profile: HeroMotionProfile): number { return Math.max(1, Math.round((profile.afterimageMs / 1000) * HERO_MOTION_HZ)); }
export function volumeProduct(frame: Pick<MotionFrame, 'scaleAlong' | 'scalePerp'>): number { return frame.scaleAlong * frame.scalePerp; }
/** Returns the fractional phase within the current beat for arbitrary tick offsets (test helper, pure). */
export function beatPhaseOf(profile: HeroMotionProfile, beatTick: number): number { return frac(beatTick / profile.periodTicks); }
