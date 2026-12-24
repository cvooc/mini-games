/**
 * Weapon visual recipes (docs/20): pure Canvas2D + atlas-backed sprites. No rules, RNG, platform globals.
 *
 * The profile is selected by the semantic effect kind of a projectile/zone (17 values, shared with the
 * simulation) and the player's owned weapon IDs. Icons are runtime query ids from graphics/<atlas>.json.
 * W09/WE09 fly the real sword icon (or carry it in front of the evolved sword-seal); every weapon family
 * gets its own trail/glyph/zone geometry so the effect reads beyond a recoloured circle.
 */
import type { Ctx2D } from '../contract';
import type { GraphicsSystem } from '../index';
import type { SemanticFxTag } from '../pixelfx/whitelist';
import type { DrawSpriteResult } from '../sprites';

export type WeaponFxKind =
  | 'arc' | 'straight' | 'orbit' | 'boomerang' | 'zone' | 'orbit-bomb' | 'aura' | 'bomb'
  | 'ricochet' | 'burst' | 'fan' | 'ray' | 'bounce-bomb' | 'beam' | 'hook' | 'turret' | 'missile';

export interface WeaponFxProfile {
  readonly id: string;
  readonly kind: WeaponFxKind;
  readonly evolved: boolean;
  readonly queryId: string;
  readonly accent: string;
  readonly hitTag: SemanticFxTag;
  readonly explosionTag: SemanticFxTag;
  /** Integer battlefield multiplier used for the main projectile sprite. */
  readonly projectileScale: number;
  /** Rotation added to the projectile angle so the icon art points along the motion vector. */
  readonly rotationOffset: number;
  /** Optional second sprite that is flown in front of the primary sigil (WE09: sword blade + sword seal). */
  readonly projectileQueryId?: string;
  readonly projectileRotationOffset?: number;
}

export type WeaponFxGraphics = Pick<GraphicsSystem, 'drawQueryId' | 'store'>;

export interface WeaponFxCounters { sprites: number; trails: number; fallbacks: number; zones: number; }
export function createWeaponFxCounters(): WeaponFxCounters { return { sprites: 0, trails: 0, fallbacks: 0, zones: 0 }; }

export interface WeaponFxProjectileLike {
  readonly id?: number | string;
  readonly kind?: string;
  readonly x: number;
  readonly y: number;
  readonly angle?: number;
  readonly radius?: number;
}

export interface WeaponFxZoneLike {
  readonly id?: number | string;
  readonly kind?: string;
  readonly x: number;
  readonly y: number;
  readonly radius?: number;
  readonly angle?: number;
  readonly length?: number;
  readonly width?: number;
  readonly halfAngle?: number;
  readonly fullCircle?: boolean;
  readonly shape?: string;
  readonly age?: number;
  readonly ttl?: number;
  readonly instant?: boolean;
  readonly owner?: string;
}

interface Def {
  readonly id: string; readonly kind: WeaponFxKind; readonly queryId: string; readonly accent: string;
  readonly hitTag: SemanticFxTag; readonly explosionTag: SemanticFxTag;
  readonly projectileScale?: number; readonly rotationOffset?: number;
  readonly projectileQueryId?: string; readonly projectileRotationOffset?: number;
}

