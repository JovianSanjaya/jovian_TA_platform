import QRCode from 'qrcode';
import { getRoom, failure, originOf } from './_lib.js';

export default async function handler(request) {
  try {
    const id = new URL(request.url).searchParams.get('id')?.toUpperCase() || '';
    if (!await getRoom(id)) return new Response('Session not found', { status: 404 });
    const svg = await QRCode.toString(`${originOf(request)}/join/${id}`, { type: 'svg', margin: 1 });
    return new Response(svg, { headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' } });
  } catch (error) { return failure(error); }
}
