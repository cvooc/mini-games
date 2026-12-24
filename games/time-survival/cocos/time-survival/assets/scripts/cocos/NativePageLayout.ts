/** Mobile-first Cocos page geometry. All text is measured/wrapped; critical labels never use SHRINK. */
import { Label, Node, UITransform } from 'cc';
import type { NativeViewport } from '../app/native-layout';
import { PAGE_MARGIN, measureNativeText, planButton, planUpgradeCard, planHudBackdrop } from '../app/native-page-plan';

const MAIN_PAGES = ['BootPage', 'HomePage', 'StagePage', 'HeroPage', 'LoadingPage', 'BattleHud', 'UpgradePage', 'ChestPage', 'PausePage', 'SettlementPage'];
const AUX_PANELS = ['GrowthPanel', 'SettingsPanel', 'ProfilePanel', 'CodexPanel', 'AchievementsPanel', 'HowToPanel', 'EarlyUnlockPanel'];
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const U = (n: Node | null | undefined): UITransform | null => n ? n.getComponent(UITransform) : null;
const num = (v: unknown, d = 0): number => Number.isFinite(Number(v)) ? Number(v) : d;

export interface HomeLayoutRect { name: string; x: number; y: number; w: number; h: number }

// Legacy pure solver kept for compatibility tests of the old fixed-tablet Home plan.
export function planHomeLayout(W: number, H: number, land: boolean, safeTop = 0, safeBottom = 0): HomeLayoutRect[] {
  const topInset = Number.isFinite(safeTop) ? Math.max(0, safeTop) : 0;
  const bottomInset = Number.isFinite(safeBottom) ? Math.max(0, safeBottom) : 0;
  const heroBottom = topInset + (land ? 70 : 74);
  const footerH = 44; const footerW = Math.min(640, W - 40);
  const footerTop = H - bottomInset - 44 - footerH;
  const avail = Math.max(0, footerTop - heroBottom);
  const compact = land ? 0 : clamp((H - 900) / 380, 0, 1);
  // At the reference height 738 (portrait H900) / 562 (landscape H720) the normal height
  // table already fits. Smaller safe areas scale every band uniformly instead of overflowing.
  const fit = clamp(avail / (land ? 562 : 738), 0.4, 1);
  const sized = (n: number): number => Math.max(1, Math.round(n * fit));
  const titleH = sized(land ? 80 : 88 + 22 * compact);
  const subtitleH = sized(land ? 40 : 42 + 8 * compact);
  const goldH = sized(land ? 40 : 42 + 10 * compact);
  const heroH = sized(land ? 36 : 36 + 8 * compact);
  const startH = sized(land ? 88 : 92 + 20 * compact);
  const menuH = sized(land ? 56 : 52 + 10 * compact);
  const menuRows = land ? 2 : 4; const rowGaps = menuRows - 1;
  const fixed = titleH + subtitleH + goldH + heroH + startH + menuRows * menuH;
  const gapBudget = Math.max(0, avail - fixed);
  const minTotal = 68 + rowGaps * 8; const weightTotal = 10.5 + rowGaps;
  const squeeze = gapBudget < minTotal;
  const gap = (min: number, weight: number): number => squeeze
    ? min * (minTotal > 0 ? gapBudget / minTotal : 0)
    : min + (gapBudget - minTotal) * weight / weightTotal;
  const gIconTitle = gap(12, 3); const gTitleSub = gap(4, 0.5); const gSubGold = gap(6, 1);
  const gGoldHero = gap(6, 0.5); const gHeroStart = gap(16, 3); const gStartMenu = gap(12, 1);
  const gRow = gap(8, 1); const gFooter = gap(12, 1.5);
  const rects: HomeLayoutRect[] = [];
  const addCentred = (name: string, width: number, top: number, height: number): number => {
    rects.push({ name, x: (W - width) / 2, y: top, w: width, h: height });
    return top + height;
  };
  let y = heroBottom + gIconTitle;
  y = addCentred('Title', Math.min(660, W - 40), y, titleH) + gTitleSub;
  y = addCentred('Subtitle', Math.min(640, W - 40), y, subtitleH) + gSubGold;
  y = addCentred('GoldLabel', Math.min(520, W - 40), y, goldH) + gGoldHero;
  y = addCentred('HeroLabel', Math.min(620, W - 40), y, heroH) + gHeroStart;
  y = addCentred('StartButton', Math.min(480, W - 80), y, startH) + gStartMenu;
  const menu = ['GrowthButton', 'AchievementsButton', 'CodexButton', 'HowToButton', 'ProfileButton', 'SettingsButton', 'EarlyUnlockButton'];
  if (land) {
    const bw = Math.min(304, Math.floor((Math.min(W - 40, 1280) - 45) / 4));
    const spacing = bw + 14;
    const xAt = (count: number, index: number): number => (W - (count * bw + (count - 1) * 14)) / 2 + index * spacing;
    for (let i = 0; i < 4; i += 1) rects.push({ name: menu[i], x: xAt(4, i), y, w: bw, h: menuH });
    y += menuH + gRow;
    for (let i = 0; i < 3; i += 1) rects.push({ name: menu[4 + i], x: xAt(3, i), y, w: bw, h: menuH });
    y += menuH;
  } else {
    const bw = Math.min(304, Math.floor((W - 32 - 24) / 2));
    const left = (W - (2 * bw + 24)) / 2;
    for (let i = 0; i < 6; i += 1) {
      const col = i % 2;
      rects.push({ name: menu[i], x: left + col * (bw + 24), y, w: bw, h: menuH });
      if (col === 1) y += menuH + gRow;
    }
    const earlyW = Math.min(360, W - 80);
    rects.push({ name: 'EarlyUnlockButton', x: (W - earlyW) / 2, y, w: earlyW, h: menuH });
    y += menuH;
  }
  void gFooter; // The solver has already reserved this exact clear zone between rows and Footer.
  rects.push({ name: 'Footer', x: (W - footerW) / 2, y: footerTop, w: footerW, h: footerH });
  return rects;
}

