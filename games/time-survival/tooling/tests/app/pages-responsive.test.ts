/** Responsive layout tests for UI14 upgrade, UI15 chest, UI16 pause, UI12 loading and UI17 settlement.
 * Pure headless: recording Canvas2D double + the real viewport store + the real page renderers. */
import { describe, it, expect, afterEach } from 'vitest';
import { Draw } from '../../../cocos/time-survival/assets/scripts/app/draw';
import { UI } from '../../../cocos/time-survival/assets/scripts/ui/canvas-kit';
import { computeViewport, setViewport, resetViewport, type ViewportFrame, type InsetsPx } from '../../../cocos/time-survival/assets/scripts/ui/viewport';
import {
  renderUpgrade, upgradeLayout, UPGRADE_BAR_H, renderChest, chestContentHeight, chestLayout, renderPause, pauseLayout,
  upgradeCardIconQuery,
} from '../../../cocos/time-survival/assets/scripts/app/pagesBattle';
import {
  renderLoading, loadingLayout, renderSettlement, settlementContentHeight, settlementLayout,
} from '../../../cocos/time-survival/assets/scripts/app/pagesRun';
import { heroIconQuery, weaponIconQuery, passiveIconQuery, chestIconQuery, uiIconQuery, achievementIconQuery } from '../../../cocos/time-survival/assets/scripts/app/runtimeIcons';
import { achievementName, weaponNameForHero, passiveName } from '../../../cocos/time-survival/assets/scripts/app/i18n';

type Rect = { x: number; y: number; w: number; h: number };
type Clip = Rect | null;
interface RecText { text: string; x: number; y: number; size: number; weight: string; align: string; color: unknown; left: number; right: number; top: number; bottom: number; clip: Clip }

/** Minimal Canvas2D double: real font-size text metrics (CJK = 1em, ASCII = 0.56em, space = 0.3em), clip-aware text records. */
class PageCtx {
  fillStyle: any = '#000'; strokeStyle: any = '#000'; font = '400 16px sans-serif';
  textAlign: any = 'left'; textBaseline: any = 'middle'; lineWidth = 1; lineCap: any = 'butt'; lineJoin: any = 'miter'; globalAlpha = 1;
  readonly texts: RecText[] = []; readonly fills: Rect[] = [];
  private path: Clip = null; private clipRect: Clip = null; private stack: any[] = [];
  save(): void { this.stack.push({ fillStyle: this.fillStyle, strokeStyle: this.strokeStyle, font: this.font, textAlign: this.textAlign, textBaseline: this.textBaseline, lineWidth: this.lineWidth, lineCap: this.lineCap, lineJoin: this.lineJoin, globalAlpha: this.globalAlpha, clipRect: this.clipRect }); }
  restore(): void { const s = this.stack.pop(); if (!s) return; this.fillStyle = s.fillStyle; this.strokeStyle = s.strokeStyle; this.font = s.font; this.textAlign = s.textAlign; this.textBaseline = s.textBaseline; this.lineWidth = s.lineWidth; this.lineCap = s.lineCap; this.lineJoin = s.lineJoin; this.globalAlpha = s.globalAlpha; this.clipRect = s.clipRect; }
  private _size(): number { const m = /(\d+(?:\.\d+)?)px/.exec(this.font); return m ? Number(m[1]) : 16; }
  private _measure(text: string): number { const size = this._size(); let w = 0; for (const ch of Array.from(String(text))) { const c = ch.codePointAt(0) ?? 0; w += c > 255 ? size : ch === ' ' ? size * 0.3 : size * 0.56; } return w; }
  measureText(text: string): { width: number } { return { width: this._measure(text) }; }
  beginPath(): void {} closePath(): void {} moveTo(): void {} lineTo(): void {} arc(): void {} arcTo(): void {} bezierCurveTo(): void {} quadraticCurveTo(): void {}
  rect(x: number, y: number, w: number, h: number): void { this.path = { x, y, w, h }; }
  clip(): void { if (this.path) this.clipRect = { ...this.path }; }
  fill(): void {} stroke(): void {} strokeRect(): void {}
  fillRect(x: number, y: number, w: number, h: number): void { this.fills.push({ x, y, w, h }); }
  fillText(text: string, x: number, y: number, maxWidth?: number): void {
    const size = this._size(); const natural = this._measure(text); const width = maxWidth !== undefined ? Math.min(natural, maxWidth) : natural;
    const align = String(this.textAlign); const left = align === 'center' ? x - width / 2 : align === 'right' || align === 'end' ? x - width : x;
    this.texts.push({ text: String(text), x, y, size, weight: this.font.split(' ')[0] ?? '400', align, color: this.fillStyle, left, right: left + width, top: y - size / 2, bottom: y + size / 2, clip: this.clipRect ? { ...this.clipRect } : null });
  }
  strokeText(): void {}
  createLinearGradient(): any { return { addColorStop(): void {} }; }
  createRadialGradient(): any { return { addColorStop(): void {} }; }
  setLineDash(): void {} translate(): void {} rotate(): void {} scale(): void {}
}

const W = 720;
const NOW = 50_000;
const INSETS0: InsetsPx = { top: 0, right: 0, bottom: 0, left: 0 };
function manualFrame(H: number, TOP: number, SB: number): ViewportFrame {
  return { cssWidth: 360, cssHeight: 640, dpr: 1, width: W, height: H, scale: 0.5, offsetX: 0, offsetY: 0, safeTop: TOP, safeBottom: SB, presented: false };
}
const DEVICES: Array<{ name: string; frame: ViewportFrame }> = [
  { name: '360x640', frame: computeViewport(360, 640, INSETS0) },
  { name: '390x844', frame: computeViewport(390, 844, INSETS0) },
  { name: '412x915', frame: computeViewport(412, 915, INSETS0) },
  { name: '360x800', frame: computeViewport(360, 800, INSETS0) },
  { name: '768x1024', frame: computeViewport(768, 1024, INSETS0) },
  { name: '360x640 safeTop80', frame: computeViewport(360, 640, { top: 34, right: 0, bottom: 20, left: 0 }) },
  { name: '768x1024 safeTop80', frame: computeViewport(768, 1024, { top: 72.5, right: 0, bottom: 20, left: 0 }) },
  { name: 'landscape 1280x720', frame: computeViewport(1280, 720, INSETS0) },
];
const EXTREMES: Array<{ name: string; frame: ViewportFrame }> = [
  { name: 'H900 TOP80 SB34', frame: manualFrame(900, 80, 34) },
  { name: 'H880 TOP180 SB120', frame: manualFrame(880, 180, 120) },
  { name: 'H1900 TOP180 SB120', frame: manualFrame(1900, 180, 120) },
  { name: 'H960 TOP80 SB31', frame: manualFrame(960, 80, 31) },
  { name: 'H1280 TOP80 SB52', frame: manualFrame(1280, 80, 52) },
];
const FRAMES = [...DEVICES, ...EXTREMES];
afterEach(() => { resetViewport(); });

