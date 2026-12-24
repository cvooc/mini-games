/** UI01 boot, UI02 mock login/onboarding, UI03 home, UI04 stage select, UI05 hero select. */
import type { Draw } from './draw';
import { drawButton, drawChip, drawGlyph, drawBar, drawHeader, clamp01, shade } from './draw';
import { UI, wrapLines } from '../ui/canvas-kit';
import { tr, fmtClock, fmtInt, heroName, stageName, achievementName, weaponNameForHero, passiveName } from './i18n';
import * as vm from './viewModels';
import { PRIVACY_TEXT } from './pagesTypes';
import { drawAppIcon, heroIconQuery, uiIconQuery } from './runtimeIcons';

const C = UI.colors;
/** Geometry is read per call: UI.height/safe areas follow the live responsive viewport. */
export function pageBackground(d: Draw, dark = false): void {
  const W = UI.width, H = UI.height;
  d.fill({ x: 0, y: 0, w: W, h: H }, dark ? '#0B1117' : '#10161C');
  const g = (d.ctx as any).createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(36,48,55,0.85)'); g.addColorStop(0.42, 'rgba(19,27,33,0.9)'); g.addColorStop(1, 'rgba(8,12,16,1)'); d.ctx.fillStyle = g; d.ctx.fillRect(0, 0, W, H);
  // warm lamp glow near the title area
  const rg = d.ctx.createRadialGradient(360, 250, 20, 360, 250, 420); rg.addColorStop(0, 'rgba(230,168,69,0.13)'); rg.addColorStop(1, 'rgba(230,168,69,0)'); d.ctx.fillStyle = rg; d.ctx.fillRect(0, 0, W, H);
}
export function panel(d: Draw, r: any, tone: 'dark'|'light' = 'dark', radius = 20, selected = false): void {
  if (tone === 'light') { d.roundBoth(r, radius, '#F5EBD8', selected ? C.warm : '#A78B62', selected ? 4 : 2); }
  else { d.round(r, radius, 'rgba(24,33,41,0.94)'); d.roundOutline(r, radius, selected ? C.warm : '#3C4A53', selected ? 4 : 2); }
}
function avatar(d: Draw, cx: number, cy: number, r: number, label: string, tone = '#E6A845'): void {
  const c = d.ctx; c.save(); c.fillStyle = '#1C2831'; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill(); c.strokeStyle = tone; c.lineWidth = 3; c.stroke();
  c.fillStyle = tone; c.font = '700 ' + Math.round(r * 0.95) + 'px ' + UI.font; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(label, cx, cy + 2); c.restore();
}

/** Wrap to at most maxLines, trimming the last visible line with an ellipsis when content is longer. */
function fitLines(d: Draw, text: string, maxW: number, size: number, weight: number, maxLines: number): string[] {
  const c = d.ctx; c.save();
  let lines = wrapLines(c, String(text ?? ''), maxW, size, weight);
  c.restore();
  if (lines.length === 0) lines = [''];
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, Math.max(1, maxLines));
  const idx = kept.length - 1; let last = Array.from(kept[idx] ?? '');
  const ell = '…';
  while (last.length > 0 && d.measure(last.join('') + ell, size, weight) > maxW) last = last.slice(0, -1);
  kept[idx] = last.join('') + ell;
  return kept;
}
/** Draw pre-measured wrapped lines top-down; returns the consumed height. */
function drawLines(d: Draw, lines: string[], x: number, top: number, size: number, lineHeight: number, color: string, weight = 400): number {
  lines.forEach((ln, i) => { d.text(ln, x, top + i * lineHeight + lineHeight / 2, { size, weight, color, baseline: 'middle' }); });
  return lines.length * lineHeight;
}

// ---------- UI01 boot ----------
export function renderBoot(app: any, d: Draw, now: number): void {
  const W = UI.width, H = UI.height, TOP = UI.safeTop;
  pageBackground(d);
  const elapsed = now - app.bootStartedAt;
  const logo = { x: 120, y: TOP + 340, w: 480, h: 220 };
  d.round(logo, 28, 'rgba(18,26,32,0.88)'); d.roundOutline(logo, 28, '#8A6A3E', 3);
  // Runtime lamp emblem; the ring+flame vector stays as a no-atlas fallback.
  if (!drawAppIcon(app, d, uiIconQuery('ui_title_emblem'), 360, logo.y + 78, 84)) {
    const lx = 360, ly = logo.y + 78; d.ctx.save(); d.ctx.strokeStyle = '#E6A845'; d.ctx.lineWidth = 5; d.ctx.beginPath(); d.ctx.arc(lx, ly, 34, 0, Math.PI * 2); d.ctx.stroke(); d.ctx.fillStyle = '#FFD98A'; d.ctx.beginPath(); d.ctx.ellipse(lx, ly + 2, 12, 20, 0, 0, Math.PI * 2); d.ctx.fill(); d.ctx.restore();
  }
  d.text(tr('app.title', '长夜守灯'), 360, logo.y + 152, { size: 54, weight: 700, color: C.text, align: 'center', baseline: 'middle' });
  d.text(tr('boot.tagline', '单人 · 动作生存 · 离线可玩'), 360, logo.y + 194, { size: 22, color: C.sub, align: 'center', baseline: 'middle' });
  const bar = { x: 120, y: H - UI.safeBottom - 232, w: 480, h: 12 };
  d.round(bar, 6, '#0C1116'); d.round({ ...bar, w: Math.max(12, bar.w * clamp01(app.bootProgress / 100)) }, 6, '#E6A845');
  if (elapsed > 1200 && app.bootProgress < 100) d.text(tr('boot.loading', '载入中…'), 360, bar.y + 46, { size: 24, color: C.sub, align: 'center' });
  d.text('v' + tr('app.version', '0.1.0-dev'), 360, H - UI.safeBottom - 96, { size: 22, color: C.muted, align: 'center', baseline: 'middle' });
}

