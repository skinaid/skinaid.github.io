// «Онлайн үзлэг»-ийн ЗУРАГ: (1) jpeg.js — жинхэнэ JPEG мөн эсэх, байршил (GPS), төхөөрөмж, тайлбарыг хаях; (2) photo-store.js — үргэлж
// ХУВИЙН сан, нэвтрэлтийг ил дамжуулна, буцаж ирсэн хаягийг тулгана, хугацааны хязгаар; (3) жинхэнэ @vercel/blob (суулгасан бол) → нутгийн
// хуурамч API. Vercel рүү нэг ч хүсэлт явахгүй. Бүх token, нэр ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { consultPhotoConfig, consultStatus } from '../../api/_lib/config.js';
import { cleanJpeg, MAX_SCANS } from '../../api/_lib/consult/jpeg.js';
import { createPhotoStore, PhotoStoreError } from '../../api/_lib/consult/photo-store.js';
import { bid, jpegPart, photoOf } from './_consult-env.mjs';

const ROOT = new URL('../../', import.meta.url);
const STORE = 'Zohiomol123';
const TOKEN = ['vercel', 'blob', 'rw', STORE, 'x'.repeat(24)].join('_');
const SITE = 'Niitiin456';
const V = bid(1);
const P = `0-${'a'.repeat(32)}`;
const PATH = `visits/${V}/${P}.jpg`;
const OIDC = 'zohiomol-vercel-token';
const HOST = 'zohiomol123.private.blob.vercel-storage.com';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

// ── 1) JPEG ───────────────────────────────────────────────────────────────

test('jpeg: байршил, төхөөрөмж, тайлбар, жижиг хувилбар, төгсгөлийн дараах өгөгдөл хаягдана; өнгө, зураг хэвээр', () => {
  const plain = photoOf();
  const secret = ['GPS 47.918 106.917', 'iPhone 99', 'НУУЦ ТАЙЛБАР', '<script>alert(1)</script>'];
  const icc = jpegPart(0xe2, 'ICC_PROFILE\0\x01\x01өнгө');
  const adobe = jpegPart(0xee, 'Adobe\0\x64\0\0\0\0\x01');
  const dirty = photoOf({
    meta: [
      jpegPart(0xe1, `Exif\0\0${secret[0]} ${secret[1]}`), jpegPart(0xe1, 'http://ns.adobe.com/xap/1.0/\0<x:xmpmeta/>'), jpegPart(0xfe, secret[2]), jpegPart(0xe2, 'MPF\0II'),
      jpegPart(0xed, 'Photoshop 3.0\0'), jpegPart(0xe0, 'JFXX\0\x10жижиг зураг'), jpegPart(0xe0, `JFIF\0\x01\x01\0\0\x01\0\x01\x02\x02${'x'.repeat(12)}`), icc, adobe,
    ],
    tail: Buffer.from(secret[3]),
  });
  const got = cleanJpeg(dirty);
  assert.deepEqual([got.width, got.height], [1200, 900]);
  const text = got.bytes.toString('latin1');
  for (const s of ['Exif', 'GPS', 'iPhone', 'xmpmeta', 'MPF', 'Photoshop', 'JFXX', 'script']) assert.ok(!text.includes(s), s);
  assert.ok(!got.bytes.includes(Buffer.from(secret[2])));
  assert.equal(got.bytes.length, plain.length + icc.length + adobe.length, 'зөвхөн өнгөний хоёр хэсэг нэмж үлдсэн');
  assert.ok(got.bytes.includes(icc) && got.bytes.includes(adobe));
  // Цэвэр зураг өөрчлөгдөхгүй; хоёр дахь удаа цэвэрлэхэд ижил
  assert.ok(cleanJpeg(plain).bytes.equals(plain));
  assert.ok(cleanJpeg(got.bytes).bytes.equals(got.bytes));
  // Өөр буферийн дундаас таслагдсан хэсэг ч зөв уншигдана
  assert.ok(cleanJpeg(Buffer.concat([Buffer.alloc(3), plain]).subarray(3)).bytes.equals(plain));
});

