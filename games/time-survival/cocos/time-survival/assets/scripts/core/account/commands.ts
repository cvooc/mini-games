/**
 * Typed account commands and their result/outcome types.
 * Commands are plain serialisable data so they can travel through the profile
 * port (and a future HTTP implementation) without changing UI or rule code.
 */
import type {
  AccountSnapshot, AdKind, AdReceipt, AdReward, SettlementOutcome, SettingValue, UnlockNotice,
} from './types';

/** Content unlock bundle carried by grants and achievement rewards. */
export interface RewardBundle {
  weaponIds?: readonly string[];
  passiveIds?: readonly string[];
  stageIds?: readonly string[];
  titleIds?: readonly string[];
  cosmeticIds?: readonly string[];
}

export type UnlockCategory = 'weapon' | 'passive' | 'stage' | 'title' | 'cosmetic';

export type AccountCommand =
  | { readonly type: 'GRANT_REWARDS'; readonly grantId: string; readonly rewards: RewardBundle }
  | { readonly type: 'UNLOCK_WEAPONS'; readonly ids: readonly string[] }
  | { readonly type: 'UNLOCK_PASSIVES'; readonly ids: readonly string[] }
  | { readonly type: 'UNLOCK_STAGES'; readonly ids: readonly string[] }
  | { readonly type: 'UNLOCK_TITLES'; readonly ids: readonly string[] }
  | { readonly type: 'UNLOCK_COSMETICS'; readonly ids: readonly string[] }
  | { readonly type: 'HIRE_HERO'; readonly heroId: string; readonly cost: number }
  | { readonly type: 'PURCHASE_UPGRADE'; readonly upgradeId: string; readonly level: number; readonly cost: number }
  | { readonly type: 'REFUND_UPGRADE'; readonly upgradeId: string }
  | { readonly type: 'SET_UPGRADE_ENABLED'; readonly upgradeId: string; readonly enabled: boolean }
  | { readonly type: 'SET_UPGRADE_TIER_ENABLED'; readonly upgradeId: string; readonly tier: number; readonly enabled: boolean }
  | { readonly type: 'EQUIP_TITLE'; readonly titleId: string | null }
  | { readonly type: 'UNLOCK_ACHIEVEMENTS'; readonly unlocks: readonly AchievementUnlock[]; readonly resultId?: string }
  | { readonly type: 'ADD_EARNED_GOLD'; readonly amount: number }
  | {
      readonly type: 'SETTLE_RUN';
      readonly resultId: string;
      readonly outcome: SettlementOutcome;
      readonly stageId: string;
      readonly heroId: string;
      readonly gold: number;
    }
  | { readonly type: 'RECORD_RUN_ENTRY'; readonly stageId: string; readonly heroId: string }
  | { readonly type: 'RECORD_SEEN'; readonly kind: 'weapons' | 'passives' | 'enemies' | 'mapObjects' | 'skinVariants'; readonly ids: readonly string[] }
  | { readonly type: 'RECORD_TUTORIAL_SEEN'; readonly ids: readonly string[] }
  | { readonly type: 'SET_SETTING'; readonly key: string; readonly value: SettingValue | null }
  | { readonly type: 'QUEUE_UNLOCK_NOTICES'; readonly notices: readonly UnlockNoticeInput[] }
  | { readonly type: 'ACK_UNLOCK_NOTICES'; readonly noticeIds: readonly string[] }
  | { readonly type: 'SET_LOGIN_PROFILE'; readonly state: 'local' | 'authorized'; readonly displayName?: string | null; readonly avatarUrl?: string | null }
  | {
      readonly type: 'REDEEM_AD_REWARD';
      readonly attemptId: string;
      readonly adKind: AdKind;
      readonly targetId: string | null;
      readonly localDate: string;
      readonly at: number;
    };

export type AccountCommandType = AccountCommand['type'];

export interface AchievementUnlock {
  readonly achievementId: string;
  /** Wall-clock time (ms) supplied by the caller when the condition was confirmed. */
  readonly unlockedAt: number;
  readonly rewards?: RewardBundle;
}

export interface UnlockNoticeInput {
  readonly noticeId: string;
  readonly kind: string;
  readonly refId: string;
}

