/**
 * Pure account reducer + commit application.
 * - applyAccountCommands: all-or-nothing batch over a cloned snapshot.
 * - applyCommitToSnapshot: revision check, idempotency ledger, then reducer.
 * Neither function mutates its inputs. docs/02 §7.5, 07 §4, 08 §5, 17 (decoupling).
 */
import { AD_KINDS, SEEN_KINDS, cloneAccountSnapshot, uniqueStrings } from './types';
import type {
  AccountSnapshot, AccountUpgradeState, AdKind, AdReceipt, AdReward, SeenKind, SettlementOutcome, SettingValue,
} from './types';
import { resolveAccountPolicy } from './policy';
import type { AccountPolicy, AccountPolicyInput } from './policy';
import { checkAdEligibility, hasOwn, isAdKind, isPlainObject, isSafeId, isValidLocalDate } from './ad-rules';
import type {
  AccountCommand, AccountErrorCode, AccountOutcome, ApplyCommandsResult, CommandRejection, CommitRequest,
  RewardBundle, UnlockedEntry,
} from './commands';

/** Idempotency ledger is bounded; old entries roll off, protected by revision checks. */
export const MUTATION_LEDGER_LIMIT = 64;

const REWARD_BUNDLE_KEYS = ['weaponIds', 'passiveIds', 'stageIds', 'titleIds', 'cosmeticIds'] as const;
const SETTLEMENT_OUTCOMES: readonly SettlementOutcome[] = ['clear', 'failed', 'abandoned'];

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
function isFiniteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isArrayProp(obj: unknown, key: string): boolean {
  return isPlainObject(obj) && Array.isArray(obj[key]);
}

/** Light structural gate so malformed snapshots fail closed instead of throwing midway. */
export function isUsableAccountSnapshot(value: unknown): value is AccountSnapshot {
  if (!isPlainObject(value)) return false;
  const s = value as Partial<AccountSnapshot>;
  if (typeof s.revision !== 'number' || !Number.isSafeInteger(s.revision) || s.revision < 0) return false;
  if (typeof s.gold !== 'number' || typeof s.totalGoldEarned !== 'number' || typeof s.clears !== 'number') return false;
  if (typeof s.schemaVersion !== 'number') return false;
  if (!Array.isArray(s.ownedHeroIds) || !Array.isArray(s.unlockedWeaponIds) || !Array.isArray(s.unlockedPassiveIds)) return false;
  if (!Array.isArray(s.unlockedStageIds) || !Array.isArray(s.unlockedTitleIds) || !Array.isArray(s.unlockedCosmeticIds)) return false;
  if (!isPlainObject(s.upgrades) || !isPlainObject(s.achievements) || !isPlainObject(s.settlements)) return false;
  if (!isPlainObject(s.mutationLedger) || !isPlainObject(s.settings)) return false;
  if (!Array.isArray(s.rewardGrants) || !Array.isArray(s.tutorialSeenIds) || !Array.isArray(s.unlockNotices)) return false;
  if (!isPlainObject(s.seen) || !isPlainObject(s.ad) || !isPlainObject(s.login)) return false;
  if (!isArrayProp(s.seen, 'weapons') || !isArrayProp(s.seen, 'passives') || !isArrayProp(s.seen, 'enemies')) return false;
  if (!isArrayProp(s.seen, 'mapObjects') || !isArrayProp(s.seen, 'skinVariants')) return false;
  if (!isPlainObject(s.ad.grants) || !isPlainObject(s.ad.receipts)) return false;
  if (!isArrayProp(s.ad.grants, 'weapons') || !isArrayProp(s.ad.grants, 'heroes')) return false;
  if (typeof s.ad.dailySuccessCount !== 'number') return false;
  return true;
}

function parseIdList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  for (let i = 0; i < value.length; i += 1) {
    if (!isSafeId(value[i])) return null;
  }
  return uniqueStrings(value as string[]);
}

