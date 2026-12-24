/** Host PixelBridge adapter for docs/21 §5.2/§8.1. Creates one offscreen 2D canvas large enough for the largest
 * whitelisted upstream pixelfx frame (300x256) and exposes only the three documented ImageData methods.
 * Pure structural types: no DOM lib dependency, no module-level document access. Hosts without a DOM
 * canvas get null and keep the explicit recipes fallback. No rules, RNG, or asset layout live here. */
import type { GfxImage, PixelBridge, PixelImageData } from '../contract';
import { UPSTREAM_FX_MAX_HEIGHT, UPSTREAM_FX_MAX_WIDTH } from './upstream';

/** Structural 2D context surface needed by the bridge. */
export interface Host2DContext {
  createImageData(width: number, height: number): PixelImageData;
  putImageData(image: PixelImageData, dx: number, dy: number): void;
  getImageData(sx: number, sy: number, sw: number, sh: number): PixelImageData;
}
export interface HostCanvas {
  width: number;
  height: number;
  getContext(type: '2d', options?: { willReadFrequently?: boolean }): Host2DContext | null;
}
/** Minimal document surface: only createElement('canvas') is read. */
export interface HostCanvasDocument { createElement(tagName: string): unknown; }

export interface HostPixelBridge extends PixelBridge {
  readonly surface: GfxImage & HostCanvas;
}

function isContext(value: unknown): value is Host2DContext {
  if (!value || typeof value !== 'object') return false;
  const c = value as Partial<Host2DContext>;
  return typeof c.createImageData === 'function' && typeof c.putImageData === 'function' && typeof c.getImageData === 'function';
}

/** Build the offscreen bridge from an injected document-like host. Never throws; returns null for absent/unsupported hosts. */
export function createHostPixelBridge(doc: HostCanvasDocument | null | undefined): HostPixelBridge | null {
  if (!doc || typeof doc.createElement !== 'function') return null;
  try {
    const raw = doc.createElement('canvas') as Partial<HostCanvas> | null;
    if (!raw || typeof raw.getContext !== 'function') return null;
    raw.width = UPSTREAM_FX_MAX_WIDTH;
    raw.height = UPSTREAM_FX_MAX_HEIGHT;
    const canvas = raw as HostCanvas;
    let ctx: Host2DContext | null = null;
    try { ctx = canvas.getContext('2d', { willReadFrequently: true }); } catch { ctx = canvas.getContext('2d'); }
    if (!isContext(ctx)) return null;
    const context = ctx;
    const bridge: HostPixelBridge = {
      surface: canvas as GfxImage & HostCanvas,
      createImageData: (width, height) => context.createImageData(width, height),
      putImageData: (image, dx, dy) => context.putImageData(image, dx, dy),
      getImageData: (sx, sy, sw, sh) => context.getImageData(sx, sy, sw, sh),
    };
    return bridge;
  } catch { return null; }
}

/** Read a document-like host from a global scope (browser/Cocos web preview). Absent on mini-game workers/native. */
export function hostDocumentFrom(scope: unknown): HostCanvasDocument | null {
  if (!scope || typeof scope !== 'object') return null;
  const s = scope as { document?: unknown };
  const doc = s.document;
  if (!doc || typeof doc !== 'object') return null;
  return typeof (doc as HostCanvasDocument).createElement === 'function' ? (doc as HostCanvasDocument) : null;
}
/** Convenience for hosts: reads only globalThis.document and never imports platform globals in graphics modules. */
export function hostPixelBridgeFromGlobal(scope: unknown = globalThis): HostPixelBridge | null {
  return createHostPixelBridge(hostDocumentFrom(scope));
}
