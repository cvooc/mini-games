import { describe, it, expect } from 'vitest';
import { AccountService } from '../../../cocos/time-survival/assets/scripts/core/account/account-service';
import type { SubmitResult } from '../../../cocos/time-survival/assets/scripts/core/account/account-service';
import { AdRewardService } from '../../../cocos/time-survival/assets/scripts/core/account/ad-reward-service';
import type { AdFlowResult } from '../../../cocos/time-survival/assets/scripts/core/account/ad-reward-service';
import type { AccountPolicyInput } from '../../../cocos/time-survival/assets/scripts/core/account/policy';
import type { AccountSnapshot, AdKind } from '../../../cocos/time-survival/assets/scripts/core/account/types';
import { LocalProfileStore } from '../../../cocos/time-survival/assets/scripts/platform/local-profile-store';
import { MemoryStorage, StorageDeviceStore } from '../../../cocos/time-survival/assets/scripts/platform/storage';
import { FixedOffsetCalendar, ManualClock } from '../../../cocos/time-survival/assets/scripts/platform/clock';
import type { CalendarPort } from '../../../cocos/time-survival/assets/scripts/platform/clock';
import { SequentialIdPort } from '../../../cocos/time-survival/assets/scripts/platform/ids';
import { MockAdPort } from '../../../cocos/time-survival/assets/scripts/platform/mock-ad-port';
import type { PendingMockAdResult } from '../../../cocos/time-survival/assets/scripts/platform/mock-ad-port';
import { TestPort, addGold, deferred, failedCommit, flush, waitFor } from './test-support';

const T0 = Date.UTC(2023, 11, 23, 10, 0, 0); // 2023-12-23T10:00:00Z
const DAY_MS = 24 * 60 * 60 * 1000;

/** Test-local policy hooks using neutral fixture IDs (no engine content IDs are special-cased). */
const BASE_POLICY: AccountPolicyInput = {
  isAdWeaponEligible: (id) => id === 'weapon-offer' || id === 'weapon-alt',
  isAdHeroEligible: (id) => id === 'hero-offer' || id === 'hero-alt' || id === 'hero-qualified',
  isHeroQualified: (_snapshot, id) => id === 'hero-qualified',
};

interface AdRuntime {
  storage: MemoryStorage;
  port: TestPort;
  clock: ManualClock;
  calendar: CalendarPort;
  adPort: MockAdPort;
  account: AccountService;
  ads: AdRewardService;
}

function makeRuntime(options: {
  storage?: MemoryStorage;
  adPort?: MockAdPort;
  policy?: AccountPolicyInput;
  now?: number;
  calendar?: CalendarPort;
} = {}): AdRuntime {
  const storage = options.storage === undefined ? new MemoryStorage() : options.storage;
  const policy = options.policy === undefined ? BASE_POLICY : options.policy;
  const store = new LocalProfileStore({
    device: new StorageDeviceStore(storage), prefix: 'ads-test', policy,
  });
  const port = new TestPort(store);
  const clock = new ManualClock(options.now === undefined ? T0 : options.now);
  const calendar = options.calendar === undefined ? new FixedOffsetCalendar(0) : options.calendar;
  const id = new SequentialIdPort('t');
  const adPort = options.adPort === undefined ? new MockAdPort({ autoPlay: false }) : options.adPort;
  const account = new AccountService({ port, policy, id, clock, calendar });
  const ads = new AdRewardService({ account, adPort, id, clock, calendar, policy });
  return { storage, port, clock, calendar, adPort, account, ads };
}

function snap(account: AccountService): AccountSnapshot {
  const snapshot = account.getSnapshot();
  if (snapshot === null) throw new Error('expected an account snapshot');
  return snapshot;
}

function mustOk(result: SubmitResult): asserts result is Extract<SubmitResult, { ok: true }> {
  if (!result.ok) throw new Error('submit failed: ' + result.code + ': ' + result.message);
}

async function seedReady(rt: AdRuntime, gold = 40): Promise<void> {
  await rt.account.load();
  mustOk(rt.account.submit([addGold(gold)], { mutationId: 'seed' }));
  await waitFor(() => rt.account.getSaveStatus().phase === 'clean' && rt.account.getSaveStatus().lastSavedRevision === 1, 'seed saved');
}

/** Opens a manual mock ad, resolves it as completed and returns the persisted flow result. */
async function runCompletedAd(rt: AdRuntime, adKind: AdKind, targetId: string | null): Promise<AdFlowResult> {
  const opened = rt.ads.open(adKind, targetId);
  expect(opened.phase).toBe('confirm');
  const flow = rt.ads.confirm();
  await waitFor(() => rt.adPort.pendingCount() === 1, 'manual ad waiting');
  expect(rt.adPort.resolvePending({ outcome: 'completed' })).toBe(true);
  return flow;
}

