/** core-meta own integration tests: all U01–U12, hero attributes, resources, account policy. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createEmptyAccountSnapshot, type AccountSnapshot } from '../../../cocos/time-survival/assets/scripts/core/account/types';
import { applyAccountCommands } from '../../../cocos/time-survival/assets/scripts/core/account/reducer';
import type { AccountCommand } from '../../../cocos/time-survival/assets/scripts/core/account/commands';
import {
  ATTR_KEYS, BASE_PLAYER_ATTRS, RESOURCE_KEYS, createMetaRuntime, getUpgradeDef, createInitialUpgradesState,
  buyUpgradeWithGold, refundUpgrade, setUpgradeEnabled, setUpgradeTierEnabled, getEffectiveUpgradeLevel,
  getUpgradeAttributeBonuses, upgradesStateFromAccount,
  type AttrMap,
} from '../../../cocos/time-survival/assets/scripts/core/meta/index';

function raw(name: string): unknown { return JSON.parse(readFileSync(resolve(process.cwd(), 'config', name + '.json'), 'utf8')) as unknown; }
const configs = { upgrades: raw('upgrades'), achievements: raw('achievements'), progression: raw('progression'), heroes: raw('heroes') };
const runtime = createMetaRuntime(configs);
const empty = (): AccountSnapshot => createEmptyAccountSnapshot();
const U_TABLE: Array<[string, number, number[]]> = [
  ['U01', 5, [30, 60, 90, 120, 150]], ['U02', 5, [40, 80, 120, 160, 200]],
  ['U03', 3, [80, 160, 240]], ['U04', 4, [50, 100, 150, 200]],
  ['U05', 5, [60, 120, 180, 240, 300]], ['U06', 4, [60, 120, 180, 240]],
  ['U07', 3, [40, 80, 120]], ['U08', 4, [70, 140, 210, 280]],
  ['U09', 3, [50, 100, 150]], ['U10', 3, [50, 100, 150]],
  ['U11', 1, [500]], ['U12', 5, [40, 80, 120, 160, 200]],
];
function sum(xs: readonly number[]): number { return xs.reduce((a, b) => a + b, 0); }
function expectAttrs(actual: AttrMap, expected: Partial<AttrMap>): void {
  for (const key of Object.keys(expected) as Array<keyof AttrMap>) expect(actual[key]).toBeCloseTo(expected[key] as number, 10);
}

describe('core-meta config, upgrades U01–U12 and progression integration', () => {
  it('loads all configs and derives the documented account policy', () => {
    expect(Object.keys(runtime.upgrades.byId).sort()).toEqual(U_TABLE.map(x => x[0]));
    expect(runtime.accountDefaults()).toEqual({
      starterHeroIds: ['C01'], starterWeaponIds: ['W01', 'W02', 'W10'], starterPassiveIds: ['P01', 'P02'],
      starterStageIds: ['S01'], starterTitleIds: [], starterCosmeticIds: [],
    });
    const policy = runtime.accountPolicy();
    expect(policy.ad04Gold).toBe(100); expect(policy.ad04DailyLimit).toBe(5);
    expect(runtime.isAdWeaponEligible('W03')).toBe(true); expect(runtime.isAdWeaponEligible('W08')).toBe(true);
    expect(runtime.isAdWeaponEligible('W01')).toBe(false); expect(runtime.isAdWeaponEligible('W09')).toBe(false);
    expect(runtime.isAdHeroEligible('C02')).toBe(true); expect(runtime.isAdHeroEligible('C06')).toBe(true);
    expect(runtime.isAdHeroEligible('C01')).toBe(false);
    expect(runtime.isHeroQualified(empty(), 'C01')).toBe(true);
    expect(runtime.isHeroQualified(empty(), 'C02')).toBe(false);
    expect(runtime.isHeroQualified(empty(), 'C03')).toBe(false);
    expect(runtime.isHeroQualified(empty(), 'C99')).toBe(false);
  });

  it('U01–U12: exact max level, sequential costs, max rejection and full refund', () => {
    for (const [id, max, costs] of U_TABLE) {
      const def = getUpgradeDef(runtime.upgrades, id);
      expect(def).toBeDefined(); if (!def) continue;
      expect(def.maxLevel).toBe(max); expect(def.costs).toEqual(costs);
      expect(def.refundable).toBe(true); expect(def.togglable).toBe(true);
      let state = createInitialUpgradesState(runtime.upgrades); let gold = 10000;
      for (let level = 1; level <= max; level += 1) {
        const bought = buyUpgradeWithGold(state, gold, runtime.upgrades, id);
        expect(bought.ok).toBe(true); if (!bought.ok) throw new Error(bought.message);
        expect(bought.level).toBe(level); expect(bought.cost).toBe(costs[level - 1]);
        state = bought.state; gold = bought.gold;
      }
      expect(gold).toBe(10000 - sum(costs));
      expect(buyUpgradeWithGold(state, gold, runtime.upgrades, id)).toMatchObject({ ok: false, error: 'ALREADY_MAX_LEVEL' });
      const active = getUpgradeAttributeBonuses(state, runtime.upgrades);
      expect(Object.keys(active).some(k => active[k as keyof typeof active] !== 0)).toBe(true);
      const off = setUpgradeEnabled(state, runtime.upgrades, id, false); expect(off.ok).toBe(true); if (!off.ok) throw new Error(off.message);
      const offBonuses = getUpgradeAttributeBonuses(off.state, runtime.upgrades);
      for (const key of ATTR_KEYS) expect(offBonuses[key] || 0).toBe(0);
      expect(getEffectiveUpgradeLevel(off.state, runtime.upgrades, id)).toBe(id === 'U12' ? 0 : 0);
      const on = setUpgradeEnabled(off.state, runtime.upgrades, id, true); expect(on.ok).toBe(true); if (!on.ok) throw new Error(on.message);
      expect(getUpgradeAttributeBonuses(on.state, runtime.upgrades)).toEqual(active);
      const refunded = refundUpgrade(on.state, runtime.upgrades, id); expect(refunded.ok).toBe(true); if (!refunded.ok) throw new Error(refunded.message);
      expect(refunded.refund).toBe(sum(costs)); expect(refunded.previousLevel).toBe(max);
      expect(refunded.state[id]).toMatchObject({ level: 0, enabled: false, tierEnabled: [] });
      for (let key of ATTR_KEYS) expect(getUpgradeAttributeBonuses(refunded.state, runtime.upgrades)[key] || 0).toBe(0);
    }
  });

  it('purchase fails at exact gold boundary and does not mutate; U12 per-tier toggles are free and affect only their tier', () => {
    let state = createInitialUpgradesState(runtime.upgrades);
    expect(buyUpgradeWithGold(state, 29, runtime.upgrades, 'U01')).toMatchObject({ ok: false, error: 'INSUFFICIENT_GOLD' });
    expect(state).toEqual(createInitialUpgradesState(runtime.upgrades));
    const first = buyUpgradeWithGold(state, 30, runtime.upgrades, 'U01'); expect(first.ok).toBe(true); if (!first.ok) throw new Error(first.message);
    expect(first.gold).toBe(0); state = first.state;
    for (let i = 0; i < 4; i += 1) { const r = buyUpgradeWithGold(state, 1000, runtime.upgrades, 'U12'); expect(r.ok).toBe(true); if (!r.ok) throw new Error(r.message); state = r.state; }
    expect(getEffectiveUpgradeLevel(state, runtime.upgrades, 'U12')).toBe(4);
    const tierOff = setUpgradeTierEnabled(state, runtime.upgrades, 'U12', 2, false); expect(tierOff.ok).toBe(true); if (!tierOff.ok) throw new Error(tierOff.message);
    expect(getEffectiveUpgradeLevel(tierOff.state, runtime.upgrades, 'U12')).toBe(3);
    expect(setUpgradeTierEnabled(tierOff.state, runtime.upgrades, 'U12', 5, false)).toMatchObject({ ok: false, error: 'TIER_NOT_PURCHASED' });
    const tierOn = setUpgradeTierEnabled(tierOff.state, runtime.upgrades, 'U12', 2, true); expect(tierOn.ok).toBe(true); if (!tierOn.ok) throw new Error(tierOn.message);
    expect(getEffectiveUpgradeLevel(tierOn.state, runtime.upgrades, 'U12')).toBe(4);
    expect(setUpgradeEnabled(state, runtime.upgrades, 'NO_SUCH', false)).toMatchObject({ ok: false, error: 'INVALID_ID' });
  });

  it('account purchases apply sequentially; toggling off is free, re-enabling restores, refund pays only actual paid gold', () => {
    const snapshot = empty(); snapshot.gold = 10000;
    const commands: AccountCommand[] = [];
    for (const [id, max, costs] of U_TABLE) for (let level = 1; level <= max; level += 1) commands.push({ type: 'PURCHASE_UPGRADE', upgradeId: id, level, cost: costs[level - 1] });
    const bought = applyAccountCommands(snapshot, commands, runtime.accountPolicy());
    expect(bought.ok).toBe(true); if (!bought.ok) throw new Error(bought.message);
    expect(bought.snapshot.gold).toBe(10000 - 6170);
    expect(upgradesStateFromAccount(bought.snapshot.upgrades, runtime.upgrades)).toEqual(upgradesStateFromAccount(bought.snapshot.upgrades, runtime.upgrades));
    expect(Object.keys(bought.snapshot.upgrades)).toHaveLength(12);
    const baseC01 = runtime.startingAttributesFor(empty(), 'C01');
    expectAttrs(baseC01, { ATTR_MAX_HP: 100, ATTR_RECOVERY: 0, ATTR_ARMOR: 0, ATTR_MOVE_SPEED: 100, ATTR_MIGHT: 100, ATTR_AREA: 100, ATTR_PROJECTILE_SPEED: 100, ATTR_DURATION: 100, ATTR_COOLDOWN: 100, ATTR_LUCK: 100, ATTR_XP_GAIN: 110, ATTR_GREED: 100, ATTR_CURSE: 100, ATTR_PICKUP_RADIUS: 160, ATTR_REVIVAL: 0, ATTR_AMOUNT: 0 });
    expectAttrs(runtime.startingAttributesFor(bought.snapshot, 'C01'), {
      ATTR_MAX_HP: 150, ATTR_RECOVERY: 1, ATTR_ARMOR: 3, ATTR_MOVE_SPEED: 112, ATTR_MIGHT: 125, ATTR_AREA: 120, ATTR_PROJECTILE_SPEED: 115,
      ATTR_DURATION: 100, ATTR_AMOUNT: 0, ATTR_COOLDOWN: 88, ATTR_LUCK: 115, ATTR_XP_GAIN: 125, ATTR_GREED: 115, ATTR_CURSE: 150, ATTR_PICKUP_RADIUS: 208, ATTR_REVIVAL: 1,
    });
    const off = applyAccountCommands(bought.snapshot, [{ type: 'SET_UPGRADE_ENABLED', upgradeId: 'U01', enabled: false }], runtime.accountPolicy());
    expect(off.ok).toBe(true); if (!off.ok) throw new Error(off.message);
    expect(off.snapshot.gold).toBe(3830); expect(runtime.startingAttributesFor(off.snapshot, 'C01').ATTR_MAX_HP).toBe(100);
    expect(runtime.startingAttributesFor(off.snapshot, 'C01').ATTR_ARMOR).toBe(3);
    const on = applyAccountCommands(off.snapshot, [{ type: 'SET_UPGRADE_ENABLED', upgradeId: 'U01', enabled: true }], runtime.accountPolicy());
    expect(on.ok).toBe(true); if (!on.ok) throw new Error(on.message);
    expect(on.snapshot.gold).toBe(3830); expect(runtime.startingAttributesFor(on.snapshot, 'C01').ATTR_MAX_HP).toBe(150);
    const tierOff = applyAccountCommands(bought.snapshot, [{ type: 'SET_UPGRADE_TIER_ENABLED', upgradeId: 'U12', tier: 3, enabled: false }], runtime.accountPolicy());
    expect(tierOff.ok).toBe(true); if (!tierOff.ok) throw new Error(tierOff.message);
    expect(tierOff.snapshot.gold).toBe(3830); expect(runtime.startingAttributesFor(tierOff.snapshot, 'C01').ATTR_CURSE).toBe(140);
    const refunded = applyAccountCommands(bought.snapshot, [{ type: 'REFUND_UPGRADE', upgradeId: 'U12' }], runtime.accountPolicy());
    expect(refunded.ok).toBe(true); if (!refunded.ok) throw new Error(refunded.message);
    expect(refunded.snapshot.gold).toBe(3830 + 600); expect(runtime.startingAttributesFor(refunded.snapshot, 'C01').ATTR_CURSE).toBe(100);
    expect(applyAccountCommands(refunded.snapshot, [{ type: 'SET_UPGRADE_ENABLED', upgradeId: 'U12', enabled: true }], runtime.accountPolicy())).toMatchObject({ ok: false, code: 'not_owned' });
    expectAttrs(runtime.startingAttributesFor(bought.snapshot, 'C04'), { ATTR_MAX_HP: 140, ATTR_ARMOR: 3, ATTR_MIGHT: 125, ATTR_REVIVAL: 1 });
    expect(() => runtime.startingAttributesFor(empty(), 'C99')).toThrow(RangeError);
  });

  it('resource caps start at zero and unlock from A09/A24 only, independently, capped at two, reset per run', () => {
    const none = runtime.runInitResources(empty());
    expect(none.resources).toEqual({ RES_REROLL: 0, RES_SKIP: 0, RES_BANISH: 0 });
    expect(none.resourceCaps).toEqual(none.resources); expect(none.resources).not.toBe(none.resourceCaps);
    const a09 = empty(); a09.achievements.A09 = { unlockedAt: 1 };
    expect(runtime.resourceCapsFor(a09)).toEqual({ RES_REROLL: 1, RES_SKIP: 1, RES_BANISH: 1 });
    const a24 = empty(); a24.achievements.A24 = { unlockedAt: 1 };
    expect(runtime.resourceCapsFor(a24)).toEqual({ RES_REROLL: 1, RES_SKIP: 1, RES_BANISH: 1 });
    const both = empty(); both.achievements.A09 = { unlockedAt: 1 }; both.achievements.A24 = { unlockedAt: 1 }; both.achievements.A36 = { unlockedAt: 1 };
    expect(runtime.resourceCapsFor(both)).toEqual({ RES_REROLL: 2, RES_SKIP: 2, RES_BANISH: 2 });
    const fresh = runtime.runInitResources(a09); fresh.resources.RES_REROLL = 0; fresh.resourceCaps.RES_SKIP = 0;
    expect(runtime.runInitResources(a09).resources).toEqual({ RES_REROLL: 1, RES_SKIP: 1, RES_BANISH: 1 });
    expect(RESOURCE_KEYS).toEqual(['RES_REROLL', 'RES_SKIP', 'RES_BANISH']);
    expect(BASE_PLAYER_ATTRS.ATTR_AMOUNT).toBe(0);
  });
});
