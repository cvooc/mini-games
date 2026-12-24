/** Battle graphics adapter: maps snapshots/events to the shared graphics facade without importing Cocos or DOM.
 * Visual-only: never mutates simulation, RNG or rules. Falls back cleanly when assets are absent/invalid.
 * World units are simulation units (720×1280 camera view); UI/HUD stays in CanvasApp. */
import { createGraphicsSystem, type GraphicsSystem } from '../graphics/index';
import type { Ctx2D, GraphicsError, StageSettings } from '../graphics/contract';
import type { DrawSpriteResult, SpriteDeformation } from '../graphics/sprites';
import type { VisualBinding } from '../graphics/registry';
import type { ThemeTokens } from '../graphics/theme/skin01';
import { hexToRgba } from '../graphics/theme/skin01';
import { drawTelegraph, type TelegraphSpec } from '../graphics/fx/telegraph';
import { HeroActor, heroDeformation } from '../graphics/motion/hero-actor';
import type { HeroMotionKey } from '../graphics/motion/hero-profiles';
import { DustPool } from '../graphics/fx/particles';
import type { AnomalyEvent } from '../graphics/fallback';
import { WorldSceneryRenderer, type WorldRenderStats, type SceneryLandmark } from './worldScenery';

// Narrow structural snapshot views: the adapter only reads presentation fields.
export interface GraphicsVec { readonly x: number; readonly y: number }
export interface GraphicsPlayerView { x: number; y: number; radius?: number; hp: number; maxHp: number; moving?: boolean; moveDir?: GraphicsVec; facing?: GraphicsVec; invulnerable?: number }
export interface GraphicsEnemyView { id: number; typeId: string; category: 'normal'|'elite'|'boss'|string; x: number; y: number; radius?: number; hp: number; maxHp: number; facing?: GraphicsVec; hitFlash?: number; enhanced?: boolean }
export interface GraphicsEventView { id: number; type: string; x: number; y: number; amount?: number; key?: string; heavy?: boolean; radius?: number }
export interface GraphicsChestView { id: number; chestId?: string; kind: string; x: number; y: number; radius?: number; opened: boolean }
export interface GraphicsPickupView { id: number; typeId: string; x: number; y: number; radius?: number }
export interface GraphicsProjectileView { id: number; owner: 'player'|'enemy'|string; kind?: string; x: number; y: number; radius?: number; angle?: number }
export interface GraphicsZoneView {
  id: number; kind: string; x: number; y: number; radius?: number; angle?: number; length?: number; width?: number; owner: 'player'|'enemy'|string; age: number; ttl: number;
  /** Optional authoritative geometry snapshot for shaped arc attacks (never read from rule data here). */
  shape?: 'circle' | 'cone'; /** Radians, half of the wedge opening for shape 'cone'. */ halfAngle?: number;
  fullCircle?: boolean; /** Instant attacks show their complete geometry immediately with no fill-up growth. */ instant?: boolean;
}
export interface GraphicsObstacleView { id: number; typeId?: string; x: number; y: number; w?: number; h?: number; r?: number; hp?: number; maxHp?: number; active?: boolean }
export type GraphicsLandmarkView = SceneryLandmark;
export interface GraphicsSnapshotView {
  status?: string; stageId?: string; heroId?: string; mapId?: string; time?: number; cameraX?: number; cameraY?: number;
  world?: { width: number; height: number }; landmarks?: readonly GraphicsLandmarkView[]; player?: GraphicsPlayerView; enemies?: readonly GraphicsEnemyView[];
  projectiles?: readonly GraphicsProjectileView[]; pickups?: readonly GraphicsPickupView[]; zones?: readonly GraphicsZoneView[];
  obstacles?: readonly GraphicsObstacleView[]; chests?: readonly GraphicsChestView[]; events?: readonly GraphicsEventView[];
}
export interface BattleGraphicsAssets { readonly index: unknown; readonly image: { readonly width: number; readonly height: number } }
export interface AppGraphicsSettings { readonly screenShake?: boolean; readonly damageNumbers?: boolean; readonly reducedMotion?: boolean; readonly lowEnd?: boolean }
export interface GraphicsDiagnostics {
  readonly active: boolean; readonly fallbackReason: string | null; readonly tick: number; readonly lastSimTime: number;
  readonly heroActor: boolean; readonly eventsProcessed: number; readonly hitsSubmitted: number; readonly spritesDrawn: number;
  readonly fallbackSprites: number; readonly chestsDrawn: number; readonly pickupsDrawn: number; readonly heroFrames: number;
  readonly anomalyCount: number; readonly anomalies: readonly string[]; readonly missingRequired: readonly string[]; readonly notice: string | null;
  readonly world: WorldRenderStats;
}
export interface GraphicsRunTrace { readonly tick: number; readonly eventIds: readonly number[]; readonly hits: number; readonly sprites: number; readonly ticksAdvanced: number }

