/**
 * Native weapon FX layer (Cocos Creator 3.8.x). This is the presentation-only weapon layer for the
 * native world: real atlas SpriteFrames for every projectile/zone weapon icon, plus a single pooled
 * cc.Graphics for family-specific trails, fan arcs, auras, circles and telegraph marks.
 *
 * It owns its nodes below WorldRoot and reads a RunSnapshot without touching the simulation. Weapon
 * profiles are selected by semantic effect kind + owned weapon ids (never by content-specific if?s).
 * The old Canvas2D drawer remains as drawing reference; this module contains no DOM or Canvas2D use.
 */
import { Color, Graphics, Node, Sprite, UITransform, type SpriteFrame } from 'cc';
import type { NativeAtlas } from '../../cocos/NativeAtlas';
import { NativeHitFxLayer, type NativeHitFxStats } from './native-hit-fx';
import { weaponFxForKind, type WeaponFxProfile } from './weapon-fx';

/** Cocos Layers.Enum.UI_2D; the UI camera must include it (same as the nodes in Main.scene). */
export const NATIVE_WEAPON_FX_LAYER = 33554432;
const VIEW_WIDTH = 720;
const VIEW_HEIGHT = 1280;
const WHITE_HEX = '#ffffff';

export interface NativeWeaponFxSyncOptions {
  /** Resolve a W10/WE10 skin suffix from the hero; absent means profile A. */
  skinFor?: (weaponId: string) => string | null | undefined;
}

export interface NativeWeaponFxStats {
  projectiles: number;
  zones: number;
  sprites: number;
  trails: number;
  missingFrames: number;
  skipped: number;
  kinds: string[];
  missingQueries: string[];
  /** Native hit feedback counters (same layer tree; consumed from snap.events). */
  hits: number;
  playerHits: number;
  explosions: number;
  deaths: number;
  fxInstances: number;
  labels: number;
  pulses: number;
  shakeX: number;
  shakeY: number;
  hit: NativeHitFxStats | null;
}

interface IconSlot {
  node: Node;
  sprite: Sprite;
  ui: UITransform;
  frame: SpriteFrame | null;
  size: number;
  alpha: number;
}

const RGB_CACHE = new Map<string, readonly [number, number, number]>();
const ALPHA_COLORS = new Map<number, Color>();

function rgbOf(hex: string): readonly [number, number, number] {
  const key = typeof hex === 'string' ? hex : '#ffffff';
  const hit = RGB_CACHE.get(key);
  if (hit) return hit;
  const m = /^#?([0-9a-fA-F]{6})$/.exec(key);
  let r = 255, g = 255, b = 255;
  if (m) { r = parseInt(m[1].slice(0, 2), 16); g = parseInt(m[1].slice(2, 4), 16); b = parseInt(m[1].slice(4, 6), 16); }
  const out = [r, g, b] as const;
  RGB_CACHE.set(key, out);
  return out;
}

function fxColor(hex: string, alpha: number): Color {
  const a = Math.max(0, Math.min(255, Math.round(Number.isFinite(alpha) ? alpha * 255 : 255)));
  const key = (typeof hex === 'string' ? hex : WHITE_HEX) + ':' + a;
  const hit = COLOR_CACHE.get(key);
  if (hit) return hit;
  const [r, g, b] = rgbOf(hex);
  const c = new Color(r, g, b, a);
  COLOR_CACHE.set(key, c);
  return c;
}

const COLOR_CACHE = new Map<string, Color>();

function whiteAlpha(alpha: number): Color {
  const a = Math.max(0, Math.min(255, Math.round(alpha)));
  const hit = ALPHA_COLORS.get(a);
  if (hit) return hit;
  const c = new Color(255, 255, 255, a);
  ALPHA_COLORS.set(a, c);
  return c;
}

