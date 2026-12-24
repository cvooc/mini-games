/** Display names: single design-owned JSON -> generated names.ts + runtime resource; every UI name resolves through it. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  DISPLAY_NAMES, NAME_CATEGORY_ORDER, getDisplayName, getDisplayNameForId, getDisplayNames, hasDisplayName,
  findNameCategory, resolveName, resolveId, formatName, getAchievementTitle, getSkinForWeapon, getSkinLabel, getSkinFamily,
  getSkinVariantsForWeapon, getGroupLabel, getTerm, registerDisplayNames, resetDisplayNames,
  getTrainingDescription, formatTrainingTitle, formatTrainingSubtitle,
  type NameCategory,
} from '../../../cocos/time-survival/assets/scripts/data/names';
import * as i18n from '../../../cocos/time-survival/assets/scripts/app/i18n';
import { chestResultDisplay, formatWeaponLoadout, settlementUnlockNames, upgradeCardTitle, upgradeCardDisplay, upgradeCardSubtitle, upgradeCardDescription } from '../../../cocos/time-survival/assets/scripts/app/runDisplayText';
import { humanizeStableIds, containsRawStableId } from '../../../cocos/time-survival/assets/scripts/app/displayNarrative';
import { startDisplayNamesLoad, DISPLAY_NAMES_RESOURCE_PATH } from '../../../cocos/time-survival/assets/scripts/app/displayNamesRuntime';
import * as vm from '../../../cocos/time-survival/assets/scripts/app/viewModels';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
function readJson(...segments: string[]): any {
  return JSON.parse(readFileSync(path.join(packageRoot, ...segments), 'utf8'));
}
const design: any = readJson('design', 'display-names.json');
const texts: any = readJson('config', 'texts.json');
const weaponsCfg: any = readJson('config', 'weapons.json');
const passivesCfg: any = readJson('config', 'passives.json');
const achievementsCfg: any = readJson('config', 'achievements.json');
const progressionCfg: any = readJson('config', 'progression.json');
const heroesCfg: any = readJson('config', 'heroes.json');
const itemsCfg: any = readJson('config', 'items.json');
const enemiesCfg: any = readJson('config', 'enemies.json');
const mapsCfg: any = readJson('config', 'maps.json');
const stagesCfg: any = readJson('config', 'stages.json');
const upgradesCfg: any = readJson('config', 'upgrades.json');

/** Every stable display-name ID derived from the config tables, not from the names bundle itself. */
function expectedIdSets(): Record<string, string[]> {
  const sets: Record<string, string[]> = {};
  for (const [category, group] of Object.entries(texts.content_names)) sets[category] = Object.keys(group as object);
  sets.weapons = weaponsCfg.weapons.filter((w: any) => w.form === 'base').map((w: any) => w.id);
  sets.weapon_evolutions = weaponsCfg.weapons.filter((w: any) => w.form === 'evolved').map((w: any) => w.id);
  sets.passives = passivesCfg.passives.filter((p: any) => !p.id.startsWith('SI')).map((p: any) => p.id);
  sets.exclusive_passives = passivesCfg.passives.filter((p: any) => p.id.startsWith('SI')).map((p: any) => p.id);
  sets.attributes = progressionCfg.attributes.list.map((a: any) => a.id);
  sets.resources = progressionCfg.resources.list.map((a: any) => a.id);
  sets.statuses = Object.keys(progressionCfg.status_effects).filter((k) => k.startsWith('STATUS_'));
  sets.traits = progressionCfg.heroes.flatMap((h: any) => h.traits.map((t: any) => t.id));
  sets.achievement_categories = achievementsCfg.categories.map((c: any) => c.id);
  sets.ads = Object.keys(progressionCfg.ads).filter((k) => /^AD\d{2}$/.test(k)).sort();
  return sets;
}
function allEntries(): Array<[NameCategory, string, any]> {
  const out: Array<[NameCategory, string, any]> = [];
  for (const category of NAME_CATEGORY_ORDER) for (const [id, raw] of Object.entries(design.groups[category])) out.push([category, id, raw]);
  return out;
}
function expectCleanName(name: unknown, id: string): void {
  expect(typeof name).toBe('string');
  const s = String(name);
  expect(s.trim().length).toBeGreaterThan(0);
  expect(s).not.toBe(design.placeholder);
  expect(s).not.toContain(id);
}
function cloneDesign(): any { return JSON.parse(JSON.stringify(design)); }
function deferred<T>(): { promise: Promise<T>; resolve: (v: T) => void; reject: (e: unknown) => void } {
  let resolve!: (v: T) => void, reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

beforeEach(() => { resetDisplayNames(); vi.restoreAllMocks(); });
afterEach(() => { resetDisplayNames(); vi.restoreAllMocks(); });

describe('design/display-names.json is the single display-name source', () => {
  it('covers every stable config ID exactly (137 content IDs + 40 supporting IDs = 177)', () => {
    const sets = expectedIdSets();
    expect(Object.keys(sets).sort()).toEqual(Object.keys(design.groups).sort());
    expect([...NAME_CATEGORY_ORDER].sort()).toEqual(Object.keys(design.groups).sort());
    expect(Object.keys(design.groups).sort()).toEqual([...NAME_CATEGORY_ORDER].sort());
    let total = 0;
    for (const [category, ids] of Object.entries(sets)) {
      const unique = [...new Set(ids)].sort();
      const actual = Object.keys(design.groups[category] ?? {}).sort();
      expect(actual, 'group ' + category).toEqual(unique);
      total += actual.length;
    }
    expect(total).toBe(177);
    expect(sets.ads).toEqual(['AD01', 'AD02', 'AD03', 'AD04']);
    expect(texts.content_names).toBeTruthy();
    expect(heroesCfg.heroes.length).toBe(6); expect(upgradesCfg.upgrades.length).toBe(12);
    expect(itemsCfg.pickups.length).toBe(6); expect(enemiesCfg.enemies.length).toBe(18);
    expect(mapsCfg.maps.length).toBe(3); expect(stagesCfg.stages.length).toBe(3);
  });

  it('keeps every legacy texts.content_names label aligned with the design source', () => {
    for (const [category, group] of Object.entries(texts.content_names as Record<string, Record<string, any>>)) {
      for (const [id, raw] of Object.entries(group)) {
        const designed = design.groups[category]?.[id];
        expect(designed, 'design entry ' + category + '/' + id).toBeTruthy();
        if (category === 'achievements') {
          expect(raw.name, id + ' name').toBe(designed.name);
          expect(raw.title, id + ' title').toBe(designed.title);
          expect(raw.category, id + ' category').toBe(getDisplayName('achievement_categories', designed.category));
          expect(raw.appearance, id + ' appearance').toBe(designed.appearance);
        } else if (category === 'weapons' || category === 'weapon_evolutions') {
          // Skin-family metadata (default_resolution / note) is config documentation, not a display value.
          const displayKeys = Object.keys(designed);
          expect(Object.keys(raw).filter(k => displayKeys.includes(k)).sort()).toEqual([...displayKeys].sort());
          for (const key of displayKeys) expect(raw[key], category + '/' + id + '/' + key).toBe(designed[key]);
        } else {
          expect(raw, category + '/' + id).toBe(designed);
        }
      }
    }
    expect(design.groups.achievements.A27).toMatchObject({ name: '百怪辟易', title: '清巷客', category: 'exploration' });
    expect(design.groups.achievements.A28).toMatchObject({ name: '四宝归囊', title: '开匣人', category: 'exploration' });
    expect(design.groups.achievements.A34).toMatchObject({ name: '五器同辉', title: '百炼成器', category: 'exploration' });
  });

  it('has globally unique stable IDs, exported categories and human group labels', () => {
    const seen = new Map<string, NameCategory>();
    for (const [category, id] of allEntries()) {
      expect(seen.has(id), 'duplicate stable ID ' + id).toBe(false);
      seen.set(id, category);
      expect(hasDisplayName(category, id)).toBe(true);
      expect(findNameCategory(id)).toBe(category);
    }
    expect(seen.size).toBe(177);
    expect(findNameCategory('NOT_A_REAL_ID')).toBeNull();
    for (const category of NAME_CATEGORY_ORDER) {
      const label = getGroupLabel(category);
      expect(label.trim().length).toBeGreaterThan(0);
      expect(label).not.toBe(design.placeholder);
      expect(label).toBe(design.groupLabels[category]);
    }
  });

  it('every registered name is non-empty and never echoes its raw stable ID', () => {
    for (const [category, id, raw] of allEntries()) {
      if (category === 'achievements') {
        expectCleanName(raw.name, id); expectCleanName(raw.title, id);
        expect(raw.name).toBe(getDisplayName('achievements', id));
        expect(raw.title).toBe(getAchievementTitle(id));
        expect(formatName('achievements', id, { useTitle: true })).toBe(raw.title);
        expect(formatName('achievements', id)).toBe(raw.name);
        const res = resolveName('achievements', id);
        expect(res.ok).toBe(true);
        expect(resolveId(id)).toMatchObject({ ok: true, id, category, name: raw.name, title: raw.title });
        expect(res.achievementCategory).toBe(raw.category);
        expect(Object.keys(design.groups.achievement_categories)).toContain(raw.category);
        if (raw.appearance !== null) expect(Object.keys(design.groups.cosmetics)).toContain(raw.appearance);
      } else if (typeof raw === 'string') {
        expectCleanName(raw, id);
        expect(raw).toBe(getDisplayName(category, id));
        expect(getDisplayNameForId(id)).toBe(raw);
        expect(resolveName(category, id).ok).toBe(true);
        expect(resolveId(id)).toMatchObject({ ok: true, id, category, name: raw });
      } else {
        // Skin-family objects (W10 / WE10): one name per skin family, all distinct and non-empty.
        const values = Object.values(raw) as string[];
        expect(values.length).toBeGreaterThanOrEqual(2);
        for (const [skin, value] of Object.entries(raw)) {
          expectCleanName(value, id);
          expect(getDisplayName(category, id, { skin })).toBe(value);
          expect(resolveId(id, { skin })).toMatchObject({ ok: true, id, category, name: value, skin });
        }
        expect(new Set(values).size).toBe(values.length);
        expect(getDisplayName(category, id)).toBe(values[0]);
      }
    }
  });

  it('resolveId looks up a unique ID without a category and honours explicit or hero-selected skins', () => {
    expect(resolveId('  C06  ')).toMatchObject({ ok: true, id: 'C06', category: 'heroes', name: '法外狂徒' });
    expect(resolveId('W10', { heroId: 'C06' })).toMatchObject({ ok: true, category: 'weapons', name: '机关枪', skin: 'SKIN_W10_A' });
    expect(resolveId('W10', { heroId: 'C01' })).toMatchObject({ ok: true, category: 'weapons', name: '飞针', skin: 'SKIN_W10_B' });
    expect(resolveId('WE10', { heroId: 'C06' }).name).toBe('弹幕风暴');
    expect(resolveId('WE10', { heroId: 'C03' }).name).toBe('暴雨梨花针');
    expect(resolveId('ATTR_ATTACK_RANGE')).toMatchObject({ ok: true, category: 'attributes', name: '玩家攻击范围' });
    expect(resolveId('A34')).toMatchObject({ ok: true, category: 'achievements', name: '五器同辉', title: '百炼成器' });
  });

  it('keeps the designed special titles/categories (A30, A36, COS01) without auto-masking', () => {
    expect(getDisplayName('achievements', 'A30')).toBe('旧灯重明');
    expect(getAchievementTitle('A30')).toBe('守灯旧人');
    expect(resolveName('achievements', 'A30').achievementCategory).toBe('exploration');
    expect(getDisplayName('achievements', 'A36')).toBe('长明不灭');
    expect(getAchievementTitle('A36')).toBe('长明守夜人');
    expect(resolveName('achievements', 'A36').appearance).toBe('COS01');
    expect(getDisplayName('cosmetics', 'COS01')).toBe('长明');
    expect(getDisplayName('achievement_categories', 'start')).toBe('启程');
    expect(getDisplayName('achievement_categories', 'completion')).toBe('圆满');
    expect(getDisplayName('statuses', 'STATUS_VULNERABLE')).toBe('破煞');
    expect(getDisplayName('attributes', 'ATTR_GREED')).toBe('灯油加成');
  });
});

describe('skin families resolve through the same bundle', () => {
  it('routes W10/WE10 by hero family rather than hardcoded names', () => {
    expect(getSkinForWeapon('W10', 'C06')).toBe('SKIN_W10_A');
    expect(getSkinForWeapon('WE10', 'C06')).toBe('SKIN_W10_A');
    for (const hero of ['C01', 'C02', 'C03', 'C04']) expect(getSkinForWeapon('W10', hero)).toBe('SKIN_W10_B');
    expect(getSkinForWeapon('W10', 'C05')).toBeNull();
    expect(getSkinForWeapon('W01', 'C01')).toBeNull();
    expect(getSkinVariantsForWeapon('W10').sort()).toEqual(['SKIN_W10_A', 'SKIN_W10_B']);
    expect(getSkinVariantsForWeapon('WE10').sort()).toEqual(['SKIN_W10_A', 'SKIN_W10_B']);
    expect(getSkinVariantsForWeapon('W09')).toEqual([]);
    expect(i18n.weaponNameForHero('W10', 'C06')).toBe('机关枪');
    expect(i18n.weaponNameForHero('W10', 'C01')).toBe('飞针');
    expect(i18n.weaponNameForHero('WE10', 'C06')).toBe('弹幕风暴');
    expect(i18n.weaponNameForHero('WE10', 'C02')).toBe('暴雨梨花针');
    expect(i18n.weaponNameForHero('W01', 'C01')).toBe(i18n.weaponNameForHero('W01', 'C06'));
    expect(i18n.skinFor('W10', 'C06')).toBe('SKIN_W10_A');
    expect(i18n.skinFor('W10', 'C05')).toBeNull();
    expect(i18n.skinNameFor('SKIN_W10_A', 'W10')).toBe('机关枪');
    expect(i18n.skinNameFor('SKIN_W10_B', 'WE10')).toBe('暴雨梨花针');
    expect(i18n.skinNameFor('SKIN_W10_A', 'W01')).toBeNull();
    expect(i18n.skinNameFor(null, 'W10')).toBeNull();
    expect(i18n.skinVariantsForWeapon('W10')).toEqual(getSkinVariantsForWeapon('W10'));
    expect(getSkinLabel('SKIN_W10_A')).toBe(design.skins.SKIN_W10_A.label);
    expect(getSkinFamily('SKIN_W10_A')).toBe('A');
    expect(i18n.skinFamily('SKIN_W10_B')).toBe('B');
    expect(i18n.skinLabel('SKIN_W10_A')).toBe(design.skins.SKIN_W10_A.label);
  });
});

describe('app/i18n wrappers use the bundle for every category', () => {
  it('routes each config category through getDisplayName / achievement title helpers', () => {
    for (const id of expectedIdSets().heroes!) expect(i18n.heroName(id)).toBe(getDisplayName('heroes', id));
    for (const id of expectedIdSets().weapons!) expect(i18n.weaponName(id)).toBe(getDisplayName('weapons', id));
    for (const id of expectedIdSets().weapon_evolutions!) expect(i18n.weaponName(id)).toBe(getDisplayName('weapon_evolutions', id));
    for (const id of expectedIdSets().passives!) expect(i18n.passiveName(id)).toBe(getDisplayName('passives', id));
    for (const id of expectedIdSets().exclusive_passives!) expect(i18n.passiveName(id)).toBe(getDisplayName('exclusive_passives', id));
    for (const id of expectedIdSets().upgrades!) expect(i18n.upgradeName(id)).toBe(getDisplayName('upgrades', id));
    for (const id of expectedIdSets().stages!) expect(i18n.stageName(id)).toBe(getDisplayName('stages', id));
    for (const id of expectedIdSets().maps!) expect(i18n.mapName(id)).toBe(getDisplayName('maps', id));
    for (const id of expectedIdSets().enemies!) expect(i18n.enemyName(id)).toBe(getDisplayName('enemies', id));
    for (const id of expectedIdSets().elites!) expect(i18n.enemyName(id)).toBe(getDisplayName('elites', id));
    for (const id of expectedIdSets().bosses!) expect(i18n.enemyName(id)).toBe(getDisplayName('bosses', id));
    for (const id of expectedIdSets().chests!) expect(i18n.chestName(id)).toBe(getDisplayName('chests', id));
    for (const id of expectedIdSets().map_objects!) expect(i18n.mapObjectName(id)).toBe(getDisplayName('map_objects', id));
    for (const id of expectedIdSets().items!) expect(i18n.itemName(id)).toBe(getDisplayName('items', id));
    for (const id of expectedIdSets().achievements!) {
      expect(i18n.achievementName(id)).toBe(getDisplayName('achievements', id));
      expect(i18n.achievementTitle(id)).toBe(getAchievementTitle(id));
    }
    for (const id of expectedIdSets().achievement_categories!) expect(i18n.categoryLabel(id)).toBe(getDisplayName('achievement_categories', id));
    for (const id of expectedIdSets().attributes!) expect(i18n.attributeName(id)).toBe(getDisplayName('attributes', id));
    for (const id of expectedIdSets().resources!) expect(i18n.resourceName(id)).toBe(getDisplayName('resources', id));
    for (const id of expectedIdSets().statuses!) expect(i18n.statusName(id)).toBe(getDisplayName('statuses', id));
    for (const id of expectedIdSets().traits!) expect(i18n.traitName(id)).toBe(getDisplayName('traits', id));
    for (const id of expectedIdSets().ads!) {
      expect(i18n.adName(id)).toBe(getDisplayName('ads', id));
      expect(i18n.hasAdName(id)).toBe(true);
    }
    expect(i18n.hasAdName('AD99')).toBe(false);
    for (const id of expectedIdSets().cosmetics!) { expect(i18n.heroName('C01')).not.toBe('C01'); expect(getDisplayName('cosmetics', id).trim().length).toBeGreaterThan(0); }
  });

  it('keeps i18n free of ID-to-Chinese name tables (single source is the design JSON)', () => {
    const src = readFileSync(path.join(packageRoot, 'cocos/time-survival/assets/scripts/app/i18n.ts'), 'utf8');
    expect(src).not.toMatch(/const\s+(HEROES|WEAPONS|EVOLVED|PASSIVES|UPGRADES|SKINS|SKIN_LABEL|SKIN_FAMILY|STAGES|MAPS|ENEMIES|ITEMS|CHESTS|MAP_OBJECTS|CATEGORY)\b/);
    for (const literal of ['闻灯', '镇魂铃', '长明灯', '守灯旧人', '游魂', '无灯巷', '护身符', '剑势']) expect(src).not.toContain(literal);
  });
});

describe('terms and group terminology', () => {
  it('exposes docs/12 terms through getTerm/displayTerm and warns for missing keys', () => {
    for (const [key, value] of Object.entries(design.terms)) {
      expect(getTerm(key)).toBe(value);
      expect(i18n.displayTerm(key)).toBe(value);
      expect(String(value).trim().length).toBeGreaterThan(0);
    }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(getTerm('NO_SUCH_TERM')).toBe(design.placeholder);
    expect(i18n.displayTerm('NO_SUCH_TERM')).toBe(design.placeholder);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('NO_SUCH_TERM');
  });
});

describe('unknown IDs use a neutral placeholder, never the raw code', () => {
  it('returns ok:false with a diagnostic warning once and a placeholder without the bare ID', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const res = resolveName('heroes', 'C99');
    expect(res.ok).toBe(false);
    expect(res.name).toBe(design.placeholder);
    expect(res.name).not.toContain('C99');
    expect(res.warning).toContain('C99');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('C99');
    expect(resolveName('heroes', 'C99').name).toBe(design.placeholder);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(getDisplayName('heroes', 'C99')).toBe(design.placeholder);
    expect(i18n.heroName('C99')).toBe(design.placeholder);
    expect(i18n.heroName('C99')).not.toContain('C99');
  });

  it('falls back to the neutral placeholder for every name helper (unknown ID, skin, category, id lookup)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const helpers: Array<(id: string) => string> = [
      i18n.heroName, i18n.weaponName, i18n.passiveName, i18n.upgradeName, i18n.stageName, i18n.mapName,
      i18n.enemyName, i18n.chestName, i18n.mapObjectName, i18n.itemName, i18n.achievementName, i18n.achievementTitle,
      i18n.skinLabel, i18n.skinFamily, i18n.categoryLabel, i18n.attributeName, i18n.resourceName, i18n.statusName,
      i18n.traitName, i18n.displayTerm, i18n.weaponNameForHero, i18n.adName, i18n.trainingDescription,
    ];
    for (const fn of helpers) {
      const raw = 'ZZ_UNKNOWN_ID_42';
      const out = fn(raw);
      expect(out).toBe(design.placeholder);
      expect(out).not.toContain(raw);
    }
    expect(getDisplayNameForId('ZZ_UNKNOWN_ID_42')).toBe(design.placeholder);
    const missing = resolveId('ZZ_UNKNOWN_ID_42');
    expect(missing.ok).toBe(false);
    expect(missing.name).toBe(design.placeholder);
    expect(missing.warning).toContain('ZZ_UNKNOWN_ID_42');
    expect(getDisplayName('heroes', 'ZZ_UNKNOWN_ID_42')).toBe(design.placeholder);
    expect(formatName('heroes', 'ZZ_UNKNOWN_ID_42')).toBe(design.placeholder);
    expect(getAchievementTitle('ZZ_UNKNOWN_ID_42')).toBe(design.placeholder);
    expect(getGroupLabel('NO_SUCH_CATEGORY' as any)).toBe(design.placeholder);
    expect(warn).toHaveBeenCalled();
  });

  it('uses the neutral fallback for an unknown skin on a skinned weapon and a bad skin id', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // Unknown skins cannot display a raw ID: skinned weapons fall back to their first family name and warn.
    expect(getDisplayName('weapons', 'W10', { skin: 'SKIN_NOPE' })).toBe('机关枪');
    expect(getDisplayName('weapons', 'W10', { skin: 'SKIN_NOPE' })).not.toContain('SKIN_NOPE');
    expect(warn).toHaveBeenCalled();
    expect(getSkinLabel('SKIN_NOPE')).toBe(design.placeholder);
    expect(getSkinFamily('SKIN_NOPE')).toBeNull();
    expect(i18n.skinFamily('SKIN_NOPE')).toBe(design.placeholder);
  });
});

