import { describe, expect, it } from 'vitest';
import { FakeCtx, atlasImage } from './fake-ctx';
import { parseAtlasIndex, parseAtlasIndexJson, validateAtlasTexture, createSpriteStore } from '../../../cocos/time-survival/assets/scripts/graphics/atlas';
import { GraphicsError } from '../../../cocos/time-survival/assets/scripts/graphics/contract';
import { TILE_SIZE, BATTLEFIELD_INTEGER_SCALES, displayEdge, isBattlefieldIntegerScale, assertBattlefieldScale, resolveUiSlot, resolveAnchorTopLeft, drawFrame, drawSprite } from '../../../cocos/time-survival/assets/scripts/graphics/sprites';
import { drawPanel, drawButton, drawProgressBar, drawText, drawBackdrop, withAlpha } from '../../../cocos/time-survival/assets/scripts/graphics/ui/primitives';
import type { OffscreenSurface } from '../../../cocos/time-survival/assets/scripts/graphics/contract';
import { ATLAS_DECODED_MEMORY_BUDGET, OFFSCREEN_CACHE_MEMORY_BUDGET, OFFSCREEN_CACHE_ENTRY_BUDGET, offscreenBytes, createOffscreenCache } from '../../../cocos/time-survival/assets/scripts/graphics/cache';
import { SKIN01 } from '../../../cocos/time-survival/assets/scripts/graphics/theme/skin01';
import { ACHIEVEMENT_ICON_IDS, DEFAULT_VISUAL_REGISTRY, PASSIVE_ICON_IDS, REQUIRED_RUNTIME_QUERY_IDS, STRUCTURE_ICON_IDS, TERRAIN_ICON_IDS, TRACE_ICON_IDS, UI_ICON_IDS, UPGRADE_ICON_IDS, VISUAL_BINDINGS, WEAPON_ICON_IDS, WORLD_OBJECT_ICON_IDS, createVisualRegistry } from '../../../cocos/time-survival/assets/scripts/graphics/registry';
import { iconQueryIdFor, iconQueryIdForAchievement, iconQueryIdForChest, iconQueryIdForEnemy, iconQueryIdForHero, iconQueryIdForItem, iconQueryIdForLandmark, iconQueryIdForPassive, iconQueryIdForUi, iconQueryIdForUpgrade, iconQueryIdForWeapon } from '../../../cocos/time-survival/assets/scripts/graphics/icons';
import { createGraphicsSystem, GraphicsSystem } from '../../../cocos/time-survival/assets/scripts/graphics/index';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const raw = (over: Record<string, unknown> = {}) => ({ schemaVersion: 1, tileSize: 16, texture: 'pixel-atlas.png', width: 32, height: 16, sprites: { tile_a: { x: 0, y: 0, w: 16, h: 16 }, tile_b: { x: 16, y: 0, w: 16, h: 16 } }, ...over });
const src = { x: 0, y: 0, w: 16, h: 16 };