interface LabelPlacement { top: number; bottom: number; height: number; width: number; nodeWidth: number }
interface LayoutCtx { W: number; H: number; safeTop: number; safeBottom: number; land: boolean; top: number; bottom: number; band: number }

function setSize(n: Node | null | undefined, w: number, h: number): void { const u = U(n); if (u) u.setContentSize(w, h); }
function placeNode(n: Node | null | undefined, pw: number, ph: number, x: number, top: number, w: number, h: number): void {
  if (!n) return; setSize(n, w, h); try { n.setPosition(x + w / 2 - pw / 2, ph / 2 - (top + h / 2), 0); } catch (_e) { /* test doubles */ }
}
function placeLocal(n: Node | null | undefined, pw: number, ph: number, x: number, y: number, w: number, h: number): void {
  if (!n) return; setSize(n, w, h); try { n.setPosition(x + w / 2 - pw / 2, ph / 2 - (y + h / 2), 0); } catch (_e) { /* test doubles */ }
}
function rawText(n: Node): string {
  // Raw authored/dynamic copy lives beside the Label. Layout wraps the displayed Label.string,
  // so a later HUD refresh of the same raw value must not undo explicit wrapping.
  const raw = (n as any)?.__nativeRawText;
  if (typeof raw === 'string') return raw;
  const l = n?.getComponent?.(Label) as any; return String(l?.string ?? '');
}
function hasIcon(node: Node): boolean { return Array.isArray(node?.children) && node.children.some((c: Node) => String(c?.name).startsWith('SkinIcon_')); }

/** Wrap and measure one authored Label. WIDTH is treated as a minimum slot for non-shrink callers. */
function styleLabel(node: Node | null, maxW: number, fontSize: number, lineHeight: number, align: 'left' | 'center' | 'right' = 'center', shrink = false): LabelPlacement | null {
  if (!node) return null; const l = node.getComponent(Label) as any; const u = U(node); if (!l || !u) return null;
  const icon = hasIcon(node); const reserve = icon ? 56 : 0; const avail = Math.max(40, maxW - reserve);
  const block = measureNativeText(rawText(node), avail, fontSize, lineHeight);
  l.fontSize = fontSize; l.lineHeight = lineHeight; l.enableWrapText = false; l.overflow = Label.Overflow.CLAMP;
  l.verticalAlign = Label.VerticalAlign.CENTER;
  const HA = Label.HorizontalAlign; l.horizontalAlign = icon ? HA.RIGHT : align === 'left' ? HA.LEFT : align === 'right' ? HA.RIGHT : HA.CENTER;
  l.string = block.text;
  const minW = icon ? reserve + 36 : 24; const natural = Math.ceil(Math.max(block.width + reserve + (icon ? 2 : 0), minW));
  const nodeW = shrink ? Math.min(maxW, natural) : maxW;
  // A 32px runtime icon requires a host at least 45 logical px high; keep text vertically centered.
  const nodeH = icon ? Math.max(block.height, 46) : block.height;
  u.setContentSize(nodeW, nodeH);
  return { top: 0, bottom: 0, height: nodeH, width: block.width, nodeWidth: nodeW };
}

function titleAt(parent: Node | null, ctx: LayoutCtx, top: number, maxW: number, fontSize = 48, lineHeight = 60): LabelPlacement {
  const n = parent?.getChildByName('Title') ?? parent?.getChildByName('TitleLabel') ?? null;
  const m = styleLabel(n, maxW, fontSize, lineHeight, 'center', true);
  if (!n || !m) return { top, bottom: top, height: 0, width: 0, nodeWidth: 0 };
  const x = (ctx.W - m.nodeWidth) / 2; placeNode(n, ctx.W, ctx.H, x, top, m.nodeWidth, m.height);
  return { ...m, top, bottom: top + m.height };
}

function labelAt(parent: Node | null, ctx: LayoutCtx, name: string, x: number, top: number, maxW: number, fontSize: number, lineHeight: number, align: 'left' | 'center' | 'right' = 'center', shrink = false, centerIn?: number): LabelPlacement {
  const n = parent?.getChildByName(name) ?? null; const m = styleLabel(n, maxW, fontSize, lineHeight, align, shrink);
  if (!n || !m) return { top, bottom: top, height: 0, width: 0, nodeWidth: 0 };
  const px = align === 'center' && !shrink ? x : shrink && align === 'center' ? x + (maxW - m.nodeWidth) / 2 : x;
  const py = centerIn !== undefined ? top + Math.max(0, (centerIn - m.height) / 2) : top;
  placeNode(n, ctx.W, ctx.H, px, py, m.nodeWidth, m.height);
  return { ...m, top: py, bottom: py + m.height };
}

