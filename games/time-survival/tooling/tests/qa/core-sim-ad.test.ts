/**
 * 独立 QA：AD01 规则与本局复活（docs/01 §8.2/§11、docs/02 §1.4/§7.5、docs/13 §5.13.4–5.13.5/§7.5）。
 * 只通过公开 SimulationHandle 与真实致死接触驱动，不读取内部状态。
 */
import { describe, expect, it } from 'vitest';
import { createBuiltinContent, createRunSimulation, type SimulationHandle, type RunSnapshot } from '../../../cocos/time-survival/assets/scripts/core/sim/index';

function make(extra: Record<string, unknown> = {}): SimulationHandle {
  const sim = createRunSimulation({ seed: 0x0ad01, stageId: 'S01', content: createBuiltinContent(), ...extra });
  sim.debugSetSpawning(false);
  sim.debugClearWeapons();
  return sim;
}
function lethalEnemy(sim: SimulationHandle, damage = 999): void {
  const p = sim.snapshot().player;
  sim.debugSpawnEnemy('E01', p.x, p.y, { hp: 1e9, damage, speed: 0 });
}
function drain(sim: SimulationHandle): void { sim.snapshot(); }
function state(sim: SimulationHandle) {
  const s = sim.snapshot(); const d = sim.debugState();
  return { status: s.status, time: s.time, hp: s.player.hp, maxHp: s.player.maxHp, revives: s.player.revives, invulnerable: s.player.invulnerable, usedRevive: d.usedRevive, usedAdRevive: d.usedAdRevive, adReviveAvailable: s.adReviveAvailable };
}

