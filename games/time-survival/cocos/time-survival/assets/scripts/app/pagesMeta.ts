/** UI06 growth, UI07 achievements, UI08 codex, UI09 howto, UI10 settings, UI11 profile, UI18 early unlock. */
import type { Draw } from './draw';
import { drawButton, drawChip, drawGlyph, drawBar, drawHeader, clamp01, inset } from './draw';
import { UI } from '../ui/canvas-kit';
import { tr, fmtClock, fmtInt, fmtDate, categoryLabel, heroName, stageName, upgradeName, achievementName, achievementTitle, passiveName, descriptionFor, upgradeEffectText, itemName, weaponName } from './i18n';
import * as vm from './viewModels';
import { GAME_DATA } from '../data/gameData';
import { getGroupLabel } from '../data/names';
import { pageBackground, panel } from './pagesHome';
import { HOWTO_GROUPS } from './pagesTypes';
import { adEligible } from './policy';
import { drawAppSprite, heroIconQuery, uiIconQuery, weaponIconQuery } from './runtimeIcons';
const C = UI.colors;
/** Fit a real 16x16 runtime tile into an existing UI image box using the approved UI slot sizes. */
function previewSpriteSize(box: number): number {
  for (const size of [160, 112, 96, 80, 64, 56, 48, 40, 36, 32, 24]) if (size <= box) return size;
  return 24;
}
function subHeader(app: any, d: Draw, titleKey: string, fallback: string, right?: { label: string; id: string; act: () => void }): void {
  drawHeader(d, tr(titleKey, fallback), () => app.pop());
  if (right) drawButton(d, right.id, { x: 520, y: UI.safeTop + 8, w: 168, h: 88 }, right.label, right.act, { variant: 'secondary', fontSize: 25 });
}
function scrollList(app: any, id: string, rect: any, contentH: number): number {
  const off = Math.max(0, Math.min(Math.max(0, contentH - rect.h), app.scrollOffsets[id] ?? 0));
  app.scrollOffsets[id] = off; dScroll(app, id, rect, contentH); return off;
}
function dScroll(app: any, id: string, rect: any, contentH: number): void { app.draw.scrollArea(id, rect, contentH); }
function sectionCard(d: Draw, r: any, title: string, lines: string[], opts: { id?: string; onUp?: () => void; selected?: boolean; tone?: string } = {}): void {
  if (opts.id && opts.onUp) d.region(opts.id, r, opts.onUp);
  d.roundBoth(r, 20, 'rgba(24,33,41,0.95)', opts.selected ? C.warm : '#3D4C56', opts.selected ? 4 : 2);
  d.text(title, r.x + 24, r.y + 38, { size: 28, weight: 700, color: opts.tone ?? C.text, maxWidth: r.w - 48 });
  let y = r.y + 74; for (const line of lines) y += d.wrapped(line, r.x + 24, y, r.w - 48, 24, 34, C.sub, 400, 6);
}

