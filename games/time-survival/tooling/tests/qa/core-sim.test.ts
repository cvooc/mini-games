/**
 * 独立 QA：固定步长核心模拟（docs/01/02/03/06/07/11/13/17）。
 * 只用公开 SimulationHandle/debug 接口；期望来自文档与 config 公开契约，不镜像内部实现。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createBuiltinContent, createRunSimulation, createSimContent, type SimulationHandle, type RunSnapshot } from '../../../cocos/time-survival/assets/scripts/core/sim/index';

const projectRoot = resolve(__dirname, '../../..');
const weaponsConfig = JSON.parse(readFileSync(resolve(projectRoot, 'config/weapons.json'), 'utf8'));
const stagesConfig = JSON.parse(readFileSync(resolve(projectRoot, 'config/stages.json'), 'utf8'));
const mapsConfig = JSON.parse(readFileSync(resolve(projectRoot, 'config/maps.json'), 'utf8'));
const heroesConfig = JSON.parse(readFileSync(resolve(projectRoot, 'config/heroes.json'), 'utf8'));
const EPS = 1e-6;

type Input = { x: number; y: number };
function make(stageId = 'S01', extra: Record<string, unknown> = {}): SimulationHandle {
  return createRunSimulation({ seed: 0x51a7c0de, stageId, content: createBuiltinContent(), ...extra });
}
function finite(n: unknown): n is number { return typeof n === 'number' && Number.isFinite(n); }
function circleInput(t: number): Input { return { x: Math.cos(t * 0.05), y: Math.sin(t * 0.05) }; }
/** 像 UI 一样处理阻断态；返回最新快照。 */
function settle(sim: SimulationHandle): RunSnapshot {
  for (let i = 0; i < 80; i++) {
    const s = sim.snapshot();
    if (s.status === 'upgrade') {
      const card = s.cards[0];
      if (!card) throw new Error('upgrade 状态没有可选项');
      sim.chooseCard(card.key);
    } else if (s.status === 'chest') sim.confirmChest();
    else return s;
  }
  throw new Error('阻断态未收敛');
}
function assertViewInvariants(s: RunSnapshot, checkBounds = true): void {
  const w = s.world.width, h = s.world.height;
  expect(finite(s.time) && s.time >= 0 && s.time <= s.duration + EPS).toBe(true);
  for (const [k, v] of Object.entries({ time: s.time, cameraX: s.cameraX, cameraY: s.cameraY, width: w, height: h })) {
    if (!finite(v)) throw new Error(`${k} 非有限数: ${v}`);
  }
  expect(w).toBeGreaterThan(0); expect(h).toBeGreaterThan(0);
  const p = s.player;
  for (const [k, v] of Object.entries(p)) if (typeof v === 'number' || k === 'resources') {
    if (k === 'resources') { for (const [rk, rv] of Object.entries(v as Record<string, number>)) { expect(finite(rv), `resources.${rk}`).toBe(true); expect(rv).toBeGreaterThanOrEqual(0); } }
    else { expect(finite(v), `player.${k}`).toBe(true); }
  }
  expect(p.maxHp).toBeGreaterThan(0);
  expect(p.hp).toBeGreaterThanOrEqual(0); expect(p.hp).toBeLessThanOrEqual(p.maxHp + EPS);
  expect(p.level).toBeGreaterThanOrEqual(1); expect(p.xp).toBeGreaterThanOrEqual(0); expect(p.xpNeed).toBeGreaterThan(0);
  expect(finite(p.facing.x) && finite(p.facing.y) && finite(p.moveDir.x) && finite(p.moveDir.y)).toBe(true);
  expect(p.weapons.length).toBeLessThanOrEqual(5); expect(p.passives.length).toBeLessThanOrEqual(4);
  expect(new Set(p.weapons.map(v => v.id)).size).toBe(p.weapons.length);
  expect(new Set(p.passives.map(v => v.id)).size).toBe(p.passives.length);
  for (const wp of p.weapons) { expect(wp.level).toBeGreaterThanOrEqual(1); expect(finite(wp.cooldown) && finite(wp.cooldownMax)).toBe(true); expect(wp.cooldownMax).toBeGreaterThan(0); }
  for (const pa of p.passives) expect(pa.level).toBeGreaterThanOrEqual(1);
  if (checkBounds) { expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x).toBeLessThanOrEqual(w + EPS); expect(p.y).toBeGreaterThanOrEqual(0); expect(p.y).toBeLessThanOrEqual(h + EPS); }
  for (const e of s.enemies) {
    expect(e.hp, `enemy ${e.id} hp`).toBeGreaterThanOrEqual(0); expect(e.hp).toBeLessThanOrEqual(e.maxHp + EPS);
    expect(e.maxHp).toBeGreaterThan(0); expect(e.radius).toBeGreaterThan(0);
    expect(finite(e.x) && finite(e.y) && finite(e.speed) && finite(e.facing.x) && finite(e.facing.y) && finite(e.hitFlash)).toBe(true);
    if (checkBounds) { expect(e.x).toBeGreaterThanOrEqual(-EPS); expect(e.x).toBeLessThanOrEqual(w + EPS); expect(e.y).toBeGreaterThanOrEqual(-EPS); expect(e.y).toBeLessThanOrEqual(h + EPS); }
  }
  for (const pr of s.projectiles) { expect(finite(pr.x) && finite(pr.y) && finite(pr.radius) && pr.radius > 0).toBe(true); }
  for (const z of s.zones) { expect(finite(z.x) && finite(z.y) && finite(z.radius) && z.radius >= 0 && finite(z.age) && finite(z.ttl) && z.ttl >= 0).toBe(true); }
  for (const pk of s.pickups) { expect(finite(pk.x) && finite(pk.y) && finite(pk.radius) && pk.radius > 0).toBe(true); }
  for (const ch of s.chests) { expect(finite(ch.x) && finite(ch.y) && finite(ch.radius) && ch.radius > 0).toBe(true); }
  for (const ob of s.obstacles) { expect(finite(ob.x) && finite(ob.y) && finite(ob.w) && finite(ob.h) && finite(ob.r)).toBe(true); }
}

