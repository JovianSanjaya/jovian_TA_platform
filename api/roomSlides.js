import { getRoom, saveRoom, publish, publicRoom, json, failure, originOf } from './_lib.js';

export default async function handler(request) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const id = new URL(request.url).searchParams.get('id')?.toUpperCase() || '';
    const room = await getRoom(id);
    if (!room || request.headers.get('x-presenter-token') !== room.token) return json({ error: 'Forbidden' }, 403);
    const { slides, title } = await request.json();
    if (!Array.isArray(slides) || slides.length < 1 || slides.length > 200 || !slides.every(url => { try { return new URL(url).hostname.endsWith('.public.blob.vercel-storage.com'); } catch { return false; } })) return json({ error: 'Invalid slide list' }, 400);
    room.slides = slides; room.title = String(title || 'Slides').slice(0, 100); room.index = 0; room.mode = 'slides';
    room.strokes = Object.fromEntries(Object.entries(room.strokes).filter(([key]) => key.startsWith('board-')));
    await saveRoom(room);
    const state = publicRoom(room, originOf(request));
    await publish(id, { type: 'state', room: state });
    return json(state);
  } catch (error) { return failure(error); }
}
