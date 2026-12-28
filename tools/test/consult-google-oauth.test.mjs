// «Онлайн үзлэг» — урилга илгээх Google хаягийн холболт (api/_lib/consult/google-oauth.js): зөвшөөрлийн урсгалыг эхлүүлэх,
// буцаж ирэхэд шалгах (гарын үсэгтэй, 10 минутын, нэг удаагийн `state` + хөтчийн cookie + ЗӨВХӨН илгээх хаяг + хоёр зөвшөөрөл),
// refresh token-ийг шифрлэж хадгалах, богино хугацааны token авах, тасарсныг тэмдэглэх, салгах.
// Google = санах ойн хуурамч (_fake-google.mjs), Firestore = хуурамч REST (_fake-firestore.mjs). Сүлжээгүй. Бүх хаяг, token ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createFirestore, encodeFields } from '../../api/_lib/firestore.js';
import { deriveKey, open, sha256hex, sign } from '../../api/_lib/consult/crypto.js';
import { GoogleError } from '../../api/_lib/consult/google-http.js';
import {
  CACHE_RECHECK_MS, CONSULT_REDIRECT_URI, CONSULT_SCOPES, ConnectError, createGoogleConnection, GOOGLE_AUTH_URL, GOOGLE_REVOKE_URL, GOOGLE_TOKEN_URL, makeState, OAUTH_DOC,
  PENDING_DOC, readIdToken, readState, REQUIRED_SCOPES, SCOPE_CALENDAR_EVENTS, SCOPE_GMAIL_SEND, SCOPE_MEET_SETTINGS, STATE_COOKIE, STATE_TTL_MS,
} from '../../api/_lib/consult/google-oauth.js';
import { CONSULT_SENDER_EMAIL } from '../../api/_lib/consult/texts.js';
import { createFakeFirestore } from './_fake-firestore.mjs';
import { createFakeGoogle, FAKE_CLIENT_ID, FAKE_CLIENT_SECRET } from './_fake-google.mjs';

const T0 = Date.parse('2026-12-26T02:00:00Z');   // УБ 10:00
const KEY = 'k'.repeat(40);
const SENDER = CONSULT_SENDER_EMAIL;
const OTHER = 'busad.hun@example.com';
const HEX64 = /^[0-9a-f]{64}$/;
/** Манай түлхүүрээр ЗӨВ гарын үсэг зурсан дурын агуулга (агуулгын хэлбэрийн шалгалтыг тусад нь шалгахад) */
const signedState = (key, payload) => `v1.${payload}.${sign(key, `oauth-state.v1.${payload}`)}`;

function env({ tokenKey = KEY, clientSecret = FAKE_CLIENT_SECRET, clientId = FAKE_CLIENT_ID, shared } = {}) {
  const clock = shared?.clock ?? { t: T0 };
  const now = () => clock.t;
  const ffs = shared?.ffs ?? createFakeFirestore();
  const fs = createFirestore({ projectId: 'skinaid-mn', getAccessToken: async () => 'fake-firestore-token', fetchImpl: ffs.fetchImpl });
  const g = shared?.g ?? createFakeGoogle({ now });
  const config = { clientId, clientSecret, tokenKey };
  const google = createGoogleConnection({ fs, config, fetchImpl: g.fetchImpl, now });
  return { clock, now, ffs, fs, g, config, google };
}
async function begin(e, by = 'hello@skinaid.mn') {
  const s = await e.google.start({ by });
  return { ...s, state: new URL(s.url).searchParams.get('state') };
}
/** Бүтэн урсгал: эхлүүлэх → Google «зөвшөөрөв» → буцаж ирэх */
async function connect(e, grant = {}) {
  const s = await begin(e);
  return e.google.finish({ state: s.state, code: e.g.issueCode({ email: SENDER, ...grant }), cookie: s.cookie });
}
const outcome = async (p) => { try { await p; } catch (e) { return e instanceof ConnectError ? e.code : e instanceof GoogleError ? `google:${e.kind}${e.reason ? `:${e.reason}` : ''}` : `other:${e.name}:${e.message}`; } return 'ok'; };
const tokenCalls = (e) => e.g.calls.filter((c) => c.url === GOOGLE_TOKEN_URL);
const revokeCalls = (e) => e.g.calls.filter((c) => c.url === GOOGLE_REVOKE_URL);
const stored = (e) => e.ffs.read(OAUTH_DOC);

// ── state, ID token (цэвэр функц) ────────────────────────────────────────────────

test('state: гарын үсэгтэй; өөрчилсөн агуулга, өөр түлхүүр, буруу хэлбэрийг хүлээж авахгүй', () => {
  const key = deriveKey(KEY, 'oauth-state');
  const v = { nonce: 'a'.repeat(64), exp: T0 + STATE_TTL_MS, cookieHash: 'b'.repeat(64) };
  const s = makeState(key, v);
  assert.match(s, /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/);
  assert.ok(s.length < 400, 'хаягт багтах урт');
  assert.deepEqual(readState(key, s), v);
  const [ver, payload, sig] = s.split('.');
  // Агуулгыг сольсон (хугацааг уртасгасан) — гарын үсэг таарахгүй
  const forged = Buffer.from(JSON.stringify({ n: v.nonce, e: v.exp + 86_400_000, c: v.cookieHash })).toString('base64url');
  assert.equal(readState(key, [ver, forged, sig].join('.')), null);
  assert.equal(readState(deriveKey('z'.repeat(40), 'oauth-state'), s), null, 'өөр эх түлхүүр');
  assert.equal(readState(deriveKey(KEY, 'oauth-refresh'), s), null, 'өөр зориулалтын түлхүүр');
  for (const bad of ['', 'v1', `v2.${payload}.${sig}`, `${ver}.${payload}`, `${ver}.${payload}.${sig}.x`, `${ver}.${payload}.${sig.slice(0, -2)}`, null, undefined, 7, {}, [s], 'x'.repeat(700)]) {
    assert.equal(readState(key, bad), null, String(bad).slice(0, 30));
  }
  // Гарын үсэг зөв ч агуулгын хэлбэр буруу (манай түлхүүрээр өөр зүйлд зурсан) → үгүй
  for (const p of [{ n: 'short', e: v.exp, c: v.cookieHash }, { n: v.nonce, e: 'x', c: v.cookieHash }, { n: v.nonce, e: v.exp }, []]) {
    const pl = Buffer.from(JSON.stringify(p)).toString('base64url').padEnd(20, 'A');
    assert.equal(readState(key, signedState(key, pl)), null);
  }
});

