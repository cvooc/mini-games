import { describe, expect, it } from 'vitest';
import { createRunSimulation } from '../../../cocos/time-survival/assets/scripts/core/sim/index';
import type { SimulationHandle } from '../../../cocos/time-survival/assets/scripts/core/sim/index';
import { arenaContent } from './arena';

const idle = { x: 0, y: 0 };

function make(seed: number, permanentUpgrades: Record<string, number> = {}): SimulationHandle {
  const sim = createRunSimulation({ seed, stageId: 'S01', heroId: 'C01', content: arenaContent(), startingWeapon: null, permanentUpgrades });
  sim.debugSetSpawning(false);
  return sim;
}

function hitLethally(sim: SimulationHandle, damage = 200): void {
  const s = sim.snapshot();
  sim.debugSpawnEnemy('E01', s.player.x + 20, s.player.y, { hp: 5000, damage, speed: 0 });
  sim.tick(idle);
}

function step(sim: SimulationHandle, ticks: number): void {
  for (let i = 0; i < ticks; i++) sim.tick(idle);
}

describe('player invulnerability and recovery', () => {
  it('blocks contact damage for 0.5s after a hit and then allows the next hit', () => {
    const sim = make(101);
    sim.debugSpawnEnemy('E01', 120, 100, { hp: 5000, damage: 20, speed: 0 });
    sim.tick(idle);
    let s = sim.snapshot();
    expect(s.player.hp).toBe(80);
    expect(s.player.invulnerable).toBeGreaterThan(0.45);
    step(sim, 15); s = sim.snapshot();
    expect(s.player.hp).toBe(80);
    expect(s.player.invulnerable).toBeGreaterThan(0.2);
    step(sim, 20); s = sim.snapshot();
    expect(s.player.hp).toBe(60);
    expect(s.player.invulnerable).toBeGreaterThan(0.3);
    expect(s.events.filter(e => e.type === 'player-hit').every(e => e.amount === 20)).toBe(true);
  });

  it('U02 recovery heals continuously only while below max HP', () => {
    const sim = make(102, { U02: 5 });
    let s = sim.snapshot();
    expect(s.player.stats.recovery).toBeCloseTo(1, 5);
    sim.debugSpawnEnemy('E01', 120, 100, { hp: 5000, damage: 40, speed: 0 });
    sim.tick(idle); s = sim.snapshot();
    expect(s.player.hp).toBe(60);
    sim.debugClearEnemies();
    step(sim, 60); s = sim.snapshot();
    expect(s.player.hp).toBeCloseTo(61, 4);
    expect(s.player.invulnerable).toBeLessThan(1e-9);
    step(sim, 60 * 60); s = sim.snapshot();
    expect(s.player.hp).toBe(100);
    expect(s.status).toBe('running');
  });
});

