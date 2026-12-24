/** Extended viewport state for the native app. The pure contract lives in ../app/native-layout. */
import { computeNativeViewport as computeBase, type NativeViewport as BaseViewport, type SafeInsetsCss } from '../app/native-layout';

export interface NativeViewport extends BaseViewport { physicalWidth: number; physicalHeight: number; }

export function computeNativeViewport(cssWidth?: number, cssHeight?: number, dpr?: number, safe?: SafeInsetsCss): NativeViewport {
  const g = globalThis as any;
  const cw = cssWidth ?? g.innerWidth ?? 720;
  const ch = cssHeight ?? g.innerHeight ?? 1280;
  const dp = dpr ?? g.devicePixelRatio ?? 1;
  const vp = computeBase(cw, ch, dp, safe);
  return { ...vp, physicalWidth: Math.round(cw * dp), physicalHeight: Math.round(ch * dp) };
}
