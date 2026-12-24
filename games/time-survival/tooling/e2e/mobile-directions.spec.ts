/** 手机竖屏真实触控八方向验收（docs/22 §3）。
 * 全部输入都经 CDP Input.dispatchTouchEvent：手指向屏幕上/右上/右/右下/下/左下/左/左上移动。
 * 屏幕坐标 y 向下；W 同屏幕方向。在真实 UI13 战中逐向读取玩家世界位移和相机跟随，
 * 捕捉纵向反号、对角未归一化或相机脱靶回归。
 */
import { test, expect } from '@playwright/test';
import { RunReporter, makeRunId, sanitizeFilePart } from '../autoplay/reporter';
import { openNativeApp, expectNoFatal, type NativeObservation } from './native';
import { phoneProfile } from './mobile';

interface Direction { id: string; fx: number; fy: number }
const SQRT1_2 = Math.SQRT1_2;
const DIRECTIONS: Direction[] = [
  { id: 'up', fx: 0, fy: -1 },
  { id: 'up-right', fx: SQRT1_2, fy: -SQRT1_2 },
  { id: 'right', fx: 1, fy: 0 },
  { id: 'down-right', fx: SQRT1_2, fy: SQRT1_2 },
  { id: 'down', fx: 0, fy: 1 },
  { id: 'down-left', fx: -SQRT1_2, fy: SQRT1_2 },
  { id: 'left', fx: -1, fy: 0 },
  { id: 'up-left', fx: -SQRT1_2, fy: -SQRT1_2 },
];

function playerOf(obs: NativeObservation | null): { x: number; y: number } {
  if (!obs || !obs.player || !Number.isFinite(obs.player.x) || !Number.isFinite(obs.player.y)) throw new Error('缺少实时战斗玩家坐标: ' + JSON.stringify(obs));
  return { x: Number(obs.player.x), y: Number(obs.player.y) };
}

