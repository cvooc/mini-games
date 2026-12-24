import {
  ATTR_KEYS,
  BASE_PLAYER_ATTRS,
  assertConfig,
  clampAttribute,
  createBaseAttributes,
  fail,
  isPlainObject,
  type AttrKey,
  type AttrMap,
  type MetaResult,
} from './types';

/** Operations accepted in config/upgrades.json effects (snake_case or camelCase fields). */
export type UpgradeEffectOperation =
  | 'add_flat'
  | 'sub_flat'
  | 'add_percent'
  | 'sub_cooldown'
  | 'add_cooldown_reduction'
  | 'cooldown_reduction';

export interface UpgradeEffectDef {
  attribute: AttrKey;
  operation: UpgradeEffectOperation;
  /** Authored magnitude before operation normalisation. */
  value: number;
  /** Magnitude applied to the ATTR_* numeric value per active tier. */
  delta: number;
}

export interface UpgradeLevelDef {
  level: number;
  cost: number;
  effects: UpgradeEffectDef[];
}

export interface UpgradeDef {
  id: string;
  nameKey: string;
  descriptionKey: string;
  maxLevel: number;
  costs: number[];
  totalCost: number;
  levels: UpgradeLevelDef[];
  refundable: boolean;
  togglable: boolean;
  perTierToggle: boolean;
  /** Attribute keys this upgrade touches (data-driven, used for UI grouping and curse detection). */
  attributes: AttrKey[];
}

export interface UpgradesConfig {
  schemaVersion: number;
  upgrades: UpgradeDef[];
  byId: Record<string, UpgradeDef>;
}

/** Persisted per-upgrade state: purchased level, master enabled flag, U12-style per-tier flags. */
export interface UpgradeStateEntry {
  level: number;
  enabled: boolean;
  /** Index i corresponds to tier i+1. Shorter/undefined entries mean "enabled". */
  tierEnabled: boolean[];
}

export type UpgradesState = Record<string, UpgradeStateEntry>;

export interface CurseEffects {
  /** Curse value clamped to [100, 150]; 100 means no curse. */
  curse: number;
  /** (curse - 100) / 10. */
  steps: number;
  enemyHpMultiplier: number;
  enemySpawnMultiplier: number;
  enemyMoveMultiplier: number;
  playerXpMultiplier: number;
  playerGoldMultiplier: number;
}

