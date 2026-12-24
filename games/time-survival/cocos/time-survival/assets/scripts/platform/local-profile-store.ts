import type { AccountCommand } from '../core/account/commands';
import { ACCOUNT_SCHEMA_VERSION, cloneAccountSnapshot, createInitialSnapshot } from '../core/account/types';
import type { AccountDefaults, AccountSnapshot } from '../core/account/types';
import { normalizeAccountSnapshot } from '../core/account/normalize';
import { applyCommitToSnapshot } from '../core/account/reducer';
import { resolveAccountPolicy } from '../core/account/policy';
import type { AccountPolicy, AccountPolicyInput } from '../core/account/policy';
import { isPlainObject, isSafeId } from '../core/account/ad-rules';
import { encodeProfileEnvelope, decodeProfileEnvelope } from './profile-envelope';
import type {
  ProfileCommitRequest, ProfileCommitResult, ProfileCommitFailed, ProfileFailureCode, ProfileLoadResult,
  ProfilePort, ProfileResetOptions, ProfileResetResult, ProfileWriteStage,
} from './profile-port';
import type { DeviceStore } from './storage';

export const DEFAULT_PROFILE_PREFIX = 'time-survival';
const MAX_MIGRATION_STEPS = 32;

/**
 * Explicit version step. `migrate` receives the decoded data at `fromVersion`
 * and must return data at `toVersion` (schemaVersion updated); the result is
 * then validated/normalised against the current account snapshot schema.
 */
export interface AccountMigration {
  fromVersion: number;
  toVersion: number;
  migrate(raw: unknown): unknown;
}

export interface LocalProfileStoreOptions {
  device: DeviceStore;
  /** Key namespace; rows are `<prefix>/profile/{main,backup,stage}`. */
  prefix?: string;
  /** Starter content for a brand-new profile (from config; never hardcoded here). */
  defaults?: AccountDefaults;
  /** Rule hooks used when validating commands (ad caps, upgrade tiers, hire qualification). */
  policy?: AccountPolicyInput;
  migrations?: readonly AccountMigration[];
}

export interface ProfileStoreKeys {
  readonly main: string;
  readonly backup: string;
  readonly stage: string;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

type RowState =
  | { state: 'missing' }
  | { state: 'cleared' }
  | { state: 'invalid'; issue: string }
  | { state: 'valid'; snapshot: AccountSnapshot; migratedFrom?: number };

export interface WriteVerifiedOk { ok: true; }
export interface WriteVerifiedFailure { ok: false; code: 'write_failed' | 'verify_failed'; message: string; }
export type WriteVerifiedResult = WriteVerifiedOk | WriteVerifiedFailure;

function decodeRow(text: string | null, migrations: readonly AccountMigration[]): RowState {
  if (text === null) return { state: 'missing' };
  const decoded = decodeProfileEnvelope(text);
  if (!decoded.ok) return { state: 'invalid', issue: decoded.issue };
  const envelope = decoded.envelope;
  if (envelope.kind === 'cleared') return { state: 'cleared' };
  const storedVersion = envelope.schemaVersion;
  if (storedVersion > ACCOUNT_SCHEMA_VERSION) {
    return { state: 'invalid', issue: 'unsupported_schema_version:' + String(storedVersion) };
  }
  let data: unknown = envelope.data;
  let version = storedVersion;
  let steps = 0;
  while (version < ACCOUNT_SCHEMA_VERSION) {
    steps += 1;
    if (steps > MAX_MIGRATION_STEPS) return { state: 'invalid', issue: 'migration_cycle' };
    let migration: AccountMigration | null = null;
    for (let i = 0; i < migrations.length; i += 1) {
      if (migrations[i].fromVersion === version) { migration = migrations[i]; break; }
    }
    if (migration === null) return { state: 'invalid', issue: 'no_migration_from_' + String(version) };
    if (!(migration.toVersion > version) || migration.toVersion > ACCOUNT_SCHEMA_VERSION) {
      return { state: 'invalid', issue: 'invalid_migration_' + String(version) };
    }
    try {
      data = migration.migrate(data);
    } catch (error) {
      return { state: 'invalid', issue: 'migration_failed_' + String(version) + ':' + describeError(error) };
    }
    version = migration.toVersion;
  }
  const normalized = normalizeAccountSnapshot(data);
  if (!normalized.ok) return { state: 'invalid', issue: 'validation:' + normalized.issue };
  if (storedVersion !== ACCOUNT_SCHEMA_VERSION) {
    return { state: 'valid', snapshot: normalized.snapshot, migratedFrom: storedVersion };
  }
  return { state: 'valid', snapshot: normalized.snapshot };
}

function isAccountCommandList(value: unknown): value is readonly AccountCommand[] {
  return Array.isArray(value);
}
function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/**
 * Local profile store (ProfilePort) with staged, read-back-verified, serialized
 * commits and a previous-valid-main backup:
 *   stage := next snapshot      (verified)
 *   backup := previous valid main (when one exists; verified)
 *   main := next snapshot       (verified; the commit point)
 * On any failure the previous main/backup remain the recoverable profile and
 * a retry with the same mutationId is idempotent (or safely re-applies).
 * Loads never write; corrupt main rows are left untouched for inspection.
 */
export class LocalProfileStore implements ProfilePort {
  private readonly device: DeviceStore;
  private readonly prefix: string;
  private readonly defaults: AccountDefaults;
  private readonly policy: AccountPolicy;
  private readonly migrations: readonly AccountMigration[];
  private queue: Promise<unknown> = Promise.resolve();
  readonly keys: ProfileStoreKeys;

