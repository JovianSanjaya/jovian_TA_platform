import { randomBytes } from 'node:crypto';
import { getRoom, saveRoom, publicRoom, json, failure, originOf } from './_lib.js';

export default async function handler(request) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    let id;
    do { id = randomBytes(4).toString('hex').toUpperCase(); } while (await getRoom(id));
    const token = randomBytes(24).toString('hex');
    const room = { id, token, title: 'Slides', slides: [], index: 0, mode: 'slides', boardIndex: 0, boardCount: 1, strokes: {} };
    await saveRoom(room);
    return json({ id, token, room: publicRoom(room, originOf(request)) });
  } catch (error) { return failure(error); }
}
