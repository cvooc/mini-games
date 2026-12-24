import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import {
  AtlasConversionError, convertAtlas, DEFAULT_OUTPUT_DIR, DEFAULT_SOURCE_DIR, DEFAULT_MANIFEST_PATH, QUERY_ID_PATTERN, type ConvertAtlasResult,
} from '../../assets/convert-atlas';
import { parseAtlasIndexJson, validateAtlasTexture, createSpriteStore } from '../../../cocos/time-survival/assets/scripts/graphics/atlas';
import { ACHIEVEMENT_ICON_IDS, DEFAULT_VISUAL_REGISTRY, PASSIVE_ICON_IDS, REQUIRED_RUNTIME_QUERY_IDS, STRUCTURE_ICON_IDS, TERRAIN_ICON_IDS, TRACE_ICON_IDS, UI_ICON_IDS, UPGRADE_ICON_IDS, WEAPON_ICON_IDS, WORLD_OBJECT_ICON_IDS } from '../../../cocos/time-survival/assets/scripts/graphics/registry';
import { atlasImage } from './fake-ctx';

const GAME_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const MANIFEST = join(GAME_ROOT, 'tooling', 'assets', 'runtime-manifest.json');
const tmpDirs: string[] = [];
function tempDir(prefix: string): string { const dir = mkdtempSync(join(tmpdir(), prefix)); tmpDirs.push(dir); return dir; }
function readPixels(path: string): PNG { return PNG.sync.read(readFileSync(path)); }

