import { handleUpload } from '@vercel/blob/client';
import { getRoom, json, failure } from './_lib.js';

export default async function handler(request) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const body = await request.json();
    const result = await handleUpload({
      body, request,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const { id, token } = JSON.parse(clientPayload || '{}');
        const room = await getRoom(String(id || ''));
        if (!room || token !== room.token || !pathname.startsWith(`rooms/${room.id}/`) || !pathname.endsWith('.png')) throw new Error('Upload not authorized');
        return { allowedContentTypes: ['image/png'], maximumSizeInBytes: 25 * 1024 * 1024, tokenPayload: room.id };
      },
      onUploadCompleted: async () => {},
    });
    return json(result);
  } catch (error) { return failure(error); }
}