describe('AdRewardService offers and eligibility', () => {
  it('opens only eligible offers, never requests an ad on open, and explains blocked offers', async () => {
    const rt = makeRuntime();
    await seedReady(rt);
    const opened = rt.ads.open('AD02', 'weapon-offer');
    expect(opened).toMatchObject({
      phase: 'confirm', adKind: 'AD02', targetId: 'weapon-offer', eligible: true,
      attemptId: null, reward: null, saveFailure: null, canRetrySave: false, canRetryAd: false, canCancel: true,
    });
    expect(rt.adPort.calls).toHaveLength(0);
    expect(rt.port.commits).toHaveLength(1);

    expect(rt.ads.cancel()).toMatchObject({ phase: 'idle', reason: 'cancelled', eligible: false });
    expect(rt.ads.open('AD02', 'weapon-not-offered')).toMatchObject({ phase: 'idle', eligible: false, reason: 'ad_not_eligible' });
    expect(rt.ads.open('AD03', 'hero-qualified')).toMatchObject({ phase: 'idle', eligible: false, reason: 'already_qualified' });
    expect(rt.ads.open('AD03', 'hero-not-offered')).toMatchObject({ phase: 'idle', eligible: false, reason: 'ad_not_eligible' });
    expect(rt.ads.open('AD04', 'unexpected-target')).toMatchObject({ phase: 'idle', eligible: false });
    expect(rt.ads.open('AD01', null)).toMatchObject({ phase: 'idle', eligible: false });
    expect(rt.adPort.calls).toHaveLength(0);

    // Owning the weapon through the ordinary account path makes the ad offer ineligible.
    mustOk(rt.account.submit([{ type: 'UNLOCK_WEAPONS', ids: ['weapon-offer'] }], { mutationId: 'grant-weapon' }));
    await waitFor(() => rt.account.getSaveStatus().phase === 'clean' && rt.account.getSaveStatus().lastSavedRevision === 2, 'grant saved');
    expect(rt.ads.open('AD02', 'weapon-offer')).toMatchObject({ phase: 'idle', eligible: false, reason: 'already_owned' });
    expect(rt.adPort.calls).toHaveLength(0);
    expect(rt.port.commits).toHaveLength(2);
  });

  it('fails closed for AD02/AD03 when the policy provides no eligibility hooks', async () => {
    const rt = makeRuntime({ policy: {} });
    await seedReady(rt);
    expect(rt.ads.open('AD02', 'weapon-offer')).toMatchObject({ phase: 'idle', eligible: false, reason: 'ad_not_eligible' });
    expect(rt.ads.open('AD03', 'hero-offer')).toMatchObject({ phase: 'idle', eligible: false, reason: 'ad_not_eligible' });
    // AD04 needs no content hook; it is a plain wallet reward for a ready account.
    expect(rt.ads.open('AD04', null)).toMatchObject({ phase: 'confirm', eligible: true });
    expect(rt.adPort.calls).toHaveLength(0);
  });

  it('does not open while the profile is still onboarding/not ready', async () => {
    const rt = makeRuntime();
    const loaded = await rt.account.load();
    expect(loaded.status).toBe('missing');
    expect(rt.account.getPhase()).toBe('onboarding');
    expect(rt.ads.open('AD04', null)).toMatchObject({ phase: 'idle', eligible: false, reason: 'not_ready', message: 'Account is not ready for rewarded ads' });
    const confirm = await rt.ads.confirm();
    expect(confirm).toMatchObject({ ok: false, phase: 'idle', attemptId: null, reward: null });
    expect(rt.adPort.calls).toHaveLength(0);
    expect(rt.port.commits).toHaveLength(0);
  });

  it('stale confirm revalidates against fresh account state and requests no ad', async () => {
    const rt = makeRuntime();
    await seedReady(rt);
    expect(rt.ads.open('AD02', 'weapon-offer').phase).toBe('confirm');
    // Player confirms only after the weapon was obtained elsewhere.
    mustOk(rt.account.submit([{ type: 'UNLOCK_WEAPONS', ids: ['weapon-offer'] }], { mutationId: 'unlock-before-confirm' }));
    await waitFor(() => rt.account.getSaveStatus().phase === 'clean' && rt.account.getSaveStatus().lastSavedRevision === 2, 'unlock saved');
    const result = await rt.ads.confirm();
    expect(result).toMatchObject({ ok: false, phase: 'idle', reason: 'already_owned', reward: null });
    expect(rt.ads.getView()).toMatchObject({ phase: 'idle', eligible: false, reason: 'already_owned', message: 'Offer is no longer available' });
    expect(rt.adPort.calls).toHaveLength(0);
    expect(rt.port.commits).toHaveLength(2);
  });
});

