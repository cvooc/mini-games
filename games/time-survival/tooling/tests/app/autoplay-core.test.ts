/** Pure unit coverage for the real-browser autoplay driver's coordinate, policy, safety and reporting logic. No browser needed. */
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  clientToLogical, inJoystickArea, interpolatePath, joystickArea, joystickBase, joystickTarget,
  logicalToClient, regionAtLogical, regionTapPoint, regionVisibleFraction, resolveGeometry,
} from '../../autoplay/geometry';
import { aimHeadingSafe, chooseAim, chooseBattleMove, chooseMove, chooseSafeApproachDir, chooseUpgrade, headingStaysOnWalkable, hpRatioOf, isOnWalkableGround, pickupWeight, quantizeDir8, rankCards, shouldRetarget, wallRiskAt, type MoveCandidateScore, type NavContact, type WalkRect } from '../../autoplay/policy';
import { RunReporter, auditLayout, makeRunId, sanitizeFilePart } from '../../autoplay/reporter';
import { AutoplayDriver } from '../../autoplay/driver';
import type { BattleObservation, HitRegion, ObservedCard, ViewportState } from '../../autoplay/types';

const portrait: ViewportState = { cssWidth: 390, cssHeight: 844, width: 720, height: 1558, scale: 390 / 720, safeTop: 44, safeBottom: 34, presented: false };
const region = (id: string, x: number, y: number, w: number, h: number): HitRegion => ({ id, x, y, w, h, cx: x + w / 2, cy: y + h / 2 });
const player = (x: number, y: number, hp = 100, maxHp = 100) => ({ x, y, radius: 16, hp, maxHp, level: 1 });
const enemy = (id: number, x: number, y: number, extra: Record<string, unknown> = {}) => ({ id, typeId: 'E01', x, y, radius: 16, hp: 20, maxHp: 20, speed: 70, ...extra });

describe('autoplay geometry: live canvas rect + viewport, never fixed 720x1280', () => {
  it('maps logical/client in portrait using the live scale and dynamic logical height', () => {
    const g = resolveGeometry(portrait, { x: 0, y: 0, width: 390, height: 844 });
    expect(g.scale).toBeCloseTo(390 / 720, 9);
    expect(g.visibleLogical).toEqual({ x0: 0, y0: 0, x1: 720, y1: 1558 });
    const p = logicalToClient({ x: 360, y: 779 }, g);
    expect(p.x).toBeCloseTo(195, 6); expect(p.y).toBeCloseTo(779 * 390 / 720, 6);
    const back = clientToLogical(p, g);
    expect(back.x).toBeCloseTo(360, 6); expect(back.y).toBeCloseTo(779, 6);
  });
  it('supports centered presentation letterboxing and explicit offsets', () => {
    const landscape: ViewportState = { cssWidth: 1200, cssHeight: 800, width: 720, height: 1280, scale: 0.625, safeTop: 30, safeBottom: 20, presented: true };
    const g = resolveGeometry(landscape, { x: 10, y: 20, width: 1200, height: 800 });
    expect(g.offsetX).toBeCloseTo(375, 6); expect(g.offsetY).toBeCloseTo(0, 6);
    const p = logicalToClient({ x: 0, y: 0 }, g);
    expect(p.x).toBeCloseTo(10 + 375, 6); expect(p.y).toBeCloseTo(20, 6);
    const back = clientToLogical(p, g);
    expect(back.x).toBeCloseTo(0, 6); expect(back.y).toBeCloseTo(0, 6);
    const explicit = resolveGeometry({ ...portrait, offsetX: 12, offsetY: -8 }, { x: 5, y: 7, width: 390, height: 844 });
    expect(explicit.offsetX).toBe(12); expect(explicit.offsetY).toBe(-8);
  });
  it('accounts for CSS-scaled canvas rects', () => {
    const g = resolveGeometry(portrait, { x: 40, y: 60, width: 780, height: 1688 });
    expect(g.cssScaleX).toBeCloseTo(2, 9); expect(g.cssScaleY).toBeCloseTo(2, 9);
    const p = logicalToClient({ x: 100, y: 200 }, g);
    expect(p.x).toBeCloseTo(40 + 100 * (390 / 720) * 2, 6);
    expect(p.y).toBeCloseTo(60 + 200 * (390 / 720) * 2, 6);
    expect(clientToLogical(p, g).x).toBeCloseTo(100, 6);
  });
  it('clips offscreen hit regions and chooses a tappable visible point', () => {
    const g = resolveGeometry(portrait, { x: 0, y: 0, width: 390, height: 844 });
    const r = region('ui14_card_2', 100, 1500, 300, 260);
    expect(regionVisibleFraction(r, g)).toBeGreaterThan(0.15);
    expect(regionVisibleFraction(r, g)).toBeLessThan(0.3);
    const p = regionTapPoint(r, g, 8)!;
    const lp = clientToLogical(p, g);
    expect(lp.y).toBeLessThanOrEqual(1558 - 8 + 0.001); expect(lp.y).toBeGreaterThan(1540);
    expect(lp.x).toBeGreaterThanOrEqual(r.x); expect(lp.x).toBeLessThanOrEqual(r.x + r.w);
    const gone = region('gone', 0, 1600, 100, 80);
    expect(regionTapPoint(gone, g)).toBeNull();
    expect(regionVisibleFraction(gone, g)).toBe(0);
  });
  it('builds a joystick base inside the accepted area and clamps drag reach away from regions', () => {
    const g = resolveGeometry(portrait, { x: 0, y: 0, width: 390, height: 844 });
    const a = joystickArea(g);
    expect(a).toEqual({ x0: 0, y0: 44 + 316, x1: 720, y1: 1558 - 34 - 16 });
    const base = joystickBase(g);
    expect(inJoystickArea(base, g)).toBe(true);
    expect(regionAtLogical([region('hud_pause', 640, 80, 56, 56)], base)).toBeNull();
    const right = joystickTarget(base, { x: 1, y: 0 }, g);
    expect(right.x).toBeCloseTo(base.x + 48, 2); expect(right.y).toBe(base.y);
    const up = joystickTarget(base, { x: 0, y: -1 }, g);
    expect(up.y).toBeCloseTo(base.y - 48, 2);
    const tiny = resolveGeometry({ ...portrait, cssHeight: 400, height: 960 }, { x: 0, y: 0, width: 390, height: 400 });
    const clamped = joystickTarget(joystickBase(tiny), { x: 0, y: -1 }, tiny, 999);
    expect(inJoystickArea(clamped, tiny)).toBe(true);
  });
  it('provides deterministic path interpolation and topmost region lookup', () => {
    const path = interpolatePath({ x: 0, y: 0 }, { x: 100, y: 50 }, 4);
    expect(path).toHaveLength(5); expect(path[2]).toEqual({ x: 50, y: 25 });
    const hit = regionAtLogical([region('a', 0, 0, 100, 100), region('b', 20, 20, 40, 40)], { x: 30, y: 30 });
    expect(hit?.id).toBe('b');
  });
});