function parseRewardBundle(raw: unknown): RewardBundle | null {
  if (!isPlainObject(raw)) return null;
  for (let i = 0; i < REWARD_BUNDLE_KEYS.length; i += 1) {
    const key = REWARD_BUNDLE_KEYS[i];
    const list = raw[key];
    if (list === undefined) continue;
    if (parseIdList(list) === null) return null;
  }
  return raw as RewardBundle;
}

function pushMissing(target: string[], ids: readonly string[] | undefined): string[] {
  const added: string[] = [];
  if (ids === undefined) return added;
  for (let i = 0; i < ids.length; i += 1) {
    const id = ids[i];
    if (target.indexOf(id) === -1) {
      target.push(id);
      added.push(id);
    }
  }
  return added;
}

function applyRewardBundle(work: AccountSnapshot, bundle: RewardBundle): UnlockedEntry[] {
  const unlocked: UnlockedEntry[] = [];
  const add = (kind: UnlockedEntry['kind'], ids: string[]): void => {
    for (let i = 0; i < ids.length; i += 1) unlocked.push({ kind, id: ids[i] });
  };
  add('weapon', pushMissing(work.unlockedWeaponIds, bundle.weaponIds));
  add('passive', pushMissing(work.unlockedPassiveIds, bundle.passiveIds));
  add('stage', pushMissing(work.unlockedStageIds, bundle.stageIds));
  add('title', pushMissing(work.unlockedTitleIds, bundle.titleIds));
  add('cosmetic', pushMissing(work.unlockedCosmeticIds, bundle.cosmeticIds));
  return unlocked;
}

function isValidSettingValue(value: unknown): value is SettingValue {
  return typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value));
}

/**
 * Applies a command batch atomically. On failure the original snapshot is
 * returned untouched together with the failing command index and error code.
 */