describe('runtime bundle registration and loader', () => {
  it('adopts a valid runtime bundle and resetDisplayNames restores embedded names', () => {
    const custom = cloneDesign(); custom.groups.heroes.C01 = '运行时测试英雄';
    expect(getDisplayName('heroes', 'C01')).toBe(design.groups.heroes.C01);
    expect(registerDisplayNames(custom)).toEqual({ ok: true, errors: [] });
    expect(getDisplayName('heroes', 'C01')).toBe('运行时测试英雄');
    expect(i18n.heroName('C01')).toBe('运行时测试英雄');
    expect(getDisplayNames().groups.heroes.C01).toBe('运行时测试英雄');
    resetDisplayNames();
    expect(getDisplayName('heroes', 'C01')).toBe(design.groups.heroes.C01);
  });

  it('rejects invalid bundles and keeps the currently active bundle', () => {
    const custom = cloneDesign(); custom.groups.heroes.C01 = '保留运行时英雄';
    expect(registerDisplayNames(custom).ok).toBe(true);
    const badSchema = cloneDesign(); badSchema.schemaVersion = 2;
    const missingGroup = cloneDesign(); delete missingGroup.groups.heroes;
    const emptyGroup = cloneDesign(); emptyGroup.groups.heroes = {};
    const blankName = cloneDesign(); blankName.groups.heroes.C01 = '   ';
    const unknownGroup = cloneDesign(); unknownGroup.groups.mystery = { X01: 'x' };
    const missingPlaceholder = cloneDesign(); missingPlaceholder.placeholder = '';
    const missingSkins = cloneDesign(); delete missingSkins.skins;
    const cases = [null, {}, badSchema, missingGroup, emptyGroup, blankName, unknownGroup, missingPlaceholder, missingSkins];
    for (const candidate of cases) {
      const result = registerDisplayNames(candidate);
      expect(result.ok).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(getDisplayName('heroes', 'C01')).toBe('保留运行时英雄');
    }
  });

  it('loads a valid JSON resource through the injected reader and updates shared lookups', async () => {
    const custom = cloneDesign(); custom.groups.heroes.C01 = '资源英雄';
    let requestedPath = '';
    const outcome = await startDisplayNamesLoad((path) => { requestedPath = path; return Promise.resolve(custom); }).result;
    expect(requestedPath).toBe('data/display-names');
    expect(outcome).toEqual({ status: 'loaded' });
    expect(i18n.heroName('C01')).toBe('资源英雄');
  });

  it('keeps embedded names on invalid JSON, rejected or throwing readers', async () => {
    const invalid = cloneDesign(); invalid.groups.heroes = {};
    const invalidOutcome = await startDisplayNamesLoad(() => Promise.resolve(invalid)).result;
    expect(invalidOutcome.status).toBe('invalid');
    expect(invalidOutcome.status === 'invalid' ? invalidOutcome.errors.length : 0).toBeGreaterThan(0);
    expect(i18n.heroName('C01')).toBe(design.groups.heroes.C01);
    const failed = await startDisplayNamesLoad(() => Promise.reject(new Error('offline'))).result;
    expect(failed.status).toBe('failed');
    expect(failed.status === 'failed' ? failed.reason : '').toContain('offline');
    const thrown = await startDisplayNamesLoad(() => { throw new Error('sync boom'); }).result;
    expect(thrown.status).toBe('failed');
    expect(i18n.heroName('C01')).toBe(design.groups.heroes.C01);
  });

  it('times out without waiting forever, keeps embedded names and ignores late results', async () => {
    const late = deferred<unknown>();
    let fire: (() => void) | null = null; let cancelledTimers = 0;
    const pending = startDisplayNamesLoad(() => late.promise, {
      timeoutMs: 25,
      scheduleTimeout: (cb) => { fire = cb; return () => { cancelledTimers += 1; }; },
    });
    expect(typeof fire).toBe('function');
    fire!();
    const outcome = await pending.result;
    expect(outcome.status).toBe('timeout');
    expect(cancelledTimers).toBe(1);
    expect(i18n.heroName('C01')).toBe(design.groups.heroes.C01);
    const custom = cloneDesign(); custom.groups.heroes.C01 = '迟到英雄';
    late.resolve(custom);
    await Promise.resolve(); await Promise.resolve(); await new Promise((r) => setTimeout(r, 0));
    expect(i18n.heroName('C01')).toBe(design.groups.heroes.C01);
  });

  it('cancels cleanly and ignores a late successful response', async () => {
    const late = deferred<unknown>();
    const pending = startDisplayNamesLoad(() => late.promise, { timeoutMs: 1000, scheduleTimeout: () => () => {} });
    pending.cancel();
    expect((await pending.result).status).toBe('cancelled');
    const custom = cloneDesign(); custom.groups.heroes.C01 = '取消后英雄';
    late.resolve(custom);
    await Promise.resolve(); await Promise.resolve(); await new Promise((r) => setTimeout(r, 0));
    expect(i18n.heroName('C01')).toBe(design.groups.heroes.C01);
  });
});