describe('AdRewardService reward shapes and persistence', () => {
  it('persists AD01 revive, AD02 weapon and AD03 hero receipts exactly once and reloads them', async () => {
    const rt = makeRuntime();
    await seedReady(rt);
    const phases: string[] = [];
    const off = rt.ads.subscribe((view) => { if (phases[phases.length - 1] !== view.phase) phases.push(view.phase); });
    const revive = await runCompletedAd(rt, 'AD01', 'run-1');
    off();
    expect(phases).toEqual(['confirm', 'loading', 'playing', 'saving', 'success']);
    expect(revive).toMatchObject({ ok: true, phase: 'success', reward: { revive: true } });
    const weapon = await runCompletedAd(rt, 'AD02', 'weapon-offer');
    expect(weapon).toMatchObject({ ok: true, phase: 'success', reward: { weaponId: 'weapon-offer' } });
    const hero = await runCompletedAd(rt, 'AD03', 'hero-offer');
    expect(hero).toMatchObject({ ok: true, phase: 'success', reward: { heroId: 'hero-offer' } });
    expect(rt.adPort.calls).toHaveLength(3);
    expect(rt.port.commits.map((commit) => commit.mutationId)).toEqual(['seed', revive.attemptId, weapon.attemptId, hero.attemptId]);
    for (const flow of [revive, weapon, hero]) {
      const command = rt.port.commits.find((commit) => commit.mutationId === flow.attemptId)?.commands[0];
      expect(command).toMatchObject({ type: 'REDEEM_AD_REWARD', attemptId: flow.attemptId, localDate: '2023-12-23', at: T0 });
    }
    const live = snap(rt.account);
    expect(live.unlockedWeaponIds).toContain('weapon-offer');
    expect(live.ownedHeroIds).toContain('hero-offer');
    expect(live.ad.grants).toEqual({ weapons: ['weapon-offer'], heroes: ['hero-offer'] });
    expect(live.ad.receipts[revive.attemptId as string].reward).toEqual({ revive: true });
    expect(live.ad.receipts[weapon.attemptId as string].reward).toEqual({ weaponId: 'weapon-offer' });
    expect(live.ad.receipts[hero.attemptId as string].reward).toEqual({ heroId: 'hero-offer' });
    expect(Object.keys(live.ad.receipts)).toHaveLength(3);
    expect(live.gold).toBe(40);
    // Each one-time offer is now closed without calling the ad port again.
    expect(rt.ads.open('AD01', 'run-1')).toMatchObject({ phase: 'idle', reason: 'ad_already_redeemed' });
    expect(rt.ads.open('AD02', 'weapon-offer')).toMatchObject({ phase: 'idle', reason: 'already_owned' });
    expect(rt.ads.open('AD03', 'hero-offer')).toMatchObject({ phase: 'idle', reason: 'already_owned' });
    expect(rt.adPort.calls).toHaveLength(3);
    expect(rt.port.commits).toHaveLength(4);

    const probe = makeRuntime({ storage: rt.storage });
    const loaded = await probe.account.load();
    expect(loaded.status).toBe('loaded');
    const restored = snap(probe.account);
    expect(restored.revision).toBe(4);
    expect(restored.gold).toBe(40);
    expect(restored.unlockedWeaponIds).toContain('weapon-offer');
    expect(restored.ownedHeroIds).toContain('hero-offer');
    expect(Object.keys(restored.ad.receipts).sort()).toEqual([revive.attemptId, weapon.attemptId, hero.attemptId].sort());
    expect(restored.ad.grants).toEqual({ weapons: ['weapon-offer'], heroes: ['hero-offer'] });
  });

  it('credits AD04 gold only to the wallet after persistence, caps at 5 per local day and resets on the next day', async () => {
    const rt = makeRuntime();
    await seedReady(rt, 40);
    const totalBefore = snap(rt.account).totalGoldEarned;
    const receipts: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      const result = await runCompletedAd(rt, 'AD04', null);
      expect(result).toMatchObject({ ok: true, phase: 'success', reward: { gold: 100 } });
      if (result.attemptId === null) throw new Error('missing attempt id');
      receipts.push(result.attemptId);
      const current = snap(rt.account);
      expect(current.gold).toBe(40 + 100 * (i + 1));
      expect(current.ad.dailySuccessCount).toBe(i + 1);
      expect(current.ad.dailyDate).toBe('2023-12-23');
      expect(current.totalGoldEarned).toBe(totalBefore);
    }
    expect(Object.keys(snap(rt.account).ad.receipts)).toHaveLength(5);
    expect(rt.port.commits).toHaveLength(6);
    expect(rt.adPort.calls).toHaveLength(5);
    expect(rt.ads.open('AD04', null)).toMatchObject({ phase: 'idle', eligible: false, reason: 'ad_daily_limit' });
    expect(rt.adPort.calls).toHaveLength(5);
    expect(rt.port.commits).toHaveLength(6);

    // The cap and wallet survive an app restart on the same local date.
    const probe = makeRuntime({ storage: rt.storage });
    expect((await probe.account.load()).status).toBe('loaded');
    expect(snap(probe.account)).toMatchObject({ gold: 540, revision: 6 });
    expect(snap(probe.account).totalGoldEarned).toBe(totalBefore);
    expect(snap(probe.account).ad.dailySuccessCount).toBe(5);
    expect(probe.ads.open('AD04', null)).toMatchObject({ phase: 'idle', eligible: false, reason: 'ad_daily_limit' });
    expect(probe.adPort.calls).toHaveLength(0);

    // Next device-local day (injected manual clock) opens a fresh allowance.
    rt.clock.set(T0 + DAY_MS);
    const nextDay = await runCompletedAd(rt, 'AD04', null);
    expect(nextDay).toMatchObject({ ok: true, phase: 'success', reward: { gold: 100 } });
    expect(rt.adPort.calls).toHaveLength(6);
    expect(receipts).not.toContain(nextDay.attemptId);
    const rolled = snap(rt.account);
    expect(rolled.gold).toBe(640);
    expect(rolled.totalGoldEarned).toBe(totalBefore);
    expect(rolled.ad.dailyDate).toBe('2023-12-24');
    expect(rolled.ad.dailySuccessCount).toBe(1);
    expect(Object.keys(rolled.ad.receipts)).toHaveLength(6);
    expect(rolled.ad.receipts[nextDay.attemptId as string].localDate).toBe('2023-12-24');
    expect(rt.port.commits).toHaveLength(7);

    const finalProbe = makeRuntime({ storage: rt.storage });
    await finalProbe.account.load();
    expect(snap(finalProbe.account)).toMatchObject({ gold: 640, revision: 7 });
    expect(snap(finalProbe.account).ad).toMatchObject({ dailyDate: '2023-12-24', dailySuccessCount: 1 });
    expect(finalProbe.ads.open('AD01', 'run-1')).toMatchObject({ phase: 'confirm' });
  });

  it('stamps the receipt localDate and at from the injected clock and calendar offset', async () => {
    const instant = Date.UTC(2023, 11, 23, 20, 0, 0); // still Dec 23 in UTC
    expect(new FixedOffsetCalendar(0).dateKey(instant)).toBe('2023-12-23');
    const rt = makeRuntime({ now: instant, calendar: new FixedOffsetCalendar(480) });
    await seedReady(rt);
    const result = await runCompletedAd(rt, 'AD04', null);
    expect(result.ok).toBe(true);
    const current = snap(rt.account);
    const attemptId = result.attemptId === null ? '' : result.attemptId;
    expect(current.ad.dailyDate).toBe('2023-12-24');
    expect(current.ad.receipts[attemptId]).toMatchObject({
      adKind: 'AD04', targetId: null, localDate: '2023-12-24', at: instant, reward: { gold: 100 },
    });
    expect(rt.port.commits[1].commands[0]).toMatchObject({ localDate: '2023-12-24', at: instant });
  });
});

