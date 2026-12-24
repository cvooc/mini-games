/** Responsive modal/overlay layout and interaction regressions (MD01–MD09 + AD01 death offer). */
import { describe, it, expect, afterEach } from 'vitest';
import { Draw } from '../../../cocos/time-survival/assets/scripts/app/draw';
import { renderModal, renderDeathOffer } from '../../../cocos/time-survival/assets/scripts/app/modals';
import { UI } from '../../../cocos/time-survival/assets/scripts/ui/canvas-kit';
import { computeViewport, setViewport, resetViewport, type ViewportFrame, type InsetsPx } from '../../../cocos/time-survival/assets/scripts/ui/viewport';
import { tr, heroName, weaponName, stageName, achievementName, achievementTitle, fmtClock } from '../../../cocos/time-survival/assets/scripts/app/i18n';
import { heroIconQuery, upgradeIconQuery, achievementIconQuery, weaponIconQuery, uiIconQuery, genericIconQuery } from '../../../cocos/time-survival/assets/scripts/app/runtimeIcons';
import { PRIVACY_TEXT } from '../../../cocos/time-survival/assets/scripts/app/pagesTypes';

type Rect = { x: number; y: number; w: number; h: number };
type RecText = { text: string; x: number; y: number; size: number; left: number; right: number; top: number; bottom: number; align: string; weight: string; clip: Rect | null };

function intersect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.w, b.x + b.w), bottom = Math.min(a.y + a.h, b.y + b.h);
  if (right - x <= 0.001 || bottom - y <= 0.001) return null;
  return { x, y, w: right - x, h: bottom - y };
}
function overlap(a: Rect, b: Rect): boolean { return Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.51 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.51; }
function sameRect(a: Rect, b: Rect): boolean { return Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01 && Math.abs(a.w - b.w) < 0.01 && Math.abs(a.h - b.h) < 0.01; }
function must(cond: unknown, message = 'responsive modal assertion failed'): asserts cond { if (!cond) throw new Error(message); }

/** Small deterministic Canvas2D stand-in: records axis/path bounds, clip stack, text boxes and stroke count. */
class ModalCtx {
  fillStyle: any = '#000'; strokeStyle: any = '#000'; globalAlpha = 1; globalCompositeOperation = 'source-over';
  font = '400 16px sans-serif'; textAlign = 'start'; textBaseline = 'alphabetic'; lineWidth = 1; lineCap = 'butt'; lineJoin = 'miter';
  shadowColor = 'transparent'; shadowBlur = 0; shadowOffsetY = 0; imageSmoothingEnabled = true;
  texts: RecText[] = []; pathFills: Rect[] = []; rectFills: Rect[] = []; strokeCount = 0; fillCount = 0;
  private pathMinX = Infinity; private pathMinY = Infinity; private pathMaxX = -Infinity; private pathMaxY = -Infinity;
  private clipRect: Rect | null = null;
  private stack: Array<{ fillStyle: any; strokeStyle: any; globalAlpha: number; font: string; textAlign: string; textBaseline: string; lineWidth: number; clipRect: Rect | null }> = [];
  private size(): number { const m = /([0-9]+(?:\.[0-9]+)?)px/.exec(this.font); return m ? Number(m[1]) : 16; }
  private weight(): string { return this.font.trim().split(/\s+/)[0] ?? '400'; }
  private extend(x: number, y: number): void { this.pathMinX = Math.min(this.pathMinX, x); this.pathMinY = Math.min(this.pathMinY, y); this.pathMaxX = Math.max(this.pathMaxX, x); this.pathMaxY = Math.max(this.pathMaxY, y); }
  private pathBox(): Rect | null { return Number.isFinite(this.pathMinX) && Number.isFinite(this.pathMinY) ? { x: this.pathMinX, y: this.pathMinY, w: Math.max(0, this.pathMaxX - this.pathMinX), h: Math.max(0, this.pathMaxY - this.pathMinY) } : null; }
  beginPath(): void { this.pathMinX = Infinity; this.pathMinY = Infinity; this.pathMaxX = -Infinity; this.pathMaxY = -Infinity; }
  moveTo(x: number, y: number): void { this.extend(x, y); }
  lineTo(x: number, y: number): void { this.extend(x, y); }
  arcTo(x1: number, y1: number, x2: number, y2: number, _r: number): void { this.extend(x1, y1); this.extend(x2, y2); }
  arc(cx: number, cy: number, r: number, _a0 = 0, _a1 = Math.PI * 2): void { this.extend(cx - r, cy - r); this.extend(cx + r, cy + r); }
  ellipse(cx: number, cy: number, rx: number, ry: number, _rot = 0, _a0 = 0, _a1 = Math.PI * 2): void { this.extend(cx - rx, cy - ry); this.extend(cx + rx, cy + ry); }
  bezierCurveTo(a: number, b: number, c: number, e: number, f: number, g: number): void { this.extend(a, b); this.extend(c, e); this.extend(f, g); }
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void { this.extend(cx, cy); this.extend(x, y); }
  rect(x: number, y: number, w: number, h: number): void { this.extend(x, y); this.extend(x + w, y + h); }
  closePath(): void { /* bounds already collected */ }
  clip(): void { const p = this.pathBox(); if (p) this.clipRect = this.clipRect ? intersect(this.clipRect, p) : { ...p }; }
  fill(): void { const p = this.pathBox(); if (p) { this.pathFills.push(p); this.fillCount++; } }
  stroke(): void { this.strokeCount++; }
  fillRect(x: number, y: number, w: number, h: number): void { this.rectFills.push({ x, y, w, h }); this.fillCount++; }
  strokeRect(x: number, y: number, w: number, h: number): void { this.strokeCount++; void x; void y; void w; void h; }
  fillText(text: string, x: number, y: number, maxWidth?: number): void {
    const size = this.size(); let width = this.measureText(String(text)).width;
    if (maxWidth !== undefined && width > maxWidth) width = Math.max(0, maxWidth);
    const align = this.textAlign; let left = x; if (align === 'center') left = x - width / 2; else if (align === 'right' || align === 'end') left = x - width;
    let top = y - size / 2; if (this.textBaseline === 'top' || this.textBaseline === 'hanging') top = y; else if (this.textBaseline === 'bottom' || this.textBaseline === 'alphabetic') top = y - size;
    this.texts.push({ text: String(text), x, y, size, left, right: left + width, top, bottom: top + size, align, weight: this.weight(), clip: this.clipRect ? { ...this.clipRect } : null });
  }
  strokeText(text: string, x: number, y: number): void { this.fillText(text, x, y); this.strokeCount++; }
  measureText(text: string): { width: number } {
    const s = this.size(); let w = 0; for (const ch of Array.from(String(text))) { if (/\s/.test(ch)) w += s * 0.3; else if (/[\x20-\x7e]/.test(ch)) w += s * 0.56; else w += s; }
    return { width: w };
  }
  save(): void { this.stack.push({ fillStyle: this.fillStyle, strokeStyle: this.strokeStyle, globalAlpha: this.globalAlpha, font: this.font, textAlign: this.textAlign, textBaseline: this.textBaseline, lineWidth: this.lineWidth, clipRect: this.clipRect ? { ...this.clipRect } : null }); }
  restore(): void { const s = this.stack.pop(); if (!s) return; this.fillStyle = s.fillStyle; this.strokeStyle = s.strokeStyle; this.globalAlpha = s.globalAlpha; this.font = s.font; this.textAlign = s.textAlign; this.textBaseline = s.textBaseline; this.lineWidth = s.lineWidth; this.clipRect = s.clipRect; }
  setLineDash(_segments: number[]): void { /* not used for layout */ }
  translate(_x: number, _y: number): void { /* no geometry tracking needed */ }
  rotate(_a: number): void { /* no-op */ }
  scale(_x: number, _y: number): void { /* no-op */ }
  createLinearGradient(..._a: any[]): any { return { addColorStop(): void { /* no-op */ } }; }
  createRadialGradient(..._a: any[]): any { return { addColorStop(): void { /* no-op */ } }; }
}

