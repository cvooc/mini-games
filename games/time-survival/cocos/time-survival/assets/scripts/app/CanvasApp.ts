/** Canvas2D application shell: boot, loop, input, simulation integration, modals and dev hook.
 * Runs inside the Cocos web overlay canvas without importing 'cc' (GameHost does that). */
import { Draw, drawButton, drawGlyph, drawToast, hit } from './draw';
import { UI } from '../ui/canvas-kit';
import { computeViewport, setViewport, getViewport, type ViewportFrame, type InsetsPx } from '../ui/viewport';
import { Router, canOpenModal } from './router';
import type { UiId, RouteFrame, ModalKind, ModalSpec } from './router';
import { LocalAccountBackend, checkAdEligibility, settingsOrDefaults, buildDefaults } from './localBackend';
import type { SaveStatus } from './localBackend';
import type { StorageLike } from '../platform/storage';
import type { AccountSnapshot, AdKind } from '../core/account/types';
import type { AccountCommand } from '../core/account/commands';
import { GAME_DATA } from '../data/gameData';
import { createRunSimulation, createSimContent } from '../core/sim/index';
import { ACCOUNT_POLICY, adEligible } from './policy';
import { tr, fmtClock, fmtInt, heroName, stageName, weaponNameForHero, passiveName, enemyName } from './i18n';
import { drawAppSprite, weaponIconQuery, passiveIconQuery } from './runtimeIcons';
import * as vm from './viewModels';
import { renderPage } from './pages';
import { renderModal, renderDeathOffer } from './modals';
import { attachFlows, updateLoadingRuntime, stepSimulationRuntime, closeAdFlowRuntime, openAdFlowRuntime, confirmAdFlowRuntime, retryAdSaveRuntime, retryAdPlayRuntime, startLoadingRunFor, refreshRun } from './flows';
import { createAudioSafe, AudioHolder } from './audioSafe';
import type { AdFlowState } from './pagesTypes';
import { BattleGraphicsAdapter, visualTickForTime, type AppGraphicsSettings } from './battleGraphics';

export interface CanvasGraphicsAssets { readonly index: unknown; readonly image: { readonly width: number; readonly height: number } }
export interface CanvasAppOptions { devMock?: boolean; storage?: StorageLike; seed?: number; autoStart?: boolean; reducedMotion?: boolean; graphics?: CanvasGraphicsAssets }
export interface CanvasAppHandle { resize(): void; dispose(): void }
export interface ToastState { text: string; until: number }
export interface JoystickState { pointerId: number; ox: number; oy: number; cx: number; cy: number; active: boolean }
export interface LoadingState { stageId: string; heroId: string; origin: string; startedAt: number; minMs: number; prepared: boolean; error: string | null; progress: number }
export interface UpgradeUiState { openedAt: number; tutorialAt: number; lockUntil: number; rerollLockUntil: number; selecting: boolean }
export interface ChestUiState { openedAt: number; lockUntil: number; confirming: boolean }
export interface HitRegionPublic { id: string; x: number; y: number; w: number; h: number; cx: number; cy: number }

const RUN_TICK_MS = 1000 / 60;
const FIXED_DT = 1 / 60;

function clamp(v: number, lo: number, hi: number): number { return Math.max(lo, Math.min(hi, v)); }
function nowMs(): number { return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now(); }

export class CanvasApp {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  readonly draw: Draw;
  readonly options: CanvasAppOptions;
  readonly devMock: boolean;
  readonly backend: LocalAccountBackend;
  readonly router = new Router();
  readonly audio: AudioHolder;
  modal: ModalSpec | null = null;
  private extraModal: ModalSpec | null = null;
  private modalOpenedAt = 0;
  reducedMotion = false;
  // layout
  private cssW = 720; private cssH = 1280; private dpr = 1; private scale = 1; private offX = 0; private offY = 0;
  private vp: ViewportFrame = getViewport();
  private safeProbe: HTMLElement | null = null;
  // boot
  bootStartedAt = nowMs();
  bootProgress = 0; bootDone = false; backendLoaded = false; ready = false; fatalError: string | null = null;
  private bootFailure: string | null = null;
  // toast / input
  toast: ToastState | null = null;
  private pressedId: string | null = null;
  private activePointer: { id: number; role: 'region'|'scroll'|'joystick'|'none'; regionId?: string; startX: number; startY: number; lastY: number; scrollId?: string; moved: boolean } | null = null;
  joystick: JoystickState | null = null;
  private scrollOffsets: Record<string, number> = {};
  private pointerLogical: { x: number; y: number } = { x: -1, y: -1 };
  private listeners: Array<{ target: EventTarget; type: string; fn: EventListenerOrEventListenerObject; opts?: any }> = [];
  // run state
  sim: any = null; simContent: any = null; snap: any = null;
  runId = ''; runStageId = 'S01'; runHeroId = 'C01'; runOrigin = 'start';
  loading: LoadingState | null = null;
  upgradeUi: UpgradeUiState | null = null;
  chestUi: ChestUiState | null = null;
  deathOfferVisible = false;
  adFlow: AdFlowState | null = null;
  settlement: any = null; settlementResultKey = ''; settlementPersisted = false;
  lastSeenSyncAt = 0;
  // modal helper data (kept typed loosely)
  modalData: Record<string, any> = {};
  // misc pages
  stageSelectMode: 'start' | 'change' = 'start';
  stageSelectId: string | null = null;
  stageChangeReturn: RouteFrame | null = null;
  heroSelectMode: 'select' | 'quick' = 'select';
  heroReturn: RouteFrame | null = null;
  focusedAchievementId: string | null = null; focusAchievementId: string | null = null; focusAchievementUntil = 0; focusAchievementCategory: string | null = null;
  codexCategory: 'weapons'|'passives'|'enemies'|'mapObjects' = 'weapons';
  codexDetail: any = null; codexDetailAt = 0; codexSubTab: 'base'|'evolved' = 'base'; codexSkinTab: Record<string, string> = {};
  howtoOpen: number | null = 0;
  profileNoticeSeen = false;
  private accumulator = 0; private lastFrame = 0; private raf = 0; private disposed = false;
  private scrollMemory: Record<string, number> = {};
  private settings: Record<string, any> = {};
  readonly battleGraphics: BattleGraphicsAdapter;

