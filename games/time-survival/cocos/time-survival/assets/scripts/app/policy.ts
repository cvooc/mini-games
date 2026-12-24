/** Canonical account policy bridge. Rules and target lists come from core/meta. */
import type { AccountPolicyInput } from '../core/account/policy';
import type { AccountSnapshot, AdKind } from '../core/account/types';
import { checkAdEligibility } from '../core/account/ad-rules';
import { getMetaRuntime } from './metaAuthority';

export function buildAccountPolicy(): AccountPolicyInput {
  return getMetaRuntime().accountPolicy();
}

/** Kept as an eager compatibility export for existing callers/tests. */
export const ACCOUNT_POLICY: AccountPolicyInput = buildAccountPolicy();

export function adEligible(snap: AccountSnapshot, kind: AdKind, targetId: string | null, today: string): { eligible: boolean; reason: string | null; remainingToday?: number } {
  return getMetaRuntime().adOffer(snap, kind, targetId, kind === 'AD04' ? today : undefined);
}
export function adRewardGold(): number {
  return Number(getMetaRuntime().accountPolicy().ad04Gold ?? 0);
}
