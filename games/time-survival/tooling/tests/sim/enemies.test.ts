import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createSimContent } from '../../../cocos/time-survival/assets/scripts/core/sim/index';
import type { RunEventView, RunSnapshot, SimulationHandle } from '../../../cocos/time-survival/assets/scripts/core/sim/index';
import { makeSim } from './helpers';

function loadConfig(name: string): unknown {
  return JSON.parse(readFileSync(resolve(__dirname, '../../../config', name + '.json'), 'utf8')) as unknown;
}
/** v0.17 authority is the raw product config, not the legacy builtin fallback tables. */
const C = createSimContent({
  weapons: loadConfig('weapons'), passives: loadConfig('passives'), enemies: loadConfig('enemies'),
  maps: loadConfig('maps'), stages: loadConfig('stages'), items: loadConfig('items'), heroes: loadConfig('heroes'),
});
const STAGES = ['S01', 'S02', 'S03'] as const;
const VIEW_W = 720, VIEW_H = 1280, HALF_W = 360, HALF_H = 640;
const ROSTER = ['E01','E02','E03','E04','E05','E06','E07','E08','E09','E10','E11','E12','E05_MINI','EL01','EL02','EL03','B01','B02','B03'];

function arena(stageId: string = 'S01', seed = 9001, heroId = 'C02'): SimulationHandle {
  const sim = makeSim({ seed, stageId, heroId, startingWeapon: null, content: C });
  sim.debugSetSpawning(false);
  sim.debugGodMode(true);
  sim.debugClearWeapons();
  return sim;
}

interface WatchResult { last: RunSnapshot; events: RunEventView[]; snaps: RunSnapshot[]; }
function watch(sim: SimulationHandle, ticks: number, input = { x: 0, y: 0 }, stop?: (s: RunSnapshot) => boolean): WatchResult {
  let last = sim.snapshot();
  const events: RunEventView[] = [...last.events];
  const snaps: RunSnapshot[] = [last];
  for (let i = 0; i < ticks; i++) {
    sim.tick(input);
    last = sim.snapshot();
    snaps.push(last);
    events.push(...last.events);
    if (last.status !== 'running' || stop?.(last)) break;
  }
  return { last, events, snaps };
}

