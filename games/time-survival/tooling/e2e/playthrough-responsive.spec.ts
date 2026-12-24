/** Native Cocos real-browser responsive + real mouse/touch acceptance.
 * Every scenario creates a fresh browser context at an exact viewport/DPR/input mode, boots
 * the real Web build, walks UI03→UI04→UI05→UI13 via real pointer events mapped from the live
 * #GameCanvas rectangle, drags the actual virtual joystick, and observes attack evidence.
 * No legacy DOM Canvas, CSS layout, fake DOM, or hardcoded fixed-canvas coordinates are used.
 */
import { test, expect } from '@playwright/test';
import { RunReporter, makeRunId, sanitizeFilePart } from '../autoplay/reporter';
import { openNativeApp, expectNoFatal, slimState, type NativeRegion, type Geometry } from './native';

interface SafeInsets { top: number; left: number; bottom: number; right: number }
interface Scenario {
  tag: string;
  viewport: { width: number; height: number };
  touch: boolean;
  mobile: boolean;
  dpr: number;
  transport: 'mouse' | 'touch';
  safeArea?: SafeInsets;
  note: string;
}
const SCENARIOS: Scenario[] = [
  { tag: 'compact-360x740-mouse', viewport: { width: 360, height: 740 }, touch: false, mobile: false, dpr: 1, transport: 'mouse', note: 'compact phone viewport with real mouse' },
  { tag: 'tall-390x844-touch', viewport: { width: 390, height: 844 }, touch: true, mobile: true, dpr: 2, transport: 'touch', note: '390x844 portrait phone, DPR 2, real CDP touch' },
  { tag: 'max-360x950-touch', viewport: { width: 360, height: 950 }, touch: true, mobile: true, dpr: 1, transport: 'touch', note: 'very tall narrow phone with real touch' },
  { tag: 'tablet-768x1024-touch', viewport: { width: 768, height: 1024 }, touch: true, mobile: true, dpr: 2, transport: 'touch', note: 'tablet portrait aspect 0.75, DPR 2' },
  { tag: 'landscape-1024x768-touch', viewport: { width: 1024, height: 768 }, touch: true, mobile: true, dpr: 1, transport: 'touch', note: 'landscape presentation, dynamic logical viewport filling the canvas' },
  { tag: 'desktop-1366x768-mouse', viewport: { width: 1366, height: 768 }, touch: false, mobile: false, dpr: 1, transport: 'mouse', note: 'wide desktop with real mouse, dynamic logical viewport filling the canvas' },
  { tag: 'safe-area-390x844-touch', viewport: { width: 390, height: 844 }, touch: true, mobile: true, dpr: 2, transport: 'touch', safeArea: { top: 47, left: 0, bottom: 34, right: 0 }, note: 'same portrait phone with Chromium safe-area override; engine SHOW_ALL, record actual behavior' },
];

function expectedLogical(cssWidth: number, cssHeight: number): { width: number; height: number; portrait: boolean } {
  const roundPx = (v: number): number => Math.round(v * 1000) / 1000;
  const portrait = cssWidth <= cssHeight;
  return portrait
    ? { width: 720, height: roundPx(Math.min(2400, Math.max(900, 720 * cssHeight / cssWidth))), portrait: true }
    : { width: roundPx(Math.min(3600, Math.max(960, 720 * cssWidth / cssHeight))), height: 720, portrait: false };
}

function assertRegionsInDesign(regions: NativeRegion[], geo: Geometry): void {
  for (const r of regions) {
    expect(r.w, r.id + ' positive hit width').toBeGreaterThan(0);
    expect(r.h, r.id + ' positive hit height').toBeGreaterThan(0);
    expect(r.x, r.id + ' left within dynamic logical width').toBeGreaterThanOrEqual(-0.5);
    expect(r.y, r.id + ' top within dynamic logical height').toBeGreaterThanOrEqual(-0.5);
    expect(r.x + r.w, r.id + ' right within dynamic logical width').toBeLessThanOrEqual(geo.viewport.width + 0.5);
    expect(r.y + r.h, r.id + ' bottom within dynamic logical height').toBeLessThanOrEqual(geo.viewport.height + 0.5);
    expect(r.cx, r.id + ' center X matches x+w/2').toBeCloseTo(r.x + r.w / 2, 3);
    expect(r.cy, r.id + ' center Y matches y+h/2').toBeCloseTo(r.y + r.h / 2, 3);
    const px = geo.box.x + r.cx * geo.scaleX;
    const py = geo.box.y + r.cy * geo.scaleY;
    expect(px, r.id + ' mapped center inside canvas X').toBeGreaterThanOrEqual(geo.box.x - 0.5);
    expect(px, r.id + ' mapped center inside canvas X').toBeLessThanOrEqual(geo.box.x + geo.box.width + 0.5);
    expect(py, r.id + ' mapped center inside canvas Y').toBeGreaterThanOrEqual(geo.box.y - 0.5);
    expect(py, r.id + ' mapped center inside canvas Y').toBeLessThanOrEqual(geo.box.y + geo.box.height + 0.5);
  }
}

