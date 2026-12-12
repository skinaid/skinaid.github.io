// Нүүр хуудасны видеоны хадгалалтын цэвэрлэгээ — api/_lib/video-sweep.js (planSweep, runSweep) + өдөр бүрийн cron-ын алхам
// (api/_lib/cron.js → `videos`). Гол шалгуур: нийтэлсэн агуулгад холбогдсон файл, 48 цагаас шинэ файл, манайх биш нэртэй
// файл ХЭЗЭЭ Ч устахгүй; агуулга уншигдаагүй / олдоогүй бол ЮУ Ч устахгүй; нэг удаад ≤ 10.
// Store = санах ойн хуурамч, Firestore = хуурамч REST (_fake-firestore.mjs). Сүлжээгүй. Бүх нэр, хаяг ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCronHandler } from '../../api/_lib/cron.js';
import { createFirestore, encodeFields } from '../../api/_lib/firestore.js';
import { createVideoStore, VIDEO_OBJECT, VideoStoreTimeout } from '../../api/_lib/video-store.js';
import { CONTENT_DOC, planSweep, runSweep, SWEEP_GRACE_MS, SWEEP_MAX } from '../../api/_lib/video-sweep.js';
import { createFakeFirestore } from './_fake-firestore.mjs';

const T0 = Date.parse('2026-12-12T20:00:00Z'); // УБ 04:00 — cron-ын цаг
const HOUR = 3_600_000;
const HOST = 'abcd1234efgh5678.public.blob.vercel-storage.com';
const id = (n) => n.toString(16).padStart(32, '0');
const mp4 = (n) => `video/${id(n)}.mp4`;
const jpg = (n) => `video/${id(n)}.jpg`;
/** Нийтэлсэн агуулгын `values` мөр (сайтын хэлбэртэй ойролцоо JSON) — n дугаартай бичлэгүүд холбогдсон */
const valuesWith = (...ns) => JSON.stringify({ 'hero.title': 'Зохиомол гарчиг', videos: ns.map((n) => ({ title: `Бичлэг ${n}`, url: `https://${HOST}/${mp4(n)}` })) });
const blob = (pathname, ageH) => ({ pathname, uploadedAt: T0 - ageH * HOUR, size: 1 });

// ── planSweep ─────────────────────────────────────────────────────────────

test('planSweep: 48 цагаас ИЛҮҮ хуучин, манай нэрийн хэлбэртэй, агуулгад id нь байхгүй объект л — хуучнаас нь', () => {
  assert.equal(CONTENT_DOC, 'public_content/home');
  assert.equal(SWEEP_GRACE_MS, 48 * HOUR);
  assert.equal(SWEEP_MAX, 10);
  const blobs = [
    blob(mp4(1), 100), blob(jpg(1), 100),   // холбогдсон → үлдэнэ
    blob(mp4(2), 72), blob(jpg(2), 73),     // өнчин, хуучин → устна
    blob(mp4(3), 47), blob(jpg(3), 47),     // өнчин ч шинэ (оруулчихаад хадгалаагүй байж болно) → үлдэнэ
    blob(jpg(4), 200),                      // өнчин нүүр зураг (бичлэг нь очоогүй) → устна
  ];
  assert.deepEqual(planSweep({ blobs, values: valuesWith(1), now: T0 }), [jpg(4), jpg(2), mp4(2)]);
  // now нь Date байж болно
  assert.deepEqual(planSweep({ blobs, values: valuesWith(1), now: new Date(T0) }), [jpg(4), jpg(2), mp4(2)]);
  // Юу ч холбогдоогүй (хоосон жагсаалттай агуулга) → хуучин бүгд
  assert.deepEqual(planSweep({ blobs, values: valuesWith(), now: T0 }), [jpg(4), jpg(1), mp4(1), jpg(2), mp4(2)]);
  // id нь values-д ХААНА Ч (URL-ийн хэсэг, тусдаа талбар) байвал хоёр файл хоёулаа үлдэнэ
  assert.deepEqual(planSweep({ blobs, values: JSON.stringify({ note: id(2), x: id(4), v: id(1) }), now: T0 }), []);
});

