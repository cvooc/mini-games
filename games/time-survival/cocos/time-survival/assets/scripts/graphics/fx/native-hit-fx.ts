/** Cocos-native hit feedback: consumes snapshot RunEvents through HitFeedbackManager (tiers, whitelist, cooldown, caps, damage pool, shake schedule) and renders cc.Graphics pixel-block recipes + pooled Labels. No DOM/Canvas2D; the Canvas recipes/renderWorld are not called. Presentation-only. */
import { Color, Graphics, HorizontalTextAlignment, Label, Node, UITransform, VerticalTextAlignment } from 'cc';
import type { NativeAtlas } from '../../cocos/NativeAtlas';
import type { StageSettings } from '../contract';
import { DAMAGE_NUMBER_FADE_TICKS, DAMAGE_NUMBER_LIFETIME_TICKS, DAMAGE_NUMBER_RISE_PX, DAMAGE_NUMBER_START_OFFSET_PX } from '../fx/damage-numbers';
import { HitFeedbackManager, PIXELFX_CONCURRENCY_MAX, PIXELFX_LARGE_MAX, type TargetPoseView } from '../pixelfx/adapter';
import { PIXELFX_IDS, getPixelFxModule, type PixelFxId } from '../pixelfx/whitelist';
import type { MassClass } from '../pixelfx/types';
import { SKIN01, type ThemeTokens } from '../theme/skin01';
import { weaponExplosionTag, weaponFeedbackTag } from './weapon-fx';

export const NATIVE_HIT_FX_LAYER = 33554432;
export const NATIVE_HIT_FX_RENDERER = 'cc-graphics-pixel-recipes' as const;
const VIEW_W = 720; const VIEW_H = 1280; const STOP_FADE = 6;

export interface NativeHitFxSyncOptions { skinFor?: (weaponId: string) => string | null | undefined; atlas?: NativeAtlas | null }
export interface NativeHitFxStats {
  tick: number; events: number; hits: number; playerHits: number; explosions: number; deaths: number; duplicates: number; skipped: number;
  submitted: number; fullFeedback: number; minorHits: number; nonPrimaryHits: number;
  fxInstances: number; bursts: number; labels: number; pulses: number; poses: number;
  pixelBlocks: number; strokes: number; burstsDropped: number; shakeX: number; shakeY: number; fxIds: string[];
  renderer: typeof NATIVE_HIT_FX_RENDERER; pixelfxBackend: 'recipes' | 'upstream'; atlasPixelFxFrames: string[];
}
interface BurstRequest { fxId: PixelFxId; x: number; y: number; scale: number; seed: number }
interface BurstSlot { active: boolean; fxId: PixelFxId; startTick: number; durationTicks: number; x: number; y: number; scale: number; seed: number; large: boolean }
interface LabelSlot { node: Node; label: Label; ui: UITransform }

const P = { white: '#FFFFFF', gold: '#FFE6A8', amber: '#F2C14E', ember: '#D66A2C', orange: '#FF934F', red: '#E2564A', teal: '#8FE3E0', cyan: '#BFE9EE', blue: '#78B9E8', rain: '#A9D9F2', violet: '#C792EA', pink: '#F79AC0', green: '#8FD8B0', dust: '#CDB79A', steel: '#C6D3DD', dark: '#24323B' } as const;
const COLORS = new Map<string, Color>();
function colorOf(hex: string, alpha: number): Color {
  const a = Math.max(0, Math.min(255, Math.round(Number.isFinite(alpha) ? alpha * 255 : 255)));
  const key = (typeof hex === 'string' ? hex : P.white) + ':' + a; const hit = COLORS.get(key); if (hit) return hit;
  const m = /^#?([0-9a-fA-F]{6})$/.exec(typeof hex === 'string' ? hex : P.white); let r = 255, g = 255, b = 255;
  if (m) { r = parseInt(m[1].slice(0, 2), 16); g = parseInt(m[1].slice(2, 4), 16); b = parseInt(m[1].slice(4, 6), 16); }
  const out = new Color(r, g, b, a); COLORS.set(key, out); return out;
}
function num(v: unknown, fallback = 0): number { const n = Number(v); return Number.isFinite(n) ? n : fallback; }
function clamp(v: number, lo: number, hi: number): number { return v < lo ? lo : v > hi ? hi : v; }
function clamp01(v: number): number { return clamp(v, 0, 1); }
function hash32(v: number): number { let h = (v | 0) ^ 0x9e3779b9; h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16; return h >>> 0; }
function unit(seed: number, i: number): number { return hash32((seed | 0) + Math.imul(i + 1, 0x9e3779b1)) / 4294967296; }
function stableSeed(id: string, x: number, y: number, start: number): number { let h = 2166136261; for (let i = 0; i < id.length; i += 1) h = Math.imul(h ^ id.charCodeAt(i), 16777619); h ^= Math.round(x) * 73856093; h ^= Math.round(y) * 19349663; h ^= (start | 0) * 83492791; return hash32(h); }
function emptyStats(): NativeHitFxStats { return { tick: 0, events: 0, hits: 0, playerHits: 0, explosions: 0, deaths: 0, duplicates: 0, skipped: 0, submitted: 0, fullFeedback: 0, minorHits: 0, nonPrimaryHits: 0, fxInstances: 0, bursts: 0, labels: 0, pulses: 0, poses: 0, pixelBlocks: 0, strokes: 0, burstsDropped: 0, shakeX: 0, shakeY: 0, fxIds: [], renderer: NATIVE_HIT_FX_RENDERER, pixelfxBackend: 'recipes', atlasPixelFxFrames: [] }; }

