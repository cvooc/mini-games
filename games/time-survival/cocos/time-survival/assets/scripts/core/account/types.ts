/**
 * Account profile model (pure data, JSON-serialisable, versioned).
 *
 * Owned by core/account; rules/meta code computes prices, eligibility and
 * reward bundles, then mutates this profile only through typed account commands.
 * No content IDs are branched on here: every ID listed in the profile is data.
 *
 * Docs: 07 §4.5 (profile fields), 08 §5, 02 §7.2/§7.5, 13 §7.1–7.4.
 */

export const ACCOUNT_SCHEMA_VERSION = 1 as const;

export const AD_KINDS = ['AD01', 'AD02', 'AD03', 'AD04'] as const;
export type AdKind = (typeof AD_KINDS)[number];

export const SEEN_KINDS = ['weapons', 'passives', 'enemies', 'mapObjects', 'skinVariants'] as const;
export type SeenKind = (typeof SEEN_KINDS)[number];

export type SettingValue = string | number | boolean;
export type SettlementOutcome = 'clear' | 'failed' | 'abandoned';

/**
 * One permanent upgrade (07 §4.2). `level` is purchased levels (0..max),
 * `enabled` the whole-upgrade switch, `paid` the gold actually spent (refunds
 * return exactly this amount) and `tierEnabled` optional per-tier switches for
 * upgrades that expose them (owned tiers only, numeric keys as strings).
 */
export interface AccountUpgradeState {
  level: number;
  enabled: boolean;
  paid: number;
  tierEnabled: Record<string, boolean>;
}

export interface AchievementRecord {
  unlockedAt: number;
}

export interface SeenState {
  weapons: string[];
  passives: string[];
  enemies: string[];
  mapObjects: string[];
  skinVariants: string[];
}

export interface UnlockNotice {
  noticeId: string;
  kind: string;
  refId: string;
  acknowledged: boolean;
}

/** Local cached display profile only; never an authentication result. Q-08 remains product-owned. */
export interface LocalLoginState {
  state: 'local' | 'authorized';
  displayName: string | null;
  avatarUrl: string | null;
}

/** Reward actually attached to a persisted ad receipt. AD04 gold is wallet-only. */
export interface AdReward {
  gold?: number;
  weaponId?: string;
  heroId?: string;
  revive?: boolean;
}

/** One-time idempotency + reward receipt for an ad attempt (attemptId is the key). */
export interface AdReceipt {
  attemptId: string;
  adKind: AdKind;
  targetId: string | null;
  /** Device-local calendar date (YYYY-MM-DD) captured when the reward is redeemed. */
  localDate: string;
  at: number;
  reward: AdReward;
}

/** One-time claim markers for AD02 weapons and AD03 heroes. */
export interface AdGrantState {
  weapons: string[];
  heroes: string[];
}

export interface AdState {
  /** Local date of the most recent successful AD04 reward (null before the first). */
  dailyDate: string | null;
  /** Successful AD04 rewards on `dailyDate` (only successes count). */
  dailySuccessCount: number;
  grants: AdGrantState;
  receipts: Record<string, AdReceipt>;
}

export interface SettlementRecord {
  outcome: SettlementOutcome;
  stageId: string;
  heroId: string;
  gold: number;
}

/**
 * Injected starter content (from config) used when a brand-new local profile is
 * created. Account logic never hardcodes W01/C01/etc.; the assembly supplies the
 * defaults derived from config/heroes.json and progression data.
 */
export interface AccountDefaults {
  starterHeroIds?: readonly string[];
  starterWeaponIds?: readonly string[];
  starterPassiveIds?: readonly string[];
  starterStageIds?: readonly string[];
  starterTitleIds?: readonly string[];
  starterCosmeticIds?: readonly string[];
}

/**
 * The single persistent account profile (deep JSON). `revision`/`mutationLedger`
 * support optimistic concurrency and commit idempotency; game rules should read
 * domain fields and submit commands rather than mutating this object.
 */