function num(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clamp01(value: number): number { return Math.max(0, Math.min(1, value)); }

/**
 * Presentation-only layer. Create once per NativeWorld with its root, then call sync(snap, atlas, opts)
 * each frame. NativeWorld keeps drawing its own pools; this layer separately draws all owner=player
 * weapon projectiles and zones (including instant arc/slash zones, which the base world may skip).
 */
export class NativeWeaponFxLayer {
  private readonly layer: Node;
  private readonly g: Graphics | null;
  private readonly slots: IconSlot[] = [];
  private used = 0;
  private tick = 0;
  private camX = 0;
  private camY = 0;
  private visible = false;
  private readonly kindSet = new Set<string>();
  private readonly missingSet = new Set<string>();
  private readonly hitFx: NativeHitFxLayer | null;
  readonly stats: NativeWeaponFxStats = { projectiles: 0, zones: 0, sprites: 0, trails: 0, missingFrames: 0, skipped: 0, kinds: [], missingQueries: [], hits: 0, playerHits: 0, explosions: 0, deaths: 0, fxInstances: 0, labels: 0, pulses: 0, shakeX: 0, shakeY: 0, hit: null };

  constructor(root: Node) {
    const layer = new Node('NativeWeaponFxLayer');
    layer.layer = NATIVE_WEAPON_FX_LAYER;
    layer.parent = root;
    const layerUi = layer.addComponent(UITransform);
    layerUi.setContentSize(VIEW_WIDTH, VIEW_HEIGHT);
    layerUi.setAnchorPoint(0.5, 0.5);
    const gn = new Node('NativeWeaponFxGraphics');
    gn.layer = NATIVE_WEAPON_FX_LAYER;
    gn.parent = layer;
    const gui = gn.addComponent(UITransform);
    gui.setContentSize(VIEW_WIDTH, VIEW_HEIGHT);
    gui.setAnchorPoint(0.5, 0.5);
    this.g = gn.addComponent(Graphics);
    this.layer = layer;
    layer.active = false;
    try {
      this.hitFx = new NativeHitFxLayer(root);
    } catch (_e) {
      this.hitFx = null;
    }
  }

  /** Hide all this layer's sprites and Graphics without destroying pools. */
  hide(): void {
    this.hitFx?.hide();
    this.visible = false;
    this.used = 0;
    if (this.g) { try { this.g.clear(); } catch (_e) { /* drawing may be mid-teardown */ } }
    for (let i = 0; i < this.slots.length; i += 1) {
      const s = this.slots[i];
      if (s.node.active) s.node.active = false;
    }
    if (this.layer.active) this.layer.active = false;
    this.resetStats();
  }

  private resetStats(): void {
    this.kindSet.clear(); this.missingSet.clear();
    this.stats.projectiles = 0; this.stats.zones = 0; this.stats.sprites = 0; this.stats.trails = 0;
    this.stats.missingFrames = 0; this.stats.skipped = 0; this.stats.kinds = []; this.stats.missingQueries = [];
    this.stats.hits = 0; this.stats.playerHits = 0; this.stats.explosions = 0; this.stats.deaths = 0;
    this.stats.fxInstances = 0; this.stats.labels = 0; this.stats.pulses = 0; this.stats.shakeX = 0; this.stats.shakeY = 0; this.stats.hit = null;
  }

  /**
   * Draw the player weapon layer for one frame. All Cocos coordinates are derived from cameraX/cameraY:
   * sx = simulation x - cameraX, sy = cameraY - simulation y (Cocos y points up).
   */
  sync(snap: any, atlas: NativeAtlas | null, options?: NativeWeaponFxSyncOptions): void {
    this.tick += 1;
    if (!snap || !snap.player) { this.hide(); return; }
    const camerasOk = Number.isFinite(Number(snap.cameraX)) && Number.isFinite(Number(snap.cameraY));
    this.camX = camerasOk ? Number(snap.cameraX) : 0;
    this.camY = camerasOk ? Number(snap.cameraY) : 0;
    this.used = 0;
    this.resetStats();
    if (!this.layer.active) this.layer.active = true;
    this.visible = true;
    const parent = this.layer.parent;
    if (parent) { try { this.layer.setSiblingIndex(parent.children.length - 1); } catch (_e) { /* not attached */ } }
    if (this.g) { try { this.g.clear(); } catch (_e) { /* ignore */ } }

    const weapons: any[] = Array.isArray(snap.player.weapons) ? snap.player.weapons : [];
    const owned = weapons.map((w: any) => String(w && (w.id ?? w.weaponId) || '')).filter((id) => id.length > 0);
    const ownedIds = owned.length > 0 ? owned : undefined;
    const skinFor = options && options.skinFor;

    const projectiles: any[] = Array.isArray(snap.projectiles) ? snap.projectiles : [];
    for (let i = 0; i < projectiles.length; i += 1) {
      const pr = projectiles[i];
      if (!pr || pr.owner !== 'player') continue;
      const x = num(pr.x, NaN), y = num(pr.y, NaN);
      if (!Number.isFinite(x) || !Number.isFinite(y)) { this.stats.skipped += 1; continue; }
      const profile = weaponFxForKind(pr.kind, ownedIds, skinFor);
      if (!profile) { this.stats.skipped += 1; continue; }
      this.kindSet.add(profile.kind);
      this.stats.projectiles += 1;
      const angle = num(pr.angle, 0);
      const radius = Math.max(3, Math.min(40, num(pr.radius, 6)));
      const t = this.tick * 0.016 + Math.abs(num(pr.id, 0)) * 0.371;
      this.drawProjectileTrail(profile, x, y, angle, radius, t);
      this.drawProjectileIcons(atlas, profile, x, y, angle, radius, t);
    }

    const zones: any[] = Array.isArray(snap.zones) ? snap.zones : [];
    for (let i = 0; i < zones.length; i += 1) {
      const z = zones[i];
      if (!z || z.owner !== 'player') continue;
      const x = num(z.x, NaN), y = num(z.y, NaN);
      if (!Number.isFinite(x) || !Number.isFinite(y)) { this.stats.skipped += 1; continue; }
      const profile = weaponFxForKind(z.kind, ownedIds, skinFor);
      if (!profile) { this.stats.skipped += 1; continue; }
      this.kindSet.add(profile.kind);
      this.stats.zones += 1;
      this.drawZone(atlas, profile, z, x, y);
    }

    for (let i = this.used; i < this.slots.length; i += 1) {
      const s = this.slots[i];
      if (s.node.active) s.node.active = false;
    }
    this.stats.sprites = this.used;
    this.stats.kinds = Array.from(this.kindSet).sort();
    this.stats.missingQueries = Array.from(this.missingSet).sort();
    // Hit feedback is consumed from the same snapshot here, so NativeWorld only needs the existing
    // nativeWeaponFx.sync call; stats.hits / hit / labels / shake* are exposed through fxStats.
    this.hitFx?.sync(snap, { skinFor, atlas });
    const hs = this.hitFx ? this.hitFx.stats : null;
    this.stats.hit = hs;
    if (hs) {
      this.stats.hits = hs.hits; this.stats.playerHits = hs.playerHits; this.stats.explosions = hs.explosions; this.stats.deaths = hs.deaths;
      this.stats.fxInstances = hs.fxInstances; this.stats.labels = hs.labels; this.stats.pulses = hs.pulses; this.stats.shakeX = hs.shakeX; this.stats.shakeY = hs.shakeY;
    }
  }

  // ---- Graphics primitives (all accept simulation coordinates; conversion happens here) ----

  private line(x1: number, y1: number, x2: number, y2: number, color: string, width: number, alpha: number): void {
    const g = this.g; if (!g) return;
    g.lineWidth = Math.max(1, Math.min(16, num(width, 1)));
    g.strokeColor = fxColor(color, alpha);
    g.moveTo(x1 - this.camX, this.camY - y1);
    g.lineTo(x2 - this.camX, this.camY - y2);
    g.stroke();
    this.stats.trails += 1;
  }

  private circle(x: number, y: number, radius: number, color: string, alpha: number): void {
    if (!(radius > 0)) return;
    const g = this.g; if (!g) return;
    g.fillColor = fxColor(color, alpha);
    g.circle(x - this.camX, this.camY - y, radius);
    g.fill();
    this.stats.trails += 1;
  }

  private ring(x: number, y: number, radius: number, start: number, end: number, color: string, width: number, alpha: number): void {
    if (!(radius > 0) || !Number.isFinite(start) || !Number.isFinite(end)) return;
    const g = this.g; if (!g) return;
    g.lineWidth = Math.max(1, Math.min(16, num(width, 1)));
    g.strokeColor = fxColor(color, alpha);
    // Simulation y points down; mirror the angles and sweep clockwise in Cocos' y-up space.
    g.arc(x - this.camX, this.camY - y, radius, -start, -end, false);
    g.stroke();
    this.stats.trails += 1;
  }

  private wedge(x: number, y: number, radius: number, start: number, end: number, color: string, alpha: number): void {
    if (!(radius > 0) || !(end > start)) return;
    const g = this.g; if (!g) return;
    const steps = Math.max(2, Math.ceil((end - start) / 0.16));
    g.fillColor = fxColor(color, alpha);
    g.moveTo(x - this.camX, this.camY - y);
    for (let i = 0; i <= steps; i += 1) {
      const a = start + ((end - start) * i) / steps;
      g.lineTo(x - this.camX + Math.cos(a) * radius, this.camY - y - Math.sin(a) * radius);
    }
    g.close();
    g.fill();
    this.stats.trails += 1;
  }

  // ---- Sprite pool ----

  private acquireSlot(): IconSlot {
    const node = new Node('NativeWeaponFxSprite');
    node.layer = NATIVE_WEAPON_FX_LAYER;
    node.parent = this.layer;
    const ui = node.addComponent(UITransform);
    ui.setAnchorPoint(0.5, 0.5);
    ui.setContentSize(16, 16);
    const sprite = node.addComponent(Sprite);
    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    node.active = false;
    const slot: IconSlot = { node, sprite, ui, frame: null, size: 0, alpha: 255 };
    this.slots.push(slot);
    return slot;
  }

  /** Place one real atlas frame at a simulation coordinate (rotation is simulation clockwise radians). */
  private placeIcon(
    atlas: NativeAtlas | null, queryId: string, x: number, y: number, size: number, rotation: number, alpha: number,
  ): boolean {
    let frame: SpriteFrame | null = null;
    if (atlas && atlas.ready) {
      try { frame = atlas.frame(queryId); } catch (_e) { frame = null; }
    }
    if (!frame) {
      this.stats.missingFrames += 1;
      this.missingSet.add(queryId);
      return false;
    }
    const slot = this.used < this.slots.length ? this.slots[this.used] : this.acquireSlot();
    this.used += 1;
    if (slot.frame !== frame) { slot.sprite.spriteFrame = frame; slot.frame = frame; }
    const px = Math.max(16, Math.round(size));
    if (slot.size !== px) { slot.ui.setContentSize(px, px); slot.size = px; }
    const a = Math.max(0, Math.min(255, Math.round(alpha)));
    if (slot.alpha !== a) { slot.sprite.color = whiteAlpha(a); slot.alpha = a; }
    slot.node.setPosition(x - this.camX, this.camY - y, 0);
    slot.node.setRotationFromEuler(0, 0, (-rotation * 180) / Math.PI);
    if (!slot.node.active) slot.node.active = true;
    return true;
  }

  private drawMissingGlyph(profile: WeaponFxProfile, x: number, y: number, angle: number): void {
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const a = profile.accent || '#ffe6b0';
    this.line(x - cos * 14, y - sin * 14, x + cos * 14, y + sin * 14, a, 3, 0.9);
    this.line(x - sin * 5 - cos * 5, y + cos * 5 - sin * 5, x + cos * 8, y + sin * 8, '#fff4d0', 2, 0.8);
    this.line(x + sin * 5 - cos * 5, y - cos * 5 - sin * 5, x + cos * 8, y + sin * 8, '#fff4d0', 2, 0.8);
  }

  private drawProjectileIcons(atlas: NativeAtlas | null, profile: WeaponFxProfile, x: number, y: number, angle: number, radius: number, t: number): void {
    const accent = profile.accent;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const mainQ = profile.projectileQueryId ?? profile.queryId;
    const rotOff = profile.projectileQueryId ? (profile.projectileRotationOffset ?? profile.rotationOffset) : profile.rotationOffset;
    const spin = profile.kind === 'boomerang' ? Math.sin(t * 2.4) * 0.9 : 0;
    const mainSize = Math.max(16, Math.round(profile.projectileScale * 16));

    if (profile.kind === 'ricochet') {
      const spacing = Math.max(13, radius * 2.3);
      for (let i = 2; i >= 1; i -= 1) {
        const ok = this.placeIcon(atlas, mainQ, x - cos * spacing * i, y - sin * spacing * i, mainSize, angle + rotOff, i === 1 ? 0.34 * 255 : 0.15 * 255);
        if (!ok) this.drawMissingGlyph(profile, x - cos * spacing * i, y - sin * spacing * i, angle);
      }
    }
    if (profile.projectileQueryId && profile.projectileQueryId !== profile.queryId) {
      if (!this.placeIcon(atlas, profile.queryId, x, y, 32, t * 0.7, 0.82 * 255)) this.drawMissingGlyph(profile, x, y, t * 0.7);
    }
    const placed = this.placeIcon(atlas, mainQ, x, y, mainSize, angle + rotOff + spin, 255);
    if (!placed) this.drawMissingGlyph(profile, x, y, angle + rotOff + spin);
    // accent-only halo for the flying sword, drawn as Graphics after its sprite slots are allocated
    if (profile.kind === 'ricochet') this.ring(x, y, Math.max(10, radius + 4), t * 1.6, t * 1.6 + Math.PI * 0.7, accent, 1.5, 0.3);
  }

  // ---- Trails (ported from the legacy Canvas2D reference, now using Cocos Graphics) ----

  private drawProjectileTrail(profile: WeaponFxProfile, x: number, y: number, angle: number, radius: number, t: number): void {
    const cos = Math.cos(angle), sin = Math.sin(angle), accent = profile.accent;
    switch (profile.kind) {
      case 'ricochet': {
        const spacing = Math.max(13, radius * 2.3);
        this.line(x - cos * spacing * 3.1, y - sin * spacing * 3.1, x - cos * spacing * 0.6, y - sin * spacing * 0.6, accent, 2, 0.55);
        this.line(x - cos * 12 - sin * 8, y - sin * 12 + cos * 8, x + sin * 6, y - cos * 6, '#ffe2c0', 1.5, 0.6);
        break;
      }
      case 'boomerang': {
        this.ring(x - cos * (radius + 6), y - sin * (radius + 6), radius * 1.5, angle + 0.2, angle + 1.7, accent, 2, 0.45);
        this.ring(x - cos * (radius + 12), y - sin * (radius + 12), radius * 2.1, angle + 0.7, angle + 2.2, '#ffe2ea', 1.5, 0.28);
        this.line(x - cos * (radius + 18), y - sin * (radius + 18), x, y, accent, 2, 0.4);
        break;
      }
      case 'straight': {
        const tail = Math.max(18, radius * 3.2);
        this.line(x - cos * tail, y - sin * tail, x - cos * 3, y - sin * 3, accent, 4, 0.55);
        this.line(x - cos * (tail + 8), y - sin * (tail + 8), x - cos * (tail * 0.5), y - sin * (tail * 0.5), '#fff3cf', 1.5, 0.5);
        if (profile.evolved) {
          const ox = -sin * 6, oy = cos * 6;
          this.line(x - cos * 18 + ox, y - sin * 18 + oy, x - cos * 5 + ox, y - sin * 5 + oy, accent, 2, 0.35);
          this.line(x - cos * 18 - ox, y - sin * 18 - oy, x - cos * 5 - ox, y - sin * 5 - oy, accent, 2, 0.35);
        }
        break;
      }
      case 'burst': {
        const ox = -sin * 4, oy = cos * 4;
        this.line(x - cos * 14 + ox, y - sin * 14 + oy, x - cos * 2 + ox, y - sin * 2 + oy, accent, 2.5, 0.55);
        this.line(x - cos * 18 - ox, y - sin * 18 - oy, x - cos * 4 - ox, y - sin * 4 - oy, '#fff2cc', 1.5, 0.4);
        if (profile.evolved) this.line(x - cos * 22, y - sin * 22, x - cos * 6, y - sin * 6, accent, 3, 0.32);
        break;
      }
      case 'fan': {
        for (const d of [-0.24, 0, 0.24]) {
          const a = angle + d;
          this.line(x - Math.cos(a) * 15, y - Math.sin(a) * 15, x - Math.cos(a) * 2, y - Math.sin(a) * 2, accent, 2, 0.5);
        }
        if (profile.evolved) this.ring(x, y, radius + 7, angle + 0.8, angle + 2.4, '#fff1c8', 1.5, 0.32);
        break;
      }
      case 'hook': {
        for (let i = 1; i <= 3; i += 1) {
          const d = 8 + i * 8;
          this.circle(x - cos * d, y - sin * d, 2.2, accent, 0.55 - i * 0.12);
        }
        this.line(x - cos * 34, y - sin * 34, x - cos * 4, y - sin * 4, accent, 2, 0.4);
        this.line(x + cos * (radius + 3), y + sin * (radius + 3), x + cos * (radius + 10) - sin * 6, y + sin * (radius + 10) + cos * 6, '#fff5d8', 2, 0.6);
        break;
      }
      case 'missile': {
        for (let i = 1; i <= 3; i += 1) {
          const d = i * (radius * 0.75 + 6);
          this.circle(x - cos * d, y - sin * d, Math.max(1.5, radius * 0.62 - i * 1.6), i === 1 ? '#fff0b0' : accent, 0.42 - i * 0.1);
        }
        this.line(x - cos * (radius + 22), y - sin * (radius + 22), x - cos * 4, y - sin * 4, accent, 2.5, 0.5);
        if (profile.evolved) this.line(x - cos * 26 - sin * 10, y - sin * 26 + cos * 10, x - cos * 8 - sin * 4, y - sin * 8 + cos * 4, '#ffe6a6', 1.5, 0.35);
        break;
      }
      case 'bomb': case 'bounce-bomb': {
        for (let i = 1; i <= 3; i += 1) {
          const d = radius + i * 8;
          this.circle(x - cos * d + sin * (i % 2 ? 4 : -3), y - sin * d - cos * (i % 2 ? 4 : -3), 2.4, i === 1 ? '#ffe6ad' : accent, 0.48 - i * 0.11);
        }
        break;
      }
      case 'turret': {
        this.line(x - cos * 3 - sin * 3, y - sin * 3 + cos * 3, x - cos * 15 - sin * 3, y - sin * 15 + cos * 3, '#fff1c4', 2, 0.55);
        this.line(x - cos * 3 + sin * 3, y - sin * 3 - cos * 3, x - cos * 15 + sin * 3, y - sin * 15 - cos * 3, accent, 2, 0.5);
        break;
      }
      case 'orbit-bomb': {
        this.ring(x, y, radius + 7, t * 0.6, t * 0.6 + Math.PI * 1.5, accent, 2, 0.65);
        this.circle(x + Math.cos(t * 0.6) * (radius + 7), y + Math.sin(t * 0.6) * (radius + 7), 2.4, '#fff0cf', 0.8);
        break;
      }
      default: {
        this.line(x - cos * (radius + 12), y - sin * (radius + 12), x - cos * 3, y - sin * 3, accent, 2.5, 0.5);
      }
    }
  }

  // ---- Zones ----

  private drawZone(atlas: NativeAtlas | null, profile: WeaponFxProfile, zone: any, x: number, y: number): void {
    const rawKind = String(zone.kind ?? '').trim().toLowerCase().replace(/[\s_]+/g, '-');
    const accent = profile.accent;
    const tk = this.tick;
    const phase = Math.abs(num(zone.id, 0)) * 0.618;
    const t = tk * 0.016 + phase;
    const radius = Math.max(0, num(zone.radius, 0));
    const angle = num(zone.angle, 0);
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const length = Math.max(0, num(zone.length, 0));
    const width = Math.max(1, num(zone.width, 4));
    const half = Number.isFinite(Number(zone.halfAngle)) ? Math.max(0, Math.min(Math.PI, Number(zone.halfAngle))) : 0;
    const age = Math.max(0, num(zone.age, 0));
    const ttl = Math.max(0, num(zone.ttl, 0));
    const span = Math.max(0.001, age + ttl);
    const progress = clamp01(age / span);
    const remaining = ttl > 0 ? clamp01(ttl / span) : 1;
    const fade = 0.6 + 0.4 * remaining;
    const shape = typeof zone.shape === 'string' ? zone.shape.toLowerCase() : '';
    const full = zone.fullCircle === true || shape === 'circle';
    const r0 = Math.max(0, num(zone.radius, 0));
    const sx = x - r0 * cos, sy = y - r0 * sin;
    const ex = sx + length * cos, ey = sy + length * sin;
    const icon = (atlas: NativeAtlas | null, q: string, ix: number, iy: number, rot: number, size: number, alpha: number): void => {
      if (!this.placeIcon(atlas, q, ix, iy, size, rot, clamp01(alpha) * 255)) this.drawMissingGlyph(profile, ix, iy, rot);
    };
    switch (profile.kind) {
      case 'arc': {
        const R = Math.max(14, radius || 95);
        const spanAngle = full ? Math.PI * 2 : Math.max(0.05, half * 2);
        const start = full ? 0 : angle - half;
        const lead = full ? Math.PI * 2 : Math.max(0.12, spanAngle * Math.max(0.25, progress));
        if (!full) this.wedge(x, y, R * 0.95, start, start + lead, accent, 0.07 + 0.09 * remaining);
        this.ring(x, y, R * 0.92, start, start + lead, accent, Math.max(4, R * 0.06), 0.8 * fade);
        this.ring(x, y, R * 0.63, start, start + lead, '#fff4d0', 2, 0.48 * fade);
        if (profile.evolved) this.ring(x, y, R * 0.99, -t, -t + Math.PI * 1.5, accent, 2, 0.45 * fade);
        // family-defining radial slash marks inside the arc make W01 read as a lantern sweep, not a circle
        const slashes = full ? 8 : 5;
        for (let i = 0; i < slashes; i += 1) {
          const a = full ? t * 0.2 + (i * Math.PI * 2) / slashes : start + (spanAngle * (i + 0.5)) / slashes;
          this.line(x + Math.cos(a) * R * 0.69, y + Math.sin(a) * R * 0.69, x + Math.cos(a) * R * 0.9, y + Math.sin(a) * R * 0.9, '#ffe6ad', 2, 0.42 * fade);
        }
        const iconAng = full ? t * 0.8 : angle;
        icon(atlas, profile.queryId, x + Math.cos(iconAng) * R * 0.56, y + Math.sin(iconAng) * R * 0.56, iconAng + profile.rotationOffset, 48, 0.95 * fade);
        if (full) icon(atlas, profile.queryId, x - Math.cos(iconAng) * R * 0.56, y - Math.sin(iconAng) * R * 0.56, iconAng + Math.PI + profile.rotationOffset, 48, 0.85 * fade);
        break;
      }
      case 'orbit': {
        const R = radius > 0 ? Math.min(radius, 48) : 24;
        this.ring(x, y, R + 4, t * 1.1, t * 1.1 + Math.PI * 1.4, accent, 2.5, 0.65 * fade);
        this.ring(x, y, R + 7, -t * 0.8, -t * 0.8 + Math.PI * 0.8, '#fff3cf', 1.5, 0.35 * fade);
        const dots = profile.evolved ? 4 : 2;
        for (let i = 0; i < dots; i += 1) {
          const a = t * 1.2 + i * (Math.PI * 2 / dots);
          this.circle(x + Math.cos(a) * (R + 10), y + Math.sin(a) * (R + 10), 2.4, accent, 0.8);
        }
        icon(atlas, profile.queryId, x, y, t * 1.6 + profile.rotationOffset, 48, 0.95 * fade);
        break;
      }
      case 'zone': {
        const R = Math.max(20, radius || 65);
        this.ring(x, y, R * 0.92, t * 0.3, t * 0.3 + Math.PI * 1.7, accent, 3, 0.62 * fade);
        this.ring(x, y, R * 0.6, -t * 0.5, -t * 0.5 + Math.PI * 0.75, '#fff0c8', 2, 0.45 * fade);
        const dots = profile.evolved ? 8 : 4;
        for (let i = 0; i < dots; i += 1) {
          const a = t * 0.3 + i * (Math.PI * 2 / dots);
          this.circle(x + Math.cos(a) * R * 0.8, y + Math.sin(a) * R * 0.8, profile.evolved ? 3 : 2.5, accent, 0.62);
        }
        if (profile.evolved) this.ring(x, y, R * 1.04, -t * 0.2, -t * 0.2 + Math.PI, '#ffe6b0', 1.5, 0.4 * fade);
        icon(atlas, profile.queryId, x, y, t * 0.55, 48, 0.95 * fade);
        break;
      }
      case 'orbit-bomb': {
        const R = Math.max(20, radius || 60);
        this.ring(x, y, R * 0.95, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.04, progress), accent, 4, 0.82 * fade);
        this.ring(x, y, R * 0.76, t * 0.6, t * 0.6 + Math.PI * 1.3, '#ffe3b5', 2, 0.42 * fade);
        const dots = profile.evolved ? 6 : 4;
        for (let i = 0; i < dots; i += 1) {
          const a = t * 0.9 + i * (Math.PI * 2 / dots);
          this.circle(x + Math.cos(a) * (R * 0.95 + 7), y + Math.sin(a) * (R * 0.95 + 7), 2.4, accent, 0.72);
        }
        icon(atlas, profile.queryId, x, y, t * 1.2 + profile.rotationOffset, 48, 0.95 * fade);
        break;
      }
      case 'aura': {
        const R = Math.max(18, radius || 85);
        this.ring(x, y, R, t * 0.35, t * 0.35 + Math.PI * 1.6, accent, 4, 0.58 * fade);
        this.ring(x, y, R * 0.86, -t * 0.55, -t * 0.55 + Math.PI * 1.15, '#fff0c8', 2, 0.36 * fade);
        const ticks = profile.evolved ? 16 : 10;
        for (let i = 0; i < ticks; i += 1) {
          const a = t * 0.15 + i * (Math.PI * 2 / ticks);
          this.line(x + Math.cos(a) * R * 0.97, y + Math.sin(a) * R * 0.97, x + Math.cos(a) * R * 1.04, y + Math.sin(a) * R * 1.04, accent, 2, 0.48);
        }
        for (let i = 0; i < 4; i += 1) {
          const a = t * 0.7 + i * (Math.PI / 2);
          this.line(x, y, x + Math.cos(a) * R * 0.42, y + Math.sin(a) * R * 0.42, accent, 2, 0.34);
        }
        icon(atlas, profile.queryId, x, y, t * 0.55 + profile.rotationOffset, 48, 0.9 * fade);
        break;
      }
      case 'ray': {
        const charging = rawKind === 'ray-charge';
        if (charging) {
          this.ring(sx, sy, 12 + Math.sin(t * 5) * 3, 0, Math.PI * 2, accent, 2.5, 0.82);
          this.ring(sx, sy, 19, t, t + Math.PI * 1.2, '#fff2ce', 2, 0.5);
          if (length > 0) {
            const step = 18, maxTicks = Math.min(40, Math.floor(length / step));
            const shown = Math.max(0, Math.round(maxTicks * progress));
            for (let i = 1; i <= shown; i += 1) {
              const px = sx + cos * step * i, py = sy + sin * step * i;
              this.line(px - sin * 6, py + cos * 6, px + sin * 6, py - cos * 6, accent, 2, 0.45);
            }
          }
        } else {
          if (length > 0) {
            this.line(sx, sy, ex, ey, accent, width * 1.8, 0.26 * fade);
            this.line(sx, sy, ex, ey, '#fff7df', Math.max(1.5, width * 0.45), 0.86 * fade);
            for (let q = 0; q < 3; q += 1) {
              const f = (((t * 0.7 + q / 3) % 1) + 1) % 1;
              this.ring(sx + cos * length * f, sy + sin * length * f, 5 + q * 2, t + q, t + q + Math.PI * 1.2, accent, 1.5, 0.55);
            }
            if (profile.evolved) {
              for (const sgn of [-1, 1]) {
                const a2 = angle + sgn * 0.8;
                this.line(ex, ey, ex + Math.cos(a2) * 64, ey + Math.sin(a2) * 64, accent, 2.5, 0.55);
              }
              this.circle(ex, ey, 5, '#fff6da', 0.8);
            }
          }
        }
        icon(atlas, profile.queryId, sx, sy, angle + profile.rotationOffset, 48, 0.95 * fade);
        break;
      }
      case 'beam': {
        if (length > 0) {
          this.line(sx, sy, ex, ey, accent, width * 1.9, 0.22 * fade);
          this.line(sx, sy, ex, ey, accent, Math.max(2, width * 0.55), 0.86 * fade);
          this.line(sx, sy, ex, ey, '#f8fbff', Math.max(1.5, width * 0.22), 0.9 * fade);
          const f = (((t * 0.8) % 1) + 1) % 1;
          this.circle(sx + cos * length * f, sy + sin * length * f, 5, '#ffffff', 0.8);
          this.ring(sx + cos * length * f, sy + sin * length * f, 9, t, t + Math.PI * 1.4, accent, 2, 0.65);
          this.ring(ex, ey, 8, t, t + Math.PI * 1.2, accent, 2, 0.55);
        }
        icon(atlas, profile.queryId, sx, sy, angle + profile.rotationOffset, 48, 0.95 * fade);
        break;
      }
      case 'turret': {
        const R = profile.evolved ? 32 : 26;
        this.ring(x, y, R, t * 0.3, t * 0.3 + Math.PI * 2, accent, 3, 0.64 * fade);
        this.ring(x, y, R + 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.04, remaining), '#fff2cf', 2, 0.45);
        const offsets = profile.evolved ? [-5, 5] : [0];
        for (const o of offsets) {
          const ox = x - sin * o, oy = y + cos * o;
          this.line(ox + cos * 6, oy + sin * 6, ox + cos * 46, oy + sin * 46, accent, 5, 0.9);
          this.line(ox + cos * 46, oy + sin * 46, ox + cos * 53 - sin * 4, oy + sin * 53 + cos * 4, '#fff3ce', 2, 0.8);
        }
        icon(atlas, profile.queryId, x, y, profile.rotationOffset, 48, 1);
        break;
      }
      case 'bounce-bomb': {
        const R = Math.max(20, radius || 70);
        for (let i = 0; i < 12; i += 1) {
          const a = t * 0.25 + i * (Math.PI / 6);
          this.line(x + Math.cos(a) * R * 0.95, y + Math.sin(a) * R * 0.95, x + Math.cos(a) * R, y + Math.sin(a) * R, accent, 2.5, 0.6);
        }
        this.ring(x, y, R * 0.92, 0, Math.PI * 2, accent, 2, 0.38);
        this.ring(x, y, R * 0.92, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.04, progress), accent, 4, 0.82 * fade);
        this.circle(x, y, R * 0.3 * Math.max(0.15, progress), accent, 0.14);
        this.line(x - 10, y, x + 10, y, accent, 2, 0.7);
        this.line(x, y - 10, x, y + 10, accent, 2, 0.7);
        if (profile.evolved) this.ring(x, y, R * 0.6, t * 0.5, t * 0.5 + Math.PI * 1.5, '#fff2c8', 2, 0.45);
        icon(atlas, profile.queryId, x, y, t * 1.1 + profile.rotationOffset, 48, 0.95 * fade);
        break;
      }
      case 'bomb': {
        const R = Math.max(18, radius || 60);
        if (rawKind === 'fire') {
          this.ring(x, y, R * 0.95, t * 0.4, t * 0.4 + Math.PI * 1.7, accent, 3, 0.56 * fade);
          const flames = profile.evolved ? 12 : 8;
          for (let i = 0; i < flames; i += 1) {
            const a = t * 0.3 + i * (Math.PI * 2 / flames);
            const outer = R * (0.74 + 0.18 * (0.5 + 0.5 * Math.sin(t * 3 + i * 1.7)));
            this.line(x + Math.cos(a) * R * 0.5, y + Math.sin(a) * R * 0.5, x + Math.cos(a) * outer, y + Math.sin(a) * outer, accent, 3, 0.6);
          }
        } else {
          this.ring(x, y, R * 0.95, 0, Math.PI * 2, accent, 2, 0.36);
          this.ring(x, y, R * 0.94, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.04, progress), accent, 4, 0.8 * fade);
        }
        icon(atlas, profile.queryId, x, y, t * 0.8 + profile.rotationOffset, 48, 0.95 * fade);
        break;
      }
      default: break;
    }
  }
}
