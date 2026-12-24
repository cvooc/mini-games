/** Pure swept-circle solid geometry and policy filtering tests. No browser, DOM or runtime writes. */
import { describe, expect, it } from 'vitest';
import { chooseBattleMove, chooseSafeApproachDir, type MoveCandidateScore } from '../../autoplay/policy';
import { DEFAULT_SOLID_HORIZON_SECONDS, DEFAULT_SOLID_MARGIN, solidFreeTravel, solidHeadingAllowed, solidHeadingClearance, solidObstaclesFromSimObstacles, type SolidObstacle } from '../../autoplay/solids';
import type { BattleObservation } from '../../autoplay/types';

const DIRS: Record<string, { x: number; y: number }> = { E: { x: 1, y: 0 }, W: { x: -1, y: 0 }, N: { x: 0, y: -1 }, S: { x: 0, y: 1 }, NE: { x: 1, y: -1 }, NW: { x: -1, y: -1 }, SE: { x: 1, y: 1 }, SW: { x: -1, y: 1 } };
const player = (x: number, y: number, hp = 100) => ({ x, y, radius: 16, hp, maxHp: 100, level: 1 });
const obsAt = (x: number, y: number, hp = 100): BattleObservation => ({ world: { width: 1600, height: 1600 }, time: 1, player: player(x, y, hp), enemies: [], pickups: [], chests: [] });

describe('solid obstacle adapter: explicit runtime-centre geometry only', () => {
  it('maps only active non-dead solid runtime records and keeps rect/circle/ellipse centres', () => {
    const solids = solidObstaclesFromSimObstacles([
      { x: 100, y: 200, w: 40, h: 80, solid: true, active: true },
      { x: 300, y: 400, r: 28, solid: true },
      { x: 500, y: 600, rx: 150, ry: 110, r: 150, w: 0, h: 0, solid: true, active: true },
      { x: 700, y: 800, w: 40, h: 40, solid: false },
      { x: 700, y: 800, w: 40, h: 40 },
      { x: 700, y: 800, w: 40, h: 40, solid: true, active: false },
      { x: 700, y: 800, w: 40, h: 40, solid: true, dead: true },
      { x: 700, y: 800, w: 0, h: 0, solid: true },
      { x: 700, y: 800, w: 40, h: 40, solid: 'yes' as unknown as boolean },
    ]);
    expect(solids).toEqual([
      { shape: 'rect', x: 100, y: 200, w: 40, h: 80 },
      { shape: 'circle', x: 300, y: 400, r: 28 },
      { shape: 'ellipse', x: 500, y: 600, rx: 150, ry: 110 },
    ]);
    expect(solidObstaclesFromSimObstacles(undefined)).toEqual([]);
  });
});

