/** Pure navigation research helpers: online motion feedback and opt-in hard wall guard. */
import { describe, expect, it } from 'vitest';
import { OnlineWallLearner } from '../../autoplay/navigation';
import { blockingWallForHeading, chooseSafeApproachDir, type NavContact } from '../../autoplay/policy';
import type { BattleObservation } from '../../autoplay/types';

describe('OnlineWallLearner: confirms only repeatable displacement evidence', () => {
  it('learns an east-facing stall normal only after two matching observations and refreshes it', () => {
    const walls = new OnlineWallLearner();
    const at = (x: number, y: number) => ({ x, y });
    const east = { x: 1, y: 0 };
    walls.record(at(100, 100), east, 0);
    expect(walls.observe(at(100, 100), 14, 100)).toBeNull();
    expect(walls.contacts).toHaveLength(0);
    walls.record(at(100, 100), east, 100);
    // A normal is emitted once accumulated stall evidence reaches 150 ms; confirmation needs two
    // such emissions, so the zero-speed samples at 100, 200, 300 and 400 ms are all significant.
    expect(walls.observe(at(100, 100), 14, 200)).toBeNull();
    walls.record(at(100, 100), east, 200);
    expect(walls.observe(at(100, 100), 14, 300)).toBeNull();
    walls.record(at(100, 100), east, 300);
    const learned = walls.observe(at(100, 100), 14, 400);
    expect(learned?.learned).toBe(true);
    expect(learned?.contact).toEqual({ x: 114, y: 100, nx: 1, ny: 0, at: 400 });
    expect(walls.contacts).toHaveLength(1);
    // Same plane moving along its tangent refreshes the existing contact rather than duplicating it.
    walls.record(at(100, 100), east, 420);
    const refreshed = walls.observe(at(100, 120), 14, 460);
    expect(refreshed?.learned).toBe(false);
    expect(refreshed?.contact).toEqual({ x: 114, y: 120, nx: 1, ny: 0, at: 460 });
    expect(walls.contacts).toHaveLength(1);
  });
  it('infers a normal from sliding along a wall and rejects motion without a wall', () => {
    const walls = new OnlineWallLearner();
    walls.record({ x: 100, y: 100 }, { x: 1, y: 1 }, 0);
    expect(walls.observe({ x: 100, y: 120 }, 14, 100)).toBeNull();
    walls.record({ x: 100, y: 120 }, { x: 1, y: 1 }, 100);
    const wall = walls.observe({ x: 100, y: 140 }, 14, 200);
    expect(wall?.learned).toBe(true);
    expect(wall?.contact.x).toBeCloseTo(114, 6);
    expect(wall?.contact.y).toBeCloseTo(140, 6);
    expect(wall?.contact.nx).toBeCloseTo(1, 6);
    expect(wall?.contact.ny).toBeCloseTo(0, 6);
    // Free movement aligned with the commanded heading gives no obstacle evidence.
    walls.reset();
    walls.record({ x: 100, y: 100 }, { x: 1, y: 0 }, 0);
    expect(walls.observe({ x: 116, y: 100 }, 14, 100)).toBeNull();
    walls.record({ x: 116, y: 100 }, { x: 1, y: 0 }, 100);
    expect(walls.observe({ x: 132, y: 100 }, 14, 200)).toBeNull();
    expect(walls.contacts).toHaveLength(0);
  });
  it('discards partial evidence on clearInput and resets contacts on reset', () => {
    const walls = new OnlineWallLearner();
    walls.record({ x: 10, y: 20 }, { x: -1, y: 0 }, 0);
    expect(walls.observe({ x: 10, y: 20 }, 14, 100)).toBeNull();
    walls.clearInput();
    walls.record({ x: 10, y: 20 }, { x: -1, y: 0 }, 100);
    expect(walls.observe({ x: 10, y: 20 }, 14, 200)).toBeNull();
    walls.record({ x: 10, y: 20 }, { x: -1, y: 0 }, 200);
    expect(walls.observe({ x: 10, y: 20 }, 14, 300)).toBeNull();
    walls.record({ x: 10, y: 20 }, { x: -1, y: 0 }, 300);
    expect(walls.observe({ x: 10, y: 20 }, 14, 400)).toBeNull();
    walls.record({ x: 10, y: 20 }, { x: -1, y: 0 }, 400);
    const learned = walls.observe({ x: 10, y: 20 }, 14, 500);
    expect(learned?.learned).toBe(true);
    expect(learned?.contact).toEqual({ x: 10 - 14, y: 20, nx: -1, ny: 0, at: 500 });
    walls.reset();
    expect(walls.contacts).toHaveLength(0);
  });
});

