/**
 * Pure ad eligibility rules shared by AdRewardService (pre-ad check) and the
 * account reducer (authoritative redemption check). docs/02 §7.5, 13 MD09.
 * AD01 revive: once per run (receipt targetId = runId).
 * AD02 weapon: one eligible, not-yet-owned weapon; no passive is granted.
 * AD03 hero: one eligible, not-yet-owned and not naturally qualified hero.
 * AD04 gold: +ad04Gold, at most ad04DailyLimit successes per local date.
 * Missing policy hooks fail closed (never grant on incomplete wiring).
 */
import { AD_KINDS } from './types';
import type { AccountSnapshot, AdKind } from './types';
import type { AccountPolicy, AccountPolicyInput } from './policy';
import { resolveAccountPolicy } from './policy';

export type AdIneligibilityReason =
  | 'invalid_kind'
  | 'invalid_target'
  | 'ad_not_eligible'
  | 'already_owned'
  | 'already_qualified'
  | 'ad_already_redeemed'
  | 'ad_daily_limit';

export interface AdEligibility {
  readonly eligible: boolean;
  readonly reason: AdIneligibilityReason | null;
  /** AD04 only: successes still available for the queried date (never negative). */
  readonly remainingToday?: number;
}

const UNSAFE_KEYS = ['__proto__', 'constructor', 'prototype'];

/** Safe non-empty identifier usable as a plain-object key. */
export function isSafeId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 256 && UNSAFE_KEYS.indexOf(value) === -1;
}

export function isAdKind(value: unknown): value is AdKind {
  return typeof value === 'string' && AD_KINDS.indexOf(value as AdKind) !== -1;
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function hasOwn(target: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(target, key);
}

/** Strict calendar check for YYYY-MM-DD (proleptic Gregorian). */
export function isValidLocalDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match === null) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= days[month - 1];
}

function listHas(list: readonly string[] | undefined, value: string): boolean {
  return Array.isArray(list) && list.indexOf(value) !== -1;
}

/**
 * Evaluates whether `adKind`/`targetId` may be offered or redeemed against the
 * given snapshot. Never mutates. `localDate` (YYYY-MM-DD) lets AD04 count reset
 * at local midnight; when omitted the snapshot's stored daily date is used.
 */
export function checkAdEligibility(
  snapshot: Readonly<AccountSnapshot>,
  adKind: AdKind,
  targetId: string | null,
  policyInput?: AccountPolicyInput,
  localDate?: string,
): AdEligibility {
  const policy: AccountPolicy = resolveAccountPolicy(policyInput);
  if (!isAdKind(adKind)) return { eligible: false, reason: 'invalid_kind' };
  const ad = snapshot.ad;
  const receipts = ad.receipts;
  const receiptKeys = Object.keys(receipts);
  if (adKind === 'AD04') {
    if (targetId !== null) return { eligible: false, reason: 'invalid_target' };
    let used: number;
    if (localDate === undefined) {
      // No date supplied: evaluate against the stored local day only.
      used = ad.dailyDate !== null ? ad.dailySuccessCount : 0;
    } else if (ad.dailyDate === null || localDate > ad.dailyDate) {
      // First reward ever, or a newer local day starts a fresh daily allowance.
      used = 0;
    } else if (localDate === ad.dailyDate) {
      used = ad.dailySuccessCount;
    } else {
      // A reward for an older local day can never be redeemed (prevents backdating replays).
      used = policy.ad04DailyLimit;
    }
    const remaining = Math.max(0, policy.ad04DailyLimit - used);
    return remaining > 0
      ? { eligible: true, reason: null, remainingToday: remaining }
      : { eligible: false, reason: 'ad_daily_limit', remainingToday: 0 };
  }
  if (!isSafeId(targetId)) return { eligible: false, reason: 'invalid_target' };
  if (adKind === 'AD01') {
    for (let i = 0; i < receiptKeys.length; i += 1) {
      const receipt = receipts[receiptKeys[i]];
      if (receipt.adKind === 'AD01' && receipt.targetId === targetId) {
        return { eligible: false, reason: 'ad_already_redeemed' };
      }
    }
    return { eligible: true, reason: null };
  }
  if (adKind === 'AD02') {
    const hook = policy.isAdWeaponEligible;
    if (hook === undefined || hook(targetId) !== true) return { eligible: false, reason: 'ad_not_eligible' };
    if (listHas(snapshot.unlockedWeaponIds, targetId) || listHas(ad.grants.weapons, targetId)) {
      return { eligible: false, reason: 'already_owned' };
    }
    return { eligible: true, reason: null };
  }
  // AD03
  const adHeroHook = policy.isAdHeroEligible;
  if (adHeroHook === undefined || adHeroHook(targetId) !== true) return { eligible: false, reason: 'ad_not_eligible' };
  if (listHas(snapshot.ownedHeroIds, targetId) || listHas(ad.grants.heroes, targetId)) {
    return { eligible: false, reason: 'already_owned' };
  }
  const qualifiedHook = policy.isHeroQualified;
  // Fail closed: without the natural qualification rule we cannot prove AD03 is needed.
  if (qualifiedHook === undefined) return { eligible: false, reason: 'ad_not_eligible' };
  if (qualifiedHook(snapshot, targetId) === true) return { eligible: false, reason: 'already_qualified' };
  return { eligible: true, reason: null };
}
