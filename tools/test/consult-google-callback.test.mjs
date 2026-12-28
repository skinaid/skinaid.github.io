// «Онлайн үзлэг» — Google-ийн зөвшөөрлийн урсгалын буцах хаяг: GET /api/consult-google (api/_lib/consult/google-callback.js).
// Үргэлж admin руу 302 (хаягт зөвхөн хаалттай жагсаалтын код), cookie-г арилгана, `state` / код / token хаяг, логт орохгүй;
// эрхийг google-oauth.js finish() тогтооно (энд Firebase token байхгүй). Entry-үүд (api/consult-admin.js, api/consult-google.js)
// импортлогдоход сүлжээ, env шаардахгүй. Google, Firestore = хуурамч. Сүлжээгүй. Бүх хаяг ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { consultConfig, consultStatus } from '../../api/_lib/config.js';
import { createFirestore } from '../../api/_lib/firestore.js';
import { CALLBACK_RESULTS, createConsultGoogleCallback, readCookie } from '../../api/_lib/consult/google-callback.js';
import { ConnectError, createGoogleConnection, OAUTH_DOC, STATE_COOKIE } from '../../api/_lib/consult/google-oauth.js';
import { createFakeFirestore } from './_fake-firestore.mjs';
import { createFakeGoogle, FAKE_CLIENT_ID, FAKE_CLIENT_SECRET } from './_fake-google.mjs';

const T0 = Date.parse('2026-12-26T02:00:00Z');
const SENDER = 'sales.skinaid@gmail.com';

function env() {
  const clock = { t: T0 };
  const now = () => clock.t;
  const ffs = createFakeFirestore();
  const fs = createFirestore({ projectId: 'skinaid-mn', getAccessToken: async () => 'fake-firestore-token', fetchImpl: ffs.fetchImpl });
  const g = createFakeGoogle({ now });
  const google = createGoogleConnection({ fs, config: { clientId: FAKE_CLIENT_ID, clientSecret: FAKE_CLIENT_SECRET, tokenKey: 'k'.repeat(40) }, fetchImpl: g.fetchImpl, now });
  const logs = [];
  const GET = createConsultGoogleCallback({ google, log: (m) => logs.push(m) });
  return { clock, ffs, g, google, logs, GET };
}
async function begin(e) {
  const s = await e.google.start({ by: 'hello@skinaid.mn' });
  return { state: new URL(s.url).searchParams.get('state'), cookie: s.cookie };
}
const url = (q) => `https://www.skinaid.mn/api/consult-google?${new URLSearchParams(q)}`;
const call = (e, q, cookie) => e.GET(new Request(url(q), { headers: cookie === undefined ? {} : { cookie } }));
const CLEARED = `${STATE_COOKIE}=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax`;
function check(res, result) {
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), `/admin/?google=${result}#/consult`);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(res.headers.get('set-cookie'), CLEARED, 'cookie арилна');
}

test('readCookie: нэрээр нь яг таарсан утга; өөр нэр, төстэй нэр, хоосон толгой → хоосон', () => {
  assert.equal(readCookie('a=1; __Host-consult_oauth=abc123; b=2', STATE_COOKIE), 'abc123');
  assert.equal(readCookie('__Host-consult_oauth=abc', STATE_COOKIE), 'abc');
  assert.equal(readCookie(' __Host-consult_oauth = abc ', STATE_COOKIE), 'abc');
  assert.equal(readCookie('x__Host-consult_oauth=evil; __Host-consult_oauth_2=evil', STATE_COOKIE), '');
  assert.equal(readCookie('__Host-consult_oauth=a=b=c', STATE_COOKIE), 'a=b=c');
  for (const none of ['', null, undefined, 'novalue', '=x', ';;;']) assert.equal(readCookie(none, STATE_COOKIE), '');
});

