import type { AccountCommand, AccountOutcome } from '../core/account/commands';
import type { AccountSnapshot } from '../core/account/types';

/**
 * Persistence boundary for the account profile. LocalProfileStore is the local
 * implementation; a future HTTP implementation can be injected without UI or
 * rule changes (same commands/revisions/idempotency contract).
 */

export interface ProfileLoadLoaded {
  status: 'loaded';
  snapshot: AccountSnapshot;
  /** Which row supplied the profile. */
  source: 'main' | 'backup';
  /** True when the main row was unusable and the backup was recovered. */
  recoveredFromBackup: boolean;
  /** Stored schema version when migrations were applied to reach the current schema. */
  migratedFrom?: number;
}
export interface ProfileLoadMissing {
  status: 'missing';
}
export interface ProfileLoadUnreadable {
  status: 'unreadable';
  reason: string;
  mainIssue?: string;
  backupIssue?: string;
}
export type ProfileLoadResult = ProfileLoadLoaded | ProfileLoadMissing | ProfileLoadUnreadable;

export interface ProfileCommitRequest {
  mutationId: string;
  expectedRevision: number;
  commands: readonly AccountCommand[];
}

export interface ProfileCommitted {
  status: 'committed';
  mutationId: string;
  revision: number;
  snapshot: AccountSnapshot;
  outcomes: AccountOutcome[];
}
export interface ProfileDuplicate {
  status: 'duplicate';
  mutationId: string;
  revision: number;
  snapshot: AccountSnapshot;
  outcomes: AccountOutcome[];
}
export interface ProfileConflict {
  status: 'conflict';
  mutationId: string;
  expectedRevision: number;
  currentRevision: number;
  snapshot: AccountSnapshot;
}
export interface ProfileRejected {
  status: 'rejected';
  mutationId: string;
  code: string;
  message: string;
  index: number;
  revision: number;
  snapshot: AccountSnapshot;
}
export type ProfileFailureCode =
  | 'write_failed'
  | 'verify_failed'
  | 'storage_unreadable'
  | 'invalid_request'
  | 'storage_exception';
export type ProfileWriteStage = 'stage' | 'backup' | 'main' | 'cleanup';
export interface ProfileCommitFailed {
  status: 'failed';
  mutationId: string;
  code: ProfileFailureCode;
  message: string;
  /** Safe to retry with the same mutationId / commands; profile rows were left recoverable. */
  retryable: boolean;
  stage?: ProfileWriteStage | 'read';
}
export type ProfileCommitResult =
  | ProfileCommitted
  | ProfileDuplicate
  | ProfileConflict
  | ProfileRejected
  | ProfileCommitFailed;

export interface ProfileResetOk {
  status: 'reset';
  warnings: string[];
}
export interface ProfileResetFailed {
  status: 'failed';
  code: string;
  message: string;
  /** Non-fatal cleanup/restoration issues that occurred while rolling back a failed reset. */
  warnings?: string[];
}
export type ProfileResetResult = ProfileResetOk | ProfileResetFailed;

export interface ProfileResetOptions {
  expectedRevision?: number;
}

export interface ProfilePort {
  load(): Promise<ProfileLoadResult>;
  commit(request: ProfileCommitRequest): Promise<ProfileCommitResult>;
  reset(options?: ProfileResetOptions): Promise<ProfileResetResult>;
}
