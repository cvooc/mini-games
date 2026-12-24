/**
 * Deterministic design-source -> compact runtime pixel-atlas converter (Node, tooling only).
 *
 * Boundary: reads only assets/pixel-atlas/catalog.json and the registered categories'
 * query.json / spritesheet.json / spritesheet.png. The caller supplies a whitelist of
 * stable query_ids; each resolves to exactly one 16x16 tile. Output is a tight PNG atlas
 * plus a minimal runtime index (query_id -> slice rect). Design metadata (query, desc,
 * caption, subject, split, row_id, previous_selected, paths) never reaches the output.
 *
 * Run: node tooling/assets/convert-atlas.ts [--source DIR] [--manifest FILE] [--out DIR] [--name BASE]
 */
import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

export const RUNTIME_ATLAS_SCHEMA_VERSION = 1 as const;
export const RUNTIME_TILE_SIZE = 16 as const;
export const QUERY_ID_PATTERN = /^[a-z][a-z0-9_]{2,47}$/;

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const GAME_ROOT = path.resolve(HERE, '../..');
export const DEFAULT_SOURCE_DIR = path.join(GAME_ROOT, 'assets/pixel-atlas');
export const DEFAULT_MANIFEST_PATH = path.join(HERE, 'runtime-manifest.json');
export const DEFAULT_OUTPUT_DIR = path.join(GAME_ROOT, 'cocos/time-survival/assets/resources/graphics');
export const DEFAULT_ATLAS_BASENAME = 'pixel-atlas';

export type ConversionErrorCode =
  | 'MANIFEST_INVALID' | 'MANIFEST_DUPLICATE' | 'MANIFEST_EMPTY' | 'MANIFEST_INVALID_ID'
  | 'SOURCE_INVALID' | 'SOURCE_PATH_ESCAPE' | 'SOURCE_CATEGORY_MISSING'
  | 'QUERY_ID_MISSING' | 'QUERY_ID_AMBIGUOUS' | 'SOURCE_SPRITE_MISSING' | 'SOURCE_SPRITE_AMBIGUOUS'
  | 'SOURCE_INDEX_INVALID' | 'SOURCE_PNG_INVALID' | 'SOURCE_PNG_SIZE_MISMATCH'
  | 'SPRITE_OUT_OF_BOUNDS' | 'SPRITE_SIZE_MISMATCH' | 'OUTPUT_UNSAFE' | 'OUTPUT_INVALID';

export class AtlasConversionError extends Error {
  readonly code: ConversionErrorCode;
  readonly details: readonly string[];
  constructor(code: ConversionErrorCode, message: string, details: readonly string[] = []) {
    super(details.length ? code + ': ' + message + ' [' + details.join(', ') + ']' : code + ': ' + message);
    this.name = 'AtlasConversionError';
    this.code = code;
    this.details = details;
  }
}