describe('enemy roster and stat scaling', () => {
  it('contains every E01–E12, EL01–EL03, B01–B03 and optional split-child with documented base stats', () => {
    expect(Object.keys(C.enemies)).toEqual(expect.arrayContaining(ROSTER));
    for (const id of ROSTER) {
      const def = C.enemies[id];
      expect(def).toBeDefined();
      expect(def.hp).toBeGreaterThan(0);
      expect(def.damage).toBeGreaterThan(0);
      expect(def.speed).toBeGreaterThan(0);
      expect(def.radius).toBeGreaterThan(0);
      const sim = arena('S01', 9101);
      const p = sim.snapshot().player;
      const eid = sim.debugSpawnEnemy(id, p.x + 120, p.y);
      expect(eid).toBeGreaterThan(0);
      const s = sim.snapshot();
      const e = s.enemies.find(x => x.id === eid);
      expect(e).toBeDefined();
      expect(e!.typeId).toBe(id);
      expect(e!.category).toBe(def.category);
      expect(e!.hp).toBe(def.hp);
      expect(e!.maxHp).toBe(def.hp);
      expect(e!.radius).toBe(def.radius);
      expect(e!.speed).toBeCloseTo(def.speed, 6);
      expect(e!.enhanced).toBeFalsy();
    }
    // A few authoritative anchors from docs/02 §4.
    expect(C.enemies.E01.hp).toBe(18);
    expect(C.enemies.E04.armor).toBe(2);
    expect(C.enemies.EL01.hp).toBe(180);
    expect(C.enemies.B01.hp).toBe(1800);
    expect(C.enemies.B02.hp).toBe(4200);
    expect(C.enemies.B03.hp).toBe(7500);
    expect(C.enemies.B03.damage).toBe(35);
    expect(C.enemies.EL03.goldAmount).toBe(50);
  });

  it('applies per-minute hp/damage/speed growth uniformly on the raw S01/S02/S03 configurations', () => {
    const cases: { stage: string; t: number; hp: number; speed: number }[] = [
      { stage: 'S01', t: 0, hp: 18, speed: 55 },
      // v0.17 growth: HP=1+0.05m+0.02m^2, SPD=min(1.25,1+0.008m).
      { stage: 'S01', t: 120, hp: 21, speed: 55.88 },
      { stage: 'S01', t: 600, hp: 63, speed: 59.4 },
      // DEC-32: every stage shares the same theme-neutral units and growth; stage modifiers are all 1.
      { stage: 'S02', t: 0, hp: 18, speed: 55 },
      { stage: 'S02', t: 120, hp: 21, speed: 55.88 },
      { stage: 'S03', t: 0, hp: 18, speed: 55 },
      { stage: 'S03', t: 120, hp: 21, speed: 55.88 },
    ];
    for (const c of cases) {
      const sim = arena(c.stage, 9201);
      if (c.t > 0) sim.debugSetTime(c.t);
      sim.debugSpawnEnemy('E01', 1800, 1200);
      const e = sim.snapshot().enemies.find(x => x.typeId === 'E01');
      expect(e, c.stage + ' @' + c.t).toBeDefined();
      expect(e!.hp).toBe(c.hp);
      expect(e!.speed).toBeCloseTo(c.speed, 6);
    }
  });

  it('applies damage growth at runtime (E01 contact vs armor-0 hero C01)', () => {
    function loss(stageId: string, t: number): number {
      const sim = arena(stageId, 9202, 'C01');
      sim.debugGodMode(false);
      if (t > 0) sim.debugSetTime(t);
      const p = sim.snapshot().player;
      expect(p.hp).toBe(p.maxHp);
      sim.debugSpawnEnemy('E01', p.x, p.y, { speed: 0 });
      sim.tick({ x: 0, y: 0 });
      return p.hp - sim.snapshot().player.hp;
    }
    expect(loss('S01', 0)).toBe(8);
    expect(loss('S01', 120)).toBe(8); // 8 * 1.1 = 8.8, floor 8
    expect(loss('S02', 0)).toBe(8);
    expect(loss('S03', 0)).toBe(8); // no legacy S03 1.2x damage modifier
    expect(loss('S03', 120)).toBe(8); // 8 * 1.07 = 8.56, floor 8
  });

  it('exempts bosses from minute growth and scales them only by stage modifiers', () => {
    for (const stageId of STAGES) {
      const st = C.stages[stageId];
      const def = C.enemies[st.bossId];
      for (const t of [0, st.bossTime]) {
        const sim = arena(stageId, 9301);
        if (t > 0) sim.debugSetTime(t);
        sim.debugSpawnEnemy(st.bossId, 1800, 1200);
        const e = sim.snapshot().enemies.find(x => x.typeId === st.bossId);
        expect(e, stageId + ' @' + t).toBeDefined();
        expect(e!.hp).toBe(Math.round(def.hp * st.modifiers.hp));
        expect(e!.speed).toBeCloseTo(def.speed * st.modifiers.speed, 6);
      }
    }
  });
});

