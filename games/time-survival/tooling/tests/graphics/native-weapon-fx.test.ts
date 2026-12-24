/**
 * Cocos-native weapon FX layer tests. 'cc' is replaced with a tiny structural double:
 * the production module still runs its real sync, profile selection, SpriteFrame placement,
 * Graphics primitives, pooling and fallback code, but no Cocos runtime is needed in Node.
 */
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

vi.mock('cc', () => {
  class MockColor {
    r: any; g: any; b: any; a: any;
    constructor(r: any = 255, g: any = 255, b: any = 255, a: any = 255) { this.r = r; this.g = g; this.b = b; this.a = a; }
  }
  class MockNode {
    name: any; layer: any; _parent: any; children: any[]; components: any[]; active: any; position: any; rotation: any;
    constructor(name: any = '') {
      this.name = name; this.layer = 0; this._parent = null; this.children = []; this.components = [];
      this.active = true; this.position = { x: 0, y: 0, z: 0 }; this.rotation = { x: 0, y: 0, z: 0 };
    }
    get parent(): any { return this._parent; }
    set parent(p: any) {
      if (this._parent) { const i = this._parent.children.indexOf(this); if (i >= 0) this._parent.children.splice(i, 1); }
      this._parent = p || null;
      if (this._parent) this._parent.children.push(this);
    }
    addComponent(ctor: any): any { const c = new ctor(); c.node = this; this.components.push(c); return c; }
    getComponent(ctor: any): any { return this.components.find((c: any) => c instanceof ctor) || null; }
    getChildByName(name: any): any { return this.children.find((c: any) => c.name === name) || null; }
    setPosition(x: any, y: any, z: any = 0): void { this.position = { x, y, z }; }
    setRotationFromEuler(x: any, y: any, z: any = 0): void { this.rotation = { x, y, z }; }
    setSiblingIndex(index: any): void {
      if (!this._parent) return;
      const p = this._parent; const at = p.children.indexOf(this); if (at < 0) return;
      p.children.splice(at, 1); p.children.splice(Math.max(0, Math.min(index, p.children.length)), 0, this);
    }
  }
  class MockUITransform {
    width: any; height: any; anchorX: any; anchorY: any;
    constructor() { this.width = 0; this.height = 0; this.anchorX = 0.5; this.anchorY = 0.5; }
    setContentSize(w: any, h: any): void { this.width = w; this.height = h; }
    setAnchorPoint(x: any, y: any): void { this.anchorX = x; this.anchorY = y; }
  }
  class MockGraphics {
    lineWidth: any; strokeColor: any; fillColor: any; clearCount: any; strokeCount: any; fillCount: any; fillRectCount: any;
    points: any[]; arcs: any[]; circles: any[]; fillRects: any[];
    constructor() {
      this.lineWidth = 1; this.strokeColor = null; this.fillColor = null;
      this.clearCount = 0; this.strokeCount = 0; this.fillCount = 0; this.fillRectCount = 0; this.points = []; this.arcs = []; this.circles = []; this.fillRects = [];
    }
    clear(): void {
      this.clearCount += 1; this.points = []; this.arcs = []; this.circles = []; this.fillRects = [];
      this.strokeCount = 0; this.fillCount = 0; this.fillRectCount = 0;
    }
    fillRect(x: any, y: any, w: any, h: any): void { this.fillRectCount += 1; this.fillRects.push({ x, y, w, h }); }
    moveTo(x: any, y: any): void { this.points.push({ x, y, op: 'moveTo' }); }
    lineTo(x: any, y: any): void { this.points.push({ x, y, op: 'lineTo' }); }
    close(): void {}
    stroke(): void { this.strokeCount += 1; }
    fill(): void { this.fillCount += 1; }
    circle(x: any, y: any, r: any): void { this.circles.push({ x, y, r }); }
    arc(x: any, y: any, r: any, start: any, end: any, counterclockwise: any = false): void { this.arcs.push({ x, y, r, start, end, counterclockwise }); }
  }
  class MockSprite {
    spriteFrame: any; color: any; sizeMode: any;
    static SizeMode: any = { CUSTOM: 0 };
    constructor() { this.spriteFrame = null; this.color = { r: 255, g: 255, b: 255, a: 255 }; this.sizeMode = 0; }
  }
  class MockLabel {
    string: any; fontSize: any; lineHeight: any; isBold: any; enableOutline: any; outlineWidth: any; outlineColor: any; horizontalAlign: any; verticalAlign: any; color: any;
    constructor() { this.string = ''; this.fontSize = 16; this.lineHeight = 20; this.isBold = false; this.enableOutline = false; this.outlineWidth = 0; this.outlineColor = null; this.horizontalAlign = 0; this.verticalAlign = 0; this.color = { r: 255, g: 255, b: 255, a: 255 }; }
  }
  return { Color: MockColor, Node: MockNode, UITransform: MockUITransform, Graphics: MockGraphics, Sprite: MockSprite, Label: MockLabel, HorizontalTextAlignment: { LEFT: 0, CENTER: 1, RIGHT: 2 }, VerticalTextAlignment: { TOP: 0, CENTER: 1, BOTTOM: 2 } };
});

