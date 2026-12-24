/** Local profile backend: official LocalProfileStore + pure account reducer.
 * Thin persistence/save-status coordinator (docs/13 §7.4); rule validation lives in core/account.
 * No cc imports so unit tests run in Node. */
import { LocalProfileStore } from '../platform/local-profile-store';
import type { ProfileLoadResult, ProfileLoadLoaded } from '../platform/profile-port';
import { StorageDeviceStore, MemoryStorage } from '../platform/storage';
import type { StorageLike, DeviceStore } from '../platform/storage';
import { applyAccountCommands } from '../core/account/reducer';
import { checkAdEligibility } from '../core/account/ad-rules';
import { createInitialSnapshot } from '../core/account/types';
import type { AccountSnapshot, AdKind, SettingValue } from '../core/account/types';
import type { AccountCommand, AccountOutcome } from '../core/account/commands';
import type { AccountPolicyInput } from '../core/account/policy';
import { getMetaRuntime } from './metaAuthority';

export type BackendPhase = 'loading' | 'onboarding' | 'ready' | 'unreadable' | 'load_failed';
export interface SaveFailure { code: string; message: string; at: number }
export interface SaveStatus { phase: 'clean'|'pending'|'saving'|'failed'; dirty: boolean; retrying: boolean; failure: SaveFailure | null; md07Visible: boolean; warningDismissed: boolean; inCombat: boolean }
export type SubmitResult = { ok: true; outcomes: AccountOutcome[]; revision: number; snapshot: AccountSnapshot } | { ok: false; code: string; message: string };
export type ExclusiveResult = { ok: true; revision: number; snapshot: AccountSnapshot } | { ok: false; code: string; message: string; saveCode?: string; retryable?: boolean; stage?: string };
export type RetryResult = { ok: boolean; saveStatus: SaveStatus };
export interface BackendOptions { storage?: StorageLike; devMock?: boolean; policy?: AccountPolicyInput; defaults?: Record<string, unknown> }

export function buildDefaults(): { starterHeroIds: string[]; starterWeaponIds: string[]; starterPassiveIds: string[]; starterStageIds: string[] } {
  const d = getMetaRuntime().accountDefaults();
  return {
    starterHeroIds: [...(d.starterHeroIds ?? [])],
    starterWeaponIds: [...(d.starterWeaponIds ?? [])],
    starterPassiveIds: [...(d.starterPassiveIds ?? [])],
    starterStageIds: [...(d.starterStageIds ?? [])],
  };
}
export function settingsOrDefaults(snapshot: AccountSnapshot): Record<string, string|number|boolean> {
  const s = snapshot.settings ?? {};
  return { music: true, sfx: true, screenShake: true, damageNumbers: true, highContrast: true, ...s };
}
function errText(e: unknown): string { return e instanceof Error ? e.message : String(e); }
function isLoadedRes(r: ProfileLoadResult): r is ProfileLoadLoaded { return r.status === 'loaded'; }

interface PendingBatch { mutationId: string; commands: AccountCommand[]; }

export class LocalAccountBackend {
  private store: LocalProfileStore;
  private storage: StorageLike;
  private defaults: ReturnType<typeof buildDefaults>;
  private policy: AccountPolicyInput;
  private snapshot: AccountSnapshot;
  private persistedRevision = 0;
  private phase: BackendPhase = 'loading';
  private loadError = '';
  private queue: PendingBatch[] = [];
  private processing = false;
  private exclusiveBusy = false;
  private seq = 0;
  private snapshotListeners = new Set<(s: AccountSnapshot) => void>();
  private saveListeners = new Set<(s: SaveStatus) => void>();
  private nextSaveStatus(): SaveStatus { return { phase: this.status.phase, dirty: this.queue.length > 0, retrying: this.status.retrying, failure: this.status.failure ? { ...this.status.failure } : null, md07Visible: this.status.md07Visible, warningDismissed: this.status.warningDismissed, inCombat: this.status.inCombat }; }
  private status: SaveStatus = { phase: 'clean', dirty: false, retrying: false, failure: null, md07Visible: false, warningDismissed: false, inCombat: false };
  readonly devFaults = { saveFail: false, loadFail: false };
  readonly devMock: boolean;

