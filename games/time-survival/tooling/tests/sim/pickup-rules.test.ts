import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createRunSimulation } from '../../../cocos/time-survival/assets/scripts/core/sim/index';
import type { RunEventView, RunSnapshot, SimulationHandle } from '../../../cocos/time-survival/assets/scripts/core/sim/index';
import { createSimContent } from '../../../cocos/time-survival/assets/scripts/core/sim/content';
import { arenaContent } from './arena';

const idle = { x: 0, y: 0 };
const projectRoot = resolve(__dirname, '../../..');

function pickupSim(seed: number, content = arenaContent()): SimulationHandle {
  const sim = createRunSimulation({ seed, stageId: 'S01', heroId: 'C02', content, startingWeapon: null });
  sim.debugSetSpawning(false);
  sim.debugGodMode(true);
  return sim;
}

function tickAndCollect(sim: SimulationHandle, ticks: number, input = idle): { snap: RunSnapshot; events: RunEventView[] } {
  const events: RunEventView[] = [];
  let snap = sim.snapshot();
  events.push(...snap.events);
  for (let i = 0; i < ticks; i++) {
    sim.tick(input);
    snap = sim.snapshot();
    events.push(...snap.events);
  }
  return { snap, events };
}

describe('pickup rules: expanding default radius and keeping the unified collection contract', () => {
  it('uses a 160 default and content fallback, while config/items.json remains the pickup-radius source', () => {
    const builtin = pickupSim(101);
    expect(builtin.snapshot().player.stats.pickupRadius).toBe(160);
    expect(builtin.snapshot().mapId).toBe('M01');

    const rawItems: any = JSON.parse(readFileSync(resolve(projectRoot, 'config/items.json'), 'utf8'));
    expect(rawItems.shared_drop_rules.pickup_radius.base_px).toBe(160);
    expect(rawItems.shared_drop_rules.pickup_radius.max_px).toBe(240);
    const configured = pickupSim(102, createSimContent({ items: rawItems } as any));
    expect(configured.snapshot().player.stats.pickupRadius).toBe(160);

    const customItems: any = JSON.parse(JSON.stringify(rawItems));
    customItems.shared_drop_rules.pickup_radius.base_px = 200;
    const custom = pickupSim(103, createSimContent({ items: customItems } as any));
    expect(custom.snapshot().player.stats.pickupRadius).toBe(200);
  });

  it('keeps attracted ITEM01 and ITEM02 flying after the player leaves the radius, including the inclusive boundary', () => {
    const sim = pickupSim(111);
    let s = sim.snapshot();
    expect(s.player.x).toBe(100);
    expect(s.player.y).toBe(100);
    expect(s.player.stats.pickupRadius).toBe(160);

    // 140 is inside the default radius. The first tick marks the orb attracted and moves it 7 px toward the player.
    const orbId = sim.debugAddPickup('ITEM01', 240, 100, 3);
    expect(orbId).toBeGreaterThanOrEqual(0);
    let out = tickAndCollect(sim, 1);
    s = out.snap;
    expect(s.pickups).toHaveLength(1);
    expect(s.pickups[0]!.x).toBeCloseTo(233, 8);

    // Teleporting outside 160 proves stickiness: without the attracted bit this tick would leave the orb at 233.
    sim.debugSetPlayerPos(400, 100);
    out = tickAndCollect(sim, 1);
    s = out.snap;
    expect(s.pickups).toHaveLength(1);
    expect(s.pickups[0]!.x).toBeCloseTo(240, 8);
    out = tickAndCollect(sim, 30);
    s = out.snap;
    expect(s.pickups).toHaveLength(0);
    expect(s.player.xp).toBe(3);
    expect(s.player.x).toBe(400);

    // Exactly 160 from the player is inside (inclusive), so a gold pickup is attracted from the boundary too.
    const goldId = sim.debugAddPickup('ITEM02', 560, 100, 10);
    expect(goldId).toBeGreaterThanOrEqual(0);
    out = tickAndCollect(sim, 1);
    s = out.snap;
    expect(s.pickups).toHaveLength(1);
    expect(s.pickups[0]!.x).toBeCloseTo(553, 8);
    sim.debugSetPlayerPos(100, 100);
    out = tickAndCollect(sim, 1);
    s = out.snap;
    expect(s.pickups).toHaveLength(1);
    expect(s.pickups[0]!.x).toBeCloseTo(546, 8);
    out = tickAndCollect(sim, 80);
    s = out.snap;
    expect(s.pickups).toHaveLength(0);
    expect(s.player.gold).toBe(10);
  });

  it('auto-triggers non-chest consumables exactly once inside the radius, while chests still require contact', () => {
    const sim = pickupSim(121);
    sim.debugAddPickup('ITEM03', 250, 100, 0);
    let out = tickAndCollect(sim, 1);
    expect(out.snap.pickups).toHaveLength(0);
    expect(out.events.filter(e => e.type === 'pickup' && e.key === 'ITEM03')).toHaveLength(1);
    out = tickAndCollect(sim, 6);
    expect(out.events.filter(e => e.type === 'pickup' && e.key === 'ITEM03')).toHaveLength(0);
    expect(out.snap.player.hp).toBe(out.snap.player.maxHp);

    sim.debugAddPickup('ITEM05', 250, 100, 0);
    out = tickAndCollect(sim, 1);
    expect(out.snap.pickups).toHaveLength(0);
    expect(out.events.filter(e => e.type === 'pickup' && e.key === 'ITEM05')).toHaveLength(1);
    expect(out.events.filter(e => e.type === 'explosion' && e.key === 'ITEM05')).toHaveLength(1);
    out = tickAndCollect(sim, 6);
    expect(out.events.filter(e => e.type === 'pickup' && e.key === 'ITEM05')).toHaveLength(0);
    expect(out.events.filter(e => e.type === 'explosion' && e.key === 'ITEM05')).toHaveLength(0);

    // Distance 100 is inside 160 but outside contact (14 + 30), so ITEM06 must stay on the field.
    sim.debugAddPickup('ITEM06', 200, 100, 1);
    out = tickAndCollect(sim, 12);
    expect(out.snap.status).toBe('running');
    expect(out.snap.chests).toHaveLength(0);
    expect(out.snap.pickups.map(p => p.typeId)).toEqual(['ITEM06']);
    expect(out.snap.pickups[0]!.x).toBeCloseTo(200, 8);

    sim.debugSetPlayerPos(200, 100);
    out = tickAndCollect(sim, 1);
    expect(out.snap.status).toBe('chest');
    expect(out.snap.pickups).toHaveLength(0);
    // DEC-30: the opened chest leaves the world/snapshot; only the result contract remains.
    expect(out.snap.chests).toHaveLength(0);
    expect(out.snap.chestResult?.kind).toBe('CHEST01');

    // A concrete spawned chest (not only the ITEM06 carrier) also ignores proximity until contact.
    const chestSim = pickupSim(122);
    chestSim.debugSpawnChest('CHEST01', 100, 200);
    out = tickAndCollect(chestSim, 12);
    expect(out.snap.status).toBe('running');
    expect(out.snap.chests[0]!.opened).toBe(false);
    chestSim.debugSetPlayerPos(100, 200);
    out = tickAndCollect(chestSim, 1);
    expect(out.snap.status).toBe('chest');
    expect(out.snap.chests).toHaveLength(0);
  });

  it('ITEM04 auto-triggers inside the radius and collects only its ITEM01/ITEM02 rule targets, never other pickups', () => {
    const sim = pickupSim(131);
    sim.debugAddPickup('ITEM01', 400, 100, 2);
    sim.debugAddPickup('ITEM02', 410, 100, 5);
    sim.debugAddPickup('ITEM03', 420, 100, 0);
    sim.debugAddPickup('ITEM04', 430, 100, 0);
    sim.debugAddPickup('ITEM05', 440, 100, 0);
    sim.debugAddPickup('ITEM06', 450, 100, 1);
    expect(sim.snapshot().pickups).toHaveLength(6);

    // The trigger is 140 away (inside 160), so it fires automatically; the other pickups are 300+ away.
    sim.debugAddPickup('ITEM04', 240, 100, 0);
    let out = tickAndCollect(sim, 1);
    const s = out.snap;
    expect(s.status).toBe('running');
    expect(s.player.xp).toBe(2);
    expect(s.player.gold).toBe(5);
    expect(s.pickups.map(p => p.typeId).sort()).toEqual(['ITEM03', 'ITEM04', 'ITEM05', 'ITEM06']);
    expect(s.pickups.every(p => p.x >= 420)).toBe(true);
    expect(s.chests).toHaveLength(0);
    expect(s.player.hp).toBe(s.player.maxHp);
    expect(out.events.filter(e => e.type === 'pickup').map(e => e.key).sort()).toEqual(['ITEM01', 'ITEM02', 'ITEM04']);
    expect(out.events.some(e => e.type === 'explosion')).toBe(false);

    out = tickAndCollect(sim, 5);
    expect(out.snap.pickups.map(p => p.typeId).sort()).toEqual(['ITEM03', 'ITEM04', 'ITEM05', 'ITEM06']);
    expect(out.snap.player.xp).toBe(2);
    expect(out.snap.player.gold).toBe(5);
    expect(out.snap.player.hp).toBe(out.snap.player.maxHp);
    expect(out.snap.chests).toHaveLength(0);
  });

  it('keeps capped merges: a drop inside the radius attracts the merged stack and still triggers a merged consumable once', () => {
    const sim = pickupSim(141);
    for (let i = 0; i < 299; i++) expect(sim.debugAddPickup('ITEM02', 900, 100, 1)).toBeGreaterThanOrEqual(0);
    expect(sim.debugAddPickup('ITEM03', 900, 100, 0)).toBeGreaterThanOrEqual(0);
    expect(sim.snapshot().pickups).toHaveLength(300);

    // Both additions land 100 px from the player at full cap. They merge into same-type stacks at 900,100.
    expect(sim.debugAddPickup('ITEM02', 200, 100, 5)).toBeGreaterThanOrEqual(0);
    expect(sim.debugAddPickup('ITEM03', 200, 100, 0)).toBeGreaterThanOrEqual(0);
    expect(sim.snapshot().pickups).toHaveLength(300);

    let out = tickAndCollect(sim, 1);
    let s = out.snap;
    expect(s.pickups).toHaveLength(299);
    expect(s.pickups.filter(p => p.typeId === 'ITEM03')).toHaveLength(0);
    expect(out.events.filter(e => e.type === 'pickup' && e.key === 'ITEM03')).toHaveLength(1);
    const moving = s.pickups.filter(p => p.typeId === 'ITEM02' && p.x < 900);
    expect(moving).toHaveLength(1);
    expect(moving[0]!.x).toBeCloseTo(893, 8);
    expect(s.pickups.filter(p => p.typeId === 'ITEM02' && p.x === 900 && p.y === 100)).toHaveLength(298);

    // The attracted merged stack reaches the player with its original 1 + merged 5 gold; the other 298 remain untouched.
    let ticks = 1;
    while (s.player.gold === 0 && ticks < 140) {
      sim.tick(idle);
      s = sim.snapshot();
      ticks++;
    }
    expect(ticks).toBeLessThan(140);
    expect(s.player.gold).toBe(6);
    expect(s.player.xp).toBe(0);
    expect(s.pickups).toHaveLength(298);
    expect(s.pickups.every(p => p.x === 900 && p.y === 100 && p.typeId === 'ITEM02')).toBe(true);

    // Sweeping the remaining stacks confirms the grand total is intact: 299 original + 5 merged = 304.
    sim.debugAddPickup('ITEM04', s.player.x, s.player.y, 0);
    const swept = tickAndCollect(sim, 1).snap;
    expect(swept.player.gold).toBe(304);
    expect(swept.pickups).toHaveLength(0);
  });
});
