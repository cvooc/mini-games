/**
 * Config-driven progression helpers: starter account defaults, hero starting
 * attributes (meta unit convention: percent attributes are points, 100 = 100%),
 * run resource charges/caps and the data-driven account policy hooks.
 * Pure TypeScript; no platform, DOM, RNG or storage dependencies.
 */
import {
  ATTR_KEYS, BASE_PLAYER_ATTRS, RESOURCE_KEYS, RESOURCE_MAX_CAP,
  assertConfig, clampAttribute, isPlainObject,
  type AttrKey, type AttrMap, type ResourceCaps, type ResourceKey,
} from './types';
import type { AccountDefaults, AccountSnapshot } from '../account/types';
import type { AccountPolicyInput } from '../account/policy';
import type { AchievementDef, AchievementsConfig } from './achievements';
import { getUpgradeDef, type UpgradesConfig } from './upgrades';

/** Multiplier attributes are authored as fractions in progression.json; meta uses points. */
export const PROGRESSION_FRACTION_ATTRS: readonly AttrKey[] = [
  'ATTR_MOVE_SPEED', 'ATTR_MIGHT', 'ATTR_AREA', 'ATTR_PROJECTILE_SPEED',
  'ATTR_DURATION', 'ATTR_COOLDOWN', 'ATTR_LUCK', 'ATTR_XP_GAIN',
  'ATTR_GREED', 'ATTR_CURSE',
];

export interface ProgressionResourceDef {
  id: ResourceKey;
  initialBase: number;
  perRunMaxBase: number;
  hardCap: number;
  bonusSources: string[];
  bonusPerSource: number;
  costPerUse: number;
}

export interface ProgressionAdsMeta {
  ad04Gold: number;
  ad04DailyLimit: number;
  ad02AllowedWeapons: string[];
  ad03AllowedHeroes: string[];
}

export interface DefaultAccountUnlocks {
  defaultStages: string[];
  defaultHeroes: string[];
  defaultSharedWeapons: string[];
  defaultPassives: string[];
  heroBoundWeaponsNotInAccountUnlock: string[];
  exclusiveCardsNotInAccountUnlock: string[];
}

export interface ProgressionMetaConfig {
  schemaVersion: number;
  defaultAccountUnlocks: DefaultAccountUnlocks;
  heroStartingAttributes: Record<string, AttrMap>;
  heroInitialMaxHp: Record<string, number>;
  resourceDefs: ProgressionResourceDef[];
  ads: ProgressionAdsMeta;
}

function readStringArray(raw: unknown, label: string): string[] {
  assertConfig(Array.isArray(raw), 'progression config error: ' + label + ' must be an array');
  const out: string[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    assertConfig(typeof raw[i] === 'string' && raw[i].length > 0, 'progression config error: ' + label + '[' + i + '] must be a non-empty string');
    out.push(raw[i] as string);
  }
  return out;
}

function readFinite(raw: unknown, label: string): number {
  assertConfig(typeof raw === 'number' && Number.isFinite(raw), 'progression config error: ' + label + ' must be a finite number');
  return raw as number;
}

function readOptionalStringArray(raw: unknown, label: string): string[] {
  if (raw === undefined || raw === null) return [];
  return readStringArray(raw, label);
}

function hasString(list: readonly string[], value: string): boolean {
  return list.indexOf(value) !== -1;
}

/** Convert progression.json's multiplier fractions (1.0 = 100%) to meta points. */
export function normalizeProgressionAttributes(raw: unknown, where: string): AttrMap {
  assertConfig(isPlainObject(raw), 'progression config error: ' + where + ' must be an object');
  const out = {} as AttrMap;
  for (let i = 0; i < ATTR_KEYS.length; i += 1) {
    const key = ATTR_KEYS[i];
    const value = raw[key];
    if (value === undefined) {
      out[key] = BASE_PLAYER_ATTRS[key];
      continue;
    }
    assertConfig(typeof value === 'number' && Number.isFinite(value), 'progression config error: ' + where + '.' + key + ' must be finite');
    const isFraction = hasString(PROGRESSION_FRACTION_ATTRS, key);
    out[key] = clampAttribute(key, isFraction ? (value as number) * 100 : (value as number));
  }
  return out;
}

