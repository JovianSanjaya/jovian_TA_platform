import express from 'express';
import http from 'http';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';
import { randomBytes } from 'crypto';
import { mkdir, mkdtemp, readdir, rename, rm, writeFile } from 'fs/promises';
import { tmpdir, networkInterfaces } from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const uploadRoot = path.join(root, 'uploads');
await mkdir(uploadRoot, { recursive: true });
const port = Number(process.env.PORT || 3000);
const lanAddress = Object.values(networkInterfaces()).flat().find(x => x && x.family === 'IPv4' && !x.internal)?.address || 'localhost';
const publicBase = (process.env.PUBLIC_BASE_URL || `http://${lanAddress}:${port}`).replace(/\/$/, '');
const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
const rooms = new Map();
const makeId = () => randomBytes(4).toString('hex').toUpperCase();
const currentKey = room => room.mode === 'board' ? `board-${room.boardIndex}` : `slide-${room.index}`;
const publicRoom = room => ({ id: room.id, title: room.title, slides: room.slides, index: room.index, mode: room.mode, boardIndex: room.boardIndex, boardCount: room.boardCount, strokes: room.strokes[currentKey(room)] || [], presenterOnline: room.presenterOnline, viewers: room.viewers, joinUrl: `${publicBase}/join/${room.id}` });
const send = (ws, data) => { if (ws.readyState === 1) ws.send(JSON.stringify(data)); };
const broadcast = (room, data) => { for (const client of room.clients) send(client, data); };
const run = (cmd, args) => new Promise((resolve, reject) => { const child = spawn(cmd, args); let error = ''; child.stderr.on('data', d => error += d); child.on('error', reject); child.on('close', code => code === 0 ? resolve() : reject(new Error(error || `${cmd} exited ${code}`))); });