  constructor(options: LocalProfileStoreOptions) {
    if (options === null || typeof options !== 'object' || options.device === undefined) {
      throw new TypeError('LocalProfileStore requires a device store');
    }
    this.device = options.device;
    const rawPrefix = options.prefix === undefined ? DEFAULT_PROFILE_PREFIX : options.prefix;
    let prefix = rawPrefix;
    while (prefix.length > 0 && prefix.charAt(prefix.length - 1) === '/') prefix = prefix.slice(0, prefix.length - 1);
    this.prefix = prefix.length > 0 ? prefix : DEFAULT_PROFILE_PREFIX;
    this.defaults = options.defaults === undefined ? {} : options.defaults;
    this.policy = resolveAccountPolicy(options.policy === undefined ? undefined : ({
      ad04Gold: options.policy.ad04Gold,
      ad04DailyLimit: options.policy.ad04DailyLimit,
      maxUpgradeLevel: options.policy.maxUpgradeLevel,
      isHeroQualified: options.policy.isHeroQualified,
      isAdWeaponEligible: options.policy.isAdWeaponEligible,
      isAdHeroEligible: options.policy.isAdHeroEligible,
      hasUpgradeTiers: options.policy.hasUpgradeTiers,
    } as AccountPolicyInput));
    this.migrations = options.migrations === undefined ? [] : options.migrations.slice();
    const base = this.prefix + '/profile';
    this.keys = Object.freeze({ main: base + '/main', backup: base + '/backup', stage: base + '/stage' });
  }

  /** Serialises load/commit/reset so commits never interleave on the device. */
  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.then((): void => undefined, (): void => undefined);
    return run;
  }

  private async readText(key: string): Promise<{ ok: true; text: string | null } | { ok: false; message: string }> {
    try {
      const text = await this.device.read(key);
      if (text !== null && typeof text !== 'string') return { ok: false, message: 'device returned non-string value' };
      return { ok: true, text };
    } catch (error) {
      return { ok: false, message: describeError(error) };
    }
  }

  private async decodeKey(key: string): Promise<RowState> {
    const raw = await this.readText(key);
    if (!raw.ok) return { state: 'invalid', issue: 'read_failed:' + raw.message };
    return decodeRow(raw.text, this.migrations);
  }

  /** Writes then reads back; a throwing write that actually landed is a success. */
  private async writeVerified(key: string, value: string): Promise<WriteVerifiedResult> {
    let writeError: unknown = null;
    try {
      await this.device.write(key, value);
    } catch (error) {
      writeError = error;
    }
    let back: string | null;
    try {
      back = await this.device.read(key);
    } catch (error) {
      back = null;
      if (writeError !== null) {
        return { ok: false, code: 'write_failed', message: describeError(writeError) };
      }
      return { ok: false, code: 'verify_failed', message: 'readback_failed:' + describeError(error) };
    }
    if (back === value) return { ok: true };
    if (writeError !== null) return { ok: false, code: 'write_failed', message: describeError(writeError) };
    return { ok: false, code: 'verify_failed', message: 'readback_mismatch' };
  }

  /** Best-effort removal; returns a warning string when removal failed. */
  private async tryRemove(key: string): Promise<string | null> {
    try {
      await this.device.remove(key);
      return null;
    } catch (error) {
      return 'remove_failed:' + describeError(error);
    }
  }

  load(): Promise<ProfileLoadResult> {
    return this.enqueue((): Promise<ProfileLoadResult> => this.loadInternal());
  }

