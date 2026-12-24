/** 手机竖屏真实浏览器验收（仅触控、仅手机竖屏项目）。
 * 每个 Playwright 项目运行一次：真实 #GameCanvas + 真实 CDP touch 完成
 * UI03→UI04→UI05→UI13、摇杆移动与自动攻击证据。另验 CDP 安全区注入。
 * 不再包含鼠标、桌面宽屏、平板或横屏/屏内旋转承诺；安全区与全页几何见手机项目矩阵。
 */
import { test, expect } from '@playwright/test';
import { RunReporter, makeRunId, sanitizeFilePart } from '../autoplay/reporter';
import { openNativeApp, expectNoFatal, slimState, type NativeDriver } from './native';
import { assertRegionsInDesign, expectedLogical, phoneProfile } from './mobile';

const LANDING_IDS = ['StartButton', 'GrowthButton', 'SettingsButton', 'AchievementsButton', 'CodexButton', 'HowToButton', 'ProfileButton', 'EarlyUnlockButton'];

function makeReporter(tag: string): RunReporter {
  return new RunReporter({
    runId: makeRunId('responsive-' + sanitizeFilePart(tag)),
    ...(process.env.QA_NATIVE_OUT_DIR ? { rootDir: process.env.QA_NATIVE_OUT_DIR } : {}),
  });
}

