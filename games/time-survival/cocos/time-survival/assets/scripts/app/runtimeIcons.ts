/** Safe bridge from Canvas2D pages to the optional runtime pixel-atlas GraphicsSystem.
 * Pages keep readable vector fallbacks until the atlas is loaded (or in unit tests without one). */
import type { Draw } from './draw';
import type { GraphicsSystem } from '../graphics';
import {
  iconQueryIdFor, iconQueryIdForHero, iconQueryIdForEnemy, iconQueryIdForPassive, iconQueryIdForUpgrade,
  iconQueryIdForAchievement, iconQueryIdForItem, iconQueryIdForChest, iconQueryIdForUi,
} from '../graphics/icons';
import { weaponIconQueryIdForHero } from './viewModels';

export interface AppSpriteOptions { anchor?: 'foot' | 'center' | 'top-left'; alpha?: number; flipX?: boolean; deformation?: unknown }

export function appGraphics(app: any): GraphicsSystem | null {
  try { const sys = app?.battleGraphics?.system; return sys && typeof sys.drawQueryId === 'function' ? sys as GraphicsSystem : null; } catch { return null; }
}
export function heroIconQuery(id: string | null | undefined): string | null { return id ? iconQueryIdForHero(String(id)) : null; }
export function enemyIconQuery(id: string | null | undefined): string | null { return id ? iconQueryIdForEnemy(String(id)) : null; }
export function passiveIconQuery(id: string | null | undefined): string | null { return id ? iconQueryIdForPassive(String(id)) : null; }
export function upgradeIconQuery(id: string | null | undefined): string | null { return id ? iconQueryIdForUpgrade(String(id)) : null; }
export function achievementIconQuery(id: string | null | undefined): string | null { return id ? iconQueryIdForAchievement(String(id)) : null; }
export function itemIconQuery(id: string | null | undefined): string | null { return id ? iconQueryIdForItem(String(id)) : null; }
export function chestIconQuery(kind: string | null | undefined, opened = false): string | null { return kind ? iconQueryIdForChest(String(kind), opened) : null; }
export function uiIconQuery(id: string | null | undefined): string | null { return id ? iconQueryIdForUi(String(id)) : null; }
export function genericIconQuery(id: string | null | undefined): string | null { return id ? iconQueryIdFor(String(id)) : null; }
/** Weapon sprite includes the hero-dependent W10/WE10 visual family; never falls back to the wrong skin. */
export function weaponIconQuery(id: string | null | undefined, heroId?: string | null): string | null {
  if (!id) return null;
  return weaponIconQueryIdForHero(String(id).toUpperCase(), heroId ?? null);
}

/** Draw one 16x16 atlas tile at a requested logical pixel size (center anchor by default).
 * Returns false when no GraphicsSystem/tile is available so the caller can paint its normal fallback. */
export function drawAppSprite(app: any, d: Draw, queryId: string | null | undefined, x: number, y: number, size: number, opts: AppSpriteOptions = {}): boolean {
  if (!queryId || !(size > 0)) return false;
  const sys = appGraphics(app); if (!sys) return false;
  try {
    const res = sys.drawQueryId(d.ctx as any, queryId, x, y, { scale: size / 16, anchor: opts.anchor ?? 'center', ...(opts.alpha !== undefined ? { alpha: opts.alpha } : {}), ...(opts.flipX !== undefined ? { flipX: opts.flipX } : {}), ...(opts.deformation !== undefined ? { deformation: opts.deformation as any } : {}) });
    return !!res && !res.fallback;
  } catch { return false; }
}

/** Convenience: draw by a resolver, falling back only when the sprite was not actually painted. */
export function drawAppIcon(app: any, d: Draw, queryId: string | null | undefined, x: number, y: number, size: number, opts: AppSpriteOptions = {}): boolean {
  return drawAppSprite(app, d, queryId, x, y, size, opts);
}
