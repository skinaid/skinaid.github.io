// Admin «Онлайн үзлэг» хуудас (admin/m-consult.js, m-consult-visits.js, m-consult-settings.js, m-consult-preview.js, consult-api.js,
// consult-tools.js, consult-lib.js, index.html): серверийн гаргаж болох код бүрт монгол тайлбар бий, буцах хаягийн үр дүнгийн код бүрт тайлбар бий, тохиргооны мөрүүд серверийнхтэй таарна, хуудасны элемент
// бүр HTML-д бий, дэлгэцэнд innerHTML-ээр юм тавихгүй, шилжих хаяг зөвхөн Google-ийнх. Статик + цэвэр функц. Сүлжээгүй.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { consultStatus } from '../../api/_lib/config.js';
import { CALLBACK_RESULTS } from '../../api/_lib/consult/google-callback.js';
import { CONSULT_REDIRECT_URI, GOOGLE_AUTH_URL } from '../../api/_lib/consult/google-oauth.js';
import { MAX_MAILS } from '../../api/_lib/consult/runner.js';
import { blockers, cleanSettings, MAX_MIN_NOTICE_H, MODES, NOTICE_LIMITS, openingGaps, readSettings, SWEEP_LATE_MS as SERVER_LATE_MS } from '../../api/_lib/consult/settings.js';
import { CONSULT_SENDER_EMAIL } from '../../api/_lib/consult/texts.js';
import { NOTES, URGENT as SERVER_URGENT } from '../../api/_lib/consult/flow.js';
import { FORM_PAGE, DOCTOR_PAGE } from '../../api/_lib/consult/tokens.js';
import { MAX_SAMPLES, VISIT_ACTIONS } from '../../api/_lib/consult/visits-admin.js';
import {
  barText, cancelResult, checkResult, CONFIG_ROWS, configOk, configRows, CONNECTED_EXPIRING, ERR, errMsg, expiring, expiryNote, gates, GOOGLE_REASON, GOOGLE_RESULT, googleInfo, googleResult, HINT,
  inviteResult, LEAVE_FIRST, maybeSent, NAV_STUCK, resultKind, sendErrMsg, TEST_STATE, testLabel,
  addresses, dayMark, doctorsNote, FLAGS, flagRows, googleCodeMsg, INVITE_STATE, letterLines, letterText, openMeetNote, openResult, PAY, payText, readyRows, resendResult, settingsErrMsg, settingsErrors, settingsField,
  SWEEP_LATE_MS, GAP, gapsText, modeDialog, modeNote, openGaps,
  VISIT_STATE, VISIT_WHY, visitActions, visitBadges, visitCheckResult, visitErrMsg, visitsMeta,
  eraseErrMsg, eraseResult, formText, NOTE, noteLines, sampleErrMsg, sampleGate,
  ackResult, adoptResult, doctorMail, doctorState, lostErrMsg, MODE_NOW, onHold, openedText, openFlags, STOP, stopText, URGENT,
} from '../../admin/consult-lib.js';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const MODULE = stripComments(read('admin/m-consult.js'));
const CALLS = stripComments(`${read('admin/consult-api.js')}\n${read('admin/consult-tools.js')}`);
const VISITS = stripComments(read('admin/m-consult-visits.js'));
const SETTINGS = stripComments(read('admin/m-consult-settings.js'));
const PREVIEW = stripComments(read('admin/m-consult-preview.js'));
/** «Онлайн үзлэг»-ийн хөтчийн бүх код (цэвэр consult-lib.js-ээс бусад) */
const ALL = [MODULE, CALLS, VISITS, SETTINGS, PREVIEW].join('\n');
const HTML = read('admin/index.html');
const API = stripComments(read('api/_lib/consult/admin-api.js'));
const VISITS_API = stripComments(read('api/_lib/consult/visits-admin.js'));
const MONGOLIAN = /[А-Яа-яӨөҮүЁё]{3,}/;