export function applyAccountCommands(
  snapshot: AccountSnapshot,
  commands: readonly AccountCommand[],
  policyInput?: AccountPolicyInput,
): ApplyCommandsResult {
  const policy: AccountPolicy = resolveAccountPolicy(policyInput);
  const input = snapshot;
  const reject = (index: number, code: AccountErrorCode, message: string): CommandRejection => ({
    ok: false, code, message, index, snapshot: input,
  });
  if (!isUsableAccountSnapshot(input)) return reject(-1, 'invalid_snapshot', 'Account snapshot is missing required fields.');
  if (!Array.isArray(commands)) return reject(-1, 'invalid_command', 'Commands must be an array.');
  let work: AccountSnapshot;
  try {
    work = cloneAccountSnapshot(input);
  } catch (_error) {
    return reject(-1, 'invalid_snapshot', 'Account snapshot is not serialisable.');
  }
  const outcomes: AccountOutcome[] = [];
  try {
    for (let index = 0; index < commands.length; index += 1) {
      const rawCommand: unknown = commands[index];
      if (!isPlainObject(rawCommand) || typeof rawCommand.type !== 'string') {
        return reject(index, 'invalid_command', 'Command must be an object with a string type.');
      }
      const command = rawCommand as AccountCommand;
      switch (command.type) {
        case 'GRANT_REWARDS': {
          if (!isSafeId(command.grantId)) return reject(index, 'invalid_id', 'GRANT_REWARDS requires a safe grantId.');
          const bundle = parseRewardBundle(command.rewards);
          if (bundle === null) return reject(index, 'invalid_command', 'GRANT_REWARDS requires a valid reward bundle.');
          if (work.rewardGrants.indexOf(command.grantId) !== -1) {
            outcomes.push({ type: 'rewards_granted', grantId: command.grantId, alreadyGranted: true, unlocked: [] });
            break;
          }
          work.rewardGrants.push(command.grantId);
          const unlocked = applyRewardBundle(work, bundle);
          outcomes.push({ type: 'rewards_granted', grantId: command.grantId, alreadyGranted: false, unlocked });
          break;
        }
        case 'UNLOCK_WEAPONS':
        case 'UNLOCK_PASSIVES':
        case 'UNLOCK_STAGES':
        case 'UNLOCK_TITLES':
        case 'UNLOCK_COSMETICS': {
          const ids = parseIdList(command.ids);
          if (ids === null) return reject(index, 'invalid_id', 'Unlock command requires an array of safe ids.');
          const target = command.type === 'UNLOCK_WEAPONS' ? work.unlockedWeaponIds
            : command.type === 'UNLOCK_PASSIVES' ? work.unlockedPassiveIds
              : command.type === 'UNLOCK_STAGES' ? work.unlockedStageIds
                : command.type === 'UNLOCK_TITLES' ? work.unlockedTitleIds : work.unlockedCosmeticIds;
          const kind: UnlockedEntry['kind'] = command.type === 'UNLOCK_WEAPONS' ? 'weapon'
            : command.type === 'UNLOCK_PASSIVES' ? 'passive'
              : command.type === 'UNLOCK_STAGES' ? 'stage'
                : command.type === 'UNLOCK_TITLES' ? 'title' : 'cosmetic';
          const added = pushMissing(target, ids);
          outcomes.push({ type: 'unlocked', kind, ids: added });
          break;
        }
        case 'HIRE_HERO': {
          if (!isSafeId(command.heroId)) return reject(index, 'invalid_id', 'HIRE_HERO requires a safe heroId.');
          if (!isNonNegativeInteger(command.cost)) return reject(index, 'invalid_amount', 'HIRE_HERO cost must be a non-negative integer.');
          if (work.ownedHeroIds.indexOf(command.heroId) !== -1) return reject(index, 'already_owned', 'Hero ' + command.heroId + ' is already owned.');
          if (policy.isHeroQualified !== undefined && policy.isHeroQualified(work, command.heroId) !== true) {
            return reject(index, 'not_qualified', 'Hero ' + command.heroId + ' is not qualified for hire.');
          }
          if (work.gold < command.cost) return reject(index, 'insufficient_gold', 'Not enough gold to hire ' + command.heroId + '.');
          work.gold -= command.cost;
          work.ownedHeroIds.push(command.heroId);
          outcomes.push({ type: 'hero_hired', heroId: command.heroId, cost: command.cost });
          break;
        }
        case 'PURCHASE_UPGRADE': {
          if (!isSafeId(command.upgradeId)) return reject(index, 'invalid_id', 'PURCHASE_UPGRADE requires a safe upgradeId.');
          if (!isNonNegativeInteger(command.cost)) return reject(index, 'invalid_amount', 'PURCHASE_UPGRADE cost must be a non-negative integer.');
          if (!isNonNegativeInteger(command.level) || command.level < 1) return reject(index, 'invalid_level', 'PURCHASE_UPGRADE level must be a positive integer.');
          const existing = hasOwn(work.upgrades, command.upgradeId) ? work.upgrades[command.upgradeId] : undefined;
          const currentLevel = existing === undefined ? 0 : existing.level;
          if (command.level !== currentLevel + 1) return reject(index, 'invalid_level', 'Upgrade ' + command.upgradeId + ' must be purchased sequentially.');
          if (policy.maxUpgradeLevel !== undefined && command.level > policy.maxUpgradeLevel(command.upgradeId, work)) {
            return reject(index, 'invalid_level', 'Upgrade ' + command.upgradeId + ' is already at its maximum level.');
          }
          if (work.gold < command.cost) return reject(index, 'insufficient_gold', 'Not enough gold to purchase ' + command.upgradeId + '.');
          const entry: AccountUpgradeState = existing === undefined
            ? { level: command.level, enabled: true, paid: command.cost, tierEnabled: {} }
            : { level: command.level, enabled: true, paid: existing.paid + command.cost, tierEnabled: existing.tierEnabled };
          if (policy.hasUpgradeTiers !== undefined && policy.hasUpgradeTiers(command.upgradeId) === true) {
            entry.tierEnabled[String(command.level)] = true;
          }
          work.upgrades[command.upgradeId] = entry;
          work.gold -= command.cost;
          outcomes.push({ type: 'upgrade_purchased', upgradeId: command.upgradeId, level: command.level, cost: command.cost });
          break;
        }
        case 'REFUND_UPGRADE': {
          if (!isSafeId(command.upgradeId)) return reject(index, 'invalid_id', 'REFUND_UPGRADE requires a safe upgradeId.');
          const existing = hasOwn(work.upgrades, command.upgradeId) ? work.upgrades[command.upgradeId] : undefined;
          if (existing === undefined || existing.level <= 0) return reject(index, 'not_owned', 'Upgrade ' + command.upgradeId + ' has no purchased levels to refund.');
          const refund = existing.paid;
          work.gold += refund;
          work.upgrades[command.upgradeId] = { level: 0, enabled: false, paid: 0, tierEnabled: {} };
          outcomes.push({ type: 'upgrade_refunded', upgradeId: command.upgradeId, refund });
          break;
        }
        case 'SET_UPGRADE_ENABLED': {
          if (!isSafeId(command.upgradeId)) return reject(index, 'invalid_id', 'SET_UPGRADE_ENABLED requires a safe upgradeId.');
          if (typeof command.enabled !== 'boolean') return reject(index, 'invalid_command', 'SET_UPGRADE_ENABLED requires a boolean enabled.');
          const existing = hasOwn(work.upgrades, command.upgradeId) ? work.upgrades[command.upgradeId] : undefined;
          if (existing === undefined || existing.level <= 0) return reject(index, 'not_owned', 'Upgrade ' + command.upgradeId + ' is not owned.');
          existing.enabled = command.enabled;
          outcomes.push({ type: 'upgrade_toggled', upgradeId: command.upgradeId, enabled: command.enabled });
          break;
        }
        case 'SET_UPGRADE_TIER_ENABLED': {
          if (!isSafeId(command.upgradeId)) return reject(index, 'invalid_id', 'SET_UPGRADE_TIER_ENABLED requires a safe upgradeId.');
          if (typeof command.enabled !== 'boolean') return reject(index, 'invalid_command', 'SET_UPGRADE_TIER_ENABLED requires a boolean enabled.');
          const existing = hasOwn(work.upgrades, command.upgradeId) ? work.upgrades[command.upgradeId] : undefined;
          if (existing === undefined || existing.level <= 0) return reject(index, 'not_owned', 'Upgrade ' + command.upgradeId + ' is not owned.');
          if (!isNonNegativeInteger(command.tier) || command.tier < 1 || command.tier > existing.level) {
            return reject(index, 'invalid_tier', 'Tier ' + String(command.tier) + ' is not a purchased tier of ' + command.upgradeId + '.');
          }
          existing.tierEnabled[String(command.tier)] = command.enabled;
          outcomes.push({ type: 'upgrade_tier_toggled', upgradeId: command.upgradeId, tier: command.tier, enabled: command.enabled });
          break;
        }
        case 'EQUIP_TITLE': {
          if (command.titleId !== null && !isSafeId(command.titleId)) return reject(index, 'invalid_id', 'EQUIP_TITLE requires a safe titleId or null.');
          if (command.titleId !== null && work.unlockedTitleIds.indexOf(command.titleId) === -1) {
            return reject(index, 'title_not_unlocked', 'Title ' + command.titleId + ' is not unlocked.');
          }
          work.equippedTitleId = command.titleId;
          outcomes.push({ type: 'title_equipped', titleId: command.titleId });
          break;
        }
        case 'UNLOCK_ACHIEVEMENTS': {
          if (command.resultId !== undefined && typeof command.resultId !== 'string') return reject(index, 'invalid_command', 'UNLOCK_ACHIEVEMENTS resultId must be a string when provided.');
          if (!Array.isArray(command.unlocks)) return reject(index, 'invalid_command', 'UNLOCK_ACHIEVEMENTS requires an unlocks array.');
          for (let u = 0; u < command.unlocks.length; u += 1) {
            const unlockRaw: unknown = command.unlocks[u];
            if (!isPlainObject(unlockRaw) || !isSafeId(unlockRaw.achievementId)) return reject(index, 'invalid_id', 'Achievement unlock requires a safe achievementId.');
            if (!isFiniteNonNegative(unlockRaw.unlockedAt)) return reject(index, 'invalid_amount', 'Achievement unlock requires a non-negative finite unlockedAt.');
            let bundle: RewardBundle = {};
            if (unlockRaw.rewards !== undefined) {
              const parsed = parseRewardBundle(unlockRaw.rewards);
              if (parsed === null) return reject(index, 'invalid_command', 'Achievement rewards are malformed.');
              bundle = parsed;
            }
            const achievementId = unlockRaw.achievementId;
            if (hasOwn(work.achievements, achievementId)) continue;
            work.achievements[achievementId] = { unlockedAt: unlockRaw.unlockedAt };
            const unlocked = applyRewardBundle(work, bundle);
            outcomes.push({ type: 'achievement_unlocked', achievementId, reward: bundle, resultId: command.resultId ?? null, unlocked });
          }
          break;
        }
        case 'ADD_EARNED_GOLD': {
          if (!isNonNegativeInteger(command.amount) || command.amount <= 0) return reject(index, 'invalid_amount', 'ADD_EARNED_GOLD requires a positive integer amount.');
          work.gold += command.amount;
          work.totalGoldEarned += command.amount;
          outcomes.push({ type: 'gold_earned', amount: command.amount });
          break;
        }
        case 'SETTLE_RUN': {
          if (!isSafeId(command.resultId)) return reject(index, 'invalid_id', 'SETTLE_RUN requires a safe resultId.');
          if (SETTLEMENT_OUTCOMES.indexOf(command.outcome) === -1) return reject(index, 'invalid_command', 'SETTLE_RUN outcome must be clear, failed or abandoned.');
          if (!isSafeId(command.stageId) || !isSafeId(command.heroId)) return reject(index, 'invalid_id', 'SETTLE_RUN requires safe stageId and heroId.');
          if (!isNonNegativeInteger(command.gold)) return reject(index, 'invalid_amount', 'SETTLE_RUN gold must be a non-negative integer.');
          if (hasOwn(work.settlements, command.resultId)) {
            outcomes.push({ type: 'run_settled', resultId: command.resultId, duplicate: true, outcome: work.settlements[command.resultId].outcome, gold: work.settlements[command.resultId].gold });
            break;
          }
          work.settlements[command.resultId] = { outcome: command.outcome, stageId: command.stageId, heroId: command.heroId, gold: command.gold };
          work.gold += command.gold;
          work.totalGoldEarned += command.gold;
          if (command.outcome === 'clear') work.clears += 1;
          outcomes.push({ type: 'run_settled', resultId: command.resultId, duplicate: false, outcome: command.outcome, gold: command.gold });
          break;
        }
        case 'RECORD_RUN_ENTRY': {
          if (!isSafeId(command.stageId) || !isSafeId(command.heroId)) return reject(index, 'invalid_id', 'RECORD_RUN_ENTRY requires safe stageId and heroId.');
          work.lastStageId = command.stageId;
          work.lastHeroId = command.heroId;
          outcomes.push({ type: 'run_entry_recorded', stageId: command.stageId, heroId: command.heroId });
          break;
        }
        case 'RECORD_SEEN': {
          const kind = command.kind as unknown;
          if (typeof kind !== 'string' || SEEN_KINDS.indexOf(kind as SeenKind) === -1) return reject(index, 'unknown_seen_kind', 'RECORD_SEEN kind is not a known seen collection.');
          const ids = parseIdList(command.ids);
          if (ids === null) return reject(index, 'invalid_id', 'RECORD_SEEN requires an array of safe ids.');
          const added = pushMissing(work.seen[kind as SeenKind], ids);
          outcomes.push({ type: 'seen_recorded', kind: kind as SeenKind, added: added.length });
          break;
        }
        case 'RECORD_TUTORIAL_SEEN': {
          const ids = parseIdList(command.ids);
          if (ids === null) return reject(index, 'invalid_id', 'RECORD_TUTORIAL_SEEN requires an array of safe ids.');
          const added = pushMissing(work.tutorialSeenIds, ids);
          outcomes.push({ type: 'tutorial_recorded', added: added.length });
          break;
        }
        case 'SET_SETTING': {
          if (!isSafeId(command.key)) return reject(index, 'invalid_setting', 'SET_SETTING requires a safe key.');
          if (command.value !== null && !isValidSettingValue(command.value)) return reject(index, 'invalid_setting', 'SET_SETTING value must be a string, finite number, boolean or null.');
          if (command.value === null) {
            if (hasOwn(work.settings, command.key)) delete work.settings[command.key];
          } else {
            work.settings[command.key] = command.value;
          }
          outcomes.push({ type: 'setting_changed', key: command.key, value: command.value });
          break;
        }
        case 'QUEUE_UNLOCK_NOTICES': {
          if (!Array.isArray(command.notices)) return reject(index, 'invalid_command', 'QUEUE_UNLOCK_NOTICES requires a notices array.');
          let added = 0;
          for (let n = 0; n < command.notices.length; n += 1) {
            const noticeRaw: unknown = command.notices[n];
            if (!isPlainObject(noticeRaw) || !isSafeId(noticeRaw.noticeId) || !isSafeId(noticeRaw.kind) || !isSafeId(noticeRaw.refId)) {
              return reject(index, 'invalid_id', 'Unlock notice requires safe noticeId, kind and refId.');
            }
            const noticeId = noticeRaw.noticeId as string;
            let exists = false;
            for (let k = 0; k < work.unlockNotices.length; k += 1) {
              if (work.unlockNotices[k].noticeId === noticeId) { exists = true; break; }
            }
            if (exists) continue;
            work.unlockNotices.push({ noticeId, kind: noticeRaw.kind as string, refId: noticeRaw.refId as string, acknowledged: false });
            added += 1;
          }
          outcomes.push({ type: 'unlock_notices_queued', added });
          break;
        }
        case 'ACK_UNLOCK_NOTICES': {
          const ids = parseIdList(command.noticeIds);
          if (ids === null) return reject(index, 'invalid_id', 'ACK_UNLOCK_NOTICES requires an array of safe notice ids.');
          let changed = 0;
          for (let k = 0; k < work.unlockNotices.length; k += 1) {
            const notice = work.unlockNotices[k];
            if (!notice.acknowledged && ids.indexOf(notice.noticeId) !== -1) {
              notice.acknowledged = true;
              changed += 1;
            }
          }
          outcomes.push({ type: 'unlock_notices_acknowledged', changed });
          break;
        }
        case 'SET_LOGIN_PROFILE': {
          if (command.state !== 'local' && command.state !== 'authorized') return reject(index, 'invalid_command', 'SET_LOGIN_PROFILE state must be local or authorized.');
          if (command.displayName !== undefined && command.displayName !== null && typeof command.displayName !== 'string') return reject(index, 'invalid_command', 'displayName must be a string or null.');
          if (command.avatarUrl !== undefined && command.avatarUrl !== null && typeof command.avatarUrl !== 'string') return reject(index, 'invalid_command', 'avatarUrl must be a string or null.');
          if (command.state === 'local') {
            work.login = { state: 'local', displayName: null, avatarUrl: null };
          } else {
            work.login = {
              state: 'authorized',
              displayName: command.displayName === undefined ? work.login.displayName : command.displayName,
              avatarUrl: command.avatarUrl === undefined ? work.login.avatarUrl : command.avatarUrl,
            };
          }
          outcomes.push({ type: 'login_profile_changed', state: command.state });
          break;
        }
        case 'REDEEM_AD_REWARD': {
          if (!isSafeId(command.attemptId)) return reject(index, 'invalid_id', 'REDEEM_AD_REWARD requires a safe attemptId.');
          if (!isAdKind(command.adKind)) return reject(index, 'invalid_ad_kind', 'Unknown ad kind.');
          if (command.targetId !== null && !isSafeId(command.targetId)) return reject(index, 'invalid_ad_target', 'Ad target must be a safe id or null.');
          if (!isValidLocalDate(command.localDate)) return reject(index, 'invalid_local_date', 'Ad redemption requires a valid YYYY-MM-DD localDate.');
          if (!isFiniteNonNegative(command.at)) return reject(index, 'invalid_amount', 'Ad redemption requires a non-negative finite at timestamp.');
          if (hasOwn(work.ad.receipts, command.attemptId)) {
            const prior = work.ad.receipts[command.attemptId];
            outcomes.push({ type: 'ad_redeemed', attemptId: prior.attemptId, adKind: prior.adKind, duplicate: true, reward: prior.reward, receipt: prior });
            break;
          }
          const eligibility = checkAdEligibility(work, command.adKind, command.targetId, policy, command.localDate);
          if (!eligibility.eligible || eligibility.reason !== null) {
            const code: AccountErrorCode = eligibility.reason === 'invalid_target' ? 'invalid_ad_target'
              : eligibility.reason === 'invalid_kind' ? 'invalid_ad_kind'
                : (eligibility.reason !== null ? eligibility.reason : 'ad_not_eligible');
            return reject(index, code, 'Ad reward is not redeemable (' + code + ').');
          }
          const adKind: AdKind = command.adKind;
          const targetId = command.targetId;
          let reward: AdReward;
          if (adKind === 'AD01') {
            if (targetId === null) return reject(index, 'invalid_ad_target', 'AD01 requires the current runId as target.');
            reward = { revive: true };
          } else if (adKind === 'AD02') {
            if (targetId === null) return reject(index, 'invalid_ad_target', 'AD02 requires a weaponId as target.');
            reward = { weaponId: targetId };
            work.unlockedWeaponIds.push(targetId);
            work.ad.grants.weapons.push(targetId);
          } else if (adKind === 'AD03') {
            if (targetId === null) return reject(index, 'invalid_ad_target', 'AD03 requires a heroId as target.');
            reward = { heroId: targetId };
            work.ownedHeroIds.push(targetId);
            work.ad.grants.heroes.push(targetId);
          } else {
            const used = work.ad.dailyDate === command.localDate ? work.ad.dailySuccessCount : 0;
            reward = { gold: policy.ad04Gold };
            work.gold += policy.ad04Gold;
            work.ad.dailyDate = command.localDate;
            work.ad.dailySuccessCount = used + 1;
          }
          const receipt: AdReceipt = {
            attemptId: command.attemptId, adKind, targetId, localDate: command.localDate, at: command.at, reward,
          };
          work.ad.receipts[command.attemptId] = receipt;
          outcomes.push({ type: 'ad_redeemed', attemptId: command.attemptId, adKind, duplicate: false, reward, receipt });
          break;
        }
        default:
          return reject(index, 'invalid_command', 'Unknown account command type: ' + String(rawCommand.type));
      }
    }
  } catch (error) {
    // A malformed loaded snapshot may still surprise deeper accessors; fail closed.
    const message = error instanceof Error ? error.message : String(error);
    return reject(-1, 'invalid_snapshot', 'Account reducer could not process snapshot: ' + message);
  }
  return { ok: true, snapshot: work, outcomes };
}