  constructor(options: BackendOptions = {}) {
    this.devMock = Boolean(options.devMock);
    this.policy = options.policy ?? getMetaRuntime().accountPolicy();
    this.defaults = buildDefaults();
    const base = options.storage ?? getWindowStorage();
    this.storage = wrapFaultStorage(base, this.devFaults);
    const device: DeviceStore = new StorageDeviceStore(this.storage);
    // Pass the assembled account policy (AD02/AD03 hooks, upgrade tiers, hire qualification) into the store's commit validation; otherwise only the reducer would see it and persisted ad rewards would be rejected.
    this.store = new LocalProfileStore({ device, defaults: { ...this.defaults }, policy: this.policy });
    this.snapshot = createInitialSnapshot(this.defaults);
  }
  getPhase(): BackendPhase { return this.phase; }
  getLoadError(): string { return this.loadError; }
  getPersistedRevision(): number { return this.persistedRevision; }
  getSnapshot(): AccountSnapshot { return this.snapshot; }
  subscribe(fn: (s: AccountSnapshot) => void): () => void { this.snapshotListeners.add(fn); return () => { this.snapshotListeners.delete(fn); }; }
  subscribeSave(fn: (s: SaveStatus) => void): () => void { this.saveListeners.add(fn); return () => { this.saveListeners.delete(fn); }; }
  private emitSnapshot(): void { for (const fn of Array.from(this.snapshotListeners)) { try { fn(this.snapshot); } catch { /* listener failure must not break account */ } } }
  private emitSave(): void { const s = this.nextSaveStatus(); for (const fn of Array.from(this.saveListeners)) { try { fn(s); } catch { /* ignore */ } } }
  getSaveStatus(): SaveStatus { return this.nextSaveStatus(); }
  setCombatActive(v: boolean): void { this.status.inCombat = Boolean(v); if (v === false && this.status.phase === 'failed' && !this.status.md07Visible && this.queue.length > 0) { this.enterSafePoint(); } this.emitSave(); }
  enterSafePoint(): boolean {
    if (this.queue.length === 0 || this.status.phase !== 'failed') return false;
    if (this.status.inCombat || this.status.warningDismissed) return false;
    if (!this.status.md07Visible) { this.status.md07Visible = true; this.emitSave(); }
    return true;
  }
  dismissSaveFailure(): void { this.status.md07Visible = false; this.status.warningDismissed = true; this.emitSave(); }
  hasPendingOrdinaryFailure(): boolean { return this.queue.length > 0 && this.status.phase === 'failed'; }

  async load(): Promise<void> {
    this.phase = 'loading'; this.loadError = ''; this.emitSnapshot();
    try {
      if (this.devFaults.loadFail) throw new Error('开发模式故障注入：读取失败');
      const result = await this.store.load();
      if (isLoadedRes(result)) {
        this.snapshot = result.snapshot as AccountSnapshot;
        this.persistedRevision = result.snapshot.revision;
        this.phase = this.snapshot.settings && this.snapshot.settings.onboarded ? 'ready' : 'onboarding';
      } else if (result.status === 'missing') {
        this.snapshot = createInitialSnapshot(this.defaults);
        this.persistedRevision = 0; this.phase = 'onboarding';
      } else {
        this.snapshot = createInitialSnapshot(this.defaults);
        this.persistedRevision = 0; this.phase = 'unreadable';
        this.loadError = '本机存档无法读取（' + String((result as any).reason ?? 'unreadable') + '）';
      }
    } catch (e) { this.loadError = errText(e); this.phase = 'load_failed'; }
    this.status = { phase: 'clean', dirty: false, retrying: false, failure: null, md07Visible: false, warningDismissed: false, inCombat: false };
    this.emitSnapshot(); this.emitSave();
  }
  async retryLoad(): Promise<void> { await this.load(); }
  nextMutationId(prefix = 'm'): string { this.seq += 1; return prefix + '-' + Date.now().toString(36) + '-' + this.seq.toString(36); }