function paint(frame: ViewportFrame, render: (d: Draw, now: number) => void, now = NOW) {
  setViewport(frame); const ctx = new PageCtx(); const d = new Draw(ctx as any); d.beginFrame(now, false); render(d, now); return { ctx, d };
}
function rg(d: Draw, id: string) { const r = d.regions.find(x => x.id === id); if (!r) throw new Error('missing region ' + id); return r; }
function visible(r: { rect: Rect; clip?: Rect }): Rect | null {
  const c = r.clip; if (!c) return { ...r.rect };
  const x1 = Math.max(r.rect.x, c.x), y1 = Math.max(r.rect.y, c.y), x2 = Math.min(r.rect.x + r.rect.w, c.x + c.w), y2 = Math.min(r.rect.y + r.rect.h, c.y + c.h);
  return x2 <= x1 || y2 <= y1 ? null : { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}
function overlap(a: Rect, b: Rect): boolean { return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y; }
function inside(r: Rect, H: number): boolean { return r.x >= -0.51 && r.y >= -0.51 && r.x + r.w <= W + 0.51 && r.y + r.h <= H + 0.51; }
function expectOnScreenTexts(ctx: PageCtx, H: number, label: string): void {
  for (const t of ctx.texts) { if (t.clip) continue; expect(t.left, label + ' text left: ' + t.text).toBeGreaterThanOrEqual(-0.51); expect(t.right, label + ' text right: ' + t.text).toBeLessThanOrEqual(W + 0.51); expect(t.top, label + ' text top: ' + t.text).toBeGreaterThanOrEqual(-0.51); expect(t.bottom, label + ' text bottom: ' + t.text).toBeLessThanOrEqual(H + 0.51); }
}
function expectRegionsInside(d: Draw, H: number, label: string): void {
  for (const r of d.regions) { const vis = visible(r); expect(vis, label + ' visible ' + r.id).not.toBeNull(); expect(inside(vis!, H), label + ' inside ' + r.id + ' ' + JSON.stringify(vis)).toBe(true); }
}

// ---------- UI14 upgrade ----------
function makeUpgradeApp(now: number, over: any = {}) {
  const calls: string[] = [];
  const card = (key: string, kind: string, itemId: string | null, tag = 'upgrade') => ({ key, kind, itemId, tag, nextLevel: 2, description: '提升该武器等级，增加伤害并扩大攻击范围。' });
  const app: any = {
    calls, scrollOffsets: {},
    snap: {
      heroId: 'C01', status: 'upgrade',
      player: { level: 7, resources: { reroll: over.reroll ?? 2, skip: over.skip ?? 2, banish: over.banish ?? 1 }, weapons: [{ id: 'W01', level: 3 }], passives: [] },
      cards: over.cards ?? [card('card-a', 'weapon', 'W01'), card('card-b', 'passive', 'P01'), card('card-c', 'heal', null, 'supply')],
      tutorialSeenIds: over.tutorialSeenIds ?? ['tutorial_upgrade_cards'],
      pendingUpgrades: 1, rerollCost: 2, skipRefund: 20,
    },
    upgradeUi: { openedAt: now - 500, tutorialAt: now - 500, lockUntil: over.lockUntil ?? now - 500, rerollLockUntil: 0, selecting: false },
    chooseUpgrade: (k: string, i: number) => calls.push('choose:' + k + ':' + i),
    banishUpgrade: (k: string, i: number) => calls.push('banish:' + k + ':' + i),
    rerollUpgrade: () => calls.push('reroll'), skipUpgrade: () => calls.push('skip'),
    weaponCfg: () => null,
  };
  return app;
}

describe('UI14 upgrade responsive layout', () => {
  it('keeps all three cards, banish targets and the bottom action bar on-screen for every frame', () => {
    for (const { name, frame } of FRAMES) {
      const H = frame.height; const app = makeUpgradeApp(NOW);
      const { ctx, d } = paint(frame, (draw, now) => renderUpgrade(app, draw, now));
      const ids = d.regions.map(r => r.id);
      for (const i of [0, 1, 2]) { expect(ids, name).toContain('ui14_card_' + i); expect(ids, name).toContain('ui14_banish_' + i); }
      expect(ids, name).toContain('ui14_reroll'); expect(ids, name).toContain('ui14_skip');
      expectRegionsInside(d, H, name);
      expectOnScreenTexts(ctx, H, name);
      const barTop = H - frame.safeBottom - UPGRADE_BAR_H;
      for (const id of ['ui14_reroll', 'ui14_skip']) {
        const b = rg(d, id); expect(b.rect.y, name + ' ' + id).toBeGreaterThanOrEqual(barTop);
        expect(b.rect.y + b.rect.h, name + ' ' + id).toBeLessThanOrEqual(H - frame.safeBottom);
        expect(H - frame.safeBottom - (b.rect.y + b.rect.h), name + ' safe bottom gap').toBeLessThanOrEqual(24);
      }
      for (const r of d.regions.filter(x => x.id.startsWith('ui14_card_') || x.id.startsWith('ui14_banish_'))) {
        const vis = visible(r)!; for (const id of ['ui14_reroll', 'ui14_skip']) expect(overlap(vis, rg(d, id).rect), name + ' overlap ' + r.id + ' ' + id).toBe(false);
        expect(vis.y + vis.h, name + ' ' + r.id + ' above bottom safe').toBeLessThanOrEqual(H - frame.safeBottom);
      }
      const geo = upgradeLayout(H, frame.safeTop, frame.safeBottom, 3, false, 0);
      if (!geo.dense) expect(geo.cardH, name).toBe(176);
      expect(geo.cardH, name).toBeGreaterThanOrEqual(140);
      if (!geo.scroll) expect(geo.cardRects[2]!.y + geo.cardRects[2]!.h, name).toBeLessThanOrEqual(geo.barTop - 12 + 0.01);
      else expect(geo.scroll.maxOffset, name).toBeGreaterThan(0);
    }
  });

  it('does not stretch the 176px cards on tall screens (H960, H1280, H1600, H1900)', () => {
    for (const f of [manualFrame(960, 80, 31), manualFrame(1280, 24, 16), manualFrame(1600, 24, 16), manualFrame(1900, 180, 120)]) {
      const g = upgradeLayout(f.height, f.safeTop, f.safeBottom, 3, false, 0); expect(g.cardH).toBe(176); expect(g.dense).toBe(false); expect(g.scroll).toBeNull();
      const app = makeUpgradeApp(NOW); const { ctx, d } = paint(f, (draw, now) => renderUpgrade(app, draw, now));
      for (const i of [0, 1, 2]) expect(rg(d, 'ui14_card_' + i).rect.h).toBe(176);
      expectOnScreenTexts(ctx, f.height, 'tall ' + f.height);
    }
  });

  it('fits the tight H900 safe-top-80 viewport without scroll and stays inside the action bar', () => {
    const frame = manualFrame(900, 80, 34); const g = upgradeLayout(900, 80, 34, 3, false, 0);
    expect(g.dense).toBe(true); expect(g.scroll).toBeNull(); expect(g.cardH).toBeGreaterThanOrEqual(140); expect(g.cardH).toBeLessThan(176);
    expect(g.cardRects[2]!.y + g.cardRects[2]!.h).toBeLessThanOrEqual(g.barTop - 12);
    const app = makeUpgradeApp(NOW); const { ctx, d } = paint(frame, (draw, now) => renderUpgrade(app, draw, now));
    expect(d.scrolls.length).toBe(0); expectRegionsInside(d, 900, 'H900'); expectOnScreenTexts(ctx, 900, 'H900');
    expect(g.barTop).toBe(900 - 34 - UPGRADE_BAR_H);
  });

  it('falls back to a clipped, clamped scroll when safe areas leave too little room (H880 TOP180 SB120)', () => {
    const frame = manualFrame(880, 180, 120); const g = upgradeLayout(880, 180, 120, 3, false, 0);
    expect(g.scroll).not.toBeNull(); expect(g.scroll!.contentHeight).toBe(g.cardH * 3 + g.gap * 2);
    expect(g.scroll!.maxOffset).toBeGreaterThan(0); expect(g.scroll!.rect.y).toBe(g.cardsTop); expect(g.scroll!.rect.y + g.scroll!.rect.h).toBe(g.cardsBottom);
    expect(g.cardsBottom).toBeLessThanOrEqual(g.barTop - 12);
    const app = makeUpgradeApp(NOW); paint(frame, (draw, now) => renderUpgrade(app, draw, now));
    app.scrollOffsets['UI14_scroll'] = 99999;
    const { d } = paint(frame, (draw, now) => renderUpgrade(app, draw, now));
    expect(app.scrollOffsets['UI14_scroll']).toBe(g.scroll!.maxOffset);
    expect(d.scrolls.find(s => s.id === 'UI14_scroll')).toBeTruthy();
    expect(d.scrolls.find(s => s.id === 'UI14_scroll')!.contentHeight).toBe(g.scroll!.contentHeight);
    for (const i of [0, 1, 2]) { const r = d.regions.find(x => x.id === 'ui14_card_' + i)!; expect(r.clip).toEqual(g.scroll!.rect); }
    for (const r of d.regions) { const vis = visible(r); if (!vis) { expect(r.clip, 'only scroll-clipped regions may vanish: ' + r.id).toEqual(g.scroll!.rect); } else expect(inside(vis, 880), 'H880 scrolled inside ' + r.id + ' ' + JSON.stringify(vis)).toBe(true); }
    const card2 = rg(d, 'ui14_card_2'); expect(card2.rect.y + card2.rect.h).toBeLessThanOrEqual(g.cardsBottom + 0.01);
    const shown2 = visible(card2)!; expect(shown2.h).toBe(g.cardH); expect(shown2.y + shown2.h).toBeCloseTo(g.cardsBottom, 5);
  });

  it('resets UI14 scroll when a new upgrade opens and honours tutorial strip space at H900', () => {
    const frame = manualFrame(880, 180, 120); const app = makeUpgradeApp(NOW);
    paint(frame, (draw, now) => renderUpgrade(app, draw, now)); app.scrollOffsets['UI14_scroll'] = 50;
    paint(frame, (draw, now) => renderUpgrade(app, draw, now)); expect(app.scrollOffsets['UI14_scroll']).toBe(50);
    app.upgradeUi.openedAt = NOW + 10;
    paint(frame, (draw, now) => renderUpgrade(app, draw, now)); expect(app.scrollOffsets['UI14_scroll']).toBe(0);
    const tutorialApp = makeUpgradeApp(NOW, { tutorialSeenIds: [] });
    const g = upgradeLayout(900, 80, 34, 3, true, 0); expect(g.tutorial).toEqual({ x: 40, y: 156, w: 640, h: 88 }); expect(g.cardsTop).toBe(80 + 174);
    expect(g.scroll).toBeNull(); expect(g.cardRects[2]!.y + g.cardRects[2]!.h).toBeLessThanOrEqual(g.barTop - 12);
    const tutFrame = manualFrame(900, 80, 34);
    const { ctx, d } = paint(tutFrame, (draw, now) => renderUpgrade(tutorialApp, draw, now));
    expect(ctx.texts.some(t => t.text.includes('选一张牌'))).toBe(true); expectOnScreenTexts(ctx, 900, 'H900 tutorial'); expectRegionsInside(d, 900, 'H900 tutorial');
    const tall = upgradeLayout(1280, 24, 16, 3, true, 0); expect(tall.tutorial).toEqual({ x: 40, y: 100, w: 640, h: 88 }); expect(tall.cardsTop).toBe(24 + 174); expect(tall.scroll).toBeNull();
  });

  it('keeps the 180ms guard: locked frames expose no card hit regions, unlocked frames do', () => {
    const frame = manualFrame(1280, 24, 16);
    const locked = makeUpgradeApp(NOW, { lockUntil: NOW + 1 });
    const a = paint(frame, (draw, now) => renderUpgrade(locked, draw, now));
    expect(a.d.regions.map(r => r.id)).toEqual([]);
    const boundary = makeUpgradeApp(NOW, { lockUntil: NOW });
    const b = paint(frame, (draw, now) => renderUpgrade(boundary, draw, now));
    expect(b.d.regions.map(r => r.id)).toContain('ui14_card_0');
    expect(b.d.regions.map(r => r.id)).toContain('ui14_reroll'); expect(b.d.regions.map(r => r.id)).toContain('ui14_skip');
    rg(b.d, 'ui14_card_0').onUp!(); expect(boundary.calls).toContain('choose:card-a:0');
    rg(b.d, 'ui14_banish_1').onUp!(); expect(boundary.calls).toContain('banish:card-b:1');
    rg(b.d, 'ui14_reroll').onUp!(); expect(boundary.calls).toContain('reroll');
    rg(b.d, 'ui14_skip').onUp!(); expect(boundary.calls).toContain('skip');
  });

  it('hides reroll/skip hit regions when resources are exhausted', () => {
    const frame = manualFrame(1280, 24, 16); const app = makeUpgradeApp(NOW, { reroll: 0, skip: 0, banish: 0 });
    const { d } = paint(frame, (draw, now) => renderUpgrade(app, draw, now)); const ids = d.regions.map(r => r.id);
    expect(ids).not.toContain('ui14_reroll'); expect(ids).not.toContain('ui14_skip'); expect(ids).toContain('ui14_card_0');
  });

  it('reflows immediately when the viewport changes (no reload)', () => {
    const app = makeUpgradeApp(NOW); const fA = computeViewport(360, 640, INSETS0); const fB = computeViewport(390, 844, INSETS0);
    const a = paint(fA, (draw, now) => renderUpgrade(app, draw, now)); const yA = rg(a.d, 'ui14_card_0').rect.y;
    const b = paint(fB, (draw, now) => renderUpgrade(app, draw, now)); const yB = rg(b.d, 'ui14_card_0').rect.y;
    expect(UI.height).toBe(fB.height); expect(fB.height).toBe(1558); expect(yB).toBeGreaterThan(yA);
    expect(rg(b.d, 'ui14_card_0').rect.h).toBe(176); expectOnScreenTexts(b.ctx, fB.height, 'live 1558');
  });
});

// ---------- UI15 chest ----------
function makeChestApp(now: number, res: any = {}, over: any = {}) {
  const calls: string[] = [];
  const app: any = {
    calls, scrollOffsets: {},
    snap: { heroId: 'C01', chestResult: { chestId: '', kind: 'CHEST01', evolutions: [], upgrades: [], goldConversions: 0, extraText: [], ...res } },
    chestUi: { openedAt: now - 100, lockUntil: over.lockUntil ?? now - 100, confirmLockUntil: over.confirmLockUntil ?? now - 100, confirming: over.confirming ?? false },
    confirmChestOnce: () => calls.push('confirm'),
  };
  return app;
}
const HEAVY = { kind: 'CHEST02', evolutions: [{ from: 'W01', to: 'WE01' }, { from: 'W08', to: 'WE08' }], upgrades: [{ itemId: 'P01', level: 2 }, { itemId: 'W02', level: 4 }, { itemId: 'P03', level: 1 }], goldConversions: 33, extraText: ['额外提示一', '额外提示二'] };
const MODERATE = { evolutions: [{ from: 'W01', to: 'WE01' }], upgrades: [{ itemId: 'P01', level: 2 }] };

describe('UI15 chest responsive layout', () => {
  it('keeps the single panel inside the safe area with a fixed header/footer and no overlapping regions', () => {
    for (const { name, frame } of FRAMES) {
      const app = makeChestApp(NOW, MODERATE); const { ctx, d } = paint(frame, (draw, now) => renderChest(app, draw, now));
      const g = chestLayout(frame.height, frame.safeTop, frame.safeBottom, chestContentHeight({ evos: 1, ups: 1, gold: 0, extras: 0 }), 0);
      expect(g.py, name).toBeGreaterThanOrEqual(frame.safeTop); expect(g.py + g.ph, name).toBeLessThanOrEqual(frame.height - frame.safeBottom);
      expect(g.confirm.y + g.confirm.h).toBeLessThanOrEqual(g.py + g.ph); expect(g.scrollRect.y + g.scrollRect.h).toBeLessThanOrEqual(g.confirm.y);
      expect(g.scrollRect.y, name).toBeGreaterThanOrEqual(g.py + 108);
      expect(d.regions.map(r => r.id), name).toEqual(['ui15_confirm']);
      expect(rg(d, 'ui15_confirm').rect).toEqual(g.confirm); expectRegionsInside(d, frame.height, name); expectOnScreenTexts(ctx, frame.height, name);
      expect(d.scrolls.find(s => s.id === 'UI15_scroll')).toBeTruthy();
      for (const t of ctx.texts) if (t.clip) { expect(t.clip).toEqual(g.scrollRect); }
    }
  });

  it('scrolls only the body for large rewards and clamps the offset', () => {
    const frame = manualFrame(900, 80, 34); const content = chestContentHeight({ evos: 2, ups: 3, gold: 33, extras: 2 });
    expect(content).toBe(662); const g0 = chestLayout(900, 80, 34, content, 0);
    expect(g0.maxOffset).toBeGreaterThan(0); expect(g0.scrollRect.h).toBe(g0.ph - 268);
    expect(g0.confirm.y).toBe(g0.py + g0.ph - 132); expect(g0.hintY).toBe(g0.py + g0.ph - 24);
    const app = makeChestApp(NOW, HEAVY); paint(frame, (draw, now) => renderChest(app, draw, now));
    app.scrollOffsets['UI15_scroll'] = 99999;
    const { ctx, d } = paint(frame, (draw, now) => renderChest(app, draw, now));
    expect(app.scrollOffsets['UI15_scroll']).toBe(g0.maxOffset);
    const last = ctx.texts.filter(t => t.clip).find(t => t.text.includes('额外提示二')); expect(last).toBeTruthy();
    expect(last!.bottom).toBeLessThanOrEqual(g0.scrollRect.y + g0.scrollRect.h + 0.01); expect(last!.top).toBeGreaterThanOrEqual(g0.scrollRect.y - 0.01);
    for (const t of ctx.texts.filter(x => x.clip)) { expect(t.clip).toEqual(g0.scrollRect); expect(t.bottom).toBeLessThanOrEqual(g0.scrollRect.y + g0.scrollRect.h + 0.01); }
    expect(rg(d, 'ui15_confirm').rect.y).toBeGreaterThanOrEqual(g0.scrollRect.y + g0.scrollRect.h);
    const tall = chestLayout(1600, 24, 16, content, 0); expect(tall.py + tall.ph).toBeLessThanOrEqual(1600 - 16); expect(tall.maxOffset).toBe(0);
    expect(tall.ph).toBe(276 + content);
  });

  it('resets UI15 scroll when a new chest opens, and shows the empty-state copy', () => {
    const frame = manualFrame(900, 80, 34); const app = makeChestApp(NOW, HEAVY);
    paint(frame, (draw, now) => renderChest(app, draw, now)); app.scrollOffsets['UI15_scroll'] = 100;
    paint(frame, (draw, now) => renderChest(app, draw, now)); expect(app.scrollOffsets['UI15_scroll']).toBe(100);
    app.chestUi.openedAt = NOW + 1; paint(frame, (draw, now) => renderChest(app, draw, now)); expect(app.scrollOffsets['UI15_scroll']).toBe(0);
    const empty = makeChestApp(NOW); const { ctx, d } = paint(frame, (draw, now) => renderChest(empty, draw, now));
    expect(chestContentHeight({ evos: 0, ups: 0, gold: 0, extras: 0 })).toBe(84);
    expect(ctx.texts.some(t => t.text.includes('本次宝箱没有额外奖励'))).toBe(true);
    expect(d.scrolls.find(s => s.id === 'UI15_scroll')!.contentHeight).toBe(84);
  });

  it('keeps the confirm lock: no hit region while locked, present at the boundary, no region while confirming', () => {
    const frame = manualFrame(1280, 24, 16);
    const locked = makeChestApp(NOW, {}, { confirmLockUntil: NOW + 1 }); const a = paint(frame, (draw, now) => renderChest(locked, draw, now));
    expect(a.d.regions).toEqual([]); expect(a.ctx.texts.some(t => t.text.includes('确认中'))).toBe(true);
    const boundary = makeChestApp(NOW, {}, { confirmLockUntil: NOW }); const b = paint(frame, (draw, now) => renderChest(boundary, draw, now));
    expect(b.d.regions.map(r => r.id)).toEqual(['ui15_confirm']); rg(b.d, 'ui15_confirm').onUp!(); expect(boundary.calls).toEqual(['confirm']);
    const confirming = makeChestApp(NOW, {}, { confirming: true }); const c = paint(frame, (draw, now) => renderChest(confirming, draw, now));
    expect(c.d.regions).toEqual([]);
    const openLock = makeChestApp(NOW, {}, { lockUntil: NOW + 1 }); const e = paint(frame, (draw, now) => renderChest(openLock, draw, now)); expect(e.d.regions).toEqual([]);
  });
});

// ---------- UI16 pause ----------
function makePauseApp() {
  const calls: string[] = [];
  const app: any = { calls, continueBattle: () => calls.push('continue'), push: (r: any) => calls.push('push:' + r.ui), openModal: (id: string, action: string) => calls.push('modal:' + id + ':' + action) };
  return app;
}

describe('UI16 pause responsive layout', () => {
  it('keeps the five labelled buttons inside the panel and clear of the title/note on every frame', () => {
    for (const { name, frame } of FRAMES) {
      const app = makePauseApp(); const { ctx, d } = paint(frame, (draw, now) => renderPause(app, draw, now));
      const g = pauseLayout(frame.height, frame.safeTop, frame.safeBottom);
      expect(g.py, name).toBeGreaterThanOrEqual(frame.safeTop); expect(g.py + g.ph, name).toBeLessThanOrEqual(frame.height - frame.safeBottom);
      const ids = ['ui16_continue', 'ui16_help', 'ui16_settings', 'ui16_restart', 'ui16_exit'];
      expect(d.regions.map(r => r.id), name).toEqual(ids);
      ids.forEach((id, i) => expect(rg(d, id).rect, name + ' ' + id).toEqual(g.buttonRects[i]));
      expect(g.buttonRects[0]!.y).toBeGreaterThan(g.py + 70); expect(g.buttonRects[4]!.y + g.buttonRects[4]!.h).toBeLessThan(g.noteY - 8);
      expectRegionsInside(d, frame.height, name); expectOnScreenTexts(ctx, frame.height, name);
      for (const r of d.regions) expect(overlap(r.rect, rg(d, 'ui16_continue').rect) && r.id !== 'ui16_continue', name).toBe(false);
      const badge = ctx.texts.find(t => t.text === '暂停'); expect(badge, name).toBeTruthy(); expect(badge!.top).toBeGreaterThan(g.py);
    }
  });

  it('switches to the compact pause panel on a 580px-tall safe area but not on H900/TOP80', () => {
    expect(pauseLayout(880, 180, 120).compact).toBe(true); expect(pauseLayout(880, 180, 120).ph).toBe(532);
    expect(pauseLayout(900, 80, 34).compact).toBe(false); expect(pauseLayout(900, 80, 34).ph).toBe(672);
    expect(pauseLayout(960, 80, 31).compact).toBe(false); expect(pauseLayout(1900, 180, 120).compact).toBe(false);
  });

  it('keeps all pause actions and IDs wired', () => {
    const frame = manualFrame(1280, 24, 16); const app = makePauseApp(); const { d } = paint(frame, (draw, now) => renderPause(app, draw, now));
    rg(d, 'ui16_continue').onUp!(); rg(d, 'ui16_help').onUp!(); rg(d, 'ui16_settings').onUp!(); rg(d, 'ui16_restart').onUp!(); rg(d, 'ui16_exit').onUp!();
    expect(app.calls).toEqual(['continue', 'push:UI09', 'push:UI10', 'modal:MD01:restart_run', 'modal:MD01:exit_run']);
  });
});

// ---------- UI12 loading ----------
function makeLoadingApp(over: any = {}) {
  const calls: string[] = [];
  const app: any = { calls, scrollOffsets: {}, loading: { stageId: 'S01', heroId: 'C01', startedAt: NOW - 1200, progress: 42, error: null, ...over }, top: { params: { stageId: 'S01', heroId: 'C01' } } };
  app.openModal = (id: string, action: string) => calls.push('modal:' + id + ':' + action);
  return app;
}

describe('UI12 loading responsive layout', () => {
  it('keeps the block between the safe-top back arrow and the bottom progress/hint on every frame', () => {
    for (const { name, frame } of FRAMES) {
      const app = makeLoadingApp(); const { ctx, d } = paint(frame, (draw, now) => renderLoading(app, draw, now, app.top));
      const g = loadingLayout(frame.height, frame.safeTop, frame.safeBottom); const B = frame.height - frame.safeBottom;
      expect(d.regions.map(r => r.id), name).toEqual(['ui12_back']);
      expect(rg(d, 'ui12_back').rect.y, name).toBe(frame.safeTop + 8);
      expect(g.headingY, name).toBeLessThan(g.stageY); expect(g.stageY, name).toBeLessThan(g.hero.y); expect(g.hero.y + g.hero.h, name).toBeLessThan(g.tipY);
      expect(g.tipY + 2 * (g.compact ? 28 : 38), name).toBeLessThanOrEqual(g.progressY - 13);
      expect(g.progressY, name).toBeLessThan(g.bar.y); expect(g.bar.y + g.bar.h, name).toBeLessThan(g.captionY); expect(g.captionY, name).toBeLessThan(g.hintY);
      expect(g.hintY + 11, name).toBeLessThanOrEqual(B); expect(g.bar.y, name).toBe(B - 126);
      expect(g.hero.y, name).toBeGreaterThanOrEqual(frame.safeTop + 108);
      expectRegionsInside(d, frame.height, name); expectOnScreenTexts(ctx, frame.height, name);
      expect(ctx.texts.some(t => t.text.startsWith('载入中')), name).toBe(true);
    }
  });

  it('uses the compact block when vertical room is scarce (H880/TOP180/SB120) and not on normal phones', () => {
    const tiny = loadingLayout(880, 180, 120); expect(tiny.compact).toBe(true); expect(tiny.hero.h).toBe(84); expect(tiny.heroAvatar).toBe(60);
    expect(loadingLayout(900, 80, 34).compact).toBe(false); expect(loadingLayout(960, 80, 31).compact).toBe(false);
    expect(loadingLayout(1280, 24, 16).compact).toBe(false); expect(loadingLayout(1900, 180, 120).compact).toBe(false);
    const app = makeLoadingApp(); const frame = manualFrame(880, 180, 120); const { ctx, d } = paint(frame, (draw, now) => renderLoading(app, draw, now, app.top));
    expectOnScreenTexts(ctx, 880, 'compact loading'); expectRegionsInside(d, 880, 'compact loading');
  });

  it('surfaces the error copy without overflowing and keeps the back action wired', () => {
    const frame = manualFrame(1280, 24, 16); const app = makeLoadingApp({ error: '资源加载失败，请返回重试', progress: 100 });
    const { ctx, d } = paint(frame, (draw, now) => renderLoading(app, draw, now, app.top));
    expect(ctx.texts.some(t => t.text.includes('资源加载失败'))).toBe(true); expectOnScreenTexts(ctx, 1280, 'loading error');
    rg(d, 'ui12_back').onUp!(); expect(app.calls).toEqual(['modal:MD01:cancel_loading']);
  });

  it('reflows immediately on a live 1280 -> 1600 viewport change', () => {
    const app = makeLoadingApp(); const a = paint(manualFrame(1280, 24, 16), (draw, now) => renderLoading(app, draw, now, app.top));
    const b = paint(manualFrame(1600, 24, 16), (draw, now) => renderLoading(app, draw, now, app.top));
    expect(loadingLayout(1600, 24, 16).stageY).toBeGreaterThan(loadingLayout(1280, 24, 16).stageY);
    expect(b.ctx.texts.some(t => t.y === loadingLayout(1600, 24, 16).stageY)).toBe(true);
    expect(a.ctx.texts.some(t => t.y === loadingLayout(1280, 24, 16).stageY)).toBe(true);
    expectOnScreenTexts(b.ctx, 1600, '1600 loading');
  });
});

// ---------- UI17 settlement ----------
function makeSettlementApp(over: any = {}) {
  const calls: string[] = [];
  const app: any = {
    calls, scrollOffsets: {}, runId: 'run1', settlementResultKey: 'run1', runHeroId: 'C01', runStageId: 'S01',
    snapshot: { equippedTitleId: null },
    settlement: { outcome: 'victory', heroId: 'C01', stageId: 'S01', timeSurvived: 240, level: 9, kills: 128, earnedGold: 60, ...over.settlement },
    settlementsNewUnlocks: over.unlocks ?? [],
    backend: { hasPendingOrdinaryFailure: () => Boolean(over.failedSave), getSaveStatus: () => ({ phase: over.failedSave ? 'failed' : 'ok' }) },
    heroCfg: () => ({}), achievementCfg: () => ({}),
    playAgainFromSettlement: () => calls.push('again'), homeFromSettlement: () => calls.push('home'),
    audio: { emit: (e: string) => calls.push('audio:' + e) }, push: (r: any) => calls.push('push:' + r.ui), openModal: (id: string) => calls.push('modal:' + id),
  };
  return app;
}

describe('UI17 settlement responsive layout', () => {
  it('reports exact content heights for 0/1/2 unlock cards', () => {
    expect(settlementContentHeight(0)).toBe(736); expect(settlementContentHeight(1)).toBe(772); expect(settlementContentHeight(2)).toBe(872);
  });

  it('anchors the action bar to the bottom safe area and never overlaps the scroll viewport (victory, 0 unlocks)', () => {
    for (const { name, frame } of FRAMES) {
      const app = makeSettlementApp(); const { ctx, d } = paint(frame, (draw, now) => renderSettlement(app, draw, now, app.top));
      const H = frame.height; const g = settlementLayout(H, frame.safeTop, frame.safeBottom, 736, false, 0);
      expect(g.barTop + g.barH, name).toBe(H - frame.safeBottom); expect(g.scrollRect.h, name).toBeGreaterThan(0);
      expect(g.scrollRect.y + g.scrollRect.h, name).toBeLessThanOrEqual(g.again.y);
      expect(g.again.y + g.again.h, name).toBeLessThan(g.home.y); expect(g.home.y + g.home.h, name).toBeLessThan(g.achievements.y);
      expect(g.achievements.y + g.achievements.h, name).toBeLessThanOrEqual(H - frame.safeBottom);
      expect(d.regions.map(r => r.id).sort(), name).toEqual(['ui17_achievements', 'ui17_again', 'ui17_home']);
      expect(rg(d, 'ui17_again').rect, name).toEqual(g.again); expect(rg(d, 'ui17_home').rect, name).toEqual(g.home); expect(rg(d, 'ui17_achievements').rect, name).toEqual(g.achievements);
      expectRegionsInside(d, H, name); expectOnScreenTexts(ctx, H, name);
      const sc = d.scrolls.find(s => s.id === 'UI17_scroll'); expect(sc, name).toBeTruthy(); expect(sc!.contentHeight).toBe(736);
      for (const t of ctx.texts.filter(x => x.clip)) { expect(t.clip, name).toEqual(g.scrollRect); expect(t.top, name + ' clipped text top').toBeGreaterThanOrEqual(g.scrollRect.y - 0.01); if (g.maxOffset === 0) expect(t.bottom, name + ' clipped text bottom').toBeLessThanOrEqual(g.scrollRect.y + g.scrollRect.h + 0.01); }
      expect(g.titleY < g.captionY && g.captionY < g.scrollRect.y, name).toBe(true);
      const title = ctx.texts.find(t => t.text === '通关'); expect(title, name).toBeTruthy(); expect(title!.bottom, name).toBeLessThanOrEqual(g.captionY);
    }
  });

  it('handles two unlock cards + failed save on the tight H900 frame: warning strip below scroll, above the buttons', () => {
    const frame = manualFrame(900, 80, 34); const unlocks = [{ id: 'A01' }, { id: 'A02' }];
    const content = settlementContentHeight(2); expect(content).toBe(872);
    const g = settlementLayout(900, 80, 34, content, true, 0);
    expect(g.compact).toBe(false); expect(g.warn).not.toBeNull(); expect(g.warn!.y).toBeGreaterThanOrEqual(g.scrollRect.y + g.scrollRect.h);
    expect(g.warn!.y + g.warn!.h).toBeLessThanOrEqual(g.barTop); expect(g.scrollRect.h).toBeGreaterThan(0);
    expect(g.scrollRect.y + g.scrollRect.h).toBeLessThanOrEqual(g.warn!.y);
    const app = makeSettlementApp({ unlocks, failedSave: true });
    const { ctx, d } = paint(frame, (draw, now) => renderSettlement(app, draw, now, app.top));
    expect(d.regions.map(r => r.id).sort()).toEqual(['ui17_achievements', 'ui17_again', 'ui17_home', 'ui17_save_warning']);
    expect(rg(d, 'ui17_save_warning').rect).toEqual(g.warn); expect(rg(d, 'ui17_save_warning').clip).toBeUndefined();
    expectRegionsInside(d, 900, 'H900 failed save'); expectOnScreenTexts(ctx, 900, 'H900 failed save');
    expect(ctx.texts.some(t => t.text.includes('本次进度可能未保存'))).toBe(true);
    const gap = rg(d, 'ui17_again').rect.y - (g.warn!.y + g.warn!.h); expect(gap).toBeGreaterThan(0);
    rg(d, 'ui17_save_warning').onUp!(); expect(app.calls).toContain('modal:MD07');
  });

  it('clamps the UI17 scroll offset, reaches the last unlock, and resets for a new settlement key', () => {
    const frame = manualFrame(900, 80, 34); const unlocks = [{ id: 'A01' }, { id: 'A02' }];
    const app = makeSettlementApp({ unlocks }); paint(frame, (draw, now) => renderSettlement(app, draw, now, app.top));
    app.scrollOffsets['UI17_scroll'] = 99999;
    const { ctx, d } = paint(frame, (draw, now) => renderSettlement(app, draw, now, app.top));
    const g = settlementLayout(900, 80, 34, 872, false, 99999); const expectMax = g.maxOffset; expect(expectMax).toBe(872 - g.scrollRect.h);
    expect(app.scrollOffsets['UI17_scroll']).toBe(expectMax);
    const a02Name = achievementName('A02');
    const a02 = ctx.texts.find(t => t.clip && t.text === a02Name); expect(a02, 'unlock name visible instead of raw ID').toBeTruthy();
    expect(a02!.bottom).toBeLessThanOrEqual(g.scrollRect.y + g.scrollRect.h + 0.01); expect(a02!.top).toBeGreaterThanOrEqual(g.scrollRect.y - 0.01);
    expect(ctx.texts.every(t => !/\bA0[12]\b/.test(t.text)), 'settlement text contains no raw achievement ID').toBe(true);
    const unlockText = ctx.texts.find(t => t.clip && t.text.includes('新解锁')); expect(unlockText).toBeTruthy();
    for (const t of ctx.texts.filter(x => x.clip)) expect(t.clip).toEqual(g.scrollRect);
    app.settlementResultKey = 'run2'; app.settlement = { ...app.settlement, outcome: 'failed' };
    paint(frame, (draw, now) => renderSettlement(app, draw, now, app.top)); expect(app.scrollOffsets['UI17_scroll']).toBe(0);
  });

  it('centres short content on a tall H1900 viewport without stretching or errors, and renders failed/unknown outcomes', () => {
    const frame = manualFrame(1900, 180, 120); const g = settlementLayout(1900, 180, 120, 736, false, 0);
    expect(g.compact).toBe(false); expect(g.scrollRect.h).toBeGreaterThan(736); expect(g.maxOffset).toBe(0); expect(g.offset).toBe(0);
    const app = makeSettlementApp(); const { ctx, d } = paint(frame, (draw, now) => renderSettlement(app, draw, now, app.top));
    expectOnScreenTexts(ctx, 1900, 'H1900 settlement'); expectRegionsInside(d, 1900, 'H1900 settlement');
    const clipped = ctx.texts.filter(t => t.clip); expect(clipped.length).toBeGreaterThan(10);
    const first = clipped[0]!; expect(first.top).toBeGreaterThan(g.scrollRect.y);
    const contentMid = (first.top + clipped[clipped.length - 1]!.bottom) / 2; expect(Math.abs(contentMid - (g.scrollRect.y + g.scrollRect.h / 2))).toBeLessThan(40);
    for (const outcome of ['failed', 'unknown']) {
      const fApp = makeSettlementApp({ settlement: { outcome } }); const shot = paint(manualFrame(1280, 24, 16), (draw, now) => renderSettlement(fApp, draw, now, fApp.top));
      expectOnScreenTexts(shot.ctx, 1280, 'settlement ' + outcome);
    }
  });

  it('keeps settlement buttons wired and the 3 action IDs unchanged at compact size', () => {
    const frame = manualFrame(880, 180, 120); const app = makeSettlementApp(); const { d } = paint(frame, (draw, now) => renderSettlement(app, draw, now, app.top));
    rg(d, 'ui17_again').onUp!(); rg(d, 'ui17_home').onUp!(); rg(d, 'ui17_achievements').onUp!();
    expect(app.calls).toContain('again'); expect(app.calls).toContain('home'); expect(app.calls).toContain('audio:UI_CONFIRM'); expect(app.calls).toContain('push:UI07');
    expect(app.focusAchievementId).toBeNull();
    const g = settlementLayout(880, 180, 120, 736, false, 0); expect(g.compact).toBe(true); expect(g.barH).toBe(258);
  });
});

// ---------- runtime pixel-atlas sprite binding ----------
function attachSpriteSystem(app: any, fallback = false) {
  const calls: Array<{ queryId: string; x: number; y: number; opts: any }> = [];
  app.battleGraphics = { system: {
    drawQueryId(_ctx: any, queryId: string, x: number, y: number, opts: any) {
      calls.push({ queryId, x, y, opts });
      return fallback ? { drawn: false, fallback: true, anomaly: 'test-fallback' } : { drawn: true, fallback: false, anomaly: null };
    },
  } };
  return calls;
}

describe('runtime pixel sprites on upgrade/chest/loading/settlement', () => {
  it('maps upgrade and supply cards to real atlas queries and keeps unknown kinds neutral', () => {
    expect(upgradeCardIconQuery({ kind: 'weapon', itemId: 'W01' }, 'C01')).toBe(weaponIconQuery('W01', 'C01'));
    expect(upgradeCardIconQuery({ kind: 'passive', itemId: 'P01' })).toBe(passiveIconQuery('P01'));
    expect(upgradeCardIconQuery({ kind: 'heal' })).toBe(uiIconQuery('ui_heart'));
    expect(upgradeCardIconQuery({ kind: 'gold' })).toBe(uiIconQuery('ui_coin'));
    expect(upgradeCardIconQuery({ kind: 'supply' })).toBeNull();
    expect(upgradeCardIconQuery({ kind: 'weapon', itemId: null }, 'C01')).toBeNull();
    for (const q of [weaponIconQuery('W01', 'C01'), passiveIconQuery('P01'), uiIconQuery('ui_heart'), uiIconQuery('ui_coin')]) expect(q).toBeTruthy();
  });

  it('draws one centered atlas sprite per upgrade card and drops the old ID-label fallback only when a sprite was painted', () => {
    const frame = manualFrame(1280, 24, 16); const app = makeUpgradeApp(NOW); const calls = attachSpriteSystem(app);
    const { ctx } = paint(frame, (draw, now) => renderUpgrade(app, draw, now));
    expect(calls.map(c => c.queryId)).toEqual([weaponIconQuery('W01', 'C01'), passiveIconQuery('P01'), uiIconQuery('ui_heart')]);
    const geo = upgradeLayout(1280, 24, 16, 3, false, 0);
    calls.forEach((c, i) => {
      const r = geo.cardRects[i]!; const icon = { x: r.x + 16, y: r.y + Math.max(16, (r.h - 112) / 2 - 6), w: 112, h: 112 };
      expect(c.x).toBe(icon.x + icon.w / 2); expect(c.y).toBe(icon.y + icon.h / 2); expect(c.opts.anchor).toBe('center'); expect(c.opts.scale).toBeCloseTo(96 / 16, 6);
    });
    expect(ctx.texts.some(t => t.text === 'W01' || t.text === 'P01')).toBe(false);
    const denseFrame = manualFrame(900, 80, 34); const denseApp = makeUpgradeApp(NOW); const denseCalls = attachSpriteSystem(denseApp);
    const denseShot = paint(denseFrame, (draw, now) => renderUpgrade(denseApp, draw, now));
    const dg = upgradeLayout(900, 80, 34, 3, false, 0); expect(dg.dense).toBe(true);
    expect(denseCalls.length).toBe(3);
    denseCalls.forEach((c, i) => {
      const r = dg.cardRects[i]!; const icon = { x: r.x + 16, y: r.y + Math.round((r.h - 84) / 2), w: 84, h: 84 };
      expect(c.x).toBe(icon.x + 42); expect(c.y).toBe(icon.y + 42); expect(c.opts.scale).toBeCloseTo(64 / 16, 6);
    });
    expect(denseShot.ctx.texts.some(t => t.text === 'W01' || t.text === 'P01')).toBe(false);
  });

  it('falls back to glyph icons with display names, never raw item IDs, when atlas paint reports a fallback', () => {
    const frame = manualFrame(1280, 24, 16); const app = makeUpgradeApp(NOW); const calls = attachSpriteSystem(app, true);
    const { ctx } = paint(frame, (draw, now) => renderUpgrade(app, draw, now));
    expect(calls.map(c => c.queryId)).toEqual([weaponIconQuery('W01', 'C01'), passiveIconQuery('P01'), uiIconQuery('ui_heart')]);
    expect(ctx.texts.some(t => t.text === weaponNameForHero('W01', 'C01'))).toBe(true);
    expect(ctx.texts.some(t => t.text === passiveName('P01'))).toBe(true);
    for (const t of ctx.texts) expect(t.text).not.toMatch(/\b(?:WE|W|P|SI)\d{2}\b/);
  });

  it('binds chest header, evolution rows, upgrade rows and the gold row to distinct atlas queries', () => {
    const frame = manualFrame(900, 80, 34); const app = makeChestApp(NOW, HEAVY); const calls = attachSpriteSystem(app);
    paint(frame, (draw, now) => renderChest(app, draw, now));
    const expected = [chestIconQuery('CHEST02', true), weaponIconQuery('WE01', 'C01'), weaponIconQuery('WE08', 'C01'), passiveIconQuery('P01'), weaponIconQuery('W02', 'C01'), passiveIconQuery('P03'), uiIconQuery('ui_coin')];
    for (const q of expected) expect(q).toBeTruthy();
    expect(calls.map(c => c.queryId)).toEqual(expected);
    const g = chestLayout(900, 80, 34, chestContentHeight({ evos: 2, ups: 3, gold: 33, extras: 2 }), 0);
    expect(calls[0]!.x).toBe(g.px + 56); expect(calls[0]!.y).toBe(g.py + 54); expect(calls[0]!.opts.scale).toBeCloseTo(52 / 16, 6);
    for (const c of calls.slice(1)) { expect(c.x).toBe(g.px + 32 + 34); expect(c.opts.scale).toBeCloseTo(44 / 16, 6); expect(c.opts.anchor).toBe('center'); }
    const ys = calls.slice(1).map(c => c.y); expect(new Set(ys).size).toBe(6);
    expect(ys.every(y => y >= g.py + 124 - 0.01)).toBe(true);
  });

  it('binds loading hero avatar and back icon, and settlement hero + achievement unlock icons', () => {
    const frame = manualFrame(1280, 24, 16); const loading = makeLoadingApp(); const loadingCalls = attachSpriteSystem(loading);
    paint(frame, (draw, now) => renderLoading(loading, draw, now, loading.top));
    const lg = loadingLayout(1280, 24, 16);
    expect(loadingCalls.map(c => c.queryId)).toEqual([uiIconQuery('ui_back'), heroIconQuery('C01')]);
    expect(loadingCalls[0]).toMatchObject({ x: 72, y: 24 + 56 }); expect(loadingCalls[0]!.opts.scale).toBeCloseTo(36 / 16, 6);
    expect(loadingCalls[1]).toMatchObject({ x: lg.hero.x + 52, y: lg.hero.y + 52 }); expect(loadingCalls[1]!.opts.scale).toBeCloseTo(80 / 16, 6);
    const compactApp = makeLoadingApp(); const compactCalls = attachSpriteSystem(compactApp); const compactFrame = manualFrame(880, 180, 120);
    paint(compactFrame, (draw, now) => renderLoading(compactApp, draw, now, compactApp.top));
    const cg = loadingLayout(880, 180, 120); expect(cg.compact).toBe(true);
    const heroCall = compactCalls.find(c => c.queryId === heroIconQuery('C01'))!;
    expect(heroCall).toMatchObject({ x: cg.hero.x + 42, y: cg.hero.y + 42 }); expect(heroCall.opts.scale).toBeCloseTo(60 / 16, 6);

    const settle = makeSettlementApp({ unlocks: [{ id: 'A01' }, { id: 'A02' }] }); const settleCalls = attachSpriteSystem(settle);
    paint(manualFrame(900, 80, 34), (draw, now) => renderSettlement(settle, draw, now, settle.top));
    const sQueries = settleCalls.map(c => c.queryId);
    for (const q of [heroIconQuery('C01'), achievementIconQuery('A01'), achievementIconQuery('A02')]) expect(q).toBeTruthy();
    expect(sQueries).toEqual([heroIconQuery('C01'), achievementIconQuery('A01'), achievementIconQuery('A02')]);
    expect(settleCalls[0]).toMatchObject({ x: 94 }); expect(settleCalls[0]!.opts.scale).toBeCloseTo(76 / 16, 6);
    for (const c of settleCalls.slice(1)) { expect(c.x).toBe(84); expect(c.opts.scale).toBeCloseTo(52 / 16, 6); }
  });
});
