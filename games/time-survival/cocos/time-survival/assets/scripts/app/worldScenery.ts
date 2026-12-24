/** Data-driven world scenery renderer (presentation only, no gameplay state/RNG/collision).
 * Resolves atlas-backed tiles and props by semantic map theme (M01→m01), never by rule or hero IDs.
 * Every draw goes through GraphicsSystem → the real runtime atlas; missing art yields a visible, counted fallback
 * rather than throwing or touching the simulation. Ground, decals, wall blocks and landmark scenes are all real sprites. */
import type { GraphicsSystem } from '../graphics/index';
import type { Ctx2D } from '../graphics/contract';

export interface SceneryVec { readonly x: number; readonly y: number }
export interface SceneryLandmark { readonly id: string; readonly position?: SceneryVec; readonly positions?: readonly SceneryVec[] }
export interface SceneryObstacle { readonly id: number; readonly typeId?: string; readonly x: number; readonly y: number; readonly w?: number; readonly h?: number; readonly r?: number; readonly hp?: number; readonly maxHp?: number; readonly active?: boolean }
export interface SceneryWorld { readonly width: number; readonly height: number }
export interface WorldRenderStats {
  readonly requestedMapId: string; readonly themeId: string; readonly themeFallback: boolean;
  readonly groundTiles: number; readonly decals: number; readonly blocks: number; readonly blockTiles: number;
  readonly blockProps: number; readonly objectScenes: number; readonly landmarks: number; readonly decor: number;
  readonly missingSprites: number; readonly failedDraws: number;
}

interface ThemeRecipe {
  readonly themeId: string; readonly prefix: string; readonly themeFallback: boolean;
  readonly grounds: readonly string[]; readonly surfaces: readonly string[]; readonly decals: readonly string[];
  readonly obstacles: readonly string[]; readonly decor: readonly string[]; readonly allKeys: readonly string[];
}

/** Presentation-only binding table: config landmark IDs → atlas structure query IDs.
 * Unknown IDs are skipped; coordinates always come from the live map config passed by the caller. */
const LANDMARK_ART: Readonly<Record<string, string>> = Object.freeze({
  MAIN_LAMP_PLATFORM: 'world_m01_landmark_lamp_stand',
  NORTH_GATE_REMNANT: 'world_m01_landmark_watchtower_gate',
  SOUTH_PAIFANG: 'world_m01_landmark_south_paifang',
  PAPER_SHOP: 'world_m01_landmark_paper_shop',
  OLD_WELL_PLATFORM: 'world_m01_landmark_old_well',
  CENTRAL_LOCUST: 'world_m02_landmark_old_locust_tree',
  STONE_PAVILION_NORTH: 'world_m02_landmark_stone_pavilion',
  UNNAMED_TOMBSTONE: 'world_m02_landmark_nameless_stele',
  SEVEN_PAPER_BANNERS: 'world_m02_landmark_seven_banners',
  TWIN_GRAVES_SW: 'world_m02_landmark_twin_mounds',
  CENTRAL_CLEPSYDRA: 'world_m03_landmark_bronze_emblem',
  SOUTH_MAIN_STAIRCASE_GATE: 'world_m03_landmark_south_stair_lantern',
  SW_BROKEN_STAIRS_OLD_LAMP: 'world_m03_landmark_broken_stairs',
  NORTH_GREAT_BELL_WINDOW: 'world_m03_landmark_north_bell_window',
});

/** Dynamic destructibles/obstacles (MO01–MO04) map to existing scene/icon art. */
const OBJECT_SCENES: Readonly<Record<string, readonly { readonly key: string; readonly dx?: number; readonly dy?: number; readonly anchor?: 'foot' | 'center' }[]>> = Object.freeze({
  MO01: [{ key: 'world_mo01_scene_lit', dy: 0 }],
  MO02: [{ key: 'world_mo02_scene_float', anchor: 'center' }],
  MO03: [{ key: 'world_m03_landmark_bell_trigger_platform', anchor: 'center' }, { key: 'world_mo03_scene_stand', anchor: 'center' }, { key: 'world_mo03_scene_bell', dy: -8, anchor: 'center' }],
  MO04: [{ key: 'world_mo04_scene', dy: 0 }],
});

