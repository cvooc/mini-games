import type { ClockPort as AccountClockPort, CalendarPort as AccountCalendarPort } from '../../platform/clock';
import type { IdPort as AccountIdPort } from '../../platform/ids';
import type { AccountCommand, AccountOutcome } from './commands';
import { ACCOUNT_SCHEMA_VERSION, createInitialSnapshot } from './types';
import type { AccountDefaults, AccountSnapshot } from './types';
import { applyCommitToSnapshot } from './reducer';
import { resolveAccountPolicy } from './policy';
import type { AccountPolicyInput } from './policy';
import { isSafeId } from './ad-rules';
import type { ProfileCommitRequest, ProfileCommitResult, ProfileFailureCode, ProfileLoadResult, ProfilePort, ProfileResetResult } from '../../platform/profile-port';

export type AccountPhase = 'idle' | 'loading' | 'ready' | 'onboarding' | 'unreadable' | 'load_failed';
export type SavePhase = 'clean' | 'pending' | 'saving' | 'failed';

/** Details of the ordinary-save failure currently stopping autosave (memory stays intact). */
export interface SaveFailure {
  mutationId: string;
  code: string;
  message: string;
  stage?: string;
  retryable: boolean;
  failedAt: number;
}

/**
 * Observable save state for UI05/MD07. `md07Visible` is true only while a save
 * failure exists, the player is not in combat and the warning was not dismissed.
 */
export interface SaveStatus {
  phase: SavePhase;
  dirty: boolean;
  retrying: boolean;
  failure: SaveFailure | null;
  warningDismissed: boolean;
  inCombat: boolean;
  md07Visible: boolean;
  pendingBatches: number;
  lastSavedRevision: number | null;
}

/** Payload delivered to onMd07 listeners at most once per failure episode. */
export interface Md07SaveFailedNotice {
  code: 'save_failed';
  failure: SaveFailure;
}

export interface StartupNotice {
  code: 'save_restored_from_backup';
  message: string;
}

export interface AccountLoadFailed {
  status: 'load_failed';
  message: string;
}
export type AccountLoadResult = ProfileLoadResult | AccountLoadFailed;

export interface SubmitOptions {
  /** Optional deterministic id for tests; auto-generated when omitted. */
  mutationId?: string;
}

export type SubmitResult =
  | { ok: true; mutationId: string; revision: number; snapshot: AccountSnapshot; outcomes: AccountOutcome[] }
  | { ok: false; code: string; message: string; index?: number };

export type ExclusiveCommitResult =
  | { ok: true; mutationId: string; revision: number; snapshot: AccountSnapshot; outcomes: AccountOutcome[] }
  | { ok: false; code: string; message: string; index?: number; saveCode?: string; retryable?: boolean; stage?: string };

export type ResetAccountResult =
  | { ok: true }
  | { ok: false; code: 'reset_failed' | 'busy' | 'in_progress' | string; message: string };

export interface AccountServiceOptions {
  port: ProfilePort;
  defaults?: AccountDefaults;
  policy?: AccountPolicyInput;
  id?: AccountIdPort;
  clock?: AccountClockPort;
  calendar?: AccountCalendarPort;
}

interface PendingBatch {
  mutationId: string;
  expectedRevision: number;
  commands: AccountCommand[];
  base: AccountSnapshot;
  /** True once a commit was attempted; such a batch is never coalesced. */
  attempted: boolean;
  inFlight: boolean;
  /** The single automatic retry for ordinary saves was already consumed. */
  autoRetryUsed: boolean;
}

interface ExclusiveEntry {
  mutationId: string;
  commands: AccountCommand[];
  /** Optimistic revision this transaction was prepared against. */
  baseRevision: number;
  resolve: (result: ExclusiveCommitResult) => void;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
function isSafeNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/**
 * AccountService owns the observable optimistic profile and serialises all
 * saves through ProfilePort. Ordinary game actions:
 *   - submit(): pure validation, optimistic memory update, coalescing of an
 *     unstarted tail batch, then async persistence with ONE automatic retry;
 *   - on failure: phase 'failed', dirty memory is kept, UI05/MD07 notified
 *     only at a safe point; retrySave() re-attempts the same mutationId;
 *   - commitExclusive(): ad-style transaction that is published only after it
 *     is persisted, is never auto-retried, and blocks submit() meanwhile.
 * No platform SDK or storage implementation is referenced here; only ports.
 */
export class AccountService {
  private readonly port: ProfilePort;
  private readonly defaults: AccountDefaults;
  private readonly policy;
  private readonly id: AccountIdPort | null;
  private readonly clock: AccountClockPort;
  private idCounter = 0;