  submit(commands: AccountCommand[], opts: { mutationId?: string } = {}): SubmitResult {
    if (this.exclusiveBusy) return { ok: false, code: 'transaction_locked', message: '正在处理奖励发放，请稍候' };
    let result: any;
    try { result = applyAccountCommands(this.snapshot, commands, this.policy); } catch (e) { return { ok: false, code: 'reducer_error', message: errText(e) }; }
    if (!result || !result.ok) return { ok: false, code: String(result?.code ?? 'rejected'), message: String(result?.message ?? '操作未通过校验') };
    this.snapshot = result.snapshot as AccountSnapshot;
    const mutationId = opts.mutationId ?? this.nextMutationId();
    this.queue.push({ mutationId, commands: commands.map(c => ({ ...c })) });
    if (this.status.warningDismissed) this.status.warningDismissed = false;
    this.status.phase = 'pending'; this.status.dirty = true; this.status.retrying = false;
    this.emitSnapshot(); this.emitSave();
    void this.processQueue();
    return { ok: true, outcomes: result.outcomes ?? [], revision: this.snapshot.revision, snapshot: this.snapshot };
  }

  private async commitOnce(batch: PendingBatch): Promise<any> {
    return this.store.commit({ mutationId: batch.mutationId, expectedRevision: this.persistedRevision, commands: batch.commands });
  }
  private async processQueue(): Promise<void> {
    if (this.processing || this.exclusiveBusy) return;
    this.processing = true;
    try {
      while (this.queue.length > 0) {
        const head = this.queue[0]!;
        this.status.phase = 'saving'; this.status.retrying = false; this.emitSave();
        let res = await this.commitOnce(head);
        if (res.status === 'failed') {
          // Auto-retry exactly once for ordinary saves.
          this.status.retrying = true; this.emitSave();
          res = await this.commitOnce(head);
        }
        if (res.status === 'committed' || res.status === 'duplicate') {
          this.queue.shift(); this.persistedRevision = res.revision; this.status.retrying = false; continue;
        }
        this.status.phase = 'failed'; this.status.retrying = false;
        this.status.failure = { code: String(res.code ?? res.status ?? 'save_failed'), message: String(res.message ?? '无法写入本机存档'), at: Date.now() };
        this.status.md07Visible = false; this.status.warningDismissed = false;
        this.emitSave(); break;
      }
      if (this.queue.length === 0) { this.status.phase = 'clean'; this.status.failure = null; this.status.retrying = false; this.status.md07Visible = false; }
    } catch (e) {
      this.status.phase = 'failed'; this.status.retrying = false;
      this.status.failure = { code: 'exception', message: errText(e), at: Date.now() };
    } finally { this.processing = false; this.emitSave(); }
  }