/** Semantic feedback view for one simulation event (never rule state). Exported for unit tests. */
export interface MappedFeedback { readonly targetKey: string; readonly amount: number; readonly x: number; readonly y: number; readonly impactClass: 'light'|'medium'|'heavy'; readonly massClass?: 'light'|'normal'|'heavy'|'boss'; readonly isPlayer: boolean; readonly evId: number }

/** Deterministic active target key. Also used by entity drawing so pose keys match submitted hits. */
export function enemyTargetKey(e: { readonly id: number }): string { return 'enemy:' + String(e.id); }
export const PLAYER_TARGET_KEY = 'player';

/** Simulation seconds → 60 Hz visual tick. Kept monotonic by the adapter; pause keeps the same tick. */
export function visualTickForTime(timeSeconds: number | undefined): number {
  const t = Number.isFinite(timeSeconds) ? Number(timeSeconds) : 0; return Math.max(0, Math.round(t * 60));
}

/** Map app settings (UI10) + reduced-motion preference to graphics StageSettings. */
export function graphicsSettingsFromApp(settings: AppGraphicsSettings | null | undefined, reducedMotion: boolean): StageSettings {
  const s = settings ?? {};
  return { screenShake: s.screenShake !== false, damageNumbers: s.damageNumbers !== false, reducedMotion: reducedMotion === true || s.reducedMotion === true, lowEnd: s.lowEnd === true };
}

/** Pick the presentation target for a hit event. Events intentionally carry no target id, so correlate by geometry
 * against living enemies; dead/absent targets use a coordinate bucket (presentation-only, no rule changes). */
export function nearestHitTarget(snapshot: GraphicsSnapshotView, x: number, y: number): { key: string; enemy: GraphicsEnemyView | null } {
  let best: GraphicsEnemyView | null = null; let bestD = Infinity;
  for (const e of snapshot.enemies ?? []) {
    const d = Math.hypot((Number(e.x) - x), (Number(e.y) - y)); const reach = Math.max(56, (Number(e.radius) || 14) * 4);
    if (d <= reach && d < bestD) { best = e; bestD = d; }
  }
  if (best) return { key: enemyTargetKey(best), enemy: best };
  return { key: 'evt:' + Math.round(x / 16) + ':' + Math.round(y / 16), enemy: null };
}

export function mapEventToFeedback(ev: GraphicsEventView, snapshot: GraphicsSnapshotView): MappedFeedback | null {
  if (!ev || !Number.isFinite(ev.id) || !Number.isFinite(ev.x) || !Number.isFinite(ev.y)) return null;
  const amount = typeof ev.amount === 'number' && Number.isFinite(ev.amount) ? ev.amount : 0;
  const impactClass: 'light'|'medium'|'heavy' = ev.heavy === true ? 'heavy' : 'light';
  if (ev.type === 'player-hit') return { targetKey: PLAYER_TARGET_KEY, amount, x: ev.x, y: ev.y, impactClass, isPlayer: true, evId: ev.id };
  if (ev.type !== 'hit') return null;
  const target = nearestHitTarget(snapshot, ev.x, ev.y); const cat = target.enemy?.category;
  const massClass = cat === 'boss' ? 'boss' : cat === 'elite' ? 'heavy' : cat === 'normal' ? 'normal' : undefined;
  return { targetKey: target.key, amount, x: ev.x, y: ev.y, impactClass, massClass, isPlayer: false, evId: ev.id };
}

