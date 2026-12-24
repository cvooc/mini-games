/** Package a completed Cocos Web export for release: copy, checksum manifest and zip. */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const packageRoot = resolve(here, '../..');
const validChannels = new Set(['web-desktop', 'web-mobile']);
const channel = process.argv[2];
if (!validChannels.has(channel)) {
  console.error('Usage: node tooling/scripts/package-release.mjs <web-desktop|web-mobile>');
  process.exit(2);
}
const sourceDir = join(packageRoot, 'cocos', 'time-survival', 'build', channel);
const outDir = join(packageRoot, 'dist', channel);
const zipPath = join(packageRoot, 'dist', `time-survival-${channel}.zip`);
const manifestPath = join(packageRoot, 'dist', 'release-manifest.json');
if (!existsSync(join(sourceDir, 'index.html'))) throw new Error(`Missing Cocos build at ${sourceDir}`);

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

let manifest = { schemaVersion: 1, generator: 'tooling/scripts/package-release.mjs', channels: {} };
if (existsSync(manifestPath)) {
  try { const previous = JSON.parse(readFileSync(manifestPath, 'utf8')); if (previous?.schemaVersion === 1 && previous.channels) manifest = previous; } catch { /* regenerate a clean manifest */ }
}
const pkg = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8'));
manifest.channels[channel] = {
  packagedAt: new Date().toISOString(),
  source: `cocos/time-survival/build/${channel}`,
  directory: `dist/${channel}`,
  zip: `dist/time-survival-${channel}.zip`,
  packageVersion: pkg.version,
  fileCount: outputFiles.length,
  bytes: outputFiles.reduce((sum, f) => sum + f.bytes, 0),
  zipBytes: statSync(zipPath).size,
  zipSha256: sha256(zipPath),
  files: outputFiles.map(f => ({ path: f.relative, bytes: f.bytes, sha256: sha256(f.absolute) })),
};
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
const entry = manifest.channels[channel];
console.log(`[package-release] ${channel}: ${entry.fileCount} files, ${entry.bytes} bytes -> ${entry.zip} (${entry.zipBytes} bytes)`);
console.log(`[package-release] zip sha256 ${entry.zipSha256}`);
console.log(`[package-release] manifest ${relative(packageRoot, manifestPath)} updated`);
