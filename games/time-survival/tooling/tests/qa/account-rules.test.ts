/**
 * 独立 QA：账号事务、退款、广告幂等与次数边界。
 * 期望直接来自 docs/02 §1.2/§7.2/§7.5、docs/07 §4.5、docs/13 §5.18/§7.5；不调用实现里的价格表。
 */
import { describe, expect, it } from 'vitest';
import { createEmptyAccountSnapshot, cloneAccountSnapshot, type AccountSnapshot } from '../../../cocos/time-survival/assets/scripts/core/account/types';
import { checkAdEligibility } from '../../../cocos/time-survival/assets/scripts/core/account/ad-rules';
import { applyAccountCommands, applyCommitToSnapshot } from '../../../cocos/time-survival/assets/scripts/core/account/reducer';
import type { AccountCommand } from '../../../cocos/time-survival/assets/scripts/core/account/commands';
import type { AccountPolicyInput } from '../../../cocos/time-survival/assets/scripts/core/account/policy';

const D = '2026-12-23';
const D2 = '2026-12-24';
function base(gold = 0): AccountSnapshot { const s = createEmptyAccountSnapshot(); s.gold = gold; return s; }
function ok(result: ReturnType<typeof applyAccountCommands>) { if (!result.ok) throw new Error('unexpected rejection: ' + result.code + ' ' + result.message); return result; }
function adsPolicy(extra: Partial<AccountPolicyInput> = {}): AccountPolicyInput { return { ad04Gold: 100, ad04DailyLimit: 5, isAdWeaponEligible: id => ['W03', 'W04'].includes(id), isAdHeroEligible: id => ['C02', 'C03'].includes(id), isHeroQualified: () => false, ...extra }; }
function redeem(attemptId: string, adKind: 'AD01' | 'AD02' | 'AD03' | 'AD04', targetId: string | null, localDate = D, at = 1000): AccountCommand { return { type: 'REDEEM_AD_REWARD', attemptId, adKind, targetId, localDate, at } as AccountCommand; }

