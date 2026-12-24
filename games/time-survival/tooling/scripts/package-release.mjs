/** Package the completed Cocos web-mobile export for release.
 * Mobile-only policy (docs/22): desktop packages are retired and must never
 * be produced, re-used, or listed as current deliverables. */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const packageRoot = resolve(here, '../..');
const CHANNEL = 'web-mobile';
const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log('Usage: node tooling/scripts/package-release.mjs web-mobile [--dry-run]');
  console.log('Packages only the Cocos web-mobile build. The desktop channel is retired.');
  process.exit(0);
}
const dryRun = args.includes('--dry-run');
const positional = args.filter((arg) => arg !== '--dry-run');
const unknownFlags = positional.filter((arg) => arg.startsWith('-'));
if (unknownFlags.length > 0 || positional.length !== 1 || positional[0] !== CHANNEL) {
  const requested = positional.find((arg) => !arg.startsWith('-'));
  if (requested && /desktop/i.test(requested)) {
    console.error('[package-release] web-desktop is retired: desktop packages are not deliverables. Use only web-mobile.');
  } else {
    console.error('Usage: node tooling/scripts/package-release.mjs web-mobile [--dry-run]');
  }
  process.exit(2);
}
const sourceDir = join(packageRoot, 'cocos', 'time-survival', 'build', CHANNEL);
const distDir = join(packageRoot, 'dist');
const outDir = join(distDir, CHANNEL);
const zipPath = join(distDir, `time-survival-${CHANNEL}.zip`);
const manifestPath = join(distDir, 'release-manifest.json');
const legacyDesktopPaths = [join(distDir, 'web-desktop'), join(distDir, 'time-survival-web-desktop.zip')];
if (!existsSync(join(sourceDir, 'index.html'))) throw new Error(`Missing Cocos web-mobile build at ${sourceDir}. Build the web-mobile channel first; desktop output is not accepted.`);

function filesUnder(dir, base = dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const absolute = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(absolute, base));
    else if (entry.isFile()) out.push({ absolute, relative: relative(base, absolute).split(sep).join('/'), bytes: statSync(absolute).size });
  }
  return out;
}
function sha256(path) { return createHash('sha256').update(readFileSync(path)).digest('hex'); }

// Small ZIP writer (PKZIP 2.0 deflate, UTF-8 names). No shell or external zip tool is needed.
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC_TABLE[n] = c >>> 0; }
function crc32(data) { let c = 0xffffffff; for (const byte of data) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
// Fixed DOS timestamp keeps the archive reproducible for identical build bytes (2026-12-23 00:00).
const DOS_TIME = 0;
const DOS_DATE = ((2026 - 1980) << 9) | (12 << 5) | 23;
function createZip(files) {
  const locals = []; const centrals = []; let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.relative, 'utf8');
    const data = readFileSync(file.absolute);
    const compressed = deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
    local.writeUInt16LE(DOS_TIME, 10); local.writeUInt16LE(DOS_DATE, 12); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10); central.writeUInt16LE(DOS_TIME, 12); central.writeUInt16LE(DOS_DATE, 14); central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, compressed); centrals.push(central, name);
    offset += local.length + name.length + compressed.length;
  }
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

const sourceFiles = filesUnder(sourceDir);
if (sourceFiles.length === 0) throw new Error('Build contains no files');
const sourceBytes = sourceFiles.reduce((sum, f) => sum + f.bytes, 0);
if (dryRun) {
  console.log(`[package-release] dry-run ${CHANNEL} (mobile-only): ${sourceFiles.length} files, ${sourceBytes} bytes; no files written`);
  if (existsSync(manifestPath)) {
    try {
      const previous = JSON.parse(readFileSync(manifestPath, 'utf8'));
      const channels = previous && previous.channels ? Object.keys(previous.channels) : [];
      console.log(`[package-release] dry-run manifest channels would become [${CHANNEL}] (currently [${channels.join(', ')}])`);
    } catch { console.log('[package-release] dry-run existing manifest is unreadable and would be rebuilt cleanly'); }
  }
  const leftovers = legacyDesktopPaths.filter((path) => existsSync(path)).map((path) => relative(packageRoot, path).split(sep).join('/'));
  if (leftovers.length) console.log(`[package-release] dry-run would remove retired desktop deliverables: ${leftovers.join(', ')}`);
  process.exit(0);
}
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
for (const file of sourceFiles) {
  const dest = join(outDir, ...file.relative.split('/'));
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(file.absolute, dest);
}
const outputFiles = filesUnder(outDir);
const copiedMismatch = sourceFiles.filter((file, i) => file.relative !== outputFiles[i]?.relative || file.bytes !== outputFiles[i]?.bytes || sha256(file.absolute) !== sha256(outputFiles[i].absolute));
if (copiedMismatch.length) throw new Error('Copied release differs from Cocos output: ' + copiedMismatch.map(f => f.relative).join(','));

if (existsSync(zipPath)) rmSync(zipPath, { force: true });
const archive = createZip(outputFiles);
writeFileSync(zipPath, archive);

// Desktop deliverables from the retired channel must not remain beside the mobile package.
for (const legacyPath of legacyDesktopPaths) {
  if (!existsSync(legacyPath)) continue;
  rmSync(legacyPath, { recursive: true, force: true });
  console.log(`[package-release] removed retired desktop deliverable ${relative(packageRoot, legacyPath).split(sep).join('/')}`);
}
const desktopLeftovers = readdirSync(distDir).filter((name) => /desktop/i.test(name));
if (desktopLeftovers.length > 0) throw new Error('Desktop deliverables must not remain in dist: ' + desktopLeftovers.join(', '));

// New manifests are mobile-only: legacy manifest channels (including web-desktop) are not carried forward.
const manifest = {
  schemaVersion: 2,
  generator: 'tooling/scripts/package-release.mjs',
  channelPolicy: 'mobile-only',
  retiredChannels: ['web-desktop'],
  channels: {},
};
const pkg = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8'));
manifest.channels[CHANNEL] = {
  packagedAt: new Date().toISOString(),
  source: `cocos/time-survival/build/${CHANNEL}`,
  directory: `dist/${CHANNEL}`,
  zip: `dist/time-survival-${CHANNEL}.zip`,
  packageVersion: pkg.version,
  fileCount: outputFiles.length,
  bytes: outputFiles.reduce((sum, f) => sum + f.bytes, 0),
  zipBytes: statSync(zipPath).size,
  zipSha256: sha256(zipPath),
  files: outputFiles.map(f => ({ path: f.relative, bytes: f.bytes, sha256: sha256(f.absolute) })),
};
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
const entry = manifest.channels[CHANNEL];
console.log(`[package-release] ${CHANNEL} (mobile-only): ${entry.fileCount} files, ${entry.bytes} bytes -> ${entry.zip} (${entry.zipBytes} bytes)`);
console.log(`[package-release] zip sha256 ${entry.zipSha256}`);
console.log(`[package-release] manifest ${relative(packageRoot, manifestPath)} updated; active channels: ${Object.keys(manifest.channels).join(', ')}`);