  private phase: AccountPhase = 'idle';
  private snapshot: AccountSnapshot | null = null;
  private loadResult: AccountLoadResult | null = null;
  private loadPromise: Promise<AccountLoadResult> | null = null;
  private startupNotice: StartupNotice | null = null;

  private readonly pending: PendingBatch[] = [];
  private exclusive: ExclusiveEntry | null = null;
  private pumpPromise: Promise<void> | null = null;
  private retrying = false;
  private resetRequested = false;
  private resetting = false;
  private lastSavedRevision: number | null = null;

  private failure: SaveFailure | null = null;
  private failureEpisodeId: string | null = null;
  private warningDismissed = false;
  private md07Popped = false;
  private combatActive = false;

  private readonly snapshotListeners: Array<(snapshot: AccountSnapshot | null) => void> = [];
  private readonly saveListeners: Array<(status: SaveStatus) => void> = [];
  private readonly md07Listeners: Array<(notice: Md07SaveFailedNotice) => void> = [];

  constructor(options: AccountServiceOptions) {
    if (options === null || typeof options !== 'object' || options.port === undefined) {
      throw new TypeError('AccountService requires a ProfilePort');
    }
    this.port = options.port;
    this.defaults = options.defaults === undefined ? {} : options.defaults;
    const policy = options.policy;
    this.policy = resolveAccountPolicy(policy === undefined ? undefined : ({
      ad04Gold: policy.ad04Gold,
      ad04DailyLimit: policy.ad04DailyLimit,
      maxUpgradeLevel: policy.maxUpgradeLevel,
      isHeroQualified: policy.isHeroQualified,
      isAdWeaponEligible: policy.isAdWeaponEligible,
      isAdHeroEligible: policy.isAdHeroEligible,
      hasUpgradeTiers: policy.hasUpgradeTiers,
    } as AccountPolicyInput));
    this.id = options.id === undefined ? null : options.id;
    this.clock = options.clock === undefined ? { now: (): number => Date.now() } : options.clock;
  }

  // ---------------------------------------------------------------- reads

  /** Current observable profile. Treat as immutable; memory includes optimistic ordinary batches. */
  getSnapshot(): AccountSnapshot | null {
    return this.snapshot;
  }
  getPhase(): AccountPhase {
    return this.phase;
  }
  getLoadResult(): AccountLoadResult | null {
    return this.loadResult;
  }
  /** One-shot UI03 notice when the profile was recovered from the backup row. */
  takeStartupNotice(): StartupNotice | null {
    const notice = this.startupNotice;
    this.startupNotice = null;
    return notice;
  }

  getSaveStatus(): SaveStatus {
    const dirty = this.pending.length > 0 || this.exclusive !== null;
    let phase: SavePhase;
    if (this.retrying) phase = 'saving';
    else if (this.failure !== null) phase = 'failed';
    else if (!dirty) phase = 'clean';
    else phase = this.pumpPromise !== null || (this.pending.length > 0 && this.pending[0].inFlight) ? 'saving' : 'pending';
    return {
      phase,
      dirty,
      retrying: this.retrying,
      failure: this.failure === null ? null : { ...this.failure },
      warningDismissed: this.warningDismissed,
      inCombat: this.combatActive,
      md07Visible: this.isMd07Visible(),
      pendingBatches: this.pending.length + (this.exclusive === null ? 0 : 1),
      lastSavedRevision: this.lastSavedRevision,
    };
  }

  subscribe(listener: (snapshot: AccountSnapshot | null) => void): () => void {
    this.snapshotListeners.push(listener);
    return (): void => { this.removeListener(this.snapshotListeners, listener); };
  }
  subscribeSnapshot(listener: (snapshot: AccountSnapshot | null) => void): () => void {
    return this.subscribe(listener);
  }
  subscribeSave(listener: (status: SaveStatus) => void): () => void {
    this.saveListeners.push(listener);
    return (): void => { this.removeListener(this.saveListeners, listener); };
  }
  onMd07(listener: (notice: Md07SaveFailedNotice) => void): () => void {
    this.md07Listeners.push(listener);
    return (): void => { this.removeListener(this.md07Listeners, listener); };
  }

