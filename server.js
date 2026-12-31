// Server tĩnh chạy trên máy, không cần thư viện. Chỉ nghe ở 127.0.0.1.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || process.argv[2] || 8799);
const VIDEOS = path.join(ROOT, 'videos');
const MOUNTS = [
  ['/vendor/', path.join(ROOT, 'node_modules')],
  ['/videos/', VIDEOS],
  ['/', path.join(ROOT, 'public')],
];
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.mp4': 'video/mp4', '.map': 'application/json',
};
const HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
const cleanName = s => path.basename(s).replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/^\.+/, '');

function sendFile(req, res, file) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404).end('Không có file này'); return; }
    const head = { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache', 'accept-ranges': 'bytes' };
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    if (m) {
      const from = Number(m[1]), to = Math.min(m[2] ? Number(m[2]) : st.size - 1, st.size - 1);
      if (from > to) { res.writeHead(416).end(); return; }
      res.writeHead(206, { ...head, 'content-range': `bytes ${from}-${to}/${st.size}`, 'content-length': to - from + 1 });
      fs.createReadStream(file, { start: from, end: to }).pipe(res);
    } else {
      res.writeHead(200, { ...head, 'content-length': st.size });
      fs.createReadStream(file).pipe(res);
    }
  });
}

http.createServer(async (req, res) => {
  try {
    // Chặn trang web khác gọi vào server này
    if (!HOSTS.has(req.headers.host)) { res.writeHead(403).end(); return; }
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      if (!req.headers.origin || !HOSTS.has(new URL(req.headers.origin).host)) { res.writeHead(403).end(); return; }
      const name = cleanName(url.searchParams.get('name') || '');
      if (!name.endsWith('.mp4')) { res.writeHead(400).end('Tên file sai'); return; }
      const file = path.join(VIDEOS, name);
      if (req.method === 'PUT' && url.pathname === '/api/video') {
        fs.mkdirSync(VIDEOS, { recursive: true });
        await pipeline(req, fs.createWriteStream(file));
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ name, folder: VIDEOS }));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/reveal' && fs.existsSync(file)) {
        if (process.platform === 'darwin') execFile('open', ['-R', file], () => {});
        res.writeHead(204).end();
        return;
      }
      res.writeHead(404).end();
      return;
    }
    let p = decodeURIComponent(url.pathname);
    if (p === '/') p = '/index.html';
    const [prefix, dir] = MOUNTS.find(([x]) => p.startsWith(x));
    const file = path.resolve(dir, p.slice(prefix.length));
    if (!file.startsWith(dir + path.sep)) { res.writeHead(403).end(); return; }
    sendFile(req, res, file);
  } catch (e) {
    if (!res.headersSent) res.writeHead(500);
    res.end(String(e.message || e));
  }
}).listen(PORT, '127.0.0.1', () => console.log(`Mở http://localhost:${PORT}`));
