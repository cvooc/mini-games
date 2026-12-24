/**
 * Shared plain-data contracts for the pure meta layer (upgrades, achievements,
 * run settlement, ad entitlements). No platform, DOM, Cocos or RNG dependencies.
 */

export const ATTR_KEYS = [
  'ATTR_MAX_HP',
  'ATTR_RECOVERY',
  'ATTR_ARMOR',
  'ATTR_MOVE_SPEED',
  'ATTR_MIGHT',
  'ATTR_AREA',
  'ATTR_PROJECTILE_SPEED',
  'ATTR_DURATION',
  'ATTR_AMOUNT',
  'ATTR_COOLDOWN',
  'ATTR_LUCK',
  'ATTR_XP_GAIN',
  'ATTR_GREED',
  'ATTR_CURSE',
  'ATTR_PICKUP_RADIUS',
  'ATTR_REVIVAL',
] as const;

export type AttrKey = (typeof ATTR_KEYS)[number];
export type AttrMap = Record<AttrKey, number>;

/** docs/02 §1.2 base attribute table (percent attributes use 100 = 100%). */
export const BASE_PLAYER_ATTRS: Readonly<AttrMap> = Object.freeze({
  ATTR_MAX_HP: 100,
  ATTR_RECOVERY: 0,
  ATTR_ARMOR: 0,
  ATTR_MOVE_SPEED: 100,
  ATTR_MIGHT: 100,
  ATTR_AREA: 100,
  ATTR_PROJECTILE_SPEED: 100,
  ATTR_DURATION: 100,
  ATTR_AMOUNT: 0,
  ATTR_COOLDOWN: 100,
  ATTR_LUCK: 100,
  ATTR_XP_GAIN: 100,
  ATTR_GREED: 100,
  ATTR_CURSE: 100,
  ATTR_PICKUP_RADIUS: 160,
  ATTR_REVIVAL: 0,
});

/** Hard caps from docs/02 §1.2. COOLDOWN has a lower bound instead of an upper cap. */
export const ATTR_MAX_CAPS: Readonly<Partial<Record<AttrKey, number>>> = Object.freeze({
  ATTR_ARMOR: 20,
  ATTR_MOVE_SPEED: 160,
  ATTR_MIGHT: 300,
  ATTR_AREA: 250,
  ATTR_PROJECTILE_SPEED: 220,
  ATTR_DURATION: 250,
  ATTR_AMOUNT: 4,
  ATTR_LUCK: 200,
  ATTR_CURSE: 150,
  ATTR_PICKUP_RADIUS: 240,
  ATTR_REVIVAL: 1,
});

export const ATTR_MIN_VALUES: Readonly<Partial<Record<AttrKey, number>>> = Object.freeze({
  ATTR_MOVE_SPEED: 60,
  ATTR_COOLDOWN: 40,
});

export const RESOURCE_KEYS = ['RES_REROLL', 'RES_SKIP', 'RES_BANISH'] as const;
export type ResourceKey = (typeof RESOURCE_KEYS)[number];
export type ResourceCaps = Record<ResourceKey, number>;

export const RESOURCE_BASE_CAP = 0;
export const RESOURCE_MAX_CAP = 2;

export function createBaseAttributes(): AttrMap {
  return { ...BASE_PLAYER_ATTRS };
}

/** Clamp one attribute to its docs/02 §1.2 hard limits. */
export function clampAttribute(key: AttrKey, value: number): number {
  let next = value;
  const max = ATTR_MAX_CAPS[key];
  if (max !== undefined && next > max) next = max;
  const min = ATTR_MIN_VALUES[key];
  if (min !== undefined && next < min) next = min;
  return next;
}

export function clampAttributes(values: AttrMap): AttrMap {
  const out = { ...values };
  for (const key of ATTR_KEYS) out[key] = clampAttribute(key, out[key]);
  return out;
}

export type MetaErrorCode =
  | 'INVALID_ID'
  | 'INVALID_LEVEL'
  | 'ALREADY_MAX_LEVEL'
  | 'INSUFFICIENT_GOLD'
  | 'ALREADY_ENABLED'
  | 'ALREADY_DISABLED'
  | 'TIER_NOT_PURCHASED'
  | 'NOT_ELIGIBLE'
  | 'DAILY_LIMIT_REACHED'
  | 'ALREADY_OWNED'
  | 'ALREADY_QUALIFIED'
  | 'NOT_QUALIFIED'
  | 'NOT_OWNED'
  | 'UNKNOWN_ACHIEVEMENT'
  | 'INVALID_REQUEST'
  | 'AD_ALREADY_REDEEMED'
  | 'AD_NOT_COMPLETED'
  | 'ATTEMPT_MISMATCH';

export type MetaResult<T> = ({ ok: true } & T) | { ok: false; error: MetaErrorCode; message: string };

export function fail<T = never>(error: MetaErrorCode, message: string): MetaResult<T> {
  return { ok: false, error, message };
}

/** Throws on malformed configuration; used by loaders and tests. */
export function assertConfig(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error('meta config error: ' + message);
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
