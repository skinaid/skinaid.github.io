import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import handler, { createHandler, decodeImage } from '../../api/content-image.js';
import { createContentImages } from '../../api/_lib/content-images.js';
import { createFirestore, deleteWrite, encodeFields } from '../../api/_lib/firestore.js';
import { createFakeFirestore } from './_fake-firestore.mjs';

test('only bounded JPEG and WebP image signatures are served', () => {
  const webp = Buffer.alloc(24);
  webp.write('RIFF', 0);
  webp.writeUInt32LE(16, 4);
  webp.write('WEBPVP8 ', 8);
  assert.equal(decodeImage(webp.toString('base64')).mime, 'image/webp');
  webp.writeUInt32LE(99, 4);
  assert.equal(decodeImage(webp.toString('base64')), null);
  const jpeg = Buffer.alloc(24);
  jpeg.set([0xff, 0xd8, 0xff], 0);
  jpeg.set([0xff, 0xd9], 22);
  assert.equal(decodeImage(jpeg.toString('base64')).mime, 'image/jpeg');
  assert.equal(decodeImage(Buffer.from('<svg onload="void(0)"></svg>').toString('base64')), null);
  assert.equal(decodeImage('A'.repeat(480004)), null);
});

test('unsupported methods and invalid identifiers never query Firestore', async () => {
  for (const [method, id, expected] of [['POST', 'abc', 405], ['GET', ['x'], 404], ['HEAD', '../bookings', 404]]) {
    let code;
    const res = { setHeader() {}, status(value) { code = value; return this; }, end() {} };
    await handler({ method, query: { id } }, res);
    assert.equal(code, expected);
  }
});

// ---------- Сангийн өдрийн үнэгүй уншилт (50,000) — зохиомол хаягийн үер ----------

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const START = Date.parse('2026-12-29T15:00:00Z');   // UTC өдрийн дундаас: 24 цагийн дотор өдрийн эрх нэг удаа шинэчлэгдэнэ
const OWNER = '198.51.100.7';
const bytesOf = (n) => { const b = Buffer.alloc(64); b.set([0xff, 0xd8, 0xff]); b.writeUInt32BE(n, 8); b.set([0xff, 0xd9], 62); return b; };

/** Нэг серверийн хуулбар (instance): жинхэнэ handler + санах ойн Firestore. saved = өмнө нь хадгалсан зургийн тоо */
function site(saved = 0) {
  const fake = createFakeFirestore();
  const s = { fake, reads: 0, now: START, ids: [], slow: {} };   // slow: id → хариу нь энэ амлалт хүртэл саатна
  // Google-ийн тооцоо: баримт бүр нэг уншилт; байхгүй баримт, хоосон хайлт ч нэг уншилт
  const fetchImpl = async (url, init) => {
    const res = await fake.fetchImpl(url, init);
    await s.slow[url.slice(-36)];
    if (init.method === 'GET' && (res.ok || res.status === 404)) s.reads += 1;
    if (url.endsWith(':runQuery') && res.ok) s.reads += Math.max(1, (await res.clone().json()).filter((r) => r.document).length);
    return res;
  };
  s.db = createFirestore({ projectId: 'skinaid-mn', getAccessToken: async () => 'token', fetchImpl });
  const start = () => createHandler(createContentImages({ db: s.db, decode: decodeImage, now: () => s.now }));
  let serve = start();
  /** Шинэ хуулбар асав: санах ой хоосон, сан хэвээр */
  s.restart = () => { serve = start(); };
  s.upload = (createdAt = s.now, id = randomUUID()) => {
    fake.seed('content_images/' + id, { data: bytesOf(s.ids.length).toString('base64'), createdAt: new Date(createdAt) }, encodeFields);
    s.ids.push(id);
    return id;
  };
  s.ask = async (id, { from = OWNER, method = 'GET', query = {}, headers = { 'x-real-ip': from } } = {}) => {
    const out = { headers: {} };
    const res = { setHeader(k, v) { out.headers[k.toLowerCase()] = v; }, status(code) { out.code = code; return this; }, end(body) { out.body = body; } };
    await serve({ method, query: { id, ...query }, headers }, res);
    return out;
  };
  /** n зохиомол id зэрэг; хаягууд ээлжилнэ */
  s.flood = (n, addresses = ['203.0.113.1']) => Promise.all(Array.from({ length: n }, (_, i) => s.ask(randomUUID(), { from: addresses[i % addresses.length] })));
  s.shows = async (id, opts) => { const r = await s.ask(id, opts); return r.code === 200 && r.body.equals(bytesOf(s.ids.indexOf(id))); };
  for (let i = 0; i < saved; i++) s.upload(START - 30 * 24 * HOUR + i * MINUTE);
  return s;
}
const many = (n) => Array.from({ length: n }, (_, i) => `203.0.113.${i + 1}`);