test('jpeg: олон давхаргат (progressive), дахин эхлэх цэгтэй, хэсэг хооронд дүүргэгчтэй зураг зөв; жинхэнэ гэрэл зургууд бүтэн үлдэнэ', () => {
  for (const frame of [0xc0, 0xc1, 0xc2]) assert.equal(cleanJpeg(photoOf({ frame })).width, 1200);
  const one = photoOf();
  const end = one.length - 2;
  const scan = Buffer.concat([jpegPart(0xc4, Buffer.alloc(20, 2)), jpegPart(0xda, [1, 1, 0, 1, 63, 0]), Buffer.from([1, 2, 0xff, 0xd0, 3, 4, 0xff, 0, 5])]);
  const many = Buffer.concat([one.subarray(0, end), scan, scan, one.subarray(end)]);
  assert.ok(cleanJpeg(many).bytes.equals(many));
  // Олон мянган давхаргатай жижиг файл эмчийн хөтчийг гацаана: авахгүй
  const layers = (n) => Buffer.concat([one.subarray(0, end), ...Array.from({ length: n - 1 }, () => scan), one.subarray(end)]);
  assert.equal(cleanJpeg(layers(MAX_SCANS)).width, 1200);
  assert.equal(cleanJpeg(layers(MAX_SCANS + 1)), null);
  const padded = Buffer.concat([one.subarray(0, 2), Buffer.from([0xff, 0xff, 0xff]), one.subarray(2)]);
  assert.ok(cleanJpeg(padded).bytes.equals(one), 'дүүргэгч хаягдана');
  const dir = new URL('assets/img/photos/', ROOT);
  const real = readdirSync(dir).filter((f) => f.endsWith('.jpg')).slice(0, 12);
  assert.ok(real.length > 5);
  for (const f of real) {
    const bytes = readFileSync(new URL(f, dir));
    const got = cleanJpeg(bytes);
    assert.ok(got && got.width > 100 && got.height > 100 && got.bytes.length <= bytes.length && got.bytes.length > bytes.length * 0.5, f);
  }
});

test('jpeg: зураг биш, дутуу, эвдэрсэн, өөр төрлийн файлыг авахгүй; ямар ч оролт шидэхгүй', () => {
  const good = photoOf();
  const bad = {
    хоосон: Buffer.alloc(0), html: Buffer.from('<!doctype html><script>1</script>'), svg: Buffer.from('<svg xmlns="x"/>'), png: Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]),
    heic: Buffer.from('\0\0\0\x18ftypheic'), 'эхлэл л': good.subarray(0, 2), 'хүрээгүй': Buffer.concat([good.subarray(0, 2), good.subarray(-2)]),
    'өгөгдөл алга': Buffer.concat([good.subarray(0, 20), good.subarray(-2)]), 'тэг хэмжээ': photoOf({ w: 0 }), 'алдагдалгүй төрөл': photoOf({ frame: 0xc3 }), 'арифметик': photoOf({ frame: 0xc9 }),
    'хоёр хүрээ': Buffer.concat([good.subarray(0, good.length - 2), jpegPart(0xc0, [8, 4, 0, 4, 0, 1, 1, 0x11, 0]), good.subarray(-2)]),
    'хэсгийн урт худал': Buffer.concat([good.subarray(0, 2), Buffer.from([0xff, 0xe0, 0xff, 0xff]), good.subarray(6)]),
    'html орсон': Buffer.concat([good.subarray(0, 2), Buffer.from('<html>'), good.subarray(2)]),
  };
  for (const [name, b] of Object.entries(bad)) assert.equal(cleanJpeg(b), null, name);
  for (let i = 0; i < good.length; i += 1) assert.equal(cleanJpeg(good.subarray(0, i)), null, `${i} байтаар таслагдсан`);
  // Санамсаргүй эвдрэл: null эсвэл өөрөө дахин цэвэрлэгдэх бүтэн зураг
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  for (let i = 0; i < 3000; i += 1) {
    const b = Buffer.from(good);
    for (let k = rnd(4); k >= 0; k -= 1) b[rnd(b.length)] = rnd(256);
    const got = cleanJpeg(b);
    if (got) assert.ok(cleanJpeg(got.bytes).bytes.equals(got.bytes));
  }
});

