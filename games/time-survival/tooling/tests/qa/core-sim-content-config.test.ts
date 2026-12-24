/**
 * 独立 QA 回归（docs/17 数据驱动、docs/02 数值单源、docs/06 波次/时限）。
 * 真实 config/*.json 是产品数据源；createSimContent 不能只接受旧扁平字段然后静默回退 builtin。
 * 为区分“读取配置”与“恰好同值”，每个领域在配置深拷贝上注入可识别哨兵；不改生产文件。
 * docs/17：配置是可替换的显式数据边界；未知 schema 必须显式失败或正确适配，不能静默丢弃。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createRunSimulation, createSimContent, type SimulationHandle } from '../../../cocos/time-survival/assets/scripts/core/sim/index';

const projectRoot = resolve(__dirname, '../../..');
function loadConfig(name: string): any { return JSON.parse(readFileSync(resolve(projectRoot, `config/${name}.json`), 'utf8')); }
function clone<T>(v: T): T { return JSON.parse(JSON.stringify(v)) as T; }
function simWith(content: ReturnType<typeof createSimContent>, stageId = 'S01'): SimulationHandle {
  return createRunSimulation({ seed: 0x0c0f16, stageId, content, heroId: 'C01' });
}

describe('QA createSimContent 消费真实 config schema（非旧扁平模拟数据）', () => {
  it('weapons：levels[].base_damage/cooldown_seconds 驱动武器实例冷却与实际伤害，而非回退 builtin', () => {
    const raw = loadConfig('weapons');
    const base = raw.weapons.find((w: any) => w.id === 'W01');
    expect(base?.levels?.[0]?.base_damage, '真实 weapons.json 必须包含 W01 的分级数值').toBeTypeOf('number');
    const modified = clone(raw);
    const w01 = modified.weapons.find((w: any) => w.id === 'W01');
    w01.levels[0].base_damage = 317;
    w01.levels[0].cooldown_seconds = 7.5;
    w01.tags.push('QA_SENTINEL_TAG');
    const content = createSimContent({ weapons: modified });
    expect(content.weapons.W01.levels?.[0]?.baseDamage, '顶层 base_damage 哨兵未被真实 levels schema 覆盖').toBe(317);
    expect(content.weapons.W01.levels?.[0]?.cooldownSeconds).toBe(7.5);
    // 语义校验：武器上手后的公开冷却与配置一致，而非仅检查适配器字段。
    const sim = simWith(content);
    sim.debugGrantWeapon('W01', 1);
    const w = sim.snapshot().player.weapons.find(x => x.id === 'W01');
    expect(w).toBeDefined();
    expect(w!.cooldownMax).toBeCloseTo(7.5, 6);
  });

  it('weapons：W01 注入伤害在真实开火命中 E01 时生效', () => {
    const modified = clone(loadConfig('weapons'));
    const w01 = modified.weapons.find((w: any) => w.id === 'W01');
    w01.levels[0].base_damage = 317;
    const content = createSimContent({ weapons: modified });
    const sim = simWith(content);
    sim.debugSetSpawning(false);
    const p = sim.snapshot().player;
    // W01 是近身扇形：将高血低速 E01 放在玩家正前方/重叠处，让自动攻击真实结算。
    sim.debugSpawnEnemy('E01', p.x + 30, p.y, { hp: 1000, speed: 0 });
    let minHp = 1000;
    for (let i = 0; i < 120; i++) { sim.tick({ x: 0, y: 0 }); const e = sim.snapshot().enemies.find(x => x.typeId === 'E01'); if (e) minHp = Math.min(minHp, e.hp); }
    expect(minHp, '若配置伤害317被读取，1000血目标应明显掉血而非仍按内置12伤').toBeLessThanOrEqual(683);
  });

  it('passives：P01 levels[].effects 的 add_percent 驱动 mightPct', () => {
    const modified = clone(loadConfig('passives'));
    const p01 = modified.passives.find((p: any) => p.id === 'P01');
    expect(p01?.levels?.[0]?.effects?.[0]?.attribute).toBe('ATTR_MIGHT');
    p01.levels[0].effects[0].value = 0.37;
    const content = createSimContent({ passives: modified });
    const sim = simWith(content);
    sim.debugGrantPassive('P01', 1);
    expect(sim.snapshot().player.stats.mightPct, 'P01 L1 生效应为 100+0.37*100=137；当前实际可能仍旧内置110').toBeCloseTo(137, 6);
  });

  it('enemies：E01 base_stats / collision_radius_px 驱动真实生成实例', () => {
    const modified = clone(loadConfig('enemies'));
    const e01 = modified.enemies.find((e: any) => e.id === 'E01');
    e01.base_stats.hp = 4321;
    e01.base_stats.move_speed_px_s = 77;
    e01.base_stats.xp = 9;
    e01.collision_radius_px = 27;
    const content = createSimContent({ enemies: modified });
    expect(content.enemies.E01.hp).toBe(4321);
    expect(content.enemies.E01.speed).toBe(77);
    expect(content.enemies.E01.xp).toBe(9);
    expect(content.enemies.E01.radius).toBe(27);
    const sim = simWith(content);
    sim.debugSetSpawning(false);
    sim.debugSpawnEnemy('E01', sim.snapshot().player.x + 100, sim.snapshot().player.y);
    const e = sim.snapshot().enemies.find(x => x.typeId === 'E01');
    expect(e?.maxHp).toBe(4321);
    expect(e?.hp).toBe(4321);
    expect(e?.speed).toBe(77);
    expect(e?.radius).toBe(27);
  });

  it('maps：M01 world.width/height 与 spawn.x/y 驱动模拟世界和出生点', () => {
    const modified = clone(loadConfig('maps'));
    const m01 = modified.maps.find((m: any) => m.id === 'M01');
    m01.world.width = 4123;
    m01.world.height = 2345;
    m01.spawn.x = 999;
    m01.spawn.y = 888;
    const content = createSimContent({ maps: modified });
    expect(content.maps.M01.width).toBe(4123);
    expect(content.maps.M01.height).toBe(2345);
    expect(content.maps.M01.spawnX).toBe(999);
    expect(content.maps.M01.spawnY).toBe(888);
    const s = simWith(content).snapshot();
    expect(s.world.width).toBe(4123);
    expect(s.world.height).toBe(2345);
    expect(s.player.x).toBe(999);
    expect(s.player.y).toBe(888);
  });

  it('stages：S01 time_limit_s 与时间轴 4:00 宝箱事件由配置驱动并实际到点结算', () => {
    const modified = clone(loadConfig('stages'));
    const s01 = modified.stages.find((s: any) => s.id === 'S01');
    s01.time_limit_s = 831;
    const fixed = s01.events.find((e: any) => e.type === 'fixed_chest_spawn');
    expect(fixed?.at_s).toBe(240);
    fixed.at_s = 333;
    fixed.chest_id = 'CHEST02';
    const content = createSimContent({ stages: modified });
    expect(content.stages.S01.duration).toBe(831);
    const sim = simWith(content);
    expect(sim.snapshot().duration).toBe(831);
    sim.debugGodMode(true);
    sim.debugSetSpawning(false);
    sim.debugSetTime(332.95);
    for (let i = 0; i < 6; i++) sim.tick({ x: 0, y: 0 });
    expect(sim.snapshot().chests.some(c => c.kind === 'CHEST02'), '真实 stages 事件在注入的 at_s=333 才应生成固定进化宝箱').toBe(true);
    sim.debugSetTime(831);
    sim.tick({ x: 0, y: 0 });
    expect(sim.snapshot().status).toBe('victory');
    expect(sim.snapshot().result?.timeSurvived).toBe(831);
  });
});