const BASE_SNAPSHOT: any = {
  gold: 999, ownedHeroIds: ['C01'], unlockedWeaponIds: ['W01'], achievements: { A01: true, A02: true },
  ad: { receipts: {}, grants: { weapons: [], heroes: [] }, dailyDate: null, dailySuccessCount: 0 }, upgrades: {},
};
function makeApp(over: any = {}): any {
  const calls: any = { audio: [], closed: 0, pushed: [], loading: [], toasted: [], submitted: [], opened: [], buy: [], refund: [], toggle: [], tier: [], gaveUp: 0, refreshed: 0, adFlow: [], dismissed: 0 };
  const snap: any = { ...BASE_SNAPSHOT, ...(over.snapshot ?? {}) };
  const app: any = {
    calls, scrollOffsets: {}, snapshot: snap, snap, devMock: true, todayLocal: '2026-12-23', modal: null, _adConfirmBusy: false, deathOfferVisible: false, runId: 'run-42', loading: null, router: { top: null },
    audio: { emit: (k: string, x?: any) => { calls.audio.push(x === undefined ? k : [k, x]); } },
    closeModal: () => { calls.closed++; app.modal = null; },
    push: (r: any) => { calls.pushed.push(r); },
    startLoadingRun: (a: string, b: string, c: string) => { calls.loading.push([a, b, c]); },
    toastShow: (m: string) => { calls.toasted.push(m); },
    openModal: (...args: any[]) => { calls.opened.push(args); },
    stageCfg: (id: string) => id === 'S01' ? { time_limit_s: 240 } : null,
    heroCfg: (id: string) => ({ id, hire_cost: 120, qualification_achievement: null }),
    confirmUpgradeBuy: (data: any) => { calls.buy.push(data); },
    confirmUpgradeRefund: (data: any) => { calls.refund.push(data); },
    applyUpgradeToggle: (...a: any[]) => { calls.toggle.push(a); },
    applyUpgradeTierToggle: (...a: any[]) => { calls.tier.push(a); },
    backend: {
      submit: (cmds: any[]) => { calls.submitted.push(...cmds); return { ok: true }; },
      resetAccount: async () => ({ ok: true }), retrySave: async () => ({ ok: true }), retryLoad: async () => ({ ok: true }),
      dismissSaveFailure: () => { calls.dismissed++; },
      getSaveStatus: () => ({ failure: { message: '保存服务不可用：写入失败' } }),
      getPhase: () => 'ready', getLoadError: () => '',
    },
    sim: { giveUpDeathOffer: () => { calls.gaveUp++; } },
    refreshRun: () => { calls.refreshed++; },
    openAdFlow: (...a: any[]) => { calls.adFlow.push(a); },
  };
  Object.assign(app, over);
  if (over.snapshot) { app.snapshot = { ...BASE_SNAPSHOT, ...over.snapshot }; app.snap = app.snapshot; }
  return app;
}

const NOW = 50000;
const EMPTY: InsetsPx = { top: 0, right: 0, bottom: 0, left: 0 };
function manualFrame(height: number, safeTop: number, safeBottom: number): ViewportFrame {
  return { cssWidth: 360, cssHeight: 640, dpr: 1, width: 720, height, scale: 0.5, offsetX: 0, offsetY: 0, safeTop, safeBottom, presented: false };
}
const FRAMES: Array<{ label: string; frame: ViewportFrame }> = [
  { label: '360x640 H1280', frame: computeViewport(360, 640, EMPTY) },
  { label: '390x844 H1558', frame: computeViewport(390, 844, EMPTY) },
  { label: '412x915 H1599', frame: computeViewport(412, 915, EMPTY) },
  { label: '360x800 H1600', frame: computeViewport(360, 800, EMPTY) },
  { label: '768x1024 H960', frame: computeViewport(768, 1024, EMPTY) },
  { label: '360x640 safeTop80 safeBottom52', frame: computeViewport(360, 640, { top: 34, right: 0, bottom: 20, left: 0 }) },
  { label: '768x1024 safeTop80', frame: computeViewport(768, 1024, { top: 72.5, right: 0, bottom: 20, left: 0 }) },
  { label: 'landscape 1280x720 720x1280 stage', frame: computeViewport(1280, 720, EMPTY) },
  { label: 'H900 safeTop80 safeBottom34', frame: manualFrame(900, 80, 34) },
  { label: 'H1280 safeTop80 safeBottom52', frame: manualFrame(1280, 80, 52) },
  { label: 'H1600 safeTop80 safeBottom52', frame: manualFrame(1600, 80, 52) },
  { label: 'H880 safeTop180 safeBottom120', frame: manualFrame(880, 180, 120) },
  { label: 'H900 safeTop180 safeBottom120', frame: manualFrame(900, 180, 120) },
  { label: 'H1800 safeTop180 safeBottom120', frame: manualFrame(1800, 180, 120) },
];

interface CaseRun { app: any; render: (d: Draw, now: number) => void }
interface CaseDef { name: string; required?: string[]; longScrollId?: string; make: (now: number) => CaseRun }
function modalCase(name: string, spec: any, required: string[] = [], setup?: (app: any) => void, over: any = {}): CaseDef {
  return { name, required, make: (now) => {
    const app = makeApp(over); if (setup) setup(app);
    const sp = { ...spec, openedAt: spec.openedAt ?? now - 500 }; app.modal = sp;
    return { app, render: (d, n) => renderModal(app, d, sp, n) };
  } };
}
function deathCase(name: string, available: boolean, devMock: boolean, required: string[]): CaseDef {
  return { name, required, make: () => {
    const app = makeApp(); app.devMock = devMock; app.snap = { ...BASE_SNAPSHOT, adReviveAvailable: available };
    return { app, render: (d, n) => renderDeathOffer(app, d, n) };
  } };
}