describe('autoplay movement and upgrade policy', () => {
  it('computes hp ratios safely and weighs healing pickups higher at low health', () => {
    expect(hpRatioOf(null)).toBe(1);
    expect(hpRatioOf({ player: player(0, 0, 25, 100) })).toBeCloseTo(0.25, 6);
    expect(pickupWeight('ITEM03', 0.3)).toBeGreaterThan(pickupWeight('ITEM03', 0.9));
    expect(pickupWeight('ITEM02', 0.3)).toBeLessThan(pickupWeight('ITEM01', 0.3));
  });
  it('flees a close enemy at low hp and prefers the direction increasing clearance', () => {
    const obs: BattleObservation = { world: { width: 1600, height: 1600 }, time: 3, player: player(400, 400, 18, 100), enemies: [enemy(1, 430, 400)], pickups: [], chests: [] };
    const dec = chooseMove(obs);
    expect(dec.x).toBeLessThan(-0.2);
    expect(['flee', 'kite']).toContain(dec.mode);
    expect(dec.nearestClearance).toBeLessThan(0);
  });
  it('moves toward a nearby pickup when healthy and safe', () => {
    const obs: BattleObservation = { world: { width: 1600, height: 1600 }, time: 1, player: player(500, 500, 100, 100), enemies: [], pickups: [{ id: 9, typeId: 'ITEM03', x: 620, y: 500, radius: 12 }], chests: [] };
    const dec = chooseMove(obs);
    expect(dec.x).toBeGreaterThan(0.5);
    expect(dec.mode).toBe('pickup');
  });
  it('closes into fan reach while healthy, disengages when hurt, and only aims inside fan range', () => {
    const fan = { id: 'W01', level: 1, cooldown: 0.12, cooldownMax: 1.2 };
    const baseP = { ...player(500, 500, 100, 100), weapons: [fan] };
    const healthy: BattleObservation = { world: { width: 3600, height: 2400 }, time: 2, player: baseP, enemies: [enemy(1, 690, 500)], pickups: [], chests: [] };
    const hunt = chooseMove(healthy);
    expect(hunt.x).toBeGreaterThan(0.6);
    expect(Math.abs(hunt.y)).toBeLessThan(0.8);
    expect(hunt.mode).toBe('hunt');
    const hurt = { ...healthy, player: { ...baseP, hp: 25, weapons: [fan] } };
    expect(chooseMove(hurt).x).toBeLessThan(-0.4);
    const inReach = { ...healthy, enemies: [enemy(1, 630, 500)], player: baseP };
    expect(chooseAim(inReach).active).toBe(true);
    expect(chooseAim(inReach).dir.x).toBeCloseTo(1, 5);
    const readyFar = { ...healthy, player: { ...baseP, weapons: [{ ...fan, cooldown: 0.02 }] } };
    expect(chooseAim(readyFar).active).toBe(false);
    // At swing readiness, straight-in aim replaces the kiting tangent without any runtime help.
    const readyInReach = { ...inReach, player: { ...inReach.player, weapons: [{ ...fan, cooldown: 0.01 }] } };
    expect(chooseAim(readyInReach).active).toBe(true);
    expect(chooseAim(readyInReach).targetId).toBe(1);
  });
  it('prioritizes the evolution CHEST02 over CHEST01 when both are nearby', () => {
    const obs: BattleObservation = { world: { width: 1600, height: 1600 }, time: 260, player: player(800, 800, 100, 100), enemies: [], pickups: [], chests: [
      { id: 1, kind: 'CHEST01', x: 980, y: 800, radius: 20, opened: false },
      { id: 2, kind: 'CHEST02', x: 680, y: 800, radius: 20, opened: false },
    ] };
    const dec = chooseMove(obs);
    expect(dec.mode).toBe('chest');
    expect(dec.x).toBeLessThan(-0.3);
    expect(dec.reason).toContain('CHEST02');
  });
  it('stays inside arena bounds when pressed toward a wall and ignores opened chests', () => {
    const obs: BattleObservation = { world: { width: 1600, height: 1600 }, time: 4, player: player(30, 800, 100, 100), enemies: [enemy(1, 10, 800)], pickups: [], chests: [{ id: 1, kind: 'CHEST02', x: 20, y: 800, radius: 20, opened: true }] };
    const dec = chooseMove(obs);
    expect(dec.x).toBeGreaterThan(-0.2);
    expect(dec.mode).not.toBe('chest');
  });
  it('has no motion when player observation is missing', () => {
    const dec = chooseMove(null);
    expect(dec.x).toBe(0); expect(dec.y).toBe(0);
  });
  it('chooses emergency heal at low hp, weapon upgrades at healthy hp, and prefers cooldown passive', () => {
    const cards = [
      { key: 'a', kind: 'weapon', itemId: 'W09', title: 'New weapon', tag: 'new', nextLevel: 1 },
      { key: 'b', kind: 'heal', itemId: null, title: 'Heal', tag: 'fallback' },
      { key: 'c', kind: 'passive', itemId: 'P07', title: 'Cooldown', tag: 'new', nextLevel: 1 },
      { key: 'd', kind: 'weapon', itemId: 'W01', title: 'Upgrade weapon', tag: 'upgrade', nextLevel: 3 },
    ] as ObservedCard[];
    expect(chooseUpgrade(cards, { hpRatio: 0.18 })?.card.kind).toBe('heal');
    const ranked = rankCards(cards, { hpRatio: 0.9, weaponCount: 2 });
    expect(ranked.map(x => x.card.kind)).toContain('weapon');
    // An independent auto-target weapon (W09) is preferred early over another W01 level.
    expect(ranked[0].card.key).toBe('a');
    expect(ranked[0].reason).toContain('auto-target');
    expect(chooseUpgrade([cards[2]], { hpRatio: 0.9 })?.card.key).toBe('c');
    expect(rankCards(cards, { hpRatio: 0.9 })[0].score).toBeGreaterThanOrEqual(rankCards(cards, { hpRatio: 0.9 })[1].score);
  });
  it('retargets only when no direction or angle changed enough', () => {
    expect(shouldRetarget(null, { x: 1, y: 0 })).toBe(true);
    expect(shouldRetarget({ x: 1, y: 0 }, { x: 1, y: 0.02 }, 0.2)).toBe(false);
    expect(shouldRetarget({ x: 1, y: 0 }, { x: -1, y: 0 }, 0.2)).toBe(true);
    expect(shouldRetarget({ x: 1, y: 0 }, { x: 0, y: 0 }, 0.2)).toBe(true);
  });
  it('penalizes moving beyond learned wall planes but allows sliding or stepping inward', () => {
    const contacts: NavContact[] = [{ x: 420, y: 500, nx: 1, ny: 0, at: 1000 }];
    const beyond = wallRiskAt({ x: 515, y: 500 }, contacts, 1500);
    const tangent = wallRiskAt({ x: 420, y: 590 }, contacts, 1500);
    const inward = wallRiskAt({ x: 330, y: 500 }, contacts, 1500);
    expect(beyond).toBeGreaterThan(tangent);
    expect(tangent).toBeGreaterThanOrEqual(0);
    expect(inward).toBe(0);
    expect(wallRiskAt({ x: 515, y: 500 }, contacts, 50000)).toBe(0);
    const obs: BattleObservation = { world: { width: 3600, height: 2400 }, time: 2, player: player(405, 500, 100, 100), enemies: [], pickups: [], chests: [] };
    const dec = chooseMove(obs, { contacts, nowMs: 1500 });
    const lookahead = 96;
    expect(wallRiskAt({ x: 405 + dec.x * lookahead, y: 500 + dec.y * lookahead }, contacts, 1500)).toBeLessThan(120);
    expect(dec.x).toBeLessThanOrEqual(0.01);
  });
  it('separates guard-only contacts from optional soft wall risk', () => {
    const contacts: NavContact[] = [{ x: 420, y: 500, nx: 1, ny: 0, at: 1000 }];
    const obs: BattleObservation = { world: { width: 3600, height: 2400 }, time: 2, player: player(405, 500, 100, 100), enemies: [], pickups: [], chests: [] };
    const anchor = { x: 405, y: 500 };
    let softRows: MoveCandidateScore[] = [];
    chooseBattleMove(obs, { anchor, contacts, nowMs: 1500, onScored: rows => { softRows = rows; } });
    expect(softRows.find(r => r.dir.x > 0.999)!.wallCost).toBeGreaterThan(0);
    expect(softRows.every(r => !r.wallBlocked)).toBe(true);
    let guardRows: MoveCandidateScore[] = [];
    const guarded = chooseBattleMove(obs, { anchor, guardContacts: contacts, wallGuard: true, nowMs: 1500, onScored: rows => { guardRows = rows; } });
    expect(guardRows.every(r => r.wallCost === 0)).toBe(true);
    expect(guardRows.find(r => r.dir.x > 0.999)!.wallBlocked).toBe(true);
    expect(guarded.x).toBeCloseTo(0, 9); expect(guarded.y).toBeCloseTo(1, 9);
    // Supplying guard contacts without enabling the guard still has no soft-risk side effect.
    let inactiveRows: MoveCandidateScore[] = [];
    chooseBattleMove(obs, { anchor, guardContacts: contacts, nowMs: 1500, onScored: rows => { inactiveRows = rows; } });
    expect(inactiveRows.every(r => r.wallCost === 0 && !r.wallBlocked)).toBe(true);
  });
  it('aims toward the nearest enemy only near W01 swing readiness and never through a wall', () => {
    const base = { x: 500, y: 500, radius: 14, hp: 100, maxHp: 100, level: 1, weapons: [{ id: 'W01', level: 1, cooldown: 0.12, cooldownMax: 1.2 }] };
    const obs: BattleObservation = { world: { width: 3600, height: 2400 }, time: 5, player: base, enemies: [enemy(1, 610, 500), enemy(2, 420, 620)], pickups: [], chests: [] };
    const aim = chooseAim(obs);
    expect(aim.active).toBe(true);
    expect(aim.targetId).toBe(1);
    expect(aim.dir.x).toBeCloseTo(1, 6); expect(aim.dir.y).toBeCloseTo(0, 6);
    expect(chooseAim({ ...obs, player: { ...base, weapons: [{ id: 'W01', level: 1, cooldown: 0.8, cooldownMax: 1.2 }] } }).active).toBe(false);
    expect(chooseAim({ ...obs, enemies: [enemy(1, 760, 500)] }).active).toBe(false);
    // Low-health aim is allowed while the predicted heading remains safe; only zero HP is inactive here.
    expect(chooseAim({ ...obs, player: { ...base, hp: 18 }, enemies: [enemy(1, 610, 500)] }).active).toBe(true);
    expect(chooseAim({ ...obs, player: { ...base, hp: 0 }, enemies: [enemy(1, 690, 500)] }).active).toBe(false);
    // Safety gate: a nearby threat (including an explicitly charging enemy) on the aim heading rejects it.
    expect(aimHeadingSafe(obs, { x: 1, y: 0 })).toBe(true);
    expect(aimHeadingSafe({ ...obs, enemies: [enemy(1, 560, 500, { statuses: ['charging'], speed: 70 })] }, { x: 1, y: 0 })).toBe(false);
    const blocked: NavContact[] = [{ x: 518, y: 500, nx: 1, ny: 0, at: 1000 }];
    expect(chooseAim(obs, { contacts: blocked, nowMs: 1200 }).active).toBe(false);
  });
  it('snaps steering to the app joystick eight-way movement grid including diagonals and zero input', () => {
    const near = (v: { x: number; y: number }, x: number, y: number) => {
      expect(v.x).toBeCloseTo(x, 6); expect(v.y).toBeCloseTo(y, 6);
    };
    near(quantizeDir8({ x: 1, y: 0.1 }), 1, 0);
    near(quantizeDir8({ x: 0.9, y: 0.9 }), Math.SQRT1_2, Math.SQRT1_2);
    near(quantizeDir8({ x: -1, y: 0.01 }), -1, 0);
    near(quantizeDir8({ x: 0, y: -2 }), 0, -1);
    near(quantizeDir8({ x: 0, y: 0 }), 1, 0);
    near(quantizeDir8({ x: Number.NaN, y: 1 }), 1, 0);
    // The snapped vector always lies on a 45-degree grid and keeps unit length.
    for (let a = 0; a < 360; a += 11) {
      const d = quantizeDir8({ x: Math.cos(a * Math.PI / 180), y: Math.sin(a * Math.PI / 180) });
      expect(Math.hypot(d.x, d.y)).toBeCloseTo(1, 6);
      expect(Number.isInteger(Math.round(Math.atan2(d.y, d.x) / (Math.PI / 4)))).toBe(true);
    }
  });
  it('orbit-controller evaluates tangent motion around home, collects loot, and chases CHEST02', () => {
    const anchor = { x: 800, y: 800 };
    const at = (x: number, y: number, hp = 100, maxHp = 100): BattleObservation => ({
      world: { width: 3600, height: 2400 }, time: 3, player: player(x, y, hp, maxHp), enemies: [], pickups: [], chests: [],
    });
    // Standing east of home and healthy: the clockwise screen tangent points down.
    const orbit = chooseBattleMove(at(950, 800), { anchor, homeRadius: 230 });
    expect(orbit.mode).toBe('orbit');
    expect(orbit.x).toBeCloseTo(0, 6); expect(orbit.y).toBeCloseTo(1, 6);
    // Reversing the loop sign sends the tangent upward in the same state.
    expect(chooseBattleMove(at(950, 800), { anchor, homeRadius: 230, orbitSign: -1 }).y).toBeCloseTo(-1, 6);
    // A heal pickup east of the hero outweighs the downward orbit bonus.
    const loot = { ...at(800, 800, 70, 100), pickups: [{ id: 9, typeId: 'ITEM03', x: 840, y: 800, radius: 12 }] };
    const sweep = chooseBattleMove(loot, { anchor, homeRadius: 230 });
    expect(sweep.mode).toBe('pickup'); expect(sweep.x).toBeGreaterThan(0.9);
    // The mandatory evolution chest wins over a nearer normal chest and beats orbiting.
    const chest = { ...at(800, 800), chests: [
      { id: 1, kind: 'CHEST01', x: 770, y: 800, radius: 20, opened: false },
      { id: 2, kind: 'CHEST02', x: 1040, y: 800, radius: 20, opened: false },
    ] };
    const chestMove = chooseBattleMove(chest, { anchor, homeRadius: 230 });
    expect(chestMove.mode).toBe('chest'); expect(chestMove.x).toBeGreaterThan(0.9);
    expect(chestMove.reason).toContain('CHEST02');
    // Evolution-chest commitment is gated by hard clearance, not the old 48% heuristic: 26% is eligible, 24% is not.
    expect(chooseBattleMove({ ...chest, player: player(800, 800, 26) }, { anchor, homeRadius: 230 }).mode).toBe('chest');
    expect(chooseBattleMove({ ...chest, player: player(800, 800, 24) }, { anchor, homeRadius: 230 }).mode).not.toBe('chest');
  });
  it('retreats from close enemies at low hp, avoids learned wall planes, and stays inert without observation', () => {
    expect(chooseBattleMove(null)).toMatchObject({ x: 0, y: 0, mode: 'roam' });
    const hurt: BattleObservation = {
      world: { width: 3600, height: 2400 }, time: 4, player: player(800, 800, 28, 100),
      enemies: [enemy(1, 850, 800)], pickups: [], chests: [],
    };
    const flee = chooseBattleMove(hurt, { anchor: { x: 800, y: 800 } });
    expect(['flee', 'retreat']).toContain(flee.mode);
    expect(flee.x).toBeLessThan(-0.2);
    const contacts: NavContact[] = [{ x: 830, y: 800, nx: -1, ny: 0, at: 1000 }];
    const healthy: BattleObservation = {
      world: { width: 3600, height: 2400 }, time: 4, player: player(860, 800), enemies: [], pickups: [], chests: [],
    };
    const steer = chooseBattleMove(healthy, { anchor: { x: 800, y: 800 }, contacts, nowMs: 1200 });
    expect(steer.x).toBeGreaterThanOrEqual(-0.01);
    expect(wallRiskAt({ x: 860 + steer.x * 83.2, y: 800 + steer.y * 83.2 }, contacts, 1200)).toBeLessThan(120);
  });
  it('opens a pocket before contact: close threats retreat earlier when hurt and react to a touching enemy when healthy', () => {
    const at = (hp: number, ex: number, extra: Record<string, unknown> = {}): BattleObservation => ({
      world: { width: 3600, height: 2400 }, time: 9, player: player(800, 800, hp),
      enemies: [enemy(1, ex, 800, extra)], pickups: [], chests: [],
    });
    // Clearance is center distance minus both radii (16 + 16 = 32). At 75% hp an enemy 111px away means 79px gap.
    expect(chooseBattleMove(at(75, 911), { anchor: { x: 800, y: 800 } }).mode).toBe('retreat');
    expect(chooseBattleMove(at(75, 913), { anchor: { x: 800, y: 800 } }).mode).toBe('orbit');
    // A fully healthy hero already breaks away from a very close (<40px gap) enemy: center 71px -> gap 39px.
    expect(chooseBattleMove(at(100, 871), { anchor: { x: 800, y: 800 } }).mode).toBe('retreat');
    expect(chooseBattleMove(at(100, 873), { anchor: { x: 800, y: 800 } }).mode).toBe('orbit');
  });
  it('commits to CHEST02 only along a safe heading making positive progress, otherwise returns null', () => {
    const clear: BattleObservation = { world: { width: 3600, height: 2400 }, time: 1, player: player(500, 500, 43), enemies: [], pickups: [], chests: [] };
    const east = chooseSafeApproachDir(clear, { x: 620, y: 500 });
    expect(east).not.toBeNull(); expect(east!.x).toBeGreaterThan(0.9); expect(east!.y).toBeCloseTo(0, 6);
    // An enemy directly between hero and chest makes every positive-progress diagonal unsafe too.
    const blocked: BattleObservation = { ...clear, enemies: [enemy(1, 530, 500)] };
    expect(chooseSafeApproachDir(blocked, { x: 620, y: 500 })).toBeNull();
  });
 it('releases the home leash completely at low hp and treats a nearby heal as part of escape', () => {
    // Critical threshold is hp < 25% (the earlier 28% sample is merely hurt and keeps normal orbit steering).
    const hurtNotCritical: BattleObservation = { world: { width: 3600, height: 2400 }, time: 8, player: player(1400, 800, 28, 100), enemies: [], pickups: [], chests: [] };
    expect(chooseBattleMove(hurtNotCritical, { anchor: { x: 800, y: 800 } }).mode).toBe('orbit');
    // Far outside the starting orbit circle; previously the leash dragged the critical hero back inward.
    const low: BattleObservation = {
      world: { width: 3600, height: 2400 }, time: 8, player: player(1400, 800, 24, 100), enemies: [], pickups: [], chests: [],
    };
    const flee = chooseBattleMove(low, { anchor: { x: 800, y: 800 }, homeRadius: 230 });
    expect(flee.mode).toBe('flee');
    expect(flee.x).toBeGreaterThan(0.9);
    expect(Math.abs(flee.y)).toBeLessThan(0.01);
    const heal = { ...low, pickups: [{ id: 5, typeId: 'ITEM03', x: 1430, y: 800, radius: 12 }] };
    const grab = chooseBattleMove(heal, { anchor: { x: 800, y: 800 } });
    expect(grab.mode).toBe('pickup');
    expect(grab.x).toBeGreaterThan(0.9);
    expect(grab.reason).toContain('healing');
    // A close crowd to the east still turns the escape west and never toward the home anchor.
    const west = player(1800, 800, 24, 100);
    const crowd: BattleObservation = { ...low, player: west, enemies: [enemy(1, 1840, 800), enemy(2, 1820, 820)] };
    const out = chooseBattleMove(crowd, { anchor: { x: 800, y: 800 } });
    expect(['flee', 'pickup']).toContain(out.mode);
    expect(out.x).toBeLessThan(-0.2);
  });
  it('aligns W02 only on a heading whose narrow corridor contains enemies and never aims at critical hp', () => {
    const base = { x: 500, y: 500, radius: 14, hp: 100, maxHp: 100, level: 1, weapons: [{ id: 'W02', level: 1, cooldown: 0.04, cooldownMax: 0.55 }] };
    const obs: BattleObservation = { world: { width: 3600, height: 2400 }, time: 6, player: base, enemies: [enemy(1, 700, 512), enemy(2, 900, 760)], pickups: [], chests: [] };
    const aim = chooseAim(obs);
    expect(aim.active).toBe(true);
    expect(aim.weaponId).toBe('W02');
    expect(aim.targetId).toBe(1);
    expect(aim.dir.x).toBeCloseTo(1, 6); expect(aim.dir.y).toBeCloseTo(0, 6);
    // At 17 degrees off due-east, a straight shot off the 8-way grid misses; do not pretend to aim.
    expect(chooseAim({ ...obs, enemies: [enemy(1, 700, 560)] }).active).toBe(false);
    // Not yet ready for the next shot stays inactive; hp>0 is allowed when the corridor prediction is safe.
    expect(chooseAim({ ...obs, player: { ...base, weapons: [{ id: 'W02', level: 1, cooldown: 0.3, cooldownMax: 0.55 }] } }).active).toBe(false);
    expect(chooseAim({ ...obs, player: { ...base, hp: 18 } }).active).toBe(true);
    expect(chooseAim({ ...obs, player: { ...base, hp: 0 } }).active).toBe(false);
  });
  it('prefers the quantity/duration passive only when a scaling weapon is actually held', () => {
    const p06: ObservedCard = { key: 'p06', kind: 'passive', itemId: 'P06', title: 'Amount', tag: 'upgrade', nextLevel: 2 };
    const w01: ObservedCard = { key: 'w01', kind: 'weapon', itemId: 'W01', title: 'Fan upgrade', tag: 'upgrade', nextLevel: 4 };
    const cards = [w01, p06];
    const synergy = rankCards(cards, { hpRatio: 0.6, weaponCount: 3, weaponIds: ['W01', 'W02', 'W10'] });
    expect(synergy[0].card.key).toBe('p06');
    expect(synergy[0].score).toBeGreaterThan(rankCards(cards, { hpRatio: 0.6, weaponIds: ['W01'] })[0].score);
    expect(rankCards(cards, { hpRatio: 0.6, weaponCount: 1, weaponIds: ['W01'] })[0].card.key).toBe('w01');
    expect(chooseUpgrade([w01, p06, { key: 'h', kind: 'heal', itemId: null, title: 'Heal' } as ObservedCard], { hpRatio: 0.25, weaponIds: ['W02', 'W10'] })?.card.kind).toBe('heal');
  });
});

