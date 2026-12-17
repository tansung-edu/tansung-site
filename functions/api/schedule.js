// 탄성 일정표: 저장소(KV)에서 읽고, 비밀번호를 아는 사람만 저장할 수 있어요.
const KEY = 'schedule';
const CATS = ['laser', 'star', 'farm', 'career'];
const D = /^\d{4}-\d{2}-\d{2}$/;
const json = (o, s = 200) => new Response(JSON.stringify(o), {
  status: s,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
});

async function same(a, b) {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b))
  ]);
  const u = new Uint8Array(x), v = new Uint8Array(y);
  let r = 0;
  for (let i = 0; i < u.length; i++) r |= u[i] ^ v[i];
  return r === 0;
}

async function authed(request, env) {
  const pw = env.ADMIN_PASSWORD;
  if (!pw) return false;
  const ok = await same(request.headers.get('x-admin-password') || '', pw);
  if (!ok) await new Promise(r => setTimeout(r, 1000));
  return ok;
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  if (url.searchParams.has('verify')) {
    return (await authed(request, env)) ? json({ ok: true }) : json({ ok: false }, 401);
  }
  if (!env.SCHEDULE_KV) return json(null);
  const v = await env.SCHEDULE_KV.get(KEY);
  return new Response(v || 'null', {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });
}

export async function onRequestPut({ request, env }) {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return json({ error: 'origin' }, 403);
  if (!(await authed(request, env))) return json({ error: 'auth' }, 401);
  if (!env.SCHEDULE_KV) return json({ error: 'kv' }, 500);
  let body;
  try { body = await request.json(); } catch (e) { return json({ error: 'json' }, 400); }
  if (!Array.isArray(body) || body.length > 500) return json({ error: 'shape' }, 400);
  const out = [];
  for (const e of body) {
    if (!e || !CATS.includes(e.c) || !D.test(e.d || '') || typeof e.t !== 'string' || !e.t.trim()) continue;
    const item = { d: e.d, c: e.c, t: e.t.trim().slice(0, 60) };
    if (D.test(e.e || '') && e.e > e.d) item.e = e.e;
    if (typeof e.time === 'string' && e.time.trim()) item.time = e.time.trim().slice(0, 40);
    out.push(item);
  }
  out.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  await env.SCHEDULE_KV.put(KEY, JSON.stringify(out));
  return json(out);
}
