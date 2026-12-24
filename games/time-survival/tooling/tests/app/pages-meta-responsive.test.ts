/** Responsive layout, scroll/hit-region safety and runtime sprite binding for the meta pages.
 * Runs in Node against a recording Canvas2D subset; no DOM/Cocos imports.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { computeViewport, resetViewport, setViewport } from '../../../cocos/time-survival/assets/scripts/ui/viewport';
import { UI } from '../../../cocos/time-survival/assets/scripts/ui/canvas-kit';
import { Draw, type Region, type ScrollRegion } from '../../../cocos/time-survival/assets/scripts/app/draw';
import * as pages from '../../../cocos/time-survival/assets/scripts/app/pagesMeta';
import * as vm from '../../../cocos/time-survival/assets/scripts/app/viewModels';
import { descriptionFor, tr, upgradeCfg } from '../../../cocos/time-survival/assets/scripts/app/i18n';
import { iconQueryIdForHero, iconQueryIdForWeapon } from '../../../cocos/time-survival/assets/scripts/graphics/icons';

interface RectLike { x: number; y: number; w: number; h: number; }
interface RecordedText { text: string; x: number; y: number; size: number; weight: number; font: string; align: string; baseline: string; color: string; width: number; maxWidth?: number; clip: RectLike | null; }
interface RecordedFill { x: number; y: number; w: number; h: number; color: string; clip: RectLike | null; }
interface FakeState { fillStyle: unknown; strokeStyle: unknown; lineWidth: number; font: string; textAlign: string; textBaseline: string; globalAlpha: number; lineCap: string; lineJoin: string; shadowColor: string; shadowBlur: number; shadowOffsetY: number; clip: RectLike | null; }

function parseFont(font: string): { weight: number; size: number } {
  const m = /^\s*(\d+)\s+(\d+(?:\.\d+)?)px/.exec(String(font));
  return m ? { weight: Number(m[1]), size: Number(m[2]) } : { weight: 400, size: 28 };
}
/** Deterministic approximation of fillText advance for overflow assertions. */
function estimateTextWidth(text: string, size: number): number {
  let w = 0;
  for (const ch of Array.from(text)) {
    if (ch === ' ') w += size * 0.32;
    else if (ch.charCodeAt(0) < 128) w += size * 0.62;
    else w += size;
  }
  return w;
}

/** Minimal recording Canvas2D context covering every call made by Draw, canvas-kit and the meta pages. */
class RecordingCtx {
  fillStyle: unknown = '#000000'; strokeStyle: unknown = '#000000'; lineWidth = 1;
  font = '400 28px sans-serif'; textAlign = 'left'; textBaseline = 'middle';
  globalAlpha = 1; lineCap = 'butt'; lineJoin = 'miter'; shadowColor = 'rgba(0,0,0,0)'; shadowBlur = 0; shadowOffsetY = 0;
  private stack: FakeState[] = [];
  private pendingRect: RectLike | null = null;
  clipRect: RectLike | null = null;
  texts: RecordedText[] = [];
  fills: RecordedFill[] = [];
  private state(): FakeState {
    return { fillStyle: this.fillStyle, strokeStyle: this.strokeStyle, lineWidth: this.lineWidth, font: this.font, textAlign: this.textAlign, textBaseline: this.textBaseline, globalAlpha: this.globalAlpha, lineCap: this.lineCap, lineJoin: this.lineJoin, shadowColor: this.shadowColor, shadowBlur: this.shadowBlur, shadowOffsetY: this.shadowOffsetY, clip: this.clipRect ? { ...this.clipRect } : null };
  }
  save(): void { this.stack.push(this.state()); }
  restore(): void {
    const s = this.stack.pop(); if (!s) return;
    this.fillStyle = s.fillStyle; this.strokeStyle = s.strokeStyle; this.lineWidth = s.lineWidth; this.font = s.font; this.textAlign = s.textAlign; this.textBaseline = s.textBaseline; this.globalAlpha = s.globalAlpha; this.lineCap = s.lineCap; this.lineJoin = s.lineJoin; this.shadowColor = s.shadowColor; this.shadowBlur = s.shadowBlur; this.shadowOffsetY = s.shadowOffsetY; this.clipRect = s.clip;
  }
  beginPath(): void { this.pendingRect = null; }
  closePath(): void {}
  moveTo(_x: number, _y: number): void {}
  lineTo(_x: number, _y: number): void {}
  arc(_x: number, _y: number, _r: number, _a0: number, _a1: number): void {}
  arcTo(_x1: number, _y1: number, _x2: number, _y2: number, _r: number): void {}
  ellipse(_x: number, _y: number, _rx: number, _ry: number, _rot: number, _a0: number, _a1: number): void {}
  bezierCurveTo(_a: number, _b: number, _c: number, _d: number, _e: number, _f: number): void {}
  quadraticCurveTo(_a: number, _b: number, _c: number, _d: number): void {}
  rect(x: number, y: number, w: number, h: number): void { this.pendingRect = { x, y, w, h }; }
  clip(): void {
    if (!this.pendingRect) return;
    const r = this.pendingRect; const prev = this.clipRect;
    if (!prev) this.clipRect = { ...r };
    else {
      const x = Math.max(prev.x, r.x), y = Math.max(prev.y, r.y), right = Math.min(prev.x + prev.w, r.x + r.w), bottom = Math.min(prev.y + prev.h, r.y + r.h);
      this.clipRect = right > x && bottom > y ? { x, y, w: right - x, h: bottom - y } : { x, y, w: 0, h: 0 };
    }
    this.pendingRect = null;
  }
  fill(): void {}
  stroke(): void {}
  fillRect(x: number, y: number, w: number, h: number): void { this.fills.push({ x, y, w, h, color: typeof this.fillStyle === 'string' ? this.fillStyle : '[gradient]', clip: this.clipRect ? { ...this.clipRect } : null }); }
  strokeRect(_x: number, _y: number, _w: number, _h: number): void {}
  clearRect(_x: number, _y: number, _w: number, _h: number): void {}
  measureText(text: string): { width: number } { const { size } = parseFont(this.font); return { width: estimateTextWidth(String(text), size) }; }
  fillText(text: string, x: number, y: number, maxWidth?: number): void {
    const { size, weight } = parseFont(this.font); const measured = estimateTextWidth(String(text), size);
    const width = maxWidth !== undefined ? Math.min(measured, Math.max(0, maxWidth)) : measured;
    this.texts.push({ text: String(text), x, y, size, weight, font: this.font, align: String(this.textAlign), baseline: String(this.textBaseline), color: typeof this.fillStyle === 'string' ? this.fillStyle : '[gradient]', width, maxWidth, clip: this.clipRect ? { ...this.clipRect } : null });
  }
  strokeText(_text: string, _x: number, _y: number, _maxWidth?: number): void {}
  createLinearGradient(_x0: number, _y0: number, _x1: number, _y1: number): { addColorStop(o: number, c: string): void } { return { addColorStop() {} }; }
  createRadialGradient(_x0: number, _y0: number, _r0: number, _x1: number, _y1: number, _r1: number): { addColorStop(o: number, c: string): void } { return { addColorStop() {} }; }
  setTransform(): void {}
  resetTransform(): void {}
  translate(): void {}
  scale(): void {}
  rotate(): void {}
  drawImage(): void {}
}

