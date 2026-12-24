/**
 * Adapter boundary for platform-native rewarded video. Implementations normalize
 * platform callbacks to an outcome; this module contains no SDK code or ad unit
 * ids. AdRewardService owns validation, idempotency and persistence.
 */
import type { AccountSnapshot, AdKind } from '../core/account/types';

export type AdOutcome = 'completed' | 'cancelled' | 'failed' | 'timeout' | 'unknown';

export interface AdShowRequest {
  readonly attemptId: string;
  readonly adKind: AdKind;
  readonly targetId: string | null;
  /** Snapshot at request time (for analytics/debug only; never trusted for rewards). */
  readonly snapshot: Readonly<AccountSnapshot>;
}

export interface AdShowCallbacks {
  /** Adapter calls this once playback actually starts (enters 'playing' view). */
  onPlaying?: () => void;
}

export interface AdShowResult {
  /** Must echo the attemptId that was shown; mismatches are ignored. */
  readonly attemptId: string;
  readonly outcome: AdOutcome;
  readonly message?: string;
}

export interface AdPort {
  /** Optional availability probe; false hides/disables ad entries. Missing is treated as available. */
  isAvailable?(): boolean | Promise<boolean>;
  /** Loads and shows one rewarded video; resolves once the platform reports the end state. */
  loadAndShow(request: AdShowRequest, callbacks?: AdShowCallbacks): Promise<AdShowResult>;
}

export interface AuthProfile {
  readonly displayName: string | null;
  readonly avatarUrl: string | null;
}

export type AuthSignInResult =
  | { readonly status: 'authorized'; readonly profile: AuthProfile }
  | { readonly status: 'cancelled' }
  | { readonly status: 'unavailable'; readonly message: string };

/** Optional account authorization boundary. No real provider exists yet (Q-08 open). */
export interface AuthPort {
  signIn(): Promise<AuthSignInResult>;
  signOut(): Promise<void>;
}

export const AD_OUTCOMES: readonly AdOutcome[] = ['completed', 'cancelled', 'failed', 'timeout', 'unknown'];

export function isAdOutcome(value: unknown): value is AdOutcome {
  return typeof value === 'string' && AD_OUTCOMES.indexOf(value as AdOutcome) !== -1;
}
