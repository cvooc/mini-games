import { describe, expect, it } from 'vitest';
import { HeroMotion, HERO_MOTION_HZ, volumeProduct, beatsPerSecond, visualPosition, shadowWidthFor, afterimageLagTicks } from '../../../cocos/time-survival/assets/scripts/graphics/motion/squash';
import type { MotionFrame } from '../../../cocos/time-survival/assets/scripts/graphics/motion/squash';
import { HERO_MOTION_KEYS, HERO_MOTION_PROFILES } from '../../../cocos/time-survival/assets/scripts/graphics/motion/hero-profiles';
import { AfterimageHistory, afterimageAlpha } from '../../../cocos/time-survival/assets/scripts/graphics/motion/afterimage';
import { HeroActor, heroDeformation } from '../../../cocos/time-survival/assets/scripts/graphics/motion/hero-actor';
import { drawFrame } from '../../../cocos/time-survival/assets/scripts/graphics/sprites';
import { FakeCtx, atlasImage } from './fake-ctx';
import { createSpriteStore, parseAtlasIndex } from '../../../cocos/time-survival/assets/scripts/graphics/atlas';
import { SKIN01 } from '../../../cocos/time-survival/assets/scripts/graphics/theme/skin01';

function runMotion(key: string, ticks: number, moving = true) {
  const m = new HeroMotion(HERO_MOTION_PROFILES[key as keyof typeof HERO_MOTION_PROFILES]);
  const frames: MotionFrame[] = [];
  for (let i = 0; i < ticks; i++) frames.push(m.step({ moving, dirX: 1, dirY: 0 }));
  return { m, frames };
}

