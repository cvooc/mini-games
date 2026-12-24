/**
 * Text lookup: UI copy comes from engine texts.json; every player-visible NAME
 * resolves through generated display-names data (design/display-names.json -> data/names.ts).
 * Do not add ID -> Chinese name tables here; edit design/display-names.json and run
 * `node tooling/scripts/build-names.mjs` instead.
 */
import { GAME_DATA } from '../data/gameData';
import { humanizeStableIds } from './displayNarrative';
import {
  getAchievementTitle,
  getDisplayName,
  getDisplayNames,
  getSkinFamily,
  getSkinForWeapon,
  getSkinLabel,
  getSkinVariantsForWeapon,
  getTerm,
  formatTrainingSubtitle,
  formatTrainingTitle,
  getTrainingDescription,
  hasDisplayName,
  resolveName,
  type NameCategory,
} from '../data/names';

type Dict = Record<string, any>;

function tn(): Dict { return (GAME_DATA as any)?.texts ?? {}; }
function contentNames(): Dict { const t = tn(); return t.content_names ?? t.contentNames ?? {}; }
function weaponCategory(id: string): NameCategory { return hasDisplayName('weapon_evolutions', id) ? 'weapon_evolutions' : 'weapons'; }

/** UI copy key lookup, with generated fallback + explicit Chinese fallback. */
export function tr(key: string, fallback: string): string {
  const t = tn();
  const sources = [t.ui_doc12_authoritative, t.ui_doc13_neutral_keys_fallback, t.ui, t.ui_text, t.sample_copy_doc12_replaceable, t.generated_fallback_event_announcements];
  for (const src of sources) {
    if (!src || typeof src !== 'object') continue;
    let v: any = src[key];
    if (v === undefined) v = key.split('.').reduce<any>((o, k) => (o && typeof o === 'object' ? o[k] : undefined), src);
    if (v && typeof v === 'object' && typeof v.text === 'string') v = v.text;
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return fallback;
}

// ---- Player-visible names: single source design/display-names.json (generated names.ts) ----
export function heroName(id: string): string { return getDisplayName('heroes', id); }
export function skinNameFor(skin: string | null | undefined, baseId: string): string | null {
  if (!skin) return null;
  const res = resolveName(weaponCategory(baseId), baseId, { skin });
  return res.ok && res.skin === skin ? res.name : null;
}
export function weaponName(id: string, skin?: string | null): string {
  return getDisplayName(weaponCategory(id), id, skin ? { skin } : {});
}
export function weaponNameForHero(id: string, heroId: string | null | undefined): string {
  return getDisplayName(weaponCategory(id), id, heroId ? { heroId } : {});
}
export function skinFor(id: string, heroId: string): string | null {
  return getSkinForWeapon(id, heroId);
}
export function passiveName(id: string): string {
  return getDisplayName(hasDisplayName('exclusive_passives', id) ? 'exclusive_passives' : 'passives', id);
}
export function upgradeName(id: string): string { return getDisplayName('upgrades', id); }
export function stageName(id: string): string { return getDisplayName('stages', id); }
export function mapName(id: string): string { return getDisplayName('maps', id); }
export function enemyName(id: string): string {
  if (hasDisplayName('elites', id)) return getDisplayName('elites', id);
  if (hasDisplayName('bosses', id)) return getDisplayName('bosses', id);
  return getDisplayName('enemies', id);
}
export function chestName(id: string): string { return getDisplayName('chests', id); }
export function mapObjectName(id: string): string { return getDisplayName('map_objects', id); }
export function itemName(id: string): string { return getDisplayName('items', id); }
export function achievementName(id: string): string { return getDisplayName('achievements', id); }
export function achievementTitle(id: string): string { return getAchievementTitle(id); }
export function skinLabel(skin: string): string { return getSkinLabel(skin); }
export function skinFamily(skin: string): string { return getSkinFamily(skin) ?? getDisplayNames().placeholder; }
export function skinVariantsForWeapon(id: string): string[] { return getSkinVariantsForWeapon(id); }
export function categoryLabel(cat: string): string { return getDisplayName('achievement_categories', cat); }
export function attributeName(id: string): string { return getDisplayName('attributes', id); }
export function trainingTitle(id: string): string { return formatTrainingTitle(id); }
export function trainingSubtitle(level: number): string { return formatTrainingSubtitle(level); }
export function trainingDescription(id: string): string { return getTrainingDescription(id); }
/** Four rewarded-video kinds are unified stable IDs resolved from the design ads group. */
export function adName(id: string): string { return getDisplayName('ads', id); }
export function hasAdName(id: string): boolean { return hasDisplayName('ads', id); }
export function resourceName(id: string): string { return getDisplayName('resources', id); }
export function statusName(id: string): string { return getDisplayName('statuses', id); }
export function traitName(id: string): string { return getDisplayName('traits', id); }
export function displayTerm(key: string): string { return getTerm(key); }
export function skillText(key: string, fallback: string): string { return tr(key, fallback); }

// ---- Config lookups (mechanical data, not display names) ----
export function heroCfg(id: string): any { return ((GAME_DATA as any).heroes?.heroes ?? []).find((h: any) => h.id === id); }
export function weaponCfg(id: string): any { return ((GAME_DATA as any).weapons?.weapons ?? []).find((w: any) => w.id === id); }
export function passiveCfg(id: string): any { if (hasDisplayName('exclusive_passives', id)) return ((GAME_DATA as any).passives?.exclusive_passives ?? []).find((p: any) => p.id === id) ?? { id, name: passiveName(id) }; return ((GAME_DATA as any).passives?.passives ?? []).find((p: any) => p.id === id); }
export function upgradeCfg(id: string): any { return ((GAME_DATA as any).upgrades?.upgrades ?? []).find((u: any) => u.id === id); }
export function achievementCfg(id: string): any { return ((GAME_DATA as any).achievements?.achievements ?? []).find((a: any) => a.id === id); }
export function stageCfg(id: string): any { return ((GAME_DATA as any).stages?.stages ?? []).find((s: any) => s.id === id); }
export function itemCfg(id: string): any { return ((GAME_DATA as any).items?.pickups ?? []).find((p: any) => p.id === id); }
export function descriptionFor(kind: 'weapon' | 'passive' | 'evolved' | 'achievement', id: string): string {
  const cn = contentNames();
  const v: any = kind === 'weapon' ? cn.weapons?.[id] : kind === 'evolved' ? cn.weapons?.[id] ?? cn.weapon_evolutions?.[id] : kind === 'passive' ? cn.passives?.[id] : cn.achievements?.[id];
  if (v && typeof v === 'object' && typeof v.desc === 'string') return humanizeStableIds(v.desc);
  if (kind === 'achievement') return achievementConditionText(id);
  // content_names now stores display names only; there is no hand-written weapon/passive prose.
  // Returning the name here would duplicate the title, and the old JSON level fallback leaked mechanics JSON.
  return '';
}

/** Readable achievement condition: stable IDs become design names; no raw ATTR_* / AD01 / S03 ids. */
export function achievementConditionText(id: string): string {
  const c = achievementCfg(id);
  return humanizeStableIds(c?.condition_text_zh ?? '');
}
export function upgradeEffectText(id: string, level: number | null): string {
  const c = upgradeCfg(id); if (!c) return '';
  const zh = typeof c.description_zh_neutral === 'string' ? c.description_zh_neutral : '';
  if (level !== null && c.per_tier_toggle) {
    // U12 per-tier: neutral description plus selected curse text.
    return humanizeStableIds(zh).split('金币加成').join(attributeName('ATTR_GREED'));
  }
  if (zh) return humanizeStableIds(zh).split('金币加成').join(attributeName('ATTR_GREED'));
  const lv = (c.levels ?? [])[Math.max(0, Math.min((c.levels?.length ?? 1) - 1, (level ?? 1) - 1))];
  return lv ? humanizeStableIds(`${upgradeName(id)} 等级 ${lv.level}`) : '';
}
export function fmtClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(s / 60), r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}
export function fmtInt(n: number): string { return Math.round(n).toLocaleString('en-US'); }
export function fmtDate(ts: number): string {
  const d = new Date(ts); const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