const LONG = '长夜未央灯火不熄'.repeat(90);
const LONG_TAIL = LONG + '终';
const BASE_CASES: CaseDef[] = [];
BASE_CASES.push(modalCase('MD01 launch_confirm', { kind: 'MD01', variant: 'launch_confirm', data: { stageId: 'S01', heroId: 'C01', stageName: stageName('S01'), heroName: heroName('C01'), duration: 240 } }, ['modal_cancel', 'modal_confirm']));
BASE_CASES.push(modalCase('MD01 launch_confirm long names', { kind: 'MD01', variant: 'launch_confirm', data: { stageId: 'S01', heroId: 'C01', stageName: LONG, heroName: LONG, duration: 240 } }, ['modal_cancel', 'modal_confirm']));
for (const v of ['exit_game', 'restart_run', 'exit_run', 'reset_save', 'logout', 'cancel_loading', 'replay_tips']) BASE_CASES.push(modalCase('MD01 ' + v, { kind: 'MD01', variant: v, data: {} }, ['modal_cancel', 'modal_confirm']));
for (const v of ['upgrade_buy', 'upgrade_refund', 'upgrade_toggle_off', 'upgrade_tier_off']) BASE_CASES.push(modalCase('MD02 ' + v, { kind: 'MD02', variant: v, data: { upgradeId: 'U01', cost: 120, tier: 2, level: 1 } }, ['modal_cancel', 'modal_confirm']));
BASE_CASES.push(modalCase('MD03 hire C02', { kind: 'MD03', variant: '', data: { heroId: 'C02', cost: 120 } }, ['modal_cancel', 'modal_confirm']));
for (const step of [1, 2]) BASE_CASES.push(modalCase('MD04 step ' + step, { kind: 'MD04', variant: 'reset_save', data: { step } }, ['modal_cancel', 'modal_confirm']));
for (const v of ['privacy', 'terms']) BASE_CASES.push(modalCase('MD05 ' + v, { kind: 'MD05', variant: v, data: {} }, ['modal_close', 'md05_tab_privacy', 'md05_tab_terms', 'modal_confirm']));
BASE_CASES.push(modalCase('MD06 new_content icon', { kind: 'MD06', variant: 'new_content', data: { iconQueryId: 'CHEST01' } }, ['modal_confirm']));
BASE_CASES.push(modalCase('MD06 generic', { kind: 'MD06', variant: 'info', data: { title: '提示', body: '请查看相关页面。' } }, ['modal_confirm']));
for (const v of ['save_failed', 'load_failed', 'profile_unreadable', 'login_failed', 'reward_failed', 'content_unavailable', 'generic']) BASE_CASES.push(modalCase('MD07 ' + v, { kind: 'MD07', variant: v, data: { message: '操作未能完成，请稍后重试。' } }, ['modal_cancel', 'modal_confirm']));
BASE_CASES.push(modalCase('MD08 title_equip A01', { kind: 'MD08', variant: 'title_equip', data: { achievementId: 'A01', titleName: achievementTitle('A01') } }, ['modal_cancel', 'modal_confirm']));
const MD09_STATES = ['confirm', 'loading', 'playing', 'saving', 'success', 'ad-failed', 'save-failed'];
for (const kind of ['AD01', 'AD02', 'AD03', 'AD04']) {
  for (const state of MD09_STATES) {
    const targetId = kind === 'AD02' ? 'W03' : kind === 'AD03' ? 'C02' : kind === 'AD01' ? 'run-42' : null;
    const targetLabel = kind === 'AD02' ? weaponName('W03') : kind === 'AD03' ? heroName('C02') : kind === 'AD01' ? '复活' : '每日金币';
    const required = state === 'confirm' || state === 'ad-failed' || state === 'save-failed' ? ['modal_cancel', 'modal_confirm'] : state === 'success' ? ['modal_confirm'] : [];
    const msg = state === 'ad-failed' ? '激励视频播放中断，未完整观看，本次没有奖励。' : state === 'save-failed' ? '奖励写入失败：本机存储不可用；请重试保存同一笔奖励。' : '';
    BASE_CASES.push(modalCase('MD09 ' + kind + ' ' + state, { kind: 'MD09', variant: '', data: {} }, required, (app) => { app.adFlow = { kind, targetId, targetLabel, state, message: msg }; }));
  }
}
const DEATH_CASES: CaseDef[] = [
  deathCase('DeathOffer available', true, true, ['death_give_up', 'death_ad_revive']),
  deathCase('DeathOffer unavailable', false, true, ['death_give_up']),
  deathCase('DeathOffer live', true, false, ['death_give_up']),
];
const ALL_CASES: CaseDef[] = [...BASE_CASES, ...DEATH_CASES];

function paintWith(app: any, render: (d: Draw, now: number) => void, frame: ViewportFrame, now = NOW): { ctx: ModalCtx; d: Draw } {
  setViewport(frame); const ctx = new ModalCtx(); const d = new Draw(ctx as any); d.beginFrame(now, false); render(d, now); return { ctx, d };
}
function paintCase(frame: ViewportFrame, def: CaseDef, now = NOW): { ctx: ModalCtx; d: Draw; app: any; run: CaseRun } {
  const run = def.make(now); const { ctx, d } = paintWith(run.app, run.render, frame, now); return { ctx, d, app: run.app, run };
}
function visibleText(t: RecText): Rect | null { const box = { x: t.left, y: t.top, w: t.right - t.left, h: t.bottom - t.top }; return t.clip ? intersect(t.clip, box) : box; }
function visibleRegion(r: { rect: Rect; clip?: Rect }): Rect | null { return r.clip ? intersect(r.clip, r.rect) : { ...r.rect }; }

function checkLayout(ctx: ModalCtx, d: Draw, frame: ViewportFrame, label: string, required?: string[]): Rect {
  const panel = ctx.pathFills[0]; must(panel, label + ': no panel fill recorded');
  must(Math.abs(panel.w - 600) < 0.51 || Math.abs(panel.w - 560) < 0.51, label + ': unexpected panel width ' + panel.w);
  must(panel.x >= -0.51 && panel.x + panel.w <= frame.width + 0.51, label + ': panel outside width');
  must(panel.y >= frame.safeTop + 15.99, label + ': panel top ' + panel.y + ' intrudes safeTop ' + frame.safeTop);
  must(panel.y + panel.h <= frame.height - frame.safeBottom - 15.99 + 0.01, label + ': panel bottom intrudes safeBottom');
  must(panel.h > 100, label + ': panel collapsed h=' + panel.h);
  for (const t of ctx.texts) {
    const vis = visibleText(t); if (!vis) continue;
    must(vis.x >= -0.51 && vis.x + vis.w <= frame.width + 0.51, label + ': text x outside screen: ' + t.text.slice(0, 24));
    must(vis.y >= frame.safeTop - 0.51 && vis.y + vis.h <= frame.height - frame.safeBottom + 0.51, label + ': text y outside safe band: ' + t.text.slice(0, 24) + ' @' + vis.y.toFixed(1));
    must(vis.x >= panel.x - 0.51 && vis.x + vis.w <= panel.x + panel.w + 0.51, label + ': text x outside panel: ' + t.text.slice(0, 24));
    must(vis.y >= panel.y - 0.51 && vis.y + vis.h <= panel.y + panel.h + 0.51, label + ': text y outside panel: ' + t.text.slice(0, 24) + ' @' + vis.y.toFixed(1));
    must(Number.isFinite(t.x) && Number.isFinite(t.y) && t.size > 0, label + ': invalid text metrics');
  }
  const ids = new Map<string, Rect>();
  for (const r of d.regions) {
    must(!r.clip, label + ': modal button clipped: ' + r.id);
    const box = visibleRegion(r); must(box, label + ': region not visible: ' + r.id);
    must(box.w > 0 && box.h > 0, label + ': zero-size region: ' + r.id);
    must(box.x >= panel.x - 0.51 && box.x + box.w <= panel.x + panel.w + 0.51, label + ': region x outside panel: ' + r.id);
    must(box.y >= panel.y - 0.51 && box.y + box.h <= panel.y + panel.h + 0.51, label + ': region y outside panel: ' + r.id);
    must(box.y >= frame.safeTop && box.y + box.h <= frame.height - frame.safeBottom, label + ': region outside safe band: ' + r.id);
    if (/^(modal_confirm|modal_cancel|death_give_up|death_ad_revive)$/.test(r.id)) must(box.h >= 80, label + ': button hit area too short: ' + r.id + ' h=' + box.h);
    for (const [prevId, prev] of ids) must(!overlap(prev, box), label + ': regions overlap: ' + prevId + ' / ' + r.id);
    ids.set(r.id, box);
  }
  for (const id of required ?? []) must(ids.has(id), label + ': missing enabled region ' + id);
  for (const s of d.scrolls) {
    const r = s.rect; must(r.h > 0 && r.w > 0, label + ': empty scroll viewport ' + s.id);
    must(s.contentHeight > 0, label + ': empty scroll content ' + s.id);
    must(r.x >= panel.x - 0.51 && r.x + r.w <= panel.x + panel.w + 0.51, label + ': scroll x outside panel ' + s.id);
    must(r.y >= panel.y - 0.51 && r.y + r.h <= panel.y + panel.h + 0.51, label + ': scroll y outside panel ' + s.id);
    must(r.y >= frame.safeTop && r.y + r.h <= frame.height - frame.safeBottom, label + ': scroll outside safe band ' + s.id);
    for (const [rid, box] of ids) must(!overlap(r, box), label + ': scroll overlaps hit region ' + s.id + ' / ' + rid);
  }
  return panel;
}

