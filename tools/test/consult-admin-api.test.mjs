// Admin «Онлайн үзлэг» — POST /api/consult-admin (api/_lib/consult/admin-api.js): хамгаалалтын дараалал (Origin → JSON →
// Firebase ID token → хэмжээ → JSON → үйлдэл), token шалгахаас ӨМНӨ биеийг уншихгүй, Google-ийн холболтын төлөв / эхлүүлэх /
// салгах, туршилтын урилга (хаяг бүрд нэг загвартай захидал: цагийн хязгаар, илгээхээс ӨМНӨ бүртгэх, хүлээн авагчийн хаягийг ХАДГАЛАХГҮЙ),
// захидлын загвар харуулах, зөвхөн өөрийн туршилтын тэмдэглэлийг шалгах / цуцлах, алдааны тогтмол код, лог-д хаяг / token / холбоос орохгүй.
// Google = хуурамч (_fake-google.mjs), Firestore = хуурамч REST, token = тест RSA түлхүүр. Сүлжээгүй. Бүх нэр, хаяг ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generateKeyPairSync, sign } from 'node:crypto';
import { ADMIN_EMAILS, createTokenVerifier } from '../../api/_lib/admin-auth.js';
import { ADMIN_ORIGIN } from '../../api/_lib/admin-api.js';
import { createFirestore, encodeFields } from '../../api/_lib/firestore.js';
import {
  CHECK_GRACE_MS, cleanGuests, CONSULT_ADMIN_MAX_BODY, CONSULT_ADMIN_ORIGIN, createConsultAdminHandler, KEEP_TESTS, MAX_TEST_GUESTS, MAX_TESTS_PER_HOUR, readTests, refusedByGoogle,
  SAMPLE, SAMPLE_MEET, sampleSlot, TESTS_DOC, testSlot,
} from '../../api/_lib/consult/admin-api.js';
import { GoogleError } from '../../api/_lib/consult/google-http.js';
import { buildConsultEvent, CALENDAR_EVENTS_URL, createCalendar } from '../../api/_lib/consult/calendar.js';
import { createGoogleConnection, GOOGLE_TOKEN_URL, OAUTH_DOC, PENDING_DOC } from '../../api/_lib/consult/google-oauth.js';
import { inviteMail } from '../../api/_lib/consult/invite-mail.js';
import { createMailer, GMAIL_SEND_URL } from '../../api/_lib/consult/mailer.js';
import { noticeMail } from '../../api/_lib/consult/notice-mail.js';
import { FAULT_MS, readSettings, SWEEP_DEAD_MS } from '../../api/_lib/consult/settings.js';
import { signinMail } from '../../api/_lib/consult/signin-mail.js';
import { CONSULT_SENDER_EMAIL, CONSULT_SENDER_NAME, inviteDescription, inviteTitle } from '../../api/_lib/consult/texts.js';
import { DOCTOR_PAGE, FORM_PAGE } from '../../api/_lib/consult/tokens.js';
import { createFakeFirestore } from './_fake-firestore.mjs';
import { createFakeGoogle, FAKE_CLIENT_ID, FAKE_CLIENT_SECRET } from './_fake-google.mjs';

// ── Тест түлхүүр, token (admin-video-api.test.mjs-тэй ижил арга) ────────────────

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = publicKey.export({ type: 'spki', format: 'pem' });
const T0 = Date.parse('2026-12-26T02:10:00Z'); // УБ 10:10
const HOUR = 3_600_000;
const SENDER = CONSULT_SENDER_EMAIL;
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

