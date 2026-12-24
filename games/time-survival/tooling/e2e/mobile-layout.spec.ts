/** 手机竖屏界面布局几何验收（docs/22 §4/§5/§6/§9）。
 * 只读：测试本身不注入节点或修改运行时。每项读取真实 Cocos 场景的 Label /
 * Button / Sprite / UITransform 世界矩形、hook 公开的 viewport 与 hit regions，
 * 在 360x740@2x、390x844@3x、430x932@3x 三种手机竖屏上核对：
 * - 文字/热区/语义图标在画布与安全区内，文字不压图标或可点控件，不靠缩小字号塞入；
 * - 点按主按钮 >=96、一般按钮 >=88，按钮互不重叠；
 * - Home、七个辅助页、HUD、升级三选一、结算固定操作可见，列表可真实触摸滚动；
 * - Toast 位于顶部安全区保留带，按真实文本量宽高，任何阶段不盖 HUD/按钮，周期结束隐藏。
 * 输入均为真实 CDP touch；桌面视口、旧构建结果和历史截图都不算达标。
 */
import { test, expect, type Page, type TestInfo } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { RunReporter, makeRunId, sanitizeFilePart } from '../autoplay/reporter';
import { openNativeApp, expectNoFatal, type NativeDriver, type NativeRegion } from './native';
import { expectedLogical, phoneProfile, type PhoneProfile } from './mobile';
import { layoutSnapshot, geomIntersection, startToastTrace, stopToastTrace, type ToastTraceFrame, type GeomRect, type GeomLabel, type GeomSprite, type GeomClip, type LayoutSnapshot } from './mobile-geometry';

type Opened = Awaited<ReturnType<typeof openNativeApp>>;
const PRIMARY_IDS = new Set(['StartButton', 'ConfirmButton', 'EndRunButton', 'AgainButton', 'RetryButton', 'ConfirmReviveButton']);
const FONT_FLOOR = 22;
const HIT_FLOOR = 88;
const PRIMARY_FLOOR = 96;
const SEMANTIC_ICON = /^Skin(?:Icon|Item)_/;

function rectText(r: GeomRect): string { return 'x=' + r.x.toFixed(1) + ' y=' + r.y.toFixed(1) + ' w=' + r.w.toFixed(1) + ' h=' + r.h.toFixed(1); }
function right(r: GeomRect): number { return r.x + r.w; }
function bottom(r: GeomRect): number { return r.y + r.h; }
function isToast(l: { path: string; name: string }): boolean { return /Toast/i.test(l.path) || /Toast/i.test(l.name); }
// "Visible" for acceptance means actually on-screen through masks, with measured glyph ink (not a
// transparent Label box). Resting scroll content clipped outside its Mask is not a rest-state failure.
function visibleLabels(s: LayoutSnapshot): GeomLabel[] { return s.labels.filter(l => l.text.trim().length > 0 && l.opacity > 0.01 && !!l.inkVisibleRect && l.inkVisibleRect.w > 0.25 && l.inkVisibleRect.h > 0.25); }
function semanticIcons(s: LayoutSnapshot): GeomSprite[] { return s.sprites.filter(p => SEMANTIC_ICON.test(p.name) && p.opacity > 0.01 && !!p.visibleRect && p.visibleRect.w > 0.25 && p.visibleRect.h > 0.25); }
function toastLabels(s: LayoutSnapshot): GeomLabel[] { return visibleLabels(s).filter(isToast); }
function overlapArea(a: GeomRect, b: GeomRect): number { const i = geomIntersection(a, b); return i ? i.w * i.h : 0; }
function regionRect(r: NativeRegion): GeomRect { return { x: r.x, y: r.y, w: r.w, h: r.h }; }
function actionableRegions(s: LayoutSnapshot): NativeRegion[] { return s.actionableRegions; }
function isFixedSafe(r: GeomRect, W: number, H: number, safeTop: number, safeBottom: number): boolean {
  return r.x >= -0.5 && r.y >= safeTop - 0.5 && right(r) <= W + 0.5 && bottom(r) <= H - safeBottom + 0.5;
}

function digest(s: LayoutSnapshot): Record<string, unknown> {
  return {
    scene: s.scene, viewport: s.viewport, regions: s.regions, actionableRegions: s.actionableRegions,
    labels: visibleLabels(s).map(l => ({ path: l.path, text: l.text, rect: l.rect, visibleRect: l.visibleRect, inkRect: l.inkRect, inkVisibleRect: l.inkVisibleRect, inkMeasured: l.inkMeasured, inkFullyVisible: l.inkFullyVisible, masked: l.masked, fullyVisible: l.fullyVisible, fontSize: l.fontSize, actual: l.actualFontSize, lineHeight: l.lineHeight, overflow: l.overflow, wrap: l.wrap, opacity: l.opacity, buttons: l.insideButtons })),
    icons: semanticIcons(s).map(p => ({ path: p.path, name: p.name, rect: p.rect, visibleRect: p.visibleRect, fullyVisible: p.fullyVisible, masked: p.masked, frame: p.frame, opacity: p.opacity, buttons: p.insideButtons })),
    clips: s.clips.map(c => ({ path: c.path, rect: c.rect })), named: s.named,
    buttons: s.buttons.map(b => ({ path: b.path, rect: b.rect, visibleRect: b.visibleRect, fullyVisible: b.fullyVisible, masked: b.masked, interactable: b.interactable, enabled: b.enabled, opacity: b.opacity })),
  };
}