/** Presentation-only telegraph geometry for a snapshot zone; kinds are read as semantic shape hints. */
export function zoneTelegraphSpec(z: GraphicsZoneView): TelegraphSpec {
  const age = Math.max(0, Number(z.age) || 0); const ttl = Math.max(0, Number(z.ttl) || 0);
  const span = Math.max(0.01, age + ttl);
  const instant = z.instant === true;
  // Persistent warnings/damage zones keep their timed fill-up and fade-in. Instant attacks are
  // fully visible from their first frame and only fade their existing full shape out over ttl.
  const alpha = instant
    ? Math.min(0.7, Math.max(0.16, ttl > 0 ? ttl / span : 0.16))
    : Math.min(0.7, Math.max(0.16, ttl > 0 ? 1 - ttl / span : 0.45));
  const danger = z.owner === 'enemy';
  const shapeName = typeof z.shape === 'string' ? z.shape.toLowerCase() : '';
  const radius = Math.max(4, Number(z.radius) || 40);
  if (z.fullCircle === true || shapeName === 'circle') {
    // Full 360° attacks (no directional wedge) are drawn whole, never as a growing slice.
    return { shape: 'circle', x: z.x, y: z.y, radius, danger, alpha, progress: instant ? 1 : Math.max(0.1, Math.min(1, age / span)), ...(instant ? { instant: true } : {}), ...(z.fullCircle === true ? { fullCircle: true } : {}) };
  }
  if (shapeName === 'cone' && Number.isFinite(z.halfAngle)) {
    const half = Math.max(0, Math.min(Math.PI, Number(z.halfAngle)));
    return { shape: 'cone', x: z.x, y: z.y, radius, angle: Number.isFinite(z.angle) ? Number(z.angle) : 0, spread: half * 2, danger, alpha, progress: instant ? 1 : Math.max(0.1, Math.min(1, age / span)), ...(instant ? { instant: true } : {}) };
  }
  if (/line|beam|rect|path|slash/i.test(String(z.kind ?? '')) && z.length && z.width) {
    const ang = Number.isFinite(z.angle) ? Number(z.angle) : 0; const r0 = Number(z.radius) || 0;
    const sx = z.x - r0 * Math.cos(ang), sy = z.y - r0 * Math.sin(ang);
    return { shape: 'line', x: sx, y: sy, x2: sx + z.length * Math.cos(ang), y2: sy + z.length * Math.sin(ang), lineWidth: z.width, danger, alpha, progress: instant ? 1 : Math.max(0.05, Math.min(1, age / span)), ...(instant ? { instant: true } : {}) };
  }
  return { shape: 'circle', x: z.x, y: z.y, radius, danger, alpha, progress: instant ? 1 : Math.max(0.1, Math.min(1, age / span)), ...(instant ? { instant: true } : {}) };
}

const LOW_HP_VISUAL_RATIO = 0.3;
export const BATTLE_VIEW = Object.freeze({ width: 720, height: 1280, centerX: 360, centerY: 640 });

function isFiniteNumber(v: unknown): v is number { return typeof v === 'number' && Number.isFinite(v); }
function clamp(v: number, lo: number, hi: number): number { return Math.max(lo, Math.min(hi, v)); }

