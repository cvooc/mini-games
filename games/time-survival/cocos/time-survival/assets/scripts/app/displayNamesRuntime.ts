/**
 * Runtime loader for the display-names JSON resource (assets/resources/data/display-names.json).
 * GameHost injects the Cocos resource reader; this module stays free of 'cc' and DOM globals.
 * The embedded bundle generated into data/names.ts is always the startup/dev/offline fallback:
 * a missing, invalid or slow resource never blocks the app and never replaces a valid bundle
 * with broken data. Names are read through names.ts helpers, so a successful registration
 * is picked up by every later name lookup without further wiring.
 */
import { registerDisplayNames } from '../data/names';

export const DISPLAY_NAMES_RESOURCE_PATH = 'data/display-names';
export const DEFAULT_DISPLAY_NAMES_TIMEOUT_MS = 8000;

export type DisplayNamesLoadOutcome =
  | { readonly status: 'loaded' }
  | { readonly status: 'invalid'; readonly reason: string; readonly errors: readonly string[] }
  | { readonly status: 'failed'; readonly reason: string }
  | { readonly status: 'timeout'; readonly reason: string }
  | { readonly status: 'cancelled' };

export interface DisplayNamesOptions {
  /** Positive finite milliseconds before keeping the embedded bundle; defaults to 8000. */
  readonly timeoutMs?: number;
  /** Injectable one-shot timer for deterministic callers; returns its canceller. */
  readonly scheduleTimeout?: (callback: () => void, timeoutMs: number) => () => void;
}

export interface DisplayNamesPending {
  /** Always resolves; late resource results are ignored after timeout, cancel or settlement. */
  readonly result: Promise<DisplayNamesLoadOutcome>;
  cancel(): void;
}

function defaultTimeout(callback: () => void, timeoutMs: number): () => void {
  const id = setTimeout(callback, timeoutMs);
  return () => clearTimeout(id);
}

function reasonOf(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error) return error;
  return 'unknown display-names resource error';
}

/**
 * Starts reading the injected JSON resource and validates/registers it exactly once.
 * Failure modes keep the previously active bundle (embedded names at startup).
 */
export function startDisplayNamesLoad(loadJson: (resourcePath: string) => Promise<unknown>, options: DisplayNamesOptions = {}): DisplayNamesPending {
  const requestedTimeout = options.timeoutMs ?? DEFAULT_DISPLAY_NAMES_TIMEOUT_MS;
  const timeoutMs = typeof requestedTimeout === 'number' && Number.isFinite(requestedTimeout) && requestedTimeout > 0
    ? requestedTimeout : DEFAULT_DISPLAY_NAMES_TIMEOUT_MS;
  const schedule = options.scheduleTimeout ?? defaultTimeout;
  let finish: (outcome: DisplayNamesLoadOutcome) => void = () => {};

  const result = new Promise<DisplayNamesLoadOutcome>((resolve) => {
    let settled = false;
    let cancelTimer: (() => void) | null = null;
    const settle = (outcome: DisplayNamesLoadOutcome): void => {
      if (settled) return;
      settled = true;
      const stopTimer = cancelTimer;
      cancelTimer = null;
      if (stopTimer) { try { stopTimer(); } catch (_e) { /* timeout cleanup must not break teardown */ } }
      resolve(outcome);
    };
    finish = settle;

    try {
      const stop = schedule(() => settle({ status: 'timeout', reason: 'display-names resource timed out after ' + timeoutMs + 'ms' }), timeoutMs);
      if (settled) { if (typeof stop === 'function') stop(); } else { cancelTimer = stop; }
    } catch (error) {
      settle({ status: 'failed', reason: 'display-names timeout setup failed: ' + reasonOf(error) });
      return;
    }

    // Microtasks turn synchronous adapter throws into rejections and attach the handler immediately.
    const read = Promise.resolve().then(() => loadJson(DISPLAY_NAMES_RESOURCE_PATH));
    void read.then(
      (json) => {
        if (settled) return;
        try {
          const validated = registerDisplayNames(json);
          if (validated.ok) settle({ status: 'loaded' });
          else settle({ status: 'invalid', reason: validated.errors.join('; '), errors: validated.errors });
        } catch (error) {
          settle({ status: 'invalid', reason: reasonOf(error), errors: [reasonOf(error)] });
        }
      },
      (error: unknown) => { if (!settled) settle({ status: 'failed', reason: reasonOf(error) }); },
    );
  });

  return { result, cancel(): void { finish({ status: 'cancelled' }); } };
}