describe('账号档案与广告资格纯函数（独立断言）', () => {
  it('空档案从零开始，所有玩家可见集合独立且无广告收据', () => {
    const s = createEmptyAccountSnapshot();
    expect(s.gold).toBe(0); expect(s.totalGoldEarned).toBe(0); expect(s.clears).toBe(0); expect(s.revision).toBe(0);
    expect(s.ownedHeroIds).toEqual([]); expect(s.unlockedWeaponIds).toEqual([]); expect(s.unlockedPassiveIds).toEqual([]);
    expect(s.ad).toEqual({ dailyDate: null, dailySuccessCount: 0, grants: { weapons: [], heroes: [] }, receipts: {} });
    expect(s.achievements).toEqual({}); expect(s.upgrades).toEqual({});
  });

  it('AD01 每局一次：同 run 拒绝第二次、另一 run 可领，重复 attempt 幂等且不改钱包', () => {
    const p = adsPolicy(); const s = base(17);
    expect(checkAdEligibility(s, 'AD01', 'run-1', p, D)).toMatchObject({ eligible: true, reason: null });
    expect(checkAdEligibility(s, 'AD01', null, p, D)).toMatchObject({ eligible: false, reason: 'invalid_target' });
    const first = ok(applyAccountCommands(s, [redeem('a1', 'AD01', 'run-1')], p));
    expect(first.snapshot.ad.receipts.a1.reward).toEqual({ revive: true });
    expect(first.snapshot.gold).toBe(17); expect(first.snapshot.ad.grants).toEqual({ weapons: [], heroes: [] });
    expect(checkAdEligibility(first.snapshot, 'AD01', 'run-1', p, D)).toMatchObject({ eligible: false, reason: 'ad_already_redeemed' });
    expect(checkAdEligibility(first.snapshot, 'AD01', 'run-2', p, D)).toMatchObject({ eligible: true, reason: null });
    const rejected = applyAccountCommands(first.snapshot, [redeem('a2', 'AD01', 'run-1')], p);
    expect(rejected).toMatchObject({ ok: false, code: 'ad_already_redeemed' }); expect(rejected.snapshot).toBe(first.snapshot);
    const replay = ok(applyAccountCommands(first.snapshot, [redeem('a1', 'AD01', 'run-1')], p));
    expect(replay.outcomes[0]).toMatchObject({ type: 'ad_redeemed', duplicate: true, reward: { revive: true } });
    expect(replay.snapshot).toEqual(first.snapshot);
  });

  it('AD02 缺少资格 hook fail-closed；成功仅加单把武器，不附送被动/金币/累计金币', () => {
    const s = base(55); s.totalGoldEarned = 321;
    expect(checkAdEligibility(s, 'AD02', 'W03')).toMatchObject({ eligible: false, reason: 'ad_not_eligible' });
    const p = adsPolicy();
    expect(checkAdEligibility(s, 'AD02', 'W01', p, D)).toMatchObject({ eligible: false, reason: 'ad_not_eligible' });
    const r = ok(applyAccountCommands(s, [redeem('w1', 'AD02', 'W03')], p));
    expect(r.snapshot.unlockedWeaponIds).toEqual(['W03']); expect(r.snapshot.ad.grants.weapons).toEqual(['W03']);
    expect(r.snapshot.unlockedPassiveIds).toEqual([]); expect(r.snapshot.gold).toBe(55); expect(r.snapshot.totalGoldEarned).toBe(321);
    expect(r.snapshot.ad.receipts.w1).toMatchObject({ adKind: 'AD02', targetId: 'W03', reward: { weaponId: 'W03' } });
    expect(checkAdEligibility(r.snapshot, 'AD02', 'W03', p, D)).toMatchObject({ eligible: false, reason: 'already_owned' });
    expect(applyAccountCommands(r.snapshot, [redeem('w2', 'AD02', 'W03')], p)).toMatchObject({ ok: false, code: 'already_owned' });
    expect(r.snapshot.achievements).toEqual({});
  });

  it('AD03 缺少 qualifier hook 或已有正常资格均不发；成功后拥有英雄且不写成就、不扣金币', () => {
    const s = base(99); const p = adsPolicy();
    expect(checkAdEligibility(s, 'AD03', 'C02', { ...p, isHeroQualified: undefined }, D)).toMatchObject({ eligible: false, reason: 'ad_not_eligible' });
    expect(checkAdEligibility(s, 'AD03', 'C02', { ...p, isHeroQualified: () => true }, D)).toMatchObject({ eligible: false, reason: 'already_qualified' });
    const r = ok(applyAccountCommands(s, [redeem('h1', 'AD03', 'C02')], p));
    expect(r.snapshot.ownedHeroIds).toEqual(['C02']); expect(r.snapshot.ad.grants.heroes).toEqual(['C02']);
    expect(r.snapshot.achievements).toEqual({}); expect(r.snapshot.gold).toBe(99);
    expect(checkAdEligibility(r.snapshot, 'AD03', 'C02', p, D)).toMatchObject({ eligible: false, reason: 'already_owned' });
    expect(applyAccountCommands(r.snapshot, [redeem('h2', 'AD03', 'C02')], p)).toMatchObject({ ok: false, code: 'already_owned' });
  });

  it('AD04 目标必须为 null；同本地日仅 5 次、每次 +100；只加钱包不记累计金币', () => {
    const p = adsPolicy(); let s = base(8); s.totalGoldEarned = 500;
    expect(checkAdEligibility(s, 'AD04', 'W03', p, D)).toMatchObject({ eligible: false, reason: 'invalid_target' });
    expect(checkAdEligibility(s, 'AD04', null, p, D)).toMatchObject({ eligible: true, reason: null, remainingToday: 5 });
    for (let i = 1; i <= 5; i += 1) {
      const r = ok(applyAccountCommands(s, [redeem('d' + i, 'AD04', null)], p)); s = r.snapshot;
      expect(s.gold).toBe(8 + 100 * i); expect(s.totalGoldEarned).toBe(500);
      expect(s.ad.dailySuccessCount).toBe(i); expect(s.ad.dailyDate).toBe(D);
      expect(s.ad.receipts['d' + i].reward).toEqual({ gold: 100 });
      expect(checkAdEligibility(s, 'AD04', null, p, D).remainingToday).toBe(5 - i);
    }
    expect(checkAdEligibility(s, 'AD04', null, p, D)).toMatchObject({ eligible: false, reason: 'ad_daily_limit', remainingToday: 0 });
    const sixth = applyAccountCommands(s, [redeem('d6', 'AD04', null)], p);
    expect(sixth).toMatchObject({ ok: false, code: 'ad_daily_limit' }); expect(sixth.snapshot).toBe(s); expect(sixth.snapshot.ad.receipts).toEqual(s.ad.receipts);
    expect(s.ad.receipts.d6).toBeUndefined(); expect(s.ad.dailySuccessCount).toBe(5);
  });

  it('AD04 本地自然日切换重置可用次数并保存新日期；同日记账不因旧收据追溯改变', () => {
    const p = adsPolicy(); let s = base(); s.ad.dailyDate = '2026-12-23'; s.ad.dailySuccessCount = 5;
    expect(checkAdEligibility(s, 'AD04', null, p, D2)).toMatchObject({ eligible: true, remainingToday: 5 });
    const r = ok(applyAccountCommands(s, [redeem('next-day', 'AD04', null, D2)], p));
    expect(r.snapshot.ad).toMatchObject({ dailyDate: D2, dailySuccessCount: 1 }); expect(r.snapshot.gold).toBe(100);
    expect(r.snapshot.ad.receipts['next-day'].localDate).toBe(D2);
    // 同一天继续领取占用新日期计数：第 2 次后剩 3，日限仍为 5 而非累计 6。
    expect(checkAdEligibility(r.snapshot, 'AD04', null, p, D2)).toMatchObject({ eligible: true, remainingToday: 4 });
    const again = ok(applyAccountCommands(r.snapshot, [redeem('next-day-2', 'AD04', null, D2)], p));
    expect(again.snapshot.gold).toBe(200); expect(again.snapshot.ad.dailySuccessCount).toBe(2);
  });

  it('AD04 reducer 拒绝非法日历日期，合法闰日可发奖', () => {
    const p = adsPolicy(); const s = base();
    expect(applyAccountCommands(s, [redeem('bad-date', 'AD04', null, '2027-02-29')], p)).toMatchObject({ ok: false, code: 'invalid_local_date' });
    expect(applyAccountCommands(s, [redeem('bad-month', 'AD04', null, '2026-13-01')], p)).toMatchObject({ ok: false, code: 'invalid_local_date' });
    const okLeap = ok(applyAccountCommands(s, [redeem('leap-day', 'AD04', null, '2028-02-29')], p));
    expect(okLeap.snapshot.gold).toBe(100); expect(okLeap.snapshot.ad.dailyDate).toBe('2028-02-29');
  });
});

