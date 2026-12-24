/** Pure view-state derivations shared by pages and unit tests. No browser APIs. */
import { GAME_DATA } from '../data/gameData';
import { achievementCfg, achievementName, achievementTitle, achievementConditionText, categoryLabel, heroCfg, upgradeCfg, upgradeName, weaponName, heroName, stageCfg, stageName, enemyName, mapObjectName, passiveName, skinFamily } from './i18n';
import { humanizeStableIds } from './displayNarrative';
import { getGroupLabel } from '../data/names';
import { iconQueryIdFor, iconQueryIdForAchievement, iconQueryIdForEnemy, iconQueryIdForHero, iconQueryIdForLandmark, iconQueryIdForPassive, iconQueryIdForUpgrade, iconQueryIdForWeapon } from '../graphics/icons';
export { iconQueryIdFor, iconQueryIdForWeapon, iconQueryIdForHero, iconQueryIdForEnemy, iconQueryIdForPassive, iconQueryIdForUpgrade, iconQueryIdForAchievement, iconQueryIdForItem, iconQueryIdForChest, iconQueryIdForUi, iconQueryIdForLandmark, UI_ICON_IDS, WEAPON_ICON_IDS, PASSIVE_ICON_IDS, UPGRADE_ICON_IDS, ACHIEVEMENT_ICON_IDS, TERRAIN_ICON_IDS, STRUCTURE_ICON_IDS, TRACE_ICON_IDS, WORLD_OBJECT_ICON_IDS } from '../graphics/icons';
import { getMetaRuntime } from './metaAuthority';

export interface SnapshotLike {
  gold: number; totalGoldEarned: number; clears: number; lastStageId: string | null; lastHeroId: string | null;
  ownedHeroIds: string[]; unlockedWeaponIds: string[]; unlockedPassiveIds: string[]; unlockedStageIds: string[]; unlockedTitleIds: string[];
  upgrades: Record<string, { level: number; enabled: boolean; paid: number; tierEnabled: Record<string, boolean> }>;
  equippedTitleId: string | null; achievements: Record<string, { unlockedAt: number }>;
  seen: { weapons: string[]; passives: string[]; enemies: string[]; mapObjects: string[]; skinVariants: string[] };
  settings: Record<string, string | number | boolean>; login: { state: string; displayName: string | null };
  ad: { dailyDate: string | null; dailySuccessCount: number; grants: { weapons: string[]; heroes: string[] } };
  tutorialSeenIds: string[]; unlockNotices: { noticeId: string; kind: string; refId: string; acknowledged: boolean }[];
  settlements?: Record<string, { outcome: string; stageId: string; heroId: string; gold: number }>;
}

export function emptySnapshotLike(): SnapshotLike {
  return { gold: 0, totalGoldEarned: 0, clears: 0, lastStageId: null, lastHeroId: null, ownedHeroIds: [], unlockedWeaponIds: [], unlockedPassiveIds: [], unlockedStageIds: [], unlockedTitleIds: [], upgrades: {}, equippedTitleId: null, achievements: {}, seen: { weapons: [], passives: [], enemies: [], mapObjects: [], skinVariants: [] }, settings: {}, login: { state: 'local', displayName: null }, ad: { dailyDate: null, dailySuccessCount: 0, grants: { weapons: [], heroes: [] } }, tutorialSeenIds: [], unlockNotices: [] };
}
function arr(v: unknown): string[] { return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []; }
export function heroCfgList(): any[] { return ((GAME_DATA as any).heroes?.heroes ?? []).filter((h: any) => h && typeof h.id === 'string'); }
export function upgradeCfgList(): any[] { return ((GAME_DATA as any).upgrades?.upgrades ?? []).filter((u: any) => u && typeof u.id === 'string'); }
export function achievementCfgList(): any[] { return ((GAME_DATA as any).achievements?.achievements ?? []).filter((a: any) => a && typeof a.id === 'string'); }
export function stageCfgList(): any[] { return ((GAME_DATA as any).stages?.stages ?? []).filter((s: any) => s && typeof s.id === 'string'); }

