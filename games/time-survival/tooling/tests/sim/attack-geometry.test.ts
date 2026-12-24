import { describe, expect, it } from 'vitest';
import { createRunSimulation } from '../../../cocos/time-survival/assets/scripts/core/sim/index';
import type { RunEventView, RunSnapshot, SimulationHandle, ZoneView } from '../../../cocos/time-survival/assets/scripts/core/sim/index';
import { arenaContent } from './arena';

const idle = { x: 0, y: 0 };
const CENTER = { x: 500, y: 500 };
const targetRadius = arenaContent().enemies.E01!.radius;
const BASE_HP = 1_000_000;

function combatSim(weaponId: 'W01' | 'WE01', level: number, seed: number): SimulationHandle {
  const sim = createRunSimulation({ seed, stageId: 'S01', heroId: 'C02', content: arenaContent(), startingWeapon: null });
  sim.debugSetSpawning(false);
  sim.debugGodMode(true);
  sim.debugClearWeapons();
  sim.debugSetPlayerPos(CENTER.x, CENTER.y);
  sim.debugGrantWeapon(weaponId, level);
  return sim;
}

function spawnAt(sim: SimulationHandle, distance: number, angle: number): number {
  const id = sim.debugSpawnEnemy('E01', CENTER.x + Math.cos(angle) * distance, CENTER.y + Math.sin(angle) * distance, { hp: BASE_HP, damage: 0, speed: 0 });
  expect(id).toBeGreaterThanOrEqual(0);
  return id;
}

/** Tick until the weapon's first shot. Snapshot() drains events, so accumulate each tick exactly once. */
function firstFire(sim: SimulationHandle): { snap: RunSnapshot; events: RunEventView[] } {
  const events: RunEventView[] = [];
  let snap = sim.snapshot();
  for (let i = 0; i < 30; i++) {
    sim.tick(idle);
    snap = sim.snapshot();
    events.push(...snap.events);
    if (snap.events.some(e => e.type === 'weapon-fire')) return { snap, events };
  }
  throw new Error('weapon did not fire in 30 ticks');
}

function hpOf(snap: RunSnapshot, id: number): number {
  const enemy = snap.enemies.find(e => e.id === id);
  expect(enemy, 'enemy ' + id + ' exists').toBeDefined();
  return enemy!.hp;
}

function expectPlainZoneGeometry(zone: ZoneView): void {
  // Only serializable primitives leave the core: no ZoneState.data object or internal weapon fields.
  expect(zone).not.toHaveProperty('data');
  expect(zone).not.toHaveProperty('weaponId');
  for (const value of Object.values(zone)) expect(['string', 'number', 'boolean']).toContain(typeof value);
  for (const value of Object.values(zone)) if (typeof value === 'number') expect(Number.isFinite(value)).toBe(true);
  expect(JSON.parse(JSON.stringify(zone))).toEqual(zone);
}

