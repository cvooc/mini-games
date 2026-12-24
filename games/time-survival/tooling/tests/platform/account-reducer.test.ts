import { describe, it, expect } from 'vitest';
import {
  applyAccountCommands, applyCommitToSnapshot, checkAdEligibility, createAccountPolicy, createInitialSnapshot,
  normalizeAccountSnapshot, ACCOUNT_SCHEMA_VERSION, MUTATION_LEDGER_LIMIT, DEFAULT_ACCOUNT_POLICY,
} from '../../../cocos/time-survival/assets/scripts/core/account/index';
import type { AccountCommand, AccountPolicyInput, AccountSnapshot, AdKind } from '../../../cocos/time-survival/assets/scripts/core/account/index';

function snapWithGold(gold: number, defaults = {}): AccountSnapshot {
  const result = applyAccountCommands(createInitialSnapshot(defaults), [{ type: 'ADD_EARNED_GOLD', amount: gold }]);
  if (!result.ok) throw new Error(result.code + ': ' + result.message);
  return result.snapshot;
}
function applyOk(snapshot: AccountSnapshot, commands: AccountCommand[], policy?: AccountPolicyInput): AccountSnapshot {
  const result = applyAccountCommands(snapshot, commands, policy);
  if (!result.ok) throw new Error(result.code + ' @' + result.index + ': ' + result.message);
  return result.snapshot;
}
function redeem(attemptId: string, adKind: AdKind, targetId: string | null, localDate = '2026-12-23', at = 1000): AccountCommand {
  return { type: 'REDEEM_AD_REWARD', attemptId, adKind, targetId, localDate, at };
}
const ad02Policy: AccountPolicyInput = { isAdWeaponEligible: (id) => id === 'W03' || id === 'W05' };
const ad03Policy: AccountPolicyInput = {
  isAdHeroEligible: (id) => id === 'C02' || id === 'C03',
  isHeroQualified: (_s, id) => id === 'C03',
};

describe('account pure reducer: atomic commands', () => {
  it('creates empty/default snapshots from injected starter config (deduped)', () => {
    const initial = createInitialSnapshot({ starterHeroIds: ['C01', 'C01'], starterWeaponIds: ['W01'], starterStageIds: ['S01'] });
    expect(initial.schemaVersion).toBe(ACCOUNT_SCHEMA_VERSION);
    expect(initial.revision).toBe(0);
    expect(initial.gold).toBe(0);
    expect(initial.ownedHeroIds).toEqual(['C01']);
    expect(initial.unlockedWeaponIds).toEqual(['W01']);
    expect(initial.unlockedStageIds).toEqual(['S01']);
    expect(initial.unlockedPassiveIds).toEqual([]);
    expect(initial.equippedTitleId).toBeNull();
    expect(initial.ad).toEqual({ dailyDate: null, dailySuccessCount: 0, grants: { weapons: [], heroes: [] }, receipts: {} });
    expect(initial.login).toEqual({ state: 'local', displayName: null, avatarUrl: null });
  });

  it('an invalid command anywhere rejects the whole batch and leaves the input untouched', () => {
    const before = snapWithGold(50);
    const copy = JSON.parse(JSON.stringify(before));
    const result = applyAccountCommands(before, [
      { type: 'PURCHASE_UPGRADE', upgradeId: 'U01', level: 1, cost: 30 },
      { type: 'HIRE_HERO', heroId: 'C02', cost: 100 },
    ], { isHeroQualified: () => true });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('insufficient_gold');
    expect(result.index).toBe(1);
    expect(result.snapshot).toBe(before);
    expect(before).toEqual(copy);
    expect(before.gold).toBe(50);
    expect(before.upgrades).toEqual({});
    expect(before.ownedHeroIds).toEqual([]);
  });

  it('works on deep-frozen snapshots (never mutates input)', () => {
    const frozen = snapWithGold(100);
    const deepFreeze = (v: unknown): void => {
      if (v !== null && typeof v === 'object') { Object.freeze(v); for (const key of Object.keys(v as Record<string, unknown>)) deepFreeze((v as Record<string, unknown>)[key]); }
    };
    deepFreeze(frozen);
    const out = applyOk(frozen, [{ type: 'SET_SETTING', key: 'music', value: false }, { type: 'RECORD_SEEN', kind: 'enemies', ids: ['EL01', 'EL01'] }]);
    expect(out.settings.music).toBe(false);
    expect(out.seen.enemies).toEqual(['EL01']);
    expect(frozen.settings).toEqual({});
  });
});

