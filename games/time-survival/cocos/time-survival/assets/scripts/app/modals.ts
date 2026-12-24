/** Modal layer MD01–MD09 and the in-run AD01 death-offer overlay. All modals block underlying input (CanvasApp clears regions first). */
import type { Draw } from './draw';
import { drawButton, drawGlyph, drawSpinner, drawChip } from './draw';
import { UI, type Rect } from '../ui/canvas-kit';
import { tr, fmtInt, fmtClock, heroName, stageName, achievementName, achievementTitle, weaponNameForHero, adName, hasAdName, displayTerm } from './i18n';
import { PRIVACY_TEXT, TERMS_TEXT } from './pagesTypes';
import { adRewardGold, adEligible } from './policy';
import { confirmAdFlowRuntime, retryAdSaveRuntime, retryAdPlayRuntime } from './flows';
import { drawAppIcon, heroIconQuery, upgradeIconQuery, achievementIconQuery, weaponIconQuery, uiIconQuery, genericIconQuery } from './runtimeIcons';
const C = UI.colors;
function nowMs(): number { return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now(); }
function wrapLines(d: Draw, text: string, maxW: number, size: number, weight: number | string = 400): string[] {
  const c = d.ctx; const out: string[] = []; c.save(); c.font = weight + ' ' + size + 'px ' + UI.font;
  for (const para of String(text ?? '').split('\n')) {
    if (!para) { out.push(''); continue; }
    let line = ''; for (const ch of Array.from(para)) { const test = line + ch; if (line && c.measureText(test).width > maxW) { out.push(line); line = ch; } else line = test; } if (line) out.push(line);
  }
  c.restore(); return out.length ? out : [''];
}
interface DialogFrame { px: number; py: number; pw: number; ph: number; bodyX: number; bodyBottom: number; btnY: number; btnH: number; }
interface DialogBand { top: number; bottom: number; height: number; }
interface DialogMetrics { titleSize: number; titleY: number; bodyTop: number; bodySize: number; lineH: number; footerGap: number; btnH: number; btnBottomPad: number; }
/** Safe band in live logical coordinates (never cache UI.height/safeTop at module load). */
function safeBand(inset = 16): DialogBand {
  const top = UI.safeTop + inset; const bottom = UI.height - UI.safeBottom - inset;
  return { top, bottom, height: Math.max(0, bottom - top) };
}
function dialogMetrics(bandHeight: number): DialogMetrics {
  if (bandHeight < 620) return { titleSize: 32, titleY: 40, bodyTop: 62, bodySize: 24, lineH: 36, footerGap: 18, btnH: 80, btnBottomPad: 16 };
  return { titleSize: 36, titleY: 64, bodyTop: 96, bodySize: 25, lineH: 40, footerGap: 34, btnH: 96, btnBottomPad: 28 };
}
function scrollOffsetFor(app: any, id: string, max: number): number {
  if (!app.scrollOffsets || typeof app.scrollOffsets !== 'object') app.scrollOffsets = {};
  const store = app.scrollOffsets as Record<string, number>; const raw = Number(store[id]);
  const off = Math.max(0, Math.min(Math.max(0, max), Number.isFinite(raw) ? raw : 0)); store[id] = off; return off;
}
function vScrollbar(d: Draw, r: Rect, contentHeight: number, offset: number, color: string = C.warm, track: string = 'rgba(255,255,255,0.12)'): void {
  if (!(contentHeight > r.h + 0.5) || r.h <= 0) return;
  const trackY = r.y + 4; const trackH = Math.max(0, r.h - 8); const trackX = r.x + r.w - 8;
  if (trackH <= 0) return;
  d.round({ x: trackX, y: trackY, w: 4, h: trackH }, 2, track);
  const thumbH = Math.max(24, Math.min(trackH, trackH * r.h / contentHeight));
  const maxOff = Math.max(1, contentHeight - r.h); const ratio = Math.max(0, Math.min(1, offset / maxOff));
  d.round({ x: trackX, y: trackY + (trackH - thumbH) * ratio, w: 4, h: thumbH }, 2, color);
}
function darkFrame(app: any, d: Draw, title: string, body: string, opts: { pw?: number; accent?: string; titleColor?: string; scrollId?: string; iconQueryId?: string | null; iconFallback?: string } = {}): DialogFrame {
  const band = safeBand(); const m = dialogMetrics(band.height); const W = UI.width;
  const iconQuery = opts.iconQueryId ?? null; if (iconQuery) m.bodyTop += band.height < 620 ? 12 : 8;
  const pw = opts.pw ?? 560; const px = Math.round((W - pw) / 2); const innerW = pw - 72;
  const lines = wrapLines(d, body, innerW, m.bodySize, 400); const bodyH = lines.length * m.lineH;
  const natural = Math.ceil(m.bodyTop + bodyH + m.footerGap + m.btnH + m.btnBottomPad);
  const ph = Math.max(0, Math.min(natural, Math.floor(band.height)));
  let py = Math.round((UI.height - ph) / 2); py = Math.max(band.top, Math.min(Math.max(band.top, band.bottom - ph), py));
  d.round({ x: px, y: py, w: pw, h: ph }, 24, '#182128'); d.roundOutline({ x: px, y: py, w: pw, h: ph }, 24, opts.accent ?? '#B79A6A', 3);
  if (iconQuery) {
    const icx = px + 56; const icy = py + m.titleY; const isz = m.titleSize <= 32 ? 52 : 58; const bg = isz + 6;
    d.round({ x: icx - bg / 2, y: icy - bg / 2, w: bg, h: bg }, 16, 'rgba(230,168,69,0.14)');
    d.roundOutline({ x: icx - bg / 2, y: icy - bg / 2, w: bg, h: bg }, 16, '#8A6A3E', 2);
    if (!drawAppIcon(app, d, iconQuery, icx, icy, isz)) drawGlyph(d, opts.iconFallback ?? 'star', icx, icy, isz * 0.72, C.warm);
    d.text(title, px + 100, py + m.titleY, { size: m.titleSize, weight: 700, color: opts.titleColor ?? '#FFF3D6', align: 'left', baseline: 'middle', maxWidth: innerW - 64 });
  } else {
    d.text(title, W / 2, py + m.titleY, { size: m.titleSize, weight: 700, color: opts.titleColor ?? '#FFF3D6', align: 'center', baseline: 'middle', maxWidth: innerW });
  }
  const btnY = py + ph - m.btnBottomPad - m.btnH;
  const bodyRect: Rect = { x: px + 20, y: py + m.bodyTop, w: pw - 40, h: Math.max(0, btnY - m.footerGap - (py + m.bodyTop)) };
  const scrollId = opts.scrollId ?? 'modal_body_scroll';
  const scrollable = bodyRect.h > 0 && bodyH > bodyRect.h + 0.5;
  let off = 0;
  if (bodyRect.h > 0) {
    if (scrollable) { off = scrollOffsetFor(app, scrollId, bodyH - bodyRect.h); d.scrollArea(scrollId, bodyRect, bodyH); }
    const paint = (): void => {
      for (let i = 0; i < lines.length; i++) {
        const y = bodyRect.y + i * m.lineH + m.lineH / 2 - off;
        if (scrollable && (y + m.lineH / 2 < bodyRect.y || y - m.lineH / 2 > bodyRect.y + bodyRect.h)) continue;
        d.text(lines[i]!, px + 36, y, { size: m.bodySize, color: '#E3DDD0', maxWidth: innerW });
      }
    };
    if (scrollable) { d.withClip(bodyRect, paint); vScrollbar(d, bodyRect, bodyH, off); } else paint();
  }
  return { px, py, pw, ph, bodyX: px + 36, bodyBottom: py + m.bodyTop + bodyH, btnY, btnH: m.btnH };
}
function twoButtons(app: any, d: Draw, f: DialogFrame, ready: boolean, cancelLabel: string, confirmLabel: string, onCancel: () => void, onConfirm: () => void, confirmVariant: 'primary' | 'danger' = 'primary'): void {
  drawButton(d, 'modal_cancel', { x: f.px + 28, y: f.btnY, w: 240, h: f.btnH }, cancelLabel, onCancel, { variant: 'secondary', fontSize: 27, disabled: !ready });
  drawButton(d, 'modal_confirm', { x: f.px + f.pw - 28 - 240, y: f.btnY, w: 240, h: f.btnH }, confirmLabel, onConfirm, { variant: confirmVariant, fontSize: 27, disabled: !ready });
}
function singleButton(app: any, d: Draw, f: DialogFrame, ready: boolean, label: string, onConfirm: () => void, id = 'modal_confirm'): void {
  drawButton(d, id, { x: f.px + 60, y: f.btnY, w: f.pw - 120, h: f.btnH }, label, onConfirm, { variant: 'primary', fontSize: f.btnH < 88 ? 27 : 29, disabled: !ready });
}

