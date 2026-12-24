/** docs/21 hit feedback adapter: HF0-HF3 tiering, target squash, visual-only FX hold, optional white-flash silhouette, world shake and damage numbers.
 * Pure presentation state. Never mutates rules, never pauses logic, never uses RNG. */
import type { AtlasIndex } from '../atlas';
import { GraphicsError, type Ctx2D, type GfxImage, type PixelBridge, type StageSettings } from '../contract';
import type { SpriteDeformation } from '../sprites';
import { drawFrame } from '../sprites';
import { SKIN01, type ThemeTokens } from '../theme/skin01';
import { DamageNumberPool } from '../fx/damage-numbers';
import { ScreenShake, type ShakeOffset } from '../fx/shake';
import { drawPixelFx } from './recipes';
import { createSilhouetteCache, readTilePixels, type SilhouetteCache } from './silhouette';
import { getPixelFxModule, isWhitelistedPixelFx, resolveSemanticFxTag, type PixelFxId, type SemanticFxTag } from './whitelist';
import type { HitFeedbackInput, HitFlag, ImpactTier, MassClass } from './types';
import { getUpstreamFxMeta } from './upstream';
import { UpstreamFxPlayer, UpstreamFxRenderer, canUseUpstreamRenderer, type UpstreamRendererDiagnostics } from './upstream-renderer';

export type { HitFeedbackInput } from './types';
export interface FeedbackTierSpec {
  readonly flashTicks: number; readonly flashAlpha: number; readonly squash: number;
  readonly holdTicks: number; readonly rebounds: number; readonly fxHoldTicks: number;
  readonly shakeAmp: number; readonly shakeTicks: number;
}
/** docs/21 §4 HF0..HF3 (immutable data). */
export const FEEDBACK_TIERS: readonly FeedbackTierSpec[] = Object.freeze([
  Object.freeze({ flashTicks: 0, flashAlpha: 0, squash: 0, holdTicks: 0, rebounds: 0, fxHoldTicks: 0, shakeAmp: 0, shakeTicks: 0 }),
  Object.freeze({ flashTicks: 1, flashAlpha: 0.65, squash: 0.04, holdTicks: 1, rebounds: 1, fxHoldTicks: 1, shakeAmp: 1, shakeTicks: 3 }),
  Object.freeze({ flashTicks: 1, flashAlpha: 0.80, squash: 0.08, holdTicks: 2, rebounds: 2, fxHoldTicks: 2, shakeAmp: 2, shakeTicks: 5 }),
  Object.freeze({ flashTicks: 2, flashAlpha: 0.85, squash: 0.14, holdTicks: 3, rebounds: 2, fxHoldTicks: 3, shakeAmp: 3, shakeTicks: 7 }),
]);
export const HIT_FEEDBACK_COOLDOWN_TICKS = 6;
export const MASS_FACTORS: Readonly<Record<MassClass, number>> = Object.freeze({ light: 1, normal: 1, heavy: 0.6, boss: 0.35 });
export const FX_HOLD_TICKS_MAX = 4;
export const PIXELFX_CONCURRENCY_MAX = 8;
export const PIXELFX_LARGE_MAX = 2;
export const PIXELFX_MEMORY_LIMIT = 4 * 1024 * 1024;
export const PIXELFX_SCRATCH_BYTES = 1024 * 1024;
export const FX_STOP_FADE_TICKS = 6;
export const PULSE_TICKS = 3;
export const PULSE_SCALE_KEYS: readonly number[] = Object.freeze([1, 1.06, 1]);
export const HOLD_SCALE_X_FACTOR = 0.55;
export const REBOUND_FIRST_FACTOR = 0.45;
export const REBOUND_SECOND_FACTOR = -0.20;