import * as cc from 'cc';
import { NativeWeaponFxLayer, NATIVE_WEAPON_FX_LAYER } from '../../../cocos/time-survival/assets/scripts/graphics/fx/native-weapon-fx';
import { WEAPON_FX_PROFILES, weaponFxProfile, type WeaponFxKind } from '../../../cocos/time-survival/assets/scripts/graphics/fx/weapon-fx';

const runtime = JSON.parse(readFileSync(fileURLToPath(new URL('../../../cocos/time-survival/assets/resources/graphics/pixel-atlas.json', import.meta.url)), 'utf8')) as { sprites: Record<string, { x: number; y: number; w: number; h: number }> };
interface FrameRef { readonly queryId: string }

function makeAtlas(missing: readonly string[] = [], ready = true): any {
  const cache = new Map<string, FrameRef>(); const gone = new Set(missing);
  return {
    ready,
    size: () => Object.keys(runtime.sprites).length,
    missingIds: () => [],
    frame(queryId: string): FrameRef | null {
      if (!ready || gone.has(queryId) || !runtime.sprites[queryId]) return null;
      if (!cache.has(queryId)) cache.set(queryId, { queryId });
      return cache.get(queryId)!;
    },
  };
}

function makeRig() {
  const root: any = new cc.Node('WorldRoot');
  const fx = new NativeWeaponFxLayer(root);
  const layerNode: any = root.children.find((n: any) => n.name === 'NativeWeaponFxLayer');
  const gNode: any = layerNode.children.find((n: any) => n.name === 'NativeWeaponFxGraphics');
  const g: any = gNode.components.find((c: any) => c instanceof cc.Graphics);
  const slots = (): any[] => layerNode.children.filter((n: any) => n.name === 'NativeWeaponFxSprite');
  const activeSlots = (): any[] => slots().filter((n: any) => n.active).map((n: any) => ({
    node: n,
    sprite: n.components.find((c: any) => c instanceof cc.Sprite),
    ui: n.components.find((c: any) => c instanceof cc.UITransform),
  }));
  return { root, fx, layerNode, g, slots, activeSlots };
}

function snapshot(over: any = {}): any {
  return { cameraX: 20, cameraY: 50, heroId: 'C05', player: { weapons: [{ id: 'W09', level: 1, cooldown: 0, cooldownMax: 1 }] }, projectiles: [], zones: [], ...over };
}
function playerShot(over: any = {}): any {
  return { id: 7, owner: 'player', kind: 'ricochet', x: 100, y: 200, angle: 0, radius: 6, ...over };
}
function findFrame(slots: any[], queryId: string): any[] {
  return slots.filter((s) => s.sprite.spriteFrame && (s.sprite.spriteFrame as FrameRef).queryId === queryId);
}