const TILE = 64;
const VIEW_W = 720; const VIEW_H = 1280; const HALF_W = VIEW_W / 2; const HALF_H = VIEW_H / 2;
const MAX_BLOCK_TILES = 48;

function finite(v: unknown, fallback: number): number { return typeof v === 'number' && Number.isFinite(v) ? v : fallback; }
function clamp(v: number, lo: number, hi: number): number { return Math.max(lo, Math.min(hi, v)); }
function hash2(x: number, y: number, seed: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}
function valueNoise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(x0, y0, seed), b = hash2(x0 + 1, y0, seed), c = hash2(x0, y0 + 1, seed), d = hash2(x0 + 1, y0 + 1, seed);
  return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
}
function normalizeMapId(mapId: unknown): string {
  if (typeof mapId !== 'string') return 'm01';
  const raw = mapId.trim().toLowerCase();
  return /^[a-z0-9]{2,16}$/.test(raw) ? raw : 'm01';
}

/** Stateless between frames except counters; all drawing is deterministic from snapshot + camera. */
export class WorldSceneryRenderer {
  private stats = { requestedMapId: 'm01', themeId: 'm01', themeFallback: false, groundTiles: 0, decals: 0, blocks: 0, blockTiles: 0, blockProps: 0, objectScenes: 0, landmarks: 0, decor: 0, missingSprites: 0, failedDraws: 0 };
  private readonly recipeCache = new Map<string, ThemeRecipe>();

  reset(): void {
    this.stats = { requestedMapId: 'm01', themeId: 'm01', themeFallback: false, groundTiles: 0, decals: 0, blocks: 0, blockTiles: 0, blockProps: 0, objectScenes: 0, landmarks: 0, decor: 0, missingSprites: 0, failedDraws: 0 };
  }
  snapshot(): WorldRenderStats { return { ...this.stats }; }

  private buildRecipe(gfx: GraphicsSystem, themeId: string, themeFallback: boolean): ThemeRecipe {
    const prefix = 'world_' + themeId + '_';
    const allKeys = gfx.registry.all().map((b) => String(b.key)).filter((k) => k.startsWith(prefix));
    const grounds = allKeys.filter((k) => k.startsWith(prefix + 'ground_'));
    const wallRoof = allKeys.filter((k) => k.startsWith(prefix + 'wall_') || k.startsWith(prefix + 'roof_'));
    const decals = allKeys.filter((k) => k.startsWith(prefix + 'decal_'));
    const obstacles = allKeys.filter((k) => k.startsWith(prefix + 'obstacle_'));
    const decor = allKeys.filter((k) => k.startsWith(prefix + 'decor_'));
    const surfaces = wallRoof.length > 0 ? wallRoof : (grounds.length > 1 ? grounds.slice().reverse() : grounds);
    return { themeId, prefix, themeFallback, grounds, surfaces, decals, obstacles, decor, allKeys };
  }
  private themeFor(gfx: GraphicsSystem, mapId: unknown): ThemeRecipe {
    const requested = normalizeMapId(mapId); this.stats.requestedMapId = requested;
    let recipe = this.recipeCache.get(requested);
    if (!recipe) { recipe = this.buildRecipe(gfx, requested, false); if (!recipe.grounds.length && requested !== 'm01') recipe = this.buildRecipe(gfx, 'm01', true); this.recipeCache.set(requested, recipe); }
    this.stats.themeId = recipe.themeId; this.stats.themeFallback = recipe.themeFallback;
    return recipe;
  }