describe('core-sim 启动快照与数据契约', () => {
  it('S01 初始快照：世界/出生点/固定步长起始状态来自权威资料', () => {
    const s = make().snapshot();
    const cfg = mapsConfig.maps.find((m: any) => m.id === 'M01');
    const stageCfg = stagesConfig.stages.find((st: any) => st.id === 'S01');
    // v0.17 DEC-32 / CR-024：三关统一 20:00（1200 s）；期望直接对照当前 stages 配置。
    expect(s.status).toBe('running'); expect(s.time).toBe(0); expect(s.duration).toBe(stageCfg.time_limit_s); expect(s.duration).toBe(1200);
    expect(s.world.width).toBe(cfg.world.width); expect(s.world.height).toBe(cfg.world.height);
    expect(finite(s.player.x) && finite(s.player.y)).toBe(true);
    expect(s.player.x).toBeGreaterThanOrEqual(s.player.radius); expect(s.player.y).toBeGreaterThanOrEqual(s.player.radius);
    expect(s.player.level).toBe(1); expect(s.player.xp).toBe(0); expect(s.player.xpNeed).toBe(5);
    expect(s.player.hp).toBe(100); expect(s.player.maxHp).toBe(100);
    expect(s.player.weapons.map(x => [x.id, x.level])).toEqual([['W01', 1]]);
    expect(s.player.passives).toEqual([]);
    expect(s.player.resources).toEqual({ reroll: 0, skip: 0, banish: 0 });
    expect(s.player.revives).toBe(0);
    assertViewInvariants(s);
  });

  it('六名英雄初始生命和初始武器按 docs/02 §7.3 与 config/heroes.json；C02 的 +20 不重复叠加', () => {
    for (const h of heroesConfig.heroes) {
      const s = make('S01', { heroId: h.id }).snapshot();
      expect(s.heroId).toBe(h.id);
      const expectedHp = s.player.maxHp;
      // 权威表：C01 100 / C02 120 / C03 100 / C04 90 / C05 95 / C06 110
      const table: Record<string, number> = { C01: 100, C02: 120, C03: 100, C04: 90, C05: 95, C06: 110 };
      expect(expectedHp).toBe(table[h.id]); expect(s.player.hp).toBe(table[h.id]);
      expect(s.player.weapons.map(x => x.id)).toEqual([h.starting_weapon]);
      expect(s.player.weapons[0].level).toBe(1);
    }
  });
});