export type FlashMode = 'none' | 'silhouette' | 'pulse';
export interface TargetPoseView {
  readonly targetKey: string; readonly tick: number;
  readonly squashActive: boolean; readonly squashX: number; readonly squashY: number;
  readonly flashMode: FlashMode; readonly flashActive: boolean; readonly flashAlpha: number;
  readonly pulseActive: boolean; readonly pulseScale: number;
  readonly hitX: number; readonly hitY: number;
}
export interface FeedbackStats {
  submitted: number; fullFeedback: number; minorHits: number; nonPrimaryHits: number; playerHits: number; killHits: number;
  fxSpawned: number; fxDropped: number; fxEvicted: number; fxReusedFrames: number; fxStopFades: number;
  silhouetteFlashes: number; pulseFallbacks: number; pixelfxDisabled: boolean;
}
export interface HitFeedbackManagerOptions {
  readonly theme?: ThemeTokens; readonly settings?: StageSettings;
  readonly bridge?: PixelBridge | null; readonly atlas?: AtlasIndex | null;
  readonly tilePixels?: ((queryId: string) => Uint8ClampedArray | null) | null;
  readonly silhouette?: SilhouetteCache;
}
interface PoseState {
  targetKey: string; hitX: number; hitY: number;
  squashStartTick: number; squashTicks: number; s: number; holdTicks: number; rebounds: number;
  flashStartTick: number; flashTicks: number; flashAlpha: number; flashMode: FlashMode; pulseStartTick: number;
  endTick: number; kill: boolean;
}
interface FxInstance {
  active: boolean; fxId: PixelFxId; large: boolean; priority: 0 | 1; memoryBytes: number; durationTicks: number;
  startTick: number; holdTicks: number; x: number; y: number; seed: number; seq: number; lastRenderedAge: number;
  fadeOutAt: number | null; player: UpstreamFxPlayer | null;
}
interface MinorSpark { active: boolean; startTick: number; x: number; y: number; seed: number; }
export type PixelFxBackend = 'upstream' | 'recipes';

export class HitFeedbackManager {
  theme: ThemeTokens;
  readonly silhouette: SilhouetteCache;
  readonly shake = new ScreenShake();
  readonly damageNumbers = new DamageNumberPool();
  stats: FeedbackStats = HitFeedbackManager.emptyStats();
  private readonly bridge: PixelBridge | null;
  private readonly atlas: AtlasIndex | null;
  private readonly tilePixels: ((queryId: string) => Uint8ClampedArray | null) | null;
  private readonly upstream: UpstreamFxRenderer | null;
  private settings: StageSettings;
  private pending: HitFeedbackInput[] = [];
  private readonly poses = new Map<string, PoseState>();
  private readonly lastFullTick = new Map<string, number>();
  private readonly fxPool: FxInstance[] = [];
  private readonly sparks: MinorSpark[] = [];
  private fxSeq = 0;
  private sparkCursor = 0;
  private fxEnabled = true;
  private currentTick = 0;

  constructor(options: HitFeedbackManagerOptions = {}) {
    this.theme = options.theme ?? SKIN01;
    this.settings = { screenShake: options.settings?.screenShake !== false, damageNumbers: options.settings?.damageNumbers !== false, reducedMotion: options.settings?.reducedMotion === true, lowEnd: options.settings?.lowEnd === true };
    this.bridge = options.bridge ?? null; this.atlas = options.atlas ?? null;
    this.tilePixels = options.tilePixels ?? null;
    this.upstream = canUseUpstreamRenderer(this.bridge) ? new UpstreamFxRenderer(this.bridge) : null;
    this.silhouette = options.silhouette ?? createSilhouetteCache(this.bridge);
    for (let i = 0; i < PIXELFX_CONCURRENCY_MAX; i++) this.fxPool.push(this.blankFx());
    for (let i = 0; i < 32; i++) this.sparks.push({ active: false, startTick: 0, x: 0, y: 0, seed: 0 });
  }
  private static emptyStats(): FeedbackStats {
    return { submitted: 0, fullFeedback: 0, minorHits: 0, nonPrimaryHits: 0, playerHits: 0, killHits: 0, fxSpawned: 0, fxDropped: 0, fxEvicted: 0, fxReusedFrames: 0, fxStopFades: 0, silhouetteFlashes: 0, pulseFallbacks: 0, pixelfxDisabled: false };
  }
  private blankFx(): FxInstance {
    return { active: false, fxId: 'impacts/hit-spark', large: false, priority: 1, memoryBytes: 0, durationTicks: 0, startTick: 0, holdTicks: 0, x: 0, y: 0, seed: 0, seq: 0, lastRenderedAge: -1, fadeOutAt: null, player: null };
  }
  getSettings(): Readonly<StageSettings> { return { ...this.settings }; }
  get tick(): number { return this.currentTick; }
  /** Upstream is the normal path only with a frame-sized pixel bridge; small/absent bridges use the explicit recipes fallback. */
  get fxBackend(): PixelFxBackend { return this.upstream ? 'upstream' : 'recipes'; }
  /** Diagnostic counters only: compositions/uploads/draws and the single shared scratch. */
  get upstreamDiagnostics(): UpstreamRendererDiagnostics | null { return this.upstream?.diagnostics ?? null; }
  /** Settings are visual-only toggles from the UI/platform layer. UI10 shake off zeroes offsets only; damageNumbers off stops drawing numbers; reduced motion/low-end drop silhouette. */
  setSettings(patch: Partial<StageSettings>): void {
    if (patch.screenShake !== undefined) this.settings.screenShake = patch.screenShake;
    if (patch.damageNumbers !== undefined) this.settings.damageNumbers = patch.damageNumbers;
    if (patch.reducedMotion !== undefined) this.settings.reducedMotion = patch.reducedMotion;
    if (patch.lowEnd !== undefined) this.settings.lowEnd = patch.lowEnd;
  }
  /** Queue one hit event; hits are combined on advance(tick). Caller must not alter rule state from feedback. */
  submit(hit: HitFeedbackInput): void {
    if (!Number.isFinite(hit.tick) || !Number.isFinite(hit.hitSeq) || !Number.isFinite(hit.amount) || !Number.isFinite(hit.x) || !Number.isFinite(hit.y) || typeof hit.targetKey !== 'string') throw new GraphicsError('CONFIG_ERROR', 'invalid HitFeedback input');
    this.stats.submitted++;
    this.pending.push(hit);
  }

