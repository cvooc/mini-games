/** Platform-agnostic graphics contracts. Only the Canvas2D subset confirmed by docs/15/20/21 is declared here. */

export interface Vec2 { readonly x: number; readonly y: number }
export interface Rect { readonly x: number; readonly y: number; readonly w: number; readonly h: number }

/** Structural image handle (an injected Canvas/Image/offscreen surface). Never constructed by graphics code. */
export interface GfxImage { readonly width: number; readonly height: number }

/** Minimal Canvas2D target: paths, rects, text, drawImage, source-over and basic state only. */
export interface Ctx2D {
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  rotate(angle: number): void;
  scale(x: number, y: number): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number, anticlockwise?: boolean): void;
  rect(x: number, y: number, w: number, h: number): void;
  fill(): void;
  stroke(): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number, maxWidth?: number): void;
  strokeText(text: string, x: number, y: number, maxWidth?: number): void;
  drawImage(image: GfxImage, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number): void;
  fillStyle: string | object;
  strokeStyle: string | object;
  lineWidth: number;
  lineCap: string;
  lineJoin: string;
  globalAlpha: number;
  globalCompositeOperation: string;
  imageSmoothingEnabled: boolean;
  font: string;
  textAlign: string;
  textBaseline: string;
}

/** Offscreen surface used only for the explicitly budgeted cache and pixelfx frame bridge. */
export interface OffscreenSurface {
  width: number;
  height: number;
  getContext(type: '2d'): Ctx2D | null;
}
export type OffscreenFactory = (width: number, height: number) => OffscreenSurface | null;

export interface PixelImageData { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray }
/** Optional pixel bridge from docs/21 §5.2/§8.1 (createImageData/putImageData/getImageData). */
export interface PixelBridge {
  /** Offscreen image (16x16 scratch) whose context accepts putImageData and can be passed to drawImage. */
  readonly surface?: GfxImage;
  createImageData(width: number, height: number): PixelImageData;
  putImageData(image: PixelImageData, dx: number, dy: number): void;
  getImageData(sx: number, sy: number, sw: number, sh: number): PixelImageData;
}

export type AnchorKind = 'foot' | 'center' | 'top-left';
export type PaintLayer = 'ground' | 'decals' | 'shadows' | 'pickups' | 'enemies' | 'player' | 'projectiles' | 'fx' | 'telegraph' | 'ui';
export const LAYER_ORDER: readonly PaintLayer[] = ['ground', 'decals', 'shadows', 'pickups', 'enemies', 'player', 'projectiles', 'fx', 'telegraph', 'ui'];

/** Runtime presentation settings injected by the platform/UI layer; graphics never reads storage or settings itself. */
export interface StageSettings {
  /** UI10 screen-shake toggle; false forces shake amplitude to 0 while all other feedback stays. */
  screenShake?: boolean;
  /** UI10 damage-number toggle; false draws no numbers at all. */
  damageNumbers?: boolean;
  /** Reduced motion / low-end: drops afterimages, half dust and optional silhouette bridge in docs/20/21 order. */
  reducedMotion?: boolean;
  lowEnd?: boolean;
}

export type GraphicsErrorCode = 'CONFIG_ERROR' | 'ATLAS_INVALID' | 'TEXTURE_MISMATCH' | 'MISSING_SPRITE';
export class GraphicsError extends Error {
  readonly code: GraphicsErrorCode;
  constructor(code: GraphicsErrorCode, message: string) {
    super(code + ': ' + message);
    this.name = 'GraphicsError';
    this.code = code;
  }
}

export function clamp(v: number, lo: number, hi: number): number { return v < lo ? lo : v > hi ? hi : v; }
export function clamp01(v: number): number { return clamp(v, 0, 1); }
export function lerp(a: number, b: number, t: number): number { return a + (b - a) * t; }
export function roundPx(v: number): number { return Math.round(v); }
