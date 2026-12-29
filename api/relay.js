// Room relay. Forwards each (already encrypted) message to the other players on the same room topic.
// It stores nothing. The public relays in js/config.js cover the case where two players land on different instances.
import http from 'node:http';
import { WebSocketServer } from 'ws';
const rooms = new Map();
const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' }); r.end('relay ok'); });
const sameSite = q => { try { return new URL(q.headers.origin).host === (q.headers['x-forwarded-host'] || q.headers.host); } catch { return false; } };
// The game may be hosted on another site (for example Hostinger): its pages identify themselves with ?app=
const ours = q => { try { return sameSite(q) || new URL(q.url, 'http://x').searchParams.get('app') === 'switchback'; } catch { return false; } };
const wss = new WebSocketServer({ server, maxPayload: 65536, verifyClient: ({ req }) => ours(req) });
wss.on('connection', (ws, q) => {
  const t = new URL(q.url, 'http://x').searchParams.get('t') || ''; if (!/^[a-f0-9]{32}$/.test(t)) return ws.close(1008);
  let set = rooms.get(t); if (!set) rooms.set(t, set = new Set()); if (set.size >= 200) return ws.close(1013); set.add(ws);
  let budget = 160, last = Date.now();
  ws.on('message', (d, bin) => {
    if (!bin) return void ws.send('ok'); // keep-alive
    const n = Date.now(); budget = Math.min(160, budget + (n - last) * .08); last = n; if (budget < 1) return; budget--;
    for (const p of set) if (p !== ws && p.readyState === 1 && p.bufferedAmount < 131072) p.send(d, { binary: true });
  });
  ws.on('close', () => { set.delete(ws); if (!set.size && rooms.get(t) === set) rooms.delete(t); }); ws.on('error', () => { });
});
export default server;