type PageKey = 'growth' | 'achievements' | 'codex' | 'howto' | 'settings' | 'profile' | 'early';
const RENDERERS: Record<PageKey, (app: any, d: Draw, now: number) => void> = {
  growth: (app, d, now) => pages.renderGrowth(app, d, now),
  achievements: (app, d, now) => pages.renderAchievements(app, d, now),
  codex: (app, d, now) => pages.renderCodex(app, d, now, {}),
  howto: (app, d, now) => pages.renderHowto(app, d, now),
  settings: (app, d, now) => pages.renderSettings(app, d, now),
  profile: (app, d, now) => pages.renderProfile(app, d, now),
  early: (app, d, now) => pages.renderEarlyUnlock(app, d, now),
};
const PAGE_KEYS = Object.keys(RENDERERS) as PageKey[];

function makeApp(overrides: Record<string, any> = {}): any {
  const modals: any[][] = []; const pushes: any[] = []; const events: string[] = [];
  const app: any = {
    snapshot: vm.emptySnapshotLike(), devMock: true, todayLocal: '2026-12-23', scrollOffsets: {},
    settingsView: { music: true, sfx: true, screenShake: true, damageNumbers: true, highContrast: false },
    codexCategory: 'weapons', codexSubTab: 'base', codexSkinTab: {}, codexDetail: null, codexDetailAt: 0, runHeroId: 'C01',
    achievementCategory: 'start', focusAchievementId: null, earlyTab: 'weapons', howtoOpen: 0,
    router: { top: { params: {} } }, audio: { emit: (key: string) => { events.push(key); } },
    push: (x: any) => { pushes.push(x); }, pop: () => {}, toastShow: () => {}, openModal: (...args: any[]) => { modals.push(args); },
    setSetting: (key: string, val: any) => { app.settingsView[key] = val; }, openAdFlow: () => {},
    requestUpgradeBuy: () => {}, requestUpgradeToggle: () => {}, requestUpgradeTierToggle: () => {},
    upgradeCfg: (id: string) => upgradeCfg(id),
    heroCfg: (id: string) => vm.heroCfgList().find((h: any) => h.id === id),
    modals, pushes, events,
  };
  Object.assign(app, overrides);
  if (app.snapshot?.ad && !app.snapshot.ad.receipts) app.snapshot.ad.receipts = {};
  return app;
}

function renderPage(app: any, page: PageKey, now = 1000): { ctx: RecordingCtx; d: Draw } {
  const ctx = new RecordingCtx(); const d = new Draw(ctx as any); d.beginFrame(now, false);
  RENDERERS[page](app, d, now);
  return { ctx, d };
}

interface SpriteCall { queryId: string; x: number; y: number; opts: { scale: number; anchor: string; alpha?: number; [k: string]: unknown } }
function attachFakeGraphics(app: any, out: SpriteCall[]): SpriteCall[] {
  app.battleGraphics = { system: { drawQueryId: (_ctx: any, queryId: string, x: number, y: number, opts: any) => { out.push({ queryId, x, y, opts: { ...(opts ?? {}) } }); return { fallback: false }; } } };
  return out;
}

function makeRichSnapshot(): any {
  const snap: any = vm.emptySnapshotLike();
  snap.ad.receipts = {};
  snap.gold = 4321; snap.totalGoldEarned = 7654; snap.clears = 3; snap.lastHeroId = 'C01'; snap.lastStageId = 'S01';
  snap.ownedHeroIds = vm.heroCfgList().map((h: any) => h.id);
  const base = vm.codexWeaponSlots(snap, 'C01', false).map((s: any) => s.id);
  const evolved = vm.codexWeaponSlots(snap, 'C01', true).map((s: any) => s.id);
  snap.unlockedWeaponIds = base.slice();
  snap.achievements = Object.fromEntries(vm.achievementCfgList().map((a: any) => [a.id, { unlockedAt: 1700000000000 }]));
  snap.equippedTitleId = vm.achievementCfgList()[0]?.id ?? null;
  snap.seen = { weapons: [...base, ...evolved], passives: vm.passiveSlotIds(), enemies: vm.enemySlotIds(), mapObjects: vm.mapObjectSlotIds(), skinVariants: ['SKIN_W10_A', 'SKIN_W10_B'] };
  snap.login = { state: 'authorized', displayName: '测试守夜人' };
  return snap;
}

function expectText(ctx: RecordingCtx, value: string, where: { x?: number; y?: number; align?: string } = {}): RecordedText {
  const hits = ctx.texts.filter(t => t.text === value);
  expect(hits.length, 'text not drawn: ' + value).toBeGreaterThan(0);
  const t = hits[hits.length - 1]!;
  if (where.x !== undefined) expect(t.x, 'x of ' + value).toBeCloseTo(where.x, 3);
  if (where.y !== undefined) expect(t.y, 'y of ' + value).toBeCloseTo(where.y, 3);
  if (where.align !== undefined) expect(t.align, 'align of ' + value).toBe(where.align);
  return t;
}

function visiblePart(r: Region): RectLike | null {
  if (!r.clip) return { ...r.rect };
  const x = Math.max(r.rect.x, r.clip.x), y = Math.max(r.rect.y, r.clip.y);
  const right = Math.min(r.rect.x + r.rect.w, r.clip.x + r.clip.w), bottom = Math.min(r.rect.y + r.rect.h, r.clip.y + r.clip.h);
  return right > x && bottom > y ? { x, y, w: right - x, h: bottom - y } : null;
}
function visibleHeight(r: Region | undefined): number {
  if (!r) return 0; const v = visiblePart(r); return v ? v.h : 0;
}
function hitRegionObj(d: Draw, x: number, y: number): Region | null {
  const p = { x, y };
  for (let i = d.regions.length - 1; i >= 0; i -= 1) {
    const r = d.regions[i]!;
    if (r.clip && !(p.x >= r.clip.x && p.x <= r.clip.x + r.clip.w && p.y >= r.clip.y && p.y <= r.clip.y + r.clip.h)) continue;
    if (p.x >= r.rect.x && p.x <= r.rect.x + r.rect.w && p.y >= r.rect.y && p.y <= r.rect.y + r.rect.h) return r;
  }
  return null;
}
function hitId(d: Draw, x: number, y: number): string | null { return hitRegionObj(d, x, y)?.id ?? null; }
function center(r: RectLike): [number, number] { return [r.x + r.w / 2, r.y + r.h / 2]; }

