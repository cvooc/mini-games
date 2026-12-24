/** Pixelfx-independent selection contract for the weapon visual layer (docs/20/21). */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  WEAPON_FX_PROFILES, WEAPON_FX_KINDS, canonicalWeaponFxKind, weaponFxProfile,
  weaponFxForKind, weaponFeedbackTag, weaponExplosionTag, createWeaponFxCounters,
} from '../../../cocos/time-survival/assets/scripts/graphics/fx/weapon-fx';

const INDEX = JSON.parse(readFileSync(fileURLToPath(new URL('../../../cocos/time-survival/assets/resources/graphics/pixel-atlas.json', import.meta.url)), 'utf8')) as { sprites: Record<string, unknown> };

describe('weapon fx profiles', () => {
  it('defines exactly W01-W17 and WE01-WE17, all backed by runtime atlas query ids', () => {
    expect(WEAPON_FX_PROFILES).toHaveLength(34);
    expect(new Set(WEAPON_FX_PROFILES.map((p) => p.id)).size).toBe(34);
    expect(new Set(WEAPON_FX_PROFILES.map((p) => p.kind))).toEqual(new Set(WEAPON_FX_KINDS));
    expect(WEAPON_FX_KINDS).toHaveLength(17);
    for (const p of WEAPON_FX_PROFILES) {
      expect(p.id).toMatch(/^WE?[0-9]{2}$/);
      expect(p.evolved).toBe(p.id.startsWith('WE'));
      expect(INDEX.sprites[p.queryId], 'missing query ' + p.queryId).toBeDefined();
      if (p.projectileQueryId) expect(INDEX.sprites[p.projectileQueryId], 'missing projectile query ' + p.projectileQueryId).toBeDefined();
      expect(Number.isInteger(p.projectileScale) && p.projectileScale >= 2).toBe(true);
      expect(p.accent).toMatch(/^#[0-9a-f]{6}$/i);
    }
    for (const kind of WEAPON_FX_KINDS) expect(WEAPON_FX_PROFILES.filter((p) => p.kind === kind)).toHaveLength(2);
  });

  it('W09 flies the real sword icon, never a lone circle or lantern', () => {
    const w = weaponFxProfile('W09')!;
    expect(w.kind).toBe('ricochet');
    expect(w.queryId).toBe('weapon_w09_flying_sword');
    expect(w.projectileQueryId).toBeUndefined();
    expect(w.projectileScale).toBe(3);
    expect(w.rotationOffset).toBeCloseTo((3 * Math.PI) / 4);
    expect(weaponFxProfile('w09')!.queryId).toBe(w.queryId);
  });

  it('WE09 carries the same flying sword in front of its distinct evolved seal', () => {
    const e = weaponFxProfile('WE09')!;
    expect(e.queryId).toBe('weapon_we09_myriad_sword_tenet');
    expect(e.projectileQueryId).toBe('weapon_w09_flying_sword');
    expect(e.queryId).not.toBe(e.projectileQueryId);
    expect(e.projectileScale).toBe(3);
    expect(e.projectileRotationOffset).toBeCloseTo((3 * Math.PI) / 4);
    expect(e.evolved).toBe(true);
  });
});

describe('semantic kind aliases and owned-profile selection', () => {
  it('canonicalises simulation kinds without guessing unknown kinds', () => {
    expect(canonicalWeaponFxKind('straight-evo')).toBe('straight');
    expect(weaponFxForKind('straight-evo', ['WE02'])!.id).toBe('WE02');
    expect(canonicalWeaponFxKind('ray-charge')).toBe('ray');
    expect(canonicalWeaponFxKind('warning')).toBe('bounce-bomb');
    expect(canonicalWeaponFxKind('fire')).toBe('bomb');
    expect(canonicalWeaponFxKind('seeker-orb')).toBe('orbit-bomb');
    expect(canonicalWeaponFxKind('fan-pellet')).toBe('fan');
    expect(canonicalWeaponFxKind('fan-child')).toBe('fan');
    expect(canonicalWeaponFxKind('burst-bullet')).toBe('burst');
    expect(canonicalWeaponFxKind('turret-bullet')).toBe('turret');
    expect(canonicalWeaponFxKind('  Ricochet ')).toBe('ricochet');
    expect(canonicalWeaponFxKind('not-a-kind')).toBeNull();
    expect(canonicalWeaponFxKind(null)).toBeNull();
  });

  it('selects by semantic kind and owned weapon, preferring the evolved profile', () => {
    expect(weaponFxForKind('ricochet', undefined)!.id).toBe('W09');
    expect(weaponFxForKind('ricochet', ['W09'])!.id).toBe('W09');
    expect(weaponFxForKind('ricochet', ['W09', 'WE09'])!.id).toBe('WE09');
    expect(weaponFxForKind('ricochet', ['WE09'])!.id).toBe('WE09');
    expect(weaponFxForKind('ricochet', ['W01', 'WE01'])).toBeNull();
    expect(weaponFxForKind('ricochet', [])).toBeNull();
    expect(weaponFxForKind('unknown', ['WE09'])).toBeNull();
    for (const p of WEAPON_FX_PROFILES) {
      expect(weaponFxForKind(p.kind, [p.id])!.id).toBe(p.id);
    }
    expect(weaponFxForKind('fire', ['WE08'])!.id).toBe('WE08');
    expect(weaponFxForKind('ray-charge', ['W12'])!.id).toBe('W12');
    expect(weaponFxForKind('warning', ['WE13'])!.id).toBe('WE13');
    expect(weaponFxForKind('turret-bullet', ['WE16'])!.id).toBe('WE16');
  });

  it('resolves W10/WE10 A and B skins only from explicit hero skin suffix', () => {
    expect(weaponFxProfile('W10')!.queryId).toBe('weapon_w10a_machine_gun');
    expect(weaponFxProfile('W10', null)!.queryId).toBe('weapon_w10a_machine_gun');
    expect(weaponFxProfile('W10', 'SKIN_W10_B')!.queryId).toBe('weapon_w10b_flying_needle');
    expect(weaponFxProfile('W10', 'SKIN_W10_A')!.queryId).toBe('weapon_w10a_machine_gun');
    expect(weaponFxProfile('WE10', 'SKIN_W10_B')!.queryId).toBe('weapon_we10b_pear_needle_rain');
    expect(weaponFxProfile('W10', 'SKIN01')).toBeNull();
    expect(weaponFxProfile('W10', 'B')!.queryId).toBe('weapon_w10b_flying_needle');
    expect(weaponFxProfile('W10', 'A')!.queryId).toBe('weapon_w10a_machine_gun');
    expect(weaponFxProfile('WE10', 'SKIN_W10_B')!.queryId).toBe('weapon_we10b_pear_needle_rain');
    expect(weaponFxProfile('W10B', 'SKIN_W10_A')!.queryId).toBe('weapon_w10b_flying_needle');
    expect(weaponFxProfile('we10b')!.queryId).toBe('weapon_we10b_pear_needle_rain');
    expect(weaponFxProfile('W10B')!.id).toBe('W10B');
    expect(weaponFxProfile('WE10B')!.id).toBe('WE10B');
    expect(weaponFxProfile('W10', 'MYSTERY_B')).toBeNull();
    expect(weaponFxProfile('W10', 'SKIN_W10_C')).toBeNull();
    expect(weaponFxProfile('W11', 'SKIN_W10_B')!.queryId).toBe('weapon_w11_shotgun');
    expect(weaponFxForKind('burst-bullet', ['W10'], () => 'SKIN_W10_B')!.queryId).toBe('weapon_w10b_flying_needle');
    expect(weaponFxForKind('burst', ['WE10'], () => 'SKIN_W10_B')!.queryId).toBe('weapon_we10b_pear_needle_rain');
    expect(weaponFxForKind('burst', ['W10'], () => 'SKIN01')).toBeNull();
    expect(weaponFxForKind('burst', ['W10'], () => null)!.queryId).toBe('weapon_w10a_machine_gun');
  });

  it('maps hit and explosion feedback tags without consuming RNG or rules', () => {
    expect(weaponFeedbackTag('W09')).toBe('ricochet');
    expect(weaponExplosionTag('WE09')).toBe('plasma-explosion');
    expect(weaponFeedbackTag('WE09')).toBe('critical-hit');
    expect(weaponFeedbackTag('bogus')).toBeNull();
    expect(weaponExplosionTag('bogus')).toBeNull();
    const c = createWeaponFxCounters();
    expect(c).toEqual({ sprites: 0, trails: 0, fallbacks: 0, zones: 0 });
  });
});