  constructor(canvas: HTMLCanvasElement, options: CanvasAppOptions = {}) {
    const g: any = typeof window !== 'undefined' ? window : {};
    this.canvas = canvas; this.options = options;
    this.devMock = options.devMock !== false && Boolean(options.devMock);
    this.reducedMotion = Boolean(options.reducedMotion) || Boolean(g.matchMedia && g.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas2D 上下文不可用');
    this.ctx = ctx as CanvasRenderingContext2D;
    this.draw = new Draw(this.ctx as any);
    this.backend = new LocalAccountBackend({ devMock: this.devMock, storage: options.storage, policy: ACCOUNT_POLICY });
    attachFlows(this);
    this.audio = createAudioSafe();
    this.settings = { music: true, sfx: true, screenShake: true, damageNumbers: true, highContrast: true };
    this.battleGraphics = new BattleGraphicsAdapter(options.graphics ?? null, this.settings as AppGraphicsSettings, this.reducedMotion);
    canvas.style.background = '#10161C';
    canvas.tabIndex = 0;
    try { canvas.style.outline = 'none'; canvas.style.touchAction = 'none'; } catch { /* */ }
    this.bindEvents();
    this.resize();
    this.startBoot();
    this.lastFrame = nowMs();
    if (this.devMock) this.installDevHook();
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  // ---------- lifecycle / loop ----------
  private startBoot(): void {
    this.bootStartedAt = nowMs(); this.bootProgress = 0; this.ready = false; this.backendLoaded = false; this.fatalError = null; this.bootFailure = null;
    void this.loadBackend();
  }
  private async loadBackend(): Promise<void> {
    try {
      await this.backend.load();
      this.backendLoaded = true;
      const phase = this.backend.getPhase();
      this.settings = settingsOrDefaults(this.backend.getSnapshot());
      this.battleGraphics.syncSettings(this.settings as AppGraphicsSettings, this.reducedMotion);
      this.audio.applySettings(Boolean(this.settings.music), Boolean(this.settings.sfx));
      if (phase === 'unreadable') { this.router.reset([{ ui: 'UI03' }]); this.openModal('MD07', 'profile_unreadable', { message: this.backend.getLoadError() || '本机存档无法读取，请重试。' }); }
      else if (phase === 'load_failed') { this.router.reset([{ ui: 'UI01' }]); this.openModal('MD07', 'load_failed', { message: this.backend.getLoadError() || '读取本机存档失败' }); }
      else if (phase === 'onboarding') { this.router.reset([{ ui: 'UI02', mode: 'onboarding' }]); }
      else { this.router.reset([{ ui: 'UI03' }]); }
    } catch (e) { this.backendLoaded = true; this.router.reset([{ ui: 'UI03' }]); this.fatalError = '启动失败：' + this.errText(e); }
  }
  private bindEvents(): void {
    const on = (target: EventTarget, type: string, fn: EventListenerOrEventListenerObject, opts?: any) => { target.addEventListener(type, fn, opts); this.listeners.push({ target, type, fn, opts }); };
    on(this.canvas, 'pointerdown', (ev: any) => this.onPointerDown(ev));
    on(this.canvas, 'pointermove', (ev: any) => this.onPointerMove(ev));
    on(this.canvas, 'pointerup', (ev: any) => this.onPointerUp(ev));
    on(this.canvas, 'pointercancel', (ev: any) => this.onPointerCancel(ev));
    on(this.canvas, 'pointerleave', (ev: any) => { if (ev.pointerType === 'mouse') this.pointerLogical = { x: -1, y: -1 }; });
    on(this.canvas, 'contextmenu', (ev: any) => ev.preventDefault());
    on(this.canvas, 'keydown', (ev: any) => { if (ev.key === 'Escape') { ev.preventDefault(); this.handleBack(); } });
    on(window, 'resize', () => this.resize());
    // Losing window focus alone must not suspend audio/playback (devtools, dialogs, alt-tab blips are common):
    // the document visibility handler is the single background/foreground authority, so BGM keeps playing
    // while the page stays visible. Pointer cancel likewise clears only the touch state.
    on(document, 'visibilitychange', () => { if (document.hidden) this.onHostBackground('visibility'); else { this.lastFrame = nowMs(); this.audio.restore(); } });
    on(window, 'focus', () => { try { if (!document.hidden && this.router.top?.ui !== 'UI16') this.audio.resume(); } catch { /* audio must not break focus */ } });
    on(window, 'error', (ev: any) => { try { const msg = ev && (ev.message || (ev.error && ev.error.message)); if (msg) { this.fatalError = '脚本错误：' + String(msg); this.toastShow('发生错误：' + String(msg)); } } catch { /* */ } });
    on(window, 'unhandledrejection', (ev: any) => { try { const r = ev && ev.reason; const msg = r && (r.message || r); if (msg) { this.fatalError = '未处理的异步错误：' + String(msg); this.toastShow('发生错误：' + String(msg)); } } catch { /* */ } });
  }
  /** Read CSS safe-area insets (notches / home indicator) through a tiny offscreen probe. Missing env() resolves to 0. */
  private readInsets(): InsetsPx {
    const zero: InsetsPx = { top: 0, right: 0, bottom: 0, left: 0 };
    try {
      if (typeof document === 'undefined' || !document.body) return zero;
      if (!this.safeProbe) {
        const probe = document.createElement('div');
        probe.setAttribute('aria-hidden', 'true');
        probe.style.cssText = 'position:fixed;left:-1px;top:-1px;width:0;height:0;visibility:hidden;pointer-events:none;box-sizing:content-box;padding-top:env(safe-area-inset-top,0px);padding-right:env(safe-area-inset-right,0px);padding-bottom:env(safe-area-inset-bottom,0px);padding-left:env(safe-area-inset-left,0px);';
        document.body.appendChild(probe); this.safeProbe = probe;
      }
      const cs = window.getComputedStyle(this.safeProbe);
      const px = (v: string) => { const n = parseFloat(v); return Number.isFinite(n) && n > 0 ? n : 0; };
      return { top: px(cs.paddingTop), right: px(cs.paddingRight), bottom: px(cs.paddingBottom), left: px(cs.paddingLeft) };
    } catch { return zero; }
  }
  resize(): void {
    let w = 0, h = 0;
    try { const r = this.canvas.getBoundingClientRect(); w = r.width; h = r.height; } catch { /* */ }
    if (!w || !h) { w = (this.canvas as any).clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 720); h = (this.canvas as any).clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 1280); }
    this.cssW = Math.max(1, w); this.cssH = Math.max(1, h);
    const rawDpr = typeof window !== 'undefined' && (window as any).devicePixelRatio || 1;
    this.vp = computeViewport(this.cssW, this.cssH, this.readInsets(), rawDpr);
    setViewport(this.vp);
    this.dpr = this.vp.dpr; this.scale = this.vp.scale; this.offX = this.vp.offsetX; this.offY = this.vp.offsetY;
    const bw = Math.max(1, Math.round(this.cssW * this.dpr)); const bh = Math.max(1, Math.round(this.cssH * this.dpr));
    if (this.canvas.width !== bw) this.canvas.width = bw;
    if (this.canvas.height !== bh) this.canvas.height = bh;
  }
  dispose(): void {
    if (this.disposed) return; this.disposed = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    for (const l of this.listeners) { try { l.target.removeEventListener(l.type, l.fn, l.opts); } catch { /* */ } }
    this.listeners = [];
    if (this.adTimer) { clearTimeout(this.adTimer); this.adTimer = 0; }
    try { this.battleGraphics.dispose(); } catch { /* visual-only cleanup */ }
    this.backend.setCombatActive(false);
    try { this.audio.dispose(); } catch { /* */ }
    if (this.safeProbe) { try { this.safeProbe.remove(); } catch { /* */ } this.safeProbe = null; }
    if (this.devHookInstalled) { try { delete (globalThis as any).__TIME_SURVIVAL__; } catch { (globalThis as any).__TIME_SURVIVAL__ = undefined; } }
  }
  private frame(_t: number): void {
    if (this.disposed) return;
    this.raf = requestAnimationFrame((tt) => this.frame(tt));
    try { this.step(nowMs()); } catch (e) {
      if (this.audio) this.audio.emit('UI_ERROR');
      this.fatalError = '运行错误：' + this.errText(e);
      try { this.render(nowMs()); } catch { /* cannot render */ }
    }
  }
  private step(now: number): void {
    if (!this.bootDone) {
      const elapsed = now - this.bootStartedAt;
      this.bootProgress = this.backendLoaded ? Math.min(100, 60 + (elapsed / 500) * 40) : Math.min(55, (elapsed / 500) * 55);
      if (this.backendLoaded && elapsed >= 600) { this.bootDone = true; this.bootProgress = 100; }
      else { this.render(now); return; }
    }
    if (this.backendLoaded && !this.ready) {
      const ph = this.backend.getPhase();
      this.ready = ph === 'ready' || ph === 'onboarding' || ph === 'unreadable';
    }
    this.syncBootRoutes();
    this.updateLoading(now);
    this.updateAdFlow(now);
    this.stepSimulation(now);
    try { this.audio.tick(); } catch { /* audio is non-fatal */ }
    this.syncSavePrompt();
    this.render(now);
  }
  private bootRouteSynced = false;
  private syncBootRoutes(): void {
    if (!this.bootDone) return;
    if (!this.bootRouteSynced) { this.bootRouteSynced = true; }
    const phase = this.backend.getPhase();
    if (this.router.depth === 0) this.router.reset([{ ui: phase === 'onboarding' ? 'UI02' : 'UI03', mode: phase === 'onboarding' ? 'onboarding' : undefined }]);
  }
  private errText(e: unknown): string { return e instanceof Error ? (e.stack || e.message) : String(e); }