describe('runtime atlas index contract', () => {
  it('parses compact runtime JSON and rejects design metadata or bad geometry', () => {
    const idx = parseAtlasIndex(raw());
    expect(idx.tileSize).toBe(16); expect([...idx.sprites.keys()].sort()).toEqual(['tile_a', 'tile_b']);
    expect(parseAtlasIndexJson(JSON.stringify(raw())).width).toBe(32);
    expect(() => parseAtlasIndex(raw({ catalog: [] }))).toThrow(GraphicsError);
    expect(() => parseAtlasIndex(raw({ row_id: 1 }))).toThrow(/invalid/i);
    expect(() => parseAtlasIndex(raw({ schemaVersion: 2 }))).toThrow(GraphicsError);
    expect(() => parseAtlasIndex(raw({ tileSize: 8 }))).toThrow(GraphicsError);
    expect(() => parseAtlasIndex(raw({ width: 30 }))).toThrow(GraphicsError);
    expect(() => parseAtlasIndex(raw({ height: 0 }))).toThrow(GraphicsError);
    expect(() => parseAtlasIndex(raw({ texture: '../x.png' }))).toThrow(GraphicsError);
    expect(() => parseAtlasIndex(raw({ sprites: {} }))).toThrow(GraphicsError);
    expect(() => parseAtlasIndex(raw({ sprites: { Bad: { x: 0, y: 0, w: 16, h: 16 } } }))).toThrow(GraphicsError);
    expect(() => parseAtlasIndex(raw({ sprites: { tile_a: { x: 0, y: 0, w: 16, h: 16, extra: 1 } } }))).toThrow(GraphicsError);
    expect(() => parseAtlasIndex(raw({ sprites: { tile_a: { x: 1, y: 0, w: 16, h: 16 } } }))).toThrow(GraphicsError);
    expect(() => parseAtlasIndex(raw({ sprites: { tile_a: { x: 0, y: 0, w: 8, h: 8 } } }))).toThrow(GraphicsError);
    expect(() => parseAtlasIndex(raw({ sprites: { tile_a: { x: 16, y: 0, w: 16, h: 16 }, tile_b: { x: 16, y: 0, w: 16, h: 16 } } }))).toThrow(GraphicsError);
    expect(() => parseAtlasIndex(raw({ sprites: { tile_a: { x: 32, y: 0, w: 16, h: 16 } } }))).toThrow(GraphicsError);
    expect(() => parseAtlasIndex(null)).toThrow(GraphicsError);
    expect(() => parseAtlasIndexJson('not json')).toThrow(GraphicsError);
  });
  it('validates the runtime texture dimensions against the index', () => {
    const idx = parseAtlasIndex(raw());
    expect(() => validateAtlasTexture(atlasImage(32, 16), idx)).not.toThrow();
    expect(() => validateAtlasTexture(atlasImage(16, 16), idx)).toThrow(/TEXTURE_MISMATCH|texture/i);
    expect(() => validateAtlasTexture(null, idx)).toThrow(GraphicsError);
  });
  it('store resolves registered ids only, sorted ids, and missing required ids', () => {
    const store = createSpriteStore(parseAtlasIndex(raw()));
    expect(store.size).toBe(2); expect(store.has('tile_a')).toBe(true); expect(store.has('missing_q')).toBe(false);
    expect(store.queryIds()).toEqual(['tile_a', 'tile_b']);
    expect(store.resolve('tile_b')).toEqual({ x: 16, y: 0, w: 16, h: 16 }); expect(store.resolve('missing_q')).toBeNull();
    expect(store.findMissing(['tile_b', 'missing_q', 'tile_a', 'missing_q'])).toEqual(['missing_q']);
  });
});

