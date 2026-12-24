/**
 * Pure, data-driven achievement rules for A01-A36 (docs/08, rewards and
 * trigger parameters from config/achievements.json).
 *
 * Usage: one RunAchievementState per run; feed every gameplay event to
 * applyAchievementEvent(state, event, { account, unlockedAt }). Apply the
 * returned newlyUnlockedIds as UNLOCK_ACHIEVEMENTS account commands through
 * toAchievementUnlock(). Clear-only conditions are evaluated only after a
 * run_cleared event; non-clear conditions unlock at the triggering event.
 */
import {
  ATTR_KEYS, RESOURCE_KEYS, assertConfig, isPlainObject,
  type AttrKey, type ResourceCaps, type ResourceKey,
} from './types';
import type { AccountSnapshot } from '../account/types';
import type { AchievementUnlock, RewardBundle } from '../account/commands';

export const ACHIEVEMENT_TRIGGER_KINDS = [
  'stage_clear', 'clear_no_damage', 'clear_hp_at_most_pct', 'time_reached',
  'boss_defeated', 'boss_defeated_no_revive', 'elites_defeated', 'weapons_evolved',
  'weapons_held', 'weapons_at_level', 'passives_at_max_level', 'revived_and_cleared',
  'map_object_triggers', 'map_object_never_triggered_and_clear', 'hidden_object_touched',
  'item_effects', 'kills', 'clear_without_chests', 'used_resources_all',
  'map_objects_destroyed', 'chests_opened', 'lifetime_gold_earned', 'all_other_achievements',
] as const;
export type AchievementTriggerKind = (typeof ACHIEVEMENT_TRIGGER_KINDS)[number];

/** Normalized trigger parameters; fields are present only for their kind (see docs/08 config). */
export interface AchievementTrigger {
  kind: AchievementTriggerKind;
  stageId?: string | null;
  scope?: 'run' | 'account_lifetime';
  seconds?: number;
  bossId?: string;
  count?: number;
  enemyIds?: string[];
  distinctBaseWeapons?: boolean;
  cumulativeWithinRun?: boolean;
  distinct?: boolean;
  evolvedOnly?: boolean;
  simultaneous?: boolean;
  weaponForm?: string;
  level?: number;
  cumulativeDistinctWeapons?: boolean;
  pct?: number;
  evaluatedAt?: string;
  revivalSources?: string[];
  excludedRevivalSources?: string[];
  requiresFinalClear?: boolean;
  objectId?: string;
  itemId?: string;
  effect?: string;
  chestIds?: string[];
  chestId?: string;
  resources?: string[];
  minEach?: number;
  allOfStageObjects?: boolean;
  stageTotalObjects?: number;
  attribution?: string;
  triggeredCountMustBe?: number;
  requiresClear?: boolean;
  amount?: number;
  requiredIds?: string[];
  excludedSources?: string[];
  refundsCountAsEarned?: boolean;
  spendingDeducts?: boolean;
  countedSources?: string[];
  violationDamageSources?: string[];
  naturalRecoveryViolates?: boolean;
  damageReducedToZeroViolates?: boolean;
  sameInstanceRepeatCounts?: boolean;
  allInstancesAtLeastOnce?: boolean;
  includesGeneralP?: boolean;
  includesExclusiveSI?: boolean;
  includesHiddenA30?: boolean;
  requiresActivePickup?: boolean;
  requiresActivePickupToCountAsOpened?: boolean;
  mustBeBeforeD?: boolean;
}

export interface AchievementReward {
  title: boolean;
  appearance: string[];
  unlocks: {
    stages: string[];
    sharedWeapons: string[];
    passives: string[];
    heroEligibility: string[];
  };
  resourceCapsBonus: ResourceCaps;
  numericGold: number;
  numericAttributes: Partial<Record<AttrKey, number>>;
}

export interface AchievementDef {
  id: string;
  nameKey: string;
  titleKey: string;
  categoryId: string;
  conditionText: string;
  trigger: AchievementTrigger;
  hiddenBeforeUnlock: boolean;
  reward: AchievementReward;
  progressDisplay: string;
}

export interface HiddenPolicy {
  hiddenIds: string[];
  preUnlockName: string;
  neutralHintKey: string;
  neutralHintText: string;
  hideConditionBeforeUnlock: boolean;
}

export interface AchievementsConfig {
  schemaVersion: number;
  achievements: AchievementDef[];
  byId: Record<string, AchievementDef>;
  hiddenPolicy: HiddenPolicy;
}

function includesString(list: readonly string[], value: string): boolean {
  return list.indexOf(value) !== -1;
}

function stringArray(raw: unknown, label: string): string[] {
  assertConfig(Array.isArray(raw), label + ' must be an array');
  const out: string[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    assertConfig(typeof raw[i] === 'string' && (raw[i] as string).length > 0, label + '[' + i + '] must be a non-empty string');
    out.push(raw[i] as string);
  }
  return out;
}

function optionalStringArray(raw: unknown, label: string): string[] {
  if (raw === undefined || raw === null) return [];
  return stringArray(raw, label);
}

function finiteNumber(raw: unknown, label: string): number {
  assertConfig(typeof raw === 'number' && Number.isFinite(raw), label + ' must be a finite number');
  return raw as number;
}