describe('AdRewardService durability and failure recovery', () => {
  it('does not expose or persist the reward until the exclusive commit resolves', async () => {
    const rt = makeRuntime();
    await seedReady(rt);
    const gate = deferred<void>();
    let gated = 0;
    rt.port.commitHandler = async (_request, forward) => {
      gated += 1;
      await gate.promise;
      return forward();
    };
    expect(rt.ads.open('AD02', 'weapon-offer').phase).toBe('confirm');
    const flow = rt.ads.confirm();
    await waitFor(() => rt.adPort.pendingCount() === 1, 'ad pending');
    expect(rt.adPort.resolvePending({ outcome: 'completed' })).toBe(true);
    await waitFor(() => rt.port.commits.length === 2, 'ad commit started');
    expect(gated).toBe(1);
    const attemptId = rt.adPort.calls[0].attemptId;
    expect(rt.port.commits[1]).toMatchObject({ mutationId: attemptId, expectedRevision: 1 });
    // While the store is still writing, nothing visible or durable has changed.
    expect(rt.ads.getView()).toMatchObject({ phase: 'saving', attemptId, reward: null, eligible: true, canRetrySave: false, canCancel: false });
    expect(rt.ads.cancel()).toMatchObject({ phase: 'saving', attemptId });
    expect(rt.ads.close()).toMatchObject({ phase: 'saving', attemptId });
    expect(snap(rt.account).unlockedWeaponIds).not.toContain('weapon-offer');
    expect(snap(rt.account).ad.receipts).toEqual({});
    expect(snap(rt.account)).toMatchObject({ revision: 1, gold: 40 });
    const probe = makeRuntime({ storage: rt.storage });
    expect((await probe.account.load()).status).toBe('loaded');
    expect(snap(probe.account).unlockedWeaponIds).not.toContain('weapon-offer');
    expect(snap(probe.account).revision).toBe(1);
    expect(rt.adPort.calls).toHaveLength(1);

    gate.resolve();
    const result = await flow;
    expect(result).toMatchObject({ ok: true, phase: 'success', attemptId, reward: { weaponId: 'weapon-offer' } });
    const done = snap(rt.account);
    expect(done.revision).toBe(2);
    expect(done.unlockedWeaponIds).toContain('weapon-offer');
    expect(done.ad.receipts[attemptId].reward).toEqual({ weaponId: 'weapon-offer' });
    expect(done.ad.grants.weapons).toEqual(['weapon-offer']);
    expect(rt.port.commits).toHaveLength(2);
    expect(rt.adPort.calls).toHaveLength(1);
  });

  it('keeps a completed ad pending after a save failure and retrySave commits the same attempt/command once without replaying the ad', async () => {
    const rt = makeRuntime();
    await seedReady(rt);
    let failures = 0;
    rt.port.commitHandler = async (request, forward) => {
      if (failures < 1) { failures += 1; return failedCommit(request, 'write_failed', 'stage', true, 'quota exceeded'); }
      return forward();
    };
    const phases: string[] = [];
    rt.ads.subscribe((view) => { if (phases[phases.length - 1] !== view.phase) phases.push(view.phase); });
    expect(rt.ads.open('AD03', 'hero-offer').phase).toBe('confirm');
    const firstFlow = rt.ads.confirm();
    await waitFor(() => rt.adPort.pendingCount() === 1, 'ad pending');
    rt.adPort.resolvePending({ outcome: 'completed' });
    const failed = await firstFlow;
    const attemptId = rt.adPort.calls[0].attemptId;
    expect(failed).toMatchObject({ ok: false, phase: 'save-failed', reason: 'save_failed', attemptId, reward: null });
    expect(rt.ads.getView()).toMatchObject({
      phase: 'save-failed', adKind: 'AD03', targetId: 'hero-offer', attemptId, eligible: true, reason: 'save_failed', reward: null,
      saveFailure: { code: 'write_failed', message: 'quota exceeded' }, canRetrySave: true, canRetryAd: false, canCancel: false,
    });
    expect(phases).toEqual(['confirm', 'loading', 'playing', 'saving', 'save-failed']);
    // Re-opening another offer must not discard the pending reward.
    expect(rt.ads.open('AD04', null)).toMatchObject({ phase: 'save-failed', attemptId, targetId: 'hero-offer' });
    expect(rt.ads.cancel()).toMatchObject({ phase: 'save-failed', attemptId });
    expect(rt.port.commits).toHaveLength(2);
    expect(rt.port.commits[1]).toMatchObject({ mutationId: attemptId, expectedRevision: 1 });
    const expectedCommand = { type: 'REDEEM_AD_REWARD', attemptId, adKind: 'AD03', targetId: 'hero-offer', localDate: '2023-12-23', at: T0 };
    expect(rt.port.commits[1].commands).toEqual([expectedCommand]);
    expect(snap(rt.account).ownedHeroIds).not.toContain('hero-offer');
    expect(snap(rt.account).ad.receipts).toEqual({});
    expect(snap(rt.account)).toMatchObject({ revision: 1, gold: 40 });
    expect(rt.adPort.calls).toHaveLength(1);
    expect(rt.account.getSaveStatus()).toMatchObject({ phase: 'clean', dirty: false, failure: null, md07Visible: false });

    const retry = rt.ads.retrySave();
    expect(rt.ads.getView()).toMatchObject({ phase: 'saving', attemptId, saveFailure: null, canRetrySave: false });
    const succeeded = await retry;
    expect(succeeded).toMatchObject({ ok: true, phase: 'success', attemptId, reward: { heroId: 'hero-offer' } });
    expect(rt.ads.getView()).toMatchObject({ phase: 'success', attemptId, reward: { heroId: 'hero-offer' }, saveFailure: null });
    expect(rt.port.commits).toHaveLength(3);
    expect(rt.port.commits[2]).toEqual(rt.port.commits[1]);
    expect(rt.adPort.calls).toHaveLength(1);
    const saved = snap(rt.account);
    expect(saved).toMatchObject({ revision: 2, gold: 40 });
    expect(saved.ownedHeroIds.filter((id) => id === 'hero-offer')).toHaveLength(1);
    expect(saved.ad.grants.heroes).toEqual(['hero-offer']);
    expect(Object.keys(saved.ad.receipts)).toEqual([attemptId]);
    expect(saved.ad.receipts[attemptId].reward).toEqual({ heroId: 'hero-offer' });
    expect(rt.account.getSaveStatus()).toMatchObject({ phase: 'clean', dirty: false, failure: null });
    expect(phases[phases.length - 1]).toBe('success');

    const probe = makeRuntime({ storage: rt.storage });
    expect((await probe.account.load()).status).toBe('loaded');
    expect(snap(probe.account).revision).toBe(2);
    expect(snap(probe.account).ownedHeroIds.filter((id) => id === 'hero-offer')).toHaveLength(1);
    expect(Object.keys(snap(probe.account).ad.receipts)).toEqual([attemptId]);
    expect(probe.ads.open('AD03', 'hero-offer')).toMatchObject({ phase: 'idle', reason: 'already_owned' });
  });

  it('treats a retried commit as a duplicate success when the first write landed but its acknowledgement was lost', async () => {
    const rt = makeRuntime();
    await seedReady(rt);
    let loseAck = true;
    rt.port.commitHandler = async (request, forward) => {
      if (loseAck) {
        loseAck = false;
        await forward(); // durable write lands
        return failedCommit(request, 'write_failed', 'stage', true, 'ack lost after durable write');
      }
      return forward();
    };
    const phases: string[] = [];
    rt.ads.subscribe((view) => { if (phases[phases.length - 1] !== view.phase) phases.push(view.phase); });
    expect(rt.ads.open('AD04', null).phase).toBe('confirm');
    const firstFlow = rt.ads.confirm();
    await waitFor(() => rt.adPort.pendingCount() === 1, 'ad pending');
    rt.adPort.resolvePending({ outcome: 'completed' });
    const first = await firstFlow;
    const attemptId = rt.adPort.calls[0].attemptId;
    expect(first).toMatchObject({ ok: false, phase: 'save-failed', reason: 'save_failed', attemptId, reward: null });
    expect(rt.ads.getView()).toMatchObject({ phase: 'save-failed', attemptId, saveFailure: { code: 'write_failed', message: 'ack lost after durable write' } });
    // In-memory view has not been published yet, but the storage already durably holds the receipt.
    expect(snap(rt.account).gold).toBe(40);
    expect(snap(rt.account).ad.receipts).toEqual({});
    const landed = makeRuntime({ storage: rt.storage });
    expect((await landed.account.load()).status).toBe('loaded');
    expect(snap(landed.account)).toMatchObject({ gold: 140, revision: 2 });
    expect(snap(landed.account).ad.receipts[attemptId].reward).toEqual({ gold: 100 });

    const second = await rt.ads.retrySave();
    expect(second).toMatchObject({ ok: true, phase: 'success', attemptId, reward: { gold: 100 } });
    expect(rt.port.commits).toHaveLength(3);
    expect(rt.port.commits[1].mutationId).toBe(attemptId);
    expect(rt.port.commits[2].mutationId).toBe(attemptId);
    expect(rt.port.commits[2].commands).toEqual(rt.port.commits[1].commands);
    expect(rt.adPort.calls).toHaveLength(1);
    const saved = snap(rt.account);
    expect(saved).toMatchObject({ gold: 140, revision: 2 });
    expect(saved.ad.dailySuccessCount).toBe(1);
    expect(Object.keys(saved.ad.receipts)).toEqual([attemptId]);
    expect(phases[phases.length - 1]).toBe('success');

    const finalProbe = makeRuntime({ storage: rt.storage });
    await finalProbe.account.load();
    expect(snap(finalProbe.account).gold).toBe(140);
    expect(snap(finalProbe.account).ad.dailySuccessCount).toBe(1);
    expect(Object.keys(snap(finalProbe.account).ad.receipts)).toEqual([attemptId]);
  });

  it('maps an unsaved ordinary profile failure to save-failed without MD07, then recovers ordinary + ad retries on the same attempt', async () => {
    const rt = makeRuntime();
    await seedReady(rt);
    rt.account.setCombatActive(true);
    const md07Events: string[] = [];
    rt.account.onMd07((notice) => { md07Events.push(notice.failure.mutationId); });
    let ordinaryFailures = 0;
    rt.port.commitHandler = async (request, forward) => {
      const first = request.commands[0]?.type;
      // Fail the automatic retry as well so the ordinary batch enters the failed state.
      if (ordinaryFailures < 2 && first === 'ADD_EARNED_GOLD') {
        ordinaryFailures += 1;
        return failedCommit(request, 'write_failed', 'stage', true, 'quota exceeded');
      }
      return forward();
    };
    mustOk(rt.account.submit([addGold(5)], { mutationId: 'm-ordinary-fail' }));
    await waitFor(() => rt.account.getSaveStatus().phase === 'failed', 'ordinary failure recorded');
    expect(md07Events).toEqual([]);
    expect(rt.account.getSaveStatus().md07Visible).toBe(false);
    expect(snap(rt.account)).toMatchObject({ gold: 45, revision: 2 });
    // One initial ordinary attempt plus its single automatic retry were both rejected.
    expect(rt.port.commits).toHaveLength(3);
    expect(rt.port.commits.map((commit) => commit.mutationId)).toEqual(['seed', 'm-ordinary-fail', 'm-ordinary-fail']);

    expect(rt.ads.open('AD02', 'weapon-offer').phase).toBe('confirm');
    const adFlow = rt.ads.confirm();
    await waitFor(() => rt.adPort.pendingCount() === 1, 'ad pending');
    rt.adPort.resolvePending({ outcome: 'completed' });
    const adResult = await adFlow;
    const attemptId = rt.adPort.calls[0].attemptId;
    expect(adResult).toMatchObject({ ok: false, phase: 'save-failed', reason: 'save_failed', attemptId, reward: null });
    expect(rt.ads.getView()).toMatchObject({
      phase: 'save-failed', attemptId, saveFailure: { code: 'blocked_by_unsaved_changes' }, canRetrySave: true, canRetryAd: false,
    });
    // The exclusive transaction was blocked before touching the port and never raised MD07.
    expect(rt.port.commits).toHaveLength(3);
    expect(rt.adPort.calls).toHaveLength(1);
    expect(snap(rt.account).unlockedWeaponIds).not.toContain('weapon-offer');
    expect(snap(rt.account).ad.receipts).toEqual({});
    expect(rt.account.getSaveStatus()).toMatchObject({ phase: 'failed', failure: { mutationId: 'm-ordinary-fail' }, md07Visible: false });
    expect(md07Events).toEqual([]);

    // Retrying the ad before the ordinary profile is saved cannot bypass the blocker.
    const stillBlocked = await rt.ads.retrySave();
    expect(stillBlocked).toMatchObject({ ok: false, phase: 'save-failed', reason: 'save_failed', attemptId });
    expect(rt.ads.getView()).toMatchObject({ phase: 'save-failed', attemptId, saveFailure: { code: 'blocked_by_unsaved_changes' } });
    expect(rt.adPort.calls).toHaveLength(1);
    expect(rt.port.commits).toHaveLength(3);
    expect(md07Events).toEqual([]);

    const ordinaryRetry = await rt.account.retrySave();
    expect(ordinaryRetry.ok).toBe(true);
    expect(rt.account.getSaveStatus()).toMatchObject({ phase: 'clean', dirty: false, failure: null, md07Visible: false });
    expect(rt.port.commits).toHaveLength(4);
    expect(rt.port.commits[2]).toMatchObject({ mutationId: 'm-ordinary-fail', expectedRevision: 1 });
    expect(rt.port.commits[3]).toMatchObject({ mutationId: 'm-ordinary-fail', expectedRevision: 1 });
    expect(snap(rt.account).gold).toBe(45);
    expect(md07Events).toEqual([]);

    const adRetry = await rt.ads.retrySave();
    expect(adRetry).toMatchObject({ ok: true, phase: 'success', attemptId, reward: { weaponId: 'weapon-offer' } });
    expect(rt.port.commits).toHaveLength(5);
    expect(rt.port.commits[4]).toMatchObject({ mutationId: attemptId, expectedRevision: 2 });
    expect(rt.adPort.calls).toHaveLength(1);
    const recovered = snap(rt.account);
    expect(recovered).toMatchObject({ gold: 45, revision: 3 });
    expect(recovered.unlockedWeaponIds).toContain('weapon-offer');
    expect(Object.keys(recovered.ad.receipts)).toEqual([attemptId]);
    expect(md07Events).toEqual([]);
    expect(rt.account.getSaveStatus().md07Visible).toBe(false);
    expect(rt.account.enterSafePoint()).toBe(false);
    expect(md07Events).toEqual([]);
  });

  it('giveUp abandons an unpersisted reward without granting it or replaying the ad, and a fresh attempt can still succeed', async () => {
    const rt = makeRuntime();
    await seedReady(rt);
    let rejectAdSave = true;
    rt.port.commitHandler = async (request, forward) => {
      if (rejectAdSave) return failedCommit(request, 'write_failed', 'stage', true, 'disk full');
      return forward();
    };
    expect(rt.ads.open('AD02', 'weapon-offer').phase).toBe('confirm');
    const firstFlow = rt.ads.confirm();
    await waitFor(() => rt.adPort.pendingCount() === 1, 'ad pending');
    rt.adPort.resolvePending({ outcome: 'completed' });
    const first = await firstFlow;
    const firstAttemptId = rt.adPort.calls[0].attemptId;
    expect(first).toMatchObject({ ok: false, phase: 'save-failed', reason: 'save_failed', attemptId: firstAttemptId, reward: null });
    expect(rt.ads.getView()).toMatchObject({ phase: 'save-failed', attemptId: firstAttemptId, canRetrySave: true });

    expect(rt.ads.giveUp()).toMatchObject({ phase: 'idle', reason: 'abandoned', attemptId: null, reward: null, saveFailure: null, canRetrySave: false, canRetryAd: false });
    await expect(rt.ads.retrySave()).resolves.toMatchObject({ ok: false, phase: 'idle' });
    await flush(3);
    expect(rt.port.commits).toHaveLength(2);
    expect(rt.adPort.calls).toHaveLength(1);
    expect(snap(rt.account).unlockedWeaponIds).not.toContain('weapon-offer');
    expect(snap(rt.account).ad.receipts).toEqual({});
    const probe = makeRuntime({ storage: rt.storage });
    await probe.account.load();
    expect(snap(probe.account).unlockedWeaponIds).not.toContain('weapon-offer');
    expect(snap(probe.account).ad.receipts).toEqual({});

    rejectAdSave = false;
    expect(rt.ads.open('AD02', 'weapon-offer').phase).toBe('confirm');
    const second = await runCompletedAd(rt, 'AD02', 'weapon-offer');
    const secondAttemptId = rt.adPort.calls[1].attemptId;
    expect(secondAttemptId).not.toBe(firstAttemptId);
    expect(second).toMatchObject({ ok: true, phase: 'success', attemptId: secondAttemptId, reward: { weaponId: 'weapon-offer' } });
    expect(rt.adPort.calls).toHaveLength(2);
    expect(rt.port.commits).toHaveLength(3);
    const saved = snap(rt.account);
    expect(saved.unlockedWeaponIds.filter((id) => id === 'weapon-offer')).toHaveLength(1);
    expect(Object.keys(saved.ad.receipts)).toEqual([secondAttemptId]);
    expect(saved.ad.grants.weapons).toEqual(['weapon-offer']);
    const finalProbe = makeRuntime({ storage: rt.storage });
    await finalProbe.account.load();
    expect(Object.keys(snap(finalProbe.account).ad.receipts)).toEqual([secondAttemptId]);
  });
});