test('readIdToken: aud = манай client, iss = Google, хугацаа дуусаагүй, и-мэйлтэй бол л; хаягийг жижиг үсгээр', () => {
  const tok = (c) => `${Buffer.from('{"alg":"RS256"}').toString('base64url')}.${Buffer.from(JSON.stringify(c)).toString('base64url')}.sig`;
  const base = { aud: FAKE_CLIENT_ID, iss: 'https://accounts.google.com', exp: Math.floor(T0 / 1000) + 3600, email: 'Sales.SkinAid@Gmail.com', email_verified: true };
  assert.deepEqual(readIdToken(tok(base), FAKE_CLIENT_ID, T0), { email: 'sales.skinaid@gmail.com', verified: true });
  assert.deepEqual(readIdToken(tok({ ...base, iss: 'accounts.google.com' }), FAKE_CLIENT_ID, T0), { email: 'sales.skinaid@gmail.com', verified: true });
  // email_verified яг `true` биш бол баталгаажаагүй
  for (const ev of [false, 'true', 1, undefined]) assert.equal(readIdToken(tok({ ...base, email_verified: ev }), FAKE_CLIENT_ID, T0).verified, false);
  for (const bad of [
    { ...base, aud: 'other-client.apps.googleusercontent.com' }, { ...base, aud: [FAKE_CLIENT_ID] }, { ...base, iss: 'https://evil.example.com' },
    { ...base, exp: Math.floor(T0 / 1000) - 120 }, { ...base, exp: 'x' }, { ...base, email: '' }, { ...base, email: 7 }, { ...base, email: `${'a'.repeat(250)}@x.mn` },
  ]) assert.equal(readIdToken(tok(bad), FAKE_CLIENT_ID, T0), null, JSON.stringify(bad).slice(0, 60));
  for (const junk of ['', 'a.b', 'a.b.c.d', 'a.!!.c', `a.${Buffer.from('not json').toString('base64url')}.c`, `a.${Buffer.from('null').toString('base64url')}.c`, null, undefined, 5]) {
    assert.equal(readIdToken(junk, FAKE_CLIENT_ID, T0), null, String(junk));
  }
});

// ── start ───────────────────────────────────────────────────────────────

test('start: Google-ийн зөвшөөрлийн хаяг (offline, consent, хоёр зөвшөөрөл, илгээх хаягийн сануулга); серверт nonce-ийн HASH л; cookie тусдаа', async () => {
  const e = env();
  const s = await begin(e, 'hello@skinaid.mn');
  const u = new URL(s.url);
  assert.equal(`${u.origin}${u.pathname}`, GOOGLE_AUTH_URL);
  assert.deepEqual(Object.fromEntries([...u.searchParams].filter(([k]) => k !== 'state')), {
    client_id: FAKE_CLIENT_ID, redirect_uri: CONSULT_REDIRECT_URI, response_type: 'code', scope: CONSULT_SCOPES.join(' '), access_type: 'offline', prompt: 'consent',
    login_hint: SENDER,
  });
  assert.deepEqual(CONSULT_SCOPES, ['openid', 'email', SCOPE_CALENDAR_EVENTS, SCOPE_GMAIL_SEND]);
  assert.deepEqual(REQUIRED_SCOPES, [SCOPE_CALENDAR_EVENTS, SCOPE_GMAIL_SEND], 'шуудан УНШИХ, календарийг бүхэлд нь удирдах зөвшөөрөл хүсэхгүй');
  assert.equal(CONSULT_REDIRECT_URI, 'https://www.skinaid.mn/api/consult-google');
  assert.ok(!s.url.includes(FAKE_CLIENT_SECRET) && !s.url.includes(KEY), 'нууц утга хаягт орохгүй');
  assert.match(s.cookie, HEX64);
  assert.equal(s.maxAgeS, 600);
  assert.equal(STATE_COOKIE, '__Host-consult_oauth');
  const st = readState(deriveKey(KEY, 'oauth-state'), s.state);
  assert.equal(st.exp, T0 + STATE_TTL_MS);
  assert.equal(st.cookieHash, sha256hex(s.cookie));
  assert.notEqual(st.nonce, s.cookie);
  // Серверийн баримт: nonce-ийн hash, хугацаа, эхлүүлсэн admin — nonce, cookie, state өөрөө БАЙХГҮЙ
  const p = e.ffs.read(PENDING_DOC);
  assert.deepEqual(Object.keys(p).sort(), ['at', 'by', 'exp', 'nonceHash']);
  assert.equal(p.nonceHash, sha256hex(st.nonce));
  assert.equal(p.by, 'hello@skinaid.mn');
  assert.equal(p.exp, T0 + STATE_TTL_MS);
  const raw = JSON.stringify(e.ffs.calls);
  assert.ok(!raw.includes(st.nonce) && !raw.includes(s.cookie) && !raw.includes(s.state));
  assert.equal(e.g.calls.length, 0, 'эхлүүлэхэд Google рүү серверээс хүсэлт явахгүй');
  // Дахин эхлүүлбэл шинэ nonce, шинэ cookie
  const s2 = await begin(e);
  assert.notEqual(s2.cookie, s.cookie);
  assert.notEqual(s2.state, s.state);
});