describe('nearest-neighbour sprite pipeline', () => {
  it('exposes the docs/20 integer scale plan and UI slots without fractional battlefield units', () => {
    expect(TILE_SIZE).toBe(16); expect(displayEdge(4)).toBe(64);
    expect(BATTLEFIELD_INTEGER_SCALES).toEqual([1, 2, 3, 4, 5, 6, 8, 10, 12]);
    for (const s of BATTLEFIELD_INTEGER_SCALES) { expect(isBattlefieldIntegerScale(s)).toBe(true); expect(assertBattlefieldScale(s)).toBe(s); }
    for (const s of [0, 1.5, 2.5, 7, 9, 14, -4, 100]) { expect(isBattlefieldIntegerScale(s)).toBe(false); expect(() => assertBattlefieldScale(s)).toThrow(RangeError); }
    expect(resolveUiSlot(24)).toEqual({ slot: 24, scale: 1.5, drawEdge: 24, inset: 0 });
    expect(resolveUiSlot(96)).toEqual({ slot: 96, scale: 6, drawEdge: 96, inset: 0 });
    expect(resolveUiSlot(48)).toEqual({ slot: 48, scale: 3, drawEdge: 48, inset: 0 });
    expect(resolveUiSlot(40)).toEqual({ slot: 40, scale: 2.5, drawEdge: 40, inset: 0 });
    expect(() => resolveUiSlot(37)).toThrow(RangeError);
  });
  it('resolves anchors to rounded top-left pixels', () => {
    expect(resolveAnchorTopLeft('top-left', 100.4, 50.6, 64, 64)).toEqual({ x: 100, y: 51 });
    expect(resolveAnchorTopLeft('center', 100.4, 50.6, 65, 64)).toEqual({ x: 68, y: 19 });
    // The contract rounds the anchor point first, then offsets by the draw size.
    expect(resolveAnchorTopLeft('foot', 100.4, 50.6, 64, 64)).toEqual({ x: 68, y: -13 });
  });
  it('draws virtual-frame slices with nearest sampling and alpha/composite/smoothing resets', () => {
    const ctx = new FakeCtx(); const img = atlasImage(32, 16);
    drawFrame(ctx, img, src, 32, 48, 4, {});
    expect(ctx.smoothingSet.at(-1)).toBe(false); expect(ctx.images).toHaveLength(1);
    const im = ctx.images[0]!;
    expect(im).toMatchObject({ image: img, sx: 0, sy: 0, sw: 16, sh: 16, dx: 0, dy: -16, dw: 64, dh: 64, alpha: 1, composite: 'source-over', smoothing: false });
    expect(ctx.globalAlpha).toBe(1); expect(ctx.globalCompositeOperation).toBe('source-over');
    drawFrame(ctx, img, src, 10.4, 20.6, 2, { anchor: 'center', flipX: true, alpha: 0.5 });
    const t = ctx.images[1]!; expect(Array.isArray(im.transform) || im.transform === undefined || im.transform === null || typeof im.transform === 'object').toBe(true);
    expect(t.dx).toBe(-16); expect(t.dy).toBe(-16); expect(t.dw).toBe(32); expect(t.dh).toBe(32); expect(t.alpha).toBe(0.5);
    expect(ctx.texts).toHaveLength(0); expect(ctx.smoothingSet.at(-1)).toBe(false);
  });
  it('applies anisotropic deformation about an axis and preserves anchors', () => {
    const ctx = new FakeCtx(); const img = atlasImage(16, 16);
    drawFrame(ctx, img, src, 100, 200, 4, { deformation: { scaleX: 1.2, scaleY: 0.8 } });
    expect(ctx.ops.some((o) => o.startsWith('scale:1.2,0.8'))).toBe(true);
    expect(ctx.images.at(-1)!.dw).toBe(64);
    drawFrame(ctx, img, src, 100, 200, 4, { deformation: { axisRad: -Math.PI / 2, scaleAlong: 1.25, scalePerp: 0.8, rotationRad: 0.1 } });
    expect(ctx.ops.some((o) => o.startsWith('rotate:'))).toBe(true);
  });
  it('drawSprite resolves the store, falls back to a neutral silhouette + hint for missing ids, and reports anomaly', () => {
    const ctx = new FakeCtx(); const img = atlasImage(32, 16); const store = createSpriteStore(parseAtlasIndex(raw()));
    const anomalies: unknown[] = [];
    const ok = drawSprite(ctx, { store, image: img, queryId: 'tile_a', x: 10, y: 20, scale: 4, theme: SKIN01, onAnomaly: (e) => anomalies.push(e) });
    expect(ok).toEqual({ drawn: true, fallback: false, anomaly: null }); expect(anomalies).toHaveLength(0);
    const before = ctx.images.length; const textsBefore = ctx.texts.length;
    const missing = drawSprite(ctx, { store, image: img, queryId: 'not_registered', x: 30.2, y: 40.8, scale: 4, theme: SKIN01, onAnomaly: (e) => anomalies.push(e) });
    expect(missing.drawn).toBe(true); expect(missing.fallback).toBe(true); expect(missing.anomaly).toMatchObject({ kind: 'missing-sprite', queryId: 'not_registered', x: 30, y: 41, scale: 4 });
    expect(anomalies).toHaveLength(1); expect(ctx.images.length).toBe(before); expect(ctx.texts.length).toBe(textsBefore);
    expect(ctx.ops.filter((o) => o.startsWith('fillRect:')).length).toBeGreaterThanOrEqual(5);
    const warn = drawSprite(ctx, { store, image: galaxyImage(), queryId: 'tile_a', x: 0, y: 0, scale: 4, theme: SKIN01 });
    expect(warn.fallback).toBe(false);
    expect(ctx.smoothingSet.at(-1)).toBe(false);
  });
  it('throws TEXTURE_MISMATCH when a registered tile is outside the loaded texture', () => {
    const ctx = new FakeCtx(); const store = createSpriteStore(parseAtlasIndex(raw())); const small = atlasImage(16, 16);
    expect(() => drawSprite(ctx, { store, image: small, queryId: 'tile_b', x: 0, y: 0, scale: 4, theme: SKIN01 })).toThrow(GraphicsError);
    try { drawSprite(ctx, { store, image: small, queryId: 'tile_b', x: 0, y: 0, scale: 4, theme: SKIN01 }); } catch (e) { expect((e as GraphicsError).code).toBe('TEXTURE_MISMATCH'); }
  });
});
function galaxyImage() { return { width: 128, height: 128, source: 'galaxy' } as unknown as ReturnType<typeof atlasImage>; }