export interface AccountSnapshot {
  schemaVersion: number;
  revision: number;
  lastMutationId: string | null;
  /** mutationId -> revision produced by applying that commit (bounded log). */
  mutationLedger: Record<string, number>;
  gold: number;
  /** Lifetime actually-earned gold; excludes refunds and AD04 gold. */
  totalGoldEarned: number;
  /** Number of distinct settled clears (outcome 'clear'). */
  clears: number;
  lastStageId: string | null;
  lastHeroId: string | null;
  ownedHeroIds: string[];
  unlockedWeaponIds: string[];
  unlockedPassiveIds: string[];
  unlockedStageIds: string[];
  unlockedTitleIds: string[];
  unlockedCosmeticIds: string[];
  upgrades: Record<string, AccountUpgradeState>;
  equippedTitleId: string | null;
  achievements: Record<string, AchievementRecord>;
  seen: SeenState;
  tutorialSeenIds: string[];
  settings: Record<string, SettingValue>;
  unlockNotices: UnlockNotice[];
  login: LocalLoginState;
  ad: AdState;
  /** resultId -> settlement summary; replays are deduplicated by this key. */
  settlements: Record<string, SettlementRecord>;
  /** Generic one-time reward grant ids (GRANT_REWARDS). */
  rewardGrants: string[];
}

export function uniqueStrings(values: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    if (!seen.has(value)) {
      seen.add(value);
      out.push(value);
    }
  }
  return out;
}

export function emptySeenState(): SeenState {
  return { weapons: [], passives: [], enemies: [], mapObjects: [], skinVariants: [] };
}

export function emptyAdState(): AdState {
  return { dailyDate: null, dailySuccessCount: 0, grants: { weapons: [], heroes: [] }, receipts: {} };
}

/** Builds the empty revision-0 profile before starter content is applied. */
export function createEmptyAccountSnapshot(): AccountSnapshot {
  return {
    schemaVersion: ACCOUNT_SCHEMA_VERSION,
    revision: 0,
    lastMutationId: null,
    mutationLedger: {},
    gold: 0,
    totalGoldEarned: 0,
    clears: 0,
    lastStageId: null,
    lastHeroId: null,
    ownedHeroIds: [],
    unlockedWeaponIds: [],
    unlockedPassiveIds: [],
    unlockedStageIds: [],
    unlockedTitleIds: [],
    unlockedCosmeticIds: [],
    upgrades: {},
    equippedTitleId: null,
    achievements: {},
    seen: emptySeenState(),
    tutorialSeenIds: [],
    settings: {},
    unlockNotices: [],
    login: { state: 'local', displayName: null, avatarUrl: null },
    ad: emptyAdState(),
    settlements: {},
    rewardGrants: [],
  };
}

/** Builds a fresh local profile with starter content supplied by the assembly. */
export function createInitialSnapshot(defaults: AccountDefaults = {}): AccountSnapshot {
  const base = createEmptyAccountSnapshot();
  base.ownedHeroIds = uniqueStrings(defaults.starterHeroIds ?? []);
  base.unlockedWeaponIds = uniqueStrings(defaults.starterWeaponIds ?? []);
  base.unlockedPassiveIds = uniqueStrings(defaults.starterPassiveIds ?? []);
  base.unlockedStageIds = uniqueStrings(defaults.starterStageIds ?? []);
  base.unlockedTitleIds = uniqueStrings(defaults.starterTitleIds ?? []);
  base.unlockedCosmeticIds = uniqueStrings(defaults.starterCosmeticIds ?? []);
  return base;
}

/** Deep clone for pure JSON profile data. */
export function cloneAccountSnapshot(snapshot: AccountSnapshot): AccountSnapshot {
  return JSON.parse(JSON.stringify(snapshot)) as AccountSnapshot;
}