  private removeListener<T>(listeners: T[], listener: T): void {
    const index = listeners.indexOf(listener);
    if (index >= 0) listeners.splice(index, 1);
  }
  private emitSnapshot(): void {
    const listeners = this.snapshotListeners.slice();
    for (let i = 0; i < listeners.length; i += 1) {
      try { listeners[i](this.snapshot); } catch { /* listener failures must not break persistence */ }
    }
  }
  private emitSave(): void {
    const status = this.getSaveStatus();
    const listeners = this.saveListeners.slice();
    for (let i = 0; i < listeners.length; i += 1) {
      try { listeners[i](status); } catch { /* ignore */ }
    }
  }
  private emitMd07(notice: Md07SaveFailedNotice): void {
    const listeners = this.md07Listeners.slice();
    for (let i = 0; i < listeners.length; i += 1) {
      try { listeners[i](notice); } catch { /* ignore */ }
    }
  }

  private nextId(prefix: string): string {
    if (this.id !== null) return this.id.next(prefix);
    this.idCounter += 1;
    return prefix + '-' + String(this.idCounter);
  }

  private isMd07Visible(): boolean {
    return this.failure !== null && !this.combatActive && !this.warningDismissed;
  }
  /** Emits MD07 once when a failure becomes visible at a safe point. */
  private refreshMd07(): void {
    if (this.failure === null || this.combatActive || this.warningDismissed || this.md07Popped) return;
    this.md07Popped = true;
    this.emitMd07({ code: 'save_failed', failure: { ...this.failure } });
  }

  // ---------------------------------------------------------------- loading

  /**
   * Loads the stored profile. Safe to call again after load_failed/unreadable;
   * never overwrites unsaved in-memory changes (returns the current result).
   */
  load(): Promise<AccountLoadResult> {
    if (this.loadPromise !== null) return this.loadPromise;
    if (this.resetting || this.hasUnsavedMemory()) {
      return Promise.resolve(this.loadResult === null ? { status: 'load_failed', message: 'load is not available while changes or a reset are pending' } : this.loadResult);
    }
    const run = this.loadInternal();
    this.loadPromise = run;
    run.then((): void => { if (this.loadPromise === run) this.loadPromise = null; }, (): void => { if (this.loadPromise === run) this.loadPromise = null; });
    return run;
  }

  private hasUnsavedMemory(): boolean {
    return this.pending.length > 0 || this.exclusive !== null || this.pumpPromise !== null || this.failure !== null;
  }

  private async loadInternal(): Promise<AccountLoadResult> {
    this.phase = 'loading';
    this.emitSave();
    this.emitSnapshot();
    let result: AccountLoadResult;
    try {
      result = await this.port.load();
    } catch (error) {
      result = { status: 'load_failed', message: describeError(error) };
    }
    this.loadPromise = null;
    this.loadResult = result;
    this.clearFailureFlags();
    this.lastSavedRevision = null;
    this.startupNotice = null;
    if (result.status === 'loaded') {
      this.snapshot = result.snapshot;
      this.phase = 'ready';
      this.lastSavedRevision = result.snapshot.revision;
      if (result.recoveredFromBackup) {
        this.startupNotice = {
          code: 'save_restored_from_backup',
          message: 'The latest profile was unreadable; restored the previous saved backup. Progress since the last save may be missing.',
        };
      }
    } else if (result.status === 'missing') {
      this.snapshot = null;
      this.phase = 'onboarding';
      this.lastSavedRevision = 0;
    } else if (result.status === 'unreadable') {
      this.snapshot = null;
      this.phase = 'unreadable';
    } else {
      this.snapshot = null;
      this.phase = 'load_failed';
    }
    this.emitSave();
    this.emitSnapshot();
    return result;
  }

  // ---------------------------------------------------------------- submit