let privacyAnnexAdded = false;
afterEach(() => {
  if (privacyAnnexAdded) { PRIVACY_TEXT.pop(); privacyAnnexAdded = false; }
  resetViewport();
});

describe('live viewport fixtures', () => {
  it('matches real phone aspect ratios and safe areas', () => {
    const h = (w: number, ht: number, insets: InsetsPx = EMPTY): number => computeViewport(w, ht, insets).height;
    expect(h(360, 640)).toBe(1280); expect(h(390, 844)).toBe(1558); expect(h(412, 915)).toBe(1599); expect(h(360, 800)).toBe(1600); expect(h(768, 1024)).toBe(960);
    expect(computeViewport(360, 640, { top: 34, right: 0, bottom: 20, left: 0 }).safeTop).toBe(80);
    expect(computeViewport(768, 1024, { top: 72.5, right: 0, bottom: 20, left: 0 }).safeTop).toBe(80);
    const land = computeViewport(1280, 720, EMPTY); expect(land.width).toBe(720); expect(land.height).toBe(1280); expect(land.presented).toBe(true);
  });
});

for (const { label, frame } of FRAMES) {
  it('fits MD01-MD09 and DeathOffer on ' + label, () => {
    for (const def of ALL_CASES) {
      const { ctx, d } = paintCase(frame, def);
      checkLayout(ctx, d, frame, label + ' / ' + def.name, def.required);
      must(ctx.texts.length > 0, label + ' / ' + def.name + ': rendered no text');
    }
  });
}

describe('panel height follows content, never stretched to screen height', () => {
  it('short dialogs keep natural compact height on H900 / H1280 / H1600', () => {
    const def = modalCase('short', { kind: 'MD06', variant: 'info', data: { title: '提示', body: '单行提示。' } }, ['modal_confirm']);
    const heights = [manualFrame(900, 24, 16), manualFrame(1280, 24, 16), manualFrame(1600, 24, 16)].map((f) => { const p = checkLayout(paintCase(f, def).ctx, paintCase(f, def).d, f, 'short'); return p.h; });
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(1);
    expect(heights[0]).toBeLessThan(900);
  });
});

// Long-copy cases that must scroll internally at every target height.
const LONG_CASES: Array<CaseDef & { longScrollId: string }> = [];
function longCase(name: string, scrollId: string, spec: any, setup?: (app: any) => void, over: any = {}): void {
  const d = modalCase(name, spec, ['modal_cancel', 'modal_confirm'], setup, over) as CaseDef & { longScrollId: string }; d.longScrollId = scrollId; LONG_CASES.push(d);
}
longCase('MD01 launch long names', 'modal_md01_launch_confirm_body', { kind: 'MD01', variant: 'launch_confirm', data: { stageId: 'S01', heroId: 'C01', stageName: LONG_TAIL, heroName: LONG_TAIL, duration: 240 } });
longCase('MD01 unknown fallback long body', 'modal_md01_stress_body', { kind: 'MD01', variant: 'stress', data: { body: LONG_TAIL } });
longCase('MD02 long body', 'modal_md02_upgrade_buy_body', { kind: 'MD02', variant: 'upgrade_buy', data: { upgradeId: 'U01', cost: 120, tier: 2, level: 1, body: LONG_TAIL } });
longCase('MD05 privacy legal copy with long annex', 'md05_scroll', { kind: 'MD05', variant: 'privacy', data: {} });
longCase('MD06 long body', 'modal_md06_new_content_body', { kind: 'MD06', variant: 'new_content', data: { body: LONG_TAIL, iconQueryId: 'CHEST01' } });
longCase('MD07 save_failed long message', 'modal_md07_save_failed_body', { kind: 'MD07', variant: 'save_failed', data: { message: LONG_TAIL } });
longCase('MD08 long titleName', 'modal_md08_A01_body', { kind: 'MD08', variant: 'title_equip', data: { achievementId: 'A01', titleName: LONG_TAIL } });
longCase('MD09 AD02 confirm long target', 'modal_md09_confirm_body', { kind: 'MD09', variant: '', data: {} }, (app) => { app.adFlow = { kind: 'AD02', targetId: 'W03', targetLabel: LONG_TAIL, state: 'confirm', message: '' }; });
longCase('MD09 AD03 success long target', 'modal_md09_success_body', { kind: 'MD09', variant: '', data: {} }, (app) => { app.adFlow = { kind: 'AD03', targetId: 'C02', targetLabel: LONG_TAIL, state: 'success', message: '' }; });
longCase('MD09 save-failed long message', 'modal_md09_save-failed_body', { kind: 'MD09', variant: '', data: {} }, (app) => { app.adFlow = { kind: 'AD02', targetId: 'W03', targetLabel: weaponName('W03'), state: 'save-failed', message: LONG_TAIL }; });
const SCROLL_FRAMES = FRAMES.filter((f) => /^H(900|1280|1600) safeTop80/.test(f.label));