describe('revival and the death offer', () => {
  it('natural revival consumes U11, restores 50% HP, clears projectiles and grants 1.5s invulnerability', () => {
    const sim = make(103, { U11: 1 });
    expect(sim.snapshot().player.revives).toBe(1);
    hitLethally(sim, 200);
    let s = sim.snapshot();
    expect(s.status).toBe('running');
    expect(s.player.hp).toBe(50);
    expect(s.player.revives).toBe(0);
    expect(s.player.invulnerable).toBeGreaterThan(1.4);
    expect(s.events.some(e => e.type === 'revive' && e.amount === 50)).toBe(true);
    expect(sim.debugState().usedRevive).toBe(true);
    sim.debugClearEnemies();
    step(sim, 60); s = sim.snapshot();
    expect(s.player.invulnerable).toBeGreaterThan(0.3);
    expect(s.player.hp).toBe(50);
    step(sim, 30); s = sim.snapshot();
    expect(s.player.invulnerable).toBeLessThan(1e-9);
    hitLethally(sim, 200); s = sim.snapshot();
    expect(s.status).toBe('dead-offer');
    expect(s.player.hp).toBe(0);
    expect(s.adReviveAvailable).toBe(true);
    sim.giveUpDeathOffer(); s = sim.snapshot();
    expect(s.status).toBe('failed');
    expect(s.result?.usedRevive).toBe(true);
    expect(s.result?.usedAdRevive).toBe(false);
  });

  it('a lethal hit enters a frozen dead-offer, not failed; giveUpDeathOffer records the failed result and saves gold', () => {
    const sim = make(104);
    sim.giveUpDeathOffer();
    expect(sim.snapshot().status).toBe('running');
    hitLethally(sim, 100);
    let s = sim.snapshot();
    expect(s.status).toBe('dead-offer');
    expect(s.player.hp).toBe(0);
    expect(s.result).toBeNull();
    expect(s.cards).toHaveLength(0);
    expect(s.chestResult).toBeNull();
    expect(s.announcement).toBe('DEAD');
    expect(s.adReviveAvailable).toBe(true);
    expect(s.events.some(e => e.type === 'stage-event' && e.key === 'dead-offer')).toBe(true);
    const deadTime = s.time;
    step(sim, 10); s = sim.snapshot();
    expect(s.time).toBe(deadTime);
    expect(s.status).toBe('dead-offer');
    sim.giveUpDeathOffer(); s = sim.snapshot();
    expect(s.status).toBe('failed');
    expect(s.announcement).toBe('RUN FAILED');
    expect(s.result?.outcome).toBe('failed');
    expect(s.result?.timeSurvived).toBeCloseTo(Math.round(deadTime * 100) / 100, 5);
    expect(s.result?.duration).toBe(1200);
    expect(s.result?.kills).toBe(s.player.kills);
    expect(s.result?.level).toBe(s.player.level);
    expect(s.result?.earnedGold).toBe(s.player.gold);
    expect(s.result?.totalGold).toBe(s.result?.earnedGold);
    expect(s.result?.heroId).toBe('C01');
    expect(s.result?.stageId).toBe('S01');
    expect(s.result?.usedRevive).toBe(false);
    expect(s.result?.usedAdRevive).toBe(false);
    expect(s.events.some(e => e.type === 'failed')).toBe(true);
    sim.markResultSaved(123.9); s = sim.snapshot();
    expect(s.result?.totalGold).toBe(123);
    expect(s.result?.earnedGold).toBe(0);
    sim.markResultSaved(-10); s = sim.snapshot();
    expect(s.result?.totalGold).toBe(0);
    const t = s.time; sim.tick(idle); s = sim.snapshot();
    expect(s.time).toBe(t);
    expect(s.status).toBe('failed');
  });

  it('AD01 revive restores 50% HP, clears only enemy projectiles within 250px, grants 1.5s invulnerability and never resets time', () => {
    const sim = make(105);
    sim.debugGodMode(true);
    for (const dx of [160, 400, 600]) sim.debugSpawnEnemy('E06', 100 + dx, 100, { hp: 5000, damage: 0, speed: 0 });
    let s = sim.snapshot();
    let guard = 0;
    while (s.projectiles.filter(p => p.owner === 'enemy').length < 3 && guard < 240) { sim.tick(idle); s = sim.snapshot(); guard++; }
    expect(s.projectiles.filter(p => p.owner === 'enemy').length).toBeGreaterThanOrEqual(3);
    sim.debugGodMode(false);
    sim.debugSpawnEnemy('E01', 120, 100, { hp: 5000, damage: 200, speed: 0 });
    sim.tick(idle); s = sim.snapshot();
    expect(s.status).toBe('dead-offer');
    const deadTime = s.time;
    const before = s.projectiles.filter(p => p.owner === 'enemy');
    const dist = (p: { x: number; y: number }) => Math.hypot(p.x - s.player.x, p.y - s.player.y);
    const near = before.filter(p => dist(p) <= 250);
    const far = before.filter(p => dist(p) > 250);
    expect(near.length).toBeGreaterThanOrEqual(1);
    expect(far.length).toBeGreaterThanOrEqual(2);
    expect(s.player.hp).toBe(0);
    expect(s.adReviveAvailable).toBe(true);
    sim.applyAdRevive(); s = sim.snapshot();
    expect(s.status).toBe('running');
    expect(s.player.hp).toBe(50);
    expect(s.player.invulnerable).toBe(1.5);
    expect(s.time).toBe(deadTime);
    expect(s.adReviveAvailable).toBe(false);
    const after = s.projectiles.filter(p => p.owner === 'enemy');
    expect(after.length).toBe(far.length);
    expect(after.every(p => dist(p) > 250)).toBe(true);
    expect(s.events.some(e => e.type === 'revive' && e.key === 'AD01' && e.amount === 50)).toBe(true);
    sim.applyAdRevive(); s = sim.snapshot();
    expect(s.player.hp).toBe(50);
    expect(s.player.invulnerable).toBe(1.5);
  });

  it('AD01 is a single-use offer: a second death cannot revive and giving up marks usedAdRevive', () => {
    const sim = make(106);
    hitLethally(sim, 200);
    let s = sim.snapshot();
    expect(s.status).toBe('dead-offer');
    expect(s.adReviveAvailable).toBe(true);
    sim.applyAdRevive(); s = sim.snapshot();
    expect(s.status).toBe('running');
    expect(s.player.hp).toBe(50);
    sim.debugClearEnemies();
    step(sim, 90); s = sim.snapshot();
    expect(s.player.invulnerable).toBeLessThan(1e-9);
    expect(s.status).toBe('running');
    hitLethally(sim, 200); s = sim.snapshot();
    expect(s.status).toBe('dead-offer');
    expect(s.adReviveAvailable).toBe(false);
    const t = s.time;
    sim.applyAdRevive(); s = sim.snapshot();
    expect(s.status).toBe('dead-offer');
    expect(s.player.hp).toBe(0);
    expect(s.time).toBe(t);
    sim.giveUpDeathOffer(); s = sim.snapshot();
    expect(s.status).toBe('failed');
    expect(s.result?.usedRevive).toBe(true);
    expect(s.result?.usedAdRevive).toBe(true);
  });

  it('AD01 from a dead-offer at the time limit becomes victory instead of resuming', () => {
    const sim = make(107);
    sim.debugSetTime(1200 - 1 / 60);
    sim.debugSpawnEnemy('E01', 120, 100, { hp: 5000, damage: 300, speed: 0 });
    sim.tick(idle);
    let s = sim.snapshot();
    expect(s.time).toBe(1200);
    expect(s.status).toBe('dead-offer');
    expect(s.result).toBeNull();
    expect(s.adReviveAvailable).toBe(true);
    sim.applyAdRevive(); s = sim.snapshot();
    expect(s.status).toBe('victory');
    expect(s.time).toBe(1200);
    expect(s.result?.outcome).toBe('victory');
    expect(s.result?.timeSurvived).toBe(1200);
    expect(s.result?.duration).toBe(1200);
    expect(s.result?.usedRevive).toBe(true);
    expect(s.result?.usedAdRevive).toBe(true);
    expect(s.events.some(e => e.type === 'revive' && e.key === 'AD01')).toBe(true);
    expect(s.events.some(e => e.type === 'victory')).toBe(true);
    sim.markResultSaved(999.8); s = sim.snapshot();
    expect(s.result?.totalGold).toBe(999);
    expect(s.result?.earnedGold).toBe(s.player.gold);
    expect(s.player.hp).toBe(50);
  });
});