  private async loadInternal(): Promise<ProfileLoadResult> {
    const main = await this.decodeKey(this.keys.main);
    const backup = await this.decodeKey(this.keys.backup);
    const backupIssue = backup.state === 'valid' ? undefined : backup.state === 'cleared' ? 'backup_cleared_unexpected' : backup.state === 'invalid' ? backup.issue : undefined;
    if (main.state === 'valid') {
      const loaded: ProfileLoadResult = { status: 'loaded', snapshot: main.snapshot, source: 'main', recoveredFromBackup: false };
      if (main.migratedFrom !== undefined) loaded.migratedFrom = main.migratedFrom;
      return loaded;
    }
    if (main.state === 'cleared') return { status: 'missing' };
    if (main.state === 'missing') {
      if (backup.state === 'valid') {
        const loaded: ProfileLoadResult = { status: 'loaded', snapshot: backup.snapshot, source: 'backup', recoveredFromBackup: true };
        if (backup.migratedFrom !== undefined) loaded.migratedFrom = backup.migratedFrom;
        return loaded;
      }
      return { status: 'missing' };
    }
    // main invalid
    if (backup.state === 'valid') {
      const loaded: ProfileLoadResult = { status: 'loaded', snapshot: backup.snapshot, source: 'backup', recoveredFromBackup: true };
      if (backup.migratedFrom !== undefined) loaded.migratedFrom = backup.migratedFrom;
      return loaded;
    }
    return { status: 'unreadable', reason: 'profile_unreadable', mainIssue: main.issue, backupIssue: backupIssue === undefined ? 'backup_missing' : backupIssue };
  }

  commit(request: ProfileCommitRequest): Promise<ProfileCommitResult> {
    return this.enqueue((): Promise<ProfileCommitResult> => this.commitInternal(request));
  }

  private failed(mutationId: string, code: ProfileFailureCode, message: string, stage: ProfileWriteStage | 'read', retryable: boolean): ProfileCommitFailed {
    return { status: 'failed', mutationId, code, message, retryable, stage };
  }

  private async commitInternal(request: ProfileCommitRequest): Promise<ProfileCommitResult> {
    if (request === null || typeof request !== 'object') {
      return this.failed('unknown', 'invalid_request', 'commit request must be an object', 'read', false);
    }
    const mutationId: unknown = request.mutationId;
    if (!isSafeId(mutationId)) {
      return this.failed(typeof mutationId === 'string' ? mutationId : 'unknown', 'invalid_request', 'mutationId must be a safe identifier', 'read', false);
    }
    const expectedRevision: unknown = request.expectedRevision;
    const commands: unknown = request.commands;
    if (!isNonNegativeInt(expectedRevision) || !isAccountCommandList(commands)) {
      return this.failed(mutationId, 'invalid_request', 'expectedRevision must be a non-negative integer and commands an array', 'read', false);
    }
    const normalizedRequest: ProfileCommitRequest = { mutationId, expectedRevision, commands };

    const main = await this.decodeKey(this.keys.main);
    const backup = await this.decodeKey(this.keys.backup);
    let base: AccountSnapshot;
    let hadValidMain = false;
    if (main.state === 'valid') {
      base = main.snapshot;
      hadValidMain = true;
    } else if (main.state === 'invalid') {
      if (backup.state === 'valid') {
        // Main is corrupt but the backup still holds the last good profile.
        base = backup.snapshot;
      } else {
        return this.failed(mutationId, 'storage_unreadable', 'No readable profile (main: ' + main.issue + ', backup: ' + backup.state + '); refusing to overwrite', 'read', true);
      }
    } else if (main.state === 'cleared') {
      base = createInitialSnapshot(this.defaults);
    } else if (backup.state === 'valid') {
      base = backup.snapshot;
    } else {
      base = createInitialSnapshot(this.defaults);
    }

    const applied = applyCommitToSnapshot(base, normalizedRequest, this.policy);
    if (applied.status === 'duplicate') {
      return { status: 'duplicate', mutationId, revision: applied.revision, snapshot: applied.snapshot, outcomes: [] };
    }
    if (applied.status === 'conflict') {
      return { status: 'conflict', mutationId, expectedRevision, currentRevision: applied.currentRevision, snapshot: applied.snapshot };
    }
    if (applied.status === 'rejected') {
      return { status: 'rejected', mutationId, code: applied.code, message: applied.message, index: applied.index, revision: applied.revision, snapshot: applied.snapshot };
    }

    const candidate = cloneAccountSnapshot(applied.snapshot);
    const stagedText = encodeProfileEnvelope('snapshot', ACCOUNT_SCHEMA_VERSION, candidate);

    // 1) Stage the next snapshot and verify it before touching live rows.
    const staged = await this.writeVerified(this.keys.stage, stagedText);
    if (!staged.ok) {
      await this.tryRemove(this.keys.stage);
      return this.failed(mutationId, staged.code, 'stage: ' + staged.message, 'stage', true);
    }

    // 2) Backup := previous valid main (only when the previous main was the base).
    if (hadValidMain) {
      const backupText = encodeProfileEnvelope('snapshot', ACCOUNT_SCHEMA_VERSION, base);
      const backedUp = await this.writeVerified(this.keys.backup, backupText);
      if (!backedUp.ok) {
        await this.tryRemove(this.keys.stage);
        return this.failed(mutationId, backedUp.code, 'backup: ' + backedUp.message, 'backup', true);
      }
    }

    // 3) Main := next snapshot. This is the commit point.
    const committed = await this.writeVerified(this.keys.main, stagedText);
    if (!committed.ok) {
      await this.tryRemove(this.keys.stage);
      return this.failed(mutationId, committed.code, 'main: ' + committed.message, 'main', true);
    }

    // Post-commit maintenance is best-effort and never turns a committed write into a failure.
    if (!hadValidMain) {
      // No previous valid main existed (fresh profile or backup recovery): seed/refresh the backup from the new commit.
      await this.writeVerified(this.keys.backup, stagedText);
    }
    await this.tryRemove(this.keys.stage);
    return { status: 'committed', mutationId, revision: candidate.revision, snapshot: candidate, outcomes: applied.outcomes.slice() };
  }

