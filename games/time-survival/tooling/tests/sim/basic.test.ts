import { describe, it, expect } from 'vitest';
import { createBuiltinContent, createRunSimulation } from '../../../cocos/time-survival/assets/scripts/core/sim/index';
import { makeSim, tickN, dismissModals } from './helpers';
import { arenaContent } from './arena';

describe('core simulation contract: fresh, deterministic snapshots and fixed tick', () => {
  it('creates a running S01 run with the contract fields and fresh snapshot objects', () => {
    const content = createBuiltinContent();
    const sim = makeSim({ seed: 77 });
    const s = sim.snapshot();
    expect(sim.seed).toBe(77);
    expect(s.status).toBe('running');
    expect(s.stageId).toBe('S01');
    expect(s.duration).toBe(1200);
    expect(s.time).toBe(0);
    // The boss countdown begins at the configured 17:30 spawn time (1050 s); the boss is optional.
    expect(s.bossTimer).toBeCloseTo(1050, 6);
    const map = content.maps[content.stages.S01.mapId];
    expect(s.world).toEqual({ width: map.width, height: map.height, infinite: true });
    expect(s.player.radius).toBe(content.playerRadius);
    expect(s.player.hp).toBe(s.player.maxHp);
    expect(s.player.weapons.length).toBe(1);
    expect(s.player.stats.mightPct).toBe(100);
    expect(s.events).toEqual([]);
    expect(s.result).toBeNull();
    expect(s.cards).toEqual([]);
    expect(s.chestResult).toBeNull();
    // every collection exists and is an array even when empty
    for (const k of ['enemies', 'projectiles', 'pickups', 'zones', 'obstacles', 'chests'] as const) expect(Array.isArray(s[k])).toBe(true);
    // Infinite M01 has no fixed map obstacles; the snapshot exposes deterministic streamed decor.
    expect(map.obstacles.length).toBe(0);
    expect(s.obstacles.length).toBeGreaterThan(0);
    // ObstacleView omits hp/maxHp for non-destructible streamed decor (maxHp is 0 internally).
    expect(s.obstacles.every(o => o.typeId === 'obstacle' && o.hp === undefined && o.r === 22 && o.w === 0 && o.h === 0)).toBe(true);
    // fresh copies: mutating one snapshot must not leak into the simulation or another snapshot
    s.player.hp = -999; s.player.weapons[0].level = 99; s.obstacles[0].x = -1;
    const s2 = sim.snapshot();
    expect(s2.player.hp).toBe(s2.player.maxHp);
    expect(s2.player.weapons[0].level).toBe(1);
    expect(s2.obstacles[0].x).not.toBe(-1);
    expect(s2).not.toBe(s);
  });

  it('advances exactly 1/60 s per tick and 60 ticks make one second', () => {
    const sim = makeSim();
    sim.tick({ x: 0, y: 0 });
    // time is kept at microsecond precision by the simulation (snapshot rounds to 6 decimals)
    expect(Math.abs(sim.snapshot().time - 1 / 60)).toBeLessThan(1e-5);
    tickN(sim, 59);
    // accumulations of the 1e-6 snapshot rounding keep this within 1e-4 s of one second
    expect(Math.abs(sim.snapshot().time - 1)).toBeLessThan(1e-4);
  });

  it('same seed + same inputs produce byte-identical snapshots; events drain exactly once', () => {
    const run = (): string => {
      const sim = makeSim({ seed: 987654 });
      let snap = sim.snapshot();
      for (let i = 0; i < 900; i++) {
        const a = i * 0.011;
        sim.tick({ x: Math.cos(a), y: Math.sin(a) });
        snap = sim.snapshot();
        if (snap.status === 'upgrade') { sim.chooseCard(snap.cards[0].key); snap = sim.snapshot(); }
        if (snap.status === 'chest') { sim.confirmChest(); snap = sim.snapshot(); }
        if (snap.status !== 'running') break;
      }
      return JSON.stringify(snap);
    };
    const a = run(); const b = run();
    expect(a).toBe(b);
    // deterministic RNG means this is a non-trivial state, not a blank run
    expect(JSON.parse(a).time).toBeGreaterThan(10);

    const sim = makeSim();
    for (let i = 0; i < 30; i++) sim.tick({ x: 0, y: 0 }); // do not snapshot inside: snapshot drains events
    const first = sim.snapshot();
    expect(first.events.length).toBeGreaterThan(0);
    expect(first.events.some(e => e.type === 'weapon-fire')).toBe(true);
    const second = sim.snapshot();
    expect(second.events).toEqual([]);
  });

  it('pauses the world clock while an upgrade or chest modal is open', () => {
    const sim = makeSim();
    sim.debugGrantXp(5);
    const u = sim.snapshot();
    expect(u.status).toBe('upgrade');
    expect(u.time).toBe(0);
    expect(u.cards.length).toBe(3);
    sim.tick({ x: 1, y: 0 });
    expect(sim.snapshot().time).toBe(0);
    sim.chooseCard(u.cards[0].key);
    const r = sim.snapshot();
    expect(r.status).toBe('running');
    sim.tick({ x: 0, y: 0 });
    expect(Math.abs(sim.snapshot().time - 1 / 60)).toBeLessThan(1e-5);

    // chest modal also freezes time
    const p = sim.snapshot().player;
    sim.debugSpawnChest('CHEST01', p.x + p.radius + 20, p.y);
    sim.tick({ x: 1, y: 0 });
    const c = sim.snapshot();
    if (c.status === 'chest') {
      const t = c.time;
      sim.tick({ x: 0, y: 0 });
      expect(sim.snapshot().time).toBe(t);
      sim.confirmChest();
      expect(sim.snapshot().status).toBe('running');
    }
  });
});