export function renderLogin(app: any, d: Draw, now: number, top: any): void {
  const W = UI.width, H = UI.height, TOP = UI.safeTop, BOTTOM = UI.safeBottom;
  pageBackground(d);
  const linkMode = top.mode === 'link';
  // Compact brand block at the top; no fixed 720x1280 anchors.
  const brand = { x: 120, y: TOP + 24, w: 480, h: 180 };
  d.round(brand, 28, 'rgba(18,26,32,0.9)'); d.roundOutline(brand, 28, '#8A6A3E', 3);
  d.text(tr('app.title', '长夜守灯'), 360, brand.y + 90, { size: 54, weight: 700, color: C.text, align: 'center', baseline: 'middle' });
  d.text(tr('login.brand_note', '一灯如豆，守到天明'), 360, brand.y + 142, { size: 22, color: C.sub, align: 'center', baseline: 'middle' });
  d.text(linkMode ? tr('login.link_title', '登录 / 档案') : tr('login.title', '登录 / 档案'), 360, brand.y + 236, { size: 44, weight: 700, color: C.text, align: 'center', baseline: 'middle' });
  const body = linkMode ? tr('login.link_body', '当前为离线本地档案，可继续离线游玩；登录能力尚未接入。') : tr('login.body', '首版核心玩法离线可玩，进度只保存在本机。');
  d.wrapped(body, 70, brand.y + 280, 580, 26, 36, C.sub, 400, 2);
  // Buttons float in the free band between copy and the bottom legal row, so a shorter phone never overlaps.
  const y1 = Math.max(brand.y + 384, H - BOTTOM - 504);
  if (app.devMock) {
    drawButton(d, 'ui02_mock_login', { x: 100, y: y1, w: 520, h: 104 }, tr('login.mock_button', '模拟登录（开发占位）'), () => {
      app.audio.emit('UI_CONFIRM'); app.toastShow('开发模拟登录：未连接真实平台账号'); app.markOnboardedAndEnter();
    }, { variant: 'secondary', fontSize: 28 });
    d.text(tr('login.mock_note', '开发模拟：非真实平台登录；Q-08 未决，本构建不接入任何平台账号授权'), 360, y1 + 122, { size: 19, color: C.warning, align: 'center', maxWidth: 660 });
  } else {
    drawButton(d, 'ui02_login_disabled', { x: 100, y: y1, w: 520, h: 104 }, tr('login.unavailable', '平台登录暂不可用'), undefined, { variant: 'secondary', disabled: true });
  }
  drawButton(d, 'ui02_offline', { x: 100, y: y1 + 152, w: 520, h: 96 }, linkMode ? tr('login.back', '返回') : tr('login.offline', '离线进入'), () => {
    app.audio.emit('UI_CONFIRM');
    if (linkMode) { app.pop(); } else app.markOnboardedAndEnter();
  }, { variant: 'primary', fontSize: 30 });
  d.text(tr('login.offline_note', '离线进入：不登录、不上传，进度保存在本机'), 360, y1 + 274, { size: 20, color: C.sub, align: 'center', maxWidth: 640 });
  // agreements row (hit areas 240x88, labels clickable individually), pinned above the home indicator
  const rowY = H - BOTTOM - 100;
  d.round({ x: 100, y: rowY, w: 520, h: 84 }, 18, 'rgba(16,24,30,0.8)'); d.roundOutline({ x: 100, y: rowY, w: 520, h: 84 }, 18, '#33434D', 1.5);
  d.region('ui02_privacy', { x: 140, y: rowY, w: 240, h: 84 }, () => app.openModal('MD05', 'privacy'));
  d.text(tr('login.privacy', '隐私政策'), 260, rowY + 44, { size: 24, color: C.warm, align: 'center', baseline: 'middle' });
  d.region('ui02_terms', { x: 340, y: rowY, w: 240, h: 84 }, () => app.openModal('MD05', 'terms'));
  d.text(tr('login.terms', '用户协议'), 460, rowY + 44, { size: 24, color: C.warm, align: 'center', baseline: 'middle' });
  d.text(tr('login.footer', '首版无账号云存档；登录不会上传本机进度（开发占位）'), W / 2, rowY - 26, { size: 20, color: C.muted, align: 'center', maxWidth: Math.min(660, W - 60) });
  d.text('v' + tr('app.version', '0.1.0-dev'), W / 2, H - 8, { size: 16, color: C.muted, align: 'center', baseline: 'bottom' });
}

