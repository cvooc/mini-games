/**
 * Presentation-only name formatting for run snapshots.
 * Core simulation owns mechanics and may keep stable IDs in draft/chest titles;
 * player-visible UI must resolve them through design/display-names.json instead.
 * Do not duplicate ID -> Chinese tables here.
 */
import { achievementName, passiveName, trainingDescription, trainingSubtitle, trainingTitle, tr, weaponCfg, weaponNameForHero } from './i18n';
import { getGroupLabel, hasDisplayName } from '../data/names';
import { humanizeStableIds } from './displayNarrative';

export interface UpgradeCardNameLike { kind?: string | null; itemId?: string | null; title?: string | null; subtitle?: string | null; description?: string | null; nextLevel?: number | null; tag?: string | null; }
export interface RunProgressLike {
  player?: {
    training?: Record<string, number> | null;
    weapons?: Array<{ id?: string | null; level?: number | null }> | null;
    passives?: Array<{ id?: string | null; level?: number | null }> | null;
  } | null;
}
export interface UpgradeCardDisplay { title: string; subtitle: string; description: string; }
export interface LoadoutWeaponLike { id?: string | null; level?: number | null; }
export interface ChestResultLike {
  kind?: string | null;
  evolutions?: Array<{ from?: string | null; to?: string | null; title?: string | null }> | null;
  upgrades?: Array<{ itemId?: string | null; title?: string | null; level?: number | null }> | null;
  goldConversions?: number | null;
  extraText?: string[] | null;
}
export interface NewUnlockLike { achievementId?: string | null; id?: string | null; }

export interface ChestResultDisplay {
  evolutions: string[];
  upgrades: string[];
  goldConversions: number;
  extraText: string[];
}

/** Upgrade card title without the simulator's diagnostic `itemId + name` prefix. */
export function upgradeCardTitle(card: UpgradeCardNameLike | null | undefined, heroId: string | null | undefined): string {
  const kind = String(card?.kind ?? '');
  const itemId = card?.itemId == null ? '' : String(card.itemId);
  if (kind === 'weapon') return weaponNameForHero(itemId, heroId);
  if (kind === 'passive') return passiveName(itemId);
  if (kind === 'training') return trainingTitle(itemId);
  if (kind === 'heal' || kind === 'gold') {
    const title = humanizeStableIds(String(card?.title ?? '')).trim();
    return title || tr('upgrade.kind_fallback', '补给');
  }
  return tr('upgrade.kind_fallback', '补给');
}

function progressLevel(card: UpgradeCardNameLike | null | undefined, state: RunProgressLike | null | undefined): number {
  const p = state?.player;
  const itemId = card?.itemId == null ? '' : String(card.itemId);
  if (!itemId || !p) return 0;
  if (card?.kind === 'training') {
    const n = Number(p.training?.[itemId] ?? 0);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }
  const list = card?.kind === 'weapon' ? p.weapons : card?.kind === 'passive' ? p.passives : null;
  const found = (Array.isArray(list) ? list : []).find((entry) => String(entry?.id ?? '') === itemId);
  const n = Number(found?.level ?? 0);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** Progress line from the unified design name bundle and the live snapshot; ignores core draft copy. */
export function upgradeCardSubtitle(card: UpgradeCardNameLike | null | undefined, heroId: string | null | undefined, state?: RunProgressLike | null): string {
  const kind = String(card?.kind ?? '');
  const itemId = card?.itemId == null ? '' : String(card.itemId);
  const current = progressLevel(card, state);
  const rawNext = Number(card?.nextLevel ?? 0);
  const next = Number.isFinite(rawNext) && rawNext > 0 ? Math.floor(rawNext) : current + 1;
  if (kind === 'training') return trainingSubtitle(current);
  if (kind === 'weapon' || kind === 'passive') {
    const category = kind === 'weapon' ? 'weapons' : hasDisplayName('exclusive_passives', itemId) ? 'exclusive_passives' : 'passives';
    const transition = current > 0 ? 'Lv.' + current + ' → Lv.' + next : 'Lv.' + next;
    return getGroupLabel(category) + ' · ' + transition;
  }
  if (kind === 'heal' || kind === 'gold') return humanizeStableIds(String(card?.subtitle ?? '')).trim();
  return '';
}

/** Card description from design (training) or readable config prose; raw stable IDs are never shown. */
export function upgradeCardDescription(card: UpgradeCardNameLike | null | undefined, _heroId?: string | null, _state?: RunProgressLike | null): string {
  const kind = String(card?.kind ?? '');
  const itemId = card?.itemId == null ? '' : String(card.itemId);
  if (kind === 'training') return trainingDescription(itemId);
  const desc = humanizeStableIds(String(card?.description ?? '')).trim();
  return desc || tr('upgrade.no_desc', '立即生效');
}

/** One presentation contract shared by Cocos and legacy upgrade card renderers. */
export function upgradeCardDisplay(card: UpgradeCardNameLike | null | undefined, heroId: string | null | undefined, state?: RunProgressLike | null): UpgradeCardDisplay {
  return {
    title: upgradeCardTitle(card, heroId),
    subtitle: upgradeCardSubtitle(card, heroId, state),
    description: upgradeCardDescription(card, heroId, state),
  };
}

/** Chest auto-upgrade item name (base weapon or passive), never the snapshot title with its raw ID. */
export function chestUpgradeDisplayName(itemId: string | null | undefined, heroId: string | null | undefined): string {
  const id = itemId == null ? '' : String(itemId);
  return weaponCfg(id) ? weaponNameForHero(id, heroId) : passiveName(id);
}

/** Structured chest result names for both renderers. */
export function chestResultDisplay(result: ChestResultLike | null | undefined, heroId: string | null | undefined): ChestResultDisplay {
  const evolutionList = result?.evolutions;
  const upgradeList = result?.upgrades;
  const extraList = result?.extraText;
  const evolutions = (Array.isArray(evolutionList) ? evolutionList : []).map((entry) => {
    const from = entry?.from == null ? '' : String(entry.from);
    const to = entry?.to == null ? from : String(entry.to);
    const toName = weaponNameForHero(to, heroId);
    if (!from || from === to) return toName;
    return weaponNameForHero(from, heroId) + ' → ' + toName;
  });
  const upgrades = (Array.isArray(upgradeList) ? upgradeList : []).map((entry) => chestUpgradeDisplayName(entry?.itemId, heroId));
  const gold = Math.max(0, Math.floor(Number(result?.goldConversions ?? 0) || 0));
  const extraText = (Array.isArray(extraList) ? extraList : []).filter((line): line is string => typeof line === 'string' && line.trim().length > 0).map((line) => humanizeStableIds(line));
  return { evolutions, upgrades, goldConversions: gold, extraText };
}

/** Battle HUD loadout without stable IDs (e.g. W01/WE01); empty when no weapons. */
export function formatWeaponLoadout(weapons: LoadoutWeaponLike[] | null | undefined, heroId: string | null | undefined): string {
  const list = Array.isArray(weapons) ? weapons : [];
  return list.map((weapon) => weaponNameForHero(weapon?.id == null ? '' : String(weapon.id), heroId) + ' Lv.' + String(weapon?.level ?? 0)).join('  ·  ');
}

/** Settlement new-achievement display names (the core unlock shape has only achievementId). */
export function settlementUnlockNames(unlocks: NewUnlockLike[] | null | undefined): string[] {
  const list = Array.isArray(unlocks) ? unlocks : [];
  return list.map((unlock) => achievementName(String(unlock?.achievementId ?? unlock?.id ?? '')));
}
