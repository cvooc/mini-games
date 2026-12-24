/** UI12 run loading and UI17 settlement. */
import type { Draw } from './draw';
import { drawButton, drawGlyph, clamp01 } from './draw';
import { UI } from '../ui/canvas-kit';
import { tr, fmtClock, fmtInt, heroName, stageName, achievementName, achievementTitle } from './i18n';
import * as vm from './viewModels';
import { pageBackground } from './pagesHome';
import { drawAppSprite, drawAppIcon, heroIconQuery, achievementIconQuery, uiIconQuery } from './runtimeIcons';

type Rect = { x: number; y: number; w: number; h: number };
function clampNum(v: number, lo: number, hi: number): number { return Math.max(lo, Math.min(hi, v)); }
const TIPS = ['拖动屏幕控制移动，武器会自动攻击。', '升级时从三张牌中选一张，重选与放逐请省着用。', '到达时限即通关，最终首领不是必杀目标。', '4:00 的进化宝箱会固定出现，记得主动去碰它。', '保存失败时不要重复付款，按提示重试保存。'];

// ---------- UI12 loading ----------
export interface LoadingLayout {
  compact: boolean; y0: number; headingY: number; stageY: number; hero: Rect; heroAvatar: number; tipY: number;
  bar: Rect; progressY: number; captionY: number; hintY: number;
}
/** Responsive UI12 geometry: block sits between the safe-top back arrow and the bottom progress area; compresses on short viewports. */
export function loadingLayout(H: number, TOP: number, SB: number): LoadingLayout {
  const B = H - SB;
  const bar = { x: 120, y: B - 126, w: 480, h: 12 };
  const progressY = bar.y - 36; const captionY = B - 76; const hintY = B - 28;
  const topMin = TOP + 108;
  const free = (progressY - 13) - topMin;
  const compact = free < 314;
  const blockH = compact ? 238 : 302;
  const y0 = topMin + Math.max(0, Math.round((free - blockH) / 2));
  const headingY = compact ? y0 + 13 : y0 + 16;
  const stageY = compact ? y0 + 48 : y0 + 62;
  const hero = compact ? { x: 180, y: y0 + 84, w: 360, h: 84 } : { x: 180, y: y0 + 106, w: 360, h: 104 };
  const tipY = compact ? y0 + 182 : y0 + 226;
  return { compact, y0, headingY, stageY, hero, heroAvatar: compact ? 60 : 80, tipY, bar, progressY, captionY, hintY };
}

export function renderLoading(app: any, d: Draw, now: number, top: any): void {
  pageBackground(d); const C = UI.colors;
  const L = app.loading ?? { stageId: top.params?.stageId ?? 'S01', heroId: top.params?.heroId ?? 'C01', origin: top.params?.origin ?? 'start', startedAt: now, minMs: 400, prepared: false, error: null, progress: 0 };
  const geo = loadingLayout(UI.height, UI.safeTop, UI.safeBottom);
  const TOP = UI.safeTop;
  // back arrow only interactive
  const backR = { x: 24, y: TOP + 8, w: 96, h: 96 }; d.round(backR, 20, 'rgba(24,33,41,0.8)'); if (!drawAppIcon(app, d, uiIconQuery('ui_back'), 72, TOP + 56, 36)) drawGlyph(d, 'back', 72, TOP + 56, 36, C.text); d.region('ui12_back', backR, () => app.openModal('MD01', 'cancel_loading'));
  d.text(tr('loading.entering', '正在进入'), 360, geo.headingY, { size: geo.compact ? 26 : 28, color: C.warm, align: 'center' });
  d.text(stageName(L.stageId), 360, geo.stageY, { size: geo.compact ? 42 : 48, weight: 700, color: C.text, align: 'center', maxWidth: 640 });
  const hs = geo.hero; d.round(hs, geo.compact ? 18 : 22, 'rgba(24,33,41,0.92)'); d.roundOutline(hs, geo.compact ? 18 : 22, '#3C4A53', 2);
  const heroQuery = heroIconQuery(L.heroId); const heroLabel = heroName(L.heroId);
  if (geo.compact) {
    d.round({ x: hs.x + 12, y: hs.y + 12, w: 60, h: 60 }, 30, '#24343C');
    if (!drawAppSprite(app, d, heroQuery, hs.x + 42, hs.y + 42, geo.heroAvatar)) d.text(heroLabel.slice(0, 1), hs.x + 42, hs.y + 42, { size: 28, weight: 700, color: '#FFE08A', align: 'center', baseline: 'middle' });
    d.text(tr('loading.hero', '英雄'), hs.x + 88, hs.y + 26, { size: 18, color: C.sub }); d.text(heroLabel, hs.x + 88, hs.y + 58, { size: 26, weight: 700, color: C.text });
  } else {
    d.round({ x: hs.x + 12, y: hs.y + 12, w: 80, h: 80 }, 40, '#24343C');
    if (!drawAppSprite(app, d, heroQuery, hs.x + 52, hs.y + 52, geo.heroAvatar)) d.text(heroLabel.slice(0, 1), hs.x + 52, hs.y + 52, { size: 34, weight: 700, color: '#FFE08A', align: 'center', baseline: 'middle' });
    d.text(tr('loading.hero', '英雄'), hs.x + 108, hs.y + 34, { size: 20, color: C.sub }); d.text(heroLabel, hs.x + 108, hs.y + 70, { size: 30, weight: 700, color: C.text });
  }
  const tip = TIPS[Math.floor(Math.max(0, (now - (L.startedAt ?? now)) / 2500)) % TIPS.length] ?? TIPS[0]!;
  d.wrapped(tip, 60, geo.tipY, 600, geo.compact ? 22 : 26, geo.compact ? 28 : 38, C.sub, 400, 2);
  const bar = geo.bar; d.round(bar, 6, '#0C1116'); d.round({ ...bar, w: Math.max(12, bar.w * clamp01((L.progress ?? 0) / 100)) }, 6, '#E6A845');
  d.text(tr('loading.progress', '载入中… ') + Math.round(L.progress ?? 0) + '%', 360, geo.progressY, { size: 26, weight: 600, color: C.text, align: 'center' });
  d.text(L.error ? tr('loading.failed', '载入失败：') + L.error : tr('loading.caption', '载入中…'), 360, geo.captionY, { size: 24, color: L.error ? '#F0A69C' : C.sub, align: 'center', maxWidth: 620 });
  d.text((now - (L.startedAt ?? now)) > 2500 ? tr('loading.ready_hint', '正在准备战场，很快就好') : tr('loading.tip_prefix', '小提示'), 360, geo.hintY, { size: 21, color: C.muted, align: 'center' });
}

