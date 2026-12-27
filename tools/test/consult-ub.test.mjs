// «Онлайн үзлэг» — UB Beauty-ийн захиалгыг уншигч (api/_lib/consult/ub-consult.js) ба Meet-ийн нэвтрэх дүрэм (meet.js): зөвхөн GET, түлхүүр
// толгойд, зөвшөөрсөн талбар л, «алга» ба «уншиж чадсангүй»-г хольдоггүй. Сүлжээгүй. Бүх нэр, утас, түлхүүр ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import './_no-network.mjs';
import { CONSULT_SERVICE_ID } from '../../assets/js/consult-rules.js';
import { createUbConsult, isBookingId, UB_TIMEOUT_MS } from '../../api/_lib/consult/ub-consult.js';
import { createMeet, MEET_SPACES_URL, meetCode } from '../../api/_lib/consult/meet.js';
import { createCalendar, buildConsultEvent } from '../../api/_lib/consult/calendar.js';
import { GoogleError } from '../../api/_lib/consult/google-http.js';
import { createFakeGoogle, SCOPES } from './_fake-google.mjs';

const ID = '11111111-2222-4333-8444-555555555555';
const DOC = '8bf02f98-96a1-4f7b-8c64-fac6d0ff6af8';
const KEY = `sk_live_${'T'.repeat(43)}`;   // хэлбэрийн жишээ — жинхэнэ түлхүүр биш
const booking = (over = {}) => ({
  id: ID, status: 'confirmed', start: '2027-01-12T14:00:00+08:00', end: '2027-01-12T14:20:00+08:00', label: 'x', date: '2027-01-12',
  service: { id: CONSULT_SERVICE_ID, name: 'Онлайн үзлэг', duration_min: 20, price: 30000, price_hidden: false }, doctor: { id: DOC, name: ' Зохиомол  эмч ' },
  created: '2027-01-10T00:00:00Z', sms_sent: true, payment: { provider: 'qpay', status: 'paid', amount: 30000, qr_text: 'QR', short_url: 'https://qpay.example/x' },
  customer: { name: 'Б.Болд', phone: '99112233' }, ...over,
});
const make = (respond, env = { UBBEAUTY_SECRET_KEY: KEY }) => {
  const calls = [];
  const ub = createUbConsult({ env, fetchImpl: async (url, init) => { calls.push({ url: String(url), init }); const r = respond(String(url)); if (r instanceof Error) throw r; return new Response(typeof r.body === 'string' ? r.body : JSON.stringify(r.body), { status: r.status ?? 200 }); } });
  return { ub, calls };
};

test('read: зөвхөн зөвшөөрсөн талбар; GET, түлхүүр зөвхөн толгойд, кэшгүй, хугацаатай', async () => {
  const { ub, calls } = make(() => ({ body: { booking: booking() } }));
  assert.deepEqual(await ub.read(ID), {
    found: true, status: 'confirmed', pay: 'paid', startMs: Date.parse('2027-01-12T06:00:00Z'), endMs: Date.parse('2027-01-12T06:20:00Z'),
    serviceId: CONSULT_SERVICE_ID, doctorId: DOC, doctorName: 'Зохиомол эмч', name: 'Б.Болд', phone: '99112233',
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `https://www.ubbeauty.mn/api/v1/web/bookings/${ID}`);
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.headers['X-Api-Key'], KEY);
  assert.equal(calls[0].init.cache, 'no-store');
  assert.equal(calls[0].init.body, undefined);
  assert.ok(calls[0].init.signal instanceof AbortSignal);
  assert.ok(!calls[0].url.includes('sk_'));
  assert.equal(UB_TIMEOUT_MS, 5000);
  assert.equal(ub.configured(), true);
});

