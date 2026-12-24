/** Recording Canvas2D-target double for pure graphics tests. */
import type { Ctx2D, GfxImage } from '../../../cocos/time-survival/assets/scripts/graphics/contract';

export interface DrawnImage { readonly image: GfxImage; readonly sx: number; readonly sy: number; readonly sw: number; readonly sh: number; readonly dx: number; readonly dy: number; readonly dw: number; readonly dh: number; readonly alpha: number; readonly composite: string; readonly smoothing: boolean; readonly transform: readonly number[] }
export interface DrawnText { readonly kind: 'fill' | 'stroke'; readonly text: string; readonly x: number; readonly y: number; readonly alpha: number; readonly font: string; readonly color: string | object }
export interface DrawnArc { readonly x: number; readonly y: number; readonly r: number; readonly start: number; readonly end: number; readonly counterclockwise: boolean }
export class FakeCtx implements Ctx2D {
  private _fill: string | object = '#000'; private _stroke: string | object = '#000'; private _smoothing = true; lineWidth = 1; lineCap = 'butt'; lineJoin = 'miter';
  globalAlpha = 1; globalCompositeOperation = 'source-over'; font = ''; textAlign = 'start'; textBaseline = 'alphabetic';
  readonly fillStyles: (string | object)[] = []; readonly strokeStyles: (string | object)[] = []; readonly smoothingSet: boolean[] = [];
  get fillStyle(): string | object { return this._fill; } set fillStyle(v: string | object) { this._fill = v; this.fillStyles.push(v); }
  get strokeStyle(): string | object { return this._stroke; } set strokeStyle(v: string | object) { this._stroke = v; this.strokeStyles.push(v); }
  get imageSmoothingEnabled(): boolean { return this._smoothing; } set imageSmoothingEnabled(v: boolean) { this._smoothing = v; this.smoothingSet.push(v); }
  readonly images: DrawnImage[] = []; readonly texts: DrawnText[] = []; readonly ops: string[] = [];
  readonly arcs: DrawnArc[] = [];
  private m: number[] = [1, 0, 0, 1, 0, 0];
  private readonly stack: { m: number[]; alpha: number; composite: string; fill: string | object; stroke: string | object; lw: number; font: string; align: string; baseline: string; smoothing: boolean }[] = [];
  private mul(a: number, b: number, c: number, d: number, e: number, f: number): void { const [A, B, C, D, E, F] = this.m as [number, number, number, number, number, number]; this.m = [A * a + C * b, B * a + D * b, A * c + C * d, B * c + D * d, A * e + C * f + E, B * e + D * f + F]; }
  save(): void { this.ops.push('save'); this.stack.push({ m: [...this.m], alpha: this.globalAlpha, composite: this.globalCompositeOperation, fill: this.fillStyle, stroke: this.strokeStyle, lw: this.lineWidth, font: this.font, align: this.textAlign, baseline: this.textBaseline, smoothing: this.imageSmoothingEnabled }); }
  restore(): void { const s = this.stack.pop(); if (!s) return; this.ops.push('restore'); this.m = s.m; this.globalAlpha = s.alpha; this.globalCompositeOperation = s.composite; this.fillStyle = s.fill; this.strokeStyle = s.stroke; this.lineWidth = s.lw; this.font = s.font; this.textAlign = s.align; this.textBaseline = s.baseline; this.imageSmoothingEnabled = s.smoothing; }
  translate(x: number, y: number): void { this.ops.push('translate:' + x + ',' + y); this.mul(1, 0, 0, 1, x, y); }
  rotate(a: number): void { this.ops.push('rotate:' + a); const c = Math.cos(a), s = Math.sin(a); this.mul(c, s, -s, c, 0, 0); }
  scale(x: number, y: number): void { this.ops.push('scale:' + x + ',' + y); this.mul(x, 0, 0, y, 0, 0); }
  beginPath(): void { this.ops.push('beginPath'); } closePath(): void { this.ops.push('closePath'); }
  moveTo(x: number, y: number): void { this.ops.push('moveTo:' + x + ',' + y); } lineTo(x: number, y: number): void { this.ops.push('lineTo:' + x + ',' + y); }
  arc(x: number, y: number, r: number, startAngle = 0, endAngle = Math.PI * 2, counterclockwise = false): void { this.ops.push('arc:' + Math.round(x) + ',' + Math.round(y) + ',' + Math.round(r)); this.arcs.push({ x, y, r, start: startAngle, end: endAngle, counterclockwise }); }
  rect(x: number, y: number, w: number, h: number): void { this.ops.push('rect:' + x + ',' + y + ',' + w + ',' + h); }
  fill(): void { this.ops.push('fill'); } stroke(): void { this.ops.push('stroke'); }
  fillRect(x: number, y: number, w: number, h: number): void { this.ops.push('fillRect:' + x + ',' + y + ',' + w + ',' + h); }
  strokeRect(x: number, y: number, w: number, h: number): void { this.ops.push('strokeRect'); }
  fillText(text: string, x: number, y: number): void { this.texts.push({ kind: 'fill', text, x, y, alpha: this.globalAlpha, font: this.font, color: this.fillStyle }); this.ops.push('fillText:' + text); }
  strokeText(text: string, x: number, y: number): void { this.texts.push({ kind: 'stroke', text, x, y, alpha: this.globalAlpha, font: this.font, color: this.strokeStyle }); this.ops.push('strokeText:' + text); }
  drawImage(image: GfxImage, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number): void {
    this.images.push({ image, sx, sy, sw, sh, dx, dy, dw, dh, alpha: this.globalAlpha, composite: this.globalCompositeOperation, smoothing: this.imageSmoothingEnabled, transform: [...this.m] });
    this.ops.push('drawImage');
  }
}
export const atlasImage = (width: number, height: number): GfxImage => ({ width, height });
