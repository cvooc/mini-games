import { describe, expect, it } from 'vitest';
import { createRunSimulation } from '../../../cocos/time-survival/assets/scripts/core/sim/index';
import type { SimulationHandle } from '../../../cocos/time-survival/assets/scripts/core/sim/index';
import { arenaContent } from './arena';

const idle = { x: 0, y: 0 };

function runCollect(sim: SimulationHandle, ticks: number, input = idle) {
  const events = [];
  let snap = sim.snapshot();
  events.push(...snap.events);
  for (let i = 0; i < ticks; i++) {
    sim.tick(input); snap = sim.snapshot(); events.push(...snap.events);
    if (snap.status !== 'running') break;
  }
  return { events, snap };
}

function arenaSim(seed: number, heroId = 'C01', startingWeapon: string | null = null, content = arenaContent()): SimulationHandle {
  const sim = createRunSimulation({ seed, stageId: 'S01', heroId, content, startingWeapon });
  sim.debugSetSpawning(false);
  return sim;
}

describe('pickups', () => {
  it('ITEM01 is attracted inside the default 160 radius, not outside; C01 floors XP and P08 scales gold', () => {
    let sim = arenaSim(41);
    let s = sim.snapshot();
    expect(s.player.stats.pickupRadius).toBe(160);
    // Distance 90: inside the expanded radius, so the orb flies to the stationary player and is collected.
    sim.debugAddPickup('ITEM01', 190, 100, 3);
    s = runCollect(sim, 30).snap;
    expect(s.player.xp).toBe(3);
    expect(s.pickups.length).toBe(0);
    expect(s.player.x).toBe(100);

    // Distance 200: outside the radius and must stay put until the player walks into range.
    sim.debugAddPickup('ITEM01', 300, 100, 1);
    s = runCollect(sim, 30).snap;
    expect(s.player.xp).toBe(3);
    expect(s.pickups.length).toBe(1);
    expect(s.pickups[0]!.x).toBeCloseTo(300, 8);
    expect(s.pickups[0]!.y).toBeCloseTo(100, 8);
    s = runCollect(sim, 40, { x: 1, y: 0 }).snap;
    expect(s.player.xp).toBe(4);
    expect(s.pickups.length).toBe(0);
    expect(s.player.x).toBeGreaterThan(180);

    sim = arenaSim(42);
    sim.debugGrantPassive('P08', 4);
    s = sim.snapshot();
    expect(s.player.stats.greedPct).toBe(140);
    sim.debugAddPickup('ITEM02', 170, 100, 10);
    s = runCollect(sim, 20).snap;
    expect(s.player.gold).toBe(14);
    expect(s.pickups.length).toBe(0);
  });

  it('ITEM03 heals 25 without overheal and emits the actual healed amount', () => {
    const sim = arenaSim(43);
    sim.debugSpawnEnemy('E01', 120, 100, { damage: 40, speed: 0, hp: 1000 });
    sim.tick(idle);
    let s = sim.snapshot();
    expect(s.player.hp).toBe(60);
    expect(s.player.invulnerable).toBeGreaterThan(0);
    sim.debugClearEnemies();
    sim.debugAddPickup('ITEM03', s.player.x, s.player.y);
    sim.tick(idle); s = sim.snapshot();
    expect(s.player.hp).toBe(85);
    expect(s.events.some(e => e.type === 'heal' && e.amount === 25)).toBe(true);
    sim.debugAddPickup('ITEM03', s.player.x, s.player.y);
    sim.tick(idle); s = sim.snapshot();
    expect(s.player.hp).toBe(100);
    expect(s.events.some(e => e.type === 'heal' && e.amount === 15)).toBe(true);
  });

  it('ITEM04 collects every ITEM01/ITEM02 on the map but not ITEM03 or ITEM05', () => {
    const sim = arenaSim(44);
    sim.debugAddPickup('ITEM01', 400, 100, 2);
    sim.debugAddPickup('ITEM02', 450, 100, 5);
    sim.debugAddPickup('ITEM03', 420, 100);
    sim.debugAddPickup('ITEM05', 430, 100);
    sim.debugAddPickup('ITEM04', 100, 100);
    sim.tick(idle);
    const s = sim.snapshot();
    expect(s.player.xp).toBe(2);
    expect(s.player.gold).toBe(5);
    expect(s.pickups.map(p => p.typeId).sort()).toEqual(['ITEM03', 'ITEM05']);
  });

  it('ITEM05 nukes on-screen enemies and all enemy bullets, then heals 10 during its 90s cooldown', () => {
    const sim = arenaSim(45);
    sim.debugGodMode(true);
    const onId = sim.debugSpawnEnemy('E01', 250, 100, { hp: 5000, damage: 0, speed: 0 });
    const offId = sim.debugSpawnEnemy('E01', 850, 100, { hp: 5000, damage: 0, speed: 0 });
    sim.debugSpawnEnemy('E06', 260, 100, { hp: 5000, damage: 0, speed: 0 });
    let s = sim.snapshot();
    let guard = 0;
    while (!s.projectiles.some(p => p.owner === 'enemy') && guard < 300) { sim.tick(idle); s = sim.snapshot(); guard++; }
    expect(s.projectiles.some(p => p.owner === 'enemy')).toBe(true);
    expect(s.enemies.find(e => e.id === onId)?.hp).toBe(5000);
    expect(s.enemies.find(e => e.id === offId)?.hp).toBe(5000);
    sim.debugAddPickup('ITEM05', s.player.x, s.player.y);
    sim.tick(idle); s = sim.snapshot();
    expect(s.projectiles.filter(p => p.owner === 'enemy').length).toBe(0);
    expect(s.enemies.find(e => e.id === onId)?.hp).toBe(4900);
    expect(s.enemies.find(e => e.id === offId)?.hp).toBe(5000);
    expect(s.events.some(e => e.type === 'explosion' && e.key === 'ITEM05')).toBe(true);

    sim.debugGodMode(false);
    sim.debugSpawnEnemy('E01', s.player.x + 20, s.player.y, { hp: 1000, damage: 20, speed: 0 });
    sim.tick(idle); s = sim.snapshot();
    expect(s.player.hp).toBe(80);
    sim.debugClearEnemies();
    sim.debugAddPickup('ITEM05', s.player.x, s.player.y);
    sim.tick(idle); s = sim.snapshot();
    expect(s.player.hp).toBe(90);
    expect(s.events.some(e => e.type === 'explosion' && e.key === 'ITEM05')).toBe(false);
  });

  it('ITEM06 opens CHEST01 for value < 2 and CHEST02 for value >= 2, pausing on the result', () => {
    let sim = arenaSim(46);
    sim.debugAddPickup('ITEM06', 100, 100);
    sim.tick(idle);
    let s = sim.snapshot();
    expect(s.status).toBe('chest');
    // DEC-30: opening consumes the chest node immediately; the modal owns the result.
    expect(s.chests.length).toBe(0);
    expect(s.chestResult?.kind).toBe('CHEST01');
    expect(s.pickups.length).toBe(0);
    const t = s.time;
    sim.tick(idle); s = sim.snapshot();
    expect(s.time).toBe(t);
    sim.confirmChest(); s = sim.snapshot();
    expect(s.status).toBe('running');
    expect(s.chestResult).toBeNull();

    sim = arenaSim(47);
    sim.debugAddPickup('ITEM06', 100, 100, 2);
    sim.tick(idle); s = sim.snapshot();
    expect(s.status).toBe('chest');
    expect(s.chestResult?.kind).toBe('CHEST02');
    sim.confirmChest(); s = sim.snapshot();
    expect(s.status).toBe('running');
    expect(s.chestResult).toBeNull();
  });

  it('caps pickups at 300, merging same-type additions at the cap', () => {
    const sim = arenaSim(48);
    for (let i = 0; i < 300; i++) expect(sim.debugAddPickup('ITEM01', 900, 900, 1)).toBeGreaterThanOrEqual(0);
    let s = sim.snapshot();
    expect(s.pickups.length).toBe(300);
    expect(sim.debugAddPickup('ITEM01', 900, 900, 5)).toBeGreaterThanOrEqual(0);
    s = sim.snapshot();
    expect(s.pickups.length).toBe(300);
    expect(sim.debugAddPickup('ITEM02', 900, 900, 1)).toBe(-1);
    expect(sim.snapshot().pickups.length).toBe(300);
  });

  it('mercy auto-collects its dropped ITEM03 below 30% HP once and refreshes it every 60s', () => {
    const sim = arenaSim(49);
    sim.debugSpawnEnemy('E01', 120, 100, { damage: 80, speed: 0, hp: 1000 });
    sim.tick(idle);
    let s = sim.snapshot();
    expect(s.player.hp).toBe(20);
    sim.debugClearEnemies();
    sim.debugSetTime(61);
    let seenMercy = 0; let healedFor25 = 0;
    for (let i = 0; i < 75; i++) {
      sim.tick(idle); s = sim.snapshot();
      for (const e of s.events) {
        if (e.type === 'stage-event' && e.key === 'mercy:ITEM03') seenMercy++;
        if (e.type === 'heal' && e.amount === 25) healedFor25++;
      }
    }
    expect(seenMercy).toBe(1);
    // The 55–80 px mercy drop is inside the 160 px pickup radius, so ITEM03 triggers once and is consumed.
    expect(s.player.hp).toBe(45);
    expect(healedFor25).toBe(1);
    expect(s.pickups.filter(p => p.typeId === 'ITEM03')).toHaveLength(0);

    // Keep an out-of-range ITEM03 on the field, get wounded again, then wait for the 60 s mercy refresh.
    const farOrbId = sim.debugAddPickup('ITEM03', 800, 800);
    expect(sim.snapshot().pickups.find(p => p.id === farOrbId)).toBeTruthy();
    sim.debugSpawnEnemy('E01', s.player.x + 20, s.player.y, { damage: 20, speed: 0, hp: 1000 });
    sim.tick(idle); s = sim.snapshot();
    expect(s.player.hp).toBe(25);
    sim.debugClearEnemies();
    sim.debugSetTime(122);
    seenMercy = 0;
    for (let i = 0; i < 65; i++) { sim.tick(idle); s = sim.snapshot(); if (s.events.some(e => e.type === 'stage-event' && e.key === 'mercy:ITEM03')) seenMercy++; }
    expect(seenMercy).toBe(1);
    // The existing far pickup was refreshed to the near point and auto-collected once: no second ITEM03 appeared.
    expect(s.player.hp).toBe(50);
    expect(s.pickups.some(p => p.id === farOrbId)).toBe(false);
    expect(s.pickups.filter(p => p.typeId === 'ITEM03')).toHaveLength(0);
  });
});