describe('account pure reducer: rewards, titles, achievements, settings', () => {
  it('GRANT_REWARDS applies a bundle once per grantId', () => {
    const base = createInitialSnapshot();
    const grant: AccountCommand = { type: 'GRANT_REWARDS', grantId: 'grant-01', rewards: { weaponIds: ['W03', 'W04', 'W03'], passiveIds: ['P01'], stageIds: ['S02'], titleIds: ['A01'], cosmeticIds: ['A02'] } };
    const first = applyAccountCommands(base, [grant]);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.snapshot.unlockedWeaponIds).toEqual(['W03', 'W04']);
    expect(first.outcomes[0]).toMatchObject({ type: 'rewards_granted', grantId: 'grant-01', alreadyGranted: false });
    const again = applyAccountCommands(first.snapshot, [grant]);
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect(again.outcomes[0]).toMatchObject({ type: 'rewards_granted', grantId: 'grant-01', alreadyGranted: true, unlocked: [] });
    expect(again.snapshot.unlockedWeaponIds).toEqual(['W03', 'W04']);
    expect(again.snapshot.rewardGrants).toEqual(['grant-01']);
  });

  it('UNLOCK_ACHIEVEMENTS unlocks once, applies rewards, and merges result metadata', () => {
    const r = applyAccountCommands(createInitialSnapshot(), [{
      type: 'UNLOCK_ACHIEVEMENTS', resultId: 'run-1',
      unlocks: [
        { achievementId: 'A01', unlockedAt: 500, rewards: { weaponIds: ['W03'], titleIds: ['A01'] } },
        { achievementId: 'A02', unlockedAt: 600, rewards: { cosmeticIds: ['A02'] } },
      ],
    }]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Object.keys(r.snapshot.achievements).sort()).toEqual(['A01', 'A02']);
    expect(r.snapshot.achievements.A01.unlockedAt).toBe(500);
    expect(r.snapshot.unlockedWeaponIds).toEqual(['W03']);
    expect(r.snapshot.unlockedTitleIds).toEqual(['A01']);
    expect(r.snapshot.unlockedCosmeticIds).toEqual(['A02']);
    const replays = applyOk(r.snapshot, [{ type: 'UNLOCK_ACHIEVEMENTS', unlocks: [{ achievementId: 'A01', unlockedAt: 999, rewards: { weaponIds: ['W99'] } }] }]);
    expect(replays.achievements.A01.unlockedAt).toBe(500);
    expect(replays.unlockedWeaponIds).toEqual(['W03']);
  });

  it('equip title only accepts unlocked titles or null', () => {
    const base = applyOk(createInitialSnapshot({ starterTitleIds: ['A01'] }), [{ type: 'EQUIP_TITLE', titleId: 'A01' }]);
    expect(base.equippedTitleId).toBe('A01');
    const clean = applyOk(base, [{ type: 'EQUIP_TITLE', titleId: null }]);
    expect(clean.equippedTitleId).toBeNull();
    const bad = applyAccountCommands(base, [{ type: 'EQUIP_TITLE', titleId: 'A99' }]);
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    expect(bad.code).toBe('title_not_unlocked');
  });

  it('records seen/tutorial/settings/notices/login and validates kinds', () => {
    const base = createInitialSnapshot();
    const r = applyAccountCommands(base, [
      { type: 'RECORD_SEEN', kind: 'weapons', ids: ['W01', 'W01', 'W02'] },
      { type: 'RECORD_SEEN', kind: 'mapObjects', ids: ['M01'] },
      { type: 'RECORD_TUTORIAL_SEEN', ids: ['T1', 'T1'] },
      { type: 'SET_SETTING', key: 'haptics', value: true },
      { type: 'SET_SETTING', key: 'volume', value: 0.5 },
      { type: 'QUEUE_UNLOCK_NOTICES', notices: [{ noticeId: 'N1', kind: 'weapon', refId: 'W03' }, { noticeId: 'N1', kind: 'weapon', refId: 'W03' }, { noticeId: 'N2', kind: 'hero', refId: 'C02' }] },
      { type: 'SET_LOGIN_PROFILE', state: 'authorized', displayName: 'Pilot', avatarUrl: 'local://avatar' },
    ]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.snapshot.seen.weapons).toEqual(['W01', 'W02']);
    expect(r.snapshot.seen.mapObjects).toEqual(['M01']);
    expect(r.snapshot.tutorialSeenIds).toEqual(['T1']);
    expect(r.snapshot.settings).toEqual({ haptics: true, volume: 0.5 });
    expect(r.snapshot.unlockNotices).toEqual([
      { noticeId: 'N1', kind: 'weapon', refId: 'W03', acknowledged: false },
      { noticeId: 'N2', kind: 'hero', refId: 'C02', acknowledged: false },
    ]);
    expect(r.snapshot.login).toEqual({ state: 'authorized', displayName: 'Pilot', avatarUrl: 'local://avatar' });
    const second = applyAccountCommands(r.snapshot, [
      { type: 'SET_SETTING', key: 'haptics', value: null },
      { type: 'ACK_UNLOCK_NOTICES', noticeIds: ['N1', 'missing'] },
      { type: 'SET_LOGIN_PROFILE', state: 'local', displayName: 'ShouldDrop' },
    ]);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.snapshot.settings).toEqual({ volume: 0.5 });
    expect(second.snapshot.unlockNotices[0].acknowledged).toBe(true);
    expect(second.snapshot.unlockNotices[1].acknowledged).toBe(false);
    expect(second.snapshot.login).toEqual({ state: 'local', displayName: null, avatarUrl: null });
    const bad = applyAccountCommands(base, [{ type: 'RECORD_SEEN', kind: 'nope' as never, ids: ['X'] }]);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.code).toBe('unknown_seen_kind');
  });
});

