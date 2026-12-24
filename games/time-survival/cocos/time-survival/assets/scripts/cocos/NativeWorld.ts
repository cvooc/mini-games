/** NativeWorld — renders a RunSnapshot into pooled Cocos nodes under BattleLayer/WorldRoot.
 * Every visible thing is a pooled Cocos node: themed ground tiles, decals, landscape scenery (atlas SpriteFrames),
 * heroes, enemies, pickups, chests; enemy projectiles/telegraphs are pooled Graphics. No DOM/Canvas2D drawing is involved. */
import { Color, Graphics, Label, Node, Sprite, UITransform, instantiate } from 'cc';
import { DEFAULT_VISUAL_REGISTRY } from '../graphics/registry';
import * as icons from '../graphics/icons';
import { NativeWeaponFxLayer } from '../graphics/fx/native-weapon-fx';
import { weaponSkinForHero } from '../app/viewModels';
import type { NativeAtlas } from './NativeAtlas';

export interface NativeWorldTemplates {
  root: Node;
  player: Node;
  enemy: Node;
  pickup: Node;
  chest: Node;
  projectile: Node;
  zone: Node;
  grid: Node;
  tile?: Node | null;
  groundLayer?: Node | null;
  decalLayer?: Node | null;
  sceneryLayer?: Node | null;
  guideLayer?: Node | null;
  guide?: Node | null;
}

interface SpriteSlot { node: Node; sprite: Sprite; ui: UITransform; key: string; size: number; flip: number; color: number }
interface ShapeSlot { node: Node; graphic: Graphics; ui: UITransform; key: string; owner: string; radius: number }
interface AnySlot { node: Node; sprite: Sprite | null; graphic: Graphics | null; ui: UITransform | null; key: string; size: number; flip: number; color: number; owner: string; radius: number }
interface GroundRecipe { themeId: string; grounds: string[]; decals: string[]; obstacles: string[]; decor: string[]; landmarks: string[] }
interface GuideSlot { node: Node; label: Label | null; marker: Node | null; markerGraphic: Graphics | null; background: Graphics | null }

const WHITE = new Color(255, 255, 255, 255);
const HIT_TINT = new Color(255, 196, 170, 255);
const PLAYER_SHOT = new Color(255, 224, 138, 255);
const ENEMY_SHOT = new Color(255, 106, 90, 255);
const ZONE_FILL = new Color(255, 170, 80, 48);
const ZONE_LINE = new Color(255, 196, 120, 150);
const TILE = 64;
const DECAL_CHANCE = 0.105;
const DECOR_CHANCE = 0.035;

/** Landmark / world-object sprites per map-object type. Only destructible-active objects are shown. */
const OBJECT_SCENES: Record<string, string[]> = {
  MO01: ['world_mo01_scene_lit'],
  MO02: ['world_mo02_scene_float'],
  MO03: ['world_mo03_scene_bell'],
  MO04: ['world_mo04_scene'],
};

function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul((x | 0) ^ 0x9e3779b9, 374761393) + Math.imul((y | 0) ^ 0x85ebca6b, 668265263) + Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

function valueNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x); const iy = Math.floor(y); const fx = x - ix; const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx); const v = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed); const b = hash2(ix + 1, iy, seed); const c = hash2(ix, iy + 1, seed); const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function strHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

function safeGet<T>(node: Node, type: any): T | null {
  try { return node.getComponent(type) as T | null; } catch (_e) { return null; }
}

export class NativeWorld {
  private tpl: NativeWorldTemplates;
  private atlas: NativeAtlas | null;
  private enemyPool: AnySlot[] = [];
  private pickupPool: AnySlot[] = [];
  private chestPool: AnySlot[] = [];
  private projectilePool: AnySlot[] = [];
  private zonePool: AnySlot[] = [];
  private groundPool: AnySlot[] = [];
  private decalPool: AnySlot[] = [];
  private sceneryPool: AnySlot[] = [];
  private guidePool: GuideSlot[] = [];
  private playerNode: Node;
  private playerSprite: Sprite | null = null;
  private playerKey = '';
  private playerSize = 0;
  private playerFlip = 0;
  private grid: Graphics | null = null;
  private lastGridKey = '';
  private lastGroundKey = '';
  private viewW = 720;
  private viewH = 1280;
  private recipes = new Map<string, GroundRecipe>();
  private visible = false;
  private weaponFx: NativeWeaponFxLayer | null = null;
  stats = { enemies: 0, pickups: 0, chests: 0, projectiles: 0, zones: 0, missing: 0, tiles: 0, decals: 0, scenery: 0, guides: 0 };
  get fxStats() { return this.weaponFx ? this.weaponFx.stats : null; }