describe('chest rewards and modal', () => {
  it('CHEST01 pauses the clock, shows a real applied upgrade, and confirmChest returns to running', () => {
    const sim = arenaSim(51, 'C01', 'W01');
    sim.debugSpawnChest('CHEST01', 100, 100);
    sim.tick(idle);
    let s = sim.snapshot();
    expect(s.status).toBe('chest');
    expect(s.result).toBeNull();
    expect(s.cards).toHaveLength(0);
    const cr = s.chestResult!;
    expect(cr.kind).toBe('CHEST01');
    expect(cr.upgrades.length).toBe(1);
    expect(cr.goldConversions).toBe(0);
    expect(cr.evolutions).toHaveLength(0);
    const up = cr.upgrades[0]!;
    const w = s.player.weapons.find(x => x.id === up.itemId);
    const p = s.player.passives.find(x => x.id === up.itemId);
    expect(w ? w.level : p?.level).toBe(up.level);
    expect(s.chests.length).toBe(0);
    const t = s.time;
    sim.tick(idle); s = sim.snapshot();
    expect(s.time).toBe(t);
    sim.confirmChest(); s = sim.snapshot();
    expect(s.status).toBe('running');
    expect(s.chestResult).toBeNull();
    expect(s.cards).toHaveLength(0);
    sim.confirmChest();
    expect(sim.snapshot().status).toBe('running');
    sim.tick(idle); s = sim.snapshot();
    expect(s.time).toBeGreaterThan(t);
  });

  it('CHEST01 with a pending level-up queues the draft until after confirmChest', () => {
    const sim = arenaSim(52, 'C01', 'W01');
    sim.debugSpawnChest('CHEST01', 100, 100);
    sim.tick(idle);
    let s = sim.snapshot();
    expect(s.status).toBe('chest');
    sim.debugGrantXp(5);
    s = sim.snapshot();
    expect(s.status).toBe('chest');
    expect(s.pendingUpgrades).toBe(1);
    expect(s.cards).toHaveLength(0);
    sim.confirmChest(); s = sim.snapshot();
    expect(s.status).toBe('upgrade');
    expect(s.chestResult).toBeNull();
    expect(s.cards).toHaveLength(3);
    expect(s.pendingUpgrades).toBe(1);
  });

  it('CHEST01 converts an empty candidate pool to 60 gold per pull', () => {
    const content = arenaContent();
    content.heroes.C01 = { ...content.heroes.C01!, weaponPool: [], passivePool: [], exclusiveCards: [] };
    const sim = createRunSimulation({ seed: 53, stageId: 'S01', heroId: 'C01', content, startingWeapon: null });
    sim.debugSetSpawning(false);
    sim.debugSpawnChest('CHEST01', 100, 100);
    sim.tick(idle);
    let s = sim.snapshot();
    expect(s.status).toBe('chest');
    expect(s.chestResult!.upgrades).toHaveLength(0);
    expect(s.chestResult!.goldConversions).toBe(60);
    expect(s.player.gold).toBe(60);
    sim.confirmChest(); s = sim.snapshot();
    expect(s.status).toBe('running');
    expect(s.player.gold).toBe(60);
  });

  it('CHEST02 evolves all eligible weapons at L6 with their paired L4 passive', () => {
    const sim = arenaSim(54, 'C01', 'W01');
    sim.debugGrantWeapon('W01', 6);
    sim.debugGrantWeapon('W02', 6);
    sim.debugGrantPassive('P01', 4);
    sim.debugGrantPassive('P02', 4);
    sim.debugSpawnChest('CHEST02', 100, 100);
    sim.tick(idle);
    let s = sim.snapshot();
    expect(s.status).toBe('chest');
    const cr = s.chestResult!;
    expect(cr.kind).toBe('CHEST02');
    expect(cr.evolutions.map(e => [e.from, e.to])).toEqual([['W01', 'WE01'], ['W02', 'WE02']]);
    expect(cr.upgrades).toHaveLength(0);
    expect(s.player.weapons.map(w => [w.id, w.level])).toEqual([['WE01', 1], ['WE02', 1]]);
    expect(s.events.some(e => e.type === 'evolve' && e.key === 'WE01')).toBe(true);
    sim.confirmChest(); s = sim.snapshot();
    expect(s.status).toBe('running');
    expect(s.player.weapons.map(w => w.id)).toEqual(['WE01', 'WE02']);
  });

  it('CHEST02 with no eligible weapon falls back to two automatic upgrades', () => {
    const sim = arenaSim(55, 'C01', 'W01');
    sim.debugGrantWeapon('W01', 6);
    sim.debugSpawnChest('CHEST02', 100, 100);
    sim.tick(idle);
    const s = sim.snapshot();
    expect(s.status).toBe('chest');
    const cr = s.chestResult!;
    expect(cr.evolutions).toHaveLength(0);
    expect(cr.upgrades).toHaveLength(2);
    expect(cr.goldConversions).toBe(0);
    expect(cr.upgrades.map(u => u.itemId)).not.toContain('W01');
    for (const up of cr.upgrades) {
      const w = s.player.weapons.find(x => x.id === up.itemId);
      const p = s.player.passives.find(x => x.id === up.itemId);
      expect(w ? w.level : p?.level).toBe(up.level);
    }
  });

  it('CHEST02 converts both fallback pulls to 120 gold when the candidate pool is empty', () => {
    const content = arenaContent();
    content.heroes.C01 = { ...content.heroes.C01!, weaponPool: [], passivePool: [], exclusiveCards: [] };
    const sim = createRunSimulation({ seed: 56, stageId: 'S01', heroId: 'C01', content, startingWeapon: 'W01' });
    sim.debugSetSpawning(false);
    sim.debugGrantWeapon('W01', 6);
    sim.debugSpawnChest('CHEST02', 100, 100);
    sim.tick(idle);
    const s = sim.snapshot();
    expect(s.status).toBe('chest');
    const cr = s.chestResult!;
    expect(cr.evolutions).toHaveLength(0);
    expect(cr.upgrades).toHaveLength(0);
    expect(cr.goldConversions).toBe(120);
    expect(s.player.gold).toBe(120);
    sim.confirmChest();
    expect(sim.snapshot().status).toBe('running');
  });

  it('CHEST01 bonus draw chance follows the 125/150 luck thresholds statistically', () => {
    const content = arenaContent();
    const trials = 180;
    const extras = (level: number, u09: number): { sum: number; expectedLuck: number } => {
      let sum = 0;
      for (let i = 0; i < trials; i++) {
        const sim = createRunSimulation({ seed: 1000 + i + level * 10000 + u09 * 100000, stageId: 'S01', heroId: 'C01', content,
          permanentUpgrades: u09 > 0 ? { U09: u09 } : {} });
        sim.debugSetSpawning(false);
        if (level > 0) sim.debugGrantPassive('P04', level);
        let s = sim.snapshot();
        sim.debugSpawnChest('CHEST01', s.player.x, s.player.y);
        sim.tick(idle); s = sim.snapshot();
        expect(s.status).toBe('chest');
        const cr = s.chestResult!;
        expect(cr.kind).toBe('CHEST01');
        expect(cr.upgrades.length).toBeGreaterThanOrEqual(1);
        sum += cr.upgrades.length - 1;
      }
      return { sum, expectedLuck: level === 0 ? 100 : level === 3 ? 130 : 155 };
    };
    const base = extras(0, 0);
    const mid = extras(3, 0);
    const high = extras(4, 3);
    expect(base.expectedLuck).toBe(100);
    expect(mid.expectedLuck).toBe(130);
    expect(high.expectedLuck).toBe(155);
    expect(base.sum).toBe(0);
    expect(mid.sum).toBeGreaterThan(20);
    expect(mid.sum).toBeLessThan(75);
    expect(high.sum).toBeGreaterThan(60);
    expect(high.sum).toBeGreaterThan(mid.sum + 15);
  });

  it('elite, enhanced-elite and boss kills drop one, two and one boss chest respectively', () => {
    let sim = arenaSim(57);
    sim.debugGodMode(true);
    sim.debugSpawnEnemy('EL01', 200, 200);
    sim.debugKillAllEnemies();
    let s = sim.snapshot();
    expect(s.chests.filter(c => c.kind === 'CHEST01').length).toBe(1);
    expect(s.chests.filter(c => c.kind === 'CHEST02').length).toBe(0);

    sim = arenaSim(58);
    sim.debugGodMode(true);
    sim.debugSpawnEnemy('EL01', 200, 200, { enhanced: true });
    sim.debugKillAllEnemies();
    s = sim.snapshot();
    expect(s.chests.filter(c => c.kind === 'CHEST01').length).toBe(2);

    sim = arenaSim(59);
    sim.debugGodMode(true);
    sim.debugSpawnEnemy('B01', 200, 200);
    sim.debugKillAllEnemies();
    s = sim.snapshot();
    expect(s.chests.filter(c => c.kind === 'CHEST02').length).toBe(1);
    expect(s.chests.filter(c => c.kind === 'CHEST01').length).toBe(0);
  });
});