  advance(tick: number): void {
    if (!Number.isFinite(tick)) throw new GraphicsError('CONFIG_ERROR', 'advance(tick) requires a finite tick');
    this.currentTick = tick;
    if (this.silhouette.status === 'failed') this.disablePixelFx();
    this.damageNumbers.update(tick);
    const due: HitFeedbackInput[] = []; const future: HitFeedbackInput[] = [];
    for (const h of this.pending) {
      if (h.tick <= tick) due.push(h.tick === tick ? h : { ...h, tick }); else future.push(h);
    }
    this.pending = future;
    if (due.length > 0) {
      due.sort((a, b) => a.hitSeq - b.hitSeq);
      // Damage numbers are spawned for every hit, including cooldown/dot hits.
      for (const hit of due) this.damageNumbers.spawn({ tick, hitSeq: hit.hitSeq, targetKey: hit.targetKey, amount: hit.amount, x: hit.x, y: hit.y, flags: hit.flags, smallRepeat: hit.smallRepeat }, this.settings.damageNumbers);
      this.processGroups(tick, due);
    }
    this.expire(tick);
    this.shake.advance(tick);
  }

  private processGroups(tick: number, due: HitFeedbackInput[]): void {
    interface Group { key: string; hits: HitFeedbackInput[]; tier: ImpactTier; kill: boolean; player: boolean; flags: Set<HitFlag>; primaryHint: boolean; }
    const groups = new Map<string, Group>();
    for (const hit of due) {
      let g = groups.get(hit.targetKey);
      if (!g) { g = { key: hit.targetKey, hits: [], tier: 0, kill: false, player: false, flags: new Set<HitFlag>(), primaryHint: false }; groups.set(hit.targetKey, g); }
      g.hits.push(hit);
      g.tier = Math.max(g.tier, this.tierFor(hit)) as ImpactTier;
      if (hit.isPlayer === true) g.player = true;
      if (hit.aoePrimary === true) g.primaryHint = true;
      for (const f of hit.flags ?? []) {
        g.flags.add(f);
        if (f === 'dot' || f === 'multi' || f === 'repeat') g.tier = 0;
        if (f === 'kill') g.kill = true;
      }
    }
    const ordered = Array.from(groups.values()).sort((a, b) => (a.hits[0]!.hitSeq) - (b.hits[0]!.hitSeq));
    const eligible = ordered.filter((g) => g.tier > 0 && this.cooldownReady(g.key, tick));
    let primaryKey: string | null = null;
    if (eligible.length > 0) primaryKey = (eligible.find((g) => g.primaryHint) ?? eligible[0]!).key;
    for (const g of ordered) {
      const base = g.hits[0]!;
      if (g.tier === 0 || !this.cooldownReady(g.key, tick)) {
        this.addMinorSpark(base.x, base.y, tick, base.hitSeq);
        this.stats.minorHits++;
        continue;
      }
      this.lastFullTick.set(g.key, tick);
      if (g.key !== primaryKey) {
        // Same-frame AOE secondary target: flash only, no squash/hold/shake/fx.
        this.stats.nonPrimaryHits++;
        const spec = FEEDBACK_TIERS[g.tier]!;
        const allowFlash = !g.kill || base.fading === true;
        if (allowFlash) this.setPose(g.key, base, tick, 0, 0, 0, spec.flashTicks, g.player ? 0.75 : spec.flashAlpha, g.kill);
        this.addMinorSpark(base.x, base.y, tick, base.hitSeq);
        continue;
      }
      this.stats.fullFeedback++;
      if (g.player) {
        this.stats.playerHits++;
        this.lastFullTick.set(g.key, tick);
        this.setPose(g.key, base, tick, 0, 0, 0, 2, 0.75, false);
        this.shake.request(2, 5);
        continue;
      }
      const spec = FEEDBACK_TIERS[g.tier]!;
      const factor = MASS_FACTORS[base.massClass ?? 'normal'] ?? 1;
      let s = spec.squash * factor;
      let holdTicks = spec.holdTicks; let rebounds = spec.rebounds;
      if (g.kill) {
        s = 0; holdTicks = 0; rebounds = 0;
      } else {
        const prev = this.poses.get(g.key);
        if (prev && prev.s > 0 && prev.squashTicks > 0 && tick >= prev.squashStartTick && tick < prev.squashStartTick + prev.squashTicks) {
          s = Math.max(prev.s, s); // new hit while rebounding after cooldown: keep larger s, restart hold
        }
      }
      const allowFlash = !g.kill || base.fading === true;
      this.setPose(g.key, base, tick, s, holdTicks, rebounds, allowFlash ? spec.flashTicks : 0, allowFlash ? spec.flashAlpha : 0, g.kill);
      if (spec.shakeAmp > 0) this.shake.request(spec.shakeAmp, spec.shakeTicks);
      if (g.kill) this.stats.killHits++;
      // Single-hit FX only for hits passing cooldown and starting this tick; kill effects are never held.
      const fxHold = (g.kill || this.settings.lowEnd) ? 0 : spec.fxHoldTicks;
      this.spawnHitFx(g, base, tick, fxHold);
    }
  }

