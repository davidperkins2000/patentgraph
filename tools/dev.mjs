// Dev server: static files + live reload + corpus manifest. `npm run dev` then open http://localhost:8080/?corpus=1
import http from 'node:http';
import { readFileSync, existsSync, statSync, readdirSync, watch } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.sql': 'text/plain', '.pdf': 'application/pdf' };
export function startServer(port = 8080) {
  const clients = new Set();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/__reload') { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' }); res.write('\n'); clients.add(res); req.on('close', () => clients.delete(res)); return; }
    if (url.pathname === '/__manifest') {
      const files = existsSync('test/real') ? readdirSync('test/real').filter(f => /\.pdf$/i.test(f)).sort() : [];
      res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(files.map(f => ({ name: f, url: '/test/real/' + encodeURIComponent(f) }))));
    }
    const rel = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[\/\\])+/, '');
    let file = join(process.cwd(), rel === '/' ? 'index.html' : rel);
    if (!existsSync(file) || statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(readFileSync(file));
  });
  let t;
  for (const p of ['src', '.']) watch(p, { recursive: p === 'src' }, (ev, f) => {
    if (p === '.' && !/^(index\.html|app\.css|schema\.sql)$/.test(f || '')) return;
    clearTimeout(t); t = setTimeout(() => clients.forEach(c => c.write('data: reload\n\n')), 120);
  });
  return new Promise(res => server.listen(port, () => res(server)));
}
if (process.argv[1].endsWith('dev.mjs')) { const port = Number(process.env.PORT) || 8080; await startServer(port); console.log(`http://localhost:${port}/?corpus=1   (live reload on; Ctrl-C to stop)`); }