/** Owns only NativeHitFxLayer/NativeHitFxGraphics + lazy hit-number Labels below the supplied WorldRoot. */
export class NativeHitFxLayer {
  private readonly root: Node; private readonly layer: Node; private readonly g: Graphics | null;
  private readonly labels: LabelSlot[] = []; private readonly bursts: BurstSlot[] = [];
  private readonly feedback: HitFeedbackManager; private readonly theme: ThemeTokens;
  private readonly baseRoot: { x: number; y: number; z: number }; private readonly seen = new Set<number>();
  private probed: NativeAtlas | null = null; private atlasFx: string[] = [];
  private tick = 0; private camX = 0; private camY = 0; private visible = false; private blocks = 0; private strokes = 0;
  private shake = { x: 0, y: 0 };
  readonly stats: NativeHitFxStats = emptyStats();

  constructor(root: Node, options: { theme?: ThemeTokens; settings?: StageSettings } = {}) {
    this.root = root; this.theme = options.theme ?? SKIN01;
    this.feedback = new HitFeedbackManager({ theme: this.theme, settings: options.settings ?? {} });
    const rp: any = (root as any).position; this.baseRoot = { x: num(rp && rp.x, 0), y: num(rp && rp.y, 0), z: num(rp && rp.z, 0) };
    const layer = new Node('NativeHitFxLayer'); layer.layer = NATIVE_HIT_FX_LAYER; layer.parent = root;
    const lui = layer.addComponent(UITransform); lui.setContentSize(VIEW_W, VIEW_H); lui.setAnchorPoint(0.5, 0.5);
    const gn = new Node('NativeHitFxGraphics'); gn.layer = NATIVE_HIT_FX_LAYER; gn.parent = layer;
    const gui = gn.addComponent(UITransform); gui.setContentSize(VIEW_W, VIEW_H); gui.setAnchorPoint(0.5, 0.5);
    this.g = gn.addComponent(Graphics); this.layer = layer; layer.active = false;
    for (let i = 0; i < PIXELFX_CONCURRENCY_MAX; i += 1) this.bursts.push({ active: false, fxId: 'impacts/hit-spark', startTick: 0, durationTicks: 1, x: 0, y: 0, scale: 1, seed: 0, large: false });
  }
  get tickCount(): number { return this.tick; }
  get settings(): Readonly<StageSettings> { return this.feedback.getSettings(); }
  get stageOffset(): { readonly x: number; readonly y: number } { return this.shake; }
  get hitFeedback(): HitFeedbackManager { return this.feedback; }
  setSettings(patch: Partial<StageSettings>): void { this.feedback.setSettings(patch); }
  /** NativeWorld may apply squashX/squashY to the enemy node; this layer already draws the pulse ring itself. */
  poseForEnemy(enemyId: number | string): TargetPoseView | null { return this.feedback.targetPose('enemy:' + String(enemyId)); }
  targetPose(targetKey: string): TargetPoseView | null { return this.feedback.targetPose(targetKey); }
  playerPose(): TargetPoseView | null { return this.feedback.targetPose('player'); }

