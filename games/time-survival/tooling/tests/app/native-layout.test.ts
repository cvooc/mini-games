/** Pure responsive viewport and layout contracts for the native front end. */
import { describe, expect, it } from 'vitest';
import {
  MAX_CONTENT_WIDTH,
  anchorRect,
  clamp,
  cocosToRect,
  computeGridLayout,
  computeNativeViewport,
  computePageLayout,
  computeStackLayout,
  insetRect,
  rectToCocosCenter,
  responsiveColumns,
  roundPx,
} from '../../../cocos/time-survival/assets/scripts/app/native-layout';

const near = (actual: number, expected: number, precision = 2) => expect(actual).toBeCloseTo(expected, precision);

describe('computeNativeViewport - fills real aspect without letterboxing', () => {
  it('keeps width 720 and grows height on tall and baseline phones', () => {
    const cases: Array<[number, number, number]> = [
      [360, 640, 1280],
      [390, 844, 1558.153846],
      [412, 915, 1599.029126],
      [360, 800, 1600],
      [360, 740, 1480],
    ];
    for (const [w, h, logicalH] of cases) {
      const vp = computeNativeViewport(w, h, 2);
      expect(vp.width).toBe(720);
      expect(vp.height).toBeCloseTo(logicalH, 3);
      expect(vp.portrait).toBe(true);
      expect(vp.landscape).toBe(false);
      expect(vp.designWidth).toBe(720);
      expect(vp.designHeight).toBe(vp.height);
      expect(vp.scale).toBeCloseTo(720 / w, 3);
      expect(vp.dpr).toBe(2);
      expect(vp.cssWidth).toBe(w);
      expect(vp.cssHeight).toBe(h);
    }
  });

  it('uses the 9:16 boundary exactly', () => {
    const vp = computeNativeViewport(360, 640);
    expect(vp.width).toBe(720);
    expect(vp.height).toBe(1280);
    expect(vp.scale).toBe(2);
  });

  it('holds width 720 on the 4:3 portrait tablet and caps extreme tall phones', () => {
    const tablet = computeNativeViewport(768, 1024);
    expect(tablet.width).toBe(720);
    expect(tablet.height).toBe(960);
    expect(tablet.portrait).toBe(true);
    expect(tablet.landscape).toBe(false);
    expect(tablet.scale).toBeCloseTo(720 / 768, 4);
    const widePhone = computeNativeViewport(430, 932);
    expect(widePhone.width).toBe(720);
    expect(widePhone.height).toBeCloseTo(1560.558, 3);
    const capped = computeNativeViewport(100, 1000);
    expect(capped.width).toBe(720);
    expect(capped.height).toBe(2400);
    const squat = computeNativeViewport(1000, 1001);
    expect(squat.height).toBe(900);
    expect(squat.portrait).toBe(true);
  });

  it('anchors landscape to height 720 and widens the stage to the real ratio', () => {
    const cases: Array<[number, number, number, number]> = [
      [844, 390, 1558.153846, 0.541667],
      [1024, 768, 960, 1.066667],
      [1366, 768, 1280.625, 1.066667],
      [1440, 900, 1152, 1.25],
    ];
    for (const [w, h, logicalW, scale] of cases) {
      const vp = computeNativeViewport(w, h, 2);
      expect(vp.width).toBeCloseTo(logicalW, 3);
      expect(vp.height).toBe(720);
      expect(vp.portrait).toBe(false);
      expect(vp.landscape).toBe(true);
      expect(vp.scale).toBeCloseTo(scale, 3);
      near(vp.width / w, vp.height / h, 2);
    }
    const ultra = computeNativeViewport(4000, 500);
    expect(ultra.height).toBe(720);
    expect(ultra.width).toBe(3600);
    expect(ultra.landscape).toBe(true);
    expect(ultra.scale).toBeCloseTo(500 / 720, 3);
  });

  it('converts CSS safe insets with the live scale and clamps pathological input', () => {
    const vp = computeNativeViewport(390, 844, 3, { top: 47, bottom: 34 });
    near(vp.safeTop, 47 * 720 / 390);
    near(vp.safeBottom, 34 * 720 / 390);
    const extreme = computeNativeViewport(390, 844, 3, { top: 5000, bottom: -20 });
    expect(extreme.safeTop).toBeLessThanOrEqual(extreme.height * 0.22 + 0.001);
    expect(extreme.safeBottom).toBe(0);
    const bad = computeNativeViewport(0, Number.NaN, -1);
    expect(bad.width).toBe(720);
    expect(bad.height).toBe(1280);
    expect(bad.dpr).toBe(1);
    const tiny = computeNativeViewport(10000, 1);
    expect(tiny.width).toBeLessThanOrEqual(4096);
    expect(Number.isFinite(tiny.height)).toBe(true);
  });
});

