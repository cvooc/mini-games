/** Save coordinator / local account backend tests (Node MemoryStorage, no browser APIs). */
import { describe, it, expect } from 'vitest';
import { LocalAccountBackend, buildDefaults } from '../../../cocos/time-survival/assets/scripts/app/localBackend';
import { MemoryStorage } from '../../../cocos/time-survival/assets/scripts/platform/storage';
import { LocalProfileStore } from '../../../cocos/time-survival/assets/scripts/platform/local-profile-store';
import type { ProfileCommitRequest, ProfileCommitResult } from '../../../cocos/time-survival/assets/scripts/platform/profile-port';
import type { AccountCommand } from '../../../cocos/time-survival/assets/scripts/core/account/commands';
import { adEligible } from '../../../cocos/time-survival/assets/scripts/app/policy';

async function waitUntil(pred: () => boolean, timeoutMs = 1500): Promise<void> { const start = Date.now(); while (!pred()) { if (Date.now() - start > timeoutMs) throw new Error('waitUntil timeout'); await new Promise((r) => setTimeout(r, 5)); } }
async function boot(storage = new MemoryStorage()): Promise<LocalAccountBackend> { const b = new LocalAccountBackend({ storage, devMock: true }); await b.load(); return b; }
const AD04 = (attemptId: string, localDate: string, at = Date.now()) => [{ type: 'REDEEM_AD_REWARD', attemptId, adKind: 'AD04', targetId: null, localDate, at }] as any;

interface ObservedCommit {
  request: { mutationId: string; expectedRevision: number; commands: AccountCommand[] };
  result: { status: ProfileCommitResult['status']; mutationId: string; revision: number | null; currentRevision: number | null; code: string | null; message: string | null; stage: string | null };
}

/** Wrap the real LocalProfileStore.commit on the real LocalAccountBackend (no fake store/backend). */
function observeRealCommits(backend: LocalAccountBackend): { calls: ObservedCommit[]; store: LocalProfileStore } {
  const store = (backend as unknown as { store: LocalProfileStore }).store;
  expect(store).toBeInstanceOf(LocalProfileStore);
  const calls: ObservedCommit[] = [];
  const realCommit = store.commit.bind(store);
  store.commit = async (request: ProfileCommitRequest): Promise<ProfileCommitResult> => {
    const result = await realCommit(request);
    let revision: number | null = null;
    let currentRevision: number | null = null;
    let code: string | null = null;
    let message: string | null = null;
    let stage: string | null = null;
    if (result.status === 'committed' || result.status === 'duplicate' || result.status === 'rejected') revision = result.revision;
    if (result.status === 'conflict') currentRevision = result.currentRevision;
    if (result.status === 'failed' || result.status === 'rejected') { code = result.code; message = result.message; }
    if (result.status === 'failed' && result.stage !== undefined) stage = result.stage;
    calls.push({
      request: { mutationId: request.mutationId, expectedRevision: request.expectedRevision, commands: request.commands.map((command) => structuredClone(command)) },
      result: { status: result.status, mutationId: result.mutationId, revision, currentRevision, code, message, stage },
    });
    return result;
  };
  return { calls, store };
}

