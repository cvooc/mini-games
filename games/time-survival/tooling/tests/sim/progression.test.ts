import { describe, it, expect } from 'vitest';
import { createBuiltinContent, type SimulationHandle, type RunSnapshot } from '../../../cocos/time-survival/assets/scripts/core/sim/index';
import { makeSim, tickN } from './helpers';

const CONTENT = createBuiltinContent();
const BASE_WEAPONS = Object.keys(CONTENT.weapons).filter(id => !CONTENT.weapons[id].evolved);
const PASSIVES = Object.keys(CONTENT.passives).filter(id => !CONTENT.passives[id].exclusive);
const TRAINING_ATTRIBUTES = [
  'ATTR_MAX_HP', 'ATTR_RECOVERY', 'ATTR_ARMOR', 'ATTR_MOVE_SPEED', 'ATTR_MIGHT', 'ATTR_AREA',
  'ATTR_PROJECTILE_SPEED', 'ATTR_DURATION', 'ATTR_AMOUNT', 'ATTR_COOLDOWN', 'ATTR_LUCK', 'ATTR_XP_GAIN',
  'ATTR_GREED', 'ATTR_CURSE', 'ATTR_PICKUP_RADIUS', 'ATTR_REVIVAL', 'ATTR_ATTACK_RANGE', 'ATTR_ATTACK_SPEED',
];

/** Configure a hero with no weapon candidates and every passive already at max: all draft/chest offers become fallbacks. */
function makeEmptyPool(seed: number, resources?: { reroll?: number; skip?: number; banish?: number }): SimulationHandle {
  const sim = makeSim({ seed, heroId: 'C01', startingWeapon: null, unlockedWeapons: [], resources });
  sim.debugSetSpawning(false);
  for (const id of PASSIVES) sim.debugGrantPassive(id, 4);
  return sim;
}

/** No weapon/passive candidates AND every one of the 18 training attributes has reached its cap. */
function makeExhaustedPool(seed: number, resources?: { reroll?: number; skip?: number; banish?: number }): SimulationHandle {
  const sim = makeEmptyPool(seed, resources);
  for (const id of TRAINING_ATTRIBUTES) sim.debugGrantTraining(id, 200);
  return sim;
}