// ---------- shared actions ----------
function doResetSave(app: any): void {
  if (app._resettingSave) return; app._resettingSave = true;
  Promise.resolve(app.backend.resetAccount()).then((res: any) => {
    app._resettingSave = false;
    if (!res || !res.ok) { app.toastShow((res && res.message) || '重置存档失败，请重试'); app.audio.emit('UI_ERROR'); return; }
    try { app.closeModal(); } catch { /* */ }
    app.sim = null; app.snap = null; app.settlement = null; app.settlementResultKey = ''; app.settlementsNewUnlocks = []; app.deathOfferVisible = false; app.upgradeUi = null; app.chestUi = null; app.adFlow = null; app.loading = null; app.stageSelectId = null; app.selectedStageId = null; app.selectedHeroId = null; app.heroSelectStageId = null; app.focusAchievementId = null; app.achievementCategory = null; app._tutorialShownThisRun = false; app._ignoreSeenTutorialOnce = false; app.runId = null; app.runStats = null; app.scrollOffsets = {};
    try { app.audio.resetSession({ musicEnabled: true, sfxEnabled: true }); } catch { /* */ }
    app.router.reset([{ ui: 'UI02', mode: 'onboarding' }]); app.afterRouteChange(); app.toastShow(tr('reset.done', '存档已重置，请重新开始'));
  }).catch((e: any) => { app._resettingSave = false; app.toastShow('重置存档失败：' + (e instanceof Error ? e.message : String(e))); app.audio.emit('UI_ERROR'); });
}
function startAgainFromModal(app: any, origin: string): void {
  const stageId = String(app.runStageId ?? 'S01'); const heroId = String(app.runHeroId ?? 'C01');
  if (app.modal) { const wasMd01 = app.modal.kind === 'MD01'; app.modal = null; app.extraModal = null; app.modalData = {}; if (!wasMd01) { /* */ } }
  app.sim = null; app.snap = null; app.settlement = null; app.settlementResultKey = ''; app.settlementsNewUnlocks = []; app.deathOfferVisible = false; app.adFlow = null; app.upgradeUi = null; app.chestUi = null; app.loading = null;
  try { app.audio.resume(); } catch { /* */ }
  app.router.reset([{ ui: 'UI03' }, { ui: 'UI04' }, { ui: 'UI05' }, { ui: 'UI12', params: { stageId, heroId, origin } }]);
  app.startLoadingRun(stageId, heroId, origin); app.afterRouteChange();
}
function exitRunNow(app: any): void {
  app.modal = null; app.extraModal = null; app.modalData = {}; app.sim = null; app.snap = null; app.settlement = null; app.deathOfferVisible = false; app.upgradeUi = null; app.chestUi = null; app.joystick = null; app.runId = null; app.backend.setCombatActive(false);
  try { app.audio.resume(); } catch { /* */ }
  app.router.reset([{ ui: 'UI03' }, { ui: 'UI04' }]); app.afterRouteChange(); app.toastShow(tr('pause.exited', '已退出本局'));
}