test('зургийн хаяг: зохиомол 5,000 id зэрэг, дараалан ирсэн ч уншилт хязгаартай; сайтын зураг бүгд гарсаар байна', async () => {
  for (const [addresses, misses] of [[many(1), 12], [many(200), 60]]) {
    const s = site(30);
    const answers = [...await s.flood(3000, addresses)];
    for (let i = 0; i < 20; i++) answers.push(...await s.flood(100, addresses));
    assert.ok(answers.every((r) => [404, 429].includes(r.code) && !r.body), 'зохиомол id-д зураг гарахгүй');
    assert.equal(answers.length, 5000);
    assert.ok(s.reads <= misses + 30 + 2, `${addresses.length} хаяг: ${s.reads} уншилт`);   // олдоогүй + жагсаалт (30) + түүний хоёр шинэчлэл
    const before = s.reads;
    for (const id of s.ids) assert.ok(await s.shows(id, { from: addresses[0] }), 'үерийн дундуур, халдагчтай нэг хаягнаас ч сайтын зураг гарна');
    assert.equal(s.reads - before, 30, 'зураг бүр нэг уншилт');
    for (const id of s.ids) assert.ok(await s.shows(id));
    assert.equal(s.reads - before, 30, 'хоёр дахь удаагаа сангаас уншихгүй');
  }
});

test('зургийн хаяг: 24 цаг тасралтгүй үер (олон хаяг, жинхэнэ зураг руу илүү параметртэй) — нэг серверт ≈ 850 + зураг × 2 уншилт', async () => {
  const s = site(40);
  const addresses = many(250);
  let asked = 0;
  for (; s.now < START + 24 * HOUR; s.now += 10 * SECOND) {
    const [fakeOne, real] = await Promise.all([s.flood(3, addresses.slice(asked % 247)), s.ask(s.ids[asked % 40], { from: addresses[asked % 250], query: { x: String(asked) } })]);
    assert.ok(fakeOne.every((r) => r.code !== 200) && real.code === 200);
    asked += 4;
  }
  assert.equal(asked, 34560);
  assert.ok(s.reads <= 850 + 2 * 40, `${s.reads} уншилт`);
});

test('зургийн хаяг: нэг зургийг олон зуун удаа зэрэг, өөр өөр параметр, толгойтой асуусан ч нэг л уншилт', async () => {
  const s = site(3);
  const [id] = s.ids;
  const got = await Promise.all(Array.from({ length: 500 }, (_, i) => s.ask(id, { from: `203.0.113.${i % 250}`, query: { x: String(i) }, headers: { authorization: 'x' + i } })));
  assert.ok(got.every((r) => r.code === 200 && r.body.equals(bytesOf(0))));
  assert.equal(s.reads, 1);
  assert.equal((await s.ask(id, { headers: undefined })).code, 200);   // толгойгүй хүсэлт
  assert.equal(s.reads, 1);
});

test('зургийн хаяг: энгийн үед зураг бүр нэг уншилт — олдсон зураг өдрийн эрхийг барахгүй, жагсаалт уншигдахгүй', async () => {
  const s = site(100);
  for (const id of s.ids) assert.ok(await s.shows(id));
  assert.equal(s.reads, 100);
  assert.ok(s.fake.calls.every((c) => c.method === 'GET'));
});

test('зургийн хаяг: админаас дөнгөж оруулсан зургууд шууд гарна — энгийн үед, мөн нэг хаягнаас үер ирж байхад', async () => {
  const s = site(5);
  const first = Array.from({ length: 12 }, () => s.upload());
  assert.ok((await Promise.all(first.map((id) => s.shows(id)))).every(Boolean), '12 зураг зэрэг');
  assert.equal(s.reads, 12, 'энгийн үед жагсаалт уншихгүй');
  await s.flood(2000);
  s.now += SECOND;
  const next = Array.from({ length: 12 }, () => s.upload());
  await s.flood(500);
  assert.ok((await Promise.all(next.map((id) => s.shows(id)))).every(Boolean), 'үерийн дундуур секундийн өмнө оруулсан');
  // Нэг хуудсанд 12-оос олон шинэ зураг: илүү нь жагсаалтаар шалгагдаад мөн шууд гарна
  s.restart();
  assert.ok((await Promise.all(s.ids.map((id) => s.shows(id)))).every(Boolean));
});

test('зургийн хаяг: олон хаягнаас зэрэг үер ирж байхад дөнгөж оруулсан зураг хоёр минутын дотор гарна, түр хариу хаана ч хадгалагдахгүй', async () => {
  const s = site(5);
  await s.flood(3000, many(100));
  await s.flood(3000, many(100));
  await s.flood(3000, many(100));
  const id = s.upload(s.now - MINUTE);                   // сангийн цаг манай серверийнхээс хоцорсон ч алгасахгүй
  const early = await s.ask(id);
  assert.deepEqual([early.code, early.headers['cache-control'], early.headers['retry-after'], early.body], [429, 'no-store', '120', undefined]);
  for (const old of s.ids.slice(0, 5)) assert.ok(await s.shows(old), 'өмнөх зургууд саатахгүй');
  s.now += 2 * MINUTE;
  await s.flood(300, many(100));
  assert.ok(await s.shows(id));
  // Үер намжсаны дараа: дахин оруулсан зураг шууд, эрх нь дуусаагүй шиг
  s.now += 10 * MINUTE;
  assert.ok(await s.shows(s.upload()));
  assert.ok(await s.shows(s.upload()));
});

