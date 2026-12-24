/** Battle overlays: UI14 upgrade choice, UI15 chest result, UI16 pause. Drawn above the frozen HUD. */
import type { Draw } from './draw';
import { drawButton, drawGlyph } from './draw';
import { UI } from '../ui/canvas-kit';
import { tr, fmtInt, weaponNameForHero, passiveName, chestName, trainingTitle, trainingSubtitle } from './i18n';
import { upgradeCardDescription } from './runDisplayText';
import { getGroupLabel } from '../data/names';
import { drawAppSprite, drawAppIcon, weaponIconQuery, passiveIconQuery, chestIconQuery, uiIconQuery } from './runtimeIcons';

type Rect = { x: number; y: number; w: number; h: number };
function nowMs(): number { return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now(); }
function clampNum(v: number, lo: number, hi: number): number { return Math.max(lo, Math.min(hi, v)); }

// ---------- UI14 upgrade 3-choice ----------
function cardDisplay(app: any, card: any): { title: string; kind: string; transition: string; hint: string; description: string; bananishable: boolean } {
  const s = app.snap; const p = s?.player; const heroId = s?.heroId ?? app.runHeroId; const itemId = card.itemId as string | null;
  let title = card.title || ''; let kind = ''; let cur = 0; let next = card.nextLevel ?? 1; let bananishable = false; let hint = ''; let transitionOverride = '';
  if (card.kind === 'weapon' && itemId) {
    title = weaponNameForHero(itemId, heroId); kind = tr('upgrade.kind_weapon', '武器'); cur = (p?.weapons ?? []).find((w: any) => w.id === itemId)?.level ?? 0; bananishable = true;
    const wc = (app.weaponCfg?.(itemId)) ?? null; if (itemId.startsWith('W') && wc?.evolution_id) hint = tr('upgrade.evo_hint', '满足条件后可进化为 ') + weaponNameForHero(wc.evolution_id, heroId);
  } else if (card.kind === 'passive' && itemId) {
    title = passiveName(itemId); kind = tr('upgrade.kind_passive', '被动'); cur = (p?.passives ?? []).find((x: any) => x.id === itemId)?.level ?? 0; bananishable = true;
    if (itemId.startsWith('SI')) kind += ' · ' + tr('upgrade.kind_exclusive', '专属');
  } else if (card.kind === 'training' && itemId) {
    const stacks = Number(p?.training?.[itemId] ?? 0); cur = Number.isFinite(stacks) && stacks > 0 ? Math.floor(stacks) : 0;
    title = trainingTitle(itemId); kind = getGroupLabel('attributes'); transitionOverride = trainingSubtitle(cur);
  } else if (card.kind === 'heal') { title = tr('upgrade.kind_heal_title', '治疗'); kind = tr('upgrade.kind_heal', '恢复'); hint = tr('upgrade.heal_hint', '立即恢复生命值'); }
  else if (card.kind === 'gold') { title = tr('upgrade.kind_gold_title', '金币'); kind = tr('upgrade.kind_gold', '资源'); hint = tr('upgrade.gold_hint', '立即获得金币'); }
  else { title = card.title || tr('upgrade.kind_fallback', '补给'); kind = tr('upgrade.kind_fallback', '兜底'); }
  if (card.tag === 'fallback' && !['weapon','passive'].includes(card.kind)) bananishable = false;
  const transition = transitionOverride || (cur > 0 ? tr('upgrade.level_from', '当前 Lv.') + cur + ' → ' + tr('upgrade.level_to', '下一级 Lv.') + (next || cur + 1) : tr('upgrade.level_new', '未持有 → Lv.') + (next || 1));
  const description = upgradeCardDescription(card, heroId);
  return { title, kind, transition, hint, description, bananishable };
}

/** Real atlas query for an upgrade/supply card; null keeps the vector glyph fallback. */
export function upgradeCardIconQuery(card: any, heroId?: string | null): string | null {
  const itemId = card?.itemId as string | null;
  if (card?.kind === 'weapon' && itemId) return weaponIconQuery(itemId, heroId);
  if (card?.kind === 'passive' && itemId) return passiveIconQuery(itemId);
  if (card?.kind === 'heal') return uiIconQuery('ui_heart');
  if (card?.kind === 'gold') return uiIconQuery('ui_coin');
  return null;
}

