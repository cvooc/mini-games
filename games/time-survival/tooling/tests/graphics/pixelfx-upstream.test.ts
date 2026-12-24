/**
 * Upstream pixelfx acceptance: pinned MIT closure, Cocos compatibility patches, real pixel frames,
 * renderer anchors/aliases, manager backend + hold/fade/caps, and explicit recipe fallback.
 */
import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FakeCtx, atlasImage } from './fake-ctx';
import { SKIN01, type ThemeTokens } from '../../../cocos/time-survival/assets/scripts/graphics/theme/skin01';
import type { PixelBridge, PixelImageData } from '../../../cocos/time-survival/assets/scripts/graphics/contract';
import {
  HitFeedbackManager, FX_STOP_FADE_TICKS, FX_HOLD_TICKS_MAX, PIXELFX_SCRATCH_BYTES,
  type HitFeedbackInput,
} from '../../../cocos/time-survival/assets/scripts/graphics/pixelfx/adapter';
import {
  PIXELFX_IDS, PIXELFX_MODULES, PIXELFX_NORMAL_BYTES, PIXELFX_UPSTREAM, VENDOR_POLICY, getPixelFxModule, type PixelFxId,
} from '../../../cocos/time-survival/assets/scripts/graphics/pixelfx/whitelist';
import {
  UPSTREAM_CORE, UPSTREAM_FX_METAS, UPSTREAM_FX_MAX_WIDTH, UPSTREAM_FX_MAX_HEIGHT, UPSTREAM_FX_SCRATCH_BYTES, UPSTREAM_FX_TOTAL_FRAME_BYTES,
  UPSTREAM_FX_WORST_EIGHT_BYTES, getUpstreamFxMeta, getUpstreamFxModule,
} from '../../../cocos/time-survival/assets/scripts/graphics/pixelfx/upstream';
import {
  UpstreamFxPlayer, UpstreamFxRenderer, canUseUpstreamRenderer, themeFxPalette,
} from '../../../cocos/time-survival/assets/scripts/graphics/pixelfx/upstream-renderer';

const GAME_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const VENDOR_ROOT = join(GAME_ROOT, 'cocos', 'time-survival', 'assets', 'scripts', 'graphics', 'pixelfx', 'vendor');
const VENDOR_PIXELFX = join(VENDOR_ROOT, 'pixelfx');
const EFFECT_DIR = 'pixelfx/fx';
const MAX_WIDTH = UPSTREAM_FX_MAX_WIDTH; const MAX_HEIGHT = UPSTREAM_FX_MAX_HEIGHT;
const UPSTREAM_TOTAL_BYTES = 337669; const PATCHED_TOTAL_BYTES = 337704;

interface VendorFile { path: string; bytes: number; sha256: string }
interface VendorPatch {
  file: string; reason: string; occurrences: number; change: string;
  upstreamSha256: string; patchedSha256: string; upstreamBytes: number; patchedBytes: number;
}
interface VendorManifest {
  schemaVersion: number; repository: string; commit: string; upstreamPackageVersion: string; license: string;
  upstreamRoot: string; moduleScope: { path: string; type: string; purpose: string };
  fileCount: number; javascriptFiles: number; totalBytes: number; upstreamTotalBytes: number;
  files: VendorFile[]; compatibilityPatches: VendorPatch[];
}
const manifest = JSON.parse(readFileSync(join(VENDOR_ROOT, 'VENDOR.json'), 'utf8')) as VendorManifest;
const sha256 = (data: Uint8Array | string): string => createHash('sha256').update(data).digest('hex');

function walkFiles(root: string, rel = ''): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
    if (entry.name.endsWith('.meta')) continue;
    const path = rel ? rel + '/' + entry.name : entry.name;
    if (entry.isDirectory()) out.push(...walkFiles(root, path)); else out.push(path);
  }
  return out.sort();
}
function importSpecifiers(source: string): string[] {
  const out: string[] = []; const re = /\bfrom\s+["']([^"']+)["']/g; let match: RegExpExecArray | null;
  while ((match = re.exec(source)) !== null) out.push(match[1]!);
  return out;
}
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\r\n]*/g, '');
}

