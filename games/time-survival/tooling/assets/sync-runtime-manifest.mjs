/**
 * Keep tooling/assets/runtime-manifest.json in lockstep with the single binding source
 * (cocos/time-survival/assets/scripts/graphics/registry.ts).
 *
 * Run: node tooling/assets/sync-runtime-manifest.mjs [--check]
 * --check exits 1 when the manifest is stale without writing.
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { REQUIRED_RUNTIME_QUERY_IDS } from '../../cocos/time-survival/assets/scripts/graphics/registry.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const MANIFEST_PATH = path.join(HERE, 'runtime-manifest.json');
const DEFAULT_DESCRIPTION = 'Stable query_id whitelist converted into the compact runtime pixel atlas. Selection only; no design metadata is copied into runtime output.';

export function buildRuntimeManifest(queryIds = REQUIRED_RUNTIME_QUERY_IDS, description = DEFAULT_DESCRIPTION) {
  return { schemaVersion: 1, description, queryIds: [...queryIds].sort() };
}

export async function syncRuntimeManifest(options = {}) {
  const manifestPath = options.manifestPath ?? MANIFEST_PATH;
  let description = DEFAULT_DESCRIPTION;
  try {
    const current = JSON.parse(await readFile(manifestPath, 'utf8'));
    if (typeof current?.description === 'string') description = current.description;
  } catch { /* first generation */ }
  const manifest = buildRuntimeManifest(REQUIRED_RUNTIME_QUERY_IDS, description);
  const next = JSON.stringify(manifest, null, 2) + '\n';
  const previous = await readFile(manifestPath, 'utf8').catch(() => null);
  if (options.check === true) return { manifestPath, manifest, changed: previous !== next };
  await writeFile(manifestPath, next, 'utf8');
  return { manifestPath, manifest, changed: previous !== next };
}

async function main() {
  const check = process.argv.includes('--check');
  const result = await syncRuntimeManifest({ check });
  const count = result.manifest.queryIds.length;
  if (check && result.changed) {
    console.error('runtime manifest is stale: run node tooling/assets/sync-runtime-manifest.mjs (' + count + ' ids expected)');
    return 1;
  }
  console.log((check ? 'runtime manifest up to date: ' : 'runtime manifest written: ') + count + ' query ids -> ' + result.manifestPath);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => { if (code !== 0) process.exitCode = code; }).catch((error) => { console.error(error); process.exitCode = 1; });
}