describe('attack geometry: snapshot bounds and instantaneous sweeps match real deterministic damage', () => {
  it('W01 L1 snapshots its 140 px, 90-degree instant cone and damages only inside range and angle', () => {
    const sim = combatSim('W01', 1, 201);
    const range = 140;
    const half = Math.PI / 4; // L1 half-angle = 90 degrees total
    const angularPad = Math.atan2(targetRadius, 100);
    const threshold = half + angularPad;
    const insideRange = spawnAt(sim, range + targetRadius - 0.001, 0);
    const outsideRange = spawnAt(sim, range + targetRadius + 0.001, 0);
    const insidePositive = spawnAt(sim, 100, threshold - 0.001);
    const outsidePositive = spawnAt(sim, 100, threshold + 0.001);
    const insideNegative = spawnAt(sim, 100, -(threshold - 0.001));
    const outsideNegative = spawnAt(sim, 100, -(threshold + 0.001));

    const { snap, events } = firstFire(sim);
    const hits = events.filter(e => e.type === 'hit');
    expect(hits).toHaveLength(3);
    expect(hits.every(e => e.key === 'W01' && e.amount === 12)).toBe(true);
    for (const id of [insideRange, insidePositive, insideNegative]) expect(hpOf(snap, id)).toBe(BASE_HP - 12);
    for (const id of [outsideRange, outsidePositive, outsideNegative]) expect(hpOf(snap, id)).toBe(BASE_HP);

    expect(snap.zones).toHaveLength(1);
    const z = snap.zones[0]!;
    expect(z.kind).toBe('arc');
    expect(z.owner).toBe('player');
    expect(z.x).toBe(CENTER.x);
    expect(z.y).toBe(CENTER.y);
    expect(z.radius).toBeCloseTo(range, 8);
    expect(Math.abs(z.angle ?? Infinity)).toBeLessThan(1e-3);
    expect(z.shape).toBe('cone');
    expect(z.halfAngle).toBeCloseTo(half, 10);
    expect(z.fullCircle).toBe(false);
    expect(z.instant).toBe(true);
    expect(z.age).toBeCloseTo(1 / 60, 8); // created by this tick's shot, then aged by the same tick's zone update
    expect(z.ttl).toBeCloseTo(0.22, 8);
    expectPlainZoneGeometry(z);

    // The snapshot is a detached value: mutating it cannot alter a later snapshot or the simulation.
    z.halfAngle = 9; z.shape = 'circle'; z.fullCircle = true; z.radius = 1;
    const fresh = sim.snapshot();
    expect(fresh.zones).toHaveLength(1);
    expect(fresh.zones[0]).not.toBe(z);
    expect(fresh.zones[0]!.shape).toBe('cone');
    expect(fresh.zones[0]!.halfAngle).toBeCloseTo(half, 10);
    expect(fresh.zones[0]!.fullCircle).toBe(false);
    expect(fresh.zones[0]!.radius).toBeCloseTo(range, 8);
  });

  it('W01 L6 emits the main 110-degree cone plus a distinct 60-degree rear weak sweep, with matching 19/11 damage', () => {
    const sim = combatSim('W01', 6, 202);
    const range = 170;
    const mainHalf = (110 * Math.PI) / 360; // 55 degrees half-angle
    const weakHalf = (30 * Math.PI) / 180; // 30 degrees half-angle behind
    const angularPad = Math.atan2(targetRadius, 100);
    const mainThreshold = mainHalf + angularPad;
    const weakThreshold = weakHalf + angularPad;
    const front = spawnAt(sim, 100, 0);
    const behind = spawnAt(sim, 100, Math.PI);
    const side = spawnAt(sim, 100, Math.PI / 2);
    const mainInside = spawnAt(sim, 100, mainThreshold - 0.001);
    const mainOutside = spawnAt(sim, 100, mainThreshold + 0.001);
    const weakInside = spawnAt(sim, 100, Math.PI - (weakThreshold - 0.001));
    const weakOutside = spawnAt(sim, 100, Math.PI - (weakThreshold + 0.001));
    const mainRangeInside = spawnAt(sim, range + targetRadius - 0.001, 0);
    const mainRangeOutside = spawnAt(sim, range + targetRadius + 0.001, 0);
    const weakRangeInside = spawnAt(sim, range + targetRadius - 0.001, Math.PI);
    const weakRangeOutside = spawnAt(sim, range + targetRadius + 0.001, Math.PI);

    const { snap, events } = firstFire(sim);
    const hits = events.filter(e => e.type === 'hit');
    expect(hits).toHaveLength(6);
    expect(hits.every(e => e.key === 'W01')).toBe(true);
    expect(hits.map(e => e.amount).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([11, 11, 11, 19, 19, 19]);

    for (const id of [front, mainInside, mainRangeInside]) expect(hpOf(snap, id)).toBe(BASE_HP - 19);
    for (const id of [behind, weakInside, weakRangeInside]) expect(hpOf(snap, id)).toBe(BASE_HP - 11);
    for (const id of [side, mainOutside, weakOutside, mainRangeOutside, weakRangeOutside]) expect(hpOf(snap, id)).toBe(BASE_HP);

    expect(snap.zones).toHaveLength(2);
    const mainZone = snap.zones.find(z => Math.abs(z.angle ?? Infinity) < 1e-3);
    const weakZone = snap.zones.find(z => Math.abs((z.angle ?? Infinity) - Math.PI) < 1e-3);
    expect(mainZone).toBeDefined();
    expect(weakZone).toBeDefined();
    expect(mainZone!.id).not.toBe(weakZone!.id);
    for (const z of [mainZone!, weakZone!]) {
      expect(z.kind).toBe('arc');
      expect(z.owner).toBe('player');
      expect(z.x).toBe(CENTER.x);
      expect(z.y).toBe(CENTER.y);
      expect(z.radius).toBeCloseTo(range, 8);
      expect(z.shape).toBe('cone');
      expect(z.fullCircle).toBe(false);
      expect(z.instant).toBe(true);
      expect(z.age).toBeCloseTo(1 / 60, 8); // created by this tick's shot, then aged by the same tick's zone update
      expect(z.ttl).toBeCloseTo(0.22, 8);
      expectPlainZoneGeometry(z);
    }
    expect(mainZone!.halfAngle).toBeCloseTo(mainHalf, 10);
    expect(weakZone!.halfAngle).toBeCloseTo(weakHalf, 10);
    expect(mainZone!.halfAngle! / weakZone!.halfAngle!).toBeCloseTo(11 / 6, 10);
  });

  it('WE01 snapshots a full 360-degree instant circle and damages enemies on every side plus its outer range boundary', () => {
    const sim = combatSim('WE01', 1, 203);
    const range = 180;
    const edge = range + targetRadius - 0.001;
    const east = spawnAt(sim, edge, 0);
    const north = spawnAt(sim, edge, Math.PI / 2);
    const west = spawnAt(sim, edge, Math.PI);
    const south = spawnAt(sim, edge, (3 * Math.PI) / 2);
    const outside = spawnAt(sim, range + targetRadius + 0.001, 0);

    const { snap, events } = firstFire(sim);
    const hits = events.filter(e => e.type === 'hit');
    expect(hits).toHaveLength(4);
    expect(hits.every(e => e.key === 'WE01' && e.amount === 24)).toBe(true);
    for (const id of [east, north, west, south]) expect(hpOf(snap, id)).toBe(BASE_HP - 24);
    expect(hpOf(snap, outside)).toBe(BASE_HP);

    expect(snap.zones).toHaveLength(1);
    const z = snap.zones[0]!;
    expect(z.kind).toBe('arc');
    expect(z.owner).toBe('player');
    expect(z.x).toBe(CENTER.x);
    expect(z.y).toBe(CENTER.y);
    expect(z.radius).toBeCloseTo(range, 8);
    expect(z.angle).toBe(0);
    expect(z.shape).toBe('circle');
    expect(z.halfAngle).toBeCloseTo(Math.PI, 10);
    expect(z.fullCircle).toBe(true);
    expect(z.instant).toBe(true);
    expect(z.age).toBeCloseTo(1 / 60, 8); // created by this tick's shot, then aged by the same tick's zone update
    expect(z.ttl).toBeCloseTo(0.22, 8);
    expectPlainZoneGeometry(z);
  });
});