  // ---------- input ----------
  private logicalFromClient(clientX: number, clientY: number): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    const sx = (clientX - r.left - this.offX) / Math.max(0.0001, this.scale);
    const sy = (clientY - r.top - this.offY) / Math.max(0.0001, this.scale);
    return { x: sx, y: sy };
  }
  private topRegions(): HitRegionPublic[] { return this.currentRegions(); }
  currentRegions(): HitRegionPublic[] {
    return this.draw.regions.map(r => ({ id: r.id, x: r.rect.x, y: r.rect.y, w: r.rect.w, h: r.rect.h, cx: r.rect.x + r.rect.w / 2, cy: r.rect.y + r.rect.h / 2 }));
  }
  private regionAt(p: { x: number; y: number }): { id: string; onUp?: () => void } | null {
    const regs = this.draw.regions;
    for (let i = regs.length - 1; i >= 0; i--) {
      const r = regs[i]!;
      if (r.clip && !hit(r.clip, p)) continue;
      if (hit(r.rect, p)) return { id: r.id, onUp: r.onUp };
    }
    return null;
  }
  private scrollAt(p: { x: number; y: number }): string | null {
    const ss = this.draw.scrolls;
    for (let i = ss.length - 1; i >= 0; i--) { const s = ss[i]!; if (hit(s.rect, p)) return s.id; }
    return null;
  }
  private onPointerDown(ev: any): void {
    if (this.disposed) return;
    if (ev.cancelable) ev.preventDefault();
    try { this.canvas.focus({ preventScroll: true }); } catch { /* */ }
    const p = this.logicalFromClient(ev.clientX, ev.clientY); this.pointerLogical = p;
    this.audio.unlock();
    if (this.activePointer) return;
    let pointerId = typeof ev.pointerId === 'number' ? ev.pointerId : 1;
    try { this.canvas.setPointerCapture(pointerId); } catch { /* */ }
    const region = this.regionAt(p);
    if (region) {
      this.pressedId = region.id;
      this.draw.pressedId = region.id;
      this.activePointer = { id: pointerId, role: 'region', regionId: region.id, startX: p.x, startY: p.y, lastY: p.y, moved: false };
      return;
    }
    const scrollId = this.scrollAt(p);
    if (scrollId) {
      this.activePointer = { id: pointerId, role: 'scroll', scrollId, startX: p.x, startY: p.y, lastY: p.y, moved: false };
      return;
    }
    const top = this.router.top;
if (top && top.ui === 'UI13' && !this.modal && !this.deathOfferVisible && this.snap && this.sim && this.snap.status === 'running' && this.inJoystickArea(p)) {
      this.joystick = { pointerId, ox: p.x, oy: p.y, cx: p.x, cy: p.y, active: true };
      this.activePointer = { id: pointerId, role: 'joystick', startX: p.x, startY: p.y, lastY: p.y, moved: false };
      return;
    }
    this.activePointer = { id: pointerId, role: 'none', startX: p.x, startY: p.y, lastY: p.y, moved: false };
  }
  inJoystickArea(p: { x: number; y: number }): boolean { return p.x >= 0 && p.x < UI.width - 1e-6 && p.y >= UI.safeTop + 316 && p.y <= UI.height - UI.safeBottom - 16; }
  private onPointerMove(ev: any): void {
    const p = this.logicalFromClient(ev.clientX, ev.clientY); this.pointerLogical = p;
    const ap = this.activePointer; if (!ap || (typeof ev.pointerId === 'number' && ev.pointerId !== ap.id)) return;
    const dx = p.x - ap.startX, dy = p.y - ap.startY;
    if (Math.abs(dx) + Math.abs(dy) > 10) ap.moved = true;
    if (ap.role === 'scroll' && ap.scrollId) {
      const r = this.draw.scrolls.find(s => s.id === ap.scrollId);
      if (r) {
        const max = Math.max(0, r.contentHeight - r.rect.h);
        const cur = this.scrollOffsets[ap.scrollId] ?? 0;
        const next = clamp(cur - (p.y - ap.lastY), 0, max);
        this.scrollOffsets[ap.scrollId] = next;
      }
      ap.lastY = p.y;
    } else if (ap.role === 'joystick' && this.joystick) {
      this.joystick.cx = p.x; this.joystick.cy = p.y;
    }
  }
  private onPointerUp(ev: any): void {
    const p = this.logicalFromClient(ev.clientX, ev.clientY); this.pointerLogical = p;
    const ap = this.activePointer; if (!ap || (typeof ev.pointerId === 'number' && ev.pointerId !== ap.id)) return;
    this.activePointer = null;
    if (ap.role === 'region' && ap.regionId) {
      const wasPressed = this.pressedId; this.pressedId = null;
      if (!ap.moved) {
        const reg = this.draw.regions.find(r => r.id === ap.regionId);
        if (reg && wasPressed === ap.regionId && hit(reg.rect, p) && (!reg.clip || hit(reg.clip, p))) {
          try { reg.onUp?.(); } catch (e) { this.fatalError = '操作失败：' + this.errText(e); }
        }
      }
      return;
    }
    if (ap.role === 'joystick') { this.joystick = null; }
  }
  private onPointerCancel(ev: any): void {
    const ap = this.activePointer; if (!ap) return;
    if (typeof ev.pointerId === 'number' && ev.pointerId !== ap.id) return;
    // A cancelled pointer (capture lost / OS gesture) only releases input. It is not app backgrounding and must not pause the run.
    this.activePointer = null; this.pressedId = null; this.joystick = null;
  }
  private onHostBackground(_source: string): void {
    if (this.disposed) return;
    this.audio.suspend();
    this.joystick = null;
if (this.router.top && this.router.top.ui === 'UI13' && this.sim && this.snap?.status === 'running' && !this.modal && !this.deathOfferVisible) {
      this.openPause();
    }
  }

  // ---------- routing / modals ----------
  toastShow(text: string, ms = 2200): void { this.toast = { text, until: nowMs() + ms }; }
  setRoute(frames: RouteFrame[]): void {
    this.router.reset(frames); this.afterRouteChange();
  }
  push(frame: RouteFrame): void { this.saveScrollForTop(); this.router.push(frame); this.afterRouteChange(); }
  pop(): void {
    const prev = this.router.top;
    this.router.pop();
    if (!this.router.top) this.router.reset([{ ui: 'UI03' }]);
    this.afterRouteChange(prev);
  }
  replaceTop(frame: RouteFrame): void { this.router.replaceTop(frame); this.afterRouteChange(); }
  private saveScrollForTop(): void { const t = this.router.top; if (t) this.scrollMemory[t.ui] = this.currentScroll(t.ui); }
  private currentScroll(ui: UiId): number { for (const k of Object.keys(this.scrollOffsets)) { if (k.includes(ui)) return this.scrollOffsets[k] ?? 0; } return 0; }
  private afterRouteChange(prev?: RouteFrame): void {
    const top = this.router.top;
    if (!top) return;
    this.pressedId = null; this.joystick = null;
    this.audio.showScreen(top.ui, top.ui === 'UI13' ? { mapId: this.runStageId ? String(this.stageCfg(this.runStageId)?.map_id ?? 'M01') : 'M01' } : undefined);
    if (top.ui !== 'UI13' && top.ui !== 'UI14' && top.ui !== 'UI15' && top.ui !== 'UI16') {
      // leaving battle flow
    }
    if (top.ui === 'UI03') { this.backend.setCombatActive(false); this.deathOfferVisible = false; }
    if (top.ui === 'UI07') { if (this.focusAchievementId) { this.focusAchievementCategory = this.achievementCfg(this.focusAchievementId)?.category_id ?? null; const idx = vm.buildAchievementCards(this.snapshot).filter((a: any) => a.category === this.focusAchievementCategory).findIndex((a: any) => a.id === this.focusAchievementId); this.scrollOffsets['UI07_list'] = Math.max(0, idx) * 264; this.focusAchievementUntil = nowMs() + 3000; } }
    if (top.ui === 'UI03') this.checkSaveFailureSafePoint();
    if (top.ui === 'UI06' || top.ui === 'UI10' || top.ui === 'UI03') this.adoptSettings();
  }
  private adoptSettings(): void { this.settings = settingsOrDefaults(this.backend.getSnapshot()); this.battleGraphics.syncSettings(this.settings as AppGraphicsSettings, this.reducedMotion); this.audio.applySettings(Boolean(this.settings.music), Boolean(this.settings.sfx)); }
  handleBack(): void {
    if (this.modal) { this.backModal(); return; }
    const top = this.router.top; if (!top) return;
    const now = nowMs();
    if (top.ui === 'UI14') return;
    if (top.ui === 'UI15') { if (this.chestUi && now - this.chestUi.openedAt >= 180) this.toastShow('请确认宝箱奖励'); return; }
    if (top.ui === 'UI08' && this.codexDetail) { if (now - this.codexDetailAt >= 180) { this.codexDetail = null; this.audio.emit('UI_CLOSE'); } return; }
if (top.ui === 'UI13') { if (this.snap && this.sim && this.snap.status === 'running' && !this.deathOfferVisible) this.openPause(); return; }
    if (top.ui === 'UI16') { this.continueBattle(); return; }
    if (top.ui === 'UI17') { this.homeFromSettlement(); return; }
    if (top.ui === 'UI12') { this.confirmCancelLoading(); return; }
    if (top.ui === 'UI03') { this.openModal('MD01', 'exit_game'); return; }
    if (top.ui === 'UI11') { this.pop(); return; }
    if (top.ui === 'UI05') { this.pop(); return; }
    if (top.ui === 'UI02') { if (top.mode === 'link') this.pop(); else this.openModal('MD01', 'exit_game'); return; }
    if (top.ui === 'UI10' || top.ui === 'UI09') { this.pop(); return; }
    if (top.ui === 'UI18') { this.pop(); return; }
    if (top.ui === 'UI07' || top.ui === 'UI08' || top.ui === 'UI06' || top.ui === 'UI04') { this.pop(); return; }
    this.pop();
  }
  openModal(kind: ModalKind, variant?: string, data: Record<string, any> = {}): boolean {
    const current = this.modal;
    if (!canOpenModal(current, kind)) return false;
    const now = nowMs();
    this.joystick = null;
    const spec: ModalSpec = { kind, variant, data: { ...data }, openedAt: now };
    if (current && kind === 'MD07') { this.extraModal = spec; }
    else { this.modal = spec; this.modalData = data; this.modalOpenedAt = now; this.extraModal = null; }
    this.audio.emit('UI_OPEN');
    return true;
  }
  closeModal(): void {
    if (!this.modal) return;
    const wasKind = this.modal.kind;
    if (this.modal.kind === 'MD09') { this.cancelAdFlowOnClose(); }
    if (this.extraModal) { this.extraModal = null; return; }
    this.modal = null; this.modalData = {};
    this.audio.emit('UI_CLOSE');
    this.checkSaveFailureSafePoint();
  }
  private backModal(): void {
    if (!this.modal) return;
    const m = this.modal; const now = nowMs();
    if (m.variant === 'save_failed' || m.kind === 'MD07' && (m.variant === 'profile_unreadable' || m.variant === 'load_failed')) return;
    if (m.variant === 'reset_save' || (m.kind as string) === 'MD04') return; // confirmation modals: back does not close per spec for MD04; others use cancel below
    const variant = m.variant;
    if (m.kind === 'MD01' && (variant === 'restart_run' || variant === 'exit_run' || variant === 'cancel_loading' || variant === 'exit_game' || variant === 'logout' || variant === 'launch_confirm')) { if (now - m.openedAt < 180) return; this.closeModal(); return; }
    if (m.kind === 'MD02' || m.kind === 'MD03' || m.kind === 'MD08') { if (now - m.openedAt < 180) return; this.closeModal(); return; }
    if (m.kind === 'MD05' || m.kind === 'MD06' || m.kind === 'MD09') {
      if (now - m.openedAt < 180) return;
      if (m.kind === 'MD09' && this.adFlow && ['loading','playing','saving'].includes(this.adFlow.state)) return; // do not cancel during playback
      this.closeModal(); return;
    }
    if (m.kind === 'MD04') return;
    if (m.kind === 'MD07') { if (variant === 'save_failed') return; this.closeModal(); return; }
    this.closeModal();
  }
  openPause(): void {
    if (!this.router.top || this.router.top.ui !== 'UI13') return;
    if (this.modal || this.deathOfferVisible) return;
if (!this.sim || !this.snap || !['running','upgrade','chest'].includes(this.snap.status)) return;
    this.joystick = null;
    this.push({ ui: 'UI16' });
    this.audio.pause();
  }
  homeFromSettlement(): void { this.router.reset([{ ui: 'UI03' }]); this.afterRouteChange(); this.backend.setCombatActive(false); this.checkSaveFailureSafePoint(); }
  startLoadingRun(stageId: string, heroId: string, origin: string): void { startLoadingRunFor(this, stageId, heroId, origin); }
  continueBattle(): void {
    const top = this.router.top;
    if (!top || top.ui !== 'UI16') return;
    this.router.pop();
    this.audio.resume();
    this.afterRouteChange(top);
  }
  private checkSaveFailureSafePoint(): void {
    if (this.backend.enterSafePoint()) this.openModal('MD07', 'save_failed');
  }
  private syncSavePrompt(): void {
    const status = this.backend.getSaveStatus();
    const tu = this.router.top?.ui;
    if (status.md07Visible && !this.modal && !this.deathOfferVisible && tu !== 'UI13' && tu !== 'UI17' && tu !== 'UI14' && tu !== 'UI15' && tu !== 'UI16') {
      this.openModal('MD07', 'save_failed');
    }
  }
  // ---------- persistence helpers ----------
  submit(commands: AccountCommand[], opts: { mutationId?: string } = {}): boolean {
    const res = this.backend.submit(commands, opts);
    if (!res.ok) { this.toastShow(res.message || '操作未通过校验'); this.audio.emit('UI_ERROR'); return false; }
    this.syncSeenFromSim();
    return true;
  }
  setSetting(key: string, value: any): void {
    if (!['music','sfx','screenShake','damageNumbers','highContrast'].includes(key)) return;
    const res = this.backend.submit([{ type: 'SET_SETTING', key, value: value === null ? null : value } as any]);
    if (!res.ok) { this.toastShow(res.message || '设置保存失败'); return; }
    this.settings = settingsOrDefaults(this.backend.getSnapshot());
    this.battleGraphics.syncSettings(this.settings as AppGraphicsSettings, this.reducedMotion);
    this.audio.applySettings(Boolean(this.settings.music), Boolean(this.settings.sfx));
    if (this.router.top?.ui === 'UI13') this.audio.showScreen('UI13', { mapId: String(this.stageCfg(this.runStageId)?.map_id ?? 'M01') });
  }
  markOnboardedAndEnter(): void {
    const res = this.backend.submit([{ type: 'SET_SETTING', key: 'onboarded', value: true } as any]);
    if (!res.ok) { this.toastShow(res.message || '无法保存，请重试'); return; }
    this.backend.enterReady();
    this.router.reset([{ ui: 'UI03' }]);
    this.afterRouteChange();
  }

  // ---------- data accessors used by pages/modals ----------
  get snapshot(): AccountSnapshot { return this.backend.getSnapshot(); }
  get settingsView(): Record<string, any> { return { ...this.settings, ...settingsOrDefaults(this.snapshot) }; }
  heroCfg(id: string): any { return (GAME_DATA.heroes?.heroes ?? []).find((h: any) => h.id === id); }
  stageCfg(id: string): any { return vm.stageCfgList().find((s: any) => s.id === id); }
  upgradeCfg(id: string): any { return vm.upgradeCfgList().find((u: any) => u.id === id); }
  achievementCfg(id: string): any { return vm.achievementCfgList().find((a: any) => a.id === id); }
  get todayLocal(): string { const d = new Date(); const y = d.getFullYear(); const m = String(d.getMonth() + 1).padStart(2, '0'); const dd = String(d.getDate()).padStart(2, '0'); return y + '-' + m + '-' + dd; }
  currentStageId(): string { const snap = this.snapshot; const saved = snap.lastStageId || 'S01'; const stages = vm.stageCfgList().filter((s: any) => (snap.unlockedStageIds ?? []).includes(s.id)); if (stages.some((s: any) => s.id === saved)) return saved; return stages[0]?.id ?? 'S01'; }
  stageBestMs(stageId: string): number | null { const snap = this.snapshot as any; let best: number | null = null; for (const k of Object.keys(snap.settlements ?? {})) { const s = snap.settlements[k]; if (s.stageId === stageId && s.outcome === 'clear') { const ms = stageId === this.lastResultStage ? (snap.__dummy ?? 0) : 0; void ms; } } void best; return null; }
  lastResultStage = '';
  openModalData(): Record<string, any> { return this.modal ? (this.modal.data ?? {}) : {}; }
  phaseAfterSave(): SaveStatus { return this.backend.getSaveStatus(); }

  // placeholder methods replaced/extended below for flows
  private get adTimer(): any { return (this as any)._adTimer ?? 0; }
  private set adTimer(v: any) { (this as any)._adTimer = v; }
  private updateLoading(now: number): void { updateLoadingRuntime(this, now); }
  private updateAdFlow(_now: number): void { /* timers drive ad state */ }
  private stepSimulation(now: number): void { stepSimulationRuntime(this, now); }
  private syncSeenFromSim(): void { }
  private confirmCancelLoading(): void { this.openModal('MD01', 'cancel_loading'); }
  private cancelAdFlowOnClose(): void { closeAdFlowRuntime(this); }

  // ---------- rendering ----------
  private render(now: number): void {
    const c = this.ctx; if (!c) return;
    const d = this.draw;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#10161C'; c.fillRect(0, 0, this.canvas.width, this.canvas.height);
    c.setTransform(this.dpr * this.scale, 0, 0, this.dpr * this.scale, this.dpr * this.offX, this.dpr * this.offY);
    // Presented (non-portrait) canvases letterbox the 720x1280 stage. Clip all logical drawing to that stage so wide
    // world draw calls, FX and shaders can never leak entities into the dark margins outside the play field.
    c.save(); c.beginPath(); c.rect(0, 0, UI.width, UI.height); c.clip();
    const now2 = now;
    d.beginFrame(now2, this.reducedMotion);
    d.pressedId = this.pressedId;
    const top = this.router.top ?? { ui: 'UI01' as UiId };
    if (!this.bootDone) {
      renderPage(this, d, 'UI01', top, now2);
    } else {
      if (top.ui === 'UI13' || top.ui === 'UI14' || top.ui === 'UI15' || top.ui === 'UI16') this.renderBattleFrame(d, top, now2);
      renderPage(this, d, top.ui, top, now2);
      if (this.deathOfferVisible && top.ui === 'UI13' && !this.modal) { d.blockUnderlying(); renderDeathOffer(this, d, now2); }
      if (this.modal) this.renderModalLayer(d, now2);
    }
    // global readable fatal error strip (never hidden)
    if (this.fatalError) {
      const b = { x: 24, y: Math.max(24, UI.safeTop), w: 672, h: 128 };
      d.round(b, 14, 'rgba(120,24,20,0.96)'); d.roundOutline(b, 14, '#FFB4A8', 3);
      d.wrapped(this.fatalError, b.x + 16, b.y + 12, b.w - 32, 20, 26, '#FFFFFF', 600, 4);
    }
    if (this.toast && now2 < this.toast.until && !this.modal) drawToast(d, { x: 60, y: UI.height - UI.safeBottom - 166, w: 600, h: 72 }, this.toast.text);
    // focus ring for keyboard/accessibility state (pressed)
    c.restore();
  }
  private renderBattleFrame(d: Draw, top: RouteFrame, now: number): void {
    renderBattle(this, d, now, top.ui);
  }
  private renderModalLayer(d: Draw, now: number): void {
    if (!this.modal) return;
    const topSpec = this.extraModal ?? this.modal;
    d.blockUnderlying();
    d.collect = true;
    renderModal(this, d, topSpec, now);
    if (this.extraModal && this.modal) {
      // underlying modal first, then top MD07 block; regions from top only
    }
  }


  get devHookInstalled(): boolean { return Boolean((this as any).__devHook); }
  installDevHook(): void {
    (this as any).__devHook = true;
    const app = this;
    (globalThis as any).__TIME_SURVIVAL__ = {
      version: 1,
      getState(): any { return app.devState(); },
      getHitRegions(): HitRegionPublic[] { return app.currentRegions(); },
      /** Read-only deep copy of the latest render/run snapshot; never drains sim events or mutates the app. */
      getObservation(): any { try { return app.snap ? JSON.parse(JSON.stringify(app.snap)) : null; } catch { return null; } },
      startSolo(stageId: string, heroId: string): boolean { return app.devStartSolo(stageId, heroId); },
      devXp(amount: number): any { return app.devDebug((s: any) => s.debugGrantXp(Number(amount) || 0)); },
      devSetTime(seconds: number): any { return app.devDebug((s: any) => s.debugSetTime(Number(seconds) || 0)); },
      devSpawnEnemy(typeId: string, x?: number, y?: number, opts?: any): any { return app.devDebug((s: any) => s.debugSpawnEnemy(String(typeId || 'E01'), x, y, opts || {})); },
      devSpawnChest(kind: string): any { return app.devDebug((s: any) => s.debugSpawnChest(String(kind || 'CHEST01'))); },
      devKillAll(): any { return app.devDebug((s: any) => s.debugKillAllEnemies()); },
      devGodMode(on: boolean): any { return app.devDebug((s: any) => s.debugGodMode(Boolean(on))); },
      devSetSpawning(on: boolean): any { return app.devDebug((s: any) => s.debugSetSpawning(Boolean(on))); },
      devSetPlayerPos(x: number, y: number): any { return app.devDebug((s: any) => s.debugSetPlayerPos(Number(x), Number(y))); },
      getDebug(): any { return { devMock: app.devMock, faults: app.backend.devFaults, save: app.backend.getSaveStatus(), revision: app.backend.getPersistedRevision(), adFlow: app.adFlow ? { ...app.adFlow } : null, graphics: app.battleGraphics.diagnostics() }; },
      getGraphicsDebug(): any { return app.battleGraphics.diagnostics(); },
    };
  }
  /** Dev-only bridge to the simulation's own debug hooks; never installed outside devMock. It changes sim state via core/sim debug methods only, then refreshes the real snapshot. */
  devDebug(fn: (sim: any) => any): any {
    if (!this.devMock || !this.sim) return this.devState();
    try { const out = fn(this.sim); refreshRun(this); return { ok: true, result: out === undefined ? null : out, state: this.devState() }; } catch (e) { return { ok: false, error: this.errText(e), state: this.devState() }; }
  }
  devState(): any {
    const top = this.router.top; const s = this.snap; const modal = this.extraModal ?? this.modal;
    let audio: any = null; try { audio = this.audio.diagnostics(); } catch { audio = null; }
    return {
      ready: this.ready && this.bootDone, bootDone: this.bootDone, ui: top?.ui ?? null, mode: top?.mode ?? null, modal: modal ? modal.kind : null, modalVariant: modal?.variant ?? null,
phase: this.backend.getPhase(), runStatus: s ? s.status : null, time: s ? s.time : null,
      enemies: s ? s.enemies.length : 0, player: s ? { hp: s.player.hp, maxHp: s.player.maxHp, x: s.player.x, y: s.player.y, level: s.player.level } : null,
      gold: this.snapshot.gold, level: s ? s.player.level : null, kills: s ? s.player.kills : null, achCount: Object.keys(this.snapshot.achievements ?? {}).length,
      error: this.fatalError, stack: top ? this.router.stack : [], savePhase: this.backend.getSaveStatus().phase, save: this.backend.getSaveStatus(),
      audio, deathOffer: this.deathOfferVisible, adState: this.adFlow ? this.adFlow.state : null, chest: s ? s.status === 'chest' : false, cards: s ? (s.cards ?? []).length : 0,
      loading: this.loading ? { ...this.loading } : null, toast: this.toast?.text ?? null, settings: this.settings, revision: this.backend.getPersistedRevision(),
      viewport: { cssWidth: this.vp.cssWidth, cssHeight: this.vp.cssHeight, width: this.vp.width, height: this.vp.height, scale: this.vp.scale, safeTop: this.vp.safeTop, safeBottom: this.vp.safeBottom, presented: this.vp.presented },
      stageId: this.runStageId, heroId: this.runHeroId, appVersion: '0.1.0-dev',
      graphics: this.battleGraphics.diagnostics(),
    };
  }
  devStartSolo(stageId: string, heroId: string): boolean {
    if (!this.devMock) return false;
    try {
      if (!this.stageCfg(stageId)) stageId = 'S01';
      if (!this.heroCfg(heroId)) heroId = 'C01';
      this.bootDone = true; this.ready = true;
      if (this.backend.getPhase() === 'onboarding') { this.backend.enterReady(); }
      this.router.reset([{ ui: 'UI03' }, { ui: 'UI12', params: { stageId, heroId, origin: 'test' } }]);
      this.startLoadingRun(stageId, heroId, 'test');
      return true;
    } catch { return false; }
  }
}