// ---------- UI17 settlement ----------
const STATS_PANEL_H = 56 + 6 * 60 + 16;
/** Exact scrollable content height: identity 104+32, stats panel +24, unlocks block, 24 bottom padding. */
export function settlementContentHeight(unlockCount: number): number {
  return 136 + (STATS_PANEL_H + 24) + (unlockCount > 0 ? 56 + unlockCount * 100 : 120) + 24;
}
export interface SettlementLayout {
  compact: boolean; titleY: number; captionY: number; scrollRect: Rect; contentH: number; maxOffset: number; offset: number;
  warn: Rect | null; barTop: number; barH: number; again: Rect; home: Rect; achievements: Rect;
}
/** Responsive UI17 geometry: compact header, scrolling middle, fixed bottom action bar + optional save-warning strip. */
export function settlementLayout(H: number, TOP: number, SB: number, contentH: number, failedSave: boolean, scrollOffset = 0): SettlementLayout {
  const B = H - SB;
  const compact = (B - TOP) < 740;
  const barH = compact ? 258 : 292;
  const barTop = B - barH;
  const titleY = TOP + (compact ? 42 : 56);
  const captionY = TOP + (compact ? 88 : 108);
  const scrollTop = TOP + (compact ? 110 : 140);
  const warn = failedSave ? { x: 60, y: barTop - 8 - (compact ? 68 : 80), w: 600, h: compact ? 68 : 80 } : null;
  const scrollBottom = (warn ? warn.y : barTop) - (compact ? 8 : 12);
  const scrollRect = { x: 40, y: scrollTop, w: 640, h: Math.max(0, scrollBottom - scrollTop) };
  const maxOffset = Math.max(0, contentH - scrollRect.h);
  const offset = clampNum(scrollOffset, 0, maxOffset);
  const again = compact ? { x: 100, y: barTop + 10, w: 520, h: 82 } : { x: 100, y: barTop + 12, w: 520, h: 92 };
  const home = compact ? { x: 100, y: barTop + 98, w: 520, h: 72 } : { x: 100, y: barTop + 112, w: 520, h: 80 };
  const achievements = compact ? { x: 100, y: barTop + 176, w: 520, h: 72 } : { x: 100, y: barTop + 200, w: 520, h: 80 };
  return { compact, titleY, captionY, scrollRect, contentH, maxOffset, offset, warn, barTop, barH, again, home, achievements };
}