test('амжилттай: илгээх хаяг холбогдож admin руу буцна (?google=ok); хаягт код, state, token орохгүй', async () => {
  const e = env();
  const s = await begin(e);
  const res = await call(e, { state: s.state, code: e.g.issueCode({ email: SENDER }), scope: 'email openid', authuser: '0', prompt: 'consent' }, `other=1; ${STATE_COOKIE}=${s.cookie}`);
  check(res, 'ok');
  assert.equal(e.ffs.read(OAUTH_DOC).email, SENDER);
  assert.deepEqual(e.logs, []);
  assert.ok(!/state=|code=|ya29|4\//.test(res.headers.get('location')));
});

test('татгалзал бүр → admin руу тогтмол кодтой буцна; юу ч хадгалахгүй; логт код л', async () => {
  const e = env();
  const s = await begin(e);
  const cookie = `${STATE_COOKIE}=${s.cookie}`;
  // Эзэмшигч Google-ийн дэлгэц дээр «Цуцлах» дарсан; Google өөр алдаа буцаасан (дурын текст хаягт орохгүй)
  check(await call(e, { error: 'access_denied', state: s.state }, cookie), 'denied');
  check(await call(e, { error: '<script>alert(1)</script>&google=ok', state: s.state }, cookie), 'google');
  // cookie-гүй (өөр хөтөч / халдагчийн илгээсэн холбоос), state буруу, код алга
  check(await call(e, { state: s.state, code: e.g.issueCode({ email: SENDER }) }), 'browser');
  check(await call(e, { state: s.state, code: e.g.issueCode({ email: SENDER }) }, `${STATE_COOKIE}=${'f'.repeat(64)}`), 'browser');
  check(await call(e, { state: 'forged', code: e.g.issueCode({ email: SENDER }) }, cookie), 'bad_state');
  check(await call(e, { code: e.g.issueCode({ email: SENDER }) }, cookie), 'bad_state');
  check(await call(e, { state: s.state }, cookie), 'bad_code');
  check(await call(e, {}, cookie), 'bad_state');
  // Өөр хаяг
  check(await call(e, { state: s.state, code: e.g.issueCode({ email: 'busad@example.com' }) }, cookie), 'wrong_account');
  // state хэрэглэгдсэн
  check(await call(e, { state: s.state, code: e.g.issueCode({ email: SENDER }) }, cookie), 'used');
  // Хугацаа дууссан
  const s2 = await begin(e);
  e.clock.t = T0 + 11 * 60_000;
  check(await call(e, { state: s2.state, code: e.g.issueCode({ email: SENDER }) }, `${STATE_COOKIE}=${s2.cookie}`), 'expired');
  assert.equal(e.ffs.read(OAUTH_DOC), null);
  assert.deepEqual(e.logs, [
    '[consult] google: зөвшөөрөл олгогдсонгүй (denied)', '[consult] google: зөвшөөрөл олгогдсонгүй (google)',
    ...['browser', 'browser', 'bad_state', 'bad_state', 'bad_code', 'bad_state', 'wrong_account', 'used', 'expired'].map((c) => `[consult] google: холболт татгалзсан (${c})`),
  ]);
  assert.ok(!/@|script|ya29|https?:/.test(e.logs.join('\n')));
});

test('finish() ямар ч алдаа шидсэн хаягт ЗӨВХӨН хаалттай жагсаалтын код орно (танихгүй код, дотоод алдаа → error)', async () => {
  const seen = [];
  for (const thrown of [new ConnectError('scopes'), new ConnectError('no_refresh'), new ConnectError('client'), new ConnectError('exchange'), new ConnectError('identity'), new ConnectError('store'), new ConnectError('not_configured'),
    new ConnectError('ok'), new ConnectError('<b>x</b>'), new ConnectError('unknown_code'), new TypeError('boom zochin@example.com'), 'string', null]) {
    const logs = [];
    const GET = createConsultGoogleCallback({ google: { finish: async () => { throw thrown; } }, log: (m) => logs.push(m) });
    const res = await GET(new Request(url({ state: 'x', code: 'y' })));
    const result = new URL(res.headers.get('location'), 'https://www.skinaid.mn').searchParams.get('google');
    assert.ok(CALLBACK_RESULTS.includes(result), String(result));
    seen.push(result);
    assert.equal(res.headers.get('location'), `/admin/?google=${result}#/consult`);
    assert.ok(!/@|boom|<b>/.test(logs.join('')));
  }
  // Алдааны замаас «ok» (амжилт) хэзээ ч гарахгүй; танихгүй код, дотоод алдаа → error
  assert.deepEqual(seen, ['scopes', 'no_refresh', 'client', 'exchange', 'identity', 'store', 'not_configured', 'error', 'error', 'error', 'error', 'error', 'error']);
  // Буруу хаягтай хүсэлт (URL задрахгүй) ч 302
  const GET = createConsultGoogleCallback({ google: { finish: async () => ({}) }, log: () => {} });
  const res = await GET({ url: 'not a url', headers: new Headers() });
  assert.equal(res.headers.get('location'), '/admin/?google=error#/consult');
  assert.deepEqual([...CALLBACK_RESULTS].sort(), [...new Set(CALLBACK_RESULTS)].sort(), 'давхардалгүй');
});

test('entry (api/consult-admin.js, api/consult-google.js): импорт нь сүлжээ, env шаардахгүй; буруу арга → 405; хамгаалалттай', async () => {
  const admin = await import('../../api/consult-admin.js');
  assert.deepEqual(Object.keys(admin).sort(), ['GET', 'POST']);
  const g = admin.GET();
  assert.equal(g.status, 405);
  assert.equal(g.headers.get('allow'), 'POST');
  assert.equal(g.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await g.json(), { ok: false, error: 'method' });
  const p = await admin.POST(new Request('https://www.skinaid.mn/api/consult-admin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"action":"state"}' }));
  assert.equal(p.status, 403);
  assert.deepEqual(await p.json(), { ok: false, error: 'origin' });

  const cb = await import('../../api/consult-google.js');
  assert.deepEqual(Object.keys(cb).sort(), ['GET', 'POST']);
  const m = cb.POST();
  assert.equal(m.status, 405);
  assert.equal(m.headers.get('allow'), 'GET');
  // Тохируулаагүй орчинд (тест): буцах хаяг Google, Firestore руу хандалгүй «тохиргоо дутуу» гэж буцна
  const r = await cb.GET(new Request('https://www.skinaid.mn/api/consult-google?state=x&code=y'));
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), '/admin/?google=not_configured#/consult');
});

