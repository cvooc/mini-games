/** Pure UI-state mapping derived from GAME_DATA and account snapshots (no browser). */
import { describe, it, expect } from 'vitest';
import { buildHeroCards, buildStageCards, buildAchievementCards, buildUpgradeCards, achievementProgress, achievementCategoryOrder, achievementCategoryOf, achievementCfgList, codexWeaponSlots, codexPassiveSlots, codexEnemySlots, codexMapObjectSlots, sumSeen, ad04RemainingToday, localDateKey, clearedStage, heroStatus, stageUnlockAchievement, weaponSlotNames, upgradeNextCost, upgradeMaxLevel, goldShortfall, unlockedHeroCount, defaultHeroSelection, upgradeCfgList, emptySnapshotLike, weaponSkinForHero, weaponSkinVariants, weaponIconQueryIdForHero, resolveCodexIconQueryId, iconQueryIdForWeapon, iconQueryIdForAchievement, iconQueryIdForUpgrade, iconQueryIdForHero, iconQueryIdForEnemy, iconQueryIdForPassive, iconQueryIdForLandmark } from '../../../cocos/time-survival/assets/scripts/app/viewModels';
import type { SnapshotLike } from '../../../cocos/time-survival/assets/scripts/app/viewModels';
import { achievementName, achievementTitle, heroName, weaponNameForHero } from '../../../cocos/time-survival/assets/scripts/app/i18n';

function snap(patch: Partial<SnapshotLike> = {}): SnapshotLike { return { ...emptySnapshotLike(), ownedHeroIds: ['C01'], unlockedStageIds: ['S01'], unlockedTitleIds: [], ...patch }; }
const text = (v: unknown): string => String(v ?? '');

describe('config content available to UI mapping', () => {
  it('reads six heroes, three stages, twelve upgrades and five achievement categories', () => {
    expect(codexWeaponSlots(snap(), 'C01', false).length).toBeGreaterThanOrEqual(0);
    const heroes = buildHeroCards(snap(), 'C01');
    expect(heroes.map((h) => h.id)).toEqual(['C01', 'C02', 'C03', 'C04', 'C05', 'C06']);
    expect(heroes[0]!.name).toBe(heroName('C01'));
    expect(buildStageCards(snap(), 'S01').map((s) => s.id)).toEqual(['S01', 'S02', 'S03']);
    expect(buildUpgradeCards(snap()).map((u) => u.id)).toEqual(['U01','U02','U03','U04','U05','U06','U07','U08','U09','U10','U11','U12']);
    expect(achievementCategoryOrder()).toHaveLength(5);
    expect(achievementCfgList().length).toBe(36);
    expect(upgradeCfgList().length).toBe(12);
  });
  it('delegates display copy to texts.json and never returns empty names for core content', () => {
    for (const h of buildHeroCards(snap(), 'C01')) expect(h.name.trim().length).toBeGreaterThan(0);
    for (const w of [...codexWeaponSlots(snap(), 'C01', false), ...codexWeaponSlots(snap(), 'C01', true)]) expect(w.name.trim().length).toBeGreaterThan(0);
    expect(weaponNameForHero('W10', 'C06')).not.toBe(weaponNameForHero('W10', 'C01'));
    for (const a of achievementCfgList()) expect(achievementName(String(a.id)).trim().length).toBeGreaterThan(0);
  });
});