  constructor(templates: NativeWorldTemplates, atlas: NativeAtlas | null) {
    this.tpl = templates;
    this.atlas = atlas;
    // Authored order has the themed backdrop layers after the gameplay templates. Keep
    // backgrounds at the bottom of WorldRoot so the player can never be buried by scenery.
    this.enforceZOrder();
    this.playerNode = templates.player;
    try { this.playerNode.active = false; } catch (_e) { /* */ }
    this.playerSprite = safeGet<Sprite>(templates.player, Sprite);
    this.grid = safeGet<Graphics>(templates.grid, Graphics);
    this.recipes = this.buildRecipes();
    try { this.weaponFx = new NativeWeaponFxLayer(templates.root); } catch (_e) { this.weaponFx = null; }
  }

  /** Ground layers always render below every template/pooled gameplay node. NativeWeaponFxLayer and the hit FX layer keep themselves at the top after each sync. */
  private enforceZOrder(): void {
    const root = this.tpl.root;
    try {
      const order: Array<Node | null | undefined> = [this.tpl.grid, this.tpl.groundLayer, this.tpl.decalLayer, this.tpl.sceneryLayer];
      let index = 0;
      for (const n of order) {
        if (!n || n.parent !== root) continue;
        n.setSiblingIndex(index);
        index += 1;
      }
      if (this.tpl.guideLayer && this.tpl.guideLayer.parent === root) this.tpl.guideLayer.setSiblingIndex(root.children.length - 1);
    } catch (_e) { /* Editor preview may have a partial tree. */ }
  }

  /** Logical viewport in design pixels (SHOW_ALL, centred at 0,0). Resizing invalidates the finite tile cache. */
  public setViewport(vp: { width: number; height: number }): void {
    const w = Math.max(1, Number(vp?.width) || 720);
    const h = Math.max(1, Number(vp?.height) || 1280);
    if (Math.abs(w - this.viewW) < 0.01 && Math.abs(h - this.viewH) < 0.01) return;
    this.viewW = w; this.viewH = h;
    const root = this.tpl.root;
    for (const n of [root, this.tpl.grid, this.tpl.groundLayer, this.tpl.decalLayer, this.tpl.sceneryLayer, this.tpl.guideLayer]) {
      const ui = n ? safeGet<UITransform>(n, UITransform) : null;
      if (ui) ui.setContentSize(w, h);
    }
    this.lastGroundKey = '';
    this.lastGridKey = '';
    this.stats.missing = 0;
  }

  public getViewBounds(): { width: number; height: number } { return { width: this.viewW, height: this.viewH }; }

  private buildRecipes(): Map<string, GroundRecipe> {
    const out = new Map<string, GroundRecipe>();
    if (!this.atlas || !this.atlas.ready) return out;
    const ids = this.atlas.queryIds();
    for (const q of ids) {
      const m = /^world_(m[0-9]+)_(.+)$/.exec(q);
      if (!m) continue;
      const theme = m[1]; const rest = m[2];
      let r = out.get(theme);
      if (!r) { r = { themeId: theme, grounds: [], decals: [], obstacles: [], decor: [], landmarks: [] }; out.set(theme, r); }
      if (rest.startsWith('ground_')) r.grounds.push(q);
      else if (rest.startsWith('decal_')) r.decals.push(q);
      else if (rest.startsWith('obstacle_')) r.obstacles.push(q);
      else if (rest.startsWith('decor_')) r.decor.push(q);
      else if (rest.startsWith('landmark_')) r.landmarks.push(q);
    }
    for (const r of out.values()) {
      r.grounds.sort(); r.decals.sort(); r.obstacles.sort(); r.decor.sort(); r.landmarks.sort();
    }
    return out;
  }

