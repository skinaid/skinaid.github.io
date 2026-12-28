// Admin «Захиалга» — онлайн (UB Beauty) захиалгын АМЬД төлөв: POST /api/admin-bookings (api/_lib/admin-bookings-api.js) +
// UB Beauty-ээс нэг захиалга уншигч (api/_lib/ub-booking-reader.js). Хамгаалалтын дараалал (Origin → JSON → Firebase ID
// token → хэмжээ → ids), зөвшөөрсөн талбар л буцах, алдааны тогтмол код, нэр/утас/дугаар/token логлогдохгүй.
// UB Beauty = хуурамч (_fake-ub.mjs), token = тест RSA түлхүүр. Сүлжээгүй. Бүх нэр, утас ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { ADMIN_EMAILS, createTokenVerifier } from '../../api/_lib/admin-auth.js';
import { ADMIN_ORIGIN } from '../../api/_lib/admin-api.js';
import {
  ADMIN_BOOKINGS_CONCURRENCY, ADMIN_BOOKINGS_MAX_BODY, ADMIN_BOOKINGS_MAX_IDS, ADMIN_BOOKINGS_ORIGIN, cleanIds, createAdminBookingsHandler,
} from '../../api/_lib/admin-bookings-api.js';
import { createUbBookingReader, UB_READ_TIMEOUT_MS } from '../../api/_lib/ub-booking-reader.js';
import { createFakeUb, DOC, FAKE_UB_BASE, FAKE_UB_KEY, SVC } from './_fake-ub.mjs';

// ── Тест түлхүүр, token (messenger-admin-api.test.mjs-тэй ижил арга) ──────────

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = publicKey.export({ type: 'spki', format: 'pem' });
const T0 = Date.parse('2026-12-01T02:00:00Z'); // УБ 10:00, Мягмар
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

const NAME = 'Туршилт Үйлчлүүлэгч';
const PHONE = '88000001';
const MISSING = 'eeeeeeee-0000-4000-8000-000000000404';

function setup(opt = {}) {
  let t = T0;
  const now = () => new Date(t);
  const fake = createFakeUb({ now, ...opt.ub });
  const env = { UBBEAUTY_SECRET_KEY: FAKE_UB_KEY, UBBEAUTY_API_BASE: FAKE_UB_BASE, ...(opt.env ?? {}) };
  const logs = [];
  const reader = opt.reader ?? createUbBookingReader({ env, fetchImpl: opt.fetchImpl ?? fake.fetchImpl });
  const handler = createAdminBookingsHandler({
    reader,
    verifyIdToken: createTokenVerifier({ fetchImpl: certs({ fail: opt.certsFail }), now }),
    log: (m) => logs.push(m),
  });
  /** Хуурамч UB-д захиалга үүсгэнэ (сайтын маягтын адил POST) → дугаар. Дуудлагын бүртгэлийг цэвэрлэнэ. */
  const seed = async ({ label = '10:00', name = NAME, phone = PHONE, service = SVC.exam, doctor = DOC.bat, n = fake.bookings.size + 1 } = {}) => {
    const res = await fake.fetchImpl(`${FAKE_UB_BASE}/bookings`, {
      method: 'POST',
      headers: { 'X-Api-Key': FAKE_UB_KEY, 'Content-Type': 'application/json', 'Idempotency-Key': `seed-key-${String(n).padStart(4, '0')}` },
      body: JSON.stringify({ service_id: service, doctor_id: doctor, start: new Date(Date.parse(`2026-12-02T${label}:00+08:00`)).toISOString(), customer: { name, phone }, note: 'зохиомол тэмдэглэл', marketing_opt_in: false }),
    });
    const j = await res.json();
    assert.equal(res.status, 201, JSON.stringify(j));
    fake.calls.length = 0;
    return j.booking.id;
  };
  const call = async (ids, over = {}) => {
    const body = over.raw ?? JSON.stringify(over.body ?? { ids });
    const headers = {
      Origin: ADMIN_ORIGIN, 'Content-Type': 'application/json', Authorization: `Bearer ${over.token ?? jwt({}, { at: t })}`, ...(over.headers ?? {}),
    };
    for (const k of Object.keys(headers)) if (headers[k] === null) delete headers[k];
    const res = await handler(new Request('https://www.skinaid.mn/api/admin-bookings', { method: 'POST', headers, body }));
    const text = await res.text();
    return { res, status: res.status, text, json: JSON.parse(text) };
  };
  return { fake, env, logs, handler, seed, call, now, advance: (ms) => { t += ms; } };
}