function booleanValue(raw: unknown, label: string): boolean {
  assertConfig(typeof raw === 'boolean', label + ' must be a boolean');
  return raw as boolean;
}

function readTrigger(raw: unknown, id: string): AchievementTrigger {
  const label = 'achievements[' + id + '].trigger';
  assertConfig(isPlainObject(raw), label + ' must be an object');
  assertConfig(typeof raw.kind === 'string' && includesString(ACHIEVEMENT_TRIGGER_KINDS, raw.kind as string), label + '.kind is unknown: ' + String(raw.kind));
  const kind = raw.kind as AchievementTriggerKind;
  const trigger: AchievementTrigger = { kind };
  const dst = trigger as unknown as Record<string, unknown>;
  const keys = Object.keys(raw);
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    if (key === 'kind') continue;
    const value = raw[key];
    if (Array.isArray(value)) dst[key] = value.slice();
    else if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || value === null) dst[key] = value;
    else assertConfig(false, label + '.' + key + ' must be a primitive or string array');
  }
  const requireStr = (key: string): void => assertConfig(typeof dst[key] === 'string' && (dst[key] as string).length > 0, label + '.' + key + ' must be a non-empty string');
  const requireNum = (key: string): void => { assertConfig(typeof dst[key] === 'number' && Number.isFinite(dst[key] as number), label + '.' + key + ' must be a finite number'); };
  const requireArr = (key: string): void => assertConfig(Array.isArray(dst[key]), label + '.' + key + ' must be an array');
  switch (kind) {
    case 'stage_clear':
      assertConfig(dst.stageId === null || typeof dst.stageId === 'string', label + '.stageId must be string or null'); break;
    case 'clear_no_damage':
      requireArr('violationDamageSources'); break;
    case 'clear_hp_at_most_pct':
      requireNum('pct'); break;
    case 'time_reached':
      requireNum('seconds'); break;
    case 'boss_defeated':
    case 'boss_defeated_no_revive':
      requireStr('stageId'); requireStr('bossId'); break;
    case 'elites_defeated':
      requireNum('count'); requireArr('enemyIds'); break;
    case 'weapons_evolved':
      requireNum('count'); break;
    case 'weapons_held':
      requireNum('count'); assertConfig(typeof dst.evolvedOnly === 'boolean', label + '.evolvedOnly must be boolean'); break;
    case 'weapons_at_level':
      requireNum('count'); requireNum('level'); requireStr('weaponForm'); break;
    case 'passives_at_max_level':
      requireNum('count'); requireNum('level'); break;
    case 'revived_and_cleared':
      requireNum('count'); requireArr('revivalSources'); break;
    case 'map_object_triggers':
      requireStr('stageId'); requireStr('objectId'); requireNum('count'); break;
    case 'map_object_never_triggered_and_clear':
      requireStr('stageId'); requireStr('objectId'); requireNum('triggeredCountMustBe'); break;
    case 'hidden_object_touched':
      requireStr('stageId'); requireStr('objectId'); break;
    case 'item_effects':
      requireStr('itemId'); requireStr('effect'); requireNum('count'); break;
    case 'kills':
      requireNum('count'); break;
    case 'clear_without_chests':
      requireArr('chestIds'); break;
    case 'used_resources_all':
      requireArr('resources'); break;
    case 'map_objects_destroyed':
      requireStr('stageId'); requireStr('objectId'); requireNum('count');
      if (dst.allOfStageObjects === true) requireNum('stageTotalObjects'); break;
    case 'chests_opened':
      requireStr('chestId'); requireNum('count'); break;
    case 'lifetime_gold_earned':
      requireNum('amount'); break;
    case 'all_other_achievements':
      requireArr('requiredIds'); requireNum('count'); break;
    default:
      assertConfig(false, label + ' unhandled kind ' + String(kind));
  }
  return trigger;
}