export const UPGRADE_BAR_H = 160;
export interface UpgradeScroll { rect: Rect; contentHeight: number; maxOffset: number; offset: number }
export interface UpgradeLayout {
  dense: boolean; tutorial: Rect | null; cardsTop: number; cardsBottom: number; cardH: number; gap: number; cardRects: Rect[];
  barTop: number; cells: Rect[]; reroll: Rect; skip: Rect; scroll: UpgradeScroll | null;
}
/** Responsive UI14 geometry. Pure: reads no module state so every resize/live viewport is reflected immediately. */
export function upgradeLayout(H: number, TOP: number, SB: number, cardCount: number, showTutorial: boolean, scrollOffset = 0): UpgradeLayout {
  const n = Math.max(1, cardCount);
  const tutorial = showTutorial ? { x: 40, y: TOP + 76, w: 640, h: 88 } : null;
  const cardsTop = TOP + (showTutorial ? 174 : 82);
  const barTop = H - SB - UPGRADE_BAR_H;
  const cardsBottom = barTop - 12;
  const avail = Math.max(0, cardsBottom - cardsTop);
  let gap = n === 3 ? 20 : 16;
  let cardH = n === 3 ? 176 : n === 2 ? 196 : 200;
  let dense = false;
  let total = n * cardH + (n - 1) * gap;
  if (total > avail) {
    dense = true;
    gap = n === 3 ? 10 : 12;
    cardH = Math.floor(Math.min(n === 3 ? 168 : 180, (avail - (n - 1) * gap) / n));
    if (cardH < 140) cardH = 140;
    total = n * cardH + (n - 1) * gap;
  }
  let scroll: UpgradeScroll | null = null;
  let startY: number;
  if (total > avail) {
    const rect = { x: 0, y: cardsTop, w: 720, h: avail };
    const maxOffset = Math.max(0, total - rect.h);
    const offset = clampNum(scrollOffset, 0, maxOffset);
    scroll = { rect, contentHeight: total, maxOffset, offset };
    startY = cardsTop - offset;
  } else startY = cardsTop + Math.max(0, Math.round((avail - total) / 2));
  const cardRects: Rect[] = [];
  for (let i = 0; i < cardCount; i++) cardRects.push({ x: 40, y: startY + i * (cardH + gap), w: 640, h: cardH });
  const cells: Rect[] = [0, 1, 2].map((i) => ({ x: 32 + i * 224, y: barTop + 12, w: 208, h: 40 }));
  return {
    dense, tutorial, cardsTop, cardsBottom, cardH, gap, cardRects, barTop, cells,
    reroll: { x: 32, y: barTop + 60, w: 320, h: 88 }, skip: { x: 368, y: barTop + 60, w: 320, h: 88 }, scroll,
  };
}

