/**
 * Pure meta-runtime assembly: parses upgrades/achievements/progression/heroes
 * once and exposes read-only helpers plus account commands for settlement and
 * ad entitlements. It never persists state; AccountReducer is authoritative.
 */
import type { AccountCommand, AchievementUnlock, RewardBundle } from '../account/commands';
import type { AccountPolicyInput } from '../account/policy';
import type { AccountDefaults, AccountSnapshot, AdKind, SettlementOutcome } from '../account/types';
import { checkAdEligibility, isPlainObject as isAccountObject, isSafeId as isAccountSafeId, isValidLocalDate, type AdEligibility } from '../account/ad-rules';
import {
  applyAchievementEvent as applyAchievementRule,
  cloneRunAchievementState,
  collectAchievementUnlocks,
  createRunAchievementState,
  getVisibleNextGoalAchievements,
  listPublicAchievementViews,
  parseAchievementsConfig,
  toAchievementUnlock,
  toRewardBundle,
  type AchievementDef,
  type AchievementEvaluation,
  type AchievementEvent,
  type AchievementReward,
  type AchievementsConfig,
  type PublicAchievementView,
  type RunAchievementState,
} from './achievements';
import { planAdRedemption as buildAdRedemptionCommand, planMetaAdRedemption, reduceAdAttemptResult as reduceAdAttemptResultRule, type AdRedemptionCommand, type AdRedemptionPlan } from './ads';
import { buildAccountPolicyInput, computeRunResourceCaps, getAccountDefaults, isHeroNaturallyQualified, parseHeroesMetaConfig, parseProgressionConfig, type HeroesMetaConfig, type ProgressionMetaConfig } from './progression';
import { fail, isPlainObject, type AttrKey, type AttrMap, type MetaResult, type ResourceCaps } from './types';
import { computeHeroStartingAttributes, parseUpgradesConfig, upgradesStateFromAccount, type UpgradesConfig, type UpgradesState } from './upgrades';

export interface MetaRuntimeInput {
  upgrades: unknown;
  achievements: unknown;
  progression: unknown;
  heroes: unknown;
}

export interface RunInitResources {
  /** Fresh per-run resource counters to copy into the run state (unaffected by upgrades). */
  resources: ResourceCaps;
  /** Hard caps derived from already-unlocked achievements A09/A24. */
  resourceCaps: ResourceCaps;
}

export interface RuntimeAchievementContext {
  account: Readonly<AccountSnapshot>;
  unlockedAt: number;
}

export interface RuntimeAchievementEvaluation extends AchievementEvaluation {
  /** UNLOCK_ACHIEVEMENTS payload entries for newlyUnlocked at context.unlockedAt. */
  unlocks: AchievementUnlock[];
}

export type SettlementRewardCategory = 'title' | 'appearance' | 'resource' | 'unlock';

export interface SettlementNewUnlock {
  achievementId: string;
  nameKey: string;
  titleKey: string;
  category: SettlementRewardCategory;
  title: boolean;
  appearance: string[];
  resourceCapsBonus: ResourceCaps;
  unlocks: AchievementReward['unlocks'];
  numericGold: number;
  numericAttributes: Partial<Record<AttrKey, number>>;
  /** Full reward facts for settlement/result UI. */
  reward: AchievementReward;
  /** Account reducer reward bundle (weapons/passives/stages/titles/cosmetics). */
  rewards: RewardBundle;
}

export interface SettlementInput {
  resultId: string;
  outcome: SettlementOutcome;
  stageId: string;
  heroId: string;
  /** Gold earned in this run (whole integer, as shown in the result summary). */
  earnedGold: number;
  /** Wall-clock timestamp used for newly unlocked achievement records. */
  unlockedAt: number;
  runState: RunAchievementState;
  account: Readonly<AccountSnapshot>;
  /** Optional earlier same-run unlocks to include in the result summary's newUnlocks. */
  alreadyUnlockedThisRunIds?: readonly string[];
  /** Final HP/max HP for clear-only conditions (e.g. A11/A20). */
  hp?: number;
  maxHp?: number;
  /** Set true when earnedGold was already credited outside SETTLE_RUN; emits gold 0. */
  goldAlreadyCredited?: boolean;
}

