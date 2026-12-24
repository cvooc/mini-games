/** Responsive logical viewport shared by CanvasApp and the pure Canvas2D pages. */
export interface InsetsPx { top: number; right: number; bottom: number; left: number; }
export interface ViewportFrame {
  cssWidth: number; cssHeight: number; dpr: number;
  width: number; height: number;
  /** CSS pixel -> logical unit scale. */
  scale: number;
  /** CSS pixel offset of the logical stage inside the canvas. */
  offsetX: number; offsetY: number;
  safeTop: number; safeBottom: number;
  /** True when the physical viewport is too wide for a comfortable portrait page. */
  presented: boolean;
}
export const BASE_WIDTH = 720;
export const BASE_HEIGHT = 1280;
const EMPTY: InsetsPx = { top: 0, right: 0, bottom: 0, left: 0 };
function finite(v: number, fallback: number): number { return Number.isFinite(v) && v > 0 ? v : fallback; }
/**
 * Portrait screens use their real aspect ratio: logical width stays 720 (stable touch/density),
 * logical height follows the viewport (960..1900 logical; e.g. 1280/1558/1600 on common phones). Landscape or nearly
 * square windows present a centred portrait stage instead of stretching or cropping the HUD.
 */
export function computeViewport(cssW: number, cssH: number, insets: InsetsPx = EMPTY, dpr = 1): ViewportFrame {
  const w = finite(cssW, BASE_WIDTH), h = finite(cssH, BASE_HEIGHT);
  const pixelRatio = Number.isFinite(dpr) && dpr >= 1 ? dpr : 1;
  const aspect = w / h;
  // Tall portrait screens stretch logically (never cropped). Tablets/near-square windows use a centred 720x1280 stage.
  const portrait = aspect <= 0.75;
  if (portrait) {
    const scale = w / BASE_WIDTH;
    const height = Math.max(960, Math.min(1900, h / scale));
    const top = Number.isFinite(insets.top) && insets.top > 0 ? insets.top : 0;
    const bottom = Number.isFinite(insets.bottom) && insets.bottom > 0 ? insets.bottom : 0;
    const safeTop = Math.max(24, Math.min(180, Math.round(top / scale) + 12));
    const safeBottom = Math.max(16, Math.min(120, Math.round(bottom / scale) + 12));
    return { cssWidth: w, cssHeight: h, dpr: pixelRatio, width: BASE_WIDTH, height: Math.round(height), scale, offsetX: 0, offsetY: 0, safeTop, safeBottom, presented: false };
  }
  const scale = Math.min(w / BASE_WIDTH, h / BASE_HEIGHT);
  const offsetX = (w - BASE_WIDTH * scale) / 2;
  const offsetY = (h - BASE_HEIGHT * scale) / 2;
  const top = Number.isFinite(insets.top) && insets.top > 0 ? insets.top : 0;
  const bottom = Number.isFinite(insets.bottom) && insets.bottom > 0 ? insets.bottom : 0;
  return {
    cssWidth: w, cssHeight: h, dpr: pixelRatio, width: BASE_WIDTH, height: BASE_HEIGHT, scale, offsetX, offsetY,
    safeTop: Math.max(24, Math.round(top / scale) + 12), safeBottom: Math.max(16, Math.round(bottom / scale) + 12), presented: true,
  };
}
export const DEFAULT_VIEWPORT: ViewportFrame = computeViewport(BASE_WIDTH, BASE_HEIGHT, EMPTY, 1);
let active: ViewportFrame = DEFAULT_VIEWPORT;
export function setViewport(frame: ViewportFrame): void { active = frame; }
export function resetViewport(): void { active = DEFAULT_VIEWPORT; }
export function getViewport(): ViewportFrame { return active; }
