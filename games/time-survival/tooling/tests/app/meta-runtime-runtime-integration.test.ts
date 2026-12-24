/** Runtime-level integration tests for the app's canonical core/meta bridge. */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { LocalAccountBackend } from '../../../cocos/time-survival/assets/scripts/app/localBackend';
import { MemoryStorage } from '../../../cocos/time-survival/assets/scripts/platform/storage';
import { GAME_DATA } from '../../../cocos/time-survival/assets/scripts/data/gameData';
import { getMetaRuntime, effectiveUpgradeLevels, metaRunResources, metaAccountDefaults, authoritativeRewardBundle } from '../../../cocos/time-survival/assets/scripts/app/metaAuthority';
import { rewardBundleFor, runResources, permanentUpgradesFor, prepareRunFor, finishRunRuntime, openAdFlowRuntime, confirmAdFlowRuntime, retryAdSaveRuntime } from '../../../cocos/time-survival/assets/scripts/app/flows';
import { adEligible, ACCOUNT_POLICY } from '../../../cocos/time-survival/assets/scripts/app/policy';
import { upgradeMaxLevel } from '../../../cocos/time-survival/assets/scripts/app/viewModels';

async function boot(): Promise<LocalAccountBackend> { const b = new LocalAccountBackend({ storage: new MemoryStorage(), devMock: true }); await b.load(); return b; }
function fakeApp(backend: LocalAccountBackend, snap: any): any {
  return { backend, snap, runId: 'run-integration-1', runStageId: snap.result.stageId, runHeroId: snap.result.heroId,
    runStats: { metaEvents: [], resourceUsed: {} }, _finishingRun: false, _achievementError: null, audio: { emit: vi.fn() },
    toastShow: vi.fn(), router: { reset: vi.fn() }, afterRouteChange: vi.fn(), sim: { markResultSaved: vi.fn() } };
}
async function flushFlow(ms: number): Promise<void> { await vi.advanceTimersByTimeAsync(ms); for (let i = 0; i < 12; i += 1) await Promise.resolve(); }
function adApp(backend: LocalAccountBackend, devMock = true): any {
  return { backend, devMock, todayLocal: '2026-12-23', toastShow: vi.fn(), audio: { emit: vi.fn() }, openModal: vi.fn(), closeModal: vi.fn(),
    modal: null, router: { top: null }, snap: { status: 'running' }, sim: null, disposed: false, adFlow: null };
}
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('app canonical meta runtime integration', () => {
  it('bridges policy, defaults, upgrade limits and effective enabled/per-tier levels', async () => {
    const backend = await boot(); const rt = getMetaRuntime(); const d = metaAccountDefaults();
    const policy = rt.accountPolicy(); expect(policy.ad04Gold).toBe(ACCOUNT_POLICY.ad04Gold); expect(policy.ad04DailyLimit).toBe(ACCOUNT_POLICY.ad04DailyLimit);
    expect(policy.ad04Gold).toBe(100); expect(policy.ad04DailyLimit).toBe(5);
    expect(policy.isAdWeaponEligible?.('W03')).toBe(ACCOUNT_POLICY.isAdWeaponEligible?.('W03'));
    expect(policy.isAdHeroEligible?.('C02')).toBe(ACCOUNT_POLICY.isAdHeroEligible?.('C02'));
    expect(backend.getSnapshot().ownedHeroIds).toEqual([...(d.starterHeroIds ?? [])]);
    expect(backend.getSnapshot().unlockedWeaponIds).toEqual([...(d.starterWeaponIds ?? [])]);
    expect(upgradeMaxLevel('U01')).toBe(5); expect(upgradeMaxLevel('U12')).toBe(5); expect(upgradeMaxLevel('UNKNOWN')).toBe(1);
    expect(adEligible(backend.getSnapshot(), 'AD04', null, '2026-12-23')).toEqual(rt.adOffer(backend.getSnapshot(), 'AD04', null, '2026-12-23'));
    expect(backend.submit([{ type: 'ADD_EARNED_GOLD', amount: 10000 }]).ok).toBe(true);
    expect(backend.submit([{ type: 'PURCHASE_UPGRADE', upgradeId: 'U01', level: 1, cost: 30 }]).ok).toBe(true);
    expect(backend.submit([{ type: 'PURCHASE_UPGRADE', upgradeId: 'U12', level: 1, cost: 40 }]).ok).toBe(true);
    expect(backend.submit([{ type: 'PURCHASE_UPGRADE', upgradeId: 'U12', level: 2, cost: 80 }]).ok).toBe(true);
    expect(effectiveUpgradeLevels(backend.getSnapshot())).toEqual({ U01: 1, U12: 2 });
    expect(permanentUpgradesFor(backend.getSnapshot())).toEqual({ U01: 1, U12: 2 });
    expect(backend.submit([{ type: 'SET_UPGRADE_ENABLED', upgradeId: 'U01', enabled: false }]).ok).toBe(true);
    expect(permanentUpgradesFor(backend.getSnapshot())).toEqual({ U12: 2 });
    expect(backend.submit([{ type: 'SET_UPGRADE_TIER_ENABLED', upgradeId: 'U12', tier: 1, enabled: false }]).ok).toBe(true);
    expect(permanentUpgradesFor(backend.getSnapshot())).toEqual({ U12: 1 });
  });

  it('derives authoritative reward bundles, run resources, and real simulation inputs from account state', async () => {
    const backend = await boot(); const rt = getMetaRuntime();
    for (const def of rt.achievements.achievements) {
      expect(rewardBundleFor(GAME_DATA.achievements, def.id)).toEqual(authoritativeRewardBundle(def.id));
    }
    expect(rewardBundleFor(GAME_DATA.achievements, 'UNKNOWN')).toEqual({});
    expect(runResources(backend.getSnapshot())).toEqual({ reroll: 0, skip: 0, banish: 0 });
    expect(backend.submit([{ type: 'UNLOCK_ACHIEVEMENTS', unlocks: [{ achievementId: 'A09', unlockedAt: 1 }] }]).ok).toBe(true);
    expect(backend.submit([{ type: 'UNLOCK_ACHIEVEMENTS', unlocks: [{ achievementId: 'A24', unlockedAt: 2 }] }]).ok).toBe(true);
    expect(runResources(backend.getSnapshot())).toEqual({ reroll: 2, skip: 2, banish: 2 }); expect(metaRunResources(backend.getSnapshot())).toEqual({ reroll: 2, skip: 2, banish: 2 });
    const app: any = { backend, options: { seed: 12345 }, heroCfg: (id: string) => GAME_DATA.heroes.heroes.find((h: any) => h.id === id), stageCfg: (id: string) => GAME_DATA.stages.stages.find((s: any) => s.id === id) };
    let sim = prepareRunFor(app, 'S01', 'C01'); let snap = sim.snapshot(); expect(snap.player.resources).toEqual({ reroll: 2, skip: 2, banish: 2 });
    backend.submit([{ type: 'ADD_EARNED_GOLD', amount: 100 }]);
    backend.submit([{ type: 'PURCHASE_UPGRADE', upgradeId: 'U01', level: 1, cost: 30 }]);
    sim = prepareRunFor(app, 'S01', 'C01'); snap = sim.snapshot(); expect(snap.player.maxHp).toBe(110);
    backend.submit([{ type: 'SET_UPGRADE_ENABLED', upgradeId: 'U01', enabled: false }]);
    sim = prepareRunFor(app, 'S01', 'C01'); snap = sim.snapshot(); expect(snap.player.maxHp).toBe(100);
  });

  it('settles a cleared run through the tracker and persists rewards/settlement', async () => {
    const backend = await boot(); const snap = { player: { hp: 100, maxHp: 110, weapons: [{ id: 'W01', level: 1 }], passives: [] }, result: { outcome: 'victory', stageId: 'S01', heroId: 'C01', timeSurvived: 600, earnedGold: 50 } };
    const app = fakeApp(backend, snap); finishRunRuntime(app, 1000);
    const s = backend.getSnapshot(); expect(s.settlements['run-integration-1']).toEqual({ outcome: 'clear', stageId: 'S01', heroId: 'C01', gold: 50 });
    expect(s.gold).toBe(50); expect(s.totalGoldEarned).toBe(50); expect(s.unlockedStageIds).toContain('S02');
    const ids = app.settlementsNewUnlocks.map((u: any) => u.id).sort();
    expect(ids).toEqual(['A01', 'A04', 'A11', 'A20'].sort()); for (const id of ids) expect(s.achievements[id]).toBeDefined();
    for (const id of ['A01', 'A04', 'A11', 'A20']) expect(s.unlockedTitleIds).toContain(id);
    expect(app.settlement).toBe(snap.result); expect(app.settlementPersisted).toBe(false); expect(app._achievementError).toBeNull();
    expect(app.sim.markResultSaved).toHaveBeenCalledWith(50); expect(app.router.reset).toHaveBeenCalled();
  });

  it('feeds v0.17 run events, loadouts and resources into failed-run achievements and lifetime gold', async () => {
    const backend = await boot(); const events: any[] = [
      // A07 counts three EL01 kills (enhanced uses the same enemy ID); EL02/EL03 are not v0.17 elite sources.
      { kind: 'enemy_killed', enemyId: 'EL01' }, { kind: 'enemy_killed', enemyId: 'EL01' }, { kind: 'enemy_killed', enemyId: 'EL01' },
      // Five distinct base lines reached L6 through evolution: A03, A09, A21, A25 and A34.
      { kind: 'weapon_evolved', weaponId: 'WE01', baseWeaponId: 'W01' }, { kind: 'weapon_evolved', weaponId: 'WE02', baseWeaponId: 'W02' },
      { kind: 'weapon_evolved', weaponId: 'WE03', baseWeaponId: 'W03' }, { kind: 'weapon_evolved', weaponId: 'WE04', baseWeaponId: 'W04' },
      { kind: 'weapon_evolved', weaponId: 'WE05', baseWeaponId: 'W05' },
      { kind: 'map_object_triggered', stageId: 'S03', objectId: 'MO03', instanceId: 'mobile-1' }, { kind: 'map_object_triggered', stageId: 'S03', objectId: 'MO03', instanceId: 'mobile-2' }, { kind: 'map_object_triggered', stageId: 'S03', objectId: 'MO03', instanceId: 'mobile-3' },
      { kind: 'hidden_object_touched', stageId: 'S03', objectId: 'MO04' },
    ];
    // A27 is 200 enemy kills this run (including the three elites above), not legacy MO01 destruction.
    for (let i = 3; i < 200; i += 1) events.push({ kind: 'enemy_killed', enemyId: 'E01' });
    // A18 requires three distinct L4 passives held simultaneously; ITEM05 no longer feeds an achievement.
    const snap = { player: { hp: 20, maxHp: 100, weapons: [], passives: [{ id: 'P01', level: 4 }, { id: 'P02', level: 4 }, { id: 'P03', level: 4 }] }, result: { outcome: 'defeat', stageId: 'S01', heroId: 'C01', timeSurvived: 120, earnedGold: 3000 } };
    const app = fakeApp(backend, snap); app.runStats = { metaEvents: events, resourceUsed: { reroll: 1, skip: 1, banish: 1 } }; finishRunRuntime(app, 2000);
    const s = backend.getSnapshot(); expect(s.settlements['run-integration-1']).toEqual({ outcome: 'failed', stageId: 'S01', heroId: 'C01', gold: 3000 });
    expect(s.gold).toBe(3000); expect(s.totalGoldEarned).toBe(3000); expect(s.unlockedStageIds).not.toContain('S02');
    const ids = app.settlementsNewUnlocks.map((u: any) => u.id).sort();
    expect(ids).toEqual(['A03', 'A07', 'A09', 'A18', 'A21', 'A25', 'A26', 'A27', 'A30', 'A33', 'A34', 'A35'].sort());
    // Failed run grants no clear-only unlocks; neither 1000 kills, four L4 passives nor three evolved weapons held.
    for (const id of ['A01', 'A10', 'A11', 'A13', 'A19', 'A20', 'A22', 'A23']) expect(s.achievements[id]).toBeUndefined();
  });

  it('does not report persistence or routes when settlement submit is rejected', async () => {
    const backend = await boot(); backend.submit = (() => ({ ok: false, message: 'disk full' })) as any;
    const snap = { player: { hp: 10, maxHp: 100, weapons: [], passives: [] }, result: { outcome: 'victory', stageId: 'S01', heroId: 'C01', timeSurvived: 600, earnedGold: 5 } };
    const app = fakeApp(backend, snap); finishRunRuntime(app, 3000);
    expect(app.toastShow).toHaveBeenCalledWith('结算保存失败：disk full'); expect(app._finishingRun).toBe(false);
    expect(app.settlementsNewUnlocks).toBeUndefined(); expect(app.sim.markResultSaved).not.toHaveBeenCalled(); expect(app.router.reset).not.toHaveBeenCalled(); expect(app.afterRouteChange).not.toHaveBeenCalled();
  });

  it('runs AD04 once per confirmed completion, enforces local-day cap, and resets on a new local date', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-23T02:00:00Z'));
    const backend = await boot(); const app = adApp(backend);
    async function completeAd(): Promise<void> { openAdFlowRuntime(app, 'AD04', null, '每日金币'); expect(app.adFlow?.state).toBe('confirm'); await confirmAdFlowRuntime(app); expect(app.adFlow?.state).toBe('loading'); await flushFlow(900); expect(app.adFlow?.state).toBe('success'); vi.setSystemTime(Date.now() + 1000); }
    for (let i = 0; i < 5; i += 1) await completeAd();
    let s = backend.getSnapshot(); expect(s.gold).toBe(500); expect(s.totalGoldEarned).toBe(0); expect(s.ad.dailyDate).toBe('2026-12-23'); expect(s.ad.dailySuccessCount).toBe(5);
    expect(Object.keys(s.ad.receipts).length).toBe(5); expect(Object.keys(s.achievements)).toEqual([]); expect(s.unlockedStageIds).toEqual([...(metaAccountDefaults().starterStageIds ?? [])]);
    app.adFlow = null; app.toastShow.mockClear(); openAdFlowRuntime(app, 'AD04', null, '每日金币'); expect(app.adFlow).toBeNull(); expect(app.toastShow).toHaveBeenCalledWith('今日已领完或暂不可用');
    app.todayLocal = '2026-12-24'; await completeAd(); s = backend.getSnapshot(); expect(s.gold).toBe(600); expect(s.ad.dailyDate).toBe('2026-12-24'); expect(s.ad.dailySuccessCount).toBe(1);
  });

  it('retries saving the same planned AD04 command after storage failure without granting early or replaying', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-23T03:00:00Z'));
    const backend = await boot(); backend.devFaults.saveFail = true; const app = adApp(backend);
    openAdFlowRuntime(app, 'AD04', null, '每日金币'); await confirmAdFlowRuntime(app); await flushFlow(900);
    expect(app.adFlow?.state).toBe('save-failed'); expect(app.adFlow?.commands?.length).toBe(1);
    const attemptId = app.adFlow.attemptId; const planned = app.adFlow.commands[0];
    let s = backend.getSnapshot(); expect(s.gold).toBe(0); expect(s.ad.dailySuccessCount).toBe(0); expect(s.ad.receipts).toEqual({});
    backend.devFaults.saveFail = false; await retryAdSaveRuntime(app);
    expect(app.adFlow?.state).toBe('success'); expect(app.adFlow?.commands?.[0]).toBe(planned);
    s = backend.getSnapshot(); expect(s.gold).toBe(100); expect(s.ad.dailySuccessCount).toBe(1); expect(s.ad.dailyDate).toBe('2026-12-23');
    expect(Object.keys(s.ad.receipts)).toEqual([attemptId]); expect(s.ad.receipts[attemptId].reward).toEqual({ gold: 100 });
  });

  it('grants AD02 one shared weapon only, AD03 one hero only, and AD01 once per run without achievements', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-23T04:00:00Z'));
    const rt = getMetaRuntime();
    const b1 = await boot(); const a1 = adApp(b1); openAdFlowRuntime(a1, 'AD02', 'W03', '提前解锁武器'); expect(a1.adFlow?.state).toBe('confirm'); await confirmAdFlowRuntime(a1); await flushFlow(900);
    let s = b1.getSnapshot(); expect(a1.adFlow?.state).toBe('success'); expect(s.unlockedWeaponIds).toContain('W03'); expect(s.ad.grants.weapons).toEqual(['W03']); expect(s.ad.grants.heroes).toEqual([]); expect(s.unlockedPassiveIds).not.toContain('P03'); expect(s.gold).toBe(0); expect(s.achievements).toEqual({}); expect(s.ad.dailySuccessCount).toBe(0);
    expect(rt.adOffer(s, 'AD02', 'W03').eligible).toBe(false); expect(rt.adOffer(s, 'AD02', 'P03').eligible).toBe(false);
    vi.setSystemTime(Date.now() + 1000); a1.adFlow = null;
    const b2 = await boot(); const a2 = adApp(b2); openAdFlowRuntime(a2, 'AD03', 'C02', '提前获得英雄'); expect(a2.adFlow?.state).toBe('confirm'); await confirmAdFlowRuntime(a2); await flushFlow(900);
    s = b2.getSnapshot(); expect(a2.adFlow?.state).toBe('success'); expect(s.ownedHeroIds).toContain('C02'); expect(s.ad.grants.heroes).toEqual(['C02']); expect(s.gold).toBe(0); expect(s.achievements).toEqual({}); expect(s.ad.dailySuccessCount).toBe(0);
    expect(rt.adOffer(s, 'AD03', 'C02').eligible).toBe(false); expect(rt.adOffer(s, 'AD03', 'C01').eligible).toBe(false);
    vi.setSystemTime(Date.now() + 1000); a2.adFlow = null;
    const b3 = await boot(); const a3 = adApp(b3); openAdFlowRuntime(a3, 'AD01', 'run-ad-1', '复活'); expect(a3.adFlow?.state).toBe('confirm'); await confirmAdFlowRuntime(a3); await flushFlow(900);
    s = b3.getSnapshot(); const receiptKeys = Object.keys(s.ad.receipts); expect(receiptKeys.length).toBe(1); expect(s.ad.receipts[receiptKeys[0]].reward).toEqual({ revive: true }); expect(s.gold).toBe(0); expect(s.achievements).toEqual({}); expect(s.ad.dailySuccessCount).toBe(0);
    a3.adFlow = null; appToastAndBlock: { openAdFlowRuntime(a3, 'AD01', 'run-ad-1', '复活'); expect(a3.adFlow).toBeNull(); }
    expect(rt.adOffer(s, 'AD01', 'run-ad-1').eligible).toBe(false); expect(rt.adOffer(s, 'AD01', 'run-ad-2').eligible).toBe(true);
  });
});