export function renderUpgrade(app: any, d: Draw, now: number, _top?: any): void {
  const s = app.snap; if (!s) return; d.blockUnderlying(); const C = UI.colors;
  const u = app.upgradeUi ?? (app.upgradeUi = { openedAt: now, tutorialAt: now, lockUntil: now + 180, rerollLockUntil: 0, selecting: false });
  const H = UI.height; const TOP = UI.safeTop; const SB = UI.safeBottom; const W = UI.width;
  // dimmed frozen battlefield with top dark gradient
  d.scrim(0.60); const grd = d.ctx.createLinearGradient(0, 0, 0, TOP + 320); grd.addColorStop(0, 'rgba(6,10,14,0.88)'); grd.addColorStop(1, 'rgba(6,10,14,0)'); d.ctx.save(); d.ctx.fillStyle = grd; d.ctx.fillRect(0, 0, W, TOP + 320); d.ctx.restore();
  const p = s.player; const level = p?.level ?? 1; const pending = Number(s.pendingUpgrades ?? 1);
  // top info row: title + level badge + pending streak, anchored under the real safe area
  const titleY = TOP + 42;
  const titleLabel = tr('upgrade.title', '升级');
  d.text(titleLabel, 32, titleY, { size: 48, weight: 700, color: '#FFF3D6', baseline: 'middle' });
  const lvlLabel = tr('upgrade.level_badge', '等级 ') + level; const lw = Math.max(120, d.measure(lvlLabel, 26, 700) + 40);
  const badge = { x: 32 + d.measure(titleLabel, 48, 700) + 18, y: titleY - 24, w: lw, h: 48 };
  d.round(badge, 16, 'rgba(230,168,69,0.18)'); d.roundOutline(badge, 16, '#B79256', 2);
  d.text(lvlLabel, badge.x + lw / 2, titleY + 1, { size: 26, weight: 700, color: '#FFE08A', align: 'center', baseline: 'middle' });
  if (pending > 1) d.text(tr('upgrade.streak', '连续升级 ×') + pending, 688, titleY + 2, { size: 27, weight: 700, color: '#FFE08A', align: 'right', baseline: 'middle' });
  // first-ever tutorial strip (recorded after first action)
  const seenTutorial = (s.tutorialSeenIds ?? []).includes('tutorial_upgrade_cards') || app._tutorialShownThisRun === true;
  const showTutorial = !seenTutorial || Boolean(app._ignoreSeenTutorialOnce);
  const cards = s.cards ?? [];
  const scrollOffsets = app.scrollOffsets ?? (app.scrollOffsets = {});
  const scrollStamp = u.openedAt ?? 0;
  if (u._respScrollStamp !== scrollStamp) { u._respScrollStamp = scrollStamp; scrollOffsets['UI14_scroll'] = 0; }
  const geo = upgradeLayout(H, TOP, SB, cards.length, showTutorial, scrollOffsets['UI14_scroll'] ?? 0);
  scrollOffsets['UI14_scroll'] = geo.scroll ? geo.scroll.offset : 0;
  if (geo.tutorial) {
    const trR = geo.tutorial; d.roundBoth(trR, 18, 'rgba(30,42,49,0.96)', '#6E8894', 2);
    drawGlyph(d, 'info', trR.x + 32, trR.y + 30, 22, '#9EDFC0');
    d.wrapped(tr('upgrade.tutorial', '选一张牌：强化武器/被动，或治疗/金币。重选、跳过、放逐消耗本局次数，兜底牌不可放逐。'), trR.x + 56, trR.y + 8, 560, 21, 27, '#E8E2D2', 500, 2);
    drawGlyph(d, 'star', trR.x + 32, trR.y + 70, 18, '#FFE08A'); d.text(tr('upgrade.tutorial_tip', '提示：武器与被动槽有限，想好再选'), trR.x + 56, trR.y + 70, { size: 19, color: C.sub, baseline: 'middle' });
  }
  if (geo.scroll) d.scrollArea('UI14_scroll', geo.scroll.rect, geo.scroll.contentHeight);
  const dense = geo.dense;
  const drawCard = (i: number) => {
    const card = cards[i]!; const info = cardDisplay(app, card); const r = geo.cardRects[i]!;
    const locked = now < (u.lockUntil ?? 0); const pressed = u.selecting === card.key;
    const rr = pressed ? { ...r, y: r.y + 2, x: r.x + 2, w: r.w - 4 } : r;
    d.roundBoth(rr, 20, card.kind === 'weapon' ? 'rgba(30,42,36,0.98)' : card.kind === 'passive' ? 'rgba(28,38,48,0.98)' : 'rgba(34,34,40,0.98)', pressed ? '#FFE08A' : card.tag === 'upgrade' ? '#7E9C8E' : '#5B6A74', pressed ? 4 : 2);
    // selection hit area excludes banish button
    const br = dense ? { x: r.x + 540, y: r.y + 6, w: 84, h: 84 } : { x: r.x + 536, y: r.y + 12, w: 88, h: 88 };
    const selectR = { x: r.x, y: r.y, w: br.x - r.x, h: r.h };
    if (!locked) d.region('ui14_card_' + i, selectR, () => app.chooseUpgrade(card.key, i));
    // icon tile
    const icon = dense ? { x: r.x + 16, y: r.y + Math.round((r.h - 84) / 2), w: 84, h: 84 } : { x: r.x + 16, y: r.y + Math.max(16, (r.h - 112) / 2 - 6), w: 112, h: 112 };
    d.round(icon, 20, card.kind === 'weapon' ? '#3A3021' : card.kind === 'passive' ? '#263A3F' : '#33303B'); d.roundOutline(icon, 20, card.kind === 'weapon' ? '#C59645' : card.kind === 'passive' ? '#6FA3B0' : '#9A8A9E', 2);
    const spriteDrawn = drawAppSprite(app, d, upgradeCardIconQuery(card, s.heroId ?? app.runHeroId), icon.x + icon.w / 2, icon.y + icon.h / 2, dense ? 64 : 96);
    if (!spriteDrawn) {
      drawGlyph(d, card.kind === 'weapon' ? 'star' : card.kind === 'passive' ? 'gear' : card.kind === 'heal' ? 'heart' : 'coin', icon.x + icon.w / 2, icon.y + (dense ? 36 : 56), dense ? 40 : 52, card.kind === 'weapon' ? '#FFE08A' : card.kind === 'passive' ? '#A6D8E2' : card.kind === 'heal' ? '#F4A6A0' : '#FFD37A');
      // The icon is decorative; never print a raw item code (W01/P01/SI01) under it.
    }
    // title + chip row + gain lines; vertical block is centred inside the card so dense cards stay readable
    const tx = dense ? r.x + 116 : r.x + 144;
    const titleSize = dense ? 27 : 31; const chipSize = dense ? 18 : 20; const chipH = dense ? 34 : 40;
    const hintH = dense && info.hint ? 22 : 0;
    let titleCenter: number; let transCenter: number; let hintCenter: number; let descTop: number; let descLH: number;
    if (dense) {
      const blockH = 32 + 24 + hintH + 46; const blockTop = r.y + Math.max(4, Math.floor((r.h - blockH) / 2));
      titleCenter = blockTop + 16; transCenter = blockTop + 44; hintCenter = blockTop + 67; descTop = blockTop + 56 + hintH; descLH = 23;
    } else {
      titleCenter = r.y + Math.max(18, (r.h - 150) / 2 + 18); transCenter = titleCenter + 38; hintCenter = titleCenter + 68; descTop = titleCenter + (r.h >= 190 ? 92 : 78); descLH = 29;
    }
    d.text(info.title, tx, titleCenter, { size: titleSize, weight: 700, color: '#FFF6E4', maxWidth: 356, baseline: 'middle' });
    const tw = Math.min(356, d.measure(info.title, titleSize, 700)); const chipLabel = card.kind === 'weapon' || card.kind === 'passive' ? info.kind : card.tag === 'fallback' ? tr('upgrade.tag_fallback', '兜底') : info.kind;
    const chipColor = card.kind === 'weapon' ? '#E6A845' : card.kind === 'passive' ? '#82C2D0' : '#D9B3D0';
    if (chipLabel) {
      const cw = Math.max(dense ? 68 : 76, d.measure(chipLabel, chipSize, 700) + (dense ? 20 : 24)); const cx = tx + Math.min(tw + (dense ? 10 : 12), 300);
      d.round({ x: cx, y: titleCenter - chipH / 2, w: cw, h: chipH }, 12, 'rgba(255,255,255,0.08)');
      d.text(chipLabel, cx + cw / 2, titleCenter + 1, { size: chipSize, weight: 700, color: chipColor, align: 'center', baseline: 'middle' });
    }
    if (card.itemId && String(card.itemId).startsWith('SI')) d.text(tr('upgrade.si_only', getGroupLabel('exclusive_passives')), r.x + 470, titleCenter + 1, { size: chipSize, weight: 700, color: '#D9B3D0', baseline: 'middle' });
    d.text(info.transition, tx, transCenter, { size: dense ? 21 : 22, weight: 600, color: card.tag === 'new' ? '#A6E2C4' : '#FFE08A', baseline: 'middle' });
    if (info.hint) d.text(info.hint, tx, hintCenter, { size: dense ? 19 : 20, color: C.sub, baseline: 'middle', maxWidth: dense ? 400 : 470 });
    d.wrapped(info.description || tr('upgrade.no_desc', '立即生效'), tx, descTop, dense ? 400 : 472, dense ? 20 : 22, descLH, '#E5E0D5', 400, 2);
    // banish hit top-right of card
    const canBanish = (p?.resources?.banish ?? 0) > 0 && info.bananishable;
    if (!locked) { d.region('ui14_banish_' + i, br, () => app.banishUpgrade(card.key, i)); }
    d.round(br, dense ? 14 : 16, canBanish ? 'rgba(120,48,40,0.72)' : 'rgba(255,255,255,0.05)'); d.roundOutline(br, dense ? 14 : 16, canBanish ? '#D98A7E' : '#45535C', 2); drawGlyph(d, 'close', br.x + br.w / 2, br.y + (dense ? 24 : 30), dense ? 20 : 22, canBanish ? '#FFE3DD' : '#7F8C94'); d.text(tr('upgrade.banish', '放逐'), br.x + br.w / 2, br.y + (dense ? 58 : 64), { size: dense ? 19 : 21, weight: 700, color: canBanish ? '#FFE3DD' : '#7F8C94', align: 'center', baseline: 'middle' });
  };
  if (geo.scroll) d.withClip(geo.scroll.rect, () => { for (let i = 0; i < cards.length; i++) drawCard(i); });
  else for (let i = 0; i < cards.length; i++) drawCard(i);
  if (cards.length === 0) d.text(tr('upgrade.waiting', '正在准备升级选项…'), 360, Math.round((geo.cardsTop + geo.cardsBottom) / 2), { size: 28, color: C.sub, align: 'center' });
  // bottom fixed bar: anchored to the bottom safe area (never floats over the cards)
  const barTop = geo.barTop;
  d.fill({ x: 0, y: barTop, w: W, h: H - barTop }, 'rgba(8,13,18,0.94)'); d.fill({ x: 0, y: barTop, w: W, h: 3 }, '#E6A845');
  const res = p?.resources ?? { reroll: 0, skip: 0, banish: 0 }; const rerollCost = Number(s.rerollCost ?? 0); const skipRefund = Number(s.skipRefund ?? 0);
  const cells = [tr('upgrade.left_reroll', '重选剩余 ') + (res.reroll ?? 0) + (rerollCost > 0 ? tr('upgrade.cost_hint', ' · 消耗 ') + rerollCost : ''), tr('upgrade.left_skip', '跳过剩余 ') + (res.skip ?? 0) + (skipRefund > 0 ? tr('upgrade.refund_hint', ' · 返还 ') + skipRefund + tr('upgrade.xp', ' 经验') : ''), tr('upgrade.left_banish', '放逐剩余 ') + (res.banish ?? 0)];
  cells.forEach((label, i) => { const cell = geo.cells[i]!; d.fill(cell, 'rgba(255,255,255,0.05)'); d.text(label, cell.x + cell.w / 2, cell.y + cell.h / 2, { size: 20, weight: 600, color: '#E8DFCB', align: 'center', baseline: 'middle', maxWidth: 200 }); });
  const rerollDisabled = (res.reroll ?? 0) <= 0 || rerollCost > (res.reroll ?? 0) || now < (u.rerollLockUntil ?? 0) || now < (u.lockUntil ?? 0) || (u.retrying ?? false);
  drawButton(d, 'ui14_reroll', geo.reroll, (res.reroll ?? 0) <= 0 ? tr('upgrade.reroll_none', '重选 · 次数不足') : rerollCost > (res.reroll ?? 0) ? tr('upgrade.reroll_cost_none', '重选 · 次数不足') : tr('upgrade.reroll', '重选') + ' · ' + stuck(rerollCost), () => app.rerollUpgrade(), { variant: 'secondary', fontSize: 28, disabled: rerollDisabled, spinner: Boolean(u.retrying) });
  drawButton(d, 'ui14_skip', geo.skip, (res.skip ?? 0) <= 0 ? tr('upgrade.skip_none', '跳过 · 次数不足') : tr('upgrade.skip', '跳过') + ' · +' + stuck(skipRefund) + ' XP', () => app.skipUpgrade(), { variant: 'secondary', fontSize: 27, disabled: (res.skip ?? 0) <= 0 || now < (u.lockUntil ?? 0) || Boolean(u.retrying) });
}
function stuck(n: number): string { return fmtInt(Math.max(0, Math.round(Number(n) || 0))); }