describe('account pure reducer: hiring and upgrades', () => {
  it('hires only qualified heroes with enough gold, exactly once', () => {
    const base = snapWithGold(500);
    const policy: AccountPolicyInput = { isHeroQualified: (_s, heroId) => heroId === 'C02' };
    const unqualified = applyAccountCommands(base, [{ type: 'HIRE_HERO', heroId: 'C04', cost: 50 }], policy);
    expect(unqualified.ok).toBe(false);
    if (!unqualified.ok) { expect(unqualified.code).toBe('not_qualified'); expect(unqualified.index).toBe(0); }
    const tooCostly = applyAccountCommands(base, [{ type: 'HIRE_HERO', heroId: 'C02', cost: 600 }], policy);
    expect(tooCostly.ok).toBe(false);
    if (!tooCostly.ok) expect(tooCostly.code).toBe('insufficient_gold');
    const hired = applyAccountCommands(base, [{ type: 'HIRE_HERO', heroId: 'C02', cost: 200 }], policy);
    expect(hired.ok).toBe(true);
    if (!hired.ok) return;
    expect(hired.snapshot.gold).toBe(300);
    expect(hired.snapshot.ownedHeroIds).toEqual(['C02']);
    const duplicate = applyAccountCommands(hired.snapshot, [{ type: 'HIRE_HERO', heroId: 'C02', cost: 1 }], policy);
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) expect(duplicate.code).toBe('already_owned');
    // Without the optional hook, only ownership + gold are enforced.
    const noHook = applyAccountCommands(base, [{ type: 'HIRE_HERO', heroId: 'C05', cost: 100 }]);
    expect(noHook.ok).toBe(true);
  });

  it('purchases sequential upgrade levels, tracks tiers, and refunds exactly paid gold', () => {
    const policy: AccountPolicyInput = {
      hasUpgradeTiers: (id) => id === 'U12',
      maxUpgradeLevel: (id) => (id === 'U12' ? 2 : 1),
    };
    let s = snapWithGold(1000);
    const jump = applyAccountCommands(s, [{ type: 'PURCHASE_UPGRADE', upgradeId: 'U12', level: 2, cost: 10 }], policy);
    expect(jump.ok).toBe(false);
    if (!jump.ok) expect(jump.code).toBe('invalid_level');
    s = applyOk(s, [{ type: 'PURCHASE_UPGRADE', upgradeId: 'U12', level: 1, cost: 100 }], policy);
    expect(s.gold).toBe(900);
    expect(s.upgrades.U12).toEqual({ level: 1, enabled: true, paid: 100, tierEnabled: { '1': true } });
    s = applyOk(s, [{ type: 'PURCHASE_UPGRADE', upgradeId: 'U12', level: 2, cost: 150 }], policy);
    expect(s.gold).toBe(750);
    expect(s.upgrades.U12).toEqual({ level: 2, enabled: true, paid: 250, tierEnabled: { '1': true, '2': true } });
    const capped = applyAccountCommands(s, [{ type: 'PURCHASE_UPGRADE', upgradeId: 'U12', level: 3, cost: 10 }], policy);
    expect(capped.ok).toBe(false);
    if (!capped.ok) expect(capped.code).toBe('invalid_level');
    const tier = applyAccountCommands(s, [
      { type: 'SET_UPGRADE_TIER_ENABLED', upgradeId: 'U12', tier: 2, enabled: false },
      { type: 'SET_UPGRADE_TIER_ENABLED', upgradeId: 'U12', tier: 3, enabled: false },
    ], policy);
    expect(tier.ok).toBe(false);
    if (!tier.ok) { expect(tier.code).toBe('invalid_tier'); expect(tier.index).toBe(1); }
    const combined = applyAccountCommands(s, [
      { type: 'SET_UPGRADE_ENABLED', upgradeId: 'U12', enabled: false },
      { type: 'SET_UPGRADE_TIER_ENABLED', upgradeId: 'U12', tier: 2, enabled: false },
    ], policy);
    expect(combined.ok).toBe(true);
    if (!combined.ok) return;
    expect(combined.snapshot.upgrades.U12.enabled).toBe(false);
    expect(combined.snapshot.upgrades.U12.tierEnabled).toEqual({ '1': true, '2': false });
    const refunded = applyAccountCommands(combined.snapshot, [{ type: 'REFUND_UPGRADE', upgradeId: 'U12' }], policy);
    expect(refunded.ok).toBe(true);
    if (!refunded.ok) return;
    expect(refunded.snapshot.gold).toBe(1000);
    expect(refunded.snapshot.upgrades.U12).toEqual({ level: 0, enabled: false, paid: 0, tierEnabled: {} });
    const again = applyAccountCommands(refunded.snapshot, [{ type: 'REFUND_UPGRADE', upgradeId: 'U12' }], policy);
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.code).toBe('not_owned');
    const toggled = applyAccountCommands(refunded.snapshot, [{ type: 'SET_UPGRADE_ENABLED', upgradeId: 'U12', enabled: true }], policy);
    expect(toggled.ok).toBe(false);
    if (!toggled.ok) expect(toggled.code).toBe('not_owned');
  });
});