function readNumber(obj: Record<string, unknown>, keys: string[], label: string): number {
  for (const key of keys) {
    const v = obj[key];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  throw new Error('meta config error: ' + label + ' must be a finite number');
}

function readString(obj: Record<string, unknown>, keys: string[], fallback: string): string {
  for (const key of keys) {
    const v = obj[key];
    if (typeof v === 'string') return v;
  }
  return fallback;
}

function readBool(obj: Record<string, unknown>, keys: string[], fallback: boolean): boolean {
  for (const key of keys) {
    const v = obj[key];
    if (typeof v === 'boolean') return v;
  }
  return fallback;
}

function baseAttributeValue(attr: AttrKey): number {
  return BASE_PLAYER_ATTRS[attr];
}

/**
 * Normalise one authored effect. Config `add_percent` / cooldown-reduction values
 * are fractions of the attribute base (docs/02 §1.2), not raw ATTR points.
 * `cumulative` raw entries are totals through this tier; the returned `delta` is
 * the change from zero for this entry, used by callers to derive per-tier deltas.
 */
function normalizeEffect(raw: unknown, where: string): UpgradeEffectDef {
  assertConfig(isPlainObject(raw), where + ' must be an object');
  const attribute = raw.attribute;
  let attr: AttrKey | null = null;
  for (const key of ATTR_KEYS) {
    if (key === attribute) { attr = key; break; }
  }
  assertConfig(attr !== null, where + ' has unknown attribute ' + String(attribute));
  const attrKey = attr as AttrKey;
  const operation = readString(raw, ['operation', 'op'], 'add_flat');
  const value = readNumber(raw, ['value', 'amount', 'per_level', 'value_per_level'], where + '.value');
  assertConfig(value > 0, where + '.value must be positive');
  let delta: number;
  switch (operation) {
    case 'add_flat':
    case 'add':
      delta = value;
      break;
    case 'sub_flat':
      delta = -value;
      break;
    case 'add_percent':
    case 'add_percent_of_base':
      delta = value * baseAttributeValue(attrKey);
      assertConfig(Number.isFinite(delta), where + ' percent value overflows');
      break;
    case 'sub_cooldown':
    case 'add_cooldown_reduction':
    case 'cooldown_reduction':
      assertConfig(attrKey === 'ATTR_COOLDOWN', where + ' ' + operation + ' requires ATTR_COOLDOWN');
      delta = -value * baseAttributeValue(attrKey);
      assertConfig(Number.isFinite(delta), where + ' cooldown value overflows');
      break;
    default:
      throw new Error('meta config error: ' + where + ' has unsupported operation ' + operation);
  }
  return { attribute: attrKey, operation: operation as UpgradeEffectOperation, value, delta };
}

function normalizeEffects(raw: unknown, where: string): UpgradeEffectDef[] {
  assertConfig(Array.isArray(raw), where + ' must be an array');
  const out: UpgradeEffectDef[] = [];
  for (let i = 0; i < raw.length; i += 1) out.push(normalizeEffect(raw[i], where + '[' + i + ']'));
  return out;
}

function effectKey(effect: Pick<UpgradeEffectDef, 'attribute' | 'operation'>): string {
  return effect.attribute + '|' + effect.operation;
}

/** Config `levels[i].effects[j].value` is the cumulative total through tier i+1. */
function normalizeCumulativeLevelEffects(raw: unknown, where: string, previousTotals: Record<string, number>): UpgradeEffectDef[] {
  assertConfig(Array.isArray(raw), where + ' must be an array');
  const out: UpgradeEffectDef[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const total = normalizeEffect(raw[i], where + '[' + i + ']');
    const key = effectKey(total);
    const prior = previousTotals[key] !== undefined ? previousTotals[key] : 0;
    previousTotals[key] = total.delta;
    out.push({ attribute: total.attribute, operation: total.operation, value: total.value, delta: total.delta - prior });
  }
  return out;
}

function assertPerLevelMatchesLevels(perLevel: UpgradeEffectDef[], levelsRaw: unknown[], where: string): void {
  for (let ti = 0; ti < levelsRaw.length; ti += 1) {
    const lvl = levelsRaw[ti];
    if (!isPlainObject(lvl) || !Array.isArray(lvl.effects)) continue;
    const rawEffects = lvl.effects as unknown[];
    for (let ei = 0; ei < perLevel.length; ei += 1) {
      const def = perLevel[ei];
      let found = false;
      for (let ri = 0; ri < rawEffects.length; ri += 1) {
        const raw = rawEffects[ri];
        if (!isPlainObject(raw)) continue;
        const op = readString(raw, ['operation', 'op'], 'add_flat');
        if (raw.attribute !== def.attribute || op !== def.operation) continue;
        found = true;
        const authored = readNumber(raw, ['value', 'amount', 'per_level', 'value_per_level'], where + '.levels[' + ti + ']');
        const expected = def.value * (ti + 1);
        assertConfig(Math.abs(authored - expected) < 1e-9, where + '.levels[' + ti + '] cumulative ' + authored + ' disagrees with effect_per_level x ' + (ti + 1) + ' (' + expected + ')');
      }
      assertConfig(found, where + '.levels[' + ti + '] missing effect_per_level entry for ' + def.attribute);
    }
  }
}

/** Validate and normalise config/upgrades.json into the pure upgrade model. */
export function parseUpgradesConfig(raw: unknown): UpgradesConfig {
  assertConfig(isPlainObject(raw), 'upgrades.json root must be an object');
  const schemaVersion = typeof raw.schema_version === 'number' ? raw.schema_version : typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 1;
  assertConfig(schemaVersion === 1, 'upgrades.json schema_version must be 1');
  assertConfig(Array.isArray(raw.upgrades), 'upgrades.json.upgrades must be an array');
  const seen = new Set<string>();
  const upgrades: UpgradeDef[] = [];
  (raw.upgrades as unknown[]).forEach((entry, index) => {
    const where = 'upgrades[' + index + ']';
    assertConfig(isPlainObject(entry), where + ' must be an object');
    const id = entry.id;
    assertConfig(typeof id === 'string' && id.length > 0, where + '.id must be a non-empty string');
    assertConfig(!seen.has(id), 'duplicate upgrade id ' + id);
    seen.add(id);
    const maxLevel = readNumber(entry, ['max_level', 'maxLevel'], where + '.max_level');
    assertConfig(Number.isInteger(maxLevel) && maxLevel >= 1, where + '.max_level must be an integer >= 1');
    assertConfig(Array.isArray(entry.costs), where + '.costs must be an array');
    const costsRaw = entry.costs as unknown[];
    assertConfig(costsRaw.length === maxLevel, where + '.costs length must equal max_level');
    const costs: number[] = [];
    for (let i = 0; i < maxLevel; i += 1) {
      const c = costsRaw[i];
      assertConfig(typeof c === 'number' && Number.isFinite(c) && c > 0 && Number.isInteger(c), where + '.costs[' + i + '] must be a positive integer');
      // docs/02 §7.2: level n price = base price x n.
      assertConfig(c === (costsRaw[0] as number) * (i + 1), where + '.costs[' + i + '] must equal base cost x level');
      costs.push(c);
    }
    const totalCost = costs.reduce((a, b) => a + b, 0);
    if (entry.total_cost !== undefined) {
      assertConfig(entry.total_cost === totalCost, where + '.total_cost must equal sum of costs');
    }
    const perLevelEffects = entry.effect_per_level !== undefined ? normalizeEffects(entry.effect_per_level, where + '.effect_per_level') : null;
    let levels: UpgradeLevelDef[] = [];
    if (entry.levels !== undefined) {
      assertConfig(Array.isArray(entry.levels), where + '.levels must be an array');
      assertConfig(entry.levels.length === maxLevel, where + '.levels length must equal max_level');
      const levelsRaw = entry.levels as unknown[];
      if (perLevelEffects !== null) assertPerLevelMatchesLevels(perLevelEffects, levelsRaw, where);
      const previousTotals: Record<string, number> = {};
      for (let i = 0; i < levelsRaw.length; i += 1) {
        const lvl = levelsRaw[i];
        const lw = where + '.levels[' + i + ']';
        assertConfig(isPlainObject(lvl), lw + ' must be an object');
        const levelNo = typeof lvl.level === 'number' ? lvl.level : i + 1;
        assertConfig(levelNo === i + 1, lw + '.level must be ' + (i + 1));
        if (lvl.cost !== undefined) {
          assertConfig(lvl.cost === costs[i], lw + '.cost must match costs[' + i + ']');
        }
        const effRaw = lvl.effects !== undefined ? lvl.effects : lvl.effect;
        assertConfig(effRaw !== undefined, lw + ' has no effects');
        const effects = normalizeCumulativeLevelEffects(effRaw, lw + '.effects', previousTotals);
        assertConfig(effects.length > 0, lw + ' effects must not be empty');
        levels.push({ level: i + 1, cost: costs[i], effects });
      }
    } else {
      assertConfig(perLevelEffects !== null && perLevelEffects.length > 0, where + ' requires levels or effect_per_level');
      for (let i = 0; i < costs.length; i += 1) {
        const effects: UpgradeEffectDef[] = [];
        for (let j = 0; j < (perLevelEffects as UpgradeEffectDef[]).length; j += 1) {
          const e = (perLevelEffects as UpgradeEffectDef[])[j];
          effects.push({ attribute: e.attribute, operation: e.operation, value: e.value, delta: e.delta });
        }
        levels.push({ level: i + 1, cost: costs[i], effects });
      }
    }
    const attributes: AttrKey[] = [];
    for (let li = 0; li < levels.length; li += 1) {
      for (let ei = 0; ei < levels[li].effects.length; ei += 1) {
        const attribute = levels[li].effects[ei].attribute;
        if (attributes.indexOf(attribute) === -1) attributes.push(attribute);
      }
    }
    const inferredTierToggle = attributes.indexOf('ATTR_CURSE') !== -1;
    const perTierToggle = readBool(entry, ['per_tier_toggle', 'supports_tier_toggle', 'tier_toggle', 'perTierToggle'], inferredTierToggle);
    const refundable = readBool(entry, ['refundable'], true);
    const togglable = readBool(entry, ['toggleable', 'togglable', 'can_toggle'], true);
    upgrades.push({
      id,
      nameKey: readString(entry, ['name_key', 'nameKey'], id),
      descriptionKey: readString(entry, ['description_key', 'descriptionKey', 'desc_key'], id + '_DESC'),
      maxLevel,
      costs,
      totalCost,
      levels,
      refundable,
      togglable,
      perTierToggle,
      attributes,
    });
  });
  const byId: Record<string, UpgradeDef> = {};
  for (const def of upgrades) byId[def.id] = def;
  return { schemaVersion, upgrades, byId };
}

export function getUpgradeDef(config: UpgradesConfig, upgradeId: string): UpgradeDef | undefined {
  return Object.prototype.hasOwnProperty.call(config.byId, upgradeId) ? config.byId[upgradeId] : undefined;
}

/** Fresh state: every upgrade at level 0, disabled, with no tier flags. */
export function createInitialUpgradesState(config: UpgradesConfig): UpgradesState {
  const state: UpgradesState = {};
  for (const def of config.upgrades) state[def.id] = { level: 0, enabled: false, tierEnabled: [] };
  return state;
}

function sanitizeEntry(def: UpgradeDef, raw: unknown): UpgradeStateEntry {
  if (!isPlainObject(raw)) return { level: 0, enabled: false, tierEnabled: [] };
  const rawLevel = typeof raw.level === 'number' && Number.isFinite(raw.level) ? Math.floor(raw.level) : 0;
  const level = Math.max(0, Math.min(def.maxLevel, rawLevel));
  if (level === 0) return { level: 0, enabled: false, tierEnabled: [] };
  const enabled = typeof raw.enabled === 'boolean' ? raw.enabled : true;
  const rawTiers = raw.tierEnabled ?? raw.tier_enabled;
  const tierEnabled: boolean[] = [];
  if (def.perTierToggle && Array.isArray(rawTiers)) {
    for (let i = 0; i < level; i += 1) tierEnabled.push(rawTiers[i] !== false);
  } else if (def.perTierToggle) {
    for (let i = 0; i < level; i += 1) tierEnabled.push(true);
  }
  return { level, enabled, tierEnabled };
}

function entryOf(state: UpgradesState | undefined | null, def: UpgradeDef): UpgradeStateEntry {
  if (!state) return { level: 0, enabled: false, tierEnabled: def.perTierToggle ? [] : [] };
  const raw = Object.prototype.hasOwnProperty.call(state, def.id) ? state[def.id] : undefined;
  return sanitizeEntry(def, raw);
}

function withEntry(state: UpgradesState, config: UpgradesConfig, def: UpgradeDef, entry: UpgradeStateEntry): UpgradesState {
  const next: UpgradesState = {};
  for (const d of config.upgrades) {
    next[d.id] = d.id === def.id ? entry : entryOf(state, d);
  }
  // Preserve unknown ids untouched (forward-compatible with removed/added content).
  for (const key of Object.keys(state)) {
    if (!Object.prototype.hasOwnProperty.call(next, key)) next[key] = state[key];
  }
  return next;
}

/** Price of buying tier `level` (1-based): base price x level. */
export function getUpgradeLevelCost(def: UpgradeDef, level: number): number {
  assertConfig(Number.isInteger(level) && level >= 1 && level <= def.maxLevel, 'upgrade level out of range');
  return def.costs[level - 1];
}

export function getUpgradeNextCost(state: UpgradesState, config: UpgradesConfig, upgradeId: string): number | null {
  const def = getUpgradeDef(config, upgradeId);
  if (!def) return null;
  const entry = entryOf(state, def);
  if (entry.level >= def.maxLevel) return null;
  return def.costs[entry.level];
}

/** Gold spent on the currently owned tiers (the exact refundable amount). */
export function getUpgradeInvested(state: UpgradesState, config: UpgradesConfig, upgradeId: string): number {
  const def = getUpgradeDef(config, upgradeId);
  if (!def) return 0;
  const entry = entryOf(state, def);
  let sum = 0;
  for (let i = 0; i < entry.level; i += 1) sum += def.costs[i];
  return sum;
}

export interface BuyUpgradeResult {
  state: UpgradesState;
  cost: number;
  level: number;
}
/** Buy the next tier without touching gold (see buyUpgradeWithGold / progression). */
export function buyUpgrade(
  state: UpgradesState,
  config: UpgradesConfig,
  upgradeId: string,
): MetaResult<BuyUpgradeResult> {
  const def = getUpgradeDef(config, upgradeId);
  if (!def) return fail('INVALID_ID', 'unknown upgrade ' + upgradeId);
  const entry = entryOf(state, def);
  if (entry.level >= def.maxLevel) return fail('ALREADY_MAX_LEVEL', upgradeId + ' is already at max level');
  const cost = def.costs[entry.level];
  const level = entry.level + 1;
  const tierEnabled = def.perTierToggle
    ? expandTierFlags(level, entry.tierEnabled)
    : [];
  const nextEntry: UpgradeStateEntry = { level, enabled: true, tierEnabled };
  return { ok: true, state: withEntry(state, config, def, nextEntry), cost, level };
}

export interface BuyUpgradeWithGoldResult extends BuyUpgradeResult {
  gold: number;
}
export function buyUpgradeWithGold(
  state: UpgradesState,
  gold: number,
  config: UpgradesConfig,
  upgradeId: string,
): MetaResult<BuyUpgradeWithGoldResult> {
  const def = getUpgradeDef(config, upgradeId);
  if (!def) return fail('INVALID_ID', 'unknown upgrade ' + upgradeId);
  const entry = entryOf(state, def);
  if (entry.level >= def.maxLevel) return fail('ALREADY_MAX_LEVEL', upgradeId + ' is already at max level');
  const cost = def.costs[entry.level];
  if (!Number.isFinite(gold) || gold < cost) return fail('INSUFFICIENT_GOLD', 'need ' + cost + ' gold, have ' + gold);
  const res = buyUpgrade(state, config, upgradeId);
  if (!res.ok) return res;
  return { ok: true, state: res.state, cost, level: res.level, gold: gold - cost };
}

export interface RefundUpgradeResult {
  state: UpgradesState;
  refund: number;
  previousLevel: number;
}
/** Full 100% refund: level -> 0, enabled -> false, tier flags cleared. */
export function refundUpgrade(
  state: UpgradesState,
  config: UpgradesConfig,
  upgradeId: string,
): MetaResult<RefundUpgradeResult> {
  const def = getUpgradeDef(config, upgradeId);
  if (!def) return fail('INVALID_ID', 'unknown upgrade ' + upgradeId);
  const entry = entryOf(state, def);
  if (!def.refundable) return fail('NOT_ELIGIBLE', upgradeId + ' is not refundable');
  if (entry.level <= 0) return { ok: true, state: withEntry(state, config, def, { level: 0, enabled: false, tierEnabled: [] }), refund: 0, previousLevel: 0 };
  let refund = 0;
  for (let i = 0; i < entry.level; i += 1) refund += def.costs[i];
  return {
    ok: true,
    state: withEntry(state, config, def, { level: 0, enabled: false, tierEnabled: [] }),
    refund,
    previousLevel: entry.level,
  };
}

export function setUpgradeEnabled(
  state: UpgradesState,
  config: UpgradesConfig,
  upgradeId: string,
  enabled: boolean,
): MetaResult<{ state: UpgradesState }> {
  const def = getUpgradeDef(config, upgradeId);
  if (!def) return fail('INVALID_ID', 'unknown upgrade ' + upgradeId);
  if (!def.togglable) return fail('NOT_ELIGIBLE', upgradeId + ' cannot be toggled');
  const entry = entryOf(state, def);
  if (entry.level <= 0) return fail('INVALID_LEVEL', upgradeId + ' has no purchased level to toggle');
  const next: UpgradeStateEntry = {
    level: entry.level,
    enabled,
    tierEnabled: def.perTierToggle ? expandTierFlags(entry.level, entry.tierEnabled) : [],
  };
  return { ok: true, state: withEntry(state, config, def, next) };
}

/** Toggle one purchased tier of a per-tier-toggle upgrade (U12: 1..5). */
export function setUpgradeTierEnabled(
  state: UpgradesState,
  config: UpgradesConfig,
  upgradeId: string,
  tier: number,
  enabled: boolean,
): MetaResult<{ state: UpgradesState }> {
  const def = getUpgradeDef(config, upgradeId);
  if (!def) return fail('INVALID_ID', 'unknown upgrade ' + upgradeId);
  if (!def.togglable) return fail('NOT_ELIGIBLE', upgradeId + ' cannot be toggled');
  if (!def.perTierToggle) return fail('NOT_ELIGIBLE', upgradeId + ' does not support per-tier toggles');
  const entry = entryOf(state, def);
  if (!Number.isInteger(tier) || tier < 1 || tier > entry.level) {
    return fail('TIER_NOT_PURCHASED', upgradeId + ' tier ' + tier + ' is not purchased');
  }
  const tierEnabled = expandTierFlags(entry.level, entry.tierEnabled);
  tierEnabled[tier - 1] = enabled;
  return {
    ok: true,
    state: withEntry(state, config, def, { level: entry.level, enabled: entry.enabled, tierEnabled }),
  };
}

/** Whether tier (1-based) of this upgrade currently contributes. */
export function isUpgradeTierActive(entry: UpgradeStateEntry, def: UpgradeDef, tier: number): boolean {
  if (!entry.enabled || tier < 1 || tier > entry.level) return false;
  if (!def.perTierToggle) return true;
  return entry.tierEnabled[tier - 1] !== false;
}

/** Number of active tiers: master switch off => 0; for U12-style upgrades only enabled tiers count. */
export function getEffectiveUpgradeLevel(state: UpgradesState, config: UpgradesConfig, upgradeId: string): number {
  const def = getUpgradeDef(config, upgradeId);
  if (!def) return 0;
  const entry = entryOf(state, def);
  let count = 0;
  for (let tier = 1; tier <= entry.level; tier += 1) {
    if (isUpgradeTierActive(entry, def, tier)) count += 1;
  }
  return count;
}

/** Effective levels for every configured upgrade (disabled/off tiers contribute 0). */
export function getEffectiveUpgradeLevels(state: UpgradesState, config: UpgradesConfig): Record<string, number> {
  const out: Record<string, number> = {};
  for (const def of config.upgrades) out[def.id] = getEffectiveUpgradeLevel(state, config, def.id);
  return out;
}

/** Sum of docs/02 §7.2 effects of enabled tiers, as deltas from zero baseline. */
export function getUpgradeAttributeBonuses(state: UpgradesState, config: UpgradesConfig): AttrMap {
  const bonuses = {} as AttrMap;
  for (const key of ATTR_KEYS) bonuses[key] = 0;
  for (const def of config.upgrades) {
    const entry = entryOf(state, def);
    for (let tier = 1; tier <= entry.level; tier += 1) {
      if (!isUpgradeTierActive(entry, def, tier)) continue;
      for (const effect of def.levels[tier - 1].effects) {
        bonuses[effect.attribute] += effect.delta;
      }
    }
  }
  return bonuses;
}

/** Add upgrade deltas onto a hero/base attribute snapshot and clamp to docs/02 limits. */
export function applyUpgradeBonuses(base: Partial<AttrMap>, bonuses: Partial<AttrMap>): AttrMap {
  const defaults = createBaseAttributes();
  const out = {} as AttrMap;
  for (const key of ATTR_KEYS) {
    const b = base[key] !== undefined ? (base[key] as number) : defaults[key];
    const bonus = bonuses[key] !== undefined ? (bonuses[key] as number) : 0;
    out[key] = clampAttribute(key, b + bonus);
  }
  return out;
}

export interface HeroBaseAttributesConfig {
  initialAttributes: Partial<AttrMap>;
}

/**
 * Attribute snapshot at stage entry: hero base (already merged hero traits per
 * docs/02 §7.3) + enabled permanent upgrades, clamped. Upgrades are only read
 * here (inter-run buy, stage-entry snapshot).
 */
export function computeHeroStartingAttributes(
  heroBase: Partial<AttrMap>,
  upgradesState: UpgradesState,
  upgradesConfig: UpgradesConfig,
): AttrMap {
  return applyUpgradeBonuses(heroBase, getUpgradeAttributeBonuses(upgradesState, upgradesConfig));
}

/** docs/02 §1.2/§7.2 curse conversion (only ATTR_CURSE above 100 contributes). */
export function getCurseEffects(curseAttribute: number): CurseEffects {
  const clamped = Math.max(100, Math.min(150, Number.isFinite(curseAttribute) ? curseAttribute : 100));
  const steps = (clamped - 100) / 10;
  return {
    curse: clamped,
    steps,
    enemyHpMultiplier: 1 + 0.1 * steps,
    enemySpawnMultiplier: 1 + 0.1 * steps,
    enemyMoveMultiplier: 1 + 0.05 * steps,
    playerXpMultiplier: 1 + 0.1 * steps,
    playerGoldMultiplier: 1 + 0.1 * steps,
  };
}

function expandTierFlags(level: number, existing: readonly boolean[]): boolean[] {
  const out: boolean[] = [];
  for (let i = 0; i < level; i += 1) out.push(i < existing.length ? existing[i] !== false : true);
  return out;
}

/** Account-persisted upgrade entry (shape kept structural to avoid module coupling). */
export interface AccountUpgradeEntryLike {
  level: number;
  enabled: boolean;
  paid?: number;
  tierEnabled?: Record<string, boolean> | boolean[];
}

/** Convert account snapshot upgrades (tierEnabled keyed by '1'..'N') to pure meta state. */
export function upgradesStateFromAccount(
  accountUpgrades: Readonly<Record<string, AccountUpgradeEntryLike>> | undefined | null,
  config: UpgradesConfig,
): UpgradesState {
  const out = createInitialUpgradesState(config);
  if (!accountUpgrades) return out;
  for (let di = 0; di < config.upgrades.length; di += 1) {
    const def = config.upgrades[di];
    if (!Object.prototype.hasOwnProperty.call(accountUpgrades, def.id)) continue;
    const raw = accountUpgrades[def.id];
    if (!raw || typeof raw.level !== 'number') continue;
    let level = Math.floor(raw.level);
    if (!Number.isFinite(level) || level < 0) level = 0;
    if (level > def.maxLevel) level = def.maxLevel;
    if (level === 0) continue;
    const tierEnabled: boolean[] = [];
    if (def.perTierToggle) {
      const flags = raw.tierEnabled;
      for (let t = 1; t <= level; t += 1) {
        let on = true;
        if (Array.isArray(flags)) on = flags[t - 1] !== false;
        else if (flags && typeof flags === 'object') on = flags[String(t)] !== false;
        tierEnabled.push(on);
      }
    }
    out[def.id] = { level, enabled: raw.enabled === true, tierEnabled };
  }
  return out;
}

export type UpgradeMetaResult<T> = MetaResult<T>;
