/** Page dispatcher; each page module owns only its layout. */
import type { Draw } from './draw';
import { drawButton, drawGlyph, drawHeader, drawBar, drawChip } from './draw';
import { UI } from '../ui/canvas-kit';
import { tr, fmtClock, fmtInt, heroName, stageName } from './i18n';
import * as vm from './viewModels';
import { renderBoot, renderLogin, renderHome, renderStageSelect, renderHeroSelect, pageBackground, panel } from './pagesHome';
import { renderGrowth, renderAchievements, renderCodex, renderHowto, renderSettings, renderProfile, renderEarlyUnlock } from './pagesMeta';
import { renderLoading, renderSettlement } from './pagesRun';
import { renderUpgrade, renderChest, renderPause } from './pagesBattle';
export function renderPage(app: any, d: Draw, ui: string, top: any, now: number): void {
  switch (ui) {
    case 'UI01': renderBoot(app, d, now); break;
    case 'UI02': renderLogin(app, d, now, top); break;
    case 'UI03': renderHome(app, d, now); break;
    case 'UI04': renderStageSelect(app, d, now, top); break;
    case 'UI05': renderHeroSelect(app, d, now, top); break;
    case 'UI06': renderGrowth(app, d, now); break;
    case 'UI07': renderAchievements(app, d, now); break;
    case 'UI08': renderCodex(app, d, now, top); break;
    case 'UI09': renderHowto(app, d, now); break;
    case 'UI10': renderSettings(app, d, now); break;
    case 'UI11': renderProfile(app, d, now); break;
    case 'UI12': renderLoading(app, d, now, top); break;
    case 'UI13': break; // drawn by renderBattleFrame
    case 'UI14': renderUpgrade(app, d, now, top); break;
    case 'UI15': renderChest(app, d, now, top); break;
    case 'UI16': renderPause(app, d, now, top); break;
    case 'UI17': renderSettlement(app, d, now, top); break;
    case 'UI18': renderEarlyUnlock(app, d, now); break;
    default: break;
  }
}