describe('account pure reducer: runs, gold and idempotent settlement', () => {
  it('SETTLE_RUN credits once per resultId and only clears increment clears', () => {
    const base = snapWithGold(100);
    const clear: AccountCommand = { type: 'SETTLE_RUN', resultId: 'res-1', outcome: 'clear', stageId: 'S01', heroId: 'C01', gold: 75 };
    const r = applyAccountCommands(base, [clear]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.snapshot.gold).toBe(175);
    expect(r.snapshot.totalGoldEarned).toBe(175);
    expect(r.snapshot.clears).toBe(1);
    expect(r.snapshot.settlements['res-1']).toEqual({ outcome: 'clear', stageId: 'S01', heroId: 'C01', gold: 75 });
    const replay = applyAccountCommands(r.snapshot, [{ ...clear, gold: 999, outcome: 'failed' }]);
    expect(replay.ok).toBe(true);
    if (!replay.ok) return;
    expect(replay.snapshot.gold).toBe(175);
    expect(replay.snapshot.settlements['res-1'].outcome).toBe('clear');
    expect(replay.outcomes[0]).toMatchObject({ type: 'run_settled', resultId: 'res-1', duplicate: true, outcome: 'clear', gold: 75 });
    const failed = applyAccountCommands(replay.snapshot, [{ type: 'SETTLE_RUN', resultId: 'res-2', outcome: 'failed', stageId: 'S01', heroId: 'C01', gold: 20 }]);
    expect(failed.ok).toBe(true);
    if (!failed.ok) return;
    expect(failed.snapshot.gold).toBe(195);
    expect(failed.snapshot.totalGoldEarned).toBe(195);
    expect(failed.snapshot.clears).toBe(1);
    const abandoned = applyOk(failed.snapshot, [{ type: 'SETTLE_RUN', resultId: 'res-3', outcome: 'abandoned', stageId: 'S02', heroId: 'C01', gold: 0 }]);
    expect(abandoned.clears).toBe(1);
    expect(abandoned.gold).toBe(195);
    expect(applyOk(abandoned, [{ type: 'RECORD_RUN_ENTRY', stageId: 'S02', heroId: 'C01' }])).toMatchObject({ lastStageId: 'S02', lastHeroId: 'C01' });
  });
});

