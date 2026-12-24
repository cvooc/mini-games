/** Optional facade bridging HeroMotion + AfterimageHistory + DustPool for one actor. Visual ticks only; logic positions stay external. */
import type { Ctx2D, GfxImage } from '../contract';
import { drawFrame, type FrameDrawOptions, type SpriteDeformation } from '../sprites';
import type { SpriteStore } from '../atlas';
import type { ThemeTokens } from '../theme/skin01';
import { HERO_MOTION_PROFILES, type HeroMotionKey } from './hero-profiles';
import { HeroMotion, type MotionFrame } from './squash';
import { AfterimageHistory, type AfterimageSample } from './afterimage';
import { DustPool } from '../fx/particles';

export interface HeroActorStepInput { readonly x: number; readonly y: number; readonly moving: boolean; readonly dirX: number; readonly dirY: number; readonly reducedMotion?: boolean; readonly lowEnd?: boolean }
export interface HeroActorStepResult { readonly frame: MotionFrame; readonly afterimages: AfterimageSample[]; readonly dustEmitted: number }
export interface HeroActorOptions { readonly profileKey: HeroMotionKey; readonly reducedMotion?: boolean; readonly lowEnd?: boolean }
export function heroDeformation(frame: MotionFrame): SpriteDeformation {
  // Screen-axis-only deformation: vertical lift/squash maps to scaleY, its volume-compensating
  // horizontal widening maps to scaleX. Deliberately never emits axisRad/rotationRad: the shared
  // sprite transform rotates around an axis and misreads flips there, which rolled/turned heroes
  // upside-down on vertical or diagonal movement. With scaleX/scaleY the sprite stays upright and
  // flipX remains a pure left/right mirror.
  if (Math.abs(frame.scaleAlong - 1) < 1e-9 && Math.abs(frame.scalePerp - 1) < 1e-9) return {};
  return { scaleX: frame.scalePerp, scaleY: frame.scaleAlong };
}

export class HeroActor {
  readonly profileKey: HeroMotionKey;
  readonly motion: HeroMotion;
  readonly history: AfterimageHistory;
  readonly dust = new DustPool(32);
  readonly reducedMotion: boolean;
  readonly lowEnd: boolean;
  private tick = 0; private lastDustTick = -1; private lastPos = { x: 0, y: 0 }; private lastMoving = false;
  constructor(options: HeroActorOptions) {
    this.profileKey = options.profileKey; const profile = HERO_MOTION_PROFILES[options.profileKey];
    this.motion = new HeroMotion(profile); this.reducedMotion = options.reducedMotion === true; this.lowEnd = options.lowEnd === true;
    const cap = Math.max(8, Math.ceil(profile.afterimageMs / 16.67) * (profile.afterimageLayers + 1) + 2);
    this.history = new AfterimageHistory(cap);
  }
  /** Advance one 60 Hz visual tick. Emits dust only on a real landing tick; idle never emits dust. */
  step(input: HeroActorStepInput): HeroActorStepResult {
    this.tick++;
    const reduced = input.reducedMotion === true || this.reducedMotion;
    const frame = this.motion.step({ moving: input.moving, dirX: input.dirX, dirY: input.dirY, reducedMotion: reduced || this.lowEnd });
    this.lastPos = { x: input.x, y: input.y }; this.lastMoving = input.moving;
    this.history.push(input.x, input.y, this.tick);
    let emitted = 0;
    if (frame.landed && frame.dust && this.lastDustTick !== frame.tick) {
      this.lastDustTick = frame.tick;
      const base = HERO_MOTION_PROFILES[this.profileKey];
      emitted = this.dust.emit(frame.dust.kind, frame.dust.count, input.x, input.y, this.tick, frame.tick * 131 + base.periodTicks, false);
    }
    const layers = reduced || this.lowEnd ? 0 : frame.afterimageLayers;
    const afterimages = this.history.sample(input.moving, layers, Math.max(1, Math.round((HERO_MOTION_PROFILES[this.profileKey].afterimageMs / 1000) * 60)));
    return { frame, afterimages, dustEmitted: emitted };
  }
  /** Draws afterimages then dust (caller draws the actor sprite between them as layer order requires). */
  renderAfterimages(ctx: Ctx2D, store: SpriteStore, image: GfxImage, queryId: string, samples: readonly AfterimageSample[], scale: number, opts: Omit<FrameDrawOptions, 'alpha'> = {}): number {
    let n = 0;
    for (const s of samples) {
      const rect = store.resolve(queryId); if (!rect) break;
      drawFrame(ctx, image, rect, s.x, s.y, scale, { ...opts, alpha: s.alpha }); n++;
    }
    return n;
  }
  renderDust(ctx: Ctx2D, theme: ThemeTokens): number { return this.dust.render(ctx, this.tick, theme); }
  reset(): void { this.motion.reset(); this.history.reset(); this.dust.reset(); this.tick = 0; this.lastDustTick = -1; this.lastPos = { x: 0, y: 0 }; this.lastMoving = false; }
  get currentTick(): number { return this.tick; }
  get logicalPosition(): { readonly x: number; readonly y: number } { return this.lastPos; }
  get moving(): boolean { return this.lastMoving; }
}