describe('XP, levels and the upgrade queue', () => {
  it('grants levels at the documented XP thresholds and pauses in upgrade state', () => {
    const sim = makeSim({ seed: 11 });
    sim.debugGrantXp(4);
    let s = sim.snapshot();
    expect([s.status, s.player.level, s.player.xp, s.player.xpNeed]).toEqual(['running', 1, 4, 5]);
    sim.debugGrantXp(1);
    s = sim.snapshot();
    expect(s.status).toBe('upgrade');
    expect(s.player.level).toBe(2);
    expect(s.player.xp).toBe(0);
    expect(s.player.xpNeed).toBe(10);
    expect(s.pendingUpgrades).toBe(1);
    expect(s.cards.length).toBe(3);
    const badKey = s.cards[0].key;
    sim.chooseCard('not-a-card');
    expect(sim.snapshot().status).toBe('upgrade');
    sim.chooseCard(badKey);
    s = sim.snapshot();
    expect(s.status).toBe('running');
    expect(s.pendingUpgrades).toBe(0);
    expect(s.cards).toEqual([]);
  });

  it('queues multiple level-ups from one XP grant and opens one draft per pending level', () => {
    const sim = makeSim({ seed: 12 });
    sim.debugGrantXp(5);
    expect(sim.snapshot().status).toBe('upgrade');
    sim.chooseCard(sim.snapshot().cards[0].key);
    // level 2 -> 4 needs 10 + 15 = 25 XP in one grant
    sim.debugGrantXp(25);
    let s = sim.snapshot();
    expect(s.player.level).toBe(4);
    expect(s.player.xp).toBe(0);
    expect(s.player.xpNeed).toBe(20);
    expect(s.pendingUpgrades).toBe(2);
    const keyA = s.cards[0].key;
    sim.chooseCard(keyA);
    s = sim.snapshot();
    expect(s.status).toBe('upgrade');
    expect(s.pendingUpgrades).toBe(1);
    expect(s.cards.length).toBe(3);
    expect(s.cards.some(c => c.key === keyA)).toBe(false);
    sim.chooseCard(s.cards[0].key);
    s = sim.snapshot();
    expect(s.status).toBe('running');
    expect(s.pendingUpgrades).toBe(0);
  });

  it('uses the staged XP curve (5,10,... and +10/+15/+20 per level brackets)', () => {
    const sim = makeSim({ seed: 13 });
    sim.debugGrantXp(5); sim.chooseCard(sim.snapshot().cards[0].key);
    expect(sim.snapshot().player.xpNeed).toBe(10);
    sim.debugGrantXp(10); sim.chooseCard(sim.snapshot().cards[0].key);
    expect(sim.snapshot().player.xpNeed).toBe(15);
    // jump to level 10 boundary: need 15+20+25+30+35+40+45 = 210 from level 4
    sim.debugGrantXp(210);
    const s = sim.snapshot();
    expect(s.player.level).toBe(10);
    expect(s.player.xpNeed).toBe(60);
    expect(s.pendingUpgrades).toBe(7);
    for (let i = 0; i < 7; i++) sim.chooseCard(sim.snapshot().cards[0].key);
    expect(sim.snapshot().status).toBe('running');
  });

  it('applies the hero XP multiplier on pickup XP (C01 +10%)', () => {
    const c01 = makeSim({ seed: 14, heroId: 'C01' });
    expect(c01.snapshot().player.stats.xpGainPct).toBeCloseTo(110, 6);
    c01.debugAddPickup('ITEM01', c01.snapshot().player.x, c01.snapshot().player.y, 10);
    c01.tick({ x: 0, y: 0 });
    const a = c01.snapshot();
    expect(a.player.level).toBe(2);
    expect(a.player.xp).toBe(6); // floor(10 * 1.10) = 11 -> 11 - 5 spent on reaching level 2
    const c02 = makeSim({ seed: 14, heroId: 'C02' });
    c02.debugAddPickup('ITEM01', c02.snapshot().player.x, c02.snapshot().player.y, 10);
    c02.tick({ x: 0, y: 0 });
    const b = c02.snapshot();
    expect(b.player.level).toBe(2);
    expect(b.player.xp).toBe(5);
  });
});

