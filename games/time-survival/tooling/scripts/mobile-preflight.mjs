#!/usr/bin/env node
/** Mobile-only pipeline preflight (docs/22 §8).
 * Verifies package scripts, the Playwright mobile portrait/touch matrix, the
 * fixed web-mobile static server, and (unless --config-only) the packaged
 * mobile deliverable. It never launches a browser, Cocos Creator, or a server. */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const packageRoot = resolve(here, '../..');
const configOnly = process.argv.slice(2).includes('--config-only');
const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log('Usage: node tooling/scripts/mobile-preflight.mjs [--config-only]');
  console.log('Checks the mobile-only test/release pipeline. --config-only skips packaged artifact checks.');
  process.exit(0);
}
const unknownArgs = args.filter((arg) => arg !== '--config-only');
if (unknownArgs.length > 0) {
  console.error('[mobile-preflight] unknown arguments: ' + unknownArgs.join(' '));
  console.error('Usage: node tooling/scripts/mobile-preflight.mjs [--config-only]');
  process.exit(2);
}

const errors = [];
const notes = [];
let checks = 0;
function check(condition, message) { checks += 1; if (!condition) errors.push(message); return Boolean(condition); }
function sha256File(filePath) { return createHash('sha256').update(readFileSync(filePath)).digest('hex'); }
function filesUnder(dir, base = dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const absolute = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(absolute, base));
    else if (entry.isFile()) out.push({ absolute, relative: relative(base, absolute).split(sep).join('/'), bytes: statSync(absolute).size });
  }
  return out;
}

