// 탄성 현장 사진 올리기 (관리자 화면 #admin)
// - 사진 파일: 저장소(KV)에 'photo:<id>' 로 보관 (사이트 주소 /api/photo/<id> 로 보여줌)
// - 사진 목록: 저장소(KV)의 'photos' 항목
// - 올리기·지우기는 관리자 비밀번호(ADMIN_PASSWORD)가 있어야 해요. 보기는 누구나 가능.
const LIST = 'photos';
const CATS = ['laser', 'star', 'farm', 'career'];
const MAX = 6 * 1024 * 1024;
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
async function readList(env) {
  if (!env.SCHEDULE_KV) return [];
  try {
    const v = await env.SCHEDULE_KV.get(LIST);
    const a = v ? JSON.parse(v) : [];
    return Array.isArray(a) ? a.filter(p => p && typeof p.id === 'string' && CATS.includes(p.cat)) : [];
  } catch (e) { return []; }
}
const sameOrigin = request => {
  const o = request.headers.get('origin');
  return !o || o === new URL(request.url).origin;
};

export async function onRequestGet({ env }) {
  return json(await readList(env));
}

// 올리기: 본문은 JPG 사진 파일 그대로, 분야와 설명은 머리글로 받아요
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: 'origin' }, 403);
  if (!(await authed(request, env))) return json({ error: 'auth' }, 401);
  if (!env.SCHEDULE_KV) return json({ error: 'kv' }, 500);
  const cat = request.headers.get('x-cat') || '';
  if (!CATS.includes(cat)) return json({ error: 'cat' }, 400);
  let cap = '';
  try { cap = decodeURIComponent(request.headers.get('x-cap') || '').trim().slice(0, 80); } catch (e) {}
  const buf = await request.arrayBuffer();
  if (!buf.byteLength || buf.byteLength > MAX) return json({ error: 'size' }, 413);
  const b = new Uint8Array(buf);
  if (!(b[0] === 0xff && b[1] === 0xd8)) return json({ error: 'jpeg' }, 400); // JPG만 받아요
  const list = await readList(env);
  if (list.length >= 150) return json({ error: 'full' }, 400);
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  await env.SCHEDULE_KV.put('photo:' + id, buf);
  list.unshift({ id, cat, cap, ts: Date.now() });
  await env.SCHEDULE_KV.put(LIST, JSON.stringify(list));
  return json(list);
}

// 지우기: ?id=...
export async function onRequestDelete({ request, env }) {
  if (!sameOrigin(request)) return json({ error: 'origin' }, 403);
  if (!(await authed(request, env))) return json({ error: 'auth' }, 401);
  if (!env.SCHEDULE_KV) return json({ error: 'kv' }, 500);
  const id = new URL(request.url).searchParams.get('id') || '';
  if (!/^[a-z0-9]{6,30}$/.test(id)) return json({ error: 'id' }, 400);
  const list = (await readList(env)).filter(p => p.id !== id);
  await env.SCHEDULE_KV.delete('photo:' + id);
  await env.SCHEDULE_KV.put(LIST, JSON.stringify(list));
  return json(list);
}