/** Parse the meta-relevant subset of config/progression.json (throws on bad config). */
export function parseProgressionConfig(raw: unknown): ProgressionMetaConfig {
  assertConfig(isPlainObject(raw), 'progression config error: root must be an object');
  const schemaVersion = typeof raw.schema_version === 'number' ? raw.schema_version : 1;
  assertConfig(schemaVersion === 1, 'progression config error: schema_version must be 1');
  const du = isPlainObject(raw.default_account_unlocks) ? raw.default_account_unlocks : {};
  const defaults: DefaultAccountUnlocks = {
    defaultStages: readStringArray(du.default_stages, 'default_account_unlocks.default_stages'),
    defaultHeroes: readStringArray(du.default_heroes, 'default_account_unlocks.default_heroes'),
    defaultSharedWeapons: readStringArray(du.default_shared_weapons, 'default_account_unlocks.default_shared_weapons'),
    defaultPassives: readStringArray(du.default_passives, 'default_account_unlocks.default_passives'),
    heroBoundWeaponsNotInAccountUnlock: readOptionalStringArray(du.hero_bound_weapons_not_in_account_unlock, 'default_account_unlocks.hero_bound_weapons_not_in_account_unlock'),
    exclusiveCardsNotInAccountUnlock: readOptionalStringArray(du.exclusive_cards_not_in_account_unlock, 'default_account_unlocks.exclusive_cards_not_in_account_unlock'),
  };
  assertConfig(Array.isArray(raw.heroes), 'progression config error: heroes must be an array');
  const heroStartingAttributes: Record<string, AttrMap> = {};
  const heroInitialMaxHp: Record<string, number> = {};
  const heroRaw = raw.heroes as unknown[];
  for (let i = 0; i < heroRaw.length; i += 1) {
    const entry = heroRaw[i];
    assertConfig(isPlainObject(entry), 'progression config error: heroes[' + i + '] must be an object');
    assertConfig(typeof entry.id === 'string' && entry.id.length > 0, 'progression config error: heroes[' + i + '].id missing');
    const id = entry.id as string;
    const attrs = normalizeProgressionAttributes(entry.starting_attributes, 'heroes[' + id + '].starting_attributes');
    heroStartingAttributes[id] = attrs;
    const hp = entry.initial_max_hp;
    heroInitialMaxHp[id] = typeof hp === 'number' && Number.isFinite(hp) ? hp : attrs.ATTR_MAX_HP;
  }
  assertConfig(isPlainObject(raw.resources) && Array.isArray(raw.resources.list), 'progression config error: resources.list missing');
  const resourceRaw = raw.resources.list as unknown[];
  const resourceDefs: ProgressionResourceDef[] = [];
  for (let i = 0; i < resourceRaw.length; i += 1) {
    const entry = resourceRaw[i];
    assertConfig(isPlainObject(entry) && typeof entry.id === 'string' && hasString(RESOURCE_KEYS, entry.id), 'progression config error: unknown resource at resources.list[' + i + ']');
    const id = entry.id as ResourceKey;
    const hardCap = readFinite(entry.per_run_max_hard_cap, 'resource ' + id + '.per_run_max_hard_cap');
    assertConfig(hardCap <= RESOURCE_MAX_CAP, 'progression config error: resource ' + id + ' hard cap exceeds meta cap');
    resourceDefs.push({
      id,
      initialBase: readFinite(entry.initial_base, 'resource ' + id + '.initial_base'),
      perRunMaxBase: readFinite(entry.per_run_max_base, 'resource ' + id + '.per_run_max_base'),
      hardCap,
      bonusSources: readOptionalStringArray(entry.bonus_sources, 'resource ' + id + '.bonus_sources'),
      bonusPerSource: entry.bonus_per_source === undefined ? 1 : readFinite(entry.bonus_per_source, 'resource ' + id + '.bonus_per_source'),
      costPerUse: entry.cost_per_use === undefined ? 1 : readFinite(entry.cost_per_use, 'resource ' + id + '.cost_per_use'),
    });
  }
  for (let i = 0; i < RESOURCE_KEYS.length; i += 1) {
    let found = false;
    for (let j = 0; j < resourceDefs.length; j += 1) if (resourceDefs[j].id === RESOURCE_KEYS[i]) found = true;
    assertConfig(found, 'progression config error: missing resource ' + RESOURCE_KEYS[i]);
  }
  assertConfig(isPlainObject(raw.ads) && isPlainObject(raw.ads.AD04), 'progression config error: ads.AD04 missing');
  const adsRaw = raw.ads;
  const ad04 = adsRaw.AD04 as Record<string, unknown>;
  assertConfig(isPlainObject(ad04.reward) && isPlainObject(ad04.limits), 'progression config error: AD04 reward/limits missing');
  const ad02 = isPlainObject(adsRaw.AD02) && isPlainObject(adsRaw.AD02.targets) ? adsRaw.AD02.targets : {};
  const ad03 = isPlainObject(adsRaw.AD03) && isPlainObject(adsRaw.AD03.targets) ? adsRaw.AD03.targets : {};
  const ads: ProgressionAdsMeta = {
    ad04Gold: readFinite((ad04.reward as Record<string, unknown>).gold, 'ads.AD04.reward.gold'),
    ad04DailyLimit: readFinite((ad04.limits as Record<string, unknown>).max_success_per_device_local_calendar_day, 'ads.AD04.limits.max_success_per_device_local_calendar_day'),
    ad02AllowedWeapons: readOptionalStringArray(ad02.allowed_weapon_ids, 'ads.AD02.targets.allowed_weapon_ids'),
    ad03AllowedHeroes: readOptionalStringArray(ad03.allowed_hero_ids, 'ads.AD03.targets.allowed_hero_ids'),
  };
  return { schemaVersion, defaultAccountUnlocks: defaults, heroStartingAttributes, heroInitialMaxHp, resourceDefs, ads };
}