describe('three-card draft: pools, weights, tags and slot limits', () => {
  it('offers 3 unique legal cards from the hero pool with coherent new/upgrade tags', () => {
    const unlocked = [...BASE_WEAPONS];
    let sawUpgradeW01 = false, sawUpgradeP01 = false, sawNew = false;
    for (let seed = 1; seed <= 30; seed++) {
      const sim = makeSim({ seed, heroId: 'C02', startingWeapon: null, unlockedWeapons: unlocked });
      sim.debugGrantWeapon('W01', 1);
      sim.debugGrantPassive('P01', 1);
      sim.debugGrantXp(5);
      const s = sim.snapshot();
      expect(s.cards.length).toBe(3);
      const keys = s.cards.map(c => c.key);
      expect(new Set(keys).size).toBe(3);
      const items = s.cards.filter(c => c.itemId).map(c => c.itemId);
      expect(new Set(items).size).toBe(items.length);
      for (const c of s.cards) {
        expect(c.key).toBeTruthy();
        expect(c.tag).not.toBe('fallback');
        if (c.kind === 'weapon') {
          expect(c.title).toBeTruthy(); expect(c.description).toBeTruthy(); expect(c.subtitle).toBeTruthy();
          expect(CONTENT.heroes.C02.weaponPool).toContain(c.itemId);
          expect(CONTENT.weapons[c.itemId!].evolved).toBeFalsy();
          if (c.itemId === 'W01') { expect(c.tag).toBe('upgrade'); expect(c.nextLevel).toBe(2); sawUpgradeW01 = true; }
          else { expect(c.tag).toBe('new'); expect(c.nextLevel).toBe(1); sawNew = true; }
        } else if (c.kind === 'passive') {
          expect(c.title).toBeTruthy(); expect(c.description).toBeTruthy(); expect(c.subtitle).toBeTruthy();
          expect(CONTENT.heroes.C02.passivePool).toContain(c.itemId);
          if (c.itemId === 'P01') { expect(c.tag).toBe('upgrade'); expect(c.nextLevel).toBe(2); sawUpgradeP01 = true; }
          else { expect(c.tag).toBe('new'); expect(c.nextLevel).toBe(1); sawNew = true; }
        } else if (c.kind === 'training') {
          expect(TRAINING_ATTRIBUTES).toContain(c.itemId);
          expect(c.tag).toBe('new');
          expect(c.nextLevel).toBe(1);
          expect(c.title).toBe(''); expect(c.description).toBe(''); expect(c.subtitle).toBe('');
          sawNew = true;
        } else { throw new Error('unexpected fallback while legal candidates exist'); }
      }
    }
    expect(sawUpgradeW01).toBe(true); expect(sawUpgradeP01).toBe(true); expect(sawNew).toBe(true);
  });

  it('gives owned (upgrade) candidates a higher draw weight than new candidates', () => {
    // Deterministic statistical check over many fixed seeds: holding W01 and P01 must show up more often than a single new item.
    const counts: Record<string, number> = {};
    const SEEDS = 1000;
    for (let seed = 1; seed <= SEEDS; seed++) {
      const sim = makeSim({ seed, heroId: 'C02', startingWeapon: null, unlockedWeapons: [...BASE_WEAPONS] });
      sim.debugGrantWeapon('W01', 1); sim.debugGrantPassive('P01', 1); sim.debugGrantXp(5);
      for (const c of sim.snapshot().cards) if (c.itemId) counts[c.itemId] = (counts[c.itemId] ?? 0) + 1;
    }
    expect(counts.W01).toBeGreaterThan(counts.W02);
    expect(counts.P01).toBeGreaterThan(counts.P02);
    // both upgrade candidates together should clearly beat any single new card
    expect((counts.W01 ?? 0) + (counts.P01 ?? 0)).toBeGreaterThan((counts.W02 ?? 0) * 1.5);
  });

  it('respects 5 weapon slots and 4 passive slots while keeping all 18 shared training cards available', () => {
    const unlocked = [...BASE_WEAPONS];
    for (let seed = 21; seed <= 25; seed++) {
      const sim = makeSim({ seed, heroId: 'C02', startingWeapon: null, unlockedWeapons: unlocked });
      for (const id of ['W01', 'W02', 'W03', 'W04', 'W05']) sim.debugGrantWeapon(id, 1);
      for (const id of ['P01', 'P02', 'P03', 'P04']) sim.debugGrantPassive(id, 1);
      expect(sim.snapshot().player.weapons.length).toBe(5);
      expect(sim.snapshot().player.passives.length).toBe(4);
      sim.debugGrantXp(5);
      const s = sim.snapshot();
      expect(s.cards).toHaveLength(3);
      expect(s.cards.every(c => c.tag !== 'fallback')).toBe(true);
      for (const c of s.cards) {
        if (c.kind === 'weapon') { expect(['W01', 'W02', 'W03', 'W04', 'W05']).toContain(c.itemId); expect(c.tag).toBe('upgrade'); }
        else if (c.kind === 'passive') { expect(['P01', 'P02', 'P03', 'P04']).toContain(c.itemId); expect(c.tag).toBe('upgrade'); }
        else if (c.kind === 'training') { expect(TRAINING_ATTRIBUTES).toContain(c.itemId); }
        else throw new Error('fallback offered although upgrade/training candidates exist');
      }
    }
  });

  it('C05 drafts only from W09 + SI01–SI04 or shared ATTR training, never from the generic passive pool', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const sim = makeSim({ seed, heroId: 'C05', unlockedWeapons: [...BASE_WEAPONS] });
      sim.debugGrantXp(5);
      const s = sim.snapshot();
      expect(s.cards.length).toBe(3);
      for (const c of s.cards) {
        if (c.kind === 'training') { expect(TRAINING_ATTRIBUTES).toContain(c.itemId); continue; }
        expect(c.kind === 'weapon' || c.kind === 'passive').toBe(true);
        expect(['W09', 'SI01', 'SI02', 'SI03', 'SI04']).toContain(c.itemId);
        if (c.itemId !== 'W09') expect(c.kind).toBe('passive');
      }
    }
  });

  it('C06 drafts only from W10–W17 + P01–P08', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const sim = makeSim({ seed, heroId: 'C06', unlockedWeapons: [...BASE_WEAPONS] });
      sim.debugGrantXp(5);
      for (const c of sim.snapshot().cards) {
        expect(c.itemId).toBeTruthy();
        const allowed = CONTENT.heroes.C06.weaponPool.includes(c.itemId!) || CONTENT.heroes.C06.passivePool.includes(c.itemId!)
          || (c.kind === 'training' && TRAINING_ATTRIBUTES.includes(c.itemId!));
        expect(allowed).toBe(true);
      }
    }
  });

  it('falls back to heal/gold cards once the candidate pool is exhausted; choosing them grants 25 HP / 30 gold', () => {
    const sim = makeExhaustedPool(31);
    sim.debugGrantXp(5);
    let s = sim.snapshot();
    expect(s.status).toBe('upgrade');
    expect(s.cards.length).toBe(3);
    expect(s.cards.every(c => c.tag === 'fallback' && c.kind !== 'weapon' && c.kind !== 'passive')).toBe(true);
    expect(s.cards.some(c => c.kind === 'gold')).toBe(true);
    expect(s.cards.some(c => c.kind === 'heal')).toBe(true);
    const goldCard = s.cards.find(c => c.kind === 'gold')!;
    const goldBefore = s.player.gold;
    sim.chooseCard(goldCard.key);
    s = sim.snapshot();
    expect(s.status).toBe('running'); expect(s.player.gold).toBe(goldBefore + 30);
    // taking the heal fallback heals up to max HP
    const sim2 = makeExhaustedPool(32);
    sim2.debugSpawnEnemy('E01', sim2.snapshot().player.x, sim2.snapshot().player.y, { damage: 300, speed: 0, hp: 99999 });
    sim2.tick({ x: 0, y: 0 });
    let s2 = sim2.snapshot();
    expect(s2.player.hp).toBeLessThan(s2.player.maxHp);
    sim2.debugClearEnemies();
    const hpBefore = s2.player.hp;
    sim2.debugGrantXp(5);
    s2 = sim2.snapshot();
    const healCard = s2.cards.find(c => c.kind === 'heal')!;
    sim2.chooseCard(healCard.key);
    s2 = sim2.snapshot();
    expect(s2.player.hp).toBe(Math.min(s2.player.maxHp, hpBefore + 25));
  });
});