// ── 2) Хувийн сан: хуурамч SDK ─────────────────────────────────────────────

function fakeSdk({ host = HOST, pageSize = 1000, over = {} } = {}) {
  const files = new Map();
  const calls = [];
  const mod = {
    async put(pathname, body, o) { calls.push(['put', pathname, o]); files.set(pathname, body); return { url: `https://${host}/${pathname}`, pathname }; },
    async get(pathname, o) {
      calls.push(['get', pathname, o]);
      const b = files.get(pathname);
      return b ? { statusCode: 200, stream: new Response(b).body } : null;
    },
    async del(list, o) { calls.push(['del', list, o]); for (const p of list) files.delete(p); },
    async list(o) {
      calls.push(['list', o.prefix, o]);
      const all = [...files.keys()].filter((p) => p.startsWith(o.prefix)).sort();
      const from = Number(o.cursor ?? 0);
      const hasMore = from + pageSize < all.length;
      return { blobs: all.slice(from, from + pageSize).map((pathname) => ({ pathname })), hasMore, ...(hasMore ? { cursor: String(from + pageSize) } : {}) };
    },
    ...over,
  };
  return { files, calls, importer: async () => mod };
}
const store = (sdk, env = { CONSULT_BLOB_READ_WRITE_TOKEN: TOKEN }, o = {}) => createPhotoStore({ env, importer: sdk.importer, ...o });

test('тохиргоо: тусдаа хувийн сан л; сайтын видеоны нийтийн санг зааж өгвөл, буруу хэлбэртэй бол «тохируулаагүй»', async () => {
  const cfg = (env) => consultPhotoConfig(env);
  assert.deepEqual(cfg({ CONSULT_BLOB_READ_WRITE_TOKEN: ` ${TOKEN} ` }), { id: STORE, storeId: '', token: TOKEN });
  assert.deepEqual(cfg({ CONSULT_BLOB_STORE_ID: `store_${STORE}` }), { id: STORE, storeId: `store_${STORE}`, token: '' });
  assert.equal(cfg({ CONSULT_BLOB_STORE_ID: `store_${STORE}`, BLOB_STORE_ID: `store_${SITE}` }).id, STORE);
  const none = { id: '', storeId: '', token: '' };
  for (const env of [
    {}, { BLOB_READ_WRITE_TOKEN: TOKEN, BLOB_STORE_ID: `store_${STORE}` }, { CONSULT_BLOB_STORE_ID: `store_${STORE}`, BLOB_STORE_ID: `store_${STORE.toLowerCase()}` },
    { CONSULT_BLOB_READ_WRITE_TOKEN: TOKEN, BLOB_STORE_ID: STORE }, { CONSULT_BLOB_READ_WRITE_TOKEN: 'буруу' }, { CONSULT_BLOB_STORE_ID: 'store_../x' },
  ]) assert.deepEqual(cfg(env), none, JSON.stringify(env));
  assert.equal(consultStatus({ CONSULT_BLOB_READ_WRITE_TOKEN: TOKEN }).photos, true);
  const sdk = fakeSdk();
  const off = store(sdk, { BLOB_READ_WRITE_TOKEN: TOKEN });
  assert.equal(off.configured(), false);
  for (const run of [() => off.put(V, P, photoOf()), () => off.get(V, P), () => off.remove(V, P), () => off.removeAll(V)]) await assert.rejects(run, (e) => e instanceof PhotoStoreError && e.code === 'not_configured');
  assert.equal(sdk.calls.length, 0, 'тохируулаагүй бол SDK-д хүрэхгүй');
});