describe('hero selection mapping', () => {
  it('supports owned / hire / locked / disabled states from config + snapshot', () => {
    const locked = buildHeroCards(snap({ gold: 200 }), 'C01');
    expect(locked[0]).toMatchObject({ status: 'owned', selected: true, buttonLabel: '已选', buttonEnabled: true, action: 'select' });
    // C02 is qualified by A04 (per configuration); without it the card is locked and points at the qualification achievement.
    const c02Locked = locked.find((h) => h.id === 'C02')!;
    expect(c02Locked.status).toBe('locked');
    expect(c02Locked.qualificationAchievementId).toBeTruthy();
    expect(c02Locked.buttonLabel).toBe('去解锁');
    const owned = snap({ ownedHeroIds: ['C01', 'C02'], achievements: { A04: { unlockedAt: 1 } } });
    expect(heroStatus(owned, 'C02')).toBe('owned');
    // When qualified but not owned, the card becomes a hire offer; fee comes from config.
    const qualified = snap({ ownedHeroIds: ['C01'], achievements: { A04: { unlockedAt: 1 } }, gold: 0 });
    const hireLow = buildHeroCards(qualified, 'C01').find((h) => h.id === 'C02')!;
    expect(hireLow.status).toBe('hire');
    expect(hireLow.hireCost).toBeGreaterThan(0);
    expect(hireLow.shortfall).toBe(hireLow.hireCost);
    expect(hireLow.buttonEnabled).toBe(false);
    const hireOk = buildHeroCards({ ...qualified, gold: hireLow.hireCost + 10 }, 'C01').find((h) => h.id === 'C02')!;
    expect(hireOk.shortfall).toBe(0);
    expect(hireOk.buttonEnabled).toBe(true);
    expect(hireOk.action).toBe('hire');
  });
  it('defaults to last hero if still owned else first owned enabled hero', () => {
    expect(defaultHeroSelection(snap({ ownedHeroIds: ['C01', 'C04'], lastHeroId: 'C04' }), 'S01')).toBe('C04');
    expect(defaultHeroSelection(snap({ ownedHeroIds: ['C01', 'C04'], lastHeroId: 'C03' }), 'S01')).toBe('C01');
    expect(unlockedHeroCount(snap({ ownedHeroIds: ['C01', 'C03', 'UNKNOWN'] }))).toBe(2);
  });
});

describe('stage selection mapping', () => {
  it('marks unlocked/cleared status from snapshot and preserves locked unlock targets', () => {
    const base = buildStageCards(snap(), null);
    expect(base[0]).toMatchObject({ id: 'S01', unlocked: true, cleared: false, statusLabel: '可挑战', selected: true });
    expect(base[1]).toMatchObject({ id: 'S02', unlocked: false, cleared: false, statusLabel: '未解锁', lockAchievementId: 'A01', selected: false });
    expect(base[2]).toMatchObject({ id: 'S03', unlocked: false, lockAchievementId: 'A08' });
    expect(stageUnlockAchievement('S01')).toBeNull();
    const cleared = snap({ unlockedStageIds: ['S01', 'S02'], settlements: { r1: { outcome: 'clear', stageId: 'S02', heroId: 'C01', gold: 10 } } });
    expect(clearedStage(cleared, 'S02')).toBe(true);
    const cards = buildStageCards(cleared, 'S02');
    expect(cards[1]).toMatchObject({ unlocked: true, cleared: true, statusLabel: '已通关', selected: true });
    expect(cards[0]!.timeLabel).toContain('到达时限');
    expect(cards[0]!.targetLabel).toBe('');
    expect(cards[0]!.bossLabel).toBe('');
  });
});

describe('codex slot mapping', () => {
  it('always lists fixed slots in ascending ID order regardless of seen records', () => {
    const weapons = codexWeaponSlots(snap(), 'C01', false);
    expect(weapons).toHaveLength(17); expect(weapons[0]).toMatchObject({ id: 'W01', seen: false, isEvolution: false });
    const evo = codexWeaponSlots(snap(), 'C01', true);
    expect(evo).toHaveLength(17); expect(evo[0]).toMatchObject({ id: 'WE01', isEvolution: true });
    expect(codexPassiveSlots(snap())).toHaveLength(12);
    expect(codexEnemySlots(snap())).toHaveLength(18);
    expect(codexMapObjectSlots(snap())).toHaveLength(4);
    const seen = snap({ seen: { weapons: ['W02', 'WE01'], passives: ['P01'], enemies: ['E01', 'B01'], mapObjects: ['MO01'], skinVariants: [] } });
    expect(codexWeaponSlots(seen, 'C01', false).find((s) => s.id === 'W02')?.seen).toBe(true);
    expect(codexWeaponSlots(seen, 'C01', true).find((s) => s.id === 'WE01')?.seen).toBe(true);
    expect(codexWeaponSlots(seen, 'C01', true).find((s) => s.id === 'WE02')?.seen).toBe(false);
    expect(sumSeen(seen)).toBe(6);
  });
});