function readReward(raw: unknown, id: string): AchievementReward {
  const label = 'achievements[' + id + '].reward';
  assertConfig(isPlainObject(raw), label + ' must be an object');
  assertConfig(typeof raw.title === 'boolean', label + '.title must be boolean');
  const appearance = optionalStringArray(raw.appearance, label + '.appearance');
  assertConfig(isPlainObject(raw.unlocks), label + '.unlocks must be an object');
  const unlocks = raw.unlocks;
  const normalizedUnlocks = {
    stages: optionalStringArray(unlocks.stages, label + '.unlocks.stages'),
    sharedWeapons: optionalStringArray(unlocks.shared_weapons, label + '.unlocks.shared_weapons'),
    passives: optionalStringArray(unlocks.passives, label + '.unlocks.passives'),
    heroEligibility: optionalStringArray(unlocks.hero_eligibility, label + '.unlocks.hero_eligibility'),
  };
  const bonusRaw = raw.resource_caps_bonus;
  assertConfig(isPlainObject(bonusRaw), label + '.resource_caps_bonus must be an object');
  const resourceCapsBonus: ResourceCaps = { RES_REROLL: 0, RES_SKIP: 0, RES_BANISH: 0 };
  const bonusKeys = Object.keys(bonusRaw);
  for (let i = 0; i < bonusKeys.length; i += 1) {
    const key = bonusKeys[i];
    assertConfig(includesString(RESOURCE_KEYS, key), label + '.resource_caps_bonus has unknown resource ' + key);
    const value = finiteNumber(bonusRaw[key], label + '.resource_caps_bonus.' + key);
    assertConfig(value >= 0, label + '.resource_caps_bonus.' + key + ' must be non-negative');
    resourceCapsBonus[key as ResourceKey] = value;
  }
  assertConfig(isPlainObject(raw.numeric_rewards), label + '.numeric_rewards must be an object');
  const numeric = raw.numeric_rewards;
  const numericGold = finiteNumber(numeric.gold, label + '.numeric_rewards.gold');
  assertConfig(numericGold === 0, label + '.numeric_rewards.gold must be 0 (docs/02: no direct gold achievement rewards)');
  const attrsRaw = numeric.attributes;
  assertConfig(isPlainObject(attrsRaw), label + '.numeric_rewards.attributes must be an object');
  const numericAttributes: Partial<Record<AttrKey, number>> = {};
  const attrKeys = Object.keys(attrsRaw);
  for (let i = 0; i < attrKeys.length; i += 1) {
    const key = attrKeys[i];
    assertConfig(includesString(ATTR_KEYS, key), label + '.numeric_rewards.attributes has unknown attribute ' + key);
    const value = finiteNumber(attrsRaw[key], label + '.numeric_rewards.attributes.' + key);
    assertConfig(value === 0, label + '.numeric_rewards.attributes.' + key + ' must be 0 (docs/02: no direct attribute achievement rewards)');
    numericAttributes[key as AttrKey] = value;
  }
  return { title: raw.title as boolean, appearance, unlocks: normalizedUnlocks, resourceCapsBonus, numericGold, numericAttributes };
}

/** Parse and validate config/achievements.json (throws on malformed data). */
export function parseAchievementsConfig(raw: unknown): AchievementsConfig {
  assertConfig(isPlainObject(raw), 'achievements config root must be an object');
  const schemaVersion = typeof raw.schema_version === 'number' ? raw.schema_version : 1;
  assertConfig(schemaVersion === 1, 'achievements config schema_version must be 1');
  assertConfig(Array.isArray(raw.achievements), 'achievements config .achievements must be an array');
  const source = raw.achievements as unknown[];
  const defs: AchievementDef[] = [];
  const byId: Record<string, AchievementDef> = {};
  for (let i = 0; i < source.length; i += 1) {
    const entry = source[i];
    assertConfig(isPlainObject(entry), 'achievements[' + i + '] must be an object');
    assertConfig(typeof entry.id === 'string' && (entry.id as string).length > 0, 'achievements[' + i + '].id missing');
    const id = entry.id as string;
    assertConfig(byId[id] === undefined, 'duplicate achievement id ' + id);
    assertConfig(typeof entry.name_key === 'string' && typeof entry.title_key === 'string' && typeof entry.category_id === 'string' && typeof entry.condition_text_zh === 'string', 'achievement ' + id + ' missing display metadata');
    const def: AchievementDef = {
      id,
      nameKey: entry.name_key as string,
      titleKey: entry.title_key as string,
      categoryId: entry.category_id as string,
      conditionText: entry.condition_text_zh as string,
      trigger: readTrigger(entry.trigger, id),
      hiddenBeforeUnlock: booleanValue(entry.hidden_before_unlock, 'achievements[' + id + '].hidden_before_unlock'),
      reward: readReward(entry.reward, id),
      progressDisplay: typeof entry.progress_display === 'string' ? entry.progress_display as string : (entry.hidden_before_unlock === true ? 'hidden_until_unlocked' : 'visible'),
    };
    defs.push(def);
    byId[id] = def;
  }
  defs.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const hp = isPlainObject(raw.hidden_policy) ? raw.hidden_policy : {};
  const hiddenIds = optionalStringArray(hp.hidden_achievement_ids, 'hidden_policy.hidden_achievement_ids');
  const pre = isPlainObject(hp.pre_unlock_display) ? hp.pre_unlock_display : {};
  const hiddenPolicy: HiddenPolicy = {
    hiddenIds,
    preUnlockName: typeof pre.name === 'string' ? pre.name : '???',
    neutralHintKey: typeof pre.neutral_hint_key === 'string' ? pre.neutral_hint_key : '',
    neutralHintText: typeof pre.neutral_hint_text_zh === 'string' ? pre.neutral_hint_text_zh : '',
    hideConditionBeforeUnlock: pre.condition_hidden !== false,
  };
  for (let i = 0; i < hiddenIds.length; i += 1) {
    const def = byId[hiddenIds[i]];
    assertConfig(def !== undefined && def.hiddenBeforeUnlock, 'hidden policy lists ' + hiddenIds[i] + ' which is not marked hidden_before_unlock');
  }
  return { schemaVersion, achievements: defs, byId, hiddenPolicy };
}