// ---------- MD01 / MD02 / MD03 / MD04 / MD05 / MD06 / MD07 / MD08 ----------
export function renderModal(app: any, d: Draw, spec: any, now: number): void {
  if (!spec) return; const kind: string = spec.kind; const variant: string = spec.variant ?? ''; const data: any = spec.data ?? {}; const ready = now - (spec.openedAt ?? 0) >= 180;
  d.scrim(0.60);
  if (kind === 'MD01') renderMd01(app, d, spec, variant, data, ready);
  else if (kind === 'MD02') renderMd02(app, d, variant, data, ready);
  else if (kind === 'MD03') renderMd03(app, d, data, ready);
  else if (kind === 'MD04') renderMd04(app, d, data, ready, now);
  else if (kind === 'MD05') renderMd05(app, d, spec, variant, now);
  else if (kind === 'MD06') renderMd06(app, d, variant, data, ready);
  else if (kind === 'MD07') renderMd07(app, d, spec, variant, data, ready, now);
  else if (kind === 'MD08') renderMd08(app, d, data, ready);
  else if (kind === 'MD09') renderMd09(app, d, spec, now);
  else { const f = darkFrame(app, d, tr('modal.unknown_title', '提示'), tr('modal.unknown_body', '操作无法完成，请返回后重试。'), { scrollId: 'modal_unknown_body' }); singleButton(app, d, f, ready, tr('modal.ok', '知道了'), () => app.closeModal()); }
}
const launchConfirmConsumed = new WeakSet<object>();
function renderMd01(app: any, d: Draw, spec: any, variant: string, data: any, ready: boolean): void {
  const launchStageId = String(data.stageId ?? ''); const launchHeroId = String(data.heroId ?? '');
  const launchStage = String(data.stageName ?? '') || (launchStageId ? stageName(launchStageId) : '');
  const launchHero = String(data.heroName ?? '') || (launchHeroId ? heroName(launchHeroId) : '');
  const launchCfg = launchStageId && typeof app.stageCfg === 'function' ? app.stageCfg(launchStageId) : null;
  let launchDuration = Number(data.duration ?? NaN);
  if (!Number.isFinite(launchDuration) || launchDuration <= 0) launchDuration = Number(launchCfg?.time_limit_s ?? NaN);
  if (!Number.isFinite(launchDuration) || launchDuration <= 0) { const mm = /^(\d+):(\d{1,2})$/.exec(String(launchCfg?.time_limit_mmss ?? '').trim()); if (mm) launchDuration = Number(mm[1]) * 60 + Number(mm[2]); }
  if (!Number.isFinite(launchDuration) || launchDuration <= 0) launchDuration = 240;
  const launchBody = tr('md01.launch_body_stage', '关卡：') + (launchStage || '—') + '\n' + tr('md01.launch_body_hero', '英雄：') + (launchHero || '—') + '\n' + tr('md01.launch_body_time', '时限：') + fmtClock(launchDuration) + ' · ' + tr('md01.launch_body_rule', '到达时限即通关');
  const map: Record<string, { t: string; b: string; c: string; x: string; danger?: boolean }> = {
    launch_confirm: { t: tr('md01.launch_title', '确认出击？'), b: launchBody, c: tr('md01.launch_confirm', '确认出击'), x: tr('md01.launch_cancel', '取消') },
    exit_game: { t: tr('md01.exit_title', '退出游戏？'), b: tr('md01.exit_body', '确定要退出游戏吗？请确认当前进度已保存。'), c: tr('md01.exit_confirm', '退出游戏'), x: tr('md01.exit_cancel', '继续游戏') },
    restart_run: { t: tr('md01.restart_title', '重新开始本局？'), b: tr('md01.restart_body', '当前本局的进度、金币与装备将被放弃，并用相同关卡与英雄重新进入。'), c: tr('md01.restart_confirm', '重新开始'), x: tr('md01.restart_cancel', '继续本局') },
    exit_run: { t: tr('md01.exitrun_title', '退出本局？'), b: tr('md01.exitrun_body', '本局将立即结束，不会获得结算金币或成就；已保存的局外档案不受影响。'), c: tr('md01.exitrun_confirm', '退出本局'), x: tr('md01.exitrun_cancel', '继续本局'), danger: true },
    reset_save: { t: tr('md01.reset_title', '重置存档？'), b: tr('md01.reset_body', '将清除本机全部进度与设置，且无法恢复。'), c: tr('md01.reset_confirm', '继续重置'), x: tr('md01.reset_cancel', '取消'), danger: true },
    logout: { t: tr('md01.logout_title', '退出登录？'), b: tr('md01.logout_body', '将退出当前登录状态并回到离线本地档案；本机进度仍会保留。'), c: tr('md01.logout_confirm', '退出登录'), x: tr('md01.logout_cancel', '取消') },
    cancel_loading: { t: tr('md01.cancel_loading_title', '取消载入？'), b: tr('md01.cancel_loading_body', '取消后将返回英雄选择，不会开始本局，也不会产生存档改动。'), c: tr('md01.cancel_loading_confirm', '取消载入'), x: tr('md01.cancel_loading_cancel', '继续等待') },
    replay_tips: { t: tr('md01.replay_title', '重看新手提示？'), b: tr('md01.replay_body', '将重新显示新手引导提示，方便再次查看操作说明。'), c: tr('md01.replay_confirm', '重看提示'), x: tr('md01.replay_cancel', '取消') },
  };
  const m = map[variant] ?? { t: tr('modal.confirm_title', '请确认'), b: String(data.body ?? ''), c: tr('modal.confirm', '确认'), x: tr('modal.cancel', '取消') };
  const f = darkFrame(app, d, m.t, m.b, Object.assign({ scrollId: 'modal_md01_' + (variant || 'default') + '_body', iconQueryId: variant === 'launch_confirm' ? heroIconQuery(launchHeroId) : null, iconFallback: 'heart' }, m.danger ? { accent: '#C66B5A' } : {}));
  const cancel = () => { app.closeModal(); app.audio.emit('UI_CANCEL'); };
  const confirm = () => {
    if (nowMs() - (spec.openedAt ?? 0) < 180) return;
    if (variant === 'launch_confirm') {
      if (!launchStageId || !launchHeroId || launchConfirmConsumed.has(spec)) return;
      launchConfirmConsumed.add(spec);
      app.closeModal();
      try { app.audio.emit('UI_CONFIRM'); } catch { /* */ }
      app.push({ ui: 'UI12', params: { stageId: launchStageId, heroId: launchHeroId, origin: 'select' } });
      app.startLoadingRun(launchStageId, launchHeroId, 'select');
      return;
    }
    try { app.audio.emit('UI_CONFIRM'); } catch { /* */ }
    switch (variant) {
      case 'exit_game': app.closeModal(); app.toastShow(tr('md01.exit_browser', '开发版本运行于页面中，请直接关闭页面退出')); break;
      case 'restart_run': startAgainFromModal(app, 'restart'); break;
      case 'exit_run': exitRunNow(app); break;
      case 'cancel_loading': { app.closeModal(); app.loading = null; app._loadErrorShown = false; if (app.router.top?.ui === 'UI12') app.pop(); break; }
      case 'reset_save': doResetSave(app); break;
      case 'logout': { const res = app.backend.submit([{ type: 'SET_LOGIN_PROFILE', state: 'local', displayName: null, avatarUrl: null }]); app.closeModal(); if (res.ok) app.toastShow(tr('md01.logout_done', '已退出登录')); else app.toastShow(res.message || '退出登录失败'); break; }
      case 'replay_tips': app._ignoreSeenTutorialOnce = true; app._tutorialShownThisRun = false; app.closeModal(); app.toastShow(tr('md01.replay_done', '已重置新手提示，下次升级时会再次显示')); break;
      default: app.closeModal(); break;
    }
  };
  twoButtons(app, d, f, ready && (variant !== 'launch_confirm' || Boolean(launchStageId && launchHeroId)), m.x, m.c, cancel, confirm, m.danger ? 'danger' : 'primary');
}
function renderMd02(app: any, d: Draw, variant: string, data: any, ready: boolean): void {
  const titles: Record<string, string> = { upgrade_buy: tr('md02.buy_title', '确认购买强化？'), upgrade_refund: tr('md02.refund_title', '确认退款？'), upgrade_toggle_off: tr('md02.toggle_title', '确认关闭强化？'), upgrade_tier_off: tr('md02.tier_title', '确认关闭该级效果？') };
  const bodies: Record<string, string> = {
    upgrade_buy: tr('md02.buy_body', '将扣除对应金币并立即提升一级强化，在下一局生效。若保存失败，请按提示重试保存，不会重复扣款。'),
    upgrade_refund: tr('md02.refund_body', '将退还该强化已支付的全部金币，并清空已购等级；金币立即到账。'),
    upgrade_toggle_off: tr('md02.toggle_body', '关闭后该强化在下一局不再生效，可随时重新开启；关闭不会退款。'),
    upgrade_tier_off: tr('md02.tier_body', '关闭后该级诅咒与收益加成一并停用，可随时重新开启；不会退款。'),
  };
  const f = darkFrame(app, d, titles[variant] ?? tr('md02.title', '确认操作'), String(data.body || bodies[variant] || ''), { scrollId: 'modal_md02_' + (variant || 'default') + '_body', iconQueryId: upgradeIconQuery(String(data.upgradeId ?? '')), iconFallback: 'star' });
  const cancel = () => { app.closeModal(); app.audio.emit('UI_CANCEL'); };
  const confirm = () => {
    if (nowMs() - (app.modal?.openedAt ?? 0) < 180) return;
    if (variant === 'upgrade_buy') app.confirmUpgradeBuy(data);
    else if (variant === 'upgrade_refund') app.confirmUpgradeRefund(data);
    else if (variant === 'upgrade_toggle_off') app.applyUpgradeToggle(String(data.upgradeId), false, true);
    else if (variant === 'upgrade_tier_off') app.applyUpgradeTierToggle(String(data.upgradeId), Number(data.tier), false, true);
    else app.closeModal();
  };
  const confirmLabel = variant === 'upgrade_buy' ? (data.confirmLabel || tr('md02.buy_confirm', '确认购买')) + (data.cost !== undefined ? ' · ' + fmtInt(Number(data.cost ?? 0)) : '') : variant === 'upgrade_refund' ? (data.confirmLabel || tr('md02.refund_confirm', '确认退款')) : (data.confirmLabel || tr('md02.toggle_confirm', '确认关闭'));
  twoButtons(app, d, f, ready, tr('md02.cancel', '取消'), confirmLabel, cancel, confirm, 'primary');
}
function renderMd03(app: any, d: Draw, data: any, ready: boolean): void {
  const snap = app.snapshot; const heroId = String(data.heroId ?? ''); const cfg = app.heroCfg(heroId); const cost = Number(data.cost ?? cfg?.hire_cost ?? 0); const nm = heroName(heroId);
  const body = nm + tr('md03.body_a', '：雇用费用 ') + fmtInt(cost) + tr('md03.body_b', ' 金币（当前金币 ') + fmtInt(Number(snap.gold ?? 0)) + tr('md03.body_c', '）。雇用后立即拥有该英雄并可出战；资格条件须已达成，余额不足时不会扣款。');
  const f = darkFrame(app, d, tr('md03.title', '雇用英雄'), body, { scrollId: 'modal_md03_' + heroId + '_body', iconQueryId: heroIconQuery(heroId), iconFallback: 'heart' });
  const cancel = () => { app.closeModal(); app.audio.emit('UI_CANCEL'); };
  const confirm = () => {
    if (nowMs() - (app.modal?.openedAt ?? 0) < 180 || !cfg) return;
    const s = app.snapshot; const owned = (s.ownedHeroIds ?? []).includes(heroId); const q = cfg.qualification_achievement; const qualified = !q || Boolean(s.achievements?.[q]); const actualCost = Number(cfg.hire_cost ?? cost);
    if (owned || cfg.enabled === false || !qualified || Number(s.gold ?? 0) < actualCost) { app.closeModal(); app.toastShow(tr('md03.invalid', '金币不足或状态已更新，请重试')); app.audio.emit('UI_ERROR'); return; }
    const res = app.backend.submit([{ type: 'HIRE_HERO', heroId, cost: actualCost }]);
    if (!res.ok) { app.toastShow(res.message || '雇用失败'); app.audio.emit('UI_ERROR'); return; }
    app.closeModal(); app.toastShow(tr('md03.success', '已雇用 ') + nm + tr('md03.success_suffix', '，可在英雄选择中出战')); app.audio.emit('UI_PURCHASE');
  };
  twoButtons(app, d, f, ready, tr('md03.cancel', '取消'), tr('md03.confirm', '确认雇用 · ') + fmtInt(cost), cancel, confirm, 'primary');
}
function renderMd04(app: any, d: Draw, data: any, ready: boolean, now: number): void {
  const step = Number(data.step ?? 1); const first = step <= 1; const busy = Boolean(app._resettingSave);
  const title = first ? tr('md04.title1', '重置本机存档？') : tr('md04.title2', '再次确认重置');
  const body = first ? tr('md04.body1', '这将清除本机全部进度：金币、强化、英雄、成就、图鉴与设置。此操作不可撤销，也不会退款。') : tr('md04.body2', '最后确认：所有本机存档数据将被清空并回到初始状态，无法恢复。');
  const f = darkFrame(app, d, title, body, { accent: '#C66B5A', scrollId: 'modal_md04_step_' + (first ? 1 : 2) + '_body' });
  const cancel = () => { app.closeModal(); app.audio.emit('UI_CANCEL'); };
  const confirm = () => { if (nowMs() - (app.modal?.openedAt ?? 0) < 180) return; if (first) { app.openModal('MD04', 'reset_save', { step: 2 }); } else doResetSave(app); };
  if (first) twoButtons(app, d, f, ready, tr('md04.cancel', '取消'), tr('md04.next', '继续重置'), cancel, confirm, 'danger');
  else singleOrTwo();
  function singleOrTwo(): void { twoButtons(app, d, f, ready && !busy, tr('md04.back', '返回'), busy ? tr('md04.busy', '正在重置…') : tr('md04.confirm', '确认清空'), cancel, confirm, 'danger'); }
  void now;
}
let md05Tab = 'privacy';
function renderMd05(app: any, d: Draw, spec: any, variant: string, now: number): void {
  const tab = variant === 'terms' ? 'terms' : 'privacy'; void md05Tab;
  const pw = 600; const px = Math.round((UI.width - pw) / 2);
  const innerH = Math.max(0, UI.height - UI.safeTop - UI.safeBottom);
  const topGap = Math.max(16, Math.min(56, Math.round(innerH * 0.045)));
  const bottomGap = Math.max(16, Math.min(48, Math.round(innerH * 0.04)));
  const py = UI.safeTop + topGap; const ph = Math.max(0, UI.height - UI.safeBottom - bottomGap - py);
  const compact = ph < 600;
  const titleSize = compact ? 36 : 40; const titleY = compact ? 42 : 56;
  const closeRect = compact ? { x: px + pw - 88, y: py + 4, w: 76, h: 76 } : { x: px + pw - 100, y: py + 12, w: 88, h: 88 };
  const tabsTop = py + (compact ? 80 : 104); const tabH = compact ? 68 : 80; const tabSize = compact ? 25 : 27;
  const tabW = 256; const tabGap = 12;
  const contentTop = py + (compact ? 160 : 204);
  const btnH = compact ? 84 : 96; const bottomPad = compact ? 18 : 24; const hintH = compact ? 24 : 28;
  const btnY = py + ph - bottomPad - btnH;
  d.round({ x: px, y: py, w: pw, h: ph }, 24, '#182128'); d.roundOutline({ x: px, y: py, w: pw, h: ph }, 24, '#B79A6A', 3);
  d.text(tab === 'privacy' ? tr('md05.privacy_title', '隐私政策') : tr('md05.terms_title', '用户协议'), px + 36, py + titleY, { size: titleSize, weight: 700, color: '#FFF3D6', baseline: 'middle' });
  drawGlyph(d, 'close', closeRect.x + closeRect.w / 2, closeRect.y + closeRect.h / 2, compact ? 28 : 32, '#E3DDD0');
  d.region('modal_close', closeRect, () => { app.closeModal(); app.audio.emit('UI_CLOSE'); });
  // tabs
  const tabs: Array<['privacy' | 'terms', string]> = [['privacy', tr('md05.tab_privacy', '隐私政策')], ['terms', tr('md05.tab_terms', '用户协议')]];
  tabs.forEach(([id, label], i) => {
    const r = { x: px + 36 + i * (tabW + tabGap), y: tabsTop, w: tabW, h: tabH }; const sel = tab === id;
    d.region('md05_tab_' + id, r, () => { spec.variant = id; if (app.modal) app.modal.variant = id; app.md05Scroll = 0; if (app.scrollOffsets && typeof app.scrollOffsets === 'object') app.scrollOffsets['md05_scroll'] = 0; app.audio.emit('UI_TAP'); });
    d.round(r, 16, sel ? '#3B4B46' : 'rgba(255,255,255,0.05)'); d.roundOutline(r, 16, sel ? C.warm : '#42525B', sel ? 3 : 2);
    d.text(label, r.x + r.w / 2, r.y + r.h / 2 - 1, { size: tabSize, weight: 700, color: sel ? '#FFE08A' : C.sub, align: 'center', baseline: 'middle' });
  });
  const paras = tab === 'privacy' ? PRIVACY_TEXT : TERMS_TEXT; const contentX = px + 36, contentW = pw - 72;
  const contentBottom = btnY - hintH;
  const contentRect = { x: contentX, y: contentTop, w: contentW, h: Math.max(1, contentBottom - contentTop) };
  let lines: string[] = []; for (const para of paras) { for (const ln of wrapLines(d, para, contentW - 8, 25, 400)) lines.push(ln); lines.push(''); }
  const lineH = 39; const contentH = lines.length * lineH + 10;
  if (!app.scrollOffsets || typeof app.scrollOffsets !== 'object') app.scrollOffsets = {};
  if (!Object.prototype.hasOwnProperty.call(app.scrollOffsets, 'md05_scroll') && Number.isFinite(Number(app.md05Scroll))) app.scrollOffsets['md05_scroll'] = Number(app.md05Scroll);
  const maxOff = Math.max(0, contentH - contentRect.h);
  const off = scrollOffsetFor(app, 'md05_scroll', maxOff); app.md05Scroll = off;
  d.scrollArea('md05_scroll', contentRect, contentH);
  d.withClip(contentRect, () => { let y = contentRect.y - off; for (const ln of lines) { if (y + lineH > contentRect.y - 4 && y < contentRect.y + contentRect.h + 4) { if (ln) d.text(ln, contentRect.x + 2, y + 24, { size: 25, color: '#E3DDD0', baseline: 'middle', maxWidth: contentW - 8 }); } y += lineH; } });
  if (contentH > contentRect.h) {
    d.text(tr('md05.scroll_hint', '上下拖动阅读'), px + pw / 2, contentBottom + hintH / 2, { size: compact ? 18 : 19, color: C.muted, align: 'center', maxWidth: contentW });
    vScrollbar(d, { x: contentRect.x + contentRect.w - 12, y: contentRect.y + 2, w: 20, h: contentRect.h - 4 }, contentH, off);
  }
  drawButton(d, 'modal_confirm', { x: px + 60, y: btnY, w: pw - 120, h: btnH }, tr('md05.confirm', '我已阅读'), () => { app.closeModal(); app.audio.emit('UI_CONFIRM'); }, { variant: 'primary', fontSize: compact ? 27 : 29, disabled: now - (spec.openedAt ?? 0) < 180 });
}
function renderMd06(app: any, d: Draw, variant: string, data: any, ready: boolean): void {
  const title = data.title || (variant === 'new_content' ? tr('md06.new_title', '发现新内容') : tr('md06.title', '提示')); const body = data.body || data.message || (variant === 'new_content' ? tr('md06.new_body', '本局解锁了新的内容，可前往成就、图鉴或成长页面查看。') : tr('md06.body', '详情请查看相关页面。'));
  const requestedIcon = typeof data.iconQueryId === 'string' ? data.iconQueryId.trim() : ''; const iconQueryId = requestedIcon ? genericIconQuery(requestedIcon) : null;
  const f = darkFrame(app, d, title, String(body), { scrollId: 'modal_md06_' + (variant || 'default') + '_body', iconQueryId, iconFallback: 'star' }); singleButton(app, d, f, ready, tr('md06.ok', '知道了'), () => app.closeModal());
}
function renderMd07(app: any, d: Draw, spec: any, variant: string, data: any, ready: boolean, now: number): void {
  const isSave = variant === 'save_failed'; const busy = Boolean(app._md07Busy);
  let title = tr('md07.title', '发生错误'); let body = String(data.message || app._md07Message || ''); let confirmLabel = tr('md07.retry', '重试'); let cancelLabel = tr('md07.cancel', '取消');
  if (isSave) { title = tr('md07.save_title', '保存失败'); body = body || String(app.backend.getSaveStatus().failure?.message || '') || tr('md07.save_body', '仍无法保存，本次进度可能未保存。'); cancelLabel = tr('md07.save_continue', '继续'); confirmLabel = busy ? tr('md07.saving', '正在重试保存…') : tr('md07.save_retry', '重试保存'); }
  else if (variant === 'load_failed' || variant === 'profile_unreadable') { title = variant === 'profile_unreadable' ? tr('md07.unreadable_title', '存档读取失败') : tr('md07.load_title', '载入失败'); body = body || tr('md07.load_body', '无法读取本机存档或载入关卡数据，请重试。'); cancelLabel = tr('md07.back', '返回'); confirmLabel = busy ? tr('md07.retrying', '正在重试…') : tr('md07.retry', '重试'); }
  else if (variant === 'login_failed') { title = tr('md07.login_title', '登录失败'); body = body || tr('md07.login_body', '未能完成平台登录（当前开发版本未接入真实平台账号）。'); cancelLabel = tr('md07.cancel', '取消'); confirmLabel = tr('md07.retry', '重试'); }
  else if (variant === 'reward_failed') { title = tr('md07.reward_title', '奖励发放失败'); body = body || tr('md07.reward_body', '奖励未能保存发放，请重试；不会重复扣款或重复发放。'); cancelLabel = tr('md07.cancel', '取消'); confirmLabel = busy ? tr('md07.retrying', '正在重试…') : tr('md07.retry', '重试'); }
  else if (variant === 'content_unavailable') { title = tr('md07.content_title', '内容暂不可用'); body = body || tr('md07.content_body', '部分配置或资源暂时不可用，已使用安全兜底显示。'); cancelLabel = tr('md07.cancel', '取消'); confirmLabel = tr('md07.retry', '重试'); }
  else { body = body || tr('md07.generic_body', '操作未能完成，请重试。'); }
  const f = darkFrame(app, d, title, body, Object.assign({ scrollId: 'modal_md07_' + (variant || 'default') + '_body' }, isSave ? { accent: '#C66B5A' } : {}));
  const cancel = () => {
    if (nowMs() - (spec.openedAt ?? 0) < 180 || busy) return;
    if (isSave) { try { app.backend.dismissSaveFailure?.(); } catch { /* */ } app._md07Message = ''; app.closeModal(); app.audio.emit('UI_CANCEL'); return; }
    if (variant === 'load_failed' && data && data.retryLoad) { app.closeModal(); app.loading = null; return; }
    app.closeModal(); app.audio.emit('UI_CANCEL');
  };
  const confirm = () => {
    if (nowMs() - (spec.openedAt ?? 0) < 180 || busy) return;
    if (isSave) {
      if (app._md07Busy) return; app._md07Busy = true; app._md07Message = '';
      Promise.resolve(app.backend.retrySave()).then((res: any) => { app._md07Busy = false; if (res && res.ok) { app.closeModal(); app.toastShow(tr('md07.save_ok', '已保存')); app.audio.emit('UI_CONFIRM'); } else { const failure = app.backend.getSaveStatus?.().failure; app._md07Message = (failure && failure.message) || String(res && res.message) || '仍无法保存，本次进度可能未保存。'; } }).catch((e: any) => { app._md07Busy = false; app._md07Message = '仍无法保存，本次进度可能未保存。' + (e instanceof Error ? ' ' + e.message : ''); }); return;
    }
    if (variant === 'load_failed' || variant === 'profile_unreadable') {
      if (app._md07Busy) return; app._md07Busy = true; app._md07Message = '';
      Promise.resolve(app.backend.retryLoad?.()).then(() => { app._md07Busy = false; const phase = app.backend.getPhase?.(); if (phase === 'ready' || phase === 'onboarding') { app.closeModal(); if (app.loading) { app.loading.error = null; app.loading.prepared = false; app.loading.startedAt = now; app._loadErrorShown = false; } else if (app.router.top?.ui === 'UI01' || app.router.top?.ui === 'UI12') { app.router.reset([{ ui: 'UI03' }]); app.afterRouteChange(); } } else { app._md07Message = app.backend.getLoadError?.() || '仍无法读取本机存档，请重试。'; } }).catch((e: any) => { app._md07Busy = false; app._md07Message = '载入失败：' + (e instanceof Error ? e.message : String(e)); }); return;
    }
    if (variant === 'login_failed') { app._md07Message = tr('md07.login_mock', '当前开发版本仅提供离线本地档案，未接入真实平台登录（Q-08 未决）。'); app.audio.emit('UI_ERROR'); return; }
    if (app.loading) { app.loading.error = null; app.loading.prepared = false; app.loading.startedAt = now; app._loadErrorShown = false; app.closeModal(); return; }
    app.closeModal(); app.toastShow(tr('md07.retry_requested', '已请求重试，请留意后续结果'));
  };
  twoButtons(app, d, f, ready && !busy, cancelLabel, confirmLabel, cancel, confirm, isSave ? 'primary' : 'primary');
}
function renderMd08(app: any, d: Draw, data: any, ready: boolean): void {
  const aid = String(data.achievementId ?? ''); const nm = achievementName(aid); const title = data.titleName || (aid ? achievementTitle(aid) : tr('md08.title', '成就称号'));
  const body = tr('md08.body_a', '将「') + title + tr('md08.body_b', '」装备为当前称号？称号来自已解锁成就：') + nm + tr('md08.body_c', '。可随时在成就页更换。');
  const f = darkFrame(app, d, tr('md08.title', '更换称号'), body, { scrollId: 'modal_md08_' + (aid || 'title') + '_body', iconQueryId: achievementIconQuery(aid), iconFallback: 'star' });
  const cancel = () => { app.closeModal(); app.audio.emit('UI_CANCEL'); };
  const confirm = () => {
    if (nowMs() - (app.modal?.openedAt ?? 0) < 180) return; const s = app.snapshot; if (!aid || !s.achievements?.[aid]) { app.closeModal(); app.toastShow(tr('md08.invalid', '该称号尚未解锁')); return; }
    const res = app.backend.submit([{ type: 'EQUIP_TITLE', titleId: aid }]); if (!res.ok) { app.toastShow(res.message || '装备称号失败'); app.audio.emit('UI_ERROR'); return; }
    app.closeModal(); app.toastShow(tr('md08.success', '已装备称号：') + title); app.audio.emit('UI_ACHIEVEMENT');
  };
  twoButtons(app, d, f, ready, tr('md08.cancel', '取消'), tr('md08.confirm', '确认装备'), cancel, confirm, 'primary');
}

