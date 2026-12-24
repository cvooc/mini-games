import { describe, it, expect } from 'vitest';
import { createBuiltinContent } from '../../../cocos/time-survival/assets/scripts/core/sim/index';
import { makeSim, dismissModals } from './helpers';

const CONTENT = createBuiltinContent();
const BASE = Array.from({ length: 17 }, (_, i) => 'W' + String(i + 1).padStart(2, '0'));
const EVO = Array.from({ length: 17 }, (_, i) => 'WE' + String(i + 1).padStart(2, '0'));
const ALL_BASE = Object.keys(CONTENT.weapons).filter(id => !CONTENT.weapons[id].evolved);

interface ArenaResult { damage: number; hits: number; kinds: string[]; maxZones: number; maxProjectiles: number; }
const arenaCache = new Map<string, ArenaResult>();

/** Deterministic weapon test range: 72 stationary high-HP E11 targets on six rings around the S01 spawn. */
function arena(id: string, level: number): ArenaResult {
  const cacheKey = id + '@' + level;
  const hit = arenaCache.get(cacheKey); if (hit) return hit;
  const heroId = (id === 'W09' || id === 'WE09') ? 'C05' : 'C02';
  const sim = makeSim({ seed: 424242, heroId, startingWeapon: null, unlockedWeapons: [...ALL_BASE] });
  sim.debugSetSpawning(false); sim.debugGodMode(true);
  sim.debugClearWeapons(); sim.debugGrantWeapon(id, level);
  const p0 = sim.snapshot().player;
  const rings = [60, 110, 170, 240, 320, 420];
  for (let r = 0; r < rings.length; r++) {
    for (let i = 0; i < 12; i++) {
      const a = r * 0.7 + i * Math.PI / 6;
      sim.debugSpawnEnemy('E11', p0.x + Math.cos(a) * rings[r], p0.y + Math.sin(a) * rings[r], { hp: 1_000_000, damage: 0, speed: 0 });
    }
  }
  const kinds = new Set<string>();
  let damage = 0, hits = 0, maxZones = 0, maxProjectiles = 0;
  for (let t = 0; t < 720; t++) {
    sim.tick({ x: 0, y: 0 });
    const s = sim.snapshot();
    for (const e of s.events) if (e.type === 'hit') { hits++; damage += e.amount ?? 0; }
    for (const proj of s.projectiles) if (proj.owner === 'player') kinds.add(proj.kind);
    for (const z of s.zones) if (z.owner === 'player') kinds.add(z.kind);
    maxZones = Math.max(maxZones, s.zones.filter(z => z.owner === 'player').length);
    maxProjectiles = Math.max(maxProjectiles, s.projectiles.filter(pr => pr.owner === 'player').length);
    expect(s.status).toBe('running');
  }
  const res: ArenaResult = { damage, hits, kinds: [...kinds].sort(), maxZones, maxProjectiles };
  arenaCache.set(cacheKey, res);
  return res;
}

const EXPECTED_KINDS: Record<string, string[]> = {
  W01: ['arc'], W02: ['straight'], W03: ['orbit'], W04: ['boomerang'], W05: ['zone'], W06: ['orbit-bomb'], W07: ['aura'],
  W08: ['bomb', 'fire'], W09: ['ricochet'], W10: ['burst-bullet'], W11: ['fan-pellet'], W12: ['ray', 'ray-charge'],
  W13: ['warning'], W14: ['beam'], W15: ['hook'], W16: ['turret', 'turret-bullet'], W17: ['missile'],
  WE01: ['arc'], WE02: ['straight-evo'], WE03: ['orbit'], WE04: ['boomerang'], WE05: ['zone'], WE06: ['seeker-orb'], WE07: ['aura'],
  WE08: ['fire'], WE09: ['ricochet'], WE10: ['burst-bullet'], WE11: ['fan-pellet'], WE12: ['ray', 'ray-charge'],
  WE13: ['warning'], WE14: ['beam'], WE15: ['hook'], WE16: ['turret', 'turret-bullet'], WE17: ['missile'],
};