describe('account pure reducer: rewarded ads AD01–AD04', () => {
  it('AD01 revive is redeemable once per run and never changes wallet or ownership', () => {
    let s = snapWithGold(100);
    expect(checkAdEligibility(s, 'AD01', 'run-1', {}, '2026-12-23')).toEqual({ eligible: true, reason: null });
    s = applyOk(s, [redeem('att-1', 'AD01', 'run-1')]);
    expect(s.gold).toBe(100);
    expect(s.totalGoldEarned).toBe(100);
    expect(s.ad.receipts['att-1'].reward).toEqual({ revive: true });
    expect(s.ad.receipts['att-1'].adKind).toBe('AD01');
    expect(checkAdEligibility(s, 'AD01', 'run-1', {}, '2026-12-23')).toEqual({ eligible: false, reason: 'ad_already_redeemed' });
    const secondRun = applyAccountCommands(s, [redeem('att-2', 'AD01', 'run-2')]);
    expect(secondRun.ok).toBe(true);
    const dupAttempt = applyAccountCommands(s, [redeem('att-1', 'AD01', 'run-1')]);
    expect(dupAttempt.ok).toBe(true);
    if (dupAttempt.ok) {
      expect(dupAttempt.outcomes[0]).toMatchObject({ type: 'ad_redeemed', attemptId: 'att-1', duplicate: true, reward: { revive: true } });
      expect(dupAttempt.snapshot.ad.receipts['att-1']).toEqual(s.ad.receipts['att-1']);
    }
  });

  it('AD02 fails closed without a hook and unlocks a weapon once with atomic receipt/grants', () => {
    const base = snapWithGold(100);
    expect(checkAdEligibility(base, 'AD02', 'W03', {}, '2026-12-23').reason).toBe('ad_not_eligible');
    expect(checkAdEligibility(base, 'AD02', 'W04', ad02Policy, '2026-12-23').reason).toBe('ad_not_eligible');
    expect(checkAdEligibility(base, 'AD02', 'W03', ad02Policy, '2026-12-23')).toEqual({ eligible: true, reason: null });
    const r = applyAccountCommands(base, [redeem('ad-w03', 'AD02', 'W03')], ad02Policy);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.snapshot.gold).toBe(100);
    expect(r.snapshot.unlockedWeaponIds).toEqual(['W03']);
    expect(r.snapshot.unlockedPassiveIds).toEqual([]);
    expect(r.snapshot.ad.grants.weapons).toEqual(['W03']);
    expect(r.snapshot.ad.grants.heroes).toEqual([]);
    expect(r.snapshot.ad.receipts['ad-w03'].reward).toEqual({ weaponId: 'W03' });
    expect(checkAdEligibility(r.snapshot, 'AD02', 'W03', ad02Policy, '2026-12-23').reason).toBe('already_owned');
    const otherAttempt = applyAccountCommands(r.snapshot, [redeem('ad-w03-b', 'AD02', 'W03')], ad02Policy);
    expect(otherAttempt.ok).toBe(false);
    if (!otherAttempt.ok) { expect(otherAttempt.code).toBe('already_owned'); expect(otherAttempt.snapshot).toBe(r.snapshot); }
  });

  it('AD03 requires both ad-eligibility and natural-qualification hooks (fail closed)', () => {
    const base = createInitialSnapshot({ starterHeroIds: ['C01'] });
    expect(checkAdEligibility(base, 'AD03', 'C02', { isAdHeroEligible: () => true }, '2026-12-23').reason).toBe('ad_not_eligible');
    expect(checkAdEligibility(base, 'AD03', 'C02', { isHeroQualified: () => false }, '2026-12-23').reason).toBe('ad_not_eligible');
    expect(checkAdEligibility(base, 'AD03', 'C02', ad03Policy, '2026-12-23')).toEqual({ eligible: true, reason: null });
    expect(checkAdEligibility(base, 'AD03', 'C03', ad03Policy, '2026-12-23').reason).toBe('already_qualified');
    const r = applyAccountCommands(base, [redeem('ad-c02', 'AD03', 'C02')], ad03Policy);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.snapshot.ownedHeroIds).toEqual(['C01', 'C02']);
    expect(r.snapshot.ad.grants.heroes).toEqual(['C02']);
    expect(r.snapshot.ad.receipts['ad-c02'].reward).toEqual({ heroId: 'C02' });
    expect(r.snapshot.gold).toBe(0);
    expect(checkAdEligibility(r.snapshot, 'AD03', 'C02', ad03Policy, '2026-12-23').reason).toBe('already_owned');
    const qualifiedAttempt = applyAccountCommands(base, [redeem('ad-c03', 'AD03', 'C03')], ad03Policy);
    expect(qualifiedAttempt.ok).toBe(false);
    if (!qualifiedAttempt.ok) expect(qualifiedAttempt.code).toBe('already_qualified');
  });

  it('AD04 grants wallet-only gold, enforces 5/day, resets on newer local dates, refuses backdating', () => {
    let s = snapWithGold(10);
    for (let i = 1; i <= 5; i += 1) {
      const check = checkAdEligibility(s, 'AD04', null, {}, '2026-12-23');
      expect(check.eligible).toBe(true);
      expect(check.remainingToday).toBe(6 - i);
      s = applyOk(s, [redeem('g' + String(i), 'AD04', null, '2026-12-23', 1000 + i)]);
    }
    expect(s.gold).toBe(510);
    expect(s.totalGoldEarned).toBe(10);
    expect(s.ad.dailyDate).toBe('2026-12-23');
    expect(s.ad.dailySuccessCount).toBe(5);
    expect(checkAdEligibility(s, 'AD04', null, {}, '2026-12-23')).toEqual({ eligible: false, reason: 'ad_daily_limit', remainingToday: 0 });
    const sixth = applyAccountCommands(s, [redeem('g6', 'AD04', null, '2026-12-23')]);
    expect(sixth.ok).toBe(false);
    if (!sixth.ok) expect(sixth.code).toBe('ad_daily_limit');
    expect(checkAdEligibility(s, 'AD04', null, {}, '2026-12-24')).toEqual({ eligible: true, reason: null, remainingToday: 5 });
    const next = applyOk(s, [redeem('g7', 'AD04', null, '2026-12-24')]);
    expect(next.gold).toBe(610);
    expect(next.ad).toMatchObject({ dailyDate: '2026-12-24', dailySuccessCount: 1 });
    expect(checkAdEligibility(next, 'AD04', null, {}, '2026-12-23')).toEqual({ eligible: false, reason: 'ad_daily_limit', remainingToday: 0 });
    const backdated = applyAccountCommands(next, [redeem('g-old', 'AD04', null, '2026-12-23')]);
    expect(backdated.ok).toBe(false);
    if (!backdated.ok) expect(backdated.code).toBe('ad_daily_limit');
    // Replaying a persisted attemptId is idempotent regardless of date/reward.

    const replay = applyAccountCommands(next, [redeem('g7', 'AD04', null, '2099-01-01')]);
    expect(replay.ok).toBe(true);
    if (replay.ok) {
      expect(replay.snapshot.gold).toBe(610);
      expect(replay.outcomes[0]).toMatchObject({ type: 'ad_redeemed', duplicate: true, reward: { gold: 100 } });
    }
  });

  it('AD04 policy knobs are injectable/validated and invalid ad requests reject atomically', () => {
    expect(DEFAULT_ACCOUNT_POLICY.ad04Gold).toBe(100);
    expect(DEFAULT_ACCOUNT_POLICY.ad04DailyLimit).toBe(5);
    const custom = createAccountPolicy({ ad04Gold: 40, ad04DailyLimit: 1 });
    const base = createInitialSnapshot();
    const once = applyOk(base, [redeem('c1', 'AD04', null, '2026-12-23')], custom);
    expect(once.gold).toBe(40);
    expect(once.totalGoldEarned).toBe(0);
    const twice = applyAccountCommands(once, [redeem('c2', 'AD04', null, '2026-12-23')], custom);
    expect(twice.ok).toBe(false);
    if (!twice.ok) expect(twice.code).toBe('ad_daily_limit');
    expect(() => createAccountPolicy({ ad04Gold: -1 })).toThrow(RangeError);
    expect(() => createAccountPolicy({ ad04DailyLimit: 1.5 })).toThrow(RangeError);
    expect(checkAdEligibility(base, 'ADX' as AdKind, null, {}, '2026-12-23').reason).toBe('invalid_kind');
    expect(checkAdEligibility(base, 'AD04', 'not-null', {}, '2026-12-23').reason).toBe('invalid_target');
    for (const bad of [
      redeem('b1', 'AD02', null),
      redeem('b2', 'AD04', 'W01'),
      redeem('b3', 'ADXX' as AdKind, 'W01'),
      { ...redeem('b4', 'AD01', 'run-1'), localDate: '2026-02-30' },
      { ...redeem('b5', 'AD01', 'run-1'), at: -1 },
    ] as AccountCommand[]) {
      const r = applyAccountCommands(base, [bad]);
      expect(r.ok).toBe(false);
    }
  });
});