// ── Хамгаалалт ───────────────────────────────────────────────────────────

test('хамгаалалт: Origin → Content-Type → token → хэмжээ → JSON → ids → түлхүүр; татгалзсан үед UB Beauty руу НЭГ Ч дуудлага явахгүй', async () => {
  assert.equal(ADMIN_BOOKINGS_ORIGIN, ADMIN_ORIGIN, 'admin-api.js-тэй ижил origin');
  const s = setup();
  const id = await s.seed();
  const big = JSON.stringify({ ids: [id], pad: 'x'.repeat(ADMIN_BOOKINGS_MAX_BODY) });
  const cases = [
    ['өөр origin', { headers: { Origin: 'https://evil.example' } }, 403, 'origin'],
    ['origin-гүй', { headers: { Origin: null } }, 403, 'origin'],
    ['vercel preview origin', { headers: { Origin: 'https://skinaid-preview.vercel.app' } }, 403, 'origin'],
    ['form content-type', { headers: { 'Content-Type': 'text/plain' } }, 415, 'content_type'],
    ['token-гүй', { headers: { Authorization: null } }, 401, 'unauthorized'],
    ['Bearer биш', { headers: { Authorization: 'Basic abc' } }, 401, 'unauthorized'],
    ['хог token', { token: 'aaa.bbb.ccc' }, 401, 'unauthorized'],
    ['өөр түлхүүрээр гарын үсэг', { token: jwt({}, { key: other.privateKey }) }, 401, 'unauthorized'],
    ['хугацаа дууссан', { token: jwt({}, { at: T0 - 2 * 3600_000 }) }, 401, 'unauthorized'],
    ['өөр төсөл', { token: jwt({ aud: 'other-project' }) }, 401, 'unauthorized'],
    ['admin биш и-мэйл', { token: jwt({ email: 'someone@example.com' }) }, 403, 'forbidden'],
    ['баталгаажаагүй и-мэйл', { token: jwt({ email_verified: false }) }, 403, 'forbidden'],
    ['нууц үгээр нэвтэрсэн', { token: jwt({ firebase: { sign_in_provider: 'password' } }) }, 403, 'forbidden'],
    ['том бие (content-length)', { raw: big }, 413, 'too_large'],
    ['буруу JSON', { raw: '{ids:' }, 400, 'bad_json'],
    ['массив бие', { raw: '[]' }, 400, 'bad_json'],
    ['null бие', { raw: 'null' }, 400, 'bad_json'],
    ['ids алга', { body: {} }, 400, 'bad_ids'],
    ['ids хоосон', { body: { ids: [] } }, 400, 'bad_ids'],
    ['ids мөр', { body: { ids: id } }, 400, 'bad_ids'],
    ['UUID биш', { body: { ids: [id, 'ub_' + id] } }, 400, 'bad_ids'],
    ['замтай', { body: { ids: [`${id}/payment/check`] } }, 400, 'bad_ids'],
    ['тоо', { body: { ids: [12345] } }, 400, 'bad_ids'],
    ['хэт олон', { body: { ids: Array.from({ length: ADMIN_BOOKINGS_MAX_IDS + 1 }, (_, i) => `aaaaaaaa-0000-4000-8000-${String(i).padStart(12, '0')}`) } }, 400, 'bad_ids'],
  ];
  for (const [name, over, status, error] of cases) {
    const r = await s.call([id], over);
    assert.equal(r.status, status, name);
    assert.deepEqual(r.json, { ok: false, error }, name);
    assert.equal(r.res.headers.get('cache-control'), 'no-store', name);
    assert.equal(s.fake.calls.length, 0, `${name}: UB Beauty руу дуудлага явсан`);
  }
  // Лог: зөвхөн тогтмол мессеж + шалтгааны код (token, и-мэйл, дугаар орохгүй)
  assert.ok(s.logs.length >= 9);
  for (const m of s.logs) assert.match(m, /^\[bookings\] admin: нэвтрэлт татгалзсан \([a-z_]+\)$/);

  // Google-ийн түлхүүр татагдаагүй → 503 (нэвтрэлтийг «буруу» гэж үзэхгүй), лог хоосон
  const down = setup({ certsFail: true });
  const r = await down.call([id]);
  assert.equal(r.status, 503);
  assert.deepEqual(r.json, { ok: false, error: 'auth_unavailable' });
  assert.deepEqual(down.logs, []);

  // Нууц түлхүүр Vercel-д алга / буруу хэлбэртэй (нийтийн түлхүүр) → 503, дуудлага явахгүй
  for (const env of [{ UBBEAUTY_SECRET_KEY: '' }, { UBBEAUTY_SECRET_KEY: `pk_live_${'B'.repeat(43)}` }]) {
    const none = setup({ env });
    const x = await none.call([id]);
    assert.equal(x.status, 503);
    assert.deepEqual(x.json, { ok: false, error: 'not_configured' });
    assert.equal(none.fake.calls.length, 0);
  }
});