// ---------- UI06 growth ----------
export function renderGrowth(app: any, d: Draw, now: number): void {
  const TOP = UI.safeTop, BOTTOM = UI.height - UI.safeBottom;
  pageBackground(d); const snap = app.snapshot; const cards = vm.buildUpgradeCards(snap);
  drawHeader(d, tr('growth.title', '成长（永久强化）'), () => app.pop());
  // gold capsule top right
  const gc = { x: 560, y: TOP + 20, w: 128, h: 64 }; d.round(gc, 32, 'rgba(28,38,46,0.95)'); d.roundOutline(gc, 32, '#8A6A3E', 2); if (!drawAppSprite(app, d, uiIconQuery('coin'), gc.x + 30, gc.y + 32, 32)) drawGlyph(d, 'coin', gc.x + 28, gc.y + 32, 28, C.warm); d.text(fmtInt(snap.gold), gc.x + 48, gc.y + 33, { size: 24, weight: 700, color: '#FFE08A', baseline: 'middle', maxWidth: 74 });
  d.text(tr('growth.info', '强化在下一局生效 · 全额退款 · 可逐项关闭'), 32, TOP + 148, { size: 24, color: C.sub, maxWidth: 656 });
  // Reserve a dedicated 52px footer band below the scroll viewport so the note never covers cards.
  const listTop = TOP + 336; const viewBottom = BOTTOM - 52;
  const contentH = 136 + 16 + cards.reduce((s: number, c: any) => s + (c.hasTiers ? 416 : 292) + 16, 0);
  const listRect = { x: 32, y: listTop, w: 656, h: Math.max(0, viewBottom - listTop) };
  const scroll = Math.max(0, Math.min(Math.max(0, contentH - listRect.h), app.scrollOffsets['UI06_list'] ?? 0)); app.scrollOffsets['UI06_list'] = scroll;
  d.scrollArea('UI06_list', listRect, contentH);
  // AD04 card is fixed above the list per docs
  const ad = { x: 32, y: TOP + 184, w: 656, h: 136 }; d.roundBoth(ad, 20, 'rgba(34,40,30,0.96)', '#8A6A3E', 2);
  d.text(tr('growth.ad_title', '看广告得金币'), ad.x + 24, ad.y + 38, { size: 28, weight: 700, color: '#FFE08A' });
  const remaining = vm.ad04RemainingToday(snap, app.todayLocal, 5); const adOk = remaining > 0 && app.devMock;
  d.text(app.devMock ? tr('growth.ad_sub', '每日上限 5 次 · 今日剩余 ') + remaining + tr('growth.ad_sub_unit', ' 次') : tr('growth.ad_unavailable', '激励视频暂不可用'), ad.x + 24, ad.y + 74, { size: 23, color: C.sub, maxWidth: 400 });
  d.text(tr('growth.ad_note', '每日 00:00 重置 · 仅成功计次 · 开发模拟'), ad.x + 24, ad.y + 108, { size: 20, color: C.muted, maxWidth: 410 });
  drawButton(d, 'ui06_ad04', { x: ad.x + 432, y: ad.y + 24, w: 200, h: 88 }, remaining <= 0 ? tr('growth.ad_done', '今日已领完') : !app.devMock ? tr('growth.ad_disabled', '暂不可用') : tr('growth.ad_button', '看广告'), () => app.openAdFlow('AD04', null, tr('growth.ad_title', '看广告得金币')), { variant: 'primary', fontSize: 26, disabled: !adOk });
  if (app.devMock) d.text(tr('growth.ad_mock', '开发模拟广告'), ad.x + 532, ad.y + 122, { size: 17, color: C.warning, align: 'center' });
  d.withClip(listRect, () => {
    let y = listTop - scroll;
    for (const c of cards) {
      const h = c.hasTiers ? 416 : 292; const r = { x: 32, y, w: 656, h }; const cfg = app.upgradeCfg(c.id); const state = snap.upgrades?.[c.id];
      if (y < viewBottom && y + h > listTop) {
        d.roundBoth(r, 20, 'rgba(24,33,41,0.96)', c.maxed ? '#6D5A38' : '#3D4C56', 2);
        // icon tile
        d.round({ x: r.x + 20, y: r.y + 20, w: 80, h: 80 }, 16, '#2B2318'); d.roundOutline({ x: r.x + 20, y: r.y + 20, w: 80, h: 80 }, 16, '#B18A4F', 2);
        if (!drawAppSprite(app, d, c.iconQueryId, r.x + 60, r.y + 60, 80)) d.text(String(c.name || '·').slice(0, 1), r.x + 60, r.y + 60, { size: 32, weight: 700, color: C.warm, align: 'center', baseline: 'middle' });
        d.text(c.name, r.x + 120, r.y + 42, { size: 30, weight: 700, color: C.text, maxWidth: 330, baseline: 'middle' });
        d.text(c.level > 0 ? tr('growth.level', '等级 ') + c.level + '/' + c.maxLevel : tr('growth.unowned', '未购买'), r.x + 120, r.y + 78, { size: 23, color: c.level > 0 ? C.warm : C.muted, baseline: 'middle' });
        if (!c.hasTiers) {
          const tg = { x: r.x + 492, y: r.y + 16, w: 144, h: 88 };
          if (c.level > 0) {
            const on = state?.enabled !== false;
            d.region('ui06_toggle_' + c.id, tg, () => app.requestUpgradeToggle(c.id));
            d.round({ x: tg.x, y: tg.y + 22, w: 144, h: 44 }, 22, on ? 'rgba(111,168,138,0.25)' : 'rgba(255,255,255,0.08)'); d.roundOutline({ x: tg.x, y: tg.y + 22, w: 144, h: 44 }, 22, on ? '#6FA88A' : '#5D6A72', 2);
            d.text(on ? tr('growth.enabled', '已启用 ✓') : tr('growth.disabled', '已关闭 ✕'), tg.x + 72, tg.y + 44, { size: 22, weight: 700, color: on ? '#A6E2C4' : C.muted, align: 'center', baseline: 'middle' });
          } else { d.round({ x: tg.x, y: tg.y + 22, w: 144, h: 44 }, 22, 'rgba(255,255,255,0.05)'); d.text(tr('growth.unowned', '未购买'), tg.x + 72, tg.y + 44, { size: 22, color: C.muted, align: 'center', baseline: 'middle' }); }
        }
        // effect box
        const effectText = c.level === 0 ? tr('growth.current_none', '当前 无') + ' → ' + tr('growth.next', '下一级 ') + c.nextEffect : c.maxed ? tr('growth.max_effect', '已满级：') + c.maxLevel : tr('growth.current', '当前 ') + c.effect + ' → ' + tr('growth.next', '下一级 ') + c.nextEffect;
        d.wrapped(effectText, r.x + 20, r.y + 114, 616, 24, 32, C.text, 500, 2);
        const priceLine = c.maxed ? tr('growth.no_more_cost', '不再产生费用') : tr('growth.next_cost', '下一级 ') + fmtInt(c.nextCost ?? 0) + tr('growth.gold_unit', ' 金币') + (c.level > 0 && c.shortfall > 0 ? ' · ' + tr('growth.shortfall', '金币不足，还差 ') + fmtInt(c.shortfall ?? 0) : c.level === 0 && c.shortfall > 0 ? ' · ' + tr('growth.shortfall', '金币不足，还差 ') + fmtInt(c.shortfall ?? 0) : '');
        d.text(priceLine, r.x + 20, r.y + 166, { size: 22, color: c.shortfall > 0 && !c.maxed ? '#E8A19A' : C.sub, baseline: 'middle' });
        if (c.hasTiers) {
          const tiers: any[] = c.tiers ?? [];
          tiers.forEach((t: any, ti: number) => {
            const x = r.x + 20 + ti * 126; const tr2 = { x, y: r.y + 180, w: 112, h: 88 };
            d.round({ x, y: tr2.y, w: 112, h: 88 }, 14, t.bought ? (t.active ? 'rgba(64,104,88,0.55)' : 'rgba(255,255,255,0.06)') : 'rgba(255,255,255,0.035)'); d.roundOutline({ x, y: tr2.y, w: 112, h: 88 }, 14, t.bought ? (t.active ? '#6FA88A' : '#58646C') : '#344049', 2);
            d.text(tr('growth.tier', '第 ') + (ti + 1) + tr('growth.tier_unit', ' 级'), x + 56, tr2.y + 28, { size: 22, weight: 700, color: t.bought ? C.text : C.muted, align: 'center', baseline: 'middle' });
            d.text(t.bought ? (t.active ? tr('growth.tier_on', '✓ 开') : tr('growth.tier_off', '✕ 关')) : tr('growth.tier_unbought', '未购'), x + 56, tr2.y + 62, { size: 21, color: t.bought ? (t.active ? '#A6E2C4' : C.muted) : C.muted, align: 'center', baseline: 'middle' });
            if (t.bought) d.region('ui06_tier_' + c.id + '_' + (ti + 1), tr2, () => app.requestUpgradeTierToggle(c.id, ti + 1));
          });
          // action row y=292 local
          if (c.level > 0) drawButton(d, 'ui06_refund_' + c.id, { x: r.x + 20, y: r.y + 292, w: 176, h: 88 }, tr('growth.refund', '退款'), () => app.openModal('MD02', 'upgrade_refund', { upgradeId: c.id, cost: 0, title: c.name, body: tr('growth.refund_body', '将退还该强化已支付的全部金币，并清空已购等级。'), confirmLabel: tr('growth.refund_confirm', '确认退款') }), { variant: 'secondary', fontSize: 24 });
          if (c.maxed) drawButton(d, 'ui06_buy_' + c.id, { x: r.x + 212, y: r.y + 292, w: 424, h: 88 }, tr('growth.maxed', '已满级'), undefined, { variant: 'primary', disabled: true, fontSize: 26 }); else drawButton(d, 'ui06_buy_' + c.id, { x: r.x + 212, y: r.y + 292, w: 424, h: 88 }, tr('growth.buy_level', '购买第 ') + (c.level + 1) + tr('growth.buy_level_cost', ' 级 · ') + fmtInt(c.nextCost ?? 0) + tr('growth.gold_unit', ' 金币'), () => app.requestUpgradeBuy(c.id), { variant: 'primary', fontSize: 25 });
        } else {
          const ay = r.y + 200;
          if (c.level > 0) drawButton(d, 'ui06_refund_' + c.id, { x: r.x + 20, y: ay, w: 176, h: 88 }, tr('growth.refund', '退款'), () => app.openModal('MD02', 'upgrade_refund', { upgradeId: c.id, title: c.name, body: tr('growth.refund_body', '将退还该强化已支付的全部金币，并清空已购等级。'), confirmLabel: tr('growth.refund_confirm', '确认退款') }), { variant: 'secondary', fontSize: 24 });
          if (c.maxed) drawButton(d, 'ui06_buy_' + c.id, { x: r.x + 212, y: ay, w: 424, h: 88 }, tr('growth.maxed', '已满级'), undefined, { variant: 'primary', disabled: true, fontSize: 26 });
          else if (c.level === 0) drawButton(d, 'ui06_buy_' + c.id, { x: r.x + 20, y: ay, w: 616, h: 88 }, tr('growth.buy_level', '购买第 ') + (c.level + 1) + tr('growth.buy_level_cost', ' 级 · ') + fmtInt(c.nextCost ?? 0) + tr('growth.gold_unit', ' 金币'), () => app.requestUpgradeBuy(c.id), { variant: 'primary', fontSize: 26 });
          else drawButton(d, 'ui06_buy_' + c.id, { x: r.x + 212, y: ay, w: 424, h: 88 }, tr('growth.buy_level', '购买第 ') + (c.level + 1) + tr('growth.buy_level_cost', ' 级 · ') + fmtInt(c.nextCost ?? 0) + tr('growth.gold_unit', ' 金币'), () => app.requestUpgradeBuy(c.id), { variant: 'primary', fontSize: 25 });
        }
      }
      y += h + 16;
    }
  });
  d.text(tr('growth.footer', '永久强化只在本机档案生效；开发版本金币与进度均为本地模拟'), 360, BOTTOM - 24, { size: 19, color: C.muted, align: 'center', maxWidth: 656 });
}