app.use(express.json());
app.use('/uploads', express.static(uploadRoot));
app.post('/api/rooms', (req, res) => {
  const id = makeId();
  const token = randomBytes(24).toString('hex');
  const room = { id, token, title: (req.body?.title || 'Slides').slice(0, 100), slides: [], index: 0, mode: 'slides', boardIndex: 0, boardCount: 1, version: 0, strokes: {}, clients: new Set(), viewers: 0, presenterOnline: false };
  rooms.set(id, room);
  res.json({ id, token, room: publicRoom(room) });
});
app.get('/api/rooms/:id', (req, res) => { const room = rooms.get(req.params.id.toUpperCase()); room ? res.json(publicRoom(room)) : res.status(404).json({ error: 'Session not found' }); });
app.get('/api/rooms/:id/qr', async (req, res) => { const room = rooms.get(req.params.id.toUpperCase()); if (!room) return res.sendStatus(404); res.type('svg').send(await QRCode.toString(publicRoom(room).joinUrl, { type: 'svg', margin: 1, color: { dark: '#172836', light: '#FFFFFFFF' } })); });
app.post('/api/rooms/:id/slides', async (req, res) => {
  const room = rooms.get(req.params.id.toUpperCase());
  if (!room || req.get('x-presenter-token') !== room.token) return res.sendStatus(403);
  const filename = decodeURIComponent(req.get('x-file-name') || 'slides.pdf');
  const ext = path.extname(filename).toLowerCase();
  if (!['.pdf', '.ppt', '.pptx', '.png'].includes(ext)) return res.status(400).json({ error: 'Use a PDF, PPT, PPTX, or PNG file.' });
  const chunks = []; let size = 0;
  try {
    for await (const chunk of req) { size += chunk.length; if (size > 80 * 1024 * 1024) throw new Error('File exceeds 80 MB.'); chunks.push(chunk); }
    const work = await mkdtemp(path.join(tmpdir(), 'lecturecast-'));
    const source = path.join(work, `source${ext}`);
    await writeFile(source, Buffer.concat(chunks));
    if (ext === '.png') await rename(source, path.join(work, 'slide-1.png'));
    else {
      let pdf = source;
      if (ext !== '.pdf') { await run('soffice', ['-env:UserInstallation=file://' + path.join(work, 'lo-profile'), '--headless', '--convert-to', 'pdf', '--outdir', work, source]); pdf = path.join(work, 'source.pdf'); }
      await run('pdftoppm', ['-f', '1', '-l', '200', '-png', '-r', '170', pdf, path.join(work, 'slide')]);
    }
    const images = (await readdir(work)).filter(f => /^slide-\d+\.png$/.test(f)).sort((a,b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
    if (!images.length) throw new Error('No slides found in this file.');
    const destination = path.join(uploadRoot, room.id);
    await rm(destination, { recursive: true, force: true }); await mkdir(destination, { recursive: true });
    for (let i = 0; i < images.length; i++) await rename(path.join(work, images[i]), path.join(destination, `${i + 1}.png`));
    await rm(work, { recursive: true, force: true });
    room.version++;
    room.slides = images.map((_, i) => `/uploads/${room.id}/${i + 1}.png?v=${room.version}`);
    room.index = 0; room.mode = 'slides'; room.strokes = Object.fromEntries(Object.entries(room.strokes).filter(([key]) => key.startsWith('board-'))); room.title = path.basename(filename, ext).slice(0, 100);
    broadcast(room, { type: 'state', room: publicRoom(room) });
    res.json(publicRoom(room));
  } catch (error) { res.status(400).json({ error: error.message || 'Could not process slides.' }); }
});
wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://localhost');
  const room = rooms.get((url.searchParams.get('room') || '').toUpperCase());
  if (!room) return ws.close(1008, 'Session not found');
  const presenter = url.searchParams.get('token') === room.token;
  room.clients.add(ws); if (presenter) room.presenterOnline = true; else room.viewers++;
  send(ws, { type: 'state', room: publicRoom(room) }); broadcast(room, { type: 'presence', viewers: room.viewers, presenterOnline: room.presenterOnline });
  ws.on('message', raw => {
    if (!presenter || raw.length > 100000) return;
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    const view = () => broadcast(room, { type: 'view', mode: room.mode, index: room.index, boardIndex: room.boardIndex, boardCount: room.boardCount, strokes: room.strokes[currentKey(room)] || [] });
    if (msg.type === 'mode' && (msg.mode === 'board' || msg.mode === 'slides')) { room.mode = msg.mode; view(); }
    if (msg.type === 'slide' && Number.isInteger(msg.index) && msg.index >= 0 && msg.index < room.slides.length) { room.index = msg.index; room.mode = 'slides'; view(); }
    if (msg.type === 'board' && Number.isInteger(msg.index) && msg.index >= 0 && msg.index < room.boardCount) { room.boardIndex = msg.index; room.mode = 'board'; view(); }
    if (msg.type === 'addBoard' && room.boardCount < 100) { room.boardIndex = room.boardCount++; room.mode = 'board'; view(); }
    if (msg.type === 'deleteBoard' && room.mode === 'board' && room.boardCount > 1) {
      const deleted = room.boardIndex;
      delete room.strokes[`board-${deleted}`];
      for (let i = deleted + 1; i < room.boardCount; i++) {
        const shifted = room.strokes[`board-${i}`];
        if (shifted) room.strokes[`board-${i - 1}`] = shifted;
        else delete room.strokes[`board-${i - 1}`];
        delete room.strokes[`board-${i}`];
      }
      room.boardCount--;
      room.boardIndex = Math.min(deleted, room.boardCount - 1);
      view();
    }
    const validStroke = Array.isArray(msg.points) && msg.points.length < 10000 && (msg.tool === 'erase' || ['#f97353','#172836','#2a9d8f','#eab54c'].includes(msg.color));
    if (msg.type === 'stroke' && validStroke) { const stroke = { points: msg.points, tool: msg.tool === 'erase' ? 'erase' : 'pen', color: msg.color, width: Math.min(.08, Math.max(.001, Number(msg.width) || .003)) }; (room.strokes[currentKey(room)] ||= []).push(stroke); broadcast(room, { type: 'stroke', stroke }); }
    if (msg.type === 'draft' && validStroke) { broadcast(room, { type: 'draft', stroke: { points: msg.points, tool: msg.tool === 'erase' ? 'erase' : 'pen', color: msg.color, width: Math.min(.08, Math.max(.001, Number(msg.width) || .003)) } }); }
    if (msg.type === 'clear') { room.strokes[currentKey(room)] = []; broadcast(room, { type: 'clear' }); }
    if (msg.type === 'undo') { room.strokes[currentKey(room)]?.pop(); broadcast(room, { type: 'strokes', strokes: room.strokes[currentKey(room)] || [] }); }
  });
  ws.on('close', () => { room.clients.delete(ws); if (presenter) room.presenterOnline = [...room.clients].some(c => c.presenter); else room.viewers = Math.max(0, room.viewers - 1); broadcast(room, { type: 'presence', viewers: room.viewers, presenterOnline: room.presenterOnline }); });
  ws.presenter = presenter;
});
if (process.env.NODE_ENV === 'production') { app.use(express.static(path.join(root, 'dist'))); app.get('*', (_req, res) => res.sendFile(path.join(root, 'dist', 'index.html'))); }
server.listen(port, '0.0.0.0', () => console.log(`LectureCast running at http://localhost:${port} (student link: ${publicBase})`));
