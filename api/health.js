export default function handler() {
  return Response.json({ ok: true, redisConfigured: Boolean(process.env.REDIS_URL), blobConfigured: Boolean(process.env.BLOB_READ_WRITE_TOKEN) }, { headers: { 'Cache-Control': 'no-store' } });
}