for (const { label, frame } of SCROLL_FRAMES) {
  it('scrolls long copy with clamping and pinned buttons on ' + label, () => {
    for (const def of LONG_CASES) {
      const tag = label + ' / ' + def.name;
      // The shipped placeholder privacy text is short. Append a long annex (removed in afterEach)
      // so MD05 still exercises internal scrolling on the tallest real phone viewport.
      if (def.name === 'MD05 privacy legal copy with long annex') {
        PRIVACY_TEXT.push(LONG_TAIL); privacyAnnexAdded = true;
      }
      const first = paintCase(frame, def);
      checkLayout(first.ctx, first.d, frame, tag);
      const scroll = first.d.scrolls.find((s) => s.id === def.longScrollId);
      must(scroll, tag + ': missing scroll region ' + def.longScrollId + '; got ' + first.d.scrolls.map((s) => s.id).join(','));
      must(scroll.contentHeight > scroll.rect.h + 1, tag + ': long copy did not overflow (' + scroll.contentHeight + ' <= ' + scroll.rect.h + ')');
      must(Number(first.app.scrollOffsets[def.longScrollId] ?? 0) === 0, tag + ': initial offset not zero');
      const clipped = (ctx: ModalCtx, rect: Rect): RecText[] => ctx.texts.filter((t) => t.clip && sameRect(t.clip, rect) && visibleText(t));
      const topTexts = clipped(first.ctx, scroll.rect);
      must(topTexts.length > 0, tag + ': no visible clipped body text at top');
      must(Math.min(...topTexts.map((t) => visibleText(t)!.y)) <= scroll.rect.y + 64, tag + ': top line not at viewport top');
      // Drag beyond the end: offset clamps to max and the last line is drawn at the viewport bottom.
      first.app.scrollOffsets[def.longScrollId] = 1e9;
      const second = paintWith(first.app, first.run.render, frame);
      const max = scroll.contentHeight - scroll.rect.h;
      must(Math.abs(Number(first.app.scrollOffsets[def.longScrollId]) - max) < 0.51, tag + ': max offset not clamped');
      const after = second.d.scrolls.find((s) => s.id === def.longScrollId); must(after, tag + ': scroll missing after repaint');
      const bottomTexts = clipped(second.ctx, after.rect);
      must(bottomTexts.length > 0, tag + ': no visible clipped body text at max offset');
      const boxes = bottomTexts.map((t) => visibleText(t)!);
      const maxBottom = Math.max(...boxes.map((b) => b.y + b.h));
      must(maxBottom <= after.rect.y + after.rect.h + 0.51, tag + ': tail text exceeds scroll viewport');
      must(maxBottom >= after.rect.y + after.rect.h - 60, tag + ': tail line not visible near bottom (bottom=' + maxBottom + ', viewport=' + (after.rect.y + after.rect.h) + ')');
      // Drag past the start: clamp to zero.
      first.app.scrollOffsets[def.longScrollId] = -50;
      const third = paintWith(first.app, first.run.render, frame);
      checkLayout(third.ctx, third.d, frame, tag + ' negative offset');
      must(Number(first.app.scrollOffsets[def.longScrollId]) === 0, tag + ': negative offset not clamped');
    }
  });
}

describe('MD01 launch confirmation guards and semantics', () => {
  it('keeps buttons disabled for 180ms, consumes one modal once, and navigates exactly once', async () => {
    const real = performance.now(); const target = real + 350;
    const spec: any = { kind: 'MD01', variant: 'launch_confirm', data: { stageId: 'S01', heroId: 'C01' }, openedAt: target };
    const app = makeApp(); app.modal = spec;
    const frame360 = computeViewport(360, 640, { top: 34, right: 0, bottom: 20, left: 0 });
    const early = paintWith(app, (d, n) => renderModal(app, d, spec, n), frame360, target);
    must(!early.d.regions.some((r) => r.id === 'modal_confirm'), 'MD01 launch confirm must be disabled before 180ms');
    // The shared two-button helper keeps both buttons locked for its 180ms guard; there must be no actionable hit region.
    expect(early.d.regions.length).toBe(0);
    const uiNow = target + 500;
    const ready = paintWith(app, (d, n) => renderModal(app, d, spec, n), frame360, uiNow);
    const confirm = ready.d.regions.find((r) => r.id === 'modal_confirm'); must(confirm && confirm.onUp, 'MD01 launch confirm region missing at t>=180');
    confirm.onUp(); // real clock is still ~350ms before openedAt: handler itself must reject early taps
    expect(app.calls.closed).toBe(0); expect(app.calls.loading.length).toBe(0); expect(app.calls.pushed.length).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 650));
    confirm.onUp();
    expect(app.calls.closed).toBe(1);
    expect(app.calls.pushed).toEqual([{ ui: 'UI12', params: { stageId: 'S01', heroId: 'C01', origin: 'select' } }]);
    expect(app.calls.loading).toEqual([['S01', 'C01', 'select']]);
    expect(app.calls.audio).toContain('UI_CONFIRM');
    confirm.onUp();
    expect(app.calls.loading.length).toBe(1); expect(app.calls.pushed.length).toBe(1); expect(app.calls.closed).toBe(1);
    const again = paintWith(app, (d, n) => renderModal(app, d, spec, n), frame360, performance.now() + 100);
    const againBtn = again.d.regions.find((r) => r.id === 'modal_confirm'); must(againBtn && againBtn.onUp, 're-rendered launch confirm missing');
    againBtn.onUp();
    expect(app.calls.loading.length).toBe(1); expect(app.calls.pushed.length).toBe(1); expect(app.calls.closed).toBe(1);
  });
  it('shows localized stage/hero/time and cancel emits UI_CANCEL only', () => {
    const spec: any = { kind: 'MD01', variant: 'launch_confirm', data: { stageId: 'S01', heroId: 'C01', duration: 95 }, openedAt: 0 };
    const app = makeApp(); app.modal = spec; const frame = manualFrame(1280, 24, 24);
    const { ctx, d } = paintWith(app, (dd, n) => renderModal(app, dd, spec, n), frame, NOW);
    checkLayout(ctx, d, frame, 'MD01 launch names', ['modal_cancel', 'modal_confirm']);
    const all = ctx.texts.map((t) => t.text).join('\n');
    expect(all).toContain(stageName('S01')); expect(all).toContain(heroName('C01')); expect(all).toContain(fmtClock(95));
    expect(all).toContain(tr('md01.launch_title', '确认出击？'));
    expect(all).toContain(tr('md01.launch_confirm', '确认出击'));
    const cancel = d.regions.find((r) => r.id === 'modal_cancel'); must(cancel && cancel.onUp, 'cancel region missing'); cancel.onUp();
    expect(app.calls.closed).toBe(1); expect(app.calls.audio).toContain('UI_CANCEL'); expect(app.calls.loading.length).toBe(0);
  });
  it('does not expose an enabled confirm button when launch IDs are missing', () => {
    const spec: any = { kind: 'MD01', variant: 'launch_confirm', data: {}, openedAt: 0 }; const app = makeApp();
    const { ctx, d } = paintWith(app, (dd, n) => renderModal(app, dd, spec, n), manualFrame(900, 80, 34), NOW);
    expect(d.regions.some((r) => r.id === 'modal_confirm')).toBe(false);
    // twoButtons shares its ready flag with both children, so a malformed launch with no IDs stays fully locked.
    expect(d.regions.length).toBe(0);
    checkLayout(ctx, d, manualFrame(900, 80, 34), 'MD01 missing ids', []);
  });
});