test('хадгалах, унших, устгах: үргэлж private, өөрийн дугаараар, кэшгүй; нэвтрэлт дуудлага бүрт ил — орчны хувьсагчид найдахгүй', async () => {
  for (const [env, auth] of [[{ CONSULT_BLOB_READ_WRITE_TOKEN: TOKEN }, { token: TOKEN }], [{ CONSULT_BLOB_STORE_ID: `store_${STORE}` }, { storeId: `store_${STORE}`, oidcToken: OIDC }]]) {
    const sdk = fakeSdk();
    const s = store(sdk, env, { identity: async () => OIDC });
    assert.equal(s.configured(), true);
    const bytes = photoOf();
    await s.put(V, P, bytes);
    assert.ok((await s.get(V, P)).equals(bytes));
    assert.equal(await s.get(V, `0-${'b'.repeat(32)}`), null);
    await s.remove(V, P);
    assert.equal(sdk.files.size, 0);
    assert.deepEqual(sdk.calls.map((c) => c[0]), ['put', 'get', 'get', 'del']);
    for (const [name, , o] of sdk.calls) {
      const { abortSignal, ...rest } = o;
      assert.ok(abortSignal instanceof AbortSignal);
      assert.deepEqual(rest, {
        put: { ...auth, access: 'private', contentType: 'image/jpeg', addRandomSuffix: false, allowOverwrite: true }, get: { ...auth, access: 'private', useCache: false }, del: auth,
      }[name], name);
    }
    assert.equal(sdk.calls[0][1], PATH);
  }
});

test('Vercel-ийн нэвтрэлт олдоогүй, хоосон, алдаатай: SDK-г ОГТ дуудахгүй (дуудвал сайтын видеоны нийтийн сан руу шилжинэ); дараагийн удаа шинээр асууна', async () => {
  const sdk = fakeSdk();
  const answers = [async () => '', async () => '  ', async () => undefined, async () => { throw new Error('OIDC алга'); }];
  let next = 0;
  const s = store(sdk, { CONSULT_BLOB_STORE_ID: `store_${STORE}` }, { identity: () => (answers[next] ?? (async () => OIDC))() });
  for (const run of [() => s.put(V, P, photoOf()), () => s.get(V, P), () => s.remove(V, P), () => s.removeAll(V)]) {
    await assert.rejects(run, (e) => next === 3 || (e instanceof PhotoStoreError && e.code === 'no_identity'));
    next += 1;
  }
  assert.equal(sdk.calls.length, 0);
  await s.put(V, P, photoOf());
  assert.equal(sdk.calls[0][2].oidcToken, OIDC);
  // Нэвтрэлтийн хариу ирэхгүй бол мөн хугацаагаар тасална
  await assert.rejects(store(sdk, { CONSULT_BLOB_STORE_ID: `store_${STORE}` }, { identity: () => new Promise(() => {}), timeoutMs: 20 }).get(V, P), (e) => e.code === 'timeout');
});