// ---------- UI07 achievements ----------
const ACH_CATS = ['start','challenge','build','exploration','completion'];
const ACH_CAT_ICON: Record<string,string> = { start: 'star', challenge: 'danger', build: 'gear', exploration: 'help', completion: 'check' };
export function renderAchievements(app: any, d: Draw, now: number): void {
  const TOP = UI.safeTop, BOTTOM = UI.height - UI.safeBottom;
  pageBackground(d); const snap = app.snapshot; const all = vm.buildAchievementCards(snap);
  drawHeader(d, tr('achievements.title', '成就'), () => app.pop());
  // Header right action (docs/13 UI07): interactive button is registered explicitly below; headers never run navigation callbacks during rendering.
  const codexHit = { x: UI.width - 32 - 128, y: TOP + 8, w: 128, h: 96 };
  d.region('ui07_codex', codexHit, () => app.push({ ui: 'UI08' })); d.round({ x: codexHit.x + 4, y: TOP + 20, w: 116, h: 72 }, 16, '#2A343C'); d.text(tr('achievements.codex', '图鉴'), codexHit.x + 62, TOP + 57, { size: 24, weight: 700, color: C.text, align: 'center', baseline: 'middle' });
  const unlocked = all.filter((a: any) => a.unlocked).length;
  d.text(tr('achievements.total', '已解锁 ') + unlocked + ' / ' + all.length, 32, TOP + 148, { size: 28, weight: 700, color: C.text });
  drawBar(d, { x: 32, y: TOP + 180, w: 656, h: 16 }, unlocked / Math.max(1, all.length), '#E6A845', '#1B252D');
  // category tabs
  const focusId = app.focusAchievementId; const focusCfg = focusId ? all.find((a: any) => a.id === focusId) : null;
  if (focusId && app._focusAppliedFor !== app.router.top?.params?.nonce && !app.achievementCategory) { if (focusCfg) app.achievementCategory = focusCfg.category; }
  if (app._lastFocusId !== focusId) { app._lastFocusId = focusId; if (focusCfg) { app.achievementCategory = focusCfg.category; const idx = all.filter((a: any) => a.category === focusCfg.category).findIndex((a: any) => a.id === focusId); app.scrollOffsets['UI07_list'] = Math.max(0, idx) * 270; app.focusAchievementUntil = now + 3000; } }
  if (!app.achievementCategory) app.achievementCategory = 'start';
  const tabsY = TOP + 236; const tabW = 124, gap = 9, tabH = 104;
  ACH_CATS.forEach((cat, i) => {
    const x = 32 + i * (tabW + gap); const r = { x, y: tabsY, w: tabW, h: tabH }; const sel = app.achievementCategory === cat; const p = vm.achievementProgress(snap, cat);
    d.region('ui07_tab_' + cat, r, () => { app.achievementCategory = cat; app.scrollOffsets['UI07_list'] = 0; app.audio.emit('UI_TAP'); });
    d.round(r, 16, sel ? '#2C3A34' : 'rgba(24,33,41,0.9)'); d.roundOutline(r, 16, sel ? C.warm : '#394852', sel ? 3 : 1.5);
    drawGlyph(d, ACH_CAT_ICON[cat] ?? 'star', x + tabW / 2, tabsY + 30, 26, sel ? C.warm : C.muted);
    d.text(categoryLabel(cat), x + tabW / 2, tabsY + 68, { size: 24, weight: 700, color: sel ? C.text : C.sub, align: 'center', baseline: 'middle' });
    d.text(p.unlocked + '/' + p.total, x + tabW / 2, tabsY + 92, { size: 18, color: sel ? C.warm : C.muted, align: 'center', baseline: 'middle' });
  });
  const listRect = { x: 32, y: TOP + 360, w: 656, h: Math.max(0, BOTTOM - 24 - (TOP + 360)) };
  const list = all.filter((a: any) => a.category === app.achievementCategory);
  // dynamic card heights measured via wrapping approximation
  const cardHeights = list.map((c: any) => 236 + estLines(c.condition, 23, 500) * 30 + estLines(c.reward, 21, 500) * 28);
  const contentH = cardHeights.reduce((s: number, h: number) => s + h + 16, 0) + 8;
  const off = Math.max(0, Math.min(Math.max(0, contentH - listRect.h), app.scrollOffsets['UI07_list'] ?? 0)); app.scrollOffsets['UI07_list'] = off; d.scrollArea('UI07_list', listRect, contentH);
  d.withClip(listRect, () => {
    let y = listRect.y - off;
    list.forEach((c: any, i: number) => {
      const h = cardHeights[i]!; const r = { x: 32, y, w: 656, h };
      if (y < listRect.y + listRect.h && y + h > listRect.y - 8) {
        const focused = app.focusAchievementId === c.id && now < (app.focusAchievementUntil ?? 0);
        d.roundBoth(r, 20, c.unlocked ? 'rgba(30,42,40,0.96)' : 'rgba(24,33,41,0.94)', focused ? C.warm : (c.unlocked ? '#587A6C' : '#394852'), focused ? 4 : 2);
        d.round({ x: r.x + 24, y: r.y + 20, w: 64, h: 64 }, 16, c.unlocked ? 'rgba(230,168,69,0.18)' : 'rgba(255,255,255,0.05)'); if (!(c.iconQueryId && drawAppSprite(app, d, c.iconQueryId, r.x + 56, r.y + 52, 64, { alpha: c.unlocked ? 1 : 0.32 }))) drawGlyph(d, c.unlocked ? (ACH_CAT_ICON[c.category] ?? 'star') : 'lock', r.x + 56, r.y + 52, 28, c.unlocked ? C.warm : C.muted);
        d.text(c.name, r.x + 104, r.y + 38, { size: 30, weight: 700, color: c.unlocked ? C.text : C.muted, maxWidth: 356, baseline: 'middle' });
        const chipLabel = c.unlocked ? tr('achievements.unlocked', '已解锁') : tr('achievements.locked', '未解锁'); d.round({ x: r.x + 508, y: r.y + 18, w: 128, h: 40 }, 20, c.unlocked ? 'rgba(111,168,138,0.24)' : 'rgba(255,255,255,0.06)'); d.text(chipLabel, r.x + 572, r.y + 39, { size: 20, weight: 700, color: c.unlocked ? '#9EDFC0' : C.muted, align: 'center', baseline: 'middle' });
        let cy = r.y + 96;
        if (c.unlocked && c.title) d.text(c.title, r.x + 104, r.y + 72, { size: 22, weight: 700, color: '#FFE08A', baseline: 'middle', maxWidth: 360 });
        cy += d.wrapped(c.condition, r.x + 104, cy, 500, 23, 30, c.unlocked ? C.text : C.sub, 400, 3);
        d.wrapped(c.reward, r.x + 104, cy + 4, 500, 21, 28, C.muted, 400, 2); cy += 8 + estLines(c.reward, 21, 500) * 28;
        if (c.unlocked) {
          const when = snap.achievements?.[c.id]?.unlockedAt; const ts = when ? fmtDate(when) : tr('achievements.unlocked', '已解锁');
          d.text(tr('achievements.unlocked_at', '解锁时间 ') + ts, r.x + 24, r.y + h - 34, { size: 20, color: C.muted, baseline: 'middle' });
          if (c.equipped) { d.round({ x: r.x + 412, y: r.y + h - 72, w: 208, h: 56 }, 16, 'rgba(230,168,69,0.16)'); d.text(tr('achievements.equipped', '使用中'), r.x + 516, r.y + h - 44, { size: 23, weight: 700, color: C.warm, align: 'center', baseline: 'middle' }); }
          else if (c.canEquip) drawButton(d, 'ui07_equip_' + c.id, { x: r.x + 424, y: r.y + h - 88, w: 208, h: 72 }, tr('achievements.equip', '装备称号'), () => app.openModal('MD08', 'equip_title', { achievementId: c.id, titleName: c.title || achievementName(c.id) }), { variant: 'secondary', fontSize: 24 });
        } else d.text(tr('achievements.progress', '进度：') + c.progress, r.x + 24, r.y + h - 34, { size: 20, color: C.muted, baseline: 'middle', maxWidth: 400 });
      }
      y += h + 16;
    });
  });
}
function estLines(text: string, size: number, maxW: number): number { const per = Math.max(8, Math.floor(maxW / size)); return Math.max(1, Math.ceil(String(text ?? '').length / per)); }