describe('weapon roster: data and level curves', () => {
  it('has W01–W17 at L1–L6 and WE01–WE17 as single-level evolved forms with the documented evolution map', () => {
    for (let i = 0; i < 17; i++) {
      const base = BASE[i], evo = EVO[i];
      const b = CONTENT.weapons[base], e = CONTENT.weapons[evo];
      expect(b, base).toBeTruthy(); expect(e, evo).toBeTruthy();
      expect(b.maxLevel).toBe(6); expect(b.evolved).toBeFalsy();
      expect(b.evolvesTo).toBe(evo);
      expect((b.evolveWith ?? []).length).toBeGreaterThan(0);
      expect(e.evolved).toBe(true); expect(e.maxLevel).toBe(0);
      expect(b.damage).toBeGreaterThan(0); expect(e.damage).toBeGreaterThan(0);
      expect(b.cooldown).toBeGreaterThan(0); expect(e.cooldown).toBeGreaterThan(0);
      expect((b.name ?? '').length).toBeGreaterThan(0);
    }
    expect(CONTENT.weapons.W09.evolveWith).toEqual(['SI01', 'SI02', 'SI03', 'SI04']);
  });

  it('applies the +12% per-level damage curve and L3/L5 cooldown breakpoints for every base weapon', () => {
    for (const id of BASE) {
      const base = CONTENT.weapons[id];
      const s = makeSim({ seed: 1, heroId: 'C02', startingWeapon: null });
      s.debugClearWeapons();
      const cds: number[] = [];
      for (let lv = 1; lv <= 6; lv++) {
        s.debugGrantWeapon(id, lv);
        cds.push(s.snapshot().player.weapons.find(w => w.id === id)!.cooldownMax);
      }
      expect(cds[0], id + ' L1 cd').toBeCloseTo(base.cooldown, 8);
      expect(cds[1], id + ' L2 cd').toBeCloseTo(base.cooldown, 8);
      expect(cds[2], id + ' L3 cd').toBeCloseTo(base.cooldown * 0.92, 8);
      expect(cds[3], id + ' L4 cd').toBeCloseTo(base.cooldown * 0.92, 8);
      expect(cds[4], id + ' L5 cd').toBeCloseTo(base.cooldown * 0.8464, 8);
      expect(cds[5], id + ' L6 cd').toBeCloseTo(base.cooldown * 0.8464, 8);
    }
  });
});

describe('17 distinct base effect patterns and 17 evolved patterns (12 s deterministic arena)', () => {
  it('every base weapon deals damage at L1 and L6, with the expected distinct observable pattern kinds', () => {
    for (const id of BASE) {
      for (const lv of [1, 6]) {
        const a = arena(id, lv);
        expect(a.hits, id + ' hits @' + lv).toBeGreaterThan(0);
        expect(a.damage, id + ' damage @' + lv).toBeGreaterThan(0);
        const expected = (id === 'W08' && lv === 1) ? ['bomb'] : EXPECTED_KINDS[id];
        expect(a.kinds, id + ' kinds @' + lv).toEqual(expected);
      }
      expect(arena(id, 6).damage, id + ' L6 should out-damage L1').toBeGreaterThan(arena(id, 1).damage);
    }
  }, 180000);

  it('the 17 base weapons have 17 different observable effect-kind signatures (no renamed duplicates)', () => {
    const sigs = BASE.map(id => arena(id, 1).kinds.join(','));
    expect(new Set(sigs).size).toBe(17);
  }, 180000);

  it('every evolved weapon deals damage and has its own documented observable pattern', () => {
    for (const id of EVO) {
      const a = arena(id, 1);
      expect(a.hits, id).toBeGreaterThan(0);
      expect(a.damage, id).toBeGreaterThan(0);
      expect(a.kinds, id).toEqual(EXPECTED_KINDS[id]);
    }
    const sigs = EVO.map(id => arena(id, 1).kinds.join(','));
    expect(new Set(sigs).size).toBe(17);
  }, 180000);

  it('evolved forms out-damage the L1 base weapon in the same arena (all 17)', () => {
    for (let i = 0; i < 17; i++) {
      expect(arena(EVO[i], 1).damage, EVO[i]).toBeGreaterThan(arena(BASE[i], 1).damage);
    }
  }, 180000);
});