/** Base weapon line from the weapons config; evolution IDs share their base's skin mapping. */
function weaponLineId(weaponId: string): string {
  const id = weaponId.trim().toUpperCase();
  const def = ((GAME_DATA as any).weapons?.weapons ?? []).find((w: any) => w && String(w.id).toUpperCase() === id);
  if (def && typeof def.weapon_line === 'string' && def.weapon_line.trim()) return def.weapon_line.trim().toUpperCase();
  if (def && typeof def.evolved_from === 'string' && def.evolved_from.trim()) return def.evolved_from.trim().toUpperCase();
  return id;
}
/** Hero -> weapon skin comes only from config/heroes.json's skins map (no hero-ID branches). */
export function weaponSkinForHero(weaponId: string, heroId?: string | null): string | null {
  if (typeof weaponId !== 'string' || !weaponId.trim() || !heroId) return null;
  const cfg = heroCfg(heroId); const skins = cfg?.skins;
  if (!skins || typeof skins !== 'object') return null;
  const candidates = [weaponId.trim().toUpperCase(), weaponLineId(weaponId)];
  for (const key of candidates) { const v = (skins as Record<string, unknown>)[key]; if (typeof v === 'string' && v.trim()) return v.trim(); }
  return null;
}
/** Display name uses the same config-derived skin as the icon. */
function weaponDisplayNameForHero(weaponId: string, heroId?: string | null): string { return weaponName(weaponId, weaponSkinForHero(weaponId, heroId)); }
/** Distinct visual skins declared by hero configs for a weapon line (A/B order). */
export function weaponSkinVariants(weaponId: string): string[] {
  const skins = new Set<string>();
  for (const hero of heroCfgList()) { const s = weaponSkinForHero(weaponId, String(hero.id)); if (s) skins.add(s); }
  return Array.from(skins).sort();
}
/** HUD/codex weapon icon: config skin -> explicit A/B query_id; unsuffixed non-skin weapons resolve directly. */
export function weaponIconQueryIdForHero(weaponId: string, heroId?: string | null): string | null {
  return iconQueryIdForWeapon(weaponId, weaponSkinForHero(weaponId, heroId));
}

export type HeroStatus = 'owned' | 'hire' | 'locked' | 'disabled';
export function heroQualified(snap: SnapshotLike, cfg: any): boolean {
  if (!cfg || typeof cfg.id !== 'string') return false;
  return getMetaRuntime().isHeroQualified(snap as any, cfg.id);
}
export function heroStatus(snap: SnapshotLike, heroId: string): HeroStatus {
  const cfg = heroCfg(heroId); if (!cfg) return 'disabled';
  if (cfg.enabled === false) return 'disabled';
  if (arr(snap.ownedHeroIds).includes(heroId)) return 'owned';
  if (heroQualified(snap, cfg)) return 'hire';
  return 'locked';
}
export function heroHireCost(heroId: string): number { const c = heroCfg(heroId); return Math.max(0, Number(c?.hire_cost ?? 0) || 0); }
export function heroStatusLabel(snap: SnapshotLike, heroId: string): string {
  switch (heroStatus(snap, heroId)) {
    case 'owned': return '已拥有';
    case 'hire': return '可雇用';
    case 'locked': return '未取得资格';
    default: return '本配置禁用';
  }
}
export function defaultHeroSelection(snap: SnapshotLike, stageId: string | null): string | null {
  const enabledOwned = heroCfgList().filter(h => h.enabled !== false && arr(snap.ownedHeroIds).includes(h.id));
  const last = snap.lastHeroId;
  if (last && enabledOwned.some(h => h.id === last)) return last;
  return enabledOwned[0]?.id ?? null;
  void stageId;
}

