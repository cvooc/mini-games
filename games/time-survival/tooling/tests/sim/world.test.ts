import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createBuiltinContent, createRunSimulation, createSimContent } from '../../../cocos/time-survival/assets/scripts/core/sim/index';
import type { SimulationHandle } from '../../../cocos/time-survival/assets/scripts/core/sim/index';
import type { MapObstacleDef } from '../../../cocos/time-survival/assets/scripts/core/sim/content';
import { arenaContent } from './arena';

const idle = { x: 0, y: 0 };
function loadConfig(name: string): unknown {
  return JSON.parse(readFileSync(resolve(__dirname, '../../../config', name + '.json'), 'utf8')) as unknown;
}

function configContent() {
  return createSimContent({
    weapons: loadConfig('weapons'), passives: loadConfig('passives'), enemies: loadConfig('enemies'),
    maps: loadConfig('maps'), stages: loadConfig('stages'), items: loadConfig('items'), heroes: loadConfig('heroes'),
  });
}

function runCollect(sim: SimulationHandle, ticks: number, input = idle) {
  const events = [];
  let snap = sim.snapshot();
  const start = snap.events.slice();
  events.push(...start);
  for (let i = 0; i < ticks; i++) {
    sim.tick(input); snap = sim.snapshot(); events.push(...snap.events);
    if (snap.status !== 'running') break;
  }
  return { events, snap };
}