// ---------- UI15 chest result ----------
/** Exact content height of the chest body, derived from the same increments the renderer uses. */
export function chestContentHeight(counts: { evos: number; ups: number; gold: number; extras: number }): number {
  let h = 0;
  if (counts.evos > 0) h += 50 + counts.evos * 74;
  if (counts.ups > 0) h += 50 + counts.ups * 74;
  if (counts.gold > 0) h += 50 + 74;
  if (counts.extras > 0) h += counts.extras * 30 + 8;
  if (!h) h = 84;
  return h;
}
export interface ChestLayout { px: number; py: number; pw: number; ph: number; scrollRect: Rect; contentHeight: number; maxOffset: number; offset: number; confirm: Rect; hintY: number }
/** Responsive UI15 geometry: one light panel inside the safe area, fixed header/footer, body scrolls only when needed. */
export function chestLayout(H: number, TOP: number, SB: number, contentHeight: number, scrollOffset = 0): ChestLayout {
  const px = 40; const pw = 640;
  const maxPanelH = Math.max(0, H - SB - TOP - 48);
  const ph = Math.min(maxPanelH, 276 + contentHeight);
  const py = TOP + 24 + Math.round(Math.max(0, maxPanelH - ph) / 2);
  const scrollRect = { x: px + 16, y: py + 124, w: pw - 32, h: Math.max(0, ph - 268) };
  const maxOffset = Math.max(0, contentHeight - scrollRect.h);
  const offset = clampNum(scrollOffset, 0, maxOffset);
  return { px, py, pw, ph, scrollRect, contentHeight, maxOffset, offset, confirm: { x: px + 24, y: py + ph - 132, w: pw - 48, h: 88 }, hintY: py + ph - 24 };
}