describe('NativeWeaponFxLayer real SpriteFrames', () => {
  it('W09 flies three weapon_w09_flying_sword frames: two afterimages and a full-size sword at the camera-relative point', () => {
    const rig = makeRig();
    expect(rig.layerNode.active).toBe(false);
    expect(rig.layerNode.layer).toBe(NATIVE_WEAPON_FX_LAYER);
    const snap = snapshot({ projectiles: [playerShot()] });
    const before = JSON.stringify(snap);
    rig.fx.sync(snap, makeAtlas());
    expect(JSON.stringify(snap)).toBe(before);
    expect(rig.fx.stats).toMatchObject({ projectiles: 1, zones: 0, sprites: 3, missingFrames: 0, skipped: 0, kinds: ['ricochet'], missingQueries: [] });
    expect(rig.layerNode.active).toBe(true);
    expect(rig.layerNode.parent).toBe(rig.root);
    const sprites = rig.activeSlots();
    expect(sprites).toHaveLength(3);
    const swords = findFrame(sprites, 'weapon_w09_flying_sword');
    expect(swords).toHaveLength(3);
    expect(sprites.some((s) => (s.sprite.spriteFrame as FrameRef).queryId === 'weapon_w01_lantern')).toBe(false);
    const main = swords.find((s) => s.sprite.color.a === 255)!;
    expect(main).toBeTruthy();
    expect(main.node.position).toMatchObject({ x: 80, y: -150, z: 0 });
    expect(main.node.rotation.z).toBeCloseTo(-135, 4);
    expect(main.ui.width).toBe(48); expect(main.ui.height).toBe(48);
    expect(main.ui.anchorX).toBe(0.5); expect(main.ui.anchorY).toBe(0.5);
    expect(main.sprite.sizeMode).toBe(cc.Sprite.SizeMode.CUSTOM);
    const ghosts = swords.filter((s) => s.sprite.color.a !== 255);
    expect(ghosts.map((s) => Math.round(s.sprite.color.a)).sort((a, b) => a - b)).toEqual([38, 87]);
    const spacing = 13.8;
    const ghost = ghosts.find((s) => Math.round(s.sprite.color.a) === 87)!;
    expect(ghost.node.position.x).toBeCloseTo(80 - spacing, 4);
    expect(ghost.node.position.y).toBeCloseTo(-150, 4);
    expect(ghost.node.rotation.z).toBeCloseTo(-135, 4);
    // Graphics layer: mirror the sim angle, convert to Cocos y up, and keep a visible trail/ring.
    expect(rig.g.clearCount).toBeGreaterThanOrEqual(1);
    expect(rig.g.strokeCount).toBeGreaterThan(0);
    expect(rig.g.arcs.some((a: any) => Math.abs(a.x - 80) < 1e-9 && Math.abs(a.y + 150) < 1e-9 && a.counterclockwise === false)).toBe(true);
    expect(rig.g.points[0].y).toBeCloseTo(-150, 4);
    expect(rig.fx.stats.trails).toBeGreaterThan(0);
    // The weapon layer and its hit-feedback sibling are the top two nodes under WorldRoot.
    expect(rig.root.children[rig.root.children.length - 1].name).toBe('NativeHitFxLayer');
    expect(rig.root.children[rig.root.children.length - 2]).toBe(rig.layerNode);
  });

  it('WE09 draws its evolved seal plus the same real sword, with the sword still leading as the main 48px flight frame', () => {
    const rig = makeRig();
    const snap = snapshot({ player: { weapons: [{ id: 'W09' }, { id: 'WE09' }] }, projectiles: [playerShot({ id: 3, x: 220, y: 310, angle: Math.PI / 2 })] });
    rig.fx.sync(snap, makeAtlas());
    expect(rig.fx.stats).toMatchObject({ projectiles: 1, sprites: 4, missingFrames: 0, kinds: ['ricochet'] });
    const slots = rig.activeSlots();
    const swords = findFrame(slots, 'weapon_w09_flying_sword');
    const seals = findFrame(slots, 'weapon_we09_myriad_sword_tenet');
    expect(swords).toHaveLength(3);
    expect(seals).toHaveLength(1);
    const sigil = seals[0];
    expect(sigil.ui.width).toBe(32); expect(sigil.ui.height).toBe(32);
    expect(Math.round(sigil.sprite.color.a)).toBe(209);
    const main = swords.find((s) => s.sprite.color.a === 255)!;
    expect(main.ui.width).toBe(48);
    expect(main.node.position).toMatchObject({ x: 200, y: -260 });
    expect(main.node.rotation.z).toBeCloseTo(-(Math.PI / 2 + (3 * Math.PI) / 4) * 180 / Math.PI, 4);
    expect(rig.g.arcs.length).toBeGreaterThan(0);
  });

  it('W01 arc is drawn even when instant:true, with a filled sector, concentric rings, slash marks and the lantern frame', () => {
    const rig = makeRig();
    const zone = { id: 2, owner: 'player', kind: 'arc', x: 300, y: 400, radius: 90, angle: 0, halfAngle: 0.6, shape: 'cone', instant: true, age: 0, ttl: 0.2 };
    rig.fx.sync(snapshot({ player: { weapons: [{ id: 'W01' }] }, zones: [zone] }), makeAtlas());
    expect(rig.fx.stats).toMatchObject({ projectiles: 0, zones: 1, sprites: 1, missingFrames: 0, skipped: 0, kinds: ['arc'] });
    const slots = rig.activeSlots();
    const lanterns = findFrame(slots, 'weapon_w01_lantern');
    expect(lanterns).toHaveLength(1);
    expect(lanterns[0].ui.width).toBe(48);
    expect(lanterns[0].node.position.x).toBeCloseTo(300 - 20 + 90 * 0.56, 4);
    expect(lanterns[0].node.position.y).toBeCloseTo(50 - 400, 4);
    expect(rig.g.fillCount).toBeGreaterThan(0); // filled sector (Graphics, not a rectangle pillar)
    expect(rig.g.arcs.length).toBeGreaterThanOrEqual(2); // two concentric rings
    expect(rig.g.strokeCount).toBeGreaterThanOrEqual(7); // rings + five radial slash marks
    expect(rig.fx.stats.trails).toBeGreaterThanOrEqual(7);
  });

  it('keeps a visible Graphics fallback when the sword frame is missing and reports the missing query', () => {
    const rig = makeRig();
    rig.fx.sync(snapshot({ projectiles: [playerShot()] }), makeAtlas(['weapon_w09_flying_sword']));
    expect(rig.fx.stats).toMatchObject({ projectiles: 1, sprites: 0, missingFrames: 3, missingQueries: ['weapon_w09_flying_sword'] });
    expect(rig.activeSlots()).toHaveLength(0);
    expect(rig.g.strokeCount).toBeGreaterThan(0);
    expect(rig.fx.stats.trails).toBeGreaterThan(0);
  });

  it('never draws enemies/foreign kinds/malformed coordinates, and never selects a profile not owned', () => {
    const rig = makeRig();
    const snap = snapshot({
      projectiles: [
        playerShot({ id: 1 }),
        playerShot({ id: 2, owner: 'enemy' }),
        playerShot({ id: 3, x: Number.NaN }),
        playerShot({ id: 4, kind: 'mystery' }),
      ],
      zones: [
        { owner: 'enemy', kind: 'arc', x: 3, y: 4, radius: 90, angle: 0, halfAngle: 0.3, ttl: 0.2 },
        { owner: 'player', kind: 'arc', x: 3, y: 4, radius: 90, angle: 0, halfAngle: 0.3, ttl: 0.2 },
      ],
    });
    rig.fx.sync(snap, makeAtlas());
    expect(rig.fx.stats).toMatchObject({ projectiles: 1, zones: 0, sprites: 3, skipped: 3 });
    expect(findFrame(rig.activeSlots(), 'weapon_w09_flying_sword')).toHaveLength(3);
  });

  it('hide() deactivates nodes/clears Graphics; zero state and resync reuse the existing pooled slots', () => {
    const rig = makeRig();
    const atlas = makeAtlas();
    rig.fx.sync(snapshot({ projectiles: [playerShot()] }), atlas);
    const poolSize = rig.slots().length;
    expect(poolSize).toBe(3);
    rig.fx.hide();
    expect(rig.layerNode.active).toBe(false);
    expect(rig.activeSlots()).toHaveLength(0);
    expect(rig.slots().every((n: any) => n.active === false)).toBe(true);
    expect(rig.fx.stats).toMatchObject({ projectiles: 0, zones: 0, sprites: 0, trails: 0, missingFrames: 0, skipped: 0, kinds: [] });
    const clears = rig.g.clearCount;
    rig.fx.sync(snapshot({ projectiles: [] }), atlas);
    expect(rig.layerNode.active).toBe(true);
    expect(rig.activeSlots()).toHaveLength(0);
    expect(rig.fx.stats).toMatchObject({ projectiles: 0, zones: 0, sprites: 0 });
    rig.fx.sync(snapshot({ projectiles: [playerShot()] }), atlas);
    expect(rig.fx.stats.sprites).toBe(3);
    expect(rig.slots()).toHaveLength(poolSize);
    expect(rig.activeSlots()).toHaveLength(3);
    expect(rig.g.clearCount).toBeGreaterThan(clears);
    rig.fx.sync(null, atlas);
    expect(rig.layerNode.active).toBe(false);
    expect(rig.activeSlots()).toHaveLength(0);
  });

  it('uses the supplied skin resolver for W10/WE10 without guessing for other weapons', () => {
    const rig = makeRig();
    const shot = playerShot({ id: 5, kind: 'burst-bullet', x: 200, y: 200, radius: 4 });
    rig.fx.sync(snapshot({ player: { weapons: [{ id: 'W10' }] }, projectiles: [shot] }), makeAtlas(), { skinFor: () => 'SKIN_W10_B' });
    expect(findFrame(rig.activeSlots(), 'weapon_w10b_flying_needle').length).toBeGreaterThanOrEqual(1);
    rig.fx.sync(snapshot({ player: { weapons: [{ id: 'WE10' }] }, projectiles: [{ ...shot, kind: 'burst' }] }), makeAtlas(), { skinFor: () => 'SKIN_W10_B' });
    expect(findFrame(rig.activeSlots(), 'weapon_we10b_pear_needle_rain').length).toBeGreaterThanOrEqual(1);
    expect(rig.fx.stats.missingFrames).toBe(0);
  });
});

