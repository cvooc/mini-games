/**
 * Host-only graphics bootstrap: waits for the Cocos resource adapters, validates the
 * compact atlas pair and settles exactly once (ready, fallback, or cancelled).
 * No 'cc' or DOM globals are touched here; GameHost injects the resource readers.
 */
import { parseAtlasIndex, validateAtlasTexture, type AtlasIndex } from '../graphics/atlas';

export const DEFAULT_HOST_GRAPHICS_TIMEOUT_MS = 8000;

/** Raw parsed index for CanvasApp's GraphicsSystem, plus the loaded native image. */
export interface HostGraphicsPayload {
  readonly index: unknown;
  readonly image: HTMLImageElement;
}

/** Resource adapters injected by GameHost; both may reject or never call back. */
export interface HostGraphicsSource {
  loadIndex(): Promise<unknown>;
  loadImage(): Promise<unknown>;
}

export type HostGraphicsOutcome =
  | { readonly status: 'ready'; readonly graphics: HostGraphicsPayload }
  | { readonly status: 'fallback'; readonly reason: string }
  | { readonly status: 'cancelled' };

export interface HostGraphicsOptions {
  /** Positive finite milliseconds before falling back; defaults to 8000. */
  readonly timeoutMs?: number;
  /** Injectable one-shot timer for deterministic callers; returns its canceller. */
  readonly scheduleTimeout?: (callback: () => void, timeoutMs: number) => () => void;
}

export interface HostGraphicsPending {
  /** Always resolves; late resource results are ignored after timeout or cancel. */
  readonly result: Promise<HostGraphicsOutcome>;
  cancel(): void;
}

function defaultTimeout(callback: () => void, timeoutMs: number): () => void {
  const id = setTimeout(callback, timeoutMs);
  return () => clearTimeout(id);
}

function reasonOf(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error) return error;
  return 'unknown resource load error';
}

/** Strictly checks that the resource loader supplied a decoded DOM image matching the index. */
export function validateHostGraphics(rawIndex: unknown, rawImage: unknown): HostGraphicsPayload {
  const parsed: AtlasIndex = parseAtlasIndex(rawIndex);
  if (!rawImage || typeof rawImage !== 'object') {
    throw new Error('graphics resource did not provide a decoded image');
  }
  if (typeof HTMLImageElement !== 'undefined' && !(rawImage instanceof HTMLImageElement)) {
    throw new Error('graphics resource image is not an HTMLImageElement');
  }
  const image = rawImage as HTMLImageElement;
  if (image.complete === false) throw new Error('graphics resource image is not fully decoded');
  if (image.naturalWidth !== parsed.width || image.naturalHeight !== parsed.height) {
    throw new Error('graphics resource image pixels are ' + String(image.naturalWidth) + 'x' + String(image.naturalHeight) + ', expected ' + parsed.width + 'x' + parsed.height);
  }
  validateAtlasTexture(image, parsed);
  return Object.freeze({ index: rawIndex, image });
}

/**
 * Starts both resource reads immediately and races them against the timeout.
 * Cancellation and late completions never reject; callers only need to inspect result.
 */
export function startHostGraphicsLoad(source: HostGraphicsSource, options: HostGraphicsOptions = {}): HostGraphicsPending {
  const requestedTimeout = options.timeoutMs ?? DEFAULT_HOST_GRAPHICS_TIMEOUT_MS;
  const timeoutMs = typeof requestedTimeout === 'number' && Number.isFinite(requestedTimeout) && requestedTimeout > 0
    ? requestedTimeout : DEFAULT_HOST_GRAPHICS_TIMEOUT_MS;
  const schedule = options.scheduleTimeout ?? defaultTimeout;
  let finish: (outcome: HostGraphicsOutcome) => void = () => {};

  const result = new Promise<HostGraphicsOutcome>((resolve) => {
    let settled = false;
    let cancelTimer: (() => void) | null = null;
    const settle = (outcome: HostGraphicsOutcome): void => {
      if (settled) return;
      settled = true;
      const stopTimer = cancelTimer;
      cancelTimer = null;
      if (stopTimer) stopTimer();
      resolve(outcome);
    };
    finish = settle;

    try {
      const stop = schedule(() => settle({ status: 'fallback', reason: 'graphics resources timed out after ' + timeoutMs + 'ms' }), timeoutMs);
      if (settled) { if (typeof stop === 'function') stop(); } else { cancelTimer = stop; }
    } catch (error) {
      settle({ status: 'fallback', reason: 'graphics timeout setup failed: ' + reasonOf(error) });
      return;
    }

    // Microtasks turn synchronous adapter throws into rejections and attach handlers to both reads.
    const indexRead = Promise.resolve().then(() => source.loadIndex());
    const imageRead = Promise.resolve().then(() => source.loadImage());
    void Promise.all([indexRead, imageRead]).then(
      ([rawIndex, rawImage]) => {
        if (settled) return;
        try { settle({ status: 'ready', graphics: validateHostGraphics(rawIndex, rawImage) }); }
        catch (error) { settle({ status: 'fallback', reason: reasonOf(error) }); }
      },
      (error: unknown) => { settle({ status: 'fallback', reason: reasonOf(error) }); },
    );
  });

  return { result, cancel(): void { finish({ status: 'cancelled' }); } };
}
