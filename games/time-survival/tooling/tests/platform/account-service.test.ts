import { describe, it, expect } from 'vitest';
import { AccountService } from '../../../cocos/time-survival/assets/scripts/core/account/account-service';
import type { SubmitResult, ExclusiveCommitResult } from '../../../cocos/time-survival/assets/scripts/core/account/account-service';
import type { AccountPolicyInput } from '../../../cocos/time-survival/assets/scripts/core/account/policy';
import type { AccountDefaults, AccountSnapshot } from '../../../cocos/time-survival/assets/scripts/core/account/types';
import type { ProfileLoadResult } from '../../../cocos/time-survival/assets/scripts/platform/profile-port';
import { LocalProfileStore } from '../../../cocos/time-survival/assets/scripts/platform/local-profile-store';
import { MemoryStorage, StorageDeviceStore } from '../../../cocos/time-survival/assets/scripts/platform/storage';
import { FixedOffsetCalendar, ManualClock } from '../../../cocos/time-survival/assets/scripts/platform/clock';
import { SequentialIdPort } from '../../../cocos/time-survival/assets/scripts/platform/ids';
import { TestPort, addGold, codeOf, deferred, failedCommit, flush, waitFor } from './test-support';
import type { CommitHandler, Deferred } from './test-support';

const T0 = Date.UTC(2026, 11, 23, 10, 0, 0);

interface Runtime {
  storage: MemoryStorage;
  store: LocalProfileStore;
  port: TestPort;
  clock: ManualClock;
  account: AccountService;
}

function makeRuntime(options: { storage?: MemoryStorage; prefix?: string; defaults?: AccountDefaults; policy?: AccountPolicyInput } = {}): Runtime {
  const storage = options.storage === undefined ? new MemoryStorage() : options.storage;
  const store = new LocalProfileStore({
    device: new StorageDeviceStore(storage), prefix: options.prefix === undefined ? 'svc' : options.prefix,
    defaults: options.defaults, policy: options.policy,
  });
  const port = new TestPort(store);
  const clock = new ManualClock(T0);
  const account = new AccountService({
    port, defaults: options.defaults, policy: options.policy, id: new SequentialIdPort('t'), clock, calendar: new FixedOffsetCalendar(0),
  });
  return { storage, store, port, clock, account };
}

function snap(account: AccountService): AccountSnapshot {
  const snapshot = account.getSnapshot();
  if (snapshot === null) throw new Error('expected a snapshot');
  return snapshot;
}
function mustOk(result: SubmitResult): asserts result is Extract<SubmitResult, { ok: true }> {
  if (!result.ok) throw new Error('submit failed: ' + result.code + ': ' + result.message);
}
function mustExclusiveOk(result: ExclusiveCommitResult): asserts result is Extract<ExclusiveCommitResult, { ok: true }> {
  if (!result.ok) throw new Error('exclusive failed: ' + result.code + ': ' + result.message);
}

function gateCommits(port: TestPort): { gates: Array<() => void>; releaseNext: () => void } {
  const gates: Array<() => void> = [];
  port.commitHandler = async (request, forward) => {
    await new Promise<void>((resolve) => { gates.push(resolve); });
    return forward();
  };
  return { gates, releaseNext: (): void => { const next = gates.shift(); if (next !== undefined) next(); } };
}