describe('永久强化账号事务（购买/关闭/按级开关/全额退款）', () => {
  const max: Record<string, number> = { U01: 5, U02: 5, U12: 5 };
  const p: AccountPolicyInput = { maxUpgradeLevel: id => max[id] ?? 0, hasUpgradeTiers: id => id === 'U12' };
  it('购买逐级校验、扣实际 cost；默认启用并保留 paid，不计累计获得金币', () => {
    const s = base(1000); s.totalGoldEarned = 800;
    const r = ok(applyAccountCommands(s, [{ type: 'PURCHASE_UPGRADE', upgradeId: 'U01', level: 1, cost: 100 } as AccountCommand, { type: 'PURCHASE_UPGRADE', upgradeId: 'U01', level: 2, cost: 120 } as AccountCommand], p));
    expect(r.snapshot.gold).toBe(780); expect(r.snapshot.totalGoldEarned).toBe(800);
    expect(r.snapshot.upgrades.U01).toEqual({ level: 2, enabled: true, paid: 220, tierEnabled: {} });
    expect(applyAccountCommands(r.snapshot, [{ type: 'PURCHASE_UPGRADE', upgradeId: 'U01', level: 4, cost: 150 } as AccountCommand], p)).toMatchObject({ ok: false, code: 'invalid_level' });
    expect(applyAccountCommands(r.snapshot, [{ type: 'PURCHASE_UPGRADE', upgradeId: 'U02', level: 6, cost: 1 } as AccountCommand], p)).toMatchObject({ ok: false, code: 'invalid_level' });
    expect(applyAccountCommands(s, [{ type: 'PURCHASE_UPGRADE', upgradeId: 'U01', level: 1, cost: 1001 } as AccountCommand], p)).toMatchObject({ ok: false, code: 'insufficient_gold' });
  });
  it('批量命令原子：前面合法、后面非法时整批不改且返回原快照引用', () => {
    const s = base(1000); const before = cloneAccountSnapshot(s);
    const r = applyAccountCommands(s, [{ type: 'PURCHASE_UPGRADE', upgradeId: 'U01', level: 1, cost: 100 } as AccountCommand, { type: 'PURCHASE_UPGRADE', upgradeId: 'U02', level: 2, cost: 10 } as AccountCommand], p);
    expect(r).toMatchObject({ ok: false, code: 'invalid_level', index: 1 }); expect(r.snapshot).toBe(s); expect(s).toEqual(before);
  });
  it('退款返还实际逐级支付总额并清零等级/按级开关，不减少累计获得金币；重复退款拒绝', () => {
    const s = base(1000); s.totalGoldEarned = 800;
    const bought = ok(applyAccountCommands(s, [{ type: 'PURCHASE_UPGRADE', upgradeId: 'U12', level: 1, cost: 300 } as AccountCommand, { type: 'PURCHASE_UPGRADE', upgradeId: 'U12', level: 2, cost: 400 } as AccountCommand, { type: 'SET_UPGRADE_TIER_ENABLED', upgradeId: 'U12', tier: 2, enabled: false } as AccountCommand, { type: 'SET_UPGRADE_ENABLED', upgradeId: 'U12', enabled: false } as AccountCommand], p));
    expect(bought.snapshot.gold).toBe(300); expect(bought.snapshot.upgrades.U12).toEqual({ level: 2, enabled: false, paid: 700, tierEnabled: { '1': true, '2': false } });
    const r = ok(applyAccountCommands(bought.snapshot, [{ type: 'REFUND_UPGRADE', upgradeId: 'U12' } as AccountCommand], p));
    expect(r.snapshot.gold).toBe(1000); expect(r.snapshot.totalGoldEarned).toBe(800);
    expect(r.snapshot.upgrades.U12).toEqual({ level: 0, enabled: false, paid: 0, tierEnabled: {} });
    expect(applyAccountCommands(r.snapshot, [{ type: 'REFUND_UPGRADE', upgradeId: 'U12' } as AccountCommand], p)).toMatchObject({ ok: false, code: 'not_owned' });
    expect(applyAccountCommands(s, [{ type: 'REFUND_UPGRADE', upgradeId: 'U01' } as AccountCommand], p)).toMatchObject({ ok: false, code: 'not_owned' });
  });
  it('开关只对已购项生效；再次购买重新启用整体但保留旧 U12 级开关，只自动启用新级', () => {
    const s = base(2000);
    const a = ok(applyAccountCommands(s, [{ type: 'PURCHASE_UPGRADE', upgradeId: 'U12', level: 1, cost: 300 } as AccountCommand, { type: 'SET_UPGRADE_TIER_ENABLED', upgradeId: 'U12', tier: 1, enabled: false } as AccountCommand, { type: 'SET_UPGRADE_ENABLED', upgradeId: 'U12', enabled: false } as AccountCommand], p));
    expect(applyAccountCommands(a.snapshot, [{ type: 'SET_UPGRADE_TIER_ENABLED', upgradeId: 'U12', tier: 2, enabled: true } as AccountCommand], p)).toMatchObject({ ok: false, code: 'invalid_tier' });
    const b = ok(applyAccountCommands(a.snapshot, [{ type: 'PURCHASE_UPGRADE', upgradeId: 'U12', level: 2, cost: 400 } as AccountCommand], p));
    expect(b.snapshot.upgrades.U12).toEqual({ level: 2, enabled: true, paid: 700, tierEnabled: { '1': false, '2': true } });
    expect(applyAccountCommands(s, [{ type: 'SET_UPGRADE_ENABLED', upgradeId: 'U01', enabled: false } as AccountCommand], p)).toMatchObject({ ok: false, code: 'not_owned' });
  });
});

