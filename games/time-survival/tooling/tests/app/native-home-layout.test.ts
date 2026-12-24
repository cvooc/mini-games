/** Pure geometry contract for the native Home page across live viewport heights. */
import { describe, expect, it, vi } from 'vitest';
vi.mock('cc', () => ({ Button: class {}, Label: class { static Overflow = { SHRINK: 0 }; }, Node: class {}, UITransform: class {} }));
import { planHomeLayout, type HomeLayoutRect } from '../../../cocos/time-survival/assets/scripts/cocos/NativePageLayout';

const MENU = ['GrowthButton', 'AchievementsButton', 'CodexButton', 'HowToButton', 'ProfileButton', 'SettingsButton', 'EarlyUnlockButton'];
const ALL = ['Title', 'Subtitle', 'GoldLabel', 'HeroLabel', 'StartButton', ...MENU, 'Footer'];
function bounds(r: HomeLayoutRect) { return { left: r.x, top: r.y, right: r.x + r.w, bottom: r.y + r.h }; }
function overlaps(a: HomeLayoutRect, b: HomeLayoutRect): boolean { return a.x < b.x + b.w - 0.01 && a.x + a.w > b.x + 0.01 && a.y < b.y + b.h - 0.01 && a.y + a.h > b.y + 0.01; }
function expectPlan(W: number, H: number, land: boolean, safeTop: number, safeBottom: number) {
  const rects = planHomeLayout(W, H, land, safeTop, safeBottom);
  expect(rects.map(r => r.name)).toEqual(ALL);
  for (const r of rects) {
    const b = bounds(r);
    expect(r.w, r.name + ' width').toBeGreaterThan(0); expect(r.h, r.name + ' height').toBeGreaterThan(0);
    expect(b.left, r.name + ' left @' + W + 'x' + H).toBeGreaterThanOrEqual(-0.01);
    expect(b.right, r.name + ' right @' + W + 'x' + H).toBeLessThanOrEqual(W + 0.01);
    expect(b.top, r.name + ' top @' + W + 'x' + H).toBeGreaterThanOrEqual(safeTop - 0.01);
    expect(b.bottom, r.name + ' bottom @' + W + 'x' + H).toBeLessThanOrEqual(H - safeBottom + 0.01);
  }
  for (let i = 0; i < rects.length; i += 1) for (let j = i + 1; j < rects.length; j += 1) {
    if (overlaps(rects[i], rects[j])) throw new Error(rects[i].name + ' overlaps ' + rects[j].name + ' @' + W + 'x' + H + ' safe ' + safeTop + '/' + safeBottom + ' ' + JSON.stringify(rects));
  }
  const by = Object.fromEntries(rects.map(r => [r.name, r]));
  // The painted 64px hero strip ends at safeTop+74 (portrait) or +70 (landscape).
  expect(by.Title.y, 'Title clears atlas strip').toBeGreaterThanOrEqual(safeTop + (land ? 70 : 74));
  expect(by.Footer.y + by.Footer.h, 'Footer clears bottom inset').toBeLessThanOrEqual(H - safeBottom + 0.01);
  for (const name of MENU) expect(by[name].y + by[name].h, name + ' stays above Footer').toBeLessThanOrEqual(by.Footer.y + 0.01);
  return by;
}

describe('planHomeLayout adaptive geometry', () => {
  it.each([900, 900.5, 920, 960, 960.5, 1000, 1024, 1100, 1200, 1280, 1440, 1558.15, 1800, 2100, 2400])('fits every portrait Home control without overlap at logical height %s', (H) => {
    const by = expectPlan(720, H, false, 0, 0);
    expect(by.StartButton.y).toBeGreaterThanOrEqual(by.HeroLabel.y + by.HeroLabel.h);
    expect(by.EarlyUnlockButton.y).toBeGreaterThan(by.SettingsButton.y);
    expect(by.GrowthButton.y).toBe(by.AchievementsButton.y);
    expect(by.CodexButton.y).toBe(by.HowToButton.y);
    expect(by.ProfileButton.y).toBe(by.SettingsButton.y);
    expect((by.EarlyUnlockButton.x + by.EarlyUnlockButton.w / 2)).toBeCloseTo(360, 5);
  });
  it('keeps the reported tablet 768x1024 case inside 960.5 with a clear Footer gutter', () => {
    const by = expectPlan(720, 960.5, false, 0, 0);
    expect(by.EarlyUnlockButton.y + by.EarlyUnlockButton.h).toBeLessThanOrEqual(960.5 - 44 - 12);
    expect(by.SettingsButton.y + by.SettingsButton.h).toBeLessThanOrEqual(by.Footer.y - 10);
  });
  it.each([[0, 0], [20, 16], [47, 34], [72, 52]])('fits portrait safe-area insets %s/%s', (top, bottom) => { expectPlan(720, 1558.15, false, top, bottom); expectPlan(720, 1280, false, top, bottom); });
  it.each([[960, 0, 0], [1024, 0, 0], [1100, 0, 0], [1366, 0, 0], [1920, 24, 18]])('fits landscape grid at %sx720 with insets %s/%s', (W, top, bottom) => {
    const by = expectPlan(W, 720, true, top, bottom);
    for (let i = 0; i < 4; i += 1) expect(by[MENU[i]].y).toBe(by[MENU[0]].y);
    for (let i = 4; i < 7; i += 1) expect(by[MENU[i]].y).toBe(by[MENU[4]].y);
    expect(by[MENU[0]].x + by[MENU[0]].w).toBeLessThan(by[MENU[1]].x);
  });
});