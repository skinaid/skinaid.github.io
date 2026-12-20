// Admin «Нүүр хуудас» → «Видео бичлэг»: бичлэг шууд оруулах — POST /api/admin-video (api/_lib/admin-video-api.js).
// Хамгаалалтын дараалал (Origin → JSON → Firebase ID token → хэмжээ → JSON → store холбосон эсэх → үйлдэл), token шалгахаас
// ӨМНӨ биеийг уншихгүй, алдааны тогтмол код, `start` хөтчийн өгсөн нэр/төрөл/хэмжээг үл тоох, `verify` хоёр файлыг шалгах,
// `delete` нийтэлсэн агуулгад байгаа бичлэгийг үлдээх, лог-д token / id / хаяг орохгүй.
// Store = санах ойн хуурамч (нэг тест жинхэнэ video-store давхаргаар, хуурамч SDK-тай), Firestore = хуурамч REST
// (_fake-firestore.mjs), token = тест RSA түлхүүр. Сүлжээгүй. Бүх нэр, хаяг ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { ADMIN_EMAILS, createTokenVerifier } from '../../api/_lib/admin-auth.js';
import { ADMIN_ORIGIN } from '../../api/_lib/admin-api.js';
import {
  ADMIN_VIDEO_CONCURRENCY, ADMIN_VIDEO_MAX_BODY, ADMIN_VIDEO_MAX_IDS, ADMIN_VIDEO_ORIGIN, cleanVideoIds, CONTENT_PROBE_DOC, createAdminVideoHandler, MAX_VIDEO_OBJECTS,
  openPermits, PERMIT_MARGIN_MS, PERMITS_DOC,
} from '../../api/_lib/admin-video-api.js';
import { createFirestore, encodeFields, setWrite } from '../../api/_lib/firestore.js';
import { createVideoStore, HOSTED_VIDEO, STORE_TIMEOUT_MS, UPLOAD_TTL_MS, VIDEO_ID, VideoStoreTimeout } from '../../api/_lib/video-store.js';
import { CONTENT_DOC } from '../../api/_lib/video-sweep.js';
import { createFakeFirestore } from './_fake-firestore.mjs';