const DEFS: readonly Def[] = [
  { id: 'W01', kind: 'arc', queryId: 'weapon_w01_lantern', accent: '#ffb24a', hitTag: 'blunt-hit', explosionTag: 'spirit-flame' },
  { id: 'W02', kind: 'straight', queryId: 'weapon_w02_coin_dart', accent: '#ffd166', hitTag: 'bullet-impact', explosionTag: 'small-explosion' },
  { id: 'W03', kind: 'orbit', queryId: 'weapon_w03_soul_bell', accent: '#ffe08a', hitTag: 'blunt-hit', explosionTag: 'small-explosion' },
  { id: 'W04', kind: 'boomerang', queryId: 'weapon_w04_peach_sword', accent: '#ff9db5', hitTag: 'critical-hit', explosionTag: 'small-explosion', rotationOffset: Math.PI / 2 },
  { id: 'W05', kind: 'zone', queryId: 'weapon_w05_censer', accent: '#ffb347', hitTag: 'spirit-flame', explosionTag: 'flame-pillar' },
  { id: 'W06', kind: 'orbit-bomb', queryId: 'weapon_w06_paper_crane', accent: '#d9e6ff', hitTag: 'blunt-hit', explosionTag: 'small-explosion' },
  { id: 'W07', kind: 'aura', queryId: 'weapon_w07_ink_ward', accent: '#9be7ff', hitTag: 'implosion', explosionTag: 'implosion' },
  { id: 'W08', kind: 'bomb', queryId: 'weapon_w08_firecracker', accent: '#ff6b4a', hitTag: 'blunt-hit', explosionTag: 'flame-pillar' },
  { id: 'W09', kind: 'ricochet', queryId: 'weapon_w09_flying_sword', accent: '#ff5a4a', hitTag: 'ricochet', explosionTag: 'small-explosion', projectileScale: 3, rotationOffset: (3 * Math.PI) / 4 },
  { id: 'W10', kind: 'burst', queryId: 'weapon_w10a_machine_gun', accent: '#ffd166', hitTag: 'bullet-impact', explosionTag: 'small-explosion' },
  { id: 'W11', kind: 'fan', queryId: 'weapon_w11_shotgun', accent: '#ffb347', hitTag: 'bullet-impact', explosionTag: 'small-explosion' },
  { id: 'W12', kind: 'ray', queryId: 'weapon_w12_sniper', accent: '#9fe8ff', hitTag: 'zap-hit', explosionTag: 'plasma-explosion' },
  { id: 'W13', kind: 'bounce-bomb', queryId: 'weapon_w13_cannon', accent: '#ff9457', hitTag: 'blunt-hit', explosionTag: 'small-explosion' },
  { id: 'W14', kind: 'beam', queryId: 'weapon_w14_laser_gun', accent: '#8fe1ff', hitTag: 'zap-hit', explosionTag: 'plasma-explosion' },
  { id: 'W15', kind: 'hook', queryId: 'weapon_w15_hook_spear', accent: '#ffd166', hitTag: 'light-hit', explosionTag: 'small-explosion' },
  { id: 'W16', kind: 'turret', queryId: 'weapon_w16_machine_turret', accent: '#ffc15e', hitTag: 'bullet-impact', explosionTag: 'small-explosion' },
  { id: 'W17', kind: 'missile', queryId: 'weapon_w17_rocket_launcher', accent: '#ff874f', hitTag: 'blunt-hit', explosionTag: 'plasma-explosion' },
  { id: 'WE01', kind: 'arc', queryId: 'weapon_we01_everlantern', accent: '#ffd27a', hitTag: 'ground-slam', explosionTag: 'flame-pillar' },
  { id: 'WE02', kind: 'straight', queryId: 'weapon_we02_thousand_coin_rain', accent: '#ffe066', hitTag: 'critical-hit', explosionTag: 'plasma-explosion' },
  { id: 'WE03', kind: 'orbit', queryId: 'weapon_we03_dustless_bell', accent: '#ffe6a3', hitTag: 'ground-slam', explosionTag: 'implosion' },
  { id: 'WE04', kind: 'boomerang', queryId: 'weapon_we04_night_breaker', accent: '#ffb3c1', hitTag: 'critical-hit', explosionTag: 'plasma-explosion', rotationOffset: Math.PI / 4 },
  { id: 'WE05', kind: 'zone', queryId: 'weapon_we05_ten_mile_incense', accent: '#ffbe5c', hitTag: 'spirit-flame', explosionTag: 'flame-pillar' },
  { id: 'WE06', kind: 'orbit-bomb', queryId: 'weapon_we06_crane_return', accent: '#e3eeff', hitTag: 'ground-slam', explosionTag: 'plasma-explosion' },
  { id: 'WE07', kind: 'aura', queryId: 'weapon_we07_ink_sea', accent: '#7fdcff', hitTag: 'implosion', explosionTag: 'implosion' },
  { id: 'WE08', kind: 'bomb', queryId: 'weapon_we08_thunder_fire', accent: '#ff5b3c', hitTag: 'ground-slam', explosionTag: 'flame-pillar' },
  { id: 'WE09', kind: 'ricochet', queryId: 'weapon_we09_myriad_sword_tenet', accent: '#ff6955', hitTag: 'critical-hit', explosionTag: 'plasma-explosion', projectileScale: 3, rotationOffset: 0, projectileQueryId: 'weapon_w09_flying_sword', projectileRotationOffset: (3 * Math.PI) / 4 },
  { id: 'WE10', kind: 'burst', queryId: 'weapon_we10a_bullet_storm', accent: '#ffe066', hitTag: 'critical-hit', explosionTag: 'small-explosion' },
  { id: 'WE11', kind: 'fan', queryId: 'weapon_we11_storm_shotgun', accent: '#ffd166', hitTag: 'critical-hit', explosionTag: 'small-explosion' },
  { id: 'WE12', kind: 'ray', queryId: 'weapon_we12_star_piercer', accent: '#c8f3ff', hitTag: 'zap-hit', explosionTag: 'plasma-explosion' },
  { id: 'WE13', kind: 'bounce-bomb', queryId: 'weapon_we13_repeating_cannon', accent: '#ff9a5c', hitTag: 'critical-hit', explosionTag: 'plasma-explosion' },
  { id: 'WE14', kind: 'beam', queryId: 'weapon_we14_light_wheel', accent: '#b7f1ff', hitTag: 'zap-hit', explosionTag: 'plasma-explosion' },
  { id: 'WE15', kind: 'hook', queryId: 'weapon_we15_chain_traction', accent: '#ffe066', hitTag: 'critical-hit', explosionTag: 'ground-slam' },
  { id: 'WE16', kind: 'turret', queryId: 'weapon_we16_heavy_turret', accent: '#ffd27a', hitTag: 'critical-hit', explosionTag: 'plasma-explosion' },
  { id: 'WE17', kind: 'missile', queryId: 'weapon_we17_saturation_strike', accent: '#ff8a5c', hitTag: 'ground-slam', explosionTag: 'plasma-explosion' },
];

