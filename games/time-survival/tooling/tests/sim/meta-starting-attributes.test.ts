import { describe, expect, it } from 'vitest';
import {
  createBuiltinContent, createRunSimulation,
  type RunSimulationOptions, type SimulationHandle, type StartingAttributes, type StartingAttributeKey,
} from '../../../cocos/time-survival/assets/scripts/core/sim/index';

const NEUTRAL: StartingAttributes = Object.freeze({
  ATTR_MAX_HP: 100, ATTR_RECOVERY: 0, ATTR_ARMOR: 0, ATTR_MOVE_SPEED: 100,
  ATTR_MIGHT: 100, ATTR_AREA: 100, ATTR_PROJECTILE_SPEED: 100, ATTR_DURATION: 100,
  ATTR_AMOUNT: 0, ATTR_COOLDOWN: 100, ATTR_LUCK: 100, ATTR_XP_GAIN: 100,
  ATTR_GREED: 100, ATTR_CURSE: 100, ATTR_PICKUP_RADIUS: 80, ATTR_REVIVAL: 0,
});
const NEUTRAL_STATS = {
  mightPct: 100, areaPct: 100, projSpeedPct: 100, durationPct: 100, amount: 0,
  cooldownPct: 100, luckPct: 100, greedPct: 100, xpGainPct: 100, cursePct: 100,
  pickupRadius: 80, recovery: 0, armor: 0, movePct: 100, revival: 0,
  attackRangePct: 100, attackSpeedPct: 100,
};
const ALL_MAX_UPGRADES: Record<string, number> = {
  U01: 5, U02: 5, U03: 3, U04: 4, U05: 5, U06: 4, U07: 3, U08: 4, U09: 3, U10: 3, U11: 1, U12: 5,
};
function attrs(over: Partial<Record<StartingAttributeKey, number>> = {}): StartingAttributes {
  return { ...NEUTRAL, ...over };
}
function make(over: Partial<RunSimulationOptions> = {}): SimulationHandle {
  return createRunSimulation({ seed: 20261223, stageId: 'S01', heroId: 'C02', ...over });
}

