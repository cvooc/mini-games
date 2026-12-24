/**
 * 独立 QA：局内重选 / 跳过 / 放逐资源、通用属性训练卡与兜底牌（docs/01 §升级、docs/02 §5.2/§7.4、docs/07、docs/13 UI14/UI15）。
 * 仅通过公开 SimulationHandle 操作，不读取内部状态；期望来自权威规则而非实现。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createBuiltinContent, createRunSimulation, type SimulationHandle, type RunSnapshot } from '../../../cocos/time-survival/assets/scripts/core/sim/index';

const trainingCatalog = JSON.parse(readFileSync(resolve(__dirname, '../../..', 'config/progression.json'), 'utf8')).training.catalog as Array<{ id: string; maxStacks: number }>;
const C01_POOL_WEAPONS = ['W01','W02','W03','W04','W05','W06','W07','W08','W10'];
function make(extra: Record<string, unknown> = {}): SimulationHandle {
  return createRunSimulation({ seed: 0x51a7c0de, stageId: 'S01', content: createBuiltinContent(), unlockedWeapons: C01_POOL_WEAPONS, ...extra });
}
function openFresh(sim: SimulationHandle): RunSnapshot {
  sim.debugSetSpawning(false);
  sim.debugClearWeapons(); // 隔离天然击杀与宝箱，专注发牌状态机
  sim.debugGrantWeapon('W01', 1);
  sim.debugGrantXp(5); // L1→L2，待处理 1 次升级
  const s = sim.snapshot();
  expect(s.status).toBe('upgrade');
  expect(s.player.level).toBe(2);
  expect(s.pendingUpgrades).toBe(1);
  expect(s.cards).toHaveLength(3);
  return s;
}
function unchanged(sim: SimulationHandle, before: RunSnapshot): void {
  expect(sim.snapshot()).toEqual(before);
}

describe('核心模拟局内资源规则（独立断言）', () => {
  it('重选：仅升级态扣 1、当前三张排重后重抽；不改变等级/持有物/金币/pending，两次耗尽后无副作用', () => {
    const sim = make({ resources: { reroll: 2, skip: 1, banish: 1 } });
    let s = openFresh(sim);
    const p0 = s.player;
    for (let round = 1; round <= 2; round++) {
      const before = s;
      const oldIds = s.cards.map(c => c.itemId);
      expect(oldIds.every((id): id is string => typeof id === 'string' && id.length > 0)).toBe(true);
      sim.reroll();
      s = sim.snapshot();
      expect(s.status).toBe('upgrade');
      expect(s.pendingUpgrades).toBe(1);
      expect(s.player.resources).toEqual({ reroll: 2 - round, skip: 1, banish: 1 });
      expect(s.player.level).toBe(p0.level);
      expect(s.player.xp).toBe(p0.xp);
      expect(s.player.gold).toBe(p0.gold);
      expect(s.player.weapons).toEqual(p0.weapons);
      expect(s.player.passives).toEqual(p0.passives);
      expect(s.player.weapons.length).toBeLessThanOrEqual(5);
      expect(s.player.passives.length).toBeLessThanOrEqual(4);
      expect(s.cards).toHaveLength(3);
      expect(new Set(s.cards.map(c => c.key)).size).toBe(3);
      const newIds = s.cards.map(c => c.itemId);
      expect(newIds.every((id): id is string => typeof id === 'string' && id.length > 0)).toBe(true);
      expect(new Set(newIds).size).toBe(3);
      expect(newIds.some(id => oldIds.includes(id))).toBe(false);
      expect(s.cards.every(c => c.tag !== 'fallback')).toBe(true);
      expect(before.cards.map(c => c.itemId)).toEqual(oldIds); // 快照隔离
    }
    const exhausted = sim.snapshot();
    sim.reroll();
    unchanged(sim, exhausted);
  });

  it('重选不花金币：金币充足但 reroll=0 时没有免费重抽或金币扣费', () => {
    const sim = make({ resources: { reroll: 0 } });
    sim.debugSetSpawning(false);
    sim.debugClearWeapons();
    const start = sim.snapshot();
    sim.debugAddPickup('ITEM02', start.player.x, start.player.y, 123);
    sim.tick({ x: 0, y: 0 }); // running 状态正常接触拾取，真实注入局内金币
    const rich = sim.snapshot();
    expect(rich.player.gold).toBe(123);
    sim.debugGrantXp(5); // L1→L2 待选，金币保持
    sim.snapshot(); // snapshot.events 为取走即清的一次性通知，先排空再冻结对照
    const before = sim.snapshot();
    expect(before.events).toEqual([]);
    expect(before.status).toBe('upgrade');
    expect(before.player.gold).toBe(123);
    expect(before.player.resources.reroll).toBe(0);
    sim.reroll();
    unchanged(sim, before);
    expect(sim.snapshot().player.gold).toBe(123);
  });

  it('跳过：扣 1 并消耗 1 次待选；返还当前等级 XP_NEED 的 25% 向下取整，不选牌也不抽牌', () => {
    const sim = make({ resources: { skip: 2 } });
    const s = openFresh(sim);
    // 当前 L2，XP_NEED=10，返还 floor(2.5)=2；不选牌不拿金币/道具
    expect(s.player.xpNeed).toBe(10);
    expect(s.skipRefund).toBe(2);
    const before = s.player;
    sim.skip();
    const after = sim.snapshot();
    expect(after.status).toBe('running');
    expect(after.cards).toEqual([]);
    expect(after.pendingUpgrades).toBe(0);
    expect(after.player.resources).toEqual({ reroll: 0, skip: 1, banish: 0 });
    expect(after.player.level).toBe(2);
    expect(after.player.xp).toBe(2);
    expect(after.player.weapons).toEqual(before.weapons);
    expect(after.player.passives).toEqual(before.passives);
    expect(after.player.gold).toBe(before.gold);
  });

  it('跳过返还经验可触发新升级并入队尾：L4 余 16/20 时返还 5 生成 L5 并追加 1 次 pending', () => {
    const sim = make({ resources: { skip: 2 } });
    openFresh(sim);
    sim.chooseCard(sim.snapshot().cards[0].key);
    // 当前 L2 0/10。一次授予 41 原始经验：L2→L3→L4 后余 16/20，待处理 2 次
    sim.debugGrantXp(41);
    let s = sim.snapshot();
    expect(s.player.level).toBe(4);
    expect(s.player.xp).toBe(16);
    expect(s.player.xpNeed).toBe(20);
    expect(s.pendingUpgrades).toBe(2);
    expect(s.skipRefund).toBe(5);
    sim.skip();
    s = sim.snapshot();
    expect(s.player.resources.skip).toBe(1);
    expect(s.player.level).toBe(5); // 16+5 跨阈值，返还按旧等级 L4 决定
    expect(s.player.xp).toBe(1);
    expect(s.player.xpNeed).toBe(25);
    expect(s.pendingUpgrades).toBe(2); // 消耗 1 次后再自然追加 1 次
    expect(s.skipRefund).toBe(6);
    expect(s.status).toBe('upgrade');
    expect(s.cards).toHaveLength(3);
    // 第二次跳过按当前 L5 返还 6：L5 余 1→7，不越级；清空资源后拒绝
    sim.skip();
    s = sim.snapshot();
    expect(s.player.resources.skip).toBe(0);
    expect(s.player.xp).toBe(7);
    expect(s.player.level).toBe(5);
    expect(s.pendingUpgrades).toBe(1);
    expect(s.status).toBe('upgrade');
    const frozen = sim.snapshot();
    sim.skip();
    unchanged(sim, frozen);
    sim.chooseCard(s.cards[0].key);
    expect(sim.snapshot().status).toBe('running');
    expect(sim.snapshot().pendingUpgrades).toBe(0);
  });

  it('放逐：扣 1、当次及本局后续候选永远移除该基础道具；不选牌不改变 pending；耗尽后拒绝', () => {
    const sim = make({ resources: { reroll: 1, banish: 2 } });
    let s = openFresh(sim);
    const target = s.cards.find(c => c.kind === 'weapon' || c.kind === 'passive');
    expect(target && target.itemId).toBeTruthy();
    const bannedId = target!.itemId!;
    const beforePlayer = s.player;
    sim.banish(target!.key);
    s = sim.snapshot();
    expect(s.status).toBe('upgrade');
    expect(s.pendingUpgrades).toBe(1);
    expect(s.player.resources.banish).toBe(1);
    expect(s.player.resources.reroll).toBe(1);
    expect(s.player.level).toBe(beforePlayer.level);
    expect(s.player.gold).toBe(beforePlayer.gold);
    expect(s.player.weapons).toEqual(beforePlayer.weapons);
    expect(s.player.passives).toEqual(beforePlayer.passives);
    expect(s.cards).toHaveLength(3);
    expect(s.cards.some(c => c.itemId === bannedId)).toBe(false);
    expect(s.cards.some(c => c.key === target!.key)).toBe(false);
    expect(new Set(s.cards.map(c => c.key)).size).toBe(3);
    // 选择本轮一张合法牌，结束这一轮；再升级时候选池永久排除 bannedId
    const picked = s.cards.find(c => c.kind === 'weapon' || c.kind === 'passive')!;
    expect(picked.itemId).not.toBe(bannedId);
    sim.chooseCard(picked.key);
    s = sim.snapshot();
    expect(s.status).toBe('running');
    sim.debugGrantXp(s.player.xpNeed);
    s = sim.snapshot();
    expect(s.status).toBe('upgrade');
    expect(s.cards).toHaveLength(3);
    expect(s.cards.some(c => c.itemId === bannedId)).toBe(false);
    // 第二次放逐另一个新候选并耗尽；之后无资源无副作用
    const second = s.cards.find(c => c.kind === 'weapon' || c.kind === 'passive')!;
    expect(second).toBeTruthy();
    sim.banish(second.key);
    s = sim.snapshot();
    expect(s.player.resources.banish).toBe(0);
    expect(s.cards.some(c => c.itemId === bannedId || c.itemId === second.itemId)).toBe(false);
    const frozen = sim.snapshot();
    sim.banish(frozen.cards[0].key);
    unchanged(sim, frozen);
  });

  it('训练卡不可放逐：五武器满级四被动满级后仍会发训练卡，而非提前兜底；请求放逐不扣资源、不换牌、不耗 RNG、无状态变化', () => {
    const setup = () => {
      const sim = make({ resources: { reroll: 1, skip: 1, banish: 2 } });
      sim.debugSetSpawning(false);
      sim.debugClearWeapons();
      for (const id of ['W01','W02','W03','W04','W05']) sim.debugGrantWeapon(id, 6);
      for (const id of ['P01','P02','P03','P04']) sim.debugGrantPassive(id, 4);
      sim.debugGrantXp(5);
      const s = sim.snapshot();
      expect(s.status).toBe('upgrade');
      expect(s.player.weapons).toHaveLength(5);
      expect(s.player.passives).toHaveLength(4);
      expect(s.cards).toHaveLength(3);
      // docs/02 §7.4：武器/被动槽与等级耗尽后仍须先抽合法训练卡（初始层数 0，tag 为 new）；训练卡有稳定 ATTR_* itemId。
      expect(trainingCatalog).toHaveLength(18);
      expect(s.cards.every(c => c.kind === 'training' && c.tag === 'new' && trainingCatalog.some(t => t.id === c.itemId))).toBe(true);
      return sim;
    };
    const probe = setup();
    const before = probe.snapshot();
    probe.banish(before.cards[0].key);
    unchanged(probe, before);
    // 与未尝试非法放逐的同种子实例对照：之后真实重选结果应完全一致，证明失败请求不消耗 RNG
    const control = setup();
    probe.reroll(); control.reroll();
    expect(probe.snapshot()).toEqual(control.snapshot());
  });

  it('训练卡全部耗尽后才用兜底牌：兜底牌不可放逐，请求不扣资源、不换牌、不耗 RNG、无状态变化', () => {
    const setup = () => {
      const sim = make({ resources: { reroll: 1, skip: 1, banish: 2 } });
      sim.debugSetSpawning(false);
      sim.debugClearWeapons();
      for (const id of ['W01','W02','W03','W04','W05']) sim.debugGrantWeapon(id, 6);
      for (const id of ['P01','P02','P03','P04']) sim.debugGrantPassive(id, 4);
      // docs/02 §7.4：全部合法武器/被动候选与全部可用训练卡都耗尽时，本次仍不足 3 张才补兜底。
      // 用公开 test hook 把 18 项训练卡逐项推到 config 上限（或属性封顶提前移出）。
      for (const t of trainingCatalog) sim.debugGrantTraining(t.id, t.maxStacks + 1);
      sim.debugGrantXp(5);
      const s = sim.snapshot();
      expect(s.status).toBe('upgrade');
      expect(s.player.weapons).toHaveLength(5);
      expect(s.player.passives).toHaveLength(4);
      expect(Object.keys(s.player.training).sort()).toEqual(trainingCatalog.map(t => t.id).sort());
      expect(s.cards).toHaveLength(3);
      expect(s.cards.every(c => c.tag === 'fallback' && c.kind !== 'weapon' && c.kind !== 'passive' && c.itemId === null)).toBe(true);
      expect(new Set(s.cards.map(c => c.key)).size).toBe(3);
      return sim;
    };
    const probe = setup();
    const before = probe.snapshot();
    probe.banish(before.cards[0].key);
    unchanged(probe, before);
    // 与未尝试非法放逐的同种子实例对照：之后真实重选结果应完全一致，证明失败请求不消耗 RNG。
    const control = setup();
    probe.reroll(); control.reroll();
    expect(probe.snapshot()).toEqual(control.snapshot());
  });

  it('非升级态/无效 key 放逐无副作用；五武四被动槽未被调试直接越权以外的自然发牌突破', () => {
    const sim = make({ resources: { reroll: 1, banish: 2 } });
    const running = sim.snapshot();
    expect(running.status).toBe('running');
    const before = sim.snapshot();
    sim.banish('not-a-real-key');
    sim.reroll();
    sim.skip();
    unchanged(sim, before);
    openFresh(sim);
    const inUpgrade = sim.snapshot();
    sim.banish('missing-key');
    unchanged(sim, inUpgrade);
    // 已满五武器四被动时，自然升级只出现已有道具升级（或满级兜底），永不出现新武器/新被动
    const full = make();
    full.debugSetSpawning(false);
    full.debugClearWeapons();
    for (const id of ['W01','W02','W03','W04','W05']) full.debugGrantWeapon(id, 1);
    for (const id of ['P01','P02','P03','P04']) full.debugGrantPassive(id, 1);
    for (let round = 0; round < 8; round++) {
      full.debugGrantXp(full.snapshot().player.xpNeed);
      const s = full.snapshot();
      expect(s.status).toBe('upgrade');
      for (const c of s.cards) {
        if (c.kind === 'weapon') { expect(['W01','W02','W03','W04','W05']).toContain(c.itemId); }
        else if (c.kind === 'passive') { expect(['P01','P02','P03','P04']).toContain(c.itemId); }
      }
      full.chooseCard(s.cards[0].key);
      expect(full.snapshot().player.weapons.length).toBeLessThanOrEqual(5);
      expect(full.snapshot().player.passives.length).toBeLessThanOrEqual(4);
    }
  });
});
