/** Pinned patch-gg/pixelfx modules (MIT) adapted to the docs/21 whitelist. Only the runtime closure is imported here. */
import { PIXELFX_IDS, getPixelFxModule, type PixelFxId } from './whitelist';
// @ts-expect-error pinned upstream runtime is plain ES module JavaScript without declarations
import * as rawCore from './vendor/pixelfx/core/index.js';
// @ts-expect-error vendored JavaScript module (pinned upstream)
import * as rawHitSpark from './vendor/pixelfx/fx/impacts/hit-spark.js';
// @ts-expect-error vendored JavaScript module (pinned upstream)
import * as rawBluntHit from './vendor/pixelfx/fx/impacts/blunt-hit.js';
// @ts-expect-error vendored JavaScript module (pinned upstream)
import * as rawBulletImpact from './vendor/pixelfx/fx/impacts/bullet-impact.js';
// @ts-expect-error vendored JavaScript module (pinned upstream)
import * as rawRicochet from './vendor/pixelfx/fx/impacts/ricochet.js';
// @ts-expect-error vendored JavaScript module (pinned upstream)
import * as rawCritHit from './vendor/pixelfx/fx/impacts/crit-hit.js';
// @ts-expect-error vendored JavaScript module (pinned upstream)
import * as rawGroundSlam from './vendor/pixelfx/fx/impacts/ground-slam.js';
// @ts-expect-error vendored JavaScript module (pinned upstream)
import * as rawZapHit from './vendor/pixelfx/fx/lightning/zap-hit.js';
// @ts-expect-error vendored JavaScript module (pinned upstream)
import * as rawPlasmaExplosion from './vendor/pixelfx/fx/explosions/plasma-explosion.js';
// @ts-expect-error vendored JavaScript module (pinned upstream)
import * as rawImplosion from './vendor/pixelfx/fx/explosions/implosion.js';
// @ts-expect-error vendored JavaScript module (pinned upstream)
import * as rawSmallExplosion from './vendor/pixelfx/fx/explosions/small-explosion.js';
// @ts-expect-error vendored JavaScript module (pinned upstream)
import * as rawPoof from './vendor/pixelfx/fx/spawn/poof.js';
// @ts-expect-error vendored JavaScript module (pinned upstream)
import * as rawCollectBurst from './vendor/pixelfx/fx/pickups/collect-burst.js';
// @ts-expect-error vendored JavaScript module (pinned upstream)
import * as rawFlamePillar from './vendor/pixelfx/fx/fire/flame-pillar.js';
// @ts-expect-error vendored JavaScript module (pinned upstream)
import * as rawSpiritFlame from './vendor/pixelfx/fx/fire/spirit-flame.js';
// @ts-expect-error vendored JavaScript module (pinned upstream)
import * as rawRipples from './vendor/pixelfx/fx/water/ripples.js';
// @ts-expect-error vendored JavaScript module (pinned upstream)
import * as rawRainSplash from './vendor/pixelfx/fx/water/rain-splash.js';
// @ts-expect-error vendored JavaScript module (pinned upstream)
import * as rawDrip from './vendor/pixelfx/fx/water/drip.js';

export interface UpstreamRawMeta {
  readonly name?: string; readonly size?: readonly number[]; readonly origin?: readonly number[];
  readonly duration?: number; readonly loop?: boolean; readonly fps?: number; readonly options?: Readonly<Record<string, unknown>>;
}
export interface UpstreamEffectImpl { update?(dt: number, options: Readonly<Record<string, unknown>>): void; draw?(p: unknown, t: number, options: Readonly<Record<string, unknown>>): void; drawBack?(p: unknown, t: number, options: Readonly<Record<string, unknown>>): void }
export interface UpstreamFxModule { readonly meta: UpstreamRawMeta; readonly create?: (options: Readonly<Record<string, unknown>>) => UpstreamEffectImpl }
export interface UpstreamFrame { readonly w: number; readonly h: number; readonly ox: number; readonly oy: number; readonly color: Uint32Array; readonly light: Uint32Array }
export interface UpstreamEffect {
  readonly meta: UpstreamRawMeta; readonly options: Readonly<Record<string, unknown>>; readonly t: number;
  update(dt: number): void; draw(frame: UpstreamFrame, layer?: 'back' | 'front'): void; stop(): void; done(): boolean;
}
export interface UpstreamCoreApi {
  createFrame(width: number, height: number): UpstreamFrame;
  clearFrame(frame: UpstreamFrame): UpstreamFrame;
  createFx(module: UpstreamFxModule, options?: Readonly<Record<string, unknown>>): UpstreamEffect;
  composite(frame: UpstreamFrame, out: Uint8ClampedArray, background: null, lightK?: number): Uint8ClampedArray;
}
export const UPSTREAM_CORE: UpstreamCoreApi = rawCore as unknown as UpstreamCoreApi;

