/** Shared mobile-only E2E contract helpers: phone portrait profiles and screen-space predicates. */
import { expect, type TestInfo } from '@playwright/test';
import type { Geometry, NativeRegion } from './native';

export interface PhoneProfile { name: string; width: number; height: number; dpr: number }
export const PHONE_PROFILES: Readonly<Record<string, PhoneProfile>> = {
  'mobile-360x740-dpr2': { name: 'mobile-360x740-dpr2', width: 360, height: 740, dpr: 2 },
  'mobile-390x844-dpr3': { name: 'mobile-390x844-dpr3', width: 390, height: 844, dpr: 3 },
  'mobile-430x932-dpr3': { name: 'mobile-430x932-dpr3', width: 430, height: 932, dpr: 3 },
};

export function phoneProfile(testInfo: TestInfo): PhoneProfile {
  const profile = PHONE_PROFILES[testInfo.project.name];
  expect(profile, 'E2E 只允许已登记的竖屏手机项目，实际=' + testInfo.project.name).toBeTruthy();
  const use = testInfo.project.use as any;
  expect(use.hasTouch, profile.name + ' 必须启用 hasTouch').toBe(true);
  expect(use.isMobile, profile.name + ' 必须启用 isMobile').toBe(true);
  expect(use.viewport, profile.name + ' 项目视口').toEqual({ width: profile.width, height: profile.height });
  expect(use.deviceScaleFactor, profile.name + ' 项目 DPR').toBe(profile.dpr);
  return profile;
}

export function expectedLogical(cssWidth: number, cssHeight: number): { width: number; height: number; portrait: boolean } {
  const roundPx = (v: number): number => Math.round(v * 1000) / 1000;
  const portrait = cssWidth <= cssHeight;
  return portrait
    ? { width: 720, height: roundPx(Math.min(2400, Math.max(900, 720 * cssHeight / cssWidth))), portrait: true }
    : { width: roundPx(Math.min(3600, Math.max(960, 720 * cssWidth / cssHeight))), height: 720, portrait: false };
}

/** Native hit regions must lie inside the live logical viewport and map onto the real canvas box. */
export function assertRegionsInDesign(regions: NativeRegion[], geo: Geometry): void {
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
