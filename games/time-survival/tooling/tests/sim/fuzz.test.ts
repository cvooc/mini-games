import { describe, expect, it } from 'vitest';
import { createRunSimulation } from '../../../cocos/time-survival/assets/scripts/core/sim/index';
import type { RunSnapshot, SimulationHandle } from '../../../cocos/time-survival/assets/scripts/core/sim/index';

function scriptedInputs(count: number, seed: number): { x: number; y: number }[] {
  let st = seed >>> 0;
  const next = () => { st = (Math.imul(st, 1664525) + 1013904223) >>> 0; return st / 4294967296; };
  const out: { x: number; y: number }[] = [];
  let angle = 0;
  for (let i = 0; i < count; i++) {
    if (i % 45 === 0) angle = next() * Math.PI * 2;
    out.push({ x: Math.cos(angle), y: Math.sin(angle) });
  }
  return out;
}

function resolveModals(sim: SimulationHandle, start: RunSnapshot) {
  let s = start; let choices = 0; let chests = 0; let adRevives = 0; let gaveUp = false; let guard = 0;
  while (guard++ < 100) {
    if (s.status === 'upgrade') {
      const card = s.cards.find(c => c.kind === 'weapon' || c.kind === 'passive') ?? s.cards[0];
      if (!card) throw new Error('upgrade modal has no cards');
      sim.chooseCard(card.key); choices++; s = sim.snapshot(); continue;
    }
    if (s.status === 'chest') { sim.confirmChest(); chests++; s = sim.snapshot(); continue; }
    if (s.status === 'dead-offer') {
      if (s.adReviveAvailable) { sim.applyAdRevive(); adRevives++; }
      else { sim.giveUpDeathOffer(); gaveUp = true; }
      s = sim.snapshot(); continue;
    }
    break;
  }
  return { snap: s, choices, chests, adRevives, gaveUp };
}

function quickDigest(s: RunSnapshot): string {
  const ev = s.events.reduce((h, e) => (Math.imul(h, 31) + e.id * 17 + (e.amount ?? 0)) | 0, 7);
  return [s.status, s.time, s.player.x, s.player.y, s.player.hp, s.player.level, s.player.gold,
    s.enemies.length, s.projectiles.length, s.zones.length, s.pickups.length, s.events.length, ev].join('|');
}

