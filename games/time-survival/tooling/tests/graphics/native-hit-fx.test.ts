/**
 * Cocos-native hit feedback tests. vi.mock('cc') is a structural double so the real
 * NativeHitFxLayer, HitFeedbackManager, tier schedule, whitelist recipes and number pool execute.
 */
import { describe, expect, it, vi } from 'vitest';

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
    moveTo(x: any, y: any): void { this.points.push({ x, y, op: 'moveTo' }); }
    lineTo(x: any, y: any): void { this.points.push({ x, y, op: 'lineTo' }); }
    close(): void {}
    stroke(): void { this.strokeCount += 1; }
    fill(): void { this.fillCount += 1; }
    circle(x: any, y: any, r: any): void { this.circles.push({ x, y, r }); }
    fillRect(x: any, y: any, w: any, h: any): void { this.fillRectCount += 1; this.fillRects.push({ x, y, w, h }); }
    arc(x: any, y: any, r: any, start: any, end: any, counterclockwise: any = false): void { this.arcs.push({ x, y, r, start, end, counterclockwise }); }
  }
  class MockLabel {
    string: any; fontSize: any; lineHeight: any; isBold: any; enableOutline: any; outlineWidth: any; outlineColor: any; horizontalAlign: any; verticalAlign: any; color: any;
    constructor() { this.string = ''; this.fontSize = 16; this.lineHeight = 20; this.isBold = false; this.enableOutline = false; this.outlineWidth = 0; this.outlineColor = null; this.horizontalAlign = 0; this.verticalAlign = 0; this.color = { r: 255, g: 255, b: 255, a: 255 }; }
  }
  return { Color: MockColor, Node: MockNode, UITransform: MockUITransform, Graphics: MockGraphics, Label: MockLabel, HorizontalTextAlignment: { LEFT: 0, CENTER: 1, RIGHT: 2 }, VerticalTextAlignment: { TOP: 0, CENTER: 1, BOTTOM: 2 } };
});

import * as cc from 'cc';
import { NATIVE_HIT_FX_LAYER, NATIVE_HIT_FX_RENDERER, NativeHitFxLayer } from '../../../cocos/time-survival/assets/scripts/graphics/fx/native-hit-fx';
import { DAMAGE_NUMBER_RISE_PX, DAMAGE_NUMBER_START_OFFSET_PX } from '../../../cocos/time-survival/assets/scripts/graphics/fx/damage-numbers';
import { PIXELFX_CONCURRENCY_MAX, PIXELFX_LARGE_MAX } from '../../../cocos/time-survival/assets/scripts/graphics/pixelfx/adapter';
import { PIXELFX_IDS, getPixelFxModule } from '../../../cocos/time-survival/assets/scripts/graphics/pixelfx/whitelist';

function rig(settings: any = {}) {
  const root: any = new cc.Node('WorldRoot');
  const fx = new NativeHitFxLayer(root, { settings });
  const layer: any = root.children.find((n: any) => n.name === 'NativeHitFxLayer');
  const gNode: any = layer.children.find((n: any) => n.name === 'NativeHitFxGraphics');
  const g: any = gNode.components.find((c: any) => c instanceof cc.Graphics);
  const labels = (): any[] => layer.children.filter((n: any) => n.name === 'NativeHitNumber').map((n: any) => ({
    node: n,
    label: n.components.find((c: any) => c instanceof cc.Label),
    ui: n.components.find((c: any) => c instanceof cc.UITransform),
  }));
  const activeLabels = (): any[] => labels().filter((l: any) => l.node.active);
  const makeSnap = (time: number, events: any[] = [], over: any = {}): any => ({
    time, cameraX: 20, cameraY: 50, heroId: 'C05', player: { weapons: [] }, projectiles: [], zones: [], events, ...over,
  });
  return { root, fx, layer, g, labels, activeLabels, makeSnap };
}

const ENEMY = { id: 42, category: 'normal', x: 100, y: 200, radius: 16 };