describe('stage timeline and victory', () => {
  it('defines unified 20:00 S01–S03 with the same 20 wave rows and documented event points', () => {
    const expectedTargets = [8, 12, 16, 20, 26, 30, 36, 40, 46, 52, 58, 62, 68, 74, 80, 84, 90, 96, 102, 110];
    for (const stageId of STAGES) {
      const st = C.stages[stageId];
      expect(st.source).toBe('config');
      expect(st.duration).toBe(1200);
      expect(st.bossId).toBe('B01');
      expect(st.eliteId).toBe('EL01');
      expect(st.bossTime).toBe(1050);
      expect(st.bossTime).toBe(st.duration - 150);
      expect(st.chestTime).toBe(240);
      expect(st.enhancedEliteTime).toBe(240);
      expect(st.eliteTimes).toEqual([180, 420, 660]);
      expect(Object.values(st.modifiers)).toEqual([1, 1, 1, 1, 1]);
      expect(st.waves).toHaveLength(20);
      expect(st.waves[0].start).toBe(0);
      expect(st.waves[st.waves.length - 1].end).toBe(st.duration);
      expect(st.waves.map(r => r.target)).toEqual(expectedTargets);
      for (let i = 0; i < st.waves.length; i++) {
        const r = st.waves[i];
        expect(r.end).toBeGreaterThan(r.start);
        if (i > 0) expect(r.start).toBeCloseTo(st.waves[i - 1].end, 6);
        expect(r.target).toBeGreaterThan(0);
        expect(r.target).toBeLessThanOrEqual(110);
        const sum = Object.values(r.weights).reduce((a, b) => a + b, 0);
        expect(sum).toBeCloseTo(100, 6); // weights are percentage points in docs/06
      }
      expect(st.scripted).toEqual([180, 360, 600, 840, 1020].map(from => ({
        from, to: from + 20, ids: ['E03', 'E03', 'E03', 'E03', 'E03', 'E03'],
      })));
    }
  });

  for (const stageId of STAGES) {
    it(stageId + ': ordinary elite events fire at 3:00, 7:00 and 11:00', () => {
      const st = C.stages[stageId];
      for (const t of st.eliteTimes) {
        const sim = arena(stageId, 9401);
        sim.debugSetTime(t - 0.05);
        const w = watch(sim, 8);
        expect(w.events.some(e => e.key === 'elite:' + st.eliteId)).toBe(true);
        const e = w.last.enemies.find(x => x.typeId === st.eliteId);
        expect(e, stageId + ' elite @' + t).toBeDefined();
        expect(e!.category).toBe('elite');
        expect(e!.enhanced).toBeFalsy();
      }
    });

    it(stageId + ': 4:00 guarantees an unopened CHEST02 plus a separate enhanced elite even without any kills', () => {
      const st = C.stages[stageId];
      const sim = arena(stageId, 9402);
      sim.debugSetTime(st.chestTime - 0.05);
      const w = watch(sim, 8);
      expect(w.events.some(e => e.type === 'stage-event' && e.key === 'chest:CHEST02')).toBe(true);
      expect(w.events.some(e => e.type === 'stage-event' && e.key === 'enhanced-elite:' + st.eliteId)).toBe(true);
      const chest = w.last.chests.find(c => c.kind === 'CHEST02');
      expect(chest).toBeDefined();
      expect(chest!.opened).toBe(false);
      expect(Math.hypot(chest!.x - w.last.player.x, chest!.y - w.last.player.y)).toBeGreaterThanOrEqual(69);
      expect(Math.hypot(chest!.x - w.last.player.x, chest!.y - w.last.player.y)).toBeLessThanOrEqual(141);
      const elite = w.last.enemies.find(e => e.typeId === st.eliteId && e.category === 'elite');
      expect(elite).toBeDefined();
      expect(elite!.enhanced).toBe(true);
      const def = C.enemies[st.eliteId];
      const m = 4;
      const expectedHp = Math.round(def.hp * (1 + 0.05 * m + 0.02 * m * m) * st.modifiers.hp * 1.3);
      expect(elite!.hp).toBe(expectedHp);
      // Two distinct events, not one entity: the chest does not depend on the elite's death.
      expect(w.last.chests.length).toBeGreaterThanOrEqual(1);
      expect(w.last.enemies.filter(e => e.typeId === st.eliteId).length).toBe(1);
    });

    it(stageId + ': boss spawns at D-1:30 with stage-scaled HP and bossTimer', () => {
      const st = C.stages[stageId];
      const sim = arena(stageId, 9403);
      sim.debugSetTime(st.bossTime - 0.05);
      const w = watch(sim, 8);
      expect(w.events.some(e => e.type === 'stage-event' && e.key === 'boss:' + st.bossId)).toBe(true);
      const boss = w.last.enemies.find(e => e.typeId === st.bossId);
      expect(boss).toBeDefined();
      expect(boss!.category).toBe('boss');
      expect(boss!.hp).toBe(Math.round(C.enemies[st.bossId].hp * st.modifiers.hp));
      expect(w.last.bossTimer).toBeLessThanOrEqual(0.06);
      expect(w.last.status).toBe('running');
    });

    it(stageId + ': reaching D alive wins; a still-alive boss is optional and does not block victory', () => {
      const st = C.stages[stageId];
      const sim = arena(stageId, 9404);
      sim.debugSetTime(st.bossTime - 0.05);
      watch(sim, 8);
      const beforeEnd = sim.snapshot();
      expect(beforeEnd.enemies.some(e => e.category === 'boss' && e.hp > 0)).toBe(true);
      sim.debugSetTime(st.duration - 0.05);
      const w = watch(sim, 8);
      expect(w.last.status).toBe('victory');
      expect(w.last.result).not.toBeNull();
      expect(w.last.result!.outcome).toBe('victory');
      expect(w.last.result!.stageId).toBe(stageId);
      expect(w.last.result!.duration).toBe(st.duration);
      expect(w.last.result!.timeSurvived).toBe(st.duration);
      expect(w.last.time).toBe(st.duration);
      expect(w.events.some(e => e.type === 'victory')).toBe(true);
      expect(w.last.enemies.some(e => e.category === 'boss' && e.hp > 0)).toBe(true);
    });
  }

  it('spawns six E03 in each unified 20-second formation window for every stage', () => {
    const cases = STAGES.flatMap(stageId => [180, 360, 600, 840, 1020].map(from => ({
      stageId, from, to: from + 20, expected: { 'scripted:E03': 6 } as Record<string, number>,
    })));
    for (const c of cases) {
      const sim = arena(c.stageId, 9405);
      sim.debugSetTime(c.from - 0.05);
      const counts: Record<string, number> = {};
      const ticks = Math.ceil((c.to - c.from + 0.25) * 60) + 3;
      for (let i = 0; i < ticks; i++) {
        sim.tick({ x: 0, y: 0 });
        const s = sim.snapshot();
        for (const e of s.events) if (e.key && e.key.startsWith('scripted:')) counts[e.key] = (counts[e.key] ?? 0) + 1;
        expect(s.status).toBe('running');
      }
      expect(counts).toEqual(c.expected);
    }
  });
});