/** Account RewardBundle for one achievement (titles are keyed by achievement ID; appearance IDs are cosmetic IDs). */
export function toRewardBundle(def: AchievementDef): RewardBundle {
  const bundle: { -readonly [K in keyof RewardBundle]: RewardBundle[K] } = {};
  const r = def.reward;
  if (r.title) bundle.titleIds = [def.id];
  if (r.appearance.length > 0) bundle.cosmeticIds = r.appearance.slice();
  if (r.unlocks.stages.length > 0) bundle.stageIds = r.unlocks.stages.slice();
  if (r.unlocks.sharedWeapons.length > 0) bundle.weaponIds = r.unlocks.sharedWeapons.slice();
  if (r.unlocks.passives.length > 0) bundle.passiveIds = r.unlocks.passives.slice();
  return bundle;
}

/** UNLOCK_ACHIEVEMENTS payload entry for an account reducer. */
export function toAchievementUnlock(def: AchievementDef, unlockedAt: number): AchievementUnlock {
  assertConfig(typeof unlockedAt === 'number' && Number.isFinite(unlockedAt) && unlockedAt >= 0, 'unlockedAt must be a non-negative finite number');
  return { achievementId: def.id, unlockedAt, rewards: toRewardBundle(def) };
}

export interface PublicAchievementView {
  id: string;
  categoryId: string;
  unlocked: boolean;
  hidden: boolean;
  name?: string;
  nameKey?: string;
  titleKey?: string;
  conditionText?: string;
  rewards?: AchievementReward;
  neutralHintKey?: string;
  neutralHintText?: string;
}

/** UI-safe achievement view: a hidden locked achievement never exposes its real name, title, condition or rewards. */
export function getPublicAchievementView(def: AchievementDef, unlocked: boolean, policy?: HiddenPolicy): PublicAchievementView {
  if (def.hiddenBeforeUnlock && !unlocked) {
    return {
      id: def.id,
      categoryId: def.categoryId,
      unlocked: false,
      hidden: true,
      name: policy !== undefined ? policy.preUnlockName : '???',
      neutralHintKey: policy !== undefined ? policy.neutralHintKey : '',
      neutralHintText: policy !== undefined ? policy.neutralHintText : '',
    };
  }
  return {
    id: def.id,
    categoryId: def.categoryId,
    unlocked,
    hidden: false,
    nameKey: def.nameKey,
    titleKey: def.titleKey,
    conditionText: def.conditionText,
    rewards: def.reward,
  };
}

export function listPublicAchievementViews(config: AchievementsConfig, unlockedIds: readonly string[]): PublicAchievementView[] {
  const out: PublicAchievementView[] = [];
  for (let i = 0; i < config.achievements.length; i += 1) {
    const def = config.achievements[i];
    out.push(getPublicAchievementView(def, includesString(unlockedIds, def.id), config.hiddenPolicy));
  }
  return out;
}

/** Read-only next-goal candidates; hidden locked achievements (A30) are never proposed and their condition is not leaked. */
export function getVisibleNextGoalAchievements(config: AchievementsConfig, unlockedIds: readonly string[]): AchievementDef[] {
  const out: AchievementDef[] = [];
  for (let i = 0; i < config.achievements.length; i += 1) {
    const def = config.achievements[i];
    if (includesString(unlockedIds, def.id)) continue;
    if (def.hiddenBeforeUnlock) continue;
    out.push(def);
  }
  return out;
}

export interface WeaponLoadoutEntry { weaponId: string; form: string; level: number }
export interface PassiveLoadoutEntry { passiveId: string; level: number }

/** Plain, serializable facts for one run. Create a fresh state for every run. */
export interface RunAchievementState {
  stageId: string | null;
  cleared: boolean;
  clearHp: number | null;
  clearMaxHp: number | null;
  elapsedSeconds: number;
  kills: number;
  eliteKills: Record<string, number>;
  bossDefeats: { stageId: string; bossId: string; beforeD: boolean }[];
  evolvedBaseWeapons: string[];
  baseWeaponLevels: Record<string, number>;
  loadout: { weapons: WeaponLoadoutEntry[]; passives: PassiveLoadoutEntry[] };
  revivals: string[];
  damageDecreasedSources: Record<string, number>;
  mapObjectTriggerCounts: Record<string, Record<string, number>>;
  mapObjectTriggerInstances: Record<string, Record<string, Record<string, number>>>;
  hiddenObjectsTouched: Record<string, Record<string, boolean>>;
  itemEffectCounts: Record<string, Record<string, number>>;
  chestOpenCounts: Record<string, number>;
  resourceUseCounts: Record<string, number>;
  mapObjectDestroyedCounts: Record<string, Record<string, number>>;
  unlockedIds: string[];
}

export function createRunAchievementState(stageId: string | null = null): RunAchievementState {
  return {
    stageId,
    cleared: false,
    clearHp: null,
    clearMaxHp: null,
    elapsedSeconds: 0,
    kills: 0,
    eliteKills: {},
    bossDefeats: [],
    evolvedBaseWeapons: [],
    baseWeaponLevels: {},
    loadout: { weapons: [], passives: [] },
    revivals: [],
    damageDecreasedSources: {},
    mapObjectTriggerCounts: {},
    mapObjectTriggerInstances: {},
    hiddenObjectsTouched: {},
    itemEffectCounts: {},
    chestOpenCounts: {},
    resourceUseCounts: {},
    mapObjectDestroyedCounts: {},
    unlockedIds: [],
  };
}