  /**
   * Validates commands against the latest optimistic snapshot and queues a save.
   * The returned snapshot/revision are optimistic; persistence happens async.
   * An unstarted tail batch is superseded (coalesced) by this submit.
   */
  submit(commands: readonly AccountCommand[], options?: SubmitOptions): SubmitResult {
    let mutationId: string;
    if (options !== undefined && options !== null && options.mutationId !== undefined) {
      if (!isSafeId(options.mutationId)) return { ok: false, code: 'invalid_mutation', message: 'mutationId must be a safe identifier' };
      mutationId = options.mutationId;
    } else {
      mutationId = this.nextId('mutation');
    }
    if (!Array.isArray(commands)) return { ok: false, code: 'invalid_command', message: 'commands must be an array' };
    if (this.resetting || this.exclusive !== null) {
      return { ok: false, code: 'transaction_locked', message: 'An exclusive transaction or reset is in progress; retry when it finishes' };
    }
    if (this.phase !== 'ready' && this.phase !== 'onboarding') {
      return { ok: false, code: 'not_ready', message: 'Account is not ready (phase: ' + this.phase + ')' };
    }
    if (this.phase === 'ready' && this.snapshot === null) {
      return { ok: false, code: 'not_ready', message: 'Account profile is not loaded' };
    }

    const tail = this.pending.length > 0 ? this.pending[this.pending.length - 1] : null;
    if (tail !== null && !tail.attempted && !tail.inFlight && this.failure === null) {
      // Supersede the not-yet-attempted tail: one revision increment for the merged batch.
      const mergedCommands = tail.commands.concat(commands as AccountCommand[]);
      const merged = applyCommitToSnapshot(tail.base, { mutationId, expectedRevision: tail.expectedRevision, commands: mergedCommands }, this.policy);
      if (merged.status === 'rejected') return { ok: false, code: merged.code, message: merged.message, index: merged.index };
      if (merged.status !== 'applied') return { ok: false, code: merged.status === 'duplicate' ? 'duplicate_mutation' : 'revision_conflict', message: 'Could not apply commands to the pending batch' };
      const previousSnapshot = this.snapshot;
      let newOutcomes: AccountOutcome[] = merged.outcomes.slice();
      if (previousSnapshot !== null) {
        const newOnly = applyCommitToSnapshot(previousSnapshot, { mutationId, expectedRevision: previousSnapshot.revision, commands }, this.policy);
        if (newOnly.status === 'applied') newOutcomes = newOnly.outcomes.slice();
      }
      const replacement: PendingBatch = {
        mutationId, expectedRevision: tail.expectedRevision, commands: mergedCommands, base: tail.base,
        attempted: false, inFlight: false, autoRetryUsed: false,
      };
      this.pending[this.pending.length - 1] = replacement;
      this.snapshot = merged.snapshot;
      this.emitSnapshot();
      this.emitSave();
      return { ok: true, mutationId, revision: merged.revision, snapshot: merged.snapshot, outcomes: newOutcomes.slice() };
    }

    const base = this.snapshot === null ? createInitialSnapshot(this.defaults) : this.snapshot;
    const applied = applyCommitToSnapshot(base, { mutationId, expectedRevision: base.revision, commands }, this.policy);
    if (applied.status === 'rejected') return { ok: false, code: applied.code, message: applied.message, index: applied.index };
    if (applied.status !== 'applied') {
      return { ok: false, code: applied.status === 'duplicate' ? 'duplicate_mutation' : 'revision_conflict', message: 'Mutation could not be applied to the current profile' };
    }
    const batch: PendingBatch = {
      mutationId, expectedRevision: base.revision, commands: commands.slice(), base,
      attempted: false, inFlight: false, autoRetryUsed: false,
    };
    this.pending.push(batch);
    this.snapshot = applied.snapshot;
    this.emitSnapshot();
    this.emitSave();
    if (this.failure === null) this.startPump();
    return { ok: true, mutationId, revision: applied.revision, snapshot: applied.snapshot, outcomes: applied.outcomes.slice() };
  }

  // ---------------------------------------------------------------- pump

  private startPump(): Promise<void> {
    if (this.pumpPromise !== null) return this.pumpPromise;
    let tracked: Promise<void>;
    tracked = this.runPump().then((): void => undefined, (): void => undefined).then((): void => {
      if (this.pumpPromise === tracked) this.pumpPromise = null;
      if (this.retrying) {
        this.retrying = false;
        this.emitSave();
      }
      if (this.failure === null && !this.resetting && !this.resetRequested && (this.pending.length > 0 || this.exclusive !== null)) {
        void this.startPump();
      }
    });
    this.pumpPromise = tracked;
    return tracked;
  }