describe('achievement mapping and hidden achievements', () => {
  it('hides locked hidden achievements without leaking their name, condition or reward', () => {
    const hiddenCfg = achievementCfgList().find((a: any) => a.hidden_before_unlock);
    expect(hiddenCfg).toBeTruthy();
    const id = String(hiddenCfg.id);
    const locked = buildAchievementCards(snap()).find((a) => a.id === id)!;
    expect(locked).toMatchObject({ id, name: '???', hidden: true, unlocked: false, title: '', condition: '达成条件后揭晓', reward: '奖励未知', progress: '未达成', canEquip: false });
    const unlocked = buildAchievementCards(snap({ achievements: { [id]: { unlockedAt: 1000 } } })).find((a) => a.id === id)!;
    expect(unlocked.name).toBe(achievementName(id));
    expect(unlocked.name).not.toBe('???');
    expect(unlocked.hidden).toBe(false); expect(unlocked.unlocked).toBe(true); expect(unlocked.canEquip).toBe(true);
    expect(unlocked.title).toBe(achievementTitle(id));
  });
  it('exposes real copy for non-hidden locked achievements and equips only one unlocked title', () => {
    const normalCfg = achievementCfgList().find((a: any) => !a.hidden_before_unlock);
    expect(normalCfg).toBeTruthy();
    const id = String(normalCfg.id);
    const card = buildAchievementCards(snap()).find((a) => a.id === id)!;
    expect(card.name).not.toBe('???'); expect(card.hidden).toBe(false); expect(card.unlocked).toBe(false); expect(card.canEquip).toBe(false);
    const equipped = buildAchievementCards(snap({ achievements: { [id]: { unlockedAt: 1000 } }, equippedTitleId: id, unlockedTitleIds: [id] })).find((a) => a.id === id)!;
    expect(equipped).toMatchObject({ unlocked: true, equipped: true, canEquip: false });
    expect(buildAchievementCards(snap({ achievements: { [id]: { unlockedAt: 1 } } })).find((a) => a.id === id)?.canEquip).toBe(true);
    expect(achievementProgress(snap())).toEqual({ unlocked: 0, total: 36 });
    expect(achievementProgress(snap({ achievements: { [id]: { unlockedAt: 1 } } }))).toEqual({ unlocked: 1, total: 36 });
    const cat = achievementCategoryOf(normalCfg);
    expect(achievementProgress(snap(), cat).unlocked).toBe(0);
  });
});

