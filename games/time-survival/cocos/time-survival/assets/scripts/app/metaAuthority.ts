/** Single app-facing bridge to the pure meta runtime and the committed content config.
 * No persistent state or rules live here: policy, defaults, upgrades, achievement
 * settlement, resource caps and ad eligibility are computed by core/meta.
 */
import { GAME_DATA } from '../data/gameData';
import { createMetaRuntime, type MetaRuntime } from '../core/meta/runtime';
import { getEffectiveUpgradeLevel } from '../core/meta/upgrades';
import { toRewardBundle } from '../core/meta/achievements';
import type { RewardBundle } from '../core/account/commands';
import type { AccountDefaults, AccountSnapshot } from '../core/account/types';

let runtime: MetaRuntime | null = null;

/** Lazily assembled read-only runtime; the content bundle is generated from config/*.json. */
export function getMetaRuntime(): MetaRuntime {
  if (runtime === null) {
    runtime = createMetaRuntime({
      upgrades: GAME_DATA.upgrades,
      achievements: GAME_DATA.achievements,
      progression: GAME_DATA.progression,
      heroes: GAME_DATA.heroes,
    });
  }
  return runtime;
}

/** Account starter defaults, including starter title/cosmetic lists. */
export function metaAccountDefaults(): AccountDefaults {
  return getMetaRuntime().accountDefaults();
}

/** Effective levels after master switches and U12-style per-tier switches. */
export function effectiveUpgradeLevels(snapshot: Readonly<AccountSnapshot>): Record<string, number> {
  const rt = getMetaRuntime();
  const state = rt.upgradeStateFrom(snapshot);
  const levels: Record<string, number> = {};
  for (const def of rt.upgrades.upgrades) {
    const level = getEffectiveUpgradeLevel(state, rt.upgrades, def.id);
    if (level > 0) levels[def.id] = level;
  }
  return levels;
}

/** Initial per-run resource counts and caps derived from unlocked achievements. */
export function metaRunResources(snapshot: Readonly<AccountSnapshot>): { reroll: number; skip: number; banish: number } {
  const initial = getMetaRuntime().runInitResources(snapshot);
  return {
    reroll: initial.resources.RES_REROLL,
    skip: initial.resources.RES_SKIP,
    banish: initial.resources.RES_BANISH,
  };
}

/** Canonical reward bundle for one achievement definition. */
export function authoritativeRewardBundle(achievementId: string): RewardBundle {
  const def = getMetaRuntime().achievements.byId[achievementId];
  if (!def) throw new Error('Unknown achievement for reward bundle: ' + achievementId);
  return toRewardBundle(def);
}

export type { MetaRuntime };