describe('world geometry and map loading', () => {
  it('loads raw runtime config into SimContent and exposes all map data', () => {
    const content = configContent();
    expect(Object.keys(content.maps).sort()).toEqual(['M01', 'M02', 'M03']);
    for (const id of ['M01', 'M02', 'M03'] as const) expect(content.maps[id]?.infinite).toBe(true);
    expect(content.maps.M01?.width).toBe(3600);
    expect(content.maps.M01?.height).toBe(2400);
    expect(content.maps.M01?.spawnX).toBe(1800);
    expect(content.maps.M01?.spawnY).toBe(1260);
    expect(content.maps.M02?.width).toBe(4000);
    expect(content.maps.M02?.height).toBe(2600);
    expect(content.maps.M02?.spawnX).toBe(2000);
    expect(content.maps.M02?.spawnY).toBe(1300);
    expect(content.maps.M03?.width).toBe(3600);
    expect(content.maps.M03?.height).toBe(3600);
    expect(content.maps.M03?.spawnX).toBe(1800);
    expect(content.maps.M03?.spawnY).toBe(3380);
    // Infinite ground: the configured local reference patch is the only rectangle, with no old blocked holes.
    expect(content.maps.M01?.walkableRects).toEqual([{ x: 0, y: 0, w: 3600, h: 2400 }]);
    expect(content.maps.M02?.walkableRects).toEqual([{ x: 0, y: 0, w: 4000, h: 2600 }]);
    expect(content.maps.M03?.walkableRects).toEqual([{ x: 0, y: 0, w: 3600, h: 3600 }]);
    for (const id of ['M01', 'M02', 'M03'] as const) expect(content.maps[id]?.blockedRects).toEqual([]);
    const count = (mapId: string, typeId: MapObstacleDef['typeId']) => content.maps[mapId]?.obstacles.filter(o => o.typeId === typeId).length ?? -1;
    // v0.17.0: M01/M02 have no MO01/MO02 placeholders; M03 keeps the 3 raw MO03 positions + MO04.
    for (const mapId of ['M01', 'M02']) {
      expect(content.maps[mapId]?.obstacles).toEqual([]);
    }
    expect(count('M03', 'MO03')).toBe(3);
    expect(count('M03', 'MO04')).toBe(1);
    expect(content.maps.M03?.obstacles.filter(o => o.typeId === 'MO03').map(o => [o.x, o.y])).toEqual([[300, 1800], [1800, 300], [3300, 1800]]);
    expect(content.stages.S01?.duration).toBe(1200);
    expect(content.stages.S02?.duration).toBe(1200);
    expect(content.stages.S03?.duration).toBe(1200);
    expect([content.stages.S01?.bossTime, content.stages.S02?.bossTime, content.stages.S03?.bossTime]).toEqual([1050, 1050, 1050]);
    expect([content.stages.S01?.bossId, content.stages.S02?.bossId, content.stages.S03?.bossId]).toEqual(['B01', 'B01', 'B01']);
    for (const id of ['S01', 'S02', 'S03'] as const) expect(content.stages[id]?.modifiers).toEqual({ hp: 1, damage: 1, speed: 1, xp: 1, gold: 1 });
  });

  it('starts each raw-config stage at its map spawn point with the right world', () => {
    const content = configContent();
    const cases = [
      ['S01', 1800, 1260, 3600, 2400],
      ['S02', 2000, 1300, 4000, 2600],
      ['S03', 1800, 3380, 3600, 3600],
    ] as const;
    for (const [stageId, x, y, w, h] of cases) {
      const sim = createRunSimulation({ seed: 31, stageId, heroId: 'C01', content, startingWeapon: null });
      const s = sim.snapshot();
      expect(s.stageId).toBe(stageId);
      expect([s.player.x, s.player.y]).toEqual([x, y]);
      expect(s.world).toEqual({ width: w, height: h, infinite: true });
      sim.debugSetSpawning(false);
    }
  });

  it('uses the real configured M03 west trigger platform (config geometry drives MO03)', () => {
    const content = configContent();
    const sim = createRunSimulation({ seed: 32, stageId: 'S03', heroId: 'C01', content, startingWeapon: null });
    sim.debugSetSpawning(false); sim.debugGodMode(true);
    const eid = sim.debugSpawnEnemy('E01', 450, 1800, { hp: 5000, damage: 0, speed: 0 });
    const bid = sim.debugSpawnEnemy('B01', 500, 1800, { hp: 5000, damage: 0, speed: 0 });
    sim.debugSetPlayerPos(300, 1800);
    let s = sim.snapshot();
    const seen = [];
    for (let i = 0; i < 40; i++) { sim.tick(idle); s = sim.snapshot(); seen.push(...s.events); }
    expect([s.player.x, s.player.y]).toEqual([300, 1800]);
    expect(s.obstacles.find(o => o.typeId === 'MO03' && o.x === 300 && o.y === 1800)).toBeDefined();
    const hits = seen.filter(e => e.type === 'hit' && e.key === 'MO03');
    expect(hits.length).toBe(2);
    for (const eid2 of [eid, bid]) {
      const e = s.enemies.find(x => x.id === eid2)!;
      const hit = hits.find(h => h.x === e.x && h.y === e.y);
      expect(hit).toBeDefined();
      expect(hit!.amount).toBeGreaterThan(0);
      expect(e.hp).toBe(5000 - hit!.amount!);
    }
    expect(s.enemies.find(e => e.id === eid)?.statuses).toContain('stun');
    expect(s.enemies.find(e => e.id === bid)?.statuses).not.toContain('stun');
  });

  it('keeps the configured MO03 solid body collider separate from its walkable trigger platform', () => {
    const content = configContent();
    const sim = createRunSimulation({ seed: 34, stageId: 'S03', heroId: 'C01', content, startingWeapon: null });
    sim.debugSetSpawning(false); sim.debugGodMode(true);
    // West MO03: solid body centre (130,1800) r=55; walkable trigger platform centre (300,1800) r=60.
    // Approach the body from the west along y=1800: circle collision stops the hero centre at 130-55-14=61.
    sim.debugSetPlayerPos(31, 1800);
    const seen = [];
    let s = sim.snapshot();
    for (let i = 0; i < 90; i++) { sim.tick({ x: 1, y: 0 }); s = sim.snapshot(); seen.push(...s.events); }
    expect(s.player.x).toBeLessThanOrEqual(61 + 1e-6);
    expect(s.player.x).toBeGreaterThan(59);
    expect(seen.some(e => e.type === 'explosion' && e.key === 'MO03')).toBe(false);
  });

  it('runs a configured M01 spawner without errors', () => {
    const content = configContent();
    const sim = createRunSimulation({ seed: 33, stageId: 'S01', heroId: 'C01', content, startingWeapon: null });
    sim.debugGodMode(true);
    let s = sim.snapshot(); expect(s.enemies.length).toBe(0);
    for (let i = 0; i < 300; i++) { sim.tick(idle); s = sim.snapshot(); }
    expect(s.status).toBe('running');
    expect(s.enemies.length).toBeGreaterThan(0);
    // Infinite ground: spawn coordinates are finite and not restricted to a fixed entity list.
    for (const e of s.enemies) { expect(Number.isFinite(e.x)).toBe(true); expect(Number.isFinite(e.y)).toBe(true); }
  });
});