  private async runPump(): Promise<void> {
    for (;;) {
      if (this.resetRequested || this.failure !== null) break;
      if (this.pending.length > 0) {
        await this.processOrdinary(this.pending[0]);
        if (this.failure !== null && this.exclusive !== null) this.failExclusiveBlocked();
        continue;
      }
      if (this.exclusive !== null) {
        await this.processExclusive(this.exclusive);
        continue;
      }
      break;
    }
  }

  private failExclusiveBlocked(): void {
    const entry = this.exclusive;
    if (entry === null) return;
    this.exclusive = null;
    this.emitSave();
    entry.resolve({
      ok: false, code: 'blocked_by_unsaved_changes', retryable: false,
      message: 'An earlier ordinary save failed; resolve the save failure before retrying this transaction',
    });
  }

  private async callPortCommit(mutationId: string, expectedRevision: number, commands: readonly AccountCommand[]): Promise<ProfileCommitResult> {
    try {
      return await this.port.commit({ mutationId, expectedRevision, commands });
    } catch (error) {
      const code: ProfileFailureCode = 'storage_exception';
      return { status: 'failed', mutationId, code, message: describeError(error), retryable: true, stage: 'read' };
    }
  }

  private async processOrdinary(batch: PendingBatch): Promise<void> {
    batch.attempted = true;
    batch.inFlight = true;
    this.emitSave();
    for (;;) {
      const result = await this.callPortCommit(batch.mutationId, batch.expectedRevision, batch.commands);
      if (result.status === 'failed' && result.retryable && !batch.autoRetryUsed && !this.resetRequested) {
        // One automatic retry for ordinary saves only; exclusive transactions never come here.
        batch.autoRetryUsed = true;
        this.emitSave();
        continue;
      }
      if (result.status === 'failed') {
        batch.inFlight = false;
        this.setFailure(batch, result.code, result.message, result.stage, result.retryable);
        return;
      }
      batch.inFlight = false;
      this.handleOrdinaryResult(batch, result);
      return;
    }
  }

  private handleOrdinaryResult(batch: PendingBatch, result: ProfileCommitResult): void {
    if (result.status === 'committed' || result.status === 'duplicate') {
      const index = this.pending.indexOf(batch);
      if (index >= 0) this.pending.splice(index, 1);
      this.lastSavedRevision = result.revision;
      // With later pending batches the optimistic snapshot already contains them; otherwise adopt the persisted snapshot.
      if (this.pending.length === 0) this.snapshot = result.snapshot;
      if (this.phase === 'onboarding') this.phase = 'ready';
      this.clearFailureFlags();
      this.emitSnapshot();
      this.emitSave();
      return;
    }
    if (result.status === 'conflict') {
      this.setFailure(batch, 'revision_conflict', 'Save conflict: stored revision ' + String(result.currentRevision) + ' does not match expected ' + String(result.expectedRevision), undefined, false);
      return;
    }
    if (result.status === 'rejected') {
      this.setFailure(batch, 'save_rejected_' + result.code, 'Save was rejected: ' + result.message, undefined, false);
      return;
    }
    this.setFailure(batch, 'storage_exception', 'Unexpected commit result', undefined, false);
  }

  private setFailure(batch: PendingBatch, code: string, message: string, stage: string | undefined, retryable: boolean): void {
    // failureEpisodeId survives a retrySave() that temporarily clears `failure` so a re-failure of the same head batch
    // keeps the dismissal/MD07-popped flags of that episode. Success clears it in clearFailureFlags().
    const sameEpisode = this.failureEpisodeId === batch.mutationId;
    this.failure = { mutationId: batch.mutationId, code, message, stage, retryable, failedAt: this.clock.now() };
    if (stage === undefined) delete (this.failure as { stage?: string }).stage;
    if (!sameEpisode) {
      this.failureEpisodeId = batch.mutationId;
      this.warningDismissed = false;
      this.md07Popped = false;
    }
    this.refreshMd07();
    this.emitSave();
  }

  private clearFailureFlags(): void {
    this.failure = null;
    this.failureEpisodeId = null;
    this.warningDismissed = false;
    this.md07Popped = false;
  }

  // ---------------------------------------------------------------- exclusive