test('removeAll: бүртгэгдээгүй үлдсэнийг ч, олон хуудсыг ч; үлдээхийг дуудагч нэрээр нь шийднэ; өөр үзлэгийн зурагт хүрэхгүй', async () => {
  const sdk = fakeSdk({ pageSize: 3 });
  const s = store(sdk);
  const id = (i) => `${i % 2}-${String(i).padStart(32, '0')}`;
  for (let i = 0; i < 8; i += 1) sdk.files.set(`visits/${V}/${id(i)}.jpg`, photoOf());
  const other = `visits/${bid(2)}/${P}.jpg`;
  sdk.files.set(other, photoOf());
  sdk.files.set(`visits/${V}/1-хачин.png`, photoOf());
  // Илгээсэн зургууд үлдэнэ: олон хуудасны дунд, төгсгөлд байсан ч
  const asked = [];
  await s.removeAll(V, (file) => { asked.push(file); return file.startsWith('1-') || file === id(4); });
  assert.deepEqual([...sdk.files.keys()], [1, 3, 4, 5, 7].map((i) => `visits/${V}/${id(i)}.jpg`).concat(other));
  assert.ok(asked.length && asked.every((f) => /^[01]-\d{32}$/.test(f)), 'өөр төрлийн файлыг асуулгүй устгана');
  await s.removeAll(V);
  assert.deepEqual([...sdk.files.keys()], [other]);
  // Устгасан гэж хэлчихээд үлдээдэг санд мөнхөд эргэлдэхгүй, «цэвэрлэсэн» гэж худал хэлэхгүй
  const stuck = fakeSdk({ over: { async del() {} } });
  stuck.files.set(PATH, photoOf());
  await assert.rejects(store(stuck).removeAll(V), PhotoStoreError);
  const odd = fakeSdk({ over: { async list() { return { blobs: [{ pathname: other }] }; } } });
  await assert.rejects(store(odd).removeAll(V), PhotoStoreError);
  assert.ok(!odd.calls.some((c) => c[0] === 'del'), 'өөр хавтасны файлыг устгахгүй');
});

test('нийтийн санд хадгалагдсан бол файлыг устгаж, алдаа өгнө; буруу зам, хугацаа хэтрэлт, хэт том файл', async () => {
  for (const host of [`${STORE.toLowerCase()}.public.blob.vercel-storage.com`, `${SITE.toLowerCase()}.private.blob.vercel-storage.com`, 'evil.example']) {
    const sdk = fakeSdk({ host });
    await assert.rejects(store(sdk).put(V, P, photoOf()), (e) => e.code === 'not_private');
    assert.equal(sdk.files.size, 0, host);
  }
  const sdk = fakeSdk();
  const s = store(sdk);
  for (const [v, p] of [['../x', P], [V, '../../x'], [V, P.toUpperCase()], [V, P.slice(2)], [V, `${P}.jpg`], [V, `-${P}`], [undefined, P], [V, undefined], [`${V}/`, P]]) await assert.rejects(async () => s.get(v, p), TypeError);
  await assert.rejects(async () => s.removeAll('x'), TypeError);
  assert.equal(sdk.calls.length, 0);
  // Хариугүй SDK: хугацаа дуусмагц тасална, хүсэлтийг нь цуцална
  let signal;
  const slow = store(fakeSdk({ over: { put: (path, b, o) => { signal = o.abortSignal; return new Promise(() => {}); } } }), undefined, { timeoutMs: 20 });
  await assert.rejects(slow.put(V, P, photoOf()), (e) => e instanceof PhotoStoreError && e.code === 'timeout');
  assert.equal(signal.aborted, true);
  // Бие нь ирж дуусахгүй файл ч хязгаарт баригдана
  const drip = store(fakeSdk({ over: { get: async () => ({ statusCode: 200, stream: new ReadableStream({ pull() { return new Promise(() => {}); } }) }) } }), undefined, { timeoutMs: 20 });
  await assert.rejects(drip.get(V, P), (e) => e.code === 'timeout');
  const huge = store(fakeSdk({ over: { get: async () => ({ statusCode: 200, stream: new Response(Buffer.alloc(4_100_000)).body }) } }));
  await assert.rejects(huge.get(V, P), (e) => e.code === 'bad_response');
  // SDK ачаалагдаагүй нэг удаагийн алдаа дараагийн хүсэлтийг гацаахгүй
  let n = 0;
  const flaky = createPhotoStore({ env: { CONSULT_BLOB_READ_WRITE_TOKEN: TOKEN }, importer: async () => { if ((n += 1) === 1) throw new Error('x'); return (await sdk.importer()); } });
  await assert.rejects(flaky.get(V, P));
  assert.equal(await flaky.get(V, P), null);
});

// ── 3) Жинхэнэ SDK → нутгийн хуурамч API ───────────────────────────────────