function checkInvariants(s: RunSnapshot): void {
  expect(Number.isFinite(s.time)).toBe(true);
  expect(s.time).toBeGreaterThanOrEqual(0);
  expect(s.time).toBeLessThanOrEqual(s.duration + 1e-6);
  expect(s.bossTimer).toBeGreaterThanOrEqual(0);
  expect(s.bossTimer).toBeLessThanOrEqual(s.duration + 1e-6);
  expect(Number.isFinite(s.cameraX)).toBe(true);
  expect(Number.isFinite(s.cameraY)).toBe(true);
  const p = s.player;
  expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
  // DEC-28: production stages use infinite open ground; the camera/movement origin is not a wall.
  expect(s.world.infinite).toBe(true);
  expect(s.world.width).toBeGreaterThan(0); expect(s.world.height).toBeGreaterThan(0);
  expect(Number.isFinite(p.hp)).toBe(true);
  expect(p.hp).toBeGreaterThanOrEqual(0); expect(p.hp).toBeLessThanOrEqual(p.maxHp + 1e-6);
  expect(p.invulnerable).toBeGreaterThanOrEqual(0); expect(p.invulnerable).toBeLessThanOrEqual(1.5 + 1e-6);
  expect(p.level).toBeGreaterThanOrEqual(1);
  expect(p.xp).toBeGreaterThanOrEqual(0); expect(p.xpNeed).toBeGreaterThan(0);
  expect(p.weapons.length).toBeLessThanOrEqual(5);
  expect(p.passives.length).toBeLessThanOrEqual(4);
  expect(new Set(p.weapons.map(w => w.id)).size).toBe(p.weapons.length);
  expect(new Set(p.passives.map(x => x.id)).size).toBe(p.passives.length);
  expect(p.resources.reroll).toBeGreaterThanOrEqual(0);
  expect(p.resources.skip).toBeGreaterThanOrEqual(0);
  expect(p.resources.banish).toBeGreaterThanOrEqual(0);
  expect(p.revives).toBeGreaterThanOrEqual(0);
  for (const v of Object.values(p.stats)) expect(Number.isFinite(v)).toBe(true);
  for (const w of p.weapons) { expect(w.level).toBeGreaterThanOrEqual(1); expect(Number.isFinite(w.cooldown)).toBe(true); }
  for (const x of p.passives) expect(x.level).toBeGreaterThanOrEqual(1);
  expect(s.enemies.length).toBeLessThanOrEqual(220);
  const eids = new Set<number>();
  for (const e of s.enemies) {
    expect(eids.has(e.id)).toBe(false); eids.add(e.id);
    expect(Number.isFinite(e.x) && Number.isFinite(e.y)).toBe(true);
    expect(Number.isFinite(e.hp)).toBe(true);
    expect(e.hp).toBeGreaterThanOrEqual(0); expect(e.hp).toBeLessThanOrEqual(e.maxHp + 1e-6);
    expect(Number.isFinite(e.radius)).toBe(true); expect(e.radius).toBeGreaterThan(0);
  }
  expect(s.projectiles.length).toBeLessThanOrEqual(420);
  expect(s.projectiles.filter(q => q.owner === 'player').length).toBeLessThanOrEqual(300);
  expect(s.projectiles.filter(q => q.owner === 'enemy').length).toBeLessThanOrEqual(120);
  for (const q of s.projectiles) expect(Number.isFinite(q.x) && Number.isFinite(q.y)).toBe(true);
  expect(s.zones.length).toBeLessThanOrEqual(40);
  expect(s.pickups.length).toBeLessThanOrEqual(300);
  for (const z of s.zones) expect(Number.isFinite(z.x) && Number.isFinite(z.y)).toBe(true);
  for (const o of s.obstacles) if (o.hp !== undefined) expect(o.hp).toBeGreaterThanOrEqual(0);
  expect(s.pendingUpgrades).toBeGreaterThanOrEqual(0);
  if (s.status === 'upgrade') {
    expect(s.cards.length).toBe(3); expect(s.chestResult).toBeNull(); expect(s.pendingUpgrades).toBeGreaterThanOrEqual(1);
  } else {
    expect(s.cards.length).toBe(0);
  }
  if (s.status === 'chest') expect(s.chestResult).not.toBeNull();
  else expect(s.chestResult).toBeNull();
  if (s.status === 'victory' || s.status === 'failed') {
    expect(s.result).not.toBeNull(); expect(s.result?.outcome).toBe(s.status);
    expect(s.result?.timeSurvived).toBeLessThanOrEqual(s.duration + 1e-6);
  } else expect(s.result).toBeNull();
  if (s.adReviveAvailable) expect(s.status).toBe('dead-offer');
  expect(['running', 'upgrade', 'chest', 'dead-offer', 'victory', 'failed']).toContain(s.status);
}