describe('reroll, skip and banish', () => {
  it('reroll spends one resource, replaces the three cards and excludes the current and previous offers', () => {
    const sim = makeSim({ seed: 33, resources: { reroll: 2 } });
    sim.debugGrantXp(5);
    let s = sim.snapshot();
    expect(s.player.resources.reroll).toBe(2);
    const first = s.cards.map(c => c.itemId).filter(Boolean) as string[];
    sim.reroll();
    s = sim.snapshot();
    expect(s.player.resources.reroll).toBe(1); expect(s.status).toBe('upgrade');
    const second = s.cards.map(c => c.itemId).filter(Boolean) as string[];
    expect(second.length).toBe(3);
    expect(second.some(id => first.includes(id))).toBe(false);
    sim.reroll();
    s = sim.snapshot();
    expect(s.player.resources.reroll).toBe(0);
    const third = s.cards.map(c => c.itemId).filter(Boolean) as string[];
    expect(third.length).toBe(3);
    expect(third.some(id => second.includes(id))).toBe(false); // does not repeat the current three (docs 7.4)
    expect(new Set(third).size).toBe(3);
    const keysBefore = s.cards.map(c => c.key);
    sim.reroll();
    expect(sim.snapshot().cards.map(c => c.key)).toEqual(keysBefore);
    expect(sim.snapshot().player.resources.reroll).toBe(0);
  });

  it('skip spends one skip, consumes the pending draft and refunds floor(25% of the current xpNeed) as raw XP', () => {
    const sim = makeSim({ seed: 34, resources: { skip: 1 } });
    sim.debugGrantXp(5);
    let s = sim.snapshot();
    expect(s.skipRefund).toBe(2);
    sim.skip();
    s = sim.snapshot();
    expect(s.status).toBe('running'); expect(s.pendingUpgrades).toBe(0);
    expect(s.player.resources.skip).toBe(0); expect(s.player.xp).toBe(2); expect(s.player.level).toBe(2);
    sim.skip(); // no skip left: no-op
    expect(sim.snapshot().player.xp).toBe(2);
    // a second pending draft keeps the modal open and the next refund is based on its own xpNeed
    const sim2 = makeSim({ seed: 35, resources: { skip: 1 } });
    sim2.debugGrantXp(25);
    let s2 = sim2.snapshot();
    // 25 XP from level 1: 5+10 = 15 for levels 2-3, then 10/15 toward level 4
    expect(s2.player.level).toBe(3); expect(s2.player.xpNeed).toBe(15); expect(s2.player.xp).toBe(10); expect(s2.skipRefund).toBe(3);
    sim2.skip();
    s2 = sim2.snapshot();
    expect(s2.status).toBe('upgrade'); expect(s2.pendingUpgrades).toBe(1);
    expect(s2.player.xp).toBe(13); expect(s2.player.resources.skip).toBe(0);
  });

  it('banish spends one resource, removes that item from the offer and from future drafts', () => {
    const sim = makeSim({ seed: 36, resources: { banish: 1 } });
    sim.debugGrantXp(5);
    let s = sim.snapshot();
    const card = s.cards.find(c => c.itemId && (c.kind === 'weapon' || c.kind === 'passive'))!;
    const bannedId = card.itemId!;
    sim.banish(card.key);
    s = sim.snapshot();
    expect(s.status).toBe('upgrade'); expect(s.player.resources.banish).toBe(0);
    expect(s.cards.length).toBe(3);
    expect(s.cards.every(c => c.itemId !== bannedId)).toBe(true);
    for (let round = 0; round < 6; round++) {
      sim.chooseCard(s.cards.find(c => c.tag !== 'fallback')!.key);
      s = sim.snapshot();
      expect(s.status).toBe('running');
      sim.debugGrantXp(s.player.xpNeed - s.player.xp);
      s = sim.snapshot();
      expect(s.status).toBe('upgrade');
      expect(s.cards.every(c => c.itemId !== bannedId)).toBe(true);
    }
  });

  it('banish is rejected (no resource spent, same offer) for fallback cards', () => {
    const sim2 = makeExhaustedPool(37, { banish: 1, reroll: 1 });
    sim2.debugGrantXp(5);
    const s = sim2.snapshot();
    expect(s.status).toBe('upgrade');
    const key = s.cards[0].key;
    sim2.banish(key);
    const s2 = sim2.snapshot();
    expect(s2.player.resources.banish).toBe(1);
    expect(s2.cards.map(c => c.key)).toEqual(s.cards.map(c => c.key));
  });

  it('rejects banish for training cards without spending the resource or removing the training item', () => {
    const sim = makeEmptyPool(38, { banish: 1 });
    sim.debugGrantXp(5);
    const before = sim.snapshot();
    expect(before.cards).toHaveLength(3);
    expect(before.cards.every(c => c.kind === 'training')).toBe(true);
    const key = before.cards[0].key;
    sim.banish(key);
    const after = sim.snapshot();
    expect(after.player.resources.banish).toBe(1);
    expect(after.cards.map(c => c.key)).toEqual(before.cards.map(c => c.key));
  });
});