  /** Manual retry from MD07: one attempt for the failed head batch; never replay rules. */
  async retrySave(): Promise<RetryResult> {
    if (this.processing || this.exclusiveBusy) return { ok: false, saveStatus: this.getSaveStatus() };
    if (this.queue.length === 0) { this.status.phase = 'clean'; this.status.failure = null; this.status.md07Visible = false; this.emitSave(); return { ok: true, saveStatus: this.getSaveStatus() }; }
    this.processing = true; this.status.retrying = true; this.status.phase = 'saving'; this.emitSave();
    try {
      const head = this.queue[0]!;
      const res = await this.commitOnce(head);
      if (res.status === 'committed' || res.status === 'duplicate') {
        this.queue.shift(); this.persistedRevision = res.revision;
        this.status.phase = 'pending'; this.status.retrying = false;
        // Flush any later queued batches in order (ordinary auto-retry rules resume).
        while (this.queue.length > 0) {
          const h = this.queue[0]!;
          let r = await this.commitOnce(h);
          if (r.status === 'failed') r = await this.commitOnce(h);
          if (r.status === 'committed' || r.status === 'duplicate') { this.queue.shift(); this.persistedRevision = r.revision; continue; }
          this.status.phase = 'failed';
          this.status.failure = { code: String(r.code ?? 'save_failed'), message: String(r.message ?? '无法写入本机存档') + '，仍无法保存，本次进度可能未保存', at: Date.now() };
          this.status.md07Visible = true; this.status.warningDismissed = false;
          this.processing = false; this.emitSave(); return { ok: false, saveStatus: this.getSaveStatus() };
        }
        this.status.phase = 'clean'; this.status.failure = null; this.status.retrying = false; this.status.md07Visible = false; this.status.warningDismissed = false;
        this.processing = false; this.emitSave(); return { ok: true, saveStatus: this.getSaveStatus() };
      }
      this.status.phase = 'failed'; this.status.retrying = false;
      const prev = this.status.failure?.message ?? '';
      const extra = prev.includes('仍无法保存') ? '' : '；仍无法保存，本次进度可能未保存';
      this.status.failure = { code: String(res.code ?? res.status ?? 'save_failed'), message: String(res.message ?? '无法写入本机存档') + extra, at: Date.now() };
      this.status.md07Visible = true; this.status.warningDismissed = false;
      this.processing = false; this.emitSave(); return { ok: false, saveStatus: this.getSaveStatus() };
    } catch (e) {
      this.processing = false; this.status.phase = 'failed'; this.status.retrying = false;
      this.status.failure = { code: 'exception', message: errText(e) + '；仍无法保存，本次进度可能未保存', at: Date.now() };
      this.status.md07Visible = true; this.emitSave(); return { ok: false, saveStatus: this.getSaveStatus() };
    }
  }

  // Expose an atomic exclusive commit for ad rewards (MD09 handling).
  async commitExclusive(commands: AccountCommand[], opts: { mutationId: string }): Promise<ExclusiveResult> {
    // Wait for earlier ordinary batches to drain (auto-retry once each).
    if (this.processing) await waitFor(() => !this.processing);
    if (this.queue.length > 0) {
      // Earlier ordinary save still pending/failed: try one immediate retry pass (no MD07 for ads).
      const ok = await this.flushForExclusive();
      if (!ok) return { ok: false, code: 'save_failed', saveCode: 'previous_save_failed', retryable: true, message: '先前的普通存档尚未保存，请先在存档提示中重试保存' };
    }
    if (this.exclusiveBusy) return { ok: false, code: 'transaction_locked', message: '正在处理奖励发放，请稍候' };
    let cand: any;
    try { cand = applyAccountCommands(this.snapshot, commands, this.policy); } catch (e) { return { ok: false, code: 'reducer_error', message: errText(e) }; }
    if (!cand || !cand.ok) return { ok: false, code: String(cand?.code ?? 'rejected'), message: String(cand?.message ?? '奖励校验失败') };
    this.exclusiveBusy = true;
    try {
      let res: any;
      try { res = await this.store.commit({ mutationId: opts.mutationId, expectedRevision: this.persistedRevision, commands }); }
      catch (e) { return { ok: false, code: 'save_failed', saveCode: 'storage_exception', retryable: true, stage: 'read', message: errText(e) }; }
      if (res.status === 'committed' || res.status === 'duplicate') {
        this.persistedRevision = res.revision;
        // Apply the candidate on top of current optimistic memory (no other submits ran while exclusiveBusy).
        this.snapshot = cand.snapshot as AccountSnapshot;
        this.status.failure = null; this.status.md07Visible = false;
        this.emitSnapshot(); this.emitSave();
        return { ok: true, revision: res.revision, snapshot: this.snapshot };
      }
      if (res.status === 'rejected') return { ok: false, code: String(res.code ?? 'rejected'), message: String(res.message ?? '奖励校验失败') };
      if (res.status === 'conflict') return { ok: false, code: 'revision_conflict', message: String(res.message ?? '存档版本冲突'), retryable: false };
      return {
        ok: false, code: 'save_failed', saveCode: String(res.code ?? res.status ?? 'write_failed'),
        message: String(res.message ?? '保存失败，奖励尚未发放'), retryable: res.retryable === true,
        stage: typeof res.stage === 'string' ? res.stage : undefined,
      };
    } finally { this.exclusiveBusy = false; }
  }
  private async flushForExclusive(): Promise<boolean> {
    if (this.processing) await waitFor(() => !this.processing);
    if (this.queue.length === 0) return true;
    // One flush attempt of the current failed head, then continue in order.
    this.processing = true;
    try {
      while (this.queue.length > 0) {
        const h = this.queue[0]!; let r = await this.commitOnce(h);
        if (r.status === 'failed') r = await this.commitOnce(h);
        if (r.status === 'committed' || r.status === 'duplicate') { this.queue.shift(); this.persistedRevision = r.revision; continue; }
        this.status.phase = 'failed'; this.status.failure = { code: String(r.code ?? 'save_failed'), message: String(r.message ?? '无法写入本机存档'), at: Date.now() };
        return false;
      }
      this.status.phase = 'clean'; this.status.failure = null; this.status.md07Visible = false; this.emitSave(); return true;
    } catch { return false; } finally { this.processing = false; }
  }