describe('LocalAccountBackend ordinary saves', () => {
  it('starts in onboarding, applies optimistically, persists, and reloads from the same storage', async () => {
    const storage = new MemoryStorage(); const b = await boot(storage);
    expect(b.getPhase()).toBe('onboarding');
    const r = b.submit([{ type: 'SET_SETTING', key: 'onboarded', value: true }]);
    expect(r.ok).toBe(true);
    expect(b.getSnapshot().settings.onboarded).toBe(true);
    await waitUntil(() => b.getSaveStatus().phase === 'clean' && !b.getSaveStatus().dirty);
    const b2 = await boot(storage);
    expect(b2.getPhase()).toBe('ready');
    expect(b2.getSaveStatus().phase).toBe('clean');
    expect(b2.getSnapshot().settings.onboarded).toBe(true);
    expect(b2.getSnapshot().gold).toBe(0);
  });
  it('auto-retries ordinary save once, fails without MD07 in combat, surfaces MD07 at safe point and survives manual retry', async () => {
    const b = await boot();
    b.devFaults.saveFail = true; b.setCombatActive(true);
    const r = b.submit([{ type: 'SET_SETTING', key: 'sfx', value: false }]);
    expect(r.ok).toBe(true);
    await waitUntil(() => b.getSaveStatus().phase === 'failed');
    const failed = b.getSaveStatus();
    expect(failed.md07Visible).toBe(false);
    expect(b.hasPendingOrdinaryFailure()).toBe(true);
    // leaving combat enters the safe point and may now raise MD07.
    b.setCombatActive(false);
    expect(b.getSaveStatus().md07Visible).toBe(true);
    // one manual retry while still failing keeps the failure and adds the honest warning.
    const retryFail = await b.retrySave();
    expect(retryFail.ok).toBe(false);
    expect(retryFail.saveStatus.phase).toBe('failed');
    expect(retryFail.saveStatus.failure?.message).toContain('仍无法保存');
    expect(retryFail.saveStatus.md07Visible).toBe(true);
    // after storage recovers, retrying the same queued batch persists it.
    b.devFaults.saveFail = false;
    const retryOk = await b.retrySave();
    expect(retryOk.ok).toBe(true);
    expect(b.getSaveStatus().phase).toBe('clean');
    expect(b.hasPendingOrdinaryFailure()).toBe(false);
  });
});