/** Structured, typed effects of applied commands (useful for UI feedback/tests). */
export type AccountOutcome =
  | { readonly type: 'rewards_granted'; readonly grantId: string; readonly alreadyGranted: boolean; readonly unlocked: readonly UnlockedEntry[] }
  | { readonly type: 'unlocked'; readonly kind: UnlockCategory; readonly ids: readonly string[] }
  | { readonly type: 'hero_hired'; readonly heroId: string; readonly cost: number }
  | { readonly type: 'upgrade_purchased'; readonly upgradeId: string; readonly level: number; readonly cost: number }
  | { readonly type: 'upgrade_refunded'; readonly upgradeId: string; readonly refund: number }
  | { readonly type: 'upgrade_toggled'; readonly upgradeId: string; readonly enabled: boolean }
  | { readonly type: 'upgrade_tier_toggled'; readonly upgradeId: string; readonly tier: number; readonly enabled: boolean }
  | { readonly type: 'title_equipped'; readonly titleId: string | null }
  | {
      readonly type: 'achievement_unlocked';
      readonly achievementId: string;
      readonly reward: RewardBundle;
      readonly resultId: string | null;
      readonly unlocked: readonly UnlockedEntry[];
    }
  | { readonly type: 'gold_earned'; readonly amount: number }
  | { readonly type: 'run_settled'; readonly resultId: string; readonly duplicate: boolean; readonly outcome: SettlementOutcome; readonly gold: number }
  | { readonly type: 'run_entry_recorded'; readonly stageId: string; readonly heroId: string }
  | { readonly type: 'seen_recorded'; readonly kind: 'weapons' | 'passives' | 'enemies' | 'mapObjects' | 'skinVariants'; readonly added: number }
  | { readonly type: 'tutorial_recorded'; readonly added: number }
  | { readonly type: 'setting_changed'; readonly key: string; readonly value: SettingValue | null }
  | { readonly type: 'unlock_notices_queued'; readonly added: number }
  | { readonly type: 'unlock_notices_acknowledged'; readonly changed: number }
  | { readonly type: 'login_profile_changed'; readonly state: 'local' | 'authorized' }
  | { readonly type: 'ad_redeemed'; readonly attemptId: string; readonly adKind: AdKind; readonly duplicate: boolean; readonly reward: AdReward; readonly receipt: AdReceipt };

export interface UnlockedEntry {
  readonly kind: UnlockCategory;
  readonly id: string;
}

export type AccountErrorCode =
  | 'invalid_command'
  | 'invalid_id'
  | 'invalid_amount'
  | 'already_owned'
  | 'not_owned'
  | 'not_qualified'
  | 'insufficient_gold'
  | 'invalid_level'
  | 'invalid_tier'
  | 'title_not_unlocked'
  | 'unknown_seen_kind'
  | 'invalid_setting'
  | 'invalid_ad_kind'
  | 'invalid_ad_target'
  | 'invalid_ad_reward'
  | 'invalid_local_date'
  | 'ad_not_eligible'
  | 'already_qualified'
  | 'ad_already_redeemed'
  | 'ad_daily_limit'
  | 'invalid_snapshot';

export interface CommandFailure {
  readonly code: AccountErrorCode;
  readonly message: string;
  /** Index into the submitted command array, or -1 for batch-level errors. */
  readonly index: number;
}

export interface CommandSuccess {
  readonly ok: true;
  readonly snapshot: AccountSnapshot;
  readonly outcomes: readonly AccountOutcome[];
}

export interface CommandRejection extends CommandFailure {
  readonly ok: false;
  /** The untouched input snapshot (same reference for applyAccountCommands). */
  readonly snapshot: AccountSnapshot;
}

export type ApplyCommandsResult = CommandSuccess | CommandRejection;

export interface CommitRequest {
  readonly mutationId: string;
  readonly expectedRevision: number;
  readonly commands: readonly AccountCommand[];
}

export type ConflictErrorCode = 'revision_conflict';

export type CommitRejection = CommandRejection | {
  readonly ok: false;
  readonly code: 'invalid_mutation' | 'revision_conflict';
  readonly message: string;
  readonly index: -1;
  readonly snapshot: AccountSnapshot;
};