test('read: «ийм захиалга алга» (NOT_FOUND) ба «уншиж чадсангүй» ялгаатай — ойлгомжгүй хариуг хэзээ ч «алга» гэж үзэхгүй', async () => {
  const one = async (r, env) => (await make(() => r, env).ub.read(ID));
  assert.deepEqual(await one({ status: 404, body: { error: { code: 'NOT_FOUND', message: 'Захиалга олдсонгүй' } } }), { found: false });
  // Дундын сервер, буруу хаягийн 404 (UB Beauty-ийн кодгүй) = тодорхойгүй
  for (const body of ['<html>404</html>', {}, { error: {} }, { error: 'NOT_FOUND' }, { error: { code: 'OTHER' } }]) assert.deepEqual(await one({ status: 404, body }), { error: 'ub' }, JSON.stringify(body));
  for (const [status, code, want] of [[401, 'INVALID_KEY', 'key'], [403, 'CHANNEL_PAUSED', 'paused'], [503, 'CLINIC_UNAVAILABLE', 'paused'], [429, 'RATE_LIMITED', 'rate'], [503, 'MIGRATION_PENDING', 'ub'], [500, 'INTERNAL', 'ub'], [500, 'constructor', 'ub']]) {
    assert.deepEqual(await one({ status, body: { error: { code, message: 'нууц мессеж' } } }), { error: want }, code);
  }
  assert.deepEqual(await one({ status: 502, body: '<html>' }), { error: 'ub' });
  assert.deepEqual(await one(new TypeError('fetch failed')), { error: 'network' });
  assert.deepEqual(await one({ body: 'not json' }), { error: 'ub' });
  // Хэлбэр нь таарахгүй хариу
  for (const b of [null, {}, booking({ id: ID.replace('1', '2') }), booking({ status: 'weird' }), booking({ start: 'маргааш' }), booking({ end: '2027-01-12T14:00:00+08:00' })]) {
    assert.deepEqual(await one({ body: { booking: b } }), { error: 'ub' }, JSON.stringify(b).slice(0, 60));
  }
  // Төлбөр, эмч, үйлчлүүлэгчгүй захиалга: хоосон талбартай уншигдана
  const bare = await one({ body: { booking: booking({ payment: null, doctor: null, customer: undefined, service: undefined }) } });
  assert.deepEqual([bare.found, bare.pay, bare.doctorId, bare.doctorName, bare.phone, bare.serviceId], [true, '', '', '', '', '']);
  assert.equal((await one({ body: { booking: booking({ payment: { status: 'шинэ төлөв' } }) } })).pay, '');
});

test('түлхүүргүй / буруу хэлбэртэй бол UB Beauty рүү хүсэлт явахгүй; id-ийн хэлбэр буруу бол мөн адил', async () => {
  for (const env of [{}, { UBBEAUTY_SECRET_KEY: '' }, { UBBEAUTY_SECRET_KEY: 'pk_live_xxx' }]) {
    const { ub, calls } = make(() => ({ body: {} }), env);
    assert.equal(ub.configured(), false);
    assert.deepEqual(await ub.read(ID), { error: 'key' });
    assert.deepEqual(await ub.doctors(CONSULT_SERVICE_ID), { error: 'key' });
    assert.equal(calls.length, 0);
  }
  const { ub, calls } = make(() => ({ body: {} }));
  for (const id of ['', 'x', `${ID}/cancel`, `${ID}?x=1`, ID.toUpperCase().replace('1', 'G'), null, undefined, [ID], '../doctors']) assert.deepEqual(await ub.read(id), { found: false }, String(id));
  assert.equal(calls.length, 0);
  assert.equal(isBookingId(ID), true);
  assert.equal(isBookingId([ID]), false);
});

test('doctors: онлайн үзлэгийн эмч нар — id, нэр л; алдаа тодорхой кодоор', async () => {
  const { ub, calls } = make(() => ({ body: { doctors: [{ id: DOC.toUpperCase(), name: 'Зохиомол эмч', title: 'x', photo_url: 'y', staff_role: 'doctor' }, { id: 'буруу', name: 'x' }, null], doctor_required: true } }));
  assert.deepEqual(await ub.doctors(CONSULT_SERVICE_ID), { doctors: [{ id: DOC, name: 'Зохиомол эмч' }] });
  assert.equal(calls[0].url, `https://www.ubbeauty.mn/api/v1/web/doctors?service_id=${CONSULT_SERVICE_ID}`);
  assert.deepEqual(await make(() => ({ status: 404, body: { error: { code: 'NOT_FOUND' } } })).ub.doctors(CONSULT_SERVICE_ID), { error: 'ub' });
  assert.deepEqual(await make(() => ({ body: { doctors: 'x' } })).ub.doctors(CONSULT_SERVICE_ID), { error: 'ub' });
  assert.deepEqual(await make(() => new TypeError('x')).ub.doctors(CONSULT_SERVICE_ID), { error: 'network' });
  assert.deepEqual(await ub.doctors('x'), { error: 'ub' });
});