// ---------- battle rendering ----------
function renderBattle(app: CanvasApp, d: Draw, now: number, topUi: UiId): void {
  const s = app.snap; const c = d.ctx;
  d.fill({ x: 0, y: 0, w: UI.width, h: UI.height }, '#10161C');
  if (!s) {
    if (topUi === 'UI16') { /* draw nothing */ }
    return;
  }
  app.battleGraphics.beginRun(String(app.runId || 'run'), String(s.heroId ?? app.runHeroId ?? 'C01'));
  app.battleGraphics.syncSettings(app.settingsView as AppGraphicsSettings, app.reducedMotion);
  const rendered = app.battleGraphics.render(c as any, battleRenderSnapshot(s), visualTickForTime(Number(s.time)));
  if (!rendered) drawWorld(app, d, now);
  if ((topUi === 'UI13' || topUi === 'UI14' || topUi === 'UI15' || topUi === 'UI16') && !app.deathOfferVisible) drawHud(app, d, now);
  // Input feedback is a HUD/overlay concern, independent of whichever world renderer is active.
  if (topUi === 'UI13' && !app.modal && !app.deathOfferVisible && app.joystick?.active) drawJoystickRing(d, app.joystick);
  if (topUi === 'UI16') { d.scrim(); }
}

/** Presentation-only enrichment: live map config supplies landmark coordinates for the scenery layer.
 * Core simulation snapshot stays the single source of gameplay state; no fields are mutated. */