describe('generated artifacts stay in sync with the design source', () => {
  it('design JSON, runtime resource JSON and embedded names bundle are identical', () => {
    const resource = readJson('cocos', 'time-survival', 'assets', 'resources', 'data', 'display-names.json');
    expect(resource).toEqual(design);
    expect(JSON.parse(JSON.stringify(DISPLAY_NAMES))).toEqual(design);
    expect(DISPLAY_NAMES_RESOURCE_PATH).toBe('data/display-names');
    expect(existsSync(path.join(packageRoot, 'cocos', 'time-survival', 'assets', 'resources', DISPLAY_NAMES_RESOURCE_PATH + '.json'))).toBe(true);
    expect(existsSync(path.join(packageRoot, 'cocos', 'time-survival', 'assets', 'scripts', 'data', 'names.ts'))).toBe(true);
  });


describe('player-visible UI uses display names, not raw content codes', () => {
  it('stage cards keep names localized and never show raw boss IDs (DEC-32 shared timeline)', () => {
    const cards = vm.buildStageCards(vm.emptySnapshotLike(), 'S01');
    expect(cards).toHaveLength(3);
    for (const card of cards) {
      expect(card.bossLabel).toBe('');
      expect(JSON.stringify(card)).not.toMatch(/\bB0[1-3]\b/);
    }
    expect(cards.map((c) => c.name)).toEqual(stagesCfg.stages.map((s: any) => design.groups.stages[String(s.id)]));
  });

  it('codex type labels come from the design groupLabels, never UI literals', () => {
    const snap = vm.emptySnapshotLike();
    for (const slot of vm.codexWeaponSlots(snap, 'C01', false)) expect(slot.kindLabel).toBe(design.groupLabels.weapons);
    for (const slot of vm.codexWeaponSlots(snap, 'C01', true)) expect(slot.kindLabel).toBe(design.groupLabels.weapon_evolutions);
    for (const slot of vm.codexPassiveSlots(snap)) expect(slot.kindLabel).toBe(design.groupLabels[slot.id.startsWith('SI') ? 'exclusive_passives' : 'passives']);
    for (const slot of vm.codexEnemySlots(snap)) expect(slot.kindLabel).toBe(design.groupLabels[slot.id.startsWith('B') ? 'bosses' : slot.id.startsWith('EL') ? 'elites' : 'enemies']);
    for (const slot of vm.codexMapObjectSlots(snap)) expect(slot.kindLabel).toBe(design.groupLabels.map_objects);
    const modelSource = readFileSync(path.join(packageRoot, 'cocos', 'time-survival', 'assets', 'scripts', 'app', 'viewModels.ts'), 'utf8');
    expect(modelSource).toContain("getGroupLabel(evolved ? 'weapon_evolutions' : 'weapons')");
    expect(modelSource).toContain("getGroupLabel(si ? 'exclusive_passives' : 'passives')");
    expect(modelSource).not.toContain("const kindLabel = evolved ? '进化形态' : '基础武器'");
  });

  it('legacy upgrade cards never print the raw item code below a fallback icon', () => {
    const battle = readFileSync(path.join(packageRoot, 'cocos', 'time-survival', 'assets', 'scripts', 'app', 'pagesBattle.ts'), 'utf8');
    expect(battle).not.toContain('String(card.itemId).slice(');
    expect(battle).toContain('return { title: nm, sub:');
    expect(battle).not.toContain('title: u.title || nm');
    // The training card is data-neutral in the simulator; both renderers resolve its copy from design.
    expect(battle).toContain("card.kind === 'training' && itemId");
    expect(battle).toContain('trainingTitle(itemId)');
    expect(battle).toContain('trainingSubtitle(cur)');
    expect(battle).toContain('upgradeCardDescription(card, heroId)');
    expect(battle).toContain('info.description || tr(\'upgrade.no_desc\'');
    expect(battle).not.toContain('d.wrapped(card.description');
  });

  it('native Cocos run screens resolve upgrade, chest, settlement and HUD names via the presentation layer', () => {
    const native = readFileSync(path.join(packageRoot, 'cocos', 'time-survival', 'assets', 'scripts', 'cocos', 'NativeApp.ts'), 'utf8');
    expect(native).toContain("import { chestResultDisplay, settlementUnlockNames, upgradeCardDisplay } from '../app/runDisplayText'");
    expect(native).toContain('const display = upgradeCardDisplay(c, this.runHeroId, this.snap)');
    expect(native).toContain("display.subtitle ?? ''");
    expect(native).toContain("display.description ?? ''");
    expect(native).toContain('chestResultDisplay(cr, this.runHeroId)');
    expect(native).toContain('settlementUnlockNames(this.lastNewUnlocks)');
    // HUD names come from the shared presentation layer for each independent weapon/passive slot.
    expect(native).toContain('buildHudSlotViews(group.kind, group.items, group.count, group.nameOf)');
    expect(native).toContain('weaponNameForHero(id, this.runHeroId)');
    expect(native).toContain('passiveName(id)');
    expect(native).not.toContain("String(w.id) + ' Lv.'");
    expect(native).not.toContain("tag + ' ' + c.title + lvl");
    expect(native).not.toContain('const names = (arr: any)');
    expect(native).not.toContain('u.name ?? u.achievementId');
    const upgradeAt = native.indexOf('private showUpgrade(): void');
    expect(upgradeAt).toBeGreaterThan(-1);
    const upgradeBody = native.slice(upgradeAt, upgradeAt + 3200);
    expect(upgradeBody).not.toMatch(/c\.subtitle|c\.description/);
  });

  it('keeps previously found raw-code fallbacks out of UI source text', () => {
    const appDir = path.join(packageRoot, 'cocos', 'time-survival', 'assets', 'scripts', 'app');
    const read = (name: string): string => readFileSync(path.join(appDir, name), 'utf8');
    const meta = read('pagesMeta.ts');
    expect(meta).not.toContain('基础 W01–W17');
    expect(meta).not.toContain('进化 WE01–WE17');
    expect(meta).not.toContain('仅 W09');
    expect(meta).not.toContain("tr('weapon.'");
    expect(meta).not.toContain('cfg?.name_zh ?? cfg?.name ?? id');
    expect(meta).not.toContain("c.id.replace(/^U0?/");
    expect(meta).not.toContain("d.text('' + c.id");
    const run = read('pagesRun.ts');
    expect(run).not.toContain('d.text(u.id');
    const battle = read('pagesBattle.ts');
    expect(battle).not.toContain('仅 W09');
    expect(battle).not.toContain("tr('weapon.'");
    expect(battle).toContain('weaponNameForHero(wc.evolution_id, heroId)');
    const modals = read('modals.ts');
    expect(modals).not.toContain("targetLabel || targetId || ''");
    expect(modals).not.toContain('AD_LABEL[kind] ?? kind');
    expect(modals).toContain('weaponNameForHero(String(targetId), app.runHeroId)');
    expect(modals).toContain('heroName(String(targetId))');
    expect(modals).not.toContain('AD_LABEL');
    expect(modals).toContain('hasAdName(kind) ? adName(kind) : displayTerm(\'adGeneric\')');
    expect(modals).toContain('const hasKind = hasAdName(kind)');
    expect(design.terms.adGeneric).toBe('激励视频奖励');
    expect(design.groups.ads).toMatchObject({ AD01: '失败前复活', AD04: '每日额外金币' });
  });

  it('keeps neutral UI fallback copy free of content IDs while leaving doc sections untouched', () => {
    const fallback = texts.ui_doc13_neutral_keys_fallback as Record<string, unknown>;
    expect(typeof fallback['compendium.only_w09_tag']).toBe('string');
    expect(String(fallback['compendium.only_w09_tag']).trim().length).toBeGreaterThan(0);
    for (const [key, value] of Object.entries(fallback)) {
      if (typeof value !== 'string') continue;
      expect(value, key).not.toMatch(/\b(?:W|WE|A|S|C|E|EL|B|U|P|SI)\d{2}\b/);
    }
  });
});

  it('native Cocos host loads the display-name JSON before first named page', () => {
    const nativeAppPath = path.join(packageRoot, 'cocos', 'time-survival', 'assets', 'scripts', 'cocos', 'NativeApp.ts');
    const native = readFileSync(nativeAppPath, 'utf8');
    expect(native).toContain("from '../app/displayNamesRuntime'");
    expect(native).toContain('DISPLAY_NAMES_RESOURCE_PATH');
    expect(native).toContain('this.loadAsset<JsonAsset>(DISPLAY_NAMES_RESOURCE_PATH, JsonAsset)');
    const bootAt = native.indexOf('async boot(): Promise<void>');
    const bootEnd = native.indexOf('private continueAfterLoad', bootAt);
    expect(bootAt).toBeGreaterThan(-1);
    expect(bootEnd).toBeGreaterThan(bootAt);
    const bootBody = native.slice(bootAt, bootEnd);
    expect(bootBody).toContain('await this.loadDisplayNames();');
    expect(bootBody.indexOf('await this.loadDisplayNames();')).toBeLessThan(bootBody.indexOf('this.continueAfterLoad();'));
    expect(native).toContain('this.pendingDisplayNames?.cancel()');
  });

  it('build-names.mjs --check passes (generation is reproducible and current)', () => {
    const script = path.join(packageRoot, 'tooling', 'scripts', 'build-names.mjs');
    const src = readFileSync(script, 'utf8');
    expect(src).toContain('design/display-names.json');
    expect(src).toContain('assets/scripts/data/names.ts');
    expect(src).toContain('assets/resources/data/display-names.json');
    const run = spawnSync(process.execPath, [script, '--check'], { cwd: packageRoot, encoding: 'utf8' });
    expect(run.status, String(run.stderr || run.stdout)).toBe(0);
  });
});

