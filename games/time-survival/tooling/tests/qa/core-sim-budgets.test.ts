/**
 * 独立 QA：伤害/生命数值不变量、同屏预算与自然选牌槽位上限。
 * 权威：docs/02 §2/§3/§8（护甲至少1伤害、有限数值、投射物300/120、拾取300、区40且光束4）；docs/01/07（5武器4被动槽）。
 * 只调用公开 SimulationHandle/debug；不读取实现私有状态。
 */
import { describe, expect, it } from 'vitest';
import { createBuiltinContent, createRunSimulation, type RunSnapshot, type SimulationHandle } from '../../../cocos/time-survival/assets/scripts/core/sim/index';

const content = createBuiltinContent();
const EPS = 1e-6;
function finite(n: unknown): boolean { return typeof n === 'number' && Number.isFinite(n); }
function fresh(extra: Record<string, unknown> = {}): SimulationHandle {
  return createRunSimulation({ seed: 0x0b0d6e7, stageId: 'S01', heroId: 'C01', content: createBuiltinContent(), ...extra });
}
function assertSnapshotNumbers(s: RunSnapshot): void {
  expect(finite(s.time)).toBe(true);
  expect(finite(s.player.hp) && finite(s.player.maxHp)).toBe(true);
  expect(s.player.maxHp).toBeGreaterThan(0);
  expect(s.player.hp).toBeGreaterThanOrEqual(0);
  expect(s.player.hp).toBeLessThanOrEqual(s.player.maxHp + EPS);
  for (const k of ['x', 'y', 'radius', 'invulnerable', 'level', 'xp', 'xpNeed', 'gold', 'kills'] as const) {
    expect(finite(s.player[k]), `player.${k} 必须有限，血条/进度不可NaN`).toBe(true);
  }
  for (const e of s.enemies) {
    expect(Number.isFinite(e.hp) && Number.isFinite(e.maxHp), `敌人${e.id}血量有限`).toBe(true);
    expect(e.maxHp).toBeGreaterThan(0);
    expect(e.hp).toBeGreaterThanOrEqual(0);
    expect(e.hp).toBeLessThanOrEqual(e.maxHp + EPS);
    for (const k of ['x', 'y', 'radius', 'speed'] as const) expect(finite(e[k]), `敌人${e.id}.${k}有限`).toBe(true);
  }
  for (const p of s.projectiles) {
    for (const k of ['x', 'y', 'radius'] as const) expect(finite(p[k]), `弹道${p.id}.${k}有限`).toBe(true);
  }
  for (const z of s.zones) {
    for (const k of ['x', 'y', 'radius', 'ttl', 'age'] as const) expect(finite(z[k]), `区域${z.id}.${k}有限`).toBe(true);
  }
}

