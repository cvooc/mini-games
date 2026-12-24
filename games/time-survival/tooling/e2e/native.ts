/** Native Cocos E2E bridge for the mobile-only suite: real CDP touch and read-only runtime hooks.
 * Phone portrait logical coordinates map through the live #GameCanvas rectangle.
 * No mouse/desktop transport is exposed: every tap and drag here is a real touch sequence.
 */
import { expect, type Page } from '@playwright/test';
import { RunReporter, makeRunId } from '../autoplay/reporter';

export type InputTransport = 'touch';
export const TOUCH_TRANSPORT: InputTransport = 'touch';
/** Product build identity expected for this round. */
export const NATIVE_APP_VERSION = '0.19.0-native';
/** @deprecated Transitional read-compat for the v0.18 build until the runtime version bump lands. */
export const LEGACY_NATIVE_APP_VERSION = '0.18.0-native';
/** Accept only the known native series while runtime owners land the v0.19 bump. Tighten after build. */
export const SUPPORTED_NATIVE_APP_VERSIONS: readonly string[] = [LEGACY_NATIVE_APP_VERSION, NATIVE_APP_VERSION];
export function expectSupportedNativeVersion(actual: unknown, label = '原生构建版本'): void {
  expect(SUPPORTED_NATIVE_APP_VERSIONS, label + '：仅接受原生移动轮次的已知构建，实际=' + String(actual)).toContain(actual);
}
export type NativeState = Record<string, any>;
export type NativeDebug = Record<string, any>;
export type NativeObservation = Record<string, any>;
export interface NativeRegion { id: string; x: number; y: number; w: number; h: number; cx: number; cy: number; aux?: boolean; path?: string }
/** Read-only snapshot of the active Cocos scene's visible labels and native buttons.
 * Used to verify player-facing copy and disabled styling without adding any debug method to the production hook. */
export interface NativeUiLabel { path: string; id: string; text: string }
export interface NativeUiButton { path: string; id: string; interactable: boolean; fill: [number, number, number, number] | null }
export interface NativeUiSnapshot { scene: string; labels: NativeUiLabel[]; buttons: NativeUiButton[]; announcement: string | null }
export interface NativeHook {
  version: number;
  getState(): NativeState;
  getHitRegions(): NativeRegion[];
  getDebug(): NativeDebug;
  getObservation(): NativeObservation | null;
  [method: string]: unknown;
}

/** Live viewport published by the native hook. width/height are logical units, not CSS pixels. */
export interface HookViewport {
  width: number; height: number; dpr?: number;
  cssWidth?: number; cssHeight?: number; scale?: number;
  portrait?: boolean; landscape?: boolean;
  physicalWidth?: number; physicalHeight?: number;
}
export interface Geometry {
  box: { x: number; y: number; width: number; height: number };
  /** Logical viewport read from getState().viewport (dynamic W/H, no fixed 720x1280 stage). */
  viewport: HookViewport & { width: number; height: number };
  /** Browser window metrics, kept separate from the logical viewport. */
  cssViewport: { width: number; height: number; dpr: number };
  scale: number; scaleX: number; scaleY: number;
  offsetX: number; offsetY: number;
  fitsViewport: boolean;
}
export interface TapOptions { path?: string; timeoutMs?: number; holdMs?: number }
/** dx/dy describe the finger's screen displacement and desired world heading: right/down are positive. */
export interface DragOptions { dx: number; dy: number; holdMs?: number; moveMs?: number; magCss?: number; release?: boolean }
export interface PanOptions { holdMs?: number; moveMs?: number; steps?: number; settleMs?: number }

export function slimState(s: NativeState): Record<string, unknown> {
  const p = s.player || null;
  return {
    app: s.appVersion, bootDone: s.bootDone, ready: s.ready, screen: s.screen, ui: s.ui, phase: s.phase,
    runStatus: s.runStatus, runMode: s.runMode, time: typeof s.time === 'number' ? Number(s.time.toFixed(3)) : null,
    hp: p?.hp ?? null, maxHp: p?.maxHp ?? null, px: p?.x ?? null, py: p?.y ?? null, level: s.level,
    gold: s.gold, kills: s.kills, enemies: s.enemies, cards: s.cards, chest: s.chest,
    auxOpen: s.auxOpen, auxPage: s.auxPage, auxModal: s.auxModal,
    modal: s.modal, victoryChoice: s.victoryChoice, reviveConfirm: s.reviveConfirm, deathOffer: s.deathOffer,
    offer: s.offer, toast: s.toast, error: s.error, savePhase: s.savePhase, revision: s.revision,
  };
}