function battleRenderSnapshot(s: any): any {
  try {
    const maps: any[] = Array.isArray((GAME_DATA as any)?.maps?.maps) ? (GAME_DATA as any).maps.maps : [];
    const mapCfg = maps.find((m) => m && m.id === s.mapId) ?? maps.find((m) => m && m.id === worldMapForStage(s.stageId));
    if (mapCfg && Array.isArray(mapCfg.landmarks)) return { ...s, mapId: s.mapId ?? mapCfg.id, landmarks: mapCfg.landmarks };
  } catch { /* scenery enrichment is optional */ }
  return s;
}
function worldMapForStage(stageId: unknown): string {
  const stages: any[] = Array.isArray((GAME_DATA as any)?.stages?.stages) ? (GAME_DATA as any).stages.stages : [];
  const st = stages.find((x) => x && x.id === stageId);
  return typeof st?.map_id === 'string' ? st.map_id : '';
}

function drawWorld(app: CanvasApp, d: Draw, now: number): void {
  const s = app.snap; const c = d.ctx;
  const camX = s.cameraX, camY = s.cameraY;
  const tx = (x: number) => x - camX + 360; const ty = (y: number) => y - camY + 640;
  // world background tiles
  d.fill({ x: 0, y: 0, w: 720, h: 1280 }, '#131B20');
  const grid = 64; const x0 = Math.floor((camX - 360) / grid) * grid; const y0 = Math.floor((camY - 640) / grid) * grid;
  for (let gx = x0; gx < camX + 360 + grid; gx += grid) for (let gy = y0; gy < camY + 640 + grid; gy += grid) {
    const even = ((Math.floor(gx / grid) + Math.floor(gy / grid)) & 1) === 0;
    if (even) d.fill({ x: tx(gx), y: ty(gy), w: grid, h: grid }, '#162027');
    d.fill({ x: tx(gx), y: ty(gy), w: 2, h: 2 }, 'rgba(230,168,69,0.10)');
  }
  // world bounds
  const w = s.world; if (w) {
    d.roundOutline({ x: tx(0), y: ty(0), w: w.width, h: w.height }, 8, 'rgba(230,168,69,0.35)', 3);
  }
  // obstacles
  for (const o of s.obstacles ?? []) {
    if (o.active === false) continue;
    if (typeof o.w === 'number' && typeof o.h === 'number') {
      d.round({ x: tx(o.x - o.w / 2), y: ty(o.y - o.h / 2), w: o.w, h: o.h }, 6, '#4E3F30');
      d.roundOutline({ x: tx(o.x - o.w / 2), y: ty(o.y - o.h / 2), w: o.w, h: o.h }, 6, '#8B6E4E', 2);
    } else { d.round({ x: tx(o.x - o.r), y: ty(o.y - o.r), w: o.r * 2, h: o.r * 2 }, 6, '#4E3F30'); }
    if (o.maxHp) { d.round({ x: tx(o.x - o.r), y: ty(o.y - o.r - 16), w: o.r * 2, h: 6 }, 3, '#0C1116'); d.fill({ x: tx(o.x - o.r), y: ty(o.y - o.r - 16), w: o.r * 2 * Math.max(0, o.hp / o.maxHp), h: 6 }, '#6FA88A'); }
  }
  // chests
  for (const ch of s.chests ?? []) { if (!ch.opened) { const r = ch.radius || 22; d.round({ x: tx(ch.x - r), y: ty(ch.y - r), w: r * 2, h: r * 2 }, 6, ch.kind === 'CHEST02' ? '#D4A24C' : '#B68B47'); d.roundOutline({ x: tx(ch.x - r), y: ty(ch.y - r), w: r * 2, h: r * 2 }, 6, '#FFE08A', 3); } }
  // zones (telegraphs)
  for (const z of s.zones ?? []) {
    const alpha = clamp(z.ttl ? 1 - z.ttl / Math.max(0.01, z.ttl + z.age) : 0.5, 0.08, 0.7);
    const color = z.owner === 'player' ? 'rgba(230,168,69,' + (0.25 * alpha).toFixed(3) + ')' : 'rgba(217,83,79,' + (0.35 * alpha).toFixed(3) + ')';
    const stroke = z.owner === 'player' ? '#E6A845' : '#E06055';
    if (z.kind && /line|beam|rect|path|slash/i.test(z.kind) && z.length && z.width) {
      const ang = z.angle || 0; const x1 = tx(z.x - z.radius * Math.cos(ang)), y1 = ty(z.y - z.radius * Math.sin(ang)); const x2 = tx(z.x - z.radius * Math.cos(ang) + z.length * Math.cos(ang)), y2 = ty(z.y - z.radius * Math.sin(ang) + z.length * Math.sin(ang));
      d.ctx.save(); d.ctx.strokeStyle = color; d.ctx.lineWidth = z.width; d.ctx.beginPath(); d.ctx.moveTo(x1, y1); d.ctx.lineTo(x2, y2); d.ctx.stroke(); d.ctx.restore();
    } else {
      const r = z.radius || 40; d.ctx.save(); d.ctx.fillStyle = color; d.ctx.beginPath(); d.ctx.ellipse(tx(z.x), ty(z.y), r, r, 0, 0, Math.PI * 2); d.ctx.fill(); d.ctx.restore();
    }
  }
  // pickups
  for (const p of s.pickups ?? []) {
    const colors: Record<string, string> = { ITEM01: '#5CC8A8', ITEM02: '#E6A845', ITEM03: '#D96C6C', ITEM04: '#6BA8E6', ITEM05: '#F1E07A', ITEM06: '#D4A24C' };
    const col = colors[p.typeId] ?? '#5CC8A8'; const r = Math.max(8, p.radius || 10);
    d.round({ x: tx(p.x - r), y: ty(p.y - r), w: r * 2, h: r * 2 }, Math.min(6, r), col);
    d.roundOutline({ x: tx(p.x - r), y: ty(p.y - r), w: r * 2, h: r * 2 }, Math.min(6, r), 'rgba(255,255,255,0.45)', 1.5);
  }
  // projectiles
  for (const pr of s.projectiles ?? []) {
    const r = Math.max(3, pr.radius || 5); const col = pr.owner === 'player' ? '#FFD37A' : '#FF7B6E';
    d.ctx.save(); d.ctx.fillStyle = col; d.ctx.beginPath(); d.ctx.arc(tx(pr.x), ty(pr.y), r, 0, Math.PI * 2); d.ctx.fill(); d.ctx.restore();
  }
  // enemies
  for (const e of s.enemies ?? []) {
    const r = e.radius || 14; const x = tx(e.x), y = ty(e.y);
    const size = (e.category === 'boss' ? 48 : e.category === 'elite' ? 36 : 22) * (r > 0 ? Math.max(0.8, Math.min(1.6, r / 14)) : 1);
    const base = e.category === 'boss' ? '#7C3F5E' : e.category === 'elite' ? '#7A4B8C' : '#4B6B5A';
    d.ctx.save(); d.ctx.fillStyle = e.hitFlash ? '#FFFFFF' : base; d.ctx.beginPath(); d.ctx.ellipse(x, y, size * 0.75, size * 0.95, 0, 0, Math.PI * 2); d.ctx.fill(); d.ctx.restore();
    // eyes
    d.fill({ x: x - size * 0.32, y: y - size * 0.15, w: 5, h: 5 }, '#FFE08A'); d.fill({ x: x + size * 0.12, y: y - size * 0.15, w: 5, h: 5 }, '#FFE08A');
    if (e.hp < e.maxHp && e.category !== 'boss') {
      const bw = size * 1.6; d.fill({ x: x - bw / 2, y: y - size - 10, w: bw, h: 5 }, '#0C1116'); d.fill({ x: x - bw / 2, y: y - size - 10, w: bw * clamp(e.hp / e.maxHp, 0, 1), h: 5 }, e.category === 'elite' ? '#C596E0' : '#7FD4A6');
    }
  }
  // player
  const pl = s.player; if (pl) {
    const px = tx(pl.x), py = ty(pl.y); const size = 26;
    d.ctx.save(); d.ctx.fillStyle = pl.invulnerable ? 'rgba(255,255,255,0.75)' : '#F3D9A4'; d.ctx.beginPath(); d.ctx.ellipse(px, py, size * 0.65, size * 0.92, 0, 0, Math.PI * 2); d.ctx.fill(); d.ctx.restore();
    d.round({ x: px - size * 0.25, y: py - size * 0.12, w: 2, h: 2 }, 1, '#231F1A');
    // small warm lamp glow
    const grd = c.createRadialGradient(px, py, 4, px, py, 150); grd.addColorStop(0, 'rgba(230,168,69,0.10)'); grd.addColorStop(1, 'rgba(230,168,69,0)'); c.save(); c.fillStyle = grd; c.beginPath(); c.arc(px, py, 150, 0, Math.PI * 2); c.fill(); c.restore();
  }
}