// ---------- UI08 codex ----------
const CODEX_CATS: Array<{ id: 'weapons'|'passives'|'enemies'|'mapObjects'; label: string; total: number }> = [
  { id: 'weapons', label: '武器', total: 34 }, { id: 'passives', label: '被动', total: 12 }, { id: 'enemies', label: '敌人', total: 18 }, { id: 'mapObjects', label: '地图物件', total: 4 },
];
function codexSlots(app: any, cat: string): any[] {
  const snap = app.snapshot; if (cat === 'weapons') return app.codexSubTab === 'evolved' ? vm.codexWeaponSlots(snap, app.runHeroId || snap.lastHeroId || 'C01', true) : vm.codexWeaponSlots(snap, app.runHeroId || snap.lastHeroId || 'C01', false);
  if (cat === 'passives') return vm.codexPassiveSlots(snap); if (cat === 'enemies') return vm.codexEnemySlots(snap); return vm.codexMapObjectSlots(snap);
}
export function renderCodex(app: any, d: Draw, now: number, top: any): void {
  const TOP = UI.safeTop, BOTTOM = UI.height - UI.safeBottom;
  pageBackground(d); const snap = app.snapshot; const cat = app.codexCategory ?? 'weapons';
  drawHeader(d, tr('codex.title', '图鉴'), () => app.pop());
  const tabsY = TOP + 112; const tabGap = 16, tabW = 152;
  CODEX_CATS.forEach((c: any, i: number) => {
    const x = 32 + i * (tabW + tabGap); const sel = cat === c.id; const r = { x, y: tabsY, w: tabW, h: 88 };
    d.region('ui08_cat_' + c.id, r, () => { app.codexCategory = c.id; app.scrollOffsets['UI08_grid'] = 0; app.audio.emit('UI_TAP'); });
    d.round(r, 16, sel ? '#2F3D36' : 'rgba(24,33,41,0.92)'); d.roundOutline(r, 16, sel ? C.warm : '#394852', sel ? 3 : 1.5);
    d.text(c.label, x + tabW / 2, tabsY + 30, { size: 26, weight: 700, color: sel ? C.text : C.sub, align: 'center', baseline: 'middle' });
    let seen = 0; if (c.id === 'weapons') seen = (snap.seen?.weapons ?? []).filter((id: string) => /^(W|WE)\d+$/.test(id)).length; else if (c.id === 'passives') seen = (snap.seen?.passives ?? []).length; else if (c.id === 'enemies') seen = (snap.seen?.enemies ?? []).length; else seen = (snap.seen?.mapObjects ?? []).length;
    d.text(tr('codex.seen', '已遇 ') + Math.min(c.total, seen) + '/' + c.total, x + tabW / 2, tabsY + 64, { size: 19, color: sel ? C.warm : C.muted, align: 'center', baseline: 'middle' });
  });
  let gridTop = TOP + 320;
  if (cat === 'weapons') {
    const sy = TOP + 216; const subs: Array<{ id: 'base'|'evolved'; label: string; total: number }> = [{ id: 'base', label: getGroupLabel('weapons'), total: 17 }, { id: 'evolved', label: getGroupLabel('weapon_evolutions'), total: 17 }];
    subs.forEach((sub, i) => {
      const r = { x: 32 + i * 336, y: sy, w: 320, h: 88 }; const sel = app.codexSubTab === sub.id;
      d.region('ui08_sub_' + sub.id, r, () => { app.codexSubTab = sub.id; app.scrollOffsets['UI08_grid'] = 0; app.audio.emit('UI_TAP'); });
      d.round(r, 16, sel ? '#2F3D36' : 'rgba(24,33,41,0.92)'); d.roundOutline(r, 16, sel ? C.warm : '#394852', sel ? 3 : 1.5);
      d.text(sub.label, r.x + r.w / 2, r.y + 46, { size: 24, weight: 700, color: sel ? C.text : C.sub, align: 'center', baseline: 'middle' });
    });
    gridTop = TOP + 320;
  } else gridTop = TOP + 216;
  const slots = codexSlots(app, cat); const gridRect = { x: 32, y: gridTop, w: 656, h: Math.max(0, BOTTOM - gridTop) };
  const contentH = Math.ceil(slots.length / 2) * 224; const off = Math.max(0, Math.min(Math.max(0, contentH - gridRect.h), app.scrollOffsets['UI08_grid'] ?? 0)); app.scrollOffsets['UI08_grid'] = off; d.scrollArea('UI08_grid', gridRect, contentH);
  d.withClip(gridRect, () => {
    slots.forEach((slot: any, i: number) => {
      const r = { x: 32 + (i % 2) * 336, y: gridRect.y + Math.floor(i / 2) * 224 - off, w: 320, h: 208 }; if (r.y > gridRect.y + gridRect.h || r.y + r.h < gridRect.y) return;
      d.region('ui08_slot_' + slot.id, r, () => { if (!slot.seen) { app.toastShow(tr('codex.unseen_toast', '尚未遇到，无法查看图鉴详情')); } else { app.codexDetail = { ...slot, category: cat }; app.codexDetailAt = performance.now(); app.audio.emit('UI_OPEN'); } });
      d.roundBoth(r, 20, slot.seen ? 'rgba(24,33,41,0.96)' : 'rgba(19,26,32,0.9)', slot.seen ? '#4A5A63' : '#2C363D', 2);
      const img = { x: r.x + 16, y: r.y + 16, w: 112, h: 112 }; d.round(img, 16, slot.seen ? '#2D3A34' : '#182126'); d.roundOutline(img, 16, slot.seen ? '#648776' : '#313D45', 2);
      if (slot.seen) { const iconQuery = slot.iconQueryId !== undefined ? slot.iconQueryId : vm.resolveCodexIconQueryId(slot); if (!drawAppSprite(app, d, iconQuery, img.x + 56, img.y + 56, 112)) d.text(slot.name.slice(0, 1), img.x + 56, img.y + 56, { size: 46, weight: 700, color: C.warm, align: 'center', baseline: 'middle' }); }
      else { drawGlyph(d, 'lock', img.x + 56, img.y + 56, 38, '#5B6972'); }
      d.text(slot.seen ? slot.name : '???', r.x + 144, r.y + 38, { size: 28, weight: 700, color: slot.seen ? C.text : C.muted, maxWidth: 164, baseline: 'middle' });
      d.text(slot.kindLabel, r.x + 144, r.y + 74, { size: 20, color: slot.seen ? C.warm : C.muted, maxWidth: 164, baseline: 'middle' });
      if (slot.seen && slot.id === 'SI01') d.text(tr('codex.si_only', getGroupLabel('exclusive_passives')), r.x + 144, r.y + 102, { size: 18, color: C.muted });
      if (slot.seen && (slot.id === 'W10' || slot.id === 'WE10')) d.text(tr('codex.skin_a_b', '皮肤 A / B'), r.x + 144, r.y + 102, { size: 18, color: C.muted });
      d.text(slot.seen ? tr('codex.seen_status', '已遇到') : tr('codex.unseen', '尚未遇到'), r.x + 20, r.y + 170, { size: 22, weight: 600, color: slot.seen ? '#9EDFC0' : C.muted, baseline: 'middle' });
    });
  });
  if (app.codexDetail && now - app.codexDetailAt >= 180) renderCodexDetail(app, d, now);
}
function skinVariants(id: string): string[] { return id === 'W10' || id === 'WE10' ? ['SKIN_W10_A', 'SKIN_W10_B'] : []; }
function registerOutside(d: Draw, id: string, bounds: any, hole: any, onUp: () => void): void {
  if (!hole) { d.region(id, bounds, onUp); return; }
  const bx = bounds.x, by = bounds.y, br = bounds.x + bounds.w, bb = bounds.y + bounds.h;
  const hx = Math.max(bx, Math.min(br, hole.x)); const hy = Math.max(by, Math.min(bb, hole.y));
  const hr = Math.max(hx, Math.min(br, hole.x + hole.w)); const hb = Math.max(hy, Math.min(bb, hole.y + hole.h));
  if (hy > by) d.region(id, { x: bx, y: by, w: bounds.w, h: hy - by }, onUp);
  if (hb < bb) d.region(id, { x: bx, y: hb, w: bounds.w, h: bb - hb }, onUp);
  if (hb > hy) {
    if (hx > bx) d.region(id, { x: bx, y: hy, w: hx - bx, h: hb - hy }, onUp);
    if (hr < br) d.region(id, { x: hr, y: hy, w: br - hr, h: hb - hy }, onUp);
  }
}
function renderCodexDetail(app: any, d: Draw, now: number): void {
  const detail = app.codexDetail; const snap = app.snapshot; const cat = detail.category; const W = UI.width, H = UI.height, TOP = UI.safeTop, BOTTOM = H - UI.safeBottom;
  d.blockUnderlying(); d.scrim(0.6);
  const selSkin = app.codexSkinTab[detail.id] ?? (skinVariants(detail.id)[0] ?? '');
  const variants = skinVariants(detail.id); const seenSkins = variants.filter((v: string) => (snap.seen?.skinVariants ?? []).includes(v));
  const detailIconQuery = vm.resolveCodexIconQueryId(detail, selSkin);
  const panelR = { x: 32, y: TOP + 96, w: Math.max(0, W - 64), h: Math.max(0, BOTTOM - 48 - (TOP + 96)) };
  const skinSeen = !variants.length || seenSkins.includes(selSkin);
  const skinName = skinSeen ? (selSkin ? skName(selSkin) : '') : '';
  let title = detail.name; let sub = detail.kindLabel; let desc = '';
  try { desc = descriptionFor(cat === 'weapons' ? (detail.isEvolution ? 'evolved' : 'weapon') : 'passive', detail.id) ?? ''; } catch { desc = ''; }
  const visibleDesc = desc || tr('codex.no_desc', '暂无更多记录。'); const descLinesFull = chunkText(visibleDesc, 22);
  const listTop = panelR.y + 112; const padX = panelR.x + 32; const contentW = Math.max(0, panelR.w - 64); const centerX = padX + contentW / 2;
  const bodyTop = panelR.y + 228; const bodyBottom = panelR.y + panelR.h - 24; const bodyH = Math.max(0, bodyBottom - bodyTop);
  const bodyRect = { x: padX, y: bodyTop, w: contentW, h: bodyH };
  const variantsFullH = variants.length ? 104 : 0; const unseenFullH = !skinSeen ? 52 : 0;
  const variantsCompactH = variants.length ? 92 : 0; const unseenCompactH = !skinSeen ? 44 : 0;
  const fullDescH = bodyH - 260 - variantsFullH - unseenFullH;
  const descMin = 96; const compactImgAlloc = bodyH - (12 + variantsCompactH + unseenCompactH) - descMin;
  const mode: 'full' | 'compact' | 'body' = fullDescH >= 64 ? 'full' : compactImgAlloc >= 96 ? 'compact' : 'body';
  const compactImgSize = mode === 'compact' ? Math.min(240, Math.floor(compactImgAlloc)) : 0;
  const naturalImgSize = 160; const naturalDescH = descLinesFull.length * 38 + 16;
  const naturalH = naturalImgSize + 12 + variantsCompactH + unseenCompactH + naturalDescH + 16;
  const bodyMaxOff = Math.max(0, naturalH - bodyH);
  const bodyOff = mode === 'body' ? Math.max(0, Math.min(bodyMaxOff, Number(app.scrollOffsets?.['UI08_detail_body'] ?? 0) || 0)) : 0;
  if (mode === 'body' && app.scrollOffsets) app.scrollOffsets['UI08_detail_body'] = bodyOff;
  let descRect: any = null; let descEstH = 0; let descMaxOff = 0; let descOff = 0;
  if (mode !== 'body') {
    const descY = mode === 'full' ? bodyTop + 260 + variantsFullH + unseenFullH : bodyTop + compactImgSize + 12 + variantsCompactH + unseenCompactH;
    descRect = { x: padX, y: descY, w: contentW, h: mode === 'full' ? fullDescH : Math.max(0, bodyBottom - descY) };
    descEstH = estLines(visibleDesc, 25, 560) * 38 + 16; descMaxOff = Math.max(0, descEstH - descRect.h);
    const raw = app.scrollOffsets?.['UI08_desc'] ?? app.codexDescScroll ?? 0;
    descOff = Math.max(0, Math.min(descMaxOff, Number(raw) || 0)); app.codexDescScroll = descOff; if (app.scrollOffsets) app.scrollOffsets['UI08_desc'] = descOff;
  }
  const activeScrollRect = mode === 'body' ? (bodyMaxOff > 0 ? bodyRect : null) : (descMaxOff > 0 ? descRect : null);
  registerOutside(d, 'ui08_detail_scrim', { x: 0, y: 0, w: W, h: H }, panelR, () => { app.codexDetail = null; app.audio.emit('UI_CLOSE'); });
  registerOutside(d, 'ui08_detail_panel', panelR, activeScrollRect, () => { /* inside: no-op */ });
  d.round(panelR, 20, '#F4EAD8'); d.roundOutline(panelR, 20, '#A78B62', 3);
  const closeR = { x: panelR.x + panelR.w - 112, y: panelR.y + 8, w: 96, h: 96 }; d.round(closeR, 20, '#E7D9C1'); d.roundOutline(closeR, 20, '#A78B62', 2); drawGlyph(d, 'close', closeR.x + 48, closeR.y + 48, 32, '#3A2C1C'); d.region('ui08_detail_close', closeR, () => { app.codexDetail = null; app.audio.emit('UI_CLOSE'); });
  let y = listTop; const tx = padX;
  d.text(title, tx, y + 22, { size: 36, weight: 700, color: '#231F1A', maxWidth: Math.max(0, contentW - 96), baseline: 'middle' });
  d.round({ x: tx, y: y + 56, w: Math.min(260, d.measure(sub, 22, 700) + 36), h: 44 }, 14, '#E3D3B9'); d.text(sub, tx + 18, y + 79, { size: 22, weight: 700, color: '#5A4328', baseline: 'middle' });
  if (detail.id === 'SI01') d.text(tr('codex.si_only', getGroupLabel('exclusive_passives')), tx + 300, y + 78, { size: 22, color: '#5A4328', baseline: 'middle' });
  if (mode === 'body') {
    if (bodyMaxOff > 0) d.scrollArea('UI08_detail_body', bodyRect, naturalH);
    d.withClip(bodyRect, () => {
      let cy = bodyRect.y - bodyOff; const ix = centerX - naturalImgSize / 2;
      d.round({ x: ix, y: cy, w: naturalImgSize, h: naturalImgSize }, 18, '#263B33'); d.roundOutline({ x: ix, y: cy, w: naturalImgSize, h: naturalImgSize }, 18, '#B79A6A', 3);
      if (!(skinSeen && drawAppSprite(app, d, detailIconQuery, centerX, cy + naturalImgSize / 2, previewSpriteSize(naturalImgSize)))) { if (skinSeen) d.text((skinName || title).slice(0, 1), centerX, cy + naturalImgSize / 2, { size: 75, weight: 700, color: '#FFE08A', align: 'center', baseline: 'middle' }); else drawGlyph(d, 'lock', centerX, cy + naturalImgSize / 2, 56, '#6D7D86'); }
      cy += naturalImgSize + 12;
      if (variants.length) {
        variants.forEach((v: string, i: number) => {
          const tab = { x: padX + i * (contentW + 16) / 2, y: cy, w: (contentW - 16) / 2, h: 80 }; const isSeen = seenSkins.includes(v); const sel = selSkin === v;
          d.region('ui08_skin_' + v, tab, () => { app.codexSkinTab[detail.id] = v; app.audio.emit('UI_TAP'); });
          d.roundBoth(tab, 16, sel && isSeen ? '#2F3D36' : '#E8DCC8', sel ? '#C99645' : '#B7A68C', sel ? 3 : 1.5);
          d.text(isSeen ? skName(v) : tr('codex.skin_locked', '外观 ') + (v.endsWith('_A') ? 'A' : 'B') + ' · ???', tab.x + tab.w / 2, tab.y + 40, { size: 25, weight: 700, color: sel && isSeen ? '#FFE08A' : isSeen ? '#3A2C1C' : '#8B7B66', align: 'center', baseline: 'middle', maxWidth: 260 });
          if (!isSeen) drawGlyph(d, 'lock', tab.x + tab.w - 26, tab.y + 24, 20, '#8B7B66');
        });
        cy += 92;
      }
      if (!skinSeen) { d.text(tr('codex.skin_unseen', '尚未遇到该外观'), centerX, cy + 20, { size: 24, color: '#8B7B66', align: 'center' }); cy += 44; }
      let dy = cy + 8; for (const line of descLinesFull) { d.text(line, bodyRect.x + 16, dy, { size: 25, color: '#3A2C1C' }); dy += 38; }
    });
    return;
  }
  const imgSize = mode === 'full' ? 240 : compactImgSize; const ix = centerX - imgSize / 2; const imgRadius = mode === 'full' ? 24 : Math.max(12, Math.round(imgSize * 0.12));
  d.round({ x: ix, y: bodyTop, w: imgSize, h: imgSize }, imgRadius, '#263B33'); d.roundOutline({ x: ix, y: bodyTop, w: imgSize, h: imgSize }, imgRadius, '#B79A6A', 3);
  if (!(skinSeen && drawAppSprite(app, d, detailIconQuery, centerX, bodyTop + imgSize / 2, previewSpriteSize(imgSize)))) { if (skinSeen) d.text((skinName || title).slice(0, 1), centerX, bodyTop + imgSize / 2, { size: mode === 'full' ? 112 : Math.round(imgSize * 0.467), weight: 700, color: '#FFE08A', align: 'center', baseline: 'middle' }); else drawGlyph(d, 'lock', centerX, bodyTop + imgSize / 2, mode === 'full' ? 84 : Math.round(imgSize * 0.35), '#6D7D86'); }
  y = bodyTop + imgSize + (mode === 'full' ? 20 : 12);
  if (variants.length) {
    const tabH = mode === 'full' ? 88 : 80; const tabW = (contentW - 16) / 2;
    variants.forEach((v: string, i: number) => {
      const tab = { x: padX + i * (tabW + 16), y, w: tabW, h: tabH }; const isSeen = seenSkins.includes(v); const sel = selSkin === v; d.region('ui08_skin_' + v, tab, () => { app.codexSkinTab[detail.id] = v; app.audio.emit('UI_TAP'); });
      d.roundBoth(tab, 16, sel && isSeen ? '#2F3D36' : '#E8DCC8', sel ? '#C99645' : '#B7A68C', sel ? 3 : 1.5);
      d.text(isSeen ? skName(v) : tr('codex.skin_locked', '外观 ') + (v.endsWith('_A') ? 'A' : 'B') + ' · ???', tab.x + tab.w / 2, tab.y + (mode === 'full' ? 44 : 40), { size: 25, weight: 700, color: sel && isSeen ? '#FFE08A' : isSeen ? '#3A2C1C' : '#8B7B66', align: 'center', baseline: 'middle', maxWidth: 260 });
      if (!isSeen) drawGlyph(d, 'lock', tab.x + tab.w - 26, tab.y + (mode === 'full' ? 26 : 24), 20, '#8B7B66');
    });
    y += mode === 'full' ? 104 : 92;
  }
  if (!skinSeen) { d.text(tr('codex.skin_unseen', '尚未遇到该外观'), centerX, y + 20, { size: 24, color: '#8B7B66', align: 'center' }); y += mode === 'full' ? 52 : 44; }
  if (descRect && descRect.h > 40) {
    if (descMaxOff > 0) d.scrollArea('UI08_desc', descRect, descEstH);
    d.withClip(descRect, () => { let dy = descRect.y + 8 - descOff; for (const line of descLinesFull) { d.text(line, descRect.x + 16, dy, { size: 25, color: '#3A2C1C' }); dy += 38; } });
  }
}
function skName(v: string): string { return v === 'SKIN_W10_A' ? tr('skin.A', '机关枪 / 弹幕风暴') : tr('skin.B', '飞针 / 暴雨梨花针'); }
function chunkText(text: string, n: number): string[] { const s = String(text); const out: string[] = []; for (let i = 0; i < s.length; i += n) out.push(s.slice(i, i + n)); return out.length ? out : ['']; }