/** Owns the real GraphicsSystem plus per-run presentation trackers. Construct with injected atlas assets. */
export class BattleGraphicsAdapter {
  private gfx: GraphicsSystem | null = null;
  readonly fallbackReason: string | null = null;
  private readonly anomalies: string[] = [];
  private readonly anomalySet = new Set<string>();
  private readonly missingRequired: string[] = [];
  private readonly seenEvents = new Set<number>();
  private readonly seenEventOrder: number[] = [];
  private runKey = '';
  private heroId = '';
  private heroBinding: VisualBinding | null = null;
  private heroActor: HeroActor | null = null;
  private actorTick = -1;
  private actorResult: { frame: any; afterimages: any[]; dustEmitted: number } | null = null;
  private readonly burstDust = new DustPool(64);
  private readonly scenery = new WorldSceneryRenderer();
  private lastTick = 0; private lastSimTime = 0; private hasTick = false; private ticksAdvanced = 0;
  private eventsProcessed = 0; private hitsSubmitted = 0; private spritesDrawn = 0; private fallbackSprites = 0; private chestsDrawn = 0; private pickupsDrawn = 0; private heroFrames = 0;
  private currentSettings: StageSettings = { screenShake: true, damageNumbers: true, reducedMotion: false, lowEnd: false };
  private settingsKey = '';
  private readonly onAnomaly = (event: AnomalyEvent): void => {
    // Deduplicate to one entry per query/kind; UI shows a compact notice, never a per-frame toast.
    const key = String(event.kind) + ':' + String(event.queryId);
    if (!this.anomalySet.has(key) && this.anomalies.length < 32) { this.anomalySet.add(key); this.anomalies.push(key); }
  };

  constructor(assets: BattleGraphicsAssets | null | undefined, settings?: AppGraphicsSettings, reducedMotion = false) {
    this.syncSettings(settings, reducedMotion);
    if (!assets || typeof assets !== 'object') { this.fallbackReason = '未注入图集资源'; return; }
    try {
      if (!assets.image || typeof assets.image !== 'object') throw new Error('图集纹理缺失');
      this.gfx = createGraphicsSystem({ index: assets.index, image: assets.image, settings: this.currentSettings, onAnomaly: this.onAnomaly });
      this.missingRequired = this.gfx.missingRequired();
    } catch (error) {
      this.gfx = null; const raw = error instanceof Error ? error.message : String(error);
      this.fallbackReason = raw || '图集初始化失败';
    }
  }

  /** True when the real GraphicsSystem is constructed and usable. */
  get active(): boolean { return this.gfx !== null; }
  get system(): GraphicsSystem | null { return this.gfx; }

  /** Compact persistent hint shown in battle; null when fully healthy. */
  get notice(): string | null {
    if (!this.gfx) return '图集不可用 · 简化画面';
    const missing = this.missingRequired.length + this.anomalies.length;
    return missing > 0 ? '图集精灵缺失（' + missing + '） · 中性轮廓替代' : null;
  }

  syncSettings(settings: AppGraphicsSettings | null | undefined, reducedMotion: boolean): void {
    const next = graphicsSettingsFromApp(settings, reducedMotion);
    const key = [next.screenShake, next.damageNumbers, next.reducedMotion, next.lowEnd].join('|');
    if (key === this.settingsKey) return;
    this.settingsKey = key; this.currentSettings = next;
    if (this.gfx) this.gfx.setSettings(next);
    // Reduced motion changes actor sampling; reset visual-only actor state on the next frame.
    if (this.heroActor) { this.heroActor.reset(); this.actorTick = -1; this.actorResult = null; }
  }

  /** Start a new run: clear event dedupe and all visual-only feedback state. */
  beginRun(runKey: string, heroId: string): void {
    if (runKey === this.runKey && heroId === this.heroId) return;
    this.runKey = runKey; this.heroId = heroId; this.seenEvents.clear(); this.seenEventOrder.length = 0;
    this.actorTick = -1; this.actorResult = null; this.heroActor = null; this.heroFrames = 0;
    this.lastTick = 0; this.lastSimTime = 0; this.hasTick = false;
    this.eventsProcessed = 0; this.hitsSubmitted = 0; this.spritesDrawn = 0; this.fallbackSprites = 0; this.chestsDrawn = 0; this.pickupsDrawn = 0; this.ticksAdvanced = 0;
    this.burstDust.reset();
    this.scenery.reset();
    if (!this.gfx || typeof this.gfx.reset !== 'function') { this.heroBinding = null; return; }
    try { this.gfx.reset(); } catch { /* visual-only reset must never break battle */ }
    const binding = this.gfx.resolveVisual(heroId);
    this.heroBinding = binding && binding.layer === 'player' ? binding : null;
  }

