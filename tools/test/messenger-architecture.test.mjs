// Messenger AI-ийн архитектурын хамгаалалт (статик): үйлчлүүлэгч рүү ИЛГЭЭХ зам ЦОР ГАНЦ (meta-send.js ← outbound.js ←
// pipeline.js), захиалгын өгөгдөлд хүрэхгүй, SDK-г зөвхөн тодорхой файл импортолно, Vercel-ийн deploy (api/, package.json) эвдрэхгүй.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { vercelIgnore } from '../lib/assets.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const walk = (dir) => readdirSync(join(ROOT, dir)).flatMap((n) => {
  const rel = `${dir}/${n}`;
  return statSync(join(ROOT, rel)).isDirectory() ? walk(rel) : rel.endsWith('.js') ? [rel] : [];
});
const API = walk('api');
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const src = Object.fromEntries(API.map((f) => [f, stripComments(readFileSync(join(ROOT, f), 'utf8'))]));

const SEND = 'api/_lib/social/meta-send.js';
const OUTBOUND = 'api/_lib/outbound.js';
const PIPELINE = 'api/_lib/pipeline.js';
const RUNTIME = 'api/_lib/runtime.js';
const UB_CLIENT = 'api/_lib/booking/ub-client.js';
const ENGINE = 'api/_lib/booking/engine.js';
const FLOW = 'api/_lib/booking/flow.js';
const PHONE = 'api/_lib/booking/phone.js';
// Admin «Захиалга»-ийн амьд төлөв (Messenger-ээс ТУСДАА зам): UB Beauty-ээс НЭГ захиалгыг уншигч + түүний admin route
const UB_READER = 'api/_lib/ub-booking-reader.js';
const ADMIN_BOOKINGS_API = 'api/_lib/admin-bookings-api.js';
const ADMIN_BOOKINGS = 'api/admin-bookings.js';
// Admin «Видео бичлэг» — бичлэг шууд оруулах (Messenger-ээс ТУСДАА зам): Vercel Blob-ийн store + цэвэрлэгээ + admin route
const VIDEO_STORE = 'api/_lib/video-store.js';
const VIDEO_SWEEP = 'api/_lib/video-sweep.js';
const ADMIN_VIDEO_API = 'api/_lib/admin-video-api.js';
const ADMIN_VIDEO = 'api/admin-video.js';
// Admin «Онлайн үзлэг» — урилга илгээх Google хаягийн холболт, туршилтын урилга (Messenger-ээс ТУСДАА зам)
const CONSULT_DIR = 'api/_lib/consult/';
const CONSULT_OAUTH = 'api/_lib/consult/google-oauth.js';
const CONSULT_HTTP = 'api/_lib/consult/google-http.js';
const CONSULT_CALENDAR = 'api/_lib/consult/calendar.js';
const CONSULT_MAILER = 'api/_lib/consult/mailer.js';
const CONSULT_CRYPTO = 'api/_lib/consult/crypto.js';
const CONSULT_TEXTS = 'api/_lib/consult/texts.js';
const CONSULT_WIRING = 'api/_lib/consult/wiring.js';
const CONSULT_ADMIN_API = 'api/_lib/consult/admin-api.js';
const CONSULT_CALLBACK = 'api/_lib/consult/google-callback.js';
const CONSULT_FLOW = 'api/_lib/consult/flow.js';
// …асуумж, зураг: дүрэм, хоёр хаяг, хувийн зургийн сан, богино захидлууд
const CONSULT_FORMS = 'api/_lib/consult/forms.js';
const CONSULT_FORM_API = 'api/_lib/consult/form-api.js';
const CONSULT_DOCTOR_API = 'api/_lib/consult/doctor-api.js';
const CONSULT_REPLY = 'api/_lib/consult/http.js';
const CONSULT_JPEG = 'api/_lib/consult/jpeg.js';
const CONSULT_PHOTOS = 'api/_lib/consult/photo-store.js';
const CONSULT_NOTICE = 'api/_lib/consult/notice-mail.js';
const CONSULT_PARTS = 'api/_lib/consult/mail-parts.js';
const CONSULT_LETTER = 'api/_lib/consult/invite-mail.js';
const CONSULT_LIMIT = 'api/_lib/consult/limit.js';
// …бүртгэлгүй орсон үзлэг, ажилтанд мэдэгдэх
const CONSULT_UNLINKED = 'api/_lib/consult/unlinked.js';
const CONSULT_ALERTS = 'api/_lib/consult/alerts.js';
const CONSULT_STAFF = 'api/_lib/consult/staff-mail.js';
const CONSULT_SIGNIN = 'api/_lib/consult/signin-mail.js';
const CONSULT_LOGO = 'api/_lib/consult/mail-logo.js';
const CONSULT_MEET = 'api/_lib/consult/meet.js';
const CONSULT_PUBLIC = 'api/_lib/consult/public-api.js';
const CONSULT_RUNNER = 'api/_lib/consult/runner.js';
const CONSULT_SETTINGS = 'api/_lib/consult/settings.js';
const CONSULT_STORE = 'api/_lib/consult/store.js';
const CONSULT_SWEEP = 'api/_lib/consult/sweep.js';
const CONSULT_TOKENS = 'api/_lib/consult/tokens.js';
const CONSULT_UB = 'api/_lib/consult/ub-consult.js';
const CONSULT_VISITS = 'api/_lib/consult/visits-admin.js';
const CONSULT_RULES = 'assets/js/consult-rules.js';
const CONSULT_SCHEMA = 'assets/js/consult-form-schema.js';
const CONSULT_ADMIN = 'api/consult-admin.js';
const CONSULT_GOOGLE = 'api/consult-google.js';
const CONSULT_SITE = 'api/consult.js';
const CONSULT_FORM = 'api/consult-form.js';
const CONSULT_DOCTOR = 'api/consult-doctor.js';
const CONSULT_CRON = 'api/cron/consult.js';
/** Файл бүрийн харьцангуй import-ууд → api/-аас эхэлсэн зам */
const localImports = (f) => [...src[f].matchAll(/(?:from\s+|import\()\s*['"](\.[^'"]+)['"]/g)]
  .map((m) => join(f, '..', m[1]).split('\\').join('/'));

test('архитектур: Send API ЗӨВХӨН meta-send.js-д; sender_action, thread control, broadcast хаана ч байхгүй', () => {
  assert.ok(API.length >= 20, 'api/ файлууд олдсонгүй');
  // Хаана ч байж болохгүй (typing/mark_seen, яриаг булаах/дамжуулах, олноор илгээх, хуучин нэртэй илгээх функц)
  const FORBIDDEN = [
    /\bsendText\b/, /\bsendToUser\b/, /sender_action/, /\bsenderAction\b/,
    /\/me\/(?:pass|take|release)_thread_control/, /\bpassThreadControl\b/, /\btakeThreadControl\b/, /\breleaseThreadControl\b/,
    /message_creatives|broadcast_messages|\/me\/message_attachments/, /MESSAGE_TAG|\bmessaging_type:\s*['"`](?:UPDATE|MESSAGE_TAG)/,
  ];
  // Зөвхөн meta-send.js-д байж болно
  const SEND_ONLY = [/\/me\/messages/, /messaging_type/, /template_type/];
  for (const [f, s] of Object.entries(src)) {
    for (const re of FORBIDDEN) assert.ok(!re.test(s), `${f}: ${re}`);
    // Ганц давхцал: Gmail API-ийн зам (`…/gmail/v1/users/me/messages/send`, онлайн үзлэгийн захидал) — Graph-ийнх биш; доор тулгана
    if (f !== SEND) for (const re of SEND_ONLY) if (!(f === CONSULT_MAILER && re === SEND_ONLY[0])) assert.ok(!re.test(s), `${f}: ${re} — илгээх хүсэлт зөвхөн meta-send.js-д`);
  }
  assert.deepEqual(src[CONSULT_MAILER].match(/\S*\/me\/messages\S*/g), ["'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';"], 'mailer.js: зөвхөн Gmail-ийн хаяг (Messenger-ийн Send API биш)');
  // Илгээх хүсэлт бүр RESPONSE (24 цагийн цонх) — өөр төрөл байхгүй
  assert.deepEqual([...src[SEND].matchAll(/messaging_type:\s*['"`](\w+)['"`]/g)].map((m) => m[1]), ['RESPONSE']);
  assert.equal((src[SEND].match(/\/me\/messages/g) || []).length, 1);
  // Graph-ийн host зөвхөн meta-client.js-д (GRAPH_BASE); meta-send.js түүнийг импортолно
  for (const [f, s] of Object.entries(src)) {
    if (f.endsWith('social/meta-client.js')) continue;
    assert.ok(!/graph\.facebook\.com/.test(s), `${f}: Graph-д хандаж байна`);
  }
  assert.ok(!/['"`]POST['"`]\s*,\s*`\/me\b/.test(src['api/_lib/social/meta-client.js']));
  // Token зөвхөн Authorization толгойд (URL-д access_token параметр байхгүй). Ганц үл хамаарах зүйл: Google-ийн OAuth token
  // endpoint-ийн ХАРИУНААС талбарыг унших (RFC 6749 §5.1 — нэр нь стандартынх) — нэг газар, зөвхөн шинж чанар унших хэлбэрээр
  for (const [f, s] of Object.entries(src)) if (f !== CONSULT_OAUTH) assert.ok(!/access_token/.test(s), `${f}: access_token (URL/биед token)`);
  assert.deepEqual(src[CONSULT_OAUTH].match(/\S*access_token\S*/g), ['str(j.access_token),'], 'google-oauth.js: token-ий хариуг унших ганц мөр');
});

test('архитектур: илгээх ЦОР ГАНЦ зам — meta-send.js ← outbound.js ← (runtime.js холбоно) ← pipeline.js; агент, admin, cron илгээхгүй', () => {
  const importers = (target) => API.filter((f) => localImports(f).includes(target));
  assert.deepEqual(importers(SEND), [OUTBOUND], 'meta-send.js-ийг зөвхөн outbound.js импортолно');
  assert.deepEqual(importers(OUTBOUND), [RUNTIME], 'outbound.js-ийг зөвхөн runtime.js (холболт) импортолно');
  for (const [f, s] of Object.entries(src)) {
    if (f !== SEND && f !== OUTBOUND) assert.ok(!/\bcreateMetaSender\b/.test(s), `${f}: createMetaSender`);
    if (f !== OUTBOUND && f !== RUNTIME) assert.ok(!/\bcreateOutbound\b/.test(s), `${f}: createOutbound`);
    // sendGuarded-ийг зөвхөн pipeline.js дуудна (outbound.js тодорхойлно)
    if (f !== OUTBOUND && f !== PIPELINE) assert.ok(!/\bsendGuarded\b/.test(s), `${f}: sendGuarded`);
    // Илгээлтийн бүртгэлийг зөвхөн outbound.js бичнэ (store.js тодорхойлно)
    if (f !== OUTBOUND && f !== 'api/_lib/store.js') assert.ok(!/\b(?:claimOutbound|finishOutbound|markSendSkipped)\b/.test(s), `${f}: илгээлтийн бүртгэл`);
  }
  // runtime.js outbound-ийг ЗӨВХӨН pipeline-д өгнө (агент, admin, cron-д хүрэхгүй): cached-д гаргахгүй
  assert.match(src[RUNTIME], /createPipeline\(\{[^}]*\boutbound\b[^}]*\}\)/);
  assert.ok(!/cached = \{[^}]*\boutbound\b/.test(src[RUNTIME]), 'outbound-ийг runtime-ын бусад хэрэглэгчид (admin, cron) ил гаргахгүй');
  for (const f of ['api/_lib/agent.js', 'api/_lib/admin-api.js', 'api/_lib/cron.js', 'api/_lib/crisis.js', 'api/_lib/eval.js', 'api/_lib/knowledge.js', 'api/admin.js', 'api/cron/daily.js']) {
    assert.ok(!/\boutbound\b/i.test(src[f].replace(/COL\.outbound/g, '')), `${f}: outbound-д хүрч байна`);
  }
  // Хүлээн авагч (PSID) зөвхөн webhook → pipeline → outbound (санах ойд): гацсан event-ийн нөхөлт, cron-д байхгүй
  assert.match(src[PIPELINE], /async function sweepStale[\s\S]*?await processThread\(h, \{ deadline \}\);/, 'sweepStale recipient-гүй дуудна');
  assert.ok(!/recipient/.test(src['api/_lib/cron.js']));
  assert.ok(!/recipient/.test(src['api/_lib/store.js']), 'store.js хүлээн авагчийг хэзээ ч хүлээж авахгүй (хадгалахгүй)');
  assert.ok(!/recipient/.test(src['api/_lib/agent.js']), 'агент хүлээн авагчийг мэдэхгүй');
  // Илгээхийн өмнө: тохиргоог дахин уншина → эзэмшинэ (claimOutbound) → илгээнэ — энэ дарааллаар
  const o = src[OUTBOUND];
  const at = (re) => { const i = o.search(re); assert.ok(i >= 0, String(re)); return i; };
  assert.ok(at(/store\.readSettings\(\)/) < at(/store\.claimOutbound\(/));
  assert.ok(at(/store\.claimOutbound\(/) < at(/await send\(\{/));
  assert.equal((o.match(/await send\(\{/g) || []).length, 1, 'нэг л илгээх дуудлага (дахин оролдлого, давталтгүй)');
  assert.ok(!/console\.(?:log|warn|error)\([^)]*(?:recipient|text|token)/i.test(o + src[SEND]), 'PSID, текст, token-ийг логлохгүй');
});

test('архитектур: захиалгын (bookings) өгөгдөлд хүрэхгүй; PSID-г хадгалахгүй (psidHash л)', () => {
  for (const [f, s] of Object.entries(src)) {
    if (f.endsWith('guardrails.js')) continue;   // LLM_FORBIDDEN_SOURCES жагсаалт
    // UB Beauty-ийн вэб сувгийн API-ийн зам (`…/bookings`) — ЗӨВХӨН ub-client.js-д (доорх тест хязгаарлана); Firestore-ийн
    // хуучин `bookings` цуглуулга (сайтын маягтын хүсэлт: нэр, утас) биш
    if (f === UB_CLIENT) continue;
    // …ба admin «Захиалга»-ийн уншигч (ЗӨВХӨН `GET …/bookings/{id}` — доорх «admin захиалгын амьд төлөв» тест хязгаарлана)
    if (f === UB_READER) continue;
    // …ба «Онлайн үзлэг»-ийн уншигч (ЗӨВХӨН `GET …/bookings/{id}`, `GET …/doctors` — доорх «онлайн үзлэг: UB Beauty» тест хязгаарлана)
    if (f === CONSULT_UB) continue;
    // …ба «Онлайн үзлэг»-ийн сан: сайтаар орсон захиалгын хуулбарыг ЗӨВХӨН уншина, нэр, утасны талбарыг авахгүй
    if (f === CONSULT_STORE) {
      assert.deepEqual([...s.matchAll(/[^\n]*(?:\bBOOKINGS\b|['"`/]bookings['"`/])[^\n]*/g)].map((m) => m[0].trim()), [
        "export const BOOKINGS = 'bookings';",
        "collection: BOOKINGS, where: [['createdAt', '>', new Date(after)], ['createdAt', '<=', new Date(until)]], orderBy: [['createdAt', 'asc']], limit,",
      ]);
      assert.match(s, /fs\.query\(\{\s*collection: BOOKINGS,[^\n]*\n\s*select: \['source', 'ubId', 'service', 'createdAt'\],\s*\}\)/);
      continue;
    }
    assert.ok(!/['"`/]bookings['"`/]/.test(s), `${f}: bookings collection`);
  }
  // store.js-д psid (hash-гүй) талбар бичигдэхгүй
  assert.ok(!/\bpsid\s*:/.test(src['api/_lib/store.js']));
  assert.ok(!/\.psid\b/.test(src['api/_lib/store.js']));
});

test('архитектур (чатаар цаг захиалах): UB Beauty-ийн захиалгын зам ЗӨВХӨН ub-client.js; engine илгээхгүй, хүлээн авагчийг мэдэхгүй; утас зөвхөн санах ойн замаар', () => {
  const importers = (target) => API.filter((f) => localImports(f).includes(target));
  // UB Beauty-ийн клиент: юу ч хадгалахгүй, юу ч илгээхгүй — store / firestore / outbound-ийг импортлохгүй
  assert.match(src[UB_CLIENT], /\/bookings/);
  assert.deepEqual(localImports(UB_CLIENT), ['api/_lib/ub-catalog-sync.js']);
  assert.deepEqual(importers(UB_CLIENT).sort(), [ENGINE, RUNTIME].sort(), 'ub-client.js-ийг зөвхөн engine.js, runtime.js (холболт) импортолно');
  assert.equal((src[UB_CLIENT].match(/X-Api-Key/g) || []).length, 1, 'түлхүүр ганц газар — толгойд');
  assert.ok(!/Origin|console\./.test(src[UB_CLIENT]), 'Origin илгээхгүй, юу ч логлохгүй');
  // Engine (UB Beauty-д захиалга үүсгэх чадвар) зөвхөн runtime.js-ээр холбогдож, ЗӨВХӨН pipeline-д очно — admin, cron, агентад үгүй
  assert.deepEqual(importers(ENGINE), [RUNTIME]);
  assert.match(src[RUNTIME], /createPipeline\(\{[^}]*\bbooking\b[^}]*\}\)/);
  assert.ok(!/cached = \{[^}]*\b(?:booking|ub)\b/.test(src[RUNTIME]), 'engine-ийг runtime-ын бусад хэрэглэгчид ил гаргахгүй');
  for (const f of ['api/_lib/agent.js', 'api/_lib/admin-api.js', 'api/_lib/cron.js', 'api/_lib/crisis.js', 'api/_lib/eval.js', 'api/_lib/knowledge.js', 'api/_lib/store.js', 'api/admin.js', 'api/cron/daily.js']) {
    assert.ok(!/createBookingEngine|createUbClient|ub-client|booking\/engine/.test(src[f]), `${f}: захиалгын engine / UB клиент`);
  }
  // Агент захиалгаас зөвхөн цэвэр тогтмол (товчны нэр) авна
  assert.deepEqual(localImports('api/_lib/agent.js').filter((p) => p.includes('/booking/')), [FLOW]);
  // booking/*: илгээх зам, хүлээн авагч (PSID), UB-ийн хариуны хориотой талбар байхгүй
  for (const f of [UB_CLIENT, ENGINE, FLOW, PHONE]) {
    assert.ok(!/recipient|\bpsid\b|sendGuarded|createOutbound|createMetaSender|meta-send|outbound\.js/.test(src[f]), `${f}: илгээх зам / хүлээн авагч`);
    assert.ok(!/internal_price|qr_image|qr_text|deeplinks|\.customer\b|allow_duplicate/.test(src[f]), `${f}: авах / илгээх ёсгүй талбар`);
  }
  // 2026-12-12: handoff-topic.js (шилжүүлгийн текстийн сэдэв) — өөрөө импортгүй цэвэр модуль (нэрийн алхмын өгүүлбэрийн шилжүүлэгт)
  // 2026-12-20: guardrails.js (таслагдсан бичвэрийн тэмдэг — нэрийн алхмын хадгалах шошгонд) — өөрөө импортгүй цэвэр модуль
  assert.deepEqual(localImports(FLOW).sort(), ['api/_lib/guardrails.js', 'api/_lib/social/disclosure.js', 'api/_lib/social/handoff-topic.js', 'api/_lib/social/intents.js'], 'flow.js цэвэр (I/O-гүй)');
  assert.deepEqual(localImports('api/_lib/guardrails.js'), [], 'guardrails.js импортгүй');
  assert.deepEqual(localImports('api/_lib/social/handoff-topic.js'), [], 'handoff-topic.js импортгүй');
  assert.deepEqual(localImports(PHONE), ['api/_lib/guardrails.js']);
  // Утас: webhook-ийн санах ой → pipeline → engine → ub-client. Өөр хаана ч (хадгалалт, агент, admin, cron) үгүй
  const PHONE_PATH = new Set(['api/_lib/webhook.js', PIPELINE, ENGINE]);
  for (const [f, s] of Object.entries(src)) if (!PHONE_PATH.has(f)) assert.ok(!/livePhone/.test(s), `${f}: livePhone`);
  assert.ok(!/phone/i.test(src['api/_lib/store.js']), 'store.js утас хүлээж авахгүй (хадгалахгүй)');
  assert.ok(!/\bphone\b/i.test(src['api/_lib/agent.js'].replace(/phone: k\.phone|k\.phone|clinicPhone/g, '')), 'агент үйлчлүүлэгчийн утсыг мэдэхгүй (эмнэлгийн утас л)');
  // Гаж нөлөөний өмнөх хаалт: preflight-ийг зөвхөн pipeline дуудаж engine-д closure-оор өгнө
  for (const [f, s] of Object.entries(src)) if (![OUTBOUND, PIPELINE, ENGINE].includes(f)) assert.ok(!/\bpreflight\b/.test(s), `${f}: preflight`);
  assert.ok(src[ENGINE].indexOf('await preflight()') < src[ENGINE].indexOf('ub.createBooking('), 'захиалга үүсгэхээс ӨМНӨ preflight');
  assert.ok(src[ENGINE].indexOf('store.reserveBookingPost(') < src[ENGINE].indexOf('ub.createBooking('), 'захиалга үүсгэхээс ӨМНӨ таг');
  assert.ok(src[ENGINE].indexOf('store.saveChatBooking(') > src[ENGINE].indexOf('ub.createBooking('));
  // Зураг / ажилтных ярианы зам (media, payStatus): төлөв уншиж тогтмол текст л буцаана — захиалга үүсгэх, шинэ урсгал эхлүүлэх,
  // утас авах зам руу ХЭЗЭЭ Ч орохгүй; илгээж чадах эсэхийг (preflight) UB Beauty-г дуудахаас өмнө шалгана
  const part = (from, to) => src[ENGINE].slice(src[ENGINE].indexOf(from), src[ENGINE].indexOf(to));
  for (const [name, code] of [['media', part('async media(', 'async payStatus(')], ['payStatus', part('async payStatus(', 'async start(')]]) {
    assert.ok(code.length > 200, `${name}: биеийг олсонгүй`);
    assert.ok(!/\bbook\(|createBooking|startFresh|reserveBookingPost|saveChatBooking|livePhone/.test(code), `${name}: захиалга үүсгэх зам`);
    assert.ok(code.indexOf('await preflight()') > 0 && code.indexOf('await preflight()') < code.indexOf('payCheck('), `${name}: төлбөр шалгахаас ӨМНӨ preflight`);
  }
  // Cron UB Beauty-ийн захиалгын API-г дуудахгүй (зөвхөн төлөв цэвэрлэнэ)
  assert.match(src['api/_lib/cron.js'], /purgeBookingState\(/);
});

test('архитектур: SDK/сангийн import — Anthropic зөвхөн claude.js, GCP зөвхөн gcp-auth.js, @vercel/functions зөвхөн entry, @vercel/blob зөвхөн хоёр сангийн давхаргад', () => {
  const importsOf = (s) => [...s.matchAll(/(?:from\s+|import\()\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
  for (const [f, s] of Object.entries(src)) {
    for (const spec of importsOf(s)) {
      if (spec.startsWith('.') || spec.startsWith('node:')) continue;
      const allowed = {
        '@anthropic-ai/sdk': ['api/_lib/claude.js'],
        'google-auth-library': ['api/_lib/gcp-auth.js'],
        '@vercel/oidc': ['api/_lib/gcp-auth.js', CONSULT_PHOTOS],
        '@vercel/functions': ['api/messenger.js'],
        '@vercel/blob': [VIDEO_STORE, CONSULT_PHOTOS],
      }[spec];
      assert.ok(allowed, `${f}: зөвшөөрөөгүй сан ${spec}`);
      assert.ok(allowed.includes(f), `${f}: ${spec}-г энд импортлохгүй`);
    }
  }
  // claude.js, gcp-auth.js, video-store.js, photo-store.js нь сангуудаа lazy import()-оор ачаална (тест npm install-гүй ажиллана)
  assert.ok(!/^import .*@anthropic-ai\/sdk/m.test(src['api/_lib/claude.js']));
  assert.ok(!/^import .*google-auth-library/m.test(src['api/_lib/gcp-auth.js']));
  for (const f of [VIDEO_STORE, CONSULT_PHOTOS]) assert.ok(!/^import .*@vercel\//m.test(src[f]), f);
  for (const dep of ['@anthropic-ai/sdk', '@vercel/blob', '@vercel/functions', '@vercel/oidc', 'google-auth-library']) {
    assert.ok(JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).dependencies[dep], dep);
  }
});

test('архитектур: import() зөвхөн тогтмол нэрээр — Vercel-ийн bundler (nft) хувьсагчтай import-ийг функцийн багцад оруулдаггүй', () => {
  // 2026-11-26: gcp-auth.js/claude.js `import(name)` → production-д google-auth-library багцад ороогүй, cron 500
  for (const [f, s] of Object.entries(src)) {
    for (const m of s.matchAll(/\bimport\s*\(([^)]*)\)/g)) {
      assert.match(m[1].trim(), /^(['"])[^'"]+\1$/, `${f}: import(${m[1].trim()}) — тогтмол нэр биш (production-д модуль олдохгүй)`);
    }
  }
  const deps = Object.keys(JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).dependencies);
  const imported = new Set(Object.values(src).flatMap((s) => [...s.matchAll(/(?:from\s+|import\()\s*['"]([^'"]+)['"]/g)].map((m) => m[1])));
  for (const d of deps) assert.ok(imported.has(d), `${d}: api/**-д тогтмол нэрээр импортлогдоогүй — функцийн багцад орохгүй`);
});

test('сан: npm install хийсэн бол бодит API манай хэрэглээтэй таарна', {
  skip: !existsSync(join(ROOT, 'node_modules/google-auth-library')) && 'node_modules алга (npm install хийгээгүй)',
}, async () => {
  const gal = await import('google-auth-library');
  assert.equal(typeof gal.ExternalAccountClient.fromJSON, 'function');
  assert.equal(typeof gal.JWT, 'function');
  const oidc = await import('@vercel/oidc');
  assert.equal(typeof oidc.getVercelOidcToken, 'function');
  const SDK = (await import('@anthropic-ai/sdk')).default;
  assert.equal(typeof new SDK({ apiKey: 'test-not-real' }).beta.messages.create, 'function');
  const fns = await import('@vercel/functions');
  assert.equal(typeof fns.waitUntil, 'function');
  // Видео хадгалалт: video-store.js-ийн дууддаг функцүүд (сан суулгаагүй хуучин node_modules-д алгасна; сүлжээгүй — зөвхөн ачаална)
  if (existsSync(join(ROOT, 'node_modules/@vercel/blob'))) {
    const blob = await import('@vercel/blob');
    // …ба онлайн үзлэгийн зургийн сан (photo-store.js): put, get, del, list
    for (const fn of ['issueSignedToken', 'presignUrl', 'parseStoreIdFromDelegationToken', 'head', 'put', 'get', 'del', 'list', 'BlobNotFoundError']) {
      assert.equal(typeof blob[fn], 'function', `@vercel/blob: ${fn}`);
    }
  }
});

test('архитектур (admin захиалгын амьд төлөв): уншигч ЗӨВХӨН GET, юу ч хадгалахгүй/логлохгүй/илгээхгүй; зөвхөн api/admin-bookings.js хүрнэ; Messenger-ийн зам хүрэхгүй', () => {
  const importers = (target) => API.filter((f) => localImports(f).includes(target));
  const r = src[UB_READER];
  // Уншигч: хоёр л зам (захиалга, өдрийн ирцийн тоо), нэг л арга (GET) — үүсгэх, өөрчлөх, төлбөр шалгах хүсэлтгүй
  assert.deepEqual([...r.matchAll(/\bget\(`([^`]*)`/g)].map((m) => m[1]), ['/bookings/${id}', '/attendance?date=${day}', '/attendance?month=${month}']);
  assert.deepEqual([...r.matchAll(/`(\/bookings[^`'"]*)`\)/g)].map((m) => m[1]), ['/bookings/${id}']);
  assert.deepEqual([...r.matchAll(/method:\s*['"`](\w+)['"`]/g)].map((m) => m[1]), ['GET']);
  assert.ok(!/POST|PUT|PATCH|DELETE|Idempotency|\bbody\s*:/.test(r), 'уншигч бичих хүсэлт явуулахгүй');
  assert.equal((r.match(/fetchImpl\(/g) || []).length, 1, 'нэг л сүлжээний дуудлага');
  assert.equal((r.match(/X-Api-Key/g) || []).length, 1, 'түлхүүр ганц газар — толгойд');
  assert.ok(!/Origin|console\./.test(r), 'Origin илгээхгүй, юу ч логлохгүй');
  // Юу ч хадгалахгүй, юу ч илгээхгүй: store / firestore / outbound / Messenger-ийн клиентийг импортлохгүй
  assert.deepEqual(localImports(UB_READER), ['api/_lib/ub-catalog-sync.js']);
  assert.ok(!/recipient|\bpsid\b|sendGuarded|createOutbound|createMetaSender|firestore|store\.js|\bstore\./i.test(r), 'уншигч: хадгалалт / илгээх зам');
  // UB Beauty-ийн хариунаас авах ёсгүй талбар (QR, банкны холбоос, нуусан үнэ, тэмдэглэл) — уншигчид огт байхгүй
  assert.ok(!/internal_price|qr_image|qr_text|deeplinks|short_url|invoice|\.note\b|allow_duplicate/.test(r), 'уншигч: авах ёсгүй талбар');
  // Уншигчид ЗӨВХӨН admin-bookings entry хүрнэ; handler нь зөвхөн token шалгагчийг импортолно (runtime, store, агентгүй)
  assert.deepEqual(importers(UB_READER), [ADMIN_BOOKINGS]);
  assert.deepEqual(importers(ADMIN_BOOKINGS_API), [ADMIN_BOOKINGS]);
  assert.deepEqual(localImports(ADMIN_BOOKINGS_API), ['api/_lib/admin-auth.js']);
  assert.deepEqual(localImports(ADMIN_BOOKINGS).sort(), [ADMIN_BOOKINGS_API, UB_READER].sort());
  assert.deepEqual(importers(ADMIN_BOOKINGS), [], 'entry-г хэн ч импортлохгүй');
  for (const [f, s] of Object.entries(src)) {
    if (f === UB_READER || f === ADMIN_BOOKINGS) continue;
    assert.ok(!/ub-booking-reader|createUbBookingReader/.test(s), `${f}: admin-ий уншигчид хүрч байна`);
    if (f !== ADMIN_BOOKINGS_API) assert.ok(!/admin-bookings-api|createAdminBookingsHandler/.test(s), `${f}: admin захиалгын handler`);
  }
  // Admin route: нэр, утас, дугаар, token-ийг логлохгүй — логийн мөр бүр тогтмол угтвартай, зөвхөн алдааны код орно
  const h = src[ADMIN_BOOKINGS_API];
  assert.deepEqual([...h.matchAll(/\blog\(([^)]*)\)/g)].map((m) => m[1].trim()), ['`[bookings] admin: нэвтрэлт татгалзсан (${code}'], 'ганц лог — тогтмол мессеж + код');
  assert.ok(!/console\.(?:log|error)\(/.test(h + src[ADMIN_BOOKINGS]));
  assert.match(h, /'Cache-Control': 'no-store'/);
  // Хамгаалалтын дараалал: Origin → Content-Type → token → биеийн хэмжээ → ids → түлхүүр → унших
  const at = (re) => { const i = h.search(re); assert.ok(i >= 0, String(re)); return i; };
  assert.ok(at(/fail\(403, 'origin'\)/) < at(/fail\(415, 'content_type'\)/));
  assert.ok(at(/fail\(415, 'content_type'\)/) < at(/await verify\(/));
  assert.ok(at(/await verify\(/) < at(/await request\.text\(\)/), 'token шалгахаас өмнө биеийг уншихгүй');
  assert.ok(at(/cleanIds\(body\.ids\)/) < at(/reader\.read\(/));
  assert.equal((h.match(/reader\.read\(/g) || []).length, 1);
});

test('архитектур (admin видео оруулах): Blob-ийн SDK-д ЗӨВХӨН video-store.js; жинхэнэ store-ийг хоёр entry л үүсгэнэ; handler-ийн хамгаалалтын дараалал; агуулгыг уншсаны ДАРАА л устгана; Messenger-ийн зам хүрэхгүй', () => {
  const importers = (target) => API.filter((f) => localImports(f).includes(target));
  const CRON = 'api/_lib/cron.js';
  const DAILY = 'api/cron/daily.js';
  // Store: зөвхөн тохиргоог импортолно (Firestore, runtime, Messenger-гүй). Түүнийг handler + цэвэрлэгээ (тогтмол, нэрийн
  // хэлбэр) ба хоёр entry (жинхэнэ store үүсгэхээр) импортолно; cron.js store-ийг deps-ээр авна
  assert.deepEqual(localImports(VIDEO_STORE), ['api/_lib/config.js']);
  assert.deepEqual(importers(VIDEO_STORE).sort(), [ADMIN_VIDEO_API, VIDEO_SWEEP, ADMIN_VIDEO, DAILY].sort());
  assert.deepEqual(localImports(VIDEO_SWEEP), [VIDEO_STORE, 'api/_lib/errors.js']);
  assert.deepEqual(importers(VIDEO_SWEEP).sort(), [ADMIN_VIDEO_API, CRON].sort());
  // firestore.js: зөвхөн бичилтийн builder (setWrite) — зөвшөөрлийн бүртгэлд; клиентийг entry deps-ээр өгнө
  assert.deepEqual(localImports(ADMIN_VIDEO_API), ['api/_lib/admin-auth.js', 'api/_lib/firestore.js', VIDEO_STORE, VIDEO_SWEEP]);
  assert.deepEqual(importers(ADMIN_VIDEO_API), [ADMIN_VIDEO]);
  assert.deepEqual(localImports(ADMIN_VIDEO).sort(), [ADMIN_VIDEO_API, 'api/_lib/firestore.js', 'api/_lib/gcp-auth.js', VIDEO_STORE].sort());
  assert.deepEqual(importers(ADMIN_VIDEO), [], 'entry-г хэн ч импортлохгүй');
  for (const [f, s] of Object.entries(src)) {
    // Жинхэнэ store-ийг ЗӨВХӨН хоёр entry үүсгэнэ — handler, цэвэрлэгээ, cron.js нь deps-ээр авна (тестүүд SDK ачаалахгүй)
    if (![VIDEO_STORE, ADMIN_VIDEO, DAILY].includes(f)) assert.ok(!/\bcreateVideoStore\b/.test(s), `${f}: createVideoStore`);
    if (f !== ADMIN_VIDEO_API && f !== ADMIN_VIDEO) assert.ok(!/admin-video-api|createAdminVideoHandler/.test(s), `${f}: admin видеоны handler`);
    // Blob-ийн SDK-ийн дуудлага, store-ийн хаяг — store-оос өөр хаана ч үгүй; env-ийн нэр — зөвхөн config.js
    // Онлайн үзлэгийн ХУВИЙН сан (photo-store.js) өөр: presigned холбоосгүй, хост нь `.private.`
    if (f !== VIDEO_STORE) assert.ok(!/\b(?:issueSignedToken|presignUrl)\b/.test(s), `${f}: Blob-ийн SDK`);
    if (f !== VIDEO_STORE) assert.ok(!/vercel-storage\.com/.test(f === CONSULT_PHOTOS ? s.replace('.private.blob.vercel-storage.com', '') : s), `${f}: Blob-ийн хаяг`);
    if (f !== 'api/_lib/config.js') assert.ok(!/BLOB_READ_WRITE_TOKEN|BLOB_STORE_ID/.test(s), `${f}: Blob-ийн env`);
  }
  // Messenger-ийн илгээх зам, хүлээн авагч, AI-тай огт холбогдохгүй
  for (const f of [VIDEO_STORE, VIDEO_SWEEP, ADMIN_VIDEO_API, ADMIN_VIDEO]) {
    assert.ok(!/recipient|\bpsid\b|sendGuarded|createOutbound|createMetaSender|runtime\.js|claude|anthropic/i.test(src[f]), `${f}: Messenger / AI-ийн зам`);
  }

  // Store: SDK-г lazy import()-оор; сүлжээний дуудлага бүр call()-оор (нэвтрэлт + хугацааны хязгаар); өөрөө юу ч логлохгүй
  const st = src[VIDEO_STORE];
  assert.deepEqual([...st.matchAll(/\bmod\.(\w+)\(/g)].map((m) => m[1]).sort(), ['del', 'head', 'issueSignedToken', 'list', 'parseStoreIdFromDelegationToken', 'presignUrl']);
  assert.deepEqual([...st.matchAll(/call\(\(mod, o\) => mod\.(\w+)\(/g)].map((m) => m[1]).sort(), ['del', 'head', 'issueSignedToken', 'list'], 'сүлжээний дуудлага бүр call()-оор');
  // Хугацааны хязгаар = AbortController (AbortError). AbortSignal.timeout-ын TimeoutError-ыг SDK дахин оролддог тул хэрэглэхгүй
  assert.match(st, /new AbortController\(\)/);
  assert.ok(!/AbortSignal\.timeout/.test(st));
  // Presigned холбоос: зөвхөн PUT, дарж бичихгүй, санамсаргүй дагаваргүй; зам, төрөл, хэмжээг store өөрөө тогтооно
  assert.match(st, /operations: \['put'\]/);
  assert.match(st, /addRandomSuffix: false, allowOverwrite: false/);
  assert.match(st, /videoBytes: 41943040, posterBytes: 409600, maxSeconds: 180/);
  assert.ok(!/console\./.test(st + src[VIDEO_SWEEP]), 'store, цэвэрлэгээ console руу шууд бичихгүй (log нь deps-ээр)');

  // Цэвэрлэгээ: агуулгын баримт БАЙГАА, values нь мөр гэдгийг шалгасны ДАРАА л, ганц газраас, төлөвлөсөн объектыг л устгана
  const sw = src[VIDEO_SWEEP];
  const inSweep = (re) => { const i = sw.search(re); assert.ok(i >= 0, String(re)); return i; };
  assert.match(sw, /CONTENT_DOC = 'public_content\/home'/);
  assert.ok(inSweep(/fs\.get\(CONTENT_DOC\)/) < inSweep(/if \(!record\) return skip\('no_document'\)/));
  assert.ok(inSweep(/if \(!record\) return skip\('no_document'\)/) < inSweep(/typeof values !== 'string'\) return skip\('bad_values'\)/));
  assert.ok(inSweep(/return skip\('bad_values'\)/) < inSweep(/store\.removeObjects\(doomed\)/));
  assert.equal((sw.match(/store\.remove\w*\(/g) || []).length, 1, 'цэвэрлэгээнд нэг л устгах дуудлага');

  // Admin route: token, id, URL-ийг логлохгүй — логийн мөр бүр тогтмол мессеж + код (нэвтрэлт) / алдааны ангийн нэр (store)
  const h = src[ADMIN_VIDEO_API];
  assert.deepEqual([...h.matchAll(/\blog\(([^)]*)\)/g)].map((m) => m[1].trim()),
    ['`[video] admin: нэвтрэлт татгалзсан (${code}', '`[video] admin: хадгалалтын алдаа (${kind}'], 'хоёр л лог');
  assert.ok(!/console\.(?:log|error)\(/.test(h + src[ADMIN_VIDEO]));
  assert.match(h, /'Cache-Control': 'no-store'/);
  // Хамгаалалтын дараалал: Origin → Content-Type → token → бие → store холбосон эсэх → үйлдэл
  const at = (re) => { const i = h.search(re); assert.ok(i >= 0, String(re)); return i; };
  assert.ok(at(/fail\(403, 'origin'\)/) < at(/fail\(415, 'content_type'\)/));
  assert.ok(at(/fail\(415, 'content_type'\)/) < at(/await verify\(/));
  assert.ok(at(/await verify\(/) < at(/await request\.text\(\)/), 'token шалгахаас өмнө биеийг уншихгүй');
  assert.ok(at(/await request\.text\(\)/) < at(/if \(!store\.configured\(\)\) return fail\(503, 'not_configured'\)/));
  assert.ok(at(/fail\(503, 'not_configured'\)/) < at(/switch \(body\.action\)/));
  // start: id-г сервер үүсгэнэ; хүсэлтийн биеэс юу ч авахгүй (аргументгүй)
  assert.match(h, /randomBytes\(16\)\.toString\('hex'\)/);
  assert.match(h, /async function start\(\) \{/);
  assert.match(h, /case 'start':\s*return await start\(\);/);
  // delete: агуулгыг уншсаны ДАРАА л, ганц газраас устгана; уншигдаагүй бол 503 (юу ч устгахгүй)
  assert.ok(at(/fs\.get\(CONTENT_DOC\)/) < at(/store\.remove\(deleted\)/));
  assert.equal((h.match(/store\.remove\w*\(/g) || []).length, 1, 'handler-т нэг л устгах дуудлага');
  assert.match(h, /catch \{\s*return fail\(503, 'content_unavailable'\);/);
  // Firestore-д бичих нь ЗӨВХӨН зөвшөөрлийн бүртгэл (серверийн баримт): нэг commit, нэг setWrite, precondition-тэй;
  // firestore.rules түүнд дүрэм нээгээгүй (клиент «бусад бүх зам: хориотой»-д унана)
  assert.match(h, /export const PERMITS_DOC = 'video_permits\/open';/);
  assert.deepEqual([...h.matchAll(/\bfs\.commit\(\[setWrite\((\w+),/g)].map((m) => m[1]), ['PERMITS_DOC'], 'нэг л бичилт');
  assert.equal((h.match(/\.commit\(/g) || []).length, 1);
  assert.equal((h.match(/setWrite\(/g) || []).length, 1);
  assert.match(h, /doc \? \{ updateTime: doc\.updateTime \} : \{ exists: false \}/);
  // Зөвшөөрлийг холбоос олгохоос ӨМНӨ бүртгэнэ
  assert.ok(at(/await writePermits\(permits\.doc/) < at(/await store\.issue\(id\)/));
  const rules = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
  assert.ok(!rules.includes('video_permits'), 'firestore.rules зөвшөөрлийн бүртгэлд дүрэм нээхгүй');
  assert.match(rules, /match \/\{document=\*\*\} \{\s*allow read, write: if false;/);

  // cron: store-ийг deps-ээр (Blob-ийн SDK ачаалахгүй); БУСАД БҮХ АЖЛЫН ДАРАА (хувийн мэдээллийн цэвэрлэгээ, хямралын шалгалт,
  // token-ийн шалгалтын хугацааг идэхгүй), статус бичихийн өмнө; ≥ 30 с үлдсэн үед л; алдаа тусгаарлагдсан
  const c = src[CRON];
  assert.ok(!localImports(CRON).includes(VIDEO_STORE));
  const inCron = (re) => { const i = c.search(re); assert.ok(i >= 0, String(re)); return i; };
  for (const earlier of [/syncUbCatalog\(/, /purgeBookingState\(/, /purgeExpired\(/, /purgeThreadMessages\(/, /purgeDraftExamples\(/, /rt\.guard\.check\(/, /checkPageToken\(/]) {
    assert.ok(inCron(earlier) < inCron(/out\.videos = /), String(earlier));
  }
  assert.ok(inCron(/out\.videos = /) < inCron(/patchStatus\(\{ lastCronAt/));
  assert.match(c, /out\.videos = !deps\.videoStore \? 'skipped:not_configured'\s*: Date\.now\(\) < deadline - 30_000/);
  assert.match(c, /runSweep\(\{ store: deps\.videoStore, fs: rt\.store\.fs, now, log \}\)[\s\S]{0,120}\.catch\(\(\) => 'error'\)/);
});

test('архитектур (онлайн үзлэг): Google-ийн хаягууд зөвхөн өөрийн файлд; token зөвхөн Authorization толгойд / POST-ийн биед; холболтыг зургаан entry л үүсгэнэ; Messenger-ийн зам, AI хүрэхгүй; серверийн баримтад дүрэм нээгээгүй', () => {
  const importers = (target) => API.filter((f) => localImports(f).includes(target));
  const consult = API.filter((f) => f.startsWith(CONSULT_DIR)).sort();
  assert.deepEqual(consult, [
    CONSULT_ADMIN_API, CONSULT_CALENDAR, CONSULT_CRYPTO, CONSULT_CALLBACK, CONSULT_HTTP, CONSULT_OAUTH, CONSULT_MAILER, CONSULT_TEXTS, CONSULT_WIRING,
    CONSULT_FLOW, CONSULT_LETTER, CONSULT_LOGO, CONSULT_MEET, CONSULT_PUBLIC, CONSULT_RUNNER, CONSULT_SETTINGS, CONSULT_STORE, CONSULT_SWEEP, CONSULT_TOKENS,
    CONSULT_UB, CONSULT_VISITS, CONSULT_FORMS, CONSULT_FORM_API, CONSULT_DOCTOR_API, CONSULT_REPLY, CONSULT_JPEG, CONSULT_PHOTOS, CONSULT_NOTICE, CONSULT_PARTS, CONSULT_LIMIT,
    CONSULT_UNLINKED, CONSULT_ALERTS, CONSULT_STAFF, CONSULT_SIGNIN,
  ].sort());
  const entries = [CONSULT_ADMIN, CONSULT_GOOGLE, CONSULT_SITE, CONSULT_FORM, CONSULT_DOCTOR, CONSULT_CRON];
  const all = [...consult, ...entries];

  // Хамаарлын зураг: цэвэр хэсгүүд (бичвэр, нууцлал, REST давхарга) юу ч импортлохгүй / зөвхөн өөр хоорондоо
  assert.deepEqual(localImports(CONSULT_TEXTS), []);
  assert.deepEqual(localImports(CONSULT_CRYPTO), []);
  assert.deepEqual(localImports(CONSULT_HTTP), []);
  assert.deepEqual(localImports(CONSULT_LOGO), []);
  for (const f of [CONSULT_REPLY, CONSULT_JPEG, CONSULT_LIMIT]) assert.deepEqual(localImports(f), [], f);
  assert.deepEqual(localImports(CONSULT_PARTS).sort(), [CONSULT_LOGO, CONSULT_TEXTS].sort());
  for (const f of [CONSULT_LETTER, CONSULT_NOTICE, CONSULT_STAFF, CONSULT_SIGNIN]) assert.deepEqual(localImports(f).sort(), [CONSULT_PARTS, CONSULT_TEXTS].sort(), f);
  assert.deepEqual(localImports(CONSULT_CALENDAR).sort(), [CONSULT_HTTP, CONSULT_TEXTS].sort());
  assert.deepEqual(localImports(CONSULT_MAILER).sort(), [CONSULT_HTTP, CONSULT_TEXTS, CONSULT_RULES].sort());
  assert.deepEqual(localImports(CONSULT_MEET), [CONSULT_HTTP]);
  assert.deepEqual(localImports(CONSULT_OAUTH).sort(), ['api/_lib/firestore.js', CONSULT_CRYPTO, CONSULT_HTTP, CONSULT_TEXTS].sort());
  assert.deepEqual(localImports(CONSULT_CALLBACK), [CONSULT_OAUTH]);
  assert.deepEqual(localImports(CONSULT_ADMIN_API).sort(), ['api/_lib/admin-auth.js', 'api/_lib/firestore.js', CONSULT_CALENDAR, CONSULT_CRYPTO, CONSULT_HTTP, CONSULT_LETTER, CONSULT_NOTICE, CONSULT_PARTS, CONSULT_OAUTH, CONSULT_MAILER, CONSULT_SETTINGS, CONSULT_SIGNIN, CONSULT_TEXTS, CONSULT_TOKENS, CONSULT_VISITS].sort());
  // Захиалгын хэсэг. Дүрэм (flow, settings, tokens, texts) = цэвэр: сан, сүлжээнд хүрэхгүй; санд ЗӨВХӨН store.js; UB Beauty-д ЗӨВХӨН
  // ub-consult.js; гүйцэтгэгч (runner) бүгдийг deps-ээр авна — сан, UB Beauty, Google-ийн холболтыг өөрөө импортлохгүй
  assert.deepEqual(localImports(CONSULT_SETTINGS).sort(), ['api/_lib/admin-auth.js', CONSULT_RULES, CONSULT_CRYPTO, CONSULT_TEXTS].sort());
  assert.deepEqual(localImports(CONSULT_TOKENS), [CONSULT_CRYPTO]);
  assert.deepEqual(localImports(CONSULT_FLOW).sort(), [CONSULT_RULES, CONSULT_CRYPTO, CONSULT_FORMS, CONSULT_SETTINGS].sort());
  assert.deepEqual(localImports(CONSULT_FORMS), [CONSULT_SCHEMA]);
  assert.deepEqual(localImports(CONSULT_UB), ['api/_lib/ub-catalog-sync.js']);
  assert.deepEqual(localImports(CONSULT_STORE).sort(), ['api/_lib/firestore.js', CONSULT_FLOW, CONSULT_FORMS, CONSULT_SETTINGS, CONSULT_UB].sort());
  assert.deepEqual(localImports(CONSULT_PHOTOS), ['api/_lib/config.js']);
  assert.deepEqual(localImports(CONSULT_RUNNER).sort(), [CONSULT_RULES, CONSULT_CALENDAR, CONSULT_FLOW, CONSULT_FORMS, CONSULT_HTTP, CONSULT_LETTER, CONSULT_NOTICE, CONSULT_SETTINGS, CONSULT_TEXTS, CONSULT_TOKENS].sort());
  assert.deepEqual(localImports(CONSULT_PUBLIC).sort(), [CONSULT_RULES, CONSULT_FLOW, CONSULT_LIMIT, CONSULT_SETTINGS, CONSULT_TEXTS, CONSULT_TOKENS, CONSULT_UB].sort());
  assert.deepEqual(localImports(CONSULT_VISITS).sort(), [CONSULT_RULES, CONSULT_CRYPTO, CONSULT_FLOW, CONSULT_FORMS, CONSULT_SETTINGS, CONSULT_TEXTS, CONSULT_TOKENS, CONSULT_UB].sort());
  // Асуумжийн, эмчийн хаяг: сан, зургийн сан, гүйцэтгэгчийг deps-ээр авна
  assert.deepEqual(localImports(CONSULT_FORM_API).sort(), [CONSULT_SCHEMA, CONSULT_CRYPTO, CONSULT_FORMS, CONSULT_REPLY, CONSULT_JPEG, CONSULT_LIMIT, CONSULT_TOKENS, CONSULT_UB].sort());
  assert.deepEqual(localImports(CONSULT_DOCTOR_API).sort(), ['api/_lib/admin-auth.js', CONSULT_FLOW, CONSULT_FORMS, CONSULT_REPLY, CONSULT_SETTINGS, CONSULT_UB].sort());
  assert.deepEqual(localImports(CONSULT_SWEEP).sort(), [CONSULT_RULES, CONSULT_CRYPTO, CONSULT_HTTP].sort());
  // Шалгагчийн нэмэлт ажлууд: сан, UB Beauty, захидлын холболтыг deps-ээр
  assert.deepEqual(localImports(CONSULT_UNLINKED).sort(), [CONSULT_RULES, CONSULT_FLOW, CONSULT_UB].sort());
  assert.deepEqual(localImports(CONSULT_ALERTS).sort(), [CONSULT_FLOW, CONSULT_HTTP, CONSULT_STAFF].sort());
  // Сангийн бичилт (setWrite / deleteWrite, fs.commit) энэ хавтаст ЗӨВХӨН: үзлэг → store.js, холболт → google-oauth.js, туршилтын бүртгэл → admin-api.js
  for (const f of all) if (![CONSULT_STORE, CONSULT_OAUTH, CONSULT_ADMIN_API].includes(f)) assert.ok(!/setWrite|deleteWrite|\.commit\(/.test(src[f]), `${f}: санд шууд бичиж байна`);
  // Жинхэнэ холболт (env, серверийн эрх) ЗӨВХӨН wiring.js-д; түүнийг зургаан entry л импортолно; entry-г хэн ч импортлохгүй
  assert.deepEqual(localImports(CONSULT_WIRING).sort(), [
    'api/_lib/config.js', 'api/_lib/firestore.js', 'api/_lib/gcp-auth.js', CONSULT_CALENDAR, CONSULT_OAUTH, CONSULT_MAILER, CONSULT_TEXTS, CONSULT_MEET, CONSULT_PHOTOS, CONSULT_RUNNER,
    CONSULT_STORE, CONSULT_TOKENS, CONSULT_UB, CONSULT_UNLINKED, CONSULT_ALERTS,
  ].sort());
  assert.deepEqual(importers(CONSULT_WIRING).sort(), [...entries].sort());
  assert.deepEqual(localImports(CONSULT_ADMIN).sort(), ['api/_lib/config.js', CONSULT_ADMIN_API, CONSULT_VISITS, CONSULT_WIRING].sort());
  assert.deepEqual(localImports(CONSULT_GOOGLE).sort(), [CONSULT_CALLBACK, CONSULT_WIRING].sort());
  assert.deepEqual(localImports(CONSULT_SITE).sort(), [CONSULT_PUBLIC, CONSULT_WIRING].sort());
  assert.deepEqual(localImports(CONSULT_FORM).sort(), [CONSULT_FORM_API, CONSULT_WIRING].sort());
  assert.deepEqual(localImports(CONSULT_DOCTOR).sort(), [CONSULT_DOCTOR_API, CONSULT_WIRING].sort());
  assert.deepEqual(localImports(CONSULT_CRON).sort(), [CONSULT_SWEEP, CONSULT_WIRING].sort());
  for (const f of entries) assert.deepEqual(importers(f), [], `${f}: entry-г импортолж байна`);
  assert.deepEqual(importers(CONSULT_ADMIN_API), [CONSULT_ADMIN]);
  assert.deepEqual(importers(CONSULT_CALLBACK), [CONSULT_GOOGLE]);
  assert.deepEqual(importers(CONSULT_PUBLIC), [CONSULT_SITE]);
  assert.deepEqual(importers(CONSULT_FORM_API), [CONSULT_FORM]);
  assert.deepEqual(importers(CONSULT_DOCTOR_API), [CONSULT_DOCTOR]);
  assert.deepEqual(importers(CONSULT_SWEEP), [CONSULT_CRON]);
  assert.deepEqual(importers(CONSULT_VISITS).sort(), [CONSULT_ADMIN, CONSULT_ADMIN_API].sort());
  for (const f of [CONSULT_RUNNER, CONSULT_PHOTOS, CONSULT_UNLINKED, CONSULT_ALERTS]) assert.deepEqual(importers(f), [CONSULT_WIRING], f);
  // api/-ийн бусад хэсэг (Messenger, захиалга, видео, cron) онлайн үзлэгийн кодыг импортлохгүй — тусдаа зам
  for (const f of API) if (!all.includes(f)) assert.ok(!localImports(f).some((i) => i.startsWith(CONSULT_DIR)), `${f}: consult/-ийг импортолж байна`);
  // …мөн онлайн үзлэг Messenger-ийн илгээх зам, хүлээн авагч, AI, чатын болон admin-ийн UB Beauty-ийн клиент, видеоны санд хүрэхгүй
  for (const f of all) {
    assert.ok(!/recipient|\bpsid\b|sendGuarded|createOutbound|createMetaSender|runtime\.js|claude|anthropic|ub-client|ub-booking-reader|video-store|graph\.facebook/i.test(src[f]), `${f}: өөр модулийн зам`);
    assert.ok(!/console\.(?:log|error)\(/.test(src[f]), `${f}: console.log / console.error`);
    // Гадны сан импортлохгүй (Google руу тарьсан fetch-ээр; node:crypto л). Ганц онцгой: зургийн хувийн сангийн SDK
    for (const m of src[f].matchAll(/(?:from\s+|import\()\s*['"]([^'".][^'"]*)['"]/g)) assert.ok((f === CONSULT_PHOTOS ? ['@vercel/blob', '@vercel/oidc'] : ['node:crypto']).includes(m[1]), `${f}: ${m[1]}`);
  }

  // Google-ийн хост бүр НЭГ файлд: OAuth (зөвшөөрөл, token, цуцлах) → google-oauth.js; Calendar → calendar.js; Gmail → mailer.js; Meet-ийн
  // тохиргоо → meet.js (`meet.google.com` = холбоосын хэлбэрийн шалгалт, загварын жишээ холбоос л, хүсэлтийн хаяг биш)
  const hosts = (f) => [...new Set([...src[f].matchAll(/https:\/\/([a-z0-9.-]+\.(?:google|googleapis)\.com)/g)].map((m) => m[1]))].sort();
  assert.deepEqual(hosts(CONSULT_OAUTH), ['accounts.google.com', 'oauth2.googleapis.com', 'www.googleapis.com']);
  assert.ok(!/www\.googleapis\.com\/(?!auth\/)/.test(src[CONSULT_OAUTH]), 'google-oauth.js: www.googleapis.com зөвхөн зөвшөөрлийн НЭР (scope) дотор — endpoint биш');
  assert.deepEqual(hosts(CONSULT_CALENDAR), ['www.googleapis.com']);
  assert.deepEqual(hosts(CONSULT_MAILER), ['gmail.googleapis.com']);
  assert.deepEqual(hosts(CONSULT_MEET), ['meet.googleapis.com']);
  assert.deepEqual(hosts(CONSULT_ADMIN_API), ['meet.google.com']);
  assert.match(src[CONSULT_ADMIN_API], /export const SAMPLE_MEET = 'https:\/\/meet\.google\.com\/abc-defg-hij';/);
  assert.equal((src[CONSULT_ADMIN_API].match(/meet\.google\.com/g) || []).length, 1);
  for (const f of all) if (![CONSULT_OAUTH, CONSULT_CALENDAR, CONSULT_MAILER, CONSULT_MEET, CONSULT_ADMIN_API].includes(f)) assert.deepEqual(hosts(f), [], `${f}: Google-ийн хаяг`);
  // Google-ийнх биш хост ч мөн адил: онлайн үзлэгийн кодод бичигдсэн БҮХ `http(s)://` хаяг энэ жагсаалтад байна (шинэ хост чимээгүй
  // нэмэгдэхгүй — жишээ нь token-ийг өөр газар илгээх); шифрлээгүй `http://` огт байхгүй
  const anyHosts = [...new Set(all.flatMap((f) => [...src[f].matchAll(/https?:\/\/([A-Za-z0-9.-]+)/g)].map((m) => m[1].toLowerCase())))].sort();
  assert.deepEqual(anyHosts, ['accounts.google.com', 'gmail.googleapis.com', 'meet.google.com', 'meet.googleapis.com', 'oauth2.googleapis.com', 'www.googleapis.com', 'www.skinaid.mn']);
  for (const f of all) assert.ok(!/http:\/\//.test(src[f]), `${f}: http://`);
  // Хүссэн зөвшөөрөл: календарийн ТЭМДЭГЛЭЛ + захидал ИЛГЭЭХ (шуудан унших, календарийг бүхэлд нь, Drive, контакт байхгүй); уулзалтын
  // нэвтрэх дүрэм = заавал биш, админ тусгайлан хүссэн үед л
  assert.deepEqual([...new Set([...all.map((f) => src[f]).join('\n').matchAll(/googleapis\.com\/auth\/([a-z._]+)/g)].map((m) => m[1]))].sort(), ['calendar.events', 'gmail.send', 'meetings.space.settings']);
  assert.match(src[CONSULT_OAUTH], /export const REQUIRED_SCOPES = Object\.freeze\(\[SCOPE_CALENDAR_EVENTS, SCOPE_GMAIL_SEND\]\);/);
  assert.match(src[CONSULT_OAUTH], /\.\.\.\(v\.meet === true \? \[SCOPE_MEET_SETTINGS\] : \[\]\)/);
  // …эдгээр зөвшөөрлийн нэр api/-ийн өөр хаана ч байхгүй (серверийн Firestore-ийн эрх = тусдаа, gcp-auth.js)
  for (const [f, s] of Object.entries(src)) if (f !== CONSULT_OAUTH) assert.ok(!/auth\/(?:calendar|gmail|meetings)/.test(s), `${f}: Google-ийн хэрэглэгчийн зөвшөөрөл`);
  // Google рүү сүлжээний дуудлага бүр googleFetch-ээр (хугацааны хязгаар, redirect дагахгүй, алдаанд код л) — шууд fetch( дуудлага алга
  // (UB Beauty-ийн уншигч өөрийн ганц дуудлагатай — доорх тест)
  for (const f of all) if (![CONSULT_HTTP, CONSULT_UB].includes(f)) assert.ok(!/\bfetchImpl\(|(?<![\w.])fetch\(/.test(src[f]), `${f}: шууд fetch`);
  assert.match(src[CONSULT_HTTP], /redirect: 'error'/);
  assert.match(src[CONSULT_HTTP], /AbortSignal\.timeout\(/);
  assert.equal((src[CONSULT_HTTP].match(/\bfetchImpl\(/g) || []).length, 1);
  // Token: Calendar / Gmail-д зөвхөн Authorization толгой (bearerJson); хаягт token, key, нууц параметр угсрахгүй
  assert.match(src[CONSULT_HTTP], /const headers = \{ Authorization: `Bearer \$\{token\}`, Accept: 'application\/json' \};/);
  for (const f of [CONSULT_CALENDAR, CONSULT_MAILER, CONSULT_MEET]) assert.ok(!/[?&](?:key|token|oauth_token)=/.test(src[f]), `${f}: хаягт token`);
  // OAuth: код, client secret, refresh token → token endpoint руу POST-ийн БИЕД (form); хаягт зөвхөн нууц биш параметр
  const o = src[CONSULT_OAUTH];
  assert.match(o, /googleFetch\(fetchImpl, GOOGLE_TOKEN_URL, \{ method: 'POST', headers: FORM_HEADERS, body: form\(params\) \}\)/);
  assert.match(o, /googleFetch\(fetchImpl, GOOGLE_REVOKE_URL, \{ method: 'POST', headers: FORM_HEADERS, body: form\(\{ token \}\) \}\)/);
  const authQuery = /const q = form\(\{([\s\S]*?)\}\);/.exec(o)[1];
  assert.ok(!/secret|tokenKey|refresh|nonce(?!Hash)|cookie\b/i.test(authQuery.replace(/cookieHash/g, '')), 'зөвшөөрлийн хаягт нууц утга орохгүй');
  assert.match(authQuery, /access_type: 'offline', prompt: 'consent', state, login_hint: sender/);
  // Хадгалах: refresh token зөвхөн seal()-аар шифрлэгдэж; холбосон хаяг = илгээх хаяг биш бол хадгалахаас ӨМНӨ татгалзана
  const at = (re) => { const i = o.search(re); assert.ok(i >= 0, String(re)); return i; };
  assert.equal((o.match(/seal\(/g) || []).length, 1);
  assert.match(o, /enc: seal\(sealKey\(\), tok\.refreshToken, OAUTH_DOC\)/);
  assert.ok(at(/readState\(stateKey\(\), v\.state\)/) < at(/sha256hex\(v\.cookie\) !== st\.cookieHash/));
  assert.ok(at(/sha256hex\(v\.cookie\) !== st\.cookieHash/) < at(/await fs\.get\(PENDING_DOC\)/));
  assert.ok(at(/await fs\.get\(PENDING_DOC\)/) < at(/grant_type: 'authorization_code'/), 'нэг удаагийн nonce-ийг код солихоос ӨМНӨ хэрэглэнэ');
  assert.ok(at(/id\.email !== sender/) < at(/enc: seal\(/), 'хаягийг шалгасны ДАРАА л хадгална');
  assert.ok(at(/REQUIRED_SCOPES\.every\(/) < at(/enc: seal\(/));
  // Нууц утга (token, код, state, түлхүүр) лог, алдааны мессежид орохгүй: энэ хавтаст log() дуудлага бүр тогтмол угтвар + код
  const LOGGERS = [CONSULT_ADMIN_API, CONSULT_CALLBACK, CONSULT_PUBLIC, CONSULT_FORM_API, CONSULT_DOCTOR_API, CONSULT_RUNNER, CONSULT_SWEEP, CONSULT_ALERTS];
  for (const f of all) if (!LOGGERS.includes(f)) assert.ok(!/\blog\(|console\./.test(src[f]), `${f}: өөрөө логлохгүй`);
  const logs = LOGGERS.flatMap((f) => [...src[f].matchAll(/\blog\((`[^`]*`)\)/g)].map((m) => m[1]));
  assert.deepEqual(logs.sort(), [
    '`[consult] сайт: хүсэлт амжилтгүй (${kind})`', '`[consult] урилга: ${plan.op} амжилтгүй (${code})`', '`[consult] захидал: амжилтгүй (${code})`',
    '`[consult] хуучин тэмдэглэл арилгаж чадсангүй (${googleCode(e)})`', ...Array(2).fill('`[consult] зураг устгаж чадсангүй (${kindOf(e)})`'),
    '`[consult] асуумж: хүсэлт амжилтгүй (${kindOf(e)})`',
    '`[consult] эмч: хүсэлт амжилтгүй (${kindOf(e)})`', '`[consult] эмч: захидал хойшлогдлоо (${kindOf(e)})`', '`[consult] эмч: нэвтрэлт татгалзсан (${e.code})`',
    '`[consult] шалгагч: нэг үзлэг амжилтгүй (${kindOf(e)})`', '`[consult] шалгагч: алдаа (${kindOf(e)})`', '`[consult] шалгагч: ${name} амжилтгүй (${kindOf(e)})`',
    "`[consult] ажилтны захидал амжилтгүй (${e instanceof GoogleError ? googleCode(e) : 'internal'})`",
    '`[consult] admin: Google-ийн алдаа (${googleCode(e)})`', '`[consult] admin: дотоод алдаа (${name})`', '`[consult] admin: нэвтрэлт татгалзсан (${code})`',
    '`[consult] admin: төлөв уншигдсангүй (${storeCode(e)})`', '`[consult] admin: хадгалалтын алдаа (${storeCode(e)})`', '`[consult] admin: захидлын тэмдэг бичигдсэнгүй (${storeCode(e)})`',
    '`[consult] google: зөвшөөрөл олгогдсонгүй (${why})`', '`[consult] google: холболт татгалзсан (${code})`',
  ].sort());
  assert.equal(LOGGERS.reduce((n, f) => n + (src[f].match(/\blog\(/g) || []).length, 0), logs.length, 'log() бүр тогтмол загвартай');
  // env-ийн нэрс зөвхөн config.js-д; entry / wiring утгыг consultConfig()-оор авна
  for (const [f, s] of Object.entries(src)) if (f !== 'api/_lib/config.js') assert.ok(!/GOOGLE_OAUTH_CLIENT|CONSULT_TOKEN_KEY|CONSULT_BLOB/.test(s), `${f}: онлайн үзлэгийн env`);

  // Admin handler: хамгаалалтын дараалал (Origin → Content-Type → token → биеийн хэмжээ → бие)
  const h = src[CONSULT_ADMIN_API];
  const ah = (re) => { const i = h.search(re); assert.ok(i >= 0, String(re)); return i; };
  assert.ok(ah(/fail\(403, 'origin'\)/) < ah(/fail\(415, 'content_type'\)/));
  assert.ok(ah(/fail\(415, 'content_type'\)/) < ah(/await verify\(/));
  assert.ok(ah(/await verify\(/) < ah(/await request\.text\(\)/), 'token шалгахаас өмнө биеийг уншихгүй');
  assert.match(h, /'Cache-Control': 'no-store'/);
  // Туршилтын илгээлт: бүртгэсний ДАРАА л илгээнэ; цуцлах / шалгах нь зөвхөн бүртгэлд байгаа id-аар
  assert.ok(ah(/await reserve\(\{ id,/) < ah(/await calendar\.insert\(event, \{ startedAt \}\)/));
  assert.ok(ah(/await calendar\.insert\(event, \{ startedAt \}\)/) < ah(/tryLetters\(guests, /), 'загвартай урилга календарийнх явсны ДАРАА');
  assert.equal((h.match(/mailer\.send\(/g) || []).length, 2);
  // Ганц захидал: мөн бүртгэсний ДАРАА; хүлээн авагч нь нэвтэрсэн админ өөрөө, эсвэл ХАДГАЛСАН эмчийн хаяг — хүсэлтээс хаяг авахгүй
  assert.match(h, /if \(!\(await reserve\(\)\)\) return fail\(429, 'too_many'\);\s*await mailer\.send\(\{ \.\.\.mail, to \}\);/);
  assert.deepEqual([...h.matchAll(/await sendOne\(.*, ([\w.]+)\)/g)].map((m) => m[1]).sort(), ['admin.email', 'd.email']);
  // Бүртгэхээс ӨМНӨ: цагийн хязгаар → холболт ЯГ ОДОО ажиллаж байгаа эсэх (шинэ token) — ажиллахгүй холболт суудал, мөр зарцуулахгүй
  assert.equal((h.match(/const stop = await sendGate\(\);\s*if \(stop\) return stop;\s*if \(!\(await reserve\(/g) || []).length, 2);
  assert.match(h, /async function sendGate\(\) \{\s*if \(\(await loadTests\(\)\)\.sends\.length >= MAX_TESTS_PER_HOUR\) return fail\(429, 'too_many'\);\s*await google\.getAccessToken\(\{ fresh: true \}\);/);
  assert.equal((h.match(/calendar\.(?:cancel|read)\(/g) || []).length, 2);
  assert.match(h, /const \{ row, res \} = await ownTest\(body\);\s*if \(res\) return res;\s*const r = await calendar\.read\(row\.id\);/);
  assert.match(h, /const \{ row, res \} = await ownTest\(body\);\s*if \(res\) return res;\s*const id = row\.id;/);
  // Хүлээн авагчийн хаягийг Firestore-д бичихгүй: бүртгэлийн мөрөнд зөвхөн тоо (guests: guests.length)
  assert.match(h, /await reserve\(\{ id, at: now\(\), guests: guests\.length, state: 'sending', meet: '', cancelledAt: 0 \}\)/);
  // Буцах хаяг: Location зөвхөн тогтмол зам + хаалттай жагсаалтын код
  const cb = src[CONSULT_CALLBACK];
  assert.match(cb, /Location: `\$\{adminPath\}\?google=\$\{CALLBACK_RESULTS\.includes\(result\) \? result : 'error'\}#\/consult`/);
  assert.equal((cb.match(/Location:/g) || []).length, 1);

  // Серверийн баримтууд (consult_google/*): firestore.rules тэдэнд дүрэм нээгээгүй — «бусад бүх зам: хориотой»-д унана
  assert.match(o, /export const OAUTH_DOC = 'consult_google\/oauth';/);
  assert.match(o, /export const PENDING_DOC = 'consult_google\/pending';/);
  assert.match(h, /export const TESTS_DOC = 'consult_google\/tests';/);
  const rules = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
  assert.ok(!/consult/i.test(rules), 'firestore.rules онлайн үзлэгийн баримтад дүрэм нээхгүй');
  assert.match(rules, /match \/\{document=\*\*\} \{\s*allow read, write: if false;/);
  // Үзлэг, тохиргооны баримт мөн адил: нэр нь store.js-д тогтмол
  assert.match(src[CONSULT_STORE], /export const SETTINGS_DOC = 'consult_settings\/main';/);
  assert.match(src[CONSULT_STORE], /export const CONSULTS = 'consults';/);
  assert.match(src[CONSULT_STORE], /export const FORMS = 'consult_forms';/);
  assert.match(src[CONSULT_STORE], /export const ACCESS_LOG = 'consult_access_log';/);
  // Буцах хаяг (redirect URI) = entry-ийн зам; vercel.json-д функцууд бүртгэлтэй
  assert.match(o, /export const CONSULT_REDIRECT_URI = 'https:\/\/www\.skinaid\.mn\/api\/consult-google';/);
  assert.ok(existsSync(join(ROOT, CONSULT_GOOGLE)));
});

test('архитектур (онлайн үзлэг: захиалга): UB Beauty-ээс ЗӨВХӨН уншина; утас хадгалагдахгүй; сайтын API-ийн хамгаалалтын дараалал; илгээхээс өмнө бүртгэнэ; шалгагч CRON_SECRET-тэй', () => {
  // UB Beauty-ийн уншигч: хоёр зам, нэг арга (GET), нэг дуудлага; түлхүүр зөвхөн толгойд; лог, сан, үүсгэх / төлбөр шалгуулах хүсэлтгүй
  const u = src[CONSULT_UB];
  assert.deepEqual([...u.matchAll(/get\(`([^`]+)`\)/g)].map((m) => m[1]), ['/bookings/${id}', '/doctors?service_id=${serviceId}']);
  assert.deepEqual([...u.matchAll(/method:\s*['"`](\w+)['"`]/g)].map((m) => m[1]), ['GET']);
  assert.ok(!/POST|PUT|PATCH|DELETE|Idempotency|\bbody\s*:/.test(u), 'уншигч бичих хүсэлт явуулахгүй');
  assert.equal((u.match(/\bfetchImpl\(/g) || []).length, 1, 'нэг л сүлжээний дуудлага');
  assert.equal((u.match(/X-Api-Key/g) || []).length, 1, 'түлхүүр ганц газар — толгойд');
  assert.match(u, /AbortSignal\.timeout\(/);
  assert.ok(!/internal_price|qr_image|qr_text|deeplinks|short_url|invoice|\.note\b|allow_duplicate|\.message\b/.test(u), 'уншигч: авах ёсгүй талбар');
  // Утасны дугаар: зөвхөн тулгахад (runner), админд тэр дор нь харуулахад (visits-admin) — баримтын загварт (flow), санд (store) ийм талбар алга
  for (const f of [CONSULT_FLOW, CONSULT_STORE, CONSULT_SETTINGS, CONSULT_SWEEP, CONSULT_UNLINKED, CONSULT_ALERTS, CONSULT_STAFF]) assert.ok(!/\bphone\b/i.test(src[f]), `${f}: утас`);
  // Бүртгэлгүй үзлэгийн жагсаалт, ажилтны захидал: үйлчлүүлэгчийн нэр, хаяг, хариулт ч орохгүй
  for (const f of [CONSULT_UNLINKED, CONSULT_ALERTS, CONSULT_STAFF]) assert.ok(!/\b(?:firstName|lastName|b\.name|c\.email|answers\.(?:who|age)|formUrl)\b/.test(src[f]), `${f}: хувийн мэдээлэл`);
  const r = src[CONSULT_RUNNER];
  assert.deepEqual([...r.matchAll(/[^\n]*\bphone\b[^\n]*/gi)].map((m) => m[0].trim()), ["if (!b.found || !b.phone || b.phone !== v.phone) return { error: 'not_found' };"], 'runner: утас зөвхөн тулгахад');
  // Сайтын API: Origin → Content-Type → хэмжээ → JSON → түлхүүр (гарын үсэг) → сан / UB Beauty
  const p = src[CONSULT_PUBLIC];
  const at = (s, re) => { const i = s.search(re); assert.ok(i >= 0, String(re)); return i; };
  assert.ok(at(p, /fail\(403, 'origin'\)/) < at(p, /fail\(415, 'content_type'\)/));
  assert.ok(at(p, /fail\(415, 'content_type'\)/) < at(p, /await request\.text\(\)/));
  assert.match(p, /return \(settings\.mode === 'test' \? testKeyOk\(tokenKey, key\) : settings\.mode === 'on' && await deliverable\(\)\) \? settings : null;/, '«Туршилт» = түлхүүртэй л, «Унтраалттай» = хэн ч үгүй, «Нээлттэй» = урилга хүргэх боломжтой үед л');
  assert.match(p, /if \(!starts\.take\(ip\) \|\| !startsDay\.take\(ip\)\) return fail\(429, 'busy'\);\s*if \(!reads\.take\(''\)\) return fail\(503, 'busy'\);\s*const r = await runner\.start\(/, 'нэг хаягийн, нийт хязгаар UB Beauty-ийн уншилтаас ӨМНӨ');
  for (const [fn, call] of [['status', 'runner\\.advance'], ['fixEmail', 'runner\\.fixEmail']]) {
    assert.match(p, new RegExp(`async function ${fn}\\(body, startedAt, ip\\) \\{\\s*const ver = allowed\\(body\\);\\s*if \\(!ver\\) return fail\\(403, 'bad_token'\\);[\\s\\S]*?!polls\\.take\\(key\\) \\|\\| !daily\\.take\\(key, ip\\)\\) return fail\\(429, 'busy'\\);\\s*const r = await ${call}\\(`), fn);
  }
  assert.match(p, /async function start\(body, ip\) \{\s*const s = await open\(body\.key\);\s*if \(!s\) return fail\(403, 'closed'\);/);
  assert.match(p, /const json = \(obj, status = 200, cache = 'no-store'\) => new Response\(/);
  assert.equal(p.match(/\bOPEN_CACHE\b/g).length, 2, 'CDN зөвхөн «нээлттэй юу» гэсэн, хувийн мэдээлэлгүй хариуг хадгална');
  assert.match(p, /async function site\(\) \{\s*const s = await open\(''\);\s*const old = !s && [^\n]*mode === 'test';\s*return json\(\{ ok: true, open: Boolean\(s\),[^\n]*\}, 200, OPEN_CACHE\);\s*\}/);
  assert.ok(!/calendar|mailer|\bub\.|googleapis/i.test(p), 'сайтын API Google, UB Beauty-д өөрөө хүрэхгүй — зөвхөн гүйцэтгэгчээр');
  // Гүйцэтгэгч: «түрээс»-ийг уншсан хувилбар хэвээр бол л бичсэний ДАРАА Google-д хүрнэ. Захидал гурван газраас (эхний алхам, нэг хүсэлтэд
  // үргэлжлэх алхам, админ «Дахин илгээх») илгээгдэнэ — гурвуулаа түрээсээ бичсэний дараа, нэг л функцээр (`post`)
  const inside = (name) => { const i = at(r, new RegExp(`\\n  async function ${name}\\(`)); return r.slice(i, r.indexOf('\n  }\n', i)); };
  const [adv, rec, again] = ['advance', 'record', 'resend'].map(inside);
  const claimedAt = at(adv, /await store\.put\(id, \{ \.\.\.stateFields\(next\), \.\.\.\(opts\.force \? all : claimed\) \}, updateTime\)/);
  assert.ok(at(adv, /claimed\.inv = claim\(next, plan\.op\)/) < claimedAt && at(adv, /claimed\[key\] = claimLetter\(/) < claimedAt);
  assert.ok(claimedAt < at(adv, /await post\(next, op, settings\)/) && claimedAt < at(adv, /await act\(next, op, /));
  assert.ok(at(rec, /fields\[key\] = claimLetter\(/) < at(rec, /await store\.put\(id, fields, cur\.updateTime\)/));
  assert.ok(at(again, /const claimed = \{ mails: c\.mails \+ 1, [^\n]*claimLetter\(/) < at(again, /await store\.put\(id, claimed, got\.updateTime\)/));
  assert.ok(at(again, /await store\.put\(id, claimed, got\.updateTime\)/) < at(again, /\bpost\(after, /));
  assert.deepEqual([(r.match(/mailer\.send\(/g) || []).length, (inside('post').match(/mailer\.send\(/g) || []).length, (r.match(/(?<!function )\bpost\(/g) || []).length], [1, 1, 2]);
  assert.equal((r.match(/calendar\.insert\(/g) || []).length, 1);
  assert.match(src[CONSULT_STORE], /if \(!updateTime\) throw new TypeError/, 'хувилбаргүй бичилт боломжгүй');
  // Шалгагч: CRON_SECRET-ийг тогтмол хугацаанд тулгасны дараа л ажиллана
  const w = src[CONSULT_SWEEP];
  assert.ok(at(w, /if \(!secret \|\| !sameText\(/) < at(w, /store\.due\(/));
  // Хөтөч ба серверийн нийтлэг дүрэм: цэвэр файл (импорт, DOM, сүлжээ, сангүй)
  for (const f of [CONSULT_RULES, CONSULT_SCHEMA]) {
    const rules = stripComments(readFileSync(join(ROOT, f), 'utf8'));
    assert.ok(!/\bimport\b|\bdocument\b|\bwindow\b|localStorage|sessionStorage|\bfetch\b|process\.|require\(/.test(rules), `${f} цэвэр байх ёстой`);
  }
});

test('архитектур (онлайн үзлэг: асуумж, зураг): хариулт, зураг ЗӨВХӨН эмчийн хаягаар, нэвтрэлт, эрх, бүртгэлийн ДАРАА гарна; асуумжийн хаяг юу ч буцаахгүй; зургийн сан үргэлж хувийн; захидалд эрүүл мэндийн мэдээлэл орохгүй', () => {
  const at = (s, re) => { const i = s.search(re); assert.ok(i >= 0, String(re)); return i; };
  const all = API.filter((f) => f.startsWith(CONSULT_DIR));
  // Зургийн файлыг уншдаг, хариултын мөрийг гаргадаг ганц газар = doctor-api.js
  for (const f of API) {
    if (f !== CONSULT_DOCTOR_API) assert.ok(!/\bphotos\.get\(|\bdoc\.rows\b/.test(src[f]), `${f}: хариулт, зураг`);
    if (f !== CONSULT_FORM_API) assert.ok(!/\bphotos\.put\(/.test(src[f]), `${f}: зураг хадгалах`);
  }
  // Эмчийн хаяг: Origin → төрөл → бэлэн эсэх → token → бие; хариултыг гаргахаас ӨМНӨ нээснийг нь бүртгэнэ; файл өгөхөөс өмнө эрхийг шалгана
  const d = src[CONSULT_DOCTOR_API];
  const post = d.slice(at(d, /return async function POST/));
  const order = [/fail\(403, 'origin'\)/, /fail\(415, 'content_type'\)/, /fail\(503, 'not_ready'\)/, /await verify\(/, /await readJson\(request, DOCTOR_MAX_BODY\)/, /switch \(body\.action\)/].map((re) => at(post, re));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(at(d, /if \(sent\) await store\.logAccess\(c\.id, who\.email\);/) < at(d, /rows: sent \? doc\.rows : \[\]/));
  assert.match(d, /const got = await find\(who, body\.id\);\s*const p = got && got\.doc\.photos\.find\(\(x\) => x\.round > 0 && x\.id === body\.photo\);\s*if \(!p\) return fail\(404, 'not_found'\);\s*const bytes = await photos\.get\(body\.id, p\.file\);/);
  assert.equal((d.match(/photos\.get\(/g) || []).length, 1);
  assert.match(d, /return got && mine\(who, settings, got\.c\) \? got : null;/);
  assert.ok(!/c\.email\b/.test(d), 'үйлчлүүлэгчийн и-мэйл эмчид гарахгүй');
  // Асуумжийн хаяг: Origin → бэлэн эсэх → төрөл → хэмжээ → түлхүүрийн гарын үсэг → сан; хариуд хариулт, зургийн файл алга
  const f = src[CONSULT_FORM_API];
  const fp = f.slice(at(f, /return async function POST/));
  const fo = [/fail\(403, 'origin'\)/, /fail\(503, 'not_ready'\)/, /await upload\(request\)/, /fail\(415, 'content_type'\)/, /await readJson\(request, FORM_MAX_BODY\)/, /const \{ ver, no \} = enter\(body\.id, body\.token\);\s*if \(no\) return no;/, /switch \(body\.action\)/].map((re) => at(fp, re));
  assert.deepEqual(fo, [...fo].sort((a, b) => a - b));
  const up = f.slice(at(f, /async function upload/), at(f, /const remove = /));
  assert.match(f, /const ver = isBookingId\(id\) \? readFormToken\(tokenKey, id, token\) : 0;\s*return \{ ver, no: !ver \? fail\(403, 'bad_token'\) : daily\.take\(/, 'гарын үсэг → өдрийн хязгаар → сан');
  assert.equal((f.match(/readFormToken\(/g) || []).length, 1);
  const uo = [/= enter\(id, head\('token'\)\);\s*if \(denied\) return denied;/, /used: true, tidy: false \};\s*await store\.put\(/, /await readBytes\(request, PHOTO\.bytes\)/, /cleanJpeg\(raw\)/, /await photos\.put\(/, /await store\.putForm\(/].map((re) => at(up, re));
  assert.deepEqual(uo, [...uo].sort((a, b) => a - b), 'зураг: түлхүүр → «сан ашигласан» тэмдэг → унших → цэвэрлэх → хадгалах → бүртгэх');
  const viewFn = src[CONSULT_FORMS].slice(at(src[CONSULT_FORMS], /export function formView/));
  assert.ok(!/answers|\brows\b|urgent|email|lastName|firstName|meet/.test(viewFn), 'асуумжийн хуудсанд хариулт, нэр, хаяг, холбоос буцаахгүй');
  // Зургийн сан: үргэлж хувийн, нэвтрэлтийг ил дамжуулна
  const st = src[CONSULT_PHOTOS];
  assert.deepEqual([...st.matchAll(/access: '(\w+)'/g)].map((m) => m[1]), ['private', 'private']);
  assert.deepEqual([...st.matchAll(/\bmod\.(\w+)\(/g)].map((m) => m[1]).sort(), ['del', 'del', 'del', 'get', 'list', 'put']);
  // SDK-ийн дуудлага бүр `call`-аар: нэвтрэлт нь ИЛ, хоосон бол хүсэлт явахгүй (эс бөгөөс SDK нийтийн видеоны сан руу шилжинэ)
  assert.equal((st.match(/\bmod\.\w+\(/g) || []).length, [...st.matchAll(/call\((?:async )?\(mod, o\) => (?:\{\s*const res = await )?mod\./g)].length);
  assert.match(st, /if \(typeof oidcToken !== 'string' \|\| !oidcToken\.trim\(\)\) throw new PhotoStoreError\('no_identity'\);\s*return \{ storeId: cfg\.storeId, oidcToken \};/);
  assert.ok(!/AbortSignal\.timeout|getDownloadUrl|downloadUrl/.test(st));
  // Нээлттэй URL, зургийн замыг баримт, хариу, захидалд бичихгүй
  for (const x of all) if (x !== CONSULT_PHOTOS) assert.ok(!/visits\/\$|\bpathname\b|\bblob\b/i.test(src[x]), `${x}: зургийн зам / хаяг`);
  // Богино захидал: хариулт, эмчийн тайлбар алга; эмчид үйлчлүүлэгчийн нэр ЗӨВХӨН «цуцлагдлаа», «шилжлээ» гэдэгт (аль үзлэг болохыг хэлэх)
  assert.ok(!/answers|rows|ask\b|\.note\b/.test(src[CONSULT_NOTICE]));
  assert.match(src[CONSULT_NOTICE], /const customer = off && doctor \? oneLine\(`\$\{v\.lastName \?\? ''\} \$\{v\.firstName \?\? ''\}`\) : '';/);
  assert.equal((src[CONSULT_NOTICE].match(/v\.lastName/g) || []).length, 1);
  // Устгал: манай бичлэг ЭХЭНД, гадны үлдэгдэл (зургийн файл, календарийн тэмдэглэл) ДАРАА — сан, Google тасарсан нь хувийн мэдээллийг үлдээхгүй
  const run = src[CONSULT_RUNNER];
  const inside = (name) => { const i = at(run, new RegExp(`\\n  async function ${name}\\(`)); return run.slice(i, run.indexOf('\n  }\n', i)); };
  assert.equal((run.match(/photos\.removeAll\(/g) || []).length, 1);
  assert.match(inside('clear'), /photos\.removeAll\(id, keep\)/);
  assert.ok(at(inside('bury'), /await store\.bury\(id, got\)/) < at(inside('bury'), /await finish\(id, true\)/));
  assert.ok(at(inside('wipe'), /await store\.removeForm\(/) < at(inside('wipe'), /await clean\(id\)/));
  for (const name of ['bury', 'wipe']) assert.ok(!/\bclear\(|calendar\./.test(inside(name)), name);
  // Утасны дугаар асуумжийн хэсэгт ч алга
  for (const x of [CONSULT_FORMS, CONSULT_FORM_API, CONSULT_DOCTOR_API]) assert.ok(!/\bphone\b/i.test(src[x]), `${x}: утас`);
});

test('архитектур: Claude-д зураг/видео/дуу явахгүй — хүсэлтэд зөвхөн текст (image/document блокгүй)', () => {
  const c = src['api/_lib/claude.js'] + src['api/_lib/social/prompt.js'];
  assert.ok(!/type:\s*['"](?:image|document)['"]/.test(c));
  assert.ok(!/base64|fbcdn|payload\.url/.test(c));
});

test('deploy: .vercelignore api/, package.json-ийг хаадаггүй; package.json-д build script алга (статик сайт хэвээр)', () => {
  const ignored = vercelIgnore(ROOT);
  for (const f of ['api/messenger.js', 'api/cron/daily.js', 'api/_lib/store.js', 'package.json', 'package-lock.json']) {
    assert.equal(ignored(f), false, f);
  }
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.private, true);
  assert.ok(!pkg.scripts?.build && !pkg.scripts?.['vercel-build'], 'build script Vercel-ийн статик output-ийг өөрчилнө');
  assert.ok(existsSync(join(ROOT, 'package-lock.json')));
  const v = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));
  for (const fn of Object.keys(v.functions)) assert.ok(existsSync(join(ROOT, fn)), fn);
  assert.equal(v.functions['api/messenger.js'].maxDuration, 60);
  assert.deepEqual(v.crons, [{ path: '/api/cron/daily', schedule: '0 20 * * *' }, { path: '/api/cron/consult', schedule: '*/5 * * * *' }]);
  assert.match(readFileSync(join(ROOT, '.gitignore'), 'utf8'), /^\/node_modules\/$/m);
  // api/-ийн доорх entry (Vercel функц) = зөвхөн эдгээр; туслах код «_»-тай хавтсанд
  assert.deepEqual(API.filter((f) => !relative('api', f).split('/').some((p) => p.startsWith('_'))).sort(), ['api/admin-bookings.js', 'api/admin-video.js', 'api/admin.js', 'api/consult-admin.js', 'api/consult-doctor.js', 'api/consult-form.js', 'api/consult-google.js', 'api/consult.js', 'api/content-image.js', 'api/cron/consult.js', 'api/cron/daily.js', 'api/messenger.js']);
  assert.equal(v.functions['api/admin.js'].maxDuration, 60);
  assert.equal(v.functions['api/admin-bookings.js'].maxDuration, 30);
  assert.equal(v.functions['api/admin-video.js'].maxDuration, 30);
  assert.equal(v.functions[CONSULT_ADMIN].maxDuration, 30);
  assert.equal(v.functions[CONSULT_GOOGLE].maxDuration, 30);
  for (const f of [CONSULT_SITE, CONSULT_DOCTOR]) assert.equal(v.functions[f].maxDuration, 30, f);
  // Удаан сүлжээнд зураг: сервер хуудаснаас (assets/js/consult-form.js) түрүүлж бууж өгөхгүй
  assert.ok(v.functions[CONSULT_FORM].maxDuration * 1000 > Number(/const PHOTO_MS = (\d+);/.exec(readFileSync(join(ROOT, 'assets/js/consult-form.js'), 'utf8'))[1]));
  assert.equal(v.functions[CONSULT_CRON].maxDuration, 60);
  // Онлайн үзлэгийн функцууд сан, зургийн сантайгаа нэг бүсэд (Токио): хүсэлт бүрт далай дамнасан хэдэн арван дуудлага хийхгүй
  for (const f of [CONSULT_SITE, CONSULT_FORM, CONSULT_DOCTOR, CONSULT_ADMIN, CONSULT_GOOGLE, CONSULT_CRON]) assert.deepEqual(v.functions[f].regions, ['hnd1'], f);
});

test('нууц: api/**-д нууцын утга, түлхүүрийн хэлбэр алга; env-ийн утгыг логлохгүй', () => {
  for (const [f, s] of Object.entries(src)) {
    assert.ok(!/sk-ant-[A-Za-z0-9_-]{10,}|EAA[A-Za-z0-9]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(s), f);
    assert.ok(!/console\.(?:log|warn|error)\([^)]*process\.env/.test(s), `${f}: env-ийг логлож байна`);
    assert.ok(!/console\.log\(/.test(s), `${f}: console.log (body/текст алдагдах эрсдэл) — log()/console.warn тогтмол мессежтэй`);
  }
});

test('тестийн хамгаалалт: тест бодит сүлжээ рүү хандаж чадахгүй — fetch тарьж өгөөгүй дуудлага алдаа шидэж, тестийн файлыг УНАГААНА; хуурамч серверүүд хамгаалалтыг ачаална; `npm test` тестийн файл БҮРД ачаална', () => {
  const GUARD = join(ROOT, 'tools/test/_no-network.mjs');
  for (const fake of ['tools/test/_fake-firestore.mjs', 'tools/test/_fake-ub.mjs', 'tools/test/_fake-google.mjs']) {
    assert.match(readFileSync(join(ROOT, fake), 'utf8'), /^import '\.\/_no-network\.mjs';$/m, `${fake}: хамгаалалтыг ачаалаагүй`);
  }
  // Зан төлөв — ТУСДАА процесст (энэ файлыг унагаахгүйн тулд). Сүлжээ рүү юу ч гарахгүй: хамгаалалт хүсэлт үүсэхээс өмнө шиднэ.
  // Код алдааг барьж аваад цааш явсан ч гарах код 1 (node --test тэр файлыг унасан гэж тооцно); query (token) хэвлэгдэхгүй
  const code = `await import(${JSON.stringify(pathToFileURL(GUARD).href)});
    try { await fetch('https://example.invalid/v1/me?access_token=SECRET'); console.log('reached'); } catch (e) { console.log('caught:' + e.message); }
    try { await fetch({ url: 'https://example.invalid/obj' }); } catch { console.log('caught-2'); }`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' });
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(r.stdout.trim().split('\n').map((l) => l.trim()), ['caught:test network guard: real fetch is blocked', 'caught-2']);
  assert.ok(r.stderr.includes('https://example.invalid/v1/me') && r.stderr.includes('https://example.invalid/obj') && !r.stderr.includes('SECRET'), r.stderr);
  // `npm test`: хамгаалалтыг `--import`-оор тестийн файл БҮРД ачаална — хуурамч серверүүдийг ашигладаггүй файлд ч (4-р шалгалт).
  // `node --test` нь `--import`-ийг тестийн дэд процесст дамжуулдаг эсэхийг бодитоор шалгана (fixtures/guard-probe.mjs)
  assert.equal(JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).scripts.test, "node --test --import ./tools/test/_no-network.mjs 'tools/test/*.test.mjs'");
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;   // энэ файл өөрөө тестийн дэд процесс — дотор нь шинэ, бие даасан `node --test` ажиллуулна
  const probe = (args) => spawnSync(process.execPath, ['--test', ...args, join(ROOT, 'tools/test/fixtures/guard-probe.mjs')], { cwd: ROOT, env, encoding: 'utf8' }).status;
  assert.deepEqual([probe(['--import', './tools/test/_no-network.mjs']), probe([])], [0, 1], '--import-той бол идэвхтэй, үгүй бол идэвхгүй');
});