  private recipeFor(mapId?: string | null): GroundRecipe | null {
    if (this.recipes.size === 0) this.recipes = this.buildRecipes();
    const key = String(mapId || 'M01').toLowerCase();
    const hit = this.recipes.get(key) ?? this.recipes.get('m01');
    if (hit) return hit;
    const first = Array.from(this.recipes.values())[0];
    return first ?? null;
  }

  private frame(queryId: string | null | undefined) {
    if (!this.atlas || !this.atlas.ready) return null;
    return this.atlas.frame(queryId);
  }

  private acquire(pool: AnySlot[], template: Node, index: number, parent: Node): AnySlot {
    while (pool.length <= index) {
      const node = instantiate(template);
      node.active = false;
      node.parent = parent;
      pool.push({ node, sprite: safeGet<Sprite>(node, Sprite), graphic: safeGet<Graphics>(node, Graphics), ui: safeGet<UITransform>(node, UITransform), key: '', size: 0, flip: 0, color: 0, owner: '', radius: 0 });
    }
    return pool[index];
  }

  private hideFrom(pool: AnySlot[], from: number): void {
    for (let i = from; i < pool.length; i += 1) if (pool[i].node.active) pool[i].node.active = false;
  }

  private placeSprite(slot: AnySlot, queryId: string | null, x: number, y: number, size: number, flipX: boolean, tint: Color | null): boolean {
    const sf = this.frame(queryId);
    if (!sf || !slot.sprite) return false;
    if (slot.key !== queryId) { slot.sprite.spriteFrame = sf; slot.key = queryId ?? ''; slot.size = 0; }
    if (slot.size !== size) { if (slot.ui) slot.ui.setContentSize(size, size); slot.size = size; }
    const flip = flipX ? -1 : 1;
    if (slot.flip !== flip) { slot.node.setScale(flip, 1, 1); slot.flip = flip; }
    const wantColor = tint ? 1 : 0;
    if (slot.color !== wantColor) { slot.sprite.color = tint ?? WHITE; slot.color = wantColor; }
    slot.node.setPosition(x, y, 0);
    if (!slot.node.active) slot.node.active = true;
    return true;
  }

  private placeShape(slot: AnySlot, x: number, y: number, radius: number, owner: string, kind: 'projectile' | 'zone'): void {
    let g = slot.graphic;
    if (!g) { g = slot.node.addComponent(Graphics); slot.graphic = g; }
    const key = kind + '|' + owner + '|' + Math.round(radius);
    if (slot.key !== key) {
      slot.key = key;
      g.clear();
      if (kind === 'projectile') {
        const col = owner === 'player' ? PLAYER_SHOT : ENEMY_SHOT;
        g.fillColor = col;
        g.circle(0, 0, 8);
        g.fill();
        g.lineWidth = 2; g.strokeColor = new Color(16, 22, 28, 180); g.stroke();
      } else {
        g.fillColor = ZONE_FILL; g.circle(0, 0, 8); g.fill();
        g.lineWidth = 2; g.strokeColor = ZONE_LINE; g.circle(0, 0, 8); g.stroke();
      }
    }
    const scale = Math.max(0.4, Math.min(60, radius / 8));
    if (slot.radius !== scale) { slot.node.setScale(scale, scale, 1); slot.radius = scale; }
    slot.node.setPosition(x, y, 0);
    if (!slot.node.active) slot.node.active = true;
  }

  /** Hide everything (menus/loading/settlement). */
  hide(): void {
    this.visible = false;
    if (this.playerNode.active) this.playerNode.active = false;
    this.hideFrom(this.enemyPool, 0); this.hideFrom(this.pickupPool, 0); this.hideFrom(this.chestPool, 0);
    this.hideFrom(this.projectilePool, 0); this.hideFrom(this.zonePool, 0);
    this.hideFrom(this.groundPool, 0); this.hideFrom(this.decalPool, 0); this.hideFrom(this.sceneryPool, 0);
    this.hideGuideFrom(0);
    this.stats.enemies = 0; this.stats.pickups = 0; this.stats.chests = 0; this.stats.projectiles = 0; this.stats.zones = 0;
    this.stats.tiles = 0; this.stats.decals = 0; this.stats.scenery = 0;
    this.stats.guides = 0;
    if (this.grid) { this.grid.clear(); this.lastGridKey = ''; }
    this.lastGroundKey = '';
    if (this.weaponFx) this.weaponFx.hide();
  }

