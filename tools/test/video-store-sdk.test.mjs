// Нүүр хуудасны видеоны хадгалалт — api/_lib/video-store.js (Vercel Blob-ийн SDK-г тойрсон нимгэн давхарга). Хоёр хэсэг:
//   1) ХУУРАМЧ SDK (importer тарина) — үргэлж ажиллана: нэвтрэлтийн сонголт, зам/төрөл/хэмжээ, хуудаслалт, хугацааны хязгаар
//   2) ЖИНХЭНЭ @vercel/blob (node_modules-д байвал) — нутгийн хуурамч HTTP сервер (127.0.0.1) руу: SDK-ийн бодит хүсэлт,
//      presigned холбоосын бүтэц, «олдсонгүй» алдааны анги, давталтгүй таслалт. Vercel рүү НЭГ Ч хүсэлт явахгүй
//      (VERCEL_BLOB_API_URL = нутгийн сервер; token-ийг ил дамжуулдаг тул SDK-ийн OIDC хайлт огт ажиллахгүй).
// Бүх token, store-ийн нэр ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { blobConfig } from '../../api/_lib/config.js';
import { planSweep, SWEEP_GRACE_MS } from '../../api/_lib/video-sweep.js';
import {
  BLOB_API_VERSION, createVideoStore, errorKind, HOSTED_VIDEO, LIST_HARD_STOP, STORE_TIMEOUT_MS, UPLOAD_TTL_MS, VIDEO_CACHE_MAX_AGE_S,
  VIDEO_ID, VIDEO_LIMITS, VIDEO_OBJECT, VIDEO_PREFIX, VideoStoreBadResponse, VideoStoreError, VideoStoreNotConfigured, VideoStoreTimeout,
} from '../../api/_lib/video-store.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const STORE = 'abcd1234efgh5678';
// Нийтийн хаягийн хост = манай сан (сайтын шалгуурт тогтмол). STORE нь зөвхөн токен / store-id-ийн зохиомол утга.
const HOST = '5zpkqq2ikwuk26te.public.blob.vercel-storage.com';
// Зохиомол read-write token — хэлбэр нь л зөв (нэг мөрөөр бичихгүй: нууц хайгч хэрэгслүүд жинхэнэ гэж андуурахгүй)
const TOKEN = ['vercel', 'blob', 'rw', STORE, 'x'.repeat(24)].join('_');
const ENV_TOKEN = { BLOB_READ_WRITE_TOKEN: TOKEN };
const ENV_OIDC = { BLOB_STORE_ID: `store_${STORE}` };
const ID_A = 'a'.repeat(32);
const ID_B = 'b'.repeat(32);
const T0 = Date.parse('2026-12-12T02:00:00Z');
const b64url = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

// ── 1) Хуурамч SDK ────────────────────────────────────────────────────────

/** Санах ойн хуурамч `@vercel/blob`: дуудлага бүрийг бүртгэнэ. over = функц солих */
function fakeSdk(over = {}, { pageSize = 1000 } = {}) {
  class BlobNotFoundError extends Error {}
  const calls = [];
  const objects = new Map();   // pathname → { size, uploadedAt (ms) }
  const mod = {
    BlobNotFoundError,
    async issueSignedToken(o) {
      calls.push({ fn: 'issueSignedToken', o });
      return { delegationToken: `${b64url({ storeId: `store_${STORE}`, pathname: o.pathname, operations: o.operations, validUntil: o.validUntil })}.sig`, clientSigningToken: 'signing-key', validUntil: o.validUntil };
    },
    async presignUrl(signed, o) {
      calls.push({ fn: 'presignUrl', signed, o });
      return { presignedUrl: `https://blob-api.test/?${new URLSearchParams({ pathname: o.pathname, 'vercel-blob-delegation': signed.delegationToken, 'vercel-blob-signature': 'sig' })}` };
    },
    parseStoreIdFromDelegationToken(token) {
      return JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString('utf8')).storeId.replace(/^store_/, '');
    },
    async head(pathname, o) {
      calls.push({ fn: 'head', pathname, o });
      const b = objects.get(pathname);
      if (!b) throw new BlobNotFoundError('The requested blob does not exist');
      return { url: `https://${HOST}/${pathname}`, pathname, size: b.size, uploadedAt: new Date(b.uploadedAt) };
    },
    async del(pathnames, o) {
      calls.push({ fn: 'del', pathnames, o });
      for (const p of pathnames) objects.delete(p);
    },
    async list(o) {
      calls.push({ fn: 'list', o });
      const all = [...objects.keys()].filter((p) => p.startsWith(o.prefix)).sort();
      const from = o.cursor ? Number(o.cursor) : 0;
      const page = all.slice(from, from + pageSize);
      const more = from + pageSize < all.length;
      return { blobs: page.map((pathname) => ({ pathname, size: objects.get(pathname).size, uploadedAt: new Date(objects.get(pathname).uploadedAt) })), hasMore: more, cursor: more ? String(from + pageSize) : undefined };
    },
    ...over,
  };
  const state = { imports: 0 };
  const importer = async (name) => {
    state.imports++;
    assert.equal(name, '@vercel/blob');
    return mod;
  };
  const put = (id, { video = 1000, poster = 100, at = T0 } = {}) => {
    if (video !== null) objects.set(`video/${id}.mp4`, { size: video, uploadedAt: at });
    if (poster !== null) objects.set(`video/${id}.jpg`, { size: poster, uploadedAt: at });
  };
  return { mod, calls, objects, importer, state, put, of: (fn) => calls.filter((c) => c.fn === fn) };
}