export function renderSettlement(app: any, d: Draw, now: number, top: any): void {
  pageBackground(d, true); const C = UI.colors;
  const snap = app.snapshot; const r = app.settlement ?? app.snap?.result ?? vm.emptySnapshotLike();
  const outcome = r.outcome === 'victory' ? 'victory' : r.outcome === 'failed' ? 'failed' : 'unknown';
  const H = UI.height; const W = UI.width; const TOP = UI.safeTop; const SB = UI.safeBottom;
  const heroId = r.heroId ?? app.runHeroId; const stageId = r.stageId ?? app.runStageId; const equipped = snap.equippedTitleId ? achievementTitle(snap.equippedTitleId) : tr('settlement.no_title', '未装备称号');
  const unlocks: any[] = Array.isArray(app.settlementsNewUnlocks) ? app.settlementsNewUnlocks : [];
  const failedSave = Boolean(app.backend.hasPendingOrdinaryFailure?.() || app.backend.getSaveStatus().phase === 'failed');
  const contentH = settlementContentHeight(unlocks.length);
  const scrollOffsets = app.scrollOffsets ?? (app.scrollOffsets = {});
  const scrollKey = String(app.settlementResultKey ?? app.runId ?? '');
  if (app._ui17ScrollKey !== scrollKey) { app._ui17ScrollKey = scrollKey; scrollOffsets['UI17_scroll'] = 0; }
  const geo = settlementLayout(H, TOP, SB, contentH, failedSave, scrollOffsets['UI17_scroll'] ?? 0);
  scrollOffsets['UI17_scroll'] = geo.offset;
  const title = outcome === 'victory' ? tr('settlement.title_win', '通关') : tr('settlement.title_fail', '失败');
  d.text(title, 360, geo.titleY, { size: geo.compact ? 54 : 64, weight: 700, color: outcome === 'victory' ? '#FFE08A' : '#F0A69C', align: 'center', baseline: 'middle' });
  d.text(outcome === 'victory' ? tr('settlement.caption_win', '到达时限') : outcome === 'failed' ? tr('settlement.caption_fail', '本局结束') : tr('settlement.caption_unknown', '尚未产生结算'), 360, geo.captionY, { size: geo.compact ? 22 : 24, color: C.sub, align: 'center' });
  const scrollRect = geo.scrollRect; d.scrollArea('UI17_scroll', scrollRect, contentH);
  const slack = Math.max(0, scrollRect.h - contentH); const contentTop = scrollRect.y + Math.floor(slack / 2);
  d.withClip(scrollRect, () => {
    let y = contentTop - geo.offset;
    // identity strip
    d.round({ x: 40, y, w: 640, h: 104 }, 22, 'rgba(28,40,48,0.96)'); d.roundOutline({ x: 40, y, w: 640, h: 104 }, 22, '#56636B', 2);
    d.round({ x: 56, y: y + 14, w: 76, h: 76 }, 38, '#2C3B33');
    if (!drawAppSprite(app, d, heroIconQuery(heroId), 94, y + 52, 76)) d.text(heroName(heroId).slice(0, 1), 94, y + 52, { size: 34, weight: 700, color: '#FFE08A', align: 'center', baseline: 'middle' });
    d.text(heroName(heroId), 152, y + 38, { size: 32, weight: 700, color: C.text, baseline: 'middle' }); d.text(equipped, 152, y + 74, { size: 22, color: C.warm, baseline: 'middle' });
    y += 112 + 24;
    // stats panel
    d.round({ x: 40, y, w: 640, h: STATS_PANEL_H }, 22, 'rgba(24,33,41,0.96)'); d.roundOutline({ x: 40, y, w: 640, h: STATS_PANEL_H }, 22, '#3C4A53', 2);
    d.text(tr('settlement.stats_title', '本局记录'), 64, y + 34, { size: 26, weight: 700, color: C.warm, baseline: 'middle' });
    const rows: Array<[string, string]> = [
      [tr('settlement.stage', '关卡'), stageName(stageId)], [tr('settlement.hero', '英雄'), heroName(heroId)],
      [outcome === 'failed' ? tr('settlement.time_failed', '存活时间') : tr('settlement.time', '到达时间'), fmtClock(Number(r.timeSurvived ?? 0))],
      [tr('settlement.level', '等级'), 'Lv.' + fmtInt(Number(r.level ?? 0))], [tr('settlement.kills', '击杀'), fmtInt(Number(r.kills ?? 0))],
      [tr('settlement.gold', '金币'), tr('settlement.gold_earned', '本局 +') + fmtInt(Number(r.earnedGold ?? 0)) + tr('settlement.gold_credited', ' · 已入账') + (failedSave ? tr('settlement.unsaved_suffix', '（待保存）') : '')],
    ];
    rows.forEach(([k, v], i) => { const ry = y + 56 + i * 60; d.text(k, 64, ry + 30, { size: 24, color: C.sub, baseline: 'middle' }); d.text(v, 656, ry + 30, { size: 24, weight: 600, color: k.includes(tr('settlement.gold', '金币')) ? '#FFE08A' : C.text, align: 'right', baseline: 'middle', maxWidth: 400 }); if (i < rows.length - 1) d.fill({ x: 64, y: ry + 59, w: 592, h: 1 }, 'rgba(248,240,222,0.07)'); });
    y += STATS_PANEL_H + 24;
    // unlocks
    if (unlocks.length) {
      d.text(tr('settlement.unlocks_title', '新解锁'), 44, y + 24, { size: 28, weight: 700, color: C.text, baseline: 'middle' }); y += 56;
      unlocks.forEach((u: any) => {
        const acfg = u.cfg ?? app.achievementCfg(u.id); const nm = u.id ? achievementName(u.id) : '???'; const tt = acfg?.reward?.title ? achievementTitle(u.id) : '';
        d.round({ x: 40, y, w: 640, h: 88 }, 18, 'rgba(30,44,40,0.96)'); d.roundOutline({ x: 40, y, w: 640, h: 88 }, 18, '#567A6A', 2); d.round({ x: 56, y: y + 16, w: 56, h: 56 }, 14, 'rgba(230,168,69,0.18)');
        if (!drawAppSprite(app, d, achievementIconQuery(u.id), 84, y + 44, 52)) drawGlyph(d, 'star', 84, y + 44, 26, C.warm);
        d.text(nm, 128, y + 34, { size: 27, weight: 700, color: C.text, baseline: 'middle', maxWidth: 360 }); d.text(tt || tr('settlement.unlock_kind', '成就解锁'), 128, y + 66, { size: 21, color: C.warm, baseline: 'middle', maxWidth: 360 });
        y += 100;
      });
    } else if (outcome === 'victory') { d.round({ x: 40, y, w: 640, h: 96 }, 18, 'rgba(24,33,41,0.94)'); d.text(tr('settlement.no_unlock_win', '本局无新解锁，进度已保存'), 360, y + 48, { size: 24, color: C.sub, align: 'center', baseline: 'middle' }); y += 120; }
    else if (outcome === 'failed') { d.round({ x: 40, y, w: 640, h: 96 }, 18, 'rgba(24,33,41,0.94)'); const hint = tr('settlement.next_goal', '下一个目标：存活更久，或解锁新的英雄与关卡'); d.text(hint, 360, y + 48, { size: 23, color: C.sub, align: 'center', baseline: 'middle', maxWidth: 580 }); y += 120; }
    else { d.round({ x: 40, y, w: 640, h: 96 }, 18, 'rgba(24,33,41,0.94)'); d.text(tr('settlement.no_result', '暂无本局记录，请开始新的一局。'), 360, y + 48, { size: 24, color: C.sub, align: 'center', baseline: 'middle' }); y += 120; }
  });
  // warning strip (persistent until saved): click opens MD07, sits just above the action bar and below the scroll viewport
  if (failedSave && geo.warn) {
    const wr = geo.warn; const cy = wr.y + wr.h / 2;
    d.round(wr, 18, 'rgba(102,38,30,0.96)'); d.roundOutline(wr, 18, '#E8A19A', 2);
    d.region('ui17_save_warning', wr, () => { app.openModal('MD07', 'save_failed'); });
    drawGlyph(d, 'danger', wr.x + 30, cy, geo.compact ? 24 : 28, '#FFE7E2'); d.text(tr('settlement.save_warning', '本次进度可能未保存'), wr.x + 58, cy, { size: geo.compact ? 21 : 24, weight: 700, color: '#FFE7E2', baseline: 'middle' }); d.text(tr('settlement.tap_retry', '点击重试 ›'), wr.x + wr.w - 20, cy, { size: geo.compact ? 20 : 22, color: '#FFE7E2', align: 'right', baseline: 'middle' });
  }
  // action bar fixed to the bottom safe area
  const barTop = geo.barTop;
  d.fill({ x: 0, y: barTop, w: W, h: geo.barH + SB }, 'rgba(10,15,20,0.98)'); const grd = d.ctx.createLinearGradient(0, barTop, 0, barTop + geo.barH); grd.addColorStop(0, 'rgba(30,40,47,0.5)'); grd.addColorStop(1, 'rgba(9,13,17,0.99)'); d.ctx.fillStyle = grd; d.ctx.fillRect(0, barTop, W, geo.barH); d.fill({ x: 0, y: barTop, w: W, h: 2 }, '#4A4032');
  drawButton(d, 'ui17_again', geo.again, tr('settlement.again', '再来一局'), () => app.playAgainFromSettlement(), { variant: 'primary', fontSize: geo.compact ? 28 : 32 });
  drawButton(d, 'ui17_home', geo.home, tr('settlement.home', '返回主界面'), () => { app.audio.emit('UI_CONFIRM'); app.homeFromSettlement(); }, { variant: 'secondary', fontSize: geo.compact ? 26 : 28 });
  drawButton(d, 'ui17_achievements', geo.achievements, tr('settlement.achievements', '查看成就'), () => { app.focusAchievementId = null; app.push({ ui: 'UI07' }); }, { variant: 'secondary', fontSize: geo.compact ? 26 : 28 });
}