test('手机竖屏真实触控：Canvas 适配、选角进战斗、摇杆位移与自动攻击证据', async ({ page }, testInfo) => {
  test.setTimeout(180000);
  const cfg = phoneProfile(testInfo);
  const reporter = makeReporter(cfg.name);
  await reporter.init();
  let stage = 'open-native-app';
  let driver: NativeDriver | null = null;
  let openedErrors: string[] = [];
  try {
    const opened = await openNativeApp(page, { reporter });
    const d = opened.driver;
    driver = d;
    openedErrors = opened.errors;
    stage = 'landing-state';
    let state = await d.state();
    expect(state.mode).toBe('native');
    expect(['0.18.0-native', '0.19.0-native']).toContain(state.appVersion);
    expect(state.ui).toBe('UI03');
    expect(state.screen).toBe('Home');
    expect(state.bootDone).toBe(true);
    expect(state.error).toBeNull();
    const expectedVp = expectedLogical(cfg.width, cfg.height);
    expect(state.viewport.width).toBeCloseTo(expectedVp.width, 2);
    expect(state.viewport.height).toBeCloseTo(expectedVp.height, 2);
    expect(state.viewport.portrait).toBe(true);
    expect(state.viewport.landscape).toBe(false);
    expect(state.viewport.cssWidth).toBeCloseTo(cfg.width, 1);
    expect(state.viewport.cssHeight).toBeCloseTo(cfg.height, 1);
    expect(Number(state.viewport.safeTop ?? 0)).toBeCloseTo(0, 1);
    expect(Number(state.viewport.safeBottom ?? 0)).toBeCloseTo(0, 1);

    stage = 'live-canvas-geometry';
    let geo = await d.geometry();
    const live = await page.evaluate(() => {
      const c = document.getElementById('GameCanvas') as HTMLCanvasElement | null;
      const r = c ? c.getBoundingClientRect() : null;
      return {
        innerWidth: window.innerWidth, innerHeight: window.innerHeight, dpr: window.devicePixelRatio,
        canvasAttr: c ? { width: c.width, height: c.height } : null,
        rect: r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null,
        headerCount: document.querySelectorAll('header, h1.header, h2.header, footer').length,
        bodyScroll: { w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight },
      };
    });
    expect({ width: live.innerWidth, height: live.innerHeight }, '真实浏览器手机视口').toEqual({ width: cfg.width, height: cfg.height });
    expect(live.dpr, '真实 devicePixelRatio').toBe(cfg.dpr);
    expect(live.rect, '#GameCanvas rendered CSS rectangle').not.toBeNull();
    expect(geo.fitsViewport, 'live #GameCanvas rect fits viewport: ' + JSON.stringify(geo)).toBe(true);
    expect(geo.box.x).toBeCloseTo(0, 0);
    expect(geo.box.y).toBeCloseTo(0, 0);
    expect(geo.box.width).toBeCloseTo(cfg.width, 0);
    expect(geo.box.height).toBeCloseTo(cfg.height, 0);
    expect(geo.viewport.width).toBeCloseTo(expectedVp.width, 2);
    expect(geo.viewport.height).toBeCloseTo(expectedVp.height, 2);
    expect(geo.viewport.landscape).toBe(false);
    expect(geo.scaleX).toBeCloseTo(cfg.width / expectedVp.width, 5);
    expect(geo.scaleY).toBeCloseTo(cfg.height / expectedVp.height, 5);
    expect(geo.scale).toBeCloseTo((geo.scaleX + geo.scaleY) / 2, 6);
    expect(geo.offsetX).toBeCloseTo(geo.box.x, 5);
    expect(geo.offsetY).toBeCloseTo(geo.box.y, 5);
    expect(live.bodyScroll.w, 'no horizontal overflow').toBeLessThanOrEqual(cfg.width);
    expect(live.bodyScroll.h, 'no vertical overflow').toBeLessThanOrEqual(cfg.height);
    expect(live.headerCount, 'no legacy DOM header/footer').toBe(0);
    const landingRegions = await d.regions();
    expect(landingRegions.map(r => r.id)).toEqual(expect.arrayContaining(LANDING_IDS));
    assertRegionsInDesign(landingRegions, geo);
    await d.capture('01_' + cfg.name + '_landing');

    stage = 'real-touch-navigation';
    await d.tapRegion('StartButton');
    await d.waitFor(x => x.ui === 'UI04' && x.screen === 'Stage', cfg.name + ' 真实触控 Start→UI04');
    await d.tapRegion('StageButton0');
    await d.waitFor(x => x.ui === 'UI05' && x.screen === 'Hero', cfg.name + ' 真实触控 Stage0→UI05');
    await d.tapRegion('HeroButton0');
    await d.tapRegion('ConfirmButton');
    state = await d.waitFor(x => x.ui === 'UI13' && x.screen === 'Battle' && x.runStatus === 'running' && x.player !== null && x.ready === true, cfg.name + ' 真实触控 Confirm→UI13', 30000);
    expect(state.player!.hp).toBeGreaterThan(0);
    const battleRegions = await d.regions();
    expect(battleRegions.map(r => r.id)).toContain('PauseButton');
    assertRegionsInDesign(battleRegions, geo);
    await d.capture('02_' + cfg.name + '_battle');

    stage = 'real-touch-joystick';
    const obs0 = await d.observation();
    expect(obs0, cfg.name + ' battle observation').not.toBeNull();
    expect(obs0!.status).toBe('running');
    const before = { x: obs0!.player.x, y: obs0!.player.y };
    await d.dragJoystick({ dx: 90, dy: 35, holdMs: 560, magCss: Math.max(48, 88 * geo.scale) });
    await page.waitForTimeout(90);
    const obs1 = await d.observation();
    const after = { x: obs1!.player.x, y: obs1!.player.y };
    const moved = { x: after.x - before.x, y: after.y - before.y };
    expect(Math.hypot(moved.x, moved.y), cfg.name + ' real touch joystick moves player >6 world px').toBeGreaterThan(6);
    expect(moved.x, cfg.name + ' 右下拖动应向 W.x 正方向移动').toBeGreaterThan(3);
    expect(moved.y, cfg.name + ' 右下拖动应向 W.y 正方向（屏幕下）移动').toBeGreaterThan(1);
    await d.capture('03_' + cfg.name + '_after_joystick');

    stage = 'natural-auto-attack-evidence';
    let attackEvidence: string | null = null;
    const evidenceStart = Date.now();
    let evidenceDrives = 0;
    let evidenceAimedDrives = 0;
    const captureAttack = (observation: any, curState: any): string | null => {
      const hit = observation?.enemies?.find((e: any) => typeof e.hp === 'number' && typeof e.maxHp === 'number' && e.maxHp > 0 && e.hp < e.maxHp);
      if (hit) return 'enemy_hp_reduced:' + hit.hp + '/' + hit.maxHp;
      if ((curState?.kills ?? 0) > 0) return 'kills:' + curState.kills;
      return null;
    };
    while (Date.now() - evidenceStart < 9000 && !attackEvidence) {
      const cur = await d.observation();
      const curState = await d.state();
      attackEvidence = captureAttack(cur, curState);
      if (!attackEvidence && cur?.status === 'running' && cur.player) {
        const p = cur.player;
        const alive = (Array.isArray(cur.enemies) ? cur.enemies : []).filter((e: any) => Number(e.hp) > 0 && Number.isFinite(e.x) && Number.isFinite(e.y));
        let dx = 1, dy = 0;
        if (alive.length > 0) {
          let nearest = alive[0];
          let best = Infinity;
          for (const e of alive) {
            const d2 = (e.x - p.x) * (e.x - p.x) + (e.y - p.y) * (e.y - p.y);
            if (d2 < best) { best = d2; nearest = e; }
          }
          dx = nearest.x - p.x; dy = nearest.y - p.y;
          evidenceAimedDrives++;
        } else {
          const a = evidenceDrives * 0.9;
          dx = Math.cos(a); dy = Math.sin(a);
        }
        if (Math.hypot(dx, dy) > 0.5) {
          await d.dragJoystick({ dx, dy, holdMs: 260, magCss: Math.max(48, 88 * geo.scale) });
          evidenceDrives++;
          attackEvidence = captureAttack(await d.observation(), await d.state());
        }
      }
      if (!attackEvidence) await page.waitForTimeout(70);
    }
    const evidenceElapsedMs = Date.now() - evidenceStart;
    expect(evidenceElapsedMs, cfg.name + ' natural auto attack evidence within 9s').toBeLessThanOrEqual(9000);
    expect(attackEvidence, cfg.name + ' natural auto attack evidence within 9s (real drives=' + evidenceDrives + ', aimed=' + evidenceAimedDrives + ')').toBeTruthy();
    await d.capture('04_' + cfg.name + '_attack');

    stage = 'final-runtime-errors';
    await expectNoFatal(d, openedErrors);
    const finalState = await d.state();
    const record = {
      tag: cfg.name, transport: d.transport, viewport: { width: cfg.width, height: cfg.height }, dprObserved: live.dpr,
      canvasAttr: live.canvasAttr, canvasBox: geo.box, designScale: geo.scale, offsetX: geo.offsetX, offsetY: geo.offsetY,
      headerCount: live.headerCount, landingRegions: landingRegions.map(r => r.id), battleRegions: battleRegions.map(r => r.id),
      movedWorldPx: Number(Math.hypot(moved.x, moved.y).toFixed(2)), moved, attackEvidence, evidenceElapsedMs, evidenceDrives, evidenceAimedDrives, finalState: slimState(finalState),
    };
    await reporter.event('responsive_observation', record);
    await reporter.writeSummary({ kind: 'responsive', pass: true, scenario: cfg, observation: record });
    console.log('[responsive PASS] ' + cfg.name + ' canvas=' + JSON.stringify(geo.box) + ' moved=' + JSON.stringify(moved) + ' attack=' + attackEvidence + ' evidenceMs=' + evidenceElapsedMs + ' drives=' + evidenceDrives);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await reporter.event('responsive_failure', { tag: cfg.name, stage, message }).catch(() => undefined);
    try { await reporter.screenshot(page, 'failure_' + cfg.name + '_' + stage); } catch { /* page may be closed */ }
    let failureState: unknown = null;
    try { failureState = driver ? slimState(await driver.state()) : null; } catch { /* ignore */ }
    await reporter.writeSummary({ kind: 'responsive', pass: false, scenario: cfg, failure: { stage, message }, state: failureState }).catch(() => undefined);
    console.log('[responsive FAIL] ' + cfg.name + ' stage=' + stage + ' error=' + message);
    throw e;
  }
});

