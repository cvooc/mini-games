import { describe, it, expect } from 'vitest';
import {
  FixedOffsetCalendar, HostLocalCalendar, ManualClock, MockAuthPort, createMockPlatformRuntime, readLocalDateContext,
} from '../../../cocos/time-survival/assets/scripts/platform/index';
import { waitFor } from './test-support';

describe('createMockPlatformRuntime integration', () => {
  it('runs onboarding -> saved profile -> auto-play AD04 -> restart reload with deterministic clock/id mocks', async () => {
    const rt = createMockPlatformRuntime(); // in-memory storage, ManualClock(1700000000000), UTC calendar, auto-play MockAdPort
    expect(rt.adPort.autoPlay).toBe(true);
    expect(rt.clock.now()).toBe(1700000000000);
    expect(rt.calendar.dateKey(rt.clock.now())).toBe('2023-11-14');
    const loaded = await rt.account.load();
    expect(loaded.status).toBe('missing');
    expect(rt.account.getPhase()).toBe('onboarding');
    const first = rt.account.submit([{ type: 'ADD_EARNED_GOLD', amount: 50 }], { mutationId: 'first' });
    expect(first.ok).toBe(true);
    await waitFor(() => rt.account.getSaveStatus().phase === 'clean' && rt.account.getSaveStatus().lastSavedRevision === 1, 'onboarding saved');
    expect(rt.account.getPhase()).toBe('ready');
    const beforeAd = rt.account.getSnapshot();
    expect(beforeAd).toMatchObject({ gold: 50, totalGoldEarned: 50, revision: 1 });

    expect(rt.ads.open('AD04', null)).toMatchObject({ phase: 'confirm', eligible: true });
    const ad = await rt.ads.confirm();
    expect(ad).toMatchObject({ ok: true, phase: 'success', attemptId: 'ad-1', reward: { gold: 100 } });
    expect(rt.adPort.calls).toHaveLength(1);
    expect(rt.adPort.calls[0]).toMatchObject({ attemptId: 'ad-1', adKind: 'AD04', targetId: null });
    // The ad request snapshot is the pre-reward persisted state, never mutated by later commits.
    expect(rt.adPort.calls[0].snapshot).toMatchObject({ gold: 50, revision: 1 });
    expect(beforeAd).toMatchObject({ gold: 50, revision: 1 });
    const afterAd = rt.account.getSnapshot();
    expect(afterAd).toMatchObject({ gold: 150, totalGoldEarned: 50, revision: 2 });
    expect(afterAd?.ad.dailyDate).toBe('2023-11-14');
    expect(afterAd?.ad.dailySuccessCount).toBe(1);
    expect(Object.keys(afterAd?.ad.receipts ?? {})).toEqual(['ad-1']);

    // "Restart": new services over the same storage, reusing the id port so mock attempt ids stay distinct.
    const restarted = createMockPlatformRuntime({ storage: rt.storage, id: rt.id });
    expect((await restarted.account.load()).status).toBe('loaded');
    expect(restarted.account.getPhase()).toBe('ready');
    expect(restarted.account.getSnapshot()).toMatchObject({ gold: 150, revision: 2, totalGoldEarned: 50 });
    expect(restarted.account.getSnapshot()?.ad).toMatchObject({ dailyDate: '2023-11-14', dailySuccessCount: 1 });
    restarted.ads.open('AD04', null);
    const second = await restarted.ads.confirm();
    expect(second).toMatchObject({ ok: true, phase: 'success', attemptId: 'ad-2', reward: { gold: 100 } });
    expect(restarted.account.getSnapshot()).toMatchObject({ gold: 250, revision: 3, totalGoldEarned: 50 });
    expect(restarted.account.getSnapshot()?.ad.dailySuccessCount).toBe(2);

    // Advance the mock clock across local midnight: a new day resets the AD04 counter.
    restarted.clock.advance(24 * 60 * 60 * 1000);
    restarted.ads.open('AD04', null);
    const third = await restarted.ads.confirm();
    expect(third).toMatchObject({ ok: true, phase: 'success', attemptId: 'ad-3', reward: { gold: 100 } });
    expect(restarted.account.getSnapshot()?.ad).toMatchObject({ dailyDate: '2023-11-15', dailySuccessCount: 1 });
    expect(restarted.account.getSnapshot()).toMatchObject({ gold: 350, revision: 4 });
  });

  it('wires an injected partial hook-only policy and scripted auto-play mock outcomes without touching real SDKs', async () => {
    const rt = createMockPlatformRuntime({
      policy: { isAdWeaponEligible: (id) => id === 'fixture-weapon' },
    });
    await rt.account.load();
    expect(rt.account.submit([{ type: 'ADD_EARNED_GOLD', amount: 10 }], { mutationId: 'seed' }).ok).toBe(true);
    await waitFor(() => rt.account.getSaveStatus().phase === 'clean', 'seed stored');
    rt.adPort.enqueue('failed');
    rt.ads.open('AD02', 'fixture-weapon');
    const failed = await rt.ads.confirm();
    expect(failed).toMatchObject({ ok: false, phase: 'ad-failed', attemptId: 'ad-1', reason: 'failed', reward: null });
    expect(rt.account.getSnapshot()?.unlockedWeaponIds).not.toContain('fixture-weapon');
    expect(rt.account.getSnapshot()?.revision).toBe(1);
    const retried = await rt.ads.retryAd();
    expect(retried).toMatchObject({ ok: true, phase: 'success', attemptId: 'ad-2', reward: { weaponId: 'fixture-weapon' } });
    expect(rt.ads.getView()).toMatchObject({ phase: 'success', attemptId: 'ad-2', reward: { weaponId: 'fixture-weapon' } });
    expect(rt.account.getSnapshot()?.unlockedWeaponIds).toContain('fixture-weapon');
    expect(rt.account.getSnapshot()?.revision).toBe(2);
    expect(rt.account.getSnapshot()?.ad.receipts['ad-1']).toBeUndefined();
    expect(Object.keys(rt.account.getSnapshot()?.ad.receipts ?? {})).toEqual(['ad-2']);
    expect(rt.adPort.calls.map((call) => call.attemptId)).toEqual(['ad-1', 'ad-2']);
  });
});