test('жинхэнэ @vercel/blob: хувийн хандалттай бичнэ, жагсаалт, устгал; нэвтрэлт манай сангийнх (орчинд нийтийн сангийн түлхүүр байсан ч)', {
  skip: existsSync(new URL('node_modules/@vercel/blob/package.json', ROOT)) ? false : '@vercel/blob суулгаагүй (npm install)',
}, async (t) => {
  const requests = [];
  const files = new Map();
  const server = createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const url = new URL(req.url, 'http://local.test');
      requests.push({ method: req.method, path: url.pathname, headers: req.headers });
      const send = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      const blob = (p) => ({ url: `https://${HOST}/${p}`, downloadUrl: `https://${HOST}/${p}?download=1`, pathname: p, size: files.get(p).length, contentType: 'image/jpeg', contentDisposition: 'inline', uploadedAt: '2027-01-10T00:00:00Z', etag: '"e"' });
      if (req.method === 'PUT') { const p = url.searchParams.get('pathname'); files.set(p, Buffer.concat(chunks)); return send(blob(p)); }
      if (req.method === 'POST') { for (const p of JSON.parse(Buffer.concat(chunks)).urls) files.delete(p); return send({}); }
      return send({ blobs: [...files.keys()].filter((p) => p.startsWith(url.searchParams.get('prefix'))).map(blob), hasMore: false });
    });
  });
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  } catch (e) { t.skip(`нутгийн сокет нээгдсэнгүй (${e && e.code})`); return; }
  const keys = ['VERCEL_BLOB_API_URL', 'VERCEL_BLOB_RETRIES', 'BLOB_READ_WRITE_TOKEN', 'BLOB_STORE_ID', 'VERCEL_OIDC_TOKEN'];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  t.after(async () => { for (const k of keys) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } server.closeAllConnections(); await new Promise((r) => server.close(r)); });
  Object.assign(process.env, { VERCEL_BLOB_API_URL: `http://127.0.0.1:${server.address().port}`, VERCEL_BLOB_RETRIES: '0', BLOB_READ_WRITE_TOKEN: ['vercel', 'blob', 'rw', SITE, 'y'.repeat(24)].join('_') });
  const s = createPhotoStore({ env: { CONSULT_BLOB_READ_WRITE_TOKEN: TOKEN } });
  const bytes = photoOf();
  await s.put(V, P, bytes);
  assert.ok(files.get(PATH).equals(bytes));
  await s.remove(V, P);
  assert.equal(files.size, 0);
  await s.put(V, P, bytes);
  await s.removeAll(V);
  assert.equal(files.size, 0);
  for (const r of requests) assert.equal(r.headers.authorization, `Bearer ${TOKEN}`, `${r.method} ${r.path}`);
  const put = requests.find((r) => r.method === 'PUT');
  assert.equal(put.headers['x-vercel-blob-access'], 'private');
  assert.equal(put.headers['x-content-type'], 'image/jpeg');
  // Сангийн дугаараар (Vercel-ийн нэвтрэлттэй) тохируулсан, нэвтрэлт нь олдоогүй: нийтийн сангийн түлхүүр орчинд байгаа ч НЭГ Ч хүсэлт явахгүй
  requests.length = 0;
  const byId = (identity) => createPhotoStore({ env: { CONSULT_BLOB_STORE_ID: `store_${STORE}` }, ...(identity ? { identity } : {}) });
  for (const who of [undefined, async () => '']) {
    await assert.rejects(byId(who).put(V, P, bytes));
    await assert.rejects(byId(who).removeAll(V));
  }
  assert.deepEqual([requests.length, files.size], [0, 0]);
  const token = `${b64({ alg: 'none' })}.${b64({ exp: 4_000_000_000 })}.x`;
  await byId(async () => token).put(V, P, bytes);
  assert.ok(files.get(PATH).equals(bytes));
  await byId(async () => token).removeAll(V);
  assert.equal(files.size, 0);
  assert.ok(requests.length >= 3);
  for (const r of requests) assert.equal(r.headers.authorization, `Bearer ${token}`, `${r.method} ${r.path}`);
});
