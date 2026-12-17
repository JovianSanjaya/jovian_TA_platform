import { getRoom, publicRoom, json, failure, originOf } from './_lib.js';

export default async function handler(request) {
  if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
  try {
    const id = new URL(request.url).searchParams.get('id')?.toUpperCase() || '';
    const room = await getRoom(id);
    return room ? json(publicRoom(room, originOf(request))) : json({ error: 'Session not found' }, 404);
  } catch (error) { return failure(error); }
}