  sync(snap: any, visible: boolean, heroId?: string | null): void {
    if (!visible || !snap || !snap.player) { if (this.visible) this.hide(); return; }
    this.visible = true;
    const camX = Number(snap.cameraX) || 0;
    const camY = Number(snap.cameraY) || 0;
    const sx = (x: number): number => x - camX;
    const sy = (y: number): number => camY - y;
    this.drawTheme(snap, camX, camY);
    // player
    const p = snap.player;
    const hb = DEFAULT_VISUAL_REGISTRY.resolve(String(heroId ?? snap.heroId ?? 'C01'));
    const hq = hb ? hb.queryId : icons.iconQueryIdForHero(String(heroId ?? snap.heroId ?? 'C01'));
    const hs = hb ? hb.scale * 16 : 64;
    if (this.playerKey !== hq) {
      this.playerKey = hq ?? '';
      const sf = this.frame(hq);
      if (sf && this.playerSprite) this.playerSprite.spriteFrame = sf;
    }
    if (this.playerSize !== hs) { const ui = safeGet<UITransform>(this.playerNode, UITransform); if (ui) ui.setContentSize(hs, hs); this.playerSize = hs; }
    const hFlip = Number(p.facing?.x) < 0 ? -1 : 1;
    if (this.playerFlip !== hFlip) { this.playerNode.setScale(hFlip, 1, 1); this.playerFlip = hFlip; }
    const hyOff = hb && hb.anchor === 'foot' ? hs * 0.5 : 0;
    this.playerNode.setPosition(sx(Number(p.x) || 0), sy(Number(p.y) || 0) + hyOff, 0);
    if (!this.playerNode.active) this.playerNode.active = true;
    // enemies
    const enemies: any[] = Array.isArray(snap.enemies) ? snap.enemies : [];
    let used = 0; let missing = 0;
    for (let i = 0; i < enemies.length; i += 1) {
      const e = enemies[i];
      const b = DEFAULT_VISUAL_REGISTRY.resolve(String(e.typeId || ''));
      const q = b ? b.queryId : icons.iconQueryIdForEnemy(String(e.typeId || ''));
      const size = b ? b.scale * 16 : (e.category === 'boss' ? 128 : e.category === 'elite' ? 96 : 48);
      const slot = this.acquire(this.enemyPool, this.tpl.enemy, used, this.tpl.root);
      const anchorOff = b && b.anchor === 'foot' ? size * 0.5 : 0;
      const flash = Number(e.hitFlash) > 0 || e.hitFlash === true;
      const ok = this.placeSprite(slot, q, sx(Number(e.x) || 0), sy(Number(e.y) || 0) + anchorOff, size, Number(e.facing?.x) < 0, flash ? HIT_TINT : null);
      if (!ok) { missing += 1; if (slot.node.active) slot.node.active = false; continue; }
      used += 1;
    }
    this.hideFrom(this.enemyPool, used);
    this.stats.enemies = used;
    // pickups
    const pickups: any[] = Array.isArray(snap.pickups) ? snap.pickups : [];
    let pused = 0;
    for (let i = 0; i < pickups.length; i += 1) {
      const it = pickups[i];
      const b = DEFAULT_VISUAL_REGISTRY.resolve(String(it.typeId || ''));
      const q = b ? b.queryId : icons.iconQueryIdForItem(String(it.typeId || ''));
      const size = b ? b.scale * 16 : 32;
      const slot = this.acquire(this.pickupPool, this.tpl.pickup, pused, this.tpl.root);
      if (!this.placeSprite(slot, q, sx(Number(it.x) || 0), sy(Number(it.y) || 0), size, false, null)) continue;
      pused += 1;
    }
    this.hideFrom(this.pickupPool, pused); this.stats.pickups = pused;
    // chests
    const chests: any[] = Array.isArray(snap.chests) ? snap.chests : [];
    let cused = 0;
    for (let i = 0; i < chests.length; i += 1) {
      const ch = chests[i];
      if (ch.opened === true) continue;
      const b = DEFAULT_VISUAL_REGISTRY.resolveChest(String(ch.kind || 'CHEST01'), Boolean(ch.opened));
      const q = b ? b.queryId : icons.iconQueryIdForChest(String(ch.kind || 'CHEST01'), Boolean(ch.opened));
      const size = b ? b.scale * 16 : 48;
      const slot = this.acquire(this.chestPool, this.tpl.chest, cused, this.tpl.root);
      if (!this.placeSprite(slot, q, sx(Number(ch.x) || 0), sy(Number(ch.y) || 0) + size * 0.5, size, false, null)) continue;
      cused += 1;
    }
    this.hideFrom(this.chestPool, cused); this.stats.chests = cused;
    this.syncChestGuides(snap);
    // projectiles
    const projs: any[] = Array.isArray(snap.projectiles) ? snap.projectiles : [];
    let prUsed = 0;
    for (let i = 0; i < projs.length; i += 1) {
      const pr = projs[i];
      const owner = String(pr.owner || 'player');
      if (owner === 'player') continue; // player shots are drawn by NativeWeaponFxLayer
      const slot = this.acquire(this.projectilePool, this.tpl.projectile, prUsed, this.tpl.root);
      this.placeShape(slot, sx(Number(pr.x) || 0), sy(Number(pr.y) || 0), Math.max(4, Number(pr.radius) || 6), owner, 'projectile');
      prUsed += 1;
    }
    this.hideFrom(this.projectilePool, prUsed); this.stats.projectiles = prUsed;
    // zones / telegraphs
    const zones: any[] = Array.isArray(snap.zones) ? snap.zones : [];
    let zUsed = 0;
    for (let i = 0; i < zones.length; i += 1) {
      const z = zones[i];
      if (!z || z.instant === true) continue;
      const owner = String(z.owner || 'enemy');
      if (owner === 'player') continue; // player arcs/telegraphs are drawn by NativeWeaponFxLayer
      const r = Math.max(8, Number(z.radius) || Number(z.width) || 16);
      const slot = this.acquire(this.zonePool, this.tpl.zone, zUsed, this.tpl.root);
      this.placeShape(slot, sx(Number(z.x) || 0), sy(Number(z.y) || 0), r, owner, 'zone');
      zUsed += 1;
    }
    this.hideFrom(this.zonePool, zUsed); this.stats.zones = zUsed;
    this.stats.missing = missing;
    if (this.weaponFx) this.weaponFx.sync(snap, this.atlas, { skinFor: (id) => weaponSkinForHero(id, snap.heroId) });
  }