describe('synthetic collision geometry', () => {
  it('keeps the player centre inside the union of walkable rectangles', () => {
    const sim = createRunSimulation({ seed: 1, stageId: 'S01', heroId: 'C01', startingWeapon: null,
      content: arenaContent({ walkableRects: [{ x: 0, y: 0, w: 800, h: 1000 }], spawnX: 700, spawnY: 100 }) });
    sim.debugSetSpawning(false);
    let s = sim.snapshot();
    for (let i = 0; i < 120; i++) { sim.tick({ x: 1, y: 0 }); s = sim.snapshot(); }
    expect(s.player.x).toBeLessThanOrEqual(800); expect(s.player.x).toBeGreaterThan(795);
    expect(s.player.y).toBe(100);
    const stopped = s.player.x;
    for (let i = 0; i < 30; i++) { sim.tick({ x: 1, y: 0 }); s = sim.snapshot(); }
    expect(s.player.x).toBe(stopped);
  });

  it('blocks movement from entering a subtracted blocked rectangle', () => {
    const sim = createRunSimulation({ seed: 2, stageId: 'S01', heroId: 'C01', startingWeapon: null,
      content: arenaContent({ walkableRects: [{ x: 0, y: 0, w: 1000, h: 1000 }], blockedRects: [{ x: 400, y: 400, w: 200, h: 200 }], spawnX: 350, spawnY: 500 }) });
    sim.debugSetSpawning(false);
    let s = sim.snapshot();
    for (let i = 0; i < 100; i++) { sim.tick({ x: 1, y: 0 }); s = sim.snapshot(); }
    expect(s.player.x).toBeLessThan(400); expect(s.player.x).toBeGreaterThan(390);
    expect(s.player.y).toBe(500);
  });

  it('resolves circle-vs-rectangle obstacles with the player radius', () => {
    const sim = createRunSimulation({ seed: 3, stageId: 'S01', heroId: 'C01', startingWeapon: null,
      content: arenaContent({ obstacles: [{ typeId: 'obstacle', x: 700, y: 520, w: 40, h: 40, r: 28, hp: 0, solid: true, destructible: false }], spawnX: 600, spawnY: 520 }) });
    sim.debugSetSpawning(false);
    let s = sim.snapshot();
    for (let i = 0; i < 100; i++) { sim.tick({ x: 1, y: 0 }); s = sim.snapshot(); }
    expect(s.player.x).toBeLessThanOrEqual(666); expect(s.player.x).toBeGreaterThan(655);
    expect(s.player.y).toBe(520);
  });

  it('resolves ellipse obstacles with both semi-axes', () => {
    const sim = createRunSimulation({ seed: 4, stageId: 'S01', heroId: 'C01', startingWeapon: null,
      content: arenaContent({ obstacles: [{ typeId: 'obstacle', x: 400, y: 750, w: 0, h: 0, r: 100, rx: 100, ry: 50, hp: 0, solid: true, destructible: false }], spawnX: 200, spawnY: 750 }) });
    sim.debugSetSpawning(false);
    let s = sim.snapshot();
    for (let i = 0; i < 100; i++) { sim.tick({ x: 1, y: 0 }); s = sim.snapshot(); }
    expect(s.player.x).toBeGreaterThan(280); expect(s.player.x).toBeLessThan(287);
    expect(s.player.y).toBe(750);
  });

  it('honours explicit non-solid destructible flags (can walk through MO01)', () => {
    const sim = createRunSimulation({ seed: 5, stageId: 'S01', heroId: 'C01', startingWeapon: null,
      content: arenaContent({ obstacles: [{ typeId: 'MO01', x: 150, y: 100, w: 0, h: 0, r: 14, hp: 20, solid: false, destructible: true }], spawnX: 100, spawnY: 100 }) });
    sim.debugSetSpawning(false);
    let s = sim.snapshot();
    for (let i = 0; i < 50; i++) { sim.tick({ x: 1, y: 0 }); s = sim.snapshot(); }
    expect(s.player.x).toBeGreaterThan(210);
    expect(s.obstacles.length).toBe(1);
  });
});