  /** Draw immersive real-atlas terrain: map-specific ground tiles + sparse semantic decals + world edge. */
  drawGround(ctx: Ctx2D, gfx: GraphicsSystem, mapId: string | undefined, world: SceneryWorld | undefined, camX: number, camY: number): void {
    const recipe = this.themeFor(gfx, mapId);
    const viewL = camX - HALF_W, viewT = camY - HALF_H;
    ctx.save();
    ctx.fillStyle = '#10181B'; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.translate(HALF_W - camX, HALF_H - camY);
    ctx.imageSmoothingEnabled = false; ctx.globalCompositeOperation = 'source-over';
    const worldW = world && finite(world.width, 0) > 0 ? finite(world.width, 0) : Infinity;
    const worldH = world && finite(world.height, 0) > 0 ? finite(world.height, 0) : Infinity;
    const left = Math.max(viewL, 0), right = Math.min(viewL + VIEW_W, worldW);
    const top = Math.max(viewT, 0), bottom = Math.min(viewT + VIEW_H, worldH);
    if (right > left && bottom > top) {
      const tx0 = Math.floor(left / TILE), tx1 = Math.ceil(right / TILE) - 1;
      const ty0 = Math.floor(top / TILE), ty1 = Math.ceil(bottom / TILE) - 1;
      for (let ty = ty0; ty <= ty1; ty++) {
        for (let tx = tx0; tx <= tx1; tx++) {
          if (!recipe.grounds.length) {
            this.drawPrimitiveTile(ctx, 'ground', tx * TILE, ty * TILE);
            continue;
          }
          let key = recipe.grounds[0]!;
          const h = hash2(tx, ty, 17);
          if (recipe.grounds.length > 1) {
            // Coherent earth paths through grass (smooth noise, deterministic per tile and seed).
            const n = valueNoise(tx * 0.21, ty * 0.21, 53);
            key = n > 0.56 ? recipe.grounds[1]! : recipe.grounds[0]!;
          }
          const res = this.safeDraw(gfx, ctx, key, tx * TILE, ty * TILE, { anchor: 'top-left', scale: 4 });
          if (!res) { this.drawPrimitiveTile(ctx, 'ground', tx * TILE, ty * TILE); }
          else this.stats.groundTiles++;
          // Sparse material traces break repetition: damp stains, root shadows, plaster/verdigris dust etc.
          if (recipe.decals.length > 0 && h < 0.105) {
            const decal = recipe.decals[Math.floor(hash2(tx, ty, 131) * recipe.decals.length) % recipe.decals.length]!;
            const dres = this.safeDraw(gfx, ctx, decal, tx * TILE, ty * TILE, { anchor: 'top-left', scale: 4 });
            if (dres) this.stats.decals++;
          }
        }
      }
    }
    if (Number.isFinite(worldW) && Number.isFinite(worldH)) {
      ctx.strokeStyle = 'rgba(230,168,69,0.32)'; ctx.lineWidth = 3;
      ctx.strokeRect(0, 0, worldW, worldH);
    }
    ctx.restore();
  }

