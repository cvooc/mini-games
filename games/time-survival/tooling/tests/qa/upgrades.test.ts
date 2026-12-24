/**
 * 独立 QA：永久强化（docs/02 §7.2、docs/07 §4/§5）。
 * 期望值直接来自权威表，不复用实现内部常量。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BASE_PLAYER_ATTRS,
  type AttrMap,
} from '../../../cocos/time-survival/assets/scripts/core/meta/types';
import {
  buyUpgrade,
  buyUpgradeWithGold,
  computeHeroStartingAttributes,
  createInitialUpgradesState,
  getCurseEffects,
  getEffectiveUpgradeLevel,
  getUpgradeNextCost,
  parseUpgradesConfig,
  refundUpgrade,
  setUpgradeEnabled,
  setUpgradeTierEnabled,
  type UpgradesConfig,
  type UpgradesState,
} from '../../../cocos/time-survival/assets/scripts/core/meta/upgrades';

const projectRoot = resolve(__dirname, '../../..');
const rawConfig = JSON.parse(readFileSync(resolve(projectRoot, 'config/upgrades.json'), 'utf8'));

// 仅给 effect_per_level 的 value_per_level 补上模块当前读取的 value 别名，用来把
// 『解析契约缺陷』与『数值语义缺陷』分开定位；不改 levels 的累计值。
function parseWithValueAlias(): UpgradesConfig {
  const raw = JSON.parse(JSON.stringify(rawConfig));
  for (const u of raw.upgrades) {
    for (const e of u.effect_per_level ?? []) if (e.value === undefined) e.value = e.value_per_level;
  }
  return parseUpgradesConfig(raw);
}

const EXPECTED_MAX_LEVELS: Record<string, number> = {
  U01: 5, U02: 5, U03: 3, U04: 4, U05: 5, U06: 4,
  U07: 3, U08: 4, U09: 3, U10: 3, U11: 1, U12: 5,
};
const EXPECTED_BASE_COSTS: Record<string, number> = {
  U01: 30, U02: 40, U03: 80, U04: 50, U05: 60, U06: 60,
  U07: 40, U08: 70, U09: 50, U10: 50, U11: 500, U12: 40,
};
const EXPECTED_TOTALS: Record<string, number> = {
  U01: 450, U02: 600, U03: 480, U04: 500, U05: 900, U06: 600,
  U07: 240, U08: 700, U09: 300, U10: 300, U11: 500, U12: 600,
};

function maxedState(config: UpgradesConfig, id: string): UpgradesState {
  let state = createInitialUpgradesState(config);
  const max = EXPECTED_MAX_LEVELS[id];
  for (let i = 0; i < max; i += 1) {
    const res = buyUpgrade(state, config, id);
    if (!res.ok) throw new Error('buy failed: ' + JSON.stringify(res));
    state = res.state;
  }
  return state;
}

describe('upgrades.json 解析契约（docs/02 §7.2）', () => {
  it('实际 config/upgrades.json 可被 parseUpgradesConfig 解析为 12 项', () => {
    const config = parseUpgradesConfig(rawConfig);
    expect(config.upgrades).toHaveLength(12);
    expect(config.upgrades.map((u) => u.id)).toEqual(Object.keys(EXPECTED_MAX_LEVELS));
  });

  it('解析后的等级、基础价格、总价与 02 §7.2 表一致，合计 6170', () => {
    const config = parseWithValueAlias();
    let grand = 0;
    for (const u of config.upgrades) {
      expect(u.maxLevel, u.id + ' max_level').toBe(EXPECTED_MAX_LEVELS[u.id]);
      expect(u.costs[0], u.id + ' base price').toBe(EXPECTED_BASE_COSTS[u.id]);
      expect(u.costs, u.id + ' 每级价格=基础价×等级').toEqual(
        Array.from({ length: u.maxLevel }, (_, i) => EXPECTED_BASE_COSTS[u.id] * (i + 1)),
      );
      expect(u.totalCost, u.id + ' total_cost').toBe(EXPECTED_TOTALS[u.id]);
      grand += u.totalCost;
    }
    expect(grand).toBe(6170);
  });

  it('只有 U12 逐级可关闭；全项可退款、可开关', () => {
    const config = parseWithValueAlias();
    for (const u of config.upgrades) {
      expect(u.perTierToggle, u.id + ' perTierToggle').toBe(u.id === 'U12');
      expect(u.refundable, u.id + ' refundable').toBe(true);
      expect(u.togglable, u.id + ' togglable').toBe(true);
    }
  });

  it('拒绝不合法的价格表（非等差/长度不符）', () => {
    const bad = JSON.parse(JSON.stringify(rawConfig));
    bad.upgrades[0].costs[1] = 61;
    expect(() => parseUpgradesConfig(bad)).toThrow(/costs\[1\]/);
  });
});

describe('购买 / 退款 / 开关（docs/02 §7.2、docs/07 §4）', () => {
  const config = parseWithValueAlias();

  it('U01 连续购买依次扣 30/60/90/120/150 金币', () => {
    let state = createInitialUpgradesState(config);
    let gold = 450;
    const paid: number[] = [];
    for (let level = 1; level <= 5; level += 1) {
      const expectedCost = 30 * level;
      expect(getUpgradeNextCost(state, config, 'U01')).toBe(expectedCost);
      const res = buyUpgradeWithGold(state, gold, config, 'U01');
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.cost).toBe(expectedCost);
      expect(res.level).toBe(level);
      gold = res.gold;
      state = res.state;
      paid.push(res.cost);
    }
    expect(paid).toEqual([30, 60, 90, 120, 150]);
    expect(gold).toBe(0);
    expect(getUpgradeNextCost(state, config, 'U01')).toBeNull();
    const maxed = buyUpgrade(state, config, 'U01');
    expect(maxed.ok).toBe(false);
    if (!maxed.ok) expect(maxed.error).toBe('ALREADY_MAX_LEVEL');
  });

  it('金币不足不升级、不改变状态', () => {
    const state = createInitialUpgradesState(config);
    const res = buyUpgradeWithGold(state, 29, config, 'U01');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toBe('INSUFFICIENT_GOLD');
    expect(state.U01.level).toBe(0);
  });

  it('U01 5 级退款 100%（450）且等级归零、启用态清除', () => {
    const state = maxedState(config, 'U01');
    const res = refundUpgrade(state, config, 'U01');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.refund).toBe(450);
    expect(res.previousLevel).toBe(5);
    expect(res.state.U01).toEqual({ level: 0, enabled: false, tierEnabled: [] });
  });

  it('未购买的退款是 0 的幂等成功，不产生金币', () => {
    const state = createInitialUpgradesState(config);
    const res = refundUpgrade(state, config, 'U02');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.refund).toBe(0);
      expect(res.previousLevel).toBe(0);
    }
  });

  it('购买可逐项关闭再启用，关闭不清等级', () => {
    let state = maxedState(config, 'U03');
    expect(getEffectiveUpgradeLevel(state, config, 'U03')).toBe(3);
    const off = setUpgradeEnabled(state, config, 'U03', false);
    expect(off.ok).toBe(true);
    if (!off.ok) return;
    state = off.state;
    expect(state.U03.level).toBe(3);
    expect(state.U03.enabled).toBe(false);
    expect(getEffectiveUpgradeLevel(state, config, 'U03')).toBe(0);
    const on = setUpgradeEnabled(state, config, 'U03', true);
    expect(on.ok).toBe(true);
    if (!on.ok) return;
    expect(getEffectiveUpgradeLevel(on.state, config, 'U03')).toBe(3);
  });

  it('U12 可单独关闭某一级；未购买等级不可切换', () => {
    let state = maxedState(config, 'U12');
    for (let tier = 1; tier <= 5; tier += 1) {
      const r = setUpgradeTierEnabled(state, config, 'U12', tier, false);
      expect(r.ok).toBe(true);
      if (r.ok) state = r.state;
    }
    expect(state.U12.level).toBe(5);
    expect(state.U12.tierEnabled).toEqual([false, false, false, false, false]);
    expect(getEffectiveUpgradeLevel(state, config, 'U12')).toBe(0);
    const notBought = setUpgradeTierEnabled(createInitialUpgradesState(config), config, 'U12', 1, false);
    expect(notBought.ok).toBe(false);
    if (!notBought.ok) expect(notBought.error).toBe('TIER_NOT_PURCHASED');
    const nonTier = setUpgradeTierEnabled(maxedState(config, 'U09'), config, 'U09', 1, false);
    expect(nonTier.ok).toBe(false);
    if (!nonTier.ok) expect(nonTier.error).toBe('NOT_ELIGIBLE');
  });
});

describe('永久强化数值进入属性快照（docs/02 §7.2）', () => {
  const config = parseWithValueAlias();

  const CASES: Array<{ id: string; attr: keyof AttrMap; expected: number; label: string }> = [
    { id: 'U01', attr: 'ATTR_MAX_HP', expected: 150, label: '满级生命上限 100+50' },
    { id: 'U02', attr: 'ATTR_RECOVERY', expected: 1, label: '满级回复 +1.0/s' },
    { id: 'U03', attr: 'ATTR_ARMOR', expected: 3, label: '满级护甲 +3' },
    { id: 'U04', attr: 'ATTR_MOVE_SPEED', expected: 112, label: '满级移速 +12%' },
    { id: 'U05', attr: 'ATTR_MIGHT', expected: 125, label: '满级威力 +25%' },
    { id: 'U06', attr: 'ATTR_AREA', expected: 120, label: '满级范围 +20%' },
    { id: 'U07', attr: 'ATTR_PROJECTILE_SPEED', expected: 115, label: '满级弹速 +15%' },
    { id: 'U08', attr: 'ATTR_COOLDOWN', expected: 88, label: '满级冷却缩减 12%' },
    { id: 'U09', attr: 'ATTR_LUCK', expected: 115, label: '满级幸运 +15%' },
    { id: 'U10', attr: 'ATTR_XP_GAIN', expected: 115, label: '满级经验 +15%' },
    { id: 'U11', attr: 'ATTR_REVIVAL', expected: 1, label: '满级复活次数 +1' },
    { id: 'U12', attr: 'ATTR_CURSE', expected: 150, label: '满级诅咒 100→150' },
  ];

  for (const c of CASES) {
    it(c.id + ' ' + c.label, () => {
      const state = maxedState(config, c.id);
      const attrs = computeHeroStartingAttributes(BASE_PLAYER_ATTRS, state, config);
      expect(attrs[c.attr]).toBeCloseTo(c.expected, 9);
    });
  }

  it('U09 满级同时给幸运+15 与拾取范围 160→208px（每级+10%基础值）', () => {
    const state = maxedState(config, 'U09');
    const attrs = computeHeroStartingAttributes(BASE_PLAYER_ATTRS, state, config);
    expect(attrs.ATTR_LUCK).toBeCloseTo(115, 9);
    expect(attrs.ATTR_PICKUP_RADIUS).toBeCloseTo(208, 9);
  });

  it('U10 满级同时给经验+15% 与金币+15%', () => {
    const state = maxedState(config, 'U10');
    const attrs = computeHeroStartingAttributes(BASE_PLAYER_ATTRS, state, config);
    expect(attrs.ATTR_XP_GAIN).toBeCloseTo(115, 9);
    expect(attrs.ATTR_GREED).toBeCloseTo(115, 9);
  });

  it('U12 关闭第 5 级后只保留前 4 级的 +40% 诅咒（140），不是累计表相加', () => {
    let state = maxedState(config, 'U12');
    const toggle = setUpgradeTierEnabled(state, config, 'U12', 5, false);
    expect(toggle.ok).toBe(true);
    if (toggle.ok) state = toggle.state;
    const attrs = computeHeroStartingAttributes(BASE_PLAYER_ATTRS, state, config);
    expect(attrs.ATTR_CURSE).toBeCloseTo(140, 9);
  });

  it('永久强化总加成叠加在英雄基础之上，并受 02 §1.2 上限裁剪（如诅咒≤150、冷却≥40）', () => {
    const state = maxedState(config, 'U12');
    const heroBase: AttrMap = { ...BASE_PLAYER_ATTRS, ATTR_CURSE: 130 };
    const attrs = computeHeroStartingAttributes(heroBase, state, config);
    expect(attrs.ATTR_CURSE).toBe(150);
  });
});

describe('诅咒倍率换算（docs/02 §1.2/§2.4）', () => {
  it('每 +10% 诅咒：敌人 HP/刷新 +10%、移速 +5%、玩家经验/金币 +10%', () => {
    expect(getCurseEffects(100)).toMatchObject({
      curse: 100, steps: 0,
      enemyHpMultiplier: 1, enemySpawnMultiplier: 1, enemyMoveMultiplier: 1,
      playerXpMultiplier: 1, playerGoldMultiplier: 1,
    });
    const c = getCurseEffects(130);
    expect(c.steps).toBe(3);
    expect(c.enemyHpMultiplier).toBeCloseTo(1.3, 9);
    expect(c.enemySpawnMultiplier).toBeCloseTo(1.3, 9);
    expect(c.enemyMoveMultiplier).toBeCloseTo(1.15, 9);
    expect(c.playerXpMultiplier).toBeCloseTo(1.3, 9);
    expect(c.playerGoldMultiplier).toBeCloseTo(1.3, 9);
  });

  it('低于 100 视为 100、高于 150 截到 150、非有限值视为 100', () => {
    expect(getCurseEffects(80)).toMatchObject({ curse: 100, steps: 0, enemyHpMultiplier: 1 });
    expect(getCurseEffects(190)).toMatchObject({ curse: 150, steps: 5, enemyHpMultiplier: 1.5 });
    expect(getCurseEffects(Number.NaN)).toMatchObject({ curse: 100, steps: 0, playerGoldMultiplier: 1 });
  });
});