describe('NativeHitFxLayer: real snapshot events become visible Cocos feedback', () => {
  it('W09 hit -> ricochet spark, real damage Label, squash pulse and shake schedule', () => {
    const r = rig();
    expect(r.layer.active).toBe(false);
    expect(r.layer.layer).toBe(NATIVE_HIT_FX_LAYER);
    const event = { id: 11, type: 'hit', x: 100, y: 200, amount: 37, key: 'W09', heavy: true };
    const snap = r.makeSnap(1, [event], { enemies: [ENEMY] });
    const before = JSON.stringify(snap);
    r.fx.sync(snap, {});
    expect(JSON.stringify(snap)).toBe(before);
    expect(r.layer.active).toBe(true);
    expect(r.fx.stats).toMatchObject({ tick: 60, events: 1, hits: 1, playerHits: 0, explosions: 0, deaths: 0, submitted: 1, fullFeedback: 1, fxInstances: 1, labels: 1, duplicates: 0, skipped: 0, pixelfxBackend: 'recipes', renderer: NATIVE_HIT_FX_RENDERER, atlasPixelFxFrames: [] });
    expect(r.fx.stats.fxIds).toEqual(['impacts/ricochet']);
    expect(r.g.fillRectCount).toBeGreaterThan(0);
    expect(r.g.strokeCount).toBeGreaterThan(0);
    expect(r.fx.stats.pulses).toBeGreaterThanOrEqual(1);
    const labels = r.activeLabels();
    expect(labels).toHaveLength(1);
    expect(labels[0].label.string).toBe('37');
    expect(labels[0].label.fontSize).toBeGreaterThan(0);
    expect(labels[0].label.enableOutline).toBe(true);
    expect(labels[0].label.color.a).toBe(255);
    // jitter is deterministic in [-4, 4]; y is camera-relative start offset at age 0.
    expect(Math.abs(labels[0].node.position.x - 80)).toBeLessThanOrEqual(4);
    expect(labels[0].node.position.y).toBeCloseTo(50 - (200 - DAMAGE_NUMBER_START_OFFSET_PX), 5);
    const pose = r.fx.poseForEnemy(42)!;
    expect(pose.targetKey).toBe('enemy:42');
    expect(pose.squashActive).toBe(true);
    expect(pose.squashX).toBeGreaterThan(1);
    expect(pose.squashY).toBeLessThan(1);
    expect(pose.pulseActive).toBe(true);
    expect(r.fx.targetPose('enemy:42')).toEqual(pose);
    // HF3 shake: tick 60 is i=0 => +3 on x, screen-y sign inverted for Cocos, applied to WorldRoot.
    expect(r.fx.stats.shakeX).toBe(3);
    expect(r.root.position.x).toBeCloseTo(3, 5);
    expect(r.root.position.y).toBeCloseTo(0, 5);
    // Next tick re-renders the same active effect without re-submitting the duplicate event.
    r.fx.sync(r.makeSnap(61 / 60, [event], { enemies: [ENEMY] }), {});
    expect(r.fx.stats.duplicates).toBe(1);
    expect(r.fx.stats.hits).toBe(0);
    expect(r.fx.stats.submitted).toBe(0); // per-frame counters; fullFeedback mirrors the manager cumulative total
    expect(r.fx.stats.fxInstances).toBe(1);
    expect(r.fx.stats.shakeX).toBe(0);
    expect(r.fx.stats.shakeY).toBe(-3); // signed world-space offset from ScreenShake
    expect(r.root.position.x).toBeCloseTo(0, 5);
    expect(r.root.position.y).toBeCloseTo(3, 5); // Cocos y-up mirrors world-space y-down offset
    // Damage number rises each tick; after its full lifetime it disappears and old fx is reclaimed.
    r.fx.sync(r.makeSnap(2, [], { enemies: [ENEMY] }), {});
    expect(r.fx.stats.labels).toBe(0);
    expect(r.fx.stats.fxInstances).toBe(0);
    expect(r.activeLabels()).toHaveLength(0);
    expect(r.root.position).toEqual({ x: 0, y: 0, z: 0 });
  });

  it('player-hit -> player pulse, real damage label, shake and the blunt-hit burst recipe', () => {
    const r = rig();
    r.fx.sync(r.makeSnap(1, [{ id: 21, type: 'player-hit', x: 100, y: 200, amount: 9, heavy: false }]), {});
    expect(r.fx.stats).toMatchObject({ events: 1, playerHits: 1, submitted: 1, fullFeedback: 1, fxInstances: 0, bursts: 1, labels: 1, pulses: 1 });
    expect(r.fx.stats.fxIds).toEqual(['impacts/blunt-hit']);
    expect(r.activeLabels()[0].label.string).toBe('9');
    const p = r.fx.playerPose()!;
    expect(p.pulseActive).toBe(true);
    expect(p.targetKey).toBe('player');
    expect(r.fx.targetPose('player')).toEqual(p);
    expect(r.fx.stats.shakeX).toBe(2);
    expect(r.root.position.x).toBe(2);
    expect(r.g.fillRectCount).toBeGreaterThan(0); // blunt-hit draws pixel blocks
    expect(r.g.arcs.length).toBeGreaterThanOrEqual(2); // ... and rings, not only a single circle
    r.fx.sync(r.makeSnap(65 / 60), {});
    expect(r.root.position).toEqual({ x: 0, y: 0, z: 0 });
    expect(r.fx.stats.pulses).toBe(0); // pulse lasts 3 ticks
    expect(r.fx.stats.bursts).toBe(1); // blunt-hit lives 11 ticks
    r.fx.sync(r.makeSnap(72 / 60), {});
    expect(r.fx.stats.bursts).toBe(0);
  });

  it('explosion/death events map by semantic whitelist tags and obey the 8 total / 2 large caps', () => {
    const r = rig();
    r.fx.sync(r.makeSnap(1, [
      { id: 31, type: 'explosion', key: 'W12', x: 110, y: 210, radius: 90 },
      { id: 32, type: 'elite-death', x: 120, y: 220 },
      { id: 33, type: 'boss-death', x: 130, y: 230 },
      { id: 34, type: 'enemy-death', x: 140, y: 240 },
    ]), {});
    expect(r.fx.stats).toMatchObject({ events: 4, explosions: 1, deaths: 3, bursts: PIXELFX_LARGE_MAX + 1, burstsDropped: 1, fxInstances: 0 });
    expect(r.fx.stats.fxIds).toEqual(['explosions/plasma-explosion', 'impacts/ground-slam', 'spawn/poof']);
    expect(r.g.fillRectCount).toBeGreaterThan(0);
    // All bursts and the pool reuse are bounded.
    expect(r.fx.stats.bursts).toBeLessThanOrEqual(PIXELFX_CONCURRENCY_MAX);
    r.fx.sync(r.makeSnap(78 / 60), {});
    expect(r.fx.stats.bursts).toBe(0);
    expect(r.fx.stats.burstsDropped).toBe(0);
    expect(r.g.fillRectCount).toBe(0);
  });

  it('deduplicates event ids, ignores malformed events and never mutates the snapshot', () => {
    const r = rig();
    const snap = r.makeSnap(1, [
      { id: 1, type: 'hit', x: 100, y: 200, amount: 5, key: 'W01' },
      { id: 1, type: 'hit', x: 100, y: 200, amount: 5, key: 'W01' },
      { type: 'hit', x: 1, y: 2, amount: 3 },
      { id: 2, type: 'hit', x: Number.NaN, y: 2, amount: 3 },
      { id: 3, type: 'pickup', x: 1, y: 2 },
    ], { enemies: [{ id: 42, category: 'normal', x: 100, y: 200, radius: 16 }] });
    const before = JSON.stringify(snap);
    r.fx.sync(snap, {});
    expect(JSON.stringify(snap)).toBe(before);
    expect(r.fx.stats).toMatchObject({ events: 3, hits: 1, duplicates: 1, skipped: 2, submitted: 1 });
  });

  it('settings disable real labels/shake without suppressing the hit sparks; empty run restores the root', () => {
    const r = rig({ screenShake: false, damageNumbers: false });
    expect(r.fx.settings.screenShake).toBe(false);
    r.fx.sync(r.makeSnap(1, [{ id: 51, type: 'hit', x: 100, y: 200, amount: 14, key: 'W09', heavy: true }], { enemies: [ENEMY] }), {});
    expect(r.fx.stats).toMatchObject({ hits: 1, fullFeedback: 1, fxInstances: 1, labels: 0, shakeX: 0, shakeY: 0 });
    expect(r.activeLabels()).toHaveLength(0);
    expect(r.root.position).toEqual({ x: 0, y: 0, z: 0 });
    expect(r.g.strokeCount).toBeGreaterThan(0);
    r.fx.setSettings({ screenShake: true, damageNumbers: true });
    expect(r.fx.settings.screenShake).toBe(true);
    r.fx.sync(r.makeSnap(1, [{ id: 52, type: 'hit', x: 100, y: 200, amount: 20, key: 'W09', heavy: true }], { enemies: [ENEMY] }), {});
    expect(r.fx.stats.labels).toBe(1);
    expect(r.fx.stats.shakeX).toBe(3);
  });

  it('hide() clears and restores root; re-entering a run resets dedupe and reuses the label node pool', () => {
    const r = rig();
    const snap = r.makeSnap(1, [{ id: 61, type: 'hit', x: 100, y: 200, amount: 33, key: 'W09', heavy: true }], { enemies: [ENEMY] });
    r.fx.sync(snap, {});
    const firstLabel = r.activeLabels()[0].node;
    expect(r.root.position.x).toBe(3);
    r.fx.hide();
    expect(r.layer.active).toBe(false);
    expect(r.root.position).toEqual({ x: 0, y: 0, z: 0 });
    expect(r.fx.stats).toMatchObject({ events: 0, hits: 0, fxInstances: 0, bursts: 0, labels: 0, pulses: 0, shakeX: 0, shakeY: 0 });
    expect(r.activeLabels()).toHaveLength(0);
    expect(r.g.fillRectCount).toBe(0);
    r.fx.sync(snap, {});
    expect(r.fx.stats.hits).toBe(1);
    expect(r.activeLabels()[0].node).toBe(firstLabel);
    expect(r.labels()).toHaveLength(1);
    expect(r.fx.stats.shakeX).toBe(3);
    // A new run (time reset) also resets feedback/dedupe state.
    r.fx.sync(r.makeSnap(0, [{ id: 61, type: 'hit', x: 100, y: 200, amount: 33, key: 'W09' }], { enemies: [ENEMY] }), {});
    expect(r.fx.stats.hits).toBe(1);
    r.fx.sync(null as any, {});
    expect(r.layer.active).toBe(false);
    expect(r.root.position).toEqual({ x: 0, y: 0, z: 0 });
  });

  it('probes atlas pixelfx frames honestly and stays on the Graphics recipe renderer', () => {
    const r = rig();
    const asked: string[] = [];
    const atlas: any = { frame: (id: string) => { asked.push(id); return id === 'impacts/blunt-hit' || id === 'water/ripples' ? { id } : null; } };
    r.fx.sync(r.makeSnap(1, []), { atlas });
    expect(r.fx.stats.pixelfxBackend).toBe('recipes');
    expect(r.fx.stats.renderer).toBe('cc-graphics-pixel-recipes');
    expect(r.fx.stats.atlasPixelFxFrames).toEqual(['impacts/blunt-hit', 'water/ripples']);
    expect(asked).toEqual([...PIXELFX_IDS]);
    r.fx.sync(r.makeSnap(2 / 60, []), { atlas });
    expect(asked).toHaveLength(PIXELFX_IDS.length); // cached for the same atlas
    r.fx.sync(r.makeSnap(3 / 60, []), { atlas: null });
    expect(r.fx.stats.atlasPixelFxFrames).toEqual([]);
  });
});

describe('pixelfx whitelist recipe coverage (Cocos Graphics)', () => {
  it('all 17 whitelist ids draw different non-empty pixel-block geometry signatures', () => {
    const r = rig();
    r.fx.sync(r.makeSnap(0, []), {});
    const signatures = new Map<string, string>();
    for (const id of PIXELFX_IDS) {
      r.g.clear();
      (r.fx as any).blocks = 0;
      (r.fx as any).strokes = 0;
      (r.fx as any).drawFx(id, 2, getPixelFxModule(id).durationTicks, 0, 0, 1.3, 1337, 1);
      expect((r.fx as any).blocks + (r.fx as any).strokes, id).toBeGreaterThan(0);
      const signature = [r.g.fillRectCount, r.g.arcs.length, r.g.circles.length, r.g.strokeCount].join('/');
      signatures.set(id, signature);
    }
    expect(signatures.size).toBe(17);
    expect(new Set(signatures.values()).size).toBe(17);
    // After the final tick with a vanish age, no pixel geometry is left.
    r.g.clear();
    (r.fx as any).drawFx('impacts/hit-spark', 9, 9, 0, 0, 1, 1, 1);
    expect(r.g.fillRectCount + r.g.strokeCount).toBe(0);
  });
});