test('planSweep: хугацааны зааг — яг 48 цаг бол үлдэнэ, 1 мс илүү бол устна; graceMs, max-ыг дагана', () => {
  const edge = [{ pathname: mp4(1), uploadedAt: T0 - SWEEP_GRACE_MS }, { pathname: mp4(2), uploadedAt: T0 - SWEEP_GRACE_MS - 1 }, { pathname: mp4(3), uploadedAt: T0 + HOUR }];
  assert.deepEqual(planSweep({ blobs: edge, values: '{}', now: T0 }), [mp4(2)]);
  assert.deepEqual(planSweep({ blobs: edge, values: '{}', now: T0, graceMs: HOUR }), [mp4(2), mp4(1)]);
  assert.deepEqual(planSweep({ blobs: edge, values: '{}', now: T0, graceMs: HOUR, max: 1 }), [mp4(2)]);
  for (const max of [0, -1, NaN]) assert.deepEqual(planSweep({ blobs: edge, values: '{}', now: T0, max }), [], String(max));
});

test('planSweep: нэг удаад ≤ 10 — хамгийн хуучин 10 (ижил цагтай бол нэрээр); давхардлыг нэг тоолно', () => {
  const many = Array.from({ length: 25 }, (_, i) => blob(mp4(i + 1), 100 + i));
  const plan = planSweep({ blobs: many, values: '{}', now: T0 });
  assert.equal(plan.length, SWEEP_MAX);
  assert.deepEqual(plan, Array.from({ length: 10 }, (_, i) => mp4(25 - i)));
  const same = [blob(mp4(3), 100), blob(mp4(1), 100), blob(mp4(2), 100), blob(mp4(1), 100)];
  assert.deepEqual(planSweep({ blobs: same, values: '{}', now: T0 }), [mp4(1), mp4(2), mp4(3)]);
});

test('planSweep: манайх биш нэр, огноогүй объект хэзээ ч устахгүй; values мөр биш / цаг тодорхойгүй бол юу ч устахгүй', () => {
  const foreign = [
    `video/${id(1)}.webm`, `video/${id(1)}.mp4.bak`, `video/${id(1).slice(1)}.mp4`, `video/${id(10).toUpperCase()}.mp4`, `video/sub/${id(1)}.mp4`,
    `image/${id(1)}.jpg`, `${id(1)}.mp4`, `video/${id(1)}`, 'video/', `video/${id(1)}.jpeg`, `/video/${id(1)}.mp4`, `video/${id(1)}.mp4\n`,
  ].map((p) => blob(p, 500));
  assert.deepEqual(planSweep({ blobs: foreign, values: '{}', now: T0 }), []);
  const undated = [{ pathname: mp4(1) }, { pathname: mp4(2), uploadedAt: NaN }, { pathname: mp4(3), uploadedAt: '2020-01-01' }, { pathname: mp4(4), uploadedAt: null }, null, 'x', { uploadedAt: 0 }];
  assert.deepEqual(planSweep({ blobs: undated, values: '{}', now: T0 }), []);
  const old = [blob(mp4(1), 500), blob(jpg(1), 500)];
  for (const values of [undefined, null, 42, {}, [], true]) assert.deepEqual(planSweep({ blobs: old, values, now: T0 }), [], JSON.stringify(values));
  for (const now of [NaN, undefined, 'өнөөдөр', new Date('x')]) assert.deepEqual(planSweep({ blobs: old, values: '{}', now }), [], String(now));
  for (const blobs of [null, undefined, 'x', {}]) assert.deepEqual(planSweep({ blobs, values: '{}', now: T0 }), []);
  // Хоосон мөр ч «мөр» — дуудагч (runSweep) баримт байгаа эсэхийг тусад нь шалгана
  assert.deepEqual(planSweep({ blobs: old, values: '', now: T0 }), [jpg(1), mp4(1)]);
});

// ── runSweep ──────────────────────────────────────────────────────────────

