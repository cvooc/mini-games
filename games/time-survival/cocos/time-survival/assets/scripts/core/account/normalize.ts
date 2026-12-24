/**
 * Defensive snapshot normalisation used after decoding/loading and migrations.
 * - Required core fields must be valid; invalid stored data fails validation
 *   instead of silently dropping receipts, ownership or currency.
 * - Optional/missing fields receive documented defaults (older minor shapes).
 * - Unknown fields are dropped by rebuilding the object from known fields.
 */
import { ACCOUNT_SCHEMA_VERSION, SEEN_KINDS, emptyAdState, emptySeenState } from './types';
import type {
  AccountSnapshot, AccountUpgradeState, AdReceipt, AdReward, AdState, AchievementRecord, LocalLoginState, SeenKind,
  SettingValue, SettlementOutcome, SettlementRecord, UnlockNotice,
} from './types';
import { isAdKind, isPlainObject, isSafeId, isValidLocalDate } from './ad-rules';

export interface SnapshotNormalizationOk {
  readonly ok: true;
  readonly snapshot: AccountSnapshot;
}
export interface SnapshotNormalizationFailure {
  readonly ok: false;
  readonly issue: string;
}
export type SnapshotNormalizationResult = SnapshotNormalizationOk | SnapshotNormalizationFailure;

class SnapshotIssue {
  constructor(readonly issue: string) {}
}

function invariant(condition: unknown, issue: string): asserts condition {
  if (!condition) throw new SnapshotIssue(issue);
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
function isFiniteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function readRequiredInt(value: unknown, issue: string): number {
  invariant(isNonNegativeInt(value), issue);
  return value;
}

function readIdList(raw: unknown, field: string): string[] {
  if (raw === undefined) return [];
  invariant(Array.isArray(raw), field + '_not_array');
  const items = raw as unknown[];
  const out: string[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const value = items[i];
    invariant(isSafeId(value), field + '_invalid_id');
    out.push(value);
  }
  return out;
}

function readNullableId(raw: unknown, issue: string): string | null {
  if (raw === undefined || raw === null) return null;
  invariant(isSafeId(raw), issue);
  return raw;
}

function readNullableText(raw: unknown, issue: string): string | null {
  if (raw === undefined || raw === null) return null;
  invariant(typeof raw === 'string', issue);
  return raw;
}

function isSettingValue(value: unknown): value is SettingValue {
  return typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value));
}

function normalizeUpgrade(id: string, raw: unknown): AccountUpgradeState {
  invariant(isPlainObject(raw), 'upgrade_' + id + '_not_object');
  const level = readRequiredInt(raw.level, 'upgrade_' + id + '_level');
  const paid = raw.paid === undefined ? 0 : readRequiredInt(raw.paid, 'upgrade_' + id + '_paid');
  let enabled: boolean;
  if (raw.enabled === undefined) enabled = level > 0;
  else {
    invariant(typeof raw.enabled === 'boolean', 'upgrade_' + id + '_enabled');
    enabled = raw.enabled;
  }
  const tierEnabled: Record<string, boolean> = {};
  if (raw.tierEnabled !== undefined) {
    invariant(isPlainObject(raw.tierEnabled), 'upgrade_' + id + '_tierEnabled');
    const tierKeys = Object.keys(raw.tierEnabled);
    for (let i = 0; i < tierKeys.length; i += 1) {
      const key = tierKeys[i];
      invariant(/^[1-9]\d*$/.test(key), 'upgrade_' + id + '_tier_key');
      const tierNumber = Number(key);
      invariant(Number.isSafeInteger(tierNumber) && tierNumber <= level, 'upgrade_' + id + '_tier_out_of_range');
      const flag = raw.tierEnabled[key];
      invariant(typeof flag === 'boolean', 'upgrade_' + id + '_tier_flag');
      tierEnabled[key] = flag;
    }
  }
  return { level, enabled, paid, tierEnabled };
}