  /** Keep per-run event dedupe bounded even if a caller never signals a new run. */
  private rememberEvent(id: number): void {
    this.seenEvents.add(id); this.seenEventOrder.push(id);
    if (this.seenEventOrder.length > 2048) { const old = this.seenEventOrder.shift(); if (old !== undefined) this.seenEvents.delete(old); }
  }

  private consumeEvents(snapshot: GraphicsSnapshotView, tick: number): void {
    const gfx = this.gfx; if (!gfx) return;
    const events = snapshot.events ?? [];
    if (!events.length) return;
    for (const ev of events) {
      if (!ev || !isFiniteNumber(ev.id) || this.seenEvents.has(ev.id)) continue;
      // Ignore stale event ids arriving after a newer snapshot was already applied.
      this.rememberEvent(ev.id); this.eventsProcessed++;
      const mapped = mapEventToFeedback(ev, snapshot);
      if (mapped) {
        this.hitsSubmitted++;
        try {
          gfx.feedback.submit({ tick, hitSeq: mapped.evId, targetKey: mapped.targetKey, amount: mapped.amount, impactClass: mapped.impactClass, flags: [], x: mapped.x, y: mapped.y, ...(mapped.massClass ? { massClass: mapped.massClass } : {}), isPlayer: mapped.isPlayer });
        } catch { this.hitsSubmitted--; }
      }
      if (ev.type === 'enemy-death' || ev.type === 'elite-death' || ev.type === 'boss-death') {
        const kind = ev.type === 'enemy-death' ? 'light-puff' : 'heavy-chunk';
        const count = ev.type === 'enemy-death' ? 4 : ev.type === 'elite-death' ? 6 : 10;
        this.burstDust.emit(kind, count, ev.x, ev.y, tick, (ev.id * 131 + 17) | 0, this.currentSettings.reducedMotion === true);
      }
    }
  }

  private steppedActor(tick: number, player: GraphicsPlayerView): { frame: any; afterimages: any[] } | null {
    if (!this.heroActor || !this.heroBinding) return null;
    if (this.actorTick !== tick || !this.actorResult) {
      this.actorTick = tick;
      const moving = Boolean(player.moving); const dir = player.moveDir ?? { x: 0, y: 0 };
      this.actorResult = this.heroActor.step({ x: player.x, y: player.y, moving, dirX: Number(dir.x) || 0, dirY: Number(dir.y) || 0, reducedMotion: this.currentSettings.reducedMotion === true, lowEnd: this.currentSettings.lowEnd === true });
    }
    return this.actorResult;
  }

  /** Draw the complete battle world + graphics feedback. Returns false when graphics is unavailable (caller uses procedural fallback). */
  render(ctx: Ctx2D, snapshot: GraphicsSnapshotView | null | undefined, tick: number): boolean {
    const gfx = this.gfx; if (!gfx || !snapshot) return false;
    const theme = gfx.theme; const time = Number.isFinite(snapshot.time) ? Number(snapshot.time) : 0;
    const requestedTick = Number.isFinite(tick) ? Math.max(0, Math.round(tick)) : visualTickForTime(time);
    const visualTick = this.hasTick ? Math.max(this.lastTick, requestedTick) : requestedTick;
    // Consume each simulation event exactly once; advancing happens after submit so due hits process this frame.
    this.consumeEvents(snapshot, visualTick);
    try { gfx.feedback.advance(visualTick); this.ticksAdvanced++; } catch { /* keep rendering world even if optional feedback rejects a tick */ }
    this.lastTick = visualTick; this.lastSimTime = time; this.hasTick = true;
    const camX = Number.isFinite(snapshot.cameraX) ? Number(snapshot.cameraX) : 0;
    const camY = Number.isFinite(snapshot.cameraY) ? Number(snapshot.cameraY) : 0;
    this.drawGround(ctx, snapshot, camX, camY, visualTick, theme);
    const offset = gfx.feedback.worldOffset(visualTick, this.currentSettings.screenShake !== false);
    // World-attached layer: translate once so all world geometry shakes together.
    ctx.save();
    ctx.translate(BATTLE_VIEW.centerX - camX + offset.x, BATTLE_VIEW.centerY - camY + offset.y);
    this.drawWorldObjects(ctx, snapshot, camX, camY, visualTick, theme);
    ctx.restore();
    // Graphics feedback renders in world coords; pre-center then let renderWorld apply camera + its own shake.
    ctx.save();
    ctx.translate(BATTLE_VIEW.centerX, BATTLE_VIEW.centerY);
    try { gfx.feedback.renderWorld(ctx, { x: camX, y: camY }, visualTick); } catch { /* optional fx failures never break gameplay rendering */ }
    ctx.restore();
    this.drawLowHp(ctx, snapshot, visualTick, this.currentSettings.reducedMotion === true, theme);
    return true;
  }