/** Санах ойн store (video-store.js-ийн цэвэрлэгээнд хэрэгтэй хэсэг). order = дуудлагын дараалал */
function memStore({ configured = true, order = [] } = {}) {
  const objects = new Map();
  const fail = {};
  return {
    objects, fail, order,
    put(n, ageH, { video = true, poster = true } = {}) {
      if (video) objects.set(mp4(n), { uploadedAt: T0 - ageH * HOUR, size: 1000 });
      if (poster) objects.set(jpg(n), { uploadedAt: T0 - ageH * HOUR, size: 100 });
    },
    store: {
      configured: () => configured,
      async list() {
        order.push('list');
        if (fail.list) throw fail.list;
        return [...objects].map(([pathname, o]) => ({ pathname, uploadedAt: o.uploadedAt, size: o.size }));
      },
      async removeObjects(pathnames) {
        order.push(['removeObjects', [...pathnames]]);
        if (fail.removeObjects) throw fail.removeObjects;
        for (const p of pathnames) objects.delete(p);
      },
    },
  };
}
/** Жинхэнэ Firestore клиент → хуурамч REST. data === undefined бол баримт алга */
function content(data, order = []) {
  const fake = createFakeFirestore();
  if (data !== undefined) fake.seed(CONTENT_DOC, data, encodeFields);
  const real = createFirestore({ projectId: 'skinaid-mn', getAccessToken: async () => 'test-access-token', fetchImpl: fake.fetchImpl });
  const fs = { get: async (path) => { order.push(`get ${path}`); return real.get(path); } };
  const isDoc = (u) => String(u).endsWith(`/${CONTENT_DOC}`);
  return { fake, fs, isDoc };
}
const now = () => new Date(T0);

test('runSweep: жагсаалт → агуулга → устгах; холбогдсон, шинэ файл үлдэнэ; хариу { status: ok, deleted }', async () => {
  const order = [];
  const m = memStore({ order });
  m.put(1, 100);                       // холбогдсон
  m.put(2, 100);                       // өнчин, хуучин
  m.put(3, 10);                        // өнчин, шинэ
  m.put(4, 300, { video: false });     // өнчин нүүр зураг
  m.objects.set('video/readme.txt', { uploadedAt: T0 - 900 * HOUR, size: 1 });   // манайх биш нэр
  const c = content({ values: valuesWith(1), updatedAt: new Date(T0 - HOUR) }, order);
  const logs = [];
  const r = await runSweep({ store: m.store, fs: c.fs, now, log: (x) => logs.push(x) });
  assert.deepEqual(r, { status: 'ok', deleted: 3 });
  assert.deepEqual([...m.objects.keys()].sort(), [jpg(1), mp4(1), jpg(3), mp4(3), 'video/readme.txt'].sort());
  assert.deepEqual(order, ['list', `get ${CONTENT_DOC}`, ['removeObjects', [jpg(4), jpg(2), mp4(2)]]]);
  assert.deepEqual(logs, []);
  // Хоёр дахь удаа: устгах зүйлгүй → store руу бичихгүй
  order.length = 0;
  assert.deepEqual(await runSweep({ store: m.store, fs: c.fs, now }), { status: 'ok', deleted: 0 });
  assert.deepEqual(order, ['list', `get ${CONTENT_DOC}`]);
  // now нь тоо буцааж болно; анхдагч now = одоо (2026-12-12-оос хойш бүгд хуучин) — зөвхөн холбогдсон нь үлдэнэ
  assert.deepEqual(await runSweep({ store: m.store, fs: c.fs, now: () => T0 + 100 * HOUR }), { status: 'ok', deleted: 2 });
  assert.deepEqual([...m.objects.keys()].sort(), [jpg(1), mp4(1), 'video/readme.txt'].sort());
});

test('runSweep: нэг удаад ≤ 10 объект — үлдсэн нь дараагийн удаа', async () => {
  const m = memStore();
  for (let n = 1; n <= 12; n++) m.put(n, 100 + n);
  const c = content({ values: valuesWith() });
  assert.deepEqual(await runSweep({ store: m.store, fs: c.fs, now }), { status: 'ok', deleted: 10 });
  assert.equal(m.objects.size, 14);
  assert.deepEqual(await runSweep({ store: m.store, fs: c.fs, now }), { status: 'ok', deleted: 10 });
  assert.deepEqual(await runSweep({ store: m.store, fs: c.fs, now }), { status: 'ok', deleted: 4 });
  assert.equal(m.objects.size, 0);
});