// ── Тест түлхүүр, token (admin-bookings-api.test.mjs-тэй ижил арга) ────────────

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = publicKey.export({ type: 'spki', format: 'pem' });
const T0 = Date.parse('2026-12-12T02:00:00Z'); // УБ 10:00
const HOUR = 3_600_000;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function jwt(over = {}, { key = privateKey, at = T0 } = {}) {
  const t = Math.floor(at / 1000);
  const claims = {
    aud: 'skinaid-mn', iss: 'https://securetoken.google.com/skinaid-mn', sub: 'uid-123', iat: t - 60, exp: t + 3000, auth_time: t - 600,
    email: ADMIN_EMAILS[0], email_verified: true, firebase: { sign_in_provider: 'google.com' }, ...over,
  };
  const h = b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' });
  const p = b64(claims);
  return `${h}.${p}.${sign('RSA-SHA256', Buffer.from(`${h}.${p}`), key).toString('base64url')}`;
}
const certs = ({ fail = false } = {}) => async () => (fail
  ? new Response('no', { status: 500 })
  : new Response(JSON.stringify({ k1: PEM }), { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' } }));

// ── Орчин ────────────────────────────────────────────────────────────────

const STORE = 'abcd1234efgh5678';
// Нийтийн хаягийн хост = манай сан (сайтын шалгуурт тогтмол). STORE нь зөвхөн зохиомол store-id.
const HOST = '5zpkqq2ikwuk26te.public.blob.vercel-storage.com';
const vid = (n) => n.toString(16).padStart(32, '0');
const mp4 = (id) => `video/${id}.mp4`;
const jpg = (id) => `video/${id}.jpg`;
const urlOf = (id, host = HOST) => `https://${host}/${mp4(id)}`;
const A = vid(0xa1);
const B = vid(0xb2);
const C = vid(0xc3);
/** Нийтэлсэн агуулгын `values` мөр — ids-ийн бичлэгүүд сайтад холбогдсон */
const valuesWith = (...ids) => JSON.stringify({ 'hero.title': 'Зохиомол гарчиг', videos: ids.map((id, i) => ({ title: `Бичлэг ${i + 1}`, url: urlOf(id) })) });

/** Санах ойн store — video-store.js-ийн гаргадаг интерфэйс. order = дуудлагын дараалал (configured() тоологдохгүй) */
function memStore({ configured = true, order = [], host = HOST } = {}) {
  const objects = new Map();   // зам → { size, uploadedAt }
  const fail = {};             // аргын нэр → шидэх алдаа
  const hit = (name, arg) => {
    order.push(arg === undefined ? name : [name, arg]);
    if (fail[name]) throw fail[name];
  };
  return {
    objects, fail, order,
    put(id, { video = 1000, poster = 100, ageH = 1 } = {}) {
      if (video !== null) objects.set(mp4(id), { size: video, uploadedAt: T0 - ageH * HOUR });
      if (poster !== null) objects.set(jpg(id), { size: poster, uploadedAt: T0 - ageH * HOUR });
    },
    store: {
      configured: () => configured,
      async list() {
        hit('list');
        return [...objects].map(([pathname, o]) => ({ pathname, uploadedAt: o.uploadedAt, size: o.size }));
      },
      async issue(...args) {
        hit('issue', args);
        const [id] = args;
        return {
          video: { url: `https://blob-api.test/?pathname=${encodeURIComponent(mp4(id))}&vercel-blob-signature=v`, headers: { 'x-content-type': 'video/mp4', 'x-vercel-blob-access': 'public' } },
          poster: { url: `https://blob-api.test/?pathname=${encodeURIComponent(jpg(id))}&vercel-blob-signature=p`, headers: { 'x-content-type': 'image/jpeg', 'x-vercel-blob-access': 'public' } },
          expiresAt: T0 + UPLOAD_TTL_MS,
        };
      },
      async head(id) {
        hit('head', id);
        const v = objects.get(mp4(id));
        const p = objects.get(jpg(id));
        if (!v || !p) return null;
        return { url: urlOf(id, host), bytes: v.size, posterUrl: `https://${host}/${jpg(id)}`, posterBytes: p.size };
      },
      async remove(ids) {
        hit('remove', [...ids]);
        for (const id of ids) {
          objects.delete(mp4(id));
          objects.delete(jpg(id));
        }
      },
      async removeObjects(pathnames) {
        hit('removeObjects', [...pathnames]);
        for (const p of pathnames) objects.delete(p);
      },
    },
  };
}

/**
 * opt.content: undefined = хоосон жагсаалттай нийтэлсэн агуулга; null = баримт алга; объект = тэр баримт.
 * opt.probe: undefined = `settings/site` баримт байгаа (жинхэнэ сайт шиг); null = тэр ч алга.
 * opt.store = өөр store (жинхэнэ давхарга г.м.)
 */
function setup(opt = {}) {
  let t = T0;
  const now = () => new Date(t);
  const logs = [];
  const order = [];
  const mem = memStore({ configured: opt.configured ?? true, order, host: opt.host });
  const fake = createFakeFirestore();
  const doc = opt.content === undefined ? { values: valuesWith(), updatedAt: new Date(T0 - HOUR) } : opt.content;
  if (doc !== null) fake.seed(CONTENT_DOC, doc, encodeFields);
  if (opt.probe !== null) fake.seed(CONTENT_PROBE_DOC, { hours: 'Өдөр бүр 09:00–19:00' }, encodeFields);
  if (opt.permits) fake.seed(PERMITS_DOC, { permits: opt.permits }, encodeFields);
  const real = createFirestore({ projectId: 'skinaid-mn', getAccessToken: async () => 'test-access-token', fetchImpl: fake.fetchImpl });
  const fs = {
    get: async (path) => { order.push(`get ${path}`); return real.get(path); },
    commit: async (writes) => {
      order.push(`commit ${writes.map((w) => (w.update ? w.update.name : w.delete)).join(',')}`);
      if (opt.beforeCommit) await opt.beforeCommit(real);
      return real.commit(writes);
    },
  };
  const handler = createAdminVideoHandler({
    store: opt.store ?? mem.store,
    fs,
    verifyIdToken: createTokenVerifier({ fetchImpl: certs({ fail: opt.certsFail }), now }),
    log: (m) => logs.push(m),
    now,
    ...(opt.newId ? { newId: opt.newId } : {}),
  });
  const tokens = [];
  const call = async (body, over = {}) => {
    const raw = over.raw ?? JSON.stringify(body);
    const token = over.token ?? jwt({}, { at: t });
    tokens.push(token);
    const headers = { Origin: ADMIN_ORIGIN, 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(over.headers ?? {}) };
    for (const k of Object.keys(headers)) if (headers[k] === null) delete headers[k];
    const request = new Request('https://www.skinaid.mn/api/admin-video', { method: 'POST', headers, body: raw });
    const res = await handler(request);
    const text = await res.text();
    return { res, request, status: res.status, text, json: JSON.parse(text) };
  };
  const failContent = (failure) => fake.failNext.push({ match: (u) => String(u).endsWith(`/${CONTENT_DOC}`), ...failure });
  const permits = async () => (await real.get(PERMITS_DOC))?.data?.permits;
  return { mem, fake, real, logs, order, tokens, handler, call, now, failContent, permits, advance: (ms) => { t += ms; } };
}
const GP = `get ${PERMITS_DOC}`;
const CP = `commit ${PERMITS_DOC}`;
const UNTIL = T0 + UPLOAD_TTL_MS + PERMIT_MARGIN_MS;
const UNAVAILABLE = { status: 503, body: { error: { code: 503, status: 'UNAVAILABLE', message: 'x' } } };

// ── Хамгаалалт ───────────────────────────────────────────────────────────

test('хамгаалалт: Origin → Content-Type → token → хэмжээ → JSON → үйлдэл / ids; татгалзсан үед store, Firestore руу НЭГ Ч дуудлага явахгүй; token шалгахаас өмнө биеийг уншихгүй', async () => {
  assert.equal(ADMIN_VIDEO_ORIGIN, ADMIN_ORIGIN, 'admin-api.js-тэй ижил origin');
  assert.equal(ADMIN_VIDEO_ORIGIN, 'https://www.skinaid.mn');
  assert.equal(ADMIN_VIDEO_MAX_BODY, 4096);
  assert.equal(ADMIN_VIDEO_MAX_IDS, 20);
  const s = setup();
  s.mem.put(A);
  const before = s.mem.objects.size;
  const big = JSON.stringify({ action: 'status', pad: 'x'.repeat(ADMIN_VIDEO_MAX_BODY) });
  const cyr = JSON.stringify({ action: 'status', pad: 'ө'.repeat(2100) });
  assert.ok(cyr.length < ADMIN_VIDEO_MAX_BODY && Buffer.byteLength(cyr) > ADMIN_VIDEO_MAX_BODY, 'тэмдэгтээр жижиг, байтаар том');
  // [нэр, өөрчлөлт, статус, код, бие уншигдсан эсэх]
  const cases = [
    ['өөр origin', { headers: { Origin: 'https://evil.example' } }, 403, 'origin', false],
    ['origin-гүй', { headers: { Origin: null } }, 403, 'origin', false],
    ['vercel preview origin', { headers: { Origin: 'https://skinaid-preview.vercel.app' } }, 403, 'origin', false],
    ['http origin', { headers: { Origin: 'http://www.skinaid.mn' } }, 403, 'origin', false],
    ['www-гүй origin', { headers: { Origin: 'https://skinaid.mn' } }, 403, 'origin', false],
    ['form content-type', { headers: { 'Content-Type': 'text/plain' } }, 415, 'content_type', false],
    ['multipart content-type', { headers: { 'Content-Type': 'multipart/form-data; boundary=x' } }, 415, 'content_type', false],
    ['token-гүй', { headers: { Authorization: null } }, 401, 'unauthorized', false],
    ['Bearer биш', { headers: { Authorization: 'Basic abc' } }, 401, 'unauthorized', false],
    ['хог token', { token: 'aaa.bbb.ccc' }, 401, 'unauthorized', false],
    ['өөр түлхүүрээр гарын үсэг', { token: jwt({}, { key: other.privateKey }) }, 401, 'unauthorized', false],
    ['хугацаа дууссан', { token: jwt({}, { at: T0 - 2 * HOUR }) }, 401, 'unauthorized', false],
    ['өөр төсөл', { token: jwt({ aud: 'other-project' }) }, 401, 'unauthorized', false],
    ['admin биш и-мэйл', { token: jwt({ email: 'someone@example.com' }) }, 403, 'forbidden', false],
    ['баталгаажаагүй и-мэйл', { token: jwt({ email_verified: false }) }, 403, 'forbidden', false],
    ['нууц үгээр нэвтэрсэн', { token: jwt({ firebase: { sign_in_provider: 'password' } }) }, 403, 'forbidden', false],
    ['том бие (Content-Length толгой)', { headers: { 'Content-Length': String(ADMIN_VIDEO_MAX_BODY + 1) } }, 413, 'too_large', false],
    ['том бие (уншсаны дараа)', { raw: big }, 413, 'too_large', true],
    ['том бие (кирилл — байтаар)', { raw: cyr }, 413, 'too_large', true],
    ['буруу JSON', { raw: '{action:' }, 400, 'bad_json', true],
    ['хоосон бие', { raw: '' }, 400, 'bad_json', true],
    ['массив бие', { raw: '[]' }, 400, 'bad_json', true],
    ['null бие', { raw: 'null' }, 400, 'bad_json', true],
    ['мөр бие', { raw: '"start"' }, 400, 'bad_json', true],
    ['үйлдэл алга', { raw: '{}' }, 400, 'bad_request', true],
    ['үл мэдэх үйлдэл', { raw: JSON.stringify({ action: 'upload' }) }, 400, 'bad_request', true],
    ['том үсэгтэй үйлдэл', { raw: JSON.stringify({ action: 'START' }) }, 400, 'bad_request', true],
    ['массив үйлдэл', { raw: JSON.stringify({ action: ['start'] }) }, 400, 'bad_request', true],
    ['прототипийн нэр', { raw: JSON.stringify({ action: 'constructor' }) }, 400, 'bad_request', true],
  ];
  for (const action of ['verify', 'delete']) {
    cases.push(
      [`${action}: ids алга`, { raw: JSON.stringify({ action }) }, 400, 'bad_request', true],
      [`${action}: ids хоосон`, { raw: JSON.stringify({ action, ids: [] }) }, 400, 'bad_request', true],
      [`${action}: ids мөр`, { raw: JSON.stringify({ action, ids: A }) }, 400, 'bad_request', true],
      [`${action}: hex биш`, { raw: JSON.stringify({ action, ids: [A, 'z'.repeat(32)] }) }, 400, 'bad_request', true],
      [`${action}: том үсэг`, { raw: JSON.stringify({ action, ids: [A.toUpperCase()] }) }, 400, 'bad_request', true],
      [`${action}: богино`, { raw: JSON.stringify({ action, ids: [A.slice(1)] }) }, 400, 'bad_request', true],
      [`${action}: замтай`, { raw: JSON.stringify({ action, ids: [`video/${A}.mp4`] }) }, 400, 'bad_request', true],
      [`${action}: хаяг`, { raw: JSON.stringify({ action, ids: [urlOf(A)] }) }, 400, 'bad_request', true],
      [`${action}: тоо`, { raw: JSON.stringify({ action, ids: [12345] }) }, 400, 'bad_request', true],
      [`${action}: хэт олон`, { raw: JSON.stringify({ action, ids: Array.from({ length: ADMIN_VIDEO_MAX_IDS + 1 }, (_, i) => vid(i + 1)) }) }, 400, 'bad_request', true],
    );
  }
  for (const [name, over, status, error, read] of cases) {
    const r = await s.call({ action: 'status' }, over);
    assert.equal(r.status, status, name);
    assert.deepEqual(r.json, { ok: false, error }, name);
    assert.equal(r.res.headers.get('cache-control'), 'no-store', name);
    assert.equal(r.res.headers.get('x-content-type-options'), 'nosniff', name);
    assert.match(r.res.headers.get('content-type'), /^application\/json/, name);
    assert.equal(r.request.bodyUsed, read, `${name}: бие ${read ? 'уншигдаагүй' : 'уншигдсан'}`);
    assert.deepEqual(s.order, [], `${name}: store / Firestore руу дуудлага явсан`);
    assert.equal(s.fake.calls.length, 0, name);
  }
  assert.equal(s.mem.objects.size, before);
  // Лог: зөвхөн нэвтрэлтийн татгалзал — тогтмол мессеж + шалтгааны код (token, и-мэйл, id орохгүй)
  assert.equal(s.logs.length, 9);
  for (const m of s.logs) assert.match(m, /^\[video\] admin: нэвтрэлт татгалзсан \([a-z_]+\)$/);

  // Google-ийн түлхүүр татагдаагүй → 503 (нэвтрэлтийг «буруу» гэж үзэхгүй), лог хоосон, бие уншигдаагүй
  const down = setup({ certsFail: true });
  const r = await down.call({ action: 'start' });
  assert.equal(r.status, 503);
  assert.deepEqual(r.json, { ok: false, error: 'auth_unavailable' });
  assert.equal(r.request.bodyUsed, false);
  assert.deepEqual(down.logs, []);
  assert.deepEqual(down.order, []);
});

test('store холбоогүй → 503 not_configured (үйлдэл бүрд, үл мэдэх үйлдэлд ч); JSON-ы шалгалтын ДАРАА; store, Firestore руу хүрэхгүй', async () => {
  const s = setup({ configured: false });
  for (const body of [{ action: 'status' }, { action: 'start' }, { action: 'verify', ids: [A] }, { action: 'delete', ids: [A] }, { action: 'nope' }, { action: 'verify', ids: 'x' }, {}]) {
    const r = await s.call(body);
    assert.equal(r.status, 503, JSON.stringify(body));
    assert.deepEqual(r.json, { ok: false, error: 'not_configured' });
    assert.equal(r.res.headers.get('cache-control'), 'no-store');
  }
  assert.equal((await s.call(null, { raw: '{' })).json.error, 'bad_json');
  // Нэвтрээгүй хүнд store холбосон эсэхийг хэлэхгүй
  assert.equal((await s.call({ action: 'status' }, { headers: { Authorization: null } })).json.error, 'unauthorized');
  assert.deepEqual(s.order, []);
  assert.equal(s.fake.calls.length, 0);
});

test('cleanVideoIds: 1–20 ширхэг 32 оронтой жижиг hex → давхардалгүй, дарааллаараа; өөр бүхэн null', () => {
  assert.deepEqual(cleanVideoIds([B, A, B]), [B, A]);
  assert.equal(cleanVideoIds(Array(ADMIN_VIDEO_MAX_IDS).fill(A)).length, 1);
  assert.equal(cleanVideoIds(Array.from({ length: ADMIN_VIDEO_MAX_IDS }, (_, i) => vid(i))).length, ADMIN_VIDEO_MAX_IDS);
  for (const bad of [undefined, null, '', A, {}, [], [A, ''], [A, null], [` ${A}`], [`${A}\n`], [A.slice(1)], [`${A}0`], [A.toUpperCase()], [[A]], [{ id: A }], Array(ADMIN_VIDEO_MAX_IDS + 1).fill(A)]) {
    assert.equal(cleanVideoIds(bad), null, JSON.stringify(bad));
  }
});

// ── status ───────────────────────────────────────────────────────────────

test('status: хөтчийн баримтлах хязгаарууд — 40 MB, 400 KB, 180 с; store руу сүлжээний дуудлагагүй', async () => {
  const s = setup();
  const r = await s.call({ action: 'status', ids: 'үл тооно', extra: { a: 1 } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { ok: true, limits: { videoBytes: 41943040, posterBytes: 409600, maxSeconds: 180 } });
  assert.equal(r.res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(s.order, []);
  assert.deepEqual(s.logs, []);
});

// ── start ────────────────────────────────────────────────────────────────

test('start: сервер id үүсгэнэ; хоёр presigned PUT холбоос + толгойнууд + дуусах хугацаа; хөтчийн өгсөн id / нэр / төрөл / хэмжээг ҮЛ ТООНО', async () => {
  const s = setup();
  const r = await s.call({ action: 'start' });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.json).sort(), ['expiresAt', 'id', 'ok', 'poster', 'video']);
  assert.equal(r.json.ok, true);
  assert.match(r.json.id, VIDEO_ID);
  assert.equal(r.json.expiresAt, T0 + UPLOAD_TTL_MS);
  for (const [part, pathname, type] of [[r.json.video, mp4(r.json.id), 'video/mp4'], [r.json.poster, jpg(r.json.id), 'image/jpeg']]) {
    assert.deepEqual(Object.keys(part).sort(), ['headers', 'url']);
    assert.equal(new URL(part.url).searchParams.get('pathname'), pathname);
    assert.equal(part.headers['x-content-type'], type);
    for (const v of Object.values(part.headers)) assert.equal(typeof v, 'string');
  }
  // Store-оос тоолж, зөвшөөрлийн бүртгэлийг уншина (≤ 80 → цэвэрлэгээгүй) → зөвшөөрлөө бүртгээд → id-гаар холбоос авна
  assert.deepEqual(s.order, ['list', GP, CP, ['issue', [r.json.id]]]);
  assert.ok(!s.fake.calls.some((c) => String(c.url).endsWith(`/${CONTENT_DOC}`)), 'дүүрээгүй үед агуулгыг уншихгүй');
  assert.deepEqual(await s.permits(), { [r.json.id]: UNTIL });

  // id бүр шинэ, санамсаргүй
  const ids = new Set([r.json.id]);
  for (let i = 0; i < 5; i++) ids.add((await s.call({ action: 'start' })).json.id);
  assert.equal(ids.size, 6);

  // Хөтөч өөрийн id, зам, төрөл, хэмжээ, хугацаа явуулсан ч сервер огт хэрэглэхгүй
  s.order.length = 0;
  const evil = await s.call({
    action: 'start', id: 'f'.repeat(32), ids: ['f'.repeat(32)], pathname: 'video/../index.html', path: '/etc/passwd', contentType: 'text/html', type: 'text/html',
    allowedContentTypes: ['text/html'], maximumSizeInBytes: 1e12, size: 1e12, validUntil: T0 + 365 * 24 * HOUR, allowOverwrite: true, access: 'private', token: 'x',
  });
  assert.equal(evil.status, 200);
  assert.notEqual(evil.json.id, 'f'.repeat(32));
  assert.match(evil.json.id, VIDEO_ID);
  assert.deepEqual(s.order, ['list', GP, CP, ['issue', [evil.json.id]]], 'store-д зөвхөн серверийн id очно (ганц аргумент)');
  assert.equal(evil.json.expiresAt, T0 + UPLOAD_TTL_MS);
  assert.ok(!evil.text.includes('text/html') && !evil.text.includes('index.html') && !evil.text.includes('passwd'));
  assert.deepEqual(s.logs, []);

  // newId-г тарьж болно (тест) — тэр id-гаар
  const fixed = setup({ newId: () => C });
  assert.equal((await fixed.call({ action: 'start' })).json.id, C);
});

test('start: store дүүрсэн (> 80 объект) → цэвэрлэгээ НЭГ удаа, дахин тоолно; зай гарвал үргэлжилнэ, гарахгүй бол 409 store_full', async () => {
  assert.equal(MAX_VIDEO_OBJECTS, 80);
  const pairs = (s, from, count, ageH) => { for (let i = 0; i < count; i++) s.mem.put(vid(from + i), { ageH }); };

  // Яг 80 объект — дүүрээгүй: цэвэрлэгээгүй
  let s = setup();
  pairs(s, 1, 40, 100);
  let r = await s.call({ action: 'start' });
  assert.equal(r.status, 200);
  assert.deepEqual(s.order, ['list', GP, CP, ['issue', [r.json.id]]]);
  assert.equal(s.mem.objects.size, 80);

  // 82 объект: 36 бичлэг сайтад холбогдсон, 5 нь хуучин өнчин → цэвэрлэгээ 10 объект устгаж, зөвшөөрөл олгоно
  const linked = Array.from({ length: 36 }, (_, i) => vid(100 + i));
  s = setup({ content: { values: valuesWith(...linked) } });
  for (const id of linked) s.mem.put(id, { ageH: 500 });
  pairs(s, 1, 5, 100);
  assert.equal(s.mem.objects.size, 82);
  r = await s.call({ action: 'start' });
  assert.equal(r.status, 200);
  assert.match(r.json.id, VIDEO_ID);
  assert.equal(s.mem.objects.size, 72);
  for (const id of linked) assert.ok(s.mem.objects.has(mp4(id)) && s.mem.objects.has(jpg(id)), 'холбогдсон бичлэг үлдсэн');
  assert.deepEqual(s.order.map((o) => (Array.isArray(o) ? o[0] : o)), ['list', GP, 'list', `get ${CONTENT_DOC}`, 'removeObjects', 'list', CP, 'issue']);
  assert.equal(s.order[4][1].length, 10);
  assert.deepEqual(s.logs, []);

  // 82 объект, бүгд шинэ (48 цагаас дотогш) → цэвэрлэгээ юу ч устгахгүй → 409; зөвшөөрөл олгохгүй
  s = setup();
  pairs(s, 1, 41, 1);
  r = await s.call({ action: 'start' });
  assert.equal(r.status, 409);
  assert.deepEqual(r.json, { ok: false, error: 'store_full' });
  assert.deepEqual(s.order, ['list', GP, 'list', `get ${CONTENT_DOC}`, 'list']);
  assert.equal(s.mem.objects.size, 82);
  assert.equal(await s.permits(), undefined, 'зөвшөөрөл бүртгээгүй');

  // 100 хуучин өнчин объект: нэг цэвэрлэгээ 10-ыг л устгана → 90 → 409; дараагийн хүсэлт → 80 → зөвшөөрнө
  s = setup();
  pairs(s, 1, 50, 100);
  r = await s.call({ action: 'start' });
  assert.equal(r.status, 409);
  assert.equal(s.mem.objects.size, 90);
  assert.equal(s.order.filter((o) => Array.isArray(o) && o[0] === 'removeObjects').length, 1, 'нэг хүсэлтэд цэвэрлэгээ нэг л удаа');
  r = await s.call({ action: 'start' });
  assert.equal(r.status, 200);
  assert.equal(s.mem.objects.size, 80);

  // Агуулга уншигдаагүй / баримт алга → цэвэрлэгээ юу ч устгахгүй → 409
  for (const opt of [{}, { content: null }]) {
    s = setup(opt);
    pairs(s, 1, 41, 100);
    if (opt.content !== null) s.failContent(UNAVAILABLE);
    r = await s.call({ action: 'start' });
    assert.equal(r.status, 409);
    assert.deepEqual(r.json, { ok: false, error: 'store_full' });
    assert.equal(s.mem.objects.size, 82);
    assert.ok(!s.order.some((o) => Array.isArray(o)), 'устгах / зөвшөөрөл олгох дуудлага алга');
    assert.deepEqual(s.logs, [], 'handler-ийн цэвэрлэгээ логлохгүй');
  }
});

test('start: файл нь хараахан ирээгүй, хугацаа нь дуусаагүй зөвшөөрөл бүр 2 объект болж тоологдоно (хулгайлсан token-оор санг дүүргэхгүй)', async () => {
  const open = (from, n, until = T0 + 10 * 60_000) => Object.fromEntries(Array.from({ length: n }, (_, i) => [vid(from + i), until]));
  // 40 объект + 20 нээлттэй зөвшөөрөл = 80 → дүүрээгүй; зөвшөөрөл олгоно, бүртгэлд 21 болно
  let s = setup({ permits: open(500, 20) });
  for (let i = 0; i < 20; i++) s.mem.put(vid(1 + i), { ageH: 1 });
  let r = await s.call({ action: 'start' });
  assert.equal(r.status, 200);
  assert.equal(Object.keys(await s.permits()).length, 21);
  // Дахин нэг: 40 + 2×21 = 82 > 80 → цэвэрлэгээ (бүгд шинэ — юу ч устахгүй) → 409; бүртгэл өөрчлөгдөхгүй
  s.order.length = 0;
  r = await s.call({ action: 'start' });
  assert.equal(r.status, 409);
  assert.deepEqual(r.json, { ok: false, error: 'store_full' });
  assert.deepEqual(s.order, ['list', GP, 'list', `get ${CONTENT_DOC}`, 'list']);
  assert.equal(Object.keys(await s.permits()).length, 21);
  // 31 минутын дараа бүх зөвшөөрлийн хугацаа дуусна → дахин олгоно; бичихдээ хугацаа нь дууссаныг хасна
  s.advance(31 * 60_000);
  r = await s.call({ action: 'start' });
  assert.equal(r.status, 200);
  assert.deepEqual(await s.permits(), { [r.json.id]: T0 + 31 * 60_000 + UPLOAD_TTL_MS + PERMIT_MARGIN_MS });

  // Файл нь ирсэн зөвшөөрлийг давхар тоолохгүй: 80 объект (40 бичлэг), бүгд зөвшөөрөлтэй → 80 → олгоно
  const ids = Array.from({ length: 40 }, (_, i) => vid(700 + i));
  s = setup({ permits: Object.fromEntries(ids.map((id) => [id, T0 + 60_000])) });
  for (const id of ids) s.mem.put(id, { ageH: 0 });
  assert.equal((await s.call({ action: 'start' })).status, 200);

  // Буруу хэлбэрийн мөрийг үл тооно (хугацаа дууссан, id буруу, тоо биш)
  const junk = { [vid(1)]: T0 - 1, [vid(2)]: T0, ['F'.repeat(32)]: T0 + HOUR, x: T0 + HOUR, [vid(3)]: 'soon', [vid(4)]: T0 + 0.5, [vid(5)]: T0 + HOUR };
  assert.deepEqual(openPermits({ permits: junk }, T0), { [vid(5)]: T0 + HOUR });
  for (const data of [undefined, null, {}, { permits: null }, { permits: [] }, { permits: 'x' }]) assert.deepEqual(openPermits(data, T0), {});
  s = setup({ permits: junk });
  r = await s.call({ action: 'start' });
  assert.deepEqual(await s.permits(), { [vid(5)]: T0 + HOUR, [r.json.id]: UNTIL }, 'бичихдээ хогийг хасна');
});

test('start: зэрэг хоёр хүсэлт бүртгэлийг дарахгүй — уншсан хувилбар өөрчлөгдсөн бол дахин уншиж НЭГ удаа оролдоно; дахин зөрвөл 502', async () => {
  // Яг бичихийн өмнө өөр хүсэлт зөвшөөрөл бүртгэв → precondition алдаа → дахин уншиж хоёуланг нь хадгална
  let once = true;
  let s = setup({
    beforeCommit: async (real) => {
      if (!once) return;
      once = false;
      await real.commit([setWrite(PERMITS_DOC, { permits: { [C]: T0 + HOUR } }, { exists: false })]);
    },
  });
  let r = await s.call({ action: 'start' });
  assert.equal(r.status, 200);
  assert.deepEqual(s.order, ['list', GP, CP, GP, CP, ['issue', [r.json.id]]]);
  assert.deepEqual(await s.permits(), { [C]: T0 + HOUR, [r.json.id]: UNTIL });

  // Дахин уншихад дүүрсэн болсон → 409, бүртгэлд нэмэхгүй
  once = true;
  s = setup({
    beforeCommit: async (real) => {
      if (!once) return;
      once = false;
      await real.commit([setWrite(PERMITS_DOC, { permits: Object.fromEntries(Array.from({ length: 41 }, (_, i) => [vid(900 + i), T0 + HOUR])) }, { exists: false })]);
    },
  });
  r = await s.call({ action: 'start' });
  assert.equal(r.status, 409);
  assert.deepEqual(r.json, { ok: false, error: 'store_full' });
  assert.equal(Object.keys(await s.permits()).length, 41);

  // Хоёр удаа зөрвөл → 502 store_error, холбоос олгохгүй
  let n = 0;
  s = setup({ beforeCommit: async (real) => { n++; await real.commit([setWrite(PERMITS_DOC, { permits: { [vid(n)]: T0 + HOUR } })]); } });
  r = await s.call({ action: 'start' });
  assert.equal(r.status, 502);
  assert.deepEqual(r.json, { ok: false, error: 'store_error' });
  assert.deepEqual(s.logs, ['[video] admin: хадгалалтын алдаа (FirestoreError)']);
  assert.ok(!s.order.some((o) => Array.isArray(o) && o[0] === 'issue'));
});

test('delete: зөвшөөрлийн бүртгэлд ХҮРЭХГҮЙ — presigned холбоос устгалын дараа ч хүчинтэй тул start + delete давтаж дээд тоог тойрохгүй', async () => {
  const s = setup({ permits: { [A]: T0 + HOUR, [B]: T0 + HOUR } });
  s.mem.put(A, { video: null });
  const r = await s.call({ action: 'delete', ids: [A] });
  assert.deepEqual(r.json, { ok: true, deleted: [A], kept: [] });
  assert.deepEqual(s.order, [`get ${CONTENT_DOC}`, ['remove', [A]]]);
  assert.deepEqual(await s.permits(), { [A]: T0 + HOUR, [B]: T0 + HOUR }, 'хугацаагаараа л дуусна');

  // Хулгайлсан token-оор: start → delete давтана → устгасан зөвшөөрөл ч тоологдсоор, 41 дэх нь 409
  const t = setup();
  let issued = 0;
  for (let i = 0; i < 45; i++) {
    const x = await t.call({ action: 'start' });
    if (x.status !== 200) { assert.equal(x.status, 409); break; }
    issued++;
    await t.call({ action: 'delete', ids: [x.json.id] });
  }
  assert.equal(issued, 41, '2×40 = 80 ≤ 80 → 41 дэх нь олгогдоно, 42 дахь нь 409');
  // Хугацаа нь дуусмагц дахин олгоно
  t.advance(UPLOAD_TTL_MS + PERMIT_MARGIN_MS + 1);
  assert.equal((await t.call({ action: 'start' })).status, 200);
});

test('start: нүүр зураг л ирсэн зөвшөөрлийн бичлэгийн файл тоологдсоор (файл бүрээр, id-аар биш)', async () => {
  // 30 зөвшөөрөл, тус бүрийн нүүр зураг л ирсэн (30 объект) + бичлэгийн 30 файл хүлээгдэж байна = 60; өөр 10 бүтэн бичлэг (20) = 80 → олгоно
  const ids = Array.from({ length: 30 }, (_, i) => vid(300 + i));
  let s = setup({ permits: Object.fromEntries(ids.map((id) => [id, T0 + HOUR])) });
  for (const id of ids) s.mem.put(id, { video: null, ageH: 0 });
  for (let i = 0; i < 10; i++) s.mem.put(vid(400 + i), { ageH: 0 });
  assert.equal((await s.call({ action: 'start' })).status, 200);
  // Дараагийнх нь: 60 + 20 + 2 (сая олгосон) = 82 → 409
  assert.equal((await s.call({ action: 'start' })).status, 409);
  // Бүх файл нь ирсэн зөвшөөрөл давхар тоологдохгүй
  s = setup({ permits: Object.fromEntries(ids.map((id) => [id, T0 + HOUR])) });
  for (const id of ids) s.mem.put(id, { ageH: 0 });   // 60 объект
  assert.equal((await s.call({ action: 'start' })).status, 200);   // 60 + 2 (шинэ нь хараахан тоологдоогүй) → олгоно
});

// ── verify ───────────────────────────────────────────────────────────────

test('verify: хоёр файл ХОЁУЛАА байвал { url, bytes } (store-ийн буцаасан хаяг); аль нэг нь алга → null; хүсэлтийн дарааллаар', async () => {
  const s = setup();
  s.mem.put(A, { video: 31_000_000, poster: 55_000 });
  s.mem.put(B, { poster: null });    // нүүр зураг очоогүй
  s.mem.put(C, { video: null });     // бичлэг очоогүй
  const D = vid(0xd4);
  const r = await s.call({ action: 'verify', ids: [D, A, B, C, A] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { ok: true, files: { [D]: null, [A]: { url: urlOf(A), bytes: 31_000_000 }, [B]: null, [C]: null } });
  assert.deepEqual(Object.keys(r.json.files), [D, A, B, C]);
  assert.ok(HOSTED_VIDEO.test(r.json.files[A].url));
  assert.deepEqual(s.order.map((o) => o[0]), ['head', 'head', 'head', 'head'], 'давхардсан id-г нэг л шалгана');
  assert.equal(s.fake.calls.length, 0, 'verify агуулгыг уншихгүй');
  assert.deepEqual(s.logs, []);
});

test('verify: store-ийн буцаасан хаяг сайтын зөвшөөрдөг хэлбэртэй биш → 502 store_url (хаягийг буцаахгүй)', async () => {
  const bad = {
    'өөр хост': (id) => ({ url: `https://evil.example/video/${id}.mp4`, bytes: 1, posterUrl: `https://evil.example/video/${id}.jpg`, posterBytes: 1 }),
    'өөр (нийтийн) сан': (id) => ({ url: `https://${STORE}.public.blob.vercel-storage.com/video/${id}.mp4`, bytes: 1, posterUrl: `https://${STORE}.public.blob.vercel-storage.com/video/${id}.jpg`, posterBytes: 1 }),
    'private store': (id) => ({ url: `https://${STORE}.private.blob.vercel-storage.com/video/${id}.mp4`, bytes: 1, posterUrl: `https://${STORE}.private.blob.vercel-storage.com/video/${id}.jpg`, posterBytes: 1 }),
    'http': (id) => ({ url: `http://${HOST}/video/${id}.mp4`, bytes: 1, posterUrl: `http://${HOST}/video/${id}.jpg`, posterBytes: 1 }),
    'санамсаргүй дагавартай': (id) => ({ url: `https://${HOST}/video/${id}-AbCd12.mp4`, bytes: 1, posterUrl: `https://${HOST}/video/${id}-AbCd12.jpg`, posterBytes: 1 }),
    'өөр бичлэгийн хаяг': () => ({ url: urlOf(B), bytes: 1, posterUrl: `https://${HOST}/${jpg(B)}`, posterBytes: 1 }),
    'нүүр зураг өөр газар': (id) => ({ url: urlOf(id), bytes: 1, posterUrl: `https://other1234.public.blob.vercel-storage.com/${jpg(id)}`, posterBytes: 1 }),
    'нүүр зургийн хаяг алга': (id) => ({ url: urlOf(id), bytes: 1 }),
    'query-тэй': (id) => ({ url: `${urlOf(id)}?download=1`, bytes: 1, posterUrl: `https://${HOST}/${jpg(id)}`, posterBytes: 1 }),
    'хаяг мөр биш': () => ({ url: null, bytes: 1, posterUrl: null, posterBytes: 1 }),
  };
  for (const [name, make] of Object.entries(bad)) {
    const s = setup();
    s.mem.put(A);
    s.mem.store.head = async (id) => make(id);
    const r = await s.call({ action: 'verify', ids: [A] });
    assert.equal(r.status, 502, name);
    assert.deepEqual(r.json, { ok: false, error: 'store_url' }, name);
    assert.deepEqual(s.logs, [], name);
  }
  // Нэг нь л буруу байсан ч бүх хариу татгалзана (зөв хаягуудыг ч буцаахгүй)
  const s = setup();
  s.mem.put(A);
  s.mem.put(B);
  const good = s.mem.store.head;
  s.mem.store.head = async (id) => (id === B ? { url: `https://evil.example/video/${id}.mp4`, bytes: 1, posterUrl: 'x', posterBytes: 1 } : good(id));
  const r = await s.call({ action: 'verify', ids: [A, B] });
  assert.deepEqual(r.json, { ok: false, error: 'store_url' });
  assert.ok(!r.text.includes('evil.example') && !r.text.includes(HOST));
});

test('verify: зэрэг уншилт ≤ 10; 20 id бүгд шалгагдана; хугацааны хязгаар функцийн maxDuration-д багтана', async () => {
  let live = 0;
  let peak = 0;
  const seen = [];
  const s = setup();
  s.mem.store.head = async (id) => {
    live++;
    peak = Math.max(peak, live);
    await new Promise((r) => setTimeout(r, 2));
    seen.push(id);
    live--;
    return null;
  };
  const ids = Array.from({ length: ADMIN_VIDEO_MAX_IDS }, (_, i) => vid(i + 1));
  const r = await s.call({ action: 'verify', ids });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.json.files), ids);
  assert.deepEqual([...seen].sort(), ids);
  assert.equal(peak, ADMIN_VIDEO_CONCURRENCY);
  // Хамгийн муу тохиолдол: 20 id / 10 зэрэг × нэг уншилтын дээд хугацаа (хоёр файлыг зэрэг уншина) < maxDuration (vercel.json: 30 с)
  assert.ok(Math.ceil(ADMIN_VIDEO_MAX_IDS / ADMIN_VIDEO_CONCURRENCY) * STORE_TIMEOUT_MS < 30_000);
});

// ── delete ───────────────────────────────────────────────────────────────

test('delete: нийтэлсэн агуулгад байгаа бичлэг ҮЛДЭНЭ (kept), бусдын ХОЁР файл устна (deleted); агуулгыг уншсаны ДАРАА л', async () => {
  const s = setup({ content: { values: valuesWith(A), updatedAt: new Date(T0 - HOUR) } });
  s.mem.put(A);
  s.mem.put(B);
  s.mem.put(C, { video: null });   // хагас очсон (нүүр зураг л) — мөн арилна
  const D = vid(0xd4);              // store-д огт байхгүй
  const r = await s.call({ action: 'delete', ids: [B, A, C, D, B] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { ok: true, deleted: [B, C, D], kept: [A] });
  assert.deepEqual([...s.mem.objects.keys()].sort(), [jpg(A), mp4(A)].sort());
  assert.deepEqual(s.order, [`get ${CONTENT_DOC}`, ['remove', [B, C, D]]]);
  assert.deepEqual(s.logs, []);

  // Бүгд холбогдсон → store руу огт хүрэхгүй
  s.order.length = 0;
  const all = await s.call({ action: 'delete', ids: [A] });
  assert.deepEqual(all.json, { ok: true, deleted: [], kept: [A] });
  assert.deepEqual(s.order, [`get ${CONTENT_DOC}`]);
  assert.ok(s.mem.objects.has(mp4(A)));

  // id нь values-д ХААНА Ч (хаягийн хэсэг биш ч) байвал үлдэнэ
  const loose = setup({ content: { values: JSON.stringify({ note: `хуучин ${B} дугаар` }) } });
  loose.mem.put(B);
  assert.deepEqual((await loose.call({ action: 'delete', ids: [B, A] })).json, { ok: true, deleted: [A], kept: [B] });
  assert.equal(loose.mem.objects.size, 2);
});

test('delete: агуулгын баримт огт байхгүй → `settings/site` уншигдаж байвал л холбоосгүй гэж үзнэ; тэр ч алга / уншигдаагүй бол 503, ЮУ Ч устахгүй', async () => {
  // Нүүр хуудсыг admin-аас хараахан хадгалаагүй сайт: тохиргооны баримт байгаа = admin-ий бичдэг сан мөн → устгана
  const s = setup({ content: null });
  s.mem.put(A);
  s.mem.put(B);
  const r = await s.call({ action: 'delete', ids: [A, B] });
  assert.deepEqual(r.json, { ok: true, deleted: [A, B], kept: [] });
  assert.equal(s.mem.objects.size, 0);
  assert.deepEqual(s.order, [`get ${CONTENT_DOC}`, `get ${CONTENT_PROBE_DOC}`, ['remove', [A, B]]]);

  // Хоёр баримт хоёулаа алга: сервер өөр төсөл / сан руу зааж байж магадгүй (Firestore-ийн клиент аливаа 404-ийг null болгодог)
  // → нийтэлсэн бичлэгийг «холбоосгүй» гэж харж устгахгүй
  const blind = setup({ content: null, probe: null });
  blind.mem.put(A);
  const b = await blind.call({ action: 'delete', ids: [A] });
  assert.equal(b.status, 503);
  assert.deepEqual(b.json, { ok: false, error: 'content_unavailable' });
  assert.equal(b.res.headers.get('cache-control'), 'no-store');
  assert.equal(blind.mem.objects.size, 2);
  assert.deepEqual(blind.order, [`get ${CONTENT_DOC}`, `get ${CONTENT_PROBE_DOC}`]);
  assert.deepEqual(blind.logs, []);

  // Нотлох баримт уншигдаагүй (Firestore алдаа, сүлжээ) → мөн адил
  for (const failure of [UNAVAILABLE, { throw: new TypeError('network down') }]) {
    const broken = setup({ content: null });
    broken.mem.put(A);
    broken.fake.failNext.push({ match: (u) => String(u).endsWith(`/${CONTENT_PROBE_DOC}`), ...failure });
    const x = await broken.call({ action: 'delete', ids: [A] });
    assert.equal(x.status, 503, JSON.stringify(failure));
    assert.deepEqual(x.json, { ok: false, error: 'content_unavailable' });
    assert.equal(broken.mem.objects.size, 2);
    assert.deepEqual(broken.order, [`get ${CONTENT_DOC}`, `get ${CONTENT_PROBE_DOC}`]);
  }
});

test('delete: агуулга уншигдаагүй (Firestore алдаа, values мөр биш) → 503 content_unavailable, ЮУ Ч устахгүй, store руу хүрэхгүй', async () => {
  for (const failure of [UNAVAILABLE, { status: 403, body: { error: { code: 403, status: 'PERMISSION_DENIED', message: 'x' } } }, { status: 500, body: 'html' }, { throw: new TypeError('network down') }]) {
    const s = setup({ content: { values: valuesWith() } });
    s.mem.put(A);
    s.failContent(failure);
    const r = await s.call({ action: 'delete', ids: [A] });
    assert.equal(r.status, 503, JSON.stringify(failure));
    assert.deepEqual(r.json, { ok: false, error: 'content_unavailable' });
    assert.equal(r.res.headers.get('cache-control'), 'no-store');
    assert.equal(s.mem.objects.size, 2);
    assert.deepEqual(s.order, [`get ${CONTENT_DOC}`]);
  }
  for (const content of [{ values: 42 }, { values: null }, { other: 'x' }, {}]) {
    const s = setup({ content });
    s.mem.put(A);
    const r = await s.call({ action: 'delete', ids: [A] });
    assert.equal(r.status, 503, JSON.stringify(content));
    assert.deepEqual(r.json, { ok: false, error: 'content_unavailable' });
    assert.equal(s.mem.objects.size, 2);
    assert.deepEqual(s.order, [`get ${CONTENT_DOC}`]);
  }
});

// ── Store-ийн алдаа, лог ─────────────────────────────────────────────────

test('store-ийн алдаа → 502 store_error; лог = тогтмол мессеж + алдааны АНГИЙН нэр (token, id, хаяг, мессеж орохгүй)', async () => {
  class BlobAccessError extends Error {}
  const leak = `Access denied for https://${HOST}/${mp4(A)}`;
  const cases = [
    ['start: тоолох', { action: 'start' }, 'list', new BlobAccessError(leak), 'BlobAccessError'],
    ['start: зөвшөөрөл', { action: 'start' }, 'issue', new VideoStoreTimeout(), 'VideoStoreTimeout'],
    ['verify', { action: 'verify', ids: [A, B] }, 'head', new BlobAccessError(leak), 'BlobAccessError'],
    ['delete', { action: 'delete', ids: [A] }, 'remove', new TypeError(leak), 'TypeError'],
  ];
  for (const [name, body, method, error, kind] of cases) {
    const s = setup();
    s.mem.put(A);
    s.mem.fail[method] = error;
    const r = await s.call(body);
    assert.equal(r.status, 502, name);
    assert.deepEqual(r.json, { ok: false, error: 'store_error' }, name);
    assert.equal(r.res.headers.get('cache-control'), 'no-store', name);
    assert.deepEqual(s.logs, [`[video] admin: хадгалалтын алдаа (${kind})`], name);
    assert.equal(s.mem.objects.size, 2, `${name}: юу ч устаагүй`);
    for (const m of s.logs) {
      assert.ok(!/[0-9a-f]{32}|https?:|Access denied/.test(m), name);
      for (const token of s.tokens) assert.ok(!m.includes(token) && !m.includes(token.split('.')[2]), name);
    }
  }
  // start: зөвшөөрлийн бүртгэл уншигдаагүй / бичигдээгүй (Firestore) → 502 store_error, холбоос олгохгүй
  for (const [name, match] of [['унших', (u) => String(u).endsWith(`/${PERMITS_DOC}`)], ['бичих', (u) => String(u).endsWith(':commit')]]) {
    const f = setup();
    f.fake.failNext.push({ match, ...UNAVAILABLE });
    const r = await f.call({ action: 'start' });
    assert.equal(r.status, 502, name);
    assert.deepEqual(r.json, { ok: false, error: 'store_error' }, name);
    assert.deepEqual(f.logs, ['[video] admin: хадгалалтын алдаа (FirestoreError)'], name);
    assert.ok(!f.order.some((o) => Array.isArray(o) && o[0] === 'issue'), `${name}: холбоос олгоогүй`);
  }
  // verify: нэг уншилт унавал үлдсэнийг эхлүүлэхгүй (зэрэг эхэлсэн хэсгээс цааш)
  const s = setup();
  let heads = 0;
  s.mem.store.head = async () => { heads++; throw new VideoStoreTimeout(); };
  const r = await s.call({ action: 'verify', ids: Array.from({ length: ADMIN_VIDEO_MAX_IDS }, (_, i) => vid(i + 1)) });
  assert.equal(r.status, 502);
  assert.equal(heads, ADMIN_VIDEO_CONCURRENCY);
  assert.deepEqual(s.logs, ['[video] admin: хадгалалтын алдаа (VideoStoreTimeout)']);
});

// ── Жинхэнэ video-store давхаргаар (хуурамч SDK) ─────────────────────────────

test('бүтэн урсгал жинхэнэ video-store давхаргаар (хуурамч SDK): start → хөтөч хоёр файлаа илгээнэ → verify → delete', async () => {
  const objects = new Map();
  const sdkCalls = [];
  class BlobNotFoundError extends Error {}
  const sdk = {
    BlobNotFoundError,
    async issueSignedToken(o) {
      sdkCalls.push(['issueSignedToken', o.pathname]);
      return { delegationToken: `${b64({ storeId: `store_${STORE}`, pathname: o.pathname, operations: o.operations, validUntil: o.validUntil })}.c2ln`, clientSigningToken: 'signing', validUntil: o.validUntil };
    },
    async presignUrl(signed, o) {
      return { presignedUrl: `https://blob-api.test/?${new URLSearchParams({ pathname: o.pathname, 'vercel-blob-delegation': signed.delegationToken, 'vercel-blob-signature': 'sig' })}` };
    },
    parseStoreIdFromDelegationToken: (token) => JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString('utf8')).storeId.replace(/^store_/, ''),
    async head(pathname) {
      sdkCalls.push(['head', pathname]);
      if (!objects.has(pathname)) throw new BlobNotFoundError('missing');
      return { url: `https://${HOST}/${pathname}`, pathname, size: objects.get(pathname), uploadedAt: new Date(T0) };
    },
    async del(pathnames) {
      sdkCalls.push(['del', [...pathnames]]);
      for (const p of pathnames) objects.delete(p);
    },
    async list() {
      sdkCalls.push(['list']);
      return { blobs: [...objects].map(([pathname, size]) => ({ pathname, size, uploadedAt: new Date(T0) })), hasMore: false };
    },
  };
  const token = ['vercel', 'blob', 'rw', STORE, 'z'.repeat(24)].join('_');
  const store = createVideoStore({ env: { BLOB_READ_WRITE_TOKEN: token }, importer: async () => sdk, now: () => T0 });
  const s = setup({ store, content: { values: valuesWith() } });

  const started = await s.call({ action: 'start' });
  assert.equal(started.status, 200);
  const { id } = started.json;
  assert.match(id, VIDEO_ID);
  assert.equal(started.json.expiresAt, T0 + UPLOAD_TTL_MS);
  assert.equal(new URL(started.json.video.url).searchParams.get('pathname'), mp4(id));
  assert.equal(new URL(started.json.poster.url).searchParams.get('pathname'), jpg(id));
  assert.deepEqual(started.json.video.headers, { 'x-api-version': '13', 'x-vercel-blob-access': 'public', 'x-vercel-blob-store-id': STORE, 'x-content-type': 'video/mp4' });
  assert.deepEqual(started.json.poster.headers, { 'x-api-version': '13', 'x-vercel-blob-access': 'public', 'x-vercel-blob-store-id': STORE, 'x-content-type': 'image/jpeg' });
  assert.ok(!started.text.includes(token), 'хариунд store-ийн token алга');
  assert.deepEqual(sdkCalls.map((c) => c[0]).sort(), ['issueSignedToken', 'issueSignedToken', 'list']);

  // Хөтөч файлаа илгээхээс өмнө: байхгүй
  assert.deepEqual((await s.call({ action: 'verify', ids: [id] })).json, { ok: true, files: { [id]: null } });
  // Нүүр зураг очсон, бичлэг хараахан үгүй
  objects.set(jpg(id), 50_000);
  assert.deepEqual((await s.call({ action: 'verify', ids: [id] })).json, { ok: true, files: { [id]: null } });
  objects.set(mp4(id), 12_000_000);
  const verified = await s.call({ action: 'verify', ids: [id] });
  assert.deepEqual(verified.json, { ok: true, files: { [id]: { url: urlOf(id), bytes: 12_000_000 } } });
  assert.ok(HOSTED_VIDEO.test(verified.json.files[id].url), 'сайтын зөвшөөрдөг хаяг');

  // Хадгалаагүй (агуулгад байхгүй) бичлэгийг устгана → хоёр файл нэг дуудлагаар
  sdkCalls.length = 0;
  const removed = await s.call({ action: 'delete', ids: [id] });
  assert.deepEqual(removed.json, { ok: true, deleted: [id], kept: [] });
  assert.deepEqual(sdkCalls, [['del', [mp4(id), jpg(id)]]]);
  assert.equal(objects.size, 0);
  assert.deepEqual((await s.call({ action: 'verify', ids: [id] })).json, { ok: true, files: { [id]: null } });
  assert.deepEqual(s.logs, []);
});

// ── Entry ────────────────────────────────────────────────────────────────

test('entry (api/admin-video.js): GET → 405; POST хамгаалалттай (origin-гүй → 403) — импорт нь сүлжээ, env, SDK шаардахгүй', async () => {
  const entry = await import('../../api/admin-video.js');
  assert.deepEqual(Object.keys(entry).sort(), ['GET', 'POST']);
  const g = entry.GET();
  assert.equal(g.status, 405);
  assert.equal(g.headers.get('allow'), 'POST');
  assert.equal(g.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await g.json(), { ok: false, error: 'method' });
  const p = await entry.POST(new Request('https://www.skinaid.mn/api/admin-video', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"action":"status"}' }));
  assert.equal(p.status, 403);
  assert.deepEqual(await p.json(), { ok: false, error: 'origin' });
});