// ---------- UI03 home ----------
export function renderHome(app: any, d: Draw, now: number): void {
  const W = UI.width, H = UI.height, TOP = UI.safeTop, BOTTOM = UI.safeBottom;
  pageBackground(d); const snap = app.snapshot; const cfg = app.heroCfg(snap.lastHeroId || 'C01') ?? app.heroCfg('C01');
  const top = TOP;
  // profile block
  const profRect = { x: 32, y: top + 8, w: 280, h: 96 };
  d.region('ui03_profile', profRect, () => app.push({ ui: 'UI11' }));
  if (!drawAppIcon(app, d, heroIconQuery(snap.lastHeroId || 'C01'), 68, top + 56, 76)) avatar(d, 68, top + 56, 36, (app.snapshot.login?.state === 'authorized' && app.snapshot.login?.displayName ? app.snapshot.login.displayName : heroName(snap.lastHeroId || 'C01')).slice(0, 1));
  const displayName = snap.login?.state === 'authorized' ? (snap.login?.displayName || tr('home.profile_name', '守夜人')) : tr('home.profile_name', '守夜人');
  d.text(displayName, 116, top + 38, { size: 26, weight: 700, color: C.text, maxWidth: 184 });
  d.text(tr('home.profile_caption', '个人档案'), 116, top + 72, { size: 22, color: C.sub });
  // help / gear icons
  const helpHit = { x: 520, y: top + 8, w: 88, h: 88 }; d.round({ x: 528, y: top + 16, w: 72, h: 72 }, 36, 'rgba(28,40,48,0.9)'); d.roundOutline({ x: 528, y: top + 16, w: 72, h: 72 }, 36, '#4A5A63', 2); if (!drawAppIcon(app, d, uiIconQuery('ui_help'), 564, top + 52, 44)) drawGlyph(d, 'help', 564, top + 52, 38, C.text); d.region('ui03_help', helpHit, () => app.push({ ui: 'UI09' }));
  const gearHit = { x: 608, y: top + 8, w: 88, h: 88 }; d.round({ x: 616, y: top + 16, w: 72, h: 72 }, 36, 'rgba(28,40,48,0.9)'); d.roundOutline({ x: 616, y: top + 16, w: 72, h: 72 }, 36, '#4A5A63', 2); if (!drawAppIcon(app, d, uiIconQuery('ui_settings'), 652, top + 52, 44)) drawGlyph(d, 'gear', 652, top + 52, 36, C.text); d.region('ui03_settings', gearHit, () => app.push({ ui: 'UI10' }));
  // title logo block: centre emblem only when the profile/help columns leave it space
  drawAppIcon(app, d, uiIconQuery('ui_title_emblem'), 360, top + 54, 72);
  d.text(tr('app.title', '长夜守灯'), 360, top + 178, { size: 56, weight: 700, color: C.text, align: 'center', baseline: 'middle' });
  d.text(tr('home.tagline', '一灯如豆，守到天明'), 360, top + 232, { size: 22, color: C.sub, align: 'center' });
  // bottom navigation is anchored above the home indicator; the action block floats between title and nav.
  const navY = H - BOTTOM - 96;
  const flexTop = top + 280; const flexBottom = navY - 56; const blockH = 396;
  const blockTop = Math.max(flexTop, Math.min(top + 560, flexBottom - blockH));
  const stageId = app.currentStageId(); const sb = vm.buildStageCards(snap, stageId)[0]; const stage = vm.stageCfgList().find((s: any) => s.id === stageId);
  const card = { x: 100, y: blockTop, w: 520, h: 168 }; panel(d, card, 'dark', 22);
  d.text(vm.stageCfgList().some((s: any) => s.id === stageId) ? stageName(stageId) : tr('home.stage_unknown', '未知关卡'), card.x + 24, card.y + 44, { size: 32, weight: 700, color: C.text, maxWidth: 380 });
  d.text(tr('home.stage_caption', '当前关卡'), card.x + 24, card.y + 76, { size: 22, color: C.sub });
  const clearCount = (snap.clears ?? 0) > 0 && Object.values(snap.settlements ?? {}).some((r: any) => r.outcome === 'clear' && r.stageId === stageId);
  d.text(tr('home.stage_status', clearCount ? '已通关' : '未通关'), card.x + 24, card.y + 120, { size: 24, weight: 700, color: clearCount ? C.success : C.warm });
  d.text(tr('home.stage_limit', '时限 ') + fmtClock(vm.stageTimeLimit(stageId)) + ' · ' + tr('home.stage_target', '目标等级 ') + vm.stageTargetLevel(stageId).min + '–' + vm.stageTargetLevel(stageId).max, card.x + 24, card.y + 148, { size: 22, color: C.sub });
  if (!drawAppIcon(app, d, uiIconQuery('ui_map'), card.x + card.w - 84, card.y + 66, 104)) drawGlyph(d, 'coin', card.x + card.w - 84, card.y + 66, 40, C.warm);
  d.region('ui03_stage_card', { x: card.x, y: card.y, w: card.w, h: card.h }, () => { app.stageSelectMode = 'start'; app.stageSelectId = null; app.push({ ui: 'UI04', mode: 'start', params: {} }); });
  d.text(tr('home.change_stage', '更换 ›'), card.x + card.w - 24, card.y + 148, { size: 22, color: C.warm, align: 'right' });
  drawButton(d, 'ui03_start', { x: 100, y: blockTop + 184, w: 520, h: 112 }, tr('home.start', '开始游戏'), () => { app.stageSelectMode = 'start'; app.stageSelectId = null; app.push({ ui: 'UI04', mode: 'start', params: {} }); }, { variant: 'primary', fontSize: 34 });
  drawButton(d, 'ui03_early_unlock', { x: 100, y: blockTop + 308, w: 520, h: 88 }, tr('home.early_unlock', '提前解锁'), () => app.push({ ui: 'UI18' }), { variant: 'secondary', fontSize: 28 });
  // bottom nav 4 cells
  d.fill({ x: 0, y: navY - 1, w: W, h: 1 }, 'rgba(248,240,222,0.02)');
  d.round({ x: 16, y: navY, w: 688, h: 96 }, 24, 'rgba(13,19,24,0.94)'); d.roundOutline({ x: 16, y: navY, w: 688, h: 96 }, 24, '#32414A', 2);
  const nav = [ ['ui03_nav_heroes', tr('home.nav.heroes', '英雄'), 'star', 'ui_hero', () => app.push({ ui: 'UI05', mode: 'quick', params: { stageId: app.currentStageId() } })], ['ui03_nav_growth', tr('home.nav.growth', '成长'), 'gear', 'ui_growth', () => app.push({ ui: 'UI06' })], ['ui03_nav_achievements', tr('home.nav.achievements', '成就'), 'check', 'ui_achievement_trophy', () => app.push({ ui: 'UI07' })], ['ui03_nav_codex', tr('home.nav.codex', '图鉴'), 'help', 'ui_codex', () => app.push({ ui: 'UI08' })], ];
  nav.forEach(([id, label, glyph, iconId, act]: any, i: number) => {
    const r = { x: i * 180, y: navY, w: 180, h: 96 }; if (i > 0) d.fill({ x: i * 180, y: navY + 24, w: 1, h: 48 }, 'rgba(248,240,222,0.12)');
    d.region(id, r, act); if (!drawAppIcon(app, d, uiIconQuery(iconId), i * 180 + 90, navY + 30, 38)) drawGlyph(d, glyph, i * 180 + 90, navY + 30, 26, C.warm); d.text(label, i * 180 + 90, navY + 74, { size: 24, weight: 600, color: C.text, align: 'center', baseline: 'middle' });
  });
  d.text('v' + tr('app.version', '0.1.0-dev') + ' · ' + (app.devMock ? tr('home.dev_badge', '开发原型 · 模拟数据') : ''), 360, navY - 22, { size: 18, color: C.muted, align: 'center', baseline: 'middle' });
}

