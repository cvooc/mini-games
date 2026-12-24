/** App graphics integration tests: real runtime atlas + GraphicsSystem + BattleGraphicsAdapter + simulation snapshot.
 * Headless only: FakeCtx records canvas calls, fake atlas image provides width/height. No browser APIs. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { FakeCtx } from '../graphics/fake-ctx';
import { BattleGraphicsAdapter, graphicsSettingsFromApp, mapEventToFeedback, nearestHitTarget, PLAYER_TARGET_KEY, visualTickForTime, zoneTelegraphSpec, enemyTargetKey, type GraphicsSnapshotView } from '../../../cocos/time-survival/assets/scripts/app/battleGraphics';
import { createRunSimulation } from '../../../cocos/time-survival/assets/scripts/core/sim/index';
import { drawTelegraph } from '../../../cocos/time-survival/assets/scripts/graphics/fx/telegraph';
import { SKIN01 } from '../../../cocos/time-survival/assets/scripts/graphics/theme/skin01';

const atlasIndex = (): any => JSON.parse(readFileSync(new URL('../../../cocos/time-survival/assets/resources/graphics/pixel-atlas.json', import.meta.url), 'utf8'));
const atlasImage = { width: 128, height: 496 };
const graphicsAssets = () => ({ index: atlasIndex(), image: atlasImage });

function fixture(): GraphicsSnapshotView {
  return {
    status: 'running', stageId: 'S01', heroId: 'C01', time: 0, cameraX: 360, cameraY: 640, world: { width: 1440, height: 2560 },
    player: { x: 360, y: 640, radius: 14, hp: 900, maxHp: 1000, moving: true, moveDir: { x: 1, y: 0 }, facing: { x: 1, y: 0 }, invulnerable: 0 },
    enemies: [
      { id: 1, typeId: 'E01', category: 'normal', x: 400, y: 620, radius: 14, hp: 80, maxHp: 100, facing: { x: -1, y: 0 }, hitFlash: 0 },
      { id: 2, typeId: 'E04', category: 'normal', x: 300, y: 620, radius: 18, hp: 120, maxHp: 200, facing: { x: 1, y: 0 }, hitFlash: 0, enhanced: true },
      { id: 3, typeId: 'EL01', category: 'elite', x: 450, y: 700, radius: 22, hp: 400, maxHp: 500, facing: { x: 1, y: 0 }, hitFlash: 0 },
      { id: 4, typeId: 'B01', category: 'boss', x: 420, y: 740, radius: 30, hp: 2000, maxHp: 3000, facing: { x: 1, y: 0 }, hitFlash: 0 },
    ],
    pickups: [{ id: 11, typeId: 'ITEM01', x: 360, y: 700, radius: 10 }, { id: 12, typeId: 'ITEM05', x: 330, y: 720, radius: 12 }],
    chests: [{ id: 21, chestId: 'CHEST01', kind: 'CHEST01', x: 300, y: 700, radius: 22, opened: false }, { id: 22, chestId: 'CHEST02', kind: 'CHEST02', x: 340, y: 740, radius: 22, opened: true }],
    obstacles: [{ id: 31, typeId: 'MO01', x: 520, y: 620, w: 40, h: 40, r: 20, hp: 50, maxHp: 100, active: true }],
    zones: [
      { id: 41, kind: 'circle', x: 460, y: 660, radius: 60, owner: 'enemy', age: 0.2, ttl: 0.6 },
      { id: 42, kind: 'beam', x: 200, y: 400, radius: 10, length: 100, width: 20, angle: 0, owner: 'player', age: 0.1, ttl: 0.2 },
      // Authoritative shaped attack snapshots: W01 wedge (half-angle 45°), WE01 360° nova, L6 reverse weak slash.
      { id: 43, kind: 'arc', x: 360, y: 640, radius: 140, angle: Math.PI / 6, halfAngle: Math.PI / 4, fullCircle: false, shape: 'cone', instant: true, owner: 'player', age: 0.05, ttl: 0.17 },
      { id: 44, kind: 'arc', x: 360, y: 640, radius: 180, angle: 0, halfAngle: Math.PI, fullCircle: true, shape: 'circle', instant: true, owner: 'player', age: 0.05, ttl: 0.17 },
      { id: 45, kind: 'arc', x: 360, y: 640, radius: 170, angle: Math.PI / 6 + Math.PI, halfAngle: (30 * Math.PI) / 180, fullCircle: false, shape: 'cone', instant: true, owner: 'player', age: 0.05, ttl: 0.17 },
    ],
    projectiles: [{ id: 51, owner: 'player', kind: 'bolt', x: 420, y: 620, radius: 5, angle: 0 }, { id: 52, owner: 'enemy', kind: 'orb', x: 380, y: 660, radius: 6, angle: 1 }],
    events: [],
  };
}

describe('battle graphics adapter with real runtime atlas', () => {
  it('constructs the real GraphicsSystem and draws every world entity through atlas bindings', () => {
    const adapter = new BattleGraphicsAdapter(graphicsAssets());
    expect(adapter.active).toBe(true);
    expect(adapter.fallbackReason).toBeNull();
    expect(adapter.notice).toBeNull();
    expect(adapter.diagnostics().missingRequired).toEqual([]);
    adapter.beginRun('run-fixture', 'C01');
    const ctx = new FakeCtx();
    expect(adapter.render(ctx, fixture(), visualTickForTime(0))).toBe(true);
    const d = adapter.diagnostics();
    expect(d.spritesDrawn, JSON.stringify(d)).toBe(7); // hero + 4 enemies + 2 chests tracked; pickups tracked separately
    expect(d.pickupsDrawn).toBe(2);
    expect(d.heroFrames).toBe(1);
    expect(d.chestsDrawn).toBe(2);
    expect(d.pickupsDrawn).toBe(2);
    expect(d.fallbackSprites).toBe(0);
    expect(ctx.images.length).toBeGreaterThanOrEqual(9);
    // Nearest-neighbour scaling and exact atlas slices: hero x4, elite x6, boss x8.
    const hero = ctx.images.find((im) => im.sx === 96 && im.sy === 112)!;
    const elite = ctx.images.find((im) => im.sx === 48 && im.sy === 112)!;
    const boss = ctx.images.find((im) => im.sx === 64 && im.sy === 64)!;
    expect(hero).toBeTruthy(); expect(hero.dw).toBe(64); expect(hero.dh).toBe(64); expect(hero.smoothing).toBe(false);
    expect(elite).toBeTruthy(); expect(elite.dw).toBe(96); expect(elite.dh).toBe(96);
    expect(boss).toBeTruthy(); expect(boss.dw).toBe(128); expect(boss.dh).toBe(128);
    // World layer is centered around the camera; procedural obstacle/projectile/zone primitives are also drawn.
    expect(ctx.ops.some((op) => op.startsWith('translate:'))).toBe(true);
    expect(ctx.ops.some((op) => op.startsWith('arc:'))).toBe(true);
    expect(ctx.texts.length).toBe(0);
    adapter.dispose();
  });

  it('maps hit/player-hit events to feedback exactly once and keeps rendering after dedupe', () => {
    const adapter = new BattleGraphicsAdapter(graphicsAssets()); const gfx = adapter.system!; const ctx = new FakeCtx();
    const base = fixture();
    adapter.render(ctx, base, 0);
    const hitSnap: GraphicsSnapshotView = {
      ...base, time: 0.1, player: { ...base.player!, hp: 250 },
      events: [
        { id: 101, type: 'hit', x: 400, y: 620, amount: 35, heavy: true },
        { id: 102, type: 'player-hit', x: 360, y: 640, amount: 80 },
        { id: 103, type: 'enemy-death', x: 300, y: 620, key: 'E04' },
      ],
    };
    adapter.render(ctx, hitSnap, visualTickForTime(0.1));
    let d = adapter.diagnostics();
    expect(d.eventsProcessed).toBe(3);
    expect(d.hitsSubmitted).toBe(2);
    expect(gfx.feedback.stats.submitted).toBe(2);
    expect(gfx.feedback.stats.fullFeedback).toBeGreaterThan(0);
    expect(d.tick).toBe(6);
    // Feedback renders partial damage numbers/sparks into the same context without throwing.
    // Same snapshot / same event ids must not re-submit damage numbers.
    adapter.render(ctx, hitSnap, visualTickForTime(0.1));
    d = adapter.diagnostics();
    expect(d.eventsProcessed).toBe(3); expect(d.hitsSubmitted).toBe(2); expect(gfx.feedback.stats.submitted).toBe(2);
    // Next tick advances feedback; low-HP vignette is drawn but remains presentational only.
    const next = { ...hitSnap, time: 0.2, events: [] };
    adapter.render(new FakeCtx(), next, visualTickForTime(0.2));
    expect(adapter.diagnostics().tick).toBe(12);
    adapter.dispose();
  });

  it('propagates app settings and reduced motion into the GraphicsSystem', () => {
    const adapter = new BattleGraphicsAdapter(graphicsAssets(), { screenShake: false, damageNumbers: false }, true);
    const gfx = adapter.system!;
    expect(gfx.settings).toEqual({ screenShake: false, damageNumbers: false, reducedMotion: true, lowEnd: false });
    adapter.syncSettings({ screenShake: true, damageNumbers: true, reducedMotion: false, lowEnd: true }, false);
    expect(gfx.settings).toEqual({ screenShake: true, damageNumbers: true, reducedMotion: false, lowEnd: true });
    expect(graphicsSettingsFromApp(undefined, false)).toEqual({ screenShake: true, damageNumbers: true, reducedMotion: false, lowEnd: false });
    expect(graphicsSettingsFromApp({ screenShake: false, damageNumbers: false, reducedMotion: false }, true)).toMatchObject({ screenShake: false, damageNumbers: false, reducedMotion: true });
    adapter.dispose();
  });

  it('falls back cleanly for missing, malformed or mismatched atlas assets with a visible non-spamming hint', () => {
    for (const assets of [
      null,
      { index: atlasIndex(), image: { width: 10, height: 10 } },
      { index: { schemaVersion: 99 }, image: atlasImage },
      { index: { sprites: 'nope' }, image: atlasImage },
    ] as any[]) {
      const adapter = new BattleGraphicsAdapter(assets); const ctx = new FakeCtx();
      expect(adapter.active).toBe(false);
      expect(adapter.fallbackReason).toBeTruthy();
      expect(adapter.notice).toMatch(/简化/);
      expect(adapter.render(ctx, fixture(), 0)).toBe(false);
      expect(ctx.images.length).toBe(0);
      expect(adapter.diagnostics().fallbackReason).toBeTruthy();
    }
  });

  it('handles a valid atlas with a missing required sprite via neutral silhouette + persistent notice', () => {
    const index = atlasIndex(); delete index.sprites.hero_c01_wen_deng;
    const adapter = new BattleGraphicsAdapter({ index, image: atlasImage });
    expect(adapter.active).toBe(true);
    expect(adapter.notice).toMatch(/图集精灵缺失/);
    const ctx = new FakeCtx();
    expect(adapter.render(ctx, fixture(), 0)).toBe(true);
    const d = adapter.diagnostics();
    expect(d.missingRequired.length).toBeGreaterThan(0);
    expect(d.anomalyCount).toBeGreaterThan(0);
    expect(d.heroFrames).toBe(0);
    expect(d.fallbackSprites).toBeGreaterThan(0);
    // Repeated frames keep one compact notice instead of accumulating anomalies.
    const before = adapter.diagnostics();
    adapter.render(ctx, { ...fixture(), time: 0.05 }, 3);
    const after = adapter.diagnostics();
    expect(after.missingRequired.length).toBe(before.missingRequired.length);
    expect(after.anomalyCount).toBeLessThanOrEqual(before.anomalyCount + 1);
    adapter.dispose();
  });

  it('resets event dedupe and feedback for a new run', () => {
    const adapter = new BattleGraphicsAdapter(graphicsAssets()); const ctx = new FakeCtx();
    const base = fixture();
    adapter.beginRun('run-a', 'C01');
    const snapA = { ...base, events: [{ id: 7, type: 'hit', x: 400, y: 620, amount: 10 }] };
    adapter.render(ctx, snapA, 0);
    expect(adapter.diagnostics().hitsSubmitted).toBe(1);
    adapter.beginRun('run-b', 'C01');
    expect(adapter.diagnostics().eventsProcessed).toBe(0);
    const snapB = { ...base, events: [{ id: 7, type: 'hit', x: 400, y: 620, amount: 10 }] };
    adapter.render(new FakeCtx(), snapB, 0);
    expect(adapter.diagnostics().hitsSubmitted).toBe(1);
    adapter.dispose();
  });
});

describe('battle graphics pure mapping helpers', () => {
  it('converts sim seconds to monotonic 60Hz visual ticks', () => {
    expect(visualTickForTime(undefined)).toBe(0);
    expect(visualTickForTime(Number.NaN)).toBe(0);
    expect(visualTickForTime(-3)).toBe(0);
    expect(visualTickForTime(0.1)).toBe(6);
    expect(visualTickForTime(4)).toBe(240);
  });
  it('maps only hit/player-hit events, picks nearest damaged enemy, and preserves malformed values safely', () => {
    const s = fixture();
    expect(nearestHitTarget(s, 408, 618)).toEqual({ key: enemyTargetKey({ id: 1 }), enemy: s.enemies![0] });
    const far = nearestHitTarget(s, 10, 10);
    expect(far.enemy).toBeNull(); expect(far.key).toMatch(/^evt:/);
    expect(mapEventToFeedback({ id: 1, type: 'player-hit', x: 360, y: 640, amount: 40 }, s)).toMatchObject({ targetKey: PLAYER_TARGET_KEY, amount: 40, isPlayer: true, impactClass: 'light' });
    expect(mapEventToFeedback({ id: 2, type: 'hit', x: 420, y: 740, amount: 99, heavy: true }, s)).toMatchObject({ targetKey: 'enemy:4', massClass: 'boss', impactClass: 'heavy' });
    expect(mapEventToFeedback({ id: 3, type: 'hit', x: 450, y: 700, amount: 12 }, s)).toMatchObject({ targetKey: 'enemy:3', massClass: 'heavy' });
    expect(mapEventToFeedback({ id: 4, type: 'enemy-death', x: 450, y: 700 }, s)).toBeNull();
    expect(mapEventToFeedback({ id: Number.NaN, type: 'hit', x: 0, y: 0 }, s)).toBeNull();
    expect(mapEventToFeedback({ id: 5, type: 'hit', x: Number.POSITIVE_INFINITY, y: 0 }, s)).toBeNull();
  });
  it('derives circle and line telegraphs from zone kinds without duplicating rule numbers', () => {
    const circle = zoneTelegraphSpec(fixture().zones![0]!);
    expect(circle).toMatchObject({ shape: 'circle', x: 460, y: 660, radius: 60, danger: true });
    expect(circle.progress).toBeCloseTo(0.25, 5);
    const line = zoneTelegraphSpec(fixture().zones![1]!);
    expect(line).toMatchObject({ shape: 'line', x: 190, y: 400, x2: 290, y2: 400, lineWidth: 20, danger: false });
  });
  it('maps W01 to its true cone and WE01 to a complete full circle without timed growth', () => {
    const zones = fixture().zones!;
    const cone = zoneTelegraphSpec(zones[2]!);
    expect(cone).toMatchObject({ shape: 'cone', x: 360, y: 640, radius: 140, danger: false, instant: true, progress: 1 });
    expect(cone.angle).toBeCloseTo(Math.PI / 6, 12); expect(cone.spread).toBeCloseTo(Math.PI / 2, 12);
    expect(cone.spread!).toBeLessThan(Math.PI * 2); // never the whole circle
    const nova = zoneTelegraphSpec(zones[3]!);
    expect(nova).toMatchObject({ shape: 'circle', x: 360, y: 640, radius: 180, danger: false, instant: true, progress: 1, fullCircle: true });
    const weak = zoneTelegraphSpec(zones[4]!);
    expect(weak).toMatchObject({ shape: 'cone', radius: 170, instant: true, progress: 1 });
    expect(weak.angle).toBeCloseTo(Math.PI / 6 + Math.PI, 12); expect(weak.spread).toBeCloseTo(Math.PI / 3, 12);
    // Instant display stays complete at any age (only its overall alpha fades with remaining lifetime).
    const early = zoneTelegraphSpec({ ...zones[2]!, age: 0.01, ttl: 0.21 }); const late = zoneTelegraphSpec({ ...zones[2]!, age: 0.21, ttl: 0.01 });
    expect(early.progress).toBe(1); expect(late.progress).toBe(1); expect(early.radius).toBe(140); expect(late.radius).toBe(140);
    expect(early.alpha!).toBeGreaterThan(late.alpha!); expect(early.alpha!).toBeCloseTo(0.7, 6);
    // Persistent attack zones keep their timed 0..1 fill-up and fade-in.
    const persistent = zoneTelegraphSpec(zones[0]!);
    expect(persistent.progress).toBeCloseTo(0.25, 5); expect(persistent.alpha).toBeCloseTo(0.25, 5); expect(persistent.instant).toBeUndefined();
    const later = zoneTelegraphSpec({ ...zones[0]!, age: 0.4, ttl: 0.4 });
    expect(later.progress).toBeCloseTo(0.5, 5); expect(later.alpha).toBeCloseTo(0.5, 5); expect(later.radius).toBe(60);
  });
});

describe('telegraph draw geometry', () => {
  it('draws instant W01 cones at full radius and true arc angles, and WE01 as a complete 360° circle', () => {
    const zones = fixture().zones!;
    const w01 = zoneTelegraphSpec(zones[2]!); const ctx = new FakeCtx(); drawTelegraph(ctx, w01, SKIN01);
    expect(ctx.arcs.length).toBeGreaterThanOrEqual(3);
    for (const arc of ctx.arcs) {
      expect(arc.r).toBeCloseTo(140, 6);
      expect(arc.start).toBeCloseTo(Math.PI / 6 - Math.PI / 4, 9); expect(arc.end).toBeCloseTo(Math.PI / 6 + Math.PI / 4, 9);
    }
    // A forged low progress cannot make an instant cone grow: all fill/edge arcs stay at full radius.
    const forged = new FakeCtx(); drawTelegraph(forged, { ...w01, progress: 0.2 }, SKIN01);
    expect(forged.arcs.length).toBe(ctx.arcs.length);
    for (const arc of forged.arcs) expect(arc.r).toBeCloseTo(140, 6);
    const we01 = zoneTelegraphSpec(zones[3]!); const nova = new FakeCtx(); drawTelegraph(nova, we01, SKIN01);
    expect(nova.arcs.length).toBeGreaterThanOrEqual(3);
    for (const arc of nova.arcs) { expect(arc.r).toBeCloseTo(180, 6); expect(arc.start).toBeCloseTo(0, 12); expect(arc.end).toBeCloseTo(Math.PI * 2, 12); }
    const novaForged = new FakeCtx(); drawTelegraph(novaForged, { ...we01, progress: 0.15 }, SKIN01);
    for (const arc of novaForged.arcs) expect(arc.r).toBeCloseTo(180, 6);
    const weak = zoneTelegraphSpec(zones[4]!); const weakCtx = new FakeCtx(); drawTelegraph(weakCtx, weak, SKIN01);
    for (const arc of weakCtx.arcs) { expect(arc.r).toBeCloseTo(170, 6); expect(arc.start).toBeCloseTo(Math.PI / 6 + Math.PI - Math.PI / 6, 9); expect(arc.end).toBeCloseTo(Math.PI / 6 + Math.PI + Math.PI / 6, 9); }
  });
  it('keeps timed growth for persistent cones and circles', () => {
    const cone = new FakeCtx(); drawTelegraph(cone, { shape: 'cone', x: 10, y: 20, radius: 100, angle: 0, spread: Math.PI / 3, progress: 0.4, danger: true }, SKIN01);
    expect(cone.arcs.some((a) => Math.abs(a.r - 40) < 1e-9)).toBe(true);
    expect(cone.arcs.some((a) => Math.abs(a.r - 100) < 1e-9)).toBe(true);
    for (const arc of cone.arcs) { expect(arc.start).toBeCloseTo(-Math.PI / 6, 9); expect(arc.end).toBeCloseTo(Math.PI / 6, 9); }
    const circle = new FakeCtx(); drawTelegraph(circle, { shape: 'circle', x: 10, y: 20, radius: 80, progress: 0.4, danger: false }, SKIN01);
    expect(circle.arcs.map((a) => Math.round(a.r))).toEqual([80, 32, 80]);
    for (const arc of circle.arcs) { expect(arc.start).toBeCloseTo(0, 12); expect(arc.end).toBeCloseTo(Math.PI * 2, 12); }
  });
});

describe('real simulation snapshot renders through atlas', () => {
  it('advances a real run and draws heroes/enemies/pickups through the production registry', () => {
    const sim = createRunSimulation({ seed: 20261223, stageId: 'S01', heroId: 'C02' });
    const adapter = new BattleGraphicsAdapter(graphicsAssets());
    const ctx = new FakeCtx();
    adapter.beginRun('sim-run', 'C02');
    let rendered = 0; let events = 0;
    for (let i = 0; i < 60; i++) {
      sim.tick({ x: i < 30 ? 1 : 0, y: 0 });
      const snap = sim.snapshot();
      if (snap.status !== 'running') break;
      // Use the adapter's real entry point; cast is structural (snapshot contract matches view types).
      if (adapter.render(ctx, snap as unknown as GraphicsSnapshotView, visualTickForTime(snap.time))) rendered++;
      events += snap.events.length;
    }
    const d = adapter.diagnostics();
    expect(rendered).toBeGreaterThan(30);
    expect(d.active).toBe(true); expect(d.heroActor).toBe(true);
    expect(d.missingRequired).toEqual([]);
    expect(d.heroFrames).toBeGreaterThan(0);
    expect(d.spritesDrawn).toBeGreaterThan(0);
    expect(ctx.images.length).toBeGreaterThan(0);
    expect(d.notice).toBeNull();
    expect(events).toBeGreaterThanOrEqual(0);
    adapter.dispose();
  });
});

describe('hero orientation in the battle adapter', () => {
  it('mirrors the hero only on horizontal intent and keeps it upright on vertical/diagonal movement', () => {
    const adapter = new BattleGraphicsAdapter(graphicsAssets()); adapter.beginRun('mirror-run', 'C01');
    const base = fixture();
    const heroMatrix = (ctx: FakeCtx) => {
      const hero = ctx.images.find((im) => im.sx === 96 && im.sy === 112); expect(hero).toBeTruthy();
      const [a, b, c, d] = hero!.transform as [number, number, number, number]; return { a, b, c, d };
    };
    const move = (dx: number, dy: number, fx: number, fy: number, t: number): GraphicsSnapshotView => ({
      ...base, time: t, player: { ...base.player!, moving: true, moveDir: { x: dx, y: dy }, facing: { x: fx, y: fy } },
    });
    const render = (dx: number, dy: number, t: number) => {
      const ctx = new FakeCtx();
      expect(adapter.render(ctx, move(dx, dy, dx, dy, t), t)).toBe(true);
      return heroMatrix(ctx);
    };
    const left = render(-1, 0, 1);
    expect(left.a).toBeLessThan(0); expect(left.d).toBeGreaterThan(0); expect(left.b).toBeCloseTo(0, 9); expect(left.c).toBeCloseTo(0, 9);
    // Snapshot facing.x is 0 for pure vertical input; the actor retains the previous left mirror and never flips upside-down.
    const up = render(0, -1, 2);
    expect(up.a).toBeLessThan(0); expect(up.d).toBeGreaterThan(0); expect(up.b).toBeCloseTo(0, 9); expect(up.c).toBeCloseTo(0, 9);
    const down = render(0, 1, 3);
    expect(down.a).toBeLessThan(0); expect(down.d).toBeGreaterThan(0); expect(down.b).toBeCloseTo(0, 9); expect(down.c).toBeCloseTo(0, 9);
    // Diagonal with positive horizontal intent mirrors right, still with a positive vertical scale only.
    const upRight = render(1, -1, 4);
    expect(upRight.a).toBeGreaterThan(0); expect(upRight.d).toBeGreaterThan(0); expect(upRight.b).toBeCloseTo(0, 9); expect(upRight.c).toBeCloseTo(0, 9);
    const upRightCont = render(1, -1, 5);
    expect(upRightCont.a).toBeGreaterThan(0); expect(upRightCont.d).toBeGreaterThan(0); expect(upRightCont.b).toBeCloseTo(0, 9); expect(upRightCont.c).toBeCloseTo(0, 9);
    adapter.dispose();
  });
});