describe('applyCommitToSnapshot: revision, idempotency, conflicts, bounded ledger', () => {
  it('applies commits with increasing revisions and rejects/duplicates/conflicts without mutation', () => {
    const base = createInitialSnapshot();
    const first = applyCommitToSnapshot(base, { mutationId: 'm1', expectedRevision: 0, commands: [{ type: 'ADD_EARNED_GOLD', amount: 10 }] });
    expect(first.status).toBe('applied');
    if (first.status !== 'applied') return;
    expect(first.revision).toBe(1);
    expect(first.snapshot.revision).toBe(1);
    expect(first.snapshot.lastMutationId).toBe('m1');
    expect(first.snapshot.mutationLedger).toEqual({ m1: 1 });
    expect(first.outcomes).toEqual([{ type: 'gold_earned', amount: 10 }]);
    const duplicate = applyCommitToSnapshot(first.snapshot, { mutationId: 'm1', expectedRevision: 0, commands: [{ type: 'ADD_EARNED_GOLD', amount: 999 }] });
    expect(duplicate.status).toBe('duplicate');
    if (duplicate.status === 'duplicate') { expect(duplicate.revision).toBe(1); expect(duplicate.outcomes).toEqual([]); expect(duplicate.snapshot.gold).toBe(10); }
    const conflict = applyCommitToSnapshot(first.snapshot, { mutationId: 'm2', expectedRevision: 0, commands: [] });
    expect(conflict.status).toBe('conflict');
    if (conflict.status === 'conflict') { expect(conflict.currentRevision).toBe(1); expect(conflict.snapshot).toBe(first.snapshot); }
    const rejected = applyCommitToSnapshot(first.snapshot, { mutationId: 'm3', expectedRevision: 1, commands: [{ type: 'HIRE_HERO', heroId: 'C02', cost: 1000 }] });
    expect(rejected.status).toBe('rejected');
    if (rejected.status === 'rejected') { expect(rejected.code).toBe('insufficient_gold'); expect(rejected.index).toBe(0); }
    const second = applyCommitToSnapshot(first.snapshot, { mutationId: 'm4', expectedRevision: 1, commands: [{ type: 'SET_SETTING', key: 'sfx', value: true }] });
    expect(second.status).toBe('applied');
    if (second.status === 'applied') { expect(second.revision).toBe(2); expect(second.snapshot.mutationLedger).toEqual({ m1: 1, m4: 2 }); }
    const badRequest = applyCommitToSnapshot(first.snapshot, { mutationId: '', expectedRevision: 1, commands: [] });
    expect(badRequest.status).toBe('rejected');
  });

  it('bounds the idempotency ledger while keeping recent mutations deduplicated', () => {
    let s = createInitialSnapshot();
    for (let i = 1; i <= 71; i += 1) {
      const result = applyCommitToSnapshot(s, { mutationId: 'm' + String(i), expectedRevision: s.revision, commands: [{ type: 'SET_SETTING', key: 'counter', value: i }] });
      if (result.status !== 'applied') throw new Error('unexpected ' + result.status);
      s = result.snapshot;
    }
    expect(s.revision).toBe(71);
    expect(Object.keys(s.mutationLedger).length).toBe(MUTATION_LEDGER_LIMIT);
    expect(s.mutationLedger.m1).toBeUndefined();
    expect(s.mutationLedger.m71).toBe(71);
    const dup = applyCommitToSnapshot(s, { mutationId: 'm71', expectedRevision: 0, commands: [] });
    expect(dup.status).toBe('duplicate');
  });
});