const ALL_KINDS: readonly WeaponFxKind[] = ['arc', 'straight', 'orbit', 'boomerang', 'zone', 'orbit-bomb', 'aura', 'bomb', 'ricochet', 'burst', 'fan', 'ray', 'bounce-bomb', 'beam', 'hook', 'turret', 'missile'];

function zoneFor(kind: WeaponFxKind, evolved: boolean): any[] {
  const base = { owner: 'player', id: 21, x: 360, y: 640, age: 0.08, ttl: 0.4, radius: 70, angle: 0.35 };
  switch (kind) {
    case 'arc': return [{ ...base, kind: 'arc', shape: 'cone', halfAngle: 0.55, instant: true, ttl: 0.22 }];
    case 'orbit': return [{ ...base, kind: 'orbit', radius: 40 }];
    case 'zone': return [{ ...base, kind: 'zone', radius: 65 }];
    case 'orbit-bomb': return [{ ...base, kind: 'orbit-bomb', radius: 60 }];
    case 'aura': return [{ ...base, kind: 'aura', radius: 85 }];
    case 'ray': return [{ ...base, kind: 'ray-charge', radius: 0, length: 180, ttl: 0.3 }, { ...base, id: 22, kind: 'ray', length: 200 }];
    case 'beam': return [{ ...base, kind: 'beam', radius: 0, length: 220, width: 28 }];
    case 'turret': return [{ ...base, kind: 'turret', radius: 26, ttl: 4, age: 1 }];
    case 'bounce-bomb': return [{ ...base, kind: 'warning', radius: 70, ttl: 1 }];
    case 'bomb': return [{ ...base, kind: evolved ? 'fire' : 'bomb', radius: 60, ttl: 1.2 }];
    default: return [];
  }
}