describe('startingAttributes: canonical MetaRuntime snapshot consumed by the run simulation', () => {
  it('maps all 16 ATTR_* values into the initial baseline, including HP and revives', () => {
    const snapshot = attrs({
      ATTR_MAX_HP: 137, ATTR_RECOVERY: 0.65, ATTR_ARMOR: 5, ATTR_MOVE_SPEED: 123,
      ATTR_MIGHT: 147, ATTR_AREA: 134, ATTR_PROJECTILE_SPEED: 116, ATTR_DURATION: 132,
      ATTR_AMOUNT: 2, ATTR_COOLDOWN: 83, ATTR_LUCK: 127, ATTR_XP_GAIN: 124,
      ATTR_GREED: 118, ATTR_CURSE: 133, ATTR_PICKUP_RADIUS: 151, ATTR_REVIVAL: 1,
    });
    const p = make({ startingAttributes: snapshot, permanentUpgrades: ALL_MAX_UPGRADES }).snapshot().player;
    expect(p.maxHp).toBe(137);
    expect(p.hp).toBe(137);
    expect(p.revives).toBe(1);
    expect(p.stats).toEqual({
      mightPct: 147, areaPct: 134, projSpeedPct: 116, durationPct: 132, amount: 2,
      cooldownPct: 83, luckPct: 127, greedPct: 118, xpGainPct: 124, cursePct: 133,
      pickupRadius: 151, recovery: 0.65, armor: 5, movePct: 123, revival: 1,
      attackRangePct: 100, attackSpeedPct: 100,
    });
    // The snapshot's cooldownPct (not the built-in 100 nor U08) feeds weapon cooldownMax.
    const neutral = make({ startingAttributes: attrs(), permanentUpgrades: ALL_MAX_UPGRADES }).snapshot().player;
    expect(p.weapons[0].id).toBe(neutral.weapons[0].id);
    expect(p.weapons[0].cooldownMax).toBeCloseTo(neutral.weapons[0].cooldownMax * 0.83, 8);
  });

  it('ignores every permanentUpgrades level when an explicit snapshot is supplied', () => {
    const snapshot = attrs({ ATTR_MAX_HP: 137, ATTR_MIGHT: 147, ATTR_RECOVERY: 0.65, ATTR_REVIVAL: 1 });
    const without = make({ startingAttributes: snapshot }).snapshot();
    const withMax = make({ startingAttributes: snapshot, permanentUpgrades: ALL_MAX_UPGRADES }).snapshot();
    expect(withMax).toEqual(without);
    expect(withMax.player.maxHp).toBe(137);
    expect(withMax.player.hp).toBe(137);
  });

  it('does not re-add built-in hero global traits (C01 XP, C02 HP/armor, C03 area/duration, C04 amount)', () => {
    for (const heroId of Object.keys(createBuiltinContent().heroes)) {
      const p = make({ heroId, startingWeapon: null, startingAttributes: attrs(), permanentUpgrades: ALL_MAX_UPGRADES }).snapshot().player;
      expect(p.maxHp, heroId).toBe(100);
      expect(p.hp, heroId).toBe(100);
      expect(p.revives, heroId).toBe(0);
      expect(p.stats, heroId).toEqual(NEUTRAL_STATS);
    }
  });

  it('keeps hero-local weapon traits: C05 CHAIN damage x1.15 and C06 GUN cooldown x0.9', () => {
    const firstW09Hit = (heroId: string, over: Partial<Record<StartingAttributeKey, number>> = {}, si01Level = 0): number => {
      const sim = make({ heroId, startingWeapon: null, startingAttributes: attrs(over), permanentUpgrades: ALL_MAX_UPGRADES });
      sim.debugSetSpawning(false); sim.debugGodMode(true); sim.debugGrantWeapon('W09', 1);
      if (si01Level > 0) sim.debugGrantPassive('SI01', si01Level);
      const p = sim.snapshot().player;
      sim.debugSpawnEnemy('E01', p.x + 110, p.y, { hp: 1_000_000, damage: 0, speed: 0 });
      for (let t = 0; t < 300; t++) {
        sim.tick({ x: 0, y: 0 });
        for (const e of sim.snapshot().events) if (e.type === 'hit' && e.key === 'W09') return e.amount ?? -1;
      }
      return -1;
    };
    expect(firstW09Hit('C05')).toBe(11); // floor(10 * 1.15)
    expect(firstW09Hit('C05', {}, 4)).toBe(16); // floor(10 * 1.15 * 1.4)
    expect(firstW09Hit('C05', { ATTR_MIGHT: 140 })).toBe(16); // floor(10 * 1.4 * 1.15)
    expect(firstW09Hit('C02')).toBe(10);
    const gun = make({ heroId: 'C06', startingAttributes: attrs(), permanentUpgrades: ALL_MAX_UPGRADES }).snapshot().player;
    const w10 = gun.weapons.find(w => w.id === 'W10')!;
    expect(w10.cooldownMax).toBeCloseTo(0.9 * 0.9, 8); // base * C06 GUN trait, no U08
    const slowerGun = make({ heroId: 'C06', startingAttributes: attrs({ ATTR_COOLDOWN: 83 }), permanentUpgrades: ALL_MAX_UPGRADES }).snapshot().player;
    expect(slowerGun.weapons.find(w => w.id === 'W10')!.cooldownMax).toBeCloseTo(0.9 * 0.83 * 0.9, 8);
  });

  it('layers in-run P01–P08 L4 passives over the snapshot baseline (mid-range case)', () => {
    const base = attrs({
      ATTR_MAX_HP: 111, ATTR_RECOVERY: 0.3, ATTR_ARMOR: 2, ATTR_MOVE_SPEED: 112,
      ATTR_MIGHT: 120, ATTR_AREA: 110, ATTR_PROJECTILE_SPEED: 105, ATTR_DURATION: 115,
      ATTR_AMOUNT: 1, ATTR_COOLDOWN: 85, ATTR_LUCK: 110, ATTR_XP_GAIN: 115,
      ATTR_GREED: 120, ATTR_CURSE: 130, ATTR_PICKUP_RADIUS: 96, ATTR_REVIVAL: 1,
    });
    const sim = make({ startingWeapon: null, startingAttributes: base, permanentUpgrades: ALL_MAX_UPGRADES });
    sim.debugSetSpawning(false); sim.debugGodMode(true);
    for (let i = 1; i <= 8; i++) sim.debugGrantPassive('P0' + i, 4);
    const p = sim.snapshot().player;
    expect(p.stats).toEqual({
      mightPct: 160, areaPct: 150, projSpeedPct: 145, durationPct: 195, amount: 3,
      cooldownPct: 61, luckPct: 150, greedPct: 160, xpGainPct: 115, cursePct: 130,
      pickupRadius: 96, recovery: 0.3, armor: 2, movePct: 112, revival: 1,
      attackRangePct: 100, attackSpeedPct: 100,
    });
    expect(p.maxHp).toBe(111);
    expect(p.hp).toBe(111);
    expect(p.revives).toBe(1);
  });

  it('applies docs/02 caps and cooldown/amount floors after passives over a high snapshot', () => {
    const high = attrs({
      ATTR_MIGHT: 280, ATTR_AREA: 240, ATTR_PROJECTILE_SPEED: 210, ATTR_DURATION: 230,
      ATTR_AMOUNT: 3, ATTR_COOLDOWN: 50, ATTR_LUCK: 190, ATTR_GREED: 250, ATTR_XP_GAIN: 210,
    });
    const sim = make({ startingWeapon: null, startingAttributes: high });
    for (let i = 1; i <= 8; i++) sim.debugGrantPassive('P0' + i, 4);
    const s = sim.snapshot().player.stats;
    expect(s.mightPct).toBe(300);
    expect(s.areaPct).toBe(250);
    expect(s.projSpeedPct).toBe(220);
    expect(s.durationPct).toBe(250);
    expect(s.amount).toBe(4);
    expect(s.cooldownPct).toBe(40);
    expect(s.luckPct).toBe(200);
    expect(s.greedPct).toBe(290);
    expect(s.xpGainPct).toBe(210);
  });

  it('consumes data-driven passive curse effects (add_percent/add_flat) and caps curse at 150', () => {
    const content = createBuiltinContent();
    content.passives.P99 = {
      id: 'P99', name: 'Curse probe', effect: 'greed', perLevel: 0, maxLevel: 1, exclusive: false, description: '',
      levels: [{ level: 1, effects: [
        { attribute: 'ATTR_CURSE', operation: 'add_percent', value: 0.25 },
        { attribute: 'ATTR_CURSE', operation: 'add_flat', value: 3 },
      ] }],
    };
    const sim = make({ content, startingWeapon: null, startingAttributes: attrs({ ATTR_CURSE: 145 }) });
    sim.debugGrantPassive('P99', 1);
    expect(sim.snapshot().player.stats.cursePct).toBe(150); // 145 + 25 + 3, clamped to 150
  });

  it('copies/freeze-safely snapshots once and rejects malformed snapshots', () => {
    const input = { ...attrs({ ATTR_MAX_HP: 77, ATTR_MIGHT: 171 }) };
    const sim = make({ startingWeapon: null, startingAttributes: input });
    input.ATTR_MAX_HP = 999; input.ATTR_MIGHT = 999;
    const p = sim.snapshot().player;
    expect(p.maxHp).toBe(77);
    expect(p.stats.mightPct).toBe(171);
    expect(() => make({ startingAttributes: Object.freeze(attrs({ ATTR_MIGHT: 171 })) })).not.toThrow();
    expect(() => make({ startingAttributes: null as unknown as StartingAttributes })).toThrow(/startingAttributes/);
    expect(() => make({ startingAttributes: [] as unknown as StartingAttributes })).toThrow(/startingAttributes/);
    const missing = { ...attrs() } as Record<string, number>;
    delete missing.ATTR_CURSE;
    expect(() => make({ startingAttributes: missing as unknown as StartingAttributes })).toThrow(/ATTR_CURSE/);
    for (const bad of [NaN, Infinity, -Infinity, '100', undefined]) {
      expect(() => make({ startingAttributes: { ...attrs(), ATTR_MIGHT: bad as unknown as number } })).toThrow(/ATTR_MIGHT/);
    }
  });

  it('preserves the legacy builtin baseline when startingAttributes is omitted', () => {
    const base = make({ startingWeapon: null }).snapshot().player;
    expect(base.maxHp).toBe(120); // C02 built-in hp
    expect(base.hp).toBe(120);
    expect(base.revives).toBe(0);
    expect(base.stats).toMatchObject({ armor: 1, mightPct: 100, areaPct: 100, cooldownPct: 100, recovery: 0 });
    const maxed = make({ startingWeapon: null, permanentUpgrades: ALL_MAX_UPGRADES }).snapshot().player;
    expect(maxed.maxHp).toBe(170); // C02 120 + U01 max 50
    expect(maxed.hp).toBe(170);
    expect(maxed.revives).toBe(1);
    expect(maxed.stats.recovery).toBe(1); // U02 max 5 * 0.2
    expect(maxed.stats.armor).toBe(4); // C02 1 + U03 max 3
    expect(maxed.stats.mightPct).toBe(125);
    expect(maxed.stats.areaPct).toBe(120);
    expect(maxed.stats.projSpeedPct).toBe(115);
    expect(maxed.stats.cooldownPct).toBe(88);
    expect(maxed.stats.luckPct).toBe(115);
    expect(maxed.stats.xpGainPct).toBe(115);
    expect(maxed.stats.greedPct).toBe(115);
    expect(maxed.stats.cursePct).toBe(150); // U12 max 5 * 10, capped at 150
    expect(maxed.stats.movePct).toBe(112);
    expect(maxed.stats.pickupRadius).toBeCloseTo(208, 8);
    expect(maxed.stats.durationPct).toBe(100);
    expect(maxed.stats.amount).toBe(0);
  });

  it('feeds snapshot XP_GAIN, GREED and pickup radius into live pickup collection', () => {
    const sim = make({ startingWeapon: null, startingAttributes: attrs({ ATTR_XP_GAIN: 150, ATTR_GREED: 118 }), permanentUpgrades: ALL_MAX_UPGRADES });
    sim.debugSetSpawning(false); sim.debugGodMode(true);
    const p = sim.snapshot().player;
    sim.debugAddPickup('ITEM01', p.x, p.y, 3);
    sim.tick({ x: 0, y: 0 });
    let s = sim.snapshot();
    expect(s.player.xp).toBe(4); // floor(3 * 1.50); U10's xpGain is ignored
    expect(s.player.level).toBe(1);
    sim.debugAddPickup('ITEM02', p.x, p.y, 10);
    sim.tick({ x: 0, y: 0 });
    s = sim.snapshot();
    expect(s.player.gold).toBe(11); // floor(10 * 1.18)
    const magnet = make({ startingWeapon: null, startingAttributes: attrs({ ATTR_PICKUP_RADIUS: 151 }), permanentUpgrades: ALL_MAX_UPGRADES });
    magnet.debugSetSpawning(false); magnet.debugGodMode(true);
    const mp = magnet.snapshot().player;
    const id = magnet.debugAddPickup('ITEM01', mp.x + 120, mp.y, 1);
    const before = magnet.snapshot().pickups.find(q => q.id === id)!;
    magnet.tick({ x: 0, y: 0 });
    const after = magnet.snapshot().pickups.find(q => q.id === id)!;
    expect(after.x).toBeCloseTo(before.x - 7, 5); // 420 px/s * dt, drawn by snapshot pickupRadius 151
    const plain = make({ startingWeapon: null, startingAttributes: attrs(), permanentUpgrades: ALL_MAX_UPGRADES });
    plain.debugSetSpawning(false); plain.debugGodMode(true);
    const pp = plain.snapshot().player;
    const pid = plain.debugAddPickup('ITEM01', pp.x + 120, pp.y, 1);
    const pbefore = plain.snapshot().pickups.find(q => q.id === pid)!;
    plain.tick({ x: 0, y: 0 });
    const pafter = plain.snapshot().pickups.find(q => q.id === pid)!;
    expect(pafter.x).toBeCloseTo(pbefore.x, 8); // outside snapshot pickupRadius 80
  });

  it('feeds snapshot curse into deterministic enemy stat scaling', () => {
    const content = createBuiltinContent();
    const baseHp = Math.round(content.enemies.E01.hp * content.stages.S01.modifiers.hp);
    const normal = make({ content, startingWeapon: null, startingAttributes: attrs() });
    normal.debugSetSpawning(false); normal.debugGodMode(true);
    normal.debugSpawnEnemy('E01', 2100, 1200);
    expect(normal.snapshot().enemies[0].maxHp).toBe(baseHp);
    const cursed = make({ content, startingWeapon: null, startingAttributes: attrs({ ATTR_CURSE: 133 }) });
    cursed.debugSetSpawning(false); cursed.debugGodMode(true);
    cursed.debugSpawnEnemy('E01', 2100, 1200);
    expect(cursed.snapshot().enemies[0].maxHp).toBe(Math.round(content.enemies.E01.hp * content.stages.S01.modifiers.hp * 1.33));
  });
});