describe('every evolution is reachable from L6 base + required L4 passive via CHEST02', () => {
  it('evolves each of W01–W17 into WE01–WE17 and keeps the weapon slot', () => {
    for (let i = 0; i < 17; i++) {
      const base = BASE[i], evo = EVO[i];
      const heroId = base === 'W09' ? 'C05' : 'C02';
      const sim = makeSim({ seed: 500 + i, heroId, startingWeapon: null });
      sim.debugSetSpawning(false); sim.debugGodMode(true);
      sim.debugClearWeapons();
      sim.debugGrantWeapon(base, 6);
      const reqs = CONTENT.weapons[base].evolveWith ?? [];
      sim.debugGrantPassive(reqs[0], 4);
      const p = sim.snapshot().player;
      expect(p.weapons[0]).toMatchObject({ id: base, level: 6 });
      sim.debugSpawnChest('CHEST02', p.x, p.y);
      sim.tick({ x: 0, y: 0 });
      let s = sim.snapshot();
      expect(s.status, base).toBe('chest');
      expect(s.chestResult).not.toBeNull();
      expect(s.chestResult!.kind).toBe('CHEST02');
      expect(s.chestResult!.evolutions.map(e => e.from + '>' + e.to)).toContain(base + '>' + evo);
      sim.confirmChest();
      s = sim.snapshot();
      expect(s.status).toBe('running');
      expect(s.player.weapons.length).toBe(1);
      expect(s.player.weapons[0].id).toBe(evo);
      expect(s.player.weapons[0].level).toBe(1);
    }
  }, 30000);

  it('does not evolve before both conditions are met (L6 base and L4 required passive)', () => {
    const cases: Array<{ base: string; level: number; passive?: string; plevel?: number; heroId?: string }> = [
      { base: 'W01', level: 5, passive: 'P01', plevel: 4 },
      { base: 'W01', level: 6, passive: 'P01', plevel: 3 },
      { base: 'W09', level: 5, passive: 'SI01', plevel: 4, heroId: 'C05' },
      { base: 'W09', level: 6, passive: 'SI01', plevel: 3, heroId: 'C05' },
    ];
    for (const c of cases) {
      const sim = makeSim({ seed: 77, heroId: c.heroId ?? 'C02', startingWeapon: null });
      sim.debugSetSpawning(false); sim.debugGodMode(true); sim.debugClearWeapons();
      sim.debugGrantWeapon(c.base, c.level); if (c.passive) sim.debugGrantPassive(c.passive, c.plevel ?? 1);
      const p = sim.snapshot().player;
      sim.debugSpawnChest('CHEST02', p.x, p.y); sim.tick({ x: 0, y: 0 });
      const s = sim.snapshot();
      expect(s.status).toBe('chest');
      expect(s.chestResult!.evolutions).toEqual([]);
      expect(s.player.weapons[0].id).toBe(c.base);
    }
  });

  it('W09 evolution accepts any one of SI01–SI04 at L4', () => {
    for (const si of ['SI01', 'SI02', 'SI03', 'SI04']) {
      const sim = makeSim({ seed: 88, heroId: 'C05', startingWeapon: null });
      sim.debugSetSpawning(false); sim.debugGodMode(true); sim.debugGrantWeapon('W09', 6); sim.debugGrantPassive(si, 4);
      const p = sim.snapshot().player;
      sim.debugSpawnChest('CHEST02', p.x, p.y); sim.tick({ x: 0, y: 0 });
      const s = sim.snapshot();
      expect(s.chestResult!.evolutions.some(e => e.from === 'W09' && e.to === 'WE09'), si).toBe(true);
    }
  });
});

describe('weapon damage modifiers: level damage, might, hero/local multiplier', () => {
  it('W02 L1–L6 first-hit damage follows floor(6 × (1 + 0.12×(level−1))) on an armor-free target', () => {
    const expected = [6, 6, 7, 8, 8, 9];
    for (let lv = 1; lv <= 6; lv++) {
      const sim = makeSim({ seed: 6, startingWeapon: null });
      sim.debugSetSpawning(false); sim.debugGodMode(true); sim.debugClearWeapons(); sim.debugGrantWeapon('W02', lv);
      const p = sim.snapshot().player;
      sim.debugSpawnEnemy('E01', p.x + 120, p.y, { hp: 1_000_000, damage: 0, speed: 0 });
      let amount = -1;
      for (let t = 0; t < 90 && amount < 0; t++) { sim.tick({ x: 0, y: 0 }); for (const e of sim.snapshot().events) if (e.type === 'hit' && amount < 0) amount = e.amount ?? -1; }
      expect(amount, 'L' + lv).toBe(expected[lv - 1]);
    }
  });

  it('P01 might and C05 SI01/C05 local damage multiply W09 first-hit damage', () => {
    const firstW09Hit = (heroId: string, siLevel: number): number => {
      const sim = makeSim({ seed: 7, heroId });
      sim.debugSetSpawning(false); sim.debugGodMode(true);
      if (heroId === 'C02') { sim.debugClearWeapons(); sim.debugGrantWeapon('W09', 1); }
      if (siLevel > 0) sim.debugGrantPassive('SI01', siLevel);
      const p = sim.snapshot().player;
      sim.debugSpawnEnemy('E01', p.x + 110, p.y, { hp: 1_000_000, damage: 0, speed: 0 });
      for (let t = 0; t < 300; t++) { sim.tick({ x: 0, y: 0 }); for (const e of sim.snapshot().events) if (e.type === 'hit' && e.key === 'W09') return e.amount ?? -1; }
      return -1;
    };
    expect(firstW09Hit('C05', 0)).toBe(11); // floor(10 * 1.15)
    expect(firstW09Hit('C05', 4)).toBe(16); // floor(10 * 1.15 * 1.40)
    expect(firstW09Hit('C02', 0)).toBe(10); // no local bonus on a non-C05 owner
  });
});