// ---------- UI09 howto ----------
function wrapApprox(text: string, per = 20): string[] { const s = String(text); const out: string[] = []; for (let i = 0; i < s.length; i += per) out.push(s.slice(i, i + per)); return out; }
export function renderHowto(app: any, d: Draw, now: number): void {
  const W = UI.width, TOP = UI.safeTop, BOTTOM = UI.height - UI.safeBottom;
  pageBackground(d); drawHeader(d, tr('howto.title', '玩法说明'), () => app.pop());
  if (app.howtoOpen === null || app.howtoOpen === undefined) app.howtoOpen = 0;
  const listRect = { x: 32, y: TOP + 128, w: 656, h: Math.max(0, BOTTOM - 24 - 56 - (TOP + 128)) };
  const heights = HOWTO_GROUPS.map((g, i) => 88 + (app.howtoOpen === i ? 24 + g.lines.reduce((s, l) => s + wrapApprox(l, 20).length * 40 + 12, 0) + 16 : 0));
  const contentH = heights.reduce((a, b) => a + b, 0) + 8; const off = Math.max(0, Math.min(Math.max(0, contentH - listRect.h), app.scrollOffsets['UI09_list'] ?? 0)); app.scrollOffsets['UI09_list'] = off; d.scrollArea('UI09_list', listRect, contentH);
  d.withClip(listRect, () => {
    let y = listRect.y - off;
    HOWTO_GROUPS.forEach((g, i) => {
      const open = app.howtoOpen === i; const h = heights[i]!; const r = { x: 32, y, w: 656, h };
      if (y < listRect.y + listRect.h && y + h > listRect.y) {
        d.round(r, 18, open ? 'rgba(28,40,46,0.98)' : 'rgba(22,31,39,0.94)'); d.roundOutline(r, 18, open ? '#7C6A4B' : '#374650', 2);
        d.region('ui09_head_' + i, { x: 32, y, w: 656, h: 88 }, () => { app.howtoOpen = app.howtoOpen === i ? -1 : i; app.audio.emit('UI_TAP'); });
        d.text(g.title, r.x + 28, y + 46, { size: 28, weight: 700, color: C.text, baseline: 'middle' });
        drawGlyph(d, open ? 'close' : 'next', r.x + 620, y + 45, 26, C.warm);
        if (open) { let by = y + 100; for (const l of g.lines) { const ls = wrapApprox(l, 20); for (const part of ls) { d.text(part, r.x + 28, by, { size: 26, color: C.sub }); by += 40; } by += 12; } }
      }
      y += h;
    });
  });
  d.fill({ x: 0, y: BOTTOM - 68, w: W, h: 68 }, 'rgba(10,15,20,0.9)'); d.text(tr('howto.footer', '离线可玩 · 广告可选 · 无付费复活'), 360, BOTTOM - 34, { size: 23, color: C.warm, align: 'center', baseline: 'middle' });
}