export function renderChest(app: any, d: Draw, now: number, _top?: any): void {
  const s = app.snap; if (!s) return; d.blockUnderlying();
  const c = app.chestUi ?? (app.chestUi = { openedAt: now, lockUntil: now + 180, confirmLockUntil: now + 500, confirming: false });
  const H = UI.height; const TOP = UI.safeTop; const SB = UI.safeBottom;
  const heroId = s.heroId ?? app.runHeroId;
  d.scrim(0.60);
  const res = s.chestResult ?? { chestId: '', kind: 'CHEST01', evolutions: [], upgrades: [], goldConversions: 0, extraText: [] };
  const isEvo = res.kind === 'CHEST02'; const evos: any[] = res.evolutions ?? []; const ups: any[] = res.upgrades ?? []; const gold = Number(res.goldConversions ?? 0); const extras: string[] = res.extraText ?? [];
  const rowH = 74; const contentH = chestContentHeight({ evos: evos.length, ups: ups.length, gold, extras: extras.length });
  const scrollOffsets = app.scrollOffsets ?? (app.scrollOffsets = {});
  const scrollStamp = c.openedAt ?? 0;
  if (c._respScrollStamp !== scrollStamp) { c._respScrollStamp = scrollStamp; scrollOffsets['UI15_scroll'] = 0; }
  const geo = chestLayout(H, TOP, SB, contentH, scrollOffsets['UI15_scroll'] ?? 0);
  scrollOffsets['UI15_scroll'] = geo.offset;
  const px = geo.px; const pw = geo.pw; const py = geo.py; const ph = geo.ph;
  d.round({ x: px, y: py, w: pw, h: ph }, 24, '#F4EAD8'); d.roundOutline({ x: px, y: py, w: pw, h: ph }, 24, '#B79A6A', 3);
  // header (fixed)
  d.round({ x: px + 24, y: py + 22, w: 64, h: 64 }, 16, isEvo ? '#F1D796' : '#E4D4B4'); d.roundOutline({ x: px + 24, y: py + 22, w: 64, h: 64 }, 16, isEvo ? '#B9852C' : '#A78B62', 2);
  if (!drawAppIcon(app, d, chestIconQuery(res.kind, true), px + 56, py + 54, 52)) drawGlyph(d, isEvo ? 'star' : 'coin', px + 56, py + 54, 34, isEvo ? '#9C5E14' : '#7E5B2A');
  d.text(tr('chest.title', '宝箱'), px + 104, py + 48, { size: 42, weight: 700, color: '#2A2014', baseline: 'middle' });
  d.text(chestName(res.kind) + (isEvo ? tr('chest.evo_tag', ' · 武器进化') : tr('chest.normal_tag', ' · 补给')), px + 104, py + 82, { size: 22, weight: 600, color: '#7A5A2E', baseline: 'middle' });
  d.fill({ x: px + 24, y: py + 108, w: pw - 48, h: 2 }, 'rgba(120,90,45,0.25)');
  // body: clipped to the scroll viewport between the fixed header and fixed footer
  const sr = geo.scrollRect; d.scrollArea('UI15_scroll', sr, contentH);
  d.withClip(sr, () => {
    let y = sr.y - geo.offset; const lx = px + 32; const lw = pw - 64;
    const drawGroup = (label: string, rows: Array<{ title: string; sub: string; chip: string; tone: string; iconQueryId?: string | null }>, tone: string) => {
      if (!rows.length) return;
      d.text(label, lx, y + 21, { size: 24, weight: 700, color: '#6B4C22', baseline: 'middle' }); y += 40;
      rows.forEach((row) => {
        d.round({ x: lx, y, w: lw, h: rowH - 8 }, 14, 'rgba(255,255,255,0.46)'); d.roundOutline({ x: lx, y, w: lw, h: rowH - 8 }, 14, 'rgba(167,139,98,0.45)', 1.5);
        d.round({ x: lx + 10, y: y + 10, w: 48, h: 48 }, 12, tone);
        if (!drawAppSprite(app, d, row.iconQueryId, lx + 34, y + 34, 44)) d.text(row.title.slice(0, 1), lx + 34, y + 35, { size: 24, weight: 700, color: '#FFF3DA', align: 'center', baseline: 'middle' });
        d.text(row.title, lx + 72, y + 33, { size: 27, weight: 700, color: '#2A2014', baseline: 'middle', maxWidth: 310 });
        const chipW = Math.max(96, d.measure(row.chip, 20, 700) + 28); const cx = lx + lw - chipW - 12;
        d.round({ x: cx, y: y + 14, w: chipW, h: 40 }, 14, 'rgba(78,122,96,0.16)'); d.text(row.chip, cx + chipW / 2, y + 35, { size: 20, weight: 700, color: '#396044', align: 'center', baseline: 'middle', maxWidth: chipW - 12 });
        d.text(row.sub, lx + 72, y + 57, { size: 20, color: '#75654E', baseline: 'middle', maxWidth: lw - 84 });
        y += rowH;
      }); y += 10;
    };
    drawGroup(tr('chest.group_evolutions', '武器进化'), evos.map((e: any) => { const fromN = weaponNameForHero(e.from, heroId); const toN = weaponNameForHero(e.to, heroId); return { title: fromN + ' → ' + toN, sub: tr('chest.evo_sub', '武器进化 · 满级'), chip: tr('chest.evolved', '已进化'), tone: '#B9852C', iconQueryId: weaponIconQuery(e.to, heroId) ?? weaponIconQuery(e.from, heroId) }; }), '#C59645');
    drawGroup(tr('chest.group_upgrades', '升级奖励'), ups.map((u: any) => { const isPassive = String(u.itemId ?? '').startsWith('P') || String(u.itemId ?? '').startsWith('SI'); const nm = isPassive ? passiveName(u.itemId) : weaponNameForHero(u.itemId, heroId); return { title: nm, sub: tr('chest.auto_upgrade', '自动升级 · ') + 'Lv.' + (u.level ?? 1), chip: tr('chest.auto', '自动升级'), tone: '#4F7C6A', iconQueryId: isPassive ? passiveIconQuery(u.itemId) : weaponIconQuery(u.itemId, heroId) }; }), '#6FA88A');
    if (gold > 0) drawGroup(tr('chest.group_gold', '金币折算'), [{ title: tr('chest.gold_gain', '金币 +') + fmtInt(gold), sub: tr('chest.gold_sub', '超出上限的奖励自动折算'), chip: tr('chest.credited', '已入账'), tone: '#B9852C', iconQueryId: uiIconQuery('ui_coin') }], '#D4A24C');
    if (extras.length) { for (const line of extras) { d.text('· ' + line, lx, y + 14, { size: 21, color: '#75654E', baseline: 'middle', maxWidth: lw }); y += 30; } y += 8; }
    if (!evos.length && !ups.length && gold <= 0) { d.text(tr('chest.empty', '本次宝箱没有额外奖励，确认后继续守夜。'), lx + lw / 2, y + 34, { size: 25, color: '#75654E', align: 'center', baseline: 'middle' }); }
  });
  // confirm button fixed inside the panel footer; 180ms open lock, 500ms confirm lock
  const btnR = geo.confirm;
  const confirmReady = now >= (c.confirmLockUntil ?? 0) && now >= (c.lockUntil ?? 0) && !c.confirming;
  const btnLabel = now < (c.confirmLockUntil ?? 0) ? tr('chest.confirm_wait', '确认中…') : c.confirming ? tr('chest.confirming', '请稍候…') : tr('chest.confirm', '确认');
  drawButton(d, 'ui15_confirm', btnR, btnLabel, () => { if (now < (c.confirmLockUntil ?? 0) || c.confirming) return; app.confirmChestOnce(); }, { variant: 'primary', fontSize: 32, disabled: !confirmReady });
  d.text(tr('chest.hint', '确认奖励后才会继续战斗'), px + pw / 2, geo.hintY, { size: 19, color: '#8B7B66', align: 'center', maxWidth: pw - 64 });
}