function normalizeAdReward(raw: unknown): AdReward {
  invariant(isPlainObject(raw), 'ad_reward_not_object');
  const reward: AdReward = {};
  if (raw.gold !== undefined) reward.gold = readRequiredInt(raw.gold, 'ad_reward_gold');
  if (raw.weaponId !== undefined) {
    invariant(isSafeId(raw.weaponId), 'ad_reward_weaponId');
    reward.weaponId = raw.weaponId;
  }
  if (raw.heroId !== undefined) {
    invariant(isSafeId(raw.heroId), 'ad_reward_heroId');
    reward.heroId = raw.heroId;
  }
  if (raw.revive !== undefined) {
    invariant(typeof raw.revive === 'boolean', 'ad_reward_revive');
    reward.revive = raw.revive;
  }
  return reward;
}

function normalizeReceipt(key: string, raw: unknown): AdReceipt {
  invariant(isSafeId(key), 'receipt_invalid_key');
  invariant(isPlainObject(raw), 'receipt_' + key + '_not_object');
  invariant(raw.attemptId === key, 'receipt_key_mismatch');
  invariant(isAdKind(raw.adKind), 'receipt_' + key + '_adKind');
  const adKind = raw.adKind;
  const targetRaw = raw.targetId;
  let targetId: string | null = null;
  if (adKind === 'AD04') {
    invariant(targetRaw === null || targetRaw === undefined, 'receipt_' + key + '_targetId');
  } else {
    invariant(isSafeId(targetRaw), 'receipt_' + key + '_targetId');
    targetId = targetRaw;
  }
  invariant(isValidLocalDate(raw.localDate), 'receipt_' + key + '_localDate');
  invariant(isFiniteNonNegative(raw.at), 'receipt_' + key + '_at');
  const reward = normalizeAdReward(raw.reward);
  // Receipts are the idempotency authority: the reward must match the ad kind and target.
  if (adKind === 'AD01') {
    invariant(reward.revive === true && reward.gold === undefined && reward.weaponId === undefined && reward.heroId === undefined, 'receipt_' + key + '_reward_mismatch');
  } else if (adKind === 'AD02') {
    invariant(reward.weaponId === targetId && reward.gold === undefined && reward.heroId === undefined && reward.revive === undefined, 'receipt_' + key + '_reward_mismatch');
  } else if (adKind === 'AD03') {
    invariant(reward.heroId === targetId && reward.gold === undefined && reward.weaponId === undefined && reward.revive === undefined, 'receipt_' + key + '_reward_mismatch');
  } else {
    invariant(reward.gold !== undefined && reward.weaponId === undefined && reward.heroId === undefined && reward.revive === undefined, 'receipt_' + key + '_reward_mismatch');
  }
  return { attemptId: key, adKind, targetId, localDate: raw.localDate, at: raw.at, reward };
}

function normalizeAd(raw: unknown): AdState {
  if (raw === undefined) return emptyAdState();
  invariant(isPlainObject(raw), 'ad_not_object');
  let dailyDate: string | null = null;
  if (raw.dailyDate !== undefined && raw.dailyDate !== null) {
    invariant(isValidLocalDate(raw.dailyDate), 'ad_invalid_dailyDate');
    dailyDate = raw.dailyDate;
  }
  let dailySuccessCount = raw.dailySuccessCount === undefined ? 0 : readRequiredInt(raw.dailySuccessCount, 'ad_dailySuccessCount');
  if (dailyDate === null) dailySuccessCount = 0;
  const grants = { weapons: [] as string[], heroes: [] as string[] };
  if (raw.grants !== undefined) {
    invariant(isPlainObject(raw.grants), 'ad_grants_not_object');
    grants.weapons = readIdList(raw.grants.weapons, 'ad_grants_weapons');
    grants.heroes = readIdList(raw.grants.heroes, 'ad_grants_heroes');
  }
  const receipts: Record<string, AdReceipt> = {};
  if (raw.receipts !== undefined) {
    invariant(isPlainObject(raw.receipts), 'ad_receipts_not_object');
    const keys = Object.keys(raw.receipts);
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      receipts[key] = normalizeReceipt(key, raw.receipts[key]);
    }
  }
  return { dailyDate, dailySuccessCount, grants, receipts };
}

