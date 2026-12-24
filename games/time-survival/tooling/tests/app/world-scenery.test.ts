/** Atlas-backed world scenery tests: real runtime manifest + GraphicsSystem + BattleGraphicsAdapter + FakeCtx.
 * Verifies map themes render real ground/decal/block/obstacle/landmark art with no debug grid in healthy builds,
 * and that missing sprites fall back visibly while remaining counted and non-fatal. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { FakeCtx } from '../graphics/fake-ctx';
import { BattleGraphicsAdapter, type GraphicsSnapshotView } from '../../../cocos/time-survival/assets/scripts/app/battleGraphics';
import { GAME_DATA } from '../../../cocos/time-survival/assets/scripts/data/gameData';

function loadAtlas(): any { return JSON.parse(readFileSync(new URL('../../../cocos/time-survival/assets/resources/graphics/pixel-atlas.json', import.meta.url), 'utf8')); }
const ATLAS = loadAtlas();
const IMAGE = { width: 128, height: 496 };
function adapter(index: any = ATLAS): BattleGraphicsAdapter { return new BattleGraphicsAdapter({ index, image: IMAGE }); }
function render(a: BattleGraphicsAdapter, s: Partial<GraphicsSnapshotView>, tick = 0): { ctx: FakeCtx; d: ReturnType<BattleGraphicsAdapter['diagnostics']> } {
  const ctx = new FakeCtx(); a.beginRun('scenery-' + Math.random(), 'C01');
  expect(a.render(ctx, { status: 'running', time: 0, ...s } as GraphicsSnapshotView, tick)).toBe(true);
  return { ctx, d: a.diagnostics() };
}
function tileOf(key: string): { sx: number; sy: number; sw: number; sh: number } {
  const sp = ATLAS.sprites[key]; expect(sp, 'manifest must contain ' + key).toBeTruthy();
  return { sx: sp.x, sy: sp.y, sw: 16, sh: 16 };
}
function countSlice(ctx: FakeCtx, key: string): number {
  const t = tileOf(key); return ctx.images.filter((im) => im.sx === t.sx && im.sy === t.sy && im.sw === 16 && im.sh === 16).length;
}
/** Draw the configured map's landmark list one entry at a time (camera centered on that landmark). */
function renderLandmark(mapId: string, landmark: any): { ctx: FakeCtx; d: ReturnType<BattleGraphicsAdapter['diagnostics']> } {
  const pos = Array.isArray(landmark.positions) ? landmark.positions[0] : landmark.position;
  const x = Number(pos?.x) || 1800, y = Number(pos?.y) || 1800;
  return render(adapter(), { stageId: 'S01', mapId, cameraX: x, cameraY: y, world: { width: 8000, height: 8000 }, landmarks: [landmark] });
}