describe('AccountService load and startup', () => {
  it('loads missing -> onboarding and persists the first onboarding submit', async () => {
    const rt = makeRuntime({ defaults: { starterHeroIds: ['C01'] } });
    const savePhases: string[] = [];
    const seenSnapshots: Array<AccountSnapshot | null> = [];
    rt.account.subscribeSave((status) => { savePhases.push(status.phase); });
    rt.account.subscribe((snapshot) => { seenSnapshots.push(snapshot === null ? null : { ...snapshot }); });
    const loaded = await rt.account.load();
    expect(loaded.status).toBe('missing');
    expect(rt.account.getPhase()).toBe('onboarding');
    expect(rt.account.getSnapshot()).toBeNull();
    expect(rt.account.getSaveStatus()).toMatchObject({ phase: 'clean', dirty: false, lastSavedRevision: 0, failure: null, pendingBatches: 0 });
    expect(rt.account.takeStartupNotice()).toBeNull();
    expect(rt.account.getLoadResult()).toEqual({ status: 'missing' });
    const submitted = rt.account.submit([addGold(50)], { mutationId: 'first' });
    mustOk(submitted);
    expect(submitted.revision).toBe(1);
    expect(submitted.snapshot.gold).toBe(50);
    await waitFor(() => rt.account.getSaveStatus().phase === 'clean' && rt.account.getSaveStatus().lastSavedRevision === 1, 'first save clean');
    expect(rt.account.getPhase()).toBe('ready');
    expect(snap(rt.account).gold).toBe(50);
    expect(snap(rt.account).ownedHeroIds).toEqual(['C01']);
    expect(savePhases[0]).toBe('clean');
    expect(savePhases).toContain('pending');
    expect(savePhases).toContain('saving');
    expect(savePhases).not.toContain('failed');
    expect(savePhases[savePhases.length - 1]).toBe('clean');
    expect(seenSnapshots.length).toBeGreaterThanOrEqual(2);
    const reloaded = makeRuntime({ storage: rt.storage });
    const load2 = await reloaded.account.load();
    expect(load2.status).toBe('loaded');
    if (load2.status === 'loaded') { expect(load2.source).toBe('main'); expect(load2.recoveredFromBackup).toBe(false); }
    expect(reloaded.account.getPhase()).toBe('ready');
    expect(snap(reloaded.account)).toMatchObject({ revision: 1, gold: 50, ownedHeroIds: ['C01'], lastMutationId: 'first' });
    expect(reloaded.account.getSaveStatus().lastSavedRevision).toBe(1);
  });

  it('reports unreadable rows, rejects submits, then allows an explicit reset back to onboarding', async () => {
    const rt = makeRuntime();
    rt.storage.setItem(rt.store.keys.main, '{not-json');
    rt.storage.setItem(rt.store.keys.backup, '{also-bad');
    const loaded = await rt.account.load();
    expect(loaded.status).toBe('unreadable');
    expect(rt.account.getPhase()).toBe('unreadable');
    expect(rt.account.getSnapshot()).toBeNull();
    const rejected = rt.account.submit([addGold(10)]);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.code).toBe('not_ready');
    expect(rt.port.commits.length).toBe(0);
    const reset = await rt.account.resetAccount();
    expect(reset).toEqual({ ok: true });
    expect(rt.account.getPhase()).toBe('onboarding');
    expect(rt.account.getSnapshot()).toBeNull();
    expect(rt.account.getSaveStatus()).toMatchObject({ phase: 'clean', dirty: false, failure: null, lastSavedRevision: 0 });
    expect(rt.port.resetCalls).toBe(1);
    expect(rt.port.resetOptions[0]).toBeUndefined();
    expect(rt.storage.peek(rt.store.keys.main)).not.toBeNull();
    expect(rt.storage.peek(rt.store.keys.backup)).toBeNull();
    const reloaded = makeRuntime({ storage: rt.storage });
    expect((await reloaded.account.load()).status).toBe('missing');
    const submitted = reloaded.account.submit([addGold(5)], { mutationId: 'fresh' });
    mustOk(submitted);
    await waitFor(() => reloaded.account.getSaveStatus().phase === 'clean' && reloaded.account.getSaveStatus().lastSavedRevision === 1, 'fresh save after reset');
    expect(snap(reloaded.account).gold).toBe(5);
  });

  it('maps a thrown load or load_failed result to load_failed and allows retrying load', async () => {
    const rt = makeRuntime();
    rt.port.loadHandler = async () => { throw new Error('disk offline'); };
    const failed = await rt.account.load();
    expect(failed).toEqual({ status: 'load_failed', message: 'disk offline' });
    expect(rt.account.getPhase()).toBe('load_failed');
    expect(rt.account.getSnapshot()).toBeNull();
    const rejected = rt.account.submit([addGold(1)]);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.code).toBe('not_ready');
    // Simulate an out-of-contract/legacy port reply: the service must fail closed rather than trust it.
    rt.port.loadHandler = async () => ({ status: 'load_failed', message: 'port down' }) as unknown as ProfileLoadResult;
    expect(await rt.account.load()).toEqual({ status: 'load_failed', message: 'port down' });
    expect(rt.account.getPhase()).toBe('load_failed');
    rt.port.loadHandler = null;
    expect(await rt.account.load()).toEqual({ status: 'missing' });
    expect(rt.account.getPhase()).toBe('onboarding');
    expect(rt.port.loadCalls).toBe(3);
  });

  it('shares one in-flight load promise and leaves unsaved memory untouched on a later load call', async () => {
    const rt = makeRuntime();
    const gate = deferred<{ status: 'missing' }>();
    let calls = 0;
    rt.port.loadHandler = () => { calls += 1; return gate.promise; };
    const p1 = rt.account.load();
    const p2 = rt.account.load();
    expect(p1).toBe(p2);
    expect(calls).toBe(1);
    expect(rt.account.getPhase()).toBe('loading');
    gate.resolve({ status: 'missing' });
    expect(await p1).toEqual({ status: 'missing' });
    rt.port.loadHandler = null;
    // Load normally once through the real store so a loadResult exists, then keep a save pending.
    const rt2 = makeRuntime();
    await rt2.account.load();
    const hold = gateCommits(rt2.port);
    mustOk(rt2.account.submit([addGold(7)], { mutationId: 'pending-1' }));
    await waitFor(() => hold.gates.length === 1, 'commit in flight');
    const again = await rt2.account.load();
    expect(again).toEqual({ status: 'missing' });
    expect(rt2.port.loadCalls).toBe(1);
    expect(snap(rt2.account).gold).toBe(7);
    hold.releaseNext();
    await waitFor(() => rt2.account.getSaveStatus().phase === 'clean', 'pending save finishes');
    expect(snap(rt2.account).gold).toBe(7);
  });

  it('recovers a corrupt main from backup without writing during load and surfaces a one-shot startup notice', async () => {
    const seed = makeRuntime();
    await seed.account.load();
    mustOk(seed.account.submit([addGold(100)], { mutationId: 'm1' }));
    await waitFor(() => seed.account.getSaveStatus().phase === 'clean' && seed.account.getSaveStatus().lastSavedRevision === 1, 'seed rev1');
    mustOk(seed.account.submit([addGold(25)], { mutationId: 'm2' }));
    await waitFor(() => seed.account.getSaveStatus().phase === 'clean' && seed.account.getSaveStatus().lastSavedRevision === 2, 'seed rev2');
    expect(snap(seed.account).gold).toBe(125);
    seed.storage.setItem(seed.store.keys.main, 'corrupted-main-row');
    const before = seed.storage.snapshot();
    const recovered = makeRuntime({ storage: seed.storage });
    const loaded = await recovered.account.load();
    expect(loaded.status).toBe('loaded');
    if (loaded.status === 'loaded') {
      expect(loaded.source).toBe('backup');
      expect(loaded.recoveredFromBackup).toBe(true);
    }
    expect(recovered.account.getPhase()).toBe('ready');
    expect(snap(recovered.account)).toMatchObject({ revision: 1, gold: 100 });
    expect(recovered.account.getSaveStatus().lastSavedRevision).toBe(1);
    expect(recovered.storage.snapshot()).toEqual(before);
    const notice = recovered.account.takeStartupNotice();
    expect(notice).not.toBeNull();
    expect(notice!.code).toBe('save_restored_from_backup');
    expect(notice!.message.length).toBeGreaterThan(0);
    expect(recovered.account.takeStartupNotice()).toBeNull();
    const next = recovered.account.submit([addGold(5)], { mutationId: 'm3' });
    mustOk(next);
    expect(next.revision).toBe(2);
    await waitFor(() => recovered.account.getSaveStatus().phase === 'clean' && recovered.account.getSaveStatus().lastSavedRevision === 2, 'healed save');
    expect(recovered.account.takeStartupNotice()).toBeNull();
    expect(snap(recovered.account).gold).toBe(105);
    const reloaded = makeRuntime({ storage: seed.storage });
    const loaded3 = await reloaded.account.load();
    expect(loaded3.status).toBe('loaded');
    if (loaded3.status === 'loaded') { expect(loaded3.source).toBe('main'); expect(loaded3.recoveredFromBackup).toBe(false); }
    expect(snap(reloaded.account).gold).toBe(105);
  });
});

