/** 게임 화면과 대전 서버를 한 프로그램으로 띄운다. */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Hub, type Conn } from './hub.ts';

const PORT = Number(process.env.PORT ?? 8787);
const ROOT = normalize(join(fileURLToPath(import.meta.url), '..', '..', 'dist'));
const TYPE: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml', '.png': 'image/png' };
const hub = new Hub();

const http = createServer(async (req, res) => {
  const end = (code: number, text: string) => { res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8' }); res.end(text); };
  if (req.method !== 'GET' && req.method !== 'HEAD') return end(405, 'method not allowed');
  let path: string;
  try { path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname); } catch { return end(400, 'bad request'); }
  if (path === '/health') return end(200, 'ok');
  const file = normalize(join(ROOT, path === '/' ? 'index.html' : path));
  if (!file.startsWith(ROOT + sep)) return end(403, 'forbidden');
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) return end(404, 'not found');
  res.writeHead(200, {
    'content-type': TYPE[extname(file)] ?? 'application/octet-stream', 'content-length': info.size, 'x-content-type-options': 'nosniff',
    'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  if (req.method === 'HEAD') return res.end();
  createReadStream(file).on('error', () => res.destroy()).pipe(res);
});

const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 8 * 1024 });
const alive = new WeakSet<object>();
wss.on('connection', (ws) => {
  const conn: Conn = { send: (m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); }, close: () => ws.close() };
  alive.add(ws);
  ws.on('pong', () => alive.add(ws));
  ws.on('message', (d) => hub.receive(conn, String(d)));
  ws.on('close', () => hub.close(conn));
  ws.on('error', () => ws.terminate());
});
setInterval(() => hub.tick(), 250);
// 조용히 끊긴 연결을 찾아낸다
setInterval(() => { for (const ws of wss.clients) { if (!alive.has(ws)) { ws.terminate(); continue; } alive.delete(ws); ws.ping(); } }, 15000);
http.listen(PORT, () => console.log(`마리오네트 신디케이트 — http://localhost:${PORT}`));