describe('clock, local date/week and mock auth ports', () => {
  it('derives deterministic local dates and Monday-based weeks from injected clock/calendar', () => {
    const clock = new ManualClock(Date.UTC(2026, 11, 27, 20, 0, 0)); // Sunday 20:00 UTC
    clock.advance(60_000);
    expect(clock.now()).toBe(Date.UTC(2026, 11, 27, 20, 1, 0));
    expect(() => clock.set(Number.NaN)).toThrow(RangeError);
    expect(() => clock.advance(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    const utc = new FixedOffsetCalendar(0);
    expect(utc.dateKey(clock.now())).toBe('2026-12-27');
    expect(utc.weekKey(clock.now())).toBe('2026-12-21'); // Monday of that week
    const plusEight = new FixedOffsetCalendar(480);
    expect(plusEight.dateKey(clock.now())).toBe('2026-12-28'); // already Monday locally
    expect(plusEight.weekKey(clock.now())).toBe('2026-12-28');
    const minusFive = new FixedOffsetCalendar(-300);
    expect(minusFive.dateKey(clock.now())).toBe('2026-12-27');
    expect(minusFive.weekKey(clock.now())).toBe('2026-12-21');
    expect(readLocalDateContext(clock, plusEight)).toEqual({ now: clock.now(), localDate: '2026-12-28', weekKey: '2026-12-28' });
    const host = new HostLocalCalendar();
    expect(host.dateKey(clock.now())).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(host.weekKey(clock.now())).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('provides an explicit mock-only AuthPort that names no real provider and handles cancel/unavailable/sign-out', async () => {
    const auth = new MockAuthPort();
    expect(auth.currentProfile()).toBeNull();
    auth.queueCancelled();
    expect(await auth.signIn()).toEqual({ status: 'cancelled' });
    expect(auth.currentProfile()).toBeNull();
    auth.queueUnavailable('offline');
    expect(await auth.signIn()).toEqual({ status: 'unavailable', message: 'offline' });
    auth.queueAuthorized({ displayName: 'Local Tester', avatarUrl: null });
    expect(await auth.signIn()).toEqual({ status: 'authorized', profile: { displayName: 'Local Tester', avatarUrl: null } });
    expect(auth.currentProfile()).toEqual({ displayName: 'Local Tester', avatarUrl: null });
    await auth.signOut();
    expect(auth.currentProfile()).toBeNull();
    expect(auth.signInCalls).toBe(3);
    expect(auth.signOutCalls).toBe(1);
  });
});