/** Account defaults for a new local profile derived from config/default_account_unlocks. */
export function getAccountDefaults(progression: ProgressionMetaConfig): AccountDefaults {
  return {
    starterHeroIds: progression.defaultAccountUnlocks.defaultHeroes.slice(),
    starterWeaponIds: progression.defaultAccountUnlocks.defaultSharedWeapons.slice(),
    starterPassiveIds: progression.defaultAccountUnlocks.defaultPassives.slice(),
    starterStageIds: progression.defaultAccountUnlocks.defaultStages.slice(),
    starterTitleIds: [],
    starterCosmeticIds: [],
  };
}

/** Per-run resource charges initially usable and their hard caps (docs/02 §1.4, §7; docs/07 §3). */
export function computeRunResourceCaps(
  unlockedAchievementIds: readonly string[],
  progression: ProgressionMetaConfig,
  achievements: AchievementsConfig,
): ResourceCaps {
  const caps: ResourceCaps = { RES_REROLL: 0, RES_SKIP: 0, RES_BANISH: 0 };
  const bonus: ResourceCaps = { RES_REROLL: 0, RES_SKIP: 0, RES_BANISH: 0 };
  for (let i = 0; i < unlockedAchievementIds.length; i += 1) {
    const id = unlockedAchievementIds[i];
    const def: AchievementDef | undefined = achievements.byId[id];
    if (def === undefined) continue;
    for (let r = 0; r < RESOURCE_KEYS.length; r += 1) {
      const key = RESOURCE_KEYS[r];
      const add = def.reward.resourceCapsBonus[key];
      if (typeof add === 'number' && Number.isFinite(add) && add > 0) bonus[key] += add;
    }
  }
  for (let r = 0; r < RESOURCE_KEYS.length; r += 1) {
    const key = RESOURCE_KEYS[r];
    let def: ProgressionResourceDef | undefined;
    for (let d = 0; d < progression.resourceDefs.length; d += 1) if (progression.resourceDefs[d].id === key) def = progression.resourceDefs[d];
    const base = def === undefined ? 0 : Math.max(def.initialBase, def.perRunMaxBase);
    const hard = def === undefined ? RESOURCE_MAX_CAP : def.hardCap;
    caps[key] = Math.min(hard, Math.max(0, base + bonus[key]));
  }
  return caps;
}