describe('QA core-sim 伤害/碰撞与预算、槽位不变量', () => {
  it('接触伤害同帧只结算一次；护甲减伤至少1；生命不越界/不NaN', () => {
    const sim = fresh();
    sim.debugSetSpawning(false);
    const p = sim.snapshot().player;
    expect(p.hp).toBe(100);
    // 五个同位置E01 同帧接触：无敌帧必须阻断后续四次，100-8=92。
    for (let i = 0; i < 5; i++) sim.debugSpawnEnemy('E01', p.x, p.y, { hp: 1000, speed: 0 });
    sim.tick({ x: 0, y: 0 });
    let s = sim.snapshot();
    expect(s.player.hp, '同帧五名接触怪不得叠加成60或负血').toBe(92);
    expect(s.player.invulnerable).toBeGreaterThan(0);
    assertSnapshotNumbers(s);
    for (let i = 0; i < 20; i++) { sim.tick({ x: 0, y: 0 }); s = sim.snapshot(); }
    expect(s.player.hp, '0.5s无敌期内仍只受一次伤害').toBe(92);
    assertSnapshotNumbers(s);

    // 护甲高于原始伤害：max(1, floor(raw - armor))，不允许0/负数治疗玩家或NaN。
    const armored = fresh({ permanentUpgrades: { U03: 3 } });
    armored.debugSetSpawning(false);
    const pa = armored.snapshot().player;
    expect(armored.snapshot().player.stats.armor).toBe(3);
    armored.debugSpawnEnemy('E01', pa.x, pa.y, { hp: 1000, speed: 0, damage: 0 });
    armored.tick({ x: 0, y: 0 });
    s = armored.snapshot();
    expect(s.player.hp, 'raw0-armor3下限仍为1').toBe(99);
    assertSnapshotNumbers(s);
  });

  it('真实自动战斗/受伤压测：弹道300/120、区域40且光束4、拾取300、敌人220均不越界且数值有限', () => {
    const sim = fresh();
    sim.debugGodMode(true);
    sim.debugSetSpawning(false);
    const p = sim.snapshot().player;
    // 全基础与进化武器最高级（debug绕过槽位只为预算压力），再满配常规被动。
    for (const w of Object.values(content.weapons)) sim.debugGrantWeapon(w.id, w.evolved ? 1 : Math.max(1, w.maxLevel));
    for (const id of ['P01', 'P02', 'P03', 'P04', 'P05', 'P06', 'P07', 'P08']) sim.debugGrantPassive(id, 4);
    // 20个首领与20个远程射手负责产生大量敌弹；其余填至硬上限220。
    for (let i = 0; i < 20; i++) { const a = i * Math.PI * 2 / 20; sim.debugSpawnEnemy('B01', p.x + Math.cos(a) * 300, p.y + Math.sin(a) * 300, { hp: 1e9, speed: 0, damage: 0 }); }
    for (let i = 0; i < 20; i++) { const a = (i + 0.5) * Math.PI * 2 / 20; sim.debugSpawnEnemy('E06', p.x + Math.cos(a) * 240, p.y + Math.sin(a) * 240, { hp: 1e9, speed: 0, damage: 0 }); }
    let additional = 0;
    for (let i = 0; i < 220; i++) { const x = Math.min(sim.snapshot().world.width - 20, Math.max(20, p.x + ((i % 22) - 10.5) * 34)); const y = Math.min(sim.snapshot().world.height - 20, Math.max(20, p.y + (Math.floor(i / 22) - 4) * 34)); if (sim.debugSpawnEnemy('E01', x, y, { hp: 1e9, speed: 0, damage: 0 }) >= 0) additional++; }
    expect(additional).toBe(180);
    expect(sim.snapshot().enemies).toHaveLength(220);
    expect(sim.debugSpawnEnemy('E01', p.x + 80, p.y, { hp: 1000, speed: 0 }), '满220后普通来源不得再增加').toBe(-1);
    // 拾取预算：300个后同类型合并、保留总价值；另类型不越限。
    for (let i = 0; i < 330; i++) sim.debugAddPickup('ITEM01', 100, 100, 1);
    expect(sim.snapshot().pickups).toHaveLength(300);
    expect(sim.debugAddPickup('ITEM02', 110, 100, 7)).toBe(-1);
    expect(sim.snapshot().pickups).toHaveLength(300);

    let maxPlayerProj = 0, maxEnemyProj = 0, maxZones = 0, maxBeams = 0, maxPickups = 300, maxEnemies = 220;
    for (let tick = 0; tick < 360; tick++) {
      sim.tick({ x: tick % 2 === 0 ? 1 : 0, y: tick % 3 === 0 ? 1 : 0 });
      const s = sim.snapshot();
      const playerProj = s.projectiles.reduce((n, q) => n + (q.owner === 'player' ? 1 : 0), 0);
      const enemyProj = s.projectiles.reduce((n, q) => n + (q.owner === 'enemy' ? 1 : 0), 0);
      const beams = s.zones.reduce((n, z) => n + (z.kind === 'beam' ? 1 : 0), 0);
      maxPlayerProj = Math.max(maxPlayerProj, playerProj); maxEnemyProj = Math.max(maxEnemyProj, enemyProj); maxZones = Math.max(maxZones, s.zones.length); maxBeams = Math.max(maxBeams, beams); maxPickups = Math.max(maxPickups, s.pickups.length); maxEnemies = Math.max(maxEnemies, s.enemies.length);
      expect(playerProj, '玩家弹道硬上限300').toBeLessThanOrEqual(300);
      expect(enemyProj, '敌方弹道硬上限120').toBeLessThanOrEqual(120);
      expect(s.zones.length, '持续区域硬上限40').toBeLessThanOrEqual(40);
      expect(beams, '光束专属上限4').toBeLessThanOrEqual(4);
      expect(s.pickups.length, '拾取硬上限300').toBeLessThanOrEqual(300);
      expect(s.enemies.length, '普通/常规来源敌人硬上限220').toBeLessThanOrEqual(220);
      if (tick % 15 === 0) assertSnapshotNumbers(s);
    }
    // 压力夹具必须真实触发多类对象，否则上限断言无意义。
    expect(maxPlayerProj, '满配自动武器应产生玩家弹道').toBeGreaterThan(0);
    expect(maxEnemyProj, '20 B01 环形弹应产生敌方弹道').toBeGreaterThan(0);
    expect(maxZones, '满配持续武器应产生区域').toBeGreaterThan(0);
    // 玩家受无敌保护，生命仍应为初始值；所有采样均可绘制血条。
    expect(sim.snapshot().player.hp).toBe(100);
    assertSnapshotNumbers(sim.snapshot());
  });

  it('从空槽自然选牌：早期/多seed均不超5武器4被动，并可正常填满（硬grant不能替代）', () => {
    const unlocked = ['W01', 'W02', 'W03', 'W04', 'W05', 'W06', 'W07', 'W08', 'W10'];
    let filled = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const sim = createRunSimulation({ seed, stageId: 'S01', heroId: 'C01', content: createBuiltinContent(), unlockedWeapons: unlocked, startingWeapon: null });
      sim.debugSetSpawning(false); sim.debugGodMode(true);
      for (let round = 0; round < 80; round++) {
        let s = sim.snapshot();
        if (s.status === 'running') { sim.debugGrantXp(s.player.xpNeed); s = sim.snapshot(); }
        if (s.status !== 'upgrade') break;
        expect(s.cards.length).toBeGreaterThan(0);
        const wFull = s.player.weapons.length >= 5, pFull = s.player.passives.length >= 4;
        const ownedW = new Set(s.player.weapons.map(w => w.id)), ownedP = new Set(s.player.passives.map(p => p.id));
        for (const c of s.cards) {
          if (c.kind === 'weapon' && !ownedW.has(c.itemId!)) expect(wFull, '五武器满槽时不得再发新武器').toBe(false);
          if (c.kind === 'passive' && !ownedP.has(c.itemId!)) expect(pFull, '四被动满槽时不得再发新被动').toBe(false);
        }
        const cand = !wFull ? s.cards.find(c => c.kind === 'weapon' && !ownedW.has(c.itemId!)) : undefined;
        const candP = !pFull ? s.cards.find(c => c.kind === 'passive' && !ownedP.has(c.itemId!)) : undefined;
        const pick = cand ?? candP ?? s.cards[0];
        sim.chooseCard(pick.key);
        s = sim.snapshot();
        expect(s.player.weapons.length, '武器不得超过五槽').toBeLessThanOrEqual(5);
        expect(s.player.passives.length, '被动不得超过四槽').toBeLessThanOrEqual(4);
        if (s.player.weapons.length === 5 && s.player.passives.length === 4) break;
      }
      const s = sim.snapshot();
      expect(s.player.weapons.length).toBeLessThanOrEqual(5);
      expect(s.player.passives.length).toBeLessThanOrEqual(4);
      if (s.player.weapons.length === 5 && s.player.passives.length === 4) filled++;
    }
    expect(filled, '12个确定seed内应至少有一个能通过正常选牌填满5+4').toBeGreaterThan(0);
  });
});