// 1. package.json: no desktop entry points remain, and the mobile commands are present.
let pkg = null;
try { pkg = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8')); }
catch (error) { errors.push('package.json cannot be parsed: ' + error.message); }
const scripts = pkg?.scripts ?? {};
for (const [name, command] of Object.entries(scripts)) {
  check(!/desktop/i.test(name) && !/web-desktop/i.test(String(command)), `package.json exposes a desktop command: ${name} = ${command}`);
}
check(pkg?.scripts?.['package:web-mobile'] === 'node tooling/scripts/package-release.mjs web-mobile', 'package:web-mobile must call the mobile-only packager');
check(pkg?.scripts?.['serve:build'] === 'node tooling/scripts/serve-build.mjs', 'serve:build must call the mobile-only server');
check(pkg?.scripts?.['preflight:mobile'] === 'node tooling/scripts/mobile-preflight.mjs', 'preflight:mobile must call this preflight script');
check(typeof pkg?.scripts?.e2e === 'string' && pkg.scripts.e2e.includes('tooling/playwright.config.ts'), 'e2e must use tooling/playwright.config.ts');

// 2. Playwright config: only phone portrait, touch, DPR>=2 projects; no stale-server reuse.
let config = null;
const configPath = join(packageRoot, 'tooling', 'playwright.config.ts');
try {
  const loaded = await import(pathToFileURL(configPath).href + '?preflight=' + Date.now());
  config = loaded.default;
} catch (error) { errors.push('cannot import tooling/playwright.config.ts: ' + (error?.stack || error)); }
const REQUIRED_VIEWPORTS = new Map([['360x740', 2], ['390x844', 2], ['430x932', 2]]);
let projectSummary = 'unavailable';
if (config) {
  const baseUse = config.use ?? {};
  check(baseUse.hasTouch === true, 'Playwright default use.hasTouch must be true');
  check(baseUse.isMobile === true, 'Playwright default use.isMobile must be true');
  check(!/web-desktop|desktop/i.test(String(baseUse.baseURL ?? '')), 'Playwright baseURL must not target a desktop channel');
  const projects = Array.isArray(config.projects) ? config.projects : [];
  check(projects.length > 0, 'Playwright config must declare mobile projects');
  const found = new Set();
  const summaries = [];
  for (const project of projects) {
    const name = String(project?.name ?? '<unnamed>');
    const use = { ...baseUse, ...(project?.use ?? {}) };
    const viewport = use.viewport;
    const width = viewport?.width; const height = viewport?.height;
    const validViewport = Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0;
    check(validViewport, `Playwright project ${name}: viewport must have integer width/height`);
    if (validViewport) {
      check(width < height, `Playwright project ${name}: viewport ${width}x${height} must be portrait`);
      check(width >= 320 && width <= 480, `Playwright project ${name}: viewport width ${width} is not a phone portrait width (320-480)`);
      found.add(`${width}x${height}`);
      summaries.push(`${width}x${height}@${use.deviceScaleFactor ?? '?'}x`);
    }
    check(use.hasTouch === true, `Playwright project ${name}: hasTouch must be true`);
    check(use.isMobile === true, `Playwright project ${name}: isMobile must be true`);
    check(Number(use.deviceScaleFactor) >= 2, `Playwright project ${name}: deviceScaleFactor must be >= 2`);
    check(!/desktop|mouse/i.test(name), `Playwright project ${name}: desktop/mouse project name is not allowed in the mobile matrix`);
  }
  for (const [viewport] of REQUIRED_VIEWPORTS) check(found.has(viewport), `Playwright config is missing required mobile viewport ${viewport}`);
  projectSummary = summaries.join(', ') || 'none';
  const externalBaseURL = process.env.PW_BASE_URL?.trim() || '';
  if (externalBaseURL) notes.push('PW_BASE_URL is set; local webServer is intentionally bypassed and the supplied URL must serve the web-mobile build');
  const servers = config.webServer ? (Array.isArray(config.webServer) ? config.webServer : [config.webServer]) : [];
  if (!externalBaseURL) {
    check(servers.length === 1, 'Playwright must start exactly one local mobile static server by default');
    for (const server of servers) {
      check(String(server.command ?? '').includes('serve-build.mjs'), 'Playwright webServer must use tooling/scripts/serve-build.mjs');
      check(!/desktop/i.test(String(server.command ?? '')) && !/desktop/i.test(String(server.url ?? '')), 'Playwright default server must not use a desktop command or URL');
      check(server.reuseExistingServer === false, 'Playwright webServer.reuseExistingServer must be false to avoid stale preview reuse');
    }
  }
}

// 3. Fixed server source is mobile-only.
const servePath = join(packageRoot, 'tooling', 'scripts', 'serve-build.mjs');
if (existsSync(servePath)) {
  const serveSource = readFileSync(servePath, 'utf8');
  check(serveSource.includes("'web-mobile'") && serveSource.includes("'cocos'"), 'serve-build.mjs must target the fixed web-mobile build directory');
  check(!serveSource.includes('web-desktop'), 'serve-build.mjs must not expose a web-desktop serving path');
} else { errors.push('missing tooling/scripts/serve-build.mjs'); }

// 4. Release artifacts. The manifest must be mobile-only and match the files on disk.
let packageSummary = 'skipped (config-only)';
if (!configOnly) {
  const distDir = join(packageRoot, 'dist');
  const manifestPath = join(distDir, 'release-manifest.json');
  const mobileBuildIndex = join(packageRoot, 'cocos', 'time-survival', 'build', 'web-mobile', 'index.html');
  check(existsSync(mobileBuildIndex), 'missing web-mobile build index: build the mobile channel in Cocos Creator first');
  let manifest = null;
  if (!existsSync(manifestPath)) errors.push('missing dist/release-manifest.json: run pnpm run package:web-mobile after building web-mobile');
  else {
    try { manifest = JSON.parse(readFileSync(manifestPath, 'utf8')); }
    catch (error) { errors.push('dist/release-manifest.json cannot be parsed: ' + error.message); }
  }
  if (manifest) {
    check(manifest.schemaVersion === 2, `release manifest schemaVersion must be 2 (mobile-only), found ${manifest.schemaVersion}`);
    check(manifest.channelPolicy === 'mobile-only', 'release manifest channelPolicy must be mobile-only');
    const channels = Object.keys(manifest.channels ?? {});
    check(channels.length === 1 && channels[0] === 'web-mobile', `release manifest active channels must be only web-mobile; found [${channels.join(', ')}]`);
    check(!channels.some((channel) => /desktop/i.test(channel)), 'release manifest still lists a desktop channel; run pnpm run package:web-mobile to replace it');
    const entry = manifest.channels?.['web-mobile'];
    if (check(Boolean(entry), 'release manifest has no web-mobile channel entry')) {
      check(entry.source === 'cocos/time-survival/build/web-mobile', 'web-mobile manifest source must be the web-mobile build');
      check(entry.directory === 'dist/web-mobile', 'web-mobile manifest directory must be dist/web-mobile');
      check(entry.zip === 'dist/time-survival-web-mobile.zip', 'web-mobile manifest zip must be dist/time-survival-web-mobile.zip');
      const zipPath = join(distDir, 'time-survival-web-mobile.zip');
      if (check(existsSync(zipPath), 'missing dist/time-survival-web-mobile.zip')) {
        check(statSync(zipPath).size === entry.zipBytes, `mobile zip size mismatch: ${statSync(zipPath).size} vs manifest ${entry.zipBytes}`);
        check(sha256File(zipPath) === entry.zipSha256, 'mobile zip SHA-256 differs from manifest');
      }
      const dirPath = join(distDir, 'web-mobile');
      if (check(existsSync(dirPath) && statSync(dirPath).isDirectory(), 'missing dist/web-mobile directory')) {
        const actualFiles = filesUnder(dirPath);
        const actualBytes = actualFiles.reduce((sum, file) => sum + file.bytes, 0);
        check(actualFiles.length === entry.fileCount, `dist/web-mobile file count ${actualFiles.length} vs manifest ${entry.fileCount}`);
        check(actualBytes === entry.bytes, `dist/web-mobile bytes ${actualBytes} vs manifest ${entry.bytes}`);
        const listed = Array.isArray(entry.files) ? entry.files : [];
        check(listed.length === actualFiles.length, 'manifest files list length differs from dist/web-mobile');
        const actualByPath = new Map(actualFiles.map((file) => [file.relative, file]));
        let bad = 0;
        for (const item of listed) {
          const actual = actualByPath.get(item.path);
          if (!actual || actual.bytes !== item.bytes || sha256File(actual.absolute) !== item.sha256) bad += 1;
        }
        check(bad === 0, `${bad} dist/web-mobile file(s) differ from the manifest`);
        packageSummary = `${actualFiles.length} files, ${actualBytes} bytes, zip ${entry.zipBytes} bytes`;
      }
    }
  }
  if (existsSync(distDir)) {
    const entries = readdirSync(distDir);
    const desktopEntries = entries.filter((name) => /desktop/i.test(name));
    check(desktopEntries.length === 0, `retired desktop deliverables remain in dist: ${desktopEntries.join(', ')}; run pnpm run package:web-mobile`);
    const zips = entries.filter((name) => name.toLowerCase().endsWith('.zip'));
    check(zips.length === 1 && zips[0] === 'time-survival-web-mobile.zip', `dist must contain only time-survival-web-mobile.zip; found [${zips.join(', ')}]`);
  }
}

if (errors.length > 0) {
  for (const message of errors) console.error('[mobile-preflight] FAIL: ' + message);
  console.error(`[mobile-preflight] ${errors.length} failed check(s) out of ${checks}`);
  process.exit(1);
}
for (const note of notes) console.log('[mobile-preflight] INFO: ' + note);
console.log(`[mobile-preflight] PASS${configOnly ? ' (config-only)' : ''}: ${checks} checks; mobile projects: ${projectSummary}; package: ${packageSummary}`);