describe('v0.17 generic ATTR training cards', () => {
  it('offers all 18 shared training attributes to a hero with no available weapon/passive candidates', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 80; seed++) {
      const sim = makeSim({ seed, heroId: 'C01', startingWeapon: null, unlockedWeapons: [] });
      sim.debugSetSpawning(false);
      for (const id of ['P01', 'P02', 'P03', 'P04']) sim.debugGrantPassive(id, 4);
      sim.debugGrantXp(5);
      const s = sim.snapshot();
      expect(s.status).toBe('upgrade');
      expect(s.player.weapons).toEqual([]);
      expect(s.player.passives.map(p => p.id).sort()).toEqual(['P01', 'P02', 'P03', 'P04']);
      expect(s.player.training).toEqual({});
      expect(s.cards).toHaveLength(3);
      expect(new Set(s.cards.map(c => c.key)).size).toBe(3);
      expect(new Set(s.cards.map(c => c.itemId)).size).toBe(3);
      for (const c of s.cards) {
        expect(c.kind).toBe('training');
        expect(TRAINING_ATTRIBUTES).toContain(c.itemId);
        expect(c.tag).toBe('new');
        expect(c.nextLevel).toBe(1);
        // DEC-28/CR-024: rule layer must not embed a second set of display copy.
        expect(c.title).toBe('');
        expect(c.subtitle).toBe('');
        expect(c.description).toBe('');
        seen.add(c.itemId!);
      }
    }
    expect([...seen].sort()).toEqual([...TRAINING_ATTRIBUTES].sort());
  });

  it('choosing a training card increments only that stack, occupies no weapon/passive slot, and attack speed shortens weapon cooldown', () => {
    const sim = makeSim({ seed: 39, heroId: 'C01', startingWeapon: null, unlockedWeapons: [] });
    sim.debugSetSpawning(false);
    for (const id of ['P01', 'P02', 'P03', 'P04']) sim.debugGrantPassive(id, 4);
    sim.debugGrantWeapon('W10', 1);
    for (const id of TRAINING_ATTRIBUTES) if (id !== 'ATTR_ATTACK_SPEED') sim.debugGrantTraining(id, 200);
    const before = sim.snapshot();
    expect(before.player.weapons.map(w => w.id)).toEqual(['W10']);
    // Exhausting ATTR_COOLDOWN first takes the global cooldown to its 40% floor: 0.9 * 0.40 = 0.36 s.
    expect(before.player.weapons[0].cooldownMax).toBeCloseTo(0.9 * 0.4, 8);
    expect(before.player.stats.attackSpeedPct).toBe(100);
    sim.debugGrantXp(5);
    const offered = sim.snapshot();
    expect(offered.cards).toHaveLength(3);
    const card = offered.cards.find(c => c.kind === 'training')!;
    expect(card.itemId).toBe('ATTR_ATTACK_SPEED');
    expect(card.tag).toBe('new');
    expect(card.nextLevel).toBe(1);
    sim.chooseCard(card.key);
    const s = sim.snapshot();
    expect(s.status).toBe('running');
    expect(s.player.training.ATTR_ATTACK_SPEED).toBe(1);
    expect(s.player.stats.attackSpeedPct).toBe(103);
    expect(s.player.weapons.map(w => w.id)).toEqual(['W10']);
    expect(s.player.weapons[0].cooldownMax).toBeCloseTo(0.9 * 0.4 * 100 / 103, 8);
    expect(s.player.passives.map(p => p.id).sort()).toEqual(['P01', 'P02', 'P03', 'P04']);
  });

  it('caps attack speed at 220% after 40 stacks and attack range at 250% after 38 stacks', () => {
    const sim = makeSim({ seed: 40 });
    sim.debugSetSpawning(false);
    sim.debugGrantTraining('ATTR_ATTACK_SPEED', 200);
    expect(sim.snapshot().player.training.ATTR_ATTACK_SPEED).toBe(40);
    expect(sim.snapshot().player.stats.attackSpeedPct).toBe(220);
    sim.debugGrantTraining('ATTR_ATTACK_RANGE', 200);
    expect(sim.snapshot().player.training.ATTR_ATTACK_RANGE).toBe(38);
    expect(sim.snapshot().player.stats.attackRangePct).toBe(250);
  });

  it('offers ATTR_CURSE as a rule-only training card with no embedded display copy', () => {
    const sim = makeEmptyPool(41);
    for (const id of TRAINING_ATTRIBUTES) if (id !== 'ATTR_CURSE') sim.debugGrantTraining(id, 200);
    sim.debugGrantXp(5);
    const s = sim.snapshot();
    const card = s.cards.find(c => c.kind === 'training')!;
    expect(card.itemId).toBe('ATTR_CURSE');
    expect(card.kind).toBe('training');
    expect(card.tag).toBe('new');
    expect(card.nextLevel).toBe(1);
    expect(card.title).toBe('');
    expect(card.subtitle).toBe('');
    expect(card.description).toBe('');
  });

  it('never lets MAX_HP training push a hero above the 2500 cap', () => {
    // C02 starts at 120 HP: 119 stacks reach the 2500 cap exactly; a 120th stack must not be offered/applied.
    const sim = makeSim({ seed: 42, heroId: 'C02' });
    sim.debugSetSpawning(false);
    sim.debugGrantTraining('ATTR_MAX_HP', 200);
    const s = sim.snapshot();
    expect(s.player.maxHp).toBeLessThanOrEqual(2500);
    expect(s.player.maxHp).toBe(2500);
    expect(s.player.hp).toBeLessThanOrEqual(2500);
  });
});