export class NativeDriver {
  readonly transport = TOUCH_TRANSPORT;
  readonly reporter: RunReporter | null;
  private cdp: any = null;
  constructor(readonly page: Page, opts: { reporter?: RunReporter | null } = {}) {
    this.reporter = opts.reporter || null;
  }
  state(): Promise<NativeState> { return this.page.evaluate(() => (window as any).__TIME_SURVIVAL__.getState()); }
  regions(): Promise<NativeRegion[]> { return this.page.evaluate(() => (window as any).__TIME_SURVIVAL__.getHitRegions()); }
  debug(): Promise<NativeDebug> { return this.page.evaluate(() => (window as any).__TIME_SURVIVAL__.getDebug()); }
  observation(): Promise<NativeObservation | null> { return this.page.evaluate(() => (window as any).__TIME_SURVIVAL__.getObservation()); }
  /** Read-only traversal of the running Cocos scene graph (no node mutation, no hook extension). */
  ui(): Promise<NativeUiSnapshot> {
    return this.page.evaluate(() => {
      const cc = (window as any).cc;
      const scene = cc?.director?.getScene?.();
      if (!scene) throw new Error('Cocos cc.director.getScene() 不可用，无法核对界面文案/禁用样式');
      const labels: NativeUiLabel[] = [];
      const buttons: NativeUiButton[] = [];
      let announcement: string | null = null;
      const walk = (node: any, parentPath: string) => {
        if (!node || typeof node.name !== 'string') return;
        const path = parentPath ? parentPath + '/' + node.name : node.name;
        if (node.activeInHierarchy) {
          const label = typeof node.getComponent === 'function' && cc.Label ? node.getComponent(cc.Label) : null;
          if (label && label.enabled !== false) {
            const text = String(label.string ?? '');
            labels.push({ path, id: node.name, text });
            if (node.name === 'AnnounceLabel') announcement = text;
          }
          const button = typeof node.getComponent === 'function' && cc.Button ? node.getComponent(cc.Button) : null;
          if (button && button.enabled !== false) {
            const graphics = cc.Graphics ? node.getComponent(cc.Graphics) : null;
            const c = graphics?.fillColor;
            const fill = c && [c.r, c.g, c.b, c.a].every((v: unknown) => typeof v === 'number')
              ? [Number(c.r), Number(c.g), Number(c.b), Number(c.a)] as [number, number, number, number]
              : null;
            buttons.push({ path, id: node.name, interactable: button.interactable !== false, fill });
          }
        }
        const children = Array.isArray(node.children) ? node.children : [];
        for (const child of children) walk(child, path);
      };
      walk(scene, '');
      return { scene: String(scene.name ?? ''), labels, buttons, announcement };
    });
  }
  async dev(method: string, ...args: unknown[]): Promise<any> {
    return this.page.evaluate(({ method, args }) => {
      const h = (window as any).__TIME_SURVIVAL__;
      const fn = h && h[method];
      if (typeof fn !== 'function') throw new Error('Native hook missing method ' + method);
      return fn.apply(h, args);
    }, { method, args });
  }
  async sd(method: string, ...args: unknown[]): Promise<any> {
    const value = await this.dev(method, ...args);
    if (this.reporter) await this.reporter.event('dev_hook', { method, args, value });
    return value;
  }
  async capture(name: string): Promise<string | null> {
    if (!this.reporter) return null;
    return this.reporter.screenshot(this.page, name);
  }
  /** Read the real logical viewport and canvas box; never infer a centered 720x1280 letterbox. */
  async geometry(): Promise<Geometry> {
    const box = await this.page.locator('#GameCanvas').boundingBox();
    if (!box || box.width <= 0 || box.height <= 0) throw new Error('找不到可见原生 #GameCanvas');
    const live = await this.page.evaluate(() => {
      const hook = (window as any).__TIME_SURVIVAL__;
      if (!hook || typeof hook.getState !== 'function') throw new Error('原生 hook 缺失 getState');
      const viewport = hook.getState()?.viewport ?? null;
      return {
        viewport,
        cssViewport: { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio },
      };
    });
    const vp: HookViewport | null = live.viewport;
    if (!vp || !(Number(vp.width) > 0) || !(Number(vp.height) > 0) || !Number.isFinite(vp.width) || !Number.isFinite(vp.height)) {
      throw new Error('原生 getState().viewport 缺失或非法，无法映射真实逻辑坐标：' + JSON.stringify(vp));
    }
    const viewport = { ...vp, width: Number(vp.width), height: Number(vp.height), dpr: Number(vp.dpr ?? live.cssViewport.dpr ?? 1) };
    const css = live.cssViewport;
    const scaleX = box.width / viewport.width;
    const scaleY = box.height / viewport.height;
    const scale = (scaleX + scaleY) / 2;
    const offsetX = box.x, offsetY = box.y;
    if (!(scale > 0) || !Number.isFinite(scaleX) || !Number.isFinite(scaleY)) throw new Error('Canvas 与逻辑 viewport 无法换算：' + JSON.stringify({ box, viewport }));
    // Native dynamic resolution must fill the CSS canvas with one uniform aspect. A hook still
    // reporting an earlier resize or the retired 720x1280 letterbox fails here, before any input.
    const scaleTolerance = Math.max(0.002, Math.max(scaleX, scaleY) * 0.02);
    if (Math.abs(scaleX - scaleY) > scaleTolerance) {
      throw new Error('Canvas 逻辑宽高比与 hook viewport 不一致：scaleX=' + scaleX.toFixed(5) + ' scaleY=' + scaleY.toFixed(5) + ' box=' + JSON.stringify(box) + ' viewport=' + JSON.stringify(viewport));
    }
    const cssMatchesHook = (vp.cssWidth === undefined || Math.abs(Number(vp.cssWidth) - css.width) <= 1) && (vp.cssHeight === undefined || Math.abs(Number(vp.cssHeight) - css.height) <= 1);
    const fitsViewport = cssMatchesHook && box.x >= -0.5 && box.y >= -0.5 && box.x + box.width <= css.width + 0.5 && box.y + box.height <= css.height + 0.5 && box.width > 1 && box.height > 1;
    return { box, viewport, cssViewport: css, scale, scaleX, scaleY, offsetX, offsetY, fitsViewport };
  }
  /** Wait until the native hook's published viewport and the canvas settle after a real resize. */
  async waitForGeometry(pred: (g: Geometry) => boolean, label: string, timeoutMs = 6000): Promise<Geometry> {
    const end = Date.now() + timeoutMs;
    let lastError: unknown = null;
    while (Date.now() < end) {
      try {
        const g = await this.geometry();
        if (pred(g)) return g;
      } catch (error) { lastError = error; }
      await this.page.waitForTimeout(60);
    }
    throw new Error('等待动态 viewport 失败：' + label + (lastError ? '；最后错误=' + String((lastError as Error)?.message || lastError) : ''));
  }
  async findRegion(id: string, path?: string, timeoutMs = 3500): Promise<NativeRegion> {
    const end = Date.now() + timeoutMs;
    let last: NativeRegion[] = [];
    while (Date.now() < end) {
      last = await this.regions();
      const hits = last.filter(r => r.id === id && (!path || r.path === path));
      if (hits.length === 1) return hits[0];
      if (hits.length > 1) throw new Error('命中区不唯一 id=' + id + ' path=' + (path || '*') + '；候选=' + JSON.stringify(hits));
      await this.page.waitForTimeout(45);
    }
    throw new Error('命中区缺失 id=' + id + ' path=' + (path || '*') + '；现有=' + JSON.stringify(last.map(r => ({ id: r.id, path: r.path }))));
  }
  async pointFor(region: NativeRegion, geo?: Geometry): Promise<{ x: number; y: number; geo: Geometry }> {
    const g = geo || await this.geometry();
    const cx = Number.isFinite(region.cx) ? region.cx : Number(region.x) + Number(region.w) / 2;
    const cy = Number.isFinite(region.cy) ? region.cy : Number(region.y) + Number(region.h) / 2;
    if (!g.fitsViewport) throw new Error('Canvas 未按 hook viewport 适配窗口：geo=' + JSON.stringify(g));
    if (cx < -0.5 || cx > g.viewport.width + 0.5 || cy < -0.5 || cy > g.viewport.height + 0.5) {
      throw new Error('命中区中心超出 hook 逻辑视口：region=' + JSON.stringify(region) + ' viewport=' + JSON.stringify(g.viewport));
    }
    // getHitRegions coordinates are top-left logical pixels. Map through the real canvas
    // box and axis ratios; offsetX/Y are the canvas origin because the native view fills it.
    const x = g.box.x + cx * g.scaleX, y = g.box.y + cy * g.scaleY;
    if (x < g.box.x - 0.5 || x > g.box.x + g.box.width + 0.5 || y < g.box.y - 0.5 || y > g.box.y + g.box.height + 0.5) {
      throw new Error('命中区中心落在 Canvas 外：region=' + JSON.stringify(region) + ' point=' + JSON.stringify({ x, y }) + ' geo=' + JSON.stringify(g));
    }
    return { x, y, geo: g };
  }
  private async client(): Promise<any> {
    if (this.cdp) return this.cdp;
    this.cdp = await this.page.context().newCDPSession(this.page);
    return this.cdp;
  }
  private async touch(type: 'touchStart' | 'touchMove' | 'touchEnd', points: Array<Record<string, number>>): Promise<void> {
    const cdp = await this.client();
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  }
  private async touchPoint(x: number, y: number): Promise<Record<string, number>> { return { x, y, id: 1, radiusX: 6, radiusY: 6, force: 1 }; }
  /** Dispatch a real phone touch press/release. There is no mouse fallback. */
  async tapAt(x: number, y: number, holdMs = 75): Promise<void> {
    await this.touch('touchStart', [await this.touchPoint(x, y)]);
    try {
      await this.page.waitForTimeout(holdMs);
    } finally {
      await this.touch('touchEnd', []);
    }
    await this.page.waitForTimeout(110);
  }
  async tapRegion(id: string, opts: TapOptions = {}): Promise<void> {
    const region = await this.findRegion(id, opts.path, opts.timeoutMs ?? 4500);
    const { x, y } = await this.pointFor(region);
    await this.tapAt(x, y, opts.holdMs ?? 75);
  }
  async waitFor(pred: (s: NativeState) => boolean, label: string, timeoutMs = 9000): Promise<NativeState> {
    const end = Date.now() + timeoutMs;
    let s = await this.state();
    while (!pred(s)) {
      if (Date.now() >= end) {
        const r = await this.regions();
        throw new Error('等待失败 ' + label + '；state=' + JSON.stringify(slimState(s)) + '；regions=' + JSON.stringify(r.map(x => ({ id: x.id, path: x.path, cx: x.cx, cy: x.cy }))));
      }
      await this.page.waitForTimeout(40);
      s = await this.state();
    }
    return s;
  }
  /** Drag from a free canvas center by desired W direction (right/down positive): the finger follows the
   * same direction on screen and the simulation must move the player that way. Releases real touch. */
  async dragJoystick(o: DragOptions): Promise<void> {
    const g = await this.geometry();
    const len = Math.hypot(o.dx, o.dy) || 1;
    const ux = o.dx / len, uy = o.dy / len;
    const mag = o.magCss ?? Math.max(48, 90 * g.scale);
    const sx = g.box.x + g.box.width / 2, sy = g.box.y + g.box.height / 2;
    const ex = sx + ux * mag, ey = sy + uy * mag;
    const moveMs = o.moveMs ?? 140, holdMs = o.holdMs ?? 360;
    const steps = 5;
    await this.touch('touchStart', [await this.touchPoint(sx, sy)]);
    let released = false;
    try {
      await this.page.waitForTimeout(25);
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        await this.touch('touchMove', [await this.touchPoint(sx + (ex - sx) * t, sy + (ey - sy) * t)]);
        await this.page.waitForTimeout(moveMs / steps);
      }
      await this.page.waitForTimeout(holdMs);
    } finally {
      if (o.release !== false) {
        await this.touch('touchEnd', []);
        released = true;
      }
    }
    if (!released) await this.page.waitForTimeout(0);
  }
  async releaseJoystick(): Promise<void> {
    await this.touch('touchEnd', []);
  }
  /** Generic real-touch pan in logical px (used for ScrollView swipes, never for gameplay input). */
  async panLogical(from: { x: number; y: number }, to: { x: number; y: number }, opts: PanOptions = {}): Promise<void> {
    const g = await this.geometry();
    const sx = g.box.x + from.x * g.scaleX, sy = g.box.y + from.y * g.scaleY;
    const ex = g.box.x + to.x * g.scaleX, ey = g.box.y + to.y * g.scaleY;
    const steps = Math.max(2, opts.steps ?? 8), moveMs = Math.max(20, opts.moveMs ?? 240), holdMs = Math.max(0, opts.holdMs ?? 40);
    await this.touch('touchStart', [await this.touchPoint(sx, sy)]);
    try {
      await this.page.waitForTimeout(18);
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        await this.touch('touchMove', [await this.touchPoint(sx + (ex - sx) * t, sy + (ey - sy) * t)]);
        await this.page.waitForTimeout(moveMs / steps);
      }
      await this.page.waitForTimeout(holdMs);
    } finally {
      await this.touch('touchEnd', []);
    }
    await this.page.waitForTimeout(opts.settleMs ?? 260);
  }
  async moveTowardWorld(target: { x: number; y: number }, maxDrags = 10, holdMs = 260): Promise<NativeObservation | null> {
    for (let i = 0; i < maxDrags; i++) {
      const s = await this.state();
      if (s.ui === 'UI15' || s.runStatus === 'chest') return this.observation();
      const obs = await this.observation();
      const p = obs?.player, c = obs?.chests?.[0];
      if (!p || !c) return obs;
      const dx = c.x - p.x, dy = c.y - p.y;
      if (Math.hypot(dx, dy) < Math.max(4, Number(c.radius) || 0) + Number(p.radius || 0)) return this.observation();
      await this.dragJoystick({ dx, dy, holdMs, magCss: 82 });
      await this.page.waitForTimeout(45);
    }
    return this.observation();
  }
}