test('runSweep: агуулга уншигдаагүй / ОЛДООГҮЙ / values мөр биш → ЮУ Ч устахгүй', async () => {
  const filled = () => { const m = memStore(); m.put(1, 500); m.put(2, 500); return m; };
  const untouched = (m) => { assert.equal(m.objects.size, 4); assert.ok(!m.order.some((o) => Array.isArray(o)), 'устгах дуудлага алга'); };

  // Баримт огт алга
  let m = filled();
  assert.deepEqual(await runSweep({ store: m.store, fs: content(undefined).fs, now }), { status: 'skipped:no_document', deleted: 0 });
  untouched(m);

  // Firestore 404 (жишээ нь өгөгдлийн сан / төсөл буруу) — клиент үүнийг «баримт алга» (null) болгодог → устгахгүй
  m = filled();
  let c = content({ values: valuesWith() });
  c.fake.failNext.push({ match: c.isDoc, status: 404, body: { error: { code: 404, status: 'NOT_FOUND', message: 'database not found' } } });
  assert.deepEqual(await runSweep({ store: m.store, fs: c.fs, now }), { status: 'skipped:no_document', deleted: 0 });
  untouched(m);

  // Firestore алдаа (503, сүлжээ, token)
  for (const failure of [
    { status: 503, body: { error: { code: 503, status: 'UNAVAILABLE', message: 'x' } } },
    { status: 403, body: { error: { code: 403, status: 'PERMISSION_DENIED', message: 'x' } } },
    { throw: new TypeError('network down') },
  ]) {
    m = filled();
    c = content({ values: valuesWith() });
    c.fake.failNext.push({ match: c.isDoc, ...failure });
    const logs = [];
    assert.deepEqual(await runSweep({ store: m.store, fs: c.fs, now, log: (x) => logs.push(x) }), { status: 'skipped:read_error', deleted: 0 });
    untouched(m);
    assert.equal(logs.length, 1);
    assert.match(logs[0], /^\[video\] цэвэрлэгээ: агуулга уншигдсангүй \(firestore_[A-Z_]+: /);
  }
  m = filled();
  const noAuth = createFirestore({ projectId: 'skinaid-mn', getAccessToken: async () => { throw new Error('no token'); }, fetchImpl: async () => { throw new Error('unreachable'); } });
  assert.deepEqual(await runSweep({ store: m.store, fs: noAuth, now }), { status: 'skipped:read_error', deleted: 0 });
  untouched(m);

  // Баримт байгаа ч values мөр биш / алга
  for (const data of [{ values: 42 }, { values: null }, { values: ['x'] }, { other: 'x' }, {}]) {
    m = filled();
    assert.deepEqual(await runSweep({ store: m.store, fs: content(data).fs, now }), { status: 'skipped:bad_values', deleted: 0 }, JSON.stringify(data));
    untouched(m);
  }
});

test('runSweep: store холбоогүй → алгасна (Firestore уншихгүй); store-ийн алдаа → алгасна, логт алдааны ангийн нэр л', async () => {
  const order = [];
  const off = memStore({ configured: false, order });
  off.put(1, 500);
  const c = content({ values: valuesWith() }, order);
  assert.deepEqual(await runSweep({ store: off.store, fs: c.fs, now }), { status: 'skipped:not_configured', deleted: 0 });
  assert.deepEqual(await runSweep({ store: null, fs: c.fs, now }), { status: 'skipped:not_configured', deleted: 0 });
  assert.deepEqual(order, []);

  class BlobAccessError extends Error {}
  const secretish = `Access denied https://${HOST}/${mp4(7)}`;
  // Жагсаалт уншигдаагүй → агуулгыг ч уншихгүй
  let m = memStore({ order });
  m.put(1, 500);
  m.fail.list = new BlobAccessError(secretish);
  let logs = [];
  assert.deepEqual(await runSweep({ store: m.store, fs: c.fs, now, log: (x) => logs.push(x) }), { status: 'skipped:store_error', deleted: 0 });
  assert.deepEqual(order, ['list']);
  assert.deepEqual(logs, ['[video] цэвэрлэгээ: store уншигдсангүй (BlobAccessError)']);

  // Устгах дуудлага унасан
  m = memStore();
  m.put(1, 500);
  m.fail.removeObjects = new VideoStoreTimeout();
  logs = [];
  assert.deepEqual(await runSweep({ store: m.store, fs: c.fs, now, log: (x) => logs.push(x) }), { status: 'skipped:store_error', deleted: 0 });
  assert.deepEqual(logs, ['[video] цэвэрлэгээ: устгаж чадсангүй (VideoStoreTimeout)']);
  assert.equal(m.objects.size, 2);
  // log өгөөгүй бол чимээгүй (унахгүй)
  assert.deepEqual(await runSweep({ store: m.store, fs: c.fs, now }), { status: 'skipped:store_error', deleted: 0 });
});

test('runSweep × жинхэнэ video-store давхарга (хуурамч SDK): төлөвлөсөн замууд нэг del дуудлагаар, манай хэлбэртэй', async () => {
  const objects = new Map([[mp4(1), 100], [jpg(1), 100], [mp4(2), 100], [jpg(2), 100], [mp4(3), 1], ['video/notes.txt', 900]]);
  const dels = [];
  const sdk = {
    BlobNotFoundError: class extends Error {},
    async list(o) {
      assert.equal(o.prefix, 'video/');
      return { blobs: [...objects].map(([pathname, ageH]) => ({ pathname, size: 5, uploadedAt: new Date(T0 - ageH * HOUR) })), hasMore: false };
    },
    async del(pathnames) {
      dels.push([...pathnames]);
      for (const p of pathnames) objects.delete(p);
    },
  };
  const token = ['vercel', 'blob', 'rw', 'abcd1234efgh5678', 'y'.repeat(24)].join('_');
  const store = createVideoStore({ env: { BLOB_READ_WRITE_TOKEN: token }, importer: async () => sdk });
  const c = content({ values: valuesWith(1) });
  assert.deepEqual(await runSweep({ store, fs: c.fs, now }), { status: 'ok', deleted: 2 });
  assert.deepEqual(dels, [[jpg(2), mp4(2)]]);
  for (const p of dels[0]) assert.match(p, VIDEO_OBJECT);
  assert.deepEqual([...objects.keys()].sort(), [jpg(1), mp4(1), mp4(3), 'video/notes.txt'].sort());
});

// ── Өдөр бүрийн cron-ын алхам ──────────────────────────────────────────────

const ENV = { CRON_SECRET: 'cron-secret-for-tests-0001' };
/** cron.js-д хэрэгтэй хамгийн бага runtime (Messenger-ийн ажлууд = хоосон) */
function fakeRt(fs) {
  const patches = [];
  const steps = [];
  return {
    patches, steps,
    pipeline: { sweepStale: async () => { steps.push('sweepStale'); return 0; } },
    store: {
      fs,
      purgeBookingState: async () => { steps.push('purgeBookingState'); return 0; },
      purgeExpired: async () => 0,
      purgeThreadMessages: async () => ({ threads: 0, deleted: 0 }),
      purgeDraftExamples: async () => { steps.push('purgeDraftExamples'); return 0; },
      patchStatus: async (p) => { steps.push('patchStatus'); patches.push(p); },
    },
    guard: { check: async () => { steps.push('guard'); return { trip: false }; } },
  };
}
async function runCron(deps) {
  const logs = [];
  const handler = createCronHandler({
    env: ENV, now, log: (x) => logs.push(x),
    fetchImpl: async () => { throw new Error('тестэд сүлжээ хориотой'); },
    ...deps,
  });
  const res = await handler(new Request('https://www.skinaid.mn/api/cron/daily', { headers: { authorization: `Bearer ${ENV.CRON_SECRET}` } }));
  return { res, json: await res.json(), logs };
}

test('cron: videoStore өгөөгүй → skipped:not_configured (хуучин дуудлагууд хэвээр); өгсөн бол ok:<тоо>', async () => {
  const c = content({ values: valuesWith(1) });
  const rt = fakeRt(c.fs);
  const none = await runCron({ getRuntime: () => rt });
  assert.equal(none.res.status, 200);
  assert.equal(none.json.videos, 'skipped:not_configured');
  assert.equal(c.fake.calls.length, 0, 'store өгөөгүй бол агуулгыг уншихгүй');

  const rt2 = fakeRt(c.fs);
  const m = memStore({ order: rt2.steps });   // store-ийн дуудлагууд cron-ын алхмуудтай нэг дараалалд
  m.put(1, 100);
  m.put(2, 100);
  m.put(3, 1);
  const r = await runCron({ getRuntime: () => rt2, videoStore: m.store });
  assert.equal(r.res.status, 200);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.videos, 'ok:2');
  assert.equal(r.json.ubCatalog, 'skipped:no_key');
  assert.deepEqual([...m.objects.keys()].sort(), [jpg(1), mp4(1), jpg(3), mp4(3)].sort());
  assert.deepEqual(r.logs, []);
  // Видеоны алхам СҮҮЛД: хувийн мэдээллийн цэвэрлэгээ (захиалгын төлөв, хадгалах хугацаа), хямралын шалгалтын ДАРАА,
  // статус бичихийн өмнө — удаан хариулах store тэдний хугацааг идэхгүй
  assert.deepEqual(rt2.steps.map((x) => (Array.isArray(x) ? x[0] : x)), ['sweepStale', 'purgeBookingState', 'purgeDraftExamples', 'guard', 'list', 'removeObjects', 'patchStatus']);
  assert.equal(rt2.patches.length, 1);
  assert.ok(rt2.patches[0].lastCronAt instanceof Date);
  // Хариунд id, зам, хаяг алга
  assert.ok(!/[0-9a-f]{32}|https?:/.test(JSON.stringify(r.json)));

  const again = await runCron({ getRuntime: () => fakeRt(c.fs), videoStore: m.store });
  assert.equal(again.json.videos, 'ok:0');
  const off = await runCron({ getRuntime: () => fakeRt(c.fs), videoStore: memStore({ configured: false }).store });
  assert.equal(off.json.videos, 'skipped:not_configured');
});

