/** Read the real CSS viewport and safe-area-inset environment for NativeApp.
 * No engine or DOM globals are captured at import time; the host environment is
 * injected explicitly so native shells and tests can provide real insets. */
import type { NativeViewport, SafeInsetsCss } from './native-layout';

const ZERO_INSETS: Required<SafeInsetsCss> = { top: 0, bottom: 0, left: 0, right: 0 };
function nonNegative(value: unknown): number {
  const n = typeof value === 'number' ? value : Number.parseFloat(String(value ?? '0'));
  return Number.isFinite(n) && n > 0 ? n : 0;
}
function normalizeInsets(input: Partial<SafeInsetsCss> | null | undefined): Required<SafeInsetsCss> {
  return { top: nonNegative(input?.top), bottom: nonNegative(input?.bottom), left: nonNegative(input?.left), right: nonNegative(input?.right) };
}
function positiveDimension(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export interface SafeAreaEnvironment {
  innerWidth?: number; innerHeight?: number; devicePixelRatio?: number;
  document?: any; getComputedStyle?: (el: any) => any;
  __TIME_SURVIVAL_SAFE_AREA__?: Partial<SafeInsetsCss> | null;
}

export interface NativeViewportEnvironmentInput { width: number; height: number; dpr: number; safe: Required<SafeInsetsCss>; }

/** CSS env() values are CSS pixels, never logical pixels. A hidden zero-size
 * probe is the portable web way to resolve env(safe-area-inset-*); it is
 * removed immediately and does not intercept touches or enter layout flow.
 * A native wrapper can supply raw CSS-pixel insets through the explicit
 * __TIME_SURVIVAL_SAFE_AREA__ bridge. */
export function readSafeAreaInsets(env: SafeAreaEnvironment | any = globalThis): Required<SafeInsetsCss> {
  if (!env) return { ...ZERO_INSETS };
  if (Object.prototype.hasOwnProperty.call(env, '__TIME_SURVIVAL_SAFE_AREA__')) {
    return normalizeInsets(env.__TIME_SURVIVAL_SAFE_AREA__);
  }
  const doc = env.document; let probe: any = null; let parent: any = null;
  try {
    if (typeof env.getComputedStyle === 'function' && doc && doc.documentElement && typeof doc.createElement === 'function') {
      probe = doc.createElement('div'); parent = doc.body ?? doc.documentElement;
      if (probe && probe.style && typeof parent?.appendChild === 'function') {
        probe.style.cssText = 'position:fixed;left:-1px;top:-1px;width:0;height:0;visibility:hidden;pointer-events:none;box-sizing:content-box;padding-top:env(safe-area-inset-top,0px);padding-right:env(safe-area-inset-right,0px);padding-bottom:env(safe-area-inset-bottom,0px);padding-left:env(safe-area-inset-left,0px);';
        parent.appendChild(probe);
        const cs = env.getComputedStyle(probe);
        return normalizeInsets({ top: cs?.paddingTop, bottom: cs?.paddingBottom, left: cs?.paddingLeft, right: cs?.paddingRight });
      }
    }
  } catch (_e) { /* unsupported host -> no inset reservation */ }
  finally {
    try { if (probe && typeof probe.remove === 'function') probe.remove(); else if (probe && parent && typeof parent.removeChild === 'function') parent.removeChild(probe); } catch (_e) { /* already detached */ }
  }
  return { ...ZERO_INSETS };
}

/** Snapshot the host's CSS-pixel viewport and safe-area before converting to logical pixels. */
export function readNativeViewportEnvironment(env: SafeAreaEnvironment | any = globalThis): NativeViewportEnvironmentInput {
  const g = env ?? globalThis;
  const width = positiveDimension(g.innerWidth) ?? positiveDimension(g.document?.documentElement?.clientWidth) ?? 720;
  const height = positiveDimension(g.innerHeight) ?? positiveDimension(g.document?.documentElement?.clientHeight) ?? 1280;
  const rawDpr = positiveDimension(g.devicePixelRatio);
  return { width, height, dpr: rawDpr ?? 1, safe: readSafeAreaInsets(g) };
}

/** Convert the host snapshot through the engine-neutral logical viewport function. */
export function readNativeViewport<T extends NativeViewport>(compute: (w: number, h: number, dpr: number, safe: SafeInsetsCss) => T, env: SafeAreaEnvironment | any = globalThis): T {
  const input = readNativeViewportEnvironment(env);
  return compute(input.width, input.height, input.dpr, input.safe);
}