describe('autoplay static map terrain candidate', () => {
  const corridor: readonly WalkRect[] = [{ x: 0, y: 0, w: 800, h: 900 }];
  it('accepts only points and headings on the union of walkable rectangles', () => {
    expect(isOnWalkableGround(799.5, 450, corridor)).toBe(true);
    expect(isOnWalkableGround(800.02, 450, corridor)).toBe(false);
    expect(isOnWalkableGround(5000, 5000, undefined)).toBe(true);
    expect(headingStaysOnWalkable(760, 450, { x: 1, y: 0 }, 160, corridor)).toBe(false);
    expect(headingStaysOnWalkable(760, 450, { x: 0, y: 1 }, 160, corridor)).toBe(true);
    expect(headingStaysOnWalkable(760, 450, { x: 1, y: 0 }, 160, undefined)).toBe(true);
    const union: readonly WalkRect[] = [{ x: 0, y: 0, w: 600, h: 400 }, { x: 400, y: 400, w: 400, h: 400 }];
    expect(isOnWalkableGround(500, 300, union)).toBe(true);
    expect(isOnWalkableGround(500, 500, union)).toBe(true);
    // Concave outside corner: legal at the vertical and horizontal arms, not the missing quadrant.
    expect(headingStaysOnWalkable(410, 390, { x: 1, y: 0 }, 160, union)).toBe(true);
    expect(headingStaysOnWalkable(590, 390, { x: 1, y: -1 }, 160, union)).toBe(false);
  });
  it('rejects a fleeing heading that would pin the hero into an interior map wall', () => {
    const obs: BattleObservation = {
      world: { width: 3600, height: 2400 }, time: 8, player: player(760, 450, 100, 100),
      enemies: [enemy(1, 730, 445), enemy(2, 745, 480)], pickups: [], chests: [],
    };
    let freeRows: MoveCandidateScore[] = [];
    const free = chooseBattleMove(obs, { anchor: { x: 720, y: 450 }, onScored: rows => { freeRows = rows; } });
    expect(freeRows.every(r => !r.terrainBlocked)).toBe(true);
    expect(free.x).toBeGreaterThan(0.6); // without map geometry the policy pushes east toward the wall
    let rows: MoveCandidateScore[] = [];
    const mapped = chooseBattleMove(obs, { anchor: { x: 720, y: 450 }, walkRects: corridor, onScored: r => { rows = r; } });
    const blocked = rows.filter(r => r.terrainBlocked);
    expect(blocked).toHaveLength(3);
    expect(blocked.some(r => r.dir.x > 0.999 && Math.abs(r.dir.y) < 1e-9)).toBe(true);
    expect(blocked.every(r => r.dir.x > 0)).toBe(true);
    expect(mapped.x).toBeLessThanOrEqual(0.001);
    expect(Math.abs(mapped.y)).toBeCloseTo(1, 9);
    expect(Number.isFinite(mapped.score)).toBe(true);
  });
  it('will not commit a chest approach through non-walkable interior terrain', () => {
    const obs: BattleObservation = {
      world: { width: 3600, height: 2400 }, time: 260, player: player(760, 450, 100, 100), enemies: [],
      pickups: [], chests: [{ id: 1, kind: 'CHEST02', x: 798, y: 450, radius: 20, opened: false }],
    };
    expect(chooseSafeApproachDir(obs, { x: 798, y: 450 })).toEqual({ x: 1, y: 0 });
    expect(chooseSafeApproachDir(obs, { x: 798, y: 450 }, { walkRects: corridor })).toBeNull();
    const mapped = chooseBattleMove(obs, { walkRects: corridor });
    expect(mapped.x).toBeLessThanOrEqual(1e-9);
  });
});