test('тогтмол: HOSTED_VIDEO, VIDEO_OBJECT яг энэ бичлэгээр (сайтын хуулбартай тулгах мөр), хязгаарууд', () => {
  const text = readFileSync(join(ROOT, 'api/_lib/video-store.js'), 'utf8').split('\n');
  assert.ok(text.includes(String.raw`export const HOSTED_VIDEO = /^https:\/\/5zpkqq2ikwuk26te\.public\.blob\.vercel-storage\.com\/video\/[0-9a-f]{32}\.mp4$/;`));
  assert.ok(text.includes(String.raw`export const VIDEO_OBJECT = /^video\/[0-9a-f]{32}\.(mp4|jpg)$/;`));
  assert.deepEqual({ ...VIDEO_LIMITS }, { videoBytes: 41943040, posterBytes: 409600, maxSeconds: 180 });
  assert.ok(Object.isFrozen(VIDEO_LIMITS));
  assert.equal(VIDEO_LIMITS.videoBytes, 40 * 1024 * 1024);
  assert.equal(VIDEO_LIMITS.posterBytes, 400 * 1024);
  assert.equal(UPLOAD_TTL_MS, 30 * 60_000);
  assert.equal(VIDEO_CACHE_MAX_AGE_S, 86_400);
  assert.equal(STORE_TIMEOUT_MS, 10_000);
  assert.equal(LIST_HARD_STOP, 1000);
  assert.equal(VIDEO_PREFIX, 'video/');

  assert.ok(HOSTED_VIDEO.test(`https://${HOST}/video/${ID_A}.mp4`));
  for (const bad of [
    `http://${HOST}/video/${ID_A}.mp4`, `https://${HOST}/video/${ID_A}.jpg`, `https://${HOST}/video/${ID_A}.mp4?x=1`, `https://${HOST}/video/${ID_A}.mp4#t`,
    `https://${HOST}/video/${ID_A.slice(1)}.mp4`, `https://${HOST}/video/${ID_A.toUpperCase()}.mp4`, `https://${HOST}/other/${ID_A}.mp4`,
    `https://${HOST}.evil.example/video/${ID_A}.mp4`, `https://evil.example/${HOST}/video/${ID_A}.mp4`, `https://${STORE}.blob.vercel-storage.com/video/${ID_A}.mp4`,
    `https://ab.public.blob.vercel-storage.com/video/${ID_A}.mp4`, `https://${HOST}/video/${ID_A}.mp4\n`, ` https://${HOST}/video/${ID_A}.mp4`,
    `https://${STORE}.public.blob.vercel-storage.com/video/${ID_A}.mp4`, // өөр сан
  ]) assert.ok(!HOSTED_VIDEO.test(bad), bad);
  for (const ok of [`video/${ID_A}.mp4`, `video/${ID_A}.jpg`]) assert.ok(VIDEO_OBJECT.test(ok), ok);
  for (const bad of [`video/${ID_A}.webm`, `video/${ID_A}.jpeg`, `video/${ID_A}.mp4.bak`, `video/x/${ID_A}.mp4`, `/video/${ID_A}.mp4`, `image/${ID_A}.jpg`, `video/${ID_A.slice(1)}.mp4`, `video/${ID_A.toUpperCase()}.mp4`, `video/${ID_A}`]) {
    assert.ok(!VIDEO_OBJECT.test(bad), bad);
  }
  assert.ok(VIDEO_ID.test(ID_A) && !VIDEO_ID.test(`${ID_A}0`) && !VIDEO_ID.test(ID_A.toUpperCase()) && !VIDEO_ID.test(`${ID_A}\n`));
});

test('blobConfig: зөв хэлбэртэй утга л; буруу / хоосон = тохируулаагүй', () => {
  assert.deepEqual(blobConfig({}), { storeId: '', token: '' });
  assert.deepEqual(blobConfig({ BLOB_STORE_ID: ` store_${STORE} `, BLOB_READ_WRITE_TOKEN: ` ${TOKEN}\n` }), { storeId: `store_${STORE}`, token: TOKEN });
  for (const bad of ['abc', 'store id', 'https://x/y', `${'a'.repeat(101)}`, 'a/b/c/d']) assert.equal(blobConfig({ BLOB_STORE_ID: bad }).storeId, '', bad);
  for (const bad of ['token', `vercel_blob_rw_${STORE}`, `vercel_blob_client_${STORE}_xyz`, `vercel_blob_rw__xyz`, `vercel_blob_rw_${STORE}_a b`]) {
    assert.equal(blobConfig({ BLOB_READ_WRITE_TOKEN: bad }).token, '', bad);
  }
  assert.equal(createVideoStore({ env: {} }).configured(), false);
  assert.equal(createVideoStore({ env: { BLOB_STORE_ID: 'x', BLOB_READ_WRITE_TOKEN: 'y' } }).configured(), false);
  assert.equal(createVideoStore({ env: ENV_TOKEN }).configured(), true);
  assert.equal(createVideoStore({ env: ENV_OIDC }).configured(), true);
});

test('холбоогүй store: дуудлага бүр VideoStoreNotConfigured — SDK-г ачаалахгүй', async () => {
  const f = fakeSdk();
  const store = createVideoStore({ env: {}, importer: f.importer });
  for (const run of [() => store.list(), () => store.issue(ID_A), () => store.head(ID_A), () => store.remove([ID_A]), () => store.removeObjects([`video/${ID_A}.mp4`])]) {
    await assert.rejects(run(), VideoStoreNotConfigured);
  }
  assert.equal(f.state.imports, 0);
  assert.equal(f.calls.length, 0);
});

test('SDK-г эхний сүлжээний дуудлагаар л ачаална (нэг удаа); ачаалал унавал дараагийн дуудлага дахин оролдоно', async () => {
  const f = fakeSdk();
  const store = createVideoStore({ env: ENV_TOKEN, importer: f.importer });
  assert.equal(store.configured(), true);
  assert.equal(f.state.imports, 0, 'configured() ачаалахгүй');
  await store.list();
  await store.list();
  assert.equal(f.state.imports, 1);

  let n = 0;
  const flaky = createVideoStore({ env: ENV_TOKEN, importer: async () => { if (++n === 1) throw new Error('module not found'); return f.mod; } });
  await assert.rejects(flaky.list(), /module not found/);
  assert.deepEqual(await flaky.list(), []);
  assert.equal(n, 2);
});