function makeProfile(d: Def): WeaponFxProfile {
  const p: WeaponFxProfile = {
    id: d.id, kind: d.kind, evolved: d.id.startsWith('WE'), queryId: d.queryId, accent: d.accent,
    hitTag: d.hitTag, explosionTag: d.explosionTag,
    projectileScale: d.projectileScale ?? 2, rotationOffset: d.rotationOffset ?? 0,
    ...(d.projectileQueryId !== undefined ? { projectileQueryId: d.projectileQueryId } : {}),
    ...(d.projectileRotationOffset !== undefined ? { projectileRotationOffset: d.projectileRotationOffset } : {}),
  };
  return Object.freeze(p);
}

const PROFILE_BY_ID: ReadonlyMap<string, WeaponFxProfile> = new Map(DEFS.map((d) => [d.id, makeProfile(d)]));
export const WEAPON_FX_PROFILES: readonly WeaponFxProfile[] = Object.freeze(Array.from(PROFILE_BY_ID.values()));
export const WEAPON_FX_KINDS: readonly WeaponFxKind[] = Object.freeze(['arc', 'straight', 'orbit', 'boomerang', 'zone', 'orbit-bomb', 'aura', 'bomb', 'ricochet', 'burst', 'fan', 'ray', 'bounce-bomb', 'beam', 'hook', 'turret', 'missile']);

const KIND_WEAPONS: Readonly<Record<WeaponFxKind, readonly [string, string]>> = Object.freeze({
  arc: ['W01', 'WE01'], straight: ['W02', 'WE02'], orbit: ['W03', 'WE03'], boomerang: ['W04', 'WE04'],
  zone: ['W05', 'WE05'], 'orbit-bomb': ['W06', 'WE06'], aura: ['W07', 'WE07'], bomb: ['W08', 'WE08'],
  ricochet: ['W09', 'WE09'], burst: ['W10', 'WE10'], fan: ['W11', 'WE11'], ray: ['W12', 'WE12'],
  'bounce-bomb': ['W13', 'WE13'], beam: ['W14', 'WE14'], hook: ['W15', 'WE15'], turret: ['W16', 'WE16'], missile: ['W17', 'WE17'],
});

/** Additional projectile/zone kind aliases emitted by the simulation; they never change rule semantics. */
const KIND_ALIAS: Readonly<Record<string, WeaponFxKind>> = Object.freeze({
  'straight-evo': 'straight', 'ray-charge': 'ray', warning: 'bounce-bomb', fire: 'bomb', 'seeker-orb': 'orbit-bomb',
  'fan-pellet': 'fan', 'fan-child': 'fan', 'burst-bullet': 'burst', 'turret-bullet': 'turret',
});

const VARIANT10_QUERY: Readonly<Record<string, string>> = Object.freeze({
  W10: 'weapon_w10a_machine_gun', W10A: 'weapon_w10a_machine_gun', W10B: 'weapon_w10b_flying_needle',
  WE10: 'weapon_we10a_bullet_storm', WE10A: 'weapon_we10a_bullet_storm', WE10B: 'weapon_we10b_pear_needle_rain',
});

function normalizeLiteral(kind: unknown): string {
  return typeof kind === 'string' ? kind.trim().toLowerCase().replace(/[\s_]+/g, '-') : '';
}

export function canonicalWeaponFxKind(kind: unknown): WeaponFxKind | null {
  const k = normalizeLiteral(kind);
  if (Object.prototype.hasOwnProperty.call(KIND_WEAPONS, k)) return k as WeaponFxKind;
  return Object.prototype.hasOwnProperty.call(KIND_ALIAS, k) ? KIND_ALIAS[k] : null;
}

function variant10(base: 'W10' | 'WE10', suffix: 'A' | 'B'): WeaponFxProfile {
  const p = PROFILE_BY_ID.get(base);
  if (!p) throw new Error('missing weapon fx base profile ' + base);
  const q = VARIANT10_QUERY[base + suffix];
  return q === p.queryId ? p : Object.freeze({ ...p, id: base + suffix, queryId: q });
}

/**
 * Resolve a weapon id + optional W10/WE10 hero skin to its visual profile. Never reads content configs.
 * Skin follows the runtime icon rule: absent -> A, *_B -> B, *_A -> A, unknown non-empty -> null (no guess).
 */
export function weaponFxProfile(weaponId: string, skin?: string | null): WeaponFxProfile | null {
  if (typeof weaponId !== 'string') return null;
  const id = weaponId.trim().toUpperCase();
  if (!id) return null;
  const explicit = /^(W|WE)10([AB])$/.exec(id);
  if (explicit) return variant10(id.startsWith('WE') ? 'WE10' : 'W10', explicit[2] as 'A' | 'B');
  const p = PROFILE_BY_ID.get(id);
  if (!p) return null;
  if (id !== 'W10' && id !== 'WE10') return p;
  if (skin === undefined || skin === null || skin === '') return variant10(id, 'A');
  const s = String(skin).trim().toUpperCase();
  // Mirror graphics/icons.ts skinFamily: bare A/B, or SKIN_* ending in A/B. Never guess other non-empty values.
  if (s === 'A' || s === 'B') return variant10(id, s);
  if (s.startsWith('SKIN_') && s.length > 6) {
    const tail = s.charAt(s.length - 1);
    if (tail === 'A' || tail === 'B') return variant10(id, tail);
  }
  return null;
}