describe('modal button wiring after 180ms', () => {
  it('MD02 confirm routes purchase data to app.confirmUpgradeBuy', () => {
    const now = performance.now(); const spec: any = { kind: 'MD02', variant: 'upgrade_buy', data: { upgradeId: 'U01', cost: 120 }, openedAt: now - 500 };
    const app = makeApp(); app.modal = spec; const { d } = paintWith(app, (dd, n) => renderModal(app, dd, spec, n), manualFrame(1280, 24, 24), now);
    const b = d.regions.find((r) => r.id === 'modal_confirm'); must(b && b.onUp); b.onUp(); expect(app.calls.buy).toEqual([spec.data]);
  });
  it('MD03 confirm submits HIRE_HERO once with the real cost', () => {
    const now = performance.now(); const spec: any = { kind: 'MD03', variant: '', data: { heroId: 'C02', cost: 120 }, openedAt: now - 500 };
    const app = makeApp(); app.modal = spec; const { d } = paintWith(app, (dd, n) => renderModal(app, dd, spec, n), manualFrame(1280, 24, 24), now);
    const b = d.regions.find((r) => r.id === 'modal_confirm'); must(b && b.onUp); b.onUp();
    expect(app.calls.submitted).toEqual([{ type: 'HIRE_HERO', heroId: 'C02', cost: 120 }]); expect(app.calls.closed).toBe(1); expect(app.calls.audio).toContain('UI_PURCHASE');
  });
  it('MD04 step 1 moves to the second confirmation instead of resetting', () => {
    const now = performance.now(); const spec: any = { kind: 'MD04', variant: 'reset_save', data: { step: 1 }, openedAt: now - 500 };
    const app = makeApp(); app.modal = spec; const { d } = paintWith(app, (dd, n) => renderModal(app, dd, spec, n), manualFrame(1280, 24, 24), now);
    const b = d.regions.find((r) => r.id === 'modal_confirm'); must(b && b.onUp); b.onUp(); expect(app.calls.opened).toEqual([['MD04', 'reset_save', { step: 2 }]]); expect(app.calls.dismissed).toBe(0);
  });
  it('MD05 confirm is disabled before 180ms and closes with UI_CONFIRM after readiness', () => {
    const real = performance.now(); const spec: any = { kind: 'MD05', variant: 'privacy', data: {}, openedAt: real - 20 };
    const app = makeApp(); const frame = manualFrame(1280, 24, 24);
    const early = paintWith(app, (dd, n) => renderModal(app, dd, spec, n), frame, real + 50);
    expect(early.d.regions.some((r) => r.id === 'modal_confirm')).toBe(false);
    const ready = paintWith(app, (dd, n) => renderModal(app, dd, spec, n), frame, real + 500);
    const b = ready.d.regions.find((r) => r.id === 'modal_confirm'); must(b && b.onUp); b.onUp(); expect(app.calls.closed).toBe(1); expect(app.calls.audio).toContain('UI_CONFIRM');
  });
  it('MD05 tabs switch variant, reset scroll, and emit UI_TAP', () => {
    const now = performance.now(); const spec: any = { kind: 'MD05', variant: 'privacy', data: {}, openedAt: now - 500 };
    const app = makeApp(); app.modal = spec; app.scrollOffsets.md05_scroll = 480; app.md05Scroll = 480; const frame = manualFrame(1280, 24, 24);
    const { d } = paintWith(app, (dd, n) => renderModal(app, dd, spec, n), frame, now);
    const tab = d.regions.find((r) => r.id === 'md05_tab_terms'); must(tab && tab.onUp); tab.onUp();
    expect(spec.variant).toBe('terms'); expect(app.modal.variant).toBe('terms'); expect(app.scrollOffsets.md05_scroll).toBe(0); expect(app.md05Scroll).toBe(0); expect(app.calls.audio).toContain('UI_TAP');
    const second = paintWith(app, (dd, n) => renderModal(app, dd, spec, n), frame, now);
    const titles = second.ctx.texts.map((t) => t.text); expect(titles).toContain(tr('md05.terms_title', '用户协议')); expect(titles).toContain(tr('md05.tab_terms', '用户协议'));
  });
  it('MD06 single confirm closes; MD08 confirm submits EQUIP_TITLE', () => {
    const now = performance.now(); const frame = manualFrame(1280, 24, 24);
    const spec6: any = { kind: 'MD06', variant: 'new_content', data: { iconQueryId: 'CHEST01' }, openedAt: now - 500 }; const app6 = makeApp(); app6.modal = spec6;
    const r6 = paintWith(app6, (dd, n) => renderModal(app6, dd, spec6, n), frame, now); const b6 = r6.d.regions.find((r) => r.id === 'modal_confirm'); must(b6 && b6.onUp); b6.onUp(); expect(app6.calls.closed).toBe(1);
    const spec8: any = { kind: 'MD08', variant: 'title_equip', data: { achievementId: 'A01' }, openedAt: now - 500 }; const app8 = makeApp(); app8.modal = spec8;
    const r8 = paintWith(app8, (dd, n) => renderModal(app8, dd, spec8, n), frame, now); const b8 = r8.d.regions.find((r) => r.id === 'modal_confirm'); must(b8 && b8.onUp); b8.onUp();
    expect(app8.calls.submitted).toEqual([{ type: 'EQUIP_TITLE', titleId: 'A01' }]); expect(app8.calls.closed).toBe(1); expect(app8.calls.audio).toContain('UI_ACHIEVEMENT');
  });
  it('MD07 save_failed shows retry/save controls and dismisses the failure on continue', () => {
    const now = performance.now(); const spec: any = { kind: 'MD07', variant: 'save_failed', data: {}, openedAt: now - 500 };
    const app = makeApp(); const frame = manualFrame(1280, 24, 24);
    const { ctx, d } = paintWith(app, (dd, n) => renderModal(app, dd, spec, n), frame, now);
    const all = ctx.texts.map((t) => t.text); expect(all).toContain(tr('md07.save_retry', '重试保存')); expect(all).toContain(tr('md07.save_continue', '继续'));
    const cancel = d.regions.find((r) => r.id === 'modal_cancel'); must(cancel && cancel.onUp); cancel.onUp();
    expect(app.calls.dismissed).toBe(1); expect(app.calls.closed).toBe(1); expect(app.calls.audio).toContain('UI_CANCEL');
  });
  it('MD07 generic confirm closes and requests a retry', () => {
    const now = performance.now(); const spec: any = { kind: 'MD07', variant: 'generic', data: {}, openedAt: now - 500 }; const app = makeApp();
    const { d } = paintWith(app, (dd, n) => renderModal(app, dd, spec, n), manualFrame(1280, 24, 24), now);
    const b = d.regions.find((r) => r.id === 'modal_confirm'); must(b && b.onUp); b.onUp(); expect(app.calls.closed).toBe(1); expect(app.calls.toasted.length).toBe(1);
  });
});

