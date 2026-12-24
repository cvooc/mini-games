/** core-meta own tests: AD01–AD04 entitlement reducers, idempotency, run settlement, A01–A36 reward contract. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createEmptyAccountSnapshot, cloneAccountSnapshot, type AccountSnapshot } from '../../../cocos/time-survival/assets/scripts/core/account/types';
import { applyAccountCommands } from '../../../cocos/time-survival/assets/scripts/core/account/reducer';
import type { AccountCommand } from '../../../cocos/time-survival/assets/scripts/core/account/commands';
import {
  createMetaRuntime, type AdRedemptionRequest, type SettlementInput, type SettlementResult, type SettlementSuccess,
} from '../../../cocos/time-survival/assets/scripts/core/meta/index';

function raw(name: string): unknown { return JSON.parse(readFileSync(resolve(process.cwd(), 'config', name + '.json'), 'utf8')) as unknown; }
const runtime = createMetaRuntime({ upgrades: raw('upgrades'), achievements: raw('achievements'), progression: raw('progression'), heroes: raw('heroes') });
const D = '2026-12-23';
const policy = () => runtime.accountPolicy();
function base(gold = 0): AccountSnapshot { const s = createEmptyAccountSnapshot(); s.gold = gold; return s; }
function unwrap<T extends { ok: boolean }>(r: T): T & { ok: true } { if (!r.ok) throw new Error('expected ok: ' + JSON.stringify(r)); return r as T & { ok: true }; }
function request(attemptId: string, adKind: 'AD01' | 'AD02' | 'AD03' | 'AD04', targetId: string | null, localDate = D, at = 1000): AdRedemptionRequest { return { attemptId, adKind, targetId, localDate, at }; }
function redeem(s: AccountSnapshot, req: AdRedemptionRequest): AccountSnapshot {
  const plan = unwrap(runtime.planAdRedemptionFor(s, req));
  const applied = unwrap(applyAccountCommands(s, [plan.command], policy()));
  return applied.snapshot;
}
function settleOk(r: SettlementResult): SettlementSuccess { if (!r.ok) throw new Error(r.error + ': ' + r.message); return r; }

describe('AD01–AD04 pure entitlement reducers (config-driven)', () => {
  it('AD01 once per run, no wallet change, replay idempotent; another run eligible; no achievement written', () => {
    const s = base(77); s.totalGoldEarned = 123; const req = request('ad01-r1', 'AD01', 'run-1');
    const original = JSON.stringify(s);
    expect(runtime.adOffer(s, 'AD01', 'run-1', D)).toMatchObject({ eligible: true, reason: null });
    expect(runtime.adOffer(s, 'AD01', null, D).eligible).toBe(false);
    const cancelled = runtime.reduceAdAttemptResult(s, req, { attemptId: req.attemptId, outcome: 'cancelled' });
    expect(cancelled).toMatchObject({ ok: false, error: 'AD_NOT_COMPLETED' });
    expect(runtime.reduceAdAttemptResult(s, req, { attemptId: 'other', outcome: 'completed' })).toMatchObject({ ok: false, error: 'ATTEMPT_MISMATCH' });
    expect(runtime.reduceAdAttemptResult(s, req, { attemptId: req.attemptId, outcome: 'failed' })).toMatchObject({ ok: false, error: 'AD_NOT_COMPLETED' });
    expect(JSON.stringify(s)).toBe(original);
    const completed = unwrap(runtime.reduceAdAttemptResult(s, req, { attemptId: req.attemptId, outcome: 'completed' }));
    expect(completed.duplicate).toBe(false); expect(completed.command).toMatchObject({ type: 'REDEEM_AD_REWARD', adKind: 'AD01', targetId: 'run-1', attemptId: 'ad01-r1' });
    const after = unwrap(applyAccountCommands(s, [completed.command], policy())).snapshot;
    expect(after.gold).toBe(77); expect(after.totalGoldEarned).toBe(123); expect(after.achievements).toEqual({}); expect(after.ad.receipts['ad01-r1'].reward).toEqual({ revive: true });
    expect(runtime.adOffer(after, 'AD01', 'run-1', D)).toMatchObject({ eligible: false, reason: 'ad_already_redeemed' });
    expect(runtime.adOffer(after, 'AD01', 'run-2', D)).toMatchObject({ eligible: true, reason: null });
    expect(runtime.planAdRedemptionFor(after, request('ad01-r1b', 'AD01', 'run-1'))).toMatchObject({ ok: false, error: 'AD_ALREADY_REDEEMED' });
    const replay = unwrap(runtime.planAdRedemptionFor(after, req)); expect(replay.duplicate).toBe(true); expect(replay.priorReceipt?.reward).toEqual({ revive: true });
    const appliedTwice = unwrap(applyAccountCommands(after, [unwrap(runtime.planAdRedemptionFor(after, req)).command], policy())).snapshot;
    expect(appliedTwice).toEqual(after);
    const nextRun = redeem(after, request('ad01-r2', 'AD01', 'run-2'));
    expect(nextRun.ad.receipts['ad01-r2'].reward).toEqual({ revive: true }); expect(nextRun.achievements).toEqual({});
  });

  it('AD02 unlocks each allowed W03–W08 only, no passive/gold/achievement, and re-offer is rejected', () => {
    for (const weaponId of ['W03', 'W04', 'W05', 'W06', 'W07', 'W08']) {
      expect(runtime.isAdWeaponEligible(weaponId)).toBe(true);
      const s = base(55); s.totalGoldEarned = 321;
      expect(runtime.adOffer(s, 'AD02', weaponId, D)).toMatchObject({ eligible: true, reason: null });
      const after = redeem(s, request('ad02-' + weaponId, 'AD02', weaponId));
      expect(after.unlockedWeaponIds).toEqual([weaponId]); expect(after.ad.grants.weapons).toEqual([weaponId]);
      expect(after.unlockedPassiveIds).toEqual([]); expect(after.gold).toBe(55); expect(after.totalGoldEarned).toBe(321); expect(after.achievements).toEqual({});
      expect(after.ad.receipts['ad02-' + weaponId].reward).toEqual({ weaponId });
      expect(runtime.adOffer(after, 'AD02', weaponId, D)).toMatchObject({ eligible: false, reason: 'already_owned' });
      expect(runtime.planAdRedemptionFor(after, request('ad02-next', 'AD02', weaponId))).toMatchObject({ ok: false, error: 'ALREADY_OWNED' });
      const retry = unwrap(runtime.planAdRedemptionFor(after, request('ad02-' + weaponId, 'AD02', weaponId)));
      expect(retry.duplicate).toBe(true); expect(unwrap(applyAccountCommands(after, [retry.command], policy())).snapshot).toEqual(after);
    }
    for (const weaponId of ['W01', 'W02', 'W09', 'W10', 'W11', 'WE01']) {
      expect(runtime.isAdWeaponEligible(weaponId)).toBe(false);
      expect(runtime.adOffer(base(), 'AD02', weaponId, D).eligible).toBe(false);
      expect(runtime.planAdRedemptionFor(base(), request('bad-' + weaponId, 'AD02', weaponId))).toMatchObject({ ok: false, error: 'NOT_ELIGIBLE' });
    }
  });

  it('AD03 permanently owns each allowed C02–C06 only, is then qualified, no fee/achievement', () => {
    for (const heroId of ['C02', 'C03', 'C04', 'C05', 'C06']) {
      expect(runtime.isAdHeroEligible(heroId)).toBe(true);
      const s = base(9);
      expect(runtime.isHeroQualified(s, heroId)).toBe(false);
      expect(runtime.adOffer(s, 'AD03', heroId, D)).toMatchObject({ eligible: true, reason: null });
      const after = redeem(s, request('ad03-' + heroId, 'AD03', heroId));
      expect(after.ownedHeroIds).toEqual([heroId]); expect(after.ad.grants.heroes).toEqual([heroId]);
      expect(after.gold).toBe(9); expect(after.achievements).toEqual({});
      expect(runtime.isHeroQualified(after, heroId)).toBe(true);
      expect(runtime.adOffer(after, 'AD03', heroId, D)).toMatchObject({ eligible: false, reason: 'already_owned' });
      expect(runtime.planAdRedemptionFor(after, request('ad03-next', 'AD03', heroId))).toMatchObject({ ok: false, error: 'ALREADY_OWNED' });
      const replay = unwrap(runtime.planAdRedemptionFor(after, request('ad03-' + heroId, 'AD03', heroId)));
      expect(unwrap(applyAccountCommands(after, [replay.command], policy())).snapshot).toEqual(after);
    }
    for (const heroId of ['C01', 'C07', 'X']) {
      expect(runtime.isAdHeroEligible(heroId)).toBe(false);
      expect(runtime.adOffer(base(), 'AD03', heroId, D).eligible).toBe(false);
      expect(runtime.planAdRedemptionFor(base(), request('bad-' + heroId, 'AD03', heroId))).toMatchObject({ ok: false, error: 'NOT_ELIGIBLE' });
    }
  });

  it('AD04 exact 5 per local calendar day; sixth and cross-day; wallet only; cancel/fail do not count', () => {
    let s = base(0); s.totalGoldEarned = 11;
    for (let i = 1; i <= 5; i += 1) {
      const req = request('ad04-' + i, 'AD04', null, D, 1000 + i);
      expect(runtime.reduceAdAttemptResult(s, req, { attemptId: req.attemptId, outcome: 'cancelled' })).toMatchObject({ ok: false, error: 'AD_NOT_COMPLETED' });
      expect(s.gold).toBe((i - 1) * 100); expect(s.ad.dailySuccessCount).toBe(i - 1); expect(s.ad.receipts[req.attemptId]).toBeUndefined();
      expect(runtime.adOffer(s, 'AD04', null, D)).toMatchObject({ eligible: true, reason: null });
      s = redeem(s, req);
      expect(s.gold).toBe(i * 100); expect(s.ad.dailySuccessCount).toBe(i); expect(s.ad.dailyDate).toBe(D);
    }
    expect(s.totalGoldEarned).toBe(11); expect(s.achievements).toEqual({});
    expect(runtime.adOffer(s, 'AD04', null, D)).toMatchObject({ eligible: false, reason: 'ad_daily_limit' });
    expect(runtime.planAdRedemptionFor(s, request('ad04-6', 'AD04', null, D))).toMatchObject({ ok: false, error: 'DAILY_LIMIT_REACHED' });
    expect(s.ad.receipts['ad04-6']).toBeUndefined();
    const replay = unwrap(runtime.planAdRedemptionFor(s, request('ad04-1', 'AD04', null, D))); expect(replay.duplicate).toBe(true);
    expect(unwrap(applyAccountCommands(s, [replay.command], policy())).snapshot).toEqual(s);
    const nextDay = redeem(s, request('ad04-next', 'AD04', null, '2026-12-24', 2000));
    expect(nextDay.gold).toBe(600); expect(nextDay.totalGoldEarned).toBe(11); expect(nextDay.ad.dailyDate).toBe('2026-12-24'); expect(nextDay.ad.dailySuccessCount).toBe(1);
    expect(nextDay.ad.receipts['ad04-1'].localDate).toBe(D);
    expect(runtime.adOffer(nextDay, 'AD04', null, '2026-12-24')).toMatchObject({ eligible: true, reason: null });
    expect(() => runtime.adOffer(s, 'AD04', null, '2026-02-30')).toThrow(RangeError);
    expect(runtime.planAdRedemptionFor(s, request('bad-date', 'AD04', null, '2026-13-01'))).toMatchObject({ ok: false, error: 'INVALID_REQUEST' });
    expect(runtime.planAdRedemptionFor(s, request('bad-target', 'AD04', 'run-1', D))).toMatchObject({ ok: false, error: 'INVALID_ID' });
    expect(runtime.adOffer(base(), 'AD04', 'run-1', D).eligible).toBe(false);
    expect(runtime.planAdRedemption(null)).toMatchObject({ ok: false, error: 'INVALID_REQUEST' });
    expect(runtime.planAdRedemption(request('r', 'AD01', null))).toMatchObject({ ok: false, error: 'INVALID_ID' });
    expect(runtime.planAdRedemption(request('r', 'AD01', 'run-1', D, -1))).toMatchObject({ ok: false, error: 'INVALID_REQUEST' });
  });

  it('attempt-id idempotency wins over a changed kind/target; retry after unsaved plan is identical and not a duplicate receipt', () => {
    const s = base(0); const original = request('same-attempt', 'AD04', null, D);
    const firstPlan = unwrap(runtime.planAdRedemptionFor(s, original));
    const secondPlan = unwrap(runtime.planAdRedemptionFor(s, original));
    expect(secondPlan.duplicate).toBe(false); expect(secondPlan.command).toEqual(firstPlan.command);
    const after = unwrap(applyAccountCommands(s, [firstPlan.command], policy())).snapshot;
    expect(after.gold).toBe(100); expect(after.gold).toBe(100);
    const changedKind = unwrap(runtime.planAdRedemptionFor(after, request('same-attempt', 'AD02', 'W03')));
    expect(changedKind.duplicate).toBe(true);
    const replayed = unwrap(applyAccountCommands(after, [changedKind.command], policy())).snapshot;
    expect(replayed).toEqual(after); expect(replayed.unlockedWeaponIds).toEqual([]); expect(replayed.gold).toBe(100);
    const raced = base(0); const p1 = unwrap(runtime.planAdRedemptionFor(raced, request('race-a', 'AD02', 'W03')));
    const p2 = unwrap(runtime.planAdRedemptionFor(raced, request('race-b', 'AD02', 'W03')));
    const once = unwrap(applyAccountCommands(raced, [p1.command], policy())).snapshot;
    const loser = applyAccountCommands(once, [p2.command], policy()); expect(loser).toMatchObject({ ok: false, code: 'already_owned' }); expect(loser.snapshot).toBe(once);
  });
});

describe('settlement rewards, duplicate resultId and atomic account application', () => {
  it('S01 clear: mines gold once, emits ordered unlock commands, applies exact title/idempotent result and runtime inputs stay pure', () => {
    const tracker = runtime.createRunTracker({ runId: 'run-s01', stageId: 'S01', heroId: 'C01' });
    const input: SettlementInput = { resultId: 'run-s01', outcome: 'clear', stageId: 'S01', heroId: 'C01', earnedGold: 3000, unlockedAt: 123456, runState: tracker.state(), account: base(), hp: 100, maxHp: 100 };
    const before = JSON.stringify(input);
    const result = settleOk(runtime.settleRun(input));
    expect(JSON.stringify(input)).toBe(before);
    expect(result.duplicate).toBe(false); expect(result.creditedGold).toBe(3000);
    expect(result.newlyUnlockedIds).toEqual(['A01', 'A11', 'A20', 'A33']);
    expect(result.newUnlocks.map(n => n.achievementId)).toEqual(['A01', 'A11', 'A20', 'A33']);
    expect(result.newUnlocks.map(n => n.category)).toEqual(['unlock', 'title', 'title', 'title']);
    expect(result.newUnlocks.every(n => n.rewards.titleIds?.length === 1 && n.rewards.titleIds[0] === n.achievementId)).toBe(true);
    expect(result.commands.map(c => c.type)).toEqual(['SETTLE_RUN', 'UNLOCK_ACHIEVEMENTS']);
    expect(result.commands[0]).toMatchObject({ type: 'SETTLE_RUN', resultId: 'run-s01', outcome: 'clear', stageId: 'S01', heroId: 'C01', gold: 3000 });
    const unlock = result.commands[1]; expect(unlock.type).toBe('UNLOCK_ACHIEVEMENTS'); if (unlock.type !== 'UNLOCK_ACHIEVEMENTS') throw new Error('type');
    expect(unlock.unlocks.map(u => u.achievementId)).toEqual(['A01', 'A11', 'A20', 'A33']); expect(unlock.unlocks.every(u => u.unlockedAt === 123456)).toBe(true);
    const applied = unwrap(applyAccountCommands(input.account, result.commands, policy())).snapshot;
    expect(applied.gold).toBe(3000); expect(applied.totalGoldEarned).toBe(3000); expect(applied.clears).toBe(1);
    expect(Object.keys(applied.achievements)).toEqual(['A01', 'A11', 'A20', 'A33']); expect(applied.unlockedTitleIds).toEqual(['A01', 'A11', 'A20', 'A33']);
    expect(applied.settlements['run-s01']).toEqual({ outcome: 'clear', stageId: 'S01', heroId: 'C01', gold: 3000 });
    const replay = settleOk(runtime.settleRun({ ...input, account: applied, outcome: 'failed', stageId: 'S02', heroId: 'C02', earnedGold: 999 }));
    expect(replay).toMatchObject({ duplicate: true, outcome: 'clear', stageId: 'S01', heroId: 'C01', earnedGold: 3000, creditedGold: 0, newlyUnlockedIds: [], newUnlocks: [], commands: [] });
    expect(unwrap(applyAccountCommands(applied, replay.commands, policy())).snapshot).toEqual(applied);
  });

  it('failed run credits earned gold but no clear condition; the 200th kill unlocks A27, included in newUnlocks and not re-awarded', () => {
    const s = base(); const tracker = runtime.createRunTracker({ runId: 'run-fail', stageId: 'S01', heroId: 'C01' });
    let earlier: ReturnType<typeof tracker.apply> | null = null;
    for (let i = 1; i <= 200; i += 1) {
      earlier = tracker.apply({ kind: 'enemy_killed', enemyId: 'E01' }, { account: s, unlockedAt: 500 });
      if (i < 200) expect(earlier.newlyUnlockedIds).not.toContain('A27');
      else expect(earlier.newlyUnlockedIds).toEqual(['A27']);
    }
    if (earlier === null) throw new Error('missing tracker result');
    expect(earlier.newlyUnlockedIds).toEqual(['A27']); expect(earlier.unlocks.map(u => u.achievementId)).toEqual(['A27']);
    const withEarlier = unwrap(applyAccountCommands(s, [{ type: 'UNLOCK_ACHIEVEMENTS', resultId: 'run-fail', unlocks: earlier.unlocks }], policy())).snapshot;
    expect(withEarlier.achievements.A27.unlockedAt).toBe(500);
    const trackerState = tracker.state(); const beforeState = JSON.stringify(trackerState);
    const result = settleOk(tracker.settle({ resultId: 'run-fail', outcome: 'failed', earnedGold: 50, unlockedAt: 900, account: withEarlier, alreadyUnlockedThisRunIds: ['A27'] }));
    expect(JSON.stringify(tracker.state())).toBe(beforeState);
    expect(result.creditedGold).toBe(50); expect(result.newlyUnlockedIds).toEqual([]); expect(result.newUnlocks.map(n => n.achievementId)).toEqual(['A27']);
    expect(result.commands.map(c => c.type)).toEqual(['SETTLE_RUN']);
    const after = unwrap(applyAccountCommands(withEarlier, result.commands, policy())).snapshot;
    expect(after.gold).toBe(50); expect(after.totalGoldEarned).toBe(50); expect(after.clears).toBe(0); expect(after.achievements.A27.unlockedAt).toBe(500);
    expect(after.settlements['run-fail']).toEqual({ outcome: 'failed', stageId: 'S01', heroId: 'C01', gold: 50 });
    expect(settleOk(tracker.settle({ resultId: 'run-fail', outcome: 'failed', earnedGold: 50, unlockedAt: 900, account: after })).duplicate).toBe(true);
  });

  it('goldAlreadyCredited suppresses duplicate credit and lifetime gold; A13 exact 10% boundary applies; chest blocks A20', () => {
    const s = base(); const tracker = runtime.createRunTracker({ runId: 'run-credited', stageId: 'S01', heroId: 'C01' });
    tracker.apply({ kind: 'chest_opened', chestId: 'CHEST01' }, { account: s, unlockedAt: 1 });
    const credited = settleOk(tracker.settle({ outcome: 'clear', earnedGold: 3000, unlockedAt: 7, account: s, hp: 10, maxHp: 100, goldAlreadyCredited: true }));
    expect(credited.creditedGold).toBe(0); expect(credited.commands[0]).toMatchObject({ type: 'SETTLE_RUN', gold: 0 });
    expect(credited.newlyUnlockedIds).toEqual(['A01', 'A11', 'A13']);
    expect(credited.newlyUnlockedIds.indexOf('A20')).toBe(-1); expect(credited.newlyUnlockedIds.indexOf('A33')).toBe(-1);
    const applied = unwrap(applyAccountCommands(s, credited.commands, policy())).snapshot;
    expect(applied.gold).toBe(0); expect(applied.totalGoldEarned).toBe(0); expect(applied.settlements['run-credited'].gold).toBe(0);
    const above = base(); const trackerAbove = runtime.createRunTracker({ runId: 'above', stageId: 'S01', heroId: 'C01' });
    const rAbove = settleOk(trackerAbove.settle({ outcome: 'clear', earnedGold: 0, unlockedAt: 8, account: above, hp: 10.01, maxHp: 100 }));
    expect(rAbove.newlyUnlockedIds.indexOf('A13')).toBe(-1); expect(rAbove.newlyUnlockedIds).toContain('A20');
    const missingHp = settleOk(trackerAbove.settle({ resultId: 'no-hp', outcome: 'clear', earnedGold: 0, unlockedAt: 8, account: above }));
    expect(missingHp.newlyUnlockedIds.indexOf('A13')).toBe(-1); expect(missingHp.newlyUnlockedIds).toContain('A11');
  });

  it('rejects malformed/mismatched settlements without mutation; a clear run cannot later settle failed', () => {
    const s = base(3); const tracker = runtime.createRunTracker({ runId: 'run-bad', stageId: 'S02', heroId: 'C02' });
    const good = tracker.settle({ outcome: 'clear', earnedGold: 10, unlockedAt: 2, account: s });
    expect(good.ok).toBe(true);
    const rawState = tracker.state();
    const invalid: unknown[] = [
      null,
      { resultId: 'x', outcome: 'clear', stageId: 'S01', heroId: 'C02', earnedGold: 0, unlockedAt: 1, runState: rawState, account: s },
      { resultId: 'x', outcome: 'clear', stageId: 'S02', heroId: 'C02', earnedGold: -1, unlockedAt: 1, runState: rawState, account: s },
      { resultId: 'x', outcome: 'clear', stageId: 'S02', heroId: 'C02', earnedGold: 1.5, unlockedAt: 1, runState: rawState, account: s },
      { resultId: 'x', outcome: 'clear', stageId: 'S02', heroId: 'C02', earnedGold: 0, unlockedAt: Number.NaN, runState: rawState, account: s },
      { resultId: 'x', outcome: 'clear', stageId: 'S02', heroId: 'C02', earnedGold: 0, unlockedAt: 1, runState: rawState, account: s, hp: -1 },
      { resultId: 'x', outcome: 'clear', stageId: 'S02', heroId: 'C02', earnedGold: 0, unlockedAt: 1, runState: rawState, account: s, maxHp: 0 },
      { resultId: 'x', outcome: 'clear', stageId: 'S02', heroId: 'C02', earnedGold: 0, unlockedAt: 1, runState: rawState, account: s, goldAlreadyCredited: 'yes' },
    ];
    for (const bad of invalid) expect(runtime.settleRun(bad as SettlementInput)).toMatchObject({ ok: false, error: 'INVALID_REQUEST' });
    const clearedState = Object.assign({}, rawState, { cleared: true });
    expect(runtime.settleRun({ resultId: 'x', outcome: 'failed', stageId: 'S02', heroId: 'C02', earnedGold: 0, unlockedAt: 1, runState: clearedState, account: s })).toMatchObject({ ok: false, error: 'INVALID_REQUEST' });
    expect(JSON.stringify(s)).toBe(JSON.stringify(base(3)));
    const failed = tracker.settle({ resultId: 'run-bad-2', outcome: 'failed', earnedGold: 10, unlockedAt: 2, account: s });
    expect(failed.ok).toBe(true); if (!failed.ok) throw new Error(failed.message);
    expect(failed.outcome).toBe('failed'); expect(failed.commands.map(c => c.type)).toEqual(['SETTLE_RUN']);
    const failedAccount = unwrap(applyAccountCommands(s, failed.commands, policy())).snapshot;
    expect(failedAccount.gold).toBe(13); expect(failedAccount.totalGoldEarned).toBe(10); expect(failedAccount.clears).toBe(0);
  });

  it('replaying a persisted settlement record uses stored facts and credits nothing', () => {
    const s = base(5); s.settlements['already'] = { outcome: 'abandoned', stageId: 'S03', heroId: 'C06', gold: 42 };
    const result = settleOk(runtime.settleRun({ resultId: 'already', outcome: 'clear', stageId: 'S01', heroId: 'C01', earnedGold: 500, unlockedAt: 1, runState: runtime.createRunTracker({ runId: 'already', stageId: 'S01', heroId: 'C01' }).state(), account: s }));
    expect(result).toMatchObject({ duplicate: true, outcome: 'abandoned', stageId: 'S03', heroId: 'C06', earnedGold: 42, creditedGold: 0 });
    expect(result.commands).toEqual([]); expect(result.newUnlocks).toEqual([]);
  });
});

describe('A01–A36 runtime config and reward cross-check', () => {
  it('all 36 IDs exist with title, only A36 appearance, only A09/A24 resource bonus, zero hidden numeric gold/attributes, only A30 hidden and five categories', () => {
    const defs = runtime.achievements.achievements;
    expect(defs.map(a => a.id)).toEqual(Array.from({ length: 36 }, (_, i) => 'A' + String(i + 1).padStart(2, '0')));
    expect(new Set(defs.map(a => a.categoryId)).size).toBe(5);
    for (const def of defs) {
      expect(def.reward.title).toBe(true); expect(def.reward.numericGold).toBe(0); expect(def.reward.numericAttributes).toEqual({});
      expect(def.reward.appearance).toEqual(def.id === 'A36' ? ['COS01'] : []);
      const bonus = def.reward.resourceCapsBonus;
      const expectedBonus = def.id === 'A09' || def.id === 'A24' ? { RES_REROLL: 1, RES_SKIP: 1, RES_BANISH: 1 } : { RES_REROLL: 0, RES_SKIP: 0, RES_BANISH: 0 };
      expect(bonus).toEqual(expectedBonus);
      expect(def.hiddenBeforeUnlock).toBe(def.id === 'A30');
    }
  });
  it('runtime event wrapper stamps unlocks and public views hide locked A30; visible next goals never expose hidden goal', () => {
    const s = base(); const tracker = runtime.createRunTracker({ runId: 'run-event', stageId: 'S03', heroId: 'C01' });
    const ev = tracker.apply({ kind: 'hidden_object_touched', stageId: 'S03', objectId: 'MO04' }, { account: s, unlockedAt: 77 });
    expect(ev.newlyUnlockedIds).toEqual(['A30']); expect(ev.unlocks).toHaveLength(1);
    expect(ev.unlocks[0]).toMatchObject({ achievementId: 'A30', unlockedAt: 77, rewards: { titleIds: ['A30'] } });
    const hiddenViews = runtime.getPublicAchievements(s); expect(hiddenViews).toHaveLength(36);
    expect(hiddenViews.filter(v => v.hidden).map(v => v.id)).toEqual(['A30']);
    expect(hiddenViews.find(v => v.id === 'A30')).not.toHaveProperty('conditionText');
    expect(runtime.getVisibleNextGoals(s).map(a => a.id)).not.toContain('A30');
    const unlocked = base(); unlocked.achievements.A30 = { unlockedAt: 77 };
    expect(runtime.getVisibleNextGoals(unlocked).map(a => a.id)).not.toContain('A30');
    expect(runtime.getPublicAchievements(unlocked).find(v => v.id === 'A30')).toMatchObject({ hidden: false, unlocked: true, nameKey: 'achievement.A30.name' });
  });
});