// ---------- MD09 ad reward flow ----------
function adKindName(kind: string): string { return hasAdName(kind) ? adName(kind) : displayTerm('adGeneric'); }
function renderMd09(app: any, d: Draw, spec: any, now: number): void {
  const f = app.adFlow; const kind = String(f?.kind ?? spec?.data?.adKind ?? 'AD04'); const targetId = f?.targetId ?? spec?.data?.targetId ?? null; const targetLabel = String(f?.targetLabel ?? spec?.data?.targetLabel ?? ''); const targetName = targetLabel || (kind === 'AD02' && targetId ? weaponNameForHero(String(targetId), app.runHeroId) : kind === 'AD03' && targetId ? heroName(String(targetId)) : '');
  const pw = 600; const px = Math.round((UI.width - pw) / 2); const innerW = pw - 72; const state = f?.state ?? 'confirm';
  // dynamic body
  let title = ''; let body = '';
  if (state === 'confirm') {
    title = kind === 'AD01' ? tr('ad.confirm_title_01', '观看广告复活？') : kind === 'AD02' ? tr('ad.confirm_title_02', '观看广告解锁武器？') : kind === 'AD03' ? tr('ad.confirm_title_03', '观看广告解锁英雄？') : tr('ad.confirm_title_04', '观看广告领取金币？');
    if (kind === 'AD01') body = tr('ad.body_01', '完整观看一段激励视频后，可复活并恢复部分生命、获得短暂无敌；每局最多成功 1 次，不重置计时与已用时间，到时限仍会通关。放弃本局则不发放奖励。');
    else if (kind === 'AD02') body = tr('ad.body_02a', '目标：') + targetName + tr('ad.body_02b', '。完整观看后解锁这一把共享基础武器（不附送被动）；若保存失败，只重试保存同一笔奖励，不会重复播放广告。');
    else if (kind === 'AD03') body = tr('ad.body_03a', '目标：') + targetName + tr('ad.body_03b', '。完整观看后提前取得该英雄的雇用资格（雇用仍需金币）；若保存失败，只重试保存同一笔奖励，不会重复播放广告。');
    else { const check = (() => { try { return adEligible(app.snapshot, 'AD04', null, app.todayLocal); } catch { return null; } })(); body = tr('ad.body_04a', '完整观看一段激励视频后可获得额外金币 ') + adRewardGold() + tr('ad.body_04b', '。每日仅成功观看计次，今日剩余 ') + String(check?.remainingToday ?? 0) + tr('ad.body_04c', ' 次；仅在完整观看并保存成功后发放。'); }
  } else if (state === 'loading' || state === 'playing') { title = tr('ad.playing_title', '模拟广告播放中'); body = tr('ad.playing_body', '正在演示激励视频流程：本开发构建不请求真实广告，也不会产生真实收益。完整观看后才会进入奖励保存。'); }
  else if (state === 'saving') { title = tr('ad.saving_title', '正在保存奖励'); body = tr('ad.saving_body', '广告已完成，正在将奖励写入本机档案。只有保存成功后奖励才会生效。'); }
  else if (state === 'success') { title = tr('ad.success_title', '奖励已发放并保存'); body = kind === 'AD01' ? tr('ad.success_01', '复活成功：已恢复生命并继续本局。') : kind === 'AD02' ? tr('ad.success_02a', '已解锁共享武器：') + targetName + tr('ad.success_02b', '。') : kind === 'AD03' ? tr('ad.success_03a', '已取得英雄雇用资格：') + targetName + tr('ad.success_03b', '，可在英雄选择中用金币雇用。') : tr('ad.success_04a', '已获得金币 ') + adRewardGold() + tr('ad.success_04b', '，已计入本机档案。'); }
  else if (state === 'ad-failed') { title = tr('ad.failed_title', '广告未完成'); body = (f?.message || tr('ad.failed_body', '激励视频未完整观看或当前不可用，本次不发放奖励。')) + tr('ad.failed_note', ' 只有主动点击重试才会重新观看新的一次广告；不会自动重播。'); }
  else {
    title = tr('ad.save_failed_title', '奖励保存失败');
    // Present a player-facing reason only: keep the raw backend diagnostic (including any technical stage prefix/code) in diagnostics, strip it from the dialog copy and avoid duplicated warning sentences.
    const cleanReason = String(f?.message ?? '').replace(/\s+/g, ' ').trim().replace(/^stage:\s*/i, '').replace(/[；;]?\s*奖励尚未发放[\s\S]*$/u, '').replace(/[；;，,\s]+$/u, '').trim();
    body = (cleanReason ? cleanReason : tr('ad.save_failed_body', '奖励尚未保存成功，因此尚未发放。')) + tr('ad.save_failed_note', ' 本次不会重复播放广告；重试将只重试保存同一笔奖励。');
  }
  const band = safeBand(); const compact = band.height < 620;
  const statusFlow = state === 'loading' || state === 'playing' || state === 'saving';
  const bodySize = compact ? 24 : 25; const lineH = compact ? 36 : 40;
  const lines = wrapLines(d, body, innerW, bodySize, 400); const linesH = lines.length * lineH;
  const hasKind = hasAdName(kind);
  const header = hasKind
    ? (compact ? { badgeY: 14, badgeH: 36, badgeSize: 19, kindY: 64, kindSize: 20, titleY: 98, titleSize: 32, bodyTop: 134 } : { badgeY: 22, badgeH: 40, badgeSize: 21, kindY: 81, kindSize: 21, titleY: 126, titleSize: 36, bodyTop: 172 })
    : (compact ? { badgeY: 14, badgeH: 36, badgeSize: 19, kindY: 0, kindSize: 20, titleY: 84, titleSize: 32, bodyTop: 122 } : { badgeY: 22, badgeH: 40, badgeSize: 21, kindY: 0, kindSize: 21, titleY: 108, titleSize: 36, bodyTop: 156 });
  const btnH = compact ? 84 : 92; const bottomPad = compact ? 16 : 24; const footerGap = compact ? 16 : 24;
  const hintSize = compact ? 18 : 20; const hintH = compact ? 24 : 28;
  const iconQuery = kind === 'AD01' ? uiIconQuery('ui_revive') : kind === 'AD02' ? weaponIconQuery(targetId ? String(targetId) : '') : kind === 'AD03' ? heroIconQuery(targetId ? String(targetId) : '') : kind === 'AD04' ? uiIconQuery('ui_coin') : null;
  const iconFallback = kind === 'AD04' ? 'coin' : kind === 'AD01' || kind === 'AD03' ? 'heart' : 'star';
  const footerH = statusFlow ? hintH + bottomPad : btnH + bottomPad;
  let exLines: string[] = []; let contentH = linesH;
  if (state === 'confirm') {
    const extra = kind === 'AD01' ? tr('ad.confirm_note_01', '放弃复活将进入失败结算；观看广告为可选，不影响离线可玩内容。') : tr('ad.confirm_note', '确认后开始模拟观看；取消不会请求或消耗任何次数。');
    exLines = wrapLines(d, extra, innerW, compact ? 20 : 21, 600); contentH = linesH + 10 + exLines.length * (compact ? 28 : 30);
  } else if (state === 'success') contentH = linesH + 48;
  else if (statusFlow) contentH = linesH + 118;
  const natural = Math.ceil(header.bodyTop + contentH + footerGap + footerH);
  const ph = Math.max(0, Math.min(natural, Math.floor(band.height)));
  let py = Math.round((UI.height - ph) / 2); py = Math.max(band.top, Math.min(Math.max(band.top, band.bottom - ph), py));
  d.round({ x: px, y: py, w: pw, h: ph }, 24, '#182128'); d.roundOutline({ x: px, y: py, w: pw, h: ph }, 24, state === 'save-failed' || state === 'ad-failed' ? '#C66B5A' : '#B79A6A', 3);
  // honest mock badge always visible
  const badge = tr('ad.mock_badge', '开发模拟广告 · 不连接真实广告平台'); const bw = Math.min(innerW, d.measure(badge, header.badgeSize, 700) + (compact ? 32 : 36));
  d.round({ x: px + 36, y: py + header.badgeY, w: bw, h: header.badgeH }, 12, 'rgba(230,168,69,0.16)'); d.roundOutline({ x: px + 36, y: py + header.badgeY, w: bw, h: header.badgeH }, 12, '#B79256', 1.5);
  d.text(badge, px + 36 + bw / 2, py + header.badgeY + header.badgeH / 2 + 1, { size: header.badgeSize, weight: 700, color: '#FFE08A', align: 'center', baseline: 'middle', maxWidth: bw - 20 });
  if (hasKind) d.text(tr('ad.kind_label', '激励视频奖励 · ') + adKindName(kind), px + pw - 36, py + header.kindY, { size: header.kindSize, weight: 600, color: '#FFE08A', align: 'right', baseline: 'middle', maxWidth: innerW });
  if (iconQuery) {
    const icx = px + 56; const icy = py + header.titleY; const isz = compact ? 50 : 56; const bg = isz + 8;
    d.round({ x: icx - bg / 2, y: icy - bg / 2, w: bg, h: bg }, 16, 'rgba(230,168,69,0.14)');
    d.roundOutline({ x: icx - bg / 2, y: icy - bg / 2, w: bg, h: bg }, 16, '#8A6A3E', 2);
    if (!drawAppIcon(app, d, iconQuery, icx, icy, isz)) drawGlyph(d, iconFallback, icx, icy, isz * 0.68, kind === 'AD04' ? C.warm : '#FFF3D6');
    d.text(title, px + 100, py + header.titleY, { size: header.titleSize, weight: 700, color: '#FFF3D6', align: 'left', baseline: 'middle', maxWidth: innerW - 64 });
  } else {
    d.text(title, UI.width / 2, py + header.titleY, { size: header.titleSize, weight: 700, color: '#FFF3D6', align: 'center', baseline: 'middle', maxWidth: innerW });
  }
  const footerTop = py + ph - footerH; const contentTop = py + header.bodyTop;
  const contentRect = { x: px + 20, y: contentTop, w: pw - 40, h: Math.max(1, footerTop - footerGap - contentTop) };
  const scrollId = 'modal_md09_' + state + '_body'; const scrollable = contentH > contentRect.h + 0.5;
  let off = 0; if (scrollable) { off = scrollOffsetFor(app, scrollId, contentH - contentRect.h); d.scrollArea(scrollId, contentRect, contentH); }
  const exSize = compact ? 20 : 21; const exH = compact ? 28 : 30;
  const paint = (): void => {
    const top = contentRect.y - off;
    for (let i = 0; i < lines.length; i++) {
      const y = top + i * lineH + lineH / 2;
      if (scrollable && (y + lineH / 2 < contentRect.y - 1 || y - lineH / 2 > contentRect.y + contentRect.h + 1)) continue;
      d.text(lines[i]!, px + 36, y, { size: bodySize, color: '#E3DDD0', maxWidth: innerW });
    }
    if (state === 'confirm') {
      let ey = top + linesH + 10;
      for (const ln of exLines) {
        if (!scrollable || (ey + exH > contentRect.y && ey < contentRect.y + contentRect.h)) d.text(ln, px + 36, ey + exH / 2, { size: exSize, weight: 600, color: '#FFE08A', maxWidth: innerW });
        ey += exH;
      }
    } else if (state === 'success') {
      const cy = top + linesH + 26; drawGlyph(d, 'check', px + 62, cy, 30, '#A6E2C4');
      d.text(tr('ad.success_note', '已完成并持久化保存（开发模拟）'), px + 90, cy, { size: 23, weight: 600, color: '#A6E2C4', baseline: 'middle', maxWidth: innerW - 54 });
    } else if (statusFlow) {
      drawSpinner(d, UI.width / 2, top + linesH + 38, 26, '#FFE08A');
      d.text(state === 'loading' ? tr('ad.state_loading', '准备模拟广告…') : state === 'playing' ? tr('ad.state_playing', '正在模拟完整观看…') : tr('ad.state_saving', '正在保存奖励，请稍候…'), UI.width / 2, top + linesH + 92, { size: compact ? 22 : 24, weight: 600, color: '#FFE08A', align: 'center', maxWidth: innerW });
    }
  };
  if (scrollable) { d.withClip(contentRect, paint); vScrollbar(d, contentRect, contentH, off); } else paint();
  if (statusFlow) {
    d.text(tr('ad.state_no_close', '处理中请勿关闭或离开，否则本次奖励不会发放'), px + pw / 2, py + ph - bottomPad - hintH / 2, { size: hintSize, color: C.muted, align: 'center', maxWidth: innerW });
  } else {
    const btnY = py + ph - bottomPad - btnH;
    if (state === 'confirm') {
      drawButton(d, 'modal_cancel', { x: px + 28, y: btnY, w: 240, h: btnH }, tr('ad.cancel', '取消'), () => { app.closeModal(); app.audio.emit('UI_CANCEL'); }, { variant: 'secondary', fontSize: compact ? 26 : 27 });
      drawButton(d, 'modal_confirm', { x: px + pw - 28 - 240, y: btnY, w: 240, h: btnH }, tr('ad.confirm_watch', '确认观看'), () => { if (app._adConfirmBusy) return; app._adConfirmBusy = true; Promise.resolve(confirmAdFlowRuntime(app)).finally(() => { app._adConfirmBusy = false; }); }, { variant: 'primary', fontSize: compact ? 26 : 27, disabled: !f || Boolean(app._adConfirmBusy) });
    } else if (state === 'success') {
      drawButton(d, 'modal_confirm', { x: px + 80, y: btnY, w: pw - 160, h: btnH }, tr('ad.continue', '继续'), () => { app.closeModal(); app.audio.emit('UI_CONFIRM'); }, { variant: 'primary', fontSize: compact ? 27 : 29 });
    } else {
      const isAdFail = state === 'ad-failed';
      drawButton(d, 'modal_cancel', { x: px + 28, y: btnY, w: 240, h: btnH }, tr('ad.give_up', isAdFail ? '放弃本次奖励' : '放弃奖励'), () => { app.closeModal(); app.audio.emit('UI_CANCEL'); app.toastShow(isAdFail ? '已放弃本次广告奖励' : '已放弃奖励，未发放任何奖励'); }, { variant: 'secondary', fontSize: isAdFail ? (compact ? 23 : 24) : (compact ? 24 : 25) });
      drawButton(d, 'modal_confirm', { x: px + pw - 28 - 240, y: btnY, w: 240, h: btnH }, isAdFail ? tr('ad.retry_watch', '重试观看') : tr('ad.save_retry', '重试保存'), () => { if (app._adConfirmBusy) return; app._adConfirmBusy = true; try { if (isAdFail) retryAdPlayRuntime(app); else void retryAdSaveRuntime(app); } finally { app._adConfirmBusy = false; } }, { variant: 'primary', fontSize: compact ? 25 : 26 });
    }
  }
  void now;
}