/** Lay out a real Button + child Label; height follows wrapped lines and never drops below the touch floor. */
function buttonAt(parent: Node | null, ctx: LayoutCtx, name: string, x: number, top: number, w: number, fontSize = 30, lineHeight = 40, minH = 96): { top: number; bottom: number; height: number; width: number } {
  const n = parent?.getChildByName(name) ?? null; if (!n) return { top, bottom: top, height: 0, width: w };
  const inner = n.getChildByName('Label') ?? null;
  const plan = planButton(rawText(inner ?? n), w, minH, fontSize, lineHeight);
  placeNode(n, ctx.W, ctx.H, x, top, w, plan.height);
  if (inner) {
    const m = styleLabel(inner, plan.label.w, plan.fontSize, plan.lineHeight, 'center', false);
    const lh = m?.height ?? plan.label.h;
    placeNode(inner, w, plan.height, plan.label.x, plan.label.y + (plan.label.h - lh) / 2, plan.label.w, lh);
  }
  return { top, bottom: top + plan.height, height: plan.height, width: w };
}

function backgroundExtent(page: Node | null, W: number, H: number): void {
  const g: any = page?.getComponent('cc.Graphics'); if (g && g.clear) { g.clear(); g.rect(-W / 2, -H / 2, W, H); g.fill(); }
}
function ctxFor(W: number, H: number, vp: NativeViewport, band: number): LayoutCtx {
  const safeTop = Number.isFinite(vp.safeTop) ? Math.max(0, vp.safeTop) : 0;
  const safeBottom = Number.isFinite(vp.safeBottom) ? Math.max(0, vp.safeBottom) : 0;
  // band is the TOTAL inset from the screen top and always includes safeTop.
  const reserved = Math.max(safeTop + 112, band);
  return { W, H, safeTop, safeBottom, land: vp.landscape, band: reserved, top: reserved, bottom: H - safeBottom };
}

function layoutBoot(p: Node | null, c: LayoutCtx): void {
  const W = c.W, cw = W - PAGE_MARGIN * 2; let y = c.top + 28;
  y = titleAt(p, c, y, cw, 48, 60).bottom + 14;
  y = labelAt(p, c, 'Kicker', PAGE_MARGIN, y, cw, 28, 38).bottom + 8;
  labelAt(p, c, 'Status', PAGE_MARGIN, y, cw, 28, 40);
  const hintW = Math.min(640, cw); const hintMax = labelAt(p, c, 'Hint', (W - hintW) / 2, 0, hintW, 24, 34);
  const hintTop = c.bottom - 16 - hintMax.height; labelAt(p, c, 'Hint', (W - hintW) / 2, hintTop, hintW, 24, 34);
  const bw = Math.min(360, cw); const bh = planButton('进入游戏', bw, 96, 32, 44).height;
  buttonAt(p, c, 'RetryButton', (W - bw) / 2, hintTop - 18 - bh, bw, 32, 44, 96);
}

function layoutHome(p: Node | null, c: LayoutCtx): void {
  const W = c.W, cw = W - PAGE_MARGIN * 2; let y = c.top + 10;
  y = titleAt(p, c, y, cw, 52, 64).bottom + 8;
  y = labelAt(p, c, 'Subtitle', PAGE_MARGIN, y, cw, 28, 38).bottom + 6;
  const gold = labelAt(p, c, 'GoldLabel', PAGE_MARGIN, y, Math.min(360, cw), 30, 40, 'left', true);
  y = gold.bottom + 4;
  y = labelAt(p, c, 'HeroLabel', PAGE_MARGIN, y, cw, 28, 38).bottom + 14;
  const startW = Math.min(480, W - 80); const startH = planButton('开始冒险', startW, 96, 34, 46).height;
  y = buttonAt(p, c, 'StartButton', (W - startW) / 2, y, startW, 34, 46, 96).bottom + 16;
  const menu = ['GrowthButton', 'AchievementsButton', 'CodexButton', 'HowToButton', 'ProfileButton', 'SettingsButton', 'EarlyUnlockButton'];
  const gap = 12; const bw = Math.min(312, Math.floor((cw - gap) / 2)); const blockW = bw * 2 + gap; const left = (W - blockW) / 2;
  for (let row = 0; row < 3; row += 1) {
    let rowH = 0; for (let col = 0; col < 2; col += 1) { const nm = menu[row * 2 + col]; const n = p?.getChildByName(nm); const h = planButton(rawText(n?.getChildByName('Label') ?? n ?? null as any), bw, 88, 28, 36).height; rowH = Math.max(rowH, h); }
    for (let col = 0; col < 2; col += 1) { const b = buttonAt(p, c, menu[row * 2 + col], left + col * (bw + gap), y, bw, 28, 36, 88); rowH = Math.max(rowH, b.height); }
    y += rowH + gap;
  }
  const ew = Math.min(360, cw); const eb = planButton(rawText(p?.getChildByName('EarlyUnlockButton')?.getChildByName('Label') ?? null as any), ew, 88, 28, 36);
  y = buttonAt(p, c, 'EarlyUnlockButton', (W - ew) / 2, y, ew, 28, 36, 88).bottom;
  const fw = Math.min(640, cw); const fm = labelAt(p, c, 'Footer', (W - fw) / 2, 0, fw, 22, 30);
  const footerTop = c.bottom - 18 - fm.height;
  // Keep the footer above menus; if a very short viewport leaves too little room, let the menu stack end first.
  labelAt(p, c, 'Footer', (W - fw) / 2, Math.max(footerTop, y + 8), fw, 22, 30);
  void eb;
}