export interface SettlementSuccess {
  duplicate: boolean;
  resultId: string;
  outcome: SettlementOutcome;
  stageId: string;
  heroId: string;
  /** Earned gold from the original run; on replay, stored settlement gold. */
  earnedGold: number;
  /** Gold credited by this call's SETTLE_RUN command (0 on replay/already credited). */
  creditedGold: number;
  /** Only achievements newly unlocked at this settlement step. */
  newlyUnlockedIds: string[];
  /** All achievements newly unlocked during this run (earlier hooks + settlement), ascending by ID. */
  newUnlocks: SettlementNewUnlock[];
  /** Apply atomically in order; empty on duplicate resultId. */
  commands: AccountCommand[];
}

export type SettlementResult = MetaResult<SettlementSuccess>;

export interface MetaRunTracker {
  readonly runId: string;
  readonly stageId: string;
  readonly heroId: string;
  /** Returns a defensive copy of the current pure run facts. */
  state(): RunAchievementState;
  /** Apply one gameplay event; the returned evaluation is also kept as the tracker state. */
  apply(event: AchievementEvent, context: RuntimeAchievementContext): RuntimeAchievementEvaluation;
  /** Re-evaluate all conditions without a new event (e.g. after restoring run facts). */
  collect(context: RuntimeAchievementContext): RuntimeAchievementEvaluation;
  /** Settle using this tracker's ids and current run state; resultId defaults to runId. */
  settle(input: TrackerSettlementInput): SettlementResult;
}

export interface TrackerSettlementInput {
  resultId?: string;
  outcome: SettlementOutcome;
  earnedGold: number;
  unlockedAt: number;
  account: Readonly<AccountSnapshot>;
  alreadyUnlockedThisRunIds?: readonly string[];
  hp?: number;
  maxHp?: number;
  goldAlreadyCredited?: boolean;
}

export interface MetaRuntime {
  readonly upgrades: UpgradesConfig;
  readonly achievements: AchievementsConfig;
  readonly progression: ProgressionMetaConfig;
  readonly heroes: HeroesMetaConfig;
  /** Fresh AccountPolicyInput for AccountService/reducer construction. */
  accountPolicy(): AccountPolicyInput;
  accountDefaults(): AccountDefaults;
  upgradeStateFrom(snapshot: Readonly<AccountSnapshot>): UpgradesState;
  /** Achievement-derived per-run resource caps (RES_REROLL/RES_SKIP/RES_BANISH, 0..2). */
  resourceCapsFor(snapshot: Readonly<AccountSnapshot>): ResourceCaps;
  /** Initial per-run resource counters (fresh objects) and caps. */
  runInitResources(snapshot: Readonly<AccountSnapshot>): RunInitResources;
  /** Hero base from progression + enabled permanent upgrade bonuses, clamped. */
  startingAttributesFor(snapshot: Readonly<AccountSnapshot>, heroId: string): AttrMap;
  /** Owned, naturally qualified (achievement/default) or ad-granted enabled hero. */
  isHeroQualified(snapshot: Readonly<AccountSnapshot>, heroId: string): boolean;
  /** Static config eligibility lists for AD02/AD03 targets (not ownership). */
  isAdWeaponEligible(weaponId: string): boolean;
  isAdHeroEligible(heroId: string): boolean;
  /** Account-level ad eligibility (pre-ad offer check); never mutates. */
  adOffer(snapshot: Readonly<AccountSnapshot>, adKind: AdKind, targetId: string | null, localDate?: string): AdEligibility;
  /** Static request validation -> REDEEM_AD_REWARD command (does not prove eligibility). */
  planAdRedemption(request: unknown): MetaResult<AdRedemptionCommand>;
  /** Completed callback claim: idempotent replay or eligibility-checked REDEEM command only. */
  planAdRedemptionFor(snapshot: Readonly<AccountSnapshot>, request: unknown): MetaResult<AdRedemptionPlan>;
  /** Only a completed callback for the same attempt yields a plan; cancel/fail/stale yields none. */
  reduceAdAttemptResult(snapshot: Readonly<AccountSnapshot>, request: unknown, result: unknown): MetaResult<AdRedemptionPlan>;
  applyAchievementEvent(state: RunAchievementState, event: AchievementEvent, context: RuntimeAchievementContext): RuntimeAchievementEvaluation;
  getPublicAchievements(snapshot: Readonly<AccountSnapshot>): PublicAchievementView[];
  getVisibleNextGoals(snapshot: Readonly<AccountSnapshot>): AchievementDef[];
  settleRun(input: SettlementInput): SettlementResult;
  createRunTracker(input: { runId: string; stageId: string; heroId: string }): MetaRunTracker;
}