describe('核心模拟 AD01 死亡与复活规则', () => {
  it('致命接触停在 dead-offer 而非自动失败；等待时不自动播放/推进、无副作用；apply 前无资格', () => {
    const sim = make();
    const ready = sim.snapshot();
    expect(ready.adReviveAvailable).toBe(false);
    expect(ready.player.hp).toBe(100);
    expect(ready.player.revives).toBe(0);
    sim.applyAdRevive(); // 非死亡态：不复活
    expect(sim.snapshot().player.hp).toBe(100);
    drain(sim);
    const beforeSpawn = sim.snapshot();
    sim.applyAdRevive();
    const after = sim.snapshot();
    expect(after.player.hp).toBe(beforeSpawn.player.hp);
    expect(after.status).toBe(beforeSpawn.status);
    expect(sim.debugState().usedAdRevive).toBe(false);
    lethalEnemy(sim);
    sim.tick({ x: 0, y: 0 });
    let s = sim.snapshot();
    expect(s.status).toBe('dead-offer');
    expect(s.player.hp).toBe(0);
    expect(s.adReviveAvailable).toBe(true);
    expect(sim.debugState().usedAdRevive).toBe(false);
    expect(sim.debugState().usedRevive).toBe(false);
    expect(s.result).toBeNull();
    const frozen = state(sim);
    for (let i = 0; i < 30; i++) sim.tick({ x: 1, y: 0 }); // 等待不是广告成功
    drain(sim);
    expect(state(sim)).toEqual(frozen);
    // 没有自动复活为 running/victory
    s = sim.snapshot();
    expect(s.status).toBe('dead-offer');
    expect(s.result).toBeNull();
    expect(s.player.hp).toBe(0);
  });

  it('AD01 成功一次：半血、1.5s 无敌、清敌弹、不计免费复活、不重置计时；二次死亡不再提供且重复调用无效', () => {
    const sim = make();
    sim.debugSetTime(123.4);
    lethalEnemy(sim);
    sim.tick({ x: 0, y: 0 });
    let s = sim.snapshot();
    expect(s.status).toBe('dead-offer');
    const deathTime = s.time;
    expect(deathTime).toBeGreaterThan(123.4);
    expect(deathTime).toBeLessThan(123.5);
    sim.applyAdRevive();
    s = sim.snapshot();
    expect(s.status).toBe('running');
    expect(s.player.hp).toBe(50);
    expect(s.player.maxHp).toBe(100);
    expect(s.player.invulnerable).toBe(1.5);
    expect(s.player.revives).toBe(0);
    expect(sim.debugState().usedRevive).toBe(true);
    expect(sim.debugState().usedAdRevive).toBe(true);
    expect(s.adReviveAvailable).toBe(false);
    expect(s.time).toBe(deathTime); // 成功当刻不推进一步、不回退
    expect(s.result).toBeNull();
    expect(s.player.weapons).toEqual([]);
    // 无敌期内受击不掉血
    for (let i = 0; i < 30; i++) sim.tick({ x: 0, y: 0 });
    s = sim.snapshot();
    expect(s.status).toBe('running');
    expect(s.player.hp).toBe(50);
    expect(s.player.invulnerable).toBeCloseTo(1.0, 6);
    // 让敌人存活并等无敌结束后再次致死
    for (let i = 0; i < 70 && sim.snapshot().status === 'running'; i++) sim.tick({ x: 0, y: 0 });
    s = sim.snapshot();
    expect(s.status).toBe('dead-offer');
    expect(s.player.hp).toBe(0);
    expect(sim.debugState().usedAdRevive).toBe(true);
    expect(sim.debugState().usedRevive).toBe(true);
    expect(s.adReviveAvailable).toBe(false); // 已成功用过一次
    expect(s.result).toBeNull();
    const frozen = state(sim);
    sim.applyAdRevive(); // 重复成功回调/第二个入口必须无奖励
    drain(sim);
    expect(state(sim)).toEqual(frozen);
    expect(sim.snapshot().result).toBeNull();
    sim.giveUpDeathOffer();
    s = sim.snapshot();
    expect(s.status).toBe('failed');
    expect(s.result?.outcome).toBe('failed');
    expect(sim.debugState().usedAdRevive).toBe(true);
    expect(sim.debugState().usedRevive).toBe(true);
  });

  it('放弃死亡覆盖层只产生一次 failed；后续 tick/apply/再次放弃不改结果', () => {
    const sim = make();
    lethalEnemy(sim);
    sim.tick({ x: 0, y: 0 });
    expect(sim.snapshot().status).toBe('dead-offer');
    sim.giveUpDeathOffer();
    let s = sim.snapshot();
    expect(s.status).toBe('failed');
    expect(s.result?.outcome).toBe('failed');
    expect(sim.debugState().usedAdRevive).toBe(false);
    expect(sim.debugState().usedRevive).toBe(false);
    expect(s.adReviveAvailable).toBe(false);
    const saved = JSON.stringify(s.result);
    sim.giveUpDeathOffer();
    sim.applyAdRevive();
    for (let i = 0; i < 5; i++) sim.tick({ x: 0, y: 0 });
    s = sim.snapshot();
    expect(s.status).toBe('failed');
    expect(JSON.stringify(s.result)).toBe(saved);
  });

  it('D 同帧致死后等待冻结：AD01 成功立即定稿 victory；另外同帧放弃定稿 failed，均只一个结果', () => {
    const sim = make();
    // v0.17 DEC-32：三关统一 20:00（1200 s）；期望时长来自 run snapshot 并明确锁定新规则。
    const D = sim.snapshot().duration;
    expect(D).toBe(1200);
    sim.debugSetTime(D - 1 / 60);
    lethalEnemy(sim);
    sim.tick({ x: 0, y: 0 }); // time 到达 D 同时致命接触
    let s = sim.snapshot();
    expect(s.time).toBe(D);
    expect(s.duration).toBe(D);
    expect(s.status).toBe('dead-offer'); // 免费复活未救回 → 死亡覆盖层优先于自动通关
    expect(s.result).toBeNull();
    expect(s.adReviveAvailable).toBe(true);
    const held = state(sim);
    for (let i = 0; i < 15; i++) sim.tick({ x: 1, y: 1 });
    drain(sim);
    expect(state(sim)).toEqual(held);
    expect(sim.snapshot().time).toBe(D);
    sim.applyAdRevive();
    s = sim.snapshot();
    expect(s.status).toBe('victory');
    expect(s.result?.outcome).toBe('victory');
    expect(s.result?.timeSurvived).toBe(D);
    expect(s.result?.duration).toBe(D);
    expect(s.result?.earnedGold).toBe(s.player.gold);
    expect(s.result?.totalGold).toBe(s.player.gold);
    expect(s.player.hp).toBe(50);
    expect(sim.debugState().usedRevive).toBe(true);
    expect(sim.debugState().usedAdRevive).toBe(true);
    expect(s.adReviveAvailable).toBe(false);
    const frozen = JSON.stringify(s.result);
    sim.applyAdRevive();
    sim.giveUpDeathOffer();
    for (let i = 0; i < 10; i++) sim.tick({ x: 0, y: 0 });
    expect(JSON.stringify(sim.snapshot().result)).toBe(frozen);
    expect(sim.snapshot().status).toBe('victory');
    // 独立对照：同帧死亡后主动放弃
    const quit = make();
    quit.debugSetTime(D - 1 / 60);
    lethalEnemy(quit);
    quit.tick({ x: 0, y: 0 });
    expect(quit.snapshot().status).toBe('dead-offer');
    quit.giveUpDeathOffer();
    const q = quit.snapshot();
    expect(q.status).toBe('failed');
    expect(q.result?.outcome).toBe('failed');
    expect(q.result?.timeSurvived).toBe(D);
    expect(quit.debugState().usedRevive).toBe(false);
    expect(quit.debugState().usedAdRevive).toBe(false);
    expect(q.adReviveAvailable).toBe(false);
  });

  it('U11 免费复活优先：首次致命接触自动消耗、不出 AD01 机会也不计 AD01；免费复活耗尽后再次致死可按规则获得一次 AD01', () => {
    const sim = make({ permanentUpgrades: { U11: 1 } });
    lethalEnemy(sim);
    sim.tick({ x: 0, y: 0 });
    let s = sim.snapshot();
    expect(s.player.maxHp).toBe(100);
    expect(s.player.stats.revival).toBe(1);
    expect(s.status).toBe('running');
    expect(s.player.hp).toBe(50);
    expect(s.player.invulnerable).toBe(1.5);
    expect(s.player.revives).toBe(0);
    expect(sim.debugState().usedRevive).toBe(true);
    expect(sim.debugState().usedAdRevive).toBe(false);
    expect(s.adReviveAvailable).toBe(false);
    expect(s.result).toBeNull();
    // 用无敌窗口之外继续：先神模式烧掉无敌时间，避免再次立即死亡
    sim.debugSetSpawning(false);
    // 移走敌人会消灭接触，不清除直接开神模式
    sim.debugGodMode(true);
    for (let i = 0; i < 95; i++) sim.tick({ x: 0, y: 0 });
    expect(sim.snapshot().status).toBe('running');
    expect(sim.snapshot().player.hp).toBe(50);
    expect(sim.snapshot().player.invulnerable).toBe(0);
    sim.debugGodMode(false);
    sim.tick({ x: 0, y: 0 });
    s = sim.snapshot();
    expect(s.status).toBe('dead-offer');
    expect(s.player.hp).toBe(0);
    expect(s.adReviveAvailable).toBe(true); // 免费复活已消耗、本局未成功用过 AD01
    expect(sim.debugState().usedRevive).toBe(true);
    expect(sim.debugState().usedAdRevive).toBe(false);
    sim.applyAdRevive();
    s = sim.snapshot();
    expect(s.status).toBe('running');
    expect(s.player.hp).toBe(50);
    expect(s.player.invulnerable).toBe(1.5);
    expect(sim.debugState().usedRevive).toBe(true);
    expect(sim.debugState().usedAdRevive).toBe(true);
    expect(s.adReviveAvailable).toBe(false);
  });

  it('clears the terminal death banner before resuming after an ad revive', () => {
    const sim = make();
    lethalEnemy(sim);
    sim.tick({ x: 0, y: 0 });
    let s = sim.snapshot();
    expect(s.status).toBe('dead-offer');
    expect(s.announcement).toBe('DEAD');
    sim.applyAdRevive();
    s = sim.snapshot();
    expect(s.status).toBe('running');
    expect(s.player.hp).toBeGreaterThan(0);
    expect(s.announcement ?? null).toBeNull();
    for (let i = 0; i < 30; i += 1) sim.tick({ x: 0, y: 0 });
    expect(sim.snapshot().announcement ?? null).toBeNull();
  });
});