test('нэвтрэлт: зөвхөн BLOB_STORE_ID → storeId (OIDC), token-гүй; зөвхөн token → token; ХОЁУЛАА → token (нөөц зам код өөрчлөхгүй ажиллана) — дуудлага бүрд ИЛ, abortSignal-тай', async () => {
  for (const [name, env, expect] of [
    ['зөвхөн store-ийн ID', ENV_OIDC, { storeId: `store_${STORE}` }],
    ['зөвхөн token', ENV_TOKEN, { token: TOKEN }],
    ['хоёулаа', { ...ENV_TOKEN, ...ENV_OIDC }, { token: TOKEN }],
    // Буруу хэлбэртэй token = байхгүйтэй адил → store-ийн ID
    ['буруу token + store-ийн ID', { BLOB_READ_WRITE_TOKEN: 'not-a-token', ...ENV_OIDC }, { storeId: `store_${STORE}` }],
  ]) {
    const f = fakeSdk();
    f.put(ID_A);
    const store = createVideoStore({ env, importer: f.importer, now: () => T0 });
    await store.list();
    await store.head(ID_A);
    await store.issue(ID_B);
    await store.remove([ID_A]);
    const net = f.calls.filter((c) => c.fn !== 'presignUrl');
    assert.equal(net.length, 1 + 2 + 2 + 1, name);
    for (const c of net) {
      const { abortSignal, ...rest } = c.o;
      assert.ok(abortSignal instanceof AbortSignal, `${name}: ${c.fn} abortSignal`);
      assert.equal(abortSignal.aborted, false);
      for (const [k, v] of Object.entries(expect)) assert.equal(rest[k], v, `${name}: ${c.fn}.${k}`);
      assert.equal('token' in rest, 'token' in expect, `${name}: ${c.fn} token`);
      assert.equal('storeId' in rest, 'storeId' in expect, `${name}: ${c.fn} storeId`);
    }
    // presignUrl = нутгийн гарын үсэг: нэвтрэлт, signal авахгүй
    for (const c of f.of('presignUrl')) assert.ok(!('token' in c.o) && !('storeId' in c.o) && !('abortSignal' in c.o), name);
  }
});

test('issue: хоёр файлд тус тусын зөвшөөрөл — зам, төрөл, дээд хэмжээ, 30 мин; дарж бичихгүй, дагаваргүй; хөтчийн толгойнууд', async () => {
  const f = fakeSdk();
  const store = createVideoStore({ env: ENV_TOKEN, importer: f.importer, now: () => T0 });
  const links = await store.issue(ID_A);
  const until = T0 + UPLOAD_TTL_MS;

  const issued = f.of('issueSignedToken').map(({ o: { abortSignal, token, ...rest } }) => rest).sort((a, b) => a.pathname.localeCompare(b.pathname));
  assert.deepEqual(issued, [
    { pathname: `video/${ID_A}.jpg`, validUntil: until, maximumSizeInBytes: 409600, allowedContentTypes: ['image/jpeg'], operations: ['put'] },
    { pathname: `video/${ID_A}.mp4`, validUntil: until, maximumSizeInBytes: 41943040, allowedContentTypes: ['video/mp4'], operations: ['put'] },
  ]);
  const signed = f.of('presignUrl').sort((a, b) => a.o.pathname.localeCompare(b.o.pathname));
  assert.deepEqual(signed.map((c) => c.o), [
    { pathname: `video/${ID_A}.jpg`, validUntil: until, maximumSizeInBytes: 409600, allowedContentTypes: ['image/jpeg'], operation: 'put', access: 'public', addRandomSuffix: false, allowOverwrite: false, cacheControlMaxAge: 86400 },
    { pathname: `video/${ID_A}.mp4`, validUntil: until, maximumSizeInBytes: 41943040, allowedContentTypes: ['video/mp4'], operation: 'put', access: 'public', addRandomSuffix: false, allowOverwrite: false, cacheControlMaxAge: 86400 },
  ]);
  for (const c of signed) assert.deepEqual(Object.keys(c.signed).sort(), ['clientSigningToken', 'delegationToken']);

  assert.deepEqual(Object.keys(links).sort(), ['expiresAt', 'poster', 'video']);
  assert.equal(links.expiresAt, until);
  assert.deepEqual(Object.keys(links.video).sort(), ['headers', 'url']);
  assert.equal(new URL(links.video.url).searchParams.get('pathname'), `video/${ID_A}.mp4`);
  assert.equal(new URL(links.poster.url).searchParams.get('pathname'), `video/${ID_A}.jpg`);
  assert.deepEqual(links.video.headers, { 'x-api-version': BLOB_API_VERSION, 'x-vercel-blob-access': 'public', 'x-vercel-blob-store-id': STORE, 'x-content-type': 'video/mp4' });
  assert.deepEqual(links.poster.headers, { 'x-api-version': BLOB_API_VERSION, 'x-vercel-blob-access': 'public', 'x-vercel-blob-store-id': STORE, 'x-content-type': 'image/jpeg' });

  // API хугацааг богиносгосон бол expiresAt = бодит (богино) хугацаа
  const capped = fakeSdk({ async issueSignedToken(o) { const r = await f.mod.issueSignedToken(o); return { ...r, validUntil: o.pathname.endsWith('.jpg') ? T0 + 60_000 : r.validUntil }; } });
  assert.equal((await createVideoStore({ env: ENV_TOKEN, importer: capped.importer, now: () => T0 }).issue(ID_A)).expiresAt, T0 + 60_000);

  // id-г шалгана — буруу бол SDK дуудахгүй
  const before = f.calls.length;
  for (const bad of ['', 'abc', ID_A.toUpperCase(), `${ID_A}/x`, `../${ID_A}`, 12, null, undefined, [ID_A]]) await assert.rejects(store.issue(bad), TypeError);
  assert.equal(f.calls.length, before);
});