describe('autoplay reporter and layout audit', () => {
  const dirs: string[] = [];
  afterEach(async () => { while (dirs.length) await rm(dirs.pop()!, { recursive: true, force: true }); });
  it('writes append-only JSONL events, screenshots and a summary', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ts-autoplay-report-')); dirs.push(root);
    const rep = new RunReporter({ rootDir: root, runId: 'unit-run' });
    await rep.init();
    await rep.event('first', { n: 1 });
    const shot = await rep.screenshot({ async screenshot(opts) { await writeFile(opts.path, Buffer.from([137, 80, 78, 71])); } }, 'shot/../one?');
    expect(shot).toMatch(/screenshots[\\/]shot_.._one_?\.png$/);
    await rep.event('last', { ok: true });
    const raw = await readFile(rep.eventsPath, 'utf8');
    const events = raw.trim().split('\n').map(l => JSON.parse(l));
    expect(events.map(e => e.kind)).toEqual(['first', 'screenshot', 'last']);
    expect(events.map(e => e.seq)).toEqual([1, 2, 3]);
    expect(events[0].data.n).toBe(1);
    expect(events[2].wallMs).toBeGreaterThanOrEqual(0);
    const summaryPath = await rep.writeSummary({ outcome: 'victory', answer: 42 });
    const summary = JSON.parse(await readFile(summaryPath, 'utf8'));
    expect(summary.runId).toBe('unit-run'); expect(summary.outcome).toBe('victory'); expect(summary.answer).toBe(42);
    expect(summary.events).toBe(3); expect(summary.screenshots).toHaveLength(1);
    expect(summary.screenshots[0]).toMatch(/^screenshots\//);
    expect(rep.listScreenshots()).toEqual([shot]);
    expect(rep.elapsedMs()).toBeGreaterThanOrEqual(0);
  });
  it('sanitizes names and generates unique run ids', () => {
    expect(sanitizeFilePart('a b/c..d')).toBe('a_b_c..d');
    expect(sanitizeFilePart('***')).toBe('shot');
    expect(makeRunId('x')).toMatch(/^x-\d{8}-\d{6}-[a-z0-9]+$/);
    expect(makeRunId('x')).not.toBe(makeRunId('x'));
  });
  it('audits responsive layout invariants and reports failures', () => {
    const ok = auditLayout({
      canvas: { x: 0, y: 0, width: 390, height: 844 },
      viewport: { cssWidth: 390, cssHeight: 844, width: 720, height: 1558, scale: 390 / 720, safeTop: 44, safeBottom: 34, presented: false },
      checks: [{ name: 'extra', pass: true }],
    });
    expect(ok.pass).toBe(true); expect((ok.info as Record<string, boolean>).canvasFillsCss).toBe(true);
    expect((ok.checks as Array<{ name: string }>).some(c => c.name === 'layout.logicalHeightMatchesMode')).toBe(true);
    const presented = auditLayout({
      canvas: { x: 0, y: 0, width: 1024, height: 768 },
      viewport: { cssWidth: 1024, cssHeight: 768, width: 720, height: 1280, scale: 0.6, safeTop: 24, safeBottom: 16, presented: true },
      checks: [],
    });
    expect(presented.pass).toBe(true);
    const clamped = auditLayout({
      canvas: { x: 0, y: 0, width: 390, height: 1200 },
      viewport: { cssWidth: 390, cssHeight: 1200, width: 720, height: 1900, scale: 390 / 720, safeTop: 24, safeBottom: 16, presented: false },
      checks: [],
    });
    expect(clamped.pass).toBe(true);
    const bad = auditLayout({
      canvas: { x: 0, y: 0, width: 200, height: 200 },
      viewport: { cssWidth: 390, cssHeight: 844, width: 720, height: 4000, scale: 1, safeTop: 0, safeBottom: 500, presented: false },
      checks: [{ name: 'extra', pass: false }],
    });
    expect(bad.pass).toBe(false);
    expect((bad.info as Record<string, boolean>).logicalHeightOk).toBe(false);
    expect((bad.info as Record<string, boolean>).safeAreaSane).toBe(false);
  });
});