function headerWithBack(p: Node | null, c: LayoutCtx, titleSize = 40, titleLine = 52): number {
  const W = c.W, cw = W - PAGE_MARGIN * 2; const top = c.top + 4; const rowH = 88;
  buttonAt(p, c, 'BackButton', PAGE_MARGIN, top, 140, 28, 36, rowH);
  const tx = PAGE_MARGIN + 152; const tw = cw - 152; const title = p?.getChildByName('Title') ?? null; const m = styleLabel(title, tw, titleSize, titleLine, 'center', true);
  if (title && m) { placeNode(title, W, c.H, tx + (tw - m.nodeWidth) / 2, top + Math.max(0, (rowH - m.height) / 2), m.nodeWidth, m.height); }
  return top + rowH;
}

function layoutStage(p: Node | null, c: LayoutCtx): void {
  const W = c.W, cw = W - PAGE_MARGIN * 2; let y = headerWithBack(p, c) + 16;
  const hint = labelAt(p, c, 'Hint', PAGE_MARGIN, y, cw, 28, 38);
  const hintTop = hint.height ? y : y; y = hint.bottom + 16;
  const bw = Math.min(600, cw); const x = (W - bw) / 2; const gap = 14;
  const rowH = Math.max(120, ...[0, 1, 2].map((i) => planButton(rawText(p?.getChildByName('StageButton' + i)?.getChildByName('Label') ?? null as any), bw, 120, 30, 42).height));
  for (let i = 0; i < 3; i += 1) buttonAt(p, c, 'StageButton' + i, x, y + i * (rowH + gap), bw, 30, 42, rowH);
  void hintTop;
}

function layoutHero(p: Node | null, c: LayoutCtx): void {
  const W = c.W, cw = W - PAGE_MARGIN * 2; let y = headerWithBack(p, c) + 14;
  const hintW = Math.min(660, cw);
  const bw = Math.min(480, cw); const confirmH = Math.max(96, planButton(rawText(p?.getChildByName('ConfirmButton')?.getChildByName('Label') ?? null as any), bw, 96, 30, 42).height);
  const confirmTop = c.bottom - 20 - confirmH; buttonAt(p, c, 'ConfirmButton', (W - bw) / 2, confirmTop, bw, 30, 42, 96);
  const probe = measureNativeText(rawText(p?.getChildByName('Hint') ?? null as any), hintW - (hasIcon(p?.getChildByName('Hint') ?? null as any) ? 56 : 0), 28, 38);
  const hintTop = confirmTop - 14 - probe.height; labelAt(p, c, 'Hint', (W - hintW) / 2, hintTop, hintW, 28, 38);
  const gapX = 14; const cw2 = Math.floor((cw - gapX) / 2); const availBottom = hintTop - 12;
  let rowH = 104; for (let i = 0; i < 6; i += 1) rowH = Math.max(rowH, planButton(rawText(p?.getChildByName('HeroButton' + i)?.getChildByName('Label') ?? null as any), cw2, 104, 30, 40).height);
  const gapY = 12; const total = rowH * 3 + gapY * 2; const maxBlock = Math.max(total, availBottom - y);
  const start = y + Math.max(0, Math.min(24, (availBottom - y - total) / 2));
  for (let i = 0; i < 6; i += 1) { const col = i % 2, row = Math.floor(i / 2); buttonAt(p, c, 'HeroButton' + i, PAGE_MARGIN + col * (cw2 + gapX), start + row * (rowH + gapY), cw2, 30, 40, rowH); }
  void maxBlock;
}

function layoutLoading(p: Node | null, c: LayoutCtx): void {
  const W = c.W, cw = W - PAGE_MARGIN * 2; let y = c.top + 64;
  y = titleAt(p, c, y, cw, 48, 60).bottom + 24;
  labelAt(p, c, 'Hint', PAGE_MARGIN, y, cw, 30, 42);
  const bw = Math.min(360, cw); const bh = planButton('返回', bw, 96, 32, 44).height; buttonAt(p, c, 'BackButton', (W - bw) / 2, c.bottom - 32 - bh, bw, 32, 44, 96);
}

