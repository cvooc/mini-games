/**
 * Pure rewarded-ad entitlement planning for docs/02 §7.5 and docs/13 MD09.
 *
 * This module owns no wallet or account state. It reuses account/ad-rules for
 * eligibility and emits the typed REDEEM_AD_REWARD command for the account
 * reducer to apply only after the platform confirms a completed ad and the
 * receipt can be persisted. Attempt ids are idempotent in the reducer; replays
 * return the prior receipt without granting again. No achievement is written
 * here: ad grants are account entitlements, never achievement completions.
 */
import type { AccountCommand } from '../account/commands';
import type { AccountPolicyInput } from '../account/policy';
import type { AccountSnapshot, AdKind, AdReceipt } from '../account/types';
import {
  checkAdEligibility, hasOwn, isAdKind, isPlainObject, isSafeId, isValidLocalDate,
  type AdEligibility, type AdIneligibilityReason,
} from '../account/ad-rules';
import { fail, type MetaErrorCode, type MetaResult } from './types';

export type AdRedemptionCommand = Extract<AccountCommand, { type: 'REDEEM_AD_REWARD' }>;
export type AdAttemptOutcome = 'completed' | 'cancelled' | 'failed';
export const AD_ATTEMPT_OUTCOMES: readonly AdAttemptOutcome[] = ['completed', 'cancelled', 'failed'];

/** Complete request for one rewarded-ad attempt. Plain JSON data. */
export interface AdRedemptionRequest {
  attemptId: string;
  adKind: AdKind;
  targetId: string | null;
  /** Device-local calendar day YYYY-MM-DD captured at the claim/redeem step. */
  localDate: string;
  /** Non-negative finite wall-clock timestamp (ms). */
  at: number;
}

/** Normalized platform ad outcome. Only `completed` for the same attempt can mint a command. */
export interface AdAttemptResult {
  attemptId: string;
  outcome: AdAttemptOutcome;
}

export interface AdRedemptionPlan {
  readonly command: AdRedemptionCommand;
  /** True when this attemptId already has a persisted receipt; reducer returns the same reward. */
  readonly duplicate: boolean;
  /** Prior persisted receipt for an idempotent replay, otherwise null. */
  readonly priorReceipt: AdReceipt | null;
}

export function isAdAttemptOutcome(value: unknown): value is AdAttemptOutcome {
  return typeof value === 'string' && AD_ATTEMPT_OUTCOMES.indexOf(value as AdAttemptOutcome) !== -1;
}

/** Validate and normalize untrusted request data without reading or mutating account state. */
export function validateAdRedemptionRequest(request: unknown): MetaResult<AdRedemptionRequest> {
  if (!isPlainObject(request)) return fail('INVALID_REQUEST', 'Ad redemption request must be an object.');
  const attemptId = request.attemptId;
  if (!isSafeId(attemptId)) return fail('INVALID_ID', 'Ad attemptId must be a safe non-empty id.');
  const adKind = request.adKind;
  if (!isAdKind(adKind)) return fail('INVALID_REQUEST', 'Unknown ad kind.');
  const targetId = request.targetId;
  if (adKind === 'AD04') {
    if (targetId !== null) return fail('INVALID_ID', 'AD04 requires a null targetId.');
  } else if (!isSafeId(targetId)) {
    return fail('INVALID_ID', adKind + ' requires a safe targetId.');
  }
  const localDate = request.localDate;
  if (!isValidLocalDate(localDate)) return fail('INVALID_REQUEST', 'localDate must be a valid YYYY-MM-DD calendar date.');
  const at = request.at;
  if (typeof at !== 'number' || !Number.isFinite(at) || at < 0) return fail('INVALID_REQUEST', 'Ad at timestamp must be a non-negative finite number.');
  return { ok: true, attemptId, adKind, targetId: targetId as string | null, localDate, at };
}

function commandFromRequest(request: AdRedemptionRequest): AdRedemptionCommand {
  return {
    type: 'REDEEM_AD_REWARD', attemptId: request.attemptId, adKind: request.adKind,
    targetId: request.targetId, localDate: request.localDate, at: request.at,
  };
}

/**
 * Static command builder: validates field shapes and returns the pure command.
 * It does not prove eligibility or that an ad was watched. Callers must first
 * observe `completed` for this exact attempt and pass the result through
 * planMetaAdRedemption()/reduceAdAttemptResult(); the account reducer performs
 * the authoritative eligibility, ownership and daily-limit checks.
 */