test('cron: агуулгын баримт алга / store-ийн алдаа / гэнэтийн алдаа — юу ч устахгүй, cron-ын бусад ажил зогсохгүй', async () => {
  // Баримт алга
  let m = memStore();
  m.put(1, 500);
  let rt = fakeRt(content(undefined).fs);
  let r = await runCron({ getRuntime: () => rt, videoStore: m.store });
  assert.equal(r.res.status, 200);
  assert.equal(r.json.videos, 'skipped:no_document');
  assert.equal(m.objects.size, 2);

  // Store-ийн алдаа: логт ангийн нэр л (зам, хаяггүй)
  class BlobUnknownError extends Error {}
  m = memStore();
  m.put(1, 500);
  m.fail.list = new BlobUnknownError(`boom ${mp4(1)}`);
  rt = fakeRt(content({ values: valuesWith() }).fs);
  r = await runCron({ getRuntime: () => rt, videoStore: m.store });
  assert.equal(r.res.status, 200);
  assert.equal(r.json.videos, 'skipped:store_error');
  assert.deepEqual(r.logs, ['[video] цэвэрлэгээ: store уншигдсангүй (BlobUnknownError)']);
  assert.equal(rt.patches.length, 1);
  assert.ok(!('lastError' in rt.patches[0]));

  // Гэнэтийн алдаа (store-ийн объект эвдэрсэн) → 'error'; cron 200, статус бичигдсэн
  rt = fakeRt(content({ values: valuesWith() }).fs);
  r = await runCron({ getRuntime: () => rt, videoStore: { configured() { throw new Error('эвдэрсэн'); } } });
  assert.equal(r.res.status, 200);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.videos, 'error');
  assert.deepEqual(rt.steps, ['sweepStale', 'purgeBookingState', 'purgeDraftExamples', 'guard', 'patchStatus']);
  assert.equal(rt.patches.length, 1);
});