describe('run snapshot presentation resolves stable IDs through display names', () => {
  const rawCode = /\b(?:WE|W|A|S|C|E|EL|B|U|P|SI)\d{2}\b/;

  it('formats weapon HUD slots for the current hero (including W10 skins) without raw IDs', () => {
    expect(formatWeaponLoadout([{ id: 'W01', level: 1 }, { id: 'WE01', level: 2 }], 'C01')).toBe('灯火 Lv.1  ·  长明灯 Lv.2');
    expect(formatWeaponLoadout([{ id: 'W10', level: 3 }], 'C06')).toBe(design.groups.weapons.W10.SKIN_W10_A + ' Lv.3');
    expect(formatWeaponLoadout([{ id: 'W10', level: 3 }], 'C01')).toBe(design.groups.weapons.W10.SKIN_W10_B + ' Lv.3');
    expect(formatWeaponLoadout([{ id: 'W10', level: 1 }, { id: 'WE10', level: 2 }], 'C06')).not.toContain('WE10');
    expect(formatWeaponLoadout([], 'C01')).toBe('');
  });

  it('upgrade card titles ignore simulator diagnostic prefixes for every weapon and passive', () => {
    for (const w of weaponsCfg.weapons.filter((x: any) => x.form === 'base')) {
      const title = upgradeCardTitle({ kind: 'weapon', itemId: w.id, title: w.id + ' ' + w.name }, 'C01');
      expect(title).toBe(i18n.weaponNameForHero(w.id, 'C01'));
      expect(title).not.toMatch(rawCode);
    }
    for (const p of passivesCfg.passives) {
      const title = upgradeCardTitle({ kind: 'passive', itemId: p.id, title: p.id + ' ' + p.name }, 'C01');
      expect(title).toBe(i18n.passiveName(p.id));
      expect(title).not.toMatch(rawCode);
    }
    for (const attr of Object.keys(design.groups.attributes)) {
      const title = upgradeCardTitle({ kind: 'training', itemId: attr, title: '修行 · ' + attr }, 'C01');
      expect(title).toContain(design.groups.attributes[attr]);
      expect(title).not.toContain(attr);
    }
    expect(upgradeCardTitle({ kind: 'heal', itemId: null, title: '恢复 25 生命' }, 'C01')).toBe('恢复 25 生命');
    expect(upgradeCardTitle({ kind: 'gold', itemId: null, title: '获得 30 金币' }, 'C01')).toBe('获得 30 金币');
    expect(upgradeCardTitle({ kind: 'unknown', itemId: 'W03', title: 'W03 镇魂铃' }, 'C01')).toBe('补给');
  });

  it('chest results use registry names for evolutions and auto-upgrades, including passives and gold', () => {
    const display = chestResultDisplay({
      evolutions: [{ from: 'W01', to: 'WE01', title: '长明灯' }],
      upgrades: [{ itemId: 'W03', title: 'W03 镇魂铃', level: 3 }, { itemId: 'P01', title: 'P01 灯芯', level: 2 }, { itemId: 'SI01', title: 'SI01 剑势', level: 1 }],
      goldConversions: 60,
      extraText: ['无可升级项：每次转为 60 金币'],
    }, 'C06');
    expect(display.evolutions).toEqual(['灯火 → 长明灯']);
    expect(display.upgrades).toEqual([design.groups.weapons.W03, design.groups.passives.P01, design.groups.exclusive_passives.SI01]);
    expect(display.goldConversions).toBe(60);
    expect(display.extraText).toHaveLength(1);
    const serialized = JSON.stringify(display);
    expect(serialized).not.toMatch(rawCode);
  });

  it('settlement unlock names resolve the achievementId-only runtime shape', () => {
    const names = settlementUnlockNames([{ achievementId: 'A01' }, { achievementId: 'A30' }, { achievementId: 'A36' }]);
    expect(names).toEqual(['A01', 'A30', 'A36'].map((id) => design.groups.achievements[id].name));
    expect(names.join('、')).not.toMatch(rawCode);
  });
});