test('真实触控八方向：W 与手指同向，角色位移/相机跟随逐向对齐', async ({ page }, testInfo) => {
  test.setTimeout(180000);
  const cfg = phoneProfile(testInfo);
  const reporter = new RunReporter({
    runId: makeRunId('touch-directions-' + sanitizeFilePart(cfg.name)),
    ...(process.env.QA_NATIVE_OUT_DIR ? { rootDir: process.env.QA_NATIVE_OUT_DIR } : {}),
  });
  await reporter.init();
  const opened = await openNativeApp(page, { reporter });
  const d = opened.driver;
  await d.tapRegion('StartButton');
  await d.waitFor(s => s.ui === 'UI04' && s.screen === 'Stage', cfg.name + ' Start→UI04');
  await d.tapRegion('StageButton0');
  await d.waitFor(s => s.ui === 'UI05' && s.screen === 'Hero', cfg.name + ' Stage0→UI05');
  await d.tapRegion('HeroButton0');
  await d.tapRegion('ConfirmButton');
  const started = await d.waitFor(s => s.ui === 'UI13' && s.screen === 'Battle' && s.runStatus === 'running' && s.player !== null && s.ready === true, cfg.name + ' Confirm→UI13', 30000);
  expect(started.player!.hp).toBeGreaterThan(0);
  const geo = await d.geometry();
  expect(geo.fitsViewport).toBe(true);
  expect(geo.viewport.portrait).toBe(true);
  expect(geo.viewport.landscape).toBe(false);
  const magCss = Math.max(48, 96 * geo.scale);
  const records: any[] = [];
  await d.capture('01_' + cfg.name + '_eight_directions_start');
  for (const dir of DIRECTIONS) {
    const beforeObs = await d.observation();
    expect(beforeObs?.status, dir.id + ' 战斗保持 running').toBe('running');
    const before = playerOf(beforeObs);
    // dragJoystick dx/dy is desired W / finger screen delta; up is negative y, down positive y.
    await d.dragJoystick({ dx: dir.fx, dy: dir.fy, holdMs: 460, moveMs: 160, magCss });
    await page.waitForTimeout(80);
    const afterObs = await d.observation();
    expect(afterObs?.status, dir.id + ' 拖动后战斗仍 running').toBe('running');
    const after = playerOf(afterObs);
    const dx = after.x - before.x, dy = after.y - before.y;
    const distance = Math.hypot(dx, dy);
    const dot = dx * dir.fx + dy * dir.fy;
    const cosine = distance > 0 ? dot / distance : 0;
    expect(distance, dir.id + ' 真实触控拖动应产生可测世界位移: ' + JSON.stringify({ before, after })).toBeGreaterThan(5);
    expect(dot, dir.id + ' 世界位移必须投影到预期 W 方向（右/下正）: ' + JSON.stringify({ dx, dy })).toBeGreaterThan(4);
    expect(cosine, dir.id + ' 世界位移方向与预期 W 对齐，cos=' + cosine.toFixed(4) + ' d=' + JSON.stringify({ dx, dy })).toBeGreaterThanOrEqual(0.86);
    // Camera must settle on the moved player in the live observation after each direction.
    await page.waitForTimeout(260);
    const settledObs = await d.observation();
    expect(settledObs?.status, dir.id + ' 镜头稳定采样战斗仍 running').toBe('running');
    const settledPlayer = playerOf(settledObs);
    const cam = { x: Number(settledObs!.cameraX), y: Number(settledObs!.cameraY) };
    expect(Number.isFinite(cam.x) && Number.isFinite(cam.y), dir.id + ' 实时相机坐标存在').toBe(true);
    const camErr = { x: cam.x - settledPlayer.x, y: cam.y - settledPlayer.y };
    expect(Math.abs(camErr.x), dir.id + ' 相机 X 跟随玩家，err=' + JSON.stringify(camErr)).toBeLessThanOrEqual(2.5);
    expect(Math.abs(camErr.y), dir.id + ' 相机 Y 跟随玩家，err=' + JSON.stringify(camErr)).toBeLessThanOrEqual(2.5);
    const record = { direction: dir.id, expectedW: { x: dir.fx, y: dir.fy }, fingerDelta: { dx: dir.fx * magCss, dy: dir.fy * magCss }, before, after, displacement: { x: dx, y: dy }, distance: Number(distance.toFixed(3)), dot: Number(dot.toFixed(3)), cosine: Number(cosine.toFixed(4)), camera: cam, cameraError: camErr };
    records.push(record);
    await reporter.event('touch_direction', record);
    console.log('[direction] ' + cfg.name + ' ' + dir.id + ' W=' + JSON.stringify(record.expectedW) + ' d=' + JSON.stringify(record.displacement) + ' cos=' + record.cosine + ' camErr=' + JSON.stringify(camErr));
  }
  // Diagonal W must be normalized (±sqrt2/2), not sqrt2 faster. Compare measured displacement
  // under identical drag duration to the mean cardinal displacement; generous bounds tolerate AI/pathing noise.
  const cardinal = records.filter(r => r.direction === 'up' || r.direction === 'right' || r.direction === 'down' || r.direction === 'left');
  const diagonal = records.filter(r => !cardinal.includes(r));
  const meanCardinal = cardinal.reduce((s, r) => s + r.distance, 0) / cardinal.length;
  const meanDiagonal = diagonal.reduce((s, r) => s + r.distance, 0) / diagonal.length;
  const ratio = meanDiagonal / meanCardinal;
  expect(meanCardinal, '正交四向拖动平均位移').toBeGreaterThan(5);
  expect(meanDiagonal, '对角四向拖动平均位移').toBeGreaterThan(5);
  expect(ratio, '对角归一化后平均位移相对正交不应接近 sqrt2；ratio=' + ratio.toFixed(3)).toBeLessThan(1.28);
  expect(ratio, '对角归一化后平均位移相对正交不应被压得过低；ratio=' + ratio.toFixed(3)).toBeGreaterThan(0.72);
  await d.capture('02_' + cfg.name + '_eight_directions_end');
  await expectNoFatal(d, opened.errors);
  const finalState = await d.state();
  await reporter.writeSummary({ kind: 'touch-directions', pass: true, profile: cfg, canvasBox: geo.box, cardinalMean: meanCardinal, diagonalMean: meanDiagonal, diagonalRatios: ratio, directions: records, finalState: { ui: finalState.ui, screen: finalState.screen, runStatus: finalState.runStatus, appVersion: finalState.appVersion } });
});