export interface HeroCardModel {
  id: string; name: string; status: HeroStatus; statusLabel: string;
  owned: boolean; qualified: boolean; enabled: boolean; selected: boolean;
  weaponPoolLabel: string; passivePoolLabel: string; trait: string;
  conditionLabel: string; shortfall: number; hireCost: number;
  buttonLabel: string; buttonEnabled: boolean; action: 'select' | 'hire' | 'unlock' | 'none';
  qualificationAchievementId: string | null;
  iconQueryId: string | null;
}
export function buildHeroCards(snap: SnapshotLike, selectedHeroId: string | null): HeroCardModel[] {
  const selected = selectedHeroId && heroStatus(snap, selectedHeroId) === 'owned' ? selectedHeroId : null;
  return heroCfgList().map(cfg => {
    const id = String(cfg.id);
    const status = heroStatus(snap, id);
    const owned = status === 'owned';
    const qualified = heroQualified(snap, cfg);
    const enabled = cfg.enabled !== false;
    const cost = heroHireCost(id);
    const gold = Math.max(0, Number(snap.gold) || 0);
    const shortfall = Math.max(0, cost - gold);
    const weapons = arr(cfg.weapon_pool).map(w => weaponDisplayNameForHero(w, id));
    const passivesCount = arr(cfg.passive_pool).length;
    const startWeapon = weaponDisplayNameForHero(String(cfg.starting_weapon ?? ''), id);
    const trait = startWeapon ? `初始武器：${startWeapon}。武器池 ${weapons.length} 件，被动池 ${passivesCount} 件。` : '';
    let conditionLabel = '';
    if (status === 'disabled') conditionLabel = '该英雄在此配置中不可用';
    else if (owned) conditionLabel = '已拥有 · 固定特性';
    else if (status === 'hire') conditionLabel = `雇用费用：${cost} 金币` + (shortfall > 0 ? ` · 金币不足，还差 ${shortfall}` : '');
    else { const qa = String(cfg.qualification_achievement ?? ''); conditionLabel = `解锁：成就「${achievementName(qa)}」`; }
    const buttonLabel = status === 'owned' ? (selected === id ? '已选' : '出战') : status === 'hire' ? '雇用' : status === 'locked' ? '去解锁' : '不可用';
    const buttonEnabled = status === 'owned' || status === 'locked' || (status === 'hire' && shortfall === 0);
    return { id, name: heroName(id), iconQueryId: iconQueryIdForHero(id), status, statusLabel: heroStatusLabel(snap, id), owned, qualified, enabled, selected: selected === id,
      weaponPoolLabel: weapons.join('、') || '—', passivePoolLabel: passivesCount ? `${passivesCount} 张被动牌` : '—', trait,
      conditionLabel, shortfall, hireCost: cost, buttonLabel, buttonEnabled,
      action: status === 'owned' ? 'select' : status === 'hire' ? 'hire' : status === 'locked' ? 'unlock' : 'none',
      qualificationAchievementId: cfg.qualification_achievement ? String(cfg.qualification_achievement) : null };
  });
}

export function stageUnlockAchievement(stageId: string): string | null {
  const map: Record<string, string | null> = { S01: null, S02: 'A01', S03: 'A08' };
  if (Object.prototype.hasOwnProperty.call(map, stageId)) return map[stageId];
  const cfg = stageCfg(stageId);
  return cfg?.unlock_achievement ? String(cfg.unlock_achievement) : null;
}
export interface StageCardModel { id: string; name: string; unlocked: boolean; cleared: boolean; statusLabel: string; selected: boolean; timeLabel: string; targetLabel: string; bossLabel: string; lockLabel: string; lockAchievementId: string | null; }
export function buildStageCards(snap: SnapshotLike, selectedStageId: string | null): StageCardModel[] {
  const list = stageCfgList();
  const unlockedIds = arr(snap.unlockedStageIds);
  const focus = list.some(s => s.id === selectedStageId) ? selectedStageId : (unlockedIds.find(id => list.some(s => s.id === id)) ?? list[0]?.id ?? null);
  return list.map(cfg => {
    const id = String(cfg.id); const unlocked = unlockedIds.includes(id) || id === 'S01';
    const cleared = clearedStage(snap, id);
    const secs = Number(cfg.time_limit_s ?? (parseTimeToSeconds(cfg.time_limit_mmss) || 0));
    const ach = stageUnlockAchievement(id);
    // DEC-32: stages are theme skins sharing one 20-minute timeline; never show retired target-level or per-stage boss-time promises on selection.
    return { id, name: stageName(id), unlocked, cleared: unlocked && cleared, statusLabel: !unlocked ? '未解锁' : cleared ? '已通关' : '可挑战', selected: focus === id,
      timeLabel: `到达时限 ${Math.floor(secs / 60).toString().padStart(2, '0')}:${Math.floor(secs % 60).toString().padStart(2, '0')} 即通关`,
      targetLabel: '', bossLabel: '',
      lockLabel: unlocked ? '' : ach ? `解锁条件：成就「${achievementName(ach)}」` : '解锁条件：尚未开放', lockAchievementId: unlocked ? null : ach };
  });
}
export function clearedStage(snap: SnapshotLike, stageId: string): boolean {
  const s = snap.settlements;
  if (s && typeof s === 'object') { for (const r of Object.values(s)) if (r && r.outcome === 'clear' && r.stageId === stageId) return true; }
  return false;
}
export function parseTimeToSeconds(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') { const m = /^(\d+):(\d{1,2})$/.exec(v.trim()); if (m) return Number(m[1]) * 60 + Number(m[2]); }
  return 0;
}
export function stageTargetLevel(stageId: string): { min: number; max: number } {
  const c = stageCfg(stageId); const t = c?.target_level ?? {}; return { min: Number(t.min ?? 1) || 1, max: Number(t.max ?? 1) || 1 };
}
export function stageTimeLimit(stageId: string): number { const c = stageCfg(stageId); return Number(c?.time_limit_s ?? parseTimeToSeconds(c?.time_limit_mmss)) || 240; }
export function currentStage(snap: SnapshotLike): string {
  const stages = stageCfgList().map(s => String(s.id)); const unlocked = arr(snap.unlockedStageIds);
  const candidates = stages.filter(id => unlocked.includes(id));
  if (snap.lastStageId && stages.includes(snap.lastStageId) && (unlocked.includes(snap.lastStageId) || snap.lastStageId === 'S01')) return snap.lastStageId;
  return candidates[candidates.length - 1] ?? stages[0] ?? 'S01';
}