test('issue: SDK-ийн хариу хүлээсэн хэлбэргүй → VideoStoreBadResponse (өөр зам руу заасан холбоос, token алга, store-ийн ID алга)', async () => {
  const cases = {
    'token алга': { issueSignedToken: async () => ({ validUntil: T0 }) },
    'null хариу': { issueSignedToken: async () => null },
    'өөр замын холбоос': { presignUrl: async () => ({ presignedUrl: `https://blob-api.test/?pathname=video%2F${ID_B}.mp4` }) },
    'холбоос биш': { presignUrl: async () => ({ presignedUrl: 'not a url' }) },
    'холбоос алга': { presignUrl: async () => ({}) },
    'store-ийн ID хэлбэргүй': { parseStoreIdFromDelegationToken: () => 'bad id\r\nx-evil: 1' },
    'store-ийн ID хоосон': { parseStoreIdFromDelegationToken: () => '' },
  };
  for (const [name, over] of Object.entries(cases)) {
    const f = fakeSdk(over);
    await assert.rejects(createVideoStore({ env: ENV_TOKEN, importer: f.importer, now: () => T0 }).issue(ID_A), VideoStoreBadResponse, name);
  }
  assert.ok(new VideoStoreBadResponse() instanceof VideoStoreError);
});

test('head: хоёр файл ХОЁУЛАА байвал { url, bytes, posterUrl, posterBytes }; аль нэг нь алга → null; бусад алдаа дамжина', async () => {
  const f = fakeSdk();
  f.put(ID_A, { video: 1234, poster: 56 });
  f.put(ID_B, { poster: null });
  f.put('c'.repeat(32), { video: null });
  const store = createVideoStore({ env: ENV_TOKEN, importer: f.importer });
  assert.deepEqual(await store.head(ID_A), { url: `https://${HOST}/video/${ID_A}.mp4`, bytes: 1234, posterUrl: `https://${HOST}/video/${ID_A}.jpg`, posterBytes: 56 });
  assert.deepEqual(f.of('head').map((c) => c.pathname).sort(), [`video/${ID_A}.jpg`, `video/${ID_A}.mp4`]);
  assert.equal(await store.head(ID_B), null, 'нүүр зураг алга');
  assert.equal(await store.head('c'.repeat(32)), null, 'бичлэг алга');
  assert.equal(await store.head('d'.repeat(32)), null, 'хоёулаа алга');
  await assert.rejects(store.head('nope'), TypeError);

  // «Олдсонгүй»-ээс бусад алдаа null болохгүй (байгаа файлыг «алга» гэж андуурахгүй)
  class BlobAccessError extends Error {}
  const denied = fakeSdk({ head: async () => { throw new BlobAccessError('Access denied'); } });
  await assert.rejects(createVideoStore({ env: ENV_TOKEN, importer: denied.importer }).head(ID_A), BlobAccessError);
  // Хэлбэргүй хариу
  for (const bad of [{}, { url: 5, size: 1 }, { url: `https://${HOST}/video/${ID_A}.mp4` }, { url: 'x', size: -1 }, { url: 'x', size: 1.5 }, { url: 'x', size: '10' }, undefined]) {
    const odd = fakeSdk({ head: async () => bad });
    await assert.rejects(createVideoStore({ env: ENV_TOKEN, importer: odd.importer }).head(ID_A), VideoStoreBadResponse, JSON.stringify(bad));
  }
});

test('remove / removeObjects: нэг del дуудлага, зөвхөн манай хэлбэрийн зам; хоосон бол дуудахгүй', async () => {
  const f = fakeSdk();
  f.put(ID_A);
  f.put(ID_B);
  const store = createVideoStore({ env: ENV_TOKEN, importer: f.importer });
  await store.remove([ID_A, ID_B]);
  assert.deepEqual(f.of('del').map((c) => c.pathnames), [[`video/${ID_A}.mp4`, `video/${ID_A}.jpg`, `video/${ID_B}.mp4`, `video/${ID_B}.jpg`]]);
  assert.equal(f.objects.size, 0);

  const before = f.calls.length;
  await store.remove([]);
  await store.removeObjects([]);
  for (const bad of [[`video/${ID_A}.webm`], [`other/${ID_A}.mp4`], [`https://${HOST}/video/${ID_A}.mp4`], [`video/${ID_A}.mp4`, ''], ['*'], [null], 'video/x', undefined]) {
    await assert.rejects(store.removeObjects(bad), TypeError, JSON.stringify(bad));
  }
  for (const bad of [[ID_A, 'x'], [`video/${ID_A}.mp4`], ID_A, null, [null]]) await assert.rejects(store.remove(bad), TypeError, JSON.stringify(bad));
  assert.equal(f.calls.length, before, 'буруу оролтод SDK дуудахгүй');

  await store.removeObjects([`video/${ID_A}.jpg`]);
  assert.deepEqual(f.of('del').at(-1).pathnames, [`video/${ID_A}.jpg`]);
});