/** Pick the owned weapon that produced a projectile/zone of this semantic kind. No owned match -> null. */
export function weaponFxForKind(
  kind: string | null | undefined,
  ownedIds: readonly string[] | null | undefined,
  skinFor?: (weaponId: string) => string | undefined | null,
): WeaponFxProfile | null {
  const k = canonicalWeaponFxKind(kind);
  if (!k) return null;
  const [base, evolved] = KIND_WEAPONS[k];
  if (ownedIds === null || ownedIds === undefined) return weaponFxProfile(base);
  const owned = new Set(ownedIds.map((v) => String(v).trim().toUpperCase()));
  if (owned.has(evolved)) { const p = weaponFxProfile(evolved, skinFor ? skinFor(evolved) : undefined); if (p) return p; }
  if (owned.has(base)) { const p = weaponFxProfile(base, skinFor ? skinFor(base) : undefined); if (p) return p; }
  for (const raw of owned) {
    if (raw !== base && raw !== evolved) {
      const p = weaponFxProfile(raw, skinFor ? skinFor(raw) : undefined);
      if (p && p.kind === k) return p;
    }
  }
  return null;
}

export function weaponFeedbackTag(weaponId: string, skin?: string | null): SemanticFxTag | null { return weaponFxProfile(weaponId, skin)?.hitTag ?? null; }
export function weaponExplosionTag(weaponId: string, skin?: string | null): SemanticFxTag | null { return weaponFxProfile(weaponId, skin)?.explosionTag ?? null; }

function clampAlpha(a: number): number { return Number.isFinite(a) ? Math.max(0, Math.min(1, a)) : 1; }

function line(ctx: Ctx2D, x1: number, y1: number, x2: number, y2: number, color: string, width: number, alpha: number, c?: WeaponFxCounters): void {
  ctx.save(); ctx.globalAlpha = clampAlpha(alpha); ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, width); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.restore(); if (c) c.trails += 1;
}

function circle(ctx: Ctx2D, x: number, y: number, radius: number, color: string, alpha: number, c?: WeaponFxCounters): void {
  if (!(radius > 0)) return;
  ctx.save(); ctx.globalAlpha = clampAlpha(alpha); ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fill(); ctx.restore(); if (c) c.trails += 1;
}

function ring(ctx: Ctx2D, x: number, y: number, radius: number, start: number, end: number, color: string, width: number, alpha: number, c?: WeaponFxCounters): void {
  if (!(radius > 0) || !Number.isFinite(start) || !Number.isFinite(end)) return;
  ctx.save(); ctx.globalAlpha = clampAlpha(alpha); ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, width); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(x, y, radius, start, end); ctx.stroke(); ctx.restore(); if (c) c.trails += 1;
}

function drawSpriteAt(
  ctx: Ctx2D, gfx: WeaponFxGraphics, queryId: string, x: number, y: number, rotation: number,
  scale: number, alpha: number, counters: WeaponFxCounters,
): DrawSpriteResult | null {
  try {
    const ref = gfx.store.resolve(queryId);
    if (!ref) { gfx.drawQueryId(ctx, queryId, x, y, { scale, alpha }); counters.fallbacks += 1; return null; }
    const result = gfx.drawQueryId(ctx, queryId, x, y, {
      scale, alpha, anchor: 'center', ...(rotation ? { deformation: { rotationRad: rotation } } : {}),
    });
    if (result.fallback) counters.fallbacks += 1; else counters.sprites += 1;
    return result;
  } catch { counters.fallbacks += 1; return null; }
}

/**
 * Draw one player projectile's weapon layer. Call after the base warning/body and before damage numbers.
 * Returns false (without drawing) for non-matching/unknown kinds or invalid coordinates.
 */