// ---------- AD01 death offer overlay (in-run, UI13 only) ----------
export function renderDeathOffer(app: any, d: Draw, now: number): void {
  const s = app.snap; if (!s) return; d.scrim(0.60);
  const pw = 600; const px = Math.round((UI.width - pw) / 2); const innerW = pw - 72; const available = Boolean(s.adReviveAvailable) && app.devMock;
  const title = tr('death.title', '复活机会');
  const caption = tr('death.caption', '每局最多成功 1 次 · 不重置计时与进度');
  const body = tr('death.body', '你已倒下，但还来得及再守一次夜。观看一段激励视频即可复活：恢复部分生命并获得短暂无敌，立即继续本局。');
  const stText = available ? (app.devMock ? tr('death.available_mock', '可观看 · 开发模拟广告，不会请求真实广告') : tr('death.available', '可观看激励视频复活')) : app.devMock ? tr('death.unavailable', '当前不可用（已达次数或状态不满足），可放弃本局继续结算') : tr('death.unavailable_ad', '激励视频暂不可用（未接入平台广告能力），可放弃本局继续结算');
  const footnote = tr('death.footnote', '广告复活完全可选；不观看也能继续离线游玩其他内容');
  const band = safeBand(); const compact = band.height < 620;
  const topPad = compact ? 18 : 32; const em = compact ? 64 : 84; const emPad = compact ? 10 : 18;
  const titleRow = compact ? 38 : 46; const titleGap = compact ? 4 : 8; const titleSize = compact ? 32 : 36; const titleText = compact ? 36 : 46;
  const capSize = compact ? 20 : 22; const capLine = compact ? 24 : 26; const capGap = compact ? 8 : 12;
  const bodySize = compact ? 23 : 25; const bodyLine = compact ? 33 : 40; const bodyGap = compact ? 8 : 10;
  const stSize = compact ? 19 : 21; const stLine = compact ? 25 : 30; const textToBtn = compact ? 10 : 14;
  const btnH = compact ? 80 : 96; const btnFootGap = compact ? 12 : 16;
  const footSize = compact ? 18 : 20; const footLine = compact ? 23 : 26; const bottomPad = compact ? 16 : 28;
  // Measure every text block first so the panel height follows the real wrapped line counts.
  const capLines = wrapLines(d, caption, innerW, capSize, 600);
  const bodyLines = wrapLines(d, body, innerW, bodySize, 400);
  const stLines = wrapLines(d, stText, innerW, stSize, 600);
  const footLines = wrapLines(d, footnote, innerW, footSize, 400);
  const capH = capLines.length * capLine; const bodyH = bodyLines.length * bodyLine; const stH = stLines.length * stLine;
  const textContentH = capH + capGap + bodyH + bodyGap + stH;
  const emblemTop = topPad; const titleTop = emblemTop + em + emPad; const contentTopRel = titleTop + titleRow + titleGap;
  const footH = footLines.length * footLine;
  const natural = Math.ceil(contentTopRel + textContentH + textToBtn + btnH + btnFootGap + footH + bottomPad);
  const ph = Math.max(0, Math.min(natural, Math.floor(band.height)));
  let py = Math.round((UI.height - ph) / 2); py = Math.max(band.top, Math.min(Math.max(band.top, band.bottom - ph), py));
  d.round({ x: px, y: py, w: pw, h: ph }, 26, '#F4EAD8'); d.roundOutline({ x: px, y: py, w: pw, h: ph }, 26, '#B79A6A', 3);
  // emblem + fixed title (kept visible even when long copy scrolls)
  d.round({ x: UI.width / 2 - em / 2, y: py + emblemTop, w: em, h: em }, compact ? 18 : 24, '#F3DDD6'); d.roundOutline({ x: UI.width / 2 - em / 2, y: py + emblemTop, w: em, h: em }, compact ? 18 : 24, '#B94B3A', 2);
  if (!drawAppIcon(app, d, uiIconQuery('ui_revive'), UI.width / 2, py + emblemTop + em / 2, em * 0.62)) drawGlyph(d, 'heart', UI.width / 2, py + emblemTop + em / 2, titleText, '#B94B3A');
  d.text(title, UI.width / 2, py + titleTop + titleRow / 2, { size: titleSize, weight: 700, color: '#2A2014', align: 'center', baseline: 'middle', maxWidth: innerW });
  const footTop = py + ph - bottomPad - footH; const btnY = footTop - btnFootGap - btnH;
  const scrollTop = py + contentTopRel; const scrollBottom = btnY - textToBtn; const viewH = Math.max(0, scrollBottom - scrollTop);
  const scrollable = textContentH > viewH + 0.5 && viewH > 0;
  const scrollId = 'death_offer_body';
  let off = 0; if (scrollable) { off = scrollOffsetFor(app, scrollId, textContentH - viewH); d.scrollArea(scrollId, { x: px + 20, y: scrollTop, w: pw - 40, h: viewH }, textContentH); }
  const paint = (): void => {
    const base = scrollTop - off;
    for (let i = 0; i < capLines.length; i++) {
      const y = base + i * capLine + capLine / 2;
      if (scrollable && (y + capLine / 2 < scrollTop || y - capLine / 2 > scrollTop + viewH)) continue;
      d.text(capLines[i]!, UI.width / 2, y, { size: capSize, weight: 600, color: '#8A5A2B', align: 'center', baseline: 'middle', maxWidth: innerW });
    }
    const bodyTop = base + capH + capGap;
    for (let i = 0; i < bodyLines.length; i++) {
      const y = bodyTop + i * bodyLine + bodyLine / 2;
      if (scrollable && (y + bodyLine / 2 < scrollTop || y - bodyLine / 2 > scrollTop + viewH)) continue;
      d.text(bodyLines[i]!, px + 36, y, { size: bodySize, color: '#3A2E22', baseline: 'middle', maxWidth: innerW });
    }
    const stTop = bodyTop + bodyH + bodyGap;
    for (let i = 0; i < stLines.length; i++) {
      const y = stTop + i * stLine + stLine / 2;
      if (scrollable && (y + stLine / 2 < scrollTop || y - stLine / 2 > scrollTop + viewH)) continue;
      d.text(stLines[i]!, px + 36, y, { size: stSize, weight: 600, color: available ? '#396044' : '#8F2F21', baseline: 'middle', maxWidth: innerW });
    }
  };
  if (scrollable) { const clip = { x: px + 20, y: scrollTop, w: pw - 40, h: viewH }; d.withClip(clip, paint); vScrollbar(d, clip, textContentH, off, '#B79A6A', 'rgba(35,25,15,0.14)'); } else paint();
  drawButton(d, 'death_give_up', { x: px + 28, y: btnY, w: 256, h: btnH }, tr('death.give_up', '放弃本局'), () => { if (app._deathBusy) return; app._deathBusy = true; try { app.sim.giveUpDeathOffer(); app.deathOfferVisible = false; app.refreshRun(); } catch (e: any) { app.toastShow('结算失败：' + (e instanceof Error ? e.message : String(e))); } finally { app._deathBusy = false; } }, { variant: 'lightDanger', fontSize: 28 });
  drawButton(d, 'death_ad_revive', { x: px + pw - 28 - 256, y: btnY, w: 256, h: btnH }, available ? tr('death.watch_ad', '看广告复活') : tr('death.unavailable_btn', '暂不可用'), () => { if (!available) return; app.openAdFlow('AD01', app.runId, tr('death.title', '复活机会')); }, { variant: 'primary', fontSize: 28, disabled: !available });
  footLines.forEach((ln, i) => { d.text(ln, UI.width / 2, footTop + i * footLine + footLine / 2, { size: footSize, color: '#8B7B66', align: 'center', baseline: 'middle', maxWidth: innerW }); });
  void now;
}