  /** Draw textured blocks, destructible object scenes and landmarks inside the already-translated world layer. */
  drawObjects(ctx: Ctx2D, gfx: GraphicsSystem, mapId: string | undefined, world: SceneryWorld | undefined, obstacles: readonly SceneryObstacle[] | undefined, landmarks: readonly SceneryLandmark[] | undefined, camX: number, camY: number): void {
    const recipe = this.themeFor(gfx, mapId);
    const worldW = world && finite(world.width, 0) > 0 ? finite(world.width, 0) : Infinity;
    const worldH = world && finite(world.height, 0) > 0 ? finite(world.height, 0) : Infinity;
    for (const o of obstacles ?? []) {
      if (!o || o.active === false || !Number.isFinite(o.x) || !Number.isFinite(o.y)) continue;
      const typeId = String(o.typeId ?? '').toUpperCase();
      const mesh = OBJECT_SCENES[typeId];
      if (mesh) {
        if (o.x < camX - HALF_W - 180 || o.x > camX + HALF_W + 180 || o.y < camY - HALF_H - 220 || o.y > camY + HALF_H + 100) continue;
        for (const part of mesh) {
          if (gfx.registry.resolve(part.key)) {
            const res = this.safeDraw(gfx, ctx, part.key, o.x + (part.dx ?? 0), o.y + (part.dy ?? 0), { ...(part.anchor ? { anchor: part.anchor } : {}) });
            if (res) this.stats.objectScenes++;
          }
        }
        if (Number.isFinite(o.maxHp) && Number(o.maxHp) > 0 && Number.isFinite(o.hp) && Number(o.hp) < Number(o.maxHp)) {
          const bw = Math.max(28, Math.min(96, (Number(o.r) || 14) * 3));
          ctx.fillStyle = '#0C1116'; ctx.fillRect(o.x - bw / 2, o.y - (Number(o.r) || 14) - 26, bw, 5);
          ctx.fillStyle = '#E2B45E'; ctx.fillRect(o.x - bw / 2, o.y - (Number(o.r) || 14) - 26, bw * clamp(Number(o.hp) / Number(o.maxHp), 0, 1), 5);
        }
        continue;
      }
      const r = finite(o.r, 0);
      const w = finite(o.w, r * 2), h = finite(o.h, r * 2);
      if (w > 0 && h > 0) this.drawBlock(ctx, gfx, recipe, o, o.x - w / 2, o.y - h / 2, w, h, camX, camY);
      else if (recipe.obstacles.length > 0) {
        const key = recipe.obstacles[Math.abs(o.id | 0) % recipe.obstacles.length]!;
        if (this.safeDraw(gfx, ctx, key, o.x, o.y, { anchor: 'center' })) this.stats.blockProps++;
      }
    }
    // Small map-themed set dressing scattered deterministically outside the opening clearing.
    if (recipe.decor.length > 0 && Number.isFinite(worldW) && Number.isFinite(worldH)) {
      const margin = 180; const usableW = Math.max(0, worldW - margin * 2), usableH = Math.max(0, worldH - margin * 2);
      for (let k = 0; k < recipe.decor.length; k++) {
        for (let j = 0; j < 3; j++) {
          const px = margin + hash2(k, j, 701) * usableW, py = margin + hash2(k, j, 907) * usableH;
          // Keep the opening spawn clearing readable; small decorative props are pure scenery (no collision).
          if (Math.hypot(px - worldW / 2, py - worldH / 2) < 300) continue;
          if (px < camX - HALF_W - 64 || px > camX + HALF_W + 64 || py < camY - HALF_H - 80 || py > camY + HALF_H + 64) continue;
          if (this.safeDraw(gfx, ctx, recipe.decor[k]!, px, py, { anchor: 'foot' })) this.stats.decor++;
        }
      }
    }
    // Landmark buildings/props sit on the configured map anchors; visuals never add collision or alter rules.
    for (const lm of landmarks ?? []) {
      if (!lm || typeof lm.id !== 'string') continue;
      const key = LANDMARK_ART[lm.id]; if (!key || !key.startsWith(recipe.prefix + 'landmark_')) continue;
      const binding = gfx.registry.resolve(key); if (!binding) continue;
      const points: readonly SceneryVec[] = Array.isArray(lm.positions) ? lm.positions : (lm.position ? [lm.position] : []);
      for (const pos of points) {
        if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) continue;
        if (pos.x < camX - HALF_W - 200 || pos.x > camX + HALF_W + 200 || pos.y < camY - HALF_H - 220 || pos.y > camY + HALF_H + 220) continue;
        let fy = pos.y;
        // Foot-anchored tall structures near the north border are shifted just enough to remain readable on screen.
        if (binding.anchor === 'foot') fy = Math.min(worldH, Math.max(fy, binding.scale * 16));
        const res = this.safeDraw(gfx, ctx, key, pos.x, fy, { anchor: binding.anchor, scale: binding.scale });
        if (res) this.stats.landmarks++;
      }
    }
  }

  private drawBlock(ctx: Ctx2D, gfx: GraphicsSystem, recipe: ThemeRecipe, o: SceneryObstacle, x: number, y: number, w: number, h: number, camX: number, camY: number): void {
    if (x + w < camX - HALF_W - 140 || x > camX + HALF_W + 140 || y + h < camY - HALF_H - 140 || y > camY + HALF_H + 140) return;
    this.stats.blocks++;
    ctx.save();
    // Base plinth tone under real texture tiles; the visible surface is atlas art, not a flat brown box.
    ctx.fillStyle = recipe.themeId === 'm02' ? '#1B2620' : recipe.themeId === 'm03' ? '#172321' : '#19262A';
    ctx.fillRect(x, y, w, h);
    const cols = Math.min(MAX_BLOCK_TILES, Math.floor(w / TILE)), rows = Math.min(MAX_BLOCK_TILES, Math.floor(h / TILE));
    const size = 16;
    if (recipe.surfaces.length > 0 && cols > 0 && rows > 0) {
      const ox = x + (w - cols * TILE) / 2, oy = y + (h - rows * TILE) / 2;
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        const key = recipe.surfaces[Math.floor(hash2(Math.round(x) + i * 64, Math.round(y) + j * 64, Math.round(o.id) + 19) * recipe.surfaces.length) % recipe.surfaces.length]!;
        if (this.safeDraw(gfx, ctx, key, ox + i * TILE, oy + j * TILE, { anchor: 'top-left', scale: 4 })) this.stats.blockTiles++;
        else this.drawPrimitiveTile(ctx, 'block', ox + i * TILE, oy + j * TILE);
      }
    } else {
      for (let py = y; py < y + h; py += TILE) for (let px = x; px < x + w; px += TILE) this.drawPrimitiveTile(ctx, 'block', px, py);
    }
    // Subtle dressed-stone rim keeps footprints legible against busy ground without opaque debug outlines.
    ctx.strokeStyle = 'rgba(230,209,164,0.26)'; ctx.lineWidth = 2; ctx.strokeRect(x + 1.5, y + 1.5, Math.max(0, w - 3), Math.max(0, h - 3));
    if (recipe.obstacles.length > 0) {
      const picks = w >= 224 ? [0.28, 0.72] : [0.5];
      for (const ratio of picks) {
        const key = recipe.obstacles[Math.floor(hash2(Math.round(o.id) + Math.round(ratio * 100), Math.round(x + y), 43) * recipe.obstacles.length) % recipe.obstacles.length]!;
        if (this.safeDraw(gfx, ctx, key, x + w * ratio, y + h - 6, {})) this.stats.blockProps++;
      }
    }
    ctx.restore();
  }

  /** Neutral textured fallback for a missing tile only; never emits flat map-grid blocks in healthy builds. */
  private drawPrimitiveTile(ctx: Ctx2D, kind: 'ground' | 'block', x: number, y: number): void {
    ctx.fillStyle = kind === 'ground' ? '#1B292B' : '#202D2C'; ctx.fillRect(x, y, TILE, TILE);
    ctx.fillStyle = 'rgba(230,168,69,0.06)'; ctx.fillRect(x + 6, y + 6, TILE - 12, TILE - 12);
    ctx.strokeStyle = 'rgba(170,190,174,0.10)'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
  }

  private safeDraw(gfx: GraphicsSystem, ctx: Ctx2D, key: string, x: number, y: number, opts: { anchor?: 'foot' | 'center' | 'top-left'; scale?: number }): boolean {
    try {
      const res = gfx.drawQueryId(ctx, key, x, y, opts);
      if (res && res.drawn && !res.fallback) return true;
      this.stats.missingSprites++; return false;
    } catch { this.stats.failedDraws++; return false; }
  }
}