function layoutBattleHud(p: Node | null, c: LayoutCtx): void {
  if (!p) return; const W = c.W, x0 = PAGE_MARGIN, x1 = W - PAGE_MARGIN, cw = x1 - x0; let y = c.top + 8;
  const pauseW = 140; const pb = buttonAt(p, c, 'PauseButton', x1 - pauseW, y, pauseW, 28, 36, 88);
  const timerW = 180; const timerX = x1 - pauseW - 10 - timerW;
  let hp = labelAt(p, c, 'HpLabel', x0, y, Math.max(180, timerX - x0 - 8), 28, 38, 'left', true, 88);
  labelAt(p, c, 'TimerLabel', timerX, y, timerW, 30, 40, 'left', true, 88);
  y += Math.max(pb.height, 88, hp.height) + 8;
  const barH = 12;
  placeNode(p.getChildByName('HudHpBar'), W, c.H, x0, y, cw, barH); y += barH + 6;
  placeNode(p.getChildByName('HudXpBar'), W, c.H, x0, y, cw, barH); y += barH + 12;
  // Slots are independent Label nodes. Each slot keeps its own runtime icon + name/level; widths wrap rather than overlapping neighbours.
  const slotMetric = (name: string): number => {
    const n = p.getChildByName(name); if (!n || !n.active) return 0;
    const m = measureNativeText((n as any).__nativeRawText ?? rawText(n), 10000, 28, 38);
    return Math.ceil(m.width + (hasIcon(n) ? 56 + 2 : 2));
  };
  const drawSlots = (prefix: string, count: number): void => {
    const gap = 10; const cellW = Math.floor((cw - gap) / 2);
    for (let first = 0; first < count; first += 2) {
      let rowH = 0;
      for (let col = 0; col < 2; col += 1) {
        const index = first + col; if (index >= count) break;
        const name = prefix + index + 'Label'; const n = p.getChildByName(name); if (!n || !n.active) continue;
        const x = x0 + col * (cellW + gap); const m = labelAt(p, c, name, x, y, cellW, 28, 38, 'left', true);
        rowH = Math.max(rowH, m.height, n.active ? 46 : 0);
      }
      y += Math.max(46, rowH) + 4;
    }
  };
  // Kills stays readable on the right at its measured width; Level gets the remaining row and may wrap.
  const killsW = Math.max(96, slotMetric('KillsLabel')); const killsX = Math.max(x0 + 160, x1 - killsW);
  const levelW = Math.max(120, killsX - x0 - 8);
  const lv = labelAt(p, c, 'LevelLabel', x0, y, levelW, 28, 38, 'left', true);
  labelAt(p, c, 'KillsLabel', killsX, y + Math.max(0, Math.round((Math.max(lv.height, 46) - 42) / 2)), killsW, 28, 38, 'left', true);
  y += Math.max(46, lv.height) + 6;
  const g = labelAt(p, c, 'GoldLabel', x0, y, Math.min(360, cw), 28, 38, 'left', true); y += Math.max(46, g.height) + 2;
  // Group 1: weapon slots, Group 2: passive slots. Both groups are always present (filled or tagged slots).
  drawSlots('HudWeaponSlot', 5); y += 4; drawSlots('HudPassiveSlot', 4); y += 6;
  const ann = p.getChildByName('AnnounceLabel'); if (ann && ann.active) labelAt(p, c, 'AnnounceLabel', x0, y, cw, 28, 38, 'center', false);
  // A dedicated bottom-most scrim follows the actually placed HUD rows (including wrapped slots and announcements).
  let contentBottom = c.safeTop;
  for (const child of p.children) {
    if (!child || child === p.getChildByName('HudBackdrop')) continue;
    if ((child as any).active === false) continue;
    const cu = U(child); if (!cu) continue;
    const ch = Number(cu.contentSize?.height ?? cu.height ?? 0);
    const pos: any = (child as any).position; const cy = Number(pos?.y ?? 0);
    if (!(ch > 0) || !Number.isFinite(cy)) continue;
    const logicalBottom = c.H / 2 - (cy - ch / 2);
    if (Number.isFinite(logicalBottom)) contentBottom = Math.max(contentBottom, logicalBottom);
  }
  const backdropPlan = planHudBackdrop(W, c.H, c.safeTop, c.safeBottom, contentBottom);
  (p as any).__hudBackdropPlan = backdropPlan;
  const backdrop = p.getChildByName('HudBackdrop');
  if (backdrop) {
    const children: any = (p as any).children;
    if (Array.isArray(children) && children[0] !== backdrop && typeof (backdrop as any).setSiblingIndex === 'function') {
      try { (backdrop as any).setSiblingIndex(0); } catch (_e) { /* test doubles */ }
    }
    placeNode(backdrop, W, c.H, backdropPlan.x, backdropPlan.y, backdropPlan.width, backdropPlan.height);
    try { (backdrop as any).active = backdropPlan.height > 0; } catch (_e) { /* test doubles */ }
  }
}

