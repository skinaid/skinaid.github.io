// UB Beauty-ийн вэб сувгийн клиент (api/_lib/booking/ub-client.js) + хуурамч UB (_fake-ub.mjs)-ийн өөрийн шалгалт.
// Сүлжээгүй. Гол баталгаа: нууц түлхүүр зөвхөн толгойд; хариунаас үйлчлүүлэгчийн нэр/утас, нуусан үнэ, QR хаягдана.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createUbClient, idemKey, nextIdemKey, UbError } from '../../api/_lib/booking/ub-client.js';
import { createFakeUb, DOC, FAKE_UB_BASE, FAKE_UB_KEY, SVC } from './_fake-ub.mjs';

const T0 = Date.parse('2026-12-01T02:00:00Z'); // УБ 10:00, Мягмар
const PHONE = '99112233';

function setup(opt = {}) {
  let t = T0;
  const now = () => new Date(t);
  const fake = createFakeUb({ now, ...opt });
  const env = { UBBEAUTY_SECRET_KEY: FAKE_UB_KEY, UBBEAUTY_API_BASE: FAKE_UB_BASE, ...(opt.env ?? {}) };
  const ub = createUbClient({ env, fetchImpl: fake.fetchImpl, now });
  return { fake, ub, env, now, advance: (ms) => { t += ms; } };
}
const firstSlot = async (s, serviceId = SVC.exam, doctorId = DOC.bat) => {
  const days = await s.ub.availability({ serviceId, doctorId, from: '2026-12-02', to: '2026-12-02' });
  return days[0].slots[0];
};
const book = async (s, over = {}) => {
  const slot = over.slot ?? await firstSlot(s);
  const p = { flowId: 'abcdefghijklmnop', serviceId: SVC.exam, doctorId: DOC.bat, start: slot.start, phone: PHONE, ...over };
  return s.ub.createBooking({ key: over.key ?? idemKey(p), serviceId: p.serviceId, doctorId: p.doctorId, start: p.start, name: 'Бат Болд', phone: p.phone, note: 'Messenger AI туслахаар захиалсан' });
};
const code = async (fn) => {
  try {
    await fn();
  } catch (e) {
    assert.ok(e instanceof UbError, `UbError биш: ${e}`);
    return e;
  }
  return assert.fail('алдаа шидээгүй');
};

test('ub-client: түлхүүр ЗӨВХӨН X-Api-Key толгойд, Origin-гүй; тохируулаагүй бол дуудахгүй', async () => {
  const s = setup();
  await s.ub.clinic();
  await s.ub.services();
  await book(s);
  for (const c of s.fake.calls) {
    assert.equal(c.headers['x-api-key'], FAKE_UB_KEY);
    assert.ok(!('origin' in c.headers), 'Origin илгээхгүй');
    assert.ok(!c.path.includes(FAKE_UB_KEY) && !JSON.stringify(c.body ?? '').includes(FAKE_UB_KEY));
  }
  const post = s.fake.posts()[0];
  assert.match(post.headers['idempotency-key'], /^mb-[0-9a-f]{40}$/);
  assert.deepEqual(Object.keys(post.body).sort(), ['customer', 'doctor_id', 'marketing_opt_in', 'note', 'service_id', 'start']);
  assert.equal(post.body.marketing_opt_in, false);
  assert.ok(!('allow_duplicate' in post.body), 'allow_duplicate-ийг чат хэзээ ч илгээхгүй');

  const none = setup({ env: { UBBEAUTY_SECRET_KEY: 'pk_live_xyz' } });
  assert.equal(none.ub.configured(), false);
  assert.equal((await code(() => none.ub.clinic())).code, 'NOT_CONFIGURED');
  assert.equal(none.fake.calls.length, 0);
  assert.equal(s.ub.configured(), true);
});