describe('training cards, ads and narrative prose resolve stable IDs through the design source', () => {
  it('keeps 18 full training descriptions and both templates in the design source', () => {
    const attrs = Object.keys(design.groups.attributes).sort();
    expect(attrs).toHaveLength(18);
    expect(Object.keys(design.training.descriptions).sort()).toEqual(attrs);
    expect(design.training.titleTemplate).toContain('{name}');
    expect(design.training.subtitleTemplate).toContain('{level}');
    for (const id of attrs) {
      const designed = design.training.descriptions[id];
      expect(typeof designed, id).toBe('string');
      expect(designed.trim().length, id).toBeGreaterThan(0);
      expect(designed, id).not.toContain(id);
      expect(containsRawStableId(designed), id + ': ' + designed).toBe(false);
      expect(getTrainingDescription(id)).toBe(designed);
      expect(i18n.trainingDescription(id)).toBe(designed);
      const title = formatTrainingTitle(id);
      expect(title).toBe('修行 · ' + design.groups.attributes[id]);
      expect(i18n.trainingTitle(id)).toBe(title);
      expect(title).not.toContain(id);
      expect(containsRawStableId(title), id + ': ' + title).toBe(false);
    }
    expect(formatTrainingSubtitle(7)).toBe('已修行 7 层');
    expect(i18n.trainingSubtitle(0)).toBe('已修行 0 层');
    expect(formatTrainingSubtitle(-3)).toBe('已修行 0 层');
    expect(formatTrainingSubtitle(3.9)).toBe('已修行 3 层');
    expect(formatTrainingSubtitle(Number.NaN)).toBe('已修行 0 层');
    expect(i18n.trainingSubtitle(12)).toBe('已修行 12 层');
  });

  it('unknown training IDs and unknown prose IDs warn and use only the neutral placeholder', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const desc = getTrainingDescription('ATTR_NOT_RECORDED');
    expect(desc).toBe(design.placeholder);
    expect(desc).not.toContain('ATTR_NOT_RECORDED');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(i18n.trainingDescription('ATTR_NOT_RECORDED')).toBe(design.placeholder);
    expect(warn).toHaveBeenCalledTimes(1);
    const title = formatTrainingTitle('ATTR_NOT_RECORDED');
    expect(title).toContain(design.placeholder);
    expect(title).not.toContain('ATTR_NOT_RECORDED');
    const prose = humanizeStableIds('在 S99 触发 AD77 与 ATTR_UNKNOWN。');
    expect(prose).toContain(design.placeholder);
    expect(prose).not.toContain('S99');
    expect(prose).not.toContain('AD77');
    expect(prose).not.toContain('ATTR_UNKNOWN');
    expect(warn).toHaveBeenCalled();
  });

  it('validates training copy as part of a runtime bundle and restores it on reset', () => {
    const missing = cloneDesign(); delete missing.training;
    const noDescription = cloneDesign(); delete noDescription.training.descriptions.ATTR_MAX_HP;
    const extraDescription = cloneDesign(); extraDescription.training.descriptions.ATTR_FAKE = '凭空属性';
    const badTitle = cloneDesign(); badTitle.training.titleTemplate = '缺少占位';
    const badSubtitle = cloneDesign(); badSubtitle.training.subtitleTemplate = '缺少层数';
    const blank = cloneDesign(); blank.training.descriptions.ATTR_MAX_HP = '   ';
    for (const candidate of [missing, noDescription, extraDescription, badTitle, badSubtitle, blank]) {
      const result = registerDisplayNames(candidate);
      expect(result.ok).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(getTrainingDescription('ATTR_MAX_HP')).toBe(design.training.descriptions.ATTR_MAX_HP);
    }
    const custom = cloneDesign();
    custom.training.titleTemplate = '试炼 · {name}';
    custom.training.subtitleTemplate = '{level} 层试炼';
    custom.training.descriptions.ATTR_MAX_HP = '自定义生命修行说明';
    expect(registerDisplayNames(custom)).toEqual({ ok: true, errors: [] });
    expect(formatTrainingTitle('ATTR_MAX_HP')).toBe('试炼 · 生命上限');
    expect(formatTrainingSubtitle(4)).toBe('4 层试炼');
    expect(getTrainingDescription('ATTR_MAX_HP')).toBe('自定义生命修行说明');
    resetDisplayNames();
    expect(formatTrainingTitle('ATTR_MAX_HP')).toBe('修行 · 生命上限');
    expect(getTrainingDescription('ATTR_MAX_HP')).toBe(design.training.descriptions.ATTR_MAX_HP);
  });

  it('builds training cards from design copy and the live training stacks for all 18 attributes', () => {
    for (const id of Object.keys(design.groups.attributes)) {
      const shown = upgradeCardDisplay({
        kind: 'training', itemId: id, title: '错误旧标题 ' + id, subtitle: '旧 Lv.99', description: '错误旧描述 ' + id, nextLevel: 99, tag: 'upgrade',
      }, 'C01', { player: { training: { [id]: 4 } } });
      expect(shown.title).toBe(formatTrainingTitle(id));
      expect(shown.subtitle).toBe('已修行 4 层');
      expect(shown.description).toBe(design.training.descriptions[id]);
      expect(shown.title).not.toContain(id);
      expect(containsRawStableId(JSON.stringify(shown)), id).toBe(false);
    }
    const zero = upgradeCardDisplay({ kind: 'training', itemId: 'ATTR_MAX_HP', title: '', subtitle: '', description: '', nextLevel: 1, tag: 'new' }, 'C01', { player: { training: {} } });
    expect(zero.title).toBe('修行 · ' + design.groups.attributes.ATTR_MAX_HP);
    expect(zero.subtitle).toBe('已修行 0 层');
    expect(zero.description).toBe(design.training.descriptions.ATTR_MAX_HP);
    expect(upgradeCardSubtitle({ kind: 'training', itemId: 'ATTR_MAX_HP', subtitle: '随便' }, 'C01', { player: { training: { ATTR_MAX_HP: 3 } } })).toBe('已修行 3 层');
    expect(upgradeCardDescription({ kind: 'training', itemId: 'ATTR_MAX_HP', description: '随便' }, 'C01')).toBe(design.training.descriptions.ATTR_MAX_HP);
  });

  it('weapon, passive, exclusive passive, heal and gold cards present names and progress without raw codes', () => {
    const state = { player: { training: {}, weapons: [{ id: 'W01', level: 2 }], passives: [{ id: 'P01', level: 1 }, { id: 'SI01', level: 1 }] } };
    const weapon = upgradeCardDisplay({ kind: 'weapon', itemId: 'W01', title: 'W01 旧标题', subtitle: '旧', description: '强化 W03 的效果', nextLevel: 3 }, 'C01', state);
    expect(weapon.title).toBe(i18n.weaponNameForHero('W01', 'C01'));
    expect(weapon.subtitle).toBe(design.groupLabels.weapons + ' · Lv.2 → Lv.3');
    expect(weapon.description).toContain(design.groups.weapons.W03);
    expect(containsRawStableId(JSON.stringify(weapon))).toBe(false);
    const weaponNew = upgradeCardDisplay({ kind: 'weapon', itemId: 'W03', title: 'W03 旧标题', subtitle: '武器 · 新获得', description: '', nextLevel: 1, tag: 'new' }, 'C01', state);
    expect(weaponNew.title).toBe(design.groups.weapons.W03);
    expect(weaponNew.subtitle).toBe(design.groupLabels.weapons + ' · Lv.1');
    const passive = upgradeCardDisplay({ kind: 'passive', itemId: 'P01', title: 'P01 旧标题', subtitle: '旧', description: '与 P02 搭配' }, 'C01', state);
    expect(passive.title).toBe(design.groups.passives.P01);
    expect(passive.subtitle).toBe(design.groupLabels.passives + ' · Lv.1 → Lv.2');
    expect(passive.description).toContain(design.groups.passives.P02);
    expect(containsRawStableId(JSON.stringify(passive))).toBe(false);
    const exclusive = upgradeCardDisplay({ kind: 'passive', itemId: 'SI01', title: 'SI01 旧标题', subtitle: '旧', description: '强化 SI02', nextLevel: 2 }, 'C05', state);
    expect(exclusive.title).toBe(design.groups.exclusive_passives.SI01);
    expect(exclusive.subtitle).toBe(design.groupLabels.exclusive_passives + ' · Lv.1 → Lv.2');
    expect(exclusive.description).toContain(design.groups.exclusive_passives.SI02);
    expect(containsRawStableId(JSON.stringify(exclusive))).toBe(false);
    const heal = upgradeCardDisplay({ kind: 'heal', title: '恢复 25 生命', subtitle: '兜底奖励', description: '在 S03 打开 CHEST01 恢复' }, 'C01', state);
    expect(heal.title).toBe('恢复 25 生命');
    expect(heal.subtitle).toBe('兜底奖励');
    expect(heal.description).toContain(design.groups.stages.S03);
    expect(heal.description).toContain(design.groups.chests.CHEST01);
    expect(containsRawStableId(JSON.stringify(heal))).toBe(false);
    const fallback = upgradeCardDisplay({ kind: 'nonsense', title: 'W03 镇魂铃' }, 'C01', state);
    expect(fallback.title).toBe('补给');
  });

  it('humanizes every achievement condition and upgrade effect without raw codes, markdown or placeholders', () => {
    for (const id of Object.keys(design.groups.achievements)) {
      const text = i18n.achievementConditionText(id);
      expect(text.trim().length, id).toBeGreaterThan(0);
      expect(containsRawStableId(text), id + ': ' + text).toBe(false);
      expect(text, id).not.toContain(id);
      expect(text, id).not.toContain(design.placeholder);
      expect(text, id).not.toContain(String.fromCharCode(96));
      expect(text, id).not.toContain('**');
      expect(i18n.descriptionFor('achievement', id)).toBe(text);
    }
    expect(i18n.achievementConditionText('A12')).toContain(design.groups.attributes.ATTR_REVIVAL);
    expect(i18n.achievementConditionText('A12')).toContain(design.groups.ads.AD01);
    expect(i18n.achievementConditionText('A17')).toContain(design.groups.map_objects.MO03);
    expect(i18n.achievementConditionText('A18')).toContain('3 个达到 Lv.4 的被动道具');
    expect(i18n.achievementConditionText('A18')).not.toContain(design.groups.items.ITEM05);
    expect(i18n.achievementConditionText('A18')).not.toContain('惊雷三落');
    expect(i18n.achievementConditionText('A20')).toContain(design.groups.chests.CHEST01);
    expect(i18n.achievementConditionText('A20')).toContain(design.groups.chests.CHEST02);
    expect(i18n.achievementConditionText('A21')).toContain('Lv.6');
    expect(i18n.achievementConditionText('A30')).toContain(design.groups.map_objects.MO04);
    expect(i18n.achievementConditionText('A30')).not.toContain('**');
    expect(i18n.achievementConditionText('A32')).toContain(design.groups.bosses.B01);
    expect(i18n.achievementConditionText('A33')).toContain(design.groups.ads.AD04);
    for (const id of Object.keys(design.groups.upgrades)) {
      for (const level of [null, 1, 3]) {
        const text = i18n.upgradeEffectText(id, level);
        expect(text.trim().length, id).toBeGreaterThan(0);
        expect(containsRawStableId(text), id + ': ' + text).toBe(false);
        expect(text, id).not.toContain(design.placeholder);
      }
    }
    expect(i18n.upgradeEffectText('U08', 1)).toContain(design.groups.attributes.ATTR_COOLDOWN);
    expect(i18n.upgradeEffectText('U10', 1)).toContain(design.groups.attributes.ATTR_GREED);
    expect(i18n.upgradeEffectText('U10', 1)).not.toContain('金币加成');
    expect(i18n.upgradeEffectText('U12', 1)).toContain(design.groups.upgrades.U12);
  });

  it('humanizeStableIds resolves prose tokens, strips rule markup and warns once for unknown IDs', () => {
    expect(containsRawStableId('在 W03 打开 CHEST01，升至 L6 并触发 ATTR_REVIVAL / AD01。')).toBe(true);
    expect(containsRawStableId('寻常说明与 Lv.6 没有裸编号')).toBe(false);
    expect(containsRawStableId(design.groups.weapons.W03 + ' ' + design.groups.chests.CHEST01)).toBe(false);
    const text = humanizeStableIds('在 S03 打开 CHEST01，再升至 L6 并触发 ATTR_REVIVAL / AD01。');
    expect(text).toContain(design.groups.stages.S03);
    expect(text).toContain(design.groups.chests.CHEST01);
    expect(text).toContain(design.groups.attributes.ATTR_REVIVAL);
    expect(text).toContain(design.groups.ads.AD01);
    expect(text).toContain('Lv.6');
    expect(containsRawStableId(text)).toBe(false);
    expect(text).not.toContain(String.fromCharCode(96));
    expect(humanizeStableIds('**隐藏** 与 `W03`')).toBe('隐藏 与 ' + design.groups.weapons.W03);
    expect(humanizeStableIds('')).toBe('');
    expect(humanizeStableIds(null)).toBe('');
    expect(humanizeStableIds(undefined)).toBe('');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const unknown = humanizeStableIds('未知 W99、S99、AD77 与 ATTR_UNKNOWN。');
    expect(unknown).toContain(design.placeholder);
    expect(unknown).not.toContain('W99');
    expect(unknown).not.toContain('S99');
    expect(unknown).not.toContain('AD77');
    expect(unknown).not.toContain('ATTR_UNKNOWN');
    expect(warn).toHaveBeenCalled();
  });

  it('A18 uses the redefined three max-level passives condition and current name (old name is historical only)', () => {
    const a18 = achievementsCfg.achievements.find((a: any) => a.id === 'A18');
    expect(a18.category_id).toBe('challenge');
    expect(a18.trigger).toEqual({ kind: 'passives_at_max_level', count: 3, level: 4, includesGeneralP: true, includesExclusiveSI: true, simultaneous: true, scope: 'run' });
    expect(a18.condition_text_zh).toContain('3 个达到 L4 的被动道具');
    expect(a18.condition_text_zh).not.toContain('ITEM05');
    expect(design.groups.achievements.A18).toMatchObject({ name: '三印归心', title: '三印归心', category: 'challenge' });
    expect(i18n.achievementConditionText('A18')).toContain('Lv.4');
    expect(i18n.achievementConditionText('A18')).not.toContain(design.groups.items.ITEM05);
    expect(i18n.achievementName('A18')).toBe('三印归心');
    expect(texts.content_names.achievements.A18).toMatchObject({ name: '三印归心', title: '三印归心', category: '挑战' });
    for (const rel of [['design', 'display-names.json'], ['cocos', 'time-survival', 'assets', 'resources', 'data', 'display-names.json'], ['cocos', 'time-survival', 'assets', 'scripts', 'data', 'names.ts'], ['cocos', 'time-survival', 'assets', 'scripts', 'data', 'gameData.ts']]) {
      const text = readFileSync(path.join(packageRoot, ...rel), 'utf8');
      expect(text, rel.join('/')).not.toContain('惊雷三落');
      expect(text, rel.join('/')).toContain('三印归心');
    }
  });

  it('hidden achievement copy and generated text data no longer point at S03', () => {
    const hint = texts.ui_doc12_authoritative?.['hidden_achievement.neutral_hint']?.text ?? '';
    expect(hint.length).toBeGreaterThan(0);
    expect(achievementsCfg.hidden_policy.pre_unlock_display.neutral_hint_text_zh).toBe(hint);
    expect(hint).not.toContain('S03');
    expect(containsRawStableId(hint)).toBe(false);
    const source = readFileSync(path.join(packageRoot, 'cocos', 'time-survival', 'assets', 'scripts', 'data', 'gameData.ts'), 'utf8');
    expect(source).not.toContain('S03 中还有隐藏交互物');
  });
});