export function drawWeaponProjectileFx(
  ctx: Ctx2D, gfx: WeaponFxGraphics, projectile: WeaponFxProjectileLike, profile: WeaponFxProfile,
  tick: number, counters: WeaponFxCounters = createWeaponFxCounters(),
): boolean {
  const x = Number(projectile?.x), y = Number(projectile?.y);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !profile) return false;
  const kind = canonicalWeaponFxKind(projectile.kind);
  if (kind !== profile.kind) return false;
  const angle = Number.isFinite(projectile.angle) ? Number(projectile.angle) : 0;
  const radius = Math.max(3, Math.min(40, Number.isFinite(projectile.radius) ? Number(projectile.radius) : 6));
  const phase = Math.abs(Number(projectile.id) || 0) * 0.371;
  const t = (Number.isFinite(tick) ? tick : 0) * 0.016 + phase;
  const cos = Math.cos(angle), sin = Math.sin(angle), accent = profile.accent;
  const mainQ = profile.projectileQueryId ?? profile.queryId;
  const rotOff = profile.projectileQueryId ? (profile.projectileRotationOffset ?? profile.rotationOffset) : profile.rotationOffset;
  ctx.save();
  try {
    switch (profile.kind) {
      case 'ricochet': {
        const ghostQ = mainQ;
        const spacing = Math.max(13, radius * 2.3);
        for (let i = 2; i >= 1; i--) {
          drawSpriteAt(ctx, gfx, ghostQ, x - cos * spacing * i, y - sin * spacing * i, angle + rotOff, profile.projectileScale, i === 1 ? 0.34 : 0.15, counters);
        }
        line(ctx, x - cos * spacing * 3.1, y - sin * spacing * 3.1, x - cos * spacing * 0.6, y - sin * spacing * 0.6, accent, 2, 0.55, counters);
        line(ctx, x - cos * 12 - sin * 8, y - sin * 12 + cos * 8, x + sin * 6, y - cos * 6, '#ffe2c0', 1.5, 0.6, counters);
        break;
      }
      case 'boomerang': {
        ring(ctx, x - cos * (radius + 6), y - sin * (radius + 6), radius * 1.5, angle + 0.2, angle + 1.7, accent, 2, 0.45, counters);
        ring(ctx, x - cos * (radius + 12), y - sin * (radius + 12), radius * 2.1, angle + 0.7, angle + 2.2, '#ffe2ea', 1.5, 0.28, counters);
        line(ctx, x - cos * (radius + 18), y - sin * (radius + 18), x, y, accent, 2, 0.4, counters);
        break;
      }
      case 'straight': {
        const tail = Math.max(18, radius * 3.2);
        line(ctx, x - cos * tail, y - sin * tail, x - cos * 3, y - sin * 3, accent, 4, 0.55, counters);
        line(ctx, x - cos * (tail + 8), y - sin * (tail + 8), x - cos * (tail * 0.5), y - sin * (tail * 0.5), '#fff3cf', 1.5, 0.5, counters);
        if (profile.evolved) {
          const ox = -sin * 6, oy = cos * 6;
          line(ctx, x - cos * 18 + ox, y - sin * 18 + oy, x - cos * 5 + ox, y - sin * 5 + oy, accent, 2, 0.35, counters);
          line(ctx, x - cos * 18 - ox, y - sin * 18 - oy, x - cos * 5 - ox, y - sin * 5 - oy, accent, 2, 0.35, counters);
        }
        break;
      }
      case 'burst': {
        const ox = -sin * 4, oy = cos * 4;
        line(ctx, x - cos * 14 + ox, y - sin * 14 + oy, x - cos * 2 + ox, y - sin * 2 + oy, accent, 2.5, 0.55, counters);
        line(ctx, x - cos * 18 - ox, y - sin * 18 - oy, x - cos * 4 - ox, y - sin * 4 - oy, '#fff2cc', 1.5, 0.4, counters);
        if (profile.evolved) line(ctx, x - cos * 22, y - sin * 22, x - cos * 6, y - sin * 6, accent, 3, 0.32, counters);
        break;
      }
      case 'fan': {
        for (const d of [-0.24, 0, 0.24]) {
          const a = angle + d;
          line(ctx, x - Math.cos(a) * 15, y - Math.sin(a) * 15, x - Math.cos(a) * 2, y - Math.sin(a) * 2, accent, 2, 0.5, counters);
        }
        if (profile.evolved) ring(ctx, x, y, radius + 7, angle + 0.8, angle + 2.4, '#fff1c8', 1.5, 0.32, counters);
        break;
      }
      case 'hook': {
        const chainColor = accent;
        for (let i = 1; i <= 3; i++) {
          const d = 8 + i * 8;
          circle(ctx, x - cos * d, y - sin * d, 2.2, chainColor, 0.55 - i * 0.12, counters);
        }
        line(ctx, x - cos * 34, y - sin * 34, x - cos * 4, y - sin * 4, chainColor, 2, 0.4, counters);
        line(ctx, x + cos * (radius + 3), y + sin * (radius + 3), x + cos * (radius + 10) - sin * 6, y + sin * (radius + 10) + cos * 6, '#fff5d8', 2, 0.6, counters);
        break;
      }
      case 'missile': {
        for (let i = 1; i <= 3; i++) {
          const d = i * (radius * 0.75 + 6);
          circle(ctx, x - cos * d, y - sin * d, Math.max(1.5, radius * 0.62 - i * 1.6), i === 1 ? '#fff0b0' : accent, 0.42 - i * 0.1, counters);
        }
        line(ctx, x - cos * (radius + 22), y - sin * (radius + 22), x - cos * 4, y - sin * 4, accent, 2.5, 0.5, counters);
        if (profile.evolved) line(ctx, x - cos * 26 - sin * 10, y - sin * 26 + cos * 10, x - cos * 8 - sin * 4, y - sin * 8 + cos * 4, '#ffe6a6', 1.5, 0.35, counters);
        break;
      }
      case 'bomb': case 'bounce-bomb': {
        for (let i = 1; i <= 3; i++) {
          const d = radius + i * 8;
          circle(ctx, x - cos * d + sin * (i % 2 ? 4 : -3), y - sin * d - cos * (i % 2 ? 4 : -3), 2.4, i === 1 ? '#ffe6ad' : accent, 0.48 - i * 0.11, counters);
        }
        break;
      }
      case 'turret': {
        line(ctx, x - cos * 3 - sin * 3, y - sin * 3 + cos * 3, x - cos * 15 - sin * 3, y - sin * 15 + cos * 3, '#fff1c4', 2, 0.55, counters);
        line(ctx, x - cos * 3 + sin * 3, y - sin * 3 - cos * 3, x - cos * 15 + sin * 3, y - sin * 15 - cos * 3, accent, 2, 0.5, counters);
        break;
      }
      case 'orbit-bomb': {
        ring(ctx, x, y, radius + 7, t * 0.6, t * 0.6 + Math.PI * 1.5, accent, 2, 0.65, counters);
        circle(ctx, x + Math.cos(t * 0.6) * (radius + 7), y + Math.sin(t * 0.6) * (radius + 7), 2.4, '#fff0cf', 0.8, counters);
        break;
      }
      default: {
        line(ctx, x - cos * (radius + 12), y - sin * (radius + 12), x - cos * 3, y - sin * 3, accent, 2.5, 0.5, counters);
      }
    }
    if (profile.projectileQueryId && profile.projectileQueryId !== profile.queryId) {
      drawSpriteAt(ctx, gfx, profile.queryId, x, y, t * 0.7, 2, 0.82, counters);
    }
    const spin = profile.kind === 'boomerang' ? Math.sin(t * 2.4) * 0.9 : 0;
    drawSpriteAt(ctx, gfx, mainQ, x, y, angle + rotOff + spin, profile.projectileScale, 1, counters);
    return true;
  } finally { ctx.restore(); }
}