function layoutUpgrade(p: Node | null, c: LayoutCtx): void {
  if (!p) return; const W = c.W, cw = W - PAGE_MARGIN * 2; let y = c.top + 4;
  const title = titleAt(p, c, y, cw, 44, 56); y = title.bottom + 8;
  const hintW = Math.min(660, cw); const hintBlock = measureNativeText(rawText(p.getChildByName('Hint') ?? null as any), hintW, 26, 36);
  const hintTop = c.bottom - 12 - hintBlock.height; labelAt(p, c, 'Hint', (W - hintW) / 2, hintTop, hintW, 26, 36);
  const gap = 12; const bw = Math.min(328, Math.floor((cw - gap) / 2)); const actionsH = Math.max(96,
    planButton(rawText(p.getChildByName('RerollButton')?.getChildByName('Label') ?? null as any), bw, 96, 30, 40).height,
    planButton(rawText(p.getChildByName('SkipButton')?.getChildByName('Label') ?? null as any), bw, 96, 30, 40).height);
  const actionsTop = hintTop - 12 - actionsH; const bx = (W - (bw * 2 + gap)) / 2;
  buttonAt(p, c, 'RerollButton', bx, actionsTop, bw, 30, 40, 96); buttonAt(p, c, 'SkipButton', bx + bw + gap, actionsTop, bw, 30, 40, 96);
  const cardW = Math.min(640, cw); const cardX = (W - cardW) / 2; const regionTop = y; const regionBottom = actionsTop - 10; const cardGap = 10;
  const specs: any[] = [];
  for (let i = 0; i < 3; i += 1) {
    const n = p.getChildByName('CardButton' + i); if (!n) continue;
    const titleRaw = rawText(n.getChildByName('Label') ?? n);
    const tagRaw = rawText(n.getChildByName('UpgradeTagLabel') ?? n);
    const lvRaw = rawText(n.getChildByName('UpgradeLevelLabel') ?? n);
    const descRaw = rawText(n.getChildByName('UpgradeDescLabel') ?? n);
    const tag = n.getChildByName('UpgradeTagLabel') ? tagRaw : ''; const lv = n.getChildByName('UpgradeLevelLabel') ? lvRaw : ''; const desc = n.getChildByName('UpgradeDescLabel') ? descRaw : '';
    specs.push({ i, n, titleRaw, tag, lv, desc });
  }
  let plans = specs.map((s) => ({ ...s, plan: planUpgradeCard({ width: cardW, title: s.titleRaw, tag: s.tag, level: s.lv, description: s.desc, minHeight: 150 }) }));
  const normalTotal = plans.reduce((a, b) => a + b.plan.height, 0) + cardGap * Math.max(0, plans.length - 1);
  const avail = regionBottom - regionTop;
  // Narrow-height tiers. Each still measures complete wrapped blocks (including label padding); dense text stays >=24px.
  interface UpgradeCardTier { pad: number; gap: number; titleFs: number; titleLh: number; metaFs: number; metaLh: number; descFs: number; descLh: number }
  const textWCompact = cardW - 66 - 20;
  const compactHeight = (s: any, tier: UpgradeCardTier): number => {
    const titleH = measureNativeText(s.titleRaw, textWCompact, tier.titleFs, tier.titleLh).height; const tagH = measureNativeText(s.tag, textWCompact, tier.metaFs, tier.metaLh).height; const lvH = measureNativeText(s.lv, textWCompact, tier.metaFs, tier.metaLh).height; const descH = measureNativeText(s.desc, textWCompact, tier.descFs, tier.descLh).height;
    return Math.max(150, tier.pad + titleH + tier.gap + tagH + tier.gap + lvH + tier.gap + descH + tier.pad);
  };
  const compactTiers: UpgradeCardTier[] = [
    { pad: 12, gap: 2, titleFs: 30, titleLh: 40, metaFs: 26, metaLh: 36, descFs: 26, descLh: 36 },
    { pad: 8, gap: 0, titleFs: 30, titleLh: 40, metaFs: 26, metaLh: 36, descFs: 26, descLh: 36 },
    { pad: 8, gap: 0, titleFs: 28, titleLh: 34, metaFs: 24, metaLh: 30, descFs: 24, descLh: 32 },
  ];
  let useCompact = normalTotal > avail; let tier: UpgradeCardTier | null = null;
  if (useCompact) {
    for (const candidate of compactTiers) {
      const withHeights = plans.map((p0) => ({ ...p0, compactH: compactHeight(p0, candidate) }));
      const totalH = withHeights.reduce((a, b) => a + (b as any).compactH, 0) + cardGap * Math.max(0, withHeights.length - 1);
      // Keep the first tier that fits; if copy is longer than the viewport, use the densest readable tier and never overlap controls.
      tier = candidate; plans = withHeights; if (totalH <= avail) break;
    }
  }
  const total = useCompact ? plans.reduce((a, b) => a + ((b as any).compactH ?? b.plan.height), 0) + cardGap * Math.max(0, plans.length - 1) : normalTotal;
  const measuredTotal = total; const start = regionTop + Math.max(0, Math.min(18, (avail - measuredTotal) / 2));
  let cy = start; const t = tier; const fsTitle = t ? t.titleFs : 34, lhTitle = t ? t.titleLh : 44; const fsTag = t ? t.metaFs : 28, lhTag = t ? t.metaLh : 38; const fsDesc = t ? t.descFs : 28, lhDesc = t ? t.descLh : 38;
  for (const item of plans) {
    const n: Node = item.n; let slots: any; let cardH: number; const textW = textWCompact;
    if (t) {
      const title = measureNativeText(item.titleRaw, textW, fsTitle, lhTitle), tag = measureNativeText(item.tag, textW, fsTag, lhTag), lv = measureNativeText(item.lv, textW, fsTag, lhTag), d = measureNativeText(item.desc, textW, fsDesc, lhDesc);
      let yy = t.pad; const tr = { x: 66, y: yy, w: textW, h: title.height }; yy += title.height + t.gap; const tagr = { x: 66, y: yy, w: textW, h: tag.height }; yy += tag.height + t.gap; const lvr = { x: 66, y: yy, w: textW, h: lv.height }; yy += lv.height + t.gap; const dr = { x: 66, y: yy, w: textW, h: d.height }; yy += d.height + t.pad; cardH = Math.max(150, (item as any).compactH ?? yy);
      slots = { icon: { x: 20, y: Math.round((cardH - 32) / 2), w: 32, h: 32 }, title: tr, tag: tagr, level: lvr, value: { x: 66, y: 0, w: 0, h: 0 }, description: dr, action: { x: 0, y: 0, w: cardW, h: cardH } };
    } else { cardH = item.plan.height; slots = item.plan.slots; }
    placeNode(n, W, c.H, cardX, cy, cardW, cardH);
    const put = (childName: string, slot: any, fs: number, lh: number) => { const child = n.getChildByName(childName); if (!child) return; const m = styleLabel(child, slot.w, fs, lh, 'left', false); if (m) placeNode(child, cardW, cardH, slot.x, slot.y + (slot.h - m.height) / 2, slot.w, m.height); };
    put('Label', slots.title, fsTitle, lhTitle); put('UpgradeTagLabel', slots.tag, fsTag, lhTag); put('UpgradeLevelLabel', slots.level, fsTag, lhTag); put('UpgradeDescLabel', slots.description, fsDesc, lhDesc);
    cy += cardH + cardGap;
  }
}