describe('AccountService ordinary saves', () => {
  it('publishes optimistic state before persistence and coalesces an unstarted tail into one batch', async () => {
    const rt = makeRuntime();
    await rt.account.load();
    const hold = gateCommits(rt.port);
    const first = rt.account.submit([addGold(10)], { mutationId: 'm1' });
    mustOk(first);
    expect(first.revision).toBe(1);
    expect(first.snapshot.gold).toBe(10);
    expect(snap(rt.account).gold).toBe(10);
    await waitFor(() => hold.gates.length === 1 && rt.port.commits.length === 1, 'first commit reaches port');
    expect(rt.account.getSaveStatus()).toMatchObject({ phase: 'saving', dirty: true, pendingBatches: 1, failure: null });
    // A load while dirty must not clobber optimistic memory or issue another load.
    expect(await rt.account.load()).toEqual({ status: 'missing' });
    expect(rt.port.loadCalls).toBe(1);
    expect(snap(rt.account).gold).toBe(10);
    const second = rt.account.submit([addGold(5)], { mutationId: 'm2' });
    mustOk(second);
    expect(second.revision).toBe(2);
    expect(snap(rt.account)).toMatchObject({ gold: 15, revision: 2 });
    const third = rt.account.submit([addGold(7)], { mutationId: 'm3' });
    mustOk(third);
    expect(third.mutationId).toBe('m3');
    expect(third.revision).toBe(2);
    expect(third.snapshot.gold).toBe(22);
    expect(third.outcomes).toHaveLength(1);
    expect(third.outcomes[0]).toMatchObject({ type: 'gold_earned', amount: 7 });
    expect(rt.account.getSaveStatus().pendingBatches).toBe(2);
    expect(rt.port.commits).toHaveLength(1);
    hold.releaseNext();
    await waitFor(() => hold.gates.length === 1 && rt.port.commits.length === 2, 'coalesced commit reaches port');
    expect(codeOf(rt.port.commits[0].commands)).toEqual(['ADD_EARNED_GOLD']);
    expect(rt.port.commits[0]).toMatchObject({ mutationId: 'm1', expectedRevision: 0 });
    expect(codeOf(rt.port.commits[1].commands)).toEqual(['ADD_EARNED_GOLD', 'ADD_EARNED_GOLD']);
    expect(rt.port.commits[1]).toMatchObject({ mutationId: 'm3', expectedRevision: 1 });
    expect((rt.port.commits[1].commands[0] as { amount: number }).amount).toBe(5);
    expect((rt.port.commits[1].commands[1] as { amount: number }).amount).toBe(7);
    expect(snap(rt.account).gold).toBe(22);
    hold.releaseNext();
    await waitFor(() => rt.account.getSaveStatus().phase === 'clean' && rt.account.getSaveStatus().lastSavedRevision === 2, 'both batches clean');
    expect(rt.account.getSaveStatus()).toMatchObject({ dirty: false, pendingBatches: 0, failure: null });
    expect(snap(rt.account)).toMatchObject({ revision: 2, gold: 22, lastMutationId: 'm3' });
    const reloaded = makeRuntime({ storage: rt.storage });
    await reloaded.account.load();
    expect(snap(reloaded.account)).toMatchObject({ revision: 2, gold: 22 });
  });

  it('auto-retries an ordinary save once, keeps dirty memory and MD07 at a safe point, then retries the same mutationId without duplicates', async () => {
    const rt = makeRuntime();
    await rt.account.load();
    let remainingFailures = 2;
    rt.port.commitHandler = async (request) => {
      if (remainingFailures > 0) {
        remainingFailures -= 1;
        return failedCommit(request, 'write_failed', 'stage', true, 'quota exceeded');
      }
      return rt.store.commit(request);
    };
    const md07: string[] = [];
    rt.account.onMd07((notice) => { md07.push(notice.code + ':' + notice.failure.mutationId); });
    const phases: string[] = [];
    rt.account.subscribeSave((status) => { phases.push(status.phase); });
    rt.account.setCombatActive(true);
    const submitted = rt.account.submit([addGold(10)], { mutationId: 'm1' });
    mustOk(submitted);
    await waitFor(() => rt.account.getSaveStatus().phase === 'failed', 'save failure after auto retry');
    expect(rt.port.commits).toHaveLength(2);
    expect(rt.port.commits.map((c) => c.mutationId)).toEqual(['m1', 'm1']);
    expect(rt.port.commits.every((c) => c.expectedRevision === 0)).toBe(true);
    let status = rt.account.getSaveStatus();
    expect(status).toMatchObject({ phase: 'failed', dirty: true, retrying: false, warningDismissed: false, inCombat: true, md07Visible: false, pendingBatches: 1 });
    expect(status.failure).toMatchObject({ mutationId: 'm1', code: 'write_failed', message: 'quota exceeded', stage: 'stage', retryable: true, failedAt: T0 });
    expect(md07).toEqual([]);
    expect(snap(rt.account)).toMatchObject({ gold: 10, revision: 1 });
    expect(rt.storage.peek(rt.store.keys.main)).toBeNull();
    expect(phases).toContain('saving');
    expect(phases).toContain('failed');
    // Safe point: MD07 becomes visible and is popped exactly once per failure episode.
    expect(rt.account.enterSafePoint()).toBe(true);
    status = rt.account.getSaveStatus();
    expect(status).toMatchObject({ inCombat: false, md07Visible: true });
    expect(md07).toEqual(['save_failed:m1']);
    expect(rt.account.enterSafePoint()).toBe(true);
    rt.account.setCombatActive(true);
    expect(rt.account.getSaveStatus().md07Visible).toBe(false);
    expect(rt.account.enterSafePoint()).toBe(true);
    expect(md07).toEqual(['save_failed:m1']);
    // Dismissal hides the warning but keeps failure + dirty memory.
    rt.account.dismissSaveFailure();
    status = rt.account.getSaveStatus();
    expect(status).toMatchObject({ phase: 'failed', warningDismissed: true, md07Visible: false, dirty: true });
    expect(status.failure).not.toBeNull();
    expect(snap(rt.account).gold).toBe(10);
    // Manual retry re-fails the same head batch: warning stays dismissed and MD07 is not re-popped.
    remainingFailures = 1;
    const failedRetry = await rt.account.retrySave();
    expect(failedRetry.ok).toBe(false);
    status = rt.account.getSaveStatus();
    expect(status.phase).toBe('failed');
    expect(status.warningDismissed).toBe(true);
    expect(status.md07Visible).toBe(false);
    expect(status.failure).toMatchObject({ mutationId: 'm1', code: 'write_failed' });
    expect(rt.port.commits).toHaveLength(3);
    expect(rt.port.commits[2].mutationId).toBe('m1');
    expect(md07).toEqual(['save_failed:m1']);
    // Next manual retry succeeds with the same mutationId, applying the reward exactly once.
    const retry = await rt.account.retrySave();
    expect(retry.ok).toBe(true);
    status = rt.account.getSaveStatus();
    expect(status).toMatchObject({ phase: 'clean', dirty: false, retrying: false, warningDismissed: false, md07Visible: false, failure: null, pendingBatches: 0, lastSavedRevision: 1 });
    expect(rt.port.commits).toHaveLength(4);
    expect(rt.port.commits.every((c) => c.mutationId === 'm1' && c.expectedRevision === 0)).toBe(true);
    expect(snap(rt.account)).toMatchObject({ gold: 10, revision: 1 });
    expect(md07).toEqual(['save_failed:m1']);
    const reloaded = makeRuntime({ storage: rt.storage });
    await reloaded.account.load();
    expect(snap(reloaded.account)).toMatchObject({ gold: 10, revision: 1, lastMutationId: 'm1' });
  });

  it('keeps accepting optimistic submits while failed and persists them after retrySave', async () => {
    const rt = makeRuntime();
    await rt.account.load();
    let remainingFailures = 2;
    rt.port.commitHandler = async (request) => {
      if (remainingFailures > 0) { remainingFailures -= 1; return failedCommit(request); }
      return rt.store.commit(request);
    };
    mustOk(rt.account.submit([addGold(10)], { mutationId: 'm1' }));
    await waitFor(() => rt.account.getSaveStatus().phase === 'failed', 'initial failure');
    expect(rt.port.commits).toHaveLength(2);
    const second = rt.account.submit([addGold(5)], { mutationId: 'm2' });
    mustOk(second);
    expect(second.revision).toBe(2);
    const third = rt.account.submit([addGold(2)], { mutationId: 'm3' });
    mustOk(third);
    expect(third.revision).toBe(3);
    expect(snap(rt.account).gold).toBe(17);
    expect(rt.account.getSaveStatus()).toMatchObject({ phase: 'failed', pendingBatches: 3, dirty: true });
    expect(rt.port.commits).toHaveLength(2);
    const retried = await rt.account.retrySave();
    expect(retried.ok).toBe(true);
    expect(rt.account.getSaveStatus()).toMatchObject({ phase: 'clean', dirty: false, failure: null, pendingBatches: 0, lastSavedRevision: 3 });
    expect(rt.port.commits.map((c) => c.mutationId)).toEqual(['m1', 'm1', 'm1', 'm2', 'm3']);
    expect(rt.port.commits.map((c) => c.expectedRevision)).toEqual([0, 0, 0, 1, 2]);
    expect(snap(rt.account)).toMatchObject({ gold: 17, revision: 3, lastMutationId: 'm3' });
    const reloaded = makeRuntime({ storage: rt.storage });
    await reloaded.account.load();
    expect(snap(reloaded.account)).toMatchObject({ gold: 17, revision: 3 });
  });

  it('auto-retries once when a committed write reports a lost response, using the mutation ledger to avoid double gold', async () => {
    const rt = makeRuntime();
    await rt.account.load();
    let lie = true;
    rt.port.commitHandler = async (request, forward) => {
      if (lie) {
        lie = false;
        const committed = await forward();
        expect(committed.status).toBe('committed');
        return failedCommit(request, 'storage_exception', 'main', true, 'response lost');
      }
      return forward();
    };
    const md07: string[] = [];
    rt.account.onMd07((notice) => { md07.push(notice.failure.mutationId); });
    mustOk(rt.account.submit([addGold(40)], { mutationId: 'lost-1' }));
    await waitFor(() => rt.account.getSaveStatus().phase === 'clean' && rt.account.getSaveStatus().lastSavedRevision === 1, 'idempotent retry completes');
    expect(rt.port.commits).toHaveLength(2);
    expect(rt.port.commits.map((c) => c.mutationId)).toEqual(['lost-1', 'lost-1']);
    expect(rt.account.getSaveStatus().failure).toBeNull();
    expect(md07).toEqual([]);
    expect(snap(rt.account)).toMatchObject({ gold: 40, revision: 1, lastMutationId: 'lost-1' });
    const reloaded = makeRuntime({ storage: rt.storage });
    await reloaded.account.load();
    expect(snap(reloaded.account)).toMatchObject({ gold: 40, revision: 1 });
  });

  it('treats a revision conflict as non-retryable, keeps the optimistic memory, and does not re-pop MD07 on manual retry failure', async () => {
    const rt = makeRuntime();
    await rt.account.load();
    mustOk(rt.account.submit([addGold(10)], { mutationId: 'm1' }));
    await waitFor(() => rt.account.getSaveStatus().phase === 'clean' && rt.account.getSaveStatus().lastSavedRevision === 1, 'seed clean');
    const external = await rt.store.commit({ mutationId: 'external', expectedRevision: 1, commands: [addGold(5)] });
    expect(external.status).toBe('committed');
    const md07: string[] = [];
    rt.account.onMd07((notice) => { md07.push(notice.failure.code); });
    mustOk(rt.account.submit([addGold(3)], { mutationId: 'm2' }));
    await waitFor(() => rt.account.getSaveStatus().phase === 'failed', 'conflict failure');
    expect(rt.port.commits).toHaveLength(2);
    let status = rt.account.getSaveStatus();
    expect(status.failure).toMatchObject({ mutationId: 'm2', code: 'revision_conflict', retryable: false });
    expect(status.failure!.message).toContain('2');
    expect(status.failure!.message).toContain('1');
    expect(status.md07Visible).toBe(true);
    expect(md07).toEqual(['revision_conflict']);
    expect(snap(rt.account)).toMatchObject({ gold: 13, revision: 2 });
    const retry = await rt.account.retrySave();
    expect(retry.ok).toBe(false);
    expect(rt.port.commits).toHaveLength(3);
    status = rt.account.getSaveStatus();
    expect(status.failure).toMatchObject({ mutationId: 'm2', code: 'revision_conflict', retryable: false });
    expect(md07).toEqual(['revision_conflict']);
    expect(snap(rt.account).gold).toBe(13);
    const stored = await rt.store.load();
    expect(stored.status).toBe('loaded');
    if (stored.status === 'loaded') expect(stored.snapshot).toMatchObject({ gold: 15, revision: 2, lastMutationId: 'external' });
  });

  it('maps a thrown port.commit to a retryable failure without losing memory', async () => {
    const rt = makeRuntime();
    await rt.account.load();
    let throws = 2;
    rt.port.commitHandler = async (request, forward) => {
      if (throws > 0) { throws -= 1; throw new Error('bridge crashed'); }
      return forward();
    };
    mustOk(rt.account.submit([addGold(8)], { mutationId: 'm1' }));
    await waitFor(() => rt.account.getSaveStatus().phase === 'failed', 'exception failure');
    expect(rt.port.commits).toHaveLength(2);
    expect(rt.account.getSaveStatus().failure).toMatchObject({ mutationId: 'm1', code: 'storage_exception', retryable: true, message: 'bridge crashed' });
    expect(snap(rt.account).gold).toBe(8);
    expect((await rt.account.retrySave()).ok).toBe(true);
    expect(rt.account.getSaveStatus().phase).toBe('clean');
    expect(snap(rt.account)).toMatchObject({ gold: 8, revision: 1 });
  });
});

