/**
 * 独立 QA：成就纯函数（docs/08、docs/02、docs/13）。
 * 条件、边界和奖励直接依据 08；不调用实现内部常量推导期望。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyAchievementEvent, collectAchievementUnlocks, createRunAchievementState, evaluateAchievements,
  getPublicAchievementView, getVisibleNextGoalAchievements, listPublicAchievementViews,
  parseAchievementsConfig, toAchievementUnlock, toRewardBundle, type AchievementEvent,
  type RunAchievementState,
} from '../../../cocos/time-survival/assets/scripts/core/meta/achievements';
import { createEmptyAccountSnapshot } from '../../../cocos/time-survival/assets/scripts/core/account/types';

const raw = JSON.parse(readFileSync(resolve(process.cwd(), 'config/achievements.json'), 'utf8'));
const config = parseAchievementsConfig(raw);
const account = () => createEmptyAccountSnapshot();
function step(s: RunAchievementState, event: AchievementEvent, at = account()) {
  return applyAchievementEvent(s, event, { account: at }, config);
}
function expectNew(s: RunAchievementState, event: AchievementEvent, ids: string[]) {
  const out = step(s, event);
  expect(out.newlyUnlockedIds.filter(id => !['A36'].includes(id))).toEqual(ids);
  return out;
}
function withUnlocked(s: RunAchievementState, ids: string[]): RunAchievementState { s.unlockedIds.push(...ids); return s; }
function strip36(ids: string[]) { return ids.filter(id => id !== 'A36'); }

describe('成就配置契约（36 项、奖励与隐藏规则）', () => {
  it('配置解析为 A01–A36 共 36 项、5 类别，仅 A30 解锁前隐藏', () => {
    expect(config.achievements).toHaveLength(36);
    expect(config.achievements.map(a => a.id)).toEqual(Array.from({ length: 36 }, (_, i) => 'A' + String(i + 1).padStart(2, '0')));
    expect(new Set(config.achievements.map(a => a.categoryId)).size).toBe(5);
    expect(config.achievements.filter(a => a.hiddenBeforeUnlock).map(a => a.id)).toEqual(['A30']);
    expect(config.hiddenPolicy.hiddenIds).toEqual(['A30']);
    for (const a of config.achievements) { expect(a.reward.title).toBe(true); expect(a.reward.numericGold).toBe(0); expect(a.reward.numericAttributes).toEqual({}); }
  });
  it('解锁奖励与原成就表一致：关卡 S02/S03、共享武器/被动、英雄资格、外观 COS01', () => {
    const unlocks: Record<string, { stages: string[]; weapons: string[]; passives: string[]; heroes: string[] }> = { A01: { stages: ['S02'], weapons: [], passives: [], heroes: [] }, A02: { stages: [], weapons: ['W03'], passives: ['P03'], heroes: [] }, A03: { stages: [], weapons: ['W04'], passives: ['P04'], heroes: [] }, A05: { stages: [], weapons: ['W05'], passives: ['P05'], heroes: [] }, A06: { stages: [], weapons: ['W06'], passives: ['P06'], heroes: [] }, A07: { stages: [], weapons: ['W07'], passives: ['P07'], heroes: [] }, A08: { stages: ['S03'], weapons: ['W08'], passives: ['P08'], heroes: [] }, A04: { stages: [], weapons: [], passives: [], heroes: ['C02'] }, A09: { stages: [], weapons: [], passives: [], heroes: ['C03'] }, A10: { stages: [], weapons: [], passives: [], heroes: ['C04'] }, A21: { stages: [], weapons: [], passives: [], heroes: ['C05'] }, A23: { stages: [], weapons: [], passives: [], heroes: ['C06'] } };
    for (const a of config.achievements) {
      const expected = unlocks[a.id] ?? { stages: [], weapons: [], passives: [], heroes: [] };
      expect({ stages: a.reward.unlocks.stages, weapons: a.reward.unlocks.sharedWeapons, passives: a.reward.unlocks.passives, heroes: a.reward.unlocks.heroEligibility }).toEqual(expected);
      expect(a.reward.appearance).toEqual(a.id === 'A36' ? ['COS01'] : []);
      const bonus = ['A09', 'A24'].includes(a.id) ? 1 : 0;
      expect(a.reward.resourceCapsBonus).toEqual({ RES_REROLL: bonus, RES_SKIP: bonus, RES_BANISH: bonus });
    }
  });
  it('RewardBundle 映射正确且不泄漏未授予字段；AchievementUnlock 带时间', () => {
    const a08 = config.byId.A08;
    expect(toRewardBundle(a08)).toEqual({ titleIds: ['A08'], stageIds: ['S03'], weaponIds: ['W08'], passiveIds: ['P08'] });
    expect(toAchievementUnlock(a08, 12345)).toEqual({ achievementId: 'A08', unlockedAt: 12345, rewards: { titleIds: ['A08'], stageIds: ['S03'], weaponIds: ['W08'], passiveIds: ['P08'] } });
    expect(toRewardBundle(config.byId.A36)).toEqual({ titleIds: ['A36'], cosmeticIds: ['COS01'] });
    expect(toRewardBundle(config.byId.A19)).toEqual({ titleIds: ['A19'] });
    expect(() => toAchievementUnlock(a08, -1)).toThrow();
    expect(() => toAchievementUnlock(a08, Number.NaN)).toThrow();
  });
  it('A30 锁定视图不暴露名称/条件/奖励，解锁后揭示；候选目标永不推荐隐藏成就或已解锁项', () => {
    const a30 = config.byId.A30;
    const locked = getPublicAchievementView(a30, false, config.hiddenPolicy);
    expect(locked).toMatchObject({ id: 'A30', unlocked: false, hidden: true });
    expect(locked.nameKey).toBeUndefined(); expect(locked.titleKey).toBeUndefined(); expect(locked.conditionText).toBeUndefined(); expect(locked.rewards).toBeUndefined();
    expect(JSON.stringify(locked)).not.toContain('MO04');
    expect(getPublicAchievementView(a30, true, config.hiddenPolicy)).toMatchObject({ id: 'A30', unlocked: true, hidden: false, nameKey: a30.nameKey, conditionText: a30.conditionText });
    const allLocked = listPublicAchievementViews(config, []);
    expect(allLocked.filter(v => v.hidden).map(v => v.id)).toEqual(['A30']);
    const next = getVisibleNextGoalAchievements(config, ['A01', 'A02']);
    expect(next).toHaveLength(33); expect(next.map(a => a.id)).not.toContain('A01'); expect(next.map(a => a.id)).not.toContain('A30');
    expect(getVisibleNextGoalAchievements(config, ['A30'])).toHaveLength(35);
    expect(listPublicAchievementViews(config, ['A30']).find(v => v.id === 'A30')).toMatchObject({ unlocked: true, hidden: false });
  });
});

describe('局内条件与事件（边界独立断言）', () => {
  it('A01/A08：需 cleared 且关卡匹配；S01→A01，S02→A08，S03→A24', () => {
    // 时间类成就 A04 也应在 600 秒达标；仅检查通关类没有被误触发
    const preClear = step(createRunAchievementState('S01'), { kind: 'time_reached', seconds: 600 });
    expect(preClear.newlyUnlockedIds).toEqual(['A04']);
    expect(preClear.newlyUnlockedIds).not.toContain('A01');
    expect(step(createRunAchievementState('S01'), { kind: 'run_cleared', hp: 100, maxHp: 100 }).newlyUnlockedIds).toContain('A01');
    const s2 = step(createRunAchievementState('S02'), { kind: 'run_cleared' });
    // A08 只要求 S02 通关；A01 限定 S01，故首次通关 S02 不应补发 A01。
    expect(s2.newlyUnlockedIds).toEqual(expect.arrayContaining(['A08', 'A11', 'A20']));
    expect(s2.newlyUnlockedIds).not.toContain('A01');
    const s3 = step(s2.state, { kind: 'run_cleared', stageId: 'S03' });
    // S03 整局从未触发 MO03 且通关，A29 也同时满足；A24 为 S03 首通奖励。
    expect(strip36(s3.newlyUnlockedIds)).toEqual(['A24', 'A29']);
  });
  it('A04/A05 时间：479.9 不达，480 达标；A05 仅 S02；A04 不限关卡', () => {
    const pre = step(createRunAchievementState('S03'), { kind: 'time_reached', seconds: 479.9 });
    expect(pre.newlyUnlockedIds).toEqual([]);
    expect(strip36(step(createRunAchievementState('S03'), { kind: 'time_reached', seconds: 480 }).newlyUnlockedIds)).toEqual(['A04']);
    expect(strip36(step(createRunAchievementState('S02'), { kind: 'time_reached', seconds: 480 }).newlyUnlockedIds)).toEqual(['A04', 'A05']);
    expect(strip36(step(createRunAchievementState('S01'), { kind: 'time_reached', seconds: 480 }).newlyUnlockedIds)).toEqual(['A04']);
    const later = step(pre.state, { kind: 'time_reached', seconds: 120 });
    expect(later.state.elapsedSeconds).toBe(479.9); expect(later.newlyUnlockedIds).toEqual([]);
  });
  it('A02/A06：只在 D 前击败指定关卡的统一 B01；D 后或旧首领 ID 不授予；A01 不要求首领', () => {
    expectNew(createRunAchievementState('S01'), { kind: 'boss_defeated', stageId: 'S01', bossId: 'B01', beforeD: false }, []);
    expect(strip36(step(createRunAchievementState('S01'), { kind: 'boss_defeated', stageId: 'S01', bossId: 'B01', beforeD: true }).newlyUnlockedIds)).toEqual(['A02', 'A14']);
    expect(strip36(step(createRunAchievementState('S02'), { kind: 'boss_defeated', stageId: 'S02', bossId: 'B01', beforeD: true }).newlyUnlockedIds)).toEqual(['A06', 'A15']);
    expect(step(createRunAchievementState('S02'), { kind: 'boss_defeated', stageId: 'S02', bossId: 'B02', beforeD: true }).newlyUnlockedIds).toEqual([]);
    // 到 D 但未击杀首领仍通关：仅发结算/通关类成就，A02 不授予
    const noBoss = step(createRunAchievementState('S01'), { kind: 'run_cleared', hp: 100, maxHp: 100 });
    expect(noBoss.newlyUnlockedIds).toContain('A01'); expect(noBoss.newlyUnlockedIds).not.toContain('A02');
  });
  it('A14/A15/A16：首领前击败且未使用 ATTR_REVIVAL/AD01 这两个排除来源；其他复活来源不阻断，且不撤销 A02', () => {
    const clean = step(createRunAchievementState('S01'), { kind: 'boss_defeated', stageId: 'S01', bossId: 'B01', beforeD: true });
    expect(strip36(clean.newlyUnlockedIds)).toEqual(['A02', 'A14']);
    for (const revived of ['ATTR_REVIVAL', 'AD01', 'other_source']) {
      const s = step(createRunAchievementState('S01'), { kind: 'revived', source: revived });
      const out = step(s.state, { kind: 'boss_defeated', stageId: 'S01', bossId: 'B01', beforeD: true });
      expect(out.newlyUnlockedIds).toContain('A02');
      if (revived === 'other_source') expect(out.newlyUnlockedIds).toContain('A14');
      else expect(out.newlyUnlockedIds).not.toContain('A14');
    }
    expect(strip36(step(createRunAchievementState('S02'), { kind: 'boss_defeated', stageId: 'S02', bossId: 'B01', beforeD: true }).newlyUnlockedIds)).toEqual(['A06', 'A15']);
    expect(strip36(step(createRunAchievementState('S03'), { kind: 'boss_defeated', stageId: 'S03', bossId: 'B01', beforeD: true }).newlyUnlockedIds)).toEqual(['A16']);
    const late = step(createRunAchievementState('S03'), { kind: 'boss_defeated', stageId: 'S03', bossId: 'B01', beforeD: false });
    expect(late.newlyUnlockedIds).toEqual([]);
  });
  it('A03/A09 进化数按不同基础武器去重；同一把重复上报只算一次', () => {
    const one = step(createRunAchievementState('S01'), { kind: 'weapon_evolved', weaponId: 'WE01', baseWeaponId: 'W01' });
    // 到达 L6 本身也满足 A21（单把基础 L6）；A03 为首个进化。
    expect(strip36(one.newlyUnlockedIds)).toEqual(['A03', 'A21']); expect(one.state.baseWeaponLevels.W01).toBe(6);
    const again = step(one.state, { kind: 'weapon_evolved', weaponId: 'WE01', baseWeaponId: 'W01' });
    expect(again.state.evolvedBaseWeapons).toEqual(['W01']); expect(again.newlyUnlockedIds).toEqual([]);
    const two = step(one.state, { kind: 'weapon_evolved', weaponId: 'WE03', baseWeaponId: 'W03' });
    expect(strip36(two.newlyUnlockedIds)).toEqual(['A09']); expect(two.state.evolvedBaseWeapons).toEqual(['W01', 'W03']);
    const implicitBase = step(createRunAchievementState('S01'), { kind: 'weapon_evolved', weaponId: 'WE02' });
    expect(implicitBase.state.evolvedBaseWeapons).toEqual(['WE02']);
  });
  it('A10 五把不同武器同时持有；四把不够；A23 仅进化形态计数，三把不同进化', () => {
    const base = createRunAchievementState('S01');
    const four = step(base, { kind: 'loadout_changed', weapons: ['W01', 'W02', 'W03', 'W04'].map(id => ({ weaponId: id, form: 'base', level: 1 })), passives: [] });
    expect(four.newlyUnlockedIds).toEqual([]);
    const five = step(base, { kind: 'loadout_changed', weapons: [['W01', 'base'], ['W02', 'base'], ['W03', 'base'], ['WE04', 'evolved'], ['W10', 'base']].map(([weaponId, form]) => ({ weaponId, form, level: 1 })), passives: [] });
    expect(strip36(five.newlyUnlockedIds)).toEqual(['A10']);
    const twoEvolved = step(base, { kind: 'loadout_changed', weapons: [['WE01', 'evolved'], ['WE02', 'evolved'], ['W03', 'base'], ['W04', 'base'], ['W05', 'base']].map(([weaponId, form]) => ({ weaponId, form, level: 1 })), passives: [] });
    expect(twoEvolved.newlyUnlockedIds).not.toContain('A23');
    const threeEvolved = step(base, { kind: 'loadout_changed', weapons: [['WE01', 'evolved'], ['WE02', 'evolved'], ['WE03', 'evolved'], ['W04', 'base'], ['W05', 'base']].map(([weaponId, form]) => ({ weaponId, form, level: 1 })), passives: [] });
    expect(strip36(threeEvolved.newlyUnlockedIds)).toEqual(expect.arrayContaining(['A10', 'A23']));
  });
  it('A21 单把基础 L6；A25 三把不同基础 L6；累计跨升级记住离开装备栏的武器', () => {
    const s0 = createRunAchievementState('S01');
    const a = step(s0, { kind: 'loadout_changed', weapons: [{ weaponId: 'W01', form: 'base', level: 5 }], passives: [] });
    expect(a.newlyUnlockedIds).toEqual([]);
    const b = step(a.state, { kind: 'loadout_changed', weapons: [{ weaponId: 'W01', form: 'base', level: 6 }], passives: [] });
    expect(strip36(b.newlyUnlockedIds)).toEqual(expect.arrayContaining(['A21'])); expect(b.newlyUnlockedIds).not.toContain('A25');
    const c = step(b.state, { kind: 'loadout_changed', weapons: [{ weaponId: 'W01', form: 'base', level: 1 }], passives: [] });
    expect(c.state.baseWeaponLevels.W01).toBe(6); expect(c.newlyUnlockedIds).toEqual([]);
    const d = step(c.state, { kind: 'loadout_changed', weapons: [{ weaponId: 'W02', form: 'base', level: 6 }], passives: [] });
    expect(d.newlyUnlockedIds).toEqual([]);
    const e = step(d.state, { kind: 'loadout_changed', weapons: [{ weaponId: 'W03', form: 'base', level: 6 }], passives: [] });
    expect(strip36(e.newlyUnlockedIds)).toEqual(['A25']);
    // 进化事件自动记录基础 L6，仅需再两把不同基础即可 A25
    const ev = step(s0, { kind: 'weapon_evolved', weaponId: 'WE01', baseWeaponId: 'W01' });
    const ev2 = step(step(ev.state, { kind: 'loadout_changed', weapons: [{ weaponId: 'W02', form: 'base', level: 6 }], passives: [] }).state, { kind: 'loadout_changed', weapons: [{ weaponId: 'W03', form: 'base', level: 6 }], passives: [] });
    expect(ev2.newlyUnlockedIds).toContain('A25');
  });
  it('A18/A22：同时持不同满级 L4 被动 3 个→A18、4 个→A18+A22；通用与 SI 专属均可，低一级或重复不凑数', () => {
    const s0 = createRunAchievementState('S01');
    const low = step(s0, { kind: 'loadout_changed', weapons: [], passives: [{ passiveId: 'P01', level: 4 }, { passiveId: 'P02', level: 4 }, { passiveId: 'P03', level: 4 }, { passiveId: 'P04', level: 3 }] });
    // docs/08（2026-12-24 A18 重定义）：3 个不同 L4 先满足 A18；P04 只有 L3，尚不满足要求 4 个的 A22。
    expect(strip36(low.newlyUnlockedIds)).toEqual(['A18']);
    const dup = step(s0, { kind: 'loadout_changed', weapons: [], passives: [{ passiveId: 'P01', level: 4 }, { passiveId: 'P01', level: 4 }, { passiveId: 'P02', level: 4 }, { passiveId: 'P03', level: 4 }] });
    // 按 passiveId 去重：重复的 P01 不凑数，仍为 3 个不同 L4，因此只开 A18、不达 A22。
    expect(strip36(dup.newlyUnlockedIds)).toEqual(['A18']);
    const max = step(s0, { kind: 'loadout_changed', weapons: [], passives: [{ passiveId: 'P01', level: 4 }, { passiveId: 'P02', level: 4 }, { passiveId: 'P03', level: 4 }, { passiveId: 'SI01', level: 4 }] });
    expect(strip36(max.newlyUnlockedIds).sort()).toEqual(['A18', 'A22']);
  });
  it('A12 复活后最终通关：仅复活未通关不授予；仅通关不授予；顺序无关；A11 无伤通关受来源限制', () => {
    const revive = step(createRunAchievementState('S01'), { kind: 'revived', source: 'AD01' });
    expect(revive.newlyUnlockedIds).toEqual([]);
    const both = step(revive.state, { kind: 'run_cleared', hp: 50, maxHp: 100 });
    expect(strip36(both.newlyUnlockedIds)).toEqual(expect.arrayContaining(['A01', 'A12']));
    // 复活不等于承受可计伤害；AD01 复活且未受伤仍可满足 A11 的无伤条件（08 的违规来源不含复活）。
    expect(both.newlyUnlockedIds).toContain('A11');
    const rev = step(createRunAchievementState('S01'), { kind: 'revived', source: 'ATTR_REVIVAL' });
    expect(strip36(step(rev.state, { kind: 'run_cleared', hp: 50, maxHp: 100 }).newlyUnlockedIds)).toEqual(expect.arrayContaining(['A01', 'A12']));
    const clean = step(createRunAchievementState('S01'), { kind: 'run_cleared', hp: 90, maxHp: 100 });
    expect(clean.newlyUnlockedIds).toContain('A11'); expect(clean.newlyUnlockedIds).not.toContain('A12');
    const hit = step(createRunAchievementState('S01'), { kind: 'damage_taken', source: 'boss_attacks', hpBefore: 100, hpAfter: 80 });
    expect(strip36(step(hit.state, { kind: 'run_cleared', hp: 80, maxHp: 100 }).newlyUnlockedIds)).not.toContain('A11');
  });
  it('A11 减少伤害不记违规、自然回复不记违规；A13 血量分界 10% 精确', () => {
    const base = createRunAchievementState('S01');
    const reduced = step(base, { kind: 'damage_taken', source: 'enemy_damage', hpBefore: 100, hpAfter: 100, hpDecreased: false });
    expect(reduced.state.damageDecreasedSources).toEqual({});
    const healed = step(base, { kind: 'damage_taken', source: 'enemy_damage', hpBefore: 80, hpAfter: 90 });
    expect(healed.state.damageDecreasedSources).toEqual({});
    expect(strip36(step(reduced.state, { kind: 'run_cleared', hp: 100, maxHp: 100 }).newlyUnlockedIds)).toEqual(['A01', 'A11', 'A20']);
    expect(strip36(step(base, { kind: 'run_cleared', hp: 10, maxHp: 100 }).newlyUnlockedIds)).toEqual(['A01', 'A11', 'A13', 'A20']);
    expect(step(base, { kind: 'run_cleared', hp: 10.01, maxHp: 100 }).newlyUnlockedIds).not.toContain('A13');
    expect(step(base, { kind: 'run_cleared', hp: 100, maxHp: 100 }).newlyUnlockedIds).not.toContain('A13');
    expect(step(createRunAchievementState('S01'), { kind: 'run_cleared', hp: 0, maxHp: 100, stageId: 'S01' }).newlyUnlockedIds).toContain('A13');
  });
  it('A07 仅计 EL01；普通击杀和停用精英不计，同一局第 3 名 EL01 才解锁', () => {
    let s = createRunAchievementState('S01');
    s = step(s, { kind: 'enemy_killed', enemyId: 'EL01' }).state;
    s = step(s, { kind: 'enemy_killed', enemyId: 'EL02' }).state;
    const withNormal = step(s, { kind: 'enemy_killed', enemyId: 'E03' });
    expect(withNormal.newlyUnlockedIds).not.toContain('A07');
    const secondElite = step(withNormal.state, { kind: 'enemy_killed', enemyId: 'EL01' });
    expect(secondElite.newlyUnlockedIds).not.toContain('A07');
    const done = step(secondElite.state, { kind: 'enemy_killed', enemyId: 'EL01' });
    expect(done.state.kills).toBe(5); expect(done.state.eliteKills.EL01).toBe(3); expect(done.state.eliteKills.EL02).toBe(1);
    expect(strip36(done.newlyUnlockedIds)).toEqual(['A07']);
  });
  it('A19 击杀累计 999 只解锁 A27、1000 解锁 A19；普通击杀也计数', () => {
    const s = createRunAchievementState('S01'); s.kills = 999;
    const before = evaluateAchievements(s, { account: account() }, config);
    expect(strip36(before.newlyUnlockedIds)).toEqual(['A27']);
    const out = step(before.state, { kind: 'enemy_killed', enemyId: 'E01' });
    expect(out.state.kills).toBe(1000); expect(strip36(out.newlyUnlockedIds)).toEqual(['A19']);
  });
  it('A20 无宝箱通关：地面宝箱生成不计数允许；开过 CHEST01 或 CHEST02 不授予；未通关不授予', () => {
    const s = createRunAchievementState('S01');
    expect(strip36(step(s, { kind: 'run_cleared', hp: 50, maxHp: 100 }).newlyUnlockedIds)).toEqual(expect.arrayContaining(['A01', 'A20']));
    expect(strip36(step(createRunAchievementState('S02'), { kind: 'run_cleared' }).newlyUnlockedIds)).toContain('A20');
    for (const chestId of ['CHEST01', 'CHEST02']) {
      const opened = step(s, { kind: 'chest_opened', chestId });
      expect(opened.state.chestOpenCounts[chestId]).toBe(1);
      expect(step(opened.state, { kind: 'run_cleared', hp: 50, maxHp: 100 }).newlyUnlockedIds).not.toContain('A20');
    }
  });
  it('A17 同实例重复触发累计 5 次；A35 不同实例 3 个（同实例重复只算 1）', () => {
    let s = createRunAchievementState('S03');
    for (let i = 0; i < 4; i += 1) s = step(s, { kind: 'map_object_triggered', stageId: 'S03', objectId: 'MO03', instanceId: 'MO03-1' }).state;
    expect(s.mapObjectTriggerInstances.S03.MO03).toEqual({ 'MO03-1': 4 });
    const fifth = step(s, { kind: 'map_object_triggered', stageId: 'S03', objectId: 'MO03', instanceId: 'MO03-1' });
    expect(strip36(fifth.newlyUnlockedIds)).not.toContain('A35'); expect(strip36(fifth.newlyUnlockedIds)).toContain('A17');
    const second = step(fifth.state, { kind: 'map_object_triggered', stageId: 'S03', objectId: 'MO03', instanceId: 'MO03-2' });
    expect(second.newlyUnlockedIds).not.toContain('A35');
    const third = step(second.state, { kind: 'map_object_triggered', stageId: 'S03', objectId: 'MO03', instanceId: 'MO03-3' });
    expect(strip36(third.newlyUnlockedIds)).toContain('A35');
    const otherStage = step(third.state, { kind: 'map_object_triggered', stageId: 'S01', objectId: 'MO01', instanceId: 'x' });
    expect(otherStage.state.mapObjectTriggerCounts.S01.MO01).toBe(1);
  });
  it('A18 三印归心：同时持 3 个不同 L4 被动（通用 P 与 SI 专属均可）解锁；低一级、重复不凑数；旧 ITEM05 效果不再触发', () => {
    const s0 = createRunAchievementState('S01');
    const two = step(s0, { kind: 'loadout_changed', weapons: [], passives: [{ passiveId: 'P01', level: 4 }, { passiveId: 'P02', level: 4 }, { passiveId: 'P03', level: 3 }] });
    expect(two.newlyUnlockedIds).not.toContain('A18');
    const dup = step(s0, { kind: 'loadout_changed', weapons: [], passives: [{ passiveId: 'P01', level: 4 }, { passiveId: 'P01', level: 4 }, { passiveId: 'P02', level: 4 }] });
    expect(dup.newlyUnlockedIds).not.toContain('A18');
    const three = step(s0, { kind: 'loadout_changed', weapons: [], passives: [{ passiveId: 'P01', level: 4 }, { passiveId: 'P02', level: 4 }, { passiveId: 'P03', level: 4 }] });
    expect(strip36(three.newlyUnlockedIds)).toEqual(['A18']);
    const mixed = step(s0, { kind: 'loadout_changed', weapons: [], passives: [{ passiveId: 'P01', level: 4 }, { passiveId: 'P02', level: 4 }, { passiveId: 'SI01', level: 4 }] });
    expect(strip36(mixed.newlyUnlockedIds)).toEqual(['A18']);
    // docs/08 §A18 / ITEM04–05：旧 ITEM05 指定效果计数不再是 A18 条件，事件本身不得解锁。
    const legacy = step(s0, { kind: 'item_effect', itemId: 'ITEM05', effect: 'damage_to_enemies_and_clear_enemy_projectiles' });
    expect(legacy.newlyUnlockedIds).not.toContain('A18');
  });
  it('A31/A32 宝箱主动拾取计数：CHEST01 两次、CHEST02 两次；宝箱生成不计数', () => {
    let s = createRunAchievementState('S01');
    s = step(s, { kind: 'chest_opened', chestId: 'CHEST01' }).state;
    const once = step(s, { kind: 'chest_opened', chestId: 'CHEST02' });
    expect(once.newlyUnlockedIds).toEqual([]);
    const second01 = step(once.state, { kind: 'chest_opened', chestId: 'CHEST01' });
    expect(strip36(second01.newlyUnlockedIds)).toEqual(['A31']);
    const second02 = step(second01.state, { kind: 'chest_opened', chestId: 'CHEST02' });
    expect(strip36(second02.newlyUnlockedIds)).toEqual(['A32']);
  });
  it('A26 三类资源各使用至少一次；只消耗两类不授予，重复同一类不凑数', () => {
    let s = createRunAchievementState('S01');
    s = step(s, { kind: 'resource_used', resourceId: 'RES_REROLL' }).state; s = step(s, { kind: 'resource_used', resourceId: 'RES_REROLL' }).state; s = step(s, { kind: 'resource_used', resourceId: 'RES_SKIP' }).state;
    expect(step(s, { kind: 'resource_used', resourceId: 'RES_SKIP' }).newlyUnlockedIds).not.toContain('A26');
    expect(strip36(step(s, { kind: 'resource_used', resourceId: 'RES_BANISH' }).newlyUnlockedIds)).toEqual(['A26']);
  });
  it('A27 任意一局击杀 200；199 不达，第 200 次解锁', () => {
    let s = createRunAchievementState('S01');
    for (let i = 0; i < 199; i += 1) s = step(s, { kind: 'enemy_killed', enemyId: 'E01' }).state;
    expect(s.kills).toBe(199);
    const at199 = evaluateAchievements(s, { account: account() }, config);
    expect(strip36(at199.newlyUnlockedIds)).not.toContain('A27');
    const at200 = step(s, { kind: 'enemy_killed', enemyId: 'E01' });
    expect(at200.state.kills).toBe(200);
    expect(strip36(at200.newlyUnlockedIds)).toContain('A27');
  });
  it('A28 单局主动开启 4 个 CHEST01；3 个不达，CHEST02 不凑数', () => {
    let s = createRunAchievementState('S01');
    for (let i = 0; i < 3; i += 1) s = step(s, { kind: 'chest_opened', chestId: 'CHEST01' }).state;
    const at3 = evaluateAchievements(s, { account: account() }, config);
    expect(strip36(at3.newlyUnlockedIds)).not.toContain('A28');
    const wrongChest = step(s, { kind: 'chest_opened', chestId: 'CHEST02' });
    expect(wrongChest.state.chestOpenCounts).toEqual({ CHEST01: 3, CHEST02: 1 });
    expect(strip36(wrongChest.newlyUnlockedIds)).not.toContain('A28');
    const fourth = step(wrongChest.state, { kind: 'chest_opened', chestId: 'CHEST01' });
    expect(fourth.state.chestOpenCounts.CHEST01).toBe(4);
    expect(strip36(fourth.newlyUnlockedIds)).toContain('A28');
  });
  it('A34 单局 5 条不同基础武器线达到 L6；含进化形态、同一武器线不重复计', () => {
    let s = createRunAchievementState('S01');
    const weapons = ['W01', 'W02', 'W03', 'W04'].map(weaponId => ({ weaponId, form: 'base', level: 6 }));
    const four = step(s, { kind: 'loadout_changed', weapons, passives: [] });
    expect(strip36(four.newlyUnlockedIds)).not.toContain('A34');
    expect(Object.keys(four.state.baseWeaponLevels)).toEqual(['W01', 'W02', 'W03', 'W04']);
    // 再进化/再次报告同一基础武器线不凑第 5 条；进化形态仍保留该线的 L6 资格。
    const repeated = step(four.state, { kind: 'weapon_evolved', weaponId: 'WE01', baseWeaponId: 'W01' });
    expect(strip36(repeated.newlyUnlockedIds)).not.toContain('A34');
    expect(repeated.state.baseWeaponLevels.W01).toBe(6);
    const evolvedFifth = step(repeated.state, { kind: 'weapon_evolved', weaponId: 'WE05', baseWeaponId: 'W05' });
    expect(Object.keys(evolvedFifth.state.baseWeaponLevels).sort()).toEqual(['W01', 'W02', 'W03', 'W04', 'W05']);
    expect(strip36(evolvedFifth.newlyUnlockedIds)).toContain('A34');
  });
  it('A29 S03/MO03 从未触发且通关；触发 1 次即失去资格；未通关不授予', () => {
    const zero = step(createRunAchievementState('S03'), { kind: 'run_cleared', hp: 50, maxHp: 100 });
    expect(strip36(zero.newlyUnlockedIds)).toEqual(expect.arrayContaining(['A11', 'A20', 'A24', 'A29']));
    const touch = step(createRunAchievementState('S03'), { kind: 'map_object_triggered', stageId: 'S03', objectId: 'MO03', instanceId: 'i1' });
    const cleared = step(touch.state, { kind: 'run_cleared', hp: 50, maxHp: 100 });
    expect(cleared.newlyUnlockedIds).not.toContain('A29');
    const touchOther = step(createRunAchievementState('S03'), { kind: 'map_object_triggered', stageId: 'S03', objectId: 'MO01', instanceId: 'i1' });
    expect(step(touchOther.state, { kind: 'run_cleared', hp: 50, maxHp: 100 }).newlyUnlockedIds).toContain('A29');
  });
  it('A30 隐藏成就：S03/MO04 被触碰解锁，其他关卡/物件不触发', () => {
    expect(step(createRunAchievementState('S03'), { kind: 'hidden_object_touched', stageId: 'S03', objectId: 'MO01' }).newlyUnlockedIds).not.toContain('A30');
    const hit = step(createRunAchievementState('S03'), { kind: 'hidden_object_touched', stageId: 'S03', objectId: 'MO04' });
    expect(hit.state.hiddenObjectsTouched).toEqual({ S03: { MO04: true } });
    expect(strip36(hit.newlyUnlockedIds)).toEqual(['A30']);
    expect(hit.newlyUnlocked[0].id).toBe('A30');
  });
  it('A33 账号累计实际赚取金币达到 3000（实时读账号，不随局内状态变化）', () => {
    const at = account(); const s = createRunAchievementState('S01'); s.unlockedIds.push('A01', 'A02', 'A03', 'A04', 'A05', 'A06', 'A07', 'A08', 'A09', 'A10', 'A11', 'A12', 'A13', 'A14', 'A15', 'A16', 'A17', 'A18', 'A19', 'A20', 'A21', 'A22', 'A23', 'A24', 'A25', 'A26', 'A27', 'A28', 'A29', 'A30', 'A31', 'A32', 'A34', 'A35');
    at.totalGoldEarned = 2999;
    const below = collectAchievementUnlocks(s, { account: at }, config);
    expect(below.newlyUnlockedIds).toEqual([]);
    at.totalGoldEarned = 3000;
    const reached = collectAchievementUnlocks(s, { account: at }, config);
    expect(reached.newlyUnlockedIds).toEqual(['A33', 'A36']); expect(reached.newlyUnlocked.map(a => a.id)).toEqual(['A33', 'A36']);
    expect(s.unlockedIds).toHaveLength(34); expect(s.unlockedIds).not.toContain('A33');
  });
  it('A36 全部 35 项解锁后才解锁，奖励 COS01；缺任一（含隐藏 A30）不授予', () => {
    const ids = Array.from({ length: 35 }, (_, i) => 'A' + String(i + 1).padStart(2, '0'));
    const missingA30 = ids.filter(id => id !== 'A30');
    const before = evaluateAchievements(withUnlocked(createRunAchievementState('S01'), missingA30), { account: account() }, config);
    expect(before.newlyUnlockedIds).not.toContain('A36');
    const out = evaluateAchievements(withUnlocked(createRunAchievementState('S01'), ids), { account: account() }, config);
    expect(out.newlyUnlockedIds).toEqual(['A36']); expect(out.newlyUnlocked[0].reward.appearance).toEqual(['COS01']);
    expect(toRewardBundle(out.newlyUnlocked[0])).toEqual({ titleIds: ['A36'], cosmeticIds: ['COS01'] });
  });
  it('账号已解锁的成就不再提出；本次已解锁也不重复；已解锁顺序按配置 A01→A36', () => {
    const at = account(); at.achievements.A01 = { achievementId: 'A01', unlockedAt: 1, rewards: {} } as any;
    const s = createRunAchievementState('S01');
    const out = step(s, { kind: 'run_cleared', hp: 50, maxHp: 100 }, at);
    expect(out.newlyUnlockedIds).not.toContain('A01'); expect(out.newlyUnlockedIds).toEqual([...out.newlyUnlockedIds].sort());
    const replay = evaluateAchievements(out.state, { account: at }, config);
    expect(replay.newlyUnlockedIds).toEqual([]); expect(replay.state.unlockedIds).toEqual(out.state.unlockedIds);
  });
  it('纯函数：apply/collect 不修改输入 state 或账号快照，返回深拷贝、嵌套可独立变更', () => {
    const s = createRunAchievementState('S03'); const at = account();
    const snapshot = JSON.stringify(s); const atSnapshot = JSON.stringify(at);
    const out = step(s, { kind: 'map_object_triggered', stageId: 'S03', objectId: 'MO03', instanceId: 'i1' }, at);
    expect(JSON.stringify(s)).toBe(snapshot); expect(JSON.stringify(at)).toBe(atSnapshot);
    expect(out.state).not.toBe(s); expect(out.state.mapObjectTriggerCounts.S03).not.toBe(s.mapObjectTriggerCounts.S03);
    out.state.mapObjectTriggerCounts.S03.MO03 = 999; out.state.stageId = 'S02'; out.state.unlockedIds.push('X');
    expect(JSON.stringify(s)).toBe(snapshot);
    const invalid = step(s, { kind: 'time_reached', seconds: Number.NaN }); expect(invalid.state.elapsedSeconds).toBe(0);
    expect(step(invalid.state, { kind: 'time_reached', seconds: Number.POSITIVE_INFINITY }).state.elapsedSeconds).toBe(0);
  });
});