describe('documented scaling formulas for attributes, passives, heroes and cooldown', () => {
  it('applies all permanent upgrades U01–U12 against the docs caps', () => {
    const sim = makeSim({ seed: 41, permanentUpgrades: { U01: 5, U02: 5, U03: 3, U04: 4, U05: 5, U06: 4, U07: 3, U08: 4, U09: 3, U10: 3, U11: 1, U12: 5 } });
    const p = sim.snapshot().player;
    expect(p.maxHp).toBe(120 + 50); expect(p.hp).toBe(170);
    expect(p.stats.mightPct).toBe(125);
    expect(p.stats.areaPct).toBe(120);
    expect(p.stats.projSpeedPct).toBe(115);
    expect(p.stats.cooldownPct).toBe(88);
    expect(p.stats.luckPct).toBe(115);
    expect(p.stats.greedPct).toBe(115);
    expect(p.stats.xpGainPct).toBe(115);
    expect(p.stats.cursePct).toBe(150);
    expect(p.stats.recovery).toBeCloseTo(1.0, 8);
    expect(p.stats.armor).toBe(1 + 3);
    expect(p.stats.movePct).toBe(112);
    expect(p.stats.pickupRadius).toBeCloseTo(160 * 1.3, 8);
    expect(p.stats.revival).toBe(1); expect(p.revives).toBe(1);
    // over-large input levels are clamped to the docs maxima (U05 max5 etc.)
    const over: Record<string, number> = {}; for (const u of ['U01','U02','U03','U04','U05','U06','U07','U08','U09','U10','U11','U12']) over[u] = 99;
    const capped = makeSim({ seed: 41, permanentUpgrades: over }).snapshot().player;
    expect(capped.maxHp).toBe(170); expect(capped.stats.mightPct).toBe(125); expect(capped.stats.areaPct).toBe(120);
    expect(capped.stats.projSpeedPct).toBe(115); expect(capped.stats.cooldownPct).toBe(88); expect(capped.stats.luckPct).toBe(115);
    expect(capped.stats.greedPct).toBe(115); expect(capped.stats.xpGainPct).toBe(115); expect(capped.stats.cursePct).toBe(150);
    expect(capped.stats.recovery).toBeCloseTo(1.0, 8); expect(capped.stats.armor).toBe(4); expect(capped.stats.movePct).toBe(112);
    expect(capped.stats.revival).toBe(1);
  });

  it('applies each passive P01–P08 with its documented per-level bonus and max level 4', () => {
    const sim = makeSim({ seed: 42 });
    sim.debugGrantPassive('P01', 4); expect(sim.snapshot().player.stats.mightPct).toBe(140);
    sim.debugGrantPassive('P02', 4); expect(sim.snapshot().player.stats.projSpeedPct).toBe(140);
    sim.debugGrantPassive('P03', 4); expect(sim.snapshot().player.stats.areaPct).toBe(140);
    sim.debugGrantPassive('P04', 4); expect(sim.snapshot().player.stats.luckPct).toBe(140);
    sim.debugGrantPassive('P05', 4); expect(sim.snapshot().player.stats.durationPct).toBe(140);
    sim.debugGrantPassive('P06', 4); expect(sim.snapshot().player.stats.durationPct).toBe(180); expect(sim.snapshot().player.stats.amount).toBe(2);
    sim.debugGrantPassive('P07', 4); expect(sim.snapshot().player.stats.cooldownPct).toBe(76);
    sim.debugGrantPassive('P08', 4); expect(sim.snapshot().player.stats.greedPct).toBe(140);
    // level 5 input is clamped to maxLevel 4
    sim.debugGrantPassive('P01', 99); expect(sim.snapshot().player.stats.mightPct).toBe(140);
    const p06 = makeSim({ seed: 43 });
    const amounts: number[] = [];
    for (let lv = 1; lv <= 4; lv++) { p06.debugGrantPassive('P06', lv); amounts.push(p06.snapshot().player.stats.amount); }
    expect(amounts).toEqual([1, 1, 2, 2]);
  });

  it('adds same-class modifiers additively and respects class caps', () => {
    const sim = makeSim({ seed: 44, permanentUpgrades: { U05: 5, U06: 4, U07: 3, U08: 4 } });
    sim.debugGrantPassive('P01', 4); sim.debugGrantPassive('P03', 4); sim.debugGrantPassive('P02', 4); sim.debugGrantPassive('P07', 4);
    const st = sim.snapshot().player.stats;
    expect(st.mightPct).toBe(165);
    expect(st.areaPct).toBe(160);
    expect(st.projSpeedPct).toBe(155);
    expect(st.cooldownPct).toBe(64);
  });

  it('applies hero traits (C03 area/duration, C04 amount, C01 XP) without duplicating C02 hp/armor', () => {
    const c01 = makeSim({ seed: 45, heroId: 'C01' }).snapshot().player;
    expect(c01.maxHp).toBe(100); expect(c01.stats.xpGainPct).toBeCloseTo(110, 6); expect(c01.stats.mightPct).toBe(100);
    const c02 = makeSim({ seed: 45, heroId: 'C02' }).snapshot().player;
    expect(c02.maxHp).toBe(120); expect(c02.stats.armor).toBe(1); expect(c02.stats.mightPct).toBe(100);
    const c03 = makeSim({ seed: 45, heroId: 'C03' }).snapshot().player;
    expect(c03.stats.areaPct).toBeCloseTo(110, 6); expect(c03.stats.durationPct).toBeCloseTo(110, 6);
    const c04 = makeSim({ seed: 45, heroId: 'C04' }).snapshot().player;
    expect(c04.stats.amount).toBe(1);
    expect(makeSim({ seed: 45, heroId: 'C05' }).snapshot().player.stats.mightPct).toBe(100);
    expect(makeSim({ seed: 45, heroId: 'C06' }).snapshot().player.maxHp).toBe(110);
  });

  it('computes weapon cooldown = base × level curve × global × GUN/C06 × local SI04 (min 0.25)', () => {
    const plain = makeSim({ seed: 46 }); plain.debugClearWeapons(); plain.debugGrantWeapon('W10', 1);
    expect(plain.snapshot().player.weapons[0].cooldownMax).toBeCloseTo(0.9, 8);
    const gunner = makeSim({ seed: 46, heroId: 'C06' });
    expect(gunner.snapshot().player.weapons[0].cooldownMax).toBeCloseTo(0.81, 8);
    gunner.debugGrantPassive('P07', 4);
    expect(gunner.snapshot().player.weapons[0].cooldownMax).toBeCloseTo(0.9 * 0.9 * 0.76, 8);
    gunner.debugGrantWeapon('W10', 3);
    expect(gunner.snapshot().player.weapons.find(w => w.id === 'W10')!.cooldownMax).toBeCloseTo(0.9 * 0.92 * 0.9 * 0.76, 8);
    gunner.debugGrantWeapon('W10', 5);
    expect(gunner.snapshot().player.weapons.find(w => w.id === 'W10')!.cooldownMax).toBeCloseTo(0.9 * 0.8464 * 0.9 * 0.76, 8);
    gunner.debugGrantWeapon('W10', 6);
    expect(gunner.snapshot().player.weapons.find(w => w.id === 'W10')!.cooldownMax).toBeCloseTo(0.9 * 0.8464 * 0.9 * 0.76, 8);
    const local = makeSim({ seed: 46, heroId: 'C05' });
    expect(local.snapshot().player.weapons[0].cooldownMax).toBeCloseTo(1.3, 8);
    local.debugGrantPassive('SI04', 4);
    expect(local.snapshot().player.weapons[0].cooldownMax).toBeCloseTo(1.3 * (1 - 0.06 * 4), 8);
  });

  it('never lets weapon cooldown drop below 0.25 s, even under every reduction source', () => {
    const sim = makeSim({ seed: 47, heroId: 'C06', permanentUpgrades: { U08: 4 }, unlockedWeapons: [...BASE_WEAPONS] });
    sim.debugSetSpawning(false);
    sim.debugGrantPassive('P07', 4);
    for (let i = 0; i < 5; i++) { sim.debugClearWeapons(); sim.debugGrantWeapon('W10', 6); sim.tick({ x: 0, y: 0 }); const cd = sim.snapshot().player.weapons.find(w => w.id === 'W10')!.cooldownMax; expect(cd).toBeGreaterThanOrEqual(0.25); expect(cd).toBeCloseTo(0.9 * 0.8464 * 0.64 * 0.9, 8); }
  });
});