// ── Meet: «холбоостой хүн шууд орно» ─────────────────────────────────────────────

const T0 = Date.parse('2027-01-10T02:00:00Z');
async function meetEnv(scopes = [SCOPES.calendar, SCOPES.gmail, SCOPES.meet]) {
  const g = createFakeGoogle({ now: () => T0 });
  g.access.set('ya29.t', { email: 'sales.skinaid@gmail.com', scopes, exp: T0 + 3600_000 });
  const deps = { getAccessToken: async () => 'ya29.t', fetchImpl: g.fetchImpl };
  const startMs = T0 + 86_400_000;
  const r = await createCalendar(deps).insert(buildConsultEvent({ id: 'c0123456789', requestId: 'c0123456789', title: 't', description: 'd', startMs, endMs: startMs + 1_200_000, guests: ['zochin@example.com'], kind: 'visit' }));
  g.calls.length = 0;
  return { g, meet: createMeet(deps), link: r.meet.link };
}
const failOf = async (p) => { try { await p; } catch (e) { return e instanceof GoogleError ? `${e.kind}:${e.status}:${e.reason}` : e.name; } return 'ok'; };

test('Meet нээлттэй болгох: код → уулзалт → OPEN; давтахад өөрчлөлтгүй; token зөвхөн толгойд', async () => {
  const e = await meetEnv();
  assert.deepEqual(await e.meet.open(e.link), { changed: true });
  const code = meetCode(e.link);
  assert.equal(e.g.spaces.get(code).accessType, 'OPEN');
  assert.deepEqual(e.g.calls.map((c) => c.method), ['GET', 'PATCH']);
  assert.equal(e.g.calls[0].url, `${MEET_SPACES_URL}/${code}`);
  assert.match(e.g.calls[1].url, /^https:\/\/meet\.googleapis\.com\/v2\/spaces\/[A-Za-z0-9_-]+\?updateMask=config\.accessType$/);
  assert.deepEqual(JSON.parse(e.g.calls[1].body), { config: { accessType: 'OPEN' } });
  for (const c of e.g.calls) assert.ok(c.headers.Authorization === 'Bearer ya29.t' && !c.url.includes('ya29'));
  assert.deepEqual(await e.meet.open(e.link), { changed: false });
  assert.deepEqual(e.g.calls.map((c) => c.method), ['GET', 'PATCH', 'GET']);
});

test('Meet нээлттэй болгох: зөвшөөрөлгүй, API идэвхгүй, уулзалт олдоогүй, өөрчлөгдөөгүй хариу → GoogleError (код); буруу холбоост хүсэлт явахгүй', async () => {
  const no = await meetEnv([SCOPES.calendar, SCOPES.gmail]);
  assert.equal(await failOf(no.meet.open(no.link)), 'http:403:ACCESS_TOKEN_SCOPE_INSUFFICIENT');
  const off = await meetEnv();
  off.g.opts.meetApi = false;
  assert.equal(await failOf(off.meet.open(off.link)), 'http:403:SERVICE_DISABLED');
  const e = await meetEnv();
  assert.equal(await failOf(e.meet.open('https://meet.google.com/zzz-zzzz-zzz')), 'http:404:NOT_FOUND');
  // Google «болсон» гэсэн боловч тохиргоо нь өөрчлөгдөөгүй (жишээ нь энэ төрлийн хаягт дэмждэггүй) → амжилттай гэж үзэхгүй
  e.g.failNext.push({ match: (u, i) => i.method === 'PATCH', status: 200, body: { name: 'spaces/x', config: { accessType: 'TRUSTED' } } });
  assert.equal(await failOf(e.meet.open(e.link)), 'bad_response:0:');
  e.g.failNext.push({ match: () => true, status: 200, body: { name: '../evil' } });
  assert.equal(await failOf(e.meet.open(e.link)), 'bad_response:0:');
  const n = e.g.calls.length;
  for (const link of ['', null, 'https://meet.google.com/', 'https://meet.google.com.evil.example/abc-defg-hij', 'http://meet.google.com/abc-defg-hij', 'https://meet.google.com/abc/../x']) assert.equal(await failOf(e.meet.open(link)), 'TypeError', String(link));
  assert.equal(e.g.calls.length, n);
});