export function planAdRedemption(request: unknown): MetaResult<AdRedemptionCommand> {
  const validated = validateAdRedemptionRequest(request);
  if (!validated.ok) return validated;
  return { ok: true, ...commandFromRequest(validated) };
}

export function mapAdIneligibilityReason(reason: AdIneligibilityReason): MetaErrorCode {
  switch (reason) {
    case 'invalid_kind': return 'INVALID_REQUEST';
    case 'invalid_target': return 'INVALID_ID';
    case 'ad_not_eligible': return 'NOT_ELIGIBLE';
    case 'already_owned': return 'ALREADY_OWNED';
    case 'already_qualified': return 'ALREADY_QUALIFIED';
    case 'ad_already_redeemed': return 'AD_ALREADY_REDEEMED';
    case 'ad_daily_limit': return 'DAILY_LIMIT_REACHED';
    default: return 'NOT_ELIGIBLE';
  }
}

/**
 * Evaluate a completed-ad claim against an account snapshot. Returns a command
 * only; never edits the snapshot, never writes an achievement, and returns the
 * prior receipt marker when the attempt id is replayed. If a receipt for this
 * attempt already exists, the reducer would return that reward unchanged, so
 * eligibility is deliberately not rechecked (the target may already be owned).
 */
export function planMetaAdRedemption(
  snapshot: Readonly<AccountSnapshot>,
  request: unknown,
  policyInput?: AccountPolicyInput,
): MetaResult<AdRedemptionPlan> {
  const validated = validateAdRedemptionRequest(request);
  if (!validated.ok) return validated;
  const req: AdRedemptionRequest = validated;
  if (!isPlainObject(snapshot) || !isPlainObject(snapshot.ad) || !isPlainObject(snapshot.ad.receipts)) {
    return fail('INVALID_REQUEST', 'Account snapshot is missing ad state.');
  }
  const receipts = snapshot.ad.receipts;
  if (hasOwn(receipts, req.attemptId)) {
    const prior = receipts[req.attemptId];
    if (isPlainObject(prior)) {
      return { ok: true, command: commandFromRequest(req), duplicate: true, priorReceipt: prior as unknown as AdReceipt };
    }
  }
  const eligibility: AdEligibility = checkAdEligibility(
    snapshot, req.adKind, req.targetId, policyInput, req.localDate,
  );
  if (!eligibility.eligible) {
    const reason = eligibility.reason !== null ? eligibility.reason : 'ad_not_eligible';
    return fail(mapAdIneligibilityReason(reason), 'Ad reward is not redeemable (' + reason + ').');
  }
  return { ok: true, command: commandFromRequest(req), duplicate: false, priorReceipt: null };
}

/**
 * Pure attempt-result reducer. Only a completed callback for the same attemptId
 * can become a redeemable plan. Cancelled/failed and stale callbacks yield no
 * command and mutate nothing; genuine ads are requested elsewhere by AdAdapter.
 * Persisted save retries should call planMetaAdRedemption() with the same request.
 */
export function reduceAdAttemptResult(
  snapshot: Readonly<AccountSnapshot>,
  request: unknown,
  result: unknown,
  policyInput?: AccountPolicyInput,
): MetaResult<AdRedemptionPlan> {
  const validated = validateAdRedemptionRequest(request);
  if (!validated.ok) return validated;
  if (!isPlainObject(result)) return fail('INVALID_REQUEST', 'Ad attempt result must be an object.');
  const resultAttemptId = result.attemptId;
  const outcome = result.outcome;
  if (!isSafeId(resultAttemptId) || !isAdAttemptOutcome(outcome)) {
    return fail('INVALID_REQUEST', 'Ad attempt result needs a safe attemptId and completed/cancelled/failed outcome.');
  }
  if (resultAttemptId !== validated.attemptId) {
    return fail('ATTEMPT_MISMATCH', 'Ad callback attemptId does not match the pending attempt.');
  }
  if (outcome !== 'completed') {
    return fail('AD_NOT_COMPLETED', 'Ad was not completed; no reward command is produced.');
  }
  return planMetaAdRedemption(snapshot, validated, policyInput);
}