test('list: video/ угтвар, хуудаслан (cursor), огноо → ms; 1000-аас цааш уншихгүй; дуусдаггүй хуудаслалт = алдаа', async () => {
  const f = fakeSdk({}, { pageSize: 2 });
  const ids = ['1', '2', '3'].map((c) => c.repeat(32));
  ids.forEach((id, i) => f.put(id, { video: 10 + i, poster: 1, at: T0 + i }));
  const store = createVideoStore({ env: ENV_TOKEN, importer: f.importer });
  const got = await store.list();
  assert.equal(got.length, 6);
  assert.deepEqual(got[0], { pathname: `video/${ids[0]}.jpg`, uploadedAt: T0, size: 1 });
  assert.deepEqual(got[1], { pathname: `video/${ids[0]}.mp4`, uploadedAt: T0, size: 10 });
  assert.deepEqual(f.of('list').map(({ o: { abortSignal, token, ...rest } }) => rest), [
    { prefix: 'video/', limit: 1000 }, { prefix: 'video/', limit: 1000, cursor: '2' }, { prefix: 'video/', limit: 1000, cursor: '4' },
  ]);

  // Угтвараас гадуурх нэр (SDK буруу буцаавал) тоонд орохгүй
  const mixed = fakeSdk({ list: async () => ({ blobs: [{ pathname: 'other/x.mp4', size: 1, uploadedAt: new Date(T0) }, { pathname: `video/${ID_A}.mp4`, size: 2, uploadedAt: new Date(T0) }], hasMore: false }) });
  assert.deepEqual(await createVideoStore({ env: ENV_TOKEN, importer: mixed.importer }).list(), [{ pathname: `video/${ID_A}.mp4`, uploadedAt: T0, size: 2 }]);

  // Огноо алга / null / 0 / буруу → NaN (1970 биш): new Date(null) = 0 нь «48 цагаас хуучин» гэж уншигдаж, саяхан оруулсан,
  // хараахан хадгалаагүй файлыг цэвэрлэгээнд оруулах байсан. planSweep NaN огноотой объектыг хөндөхгүй.
  const dates = [null, undefined, 0, '', 'огноо биш', new Date(null), new Date(NaN), new Date(T0), new Date(T0).toISOString(), T0];
  const odd = fakeSdk({ list: async () => ({ blobs: dates.map((uploadedAt, i) => ({ pathname: `video/${String(i).padStart(32, '0')}.mp4`, size: 1, uploadedAt })), hasMore: false }) });
  const listed = await createVideoStore({ env: ENV_TOKEN, importer: odd.importer }).list();
  assert.deepEqual(listed.map((b) => b.uploadedAt), [NaN, NaN, NaN, NaN, NaN, NaN, NaN, T0, T0, T0]);
  assert.deepEqual(planSweep({ blobs: listed, values: '{}', now: T0 + 1000 * SWEEP_GRACE_MS }), listed.slice(7).map((b) => b.pathname), 'огноогүй объект хэзээ ч устахгүй');

  // 1000-аас цааш уншихгүй
  let pages = 0;
  const huge = fakeSdk({ list: async () => ({ blobs: Array.from({ length: 400 }, (_, i) => ({ pathname: `video/${String(pages * 400 + i).padStart(32, '0')}.mp4`, size: 1, uploadedAt: new Date(T0) })), hasMore: true, cursor: String(++pages) }) });
  assert.equal((await createVideoStore({ env: ENV_TOKEN, importer: huge.importer }).list()).length, LIST_HARD_STOP);
  assert.equal(pages, 3);

  // Дуусдаггүй хуудаслалт (эвдэрсэн хариу) — хагас жагсаалт буцаахгүй
  let spins = 0;
  const loop = fakeSdk({ list: async () => { spins++; return { blobs: [], hasMore: true, cursor: 'again' }; } });
  await assert.rejects(createVideoStore({ env: ENV_TOKEN, importer: loop.importer }).list(), VideoStoreBadResponse);
  assert.equal(spins, 20);

  for (const bad of [null, {}, { blobs: 'x' }, { blobs: [null] }, { blobs: [{ size: 1 }] }]) {
    const odd = fakeSdk({ list: async () => bad });
    await assert.rejects(createVideoStore({ env: ENV_TOKEN, importer: odd.importer }).list(), VideoStoreBadResponse, JSON.stringify(bad));
  }
});

test('хугацааны хязгаар: хариугүй дуудлагыг таслаж (abort) VideoStoreTimeout шиднэ; амжсан дуудлага таслагдахгүй', async () => {
  let seen = null;
  const hang = fakeSdk({ list: (o) => new Promise((_, reject) => { seen = o.abortSignal; o.abortSignal.addEventListener('abort', () => reject(new DOMException('This operation was aborted', 'AbortError'))); }) });
  const t0 = Date.now();
  await assert.rejects(createVideoStore({ env: ENV_TOKEN, importer: hang.importer, timeoutMs: 30 }).list(), VideoStoreTimeout);
  assert.ok(Date.now() - t0 < 2000);
  assert.equal(seen.aborted, true, 'хүсэлт тасалсан');

  // Signal-ыг үл тоодог (давталтын завсарт унтсан) дуудлагыг ч хүлээхгүй
  const deaf = fakeSdk({ del: () => new Promise(() => {}) });
  await assert.rejects(createVideoStore({ env: ENV_TOKEN, importer: deaf.importer, timeoutMs: 30 }).remove([ID_A]), VideoStoreTimeout);

  let kept = null;
  const quick = fakeSdk({ list: async (o) => { kept = o.abortSignal; return { blobs: [], hasMore: false }; } });
  assert.deepEqual(await createVideoStore({ env: ENV_TOKEN, importer: quick.importer, timeoutMs: 30 }).list(), []);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(kept.aborted, false, 'амжсан дуудлагын дараа цаг зогссон');
  assert.ok(new VideoStoreTimeout() instanceof VideoStoreError);
});

test('errorKind: зөвхөн алдааны ангийн нэр (мессеж, зам, URL орохгүй)', () => {
  class BlobAccessError extends Error {}
  assert.equal(errorKind(new BlobAccessError(`Access denied https://${HOST}/video/${ID_A}.mp4`)), 'BlobAccessError');
  assert.equal(errorKind(new VideoStoreTimeout()), 'VideoStoreTimeout');
  assert.equal(errorKind(new TypeError('x')), 'TypeError');
  assert.equal(errorKind(new DOMException('x', 'AbortError')), 'DOMException');
  for (const odd of [null, undefined, 'мөр', 42, Object.create(null)]) assert.equal(errorKind(odd), 'Error');
  const Long = { [`${'A'.repeat(60)}`]: class extends Error {} };
  assert.equal(errorKind(new (Object.values(Long)[0])()).length <= 40, true);
  const Odd = { 'a b/c$': class extends Error {} };
  assert.match(errorKind(new (Object.values(Odd)[0])()), /^\w{1,40}$/);
  assert.equal(new VideoStoreTimeout().message, 'VIDEO_STORE_TIMEOUT');
  assert.equal(new VideoStoreNotConfigured().name, 'VideoStoreNotConfigured');
});

