/** Minimal local static server for the mobile web build only (E2E + manual preview).
 * The desktop build channel is retired and is never served by this script. */
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, sep } from 'node:path';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const packageRoot = resolve(here, '../..');
const root = join(packageRoot, 'cocos', 'time-survival', 'build', 'web-mobile');
const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log('Usage: node tooling/scripts/serve-build.mjs [port] [--check]');
  console.log('Serves only the mobile web build (web-mobile). Default port: 4173.');
  process.exit(0);
}
const checkOnly = args.includes('--check');
const otherArgs = args.filter((arg) => arg !== '--check');
if (otherArgs.length > 1 || otherArgs.some((arg) => arg.startsWith('-'))) {
  console.error('Usage: node tooling/scripts/serve-build.mjs [port] [--check]');
  console.error('Only the mobile web build is served; a custom root or desktop channel is not accepted.');
  process.exit(2);
}
const portArg = otherArgs[0] ?? '4173';
const port = Number(portArg);
if (!/^\d+$/.test(portArg) || !Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('[serve-build] invalid port: ' + portArg);
  process.exit(2);
}
if (!existsSync(join(root, 'index.html'))) {
  console.error('[serve-build] Missing mobile web build at ' + root + '. Build the web-mobile channel first; desktop output is not served.');
  process.exit(1);
}
if (checkOnly) {
  console.log('[serve-build] check ok: mobile-only channel web-mobile -> ' + root);
  process.exit(0);
}
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.wasm': 'application/wasm', '.bin': 'application/octet-stream', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.cconb': 'application/octet-stream' };
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const target = resolve(root, '.' + rel);
    if (target !== root && !target.startsWith(root + sep)) { res.writeHead(403); res.end('forbidden'); return; }
    let data; try { data = await readFile(target); } catch { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': mime[extname(target).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
    res.end(data);
  } catch (e) { res.writeHead(500); res.end(String(e)); }
});
server.on('error', (err) => {
  const hint = err.code === 'EADDRINUSE' ? ' The port is already in use; stop the old preview/server instead of reusing it.' : '';
  console.error('[serve-build] failed to start: ' + err.message + hint);
  process.exit(1);
});
server.listen(port, '127.0.0.1', () => console.log('[serve-build] mobile-only web-mobile: http://127.0.0.1:' + port + '/ -> ' + root));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