test('cleanIds: 1–25 UUID → давхардалгүй, жижиг үсгээр; өөр бүхэн null', () => {
  const a = 'AAAAAAAA-0000-4000-8000-000000000001';
  assert.deepEqual(cleanIds([a, a.toLowerCase(), 'bbbbbbbb-0000-4000-8000-000000000002']), [a.toLowerCase(), 'bbbbbbbb-0000-4000-8000-000000000002']);
  for (const bad of [undefined, null, '', a, {}, [], [a, ''], [a, null], [` ${a}`], [a.slice(0, 35)], Array(ADMIN_BOOKINGS_MAX_IDS + 1).fill(a)]) {
    assert.equal(cleanIds(bad), null, JSON.stringify(bad));
  }
  assert.equal(cleanIds(Array(ADMIN_BOOKINGS_MAX_IDS).fill(a)).length, 1);
});

// ── Амьд төлөв ───────────────────────────────────────────────────────────

test('олдсон захиалга: төлөв, төлбөр, цаг, үйлчилгээ, мэргэжилтэн, нэр, утас — ЗӨВХӨН эдгээр; QR, банкны холбоос, үнэ, түлхүүр буцахгүй', async () => {
  const s = setup();
  const id = await s.seed();
  const r = await s.call([id]);
  assert.equal(r.status, 200);
  assert.equal(r.res.headers.get('cache-control'), 'no-store');
  assert.equal(r.res.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(r.json, {
    ok: true,
    bookings: {
      [id]: {
        found: true, status: 'pending_payment', date: '2026-12-02', time: '10:00', service: 'Арьсны үзлэг, оношлогоо', doctor: 'Б.Бат',
        payStatus: 'pending', amount: 20000, name: NAME, phone: PHONE,
      },
    },
  });
  // Хуурамч UB энэ мөчид QR, deeplink, богино холбоос, үйлчилгээний үнэ, тэмдэглэлийг буцаасан — хариунд нэг нь ч алга
  for (const leak of ['qr', 'fakeqrtext', 'iVBOR', 'qpay.mn', 'khanbank', 'deeplink', 'short_url', 'hold_expires', '50000', 'тэмдэглэл', 'sms_sent', 'duration', FAKE_UB_KEY, 'sk_live']) {
    assert.ok(!r.text.includes(leak), `хариунд орсон: ${leak}`);
  }
  // UB Beauty руу: ганц GET, түлхүүр зөвхөн толгойд, Origin / бие / Idempotency-гүй
  assert.equal(s.fake.calls.length, 1);
  const c = s.fake.calls[0];
  assert.equal(c.method, 'GET');
  assert.equal(c.path, `/bookings/${id}`);
  assert.equal(c.headers['x-api-key'], FAKE_UB_KEY);
  assert.ok(!('origin' in c.headers) && !('idempotency-key' in c.headers) && !('authorization' in c.headers));
  assert.equal(c.body, null);
  assert.deepEqual(s.logs, [], 'амжилттай уншилт юу ч логлохгүй');
});

test('төлөвийн өөрчлөлт бүр тухайн мөчид уншигдана: төлсөн, хугацаа дууссан, ресепшн батлаагүй, цуцлагдсан (төлсөн / буцаан олгох)', async () => {
  const s = setup();
  const paid = await s.seed({ label: '10:00' });
  const expired = await s.seed({ label: '10:30', phone: '88000002' });
  const kept = await s.seed({ label: '14:00', phone: '88000003' });
  const late = await s.seed({ label: '14:30', phone: '88000004' });
  s.fake.pay(paid);
  s.fake.cancelPaid(kept);
  s.advance(16 * 60_000); // hold (15 мин) дууссан
  s.fake.payLate(late);
  const r = await s.call([paid, expired, kept, late]);
  const pick = (id) => [r.json.bookings[id].status, r.json.bookings[id].payStatus];
  assert.deepEqual(pick(paid), ['confirmed', 'paid']);
  assert.deepEqual(pick(expired), ['cancelled', 'cancelled']);
  assert.deepEqual(pick(kept), ['cancelled', 'paid']);
  assert.deepEqual(pick(late), ['cancelled', 'refund_required']);
  assert.equal(s.fake.calls.length, 4);
  assert.ok(s.fake.calls.every((c) => c.method === 'GET'), 'төлбөр шалгах (POST …/payment/check) дуудлага байхгүй');

  // Урьдчилгаагүй горим: ресепшн баталгаажуулах хүсэлт — төлбөрийн мэдээлэлгүй
  const q = setup({ ub: { mode: 'request' } });
  const id = await q.seed();
  const b = (await q.call([id])).json.bookings[id];
  assert.deepEqual([b.status, b.payStatus, b.amount], ['pending_confirmation', null, null]);
  // Мэргэжилтний нэр нуусан тохиргоо → хоосон мөр
  const h = setup({ ub: { showDoctorNames: false } });
  const hid = await h.seed();
  assert.equal((await h.call([hid])).json.bookings[hid].doctor, '');
});

test('олдоогүй / өөр сувгийн дугаар → found:false; том үсэг, давхардсан дугаар → нэг уншилт, жижиг үсгээр түлхүүрлэнэ', async () => {
  const s = setup();
  const id = await s.seed();
  const r = await s.call([id.toUpperCase(), MISSING, id]);
  assert.deepEqual(Object.keys(r.json.bookings).sort(), [id, MISSING].sort());
  assert.equal(r.json.bookings[id].found, true);
  assert.deepEqual(r.json.bookings[MISSING], { found: false });
  assert.deepEqual(s.fake.calls.map((c) => c.path).sort(), [`/bookings/${id}`, `/bookings/${MISSING}`].sort());
  // Уншигч шууд: буруу хэлбэрийн дугаарт сүлжээ рүү гарахгүй
  const reader = createUbBookingReader({ env: s.env, fetchImpl: s.fake.fetchImpl });
  s.fake.calls.length = 0;
  for (const bad of ['', 'x', id.toUpperCase(), `${id}/payment/check`, `../${id}`, null, 42]) assert.deepEqual(await reader.read(bad), { found: false });
  assert.equal(s.fake.calls.length, 0);
});

test('UB Beauty уншигдаагүй → мөр бүрд тогтмол шалтгаан (network / key / paused / rate / ub); UB-ийн алдааны текст дамжихгүй; бусад мөр хэвийн', async () => {
  const s = setup();
  const a = await s.seed({ label: '10:00' });
  const b = await s.seed({ label: '10:30', phone: '88000002' });
  const only = (id) => (method, path) => method === 'GET' && path === `/bookings/${id}`;

  s.fake.failNext({ match: only(a), throw: new TypeError('fetch failed') });
  let r = await s.call([a, b]);
  assert.deepEqual(r.json.bookings[a], { error: 'network' });
  assert.equal(r.json.bookings[b].found, true, 'нэг мөрийн алдаа бусдыг унагахгүй');
  assert.equal(r.status, 200);

  const cases = [
    [{ status: 500, body: { error: { code: 'INTERNAL', message: 'нууц дотоод алдаа' } } }, 'ub'],
    [{ status: 429, body: { error: { code: 'RATE_LIMITED', message: 'x' } } }, 'rate'],
    [{ status: 403, body: { error: { code: 'CLINIC_UNAVAILABLE', message: 'x' } } }, 'paused'],
    [{ status: 502, body: '<html>Bad gateway</html>' }, 'ub'],
    [{ status: 200, body: 'ok' }, 'ub'],
    [{ status: 200, body: { booking: null } }, 'ub'],
    // Өөр захиалгын мэдээлэл буцсан (дугаар таарахгүй) → харуулахгүй
    [{ status: 200, body: { booking: { id: MISSING, status: 'confirmed', customer: { name: 'Өөр Хүн', phone: '88009999' } } } }, 'ub'],
  ];
  for (const [fail, error] of cases) {
    s.fake.failNext({ match: only(a), ...fail });
    r = await s.call([a]);
    assert.deepEqual(r.json.bookings[a], { error }, JSON.stringify(fail));
    assert.ok(!/нууц дотоод|Bad gateway|Өөр Хүн|88009999/.test(r.text));
  }

  // Вэб суваг түр зогссон
  s.fake.state.paused = true;
  assert.deepEqual((await s.call([a])).json.bookings[a], { error: 'paused' });
  s.fake.state.paused = false;
  // Vercel-ийн түлхүүр UB Beauty-д хүчингүй болсон (дахин үүсгэсэн)
  const stale = setup({ ub: { key: `sk_live_${'C'.repeat(43)}` } });
  assert.deepEqual((await stale.call([a])).json.bookings[a], { error: 'key' });
  // Уншигч өөрөө алдаа шидсэн ч (гэнэтийн алдаа) шалтгааныг гаргахгүй
  const boom = setup({ reader: { configured: () => true, read: async (id) => { throw new Error(`${NAME} ${PHONE} ${id}`); } } });
  const x = await boom.call([a]);
  assert.deepEqual(x.json.bookings[a], { error: 'ub' });
  assert.ok(!x.text.includes(PHONE));
  for (const env of [s, stale, boom]) assert.deepEqual(env.logs, [], 'алдаа ч логлогдохгүй');
});

test('уншигч: хариуны талбар бүрийг шүүнэ — үл мэдэгдэх төлөв, буруу огноо/цаг, урт / олон мөрт нэр, утсан дахь тэмдэгт', async () => {
  const id = 'abababab-0000-4000-8000-000000000001';
  const read = async (booking) => createUbBookingReader({
    env: { UBBEAUTY_SECRET_KEY: FAKE_UB_KEY, UBBEAUTY_API_BASE: FAKE_UB_BASE },
    fetchImpl: async () => new Response(JSON.stringify({ booking: { id, ...booking } }), { status: 200 }),
  }).read(id);

  const odd = await read({
    status: 'rescheduled', date: '2026/12/02', label: 'өглөө', service: 'Арьсны үзлэг', doctor: 'Туршилт Эмч',
    payment: { status: 'weird', amount: '20000', qr_text: 'QR' },
    customer: { name: `  Туршилт\n\tҮйлчлүүлэгч ${'я'.repeat(300)}`, phone: '+976 8800-0001<script>alert(1)</script>' },
  });
  assert.equal(odd.found, true);
  assert.equal(odd.status, 'unknown');
  assert.equal(odd.date, '');
  assert.equal(odd.time, '');
  assert.equal(odd.service, '', 'үйлчилгээ объект биш бол хоосон');
  assert.equal(odd.doctor, '');
  assert.equal(odd.payStatus, null);
  assert.equal(odd.amount, null);
  assert.equal(odd.name.length, 100);
  assert.ok(odd.name.startsWith('Туршилт Үйлчлүүлэгч я') && !/[\n\t]/.test(odd.name));
  assert.equal(odd.phone, '+976 8800-0001');
  assert.deepEqual(Object.keys(odd).sort(), ['amount', 'date', 'doctor', 'found', 'name', 'payStatus', 'phone', 'service', 'status', 'time']);

  // Нэр, утасгүй (хуучин / нийтийн түлхүүрийн хариу) → хоосон мөр; сөрөг дүн → null
  const bare = await read({ status: 'confirmed', date: '2026-12-02', label: '10:00', service: { name: 'Арьсны үзлэг' }, doctor: null, payment: { status: 'paid', amount: -5 } });
  assert.deepEqual(bare, { found: true, status: 'confirmed', date: '2026-12-02', time: '10:00', service: 'Арьсны үзлэг', doctor: '', payStatus: 'paid', amount: null, name: '', phone: '' });
  // Хэлбэр биш (HTML, тоо) талбарууд
  const junk = await read({ status: 5, date: null, label: 1000, service: 'x', doctor: [], payment: 'paid', customer: 'Нэр 88000001' });
  assert.deepEqual(junk, { found: true, status: 'unknown', date: '', time: '', service: '', doctor: '', payStatus: null, amount: null, name: '', phone: '' });
});

test('зэрэг уншилт ≤ 5; 25 дугаар бүгд уншигдана; хугацааны хязгаар функцийн maxDuration-д багтана', async () => {
  let live = 0;
  let peak = 0;
  const seen = [];
  const reader = {
    configured: () => true,
    read: async (id) => {
      live++;
      peak = Math.max(peak, live);
      await new Promise((r) => setTimeout(r, 2));
      seen.push(id);
      live--;
      return { found: false };
    },
  };
  const s = setup({ reader });
  const ids = Array.from({ length: ADMIN_BOOKINGS_MAX_IDS }, (_, i) => `cccccccc-0000-4000-8000-${String(i).padStart(12, '0')}`);
  const r = await s.call(ids);
  assert.equal(r.status, 200);
  assert.equal(Object.keys(r.json.bookings).length, ADMIN_BOOKINGS_MAX_IDS);
  assert.deepEqual([...seen].sort(), ids);
  assert.equal(peak, ADMIN_BOOKINGS_CONCURRENCY);
  // Хамгийн муу тохиолдол: 25 дугаар / 5 зэрэг × нэг уншилтын дээд хугацаа < maxDuration (vercel.json: 30 с)
  assert.ok(Math.ceil(ADMIN_BOOKINGS_MAX_IDS / ADMIN_BOOKINGS_CONCURRENCY) * UB_READ_TIMEOUT_MS < 30_000);
});

test('entry (api/admin-bookings.js): GET → 405; POST хамгаалалттай (origin-гүй → 403) — импорт нь сүлжээ, env шаардахгүй', async () => {
  const entry = await import('../../api/admin-bookings.js');
  assert.deepEqual(Object.keys(entry).sort(), ['GET', 'POST']);
  const g = entry.GET();
  assert.equal(g.status, 405);
  assert.equal(g.headers.get('allow'), 'POST');
  const p = await entry.POST(new Request('https://www.skinaid.mn/api/admin-bookings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }));
  assert.equal(p.status, 403);
  assert.deepEqual(await p.json(), { ok: false, error: 'origin' });
});

test('өдрийн ирц (`day`): нэвтрэлт шаардана, огноо шалгана, зөвхөн тоо буцаана; endpoint алга / буруу хэлбэр = тогтмол код', async () => {
  const zero = { waiting: 0, scheduled: 0, checked_in: 0, in_progress: 0, completed: 0, no_show: 0, cancelled: 0, unpaid: 0 };
  let reply = () => Response.json({ date: '2026-12-28', web: { ...zero, completed: 5, name: 'Нэр' }, other: { ...zero, no_show: 6 }, extra: 1 });
  const urls = [];
  const s = setup({ fetchImpl: async (url, init) => { urls.push([String(url), init.method]); return reply(); } });
  const ask = (day, over = {}) => s.call([], { ...over, body: { day } });
  const r = await ask('2026-12-28');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { ok: true, day: '2026-12-28', stats: { web: { ...zero, completed: 5 }, other: { ...zero, no_show: 6 } } });
  assert.deepEqual(urls, [[`${FAKE_UB_BASE}/attendance?date=2026-12-28`, 'GET']]);
  for (const bad of ['2026-02-30', '2026-12-28&x=1', '', 5, null]) assert.deepEqual((await ask(bad)).json, { ok: false, error: 'bad_day' });
  assert.equal((await ask('2026-12-28', { headers: { Authorization: null } })).status, 401);
  assert.equal(urls.length, 1, 'буруу хүсэлт UB Beauty руу явсан');
  reply = () => new Response('<html>', { status: 404 });
  assert.deepEqual((await ask('2026-12-28')).json.stats, { error: 'not_supported' });
  reply = () => Response.json({ date: '2026-12-28', web: zero });
  assert.deepEqual((await ask('2026-12-28')).json.stats, { error: 'ub' });
  reply = () => Response.json({ error: { code: 'RATE_LIMITED' } }, { status: 429 });
  assert.deepEqual((await ask('2026-12-28')).json.stats, { error: 'rate' });
});

test('сарын ирц (`month`): нэг хүсэлт, өдөр бүрийн тоо; буруу сар, хэлбэр = код; нэвтрэлтгүй бол UB руу явахгүй', async () => {
  const zero = { waiting: 0, scheduled: 0, checked_in: 0, in_progress: 0, completed: 0, no_show: 0, cancelled: 0, unpaid: 0 };
  const good = { month: '2026-12', web: { ...zero, completed: 2 }, other: zero, days: [{ date: '2026-12-01', web: { ...zero, completed: 2, phone: 'x' }, other: zero }] };
  let body = good;
  const urls = [];
  const s = setup({ fetchImpl: async (url) => { urls.push(String(url)); return Response.json(body); } });
  const ask = (month, over = {}) => s.call([], { ...over, body: { month } });
  assert.deepEqual((await ask('2026-12')).json, { ok: true, month: '2026-12', stats: { web: { ...zero, completed: 2 }, other: zero, days: { '2026-12-01': { web: { ...zero, completed: 2 }, other: zero } } } });
  assert.deepEqual(urls, [`${FAKE_UB_BASE}/attendance?month=2026-12`]);
  for (const bad of ['2026-13', '2026-1', '2026-12-01', '', null, 12]) assert.deepEqual((await ask(bad)).json, { ok: false, error: 'bad_month' });
  assert.equal((await ask('2026-12', { headers: { Authorization: null } })).status, 401);
  assert.equal(urls.length, 1);
  for (const broken of [{ ...good, month: '2026-11' }, { ...good, days: [{ date: '2026-11-01', web: zero, other: zero }] }, { ...good, days: null }]) {
    body = broken;
    assert.deepEqual((await ask('2026-12')).json.stats, { error: 'ub' });
  }
});