describe('swept body-circle travel against static solids', () => {
  it('uses forward centre travel minus the body radius for a rectangle and never hardcodes a direction', () => {
    const rect: SolidObstacle = { shape: 'rect', x: 100, y: 100, w: 40, h: 40 };
    expect(solidFreeTravel({ x: 0, y: 100 }, DIRS.E, [rect], 10)).toBeCloseTo(70, 9);
    expect(solidFreeTravel({ x: 200, y: 100 }, DIRS.W, [rect], 10)).toBeCloseTo(70, 9);
    expect(solidFreeTravel({ x: 100, y: 200 }, DIRS.N, [rect], 10)).toBeCloseTo(70, 9);
    expect(solidFreeTravel({ x: 0, y: 100 }, { x: 3, y: 0 }, [rect], 10)).toBeCloseTo(70, 9); // direction is normalized internally
    expect(solidFreeTravel({ x: 0, y: 100 }, DIRS.E, [rect], 14)).toBeCloseTo(66, 9);
  });
  it('keeps legal contact tangent and outward motion free, but blocks inward travel', () => {
    const rect: SolidObstacle = { shape: 'rect', x: 100, y: 100, w: 40, h: 40 };
    // Top face is y=80. With body radius 10, legal touching centre lies on y=70.
    const touching = { x: 100, y: 70 };
    expect(solidFreeTravel(touching, DIRS.E, [rect], 10)).toBe(Infinity);
    expect(solidFreeTravel(touching, DIRS.W, [rect], 10)).toBe(Infinity);
    expect(solidFreeTravel(touching, DIRS.N, [rect], 10)).toBe(Infinity);
    expect(solidFreeTravel(touching, DIRS.S, [rect], 10)).toBe(0);
  });
  it('detects the rounded rectangle corner (Minkowski box + corner disk)', () => {
    const rect: SolidObstacle = { shape: 'rect', x: 100, y: 100, w: 40, h: 40 };
    // From (60,60) toward SE (+x,+y), the ray meets inflated corner disk centred at top-left (80,80), R=10.
    expect(solidFreeTravel({ x: 60, y: 60 }, DIRS.SE, [rect], 10)).toBeCloseTo(Math.hypot(20, 20) - 10, 9);
    // Outside the rounded corner (corner square minus disk) is not blocked by an inflated AABB.
    const outsideCorner = { x: 80 - 8, y: 80 - 8 };
    expect(solidFreeTravel(outsideCorner, { x: -1, y: 1 }, [rect], 10)).toBe(Infinity);
  });
  it('handles circles and runtime-normalized ellipses, including tangency', () => {
    const circle: SolidObstacle = { shape: 'circle', x: 100, y: 100, r: 20 };
    expect(solidFreeTravel({ x: 0, y: 100 }, DIRS.E, [circle], 10)).toBeCloseTo(70, 9);
    expect(solidFreeTravel({ x: 70, y: 100 }, DIRS.N, [circle], 10)).toBe(Infinity); // tangent boundary
    expect(solidFreeTravel({ x: 70, y: 100 }, DIRS.E, [circle], 10)).toBe(0); // inward from boundary
    expect(solidFreeTravel({ x: 0, y: 71 }, DIRS.E, [circle], 10)).toBeCloseTo(100 - Math.sqrt(900 - 29 * 29), 9);
    const ellipse: SolidObstacle = { shape: 'ellipse', x: 100, y: 100, rx: 40, ry: 20 };
    // Inflated radii (50,30): horizontal encounter from x=0 at x=50; top boundary is y=70.
    expect(solidFreeTravel({ x: 0, y: 100 }, DIRS.E, [ellipse], 10)).toBeCloseTo(50, 9);
    expect(solidFreeTravel({ x: 50, y: 70 }, DIRS.E, [ellipse], 10)).toBe(Infinity); // tangent-only touch
    expect(solidFreeTravel({ x: 100, y: 70 }, DIRS.N, [ellipse], 10)).toBe(Infinity);
    expect(solidFreeTravel({ x: 100, y: 70 }, DIRS.S, [ellipse], 10)).toBe(0);
  });
  it('takes the nearest collider, ignores invalid records/empty sets, and rejects invalid rays', () => {
    const far: SolidObstacle = { shape: 'circle', x: 400, y: 100, r: 20 };
    const near: SolidObstacle = { shape: 'rect', x: 150, y: 100, w: 40, h: 40 };
    expect(solidFreeTravel({ x: 0, y: 100 }, DIRS.E, [far, near], 10)).toBeCloseTo(120, 9);
    expect(solidFreeTravel({ x: 0, y: 100 }, DIRS.E, [], 10)).toBe(Infinity);
    expect(solidFreeTravel({ x: 0, y: 100 }, { x: 0, y: 0 }, [near], 10)).toBe(0);
    expect(solidFreeTravel({ x: Number.NaN, y: 100 }, DIRS.E, [near], 10)).toBe(0);
    expect(solidFreeTravel({ x: 0, y: 100 }, DIRS.E, [{ shape: 'circle', x: 50, y: 100, r: 0 } as SolidObstacle], 10)).toBe(Infinity);
  });
});

describe('solid heading clearance gates', () => {
  it('requires speed * horizon + forward margin, monotone in speed and horizon', () => {
    const circle: SolidObstacle[] = [{ shape: 'circle', x: 100, y: 100, r: 20 }];
    const origin = { x: 0, y: 100 };
    const exact = solidHeadingClearance(origin, DIRS.E, circle, { bodyRadius: 10, speed: (70 - DEFAULT_SOLID_MARGIN) / DEFAULT_SOLID_HORIZON_SECONDS });
    expect(exact.freeDistance).toBeCloseTo(70, 9);
    expect(exact.requiredDistance).toBeCloseTo(70, 9);
    expect(exact.allowed).toBe(true); // exact threshold is allowed within float tolerance
    expect(solidHeadingAllowed(origin, DIRS.E, circle, { bodyRadius: 10, speed: 160 })).toBe(false);
    expect(solidHeadingAllowed(origin, DIRS.E, circle, { bodyRadius: 10, speed: 80 })).toBe(true);
    expect(solidHeadingAllowed(origin, DIRS.E, circle, { bodyRadius: 10, speed: 80, horizonSeconds: 1 })).toBe(false);
    expect(solidHeadingAllowed(origin, DIRS.E, circle, { bodyRadius: 10, speed: 80, margin: 2, horizonSeconds: 0.8 })).toBe(true);
    expect(solidHeadingAllowed(origin, DIRS.E, circle, { bodyRadius: 10, speed: 80, margin: 2, horizonSeconds: 0.9 })).toBe(false);
    expect(solidHeadingAllowed({ x: 200, y: 100 }, DIRS.E, circle, { bodyRadius: 10 })).toBe(true);
    expect(solidHeadingClearance(origin, DIRS.E, circle, { bodyRadius: 10 }).freeDistance).toBeCloseTo(70, 9);
  });
});

