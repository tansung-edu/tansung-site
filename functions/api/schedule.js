// 탄성 일정표
// - 관리자 화면에서 저장한 일정: 저장소(KV)에 보관 (비밀번호 필요)
// - Claude가 추가한 일정: 사이트 파일 schedule-claude.json (비밀번호 없이 배포로 반영)
// - 둘을 합쳐서 보여주고, 관리자 화면에서 지운 Claude 일정은 숨김 처리해요.
const KEY = 'schedule';
const CATS = ['laser', 'star', 'farm', 'career'];
const D = /^\d{4}-\d{2}-\d{2}$/;
const json = (o, s = 200) => new Response(JSON.stringify(o), {
  status: s,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
});
const keyOf = e => [e.d, e.c, e.t].join('|');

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

function clean(list) {
  const out = [];
  for (const e of Array.isArray(list) ? list : []) {
    if (!e || !CATS.includes(e.c) || !D.test(e.d || '') || typeof e.t !== 'string' || !e.t.trim()) continue;
    const item = { d: e.d, c: e.c, t: e.t.trim().slice(0, 60) };
    if (D.test(e.e || '') && e.e > e.d) item.e = e.e;
    if (typeof e.time === 'string' && e.time.trim()) item.time = e.time.trim().slice(0, 40);
    out.push(item);
  }
  return out;
}

async function claudeList(request, env) {
  try {
    if (!env.ASSETS) return [];
    const r = await env.ASSETS.fetch(new URL('/schedule-claude.json', request.url));
    if (!r.ok) return [];
    return clean(await r.json());
  } catch (e) { return []; }
}

const sortByDate = a => a.sort((x, y) => (x.d < y.d ? -1 : x.d > y.d ? 1 : 0));

async function read(env) {
  if (!env.SCHEDULE_KV) return null;
  const v = await env.SCHEDULE_KV.get(KEY);
  if (!v) return null;
  const o = JSON.parse(v);
  return Array.isArray(o) ? { items: clean(o), hide: [] } : { items: clean(o.items), hide: Array.isArray(o.hide) ? o.hide : [] };
}

function merge(store, extra) {
  const seen = new Set(), out = [];
  for (const e of store.items) { const k = keyOf(e); if (!seen.has(k)) { seen.add(k); out.push(e); } }
  for (const e of extra) { const k = keyOf(e); if (!seen.has(k) && !store.hide.includes(k)) { seen.add(k); out.push(e); } }
  return sortByDate(out);
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  if (url.searchParams.has('verify')) {
    return (await authed(request, env)) ? json({ ok: true }) : json({ ok: false }, 401);
  }
  const store = await read(env);
  if (!store) return json(null);
  return json(merge(store, await claudeList(request, env)));
}

export async function onRequestPut({ request, env }) {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return json({ error: 'origin' }, 403);
  if (!(await authed(request, env))) return json({ error: 'auth' }, 401);
  if (!env.SCHEDULE_KV) return json({ error: 'kv' }, 500);
  let body;
  try { body = await request.json(); } catch (e) { return json({ error: 'json' }, 400); }
  if (!Array.isArray(body) || body.length > 500) return json({ error: 'shape' }, 400);
  const items = sortByDate(clean(body));
  const keys = new Set(items.map(keyOf));
  const extra = await claudeList(request, env);
  // 관리자 화면에서 빠진 Claude 일정은 숨김 처리
  const hide = extra.map(keyOf).filter(k => !keys.has(k));
  await env.SCHEDULE_KV.put(KEY, JSON.stringify({ items, hide }));
  return json(merge({ items, hide }, extra));
}