describe('MD09 ad confirmation safety and semantics', () => {
  const frame = manualFrame(1280, 24, 24);
  it('renders confirm/cancel labels and leaves the ad unrequested until the player confirms', () => {
    const real = performance.now(); const spec: any = { kind: 'MD09', variant: '', data: {}, openedAt: real - 10 };
    const app = makeApp(); app.adFlow = { kind: 'AD02', targetId: 'W03', targetLabel: weaponName('W03'), state: 'confirm', message: '' };
    // MD09 historically relies on explicit press + the single-flight _adConfirmBusy guard (not a timer).
    const ready = paintWith(app, (dd, n) => renderModal(app, dd, spec, n), frame, real + 50);
    must(ready.d.regions.some((r) => r.id === 'modal_confirm'), 'MD09 confirm should be available once the flow reaches confirm state');
    expect(app.calls.adFlow.length).toBe(0); expect(app.calls.closed).toBe(0);
    const labels = ready.ctx.texts.map((t) => t.text); expect(labels).toContain(tr('ad.confirm_watch', '确认观看')); expect(labels).toContain(tr('modal.cancel', '取消'));
    const cancel = ready.d.regions.find((r) => r.id === 'modal_cancel'); must(cancel && cancel.onUp); cancel.onUp();
    expect(app.calls.closed).toBe(1); expect(app.calls.audio).toContain('UI_CANCEL'); expect(app.calls.adFlow.length).toBe(0);
  });
  it('hides the confirm hit region while an ad request is already busy', () => {
    const now = performance.now(); const spec: any = { kind: 'MD09', variant: '', data: {}, openedAt: now - 500 };
    const app = makeApp(); app._adConfirmBusy = true; app.adFlow = { kind: 'AD01', targetId: 'run-42', targetLabel: '复活', state: 'confirm', message: '' };
    const busy = paintWith(app, (dd, n) => renderModal(app, dd, spec, n), frame, now);
    expect(busy.d.regions.some((r) => r.id === 'modal_confirm')).toBe(false); expect(busy.d.regions.some((r) => r.id === 'modal_cancel')).toBe(true);
    app._adConfirmBusy = false; const free = paintWith(app, (dd, n) => renderModal(app, dd, spec, n), frame, now);
    must(free.d.regions.some((r) => r.id === 'modal_confirm'), 'confirm should become enabled after request busy clears');
  });
  it('pins busy states without any clickable confirm and keeps a visible progress hint', () => {
    const now = performance.now(); const spec: any = { kind: 'MD09', variant: '', data: {}, openedAt: now - 500 };
    for (const state of ['loading', 'playing', 'saving']) {
      const app = makeApp(); app.adFlow = { kind: 'AD01', targetId: 'run-42', targetLabel: '复活', state, message: '' };
      const { ctx, d } = paintWith(app, (dd, n) => renderModal(app, dd, spec, n), frame, now); checkLayout(ctx, d, frame, 'MD09 ' + state, []);
      expect(d.regions.length).toBe(0); must(ctx.texts.some((t) => t.text.includes('处理中') || t.text.includes('请勿关闭')), 'MD09 ' + state + ': progress hint missing');
    }
  });
  it('success has one continue button; ad-failed exposes retry and abandon', () => {
    const now = performance.now(); const spec: any = { kind: 'MD09', variant: '', data: {}, openedAt: now - 500 };
    const app = makeApp(); app.adFlow = { kind: 'AD04', targetId: 'd', targetLabel: '每日金币', state: 'success', message: '' };
    const ok = paintWith(app, (dd, n) => renderModal(app, dd, spec, n), frame, now);
    expect(ok.d.regions.map((r) => r.id)).toEqual(['modal_confirm']); expect(ok.ctx.texts.map((t) => t.text)).toContain(tr('modal.confirm', '继续'));
    const cont = ok.d.regions[0]; must(cont.onUp); cont.onUp(); expect(app.calls.closed).toBe(1); expect(app.calls.audio).toContain('UI_CONFIRM');
    const app2 = makeApp(); app2.adFlow = { kind: 'AD02', targetId: 'W03', targetLabel: weaponName('W03'), state: 'ad-failed', message: '激励视频播放中断，未完整观看。' };
    const failed = paintWith(app2, (dd, n) => renderModal(app2, dd, spec, n), frame, now);
    expect(failed.d.regions.map((r) => r.id).sort()).toEqual(['modal_cancel', 'modal_confirm']);
    const labels = failed.ctx.texts.map((t) => t.text); expect(labels).toContain(tr('ad.retry_watch', '重试观看')); expect(labels).toContain(tr('ad.give_up', '放弃本次奖励'));
    const abandon = failed.d.regions.find((r) => r.id === 'modal_cancel'); must(abandon && abandon.onUp); abandon.onUp();
    expect(app2.calls.closed).toBe(1); expect(app2.calls.toasted).toContain('已放弃本次广告奖励'); expect(app2.calls.audio).toContain('UI_CANCEL');
  });
  it('save-failed exposes retry-save + abandon labels without auto replaying', () => {
    const now = performance.now(); const spec: any = { kind: 'MD09', variant: '', data: {}, openedAt: now - 500 }; const app = makeApp();
    app.adFlow = { kind: 'AD02', targetId: 'W03', targetLabel: weaponName('W03'), state: 'save-failed', message: '奖励写入失败。' };
    const { ctx, d } = paintWith(app, (dd, n) => renderModal(app, dd, spec, n), frame, now);
    const labels = ctx.texts.map((t) => t.text); expect(labels).toContain(tr('ad.retry_save', '重试保存')); expect(labels).toContain(tr('ad.give_up', '放弃奖励'));
    expect(d.regions.map((r) => r.id).sort()).toEqual(['modal_cancel', 'modal_confirm']); expect(app.calls.adFlow.length).toBe(0);
  });
});

describe('AD01 death offer hit regions and real action wiring', () => {
  it('available state exposes both buttons; revive opens AD01 and give-up ends/refreshes once', () => {
    const frame = manualFrame(900, 80, 34); const app = makeApp(); app.deathOfferVisible = true; app.snap = { ...BASE_SNAPSHOT, adReviveAvailable: true };
    const { ctx, d } = paintWith(app, (dd, n) => renderDeathOffer(app, dd, n), frame, NOW);
    checkLayout(ctx, d, frame, 'DeathOffer available wiring', ['death_give_up', 'death_ad_revive']);
    const revive = d.regions.find((r) => r.id === 'death_ad_revive'); must(revive && revive.onUp, 'death revive region missing'); revive.onUp();
    expect(app.calls.adFlow.length).toBe(1); expect(app.calls.adFlow[0][0]).toBe('AD01'); expect(app.calls.adFlow[0][1]).toBe('run-42'); expect(typeof app.calls.adFlow[0][2]).toBe('string'); expect(app.calls.gaveUp).toBe(0);
    const giveUp = d.regions.find((r) => r.id === 'death_give_up'); must(giveUp && giveUp.onUp, 'death give-up region missing'); giveUp.onUp();
    expect(app.calls.gaveUp).toBe(1); expect(app.deathOfferVisible).toBe(false); expect(app.calls.refreshed).toBe(1);
  });
  it('unavailable state removes the revive hit region but keeps give-up reachable', () => {
    const frame = manualFrame(900, 80, 34); const app = makeApp(); app.snap = { ...BASE_SNAPSHOT, adReviveAvailable: false };
    const { ctx, d } = paintWith(app, (dd, n) => renderDeathOffer(app, dd, n), frame, NOW);
    checkLayout(ctx, d, frame, 'DeathOffer unavailable', ['death_give_up']);
    expect(d.regions.map((r) => r.id)).toEqual(['death_give_up']);
  });
});