  private tierFor(hit: HitFeedbackInput): ImpactTier {
    const cls = hit.impactClass;
    if (cls === 'light') return 1;
    if (cls === 'medium') return 2;
    if (cls === 'heavy') return 3;
    return 1; // missing/unknown impactClass defaults to HF1
  }
  private cooldownReady(key: string, tick: number): boolean {
    const last = this.lastFullTick.get(key);
    return last === undefined || tick - last >= HIT_FEEDBACK_COOLDOWN_TICKS;
  }
  private flashCandidate(): FlashMode {
    if (this.silhouette.status !== 'ready') return 'pulse';
    if (this.settings.lowEnd === true || this.settings.reducedMotion === true) return 'pulse';
    return 'silhouette';
  }
  private setPose(key: string, hit: HitFeedbackInput, tick: number, s: number, holdTicks: number, rebounds: number, flashTicks: number, flashAlpha: number, kill: boolean): void {
    const squashTicks = s > 0 ? holdTicks + 2 * rebounds : 0;
    const flashMode: FlashMode = flashTicks > 0 ? this.flashCandidate() : 'none';
    const endTick = Math.max(tick + squashTicks, tick + Math.max(flashTicks, flashTicks > 0 ? PULSE_TICKS : 0));
    this.poses.set(key, { targetKey: key, hitX: hit.x, hitY: hit.y, squashStartTick: tick, squashTicks, s, holdTicks, rebounds, flashStartTick: tick, flashTicks, flashAlpha, flashMode, pulseStartTick: tick, endTick, kill });
  }