function cloneNumberMap(src: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  const keys = Object.keys(src);
  for (let i = 0; i < keys.length; i += 1) out[keys[i]] = src[keys[i]];
  return out;
}
function cloneNested(src: Record<string, Record<string, number>>): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  const keys = Object.keys(src);
  for (let i = 0; i < keys.length; i += 1) out[keys[i]] = cloneNumberMap(src[keys[i]]);
  return out;
}
function cloneTriple(src: Record<string, Record<string, Record<string, number>>>): Record<string, Record<string, Record<string, number>>> {
  const out: Record<string, Record<string, Record<string, number>>> = {};
  const keys = Object.keys(src);
  for (let i = 0; i < keys.length; i += 1) out[keys[i]] = cloneNested(src[keys[i]]);
  return out;
}
function cloneBoolNested(src: Record<string, Record<string, boolean>>): Record<string, Record<string, boolean>> {
  const out: Record<string, Record<string, boolean>> = {};
  const keys = Object.keys(src);
  for (let i = 0; i < keys.length; i += 1) {
    const row: Record<string, boolean> = {};
    const inner = Object.keys(src[keys[i]]);
    for (let j = 0; j < inner.length; j += 1) row[inner[j]] = src[keys[i]][inner[j]];
    out[keys[i]] = row;
  }
  return out;
}

/** Deep clone of the plain run facts (no aliasing with the previous state). */
export function cloneRunAchievementState(state: RunAchievementState): RunAchievementState {
  const bossDefeats: { stageId: string; bossId: string; beforeD: boolean }[] = [];
  for (let i = 0; i < state.bossDefeats.length; i += 1) {
    const b = state.bossDefeats[i];
    bossDefeats.push({ stageId: b.stageId, bossId: b.bossId, beforeD: b.beforeD });
  }
  const weapons: WeaponLoadoutEntry[] = [];
  for (let i = 0; i < state.loadout.weapons.length; i += 1) {
    const w = state.loadout.weapons[i];
    weapons.push({ weaponId: w.weaponId, form: w.form, level: w.level });
  }
  const passives: PassiveLoadoutEntry[] = [];
  for (let i = 0; i < state.loadout.passives.length; i += 1) {
    const p = state.loadout.passives[i];
    passives.push({ passiveId: p.passiveId, level: p.level });
  }
  return {
    stageId: state.stageId,
    cleared: state.cleared,
    clearHp: state.clearHp,
    clearMaxHp: state.clearMaxHp,
    elapsedSeconds: state.elapsedSeconds,
    kills: state.kills,
    eliteKills: cloneNumberMap(state.eliteKills),
    bossDefeats,
    evolvedBaseWeapons: state.evolvedBaseWeapons.slice(),
    baseWeaponLevels: cloneNumberMap(state.baseWeaponLevels),
    loadout: { weapons, passives },
    revivals: state.revivals.slice(),
    damageDecreasedSources: cloneNumberMap(state.damageDecreasedSources),
    mapObjectTriggerCounts: cloneNested(state.mapObjectTriggerCounts),
    mapObjectTriggerInstances: cloneTriple(state.mapObjectTriggerInstances),
    hiddenObjectsTouched: cloneBoolNested(state.hiddenObjectsTouched),
    itemEffectCounts: cloneNested(state.itemEffectCounts),
    chestOpenCounts: cloneNumberMap(state.chestOpenCounts),
    resourceUseCounts: cloneNumberMap(state.resourceUseCounts),
    mapObjectDestroyedCounts: cloneNested(state.mapObjectDestroyedCounts),
    unlockedIds: state.unlockedIds.slice(),
  };
}

/** Runtime gameplay events consumed by the pure achievement reducer. */
export type AchievementEvent =
  | { kind: 'enemy_killed'; enemyId: string }
  | { kind: 'boss_defeated'; stageId: string; bossId: string; beforeD: boolean }
  | { kind: 'weapon_evolved'; weaponId: string; baseWeaponId?: string }
  | { kind: 'time_reached'; seconds: number }
  | { kind: 'loadout_changed'; weapons: readonly WeaponLoadoutEntry[]; passives: readonly PassiveLoadoutEntry[] }
  | { kind: 'damage_taken'; source: string; hpBefore?: number; hpAfter?: number; hpDecreased?: boolean }
  | { kind: 'revived'; source: string }
  | { kind: 'map_object_triggered'; stageId: string; objectId: string; instanceId: string }
  | { kind: 'item_effect'; itemId: string; effect: string; counts?: boolean }
  | { kind: 'chest_opened'; chestId: string }
  | { kind: 'resource_used'; resourceId: string }
  | { kind: 'map_object_destroyed'; stageId: string; objectId: string; instanceId?: string; byPlayer?: boolean }
  | { kind: 'hidden_object_touched'; stageId: string; objectId: string }
  | { kind: 'run_cleared'; hp?: number; maxHp?: number; stageId?: string };

function ensureNumber(record: Record<string, number>, key: string): number {
  if (typeof record[key] !== 'number') record[key] = 0;
  return record[key];
}

function nestedCount(record: Record<string, Record<string, number>>, outer: string, inner: string): number {
  const row = record[outer];
  if (row === undefined) return 0;
  return typeof row[inner] === 'number' ? row[inner] : 0;
}