  private drawGround(ctx: Ctx2D, snapshot: GraphicsSnapshotView, camX: number, camY: number, _tick: number, theme: ThemeTokens): void {
    const gfx = this.gfx; if (!gfx) return;
    try { this.scenery.drawGround(ctx, gfx, snapshot.mapId, snapshot.world, camX, camY); }
    catch { /* terrain art must never prevent entities from rendering */ }
  }

  private drawWorldObjects(ctx: Ctx2D, s: GraphicsSnapshotView, camX: number, camY: number, tick: number, theme: ThemeTokens): void {
    const gfx = this.gfx; if (!gfx) return;
    // Textured wall/roof blocks, destructible MO scenes and configured landmark structures (real atlas art).
    try { this.scenery.drawObjects(ctx, gfx, s.mapId, s.world, s.obstacles, s.landmarks, camX, camY); }
    catch { /* optional scenery must never prevent gameplay entities from drawing */ }
    // Chests use state-specific atlas bindings through the registry (never hard-coded query ids).
    for (const ch of s.chests ?? []) {
      const binding = gfx.resolveChest(String(ch.kind ?? ''), ch.opened === true);
      if (binding) {
        const res = this.drawTargetTracked(ctx, binding.key, binding.queryId, ch.x, ch.y, { scale: binding.scale, anchor: binding.anchor });
        if (res.drawn) { this.chestsDrawn++; continue; }
      }
      const r = Number(ch.radius) || 22;
      ctx.fillStyle = ch.opened ? '#645746' : '#B68B47'; ctx.fillRect(ch.x - r, ch.y - r, r * 2, r * 2);
      ctx.strokeStyle = '#FFE08A'; ctx.lineWidth = 2; ctx.strokeRect(ch.x - r + 1, ch.y - r + 1, r * 2 - 2, r * 2 - 2);
    }
    // Warning/telegraph zones: procedural shapes, always drawn (never dropped by degradation).
    for (const z of s.zones ?? []) {
      if (!isFiniteNumber(z.x) || !isFiniteNumber(z.y)) continue;
      try { drawTelegraph(ctx, zoneTelegraphSpec(z), theme); } catch { /* keep remaining world */ }
    }
    this.burstDust.render(ctx, tick, theme);
    // Pickups: real atlas sprites by semantic binding.
    for (const p of s.pickups ?? []) {
      const binding = gfx.resolveVisual(p.typeId);
      if (binding) {
        try { gfx.drawVisual(ctx, binding.key, p.x, p.y, { scale: binding.scale, anchor: binding.anchor }); this.pickupsDrawn++; continue; } catch { /* primitive fallback below */ }
      }
      const r = Math.max(8, Number(p.radius) || 10); ctx.fillStyle = hexToRgba(theme.colors.success, 0.95); ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 1.5; ctx.strokeRect(p.x - r + 1, p.y - r + 1, r * 2 - 2, r * 2 - 2);
    }
    // Projectiles: procedural primitives (no projectile frames in the runtime atlas).
    for (const pr of s.projectiles ?? []) {
      const r = Math.max(3, Number(pr.radius) || 5); const enemy = pr.owner !== 'player';
      ctx.save(); ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = enemy ? '#FF7B6E' : '#FFD37A';
      ctx.beginPath(); ctx.arc(pr.x, pr.y, r, 0, Math.PI * 2); ctx.fill();
      if (isFiniteNumber(pr.angle)) { ctx.strokeStyle = enemy ? '#FF7B6E' : '#FFD37A'; ctx.lineWidth = Math.max(2, r * 0.8); ctx.beginPath(); ctx.moveTo(pr.x, pr.y); ctx.lineTo(pr.x - Math.cos(pr.angle) * r * 2.4, pr.y - Math.sin(pr.angle) * r * 2.4); ctx.stroke(); }
      ctx.restore();
    }
    // Enemies: atlas sprites with feedback deformation / flash, deterministic target keys.
    for (const e of s.enemies ?? []) {
      const binding = gfx.resolveVisual(e.typeId);
      let drewSprite = false; let spriteEdge = 32;
      if (binding && binding.layer === 'enemies') {
        try {
          const flipX = Number(e.facing?.x) < 0;
          const res = this.drawTargetTracked(ctx, enemyTargetKey(e), binding.queryId, e.x, e.y, { scale: binding.scale, anchor: binding.anchor, flipX });
          drewSprite = res.drawn; spriteEdge = binding.scale * 16;
        } catch { drewSprite = false; }
      }
      if (!drewSprite) {
        const r = Math.max(10, Number(e.radius) || 14); ctx.save(); ctx.fillStyle = '#4B6B5A'; ctx.globalCompositeOperation = 'source-over'; ctx.beginPath(); ctx.arc(e.x, e.y, r, 0, Math.PI * 2); ctx.fill(); ctx.restore(); this.fallbackSprites++;
      }
      if (e.category !== 'boss' && Number(e.hp) < Number(e.maxHp)) {
        const bw = Math.max(34, Math.min(110, Number(e.radius) * 2 || 34)); const by = e.y - (drewSprite ? spriteEdge : (Number(e.radius) || 14) * 2) - 10;
        ctx.fillStyle = '#0C1116'; ctx.fillRect(e.x - bw / 2, by, bw, 5);
        ctx.fillStyle = e.category === 'elite' ? '#C596E0' : '#7FD4A6'; ctx.fillRect(e.x - bw / 2, by, bw * clamp(Number(e.hp) / Math.max(1, Number(e.maxHp)), 0, 1), 5);
      }
      if (e.enhanced === true) { ctx.save(); ctx.strokeStyle = hexToRgba(theme.colors.amber, 0.9); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(e.x, e.y + 4, Math.max(20, spriteEdge * 0.5 + 6), 0, Math.PI * 2); ctx.stroke(); ctx.restore(); }
    }
    this.drawPlayer(ctx, s, tick);
  }