/** Always-visible touch joystick (base ring, active stick and direction spoke). */
function drawJoystickRing(d: Draw, j: { ox: number; oy: number; cx: number; cy: number }): void {
  d.ctx.save();
  d.ctx.fillStyle = 'rgba(10,16,21,0.18)'; d.ctx.beginPath(); d.ctx.arc(j.ox, j.oy, 72, 0, Math.PI * 2); d.ctx.fill();
  d.ctx.strokeStyle = 'rgba(248,240,222,0.72)'; d.ctx.lineWidth = 4; d.ctx.beginPath(); d.ctx.arc(j.ox, j.oy, 72, 0, Math.PI * 2); d.ctx.stroke();
  d.ctx.strokeStyle = 'rgba(230,168,69,0.45)'; d.ctx.lineWidth = 2; d.ctx.beginPath(); d.ctx.arc(j.ox, j.oy, 44, 0, Math.PI * 2); d.ctx.stroke();
  const dx = j.cx - j.ox, dy = j.cy - j.oy; const len = Math.hypot(dx, dy); const cl = len > 56 ? 56 / len : 1;
  const kx = j.ox + dx * cl, ky = j.oy + dy * cl;
  if (len > 4) { d.ctx.strokeStyle = 'rgba(255,224,138,0.55)'; d.ctx.lineWidth = 6; d.ctx.lineCap = 'round'; d.ctx.beginPath(); d.ctx.moveTo(j.ox, j.oy); d.ctx.lineTo(kx, ky); d.ctx.stroke(); }
  d.round({ x: kx - 30, y: ky - 30, w: 60, h: 60 }, 30, 'rgba(230,168,69,0.82)'); d.roundOutline({ x: kx - 30, y: ky - 30, w: 60, h: 60 }, 30, '#FFE08A', 3);
  d.ctx.restore();
}

