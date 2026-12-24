/** Real simulation -> ZoneView -> battle adapter mapping -> telegraph drawing regression.
 * Covers the shaped instantaneous W01 cone (all breakpoints and the L6 reverse weak sweep),
 * the WE01 full-circle nova, and verifies the competitor-owned snapshot fields are top-level. */
import { describe, expect, it } from 'vitest';
import { createRunSimulation } from '../../../cocos/time-survival/assets/scripts/core/sim/index';
import type { ZoneView } from '../../../cocos/time-survival/assets/scripts/core/sim/contract';
import { zoneTelegraphSpec } from '../../../cocos/time-survival/assets/scripts/app/battleGraphics';
import { drawTelegraph } from '../../../cocos/time-survival/assets/scripts/graphics/fx/telegraph';
import { SKIN01 } from '../../../cocos/time-survival/assets/scripts/graphics/theme/skin01';
import { FakeCtx } from '../graphics/fake-ctx';

const SEED = 20261223;
function firstInstantArcs(weaponId: string, level: number): { zones: ZoneView[]; facing: { x: number; y: number } } {
  const sim = createRunSimulation({ seed: SEED, stageId: 'S01', heroId: 'C01' });
  sim.debugSetSpawning(false); sim.debugGodMode(true); sim.debugClearWeapons(); sim.debugGrantWeapon(weaponId, level);
  for (let i = 0; i < 80; i++) {
    sim.tick({ x: 1, y: 0 });
    const snap = sim.snapshot();
    const zones = snap.zones.filter((z) => z.kind === 'arc' && z.instant === true);
    if (zones.length > 0) return { zones, facing: snap.player.facing };
  }
  throw new Error('simulation never emitted an instant arc zone');
}
function drawnArcs(spec: Parameters<typeof drawTelegraph>[1]) {
  const ctx = new FakeCtx(); drawTelegraph(ctx, spec, SKIN01); return ctx.arcs;
}

describe('real simulation shaped attacks through the battle telegraph', () => {
  it('keeps W01 at its real breakpoint radius and half-angle and draws a complete wedge', () => {
    const cases: readonly [number, number, number][] = [[1, 140, Math.PI / 4], [2, 140, (55 * Math.PI) / 180], [4, 170, (55 * Math.PI) / 180], [6, 170, (55 * Math.PI) / 180]];
    for (const [level, radius, halfAngle] of cases) {
      const { zones, facing } = firstInstantArcs('W01', level);
      const main = zones.find((z) => !(z.angle! > Math.PI / 2))!;
      const expectedAngle = Math.atan2(facing.y || 0.0001, facing.x || 0.0001);
      expect(main).toMatchObject({ kind: 'arc', shape: 'cone', fullCircle: false, instant: true, radius, ttl: 0.22, age: 1 / 60 });
      expect(main.halfAngle).toBeCloseTo(halfAngle, 12); expect(main.angle).toBeCloseTo(expectedAngle, 12);
      const spec = zoneTelegraphSpec(main);
      expect(spec).toMatchObject({ shape: 'cone', radius, instant: true, progress: 1 });
      expect(spec.angle).toBeCloseTo(expectedAngle, 12); expect(spec.spread).toBeCloseTo(halfAngle * 2, 12);
      expect(spec.spread!).toBeLessThan(Math.PI * 2); // a wedge, never a full-circle growth animation
      const arcs = drawnArcs(spec);
      expect(arcs.length).toBe(3);
      for (const arc of arcs) {
        expect(arc.r).toBeCloseTo(radius, 9);
        expect(arc.start).toBeCloseTo(expectedAngle - halfAngle, 12); expect(arc.end).toBeCloseTo(expectedAngle + halfAngle, 12);
      }
      // Even forged low progress cannot regress an instantaneous display to a growing slice.
      for (const arc of drawnArcs({ ...spec, progress: 0.1 })) expect(arc.r).toBeCloseTo(radius, 9);
    }
  });
  it('draws the real L6 reverse weak sweep as a separate low-angle cone', () => {
    const { zones, facing } = firstInstantArcs('W01', 6);
    expect(zones).toHaveLength(2);
    const expectedMain = Math.atan2(facing.y || 0.0001, facing.x || 0.0001);
    const weak = zones.find((z) => z.radius === 170 && Math.abs(z.angle! - expectedMain) > Math.PI / 2)!;
    expect(weak).toMatchObject({ kind: 'arc', shape: 'cone', fullCircle: false, instant: true, radius: 170 });
    expect(weak.halfAngle).toBeCloseTo((30 * Math.PI) / 180, 12);
    expect(weak.angle).toBeCloseTo(expectedMain + Math.PI, 12);
    const spec = zoneTelegraphSpec(weak);
    expect(spec).toMatchObject({ shape: 'cone', radius: 170, instant: true, progress: 1 });
    expect(spec.spread).toBeCloseTo((60 * Math.PI) / 180, 12);
    const arcs = drawnArcs(spec); expect(arcs.length).toBe(3);
    for (const arc of arcs) {
      expect(arc.r).toBeCloseTo(170, 9);
      expect(arc.start).toBeCloseTo(expectedMain + Math.PI - (30 * Math.PI) / 180, 12);
      expect(arc.end).toBeCloseTo(expectedMain + Math.PI + (30 * Math.PI) / 180, 12);
    }
  });
  it('draws the real WE01 nova as a complete 360-degree circle from the first snapshot', () => {
    const { zones } = firstInstantArcs('WE01', 1);
    expect(zones).toHaveLength(1);
    const novaZone = zones[0]!;
    expect(novaZone).toMatchObject({ kind: 'arc', shape: 'circle', fullCircle: true, instant: true, radius: 180 });
    expect(novaZone.halfAngle).toBeCloseTo(Math.PI, 12);
    const spec = zoneTelegraphSpec(novaZone);
    expect(spec).toMatchObject({ shape: 'circle', radius: 180, fullCircle: true, instant: true, progress: 1 });
    const arcs = drawnArcs(spec); expect(arcs.length).toBe(3);
    for (const arc of arcs) { expect(arc.r).toBeCloseTo(180, 9); expect(arc.start).toBe(0); expect(arc.end).toBeCloseTo(Math.PI * 2, 12); }
    for (const arc of drawnArcs({ ...spec, progress: 0.2 })) expect(arc.r).toBeCloseTo(180, 9);
  });
});
