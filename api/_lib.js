import Redis from 'ioredis';

let client;
export function redis() {
  if (!process.env.REDIS_URL) throw new Error('REDIS_URL is not configured');
  if (!client) client = new Redis(process.env.REDIS_URL, { connectTimeout: 5000, maxRetriesPerRequest: 1, retryStrategy: attempts => attempts < 2 ? 200 : null });
  return client;
}

export const roomKey = id => `lecturecast:room:${id}`;
export const eventKey = id => `lecturecast:events:${id}`;
export const currentKey = room => room.mode === 'board' ? `board-${room.boardIndex}` : `slide-${room.index}`;
export const publicRoom = (room, origin) => ({ id: room.id, title: room.title, slides: room.slides, index: room.index, mode: room.mode, boardIndex: room.boardIndex, boardCount: room.boardCount, strokes: room.strokes[currentKey(room)] || [], presenterOnline: false, viewers: 0, joinUrl: `${origin}/join/${room.id}` });
export const getRoom = async id => { const raw = await redis().get(roomKey(id.toUpperCase())); return raw ? JSON.parse(raw) : null; };
export const saveRoom = async room => redis().set(roomKey(room.id), JSON.stringify(room), 'EX', 7 * 24 * 60 * 60);
export const publish = async (id, message) => redis().xadd(eventKey(id), 'MAXLEN', '~', 2000, '*', 'data', JSON.stringify(message));
export const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
export const failure = error => json({ error: error.message || 'Request failed' }, error.message?.includes('not configured') ? 503 : 500);
export const originOf = request => new URL(request.url).origin;

export async function applyPresenterMessage(room, msg) {
  let event;
  const view = () => ({ type: 'view', mode: room.mode, index: room.index, boardIndex: room.boardIndex, boardCount: room.boardCount, strokes: room.strokes[currentKey(room)] || [] });
  if (msg.type === 'mode' && ['board', 'slides'].includes(msg.mode)) { room.mode = msg.mode; event = view(); }
  else if (msg.type === 'slide' && Number.isInteger(msg.index) && msg.index >= 0 && msg.index < room.slides.length) { room.index = msg.index; room.mode = 'slides'; event = view(); }
  else if (msg.type === 'board' && Number.isInteger(msg.index) && msg.index >= 0 && msg.index < room.boardCount) { room.boardIndex = msg.index; room.mode = 'board'; event = view(); }
  else if (msg.type === 'addBoard' && room.boardCount < 100) { room.boardIndex = room.boardCount++; room.mode = 'board'; event = view(); }
  else if (msg.type === 'deleteBoard' && room.mode === 'board' && room.boardCount > 1) {
    const deleted = room.boardIndex;
    delete room.strokes[`board-${deleted}`];
    for (let i = deleted + 1; i < room.boardCount; i++) { const shifted = room.strokes[`board-${i}`]; if (shifted) room.strokes[`board-${i - 1}`] = shifted; else delete room.strokes[`board-${i - 1}`]; delete room.strokes[`board-${i}`]; }
    room.boardCount--; room.boardIndex = Math.min(deleted, room.boardCount - 1); event = view();
  } else if (msg.type === 'clear') { room.strokes[currentKey(room)] = []; event = { type: 'clear' }; }
  else if (msg.type === 'undo') { room.strokes[currentKey(room)]?.pop(); event = { type: 'strokes', strokes: room.strokes[currentKey(room)] || [] }; }
  else if (['stroke', 'draft'].includes(msg.type) && Array.isArray(msg.points) && msg.points.length > 0 && msg.points.length < 10000 && (msg.tool === 'erase' || ['#f97353', '#172836', '#2a9d8f', '#eab54c'].includes(msg.color))) {
    const stroke = { points: msg.points, tool: msg.tool === 'erase' ? 'erase' : 'pen', color: msg.color, width: Math.min(.08, Math.max(.001, Number(msg.width) || .003)) };
    if (msg.type === 'stroke') (room.strokes[currentKey(room)] ||= []).push(stroke);
    event = { type: msg.type, stroke };
  }
  if (!event) return;
  if (msg.type !== 'draft') await saveRoom(room);
  await publish(room.id, event);
}