export function weaponSlotNames(skinHeroId: string): { id: string; name: string }[] {
  const out: { id: string; name: string }[] = [];
  for (let i = 1; i <= 17; i += 1) { const id = `W${String(i).padStart(2, '0')}`; out.push({ id, name: weaponDisplayNameForHero(id, skinHeroId) }); }
  for (let i = 1; i <= 17; i += 1) { const id = `WE${String(i).padStart(2, '0')}`; out.push({ id, name: weaponDisplayNameForHero(id, skinHeroId) }); }
  return out;
}
export function passiveSlotIds(): string[] { return ['P01', 'P02', 'P03', 'P04', 'P05', 'P06', 'P07', 'P08', 'SI01', 'SI02', 'SI03', 'SI04']; }
export function enemySlotIds(): string[] { return ['E01', 'E02', 'E03', 'E04', 'E05', 'E06', 'E07', 'E08', 'E09', 'E10', 'E11', 'E12', 'EL01', 'EL02', 'EL03', 'B01', 'B02', 'B03']; }
export function mapObjectSlotIds(): string[] { return ['MO01', 'MO02', 'MO03', 'MO04']; }
export function sumSeen(snap: SnapshotLike): number { const s = snap.seen; return arr(s?.weapons).length + arr(s?.passives).length + arr(s?.enemies).length + arr(s?.mapObjects).length; }