describe('LocalAccountBackend real LocalProfileStore commit retry and ordering', () => {
  it('keeps one explicit settle-* mutationId and command batch through failed auto/manual retries, committing revision +1 only on recovery', async () => {
    const storage = new MemoryStorage();
    const b = await boot(storage);
    const { calls } = observeRealCommits(b);
    const mutationId = 'settle-run-s01-20261224';
    const commands: AccountCommand[] = [
      { type: 'SETTLE_RUN', resultId: 'result-settle-retry-native', outcome: 'failed', stageId: 'S01', heroId: 'C01', gold: 7 },
    ];
    expect(b.getPersistedRevision()).toBe(0);

    b.devFaults.saveFail = true;
    expect(b.submit(commands, { mutationId }).ok).toBe(true);
    await waitUntil(() => b.getSaveStatus().phase === 'failed' && calls.length === 2);
    expect(calls.map((call) => call.result.status)).toEqual(['failed', 'failed']);
    for (const call of calls) {
      expect(call.request).toEqual({ mutationId, expectedRevision: 0, commands });
      expect(call.result).toMatchObject({ status: 'failed', mutationId, code: 'write_failed', revision: null, stage: 'stage' });
      expect(call.result.message).toContain('存储空间不足');
    }
    const failedAuto = b.getSaveStatus();
    expect(failedAuto).toMatchObject({ phase: 'failed', dirty: true, retrying: false, md07Visible: false, failure: { code: 'write_failed' } });
    expect(failedAuto.failure?.at).toEqual(expect.any(Number));
    expect(failedAuto.failure?.message).toContain('存储空间不足');
    expect(b.getPersistedRevision()).toBe(0);
    expect(b.getSnapshot().gold).toBe(7);

    // The real manual retry while storage is still failing reuses the retained head batch once.
    const failedRetry = await b.retrySave();
    expect(failedRetry.ok).toBe(false);
    expect(failedRetry.saveStatus.phase).toBe('failed');
    expect(failedRetry.saveStatus.md07Visible).toBe(true);
    expect(failedRetry.saveStatus.failure).toMatchObject({ code: 'write_failed' });
    expect(failedRetry.saveStatus.failure?.message).toContain('存储空间不足');
    expect(failedRetry.saveStatus.failure?.message).toContain('仍无法保存');
    expect(calls).toHaveLength(3);
    expect(calls[2].request).toEqual({ mutationId, expectedRevision: 0, commands });
    expect(calls[2].result).toMatchObject({ status: 'failed', mutationId, code: 'write_failed', revision: null, stage: 'stage' });
    expect(b.getPersistedRevision()).toBe(0);
    expect(b.getSaveStatus().dirty).toBe(true);

    // Clear the injected fault: the real retry commits the SAME batch, not a reconstructed or duplicated one.
    b.devFaults.saveFail = false;
    const recovered = await b.retrySave();
    expect(recovered.ok).toBe(true);
    expect(recovered.saveStatus).toMatchObject({ phase: 'clean', dirty: false, retrying: false, failure: null, md07Visible: false });
    expect(calls).toHaveLength(4);
    expect(calls[3].request).toEqual({ mutationId, expectedRevision: 0, commands });
    expect(calls[3].result).toMatchObject({ status: 'committed', mutationId, revision: 1, currentRevision: null, code: null, message: null, stage: null });
    expect(b.getPersistedRevision()).toBe(1);
    expect(calls.map((call) => call.result.status)).toEqual(['failed', 'failed', 'failed', 'committed']);
    expect(calls.every((call) => call.request.mutationId === mutationId && call.result.mutationId === mutationId && call.request.expectedRevision === 0)).toBe(true);
    expect(calls.every((call) => JSON.stringify(call.request.commands) === JSON.stringify(commands))).toBe(true);

    // With the queue drained, another manual retry is a no-op: no commit and no revision bump.
    const idleRetry = await b.retrySave();
    expect(idleRetry.ok).toBe(true);
    expect(calls).toHaveLength(4);
    expect(b.getPersistedRevision()).toBe(1);

    // Reload the real storage: settlement and ledger exist once, and failures never advanced the persisted revision.
    const reloaded = await boot(storage);
    expect(reloaded.getPersistedRevision()).toBe(1);
    expect(reloaded.getSnapshot().revision).toBe(1);
    expect(reloaded.getSnapshot().lastMutationId).toBe(mutationId);
    expect(reloaded.getSnapshot().mutationLedger[mutationId]).toBe(1);
    expect(reloaded.getSnapshot().gold).toBe(7);
    expect(reloaded.getSnapshot().totalGoldEarned).toBe(7);
    expect(reloaded.getSnapshot().clears).toBe(0);
  });

  it('commits a failed head then queued batches in FIFO order and leaves native storage untouched on duplicate replay or stale-revision conflict', async () => {
    const storage = new MemoryStorage();
    const b = await boot(storage);
    const { calls, store } = observeRealCommits(b);
    const firstCommands: AccountCommand[] = [{ type: 'SET_SETTING', key: 'sfx', value: false }];
    const secondCommands: AccountCommand[] = [{ type: 'SET_SETTING', key: 'music', value: false }];

    b.devFaults.saveFail = true;
    expect(b.submit(firstCommands, { mutationId: 'settle-queue-a' }).ok).toBe(true);
    expect(b.submit(secondCommands, { mutationId: 'settle-queue-b' }).ok).toBe(true);
    await waitUntil(() => b.getSaveStatus().phase === 'failed' && calls.length === 2);
    const rows = (call: ObservedCommit) => [call.request.mutationId, call.request.expectedRevision, call.result.status, call.result.revision];
    expect(calls.map(rows)).toEqual([
      ['settle-queue-a', 0, 'failed', null],
      ['settle-queue-a', 0, 'failed', null],
    ]);
    expect(b.getPersistedRevision()).toBe(0);

    b.devFaults.saveFail = false;
    const retried = await b.retrySave();
    expect(retried.ok).toBe(true);
    expect(calls.map(rows)).toEqual([
      ['settle-queue-a', 0, 'failed', null],
      ['settle-queue-a', 0, 'failed', null],
      ['settle-queue-a', 0, 'committed', 1],
      ['settle-queue-b', 1, 'committed', 2],
    ]);
    expect(calls[2].request.commands).toEqual(firstCommands);
    expect(calls[3].request.commands).toEqual(secondCommands);
    expect(calls.every((call) => call.result.mutationId === call.request.mutationId)).toBe(true);
    expect(b.getPersistedRevision()).toBe(2);
    expect(b.getSaveStatus()).toMatchObject({ phase: 'clean', dirty: false, retrying: false, failure: null });

    const committedStorage = storage.snapshot();
    expect(Object.keys(committedStorage).sort()).toEqual([store.keys.backup, store.keys.main].sort());

    // Replaying the already-committed mutationId returns duplicate even with stale expectedRevision and writes nothing.
    const duplicate = await store.commit({ mutationId: 'settle-queue-b', expectedRevision: 1, commands: secondCommands });
    expect(duplicate).toMatchObject({ status: 'duplicate', mutationId: 'settle-queue-b', revision: 2 });
    expect(calls[4]).toEqual({
      request: { mutationId: 'settle-queue-b', expectedRevision: 1, commands: secondCommands },
      result: { status: 'duplicate', mutationId: 'settle-queue-b', revision: 2, currentRevision: null, code: null, message: null, stage: null },
    });

    // A fresh mutationId at the stale revision is a conflict: neither revision nor persisted rows change.
    const stale = [{ type: 'SET_SETTING', key: 'screenShake', value: false }] as AccountCommand[];
    const conflict = await store.commit({ mutationId: 'settle-queue-stale', expectedRevision: 1, commands: stale });
    expect(conflict).toMatchObject({ status: 'conflict', mutationId: 'settle-queue-stale', expectedRevision: 1, currentRevision: 2 });
    expect(calls[5]).toEqual({
      request: { mutationId: 'settle-queue-stale', expectedRevision: 1, commands: stale },
      result: { status: 'conflict', mutationId: 'settle-queue-stale', revision: null, currentRevision: 2, code: null, message: null, stage: null },
    });
    expect(storage.snapshot()).toEqual(committedStorage);
    expect(b.getPersistedRevision()).toBe(2);

    const reloaded = await boot(storage);
    expect(reloaded.getPersistedRevision()).toBe(2);
    expect(reloaded.getSnapshot()).toMatchObject({ revision: 2, lastMutationId: 'settle-queue-b', settings: { sfx: false, music: false } });
    expect(reloaded.getSnapshot().settings.screenShake).toBeUndefined();
    expect(reloaded.getSnapshot().mutationLedger).toMatchObject({ 'settle-queue-a': 1, 'settle-queue-b': 2 });
    expect(reloaded.getSnapshot().mutationLedger['settle-queue-stale']).toBeUndefined();
  });
});