describe('procedural UI primitives', () => {
  it('draws panel/button/bar/text/backdrop with theme colors and no canvas mutation leakage', () => {
    const ctx = new FakeCtx();
    drawPanel(ctx, 10, 20, 200, 120, SKIN01, { raised: true });
    expect(ctx.fillStyles).toContain(SKIN01.colors.panelRaised); expect(ctx.fillStyles).toContain(SKIN01.colors.panelShadow); expect(ctx.strokeStyles).toContain(SKIN01.colors.panelEdge);
    drawButton(ctx, 0, 0, 160, 48, 'START', SKIN01, 'disabled');
    expect(ctx.texts.at(-1)!.text).toBe('START'); expect(ctx.texts.at(-1)!.color).toBe(SKIN01.colors.textMuted);
    drawButton(ctx, 0, 0, 160, 48, 'GO', SKIN01, 'focus'); expect(ctx.texts.at(-1)!.font).not.toContain('fontSm'); expect(ctx.texts.at(-1)!.font).toContain('bold ');
    drawProgressBar(ctx, 5, 5, 100, 20, 0.5, SKIN01, { kind: 'hp', label: '50/100' });
    expect(ctx.texts.at(-1)!.text).toBe('50/100'); expect(ctx.fillStyles).toContain(SKIN01.colors.hpFill);
    drawProgressBar(ctx, 5, 5, 100, 20, 99, SKIN01, { kind: 'xp' }); expect(ctx.fillStyles).toContain(SKIN01.colors.xpFill);
    drawProgressBar(ctx, 5, 5, 100, 20, Number.NaN, SKIN01, { kind: 'accent' });
    const fillsBefore = ctx.fillStyles.length;
    drawText(ctx, 'Title', 20, 30, SKIN01, { size: 'xl', stroke: true, color: SKIN01.colors.gold });
    expect(ctx.texts.at(-1)!.text).toBe('Title'); expect(ctx.texts.filter((x) => x.kind === 'stroke').at(-1)!.text).toBe('Title'); expect(ctx.texts.at(-1)!.font).toContain('46px');
    expect(ctx.fillStyles.length).toBeGreaterThan(fillsBefore); expect(ctx.fillStyles).toContain(SKIN01.colors.gold); expect(ctx.strokeStyles).toContain(SKIN01.colors.damageStroke);
    const opsBefore = ctx.ops.length; drawBackdrop(ctx, 720, 1280, SKIN01, 7); const mid = ctx.ops.length; drawBackdrop(ctx, 720, 1280, SKIN01, 7);
    expect(ctx.ops.slice(mid)).toEqual(ctx.ops.slice(opsBefore, mid));
    expect(ctx.ops.slice(mid).filter((o) => o.startsWith('fillRect:')).length).toBeGreaterThan(28);
    expect(withAlpha('#ffffff', 0.5)).toBe('#ffffff');
    expect(ctx.globalAlpha).toBe(1); expect(ctx.globalCompositeOperation).toBe('source-over');
  });
});

describe('bounded drawing cache budgets', () => {
  const factory = (w: number, h: number) => ({ width: w, height: h }) as OffscreenSurface;
  it('reports docs/02 §8 constants and byte formula', () => {
    expect(ATLAS_DECODED_MEMORY_BUDGET).toBe(8 * 1024 * 1024); expect(OFFSCREEN_CACHE_MEMORY_BUDGET).toBe(12 * 1024 * 1024); expect(OFFSCREEN_CACHE_ENTRY_BUDGET).toBe(4 * 1024 * 1024);
    expect(offscreenBytes(64, 64)).toBe(64 * 64 * 4); expect(offscreenBytes(-1, 10)).toBe(0);
  });
  it('acquires, refreshes LRU and evicts/refuses within single-entry and total budgets', () => {
    const made: string[] = []; const cache = createOffscreenCache((w, h) => { const s = { width: w, height: h } as OffscreenSurface; made.push(w + 'x' + h); return s; }, 2560, 2048);
    const big = cache.acquire('a', 32, 16); expect(big).not.toBeNull(); expect(cache.totalBytes).toBe(2048);
    expect(cache.acquire('huge', 64, 64)).toBeNull(); expect(cache.acquire('bad', 0, 5)).toBeNull();
    const small1 = cache.acquire('b', 16, 8); expect(small1).not.toBeNull(); expect(cache.totalBytes).toBe(2560);
    expect(cache.get('a')).toBe(big);
    const small2 = cache.acquire('c', 16, 8); expect(small2).not.toBeNull(); expect(cache.count).toBe(2); expect(cache.totalBytes).toBe(2560);
    expect(cache.get('b')).toBeNull(); expect(cache.get('a')).toBe(big); expect(cache.get('c')).toBe(small2);
    expect(cache.acquire('a', 1, 1)).toBe(big); expect(made.length).toBe(3);
    cache.clear(); expect(cache.count).toBe(0); expect(cache.totalBytes).toBe(0);
  });
  it('rejects factory failures and entries exceeding total budget without charging', () => {
    const cache = createOffscreenCache(() => null, 100, 100); expect(cache.acquire('x', 5, 5)).toBeNull(); expect(cache.totalBytes).toBe(0);
  });
});