// ---------- UI10 settings ----------
export function renderSettings(app: any, d: Draw, now: number): void {
  const TOP = UI.safeTop, BOTTOM = UI.height - UI.safeBottom;
  pageBackground(d); const snap = app.snapshot; const st = app.settingsView;
  drawHeader(d, tr('settings.title', '设置'), () => app.pop());
  // Footer band (52px above the safe bottom) is outside the clip rect so even scrolled-to-end cards stay clear.
  const listRect = { x: 32, y: TOP + 128, w: 656, h: Math.max(0, (BOTTOM - 52) - (TOP + 128)) }; const rows: any[] = [
    { type: 'head', label: '声音' },
    { type: 'toggle', key: 'music', label: tr('settings.music', '音乐'), desc: tr('settings.music_desc', '背景音乐与氛围'), val: Boolean(st.music) },
    { type: 'toggle', key: 'sfx', label: tr('settings.sfx', '音效'), desc: tr('settings.sfx_desc', '攻击、受击与界面提示音'), val: Boolean(st.sfx) },
    { type: 'head', label: '画面与反馈' },
    { type: 'toggle', key: 'screenShake', label: tr('settings.shake', '屏幕震动'), desc: tr('settings.shake_desc', '受击与重击的画面震动'), val: Boolean(st.screenShake) },
    { type: 'toggle', key: 'damageNumbers', label: tr('settings.damage', '伤害数字'), desc: tr('settings.damage_desc', '显示真实伤害飘字'), val: Boolean(st.damageNumbers) },
    { type: 'toggle', key: 'highContrast', label: tr('settings.contrast', '高对比描边'), desc: tr('settings.contrast_desc', '加强角色与危险区域轮廓'), val: Boolean(st.highContrast) },
    { type: 'head', label: '引导' },
    { type: 'action', key: 'replay_tips', label: tr('settings.replay', '重看新手提示'), desc: tr('settings.replay_desc', '重置升级教学提示记录'), act: () => app.openModal('MD01', 'replay_tips') },
    { type: 'head', label: '数据与隐私' },
    { type: 'action', key: 'privacy', label: tr('settings.privacy', '隐私与用户协议'), desc: tr('settings.privacy_desc', '查看开发占位文本'), act: () => app.openModal('MD05', 'privacy') },
    { type: 'action', key: 'reset', label: tr('settings.reset', '重置存档'), desc: tr('settings.reset_desc', '清除本机进度、设置与装扮'), danger: true, act: () => app.openModal('MD04', 'reset_save', { step: 1 }) },
    { type: 'head', label: '关于' },
    { type: 'about', label: tr('settings.about', '版本 ') + '0.1.0-dev (' + (app.devMock ? 'dev-mock' : 'local') + ') · 简体中文', desc: tr('settings.about_desc', '本地离线原型；开发数据与广告均为模拟；无真实平台登录') },
  ];
  const contentH = rows.reduce((s, r) => s + (r.type === 'head' ? 68 : r.type === 'about' ? 132 : 112), 0) + 24;
  const off = Math.max(0, Math.min(Math.max(0, contentH - listRect.h), app.scrollOffsets['UI10_list'] ?? 0)); app.scrollOffsets['UI10_list'] = off; d.scrollArea('UI10_list', listRect, contentH);
  d.withClip(listRect, () => {
    let y = listRect.y - off;
    rows.forEach((r, i) => {
      const rh = r.type === 'head' ? 68 : r.type === 'about' ? 132 : 112;
      if (r.type === 'head') { if (y + rh > listRect.y && y < listRect.y + listRect.h) d.text(r.label, 36, y + 44, { size: 23, weight: 700, color: C.warm, baseline: 'middle' }); y += rh; return; }
      if (y + rh > listRect.y - 8 && y < listRect.y + listRect.h) {
        const card = { x: 32, y: y + 4, w: 656, h: rh - 8 }; d.round(card, 18, 'rgba(24,33,41,0.94)'); d.roundOutline(card, 18, r.danger ? 'rgba(185,75,58,0.6)' : '#36454F', 2);
        d.text(r.label, card.x + 24, card.y + 38, { size: 27, weight: 700, color: r.danger ? '#F0A69C' : C.text, baseline: 'middle', maxWidth: 520 });
        d.wrapped(r.desc, card.x + 24, card.y + 64, 530, 21, 28, C.muted, 400, 2);
        if (r.type === 'toggle') {
          const hitR = { x: card.x + 512, y: card.y, w: 144, h: rh - 8 }; const act = () => { const next = !Boolean(app.settingsView[r.key]); app.setSetting(r.key, next); app.audio.emit('UI_TOGGLE', { on: next }); };
          d.region('ui10_' + r.key, hitR, act);
          const sw = { x: card.x + 556, y: card.y + 28, w: 96, h: 48 }; d.round(sw, 24, r.val ? 'rgba(111,168,138,0.45)' : 'rgba(255,255,255,0.10)'); d.roundOutline(sw, 24, r.val ? '#6FA88A' : '#55636C', 2); d.round({ x: r.val ? sw.x + 52 : sw.x + 6, y: sw.y + 6, w: 36, h: 36 }, 18, r.val ? '#CDEFE0' : '#88949C');
        } else if (r.type === 'action') {
          d.region('ui10_' + r.key, card, () => { app.audio.emit('UI_TAP'); r.act(); }); drawGlyph(d, 'next', card.x + 616, card.y + card.h / 2, 28, r.danger ? '#E8A19A' : C.warm);
        }
      }
      y += rh;
    });
  });
  d.text(tr('settings.note', '设置即时保存在本机；离线可用'), 360, BOTTOM - 24, { size: 19, color: C.muted, align: 'center', maxWidth: 656 });
}