describe('LocalAccountBackend AD exclusive rewards', () => {
  it('rejects an exclusive commit when storage fails, leaves memory untouched, then retries the same attempt id to grant AD04 exactly once', async () => {
    const b = await boot(); const today = '2026-12-23';
    expect(adEligible(b.getSnapshot(), 'AD04', null, today)).toMatchObject({ eligible: true, remainingToday: 5 });
    b.devFaults.saveFail = true;
    const fail = await b.commitExclusive(AD04('att-1', today, 1000), { mutationId: 'ad-att-1' });
    expect(fail.ok).toBe(false);
    expect(b.getSnapshot().gold).toBe(0);
    expect(b.getSnapshot().ad.dailySuccessCount).toBe(0);
    b.devFaults.saveFail = false;
    const ok = await b.commitExclusive(AD04('att-1', today, 1000), { mutationId: 'ad-att-1' });
    expect(ok.ok).toBe(true);
    expect(b.getSnapshot().gold).toBe(100);
    expect(b.getSnapshot().totalGoldEarned).toBe(0);
    expect(b.getSnapshot().ad.dailySuccessCount).toBe(1);
    expect(adEligible(b.getSnapshot(), 'AD04', null, today)).toMatchObject({ eligible: true, remainingToday: 4 });
    // A second commit reusing the same attempt/receipt must not credit again.
    const dup = await b.commitExclusive(AD04('att-1', today, 1000), { mutationId: 'ad-att-1' });
    expect(dup.ok).toBe(true);
    expect(b.getSnapshot().gold).toBe(100);
    expect(b.getSnapshot().ad.dailySuccessCount).toBe(1);
  });
  it('exposes data-driven AD offer eligibility from config/policy', async () => {
    const b = await boot(); const s = b.getSnapshot(); const today = '2026-12-23';
    expect(adEligible(s, 'AD04', null, today).eligible).toBe(true);
    expect(adEligible(s, 'AD02', 'W03', today).eligible).toBe(true);
    expect(adEligible(s, 'AD02', 'W08', today).eligible).toBe(true);
    expect(adEligible(s, 'AD02', 'W01', today).eligible).toBe(false);
    expect(adEligible(s, 'AD03', 'C02', today).eligible).toBe(true);
    expect(adEligible(s, 'AD03', 'C06', today).eligible).toBe(true);
    expect(adEligible(s, 'AD03', 'C01', today).eligible).toBe(false);
  });
  it('persists AD04 then AD02/AD03 redemptions under the real config-driven ACCOUNT_POLICY (regression: store must receive policy hooks)', async () => {
    const storage = new MemoryStorage(); const b = await boot(storage); const today = '2026-12-23';
    const a4 = await b.commitExclusive(AD04('att-04', today, 1000), { mutationId: 'ad-att-04' });
    expect(a4.ok).toBe(true); expect(b.getSnapshot().gold).toBe(100);
    const a2 = await b.commitExclusive([{ type: 'REDEEM_AD_REWARD', attemptId: 'att-02-w03', adKind: 'AD02', targetId: 'W03', localDate: today, at: 1001 }] as any, { mutationId: 'ad-att-02-w03' });
    expect(a2.ok).toBe(true);
    expect(b.getSnapshot().unlockedWeaponIds).toContain('W03');
    expect(b.getSnapshot().ad.grants.weapons).toContain('W03');
    // AD02 does not bundle the matching passive unlock.
    expect(b.getSnapshot().unlockedPassiveIds.some((id) => id === 'P03')).toBe(false);
    const a3 = await b.commitExclusive([{ type: 'REDEEM_AD_REWARD', attemptId: 'att-03-c02', adKind: 'AD03', targetId: 'C02', localDate: today, at: 1002 }] as any, { mutationId: 'ad-att-03-c02' });
    expect(a3.ok).toBe(true);
    expect(b.getSnapshot().ownedHeroIds).toContain('C02');
    expect(b.getSnapshot().ad.grants.heroes).toContain('C02');
    expect(b.getSnapshot().gold).toBe(100);
    // Reload from disk to confirm the store accepted and kept the rewards (not only optimistic memory).
    const b2 = await boot(storage); const s2 = b2.getSnapshot();
    expect(s2.unlockedWeaponIds).toContain('W03');
    expect(s2.ownedHeroIds).toContain('C02');
    expect(s2.gold).toBe(100);
    expect(adEligible(s2, 'AD02', 'W03', today).eligible).toBe(false);
    expect(adEligible(s2, 'AD03', 'C02', today).eligible).toBe(false);
    expect(adEligible(s2, 'AD03', 'C03', today).eligible).toBe(true);
  });
  it('resetAccount wipes progress back to onboarding defaults', async () => {
    const b = await boot();
    b.devMock && (b as any);
    const ok = await b.commitExclusive(AD04('att-r', '2026-12-23', 1000), { mutationId: 'ad-att-r' });
    expect(ok.ok).toBe(true); expect(b.getSnapshot().gold).toBe(100);
    const res = await b.resetAccount();
    expect(res.ok).toBe(true);
    expect(b.getPhase()).toBe('onboarding');
    expect(b.getSnapshot().gold).toBe(0);
    expect(b.getSnapshot().ad.dailySuccessCount).toBe(0);
  });
  it('defaults come from progression config (starter hero/weapon/stage lists)', () => {
    const d = buildDefaults();
    expect(d.starterHeroIds).toContain('C01');
    expect(d.starterStageIds).toEqual(['S01']);
    expect(d.starterWeaponIds.length).toBeGreaterThan(0);
  });
});