/** Assert every element stays within the live safe frame, texts/buttons don't overflow, and clips are onscreen. */
function validateLayout(label: string, app: any, d: Draw, ctx: RecordingCtx): void {
  const W = UI.width, H = UI.height, TOP = UI.safeTop, BOTTOM = H - UI.safeBottom;
  expect(W, label).toBe(720);
  expect(H, label).toBeGreaterThanOrEqual(900);
  expect(TOP, label).toBeGreaterThanOrEqual(24);
  expect(BOTTOM, label).toBeGreaterThan(TOP + 400);
  for (const r of d.regions) {
    expect(r.rect.w, label + ' region width ' + r.id).toBeGreaterThan(0);
    expect(r.rect.h, label + ' region height ' + r.id).toBeGreaterThan(0);
    if (r.clip) {
      // Scrollable/card hit regions may extend past the safe frame only to the extent their clip does.
      expect(r.clip.x, label + ' clip left ' + r.id).toBeGreaterThanOrEqual(-0.01);
      expect(r.clip.x + r.clip.w, label + ' clip right ' + r.id).toBeLessThanOrEqual(W + 0.01);
      expect(r.clip.y, label + ' clip top ' + r.id).toBeGreaterThanOrEqual(TOP - 0.01);
      expect(r.clip.y + r.clip.h, label + ' clip bottom ' + r.id).toBeLessThanOrEqual(BOTTOM + 0.01);
      expect(r.clip.w).toBeGreaterThan(0); expect(r.clip.h).toBeGreaterThan(0);
      const v = visiblePart(r);
      if (v) {
        expect(v.x, label + ' visible region left ' + r.id).toBeGreaterThanOrEqual(0);
        expect(v.x + v.w, label + ' visible region right ' + r.id).toBeLessThanOrEqual(W + 0.01);
        expect(v.y, label + ' visible region top ' + r.id).toBeGreaterThanOrEqual(TOP - 0.01);
        expect(v.y + v.h, label + ' visible region bottom ' + r.id).toBeLessThanOrEqual(BOTTOM + 0.01);
      }
    } else if (r.id === 'ui08_detail_scrim') {
      expect(r.rect.x).toBeGreaterThanOrEqual(-0.01); expect(r.rect.x + r.rect.w).toBeLessThanOrEqual(W + 0.01);
      expect(r.rect.y).toBeGreaterThanOrEqual(-0.01); expect(r.rect.y + r.rect.h).toBeLessThanOrEqual(H + 0.01);
    } else {
      expect(r.rect.x, label + ' region left ' + r.id).toBeGreaterThanOrEqual(-0.01);
      expect(r.rect.x + r.rect.w, label + ' region right ' + r.id).toBeLessThanOrEqual(W + 0.01);
      expect(r.rect.y, label + ' region top ' + r.id).toBeGreaterThanOrEqual(TOP - 0.01);
      expect(r.rect.y + r.rect.h, label + ' region bottom ' + r.id).toBeLessThanOrEqual(BOTTOM + 0.01);
    }
  }
  for (const s of d.scrolls) {
    expect(s.rect.w, label + ' scroll width ' + s.id).toBeGreaterThan(0);
    expect(s.rect.h, label + ' scroll height ' + s.id).toBeGreaterThan(0);
    expect(s.rect.x, label + ' scroll left ' + s.id).toBeGreaterThanOrEqual(-0.01);
    expect(s.rect.x + s.rect.w, label + ' scroll right ' + s.id).toBeLessThanOrEqual(W + 0.01);
    expect(s.rect.y, label + ' scroll top ' + s.id).toBeGreaterThanOrEqual(TOP - 0.01);
    expect(s.rect.y + s.rect.h, label + ' scroll bottom ' + s.id).toBeLessThanOrEqual(BOTTOM + 0.01);
    expect(s.contentHeight, label + ' scroll content ' + s.id).toBeGreaterThan(0);
  }
  for (const t of ctx.texts) {
    if (t.clip) continue;
    const top = t.y - t.size / 2, bottom = t.y + t.size / 2;
    let left = t.x, right = t.x;
    if (t.align === 'center') { left = t.x - t.width / 2; right = t.x + t.width / 2; }
    else if (t.align === 'right' || t.align === 'end') { left = t.x - t.width; right = t.x; }
    expect(top, label + ' text above safe top: ' + t.text).toBeGreaterThanOrEqual(TOP - 0.6);
    expect(bottom, label + ' text below safe bottom: ' + t.text).toBeLessThanOrEqual(BOTTOM + 0.6);
    expect(left, label + ' text left overflow: ' + t.text).toBeGreaterThanOrEqual(-0.6);
    expect(right, label + ' text right overflow: ' + t.text).toBeLessThanOrEqual(W + 0.6);
  }
  // When a detail overlay is open it owns all hit regions; no grid/list region may leak through.
  if (app.codexDetail) {
    expect(d.regions.some(r => r.id === 'hdr-back' || r.id.startsWith('ui08_slot_'))).toBe(false);
  }
}

function assertAnchors(page: PageKey, app: any, d: Draw, ctx: RecordingCtx): void {
  const W = UI.width, H = UI.height, TOP = UI.safeTop, BOTTOM = H - UI.safeBottom;
  const back = d.regions.find(r => r.id === 'hdr-back');
  if (!app.codexDetail) {
    expect(back, page + ' back').toBeDefined();
    expect(back!.rect).toEqual({ x: 24, y: TOP + 8, w: 96, h: 96 });
    expect(back!.clip).toBeUndefined();
  }
  const scroll = (id: string): ScrollRegion => {
    const s = d.scrolls.find(r => r.id === id);
    expect(s, page + ' scroll ' + id).toBeDefined();
    return s!;
  };
  if (page === 'growth') {
    const s = scroll('UI06_list'); const top = TOP + 336, bottom = BOTTOM - 52;
    expect(s.rect).toEqual({ x: 32, y: top, w: 656, h: bottom - top });
    expectText(ctx, tr('growth.footer', '永久强化只在本机档案生效；开发版本金币与进度均为本地模拟'), { x: 360, y: BOTTOM - 24, align: 'center' });
    const ad = d.regions.find(r => r.id === 'ui06_ad04');
    expect(ad).toBeDefined(); expect(ad!.rect.y + ad!.rect.h).toBeLessThanOrEqual(s.rect.y - 16 + 0.01);
  } else if (page === 'achievements') {
    const s = scroll('UI07_list'); const top = TOP + 360, bottom = BOTTOM - 24;
    expect(s.rect).toEqual({ x: 32, y: top, w: 656, h: bottom - top });
    const codexHit = d.regions.find(r => r.id === 'ui07_codex');
    expect(codexHit).toBeDefined(); expect(codexHit!.rect).toEqual({ x: W - 32 - 128, y: TOP + 8, w: 128, h: 96 });
    expect(back!.rect.x + back!.rect.w).toBeLessThan(codexHit!.rect.x);
  } else if (page === 'codex') {
    const top = app.codexCategory === 'weapons' ? TOP + 320 : TOP + 216;
    const s = scroll('UI08_grid'); expect(s.rect).toEqual({ x: 32, y: top, w: 656, h: BOTTOM - top });
    for (const r of d.regions) if (r.id.startsWith('ui08_cat_') || r.id.startsWith('ui08_sub_')) {
      expect(r.rect.y).toBeGreaterThanOrEqual(TOP + 112); expect(r.rect.y + r.rect.h).toBeLessThanOrEqual(s.rect.y - 16 + 0.01);
    }
  } else if (page === 'howto') {
    const s = scroll('UI09_list'); const top = TOP + 128, bottom = BOTTOM - 24 - 56;
    expect(s.rect).toEqual({ x: 32, y: top, w: 656, h: bottom - top });
    expectText(ctx, tr('howto.footer', '离线可玩 · 广告可选 · 无付费复活'), { x: 360, y: BOTTOM - 34, align: 'center' });
    const band = ctx.fills.find(f => f.x === 0 && f.y === BOTTOM - 68 && f.w === W && f.h === 68);
    expect(band, 'howto footer band anchored to safe bottom').toBeDefined();
    expect(band!.y).toBeGreaterThanOrEqual(s.rect.y + s.rect.h);
  } else if (page === 'settings') {
    const s = scroll('UI10_list'); const top = TOP + 128, bottom = BOTTOM - 52;
    expect(s.rect).toEqual({ x: 32, y: top, w: 656, h: bottom - top });
    expectText(ctx, tr('settings.note', '设置即时保存在本机；离线可用'), { x: 360, y: BOTTOM - 24, align: 'center' });
  } else if (page === 'profile') {
    const s = scroll('UI11_list'); const top = TOP + 128, bottom = BOTTOM - 24;
    expect(s.rect).toEqual({ x: 32, y: top, w: 656, h: bottom - top });
    expect(s.contentHeight).toBe(1048);
  } else if (page === 'early') {
    const s = scroll('UI18_list'); const top = TOP + 228, bottom = BOTTOM - 52;
    expect(s.rect).toEqual({ x: 32, y: top, w: 656, h: bottom - top });
    expectText(ctx, tr('early.note', '广告奖励仅在完整观看并保存成功后生效一次；不影响离线解锁路径'), { x: 360, y: BOTTOM - 24, align: 'center' });
  }
}