  /** Target squash/pulse at tick. Returns identity when the target has no pose. */
  targetPose(targetKey: string, tick: number = this.currentTick): TargetPoseView | null {
    const p = this.poses.get(targetKey);
    if (!p) return null;
    const sq = this.squashAt(p, tick);
    const mode = this.flashModeAt(p);
    const fe = tick - p.flashStartTick;
    const flashActive = p.flashTicks > 0 && mode !== 'none' && fe >= 0 && fe < p.flashTicks;
    const pe = tick - p.pulseStartTick;
    const pulseActive = mode === 'pulse' && pe >= 0 && pe < PULSE_TICKS;
    return { targetKey, tick, squashActive: sq.active, squashX: sq.x, squashY: sq.y, flashMode: mode, flashActive, flashAlpha: flashActive || (mode === 'pulse' && pulseActive) ? p.flashAlpha : 0, pulseActive, pulseScale: pulseActive ? PULSE_SCALE_KEYS[pe]! : 1, hitX: p.hitX, hitY: p.hitY };
  }
  /** docs/21 §5.1 hold → rebound peaks. Each overshoot occupies 2 ticks: first peak, second identity. */
  private squashAt(p: PoseState, tick: number): { active: boolean; x: number; y: number } {
    const e = tick - p.squashStartTick;
    if (p.s === 0 || p.squashTicks === 0 || e < 0 || e >= p.squashTicks) return { active: false, x: 1, y: 1 };
    if (e < p.holdTicks) return { active: true, x: 1 + HOLD_SCALE_X_FACTOR * p.s, y: 1 - p.s };
    const re = e - p.holdTicks;
    const i = Math.floor(re / 2); const inOvershoot = re % 2;
    if (inOvershoot === 1 || i >= p.rebounds) return { active: false, x: 1, y: 1 };
    const d = (i % 2 === 0 ? REBOUND_FIRST_FACTOR : REBOUND_SECOND_FACTOR) * p.s;
    return { active: true, x: 1 - HOLD_SCALE_X_FACTOR * d, y: 1 + d };
  }
  private flashModeAt(p: PoseState): FlashMode {
    if (p.flashMode === 'none' || p.flashTicks <= 0) return 'none';
    if (p.flashMode === 'silhouette') {
      if (this.settings.lowEnd === true || this.settings.reducedMotion === true || this.silhouette.status !== 'ready') return 'pulse';
      return 'silhouette';
    }
    return 'pulse';
  }
  private expire(tick: number): void {
    for (const [key, p] of this.poses) if (tick >= p.endTick) this.poses.delete(key);
    for (const s of this.sparks) if (s.active && tick - s.startTick >= 4) s.active = false;
    for (const inst of this.fxPool) {
      if (!inst.active) continue;
      if (inst.fadeOutAt !== null) {
        if (tick - inst.fadeOutAt >= FX_STOP_FADE_TICKS) this.releaseFx(inst);
        continue;
      }
      if (tick >= 0) {
        const age = this.effectiveAge(inst, tick);
        if (age >= inst.durationTicks) this.releaseFx(inst);
      }
    }
    if (this.silhouette.status === 'failed') this.disablePixelFx();
  }
  /** docs/21 §5.3 effective local age: contact frame is frozen 0 for H hold ticks; after hold t continues from 0 + 1 tick (no reset/replay). */
  private effectiveAge(inst: FxInstance, tick: number): number {
    const e = tick - inst.startTick;
    if (e < 0) return -1;
    if (inst.holdTicks <= 0) return e;
    if (e < inst.holdTicks) return 0;
    return e - inst.holdTicks + 1;
  }
  private isHeld(inst: FxInstance, tick: number): boolean {
    if (inst.holdTicks <= 0) return false;
    const e = tick - inst.startTick;
    return e >= 0 && e < inst.holdTicks;
  }