function incrementNested(record: Record<string, Record<string, number>>, outer: string, inner: string): void {
  if (record[outer] === undefined) record[outer] = {};
  const row = record[outer];
  row[inner] = ensureNumber(row, inner) + 1;
}

function arrayHas(list: readonly string[], value: string): boolean { return list.indexOf(value) !== -1; }

/** Facts sufficient to decide the lifetime achievement kinds. */
export interface AchievementAccountFacts { totalGoldEarned: number; unlockedIds: readonly string[] }

function distinctWeaponCount(loadout: readonly WeaponLoadoutEntry[], evolvedOnly: boolean): number {
  const seen: string[] = [];
  for (let i = 0; i < loadout.length; i += 1) {
    const w = loadout[i];
    if (evolvedOnly && w.form !== 'evolved') continue;
    if (!arrayHas(seen, w.weaponId)) seen.push(w.weaponId);
  }
  return seen.length;
}

function distinctPassiveCount(loadout: readonly PassiveLoadoutEntry[], maxLevel: number): number {
  const seen: string[] = [];
  for (let i = 0; i < loadout.length; i += 1) {
    const p = loadout[i];
    if (p.level >= maxLevel && !arrayHas(seen, p.passiveId)) seen.push(p.passiveId);
  }
  return seen.length;
}