describe('core-sim 确定性与隔离', () => {
  it('同种子同输入同选择：两个实例的完整快照逐检查点深相等，且真实经过战斗/升级/掉落', () => {
    const content = createBuiltinContent();
    const a = createRunSimulation({ seed: 20261223, stageId: 'S01', content });
    const b = createRunSimulation({ seed: 20261223, stageId: 'S01', content });
    a.debugSetSpawning(false); b.debugSetSpawning(false);
    let lastA = a.snapshot(), lastB = b.snapshot();
    expect(lastA).toEqual(lastB);
    const ring = [[42,0],[-42,0],[0,42],[0,-42],[30,30],[-30,30],[30,-30],[-30,-30]];
    for (let t = 1; t <= 1500; t++) {
      if (t === 100 || t === 500 || t === 900) {
        for (const sim of [a, b]) { const px = sim.snapshot().player.x, py = sim.snapshot().player.y; for (const [dx,dy] of ring) sim.debugSpawnEnemy('E01', px + dx, py + dy, { hp: 1, speed: 0, damage: 0 }); }
      }
      if (t === 420 || t === 1020) { a.debugGrantXp(17); b.debugGrantXp(17); }
      for (const sim of [a, b]) { settle(sim); sim.tick(circleInput(t)); }
      if (t % 50 === 0 || t === 1500) {
        lastA = a.snapshot(); lastB = b.snapshot();
        expect(lastA).toEqual(lastB);
        expect(finite(lastA.time)).toBe(true);
      }
    }
    lastA = settle(a); lastB = settle(b); settle(a); settle(b);
    lastA = a.snapshot(); lastB = b.snapshot();
    expect(lastA).toEqual(lastB);
    expect(lastA.time).toBeGreaterThan(24.9); expect(lastA.time).toBeLessThan(25.1);
    expect(lastA.player.kills).toBeGreaterThanOrEqual(8);
    expect(lastA.player.level).toBeGreaterThanOrEqual(2);
    expect(lastA.player.gold).toBeGreaterThan(0);
    expect(lastA.status).toBe('running');
    assertViewInvariants(lastA);
  });

  it('不同种子产生不同随机序列（相同输入与选择策略）', () => {
    const run = (seed: number) => {
      const sim = createRunSimulation({ seed, stageId: 'S01' });
      sim.debugGodMode(true);
      for (let t = 0; t < 900; t++) { settle(sim); sim.tick(circleInput(t)); }
      const s = sim.snapshot();
      return { time: s.time, enemies: s.enemies.map(e => [e.typeId, e.x, e.y, e.hp]), picks: s.pickups.map(p => [p.typeId, p.x, p.y]), player: s.player, rand: s.events.map(e => [e.type, e.key, e.amount]) };
    };
    expect(JSON.stringify(run(1234567))).not.toBe(JSON.stringify(run(7654321)));
  });

  it('快照是副本，篡改返回值不影响模拟内部状态；事件按快照读取消费', () => {
    const sim = make(); sim.debugSetSpawning(false); sim.debugGodMode(true);
    const s = sim.snapshot(); const oldHp = s.player.hp; const oldX = s.player.x;
    s.player.hp = -999; s.player.x = 1e9; s.enemies.push({ ...(s.enemies[0] ?? { id: -1 } as any) }); s.cards.push({ key: 'bogus' } as any);
    const again = sim.snapshot();
    expect(again.player.hp).toBe(oldHp); expect(again.player.x).toBe(oldX); expect(again.cards).toEqual([]);
    sim.debugGrantXp(5); const first = sim.snapshot(); const second = sim.snapshot();
    expect(first.pendingUpgrades).toBeGreaterThan(0); expect(second.pendingUpgrades).toBe(first.pendingUpgrades);
    // snapshot 每次返回新对象，不是可被外部修改的共享引用
    expect(second).not.toBe(first); expect(second.cards).not.toBe(first.cards);
  });
});