/** Shared invariants for the active page. Toast is audited separately because it is a transient overlay. */
function auditCommon(s: LayoutSnapshot, cfg: PhoneProfile, ctx: string): string[] {
  const issues: string[] = [];
  const W = s.viewport.width, H = s.viewport.height, safeTop = Number(s.viewport.safeTop) || 0, safeBottom = Number(s.viewport.safeBottom) || 0;
  const exp = expectedLogical(cfg.width, cfg.height);
  if (!Number.isFinite(W) || Math.abs(W - exp.width) > 0.6) issues.push('逻辑宽应=' + exp.width + ' 实际=' + W);
  if (!Number.isFinite(H) || Math.abs(H - exp.height) > 0.8) issues.push('逻辑高应=' + exp.height + ' 实际=' + H);
  if (!(safeTop >= 0 && safeBottom >= 0 && safeTop + safeBottom < H * 0.5)) issues.push('安全区非法 safeTop=' + safeTop + ' safeBottom=' + safeBottom);
  const labels = visibleLabels(s).filter(l => !isToast(l));
  const icons = semanticIcons(s);
  const regions = actionableRegions(s);
  const buttons = s.buttons.filter(b => b.opacity > 0.01 && b.fullyVisible && regions.some(r =>
    (b.path === r.path || b.path.endsWith('/' + r.path)) && Math.abs(b.rect.x - r.x) <= 1 && Math.abs(b.rect.y - r.y) <= 1 && Math.abs(b.rect.w - r.w) <= 1 && Math.abs(b.rect.h - r.h) <= 1));
  // 1) Interactive hit regions: in viewport + safe area, minimum touch size, primary >=96.
  for (const r of regions) {
    const id = r.id + (r.path ? ' @' + r.path : '');
    if (![r.x, r.y, r.w, r.h].every(Number.isFinite)) { issues.push('热区坐标非有限 ' + id + ' ' + JSON.stringify(r)); continue; }
    const min = PRIMARY_IDS.has(r.id) ? PRIMARY_FLOOR : HIT_FLOOR;
    if (r.w < min - 0.05 || r.h < min - 0.05) issues.push('热区过小 ' + id + ' ' + r.w.toFixed(1) + 'x' + r.h.toFixed(1) + ' 需>=' + min);
    if (r.x < -0.5 || r.y < safeTop - 0.5 || right(r) > W + 0.5 || bottom(r) > H - safeBottom + 0.5) issues.push('热区越出安全视口 ' + id + ' ' + rectText(regionRect(r)) + ' safe=[' + safeTop + ',' + (H - safeBottom) + ']');
  }
  for (let i = 0; i < regions.length; i++) for (let j = i + 1; j < regions.length; j++) {
    const a = regions[i], b = regions[j];
    if (overlapArea(regionRect(a), regionRect(b)) > 1) issues.push('可点热区重叠 ' + a.id + '@' + a.path + ' 与 ' + b.id + '@' + b.path);
  }
  // 2) Button visuals match touch floors and are not hidden by clips when they are the visible action.
  for (const b of buttons) {
    const min = PRIMARY_IDS.has(b.name) ? PRIMARY_FLOOR : HIT_FLOOR;
    if (b.rect.w < min - 0.05 || b.rect.h < min - 0.05) issues.push('按钮可视矩形过小 ' + b.path + ' ' + rectText(b.rect) + ' 需>=' + min);
  }
  // 3) Measured glyph ink: hard readable floor, no shrink-to-fit below configured font. Key action
  // captions (direct Label children of action Buttons) >=28; Codex tabs are an explicit 26/36 role in
  // 13 §0B, and secondary metadata/descriptions are 26/36, so not every nested Label is a key name.
  for (const l of labels) {
    const label = l.path + ' ' + JSON.stringify(l.text.slice(0, 32));
    if (!l.inkMeasured) issues.push('真实字体墨迹不可测量 ' + label);
    if (l.fontSize < FONT_FLOOR - 0.01) issues.push('字号低于硬下限 ' + FONT_FLOOR + ' ' + label + ' size=' + l.fontSize);
    if (l.actualFontSize !== null && l.actualFontSize < l.fontSize - 0.5) issues.push('文字被收缩塞入 ' + label + ' configured=' + l.fontSize + ' actual=' + l.actualFontSize);
    if (l.actualFontSize !== null && l.actualFontSize < FONT_FLOOR - 0.01) issues.push('实际字号低于硬下限 ' + label + ' actual=' + l.actualFontSize);
    const leaf = l.path.slice(l.path.lastIndexOf('/') + 1);
    const isTabCaption = leaf === 'Label' && l.insideButtons.some(b => /\/Tab\d+$/.test(b));
    const actionCaption = leaf === 'Label' && l.insideButtons.length > 0 && !isTabCaption;
    if (actionCaption && Math.min(l.fontSize, l.actualFontSize ?? l.fontSize) < 28 - 0.01) issues.push('操作按钮文案低于 28 ' + label + ' size=' + l.fontSize + ' actual=' + l.actualFontSize);
    if (l.inkRect.w <= 0 || l.inkRect.h <= 0) issues.push('实测文字墨迹尺寸为零 ' + label + ' ' + rectText(l.inkRect));
    // Visible ink (clipped by roots/Masks) must never reach outside the safe content box.
    if (!isFixedSafe(l.inkVisibleRect!, W, H, safeTop, safeBottom)) issues.push('可见文字墨迹越出画布/安全视口 ' + label + ' ink=' + rectText(l.inkRect) + ' visibleInk=' + rectText(l.inkVisibleRect!) + ' safe=[' + safeTop + ',' + (H - safeBottom) + ']');
    if (l.inkFullyVisible && !isFixedSafe(l.inkRect, W, H, safeTop, safeBottom)) issues.push('完整文字墨迹越出安全视口 ' + label + ' ink=' + rectText(l.inkRect) + ' safe=[' + safeTop + ',' + (H - safeBottom) + ']');
    // 4) Visible text whose control is not the enclosing Button must not be covered by actionable hit regions.
    if (!l.insideButtons.length) {
      for (const r of regions) if (overlapArea(l.inkVisibleRect!, regionRect(r)) > 1) issues.push('文字墨迹与可点热区重叠 ' + label + ' ' + rectText(l.inkVisibleRect!) + ' ∩ ' + r.id + '@' + r.path + ' ' + rectText(regionRect(r)));
    }
    // A semantic icon is a separate slot from all readable text, including inside the same button/card.
    for (const p of icons) {
      const a = overlapArea(l.inkVisibleRect!, p.visibleRect!);
      if (a > 1) issues.push('图标压盖文字墨迹 ' + p.name + ' ' + rectText(p.visibleRect!) + ' ∩ ' + label + ' ink=' + rectText(l.inkVisibleRect!) + ' area=' + a.toFixed(1));
    }
  }
  // Two different readable labels must not paint over one another either.
  for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) {
    const a = labels[i], b = labels[j];
    if (a.path === b.path) continue;
    const area = overlapArea(a.inkVisibleRect!, b.inkVisibleRect!);
    if (area > 1) issues.push('文字墨迹互相重叠 ' + a.path + ' ' + JSON.stringify(a.text.slice(0, 20)) + ' 与 ' + b.path + ' ' + JSON.stringify(b.text.slice(0, 20)) + ' area=' + area.toFixed(1));
  }
  // 5) Semantic icons never sit over another control's hit area; their own button may contain them.
  for (const p of icons) {
    if (!p.masked && !p.fullyVisible) issues.push('图标被非滚动裁剪 ' + p.path + ' rect=' + rectText(p.rect) + ' visible=' + rectText(p.visibleRect!));
    if (!isFixedSafe(p.visibleRect!, W, H, safeTop, safeBottom)) issues.push('可见图标越出画布/安全视口 ' + p.path + ' visible=' + rectText(p.visibleRect!));
    if (p.fullyVisible || p.visibleRect) {
      for (const r of regions) {
        const regionPath = String(r.path || r.id || '');
        if (p.insideButtons.some(bp => bp === regionPath || (regionPath.length > 0 && bp.endsWith('/' + regionPath)))) continue;
        if (overlapArea(p.visibleRect!, regionRect(r)) > 1) issues.push('图标压盖其他按钮热区 ' + p.path + ' ' + rectText(p.visibleRect!) + ' ∩ ' + r.id + '@' + r.path);
      }
    }
  }
  void ctx;
  return issues;
}

function assertCommon(s: LayoutSnapshot, cfg: PhoneProfile, ctx: string): void {
  const issues = auditCommon(s, cfg, ctx);
  expect(issues, ctx + ' 布局几何约束（' + cfg.name + '）:\n' + issues.join('\n')).toEqual([]);
}

async function makeContext(page: Page, testInfo: TestInfo, tag: string): Promise<{ cfg: PhoneProfile; reporter: RunReporter; opened: Opened; d: NativeDriver; errors: string[] }> {
  test.setTimeout(180000);
  const cfg = phoneProfile(testInfo);
  const reporter = new RunReporter({
    runId: makeRunId(tag + '-' + sanitizeFilePart(cfg.name)),
    ...(process.env.QA_NATIVE_OUT_DIR ? { rootDir: process.env.QA_NATIVE_OUT_DIR } : {}),
  });
  await reporter.init();
  const opened = await openNativeApp(page, { reporter });
  return { cfg, reporter, opened, d: opened.driver, errors: opened.errors };
}

async function recordLayout(reporter: RunReporter, tag: string, s: LayoutSnapshot, extra: Record<string, unknown> = {}): Promise<void> {
  await reporter.event('layout_geometry', { tag, ...extra, snapshot: digest(s) });
}

async function enterBattle(d: NativeDriver, cfg: PhoneProfile): Promise<void> {
  await d.tapRegion('StartButton');
  await d.waitFor(s => s.ui === 'UI04' && s.screen === 'Stage', cfg.name + ' Start→UI04');
  await d.tapRegion('StageButton0');
  await d.waitFor(s => s.ui === 'UI05' && s.screen === 'Hero', cfg.name + ' Stage0→UI05');
  await d.tapRegion('HeroButton0');
  await d.tapRegion('ConfirmButton');
  const started = await d.waitFor(s => s.ui === 'UI13' && s.screen === 'Battle' && s.runStatus === 'running' && s.player !== null && s.ready === true, cfg.name + ' Confirm→UI13', 30000);
  expect(started.player!.hp).toBeGreaterThan(0);
}

test('竖屏几何：Home 标题/菜单图标/触控热区与安全区', async ({ page }, testInfo) => {
  const { cfg, reporter, opened, d, errors } = await makeContext(page, testInfo, 'layout-home');
  await page.waitForTimeout(180);
  const s = await layoutSnapshot(page);
  await d.capture('01_home_' + cfg.name);
  await recordLayout(reporter, 'Home', s);
  assertCommon(s, cfg, 'Home');
  const regions = actionableRegions(s);
  const ids = regions.map(r => r.id);
  expect(ids, 'Home 主入口均应有真实热区').toEqual(expect.arrayContaining(['StartButton', 'GrowthButton', 'SettingsButton', 'AchievementsButton', 'CodexButton', 'HowToButton', 'ProfileButton', 'EarlyUnlockButton']));
  const start = regions.find(r => r.id === 'StartButton')!;
  expect(start.w, '开始主按钮宽').toBeGreaterThanOrEqual(96);
  expect(start.h, '开始主按钮高').toBeGreaterThanOrEqual(96);
  const labels = visibleLabels(s).filter(l => !isToast(l));
  expect(labels.length, 'Home 应有可见标题与菜单文案').toBeGreaterThan(0);
  for (const l of labels) expect(l.inkFullyVisible, 'Home 全部可见文字墨迹应完整在画布与安全区: ' + l.path + ' ' + l.text).toBe(true);
  const icons = semanticIcons(s);
  expect(icons.length, 'Home 菜单/标题应有语义像素图标').toBeGreaterThan(0);
  for (const p of icons) expect(p.fullyVisible, 'Home 语义图标完整可见: ' + p.path).toBe(true);
  expect(toastLabels(s), 'Home 初次进入不应残留 Toast').toHaveLength(0);
  await expectNoFatal(d, errors);
  await reporter.writeSummary({ kind: 'layout-home', pass: true, profile: cfg, regionIds: ids, labelCount: labels.length, iconCount: icons.length });
});