describe('AdRewardService ad outcomes, cancellation and retryAd', () => {
  it('grants and persists nothing for cancelled/failed/timeout/unknown, wrong attemptId, or thrown ad errors', async () => {
    const cases: Array<{ label: string; pending: PendingMockAdResult; reason: string }> = [
      { label: 'cancelled', pending: { outcome: 'cancelled' }, reason: 'cancelled' },
      { label: 'platform failed', pending: { outcome: 'failed' }, reason: 'failed' },
      { label: 'timeout', pending: { outcome: 'timeout' }, reason: 'timeout' },
      { label: 'unknown', pending: { outcome: 'unknown' }, reason: 'unknown' },
      { label: 'stale attempt id', pending: { outcome: 'completed', attemptId: 'someone-elses-attempt' }, reason: 'attempt_mismatch' },
      { label: 'thrown', pending: { throwError: 'sdk exploded' }, reason: 'ad_error' },
      { label: 'thrown with non-object', pending: { outcome: 'failed' }, reason: 'failed' },
    ];
    for (const testCase of cases) {
      const rt = makeRuntime();
      await seedReady(rt);
      expect(rt.ads.open('AD02', 'weapon-offer').phase).toBe('confirm');
      const flow = rt.ads.confirm();
      await waitFor(() => rt.adPort.pendingCount() === 1, 'ad pending: ' + testCase.label);
      const attemptId = rt.adPort.calls[0].attemptId;
      expect(rt.adPort.resolvePending(testCase.pending)).toBe(true);
      const result = await flow;
      expect(result, testCase.label).toMatchObject({ ok: false, phase: 'ad-failed', attemptId, reason: testCase.reason, reward: null });
      expect(rt.ads.getView(), testCase.label).toMatchObject({
        phase: 'ad-failed', adKind: 'AD02', targetId: 'weapon-offer', attemptId, eligible: false, reason: testCase.reason,
        reward: null, saveFailure: null, canRetryAd: true, canRetrySave: false, canCancel: false,
      });
      expect(rt.port.commits, testCase.label).toHaveLength(1);
      expect(rt.adPort.calls, testCase.label).toHaveLength(1);
      const current = snap(rt.account);
      expect(current.unlockedWeaponIds, testCase.label).not.toContain('weapon-offer');
      expect(current.ad.receipts, testCase.label).toEqual({});
      expect(current.ad.grants, testCase.label).toEqual({ weapons: [], heroes: [] });
      expect(current, testCase.label).toMatchObject({ gold: 40, revision: 1 });
    }
  });

  it('retryAd after a non-completed view starts a distinct attemptId and grants only the persisted second attempt', async () => {
    const rt = makeRuntime();
    await seedReady(rt);
    expect(rt.ads.open('AD02', 'weapon-offer').phase).toBe('confirm');
    const firstFlow = rt.ads.confirm();
    await waitFor(() => rt.adPort.pendingCount() === 1, 'first ad pending');
    const firstAttemptId = rt.adPort.calls[0].attemptId;
    rt.adPort.resolvePending({ outcome: 'failed', emitPlaying: false });
    const first = await firstFlow;
    expect(first).toMatchObject({ ok: false, phase: 'ad-failed', attemptId: firstAttemptId, reason: 'failed', reward: null });
    expect(rt.ads.getView()).toMatchObject({ phase: 'ad-failed', canRetryAd: true });

    const secondFlow = rt.ads.retryAd();
    await waitFor(() => rt.adPort.pendingCount() === 1, 'second ad pending');
    expect(rt.adPort.calls).toHaveLength(2);
    const secondAttemptId = rt.adPort.calls[1].attemptId;
    expect(secondAttemptId).not.toBe(firstAttemptId);
    expect(rt.ads.getView()).toMatchObject({ phase: 'loading', attemptId: secondAttemptId, adKind: 'AD02', targetId: 'weapon-offer' });
    expect(rt.port.commits).toHaveLength(1);
    expect(rt.adPort.resolvePending({ outcome: 'completed' })).toBe(true);
    const second = await secondFlow;
    expect(second).toMatchObject({ ok: true, phase: 'success', attemptId: secondAttemptId, reward: { weaponId: 'weapon-offer' } });
    expect(rt.port.commits).toHaveLength(2);
    expect(rt.port.commits[1].mutationId).toBe(secondAttemptId);
    expect(snap(rt.account).unlockedWeaponIds).toContain('weapon-offer');
    expect(Object.keys(snap(rt.account).ad.receipts)).toEqual([secondAttemptId]);
    const probe = makeRuntime({ storage: rt.storage });
    await probe.account.load();
    expect(snap(probe.account).unlockedWeaponIds).toContain('weapon-offer');
    expect(Object.keys(snap(probe.account).ad.receipts)).toEqual([secondAttemptId]);
  });

  it('does not request an ad when availability is false, and a later retry gets a new attemptId', async () => {
    const rt = makeRuntime();
    await seedReady(rt);
    rt.adPort.available = false;
    expect(rt.ads.open('AD04', null).phase).toBe('confirm');
    const first = await rt.ads.confirm();
    expect(first).toMatchObject({ ok: false, phase: 'ad-failed', reason: 'ad_unavailable', reward: null });
    const failedAttemptId = first.attemptId;
    expect(failedAttemptId).not.toBeNull();
    expect(rt.adPort.calls).toHaveLength(0);
    expect(rt.port.commits).toHaveLength(1);
    expect(rt.ads.getView()).toMatchObject({ phase: 'ad-failed', reason: 'ad_unavailable', canRetryAd: true });
    expect(snap(rt.account)).toMatchObject({ gold: 40, revision: 1 });
    expect(snap(rt.account).ad.receipts).toEqual({});

    rt.adPort.available = true;
    const secondFlow = rt.ads.retryAd();
    await waitFor(() => rt.adPort.pendingCount() === 1, 'retry ad pending');
    expect(rt.adPort.calls).toHaveLength(1);
    const secondAttemptId = rt.adPort.calls[0].attemptId;
    expect(secondAttemptId).not.toBe(failedAttemptId);
    rt.adPort.resolvePending({ outcome: 'completed' });
    const second = await secondFlow;
    expect(second).toMatchObject({ ok: true, phase: 'success', attemptId: secondAttemptId, reward: { gold: 100 } });
    expect(snap(rt.account)).toMatchObject({ gold: 140, revision: 2 });
    expect(Object.keys(snap(rt.account).ad.receipts)).toEqual([secondAttemptId]);
  });

  it('cancelling during loading ignores a late completed callback and starts a fresh attempt later', async () => {
    const rt = makeRuntime();
    await seedReady(rt);
    expect(rt.ads.open('AD01', 'run-1').phase).toBe('confirm');
    const firstFlow = rt.ads.confirm();
    await waitFor(() => rt.adPort.pendingCount() === 1, 'ad pending');
    expect(rt.ads.getView()).toMatchObject({ phase: 'loading', attemptId: rt.adPort.calls[0].attemptId, canCancel: true });
    const firstAttemptId = rt.adPort.calls[0].attemptId;
    const cancelledView = rt.ads.cancel();
    expect(cancelledView).toMatchObject({ phase: 'idle', attemptId: null, reward: null, reason: 'cancelled', canCancel: false });
    const cancelled = await firstFlow;
    expect(cancelled).toMatchObject({ ok: false, phase: 'idle', attemptId: null, reward: null, reason: 'cancelled' });

    // The platform finishes late; neither the callback nor persistence may act on the cancelled attempt.
    expect(rt.adPort.resolvePending({ outcome: 'completed' })).toBe(true);
    await flush(4);
    expect(rt.ads.getView()).toMatchObject({ phase: 'idle', attemptId: null, reward: null, reason: 'cancelled' });
    expect(rt.port.commits).toHaveLength(1);
    expect(rt.adPort.calls).toHaveLength(1);
    expect(snap(rt.account)).toMatchObject({ gold: 40, revision: 1 });
    expect(snap(rt.account).ad.receipts).toEqual({});

    // The AD01 offer for the same run was never redeemed, so a fresh attempt can still grant it.
    expect(rt.ads.open('AD01', 'run-1').phase).toBe('confirm');
    const secondFlow = rt.ads.confirm();
    await waitFor(() => rt.adPort.pendingCount() === 1, 'second ad pending');
    expect(rt.adPort.calls).toHaveLength(2);
    const secondAttemptId = rt.adPort.calls[1].attemptId;
    expect(secondAttemptId).not.toBe(firstAttemptId);
    rt.adPort.resolvePending({ outcome: 'completed' });
    const second = await secondFlow;
    expect(second).toMatchObject({ ok: true, phase: 'success', attemptId: secondAttemptId, reward: { revive: true } });
    expect(rt.port.commits).toHaveLength(2);
    expect(Object.keys(snap(rt.account).ad.receipts)).toEqual([secondAttemptId]);
    expect(rt.ads.open('AD01', 'run-1')).toMatchObject({ phase: 'idle', reason: 'ad_already_redeemed' });
    // A different runId is a distinct AD01 offer.
    expect(rt.ads.open('AD01', 'run-2')).toMatchObject({ phase: 'confirm', eligible: true });
  });
});