test('手机竖屏安全区注入：顶部/底部 inset 进入逻辑视口且所有落地热区留在安全区内', async ({ browser }, testInfo) => {
  test.setTimeout(90000);
  const cfg = phoneProfile(testInfo);
  const reporter = makeReporter(cfg.name + '-safe-area');
  await reporter.init();
  const baseURL = process.env.PW_BASE_URL?.trim() || 'http://127.0.0.1:4173/';
  const insets = { top: 47, left: 0, bottom: 34, right: 0 };
  const context = await browser.newContext({
    baseURL, viewport: { width: cfg.width, height: cfg.height }, deviceScaleFactor: cfg.dpr, hasTouch: true, isMobile: true,
  });
  const page = await context.newPage();
  let stage = 'safe-area-override';
  let driver: NativeDriver | null = null;
  try {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets });
    await reporter.event('safe_area_override', { insets, note: 'CDP inset override injected before boot; expected logical insets asserted below' });
    stage = 'open-native-app-with-insets';
    const opened = await openNativeApp(page, { reporter });
    const d = opened.driver;
    driver = d;
    stage = 'logical-safe-area';
    const state = await d.state();
    const expectedVp = expectedLogical(cfg.width, cfg.height);
    const scale = 720 / cfg.width;
    const maxInset = expectedVp.height * 0.22;
    const roundPx = (v: number): number => Math.round(v * 1000) / 1000;
    const expectedTop = roundPx(Math.min(maxInset, insets.top * scale));
    const expectedBottom = roundPx(Math.min(maxInset, insets.bottom * scale));
    expect(state.viewport.width).toBeCloseTo(expectedVp.width, 2);
    expect(state.viewport.height).toBeCloseTo(expectedVp.height, 2);
    expect(state.viewport.portrait).toBe(true);
    expect(Number(state.viewport.safeTop)).toBeGreaterThanOrEqual(1);
    expect(Number(state.viewport.safeBottom)).toBeGreaterThanOrEqual(1);
    expect(Number(state.viewport.safeTop)).toBeCloseTo(expectedTop, 1);
    expect(Number(state.viewport.safeBottom)).toBeCloseTo(expectedBottom, 1);
    stage = 'safe-area-scene-geometry';
    const geo = await d.geometry();
    expect(geo.fitsViewport).toBe(true);
    const regions = await d.regions();
    expect(regions.map(r => r.id)).toEqual(expect.arrayContaining(LANDING_IDS));
    assertRegionsInDesign(regions, geo);
    for (const r of regions) {
      expect(r.y, r.id + ' 热区不得进入顶部安全区').toBeGreaterThanOrEqual(expectedTop - 0.5);
      expect(r.y + r.h, r.id + ' 热区不得进入底部安全区').toBeLessThanOrEqual(expectedVp.height - expectedBottom + 0.5);
    }
    await d.capture('01_' + cfg.name + '_safe_top_bottom_landing');
    stage = 'final-runtime-errors';
    await expectNoFatal(d, opened.errors);
    const record = { tag: cfg.name + '-safe-area', insets, viewport: state.viewport, expected: { width: expectedVp.width, height: expectedVp.height, safeTop: expectedTop, safeBottom: expectedBottom }, canvasBox: geo.box, regions: regions.map(r => ({ id: r.id, x: r.x, y: r.y, w: r.w, h: r.h })) };
    await reporter.event('safe_area_observation', record);
    await reporter.writeSummary({ kind: 'responsive-safe-area', pass: true, observation: record });
    console.log('[safe-area PASS] ' + cfg.name + ' top=' + expectedTop + ' bottom=' + expectedBottom + ' minRegionTop=' + Math.min(...regions.map(r => r.y)) + ' maxRegionBottom=' + Math.max(...regions.map(r => r.y + r.h)));
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await reporter.event('safe_area_failure', { tag: cfg.name, stage, message }).catch(() => undefined);
    try { await reporter.screenshot(page, 'failure_' + cfg.name + '_safe_area_' + stage); } catch { /* page may be closed */ }
    let failureState: unknown = null;
    try { failureState = driver ? slimState(await driver.state()) : null; } catch { /* ignore */ }
    await reporter.writeSummary({ kind: 'responsive-safe-area', pass: false, scenario: cfg, insets, failure: { stage, message }, state: failureState }).catch(() => undefined);
    console.log('[safe-area FAIL] ' + cfg.name + ' stage=' + stage + ' error=' + message);
    throw e;
  } finally {
    await context.close();
  }
});