describe('runtime atlas converter (docs/14 §8)', () => {
  let out: string; let first: ConvertAtlasResult; let indexText: string; let png: PNG;
  beforeAll(async () => {
    out = tempDir('ts-atlas-');
    first = await convertAtlas({ outputDir: out, basename: 'runtime-check' });
    indexText = readFileSync(first.indexPath, 'utf8');
    png = readPixels(first.pngPath);
  });
  afterAll(() => { for (const d of tmpDirs) rmSync(d, { recursive: true, force: true }); });

  it('converts the manifest into exactly two compact runtime files at the approved output path', () => {
    expect(first.queryIds.length).toBe(242);
    expect(first.width).toBe(128); expect(first.height).toBe(496); expect(first.pngBytes).toBe(92192);
    expect(readFileSync(first.pngPath).length).toBe(first.pngBytes);
    expect(existsSync(DEFAULT_MANIFEST_PATH)).toBe(true); expect(DEFAULT_OUTPUT_DIR.endsWith(join('assets', 'resources', 'graphics'))).toBe(true);
    for (const id of first.queryIds) expect(QUERY_ID_PATTERN.test(id)).toBe(true);
    expect(readdirSync(out).sort()).toEqual(['runtime-check.json', 'runtime-check.png']);
  });

  it('emits a compact runtime index with no design/retrieval metadata', () => {
    const raw = JSON.parse(indexText) as Record<string, unknown>;
    expect(Object.keys(raw).sort()).toEqual(['height', 'schemaVersion', 'sprites', 'texture', 'tileSize', 'width']);
    expect(raw.schemaVersion).toBe(1); expect(raw.tileSize).toBe(16); expect(raw.texture).toBe('runtime-check.png'); expect(raw.width).toBe(128); expect(raw.height).toBe(496);
    for (const banned of ['row_id', 'previous_selected', 'caption', 'subject', 'desc', 'split', 'row', 'query', 'limit', 'catalog']) expect(indexText.includes('"' + banned + '"')).toBe(false);
    const sprites = raw.sprites as Record<string, Record<string, number>>;
    expect(Object.keys(sprites).sort()).toEqual([...first.queryIds].sort());
    for (const [id, rect] of Object.entries(sprites)) {
      expect(QUERY_ID_PATTERN.test(id)).toBe(true); expect(Object.keys(rect).sort()).toEqual(['h', 'w', 'x', 'y']);
      expect(rect.w).toBe(16); expect(rect.h).toBe(16); expect(rect.x! % 16).toBe(0); expect(rect.y! % 16).toBe(0);
      expect(rect.x!).toBeGreaterThanOrEqual(0); expect(rect.y!).toBeGreaterThanOrEqual(0); expect(rect.x! + 16).toBeLessThanOrEqual(128); expect(rect.y! + 16).toBeLessThanOrEqual(496);
    }
  });

  it('is deterministic and its PNG decodes to runtime dimensions with pixel-identical source tiles', async () => {
    const second = await convertAtlas({ outputDir: tempDir('ts-atlas-'), basename: 'runtime-again' });
    expect(second.pngSha256).toBe(first.pngSha256); expect(second.indexSha256).not.toBe(''); expect(second.indexSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(readFileSync(second.pngPath).equals(readFileSync(first.pngPath))).toBe(true);
    expect(png.width).toBe(128); expect(png.height).toBe(496); expect(png.data.length).toBe(128 * 496 * 4);
    const index = parseAtlasIndexJson(indexText);
    validateAtlasTexture(atlasImage(png.width, png.height), index);
    const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8')) as { queryIds: string[] };
    const catalog = JSON.parse(readFileSync(join(DEFAULT_SOURCE_DIR, 'catalog.json'), 'utf8')) as { tile_size: number; categories: { id: string; query_path: string; sheet_path: string; index_path: string }[] };
    expect(catalog.tile_size).toBe(16);
    const sheets = new Map<string, PNG>();
    for (const id of manifest.queryIds) {
      const rect = index.sprites.get(id); expect(rect, id).toBeTruthy();
      const cat = catalog.categories.find((c) => { const q = JSON.parse(readFileSync(join(DEFAULT_SOURCE_DIR, c.query_path), 'utf8')) as { items: { id: string }[] }; return q.items.some((it) => it.id === id); });
      expect(cat, id).toBeTruthy();
      const sIndex = JSON.parse(readFileSync(join(DEFAULT_SOURCE_DIR, cat!.index_path), 'utf8')) as { sprites: { query_id: string; x: number; y: number }[] };
      const sp = sIndex.sprites.find((s) => s.query_id === id); expect(sp, id).toBeTruthy();
      let sheet = sheets.get(cat!.id); if (!sheet) { sheet = readPixels(join(DEFAULT_SOURCE_DIR, cat!.sheet_path)); sheets.set(cat!.id, sheet); }
      for (let row = 0; row < 16; row++) for (let col = 0; col < 16; col++) {
        const dst = ((rect!.y + row) * png.width + (rect!.x + col)) * 4; const src = ((sp!.y + row) * sheet.width + (sp!.x + col)) * 4;
        expect(png.data[dst]).toBe(sheet.data[src]); expect(png.data[dst + 1]).toBe(sheet.data[src + 1]);
        expect(png.data[dst + 2]).toBe(sheet.data[src + 2]); expect(png.data[dst + 3]).toBe(sheet.data[src + 3]);
      }
    }
  });

  it('manifest is the exact sorted single-source binding set for every visible category; registry and atlas agree', async () => {
    const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8')) as { schemaVersion: number; description: string; queryIds: string[] };
    expect(Object.keys(manifest).sort()).toEqual(['description', 'queryIds', 'schemaVersion']);
    expect(manifest.schemaVersion).toBe(1); expect(manifest.queryIds.length).toBe(242); expect(new Set(manifest.queryIds).size).toBe(242);
    expect(manifest.queryIds).toEqual([...manifest.queryIds].sort());
    expect(manifest.queryIds).toEqual([...REQUIRED_RUNTIME_QUERY_IDS].sort());
    expect(REQUIRED_RUNTIME_QUERY_IDS).toHaveLength(242);
    // All visible sprite families, including both W10/WE10 A/B skins. Lists are exported by registry.ts, the single binding source.
    expect(UI_ICON_IDS).toHaveLength(38); expect(WEAPON_ICON_IDS).toHaveLength(36); expect(PASSIVE_ICON_IDS).toHaveLength(12);
    expect(UPGRADE_ICON_IDS).toHaveLength(12); expect(ACHIEVEMENT_ICON_IDS).toHaveLength(36); expect(TERRAIN_ICON_IDS).toHaveLength(8);
    expect(STRUCTURE_ICON_IDS).toHaveLength(34); expect(TRACE_ICON_IDS).toHaveLength(20); expect(WORLD_OBJECT_ICON_IDS).toHaveLength(12);
    const categoryIds = [...UI_ICON_IDS, ...WEAPON_ICON_IDS, ...PASSIVE_ICON_IDS, ...UPGRADE_ICON_IDS, ...ACHIEVEMENT_ICON_IDS, ...TERRAIN_ICON_IDS, ...STRUCTURE_ICON_IDS, ...TRACE_ICON_IDS, ...WORLD_OBJECT_ICON_IDS];
    expect(categoryIds).toHaveLength(208); expect(new Set(categoryIds).size).toBe(208);
    const inCategory = new Set(categoryIds);
    for (const id of categoryIds) expect(manifest.queryIds.includes(id), id).toBe(true);
    for (const id of ['weapon_w10a_machine_gun', 'weapon_w10b_flying_needle', 'weapon_we10a_bullet_storm', 'weapon_we10b_pear_needle_rain']) expect(manifest.queryIds).toContain(id);
    // Remaining 34 are the pre-existing battlefield bindings (6 heroes, 18 enemies, 6 pickups, 4 chests).
    const battlefield = manifest.queryIds.filter((id) => !inCategory.has(id));
    expect(battlefield).toHaveLength(34);
    expect(battlefield.filter((id) => /^hero_c0[1-6]_/.test(id))).toHaveLength(6);
    expect(battlefield.filter((id) => /^enemy_e(0[1-9]|1[0-2])_/.test(id))).toHaveLength(12);
    expect(battlefield.filter((id) => /^enemy_el0[1-3]_/.test(id))).toHaveLength(3);
    expect(battlefield.filter((id) => /^boss_b0[1-3]_/.test(id))).toHaveLength(3);
    expect(battlefield.filter((id) => /^item0[1-6]_/.test(id))).toHaveLength(6);
    expect(battlefield.filter((id) => /^chest0[12]_(closed|open)_/.test(id))).toHaveLength(4);
    // Every runtime query_id must exist in exactly one design-source query.json.
    const catalog = JSON.parse(readFileSync(join(DEFAULT_SOURCE_DIR, 'catalog.json'), 'utf8')) as { categories: { query_path: string }[] };
    const sourceIds = new Set<string>();
    for (const cat of catalog.categories) {
      const q = JSON.parse(readFileSync(join(DEFAULT_SOURCE_DIR, cat.query_path), 'utf8')) as { items: { id: string }[] };
      for (const item of q.items) { expect(sourceIds.has(item.id), item.id).toBe(false); sourceIds.add(item.id); }
    }
    expect(sourceIds.size).toBe(277);
    for (const id of manifest.queryIds) expect(sourceIds.has(id), id).toBe(true);
    expect(manifest.queryIds.length).toBeLessThan(sourceIds.size);
    const store = createSpriteStore(parseAtlasIndexJson(indexText));
    expect(DEFAULT_VISUAL_REGISTRY.missingIn(store)).toEqual([]);
    expect(DEFAULT_VISUAL_REGISTRY.requiredQueryIds()).toEqual([...manifest.queryIds].sort());
    expect(DEFAULT_VISUAL_REGISTRY.all()).toHaveLength(242);
    for (const binding of DEFAULT_VISUAL_REGISTRY.all()) expect(store.has(binding.queryId), binding.key).toBe(true);
  });

  it('manifest sync --check succeeds when the committed whitelist matches registry.ts', () => {
    const cli = join(GAME_ROOT, 'tooling', 'assets', 'sync-runtime-manifest.mjs');
    const out = execFileSync(process.execPath, [cli, '--check'], { encoding: 'utf8' });
    expect(out).toContain('runtime manifest up to date: 242 query ids');
    expect(existsSync(cli)).toBe(true);
  });

  it('selects only requested ids, sorts them, and rejects invalid manifest inputs explicitly', async () => {
    const subset = ['chest01_closed_votive_chest', 'hero_c01_wen_deng', 'item01_glimmer_light'];
    const res = await convertAtlas({ outputDir: tempDir('ts-atlas-'), queryIds: subset });
    expect(res.queryIds).toEqual([...subset].sort()); expect(res.width).toBe(48); expect(res.height).toBe(16); expect(Object.keys(res.index.sprites).length).toBe(3);
    const bad = join(tempDir('ts-manifest-'), 'bad.json');
    writeFileSync(bad, JSON.stringify({ schemaVersion: 1, queryIds: [subset[0], subset[0]] }));
    await expect(convertAtlas({ manifestPath: bad, outputDir: tempDir('ts-atlas-') })).rejects.toBeInstanceOf(AtlasConversionError);
    writeFileSync(bad, JSON.stringify({ schemaVersion: 1, queryIds: ['not_in_library'] }));
    await expect(convertAtlas({ manifestPath: bad, outputDir: tempDir('ts-atlas-') })).rejects.toBeInstanceOf(AtlasConversionError);
    await expect(convertAtlas({ manifestPath: join(out, 'missing.json'), outputDir: tempDir('ts-atlas-') })).rejects.toBeInstanceOf(AtlasConversionError);
    await expect(convertAtlas({ outputDir: join(DEFAULT_SOURCE_DIR, 'inside') })).rejects.toBeInstanceOf(AtlasConversionError);
    await expect(convertAtlas({ outputDir: out, queryIds: [] })).rejects.toBeInstanceOf(AtlasConversionError);
  });

  describe('corrupt source fail-fast guards', () => {
    let src: string; let heroQuery: string; let heroIndex: string; let heroPng: string;
    beforeAll(() => {
      const root = tempDir('ts-design-'); src = join(root, 'pixel-atlas'); cpSync(DEFAULT_SOURCE_DIR, src, { recursive: true });
      const catalog = JSON.parse(readFileSync(join(src, 'catalog.json'), 'utf8')) as { categories: { id: string; query_path: string; sheet_path: string; index_path: string }[] };
      const cat = catalog.categories.find((c) => c.id === 'heroes')!;
      heroQuery = join(src, cat.query_path); heroIndex = join(src, cat.index_path); heroPng = join(src, cat.sheet_path);
    });
    it('rejects wrong tile_size in sheet index', async () => {
      const original = readFileSync(heroIndex, 'utf8'); const obj = JSON.parse(original) as Record<string, unknown>;
      try { obj.tile_size = 8; writeFileSync(heroIndex, JSON.stringify(obj)); await expect(convertAtlas({ sourceDir: src, outputDir: tempDir('ts-bad-'), queryIds: ['hero_c01_wen_deng'] })).rejects.toBeInstanceOf(AtlasConversionError); }
      finally { writeFileSync(heroIndex, original); }
    });
    it('rejects a row_id that disagrees with previous_selected', async () => {
      const original = readFileSync(heroIndex, 'utf8'); const obj = JSON.parse(original) as { sprites: { query_id: string; row_id: number }[] };
      obj.sprites.find((s) => s.query_id === 'hero_c01_wen_deng')!.row_id += 1;
      try { writeFileSync(heroIndex, JSON.stringify(obj)); await expect(convertAtlas({ sourceDir: src, outputDir: tempDir('ts-bad-'), queryIds: ['hero_c01_wen_deng'] })).rejects.toBeInstanceOf(AtlasConversionError); }
      finally { writeFileSync(heroIndex, original); }
    });
    it('rejects an out-of-bounds sprite rect', async () => {
      const original = readFileSync(heroIndex, 'utf8'); const obj = JSON.parse(original) as { sprites: { query_id: string; x: number }[] };
      obj.sprites.find((s) => s.query_id === 'hero_c01_wen_deng')!.x = 9999;
      try { writeFileSync(heroIndex, JSON.stringify(obj)); await expect(convertAtlas({ sourceDir: src, outputDir: tempDir('ts-bad-'), queryIds: ['hero_c01_wen_deng'] })).rejects.toBeInstanceOf(AtlasConversionError); }
      finally { writeFileSync(heroIndex, original); }
    });
    it('rejects duplicate ids in a design query.json', async () => {
      const original = readFileSync(heroQuery, 'utf8'); const obj = JSON.parse(original) as { items: Record<string, unknown>[] };
      obj.items.push({ ...obj.items.find((i) => i.id === 'hero_c01_wen_deng')! });
      try { writeFileSync(heroQuery, JSON.stringify(obj)); await expect(convertAtlas({ sourceDir: src, outputDir: tempDir('ts-bad-'), queryIds: ['hero_c01_wen_deng'] })).rejects.toBeInstanceOf(AtlasConversionError); }
      finally { writeFileSync(heroQuery, original); }
    });
    it('rejects a PNG whose decoded dimensions disagree with its sheet index', async () => {
      const original = readFileSync(heroPng);
      try {
        const small = new PNG({ width: 16, height: 16 });
        writeFileSync(heroPng, PNG.sync.write(small));
        await expect(convertAtlas({ sourceDir: src, outputDir: tempDir('ts-bad-'), queryIds: ['hero_c01_wen_deng'] })).rejects.toBeInstanceOf(AtlasConversionError);
      } finally { writeFileSync(heroPng, original); }
    });
  });
});