  private spawnHitFx(g: GroupLike, base: HitFeedbackInput, tick: number, holdTicks: number): void {
    if (!this.fxEnabled || this.silhouette.status === 'failed') return;
    let fxId: PixelFxId | null;
    if (base.feedbackTag !== undefined) fxId = resolveSemanticFxTag(base.feedbackTag);
    else fxId = g.tier >= 3 ? 'impacts/crit-hit' : g.tier === 2 ? 'impacts/blunt-hit' : 'impacts/hit-spark';
    if (!fxId || !isWhitelistedPixelFx(fxId)) return;
    const info = getPixelFxModule(fxId);
    const upstreamMeta = this.upstream ? getUpstreamFxMeta(fxId) : null;
    const fxMemoryBytes = upstreamMeta?.memoryBytes ?? info.memoryBytes;
    const fxDurationTicks = upstreamMeta?.durationTicks ?? info.durationTicks;
    // Large instances may not displace two held large instances: reject this optional fx only.
    if (info.large) {
      const larges = this.fxPool.filter((i) => i.active && i.large);
      while (larges.length >= PIXELFX_LARGE_MAX) {
        const victim = this.chooseVictim(larges.map((i) => i) , true);
        if (!victim) { this.stats.fxDropped++; return; }
        this.releaseFx(victim); this.stats.fxEvicted++; larges.splice(larges.indexOf(victim), 1);
      }
    }
    while (this.activeFxCount >= PIXELFX_CONCURRENCY_MAX) {
      const victim = this.chooseVictim(this.fxPool.filter((i) => i.active), false);
      if (!victim) { this.stats.fxDropped++; return; }
      this.releaseFx(victim); this.stats.fxEvicted++;
    }
    while (PIXELFX_SCRATCH_BYTES + this.fxInstanceBytes() + fxMemoryBytes > PIXELFX_MEMORY_LIMIT) {
      const victim = this.chooseVictim(this.fxPool.filter((i) => i.active), false);
      if (!victim) { this.stats.fxDropped++; return; }
      this.releaseFx(victim); this.stats.fxEvicted++;
    }
    const slot = this.fxPool.find((i) => !i.active);
    if (!slot) { this.stats.fxDropped++; return; }
    // Global concurrent held cap: excess hold degrades to an unheld instance, never drops the hit spark automatically unless other caps apply.
    let hold = holdTicks;
    if (hold > 0 && this.heldFxCount(tick) >= FX_HOLD_TICKS_MAX) hold = 0;
    this.fxSeq++;
    const seed = ((base.hitSeq | 0) ^ Math.imul(this.fxSeq, 0x9e3779b1)) | 0;
    let player: UpstreamFxPlayer | null = null;
    if (this.upstream) {
      try { player = this.upstream.createPlayer(fxId, seed, this.theme); }
      catch { this.disablePixelFx(); this.stats.fxDropped++; return; }
    }
    slot.active = true; slot.fxId = fxId; slot.large = info.large; slot.priority = info.priority; slot.memoryBytes = fxMemoryBytes; slot.durationTicks = fxDurationTicks;
    slot.startTick = tick; slot.holdTicks = hold; slot.x = Math.round(base.x); slot.y = Math.round(base.y);
    slot.seed = seed; slot.seq = this.fxSeq; slot.lastRenderedAge = -1; slot.fadeOutAt = null; slot.player = player;
    this.stats.fxSpawned++;
  }
  private chooseVictim(candidates: FxInstance[], onlyNonHeldPreferred: boolean): FxInstance | null {
    if (candidates.length === 0) return null;
    const tick = this.currentTick;
    const held = (i: FxInstance): boolean => this.isHeld(i, tick);
    let pool = onlyNonHeldPreferred ? candidates.filter((i) => !held(i)) : candidates;
    if (pool.length === 0) {
      if (onlyNonHeldPreferred) return null;
      pool = candidates;
    }
    let best: FxInstance | null = null;
    for (const i of pool) {
      if (!best) { best = i; continue; }
      if (i.priority !== best.priority) { if (i.priority < best.priority) best = i; continue; }
      if (i.startTick !== best.startTick) { if (i.startTick < best.startTick) best = i; continue; }
      if (i.seq < best.seq) best = i;
    }
    return best;
  }
  private releaseFx(inst: FxInstance): void {
    const fresh = this.blankFx();
    Object.assign(inst, fresh);
  }
  private fxInstanceBytes(): number { let sum = 0; for (const i of this.fxPool) if (i.active) sum += i.memoryBytes; return sum; }
  get activeFxCount(): number { return this.fxPool.reduce((n, i) => n + (i.active ? 1 : 0), 0); }
  get largeFxCount(): number { return this.fxPool.reduce((n, i) => n + (i.active && i.large ? 1 : 0), 0); }
  heldFxCount(tick: number = this.currentTick): number { return this.fxPool.reduce((n, i) => n + (i.active && this.isHeld(i, tick) ? 1 : 0), 0); }
  /** Accounted pixelfx memory: active instance frames + shared RGBA scratch (<=4 MiB sub-budget). */
  get fxMemoryBytes(): number { return PIXELFX_SCRATCH_BYTES + this.fxInstanceBytes(); }
  /** Debug/diagnostic snapshot of active fx (no upstream state or RNG). */
  activeFx(): readonly { readonly fxId: PixelFxId; readonly age: number; readonly held: boolean; readonly x: number; readonly y: number; readonly holdTicks: number; readonly startTick: number; readonly fadeOutAt: number | null }[] {
    const tick = this.currentTick;
    const out: { fxId: PixelFxId; age: number; held: boolean; x: number; y: number; holdTicks: number; startTick: number; fadeOutAt: number | null }[] = [];
    for (const i of this.fxPool) if (i.active) out.push({ fxId: i.fxId, age: this.effectiveAge(i, tick), held: this.isHeld(i, tick), x: i.x, y: i.y, holdTicks: i.holdTicks, startTick: i.startTick, fadeOutAt: i.fadeOutAt });
    return out.sort((a, b) => a.startTick - b.startTick);
  }
  /** Area/continuous effects stop or fade when their logical area ends; never waits for a stale animation duration. */
  stopEffectsByTag(tag: SemanticFxTag | string): number {
    const fxId = resolveSemanticFxTag(tag);
    if (!fxId) return 0;
    let count = 0;
    for (const i of this.fxPool) if (i.active && i.fxId === fxId && i.fadeOutAt === null) { i.fadeOutAt = this.currentTick; i.player?.stop(); count++; this.stats.fxStopFades++; }
    return count;
  }
  private disablePixelFx(): void {
    if (!this.fxEnabled) return;
    this.fxEnabled = false; this.stats.pixelfxDisabled = true;
    for (const i of this.fxPool) if (i.active) this.releaseFx(i);
    this.upstream?.releaseScratch();
  }
  private addMinorSpark(x: number, y: number, tick: number, seed: number): void {
    const s = this.sparks[this.sparkCursor]!; this.sparkCursor = (this.sparkCursor + 1) % this.sparks.length;
    s.active = true; s.startTick = tick; s.x = Math.round(x); s.y = Math.round(y); s.seed = seed | 0;
  }