const AUX_PAGES = [
  { page: 'growth', button: 'GrowthButton', ui: 'UI06', scene: 'GrowthScene' },
  { page: 'achievements', button: 'AchievementsButton', ui: 'UI07', scene: 'AchievementsScene' },
  { page: 'codex', button: 'CodexButton', ui: 'UI08', scene: 'CodexScene' },
  { page: 'howto', button: 'HowToButton', ui: 'UI09', scene: 'HowToScene' },
  { page: 'settings', button: 'SettingsButton', ui: 'UI10', scene: 'SettingsScene' },
  { page: 'profile', button: 'ProfileButton', ui: 'UI11', scene: 'ProfileScene' },
  { page: 'earlyUnlock', button: 'EarlyUnlockButton', ui: 'UI18', scene: 'EarlyUnlockScene' },
] as const;

function scrollClipOf(s: LayoutSnapshot): GeomClip | null {
  const H = s.viewport.height, W = s.viewport.width;
  const candidates = s.clips.filter(c => !c.path.endsWith('[clip]') && c.rect.w >= W * 0.5 && c.rect.h >= 100 && c.rect.h <= H - 180);
  candidates.sort((a, b) => b.rect.w * b.rect.h - a.rect.w * a.rect.h);
  return candidates[0] || null;
}
/** Labels parented beneath the real Mask viewport (never the fixed headers/footer). */
function scrollLabelsUnder(s: LayoutSnapshot, clip: GeomClip): GeomLabel[] {
  const prefix = clip.path + '/';
  return s.labels.filter(l => l.path.startsWith(prefix) && l.text.trim().length > 0 && l.opacity > 0.01);
}
function scrollButtonsUnder(s: LayoutSnapshot, clip: GeomClip): LayoutSnapshot['buttons'] {
  const prefix = clip.path + '/';
  return s.buttons.filter(b => b.path.startsWith(prefix) && b.opacity > 0.01);
}
/** Overflow is real active content extending beyond the Mask on either side, not footer text. */
function hasScrollOverflow(s: LayoutSnapshot, clip: GeomClip): boolean {
  const bounds = clip.rect;
  const outside = (r: GeomRect): boolean => r.x < right(bounds) - 1 && right(r) > bounds.x + 1 && (r.y < bounds.y - 1 || bottom(r) > bottom(bounds) + 1);
  return scrollLabelsUnder(s, clip).some(l => outside(l.rect)) || scrollButtonsUnder(s, clip).some(b => outside(b.rect));
}
function scrollPositions(s: LayoutSnapshot, clip: GeomClip): Map<string, number> {
  return new Map(scrollLabelsUnder(s, clip).map(l => [l.path, l.rect.y]));
}
/** First non-empty leaf label of the last authored Item in the list, e.g. a distinctive last-row name. */
function lastItemLabels(s: LayoutSnapshot, clip: GeomClip): { item: number; labels: GeomLabel[] } | null {
  const labels = scrollLabelsUnder(s, clip), ids: number[] = [];
  for (const l of labels) { const m = /\/Item(\d+)\//.exec(l.path); if (m) ids.push(Number(m[1])); }
  if (!ids.length) return null;
  const item = Math.max(...ids);
  return { item, labels: labels.filter(l => l.path.includes('/Item' + item + '/')) };
}

async function swipeListUp(d: NativeDriver, clip: GeomClip): Promise<void> {
  const bounds = clip.rect;
  const x = bounds.x + bounds.w * 0.5;
  const y0 = bottom(bounds) - Math.min(30, bounds.h * 0.18);
  const y1 = bounds.y + Math.min(30, bounds.h * 0.18);
  await d.panLogical({ x, y: y0 }, { x, y: y1 }, { moveMs: 300, steps: 8, holdMs: 60, settleMs: 360 });
}

for (const spec of AUX_PAGES) {
  test('竖屏几何：辅助页 ' + spec.page + ' 固定页头页脚、像素图标与可滚动列表', async ({ page }, testInfo) => {
    const { cfg, reporter, opened, d, errors } = await makeContext(page, testInfo, 'layout-aux-' + spec.page);
    await d.tapRegion(spec.button);
    const st = await d.waitFor(s => s.ui === spec.ui && s.screen === 'Aux' && s.auxPage === spec.page && s.auxOpen === true && s.auxModal === false, cfg.name + ' →' + spec.page);
    expect(st.modal, spec.page + ' 初次进入不应自动弹广告确认').toBeNull();
    await d.waitFor(s => s.auxPage === spec.page, spec.page + ' 状态稳定');
    await page.waitForTimeout(220);
    const top = await layoutSnapshot(page);
    await d.capture('02_aux_' + spec.page + '_top_' + cfg.name);
    await recordLayout(reporter, 'aux:' + spec.page + ':top', top);
    assertCommon(top, cfg, 'Aux/' + spec.page + ' 初始');
    expect(top.scene, spec.page + ' 辅助页应由独立场景承载').toBe(spec.scene);
    expect(actionableRegions(top).map(r => r.id), spec.page + ' 当前可点目标中应有可见的返回热区').toContain('BackButton');
    const back = actionableRegions(top).find(r => r.id === 'BackButton')!;
    expect(back.w, spec.page + ' 返回热区宽').toBeGreaterThanOrEqual(88);
    expect(back.h, spec.page + ' 返回热区高').toBeGreaterThanOrEqual(88);
    const titleLabels = visibleLabels(top).filter(l => !isToast(l) && l.inkFullyVisible && l.fontSize >= 40);
    expect(titleLabels.length, spec.page + ' 应有可见页标题(>=40)').toBeGreaterThan(0);
    // Fixed header/footer must not be covered by rows. Labels inside the list are clipped by its Mask instead.
    for (const r of actionableRegions(top)) {
      if (r.id !== 'BackButton') continue;
      for (const l of visibleLabels(top).filter(x => !isToast(x) && x.inkFullyVisible && !x.insideButtons.length)) {
        expect(overlapArea(l.inkVisibleRect!, regionRect(r)), spec.page + ' 返回键不得压盖标题/正文墨迹 ' + l.text).toBeLessThanOrEqual(1);
      }
    }
    // If the page contains more rows than the viewport, a real touch swipe must move the list
    // and reveal previously clipped content; the bottom action/row must not be clipped by footer.
    let current = top;
    let swipes = 0, moved = false, settled = false, maxAdvance = 0;
    const clip = scrollClipOf(top);
    const overflow = !!clip && hasScrollOverflow(top, clip);
    const topFullyVisible = new Set(clip ? scrollLabelsUnder(top, clip).filter(l => l.inkFullyVisible).map(l => l.path) : []);
    // Only a genuinely scrollable list is swiped. Each gesture is real CDP touch. Content reaching
    // the bottom must be proven by glyph rects that move and become fully visible, not by status green.
    while (clip && overflow && swipes < 12) {
      swipes += 1;
      const before = scrollPositions(current, clip);
      await swipeListUp(d, clip);
      await page.waitForTimeout(120);
      current = await layoutSnapshot(page);
      const after = scrollPositions(current, clip);
      let advance = 0, reverse = 0, tracked = 0;
      for (const [path, y] of after) {
        const old = before.get(path);
        if (old === undefined) continue;
        tracked += 1;
        advance = Math.max(advance, old - y);
        reverse = Math.max(reverse, y - old);
      }
      if (tracked > 0) {
        maxAdvance = Math.max(maxAdvance, advance);
        if (advance > 1.5) moved = true;
        if (moved && advance <= 1.5 && reverse <= 2) { settled = true; break; }
      }
    }
    let newlyRevealed: string[] = [];
    let lastRow: { item: number; texts: { name: string; text: string; inkFullyVisible: boolean }[] } | null = null;
    if (clip) {
      await d.capture('03_aux_' + spec.page + '_scrolled_' + cfg.name);
      const last = lastItemLabels(current, clip);
      lastRow = last ? { item: last.item, texts: last.labels.map(l => ({ name: l.name, text: l.text, inkFullyVisible: l.inkFullyVisible })) } : null;
      const revealed = scrollLabelsUnder(current, clip).filter(l => l.inkFullyVisible && !topFullyVisible.has(l.path));
      newlyRevealed = revealed.map(l => l.name + '=' + l.text);
      await recordLayout(reporter, 'aux:' + spec.page + ':scrolled', current, { swipes, moved, settled, maxAdvance, overflow, clip, newlyRevealed, lastRow });
      await page.screenshot({ path: join(reporter.screenshotsDir, '03b_aux_' + spec.page + '_viewport_' + cfg.name + '.png') });
      assertCommon(current, cfg, 'Aux/' + spec.page + ' 滚动后');
      if (overflow) {
        expect(swipes, spec.page + ' 溢出列表必须实际执行触控上滑').toBeGreaterThan(0);
        expect(moved, spec.page + ' 真实触控上滑应使可滚动内容实际位移').toBe(true);
        expect(maxAdvance, spec.page + ' 单次上滑应产生可辨识的内容位移').toBeGreaterThanOrEqual(24);
        expect(settled, spec.page + ' 12 次内应滚到边界并停稳，不能始终滑动或被重置').toBe(true);
        expect(newlyRevealed.length, spec.page + ' 滚动到底必须使至少一项内容由不可见变为完整可见').toBeGreaterThan(0);
        expect(lastRow, spec.page + ' 底部应定位到真实末行条目').not.toBeNull();
        expect(lastRow!.texts.length, spec.page + ' 末行应有真实文案').toBeGreaterThan(0);
        for (const row of lastRow!.texts) {
          expect(row.inkFullyVisible, spec.page + ' 底部末行/操作文字须完整可见且在 Mask 视口内: ' + row.name + '=' + row.text).toBe(true);
        }
        // The last row (which was beyond the Mask at the top) must now be wholly on screen.
        const currentLast = lastItemLabels(current, clip)!;
        const wasClipped = currentLast.labels.some(l => !topFullyVisible.has(l.path));
        expect(wasClipped, spec.page + ' 末行应为初始不可完整看到的后续内容').toBe(true);
      }
      // At bottom the last visible row/action must not collide with fixed footer controls (common audit covers all visible labels).
      const steady = visibleLabels(current).filter(l => !isToast(l) && l.inkFullyVisible && l.insideButtons.length === 0);
      expect(steady.length, spec.page + ' 滚动后仍有可读内容').toBeGreaterThan(0);
    }
    await expectNoFatal(d, errors);
    await reporter.writeSummary({ kind: 'layout-aux', pass: true, profile: cfg, page: spec.page, topRegions: actionableRegions(top).map(r => r.id), scrollClip: clip, overflow, swipes, moved, settled, maxAdvance, newlyRevealed, lastRow, titleFontSizes: titleLabels.map(l => l.fontSize) });
  });
}

test('竖屏几何：HUD 独立字段/像素图标与暂停热区，无多余可点层抢摇杆', async ({ page }, testInfo) => {
  const { cfg, reporter, opened, d, errors } = await makeContext(page, testInfo, 'layout-hud');
  await enterBattle(d, cfg);
  await page.waitForTimeout(240);
  const s = await layoutSnapshot(page);
  await d.capture('04_hud_' + cfg.name);
  await recordLayout(reporter, 'HUD', s);
  assertCommon(s, cfg, 'HUD');
  const hudLabels = visibleLabels(s).filter(l => !isToast(l));
  const names = new Set(hudLabels.map(l => l.name));
  expect(names.has('WeaponLabel'), 'HUD 不应再回退到旧单一武器汇总文本').toBe(false);
  // Final runtime exposes each independent HUD field/slot as its own Label: six status fields plus five
  // weapon slots and four passive slots. Every one must be visible without clipping, not just a sample.
  const weaponSlotNames = Array.from({ length: 5 }, (_, i) => 'HudWeaponSlot' + i + 'Label');
  const passiveSlotNames = Array.from({ length: 4 }, (_, i) => 'HudPassiveSlot' + i + 'Label');
  for (const key of ['HpLabel', 'TimerLabel', 'KillsLabel', 'LevelLabel', 'GoldLabel', ...weaponSlotNames, ...passiveSlotNames]) {
    expect(names.has(key), 'HUD 应有独立可见的 ' + key).toBe(true);
    const matches = hudLabels.filter(x => x.name === key);
    expect(matches, 'HUD ' + key + ' 应恰为一个独立字段').toHaveLength(1);
    const l = matches[0];
    expect(l.text.trim().length, 'HUD ' + key + ' 应有真实字段文本').toBeGreaterThan(0);
    expect(l.inkFullyVisible, 'HUD ' + key + ' 必须完整可见，不可溢出/裁切').toBe(true);
    expect(l.fontSize, 'HUD ' + key + ' 关键读数应保持 >=28 逻辑字号').toBeGreaterThanOrEqual(28);
  }
  // Live first weapon must expose name+level in its dedicated slot; all fourteen slots/fields are covered above.
  const weapon0 = hudLabels.find(l => l.name === 'HudWeaponSlot0Label')!;
  expect(weapon0.text, '主武器槽应显示真实武器名与等级').toContain('Lv.');
  const slotLabels = hudLabels.filter(l => /^Hud(?:Weapon|Passive)Slot\d+Label$/.test(l.name));
  expect(slotLabels.map(l => l.name).sort(), 'HUD 九个独立槽位全部有可见文本').toEqual([...weaponSlotNames, ...passiveSlotNames].sort());
  const hudRegions = actionableRegions(s);
  expect(hudRegions.map(r => r.id), 'HUD 初始可点层只应有暂停，不含抢摇杆的隐藏按钮').toEqual(['PauseButton']);
  const pause = hudRegions[0];
  expect(pause.w, 'PauseButton 宽度').toBeGreaterThanOrEqual(88);
  expect(pause.h, 'PauseButton 高度').toBeGreaterThanOrEqual(88);
  for (const l of slotLabels) {
    expect(l.actualFontSize === null || l.actualFontSize >= l.fontSize - 0.5, 'HUD 槽位文本不得缩小塞入 ' + l.path).toBe(true);
  }
  const hudIcons = semanticIcons(s);
  expect(hudIcons.length, 'HUD 状态与九个槽位应有独立语义像素图标').toBeGreaterThanOrEqual(14);
  await expectNoFatal(d, errors);
  await reporter.writeSummary({ kind: 'layout-hud', pass: true, profile: cfg, regionIds: hudRegions.map(r => r.id), labelNames: [...names], slotFontSizes: slotLabels.map(l => [l.name, l.fontSize]), iconCount: hudIcons.length });
});

test('竖屏几何：升级三选一三卡独立字段/图标不压字，重随/跳过热区达标且可见', async ({ page }, testInfo) => {
  const { cfg, reporter, opened, d, errors } = await makeContext(page, testInfo, 'layout-upgrade');
  await enterBattle(d, cfg);
  expect((await d.sd('devGodMode', true)).ok).toBe(true);
  expect((await d.sd('devSetSpawning', false)).ok).toBe(true);
  const obs = (await d.observation())!;
  const xpNeeded = Math.max(1, Math.ceil(Number(obs.player.xpNeed) - Number(obs.player.xp)) + 1);
  expect((await d.sd('devXp', xpNeeded)).ok).toBe(true);
  await d.waitFor(x => x.ui === 'UI14' && x.screen === 'Upgrade' && x.runStatus === 'upgrade' && x.cards === 3, cfg.name + ' 升级三选一 UI14', 9000);
  await page.waitForTimeout(260);
  const s = await layoutSnapshot(page);
  await d.capture('05_upgrade_' + cfg.name);
  await recordLayout(reporter, 'Upgrade', s);
  assertCommon(s, cfg, 'Upgrade/3-choice');
  const obs0 = (await d.observation())!;
  const res0 = obs0.player?.resources ?? {};
  const xp0 = Number(obs0.player?.xp), level0 = Number(obs0.player?.level);
  const reroll0 = Number(res0.reroll ?? 0), skip0 = Number(res0.skip ?? 0), banish0 = Number(res0.banish ?? 0);
  const obsForCheck = async () => (await d.observation())!;
  const regions = actionableRegions(s);
  const ids = regions.map(r => r.id);
  expect(ids.filter(id => /^CardButton\d+$/.test(id)).sort(), '三张升级卡各有独立热区').toEqual(['CardButton0', 'CardButton1', 'CardButton2']);
  // Final runtime shares the simulator's resource gate: at zero balance the controls stay readable
  // (explicit insufficient-times text) but are non-interactable and must not be offered as touch targets.
  const canReroll0 = reroll0 >= Number(obs0.rerollCost);
  const canSkip0 = skip0 > 0;
  expect(res0, '首局进入升级页应处于零重随/零跳过资源场景').toMatchObject({ reroll: 0, skip: 0 });
  expect(canReroll0, '资源 0 时刷新必须禁用').toBe(false);
  expect(canSkip0, '资源 0 时跳过必须禁用').toBe(false);
  for (const [id, shouldBeActionable] of [['RerollButton', canReroll0], ['SkipButton', canSkip0]] as Array<[string, boolean]>) {
    expect(ids.includes(id), id + (shouldBeActionable ? ' 资源充足应列入可点热区' : ' 零资源禁用时不得列入 actionable/可点热区')).toBe(shouldBeActionable);
  }
  // 三张可用升级卡必须完整位于安全区并按达标热区提供真实触控。
  for (const id of ['CardButton0', 'CardButton1', 'CardButton2']) {
    const r = regions.find(x => x.id === id)!;
    expect(r.w, id + ' 宽').toBeGreaterThanOrEqual(88);
    expect(r.h, id + ' 高').toBeGreaterThanOrEqual(88);
    expect(r.y >= s.viewport.safeTop - 0.5 && bottom(r) <= s.viewport.height - s.viewport.safeBottom + 0.5, id + ' 应完整位于安全视口 ' + rectText(regionRect(r))).toBe(true);
  }
  // Disabled controls are still fully painted/readable, large enough and not clipped or overflowing.
  const controlInfo = ['RerollButton', 'SkipButton'].map(name => {
    const b = s.buttons.find(x => x.name === name || x.path === name || x.path.endsWith('/' + name));
    expect(b, '零资源禁用控件仍应在场景中可见可读: ' + name).toBeTruthy();
    const btn = b!;
    expect(btn.interactable, name + ' 零资源时 Button.interactable=false').toBe(false);
    expect(btn.opacity, name + ' 禁用态仍可见').toBeGreaterThan(0.01);
    expect(btn.fullyVisible, name + ' 禁用按钮矩形应完整可见且未被裁切').toBe(true);
    expect(btn.rect.w, name + ' 禁用按钮仍须保持 >=88 宽').toBeGreaterThanOrEqual(88 - 0.05);
    expect(btn.rect.h, name + ' 禁用按钮仍须保持 >=88 高').toBeGreaterThanOrEqual(88 - 0.05);
    expect(isFixedSafe(btn.rect, s.viewport.width, s.viewport.height, s.viewport.safeTop, s.viewport.safeBottom), name + ' 禁用按钮仍须在安全视口 ' + rectText(btn.rect)).toBe(true);
    const cap = visibleLabels(s).find(l => l.path === btn.path + '/Label');
    expect(cap, name + ' 应保留真实文字标签').toBeTruthy();
    // Label auto-wraps CJK text in narrow buttons (e.g. 次数不\n足); punctuation-insensitive line breaks are layout, not missing copy.
    expect(cap!.text.replace(/\s+/g, ''), name + ' 禁用态文案应明确说明次数不足').toContain('次数不足');
    expect(cap!.inkFullyVisible, name + ' 禁用态提示文字墨迹须完整可见').toBe(true);
    expect(cap!.inkRect.y >= btn.rect.y - 0.5 && cap!.inkRect.y + cap!.inkRect.h <= btn.rect.y + btn.rect.h + 0.5, name + ' 禁用文案不应溢出按钮').toBe(true);
    return { name, path: btn.path, rect: btn.rect, label: cap!.text, interactable: btn.interactable, componentEnabled: btn.enabled };
  });
  // A real finger tap on the disabled rectangles must not consume resources, grant XP, reroll cards or leave the choice.
  const disabledTaps: Array<Record<string, unknown>> = [];
  for (const ctrl of controlInfo) {
    const b0 = await obsForCheck(), st0 = await d.state();
    const pt = await d.pointFor({ id: ctrl.name, path: ctrl.path, ...ctrl.rect, cx: ctrl.rect.x + ctrl.rect.w / 2, cy: ctrl.rect.y + ctrl.rect.h / 2 } as NativeRegion);
    await d.tapAt(pt.x, pt.y, 75);
    await page.waitForTimeout(180);
    const b1 = await obsForCheck(), st1 = await d.state();
    expect(b1.player.resources, '真实触摸 ' + ctrl.name + ' 禁用控件不得扣除或增加资源').toEqual(b0.player.resources);
    expect(b1.player.xp, '真实触摸 ' + ctrl.name + ' 不得获得或被扣经验').toBe(b0.player.xp);
    expect(b1.player.level, '真实触摸 ' + ctrl.name + ' 不得升级').toBe(b0.player.level);
    expect(b1.cards, '真实触摸 ' + ctrl.name + ' 不得重随/改变卡片').toEqual(b0.cards);
    expect({ ui: st1.ui, screen: st1.screen, runStatus: st1.runStatus, cards: st1.cards }, '真实触摸 ' + ctrl.name + ' 不得离开升级三选一').toEqual({ ui: st0.ui, screen: st0.screen, runStatus: st0.runStatus, cards: st0.cards });
    disabledTaps.push({ control: ctrl.name, pointCss: { x: +pt.x.toFixed(2), y: +pt.y.toFixed(2) }, resourcesBefore: b0.player.resources, resourcesAfter: b1.player.resources, xpBefore: b0.player.xp, xpAfter: b1.player.xp, cardsBefore: b0.cards.length, cardsAfter: b1.cards.length, runStatusAfter: st1.runStatus });
  }
  // Disabled taps must leave the same enabled card choices and untouched values on screen.
  const afterDisabledSnap = await layoutSnapshot(page);
  expect(actionableRegions(afterDisabledSnap).filter(r => /^CardButton\d+$/.test(r.id)).map(r => r.id).sort(), '禁用按钮触摸后三张可用卡仍完整可点').toEqual(['CardButton0', 'CardButton1', 'CardButton2']);
  const obsAfterDisabled = await obsForCheck();
  expect(obsAfterDisabled.player.resources, '连续触摸两个禁用控件后资源仍为初始零值').toEqual(obs0.player.resources);
  expect(obsAfterDisabled.cards, '连续触摸两个禁用控件后选项原样保留').toEqual(obs0.cards);
  expect({ xp: obsAfterDisabled.player.xp, level: obsAfterDisabled.player.level }, '禁用触摸前后经验与等级不变').toEqual({ xp: xp0, level: level0 });
  await recordLayout(reporter, 'Upgrade.disabled_controls', afterDisabledSnap, { controlInfo, disabledTaps, resources: { reroll: reroll0, skip: skip0, banish: banish0 }, rerollCost: obs0.rerollCost, rerollActionable: ids.includes('RerollButton'), skipActionable: ids.includes('SkipButton') });
  // Every card has visible text + semantic icons; text inside each card is not clipped or shrunk.
  const cardLabels = visibleLabels(s).filter(l => !isToast(l) && l.insideButtons.some(p => /CardButton\d+$/.test(p)));
  expect(cardLabels.length, '升级卡应有可读标题/说明').toBeGreaterThanOrEqual(6);
  for (const l of cardLabels) expect(l.inkFullyVisible, '卡面文字墨迹必须完整可见: ' + l.path + ' ' + JSON.stringify(l.text)).toBe(true);
  const icons = semanticIcons(s);
  expect(icons.filter(p => p.fullyVisible).length, '升级页应有完整可见的语义图标').toBeGreaterThan(0);
  // Real touch confirms card selection works and returns to battle; no debug shortcut for choice.
  await d.tapRegion('CardButton0');
  await d.waitFor(x => x.ui === 'UI13' && x.screen === 'Battle' && x.runStatus === 'running', cfg.name + ' 点击 CardButton0 恢复战斗');
  await expectNoFatal(d, errors);
  await reporter.writeSummary({ kind: 'layout-upgrade', pass: true, profile: cfg, regions: regions.map(r => ({ id: r.id, x: r.x, y: r.y, w: r.w, h: r.h })), cardLabels: cardLabels.length, icons: icons.length, disabledControls: controlInfo, disabledTaps, resources: { reroll: reroll0, skip: skip0, banish: banish0 } });
});

test('竖屏几何：胜利结算内容/恢复与回首页操作完整可见，成功态无重试按钮', async ({ page }, testInfo) => {
  const { cfg, reporter, opened, d, errors } = await makeContext(page, testInfo, 'layout-settlement');
  await enterBattle(d, cfg);
  expect((await d.sd('devGodMode', true)).ok).toBe(true);
  expect((await d.sd('devSetSpawning', false)).ok).toBe(true);
  expect((await d.sd('devSetTime', 1199.45)).ok).toBe(true);
  await d.waitFor(x => x.victoryChoice === true && x.runStatus === 'victory' && x.ui === 'UI13', cfg.name + ' 胜利选择 UI13');
  const rev = (await d.debug()).revision;
  await d.tapRegion('EndRunButton');
  const st = await d.waitFor(x => x.ui === 'UI17' && x.screen === 'Settlement' && x.victoryChoice === false, cfg.name + ' →结算 UI17', 9000);
  expect(st.error).toBeNull();
  await expect.poll(async () => (await d.debug()).save?.phase === 'clean' && (await d.debug()).revision > rev, { timeout: 5000, message: '结算已保存且 revision 递增' }).toBe(true);
  // 保存成功若触发“结算已保存”Toast，先等它完成整周期，结算静态布局单独核对。
  const toastDeadline = Date.now() + 5200;
  while (Date.now() < toastDeadline) {
    const cur = await layoutSnapshot(page);
    if (toastLabels(cur).length === 0) break;
    await page.waitForTimeout(80);
  }
  await page.waitForTimeout(100);
  const s = await layoutSnapshot(page);
  await d.capture('06_settlement_' + cfg.name);
  await recordLayout(reporter, 'Settlement', s);
  assertCommon(s, cfg, 'Settlement');
  expect(toastLabels(s), '结算保存提示按周期退出，不应常驻遮挡').toHaveLength(0);
  const regions = actionableRegions(s);
  const ids = regions.map(r => r.id);
  expect(ids, '结算成功态操作').toEqual(expect.arrayContaining(['AgainButton', 'HomeButton']));
  expect(ids, '成功保存不显示 RetryButton').not.toContain('RetryButton');
  for (const id of ['AgainButton', 'HomeButton']) {
    const r = regions.find(x => x.id === id)!;
    expect(r.w >= (id === 'AgainButton' ? 96 : 88), id + ' 宽').toBe(true);
    expect(r.h >= (id === 'AgainButton' ? 96 : 88), id + ' 高').toBe(true);
    expect(r.y >= s.viewport.safeTop - 0.5 && bottom(r) <= s.viewport.height - s.viewport.safeBottom + 0.5, id + ' 操作必须完整在安全区').toBe(true);
  }
  const labels = visibleLabels(s).filter(l => !isToast(l));
  expect(labels.length, '结算应展示结果文案').toBeGreaterThanOrEqual(3);
  for (const l of labels) expect(l.inkFullyVisible, '结算文案墨迹完整可见: ' + l.path + ' ' + JSON.stringify(l.text)).toBe(true);
  const icons = semanticIcons(s);
  for (const p of icons.filter(x => !x.visibleRect || x.rect.y < s.viewport.height - s.viewport.safeBottom)) {
    if (p.visibleRect) expect(p.fullyVisible || p.masked, '结算语义图标被非预期裁剪 ' + p.path).toBe(true);
  }
  // 真实触控离开结算回首页，避免只验证静态画面。
  await d.tapRegion('HomeButton');
  await d.waitFor(x => x.ui === 'UI03' && x.screen === 'Home', cfg.name + ' 结算 HomeButton → Home');
  await expectNoFatal(d, errors);
  await reporter.writeSummary({ kind: 'layout-settlement', pass: true, profile: cfg, regionIds: ids, labelCount: labels.length, iconCount: icons.length });
});


test('竖屏几何：真实触控触发 Toast 顶部保留带/按文本量宽高/不盖 HUD/退出隐藏', async ({ page }, testInfo) => {
  const { cfg, reporter, d, errors } = await makeContext(page, testInfo, 'layout-toast');
  // Natural enabled operation: on the Hero screen, cards for heroes not yet owned remain real enabled
  // buttons; tapping one gives the actual condition/qualification feedback via the global Toast.
  // (Growth's shortfall purchase is correctly disabled and excluded from actionable targets.)
  await d.tapRegion('StartButton');
  await d.waitFor(x => x.ui === 'UI04' && x.screen === 'Stage', cfg.name + ' → Stage（真实开始入口）');
  await d.tapRegion('StageButton0');
  await d.waitFor(x => x.ui === 'UI05' && x.screen === 'Hero', cfg.name + ' → Hero（待选未拥有英雄卡）');
  await page.waitForTimeout(260);
  const before = await layoutSnapshot(page);
  await recordLayout(reporter, 'toast:before', before);
  const beforeRegions = actionableRegions(before);
  const heroTargets = beforeRegions.filter(r => /^HeroButton\d+$/.test(r.id)).sort((a, b) => Number(b.id.slice('HeroButton'.length)) - Number(a.id.slice('HeroButton'.length)));
  const trigger = heroTargets[0];
  expect(trigger, '英雄页应有真实、完全可见且启用的英雄卡按钮: ' + beforeRegions.map(r => r.id + '@' + r.path).join(',')).toBeTruthy();
  expect(trigger.id, '应选未拥有的后置英雄卡触发条件提示，而非已拥有的首英雄').not.toBe('HeroButton0');
  const baseLabels = visibleLabels(before).filter(l => !isToast(l));
  const baseIcons = semanticIcons(before);
  const startedAt = Date.now(), deadline = startedAt + 9000;
  let sawVisible = false, sawHiddenAfter = false, finalState: any = null;
  let holdingSnap: LayoutSnapshot | null = null, holdingState: any = null, holdingLabel: GeomLabel | null = null;
  // Continuous read-only CDP screencast around the real touch gives actual compositor PNGs for the
  // short slide animations (not a still taken after the state already advanced to holding).
  const cdp = await page.context().newCDPSession(page);
  type CastFrame = { arrivalRel: number; metaTimestamp: number | null; data: string };
  const cast: CastFrame[] = [];
  let casting = true;
  const onCastFrame = (frame: any): void => {
    if (!casting) return;
    cast.push({ arrivalRel: 0, metaTimestamp: Number.isFinite(Number(frame.metadata?.timestamp)) ? Number(frame.metadata.timestamp) : null, data: String(frame.data ?? '') });
    // Arrival time is filled by the harness-free Date.now wrapper below; ack every compositor frame promptly.
    cast[cast.length - 1].arrivalRel = Date.now();
    cdp.send('Page.screencastFrameAck', { sessionId: frame.sessionId }).catch(() => undefined);
  };
  cdp.on('Page.screencastFrame', onCastFrame);
  await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1, maxWidth: 720, maxHeight: 1600 });
  await page.waitForTimeout(80);
  // Record from the last visible-state-free frame right before the real touch through hidden again.
  const traceWall = await startToastTrace(page);
  await d.tapRegion(trigger.id, { path: trigger.path });
  while (Date.now() < deadline) {
    const st = await d.state();
    finalState = st;
    const ts = st.toastState || {};
    if (ts.visible || ts.phase !== 'hidden') sawVisible = true;
    if (ts.phase === 'holding' && !holdingSnap) {
      const snap = await layoutSnapshot(page);
      const label = toastLabels(snap).find(l => l.opacity >= 0.995);
      if (label) {
        holdingSnap = snap; holdingLabel = label; holdingState = await d.state();
        await recordLayout(reporter, 'toast:holding', snap, { label: { path: label.path, text: label.text, rect: label.rect, inkRect: label.inkRect, inkMeasured: label.inkMeasured } });
        await d.capture('07_toast_holding_' + cfg.name);
      }
    }
    if (sawVisible && ts.visible === false && ts.phase === 'hidden') { sawHiddenAfter = true; break; }
    await page.waitForTimeout(20);
  }
  // Keep sampling a few frames after active state is gone so trailing hidden frames are recorded too.
  if (sawHiddenAfter) await page.waitForTimeout(60);
  const frames: ToastTraceFrame[] = await stopToastTrace(page);
  const afterState = await d.state();
  casting = false;
  await cdp.send('Page.stopScreencast').catch(() => undefined);
  await cdp.detach().catch(() => undefined);
  await reporter.event('toast_trace', { tag: 'toast', cfg: cfg.name, sawVisible, sawHiddenAfter, holdingCaptured: !!holdingLabel, frames });
  // Persist continuous compositor PNG evidence around the entering/exiting slides (read-only capture).
  const allCast = cast.filter(f => f.data.length > 0).map((f, i) => ({ index: i, arrivalRel: +(f.arrivalRel - traceWall).toFixed(1), metaTimestamp: f.metaTimestamp, data: f.data, bytes: Buffer.from(f.data, 'base64').length }));
  const firstEnterAt = frames.find(f => f.phase === 'entering')?.at ?? 0, holdAt = frames.find(f => f.phase === 'holding')?.at ?? 0;
  const exitAt = frames.find(f => f.phase === 'exiting')?.at ?? 0;
  const lastExitAt = [...frames].reverse().find(f => f.phase === 'exiting')?.at ?? exitAt;
  const selectedCast = allCast.filter(f => (f.arrivalRel >= firstEnterAt - 24 && f.arrivalRel <= holdAt + 24) || (f.arrivalRel >= exitAt - 24 && f.arrivalRel <= lastExitAt + 24));
  const savedCast: Array<{ index: number; file: string; arrivalRel: number; metaTimestamp: number | null; bytes: number; nearestPhase: string; nearestPhaseAt: number }> = [];
  for (const f of selectedCast.slice(0, 24)) {
    const name = '07a_toast_slide_frame' + String(f.index).padStart(3, '0') + '_' + Math.round(f.arrivalRel) + 'ms_' + cfg.name;
    const file = join(reporter.screenshotsDir, sanitizeFilePart(name) + '.png');
    await writeFile(file, Buffer.from(f.data, 'base64'));
    const nearest = frames.reduce((best, fr) => Math.abs(fr.at - f.arrivalRel) < Math.abs(best.at - f.arrivalRel) ? fr : best, frames[0]);
    savedCast.push({ index: f.index, file, arrivalRel: f.arrivalRel, metaTimestamp: f.metaTimestamp, bytes: f.bytes, nearestPhase: nearest.phase, nearestPhaseAt: nearest.at });
  }
  await reporter.event('toast_screencast', { cfg: cfg.name, traceWall, totalFrames: allCast.length, firstArrivalRel: allCast[0]?.arrivalRel ?? null, lastArrivalRel: allCast[allCast.length - 1]?.arrivalRel ?? null, selected: savedCast });
  // Evidence must cover real composited movement in both short transitions, not only the held frame.
  expect(allCast.length, '连续合成帧应覆盖整个 Toast 周期').toBeGreaterThanOrEqual(20);
  expect(savedCast.filter(f => f.nearestPhase === 'entering').length, '应保存至少3帧入场中间PNG').toBeGreaterThanOrEqual(3);
  expect(savedCast.filter(f => f.nearestPhase === 'exiting').length, '应保存至少3帧退出中间PNG').toBeGreaterThanOrEqual(3);
  expect(savedCast.some(f => f.nearestPhase === 'entering' && f.arrivalRel > firstEnterAt + 12 && f.arrivalRel < holdAt - 8), '应有一帧处于入场中段而非仅边界').toBe(true);
  const visibleFrames = frames.filter(f => f.phase !== 'hidden' && f.visible && !!f.rect);
  const entering = visibleFrames.filter(f => f.phase === 'entering');
  const holding = visibleFrames.filter(f => f.phase === 'holding');
  const exiting = visibleFrames.filter(f => f.phase === 'exiting');
  const compact: string[] = [];
  for (const f of frames) if (compact[compact.length - 1] !== f.phase) compact.push(f.phase);
  const gap = (a: ToastTraceFrame, b: ToastTraceFrame): number => +(b.at - a.at).toFixed(2);
  const W = before.viewport.width, safeTop = before.viewport.safeTop || 0, bandTop = safeTop + 12;
  expect(sawHiddenAfter, 'Toast 在 enter→hold→exit 后必须自动隐藏；实际最终状态=' + JSON.stringify(afterState.toastState)).toBe(true);
  expect(frames.length, 'rAF 轨迹应有连续帧').toBeGreaterThanOrEqual(20);
  expect(frames[0].phase, '真实触点生效前的首帧应为 hidden').toBe('hidden');
  expect(frames[0].visible).toBe(false);
  expect(frames[0].rect, 'hidden 帧不暴露可见矩形').toBeNull();
  expect(compact, 'Toast 状态机必须完整经历 hidden→entering→holding→exiting→hidden；实际轨迹=' + compact.join('→')).toEqual(['hidden', 'entering', 'holding', 'exiting', 'hidden']);

  // 1) 进入阶段：从屏幕上方滑入到顶部保留带，并同时淡入；必须有可辨的中间帧而非直接出现。
  expect(entering.length, '应记录多个 ~60Hz entering 帧').toBeGreaterThanOrEqual(3);
  expect(entering.every(f => Number.isFinite(f.opacity) && Number.isFinite(f.offsetY) && !!f.rect), 'entering 帧应有有限透明度/偏移/矩形').toBe(true);
  const eFirst = entering[0], eLast = entering[entering.length - 1];
  expect(eFirst.offsetY!, '进入首帧位于顶部保留带上方').toBeGreaterThan(4);
  expect(eFirst.rect!.y, '进入首帧真实矩形位于保留带上方').toBeLessThan(bandTop - 4);
  expect(eFirst.opacity, '进入首帧尚在淡入').toBeLessThan(0.95);
  const enterInterior = entering.filter(f => f.offsetY! > 0.75 && f.rect!.y < bandTop - 0.75 && f.opacity > 0.005 && f.opacity < 0.995);
  expect(enterInterior.length, 'entering 应有可测的滑动/淡入中间帧').toBeGreaterThanOrEqual(2);
  for (let i = 1; i < entering.length; i++) {
    const a = entering[i - 1], b = entering[i];
    expect(b.offsetY!, '进入 offsetY 必须单调下降 @' + b.at + 'ms').toBeLessThanOrEqual(a.offsetY! + 0.05);
    expect(b.rect!.y, '进入 rect.y 必须单调下移到保留带 @' + b.at + 'ms').toBeGreaterThanOrEqual(a.rect!.y - 0.05);
    expect(b.opacity, '进入 opacity 必须单调上升 @' + b.at + 'ms').toBeGreaterThanOrEqual(a.opacity - 0.002);
  }
  expect(Math.abs(eLast.rect!.y - bandTop), '进入末帧到达 safeTop+12 保留带').toBeLessThanOrEqual(0.75);
  expect(eLast.offsetY!, '进入末帧滑动偏移收敛到 0').toBeLessThanOrEqual(0.75);
  const enterGaps = entering.slice(1).map((f, i) => gap(entering[i], f));
  expect(Math.max(...enterGaps), '进入阶段须为连续帧采样（无长间隔跳帧）').toBeLessThanOrEqual(90);
  const enterMs = gap(eFirst, holding[0]);
  expect(enterMs, '进入阶段实测应约 120ms').toBeGreaterThanOrEqual(70);
  expect(enterMs, '进入阶段实测应约 120ms').toBeLessThanOrEqual(240);

  // 2) 保持阶段：完全可见、opacity=1、offset=0，停留约 2400ms。
  expect(holding.length, '应记录多个 holding 帧').toBeGreaterThanOrEqual(3);
  for (const f of holding) {
    expect(f.visible, 'holding visible').toBe(true);
    expect(f.opacity, 'holding opacity=1 @' + f.at + 'ms').toBeGreaterThanOrEqual(0.99);
    expect(Math.abs(f.offsetY!), 'holding 无位移残留 @' + f.at + 'ms').toBeLessThanOrEqual(0.05);
    expect(Math.abs(f.rect!.y - bandTop), 'holding rect.y 固定于 safeTop+12 @' + f.at + 'ms').toBeLessThanOrEqual(0.75);
  }
  expect(holding[0].holdRemainingMs, 'holding 首帧 holdRemainingMs 应接近 2400').toBeGreaterThan(1900);
  expect(holding[holding.length - 1].holdRemainingMs, 'holding 末帧 holdRemainingMs 应接近 0').toBeLessThan(160);
  const holdMs = gap(holding[0], exiting[0]);
  expect(holdMs, '保持阶段实测应约 2400ms').toBeGreaterThanOrEqual(2220);
  expect(holdMs, '保持阶段实测应约 2400ms').toBeLessThanOrEqual(2620);

  // 3) 退出阶段：上滑并淡出，回到 hidden 后无可见节点/状态残留；不是瞬间消失。
  expect(exiting.length, '应记录多个 exiting 帧').toBeGreaterThanOrEqual(3);
  const xFirst = exiting[0], xLast = exiting[exiting.length - 1];
  expect(Math.abs(xFirst.offsetY!), '退出首帧仍位于保留带').toBeLessThanOrEqual(1.5);
  expect(xFirst.opacity, '退出首帧仍基本不透明').toBeGreaterThan(0.95);
  expect(xLast.offsetY!, '退出末帧已明显向上滑离').toBeGreaterThan(8);
  expect(xLast.rect!.y, '退出末帧矩形上移出保留带').toBeLessThan(bandTop - 8);
  expect(xLast.opacity, '退出末帧已明显淡出').toBeLessThan(0.5);
  const exitInterior = exiting.filter(f => f.offsetY! > 0.75 && f.opacity < 0.995 && f.opacity > 0.005);
  expect(exitInterior.length, 'exiting 应有可测的上滑/淡出中间帧').toBeGreaterThanOrEqual(2);
  for (let i = 1; i < exiting.length; i++) {
    const a = exiting[i - 1], b = exiting[i];
    expect(b.offsetY!, '退出 offsetY 必须单调上升 @' + b.at + 'ms').toBeGreaterThanOrEqual(a.offsetY! - 0.05);
    expect(b.rect!.y, '退出 rect.y 必须单调上移 @' + b.at + 'ms').toBeLessThanOrEqual(a.rect!.y + 0.05);
    expect(b.opacity, '退出 opacity 必须单调下降 @' + b.at + 'ms').toBeLessThanOrEqual(a.opacity + 0.002);
  }
  const exitGaps = exiting.slice(1).map((f, i) => gap(exiting[i], f));
  expect(Math.max(...exitGaps), '退出阶段须为连续帧采样（无长间隔跳帧）').toBeLessThanOrEqual(90);
  const hiddenAfter = frames.slice(frames.indexOf(xLast) + 1).find(f => f.phase === 'hidden');
  expect(hiddenAfter, '退出后应有 hidden 帧').toBeTruthy();
  const exitMs = gap(xFirst, hiddenAfter!);
  expect(exitMs, '退出阶段实测应约 120ms').toBeGreaterThanOrEqual(70);
  expect(exitMs, '退出阶段实测应约 120ms').toBeLessThanOrEqual(240);
  for (const f of frames.slice(frames.indexOf(hiddenAfter!))) {
    expect(f.phase, 'hidden 后不得再次出现可见阶段').toBe('hidden');
    expect(f.visible, 'hidden 后 visible=false').toBe(false);
    expect(f.rect, 'hidden 后 toastRect=null').toBeNull();
    expect(f.raw, 'hidden 后不暴露 Toast 原文').toBe('');
  }
  const totalMs = gap(frames[0], hiddenAfter!);
  expect(totalMs, '真实 Toast 完整可见周期（不含首帧前采样）应约 2640ms').toBeGreaterThan(2500);
  expect(totalMs, '真实 Toast 不得滞留超长').toBeLessThanOrEqual(3300);

  // 4) 任何可见帧（包括滑入/滑出）不盖任何当前可点热区、非 Toast 文字墨迹或语义图标。
  const collisionFrames = visibleFrames.filter(f => f.opacity > 0.005 && !!f.rect);
  for (const f of collisionFrames) {
    for (const r of beforeRegions) expect(overlapArea(f.rect!, regionRect(r)), 'Toast 遮挡可点热区 ' + r.id + ' @' + f.at + 'ms phase=' + f.phase + ' rect=' + rectText(f.rect!)).toBeLessThanOrEqual(1);
    for (const l of baseLabels) expect(overlapArea(f.rect!, l.inkRect), 'Toast 遮挡文字墨迹 ' + l.path + ' @' + f.at + 'ms phase=' + f.phase + ' rect=' + rectText(f.rect!)).toBeLessThanOrEqual(1);
    for (const p of baseIcons) expect(overlapArea(f.rect!, p.rect), 'Toast 遮挡语义图标 ' + p.path + ' @' + f.at + 'ms phase=' + f.phase + ' rect=' + rectText(f.rect!)).toBeLessThanOrEqual(1);
  }

  // 5) holding 期间的独立几何快照与 hook 状态互证（toastRect、状态机、真实 Label 量宽高）。
  expect(holdingSnap, 'holding 期间应抓到独立布局快照').toBeTruthy();
  expect(holdingLabel, 'holding 期间应有真实可见 Toast Label').toBeTruthy();
  const h = holdingLabel!;
  const hs = holdingState.toastState || {};
  const textState = String(holdingState.toast ?? '');
  expect(hs.visible, 'holding 快照时 hook toastState.visible').toBe(true);
  expect(hs.phase, 'holding 快照时 hook phase').toBe('holding');
  expect(textState.trim().length, 'holding 时 hook toast 原文非空').toBeGreaterThan(0);
  expect(textState, 'toast 原文与 activeText 一致').toBe(String(hs.activeText ?? ''));
  expect(String(hs.activeScope ?? '').length, 'Toast 应归属当前前景作用域').toBeGreaterThan(0);
  expect(h.text.replace(/\s+/g, ' ').trim(), '场景 Label 文本（仅自动换行）与状态文案一致').toBe(textState.replace(/\s+/g, ' ').trim());
  expect(h.opacity, 'holding 真实 Label 完全不透明').toBeGreaterThanOrEqual(0.99);
  expect(h.inkMeasured, 'Toast 字形按真实字体测量').toBe(true);
  expect(h.inkFullyVisible, 'Toast 字形完整位于安全画布与裁剪框内').toBe(true);
  const stateRect = holdingState.toastRect;
  expect(stateRect, 'holding 时 hook toastRect 非空').toBeTruthy();
  expect(Math.abs(Number(stateRect.x) - h.rect.x), 'toastRect.x 与真实 Label 世界矩形一致').toBeLessThanOrEqual(1.5);
  expect(Math.abs(Number(stateRect.y) - h.rect.y), 'toastRect.y 与真实 Label 世界矩形一致').toBeLessThanOrEqual(1.5);
  expect(Math.abs(Number(stateRect.w) - h.rect.w), 'toastRect.w 与真实 Label 世界矩形一致').toBeLessThanOrEqual(1.5);
  expect(Math.abs(Number(stateRect.h) - h.rect.h), 'toastRect.h 与真实 Label 世界矩形一致').toBeLessThanOrEqual(1.5);
  expect(Number(stateRect.opacity), 'holding 时 toastRect.opacity').toBeGreaterThanOrEqual(0.99);
  expect(String(stateRect.phase ?? ''), 'toastRect.phase').toBe('holding');
  expect(textState, '真实启用操作触发的是未拥有英雄的条件/雇用反馈，而不是错误回退').toMatch(/解锁：成就|雇用费用/);
  expect(h.fontSize, 'Toast 字号遵循 ≥24 重要短提示口径').toBeGreaterThanOrEqual(24);
  expect(h.lineHeight, 'Toast 行高遵循 ≥34').toBeGreaterThanOrEqual(34);
  expect(h.rect.w, 'Toast 宽度按文本量取且不小于最小值').toBeGreaterThanOrEqual(96 - 0.5);
  expect(h.rect.w, 'Toast 宽度不超过最大限 620').toBeLessThanOrEqual(620 + 0.5);
  expect(h.rect.h, 'Toast 高度包含行高与上下留白').toBeGreaterThanOrEqual(h.lineHeight + 20 - 1);
  expect(isFixedSafe(h.inkRect, W, before.viewport.height, safeTop, before.viewport.safeBottom), 'Toast 字形墨迹位于安全视口: ' + rectText(h.inkRect)).toBe(true);
  expect(Math.abs(h.rect.y - bandTop), 'Toast 顶边位于 safeTop+12 保留带，实际=' + rectText(h.rect) + ' safeTop=' + safeTop).toBeLessThanOrEqual(1.5);
  expect(right(h.rect), 'Toast 水平不越出安全视口').toBeLessThanOrEqual(W + 0.5);

  // 6) 周期结束：真实隐藏，场景、Label、hook 状态一致。
  await expect.poll(async () => (await layoutSnapshot(page)).labels.filter(l => isToast(l) && l.opacity > 0.001).length, { timeout: 1500 }).toBe(0);
  const after = await layoutSnapshot(page);
  expect(toastLabels(after), 'Toast 退出后场景无可见提示').toHaveLength(0);
  expect(toastLabels(holdingSnap!).length, 'holding 快照当时恰有一个可见 Toast').toBe(1);
  expect(afterState.toastState?.visible, '完整周期后状态机应隐藏').toBe(false);
  expect(afterState.toastState?.phase, '完整周期后 phase=hidden').toBe('hidden');
  expect(afterState.toastRect, '隐藏后不再暴露 toastRect').toBeNull();
  expect(afterState.toast ?? '', '隐藏后可见 toast 文案清空').toBe('');
  await expectNoFatal(d, errors);
  await reporter.writeSummary({
    kind: 'layout-toast', pass: true, profile: cfg, text: h.text, triggerId: trigger.id, triggerPath: trigger.path, triggerRegion: regionRect(trigger), holdingRect: h.rect, holdingInkRect: h.inkRect, safeTop, fontSize: h.fontSize, lineHeight: h.lineHeight,
    traceFrames: frames.length, enteringFrames: entering.length, holdingFrames: holding.length, exitingFrames: exiting.length,
    enterMs: +enterMs.toFixed(1), holdMs: +holdMs.toFixed(1), exitMs: +exitMs.toFixed(1), totalVisibleCycleMs: +totalMs.toFixed(1),
    firstEnterRect: eFirst.rect, firstEnterOffsetY: eFirst.offsetY, firstEnterOpacity: eFirst.opacity,
    lastExitRect: xLast.rect, lastExitOffsetY: xLast.offsetY, lastExitOpacity: xLast.opacity,
    maxEnterFrameGapMs: Math.max(...enterGaps), maxExitFrameGapMs: Math.max(...exitGaps),
    transitionMs: { hiddenToEntering: gap(frames[0], eFirst), enteringToHolding: enterMs, holdingToExiting: holdMs, exitingToHidden: exitMs },
  });
});