test('start: Vercel-ийн гурван утгын аль нэг дутуу → not_configured, юу ч бичихгүй', async () => {
  for (const miss of [{ clientId: '' }, { clientSecret: '' }, { tokenKey: '' }]) {
    const e = env(miss);
    assert.equal(e.google.configured(), false);
    assert.equal(await outcome(e.google.start({ by: 'x' })), 'google:not_configured');
    assert.equal(e.ffs.calls.length, 0);
    assert.equal(await outcome(e.google.finish({ state: 'x', code: 'y', cookie: 'z' })), 'not_configured');
    assert.equal(await outcome(e.google.getAccessToken()), 'google:not_configured');
  }
  assert.equal(env().google.configured(), true);
});

// ── finish ──────────────────────────────────────────────────────────────

test('finish (амжилттай): илгээх хаяг холбогдоно; refresh token ШИФРЛЭГДЭЖ хадгалагдана (Firestore-д задгай token, нууц алга)', async () => {
  const e = env();
  const r = await connect(e);
  assert.deepEqual(r, { email: SENDER });
  const d = stored(e);
  assert.deepEqual(Object.keys(d).sort(), ['broken', 'by', 'connectedAt', 'email', 'enc', 'refreshExpiresAt', 'scopes', 'v']);
  assert.equal(d.refreshExpiresAt, null, 'хугацаагүй зөвшөөрөл');
  assert.equal(d.v, 1);
  assert.equal(d.email, SENDER);
  assert.equal(d.by, 'hello@skinaid.mn');
  assert.equal(d.broken, false);
  assert.deepEqual(d.scopes, [...REQUIRED_SCOPES]);
  assert.equal(d.connectedAt.getTime(), T0);
  assert.match(d.enc, /^v1\./);
  const [refreshToken] = [...e.g.refresh.keys()];
  assert.equal(open(deriveKey(KEY, 'oauth-refresh'), d.enc, OAUTH_DOC), refreshToken, 'манай түлхүүрээр л задарна');
  // Firestore руу явсан БҮХ хүсэлтэд задгай token, client secret, эх түлхүүр, код, ID token байхгүй
  const raw = JSON.stringify(e.ffs.calls);
  for (const secret of [refreshToken, 'ya29.fake-access', FAKE_CLIENT_SECRET, KEY, '4/fake-code', 'fake-signature']) assert.ok(!raw.includes(secret), secret);
  // Кодыг token endpoint руу POST-ийн БИЕД (хаягт биш) явуулсан; нэг л хүсэлт; цуцлалт байхгүй
  assert.equal(tokenCalls(e).length, 1);
  const body = new URLSearchParams(tokenCalls(e)[0].body);
  assert.deepEqual(Object.fromEntries(body), { code: body.get('code'), client_id: FAKE_CLIENT_ID, client_secret: FAKE_CLIENT_SECRET, redirect_uri: CONSULT_REDIRECT_URI, grant_type: 'authorization_code' });
  assert.equal(tokenCalls(e)[0].method, 'POST');
  assert.equal(revokeCalls(e).length, 0);
  for (const c of e.g.calls) assert.ok(!/secret|token=|code=|ya29|1\/\//.test(c.url), `нууц утга хаягт: ${c.url}`);
  // Нэг удаагийн nonce «хэрэглэсэн» болсон (hash арилсан)
  assert.deepEqual(Object.keys(e.ffs.read(PENDING_DOC)), ['usedAt']);
  // Төлөв
  assert.deepEqual(await e.google.status(), { connected: true, broken: false, brokenReason: '', email: SENDER, connectedAt: new Date(T0).toISOString(), brokenAt: null, expiresAt: null, meetScope: false });
});

test('finish: Google ХУГАЦААТАЙ зөвшөөрөл олговол (refresh_token_expires_in — Google Cloud төсөл «Testing» горимд: 7 хоног) дуусах цагийг хадгалж, төлөвт харуулна', async () => {
  const e = env();
  await connect(e, { refreshExpiresIn: 604_799 });
  assert.equal(stored(e).refreshExpiresAt.getTime(), T0 + 604_799_000);
  assert.equal((await e.google.status()).expiresAt, new Date(T0 + 604_799_000).toISOString());
  // Тасарсан үед «хэзээ дуусах» утгагүй
  e.g.revokeAll(SENDER);
  assert.equal(await outcome(e.google.getAccessToken()), 'google:reconnect:invalid_grant');
  assert.equal((await e.google.status()).expiresAt, null);
  // «In production» болгоод дахин холбосон (талбаргүй хариу) → анхааруулга арилна
  await connect(e);
  assert.equal(stored(e).refreshExpiresAt, null);
  assert.equal((await e.google.status()).expiresAt, null);
  // Буруу хэлбэрийн утга (сөрөг, мөр, 0) = хугацаагүй гэж үзнэ
  for (const bad of [-5, '604799', 0, null, true, {}]) {
    const x = env();
    await connect(x, { refreshExpiresIn: bad });
    assert.equal(stored(x).refreshExpiresAt, null, JSON.stringify(bad));
    assert.equal((await x.google.status()).expiresAt, null);
  }
});

test('finish: state буруу / хугацаа дууссан / өөр хөтөч (cookie) / код буруу → юу ч хадгалахгүй, Google рүү хүсэлт явахгүй', async () => {
  const e = env();
  const s = await begin(e);
  const code = e.g.issueCode({ email: SENDER });
  const other = env({ tokenKey: 'z'.repeat(40) });
  const foreign = (await begin(other)).state;   // өөр түлхүүрээр гарын үсэг зурсан state
  const cases = [
    ['bad_state', { state: 'garbage', code, cookie: s.cookie }],
    ['bad_state', { state: null, code, cookie: s.cookie }],
    ['bad_state', { state: foreign, code, cookie: s.cookie }],
    ['bad_state', { state: `${s.state}x`, code, cookie: s.cookie }],
    ['browser', { state: s.state, code, cookie: '' }],
    ['browser', { state: s.state, code, cookie: undefined }],
    ['browser', { state: s.state, code, cookie: 'f'.repeat(64) }],
    ['browser', { state: s.state, code, cookie: s.cookie.toUpperCase() }],
    ['bad_code', { state: s.state, code: '', cookie: s.cookie }],
    ['bad_code', { state: s.state, code: null, cookie: s.cookie }],
    ['bad_code', { state: s.state, code: 'short', cookie: s.cookie }],
    ['bad_code', { state: s.state, code: '4/has space in it', cookie: s.cookie }],
    ['bad_code', { state: s.state, code: 'x'.repeat(3000), cookie: s.cookie }],
  ];
  for (const [want, v] of cases) assert.equal(await outcome(e.google.finish(v)), want, JSON.stringify(v).slice(0, 80));
  assert.equal(stored(e), null);
  assert.equal(e.g.calls.length, 0, 'шалгалт давахаас өмнө Google рүү юу ч явахгүй');
  assert.ok(e.ffs.read(PENDING_DOC).nonceHash, 'nonce хэрэглэгдээгүй хэвээр');
  // 10 минутын дараа: яг тэр state, cookie, код — хугацаа дууссан
  e.clock.t = T0 + STATE_TTL_MS;
  assert.equal(await outcome(e.google.finish({ state: s.state, code, cookie: s.cookie })), 'expired');
  assert.equal(e.g.calls.length, 0);
  // Хугацаандаа бол болно (өөр орчин)
  const ok = env();
  const s2 = await begin(ok);
  ok.clock.t = T0 + STATE_TTL_MS - 1;
  assert.equal(await outcome(ok.google.finish({ state: s2.state, code: ok.g.issueCode({ email: SENDER }), cookie: s2.cookie })), 'ok');
});

test('finish: state НЭГ удаагийн — дахин ашиглах, шинээр эхлүүлсний дараах хуучин state, зэрэг ирсэн хоёр хүсэлт', async () => {
  // Амжилттай холбосны дараа яг тэр state-ийг дахин
  const e = env();
  const s = await begin(e);
  assert.equal(await outcome(e.google.finish({ state: s.state, code: e.g.issueCode({ email: SENDER }), cookie: s.cookie })), 'ok');
  const before = stored(e);
  assert.equal(await outcome(e.google.finish({ state: s.state, code: e.g.issueCode({ email: SENDER }), cookie: s.cookie })), 'used');
  assert.deepEqual(stored(e), before);
  assert.equal(tokenCalls(e).length, 1, 'хоёр дахь оролдлогод код солигдоогүй');

  // Амжилтгүй (буруу хаяг) оролдлого ч state-ийг хэрэглэнэ
  const f = env();
  const fs1 = await begin(f);
  assert.equal(await outcome(f.google.finish({ state: fs1.state, code: f.g.issueCode({ email: OTHER }), cookie: fs1.cookie })), 'wrong_account');
  assert.equal(await outcome(f.google.finish({ state: fs1.state, code: f.g.issueCode({ email: SENDER }), cookie: fs1.cookie })), 'used');
  assert.equal(stored(f), null);

  // Шинээр эхлүүлбэл өмнөх state хүчингүй (серверт нэг л хүлээгдэж буй хүсэлт)
  const h = env();
  const old = await begin(h);
  const fresh = await begin(h);
  assert.equal(await outcome(h.google.finish({ state: old.state, code: h.g.issueCode({ email: SENDER }), cookie: old.cookie })), 'used');
  assert.equal(await outcome(h.google.finish({ state: fresh.state, code: h.g.issueCode({ email: SENDER }), cookie: fresh.cookie })), 'ok');

  // Зэрэг ирсэн хоёр хүсэлт (давхар даралт) — яг нэг нь амжилттай
  const c = env();
  const cs = await begin(c);
  const res = await Promise.all([1, 2].map(() => outcome(c.google.finish({ state: cs.state, code: c.g.issueCode({ email: SENDER }), cookie: cs.cookie }))));
  assert.deepEqual(res.sort(), ['ok', 'used']);
  assert.equal(tokenCalls(c).length, 1);

  // Хүлээгдэж буй баримт алга (устсан) → used
  const m = env();
  const ms = await begin(m);
  const m2 = env();   // өөр (хоосон) сан, ижил түлхүүр
  assert.equal(await outcome(m2.google.finish({ state: ms.state, code: m2.g.issueCode({ email: SENDER }), cookie: ms.cookie })), 'used');
});

test('finish: ӨӨР Google хаяг хэзээ ч холбогдохгүй — тэр хаягийн зөвшөөрлийг шууд цуцална; ажиллаж буй холболтод нөлөөлөхгүй', async () => {
  const e = env();
  await connect(e);
  const before = stored(e);
  const [goodRefresh] = [...e.g.refresh.keys()];
  // Халдагч / андуурсан хүн өөр хаягаар зөвшөөрөл өгөв
  assert.equal(await outcome(connect(e, { email: OTHER })), 'wrong_account');
  assert.deepEqual(stored(e), before, 'хадгалсан холболт хэвээр');
  assert.equal(revokeCalls(e).length, 1);
  assert.ok(new URLSearchParams(revokeCalls(e)[0].body).get('token'), 'цуцлах token биед (хаягт биш)');
  assert.deepEqual([...e.g.refresh.values()].map((v) => v.email), [SENDER], 'буруу хаягийн зөвшөөрөл Google талд үлдээгүй; илгээх хаягийнх хэвээр');
  assert.ok(e.g.refresh.has(goodRefresh));
  e.clock.t += 2 * 3_600_000;   // санах ойн token хуучирсан → хадгалсан refresh token-оор шинийг авна
  assert.match(await e.google.getAccessToken(), /^ya29\.fake-access-/);
  // Том жижиг үсэг өөр ч ижил хаяг = зөв
  assert.equal(await outcome(connect(env(), { email: 'Sales.SkinAid@GMAIL.com' })), 'ok');
  // Баталгаажаагүй гэж ирсэн ИЛГЭЭХ хаяг: хадгалахгүй, гэхдээ ЦУЦЛАХГҮЙ — цуцлалт тэр хаягийн ажиллаж буй холболтыг мөн тасалдаг
  const u = env();
  assert.equal(await outcome(connect(u, { email: SENDER, verified: false })), 'identity');
  assert.equal(stored(u), null);
  assert.equal(revokeCalls(u).length, 0);
  const w = env();
  await connect(w);
  const kept = stored(w);
  assert.equal(await outcome(connect(w, { email: SENDER, verified: false })), 'identity');
  assert.equal(revokeCalls(w).length, 0);
  assert.deepEqual(stored(w), kept);
  assert.match(await w.google.getAccessToken(), /^ya29\.fake-access-/, 'өмнөх холболт ажилласаар');
  // Төстэй хаягууд
  for (const email of ['sales.skinaid@gmail.com.evil.example', 'xsales.skinaid@gmail.com', 'sales.skinaid@googlemail.com', 'salesskinaid@gmail.com']) {
    const x = env();
    assert.equal(await outcome(connect(x, { email })), 'wrong_account', email);
    assert.equal(stored(x), null);
  }
});

test('finish: зөв хаяг боловч зөвшөөрөл дутуу / refresh token алга → хадгалахгүй, ЦУЦЛАХГҮЙ (өмнөх ажиллаж буй холболтыг тасалчихгүй)', async () => {
  const e = env();
  await connect(e);
  const before = stored(e);
  assert.equal(await outcome(connect(e, { scopes: [SCOPE_CALENDAR_EVENTS] })), 'scopes');
  assert.equal(await outcome(connect(e, { scopes: [SCOPE_GMAIL_SEND] })), 'scopes');
  assert.equal(await outcome(connect(e, { scopes: [] })), 'scopes');
  assert.equal(await outcome(connect(e, { refresh: false })), 'no_refresh');
  assert.deepEqual(stored(e), before);
  assert.equal(revokeCalls(e).length, 0, 'Google-ийн revoke тэр хаягийн зөвшөөрлийг БҮХЭЛД нь цуцалдаг тул дуудахгүй');
  e.clock.t += 2 * 3_600_000;
  assert.match(await e.google.getAccessToken(), /^ya29\./, 'өмнөх холболт ажилласаар');
  // Анхны холболт дээр ч мөн адил
  const n = env();
  assert.equal(await outcome(connect(n, { scopes: [SCOPE_CALENDAR_EVENTS] })), 'scopes');
  assert.equal(stored(n), null);
});

test('finish: Google-ийн талын алдаа — client secret буруу (client), код хүчингүй / сүлжээ (exchange), ID token алга / өөр апп-ынх (identity), хадгалалт (store)', async () => {
  const bad = env({ clientSecret: 'wrong-secret-0123456789' });
  assert.equal(await outcome(connect(bad)), 'client');
  const e = env();
  const s = await begin(e);
  assert.equal(await outcome(e.google.finish({ state: s.state, code: '4/unknown-code-123', cookie: s.cookie })), 'exchange');
  const n = env();
  n.g.failNext.push({ match: (u) => u === GOOGLE_TOKEN_URL, throw: new TypeError('fetch failed') });
  assert.equal(await outcome(connect(n)), 'exchange');
  const t = env();
  t.g.failNext.push({ match: (u) => u === GOOGLE_TOKEN_URL, throw: Object.assign(new Error('timeout'), { name: 'TimeoutError' }) });
  assert.equal(await outcome(connect(t)), 'exchange');
  assert.equal(await outcome(connect(env(), { idToken: false })), 'identity');
  assert.equal(await outcome(connect(env(), { aud: 'someone-else.apps.googleusercontent.com' })), 'identity');
  // Firestore уншигдахгүй / бичигдэхгүй
  const r = env();
  const rs = await begin(r);
  r.ffs.failNext.push({ match: (u) => u.endsWith('/consult_google/pending'), status: 503, body: { error: { code: 503, status: 'UNAVAILABLE', message: 'x' } } });
  assert.equal(await outcome(r.google.finish({ state: rs.state, code: r.g.issueCode({ email: SENDER }), cookie: rs.cookie })), 'store');
  assert.equal(tokenCalls(r).length, 0, 'nonce шалгагдаагүй бол код солихгүй');
  for (const x of [bad, e, n, t, r]) assert.equal(stored(x), null);
});

test('дахин холбох: баримт шинэчлэгдэнэ; хуучин token-ийг цуцлахгүй (цуцалбал шинэ нь ч унтарна)', async () => {
  const e = env();
  await connect(e);
  const first = stored(e);
  e.clock.t += 86_400_000;
  await connect(e);
  const second = stored(e);
  assert.notEqual(second.enc, first.enc);
  assert.equal(second.connectedAt.getTime(), T0 + 86_400_000);
  assert.equal(revokeCalls(e).length, 0);
  assert.equal(e.g.refresh.size, 2, 'Google талд хоёр token хоёулаа хүчинтэй');
  assert.equal(open(deriveKey(KEY, 'oauth-refresh'), second.enc, OAUTH_DOC), [...e.g.refresh.keys()][1], 'шинэ token хадгалагдсан');
});

// ── getAccessToken ──────────────────────────────────────────────────────────

test('getAccessToken: санах ойд кэшлэнэ; хугацаа дуусахаас 2 минутын өмнө шинэчилнэ; fresh = заавал шинээр; холбоогүй → not_connected', async () => {
  const none = env();
  assert.equal(await outcome(none.google.getAccessToken()), 'google:not_connected');
  assert.equal(none.g.calls.length, 0);

  const e = env();
  await connect(e);
  // Кодоор авсан token-ийг санахгүй: эхний дуудлага ХАДГАЛСАН refresh token-оор шинийг авна (хадгалсан нь ажиллаж байгааг батална)
  const t1 = await e.google.getAccessToken();
  assert.equal(tokenCalls(e).length, 2, 'код солих + refresh');
  assert.equal(await e.google.getAccessToken(), t1);
  assert.equal(tokenCalls(e).length, 2, 'санах ойгоос (шинэ хүсэлтгүй)');
  e.clock.t = T0 + 3599_000 - 120_000 - 1;
  assert.equal(await e.google.getAccessToken(), t1);
  e.clock.t = T0 + 3599_000 - 120_000;   // 2 минутын нөөц
  const t2 = await e.google.getAccessToken();
  assert.notEqual(t2, t1);
  assert.equal(tokenCalls(e).length, 3);
  const body = Object.fromEntries(new URLSearchParams(tokenCalls(e)[2].body));
  assert.deepEqual(Object.keys(body).sort(), ['client_id', 'client_secret', 'grant_type', 'refresh_token']);
  assert.equal(body.grant_type, 'refresh_token');
  assert.equal(body.refresh_token, [...e.g.refresh.keys()][0]);
  assert.equal(await e.google.getAccessToken(), t2);
  assert.equal(tokenCalls(e).length, 3);
  const t3 = await e.google.getAccessToken({ fresh: true });
  assert.notEqual(t3, t2);
  assert.equal(tokenCalls(e).length, 4);
  // Өөр instance (санах ой хоосон): хадгалсан refresh token-оор авна
  const other = env({ shared: e });
  assert.match(await other.google.getAccessToken(), /^ya29\./);
  assert.equal(tokenCalls(e).length, 5);
});

test('getAccessToken: санах ойн token-ийг минут тутам хадгалсан холболттой тулгана — өөр instance салгасан / дахин холбосон бол хуучин token-оор үргэлжлүүлэхгүй', async () => {
  // (а) Өөр instance «Салгах» дарсан, Google талд цуцлалт АМЖИЛТГҮЙ (token Google-д хүчинтэй хэвээр)
  const a = env();
  await connect(a);
  const b = env({ shared: a });
  const ta = await a.google.getAccessToken();
  const reads = a.ffs.calls.length;
  assert.equal(await a.google.getAccessToken(), ta);
  assert.equal(a.ffs.calls.length, reads, 'нэг минутын дотор баримтыг дахин уншихгүй');
  b.g.failNext.push({ match: (u) => u === GOOGLE_REVOKE_URL, throw: new TypeError('fetch failed') });
  assert.deepEqual(await b.google.disconnect(), { removed: true, revoked: false });
  assert.ok(a.g.access.has(ta), 'Google талд token хүчинтэй хэвээр');
  a.clock.t = T0 + CACHE_RECHECK_MS - 1;
  assert.equal(await a.google.getAccessToken(), ta, 'тулгах хугацаа болоогүй (хамгийн ихдээ нэг минут)');
  a.clock.t = T0 + CACHE_RECHECK_MS;
  const calls = tokenCalls(a).length;
  assert.equal(await outcome(a.google.getAccessToken()), 'google:not_connected');
  assert.equal(tokenCalls(a).length, calls, 'Google рүү хүсэлтгүй');
  assert.equal(await outcome(a.google.getAccessToken()), 'google:not_connected');

  // (б) Баримт хэвээр: тулгаад (нэг уншилт) үргэлжлүүлнэ, шинэ token авахгүй
  const c = env();
  await connect(c);
  const tc = await c.google.getAccessToken();
  c.clock.t = T0 + 5 * CACHE_RECHECK_MS;
  const before = [c.ffs.calls.length, tokenCalls(c).length];
  assert.equal(await c.google.getAccessToken(), tc);
  assert.deepEqual([c.ffs.calls.length, tokenCalls(c).length], [before[0] + 1, before[1]]);
  assert.equal(await c.google.getAccessToken(), tc);
  assert.equal(c.ffs.calls.length, before[0] + 1, 'тулгасны дараа дахин нэг минут итгэнэ');

  // (в) Өөр instance ДАХИН ХОЛБОСОН (шинэ баримт): хуучин token-ийг хаяж, шинэ баримтаас авна
  const d = env({ shared: c });
  await connect(d);
  c.clock.t += CACHE_RECHECK_MS;
  const tc2 = await c.google.getAccessToken();
  assert.notEqual(tc2, tc);
  assert.equal(new URLSearchParams(tokenCalls(c).at(-1).body).get('refresh_token'), [...c.g.refresh.keys()].at(-1), 'шинэ холболтын refresh token');
});

test('getAccessToken: «тулгасан» цагийг баримтыг УНШИЖ ЭХЭЛСНЭЭС тоолно — удаан token хүсэлт хуучин token-ий амьдрах хугацааг уртасгахгүй', async () => {
  const e = env();
  await connect(e);
  // Token авах хүсэлт 11 секунд үргэлжилдэг Google
  const slowFetch = async (u, i) => { if (u === GOOGLE_TOKEN_URL) e.clock.t += 11_000; return e.g.fetchImpl(u, i); };
  const slow = createGoogleConnection({ fs: e.fs, config: e.config, fetchImpl: slowFetch, now: e.now });
  const t = await slow.getAccessToken();   // баримтыг T0-д уншсан, token T0 + 11 с-д ирсэн
  assert.equal(e.clock.t, T0 + 11_000);
  e.clock.t = T0 + CACHE_RECHECK_MS - 1;
  const n = e.ffs.calls.length;
  assert.equal(await slow.getAccessToken(), t);
  assert.equal(e.ffs.calls.length, n, 'уншсанаас хойш нэг минут болоогүй — дахин уншихгүй');
  e.clock.t = T0 + CACHE_RECHECK_MS;       // token ирснээс 49 с, баримтыг УНШСАНААС 60 с
  assert.equal(await slow.getAccessToken(), t);
  assert.equal(e.ffs.calls.length, n + 1, 'баримттай дахин тулгасан');
  // Тулгалт өөрөө удсан ч мөн адил: дараагийн тулгалт УНШИЖ ЭХЭЛСНЭЭС нэг минутын дараа
  e.clock.t = T0 + 2 * CACHE_RECHECK_MS - 1;
  assert.equal(await slow.getAccessToken(), t);
  assert.equal(e.ffs.calls.length, n + 1);
  e.clock.t = T0 + 2 * CACHE_RECHECK_MS;
  assert.equal(await slow.getAccessToken(), t);
  assert.equal(e.ffs.calls.length, n + 2);
});

test('getAccessToken: түр зуурын алдаа (сүлжээ, 5xx, хоосон хариу) холболтыг «тасарсан» гэж ТЭМДЭГЛЭХГҮЙ', async () => {
  const e = env();
  await connect(e);
  e.clock.t += 2 * 3_600_000;
  e.g.failNext.push({ match: (u) => u === GOOGLE_TOKEN_URL, throw: new TypeError('fetch failed') });
  assert.equal(await outcome(e.google.getAccessToken()), 'google:network');
  e.g.failNext.push({ match: (u) => u === GOOGLE_TOKEN_URL, throw: Object.assign(new Error('t'), { name: 'TimeoutError' }) });
  assert.equal(await outcome(e.google.getAccessToken()), 'google:timeout');
  e.g.failNext.push({ match: (u) => u === GOOGLE_TOKEN_URL, status: 503, body: { error: 'temporarily_unavailable', error_description: 'x' } });
  assert.equal(await outcome(e.google.getAccessToken()), 'google:http:temporarily_unavailable');
  e.g.failNext.push({ match: (u) => u === GOOGLE_TOKEN_URL, status: 200, body: { token_type: 'Bearer' } });
  assert.equal(await outcome(e.google.getAccessToken()), 'google:bad_response');
  assert.equal(stored(e).broken, false);
  assert.equal((await e.google.status()).connected, true);
  assert.match(await e.google.getAccessToken(), /^ya29\./, 'дараагийн оролдлого амжилттай');
});

test('getAccessToken: зөвшөөрөл цуцлагдсан / нууц үг солигдсон (invalid_grant) → «тасарсан» тэмдэг + reconnect; дахин холбоход арилна', async () => {
  const e = env();
  await connect(e);
  e.g.revokeAll(SENDER);
  e.clock.t += 2 * 3_600_000;
  assert.equal(await outcome(e.google.getAccessToken()), 'google:reconnect:invalid_grant');
  const d = stored(e);
  assert.equal(d.broken, true);
  assert.equal(d.brokenReason, 'invalid_grant');
  assert.equal(d.brokenAt.getTime(), e.clock.t);
  assert.ok(d.enc && d.email === SENDER, 'бусад талбар хэвээр');
  assert.deepEqual(await e.google.status(), { connected: false, broken: true, brokenReason: 'invalid_grant', email: SENDER, connectedAt: new Date(T0).toISOString(), brokenAt: new Date(e.clock.t).toISOString(), expiresAt: null, meetScope: false });
  assert.equal(await outcome(e.google.getAccessToken()), 'google:reconnect:invalid_grant', 'дахин оролдоход мөн адил');
  // Дахин холбоно
  await connect(e);
  assert.equal(stored(e).broken, false);
  assert.equal(stored(e).brokenReason, undefined);
  assert.equal((await e.google.status()).connected, true);
  assert.match(await e.google.getAccessToken(), /^ya29\./);
});

test('getAccessToken: «тасарсан» тэмдэгтэй ч Google token өгвөл (түр алдаа байсан) тэмдгийг арилгана', async () => {
  const e = env();
  await connect(e);
  const d = stored(e);
  e.ffs.seed(OAUTH_DOC, { ...d, broken: true, brokenReason: 'invalid_grant', brokenAt: new Date(T0) }, encodeFields);
  assert.equal((await e.google.status()).broken, true);
  const fresh = env({ shared: e });   // санах ой хоосон instance
  assert.match(await fresh.google.getAccessToken(), /^ya29\./);
  assert.equal(stored(e).broken, false);
  assert.equal(stored(e).brokenAt, undefined);
  assert.equal(stored(e).enc, d.enc);
});

test('getAccessToken: нууцлалын түлхүүр солигдсон (шифр задрахгүй) → reconnect/bad_seal, «тасарсан» тэмдэг; Google рүү хүсэлт явахгүй', async () => {
  const e = env();
  await connect(e);
  const rotated = env({ tokenKey: 'r'.repeat(40), shared: e });
  const n = e.g.calls.length;
  assert.equal(await outcome(rotated.google.getAccessToken()), 'google:reconnect:bad_seal');
  assert.equal(e.g.calls.length, n);
  assert.equal(stored(e).broken, true);
  assert.equal(stored(e).brokenReason, 'bad_seal');
  // Гэмтсэн баримт
  const c = env();
  c.ffs.seed(OAUTH_DOC, { v: 1, enc: 'v1.AAAA.BBBB.CCCC', email: SENDER, broken: false }, encodeFields);
  assert.equal(await outcome(c.google.getAccessToken()), 'google:reconnect:bad_seal');
  const empty = env();
  empty.ffs.seed(OAUTH_DOC, { v: 1, enc: '', email: SENDER }, encodeFields);
  assert.equal(await outcome(empty.google.getAccessToken()), 'google:not_connected');
  assert.equal((await empty.google.status()).connected, false);
});

test('status: Vercel дээрх утга дутуу бол зөвшөөрөл нь хадгалаастай байсан ч «холбогдсон» гэхгүй — сайт урилгагүй зарах байсан', async () => {
  const e = env();
  await connect(e);
  for (const over of [{ clientId: '' }, { clientSecret: '' }, { tokenKey: '' }]) {
    const x = env({ ...over, shared: e });
    assert.deepEqual([(await x.google.status()).connected, (await x.google.status()).email], [false, SENDER], JSON.stringify(over));
  }
  assert.equal((await env({ shared: e }).google.status()).connected, true, 'утгыг буцааж оруулмагц дахин холбохгүйгээр сэргэнэ');
});

// ── Заавал биш зөвшөөрөл: Meet-ийн нэвтрэх дүрэм ─────────────────────────────────────

test('Meet-ийн нэмэлт зөвшөөрөл: зөвхөн start({ meet: true }) үед хүснэ; олгосон бол хадгалж, төлөвт харуулна; чагтлаагүй бол холболт хэвийн', async () => {
  assert.equal(SCOPE_MEET_SETTINGS, 'https://www.googleapis.com/auth/meetings.space.settings');
  assert.ok(!CONSULT_SCOPES.includes(SCOPE_MEET_SETTINGS) && !REQUIRED_SCOPES.includes(SCOPE_MEET_SETTINGS));
  const e = env();
  const scopeOf = async (v) => new URL((await e.google.start(v)).url).searchParams.get('scope').split(' ');
  // Ердийн холболт (мөн тодорхой true биш бүх утга) нэмэлт зөвшөөрөл хүсэхгүй
  for (const v of [{ by: 'a' }, { by: 'a', meet: false }, { by: 'a', meet: 'true' }, { by: 'a', meet: 1 }]) assert.deepEqual(await scopeOf(v), [...CONSULT_SCOPES], JSON.stringify(v));
  assert.deepEqual(await scopeOf({ by: 'a', meet: true }), [...CONSULT_SCOPES, SCOPE_MEET_SETTINGS]);
  // Гурвууланг нь олгосон
  await connect(e, { scopes: [...REQUIRED_SCOPES, SCOPE_MEET_SETTINGS, 'https://www.googleapis.com/auth/drive'] });
  assert.deepEqual(stored(e).scopes, [...REQUIRED_SCOPES, SCOPE_MEET_SETTINGS], 'мэдэхгүй зөвшөөрлийг бүртгэхгүй');
  assert.equal((await e.google.status()).meetScope, true);
  // Нэмэлт зөвшөөрлийг чагтлаагүй: холболт амжилттай, зөвхөн тэр боломж алга
  await connect(e);
  assert.deepEqual(stored(e).scopes, [...REQUIRED_SCOPES]);
  const s = await e.google.status();
  assert.deepEqual([s.connected, s.meetScope], [true, false]);
  // Заавал зөвшөөрөл дутуу бол нэмэлт нь байсан ч холбохгүй
  assert.equal(await outcome(connect(e, { scopes: [REQUIRED_SCOPES[0], SCOPE_MEET_SETTINGS] })), 'scopes');
});

// ── disconnect, status ────────────────────────────────────────────────────────

test('disconnect: Google талд цуцалж (token биед), баримтыг устгана; санах ойн token ч арилна', async () => {
  const e = env();
  await connect(e);
  await e.google.getAccessToken();
  const [refreshToken] = [...e.g.refresh.keys()];
  assert.deepEqual(await e.google.disconnect(), { removed: true, revoked: true });
  assert.equal(stored(e), null);
  assert.equal(revokeCalls(e).length, 1);
  assert.equal(revokeCalls(e)[0].method, 'POST');
  assert.equal(new URLSearchParams(revokeCalls(e)[0].body).get('token'), refreshToken);
  assert.equal(e.g.refresh.size + e.g.access.size, 0, 'Google талд тэр хаягийн token үлдээгүй');
  assert.equal(await outcome(e.google.getAccessToken()), 'google:not_connected', 'санах ойд үлдсэн token-оор үргэлжлүүлэхгүй');
  assert.deepEqual(await e.google.status(), { connected: false, broken: false, brokenReason: '', email: '', connectedAt: null, brokenAt: null, expiresAt: null, meetScope: false });
  assert.deepEqual(await e.google.disconnect(), { removed: false, revoked: false });
});

test('disconnect: цуцлах хүсэлтийн явцад зэрэг авсан token салгасны дараа санах ойд ҮЛДЭХГҮЙ', async () => {
  const e = env();
  await connect(e);
  let conn;
  let during = '';
  // Цуцлах хүсэлт явж байх зуур өөр хүсэлт token авна; цуцлалт өөрөө амжилтгүй (token Google талд хүчинтэй хэвээр)
  const fetchImpl = async (u, i) => {
    if (u === GOOGLE_REVOKE_URL) { during = await conn.getAccessToken(); throw new TypeError('fetch failed'); }
    return e.g.fetchImpl(u, i);
  };
  conn = createGoogleConnection({ fs: e.fs, config: e.config, fetchImpl, now: e.now });
  await conn.getAccessToken();
  assert.deepEqual(await conn.disconnect(), { removed: true, revoked: false });
  assert.match(during, /^ya29\./);
  assert.ok(e.g.access.has(during), 'тэр token Google талд хүчинтэй хэвээр');
  assert.equal(await outcome(conn.getAccessToken()), 'google:not_connected', 'нэг минут хүлээлгүй — шууд');
});

test('disconnect: Google цуцлалтыг хүлээж аваагүй / сүлжээгүй / түлхүүр солигдсон ч баримтыг устгана — revoked: false гэж мэдэгдэнэ; аль хэдийн цуцлагдсан бол revoked: true', async () => {
  const a = env();
  await connect(a);
  a.g.failNext.push({ match: (u) => u === GOOGLE_REVOKE_URL, throw: new TypeError('fetch failed') });
  assert.deepEqual(await a.google.disconnect(), { removed: true, revoked: false });
  assert.equal(stored(a), null);
  const b = env();
  await connect(b);
  b.g.revokeAll(SENDER);   // Google талд аль хэдийн цуцлагдсан → revoke 400 invalid_token = зөвшөөрөл үлдээгүй
  assert.deepEqual(await b.google.disconnect(), { removed: true, revoked: true });
  // Өөр 400 (буруу хүсэлт) / 5xx = цуцлагдсан эсэх тодорхойгүй → false
  for (const fail of [{ status: 400, body: { error: 'invalid_request' } }, { status: 400, body: {} }, { status: 503, body: { error: 'invalid_token' } }]) {
    const x = env();
    await connect(x);
    x.g.failNext.push({ match: (u) => u === GOOGLE_REVOKE_URL, ...fail });
    assert.deepEqual(await x.google.disconnect(), { removed: true, revoked: false }, JSON.stringify(fail));
  }
  const c = env();
  await connect(c);
  const rotated = env({ tokenKey: 'r'.repeat(40), shared: c });
  assert.deepEqual(await rotated.google.disconnect(), { removed: true, revoked: false });
  assert.equal(revokeCalls(c).length, 0);
  assert.equal(stored(c), null);
});
