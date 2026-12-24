/** Cross-layer regression: account upgrades -> canonical MetaRuntime attributes -> actual core simulation. */
import { describe, it, expect } from 'vitest';
import { LocalAccountBackend } from '../../../cocos/time-survival/assets/scripts/app/localBackend';
import { MemoryStorage } from '../../../cocos/time-survival/assets/scripts/platform/storage';
import { GAME_DATA } from '../../../cocos/time-survival/assets/scripts/data/gameData';
import { getMetaRuntime } from '../../../cocos/time-survival/assets/scripts/app/metaAuthority';
import { prepareRunFor } from '../../../cocos/time-survival/assets/scripts/app/flows';

async function boot(): Promise<LocalAccountBackend> {
  const backend = new LocalAccountBackend({ storage: new MemoryStorage(), devMock: true });
  await backend.load();
  return backend;
}
function simSnapshot(backend: LocalAccountBackend, heroId: string): any {
  const heroCfg = (GAME_DATA.heroes as any).heroes.find((h: any) => h.id === heroId);
  const app: any = { backend, options: { seed: 12345 }, heroCfg: () => heroCfg, stageCfg: (id: string) => GAME_DATA.stages.stages.find((s: any) => s.id === id) };
  return prepareRunFor(app, 'S01', heroId).snapshot();
}
/** Compare every normalized run-start attribute against the simulation's own PlayerView. */
function actualAttributes(snap: any): Record<string, number> {
  const p = snap.player; const s = p.stats;
  return {
    ATTR_MAX_HP: p.maxHp, ATTR_RECOVERY: s.recovery, ATTR_ARMOR: s.armor, ATTR_MOVE_SPEED: s.movePct,
    ATTR_MIGHT: s.mightPct, ATTR_AREA: s.areaPct, ATTR_PROJECTILE_SPEED: s.projSpeedPct, ATTR_DURATION: s.durationPct,
    ATTR_AMOUNT: s.amount, ATTR_COOLDOWN: s.cooldownPct, ATTR_LUCK: s.luckPct, ATTR_XP_GAIN: s.xpGainPct,
    ATTR_GREED: s.greedPct, ATTR_CURSE: s.cursePct, ATTR_PICKUP_RADIUS: s.pickupRadius, ATTR_REVIVAL: s.revival,
  };
}
async function purchaseEveryUpgrade(backend: LocalAccountBackend): Promise<void> {
  const rt: any = getMetaRuntime();
  const defs: any[] = rt.upgrades.upgrades;
  let total = 0; for (const def of defs) for (const cost of def.costs) total += cost;
  expect((backend.submit([{ type: 'ADD_EARNED_GOLD', amount: total + 1000 }]) as any).ok).toBe(true);
  for (const def of defs) for (let level = 1; level <= def.maxLevel; level += 1) {
    const result: any = backend.submit([{ type: 'PURCHASE_UPGRADE', upgradeId: def.id, level, cost: def.costs[level - 1] }]);
    if (!result.ok) throw new Error(def.id + ' L' + level + ': ' + JSON.stringify(result));
  }
}

describe('canonical starting attributes across meta and simulation', () => {
  it('maps all 16 canonical values into every hero default simulation baseline and preserves hp/revival', async () => {
    const backend = await boot(); const rt = getMetaRuntime();
    for (const heroId of ['C01', 'C02', 'C03', 'C04', 'C05', 'C06']) {
      const canonical = rt.startingAttributesFor(backend.getSnapshot(), heroId);
      const snap = simSnapshot(backend, heroId);
      expect(actualAttributes(snap), heroId).toEqual(canonical);
      expect(snap.player.stats.pickupRadius, heroId).toBe(160);
      expect(snap.player.hp, heroId).toBe(snap.player.maxHp);
      expect(snap.player.revives, heroId).toBe(canonical.ATTR_REVIVAL);
    }
  });
  it('propagates all purchased U01–U12 bonuses from a persisted account into actual run-start stats', async () => {
    const backend = await boot(); const rt = getMetaRuntime();
    await purchaseEveryUpgrade(backend);
    for (const heroId of ['C01', 'C02', 'C03', 'C04', 'C05', 'C06']) {
      const canonical = rt.startingAttributesFor(backend.getSnapshot(), heroId);
      const snap = simSnapshot(backend, heroId);
      expect(actualAttributes(snap), heroId).toEqual(canonical);
      expect(snap.player.hp, heroId).toBe(snap.player.maxHp);
      expect(snap.player.revives, heroId).toBe(snap.player.stats.revival);
    }
    const c01 = simSnapshot(backend, 'C01'); const base = rt.startingAttributesFor((await boot()).getSnapshot(), 'C01');
    expect(c01.player.maxHp).toBeGreaterThan(base.ATTR_MAX_HP);
    expect(c01.player.stats.recovery).toBeGreaterThan(0);
    expect(c01.player.stats.armor).toBeGreaterThan(0);
    expect(c01.player.stats.movePct).toBeGreaterThan(base.ATTR_MOVE_SPEED);
    expect(c01.player.stats.mightPct).toBeGreaterThan(base.ATTR_MIGHT);
    expect(c01.player.stats.areaPct).toBeGreaterThan(base.ATTR_AREA);
    expect(c01.player.stats.projSpeedPct).toBeGreaterThan(base.ATTR_PROJECTILE_SPEED);
    expect(c01.player.stats.cooldownPct).toBeLessThan(base.ATTR_COOLDOWN);
    expect(c01.player.stats.luckPct).toBeGreaterThan(base.ATTR_LUCK);
    expect(c01.player.stats.greedPct).toBeGreaterThan(base.ATTR_GREED);
    expect(c01.player.stats.xpGainPct).toBeGreaterThan(base.ATTR_XP_GAIN);
    expect(c01.player.stats.cursePct).toBeGreaterThan(base.ATTR_CURSE);
    expect(c01.player.stats.pickupRadius).toBeGreaterThan(base.ATTR_PICKUP_RADIUS);
    expect(c01.player.stats.pickupRadius).toBe(208);
    expect(c01.player.stats.revival).toBe(1); expect(c01.player.revives).toBe(1);
  });
  it('reflects enabled state and per-tier U12 toggles in the real simulation baseline', async () => {
    const backend = await boot(); const rt = getMetaRuntime();
    await purchaseEveryUpgrade(backend);
    expect((backend.submit([{ type: 'SET_UPGRADE_ENABLED', upgradeId: 'U01', enabled: false }] as any) as any).ok).toBe(true);
    expect(simSnapshot(backend, 'C01').player.maxHp).toBe(100);
    expect((backend.submit([{ type: 'SET_UPGRADE_TIER_ENABLED', upgradeId: 'U12', tier: 2, enabled: false }] as any) as any).ok).toBe(true);
    const canonical = rt.startingAttributesFor(backend.getSnapshot(), 'C01');
    expect(canonical.ATTR_CURSE).toBe(140);
    expect(simSnapshot(backend, 'C01').player.stats.cursePct).toBe(canonical.ATTR_CURSE);
  });
});