describe('spawning bounds and object caps', () => {
  it('natural spawns appear outside the 720x1280 view inside the 1.25x outer band on the infinite ground', () => {
    const sim = arena('S01', 9501);
    sim.debugSetSpawning(true);
    const seen = new Map<number, { x: number; y: number; cameraX: number; cameraY: number }>();
    // 130 seconds crosses into the third minute quota row (16 alive target), still with no kills.
    let maxAlive = 0;
    for (let i = 0; i < 7800; i++) {
      sim.tick({ x: 0, y: 0 });
      const s = sim.snapshot();
      expect(s.status).toBe('running');
      expect(s.world.infinite).toBe(true);
      maxAlive = Math.max(maxAlive, s.enemies.length);
      for (const e of s.enemies) if (!seen.has(e.id)) seen.set(e.id, { x: e.x, y: e.y, cameraX: s.cameraX, cameraY: s.cameraY });
    }
    expect(maxAlive).toBe(16);
    expect(seen.size).toBe(16);
    for (const v of seen.values()) {
      const dx = Math.abs(v.x - v.cameraX), dy = Math.abs(v.y - v.cameraY);
      expect(dx).toBeLessThanOrEqual(HALF_W * 1.25 + 1e-6);
      expect(dy).toBeLessThanOrEqual(HALF_H * 1.25 + 1e-6);
      expect(dx > HALF_W + 12 - 1e-6 || dy > HALF_H + 12 - 1e-6).toBe(true);
      expect(Number.isFinite(v.x) && Number.isFinite(v.y)).toBe(true);
    }
  });

  it('natural waves respect the 180 soft cap; the debug/spawn primitive respects the 220 hard cap', () => {
    const sim = arena('S01', 9502);
    const ids: number[] = [];
    for (let i = 0; i < 180; i++) ids.push(sim.debugSpawnEnemy('E01', 1800 + ((i % 18) - 9) * 30, 1200 + (Math.floor(i / 18) - 4) * 30));
    expect(ids.every(x => x > 0)).toBe(true);
    expect(sim.snapshot().enemies.length).toBe(180);
    sim.debugSetSpawning(true);
    let maxSeen = 0;
    for (let i = 0; i < 90; i++) {
      sim.tick({ x: 0, y: 0 });
      const s = sim.snapshot();
      maxSeen = Math.max(maxSeen, s.enemies.length);
      expect(s.enemies.length).toBeLessThanOrEqual(180);
    }
    const after = sim.snapshot();
    expect(after.enemies.length).toBe(180);
    expect(after.enemies.map(e => e.id).sort((a, b) => a - b)).toEqual(ids.sort((a, b) => a - b));
    expect(maxSeen).toBe(180);

    const sim2 = arena('S01', 9503);
    let ok = 0;
    for (let i = 0; i < 220; i++) if (sim2.debugSpawnEnemy('E01', 1800 + (i % 10) * 2, 1200 + Math.floor(i / 10)) > 0) ok++;
    expect(ok).toBe(220);
    expect(sim2.snapshot().enemies.length).toBe(220);
    expect(sim2.debugSpawnEnemy('E01', 1800, 1200)).toBe(-1);
    sim2.tick({ x: 0, y: 0 });
    expect(sim2.snapshot().enemies.length).toBe(220);
  });

  it('authoritative 4:00 events still land at the hard cap by evicting the oldest normal enemy', () => {
    const sim = arena('S01', 9504);
    for (let i = 0; i < 220; i++) sim.debugSpawnEnemy('E01', 1800 + ((i % 20) - 10) * 25, 1200 + (Math.floor(i / 20) - 5) * 25);
    sim.debugSetTime(239.95);
    const w = watch(sim, 8);
    expect(w.events.some(e => e.key === 'enhanced-elite:EL01')).toBe(true);
    expect(w.events.some(e => e.key === 'chest:CHEST02')).toBe(true);
    expect(w.last.enemies.length).toBeLessThanOrEqual(220);
    expect(w.last.enemies.some(e => e.typeId === 'EL01' && e.enhanced)).toBe(true);
    expect(w.last.chests.some(c => c.kind === 'CHEST02' && !c.opened)).toBe(true);
  });
});