  /** Compose hit squash/pulse with an existing hero motion deformation; outer screen-axis multipliers, no input mutation. */
  applyToDeformation(targetKey: string, tick: number, base?: SpriteDeformation): SpriteDeformation {
    const p = this.poses.get(targetKey);
    if (!p) return base ?? {};
    const sq = this.squashAt(p, tick);
    let sx = sq.active ? sq.x : 1; let sy = sq.active ? sq.y : 1;
    const mode = this.flashModeAt(p);
    const pe = tick - p.pulseStartTick;
    if (mode === 'pulse' && pe >= 0 && pe < PULSE_TICKS && p.flashTicks > 0) { const m = PULSE_SCALE_KEYS[pe]!; sx *= m; sy *= m; }
    return { ...(base ?? {}), squashX: (base?.squashX ?? 1) * sx, squashY: (base?.squashY ?? 1) * sy };
  }

  /** Optional white silhouette bridge overlay (docs/21 §5.2). Draws with the same scale/anchor/flip/deformation, source-over only. Returns true when drawn. */
  flashOverlay(ctx: Ctx2D, targetKey: string, queryId: string, x: number, y: number, opts: { readonly scale: number; readonly anchor?: 'foot' | 'center' | 'top-left'; readonly flipX?: boolean; readonly deformation?: SpriteDeformation }): boolean {
    const p = this.poses.get(targetKey); const tick = this.currentTick;
    if (!p || this.flashModeAt(p) !== 'silhouette') return false;
    const e = tick - p.flashStartTick;
    if (p.flashTicks <= 0 || e < 0 || e >= p.flashTicks) return false;
    const pixels = this.resolveTilePixels(queryId);
    const img: GfxImage | null = pixels ? this.silhouette.getImage(queryId, pixels) : null;
    if (!img) {
      p.flashMode = 'pulse'; this.stats.pulseFallbacks++;
      if (this.silhouette.status === 'failed') this.disablePixelFx();
      return false;
    }
    this.stats.silhouetteFlashes++;
    drawFrame(ctx, img, { x: 0, y: 0, w: 16, h: 16 }, x, y, opts.scale, { anchor: opts.anchor ?? 'foot', flipX: opts.flipX, alpha: p.flashAlpha, deformation: opts.deformation });
    return true;
  }
  private resolveTilePixels(queryId: string): Uint8ClampedArray | null {
    try {
      if (this.tilePixels) return this.tilePixels(queryId);
      if (this.bridge && this.atlas) return readTilePixels(this.bridge, this.atlas, queryId);
    } catch { return null; }
    return null;
  }