function layoutChest(p: Node | null, c: LayoutCtx): void {
  if (!p) return;
  const W = c.W, cw = W - PAGE_MARGIN * 2; let y = c.top + 22;
  y = titleAt(p, c, y, cw, 48, 60).bottom + 16;
  const bodyW = Math.min(640, cw); const bodyName = 'Body';
  const bw = Math.min(440, cw); const bh = Math.max(96, planButton(rawText(p.getChildByName('ConfirmButton')?.getChildByName('Label') ?? null as any), bw, 96, 32, 44).height);
  const confirmTop = c.bottom - 24 - bh;
  // Measure the reward text between title and action. Drop to the 24/34 body floor only when required.
  const bodyText = rawText(p.getChildByName(bodyName) ?? null as any); const bodyLimit = confirmTop - 14;
  let bfs = 28, blh = 38; let bm = measureNativeText(bodyText, bodyW, bfs, blh);
  if (y + bm.height > bodyLimit) { bfs = 24; blh = 34; bm = measureNativeText(bodyText, bodyW, bfs, blh); }
  labelAt(p, c, bodyName, (W - bodyW) / 2, y, bodyW, bfs, blh);
  buttonAt(p, c, 'ConfirmButton', (W - bw) / 2, confirmTop, bw, 32, 44, 96);
}

function layoutPause(p: Node | null, c: LayoutCtx): void {
  if (!p) return;
  const W = c.W, cw = W - PAGE_MARGIN * 2; const title = titleAt(p, c, c.top + 70, cw, 48, 60);
  let y = title.bottom + 36; const bw = Math.min(440, cw); const h1 = planButton(rawText(p?.getChildByName('ResumeButton')?.getChildByName('Label') ?? null as any), bw, 96, 32, 44).height; const h2 = planButton(rawText(p?.getChildByName('HomeButton')?.getChildByName('Label') ?? null as any), bw, 96, 32, 44).height;
  y = buttonAt(p, c, 'ResumeButton', (W - bw) / 2, y, bw, 32, 44, 96).bottom + 14;
  y = buttonAt(p, c, 'HomeButton', (W - bw) / 2, y, bw, 32, 44, 96).bottom + 20; labelAt(p, c, 'Hint', PAGE_MARGIN, y, cw, 28, 38); void h1; void h2;
}

function layoutSettlement(p: Node | null, c: LayoutCtx): void {
  if (!p) return;
  const W = c.W, cw = W - PAGE_MARGIN * 2; const title = titleAt(p, c, c.top + 2, cw, 46, 58);
  const bw = Math.min(440, cw); const bx = (W - bw) / 2; const gap = 12;
  const actionSpecs: Array<[string, number, number, number, number]> = [
    ['HomeButton', 96, 32, 44, 96], ['AgainButton', 96, 32, 44, 96], ['RetryButton', 88, 30, 40, 88],
  ];
  // Retry is only active while a failed save can be retried; never waste its row when hidden.
  const bottomUp = actionSpecs.filter(([name]) => Boolean(p.getChildByName(name)?.active));
  let cursor = c.bottom - 12;
  for (const [name, minH, fs, lh, minTouch] of bottomUp) {
    const h = Math.max(minTouch, planButton(rawText(p.getChildByName(name)?.getChildByName('Label') ?? null as any), bw, minH, fs, lh).height);
    cursor -= h; buttonAt(p, c, name, bx, cursor, bw, fs, lh, minH); cursor -= gap;
  }
  const actionsTop = cursor + gap - 12;
  const bodyTop = title.bottom + 12; const bodyText = rawText(p.getChildByName('Body') ?? null as any);
  let bfs = 26, blh = 36; let bm = measureNativeText(bodyText, cw, bfs, blh);
  if (bodyTop + bm.height > actionsTop) { bfs = 24; blh = 34; bm = measureNativeText(bodyText, cw, bfs, blh); }
  labelAt(p, c, 'Body', (W - cw) / 2, bodyTop, cw, bfs, blh, 'center');
}