export interface RuntimeSpriteRect { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
export interface RuntimeAtlasIndex {
  readonly schemaVersion: number;
  readonly tileSize: number;
  readonly texture: string;
  readonly width: number;
  readonly height: number;
  readonly sprites: Readonly<Record<string, RuntimeSpriteRect>>;
}
export interface ConvertAtlasOptions {
  /** Design-period source root containing catalog.json + categories/ (defaults to the game's assets/pixel-atlas). */
  sourceDir?: string;
  /** Manifest JSON path ({ schemaVersion: 1, queryIds: string[] }). */
  manifestPath?: string;
  /** Inline whitelist (mutually exclusive with manifestPath; no implicit fallback to the default manifest). */
  queryIds?: readonly string[];
  /** Runtime assets directory for the generated PNG + JSON. */
  outputDir?: string;
  /** Output basename without extension. */
  basename?: string;
}
export interface ConvertAtlasResult {
  readonly indexPath: string;
  readonly pngPath: string;
  readonly index: RuntimeAtlasIndex;
  readonly queryIds: readonly string[];
  readonly width: number;
  readonly height: number;
  readonly pngBytes: number;
  readonly indexBytes: number;
  readonly pngSha256: string;
  readonly indexSha256: string;
}

interface QueryItem { readonly id: string; readonly query: string; readonly desc: string; readonly limit: number }
interface QueryDoc { readonly items: readonly QueryItem[]; readonly previous_selected: readonly unknown[] }
interface SpriteEntry {
  readonly query_id: string; readonly query: string; readonly desc: string; readonly row_id: unknown;
  readonly x: number; readonly y: number; readonly w: number; readonly h: number;
  readonly col: number; readonly row: number;
}
interface SheetDoc {
  readonly tile_size: number; readonly width: number; readonly height: number; readonly count: number;
  readonly sprites: readonly SpriteEntry[];
}
interface CategoryRecord { readonly id: string; readonly queryPath: string; readonly sheetPath: string; readonly indexPath: string; readonly query: QueryDoc }
interface SourceRegistry { readonly root: string; readonly queryToCategory: Map<string, { category: CategoryRecord; index: number; item: QueryItem }>; readonly categories: Map<string, CategoryRecord> }

function isRecord(v: unknown): v is Record<string, unknown> { return typeof v === 'object' && v !== null && !Array.isArray(v); }
function isFiniteInt(v: unknown): v is number { return typeof v === 'number' && Number.isInteger(v); }
function assert(condition: unknown, code: ConversionErrorCode, message: string): asserts condition {
  if (!condition) throw new AtlasConversionError(code, message);
}
function resolveInside(root: string, relative: string, code: ConversionErrorCode): string {
  assert(typeof relative === 'string' && relative.length > 0 && !path.isAbsolute(relative), code, 'expected a non-empty relative path, got ' + JSON.stringify(relative));
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(resolvedRoot, relative);
  const rel = path.relative(resolvedRoot, resolved);
  assert(rel.length > 0 && !rel.startsWith('..') && !path.isAbsolute(rel), 'SOURCE_PATH_ESCAPE', 'path escapes source root: ' + relative);
  return resolved;
}

export function parseQueryIds(raw: unknown, origin: string): readonly string[] {
  assert(isRecord(raw), 'MANIFEST_INVALID', origin + ' must be a JSON object');
  assert(raw.schemaVersion === 1, 'MANIFEST_INVALID', origin + ' schemaVersion must be 1');
  const ids = raw.queryIds;
  assert(Array.isArray(ids), 'MANIFEST_INVALID', origin + ' queryIds must be an array');
  assert(ids.length > 0, 'MANIFEST_EMPTY', origin + ' queryIds must not be empty');
  const seen = new Set<string>();
  const duplicates: string[] = [];
  for (const id of ids) {
    assert(typeof id === 'string' && QUERY_ID_PATTERN.test(id), 'MANIFEST_INVALID_ID', origin + ' has invalid query_id ' + JSON.stringify(id));
    if (seen.has(id)) duplicates.push(id);
    seen.add(id);
  }
  if (duplicates.length > 0) throw new AtlasConversionError('MANIFEST_DUPLICATE', origin + ' lists duplicate query_ids', [...new Set(duplicates)].sort());
  return [...ids];
}

export async function loadManifest(manifestPath: string): Promise<readonly string[]> {
  let text: string;
  try { text = await readFile(manifestPath, 'utf8'); } catch (error) {
    throw new AtlasConversionError('MANIFEST_INVALID', 'cannot read manifest ' + manifestPath + ': ' + (error instanceof Error ? error.message : String(error)));
  }
  let raw: unknown;
  try { raw = JSON.parse(text); } catch (error) {
    throw new AtlasConversionError('MANIFEST_INVALID', 'manifest is not valid JSON: ' + (error instanceof Error ? error.message : String(error)));
  }
  return parseQueryIds(raw, manifestPath);
}

async function readJson(filePath: string, label: string, code: ConversionErrorCode): Promise<unknown> {
  let text: string;
  try { text = await readFile(filePath, 'utf8'); } catch (error) {
    throw new AtlasConversionError(code, 'cannot read ' + label + ' at ' + filePath + ': ' + (error instanceof Error ? error.message : String(error)));
  }
  try { return JSON.parse(text) as unknown; } catch (error) {
    throw new AtlasConversionError(code, label + ' is not valid JSON: ' + (error instanceof Error ? error.message : String(error)));
  }
}

async function readDesignSources(sourceDir: string): Promise<SourceRegistry> {
  const root = path.resolve(sourceDir);
  const catalogRaw = await readJson(path.join(root, 'catalog.json'), 'catalog.json', 'SOURCE_INVALID');
  assert(isRecord(catalogRaw), 'SOURCE_INVALID', 'catalog.json must be an object');
  assert(catalogRaw.schema_version === 1, 'SOURCE_INVALID', 'catalog schema_version must be 1');
  assert(catalogRaw.scope === 'design-source-only', 'SOURCE_INVALID', 'catalog scope must be design-source-only');
  assert(catalogRaw.tile_size === RUNTIME_TILE_SIZE, 'SOURCE_INVALID', 'catalog tile_size must be 16');
  assert(catalogRaw.scale === 1, 'SOURCE_INVALID', 'catalog scale must be 1');
  assert(Array.isArray(catalogRaw.categories) && catalogRaw.categories.length > 0, 'SOURCE_INVALID', 'catalog categories must be a non-empty array');
  const categories = new Map<string, CategoryRecord>();
  const queryToCategory = new Map<string, { category: CategoryRecord; index: number; item: QueryItem }>();
  for (const rawCategory of catalogRaw.categories as unknown[]) {
    assert(isRecord(rawCategory), 'SOURCE_INVALID', 'catalog category must be an object');
    const id = rawCategory.id;
    assert(typeof id === 'string' && id.length > 0, 'SOURCE_INVALID', 'catalog category id must be a non-empty string');
    assert(!categories.has(id), 'SOURCE_INVALID', 'duplicate catalog category ' + id);
    const queryPath = resolveInside(root, rawCategory.query_path as string, 'SOURCE_PATH_ESCAPE');
    const sheetPath = resolveInside(root, rawCategory.sheet_path as string, 'SOURCE_PATH_ESCAPE');
    const indexPath = resolveInside(root, rawCategory.index_path as string, 'SOURCE_PATH_ESCAPE');
    const queryRaw = await readJson(queryPath, 'query.json for ' + id, 'SOURCE_CATEGORY_MISSING');
    assert(isRecord(queryRaw), 'SOURCE_INVALID', 'query.json for ' + id + ' must be an object');
    const itemsRaw: unknown = queryRaw.items;
    const previousRaw: unknown = queryRaw.previous_selected;
    assert(Array.isArray(itemsRaw) && Array.isArray(previousRaw), 'SOURCE_INDEX_INVALID', 'query.json for ' + id + ' must contain items[] and previous_selected[]');
    const prevSelected: readonly unknown[] = previousRaw;
    for (const key of Object.keys(queryRaw)) assert(key === 'items' || key === 'previous_selected', 'SOURCE_INVALID', 'query.json for ' + id + ' has unknown top-level key ' + key);
    assert(prevSelected.length === itemsRaw.length, 'SOURCE_INDEX_INVALID', 'query.json for ' + id + ' previous_selected length differs from items');
    const category: CategoryRecord = { id, queryPath, sheetPath, indexPath, query: { items: itemsRaw as readonly QueryItem[], previous_selected: prevSelected } };
    categories.set(id, category);
    for (let i = 0; i < itemsRaw.length; i++) {
      const rawItem: unknown = itemsRaw[i];
      assert(isRecord(rawItem), 'SOURCE_INVALID', 'query item ' + id + '#' + i + ' must be an object');
      assert(typeof rawItem.id === 'string' && QUERY_ID_PATTERN.test(rawItem.id), 'SOURCE_INVALID', 'query item ' + id + '#' + i + ' has invalid id');
      assert(typeof rawItem.query === 'string' && typeof rawItem.desc === 'string' && isFiniteInt(rawItem.limit), 'SOURCE_INVALID', 'query item ' + rawItem.id + ' is missing query/desc/limit');
      assert(!queryToCategory.has(rawItem.id), 'QUERY_ID_AMBIGUOUS', 'query_id appears in more than one query item: ' + rawItem.id);
      queryToCategory.set(rawItem.id, { category, index: i, item: rawItem as unknown as QueryItem });
    }
  }
  return { root, queryToCategory, categories };
}

export function assertPngHeader(buffer: Buffer, expectedWidth: number, expectedHeight: number, label: string): void {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const badHeader = (why: string): never => { throw new AtlasConversionError('SOURCE_PNG_INVALID', label + ' is not an RGBA8 non-interlaced PNG: ' + why); };
  if (buffer.length < 33) badHeader('file too short');
  for (let i = 0; i < signature.length; i++) if (buffer[i] !== signature[i]) badHeader('bad PNG signature');
  if (buffer.readUInt32BE(8) !== 13 || buffer.toString('latin1', 12, 16) !== 'IHDR') badHeader('missing IHDR');
  const width = buffer.readUInt32BE(16); const height = buffer.readUInt32BE(20);
  const bitDepth = buffer[24]; const colorType = buffer[25]; const compression = buffer[26]; const filter = buffer[27]; const interlace = buffer[28];
  if (bitDepth !== 8) badHeader('bit depth ' + bitDepth + ' != 8');
  if (colorType !== 6) badHeader('color type ' + colorType + ' != RGBA(6)');
  if (compression !== 0 || filter !== 0) badHeader('unsupported compression/filter method');
  if (interlace !== 0) badHeader('interlaced PNG is not allowed');
  if (width !== expectedWidth || height !== expectedHeight) throw new AtlasConversionError('SOURCE_PNG_SIZE_MISMATCH', label + ' is ' + width + 'x' + height + ' but the index declares ' + expectedWidth + 'x' + expectedHeight);
}

interface DecodedSheet { readonly sheet: SheetDoc; readonly width: number; readonly height: number; readonly rgba: Buffer }

async function loadSheet(category: CategoryRecord): Promise<DecodedSheet> {
  const raw = await readJson(category.indexPath, 'spritesheet.json for ' + category.id, 'SOURCE_INDEX_INVALID');
  assert(isRecord(raw), 'SOURCE_INDEX_INVALID', 'spritesheet.json for ' + category.id + ' must be an object');
  const sheet = raw as unknown as SheetDoc;
  assert(sheet.tile_size === RUNTIME_TILE_SIZE, 'SOURCE_INDEX_INVALID', 'spritesheet.json tile_size for ' + category.id + ' must be 16');
  assert(isFiniteInt(sheet.width) && isFiniteInt(sheet.height) && sheet.width > 0 && sheet.height > 0, 'SOURCE_INDEX_INVALID', 'sheet width/height must be positive integers');
  assert(sheet.width % RUNTIME_TILE_SIZE === 0 && sheet.height % RUNTIME_TILE_SIZE === 0, 'SOURCE_INDEX_INVALID', 'sheet dimensions must be multiples of 16');
  assert(Array.isArray(sheet.sprites) && sheet.sprites.length === sheet.count, 'SOURCE_INDEX_INVALID', 'sheet sprites.length must equal count for ' + category.id);
  let pngBuffer: Buffer;
  try { pngBuffer = await readFile(category.sheetPath); } catch (error) {
    throw new AtlasConversionError('SOURCE_PNG_INVALID', 'cannot read spritesheet.png for ' + category.id + ': ' + (error instanceof Error ? error.message : String(error)));
  }
  assertPngHeader(pngBuffer, sheet.width, sheet.height, 'spritesheet.png for ' + category.id);
  let decoded: PNG;
  try { decoded = PNG.sync.read(pngBuffer, { checkCRC: true }); } catch (error) {
    throw new AtlasConversionError('SOURCE_PNG_INVALID', 'PNG decode failed for ' + category.id + ': ' + (error instanceof Error ? error.message : String(error)));
  }
  if (decoded.width !== sheet.width || decoded.height !== sheet.height) throw new AtlasConversionError('SOURCE_PNG_SIZE_MISMATCH', 'decoded PNG size differs from index for ' + category.id);
  if (decoded.data.length !== sheet.width * sheet.height * 4) throw new AtlasConversionError('SOURCE_PNG_INVALID', 'decoded PNG data is not RGBA8 for ' + category.id);
  return { sheet, width: sheet.width, height: sheet.height, rgba: Buffer.from(decoded.data.buffer, decoded.data.byteOffset, decoded.data.byteLength) };
}

function validateSheetEntry(entry: SpriteEntry, sheet: SheetDoc, categoryId: string): void {
  const where = 'category ' + categoryId + ' query_id ' + entry.query_id;
  if (entry.w !== RUNTIME_TILE_SIZE || entry.h !== RUNTIME_TILE_SIZE) throw new AtlasConversionError('SPRITE_SIZE_MISMATCH', where + ' has tile ' + entry.w + 'x' + entry.h + ', expected 16x16');
  if (!isFiniteInt(entry.x) || !isFiniteInt(entry.y) || !isFiniteInt(entry.col) || !isFiniteInt(entry.row)) throw new AtlasConversionError('SOURCE_INDEX_INVALID', where + ' has non-integer grid coordinates');
  if (entry.x !== entry.col * RUNTIME_TILE_SIZE || entry.y !== entry.row * RUNTIME_TILE_SIZE) throw new AtlasConversionError('SOURCE_INDEX_INVALID', where + ' x/y disagree with col/row');
  if (entry.x < 0 || entry.y < 0 || entry.x + entry.w > sheet.width || entry.y + entry.h > sheet.height) throw new AtlasConversionError('SPRITE_OUT_OF_BOUNDS', where + ' rect ' + entry.x + ',' + entry.y + ' ' + entry.w + 'x' + entry.h + ' exceeds ' + sheet.width + 'x' + sheet.height);
}

interface ResolvedTile { readonly id: string; readonly rgba: Buffer; readonly sourceX: number; readonly sourceY: number; readonly categoryId: string }

async function resolveTiles(registry: SourceRegistry, queryIds: readonly string[]): Promise<ResolvedTile[]> {
  const byCategory = new Map<string, string[]>();
  const missing: string[] = [];
  for (const id of queryIds) {
    const hit = registry.queryToCategory.get(id);
    if (!hit) { missing.push(id); continue; }
    const list = byCategory.get(hit.category.id) ?? [];
    list.push(id); byCategory.set(hit.category.id, list);
  }
  if (missing.length > 0) throw new AtlasConversionError('QUERY_ID_MISSING', 'requested query_ids are absent from the design-period query files', [...missing].sort());
  const tiles: ResolvedTile[] = [];
  for (const [categoryId, ids] of byCategory) {
    const record = registry.queryToCategory.get(ids[0] as string);
    assert(record, 'QUERY_ID_MISSING', 'lost category record for ' + categoryId);
    const category = record.category;
    const { sheet, rgba } = await loadSheet(category);
    const seenCells = new Set<string>();
    for (const id of ids) {
      const hit = registry.queryToCategory.get(id);
      assert(hit, 'QUERY_ID_MISSING', id);
      const itemIndex = hit.index;
      const item = hit.item;
      const matches = sheet.sprites.filter((s) => s.query_id === id);
      if (matches.length === 0) throw new AtlasConversionError('SOURCE_SPRITE_MISSING', 'query_id ' + id + ' has no exported sprite in category ' + categoryId);
      if (matches.length > 1) throw new AtlasConversionError('SOURCE_SPRITE_AMBIGUOUS', 'query_id ' + id + ' has ' + matches.length + ' exported sprites in category ' + categoryId);
      const entry = matches[0] as SpriteEntry;
      validateSheetEntry(entry, sheet, categoryId);
      if (entry.query !== item.query || entry.desc !== item.desc) throw new AtlasConversionError('SOURCE_INDEX_INVALID', 'query.json and spritesheet.json disagree on query/desc for ' + id);
      if (entry.row_id !== category.query.previous_selected[itemIndex]) throw new AtlasConversionError('SOURCE_INDEX_INVALID', 'previous_selected disagrees with exported row_id for ' + id);
      const cellKey = entry.col + ',' + entry.row;
      if (seenCells.has(cellKey)) throw new AtlasConversionError('SOURCE_INDEX_INVALID', 'multiple selected sprites share grid cell ' + cellKey + ' in ' + categoryId);
      seenCells.add(cellKey);
      const tile = Buffer.alloc(RUNTIME_TILE_SIZE * RUNTIME_TILE_SIZE * 4);
      for (let row = 0; row < RUNTIME_TILE_SIZE; row++) {
        const srcStart = ((entry.y + row) * sheet.width + entry.x) * 4;
        rgba.copy(tile, row * RUNTIME_TILE_SIZE * 4, srcStart, srcStart + RUNTIME_TILE_SIZE * 4);
      }
      tiles.push({ id, rgba: tile, sourceX: entry.x, sourceY: entry.y, categoryId });
    }
  }
  return tiles;
}

export function encodeRuntimePng(width: number, height: number, rgba: Buffer): Buffer {
  const png = new PNG({ width, height, inputColorType: 6, inputHasAlpha: true, bitDepth: 8, colorType: 6, deflateLevel: 9 });
  rgba.copy(png.data);
  return PNG.sync.write(png, { colorType: 6, inputColorType: 6, inputHasAlpha: true, bitDepth: 8, deflateLevel: 9 });
}

export async function convertAtlas(options: ConvertAtlasOptions = {}): Promise<ConvertAtlasResult> {
  const sourceDir = path.resolve(options.sourceDir ?? DEFAULT_SOURCE_DIR);
  let queryIds: readonly string[];
  if (options.queryIds !== undefined && options.manifestPath !== undefined) throw new AtlasConversionError('MANIFEST_INVALID', 'pass either queryIds or manifestPath, not both');
  if (options.queryIds !== undefined) queryIds = parseQueryIds({ schemaVersion: 1, queryIds: options.queryIds }, 'inline queryIds');
  else queryIds = await loadManifest(options.manifestPath ?? DEFAULT_MANIFEST_PATH);
  const outputDir = path.resolve(options.outputDir ?? DEFAULT_OUTPUT_DIR);
  const basename = options.basename ?? DEFAULT_ATLAS_BASENAME;
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(basename)) throw new AtlasConversionError('OUTPUT_UNSAFE', 'basename must match ^[a-z0-9][a-z0-9._-]*$');
  const relOut = path.relative(sourceDir, outputDir);
  if (relOut === '' || (!relOut.startsWith('..') && !path.isAbsolute(relOut))) throw new AtlasConversionError('OUTPUT_UNSAFE', 'output directory must not be inside the design-period source directory');
  if (outputDir === path.resolve(HERE)) throw new AtlasConversionError('OUTPUT_UNSAFE', 'output directory must not be the tooling source directory');
  const registry = await readDesignSources(sourceDir);
  const tiles = await resolveTiles(registry, queryIds);
  tiles.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const n = tiles.length;
  const columns = Math.min(8, n);
  const rows = Math.ceil(n / columns);
  const width = columns * RUNTIME_TILE_SIZE;
  const height = rows * RUNTIME_TILE_SIZE;
  const sheetRgba = Buffer.alloc(width * height * 4);
  const spriteTable: Record<string, RuntimeSpriteRect> = {};
  for (let i = 0; i < n; i++) {
    const tile = tiles[i] as ResolvedTile;
    const col = i % columns; const row = Math.floor(i / columns);
    const dx = col * RUNTIME_TILE_SIZE; const dy = row * RUNTIME_TILE_SIZE;
    for (let line = 0; line < RUNTIME_TILE_SIZE; line++) {
      tile.rgba.copy(sheetRgba, ((dy + line) * width + dx) * 4, line * RUNTIME_TILE_SIZE * 4, (line + 1) * RUNTIME_TILE_SIZE * 4);
    }
    spriteTable[tile.id] = { x: dx, y: dy, w: RUNTIME_TILE_SIZE, h: RUNTIME_TILE_SIZE };
  }
  const index: RuntimeAtlasIndex = { schemaVersion: RUNTIME_ATLAS_SCHEMA_VERSION, tileSize: RUNTIME_TILE_SIZE, texture: basename + '.png', width, height, sprites: spriteTable };
  const indexText = JSON.stringify(index) + '\n';
  const pngBuffer = encodeRuntimePng(width, height, sheetRgba);
  const indexBuffer = Buffer.from(indexText, 'utf8');
  assert(pngBuffer.length > 0 && indexBuffer.length > 0, 'OUTPUT_INVALID', 'empty runtime product');
  await mkdir(outputDir, { recursive: true });
  const pngPath = path.join(outputDir, basename + '.png');
  const indexPath = path.join(outputDir, basename + '.json');
  // Only the two generated runtime files are written. No .meta, no design sources, no extra copies.
  await writeFile(pngPath, pngBuffer);
  await writeFile(indexPath, indexBuffer);
  const sha = (data: Buffer): string => createHash('sha256').update(data).digest('hex');
  return Object.freeze({ indexPath, pngPath, index, queryIds: Object.freeze([...queryIds].sort()), width, height, pngBytes: pngBuffer.length, indexBytes: indexBuffer.length, pngSha256: sha(pngBuffer), indexSha256: sha(indexBuffer) });
}