test('config: consultConfig буруу хэлбэрийн утгыг «тохируулаагүй» гэж үзнэ; consultStatus зөвхөн boolean (утга биш)', () => {
  const good = { GOOGLE_OAUTH_CLIENT_ID: ` ${FAKE_CLIENT_ID} `, GOOGLE_OAUTH_CLIENT_SECRET: FAKE_CLIENT_SECRET, CONSULT_TOKEN_KEY: 'k'.repeat(48) };
  assert.deepEqual(consultConfig(good), { clientId: FAKE_CLIENT_ID, clientSecret: FAKE_CLIENT_SECRET, tokenKey: 'k'.repeat(48) });
  assert.deepEqual(consultConfig({}), { clientId: '', clientSecret: '', tokenKey: '' });
  for (const [k, bad] of [
    ['GOOGLE_OAUTH_CLIENT_ID', 'client-secret-pasted-into-id-field'], ['GOOGLE_OAUTH_CLIENT_ID', `"${FAKE_CLIENT_ID}"`], ['GOOGLE_OAUTH_CLIENT_ID', 'x.apps.googleusercontent.com.evil.example'],
    ['GOOGLE_OAUTH_CLIENT_SECRET', 'short'], ['GOOGLE_OAUTH_CLIENT_SECRET', 'has space inside the secret value'], ['GOOGLE_OAUTH_CLIENT_SECRET', 'кирилл-нууц-үг-0123456789'],
    ['CONSULT_TOKEN_KEY', 'k'.repeat(31)], ['CONSULT_TOKEN_KEY', `${'k'.repeat(20)} ${'k'.repeat(20)}`], ['CONSULT_TOKEN_KEY', 'k'.repeat(201)],
  ]) {
    const c = consultConfig({ ...good, [k]: bad });
    const field = { GOOGLE_OAUTH_CLIENT_ID: 'clientId', GOOGLE_OAUTH_CLIENT_SECRET: 'clientSecret', CONSULT_TOKEN_KEY: 'tokenKey' }[k];
    assert.equal(c[field], '', `${k}=${bad}`);
  }
  const s = consultStatus(good);
  assert.deepEqual(s, { clientId: true, clientSecret: true, tokenKey: true, serverAuth: false, photos: false });
  assert.deepEqual(consultStatus({}), { clientId: false, clientSecret: false, tokenKey: false, serverAuth: false, photos: false });
  assert.equal(consultStatus({ ...good, FIREBASE_SERVICE_ACCOUNT: '{"x":1}' }).serverAuth, true);
  assert.ok(Object.values(s).every((v) => typeof v === 'boolean'));
});