afterEach(() => { resetViewport(); });

describe('meta pages responsive layout', () => {
  const CASES = [
    { name: '360x640', frame: computeViewport(360, 640), H: 1280, top: 24, bottom: 16 },
    { name: '390x844', frame: computeViewport(390, 844), H: 1558, top: 24, bottom: 16 },
    { name: '412x915', frame: computeViewport(412, 915), H: 1599, top: 24, bottom: 16 },
    { name: '360x800', frame: computeViewport(360, 800), H: 1600, top: 24, bottom: 16 },
    { name: '768x1024', frame: computeViewport(768, 1024), H: 960, top: 24, bottom: 16 },
    { name: '390x844 logical safeTop80/safeBottom60', frame: { ...computeViewport(390, 844), safeTop: 80, safeBottom: 60 }, H: 1558, top: 80, bottom: 60 },
    { name: '1024x768 landscape centered stage', frame: computeViewport(1024, 768), H: 1280, top: 24, bottom: 16 },
  ];

  it('maps the target aspect ratios to live logical heights and safe areas', () => {
    for (const c of CASES) {
      expect(c.frame.width, c.name + ' width').toBe(720);
      expect(c.frame.height, c.name + ' height').toBe(c.H);
      expect(c.frame.safeTop, c.name + ' safeTop').toBe(c.top);
      expect(c.frame.safeBottom, c.name + ' safeBottom').toBe(c.bottom);
    }
  });

  it('renders every page on every viewport using live UI getters, with anchored headers/footers and on-screen regions/text', () => {
    for (const c of CASES) {
      setViewport(c.frame);
      expect(UI.height).toBe(c.H); expect(UI.safeTop).toBe(c.top); expect(UI.safeBottom).toBe(c.bottom);
      for (const page of PAGE_KEYS) {
        const label = c.name + ' ' + page;
        const app = makeApp();
        if (page === 'profile') app.snapshot.login = { state: 'authorized', displayName: '测试守夜人' };
        const { ctx, d } = renderPage(app, page, 1000);
        validateLayout(label, app, d, ctx);
        assertAnchors(page, app, d, ctx);
      }
    }
  });

  it('responds when only the live viewport changes between renders (no module-load geometry cache)', () => {
    const app = makeApp();
    setViewport(computeViewport(360, 640));
    let rendered = renderPage(app, 'howto', 1000);
    const footerShort = expectText(rendered.ctx, tr('howto.footer', '离线可玩 · 广告可选 · 无付费复活'));
    expect(footerShort.y).toBe(1280 - 16 - 34);
    setViewport({ ...computeViewport(390, 844), safeTop: 80, safeBottom: 60 });
    rendered = renderPage(app, 'howto', 1000);
    const footerTall = expectText(rendered.ctx, tr('howto.footer', '离线可玩 · 广告可选 · 无付费复活'));
    expect(footerTall.y).toBe(1558 - 60 - 34);
    const band = rendered.ctx.fills.find(f => f.x === 0 && f.h === 68 && f.w === 720);
    expect(band?.y).toBe(1558 - 60 - 68);
    validateLayout('resized howto', app, rendered.d, rendered.ctx);
  });

  it('clamps scroll offsets on the short screen and covers every growth card by scrolling', () => {
    const frame = { ...computeViewport(768, 1024), safeTop: 80, safeBottom: 60 };
    setViewport(frame);
    const scrollIds: Partial<Record<PageKey, string>> = { growth: 'UI06_list', achievements: 'UI07_list', codex: 'UI08_grid', howto: 'UI09_list', settings: 'UI10_list', profile: 'UI11_list', early: 'UI18_list' };
    for (const page of PAGE_KEYS) {
      const id = scrollIds[page]!; const app = makeApp();
      let r = renderPage(app, page, 1000);
      const scroll = r.d.scrolls.find(s => s.id === id)!;
      expect(scroll.rect.h, page + ' min visible height').toBeGreaterThan(0);
      expect(scroll.contentHeight, page + ' overflows short viewport').toBeGreaterThan(scroll.rect.h);
      const maxOff = scroll.contentHeight - scroll.rect.h;
      app.scrollOffsets[id] = 99999; r = renderPage(app, page, 1000);
      expect(app.scrollOffsets[id], page + ' huge offset clamps to max').toBeCloseTo(maxOff, 5);
      expect(r.d.scrolls.find(s => s.id === id)!.contentHeight).toBe(scroll.contentHeight);
      app.scrollOffsets[id] = -50; r = renderPage(app, page, 1000);
      expect(app.scrollOffsets[id], page + ' negative offset clamps to 0').toBe(0);
      app.scrollOffsets[id] = maxOff / 2; r = renderPage(app, page, 1000);
      expect(app.scrollOffsets[id], page + ' mid offset preserved').toBeCloseTo(maxOff / 2, 5);
      validateLayout(page + ' mid-scroll', app, r.d, r.ctx);
      assertAnchors(page, app, r.d, r.ctx);
    }

    const g = makeApp(); const cards = vm.buildUpgradeCards(g.snapshot);
    expect(cards.length).toBeGreaterThan(0);
    let gr = renderPage(g, 'growth', 1000); const gs = gr.d.scrolls.find(s => s.id === 'UI06_list')!; const gMax = gs.contentHeight - gs.rect.h;
    const reachable = new Set<string>();
    for (let off = 0; off <= gMax; off += 160) {
      g.scrollOffsets['UI06_list'] = off; gr = renderPage(g, 'growth', 1000);
      for (const r of gr.d.regions) if (r.id.startsWith('ui06_buy_') || r.id.startsWith('ui06_refund_') || r.id.startsWith('ui06_tier_')) reachable.add(r.id);
    }
    for (const c of cards) if (!c.maxed) expect(reachable.has('ui06_buy_' + c.id), 'reachable buy button for ' + c.id).toBe(true);
  });

  it('short-screen profile scroll brings login and privacy fully into view and hit-testable (min-height, not a clipped card)', () => {
    setViewport({ ...computeViewport(768, 1024), safeTop: 80, safeBottom: 60 });
    const app = makeApp();
    let r = renderPage(app, 'profile', 1000);
    const list = r.d.scrolls.find(s => s.id === 'UI11_list')!;
    expect(list.rect.h).toBeGreaterThan(0);
    const privacyTop = r.d.regions.find(x => x.id === 'ui11_privacy'); const loginTop = r.d.regions.find(x => x.id === 'ui11_login');
    expect(privacyTop, 'privacy hit region exists').toBeDefined(); expect(loginTop, 'login hit region exists').toBeDefined();
    expect(privacyTop!.clip).toEqual(list.rect); expect(loginTop!.clip).toEqual(list.rect);
    expect(visibleHeight(privacyTop), 'privacy hidden below scroll clip at offset 0').toBe(0);
    expect(visibleHeight(loginTop), 'login hidden below scroll clip at offset 0').toBe(0);

    app.scrollOffsets['UI11_list'] = 1e6; r = renderPage(app, 'profile', 1000);
    const maxOff = 1048 - list.rect.h;
    expect(app.scrollOffsets['UI11_list']).toBeCloseTo(maxOff, 5);
    const privacy = r.d.regions.find(x => x.id === 'ui11_privacy')!; const login = r.d.regions.find(x => x.id === 'ui11_login')!;
    expect(privacy.clip).toEqual(list.rect); expect(login.clip).toEqual(list.rect);
    expect(visibleHeight(privacy), 'privacy fully visible at bottom').toBeCloseTo(privacy.rect.h, 5);
    expect(visibleHeight(login), 'login fully visible at bottom').toBeCloseTo(login.rect.h, 5);
    expect(visiblePart(privacy)!.y).toBeGreaterThanOrEqual(list.rect.y);
    expect(visiblePart(login)!.y).toBeGreaterThanOrEqual(list.rect.y);
    validateLayout('profile bottom', app, r.d, r.ctx);

    const [px, py] = center(privacy.rect); const pHit = hitRegionObj(r.d, px, py);
    expect(pHit?.id).toBe('ui11_privacy');
    pHit?.onUp?.(); expect(app.modals[0]).toEqual(['MD05', 'privacy']);
    const [lx, ly] = center(login.rect); const lHit = hitRegionObj(r.d, lx, ly);
    expect(lHit?.id).toBe('ui11_login');
    lHit?.onUp?.(); expect(app.pushes[0]).toEqual({ ui: 'UI02', mode: 'link' });
  });

  describe('codex detail overlay ring', () => {
    const shortFull = computeViewport(768, 1024);
    const shortCompact = { ...computeViewport(768, 1024), safeTop: 80, safeBottom: 60 };
    const shortBody = { ...computeViewport(768, 1024), safeTop: 180, safeBottom: 120 };

    function openDetail(frame: any, snap: any): { app: any; ctx: RecordingCtx; d: Draw; calls: SpriteCall[] } {
      setViewport(frame);
      const app = makeApp({ snapshot: snap }); const calls = attachFakeGraphics(app, []);
      const slot = vm.codexWeaponSlots(snap, 'C01', false).find((s: any) => s.id === 'W10')!;
      app.codexDetail = { ...slot, category: 'weapons' }; app.codexDetailAt = 0;
      const { ctx, d } = renderPage(app, 'codex', 1000);
      return { app, ctx, d, calls };
    }

    it('full mode at H960 shows the neutral description fallback without scrolling or raw JSON', () => {
      const snap = makeRichSnapshot(); const { app, ctx, d, calls } = openDetail(shortFull, snap);
      validateLayout('detail full', app, d, ctx);
      expect(calls.some(c => c.queryId === 'weapon_w10a_machine_gun')).toBe(true);
      expect(d.scrolls.some(s => s.id === 'UI08_detail_body')).toBe(false);
      expect(d.scrolls.some(s => s.id === 'UI08_desc'), 'v0.17 only supplies display names; no raw level JSON description scroller').toBe(false);
      const fallback = tr('codex.no_desc', '暂无更多记录。');
      expect(ctx.texts.some(t => t.text.includes(fallback)), 'neutral description fallback is visibly drawn').toBe(true);
      expect(ctx.texts.every(t => !/[{}\[\]]|"(?:level|levels|amount|cooldown|damage)"/.test(t.text)), 'no mechanical config JSON leaks into display text').toBe(true);
      app.scrollOffsets['UI08_desc'] = 99999; let r = renderPage(app, 'codex', 1000);
      expect(app.scrollOffsets['UI08_desc']).toBe(0); expect(app.codexDescScroll).toBe(0);
      app.scrollOffsets['UI08_desc'] = -25; r = renderPage(app, 'codex', 1000);
      expect(app.scrollOffsets['UI08_desc']).toBe(0); expect(app.codexDescScroll).toBe(0);
      // Keep offset 0 render for hit tests: with no description scroller the panel owns the former description area.
      app.scrollOffsets['UI08_desc'] = 0; r = renderPage(app, 'codex', 1000);
      const top = UI.safeTop, bottom = UI.height - UI.safeBottom;
      const panel = { x: 32, y: top + 96, w: 720 - 64, h: bottom - 48 - (top + 96) };
      expect(hitId(r.d, 4, 4)).toBe('ui08_detail_scrim'); expect(hitId(r.d, UI.width - 4, 4)).toBe('ui08_detail_scrim');
      expect(hitId(r.d, 4, UI.height - 4)).toBe('ui08_detail_scrim'); expect(hitId(r.d, UI.width - 4, UI.height - 4)).toBe('ui08_detail_scrim');
      expect(hitId(r.d, panel.x + 40, panel.y + 40)).toBe('ui08_detail_panel');
      const [dx, dy] = center({ x: 64, y: 712, w: 592, h: 160 });
      expect(hitId(r.d, dx, dy), 'former description area remains an ordinary panel-hittable surface').toBe('ui08_detail_panel');
      const tabA = r.d.regions.find(x => x.id === 'ui08_skin_SKIN_W10_A')!; const [tx, ty] = center(tabA.rect); expect(hitId(r.d, tx, ty)).toBe('ui08_skin_SKIN_W10_A');
      const close = r.d.regions.find(x => x.id === 'ui08_detail_close')!; const [cx, cy] = center(close.rect); expect(hitId(r.d, cx, cy)).toBe('ui08_detail_close');
    });

    it('compact mode at H960 + logical safeTop80 keeps a compact image and the neutral nonscrolling description', () => {
      const snap = makeRichSnapshot(); const { app, ctx, d } = openDetail(shortCompact, snap);
      validateLayout('detail compact', app, d, ctx);
      expect(d.scrolls.some(s => s.id === 'UI08_detail_body')).toBe(false);
      expect(d.scrolls.some(s => s.id === 'UI08_desc'), 'compact mode has no description scroller either').toBe(false);
      const fallback = tr('codex.no_desc', '暂无更多记录。');
      expect(ctx.texts.some(t => t.text.includes(fallback)), 'compact mode visibly draws the neutral fallback').toBe(true);
      expect(ctx.texts.every(t => !/[{}\[\]]|"(?:level|levels|amount|cooldown|damage)"/.test(t.text)), 'compact mode does not leak raw weapon level JSON').toBe(true);
      const top = UI.safeTop, bottom = UI.height - UI.safeBottom;
      const panel = { x: 32, y: top + 96, w: 656, h: bottom - 48 - (top + 96) }; const bodyTop = panel.y + 228; const bodyBottom = panel.y + panel.h - 24;
      const bodyH = bodyBottom - bodyTop;
      expect(bodyH).toBe(424);
      const compactImg = 224; // fills remaining height after variants/reserved description minimum
      const formerDesc = { x: 64, y: bodyTop + compactImg + 12 + 92, w: 592, h: bodyBottom - (bodyTop + compactImg + 12 + 92) };
      expect(formerDesc.h).toBe(96);
      const [dx, dy] = center(formerDesc);
      expect(hitId(d, dx, dy), 'with no compact description scroller its former area is owned by the panel').toBe('ui08_detail_panel');
      app.scrollOffsets['UI08_desc'] = 99999; renderPage(app, 'codex', 1000);
      expect(app.scrollOffsets['UI08_desc']).toBe(0); expect(app.codexDescScroll).toBe(0);
      const rr = renderPage(app, 'codex', 1000);
      expect(hitId(rr.d, dx, dy)).toBe('ui08_detail_panel');
      expect(hitId(d, panel.x + 40, panel.y + 40)).toBe('ui08_detail_panel');
      const tabA = d.regions.find(x => x.id === 'ui08_skin_SKIN_W10_A')!; const [tx, ty] = center(tabA.rect); expect(hitId(d, tx, ty)).toBe('ui08_skin_SKIN_W10_A');
    });

    it('body fallback at H960 + logical safeTop180/safeBottom120 scrolls the whole body and clips its tab hits', () => {
      const snap = makeRichSnapshot(); const { app, ctx, d, calls } = openDetail(shortBody, snap);
      validateLayout('detail body', app, d, ctx);
      expect(calls.some(c => c.queryId === 'weapon_w10a_machine_gun')).toBe(true);
      expect(d.scrolls.some(s => s.id === 'UI08_desc')).toBe(false);
      const body = d.scrolls.find(s => s.id === 'UI08_detail_body'); expect(body, 'body fallback scroll').toBeDefined();
      const top = UI.safeTop, bottom = UI.height - UI.safeBottom;
      const panel = { x: 32, y: top + 96, w: 656, h: bottom - 48 - (top + 96) };
      expect(body!.rect).toEqual({ x: 64, y: panel.y + 228, w: 592, h: panel.y + panel.h - 24 - (panel.y + 228) });
      expect(body!.rect.h).toBe(264); expect(body!.contentHeight).toBeGreaterThan(body!.rect.h);
      const maxOff = body!.contentHeight - body!.rect.h;
      const [bx, by] = center(body!.rect); expect(hitId(d, bx, by), 'body scroll area bypasses panel ring').toBeNull();
      expect(hitId(d, panel.x + 40, panel.y + 40)).toBe('ui08_detail_panel');
      const tabA = d.regions.find(x => x.id === 'ui08_skin_SKIN_W10_A')!; expect(tabA.clip).toEqual(body!.rect);
      const [tx, ty] = center(tabA.rect); expect(hitId(d, tx, ty)).toBe('ui08_skin_SKIN_W10_A');
      app.scrollOffsets['UI08_detail_body'] = 99999; const rr = renderPage(app, 'codex', 1000);
      expect(app.scrollOffsets['UI08_detail_body']).toBeCloseTo(maxOff, 5);
      expect(hitId(rr.d, tx, ty), 'scrolled-away tab is not hit through its stale position').not.toBe('ui08_skin_SKIN_W10_A');
      expect(hitId(rr.d, bx, by), 'scrollable body still bypasses ring at bottom').toBeNull();
      app.scrollOffsets['UI08_detail_body'] = -10; renderPage(app, 'codex', 1000); expect(app.scrollOffsets['UI08_detail_body']).toBe(0);
    });

    it('scrim, close button and skin tab callbacks stay wired to their precise regions', () => {
      const snap = makeRichSnapshot(); const { app, d } = openDetail(shortFull, snap);
      const scrimHit = hitRegionObj(d, 4, 4)!; expect(scrimHit.id).toBe('ui08_detail_scrim'); scrimHit.onUp?.();
      expect(app.codexDetail).toBeNull(); expect(app.events).toContain('UI_CLOSE');

      const second = openDetail(shortFull, snap); const close = second.d.regions.find(x => x.id === 'ui08_detail_close')!;
      const [cx, cy] = center(close.rect); const closeHit = hitRegionObj(second.d, cx, cy)!; expect(closeHit.id).toBe('ui08_detail_close'); closeHit.onUp?.();
      expect(second.app.codexDetail).toBeNull(); expect(second.app.events).toContain('UI_CLOSE');

      const third = openDetail(shortFull, snap); const tabB = third.d.regions.find(x => x.id === 'ui08_skin_SKIN_W10_B')!;
      const [tx, ty] = center(tabB.rect); const tabHit = hitRegionObj(third.d, tx, ty)!; expect(tabHit.id).toBe('ui08_skin_SKIN_W10_B');
      tabHit.onUp?.(); expect(third.app.codexSkinTab.W10).toBe('SKIN_W10_B'); expect(third.app.events).toContain('UI_TAP');
    });
  });

  describe('runtime pixel sprite binding', () => {
    it('draws every growth upgrade and coin through the runtime system, with no letter fallback leaking through', () => {
      setViewport({ ...computeViewport(768, 1024), safeTop: 80, safeBottom: 60 });
      const app = makeApp(); const calls = attachFakeGraphics(app, []); const cards = vm.buildUpgradeCards(app.snapshot);
      let lastCtx: RecordingCtx | null = null;
      for (let off = 0; off < 10000; off += 200) {
        app.scrollOffsets['UI06_list'] = off; const r = renderPage(app, 'growth', 1000); lastCtx = r.ctx;
        if (app.scrollOffsets['UI06_list'] < off) break; // this render already painted the clamped bottom offset
      }
      const ids = new Set(calls.map(c => c.queryId));
      expect(ids.has('ui_coin')).toBe(true);
      for (const c of cards) { expect(c.iconQueryId, 'upgrade icon query ' + c.id).toBeTruthy(); expect(ids.has(c.iconQueryId!), 'drawn sprite ' + c.iconQueryId).toBe(true); }
      expect(calls.every(c => c.opts.anchor === 'center')).toBe(true);
      expect(calls.find(c => c.queryId === 'ui_coin')!.opts.scale).toBe(2); // 32px / 16px tiles
      const first = calls.find(c => c.queryId === cards[0]!.iconQueryId);
      expect(first?.opts.scale).toBe(5); // 80px / 16px tiles
      expect(first?.x).toBe(32 + 60); expect(first?.y).toBe(UI.safeTop + 336 + 60); // first card at top (offset 0)
      expect(lastCtx!.texts.some(t => t.x === 92 && /^\d{1,2}$/.test(t.text)), 'numeric glyph fallback must not render when runtime sprite succeeds').toBe(false);
    });

    it('draws all achievement category icons, while hidden/locked cards never leak their real sprite', () => {
      setViewport({ ...computeViewport(768, 1024), safeTop: 80, safeBottom: 60 });
      const snap = makeRichSnapshot(); const app = makeApp({ snapshot: snap }); const calls = attachFakeGraphics(app, []);
      const all = vm.buildAchievementCards(snap);
      for (const cat of ['start', 'challenge', 'build', 'exploration', 'completion']) {
        app.achievementCategory = cat; app.scrollOffsets['UI07_list'] = 0;
        for (let off = 0; off < 20000; off += 240) {
          app.scrollOffsets['UI07_list'] = off; const r = renderPage(app, 'achievements', 1000); validateLayout('achievements ' + cat, app, r.d, r.ctx);
          if (app.scrollOffsets['UI07_list'] < off) break; // this render already painted the clamped bottom offset
        }
      }
      const ids = new Set(calls.map(c => c.queryId));
      for (const c of all) { expect(c.iconQueryId, 'achievement model icon ' + c.id).toBeTruthy(); expect(ids.has(c.iconQueryId!), 'achievement sprite ' + c.id + ' -> ' + c.iconQueryId).toBe(true); }
      expect(calls.every(c => c.opts.scale === 4 && c.opts.anchor === 'center'), '64px / 16px achievement tiles').toBe(true);
      expect(new Set(calls.map(c => c.queryId)).size).toBeGreaterThanOrEqual(all.length);

      // Locked + visible cards use their real (dimmed) sprite; hidden cards emit no query at all.
      const empty = vm.emptySnapshotLike(); const locked = makeApp({ snapshot: empty }); const lockedCalls = attachFakeGraphics(locked, []);
      for (const cat of ['start', 'challenge', 'build', 'exploration', 'completion']) {
        locked.achievementCategory = cat; locked.scrollOffsets['UI07_list'] = 0;
        for (let off = 0; off < 20000; off += 240) {
          locked.scrollOffsets['UI07_list'] = off; const r = renderPage(locked, 'achievements', 1000);
          if (locked.scrollOffsets['UI07_list'] < off) break; // bottom clamped render paints the last cards
        }
      }
      const lockedModels = vm.buildAchievementCards(empty); const hidden = lockedModels.filter(c => c.hidden);
      expect(hidden.length).toBeGreaterThan(0);
      expect(hidden.every(c => c.iconQueryId === null)).toBe(true);
      const hiddenQueries = new Set(hidden.map(c => vm.iconQueryIdForAchievement(c.id)).filter(Boolean));
      expect(lockedCalls.length).toBeGreaterThan(0);
      expect(lockedCalls.some(c => hiddenQueries.has(c.queryId)), 'hidden achievement sprite leaked').toBe(false);
      expect(lockedCalls.filter(c => !hiddenQueries.has(c.queryId)).every(c => c.opts.alpha === 0.32)).toBe(true);
    });

    it('draws every seen codex slot (base/evolved weapons, passives, enemies, landmarks) via its model icon query', () => {
      setViewport({ ...computeViewport(768, 1024), safeTop: 80, safeBottom: 60 });
      const snap = makeRichSnapshot(); const app = makeApp({ snapshot: snap, runHeroId: 'C01' }); const calls = attachFakeGraphics(app, []);
      const specs: Array<{ cat: string; sub?: string; slots: any[] }> = [
        { cat: 'weapons', sub: 'base', slots: vm.codexWeaponSlots(snap, 'C01', false) },
        { cat: 'weapons', sub: 'evolved', slots: vm.codexWeaponSlots(snap, 'C01', true) },
        { cat: 'passives', slots: vm.codexPassiveSlots(snap) },
        { cat: 'enemies', slots: vm.codexEnemySlots(snap) },
        { cat: 'mapObjects', slots: vm.codexMapObjectSlots(snap) },
      ];
      for (const spec of specs) {
        app.codexCategory = spec.cat; if (spec.sub) app.codexSubTab = spec.sub; app.scrollOffsets['UI08_grid'] = 0;
        for (let off = 0; off < 10000; off += 160) {
          app.scrollOffsets['UI08_grid'] = off; const r = renderPage(app, 'codex', 1000); validateLayout('codex grid ' + spec.cat + ' ' + (spec.sub ?? ''), app, r.d, r.ctx);
          if (app.scrollOffsets['UI08_grid'] < off) break; // bottom clamped render paints the last grid rows
        }
      }
      const ids = new Set(calls.map(c => c.queryId));
      for (const spec of specs) for (const s of spec.slots) {
        expect(s.iconQueryId, 'codex icon query for ' + s.id).toBeTruthy();
        expect(ids.has(s.iconQueryId!), 'codex sprite for ' + s.id + ' -> ' + s.iconQueryId).toBe(true);
      }
      expect(calls.every(c => c.opts.anchor === 'center' && c.opts.scale === 7), '112px / 16px codex tiles').toBe(true);
    });

    it('never queries or draws a real sprite for unseen codex slots', () => {
      const app = makeApp(); const calls = attachFakeGraphics(app, []);
      for (const spec of [{ cat: 'weapons', sub: 'base' }, { cat: 'weapons', sub: 'evolved' }, { cat: 'passives' }, { cat: 'enemies' }, { cat: 'mapObjects' }] as any[]) {
        app.codexCategory = spec.cat; if (spec.sub) app.codexSubTab = spec.sub; const r = renderPage(app, 'codex', 1000);
        validateLayout('unseen codex', app, r.d, r.ctx);
        expect(r.ctx.texts.some(t => t.text === '???'), 'unseen labels stay masked').toBe(true);
      }
      expect(calls).toEqual([]);
    });

    it('selects the runtime icon for codex details, including W10/WE10 A/B skin variants', () => {
      setViewport(computeViewport(768, 1024)); // full mode, 240px slot -> approved 160px runtime tile
      const snap = makeRichSnapshot(); const base = vm.codexWeaponSlots(snap, 'C01', false); const evolved = vm.codexWeaponSlots(snap, 'C01', true);
      const cases: Array<{ slot: any; category: string; skin?: string; expected: string }> = [
        { slot: base.find(s => s.id === 'W01'), category: 'weapons', expected: 'weapon_w01_lantern' },
        { slot: base.find(s => s.id === 'W10'), category: 'weapons', expected: 'weapon_w10a_machine_gun' },
        { slot: base.find(s => s.id === 'W10'), category: 'weapons', skin: 'SKIN_W10_B', expected: 'weapon_w10b_flying_needle' },
        { slot: evolved.find(s => s.id === 'WE10'), category: 'weapons', expected: 'weapon_we10a_bullet_storm' },
        { slot: evolved.find(s => s.id === 'WE10'), category: 'weapons', skin: 'SKIN_W10_B', expected: 'weapon_we10b_pear_needle_rain' },
        { slot: vm.codexPassiveSlots(snap).find(s => s.id === 'SI01'), category: 'passives', expected: 'card_si01_sword_momentum' },
        { slot: vm.codexEnemySlots(snap).find(s => s.id === 'B01'), category: 'enemies', expected: 'boss_b01_myriad_eye_shadow' },
        { slot: vm.codexMapObjectSlots(snap).find(s => s.id === 'MO01'), category: 'mapObjects', expected: 'world_mo01_icon' },
      ];
      for (const c of cases) {
        expect(c.slot, 'model slot for ' + c.expected).toBeDefined();
        const app = makeApp({ snapshot: snap }); const calls = attachFakeGraphics(app, []);
        if (c.skin) app.codexSkinTab[c.slot.id] = c.skin;
        app.codexDetail = { ...c.slot, category: c.category }; app.codexDetailAt = 0;
        const { ctx, d } = renderPage(app, 'codex', 1000); validateLayout('detail icon ' + c.expected, app, d, ctx);
        const matches = calls.filter(x => x.queryId === c.expected);
        expect(matches.length, 'detail draws ' + c.expected + ' (got ' + calls.map(x => x.queryId).join(', ') + ')').toBeGreaterThanOrEqual(1);
        const call = matches[matches.length - 1]; // the final draw is the detail overlay above the still-painted grid
        expect(call!.opts.scale).toBe(10); // previewSpriteSize(240) = 160 -> 160 / 16
        expect(call!.opts.anchor).toBe('center'); expect(call!.x).toBe(360);
      }
    });

    it('draws profile avatar and all early-unlock weapon/hero card sprites through the runtime system', () => {
      setViewport(computeViewport(360, 640));
      const rich = makeRichSnapshot(); const profileApp = makeApp({ snapshot: rich }); const profileCalls = attachFakeGraphics(profileApp, []);
      const pr = renderPage(profileApp, 'profile', 1000); validateLayout('profile icons', profileApp, pr.d, pr.ctx);
      const avatar = profileCalls.find(c => c.queryId === 'ui_profile'); expect(avatar).toBeDefined(); expect(avatar!.opts.scale).toBe(7); expect(avatar!.opts.anchor).toBe('center');
      expect(avatar!.x).toBe(136); expect(pr.ctx.texts.some(t => t.text === '守' && t.x === 136)).toBe(false);

      setViewport({ ...computeViewport(768, 1024), safeTop: 80, safeBottom: 60 });
      const early = makeApp(); const calls = attachFakeGraphics(early, []);
      const collect = (): void => {
        for (let off = 0; off < 10000; off += 180) {
          early.scrollOffsets['UI18_list'] = off; const r = renderPage(early, 'early', 1000); validateLayout('early icons', early, r.d, r.ctx);
          if (early.scrollOffsets['UI18_list'] < off) break; // bottom clamped render paints the last card
        }
      };
      early.earlyTab = 'weapons'; early.scrollOffsets['UI18_list'] = 0; collect();
      early.earlyTab = 'heroes'; early.scrollOffsets['UI18_list'] = 0; collect();
      const ids = new Set(calls.map(c => c.queryId));
      for (const id of ['W03', 'W04', 'W05', 'W06', 'W07', 'W08']) { const q = iconQueryIdForWeapon(id); expect(q, 'registry query ' + id).toBeTruthy(); expect(ids.has(q!), 'early weapon icon ' + id + ' -> ' + q).toBe(true); }
      for (const id of ['C02', 'C03', 'C04', 'C05', 'C06']) { const q = iconQueryIdForHero(id); expect(q, 'registry query ' + id).toBeTruthy(); expect(ids.has(q!), 'early hero icon ' + id + ' -> ' + q).toBe(true); }
      expect(calls.every(c => c.opts.anchor === 'center' && c.opts.scale === 5), '80px / 16px early unlock card tiles').toBe(true);
    });
  });

  it('keeps readable glyph fallbacks when the runtime graphics system is unavailable', () => {
    setViewport({ ...computeViewport(768, 1024), safeTop: 80, safeBottom: 60 });
    const app = makeApp(); // intentionally no battleGraphics/system
    const cards = vm.buildUpgradeCards(app.snapshot); const drawnGlyphs = new Set<string>();
    for (let off = 0; off < 10000; off += 200) {
      app.scrollOffsets['UI06_list'] = off; const r = renderPage(app, 'growth', 1000); validateLayout('fallback growth', app, r.d, r.ctx);
      for (const t of r.ctx.texts) if (Array.from(t.text).length === 1 && t.text.trim().length > 0 && t.x === 92) drawnGlyphs.add(t.text);
      if (app.scrollOffsets['UI06_list'] < off) break; // bottom clamped render paints the last fallback cards
    }
    for (const c of cards) expect(drawnGlyphs.has(Array.from(c.name)[0]), 'fallback card name glyph for ' + c.id).toBe(true);
    expect(drawnGlyphs.has('1') || drawnGlyphs.has('2'), 'fallback no longer uses raw upgrade numbers').toBe(false);

    const p = makeApp(); const pr = renderPage(p, 'profile', 1000); validateLayout('fallback profile', p, pr.d, pr.ctx);
    expect(pr.ctx.texts.some(t => t.text === '守' && t.x === 136 && t.y === UI.safeTop + 128 + 82), 'avatar initial fallback').toBe(true);

    const dapp = makeApp(); const slot = vm.codexWeaponSlots(dapp.snapshot, 'C01', false).find((s: any) => s.id === 'W01')!;
    dapp.codexDetail = { ...slot, category: 'weapons' }; dapp.codexDetailAt = 0; const dr = renderPage(dapp, 'codex', 1000); validateLayout('fallback detail', dapp, dr.d, dr.ctx);
    expect(dr.ctx.texts.some(t => t.size === 112 && t.x === 360 && t.align === 'center'), 'detail title initial fallback').toBe(true);
  });
});