describe('computePageLayout - safe anchored, non-overlapping regions', () => {
  const screens: Array<[string, number, number, { top?: number; bottom?: number }]> = [
    ['360x640 baseline', 360, 640, {}],
    ['390x844 notch', 390, 844, { top: 47, bottom: 34 }],
    ['412x915 tall', 412, 915, { top: 40, bottom: 24 }],
    ['360x800 tall', 360, 800, { top: 80, bottom: 40 }],
    ['768x1024 tablet', 768, 1024, { top: 24, bottom: 20 }],
    ['1366x768 landscape', 1366, 768, {}],
    ['844x390 landscape', 844, 390, {}],
  ];

  it('anchors header at safeTop and footer at bottom safe area with no overlap', () => {
    for (const [label, w, h, safe] of screens) {
      const vp = computeNativeViewport(w, h, 2, safe);
      const page = computePageLayout(vp);
      expect(page.safeTop, label).toBe(vp.safeTop);
      expect(page.safeBottom, label).toBe(vp.safeBottom);
      expect(page.header.y, label).toBeGreaterThanOrEqual(vp.safeTop);
      const footerBottom = page.footer.y + page.footer.height;
      expect(footerBottom, label).toBeLessThanOrEqual(vp.height - vp.safeBottom + 1e-6);
      expect(page.header.height, label).toBeGreaterThanOrEqual(92);
      expect(page.footer.height, label).toBeGreaterThanOrEqual(96);
      expect(page.body.height, label).toBeGreaterThan(250);
      expect(page.gap, label).toBeGreaterThanOrEqual(10);
      expect(page.header.y + page.header.height + page.gap, label).toBeLessThanOrEqual(page.body.y + 1e-6);
      expect(page.body.y + page.body.height + page.gap, label).toBeLessThanOrEqual(page.footer.y + 1e-6);
      for (const region of [page.header, page.body, page.footer]) {
        expect(region.x, label).toBeGreaterThanOrEqual(0);
        expect(region.y, label).toBeGreaterThanOrEqual(0);
        expect(region.x + region.width, label).toBeLessThanOrEqual(vp.width + 1e-6);
        expect(region.y + region.height, label).toBeLessThanOrEqual(vp.height + 1e-6);
        expect(region.width, label).toBeGreaterThan(0);
        expect(region.height, label).toBeGreaterThan(0);
      }
      expect(page.body.width, label).toBe(page.header.width);
      expect(page.footer.width, label).toBe(page.header.width);
    }
  });

  it('grows the body on taller phones and respects enlarged logical safe top', () => {
    const short = computePageLayout(computeNativeViewport(360, 640));
    const tall = computePageLayout(computeNativeViewport(390, 844));
    const veryTall = computePageLayout(computeNativeViewport(360, 800));
    expect(tall.body.height).toBeGreaterThan(short.body.height + 250);
    expect(veryTall.body.height).toBeGreaterThan(tall.body.height);
    const safe = computePageLayout(computeNativeViewport(360, 640), { top: 80, bottom: 40 });
    expect(safe.safeTop).toBe(80);
    expect(safe.safeBottom).toBe(40);
    expect(safe.header.y).toBeGreaterThanOrEqual(80);
    expect(safe.footer.y + safe.footer.height).toBeLessThanOrEqual(1280 - 40);
    expect(safe.body.height).toBeGreaterThan(350);
  });

  it('limits content width and centers it on wide viewports', () => {
    const vp = computeNativeViewport(2560, 1080);
    const page = computePageLayout(vp);
    expect(page.content.width).toBe(MAX_CONTENT_WIDTH);
    near(page.content.x, (vp.width - MAX_CONTENT_WIDTH) / 2);
    expect(page.header.x).toBe(page.content.x);
    expect(page.body.x).toBe(page.content.x);
    expect(page.footer.x).toBe(page.content.x);
    const tablet = computePageLayout(computeNativeViewport(768, 1024));
    expect(tablet.viewport.width).toBe(720);
    expect(tablet.viewport.height).toBe(960);
    expect(tablet.content.width).toBe(640);
  });

  it('maps top-left rectangles to and from Cocos center-origin coordinates', () => {
    const baseline = computeNativeViewport(360, 640);
    const rect = { x: 40, y: 16, width: 640, height: 230 };
    const p = rectToCocosCenter(rect, baseline);
    expect(p.x).toBe(0);
    expect(p.y).toBe(509);
    expect(cocosToRect(p.x, p.y, rect.width, rect.height, baseline)).toEqual(rect);
    const tall = computeNativeViewport(390, 844);
    const page = computePageLayout(tall, { top: 100, bottom: 60 });
    const center = rectToCocosCenter(page.header, tall);
    expect(center.y).toBeLessThanOrEqual(tall.height / 2);
    expect(center.y).toBeGreaterThanOrEqual(-tall.height / 2);
    const roundTrip = cocosToRect(center.x, center.y, page.header.width, page.header.height, tall);
    near(roundTrip.x, page.header.x);
    near(roundTrip.y, page.header.y);
  });
});