function copyResourceCaps(source: ResourceCaps): ResourceCaps {
  return { RES_REROLL: source.RES_REROLL, RES_SKIP: source.RES_SKIP, RES_BANISH: source.RES_BANISH };
}

function copyReward(reward: AchievementReward): AchievementReward {
  const numericAttributes: Partial<Record<AttrKey, number>> = {};
  const keys = Object.keys(reward.numericAttributes) as AttrKey[];
  for (let i = 0; i < keys.length; i += 1) {
    const value = reward.numericAttributes[keys[i]];
    if (typeof value === 'number') numericAttributes[keys[i]] = value;
  }
  return {
    title: reward.title,
    appearance: reward.appearance.slice(),
    unlocks: {
      stages: reward.unlocks.stages.slice(),
      sharedWeapons: reward.unlocks.sharedWeapons.slice(),
      passives: reward.unlocks.passives.slice(),
      heroEligibility: reward.unlocks.heroEligibility.slice(),
    },
    resourceCapsBonus: copyResourceCaps(reward.resourceCapsBonus),
    numericGold: reward.numericGold,
    numericAttributes,
  };
}

function hasNonEmpty(list: readonly string[]): boolean {
  return list.length > 0;
}

function settlementCategory(reward: AchievementReward): SettlementRewardCategory {
  if (hasNonEmpty(reward.appearance)) return 'appearance';
  const bonus = reward.resourceCapsBonus;
  if (bonus.RES_REROLL > 0 || bonus.RES_SKIP > 0 || bonus.RES_BANISH > 0) return 'resource';
  const unlocks = reward.unlocks;
  if (hasNonEmpty(unlocks.stages) || hasNonEmpty(unlocks.sharedWeapons) || hasNonEmpty(unlocks.passives) || hasNonEmpty(unlocks.heroEligibility)) return 'unlock';
  return 'title';
}