function enemyById(s: RunSnapshot, id: number) { return s.enemies.find(e => e.id === id); }

describe('enemy archetype behaviors', () => {
  it('E01 chases directly; E02 strafes sideways; E08 arcs rather than chasing head-on', () => {
    const a = arena('S01', 9601); a.debugSetPlayerPos(1800, 1200);
    const p = a.snapshot().player;
    const e1 = a.debugSpawnEnemy('E01', p.x + 240, p.y);
    const w1 = watch(a, 60);
    const e1end = enemyById(w1.last, e1)!;
    expect(Math.hypot(e1end.x - p.x, e1end.y - p.y)).toBeLessThan(205);
    expect(Math.abs(e1end.y - p.y)).toBeLessThan(3);

    const b = arena('S01', 9602); b.debugSetPlayerPos(1800, 1200);
    const p2 = b.snapshot().player;
    const e2 = b.debugSpawnEnemy('E02', p2.x + 240, p2.y);
    const w2 = watch(b, 60);
    const e2end = enemyById(w2.last, e2)!;
    expect(Math.abs(e2end.y - p2.y)).toBeGreaterThan(20);

    const c = arena('S01', 9603); c.debugSetPlayerPos(1800, 1200);
    const p3 = c.snapshot().player;
    const e8 = c.debugSpawnEnemy('E08', p3.x + 240, p3.y);
    const w3 = watch(c, 60);
    let maxPerp = 0;
    for (const s of w3.snaps) { const e = enemyById(s, e8); if (e) maxPerp = Math.max(maxPerp, Math.abs(e.y - p3.y)); }
    expect(maxPerp).toBeGreaterThan(10);
    expect(enemyById(w3.last, e8)).toBeDefined();
  });

  it('E03 charges: telegraph windup then 300px/s dash (charging status, per-tick step > 4.5px)', () => {
    const sim = arena('S01', 9604); sim.debugSetPlayerPos(1800, 1200);
    const p = sim.snapshot().player;
    const id = sim.debugSpawnEnemy('E03', p.x + 260, p.y);
    let charged = false, maxStep = 0;
    let prev = enemyById(sim.snapshot(), id)!;
    for (let i = 0; i < 270; i++) {
      sim.tick({ x: 0, y: 0 });
      const s = sim.snapshot(); const e = enemyById(s, id);
      if (!e) break;
      maxStep = Math.max(maxStep, Math.hypot(e.x - prev.x, e.y - prev.y));
      if (e.statuses.includes('charging')) charged = true;
      prev = e;
    }
    expect(charged).toBe(true);
    expect(maxStep).toBeGreaterThan(4.5);
  });

  it('E04 inflicts slow on contact: player then moves at 80% of normal speed', () => {
    const sim = makeSim({ seed: 9605, stageId: 'S01', heroId: 'C02', startingWeapon: null });
    sim.debugSetSpawning(false); sim.debugSetPlayerPos(1800, 1200);
    const p0 = sim.snapshot().player;
    sim.debugSpawnEnemy('E04', p0.x + 33, p0.y, { speed: 0, damage: 0 });
    sim.tick({ x: 0, y: 0 });
    const p1 = sim.snapshot().player;
    expect(p1.hp).toBe(p0.hp - 1); // zero damage clamps to 1, armor 1 => 1
    for (let i = 0; i < 20; i++) sim.tick({ x: 1, y: 0 });
    const p2 = sim.snapshot().player;
    const dx = p2.x - p1.x;
    expect(dx).toBeGreaterThan(40);
    expect(dx).toBeLessThan(46);
    expect(dx).toBeCloseTo(160 * 0.8 * 20 / 60, 1);
  });

  it('E05 splits into two E05_MINI on death', () => {
    const sim = arena('S01', 9606); sim.debugSetPlayerPos(1800, 1200);
    sim.debugSpawnEnemy('E05', 1900, 1200, { hp: 5, damage: 0, speed: 0 });
    sim.debugKillAllEnemies();
    const s = sim.snapshot();
    expect(s.enemies.filter(e => e.typeId === 'E05_MINI').length).toBe(2);
    expect(s.player.kills).toBe(1);
  });

  it('E06 keeps range and fires enemy bullets; E07 places a damaging enemy zone', () => {
    const a = arena('S01', 9607); a.debugSetPlayerPos(1800, 1200);
    let px = a.snapshot().player;
    a.debugSpawnEnemy('E06', px.x + 300, px.y);
    let shots = false;
    for (let i = 0; i < 300; i++) { a.tick({ x: 0, y: 0 }); const s = a.snapshot(); if (s.projectiles.some(p => p.owner === 'enemy' && p.kind === 'enemy-bullet')) shots = true; }
    expect(shots).toBe(true);

    const b = arena('S01', 9608); b.debugSetPlayerPos(1800, 1200);
    px = b.snapshot().player;
    b.debugSpawnEnemy('E07', px.x + 160, px.y);
    let zone = false;
    for (let i = 0; i < 360; i++) { b.tick({ x: 0, y: 0 }); const s = b.snapshot(); if (s.zones.some(z => z.owner === 'enemy' && z.kind === 'enemy-zone')) zone = true; }
    expect(zone).toBe(true);
  });

  it('E09 hastes nearby allies within 160px; E10 leaves a slow-trail zone', () => {
    const a = arena('S01', 9609); a.debugSetPlayerPos(1800, 1200);
    const p = a.snapshot().player;
    const ally = a.debugSpawnEnemy('E01', p.x + 150, p.y);
    a.debugSpawnEnemy('E09', p.x + 150, p.y + 40);
    let hasted = false;
    for (let i = 0; i < 200; i++) { a.tick({ x: 0, y: 0 }); const s = a.snapshot(); const e = enemyById(s, ally); if (e && e.statuses.includes('haste')) hasted = true; }
    expect(hasted).toBe(true);

    const b = arena('S01', 9610); b.debugSetPlayerPos(1800, 1200);
    const pb = b.snapshot().player;
    b.debugSpawnEnemy('E10', pb.x + 200, pb.y);
    let trail = false;
    for (let i = 0; i < 180; i++) { b.tick({ x: 0, y: 0 }); const s = b.snapshot(); if (s.zones.some(z => z.kind === 'slow-trail' && z.owner === 'enemy')) trail = true; }
    expect(trail).toBe(true);
  });

  it('E12 teleports ~160px toward the player instead of only walking', () => {
    const sim = arena('S01', 9611); sim.debugSetPlayerPos(1800, 1200);
    const p = sim.snapshot().player;
    const id = sim.debugSpawnEnemy('E12', p.x + 220, p.y);
    let prev = enemyById(sim.snapshot(), id)!;
    let maxJump = 0;
    for (let i = 0; i < 300; i++) {
      sim.tick({ x: 0, y: 0 });
      const s = sim.snapshot(); const e = enemyById(s, id); if (!e) break;
      maxJump = Math.max(maxJump, Math.hypot(e.x - prev.x, e.y - prev.y)); prev = e;
    }
    expect(maxJump).toBeGreaterThan(100);
  });

  it('E11 is an armored tank (slow, high HP, reduced damage from armor)', () => {
    const def = C.enemies.E11;
    expect(def.armor).toBeGreaterThanOrEqual(4);
    expect(def.hp).toBeGreaterThan(C.enemies.E01.hp * 5);
    expect(def.speed).toBeLessThan(C.enemies.E03.speed);
    const sim = arena('S01', 9612); sim.debugSetPlayerPos(1800, 1200);
    const p = sim.snapshot().player;
    const id = sim.debugSpawnEnemy('E11', p.x + 80, p.y);
    expect(enemyById(sim.snapshot(), id)!.hp).toBe(def.hp);
  });
});