  hide(): void {
    if (!this.visible && !this.layer.active && this.tick === 0) { this.restoreRoot(); return; }
    this.visible = false; this.layer.active = false;
    if (this.g) { try { this.g.clear(); } catch (_e) { /* torn down */ } }
    for (let i = 0; i < this.labels.length; i += 1) { this.labels[i].node.active = false; this.labels[i].label.string = ''; }
    this.clearRun(); this.blocks = 0; this.strokes = 0; this.shake = { x: 0, y: 0 }; Object.assign(this.stats, emptyStats()); this.restoreRoot();
  }
  private clearRun(): void { this.feedback.reset(); this.seen.clear(); this.tick = 0; for (let i = 0; i < this.bursts.length; i += 1) this.bursts[i].active = false; this.restoreRoot(); }
  private restoreRoot(): void { try { this.root.setPosition(this.baseRoot.x, this.baseRoot.y, this.baseRoot.z); } catch (_e) { /* torn down */ } }
  private applyShake(dx: number, dy: number): void { this.shake = { x: dx, y: dy }; if (dx === 0 && dy === 0) { this.restoreRoot(); return; } try { this.root.setPosition(this.baseRoot.x + dx, this.baseRoot.y - dy, this.baseRoot.z); } catch (_e) { /* torn down */ } }

