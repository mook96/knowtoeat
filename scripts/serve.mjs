// Tiny static server for local development: npm run dev
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../site'), port = process.env.PORT || 5173;
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.xml': 'application/xml', '.png': 'image/png' };
http.createServer((q, r) => {
  let p; try { p = decodeURIComponent(new URL(q.url, 'http://x').pathname); } catch { r.writeHead(400).end(); return; }
  const f = path.join(root, p.endsWith('/') ? p + 'index.html' : p);
  if (!f.startsWith(root + path.sep)) { r.writeHead(403).end(); return; }
  const file = fs.existsSync(f) || !fs.existsSync(f + '.html') ? f : f + '.html'; // same short addresses as Cloudflare
  fs.readFile(file, (e, b) => e ? r.writeHead(404).end('Not found') : r.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(b));
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