export interface CommitApplied {
  readonly status: 'applied';
  readonly mutationId: string;
  readonly revision: number;
  readonly snapshot: AccountSnapshot;
  readonly outcomes: readonly AccountOutcome[];
}
export interface CommitDuplicate {
  readonly status: 'duplicate';
  readonly mutationId: string;
  readonly revision: number;
  readonly snapshot: AccountSnapshot;
  readonly outcomes: readonly AccountOutcome[];
}
export interface CommitConflict {
  readonly status: 'conflict';
  readonly mutationId: string;
  readonly expectedRevision: number;
  readonly currentRevision: number;
  readonly snapshot: AccountSnapshot;
}
export interface CommitRejected {
  readonly status: 'rejected';
  readonly mutationId: string;
  readonly code: AccountErrorCode | 'invalid_mutation';
  readonly message: string;
  readonly index: number;
  readonly revision: number;
  readonly snapshot: AccountSnapshot;
}
export type CommitApplicationResult = CommitApplied | CommitDuplicate | CommitConflict | CommitRejected;

function pruneMutationLedger(ledger: Record<string, number>): void {
  const keys = Object.keys(ledger);
  while (keys.length > MUTATION_LEDGER_LIMIT) {
    let oldestKey = keys[0];
    let oldestRevision = Number.POSITIVE_INFINITY;
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      const revision = ledger[key];
      // Object key order for integer-like ids is numeric, so choose by lowest revision explicitly.
      if (revision < oldestRevision || (revision === oldestRevision && key < oldestKey)) {
        oldestRevision = revision;
        oldestKey = key;
      }
    }
    delete ledger[oldestKey];
    keys.splice(keys.indexOf(oldestKey), 1);
  }
}