export interface UpstreamFxMeta {
  readonly id: PixelFxId; readonly name: string; readonly width: number; readonly height: number;
  readonly originX: number; readonly originY: number; readonly durationSeconds: number; readonly durationTicks: number;
  readonly loop: boolean; readonly fps: number; readonly large: boolean; readonly memoryBytes: number;
}
function ownText(value: unknown, fallback: string): string { return typeof value === 'string' && value.length > 0 ? value : fallback; }
function finiteNumber(value: unknown, fallback: number): number { return typeof value === 'number' && Number.isFinite(value) ? value : fallback; }
function parseMeta(id: PixelFxId, raw: UpstreamFxModule): UpstreamFxMeta {
  const m = raw.meta ?? {};
  const width = m.size?.[0]; const height = m.size?.[1]; const ox = m.origin?.[0]; const oy = m.origin?.[1];
  if (!Number.isInteger(width) || !Number.isInteger(height) || (width as number) <= 0 || (height as number) <= 0) throw new RangeError('upstream pixelfx ' + id + ' has invalid size');
  if (!Number.isInteger(ox) || !Number.isInteger(oy) || (ox as number) < 0 || (oy as number) < 0 || (ox as number) > (width as number) || (oy as number) > (height as number)) throw new RangeError('upstream pixelfx ' + id + ' has invalid origin');
  const durationSeconds = finiteNumber(m.duration, 0);
  if (durationSeconds <= 0) throw new RangeError('upstream pixelfx ' + id + ' has invalid duration');
  const w = width as number; const h = height as number;
  return Object.freeze({
    id, name: ownText(m.name, id), width: w, height: h, originX: ox as number, originY: oy as number,
    durationSeconds, durationTicks: Math.ceil(durationSeconds * 60 - 1e-9), loop: m.loop === true,
    fps: finiteNumber(m.fps, 30), large: getPixelFxModule(id).large, memoryBytes: w * h * 8,
  });
}
const RAW_BY_ID = {
  'impacts/hit-spark': rawHitSpark, 'impacts/blunt-hit': rawBluntHit, 'impacts/bullet-impact': rawBulletImpact,
  'impacts/ricochet': rawRicochet, 'impacts/crit-hit': rawCritHit, 'impacts/ground-slam': rawGroundSlam,
  'lightning/zap-hit': rawZapHit, 'explosions/plasma-explosion': rawPlasmaExplosion, 'explosions/implosion': rawImplosion,
  'explosions/small-explosion': rawSmallExplosion, 'spawn/poof': rawPoof, 'pickups/collect-burst': rawCollectBurst,
  'fire/flame-pillar': rawFlamePillar, 'fire/spirit-flame': rawSpiritFlame, 'water/ripples': rawRipples,
  'water/rain-splash': rawRainSplash, 'water/drip': rawDrip,
} as unknown as Readonly<Record<PixelFxId, UpstreamFxModule>>;
const MODULE_BY_ID: ReadonlyMap<PixelFxId, UpstreamFxModule> = new Map(PIXELFX_IDS.map((id) => [id, RAW_BY_ID[id]]));

/** Metadata derived from the actual pinned modules; no whitelist IDs or numbers duplicated in the adapter. */
export const UPSTREAM_FX_METAS: readonly UpstreamFxMeta[] = Object.freeze(PIXELFX_IDS.map((id) => parseMeta(id, RAW_BY_ID[id])));
const META_BY_ID: ReadonlyMap<PixelFxId, UpstreamFxMeta> = new Map(UPSTREAM_FX_METAS.map((m) => [m.id, m]));
export function getUpstreamFxModule(id: PixelFxId): UpstreamFxModule {
  const module = MODULE_BY_ID.get(id);
  if (!module) throw new RangeError('pixelfx id is not in the pinned whitelist: ' + id);
  return module;
}
export function getUpstreamFxMeta(id: PixelFxId): UpstreamFxMeta {
  const meta = META_BY_ID.get(id);
  if (!meta) throw new RangeError('pixelfx id is not in the pinned whitelist: ' + id);
  return meta;
}
export const UPSTREAM_FX_MAX_WIDTH = Math.max(...UPSTREAM_FX_METAS.map((m) => m.width));
export const UPSTREAM_FX_MAX_HEIGHT = Math.max(...UPSTREAM_FX_METAS.map((m) => m.height));
/** Shared RGBA ImageData scratch for the largest whitelisted frame (300x256x4 = 307,200 B, inside the 1 MiB scratch budget). Height is driven by flame-pillar (184x256). */
export const UPSTREAM_FX_SCRATCH_BYTES = UPSTREAM_FX_MAX_WIDTH * UPSTREAM_FX_MAX_HEIGHT * 4;
export const UPSTREAM_FX_TOTAL_FRAME_BYTES = UPSTREAM_FX_METAS.reduce((n, m) => n + m.memoryBytes, 0);
export const UPSTREAM_FX_WORST_EIGHT_BYTES = UPSTREAM_FX_METAS.map((m) => m.memoryBytes).sort((a, b) => b - a).slice(0, 8).reduce((n, b) => n + b, 0);