  /**
   * Queues an exclusive (ad-style) transaction. Its candidate is built on the
   * latest optimistic snapshot, becomes visible only after persistence succeeds,
   * and is never auto-retried. While queued/in-flight, submit() is rejected with
   * 'transaction_locked'. If an earlier ordinary batch cannot be saved, the
   * exclusive is settled with 'blocked_by_unsaved_changes'.
   */
  commitExclusive(commands: readonly AccountCommand[], options: { mutationId: string }): Promise<ExclusiveCommitResult> {
    return new Promise<ExclusiveCommitResult>((resolve) => {
      const fail = (code: string, message: string, index?: number): void => {
        const result: ExclusiveCommitResult = { ok: false, code, message };
        if (index !== undefined) result.index = index;
        resolve(result);
      };
      if (this.resetting) { fail('transaction_locked', 'A reset is in progress'); return; }
      if (this.phase !== 'ready' || this.snapshot === null) { fail('not_ready', 'Account must be loaded and ready for an exclusive transaction'); return; }
      if (this.exclusive !== null) { fail('transaction_locked', 'Another exclusive transaction is already queued'); return; }
      if (options === null || typeof options !== 'object' || !isSafeId(options.mutationId)) { fail('invalid_mutation', 'mutationId must be a safe identifier'); return; }
      if (!Array.isArray(commands)) { fail('invalid_command', 'commands must be an array'); return; }
      if (this.failure !== null) { fail('blocked_by_unsaved_changes', 'Resolve the pending save failure before retrying this transaction'); return; }
      const base = this.snapshot;
      const mutationId = options.mutationId;
      const preview = applyCommitToSnapshot(base, { mutationId, expectedRevision: base.revision, commands }, this.policy);
      if (preview.status === 'rejected') { fail(preview.code, preview.message, preview.index); return; }
      if (preview.status === 'conflict') { fail('revision_conflict', 'Exclusive transaction base is stale'); return; }
      const entry: ExclusiveEntry = { mutationId, commands: commands.slice(), baseRevision: base.revision, resolve };
      this.exclusive = entry;
      this.emitSave();
      void this.startPump();
    });
  }

  private async processExclusive(entry: ExclusiveEntry): Promise<void> {
    let result: ProfileCommitResult;
    try {
      result = await this.port.commit({ mutationId: entry.mutationId, expectedRevision: entry.baseRevision, commands: entry.commands });
    } catch (error) {
      result = { status: 'failed', mutationId: entry.mutationId, code: 'storage_exception', message: describeError(error), retryable: true, stage: 'read' };
    }
    if (this.exclusive !== entry) {
      // Defensive: only the owning entry may settle itself.
      return;
    }
    this.exclusive = null;
    if (result.status === 'committed' || result.status === 'duplicate') {
      this.snapshot = result.snapshot;
      this.lastSavedRevision = result.revision;
      this.phase = 'ready';
      this.emitSnapshot();
      this.emitSave();
      entry.resolve({
        ok: true, mutationId: entry.mutationId, revision: result.revision, snapshot: result.snapshot,
        outcomes: result.status === 'committed' ? result.outcomes.slice() : [],
      });
      return;
    }
    this.emitSave();
    if (result.status === 'failed') {
      entry.resolve({ ok: false, code: 'save_failed', saveCode: result.code, message: result.message, retryable: result.retryable, stage: result.stage });
      return;
    }
    if (result.status === 'conflict') {
      entry.resolve({ ok: false, code: 'revision_conflict', message: 'Save conflict: stored revision ' + String(result.currentRevision) + ' does not match expected ' + String(result.expectedRevision), retryable: false });
      return;
    }
    if (result.status === 'rejected') {
      entry.resolve({ ok: false, code: result.code, message: result.message, index: result.index, retryable: false });
      return;
    }
    entry.resolve({ ok: false, code: 'storage_exception', message: 'Unexpected commit result', retryable: false });
  }

  // ---------------------------------------------------------------- retry / MD07 / safe point