  /** DOM/world layer offset required by shake; UI layers must not apply it. UI10 off → {0,0} without changing feedback. */
  worldOffset(tick: number = this.currentTick, enabled: boolean = this.settings.screenShake !== false): ShakeOffset { return this.shake.offset(tick, enabled); }

  /** Draw world-attached FX, fallback pulse rings, sparks and damage numbers inside the shaken world transform. Screen shake max amplitude is 3 px (+3 px clip margin on the world layer). */
  renderWorld(ctx: Ctx2D, camera: { readonly x: number; readonly y: number } = { x: 0, y: 0 }, tick: number = this.currentTick): void {
    if (this.silhouette.status === 'failed') this.disablePixelFx();
    const off = this.worldOffset(tick);
    ctx.save();
    ctx.translate(Math.round(-camera.x + off.x), Math.round(-camera.y + off.y));
    ctx.imageSmoothingEnabled = false; ctx.globalCompositeOperation = 'source-over';
    for (const inst of this.fxPool) {
      if (!inst.active) continue;
      const age = this.effectiveAge(inst, tick);
      if (age < 0) continue;
      const fading = inst.fadeOutAt !== null;
      let alpha = 1;
      if (fading) alpha = Math.max(0, 1 - (tick - (inst.fadeOutAt as number)) / FX_STOP_FADE_TICKS);
      if (!fading && age >= inst.durationTicks) continue;
      if (this.isHeld(inst, tick) && inst.lastRenderedAge === age) { this.stats.fxReusedFrames++; continue; }
      if (inst.player) {
        try {
          // During stop-fade simulation and replay are frozen (!fading guard): the stopped frame is recomposed into the shared scratch and the adapter applies alpha for the six-tick fade, then expire() releases it.
          if (!fading) inst.player.advanceTo(age);
          this.upstream!.render(ctx, inst.player, inst.x, inst.y, alpha);
        } catch { this.disablePixelFx(); break; }
      } else drawPixelFx(ctx, inst.fxId, inst.x, inst.y, Math.min(age, inst.durationTicks - 1), inst.durationTicks, inst.seed, this.theme, alpha);
      inst.lastRenderedAge = age;
    }
    for (const s of this.sparks) {
      if (!s.active) continue;
      const age = tick - s.startTick;
      if (age < 0 || age >= 4) continue;
      const r = 3 + age * 3; const fade = 1 - age / 4;
      ctx.save(); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = ctx.globalAlpha * fade;
      ctx.strokeStyle = this.theme.colors.white; ctx.lineWidth = 1;
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.785; ctx.beginPath(); ctx.moveTo(Math.round(s.x + Math.cos(a) * r * 0.4), Math.round(s.y + Math.sin(a) * r * 0.4)); ctx.lineTo(Math.round(s.x + Math.cos(a) * r), Math.round(s.y + Math.sin(a) * r)); ctx.stroke(); }
      ctx.restore();
    }
    for (const p of this.poses.values()) {
      if (this.flashModeAt(p) !== 'pulse') continue;
      const age = tick - p.pulseStartTick;
      if (age < 0 || age >= PULSE_TICKS || p.flashTicks <= 0) continue;
      const r = 7 + age * 5; const alpha = 1 - age / PULSE_TICKS;
      ctx.save(); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = ctx.globalAlpha * Math.max(0, alpha);
      ctx.strokeStyle = this.theme.colors.white; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(Math.round(p.hitX), Math.round(p.hitY), r, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
    this.damageNumbers.render(ctx, tick, this.theme, this.settings.damageNumbers);
    ctx.restore();
  }

  reset(): void {
    this.pending = []; this.poses.clear(); this.lastFullTick.clear(); this.currentTick = 0; this.fxSeq = 0; this.sparkCursor = 0;
    for (const i of this.fxPool) Object.assign(i, this.blankFx());
    for (const s of this.sparks) { s.active = false; s.startTick = 0; s.x = 0; s.y = 0; s.seed = 0; }
    this.shake.reset(); this.damageNumbers.reset(); this.silhouette.clear();
    this.upstream?.releaseScratch();
    this.fxEnabled = this.silhouette.status !== 'failed';
    this.stats = HitFeedbackManager.emptyStats();
  }
}
interface GroupLike { readonly key: string; readonly tier: ImpactTier; }