/** Evaluate one achievement trigger from run facts and lifetime account facts. */
export function isAchievementConditionMet(def: AchievementDef, state: Readonly<RunAchievementState>, account: Readonly<AccountSnapshot>): boolean {
  const t = def.trigger;
  const clearedMatches = state.cleared && (t.stageId === null || t.stageId === undefined || state.stageId === t.stageId);
  switch (t.kind) {
    case 'stage_clear':
      return clearedMatches;
    case 'clear_no_damage': {
      if (!clearedMatches) return false;
      const sources = t.violationDamageSources !== undefined ? t.violationDamageSources : ['enemy_damage', 'enemy_persistent_damage_zones', 'boss_attacks', 'enemy_effects'];
      for (let i = 0; i < sources.length; i += 1) {
        const count = state.damageDecreasedSources[sources[i]];
        if (typeof count === 'number' && count > 0) return false;
      }
      return true;
    }
    case 'clear_hp_at_most_pct': {
      if (!clearedMatches) return false;
      const hp = state.clearHp; const maxHp = state.clearMaxHp; const pct = t.pct;
      if (typeof hp !== 'number' || typeof maxHp !== 'number' || typeof pct !== 'number' || maxHp <= 0 || hp < 0) return false;
      return hp * 100 <= maxHp * pct;
    }
    case 'time_reached': {
      if (typeof t.seconds !== 'number') return false;
      if (t.stageId !== null && t.stageId !== undefined && state.stageId !== t.stageId) return false;
      return state.elapsedSeconds >= t.seconds;
    }
    case 'boss_defeated': {
      for (let i = 0; i < state.bossDefeats.length; i += 1) {
        const b = state.bossDefeats[i];
        if (b.stageId === t.stageId && b.bossId === t.bossId && b.beforeD) return true;
      }
      return false;
    }
    case 'boss_defeated_no_revive': {
      if (!isAchievementConditionMet({ ...def, trigger: { ...t, kind: 'boss_defeated' } }, state, account)) return false;
      const excluded = t.excludedRevivalSources !== undefined ? t.excludedRevivalSources : ['ATTR_REVIVAL', 'AD01'];
      for (let i = 0; i < excluded.length; i += 1) {
        if (arrayHas(state.revivals, excluded[i])) return false;
      }
      return true;
    }
    case 'elites_defeated': {
      const ids = t.enemyIds !== undefined ? t.enemyIds : [];
      let total = 0;
      for (let i = 0; i < ids.length; i += 1) total += typeof state.eliteKills[ids[i]] === 'number' ? state.eliteKills[ids[i]] : 0;
      return total >= (t.count !== undefined ? t.count : 1);
    }
    case 'weapons_evolved':
      return state.evolvedBaseWeapons.length >= (t.count !== undefined ? t.count : 1);
    case 'weapons_held':
      return distinctWeaponCount(state.loadout.weapons, t.evolvedOnly === true) >= (t.count !== undefined ? t.count : 1);
    case 'weapons_at_level': {
      const requiredLevel = typeof t.level === 'number' ? t.level : 6;
      const form = t.weaponForm !== undefined ? t.weaponForm : 'base';
      if (t.simultaneous === true) {
        let n = 0;
        for (let i = 0; i < state.loadout.weapons.length; i += 1) {
          const w = state.loadout.weapons[i];
          if (w.form === form && w.level >= requiredLevel) n += 1;
        }
        return n >= (t.count !== undefined ? t.count : 1);
      }
      if (form !== 'base') return false;
      let count = 0;
      const keys = Object.keys(state.baseWeaponLevels);
      for (let i = 0; i < keys.length; i += 1) if (state.baseWeaponLevels[keys[i]] >= requiredLevel) count += 1;
      return count >= (t.count !== undefined ? t.count : 1);
    }
    case 'passives_at_max_level':
      return distinctPassiveCount(state.loadout.passives, typeof t.level === 'number' ? t.level : 4) >= (t.count !== undefined ? t.count : 1);
    case 'revived_and_cleared': {
      if (t.requiresFinalClear !== false && !clearedMatches) return false;
      const allowed = t.revivalSources !== undefined ? t.revivalSources : [];
      let used = 0;
      for (let i = 0; i < state.revivals.length; i += 1) if (arrayHas(allowed, state.revivals[i])) used += 1;
      return used >= (t.count !== undefined ? t.count : 1);
    }
    case 'map_object_triggers': {
      const stageId = t.stageId; const objectId = t.objectId;
      if (typeof stageId !== 'string' || typeof objectId !== 'string') return false;
      let count: number;
      if (t.distinct === true) {
        const stageMap = state.mapObjectTriggerInstances[stageId];
        const inst = stageMap !== undefined ? stageMap[objectId] : undefined;
        count = inst !== undefined ? Object.keys(inst).length : 0;
      } else {
        count = nestedCount(state.mapObjectTriggerCounts, stageId, objectId);
      }
      return count >= (t.count !== undefined ? t.count : 1);
    }
    case 'map_object_never_triggered_and_clear': {
      if (!clearedMatches) return false;
      const stageId = t.stageId; const objectId = t.objectId;
      if (typeof stageId !== 'string' || typeof objectId !== 'string') return false;
      return nestedCount(state.mapObjectTriggerCounts, stageId, objectId) === (t.triggeredCountMustBe !== undefined ? t.triggeredCountMustBe : 0);
    }
    case 'hidden_object_touched': {
      const stageId = t.stageId; const objectId = t.objectId;
      if (typeof stageId !== 'string' || typeof objectId !== 'string') return false;
      const stageMap = state.hiddenObjectsTouched[stageId];
      return stageMap !== undefined && stageMap[objectId] === true;
    }
    case 'item_effects':
      if (t.itemId === undefined || t.effect === undefined) return false;
      return nestedCount(state.itemEffectCounts, t.itemId, t.effect) >= (t.count !== undefined ? t.count : 1);
    case 'kills':
      return state.kills >= (t.count !== undefined ? t.count : 1);
    case 'clear_without_chests': {
      if (!clearedMatches) return false;
      const chests = t.chestIds !== undefined ? t.chestIds : [];
      for (let i = 0; i < chests.length; i += 1) if ((state.chestOpenCounts[chests[i]] || 0) > 0) return false;
      return true;
    }
    case 'used_resources_all': {
      const resources = t.resources !== undefined ? t.resources : [];
      const minEach = t.minEach !== undefined ? t.minEach : 1;
      for (let i = 0; i < resources.length; i += 1) if ((state.resourceUseCounts[resources[i]] || 0) < minEach) return false;
      return resources.length > 0;
    }
    case 'map_objects_destroyed': {
      const stageId = t.stageId; const objectId = t.objectId;
      if (typeof stageId !== 'string' || typeof objectId !== 'string') return false;
      let threshold = t.count !== undefined ? t.count : 1;
      if (t.allOfStageObjects === true && typeof t.stageTotalObjects === 'number' && t.stageTotalObjects > threshold) threshold = t.stageTotalObjects;
      return nestedCount(state.mapObjectDestroyedCounts, stageId, objectId) >= threshold;
    }
    case 'chests_opened':
      if (t.chestId === undefined) return false;
      return (state.chestOpenCounts[t.chestId] || 0) >= (t.count !== undefined ? t.count : 1);
    case 'lifetime_gold_earned': {
      const total = account.totalGoldEarned;
      return typeof total === 'number' && Number.isFinite(total) && total >= (t.amount !== undefined ? t.amount : 0);
    }
    case 'all_other_achievements': {
      const required = t.requiredIds !== undefined ? t.requiredIds : [];
      for (let i = 0; i < required.length; i += 1) {
        const id = required[i];
        if (!Object.prototype.hasOwnProperty.call(account.achievements, id) && !arrayHas(state.unlockedIds, id)) return false;
      }
      return required.length > 0;
    }
    default:
      return false;
  }
}

export interface AchievementEvaluation {
  state: RunAchievementState;
  newlyUnlockedIds: string[];
  newlyUnlocked: AchievementDef[];
}

export interface AchievementEventContext {
  account: Readonly<AccountSnapshot>;
}

/** Evaluate all still-locked achievements in ascending ID order, without applying any gameplay event. */
export function evaluateAchievements(state: RunAchievementState, context: AchievementEventContext, config: AchievementsConfig): AchievementEvaluation {
  const next = cloneRunAchievementState(state);
  const newlyUnlockedIds: string[] = [];
  const newlyUnlocked: AchievementDef[] = [];
  for (let i = 0; i < config.achievements.length; i += 1) {
    const def = config.achievements[i];
    if (Object.prototype.hasOwnProperty.call(context.account.achievements, def.id)) continue;
    if (arrayHas(next.unlockedIds, def.id)) continue;
    if (!isAchievementConditionMet(def, next, context.account)) continue;
    next.unlockedIds.push(def.id);
    newlyUnlockedIds.push(def.id);
    newlyUnlocked.push(def);
  }
  return { state: next, newlyUnlockedIds, newlyUnlocked };
}