describe('core-sim 固定步长、输入归一化与暂停', () => {
  it('每次 tick 固定推进 1/60 秒；不接受可变 dt 或落后跳帧', () => {
    const sim = make(); sim.debugSetSpawning(false); sim.debugGodMode(true);
    let prev = sim.snapshot().time;
    for (let i = 1; i <= 120; i++) {
      sim.tick({ x: 0, y: 0 });
      const now = sim.snapshot().time;
      const delta = now - prev;
      expect(Math.abs(delta - 1 / 60)).toBeLessThanOrEqual(1.1e-6);
      prev = now;
      if (i === 25) { sim.debugSetTime(123.4); prev = sim.snapshot().time; expect(prev).toBe(123.4); }
    }
    expect(sim.snapshot().status).toBe('running');
  });

  it('输入按单位长度归一化：单轴/对角速度同为 160 px/s；零向量、NaN、±Infinity 不位移', () => {
    const fresh = () => { const s = make(); s.debugSetSpawning(false); s.debugGodMode(true); s.debugClearEnemies(); return s; };
    const deltaFor = (input: Input) => { const s = fresh(); const a = s.snapshot().player; s.tick(input); const b = s.snapshot().player; return { dx: b.x - a.x, dy: b.y - a.y, dist: Math.hypot(b.x - a.x, b.y - a.y), s }; };
    const right = deltaFor({ x: 1, y: 0 });
    const down = deltaFor({ x: 0, y: 1 });
    const diag = deltaFor({ x: 0.6, y: 0.8 });
    const huge = deltaFor({ x: 80, y: 60 });
    const expected = 160 / 60;
    expect(right.dist).toBeCloseTo(expected, 5); expect(right.dy).toBe(0); expect(right.dx).toBeGreaterThan(0);
    expect(down.dist).toBeCloseTo(expected, 5); expect(down.dx).toBe(0); expect(down.dy).toBeGreaterThan(0);
    expect(diag.dist).toBeCloseTo(expected, 5); expect(diag.dx / diag.dist).toBeCloseTo(0.6, 5); expect(diag.dy / diag.dist).toBeCloseTo(0.8, 5);
    expect(huge.dist).toBeCloseTo(expected, 5); expect(huge.dx / huge.dist).toBeCloseTo(0.8, 5);
    for (const input of [{ x: 0, y: 0 }, { x: NaN, y: 0 }, { x: 0, y: Infinity }, { x: -Infinity, y: NaN }]) {
      const d = deltaFor(input);
      expect(Math.abs(d.dx)).toBe(0); expect(Math.abs(d.dy)).toBe(0);
      expect(d.s.snapshot().status).toBe('running'); expect(finite(d.s.snapshot().player.x)).toBe(true);
    }
    const s = right.s; expect(s.snapshot().player.moving).toBe(true);
    s.tick({ x: NaN, y: NaN }); expect(s.snapshot().player.moving).toBe(false); expect(finite(s.snapshot().player.x)).toBe(true);
  });

  it('升级三选一和宝箱结算暂停逻辑计时：等待操作时不推进时间、不漂移，也不因无效操作消失', () => {
    const sim = make(); sim.debugSetSpawning(false); sim.debugGodMode(true);
    sim.debugGrantXp(5);
    let s = sim.snapshot();
    expect(s.status).toBe('upgrade'); expect(s.time).toBe(0); expect(s.cards).toHaveLength(3); expect(s.pendingUpgrades).toBe(1);
    const before = JSON.stringify({ p: s.player, cards: s.cards });
    for (let i = 0; i < 35; i++) sim.tick({ x: 1, y: 0 });
    s = sim.snapshot();
    expect(s.status).toBe('upgrade'); expect(s.time).toBe(0);
    expect(JSON.stringify({ p: s.player, cards: s.cards })).toBe(before);
    sim.chooseCard(s.cards[0].key);
    s = sim.snapshot(); expect(s.status).toBe('running'); expect(s.cards).toEqual([]); expect(s.pendingUpgrades).toBe(0);
    sim.tick({ x: 0, y: 0 }); expect(sim.snapshot().time).toBeCloseTo(1 / 60, 6);
    // 宝箱状态同样阻断，确认前不自动关闭、不推进
    sim.debugSpawnChest('CHEST01', sim.snapshot().player.x + 100, sim.snapshot().player.y);
    const chest = sim.snapshot().chests[0]; sim.debugSetPlayerPos(chest.x, chest.y); sim.tick({ x: 0, y: 0 });
    s = sim.snapshot(); expect(s.status).toBe('chest'); expect(s.chestResult).not.toBeNull();
    const frozen = s.time; for (let i = 0; i < 10; i++) sim.tick({ x: 0, y: 0 });
    expect(sim.snapshot().time).toBe(frozen); expect(sim.snapshot().status).toBe('chest');
    sim.confirmChest(); expect(sim.snapshot().status).toBe('running'); expect(sim.snapshot().chestResult).toBeNull();
  });

  it.each([
    ['S01', 'B01', 1200], ['S02', 'B01', 1200], ['S03', 'B01', 1200],
  ])('%s：%s 仍存活，到达 D=%i 秒时也正确结算 victory；结算幂等、时间不越界', (stageId, bossId, D) => {
    const sim = make(stageId); sim.debugSetSpawning(false); sim.debugGodMode(true);
    const p = sim.snapshot().player;
    const bossIdNum = sim.debugSpawnEnemy(bossId, p.x + 120, p.y, { hp: 999999, speed: 0, damage: 0 });
    expect(bossIdNum).toBeGreaterThan(0);
    sim.debugSetTime(D - 0.02);
    let s = sim.snapshot(); expect(s.status).toBe('running');
    for (let i = 0; i < 8 && s.status === 'running'; i++) { sim.tick({ x: 0, y: 0 }); s = sim.snapshot(); }
    expect(s.status).toBe('victory'); expect(s.time).toBe(D);
    expect(s.result).not.toBeNull();
    expect(s.result!.outcome).toBe('victory'); expect(s.result!.timeSurvived).toBe(D); expect(s.result!.duration).toBe(D);
    expect(s.result!.kills).toBe(0); expect(s.result!.usedRevive).toBe(false); expect(s.result!.usedAdRevive).toBe(false);
    expect(s.result!.stageId).toBe(stageId); expect(s.result!.heroId).toBe('C01');
    const boss = s.enemies.find(e => e.id === bossIdNum);
    expect(boss, '首领在 D 时仍存活于场上').toBeDefined(); expect(boss!.category).toBe('boss'); expect(boss!.hp).toBeGreaterThan(0); expect(finite(boss!.hp)).toBe(true);
    expect(s.adReviveAvailable).toBe(false); expect(s.cards).toEqual([]);
    const snapshotBefore = JSON.stringify(s.result);
    sim.tick({ x: 100, y: -100 }); sim.debugGrantXp(50); sim.applyAdRevive(); sim.giveUpDeathOffer(); sim.markResultSaved(777);
    const after = sim.snapshot();
    expect(after.status).toBe('victory'); expect(after.time).toBe(D); expect(after.result?.outcome).toBe('victory');
    expect(after.result?.totalGold).toBe(777);
    expect({ ...after.result, totalGold: s.result!.totalGold }).toEqual(JSON.parse(snapshotBefore));
  });
});