describe('结算、提交与幂等边界', () => {
  it('clear 结算加钱包/累计金币并只计一次通关；失败局入账但不计通关', () => {
    const s = base();
    const clear = ok(applyAccountCommands(s, [{ type: 'SETTLE_RUN', resultId: 'r-clear', outcome: 'clear', stageId: 'S01', heroId: 'C01', gold: 70 } as AccountCommand], {}));
    expect(clear.snapshot.gold).toBe(70); expect(clear.snapshot.totalGoldEarned).toBe(70); expect(clear.snapshot.clears).toBe(1);
    const replay = ok(applyAccountCommands(clear.snapshot, [{ type: 'SETTLE_RUN', resultId: 'r-clear', outcome: 'clear', stageId: 'S01', heroId: 'C01', gold: 70 } as AccountCommand], {}));
    expect(replay.snapshot).toEqual(clear.snapshot); expect(replay.outcomes[0]).toMatchObject({ duplicate: true, type: 'run_settled' });
    const fail = ok(applyAccountCommands(clear.snapshot, [{ type: 'SETTLE_RUN', resultId: 'r-fail', outcome: 'failed', stageId: 'S01', heroId: 'C01', gold: 50 } as AccountCommand], {}));
    expect(fail.snapshot.gold).toBe(120); expect(fail.snapshot.totalGoldEarned).toBe(120); expect(fail.snapshot.clears).toBe(1);
    expect(fail.outcomes).toEqual([expect.objectContaining({ type: 'run_settled', duplicate: false, outcome: 'failed' })]);
  });
  it('提交以 mutationId 幂等且先于 revision 冲突检查；新 revision 冲突不改快照', () => {
    const s = base(100); const cmd = [{ type: 'ADD_EARNED_GOLD', amount: 10 } as AccountCommand];
    const a = applyCommitToSnapshot(s, { mutationId: 'm1', expectedRevision: 0, commands: cmd }, {});
    expect(a.status).toBe('applied'); if (a.status !== 'applied') throw new Error('not applied');
    expect(a.snapshot.gold).toBe(110); expect(a.snapshot.revision).toBe(1); expect(a.snapshot.mutationLedger).toEqual({ m1: 1 });
    const d = applyCommitToSnapshot(a.snapshot, { mutationId: 'm1', expectedRevision: 0, commands: cmd }, {});
    expect(d).toMatchObject({ status: 'duplicate', revision: 1 }); expect(d.snapshot).toBe(a.snapshot);
    const c = applyCommitToSnapshot(a.snapshot, { mutationId: 'm2', expectedRevision: 0, commands: cmd }, {});
    expect(c).toMatchObject({ status: 'conflict', expectedRevision: 0, currentRevision: 1 }); expect(c.snapshot).toBe(a.snapshot);
  });
  it('非法批次提交为 rejected，revision 不增且原快照不变', () => {
    const s = base(5);
    const r = applyCommitToSnapshot(s, { mutationId: 'bad1', expectedRevision: 0, commands: [{ type: 'HIRE_HERO', heroId: 'C02', cost: 10 } as AccountCommand] }, {});
    expect(r.status).toBe('rejected'); expect(r.snapshot).toBe(s); expect(s.revision).toBe(0);
  });
});