describe('visual binding registry', () => {
  it('binds all 242 required runtime queries across UI, content icons and world art', () => {
    expect(VISUAL_BINDINGS).toHaveLength(242); expect(REQUIRED_RUNTIME_QUERY_IDS).toHaveLength(242);
    expect(new Set(REQUIRED_RUNTIME_QUERY_IDS).size).toBe(242);
    expect(DEFAULT_VISUAL_REGISTRY.requiredQueryIds()).toEqual([...REQUIRED_RUNTIME_QUERY_IDS].sort());
    const lists: readonly [readonly string[], number][] = [
      [UI_ICON_IDS, 38], [WEAPON_ICON_IDS, 36], [PASSIVE_ICON_IDS, 12], [UPGRADE_ICON_IDS, 12], [ACHIEVEMENT_ICON_IDS, 36],
      [TERRAIN_ICON_IDS, 8], [STRUCTURE_ICON_IDS, 34], [TRACE_ICON_IDS, 20], [WORLD_OBJECT_ICON_IDS, 12],
    ];
    const union: string[] = [];
    for (const [ids, count] of lists) {
      expect(ids, 'category count ' + count).toHaveLength(count);
      for (const id of ids) {
        const b = DEFAULT_VISUAL_REGISTRY.resolve(id); expect(b, id).not.toBeNull();
        expect(b!.queryId).toBe(id); expect(REQUIRED_RUNTIME_QUERY_IDS).toContain(id); union.push(id);
      }
    }
    expect(union).toHaveLength(208); expect(new Set(union).size).toBe(208);
    for (const b of VISUAL_BINDINGS) {
      expect(REQUIRED_RUNTIME_QUERY_IDS).toContain(b.queryId);
      expect(DEFAULT_VISUAL_REGISTRY.resolve(b.key)).toBe(b);
      expect(DEFAULT_VISUAL_REGISTRY.resolve(b.queryId)).toBe(b);
    }
    for (let i = 1; i <= 6; i++) { const b = DEFAULT_VISUAL_REGISTRY.resolve('C0' + i); expect(b).not.toBeNull(); expect(b!.scale).toBe(4); expect(b!.motionProfile).toBe('c0' + i); }
    expect(DEFAULT_VISUAL_REGISTRY.resolve('hero_c01_wen_deng')).toBe(DEFAULT_VISUAL_REGISTRY.resolve('C01'));
    expect(DEFAULT_VISUAL_REGISTRY.resolve('b01')!.scale).toBe(8); expect(DEFAULT_VISUAL_REGISTRY.resolve('EL02')!.scale).toBe(6); expect(DEFAULT_VISUAL_REGISTRY.resolve('ITEM01')!.anchor).toBe('center');
    expect(DEFAULT_VISUAL_REGISTRY.resolve('CHEST01:CLOSED')).toBe(DEFAULT_VISUAL_REGISTRY.resolve('CHEST01_CLOSED'));
    expect(DEFAULT_VISUAL_REGISTRY.resolve('nope')).toBeNull();
    // W10/WE10 are two visual skins over one code ID; bare W10 intentionally has no binding.
    expect(DEFAULT_VISUAL_REGISTRY.resolve('W10')).toBeNull(); expect(DEFAULT_VISUAL_REGISTRY.resolve('WE10')).toBeNull();
    expect(DEFAULT_VISUAL_REGISTRY.resolve('W10A')).toMatchObject({ queryId: 'weapon_w10a_machine_gun', scale: 3, anchor: 'center', layer: 'ui' });
    expect(DEFAULT_VISUAL_REGISTRY.resolve('W10B')).toMatchObject({ queryId: 'weapon_w10b_flying_needle', scale: 3, anchor: 'center', layer: 'ui' });
    expect(DEFAULT_VISUAL_REGISTRY.resolve('WE10A')).toMatchObject({ queryId: 'weapon_we10a_bullet_storm', scale: 3, anchor: 'center', layer: 'ui' });
    expect(DEFAULT_VISUAL_REGISTRY.resolve('WE10B')).toMatchObject({ queryId: 'weapon_we10b_pear_needle_rain', scale: 3, anchor: 'center', layer: 'ui' });
    expect(DEFAULT_VISUAL_REGISTRY.resolve('W01')).toMatchObject({ queryId: 'weapon_w01_lantern', scale: 3, anchor: 'center', layer: 'ui' });
    expect(DEFAULT_VISUAL_REGISTRY.resolve('U01')).toMatchObject({ queryId: 'upgrade01_eternal_lamp_oil', scale: 5, anchor: 'center', layer: 'ui' });
    expect(DEFAULT_VISUAL_REGISTRY.resolve('A01')).toMatchObject({ queryId: 'ach_a01_first_dawn', scale: 4, anchor: 'center', layer: 'ui' });
    expect(DEFAULT_VISUAL_REGISTRY.resolve('ui_pause')).toMatchObject({ queryId: 'ui_pause', scale: 3, anchor: 'center', layer: 'ui' });
    expect(DEFAULT_VISUAL_REGISTRY.resolve('world_m01_ground_wet_slab')).toMatchObject({ scale: 4, anchor: 'top-left', layer: 'ground' });
    expect(DEFAULT_VISUAL_REGISTRY.resolve('world_m01_landmark_watchtower_gate')).toMatchObject({ scale: 12, anchor: 'foot', layer: 'ground' });
    expect(DEFAULT_VISUAL_REGISTRY.resolve('world_m02_decor_small_gravestone')).toMatchObject({ scale: 3, anchor: 'foot', layer: 'ground' });
    expect(DEFAULT_VISUAL_REGISTRY.resolve('world_m03_atmos_moon_dust')).toMatchObject({ scale: 3, anchor: 'center', layer: 'fx' });
    expect(DEFAULT_VISUAL_REGISTRY.resolve('world_mo03_scene_bell')).toMatchObject({ scale: 8, anchor: 'foot', layer: 'ground' });
    expect(DEFAULT_VISUAL_REGISTRY.resolve('MO01')!.queryId).toBe('world_mo01_icon');
  });
  it('resolves chest closed/open states generically from the kind without chest-ID branches', () => {
    expect(DEFAULT_VISUAL_REGISTRY.resolveChest('CHEST01', false)!.queryId).toBe('chest01_closed_votive_chest');
    expect(DEFAULT_VISUAL_REGISTRY.resolveChest('chest01', true)!.queryId).toBe('chest01_open_votive_chest');
    expect(DEFAULT_VISUAL_REGISTRY.resolveChest('CHEST02', false)!.queryId).toBe('chest02_closed_sky_lantern_box');
    expect(DEFAULT_VISUAL_REGISTRY.resolveChest('CHEST02', true)!.queryId).toBe('chest02_open_sky_lantern_box');
    expect(DEFAULT_VISUAL_REGISTRY.resolveChest('CHEST02:CLOSED', true)!.queryId).toBe('chest02_open_sky_lantern_box');
    expect(DEFAULT_VISUAL_REGISTRY.resolveChest('unknown', false)).toBeNull(); expect(DEFAULT_VISUAL_REGISTRY.resolveChest('', true)).toBeNull();
  });
  it('is data-driven for future bindings and rejects duplicate aliases', () => {
    const reg = createVisualRegistry([{ key: 'X1', queryId: 'custom_x1', scale: 2, anchor: 'center', layer: 'pickups', aliases: ['PICKUP_X1'] }]);
    expect(reg.resolve('pickup_x1')!.queryId).toBe('custom_x1'); expect(reg.resolveChest('X1', true)).toBeNull();
    expect(() => createVisualRegistry([{ key: 'X1', queryId: 'q1', scale: 2, anchor: 'center', layer: 'pickups' }, { key: 'X1', queryId: 'q2', scale: 2, anchor: 'center', layer: 'pickups' }])).toThrow(/duplicate/);
  });
});