// ---------- UI16 pause ----------
export interface PauseLayout { compact: boolean; px: number; py: number; pw: number; ph: number; titleY: number; subtitleY: number; buttonRects: Rect[]; noteY: number }
export function pauseLayout(H: number, TOP: number, SB: number): PauseLayout {
  const pw = 560; const px = 80; const avail = H - SB - TOP;
  const compact = avail < 688; const ph = compact ? 532 : 672;
  const py = TOP + Math.max(0, Math.round((avail - ph) / 2));
  const buttonRects: Rect[] = [];
  for (let i = 0; i < 5; i++) buttonRects.push(compact ? { x: 120, y: py + 98 + i * 82, w: 480, h: 74 } : { x: 120, y: py + 130 + i * 100, w: 480, h: 88 });
  return { compact, px, py, pw, ph, titleY: py + (compact ? 40 : 56), subtitleY: py + (compact ? 78 : 102), buttonRects, noteY: py + ph - (compact ? 16 : 26) };
}

export function renderPause(app: any, d: Draw, now: number, _top?: any): void {
  d.blockUnderlying();
  const geo = pauseLayout(UI.height, UI.safeTop, UI.safeBottom);
  const { px, py, pw, ph } = geo;
  d.round({ x: px, y: py, w: pw, h: ph }, 24, '#F4EAD8'); d.roundOutline({ x: px, y: py, w: pw, h: ph }, 24, '#B79A6A', 3);
  d.text(tr('pause.title', '暂停'), 360, geo.titleY, { size: geo.compact ? 42 : 48, weight: 700, color: '#2A2014', align: 'center', baseline: 'middle' });
  d.text(tr('pause.subtitle', '本局已暂停'), 360, geo.subtitleY, { size: geo.compact ? 22 : 24, color: '#75654E', align: 'center', baseline: 'middle' });
  const labels: Array<[string, string, any, () => void]> = [
    ['ui16_continue', tr('pause.continue', '继续游戏'), { variant: 'primary', fontSize: geo.compact ? 28 : 30 }, () => app.continueBattle()],
    ['ui16_help', tr('pause.help', '玩法说明'), { variant: 'secondary', fontSize: geo.compact ? 25 : 28 }, () => { app.push({ ui: 'UI09' }); }],
    ['ui16_settings', tr('pause.settings', '设置'), { variant: 'secondary', fontSize: geo.compact ? 25 : 28 }, () => { app.push({ ui: 'UI10' }); }],
    ['ui16_restart', tr('pause.restart', '重新开始本局'), { variant: 'lightDanger', fontSize: geo.compact ? 25 : 28 }, () => app.openModal('MD01', 'restart_run')],
    ['ui16_exit', tr('pause.exit', '退出本局'), { variant: 'lightDanger', fontSize: geo.compact ? 25 : 28 }, () => app.openModal('MD01', 'exit_run')],
  ];
  labels.forEach(([id, label, opts, act], i) => { drawButton(d, id, geo.buttonRects[i]!, label, act, opts); });
  d.text(tr('pause.note', '重新开始或退出将放弃本局进度'), 360, geo.noteY, { size: geo.compact ? 18 : 20, color: '#8B7B66', align: 'center', maxWidth: pw - 64 });
}