describe('hero motion squash/stretch/rebound profiles (docs/20)', () => {
  it('ships all six generic profiles with bounded positive parameters and no content-ID hooks', () => {
    expect(HERO_MOTION_KEYS).toEqual(['c01', 'c02', 'c03', 'c04', 'c05', 'c06']);
    for (const k of HERO_MOTION_KEYS) {
      const p = HERO_MOTION_PROFILES[k];
      expect(p.periodTicks).toBeGreaterThan(0); expect(p.squash).toBeGreaterThan(0); expect(p.squash).toBeLessThan(0.35);
      expect(p.stretch).toBeGreaterThanOrEqual(0); expect(p.stretch).toBeLessThan(0.35); expect(p.rebounds).toBeGreaterThanOrEqual(1);
      expect(Number.isInteger(p.periodTicks)).toBe(true); expect(p.afterimageLayers).toBeGreaterThanOrEqual(0);
    }
    expect(HERO_MOTION_HZ).toBe(60);
  });
  it('produces deterministic frames with beatTick progression, landing squash and bounded deformation', () => {
    for (const k of HERO_MOTION_KEYS) {
      const p = HERO_MOTION_PROFILES[k];
      const a = runMotion(k, p.periodTicks * 2).frames;
      const b = runMotion(k, p.periodTicks * 2).frames;
      expect(a).toEqual(b);
      expect(a[0]!.beatTick).toBe(0); expect(a[0]!.tick).toBe(1); expect(a.map((f) => f.beatIndex)[p.periodTicks]).toBe(1);
      const landBeat = Math.ceil(p.periodTicks * 0.5);
      const landed = a.filter((f) => f.landed);
      expect(landed.map((f) => f.tick)).toEqual([landBeat + 1, landBeat + 1 + p.periodTicks]);
      expect(landed[0]!.dust).toMatchObject({ kind: p.dustKind, count: p.dustCount, atFoot: true });
      expect(landed[0]!.scaleAlong).toBeCloseTo(1 - p.squash, 10);
      expect(landed[0]!.scalePerp).toBeCloseTo(1 / (1 - p.squash), 10);
      expect(landed[0]!.axisRad).toBeCloseTo(-Math.PI / 2, 10);
      expect(volumeProduct(landed[0]!)).toBeCloseTo(1, 10);
      const reboundFrames = a.filter((f, i) => i >= landBeat + 1 && i < landBeat + 5);
      expect(new Set(reboundFrames.map((f) => f.scaleAlong)).size).toBeGreaterThan(1);
      for (const f of a) {
        expect(Number.isFinite(f.scaleAlong) && Number.isFinite(f.scalePerp)).toBe(true);
        expect(f.scaleAlong).toBeGreaterThan(0.6); expect(f.scaleAlong).toBeLessThan(1.35);
        expect(f.scalePerp).toBeGreaterThan(0.6); expect(f.scalePerp).toBeLessThan(1.35);
        expect(volumeProduct(f)).toBeCloseTo(1, 6);
        expect(f.offsetY).toBeLessThanOrEqual(0); expect(f.afterimageLayers).toBe(p.afterimageLayers);
      }
    }
  });
  it('lifts before landing (stretch) and rebounds with decaying amplitude about the vertical axis', () => {
    const p = HERO_MOTION_PROFILES.c04; const { frames } = runMotion('c04', p.periodTicks);
    expect(frames[0]!.offsetY).toBeCloseTo(0, 12); expect(frames[1]!.offsetY).toBeLessThan(0); expect(frames[1]!.scaleAlong).toBeGreaterThan(1);
    expect(frames.filter((f) => f.offsetY < 0).length).toBeGreaterThan(2);
    const apex = Math.min(...frames.map((f) => f.offsetY)); expect(apex).toBeLessThan(-p.hopPx * 0.05); expect(apex).toBeGreaterThanOrEqual(-p.hopPx);
    const after = frames.filter((f) => f.tick > Math.ceil(p.periodTicks * 0.5) + 1 && f.landed === false);
    expect(after.every((f) => !f.dust)).toBe(true);
    const amps = after.map((f) => Math.abs(f.scaleAlong - 1)).filter((x) => x > 1e-9);
    expect(Math.max(...amps)).toBeLessThanOrEqual(p.squash + 1e-9); expect(Math.max(...amps)).toBeGreaterThan(p.squash * 0.45);
    expect(Math.max(...amps.filter((a) => a < p.squash * 0.9))).toBeLessThanOrEqual(p.squash * 0.45 + 1e-9);
    const noDustOutside = frames.filter((f) => f.dust !== null); expect(noDustOutside).toHaveLength(1);
  });
  it('keeps heroes upright in all eight directions with identical vertical-axis poses and horizontal-only mirroring', () => {
    const c04 = HERO_MOTION_PROFILES.c04; const dirs: readonly (readonly [number, number])[] = [[1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1], [1, 1]];
    const baseline = runMotion('c04', c04.periodTicks * 2).frames.map((f) => ({ along: f.scaleAlong, perp: f.scalePerp, axis: f.axisRad, rot: f.rotationRad, offY: f.offsetY, landed: f.landed }));
    for (const [dx, dy] of dirs) {
      // Fresh actor per direction: the first pose uses right-facing unless horizontal intent points left.
      const expectedFacing: -1 | 1 = dx < 0 ? -1 : 1;
      const m = new HeroMotion(c04); const frames: MotionFrame[] = [];
      for (let i = 0; i < c04.periodTicks * 2; i++) frames.push(m.step({ moving: true, dirX: dx, dirY: dy }));
      for (const f of frames) {
        expect(f.facing).toBe(expectedFacing);
        expect(f.rotationRad).toBe(0);
        expect(f.axisRad).toBeCloseTo(-Math.PI / 2, 12);
        const d = heroDeformation(f);
        expect(d).not.toHaveProperty('axisRad'); expect(d).not.toHaveProperty('rotationRad'); expect(d).not.toHaveProperty('scaleAlong'); expect(d).not.toHaveProperty('scalePerp');
        if (Object.keys(d).length > 0) { expect(d.scaleY).toBeCloseTo(f.scaleAlong, 12); expect(d.scaleX).toBeCloseTo(f.scalePerp, 12); expect(d.scaleY!).toBeGreaterThan(0); }
      }
      // Direction never changes the pose: diagonal/vertical movement only mirrors left/right.
      expect(frames.map((f) => ({ along: f.scaleAlong, perp: f.scalePerp, axis: f.axisRad, rot: f.rotationRad, offY: f.offsetY, landed: f.landed }))).toEqual(baseline);
    }
    const m = new HeroMotion(HERO_MOTION_PROFILES.c03);
    expect(m.step({ moving: true, dirX: 1, dirY: 0 }).facing).toBe(1);
    expect(m.step({ moving: true, dirX: 0, dirY: -1 }).facing).toBe(1);
    expect(m.step({ moving: true, dirX: -1, dirY: 0 }).facing).toBe(-1);
    expect(m.step({ moving: true, dirX: 0, dirY: 1 }).facing).toBe(-1);
    expect(m.step({ moving: true, dirX: 1, dirY: -1 }).facing).toBe(1);
    expect(m.step({ moving: true, dirX: -1, dirY: -1 }).facing).toBe(-1);
    const normal = runMotion('c04', 14).frames.find((f) => f.landed)!;
    const mp = new HeroMotion(HERO_MOTION_PROFILES.c04); let reducedDust: MotionFrame | null = null;
    for (let i = 0; i < 14; i++) { const f = mp.step({ moving: true, dirX: 1, dirY: 0, reducedMotion: true }); if (f.landed) reducedDust = f; }
    expect(reducedDust!.dust!.count).toBe(Math.floor(normal.dust!.count / 2)); expect(reducedDust!.scaleAlong).toBeCloseTo(normal.scaleAlong, 10);
    expect(reducedDust!.afterimageLayers).toBe(0);
  });
  it('settles back to identity when movement stops and restarts a fresh beat', () => {
    const m = new HeroMotion(HERO_MOTION_PROFILES.c04);
    for (let i = 0; i < 10; i++) m.step({ moving: true, dirX: 1, dirY: 0 });
    let frame: MotionFrame | null = null;
    for (let i = 0; i < 8; i++) frame = m.step({ moving: false, dirX: 0, dirY: 0 });
    expect(frame!.moving).toBe(false); expect(frame!.beatTick).toBe(-1); expect(frame!.beatPhase).toBe(-1); expect(frame!.landed).toBe(false); expect(frame!.dust).toBeNull(); expect(frame!.afterimageLayers).toBe(0);
    expect(frame!.scaleAlong).toBeCloseTo(1, 6); expect(frame!.scalePerp).toBeCloseTo(1, 6); expect(frame!.rotationRad).toBeCloseTo(0, 6); expect(frame!.offsetY).toBeCloseTo(0, 6);
    const again = m.step({ moving: true, dirX: 0, dirY: 1 }); expect(again.beatTick).toBe(0); expect(again.afterimageLayers).toBe(2);
    m.reset(); const restarted = m.step({ moving: true, dirX: 1, dirY: 0 }); expect(restarted.beatTick).toBe(0); expect(restarted.tick).toBeGreaterThanOrEqual(20);
  });
  it('derives helpers: volume product, shadow sizing, visual position and cadence', () => {
    expect(volumeProduct({ scaleAlong: 1.2, scalePerp: 0.7 })).toBeCloseTo(0.84);
    const airborne = runMotion('c01', 4).frames[2]!;
    expect(shadowWidthFor(airborne, 64)).toBeLessThan(64); expect(shadowWidthFor({ ...airborne, landed: true, offsetY: 0 }, 64)).toBeCloseTo(64 * 1.12);
    expect(visualPosition({ x: 100, y: 200 }, { offsetX: 2, offsetY: -3 } as MotionFrame)).toEqual({ x: 102, y: 197 });
    for (const k of HERO_MOTION_KEYS) expect(beatsPerSecond(HERO_MOTION_PROFILES[k])).toBeCloseTo(60 / HERO_MOTION_PROFILES[k].periodTicks);
    expect(afterimageLagTicks(HERO_MOTION_PROFILES.c01)).toBe(4); expect(afterimageLagTicks(HERO_MOTION_PROFILES.c04)).toBe(7); expect(afterimageLagTicks(HERO_MOTION_PROFILES.c05)).toBe(4);
  });
});