  /**
   * Retry the failed ordinary head batch (same mutationId / commands) and any
   * later pending batches. Does not bypass an in-flight exclusive transaction.
   * Re-failing the same head batch does not reset a dismissed warning or re-pop MD07.
   */
  retrySave(): Promise<{ ok: boolean; saveStatus: SaveStatus }> {
    if (this.resetting) return Promise.resolve({ ok: false, saveStatus: this.getSaveStatus() });
    if (this.retrying && this.pumpPromise !== null) {
      return this.pumpPromise.then((): { ok: boolean; saveStatus: SaveStatus } => {
        return { ok: this.failure === null && this.pending.length === 0 && this.exclusive === null, saveStatus: this.getSaveStatus() };
      });
    }
    if (this.pending.length === 0 && this.failure === null) {
      const active = this.pumpPromise;
      if (active !== null) {
        return active.then((): { ok: boolean; saveStatus: SaveStatus } => {
          return { ok: this.failure === null && this.pending.length === 0 && this.exclusive === null, saveStatus: this.getSaveStatus() };
        });
      }
      return Promise.resolve({ ok: this.exclusive === null, saveStatus: this.getSaveStatus() });
    }
    // Clear the blocking failure so the pump may attempt the retained head batch again with the same mutationId.
    // The episode id/flags stay until success (clearFailureFlags) or a different episode fails.
    this.failure = null;
    this.retrying = true;
    this.emitSave();
    const done = this.startPump();
    return done.then((): { ok: boolean; saveStatus: SaveStatus } => {
      return { ok: this.failure === null && this.pending.length === 0 && this.exclusive === null, saveStatus: this.getSaveStatus() };
    });
  }

  /** Marks whether combat is active. MD07 is suppressed during combat and shown at the next safe point. */
  setCombatActive(active: boolean): void {
    const next = active === true;
    if (this.combatActive === next) return;
    this.combatActive = next;
    if (!next) this.refreshMd07();
    this.emitSave();
  }

  /**
   * Leaves combat (safe point). A pending save failure becomes visible and pops
   * MD07 once. Returns true when MD07 is visible as a result of this call.
   */
  enterSafePoint(): boolean {
    this.combatActive = false;
    this.refreshMd07();
    this.emitSave();
    return this.isMd07Visible();
  }

  /** Hides the current warning; the failure and dirty memory remain until a save succeeds. */
  dismissSaveFailure(): void {
    if (this.warningDismissed) return;
    this.warningDismissed = true;
    this.emitSave();
  }

  // ---------------------------------------------------------------- reset

  /**
   * Waits for the in-flight batch, stops the save pump and resets the stored
   * profile and memory to a fresh onboarding state. On failure memory and
   * stored rows are kept for recovery; no automatic save is started for a
   * currently failed batch. Works on unreadable profiles (explicit wipe).
   */
  async resetAccount(): Promise<ResetAccountResult> {
    if (this.resetting) return { ok: false, code: 'in_progress', message: 'A reset is already in progress' };
    if (this.phase === 'loading' || this.phase === 'idle') {
      return { ok: false, code: 'busy', message: 'The account is busy loading; retry reset after loading finishes' };
    }
    this.resetting = true;
    this.resetRequested = true;
    try {
      const activePump = this.pumpPromise;
      if (activePump !== null) await activePump;
      let result: ProfileResetResult;
      try {
        result = await this.port.reset();
      } catch (error) {
        result = { status: 'failed', code: 'reset_failed', message: describeError(error) };
      }
      if (result.status === 'reset') {
        const abandoned = this.exclusive;
        this.exclusive = null;
        this.pending.length = 0;
        this.clearFailureFlags();
        this.retrying = false;
        this.resetRequested = false;
        this.resetting = false;
        this.snapshot = null;
        this.phase = 'onboarding';
        this.loadResult = { status: 'missing' };
        this.startupNotice = null;
        this.lastSavedRevision = 0;
        this.emitSnapshot();
        this.emitSave();
        if (abandoned !== null) {
          abandoned.resolve({ ok: false, code: 'reset_in_progress', retryable: false, message: 'The account was reset before this transaction could be saved; the reward was not granted' });
        }
        return { ok: true };
      }
      this.resetRequested = false;
      this.resetting = false;
      const message = result.warnings && result.warnings.length > 0 ? result.message + ' (' + result.warnings.join('; ') + ')' : result.message;
      this.emitSave();
      // Resume persisting retained dirty memory only when no failure is blocking and no exclusive was waiting behind it.
      if (this.failure === null && (this.pending.length > 0 || this.exclusive !== null)) {
        void this.startPump();
      }
      return { ok: false, code: 'reset_failed', message };
    } finally {
      if (this.resetting) {
        this.resetting = false;
        this.resetRequested = false;
        this.emitSave();
      }
    }
  }
}

export { ACCOUNT_SCHEMA_VERSION };
