import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { redis, getRoom, eventKey, publicRoom, applyPresenterMessage } from './_lib.js';

const server = createServer();
const wss = new WebSocketServer({ server });
wss.on('connection', async (ws, request) => {
  const url = new URL(request.url, 'https://localhost');
  const id = (url.searchParams.get('room') || '').toUpperCase();
  let room;
  try { room = await getRoom(id); } catch { ws.close(1011, 'Storage unavailable'); return; }
  if (!room) { ws.close(1008, 'Session not found'); return; }
  const presenter = url.searchParams.get('token') === room.token;
  const origin = `https://${request.headers.host}`;
  const stream = eventKey(id);
  const reader = redis().duplicate();
  let open = true;
  ws.on('close', () => { open = false; reader.disconnect(); });
  let pending = Promise.resolve();
  ws.on('message', raw => {
    if (!presenter || raw.length > 100000) return;
    pending = pending.then(async () => { const message = JSON.parse(raw); const current = await getRoom(id); if (current) await applyPresenterMessage(current, message); }).catch(error => console.error('Message failed', error));
  });
  try {
    const last = await redis().xrevrange(stream, '+', '-', 'COUNT', 1);
    let cursor = last[0]?.[0] || '0-0';
    ws.send(JSON.stringify({ type: 'state', room: publicRoom(room, origin) }));
    while (open && ws.readyState === 1) {
      const results = await reader.xread('BLOCK', 1000, 'COUNT', 100, 'STREAMS', stream, cursor);
      for (const [, entries] of results || []) for (const [next, fields] of entries) {
        cursor = next;
        const index = fields.indexOf('data');
        if (index !== -1 && ws.readyState === 1) ws.send(fields[index + 1]);
      }
    }
  } catch (error) { if (ws.readyState === 1) ws.close(1011, 'Connection failed'); }
  finally { reader.disconnect(); }
});
export default server;