describe('map object mechanics MO01–MO04', () => {
  it('MO01 takes weapon damage, explodes and drops XP + gold pickups', () => {
    const sim = createRunSimulation({ seed: 11, stageId: 'S01', heroId: 'C01', startingWeapon: 'W01',
      content: arenaContent({ obstacles: [{ typeId: 'MO01', x: 500, y: 500, w: 0, h: 0, r: 14, hp: 20, solid: false, destructible: true }], spawnX: 450, spawnY: 500 }) });
    sim.debugSetSpawning(false);
    const oid = sim.snapshot().obstacles[0]?.id;
    sim.tick({ x: 1, y: 0 }); sim.snapshot();
    const { events, snap } = runCollect(sim, 180);
    expect(events.some(e => e.type === 'explosion' && e.key === 'MO01')).toBe(true);
    expect(events.some(e => e.type === 'pickup' && e.key === 'ITEM01')).toBe(true);
    expect(events.some(e => e.type === 'pickup' && e.key === 'ITEM02')).toBe(true);
    expect(snap.obstacles.some(o => o.id === oid)).toBe(false);
    expect(snap.player.xp).toBeGreaterThan(0);
    expect(snap.status).toBe('running');
  });

  it('MO02 explosion damages nearby enemies (but not the player) by 30', () => {
    const sim = createRunSimulation({ seed: 12, stageId: 'S01', heroId: 'C01', startingWeapon: 'W01',
      content: arenaContent({ obstacles: [{ typeId: 'MO02', x: 500, y: 500, w: 0, h: 0, r: 16, hp: 30, solid: false, destructible: true }], spawnX: 440, spawnY: 500 }) });
    sim.debugSetSpawning(false);
    sim.debugSetPlayerPos(440, 500);
    sim.debugSpawnEnemy('E01', 480, 410, { hp: 1000, damage: 0, speed: 0 });
    sim.tick({ x: 1, y: 0 }); sim.snapshot();
    let found = false;
    let snap = sim.snapshot();
    const events = [];
    for (let i = 0; i < 240; i++) {
      sim.tick(idle); snap = sim.snapshot(); events.push(...snap.events);
      if (snap.events.some(e => e.type === 'explosion' && e.key === 'MO02')) { found = true; break; }
      expect(snap.enemies[0]?.hp).toBe(1000);
    }
    expect(found).toBe(true);
    expect(snap.enemies[0]?.hp).toBe(970);
    expect(events.some(e => e.type === 'hit' && e.key === 'MO02' && e.amount === 30)).toBe(true);
    expect(snap.player.hp).toBe(100);
    expect(events.some(e => e.type === 'player-hit')).toBe(false);
  });

  it('MO03 pressure plate charges 0.5s, deals 30 to all enemies, stuns non-bosses only, then respects its cooldown', () => {
    const sim = createRunSimulation({ seed: 13, stageId: 'S01', heroId: 'C01', startingWeapon: null,
      content: arenaContent({ obstacles: [{ typeId: 'MO03', x: 500, y: 500, w: 120, h: 120, r: 60, hp: 0, solid: false, destructible: false }], spawnX: 500, spawnY: 500 }) });
    sim.debugSetSpawning(false); sim.debugGodMode(true);
    const eid = sim.debugSpawnEnemy('E01', 600, 500, { hp: 5000, damage: 0, speed: 0 });
    const bid = sim.debugSpawnEnemy('B01', 650, 500, { hp: 5000, damage: 0, speed: 0 });
    const first = runCollect(sim, 40);
    expect(first.events.filter(e => e.type === 'explosion' && e.key === 'MO03').length).toBe(1);
    expect(first.events.some(e => e.type === 'stage-event' && e.key === 'MO03')).toBe(true);
    const e = first.snap.enemies.find(x => x.id === eid); const b = first.snap.enemies.find(x => x.id === bid);
    expect(e?.hp).toBe(4970);
    expect(e?.statuses).toContain('stun');
    expect(b?.hp).toBe(4973);
    expect(b?.statuses).not.toContain('stun');
    sim.debugSetTime(100);
    const second = runCollect(sim, 40);
    expect(second.events.filter(e => e.type === 'explosion' && e.key === 'MO03').length).toBe(1);
    expect(second.snap.enemies.find(x => x.id === eid)?.hp).toBe(4940);
  });

  it('MO04 hidden interactable activates once when the player approaches', () => {
    const sim = createRunSimulation({ seed: 14, stageId: 'S01', heroId: 'C01', startingWeapon: null,
      content: arenaContent({ obstacles: [{ typeId: 'MO04', x: 500, y: 500, w: 0, h: 0, r: 20, hp: 0, solid: false, destructible: false }], spawnX: 100, spawnY: 100 }) });
    sim.debugSetSpawning(false);
    expect(sim.snapshot().obstacles[0]?.active).toBe(false);
    sim.debugSetPlayerPos(450, 500);
    let r = runCollect(sim, 1);
    expect(r.snap.obstacles[0]?.active).toBe(false);
    expect(r.events.some(e => e.type === 'stage-event' && e.key === 'MO04')).toBe(false);
    sim.debugSetPlayerPos(466, 500);
    r = runCollect(sim, 1);
    expect(r.snap.obstacles[0]?.active).toBe(true);
    expect(r.events.some(e => e.type === 'stage-event' && e.key === 'MO04')).toBe(true);
    expect(r.snap.announcement).toBeTruthy();
    const again = runCollect(sim, 5);
    expect(again.events.some(e => e.type === 'stage-event' && e.key === 'MO04')).toBe(false);
  });
});