describe('atlas-backed world scenery', () => {
  it('renders real M01 ground + decals with nearest-neighbour 4x tiles and no debug grid', () => {
    const { ctx, d } = render(adapter(), { stageId: 'S01', mapId: 'M01', cameraX: 360, cameraY: 640, world: { width: 1440, height: 2560 } });
    expect(d.world).toMatchObject({ requestedMapId: 'm01', themeId: 'm01', themeFallback: false, groundTiles: 240, failedDraws: 0, missingSprites: 0 });
    expect(d.world.decals).toBeGreaterThan(0);
    const ground = ctx.images.filter((im) => { const sp = ATLAS.sprites['world_m01_ground_wet_slab']; return im.sx === sp.x && im.sy === sp.y; });
    expect(ground.length).toBe(240);
    for (const im of ground) { expect(im.dw).toBe(64); expect(im.dh).toBe(64); expect(im.smoothing).toBe(false); expect(im.composite).toBe('source-over'); }
    expect(ctx.ops.filter((op) => /^fillRect:.*(?:,64,64)$/.test(op))).toHaveLength(0);
  });
  it('M02 blends grass and earth paths and scatters real decor; M03 uses real timber planks', () => {
    const m02 = render(adapter(), { stageId: 'S02', mapId: 'M02', cameraX: 2000, cameraY: 1300, world: { width: 4000, height: 2600 } });
    // A 12x20 logical viewport can intersect 21 tile rows when the camera is not tile-aligned (660..1940 → rows 10..30).
    expect(m02.d.world.groundTiles).toBe(252); expect(m02.d.world.failedDraws).toBe(0);
    expect(countSlice(m02.ctx, 'world_m02_ground_grass')).toBeGreaterThan(0);
    expect(countSlice(m02.ctx, 'world_m02_ground_earth')).toBeGreaterThan(0);
    expect(countSlice(m02.ctx, 'world_m02_ground_grass') + countSlice(m02.ctx, 'world_m02_ground_earth')).toBe(252);
    expect(m02.d.world.decor).toBeGreaterThan(0);
    for (const im of m02.ctx.images.filter((i) => i.dw === 64 && i.dh === 64)) expect(im.smoothing).toBe(false);
    const m03 = render(adapter(), { stageId: 'S03', mapId: 'M03', cameraX: 1800, cameraY: 1600, world: { width: 3600, height: 3600 } });
    expect(m03.d.world.groundTiles).toBe(240); expect(countSlice(m03.ctx, 'world_m03_ground_wood')).toBe(240);
    expect(m03.d.world.decals).toBeGreaterThan(0);
  });
  it('textures a 320x128 wall with real 64px wall/roof tiles and decorates it with obstacle spires', () => {
    const { ctx, d } = render(adapter(), { stageId: 'S01', mapId: 'M01', cameraX: 500, cameraY: 550, world: { width: 1440, height: 2560 },
      obstacles: [{ id: 1, typeId: 'obstacle', x: 480, y: 500, w: 320, h: 128, r: 0, hp: 0, maxHp: 0, active: true }] });
    expect(d.world.blocks).toBe(1); expect(d.world.blockTiles).toBe(10); expect(d.world.blockProps).toBe(2); expect(d.world.failedDraws).toBe(0);
    expect(countSlice(ctx, 'world_m01_wall_gray_brick') + countSlice(ctx, 'world_m01_roof_dark_tile')).toBe(10);
    const obstacleKeys = Object.keys(ATLAS.sprites).filter((k) => k.startsWith('world_m01_obstacle_'));
    expect(obstacleKeys.length).toBeGreaterThan(0);
    const props = obstacleKeys.reduce((n, k) => n + countSlice(ctx, k), 0); expect(props).toBe(2);
  });
  it('renders all four destructible obstacle types with dedicated scene compositions', () => {
    const { ctx, d } = render(adapter(), { stageId: 'S01', mapId: 'M01', cameraX: 360, cameraY: 640, world: { width: 1440, height: 2560 },
      obstacles: [
        { id: 1, typeId: 'MO01', x: 200, y: 400, r: 14, hp: 20, maxHp: 20, active: true },
        { id: 2, typeId: 'MO02', x: 300, y: 500, r: 16, hp: 30, maxHp: 30, active: true },
        { id: 3, typeId: 'MO03', x: 450, y: 650, r: 34, hp: 90, maxHp: 90, active: true },
        { id: 4, typeId: 'MO04', x: 600, y: 700, r: 28, hp: 60, maxHp: 60, active: true },
        { id: 5, typeId: 'MO01', x: 420, y: 420, r: 14, hp: 0, maxHp: 0, active: false },
      ] });
    expect(d.world.objectScenes).toBe(6); expect(d.world.failedDraws).toBe(0);
    for (const key of ['world_mo01_scene_lit', 'world_mo02_scene_float', 'world_mo03_scene_stand', 'world_mo03_scene_bell', 'world_mo04_scene', 'world_m03_landmark_bell_trigger_platform']) {
      expect(countSlice(ctx, key), key).toBeGreaterThan(0);
    }
    expect(countSlice(ctx, 'world_mo01_scene_lit')).toBe(1);
    expect(countSlice(ctx, 'world_mo03_scene_stand')).toBe(1);
  });
  it('takes the three themes from sparse streaming decoration instead of the retired fixed landmark lists', () => {
    const maps = (GAME_DATA as any).maps.maps as any[];
    expect(maps.map((m) => m.id)).toEqual(['M01', 'M02', 'M03']);
    for (const map of maps) {
      // DEC-29: no per-screen seven-shrine or 14-landmark set; fixed positions were replaced by sparse streamed scatter.
      expect(map.landmarks).toEqual([]);
      expect(map.streaming_decor).toMatchObject({ enabled: true, cell_px: 400, density_pct: 40, jitter_pct: 22, radius_px: 22, spawn_clear_px: 240, type_id: 'obstacle', solid: true, destructible: false, lootable: false });
    }
    // Rendering with the current config therefore emits no retired landmark art or missing-sprite diagnostics.
    expect(renderLandmark('M01', { position: { x: 360, y: 640 } }).d.world.landmarks).toBe(0);
  });
  it('falls back to M01 atlas theme for an unknown valid map id and reports it', () => {
    const { ctx, d } = render(adapter(), { stageId: 'S01', mapId: 'm99', cameraX: 360, cameraY: 640, world: { width: 1440, height: 2560 } });
    expect(d.world).toMatchObject({ requestedMapId: 'm99', themeId: 'm01', themeFallback: true, groundTiles: 240, failedDraws: 0, missingSprites: 0 });
    expect(countSlice(ctx, 'world_m01_ground_wet_slab')).toBe(240);
  });
  it('counts missing ground art and draws a neutral textured fallback tile instead of throwing or painting the old grid', () => {
    const broken = loadAtlas(); delete broken.sprites['world_m01_ground_wet_slab'];
    const { ctx, d } = render(adapter(broken), { stageId: 'S01', mapId: 'M01', cameraX: 360, cameraY: 640, world: { width: 1440, height: 2560 } });
    expect(d.active).toBe(true);
    expect(d.world.groundTiles).toBe(0); expect(d.world.missingSprites).toBe(240); expect(d.world.failedDraws).toBe(0);
    const neutral = ctx.ops.filter((op) => op.startsWith('fillRect:') && op.endsWith(',64,64')); expect(neutral).toHaveLength(240);
    expect(countSlice(ctx, 'world_m01_ground_wet_slab')).toBe(0);
  });
  it('resets scenery counters per run without touching the shared atlas', () => {
    const a = adapter(); const first = render(a, { stageId: 'S01', mapId: 'M01', cameraX: 360, cameraY: 640, world: { width: 1440, height: 2560 } });
    expect(first.d.world.groundTiles).toBe(240);
    a.beginRun('new-run', 'C01');
    expect(a.diagnostics().world).toMatchObject({ groundTiles: 0, decals: 0, blocks: 0, landmarks: 0, missingSprites: 0, failedDraws: 0 });
  });
});
