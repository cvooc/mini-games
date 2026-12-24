/** Pure icon-id resolvers over the single visual registry. No row_id, no hero-ID branches. */
import {
  DEFAULT_VISUAL_REGISTRY,
  UI_ICON_IDS,
  TERRAIN_ICON_IDS,
  STRUCTURE_ICON_IDS,
  TRACE_ICON_IDS,
  WORLD_OBJECT_ICON_IDS,
  WEAPON_ICON_IDS,
  PASSIVE_ICON_IDS,
  UPGRADE_ICON_IDS,
  ACHIEVEMENT_ICON_IDS,
} from './registry';

export {
  UI_ICON_IDS,
  TERRAIN_ICON_IDS,
  STRUCTURE_ICON_IDS,
  TRACE_ICON_IDS,
  WORLD_OBJECT_ICON_IDS,
  WEAPON_ICON_IDS,
  PASSIVE_ICON_IDS,
  UPGRADE_ICON_IDS,
  ACHIEVEMENT_ICON_IDS,
};

function resolveKey(id: string): string | null {
  if (typeof id !== 'string') return null;
  const raw = id.trim();
  if (raw.length === 0) return null;
  return DEFAULT_VISUAL_REGISTRY.resolve(raw)?.queryId ?? null;
}

function skinFamily(skin: string): 'A' | 'B' | null {
  const raw = skin.trim().toUpperCase();
  if (raw === 'A' || raw === 'B') return raw;
  if (raw.startsWith('SKIN_') && raw.length > 6) {
    const tail = raw.charAt(raw.length - 1);
    if (tail === 'A' || tail === 'B') return tail;
  }
  return null;
}

/** Generic resolver: configuration ID, binding key, alias or query_id. */
export function iconQueryIdFor(id: string): string | null {
  const resolved = resolveKey(id);
  if (resolved) return resolved;
  if (typeof id !== 'string') return null;
  const raw = id.trim().toUpperCase();
  if (raw.length === 0) return null;
  // A chest family ID defaults to its closed form unless a helper supplies the state.
  if (/^CHEST\d+$/.test(raw)) return iconQueryIdForChest(raw, false);
  // The two skin families have explicit A/B bindings; no skin defaults to A.
  if (/^(?:W|WE)10[A-Z]?$/.test(raw)) return iconQueryIdForWeapon(raw);
  return null;
}

/**
 * Resolve a weapon icon. W10 and WE10 are the only families with two visual skins;
 * their skin comes from config/heroes.json skins (accepted as SKIN_W10_A/B or A/B).
 * Omit skin for unsuffixed IDs and A is used. An unrecognised skin is never guessed.
 */
export function iconQueryIdForWeapon(weaponId: string, skin?: string | null): string | null {
  if (typeof weaponId !== 'string') return null;
  const id = weaponId.trim().toUpperCase();
  if (id.length === 0) return null;
  if (id === 'W10' || id === 'WE10') {
    const family = skin === undefined || skin === null || skin.trim() === '' ? 'A' : skinFamily(skin);
    if (!family) return null;
    return DEFAULT_VISUAL_REGISTRY.resolve(id + family)?.queryId ?? null;
  }
  return DEFAULT_VISUAL_REGISTRY.resolve(id)?.queryId ?? null;
}

export function iconQueryIdForHero(heroId: string): string | null { return resolveKey(heroId); }
export function iconQueryIdForEnemy(enemyId: string): string | null { return resolveKey(enemyId); }
export function iconQueryIdForPassive(passiveId: string): string | null { return resolveKey(passiveId); }
export function iconQueryIdForUpgrade(upgradeId: string): string | null { return resolveKey(upgradeId); }
export function iconQueryIdForAchievement(achievementId: string): string | null { return resolveKey(achievementId); }
export function iconQueryIdForItem(itemId: string): string | null { return resolveKey(itemId); }

export function iconQueryIdForChest(kind: string, opened = false): string | null {
  if (typeof kind !== 'string' || kind.trim().length === 0) return null;
  return DEFAULT_VISUAL_REGISTRY.resolveChest(kind.trim(), opened)?.queryId ?? null;
}

export function iconQueryIdForUi(uiId: string): string | null {
  if (typeof uiId !== 'string') return null;
  const raw = uiId.trim().toLowerCase();
  if (raw.length === 0) return null;
  const candidates = raw.startsWith('ui_') ? [raw] : [raw, 'ui_' + raw];
  for (const candidate of candidates) {
    const binding = DEFAULT_VISUAL_REGISTRY.resolve(candidate);
    if (binding && binding.queryId.startsWith('ui_')) return binding.queryId;
  }
  return null;
}

/** World objects (MO01-MO04 icon aliases, scene props, clouds/glow) and map landmarks. */
export function iconQueryIdForLandmark(landmarkId: string): string | null {
  const resolved = resolveKey(landmarkId);
  if (resolved) return resolved;
  return null;
}