describe('AccountService exclusive transactions', () => {
  it('queues an exclusive transaction, locks submits, publishes only after persistence, then unlocks', async () => {
    const rt = makeRuntime();
    await rt.account.load();
    mustOk(rt.account.submit([addGold(10)], { mutationId: 'seed' }));
    await waitFor(() => rt.account.getSaveStatus().phase === 'clean' && rt.account.getSaveStatus().lastSavedRevision === 1, 'seed clean');
    const hold = gateCommits(rt.port);
    const pending = rt.account.commitExclusive([addGold(50)], { mutationId: 'ex1' });
    expect(snap(rt.account)).toMatchObject({ gold: 10, revision: 1 });
    const lockedSubmit = rt.account.submit([addGold(1)]);
    expect(lockedSubmit.ok).toBe(false);
    if (!lockedSubmit.ok) expect(lockedSubmit.code).toBe('transaction_locked');
    const secondExclusive = await rt.account.commitExclusive([addGold(2)], { mutationId: 'ex2' });
    expect(secondExclusive.ok).toBe(false);
    if (!secondExclusive.ok) expect(secondExclusive.code).toBe('transaction_locked');
    expect(rt.account.getSaveStatus()).toMatchObject({ dirty: true, pendingBatches: 1, failure: null });
    await waitFor(() => hold.gates.length === 1 && rt.port.commits.length === 2, 'exclusive reaches port');
    expect(rt.port.commits[1]).toMatchObject({ mutationId: 'ex1', expectedRevision: 1 });
    expect(snap(rt.account).gold).toBe(10);
    expect(snap(rt.account).revision).toBe(1);
    hold.releaseNext();
    const result = await pending;
    mustExclusiveOk(result);
    expect(result).toMatchObject({ mutationId: 'ex1', revision: 2 });
    expect(result.snapshot.gold).toBe(60);
    expect(result.outcomes).toHaveLength(1);
    expect(result.outcomes[0]).toMatchObject({ type: 'gold_earned', amount: 50 });
    expect(snap(rt.account)).toMatchObject({ gold: 60, revision: 2, lastMutationId: 'ex1' });
    expect(rt.account.getSaveStatus()).toMatchObject({ phase: 'clean', dirty: false, pendingBatches: 0, failure: null, lastSavedRevision: 2 });
    const reloaded = makeRuntime({ storage: rt.storage });
    await reloaded.account.load();
    expect(snap(reloaded.account)).toMatchObject({ gold: 60, revision: 2, lastMutationId: 'ex1' });
    rt.port.commitHandler = null;
    const after = rt.account.submit([addGold(1)], { mutationId: 'after' });
    mustOk(after);
    await waitFor(() => rt.account.getSaveStatus().phase === 'clean' && rt.account.getSaveStatus().lastSavedRevision === 3, 'submit unlocked after exclusive');
    expect(snap(rt.account).gold).toBe(61);
  });

  it('runs an exclusive transaction behind already queued ordinary batches in order', async () => {
    const rt = makeRuntime();
    await rt.account.load();
    mustOk(rt.account.submit([addGold(1)], { mutationId: 'seed' }));
    await waitFor(() => rt.account.getSaveStatus().phase === 'clean' && rt.account.getSaveStatus().lastSavedRevision === 1, 'seed clean');
    const hold = gateCommits(rt.port);
    mustOk(rt.account.submit([addGold(4)], { mutationId: 'ord-1' }));
    await waitFor(() => hold.gates.length === 1, 'ordinary in flight');
    const pending = rt.account.commitExclusive([addGold(20)], { mutationId: 'ex-after-ord' });
    expect(snap(rt.account).gold).toBe(5);
    expect(rt.account.getSaveStatus().pendingBatches).toBe(2);
    hold.releaseNext();
    await waitFor(() => hold.gates.length === 1 && rt.port.commits.length === 3, 'exclusive reaches port after ordinary');
    expect(rt.port.commits[1]).toMatchObject({ mutationId: 'ord-1', expectedRevision: 1 });
    expect(rt.port.commits[2]).toMatchObject({ mutationId: 'ex-after-ord', expectedRevision: 2 });
    hold.releaseNext();
    const result = await pending;
    mustExclusiveOk(result);
    expect(result.snapshot).toMatchObject({ gold: 25, revision: 3 });
    expect(snap(rt.account)).toMatchObject({ gold: 25, revision: 3 });
    expect(rt.account.getSaveStatus()).toMatchObject({ phase: 'clean', pendingBatches: 0, lastSavedRevision: 3 });
  });

  it('validates exclusives before queueing: not_ready, invalid mutation, and reducer rejection', async () => {
    const rt = makeRuntime();
    const early = await rt.account.commitExclusive([addGold(1)], { mutationId: 'early' });
    expect(early).toMatchObject({ ok: false, code: 'not_ready' });
    await rt.account.load();
    const onboarding = await rt.account.commitExclusive([addGold(1)], { mutationId: 'onboarding' });
    expect(onboarding).toMatchObject({ ok: false, code: 'not_ready' });
    mustOk(rt.account.submit([addGold(5)], { mutationId: 'seed' }));
    await waitFor(() => rt.account.getSaveStatus().phase === 'clean' && rt.account.getSaveStatus().lastSavedRevision === 1, 'seed clean');
    const badId = await rt.account.commitExclusive([addGold(1)], { mutationId: '__proto__' });
    expect(badId).toMatchObject({ ok: false, code: 'invalid_mutation' });
    const rejected = await rt.account.commitExclusive([{ type: 'SPEND_GOLD', amount: 99 } as never], { mutationId: 'bad-command' });
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) { expect(rejected.code).toBe('invalid_command'); expect(rejected.index).toBe(0); }
    expect(rt.port.commits).toHaveLength(1);
    expect(snap(rt.account)).toMatchObject({ gold: 5, revision: 1 });
    expect(rt.account.getSaveStatus()).toMatchObject({ phase: 'clean', dirty: false, failure: null });
  });

  it('does not auto-retry a failed exclusive, emits no MD07, keeps the snapshot unchanged, and allows a same-id manual retry', async () => {
    const rt = makeRuntime();
    await rt.account.load();
    mustOk(rt.account.submit([addGold(10)], { mutationId: 'seed' }));
    await waitFor(() => rt.account.getSaveStatus().phase === 'clean' && rt.account.getSaveStatus().lastSavedRevision === 1, 'seed clean');
    const md07: string[] = [];
    rt.account.onMd07((notice) => { md07.push(notice.failure.mutationId); });
    let failOnce = true;
    rt.port.commitHandler = async (request, forward) => {
      if (failOnce && request.mutationId === 'ex-fail') {
        failOnce = false;
        return failedCommit(request, 'write_failed', 'stage', true, 'ad commit quota');
      }
      return forward();
    };
    const failed = await rt.account.commitExclusive([addGold(100)], { mutationId: 'ex-fail' });
    expect(failed.ok).toBe(false);
    if (!failed.ok) {
      expect(failed).toMatchObject({ code: 'save_failed', saveCode: 'write_failed', retryable: true, stage: 'stage' });
      expect(failed.message).toBe('ad commit quota');
    }
    expect(rt.port.commits).toHaveLength(2);
    expect(rt.port.commits.filter((c) => c.mutationId === 'ex-fail')).toHaveLength(1);
    expect(snap(rt.account)).toMatchObject({ gold: 10, revision: 1 });
    expect(rt.account.getSaveStatus()).toMatchObject({ phase: 'clean', dirty: false, pendingBatches: 0, failure: null, md07Visible: false });
    expect(md07).toEqual([]);
    const retried = await rt.account.commitExclusive([addGold(100)], { mutationId: 'ex-fail' });
    mustExclusiveOk(retried);
    expect(retried.revision).toBe(2);
    expect(retried.snapshot.gold).toBe(110);
    expect(retried.outcomes).toHaveLength(1);
    expect(snap(rt.account)).toMatchObject({ gold: 110, revision: 2 });
    expect(md07).toEqual([]);
  });

  it('resolves a retried exclusive as success without duplicate rewards when its first commit actually landed', async () => {
    const rt = makeRuntime();
    await rt.account.load();
    mustOk(rt.account.submit([addGold(10)], { mutationId: 'seed' }));
    await waitFor(() => rt.account.getSaveStatus().phase === 'clean' && rt.account.getSaveStatus().lastSavedRevision === 1, 'seed clean');
    let lost = true;
    rt.port.commitHandler = async (request, forward) => {
      if (lost && request.mutationId === 'ex-lost') {
        lost = false;
        const landed = await forward();
        expect(landed.status).toBe('committed');
        return failedCommit(request, 'storage_exception', 'main', true, 'response lost');
      }
      return forward();
    };
    const md07: string[] = [];
    rt.account.onMd07((notice) => { md07.push(notice.failure.mutationId); });
    const first = await rt.account.commitExclusive([addGold(100)], { mutationId: 'ex-lost' });
    expect(first.ok).toBe(false);
    if (!first.ok) expect(first).toMatchObject({ code: 'save_failed', saveCode: 'storage_exception', retryable: true });
    // Not published optimistically: service memory still shows the pre-transaction snapshot.
    expect(snap(rt.account)).toMatchObject({ gold: 10, revision: 1 });
    const stored = await rt.store.load();
    expect(stored.status).toBe('loaded');
    if (stored.status === 'loaded') expect(stored.snapshot).toMatchObject({ gold: 110, revision: 2 });
    const retried = await rt.account.commitExclusive([addGold(100)], { mutationId: 'ex-lost' });
    mustExclusiveOk(retried);
    expect(retried).toMatchObject({ mutationId: 'ex-lost', revision: 2 });
    expect(retried.outcomes).toEqual([]);
    expect(retried.snapshot.gold).toBe(110);
    expect(snap(rt.account)).toMatchObject({ gold: 110, revision: 2 });
    expect(rt.account.getSaveStatus()).toMatchObject({ phase: 'clean', dirty: false, failure: null });
    expect(md07).toEqual([]);
    const reloaded = makeRuntime({ storage: rt.storage });
    await reloaded.account.load();
    expect(snap(reloaded.account)).toMatchObject({ gold: 110, revision: 2 });
  });

  it('rejects an exclusive with blocked_by_unsaved_changes when an ordinary failure already exists', async () => {
    const rt = makeRuntime();
    await rt.account.load();
    mustOk(rt.account.submit([addGold(1)], { mutationId: 'seed' }));
    await waitFor(() => rt.account.getSaveStatus().phase === 'clean' && rt.account.getSaveStatus().lastSavedRevision === 1, 'seed clean');
    let remaining = 2;
    rt.port.commitHandler = async (request, forward) => {
      if (remaining > 0) { remaining -= 1; return failedCommit(request, 'write_failed', 'stage', true, 'quota'); }
      return forward();
    };
    mustOk(rt.account.submit([addGold(10)], { mutationId: 'm1' }));
    await waitFor(() => rt.account.getSaveStatus().phase === 'failed', 'ordinary failed');
    expect(rt.port.commits).toHaveLength(3);
    const blocked = await rt.account.commitExclusive([addGold(100)], { mutationId: 'ex-blocked' });
    expect(blocked).toMatchObject({ ok: false, code: 'blocked_by_unsaved_changes' });
    expect(rt.port.commits).toHaveLength(3);
    expect(snap(rt.account)).toMatchObject({ gold: 11, revision: 2 });
    expect(rt.account.getSaveStatus().failure).toMatchObject({ mutationId: 'm1' });
  });

  it('settles a queued exclusive as blocked_by_unsaved_changes when the preceding ordinary batch fails', async () => {
    const rt = makeRuntime();
    await rt.account.load();
    mustOk(rt.account.submit([addGold(1)], { mutationId: 'seed' }));
    await waitFor(() => rt.account.getSaveStatus().phase === 'clean' && rt.account.getSaveStatus().lastSavedRevision === 1, 'seed clean');
    const gate = deferred<void>();
    rt.port.commitHandler = async (request) => {
      await gate.promise;
      return failedCommit(request, 'storage_unreadable', 'read', false, 'corrupt profile');
    };
    const md07: string[] = [];
    rt.account.onMd07((notice) => { md07.push(notice.failure.mutationId); });
    mustOk(rt.account.submit([addGold(10)], { mutationId: 'ord-race' }));
    const pending = rt.account.commitExclusive([addGold(100)], { mutationId: 'ex-race' });
    const locked = rt.account.submit([addGold(1)]);
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.code).toBe('transaction_locked');
    expect(rt.account.getSaveStatus().pendingBatches).toBe(2);
    gate.resolve();
    const resolved = await pending;
    expect(resolved).toMatchObject({ ok: false, code: 'blocked_by_unsaved_changes', retryable: false });
    await waitFor(() => rt.account.getSaveStatus().phase === 'failed', 'ordinary failed');
    expect(rt.port.commits).toHaveLength(2);
    expect(rt.port.commits[1].mutationId).toBe('ord-race');
    const status = rt.account.getSaveStatus();
    expect(status.failure).toMatchObject({ mutationId: 'ord-race', code: 'storage_unreadable', retryable: false });
    expect(status.pendingBatches).toBe(1);
    expect(status.md07Visible).toBe(true);
    expect(md07).toEqual(['ord-race']);
    expect(snap(rt.account)).toMatchObject({ gold: 11, revision: 2 });
  });
});