describe('runtime pixel sprite icons in modals and death overlay', () => {
  interface IconCase { label: string; setup?: (app: any) => void; render: (app: any, d: Draw, n: number) => void; expected: string | null }
  const frame = manualFrame(1280, 80, 52);
  const spec = (kind: string, variant: string, data: any = {}): any => ({ kind, variant, data, openedAt: NOW - 500 });
  const iconCases: IconCase[] = [
    { label: 'MD01 launch hero', expected: heroIconQuery('C01'), render: (app, d, n) => renderModal(app, d, spec('MD01', 'launch_confirm', { stageId: 'S01', heroId: 'C01' }), n) },
    { label: 'MD02 upgrade', expected: upgradeIconQuery('U01'), render: (app, d, n) => renderModal(app, d, spec('MD02', 'upgrade_buy', { upgradeId: 'U01', cost: 120 }), n) },
    { label: 'MD03 hero', expected: heroIconQuery('C02'), render: (app, d, n) => renderModal(app, d, spec('MD03', '', { heroId: 'C02' }), n) },
    { label: 'MD06 chest', expected: genericIconQuery('CHEST01'), render: (app, d, n) => renderModal(app, d, spec('MD06', 'new_content', { iconQueryId: 'CHEST01' }), n) },
    { label: 'MD08 achievement', expected: achievementIconQuery('A01'), render: (app, d, n) => renderModal(app, d, spec('MD08', 'title_equip', { achievementId: 'A01' }), n) },
    { label: 'MD09 AD01 revive', expected: uiIconQuery('ui_revive'), setup: (app) => { app.adFlow = { kind: 'AD01', targetId: 'run-42', targetLabel: '复活', state: 'confirm' }; }, render: (app, d, n) => renderModal(app, d, spec('MD09', '', {}), n) },
    { label: 'MD09 AD02 weapon', expected: weaponIconQuery('W03'), setup: (app) => { app.adFlow = { kind: 'AD02', targetId: 'W03', targetLabel: weaponName('W03'), state: 'confirm' }; }, render: (app, d, n) => renderModal(app, d, spec('MD09', '', {}), n) },
    { label: 'MD09 AD03 hero', expected: heroIconQuery('C02'), setup: (app) => { app.adFlow = { kind: 'AD03', targetId: 'C02', targetLabel: heroName('C02'), state: 'confirm' }; }, render: (app, d, n) => renderModal(app, d, spec('MD09', '', {}), n) },
    { label: 'MD09 AD04 coin', expected: uiIconQuery('ui_coin'), setup: (app) => { app.adFlow = { kind: 'AD04', targetId: null, targetLabel: '每日金币', state: 'confirm' }; }, render: (app, d, n) => renderModal(app, d, spec('MD09', '', {}), n) },
    { label: 'DeathOffer revive', expected: uiIconQuery('ui_revive'), setup: (app) => { app.snap = { ...BASE_SNAPSHOT, adReviveAvailable: true }; app.deathOfferVisible = true; }, render: (app, d, n) => renderDeathOffer(app, d, n) },
  ];
  it('draws every modal entity through the live GraphicsSystem with a real query id inside the panel', () => {
    for (const c of iconCases) {
      expect(c.expected, c.label + ': query id should resolve').toBeTruthy();
      const seen: any[] = [];
      const app = makeApp({ battleGraphics: { system: { drawQueryId: (_ctx: any, queryId: string, x: number, y: number, opts: any) => { seen.push({ queryId, x, y, opts }); return { fallback: false }; } } } });
      if (c.setup) c.setup(app);
      const { ctx } = paintWith(app, (dd, n) => c.render(app, dd, n), frame);
      const panel = ctx.pathFills[0]; must(panel, c.label + ': panel missing');
      expect(seen.length, c.label + ': no drawQueryId call').toBeGreaterThan(0);
      const hit = seen.find((s) => s.queryId === c.expected); must(hit, c.label + ': expected query ' + c.expected + ', saw ' + seen.map((s) => s.queryId).join(','));
      expect(hit.x).toBeGreaterThan(panel.x); expect(hit.x).toBeLessThan(panel.x + panel.w); expect(hit.y).toBeGreaterThanOrEqual(panel.y); expect(hit.y).toBeLessThanOrEqual(panel.y + panel.h);
      expect(hit.opts.anchor).toBe('center'); expect(hit.opts.scale).toBeGreaterThan(0);
    }
  });
  it('keeps a readable neutral glyph fallback when no GraphicsSystem exists, and a missing atlas frame also falls back', () => {
    const sp = spec('MD03', '', { heroId: 'C02' });
    const plainApp = makeApp(); const plain = paintWith(plainApp, (d, n) => renderModal(plainApp, d, sp, n), frame);
    const workingCalls: any[] = [];
    const goodApp = makeApp({ battleGraphics: { system: { drawQueryId: (...args: any[]) => { workingCalls.push(args); return { fallback: false }; } } } });
    const good = paintWith(goodApp, (d, n) => renderModal(goodApp, d, sp, n), frame);
    must(plain.ctx.fillCount > good.ctx.fillCount, 'neutral glyph should be drawn when the runtime sprite is unavailable');
    expect(workingCalls.length).toBe(1);
    const title = tr('md03.title', '雇用英雄'); const plainTitle = plain.ctx.texts.find((t) => t.text === title); const goodTitle = good.ctx.texts.find((t) => t.text === title);
    must(plainTitle && goodTitle, 'MD03 title text missing');
    expect(goodTitle.x).toBe(180); expect(goodTitle.align).toBe('left'); expect(plainTitle.x).toBe(180); expect(plainTitle.align).toBe('left');
    const all = plain.ctx.texts.map((t) => t.text).join('\n'); expect(all).toContain(heroName('C02'));
    const fallbackCalls: any[] = [];
    const badApp = makeApp({ battleGraphics: { system: { drawQueryId: (...args: any[]) => { fallbackCalls.push(args); return { fallback: true }; } } } });
    const bad = paintWith(badApp, (d, n) => renderModal(badApp, d, sp, n), frame);
    expect(fallbackCalls.length).toBe(1); must(bad.ctx.fillCount > good.ctx.fillCount, 'missing atlas frame must draw the neutral glyph fallback');
    const badTitle = bad.ctx.texts.find((t) => t.text === title); must(badTitle, 'missing atlas frame must keep title readable'); expect(badTitle.x).toBe(180);
  });
});

describe('MD08 and entity names stay localized', () => {
  it('MD08 includes both the achievement title and name; MD09 AD02 uses the weapon Chinese name', () => {
    const frame = manualFrame(1280, 24, 24); const app = makeApp();
    const s8 = { kind: 'MD08', variant: 'title_equip', data: { achievementId: 'A01', titleName: achievementTitle('A01') }, openedAt: NOW - 500 };
    const r8 = paintWith(app, (d, n) => renderModal(app, d, s8, n), frame); const t8 = r8.ctx.texts.map((t) => t.text).join('\n');
    expect(t8).toContain(achievementName('A01')); expect(t8).toContain(achievementTitle('A01'));
    const app2 = makeApp(); app2.adFlow = { kind: 'AD02', targetId: 'W03', targetLabel: weaponName('W03'), state: 'confirm' };
    const s9 = { kind: 'MD09', variant: '', data: {}, openedAt: NOW - 500 }; const r9 = paintWith(app2, (d, n) => renderModal(app2, d, s9, n), frame);
    expect(r9.ctx.texts.map((t) => t.text).join('\n')).toContain(weaponName('W03'));
  });
});