describe('elites and bosses have distinct mechanic kits', () => {
  it('EL01 explodes with a 100px keyed area attack (first at 2.5s) and summons 3 E02 (first at 5s)', () => {
    const sim = arena('S01', 9701); sim.debugSetPlayerPos(1800, 1200);
    const p = sim.snapshot().player;
    sim.debugSpawnEnemy('EL01', p.x + 150, p.y);
    let exploded = false, summoned = false;
    for (let i = 0; i < 400; i++) {
      sim.tick({ x: 0, y: 0 }); const s = sim.snapshot();
      if (s.events.some(e => e.type === 'explosion' && e.key === 'EL01')) exploded = true;
      if (s.enemies.some(e => e.typeId === 'E02')) summoned = true;
      if (exploded && summoned) break;
    }
    expect(exploded).toBe(true);
    expect(summoned).toBe(true);
  });

  it('EL02 winds up then dashes (0.8s + 0.5s) and leaves slow-trail zones', () => {
    const sim = arena('S01', 9702); sim.debugSetPlayerPos(1800, 1200);
    const p = sim.snapshot().player;
    sim.debugSpawnEnemy('EL02', p.x + 260, p.y);
    let charged = false, trail = false;
    for (let i = 0; i < 430; i++) {
      sim.tick({ x: 0, y: 0 }); const s = sim.snapshot();
      if (s.enemies.some(e => e.typeId === 'EL02' && e.statuses.includes('charging'))) charged = true;
      if (s.zones.some(z => z.kind === 'slow-trail' && z.owner === 'enemy')) trail = true;
      if (charged && trail) break;
    }
    expect(charged).toBe(true);
    expect(trail).toBe(true);
  });

  it('EL03 fires a 12-bullet ring and teleports ~200px around the player', () => {
    const sim = arena('S01', 9703); sim.debugSetPlayerPos(1800, 1200);
    const p = sim.snapshot().player;
    const id = sim.debugSpawnEnemy('EL03', p.x + 250, p.y);
    let prev = enemyById(sim.snapshot(), id)!, maxBullets = 0, maxJump = 0;
    for (let i = 0; i < 360; i++) {
      sim.tick({ x: 0, y: 0 }); const s = sim.snapshot(); const e = enemyById(s, id); if (!e) break;
      maxBullets = Math.max(maxBullets, s.projectiles.filter(q => q.owner === 'enemy' && q.kind === 'enemy-bullet').length);
      maxJump = Math.max(maxJump, Math.hypot(e.x - prev.x, e.y - prev.y)); prev = e;
    }
    expect(maxBullets).toBeGreaterThanOrEqual(12);
    expect(maxJump).toBeGreaterThan(100);
  });

  it('B01 fires 8-bullet rings (first at 2s) and summons 4 E02 (first at 5s)', () => {
    const sim = arena('S01', 9704); sim.debugSetPlayerPos(1800, 1200);
    const p = sim.snapshot().player;
    sim.debugSpawnEnemy('B01', p.x + 300, p.y);
    let maxBullets = 0, summoned = false;
    for (let i = 0; i < 350; i++) {
      sim.tick({ x: 0, y: 0 }); const s = sim.snapshot();
      maxBullets = Math.max(maxBullets, s.projectiles.filter(q => q.owner === 'enemy' && q.kind === 'enemy-bullet').length);
      if (s.enemies.some(e => e.typeId === 'E02')) summoned = true;
      if (maxBullets >= 8 && summoned) break;
    }
    expect(maxBullets).toBeGreaterThanOrEqual(8);
    expect(summoned).toBe(true);
  });

  it('B02 combines charge, 140px telegraph zones (0.8s) and 6-bullet fans', () => {
    const sim = arena('S01', 9705); sim.debugSetPlayerPos(1800, 1200);
    const p = sim.snapshot().player;
    sim.debugSpawnEnemy('B02', p.x + 360, p.y);
    let charged = false, telegraph = false, maxBullets = 0;
    for (let i = 0; i < 400; i++) {
      sim.tick({ x: 0, y: 0 }); const s = sim.snapshot();
      if (s.enemies.some(e => e.typeId === 'B02' && e.statuses.includes('charging'))) charged = true;
      if (s.zones.some(z => z.kind === 'telegraph' && z.owner === 'enemy' && z.radius === 140)) telegraph = true;
      maxBullets = Math.max(maxBullets, s.projectiles.filter(q => q.owner === 'enemy' && q.kind === 'enemy-bullet').length);
    }
    expect(charged).toBe(true);
    expect(telegraph).toBe(true);
    expect(maxBullets).toBeGreaterThanOrEqual(6);
  });

  it('B03 fires 16-bullet rings, telegraphs a 100px teleport and summons E03', () => {
    const sim = arena('S01', 9706); sim.debugSetPlayerPos(1800, 1200);
    const p = sim.snapshot().player;
    sim.debugSpawnEnemy('B03', p.x + 340, p.y);
    let maxBullets = 0, telegraph = false, summoned = false;
    for (let i = 0; i < 380; i++) {
      sim.tick({ x: 0, y: 0 }); const s = sim.snapshot();
      maxBullets = Math.max(maxBullets, s.projectiles.filter(q => q.owner === 'enemy' && q.kind === 'enemy-bullet').length);
      if (s.zones.some(z => z.kind === 'telegraph' && z.owner === 'enemy' && z.radius === 100)) telegraph = true;
      if (s.enemies.some(e => e.typeId === 'E03')) summoned = true;
    }
    expect(maxBullets).toBeGreaterThanOrEqual(16);
    expect(telegraph).toBe(true);
    expect(summoned).toBe(true);
  });
});