describe('autoplay driver safety guard and summary', () => {
  it('guards forbidden dev/startSolo hooks while leaving read-only methods intact and audits attempts', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ts-autoplay-guard-'));
    try {
      const reporter = new RunReporter({ rootDir: root, runId: 'guard' });
      await reporter.init();
      let called = 0;
      const fakeHook: Record<string, unknown> = {
        getState: () => ({ ready: true, ui: 'UI02', modal: null, viewport: portrait }),
        getHitRegions: () => [],
        getObservation: () => null,
        startSolo: () => { called++; return true; },
        devGodMode: () => { called++; return true; },
        devSetTime: () => { called++; return true; },
      };
      const fakeWindow: Record<string, unknown> = { __TIME_SURVIVAL__: fakeHook };
      (globalThis as Record<string, unknown>).window = fakeWindow;
      const fakePage = { evaluate: async (fn: (arg?: unknown) => unknown, arg?: unknown) => fn(arg) };
      const driver = new AutoplayDriver(fakePage as never, { reporter, transport: 'touch' });
      const guarded = await driver.installCheatGuard();
      expect(guarded.sort()).toEqual(['devGodMode', 'devSetTime', 'startSolo']);
      expect(() => (fakeHook.startSolo as () => unknown)()).toThrow(/forbidden/);
      expect(() => (fakeHook.devGodMode as () => unknown)()).toThrow(/forbidden/);
      expect(called).toBe(0);
      expect((fakeHook.getState as () => { ui: string })().ui).toBe('UI02');
      expect(await driver.getCheatAttempts()).toEqual(['startSolo', 'devGodMode']);
      const summary = await driver.buildSummary({ extra: 1 });
      expect(summary.extra).toBe(1);
      expect((summary.safety as Record<string, unknown>).cheatAttempts).toEqual(['startSolo', 'devGodMode']);
      expect((summary.safety as Record<string, unknown>).godMode).toBe(false);
      expect((summary.driver as Record<string, unknown>).transport).toBe('touch');
      expect((summary.stats as Record<string, unknown>).transport).toBe('touch');
      expect((summary.safety as Record<string, unknown>).startSoloViaUi).toBe(false);
      delete (globalThis as Record<string, unknown>).window;
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});