  private drawPlayer(ctx: Ctx2D, s: GraphicsSnapshotView, tick: number): void {
    const gfx = this.gfx; const p = s.player; if (!gfx || !p) return;
    const binding = this.heroBinding;
    if (!binding) {
      const r = Math.max(10, Number(p.radius) || 14); ctx.save(); ctx.fillStyle = '#F3D9A4'; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill(); ctx.restore(); this.fallbackSprites++; return;
    }
    try {
      if (!this.heroActor && binding.motionProfile) {
        const profile: HeroMotionKey = binding.motionProfile;
        this.heroActor = new HeroActor({ profileKey: profile, reducedMotion: this.currentSettings.reducedMotion === true, lowEnd: this.currentSettings.lowEnd === true });
      }
      let deform: SpriteDeformation | undefined; let utilizedActor = false;
      const actorStep = this.steppedActor(tick, p);
      // Hero mirroring follows the actor's horizontal facing history (only horizontal intent flips);
      // p.facing is the raw last movement unit vector, whose x is 0 for pure up/down movement.
      const flipX = actorStep ? actorStep.frame.facing < 0 : Number(p.facing?.x) < 0;
      if (this.heroActor && actorStep) {
        deform = heroDeformation(actorStep.frame); utilizedActor = true;
        this.heroActor.renderAfterimages(ctx, gfx.store, gfx.image, binding.queryId, actorStep.afterimages, binding.scale, { anchor: binding.anchor, flipX });
      }
      const res = this.drawTargetTracked(ctx, PLAYER_TARGET_KEY, binding.queryId, p.x, p.y, { scale: binding.scale, anchor: binding.anchor, flipX, ...(deform ? { deformation: deform } : {}) });
      if (res.drawn) this.heroFrames++; else this.fallbackSprites++;
      if (utilizedActor && this.heroActor) this.heroActor.renderDust(ctx, gfx.theme);
    } catch {
      // Any runtime drawing failure degrades to a neutral procedural body; no gameplay effect.
      const r = Math.max(10, Number(p.radius) || 14); ctx.save(); ctx.fillStyle = '#F3D9A4'; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill(); ctx.restore(); this.fallbackSprites++;
    }
  }