// ---------- UI11 profile ----------
export function renderProfile(app: any, d: Draw, now: number): void {
  const TOP = UI.safeTop, BOTTOM = UI.height - UI.safeBottom;
  pageBackground(d); const snap = app.snapshot; drawHeader(d, tr('profile.title', '个人档案'), () => app.pop());
  // The whole profile body scrolls between the header and the bottom safe area, so short screens never clip account/privacy controls.
  const listRect = { x: 32, y: TOP + 128, w: 656, h: Math.max(0, BOTTOM - 24 - (TOP + 128)) };
  const contentH = 1048; const off = Math.max(0, Math.min(Math.max(0, contentH - listRect.h), app.scrollOffsets['UI11_list'] ?? 0)); app.scrollOffsets['UI11_list'] = off; d.scrollArea('UI11_list', listRect, contentH);
  d.withClip(listRect, () => {
    const baseY = listRect.y - off;
    const idR = { x: 32, y: baseY, w: 656, h: 320 }; d.roundBoth(idR, 22, 'rgba(24,33,41,0.96)', '#45545D', 2);
    avatarBig(app, d, 136, baseY + 80, 76, tr('profile.default_name', '守夜人'));
    const logged = snap.login?.state === 'authorized'; const pname = logged ? (snap.login?.displayName || tr('profile.mock_name', '开发测试员')) : tr('profile.default_name', '守夜人');
    d.text(pname, 240, baseY + 68, { size: 42, weight: 700, color: C.text, maxWidth: 400 });
    const eq = snap.equippedTitleId ? (vm.achievementCfgList().find((a: any) => a.id === snap.equippedTitleId)?.title_key ? achievementTitle(snap.equippedTitleId) : tr('profile.equipped_title', '已装备称号')) : tr('profile.no_title', '未装备称号');
    d.text(eq, 240, baseY + 108, { size: 23, color: snap.equippedTitleId ? '#FFE08A' : C.muted, maxWidth: 400 });
    d.text(logged ? tr('profile.mock_mode', '开发模拟登录（非真实平台账号）') : tr('profile.offline_mode', '离线模式 · 本机档案'), 240, baseY + 144, { size: 22, color: logged ? C.warning : C.sub });
    drawButton(d, 'ui11_change_title', { x: 240, y: baseY + 216, w: 240, h: 88 }, tr('profile.change_title', '更换称号'), () => { app.focusAchievementId = null; app.achievementCategory = null; app.push({ ui: 'UI07' }); }, { variant: 'secondary', fontSize: 25 });
    const career = { x: 32, y: baseY + 336, w: 656, h: 344 }; d.roundBoth(career, 22, 'rgba(24,33,41,0.96)', '#45545D', 2);
    let seen = 0; const sn = snap.seen ?? {}; seen = (sn.weapons?.length ?? 0) + (sn.passives?.length ?? 0) + (sn.enemies?.length ?? 0) + (sn.mapObjects?.length ?? 0);
    const ac = Object.keys(snap.achievements ?? {}).length; const heroes = vm.unlockedHeroCount(snap); const stats = [[tr('profile.gold', '金币余额'), fmtInt(snap.gold)], [tr('profile.total_gold', '累计获得金币'), fmtInt(snap.totalGoldEarned)], [tr('profile.achievements', '已解锁成就'), ac + ' / 36'], [tr('profile.heroes', '已拥有英雄'), heroes + ' / 6'], [tr('profile.codex', '图鉴已遇'), seen + ' / 68'], [tr('profile.clears', '已通关次数'), fmtInt(snap.clears)]];
    stats.forEach((s, i) => { const col = i % 2, row = Math.floor(i / 2); const x = career.x + 16 + col * 320, y = career.y + 16 + row * 104; d.round({ x, y, w: 296, h: 88 }, 14, 'rgba(255,255,255,0.04)'); d.text(s[0]!, x + 16, y + 28, { size: 22, color: C.sub }); d.text(s[1]!, x + 16, y + 62, { size: 28, weight: 700, color: '#FFE08A' }); });
    const acct = { x: 32, y: baseY + 696, w: 656, h: 208 }; d.roundBoth(acct, 22, 'rgba(24,33,41,0.96)', '#45545D', 2);
    d.text(tr('profile.platform', '平台账号'), acct.x + 24, acct.y + 36, { size: 24, color: C.sub, baseline: 'middle' });
    if (logged) drawButton(d, 'ui11_logout', { x: acct.x + 440, y: acct.y + 16, w: 192, h: 64 }, tr('profile.logout', '退出登录'), () => app.openModal('MD01', 'logout'), { variant: 'secondary', fontSize: 23 });
    else drawButton(d, 'ui11_login', { x: acct.x + 392, y: acct.y + 12, w: 240, h: 72 }, tr('profile.login', '平台登录'), () => app.push({ ui: 'UI02', mode: 'link' }), { variant: 'secondary', fontSize: 24 });
    d.fill({ x: acct.x + 24, y: acct.y + 96, w: acct.w - 48, h: 1 }, '#3D4C56');
    d.region('ui11_privacy', { x: acct.x, y: acct.y + 98, w: acct.w, h: 96 }, () => app.openModal('MD05', 'privacy'));
    d.text(tr('profile.privacy', '隐私与用户协议'), acct.x + 24, acct.y + 146, { size: 25, weight: 600, color: C.text, baseline: 'middle' }); drawGlyph(d, 'next', acct.x + 614, acct.y + 146, 24, C.warm);
    d.wrapped(tr('profile.cloud_note', '首版不提供云存档；本地进度仅此设备可见，登录不会上传或恢复他机进度。'), 40, baseY + 928, 640, 22, 32, C.muted, 400, 3);
  });
}
function avatarBig(app: any, d: Draw, cx: number, cy: number, r: number, label: string): void { const c = d.ctx; c.save(); c.fillStyle = '#20303A'; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill(); c.strokeStyle = '#E6A845'; c.lineWidth = 4; c.stroke(); if (!drawAppSprite(app, d, uiIconQuery('profile'), cx, cy, 112)) { c.fillStyle = '#FFE08A'; c.font = '700 ' + Math.round(r * 0.92) + 'px ' + UI.font; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(label.slice(0, 1), cx, cy + 2); } c.restore(); }