  // ------------------------------------------------------------------ chest guidance markers (all unopened chests)
  private hideGuideFrom(from: number): void {
    for (let i = from; i < this.guidePool.length; i += 1) if (this.guidePool[i].node.active) this.guidePool[i].node.active = false;
  }

  private acquireGuide(index: number): GuideSlot | null {
    const template = this.tpl.guide; const layer = this.tpl.guideLayer;
    if (!template || !layer) return null;
    while (this.guidePool.length <= index) {
      const node = instantiate(template); node.active = false; node.parent = layer;
      const marker = node.getChildByName('Marker') ?? null;
      const background = safeGet<Graphics>(node, Graphics);
      if (background) {
        background.clear();
        background.fillColor = new Color(8, 12, 16, 214);
        background.roundRect(-95, -22, 190, 44, 14); background.fill();
        background.lineWidth = 2; background.strokeColor = new Color(255, 196, 120, 140);
        background.roundRect(-95, -22, 190, 44, 14); background.stroke();
      }
      let markerGraphic: Graphics | null = null;
      if (marker) {
        markerGraphic = safeGet<Graphics>(marker, Graphics) ?? marker.addComponent(Graphics);
        markerGraphic.clear(); markerGraphic.fillColor = new Color(255, 210, 120, 255);
        markerGraphic.moveTo(10, 0); markerGraphic.lineTo(-7, -7); markerGraphic.lineTo(-7, 7); markerGraphic.close(); markerGraphic.fill();
      }
      this.guidePool.push({ node, label: safeGet<Label>(node.getChildByName('Label') ?? node, Label), marker, markerGraphic, background });
    }
    return this.guidePool[index];
  }