/**
 * Pure event reducer: update one run's facts, evaluate non-clear conditions at
 * the achievement moment and clear conditions only after run_cleared.
 * Returns a new state; never mutates the input or the account snapshot.
 */
export function applyAchievementEvent(state: RunAchievementState, event: AchievementEvent, context: AchievementEventContext, config: AchievementsConfig): AchievementEvaluation {
  const next = cloneRunAchievementState(state);
  switch (event.kind) {
    case 'enemy_killed': {
      next.kills += 1;
      next.eliteKills[event.enemyId] = ensureNumber(next.eliteKills, event.enemyId) + 1;
      break;
    }
    case 'boss_defeated': {
      next.bossDefeats.push({ stageId: event.stageId, bossId: event.bossId, beforeD: event.beforeD === true });
      break;
    }
    case 'weapon_evolved': {
      const base = event.baseWeaponId !== undefined && event.baseWeaponId.length > 0 ? event.baseWeaponId : event.weaponId;
      if (!arrayHas(next.evolvedBaseWeapons, base)) next.evolvedBaseWeapons.push(base);
      // Evolution requires that base weapon reached L6 (docs/03); remember it even if the later loadout shows only the evolved form.
      const priorLevel = typeof next.baseWeaponLevels[base] === 'number' ? next.baseWeaponLevels[base] : 0;
      if (priorLevel < 6) next.baseWeaponLevels[base] = 6;
      break;
    }
    case 'time_reached': {
      if (typeof event.seconds === 'number' && Number.isFinite(event.seconds) && event.seconds > next.elapsedSeconds) next.elapsedSeconds = event.seconds;
      break;
    }
    case 'loadout_changed': {
      next.loadout = { weapons: [], passives: [] };
      for (let i = 0; i < event.weapons.length; i += 1) {
        const w = event.weapons[i];
        next.loadout.weapons.push({ weaponId: w.weaponId, form: w.form, level: w.level });
        if (w.form === 'base') {
          const prior = typeof next.baseWeaponLevels[w.weaponId] === 'number' ? next.baseWeaponLevels[w.weaponId] : 0;
          if (w.level > prior) next.baseWeaponLevels[w.weaponId] = w.level;
        }
      }
      for (let i = 0; i < event.passives.length; i += 1) {
        const p = event.passives[i];
        next.loadout.passives.push({ passiveId: p.passiveId, level: p.level });
      }
      break;
    }
    case 'damage_taken': {
      let decreased = false;
      if (event.hpDecreased === true) decreased = true;
      else if (event.hpDecreased === false) decreased = false;
      else if (typeof event.hpBefore === 'number' && typeof event.hpAfter === 'number') decreased = event.hpAfter < event.hpBefore;
      else decreased = true;
      if (decreased) next.damageDecreasedSources[event.source] = ensureNumber(next.damageDecreasedSources, event.source) + 1;
      break;
    }
    case 'revived': {
      next.revivals.push(event.source);
      break;
    }
    case 'map_object_triggered': {
      incrementNested(next.mapObjectTriggerCounts, event.stageId, event.objectId);
      if (next.mapObjectTriggerInstances[event.stageId] === undefined) next.mapObjectTriggerInstances[event.stageId] = {};
      const stageInst = next.mapObjectTriggerInstances[event.stageId];
      if (stageInst[event.objectId] === undefined) stageInst[event.objectId] = {};
      const inst = stageInst[event.objectId];
      inst[event.instanceId] = ensureNumber(inst, event.instanceId) + 1;
      break;
    }
    case 'item_effect': {
      if (event.counts !== false) incrementNested(next.itemEffectCounts, event.itemId, event.effect);
      break;
    }
    case 'chest_opened': {
      next.chestOpenCounts[event.chestId] = ensureNumber(next.chestOpenCounts, event.chestId) + 1;
      break;
    }
    case 'resource_used': {
      next.resourceUseCounts[event.resourceId] = ensureNumber(next.resourceUseCounts, event.resourceId) + 1;
      break;
    }
    case 'map_object_destroyed': {
      if (event.byPlayer !== false) incrementNested(next.mapObjectDestroyedCounts, event.stageId, event.objectId);
      break;
    }
    case 'hidden_object_touched': {
      if (next.hiddenObjectsTouched[event.stageId] === undefined) next.hiddenObjectsTouched[event.stageId] = {};
      next.hiddenObjectsTouched[event.stageId][event.objectId] = true;
      break;
    }
    case 'run_cleared': {
      next.cleared = true;
      if (typeof event.stageId === 'string' && event.stageId.length > 0) next.stageId = event.stageId;
      if (typeof event.hp === 'number' && Number.isFinite(event.hp)) next.clearHp = event.hp;
      if (typeof event.maxHp === 'number' && Number.isFinite(event.maxHp)) next.clearMaxHp = event.maxHp;
      break;
    }
    default:
      break;
  }
  return evaluateAchievements(next, context, config);
}

/** Unlock all still-satisfied conditions for a run that ended without a new event (e.g. clear settlement after restoring facts). */
export function collectAchievementUnlocks(state: RunAchievementState, context: AchievementEventContext, config: AchievementsConfig): AchievementEvaluation {
  return evaluateAchievements(state, context, config);
}