// ── 2) Жинхэнэ SDK → нутгийн хуурамч API ───────────────────────────────────

const HAS_SDK = existsSync(join(ROOT, 'node_modules/@vercel/blob/package.json'));
const SDK_ENV = ['VERCEL_BLOB_API_URL', 'NEXT_PUBLIC_VERCEL_BLOB_API_URL', 'VERCEL_BLOB_RETRIES', 'BLOB_READ_WRITE_TOKEN', 'BLOB_STORE_ID', 'VERCEL_OIDC_TOKEN',
  'VERCEL_BLOB_API_VERSION_OVERRIDE', 'NEXT_PUBLIC_VERCEL_BLOB_API_VERSION_OVERRIDE', 'VERCEL_BLOB_USE_X_CONTENT_LENGTH', 'VERCEL_BLOB_PROXY_THROUGH_ALTERNATIVE_API',
  'NEXT_PUBLIC_VERCEL_BLOB_PROXY_THROUGH_ALTERNATIVE_API'];

/** Blob API-г дуурайсан нутгийн сервер (SDK 2.9.0-ийн хүсэлтийн хэлбэрээр). mode: ok | hang | { status, body } */
async function startFakeApi({ pageSize = 1000 } = {}) {
  const requests = [];
  const objects = new Map();
  const state = { mode: 'ok', payload: null };
  const server = createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('error', () => {});
    req.on('end', () => {
      const url = new URL(req.url, 'http://local.test');
      const body = Buffer.concat(chunks).toString('utf8');
      const entry = { method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), headers: req.headers, body };
      requests.push(entry);
      const send = (status, obj) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(obj));
      };
      if (state.mode === 'hang') return;
      if (state.mode !== 'ok') return send(state.mode.status, state.mode.body);
      const blobOf = (pathname) => ({
        url: `https://${HOST}/${pathname}`, downloadUrl: `https://${HOST}/${pathname}?download=1`, pathname, size: objects.get(pathname).size,
        contentType: pathname.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg', contentDisposition: 'inline', cacheControl: 'public, max-age=86400',
        uploadedAt: new Date(objects.get(pathname).uploadedAt).toISOString(), etag: '"e"',
      });
      if (req.method === 'POST' && url.pathname === '/signed-token') {
        const j = JSON.parse(body);
        return send(200, { delegationToken: `${b64url({ storeId: `store_${STORE}`, ...j })}.c2ln`, clientSigningToken: 'client-signing-key', validUntil: j.validUntil });
      }
      if (req.method === 'POST' && url.pathname === '/delete') {
        for (const p of JSON.parse(body).urls) objects.delete(p);
        return send(200, {});
      }
      // SDK-ийн хөтчийн клиент (uploadPresigned) зөвшөөрлөө асуудаг зам — тест өөрөө бэлдсэн payload-ыг буцаана
      if (req.method === 'POST' && url.pathname === '/handle-upload') return send(200, { presignedUrlPayload: state.payload });
      if (req.method === 'PUT' && url.pathname === '/') {
        const pathname = url.searchParams.get('pathname');
        objects.set(pathname, { size: Buffer.byteLength(body), uploadedAt: Date.now() });
        return send(200, blobOf(pathname));
      }
      if (req.method === 'GET' && url.pathname === '/' && url.searchParams.has('url')) {
        const pathname = url.searchParams.get('url');
        return objects.has(pathname) ? send(200, blobOf(pathname)) : send(404, { error: { code: 'not_found', message: 'The requested blob does not exist' } });
      }
      if (req.method === 'GET' && url.pathname === '/') {
        const all = [...objects.keys()].filter((p) => p.startsWith(url.searchParams.get('prefix') ?? '')).sort();
        const from = Number(url.searchParams.get('cursor') ?? '0');
        const more = from + pageSize < all.length;
        return send(200, { blobs: all.slice(from, from + pageSize).map(blobOf), hasMore: more, ...(more ? { cursor: String(from + pageSize) } : {}) });
      }
      return send(400, { error: { code: 'bad_request', message: 'unexpected request' } });
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base, requests, objects, state,
    put(id, { video = 1000, poster = 100, at = Date.now() } = {}) {
      if (video !== null) objects.set(`video/${id}.mp4`, { size: video, uploadedAt: at });
      if (poster !== null) objects.set(`video/${id}.jpg`, { size: poster, uploadedAt: at });
    },
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