export interface HeroMetaDef {
  id: string;
  enabled: boolean;
  defaultOwned: boolean;
  qualificationAchievement: string | null;
  hireCost: number;
  startingWeapon: string;
}
export interface HeroesMetaConfig {
  heroBoundWeapons: string[];
  heroes: HeroMetaDef[];
  byId: Record<string, HeroMetaDef>;
}

/** Parse hero hiring/qualification metadata from config/heroes.json. */
export function parseHeroesMetaConfig(raw: unknown): HeroesMetaConfig {
  assertConfig(isPlainObject(raw) && Array.isArray(raw.heroes), 'heroes config error: heroes must be an array');
  const heroBoundWeapons = readOptionalStringArray(raw.hero_bound_weapons, 'heroes.hero_bound_weapons');
  const heroes: HeroMetaDef[] = [];
  const byId: Record<string, HeroMetaDef> = {};
  const source = raw.heroes as unknown[];
  for (let i = 0; i < source.length; i += 1) {
    const entry = source[i];
    assertConfig(isPlainObject(entry) && typeof entry.id === 'string' && entry.id.length > 0, 'heroes config error: heroes[' + i + '].id missing');
    const id = entry.id as string;
    assertConfig(byId[id] === undefined, 'heroes config error: duplicate hero ' + id);
    const q = entry.qualification_achievement;
    const qualificationAchievement = typeof q === 'string' && q.length > 0 ? q : null;
    const def: HeroMetaDef = {
      id,
      enabled: entry.enabled !== false,
      defaultOwned: entry.default_owned === true,
      qualificationAchievement,
      hireCost: typeof entry.hire_cost === 'number' && Number.isFinite(entry.hire_cost) ? entry.hire_cost : 0,
      startingWeapon: typeof entry.starting_weapon === 'string' ? entry.starting_weapon : '',
    };
    heroes.push(def);
    byId[id] = def;
  }
  return { heroBoundWeapons, heroes, byId };
}

/** Natural hire qualification only (achievement); default-owned seed heroes are trivially qualified. */
export function isHeroNaturallyQualified(snapshot: Readonly<AccountSnapshot>, heroId: string, heroes: HeroesMetaConfig): boolean {
  const def = heroes.byId[heroId];
  if (def === undefined || !def.enabled) return false;
  if (def.qualificationAchievement === null) return def.defaultOwned;
  return Object.prototype.hasOwnProperty.call(snapshot.achievements, def.qualificationAchievement);
}

export interface MetaPolicySources {
  upgrades: UpgradesConfig;
  progression: ProgressionMetaConfig;
  heroes: HeroesMetaConfig;
}

/** Build the AccountPolicyInput consumed by account reducers and ad rules. */
export function buildAccountPolicyInput(cfg: MetaPolicySources): AccountPolicyInput {
  return {
    ad04Gold: cfg.progression.ads.ad04Gold,
    ad04DailyLimit: cfg.progression.ads.ad04DailyLimit,
    maxUpgradeLevel: (upgradeId: string, _snapshot: Readonly<AccountSnapshot>): number => {
      const def = getUpgradeDef(cfg.upgrades, upgradeId);
      return def === undefined ? 0 : def.maxLevel;
    },
    hasUpgradeTiers: (upgradeId: string): boolean => {
      const def = getUpgradeDef(cfg.upgrades, upgradeId);
      return def !== undefined && def.perTierToggle;
    },
    isHeroQualified: (snapshot: Readonly<AccountSnapshot>, heroId: string): boolean => isHeroNaturallyQualified(snapshot, heroId, cfg.heroes),
    isAdWeaponEligible: (weaponId: string): boolean => hasString(cfg.progression.ads.ad02AllowedWeapons, weaponId),
    isAdHeroEligible: (heroId: string): boolean => hasString(cfg.progression.ads.ad03AllowedHeroes, heroId),
  };
}