/**
 * Applies a commit request against `base`: replay detection first (returns
 * duplicate with no changes), then optimistic revision check, then the pure
 * command batch. An applied commit increments revision by one and records the
 * mutationId in the bounded ledger.
 */
export function applyCommitToSnapshot(
  base: AccountSnapshot,
  request: CommitRequest,
  policyInput?: AccountPolicyInput,
): CommitApplicationResult {
  const policy = resolveAccountPolicy(policyInput);
  const rawId: unknown = isPlainObject(request) ? request.mutationId : undefined;
  const raw = isPlainObject(request) ? request : ({} as Partial<CommitRequest>);
  const mutationId = typeof rawId === 'string' ? rawId : '';
  const rejected = (code: AccountErrorCode | 'invalid_mutation', message: string, index: number): CommitRejected => ({
    status: 'rejected', mutationId, code, message, index, revision: isUsableAccountSnapshot(base) ? base.revision : 0, snapshot: base,
  });
  if (!isUsableAccountSnapshot(base)) return rejected('invalid_snapshot', 'Account snapshot is missing required fields.', -1);
  if (!isSafeId(raw.mutationId)) return rejected('invalid_mutation', 'mutationId must be a safe non-empty string.', -1);
  if (!isNonNegativeInteger(raw.expectedRevision)) return rejected('invalid_mutation', 'expectedRevision must be a non-negative integer.', -1);
  const expectedRevision = raw.expectedRevision;
  if (hasOwn(base.mutationLedger, mutationId) || base.lastMutationId === mutationId) {
    return { status: 'duplicate', mutationId, revision: base.revision, snapshot: base, outcomes: [] };
  }
  if (base.revision !== expectedRevision) {
    return { status: 'conflict', mutationId, expectedRevision, currentRevision: base.revision, snapshot: base };
  }
  const result = applyAccountCommands(base, raw.commands as readonly AccountCommand[], policy);
  if (!result.ok) {
    return { status: 'rejected', mutationId, code: result.code, message: result.message, index: result.index, revision: base.revision, snapshot: base };
  }
  const nextRevision = base.revision + 1;
  const nextSnapshot: AccountSnapshot = { ...result.snapshot, revision: nextRevision, lastMutationId: mutationId };
  nextSnapshot.mutationLedger = { ...result.snapshot.mutationLedger, [mutationId]: nextRevision };
  pruneMutationLedger(nextSnapshot.mutationLedger);
  return { status: 'applied', mutationId, revision: nextRevision, snapshot: nextSnapshot, outcomes: result.outcomes };
}
