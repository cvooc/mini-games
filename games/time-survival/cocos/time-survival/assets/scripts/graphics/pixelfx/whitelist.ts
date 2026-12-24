/** docs/21 §3 whitelist and upstream vendor policy. Pure data; no upstream code or image assets are bundled by this module. */

/** Upstream source of the 17 allowed procedural effects; commit is pinned in docs/21. */
export const PIXELFX_UPSTREAM = Object.freeze({
  repository: 'https://github.com/patch-gg/pixelfx',
  commit: '5294518ce7c72e48b6100a744596e0acf57f2826',
  license: 'MIT',
  copyright: 'Copyright 2026 Patch, Hugo Duprez',
});

export const PIXELFX_IDS = Object.freeze([
  'impacts/hit-spark', 'impacts/blunt-hit', 'impacts/bullet-impact', 'impacts/ricochet', 'impacts/crit-hit', 'impacts/ground-slam',
  'lightning/zap-hit', 'explosions/plasma-explosion', 'explosions/implosion', 'explosions/small-explosion',
  'spawn/poof', 'pickups/collect-burst', 'fire/flame-pillar', 'fire/spirit-flame',
  'water/ripples', 'water/rain-splash', 'water/drip',
] as const);
export type PixelFxId = (typeof PIXELFX_IDS)[number];

export interface PixelFxModule {
  readonly id: PixelFxId;
  readonly category: string;
  /** Large internal-frame class (>=256 KiB): at most 2 concurrently active. */
  readonly large: boolean;
  /** Estimated internal frame memory charged against the 4 MiB pixelfx sub-budget. */
  readonly memoryBytes: number;
  /** Default lifetime in visual ticks at 60 Hz for the procedural recipe. */
  readonly durationTicks: number;
  /** 0 = ambient/pickup (degraded first), 1 = hit/area. */
  readonly priority: 0 | 1;
}

export const PIXELFX_LARGE_BYTES = 576_000;
export const PIXELFX_NORMAL_BYTES = 32_768;
function mod(id: PixelFxId, large: boolean, durationTicks: number, priority: 0 | 1): PixelFxModule {
  return Object.freeze({ id, category: id.split('/')[0] ?? '', large, memoryBytes: large ? PIXELFX_LARGE_BYTES : PIXELFX_NORMAL_BYTES, durationTicks, priority });
}
/** Ordered whitelist table. Only these 17 ids may ever be submitted or rendered. */
export const PIXELFX_MODULES: readonly PixelFxModule[] = Object.freeze([
  mod('impacts/hit-spark', false, 9, 1),
  mod('impacts/blunt-hit', false, 11, 1),
  mod('impacts/bullet-impact', false, 9, 1),
  mod('impacts/ricochet', false, 10, 1),
  mod('impacts/crit-hit', false, 13, 1),
  mod('impacts/ground-slam', true, 16, 1),
  mod('lightning/zap-hit', false, 10, 1),
  mod('explosions/plasma-explosion', true, 18, 1),
  mod('explosions/implosion', true, 16, 1),
  mod('explosions/small-explosion', true, 14, 1),
  mod('spawn/poof', false, 12, 0),
  mod('pickups/collect-burst', false, 12, 0),
  mod('fire/flame-pillar', true, 24, 1),
  mod('fire/spirit-flame', false, 24, 0),
  mod('water/ripples', false, 18, 0),
  mod('water/rain-splash', false, 9, 0),
  mod('water/drip', false, 10, 0),
]);

const MODULE_BY_ID: ReadonlyMap<string, PixelFxModule> = new Map(PIXELFX_MODULES.map((m) => [m.id, m]));
export function isWhitelistedPixelFx(id: string): id is PixelFxId { return MODULE_BY_ID.has(id); }
export function getPixelFxModule(id: PixelFxId): PixelFxModule {
  const m = MODULE_BY_ID.get(id);
  if (!m) throw new RangeError('pixelfx id is not in the docs/21 whitelist: ' + id);
  return m;
}

/** Semantic feedback tags (presentation vocabulary, never content/rule IDs) → whitelist fx id. */
export const SEMANTIC_FX_TAGS = Object.freeze({
  'light-hit': 'impacts/hit-spark',
  'blunt-hit': 'impacts/blunt-hit',
  'bullet-impact': 'impacts/bullet-impact',
  'ricochet': 'impacts/ricochet',
  'critical-hit': 'impacts/crit-hit',
  'ground-slam': 'impacts/ground-slam',
  'zap-hit': 'lightning/zap-hit',
  'plasma-explosion': 'explosions/plasma-explosion',
  'implosion': 'explosions/implosion',
  'small-explosion': 'explosions/small-explosion',
  'spawn-puff': 'spawn/poof',
  'collect-burst': 'pickups/collect-burst',
  'flame-pillar': 'fire/flame-pillar',
  'spirit-flame': 'fire/spirit-flame',
  'water-ripples': 'water/ripples',
  'rain-splash': 'water/rain-splash',
  'water-drip': 'water/drip',
} as const satisfies Readonly<Record<string, PixelFxId>>);
export type SemanticFxTag = keyof typeof SEMANTIC_FX_TAGS;

export function resolveSemanticFxTag(tag: string | undefined | null): PixelFxId | null {
  if (!tag) return null;
  return Object.prototype.hasOwnProperty.call(SEMANTIC_FX_TAGS, tag) ? SEMANTIC_FX_TAGS[tag as SemanticFxTag] : null;
}

export const VENDOR_POLICY = Object.freeze({
  upstream: PIXELFX_UPSTREAM,
  allowedIds: PIXELFX_IDS,
  /** Pinned MIT runtime closure is vendored under vendor/pixelfx (see vendor/VENDOR.json); this flag tracks that source, not a license grant. */
  upstreamVendored: true,
  requiredIfVendoring: Object.freeze(['upstream runtime core', 'whitelisted effect modules only', 'LICENSE', 'NOTICE']),
  forbidden: Object.freeze(['gallery', 'tools', 'fonts', 'exported PNG', 'npm runtime dependencies', 'network/CDN loading']),
});