  /** Moves onboarding gate; setting persists like any other mutation. */
  async resetAccount(): Promise<{ ok: true } | { ok: false; code: string; message: string }> {
    if (this.processing || this.exclusiveBusy) return { ok: false, code: 'transaction_locked', message: '正在保存，请稍后再试' };
    try {
      const res = await this.store.reset({});
      if (res.status !== 'reset') return { ok: false, code: String((res as any).code ?? 'reset_failed'), message: String((res as any).message ?? '重置失败') };
      this.queue = []; this.persistedRevision = 0; this.snapshot = createInitialSnapshot(this.defaults);
      this.status = { phase: 'clean', dirty: false, retrying: false, failure: null, md07Visible: false, warningDismissed: false, inCombat: false };
      this.phase = 'onboarding'; this.emitSnapshot(); this.emitSave(); return { ok: true };
    } catch (e) { return { ok: false, code: 'exception', message: errText(e) }; }
  }
  setPhaseForOnboarding(): void { this.phase = 'onboarding'; }
  enterReady(): void { this.phase = 'ready'; }
}

function waitFor(pred: () => boolean): Promise<void> { return new Promise(resolve => { const check = () => { if (pred()) resolve(); else setTimeout(check, 4); }; check(); }); }

function getWindowStorage(): StorageLike {
  try {
    const g: any = typeof window !== 'undefined' ? window : undefined;
    if (g && g.localStorage && typeof g.localStorage.getItem === 'function') return g.localStorage as StorageLike;
  } catch { /* blocked storage */ }
  return new MemoryStorage();
}

function wrapFaultStorage(base: StorageLike, faults: { saveFail: boolean; loadFail: boolean }): StorageLike {
  return {
    getItem(k: string): string | null { if (faults.loadFail) throw new Error('开发模拟：读取存储失败'); return base.getItem(k); },
    setItem(k: string, v: string): void { if (faults.saveFail) throw new Error('开发模拟：存储空间不足（配额错误）'); base.setItem(k, v); },
    removeItem(k: string): void { if (faults.saveFail) throw new Error('开发模拟：无法删除存储'); base.removeItem(k); },
  };
}

export function createLocalAccountBackend(options: BackendOptions = {}): LocalAccountBackend { return new LocalAccountBackend(options); }
export { checkAdEligibility };
export type { AccountSnapshot, AccountCommand, SettingValue, AdKind };