export interface CliArgs { sourceDir?: string; manifestPath?: string; outputDir?: string; basename?: string; help?: boolean }
export function parseCliArgs(argv: readonly string[]): CliArgs {
  const args: CliArgs = {};
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--help' || flag === '-h') { args.help = true; continue; }
    const next = argv[i + 1];
    if (flag === '--source' || flag === '--manifest' || flag === '--out' || flag === '--name') {
      if (next === undefined || next.startsWith('--')) throw new AtlasConversionError('MANIFEST_INVALID', 'missing value for ' + flag);
      i++;
      if (flag === '--source') args.sourceDir = next;
      else if (flag === '--manifest') args.manifestPath = next;
      else if (flag === '--out') args.outputDir = next;
      else args.basename = next;
      continue;
    }
    throw new AtlasConversionError('MANIFEST_INVALID', 'unknown argument ' + flag);
  }
  return args;
}
const USAGE = ['Usage: node tooling/assets/convert-atlas.ts [--source DIR] [--manifest FILE] [--out DIR] [--name BASE]', 'Reads design-period pixel-atlas categories and writes only a compact runtime PNG + JSON index.'].join('\n');

async function main(): Promise<number> {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.help) { console.log(USAGE); return 0; }
  const result = await convertAtlas({ sourceDir: args.sourceDir, manifestPath: args.manifestPath, outputDir: args.outputDir, basename: args.basename });
  console.log('runtime atlas written: ' + result.width + 'x' + result.height + ', ' + result.queryIds.length + ' tiles, png ' + result.pngBytes + ' B, index ' + result.indexBytes + ' B');
  console.log('  ' + result.pngPath + ' sha256=' + result.pngSha256);
  console.log('  ' + result.indexPath + ' sha256=' + result.indexSha256);
  return 0;
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) {
  main().then((code) => { if (code !== 0) process.exitCode = code; }).catch((error: unknown) => {
    console.error(error instanceof AtlasConversionError ? 'Atlas conversion failed: ' + error.message : error);
    process.exitCode = 1;
  });
}