function toSettlementNewUnlock(def: AchievementDef): SettlementNewUnlock {
  const reward = copyReward(def.reward);
  return {
    achievementId: def.id,
    nameKey: def.nameKey,
    titleKey: def.titleKey,
    category: settlementCategory(reward),
    title: reward.title,
    appearance: reward.appearance.slice(),
    resourceCapsBonus: copyResourceCaps(reward.resourceCapsBonus),
    unlocks: {
      stages: reward.unlocks.stages.slice(),
      sharedWeapons: reward.unlocks.sharedWeapons.slice(),
      passives: reward.unlocks.passives.slice(),
      heroEligibility: reward.unlocks.heroEligibility.slice(),
    },
    numericGold: reward.numericGold,
    numericAttributes: copyReward(reward).numericAttributes,
    reward: copyReward(reward),
    rewards: toRewardBundle(def),
  };
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isOutcome(value: unknown): value is SettlementOutcome {
  return value === 'clear' || value === 'failed' || value === 'abandoned';
}

function hasOwn(target: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(target, key);
}

function includesString(list: readonly string[], value: string): boolean {
  return list.indexOf(value) !== -1;
}

interface NormalizedSettlement {
  resultId: string;
  outcome: SettlementOutcome;
  stageId: string;
  heroId: string;
  earnedGold: number;
  unlockedAt: number;
  runState: RunAchievementState;
  account: Readonly<AccountSnapshot>;
  alreadyIds: string[];
  hp: number | undefined;
  maxHp: number | undefined;
  goldAlreadyCredited: boolean;
}

function normalizeSettlementInput(input: unknown): MetaResult<NormalizedSettlement> {
  if (!isPlainObject(input)) return fail('INVALID_REQUEST', 'Settlement input must be an object.');
  const resultId = input.resultId;
  const outcome = input.outcome;
  const stageId = input.stageId;
  const heroId = input.heroId;
  if (!isAccountSafeId(resultId)) return fail('INVALID_ID', 'Settlement resultId must be a safe id.');
  if (!isAccountSafeId(stageId)) return fail('INVALID_ID', 'Settlement stageId must be a safe id.');
  if (!isAccountSafeId(heroId)) return fail('INVALID_ID', 'Settlement heroId must be a safe id.');
  if (!isOutcome(outcome)) return fail('INVALID_REQUEST', 'Settlement outcome must be clear, failed or abandoned.');
  if (!isNonNegativeSafeInteger(input.earnedGold)) return fail('INVALID_REQUEST', 'Settlement earnedGold must be a non-negative integer.');
  if (!isNonNegativeFinite(input.unlockedAt)) return fail('INVALID_REQUEST', 'Settlement unlockedAt must be a non-negative finite number.');
  if (!isPlainObject(input.runState)) return fail('INVALID_REQUEST', 'Settlement runState must be an object.');
  if (!isPlainObject(input.account)) return fail('INVALID_REQUEST', 'Settlement account must be an object.');
  const accountObj = input.account as Record<string, unknown>;
  if (!isPlainObject(accountObj.achievements) || !isPlainObject(accountObj.settlements) || !isNonNegativeFinite(accountObj.totalGoldEarned)) {
    return fail('INVALID_REQUEST', 'Settlement account needs achievements, settlements and totalGoldEarned.');
  }
  let runState: RunAchievementState;
  try {
    runState = cloneRunAchievementState(input.runState as unknown as RunAchievementState);
  } catch (error) {
    return fail('INVALID_REQUEST', 'Settlement runState is malformed.');
  }
  let alreadyIds: string[] = [];
  if (input.alreadyUnlockedThisRunIds !== undefined) {
    if (!Array.isArray(input.alreadyUnlockedThisRunIds)) return fail('INVALID_REQUEST', 'alreadyUnlockedThisRunIds must be an array.');
    const sourceIds = input.alreadyUnlockedThisRunIds as unknown[];
    for (let i = 0; i < sourceIds.length; i += 1) {
      if (!isAccountSafeId(sourceIds[i])) return fail('INVALID_ID', 'alreadyUnlockedThisRunIds entries must be safe ids.');
      if (alreadyIds.indexOf(sourceIds[i] as string) === -1) alreadyIds.push(sourceIds[i] as string);
    }
  }
  let hp: number | undefined;
  if (input.hp !== undefined) {
    if (!isNonNegativeFinite(input.hp)) return fail('INVALID_REQUEST', 'Settlement hp must be a non-negative finite number.');
    hp = input.hp;
  }
  let maxHp: number | undefined;
  if (input.maxHp !== undefined) {
    if (!isNonNegativeFinite(input.maxHp) || input.maxHp <= 0) return fail('INVALID_REQUEST', 'Settlement maxHp must be a positive finite number.');
    maxHp = input.maxHp;
  }
  let goldAlreadyCredited = false;
  if (input.goldAlreadyCredited !== undefined) {
    if (typeof input.goldAlreadyCredited !== 'boolean') return fail('INVALID_REQUEST', 'goldAlreadyCredited must be a boolean.');
    goldAlreadyCredited = input.goldAlreadyCredited;
  }
  return {
    ok: true, resultId, outcome, stageId, heroId,
    earnedGold: input.earnedGold as number,
    unlockedAt: input.unlockedAt,
    runState,
    account: input.account as unknown as Readonly<AccountSnapshot>,
    alreadyIds, hp, maxHp, goldAlreadyCredited,
  };
}

export function createMetaRuntime(input: MetaRuntimeInput): MetaRuntime {
  if (!isPlainObject(input)) throw new TypeError('createMetaRuntime input must be an object.');
  const upgrades = parseUpgradesConfig(input.upgrades);
  const achievements = parseAchievementsConfig(input.achievements);
  const progression = parseProgressionConfig(input.progression);
  const heroes = parseHeroesMetaConfig(input.heroes);
  const configs = { upgrades, achievements, progression, heroes };

  function accountPolicy(): AccountPolicyInput {
    return buildAccountPolicyInput(configs);
  }

  function accountDefaults(): AccountDefaults {
    return getAccountDefaults(progression);
  }

  function upgradeStateFrom(snapshot: Readonly<AccountSnapshot>): UpgradesState {
    return upgradesStateFromAccount(snapshot.upgrades, upgrades);
  }

  function resourceCapsFor(snapshot: Readonly<AccountSnapshot>): ResourceCaps {
    if (!isAccountObject(snapshot) || !isAccountObject(snapshot.achievements)) throw new TypeError('resourceCapsFor requires an account snapshot.');
    return computeRunResourceCaps(Object.keys(snapshot.achievements), progression, achievements);
  }

  function runInitResources(snapshot: Readonly<AccountSnapshot>): RunInitResources {
    const caps = resourceCapsFor(snapshot);
    return { resources: copyResourceCaps(caps), resourceCaps: copyResourceCaps(caps) };
  }

  function startingAttributesFor(snapshot: Readonly<AccountSnapshot>, heroId: string): AttrMap {
    if (!hasOwn(progression.heroStartingAttributes, heroId)) throw new RangeError('Unknown hero for starting attributes: ' + heroId);
    return computeHeroStartingAttributes(progression.heroStartingAttributes[heroId], upgradeStateFrom(snapshot), upgrades);
  }

  function isHeroQualified(snapshot: Readonly<AccountSnapshot>, heroId: string): boolean {
    const def = heroes.byId[heroId];
    if (def === undefined || !def.enabled) return false;
    if (Array.isArray(snapshot.ownedHeroIds) && snapshot.ownedHeroIds.indexOf(heroId) !== -1) return true;
    if (isHeroNaturallyQualified(snapshot, heroId, heroes)) return true;
    return snapshot.ad !== undefined && snapshot.ad.grants !== undefined && Array.isArray(snapshot.ad.grants.heroes) && snapshot.ad.grants.heroes.indexOf(heroId) !== -1;
  }

  function isAdWeaponEligible(weaponId: string): boolean {
    return includesString(progression.ads.ad02AllowedWeapons, weaponId);
  }

  function isAdHeroEligible(heroId: string): boolean {
    return includesString(progression.ads.ad03AllowedHeroes, heroId);
  }

  function adOffer(snapshot: Readonly<AccountSnapshot>, adKind: AdKind, targetId: string | null, localDate?: string): AdEligibility {
    if (localDate !== undefined && !isValidLocalDate(localDate)) throw new RangeError('adOffer localDate must be a valid YYYY-MM-DD calendar date.');
    return checkAdEligibility(snapshot, adKind, targetId, accountPolicy(), localDate);
  }

  function planAdRedemption(request: unknown): MetaResult<AdRedemptionCommand> {
    return buildAdRedemptionCommand(request);
  }

  function planAdRedemptionFor(snapshot: Readonly<AccountSnapshot>, request: unknown): MetaResult<AdRedemptionPlan> {
    return planMetaAdRedemption(snapshot, request, accountPolicy());
  }

  function reduceAdAttemptResult(snapshot: Readonly<AccountSnapshot>, request: unknown, result: unknown): MetaResult<AdRedemptionPlan> {
    return reduceAdAttemptResultRule(snapshot, request, result, accountPolicy());
  }

  function assertRuntimeContext(context: RuntimeAchievementContext): void {
    if (!isPlainObject(context) || !isPlainObject(context.account) || !isPlainObject(context.account.achievements)) {
      throw new TypeError('Achievement context requires an account snapshot with achievements.');
    }
    if (!isNonNegativeFinite(context.unlockedAt)) throw new RangeError('Achievement context unlockedAt must be a non-negative finite number.');
  }

  function finishEvaluation(evaluation: AchievementEvaluation, unlockedAt: number): RuntimeAchievementEvaluation {
    const unlocks: AchievementUnlock[] = [];
    for (let i = 0; i < evaluation.newlyUnlocked.length; i += 1) {
      const def = evaluation.newlyUnlocked[i];
      unlocks.push(toAchievementUnlock(def, unlockedAt));
    }
    return {
      state: evaluation.state,
      newlyUnlockedIds: evaluation.newlyUnlockedIds.slice(),
      newlyUnlocked: evaluation.newlyUnlocked.slice(),
      unlocks,
    };
  }

  function applyAchievementEvent(state: RunAchievementState, event: AchievementEvent, context: RuntimeAchievementContext): RuntimeAchievementEvaluation {
    assertRuntimeContext(context);
    const evaluation = applyAchievementRule(state, event, { account: context.account }, achievements);
    return finishEvaluation(evaluation, context.unlockedAt);
  }

  function getPublicAchievements(snapshot: Readonly<AccountSnapshot>): PublicAchievementView[] {
    return listPublicAchievementViews(achievements, Object.keys(snapshot.achievements));
  }

  function getVisibleNextGoals(snapshot: Readonly<AccountSnapshot>): AchievementDef[] {
    return getVisibleNextGoalAchievements(achievements, Object.keys(snapshot.achievements));
  }

  function settleRun(rawInput: SettlementInput): SettlementResult {
    const normalized = normalizeSettlementInput(rawInput as unknown);
    if (!normalized.ok) return normalized;
    const n: NormalizedSettlement = normalized;
    const account = n.account;
    const settlements = account.settlements as unknown as Record<string, unknown>;
    if (hasOwn(settlements, n.resultId)) {
      const prior = settlements[n.resultId];
      if (!isPlainObject(prior) || !isOutcome(prior.outcome) || !isAccountSafeId(prior.stageId) || !isAccountSafeId(prior.heroId) || !isNonNegativeSafeInteger(prior.gold)) {
        return fail('INVALID_REQUEST', 'Stored settlement record is malformed.');
      }
      return {
        ok: true, duplicate: true, resultId: n.resultId,
        outcome: prior.outcome, stageId: prior.stageId, heroId: prior.heroId,
        earnedGold: prior.gold, creditedGold: 0,
        newlyUnlockedIds: [], newUnlocks: [], commands: [],
      };
    }
    let runState = n.runState;
    if (runState.stageId === null) runState.stageId = n.stageId;
    else if (runState.stageId !== n.stageId) return fail('INVALID_REQUEST', 'Settlement stageId does not match the run state.');
    if (n.outcome !== 'clear' && runState.cleared) {
      return fail('INVALID_REQUEST', 'A cleared run cannot settle as ' + n.outcome + '.');
    }
    const creditedGold = n.goldAlreadyCredited ? 0 : n.earnedGold;
    const projected: AccountSnapshot = Object.assign({}, account, { totalGoldEarned: account.totalGoldEarned + creditedGold }) as AccountSnapshot;
    let evaluation: AchievementEvaluation;
    if (n.outcome === 'clear') {
      const clearEvent: AchievementEvent = { kind: 'run_cleared', stageId: n.stageId };
      if (n.hp !== undefined) clearEvent.hp = n.hp;
      if (n.maxHp !== undefined) clearEvent.maxHp = n.maxHp;
      evaluation = applyAchievementRule(runState, clearEvent, { account: projected }, achievements);
    } else {
      evaluation = collectAchievementUnlocks(runState, { account: projected }, achievements);
    }
    const newlyUnlockedIds = evaluation.newlyUnlockedIds.slice().sort();
    const allRunIds: string[] = [];
    const seen: Record<string, boolean> = {};
    function addRunId(id: string): void {
      if (seen[id] === true) return;
      if (!hasOwn(achievements.byId, id)) return;
      seen[id] = true;
      allRunIds.push(id);
    }
    for (let i = 0; i < evaluation.state.unlockedIds.length; i += 1) addRunId(evaluation.state.unlockedIds[i]);
    for (let i = 0; i < n.alreadyIds.length; i += 1) addRunId(n.alreadyIds[i]);
    allRunIds.sort();
    const newUnlocks: SettlementNewUnlock[] = [];
    for (let i = 0; i < allRunIds.length; i += 1) newUnlocks.push(toSettlementNewUnlock(achievements.byId[allRunIds[i]]));
    const commands: AccountCommand[] = [];
    const settleCommand: AccountCommand = {
      type: 'SETTLE_RUN', resultId: n.resultId, outcome: n.outcome, stageId: n.stageId, heroId: n.heroId, gold: creditedGold,
    };
    commands.push(settleCommand);
    if (newlyUnlockedIds.length > 0) {
      const unlocks: AchievementUnlock[] = [];
      for (let i = 0; i < newlyUnlockedIds.length; i += 1) {
        const def = achievements.byId[newlyUnlockedIds[i]];
        unlocks.push(toAchievementUnlock(def, n.unlockedAt));
      }
      const unlockCommand: AccountCommand = { type: 'UNLOCK_ACHIEVEMENTS', resultId: n.resultId, unlocks };
      commands.push(unlockCommand);
    }
    return {
      ok: true, duplicate: false, resultId: n.resultId, outcome: n.outcome, stageId: n.stageId, heroId: n.heroId,
      earnedGold: n.earnedGold, creditedGold, newlyUnlockedIds, newUnlocks, commands,
    };
  }

  function createRunTracker(trackerInput: { runId: string; stageId: string; heroId: string }): MetaRunTracker {
    if (!isPlainObject(trackerInput)) throw new TypeError('createRunTracker input must be an object.');
    const runId = trackerInput.runId;
    const stageId = trackerInput.stageId;
    const heroId = trackerInput.heroId;
    if (!isAccountSafeId(runId) || !isAccountSafeId(stageId) || !isAccountSafeId(heroId)) throw new TypeError('createRunTracker requires safe runId, stageId and heroId.');
    let state = createRunAchievementState(stageId);
    function collect(context: RuntimeAchievementContext): RuntimeAchievementEvaluation {
      assertRuntimeContext(context);
      return finishEvaluation(collectAchievementUnlocks(state, { account: context.account }, achievements), context.unlockedAt);
    }
    return {
      runId, stageId, heroId,
      state: function (): RunAchievementState { return cloneRunAchievementState(state); },
      apply: function (event: AchievementEvent, context: RuntimeAchievementContext): RuntimeAchievementEvaluation {
        assertRuntimeContext(context);
        const evaluation = finishEvaluation(applyAchievementRule(state, event, { account: context.account }, achievements), context.unlockedAt);
        state = evaluation.state;
        return evaluation;
      },
      collect: function (context: RuntimeAchievementContext): RuntimeAchievementEvaluation {
        const evaluation = collect(context);
        state = evaluation.state;
        return evaluation;
      },
      settle: function (settlement: TrackerSettlementInput): SettlementResult {
        if (!isPlainObject(settlement)) return fail('INVALID_REQUEST', 'Tracker settlement input must be an object.');
        const request: SettlementInput = {
          resultId: settlement.resultId !== undefined ? settlement.resultId : runId,
          outcome: settlement.outcome, stageId, heroId, earnedGold: settlement.earnedGold,
          unlockedAt: settlement.unlockedAt, runState: cloneRunAchievementState(state), account: settlement.account,
        };
        if (settlement.alreadyUnlockedThisRunIds !== undefined) request.alreadyUnlockedThisRunIds = settlement.alreadyUnlockedThisRunIds;
        if (settlement.hp !== undefined) request.hp = settlement.hp;
        if (settlement.maxHp !== undefined) request.maxHp = settlement.maxHp;
        if (settlement.goldAlreadyCredited !== undefined) request.goldAlreadyCredited = settlement.goldAlreadyCredited;
        return settleRun(request);
      },
    };
  }

  return {
    upgrades, achievements, progression, heroes,
    accountPolicy, accountDefaults, upgradeStateFrom, resourceCapsFor, runInitResources,
    startingAttributesFor, isHeroQualified, isAdWeaponEligible, isAdHeroEligible, adOffer,
    planAdRedemption, planAdRedemptionFor, reduceAdAttemptResult,
    applyAchievementEvent, getPublicAchievements, getVisibleNextGoals, settleRun, createRunTracker,
  };
}