test('原生 Cocos 七视口/输入模式：真实 Canvas 适配、选角进战斗、真实摇杆位移与自动攻击证据', async ({ browser }) => {
  test.setTimeout(480000);
  const baseURL = process.env.PW_BASE_URL || 'http://127.0.0.1:4173/';
  const failures: Array<{ tag: string; stage: string; message: string }> = [];
  const observations: Record<string, unknown>[] = [];

  for (const cfg of SCENARIOS) {
    const reporter = new RunReporter({
      runId: makeRunId('responsive-' + sanitizeFilePart(cfg.tag)),
      ...(process.env.QA_NATIVE_OUT_DIR ? { rootDir: process.env.QA_NATIVE_OUT_DIR } : {}),
    });
    await reporter.init();
    const context = await browser.newContext({
      baseURL, viewport: cfg.viewport, deviceScaleFactor: cfg.dpr, hasTouch: cfg.touch, isMobile: cfg.mobile,
    });
    const page = await context.newPage();
    let stage = 'create-context';
    let driver: Awaited<ReturnType<typeof openNativeApp>>['driver'] | null = null;
    try {
      if (cfg.safeArea) {
        const cdp = await context.newCDPSession(page);
        await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: cfg.safeArea });
        await reporter.event('safe_area_override', { insets: cfg.safeArea, note: 'CDP override sent; native Cocos SHOW_ALL reports actual observed geometry below' });
      }
      stage = 'open-native-app';
      const opened = await openNativeApp(page, { transport: cfg.transport, reporter });
      driver = opened.driver;
      const d = driver;
      stage = 'landing-state';
      let state = await d.state();
      expect(state.appVersion).toBe('0.18.0-native');
      expect(state.mode).toBe('native');
      expect(state.ui).toBe('UI03');
      expect(state.screen).toBe('Home');
      expect(state.bootDone).toBe(true);
      expect(state.error).toBeNull();
      const expectedVp = expectedLogical(cfg.viewport.width, cfg.viewport.height);
      expect(state.viewport.width).toBeCloseTo(expectedVp.width, 2);
      expect(state.viewport.height).toBeCloseTo(expectedVp.height, 2);
      expect(state.viewport.portrait).toBe(expectedVp.portrait);
      expect(state.viewport.landscape).toBe(!expectedVp.portrait);
      expect(state.viewport.cssWidth).toBeCloseTo(cfg.viewport.width, 1);
      expect(state.viewport.cssHeight).toBeCloseTo(cfg.viewport.height, 1);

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
      expect({ width: live.innerWidth, height: live.innerHeight }, 'real browser viewport').toEqual(cfg.viewport);
      expect(live.dpr, 'real devicePixelRatio').toBe(cfg.dpr);
      expect(live.rect, '#GameCanvas has a rendered CSS rectangle').not.toBeNull();
      expect(geo.fitsViewport, 'live #GameCanvas rect fits browser viewport: ' + JSON.stringify(geo)).toBe(true);
      expect(geo.box.x, 'canvas flush left').toBeCloseTo(0, 0);
      expect(geo.box.y, 'canvas flush top').toBeCloseTo(0, 0);
      expect(geo.box.width, 'canvas fills viewport width').toBeCloseTo(cfg.viewport.width, 0);
      expect(geo.box.height, 'canvas fills viewport height').toBeCloseTo(cfg.viewport.height, 0);
      // Dynamic logical viewport is stretched uniformly by the native design resolution into
      // the full CSS canvas; the driver divides the real canvas rect by the live W/H.
      expect(geo.viewport.width).toBeCloseTo(expectedVp.width, 2);
      expect(geo.viewport.height).toBeCloseTo(expectedVp.height, 2);
      expect(geo.viewport.landscape).toBe(!expectedVp.portrait);
      expect(geo.scaleX, 'canvas CSS width / live logical width').toBeCloseTo(cfg.viewport.width / expectedVp.width, 5);
      expect(geo.scaleY, 'canvas CSS height / live logical height').toBeCloseTo(cfg.viewport.height / expectedVp.height, 5);
      expect(geo.scale).toBeCloseTo((geo.scaleX + geo.scaleY) / 2, 6);
      expect(geo.offsetX).toBeCloseTo(geo.box.x, 5);
      expect(geo.offsetY).toBeCloseTo(geo.box.y, 5);
      expect(live.bodyScroll.w, 'no horizontal overflow beyond viewport').toBeLessThanOrEqual(cfg.viewport.width);
      expect(live.bodyScroll.h, 'no vertical page overflow beyond viewport').toBeLessThanOrEqual(cfg.viewport.height);
      expect(live.headerCount, 'no legacy template header/footer').toBe(0);
      const landingRegions = await d.regions();
      expect(landingRegions.map(r => r.id)).toEqual(expect.arrayContaining(['StartButton', 'GrowthButton', 'SettingsButton', 'AchievementsButton', 'CodexButton', 'HowToButton', 'ProfileButton', 'EarlyUnlockButton']));
      assertRegionsInDesign(landingRegions, geo);
      await d.capture('01_' + cfg.tag + '_landing');

      stage = 'real-input-navigation';
      await d.tapRegion('StartButton');
      await d.waitFor(x => x.ui === 'UI04' && x.screen === 'Stage', cfg.tag + ' real tap Start→UI04');
      await d.tapRegion('StageButton0');
      await d.waitFor(x => x.ui === 'UI05' && x.screen === 'Hero', cfg.tag + ' real tap Stage0→UI05');
      await d.tapRegion('HeroButton0');
      await d.tapRegion('ConfirmButton');
      state = await d.waitFor(x => x.ui === 'UI13' && x.screen === 'Battle' && x.runStatus === 'running' && x.player !== null && x.ready === true, cfg.tag + ' real tap Confirm→UI13 battle', 30000);
      expect(state.player!.hp).toBeGreaterThan(0);
      const battleRegions = await d.regions();
      expect(battleRegions.map(r => r.id)).toContain('PauseButton');
      assertRegionsInDesign(battleRegions, geo);
      await d.capture('02_' + cfg.tag + '_battle');

      // In-run viewport change: rotate the live browser window while the simulation is running.
      // Assert the native hook, CSS canvas, hit regions, simulation camera and streamed world stay
      // on the same live coordinate contract; then restore the original orientation and continue.
      stage = 'in-run-resize';
      const resizeTarget = { width: cfg.viewport.height, height: cfg.viewport.width };
      const resizeExpected = expectedLogical(resizeTarget.width, resizeTarget.height);
      await page.setViewportSize(resizeTarget);
      const resizedGeo = await d.waitForGeometry(g => g.fitsViewport
        && Math.abs(g.box.width - resizeTarget.width) <= 1 && Math.abs(g.box.height - resizeTarget.height) <= 1
        && Math.abs(g.viewport.width - resizeExpected.width) <= 0.05 && Math.abs(g.viewport.height - resizeExpected.height) <= 0.05,
        cfg.tag + ' in-run resize geometry ' + JSON.stringify(resizeTarget), 8000);
      expect(resizedGeo.box.x).toBeCloseTo(0, 0);
      expect(resizedGeo.box.y).toBeCloseTo(0, 0);
      expect(resizedGeo.scaleX).toBeCloseTo(resizeTarget.width / resizeExpected.width, 4);
      expect(resizedGeo.scaleY).toBeCloseTo(resizeTarget.height / resizeExpected.height, 4);
      const resizedState = await d.waitFor(x => x.ui === 'UI13' && x.screen === 'Battle' && x.runStatus === 'running'
        && x.player !== null && Math.abs(x.viewport.width - resizeExpected.width) <= 0.05
        && Math.abs(x.viewport.height - resizeExpected.height) <= 0.05
        && Math.abs(x.viewport.cssWidth - resizeTarget.width) <= 1 && Math.abs(x.viewport.cssHeight - resizeTarget.height) <= 1,
        cfg.tag + ' in-run state/sim viewport follows resize', 5000);
      expect(resizedState.viewport.portrait).toBe(resizeExpected.portrait);
      expect(resizedState.viewport.landscape).toBe(!resizeExpected.portrait);
      const resizedRegions = await d.regions();
      expect(resizedRegions.map(r => r.id), cfg.tag + ' PauseButton available after resize').toContain('PauseButton');
      assertRegionsInDesign(resizedRegions, resizedGeo);
      const obsResizeA = await d.observation();
      await page.waitForTimeout(260);
      const obsResizeB = await d.observation();
      expect(obsResizeA, cfg.tag + ' observation before/after resize').not.toBeNull();
      expect(obsResizeB).not.toBeNull();
      expect(obsResizeB!.status, cfg.tag + ' simulation remains running after resize').toBe('running');
      expect(obsResizeB!.time, cfg.tag + ' simulation time still advances after resize').toBeGreaterThan(obsResizeA!.time);
      expect(obsResizeB!.world.infinite, cfg.tag + ' streamed world remains active').toBe(true);
      expect(Math.abs(obsResizeB!.cameraX - obsResizeB!.player.x), cfg.tag + ' camera X tracks player after resize').toBeLessThanOrEqual(1.5);
      expect(Math.abs(obsResizeB!.cameraY - obsResizeB!.player.y), cfg.tag + ' camera Y tracks player after resize').toBeLessThanOrEqual(1.5);
      const debugResized = await d.debug();
      const resizedLive = await page.evaluate(() => ({ innerWidth: window.innerWidth, innerHeight: window.innerHeight, dpr: window.devicePixelRatio }));
      expect({ width: resizedLive.innerWidth, height: resizedLive.innerHeight }).toEqual(resizeTarget);
      expect(resizedLive.dpr).toBe(cfg.dpr);
      await d.capture('02b_' + cfg.tag + '_resized');
      // Restore the authored scenario size before joystick and auto-attack evidence.
      await page.setViewportSize(cfg.viewport);
      geo = await d.waitForGeometry(g => g.fitsViewport
        && Math.abs(g.box.width - cfg.viewport.width) <= 1 && Math.abs(g.box.height - cfg.viewport.height) <= 1
        && Math.abs(g.viewport.width - expectedVp.width) <= 0.05 && Math.abs(g.viewport.height - expectedVp.height) <= 0.05,
        cfg.tag + ' restore geometry after in-run resize', 8000);
      const restoredState = await d.waitFor(x => x.ui === 'UI13' && x.screen === 'Battle' && x.runStatus === 'running'
        && Math.abs(x.viewport.width - expectedVp.width) <= 0.05 && Math.abs(x.viewport.height - expectedVp.height) <= 0.05,
        cfg.tag + ' restore state/sim viewport', 5000);
      expect(restoredState.viewport.portrait).toBe(expectedVp.portrait);
      const restoredRegions = await d.regions();
      expect(restoredRegions.map(r => r.id)).toContain('PauseButton');
      assertRegionsInDesign(restoredRegions, geo);
      const resizeRecord = {
        target: resizeTarget, logical: { width: resizedState.viewport.width, height: resizedState.viewport.height },
        canvasBox: resizedGeo.box, scaleX: resizedGeo.scaleX, scaleY: resizedGeo.scaleY,
        regions: resizedRegions.map(r => ({ id: r.id, x: r.x, y: r.y, w: r.w, h: r.h })),
        simTimeA: obsResizeA!.time, simTimeB: obsResizeB!.time,
        camera: { x: obsResizeB!.cameraX, y: obsResizeB!.cameraY, px: obsResizeB!.player.x, py: obsResizeB!.player.y },
        world: obsResizeB!.world, debugWorld: debugResized.graphics?.world ?? null, debugScene: debugResized.graphics?.scene ?? null,
        restored: { width: restoredState.viewport.width, height: restoredState.viewport.height, regions: restoredRegions.map(r => r.id) },
      };
      await reporter.event('in_run_resize', resizeRecord);

      stage = 'real-joystick-drag';
      const obs0 = await d.observation();
      expect(obs0, cfg.tag + ' battle observation').not.toBeNull();
      expect(obs0!.status).toBe('running');
      const before = { x: obs0!.player.x, y: obs0!.player.y };
      await d.dragJoystick({ dx: 90, dy: 35, holdMs: 560, magCss: Math.max(48, 88 * geo.scale) });
      await page.waitForTimeout(90);
      const obs1 = await d.observation();
      const after = { x: obs1!.player.x, y: obs1!.player.y };
      const distance = Math.hypot(after.x - before.x, after.y - before.y);
      expect(distance, cfg.tag + ' real joystick drag moves player >6 world px').toBeGreaterThan(6);
      await d.capture('03_' + cfg.tag + '_after_joystick');

      stage = 'natural-auto-attack-evidence';
      let attackEvidence: string | null = null;
      const evidenceStart = Date.now();
      let evidenceDrives = 0;
      let evidenceAimedDrives = 0;
      const captureAttack = (observation: any, state: any): string | null => {
        const hit = observation?.enemies?.find((e: any) => typeof e.hp === 'number' && typeof e.maxHp === 'number' && e.maxHp > 0 && e.hp < e.maxHp);
        if (hit) return 'enemy_hp_reduced:' + hit.hp + '/' + hit.maxHp;
        if ((state?.kills ?? 0) > 0) return 'kills:' + state.kills;
        return null;
      };
      while (Date.now() - evidenceStart < 9000 && !attackEvidence) {
        const cur = await d.observation();
        const curState = await d.state();
        attackEvidence = captureAttack(cur, curState);
        if (!attackEvidence && cur?.status === 'running' && cur.player) {
          // A released joystick leaves the fan facing its last eight-way heading. Continuing real
          // drags (press/move/hold/release at the live canvas center) toward the nearest visible
          // enemy is what a player does to face/engage the opening fan; standing still after one
          // rightward drag can leave all early enemies behind the cone indefinitely.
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
      expect(evidenceElapsedMs, cfg.tag + ' natural auto attack evidence within 9s').toBeLessThanOrEqual(9000);
      expect(attackEvidence, cfg.tag + ' natural auto attack evidence within 9s (real drives=' + evidenceDrives + ', aimed=' + evidenceAimedDrives + ')').toBeTruthy();
      await d.capture('04_' + cfg.tag + '_attack');

      stage = 'final-runtime-errors';
      await expectNoFatal(d, opened.errors);
      const finalState = await d.state();
      const record = {
        tag: cfg.tag, transport: cfg.transport, viewport: cfg.viewport, dprObserved: live.dpr,
        canvasAttr: live.canvasAttr, canvasBox: geo.box, designScale: geo.scale, offsetX: geo.offsetX, offsetY: geo.offsetY,
        headerCount: live.headerCount, safeAreaOverride: cfg.safeArea ?? null,
        landingRegions: landingRegions.map(r => r.id), battleRegions: battleRegions.map(r => r.id),
        movedWorldPx: Number(distance.toFixed(2)), attackEvidence, evidenceElapsedMs, evidenceDrives, evidenceAimedDrives, finalState: slimState(finalState),
        initialViewport: { width: geo.viewport.width, height: geo.viewport.height, portrait: geo.viewport.portrait },
        inRunResize: resizeRecord,
      };
      observations.push(record);
      await reporter.event('responsive_observation', record);
      await reporter.writeSummary({ kind: 'responsive', pass: true, scenario: cfg, observation: record });
      console.log('[responsive PASS] ' + cfg.tag + ' canvas=' + JSON.stringify(geo.box) + ' scale=' + geo.scale.toFixed(4) + ' moved=' + distance.toFixed(2) + ' attack=' + attackEvidence + ' evidenceMs=' + evidenceElapsedMs + ' drives=' + evidenceDrives);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      failures.push({ tag: cfg.tag, stage, message });
      await reporter.event('responsive_failure', { tag: cfg.tag, stage, message });
      try { await reporter.screenshot(page, 'failure_' + cfg.tag + '_' + stage); } catch { /* page may be closed */ }
      let failureState: unknown = null;
      try { failureState = driver ? slimState(await driver.state()) : null; } catch { /* ignore */ }
      try { await reporter.writeSummary({ kind: 'responsive', pass: false, scenario: cfg, failure: { stage, message }, state: failureState }); } catch { /* ignore */ }
      console.log('[responsive FAIL] ' + cfg.tag + ' stage=' + stage + ' error=' + message);
    } finally {
      await context.close();
    }
  }

  expect(observations.length, 'scenarios fully passed with real input: ' + JSON.stringify(failures)).toBe(SCENARIOS.length);
  expect(failures, 'no responsive/input failures').toEqual([]);
});