test('алдааны код бүрт монгол тайлбар: серверийн гаргаж болох БҮХ код (admin-api.js, visits-admin.js) + хөтчийн өөрийн кодууд', () => {
  const server = [...new Set([...API.matchAll(/\bfail\(\d{3}, '([a-z_]+)'/g)].map((m) => m[1]))].sort();
  assert.deepEqual(server, ['auth_unavailable', 'bad_emails', 'bad_json', 'bad_request', 'content_type', 'doctor_changed', 'forbidden', 'google_error', 'google_unreachable', 'not_configured', 'not_connected', 'not_found', 'origin', 'reconnect', 'server_error', 'store_error', 'too_large', 'too_many', 'unauthorized']);
  // Хөтөч өөрөө зөв хүсэлт бүрдүүлдэг тул эдгээр нь хэрэглэгчид гарахгүй (гарвал ерөнхий «серверийн алдаа»)
  const internal = ['bad_json', 'bad_request', 'content_type', 'origin', 'too_large'];
  for (const code of server) {
    if (internal.includes(code)) { assert.equal(errMsg({ apiCode: code }), ERR.server_error, code); continue; }
    assert.ok(Object.hasOwn(ERR, code), `ERR-д «${code}» алга`);
    assert.match(ERR[code], MONGOLIAN, code);
  }
  for (const code of ['no_server', 'network', 'client_timeout', 'server_error']) assert.match(ERR[code], MONGOLIAN, code);
  // Захиалга, тохиргооны үйлдлүүд: visits-admin.js, гүйцэтгэгч (runner.js), тохиргооны шалгалтын код бүр
  const more = new Set([
    ...[...VISITS_API.matchAll(/\bno\('([a-z_]+)'/g)].map((m) => m[1]),
    ...[...stripComments(read('api/_lib/consult/runner.js')).split('async function fixEmail')[1].matchAll(/error: '([a-z_]+)'/g)].map((m) => m[1]),
    ...[...stripComments(read('api/_lib/consult/settings.js')).matchAll(/(?:error: |bad\()'([a-z_]+)'/g)].map((m) => m[1]),
  ]);
  for (const code of ['conflict', 'not_found', 'bad_email', 'sender_email', 'dup_email', 'bad_settings', 'not_open', 'closed', 'busy', 'too_many', 'too_soon']) assert.ok(more.has(code), `серверт «${code}» байх ёстой`);
  for (const code of more) {
    if (internal.includes(code)) continue;
    for (const text of [errMsg({ apiCode: code }), visitErrMsg({ apiCode: code })]) { assert.match(text, MONGOLIAN, code); assert.notEqual(text, ERR.server_error, code); }
  }
  // «too_many» хоёр утгатай: туршилтын тоо (цагт) ↔ нэг үзлэгт илгээх захидлын тоо
  assert.match(visitErrMsg({ apiCode: 'too_many' }), new RegExp(`\\(${MAX_MAILS}\\).*утасдана уу\\.$`));
  // Хариу ирээгүй бол «болсонгүй» гэхгүй: үйлдэл хийгдсэн байж болзошгүй → эхлээд шалгуулна
  for (const e of [{ apiCode: 'network' }, { apiCode: 'client_timeout' }, { apiCode: 'server_error' }, { apiCode: 'store_error' }, { apiCode: 'google_error', body: { status: 503 } }]) {
    assert.match(visitErrMsg(e), /Үйлдэл хийгдсэн эсэх тодорхойгүй — «Одоо шалгах» дарж төлвийг шинэчилнэ үү\.$/, e.apiCode);
    assert.ok(!/дахин оролдоно уу/i.test(visitErrMsg(e)), e.apiCode);
  }
  // Устгах, туршилтын асуумж үүсгэх: мөн адил — хийгдсэн байж болзошгүй бол жагсаалтаас шалгуулна (тэр мөрт «Одоо шалгах» товч байхгүй байж болно)
  assert.match(sampleErrMsg({ apiCode: 'too_many' }), new RegExp(`\\(дээд тал нь ${MAX_SAMPLES}\\).*устгаад дахин дарна уу\\.$`));
  assert.equal(sampleErrMsg({ apiCode: 'not_ready' }), ERR.not_ready);
  for (const say of [eraseErrMsg, sampleErrMsg]) {
    for (const code of ['network', 'client_timeout', 'server_error']) { assert.match(say({ apiCode: code }), /тодорхойгүй — .*«Дахин ачаалах» дарж .*шалгана уу\.$/, code); assert.ok(!say({ apiCode: code }).includes('Одоо шалгах'), code); }
    for (const code of ['busy', 'not_found', 'store_error', 'unauthorized']) assert.equal(say({ apiCode: code }), ERR[code], code);
  }
  // Бүртгэлгүй үзлэг: мөн адил; «олдсонгүй» = өөр цонхноос шийдсэн, «завгүй» = UB Beauty уншигдаагүй
  for (const code of ['network', 'client_timeout', 'server_error', 'not_found']) assert.match(lostErrMsg({ apiCode: code }), /«Дахин ачаалах» дарж шалгана уу\.$/, code);
  assert.match(lostErrMsg({ apiCode: 'busy' }), /^UB Beauty-ээс уншиж чадсангүй/);
  for (const code of ['closed', 'bad_email', 'store_error']) assert.equal(lostErrMsg({ apiCode: code }), ERR[code], code);
  // Хөтчийн модулиудын өөрөө үүсгэдэг код бүр ERR-д бий
  for (const m of ALL.matchAll(/codeErr\('([a-z_]+)'/g)) assert.ok(Object.hasOwn(ERR, m[1]), m[1]);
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
  assert.deepEqual(barText({ config: full, google: { connected: true, broken: false, email: 'sales.skinaid@gmail.com' } }), ['Google холбогдсон: sales.skinaid@gmail.com. Урилга, захидал илгээхэд бэлэн.', true]);
  // Зөвшөөрөл хэвээр ч Google ажиллахгүй байна (client secret солигдсон г.м.): ногоон болохгүй, шалтгаан нь холболтын хэсэгт
  const sick = { connected: true, broken: false, email: 'sales.skinaid@gmail.com', fault: 'http_401_invalid_client' };
  assert.deepEqual([barText({ config: full, google: sick })[1], /АЖИЛЛАХГҮЙ БАЙНА/.test(barText({ config: full, google: sick })[0])], [false, true]);
  assert.deepEqual(googleInfo(sick), [`Холбосон хаяг: sales.skinaid@gmail.com. ОДООГООР АЖИЛЛАХГҮЙ БАЙНА: ${GOOGLE_REASON.invalid_client}`, 'err']);
  assert.deepEqual(googleInfo({ ...sick, fault: '' }), ['Холбосон хаяг: sales.skinaid@gmail.com', '']);
  // Нээлттэй атлаа сайт захиалга авахаа түр зогсоосон: бусад бүх төлөвөөс түрүүнд, шалтгаан бүрийг нэрлэнэ
  assert.deepEqual(Object.keys(STOP).sort(), blockers({ ubFault: 'key' }, 1e12).sort());
  assert.deepEqual([stopText([]), stopText(undefined), stopText(['constructor'])], ['', '', '']);
  const [halted, green] = barText({ config: full, google: { connected: true, email: 'x' }, stopped: ['forms', 'checker'] });
  assert.ok(!green && halted.startsWith('Сайт онлайн үзлэгийн захиалгыг ТҮР ЗОГСООСОН: ') && halted.includes(STOP.forms) && halted.includes(STOP.checker) && !halted.includes(STOP.google), halted);
  assert.ok(barText({ config: full, google: { connected: true, email: 'x' }, stopped: [] })[1]);
  // Тохиргооны мөр = серверийн consultStatus()-ийн түлхүүрүүд; Vercel-д оруулах нэрийг яг зөв заана
  assert.deepEqual(CONFIG_ROWS.map((r) => r[0]).sort(), Object.keys(consultStatus({})).sort());
  const names = Object.fromEntries(CONFIG_ROWS.map((r) => [r[0], r[2]]));
  assert.deepEqual([names.clientId, names.clientSecret, names.tokenKey], ['дутуу: GOOGLE_OAUTH_CLIENT_ID', 'дутуу: GOOGLE_OAUTH_CLIENT_SECRET', 'дутуу: CONSULT_TOKEN_KEY']);
  // Дөрөв дэх мөр Vercel-ийн нэг утга биш — эзэмшигч өөрөө засахгүй, хөгжүүлэгчид хэлнэ
  assert.match(names.serverAuth, /^дутуу — .*хөгжүүлэгчид хэлнэ үү$/);
  // Зургийн сан: юу ажиллахгүйг, юу хэвийнийг хэлнэ; ганцаараа дутуу бол урилгын бэлтгэл «дутуу» болохгүй
  assert.match(names.photos, /^дутуу: CONSULT_BLOB_STORE_ID — .*урилга хэвийн$/);
  assert.deepEqual(CONFIG_ROWS.filter((r) => r[3]).map((r) => r[0]), ['photos']);
  assert.deepEqual(barText({ config: { ...full, photos: false }, google: { connected: true, email: 'x' } }), barText({ config: { ...full, photos: true }, google: { connected: true, email: 'x' } }));
  const config = stripComments(read('api/_lib/config.js'));
  for (const n of ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET', 'CONSULT_TOKEN_KEY', 'CONSULT_BLOB_STORE_ID']) assert.ok(config.includes(n), n);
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
  assert.deepEqual(configRows({ config: { ...full, photos: true } }).map((r) => [r.ok, r.note]), Array(5).fill([true, 'оруулсан']));
  assert.equal(configOk({ config: full }), true, 'зургийн сангүй ч урилга явна');
  // Дутуу: аль утга болохыг нэрлэнэ; хоосон / буруу хэлбэрийн хариуг «бүрэн» гэж ҮЗЭХГҮЙ
  const rows = configRows({ config: { ...full, clientSecret: false, serverAuth: false } });
  assert.deepEqual(rows.map((r) => r.ok), [true, false, true, false, false]);
  assert.equal(rows[1].note, 'дутуу: GOOGLE_OAUTH_CLIENT_SECRET');
  for (const bad of [{}, { config: {} }, { config: null }, { config: 'x' }, { config: { ...full, tokenKey: 'yes' } }, { config: { clientId: true } }, null, undefined]) assert.equal(configOk(bad), false, JSON.stringify(bad));
  assert.deepEqual(configRows({}).map((r) => r.ok), [false, false, false, false, false]);
  // «Туршилтын асуумж»: Google хэрэггүй, зургийн сан хэрэгтэй; болохгүй бол шалтгаантай, уншаагүй бол чимээгүй
  assert.deepEqual(sampleGate(null), { can: false, hint: '' });
  assert.deepEqual(sampleGate({ config: { ...full, photos: true }, google: null }), { can: true, hint: '' });
  for (const photos of [false, undefined, 'yes', 1]) assert.deepEqual(sampleGate({ config: { ...full, photos } }), { can: false, hint: HINT.photos }, String(photos));
  assert.deepEqual(sampleGate({ config: { ...full, tokenKey: false, photos: true } }), { can: false, hint: HINT.config });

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

  // Google ХУГАЦААТАЙ зөвшөөрөл олгосон (Personal горимд хэвийн үед гарахгүй): улаан анхааруулга + юу хийхийг хэлнэ;
  // төлөвийн мөр ногоон болохгүй
  const soon = { ...on, expiresAt: '2027-01-02T02:10:00.000Z' };
  assert.equal(expiring(soon), true);
  const [text, kind] = googleInfo(soon, when);
  assert.equal(kind, 'err');
  assert.equal(text, `Холбосон хаяг: ${CONSULT_SENDER_EMAIL} · D1. ${expiryNote('D2027-01-02T02:10:00.000Z')}`);
  assert.match(text, /D2027-01-02T02:10:00\.000Z хүртэл л олгосон — дараа нь холболт тасарна\. «Дахин холбох» дарна уу;/);
  const bar = barText({ config: full, google: soon });
  assert.equal(bar[1], false);
  assert.match(bar[0], /^Google холбогдсон: sales\.skinaid@gmail\.com\. АНХААР: зөвшөөрөл хугацаатай/);
  assert.equal(gates({ config: full, google: soon }).canSend, true, 'илгээх боломжтой хэвээр — зөвхөн анхааруулга');
  for (const g of [on, { ...on, expiresAt: null }, { ...on, expiresAt: '' }, { ...on, expiresAt: 'удахгүй' }, { ...on, expiresAt: 5 }, { ...soon, broken: true }, { ...soon, connected: false }, null, 'x']) assert.equal(expiring(g), false, JSON.stringify(g));
  assert.deepEqual(barText({ config: full, google: { ...on, expiresAt: 'удахгүй' } })[1], true);
});

test('туршилтын урилгын үр дүн: хаяг бүрд ганц захидал — хэнд нь очсоныг нэрлэнэ; Meet холбоосгүй бол урилга ЯВААГҮЙ (энэ шатны гол сөрөг үр дүн)', () => {
  for (const all of [{ customer: 'ok' }, { customer: 'ok', doctor: 'ok' }]) assert.equal(inviteResult(all, 'ready'), 'Туршилтын урилга илгээгдлээ. Шуудангаа (Spam хавтсыг ч) шалгана уу.');
  // Холбоосгүй (null): хэнд ч яваагүй. «Дахин шалгах» нь урилга илгээдэггүй тул түүнийг зааж болохгүй
  assert.equal(inviteResult(null, 'pending'), 'Google Meet холбоос хараахан үүсээгүй тул урилга ЯВААГҮЙ. Нэг минутын дараа дахин илгээнэ үү.');
  for (const [l, state] of [[null, 'failed'], [undefined, 'none'], ['ok', 'ready'], [null, undefined], [null, 'weird']]) assert.equal(inviteResult(l, state), 'Google Meet холбоос ҮҮСЭЭГҮЙ тул урилга ЯВААГҮЙ. Энэ үр дүнг хөгжүүлэгчид мэдэгдэнэ үү.');
  // Хэний хаяг болохыг нэрлэнэ; хариу ирээгүй, Google-ийн 5xx = явсан байж болзошгүй; тодорхой татгалзал = яваагүй, шалтгаантай
  for (const c of ['timeout', 'network', 'bad_response', 'http_503_backendError']) assert.equal(inviteResult({ customer: c, doctor: 'ok' }, 'ready'), `Эмчийн хаяг руу урилга илгээгдлээ. Үйлчлүүлэгчийн хаяг руу урилга очсон эсэх тодорхойгүй (${c}). Шуудангаа шалгана уу.`);
  assert.equal(inviteResult({ customer: 'ok', doctor: 'http_429_rateLimitExceeded' }, 'ready'), `Үйлчлүүлэгчийн хаяг руу урилга илгээгдлээ. Эмчийн хаяг руу урилга яваагүй. ${GOOGLE_REASON.rateLimitExceeded}`);
  assert.equal(inviteResult({ customer: 'http_403_x', doctor: 'http_403_x' }, 'ready'), 'Хоёр хаяг руу урилга яваагүй. Google татгалзсан (http_403_x).');
  assert.match(inviteResult({ customer: 'timeout', doctor: 'reconnect_invalid_grant' }, 'ready'), /^Үйлчлүүлэгчийн .*тодорхойгүй \(timeout\)\. Шуудангаа шалгана уу\. Эмчийн .*яваагүй\. .*«Дахин холбох» дарна уу\.$/);
  for (const l of [{ customer: undefined }, { customer: '__proto__' }, { customer: 'http_500' }]) assert.ok(!/илгээгдлээ/.test(inviteResult(l, 'ready')), JSON.stringify(l));
  assert.deepEqual(['ready', 'pending', 'failed', 'none', undefined].map((state) => resultKind({ state })), ['ok', 'ok', 'err', 'err', 'err']);
  // «Дахин шалгах»-ын дараа: зөвхөн холбоосыг шалгасан, урилга очсон гэж хэлэхгүй
  assert.equal(checkResult({ state: 'ready', cancelledAt: 0 }), 'Meet холбоос үүссэн байна. Урилга ирээгүй бол дахин илгээнэ үү.');
  assert.match(checkResult({ state: 'pending' }), /хараахан үүсээгүй/);
  for (const state of ['error', 'sending']) assert.match(checkResult({ state }), /календарьт алга: урилга илгээгдээгүй/);
  assert.match(checkResult({ state: 'failed' }), /ҮҮСЭЭГҮЙ/);
  assert.match(checkResult({ state: 'ready', cancelledAt: 5 }), /цуцалсан/);
  assert.equal(resultKind({ state: 'ready', cancelledAt: 5 }), '', 'цуцлагдсан = саармаг өнгө');
  assert.equal(resultKind({ state: 'error' }), 'err');
  for (const junk of [null, undefined, 'x', 7]) { assert.match(checkResult(junk), /ҮҮСЭЭГҮЙ/); assert.equal(resultKind(junk), 'err'); }
  // Илгээснээс хойш удаагүй, Google-д хараахан харагдаагүй: «илгээгдээгүй» гэж яарч хэлэхгүй, саармаг өнгө
  assert.match(checkResult({ state: 'sending' }, true), /одоохондоо харагдахгүй.*дахин шалгана уу/);
  assert.equal(resultKind({ state: 'sending' }, true), '');
  assert.match(checkResult({ state: 'ready', cancelledAt: 5 }, true), /цуцалсан/);

  // «Урилгыг цуцлах»-ын хариу: цуцалсан = ногоон; Google-д алга (сервер цуцалсан гэж ТЭМДЭГЛЭЭГҮЙ) = «цуцлагдаагүй» гэж шударга хэлнэ
  assert.deepEqual(cancelResult({ ok: true, gone: false }), ['Туршилтын урилгыг цуцаллаа.', 'ok']);
  assert.match(cancelResult({ ok: true, gone: true })[0], /аль хэдийн устсан байжээ/);
  assert.match(cancelResult({ ok: true, already: true })[0], /аль хэдийн цуцлагдсан/);
  const early = cancelResult({ ok: true, test: { state: 'sending', cancelledAt: 0 }, early: true });
  assert.match(early[0], /одоохондоо харагдахгүй байна — цуцлагдаагүй\. .*дахин оролдоно уу\.$/);
  assert.equal(early[1], '');
  assert.deepEqual(cancelResult({ ok: true, test: { state: 'ready', cancelledAt: 0 }, early: true }), early);
  assert.deepEqual(cancelResult({ ok: true, test: { state: 'error', cancelledAt: 0 } }), ['Google-ийн календарьт алга: урилга илгээгдээгүй. Дахин илгээж үзнэ үү.', 'err']);
  // «Цуцаллаа» гэж ЗӨВХӨН сервер тодорхой хэлсэн үед: ойлгомжгүй хариуг амжилт гэж таахгүй
  for (const junk of [null, undefined, 'x', 7, {}, { ok: true }, { gone: false }, { ok: false, gone: false }, { ok: true, gone: 'false' }]) {
    const [text, kind] = cancelResult(junk);
    assert.equal(kind, 'err', JSON.stringify(junk));
    assert.match(text, /^Цуцлалтын хариу ойлгомжгүй байна\. «Дахин ачаалах» /);
  }
});

test('туршилтын урилга илгээх алдаа: Google тэмдэглэлийг бүтээж чадаагүй бол урилга ЯВААГҮЙ (түүний дараа л явдаг); манай сервер хариу өгөөгүй бол эхлээд шуудангаа шалгуулна', () => {
  const google = [
    { apiCode: 'google_unreachable' }, { apiCode: 'google_error', body: { status: 503, reason: 'backendError' } }, { apiCode: 'google_error', body: { status: 500 } },
    // Google 2xx хариулсан ч бие нь уншигдаагүй (сервер: bad_response → status 0) — тэмдэглэл үүссэн ч захидал яваагүй
    { apiCode: 'google_error', body: { status: 0, reason: '' } }, { apiCode: 'google_error', body: {} }, { apiCode: 'google_error' },
  ];
  const ours = [{ apiCode: 'server_error' }, { apiCode: 'network' }, { apiCode: 'client_timeout' }];
  for (const e of [...google, ...ours]) assert.equal(maybeSent(e), true, JSON.stringify(e));
  for (const e of google) assert.match(sendErrMsg(e), /\. Урилга ЯВААГҮЙ\. Түр хүлээгээд дахин илгээнэ үү\.$/, JSON.stringify(e));
  for (const e of ours) assert.match(sendErrMsg(e), /\. Урилга явсан эсэх тодорхойгүй\. Шуудангаа \(Spam хавтсыг ч\) шалгаад, ирээгүй бол дахин илгээнэ үү\.$/, JSON.stringify(e));
  // Шалтгааныг зөв нэрлэнэ: Google хариулаагүй / Google 5xx / уншигдаагүй хариу / манай сервер / хөтчийн сүлжээ
  assert.match(sendErrMsg({ apiCode: 'google_unreachable' }), /^Google-ээс хариу ирсэнгүй\. /);
  assert.match(sendErrMsg({ apiCode: 'google_error', body: { status: 503, reason: 'backendError' } }), /^Google талд түр алдаа гарлаа\. /);
  assert.match(sendErrMsg({ apiCode: 'google_error', body: { status: 0, reason: '' } }), /^Google-ээс ойлгомжгүй хариу ирлээ\. /);
  assert.match(sendErrMsg({ apiCode: 'server_error' }), /^Серверийн алдаа гарлаа\. /);
  assert.match(sendErrMsg({ apiCode: 'network' }), /^Сүлжээний алдаа гарлаа\. /);
  assert.match(sendErrMsg({ apiCode: 'client_timeout' }), /^Серверээс хариу ирсэнгүй\. /);
  // Тодорхой илгээгдээгүй: ердийн тайлбар (Google 4xx-ээр татгалзсан, эсвэл хүсэлт Google руу гараагүй)
  const sure = [
    { apiCode: 'google_error', body: { status: 400, reason: 'invalid' } }, { apiCode: 'google_error', body: { status: 403, reason: 'accessNotConfigured' } },
    { apiCode: 'google_error', body: { status: 401 } }, { apiCode: 'google_error', body: { status: 429, reason: 'rateLimitExceeded' } },
    ...['not_connected', 'reconnect', 'not_configured', 'too_many', 'bad_emails', 'unauthorized', 'forbidden', 'auth_unavailable', 'store_error', 'no_server', 'not_found'].map((apiCode) => ({ apiCode })),
  ];
  for (const e of sure) {
    assert.equal(maybeSent(e), false, JSON.stringify(e));
    assert.equal(sendErrMsg(e), errMsg(e), JSON.stringify(e));
  }
  for (const junk of [null, undefined, {}, new Error('x'), { apiCode: 7 }]) assert.equal(maybeSent(junk), false);
});

test('admin/index.html: цэс, хуудас, модулиудын хэрэглэдэг элемент бүр бий; админы үндсэн файлд холбогдсон', () => {
  assert.match(HTML, /<a href="#\/consult" data-nav="consult">[\s\S]{0,200}?<span class="nav__label">Онлайн үзлэг<\/span>/);
  assert.match(HTML, /<section class="view" id="view-consult" aria-labelledby="h-consult" hidden>/);
  assert.match(HTML, /<h1 id="h-consult">Онлайн үзлэг<\/h1>/);
  const ids = [...new Set([...ALL.matchAll(/\$\('#([\w-]+)'\)/g)].map((m) => m[1]))];
  assert.ok(ids.length >= 50, `${ids.length} элемент`);
  for (const id of ids) assert.equal((HTML.match(new RegExp(`\\sid="${id}"`, 'g')) || []).length, 1, `#${id} нэг удаа байх ёстой`);
  // Дэд цэсний үсрэх цэгүүд бий
  const nav = /<nav data-sections="consult"[\s\S]*?<\/nav>/.exec(HTML)[0];
  for (const m of nav.matchAll(/data-jump="([\w-]+)"/g)) assert.ok(HTML.includes(` id="${m[1]}"`), m[1]);
  assert.deepEqual([...nav.matchAll(/data-jump="([\w-]+)"/g)].map((m) => m[1]), ['csVisitsH', 'csSettingsH', 'csSetupH', 'csGoogleH', 'csInviteH', 'csSampleH', 'csPreview']);
  // Дугаарласан хэсгүүд цэсний дарааллаар; «дээрх «1. Бэлтгэл»» гэсэн заавар зөв хэсгийг заана
  assert.deepEqual([...HTML.slice(HTML.indexOf('id="view-consult"')).matchAll(/<(?:h2 id="cs\w+" tabindex="-1"|summary)>(\d)\. ([^<]+)</g)].map((m) => `${m[1]} ${m[2]}`), ['1 Бэлтгэл', '2 Google холболт', '3 Туршилтын урилга', '4 Туршилтын асуумж', '5 Захидлын загвар']);
  // Эмчид: админы нэвтрэх хуудас, «Онлайн үзлэг»-ээс эмчийн хуудас руу
  assert.equal((HTML.match(/<a [^>]*href="\/admin\/online"/g) || []).length, 3);
  // Цэсний дүрс бий
  assert.match(HTML, /data-nav="consult"><span class="nav__ic" data-icon="video">/);
  assert.match(read('admin/ui.js'), /^\s*video: svg\(/m);
  // Хаягийн талбарууд: автоматаар бөглөх, том үсэг, зөв бичгийн засвар унтраалттай; алдааны мөртэй холбогдсон
  for (const id of ['cs-mail1', 'cs-mail2']) assert.match(HTML, new RegExp(`<input id="${id}" type="email"[^>]*autocomplete="off"[^>]*autocapitalize="none"[^>]*aria-describedby="csInviteStatus"`), id);
  // Төлөв уншигдахаас өмнө ч илгээх хаяг, буцах хаяг хоосон харагдахгүй — серверийн тогтмолтой ижил анхны утга
  assert.ok(HTML.includes(`<strong id="csSender">${CONSULT_SENDER_EMAIL}</strong>`));
  assert.ok(HTML.includes(`<code id="csRedirect">${CONSULT_REDIRECT_URI}</code>`));
  // Идэвхгүй товчны шалтгаан бичих мөрүүд (текстийг m-consult.js gates()-ээс тавина)
  for (const id of ['csConnectHint', 'csInviteHint']) assert.ok(HTML.includes(`<p class="hint cs-need" id="${id}" hidden></p>`), id);
  // Захидлын загвар: скриптгүй, тусгаарласан хайрцагт; дотор нь фокус орохгүй (товч нь дарагдахгүй загвар)
  assert.match(HTML, /<iframe class="cs-letter is-phone" id="csPreviewMail" title="[^"]+" sandbox="allow-same-origin" tabindex="-1"><\/iframe>/);
  assert.match(read('admin/admin.css'), /^\.cs-letter \{[^}]*pointer-events: none;/m);
  // Фокус буцаах газар
  assert.ok(HTML.includes('<h3 class="cs-sub" id="csTestsH" tabindex="-1">'));
  // admin.js: цэсийн жагсаалт, ороход ачаалах, гарахад цэвэрлэх
  const admin = stripComments(read('admin/admin.js'));
  assert.match(admin, /const VIEWS = \[[^\]]*'consult'\]/);
  assert.match(admin, /if \(view === 'consult'\) consult\.show\(\);/);
  assert.match(admin, /consult\.teardown\(\);/);
  assert.match(admin, /import \* as consult from '\.\/m-consult\.js\?v=[0-9a-f]{8}';/);
  // Нэвтрэх үед (бусад модуль шиг) шууд ачаалахгүй — цэс рүү ороход л; шийдэх зүйлийн тоог л уншина
  assert.ok(!/consult\.load\(\)/.test(admin));
  assert.match(admin, /messenger\.load\(\);\s*consult\.start\(\);\s*\}\);/);
  assert.match(MODULE, /export function start\(\) \{ if \(!started\) readSum\(\); \}/);
  // Тоо нь нэвтэрсэн, харагдаж байгаа үед л дахин уншигдана
  assert.match(HTML, /<span class="count" id="csCount"><span class="sr-only">, шийдэх: <\/span><span data-n>0<\/span><\/span>/);
  assert.deepEqual([...MODULE.matchAll(/setInterval\(([^;]+);/g)].map((m) => m[1]), ['() => { if (watching()) readSum()'], 'цагаар ажиллах ганц зүйл');
  assert.match(MODULE, /const watching = \(\) => Boolean\(session\.user\) && document\.visibilityState === 'visible';/);
});

test('модулиуд: дэлгэцэнд innerHTML-ээр юм тавихгүй; сервер рүү ЗӨВХӨН /api/consult-admin; шилжих хаяг ЗӨВХӨН Google-ийн зөвшөөрлийн хаяг', () => {
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/.test(ALL));
  assert.deepEqual([...ALL.matchAll(/fetch\(([^,)]+)/g)].map((m) => m[1].trim()), ['url']);
  assert.match(CALLS, /export const caller = \(url, who\) => async \(action, payload = \{\}, file = false\) => \{/);
  assert.deepEqual([...`${ALL}\n${stripComments(read('admin/online.js'))}`.matchAll(/caller\(([^)]*)\)/g)].map((m) => m[1]), ["'/api/consult-admin', (", "'/api/consult-doctor', ("]);
  assert.match(CALLS, /Authorization: `Bearer \$\{token\}`/);
  // Firestore-д хөтчөөс хүрэхгүй (үйлчлүүлэгчийн мэдээлэл, холболтын эрх зөвхөн серверийн баримтад); хөтчид юу ч үлдээхгүй
  assert.ok(!/firebase|firestore|\bdb\b|getDoc|setDoc|onSnapshot/i.test(ALL));
  assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie|console\./.test(ALL));
  // Шилжих: серверийн өгсөн хаяг Google-ийн зөвшөөрлийн хаягаар эхэлж байвал л
  const prefix = /const GOOGLE_AUTH_PREFIX = '([^']+)';/.exec(MODULE)[1];
  assert.ok(GOOGLE_AUTH_URL.startsWith(prefix) && prefix.startsWith('https://accounts.google.com/'));
  assert.match(MODULE, /if \(typeof j\.url !== 'string' \|\| !j\.url\.startsWith\(GOOGLE_AUTH_PREFIX\)\) throw codeErr\('server_error'\);\s*location\.assign\(j\.url\);/);
  assert.equal((ALL.match(/location\.assign\(/g) || []).length, 1);
  assert.ok(!/location\.href\s*=|window\.open\(/.test(ALL));
  // Meet холбоос: зөвхөн meet.google.com-оор эхэлбэл л холбоос болгоно, шинэ табд, noopener; бусад href = тогтмол хаяг эсвэл утас
  assert.match(CALLS, /if \(typeof link !== 'string' \|\| !link\.startsWith\(prefix\)\) return null;/);
  assert.match(CALLS, /const MEET_PREFIX = 'https:\/\/meet\.google\.com\/';/);
  assert.match(CALLS, /tabLink\(link, MEET_PREFIX, text, cls\)/);
  assert.match(CALLS, /a\.href = link; a\.target = '_blank'; a\.rel = 'noopener noreferrer'/);
  assert.deepEqual([...ALL.matchAll(/\.href = ([^;]+);/g)].map((m) => m[1]).sort(), ['link', 'telHref(phone)']);
  // Шинэ цонхны холбоос бүр ТОГТМОЛ эхлэлтэй: Meet, UB Beauty OS, асуумжийн хуудас, эмчийн хуудас — хаяг нь серверийнхтэй ижил
  assert.deepEqual([...new Set([...ALL.matchAll(/tabLink\(([^,]+), ([\w.]+)/g)].map((m) => m[2]))].sort(), ['DOCTOR_PAGE', 'FORM_PREFIX', 'MEET_PREFIX', 'OS_BOOKINGS', 'prefix', 'visits.FORM_PREFIX']);
  assert.equal(/FORM_PREFIX = '([^']+)'/.exec(VISITS)[1], `${FORM_PAGE}#`);
  assert.equal(`https://www.skinaid.mn${/DOCTOR_PAGE = '([^']+)'/.exec(VISITS)[1]}`, `${DOCTOR_PAGE}#`);
  assert.match(VISITS, /if \(!\/\^\\d\{6,15\}\$\/\.test\(phone\)\) return/, 'утас цифр биш бол холбоос болгохгүй');
  // Буцах хаягийн үр дүнг уншаад хаягийн мөрийг цэвэрлэнэ
  assert.match(MODULE, /u\.searchParams\.delete\('google'\); history\.replaceState\(null, '', u\.pathname \+ u\.search \+ u\.hash\)/);
  // Үйлдлийн нэрс серверийнхтэй таарна
  const used = [...new Set([...ALL.matchAll(/api\('([a-z-]+)'/g)].map((m) => m[1]))].sort();
  const served = [...[...API.matchAll(/case '([a-z-]+)':/g)].map((m) => m[1]), ...VISIT_ACTIONS].sort();
  assert.deepEqual(used, served);
  // Салгах, цуцлахын өмнө баталгаажуулна; цонхны хоёр товч ижил утгатай байж болохгүй («Цуцлах» / «Болих» хоёулаа «болих» гэж уншигдана)
  assert.equal((MODULE.match(/await dialog\(/g) || []).length, 3, 'салгах, цуцлах, хадгалаагүй өөрчлөлттэй үед дахин ачаалах');
  assert.equal((VISITS.match(/await dialog\(/g) || []).length, 6, 'урилга дахин илгээх, и-мэйл солих, бичсэн хаягийг хаях, мэдээлэл устгах, бүртгэлгүй үзлэгийг бүртгэх, хасах');
  for (const m of ALL.matchAll(/await dialog\(\{[^}]*confirm: '([^']+)', cancel: '([^']+)'/g)) assert.ok(!['Цуцлах', 'Болих'].includes(m[1]) || m[2] !== 'Цуцлах', `${m[1]} / ${m[2]}`);
  assert.match(MODULE, /confirm: 'Урилгыг цуцлах', cancel: 'Үлдээх'/);
  assert.match(MODULE, /confirm: 'Салгах', cancel: 'Болих'/);
  // Үр дүнгийн өнгийг серверийн төлөвөөс (resultKind) авна: загвартай урилга яваагүй бол ногоон биш; алдааг sendErrMsg-ээр (тодорхойгүй бол шалгуулна)
  assert.match(MODULE, /const ok = Boolean\(j\.letters\) && Object\.values\(j\.letters\)\.every\(\(x\) => x === 'ok'\) && \(j\.open === undefined \|\| j\.open === 'ok'\);/);
  assert.match(MODULE, /return \{ text: inviteResult\(j\.letters, state\) \+ openResult\(j\.open\), kind: ok \? resultKind\(j\.test\) : 'err' \};/);
  assert.match(MODULE, /kind: resultKind\(j\.test, j\.early === true\)/);
  assert.match(MODULE, /const \[text, kind\] = cancelResult\(await api\('test-cancel', \{ id \}\)\); return \{ text, kind \};/);
  assert.ok(!MODULE.includes('Туршилтын урилгыг цуцаллаа'), 'цуцлалтын үр дүнгийн текст зөвхөн cancelResult-д');
  // Хугацаатай зөвшөөрөл: тэмдэг ногоон «Холбогдсон» биш; буцаж ирсэн «ok»-ийг одоогийн төлөвтэй хамт үнэлнэ
  assert.match(MODULE, /const timed = state === 'ok' && expiring\(g\);/);
  assert.match(MODULE, /el\.badge\.dataset\.ub = timed \? 'wait' : state;/);
  assert.match(MODULE, /googleResult\(returned, data && data\.google\)/);
  assert.match(MODULE, /setStatus\(el\.googleStatus, text, ok \? 'ok' : warn \? '' : 'err'\);/);
  assert.match(MODULE, /api\('test-invite', \{ emails, open: el\.openTest\.checked \}\);\s*\} catch \(err\) \{\s*err\.text = sendErrMsg\(err\);\s*throw err;/);
  assert.match(MODULE, /el\.sampleNew\.disabled = busy \|\| !can;/);
  // Давхар даралт: үйлдэл эхлүүлэх газар бүр түгжээтэй (run, холбох, салгах, шалгах, цуцлах)
  assert.equal((MODULE.match(/if \(busy \|\| !session\.user\) return;/g) || []).length, 2, 'run() + холбох');
  assert.equal((MODULE.match(/if \(busy\) return;/g) || []).length, 2, 'салгах, дахин ачаалах');
  assert.match(MODULE, /if \(c && !busy\) \{/);
  assert.match(MODULE, /if \(!b \|\| busy\) return;/);
  // Товчнуудын идэвх: нэг эх сурвалж (gates) + явж буй үйлдэл
  assert.match(MODULE, /el\.connect\.disabled = busy \|\| !gate\.canConnect;/);
  assert.match(MODULE, /el\.inviteSend\.disabled = busy \|\| !gate\.canSend;/);
  // Google руу шилжихийн ӨМНӨ: хадгалаагүй өөрчлөлттэй бол эхлүүлэхгүй (хөтчийн «Гарах уу?» → «Үлдэх» = цэс түгжигддэг байсан);
  // шилжилт эхлээгүй бол цаг хэмжигч түгжээг тайлна — зөвхөн ТЭР оролдлогынхыг
  const connect = MODULE.slice(MODULE.indexOf('async function connect('), MODULE.indexOf("el.disconnect.addEventListener('click'"));
  assert.ok(connect.indexOf("if (anyDirty() || busyText()) { setStatus(el.googleStatus, LEAVE_FIRST, 'err'); return; }") > 0);
  assert.ok(connect.indexOf('anyDirty()') < connect.indexOf("api('google-start', { meet })"));
  // Meet-ийн нэмэлт зөвшөөрөл өгсөн байсан бол «Дахин холбох» түүнийг мөн хүснэ; өгөөгүй бол тусдаа товчоор л
  assert.match(connect, /el\.connect\.addEventListener\('click', \(\) => connect\(el\.connect, !!\(data && data\.google && data\.google\.meetScope === true\)\)\);/);
  assert.match(connect, /el\.meetConnect\.addEventListener\('click', \(\) => connect\(el\.meetConnect, true\)\);/);
  assert.match(MODULE, /el\.meetConnect\.hidden = !\(gate\.canSend && g\.meetScope !== true\);/);
  assert.match(connect, /location\.assign\(j\.url\);\s*setTimeout\(\(\) => \{\s*if \(attempt !== leaving \|\| mine !== gen \|\| !busy\) return;\s*busy = false;/);
  assert.match(MODULE, /window\.addEventListener\('pageshow', \(e\) => \{ if \(e\.persisted && busy\) \{ leaving \+= 1; busy = false;/);
  // Хаягт бичсэн «?google=ok»-д итгэхгүй: серверийн төлөв «холбогдсон» гэвэл л амжилт гэж хэлнэ
  assert.match(MODULE, /if \(returned === 'ok'\) \{\s*if \(!data\) return;\s*if \(!connected\(\)\) \{ returned = ''; return; \}\s*\}/);
  // Сүлжээгүй үед «нэвтрэлт дууссан» гэж хэлэхгүй
  assert.match(CALLS, /e\.code === 'auth\/network-request-failed' \? 'network' : 'unauthorized'/);
  // Алдаатай талбарыг тэмдэглэж, ЭХНИЙ алдаатай талбарт фокус тавина
  assert.match(MODULE, /for \(const f of fields\) markInvalid\(f, bad\.includes\(f\)\);\s*if \(bad\.length\) \{ setStatus\(el\.inviteStatus, ERR\.bad_emails, 'err'\); bad\[0\]\.focus\(\); return; \}/);
});

test('захиалгын жагсаалт: төлөв, урилга, анхааруулга бүрт монгол шошго — серверийн гаргадаг БҮХ утга; танихгүй утгыг нуухгүй', () => {
  const flow = stripComments(read('api/_lib/consult/flow.js'));
  const listOf = (re) => [...re.exec(flow)[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(Object.keys(VISIT_STATE).sort(), listOf(/const STATES = \[([^\]]+)\]/));
  // Үйлчлүүлэгчийн захидал (inviteState): захидлын төлөв бүр + `failed`; цуцлагдсаныг хэлэх нь `end_`-тэй. «waiting» нь «илгээж байна» болно
  const told = [...listOf(/const LETTER = \[([^\]]+)\]/), 'failed'];
  assert.deepEqual(Object.keys(INVITE_STATE).sort(), [...told, ...told.filter((s) => s !== 'none').map((s) => `end_${s}`)].sort());
  // flagsOf()-ийн тавьж болох тэмдэг бүр
  const body = flow.slice(flow.indexOf('export function flagsOf'));
  const flags = [...new Set([...body.slice(0, body.indexOf('\n}')).matchAll(/push\(([^;]+)\);/g)].flatMap((m) => [...m[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1])))].sort();
  assert.ok(flags.length >= 10, flags.join());
  assert.deepEqual(Object.keys(FLAGS).sort(), [...flags, 'unlinked', 'pilot'].sort(), '`unlinked` = бүртгэлгүй орсон захиалга, `pilot` = «Туршилт»-ын жагсаалтын мөр: үзлэг биш, жагсаалтын өөрийнх нь мөр');
  assert.deepEqual(URGENT, [...SERVER_URGENT, 'unlinked'], 'улаан мөр = серверийн тоолдог зүйл');
  for (const map of [VISIT_STATE, INVITE_STATE]) for (const [k, [label, kind]] of Object.entries(map)) { assert.match(label, MONGOLIAN, k); assert.ok(['ok', 'wait', 'off', 'err'].includes(kind), k); }
  for (const map of [FLAGS, VISIT_WHY, PAY]) for (const [k, v] of Object.entries(map)) assert.match(v, MONGOLIAN, k);
  // Яагаад дууссан: decide()-ийн тавьдаг шалтгаан бүр
  const whys = [...flow.matchAll(/return close\((.+)\);/g)].flatMap((m) => [...m[1].matchAll(/'([a-z]+)'/g)].map((x) => x[1])).filter((w) => w !== 'paid');
  assert.deepEqual([...new Set(whys)].sort(), Object.keys(VISIT_WHY).sort());

  const v = { id: 'x', test: false, state: 'booked', invite: 'sent', startMs: 2_000, endMs: 3_000, flags: [] };
  assert.deepEqual(visitBadges(v), [VISIT_STATE.booked, INVITE_STATE.sent]);
  for (const f of ['letter_failed', 'letter_unsure']) assert.deepEqual(visitBadges({ ...v, flags: ['no_doctor', f] }), [VISIT_STATE.booked, ['Урилга дутуу', 'err']], 'анхааруулгатай үед ногоон «илгээсэн» гэхгүй');
  assert.deepEqual(visitBadges({ ...v, invite: 'failed', flags: ['invite_failed', 'letter_failed'] }), [VISIT_STATE.booked, INVITE_STATE.failed]);
  assert.deepEqual(visitBadges({ ...v, state: 'awaiting', invite: 'none', test: true }), [VISIT_STATE.awaiting, ['Туршилт', 'idle']], 'төлөөгүй үед «урилга яваагүй» гэж түгшээхгүй');
  // Цуцлагдсан: урилга биш, цуцлагдсаныг нь хэлсэн эсэх. Урилга аваагүй хүнд хэлэх зүйлгүй
  for (const invite of ['none', 'sent', 'failed']) assert.deepEqual(visitBadges({ ...v, state: 'cancelled', invite }), [VISIT_STATE.cancelled], invite);
  for (const invite of ['end_sending', 'end_sent', 'end_unsure', 'end_failed']) assert.deepEqual(visitBadges({ ...v, state: 'cancelled', invite }), [VISIT_STATE.cancelled, INVITE_STATE[invite]], invite);
  assert.deepEqual(visitBadges({ ...v, invite: 'end_failed' }), [VISIT_STATE.booked, INVITE_STATE.end_failed], 'өнгөрсөн цаг руу зөөгдсөн');
  assert.deepEqual(visitBadges({ ...v, state: 'cancelled', invite: 'end_sent', flags: ['cancel_failed'] }), [VISIT_STATE.cancelled, ['Цуцлалтыг бүгд мэдээгүй', 'err']], 'эмч нь мэдээгүй');
  assert.deepEqual(visitBadges({ ...v, state: 'lapsed', invite: 'none', flags: [] }), [VISIT_STATE.lapsed]);
  assert.deepEqual(visitBadges({ ...v, state: 'lapsed', invite: 'none', flags: ['refund'] }), [['Оройтож төлсөн', 'err']], 'төлбөр нь орсон үзлэгийг «Төлөөгүй» гэхгүй');
  assert.deepEqual(visitBadges({ state: 'constructor', invite: 'x' }), [['Тодорхойгүй', 'idle']]);
  assert.deepEqual(visitBadges(null), [['Тодорхойгүй', 'idle']]);
  assert.deepEqual(flagRows(['refund', 'stuck', 'new_flag', '__proto__']), [
    { text: FLAGS.refund, urgent: true }, { text: FLAGS.stuck, urgent: false }, { text: 'Анхаарах зүйл: new_flag', urgent: false }, { text: 'Анхаарах зүйл: __proto__', urgent: false },
  ]);
  for (const junk of [null, undefined, 'refund', {}]) assert.deepEqual(flagRows(junk), []);
  // «Шийдсэн» гэж тэмдэглэсэн нь: мөр нь үлдэнэ, улаан биш; дараа нь ӨӨР зүйл гарвал тэр нь улаан
  assert.deepEqual(flagRows(['refund', 'missing', 'stuck'], ['refund']), [{ text: `Шийдсэн. ${FLAGS.refund}`, urgent: false }, { text: FLAGS.missing, urgent: true }, { text: FLAGS.stuck, urgent: false }]);
  for (const [why, label] of [['', 'Бүртгэлгүй'], ['refund', 'Оройтож төлсөн'], ['paid_cancelled', 'Төлсөн, цуцлагдсан'], ['constructor', 'Бүртгэлгүй'], [undefined, 'Бүртгэлгүй']]) {
    assert.deepEqual(visitBadges({ lost: true, why, flags: [why || 'unlinked'] }), [[label, 'err']], String(why));
  }
  assert.deepEqual([payText('paid'), payText('toString'), payText(null)], ['Төлсөн', '—', '—']);

  // Асуумж: зургийн сан холбогдоогүй бол (`forms: false`) огт хэлэхгүй; хүлээж буй → ирсэн → зураг дахин хүссэн; яаралтай шинж улаан
  const now = 1_000;
  const form = { at: 5, photos: 3, urgent: false, asked: false };
  const badge = (more, t = now) => visitBadges({ ...v, forms: true, form: null, ...more }, t).map(([text]) => text).filter((x) => ![VISIT_STATE.booked[0], INVITE_STATE.sent[0]].includes(x));
  assert.deepEqual([badge({}), badge({ forms: false }), badge({ forms: undefined })], [['Асуумж хүлээж буй'], [], []]);
  assert.deepEqual([badge({}, 3_000), badge({ form }), badge({ form, forms: false }), badge({ form: { ...form, asked: true } })], [['Асуумжгүй'], ['Асуумж ирсэн'], ['Асуумж ирсэн'], ['Зураг дахин хүссэн']], 'үзлэг өнгөрсөн бол «хүлээж буй» гэхгүй');
  assert.deepEqual(visitBadges({ ...v, forms: true, form: { ...form, urgent: true, asked: true } }, now).at(-1), ['Яаралтай шинж', 'err']);
  for (const state of ['awaiting', 'lapsed', 'cancelled']) assert.ok(!visitBadges({ ...v, state, invite: 'none', forms: true, form }, now).some(([x]) => /[Аа]суумж/.test(x)), state);
  // «Үзлэг хийсэн» = төлөв, урилгын тэмдгийн оронд; яаралтай шинж нь дууссан
  assert.deepEqual(visitBadges({ ...v, forms: true, form: { ...form, urgent: true }, doneAt: 9 }, now), [['Үзлэг хийсэн', 'ok'], ['Асуумж ирсэн', 'ok']]);
  assert.deepEqual(visitBadges({ ...v, forms: true, form: null, doneAt: 9 }, now), [['Үзлэг хийсэн', 'ok'], ['Асуумжгүй', 'off']]);
  assert.deepEqual([badge({ quiet: true }), badge({ quiet: true, form })], [['Асуумж устгасан'], ['Асуумж ирсэн']], 'устгуулсан хүнээс «хүлээж буй» гэхгүй');
  // Үзлэг хийсний ДАРАА захиалгыг нь цуцалсан (төлбөр буцаасан г.м.): хийсэн нь, хариулт нь алга болохгүй
  const after = { ...v, state: 'cancelled', invite: 'end_sent', forms: true, doneAt: 9 };
  assert.deepEqual([visitBadges({ ...after, form }, now), visitBadges({ ...after, form: null }, now)], [
    [['Үзлэг хийсэн', 'ok'], VISIT_STATE.cancelled, ['Асуумж ирсэн', 'ok']], [['Үзлэг хийсэн', 'ok'], VISIT_STATE.cancelled, ['Асуумжгүй', 'off']],
  ]);
  assert.deepEqual(visitBadges({ ...v, state: 'lapsed', invite: 'none', doneAt: 9 }, now), [VISIT_STATE.lapsed]);
  // Туршилтын асуумж: «Баталгаажсан», «Урилга яваагүй» гэж жинхэнэ үзлэг шиг харагдахгүй
  const mock = { ...v, invite: 'none', sample: true, test: true, forms: true, form: null };
  assert.deepEqual(visitBadges(mock, now), [['Асуумж хүлээж буй', 'wait'], ['Туршилтын асуумж', 'idle']]);
  assert.deepEqual(visitBadges({ ...mock, form, doneAt: 9 }, now), [['Үзлэг хийсэн', 'ok'], ['Асуумж ирсэн', 'ok'], ['Туршилтын асуумж', 'idle']]);
  // Дэлгэрэнгүйн мөр
  const at = (ms) => `T${ms}`;
  const line = (more, t = now) => formText({ ...v, forms: true, form: null, wipedAt: 0, ...more }, t, at);
  assert.deepEqual([line({}), line({}, 3_000), line({ forms: false }), line({ state: 'awaiting' })], ['Хараахан ирээгүй', 'Ирээгүй', '', '']);
  assert.deepEqual([line({ form }), line({ form: { ...form, photos: 0, asked: true } }), line({ wipedAt: 7 }), line({ wipedAt: 7, form })],
    ['T5-д ирсэн, 3 зурагтай', 'T5-д ирсэн, зураггүй. Эмч зураг дахин хүссэн', 'T7-д хариулт, зургийг устгасан', 'T5-д ирсэн, 3 зурагтай']);
  assert.match(line({ form: { ...form, oldLink: true } }), /^T5-д ирсэн, 3 зурагтай\. Хаяг засахаас ӨМНӨХ холбоосоор ирсэн/);
  // Эмч хариултыг нээсэн үү; эмчийн хаяг яагаад хоосон байна
  assert.deepEqual([openedText({ form: null, openedAt: 0 }, at), openedText({ form, openedAt: 0 }, at), openedText({ form, openedAt: 4 }, at), openedText({ form, openedAt: 4, sample: true }, at)], ['', 'Хараахан нээгээгүй', 'T4-д нээсэн', '']);
  assert.deepEqual([doctorMail({ doctorEmail: 'e@example.org', doctorWaits: false }), doctorMail({ doctorEmail: '', doctorWaits: false })], ['e@example.org', 'и-мэйл оруулаагүй']);
  assert.match(doctorMail({ doctorEmail: '', doctorWaits: true }), /баталгаажуулаагүй.*\/admin\/online/);
  // Сануулга, мэдэгдэл: серверийн NOTES-ийн нэр бүрт мөр; яваагүйг харуулахгүй, очсон эсэх нь тодорхойгүйг нуухгүй
  assert.deepEqual(Object.keys(NOTE).sort(), Object.keys(NOTES).sort());
  assert.deepEqual(noteLines({ day: { state: 'sent', at: 1 }, soon: { state: 'none', at: 0 }, photos: { state: 'unsure', at: 2 }, form: { state: 'sending', at: 3 } }, at),
    ['Өмнөх өдрийн сануулга: T1-д илгээсэн', 'Зураг дахин хүссэн захидал: T2-д илгээсэн, очсон эсэх тодорхойгүй', 'Эмчид очсон мэдэгдэл: илгээж байна']);
  for (const junk of [null, undefined, {}]) assert.deepEqual(noteLines(junk, at), []);

  // Боломжтой үйлдэл: серверийн canFix / resend-ийн нөхцөлтэй ижил
  const can = (x, t) => Object.entries(visitActions(x, t)).filter(([, yes]) => yes).map(([name]) => name).join();
  assert.deepEqual(visitActions(v, 1_000), { check: true, email: true, resend: true, ack: false });
  assert.equal(can(v, 2_500), 'check,email,resend', 'үзлэг эхэлсэн ч дуустал: хаягийг засаж, холбоосыг илгээж болно');
  assert.equal(can(v, 3_000), 'check');
  assert.equal(can({ ...v, state: 'awaiting' }, 1_000), 'check,email');
  for (const state of ['lapsed', 'cancelled']) assert.equal(can({ ...v, state }, 1_000), 'check', state);
  assert.equal(can({ ...v, state: 'cancelled', flags: ['refund'], acked: [] }, 9_000), 'check,ack', '«Шийдсэн»: цаг нь өнгөрсөн, цуцлагдсан ч');
  for (const x of [{ flags: [] }, { flags: ['refund'], acked: ['refund'] }, { flags: ['no_form', 'toString'] }, { flags: null }]) assert.equal(can({ ...v, ...x }, 9_000), 'check');
  assert.deepEqual(openFlags({ flags: ['refund', 'no_form', 'missing', 'urgent'], acked: ['missing'] }), ['refund', 'urgent'], 'улаан, шийдээгүй нь л');
  for (const none of [null, undefined, {}]) assert.deepEqual(openFlags(none), []);
  assert.deepEqual([ackResult({ flags: ['refund', 'no_form'], acked: ['refund'] })[1], ackResult({ flags: ['refund', 'urgent'], acked: ['refund'] })[1]], ['ok', 'err']);
  for (const none of [null, { ...v, sample: true, flags: ['refund'] }]) assert.equal(can(none, 1_000), '', 'зохиомол үзлэгт захиалга, урилга байхгүй');

  const letters = (customer, doctor) => ({ ...v, invite: 'sent', meet: 'https://meet.google.com/a', letters: { customer: { state: customer }, doctor: { state: doctor }, former: { state: 'none' } } });
  assert.deepEqual(resendResult('invite', 'a@example.com', letters('sent', 'sent')), ['Урилгыг a@example.com хаяг руу илгээлээ.', 'ok']);
  assert.deepEqual(resendResult('mail', 'a@example.com', letters('sent', 'none')), ['Урилгыг a@example.com хаяг руу дахин илгээлээ.', 'ok']);
  // Нэг нь очоод нөгөө нь дутуу: ногоон болгохгүй
  for (const state of ['failed', 'unsure', 'waiting']) assert.deepEqual(resendResult('invite', 'a@example.com', letters('sent', state)), ['Урилгыг a@example.com хаяг руу илгээлээ. Нөгөө захидал дутуу хэвээр, «Урилга» мөрийг харна уу.', ''], state);
  assert.deepEqual(resendResult('changed', '', letters('sent', 'sent')), ['Энэ хооронд төлөв нь өөрчлөгдсөн тул юу ч илгээгээгүй. Дээрх төлвийг шалгаад, шаардлагатай бол дахин дарна уу.', '']);
  for (const how of ['none', undefined, 'x']) for (const now of [undefined, { ...v, meet: '' }, { ...v, invite: 'failed', meet: '' }, letters('sent', 'failed')]) assert.equal(resendResult(how, '', now)[1], 'err', String(how));
  assert.deepEqual(resendResult('none', '', letters('sent', 'unsure')), ['Google хариу өгөөгүй тул урилга очсон эсэх тодорхойгүй. 2 минут хүлээгээд дахин дарна уу.', 'err'], '«систем өөрөө оролдоно» гэж худал хэлэхгүй');
  // Meet холбоос хараахан алга: алдаа биш, хүлээнэ
  assert.deepEqual(resendResult('soon', '', { ...v, meet: '' }), ['Google Meet холбоос хараахан үүсээгүй тул урилга яваагүй байна. Холбоос үүсмэгц систем өөрөө илгээнэ.', '']);
  // Дарах үед үзлэг нь цуцлагдсан байсан: очсон нь урилга биш
  for (const now of [letters('sent', 'sent'), undefined]) assert.deepEqual(resendResult('ended', '', now), ['Үзлэг цуцлагдсан, эсвэл цаг нь өнгөрсөн байна: урилга илгээгээгүй. Хэнд юу очсоныг «Урилга» мөрөөс харна уу.', 'err']);
  const two = { ...v, name: 'Бат Болд', email: 'a@example.com', doctor: 'Б.Зохиомол', doctorEmail: 'e@example.org' };
  assert.equal(addresses(two, ['customer', 'doctor'], true), 'Бат Болд: a@example.com, Б.Зохиомол эмч: e@example.org');
  assert.deepEqual([addresses(two, ['doctor']), addresses(two, []), addresses(two, undefined)], ['e@example.org', '', '']);

  // Нэг хүний загвартай урилга: серверийн letterView-ийн төлөв бүр (`none` = мөргүй); очсон эсэх нь тодорхойгүйг «илгээсэн» гэж дуусгахгүй
  const say = (l) => letterText(l, (ms) => `T${ms}`);
  assert.deepEqual([say({ state: 'sent', at: 5, err: '' }), say({ state: 'sending', at: 5 }), say({ state: 'unsure', at: 5 }), say({ state: 'waiting', at: 0 }), say({ state: 'none', at: 0 }), say(undefined), say({ state: 'x' })],
    ['T5-д илгээсэн', 'илгээж байна', 'T5-д илгээсэн, очсон эсэх тодорхойгүй', 'удахгүй явна', '', '', '']);
  assert.equal(say({ state: 'failed', at: 5, err: 'http_403_quotaExceeded' }), 'яваагүй. Google-ийн өдрийн хязгаарт хүрлээ. Систем өөрөө дахин оролдоно.');
  const view = flow.slice(flow.indexOf('export function letterView'));
  for (const s of new Set([...listOf(/const LETTER = \[([^\]]+)\]/), ...[...view.slice(0, view.indexOf('\n}')).matchAll(/state: '([a-z]+)'/g)].map((m) => m[1])])) assert.equal(say({ state: s, at: 5, err: 'x' }) === '', s === 'none', s);

  // «Урилга» мөр: хүн бүрд ямар захидал очсон. Урилга, цуцлалт хоёрыг андуурахгүй; цуцлагдсаныг мэдээгүй үлдсэн хүнийг тэр чигээр нь хэлнэ
  const l = (state, gone = false) => ({ state, at: state === 'waiting' || state === 'none' ? 0 : 5, err: state === 'failed' ? 'timeout' : '', gone });
  const lines = (more, customer, doctor = l('none'), former = l('none')) => letterLines({ ...v, ...more, letters: { customer, doctor, former } }, (ms) => `T${ms}`);
  assert.deepEqual(lines({}, l('sent'), l('waiting')), ['Үйлчлүүлэгчид: T5-д илгээсэн', 'Эмчид: удахгүй явна']);
  assert.deepEqual(lines({}, l('sent'), l('sent'), l('sent', true)), ['Үйлчлүүлэгчид: T5-д илгээсэн', 'Эмчид: T5-д илгээсэн', 'Өмнөх эмчид: мэдэгдэл T5-д илгээсэн']);
  // Өмнөх эмч хэн болох нь өөр хаана ч байхгүй: очоогүй бол хэн рүү залгахаа эндээс мэднэ
  assert.deepEqual(lines({ formerDoctor: 'Б.Өмнөх' }, l('sent'), l('sent'), l('unsure', true)).at(-1), 'Өмнөх эмчид (Б.Өмнөх): мэдэгдэл T5-д илгээсэн, очсон эсэх тодорхойгүй');
  assert.deepEqual(lines({ state: 'cancelled' }, l('sent', true), l('unsure', true)), ['Үйлчлүүлэгчид: цуцлалтын мэдэгдэл T5-д илгээсэн', 'Эмчид: цуцлалтын мэдэгдэл T5-д илгээсэн, очсон эсэх тодорхойгүй']);
  assert.match(lines({ state: 'cancelled' }, l('failed', true))[0], /^Үйлчлүүлэгчид: цуцлалтын мэдэгдэл яваагүй\. Google.* — систем өөрөө дахин оролдоно\.$/);
  // Хаяг нь алга эмч (сервер `untold`-оор хэлнэ): урилга нь очсон, юуг нь мэдээгүйг тэр чигээр нь
  assert.deepEqual(lines({ state: 'cancelled' }, l('sent', true), { ...l('sent'), untold: 'cancelled' }), ['Үйлчлүүлэгчид: цуцлалтын мэдэгдэл T5-д илгээсэн', 'Эмчид: урилга T5-д илгээсэн. Баталгаажсан хаяггүй тул цуцлагдсаныг МЭДЭГДЭЭГҮЙ']);
  assert.deepEqual(lines({ formerDoctor: 'Б.Өмнөх' }, l('sent'), l('sent'), { ...l('sent'), untold: 'passed' }).at(-1), 'Өмнөх эмчид (Б.Өмнөх): урилга T5-д илгээсэн. Баталгаажсан хаяггүй тул өөр эмчид шилжсэнийг МЭДЭГДЭЭГҮЙ');
  assert.match(lines({}, l('sent'), { ...l('sent'), untold: 'constructor' })[1], /цуцлагдсаныг МЭДЭГДЭЭГҮЙ$/, 'танихгүй утга: анхааруулга нь алга болохгүй');
  // Серверийн (flow.js ending) гаргадаг утга бүр өөрийн үгтэй
  const ending = flow.slice(flow.indexOf('\nfunction ending('));
  const ends = new Set([...ending.slice(0, ending.indexOf('\n}\n')).matchAll(/(?:return|\?) '([a-z]+)'/g)].map((m) => m[1]));
  assert.deepEqual([...ends].map((untold) => / тул (.+) МЭДЭГДЭЭГҮЙ$/.exec(lines({}, l('sent'), { ...l('sent'), untold })[1])[1]), ['цуцлагдсаныг', 'өөр эмчид шилжсэнийг'], [...ends].join());
  for (const none of [undefined, null, {}]) assert.deepEqual(letterLines({ ...v, letters: none }, String), []);

  // «Одоо шалгах»: ногоон «шалгалаа» зөвхөн UB Beauty уншигдаж, урилгын ажил дууссан үед (consult-admin-page.test.mjs дэлгэц дээр шалгана)
  const got = (customer, doctor = l('sent'), former = l('none')) => ({ letters: { customer, doctor, former } });
  const seen = { state: 'booked', invite: 'sent', endMs: 9_000, ubError: '', error: '', flags: [], ...got(l('sent')) };
  const quiet = got(l('none'), l('none'));
  for (const over of [{}, { state: 'awaiting', ...quiet }, { state: 'lapsed', ...quiet }, { state: 'cancelled', ...got(l('sent', true), l('sent', true)) }, { state: 'cancelled', ...quiet }, { endMs: 500, ...got(l('failed'), l('waiting')) }, { flags: null }, { letters: null }]) {
    assert.deepEqual(visitCheckResult({ ...seen, ...over }, 1_000), ['UB Beauty, Google-ээс шалгалаа.', 'ok'], JSON.stringify(over));
  }
  // Хэн нэгнийх нь дуусаагүй: үйлчлүүлэгч, эмч, өмнөх эмч ижил; тэмдэглэл нь бичигдээгүй (`error`) бол захидал нь хүлээж байгаа ч алдаа
  for (const over of [got(l('failed')), got(l('sent'), l('failed')), { state: 'cancelled', ...got(l('sent', true), l('failed', true)) }, got(l('sent'), l('sent'), l('failed', true)), { error: 'timeout', ...got(l('waiting')) }, { endMs: 500, ...got(l('failed', true)) }]) {
    assert.match(visitCheckResult({ ...seen, ...over }, 1_000).join('|'), /Google талд ДУУСААГҮЙ.*\|err$/, JSON.stringify(over));
  }
  for (const over of [got(l('waiting')), got(l('sent'), l('sending')), { state: 'cancelled', ...got(l('waiting', true)) }]) assert.match(visitCheckResult({ ...seen, ...over }, 1_000).join('|'), /Захидал явж байна.*\|$/, JSON.stringify(over));
  assert.match(visitCheckResult({ ...seen, ...got(l('sent'), l('unsure')) }, 1_000).join('|'), /очсон эсэх нь тодорхойгүй.*утсаар лавлана уу\.\|err$/);
  // Хэлэх хаяггүй хүн үлдсэн бол ногоон «шалгалаа» гэхгүй (цаг нь өнгөрсөн рүү зөөгдсөн ч)
  for (const over of [{ state: 'cancelled', ...got(l('sent', true), { ...l('sent'), untold: 'cancelled' }) }, { endMs: 500, ...got(l('sent', true), { ...l('sent'), untold: 'cancelled' }) }, got(l('sent'), l('sent'), { ...l('sent'), untold: 'passed' })]) {
    assert.deepEqual(visitCheckResult({ ...seen, ...over }, 1_000), ['UB Beauty, Google-ээс шалгалаа. Мэдэгдэх хаяггүй хүн байна: «Урилга» мөрийг хараад утсаар хэлнэ үү.', 'err']);
  }
  for (const v of [null, undefined, { ...seen, ubError: 'timeout' }]) assert.match(visitCheckResult(v, 1_000).join('|'), /^UB Beauty-ээс уншиж ЧАДСАНГҮЙ.*дахин дарна уу\.\|err$/);
  for (const ubError of ['key', 'paused']) assert.match(visitCheckResult({ ...seen, ubError }, 1_000)[0], /Хөгжүүлэгчид хэлнэ үү\.$/);
  assert.match(visitCheckResult({ ...seen, invite: 'none', flags: ['missing'] }, 1_000).join('|'), /ОЛДСОНГҮЙ.*\|err$/);
  // Төлбөргүй баталгаажсан: урилга ажилтныг хүлээж байна — «ажил явж байна» гэвэл хэзээ ч ирэхгүйг хүлээнэ
  const held = { ...seen, invite: 'none', flags: ['on_hold'], email: 'a@example.com' };
  assert.deepEqual([onHold(held), onHold(seen), onHold(null)], [true, false, false]);
  assert.match(visitCheckResult(held, 1_000).join('|'), /төлбөр бүртгэгдээгүй хэвээр.*\|$/);
  assert.match(adoptResult(held).join('|'), /^Бүртгэлээ\. Төлбөр бүртгэгдээгүй.*«Урилга илгээх» дарна уу\.\|$/);
  assert.deepEqual(adoptResult({ ...held, flags: [], invite: 'sent' }), ['Бүртгэлээ. Урилгыг a@example.com хаяг руу илгээлээ.', 'ok']);
  // Амжилт гэж зөвхөн урилга хоёуланд нь хүрсэн үед: явсангүй, тодорхойгүй, эмчид очоогүй, өөр цонх түрүүлснийг нуухгүй
  assert.deepEqual(adoptResult({ ...held, flags: [], invite: 'failed' }), ['Бүртгэлээ. Харин урилга ЯВСАНГҮЙ: шалтгааныг доорх улаан мөрөөс харна уу. Систем өөрөө дахин оролдоно.', 'err']);
  assert.deepEqual(adoptResult({ ...held, flags: [], invite: 'unsure' }), ['Бүртгэлээ. Урилга очсон эсэх тодорхойгүй: «Урилга» мөрийг харна уу.', '']);
  assert.deepEqual(adoptResult({ ...held, flags: [], invite: 'none' }), ['Бүртгэлээ. Урилга удахгүй очно.', '']);
  assert.deepEqual(adoptResult({ ...held, flags: ['doctor_email'], invite: 'sent' }), ['Бүртгэлээ. Урилгыг a@example.com хаяг руу илгээлээ. ЭМЧИД ОЧООГҮЙ: цагийг нь эмчид утсаар хэлнэ үү.', '']);
  assert.deepEqual(adoptResult({ ...held, flags: [], invite: 'sent' }, true, 'b@example.com'), ['Энэ үзлэгийг өөр цонхноос a@example.com хаягаар аль хэдийн бүртгэсэн байна. Таны бичсэн хаяг руу юу ч очоогүй.', '']);
  assert.deepEqual([adoptResult({ ...held, flags: [], invite: 'sent' }, true, 'a@example.com')[1], adoptResult({ ...held, flags: [], invite: 'sent' }, true, ' A@Example.com ')[1]], ['ok', 'ok']);
  // Эмчийн хаяг баталгаатай ч захидал нь хараахан яваагүй: ногоон биш
  for (const state of ['waiting', 'failed']) assert.deepEqual(adoptResult({ ...held, flags: [], invite: 'sent', letters: { doctor: { state } } }), ['Бүртгэлээ. Урилгыг a@example.com хаяг руу илгээлээ. Эмчид хараахан очоогүй: систем өөрөө дахин илгээнэ, «Урилга» мөрийг харна уу.', '']);
  assert.equal(adoptResult({ ...held, flags: [], invite: 'sent', letters: { doctor: { state: 'sent' } } })[1], 'ok');

  const day = 86_400_000;
  const noon = Date.parse('2027-01-12T04:00:00Z');   // Улаанбаатарт 12:00
  assert.deepEqual([dayMark(noon + 3_600_000, noon), dayMark(noon + day, noon), dayMark(noon + 2 * day, noon), dayMark(noon - day, noon), dayMark(0, noon), dayMark(NaN, noon)], ['Өнөөдөр', 'Маргааш', '', '', '', '']);
  assert.equal(dayMark(Date.parse('2027-01-12T16:30:00Z'), noon), 'Маргааш', 'Улаанбаатарын 00:30 = маргааш (UTC-ээр мөн өдөр)');
  assert.deepEqual([visitsMeta(null), visitsMeta([], 'ahead'), visitsMeta([], 'past'), visitsMeta([], 'alert'), visitsMeta([1, 2], 'ahead', false), visitsMeta([1, 2], 'alert', true), visitsMeta([1, 2], 'past', true)],
    ['', 'Ирэх онлайн үзлэг алга.', 'Өнгөрсөн онлайн үзлэг алга.', 'Шийдэх зүйл алга.', '2 үзлэг.', 'Эхний 2 үзлэгийг харуулж байна.', 'Сүүлийн 2 үзлэг.']);
  // Тоо нь 1 атлаа жагсаалт хоосон (сайт захиалга авахаа зогсоосон): «Шийдэх зүйл алга» гэхгүй, хаанаас харахыг хэлнэ
  assert.match(visitsMeta([], 'alert', false, true), /^Шийдэх үзлэг алга\. Сайт захиалга авахаа зогсоосон .*дээд талын улаан мөр/);
  assert.equal(visitsMeta([], 'ahead', false, true), 'Ирэх онлайн үзлэг алга.');
});

test('Google-ийн богино код, Meet-ийг нээлттэй болгох үр дүн: юу хийхийг хэлнэ, кодыг нуухгүй', () => {
  assert.equal(googleCodeMsg(''), '');
  assert.equal(googleCodeMsg(undefined), '');
  assert.match(googleCodeMsg('reconnect_invalid_grant'), /«Дахин холбох» дарна уу/);
  assert.match(googleCodeMsg('not_connected'), /«Дахин холбох» дарна уу/);
  for (const c of ['timeout', 'network', 'http_503_backendError', 'bad_response']) assert.match(googleCodeMsg(c), /систем өөрөө дахин оролдоно/, c);
  // Урилгыг систем өөрөө дахин оролддог: түр саатлын «та дахин оролдоно уу» энд гарахгүй; хүн өөрөө хийх алхам (холбох, идэвхжүүлэх) хэвээр
  for (const [reason, text] of Object.entries(GOOGLE_REASON)) {
    const said = googleCodeMsg(`http_403_${reason}`);
    if (/(Түр хүлээгээд|Маргааш) дахин оролдоно уу\.$/.test(text)) assert.match(said, /^Google-ийн [^.]+\. Систем өөрөө дахин оролдоно\.$/, reason);
    else if (reason !== 'accessNotConfigured') assert.equal(said, text, reason);
  }
  assert.match(googleCodeMsg('http_403_SERVICE_DISABLED'), /идэвхжээгүй/);
  assert.equal(googleCodeMsg('http_400_constructor'), 'Google татгалзсан (http_400_constructor).');
  assert.equal(openResult(undefined), '');
  assert.match(openResult('ok'), /«холбоостой хүн шууд орно» болголоо/);
  assert.match(openResult('no_link'), /амжсангүй/);
  for (const c of ['http_403_SERVICE_DISABLED', 'http_400_INVALID_ARGUMENT', 'timeout']) assert.ok(openResult(c).includes(`(${c})`) && openResult(c).includes('урилга өөрөө хэвийн'), c);
  const g = { connected: true, broken: false, meetScope: true };
  assert.deepEqual(openMeetNote(false, g), ['', false]);
  assert.deepEqual(openMeetNote(true, null), ['', false], 'төлөв уншаагүй бол таахгүй');
  assert.equal(openMeetNote(true, { ...g, connected: false })[1], true);
  assert.match(openMeetNote(true, { ...g, meetScope: false })[0], /Нэмэлт зөвшөөрөл дутуу/);
  assert.equal(openMeetNote(true, g)[1], false);
  // Зааж буй товч HTML-д яг ийм нэртэй
  assert.ok(HTML.includes('id="csMeetConnect" hidden>Meet-ийн нэмэлт зөвшөөрөл өгөх</button>'));
});

test('тохиргоо: бэлэн эсэх мөрүүд, эмчийн хаягийн анхааруулга, шалгалт серверийнхтэй ижил; HTML-ийн хязгаар серверийнхээс зөрөхгүй', () => {
  const now = 100 * 60_000 * 60;
  const when = (v) => `T${v}`;
  const base = { ready: { ub: true, cron: true, forms: true }, sweep: { at: now - 60_000, failed: 0 }, doctorsError: '' };
  assert.deepEqual(readyRows(null, now, when), []);
  assert.deepEqual(readyRows(base, now, when).map((r) => r.ok), [true, true, true]);
  assert.equal(readyRows(base, now, when)[1].note, `ажиллаж байна, сүүлд T${now - 60_000}`);
  const row = (more) => readyRows({ ...base, ...more }, now, when);
  assert.deepEqual([row({ ready: { ub: false, cron: true } })[0].ok, row({ doctorsError: 'network' })[0].ok], [false, false]);
  assert.match(row({ ready: { ub: true, cron: false } })[1].note, /тохируулаагүй/);
  assert.match(row({ sweep: { at: 0, failed: 0 } })[1].note, /хараахан ажиллаагүй/);
  for (const forms of [false, undefined, 'yes']) assert.deepEqual([row({ ready: { ub: true, cron: true, forms } })[2].ok, /идэвхгүй: зургийн/.test(row({ ready: { ub: true, cron: true, forms } })[2].note)], [false, true], String(forms));
  const late = row({ sweep: { at: now - SWEEP_LATE_MS - 1, failed: 0 } })[1];
  assert.deepEqual([late.ok, /АЖИЛЛААГҮЙ/.test(late.note)], [false, true]);
  const failed = row({ sweep: { at: now - 1, failed: 2 } })[1];
  assert.deepEqual([failed.ok, /2 үзлэг дээр алдаа/.test(failed.note)], [false, true]);

  // Устгалын үлдэгдэл: дуусаагүйг «устгалаа» гэж ногоон болгохгүй; байхгүй бол мөр нь ч гарахгүй
  for (const none of [[], undefined, null, 'photos', ['x']]) assert.deepEqual(eraseResult('Устгалаа.', none), ['Устгалаа.', 'ok']);
  assert.deepEqual(eraseResult('Устгалаа.', ['photos', 'calendar']), ['Устгалаа. Харин зургийн файлыг хадгалах сангаас, календарийн тэмдэглэлийг Google-ээс арилгаж амжсангүй: систем өөрөө дахин оролдож дуусгана.', '']);
  assert.deepEqual([undefined, 0, '2', NaN].map((stuck) => row({ stuck }).length), [3, 3, 4, 3]);
  assert.deepEqual([row({ stuck: 2 })[3].ok, row({ stuck: 2 })[3].label, /^2 үзлэгийн устгасан зураг эсвэл календарийн тэмдэглэл/.test(row({ stuck: 2 })[3].note)], [false, 'Устгал', true]);

  const A = '8bf02f98-96a1-4f7b-8c64-fac6d0ff6af8';
  const B = '8545893f-510b-4d53-8dda-f09a2a0cb45d';
  assert.equal(doctorsNote([{ id: A, name: 'А', email: 'a@example.com', gone: false }]), '');
  assert.match(doctorsNote([{ id: A, name: 'А', email: '', gone: false }, { id: B, name: 'Б', email: '', gone: false }]), /^Нэг ч эмчийн и-мэйл/);
  assert.match(doctorsNote([{ id: A, name: 'А', email: 'a@example.com', gone: false }, { id: B, name: 'Б', email: '', gone: false }]), /^Б — 1 эмчийн и-мэйл оруулаагүй байна: тэдэнд урилга ОЧИХГҮЙ/);
  assert.equal(doctorsNote([{ id: A, name: 'А', email: '', gone: true }]), '', 'захиалга авахаа больсон эмчийг шаардахгүй');
  assert.equal(doctorsNote(null), '');

  // Хөтчийн шалгалт = серверийн cleanSettings: аль нэг нь зөвшөөрч, нөгөө нь татгалздаг тохиолдол байх ёсгүй
  const limits = { minNoticeH: MAX_MIN_NOTICE_H, notice: NOTICE_LIMITS };
  const EMAIL_RE = new RegExp(/export const EMAIL_RE = \/(.+)\/;/.exec(CALLS)[1]);
  const good = { mode: 'test', minNoticeH: 3, openMeet: false, alertEmail: '', notices: { refund: 'Төлсөн төлбөрийг буцаан олгохгүй.', reschedule: 'Нэг өдрийн өмнө 7600-0505 руу залгана уу.' }, doctors: [{ id: A, name: 'А', email: 'a@example.com' }, { id: B, name: 'Б', email: '' }] };
  const cur = readSettings({});
  const server = (v) => cleanSettings(v, cur, { nowMs: 1, by: 'x@example.com' });
  assert.deepEqual(settingsErrors(good, limits, EMAIL_RE), []);
  assert.equal(server(good).error, undefined);
  const cases = [
    [{ minNoticeH: -1 }, 'minNoticeH'], [{ minNoticeH: 1.5 }, 'minNoticeH'], [{ minNoticeH: MAX_MIN_NOTICE_H + 1 }, 'minNoticeH'], [{ minNoticeH: NaN }, 'minNoticeH'],
    [{ notices: { ...good.notices, refund: 'богино' } }, 'refund'], [{ notices: { ...good.notices, reschedule: 'х'.repeat(NOTICE_LIMITS.max + 1) } }, 'reschedule'],
    [{ notices: { ...good.notices, refund: `${good.notices.refund} <b>` } }, 'refund'],
    [{ doctors: [{ id: A, name: 'А', email: 'буруу' }] }, A], [{ doctors: [{ id: A, name: 'А', email: 'a@b' }] }, A], [{ alertEmail: 'буруу' }, 'alertEmail'],
  ];
  for (const [patch, field] of cases) {
    const v = { ...good, ...patch };
    const errs = settingsErrors(v, limits, EMAIL_RE);
    assert.deepEqual(errs.map((e) => e.field), [field], JSON.stringify(patch).slice(0, 80));
    assert.match(errs[0].msg, MONGOLIAN);
    const r = server(v);
    assert.ok(r.error, `сервер мөн татгалзах ёстой: ${field}`);
    assert.equal(r.field, field);
    assert.ok(settingsField(field), field);
  }
  for (const edge of [{ alertEmail: 'ner@example.com' }, { minNoticeH: 0 }, { minNoticeH: MAX_MIN_NOTICE_H }, { notices: { refund: 'х'.repeat(NOTICE_LIMITS.min), reschedule: 'х'.repeat(NOTICE_LIMITS.max) } }]) {
    assert.deepEqual(settingsErrors({ ...good, ...edge }, limits, EMAIL_RE), []);
    assert.equal(server({ ...good, ...edge }).error, undefined, JSON.stringify(edge).slice(0, 60));
  }
  // Нэг хаягийг хоёр эмчид, илгээгч хаягийг эмчид: зөвхөн сервер барьдаг, гэхдээ аль талбар болохыг хэлдэг
  for (const [email, code] of [['a@example.com', 'dup_email'], [CONSULT_SENDER_EMAIL, 'sender_email']]) {
    const r = server({ ...good, doctors: [good.doctors[0], { id: B, name: 'Б', email }] });
    assert.deepEqual([r.error, settingsField(r.field), settingsErrMsg({ apiCode: r.error })], [code, `cs-doc-${B}`, ERR[code]]);
  }
  assert.deepEqual(['minNoticeH', 'refund', 'reschedule', 'openMeet', 'alertEmail', A].map(settingsField), ['cs-notice-h', 'cs-refund', 'cs-reschedule', 'cs-openmeet', 'cs-alert-email', `cs-doc-${A}`]);
  for (const junk of ['mode', 'doctors', 'constructor', '', null, undefined, '"><img']) assert.equal(settingsField(junk), '', String(junk));
  for (const id of ['cs-notice-h', 'cs-refund', 'cs-reschedule', 'cs-openmeet', 'cs-alert-email']) assert.equal((HTML.match(new RegExp(`\\sid="${id}"`, 'g')) || []).length, 1, id);
  assert.ok(HTML.includes(`min="0" max="${MAX_MIN_NOTICE_H}" step="1"`));
  assert.equal((HTML.match(new RegExp(`<textarea id="cs-(refund|reschedule)" maxlength="${NOTICE_LIMITS.max}" data-count-chars`, 'g')) || []).length, 2);
  // Горимууд: HTML-д аль нь ч сонгоогүй — уншиж дуустал худал горим харуулахгүй
  const modes = [...HTML.matchAll(/<input type="radio" name="cs-mode" value="(\w+)"( checked)?( disabled)?>/g)].map((m) => [m[1], !!m[2], !!m[3]]);
  assert.deepEqual(modes, MODES.map((m) => [m, false, false]));
  // Хадгалсны хариу ирээгүй бол «болсонгүй» гэхгүй (хадгалагдсан байж болно); сервер ТОДОРХОЙ татгалзсан бол ердийн тайлбар
  for (const code of ['network', 'client_timeout', 'server_error']) assert.match(settingsErrMsg({ apiCode: code }), /хадгалагдсан эсэх тодорхойгүй.*«Дахин ачаалах»/, code);
  for (const code of ['conflict', 'bad_email', 'bad_settings', 'not_open', 'store_error', 'unauthorized']) assert.equal(settingsErrMsg({ apiCode: code }), ERR[code], code);
});

test('эмчийн хаягийн байдал: эмч өөрөө нэвтэрч баталгаажуулах хүртэл ногоон болохгүй; ажлаас гарсан эмчийн эрх үлдсэнийг хэлнэ', () => {
  const d = { email: 'a@example.com', ok: true, gone: false };
  assert.deepEqual([doctorState(d, ''), doctorState({ ...d, email: '', ok: false }, '')], [['', ''], ['', '']]);
  assert.deepEqual(doctorState(d, 'a@example.com'), ['✓ Баталгаажсан', 'ok']);
  const kinds = [[{ ...d, ok: false }, 'a@example.com', /^Эмчийг хүлээж байна: .*\/admin\/online .*урилга, үйлчлүүлэгчийн мэдээлэл очихгүй/], [d, 'b@example.com', /^Хадгалсны дараа эмч .*баталгаажуулна\.$/]];
  for (const [doctor, email, text] of kinds) { assert.equal(doctorState(doctor, email)[1], 'wait'); assert.match(doctorState(doctor, email)[0], text); }
  for (const ok of [true, false]) { assert.equal(doctorState({ ...d, ok, gone: true }, d.email)[1], 'gone'); assert.match(doctorState({ ...d, ok, gone: true }, d.email)[0], /нээх эрхтэй хэвээр.*хаягийг нь хасна уу/); }
  assert.deepEqual(doctorState({ ...d, gone: true }, ''), ['', '']);
});

test('«Нээлттэй»: админд харуулах дутуу зүйлс = серверийн шалгалт; горим солих бүрийг асууна', () => {
  const now = 1_000_000_000;
  assert.equal(SWEEP_LATE_MS, SERVER_LATE_MS);
  const a = { email: 'a@example.com', ok: true };
  const people = { full: [a], none: [], half: [a, { email: '', ok: false }], gone: [a, { email: '', ok: false, gone: true }], waits: [a, { email: 'b@example.com', ok: false }], left: [a, { email: 'b@example.com', ok: false, gone: true }] };
  let n = 0;
  const seen = new Set();
  for (const ub of [true, false]) for (const err of ['', 'ub']) for (const forms of [true, false]) for (const at of [now, now - SWEEP_LATE_MS, now - SWEEP_LATE_MS - 1, 0])
    for (const g of [{ connected: true, fault: '' }, { connected: true, fault: 'http_401_invalid_client' }, { connected: false, broken: true }]) for (const who of Object.keys(people)) for (const alertEmail of ['ner@example.com', '']) {
      const here = openGaps({ ready: { ub, forms, cron: true }, doctorsError: ub ? err : 'key', sweep: { at } }, g, people[who], now, alertEmail);
      const there = openingGaps({ ub, forms, google: g, googleFault: g.fault, sweepAt: at, alertEmail, doctors: ub && !err ? people[who].filter((d) => !d.gone) : null }, now);
      assert.deepEqual(here, there, JSON.stringify([ub, err, forms, at, g, who, alertEmail]));
      for (const c of there) { assert.match(GAP[c], MONGOLIAN, c); seen.add(c); }
      n += 1;
    }
  assert.equal(n, 1152);
  assert.deepEqual([...seen].sort(), Object.keys(GAP).sort());
  assert.equal(gapsText(['google', 'doctors', 'constructor', 5]), `Дутуу: ${GAP.google}; ${GAP.doctors}.`);
  for (const none of [[], null, undefined, 'google', ['x']]) assert.equal(gapsText(none), '');
  assert.equal(settingsErrMsg({ apiCode: 'not_open', body: { missing: ['checker'] } }), `${ERR.not_open} Дутуу: ${GAP.checker}.`);
  assert.deepEqual(modeNote('on', 'test', ['ub']), [`Одоогоор нээх боломжгүй. Дутуу: ${GAP.ub}.`, true]);
  assert.deepEqual([modeNote('on', 'test', []), modeNote('on', 'off', null), modeNote('on', 'on', ['google'])].map((x) => x[1]), [false, false, false]);
  assert.match(modeNote('on', 'on', null)[0], /Бүх үйлчлүүлэгчид нээлттэй/);
  assert.deepEqual(Object.keys(MODE_NOW), [...MODES]);
  for (const m of MODES) {
    assert.match(MODE_NOW[m], MONGOLIAN);
    if (m !== 'on') assert.deepEqual(modeNote(m, m, []), ['', false], m);
    for (const from of MODES) assert.equal(modeDialog(m, from) === null, m === from, `${from} → ${m}: солих бүрийг асууна`);
  }
  // «Унтраалттай» = зарахгүй; «Туршилт» = энгийн хүн ХУУЧИН журмаар захиалсаар байна: хоёрын ялгааг хадгалахаас өмнө, асуулт дээр нь хэлнэ
  for (const from of ['on', 'test']) { assert.match(modeNote('off', from, [])[0], /захиалах боломжгүй болно/); assert.match(modeDialog('off', from).body, /захиалах боломжгүй болж, оронд нь утасны дугаар/); }
  for (const from of ['on', 'off']) { assert.match(modeNote('test', from, [])[0], /ХУУЧИН журмаар захиална.*«Унтраалттай»-г сонгоно/); assert.match(modeDialog('test', from).body, /ХУУЧИН журмаар захиалж, төлбөрөө төлнө.*«Унтраалттай»-г сонгоно/); }
  assert.deepEqual(['on', 'off', 'test'].map((m) => [modeDialog(m, m === 'on' ? 'test' : 'on').confirm, modeDialog(m, m === 'on' ? 'test' : 'on').danger === true]), [['Нээх', false], ['Зогсоох', true], ['Шилжих', true]]);
  assert.match(modeDialog('on', 'test').body, /төлбөрөө төлнө.*эмчийн засвар.*хуульчийн хариу/);
});

test('захиалга, тохиргооны модуль: хуучин хариу, давхар даралт, хадгалаагүй өөрчлөлт', () => {
  // Нэг удаад нэг үйлдэл; гарсны дараах хариуг хаяна
  assert.match(VISITS, /async function run\([^)]*\) \{\s*if \(busy \|\| !session\.user\) return;/);
  assert.match(VISITS, /if \(mine !== openGen\) return;/);
  assert.match(VISITS, /export function teardown\(\) \{\s*gen \+= 1; openGen \+= 1;\s*rows = null;[^}]*\sclose\(\);/);
  assert.match(MODULE, /visits\.teardown\(\);/);
  // Тохиргоо: уншсан хувилбарыг (stamp) буцааж явуулна; уншаагүй бол хадгалахгүй; хадгалах мөр (registerForm) холбогдсон
  assert.match(SETTINGS, /api\('settings-save', \{ settings: v, stamp: server\.stamp \}\)/);
  assert.match(SETTINGS, /if \(!server\) \{ say\(/);
  assert.match(SETTINGS, /registerForm\('consult', \{\s*isDirty, save,/);
  assert.match(SETTINGS, /reset: \(\) => \{\s*gen \+= 1;\s*server = null; saved = null;/);
  // Дахин ачаалах: хадгалаагүй өөрчлөлттэй бол асууна
  assert.match(MODULE, /if \(settings\.isDirty\(\) && !\(await dialog\(/);
  // И-мэйл бичиж байхад жагсаалт дахин зурагдсан ч бичсэн нь үлдэнэ
  assert.match(VISITS, /value: draft/);
  assert.match(VISITS, /draft = input\.value/);
});