/**
 * Draw one player attack zone's weapon layer on top of its warning/telegraph shape.
 * Only zone-bearing families draw here; unknown kinds or invalid coordinates return false.
 */
export function drawWeaponZoneFx(
  ctx: Ctx2D, gfx: WeaponFxGraphics, zone: WeaponFxZoneLike, profile: WeaponFxProfile,
  tick: number, counters: WeaponFxCounters = createWeaponFxCounters(),
): boolean {
  const x = Number(zone?.x), y = Number(zone?.y);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !profile) return false;
  const canonical = canonicalWeaponFxKind(zone.kind);
  if (canonical !== profile.kind) return false;
  const rawKind = normalizeLiteral(zone.kind);
  const accent = profile.accent;
  const tk = Number.isFinite(tick) ? tick : 0;
  const phase = Math.abs(Number(zone.id) || 0) * 0.618;
  const t = tk * 0.016 + phase;
  const radius = Math.max(0, Number.isFinite(zone.radius) ? Number(zone.radius) : 0);
  const angle = Number.isFinite(zone.angle) ? Number(zone.angle) : 0;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const length = Math.max(0, Number.isFinite(zone.length) ? Number(zone.length) : 0);
  const width = Math.max(1, Number.isFinite(zone.width) ? Number(zone.width) : 4);
  const half = Number.isFinite(zone.halfAngle) ? Math.max(0, Math.min(Math.PI, Number(zone.halfAngle))) : 0;
  const age = Math.max(0, Number.isFinite(zone.age) ? Number(zone.age) : 0);
  const ttl = Math.max(0, Number.isFinite(zone.ttl) ? Number(zone.ttl) : 0);
  const span = Math.max(0.001, age + ttl);
  const progress = Math.max(0, Math.min(1, age / span));
  const remaining = ttl > 0 ? Math.max(0, Math.min(1, ttl / span)) : 1;
  const fade = 0.6 + 0.4 * remaining;
  const shape = typeof zone.shape === 'string' ? zone.shape.toLowerCase() : '';
  const full = zone.fullCircle === true || shape === 'circle';
  const r0 = Math.max(0, Number.isFinite(zone.radius) ? Number(zone.radius) : 0);
  const sx = x - r0 * cos, sy = y - r0 * sin;
  const ex = sx + length * cos, ey = sy + length * sin;
  counters.zones += 1;
  ctx.save();
  try {
    switch (profile.kind) {
      case 'arc': {
        const R = Math.max(14, radius || 95);
        const spanAngle = full ? Math.PI * 2 : Math.max(0.05, half * 2);
        const start = full ? 0 : angle - half;
        const lead = full ? Math.PI * 2 : Math.max(0.12, spanAngle * Math.max(0.25, progress));
        ring(ctx, x, y, R * 0.92, start, start + lead, accent, Math.max(4, R * 0.06), 0.8 * fade, counters);
        ring(ctx, x, y, R * 0.63, start, start + lead, '#fff4d0', 2, 0.48 * fade, counters);
        if (profile.evolved) ring(ctx, x, y, R * 0.99, -t, -t + Math.PI * 1.5, accent, 2, 0.45 * fade, counters);
        const iconAng = full ? t * 0.8 : angle;
        drawSpriteAt(ctx, gfx, profile.queryId, x + Math.cos(iconAng) * R * 0.56, y + Math.sin(iconAng) * R * 0.56, iconAng + profile.rotationOffset, 3, 0.95 * fade, counters);
        if (full) drawSpriteAt(ctx, gfx, profile.queryId, x - Math.cos(iconAng) * R * 0.56, y - Math.sin(iconAng) * R * 0.56, iconAng + Math.PI + profile.rotationOffset, 3, 0.85 * fade, counters);
        break;
      }
      case 'orbit': {
        const R = radius > 0 ? Math.min(radius, 48) : 24;
        ring(ctx, x, y, R + 4, t * 1.1, t * 1.1 + Math.PI * 1.4, accent, 2.5, 0.65 * fade, counters);
        ring(ctx, x, y, R + 7, -t * 0.8, -t * 0.8 + Math.PI * 0.8, '#fff3cf', 1.5, 0.35 * fade, counters);
        const dots = profile.evolved ? 4 : 2;
        for (let i = 0; i < dots; i++) {
          const a = t * 1.2 + i * (Math.PI * 2 / dots);
          circle(ctx, x + Math.cos(a) * (R + 10), y + Math.sin(a) * (R + 10), 2.4, accent, 0.8, counters);
        }
        drawSpriteAt(ctx, gfx, profile.queryId, x, y, t * 1.6 + profile.rotationOffset, 3, 0.95 * fade, counters);
        break;
      }
      case 'zone': {
        const R = Math.max(20, radius || 65);
        ring(ctx, x, y, R * 0.92, t * 0.3, t * 0.3 + Math.PI * 1.7, accent, 3, 0.62 * fade, counters);
        ring(ctx, x, y, R * 0.6, -t * 0.5, -t * 0.5 + Math.PI * 0.75, '#fff0c8', 2, 0.45 * fade, counters);
        const dots = profile.evolved ? 8 : 4;
        for (let i = 0; i < dots; i++) {
          const a = t * 0.3 + i * (Math.PI * 2 / dots);
          circle(ctx, x + Math.cos(a) * R * 0.8, y + Math.sin(a) * R * 0.8, profile.evolved ? 3 : 2.5, accent, 0.62, counters);
        }
        if (profile.evolved) ring(ctx, x, y, R * 1.04, -t * 0.2, -t * 0.2 + Math.PI, '#ffe6b0', 1.5, 0.4 * fade, counters);
        drawSpriteAt(ctx, gfx, profile.queryId, x, y, t * 0.55, 3, 0.95 * fade, counters);
        break;
      }
      case 'orbit-bomb': {
        const R = Math.max(20, radius || 60);
        ring(ctx, x, y, R * 0.95, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.04, progress), accent, 4, 0.82 * fade, counters);
        ring(ctx, x, y, R * 0.76, t * 0.6, t * 0.6 + Math.PI * 1.3, '#ffe3b5', 2, 0.42 * fade, counters);
        const dots = profile.evolved ? 6 : 4;
        for (let i = 0; i < dots; i++) {
          const a = t * 0.9 + i * (Math.PI * 2 / dots);
          circle(ctx, x + Math.cos(a) * (R * 0.95 + 7), y + Math.sin(a) * (R * 0.95 + 7), 2.4, accent, 0.72, counters);
        }
        drawSpriteAt(ctx, gfx, profile.queryId, x, y, t * 1.2 + profile.rotationOffset, 3, 0.95 * fade, counters);
        break;
      }
      case 'aura': {
        const R = Math.max(18, radius || 85);
        ring(ctx, x, y, R, t * 0.35, t * 0.35 + Math.PI * 1.6, accent, 4, 0.58 * fade, counters);
        ring(ctx, x, y, R * 0.86, -t * 0.55, -t * 0.55 + Math.PI * 1.15, '#fff0c8', 2, 0.36 * fade, counters);
        const ticks = profile.evolved ? 16 : 10;
        for (let i = 0; i < ticks; i++) {
          const a = t * 0.15 + i * (Math.PI * 2 / ticks);
          line(ctx, x + Math.cos(a) * R * 0.97, y + Math.sin(a) * R * 0.97, x + Math.cos(a) * R * 1.04, y + Math.sin(a) * R * 1.04, accent, 2, 0.48, counters);
        }
        for (let i = 0; i < 4; i++) {
          const a = t * 0.7 + i * (Math.PI / 2);
          line(ctx, x, y, x + Math.cos(a) * R * 0.42, y + Math.sin(a) * R * 0.42, accent, 2, 0.34, counters);
        }
        drawSpriteAt(ctx, gfx, profile.queryId, x, y, t * 0.55 + profile.rotationOffset, 3, 0.9 * fade, counters);
        break;
      }
      case 'ray': {
        const charging = rawKind === 'ray-charge';
        if (charging) {
          ring(ctx, sx, sy, 12 + Math.sin(t * 5) * 3, 0, Math.PI * 2, accent, 2.5, 0.82, counters);
          ring(ctx, sx, sy, 19, t, t + Math.PI * 1.2, '#fff2ce', 2, 0.5, counters);
          if (length > 0) {
            const step = 18, maxTicks = Math.min(40, Math.floor(length / step));
            const shown = Math.max(0, Math.round(maxTicks * progress));
            for (let i = 1; i <= shown; i++) {
              const px = sx + cos * step * i, py = sy + sin * step * i;
              line(ctx, px - sin * 6, py + cos * 6, px + sin * 6, py - cos * 6, accent, 2, 0.45, counters);
            }
          }
        } else {
          if (length > 0) {
            line(ctx, sx, sy, ex, ey, accent, width * 1.8, 0.26 * fade, counters);
            line(ctx, sx, sy, ex, ey, '#fff7df', Math.max(1.5, width * 0.45), 0.86 * fade, counters);
            for (let q = 0; q < 3; q++) {
              const f = ((t * 0.7 + q / 3) % 1 + 1) % 1;
              ring(ctx, sx + cos * length * f, sy + sin * length * f, 5 + q * 2, t + q, t + q + Math.PI * 1.2, accent, 1.5, 0.55, counters);
            }
            if (profile.evolved) {
              for (const sgn of [-1, 1]) {
                const a2 = angle + sgn * 0.8;
                line(ctx, ex, ey, ex + Math.cos(a2) * 64, ey + Math.sin(a2) * 64, accent, 2.5, 0.55, counters);
              }
              circle(ctx, ex, ey, 5, '#fff6da', 0.8, counters);
            }
          }
        }
        drawSpriteAt(ctx, gfx, profile.queryId, sx, sy, angle + profile.rotationOffset, 3, 0.95 * fade, counters);
        break;
      }
      case 'beam': {
        if (length > 0) {
          line(ctx, sx, sy, ex, ey, accent, width * 1.9, 0.22 * fade, counters);
          line(ctx, sx, sy, ex, ey, accent, Math.max(2, width * 0.55), 0.86 * fade, counters);
          line(ctx, sx, sy, ex, ey, '#f8fbff', Math.max(1.5, width * 0.22), 0.9 * fade, counters);
          const f = ((t * 0.8) % 1 + 1) % 1;
          circle(ctx, sx + cos * length * f, sy + sin * length * f, 5, '#ffffff', 0.8, counters);
          ring(ctx, sx + cos * length * f, sy + sin * length * f, 9, t, t + Math.PI * 1.4, accent, 2, 0.65, counters);
          ring(ctx, ex, ey, 8, t, t + Math.PI * 1.2, accent, 2, 0.55, counters);
        }
        drawSpriteAt(ctx, gfx, profile.queryId, sx, sy, angle + profile.rotationOffset, 3, 0.95 * fade, counters);
        break;
      }
      case 'turret': {
        const R = profile.evolved ? 32 : 26;
        ring(ctx, x, y, R, t * 0.3, t * 0.3 + Math.PI * 2, accent, 3, 0.64 * fade, counters);
        ring(ctx, x, y, R + 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.04, remaining), '#fff2cf', 2, 0.45, counters);
        const offsets = profile.evolved ? [-5, 5] : [0];
        for (const o of offsets) {
          const ox = x - sin * o, oy = y + cos * o;
          line(ctx, ox + cos * 6, oy + sin * 6, ox + cos * 46, oy + sin * 46, accent, 5, 0.9, counters);
          line(ctx, ox + cos * 46, oy + sin * 46, ox + cos * 53 - sin * 4, oy + sin * 53 + cos * 4, '#fff3ce', 2, 0.8, counters);
        }
        drawSpriteAt(ctx, gfx, profile.queryId, x, y, profile.rotationOffset, 3, 1, counters);
        break;
      }
      case 'bounce-bomb': {
        const R = Math.max(20, radius || 70);
        for (let i = 0; i < 12; i++) {
          const a = t * 0.25 + i * (Math.PI / 6);
          line(ctx, x + Math.cos(a) * R * 0.95, y + Math.sin(a) * R * 0.95, x + Math.cos(a) * R, y + Math.sin(a) * R, accent, 2.5, 0.6, counters);
        }
        ring(ctx, x, y, R * 0.92, 0, Math.PI * 2, accent, 2, 0.38, counters);
        ring(ctx, x, y, R * 0.92, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.04, progress), accent, 4, 0.82 * fade, counters);
        circle(ctx, x, y, R * 0.3 * Math.max(0.15, progress), accent, 0.14, counters);
        line(ctx, x - 10, y, x + 10, y, accent, 2, 0.7, counters);
        line(ctx, x, y - 10, x, y + 10, accent, 2, 0.7, counters);
        if (profile.evolved) ring(ctx, x, y, R * 0.6, t * 0.5, t * 0.5 + Math.PI * 1.5, '#fff2c8', 2, 0.45, counters);
        drawSpriteAt(ctx, gfx, profile.queryId, x, y, t * 1.1 + profile.rotationOffset, 3, 0.95 * fade, counters);
        break;
      }
      case 'bomb': {
        const R = Math.max(18, radius || 60);
        if (rawKind === 'fire') {
          ring(ctx, x, y, R * 0.95, t * 0.4, t * 0.4 + Math.PI * 1.7, accent, 3, 0.56 * fade, counters);
          const flames = profile.evolved ? 12 : 8;
          for (let i = 0; i < flames; i++) {
            const a = t * 0.3 + i * (Math.PI * 2 / flames);
            const outer = R * (0.74 + 0.18 * (0.5 + 0.5 * Math.sin(t * 3 + i * 1.7)));
            line(ctx, x + Math.cos(a) * R * 0.5, y + Math.sin(a) * R * 0.5, x + Math.cos(a) * outer, y + Math.sin(a) * outer, accent, 3, 0.6, counters);
          }
        } else {
          ring(ctx, x, y, R * 0.95, 0, Math.PI * 2, accent, 2, 0.36, counters);
          ring(ctx, x, y, R * 0.94, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.04, progress), accent, 4, 0.8 * fade, counters);
        }
        drawSpriteAt(ctx, gfx, profile.queryId, x, y, t * 0.8 + profile.rotationOffset, 3, 0.95 * fade, counters);
        break;
      }
      default:
        return false;
    }
    return true;
  } finally { ctx.restore(); }
}