function env({ configured = true, certsFail = false, defaultId = false, forms = false } = {}) {
  const clock = { t: T0 };
  const now = () => clock.t;
  const ffs = createFakeFirestore();
  const fs = createFirestore({ projectId: 'skinaid-mn', getAccessToken: async () => 'fake-firestore-token', fetchImpl: ffs.fetchImpl });
  const g = createFakeGoogle({ now });
  const hooks = { beforeGoogle: null };
  const gFetch = async (url, init) => { if (hooks.beforeGoogle) await hooks.beforeGoogle(String(url), init); return g.fetchImpl(url, init); };
  const config = configured ? { clientId: FAKE_CLIENT_ID, clientSecret: FAKE_CLIENT_SECRET, tokenKey: 'k'.repeat(40) } : { clientId: '', clientSecret: '', tokenKey: '' };
  const google = createGoogleConnection({ fs, config, fetchImpl: gFetch, now });
  const calendar = createCalendar({ getAccessToken: google.getAccessToken, fetchImpl: gFetch, sleep: async () => {} });
  const mailer = createMailer({ getAccessToken: google.getAccessToken, fetchImpl: gFetch, fromName: CONSULT_SENDER_NAME, fromEmail: google.sender });
  const logs = [];
  let n = 0;
  const saved = readSettings(null);
  const sweep = { at: clock.t };
  const handler = createConsultAdminHandler({
    google, calendar, mailer, fs, now, log: (m) => logs.push(m), settings: async () => saved, formsReady: () => forms, sweepInfo: async () => sweep,
    status: () => ({ clientId: configured, clientSecret: configured, tokenKey: configured, serverAuth: true }),
    verifyIdToken: createTokenVerifier({ fetchImpl: certs({ fail: certsFail }), now }),
    ...(defaultId ? {} : { newId: () => `t${(++n).toString(16).padStart(30, '0')}` }),
  });
  const e = { clock, now, ffs, fs, g, google, calendar, mailer, logs, handler, hooks, saved, sweep };
  e.post = (body, o) => post(e, body, o);
  return e;
}
async function post(e, body, { token = jwt({}, { at: e.clock.t }), origin = ADMIN_ORIGIN, contentType = 'application/json', raw, headers = {} } = {}) {
  const h = { ...headers };
  if (origin !== null) h.Origin = origin;
  if (contentType !== null) h['Content-Type'] = contentType;
  if (token !== null) h.Authorization = `Bearer ${token}`;
  const res = await e.handler(new Request('https://www.skinaid.mn/api/consult-admin', { method: 'POST', headers: h, body: raw ?? JSON.stringify(body) }));
  return { status: res.status, headers: res.headers, json: await res.json() };
}
/** Илгээх хаягаар холбоно (эхлүүлэх → Google «зөвшөөрөв» → буцаж ирэх) */
async function connect(e, grant = {}) {
  const s = await e.google.start({ by: ADMIN_EMAILS[0] });
  await e.google.finish({ state: new URL(s.url).searchParams.get('state'), code: e.g.issueCode({ email: SENDER, ...grant }), cookie: s.cookie });
  e.g.calls.length = 0;
}
const id = (n) => `t${n.toString(16).padStart(30, '0')}`;
/** Манай кодыг ТОЙРЧ хуурамч Google-ийн календарьт тэмдэглэл үүсгэнэ («хариу нь алдагдсан илгээлт», «календарийн өөр тэмдэглэл») */
async function rawEvent(e, eventId, { guests = ['a@b.mn'], query = 'conferenceDataVersion=1&sendUpdates=none' } = {}) {
  const token = await e.google.getAccessToken();
  const body = buildConsultEvent({ id: eventId, requestId: eventId, title: 'x', description: 'y', guests, ...testSlot(e.clock.t) });
  const res = await e.g.fetchImpl(`${CALENDAR_EVENTS_URL}?${query}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal(res.status, 200);
}
const tests = (e) => e.ffs.read(TESTS_DOC);
/** Туршилтын урилгад орох ЗОХИОМОЛ нэрс */
const NAMES = { customerName: `${SAMPLE.lastName} ${SAMPLE.firstName}`, doctorName: SAMPLE.doctorName };
const googleCalls = (e, prefix) => e.g.calls.filter((c) => c.url.startsWith(prefix));

// ── Хамгаалалт ─────────────────────────────────────────────────────────────

test('хамгаалалт: Origin → Content-Type → token → хэмжээ → JSON → үйлдэл; хариу бүр no-store; token буруу бол юу ч хийхгүй', async () => {
  assert.equal(CONSULT_ADMIN_ORIGIN, ADMIN_ORIGIN, 'Messenger-ийн admin API-тай ижил origin');
  assert.equal(CONSULT_ADMIN_MAX_BODY, 16_384);
  const e = env();
  const expect = async (o, status, error, body = { action: 'state' }) => {
    const r = await e.post(body, o);
    assert.deepEqual([r.status, r.json], [status, { ok: false, error }], JSON.stringify(o).slice(0, 90));
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.match(r.headers.get('content-type'), /^application\/json/);
  };
  // Origin: зөв token-той ч өөр сайтаас бол үгүй
  for (const origin of [null, 'https://skinaid.mn', 'http://www.skinaid.mn', 'https://www.skinaid.mn.evil.example', 'https://evil.example', 'null']) await expect({ origin }, 403, 'origin');
  for (const contentType of [null, 'text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data']) await expect({ contentType }, 415, 'content_type');
  // Token
  await expect({ token: null }, 401, 'unauthorized');
  await expect({ token: 'not-a-jwt' }, 401, 'unauthorized');
  await expect({ token: 'bad token with spaces' }, 401, 'unauthorized');
  await expect({ token: jwt({}, { key: other.privateKey }) }, 401, 'unauthorized');
  await expect({ token: jwt({}, { at: T0 - 2 * HOUR }) }, 401, 'unauthorized');
  await expect({ token: jwt({ aud: 'other-project' }) }, 401, 'unauthorized');
  await expect({ token: jwt({ email: 'zochin@example.com' }) }, 403, 'forbidden');
  await expect({ token: jwt({ email: SENDER }) }, 403, 'forbidden', { action: 'state' });   // илгээх хаяг өөрөө admin БИШ
  await expect({ token: jwt({ email_verified: false }) }, 403, 'forbidden');
  await expect({ token: jwt({ firebase: { sign_in_provider: 'password' } }) }, 403, 'forbidden');
  assert.deepEqual(e.logs, [
    'no_token', 'malformed', 'no_token', 'bad_signature', 'expired', 'bad_audience', 'not_admin', 'not_admin', 'email_not_verified', 'bad_provider',
  ].map((c) => `[consult] admin: нэвтрэлт татгалзсан (${c})`));
  assert.equal(e.ffs.calls.length + e.g.calls.length, 0, 'нэвтрээгүй хүсэлт Firestore, Google-д хүрэхгүй');
  // Хэмжээ, JSON, үйлдэл (зөв token-той)
  await expect({ raw: JSON.stringify({ action: 'state', pad: 'x'.repeat(17_000) }) }, 413, 'too_large');
  await expect({ raw: '{"action":"state"}', headers: { 'Content-Length': '999999' } }, 413, 'too_large');
  for (const raw of ['', '{', 'null', '[]', '"state"', '7']) await expect({ raw }, 400, 'bad_json');
  for (const body of [{}, { action: 'nope' }, { action: ['state'] }, { action: 'State' }, { action: 'constructor' }, { action: '__proto__' }]) await expect({}, 400, 'bad_request', body);
  assert.equal(e.ffs.calls.length + e.g.calls.length, 0);
  // Google-ийн түлхүүр татагдаагүй = манай талын алдаа (503), «нэвтрэлт буруу» биш
  const down = env({ certsFail: true });
  const r = await down.post({ action: 'state' });
  assert.deepEqual([r.status, r.json], [503, { ok: false, error: 'auth_unavailable' }]);
  assert.deepEqual(down.logs, []);
});

test('хамгаалалт: token шалгахаас ӨМНӨ хүсэлтийн биеийг уншихгүй', async () => {
  const e = env();
  let read = 0;
  const fake = (token) => ({
    headers: new Headers({ Origin: ADMIN_ORIGIN, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }),
    text: async () => { read += 1; return '{"action":"state"}'; },
  });
  assert.equal((await e.handler(fake(''))).status, 401);
  assert.equal((await e.handler(fake(jwt({}, { key: other.privateKey })))).status, 401);
  assert.equal((await e.handler(fake(jwt({ email: 'zochin@example.com' })))).status, 403);
  assert.equal(read, 0);
  assert.equal((await e.handler(fake(jwt()))).status, 200);
  assert.equal(read, 1);
  // Биеийг уншихад алдаа гарвал 400
  const broken = { headers: fake(jwt()).headers, text: async () => { throw new Error('stream'); } };
  assert.deepEqual(await (await e.handler(broken)).json(), { ok: false, error: 'bad_json' });
});

// ── state ───────────────────────────────────────────────────────────────

test('state: тохиргоо (boolean л), илгээх хаяг, Google-д бүртгэх буцах хаяг, холболтын төлөв, туршилтууд — юу ч бичихгүй, Google рүү хандахгүй', async () => {
  const e = env({ configured: false });
  const r = await e.post({ action: 'state' });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.json).sort(), ['config', 'google', 'limits', 'ok', 'redirectUri', 'sender', 'stopped', 'tests']);
  assert.deepEqual(r.json.stopped, []);
  assert.deepEqual(r.json.config, { clientId: false, clientSecret: false, tokenKey: false, serverAuth: true });
  assert.equal(r.json.sender, 'sales.skinaid@gmail.com');
  assert.equal(r.json.redirectUri, 'https://www.skinaid.mn/api/consult-google');
  assert.deepEqual(r.json.limits, { guests: MAX_TEST_GUESTS, perHour: MAX_TESTS_PER_HOUR });
  assert.deepEqual(r.json.google, { connected: false, broken: false, brokenReason: '', email: '', connectedAt: null, brokenAt: null, expiresAt: null, meetScope: false, fault: '' });
  assert.deepEqual(r.json.tests, { left: MAX_TESTS_PER_HOUR, recent: [] });
  assert.ok(e.ffs.calls.every((c) => c.method === 'GET' || c.method === undefined), 'зөвхөн уншина');
  assert.equal(e.g.calls.length, 0);
  assert.ok(!JSON.stringify(r.json).includes(FAKE_CLIENT_SECRET));

  // Холбогдсон + туршилттай
  const c = env();
  await connect(c);
  await c.post({ action: 'test-invite', emails: ['zochin@example.com'] });
  c.g.calls.length = 0;
  const s = (await c.post({ action: 'state' })).json;
  assert.deepEqual(s.config, { clientId: true, clientSecret: true, tokenKey: true, serverAuth: true });
  assert.deepEqual(s.google, { connected: true, broken: false, brokenReason: '', email: SENDER, connectedAt: new Date(T0).toISOString(), brokenAt: null, expiresAt: null, meetScope: false, fault: '' });
  // Google ХУГАЦААТАЙ зөвшөөрөл олгосон (Google Cloud төсөл «Testing» горимд = 7 хоног) → дуусах цаг admin-д харагдана
  const t = env();
  await connect(t, { refreshExpiresIn: 604_799 });
  assert.equal((await t.post({ action: 'state' })).json.google.expiresAt, new Date(T0 + 604_799_000).toISOString());
  assert.deepEqual(s.tests, { left: MAX_TESTS_PER_HOUR - 1, recent: [{ id: id(1), at: T0, guests: 1, state: 'ready', meet: 'https://meet.google.com/abc-0000-xyz', cancelledAt: 0 }] });
  assert.equal(c.g.calls.length, 0, 'төлөв уншихад Google рүү хүсэлт явахгүй');
  const raw = JSON.stringify(s);
  for (const secret of [FAKE_CLIENT_ID, FAKE_CLIENT_SECRET, 'ya29', '1//fake', 'v1.', 'zochin']) assert.ok(!raw.includes(secret), `хариунд ${secret}`);
});

test('state: мэдээллийн сан уншигдахгүй бол 200 — тохиргоо харагдана, төлөв / туршилт = null (хуудас эвдрэхгүй)', async () => {
  const e = env();
  e.ffs.failNext.push({ match: () => true, status: 503, body: { error: { code: 503, status: 'UNAVAILABLE', message: 'x' } } });
  const r = await e.post({ action: 'state' });
  assert.equal(r.status, 200);
  assert.equal(r.json.google, null);
  assert.equal(r.json.tests, null);
  assert.equal(r.json.config.clientId, true);
  assert.deepEqual(e.logs, ['[consult] admin: төлөв уншигдсангүй (firestore_UNAVAILABLE)']);
});

test('state: «Нээлттэй» атлаа сайт захиалга авахаа түр зогсоосон шалтгаан; бусад горимд хамаагүй', async () => {
  const e = env({ forms: true });
  const stopped = async () => (await e.post({ action: 'state' })).json.stopped;
  e.saved.mode = 'on';
  assert.deepEqual(await stopped(), ['google']);
  await connect(e);
  assert.deepEqual(await stopped(), []);
  e.sweep.at = e.now() - SWEEP_DEAD_MS;
  assert.deepEqual(await stopped(), []);
  e.sweep.at -= 1;
  assert.deepEqual(await stopped(), ['checker']);
  delete e.sweep.at;
  assert.deepEqual(await stopped(), ['checker'], 'нэг ч удаа ажиллаагүй');
  // Зөвшөөрөл хэвээр ч шалгагч token авч чадахгүй байна: шалтгааны код нь холболтын хэсэгт
  Object.assign(e.sweep, { at: e.now(), googleAt: e.now() + 1, google: 'http_401_invalid_client', googleBad: e.now() - FAULT_MS });
  const sick = (await e.post({ action: 'state' })).json;
  assert.deepEqual([sick.stopped, sick.google.connected, sick.google.fault], [['google'], true, 'http_401_invalid_client']);
  for (const mode of ['off', 'test']) { e.saved.mode = mode; assert.deepEqual(await stopped(), [], mode); }
  const bare = env();
  bare.saved.mode = 'on';
  assert.deepEqual((await bare.post({ action: 'state' })).json.stopped, ['google', 'forms']);
});

test('entry (api/consult-admin.js) handler-ийн хэрэглэдэг холболт бүрийг өгдөг: дутуу бол захидал явсны ДАРАА л алдаа болж мэдэгдэнэ', () => {
  const code = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const api = code('api/_lib/consult/admin-api.js');
  const optional = [...api.matchAll(/\bdeps\.(\w+) \?\?/g)].map((m) => m[1]);
  const need = new Set([...api.match(/const \{ ([\w, ]+) \} = deps;/)[1].split(', '), ...[...api.matchAll(/\bdeps\.(\w+)/g)].map((m) => m[1])]);
  for (const x of optional) need.delete(x);
  assert.ok(['google', 'mailer', 'settings', 'doctorMailed', 'sweepInfo', 'formsReady', 'status'].every((x) => need.has(x)), [...need].join());
  const given = code('api/consult-admin.js').split('createConsultAdminHandler({')[1].split('\n});')[0];
  for (const x of need) assert.match(given, new RegExp(`(?:^|[\\s,])${x}(?::|,)`), x);
});

test('preview: үйлчлүүлэгч, эмч, цаг өөрчлөгдсөн урилга, цуцлалт, сануулга + календарийн бичвэр — жинхэнэ захидлын кодоор, хадгалсан мэдэгдэлтэй; юу ч илгээхгүй, бичихгүй', async () => {
  const e = env({ configured: false });                             // Google холбоогүй ч харуулна
  e.saved.notices = { refund: 'Буцаалтын ӨӨРЧИЛСӨН нөхцөл энд байна.', reschedule: 'Шилжүүлэх ӨӨРЧИЛСӨН нөхцөл энд байна.' };
  const r = await e.post({ action: 'preview' });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.json).sort(), ['calendar', 'mails', 'ok']);
  assert.deepEqual(r.json.mails.map((m) => m.key), ['customer', 'doctor', 'moved', 'cancelled', 'cancelled-doctor', 'passed', 'day', 'signin'], 'зургийн сан холбоогүй бол асуумжийн захидлууд алга');
  const slot = sampleSlot(T0);
  assert.deepEqual(slot, { startMs: Date.parse('2026-12-27T06:00:00Z'), endMs: Date.parse('2026-12-27T06:20:00Z') }, 'маргааш 14:00');
  assert.equal(sampleSlot(Date.parse('2026-12-26T16:30:00Z')).startMs, Date.parse('2026-12-28T06:00:00Z'), 'Улаанбаатарт 27-ны 00:30 → маргааш = 28');
  const v = { ...SAMPLE, ...slot, meet: SAMPLE_MEET, notices: e.saved.notices };
  const real = [
    inviteMail({ ...v, to: 'customer' }), inviteMail({ ...v, to: 'doctor' }), inviteMail({ ...v, to: 'customer', kind: 'moved', was: slot.startMs - 24 * HOUR }),
    ...[{ kind: 'cancelled', to: 'customer' }, { kind: 'cancelled', to: 'doctor' }, { kind: 'passed', doctorName: '' }, { kind: 'day' }].map((x) => noticeMail({ ...v, link: '', nowMs: slot.startMs - 24 * HOUR, ...x })),
    signinMail({ link: DOCTOR_PAGE, open: false }),
  ];
  assert.equal(new Set(real.map((m) => m.subject)).size, real.length - 1, 'гарчиг нь ялгаатай; цуцлалтынх үйлчлүүлэгч, эмч хоёрт ижил');
  for (const [i, m] of r.json.mails.entries()) {
    assert.equal(m.subject, real[i].subject);
    assert.doesNotMatch(m.html, /cid:/, 'лого хөтчөөр харагдана');
    assert.equal(m.html.replace(/data:image\/png;base64,[A-Za-z0-9+/=]+/, `cid:${real[i].images[0].cid}`), real[i].html);
    assert.doesNotMatch(m.html, /ТУРШИЛТ|<script/i);
  }
  assert.ok(r.json.mails[0].html.includes('ӨӨРЧИЛСӨН') && !r.json.mails[1].html.includes('ӨӨРЧИЛСӨН'));
  assert.deepEqual(r.json.calendar, { title: inviteTitle(), description: inviteDescription({ ...NAMES, notices: e.saved.notices, ...slot }) });
  assert.equal(e.ffs.calls.length + e.g.calls.length, 0);
  // Асуумж ажиллаж байгаа үед: урилгад «Асуумж бөглөх» товч, дээр нь дөрвөн богино захидал. Холбоос = түлхүүргүй жишээ хаяг
  const all = (await env({ forms: true }).post({ action: 'preview' })).json.mails;
  assert.deepEqual(all.map((m) => m.key), ['customer', 'doctor', 'moved', 'cancelled', 'cancelled-doctor', 'passed', 'day', 'soon', 'photos', 'form', 'signin']);
  const has = (key, link) => all.find((m) => m.key === key).html.includes(`href="${link}"`);
  for (const key of ['customer', 'moved', 'day', 'soon', 'photos']) assert.ok(has(key, FORM_PAGE), key);
  assert.ok(has('form', DOCTOR_PAGE) && !has('form', FORM_PAGE));
  for (const key of ['cancelled', 'cancelled-doctor', 'passed']) assert.ok(!has(key, FORM_PAGE) && !has(key, SAMPLE_MEET), key);
});

test('readTests / testSlot / cleanGuests (цэвэр функц)', () => {
  // Туршилтын цаг: ≥ 30 минутын дараах хагас цагийн зааг, 20 минут
  assert.deepEqual(testSlot(Date.parse('2026-12-26T02:10:00Z')), { startMs: Date.parse('2026-12-26T03:00:00Z'), endMs: Date.parse('2026-12-26T03:20:00Z') });
  assert.deepEqual(testSlot(Date.parse('2026-12-26T02:00:00Z')), { startMs: Date.parse('2026-12-26T02:30:00Z'), endMs: Date.parse('2026-12-26T02:50:00Z') });
  assert.deepEqual(testSlot(Date.parse('2026-12-26T02:00:01Z')).startMs, Date.parse('2026-12-26T03:00:00Z'));
  // Хаягууд
  assert.deepEqual(cleanGuests([' A@B.mn ', 'c@d.mn']), ['a@b.mn', 'c@d.mn']);
  assert.deepEqual(cleanGuests(['a@b.mn', 'A@B.MN']), ['a@b.mn'], 'давхардлыг нэг болгоно');
  for (const bad of [[], ['a@b.mn', 'c@d.mn', 'e@f.mn'], 'a@b.mn', null, undefined, {}, ['a@b.mn', 'bad'], ['a@b.mn', ''], [['a@b.mn']], ['a@b.mn\r\nBcc: x@y.mn']]) assert.equal(cleanGuests(bad), null, JSON.stringify(bad));
  // Бүртгэл: сүүлийн нэг цагийн илгээлт л тоологдоно; буруу мөрийг алгасна
  const now = T0;
  const d = readTests({
    sends: [now - HOUR - 1, now - HOUR + 1, now - 5, now + 120_000, 'x', 1.5, null],
    events: [{ id: id(1), at: now, guests: 2, state: 'ready', meet: 'https://meet.google.com/abc-defg-hij', cancelledAt: 0 }, { id: 'BAD ID', at: now }, { id: id(2), at: 'x' }, null, 'x', { id: id(3), at: now, state: 'weird', guests: 'x', meet: 5, cancelledAt: 'y' }],
  }, now);
  assert.deepEqual(d.sends, [now - HOUR + 1, now - 5]);
  assert.deepEqual(d.events, [
    { id: id(1), at: now, guests: 2, state: 'ready', meet: 'https://meet.google.com/abc-defg-hij', cancelledAt: 0 },
    { id: id(3), at: now, guests: 0, state: 'none', meet: '', cancelledAt: 0 },
  ]);
  for (const junk of [null, undefined, 'x', 7, [], { sends: 'x', events: {} }]) assert.deepEqual(readTests(junk, now), { sends: [], events: [] });
});

// ── Google холболт ──────────────────────────────────────────────────────────

test('google-start: Google-ийн зөвшөөрлийн хаяг + богино хугацааны cookie (HttpOnly, Secure, SameSite=Lax, __Host-); эхлүүлсэн admin = token-ий хаяг', async () => {
  const e = env();
  const r = await e.post({ action: 'google-start', by: 'evil@example.com', redirect_uri: 'https://evil.example/', state: 'x' });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.json), ['ok', 'url']);
  const u = new URL(r.json.url);
  assert.equal(`${u.origin}${u.pathname}`, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(u.searchParams.get('redirect_uri'), 'https://www.skinaid.mn/api/consult-google', 'хөтчийн өгсөн буцах хаягийг үл тооно');
  assert.equal(u.searchParams.get('login_hint'), SENDER);
  assert.match(r.headers.get('set-cookie'), /^__Host-consult_oauth=[0-9a-f]{64}; Path=\/; Max-Age=600; Secure; HttpOnly; SameSite=Lax$/);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal(e.ffs.read(PENDING_DOC).by, ADMIN_EMAILS[0]);
  // Хоёр дахь admin
  await e.post({ action: 'google-start' }, { token: jwt({ email: ADMIN_EMAILS[1] }) });
  assert.equal(e.ffs.read(PENDING_DOC).by, ADMIN_EMAILS[1]);
  // Тохируулаагүй
  const n = env({ configured: false });
  const x = await n.post({ action: 'google-start' });
  assert.deepEqual([x.status, x.json, x.headers.get('set-cookie')], [503, { ok: false, error: 'not_configured' }, null]);
  assert.equal(n.ffs.calls.length, 0);
});

test('google-disconnect: Google талд цуцалж, хадгалсан холболтыг устгана', async () => {
  const e = env();
  await connect(e);
  assert.ok(e.ffs.read(OAUTH_DOC));
  assert.deepEqual((await e.post({ action: 'google-disconnect' })).json, { ok: true, removed: true, revoked: true });
  assert.equal(e.ffs.read(OAUTH_DOC), null);
  assert.equal(e.g.refresh.size, 0);
  assert.deepEqual((await e.post({ action: 'google-disconnect' })).json, { ok: true, removed: false, revoked: false });
  assert.deepEqual((await e.post({ action: 'state' })).json.google.connected, false);
});

// ── Туршилтын урилга ────────────────────────────────────────────────────────

test('test-invite: admin-ий бичсэн хаяг бүр рүү «ТУРШИЛТ» тэмдэгтэй НЭГ загвартай урилга; илгээхээс ӨМНӨ бүртгэнэ; хүлээн авагчийн хаягийг Firestore-д ХАДГАЛАХГҮЙ', async () => {
  const e = env();
  await connect(e);
  let registeredBeforeSend = null;
  e.hooks.beforeGoogle = (url, init) => { if (url.startsWith(CALENDAR_EVENTS_URL) && init.method === 'POST') registeredBeforeSend = tests(e); };
  const r = await e.post({ action: 'test-invite', emails: [' Zochin@Example.com ', 'emch@example.org'] });
  assert.equal(r.status, 200);
  const slot = testSlot(T0);
  assert.deepEqual(r.json, { ok: true, letters: { customer: 'ok', doctor: 'ok' }, test: { id: id(1), at: T0, guests: 2, state: 'ready', meet: 'https://meet.google.com/abc-0000-xyz', ...slot } });
  // Илгээхээс өмнө: «илгээж байна» мөр + цагийн тоологч аль хэдийн бүртгэгдсэн
  assert.deepEqual(registeredBeforeSend, { sends: [T0], events: [{ id: id(1), at: T0, guests: 2, state: 'sending', meet: '', cancelledAt: 0 }] });
  assert.deepEqual(tests(e), { sends: [T0], events: [{ id: id(1), at: T0, guests: 2, state: 'ready', meet: 'https://meet.google.com/abc-0000-xyz', cancelledAt: 0 }] });
  // Google руу: нэг тэмдэглэл, зочид = цэвэрлэсэн хаягууд, гарчиг / тайлбар «ТУРШИЛТ»-тай, жинхэнэ нэргүй
  assert.deepEqual(e.g.changes, [{ id: id(1), kind: 'invite', from: SENDER, to: ['zochin@example.com', 'emch@example.org'] }]);
  const ev = e.g.events.get(id(1));
  assert.equal(ev.summary, 'ТУРШИЛТ — SkinAid — Онлайн үзлэг');
  assert.equal(ev.description, inviteDescription({ ...NAMES, test: true, ...slot }));
  assert.deepEqual([ev.start.dateTime, ev.end.dateTime], [new Date(slot.startMs).toISOString(), new Date(slot.endMs).toISOString()]);
  assert.equal(ev.extendedProperties.private.skinaidConsult, 'test');
  assert.deepEqual([ev.guestsCanInviteOthers, ev.guestsCanSeeOtherGuests, ev.guestsCanModify], [false, false, false]);
  // Урилга: эхний хаягт үйлчлүүлэгчийнх, хоёр дахьд эмчийнх, тус бүр ганц; холбоос нь календарийн тэмдэглэлийнх
  const mails = Object.fromEntries(e.g.mails.map((m) => [m.to, { from: m.from, ...e.g.mailParts(m.mime) }]));
  assert.deepEqual(Object.keys(mails).sort(), ['emch@example.org', 'zochin@example.com']);
  const [customer, doctor] = [mails['zochin@example.com'], mails['emch@example.org']];
  assert.deepEqual([customer.subject, doctor.subject], ['ТУРШИЛТ: Онлайн үзлэгийн урилга: 12-р сарын 26, 11:00', 'ТУРШИЛТ: Онлайн үзлэг товлогдлоо: 12-р сарын 26, 11:00']);
  for (const m of [customer, doctor]) {
    assert.equal(m.from, `${CONSULT_SENDER_NAME} <${SENDER}>`);
    assert.ok(m['text/plain'].startsWith('ТУРШИЛТЫН УРИЛГА. Жинхэнэ үзлэг биш') && m['text/plain'].includes(`\n${r.json.test.meet}\n`));
    assert.ok(m['text/html'].includes(`<a href="${r.json.test.meet}"`));
  }
  // Хаяг Firestore руу явсан аль ч хүсэлтэд, логт байхгүй
  const raw = JSON.stringify(e.ffs.calls) + e.logs.join('\n');
  assert.ok(!/zochin|emch@|example\.(com|org)/i.test(raw));
  // Давхардсан хаяг = нэг зочин
  const d = await e.post({ action: 'test-invite', emails: ['zochin@example.com', 'ZOCHIN@example.com'] });
  assert.deepEqual([d.json.test.guests, d.json.letters], [1, { customer: 'ok' }]);
  assert.deepEqual(e.g.changes[1].to, ['zochin@example.com']);
  assert.equal(e.g.mails.length, 3);
});

test('test-invite: нэг хаягийн захидал бүтэлгүйтсэн нь алдаа биш, `letters` = ХЭНД яваагүй, ямар код; Meet холбоосгүй бол хэнд ч юу ч явахгүй', async () => {
  const mailUrl = (u) => u === GMAIL_SEND_URL;
  for (const [fail, code] of [
    [{ status: 403, body: { error: { code: 403, errors: [{ reason: 'quotaExceeded' }] } } }, 'http_403_quotaExceeded'],
    [{ throw: Object.assign(new Error('timeout zochin@example.com'), { name: 'TimeoutError' }) }, 'timeout'],
  ]) {
    const e = env();
    await connect(e);
    e.g.failNext.push({ match: mailUrl, ...fail });
    const r = await e.post({ action: 'test-invite', emails: ['zochin@example.com', 'emch@example.org'] });
    assert.deepEqual([r.status, r.json.letters, r.json.test.state], [200, { customer: code, doctor: 'ok' }, 'ready']);
    assert.deepEqual([e.g.changes.length, googleCalls(e, GMAIL_SEND_URL).length], [1, 2], 'нэг хаягийн алдаа нөгөөг зогсоохгүй');
    assert.equal(tests(e).events[0].state, 'ready');
    assert.deepEqual(e.logs, []);
  }
  const p = env();
  await connect(p);
  p.g.opts.meet = 'pending';
  p.g.opts.pendingReads = 99;
  const r = await p.post({ action: 'test-invite', emails: ['a@b.mn'] });
  assert.deepEqual([r.status, r.json.letters, r.json.test.state], [200, null, 'pending']);
  assert.deepEqual([p.g.changes.length, p.g.mails.length], [1, 0]);
});

test('test-invite: буруу хаяг / 2-оос олон / хоосон → 400, юу ч бүртгэхгүй, Google рүү юу ч явахгүй; тохируулаагүй → 503', async () => {
  const e = env();
  await connect(e);
  for (const emails of [undefined, [], ['a@b.mn', 'c@d.mn', 'e@f.mn'], 'a@b.mn', ['not-an-email'], ['a@b.mn', ''], ['a@b.mn\r\nBcc: x@y.mn'], ['a@b.mn, c@d.mn'], [{ email: 'a@b.mn' }], null]) {
    const r = await e.post({ action: 'test-invite', emails });
    assert.deepEqual([r.status, r.json], [400, { ok: false, error: 'bad_emails' }], JSON.stringify(emails));
  }
  assert.equal(tests(e), null);
  assert.equal(e.g.calls.length, 0);
  const n = env({ configured: false });
  const r = await n.post({ action: 'test-invite', emails: ['a@b.mn'] });
  assert.deepEqual([r.status, r.json], [503, { ok: false, error: 'not_configured' }]);
  assert.equal(n.ffs.calls.filter((c) => c.method === 'POST').length, 0);
});

test('test-invite: Google холбогдоогүй / Meet үүсгэхийг зөвшөөрөөгүй / Meet хойшилсон — тодорхой код, бүртгэлд үр дүн', async () => {
  // Холбогдоогүй
  const a = env();
  const ra = await a.post({ action: 'test-invite', emails: ['a@b.mn'] });
  assert.deepEqual([ra.status, ra.json], [409, { ok: false, error: 'not_connected' }]);
  assert.equal(tests(a), null, 'ажиллахгүй холболттой оролдлого цагийн хязгаар, бүртгэлийн мөрийг ЗАРЦУУЛАХГҮЙ');
  assert.deepEqual(a.logs, ['[consult] admin: Google-ийн алдаа (not_connected)']);
  // …хэдэн ч удаа оролдсон бай; холбосны дараах эхний туршилт хязгаарт тулахгүй
  for (let i = 0; i < MAX_TESTS_PER_HOUR + 2; i += 1) assert.equal((await a.post({ action: 'test-invite', emails: ['a@b.mn'] })).status, 409);
  assert.equal(tests(a), null);
  await connect(a);
  assert.equal((await a.post({ action: 'test-invite', emails: ['a@b.mn'] })).status, 200);
  assert.equal(tests(a).sends.length, 1);
  // Token авах хүсэлт унасан (Google түр ажиллахгүй) / зөвшөөрөл цуцлагдсан: юу ч бүртгэгдэхгүй, Calendar / Gmail руу юу ч явахгүй
  const t = env();
  await connect(t);
  t.g.failNext.push({ match: (u) => u === GOOGLE_TOKEN_URL, status: 503, body: { error: 'temporarily_unavailable' } });
  const rt = await t.post({ action: 'test-invite', emails: ['a@b.mn'] });
  assert.deepEqual([rt.status, rt.json], [502, { ok: false, error: 'google_error', reason: 'temporarily_unavailable', status: 503 }]);
  assert.equal(tests(t), null);
  const gone = env();
  await connect(gone);
  gone.g.revokeAll(SENDER);
  const rg = await gone.post({ action: 'test-invite', emails: ['a@b.mn'] });
  assert.deepEqual([rg.status, rg.json], [409, { ok: false, error: 'reconnect', reason: 'invalid_grant' }]);
  assert.equal(tests(gone), null);
  for (const x of [t, gone]) assert.equal(googleCalls(x, CALENDAR_EVENTS_URL).length + googleCalls(x, GMAIL_SEND_URL).length, 0);
  // Энэ хаягаар Meet холбоостой тэмдэглэл үүсгэхийг Google зөвшөөрөөгүй (1-р шатны гол асуулт)
  const b = env();
  await connect(b);
  b.g.opts.meet = 'refused';
  const rb = await b.post({ action: 'test-invite', emails: ['a@b.mn'] });
  assert.deepEqual([rb.status, rb.json], [502, { ok: false, error: 'google_error', reason: 'invalid', status: 400 }]);
  assert.equal(tests(b).events[0].state, 'error');
  assert.equal(b.g.changes.length, 0);
  assert.deepEqual(b.logs, ['[consult] admin: Google-ийн алдаа (http_400_invalid)']);
  // Meet холбоос хойшилсон → төлөв pending; бүтэлгүйтсэн → failed. Аль алинд нь захидал яваагүй
  const c = env();
  await connect(c);
  c.g.opts.meet = 'pending';
  c.g.opts.pendingReads = 99;
  const rc = await c.post({ action: 'test-invite', emails: ['a@b.mn'] });
  assert.deepEqual([rc.status, rc.json.test.state, rc.json.test.meet], [200, 'pending', '']);
  assert.equal(tests(c).events[0].state, 'pending');
  assert.deepEqual([c.g.changes.length, c.g.mails.length], [1, 0]);
  const d = env();
  await connect(d);
  d.g.opts.meet = 'failure';
  assert.equal((await d.post({ action: 'test-invite', emails: ['a@b.mn'] })).json.test.state, 'failed');
  assert.deepEqual([tests(d).events[0].state, d.g.mails.length], ['failed', 0]);
});

test('test-invite: Google-ээс хариу ирээгүй бол мөр «үүссэн эсэх тодорхойгүй» (sending) хэвээр — «Дахин шалгах» Google-ээс уншиж шийднэ; тодорхой татгалзсан бол «илгээгдээгүй»; урилга аль ч үед яваагүй', async () => {
  // refusedByGoogle: 4xx / холбогдоогүй = юу ч үүсээгүй нь тодорхой; timeout, network, 5xx, буруу хариу, өөр алдаа = тодорхойгүй
  for (const e of [new GoogleError('http', { status: 400, reason: 'invalid' }), new GoogleError('http', { status: 403 }), new GoogleError('http', { status: 429 }), new GoogleError('not_connected'), new GoogleError('reconnect', { reason: 'invalid_grant' }), new GoogleError('not_configured')]) assert.equal(refusedByGoogle(e), true, e.message);
  for (const e of [new GoogleError('timeout'), new GoogleError('network'), new GoogleError('http', { status: 500 }), new GoogleError('http', { status: 503 }), new GoogleError('bad_response'), new TypeError('x'), null, undefined]) assert.equal(refusedByGoogle(e), false, String(e && e.message));

  // (а) Хүсэлт Google-д ХҮРЭЭД тэмдэглэл үүссэн, гэхдээ хариу нь ирээгүй (сүлжээ тасарсан)
  const e = env();
  await connect(e);
  await rawEvent(e, id(1));
  e.g.failNext.push({ match: (u, init) => u.startsWith(CALENDAR_EVENTS_URL) && init.method === 'POST', throw: new TypeError('fetch failed') });
  let r = await e.post({ action: 'test-invite', emails: ['a@b.mn'] });
  assert.deepEqual([r.status, r.json], [502, { ok: false, error: 'google_unreachable' }]);
  assert.equal(tests(e).events[0].state, 'sending', '«илгээгдээгүй» гэж ХЭЛЭХГҮЙ — мэдэхгүй');
  r = await e.post({ action: 'test-check', id: id(1) });
  assert.deepEqual([r.status, r.json.test.state, r.json.test.meet], [200, 'ready', 'https://meet.google.com/abc-0000-xyz']);
  assert.equal(tests(e).events[0].state, 'ready');
  assert.equal((await e.post({ action: 'test-cancel', id: id(1) })).status, 200, 'олдсон тэмдэглэлийг цуцалж болно');
  assert.equal(e.g.mails.length, 0, 'админд «урилга яваагүй» гэж хэлдэг (admin/consult-lib.js sendErrMsg)');

  // (б) Хүсэлт Google-д хүрээгүй (5xx) → sending хэвээр; шалгахад календарьт алга → «илгээгдээгүй»
  const f = env();
  await connect(f);
  f.g.failNext.push({ match: (u, init) => u.startsWith(CALENDAR_EVENTS_URL) && init.method === 'POST', status: 503, body: { error: { code: 503, errors: [{ reason: 'backendError' }] } } });
  r = await f.post({ action: 'test-invite', emails: ['a@b.mn'] });
  assert.deepEqual([r.status, r.json], [502, { ok: false, error: 'google_error', reason: 'backendError', status: 503 }]);
  assert.equal(tests(f).events[0].state, 'sending');
  // …гэхдээ ЯАРЧ дүгнэхгүй: илгээснээс хойш CHECK_GRACE_MS өнгөрөөгүй бол «хараахан алга» (early), мөр хэвээр
  r = await f.post({ action: 'test-check', id: id(1) });
  assert.deepEqual([r.status, r.json], [200, { ok: true, test: { id: id(1), at: T0, guests: 1, state: 'sending', meet: '', cancelledAt: 0 }, early: true }]);
  assert.equal(tests(f).events[0].state, 'sending');
  f.clock.t = T0 + CHECK_GRACE_MS - 1;
  assert.equal((await f.post({ action: 'test-check', id: id(1) })).json.early, true);
  f.clock.t = T0 + CHECK_GRACE_MS;
  r = await f.post({ action: 'test-check', id: id(1) });
  assert.deepEqual([r.json.early, r.json.test.state], [undefined, 'error']);
  assert.equal(tests(f).events[0].state, 'error');
  assert.deepEqual([f.g.changes.length, f.g.mails.length], [0, 0]);

  // (б2) Хугацаа хэтэрсэн хүсэлт Google талд ХОЖУУ биелсэн: эхний шалгалт «хараахан алга», дараагийнх нь олно
  const late = env();
  await connect(late);
  late.g.failNext.push({ match: (u, init) => u.startsWith(CALENDAR_EVENTS_URL) && init.method === 'POST', throw: Object.assign(new Error('timeout'), { name: 'TimeoutError' }) });
  r = await late.post({ action: 'test-invite', emails: ['a@b.mn'] });
  assert.deepEqual([r.status, r.json], [502, { ok: false, error: 'google_unreachable' }]);
  assert.equal((await late.post({ action: 'test-check', id: id(1) })).json.early, true);
  await rawEvent(late, id(1));
  late.clock.t = T0 + 30_000;
  r = await late.post({ action: 'test-check', id: id(1) });
  assert.deepEqual([r.json.early, r.json.test.state, r.json.test.meet], [undefined, 'ready', 'https://meet.google.com/abc-0000-xyz']);
  assert.equal(tests(late).events[0].state, 'ready');

  // (б3) Google 2xx хариулсан ч бие нь уншигдаагүй: тэмдэглэл үүссэн байж болно → «тодорхойгүй» (status 0), мөр sending хэвээр
  const odd = env();
  await connect(odd);
  odd.g.failNext.push({ match: (u, init) => u.startsWith(CALENDAR_EVENTS_URL) && init.method === 'POST', status: 200, body: undefined });
  r = await odd.post({ action: 'test-invite', emails: ['a@b.mn'] });
  assert.deepEqual([r.status, r.json], [502, { ok: false, error: 'google_error', reason: '', status: 0 }]);
  assert.deepEqual([tests(odd).events[0].state, odd.g.mails.length], ['sending', 0]);

  // (в) Тэмдэглэл үүссэн, Meet-ийг дахин уншихад алдаа → холбоос хүлээгдэж байгаа (pending), алдаа биш
  const p = env();
  await connect(p);
  p.g.opts.meet = 'pending';
  p.g.opts.pendingReads = 99;
  p.g.failNext.push({ match: (u, init) => u.startsWith(`${CALENDAR_EVENTS_URL}/`) && (init.method ?? 'GET') === 'GET', throw: new TypeError('fetch failed') });
  r = await p.post({ action: 'test-invite', emails: ['a@b.mn'] });
  assert.deepEqual([r.status, r.json.test.state, r.json.letters], [200, 'pending', null]);
  assert.equal(p.g.changes.length, 1);
});

test('цагийн хязгаар: цагт MAX_TESTS_PER_HOUR туршилт; хэтэрвэл 429, Google рүү юу ч явахгүй; нэг цагийн дараа сэргэнэ; бүртгэлд сүүлийн KEEP_TESTS урилга', async () => {
  const e = env();
  await connect(e);
  for (let i = 0; i < MAX_TESTS_PER_HOUR; i += 1) {
    e.clock.t = T0 + i * 60_000;
    assert.equal((await e.post({ action: 'test-invite', emails: ['a@b.mn'] })).status, 200, `илгээлт ${i + 1}`);
  }
  assert.equal(tests(e).sends.length, MAX_TESTS_PER_HOUR);
  const sentBefore = e.g.changes.length + e.g.mails.length;
  const callsBefore = e.g.calls.length;
  e.clock.t = T0 + 20 * 60_000;
  const over = await e.post({ action: 'test-invite', emails: ['a@b.mn'] });
  assert.deepEqual([over.status, over.json], [429, { ok: false, error: 'too_many' }]);
  assert.equal(e.g.changes.length + e.g.mails.length, sentBefore);
  assert.equal(e.g.calls.length, callsBefore);
  assert.equal((await e.post({ action: 'state' })).json.tests.left, 0);
  assert.equal(tests(e).events.length, MAX_TESTS_PER_HOUR, 'хязгаарт тулсан хүсэлт мөр нэмэхгүй');
  // Эхний илгээлтээс нэг цаг өнгөрөхөд нэг суудал чөлөөлөгдөнө
  e.clock.t = T0 + HOUR;
  assert.equal((await e.post({ action: 'state' })).json.tests.left, 1);
  assert.equal((await e.post({ action: 'test-invite', emails: ['a@b.mn'] })).status, 200);
  assert.equal((await e.post({ action: 'test-invite', emails: ['a@b.mn'] })).status, 429);
  // Бүртгэлд хуучин илгээлтийн цаг хуримтлагдахгүй (сүүлийн цагийнх л), урилгын мөр KEEP_TESTS-ээс хэтрэхгүй.
  // KEEP_TESTS ≥ цагийн хязгаар: сүүлийн нэг цагт илгээсэн (Google-д амьд) урилга БҮР жагсаалтад үлдэнэ — шалгах / цуцлах боломжтой
  assert.ok(KEEP_TESTS >= MAX_TESTS_PER_HOUR);
  e.clock.t = T0 + 5 * HOUR;
  const before = tests(e).events.length;
  const sent = [];
  for (let i = 0; i < MAX_TESTS_PER_HOUR; i += 1) {
    const r = await e.post({ action: 'test-invite', emails: ['a@b.mn'] });
    assert.equal(r.status, 200);
    sent.push(r.json.test.id);
  }
  assert.equal((await e.post({ action: 'test-invite', emails: ['a@b.mn'] })).status, 429);
  assert.equal(tests(e).sends.length, MAX_TESTS_PER_HOUR);
  assert.ok(before > 0 && tests(e).events.length === KEEP_TESTS);
  assert.deepEqual(tests(e).events.slice(-MAX_TESTS_PER_HOUR).map((x) => x.id), sent);
  for (const one of sent) assert.equal((await e.post({ action: 'test-check', id: one })).status, 200, 'сая илгээсэн урилга бүр бүртгэлд бий');
});

test('зэрэг ирсэн хоёр туршилт: хоёулаа бүртгэгдэнэ (уншсан хувилбар өөрчлөгдсөн бол дахин уншиж оролдоно) — тоологч алдагдахгүй', async () => {
  const e = env();
  await connect(e);
  const [a, b] = await Promise.all([e.post({ action: 'test-invite', emails: ['a@b.mn'] }), e.post({ action: 'test-invite', emails: ['c@d.mn'] })]);
  assert.deepEqual([a.status, b.status], [200, 200]);
  const t = tests(e);
  assert.equal(t.sends.length, 2);
  assert.deepEqual(t.events.map((x) => x.id).sort(), [id(1), id(2)]);
  assert.ok(t.events.every((x) => x.state === 'ready'));
});

// ── test-check, test-cancel ────────────────────────────────────────────────────

test('test-check: Meet холбоос хожуу үүссэнийг дахин уншина; Google-д алга → error; Google талд цуцлагдсан → цуцалсан; юу ч илгээхгүй', async () => {
  const e = env();
  await connect(e);
  e.g.opts.meet = 'pending';
  e.g.opts.pendingReads = 99;
  await e.post({ action: 'test-invite', emails: ['a@b.mn'] });
  let r = await e.post({ action: 'test-check', id: id(1) });
  assert.deepEqual([r.status, r.json.test.state], [200, 'pending']);
  e.g.opts.pendingReads = 1;
  r = await e.post({ action: 'test-check', id: id(1) });
  assert.deepEqual(r.json, { ok: true, test: { id: id(1), at: T0, guests: 1, state: 'ready', meet: 'https://meet.google.com/abc-0000-xyz', cancelledAt: 0 } });
  assert.equal(tests(e).events[0].state, 'ready');
  assert.equal(tests(e).sends.length, 1, 'шалгалт цагийн хязгаарт тоологдохгүй');
  assert.equal(e.g.changes.length, 1);
  // Google талд (календариас гараар) цуцалсан
  e.g.events.get(id(1)).status = 'cancelled';
  e.clock.t = T0 + 60_000;
  r = await e.post({ action: 'test-check', id: id(1) });
  assert.equal(r.json.test.cancelledAt, T0 + 60_000);
  assert.equal(tests(e).events[0].cancelledAt, T0 + 60_000);
  // Илгээлт дундаа тасарсан («sending» мөр, Google-д тэмдэглэл алга)
  const s = env();
  await connect(s);
  s.ffs.seed(TESTS_DOC, { sends: [T0], events: [{ id: id(7), at: T0, guests: 1, state: 'sending', meet: '', cancelledAt: 0 }] }, encodeFields);
  r = await s.post({ action: 'test-check', id: id(7) });
  assert.deepEqual([r.status, r.json.early, r.json.test.state], [200, true, 'sending'], 'саяхан илгээсэн — яарч дүгнэхгүй');
  s.clock.t = T0 + CHECK_GRACE_MS;
  r = await s.post({ action: 'test-check', id: id(7) });
  assert.deepEqual([r.status, r.json.early, r.json.test.state], [200, undefined, 'error']);
  assert.equal(tests(s).events[0].state, 'error');
  // Нэг удаа ҮҮССЭН нь мэдэгдэж буй мөр (ready / pending / failed / none) календарьт харагдахгүй болсон: хэзээ ч «илгээгдээгүй» гэж
  // дүгнэхгүй (урилга явсан) — мөр хэвээр, «одоохондоо харагдахгүй»
  for (const state of ['ready', 'pending', 'failed', 'none']) {
    const gone = env();
    await connect(gone);
    const row = { id: id(8), at: T0 - 5 * HOUR, guests: 1, state, meet: state === 'ready' ? 'https://meet.google.com/abc-0000-xyz' : '', cancelledAt: 0 };
    gone.ffs.seed(TESTS_DOC, { sends: [], events: [row] }, encodeFields);
    r = await gone.post({ action: 'test-check', id: id(8) });
    assert.deepEqual(r.json, { ok: true, test: row, early: true }, state);
    assert.deepEqual(tests(gone).events, [row], state);
  }
  // «Илгээгдээгүй» гэж дүгнэгдсэн мөр болон цуцалсан мөр (Google-д байсан нь тодорхой — устгаснаас хойш алга болсон): хэвээр (early биш)
  for (const row of [
    { id: id(9), at: T0, guests: 1, state: 'error', meet: '', cancelledAt: 0 },
    { id: id(9), at: T0 - 5 * HOUR, guests: 1, state: 'sending', meet: '', cancelledAt: T0 - 4 * HOUR },
    { id: id(9), at: T0 - 5 * HOUR, guests: 2, state: 'ready', meet: 'https://meet.google.com/abc-0000-xyz', cancelledAt: T0 - 4 * HOUR },
  ]) {
    const dead = env();
    await connect(dead);
    dead.ffs.seed(TESTS_DOC, { sends: [], events: [row] }, encodeFields);
    r = await dead.post({ action: 'test-check', id: id(9) });
    assert.deepEqual(r.json, { ok: true, test: row }, JSON.stringify(row));
    assert.deepEqual(tests(dead).events, [row]);
  }
});

test('test-check / test-cancel: ЗӨВХӨН бүртгэлд байгаа туршилтын урилга — хөтчийн өгсөн дурын id-аар календарийн өөр тэмдэглэлд хүрэхгүй', async () => {
  const e = env();
  await connect(e);
  await e.post({ action: 'test-invite', emails: ['a@b.mn'] });
  // Календарьт байгаа ӨӨР тэмдэглэл (жинхэнэ үзлэг гэж үзье) — id нь зөв хэлбэртэй
  const real = 'v' + 'a1'.repeat(10);
  await rawEvent(e, real, { guests: ['jinhene@example.com'], query: 'sendUpdates=none' });
  const before = e.g.calls.length;
  for (const action of ['test-check', 'test-cancel']) {
    const r = await e.post({ action, id: real });
    assert.deepEqual([r.status, r.json], [404, { ok: false, error: 'not_found' }], action);
    for (const bad of [undefined, null, '', 'UPPER', '../x', 'a/b', 12345, ['x'], id(1) + '?sendUpdates=all']) {
      const x = await e.post({ action, id: bad });
      assert.deepEqual([x.status, x.json], [400, { ok: false, error: 'bad_request' }], `${action} ${String(bad)}`);
    }
  }
  assert.equal(e.g.calls.length, before, 'Google рүү нэг ч хүсэлт явахгүй');
  assert.equal(e.g.events.get(real).status, 'confirmed', 'өөр тэмдэглэл хэвээр');
  assert.equal(e.g.changes.filter((i) => i.kind === 'cancel').length, 0);
});

test('test-cancel: тэмдэглэлийг устгана, хэнд ч захидал явахгүй; давтвал already; Google-д аль хэдийн алга бол gone', async () => {
  const e = env();
  await connect(e);
  await e.post({ action: 'test-invite', emails: ['a@b.mn', 'c@d.mn'] });
  e.clock.t = T0 + 5 * 60_000;
  let r = await e.post({ action: 'test-cancel', id: id(1) });
  assert.deepEqual([r.status, r.json], [200, { ok: true, gone: false }]);
  assert.deepEqual(e.g.changes.at(-1), { id: id(1), kind: 'cancel', from: SENDER, to: ['a@b.mn', 'c@d.mn'] });
  assert.equal(tests(e).events[0].cancelledAt, T0 + 5 * 60_000);
  assert.deepEqual([e.g.events.get(id(1)).status, e.g.mails.length], ['cancelled', 2], 'захидал нь урилга хоёр л');
  const n = e.g.calls.length;
  r = await e.post({ action: 'test-cancel', id: id(1) });
  assert.deepEqual(r.json, { ok: true, already: true });
  assert.equal(e.g.calls.length, n, 'давтсан цуцлалт Google рүү явахгүй');
  // Google талд гараар устгасан (410) → gone
  await e.post({ action: 'test-invite', emails: ['a@b.mn'] });
  e.g.events.get(id(2)).status = 'cancelled';
  r = await e.post({ action: 'test-cancel', id: id(2) });
  assert.deepEqual(r.json, { ok: true, gone: true });
  assert.ok(tests(e).events[1].cancelledAt > 0);
  // Цуцлалт цагийн хязгаарт тоологдохгүй
  assert.equal(tests(e).sends.length, 2);
});

test('test-invite: «ийм id бий» (409) гэсний дараа тэмдэглэлийг уншиж чадаагүй (401 → token авалт бүтэлгүй) бол мөр «илгээгдээгүй» БОЛОХГҮЙ', async () => {
  const e = env();
  await connect(e);
  await rawEvent(e, id(1));   // ижил id-тай тэмдэглэл Google-д аль хэдийн БИЙ (өмнөх оролдлогоор үүссэн гэж үзнэ) — урилга явсан
  e.hooks.beforeGoogle = async (url, init) => {
    if (url !== `${CALENDAR_EVENTS_URL}/${id(1)}` || (init.method ?? 'GET') !== 'GET') return;
    e.hooks.beforeGoogle = null;
    e.g.failNext.push({ match: (u, i) => u === `${CALENDAR_EVENTS_URL}/${id(1)}` && (i.method ?? 'GET') === 'GET', status: 401, body: { error: { code: 401, errors: [{ reason: 'authError' }] } } });
    e.g.failNext.push({ match: (u) => u === GOOGLE_TOKEN_URL, status: 400, body: { error: 'invalid_grant' } });
  };
  const r = await e.post({ action: 'test-invite', emails: ['a@b.mn'] });
  assert.deepEqual([r.status, r.json], [502, { ok: false, error: 'google_error', reason: 'conflict_unread', status: 0 }]);
  assert.equal(refusedByGoogle(new GoogleError('bad_response', { reason: 'conflict_unread' })), false);
  assert.deepEqual(tests(e).events.map((x) => [x.id, x.state]), [[id(1), 'sending']], '«илгээсэн эсэх тодорхойгүй» хэвээр — шалгах, цуцлах товчтой');
  assert.equal(e.g.events.get(id(1)).status, 'confirmed', 'урилга Google-д амьд');
});

test('test-check: зэрэг ирсэн хоёр шалгалт — хоцорсон «алга» хариу нь нөгөөгийнх нь ОЛСОН үр дүнг дарж бичихгүй', async () => {
  const e = env();
  await connect(e);
  const row = { id: id(7), at: T0 - 10 * 60_000, guests: 1, state: 'sending', meet: '', cancelledAt: 0 };
  e.ffs.seed(TESTS_DOC, { sends: [], events: [row] }, encodeFields);
  await rawEvent(e, id(7));   // урилга хожуу үүссэн
  const one = `${CALENDAR_EVENTS_URL}/${id(7)}`;
  let second;
  e.hooks.beforeGoogle = async (url) => {
    if (url !== one) return;
    e.hooks.beforeGoogle = null;
    second = await e.post({ action: 'test-check', id: id(7) });   // Б шалгалт бүтнээрээ: урилгыг олж «ready» гэж бичнэ
    // А шалгалтын (хоцорсон) хариу: «алга»
    e.g.failNext.push({ match: (u) => u === one, status: 404, body: { error: { code: 404, errors: [{ reason: 'notFound' }] } } });
  };
  const first = await e.post({ action: 'test-check', id: id(7) });
  assert.equal(second.json.test.state, 'ready');
  assert.deepEqual([first.status, first.json.test.state, first.json.early], [200, 'ready', undefined], 'А одоогийн мөрийг буцаана');
  assert.equal(tests(e).events[0].state, 'ready', '«илгээгдээгүй» гэж дарж бичээгүй');
  // Мөн цуцалсан мөрийг дарж бичихгүй
  const c = env();
  await connect(c);
  c.ffs.seed(TESTS_DOC, { sends: [], events: [row] }, encodeFields);
  c.hooks.beforeGoogle = async (url) => {
    if (url !== one) return;
    c.hooks.beforeGoogle = null;
    c.ffs.seed(TESTS_DOC, { sends: [], events: [{ ...row, cancelledAt: T0 }] }, encodeFields);
  };
  const rc = await c.post({ action: 'test-check', id: id(7) });
  assert.deepEqual(rc.json.test, { ...row, cancelledAt: T0 });
  assert.deepEqual(tests(c).events, [{ ...row, cancelledAt: T0 }]);
});

test('test-invite: санах ойд token үлдсэн ч зөвшөөрөл Google талд цуцлагдсан бол илгээхийн ӨМНӨ баригдана — суудал, мөр зарцуулахгүй', async () => {
  const e = env();
  await connect(e);
  assert.equal((await e.post({ action: 'test-invite', emails: ['a@b.mn'] })).status, 200);   // token санах ойд бий
  const before = tests(e);
  e.g.revokeAll(SENDER);                                 // Google талд цуцлагдсан; манай баримт өөрчлөгдөөгүй
  e.g.calls.length = 0;
  const r = await e.post({ action: 'test-invite', emails: ['a@b.mn'] });
  assert.deepEqual([r.status, r.json], [409, { ok: false, error: 'reconnect', reason: 'invalid_grant' }]);
  assert.deepEqual(tests(e), before, 'суудал, мөр нэмэгдээгүй');
  assert.equal(googleCalls(e, CALENDAR_EVENTS_URL).length + googleCalls(e, GMAIL_SEND_URL).length, 0, 'Calendar / Gmail руу юу ч яваагүй');
  assert.equal((await e.post({ action: 'state' })).json.google.broken, true);
});

test('цагийн хязгаар зэрэг хүсэлтээр давагдахгүй: 8 зарцуулсан үед 12 хүсэлт зэрэг ирэхэд 2-оос ихгүй нь илгээнэ', async () => {
  const e = env();
  await connect(e);
  e.ffs.seed(TESTS_DOC, { sends: Array.from({ length: 8 }, (_, i) => T0 - (i + 1) * 60_000), events: [] }, encodeFields);
  const rs = await Promise.all(Array.from({ length: 12 }, () => e.post({ action: 'test-invite', emails: ['a@b.mn'] })));
  const ok = rs.filter((r) => r.status === 200).length;
  assert.ok(ok >= 1 && ok <= 2, `амжилттай ${ok}`);
  // Ялагдсан хүсэлт: 429 (хязгаар) эсвэл 502 store_error (бүртгэлийн зөрчил) — аль нь ч Google руу юу ч илгээгээгүй
  for (const r of rs.filter((x) => x.status !== 200)) assert.ok((r.status === 429 && r.json.error === 'too_many') || (r.status === 502 && r.json.error === 'store_error'), JSON.stringify(r.json));
  assert.equal(tests(e).sends.length, 8 + ok);
  assert.ok(tests(e).sends.length <= MAX_TESTS_PER_HOUR);
  assert.deepEqual([e.g.changes.length, e.g.mails.length], [ok, ok], 'бүртгэгдсэн илгээлт бүр л Google-д хүрсэн');
});

test('test-cancel: Google-д ийм тэмдэглэл АЛГА (404) бол «цуцалсан» гэж ТЭМДЭГЛЭХГҮЙ — хожуу үүссэн урилгыг цуцлах зам хаагдахгүй', async () => {
  const lostPost = (e, fail) => e.g.failNext.push({ match: (u, init) => u.startsWith(CALENDAR_EVENTS_URL) && init.method === 'POST', ...fail });
  // (а) Саяхан илгээсэн, үр дүн нь тодорхойгүй мөр: хүсэлт Google талд хожуу биелж болно → өөрчлөхгүй, «одоохондоо харагдахгүй»
  const s = env();
  await connect(s);
  lostPost(s, { throw: Object.assign(new Error('timeout'), { name: 'TimeoutError' }) });
  await s.post({ action: 'test-invite', emails: ['a@b.mn'] });
  const row = { id: id(1), at: T0, guests: 1, state: 'sending', meet: '', cancelledAt: 0 };
  let r = await s.post({ action: 'test-cancel', id: id(1) });
  assert.deepEqual([r.status, r.json], [200, { ok: true, test: row, early: true }]);
  assert.deepEqual(tests(s).events, [row]);
  // …урилга хожуу үүссэн → одоо цуцалж болно (өмнө нь «already» гэж хариулаад Google-д амьд үлддэг байсан)
  await rawEvent(s, id(1));
  s.clock.t = T0 + 20_000;
  r = await s.post({ action: 'test-cancel', id: id(1) });
  assert.deepEqual(r.json, { ok: true, gone: false });
  assert.equal(s.g.events.get(id(1)).status, 'cancelled');
  assert.equal(tests(s).events[0].cancelledAt, T0 + 20_000);
  assert.deepEqual(s.g.changes.map((i) => i.kind), ['invite', 'cancel']);

  // (б) Хүлээх хугацаа өнгөрсөн тодорхойгүй мөр → «илгээгдээгүй» (цуцалсан биш)
  const o = env();
  await connect(o);
  lostPost(o, { status: 503, body: { error: { code: 503, errors: [{ reason: 'backendError' }] } } });
  await o.post({ action: 'test-invite', emails: ['a@b.mn'] });
  o.clock.t = T0 + CHECK_GRACE_MS;
  r = await o.post({ action: 'test-cancel', id: id(1) });
  assert.deepEqual(r.json, { ok: true, test: { ...row, state: 'error' } });
  assert.deepEqual(tests(o).events, [{ ...row, state: 'error' }]);

  // (в) Нэг удаа үүссэн (ready) урилга Google-д харагдахгүй болсон → мөр хэвээр
  const k = env();
  await connect(k);
  await k.post({ action: 'test-invite', emails: ['a@b.mn'] });
  const ready = tests(k).events[0];
  assert.equal(ready.state, 'ready');
  k.g.events.delete(id(1));
  r = await k.post({ action: 'test-cancel', id: id(1) });
  assert.deepEqual(r.json, { ok: true, test: ready, early: true });
  assert.deepEqual(tests(k).events, [ready]);
});

// ── Алдааны код, лог ─────────────────────────────────────────────────────────

test('алдаа: зөвшөөрөл цуцлагдсан → reconnect (+ улаан төлөв); Google хариу өгөхгүй → google_unreachable; сан → store_error; дотоод алдаа → server_error', async () => {
  const e = env();
  await connect(e);
  e.g.revokeAll(SENDER);
  e.clock.t = T0 + 2 * HOUR;
  let r = await e.post({ action: 'test-invite', emails: ['a@b.mn'] });
  assert.deepEqual([r.status, r.json], [409, { ok: false, error: 'reconnect', reason: 'invalid_grant' }]);
  const g = (await e.post({ action: 'state' })).json.google;
  assert.deepEqual([g.connected, g.broken, g.brokenReason, g.email], [false, true, 'invalid_grant', SENDER]);

  const down = env();
  await connect(down);
  down.clock.t = T0 + 2 * HOUR;
  down.g.failNext.push({ match: (u) => u === GOOGLE_TOKEN_URL, throw: new TypeError('fetch failed') });
  r = await down.post({ action: 'test-invite', emails: ['a@b.mn'] });
  assert.deepEqual([r.status, r.json], [502, { ok: false, error: 'google_unreachable' }]);
  assert.equal((await down.post({ action: 'state' })).json.google.connected, true, 'түр алдаа холболтыг тасарсан болгохгүй');

  const store = env();
  await connect(store);
  store.ffs.failNext.push({ match: (u) => u.endsWith('/consult_google/tests'), status: 503, body: { error: { code: 503, status: 'UNAVAILABLE', message: 'for zochin@example.com' } } });
  r = await store.post({ action: 'test-invite', emails: ['zochin@example.com'] });
  assert.deepEqual([r.status, r.json], [502, { ok: false, error: 'store_error' }]);
  assert.equal(store.g.changes.length, 0, 'бүртгэж чадаагүй бол илгээхгүй');

  const bug = env();
  await connect(bug);
  bug.calendar.insert = async () => { throw new TypeError('secret detail zochin@example.com ya29.token'); };
  const handler = createConsultAdminHandler({ google: bug.google, calendar: bug.calendar, mailer: bug.mailer, fs: bug.fs, now: bug.now, log: (m) => bug.logs.push(m), status: () => ({}), settings: async () => bug.saved, formsReady: () => false, sweepInfo: async () => ({}), verifyIdToken: async () => ({ email: ADMIN_EMAILS[0], uid: 'u' }) });
  const res = await handler(new Request('https://www.skinaid.mn/api/consult-admin', { method: 'POST', headers: { Origin: ADMIN_ORIGIN, 'Content-Type': 'application/json', Authorization: 'Bearer x.y.z' }, body: JSON.stringify({ action: 'test-invite', emails: ['zochin@example.com'] }) }));
  assert.deepEqual([res.status, await res.json()], [500, { ok: false, error: 'server_error' }]);

  // Лог: тогтмол мессеж + код — хаяг, token, холбоос, Google / Firestore-ийн мессеж байхгүй
  const all = [...e.logs, ...down.logs, ...store.logs, ...bug.logs];
  assert.deepEqual(all, [
    '[consult] admin: Google-ийн алдаа (reconnect_invalid_grant)',
    '[consult] admin: Google-ийн алдаа (network)',
    '[consult] admin: хадгалалтын алдаа (firestore_UNAVAILABLE)',
    '[consult] admin: дотоод алдаа (TypeError)',
  ]);
  assert.ok(!/@|ya29|https?:|1\/\/|zochin|secret/.test(all.join('\n')));
});

test('анхдагч id: сервер өөрөө үүсгэнэ — «t» + 30 hex (таах боломжгүй, Google-ийн зөвшөөрдөг тэмдэгт)', async () => {
  const e = env({ defaultId: true });
  await connect(e);
  const a = (await e.post({ action: 'test-invite', emails: ['a@b.mn'], id: 'tclientchosen00000000000000000' })).json.test.id;
  const b = (await e.post({ action: 'test-invite', emails: ['a@b.mn'] })).json.test.id;
  assert.match(a, /^t[0-9a-f]{30}$/);
  assert.match(b, /^t[0-9a-f]{30}$/);
  assert.notEqual(a, b);
  assert.notEqual(a, 'tclientchosen00000000000000000', 'хөтчийн өгсөн id-г үл тооно');
});
