/** Responsive in-place layout for the authored native page nodes.
 * Every page root is centred on the dynamic logical viewport (width x height). Children are positioned
 * from top/bottom anchors and real grids reflow in landscape; no node scale trick is used for main pages. */
import { Button, Label, Node, UITransform } from 'cc';
import type { NativeViewport } from './NativeViewport';

const MAIN_PAGES = ['BootPage', 'HomePage', 'StagePage', 'HeroPage', 'LoadingPage', 'BattleHud', 'UpgradePage', 'ChestPage', 'PausePage', 'SettlementPage'];
const AUX_PANELS = ['GrowthPanel', 'SettingsPanel', 'ProfilePanel', 'CodexPanel', 'AchievementsPanel', 'HowToPanel', 'EarlyUnlockPanel'];

const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
const U = (n: Node | null | undefined): UITransform | null => n ? n.getComponent(UITransform) : null;
function setSize(n: Node | null | undefined, w: number, h: number): void {
  if (!n) return; const u = U(n); if (!u) return;
  u.setContentSize(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
}
function at(page: Node | null, name: string, x: number, y: number, w?: number, h?: number): Node | null {
  const n = page?.getChildByName(name) ?? null; if (!n) return null;
  n.setPosition(x, y, 0); if (w !== undefined || h !== undefined) { const u = U(n); if (u) u.setContentSize(w ?? u.contentSize.width, h ?? u.contentSize.height); }
  return n;
}
function fitButtonLabels(root: Node): void {
  const walk = (n: Node): void => {
    const b = n.getComponent(Button);
    if (b) {
      const u = U(n); const label = n.getChildByName('Label'); const lu = U(label);
      if (u && lu) { lu.setContentSize(Math.max(24, u.contentSize.width - 18), Math.max(20, u.contentSize.height - 8)); const l = label?.getComponent(Label); if (l) l.overflow = Label.Overflow.SHRINK; }
    }
    for (const c of n.children) walk(c);
  };
  walk(root);
}
function backgroundExtent(page: Node | null, W: number, H: number): void {
  const g: any = page?.getComponent('cc.Graphics'); if (g && g.clear) { g.clear(); g.rect(-W / 2, -H / 2, W, H); g.fill(); }
}

function layoutBoot(p: Node | null, W: number, H: number, land: boolean): void {
  if (land) {
    at(p, 'Title', 0, H / 2 - 100, 620, 110); at(p, 'Kicker', 0, H / 2 - 170, 600, 40);
    at(p, 'Status', 0, H / 2 - 320, Math.min(640, W - 60), 180); at(p, 'RetryButton', 0, -H / 2 + 150, 360, 96);
    at(p, 'Hint', 0, -H / 2 + 40, 640, 70); return;
  }
  const s = clamp(H / 1280, 0.72, 1.18);
  at(p, 'Title', 0, 340 * s, 620, 110); at(p, 'Kicker', 0, 248 * s, 600, 40);
  at(p, 'Status', 0, 140 * s, 640, 200); at(p, 'RetryButton', 0, -120 * s, 360, 96); at(p, 'Hint', 0, -H / 2 + 130 * s, 640, 90);
}
export interface HomeLayoutRect { name: string; x: number; y: number; w: number; h: number; }

/** Pure top-left geometry plan for the Home page inside the live safe viewport.
 * The 64px atlas hero strip is placed by NativeSkin at safeTop+10 (portrait) or safeTop+6
 * (landscape); its bottom is therefore the top boundary for authored Home nodes. The
 * footer is pinned to the bottom safe area with a 44px margin, and every gap is solved from
 * the height that is actually left. Four menu rows on portrait (three 2-column rows plus one
 * centred row) and two rows on landscape are always placed between StartButton and Footer. */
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

function layoutHome(p: Node | null, W: number, H: number, land: boolean, safeTop = 0, safeBottom = 0): void {
  const menu = ['GrowthButton', 'AchievementsButton', 'CodexButton', 'HowToButton', 'ProfileButton', 'SettingsButton', 'EarlyUnlockButton'];
  for (const k of menu) { const n = p?.getChildByName(k); if (n) n.active = true; }
  for (const r of planHomeLayout(W, H, land, safeTop, safeBottom)) {
    at(p, r.name, r.x + r.w / 2 - W / 2, H / 2 - r.y - r.h / 2, r.w, r.h);
  }
}
function layoutStage(p: Node | null, W: number, H: number, land: boolean): void {
  if (land) {
    at(p, 'BackButton', -W / 2 + 72, H / 2 - 44, 130, 56); at(p, 'Title', 0, H / 2 - 70, 600, 80);
    at(p, 'Hint', 0, -H / 2 + 62, 640, 90);
    const topEdge = H / 2 - 70 - 40 - 22; const hintTop = -H / 2 + 62 + 45;
    const avail = topEdge - hintTop; const gap = 22; const cw = Math.min(400, (W - 48 - 2 * gap) / 3);
    const ch = Math.min(270, Math.max(140, avail - 30)); const block = ch;
    const startTop = topEdge - Math.max(0, (avail - block) / 2);
    for (let i = 0; i < 3; i += 1) at(p, 'StageButton' + i, (i - 1) * (cw + gap), startTop - ch / 2, cw, ch);
    return;
  }
  const s = clamp(H / 1280, 0.72, 1.18);
  at(p, 'BackButton', -272, 568 * s, 130, 64); at(p, 'Title', 0, 490 * s, 600, 80); at(p, 'Hint', 0, -H / 2 + 300 * s, 640, 120);
  const topEdge = 490 * s - 65; const hintTop = -H / 2 + 300 * s + 60; const avail = topEdge - hintTop;
  const gap = clamp((avail - 300) / 4, 10, 44); let ch = Math.min(156, Math.floor((avail - 2 * gap) / 3));
  let block = 3 * ch + 2 * gap; let startTop = topEdge - Math.max(0, (avail - block) / 2);
  for (let i = 0; i < 3; i += 1) at(p, 'StageButton' + i, 0, startTop - ch / 2 - i * (ch + gap), Math.min(620, W - 80), ch);
}
function layoutHero(p: Node | null, W: number, H: number, land: boolean): void {
  if (land) {
    at(p, 'BackButton', -W / 2 + 72, H / 2 - 44, 130, 56); at(p, 'Title', 0, H / 2 - 62, 600, 70);
    const confirmY = -H / 2 + 64; at(p, 'ConfirmButton', 0, confirmY, Math.min(480, W - 60), 76);
    const hintH = 46; const hintY = confirmY + 38 + 8 + hintH / 2; at(p, 'Hint', 0, hintY, Math.min(660, W - 60), hintH);
    const topEdge = H / 2 - 95; const hintTop = hintY + hintH / 2; const avail = topEdge - hintTop;
    const gapY = 12; const ch = Math.min(190, Math.floor((avail - gapY) / 2));
    const gapX = 16; const cw = Math.min(360, (W - 40 - 2 * gapX) / 3); const block = 2 * ch + gapY;
    const startTop = topEdge - Math.max(0, (avail - block) / 2);
    for (let i = 0; i < 6; i += 1) { const col = i % 3; const row = Math.floor(i / 3); at(p, 'HeroButton' + i, (col - 1) * (cw + gapX), startTop - ch / 2 - row * (ch + gapY), cw, ch); }
    return;
  }
  const s = clamp(H / 1280, 0.72, 1.18);
  at(p, 'BackButton', -272, 568 * s, 130, 64); at(p, 'Title', 0, H / 2 - 130 * s, 600, 70);
  const confirmY = -H / 2 + 330 * s; at(p, 'ConfirmButton', 0, confirmY, Math.min(480, W - 60), 96);
  const hintH = Math.round(90 * Math.min(1, s)); const hintY = confirmY + 48 + 8 + hintH / 2; at(p, 'Hint', 0, hintY, Math.min(660, W - 40), hintH);
  const topEdge = H / 2 - 130 * s - 58; const btn = Math.min(150, Math.floor((topEdge - (hintY + hintH / 2) - 2 * 14) / 3));
  const rowH = Math.max(84, btn); const gapY = clamp((topEdge - (hintY + hintH / 2) - 3 * rowH) / 2, 10, 38);
  const gapX = clamp((W - 40 - 2 * 312) / 3, 12, 36); const cw = Math.min(312, (W - 40 - gapX) / 2);
  for (let i = 0; i < 6; i += 1) { const col = i % 2; const row = Math.floor(i / 2); at(p, 'HeroButton' + i, col === 0 ? -(cw / 2 + gapX / 2) : (cw / 2 + gapX / 2), topEdge - rowH / 2 - row * (rowH + gapY), cw, rowH); }
}
function layoutLoading(p: Node | null, W: number, H: number, land: boolean): void {
  if (land) { at(p, 'Title', 0, H / 2 - 100, 640, 70); at(p, 'Hint', 0, H / 2 - 260, 640, 160); at(p, 'BackButton', 0, -H / 2 + 80, 280, 80); return; }
  const s = clamp(H / 1280, 0.72, 1.18);
  at(p, 'Title', 0, H / 2 - 130 * s, 640, 70); at(p, 'Hint', 0, H / 2 - 285 * s, 640, 150); at(p, 'BackButton', 0, -H / 2 + 480 * s, 280, 80);
}
function layoutBattleHud(p: Node | null, W: number, H: number, land: boolean): void {
  const top = land ? 30 : 58; const gap = land ? 42 : 54; const y1 = H / 2 - top; const y2 = y1 - gap; const y3 = y2 - (land ? 42 : 46); const y4 = y3 - (land ? 46 : 60); const y5 = y4 - (land ? 75 : 112);
  const hpW = Math.min(300, Math.max(170, Math.floor(W * 0.30))); const hpX = -W / 2 + 24 + hpW / 2;
  at(p, 'HpLabel', hpX, y1, hpW, land ? 36 : 44);
  at(p, 'TimerLabel', 0, y1, 180, land ? 40 : 48);
  at(p, 'PauseButton', W / 2 - 24 - 52.5, y1, 105, land ? 46 : 56);
  const lvlX = -W / 2 + 24 + 165; at(p, 'LevelLabel', lvlX, y2, 330, 36);
  at(p, 'KillsLabel', W / 2 - 24 - 125, y2, 250, 36);
  at(p, 'GoldLabel', -W / 2 + 24 + 140, y3, 280, 36);
  at(p, 'WeaponLabel', 0, y4, Math.min(660, W - 40), land ? 56 : 70);
  at(p, 'AnnounceLabel', 0, y5, Math.min(660, W - 40), 60);
  const barH = land ? 186 : 226; const g: any = p?.getComponent('cc.Graphics');
  if (g && g.clear) { g.clear(); g.fillColor = (g.fillColor?.clone?.() ?? g.fillColor); g.rect(-W / 2, H / 2 - barH, W, barH); g.fill(); }
}
function layoutUpgrade(p: Node | null, W: number, H: number, land: boolean): void {
  const cols = land && W >= 1100;
  if (land) {
    at(p, 'Title', 0, H / 2 - 48, 640, 64);
    const hintY = -H / 2 + 24; at(p, 'Hint', 0, hintY, Math.min(660, W - 40), 48);
    const btnY = -H / 2 + 104; const btnH = 72; at(p, 'RerollButton', -170, btnY, 300, btnH); at(p, 'SkipButton', 170, btnY, 300, btnH);
    const topEdge = H / 2 - 90; const bottomEdge = btnY + btnH / 2 + 14; const avail = topEdge - bottomEdge;
    if (cols) {
      const gap = 20; const cw = Math.min(420, (W - 40 - 2 * gap) / 3); const ch = Math.min(350, Math.max(150, avail - 24));
      const startTop = topEdge - Math.max(0, (avail - ch) / 2);
      for (let i = 0; i < 3; i += 1) at(p, 'CardButton' + i, (i - 1) * (cw + gap), startTop - ch / 2, cw, ch);
    } else {
      const gap = 10; const ch = Math.floor((avail - 2 * gap) / 3); const cw = Math.min(640, W - 80);
      for (let i = 0; i < 3; i += 1) at(p, 'CardButton' + i, 0, topEdge - ch / 2 - i * (ch + gap), cw, ch);
    }
    return;
  }
  const s = clamp(H / 1280, 0.72, 1.18);
  const titleY = H / 2 - 130 * s; at(p, 'Title', 0, titleY, 640, 70);
  const hintY = -H / 2 + 160 * s; at(p, 'Hint', 0, hintY, Math.min(660, W - 40), 60);
  const btnY = -H / 2 + 270 * s; at(p, 'RerollButton', -170, btnY, 300, 86); at(p, 'SkipButton', 170, btnY, 300, 86);
  const topEdge = titleY - (H >= 1200 ? 70 : 50); const bottomEdge = btnY + 43 + 16; const avail = topEdge - bottomEdge;
  const gap = clamp((avail - 3 * 190) / 2, 10, 30); const ch = Math.min(190, Math.floor((avail - 2 * gap) / 3));
  const block = 3 * ch + 2 * gap; const startTop = topEdge - Math.max(0, (avail - block) / 2);
  for (let i = 0; i < 3; i += 1) at(p, 'CardButton' + i, 0, startTop - ch / 2 - i * (ch + gap), Math.min(640, W - 40), ch);
}
function layoutChest(p: Node | null, W: number, H: number, land: boolean): void {
  if (land) { at(p, 'Title', 0, H / 2 - 82, 640, 70); at(p, 'Body', 0, H / 2 - 280, Math.min(640, W - 60), 220); at(p, 'ConfirmButton', 0, -H / 2 + 95, Math.min(420, W - 80), 88); return; }
  const s = clamp(H / 1280, 0.72, 1.18);
  at(p, 'Title', 0, 260 * s, 640, 80); at(p, 'Body', 0, 40 * s, 640, clamp(300 * s, 200, 300)); at(p, 'ConfirmButton', 0, -250 * s, 420, 100);
}
function layoutPause(p: Node | null, W: number, H: number, land: boolean): void {
  const s = land ? 0.72 : clamp(H / 1280, 0.72, 1.18);
  const titleY = 260 * s; const resumeY = titleY - 155 * (land ? 0.82 : 1); const homeY = resumeY - 118 * (land ? 0.82 : 1); const hintY = homeY - 120 * (land ? 0.82 : 1);
  at(p, 'Title', 0, titleY, 600, 90); at(p, 'ResumeButton', 0, resumeY, 400, land ? 78 : 96); at(p, 'HomeButton', 0, homeY, 400, land ? 78 : 96); at(p, 'Hint', 0, hintY, 640, 60);
}
function layoutSettlement(p: Node | null, W: number, H: number, land: boolean): void {
  if (land) {
    at(p, 'Title', 0, H / 2 - 58, 640, 72);
    at(p, 'AgainButton', 0, -H / 2 + 215, Math.min(440, W - 60), 88); at(p, 'HomeButton', 0, -H / 2 + 115, Math.min(440, W - 60), 88); at(p, 'RetryButton', 0, -H / 2 + 32, Math.min(440, W - 60), 64);
    const titleBottom = H / 2 - 58 - 36; const againTop = -H / 2 + 215 + 44; const bodyH = Math.min(320, Math.max(160, titleBottom - againTop - 28)); at(p, 'Body', 0, titleBottom - 10 - bodyH / 2, Math.min(620, W - 60), bodyH); return;
  }
  const titleY = Math.min(430, H * 0.30); at(p, 'Title', 0, titleY, 640, 90);
  at(p, 'AgainButton', 0, -H / 2 + 390, 440, 100); at(p, 'HomeButton', 0, -H / 2 + 260, 440, 100); at(p, 'RetryButton', 0, -H / 2 + 145, 440, 84);
  const titleBottom = titleY - 45; const againTop = -H / 2 + 390 + 50; const bodyH = Math.min(360, Math.max(170, titleBottom - againTop - 26));
  at(p, 'Body', 0, titleBottom - 12 - bodyH / 2, Math.min(620, W - 40), bodyH);
}
function layoutModal(panel: Node | null, kinds: Array<{ name: string; h: number; gapAfter: number; w?: number }>, W: number, H: number): void {
  if (!panel) return; setSize(panel, W, H);
  const total = kinds.reduce((s, k) => s + k.h + k.gapAfter, 0) - (kinds[kinds.length - 1]?.gapAfter ?? 0);
  let cursor = H * 0.035 + total / 2;
  for (const k of kinds) { at(panel, k.name, 0, cursor - k.h / 2, Math.min(k.w ?? 620, W - 40), k.h); cursor -= k.h + k.gapAfter; }
}
function layoutAuxPanel(panel: Node | null, _title: string, W: number, H: number, _land: boolean): void {
  // NativeSkin owns all interior geometry of auxiliary panels (icons, tab strip, list rows,
  // button rhythm and landscape columns). NativePageLayout only sizes the host root.
  if (panel) setSize(panel, W, H);
}
function layoutAuxModal(panel: Node | null, W: number, H: number): void {
  // NativeSkin owns the shared aux modal interior (title/body/primary/secondary rhythm).
  if (panel) setSize(panel, W, H);
}

export function layoutNativeScene(roots: { uiLayer: Node; modalLayer: Node }, vp: NativeViewport): void {
  const W = vp.width, H = vp.height; const land = vp.landscape;
  for (const layer of [roots.uiLayer, roots.modalLayer]) { const u = U(layer); if (u) u.setContentSize(W, H); }
  const page = (name: string): Node | null => roots.uiLayer.getChildByName(name) ?? null;
  for (const name of MAIN_PAGES) { const p = page(name); if (p) { setSize(p, W, H); p.setPosition(0, 0, 0); } }
  layoutBoot(page('BootPage'), W, H, land); layoutHome(page('HomePage'), W, H, land, vp.safeTop, vp.safeBottom); layoutStage(page('StagePage'), W, H, land); layoutHero(page('HeroPage'), W, H, land);
  layoutLoading(page('LoadingPage'), W, H, land); layoutBattleHud(page('BattleHud'), W, H, land); layoutUpgrade(page('UpgradePage'), W, H, land); layoutChest(page('ChestPage'), W, H, land); layoutPause(page('PausePage'), W, H, land); layoutSettlement(page('SettlementPage'), W, H, land);
  for (const name of MAIN_PAGES) { const p = page(name); if (p) fitButtonLabels(p); }
  const death = roots.modalLayer.getChildByName('DeathOfferPanel') ?? null;
  layoutModal(death, [{ name: 'Title', h: 86, gapAfter: 16, w: 640 }, { name: 'Body', h: 200, gapAfter: 22, w: 600 }, { name: 'ReviveButton', h: 96, gapAfter: 14, w: 440 }, { name: 'GiveUpButton', h: 96, gapAfter: 0, w: 440 }], W, H);
  const victory = roots.modalLayer.getChildByName('VictoryChoicePanel') ?? null;
  layoutModal(victory, [{ name: 'Title', h: 84, gapAfter: 12, w: 640 }, { name: 'Body', h: 280, gapAfter: 18, w: 640 }, { name: 'ContinueEndlessButton', h: 96, gapAfter: 12, w: 480 }, { name: 'EndRunButton', h: 96, gapAfter: 0, w: 480 }], W, H);
  const revive = roots.modalLayer.getChildByName('ReviveConfirmPanel') ?? null;
  layoutModal(revive, [{ name: 'Title', h: 84, gapAfter: 12, w: 640 }, { name: 'Body', h: 250, gapAfter: 18, w: 620 }, { name: 'ConfirmReviveButton', h: 96, gapAfter: 12, w: 480 }, { name: 'CancelReviveButton', h: 96, gapAfter: 0, w: 480 }], W, H);
  const toast = roots.modalLayer.getChildByName('ToastLabel'); if (toast) { setSize(toast, Math.min(620, W - 40), 60); toast.setPosition(0, -H / 2 + 70, 0); }
  for (const m of [death, victory, revive]) if (m) fitButtonLabels(m);
  const auxHost = roots.uiLayer.getChildByName('AuxPagesHost') ?? null;
  if (auxHost) {
    setSize(auxHost, W, H); auxHost.setPosition(0, 0, 0);
    for (const name of AUX_PANELS) layoutAuxPanel(auxHost.getChildByName(name), name, W, H, land);
    layoutAuxModal(auxHost.getChildByName('AuxModal'), W, H);
  }
}
