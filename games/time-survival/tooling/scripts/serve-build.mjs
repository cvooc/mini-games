/** Minimal local static server for the Cocos Web build (E2E + manual preview). */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(process.argv[3] || join(here, '../../cocos/time-survival/build/web-desktop'));
const port = Number(process.argv[2] || 4173);
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.wasm': 'application/wasm', '.bin': 'application/octet-stream', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.cconb': 'application/octet-stream' };
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const target = resolve(root, '.' + normalize(rel));
    if (target !== root && !target.startsWith(root + sep)) { res.writeHead(403); res.end('forbidden'); return; }
    let data; try { data = await readFile(target); } catch { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': mime[extname(target).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
    res.end(data);
  } catch (e) { res.writeHead(500); res.end(String(e)); }
});
server.listen(port, '127.0.0.1', () => console.log('[serve-build] http://127.0.0.1:' + port + '/ -> ' + root));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