export interface OpenResult { driver: NativeDriver; errors: string[]; consoleErrors: string[]; pageErrors: string[] }

export async function openNativeApp(page: Page, opts: { reporter?: RunReporter | null; enterHome?: boolean } = {}): Promise<OpenResult> {
  const errors: string[] = [], consoleErrors: string[] = [], pageErrors: string[] = [];
  // Audit screenshots/events are opt-in so default runs do not litter reports. Every test gets
  // its own append-only directory beneath tooling/reports/autoplay when QA_NATIVE_CAPTURE=1.
  let reporter: RunReporter | null = opts.reporter ?? null;
  if (opts.reporter === undefined && process.env.QA_NATIVE_CAPTURE === '1') {
    reporter = new RunReporter({
      runId: makeRunId(process.env.QA_NATIVE_PREFIX || 'qa-native'),
      ...(process.env.QA_NATIVE_OUT_DIR ? { rootDir: process.env.QA_NATIVE_OUT_DIR } : {}),
    });
    await reporter.init();
  }
  page.on('pageerror', e => { pageErrors.push(e.message); errors.push('pageerror: ' + e.message); });
  page.on('console', m => { if (m.type() === 'error') { consoleErrors.push(m.text()); errors.push('console: ' + m.text()); } });
  await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForFunction(() => { try { return (window as any).__TIME_SURVIVAL__?.getState().bootDone === true; } catch { return false; } }, null, { timeout: 45000 });
  const driver = new NativeDriver(page, { reporter });
  const s = await driver.state();
  if (s.error) throw new Error('原生启动 fatal error=' + String(s.error) + ' stack=' + String(s.stack || ''));
  if (opts.enterHome !== false) {
    if (s.ui === 'UI01' || s.screen === 'Boot') {
      await driver.tapRegion('RetryButton', { timeoutMs: 5000 });
    }
    await driver.waitFor(x => x.ui === 'UI03' && x.screen === 'Home' && x.bootDone && x.ready !== false, '进入首页 UI03', 8000);
  }
  return { driver, errors, consoleErrors, pageErrors };
}

export async function expectNoFatal(driver: NativeDriver, errors: string[]): Promise<void> {
  const s = await driver.state();
  expect(s.error, '原生 fatal error 必须为空').toBeNull();
  expect(errors, '真实运行无 console/page 错误').toEqual([]);
}

export async function realSelectBattle(page: Page, stageIdx = 0, heroIdx = 0): Promise<NativeDriver> {
  const opened = await openNativeApp(page);
  const d = opened.driver;
  await d.tapRegion('StartButton');
  await d.waitFor(s => s.ui === 'UI04' && s.screen === 'Stage', '开始→选关 UI04');
  await d.tapRegion('StageButton' + stageIdx);
  await d.waitFor(s => s.ui === 'UI05' && s.screen === 'Hero', '选关→选英雄 UI05');
  await d.tapRegion('HeroButton' + heroIdx);
  await d.tapRegion('ConfirmButton');
  const started = await d.waitFor(s => s.ui === 'UI13' && s.screen === 'Battle' && s.runStatus === 'running' && s.player !== null, '真实选角进入战斗 UI13', 30000);
  expectSupportedNativeVersion(started.appVersion, '必须运行移动轮次的原生 Cocos 多场景构建（真实触控选角）');
  return d;
}
