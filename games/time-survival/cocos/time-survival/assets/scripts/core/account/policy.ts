/**
 * Account policy: numeric knobs and data-driven hooks injected by the assembly.
 * No hero/weapon/upgrade IDs are special-cased in core/account.
 * AD04 values mirror docs/02 §7.5 (5 times/day, +100 gold per completed view).
 * The hooks are the only way core/account learns about content or meta rules.
 */
import type { AccountSnapshot } from './types';

export interface AccountPolicy {
  /** Gold granted per completed AD04 view. */
  ad04Gold: number;
  /** Maximum successful AD04 rewards per local calendar date. */
  ad04DailyLimit: number;
  /** Optional hard level cap per upgrade; when omitted only sequential purchase is enforced. */
  maxUpgradeLevel?: (upgradeId: string, snapshot: Readonly<AccountSnapshot>) => number;
  /** Derived qualification rule (normal unlock/achievement path), must be pure. */
  isHeroQualified?: (snapshot: Readonly<AccountSnapshot>, heroId: string) => boolean;
  /** Whether an AD02 ad unlock is offered for this weapon ID. */
  isAdWeaponEligible?: (weaponId: string) => boolean;
  /** Whether an AD03 ad unlock is offered for this hero ID. */
  isAdHeroEligible?: (heroId: string) => boolean;
  /** Whether this upgrade exposes per-tier switches. */
  hasUpgradeTiers?: (upgradeId: string) => boolean;
}

/** Values fixed by 02 §7.5; assemblies may override only for tests/future tuning. */
export const DEFAULT_ACCOUNT_POLICY: Readonly<AccountPolicy> = Object.freeze({
  ad04Gold: 100,
  ad04DailyLimit: 5,
});

export type AccountPolicyInput = Partial<AccountPolicy>;

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** Merges policy input over defaults and validates numeric knobs. Hooks stay optional. */
export function createAccountPolicy(input: AccountPolicyInput = {}): AccountPolicy {
  // Partial inputs from callers that forward every optional field explicitly (with undefined for omitted
  // knobs) must still fall back to defaults instead of overwriting them with undefined.
  const merged: AccountPolicy = {
    ad04Gold: input.ad04Gold === undefined ? DEFAULT_ACCOUNT_POLICY.ad04Gold : input.ad04Gold,
    ad04DailyLimit: input.ad04DailyLimit === undefined ? DEFAULT_ACCOUNT_POLICY.ad04DailyLimit : input.ad04DailyLimit,
    maxUpgradeLevel: input.maxUpgradeLevel,
    isHeroQualified: input.isHeroQualified,
    isAdWeaponEligible: input.isAdWeaponEligible,
    isAdHeroEligible: input.isAdHeroEligible,
    hasUpgradeTiers: input.hasUpgradeTiers,
  };
  if (!isNonNegativeInteger(merged.ad04Gold)) {
    throw new RangeError('account policy: ad04Gold must be a non-negative safe integer');
  }
  if (!isNonNegativeInteger(merged.ad04DailyLimit)) {
    throw new RangeError('account policy: ad04DailyLimit must be a non-negative safe integer');
  }
  return merged;
}

/** Always returns a fresh resolved policy object (defaults applied, validated). */
export function resolveAccountPolicy(policy?: AccountPolicyInput): AccountPolicy {
  return createAccountPolicy(policy ?? {});
}
