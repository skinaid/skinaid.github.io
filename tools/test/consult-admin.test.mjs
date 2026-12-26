// Admin «Онлайн үзлэг» хуудас (admin/m-consult.js + admin/consult-lib.js + admin/index.html): серверийн гаргаж болох код бүрт
// монгол тайлбар бий, буцах хаягийн үр дүнгийн код бүрт тайлбар бий, тохиргооны мөрүүд серверийнхтэй таарна, хуудасны элемент
// бүр HTML-д бий, дэлгэцэнд innerHTML-ээр юм тавихгүй, шилжих хаяг зөвхөн Google-ийнх. Статик + цэвэр функц. Сүлжээгүй.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { consultStatus } from '../../api/_lib/config.js';
import { CALLBACK_RESULTS } from '../../api/_lib/consult/google-callback.js';
import { CONSULT_REDIRECT_URI, GOOGLE_AUTH_URL } from '../../api/_lib/consult/google-oauth.js';
import { CONSULT_SENDER_EMAIL } from '../../api/_lib/consult/texts.js';
import {
  barText, cancelResult, checkResult, CONFIG_ROWS, configOk, configRows, CONNECTED_EXPIRING, ERR, errMsg, expiring, expiryNote, gates, GOOGLE_REASON, GOOGLE_RESULT, googleInfo, googleResult, HINT,
  inviteResult, LEAVE_FIRST, maybeSent, NAV_STUCK, resultKind, sendErrMsg, TEST_STATE, testLabel,
} from '../../admin/consult-lib.js';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const MODULE = stripComments(read('admin/m-consult.js'));
const HTML = read('admin/index.html');
const API = stripComments(read('api/_lib/consult/admin-api.js'));
const MONGOLIAN = /[А-Яа-яӨөҮүЁё]{3,}/;