function drawHud(app: CanvasApp, d: Draw, now: number): void {
  const s = app.snap; if (!s) return;
  const p = s.player; const top = UI.safeTop;
  // Readability gradient behind the live HUD; every row moves with the reported safe top.
  d.fill({ x: 0, y: 0, w: 720, h: top + 256 }, 'rgba(11,16,21,0.64)');
  // Health
  d.round({ x: 24, y: top + 14, w: 272, h: 36 }, 18, 'rgba(12,17,22,0.92)');
  const hpRatio = clamp(p.hp / Math.max(1, p.maxHp), 0, 1);
  const hpColor = p.hp / Math.max(1, p.maxHp) < 0.3 ? '#D9534F' : '#C84B4B';
  if (hpRatio > 0) d.round({ x: 28, y: top + 18, w: Math.max(8, 264 * hpRatio), h: 28 }, 14, hpColor);
  drawGlyph(d, 'heart', 46, top + 32, 20, '#FFF3DC');
  d.text(Math.ceil(p.hp) + ' / ' + Math.ceil(p.maxHp), 94, top + 33, { size: 22, weight: 700, color: '#FFFFFF', baseline: 'middle' });
  // Level badge (left, below health)
  d.round({ x: 24, y: top + 58, w: 128, h: 42 }, 10, 'rgba(42,52,60,0.94)');
  d.roundOutline({ x: 24, y: top + 58, w: 128, h: 42 }, 10, '#5C6D76', 2);
  d.text(tr('hud.level', '等级') + ' ' + p.level, 88, top + 80, { size: 22, weight: 700, color: '#F8F0DE', align: 'center', baseline: 'middle', maxWidth: 116 });
  // Timer, centered and aligned to the plus-shaped screen centre.
  const remaining = Math.max(0, (s.duration ?? 600) - (s.time ?? 0));
  d.round({ x: 308, y: top + 10, w: 104, h: 62 }, 14, 'rgba(20,28,35,0.94)');
  d.roundOutline({ x: 308, y: top + 10, w: 104, h: 62 }, 14, '#4A5A63', 2);
  drawGlyph(d, 'clock', 328, top + 41, 18, '#E6A845');
  d.text(fmtClock(remaining), 374, top + 42, { size: 27, weight: 700, color: '#F8F0DE', align: 'center', baseline: 'middle', maxWidth: 78 });
  // Gold chip below the timer/right cluster, clear of the pause hit area.
  d.round({ x: 424, y: top + 58, w: 164, h: 42 }, 12, 'rgba(48,37,18,0.94)');
  d.roundOutline({ x: 424, y: top + 58, w: 164, h: 42 }, 12, '#A98142', 1.5);
  d.ctx.save(); d.ctx.fillStyle = '#E6A845'; d.ctx.beginPath(); d.ctx.arc(446, top + 79, 12, 0, Math.PI * 2); d.ctx.fill(); d.ctx.restore();
  d.text('金', 446, top + 80, { size: 17, weight: 700, color: '#3A2A12', align: 'center', baseline: 'middle' });
  d.text(fmtInt(p.gold), 576, top + 80, { size: 24, weight: 700, color: '#FFE08A', align: 'right', baseline: 'middle', maxWidth: 106 });
  // Pause button (same public hit id)
  const pauseRect = { x: 604, y: top + 10, w: 96, h: 96 };
  d.round(pauseRect, 18, app.draw.pressedId === 'hud_pause' ? '#10161C' : 'rgba(20,28,35,0.9)'); d.roundOutline(pauseRect, 18, '#4A5A63', 2);
  drawGlyph(d, 'pause', 652, top + 58, 34, '#F8F0DE'); d.region('hud_pause', pauseRect, () => app.openPause());
  // Experience bar
  const xpRatio = clamp(p.xp / Math.max(1, p.xpNeed), 0, 1);
  d.round({ x: 24, y: top + 106, w: 672, h: 12 }, 6, '#0C1116'); if (xpRatio > 0) d.round({ x: 24, y: top + 106, w: Math.max(6, 672 * xpRatio), h: 12 }, 6, '#E6A845');
  // Five weapon cards: real sprite + Chinese display name + level + recharge bar.
  const weapons = p.weapons ?? []; const heroId = app.runHeroId ?? s.heroId ?? 'C01';
  for (let i = 0; i < 5; i++) {
    const w = weapons[i]; const x = 24 + i * 134, y = top + 130, cw = 126, ch = 68;
    d.round({ x, y, w: cw, h: ch }, 12, w ? 'rgba(46,37,21,0.94)' : 'rgba(20,28,35,0.56)');
    d.roundOutline({ x, y, w: cw, h: ch }, 12, w ? '#C79A4D' : '#34424B', w ? 2 : 1.5);
    if (!w) continue;
    const wid = String(w.id); const name = weaponNameForHero(wid, heroId);
    if (!drawHudSprite(app, d, 'weapon', wid, x + 26, y + 32, 34)) {
      d.round({ x: x + 5, y: y + 11, w: 42, h: 42 }, 10, 'rgba(230,168,69,0.16)'); drawGlyph(d, 'star', x + 26, y + 32, 24, '#FFE08A');
    }
    d.text(name, x + 51, y + 9, { size: 19, weight: 700, color: '#FFE8B0', baseline: 'top', maxWidth: 69 });
    d.text('Lv.' + w.level, x + 51, y + 31, { size: 16, weight: 600, color: '#D8C9A8', baseline: 'top', maxWidth: 62 });
    const cd = w.cooldownMax > 0 ? clamp(1 - w.cooldown / w.cooldownMax, 0, 1) : 1;
    d.round({ x: x + 49, y: y + (w.cooldown > 0.02 ? 54 : 38), w: 68, h: 5 }, 2.5, '#1A1712');
    if (cd > 0) d.round({ x: x + 49, y: y + (w.cooldown > 0.02 ? 54 : 38), w: Math.max(3, 68 * cd), h: 5 }, 2.5, cd >= 0.999 ? '#E6A845' : '#7FC7A3');
  }
  // Four passive slots: sprite icon + stable display name and level (not bare numbers).
  const passives = p.passives ?? [];
  for (let i = 0; i < 4; i++) {
    const ps = passives[i]; const x = 24 + i * 134, y = top + 206, cw = 126, ch = 40;
    d.round({ x, y, w: cw, h: ch }, 10, ps ? 'rgba(29,53,47,0.94)' : 'rgba(20,28,35,0.52)');
    d.roundOutline({ x, y, w: cw, h: ch }, 10, ps ? '#5B9B87' : '#33414A', ps ? 1.8 : 1.3);
    if (!ps) continue;
    const pid = String(ps.id); const name = passiveName(pid);
    if (!drawHudSprite(app, d, 'passive', pid, x + 20, y + 20, 24)) {
      d.round({ x: x + 6, y: y + 6, w: 28, h: 28 }, 8, 'rgba(111,168,138,0.18)'); drawGlyph(d, 'star', x + 20, y + 20, 16, '#CDEFE0');
    }
    d.text(name + ' Lv.' + ps.level, x + 38, y + 21, { size: 17, weight: 700, color: '#CDEFE0', baseline: 'middle', maxWidth: 84 });
  }
  // Boss bar
  const boss = (s.enemies ?? []).find((e: any) => e.category === 'boss');
  const gfxNotice = (app as any).battleGraphics?.notice as string | null | undefined;
  if (gfxNotice) {
    const ty = top + (boss ? 316 : 258);
    const tw = Math.min(480, d.measure(gfxNotice, 18, 600) + 24);
    d.round({ x: 24, y: ty, w: tw, h: 34 }, 8, 'rgba(52,32,12,0.92)');
    d.roundOutline({ x: 24, y: ty, w: tw, h: 34 }, 8, 'rgba(230,168,69,0.75)', 1.5);
    d.text(gfxNotice, 36, ty + 17, { size: 18, weight: 600, color: '#F8F0DE', baseline: 'middle' });
  }
  if (boss) {
    const bx = 120, bw = 480; const bname = enemyName(boss.typeId);
    d.text(bname, bx + bw / 2, top + 258, { size: 24, weight: 700, color: '#F8F0DE', align: 'center', baseline: 'middle' });
    d.round({ x: bx, y: top + 278, w: bw, h: 16 }, 8, '#0C1116'); d.round({ x: bx, y: top + 278, w: Math.max(4, bw * clamp(boss.hp / Math.max(1, boss.maxHp), 0, 1)), h: 16 }, 8, '#B94B3A');
  }
}

/** Optional live pixel-art HUD icon. Returns false until the atlas/GraphicsSystem is available, so callers keep a readable vector fallback. */
function drawHudSprite(app: CanvasApp, d: Draw, kind: 'weapon' | 'passive', id: string, x: number, y: number, size: number): boolean {
  try {
    const sys = (app as any).battleGraphics?.system; if (!sys || typeof sys.drawQueryId !== 'function') return false;
    const query = kind === 'weapon' ? weaponIconQuery(id, app.runHeroId) : passiveIconQuery(id);
    return drawAppSprite(app, d, query, x, y, size);
  } catch { return false; }
}


export function createCanvasApp(canvas: HTMLCanvasElement, options: CanvasAppOptions = {}): CanvasAppHandle {
  const app = new CanvasApp(canvas, options);
  (globalThis as any).__TS_APP_INSTANCE__ = app;
  return { resize: () => app.resize(), dispose: () => app.dispose() };
}