// ---------- UI04 stage select ----------
export function renderStageSelect(app: any, d: Draw, now: number, top: any): void {
  const W = UI.width, H = UI.height, TOP = UI.safeTop, BOTTOM = UI.safeBottom;
  pageBackground(d); const snap = app.snapshot;
  const mode = top.mode === 'change' || app.stageSelectMode === 'change' ? 'change' : 'start'; app.stageSelectMode = mode;
  drawHeader(d, tr('stage_select.title', '关卡选择'), () => app.pop());
  const list = vm.stageCfgList(); const unlocked = list.filter((s: any) => (snap.unlockedStageIds ?? []).includes(s.id));
  d.text(tr('stage_select.summary_left', '选择要挑战的关卡'), 32, TOP + 140, { size: 24, color: C.sub });
  d.text(tr('stage_select.summary_right', '已解锁') + ' ' + unlocked.length + '/' + list.length, 688, TOP + 140, { size: 24, color: C.warm, align: 'right' });
  const barH = 128; const barY = H - BOTTOM - barH;
  const listRect = { x: 32, y: TOP + 172, w: 656, h: Math.max(120, barY - 12 - (TOP + 172)) };
  const cards = new Map<string, any>(vm.buildStageCards(snap, app.stageSelectId).map((s: any) => [s.id, s]));
  const choose = (cfg: any, card: any) => {
    if (!card?.unlocked) {
      app.focusAchievementId = card?.lockAchievementId ?? null; app.push({ ui: 'UI07' }); return;
    }
    // Tapping an unlocked stage immediately enters hero selection; there is no extra confirmation step here.
    app.audio.emit('UI_CONFIRM'); app.selectedStageId = cfg.id; app.stageSelectId = cfg.id; app.heroSelectStageId = cfg.id;
    if (mode === 'change') {
      const prev = app.router.snapshot(); prev.pop(); const newTop = prev[prev.length - 1];
      if (newTop && newTop.ui === 'UI05') newTop.params = { ...(newTop.params ?? {}), stageId: cfg.id };
      app.router.reset(prev); app.afterRouteChange();
    } else app.push({ ui: 'UI05', mode: 'select', params: { stageId: cfg.id } });
  };
  const sc = Math.max(0, Math.min(Math.max(0, list.length * 240 - 16 - listRect.h), app.scrollOffsets['UI04_list'] ?? 0));
  app.scrollOffsets['UI04_list'] = sc;
  d.scrollArea('UI04_list', listRect, Math.max(0, list.length * 240 - 16));
  d.withClip(listRect, () => {
    list.forEach((cfg: any, i: number) => {
      const y = listRect.y + i * 240 - sc; const r = { x: 32, y, w: 656, h: 224 }; if (y > listRect.y + listRect.h || y + r.h < listRect.y - 20) return;
      const card = cards.get(cfg.id); const unlockedCard = !!card?.unlocked; const isCurrent = app.selectedStageId === cfg.id;
      d.region('ui04_card_' + cfg.id, r, () => choose(cfg, card));
      d.roundBoth(r, 22, isCurrent ? '#1C3037' : 'rgba(24,33,41,0.94)', isCurrent ? C.warm : (unlockedCard ? '#44545E' : '#2B363D'), isCurrent ? 4 : 2);
      if (unlockedCard) drawAppIcon(app, d, uiIconQuery('ui_map'), r.x + 594, r.y + 118, 76);
      d.text(stageName(cfg.id), r.x + 24, r.y + 44, { size: 36, weight: 700, color: unlockedCard ? C.text : C.muted, maxWidth: 420 });
      const stamp = { x: r.x + 536, y: r.y + 20, w: 96, h: 40 }; d.round(stamp, 12, card?.cleared ? 'rgba(111,168,138,0.22)' : unlockedCard ? 'rgba(230,168,69,0.18)' : 'rgba(255,255,255,0.06)');
      d.text(unlockedCard ? (card.cleared ? tr('stage_select.cleared', '已通关') : tr('stage_select.challenge', '可挑战')) : tr('stage_select.locked', '未解锁'), r.x + 584, r.y + 42, { size: 20, weight: 700, color: unlockedCard ? (card.cleared ? '#9EDFC0' : C.warm) : C.muted, align: 'center', baseline: 'middle' });
      d.text(tr('stage_select.clear_rule', '到达时限即通关') + ' · ' + fmtClock(vm.stageTimeLimit(cfg.id)), r.x + 24, r.y + 96, { size: 25, weight: 600, color: unlockedCard ? C.text : C.muted });
      const bossAt = cfg.boss?.spawn_at_s ?? cfg.boss?.spawn_at ?? cfg.boss_spawn_at_s;
      const bossText = cfg.boss ? ' · ' + tr('stage_select.boss_optional', 'Boss 可选') + (Number.isFinite(Number(bossAt)) ? ' · ' + fmtClock(Number(bossAt)) + ' ' + tr('stage_select.boss_spawn', '出场') : '') : '';
      d.text(tr('stage_select.target_line', '目标等级 ') + vm.stageTargetLevel(cfg.id).min + '–' + vm.stageTargetLevel(cfg.id).max + bossText, r.x + 24, r.y + 134, { size: 23, color: C.sub, maxWidth: 448 });
      if (!unlockedCard) {
        const achId = card?.lockAchievementId; const cond = achId ? tr('stage_select.unlock_condition', '解锁条件：') + achievementName(achId) : tr('stage_select.unlock_condition', '解锁条件：') + tr('stage_select.unknown', '尚未解锁');
        d.text(cond, r.x + 24, r.y + 176, { size: 23, color: C.sub, maxWidth: 390 });
        drawButton(d, 'ui04_go_unlock_' + cfg.id, { x: r.x + 480, y: r.y + 124, w: 160, h: 88 }, tr('stage_select.go_unlock', '去解锁'), () => { app.focusAchievementId = achId ?? null; app.push({ ui: 'UI07' }); }, { variant: 'secondary', fontSize: 25 });
      } else {
        d.text(tr('stage_select.best', '最佳存活') + '：' + tr('stage_select.no_record', '尚无纪录'), r.x + 24, r.y + 176, { size: 23, color: C.sub });
        d.text(mode === 'change' ? tr('stage_select.tap_change', '点击关卡 · 立即切换') : tr('stage_select.tap_start', '点击关卡 · 直接选择英雄'), r.x + 630, r.y + 194, { size: 21, weight: 600, color: C.warm, align: 'right' });
        d.text('›', r.x + 632, r.y + 48, { size: 42, weight: 700, color: C.warm, align: 'right' });
      }
    });
  });
  // bottom status bar: pinned above safe area; cards already navigate directly.
  d.fill({ x: 0, y: barY, w: W, h: barH + BOTTOM }, 'rgba(11,16,21,0.97)'); d.fill({ x: 0, y: barY, w: W, h: 2 }, '#30404A');
  d.text(mode === 'change' ? tr('stage_select.change_title', '更换关卡') : tr('stage_select.title', '关卡选择'), 32, barY + 34, { size: 27, weight: 700, color: C.text, maxWidth: 300 });
  d.text(mode === 'change' ? tr('stage_select.change_hint', '点击已解锁关卡立即返回英雄选择') : tr('stage_select.start_hint', '点击已解锁关卡，直接进入英雄选择'), 32, barY + 78, { size: 22, color: C.sub, maxWidth: 640 });
  d.text(tr('stage_select.reachable_count', '可挑战') + ' ' + unlocked.length + ' · ' + tr('stage_select.total_count', '共') + ' ' + list.length, 688, barY + 34, { size: 22, weight: 600, color: C.warm, align: 'right' });
}