describe('grid and stack helpers keep cards and hit regions bounded', () => {
  it('chooses columns from real available width', () => {
    expect(responsiveColumns(640, { preferred: 3, minCardWidth: 150, gap: 16 })).toBe(3);
    expect(responsiveColumns(420, { preferred: 3, minCardWidth: 150, gap: 16 })).toBe(2);
    expect(responsiveColumns(240, { preferred: 3, minCardWidth: 150, gap: 16 })).toBe(1);
    expect(responsiveColumns(0, { preferred: 3 })).toBe(1);
  });

  it('builds a uniform within-bounds grid for every viewport', () => {
    for (const [w, h] of [[360, 640], [390, 844], [768, 1024], [1366, 768]] as Array<[number, number]>) {
      const page = computePageLayout(computeNativeViewport(w, h));
      const grid = computeGridLayout(6, page.body, { columns: 3, gap: 16, rowGap: 20 });
      expect(grid.cells).toHaveLength(6);
      expect(grid.columns).toBe(3);
      expect(grid.rows).toBe(2);
      expect(grid.contentWidth).toBeLessThanOrEqual(page.body.width + 1e-6);
      expect(grid.contentHeight).toBeLessThanOrEqual(page.body.height + 1e-6);
      expect(grid.content.x).toBeGreaterThanOrEqual(page.body.x - 1e-6);
      expect(grid.content.y).toBeGreaterThanOrEqual(page.body.y - 1e-6);
      for (const c of grid.cells) {
        expect(c.width).toBeGreaterThan(48);
        expect(c.height).toBeGreaterThan(48);
        expect(c.x).toBeGreaterThanOrEqual(page.body.x - 1e-6);
        expect(c.y).toBeGreaterThanOrEqual(page.body.y - 1e-6);
        expect(c.x + c.width).toBeLessThanOrEqual(page.body.x + page.body.width + 1e-6);
        expect(c.y + c.height).toBeLessThanOrEqual(page.body.y + page.body.height + 1e-6);
      }
      for (let i = 0; i < grid.cells.length; i += 1) {
        for (let j = i + 1; j < grid.cells.length; j += 1) {
          const a = grid.cells[i];
          const b = grid.cells[j];
          const overlap = a.x < b.x + b.width - 1e-6 && b.x < a.x + a.width - 1e-6 && a.y < b.y + b.height - 1e-6 && b.y < a.y + a.height - 1e-6;
          expect(overlap).toBe(false);
        }
      }
    }
  });

  it('centers width-capped cards and handles empty counts', () => {
    const bounds = { x: 40, y: 200, width: 640, height: 500 };
    const grid = computeGridLayout(4, bounds, { columns: 2, gap: 16, rowGap: 12, maxCardWidth: 240, maxCardHeight: 180 });
    expect(grid.cellWidth).toBe(240);
    expect(grid.cellHeight).toBe(180);
    expect(grid.contentWidth).toBe(496);
    expect(grid.contentHeight).toBe(372);
    near(grid.content.x, 40 + (640 - 496) / 2);
    near(grid.content.y, 200 + (500 - 372) / 2);
    expect(computeGridLayout(0, bounds).cells).toEqual([]);
  });

  it('stacks variable-height bands and clamps anchors inside bounds', () => {
    const bounds = { x: 0, y: 0, width: 640, height: 420 };
    const rows = computeStackLayout(3, bounds, { gap: 16, padding: 10, maxItemSize: 100 });
    expect(rows).toHaveLength(3);
    expect(rows[0].height).toBe(100);
    expect(rows[0].width).toBe(620);
    expect(rows[1].y - (rows[0].y + rows[0].height)).toBeCloseTo(16);
    expect(rows[2].y + rows[2].height).toBeLessThanOrEqual(420);
    const anchored = anchorRect({ x: 10, y: 20, width: 200, height: 100 }, 500, 300, 'center', 'center', 8);
    expect(anchored).toEqual({ x: 18, y: 28, width: 184, height: 84 });
    expect(insetRect({ x: 0, y: 0, width: 100, height: 80 }, 60)).toEqual({ x: 50, y: 40, width: 0, height: 0 });
    expect(clamp(5, 0, 3)).toBe(3);
    expect(roundPx(1.23456)).toBe(1.235);
  });
});