test('алдааны код бүрт монгол тайлбар: серверийн гаргаж болох БҮХ код (admin-api.js) + хөтчийн өөрийн кодууд', () => {
  const server = [...new Set([...API.matchAll(/\bfail\(\d{3}, '([a-z_]+)'/g)].map((m) => m[1]))].sort();
  assert.deepEqual(server, ['auth_unavailable', 'bad_emails', 'bad_json', 'bad_request', 'content_type', 'forbidden', 'google_error', 'google_unreachable', 'not_configured', 'not_connected', 'not_found', 'origin', 'reconnect', 'server_error', 'store_error', 'too_large', 'too_many', 'unauthorized']);
  // Хөтөч өөрөө зөв хүсэлт бүрдүүлдэг тул эдгээр нь хэрэглэгчид гарахгүй (гарвал ерөнхий «серверийн алдаа»)
  const internal = ['bad_json', 'bad_request', 'content_type', 'origin', 'too_large'];
  for (const code of server) {
    if (internal.includes(code)) { assert.equal(errMsg({ apiCode: code }), ERR.server_error, code); continue; }
    assert.ok(Object.hasOwn(ERR, code), `ERR-д «${code}» алга`);
    assert.match(ERR[code], MONGOLIAN, code);
  }
  for (const code of ['no_server', 'network', 'client_timeout', 'server_error']) assert.match(ERR[code], MONGOLIAN, code);
  // m-consult.js-ийн өөрөө үүсгэдэг код бүр ERR-д бий
  for (const m of MODULE.matchAll(/codeErr\('([a-z_]+)'/g)) assert.ok(Object.hasOwn(ERR, m[1]), m[1]);
  // Танихгүй / буруу код → ерөнхий тайлбар (объектын өвлөгдсөн шинж чанар руу орохгүй)
  for (const code of ['nope', 'constructor', 'toString', '__proto__', '', undefined, null, 7]) assert.equal(errMsg({ apiCode: code }), ERR.server_error, String(code));
  assert.equal(errMsg(null), ERR.server_error);
  assert.equal(errMsg(new Error('x')), ERR.server_error);
});

test('Google-ийн алдааны код → зөвлөмж; танихгүй код бол кодыг нь харуулна (хөгжүүлэгчид хэлэхэд)', () => {
  assert.equal(errMsg({ apiCode: 'google_error', body: { reason: 'accessNotConfigured' } }), GOOGLE_REASON.accessNotConfigured);
  assert.equal(errMsg({ apiCode: 'google_error', body: { reason: 'invalid' } }), GOOGLE_REASON.invalid);
  assert.equal(errMsg({ apiCode: 'google_error', body: { reason: 'someNewReason' } }), `${ERR.google_error} (someNewReason)`);
  assert.equal(errMsg({ apiCode: 'google_error', body: {} }), ERR.google_error);
  assert.equal(errMsg({ apiCode: 'google_error' }), ERR.google_error);
  assert.equal(errMsg({ apiCode: 'google_error', body: { reason: 'constructor' } }), `${ERR.google_error} (constructor)`);
  assert.equal(errMsg({ apiCode: 'reconnect', body: { reason: 'invalid_grant' } }), ERR.reconnect);
  for (const [k, v] of Object.entries(GOOGLE_REASON)) assert.match(v, MONGOLIAN, k);
});

test('буцах хаягийн үр дүн: сервер талын код бүрт (CALLBACK_RESULTS) тайлбар бий — илүү, дутуу код алга; зөвхөн «ok» амжилт', () => {
  assert.deepEqual(Object.keys(GOOGLE_RESULT).sort(), [...CALLBACK_RESULTS].sort());
  for (const code of CALLBACK_RESULTS) {
    const r = googleResult(code);
    assert.equal(r.ok, code === 'ok', code);
    assert.equal(r.text, GOOGLE_RESULT[code]);
    assert.match(r.text, MONGOLIAN, code);
  }
  // Буруу хаягаар холбосон үед АЛЬ хаягаар холбохыг нэрлэнэ (серверийн тогтмолтой ижил)
  assert.ok(GOOGLE_RESULT.wrong_account.includes(CONSULT_SENDER_EMAIL));
  // Товчны нэр төлөвөөс хамаарч «Google холбох» / «Дахин холбох» болдог тул тайлбарт тогтмол нэрээр заахгүй
  for (const [k, v] of Object.entries(GOOGLE_RESULT)) assert.ok(!v.includes('«Google холбох»'), k);
  // Хаягт гараар бичсэн дурын утга → ерөнхий алдаа (текст нь хаягаас ирэхгүй)
  for (const junk of ['<script>alert(1)</script>', 'constructor', 'OK', '', null, undefined, 1]) assert.deepEqual(googleResult(junk), { ok: false, warn: false, text: GOOGLE_RESULT.error }, String(junk));
  // Холбогдсон боловч зөвшөөрөл ХУГАЦААТАЙ: «амжилттай» гэж ногооноор хэлэхгүй — анхааруулга (алдаа ч биш)
  const timed = { connected: true, broken: false, email: CONSULT_SENDER_EMAIL, connectedAt: '2026-12-26T02:10:00.000Z', expiresAt: '2027-01-02T02:10:00.000Z' };
  assert.deepEqual(googleResult('ok', timed), { ok: false, warn: true, text: CONNECTED_EXPIRING });
  assert.match(CONNECTED_EXPIRING, /^Google холбогдлоо, гэхдээ зөвшөөрөл ХУГАЦААТАЙ/);
  assert.deepEqual(googleResult('ok', { ...timed, expiresAt: null }), { ok: true, warn: false, text: GOOGLE_RESULT.ok });
  assert.deepEqual(googleResult('ok', null), { ok: true, warn: false, text: GOOGLE_RESULT.ok });
  assert.deepEqual(googleResult('scopes', timed), { ok: false, warn: false, text: GOOGLE_RESULT.scopes }, 'алдааны кодод нөлөөлөхгүй');
});

test('төлөвийн мөр, тохиргооны мөрүүд, туршилтын үр дүн', () => {
  const full = { clientId: true, clientSecret: true, tokenKey: true, serverAuth: true };
  assert.deepEqual(barText(null), ['', false]);
  assert.equal(barText({ config: { ...full, tokenKey: false }, google: { connected: true } })[1], false, 'тохиргоо дутуу бол ногоон болохгүй');
  assert.match(barText({ config: { ...full, tokenKey: false }, google: null })[0], /Бэлтгэл дутуу/);
  assert.match(barText({ config: full, google: null })[0], /уншиж чадсангүй/);
  assert.match(barText({ config: full, google: { connected: false, broken: true } })[0], /ТАСАРСАН/);
  assert.match(barText({ config: full, google: { connected: false, broken: false } })[0], /холбогдоогүй/);
  assert.deepEqual(barText({ config: full, google: { connected: true, broken: false, email: 'sales.skinaid@gmail.com' } }), ['Google холбогдсон: sales.skinaid@gmail.com. Туршилтын урилгаар шалгахад бэлэн.', true]);
  // Тохиргооны мөр = серверийн consultStatus()-ийн түлхүүрүүд; Vercel-д оруулах нэрийг яг зөв заана
  assert.deepEqual(CONFIG_ROWS.map((r) => r[0]).sort(), Object.keys(consultStatus({})).sort());
  const names = Object.fromEntries(CONFIG_ROWS.map((r) => [r[0], r[2]]));
  assert.deepEqual([names.clientId, names.clientSecret, names.tokenKey], ['дутуу: GOOGLE_OAUTH_CLIENT_ID', 'дутуу: GOOGLE_OAUTH_CLIENT_SECRET', 'дутуу: CONSULT_TOKEN_KEY']);
  // Дөрөв дэх мөр Vercel-ийн нэг утга биш — эзэмшигч өөрөө засахгүй, хөгжүүлэгчид хэлнэ
  assert.match(names.serverAuth, /^дутуу — .*хөгжүүлэгчид хэлнэ үү$/);
  const config = stripComments(read('api/_lib/config.js'));
  for (const n of ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET', 'CONSULT_TOKEN_KEY']) assert.ok(config.includes(`'${n}'`), n);
  // Туршилтын мөрийн төлөв: серверийн readTests()-ийн төлөв бүрт шошго бий
  const states = /state: \[([^\]]+)\]\.includes\(e\.state\)/.exec(API)[1].split(',').map((s) => s.trim().replace(/'/g, ''));
  assert.deepEqual(states.sort(), Object.keys(TEST_STATE).sort());
  for (const s of states) assert.match(testLabel(s), MONGOLIAN, s);
  for (const junk of ['constructor', 'toString', '', undefined, null, 7]) assert.equal(testLabel(junk), TEST_STATE.none, String(junk));
});

test('товчнуудын түгжээ ба тайлбар: төлөв УНШААГҮЙ үед «дутуу» гэж таахгүй; төлөв уншигдаагүйг «холбогдоогүй» гэж үзэхгүй; идэвхгүй товч бүр шалтгаантай', () => {
  const full = { clientId: true, clientSecret: true, tokenKey: true, serverAuth: true };
  const on = { connected: true, broken: false, email: CONSULT_SENDER_EMAIL, connectedAt: 1 };
  // Уншаагүй (нэвтэрсний дараах эхний агшин, уншилт унасан): мөр ч үгүй, тайлбар ч үгүй, бүх товч идэвхгүй
  assert.deepEqual(configRows(null), []);
  assert.deepEqual(gates(null), { canConnect: false, canSend: false, connectHint: '', sendHint: '' });
  // Бүрэн
  assert.deepEqual(configRows({ config: full }).map((r) => [r.ok, r.note]), [[true, 'оруулсан'], [true, 'оруулсан'], [true, 'оруулсан'], [true, 'оруулсан']]);
  assert.equal(configOk({ config: full }), true);
  // Дутуу: аль утга болохыг нэрлэнэ; хоосон / буруу хэлбэрийн хариуг «бүрэн» гэж ҮЗЭХГҮЙ
  const rows = configRows({ config: { ...full, clientSecret: false, serverAuth: false } });
  assert.deepEqual(rows.map((r) => r.ok), [true, false, true, false]);
  assert.equal(rows[1].note, 'дутуу: GOOGLE_OAUTH_CLIENT_SECRET');
  for (const bad of [{}, { config: {} }, { config: null }, { config: 'x' }, { config: { ...full, tokenKey: 'yes' } }, { config: { clientId: true } }, null, undefined]) assert.equal(configOk(bad), false, JSON.stringify(bad));
  assert.deepEqual(configRows({}).map((r) => r.ok), [false, false, false, false]);

  // Тохиргоо дутуу: холбох товч идэвхгүй + шалтгаан; илгээх товчнууд идэвхгүй + шалтгаан
  let g = gates({ config: { ...full, tokenKey: false }, google: { connected: false, broken: false } });
  assert.deepEqual(g, { canConnect: false, canSend: false, connectHint: HINT.config, sendHint: HINT.needConfig });
  // Сервер холболтын төлөвийг уншиж чадаагүй (google: null): «Google-ээ холбоно уу» гэж ХЭЛЭХГҮЙ, холбох товч ч идэвхгүй
  g = gates({ config: full, google: null });
  assert.deepEqual(g, { canConnect: false, canSend: false, connectHint: HINT.unknown, sendHint: HINT.unknown });
  assert.deepEqual(gates({ config: full }), g);
  assert.deepEqual(gates({ config: full, google: 'x' }), g);
  // Холбогдоогүй
  assert.deepEqual(gates({ config: full, google: { connected: false, broken: false } }), { canConnect: true, canSend: false, connectHint: '', sendHint: HINT.needGoogle });
  // Тасарсан: «Дахин холбох» идэвхтэй, илгээх идэвхгүй
  assert.deepEqual(gates({ config: full, google: { connected: false, broken: true } }), { canConnect: true, canSend: false, connectHint: '', sendHint: HINT.broken });
  assert.equal(gates({ config: full, google: { connected: true, broken: true } }).canSend, false, 'тасарсан гэж тэмдэглэгдсэн бол илгээхгүй');
  // Холбогдсон
  assert.deepEqual(gates({ config: full, google: on }), { canConnect: true, canSend: true, connectHint: '', sendHint: '' });
  assert.equal(gates({ config: full, google: { connected: 'yes' } }).canSend, false, 'яг true л');
  for (const [k, v] of Object.entries(HINT)) assert.match(v, MONGOLIAN, k);
  assert.match(LEAVE_FIRST, MONGOLIAN);
  assert.match(NAV_STUCK, MONGOLIAN);

  // Холболтын мөр
  const when = (v) => (v ? `D${v}` : '');
  assert.deepEqual(googleInfo(null, when), ['', '']);
  assert.deepEqual(googleInfo({ connected: false }, when), ['Одоогоор холбоогүй.', '']);
  assert.deepEqual(googleInfo(on, when), [`Холбосон хаяг: ${CONSULT_SENDER_EMAIL} · D1`, '']);
  const lost = googleInfo({ connected: false, broken: true, brokenAt: 7, brokenReason: 'invalid_grant' }, when);
  assert.equal(lost[1], 'err');
  assert.match(lost[0], /^Холболт тасарсан \(D7\): зөвшөөрөл цуцлагдсан, нууц үг солигдсон эсвэл хугацаа нь дууссан\. «Дахин холбох» дарна уу\.$/);
  assert.match(googleInfo({ broken: true, brokenReason: 'bad_seal' }, when)[0], /^Холболт тасарсан: нууцлалын түлхүүр \(CONSULT_TOKEN_KEY\) солигдсон\./);
  assert.deepEqual(googleInfo({ connected: true, email: 7 }), ['Холбосон хаяг: ', '']);

  // Google ХУГАЦААТАЙ зөвшөөрөл олгосон (ихэвчлэн Google Cloud төсөл «Testing» горимд = 7 хоног): улаан анхааруулга + юу хийхийг хэлнэ;
  // төлөвийн мөр ногоон болохгүй
  const soon = { ...on, expiresAt: '2027-01-02T02:10:00.000Z' };
  assert.equal(expiring(soon), true);
  const [text, kind] = googleInfo(soon, when);
  assert.equal(kind, 'err');
  assert.equal(text, `Холбосон хаяг: ${CONSULT_SENDER_EMAIL} · D1. ${expiryNote('D2027-01-02T02:10:00.000Z')}`);
  assert.match(text, /D2027-01-02T02:10:00\.000Z хүртэл л олгосон — дараа нь холболт тасарна\..*«Testing».*«Publish app».*«Дахин холбох» дарна уу\.$/);
  const bar = barText({ config: full, google: soon });
  assert.equal(bar[1], false);
  assert.match(bar[0], /^Google холбогдсон: sales\.skinaid@gmail\.com\. АНХААР: зөвшөөрөл хугацаатай/);
  assert.equal(gates({ config: full, google: soon }).canSend, true, 'илгээх боломжтой хэвээр — зөвхөн анхааруулга');
  for (const g of [on, { ...on, expiresAt: null }, { ...on, expiresAt: '' }, { ...on, expiresAt: 'удахгүй' }, { ...on, expiresAt: 5 }, { ...soon, broken: true }, { ...soon, connected: false }, null, 'x']) assert.equal(expiring(g), false, JSON.stringify(g));
  assert.deepEqual(barText({ config: full, google: { ...on, expiresAt: 'удахгүй' } })[1], true);
});

test('туршилтын урилгын үр дүн: Meet үүссэн = ногоон; хүлээгдэж буй = ногоон + «Дахин шалгах»; Meet ҮҮСЭЭГҮЙ = УЛААН (энэ шатны гол сөрөг үр дүн)', () => {
  // Илгээсний дараа
  assert.match(inviteResult('ready'), /илгээгдлээ — Meet холбоос үүссэн/);
  assert.match(inviteResult('pending'), /илгээгдлээ\. Meet холбоос хараахан үүсээгүй.*Дахин шалгах/);
  for (const s of ['failed', 'none', undefined, 'weird']) assert.match(inviteResult(s), /ҮҮСЭЭГҮЙ.*хөгжүүлэгчид мэдэгдэнэ үү/, String(s));
  assert.deepEqual(['ready', 'pending', 'failed', 'none', undefined].map((state) => resultKind({ state })), ['ok', 'ok', 'err', 'err', 'err']);
  // «Дахин шалгах»-ын дараа
  assert.match(checkResult({ state: 'ready', cancelledAt: 0 }), /^Meet холбоос үүссэн байна\.$/);
  assert.match(checkResult({ state: 'pending' }), /хараахан үүсээгүй/);
  assert.match(checkResult({ state: 'error' }), /календарьт алга — илгээгдээгүй/);
  assert.match(checkResult({ state: 'sending' }), /календарьт алга — илгээгдээгүй/);
  assert.match(checkResult({ state: 'failed' }), /ҮҮСЭЭГҮЙ/);
  assert.match(checkResult({ state: 'ready', cancelledAt: 5 }), /цуцлагдсан/);
  assert.equal(resultKind({ state: 'ready', cancelledAt: 5 }), '', 'цуцлагдсан = саармаг өнгө');
  assert.equal(resultKind({ state: 'error' }), 'err');
  for (const junk of [null, undefined, 'x', 7]) { assert.match(checkResult(junk), /ҮҮСЭЭГҮЙ/); assert.equal(resultKind(junk), 'err'); }
  // Илгээснээс хойш удаагүй, Google-д хараахан харагдаагүй: «илгээгдээгүй» гэж яарч хэлэхгүй, саармаг өнгө
  assert.match(checkResult({ state: 'sending' }, true), /одоохондоо харагдахгүй.*дахин шалгана уу/);
  assert.equal(resultKind({ state: 'sending' }, true), '');
  assert.match(checkResult({ state: 'ready', cancelledAt: 5 }, true), /цуцлагдсан/);

  // «Урилгыг цуцлах»-ын хариу: цуцалсан = ногоон; Google-д алга (сервер цуцалсан гэж ТЭМДЭГЛЭЭГҮЙ) = «цуцлагдаагүй» гэж шударга хэлнэ
  assert.deepEqual(cancelResult({ ok: true, gone: false }), ['Туршилтын урилгыг цуцаллаа.', 'ok']);
  assert.match(cancelResult({ ok: true, gone: true })[0], /аль хэдийн устсан байжээ/);
  assert.match(cancelResult({ ok: true, already: true })[0], /аль хэдийн цуцлагдсан/);
  const early = cancelResult({ ok: true, test: { state: 'sending', cancelledAt: 0 }, early: true });
  assert.match(early[0], /одоохондоо харагдахгүй байна — цуцлагдаагүй\. .*дахин оролдоно уу\.$/);
  assert.equal(early[1], '');
  assert.deepEqual(cancelResult({ ok: true, test: { state: 'ready', cancelledAt: 0 }, early: true }), early);
  assert.deepEqual(cancelResult({ ok: true, test: { state: 'error', cancelledAt: 0 } }), ['Энэ урилга Google-ийн календарьт алга — илгээгдээгүй. Дахин илгээж үзнэ үү.', 'err']);
  // «Цуцаллаа» гэж ЗӨВХӨН сервер тодорхой хэлсэн үед: ойлгомжгүй хариуг амжилт гэж таахгүй
  for (const junk of [null, undefined, 'x', 7, {}, { ok: true }, { gone: false }, { ok: false, gone: false }, { ok: true, gone: 'false' }]) {
    const [text, kind] = cancelResult(junk);
    assert.equal(kind, 'err', JSON.stringify(junk));
    assert.match(text, /^Цуцлалтын хариу ойлгомжгүй байна\. «Дахин ачаалах» /);
  }
});

test('илгээх үйлдлийн алдаа: урилга / захидал явсан БАЙЖ БОЛЗОШГҮЙ бол «дахин оролдоно уу» гэж хэлэхгүй — эхлээд шалгуулна (давхар урилга)', () => {
  const unsure = [
    { apiCode: 'google_unreachable' }, { apiCode: 'server_error' }, { apiCode: 'network' }, { apiCode: 'client_timeout' },
    { apiCode: 'google_error', body: { status: 503, reason: 'backendError' } }, { apiCode: 'google_error', body: { status: 500 } },
    // Google 2xx хариулсан ч бие нь уншигдаагүй (сервер: bad_response → status 0) — тэмдэглэл үүссэн байж болно
    { apiCode: 'google_error', body: { status: 0, reason: '' } }, { apiCode: 'google_error', body: {} }, { apiCode: 'google_error' },
  ];
  for (const e of unsure) {
    assert.equal(maybeSent(e), true, JSON.stringify(e));
    for (const what of ['invite', 'mail']) {
      const text = sendErrMsg(e, what);
      assert.match(text, /илгээгдсэн эсэх тодорхойгүй/, JSON.stringify(e));
      assert.ok(!/дахин оролдоно уу/i.test(text), `«дахин оролдоно уу» гэж зөрчилдөж болохгүй: ${text}`);
      assert.match(text, MONGOLIAN);
    }
    assert.match(sendErrMsg(e, 'invite'), /«Дахин шалгах» дарна уу; шинэ мөр гараагүй бол илгээгдээгүй\.$/);
    assert.match(sendErrMsg(e, 'mail'), /Шуудангаа \(Spam хавтсыг ч\) шалгаад, ирээгүй бол дахин илгээнэ үү\.$/);
  }
  // Шалтгааныг зөв нэрлэнэ: Google хариулаагүй / Google 5xx / уншигдаагүй хариу / манай сервер / хөтчийн сүлжээ
  assert.match(sendErrMsg({ apiCode: 'google_unreachable' }, 'invite'), /^Google-ээс хариу ирсэнгүй\. /);
  assert.match(sendErrMsg({ apiCode: 'google_error', body: { status: 503, reason: 'backendError' } }, 'invite'), /^Google талд түр алдаа гарлаа\. /);
  assert.match(sendErrMsg({ apiCode: 'google_error', body: { status: 0, reason: '' } }, 'mail'), /^Google-ээс ойлгомжгүй хариу ирлээ\. /);
  assert.match(sendErrMsg({ apiCode: 'server_error' }, 'mail'), /^Серверийн алдаа гарлаа\. /);
  assert.match(sendErrMsg({ apiCode: 'network' }, 'invite'), /^Сүлжээний алдаа гарлаа\. /);
  assert.match(sendErrMsg({ apiCode: 'client_timeout' }, 'invite'), /^Серверээс хариу ирсэнгүй\. /);
  // Тодорхой илгээгдээгүй: ердийн тайлбар (Google 4xx-ээр татгалзсан, эсвэл хүсэлт Google руу гараагүй)
  const sure = [
    { apiCode: 'google_error', body: { status: 400, reason: 'invalid' } }, { apiCode: 'google_error', body: { status: 403, reason: 'accessNotConfigured' } },
    { apiCode: 'google_error', body: { status: 401 } }, { apiCode: 'google_error', body: { status: 429, reason: 'rateLimitExceeded' } },
    ...['not_connected', 'reconnect', 'not_configured', 'too_many', 'bad_emails', 'unauthorized', 'forbidden', 'auth_unavailable', 'store_error', 'no_server', 'not_found'].map((apiCode) => ({ apiCode })),
  ];
  for (const e of sure) {
    assert.equal(maybeSent(e), false, JSON.stringify(e));
    for (const what of ['invite', 'mail']) assert.equal(sendErrMsg(e, what), errMsg(e), JSON.stringify(e));
  }
  for (const junk of [null, undefined, {}, new Error('x'), { apiCode: 7 }]) assert.equal(maybeSent(junk), false);
});

test('admin/index.html: цэс, хуудас, m-consult.js-ийн хэрэглэдэг элемент бүр бий; админы үндсэн файлд холбогдсон', () => {
  assert.match(HTML, /<a href="#\/consult" data-nav="consult">[\s\S]{0,200}?<span class="nav__label">Онлайн үзлэг<\/span>/);
  assert.match(HTML, /<section class="view" id="view-consult" aria-labelledby="h-consult" hidden>/);
  assert.match(HTML, /<h1 id="h-consult">Онлайн үзлэг<\/h1>/);
  const ids = [...new Set([...MODULE.matchAll(/\$\('#([\w-]+)'\)/g)].map((m) => m[1]))];
  assert.ok(ids.length >= 25, `${ids.length} элемент`);
  for (const id of ids) assert.equal((HTML.match(new RegExp(`\\sid="${id}"`, 'g')) || []).length, 1, `#${id} нэг удаа байх ёстой`);
  // Дэд цэсний үсрэх цэгүүд бий
  const nav = /<nav data-sections="consult"[\s\S]*?<\/nav>/.exec(HTML)[0];
  for (const m of nav.matchAll(/data-jump="([\w-]+)"/g)) assert.ok(HTML.includes(` id="${m[1]}"`), m[1]);
  // Цэсний дүрс бий
  assert.match(HTML, /data-nav="consult"><span class="nav__ic" data-icon="video">/);
  assert.match(read('admin/ui.js'), /^\s*video: svg\(/m);
  // Хаягийн талбарууд: автоматаар бөглөх, том үсэг, зөв бичгийн засвар унтраалттай; алдааны мөртэй холбогдсон
  for (const id of ['cs-mail1', 'cs-mail2', 'cs-mail3']) assert.match(HTML, new RegExp(`<input id="${id}" type="email"[^>]*autocomplete="off"[^>]*autocapitalize="none"[^>]*aria-describedby="cs(Invite|Mail)Status"`), id);
  // Төлөв уншигдахаас өмнө ч илгээх хаяг, буцах хаяг хоосон харагдахгүй — серверийн тогтмолтой ижил анхны утга
  assert.ok(HTML.includes(`<strong id="csSender">${CONSULT_SENDER_EMAIL}</strong>`));
  assert.ok(HTML.includes(`<code id="csRedirect">${CONSULT_REDIRECT_URI}</code>`));
  // Идэвхгүй товчны шалтгаан бичих мөрүүд (текстийг m-consult.js gates()-ээс тавина)
  for (const id of ['csConnectHint', 'csInviteHint', 'csMailHint']) assert.ok(HTML.includes(`<p class="hint cs-need" id="${id}" hidden></p>`), id);
  // Фокус буцаах газар
  assert.ok(HTML.includes('<h3 class="cs-sub" id="csTestsH" tabindex="-1">'));
  // admin.js: цэсийн жагсаалт, ороход ачаалах, гарахад цэвэрлэх
  const admin = stripComments(read('admin/admin.js'));
  assert.match(admin, /const VIEWS = \[[^\]]*'consult'\]/);
  assert.match(admin, /if \(view === 'consult'\) consult\.show\(\);/);
  assert.match(admin, /consult\.teardown\(\);/);
  assert.match(admin, /import \* as consult from '\.\/m-consult\.js\?v=[0-9a-f]{8}';/);
  // Нэвтрэх үед (бусад модуль шиг) шууд ачаалахгүй — цэс рүү ороход л серверээс уншина
  assert.ok(!/consult\.load\(\)/.test(admin));
});

test('m-consult.js: дэлгэцэнд innerHTML-ээр юм тавихгүй; сервер рүү ЗӨВХӨН /api/consult-admin; шилжих хаяг ЗӨВХӨН Google-ийн зөвшөөрлийн хаяг', () => {
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/.test(MODULE));
  assert.deepEqual([...MODULE.matchAll(/fetch\(([^,)]+)/g)].map((m) => m[1].trim()), ["'/api/consult-admin'"]);
  assert.match(MODULE, /Authorization: `Bearer \$\{token\}`/);
  // Firestore-д хөтчөөс хүрэхгүй (холболтын мэдээлэл зөвхөн серверийн баримтад)
  assert.ok(!/firebase|firestore|\bdb\b|getDoc|setDoc|onSnapshot/i.test(MODULE));
  // Шилжих: серверийн өгсөн хаяг Google-ийн зөвшөөрлийн хаягаар эхэлж байвал л
  const prefix = /const GOOGLE_AUTH_PREFIX = '([^']+)';/.exec(MODULE)[1];
  assert.ok(GOOGLE_AUTH_URL.startsWith(prefix) && prefix.startsWith('https://accounts.google.com/'));
  assert.match(MODULE, /if \(typeof j\.url !== 'string' \|\| !j\.url\.startsWith\(GOOGLE_AUTH_PREFIX\)\) throw codeErr\('server_error'\);\s*location\.assign\(j\.url\);/);
  assert.equal((MODULE.match(/location\.assign\(/g) || []).length, 1);
  assert.ok(!/location\.href\s*=|window\.open\(/.test(MODULE));
  // Meet холбоос: зөвхөн meet.google.com-оор эхэлбэл л холбоос болгоно, шинэ табд, noopener
  assert.match(MODULE, /r\.meet\.startsWith\(MEET_PREFIX\)/);
  assert.match(MODULE, /const MEET_PREFIX = 'https:\/\/meet\.google\.com\/';/);
  assert.match(MODULE, /a\.rel = 'noopener noreferrer'/);
  // Буцах хаягийн үр дүнг уншаад хаягийн мөрийг цэвэрлэнэ
  assert.match(MODULE, /u\.searchParams\.delete\('google'\); history\.replaceState\(null, '', u\.pathname \+ u\.search \+ u\.hash\)/);
  // Үйлдлийн нэрс серверийнхтэй таарна
  const used = [...new Set([...MODULE.matchAll(/api\('([a-z-]+)'/g)].map((m) => m[1]))].sort();
  const served = [...API.matchAll(/case '([a-z-]+)':/g)].map((m) => m[1]).sort();
  assert.deepEqual(used, served);
  // Салгах, цуцлахын өмнө баталгаажуулна; цонхны хоёр товч ижил утгатай байж болохгүй («Цуцлах» / «Болих» хоёулаа «болих» гэж уншигдана)
  assert.equal((MODULE.match(/await dialog\(/g) || []).length, 2);
  for (const m of MODULE.matchAll(/await dialog\(\{[^}]*confirm: '([^']+)', cancel: '([^']+)'/g)) assert.ok(!['Цуцлах', 'Болих'].includes(m[1]) || m[2] !== 'Цуцлах', `${m[1]} / ${m[2]}`);
  assert.match(MODULE, /confirm: 'Урилгыг цуцлах', cancel: 'Үлдээх'/);
  assert.match(MODULE, /confirm: 'Салгах', cancel: 'Болих'/);
  // Үр дүнгийн өнгийг серверийн төлөвөөс (resultKind) авна; илгээх хоёр үйлдлийн алдааг sendErrMsg-ээр (тодорхойгүй бол шалгуулна)
  assert.match(MODULE, /kind: resultKind\(j\.test\)/);
  assert.match(MODULE, /kind: resultKind\(j\.test, j\.early === true\)/);
  assert.match(MODULE, /const \[text, kind\] = cancelResult\(await api\('test-cancel', \{ id \}\)\); return \{ text, kind \};/);
  assert.ok(!MODULE.includes('Туршилтын урилгыг цуцаллаа'), 'цуцлалтын үр дүнгийн текст зөвхөн cancelResult-д');
  // Хугацаатай зөвшөөрөл: тэмдэг ногоон «Холбогдсон» биш; буцаж ирсэн «ok»-ийг одоогийн төлөвтэй хамт үнэлнэ
  assert.match(MODULE, /const timed = state === 'ok' && expiring\(g\);/);
  assert.match(MODULE, /el\.badge\.dataset\.ub = timed \? 'wait' : state;/);
  assert.match(MODULE, /googleResult\(returned, data && data\.google\)/);
  assert.match(MODULE, /setStatus\(el\.googleStatus, text, ok \? 'ok' : warn \? '' : 'err'\);/);
  assert.match(MODULE, /api\('test-invite', \{ emails \}\);\s*\} catch \(err\) \{\s*err\.text = sendErrMsg\(err, 'invite'\);\s*throw err;/);
  assert.match(MODULE, /api\('test-mail', \{ email \}\);\s*\} catch \(err\) \{\s*err\.text = sendErrMsg\(err, 'mail'\);\s*throw err;/);
  // Давхар даралт: үйлдэл эхлүүлэх ТАВАН газар бүгд түгжээтэй (run, холбох, салгах, шалгах, цуцлах)
  assert.equal((MODULE.match(/if \(busy \|\| !session\.user\) return;/g) || []).length, 2, 'run() + холбох');
  assert.equal((MODULE.match(/if \(busy\) return;/g) || []).length, 1, 'салгах');
  assert.match(MODULE, /if \(c && !busy\) \{/);
  assert.match(MODULE, /if \(!b \|\| busy\) return;/);
  // Товчнуудын идэвх: нэг эх сурвалж (gates) + явж буй үйлдэл
  assert.match(MODULE, /el\.connect\.disabled = busy \|\| !gate\.canConnect;/);
  assert.match(MODULE, /el\.inviteSend\.disabled = busy \|\| !gate\.canSend;/);
  assert.match(MODULE, /el\.mailSend\.disabled = busy \|\| !gate\.canSend;/);
  // Google руу шилжихийн ӨМНӨ: хадгалаагүй өөрчлөлттэй бол эхлүүлэхгүй (хөтчийн «Гарах уу?» → «Үлдэх» = цэс түгжигддэг байсан);
  // шилжилт эхлээгүй бол цаг хэмжигч түгжээг тайлна — зөвхөн ТЭР оролдлогынхыг
  const connect = MODULE.slice(MODULE.indexOf("el.connect.addEventListener('click'"), MODULE.indexOf("el.disconnect.addEventListener('click'"));
  assert.ok(connect.indexOf("if (anyDirty() || busyText()) { setStatus(el.googleStatus, LEAVE_FIRST, 'err'); return; }") > 0);
  assert.ok(connect.indexOf('anyDirty()') < connect.indexOf("api('google-start')"));
  assert.match(connect, /location\.assign\(j\.url\);\s*setTimeout\(\(\) => \{\s*if \(attempt !== leaving \|\| mine !== gen \|\| !busy\) return;\s*busy = false;/);
  assert.match(MODULE, /window\.addEventListener\('pageshow', \(e\) => \{ if \(e\.persisted && busy\) \{ leaving \+= 1; busy = false;/);
  // Хаягт бичсэн «?google=ok»-д итгэхгүй: серверийн төлөв «холбогдсон» гэвэл л амжилт гэж хэлнэ
  assert.match(MODULE, /if \(returned === 'ok'\) \{\s*if \(!data\) return;\s*if \(!connected\(\)\) \{ returned = ''; return; \}\s*\}/);
  // Сүлжээгүй үед «нэвтрэлт дууссан» гэж хэлэхгүй
  assert.match(MODULE, /e\.code === 'auth\/network-request-failed' \? 'network' : 'unauthorized'/);
  // Алдаатай талбарыг тэмдэглэж, ЭХНИЙ алдаатай талбарт фокус тавина
  assert.match(MODULE, /for \(const f of fields\) markInvalid\(f, bad\.includes\(f\)\);\s*if \(bad\.length\) \{ setStatus\(el\.inviteStatus, ERR\.bad_emails, 'err'\); bad\[0\]\.focus\(\); return; \}/);
});