// ---------- UI18 early unlock ----------
export function renderEarlyUnlock(app: any, d: Draw, now: number): void {
  const TOP = UI.safeTop, BOTTOM = UI.height - UI.safeBottom;
  pageBackground(d); const snap = app.snapshot; drawHeader(d, tr('early.title', '提前解锁'), () => app.pop());
  const tab = app.earlyTab === 'heroes' ? 'heroes' : 'weapons';
  const tabs = [{ id: 'weapons', label: tr('early.tab_weapons', '共享武器') }, { id: 'heroes', label: tr('early.tab_heroes', '英雄') }];
  tabs.forEach((t, i) => { const r = { x: 32 + i * 332, y: TOP + 124, w: 324, h: 88 }; const sel = tab === t.id; d.region('ui18_tab_' + t.id, r, () => { app.earlyTab = t.id; app.scrollOffsets['UI18_list'] = 0; app.audio.emit('UI_TAP'); }); d.round(r, 18, sel ? '#2F3D36' : 'rgba(24,33,41,0.92)'); d.roundOutline(r, 18, sel ? C.warm : '#394852', sel ? 3 : 2); d.text(t.label, r.x + 162, r.y + 46, { size: 28, weight: 700, color: sel ? C.text : C.sub, align: 'center', baseline: 'middle' }); });
  // Reserve the bottom footer band; card rows stay clipped above it.
  const listRect = { x: 32, y: TOP + 228, w: 656, h: Math.max(0, (BOTTOM - 52) - (TOP + 228)) }; const items = tab === 'weapons' ? ['W03','W04','W05','W06','W07','W08'] : ['C02','C03','C04','C05','C06'];
  const rightButtonX = 408; // card-local x of the AD button; subtext must end at least 16px before it (408-124-16=268 wide)
  const contentH = items.length * 240; const off = Math.max(0, Math.min(Math.max(0, contentH - listRect.h), app.scrollOffsets['UI18_list'] ?? 0)); app.scrollOffsets['UI18_list'] = off; d.scrollArea('UI18_list', listRect, contentH);
  d.withClip(listRect, () => {
    items.forEach((id, i) => {
      const r = { x: 32, y: listRect.y + i * 240 - off, w: 656, h: 224 }; if (r.y + r.h < listRect.y || r.y > listRect.y + listRect.h) return;
      const isWeapon = tab === 'weapons'; const name = isWeapon ? heroWeaponName(id) : heroName(id);
      const cfg = isWeapon ? (GAME_DATA.weapons?.weapons ?? []).find((w: any) => w.id === id) : app.heroCfg(id);
      const unlocked = isWeapon ? (snap.unlockedWeaponIds ?? []).includes(id) : (snap.ownedHeroIds ?? []).includes(id);
      const granted = isWeapon ? (snap.ad?.grants?.weapons ?? []).includes(id) : (snap.ad?.grants?.heroes ?? []).includes(id);
      const qual = !isWeapon && cfg && !unlocked && cfg.qualification_achievement && snap.achievements?.[cfg.qualification_achievement];
      const check = adEligible(snap, isWeapon ? 'AD02' : 'AD03', id, app.todayLocal); const eligible = !unlocked && !qual && check.eligible && app.devMock;
      let status = ''; if (unlocked) status = granted ? tr('early.status_granted', '已提前解锁') : isWeapon ? tr('early.status_normal', '已正常解锁') : tr('early.status_owned', '已拥有'); else if (qual) status = tr('early.status_qualified', '已取得资格'); else status = tr('early.status_locked', '未解锁');
      d.roundBoth(r, 20, 'rgba(24,33,41,0.96)', unlocked || qual ? '#49695C' : '#3D4C56', 2);
      d.round({ x: r.x + 20, y: r.y + 24, w: 88, h: 88 }, 18, '#22303A'); d.roundOutline({ x: r.x + 20, y: r.y + 24, w: 88, h: 88 }, 18, '#8A6A3E', 2); const earlyQuery = isWeapon ? weaponIconQuery(id) : heroIconQuery(id); if (!drawAppSprite(app, d, earlyQuery, r.x + 64, r.y + 68, 80)) d.text(name.slice(0, 1), r.x + 64, r.y + 68, { size: 38, weight: 700, color: C.warm, align: 'center', baseline: 'middle' });
      d.text(name, r.x + 124, r.y + 46, { size: 32, weight: 700, color: C.text, maxWidth: 330, baseline: 'middle' });
      d.round({ x: r.x + 476, y: r.y + 20, w: 160, h: 44 }, 14, unlocked ? 'rgba(111,168,138,0.22)' : qual ? 'rgba(230,168,69,0.16)' : 'rgba(255,255,255,0.07)'); d.text(status, r.x + 556, r.y + 43, { size: 20, weight: 700, color: unlocked ? '#9EDFC0' : qual ? C.warm : C.muted, align: 'center', baseline: 'middle' });
      const sub = isWeapon ? adWeaponSub(id) : adHeroSub(id); d.wrapped(sub, r.x + 124, r.y + 92, 268, 21, 30, C.sub, 400, 2);
      if (unlocked) d.text(tr('early.already', '该内容已可使用'), r.x + 124, r.y + 172, { size: 22, color: C.muted });
      else if (qual) d.text(tr('early.hire_hint', '已取得资格，可在英雄选择中用金币雇用'), r.x + 124, r.y + 172, { size: 20, color: C.muted, maxWidth: 360 });
      else {
        const label = !app.devMock ? tr('early.ad_unavailable', '暂不可用') : !check.eligible ? (check.reason === 'ad_already_redeemed' ? tr('early.already', '该内容已可使用') : tr('early.ad_unavailable', '暂不可用')) : tr('early.ad_button', '看广告解锁');
        drawButton(d, 'ui18_ad_' + id, { x: r.x + rightButtonX, y: r.y + 108, w: 224, h: 88 }, label, () => app.openAdFlow(isWeapon ? 'AD02' : 'AD03', id, name), { variant: 'primary', fontSize: 24, disabled: !eligible });
        d.text(app.devMock ? tr('early.mock_ad', '开发模拟广告') : tr('early.ad_required', '需联网与平台能力'), r.x + 520, r.y + 208, { size: 16, color: app.devMock ? C.warning : C.muted, align: 'center' });
      }
    });
  });
  d.text(tr('early.note', '广告奖励仅在完整观看并保存成功后生效一次；不影响离线解锁路径'), 360, BOTTOM - 24, { size: 19, color: C.muted, align: 'center', maxWidth: 656 });
}
function heroWeaponName(id: string): string { return weaponName(id); }
function adWeaponSub(id: string): string { return tr('early.weapon_sub', '分享一把基础武器解锁（不附送被动）'); }
function adHeroSub(id: string): string { const c = appHeroName; void c; return tr('early.hero_sub', '提前取得该英雄的雇用资格（雇用仍需金币）'); }
const appHeroName = '';