  reset(options?: ProfileResetOptions): Promise<ProfileResetResult> {
    const expectedRevision = options === undefined || options === null ? undefined : options.expectedRevision;
    return this.enqueue((): Promise<ProfileResetResult> => this.resetInternal(expectedRevision));
  }

  private async resetInternal(expectedRevision: number | undefined): Promise<ProfileResetResult> {
    if (expectedRevision !== undefined && !isNonNegativeInt(expectedRevision)) {
      return { status: 'failed', code: 'invalid_request', message: 'expectedRevision must be a non-negative integer when provided' };
    }
    const mainRaw = await this.readText(this.keys.main);
    if (!mainRaw.ok) {
      return { status: 'failed', code: 'storage_unreadable', message: 'cannot read main profile: ' + mainRaw.message };
    }
    const main = decodeRow(mainRaw.text, this.migrations);
    const backupRaw = await this.readText(this.keys.backup);
    const backup = backupRaw.ok ? decodeRow(backupRaw.text, this.migrations) : ({ state: 'invalid', issue: 'read_failed:' + backupRaw.message } as RowState);
    let currentRevision: number | null = null;
    if (main.state === 'valid') currentRevision = main.snapshot.revision;
    else if (main.state === 'missing' || main.state === 'cleared') currentRevision = 0;
    else if (backup.state === 'valid') currentRevision = backup.snapshot.revision;
    if (expectedRevision !== undefined) {
      // With an expectedRevision we must be able to prove which profile is being wiped.
      if (currentRevision === null) {
        return { status: 'failed', code: 'storage_unreadable', message: 'Neither main nor backup holds a readable profile; refusing versioned reset' };
      }
      if (expectedRevision !== currentRevision) {
        return { status: 'failed', code: 'revision_conflict', message: 'expected revision ' + String(expectedRevision) + ' but stored revision is ' + String(currentRevision) };
      }
    }

    const tombstone = encodeProfileEnvelope('cleared', ACCOUNT_SCHEMA_VERSION, null);
    const staged = await this.writeVerified(this.keys.stage, tombstone);
    if (!staged.ok) {
      await this.tryRemove(this.keys.stage);
      return { status: 'failed', code: staged.code, message: 'stage: ' + staged.message };
    }
    // Main tombstone is the reset commit point.
    const cleared = await this.writeVerified(this.keys.main, tombstone);
    if (!cleared.ok) {
      // Best-effort restore of the previous main bytes; old profile rows otherwise stay intact.
      const warnings: string[] = [];
      let restoreWarning: string | null;
      if (mainRaw.text !== null) {
        const restored = await this.writeVerified(this.keys.main, mainRaw.text);
        restoreWarning = restored.ok ? null : 'main_restore_failed:' + restored.message;
      } else {
        restoreWarning = await this.tryRemove(this.keys.main);
      }
      if (restoreWarning !== null) warnings.push(restoreWarning);
      const stageWarning = await this.tryRemove(this.keys.stage);
      if (stageWarning !== null) warnings.push(stageWarning);
      return { status: 'failed', code: cleared.code, message: 'main: ' + cleared.message, warnings };
    }
    const warnings: string[] = [];
    const backupRemoved = await this.tryRemove(this.keys.backup);
    if (backupRemoved !== null) warnings.push('backup_' + backupRemoved);
    const stageRemoved = await this.tryRemove(this.keys.stage);
    if (stageRemoved !== null) warnings.push('stage_' + stageRemoved);
    return { status: 'reset', warnings };
  }
}
