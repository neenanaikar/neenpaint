// Local server: npm run dev, then http://localhost:8741
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { join, normalize, extname } from 'node:path';
import { handle } from './api/index.js';
const port = process.env.PORT || 8741, types = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml' };
createServer(async (q, s) => {
  const u = new URL(q.url, `http://localhost:${port}`);
  if (u.pathname.startsWith('/api/')) {
    const r = await handle(new Request(u, { method: q.method, headers: q.headers, ...(q.method === 'GET' ? {} : { body: Readable.toWeb(q), duplex: 'half' }) }));
    s.writeHead(r.status, { ...Object.fromEntries(r.headers), ...(r.headers.getSetCookie().length ? { 'set-cookie': r.headers.getSetCookie() } : {}) }); return s.end(Buffer.from(await r.arrayBuffer()));
  }
  const p = normalize(u.pathname === '/' ? '/index.html' : u.pathname);
  if (!/^\/(index\.html|js\/[\w.-]+|art\/[\w.-]+)$/.test(p)) { s.writeHead(404); return s.end(); }
  try { const b = await readFile(join(import.meta.dirname, p)); s.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' }); s.end(b); } catch { s.writeHead(404); s.end(); }
}).listen(port, () => console.log('http://localhost:' + port));