describe('victory at the time limit', () => {
  it('reaching D alive finishes with a populated victory result and freezes the simulation', () => {
    const sim = make(108);
    sim.debugSetTime(1200 - 1 / 60);
    sim.tick(idle);
    let s = sim.snapshot();
    expect(s.status).toBe('victory');
    expect(s.time).toBe(1200);
    expect(s.duration).toBe(1200);
    expect(s.bossTimer).toBe(0);
    expect(s.result?.outcome).toBe('victory');
    expect(s.result?.timeSurvived).toBe(1200);
    expect(s.result?.duration).toBe(1200);
    expect(s.result?.kills).toBe(0);
    expect(s.result?.level).toBe(1);
    expect(s.result?.earnedGold).toBe(0);
    expect(s.result?.totalGold).toBe(0);
    expect(s.result?.heroId).toBe('C01');
    expect(s.result?.stageId).toBe('S01');
    expect(s.result?.usedRevive).toBe(false);
    expect(s.result?.usedAdRevive).toBe(false);
    expect(s.events.some(e => e.type === 'victory')).toBe(true);
    expect(s.announcement).toBe('STAGE CLEAR');
    const t = s.time; sim.tick({ x: 1, y: 1 }); s = sim.snapshot();
    expect(s.time).toBe(t);
    expect(s.status).toBe('victory');
    sim.giveUpDeathOffer();
    expect(sim.snapshot().status).toBe('victory');
    sim.markResultSaved(321.2);
    expect(sim.snapshot().result?.totalGold).toBe(321);
  });
});