// ---------- UI05 hero select ----------
export function renderHeroSelect(app: any, d: Draw, now: number, top: any): void {
  const W = UI.width, H = UI.height, TOP = UI.safeTop, BOTTOM = UI.safeBottom;
  pageBackground(d); const snap = app.snapshot; const mode = top.mode === 'quick' ? 'quick' : 'select'; app.heroSelectMode = mode;
  if (top.params?.stageId && (snap.unlockedStageIds ?? []).includes(top.params.stageId)) app.heroSelectStageId = top.params.stageId;
  if (!app.heroSelectStageId) app.heroSelectStageId = (snap.unlockedStageIds ?? []).includes(top.params?.stageId) ? top.params.stageId : app.currentStageId();
  const stageId = app.heroSelectStageId; const stageCfg = app.stageCfg(stageId) ?? app.stageCfg(app.currentStageId());
  if (!app.heroSelectStageId || !app.stageCfg(stageId)) app.heroSelectStageId = app.currentStageId();
  const stId = app.heroSelectStageId;
  drawHeader(d, tr('hero_select.title', '英雄选择'), () => app.pop());
  // context bar
  const ctxBar = { x: 32, y: TOP + 128, w: 656, h: 88 }; d.round(ctxBar, 18, 'rgba(22,31,39,0.92)'); d.roundOutline(ctxBar, 18, '#3C4A53', 2);
  d.text(tr('hero_select.current_stage', '当前关卡：') + stageName(stId), 52, ctxBar.y + 46, { size: 24, weight: 600, color: C.text, maxWidth: 360, baseline: 'middle' });
  d.region('ui05_change_stage', { x: 420, y: ctxBar.y, w: 128, h: 88 }, () => { app.stageSelectMode = 'change'; app.stageSelectId = stId; app.push({ ui: 'UI04', mode: 'change', params: {} }); });
  d.text(tr('hero_select.change_stage', '更换 ›'), 430, ctxBar.y + 46, { size: 24, color: C.warm, baseline: 'middle' });
  drawGlyph(d, 'coin', 560, ctxBar.y + 44, 28, C.warm); d.text(tr('hero_select.gold', '金币 ') + fmtInt(snap.gold), 578, ctxBar.y + 46, { size: 24, weight: 700, color: '#FFE08A', baseline: 'middle' });
  if (!app.selectedHeroId) app.selectedHeroId = vm.defaultHeroSelection(snap, stId) ?? null;
  const cards = vm.buildHeroCards(snap, app.selectedHeroId);
  for (const c of cards) if (!String(c.name ?? '').trim()) c.name = heroName(c.id);
  const bottomH = 176; const bottomY = H - UI.safeBottom - bottomH; const gridRect = { x: 32, y: TOP + 232, w: 656, h: bottomY - 16 - (TOP + 232) };
  const sc = app.scrollOffsets['UI05_list'] ?? 0; const contentH = 3 * 516 - 16; d.scrollArea('UI05_list', gridRect, contentH); app.scrollOffsets['UI05_list'] = Math.max(0, Math.min(Math.max(0, contentH - gridRect.h), sc));
  d.withClip(gridRect, () => {
    cards.forEach((h: any, i: number) => {
      const col = i % 2, row = Math.floor(i / 2); const r = { x: 32 + col * 336, y: gridRect.y + row * 516 - (app.scrollOffsets['UI05_list'] ?? 0), w: 320, h: 500 };
      if (r.y > gridRect.y + gridRect.h || r.y + r.h < gridRect.y) return;
      const cfg = app.heroCfg(h.id); const disabled = !cfg || cfg.enabled === false; const isSel = h.selected;
      const statusColor = h.status === 'owned' ? '#6FA88A' : h.status === 'hire' ? '#E6A845' : h.status === 'locked' ? '#C9A26B' : '#8B98A1';
      d.roundBoth(r, 22, isSel ? '#1C2D33' : 'rgba(24,33,41,0.95)', isSel ? C.warm : (disabled ? '#2A333A' : '#40515B'), isSel ? 4 : 2);
      if (disabled) { d.ctx.save(); d.ctx.globalAlpha = 0.55; }
      // identity block (fixed ~96px)
      if (!drawAppIcon(app, d, heroIconQuery(h.id), r.x + 58, r.y + 52, 96, { alpha: disabled ? 0.55 : 1 })) avatar(d, r.x + 58, r.y + 56, 40, heroName(h.id).slice(0, 1), disabled ? '#70808A' : statusColor);
      d.text(h.name, r.x + 114, r.y + 40, { size: 32, weight: 700, color: disabled ? C.muted : C.text, maxWidth: 186, baseline: 'middle' });
      const chipW = Math.min(186, Math.max(96, d.measure(h.statusLabel, 19, 600) + 22)); d.round({ x: r.x + 114, y: r.y + 54, w: chipW, h: 34 }, 12, statusColor + '2E'); d.text(h.statusLabel, r.x + 125, r.y + 72, { size: 19, weight: 700, color: statusColor, baseline: 'middle' });
      // Measured flow: every block starts after the real wrapped line count of the previous one (max two lines with ellipsis).
      const innerX = r.x + 16, innerW = 288; let y = r.y + 100;
      const labelColor = disabled ? '#8B98A1' : C.warm;
      const traitTextColor = disabled ? C.muted : C.text;
      const bodyColor = disabled ? C.muted : C.sub;
      d.text(tr('hero_select.trait', '特性'), innerX, y + 10, { size: 21, weight: 700, color: labelColor, baseline: 'middle' }); y += 22;
      const trait = cfg?.trait_zh ?? cfg?.trait ?? cfg?.description_zh ?? tr('hero_select.trait_fallback', '固定特性：初始武器与牌池随英雄变化');
      const traitLines = fitLines(d, String(trait), innerW, 22, 400, 2);
      y += drawLines(d, traitLines, innerX, y, 22, 28, traitTextColor) + 4;
      // weapon pool: the count stays visible in the label when the joined names are truncated with an ellipsis.
      const weaponIds: string[] = Array.isArray(cfg?.weapon_pool) ? cfg.weapon_pool.map(String) : [];
      d.text(tr('hero_select.weapon_pool', '可用武器池') + '（' + weaponIds.length + '）', innerX, y + 11, { size: 21, weight: 700, color: labelColor, baseline: 'middle' }); y += 22;
      const pool = weaponIds.map((w) => weaponNameForHero(w, h.id)).join(' · ');
      const weaponLines = fitLines(d, pool || tr('hero_select.pool_empty', '无'), innerW, 20, 400, 2);
      y += drawLines(d, weaponLines, innerX, y, 20, 25, bodyColor) + 4;
      // passive pool (C05-style heroes expose exclusive cards in place of generic passives).
      const passiveIds: string[] = Array.isArray(cfg?.passive_pool) ? cfg.passive_pool.map(String) : [];
      const exclusives: string[] = Array.isArray(cfg?.exclusive_cards) ? cfg.exclusive_cards.map(String).filter((id: string) => id.startsWith('SI')) : [];
      for (const id of exclusives) if (!passiveIds.includes(id)) passiveIds.push(id);
      d.text(tr('hero_select.passive_pool', '可用被动池') + '（' + passiveIds.length + '）', innerX, y + 11, { size: 21, weight: 700, color: labelColor, baseline: 'middle' }); y += 22;
      const passives = passiveIds.map((p) => passiveName(p)).join(' · ') || tr('hero_select.pool_empty', '无');
      const passiveLines = fitLines(d, passives, innerW, 20, 400, 2);
      void drawLines(d, passiveLines, innerX, y, 20, 25, bodyColor);
      // condition/fee sits in its own two-line footer slot directly above the fixed action button (top y+332..~382, button y+396).
      let cond = '';
      if (disabled) cond = tr('hero_select.disabled', '本配置禁用');
      else if (h.owned) cond = tr('hero_select.owned_note', '已拥有 · 固定特性');
      else if (h.qualified) cond = tr('hero_select.fee', '雇用费用：') + fmtInt(h.hireCost) + ' ' + tr('hero_select.gold_unit', '金币') + (h.shortfall > 0 ? tr('hero_select.shortage', '（金币不足，还差 ') + fmtInt(h.shortfall) + tr('hero_select.shortage_end', '）') : '');
      else { const q = cfg?.qualification_achievement; const a = snap.achievements?.[q]; cond = tr('hero_select.unlock_by', '解锁：成就 ') + (q ? achievementName(q) : tr('hero_select.unknown', '未知')) + (a ? tr('hero_select.unlocked_state', '（已达成）') : tr('hero_select.locked_state', '（未达成）')); }
      drawLines(d, fitLines(d, cond, innerW, 19, 400, 2), innerX, r.y + 332, 19, 25, disabled ? C.muted : C.sub);
      // reset alpha for button
      if (disabled) d.ctx.restore();
      const btnRect = { x: r.x + 16, y: r.y + 396, w: 288, h: 88 };
      if (disabled) drawButton(d, 'ui05_btn_' + h.id, btnRect, tr('hero_select.btn_unavailable', '不可用'), undefined, { variant: 'dark', disabled: true, fontSize: 26 });
      else if (h.owned) {
        // clicking owned card/body selects; button selects as well
        d.region('ui05_body_' + h.id, { x: r.x, y: r.y, w: 320, h: 380 }, () => app.selectHero(h.id));
        drawButton(d, 'ui05_btn_' + h.id, btnRect, isSel ? tr('hero_select.btn_selected', '已选 · 出战') : tr('hero_select.btn_select', '选择出战'), () => app.selectHero(h.id), { variant: isSel ? 'primary' : 'secondary', fontSize: 28 });
      } else if (h.qualified) {
        if (h.shortfall > 0) drawButton(d, 'ui05_btn_' + h.id, btnRect, tr('hero_select.btn_hire', '雇用') + ' · ' + fmtInt(h.hireCost), undefined, { variant: 'primary', disabled: true, fontSize: 26 });
        else drawButton(d, 'ui05_btn_' + h.id, btnRect, tr('hero_select.btn_hire', '雇用') + ' · ' + fmtInt(h.hireCost) + ' 金币', () => app.openModal('MD03', 'hire_hero', { heroId: h.id, cost: h.hireCost, stageId: stId }), { variant: 'primary', fontSize: 25 });
        d.text(tr('hero_select.btn_hire', '雇用') + ' · ' + fmtInt(h.hireCost) + ' 金币', btnRect.x + btnRect.w / 2, btnRect.y + btnRect.h / 2, { size: 25, weight: 700, color: h.shortfall > 0 ? 'rgba(248,240,222,0.55)' : '#1E1711', align: 'center', baseline: 'middle', maxWidth: btnRect.w - 28 });
      } else {
        drawButton(d, 'ui05_btn_' + h.id, btnRect, tr('hero_select.btn_unlock', '去解锁'), () => { const q = cfg?.qualification_achievement; app.focusAchievementId = q ?? null; app.push({ ui: 'UI07' }); }, { variant: 'secondary', fontSize: 26 });
      }
    });
  });
  // bottom bar
  d.fill({ x: 0, y: bottomY, w: W, h: bottomH + UI.safeBottom }, 'rgba(11,16,21,0.97)'); d.fill({ x: 0, y: bottomY, w: W, h: 2 }, '#30404A');
  const sel = cards.find((h: any) => h.id === app.selectedHeroId && h.owned && h.buttonEnabled !== false); const selValid = !!sel;
  if (sel) { if (!drawAppIcon(app, d, heroIconQuery(sel.id), 60, bottomY + 48, 76)) avatar(d, 60, bottomY + 48, 36, sel.name.slice(0, 1)); d.text(sel.name, 112, bottomY + 40, { size: 32, weight: 700, color: C.text, baseline: 'middle' }); }
  else d.text(tr('hero_select.no_selection', '请选择已拥有英雄'), 32, bottomY + 46, { size: 24, color: C.muted });
  d.text(tr('hero_select.stage_caption', '关卡：') + stageName(stId), 36, bottomY + 94, { size: 22, color: C.sub });
  d.text(tr('hero_select.stage_time', '时限 ') + fmtClock(vm.stageTimeLimit(stId)), 240, bottomY + 94, { size: 22, color: C.muted });
  drawButton(d, 'ui05_cta', { x: 376, y: bottomY + 40, w: 312, h: 96 }, tr('hero_select.ready', '准备出击'), () => {
    if (!selValid) return; app.audio.emit('UI_TAP');
    // Deliberate confirmation before spending a run: OK starts loading, cancel returns with selection intact.
    app.openModal('MD01', 'launch_confirm', { stageId: stId, heroId: sel.id, stageName: stageName(stId), heroName: heroName(sel.id), duration: vm.stageTimeLimit(stId) });
  }, { variant: 'primary', disabled: !selValid, fontSize: 32 });
  d.text(tr('hero_select.stay_note', '雇用或解锁后请手动选择出战英雄'), 360, bottomY + 154, { size: 20, color: C.muted, align: 'center' });
}