test('cron: хугацааны төсөв 30 с-ээс бага үлдсэн бол видеоны алхмыг алгасна (store руу хүрэхгүй); бусад ажил хэвээр', async () => {
  // Хамгийн муу тохиолдол: жагсаалт + агуулга унших + устгах, тус бүр ≤ 10 с → 30 с нөөц (cron-ын maxDuration-оос хэтрэхгүй)
  for (const budgetMs of [15_000, 29_000]) {
    const order = [];
    const m = memStore({ order });
    m.put(1, 500);
    const rt = fakeRt(content({ values: valuesWith() }).fs);
    const r = await runCron({ getRuntime: () => rt, videoStore: m.store, budgetMs });
    assert.equal(r.res.status, 200, String(budgetMs));
    assert.equal(r.json.videos, 'skipped:time', String(budgetMs));
    assert.deepEqual(order, []);
    assert.equal(m.objects.size, 2);
    assert.deepEqual(rt.steps, ['sweepStale', 'purgeBookingState', 'purgeDraftExamples', 'guard', 'patchStatus']);
  }
  const m = memStore();
  m.put(1, 500);
  const r = await runCron({ getRuntime: () => fakeRt(content({ values: valuesWith() }).fs), videoStore: m.store, budgetMs: 40_000 });
  assert.equal(r.json.videos, 'ok:2');
});