describe('core-sim 4:00 固定进化宝箱 CHEST02（docs/02 §4/§7、docs/06）', () => {
  it.each([
    // v0.17 DEC-32 / CR-024：三关共用同一精英 EL01；旧 EL02/EL03 已停用。
    ['S01', 'EL01'], ['S02', 'EL01'], ['S03', 'EL01'],
  ])('%s：240 秒无条件生成 1 个 CHEST02 与强化精英；不击怪也生成，宝箱不吸附/不自行开启', (stageId, eliteId) => {
    const sim = make(stageId, { resources: { reroll: 1, skip: 2, banish: 1 } }); sim.debugSetSpawning(false); sim.debugGodMode(true);
    const p0 = sim.snapshot().player;
    const existingElite = sim.debugSpawnEnemy(eliteId, p0.x + 520, p0.y, { hp: 500000, speed: 0, damage: 0 });
    expect(existingElite).toBeGreaterThan(0);
    sim.debugSetTime(239.95);
    let s = sim.snapshot(); expect(s.chests).toEqual([]);
    for (let i = 0; i < 10 && s.time < 240.05; i++) { sim.tick({ x: 0, y: 0 }); s = sim.snapshot(); }
    expect(s.time).toBeGreaterThanOrEqual(240); expect(s.status).toBe('running'); expect(s.player.kills).toBe(0);
    const chests = s.chests.filter(c => c.kind === 'CHEST02');
    expect(chests).toHaveLength(1);
    const chest = chests[0];
    expect(chest.opened).toBe(false); expect(chest.chestId).toBeTruthy(); expect(chest.radius).toBeGreaterThan(0);
    expect(chest.x).toBeGreaterThanOrEqual(0); expect(chest.x).toBeLessThanOrEqual(s.world.width);
    expect(chest.y).toBeGreaterThanOrEqual(0); expect(chest.y).toBeLessThanOrEqual(s.world.height);
    const d0 = Math.hypot(chest.x - s.player.x, chest.y - s.player.y);
    expect(d0).toBeGreaterThan(s.player.radius + chest.radius);
    // 强化精英在同一事件点出现；此前手动放的普通精英仍存活，证明宝箱非击杀奖励。
    expect(s.enemies.find(e => e.id === existingElite)?.hp).toBeGreaterThan(0);
    const enhanced = s.enemies.filter(e => e.enhanced === true);
    expect(enhanced.length).toBeGreaterThanOrEqual(1); expect(enhanced[0].typeId).toBe(eliteId); expect(enhanced[0].category).toBe('elite');
    // 原地静置 1.5 秒：宝箱位置不动、不开、不消失；没有自动吸附或自动结算。
    for (let i = 0; i < 90; i++) sim.tick({ x: 0, y: 0 });
    s = sim.snapshot();
    expect(s.status).toBe('running'); expect(s.time).toBeGreaterThan(241.4);
    const later = s.chests.filter(c => c.kind === 'CHEST02');
    expect(later).toHaveLength(1); expect(later[0].id).toBe(chest.id); expect(later[0].x).toBe(chest.x); expect(later[0].y).toBe(chest.y);
    expect(later[0].opened).toBe(false); expect(s.player.kills).toBe(0);
    expect(s.player.resources).toEqual({ reroll: 1, skip: 2, banish: 1 });
    assertViewInvariants(s);
    // 只有进入玩家半径+宝箱半径的接触范围才开启；开启后必须确认（自动应用结果，不占升级三选一）。
    const beforeContact = s.player.gold; const wBefore = s.player.weapons.map(w => [w.id, w.level]); const pBefore = s.player.passives.map(v => [v.id, v.level]);
    sim.debugSetPlayerPos(chest.x, chest.y); sim.tick({ x: 0, y: 0 });
    s = sim.snapshot(); expect(s.status).toBe('chest'); expect(s.cards).toEqual([]);
    // v0.17 DEC-30：主动接触拾取后，宝箱立即从世界与 snapshot.chests/chestGuides 移除，不留已打开空箱。
    expect(s.chests.some(c => c.id === chest.id)).toBe(false);
    expect(s.chestGuides.some(g => g.chestId === chest.chestId)).toBe(false);
    const res = s.chestResult!; expect(res).not.toBeNull(); expect(res.kind).toBe('CHEST02'); expect(res.chestId).toBe(chest.chestId);
    // 初始 W01 L1、无合格进化：不扣资源、不产生进化；合计结算 2 次自动强化（或等值 60 金币/次）。
    expect(res.evolutions).toEqual([]);
    expect(res.upgrades.length + Math.floor(res.goldConversions / 60)).toBe(2);
    expect(res.goldConversions % 60).toBe(0); expect(res.goldConversions).toBeGreaterThanOrEqual(0);
    expect(s.player.gold).toBe(beforeContact + res.goldConversions);
    expect(s.player.resources).toEqual({ reroll: 1, skip: 2, banish: 1 });
    expect(s.pendingUpgrades).toBe(0); expect(s.time).toBeLessThan(242);
    // 至少有一条武器/被动升级实际生效（金币转换替代另一条时允许只一条）。
    const changedW = s.player.weapons.some(w => { const old = wBefore.find(x => x[0] === w.id); return !old || w.level > (old[1] as number); });
    const changedP = s.player.passives.some(v => { const old = pBefore.find(x => x[0] === v.id); return !old || v.level > (old[1] as number); });
    expect(changedW || changedP).toBe(true);
    expect(s.player.weapons.length).toBeLessThanOrEqual(5); expect(s.player.passives.length).toBeLessThanOrEqual(4);
    const timeFrozen = s.time; sim.tick({ x: 0, y: 0 }); expect(sim.snapshot().time).toBe(timeFrozen);
    sim.confirmChest(); s = sim.snapshot(); expect(s.status).toBe('running'); expect(s.chestResult).toBeNull(); expect(s.pendingUpgrades).toBe(0);
    // 已开箱不重复结算。
    const afterGold = s.player.gold; const afterW = s.player.weapons.map(w => [w.id, w.level, w.cooldownMax]); const afterP = s.player.passives.map(p => [p.id, p.level]);
    sim.tick({ x: 0, y: 0 }); s = sim.snapshot();
    expect(s.chests.some(c => c.id === chest.id)).toBe(false); expect(s.player.gold).toBe(afterGold);
    // 已确认后普通战斗继续，冷却读数会合法流逝；但装备/等级/被动/金币不得再次结算。
    expect(s.player.weapons.map(w => [w.id, w.level, w.cooldownMax])).toEqual(afterW); expect(s.player.passives.map(p => [p.id, p.level])).toEqual(afterP);
  });

  it('到 240 秒时同屏已有 220 个敌人仍必须生成 CHEST02 与强化精英（事件不依赖清怪或同屏余量）', () => {
    const sim = make('S01'); sim.debugSetSpawning(false); sim.debugGodMode(true);
    const p = sim.snapshot().player; let accepted = 0;
    for (let i = 0; i < 260 && accepted < 220; i++) { if (sim.debugSpawnEnemy('E01', p.x + (i % 20) * 30 - 300, p.y + Math.floor(i / 20) * 30 - 180, { hp: 500000, speed: 0, damage: 0 }) >= 0) accepted++; }
    expect(accepted).toBe(220); expect(sim.snapshot().enemies).toHaveLength(220);
    sim.debugSetTime(239.95);
    let s = sim.snapshot();
    for (let i = 0; i < 8 && s.time < 240.05; i++) { sim.tick({ x: 0, y: 0 }); s = sim.snapshot(); }
    expect(s.time).toBeGreaterThanOrEqual(240);
    expect(s.chests.filter(c => c.kind === 'CHEST02')).toHaveLength(1);
    expect(s.enemies.some(e => e.typeId === 'EL01' && e.enhanced === true)).toBe(true);
    assertViewInvariants(s);
  });

  const evoPairs: Array<{ base: string; evo: string; passive: string }> = weaponsConfig.weapons.filter((w: any) => w.form === 'base').map((w: any): { base: string; evo: string; passive: string } => {
    const req = w.evolution_requirement;
    return { base: String(w.id), evo: String(w.evolution_id), passive: String(req.passive_id ?? req.exclusive_passive_any_of[0]) };
  });
  it.each(evoPairs)('单条件进化 $base + $passive L4+L6 → $evo：同槽替换、单等级、不吞被动/资源', ({ base, evo, passive }) => {
    const sim = make('S01', { resources: { reroll: 2, skip: 2, banish: 2 } }); sim.debugSetSpawning(false); sim.debugGodMode(true);
    sim.debugGrantWeapon(base, 6); sim.debugGrantPassive(passive, 4);
    sim.debugSetTime(239.95);
    let s = sim.snapshot();
    for (let i = 0; i < 8 && s.time < 240.05; i++) { sim.tick({ x: 0, y: 0 }); s = sim.snapshot(); }
    const chest = s.chests.find(c => c.kind === 'CHEST02'); expect(chest).toBeDefined();
    const slotsBefore = s.player.weapons.length; const ordinaryBefore = s.player.weapons.filter(w => w.id !== base).map(w => [w.id, w.level, w.cooldownMax]);
    sim.debugSetPlayerPos(chest!.x, chest!.y); sim.tick({ x: 0, y: 0 }); s = sim.snapshot();
    expect(s.status).toBe('chest'); const res = s.chestResult!; expect(res).not.toBeNull();
    expect(res.evolutions.map(e => [e.from, e.to])).toEqual([[base, evo]]);
    expect(res.upgrades).toEqual([]); expect(res.goldConversions).toBe(0); expect(res.extraText.length).toBeGreaterThan(0);
    expect(s.player.weapons).toHaveLength(slotsBefore);
    const evolved = s.player.weapons.find(w => w.id === evo); const baseW = s.player.weapons.find(w => w.id === base);
    expect(baseW).toBeUndefined(); expect(evolved).toBeDefined(); expect(evolved!.level).toBe(1); expect(evolved!.cooldownMax).toBeGreaterThan(0); expect(finite(evolved!.cooldownMax)).toBe(true);
    expect(s.player.weapons.filter(w => w.id !== base && w.id !== evo).map(w => [w.id, w.level, w.cooldownMax])).toEqual(ordinaryBefore);
    expect(s.player.passives).toEqual([{ id: passive, level: 4 }]);
    expect(s.player.resources).toEqual({ reroll: 2, skip: 2, banish: 2 });
    expect(s.player.gold).toBe(0); expect(s.pendingUpgrades).toBe(0);
    sim.confirmChest(); expect(sim.snapshot().status).toBe('running');
  });

  it.each(['SI01', 'SI02', 'SI03', 'SI04'])('W09 专属被动任一 %s 到 L4 均可使 W09 L6 在 4:00 宝箱进化为 WE09（消耗 8 枚环射，不吞 SI）', (si) => {
    const sim = make('S03', { heroId: 'C05' }); sim.debugSetSpawning(false); sim.debugGodMode(true);
    sim.debugGrantWeapon('W09', 6); sim.debugGrantPassive(si, 4); sim.debugSetTime(239.95);
    let s = sim.snapshot();
    for (let i = 0; i < 8 && s.time < 240.05; i++) { sim.tick({ x: 0, y: 0 }); s = sim.snapshot(); }
    const chest = s.chests.find(c => c.kind === 'CHEST02')!; sim.debugSetPlayerPos(chest.x, chest.y); sim.tick({ x: 0, y: 0 }); s = sim.snapshot();
    expect(s.status).toBe('chest'); expect(s.chestResult!.evolutions.map(e => [e.from, e.to])).toEqual([['W09', 'WE09']]);
    expect(s.player.weapons.map(w => [w.id, w.level])).toEqual([['WE09', 1]]);
    expect(s.player.passives).toEqual([{ id: si, level: 4 }]); expect(s.pendingUpgrades).toBe(0);
  });

  it('多个条件同时满足：4:00 宝箱同时进化所有满足条件者，未达级者保持不变；被动不消耗且占槽不超限', () => {
    const sim = make('S01'); sim.debugSetSpawning(false); sim.debugGodMode(true);
    sim.debugGrantWeapon('W01', 6); sim.debugGrantWeapon('W02', 6); sim.debugGrantWeapon('W03', 6); sim.debugGrantWeapon('W04', 5);
    sim.debugGrantPassive('P01', 4); sim.debugGrantPassive('P02', 4); sim.debugGrantPassive('P03', 1); sim.debugGrantPassive('P04', 4);
    sim.debugSetTime(239.95);
    let s = sim.snapshot();
    for (let i = 0; i < 8 && s.time < 240.05; i++) { sim.tick({ x: 0, y: 0 }); s = sim.snapshot(); }
    const chest = s.chests.find(c => c.kind === 'CHEST02')!; sim.debugSetPlayerPos(chest.x, chest.y); sim.tick({ x: 0, y: 0 }); s = sim.snapshot();
    expect(s.status).toBe('chest'); const res = s.chestResult!;
    expect(res.evolutions.map(e => [e.from, e.to]).sort()).toEqual([['W01', 'WE01'], ['W02', 'WE02']]);
    expect(res.upgrades).toEqual([]); expect(res.goldConversions).toBe(0);
    expect(s.player.weapons.map(w => [w.id, w.level])).toEqual([['WE01', 1], ['WE02', 1], ['W03', 6], ['W04', 5]]);
    expect(s.player.passives.map(p => [p.id, p.level])).toEqual([['P01', 4], ['P02', 4], ['P03', 1], ['P04', 4]]);
    expect(s.player.weapons).toHaveLength(4); expect(s.player.passives).toHaveLength(4);
    expect(s.player.resources).toEqual({ reroll: 0, skip: 0, banish: 0 }); expect(s.player.gold).toBe(0);
    // 进化后立即准备新武器（cooldown=0），没有旧武器残弹/残区（debug 接口只读玩家投射物快照；清场后以新 id 再出招）。
    for (const wp of s.player.weapons.filter(w => w.id.startsWith('WE'))) expect(wp.cooldownMax).toBeGreaterThan(0);
    sim.confirmChest(); s = sim.snapshot(); expect(s.status).toBe('running'); assertViewInvariants(s);
  });
});