export interface CodexIconVariant { skinId: string; family: string; id: string; seen: boolean; name: string; iconQueryId: string | null; }
export interface CodexSlot {
  id: string; name: string; kindLabel: string; seen: boolean; isEvolution: boolean; passives?: boolean; exclusive?: boolean;
  iconQueryId: string | null;
  /** Present for weapon lines with config-declared skins (W10/WE10 A/B): same code ID, distinct static sprites. */
  iconVariants?: CodexIconVariant[];
}
function codexWeaponIconVariants(snap: SnapshotLike, id: string): CodexIconVariant[] | undefined {
  const skinIds = weaponSkinVariants(id);
  if (skinIds.length === 0) return undefined;
  const seenSkins = arr(snap.seen?.skinVariants);
  return skinIds.map(skinId => ({ skinId, family: skinFamily(skinId), id, seen: seenSkins.includes(skinId), name: weaponName(id, skinId), iconQueryId: iconQueryIdForWeapon(id, skinId) }));
}
/** Resolve a codex slot/variant icon. Without a skin the slot's hero-context icon is kept; with one, variants win. */
export function resolveCodexIconQueryId(slotOrId: CodexSlot | string, skinId?: string | null): string | null {
  const slot = typeof slotOrId === 'string' ? null : slotOrId;
  const id = (slot ? slot.id : String(slotOrId ?? '')).trim();
  if (!id) return null;
  if (skinId !== undefined && skinId !== null && skinId.trim() !== '') {
    const wanted = skinId.trim().toUpperCase();
    const variant = slot?.iconVariants?.find(v => v.skinId.toUpperCase() === wanted || v.family.toUpperCase() === wanted || v.skinId.toUpperCase().endsWith('_' + wanted));
    if (variant) return variant.iconQueryId;
    return iconQueryIdForWeapon(id, skinId.trim());
  }
  if (slot && slot.iconQueryId !== undefined) return slot.iconQueryId;
  return iconQueryIdFor(id);
}
export function codexWeaponSlots(snap: SnapshotLike, heroId: string, evolved: boolean): CodexSlot[] {
  const seen = arr(snap.seen?.weapons); const out: CodexSlot[] = [];
  const prefix = evolved ? 'WE' : 'W';
  const kindLabel = getGroupLabel(evolved ? 'weapon_evolutions' : 'weapons');
  for (let i = 1; i <= 17; i += 1) {
    const id = `${prefix}${String(i).padStart(2, '0')}`;
    const iconVariants = codexWeaponIconVariants(snap, id);
    out.push({ id, name: weaponDisplayNameForHero(id, heroId), kindLabel, seen: seen.includes(id), isEvolution: evolved,
      iconQueryId: weaponIconQueryIdForHero(id, heroId), ...(iconVariants ? { iconVariants } : {}) });
  }
  return out;
}
export function codexPassiveSlots(snap: SnapshotLike): CodexSlot[] {
  const seen = arr(snap.seen?.passives);
  return passiveSlotIds().map(id => { const si = id.startsWith('SI'); return { id, name: passiveName(id), kindLabel: getGroupLabel(si ? 'exclusive_passives' : 'passives'), seen: seen.includes(id), isEvolution: false, passives: true, exclusive: si, iconQueryId: iconQueryIdForPassive(id) }; });
}
export function codexEnemySlots(snap: SnapshotLike): CodexSlot[] {
  const seen = arr(snap.seen?.enemies);
  return enemySlotIds().map(id => ({ id, name: enemyName(id), kindLabel: getGroupLabel(id.startsWith('B') ? 'bosses' : id.startsWith('EL') ? 'elites' : 'enemies'), seen: seen.includes(id), isEvolution: false, iconQueryId: iconQueryIdForEnemy(id) }));
}
export function codexMapObjectSlots(snap: SnapshotLike): CodexSlot[] {
  const seen = arr(snap.seen?.mapObjects); return mapObjectSlotIds().map(id => ({ id, name: mapObjectName(id), kindLabel: getGroupLabel('map_objects'), seen: seen.includes(id), isEvolution: false, iconQueryId: iconQueryIdForLandmark(id) }));
}

export function achievementCategoryOrder(): { id: string; label: string }[] {
  return ['start', 'challenge', 'build', 'exploration', 'completion'].map(id => ({ id, label: categoryLabel(id) }));
}
export function achievementCategoryOf(cfg: any): string {
  return String(cfg.category_id ?? cfg.category ?? 'start');
}
export interface AchievementCardModel { id: string; name: string; title: string; category: string; unlocked: boolean; hidden: boolean; condition: string; reward: string; progress: string; equipped: boolean; canEquip: boolean; /** null while hidden so pages cannot leak the secret icon. */ iconQueryId: string | null; }
export function achievementRewardSummary(cfg: any): string {
  const parts: string[] = [];
  const r = cfg?.reward ?? {};
  if (r.title) parts.push('称号');
  if (r.appearance) parts.push('外观');
  const u = r.unlocks ?? {};
  for (const [k, label] of [['stages', '关卡'], ['shared_weapons', '共享武器'], ['passives', '被动'], ['hero_eligibility', '英雄资格']] as const) {
    const v = u[k]; if (Array.isArray(v) ? v.length > 0 : !!v) parts.push(`${label}${Array.isArray(v) ? ` ×${v.length}` : ''}`);
  }
  const c = r.resource_caps_bonus; if (c && (typeof c === 'number' ? c !== 0 : Object.values(c).some(v => !!v))) parts.push('资源上限提升');
  const nr = r.numeric_rewards;
  if (nr && typeof nr === 'object') { const g = Number((nr as any).gold ?? 0); if (g > 0) parts.push(`金币 +${g}`); }
  return parts.length ? `奖励：${parts.join(' · ')}` : '奖励：成就记录';
}
export function buildAchievementCards(snap: SnapshotLike): AchievementCardModel[] {
  const unlockedMap = snap.achievements ?? {};
  return achievementCfgList().map(cfg => {
    const id = String(cfg.id); const unlocked = !!unlockedMap[id];
    const hidden = !unlocked && !!cfg.hidden_before_unlock;
    if (hidden) return { id, name: '???', title: '', category: achievementCategoryOf(cfg), unlocked: false, hidden: true, condition: '达成条件后揭晓', reward: '奖励未知', progress: '未达成', equipped: false, canEquip: false, iconQueryId: null };
    const equipped = snap.equippedTitleId === id;
    return { id, name: achievementName(id), title: achievementTitle(id), category: achievementCategoryOf(cfg), unlocked, hidden: false, iconQueryId: iconQueryIdForAchievement(id),
      condition: achievementConditionText(id) || humanizeStableIds(String(cfg.condition ?? '')), reward: unlocked ? achievementRewardSummary(cfg) : '解锁后获得称号与奖励', progress: unlocked ? '已解锁' : '未达成', equipped, canEquip: unlocked && !equipped };
  });
}
export function achievementProgress(snap: SnapshotLike, category?: string): { unlocked: number; total: number } {
  const all = buildAchievementCards(snap); const list = category ? all.filter(a => a.category === category) : all;
  return { unlocked: list.filter(a => a.unlocked).length, total: list.length };
}