  /** Shows every snapshot.chestGuides entry: an above-chest distance pill on screen and an edge arrow off screen. */
  private syncChestGuides(snap: any): void {
    const guides: any[] = Array.isArray(snap?.chestGuides) ? snap.chestGuides : [];
    if (!this.tpl.guide || !this.tpl.guideLayer) { this.hideGuideFrom(0); this.stats.guides = 0; return; }
    const views: any[] = Array.isArray(snap?.chestViews) ? snap.chestViews : (Array.isArray(snap?.chests) ? snap.chests : []);
    const kindById = new Map<string, string>();
    for (const v of views) {
      if (!v) continue;
      const k = String(v.kind ?? '');
      if (v.chestId !== undefined) kindById.set(String(v.chestId), k);
      if (v.id !== undefined) kindById.set(String(v.id), k);
      if (v.chestId !== undefined) kindById.set(String(v.chestId), k);
    }
    let used = 0;
    for (let i = 0; i < guides.length; i += 1) {
      const gd = guides[i]; if (!gd) continue;
      const onScreen = gd.onScreen === true;
      let px = Number(onScreen ? gd.screenX : gd.edgeX);
      let py = Number(onScreen ? gd.screenY : gd.edgeY);
      if (!Number.isFinite(px) || !Number.isFinite(py)) { px = Number(gd.screenX); py = Number(gd.screenY); }
      if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
      const slot = this.acquireGuide(used); if (!slot) continue;
      let nx = px - this.viewW / 2; let ny = this.viewH / 2 - py;
      if (onScreen) ny += 54; // distance pill floats above the chest
      const maxX = Math.max(0, this.viewW / 2 - 105); const maxY = Math.max(0, this.viewH / 2 - 60);
      nx = Math.max(-maxX, Math.min(maxX, nx)); ny = Math.max(-maxY, Math.min(maxY, ny));
      slot.node.setPosition(nx, ny, 0);
      const rawDist = Number(gd.distance);
      const dist = Number.isFinite(rawDist) ? Math.max(0, rawDist) : Math.hypot(Number(gd.dx) || 0, Number(gd.dy) || 0);
      const kind = String(gd.kind ?? kindById.get(String(gd.chestId ?? gd.id ?? '')) ?? '');
      const title = kind === 'CHEST02' ? '进化宝箱' : '宝箱';
      if (slot.label) {
        slot.label.string = title + ' ' + Math.round(dist) + 'm';
        const ln = slot.label.node;
        ln.setPosition(onScreen ? 0 : 14, 0, 0);
      }
      if (slot.marker) {
        slot.marker.active = !onScreen;
        if (!onScreen) slot.marker.angle = Math.atan2(ny, nx) * 180 / Math.PI;
      }
      if (!slot.node.active) slot.node.active = true;
      used += 1;
    }
    this.hideGuideFrom(used);
    this.stats.guides = used;
  }

  // ------------------------------------------------------------------ themed world presentation
  private drawTheme(snap: any, camX: number, camY: number): void {
    const recipe = this.recipeFor(snap?.mapId);
    if (!recipe || !this.tpl.tile || !this.tpl.groundLayer || !this.tpl.decalLayer || !this.tpl.sceneryLayer || recipe.grounds.length === 0) {
      this.hideFrom(this.groundPool, 0); this.hideFrom(this.decalPool, 0); this.hideFrom(this.sceneryPool, 0);
      this.stats.tiles = 0; this.stats.decals = 0; this.stats.scenery = 0; this.lastGroundKey = '';
      this.drawGroundFallback(camX, camY);
      return;
    }
    if (this.grid) { this.grid.clear(); this.lastGridKey = ''; }
    const key = recipe.themeId + '|' + camX.toFixed(2) + '|' + camY.toFixed(2);
    if (key !== this.lastGroundKey) {
      this.lastGroundKey = key;
      this.drawGroundTiles(recipe, camX, camY);
    }
    this.drawDecals(recipe, camX, camY);
    this.drawScenery(snap, recipe, camX, camY);
  }