describe('afterimage history and hero actor integration', () => {
  it('samples delayed positions, layer alphas and drops samples outside history', () => {
    const h = new AfterimageHistory(16);
    for (let t = 0; t < 10; t++) h.push(t * 10, t, t);
    expect(h.size).toBe(10); expect(h.atLag(0)).toBeNull(); expect(h.atLag(9)).toEqual({ x: 0, y: 0 }); expect(h.atLag(10)).toBeNull();
    expect(h.atLag(3)).toEqual({ x: 60, y: 6 });
    expect(h.sample(false, 2, 3)).toEqual([]); expect(h.sample(true, 0, 3)).toEqual([]);
    const one = h.sample(true, 1, 3); expect(one).toHaveLength(1); expect(one[0]).toMatchObject({ x: 60, y: 6, layer: 0, alpha: 0.3, lagTicks: 3 });
    const two = h.sample(true, 2, 3); expect(two).toHaveLength(2); expect(two.map((s) => s.lagTicks)).toEqual([3, 6]); expect(two.map((s) => s.x)).toEqual([60, 30]);
    expect(two[0]!.alpha).toBeCloseTo(0.3); expect(two[1]!.alpha).toBeCloseTo(0.05); expect(afterimageAlpha(0, 2)).toBeCloseTo(0.3); expect(afterimageAlpha(1, 2)).toBeCloseTo(0.05); expect(afterimageAlpha(5, 1)).toBeCloseTo(0.3);
    h.reset(); expect(h.size).toBe(0); expect(h.sample(true, 2, 3)).toEqual([]);
    const small = new AfterimageHistory(2); for (let t = 0; t < 5; t++) small.push(t, 0, t); expect(small.size).toBe(2); expect(small.atLag(1)).toEqual({ x: 3, y: 0 }); expect(small.atLag(2)).toBeNull();
  });
  it('emits dust at landing once per beat and caps afterimages by profile layers', () => {
    const actor = new HeroActor({ profileKey: 'c04' });
    let dustCount = 0; let maxSamples = 0; let atLanding: ReturnType<typeof actor.step> | null = null;
    for (let i = 0; i < 33; i++) {
      const out = actor.step({ x: 50 + i, y: 100 - i * 0.5, moving: true, dirX: 1, dirY: 0 });
      if (out.dustEmitted) dustCount++; if (out.frame.landed && !atLanding) atLanding = out; maxSamples = Math.max(maxSamples, out.afterimages.length);
      expect(out.afterimages.length).toBeLessThanOrEqual(HERO_MOTION_PROFILES.c04.afterimageLayers);
      if (out.dustEmitted) expect(out.frame.landed).toBe(true);
    }
    expect(dustCount).toBe(2); expect(atLanding).not.toBeNull(); expect(atLanding!.dustEmitted).toBeGreaterThan(0); expect(atLanding!.frame.tick).toBe(8); expect(atLanding!.frame.dust).not.toBeNull(); expect(atLanding!.dustEmitted).toBeGreaterThan(0);
    expect(maxSamples).toBe(2); expect(actor.currentTick).toBe(33);
    expect(actor.logicalPosition).toEqual({ x: 82, y: 84 });
    expect(actor.dust.activeCount(actor.currentTick)).toBeGreaterThan(0);
    const ctx = new FakeCtx(); actor.renderDust(ctx, SKIN01); expect(ctx.ops.some((o) => o.startsWith('fillRect:') || o.startsWith('arc:'))).toBe(true);
    actor.reset(); expect(actor.currentTick).toBe(0);
  });
  it('disables afterimages and lowers dust in reduced-motion / low-end; draws afterimages with alpha and smoothing off', () => {
    const actor = new HeroActor({ profileKey: 'c04', reducedMotion: true });
    let anySamples = 0; let anyDustEvent = false;
    for (let i = 0; i < 14; i++) { const out = actor.step({ x: 0, y: 0, moving: true, dirX: 1, dirY: 0 }); anySamples += out.afterimages.length; if (out.dustEmitted) anyDustEvent = true; }
    expect(anySamples).toBe(0); expect(anyDustEvent).toBe(true);
    const low = new HeroActor({ profileKey: 'c04', lowEnd: true }); let lowDust = 0; let lowSamples = 0;
    for (let i = 0; i < 33; i++) { const out = low.step({ x: 0, y: 0, moving: true, dirX: 1, dirY: 0 }); lowSamples += out.afterimages.length; if (out.dustEmitted) lowDust++; }
    expect(lowSamples).toBe(0); expect(lowDust).toBe(2);
    const normal = new HeroActor({ profileKey: 'c01' }); let sampleCount = 0; let last: ReturnType<typeof normal.step> | null = null;
    for (let i = 0; i < 20; i++) { last = normal.step({ x: i, y: 0, moving: true, dirX: 1, dirY: 0 }); }
    expect(last!.afterimages).toHaveLength(1);
    const store = createSpriteStore(parseAtlasIndex({ schemaVersion: 1, tileSize: 16, texture: 'pixel-atlas.png', width: 16, height: 16, sprites: { 'hero_c01_wen_deng': { x: 0, y: 0, w: 16, h: 16 } } }));
    const ctx = new FakeCtx(); const drawn = normal.renderAfterimages(ctx, store, atlasImage(16, 16), 'hero_c01_wen_deng', last!.afterimages, 4, { anchor: 'foot' });
    expect(drawn).toBe(1); expect(ctx.images).toHaveLength(1); expect(ctx.images[0]!.alpha).toBeCloseTo(0.3); expect(ctx.images[0]!.smoothing).toBe(false);
    const missing = normal.renderAfterimages(ctx, store, atlasImage(16, 16), 'hero_c01_wen_deng', last!.afterimages, 4, { anchor: 'center' }); expect(missing).toBe(1);
  });
  it('maps motion frames to upright screen-axis deformation without axis rotation or roll', () => {
    const { frames } = runMotion('c04', 28); let identity = 0; let anisotropic = 0;
    for (const f of frames) {
      const d = heroDeformation(f);
      expect(d.axisRad).toBeUndefined(); expect(d.rotationRad).toBeUndefined(); expect(d.scaleAlong).toBeUndefined(); expect(d.scalePerp).toBeUndefined();
      if (Math.abs(f.scaleAlong - 1) < 1e-9 && Math.abs(f.scalePerp - 1) < 1e-9) { expect(Object.keys(d)).toHaveLength(0); identity++; }
      else { expect(d.scaleX).toBeCloseTo(f.scalePerp, 12); expect(d.scaleY).toBeCloseTo(f.scaleAlong, 12); expect(d.scaleX! * d.scaleY!).toBeCloseTo(1, 10); anisotropic++; }
    }
    expect(anisotropic).toBeGreaterThan(0); expect(identity).toBeGreaterThanOrEqual(0);
  });
  it('keeps flipped landing poses upright and anchored at the foot with nearest-neighbour scaling', () => {
    const landed = runMotion('c04', 14).frames.find((f) => f.landed)!;
    const deform = heroDeformation(landed);
    expect(deform.scaleY).toBeCloseTo(1 - HERO_MOTION_PROFILES.c04.squash, 10); expect(deform.scaleY!).toBeLessThan(1);
    expect(deform.scaleX!).toBeGreaterThan(1);
    for (const flipX of [false, true]) {
      const ctx = new FakeCtx();
      drawFrame(ctx, atlasImage(16, 16), { x: 0, y: 0, w: 16, h: 16 }, 101, 205, 4, { anchor: 'foot', flipX, deformation: deform });
      const im = ctx.images[0]!; const [a, b, c, d, e, f] = im.transform as [number, number, number, number, number, number];
      expect(a).toBeCloseTo((flipX ? -1 : 1) * deform.scaleX!, 9);
      expect(b).toBeCloseTo(0, 12); expect(c).toBeCloseTo(0, 12);
      expect(d).toBeCloseTo(deform.scaleY!, 9); expect(d).toBeGreaterThan(0);
      expect(e).toBe(101); expect(f).toBe(205);
      expect(im.dx).toBe(-32); expect(im.dy).toBe(-64); expect(im.dw).toBe(64); expect(im.dh).toBe(64); expect(im.smoothing).toBe(false);
      // Bottom edge stays on the logical foot: f + d * (dy + dh) == 205.
      expect(f + d * (im.dy + im.dh)).toBeCloseTo(205, 9);
    }
  });
});