  private drawTargetTracked(ctx: Ctx2D, key: string, queryId: string, x: number, y: number, opts: { scale: number; anchor?: 'foot'|'center'|'top-left'; flipX?: boolean; deformation?: SpriteDeformation }): DrawSpriteResult {
    const gfx = this.gfx; if (!gfx) return { drawn: false, fallback: true, anomaly: null };
    const res = gfx.drawTarget(ctx, key, queryId, x, y, opts);
    if (res.drawn) { this.spritesDrawn++; if (res.fallback) this.fallbackSprites++; }
    return res;
  }

  private drawLowHp(ctx: Ctx2D, s: GraphicsSnapshotView, tick: number, reducedMotion: boolean, theme: ThemeTokens): void {
    const p = s.player; if (!p || !(Number(p.maxHp) > 0) || !(Number(p.hp) > 0)) return;
    if (Number(p.hp) / Number(p.maxHp) >= LOW_HP_VISUAL_RATIO) return;
    const pulse = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(tick * 0.35);
    const baseAlpha = 0.10 + 0.10 * pulse;
    ctx.save(); ctx.globalCompositeOperation = 'source-over'; ctx.imageSmoothingEnabled = false;
    for (let i = 0; i < 4; i++) {
      const inset = i * 14; const thickness = 56 - i * 10; const alpha = baseAlpha * (1 - i * 0.2);
      ctx.globalAlpha = Math.max(0, alpha); ctx.fillStyle = hexToRgba(theme.colors.danger, 1);
      ctx.fillRect(inset, inset, BATTLE_VIEW.width - inset * 2, thickness); ctx.fillRect(inset, BATTLE_VIEW.height - inset - thickness, BATTLE_VIEW.width - inset * 2, thickness);
      ctx.fillRect(inset, inset + thickness, thickness, BATTLE_VIEW.height - inset * 2 - thickness * 2); ctx.fillRect(BATTLE_VIEW.width - inset - thickness, inset + thickness, thickness, BATTLE_VIEW.height - inset * 2 - thickness * 2);
    }
    ctx.restore();
  }

  /** Pure diagnostics for dev/e2e only (no hidden state mutation). */
  diagnostics(): GraphicsDiagnostics {
    return {
      active: this.gfx !== null, fallbackReason: this.fallbackReason,
      tick: this.lastTick, lastSimTime: this.lastSimTime, heroActor: this.heroBinding !== null,
      eventsProcessed: this.eventsProcessed, hitsSubmitted: this.hitsSubmitted, spritesDrawn: this.spritesDrawn,
      fallbackSprites: this.fallbackSprites, chestsDrawn: this.chestsDrawn, pickupsDrawn: this.pickupsDrawn, heroFrames: this.heroFrames,
      anomalyCount: this.missingRequired.length + this.anomalies.length, anomalies: [...this.anomalies], missingRequired: [...this.missingRequired], notice: this.notice,
      world: this.scenery.snapshot(),
    };
  }

  /** Release visual-only caches; called from CanvasApp.dispose. */
  dispose(): void {
    try { this.heroActor?.reset(); } catch { /* */ }
    this.heroActor = null; this.actorResult = null; this.burstDust.reset();
    try { this.gfx?.reset(); } catch { /* */ }
    this.seenEvents.clear(); this.seenEventOrder.length = 0;
  }
}