describe('movement policy applies solids as hard constraints, not soft preferences', () => {
  it('marks a blocked healthy heading and never selects it while another heading is clear', () => {
    const obs = obsAt(400, 500);
    const solid: SolidObstacle = { shape: 'rect', x: 450, y: 500, w: 40, h: 40 };
    let rows: MoveCandidateScore[] = [];
    const dec = chooseBattleMove(obs, { solidObstacles: [solid], onScored: r => { rows = r; } });
    const east = rows.find(r => r.dir.x === 1 && r.dir.y === 0)!;
    expect(east.solidBlocked).toBe(true);
    expect(east.solidFreeDistance).toBeCloseTo(14, 8); // left face 430 - body16 - origin400
    expect(rows.some(r => r.solidBlocked === false && finiteScore(r))).toBe(true);
    const chosen = rows.find(r => Math.hypot(r.dir.x - dec.x, r.dir.y - dec.y) < 1e-9);
    expect(chosen?.solidBlocked).toBe(false);
    expect(dec.reason).not.toMatch(/^all headings blocked by solids/);
  });
  it('blocks an inward chest approach but allows the same approach with no solid geometry', () => {
    const obs = obsAt(400, 500);
    const target = { x: 620, y: 500 };
    expect(chooseSafeApproachDir(obs, target)).toEqual({ x: 1, y: 0 });
    const solid: SolidObstacle = { shape: 'rect', x: 450, y: 500, w: 40, h: 40 };
    expect(chooseSafeApproachDir(obs, target, { solidObstacles: [solid] })).toBeNull();
  });
  it('when every heading is blocked, deterministically maximizes remaining body-clear travel', () => {
    // Closed square cavity with inner edges x=20..180, y=20..180 around player (100,100).
    // Cardinal travel is ~64px; diagonal travel is ~97px. All are under the 118.7px requirement.
    const frame: SolidObstacle[] = [
      { shape: 'rect', x: 0, y: 100, w: 40, h: 240 }, { shape: 'rect', x: 200, y: 100, w: 40, h: 240 },
      { shape: 'rect', x: 100, y: 0, w: 240, h: 40 }, { shape: 'rect', x: 100, y: 200, w: 240, h: 40 },
    ];
    let rows: MoveCandidateScore[] = [];
    const dec = chooseBattleMove(obsAt(100, 100), { solidObstacles: frame, onScored: r => { rows = r; } });
    expect(rows).toHaveLength(8);
    expect(rows.every(r => r.solidBlocked === true)).toBe(true);
    const bestFree = Math.max(...rows.map(r => r.solidFreeDistance ?? -1));
    const cardinals = rows.filter(r => r.dir.x === 0 || r.dir.y === 0).map(r => r.solidFreeDistance!);
    expect(bestFree).toBeGreaterThan(Math.max(...cardinals) + 20);
    expect(Math.abs(dec.x)).toBeCloseTo(Math.SQRT1_2, 9); expect(Math.abs(dec.y)).toBeCloseTo(Math.SQRT1_2, 9);
    expect(dec.mode).toBe('orbit');
    expect(dec.reason).toMatch(/^all headings blocked by solids; maximum remaining travel /);
    expect(dec.reason).toContain(bestFree.toFixed(1) + 'px');
    const repeat = chooseBattleMove(obsAt(100, 100), { solidObstacles: frame });
    expect(repeat).toEqual(dec);
  });
  it('does not invoke solid fallback when no solid geometry is supplied', () => {
    const dec = chooseBattleMove(obsAt(400, 500), {});
    expect(dec.reason).not.toMatch(/^all headings blocked by solids/);
  });
});

function finiteScore(row: MoveCandidateScore): boolean { return Number.isFinite(row.score); }