function normalizeLogin(raw: unknown): LocalLoginState {
  if (raw === undefined) return { state: 'local', displayName: null, avatarUrl: null };
  invariant(isPlainObject(raw), 'login_not_object');
  const stateRaw = raw.state === undefined ? 'local' : raw.state;
  invariant(stateRaw === 'local' || stateRaw === 'authorized', 'login_invalid_state');
  if (stateRaw === 'local') return { state: 'local', displayName: null, avatarUrl: null };
  return {
    state: 'authorized',
    displayName: readNullableText(raw.displayName, 'login_invalid_displayName'),
    avatarUrl: readNullableText(raw.avatarUrl, 'login_invalid_avatarUrl'),
  };
}

function normalizeOrThrow(raw: unknown): AccountSnapshot {
  invariant(isPlainObject(raw), 'snapshot_not_object');
  invariant(raw.schemaVersion === ACCOUNT_SCHEMA_VERSION, 'snapshot_schema_version_mismatch');
  const revision = readRequiredInt(raw.revision, 'invalid_revision');
  const lastMutationId = readNullableId(raw.lastMutationId, 'invalid_lastMutationId');
  const mutationLedger: Record<string, number> = {};
  if (raw.mutationLedger !== undefined) {
    invariant(isPlainObject(raw.mutationLedger), 'mutationLedger_not_object');
    const keys = Object.keys(raw.mutationLedger);
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      invariant(isSafeId(key), 'mutationLedger_invalid_key');
      const value = raw.mutationLedger[key];
      invariant(isNonNegativeInt(value), 'mutationLedger_invalid_value');
      mutationLedger[key] = value;
    }
  }
  const gold = readRequiredInt(raw.gold, 'invalid_gold');
  const totalGoldEarned = readRequiredInt(raw.totalGoldEarned, 'invalid_totalGoldEarned');
  const clears = readRequiredInt(raw.clears, 'invalid_clears');
  const lastStageId = readNullableId(raw.lastStageId, 'invalid_lastStageId');
  const lastHeroId = readNullableId(raw.lastHeroId, 'invalid_lastHeroId');
  const ownedHeroIds = readIdList(raw.ownedHeroIds, 'ownedHeroIds');
  const unlockedWeaponIds = readIdList(raw.unlockedWeaponIds, 'unlockedWeaponIds');
  const unlockedPassiveIds = readIdList(raw.unlockedPassiveIds, 'unlockedPassiveIds');
  const unlockedStageIds = readIdList(raw.unlockedStageIds, 'unlockedStageIds');
  const unlockedTitleIds = readIdList(raw.unlockedTitleIds, 'unlockedTitleIds');
  const unlockedCosmeticIds = readIdList(raw.unlockedCosmeticIds, 'unlockedCosmeticIds');
  const upgrades: Record<string, AccountUpgradeState> = {};
  if (raw.upgrades !== undefined) {
    invariant(isPlainObject(raw.upgrades), 'upgrades_not_object');
    const keys = Object.keys(raw.upgrades);
    for (let i = 0; i < keys.length; i += 1) {
      invariant(isSafeId(keys[i]), 'invalid_upgrade_id');
      upgrades[keys[i]] = normalizeUpgrade(keys[i], raw.upgrades[keys[i]]);
    }
  }
  const equippedTitleId = readNullableId(raw.equippedTitleId, 'invalid_equippedTitleId');
  const achievements: Record<string, AchievementRecord> = {};
  if (raw.achievements !== undefined) {
    invariant(isPlainObject(raw.achievements), 'achievements_not_object');
    const keys = Object.keys(raw.achievements);
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      invariant(isSafeId(key), 'invalid_achievement_id');
      const value = raw.achievements[key];
      invariant(isPlainObject(value), 'achievement_' + key + '_not_object');
      invariant(isFiniteNonNegative(value.unlockedAt), 'achievement_' + key + '_unlockedAt');
      achievements[key] = { unlockedAt: value.unlockedAt };
    }
  }
  const seen = emptySeenState();
  if (raw.seen !== undefined) {
    invariant(isPlainObject(raw.seen), 'seen_not_object');
    for (let i = 0; i < SEEN_KINDS.length; i += 1) {
      const kind: SeenKind = SEEN_KINDS[i];
      seen[kind] = readIdList(raw.seen[kind], 'seen_' + kind);
    }
  }
  const tutorialSeenIds = readIdList(raw.tutorialSeenIds, 'tutorialSeenIds');
  const settings: Record<string, SettingValue> = {};
  if (raw.settings !== undefined) {
    invariant(isPlainObject(raw.settings), 'settings_not_object');
    const keys = Object.keys(raw.settings);
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      invariant(isSafeId(key), 'invalid_setting_key');
      const value = raw.settings[key];
      invariant(isSettingValue(value), 'invalid_setting_value');
      settings[key] = value;
    }
  }
  const unlockNotices: UnlockNotice[] = [];
  if (raw.unlockNotices !== undefined) {
    invariant(Array.isArray(raw.unlockNotices), 'unlockNotices_not_array');
    const list = raw.unlockNotices as unknown[];
    for (let i = 0; i < list.length; i += 1) {
      const notice = list[i];
      invariant(isPlainObject(notice), 'unlockNotice_not_object');
      invariant(isSafeId(notice.noticeId), 'unlockNotice_invalid_noticeId');
      invariant(isSafeId(notice.kind), 'unlockNotice_invalid_kind');
      invariant(isSafeId(notice.refId), 'unlockNotice_invalid_refId');
      let acknowledged: boolean;
      if (notice.acknowledged === undefined) acknowledged = false;
      else {
        invariant(typeof notice.acknowledged === 'boolean', 'unlockNotice_invalid_acknowledged');
        acknowledged = notice.acknowledged;
      }
      unlockNotices.push({ noticeId: notice.noticeId, kind: notice.kind, refId: notice.refId, acknowledged });
    }
  }
  const login = normalizeLogin(raw.login);
  const ad = normalizeAd(raw.ad);
  const settlements: Record<string, SettlementRecord> = {};
  if (raw.settlements !== undefined) {
    invariant(isPlainObject(raw.settlements), 'settlements_not_object');
    const keys = Object.keys(raw.settlements);
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      invariant(isSafeId(key), 'invalid_settlement_id');
      const record = raw.settlements[key];
      invariant(isPlainObject(record), 'settlement_not_object');
      const outcome = record.outcome;
      invariant(outcome === 'clear' || outcome === 'failed' || outcome === 'abandoned', 'settlement_invalid_outcome');
      invariant(isSafeId(record.stageId) && isSafeId(record.heroId), 'settlement_invalid_ids');
      settlements[key] = {
        outcome: outcome as SettlementOutcome, stageId: record.stageId as string, heroId: record.heroId as string,
        gold: readRequiredInt(record.gold, 'settlement_invalid_gold'),
      };
    }
  }
  const rewardGrants = readIdList(raw.rewardGrants, 'rewardGrants');
  return {
    schemaVersion: ACCOUNT_SCHEMA_VERSION,
    revision,
    lastMutationId,
    mutationLedger,
    gold,
    totalGoldEarned,
    clears,
    lastStageId,
    lastHeroId,
    ownedHeroIds,
    unlockedWeaponIds,
    unlockedPassiveIds,
    unlockedStageIds,
    unlockedTitleIds,
    unlockedCosmeticIds,
    upgrades,
    equippedTitleId,
    achievements,
    seen,
    tutorialSeenIds,
    settings,
    unlockNotices,
    login,
    ad,
    settlements,
    rewardGrants,
  };
}

/** Validates/normalises a decoded snapshot. Never mutates the input. */
export function normalizeAccountSnapshot(raw: unknown): SnapshotNormalizationResult {
  try {
    return { ok: true, snapshot: normalizeOrThrow(raw) };
  } catch (error) {
    if (error instanceof SnapshotIssue) return { ok: false, issue: error.issue };
    return { ok: false, issue: 'validation_exception:' + (error instanceof Error ? error.message : String(error)) };
  }
}
