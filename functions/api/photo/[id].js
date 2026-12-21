// 올려 둔 사진 보여주기: /api/photo/<id>
export async function onRequestGet({ params, env }) {
  const id = String(params.id || '');
  if (!/^[a-z0-9]{6,30}$/.test(id) || !env.SCHEDULE_KV) return new Response('not found', { status: 404 });
  const buf = await env.SCHEDULE_KV.get('photo:' + id, 'arrayBuffer');
  if (!buf) return new Response('not found', { status: 404 });
  return new Response(buf, {
    headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=86400' }
  });
}