describe('opt-in learned wall heading guard', () => {
  const eastWall: NavContact = { x: 114, y: 100, nx: 1, ny: 0, at: 1000 };
  it('blocks only headings that push into a fresh local plane; tangent and away headings stay free', () => {
    const player = { x: 100, y: 100 };
    expect(blockingWallForHeading(player, { x: 1, y: 0 }, [eastWall], 1500, 14)).toEqual(eastWall);
    expect(blockingWallForHeading(player, { x: 1, y: 1 }, [eastWall], 1500, 14)).toEqual(eastWall);
    expect(blockingWallForHeading(player, { x: -1, y: 0 }, [eastWall], 1500, 14)).toBeNull();
    expect(blockingWallForHeading(player, { x: 0, y: 1 }, [eastWall], 1500, 14)).toBeNull();
    // Outside the bounded tangential support, after TTL, from the future, or without contacts: no inference.
    expect(blockingWallForHeading({ x: 100, y: 500 }, { x: 1, y: 0 }, [eastWall], 1500, 14)).toBeNull();
    expect(blockingWallForHeading(player, { x: 1, y: 0 }, [eastWall], 20000, 14)).toBeNull();
    expect(blockingWallForHeading(player, { x: 1, y: 0 }, [eastWall], 500, 14)).toBeNull();
    expect(blockingWallForHeading(player, { x: 1, y: 0 }, undefined, 1500, 14)).toBeNull();
    expect(blockingWallForHeading(player, { x: 0, y: 0 }, [eastWall], 1500, 14)).toBeNull();
  });
  it('changes safe-approach headings only when wallGuard is explicitly enabled', () => {
    const view: BattleObservation = {
      world: { width: 3600, height: 2400 },
      player: { x: 100, y: 100, radius: 14, hp: 100, maxHp: 100, level: 1 },
      enemies: [], zones: [], projectiles: [], chests: [],
    };
    const target = { x: 300, y: 100 };
    const plain = chooseSafeApproachDir(view, target, { contacts: [eastWall], nowMs: 1500 });
    expect(plain).toEqual({ x: 1, y: 0 });
    const off = chooseSafeApproachDir(view, target, { contacts: [eastWall], nowMs: 1500, wallGuard: false });
    expect(off).toEqual({ x: 1, y: 0 });
    // Straight through the observed wall: every heading that closes distance east is blocked,
    // so there is no safe committed approach and the caller keeps survival steering.
    expect(chooseSafeApproachDir(view, target, { contacts: [eastWall], nowMs: 1500, wallGuard: true })).toBeNull();
    // For a north-east objective, default still takes the diagonal; with the guard it slides tangentially north.
    const northEast = { x: 300, y: 300 };
    const diagonal = chooseSafeApproachDir(view, northEast, { contacts: [eastWall], nowMs: 1500 });
    expect(diagonal!.x).toBeGreaterThan(0); expect(diagonal!.y).toBeGreaterThan(0);
    const slide = chooseSafeApproachDir(view, northEast, { contacts: [eastWall], nowMs: 1500, wallGuard: true });
    expect(slide).not.toBeNull();
    expect(slide!.x).toBeCloseTo(0, 9); expect(slide!.y).toBeCloseTo(1, 9);
  });
});