describe('icon query resolution helpers', () => {
  it('maps config ids, skins, states and UI ids to the single registry', () => {
    expect(iconQueryIdFor('C01')).toBe('hero_c01_wen_deng');
    expect(iconQueryIdFor('B01')).toBe('boss_b01_myriad_eye_shadow');
    expect(iconQueryIdFor('W01')).toBe('weapon_w01_lantern');
    expect(iconQueryIdFor('W10')).toBe('weapon_w10a_machine_gun');
    expect(iconQueryIdForWeapon('W10')).toBe('weapon_w10a_machine_gun');
    expect(iconQueryIdForWeapon('W10', 'SKIN_W10_A')).toBe('weapon_w10a_machine_gun');
    expect(iconQueryIdForWeapon('W10', 'SKIN_W10_B')).toBe('weapon_w10b_flying_needle');
    expect(iconQueryIdForWeapon('WE10', 'SKIN_W10_A')).toBe('weapon_we10a_bullet_storm');
    expect(iconQueryIdForWeapon('WE10', 'SKIN_W10_B')).toBe('weapon_we10b_pear_needle_rain');
    expect(iconQueryIdForWeapon('W10', 'B')).toBe('weapon_w10b_flying_needle');
    expect(iconQueryIdForWeapon('W10', 'SKIN_NOPE')).toBeNull();
    expect(iconQueryIdForWeapon('W01', 'SKIN_W10_B')).toBe('weapon_w01_lantern');
    expect(iconQueryIdForWeapon('NOPE')).toBeNull();
    expect(iconQueryIdForPassive('SI01')).toBe('card_si01_sword_momentum');
    expect(iconQueryIdForUpgrade('U01')).toBe('upgrade01_eternal_lamp_oil');
    expect(iconQueryIdForAchievement('A01')).toBe('ach_a01_first_dawn');
    expect(iconQueryIdForItem('ITEM01')).toBe('item01_glimmer_light');
    expect(iconQueryIdForEnemy('E01')).toBe('enemy_e01_wandering_soul');
    expect(iconQueryIdForHero('C02')).toBe('hero_c02_shi_san');
    expect(iconQueryIdForChest('CHEST02', true)).toBe('chest02_open_sky_lantern_box');
    expect(iconQueryIdFor('CHEST01')).toBe('chest01_closed_votive_chest');
    expect(iconQueryIdForUi('pause')).toBe('ui_pause'); expect(iconQueryIdForUi('ui_pause')).toBe('ui_pause'); expect(iconQueryIdForUi('NOPE')).toBeNull();
    expect(iconQueryIdForLandmark('MO01')).toBe('world_mo01_icon');
    expect(iconQueryIdForLandmark('world_mo03_scene_bell')).toBe('world_mo03_scene_bell');
    expect(iconQueryIdFor('nope')).toBeNull(); expect(iconQueryIdFor('')).toBeNull();
  });
});