class WideBridge implements PixelBridge {
  readonly surface;
  created = 0; puts = 0; lastUploaded: Uint8ClampedArray | null = null;
  failCreate = false; failPut = false;
  constructor(width = 640, height = 480) { this.surface = atlasImage(width, height); }
  createImageData(width: number, height: number): PixelImageData {
    this.created++;
    if (this.failCreate) throw new Error('createImageData is unavailable');
    return { width, height, data: new Uint8ClampedArray(width * height * 4) };
  }
  putImageData(image: PixelImageData, _dx: number, _dy: number): void {
    this.puts++;
    if (this.failPut) throw new Error('putImageData is unavailable');
    this.lastUploaded = new Uint8ClampedArray(image.data);
  }
  getImageData(_sx: number, _sy: number, sw: number, sh: number): PixelImageData {
    return { width: sw, height: sh, data: new Uint8ClampedArray(sw * sh * 4) };
  }
}
function scratch(width = MAX_WIDTH, height = MAX_HEIGHT): PixelImageData {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}
function metaSlice(out: PixelImageData, meta: { width: number; height: number }): Uint8ClampedArray {
  return out.data.subarray(0, meta.width * meta.height * 4).slice();
}
function equalBytes(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
function nonZeroAlpha(bytes: Uint8ClampedArray): number {
  let count = 0; for (let i = 3; i < bytes.length; i += 4) if (bytes[i] !== 0) count++;
  return count;
}
function hit(over: Partial<HitFeedbackInput> = {}): HitFeedbackInput {
  return { tick: 0, hitSeq: 1, targetKey: 'target_a', amount: 12, impactClass: 'light', x: 100, y: 200, ...over };
}

describe('pinned pixelfx vendor closure (docs/21 §3, §7.5)', () => {
  it('matches VENDOR.json hashes and contains only pinned runtime sources, LICENSE, NOTICE and the ESM scope file', () => {
    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.repository).toBe(PIXELFX_UPSTREAM.repository);
    expect(manifest.commit).toBe(PIXELFX_UPSTREAM.commit);
    expect(manifest.upstreamPackageVersion).toBe('0.3.1');
    expect(manifest.license).toBe('MIT');
    expect(manifest.fileCount).toBe(40); expect(manifest.javascriptFiles).toBe(38);
    expect(manifest.files).toHaveLength(40);
    expect(manifest.files.filter((f) => f.path.endsWith('.js'))).toHaveLength(38);
    expect(manifest.totalBytes).toBe(PATCHED_TOTAL_BYTES);
    expect(manifest.upstreamTotalBytes).toBe(UPSTREAM_TOTAL_BYTES);
    expect(manifest.totalBytes - manifest.upstreamTotalBytes).toBe(35);
    for (const f of manifest.files) {
      expect(f.path.startsWith('pixelfx/')).toBe(true);
      expect(f.path.includes('..')).toBe(false);
      const bytes = readFileSync(join(VENDOR_ROOT, f.path));
      expect(bytes.byteLength, f.path + ' byte count').toBe(f.bytes);
      expect(sha256(bytes), f.path + ' sha256').toBe(f.sha256);
    }
    expect(manifest.files.some((f) => /\.(png|jpe?g|gif|webp|ttf|otf|woff2?)$/i.test(f.path))).toBe(false);
    expect(manifest.files.some((f) => /(^|\/)(gallery|tools|fonts|node_modules)(\/|$)/.test(f.path))).toBe(false);
    const actual = walkFiles(VENDOR_PIXELFX);
    const expected = [...manifest.files.map((f) => f.path), manifest.moduleScope.path].sort();
    expect(actual.map((p) => 'pixelfx/' + p)).toEqual(expected);
    expect(manifest.moduleScope.path).toBe('pixelfx/package.json');
    const pkg = JSON.parse(readFileSync(join(VENDOR_ROOT, manifest.moduleScope.path), 'utf8')) as Record<string, unknown>;
    expect(pkg).toEqual({ name: 'pixelfx-vendor-scope', private: true, type: 'module', description: expect.any(String) });
    const license = readFileSync(join(VENDOR_PIXELFX, 'LICENSE'), 'utf8');
    const notice = readFileSync(join(VENDOR_PIXELFX, 'NOTICE.md'), 'utf8');
    expect(sha256(license)).toBe('553c30b19cb6dc6f717885e3f1c96ce905085399f82645a2ab14a7671a3eb48f');
    expect(sha256(notice)).toBe('2f55a853d19896ca41af3d35a47324ec51c1a07a23d90266b0691f2564d89716');
    expect(license).toContain('MIT License'); expect(license).toContain('Copyright (c) 2026 Patch'); expect(license).toContain('Copyright (c) 2026 Hugo Duprez');
    expect(notice).toContain('Sprite Fusion'); expect(notice).toContain('Hollow Crown');
    expect(VENDOR_POLICY.upstreamVendored).toBe(true);
    expect(VENDOR_POLICY.upstream).toEqual(PIXELFX_UPSTREAM);
  });

  it('is the complete relative-import closure of core + 17 whitelisted effects, with no bare dependency or browser/nondeterministic API', () => {
    const manifestPaths = new Set(manifest.files.map((f) => f.path));
    const pending = ['pixelfx/core/index.js', ...PIXELFX_IDS.map((id) => 'pixelfx/fx/' + id + '.js')];
    const seen = new Set<string>();
    while (pending.length > 0) {
      const file = pending.pop()!; if (seen.has(file)) continue; seen.add(file);
      expect(manifestPaths.has(file), file + ' must be vendored in VENDOR.json').toBe(true);
      const source = readFileSync(join(VENDOR_ROOT, file), 'utf8');
      const specs = importSpecifiers(source);
      for (const spec of specs) {
        expect(spec.startsWith('.'), file + ' has bare/network import ' + spec).toBe(true);
        const resolved = posix.normalize(posix.join(posix.dirname(file), spec));
        expect(manifestPaths.has(resolved), file + ' -> ' + resolved).toBe(true);
        pending.push(resolved);
      }
    }
    expect(Array.from(seen).filter((f) => f.endsWith('.js')).sort()).toEqual(manifest.files.filter((f) => f.path.endsWith('.js')).map((f) => f.path).sort());
    expect(seen.size).toBe(38);
    const forbidden = [
      /\bwindow\b/, /\bdocument\b/, /\bImageData\b/, /\bfetch\s*\(/, /\bXMLHttpRequest\b/, /\brequestAnimationFrame\b/,
      /\bperformance\s*\./, /\blocalStorage\b/, /\bMath\s*\.\s*random\b/, /\bcrypto\s*\./, /\bDate\s*\.\s*now\b/,
      /\bsetTimeout\s*\(/, /\bsetInterval\s*\(/,
    ];
    for (const file of seen) {
      const clean = stripComments(readFileSync(join(VENDOR_ROOT, file), 'utf8'));
      for (const pattern of forbidden) expect(clean, file + ' matches forbidden ' + String(pattern)).not.toMatch(pattern);
    }
  });

  it('records the Cocos string-spread compatibility patch truthfully and forbids reintroducing that pattern', () => {
    const patches = manifest.compatibilityPatches;
    expect(patches).toHaveLength(4);
    expect(patches.reduce((n, p) => n + p.occurrences, 0)).toBe(5);
    expect(patches.reduce((n, p) => n + (p.patchedBytes - p.upstreamBytes), 0)).toBe(manifest.totalBytes - manifest.upstreamTotalBytes);
    for (const patch of patches) {
      expect(patch.reason).toContain('Cocos Creator 3.8.8');
      expect(patch.change).toContain('Array.from');
      expect(patch.occurrences).toBeGreaterThan(0);
      expect(patch.patchedSha256).not.toBe(patch.upstreamSha256);
      expect(patch.upstreamSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(patch.patchedBytes).toBeGreaterThan(patch.upstreamBytes);
      const listed = manifest.files.find((f) => f.path === patch.file); expect(listed).toBeDefined();
      expect(listed!.sha256).toBe(patch.patchedSha256); expect(listed!.bytes).toBe(patch.patchedBytes);
      const source = readFileSync(join(VENDOR_ROOT, patch.file), 'utf8');
      expect(sha256(source)).toBe(patch.patchedSha256);
      expect(source).not.toMatch(/\.\.\.\s*(r|row)\b/);
      expect((source.match(/Array\.from\(/g) ?? []).length).toBeGreaterThanOrEqual(patch.occurrences);
    }
    expect(patches.find((p) => p.file === 'pixelfx/core/actor.js')!.patchedSha256).toBe('6605100920cf218b07469d48d87a64d59c8e6f2d6abd96dc0a7ce372ddc673d0');
    expect(patches.find((p) => p.file === 'pixelfx/core/actor.js')!.upstreamSha256).toBe('be6db54805c24143d11ad7e56f5360515757e59fa1dca13891c68c39f920cf5b');
  });
});

describe('upstream metadata and palette (docs/21 §3, §7.3)', () => {
  it('derives all 17 sizes, origins, durations and memories from the real pinned modules', () => {
    expect(UPSTREAM_FX_METAS.map((m) => m.id)).toEqual(PIXELFX_IDS);
    expect(PIXELFX_IDS).toHaveLength(17); expect(PIXELFX_MODULES).toHaveLength(17);
    for (const meta of UPSTREAM_FX_METAS) {
      const raw = getUpstreamFxModule(meta.id).meta;
      expect(meta.width).toBe(raw.size![0]); expect(meta.height).toBe(raw.size![1]);
      expect(meta.originX).toBe(raw.origin![0]); expect(meta.originY).toBe(raw.origin![1]);
      expect(meta.durationSeconds).toBe(raw.duration); expect(meta.fps).toBe(raw.fps);
      expect(meta.loop).toBe(raw.loop === true);
      expect(meta.durationTicks).toBe(Math.ceil(meta.durationSeconds * 60 - 1e-9));
      expect(meta.memoryBytes).toBe(meta.width * meta.height * 8);
      expect(meta.large).toBe(getPixelFxModule(meta.id).large);
      expect(getUpstreamFxMeta(meta.id)).toBe(meta);
    }
    expect(UPSTREAM_FX_METAS.filter((m) => m.large).map((m) => m.id)).toEqual([
      'impacts/ground-slam', 'explosions/plasma-explosion', 'explosions/implosion', 'explosions/small-explosion', 'fire/flame-pillar',
    ]);
    expect(UPSTREAM_FX_METAS.every((m) => m.width <= MAX_WIDTH && m.height <= MAX_HEIGHT)).toBe(true);
    expect(MAX_WIDTH).toBe(300); expect(MAX_HEIGHT).toBe(256); // tallest frame is flame-pillar 184x256
    expect(UPSTREAM_FX_SCRATCH_BYTES).toBe(307200); expect(UPSTREAM_FX_SCRATCH_BYTES).toBe(MAX_WIDTH * MAX_HEIGHT * 4);
    expect(UPSTREAM_FX_TOTAL_FRAME_BYTES).toBe(3393792);
    expect(UPSTREAM_FX_WORST_EIGHT_BYTES).toBe(2616576);
    expect(PIXELFX_SCRATCH_BYTES + UPSTREAM_FX_WORST_EIGHT_BYTES).toBeLessThanOrEqual(4 * 1024 * 1024);
    expect(UPSTREAM_FX_TOTAL_FRAME_BYTES).toBeLessThanOrEqual(4 * 1024 * 1024);
  });

  it('maps only public theme tokens into a cached frozen palette option and detects a theme change', () => {
    const palette = themeFxPalette(SKIN01);
    expect(palette).toEqual([SKIN01.colors.bgDeep, SKIN01.colors.cinnabar, SKIN01.colors.ember, SKIN01.colors.warm, SKIN01.colors.amber, SKIN01.colors.paper, SKIN01.colors.white]);
    expect(themeFxPalette(SKIN01)).toBe(palette); expect(Object.isFrozen(palette)).toBe(true);
    const cloned: ThemeTokens = { ...SKIN01, colors: { ...SKIN01.colors, cinnabar: '#010203' } };
    expect(themeFxPalette(cloned)).not.toBe(palette);
    expect(themeFxPalette(cloned)[1]).toBe('#010203');
    expect(themeFxPalette(SKIN01)[1]).toBe(SKIN01.colors.cinnabar);
  });
});

describe('upstream players and Canvas2D adapter', () => {
  it('renders deterministic real alpha pixels, back-before-front layers, monotonic tick quantization and stop freeze', () => {
    const meta = getUpstreamFxMeta('impacts/hit-spark');
    const fast = new UpstreamFxPlayer('impacts/hit-spark', 12345, SKIN01);
    fast.advanceTo(7); fast.advanceTo(7);
    expect(fast.age).toBe(7); expect(fast.updates).toBe(7); expect(fast.t).toBeCloseTo(7 / 60, 10);
    const a = scratch(); fast.renderInto(a); const aBytes = metaSlice(a, meta);
    expect(nonZeroAlpha(aBytes)).toBeGreaterThan(0); expect(fast.paints).toBe(1);
    const slow = new UpstreamFxPlayer('impacts/hit-spark', 12345, SKIN01);
    for (let tick = 1; tick <= 7; tick++) expect(slow.advanceTo(tick)).toBe(true);
    const b = scratch(); slow.renderInto(b); const bBytes = metaSlice(b, meta);
    expect(equalBytes(aBytes, bBytes)).toBe(true);
    const other = new UpstreamFxPlayer('impacts/hit-spark', 987654, SKIN01); other.advanceTo(7);
    const c = scratch(); other.renderInto(c);
    expect(equalBytes(aBytes, metaSlice(c, meta))).toBe(false);
    expect(() => fast.advanceTo(-1)).toThrow(RangeError); expect(() => fast.advanceTo(1.5)).toThrow(RangeError);
    expect(() => fast.advanceTo(6)).toThrow(RangeError); expect(fast.advanceTo(7)).toBe(false); expect(fast.updates).toBe(7);
    expect(() => fast.renderInto(scratch(100, 100))).toThrow(RangeError); expect(fast.paints).toBe(1);

    const beforeStop = aBytes.slice(); fast.stop(); fast.stop();
    expect(fast.isStopped).toBe(true); const stoppedT = fast.t; const stoppedUpdates = fast.updates;
    expect(fast.advanceTo(20)).toBe(false); expect(fast.t).toBe(stoppedT); expect(fast.updates).toBe(stoppedUpdates);
    fast.renderInto(a); expect(equalBytes(metaSlice(a, meta), beforeStop)).toBe(true); expect(fast.paints).toBe(2);

    const poof = getUpstreamFxMeta('spawn/poof'); const full = new UpstreamFxPlayer('spawn/poof', 4242, SKIN01);
    const fullOut = scratch(); full.renderInto(fullOut);
    const manualEffect = UPSTREAM_CORE.createFx(getUpstreamFxModule('spawn/poof'), {
      x: poof.originX, y: poof.originY, seed: 4242, palette: themeFxPalette(SKIN01),
    });
    const manualFrame = UPSTREAM_CORE.createFrame(poof.width, poof.height);
    UPSTREAM_CORE.clearFrame(manualFrame); manualEffect.draw(manualFrame, 'front');
    const frontOnly = new Uint8ClampedArray(poof.width * poof.height * 4);
    UPSTREAM_CORE.composite(manualFrame, frontOnly, null, 1);
    expect(equalBytes(metaSlice(fullOut, poof), frontOnly)).toBe(false);
  });

  it('uses no Math.random at runtime while constructing, advancing and composing an upstream player', () => {
    const spy = vi.spyOn(Math, 'random').mockImplementation(() => { throw new Error('Math.random is forbidden in graphics'); });
    try {
      const player = new UpstreamFxPlayer('impacts/hit-spark', 7, SKIN01);
      player.advanceTo(4); const out = scratch(); player.renderInto(out);
      expect(nonZeroAlpha(metaSlice(out, player.meta))).toBeGreaterThan(0);
    } finally { spy.mockRestore(); }
  });

  it('renders via one shared 300x256 scratch with integer scale, authored origin, source-over, alpha restore and lazy scratch', () => {
    const bridge = new WideBridge();
    expect(canUseUpstreamRenderer(bridge)).toBe(true);
    expect(canUseUpstreamRenderer(null)).toBe(false); expect(canUseUpstreamRenderer(new WideBridge(299, MAX_HEIGHT))).toBe(false);
    expect(canUseUpstreamRenderer(new WideBridge(300, MAX_HEIGHT))).toBe(true); expect(canUseUpstreamRenderer(new WideBridge(300, MAX_HEIGHT - 1))).toBe(false);
    expect(canUseUpstreamRenderer(new WideBridge(300, 240))).toBe(false); // old 300x240 bounds cannot fit flame-pillar
    const renderer = new UpstreamFxRenderer(bridge);
    expect(renderer.diagnostics).toEqual({ created: 0, framesComposed: 0, framesUploaded: 0, framesDrawn: 0, scratchBytes: 0, scratchWidth: 0, scratchHeight: 0 });
    const player = renderer.createPlayer('impacts/hit-spark', 12345, SKIN01); player.advanceTo(3);
    expect(renderer.diagnostics.created).toBe(1); expect(bridge.created).toBe(0);
    const ctx = new FakeCtx(); ctx.globalAlpha = 0.8;
    renderer.render(ctx, player, 10.4, 20.6, 0.5, 2);
    expect(bridge.created).toBe(1); expect(bridge.puts).toBe(1);
    expect(renderer.diagnostics).toEqual({ created: 1, framesComposed: 1, framesUploaded: 1, framesDrawn: 1, scratchBytes: 307200, scratchWidth: 300, scratchHeight: 256 });
    expect(ctx.globalAlpha).toBeCloseTo(0.8, 10); expect(ctx.imageSmoothingEnabled).toBe(true);
    const drawn = ctx.images[0]!;
    expect(drawn.image).toBe(bridge.surface); expect(drawn.sx).toBe(0); expect(drawn.sy).toBe(0); expect(drawn.sw).toBe(136); expect(drawn.sh).toBe(80);
    expect(drawn.dx).toBe(10 - 44 * 2); expect(drawn.dy).toBe(21 - 64 * 2); expect(drawn.dw).toBe(272); expect(drawn.dh).toBe(160);
    expect(drawn.alpha).toBeCloseTo(0.4, 10); expect(drawn.smoothing).toBe(false); expect(drawn.composite).toBe('source-over'); expect(drawn.transform).toEqual([1, 0, 0, 1, 0, 0]);
    expect(nonZeroAlpha(bridge.lastUploaded!.subarray(0, 136 * 80 * 4))).toBeGreaterThan(0);
    expect(bridge.lastUploaded!.subarray(136 * 80 * 4).every((v) => v === 0)).toBe(true); // no frame outside the effect rect
    const firstUpload = bridge.lastUploaded!.slice();
    renderer.render(ctx, player, 10.4, 20.6, 1, 1);
    expect(bridge.puts).toBe(2); expect(bridge.created).toBe(1); expect(renderer.diagnostics.framesDrawn).toBe(2);
    expect(equalBytes(bridge.lastUploaded!, firstUpload)).toBe(true);
    expect(() => renderer.render(ctx, player, 0, 0, 1, 1.5)).toThrow(RangeError);
    expect(() => renderer.render(ctx, player, 0, 0, 1, 0)).toThrow(RangeError);
    expect(bridge.puts).toBe(2);
    renderer.releaseScratch(); expect(renderer.diagnostics.scratchBytes).toBe(0);
    renderer.render(ctx, player, 0, 0); expect(bridge.created).toBe(2); expect(bridge.puts).toBe(3);
  });

  it('fits both extreme frames in the single scratch: 300x240 small-explosion and the 184x256 flame-pillar', () => {
    const bridge = new WideBridge(300, 256); const renderer = new UpstreamFxRenderer(bridge); const ctx = new FakeCtx();
    const explosion = getUpstreamFxMeta('explosions/small-explosion');
    const flame = getUpstreamFxMeta('fire/flame-pillar');
    expect([explosion.width, explosion.height]).toEqual([300, 240]); expect([flame.width, flame.height]).toEqual([184, 256]);
    const p1 = renderer.createPlayer('explosions/small-explosion', 11, SKIN01); p1.advanceTo(1);
    const p2 = renderer.createPlayer('fire/flame-pillar', 22, SKIN01); p2.advanceTo(60); // flame has no visible alpha until ~tick 5; one second in is lit
    expect(() => renderer.render(ctx, p1, 180, 300)).not.toThrow();
    expect(() => renderer.render(ctx, p2, 90, 320)).not.toThrow();
    expect(ctx.images).toHaveLength(2);
    expect(ctx.images[0]).toMatchObject({ sx: 0, sy: 0, sw: 300, sh: 240, dx: 180 - 150, dy: 300 - 196, dw: 300, dh: 240, smoothing: false });
    expect(ctx.images[1]).toMatchObject({ sx: 0, sy: 0, sw: 184, sh: 256, dx: 90 - 92, dy: 320 - 232, dw: 184, dh: 256, smoothing: false });
    expect(renderer.diagnostics).toMatchObject({ scratchBytes: 307200, scratchWidth: 300, scratchHeight: 256, framesComposed: 2, framesUploaded: 2, framesDrawn: 2 });
    expect(nonZeroAlpha(bridge.lastUploaded!.subarray(0, 184 * 256 * 4))).toBeGreaterThan(0);
    expect(bridge.created).toBe(1); expect(bridge.puts).toBe(2);
  });
});

describe('HitFeedbackManager upstream normal path', () => {
  it('uses upstream meta memory/duration, holds frame zero for one tick without re-upload, then continues at original t and expires', () => {
    const bridge = new WideBridge();
    const m = new HitFeedbackManager({ bridge, theme: SKIN01, settings: { screenShake: false, damageNumbers: false } });
    expect(m.fxBackend).toBe('upstream');
    expect(m.upstreamDiagnostics!.created).toBe(0);
    const random = vi.spyOn(Math, 'random');
    const input = Object.freeze(hit({ x: 123.6, y: 202.2 }));
    const snapshot = JSON.stringify(input);
    try {
      m.submit(input); m.advance(0);
      expect(m.activeFx()).toEqual([{ fxId: 'impacts/hit-spark', age: 0, held: true, x: 124, y: 202, holdTicks: 1, startTick: 0, fadeOutAt: null }]);
      expect(m.stats.fxSpawned).toBe(1); expect(m.fxMemoryBytes).toBe(PIXELFX_SCRATCH_BYTES + 136 * 80 * 8);
      expect(m.upstreamDiagnostics!.created).toBe(1); expect(bridge.created).toBe(0);
      const ctx = new FakeCtx(); m.renderWorld(ctx);
      expect(ctx.images).toHaveLength(1); expect(ctx.images[0]!.image).toBe(bridge.surface);
      expect(ctx.images[0]!.sw).toBe(136); expect(ctx.images[0]!.sh).toBe(80);
      expect(ctx.images[0]!.dx).toBe(124 - 44); expect(ctx.images[0]!.dy).toBe(202 - 64); expect(ctx.images[0]!.dw).toBe(136); expect(ctx.images[0]!.dh).toBe(80);
      expect(ctx.images[0]!.smoothing).toBe(false); expect(ctx.images[0]!.composite).toBe('source-over'); expect(ctx.images[0]!.alpha).toBe(1);
      expect(ctx.images[0]!.transform).toEqual([1, 0, 0, 1, 0, 0]);
      expect(bridge.puts).toBe(1); expect(nonZeroAlpha(bridge.lastUploaded!.subarray(0, 128 * 88 * 4))).toBeGreaterThan(0);
      const heldUpload = bridge.lastUploaded!.slice();
      expect(m.upstreamDiagnostics).toEqual({ created: 1, framesComposed: 1, framesUploaded: 1, framesDrawn: 1, scratchBytes: 307200, scratchWidth: 300, scratchHeight: 256 });
      m.renderWorld(ctx); expect(m.stats.fxReusedFrames).toBe(1); expect(bridge.puts).toBe(1); expect(ctx.images).toHaveLength(1);
      m.advance(1); expect(m.activeFx()[0]).toMatchObject({ age: 1, held: false });
      m.renderWorld(ctx); expect(bridge.puts).toBe(2); expect(ctx.images).toHaveLength(2);
      expect(m.upstreamDiagnostics!.framesComposed).toBe(2); expect(m.upstreamDiagnostics!.framesDrawn).toBe(2);
      expect(equalBytes(bridge.lastUploaded!, heldUpload)).toBe(false);
      m.advance(29); expect(m.activeFx()).toHaveLength(1); expect(m.activeFx()[0]!.age).toBe(29);
      m.advance(30); expect(m.activeFx()).toHaveLength(0); expect(m.fxMemoryBytes).toBe(PIXELFX_SCRATCH_BYTES);
      expect(m.stats.fxStopFades).toBe(0);
      expect(random).not.toHaveBeenCalled(); expect(JSON.stringify(input)).toBe(snapshot);
    } finally { random.mockRestore(); }
  });

  it('uses upstream actual duration for a heavy one-shot and frees its charged memory on expiry', () => {
    const bridge = new WideBridge();
    const m = new HitFeedbackManager({ bridge, theme: SKIN01, settings: { screenShake: false, damageNumbers: false } });
    const plasma = getUpstreamFxMeta('explosions/plasma-explosion');
    expect(plasma.durationTicks).toBe(102); expect(plasma.memoryBytes).toBe(224 * 200 * 8);
    m.submit(hit({ impactClass: 'heavy', feedbackTag: 'plasma-explosion', hitSeq: 5 })); m.advance(0);
    const fx = m.activeFx()[0]!; expect(fx.fxId).toBe('explosions/plasma-explosion'); expect(fx.holdTicks).toBe(3); expect(fx.age).toBe(0);
    expect(m.fxMemoryBytes).toBe(PIXELFX_SCRATCH_BYTES + plasma.memoryBytes);
    m.advance(103); expect(m.activeFx()).toHaveLength(1); expect(m.activeFx()[0]!.age).toBe(101);
    m.advance(104); expect(m.activeFx()).toHaveLength(0); expect(m.fxMemoryBytes).toBe(PIXELFX_SCRATCH_BYTES);
  });

  it('caps active instances at 8 and actual upstream frame memory, evicting the oldest without leaking charge', () => {
    const bridge = new WideBridge();
    const m = new HitFeedbackManager({ bridge, theme: SKIN01, settings: { screenShake: false, damageNumbers: false } });
    const spark = getUpstreamFxMeta('impacts/hit-spark');
    for (let i = 0; i < 8; i++) {
      // One primary target per advance tick; distinct targets avoid the per-target cooldown.
      m.submit(hit({ tick: i, targetKey: 'target_' + i, hitSeq: i + 1, x: 100 + i, y: 200 }));
      m.advance(i);
    }
    expect(m.activeFxCount).toBe(8); expect(m.largeFxCount).toBe(0); expect(m.stats.fxSpawned).toBe(8);
    expect(m.heldFxCount()).toBe(1); expect(m.activeFx().every((f) => f.holdTicks <= FX_HOLD_TICKS_MAX)).toBe(true);
    expect(m.fxMemoryBytes).toBe(PIXELFX_SCRATCH_BYTES + 8 * spark.memoryBytes);
    expect(m.fxMemoryBytes).toBe(1744896); expect(m.fxMemoryBytes).toBeLessThanOrEqual(4 * 1024 * 1024);
    m.submit(hit({ tick: 7, targetKey: 'target_8', hitSeq: 9, x: 111, y: 211 })); m.advance(7);
    expect(m.activeFxCount).toBe(8); expect(m.stats.fxSpawned).toBe(9); expect(m.stats.fxEvicted).toBe(1); expect(m.stats.fxDropped).toBe(0);
    expect(m.fxMemoryBytes).toBe(PIXELFX_SCRATCH_BYTES + 8 * spark.memoryBytes);
    expect(m.activeFx().some((f) => f.x === 100 && f.y === 200)).toBe(false);
    expect(m.activeFx().some((f) => f.x === 111 && f.y === 211)).toBe(true);
  });

  it('caps large instances at 2, does not drop held large instances for a third, and keeps hold slots <= 4', () => {
    const bridge = new WideBridge();
    const m = new HitFeedbackManager({ bridge, theme: SKIN01, settings: { screenShake: false, damageNumbers: false } });
    const groundSlam = getUpstreamFxMeta('impacts/ground-slam');
    for (let tick = 0; tick < 3; tick++) {
      m.submit(hit({ tick, hitSeq: tick + 1, targetKey: 'heavy_' + tick, impactClass: 'heavy', feedbackTag: 'ground-slam' }));
      m.advance(tick);
    }
    expect(m.activeFxCount).toBe(2); expect(m.largeFxCount).toBe(2); expect(m.stats.fxSpawned).toBe(2);
    expect(m.stats.fxDropped).toBe(1); expect(m.fxMemoryBytes).toBe(PIXELFX_SCRATCH_BYTES + 2 * groundSlam.memoryBytes);
    expect(m.fxMemoryBytes).toBe(2007040); expect(m.fxMemoryBytes).toBeLessThanOrEqual(4 * 1024 * 1024);

    const holds = new HitFeedbackManager({ bridge: new WideBridge(), theme: SKIN01, settings: { screenShake: false, damageNumbers: false } });
    for (let tick = 0; tick < 6; tick++) {
      holds.submit(hit({ tick, targetKey: 'held_' + tick, hitSeq: 100 + tick, impactClass: 'heavy' }));
      holds.advance(tick);
    }
    expect(holds.activeFxCount).toBe(6); expect(holds.heldFxCount()).toBe(3);
    expect(holds.heldFxCount()).toBeLessThanOrEqual(FX_HOLD_TICKS_MAX);
    expect(holds.activeFx().every((f) => f.holdTicks > 0 && f.holdTicks <= FX_HOLD_TICKS_MAX && f.holdTicks === 3)).toBe(true);
    expect(holds.activeFx().filter((f) => f.held)).toHaveLength(3);
  });

  it('stops area effects by semantic tag, fades the frozen frame without further simulation and expires after 6 ticks', () => {
    const bridge = new WideBridge();
    const m = new HitFeedbackManager({ bridge, theme: SKIN01, settings: { screenShake: false, damageNumbers: false } });
    m.submit(hit({ impactClass: 'heavy', feedbackTag: 'ground-slam' })); m.advance(0);
    const ctx = new FakeCtx(); m.renderWorld(ctx);
    expect(ctx.images).toHaveLength(1); expect(bridge.puts).toBe(1);
    const stoppedFrame = bridge.lastUploaded!.slice();
    expect(m.stopEffectsByTag('ground-slam')).toBe(1); expect(m.stopEffectsByTag('ground-slam')).toBe(0);
    expect(m.stats.fxStopFades).toBe(1); expect(m.activeFx()[0]!.fadeOutAt).toBe(0);
    for (let tick = 1; tick <= 2; tick++) {
      m.advance(tick); m.renderWorld(ctx);
      expect(bridge.puts).toBe(1); expect(ctx.images).toHaveLength(1); // still held: reuse frame 0
    }
    for (let tick = 3; tick < FX_STOP_FADE_TICKS; tick++) {
      m.advance(tick); m.renderWorld(ctx);
      expect(m.activeFx()).toHaveLength(1); expect(m.activeFx()[0]!.held).toBe(false);
      expect(equalBytes(bridge.lastUploaded!, stoppedFrame)).toBe(true);
      const drawn = ctx.images[ctx.images.length - 1]!;
      expect(drawn.alpha).toBeCloseTo(1 - tick / FX_STOP_FADE_TICKS, 10);
      expect(drawn.smoothing).toBe(false);
    }
    expect(ctx.images).toHaveLength(4); expect(bridge.puts).toBe(4); expect(m.upstreamDiagnostics!.framesDrawn).toBe(4);
    m.advance(FX_STOP_FADE_TICKS); expect(m.activeFx()).toHaveLength(0); expect(m.fxMemoryBytes).toBe(PIXELFX_SCRATCH_BYTES);
  });

  it('falls back to explicit recipes only when the bridge is missing/too small, and disables pixelfx on ImageData failure', () => {
    const small = new WideBridge(16, 16);
    expect(canUseUpstreamRenderer(small)).toBe(false);
    const fallback = new HitFeedbackManager({ bridge: small, theme: SKIN01, settings: { screenShake: false, damageNumbers: false } });
    expect(fallback.fxBackend).toBe('recipes'); expect(fallback.upstreamDiagnostics).toBeNull();
    fallback.submit(hit()); fallback.advance(0);
    expect(fallback.activeFxCount).toBe(1); expect(fallback.fxMemoryBytes).toBe(PIXELFX_SCRATCH_BYTES + PIXELFX_NORMAL_BYTES);
    const ctx = new FakeCtx(); fallback.renderWorld(ctx);
    expect(ctx.images).toHaveLength(0); expect(ctx.ops.length).toBeGreaterThan(4); expect(small.puts).toBe(0);

    const broken = new WideBridge(); broken.failCreate = true;
    const disabled = new HitFeedbackManager({ bridge: broken, theme: SKIN01, settings: { screenShake: false, damageNumbers: false } });
    expect(disabled.fxBackend).toBe('upstream');
    disabled.submit(hit()); disabled.advance(0); expect(disabled.activeFxCount).toBe(1);
    expect(() => disabled.renderWorld(ctx)).not.toThrow();
    expect(disabled.stats.pixelfxDisabled).toBe(true); expect(disabled.activeFxCount).toBe(0); expect(disabled.activeFx()).toEqual([]);
    expect(disabled.fxMemoryBytes).toBe(PIXELFX_SCRATCH_BYTES); expect(broken.puts).toBe(0); expect(disabled.stats.fxStopFades).toBe(0);
    disabled.submit(hit({ tick: 1, hitSeq: 2, targetKey: 'target_b' })); disabled.advance(1);
    expect(disabled.activeFxCount).toBe(0); expect(disabled.stats.fxSpawned).toBe(1); expect(disabled.stats.fxDropped).toBe(0);

    const badPut = new WideBridge(); badPut.failPut = true;
    const putFail = new HitFeedbackManager({ bridge: badPut, theme: SKIN01, settings: { screenShake: false, damageNumbers: false } });
    putFail.submit(hit()); putFail.advance(0 - 0);
    expect(() => putFail.renderWorld(new FakeCtx())).not.toThrow();
    expect(putFail.stats.pixelfxDisabled).toBe(true); expect(putFail.activeFxCount).toBe(0);
  });
});