describe('simulation fuzz and invariants', () => {
  it('same seed, inputs and modal choices stay deterministic for 40 seconds of play', () => {
    const a = createRunSimulation({ seed: 2468, stageId: 'S01', heroId: 'C02' });
    const b = createRunSimulation({ seed: 2468, stageId: 'S01', heroId: 'C02' });
    a.debugGodMode(true); b.debugGodMode(true);
    const inputs = scriptedInputs(2400, 99);
    let sa = a.snapshot(); let sb = b.snapshot();
    expect(sa).toEqual(sb);
    for (let i = 0; i < inputs.length; i++) {
      a.tick(inputs[i]); b.tick(inputs[i]);
      sa = a.snapshot(); sb = b.snapshot();
      if (i % 30 === 0) expect(sa).toEqual(sb); else expect(quickDigest(sa)).toBe(quickDigest(sb));
      sa = resolveModals(a, sa).snap; sb = resolveModals(b, sb).snap;
      if (i % 30 === 0) expect(sa).toEqual(sb); else expect(quickDigest(sa)).toBe(quickDigest(sb));
      if (i % 10 === 0) checkInvariants(sa);
    }
    checkInvariants(sa);
    expect(sa.status).toBe('running');
    expect(sb.status).toBe('running');
    expect(sa.player.kills).toBe(sb.player.kills);
    expect(sa).toEqual(sb);
  });

  it('keeps all bounds, caps and modal invariants across stages, heroes and random move scripts', () => {
    const configs = [
      { seed: 301, stageId: 'S01', heroId: 'C02', ticks: 6000, god: true },
      { seed: 302, stageId: 'S02', heroId: 'C03', ticks: 4500, god: true },
      { seed: 303, stageId: 'S03', heroId: 'C06', ticks: 4500, god: true },
      { seed: 304, stageId: 'S01', heroId: 'C05', ticks: 4500, god: true },
      { seed: 305, stageId: 'S01', heroId: 'C04', ticks: 3000, god: true },
      { seed: 306, stageId: 'S01', heroId: 'C01', ticks: 1800, god: false },
    ];
    for (const cfg of configs) {
      const sim = createRunSimulation({ seed: cfg.seed, stageId: cfg.stageId, heroId: cfg.heroId });
      if (cfg.god) sim.debugGodMode(true);
      const inputs = scriptedInputs(cfg.ticks, cfg.seed * 13 + 5);
      let s = sim.snapshot();
      let sawEnemy = false;
      for (let i = 0; i < cfg.ticks; i++) {
        sim.tick(inputs[i]); s = sim.snapshot();
        s = resolveModals(sim, s).snap;
        if (s.enemies.length > 0) sawEnemy = true;
        if (i % 7 === 0 || s.status !== 'running') checkInvariants(s);
        if (s.status === 'victory' || s.status === 'failed') break;
      }
      checkInvariants(s);
      expect(['running', 'victory', 'failed']).toContain(s.status);
      expect(sawEnemy).toBe(true);
      expect(s.stageId).toBe(cfg.stageId);
      expect(s.heroId).toBe(cfg.heroId);
    }
  });

  it('a full scripted S01 run with auto-picked cards reaches victory at the unified 20:00 time limit', () => {
    const sim = createRunSimulation({ seed: 9001, stageId: 'S01', heroId: 'C02' });
    sim.debugGodMode(true);
    const inputs = scriptedInputs(72020, 123);
    let s = sim.snapshot();
    let choices = 0; let chests = 0; let adRevives = 0; let victoryTick = -1;
    for (let i = 0; i < inputs.length; i++) {
      sim.tick(inputs[i]); s = sim.snapshot();
      const r = resolveModals(sim, s); s = r.snap; choices += r.choices; chests += r.chests; adRevives += r.adRevives;
      if (i % 600 === 599) checkInvariants(s);
      if (s.status === 'victory') { victoryTick = i + 1; break; }
      if (s.status === 'failed' || s.status === 'dead-offer') break;
    }
    checkInvariants(s);
    expect(s.status).toBe('victory');
    expect(victoryTick).toBeGreaterThan(0);
    expect(victoryTick).toBeLessThanOrEqual(72020);
    expect(s.time).toBe(1200);
    expect(s.duration).toBe(1200);
    expect(s.bossTimer).toBe(0);
    expect(s.result?.outcome).toBe('victory');
    expect(s.result?.duration).toBe(1200);
    expect(s.result?.timeSurvived).toBe(1200);
    expect(s.result?.stageId).toBe('S01');
    expect(s.result?.usedRevive).toBe(false);
    expect(s.result?.usedAdRevive).toBe(false);
    expect(s.player.kills).toBeGreaterThan(0);
    expect(choices).toBeGreaterThan(0);
    expect(adRevives).toBe(0);
    expect(chests).toBeGreaterThanOrEqual(0);
    const t = s.time; sim.tick(inputs[0]); s = sim.snapshot();
    expect(s.time).toBe(t);
    expect(s.status).toBe('victory');
  });
});