export function upgradeMaxLevel(id: string): number { const def = getMetaRuntime().upgrades.byId[id]; return def ? def.maxLevel : 1; }
export function upgradeNextCost(id: string, ownedLevel: number): number | null {
  const def = getMetaRuntime().upgrades.byId[id];
  if (!def || ownedLevel < 0 || ownedLevel >= def.maxLevel) return null;
  return def.costs[ownedLevel] ?? null;
}
export function upgradeOwnedPaid(snap: SnapshotLike, id: string): number { const st = snap.upgrades?.[id]; return Math.max(0, Number(st?.paid ?? 0) || 0); }
export interface UpgradeCardModel { id: string; name: string; iconQueryId: string | null; level: number; maxLevel: number; enabled: boolean; maxed: boolean; nextCost: number | null; shortfall: number; effect: string; nextEffect: string; hasTiers: boolean; tiers: { tier: number; bought: boolean; active: boolean; label: string }[]; }
export function buildUpgradeCards(snap: SnapshotLike): UpgradeCardModel[] {
  return getMetaRuntime().upgrades.upgrades.map(def => {
    const id = def.id; const maxLevel = def.maxLevel;
    const st = snap.upgrades?.[id]; const level = Math.max(0, Math.min(maxLevel, Number(st?.level ?? 0) || 0));
    const nextCost = upgradeNextCost(id, level); const gold = Math.max(0, Number(snap.gold) || 0);
    const perTier = def.perTierToggle;
    const tiers: UpgradeCardModel['tiers'] = [];
    if (perTier) for (let t = 1; t <= maxLevel; t += 1) { const bought = t <= level; const active = bought && (st?.tierEnabled ? st.tierEnabled[String(t)] !== false : true); tiers.push({ tier: t, bought, active, label: bought ? (active ? `第 ${t} 阶 · 开` : `第 ${t} 阶 · 关`) : `第 ${t} 阶 · 未购` }); }
    return { id, name: upgradeName(id), iconQueryId: iconQueryIdForUpgrade(id), level, maxLevel, enabled: st ? st.enabled !== false : false, maxed: nextCost === null, nextCost, shortfall: nextCost === null ? 0 : Math.max(0, nextCost - gold), effect: '', nextEffect: '', hasTiers: perTier, tiers };
  });
}

export function goldShortfall(gold: number, cost: number): number { return Math.max(0, Math.round(cost) - Math.max(0, Math.round(gold))); }
export function ad04RemainingToday(snap: SnapshotLike, today: string, dailyLimit = getMetaRuntime().accountPolicy().ad04DailyLimit ?? 5): number {
  const ad = snap.ad; const used = ad?.dailyDate === today ? Math.max(0, Number(ad?.dailySuccessCount) || 0) : 0;
  return Math.max(0, dailyLimit - used);
}
export function localDateKey(d: Date): string { const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; }
export function codexSeenCount(snap: SnapshotLike): number { return sumSeen(snap); }
export function unlockedHeroCount(snap: SnapshotLike): number { return heroCfgList().filter(h => h.enabled !== false && arr(snap.ownedHeroIds).includes(h.id)).length; }