test('жинхэнэ @vercel/blob → нутгийн хуурамч API (Vercel рүү хүсэлт явахгүй)', { skip: HAS_SDK ? false : '@vercel/blob суулгаагүй (npm install)' }, async (t) => {
  let api;
  try {
    api = await startFakeApi({ pageSize: 2 });
  } catch (e) {
    t.skip(`нутгийн сокет нээгдсэнгүй (${e && e.code})`);
    return;
  }
  const saved = Object.fromEntries(SDK_ENV.map((k) => [k, process.env[k]]));
  for (const k of SDK_ENV) delete process.env[k];
  process.env.VERCEL_BLOB_API_URL = api.base;
  process.env.VERCEL_BLOB_RETRIES = '0';
  t.after(async () => {
    for (const k of SDK_ENV) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    await api.close();
  });
  // Store нь SDK-г өөрийн тогтмол нэртэй lazy import()-оор ачаална (importer тарихгүй) — production-ийн зам
  const store = createVideoStore({ env: ENV_TOKEN, timeoutMs: 5000 });
  const sdkOnly = (r) => Object.keys(r.headers).filter((h) => h.startsWith('x-')).sort();

  await t.test('issue: /signed-token хоёр хүсэлт (Bearer token, зам, төрөл, хэмжээ, 30 мин) → presigned PUT холбоос', async () => {
    const before = Date.now();
    const links = await store.issue(ID_A);
    const reqs = api.requests.splice(0).sort((a, b) => a.body.localeCompare(b.body));
    assert.equal(reqs.length, 2);
    for (const r of reqs) {
      assert.equal(`${r.method} ${r.path}`, 'POST /signed-token');
      assert.equal(r.headers.authorization, `Bearer ${TOKEN}`);
      assert.equal(r.headers['x-vercel-blob-store-id'], STORE);
      // Хөтчид дамжуулдаг хувилбарын тогтмол = суулгасан SDK-ийн илгээдэг утга
      assert.equal(r.headers['x-api-version'], BLOB_API_VERSION, 'BLOB_API_VERSION-ийг SDK-тай тааруул');
    }
    const [poster, video] = reqs.map((r) => JSON.parse(r.body));
    assert.deepEqual({ ...video, validUntil: 0 }, { pathname: `video/${ID_A}.mp4`, operations: ['put'], validUntil: 0, maximumSizeInBytes: 41943040, allowedContentTypes: ['video/mp4'] });
    assert.deepEqual({ ...poster, validUntil: 0 }, { pathname: `video/${ID_A}.jpg`, operations: ['put'], validUntil: 0, maximumSizeInBytes: 409600, allowedContentTypes: ['image/jpeg'] });
    assert.ok(video.validUntil >= before + UPLOAD_TTL_MS && video.validUntil <= Date.now() + UPLOAD_TTL_MS);
    assert.equal(links.expiresAt, video.validUntil);

    for (const [link, pathname, type, size] of [[links.video, `video/${ID_A}.mp4`, 'video/mp4', '41943040'], [links.poster, `video/${ID_A}.jpg`, 'image/jpeg', '409600']]) {
      const u = new URL(link.url);
      assert.equal(u.origin + u.pathname, `${api.base}/`);
      const q = Object.fromEntries(u.searchParams);
      assert.deepEqual(Object.keys(q).sort(), ['pathname', 'vercel-blob-add-random-suffix', 'vercel-blob-allow-overwrite', 'vercel-blob-allowed-content-types',
        'vercel-blob-cache-control-max-age', 'vercel-blob-delegation', 'vercel-blob-maximum-size-in-bytes', 'vercel-blob-signature']);
      assert.equal(q.pathname, pathname);
      assert.equal(q['vercel-blob-allowed-content-types'], type);
      assert.equal(q['vercel-blob-maximum-size-in-bytes'], size);
      assert.equal(q['vercel-blob-add-random-suffix'], 'false');
      assert.equal(q['vercel-blob-allow-overwrite'], 'false');
      assert.equal(q['vercel-blob-cache-control-max-age'], '86400');
      assert.match(q['vercel-blob-signature'], /^[A-Za-z0-9_-]{43}$/, 'HMAC-SHA256, base64url');
      // Холбоост token ороогүй
      assert.ok(!link.url.includes(TOKEN) && !JSON.stringify(link.headers).includes(TOKEN));
      assert.deepEqual(link.headers, { 'x-api-version': BLOB_API_VERSION, 'x-vercel-blob-access': 'public', 'x-vercel-blob-store-id': STORE, 'x-content-type': type });
    }
  });

  await t.test('хөтчийн толгойнууд = SDK-ийн өөрийн хөтчийн клиент (uploadPresigned) presigned PUT-д илгээдэгтэй ижил; хаяг ижил', async () => {
    const client = await import('@vercel/blob/client');
    assert.equal(typeof client.uploadPresigned, 'function');
    const links = await store.issue(ID_B);
    api.requests.length = 0;
    const mine = new URL(links.video.url);
    const params = Object.fromEntries([...mine.searchParams].filter(([k]) => k.startsWith('vercel-blob-') && k !== 'vercel-blob-delegation' && k !== 'vercel-blob-signature'));
    api.state.payload = { delegationToken: mine.searchParams.get('vercel-blob-delegation'), signature: mine.searchParams.get('vercel-blob-signature'), params };
    await client.uploadPresigned(`video/${ID_B}.mp4`, 'зохиомол бичлэгийн байт', { access: 'public', handleUploadUrl: `${api.base}/handle-upload`, contentType: 'video/mp4' });
    const put = api.requests.find((r) => r.method === 'PUT');
    assert.ok(put, 'SDK PUT илгээсэн');
    // SDK яг манай өгсөн хаяг руу илгээнэ
    assert.equal(put.path, '/');
    assert.deepEqual(put.query, Object.fromEntries(mine.searchParams));
    // SDK-ийн илгээдэг x- толгойнууд: манай 4 + мөрдөх хоёр (хүсэлтийн дугаар, оролдлогын тоо). Шинэ толгой нэмэгдвэл энд унана
    assert.deepEqual(sdkOnly(put), ['x-api-blob-request-attempt', 'x-api-blob-request-id', ...Object.keys(links.video.headers)].sort());
    for (const [name, value] of Object.entries(links.video.headers)) assert.equal(put.headers[name], value, name);
    assert.equal(put.headers.authorization, undefined, 'presigned PUT-д token явахгүй');
    api.objects.clear();
  });

  await t.test('head: байгаа → store-ийн URL + хэмжээ; байхгүй (API not_found → SDK BlobNotFoundError) → null', async () => {
    api.put(ID_A, { video: 4321, poster: 99 });
    api.put(ID_B, { poster: null });
    api.requests.length = 0;
    const found = await store.head(ID_A);
    assert.deepEqual(found, { url: `https://${HOST}/video/${ID_A}.mp4`, bytes: 4321, posterUrl: `https://${HOST}/video/${ID_A}.jpg`, posterBytes: 99 });
    assert.ok(HOSTED_VIDEO.test(found.url));
    assert.deepEqual(api.requests.map((r) => `${r.method} ${r.path} ${r.query.url}`).sort(), [`GET / video/${ID_A}.jpg`, `GET / video/${ID_A}.mp4`]);
    assert.equal(await store.head(ID_B), null);
    assert.equal(await store.head('c'.repeat(32)), null);
  });

  await t.test('list: prefix=video/, limit=1000, хуудаслан (cursor); uploadedAt → ms', async () => {
    api.requests.length = 0;
    const got = await store.list();
    assert.deepEqual(got.map((b) => b.pathname), [`video/${ID_A}.jpg`, `video/${ID_A}.mp4`, `video/${ID_B}.mp4`]);
    for (const b of got) assert.ok(Number.isSafeInteger(b.uploadedAt) && Math.abs(b.uploadedAt - Date.now()) < 60_000 && Number.isSafeInteger(b.size));
    assert.deepEqual(api.requests.map((r) => r.query), [{ limit: '1000', prefix: 'video/' }, { limit: '1000', prefix: 'video/', cursor: '2' }]);
  });

  await t.test('remove: POST /delete { urls: [замууд] }', async () => {
    api.requests.length = 0;
    await store.remove([ID_A]);
    assert.equal(api.requests.length, 1);
    assert.equal(`${api.requests[0].method} ${api.requests[0].path}`, 'POST /delete');
    assert.deepEqual(JSON.parse(api.requests[0].body), { urls: [`video/${ID_A}.mp4`, `video/${ID_A}.jpg`] });
    assert.deepEqual([...api.objects.keys()], [`video/${ID_B}.mp4`]);
  });

  await t.test('API-ийн алдаа: SDK-ийн алдааны анги хэвээр (логт ангийн нэр л); хэлбэргүй 500 → BlobUnknownError', async () => {
    api.state.mode = { status: 403, body: { error: { code: 'forbidden', message: `Access denied for ${TOKEN}` } } };
    const denied = await store.list().then(() => null, (e) => e);
    assert.equal(errorKind(denied), 'BlobAccessError');
    assert.ok(!errorKind(denied).includes(TOKEN));
    // head: «хориглосон» нь «байхгүй» биш
    await assert.rejects(store.head(ID_B), (e) => errorKind(e) === 'BlobAccessError');
    api.state.mode = { status: 500, body: 'not json' };
    assert.equal(errorKind(await store.list().then(() => null, (e) => e)), 'BlobUnknownError');
    api.state.mode = 'ok';
  });

  await t.test('нэвтрэлт (жинхэнэ SDK): зөвхөн store-ийн ID → OIDC token + store-ийн ID; token бас байвал OIDC олдож байсан ч token', async () => {
    // Зохиомол OIDC token (хугацаа нь дуусаагүй тул SDK-ийн OIDC сан сэргээх гэж сүлжээ рүү гарахгүй) — зөвхөн нутгийн сервер рүү явна
    const oidc = [b64url({ alg: 'none', typ: 'JWT' }), b64url({ sub: 'test', exp: Math.floor(Date.now() / 1000) + 3600 }), 'c2ln'].join('.');
    process.env.VERCEL_OIDC_TOKEN = oidc;
    try {
      api.requests.length = 0;
      await createVideoStore({ env: ENV_OIDC, timeoutMs: 5000 }).list();
      assert.equal(api.requests.at(-1).headers.authorization, `Bearer ${oidc}`);
      assert.equal(api.requests.at(-1).headers['x-vercel-blob-store-id'], STORE, 'store_ угтваргүй');

      api.requests.length = 0;
      await createVideoStore({ env: { ...ENV_OIDC, ...ENV_TOKEN }, timeoutMs: 5000 }).list();
      assert.equal(api.requests.at(-1).headers.authorization, `Bearer ${TOKEN}`, 'нөөц зам: token давуу');
    } finally {
      delete process.env.VERCEL_OIDC_TOKEN;
    }
  });

  await t.test('хугацааны хязгаар: хариугүй API → VideoStoreTimeout; SDK өөрөө ч тэр даруй зогсоно (давталтын завсарт үлдэхгүй)', async () => {
    process.env.VERCEL_BLOB_RETRIES = '3';
    api.state.mode = 'hang';
    api.requests.length = 0;
    // SDK-ийн өөрийн promise хэзээ, ямар алдаагаар дууссаныг ажиглана (store нь VideoStoreTimeout-ыг түрүүлж шиддэг)
    const real = await import('@vercel/blob');
    let settled = null;
    const watched = { ...real, list: (o) => { const p = real.list(o); p.then(() => { settled = { kind: 'ok', at: Date.now() }; }, (e) => { settled = { kind: errorKind(e), at: Date.now() }; }); return p; } };
    const quick = createVideoStore({ env: ENV_TOKEN, timeoutMs: 150, importer: async () => watched });
    const t0 = Date.now();
    await assert.rejects(quick.list(), VideoStoreTimeout);
    const took = Date.now() - t0;
    assert.ok(took >= 140 && took < 900, `хугацаа ${took} мс`);
    await new Promise((r) => setTimeout(r, 400));
    // AbortController-ийн AbortError → SDK давтахгүй, шууд BlobRequestAbortedError. (AbortSignal.timeout-ын TimeoutError бол SDK
    // 1 с, 2 с, 4 с-ийн завсартай давталтад орж, энэ мөчид дуусаагүй байх байсан.)
    assert.ok(settled, 'SDK-ийн дуудлага 400 мс-ийн дотор дууссан');
    assert.equal(settled.kind, 'BlobRequestAbortedError');
    assert.ok(settled.at - t0 < 900);
    assert.equal(api.requests.length, 1, 'нэг л хүсэлт');
    api.state.mode = 'ok';
    process.env.VERCEL_BLOB_RETRIES = '0';
  });
});