  private drawGroundTiles(recipe: GroundRecipe, camX: number, camY: number): void {
    const tile = this.tpl.tile; const layer = this.tpl.groundLayer;
    if (!tile || !layer) return;
    const hw = this.viewW / 2; const hh = this.viewH / 2;
    const x0 = Math.floor((camX - hw) / TILE) - 1;
    const x1 = Math.floor((camX + hw) / TILE) + 1;
    const y0 = Math.floor((camY - hh) / TILE) - 1;
    const y1 = Math.floor((camY + hh) / TILE) + 1;
    const grounds = recipe.grounds;
    const grass = grounds.find((q) => q.indexOf('_ground_grass') >= 0) ?? null;
    let idx = 0;
    for (let ty = y0; ty <= y1; ty += 1) {
      for (let tx = x0; tx <= x1; tx += 1) {
        let q = grounds[0];
        if (grounds.length > 1) {
          const n = valueNoise(tx * 0.17, ty * 0.17, 53);
          if (grass) q = n > 0.56 ? (grounds.find((g) => g !== grass) ?? grounds[1]) : grass;
          else q = n > 0.56 ? grounds[1] : grounds[0];
        }
        const slot = this.acquire(this.groundPool, tile, idx, layer);
        const ok = this.placeSprite(slot, q, tx * TILE + TILE * 0.5 - camX, camY - (ty * TILE + TILE * 0.5), TILE, false, null);
        if (ok) idx += 1;
        else if (slot.node.active) slot.node.active = false;
      }
    }
    this.hideFrom(this.groundPool, idx);
    this.stats.tiles = idx;
  }

  private drawDecals(recipe: GroundRecipe, camX: number, camY: number): void {
    const tile = this.tpl.tile; const layer = this.tpl.decalLayer;
    if (!tile || !layer || recipe.decals.length === 0) { this.hideFrom(this.decalPool, 0); this.stats.decals = 0; return; }
    const hw = this.viewW / 2; const hh = this.viewH / 2;
    const x0 = Math.floor((camX - hw) / TILE) - 1;
    const x1 = Math.floor((camX + hw) / TILE) + 1;
    const y0 = Math.floor((camY - hh) / TILE) - 1;
    const y1 = Math.floor((camY + hh) / TILE) + 1;
    let idx = 0;
    for (let ty = y0; ty <= y1; ty += 1) {
      for (let tx = x0; tx <= x1; tx += 1) {
        const h = hash2(tx, ty, 17);
        if (h >= DECAL_CHANCE) continue;
        const pick = Math.min(recipe.decals.length - 1, Math.floor(hash2(tx, ty, 131) * recipe.decals.length));
        const q = recipe.decals[pick];
        const jx = (hash2(tx, ty, 23) - 0.5) * 20;
        const jy = (hash2(tx, ty, 29) - 0.5) * 20;
        const slot = this.acquire(this.decalPool, tile, idx, layer);
        const ok = this.placeSprite(slot, q, tx * TILE + TILE * 0.5 - camX + jx, camY - (ty * TILE + TILE * 0.5) + jy, TILE, false, null);
        if (ok) idx += 1;
        else if (slot.node.active) slot.node.active = false;
      }
    }
    this.hideFrom(this.decalPool, idx);
    this.stats.decals = idx;
  }

  private placeScenery(slot: AnySlot, q: string, x: number, y: number): boolean {
    const b = DEFAULT_VISUAL_REGISTRY.resolve(q);
    const size = b ? b.scale * 16 : TILE;
    let cy = y;
    if (b && b.anchor === 'foot') cy += size * 0.5;
    else if (b && b.anchor === 'top-left') cy -= size * 0.5;
    return this.placeSprite(slot, q, x, cy, size, false, null);
  }