describe('growth upgrade mapping and resource helpers', () => {
  it('derives next-level cost, maxed, tier indicators and per-tier upgrade flags from config', () => {
    const cards = buildUpgradeCards(snap());
    const u01 = cards.find((u) => u.id === 'U01')!;
    expect(u01.nextCost).toBeGreaterThan(0);
    expect(u01.level).toBe(0); expect(u01.enabled).toBe(false); expect(u01.maxed).toBe(false);
    expect(u01.shortfall).toBe(u01.nextCost);
    const maxed = buildUpgradeCards(snap({ upgrades: { U01: { level: u01.maxLevel, enabled: true, paid: 100, tierEnabled: {} } } })).find((u) => u.id === 'U01')!;
    expect(maxed.maxed).toBe(true); expect(maxed.nextCost).toBeNull(); expect(maxed.shortfall).toBe(0);
    const u12 = cards.find((u) => u.id === 'U12')!;
    expect(u12.hasTiers).toBe(true); expect(u12.tiers).toHaveLength(u12.maxLevel);
    expect(u12.tiers[0]).toMatchObject({ tier: 1, bought: false, active: false });
    expect(upgradeNextCost('U01', 0)).toBe(u01.nextCost);
    expect(upgradeNextCost('U01', upgradeMaxLevel('U01'))).toBeNull();
    expect(upgradeNextCost('NOPE', 0)).toBeNull();
    const partial = buildUpgradeCards(snap({ upgrades: { U12: { level: 2, enabled: true, paid: 100, tierEnabled: { '1': true, '2': false } } } })).find((u) => u.id === 'U12')!;
    expect(partial.tiers[0]).toMatchObject({ bought: true, active: true });
    expect(partial.tiers[1]).toMatchObject({ bought: true, active: false });
    expect(partial.tiers[2]).toMatchObject({ bought: false, active: false });
  });
  it('formats daily AD04 remaining uses and shortfall helpers', () => {
    expect(ad04RemainingToday(snap(), '2026-12-23')).toBe(5);
    const used = snap({ ad: { dailyDate: '2026-12-23', dailySuccessCount: 3, grants: { weapons: [], heroes: [] } } });
    expect(ad04RemainingToday(used, '2026-12-23')).toBe(2);
    expect(ad04RemainingToday(used, '2026-12-24')).toBe(5);
    expect(ad04RemainingToday({ ...used, ad: { ...used.ad, dailySuccessCount: 99 } }, '2026-12-23')).toBe(0);
    expect(localDateKey(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(goldShortfall(30, 100)).toBe(70);
    expect(goldShortfall(200, 100)).toBe(0);
    expect(weaponSlotNames('C01')).toHaveLength(34);
  });
});

describe('visual bindings and config-driven weapon skins', () => {
  it('derives hero display names and W10/WE10 icon skins from heroes.json only', () => {
    expect(weaponSkinForHero('W10', 'C01')).toBe('SKIN_W10_B');
    expect(weaponSkinForHero('W10', 'C06')).toBe('SKIN_W10_A');
    expect(weaponSkinForHero('WE10', 'C01')).toBe('SKIN_W10_B');
    expect(weaponSkinForHero('WE10', 'C06')).toBe('SKIN_W10_A');
    expect(weaponSkinForHero('W10', 'C05')).toBeNull();
    expect(weaponSkinForHero('W01', 'C01')).toBeNull();
    expect(weaponSkinVariants('W10')).toEqual(['SKIN_W10_A', 'SKIN_W10_B']);
    expect(weaponSkinVariants('WE10')).toEqual(['SKIN_W10_A', 'SKIN_W10_B']);
    expect(weaponSkinVariants('W01')).toEqual([]);
    const c01 = codexWeaponSlots(snap(), 'C01', false);
    const c06 = codexWeaponSlots(snap(), 'C06', false);
    expect(weaponIconQueryIdForHero('W10', 'C01')).toBe(iconQueryIdForWeapon('W10', 'SKIN_W10_B'));
    expect(weaponIconQueryIdForHero('W10', 'C06')).toBe(iconQueryIdForWeapon('W10', 'SKIN_W10_A'));
    expect(c01.find(s => s.id === 'W10')!.iconQueryId).toBe(iconQueryIdForWeapon('W10', 'SKIN_W10_B'));
    expect(c06.find(s => s.id === 'W10')!.iconQueryId).toBe(iconQueryIdForWeapon('W10', 'SKIN_W10_A'));
    expect(c01.find(s => s.id === 'W10')!.iconQueryId).not.toBe(c06.find(s => s.id === 'W10')!.iconQueryId);
    expect(c01.find(s => s.id === 'W01')!.iconQueryId).toBe(iconQueryIdForWeapon('W01'));
    expect(weaponIconQueryIdForHero('W01', 'C01')).toBe(iconQueryIdForWeapon('W01'));
    // A hero without an explicit skin for a skinned weapon falls back to the canonical A icon, never an invalid sprite.
    expect(weaponIconQueryIdForHero('W10', 'C05')).toBe(iconQueryIdForWeapon('W10', 'SKIN_W10_A'));
    expect(weaponIconQueryIdForHero('NOPE', 'C01')).toBeNull();
  });
  it('exposes both A/B icon variants on W10 and WE10 codex slots without inventing variants elsewhere', () => {
    const seen = snap({ seen: { weapons: ['W10', 'WE10'], passives: [], enemies: [], mapObjects: [], skinVariants: ['SKIN_W10_B', 'SKIN_WE10_A'] } });
    for (const evolved of [false, true]) {
      const slots = codexWeaponSlots(seen, 'C01', evolved);
      const id = evolved ? 'WE10' : 'W10';
      const slot = slots.find(s => s.id === id)!;
      expect(slot.iconVariants).toHaveLength(2);
      expect(slot.iconVariants!.map(v => v.skinId)).toEqual(['SKIN_W10_A', 'SKIN_W10_B']);
      expect(slot.iconVariants!.map(v => v.family)).toEqual(['A', 'B']);
      expect(slot.iconVariants!.map(v => v.id)).toEqual([id, id]);
      expect(new Set(slot.iconVariants!.map(v => v.iconQueryId)).size).toBe(2);
      for (const v of slot.iconVariants!) { expect(v.name.trim().length).toBeGreaterThan(0); expect(v.seen).toBe(seen.seen.skinVariants.includes(v.skinId)); expect(v.iconQueryId).toBe(iconQueryIdForWeapon(v.id, v.skinId)); }
      expect(resolveCodexIconQueryId(slot, 'SKIN_W10_A')).toBe(iconQueryIdForWeapon(id, 'SKIN_W10_A'));
      expect(resolveCodexIconQueryId(slot, 'SKIN_W10_B')).toBe(iconQueryIdForWeapon(id, 'SKIN_W10_B'));
      expect(resolveCodexIconQueryId(slot, 'B')).toBe(iconQueryIdForWeapon(id, 'SKIN_W10_B'));
      expect(resolveCodexIconQueryId(slot)).toBe(slot.iconQueryId);
      expect(resolveCodexIconQueryId(id, 'SKIN_W10_A')).toBe(iconQueryIdForWeapon(id, 'SKIN_W10_A'));
      expect(resolveCodexIconQueryId(id, 'SKIN_W10_B')).toBe(iconQueryIdForWeapon(id, 'SKIN_W10_B'));
      expect(resolveCodexIconQueryId(slot, 'SKIN_NOPE')).toBeNull();
    }
    expect(codexWeaponSlots(snap(), 'C01', false).find(s => s.id === 'W01')!.iconVariants).toBeUndefined();
    expect(resolveCodexIconQueryId('W01')).toBe(iconQueryIdForWeapon('W01'));
    expect(resolveCodexIconQueryId('NOPE')).toBeNull();
  });
  it('gives every visible hero, codex, achievement and upgrade card a resolvable runtime icon', () => {
    const heroes = buildHeroCards(snap(), 'C01');
    for (const hero of heroes) { expect(hero.iconQueryId).toBeTruthy(); expect(hero.iconQueryId).toBe(iconQueryIdForHero(hero.id)); }
    const slots = [...codexWeaponSlots(snap(), 'C02', false), ...codexWeaponSlots(snap(), 'C02', true), ...codexPassiveSlots(snap()), ...codexEnemySlots(snap()), ...codexMapObjectSlots(snap())];
    for (const slot of slots) { expect(typeof slot.iconQueryId).toBe('string'); expect(slot.iconQueryId!.length).toBeGreaterThan(0); }
    expect(codexPassiveSlots(snap()).find(s => s.id === 'P01')!.iconQueryId).toBe(iconQueryIdForPassive('P01'));
    expect(codexEnemySlots(snap()).find(s => s.id === 'B01')!.iconQueryId).toBe(iconQueryIdForEnemy('B01'));
    expect(codexMapObjectSlots(snap()).find(s => s.id === 'MO01')!.iconQueryId).toBe(iconQueryIdForLandmark('MO01'));
    const hiddenCfg = achievementCfgList().find((a: any) => a.hidden_before_unlock)!;
    for (const card of buildAchievementCards(snap())) {
      if (card.id === String(hiddenCfg.id)) expect(card.iconQueryId).toBeNull();
      else { expect(card.iconQueryId).toBeTruthy(); expect(card.iconQueryId).toBe(iconQueryIdForAchievement(card.id)); }
    }
    const unlocked = buildAchievementCards(snap({ achievements: { [String(hiddenCfg.id)]: { unlockedAt: 1 } } })).find(a => a.id === String(hiddenCfg.id))!;
    expect(unlocked.iconQueryId).toBe(iconQueryIdForAchievement(unlocked.id));
    for (const card of buildUpgradeCards(snap())) { expect(card.iconQueryId).toBeTruthy(); expect(card.iconQueryId).toBe(iconQueryIdForUpgrade(card.id)); }
  });
});