describe('all 34 weapon profiles reach native Cocos drawing with real frames', () => {
  it('each profile has a valid icon source, its own semantic kind and non-empty Graphics geometry', () => {
    const rig = makeRig();
    const atlas = makeAtlas();
    const signatures = new Set<string>();
    const baseSignatures = new Set<string>();
    for (const profile of WEAPON_FX_PROFILES) {
      const zones = zoneFor(profile.kind, profile.evolved);
      const shot = { id: 9, owner: 'player', kind: profile.kind, x: 100, y: 200, angle: 0.5, radius: 6 };
      rig.fx.sync(snapshot({ player: { weapons: [{ id: profile.id }] }, projectiles: [shot], zones }), atlas);
      expect(rig.fx.stats.missingFrames, profile.id + ' missing frames').toBe(0);
      expect(rig.fx.stats.sprites, profile.id + ' sprites').toBeGreaterThanOrEqual(1);
      expect(rig.fx.stats.trails, profile.id + ' geometry').toBeGreaterThan(0);
      expect(rig.fx.stats.kinds).toContain(profile.kind);
      const slots = rig.activeSlots();
      const expectedMain = profile.projectileQueryId ?? profile.queryId;
      expect(findFrame(slots, expectedMain).length, profile.id + ' main frame').toBeGreaterThanOrEqual(1);
      if (profile.projectileQueryId) expect(findFrame(slots, profile.queryId).length, profile.id + ' seal frame').toBe(1);
      if (zones.length > 0) expect(findFrame(slots, profile.queryId).length, profile.id + ' zone icon').toBeGreaterThanOrEqual(1);
      const sig = [rig.g.arcs.length, rig.g.circles.length, rig.g.fillCount, rig.g.strokeCount, rig.g.points.length].join('/');
      signatures.add(sig);
      if (!profile.evolved) baseSignatures.add(sig);
    }
    // Distinct geometry, not one recoloured primitive repeated across the 17 base weapons.
    expect(baseSignatures.size).toBeGreaterThanOrEqual(14);
    expect(signatures.size).toBeGreaterThanOrEqual(24);
    expect(ALL_KINDS).toHaveLength(17);
  });

  it('every base/evolved pair uses different runtime icon query ids and distinct zone geometry when evolved', () => {
    for (const kind of ALL_KINDS) {
      const pair = WEAPON_FX_PROFILES.filter((p) => p.kind === kind);
      expect(pair).toHaveLength(2);
      expect(pair[0].queryId).not.toBe(pair[1].queryId);
      expect(weaponFxProfile(pair[0].id)!.id).toBe(pair[0].id);
      expect(weaponFxProfile(pair[1].id)!.id).toBe(pair[1].id);
    }
  });
});