  private drawScenery(snap: any, recipe: GroundRecipe, camX: number, camY: number): void {
    const tile = this.tpl.tile; const layer = this.tpl.sceneryLayer;
    if (!tile || !layer) { this.stats.scenery = 0; return; }
    const obstacles: any[] = Array.isArray(snap.obstacles) ? snap.obstacles : [];
    let idx = 0;
    for (let i = 0; i < obstacles.length; i += 1) {
      const o = obstacles[i];
      if (!o || o.active === false || o.destroyed === true) continue;
      if (o.hp !== undefined && Number(o.hp) <= 0) continue;
      const typeId = String(o.typeId || '');
      const wx = Number(o.x) || 0; const wy = Number(o.y) || 0;
      if (Math.abs(wx - camX) > this.viewW / 2 + 120 || Math.abs(wy - camY) > this.viewH / 2 + 120) continue;
      const px = wx - camX; const py = camY - wy;
      if (typeId === 'obstacle') {
        if (recipe.obstacles.length === 0) continue;
        const pick = strHash(String(o.id ?? '') + '|' + wx + '|' + wy) % recipe.obstacles.length;
        const slot = this.acquire(this.sceneryPool, tile, idx, layer);
        if (this.placeScenery(slot, recipe.obstacles[pick], px, py)) idx += 1;
        else if (slot.node.active) slot.node.active = false;
        continue;
      }
      const sceneKeys = OBJECT_SCENES[typeId];
      if (!sceneKeys) continue;
      for (let k = 0; k < sceneKeys.length; k += 1) {
        const slot = this.acquire(this.sceneryPool, tile, idx, layer);
        if (this.placeScenery(slot, sceneKeys[k], px, py)) idx += 1;
        else if (slot.node.active) slot.node.active = false;
      }
    }
    // Low-density ground decor (grave flowers, streamers...) for themes that own small decor sprites.
    if (recipe.decor.length > 0) {
      const seed = recipe.themeId === 'm02' ? 77 : 79;
      const hw = this.viewW / 2; const hh = this.viewH / 2;
      const x0 = Math.floor((camX - hw) / TILE) - 1;
      const x1 = Math.floor((camX + hw) / TILE) + 1;
      const y0 = Math.floor((camY - hh) / TILE) - 1;
      const y1 = Math.floor((camY + hh) / TILE) + 1;
      for (let ty = y0; ty <= y1; ty += 1) {
        for (let tx = x0; tx <= x1; tx += 1) {
          if (hash2(tx, ty, seed) >= DECOR_CHANCE) continue;
          const pick = Math.min(recipe.decor.length - 1, Math.floor(hash2(tx, ty, 211) * recipe.decor.length));
          const jx = (hash2(tx, ty, 73) - 0.5) * 24;
          const jy = (hash2(tx, ty, 79) - 0.5) * 24;
          const slot = this.acquire(this.sceneryPool, tile, idx, layer);
          if (this.placeScenery(slot, recipe.decor[pick], tx * TILE + TILE * 0.5 - camX + jx, camY - (ty * TILE + TILE * 0.5) + jy)) idx += 1;
          else if (slot.node.active) slot.node.active = false;
        }
      }
    }
    this.hideFrom(this.sceneryPool, idx);
    this.stats.scenery = idx;
  }

  /** Fallback only when no themed ground frames exist: procedural grid so camera movement reads clearly. */
  private drawGroundFallback(camX: number, camY: number): void {
    const g = this.grid; if (!g) return;
    const step = 160;
    const ox = ((camX % step) + step) % step;
    const oy = ((camY % step) + step) % step;
    const key = Math.round(ox) + ':' + Math.round(oy) + ':' + Math.round(this.viewW) + ':' + Math.round(this.viewH);
    if (key === this.lastGridKey) return;
    this.lastGridKey = key;
    g.clear();
    g.lineWidth = 2;
    g.strokeColor = new Color(70, 98, 124, 205);
    const hw = this.viewW / 2; const hh = this.viewH / 2;
    for (let x = -hw - step + ox; x <= hw + step; x += step) { g.moveTo(x, -hh); g.lineTo(x, hh); }
    for (let y = -hh - step + oy; y <= hh + step; y += step) { g.moveTo(-hw, y); g.lineTo(hw, y); }
    g.stroke();
  }
}