test('ub-client: хариуг зөвшөөрсөн талбараар л — customer, QR, deeplink, нуусан үнэ, алдааны message ХАЯГДАНА', async () => {
  const s = setup();
  const created = await book(s);
  assert.equal(created.created, true);
  assert.equal(created.status, 'pending_payment');
  assert.deepEqual(Object.keys(created).sort(), ['created', 'date', 'doctorId', 'doctorName', 'id', 'label', 'payment', 'serviceName', 'start', 'status']);
  assert.deepEqual(Object.keys(created.payment).sort(), ['amount', 'holdUntil', 'status', 'url']);
  assert.ok(created.payment.holdUntil instanceof Date);
  assert.match(created.payment.url, /^https:\/\/s\.qpay\.mn\//);
  assert.equal(created.payment.amount, 20000);

  const got = await s.ub.getBooking(created.id);
  const checked = await s.ub.checkPayment(created.id);
  const services = await s.ub.services();
  const all = JSON.stringify([created, got, checked, services, await s.ub.doctors(), await s.ub.clinic()]);
  for (const bad of [PHONE, 'Бат Болд', 'customer', 'qr_', 'deeplink', 'khanbank', 'internal_price', 'price', '450000']) assert.ok(!all.includes(bad), `хариунд «${bad}» байна`);
  // Хуурамч UB үнэхээр буцаадаг (нууц түлхүүрт) — клиент хаясан
  const raw = await (await s.fake.fetchImpl(`${FAKE_UB_BASE}/bookings/${created.id}`, { headers: { 'X-Api-Key': FAKE_UB_KEY } })).json();
  assert.deepEqual(raw.booking.customer, { name: 'Бат Болд', phone: PHONE });
  assert.deepEqual(services[0], { id: SVC.exam, name: 'Арьсны үзлэг, оношлогоо', category: 'Арьсны оношлогоо, эмчийн үзлэг', duration: 30 });
  assert.equal(services.length, 3, 'нуусан үнэтэй үйлчилгээ ч жагсаалтад (үнэгүйгээр)');

  // Давхардлын алдааны мессеж нөгөө захиалгын огноо, цагийг агуулдаг — клиент зөвхөн кодыг авна
  const slot2 = (await s.ub.availability({ serviceId: SVC.exam, doctorId: DOC.bat, from: '2026-12-03', to: '2026-12-03' }))[0].slots[0];
  const e = await code(() => book(s, { slot: slot2, flowId: 'qqqqqqqqqqqqqqqq' }));
  assert.equal(e.code, 'DUPLICATE_BOOKING');
  assert.equal(e.message, 'DUPLICATE_BOOKING');
  assert.ok(!JSON.stringify({ ...e, m: e.message, s: e.stack }).includes('2026.12.02'));
});

test('ub-client: кэш (clinic / services / doctors) — хугацаандаа дахин дуудахгүй, алдааг кэшлэхгүй; сул цаг кэшгүй', async () => {
  const s = setup();
  await s.ub.clinic(); await s.ub.clinic(); await s.ub.services(); await s.ub.services(); await s.ub.doctors(); await s.ub.doctors(); await s.ub.doctors(SVC.exam); await s.ub.doctors(SVC.exam);
  assert.deepEqual(s.fake.calls.map((c) => c.path), ['/clinic', '/services', '/doctors', `/doctors?service_id=${SVC.exam}`]);
  s.advance(300_001);
  await s.ub.clinic();
  assert.equal(s.fake.calls.length, 5);
  await firstSlot(s); await firstSlot(s);
  assert.equal(s.fake.calls.filter((c) => c.path.startsWith('/availability')).length, 2);

  const f = setup();
  f.fake.failNext({ match: (m, p) => p === '/services', status: 500, body: { error: { code: 'INTERNAL', message: 'x' } } });
  assert.equal((await code(() => f.ub.services())).code, 'INTERNAL');
  assert.equal((await f.ub.services()).length, 3, 'алдааны дараа дахин дуудна');
  const c = await f.ub.clinic();
  assert.deepEqual(c, { mode: 'prepay', newStatus: 'pending_payment', horizonDays: 30, minNoticeMin: 60, showDoctorNames: true, prepayReady: true });
  assert.equal((await setup({ prepayReady: false }).ub.clinic()).prepayReady, false);
  assert.equal((await setup({ mode: 'request' }).ub.clinic()).prepayReady, true, 'урьдчилгаагүй горимд QPay шаардлагагүй');
});

test('ub-client: idemKey тогтмол, хэсэг бүрээс хамаарна, API-ийн хэлбэрт таарна; nextIdemKey гинж', () => {
  const p = { flowId: 'abcdefghijklmnop', serviceId: SVC.exam, doctorId: DOC.bat, start: '2026-12-02T02:00:00.000Z', phone: PHONE };
  const k = idemKey(p);
  assert.match(k, /^mb-[0-9a-f]{40}$/);
  assert.match(k, /^[A-Za-z0-9_-]{8,64}$/);
  assert.equal(idemKey({ ...p }), k);
  for (const [f, v] of [['flowId', 'zzzzzzzzzzzzzzzz'], ['serviceId', SVC.botox], ['doctorId', DOC.saraa], ['doctorId', null], ['start', '2026-12-02T02:30:00.000Z'], ['phone', '88112233']]) {
    assert.notEqual(idemKey({ ...p, [f]: v }), k, f);
  }
  assert.ok(!k.includes(PHONE));
  const k2 = nextIdemKey(k, 'bbbbbbbb-0000-4000-8000-000000000001');
  assert.match(k2, /^mb-[0-9a-f]{40}$/);
  assert.notEqual(k2, k);
  assert.equal(nextIdemKey(k, 'bbbbbbbb-0000-4000-8000-000000000001'), k2);
  assert.notEqual(nextIdemKey(k, 'bbbbbbbb-0000-4000-8000-000000000002'), k2);
});

test('ub-client: алдаа = UbError (код, статус, талбар, Retry-After); сүлжээ/хугацаа = NETWORK; JSON биш 502 = INTERNAL', async () => {
  const s = setup();
  const cases = [
    [400, { error: { code: 'VALIDATION', message: 'm', field: 'customer.phone' } }, {}, 'VALIDATION', 'customer.phone', null],
    [401, { error: { code: 'INVALID_KEY' } }, {}, 'INVALID_KEY', null, null],
    [403, { error: { code: 'CHANNEL_PAUSED' } }, {}, 'CHANNEL_PAUSED', null, null],
    [409, { error: { code: 'SLOT_TAKEN' } }, {}, 'SLOT_TAKEN', null, null],
    [422, { error: { code: 'DOCTOR_REQUIRED' } }, {}, 'DOCTOR_REQUIRED', null, null],
    [429, { error: { code: 'RATE_LIMITED' } }, { 'Retry-After': '3600' }, 'RATE_LIMITED', null, 3600],
    [429, { error: { code: 'PHONE_LIMIT' } }, {}, 'PHONE_LIMIT', null, null],
    [503, { error: { code: 'PAYMENT_UNAVAILABLE' } }, {}, 'PAYMENT_UNAVAILABLE', null, null],
    [500, { error: { code: 'lower case injected 99112233' } }, {}, 'INTERNAL', null, null],
    [418, { nope: true }, {}, 'UNKNOWN', null, null],
    [502, '<html>bad gateway</html>', {}, 'INTERNAL', null, null],
  ];
  for (const [status, body, headers, want, field, retry] of cases) {
    s.fake.failNext({ match: (m, p) => p === '/bookings', status, body, headers });
    const e = await code(() => book(s, { slot: { start: '2026-12-02T02:00:00.000Z', label: '10:00' } }));
    assert.deepEqual([e.code, e.status, e.field, e.retryAfter, e.message], [want, status, field, retry, want], `${status} ${want}`);
  }
  s.fake.failNext({ match: (m, p) => p === '/clinic', throw: new TypeError('fetch failed: socket 99112233') });
  const net = await code(() => s.ub.clinic());
  assert.deepEqual([net.code, net.status, net.message], ['NETWORK', 0, 'NETWORK']);
  s.fake.failNext({ match: (m, p) => p === '/services', status: 200, body: 'not json' });
  assert.equal((await code(() => s.ub.services())).code, 'INTERNAL');
  // Буруу оролт UB руу явахгүй
  const before = s.fake.calls.length;
  assert.equal((await code(() => s.ub.getBooking('../../etc'))).code, 'NOT_FOUND');
  assert.equal((await code(() => s.ub.createBooking({ key: 'short', serviceId: SVC.exam, start: 'x', name: 'a', phone: PHONE }))).code, 'VALIDATION');
  assert.equal((await code(() => s.ub.availability({ serviceId: SVC.exam, from: '2026/12/02' }))).code, 'VALIDATION');
  assert.equal(s.fake.calls.length, before);
});

test('ub-client: төлбөрийн холбоос зөвхөн https + хүлээгдэж буй үед; holdUntil Date; бусад горимд payment null', async () => {
  const s = setup();
  s.fake.failNext({ match: (m, p) => p === '/bookings', status: 201, body: { booking: { id: 'bbbbbbbb-0000-4000-8000-000000000009', status: 'pending_payment', start: 'x', date: '2026-12-02', label: '10:00', service: { name: 'S' }, doctor: null, created: true, payment: { status: 'pending', amount: 1000, hold_expires_at: 'bad', short_url: 'http://evil.test/q' } } } });
  const v = await book(s, { slot: { start: '2026-12-02T02:00:00.000Z', label: '10:00' } });
  assert.equal(v.payment.url, null);
  assert.equal(v.payment.holdUntil, null);
  assert.equal(v.doctorId, null);
  s.fake.failNext({ match: (m, p) => p === '/bookings', status: 201, body: { booking: { id: 'not-a-uuid', status: 'confirmed' } } });
  assert.equal((await code(() => book(s, { slot: { start: '2026-12-02T02:00:00.000Z', label: '10:00' } }))).code, 'INTERNAL');
  const r = setup({ mode: 'request' });
  const b = await book(r);
  assert.deepEqual([b.status, b.payment, b.created], ['pending_confirmation', null, true]);
  const a = setup({ mode: 'auto_confirm' });
  assert.equal((await book(a)).status, 'confirmed');
});

test('хуурамч UB: давталт (үхсэн захиалгыг ч буцаана), өөр утас = MISMATCH, hold дуусах, төлбөр, буцаан олголт', async () => {
  const s = setup();
  const slot = await firstSlot(s);
  const a = await book(s, { slot });
  const again = await book(s, { slot });
  assert.deepEqual([again.id, again.created, again.payment.status], [a.id, false, 'pending']);
  assert.equal((await code(() => book(s, { slot, key: idemKey({ flowId: 'abcdefghijklmnop', serviceId: SVC.exam, doctorId: DOC.bat, start: slot.start, phone: PHONE }), phone: '88112233' }))).code, 'IDEMPOTENCY_MISMATCH');
  // Хүлээгдэж буй: шалгалт → pending; төлсөн → paid/confirmed
  assert.equal((await s.ub.checkPayment(a.id)).payment.status, 'pending');
  s.fake.pay(a.id);
  const paid = await s.ub.checkPayment(a.id);
  assert.deepEqual([paid.status, paid.payment.status, paid.payment.url], ['confirmed', 'paid', null]);

  // Hold дууссан: давталт → pending_payment + expired (холбоосгүй); GET → cancelled; дараа нь давталт → cancelled
  const x = setup();
  const sx = await firstSlot(x);
  const b = await book(x, { slot: sx });
  x.advance(16 * 60_000);
  const dead = await book(x, { slot: sx });
  assert.deepEqual([dead.id, dead.created, dead.status, dead.payment.status, dead.payment.url], [b.id, false, 'pending_payment', 'expired', null]);
  const got = await x.ub.getBooking(b.id);
  assert.deepEqual([got.status, got.payment.status], ['cancelled', 'cancelled']);
  assert.equal((await book(x, { slot: sx })).status, 'cancelled');
  // Гинжин түлхүүрээр шинэ захиалга үүснэ (цаг чөлөөлөгдсөн)
  const k0 = idemKey({ flowId: 'abcdefghijklmnop', serviceId: SVC.exam, doctorId: DOC.bat, start: sx.start, phone: PHONE });
  const fresh = await book(x, { slot: sx, key: nextIdemKey(k0, b.id) });
  assert.deepEqual([fresh.created, fresh.status, fresh.id !== b.id], [true, 'pending_payment', true]);
  // Хожимдсон төлбөр
  x.fake.payLate(b.id);
  assert.equal((await x.ub.getBooking(b.id)).payment.status, 'refund_required');
});

test('хуурамч UB: цагийн таг давталтаас ӨМНӨ тоологдоно; утасны таг; авагдсан цаг; шалгалтын таг; тусгай алдаанууд', async () => {
  const s = setup();
  const slot = await firstSlot(s);
  await book(s, { slot });
  for (let i = 0; i < 19; i++) await book(s, { slot });
  const e = await code(() => book(s, { slot }));
  assert.deepEqual([e.code, e.retryAfter], ['RATE_LIMITED', 3600], 'давталт ч тагт тоологдоно (20/цаг)');
  s.advance(3600_001);
  assert.equal((await code(() => book(s, { slot: { start: 'x' }, flowId: 'cccccccccccccccc' }))).code, 'VALIDATION');

  const t = setup();
  const st = await firstSlot(t);
  await book(t, { slot: st });
  assert.equal((await code(() => book(t, { slot: st, phone: '88112233' }))).code, 'SLOT_TAKEN');
  assert.equal((await code(() => book(t, { slot: { start: '2026-12-01T01:00:00.000Z' }, phone: '88112233' }))).code, 'SLOT_PAST');
  assert.equal((await code(() => book(t, { slot: { start: '2026-12-01T02:30:00.000Z' }, phone: '88112233' }))).code, 'OUTSIDE_HORIZON', 'урьдчилан мэдэгдэх хугацаа');
  assert.equal((await code(() => book(t, { doctorId: null, phone: '88112233' }))).code, 'DOCTOR_REQUIRED');
  assert.equal((await code(() => t.ub.availability({ serviceId: SVC.exam, from: '2026-12-02' }))).code, 'DOCTOR_REQUIRED');
  assert.equal((await code(() => t.ub.availability({ serviceId: SVC.exam, doctorId: DOC.bat, from: '2027-03-01' }))).code, 'OUTSIDE_HORIZON');
  // Өөр үйлчилгээнүүдээр 3 идэвхтэй захиалга → 4 дэх нь PHONE_LIMIT
  const days = await t.ub.availability({ serviceId: SVC.botox, doctorId: DOC.saraa, from: '2026-12-02', to: '2026-12-03' });
  await book(t, { serviceId: SVC.botox, doctorId: DOC.saraa, slot: days[0].slots[0] });
  await book(t, { serviceId: SVC.laser, doctorId: DOC.saraa, slot: days[0].slots[1] });
  const four = await code(() => t.ub.createBooking({ key: 'mb-phone-limit-0001', serviceId: SVC.exam, doctorId: DOC.saraa, start: days[1].slots[0].start, name: 'Бат', phone: PHONE }));
  assert.equal(four.code, 'DUPLICATE_BOOKING', 'ижил үйлчилгээ → давхардал нь утасны тагаас түрүүлнэ');
  const svc4 = { id: 'aaaaaaaa-0000-4000-8000-000000000004', name: 'Дөрөв', category: '4. Бусад', duration_min: 30, price: 1000, hidden: false };
  t.fake.state.services = [...t.fake.state.services, svc4];
  assert.equal((await code(() => t.ub.createBooking({ key: 'mb-phone-limit-0002', serviceId: svc4.id, doctorId: DOC.saraa, start: days[1].slots[0].start, name: 'Бат', phone: PHONE }))).code, 'PHONE_LIMIT');

  const c = setup();
  const b = await book(c);
  for (let i = 0; i < 6; i++) await c.ub.checkPayment(b.id);
  const lim = await code(() => c.ub.checkPayment(b.id));
  assert.deepEqual([lim.code, lim.retryAfter], ['RATE_LIMITED', 60]);
  assert.equal((await c.ub.getBooking(b.id)).status, 'pending_payment', 'GET тагт орохгүй');
  c.fake.state.paused = true;
  assert.equal((await code(() => c.ub.getBooking(b.id))).code, 'CHANNEL_PAUSED');
  const np = setup({ prepayReady: false });
  assert.equal((await code(() => book(np, { slot: { start: '2026-12-02T02:00:00.000Z' } }))).code, 'PAYMENT_UNAVAILABLE');
  // Эмчийн нэр нуусан суваг
  const hid = setup({ showDoctorNames: false });
  assert.deepEqual((await hid.ub.doctors()).map((d) => d.name), [null, null, null]);
  assert.equal((await hid.ub.clinic()).showDoctorNames, false);
});