test('зургийн хаяг: HEAD — толгойнууд GET-тэй ижил, биегүй; зураг хөтөч, CDN-д хадгалагдана, 404 хадгалагдахгүй', async () => {
  const s = site(1);
  const head = await s.ask(s.ids[0], { method: 'HEAD' });
  const get = await s.ask(s.ids[0]);
  assert.deepEqual([head.code, head.body, get.code, get.body.length], [200, undefined, 200, 64]);
  assert.deepEqual(head.headers, get.headers);
  assert.deepEqual(get.headers, {
    'content-type': 'image/jpeg', 'content-length': 64, 'x-content-type-options': 'nosniff',
    'cache-control': 'public, max-age=31536000, s-maxage=31536000, immutable',
  });
  assert.equal(s.reads, 1);
  const missing = await s.ask(randomUUID(), { method: 'HEAD' });
  assert.deepEqual([missing.code, missing.headers], [404, {}]);
});

test('зургийн хаяг: сан түр алдаа өгвөл 503 (санахгүй), дараагийн хүсэлтэд зураг гарна — үерийн дундуур жагсаалт унасан ч', async () => {
  const down = { status: 503, body: { error: { status: 'UNAVAILABLE' } } };
  const s = site(2);
  s.fake.failNext.push({ match: (u) => u.endsWith(s.ids[0]), ...down });
  const failed = await s.ask(s.ids[0]);
  assert.deepEqual([failed.code, failed.headers['cache-control']], [503, 'no-store']);
  assert.ok(await s.shows(s.ids[0]));
  s.restart();
  s.fake.failNext.push({ match: (u) => u.endsWith(':runQuery'), ...down });
  const [answers, real] = await Promise.all([s.flood(200), s.shows(s.ids[1], { from: '203.0.113.1' })]);
  assert.ok(answers.some((r) => r.code === 503) && answers.every((r) => r.code !== 200));
  assert.ok(real, 'жагсаалтыг хүлээж байсан жинхэнэ зураг өөрөө дахин оролдоно');
  assert.ok(await s.shows(s.ids[0], { from: '203.0.113.1' }));
});

test('зургийн хаяг: сангаас устсан зургийг үерийн дундуур асуусаар байсан ч уншилт хуримтлагдахгүй', async () => {
  const s = site(3);
  await s.flood(1000);                                   // жагсаалт уншигдсан
  const [gone, broken, fine] = s.ids;
  await s.db.commit([deleteWrite('content_images/' + gone)]);
  s.fake.seed('content_images/' + broken, { data: 'A'.repeat(64), createdAt: new Date(START - HOUR) }, encodeFields);
  const before = s.reads;
  for (let i = 0; i < 300; i++) for (const id of [gone, broken]) assert.notEqual((await s.ask(id, { from: '203.0.113.1' })).code, 200);
  assert.ok(s.reads - before <= 4, `${s.reads - before} уншилт`);   // хоёр зураг тус бүр нэг + жагсаалтын үлдсэн шинэчлэл
  assert.ok(await s.shows(fine, { from: '203.0.113.1' }));
});

test('зургийн хаяг: хадгалахаас өмнө эхэлсэн удаан уншилтын «алга» гэсэн хариу зургийг жагсаалтаас хасахгүй', async () => {
  const s = site(2);
  await s.flood(1000);
  const id = randomUUID();
  let release;
  s.slow[id] = new Promise((done) => { release = done; });
  const early = s.ask(id);                               // сан «алга» гэж хариулсан, хариу нь замдаа
  await s.flood(1);
  s.upload(s.now, id);
  s.now += 10 * MINUTE;
  await s.flood(50);                                     // жагсаалтад орлоо
  release();
  assert.equal((await early).code, 404);
  s.now += HOUR;
  await s.flood(50);                                     // дараагийн жагсаалт энэ зургийг дахин авчрахгүй
  assert.ok(await s.shows(id, { from: '203.0.113.1' }));
});

test('зургийн хаяг: жагсаалт зөвхөн огноог авна (зургийн өгөгдлийг татахгүй), дараагийнх нь зөвхөн шинэ зургийг', async () => {
  const s = site(25);
  await s.flood(100);
  const queries = () => s.fake.calls.filter((c) => c.url.endsWith(':runQuery')).map((c) => c.body.structuredQuery);
  assert.ok(queries().length >= 1 && queries().every((q) => JSON.stringify(q.select) === '{"fields":[{"fieldPath":"createdAt"}]}'));
  s.now += HOUR;
  const id = s.upload();
  const before = s.reads;
  assert.ok(await s.shows(id, { from: '203.0.113.1' }));
  assert.equal(s.reads - before, 2, 'шинэ зургийн огноо + зураг өөрөө');
  assert.equal(queries().at(-1).where.fieldFilter.op, 'GREATER_THAN');
});