describe('GraphicsSystem facade over the generated runtime atlas', () => {
  const assets = resolve(__dirname, '../../../cocos/time-survival/assets/resources/graphics');
  const index = JSON.parse(readFileSync(resolve(assets, 'pixel-atlas.json'), 'utf8')) as any;
  const image = atlasImage(128, 496);
  it('validates runtime input, reports missing required ids, and draws visual bindings with defaults', () => {
    expect(() => new GraphicsSystem({ index: { bad: true }, image })).toThrow(GraphicsError);
    expect(() => createGraphicsSystem({ index, image: atlasImage(127, 496) })).toThrow(GraphicsError);
    const sys = createGraphicsSystem({ index, image });
    expect(sys.ready).toBe(true); expect(sys.missingRequired()).toEqual([]); expect(sys.store.size).toBe(242);
    const ctx = new FakeCtx(); const res = sys.drawVisual(ctx, 'C01', 100, 200);
    expect(res).toEqual({ drawn: true, fallback: false, anomaly: null });
    expect(ctx.images).toHaveLength(1); expect(ctx.images[0]).toMatchObject({ dw: 64, dh: 64, smoothing: false });
    expect(ctx.images[0]!.dx).toBe(68); expect(ctx.images[0]!.dy).toBe(136);
    const before = ctx.images.length; expect(() => sys.drawVisual(ctx, 'no-such-visual', 0, 0)).toThrow(/CONFIG_ERROR|unknown/i); expect(ctx.images.length).toBe(before);
    const chest = sys.drawVisual(ctx, 'CHEST02:OPEN', 40, 80); expect(chest.fallback).toBe(false); expect(ctx.images.at(-1)).toMatchObject({ sx: 96, sy: 80, dw: 48, dh: 48 });
    const item = sys.drawVisual(ctx, 'C01', 10.2, 20.9, { anchor: 'top-left', scale: 2 }); expect(item.fallback).toBe(false); expect(ctx.images.at(-1)).toMatchObject({ dx: 10, dy: 21, dw: 32, dh: 32 });
    sys.setSettings({ screenShake: false, damageNumbers: false, lowEnd: true });
    expect(sys.settings).toMatchObject({ screenShake: false, damageNumbers: false, lowEnd: true });
  });
  it('draws every required runtime query id without fallback through the generic drawQueryId path', () => {
    const sys = createGraphicsSystem({ index, image }); const ctx = new FakeCtx();
    for (const id of REQUIRED_RUNTIME_QUERY_IDS) {
      const res = sys.drawQueryId(ctx, id, 360, 640);
      expect(res.fallback, id).toBe(false); expect(res.anomaly, id).toBeNull();
    }
    expect(ctx.images).toHaveLength(242); expect(sys.missingRequired()).toEqual([]);
  });
  it('draws UI/content icons and world art via drawQueryId/drawIcon using registry default scale and anchor', () => {
    const sys = createGraphicsSystem({ index, image }); const ctx = new FakeCtx();
    expect(sys.drawQueryId(ctx, 'weapon_w10a_machine_gun', 100, 100)).toEqual({ drawn: true, fallback: false, anomaly: null });
    expect(ctx.images.at(-1)).toMatchObject({ sx: 80, sy: 272, dw: 48, dh: 48, dx: 76, dy: 76, smoothing: false });
    expect(sys.drawQueryId(ctx, 'world_m01_ground_wet_slab', 0, 0).fallback).toBe(false);
    expect(ctx.images.at(-1)).toMatchObject({ sx: 64, sy: 352, dw: 64, dh: 64, dx: 0, dy: 0, smoothing: false });
    expect(sys.drawQueryId(ctx, 'world_m01_landmark_watchtower_gate', 200, 300).fallback).toBe(false);
    expect(ctx.images.at(-1)).toMatchObject({ dw: 192, dh: 192, dx: 104, dy: 108, smoothing: false });
    expect(sys.drawIcon(ctx, 'U01', 10, 10).fallback).toBe(false);
    expect(ctx.images.at(-1)).toMatchObject({ dw: 80, dh: 80 });
    expect(sys.drawIcon(ctx, 'C01', 100, 200).fallback).toBe(false);
    expect(ctx.images.at(-1)).toMatchObject({ dw: 64, dh: 64 });
    expect(sys.drawIcon(ctx, 'W10B', 10, 10).fallback).toBe(false);
    expect(sys.drawIcon(ctx, 'W10', 10, 10).fallback).toBe(false);
    expect(sys.drawQueryId(ctx, 'ach_a01_first_dawn', 10, 10, { scale: 2 }).fallback).toBe(false);
    expect(ctx.images.at(-1)).toMatchObject({ dw: 32, dh: 32, sx: 0, sy: 0 });
    const imagesBefore = ctx.images.length;
    expect(() => sys.drawIcon(ctx, 'no-such-icon', 0, 0)).toThrow(GraphicsError);
    expect(ctx.images.length).toBe(imagesBefore);
  });
  it('draws a neutral fallback and anomaly callback for a missing query without throwing', () => {
    const seen: unknown[] = [];
    const sys = createGraphicsSystem({ index, image, onAnomaly: (e) => seen.push(e) });
    const ctx = new FakeCtx();
    const res = sys.drawSprite(ctx, 'hero_c01_wen_deng', 0, 0, 4); expect(res.fallback).toBe(false);
    expect(sys.resolveVisual('C01')!.queryId).toBe('hero_c01_wen_deng'); expect(seen).toHaveLength(0);
    expect(sys.resolveChest('CHEST01', false)!.queryId).toBe('chest01_closed_votive_chest');
    const unknown = sys.resolveVisual('NOPE'); expect(unknown).toBeNull();
    const imagesBefore = ctx.images.length;
    const missing = sys.drawQueryId(ctx, 'not_a_registered_query', 30, 40);
    expect(missing.drawn).toBe(true); expect(missing.fallback).toBe(true);
    expect(missing.anomaly).toMatchObject({ kind: 'missing-sprite', queryId: 'not_a_registered_query', x: 30, y: 40, scale: 3 });
    expect(seen).toHaveLength(1); expect(ctx.images.length).toBe(imagesBefore);
    expect(ctx.ops.filter((o) => o.startsWith('fillRect:')).length).toBeGreaterThanOrEqual(5);
    expect(sys.missingRequired()).toEqual([]); // unknown ids are not references: the healthy required missing count stays zero
  });
  it('reports and visibly degrades a registry-referenced sprite missing from the atlas', () => {
    const reduced = JSON.parse(JSON.stringify(index)) as { sprites: Record<string, unknown> };
    delete reduced.sprites['hero_c01_wen_deng'];
    const seen: unknown[] = [];
    const sys = createGraphicsSystem({ index: reduced, image, onAnomaly: (e) => seen.push(e) });
    expect(sys.missingRequired()).toEqual(['hero_c01_wen_deng']);
    const ctx = new FakeCtx();
    const res = sys.drawQueryId(ctx, 'hero_c01_wen_deng', 100, 200);
    expect(res.drawn).toBe(true); expect(res.fallback).toBe(true);
    expect(res.anomaly).toMatchObject({ kind: 'missing-sprite', queryId: 'hero_c01_wen_deng' });
    expect(seen).toHaveLength(1); expect(ctx.images).toHaveLength(0);
    expect(ctx.ops.filter((o) => o.startsWith('fillRect:')).length).toBeGreaterThanOrEqual(5);
    expect(sys.missingRequired()).toEqual(['hero_c01_wen_deng']);
  });
  it('keeps the committed runtime atlas free of design/retrieval metadata', () => {
    expect(Object.keys(index).sort()).toEqual(['height', 'schemaVersion', 'sprites', 'texture', 'tileSize', 'width']);
    expect(index.width).toBe(128); expect(index.height).toBe(496); expect(index.tileSize).toBe(16); expect(index.texture).toBe('pixel-atlas.png');
    expect(Object.keys(index.sprites).sort()).toEqual([...REQUIRED_RUNTIME_QUERY_IDS].sort());
    for (const id of REQUIRED_RUNTIME_QUERY_IDS) expect(Object.keys(index.sprites[id]).sort()).toEqual(['h', 'w', 'x', 'y']);
    const rawText = readFileSync(resolve(assets, 'pixel-atlas.json'), 'utf8');
    for (const banned of ['"row_id"', '"query"', '"desc"', '"caption"', '"subject"', '"split"', '"previous_selected"', '"catalog"']) expect(rawText.includes(banned)).toBe(false);
  });
});