  sync(snap: any, options: NativeHitFxSyncOptions = {}): void {
    if (!snap || !snap.player) { if (this.visible) this.hide(); return; }
    const seconds = Number(snap.time); const nextTick = Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds * 60) : this.tick + 1;
    if (!this.visible || nextTick < this.tick - 1) { this.clearRun(); this.blocks = 0; this.strokes = 0; this.shake = { x: 0, y: 0 }; }
    this.visible = true; this.tick = nextTick; this.camX = num(snap.cameraX, 0); this.camY = num(snap.cameraY, 0);
    Object.assign(this.stats, emptyStats()); this.blocks = 0; this.strokes = 0;
    if (!this.layer.active) this.layer.active = true;
    const parent = this.layer.parent; if (parent) { try { this.layer.setSiblingIndex(parent.children.length - 1); } catch (_e) { /* not attached */ } }
    if (this.g) { try { this.g.clear(); } catch (_e) { /* ignore */ } }
    this.probeAtlas(options.atlas ?? null);
    const requests: BurstRequest[] = []; const events: any[] = Array.isArray(snap.events) ? snap.events : [];
    for (let i = 0; i < events.length; i += 1) this.consumeEvent(snap, events[i], options.skinFor, requests);
    this.feedback.advance(this.tick); this.pruneBursts();
    for (let i = 0; i < requests.length; i += 1) this.addBurst(requests[i]);
    const active = this.feedback.activeFx(); const fxSet = new Set<string>();
    for (let i = 0; i < active.length; i += 1) { const e = active[i]; if (e.age < 0) continue; const d = getPixelFxModule(e.fxId).durationTicks; let fade = 1; if (e.fadeOutAt !== null) fade = Math.max(0, 1 - (this.tick - e.fadeOutAt) / STOP_FADE); this.drawFx(e.fxId, e.age, d, e.x - this.camX, this.camY - e.y, 1, stableSeed(e.fxId, e.x, e.y, e.startTick), fade); fxSet.add(e.fxId); }
    let burstCount = 0;
    for (let i = 0; i < this.bursts.length; i += 1) { const b = this.bursts[i]; if (!b.active) continue; burstCount += 1; this.drawFx(b.fxId, this.tick - b.startTick, b.durationTicks, b.x - this.camX, this.camY - b.y, b.scale, b.seed, 1); fxSet.add(b.fxId); }
    this.drawPulses(snap); this.drawDamageNumbers();
    const off = this.feedback.worldOffset(this.tick); this.applyShake(off.x, off.y);
    const fs = this.feedback.stats; const s = this.stats;
    s.tick = this.tick; s.fxInstances = active.length; s.bursts = burstCount; s.pixelBlocks = this.blocks; s.strokes = this.strokes; s.shakeX = off.x; s.shakeY = off.y; s.fxIds = Array.from(fxSet).sort();
    s.fullFeedback = fs.fullFeedback; s.minorHits = fs.minorHits; s.nonPrimaryHits = fs.nonPrimaryHits; s.pixelfxBackend = this.feedback.fxBackend; s.atlasPixelFxFrames = this.atlasFx.slice();
  }
  private probeAtlas(atlas: NativeAtlas | null): void { if (atlas === this.probed) return; this.probed = atlas; this.atlasFx = []; if (!atlas || typeof atlas.frame !== 'function') return; for (let i = 0; i < PIXELFX_IDS.length; i += 1) { const id = PIXELFX_IDS[i]; try { if (atlas.frame(id)) this.atlasFx.push(id); } catch (_e) { /* unavailable */ } } }

  private consumeEvent(snap: any, ev: any, skinFor: ((id: string) => string | null | undefined) | undefined, requests: BurstRequest[]): void {
    if (!ev || typeof ev !== 'object') { this.stats.skipped += 1; return; }
    const id = Number(ev.id); if (!Number.isFinite(id)) { this.stats.skipped += 1; return; }
    if (this.seen.has(id)) { this.stats.duplicates += 1; return; } this.seen.add(id); this.stats.events += 1;
    const x = Number(ev.x), y = Number(ev.y); if (!Number.isFinite(x) || !Number.isFinite(y)) { this.stats.skipped += 1; return; }
    const type = String(ev.type ?? '');
    if (type === 'hit') {
      this.stats.hits += 1; const hit = this.targetForHit(snap, x, y); const key = String(ev.key ?? '');
      const tag = key ? weaponFeedbackTag(key, skinFor ? skinFor(key) : undefined) : null;
      this.stats.submitted += 1;
      this.feedback.submit({ tick: this.tick, hitSeq: id, targetKey: hit.key, amount: num(ev.amount, 0), impactClass: ev.heavy === true ? 'heavy' : 'light', flags: [], x, y, massClass: hit.massClass, isPlayer: false, feedbackTag: tag ?? undefined });
      return;
    }
    if (type === 'player-hit') {
      this.stats.playerHits += 1;
      this.stats.submitted += 1;
      this.feedback.submit({ tick: this.tick, hitSeq: id, targetKey: 'player', amount: num(ev.amount, 0), impactClass: ev.heavy === true ? 'heavy' : 'light', flags: [], x, y, isPlayer: true });
      requests.push({ fxId: 'impacts/blunt-hit', x, y, scale: 0.9, seed: hash32(id) }); return;
    }
    if (type === 'explosion') {
      this.stats.explosions += 1; const key = String(ev.key ?? ''); const tag = key ? weaponExplosionTag(key, skinFor ? skinFor(key) : undefined) : null;
      const fxId: PixelFxId = tag === 'flame-pillar' ? 'fire/flame-pillar' : tag === 'plasma-explosion' ? 'explosions/plasma-explosion' : tag === 'implosion' ? 'explosions/implosion' : 'explosions/small-explosion';
      requests.push({ fxId, x, y, scale: clamp(num(ev.radius, 32) / 32, 0.8, 2.2), seed: hash32(id) }); return;
    }
    if (type === 'enemy-death' || type === 'elite-death' || type === 'boss-death') {
      this.stats.deaths += 1;
      const fxId: PixelFxId = type === 'boss-death' ? 'explosions/plasma-explosion' : type === 'elite-death' ? 'impacts/ground-slam' : 'spawn/poof';
      requests.push({ fxId, x, y, scale: type === 'boss-death' ? 1.8 : type === 'elite-death' ? 1.25 : 0.9, seed: hash32(id) });
    }
  }
  private targetForHit(snap: any, x: number, y: number): { key: string; massClass: MassClass } {
    const enemies: any[] = Array.isArray(snap.enemies) ? snap.enemies : []; let best: any = null; let bestD = Infinity;
    for (let i = 0; i < enemies.length; i += 1) { const e = enemies[i]; if (!e) continue; const ex = Number(e.x), ey = Number(e.y); if (!Number.isFinite(ex) || !Number.isFinite(ey)) continue; const d = Math.hypot(ex - x, ey - y); const reach = Math.max(56, num(e.radius, 0) * 4); if (d <= reach && d < bestD) { best = e; bestD = d; } }
    if (!best) return { key: 'evt:' + Math.round(x / 16) + ':' + Math.round(y / 16), massClass: 'normal' };
    const cat = String(best.category ?? 'normal'); const massClass: MassClass = cat === 'boss' ? 'boss' : cat === 'elite' ? 'heavy' : cat === 'light' ? 'light' : 'normal';
    return { key: 'enemy:' + String(best.id), massClass };
  }
  private pruneBursts(): void { for (let i = 0; i < this.bursts.length; i += 1) { const b = this.bursts[i]; if (b.active && this.tick - b.startTick >= b.durationTicks) b.active = false; } }
  private addBurst(req: BurstRequest): void {
    const info = getPixelFxModule(req.fxId); let count = this.feedback.activeFxCount; let larges = this.feedback.largeFxCount;
    for (let i = 0; i < this.bursts.length; i += 1) { const b = this.bursts[i]; if (!b.active) continue; count += 1; if (b.large) larges += 1; }
    if (info.large && larges >= PIXELFX_LARGE_MAX) { this.stats.burstsDropped += 1; return; }
    if (count >= PIXELFX_CONCURRENCY_MAX) { this.stats.burstsDropped += 1; return; }
    let slot: BurstSlot | null = null; for (let i = 0; i < this.bursts.length; i += 1) if (!this.bursts[i].active) { slot = this.bursts[i]; break; }
    if (!slot) { this.stats.burstsDropped += 1; return; }
    slot.active = true; slot.fxId = req.fxId; slot.startTick = this.tick; slot.durationTicks = info.durationTicks; slot.x = Math.round(req.x); slot.y = Math.round(req.y); slot.scale = req.scale; slot.seed = req.seed; slot.large = info.large;
  }
  private ensureLabel(index: number): LabelSlot {
    const old = this.labels[index]; if (old) return old;
    const node = new Node('NativeHitNumber'); node.layer = NATIVE_HIT_FX_LAYER; node.parent = this.layer;
    const ui = node.addComponent(UITransform); ui.setContentSize(160, 40); ui.setAnchorPoint(0.5, 0.5);
    const label = node.addComponent(Label); label.fontSize = this.theme.sizes.fontSm; label.lineHeight = Math.round(this.theme.sizes.fontSm * 1.2); label.isBold = true; label.enableOutline = true; label.outlineWidth = 2; label.outlineColor = colorOf(this.theme.colors.damageStroke, 1); label.horizontalAlign = HorizontalTextAlignment.CENTER; label.verticalAlign = VerticalTextAlignment.CENTER; label.string = ''; node.active = false;
    const out: LabelSlot = { node, label, ui }; this.labels.push(out); return out;
  }
  private drawDamageNumbers(): void {
    const list = this.feedback.damageNumbers.snapshot(); let drawn = 0;
    for (let i = 0; i < list.length; i += 1) {
      const n = list[i]; const age = this.tick - n.spawnTick; if (age < 0 || age >= DAMAGE_NUMBER_LIFETIME_TICKS) continue;
      const slot = this.ensureLabel(drawn); const progress = clamp01(age / DAMAGE_NUMBER_LIFETIME_TICKS); const fadeStart = DAMAGE_NUMBER_LIFETIME_TICKS - DAMAGE_NUMBER_FADE_TICKS; const alpha = age > fadeStart ? Math.max(0, 1 - (age - fadeStart) / DAMAGE_NUMBER_FADE_TICKS) : 1;
      slot.node.setPosition(n.x + n.jitterX - this.camX, this.camY - (n.y - DAMAGE_NUMBER_START_OFFSET_PX - DAMAGE_NUMBER_RISE_PX * progress), 0);
      slot.label.string = String(n.value); slot.label.color = colorOf(this.theme.colors.damage, alpha); if (!slot.node.active) slot.node.active = true; drawn += 1;
    }
    for (let i = drawn; i < this.labels.length; i += 1) { const s = this.labels[i]; if (s.node.active) s.node.active = false; if (s.label.string) s.label.string = ''; }
    this.stats.labels = drawn;
  }
  private drawPulses(snap: any): void {
    const enemies: any[] = Array.isArray(snap.enemies) ? snap.enemies : []; let pulses = 0; let poses = 0;
    for (let i = 0; i < enemies.length; i += 1) {
      const e = enemies[i]; if (!e) continue; const p = this.feedback.targetPose('enemy:' + String(e.id)); if (!p) continue; if (p.pulseActive || p.squashActive) poses += 1; if (!p.pulseActive) continue; pulses += 1;
      const hx = p.hitX - this.camX, hy = this.camY - p.hitY; const base = Math.max(12, Math.min(60, num(e.radius, 16) * 1.4)) * p.pulseScale;
      this.ring(hx, hy, base, P.white, 3, 0.78); this.ring(hx, hy, base + 4, P.gold, 1.5, 0.55); this.rect(hx, hy, 6, 6, P.white, 0.9);
    }
    const pp = this.feedback.targetPose('player'); if (pp && (pp.pulseActive || pp.squashActive)) poses += 1;
    if (pp && pp.pulseActive) { pulses += 1; const hx = pp.hitX - this.camX, hy = this.camY - pp.hitY; this.ring(hx, hy, 14 * pp.pulseScale, P.white, 2, 0.8); this.ring(hx, hy, 19 * pp.pulseScale, P.red, 2, 0.6); }
    this.stats.pulses = pulses; this.stats.poses = poses;
  }
  private rect(x: number, y: number, w: number, h: number, hex: string, a: number): void { if (!(w > 0) || !(h > 0) || a <= 0) return; const g = this.g; if (!g) return; g.fillColor = colorOf(hex, a); g.fillRect(Math.round(x - w / 2), Math.round(y - h / 2), w, h); this.blocks += 1; }
  private dot(x: number, y: number, r: number, hex: string, a: number): void { if (!(r > 0) || a <= 0) return; const g = this.g; if (!g) return; g.fillColor = colorOf(hex, a); g.circle(x, y, r); g.fill(); this.blocks += 1; }
  private line(x1: number, y1: number, x2: number, y2: number, hex: string, w: number, a: number): void { if (a <= 0) return; const g = this.g; if (!g) return; g.lineWidth = Math.max(1, Math.min(12, w)); g.strokeColor = colorOf(hex, a); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); this.strokes += 1; }
  private ring(x: number, y: number, r: number, hex: string, w: number, a: number): void { if (!(r > 0) || a <= 0) return; const g = this.g; if (!g) return; g.lineWidth = Math.max(1, Math.min(12, w)); g.strokeColor = colorOf(hex, a); g.arc(x, y, r, 0, Math.PI * 2, false); g.stroke(); this.strokes += 1; }

  /** One distinct whitelist-only pixel-block silhouette per pixelfx id. */
  private drawFx(id: PixelFxId, age: number, duration: number, sx: number, sy: number, scale: number, seed: number, mul: number): void {
    const q = clamp01(age / Math.max(1, duration)); const env = Math.max(0, 1 - q * q) * mul; if (env <= 0.01) return; const S = clamp(scale, 0.6, 2.5);
    switch (id) {
      case 'impacts/hit-spark': { const sp = (3 + 9 * q) * S; for (let i = 0; i < 4; i += 1) { const a = Math.PI / 4 + i * Math.PI / 2; const len = (4 + (i % 2) * 4) * S; this.line(sx + Math.cos(a) * sp, sy + Math.sin(a) * sp, sx + Math.cos(a) * (sp + len), sy + Math.sin(a) * (sp + len), i % 2 ? P.gold : P.white, 2, env); this.rect(sx + Math.cos(a) * (sp + len), sy + Math.sin(a) * (sp + len), 3 * S, 3 * S, P.amber, env); } this.rect(sx, sy, (5 - 2 * q) * S, (5 - 2 * q) * S, P.white, env); break; }
      case 'impacts/blunt-hit': { const r = (8 + 13 * q) * S; this.ring(sx, sy, r, P.steel, 3, env); this.ring(sx, sy, Math.max(2, r - 4), P.gold, 1.5, env * 0.8); for (let i = 0; i < 6; i += 1) { const a = i * Math.PI / 3 + unit(seed, i); const rr = r + 4 * S; this.rect(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr, 5 * S, 5 * S, i % 2 ? P.gold : P.white, env); } this.rect(sx, sy, 6 * S, 6 * S, P.white, env); break; }
      case 'impacts/bullet-impact': { this.line(sx - (15 + 8 * q) * S, sy, sx + 5 * S, sy, P.amber, 3, env); for (let i = 0; i < 3; i += 1) this.rect(sx - (10 + i * 6 + 10 * q) * S, sy, 4 * S, 2 * S, P.gold, env * (0.85 - i * 0.2)); this.rect(sx + 4 * S, sy, 5 * S, 5 * S, P.white, env); for (let i = 0; i < 4; i += 1) { const a = Math.PI / 4 + i * Math.PI / 2; const rr = (11 + 11 * q) * S; this.rect(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr, 2.5 * S, 2.5 * S, P.white, env); } break; }
      case 'impacts/ricochet': { let px = sx - 12 * S, py = sy - 8 * S; for (let i = 1; i <= 4; i += 1) { const nx = sx + (i * 6 - 12) * S; const ny = sy + ((i % 2 === 0 ? 1 : -1) * (8 - 1.5 * i)) * S + (unit(seed, i) - 0.5) * 3 * S; this.line(px, py, nx, ny, i % 2 ? P.gold : P.white, 2.5, env); px = nx; py = ny; } this.ring(px, py, 3 * S, P.amber, 2, env); this.rect(px, py, 4 * S, 4 * S, P.white, env); break; }
      case 'impacts/crit-hit': { const rr = (11 + 16 * q) * S; for (let i = 0; i < 8; i += 1) { const a = i * Math.PI / 4 + 0.15; const long = i % 2 === 0 ? rr + 9 * S : rr + 4 * S; this.line(sx + Math.cos(a) * 4 * S, sy + Math.sin(a) * 4 * S, sx + Math.cos(a) * long, sy + Math.sin(a) * long, i % 2 ? P.white : P.gold, i % 2 ? 2 : 3, env); } this.ring(sx, sy, rr * 0.72, P.amber, 2, env); this.rect(sx, sy, 7 * S, 7 * S, P.white, env); for (let i = 0; i < 4; i += 1) { const a = Math.PI / 4 + i * Math.PI / 2; this.rect(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr, 4 * S, 4 * S, P.gold, env); } break; }
      case 'impacts/ground-slam': { const r = (15 + 34 * q) * S; this.ring(sx, sy, r, P.steel, 3, env); this.ring(sx, sy, Math.max(3, r - 7), P.ember, 2, env * 0.8); for (let i = 0; i < 12; i += 1) { const a = i * Math.PI / 6; this.line(sx + Math.cos(a) * r, sy + Math.sin(a) * r, sx + Math.cos(a) * (r + 6 * S), sy + Math.sin(a) * (r + 6 * S), i % 2 ? P.gold : P.dust, 2.5, env); } for (let i = 0; i < 4; i += 1) { const a = i * Math.PI / 2 + 0.35; this.line(sx + Math.cos(a) * 5 * S, sy + Math.sin(a) * 5 * S, sx + Math.cos(a + 0.25) * 17 * S, sy + Math.sin(a + 0.25) * 17 * S, P.dark, 3, env); } break; }
      case 'lightning/zap-hit': { const dx = [0, -6, 5, -4, 6, 0]; let px = sx, py = sy + 24 * S; for (let i = 1; i < dx.length; i += 1) { const nx = sx + dx[i] * S + (unit(seed, i) - 0.5) * 2 * S; const ny = sy + (24 - i * 9.6) * S; this.line(px, py, nx, ny, i % 2 ? P.cyan : P.white, 3, env); px = nx; py = ny; } this.line(sx + 5 * S, sy + 2 * S, sx + (14 + 8 * q) * S, sy + (12 - 4 * q) * S, P.cyan, 2, env); this.ring(sx, sy, (8 + 10 * q) * S, P.cyan, 2, env); this.rect(sx, sy, 5 * S, 5 * S, P.white, env); break; }
      case 'explosions/plasma-explosion': { const r = (10 + 28 * q) * S; this.ring(sx, sy, r, P.violet, 4, env); this.ring(sx, sy, Math.max(2, r * 0.62), P.pink, 2.5, env); for (let i = 0; i < 10; i += 1) { const a = i * Math.PI / 5 + unit(seed, i) * 0.3; const rr = r + (4 + 9 * unit(seed, i + 20)) * S; this.rect(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr, (4 + 3 * (i % 2)) * S, (4 + 3 * (i % 2)) * S, i % 2 ? P.violet : P.pink, env); } this.dot(sx, sy, 5 * S, P.white, env); this.ring(sx, sy, r + 8 * S, P.pink, 1.5, env * 0.5); break; }
      case 'explosions/implosion': { const r = (4 + 26 * (1 - q)) * S; this.ring(sx, sy, r, P.violet, 3, env); for (let i = 0; i < 8; i += 1) { const a = i * Math.PI / 4; this.line(sx + Math.cos(a) * (r + 13 * S), sy + Math.sin(a) * (r + 13 * S), sx + Math.cos(a) * Math.max(2, r), sy + Math.sin(a) * Math.max(2, r), i % 2 ? P.violet : P.pink, 2, env); this.rect(sx + Math.cos(a) * (r + 15 * S), sy + Math.sin(a) * (r + 15 * S), 3 * S, 3 * S, P.pink, env); } this.dot(sx, sy, 4 * S, P.dark, env); break; }
      case 'explosions/small-explosion': { const r = (8 + 24 * q) * S; this.ring(sx, sy, r, P.orange, 3, env); for (let i = 0; i < 9; i += 1) { const a = i * Math.PI * 2 / 9 + unit(seed, i) * 0.25; const rr = (13 + 22 * q) * S; this.rect(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr, (5 - 2 * q) * S, (5 - 2 * q) * S, i % 3 === 0 ? P.amber : i % 3 === 1 ? P.orange : P.ember, env); } this.rect(sx, sy, (10 - 4 * q) * S, (10 - 4 * q) * S, P.white, env); for (let i = 0; i < 4; i += 1) { const a = i * Math.PI / 2 + 0.7; this.dot(sx + Math.cos(a) * r, sy + Math.sin(a) * r, 3 * S, P.dust, env * 0.7); } break; }
      case 'spawn/poof': { for (let i = 0; i < 7; i += 1) { const a = i * Math.PI * 2 / 7 + unit(seed, i) * 0.4; const rr = (5 + (15 + 7 * unit(seed, i + 10)) * q) * S; this.dot(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr + 3 * q * S, (3 + 3 * unit(seed, i + 30)) * S, i % 2 ? P.dust : P.steel, env * (0.9 - q * 0.45)); } this.ring(sx, sy, (8 + 13 * q) * S, P.dust, 2, env * 0.6); this.rect(sx, sy + (3 + 8 * q) * S, 3 * S, 3 * S, P.gold, env); break; }
      case 'pickups/collect-burst': { const rr = (10 + 20 * q) * S; for (let i = 0; i < 8; i += 1) { const a = i * Math.PI / 4 + q * 0.6; const x = sx + Math.cos(a) * rr, y = sy + Math.sin(a) * rr; this.rect(x, y, 5 * S, 2 * S, i % 2 ? P.gold : P.amber, env); this.rect(x, y, 2 * S, 5 * S, i % 2 ? P.gold : P.amber, env); } this.ring(sx, sy, Math.max(2, rr * 0.5), P.gold, 1.5, env); this.rect(sx, sy, 5 * S, 5 * S, P.white, env); break; }
      case 'fire/flame-pillar': { for (let i = 0; i < 7; i += 1) { const f = i / 6; const h = (24 + 22 * q) * S * (1 - 0.16 * f); const w = (11 - i * 1.1) * S; const sway = Math.sin((q * 3 + f) * Math.PI) * 4 * S; this.rect(sx + sway * (0.3 + f), sy + (h / 2 - 6 * S) + f * 6 * S, w, h / 7 + 2, i < 2 ? P.orange : i < 4 ? P.ember : i < 6 ? P.amber : P.white, env); } for (let i = 0; i < 5; i += 1) this.rect(sx + (unit(seed, i) - 0.5) * 26 * S, sy + (25 + 25 * unit(seed, i + 8) + 18 * q) * S, 3 * S, 3 * S, i % 2 ? P.amber : P.ember, env * 0.8); this.ring(sx, sy - 5 * S, (11 + 6 * q) * S, P.ember, 2, env * 0.7); break; }
      case 'fire/spirit-flame': { for (let i = 0; i < 5; i += 1) { const f = i / 4; const sway = Math.sin((q + f) * Math.PI * 2) * 5 * S; this.rect(sx + sway * (0.3 + f), sy + (2 + f * (20 + 8 * q)) * S, (8 - i) * S, (5 - i * 0.4) * S, i % 2 ? P.teal : P.cyan, env * (0.9 - 0.1 * i)); } this.rect(sx, sy - 2 * S, 4 * S, 4 * S, P.white, env); this.ring(sx, sy - 4 * S, (9 + 7 * q) * S, P.teal, 2, env * 0.8); this.rect(sx - 9 * S, sy + (13 + 8 * q) * S, 2.5 * S, 2.5 * S, P.green, env); this.rect(sx + 8 * S, sy + (18 + 5 * q) * S, 2.5 * S, 2.5 * S, P.green, env); break; }
      case 'water/ripples': { this.ring(sx, sy, (7 + 9 * q) * S, P.cyan, 2, env); this.ring(sx, sy, (13 + 17 * q) * S, P.rain, 2, env * 0.8); this.ring(sx, sy, (19 + 25 * q) * S, P.blue, 1.5, env * 0.55); for (let i = 0; i < 4; i += 1) { const a = i * Math.PI / 2 + 0.4; this.rect(sx + Math.cos(a) * 14 * S, sy + Math.sin(a) * 14 * S, 3 * S, 3 * S, P.cyan, env); } break; }
      case 'water/rain-splash': { for (let i = -1; i <= 1; i += 1) { const len = (12 + (i === 0 ? 7 : 0)) * S * (1 - 0.5 * q); this.line(sx + i * 9 * S, sy + 22 * S, sx + i * 9 * S, sy + 22 * S - len, P.rain, 2, env); } this.line(sx, sy - 1 * S, sx - 10 * S, sy - 8 * S, P.cyan, 2, env); this.line(sx, sy - 1 * S, sx + 10 * S, sy - 8 * S, P.cyan, 2, env); this.ring(sx, sy - 2 * S, (5 + 11 * q) * S, P.blue, 2, env); this.rect(sx, sy - 3 * S, 3 * S, 3 * S, P.white, env); break; }
      case 'water/drip': { for (let i = 0; i < 3; i += 1) this.rect(sx + Math.sin((i + q) * Math.PI) * 4 * S, sy + (19 + i * 7 - 13 * q) * S, (3 + (i === 0 ? 2 : 0)) * S, (5 + (i === 0 ? 2 : 0)) * S, i === 0 ? P.cyan : P.blue, env * (0.9 - i * 0.15)); this.ring(sx, sy - 4 * S, (8 + 13 * q) * S, P.rain, 2, env); this.dot(sx, sy - 4 * S, 2 * S, P.white, env); break; }
    }
  }
}