describe('snapshot normalization', () => {
  it('drops unknown fields and defaults missing optional fields', () => {
    const raw = { schemaVersion: ACCOUNT_SCHEMA_VERSION, revision: 3, gold: 25, totalGoldEarned: 25, clears: 1, unknownField: 'x', settings: { a: 'ok', n: 2, b: true }, login: { state: 'local', displayName: 'leak' } };
    const result = normalizeAccountSnapshot(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.snapshot.revision).toBe(3);
    expect(result.snapshot.gold).toBe(25);
    expect(result.snapshot.seen).toEqual({ weapons: [], passives: [], enemies: [], mapObjects: [], skinVariants: [] });
    expect(result.snapshot.upgrades).toEqual({});
    expect(result.snapshot.ad).toEqual({ dailyDate: null, dailySuccessCount: 0, grants: { weapons: [], heroes: [] }, receipts: {} });
    expect(result.snapshot.login).toEqual({ state: 'local', displayName: null, avatarUrl: null });
    expect(result.snapshot.settings).toEqual({ a: 'ok', n: 2, b: true });
    expect('unknownField' in result.snapshot).toBe(false);
  });

  it('rejects malformed core data and inconsistent ad receipts rather than dropping them', () => {
    const valid = snapWithGold(10);
    expect(normalizeAccountSnapshot(null).ok).toBe(false);
    const noRevision = { ...valid } as Record<string, unknown>; delete noRevision.revision;
    const r1 = normalizeAccountSnapshot(noRevision);
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.issue).toBe('invalid_revision');
    expect(normalizeAccountSnapshot({ ...valid, schemaVersion: 99 }).ok).toBe(false);
    expect(normalizeAccountSnapshot({ ...valid, gold: -5 }).ok).toBe(false);
    expect(normalizeAccountSnapshot({ ...valid, upgrades: { U1: { level: 1, tierEnabled: { '2': true } } } }).ok).toBe(false);
    const redeemed = applyOk(valid, [redeem('a1', 'AD01', 'run-1')]);
    const tampered = { ...redeemed, ad: { ...redeemed.ad, receipts: { a1: { ...redeemed.ad.receipts.a1, reward: { gold: 999 } } } } };
    const r2 = normalizeAccountSnapshot(tampered);
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.issue).toContain('receipt_a1_');
    const mismatchKey = { ...redeemed, ad: { ...redeemed.ad, receipts: { other: redeemed.ad.receipts.a1 } } };
    const r3 = normalizeAccountSnapshot(mismatchKey);
    expect(r3.ok).toBe(false);
    if (!r3.ok) expect(r3.issue).toBe('receipt_key_mismatch');
    // A complete, consistent snapshot round-trips unchanged.
    const purchased = applyOk(snapWithGold(500), [{ type: 'PURCHASE_UPGRADE', upgradeId: 'U01', level: 1, cost: 100 }]);
    const r4 = normalizeAccountSnapshot(JSON.parse(JSON.stringify(purchased)));
    expect(r4.ok).toBe(true);
    if (r4.ok) expect(r4.snapshot).toEqual(purchased);
  });
});