function layoutDynamicModal(panel: Node | null, c: LayoutCtx, names: { title: string; body: string; primary: string; secondary: string }): void {
  if (!panel) return; const W = c.W, H = c.H, cw = W - PAGE_MARGIN * 2; setSize(panel, W, H); try { panel.setPosition(0, 0, 0); } catch (_e) { /* */ }
  const localCtx: LayoutCtx = { ...c, H, top: c.top };
  const title = panel.getChildByName(names.title); const titleM = styleLabel(title, cw, 42, 54, 'center', true);
  let y = c.top + 20; if (title && titleM) { placeNode(title, W, H, (W - titleM.nodeWidth) / 2, y, titleM.nodeWidth, titleM.height); y += titleM.height + 12; }
  const bw = Math.min(480, cw); const bx = (W - bw) / 2;
  const hs = planButton(rawText(panel.getChildByName(names.secondary)?.getChildByName('Label') ?? null as any), bw, 96, 30, 42).height;
  const hp = planButton(rawText(panel.getChildByName(names.primary)?.getChildByName('Label') ?? null as any), bw, 96, 30, 42).height;
  const sepTop = c.bottom - 20 - hs; buttonAt(panel, localCtx, names.secondary, bx, sepTop, bw, 30, 42, 96);
  const priTop = sepTop - 12 - hp; buttonAt(panel, localCtx, names.primary, bx, priTop, bw, 30, 42, 96);
  const body = panel.getChildByName(names.body); const availH = Math.max(60, priTop - 14 - y);
  let fs = 28, lh = 38; let block = measureNativeText(rawText(body ?? null as any), cw, fs, lh);
  if (block.height > availH) { fs = 24; lh = 34; block = measureNativeText(rawText(body ?? null as any), cw, fs, lh); }
  if (body) { placeNode(body, W, H, PAGE_MARGIN, y, cw, block.height); labelAt(panel, localCtx, names.body, PAGE_MARGIN, y, cw, fs, lh, 'center'); }
}

export interface NativeLayoutOptions { toastBandHeight?: number }

export function layoutNativeScene(roots: { uiLayer: Node; modalLayer: Node }, vp: NativeViewport, options: NativeLayoutOptions = {}): void {
  const W = vp.width, H = vp.height; const band = Math.max(0, num(options.toastBandHeight, 112)); const c = ctxFor(W, H, vp, band);
  for (const layer of [roots.uiLayer, roots.modalLayer]) { const u = U(layer); if (u) u.setContentSize(W, H); }
  const page = (name: string): Node | null => roots.uiLayer.getChildByName(name) ?? null;
  for (const name of MAIN_PAGES) { const p = page(name); if (p) { setSize(p, W, H); try { p.setPosition(0, 0, 0); } catch (_e) { /* */ } } }
  layoutBoot(page('BootPage'), c); layoutHome(page('HomePage'), c); layoutStage(page('StagePage'), c); layoutHero(page('HeroPage'), c); layoutLoading(page('LoadingPage'), c);
  layoutBattleHud(page('BattleHud'), c); layoutUpgrade(page('UpgradePage'), c); layoutChest(page('ChestPage'), c); layoutPause(page('PausePage'), c); layoutSettlement(page('SettlementPage'), c);
  const modal = (name: string): Node | null => roots.modalLayer.getChildByName(name) ?? null;
  layoutDynamicModal(modal('DeathOfferPanel'), c, { title: 'Title', body: 'Body', primary: 'ReviveButton', secondary: 'GiveUpButton' });
  layoutDynamicModal(modal('VictoryChoicePanel'), c, { title: 'Title', body: 'Body', primary: 'ContinueEndlessButton', secondary: 'EndRunButton' });
  layoutDynamicModal(modal('ReviveConfirmPanel'), c, { title: 'Title', body: 'Body', primary: 'ConfirmReviveButton', secondary: 'CancelReviveButton' });
  // ToastLabel is painted exclusively by NativeApp's ToastController; never force-hide or pin it here.
  const auxHost = roots.uiLayer.getChildByName('AuxPagesHost') ?? null;
  if (auxHost) {
    setSize(auxHost, W, H); try { auxHost.setPosition(0, 0, 0); } catch (_e) { /* */ }
    for (const name of AUX_PANELS) { const panel = auxHost.getChildByName(name); if (panel) setSize(panel, W, H); }
    const auxModal = auxHost.getChildByName('AuxModal'); if (auxModal) setSize(auxModal, W, H);
  }
  for (const name of MAIN_PAGES) backgroundExtent(page(name), W, H);
}