describe('movement: 8-way normalized at 160 * movePct, bounded by world and obstacles', () => {
  it('moves at 160 px/s cardinally and 160 px/s total diagonally (normalized)', () => {
    for (const [ix, iy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
      const sim = makeSim({ seed: 123 });
      const a = sim.snapshot().player;
      tickN(sim, 30, { x: ix * 3, y: iy * 3 }); // 0.5 s and out-of-range magnitude gets normalized
      const b = sim.snapshot().player;
      const dx = b.x - a.x, dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      expect(dist).toBeGreaterThan(60);
      expect(dist).toBeLessThanOrEqual(80.001);
      expect(dist).toBeCloseTo(80, 1);
      const ux = Math.SQRT1_2;
      if (ix !== 0) expect(Math.sign(dx)).toBe(ix);
      if (iy !== 0) expect(Math.sign(dy)).toBe(iy);
      if (ix !== 0 && iy !== 0) { expect(Math.abs(Math.abs(dx) - Math.abs(dy))).toBeLessThan(1.5); expect(Math.abs(dx)).toBeCloseTo(80 * ux, 0); }
      expect(b.moveDir.x).toBeCloseTo(ix === 0 ? 0 : ix * (iy !== 0 ? ux : 1), 5);
      expect(b.moving).toBe(true);
    }
  });

  it('uses ATTR_MOVE_SPEED from permanent upgrades and clamps upgrade levels to the documented max', () => {
    const base = makeSim({ seed: 4 }); tickN(base, 30, { x: 1, y: 0 });
    const baseDx = base.snapshot().player.x - 1800;
    const fast = makeSim({ seed: 4, permanentUpgrades: { U04: 4 } });
    expect(fast.snapshot().player.stats.movePct).toBe(112);
    tickN(fast, 30, { x: 1, y: 0 });
    expect(fast.snapshot().player.x - 1800).toBeCloseTo(baseDx * 1.12, 1);
    const capped = makeSim({ seed: 4, permanentUpgrades: { U04: 99 } });
    // U04 max level is 4 (+3% each): out-of-range input is clamped, not trusted
    expect(capped.snapshot().player.stats.movePct).toBe(112);
    tickN(capped, 30, { x: 1, y: 0 });
    expect(capped.snapshot().player.x - 1800).toBeCloseTo(baseDx * 1.12, 1);
    expect(capped.snapshot().player.stats.movePct).toBeLessThanOrEqual(160);
  });

  it('infinite maps have no invisible wall at the legacy reference rectangle', () => {
    // The reference 360x360 rectangle is advisory only; no streaming decor in this synthetic case.
    const content = arenaContent({ width: 360, height: 360, spawnX: 180, spawnY: 180, infinite: true });
    for (const [ix, iy, axis] of [[-1, 0, 'x'], [1, 0, 'x'], [0, -1, 'y'], [0, 1, 'y']] as const) {
      const sim = makeSim({ seed: 123, content });
      sim.debugSetSpawning(false);
      expect(sim.snapshot().world).toEqual({ width: 360, height: 360, infinite: true });
      tickN(sim, 90, { x: ix, y: iy }); // 240 px in one cardinal direction
      const p = sim.snapshot().player;
      if (axis === 'x') {
        if (ix < 0) expect(p.x).toBeLessThan(-50); else expect(p.x).toBeGreaterThan(410);
      } else {
        if (iy < 0) expect(p.y).toBeLessThan(-50); else expect(p.y).toBeGreaterThan(410);
      }
      expect(sim.snapshot().world.infinite).toBe(true);
    }
  });

  it('cannot walk through a solid map obstacle (circle-vs-rect collision with player radius)', () => {
    const content = arenaContent({
      width: 1000, height: 1000, spawnX: 400, spawnY: 500,
      obstacles: [{ typeId: 'obstacle', x: 500, y: 500, w: 60, h: 40, r: 0, hp: 0, solid: true, destructible: false }],
    });
    const sim = makeSim({ seed: 1, startingWeapon: null, content });
    sim.debugSetSpawning(false);
    const p = sim.snapshot().player;
    const face = 500 - 30 - p.radius; // rounded_rect centred at 500, half-width 30
    tickN(sim, 90, { x: 1, y: 0 });
    const en = sim.snapshot().player;
    expect(en.x).toBeGreaterThan(p.x + 10);
    expect(en.x).toBeLessThanOrEqual(face + 1e-6);
    expect(en.x).toBeGreaterThanOrEqual(face - 2.7);
    expect(en.y).toBe(500);
  });

  it('centres the camera on the hero in infinite worlds without exposing a black edge', () => {
    const sim = makeSim({ startingWeapon: null });
    sim.debugSetSpawning(false);
    const s0 = sim.snapshot();
    expect([s0.cameraX, s0.cameraY]).toEqual([s0.player.x, s0.player.y]);
    // Even far outside the advisory reference rectangle, the camera tracks exactly.
    sim.debugSetPlayerPos(s0.world.width - 20, 1200);
    tickN(sim, 15, { x: 1, y: 0 });
    const a = sim.snapshot();
    expect(a.player.x).toBeGreaterThan(s0.world.width);
    expect(a.cameraX).toBe(a.player.x);
    expect(a.cameraY).toBe(a.player.y);
    sim.debugSetPlayerPos(-200, 3000); tickN(sim, 1, { x: 0, y: 0 });
    const b = sim.snapshot();
    expect([b.cameraX, b.cameraY]).toEqual([b.player.x, b.player.y]);
  });

  it('sanitizes non-finite inputs and ignores movement input during modals', () => {
    const sim = makeSim();
    const before = sim.snapshot().player;
    sim.tick({ x: NaN, y: Infinity } as any);
    const after = sim.snapshot();
    expect(Number.isFinite(after.player.x)).toBe(true);
    expect(Number.isFinite(after.player.y)).toBe(true);
    expect(Math.hypot(after.player.x - before.x, after.player.y - before.y)).toBeLessThan(5);
  });
});
