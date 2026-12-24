/**
 * Structural guard for the procedural audio contract: code-only sources, no
 * audio files or asset entries, and no hidden browser/timer/random/platform
 * dependencies in the runtime audio directory.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
const GAME_ROOT = resolve(HERE, '../../..');
const PROJECT_ROOT = resolve(GAME_ROOT, 'cocos/time-survival');
const ASSETS_DIR = resolve(PROJECT_ROOT, 'assets');
const AUDIO_DIR = resolve(ASSETS_DIR, 'scripts/audio');

const AUDIO_EXTENSIONS = new Set([
  '.wav', '.wave', '.mp3', '.ogg', '.oga', '.opus', '.m4a', '.aac', '.flac', '.alac',
  '.aif', '.aiff', '.wma', '.amr', '.caf', '.mid', '.midi', '.weba', '.spx',
]);
const SKIP_DIRS = new Set(['node_modules', '.git', 'library', 'temp', 'local', 'build', 'profiles', 'extensions', '.creator', '.work', '.cache']);
// MIDI/MID are covered by AUDIO_EXTENSIONS (file names). They are omitted from prose/code
// scanning because `note.midi` is a pitch property, not an audio file reference.
const AUDIO_FILE_REF = /\.(?:wav|wave|mp3|ogg|oga|opus|m4a|aac|flac|alac|aiff?|wma|amr|caf|weba|spx)\b/i;
const AUDIO_ASSET_MARKER = /AudioClip|AudioSource|db:\/\/assets\/(?:[^"']*\/)?(?:audio|sound|music|bgm|sfx)(?:\/|["'])|assets\/(?:audio|sound|music|bgm|sfx)\//i;

function walk(dir: string, skipGenerated: boolean): string[] {
  const out: string[] = [];
  const entries = readdirSync(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (skipGenerated && entry.isDirectory() && SKIP_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, skipGenerated));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function rel(base: string, file: string): string {
  return relative(base, file).replace(/\\/g, '/');
}

function read(file: string): string {
  return readFileSync(file, 'utf8');
}

describe('procedural audio guard', () => {
  it('keeps scripts/audio code-only (TypeScript sources plus Cocos .meta files)', () => {
    expect(existsSync(AUDIO_DIR)).toBe(true);
    const files = walk(AUDIO_DIR, false);
    const sources = files.filter((f) => f.endsWith('.ts') && !f.endsWith('.d.ts'));
    expect(sources.length).toBeGreaterThanOrEqual(27);
    const unexpected = files.filter((f) => {
      const path = rel(AUDIO_DIR, f);
      if (/\.ts$/.test(path) || /\.ts\.meta$/.test(path)) return false;
      // Cocos also writes one <folder>.meta beside each subfolder; allow only that exact shape.
      if (/^[^/]+\.meta$/.test(path)) {
        const folder = resolve(AUDIO_DIR, path.slice(0, -'.meta'.length));
        return !(existsSync(folder) && statSync(folder).isDirectory());
      }
      return true;
    }).map((f) => rel(AUDIO_DIR, f));
    expect(unexpected, unexpected.join('\n')).toEqual([]);
    const audioLooking = files.filter((f) => AUDIO_EXTENSIONS.has(extname(f).toLowerCase()));
    expect(audioLooking).toEqual([]);
    // Core entry points are real modules, not placeholders or generated blobs.
    for (const name of ['index.ts', 'engine.ts', 'backend.ts', 'contract.ts', 'limits.ts', 'cache.ts', 'dsp/synth.ts', 'music/tracks.ts', 'ambience/beds.ts']) {
      expect(existsSync(resolve(AUDIO_DIR, name)), name).toBe(true);
    }
    const lineCounts = sources.map((f) => read(f).split(/\r?\n/).length);
    expect(lineCounts.reduce((a, b) => a + b, 0)).toBeGreaterThan(2000);
  });

  it('has zero audio files anywhere in authored game files', () => {
    const files = walk(GAME_ROOT, true);
    const audioFiles = files.filter((f) => AUDIO_EXTENSIONS.has(extname(f).toLowerCase())).map((f) => rel(GAME_ROOT, f));
    expect(audioFiles).toEqual([]);
    // The only legitimate directory called audio is the TypeScript implementation folder.
    const namedAudio = files
      .map((f) => rel(GAME_ROOT, f))
      .filter((f) => /(?:^|\/)(audio|sounds?|bgm|music|sfx)(?:\/|\.)/i.test(f))
      .filter((f) => !f.startsWith('cocos/time-survival/assets/scripts/audio/'))
      .filter((f) => !f.startsWith('tooling/tests/audio/'))
      // Cocos folder metadata beside the implementation folder is not an audio asset.
      .filter((f) => f !== 'cocos/time-survival/assets/scripts/audio.meta');
    expect(namedAudio).toEqual([]);
    expect(existsSync(resolve(ASSETS_DIR, 'audio'))).toBe(false);
    expect(existsSync(resolve(ASSETS_DIR, 'resources/audio'))).toBe(false);
  });

  it('adds no audio clips or audio asset manifests to Cocos assets and settings', () => {
    const files = walk(ASSETS_DIR, false);
    const descriptorExt = new Set(['.json', '.scene', '.prefab', '.anim', '.mtl', '.effect', '.pmtl', '.plist', '.atlas', '.fnt', '.labelatlas']);
    const inspected = files.filter((f) => {
      const r = rel(ASSETS_DIR, f);
      if (r.startsWith('scripts/')) return false; // source text is checked separately below
      return descriptorExt.has(extname(f).toLowerCase()) || f.endsWith('.meta');
    });
    // The project does have serialized assets; this guard is not vacuously passing.
    expect(inspected.length).toBeGreaterThan(0);
    const hits: string[] = [];
    for (const file of inspected) {
      const text = read(file);
      const m = text.match(AUDIO_FILE_REF) ?? text.match(AUDIO_ASSET_MARKER);
      if (m) hits.push(`${rel(ASSETS_DIR, file)}: ${m[0]}`);
    }
    expect(hits).toEqual([]);
    const settingsDir = resolve(PROJECT_ROOT, 'settings');
    const configs = [resolve(PROJECT_ROOT, 'package.json'), ...walk(settingsDir, false).filter((f) => f.endsWith('.json'))];
    expect(configs.length).toBeGreaterThan(0);
    for (const file of configs) {
      const text = read(file);
      expect(AUDIO_FILE_REF.test(text), rel(PROJECT_ROOT, file)).toBe(false);
      expect(AUDIO_ASSET_MARKER.test(text), rel(PROJECT_ROOT, file)).toBe(false);
    }
  });

  it('keeps runtime audio free of DOM/shell globals, wall clocks, ambient random, timers and dynamic code', () => {
    const files = walk(AUDIO_DIR, false).filter((f) => f.endsWith('.ts'));
    const rules: Array<{ label: string; pattern: RegExp }> = [
      { label: 'DOM or shell global', pattern: /\b(?:window|document|globalThis|navigator|localStorage|sessionStorage|indexedDB|XMLHttpRequest|WebSocket|fetch|Worker|requestAnimationFrame|cancelAnimationFrame|queueMicrotask|structuredClone)\b/ },
      { label: 'bare self reference', pattern: /(?<![.\w])self\b/ },
      { label: 'timer', pattern: /\b(?:setTimeout|clearTimeout|setInterval|clearInterval)\b/ },
      { label: 'wall clock', pattern: /\bDate\b|performance\s*\.\s*now/ },
      { label: 'ambient randomness', pattern: /Math\s*\.\s*random|crypto\s*\.\s*getRandomValues/ },
      { label: 'network or object URL', pattern: /\bhttps?:\/\/|createObjectURL|XMLHttpRequest|navigator\s*\.\s*sendBeacon|WebSocket/ },
      { label: 'dynamic import or module require', pattern: /\bimport\s*\(|\brequire\s*\(/ },
      { label: 'eval/new Function', pattern: /(?<![.\w])eval\s*\(|\bnew\s+Function\b/ },
      { label: 'forbidden audio API', pattern: /AudioWorklet|OfflineAudioContext|ScriptProcessor|decodeAudioData|createScriptProcessor|createMediaElementSource|new\s+Audio\s*\(|webkitAudioContext/ },
      { label: 'constructed AudioContext', pattern: /\bnew\s+(?:[A-Za-z_$][\w$]*\.)?AudioContext\b/ },
      { label: 'platform SDK global', pattern: /\b(?:wx|tt|my|qq)\s*\.\s*[A-Za-z_$]/ },
      { label: 'audio file or data URI reference', pattern: /\.(?:wav|mp3|ogg|oga|opus|m4a|aac|flac|alac|aiff?|wma|amr|caf|weba|spx)\b|data:audio|audio\/(?:mpeg|wav|wave|ogg|flac|aac|mp4|opus|webm)/i },
    ];
    const violations: string[] = [];
    for (const file of files) {
      const text = read(file);
      for (const rule of rules) {
        const re = new RegExp(rule.pattern.source, rule.pattern.flags.includes('g') ? rule.pattern.flags : `${rule.pattern.flags}g`);
        for (const match of text.matchAll(re)) violations.push(`${rel(AUDIO_DIR, file)}: ${rule.label}: ${match[0]}`);
      }
    }
    expect(violations, violations.join('\n')).toEqual([]);
    // No runtime package dependency or Node builtin leaks into the pure audio module graph.
    const externalImports: string[] = [];
    for (const file of files) {
      const text = read(file);
      for (const match of text.matchAll(/\bfrom\s+['"]([^'"]+)['"]|\bimport\s+['"]([^'"]+)['"]/g)) {
        const spec = match[1] ?? match[2] ?? '';
        if (!spec.startsWith('./') && !spec.startsWith('../')) externalImports.push(`${rel(AUDIO_DIR, file)} -> ${spec}`);
      }
    }
    expect(externalImports).toEqual([]);
  });

  it('keeps the engine backend-agnostic and the web adapter on the injectable minimal context', () => {
    const engine = read(resolve(AUDIO_DIR, 'engine.ts'));
    // Ignore documentation comments; scan executable text only. The engine only talks to the port.
    const engineCode = engine.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    expect(engineCode).not.toMatch(/from\s+['"]\.\/backends/);
    for (const forbidden of ['createWebAudioBackend', 'createWechatAudioBackend', 'createDouyinAudioBackend', 'AudioContextLike', 'createBufferSource', 'createGain', '.createBuffer']) {
      expect(engineCode.includes(forbidden), forbidden).toBe(false);
    }
    expect(engineCode).toMatch(/createBackend/);
    expect(engineCode).toMatch(/\.nowSec\(\)/);
    // Determinism sources are named and seedable rather than drawn from ambient randomness.
    for (const file of ['music/tracks.ts', 'ambience/beds.ts', 'dsp/prng.ts']) {
      const text = read(resolve(AUDIO_DIR, file));
      expect(text, file).toMatch(/seed/);
    }
    const web = read(resolve(AUDIO_DIR, 'backends/web.ts'));
    expect(web).toMatch(/context:\s*AudioContextLike/);
    expect(web).toMatch(/context\.createBuffer\s*\(/);
    expect(web).toMatch(/createBufferSource\s*\(/);
    expect(web).toMatch(/createGain\s*\(/);
    expect(web).toMatch(/copyToChannel\s*\(|getChannelData\s*\(/);
    // Platform adapters are thin wrappers over injected contexts and declare only capability metadata.
    const wechat = read(resolve(AUDIO_DIR, 'backends/wechat.ts'));
    const douyin = read(resolve(AUDIO_DIR, 'backends/douyin.ts'));
    expect(wechat).toMatch(/createWechatAudioBackend/);
    expect(douyin).toMatch(/createDouyinAudioBackend/);
    expect(wechat).not.toMatch(/wx\s*\.\s*[A-Za-z_$]/);
    expect(douyin).not.toMatch(/tt\s*\.\s*[A-Za-z_$]/);
    // No test or helper writes audio artifacts: the only files here are TS sources.
    const testDir = HERE;
    const testFiles = walk(testDir, false).map((f) => rel(testDir, f));
    expect(testFiles.filter((f) => AUDIO_EXTENSIONS.has(extname(f).toLowerCase()))).toEqual([]);
  });
});
