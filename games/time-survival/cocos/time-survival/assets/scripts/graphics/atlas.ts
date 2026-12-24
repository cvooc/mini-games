/** Deterministic runtime compact atlas index: validation + query_id -> tile rectangle lookup. */
import { GraphicsError, type GfxImage } from './contract';

export const RUNTIME_ATLAS_SCHEMA_VERSION = 1;
export const RUNTIME_TILE_SIZE = 16;
export const QUERY_ID_PATTERN = /^[a-z][a-z0-9_]{2,47}$/;
export interface SpriteRect { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
export interface AtlasIndex {
  readonly schemaVersion: number; readonly tileSize: number; readonly texture: string;
  readonly width: number; readonly height: number; readonly sprites: ReadonlyMap<string, SpriteRect>;
}
const INDEX_KEYS = ['schemaVersion', 'tileSize', 'texture', 'width', 'height', 'sprites'].sort();
const RECT_KEYS = ['x', 'y', 'w', 'h'].sort();
function fail(message: string): never { throw new GraphicsError('ATLAS_INVALID', message); }
function isRecord(v: unknown): v is Record<string, unknown> { return typeof v === 'object' && v !== null && !Array.isArray(v); }
function sameKeys(actual: readonly string[], expected: readonly string[]): boolean {
  const a = [...actual].sort();
  return a.length === expected.length && a.every((key, i) => key === expected[i]);
}
/** Strict parser: rejects unknown fields so design metadata can never ride along into runtime. */
export function parseAtlasIndex(raw: unknown): AtlasIndex {
  if (!isRecord(raw)) fail('atlas index must be an object');
  const keys = Object.keys(raw);
  if (!sameKeys(keys, INDEX_KEYS)) fail('atlas index keys must be exactly ' + INDEX_KEYS.join(', '));
  if (raw.schemaVersion !== RUNTIME_ATLAS_SCHEMA_VERSION) fail('unsupported atlas schemaVersion ' + String(raw.schemaVersion));
  if (raw.tileSize !== RUNTIME_TILE_SIZE) fail('atlas tileSize must be 16, got ' + String(raw.tileSize));
  if (typeof raw.texture !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*\.png$/.test(raw.texture)) fail('atlas texture must be a plain .png file name');
  const width = raw.width; const height = raw.height;
  if (!Number.isInteger(width) || !Number.isInteger(height) || (width as number) <= 0 || (height as number) <= 0) fail('atlas width/height must be positive integers');
  if ((width as number) % RUNTIME_TILE_SIZE !== 0 || (height as number) % RUNTIME_TILE_SIZE !== 0) fail('atlas width/height must be multiples of 16');
  if (!isRecord(raw.sprites)) fail('atlas sprites must be an object map');
  const sprites = new Map<string, SpriteRect>();
  const usedCells = new Set<string>();
  for (const [queryId, rawRect] of Object.entries(raw.sprites)) {
    if (!QUERY_ID_PATTERN.test(queryId)) fail('invalid query_id key ' + JSON.stringify(queryId));
    if (!isRecord(rawRect) || !sameKeys(Object.keys(rawRect), RECT_KEYS)) fail('sprite rect for ' + queryId + ' must contain exactly x,y,w,h');
    const { x, y, w, h } = rawRect as { x: unknown; y: unknown; w: unknown; h: unknown };
    if (![x, y, w, h].every((n) => Number.isInteger(n))) fail('sprite rect for ' + queryId + ' must be integers');
    if (w !== 16 || h !== 16) fail('sprite rect for ' + queryId + ' must be 16x16');
    if ((x as number) < 0 || (y as number) < 0 || (x as number) + 16 > (width as number) || (y as number) + 16 > (height as number)) fail('sprite rect for ' + queryId + ' is outside the atlas');
    if ((x as number) % 16 !== 0 || (y as number) % 16 !== 0) fail('sprite rect for ' + queryId + ' is not aligned to 16px cells');
    const cell = (x as number) / 16 + ',' + (y as number) / 16;
    if (usedCells.has(cell)) fail('two sprites share atlas cell ' + cell);
    usedCells.add(cell);
    sprites.set(queryId, Object.freeze({ x: x as number, y: y as number, w: 16, h: 16 }));
  }
  if (sprites.size === 0) fail('atlas index contains no sprites');
  return Object.freeze({ schemaVersion: 1, tileSize: 16, texture: raw.texture, width: width as number, height: height as number, sprites });
}
export function parseAtlasIndexJson(text: string): AtlasIndex {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch (error) { fail('atlas index JSON is invalid: ' + (error instanceof Error ? error.message : String(error))); }
  return parseAtlasIndex(raw);
}
/** Runtime texture must match the atlas index exactly; failure is a load/config error, not a fallback. */
export function validateAtlasTexture(image: GfxImage | null | undefined, index: AtlasIndex): void {
  if (!image || typeof image.width !== 'number' || typeof image.height !== 'number') throw new GraphicsError('TEXTURE_MISMATCH', 'runtime atlas texture is missing');
  if (image.width !== index.width || image.height !== index.height) throw new GraphicsError('TEXTURE_MISMATCH', 'runtime atlas texture is ' + image.width + 'x' + image.height + ' but index expects ' + index.width + 'x' + index.height);
}
export interface SpriteStore {
  readonly index: AtlasIndex;
  readonly size: number;
  has(queryId: string): boolean;
  /** Returns null for a single missing query_id (caller draws neutral silhouette + anomaly hint). */
  resolve(queryId: string): SpriteRect | null;
  queryIds(): string[];
  findMissing(required: readonly string[]): string[];
}
export function createSpriteStore(index: AtlasIndex): SpriteStore {
  return {
    index, size: index.sprites.size,
    has(queryId) { return index.sprites.has(queryId); },
    resolve(queryId) { return index.sprites.get(queryId) ?? null; },
    queryIds() { return Array.from(index.sprites.keys()).sort(); },
    findMissing(required) { return Array.from(new Set(required)).filter((id) => !index.sprites.has(id)).sort(); },
  };
}
