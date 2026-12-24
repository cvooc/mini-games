/** Pure display-only icon semantics over existing runtime atlas frames. Never changes gameplay bindings. */
import { iconQueryIdForUpgrade } from '../graphics/icons';

/** Existing spark-on-wick art is a closer visual match for U05 than the atlas pointer slot. */
export const U05_SEMANTIC_ICON = 'ach_a03_spark_on_wick';

export function semanticUpgradeIcon(upgradeId: string): string | null {
  const id = String(upgradeId ?? '').trim().toUpperCase();
  if (id === 'U05') return U05_SEMANTIC_ICON;
  return iconQueryIdForUpgrade(id);
}

/** Footer commands whose names are generic (ConfirmButton) get icons from their real action text. */
export function semanticAuxButtonIcon(panelName: string, label: string): string | null {
  const text = String(label ?? '').replace(/\s+/g, '');
  if (!text) return null;
  if (panelName === 'GrowthPanel' && (text.includes('每日额外金币') || text.includes('金币'))) return 'ui_coin';
  if (panelName === 'AchievementsPanel' && text.includes('图鉴')) return 'ui_codex';
  if (panelName === 'CodexPanel' && (text.includes('子筛') || text.includes('筛选'))) return 'ui_codex';
  return null;
}

/** Settings rows: use a truthful existing frame, or the neutral gear when no specific frame exists. */
export function semanticSettingsRowIcon(rowName: string): string | null {
  const n = String(rowName ?? '').replace(/\s+/g, '');
  if (!n) return null;
  if (n.includes('音乐')) return 'ui_music';
  if (n.includes('音效')) return 'ui_sfx';
  if (n.includes('震动')) return 'ui_settings';
  if (n.includes('伤害数字')) return 'ui_stats';
  if (n.includes('高对比')) return 'ui_title_emblem';
  if (n.includes('隐私') || n.includes('重置存档')) return 'ui_lock';
  return null;
}