describe('AccountService reset', () => {
  it('refuses reset while loading and reports in_progress for a concurrent reset', async () => {
    const rt = makeRuntime();
    const loadGate = deferred<{ status: 'missing' }>();
    rt.port.loadHandler = () => loadGate.promise;
    const loading = rt.account.load();
    const busy = await rt.account.resetAccount();
    expect(busy).toMatchObject({ ok: false, code: 'busy' });
    loadGate.resolve({ status: 'missing' });
    await loading;
    rt.port.loadHandler = null;
    expect(rt.account.getPhase()).toBe('onboarding');
    expect(rt.port.resetCalls).toBe(0);
    // Now hold a real reset open and try a second one.
    const resetGate = deferred<void>();
    rt.port.resetHandler = async (options) => {
      await resetGate.promise;
      return rt.store.reset(options);
    };
    const first = rt.account.resetAccount();
    const second = await rt.account.resetAccount();
    expect(second).toMatchObject({ ok: false, code: 'in_progress' });
    resetGate.resolve();
    expect(await first).toEqual({ ok: true });
    expect(rt.port.resetCalls).toBe(1);
    expect(rt.account.getPhase()).toBe('onboarding');
  });

  it('waits for an in-flight save, abandons a queued exclusive, wipes stored rows, and unlocks the service', async () => {
    const rt = makeRuntime();
    await rt.account.load();
    mustOk(rt.account.submit([addGold(10)], { mutationId: 'seed' }));
    await waitFor(() => rt.account.getSaveStatus().phase === 'clean' && rt.account.getSaveStatus().lastSavedRevision === 1, 'seed clean');
    const hold = gateCommits(rt.port);
    mustOk(rt.account.submit([addGold(25)], { mutationId: 'in-flight' }));
    await waitFor(() => hold.gates.length === 1, 'ordinary reaches port');
    const exclusive = rt.account.commitExclusive([addGold(100)], { mutationId: 'ex-abandoned' });
    const resetting = rt.account.resetAccount();
    expect(rt.port.resetCalls).toBe(0);
    const lockedSubmit = rt.account.submit([addGold(1)]);
    expect(lockedSubmit.ok).toBe(false);
    if (!lockedSubmit.ok) expect(lockedSubmit.code).toBe('transaction_locked');
    const lockedExclusive = await rt.account.commitExclusive([addGold(2)], { mutationId: 'ex-locked' });
    expect(lockedExclusive.ok).toBe(false);
    if (!lockedExclusive.ok) expect(lockedExclusive.code).toBe('transaction_locked');
    expect((await rt.account.resetAccount())).toMatchObject({ ok: false, code: 'in_progress' });
    expect(rt.port.resetCalls).toBe(0);
    hold.releaseNext();
    const resetResult = await resetting;
    expect(resetResult).toEqual({ ok: true });
    expect(rt.port.resetCalls).toBe(1);
    expect(rt.port.resetOptions[0]).toBeUndefined();
    const abandoned = await exclusive;
    expect(abandoned).toMatchObject({ ok: false, code: 'reset_in_progress', retryable: false });
    expect(rt.port.commits.map((c) => c.mutationId)).toEqual(['seed', 'in-flight']);
    expect(rt.account.getPhase()).toBe('onboarding');
    expect(rt.account.getSnapshot()).toBeNull();
    expect(rt.account.getLoadResult()).toEqual({ status: 'missing' });
    expect(rt.account.getSaveStatus()).toMatchObject({ phase: 'clean', dirty: false, failure: null, pendingBatches: 0, lastSavedRevision: 0 });
    const reloaded = makeRuntime({ storage: rt.storage });
    expect((await reloaded.account.load()).status).toBe('missing');
    rt.port.commitHandler = null;
    mustOk(rt.account.submit([addGold(5)], { mutationId: 'fresh-start' }));
    await waitFor(() => rt.account.getSaveStatus().phase === 'clean' && rt.account.getSaveStatus().lastSavedRevision === 1, 'fresh save after reset');
    expect(rt.account.getPhase()).toBe('ready');
    expect(snap(rt.account)).toMatchObject({ gold: 5, revision: 1 });
  });

  it('keeps dirty memory, failure state and stored rows when reset fails, then lets retrySave recover', async () => {
    const rt = makeRuntime();
    await rt.account.load();
    let commitsFail = 2;
    rt.port.commitHandler = async (request, forward) => {
      if (commitsFail > 0) { commitsFail -= 1; return failedCommit(request, 'write_failed', 'stage', true, 'quota'); }
      return forward();
    };
    mustOk(rt.account.submit([addGold(25)], { mutationId: 'm1' }));
    await waitFor(() => rt.account.getSaveStatus().phase === 'failed', 'ordinary failure');
    rt.port.resetHandler = async () => ({ status: 'failed', code: 'reset_failed', message: 'reset io failed' });
    const reset = await rt.account.resetAccount();
    expect(reset).toEqual({ ok: false, code: 'reset_failed', message: 'reset io failed' });
    expect(rt.account.getPhase()).toBe('onboarding');
    expect(snap(rt.account)).toMatchObject({ gold: 25, revision: 1 });
    expect(rt.account.getSaveStatus()).toMatchObject({ phase: 'failed', dirty: true, pendingBatches: 1, failure: { mutationId: 'm1', code: 'write_failed' } });
    expect(rt.storage.peek(rt.store.keys.main)).toBeNull();
    expect(rt.port.commits).toHaveLength(2);
    rt.port.resetHandler = null;
    rt.port.commitHandler = null;
    const retried = await rt.account.retrySave();
    expect(retried.ok).toBe(true);
    expect(rt.account.getPhase()).toBe('ready');
    expect(rt.account.getSaveStatus()).toMatchObject({ phase: 'clean', dirty: false, failure: null, lastSavedRevision: 1 });
    expect(snap(rt.account)).toMatchObject({ gold: 25, revision: 1 });
    const reloaded = makeRuntime({ storage: rt.storage });
    await reloaded.account.load();
    expect(snap(reloaded.account)).toMatchObject({ gold: 25, revision: 1 });
  });

  it('maps a thrown reset to reset_failed and keeps a clean loaded profile intact', async () => {
    const rt = makeRuntime();
    await rt.account.load();
    mustOk(rt.account.submit([addGold(30)], { mutationId: 'seed' }));
    await waitFor(() => rt.account.getSaveStatus().phase === 'clean' && rt.account.getSaveStatus().lastSavedRevision === 1, 'seed clean');
    rt.port.resetHandler = async () => { throw new Error('reset bridge down'); };
    const reset = await rt.account.resetAccount();
    expect(reset).toEqual({ ok: false, code: 'reset_failed', message: 'reset bridge down' });
    expect(rt.account.getPhase()).toBe('ready');
    expect(snap(rt.account)).toMatchObject({ gold: 30, revision: 1 });
    expect(rt.account.getSaveStatus()).toMatchObject({ phase: 'clean', dirty: false, failure: null, lastSavedRevision: 1 });
    rt.port.resetHandler = null;
    mustOk(rt.account.submit([addGold(1)], { mutationId: 'after-failed-reset' }));
    await waitFor(() => rt.account.getSaveStatus().phase === 'clean' && rt.account.getSaveStatus().lastSavedRevision === 2, 'save resumes after failed reset');
    expect(snap(rt.account).gold).toBe(31);
    const reloaded = makeRuntime({ storage: rt.storage });
    await reloaded.account.load();
    expect(snap(reloaded.account).gold).toBe(31);
  });
});
