/**
 * Admin «Онлайн үзлэг» — POST https://www.skinaid.mn/api/consult-admin (admin/m-consult.js дуудна). api/consult-admin.js
 * жинхэнэ deps-ээр холбоно; тест хуурамч deps тарина. Энд: нэвтрэлт, Google-ийн холболт, ТУРШИЛТЫН урилга, урилгын загвар.
 * Захиалгууд, модулийн тохиргоо = visits-admin.js (VISIT_ACTIONS — энэ файл нэвтрэлтийг шалгаад л дамжуулна).
 *
 * Хамгаалалт (дарааллаар — admin-video-api.js-тэй ижил): Origin = https://www.skinaid.mn → Content-Type JSON → Firebase ID
 * token (admin-auth.js: гарын үсэг, aud/iss/exp, email_verified, allowlist = firestore.rules) → бие ≤ 16 KB → JSON → үйлдэл.
 * Token шалгахаас ӨМНӨ биеийг уншихгүй. Token, и-мэйл хаяг, холбоос, Google-ийн алдааны мессежийг ХЭЗЭЭ Ч логлохгүй:
 * логийн мөр = тогтмол мессеж + код.
 *
 * Үйлдлүүд — хариу бүр `Cache-Control: no-store`; алдаа = `{ ok:false, error:<код>[, reason] }`:
 *   · state             — Vercel-ийн тохиргоо (boolean), илгээх хаяг, Google-д бүртгэх буцах хаяг, холболтын төлөв, сүүлийн
 *                         туршилтууд; `stopped` = нээлттэй атлаа сайт захиалга авахаа түр зогсоосон шалтгаан (settings.js blockers);
 *                         `google.fault` = зөвшөөрөл хэвээр ч Google token өгөхгүй байгаагийн код. Юу ч бичихгүй.
 *   · preview           — захидлын загвар: жинхэнэ захидлуудтай ИЖИЛ кодоор, жишээ нэр, цагтай, одоо хадгалсан мэдэгдлүүдтэй. Илгээхгүй.
 *   · preview-send      — `{ key }`: тэр загварыг ЗӨВХӨН нэвтэрсэн админы өөрийнх нь хаяг руу, «ТУРШИЛТ» / «ЖИШЭЭ» тэмдэгтэй → `to`.
 *   · signin-mail       — `{ id, email }`: эмчид хуудсандаа анх нэвтрэх захидал (signin-mail.js) → `at`. ЗӨВХӨН хадгалсан, хараахан
 *                         баталгаажаагүй хаяг руу; `email` = админы харж байсан нь: энэ хооронд өөрчлөгдсөн бол `doctor_changed`.
 *   · google-start      — зөвшөөрлийн урсгалыг эхлүүлнэ: `{ url }` + хөтчид богино хугацааны cookie (google-oauth.js).
 *                         `meet: true` — «холбоостой хүн шууд орно» боломжид хэрэгтэй нэмэлт зөвшөөрлийг мөн хүснэ.
 *   · google-disconnect — Google талд зөвшөөрлийг цуцалж, хадгалсан token-ийг устгана.
 *   · test-invite       — admin-ий бичсэн 1–2 хаяг руу жинхэнэ үзлэгийнх шиг урилга (invite-mail.js; эхний хаягт үйлчлүүлэгчийнх, хоёр дахьд
 *                         эмчийнх), «ТУРШИЛТ» гэсэн тэмдэгтэй. Эхлээд календарьт тэмдэглэл үүсгэж Meet холбоосыг нь авна; Google өөрөө
 *                         захидал илгээхгүй (calendar.js). Захиалга, төлбөргүй. Тэмдэглэлийн id-г сервер үүсгэнэ. `letters:
 *                         { customer, doctor? }`, хүн бүрд 'ok' | <код>; Meet холбоосгүй бол null: ХЭНД Ч ЮУ Ч ЯВААГҮЙ. `open: true` —
 *                         Meet-ийг мөн нээлттэй болгож үзнэ (meet.js), `open: 'ok' | <код>`. Google-ийн алдаа буцаасан бол урилга яваагүй.
 *   · test-check        — ЗӨВХӨН энэ бүртгэлд байгаа туршилтын тэмдэглэлийн одоогийн байдлыг Google-ээс дахин уншина (Meet холбоос
 *                         хожуу үүссэн, эсвэл хүсэлт дундаа тасарсан эсэх). Юу ч илгээхгүй. Бүртгэлийн мөрийн төлөв:
 *                         sending = үүссэн эсэх тодорхойгүй (хариу ирээгүй) · error = Google татгалзсан / календарьт алга.
 *                         «sending» мөр календарьт алга ч оролдсоноос хойш CHECK_GRACE_MS өнгөрөөгүй бол дүгнэхгүй: `early: true`.
 *   · test-cancel       — ЗӨВХӨН энэ бүртгэлд байгаа туршилтын тэмдэглэлийг устгана (өөр календарийн тэмдэглэлд хүрэхгүй; хэнд ч захидал
 *                         очихгүй). Google-д ийм тэмдэглэл алга (404) бол «цуцалсан» гэж ТЭМДЭГЛЭХГҮЙ — test-check-тэй ижил дүгнэлт
 *                         (`test`, `early`).
 * Туршилтын урилга, preview-send, signin-mail НИЙЛЭЭД цагт MAX_TESTS_PER_HOUR-аас хэтрэхгүй: хулгайлсан admin token-оор эмнэлгийн
 * хаягаас олон хүн рүү захидал цацахаас сэргийлнэ. Бүртгэл = TESTS_DOC (зөвхөн серверийн баримт; ХҮЛЭЭН АВАГЧИЙН ХАЯГИЙГ ХАДГАЛАХГҮЙ —
 * тоо, цаг, тэмдэглэлийн id, Meet холбоос л). Илгээхээс ӨМНӨ бүртгэнэ (уншсан хувилбар хэвээр бол л).
 */
import { AuthError, createTokenVerifier } from '../admin-auth.js';
import { setWrite } from '../firestore.js';
import { buildConsultEvent, isEventId } from './calendar.js';
import { randomHex } from './crypto.js';
import { GoogleError, googleCode, refusedByGoogle } from './google-http.js';
import { STATE_COOKIE } from './google-oauth.js';
import { inviteMail } from './invite-mail.js';
import { previewHtml } from './mail-parts.js';
import { cleanEmail } from './mailer.js';
import { noticeMail } from './notice-mail.js';
import { blockers, sweepHealth } from './settings.js';
import { signinMail } from './signin-mail.js';
import { CONSULT_MINUTES, inviteDescription, inviteTitle } from './texts.js';
import { DOCTOR_PAGE, FORM_PAGE } from './tokens.js';
import { VISIT_ACTIONS } from './visits-admin.js';

export { refusedByGoogle };

/** admin-api.js → ADMIN_ORIGIN-тэй ижил (tools/test/consult-admin-api.test.mjs тулгана) */
export const CONSULT_ADMIN_ORIGIN = 'https://www.skinaid.mn';
/** Хамгийн том хүсэлт = тохиргоо хадгалах (2 мэдэгдэл + эмч нарын жагсаалт; кирилл үсэг 2 байт) */
export const CONSULT_ADMIN_MAX_BODY = 16_384;
export const TESTS_DOC = 'consult_google/tests';
export const MAX_TEST_GUESTS = 2;
export const MAX_TESTS_PER_HOUR = 10;
/**
 * Бүртгэлд үлдээх сүүлийн туршилтын урилгын тоо. Цагийн хязгаараас БАГА байж болохгүй: тэгвэл сая илгээснийх нь (Google-д амьд)
 * тэмдэглэл жагсаалтаас шахагдаж, admin-аас шалгах / цуцлах боломжгүй болно.
 */
export const KEEP_TESTS = MAX_TESTS_PER_HOUR;
/**
 * «Үүссэн эсэх тодорхойгүй» (sending) мөр Google-ийн календарьт алга байвал оролдсоноос хойш энэ хугацаанд «үүсээгүй» гэж ДҮГНЭХГҮЙ:
 * хугацаа нь хэтэрсэн хүсэлт Google талд үргэлжилж байж болно, шинэ тэмдэглэл уншилтад шууд харагдахгүй байж болно. Эрт дүгнэвэл хожуу
 * үүссэн тэмдэглэлийг admin-аас цуцлах боломжгүй болно.
 */
export const CHECK_GRACE_MS = 2 * 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Туршилт, загварын ЗОХИОМОЛ нэр; загварын холбоос (уулзалт биш) */
export const SAMPLE = Object.freeze({ lastName: 'Жишээ', firstName: 'Сараа', doctorName: 'Б.Жишээ' });
export const SAMPLE_MEET = 'https://meet.google.com/abc-defg-hij';
const SAMPLE_CUSTOMER = `${SAMPLE.lastName} ${SAMPLE.firstName}`;
/** Эрхийн алдаа (401 биш 403): нэвтэрсэн ч admin биш */
const FORBIDDEN = new Set(['not_admin', 'email_not_verified', 'bad_provider']);

const json = (obj, status = 200, extra = {}) => new Response(JSON.stringify(obj), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra },
});
const fail = (status, error, more = {}) => json({ ok: false, error, ...more }, status);
/** Логт бичих код: сангийн алдааных, эсвэл 'error' */
const storeCode = (e) => (e && e.name === 'FirestoreError' ? `firestore_${e.status || e.httpStatus}` : 'error');

/** Туршилтын урилгын цаг: одоогоос ≥ 30 минутын дараах хагас цагийн зааг, CONSULT_MINUTES үргэлжилнэ */
export function testSlot(nowMs) {
  const half = 30 * 60_000;
  const startMs = Math.ceil((nowMs + half) / half) * half;
  return { startMs, endMs: startMs + CONSULT_MINUTES * 60_000 };
}

/** Загварын цаг: маргааш 14:00 (Улаанбаатар = UTC+8, зуны цаггүй) */
export function sampleSlot(nowMs) {
  const startMs = (Math.floor((nowMs + 8 * HOUR_MS) / DAY_MS) + 1) * DAY_MS + 6 * HOUR_MS;
  return { startMs, endMs: startMs + CONSULT_MINUTES * 60_000 };
}

/** `emails` → 1–MAX_TEST_GUESTS давхардалгүй, зөв хэлбэрийн хаяг; өөр бүхэн null */
export function cleanGuests(v, max = MAX_TEST_GUESTS) {
  if (!Array.isArray(v) || v.length < 1 || v.length > max) return null;
  const out = [];
  for (const x of v) {
    const e = cleanEmail(x);
    if (!e) return null;
    if (!out.includes(e)) out.push(e);
  }
  return out;
}

/** Бүртгэлийн баримт → цэвэр хэлбэр (I/O-гүй): сүүлийн нэг цагийн илгээлтүүд + сүүлийн урилгууд */
export function readTests(data, nowMs) {
  const d = data && typeof data === 'object' ? data : {};
  const sends = (Array.isArray(d.sends) ? d.sends : []).filter((t) => Number.isSafeInteger(t) && t > nowMs - HOUR_MS && t <= nowMs + 60_000);
  const events = (Array.isArray(d.events) ? d.events : [])
    .filter((e) => e && typeof e === 'object' && isEventId(e.id) && Number.isSafeInteger(e.at))
    .map((e) => ({
      id: e.id,
      at: e.at,
      guests: Number.isSafeInteger(e.guests) ? e.guests : 0,
      state: ['sending', 'ready', 'pending', 'failed', 'none', 'error'].includes(e.state) ? e.state : 'none',
      meet: typeof e.meet === 'string' ? e.meet : '',
      cancelledAt: Number.isSafeInteger(e.cancelledAt) ? e.cancelledAt : 0,
    }));
  return { sends, events };
}

/**
 * @param {{
 *   google: { sender: string, redirectUri: string, configured(): boolean, status(): Promise<any>, start(v: { by: string, meet?: boolean }): Promise<any>,
 *     disconnect(): Promise<any> },
 *   calendar: { insert(event: object): Promise<any>, read(id: string): Promise<any>, cancel(id: string): Promise<any> },
 *   meet: { open(link: string): Promise<any> },
 *   visits: { handle(body: object, admin: { email: string }, startedAt: number): Promise<{ status: number, body: object }> },
 *   mailer: { send(m: object): Promise<any> },
 *   fs: { get(path: string): Promise<any>, commit(writes: object[]): Promise<any> },
 *   status: () => Record<string, boolean>, formsReady: () => boolean, sweepInfo: () => Promise<{ at?: number }>,
 *   settings: () => Promise<{ mode: string, notices: { refund: string, reschedule: string }, doctors: { id: string, email: string, ok: boolean }[] }>,
 *   doctorMailed: (id: string, email: string) => Promise<void>,
 *   verifyIdToken?: (token: unknown) => Promise<{ email: string, uid: string }>, log?: (m: string) => void, origin?: string,
 *   now?: () => number, newId?: () => string, cookieName?: string,
 * }} deps
 */
export function createConsultAdminHandler(deps) {
  const { google, calendar, mailer, fs, meet, visits } = deps;
  const verify = deps.verifyIdToken ?? createTokenVerifier();
  const log = deps.log ?? ((m) => console.warn(m));
  const origin = deps.origin ?? CONSULT_ADMIN_ORIGIN;
  const now = deps.now ?? Date.now;
  // «t» + 30 hex = Google-ийн зөвшөөрдөг тэмдэгт (a–v, 0–9); таах боломжгүй
  const newId = deps.newId ?? (() => `t${randomHex(15)}`);
  const cookieName = deps.cookieName ?? STATE_COOKIE;

  /** Google / хадгалалтын алдаа → хариу (мессежгүй, код л) */
  function failure(e) {
    if (e instanceof GoogleError) {
      log(`[consult] admin: Google-ийн алдаа (${googleCode(e)})`);
      if (e.kind === 'not_configured') return fail(503, 'not_configured');
      if (e.kind === 'not_connected') return fail(409, 'not_connected');
      if (e.kind === 'reconnect') return fail(409, 'reconnect', { reason: e.reason });
      if (e.kind === 'timeout' || e.kind === 'network') return fail(502, 'google_unreachable');
      return fail(502, 'google_error', { reason: e.reason, status: e.status });
    }
    if (e && e.name === 'FirestoreError') {
      log(`[consult] admin: хадгалалтын алдаа (${storeCode(e)})`);
      return fail(502, 'store_error');
    }
    const name = String((e && e.name) || 'Error').replace(/[^\w]/g, '').slice(0, 40);
    log(`[consult] admin: дотоод алдаа (${name})`);
    return fail(500, 'server_error');
  }

  async function loadTests() {
    const doc = await fs.get(TESTS_DOC);
    return { doc, ...readTests(doc && doc.data, now()) };
  }
  /** Бүртгэлийг бүтнээр нь солино — уншсан хувилбар хэвээр бол л */
  const saveTests = (doc, sends, events) => fs.commit([setWrite(TESTS_DOC, { sends, events: events.slice(-KEEP_TESTS) }, doc ? { updateTime: doc.updateTime } : { exists: false })]);

  /**
   * Илгээлтийг ӨМНӨ нь бүртгэнэ (цагийн хязгаар). Зэрэг хүсэлттэй зөрвөл НЭГ удаа дахин уншиж оролдоно. Бичилт хийгдсэн ч
   * хариу нь алдагдвал (хадгалалтын алдаа) нэг суудал зарцуулагдаж, «sending» мөр үлдэнэ — юу ч илгээгдээгүй; мөрийг
   * «Дахин шалгах» 2 минутын дараа «илгээгдээгүй» болгоно (аюулгүй тал, засахгүй).
   * @param {object} [event] бүртгэх туршилтын урилга (энгийн захидалд алга: цаг нь л тоологдоно)
   * @returns {Promise<boolean>} false = цагийн хязгаар хүрсэн
   */
  async function reserve(event) {
    for (let attempt = 0; ; attempt += 1) {
      const t = await loadTests();
      if (t.sends.length >= MAX_TESTS_PER_HOUR) return false;
      try {
        await saveTests(t.doc, [...t.sends, now()], event ? [...t.events, event] : t.events);
        return true;
      } catch (e) {
        if (!(e && e.isPrecondition) || attempt >= 1) throw e;
      }
    }
  }
  /**
   * Бүртгэл дэх нэг урилгын мөрийг шинэчилнэ (илгээсний дараах үр дүн). Амжилтгүй бол орхино — id нь бүртгэлд аль хэдийн бий.
   * @param {(row: object) => boolean} [guard] өгсөн бол ДӨНГӨЖ УНШСАН мөр шалгуурыг хангасан үед л бичнэ (зэрэг ирсэн өөр хүсэлт
   *   мөрийг шинэчилсэн бол хуучин мэдээллээр дарж бичихгүй)
   * @returns {Promise<object|null>} бүртгэл дэх одоогийн мөр (бичсэн бол шинэчилснээр); уншиж / бичиж чадаагүй, мөр алга = null
   */
  async function patchEvent(id, patch, guard) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const t = await loadTests();
        const cur = t.events.find((e) => e.id === id);
        if (!cur) return null;
        if (guard && !guard(cur)) return cur;
        await saveTests(t.doc, t.sends, t.events.map((e) => (e.id === id ? { ...e, ...patch } : e)));
        return { ...cur, ...patch };
      } catch (e) {
        if (!(e && e.isPrecondition)) return null;
      }
    }
    return null;
  }
  /** «Үүсээгүй» гэж тэмдэглэж болох мөр: үр дүн нь тодорхойгүй хэвээр, цуцлагдаагүй */
  const stillUnsure = (row) => row.state === 'sending' && !row.cancelledAt;

  /**
   * Илгээхийн ӨМНӨХ шалгалт — юу ч илгээхгүй, юу ч бүртгэхгүй: цагийн хязгаар хүрсэн үү → Google-ийн холболт ЯГ ОДОО ажиллаж
   * байна уу (token-ийг шинээр авна — санах ойд үлдсэн token зөвшөөрөл цуцлагдсаныг мэдэхгүй; холбогдоогүй / тасарсан бол
   * getAccessToken алдаа шиднэ). Энд баригдсан ажиллахгүй холболт цагийн хязгаар, бүртгэлийн мөрийг ЗАРЦУУЛАХГҮЙ. (Шалгалтаас
   * хойш, илгээхээс өмнөх агшинд тасарвал нэг суудал зарцуулагдана.) Хязгаарыг reserve() дахин (уншсан хувилбараар) шалгана.
   * @returns {Promise<Response|null>}
   */
  async function sendGate() {
    if ((await loadTests()).sends.length >= MAX_TESTS_PER_HOUR) return fail(429, 'too_many');
    await google.getAccessToken({ fresh: true });
    return null;
  }

  /**
   * Google «ийм тэмдэглэл алга» (404) гэсэн үеийн дүгнэлт. «Үүсээгүй» гэж ЗӨВХӨН үр дүн нь тодорхойгүй (sending) мөрийг,
   * CHECK_GRACE_MS өнгөрсний дараа дүгнэнэ. Саяхан оролдсон мөр (хүсэлт Google талд үргэлжилж байж болно) болон нэг удаа ҮҮССЭН нь
   * мэдэгдэж буй мөрийг (ready / pending / failed / none) өөрчлөхгүй — `early: true` («одоохондоо харагдахгүй, дараа дахин»).
   */
  async function missing(row) {
    // Цуцалсан (= Google-д байсан нь тодорхой) болон аль хэдийн «үүсээгүй» гэж дүгнэгдсэн мөр: хэвээр
    if (row.cancelledAt || row.state === 'error') return json({ ok: true, test: row });
    if (row.state !== 'sending' || now() - row.at < CHECK_GRACE_MS) return json({ ok: true, test: row, early: true });
    const patch = { state: 'error', meet: '' };
    // Зэрэг ирсэн өөр шалгалт энэ хооронд тэмдэглэлийг ОЛСОН (эсвэл цуцалсан) байж болно: «sending» хэвээр мөрийг л «үүсээгүй»
    // болгоно; өөрчлөгдсөн бол одоогийн мөрийг нь буцаана
    const cur = await patchEvent(row.id, patch, stillUnsure);
    return json({ ok: true, test: cur || { ...row, ...patch } });
  }

  async function state() {
    const out = {
      ok: true,
      config: deps.status(),
      sender: google.sender,
      redirectUri: google.redirectUri,
      limits: { guests: MAX_TEST_GUESTS, perHour: MAX_TESTS_PER_HOUR },
      google: null,
      tests: null,
      stopped: [],
    };
    try {
      const [connection, t, settings, sweep] = await Promise.all([google.status(), loadTests(), deps.settings(), deps.sweepInfo()]);
      const health = sweepHealth(sweep, connection, now());
      out.google = { ...connection, fault: health.googleFault };
      out.tests = { left: Math.max(0, MAX_TESTS_PER_HOUR - t.sends.length), recent: [...t.events].reverse() };
      if (settings.mode === 'on') out.stopped = blockers({ google: connection, forms: deps.formsReady(), ...health }, now());
    } catch (e) {
      log(`[consult] admin: төлөв уншигдсангүй (${storeCode(e)})`);
      out.google = null;
      out.tests = null;
    }
    return json(out);
  }

  /** Захидал бүрийн загвар `[{ key, mail }]`, жинхэнэ кодоор. @param {boolean} [test] «ТУРШИЛТ» / «ЖИШЭЭ» тэмдэгтэй (шууданд жинхэнэ урилгатай андуурахгүй) */
  function samples({ notices, mode }, test = false) {
    const slot = sampleSlot(now());
    const forms = deps.formsReady();
    const invite = (key, v) => ({ key, mail: inviteMail({ ...SAMPLE, ...slot, meet: SAMPLE_MEET, notices, form: forms ? FORM_PAGE : '', test, ...v }) });
    const note = (key, v = {}) => ({ key, mail: noticeMail({ ...SAMPLE, ...slot, kind: key, meet: SAMPLE_MEET, link: forms ? FORM_PAGE : '', nowMs: slot.startMs - DAY_MS, test, ...v }) });
    return [
      invite('customer', { to: 'customer' }), invite('doctor', { to: 'doctor' }), invite('moved', { to: 'customer', kind: 'moved', was: slot.startMs - DAY_MS }),
      note('cancelled', { to: 'customer' }), note('cancelled-doctor', { kind: 'cancelled', to: 'doctor' }), note('passed', { doctorName: '' }), note('day'),
      ...(forms ? [note('soon', { nowMs: slot.startMs - 3 * HOUR_MS }), note('photos'), note('form', { link: DOCTOR_PAGE, urgent: true })] : []),
      { key: 'signin', mail: signinMail({ link: DOCTOR_PAGE, open: mode === 'on' }) },
    ];
  }

  async function preview() {
    const settings = await deps.settings();
    return json({
      ok: true,
      calendar: { title: inviteTitle(), description: inviteDescription({ customerName: SAMPLE_CUSTOMER, doctorName: SAMPLE.doctorName, notices: settings.notices, ...sampleSlot(now()) }) },
      mails: samples(settings).map(({ key, mail }) => ({ key, subject: mail.subject, html: previewHtml(mail) })),
    });
  }

  /** Нэг захидал, туршилтын урилгатай нэг хязгаарт. @returns {Promise<Response|null>} null = илгээсэн */
  async function sendOne(mail, to) {
    const stop = await sendGate();
    if (stop) return stop;
    if (!(await reserve())) return fail(429, 'too_many');
    await mailer.send({ ...mail, to });
    return null;
  }

  async function previewSend(body, admin) {
    const sample = samples(await deps.settings(), true).find((x) => x.key === body.key);
    if (!sample) return fail(400, 'bad_request');
    return (await sendOne(sample.mail, admin.email)) ?? json({ ok: true, to: admin.email });
  }

  async function signinSend(body) {
    const { doctors, mode } = await deps.settings();
    const d = doctors.find((x) => x.id === body.id);
    if (!d || !d.email || d.ok || d.email !== body.email) return fail(409, 'doctor_changed');
    const stop = await sendOne(signinMail({ link: DOCTOR_PAGE, open: mode === 'on' }), d.email);
    if (stop) return stop;
    // Захидал аль хэдийн явсан: хэзээ илгээснийг тэмдэглэж чадаагүй нь алдаа биш
    await deps.doctorMailed(d.id, d.email).catch((e) => log(`[consult] admin: захидлын тэмдэг бичигдсэнгүй (${storeCode(e)})`));
    return json({ ok: true, at: now() });
  }

  async function googleStart(body, admin) {
    const s = await google.start({ by: admin.email, meet: body.meet === true });
    return json({ ok: true, url: s.url }, 200, { 'Set-Cookie': `${cookieName}=${s.cookie}; Path=/; Max-Age=${s.maxAgeS}; Secure; HttpOnly; SameSite=Lax` });
  }

  async function testInvite(body) {
    const startedAt = now();
    const guests = cleanGuests(body.emails);
    if (!guests) return fail(400, 'bad_emails');
    if (!google.configured()) return fail(503, 'not_configured');
    const id = newId();
    if (!isEventId(id)) throw new TypeError('consult: буруу id');
    const { notices } = await deps.settings();
    const slot = testSlot(now());
    const event = buildConsultEvent({
      id, requestId: id, kind: 'test', guests, ...slot,
      title: inviteTitle({ test: true }),
      description: inviteDescription({ customerName: SAMPLE_CUSTOMER, doctorName: SAMPLE.doctorName, notices, test: true, ...slot }),
    });
    const stop = await sendGate();
    if (stop) return stop;
    if (!(await reserve({ id, at: now(), guests: guests.length, state: 'sending', meet: '', cancelledAt: 0 }))) return fail(429, 'too_many');
    let sent;
    try {
      sent = await calendar.insert(event, { startedAt });
    } catch (e) {
      // Урилга ямар ч тохиолдолд яваагүй. Google ТОДОРХОЙ татгалзсан бол тэмдэглэл ч үүсээгүй; хариу ирээгүй / ойлгомжгүй бол үүссэн байж
      // болзошгүй тул мөр «sending» хэвээр үлдэнэ — admin «Дахин шалгах»-аар Google-ээс уншиж, цуцалж чадна.
      if (refusedByGoogle(e)) await patchEvent(id, { state: 'error' }, stillUnsure);
      throw e;
    }
    await patchEvent(id, { state: sent.meet.state, meet: sent.meet.link });
    const [letters, open] = await Promise.all([
      tryLetters(guests, { ...slot, meet: sent.meet.link, notices }), body.open === true ? tryOpen(sent.meet.link) : undefined,
    ]);
    return json({ ok: true, open, letters, test: { id, at: now(), guests: guests.length, state: sent.meet.state, meet: sent.meet.link, startMs: slot.startMs, endMs: slot.endMs } });
  }

  /**
   * Урилгыг хаяг бүрт илгээнэ → хүн бүрд 'ok' эсвэл алдааны код; null = холбоосгүй тул илгээгээгүй. Google-ийн алдаа шидэхгүй: нэгнийх нь
   * алдаа нөгөөд нь очсоныг нуухгүй.
   */
  async function tryLetters(guests, v) {
    if (!v.meet) return null;
    const who = ['customer', 'doctor'];
    const sent = await Promise.allSettled(guests.map((to, i) => mailer.send({ ...inviteMail({ ...SAMPLE, ...v, to: who[i], test: true }), to })));
    return Object.fromEntries(sent.map((x, i) => {
      if (x.status === 'rejected' && !(x.reason instanceof GoogleError)) throw x.reason;
      return [who[i], x.status === 'rejected' ? googleCode(x.reason) : 'ok'];
    }));
  }

  /** Туршилтын Meet-ийг «холбоостой хүн шууд орно» болгож үзнэ → 'ok' эсвэл алдааны код (урилга аль хэдийн явсан — алдаа шидэхгүй) */
  async function tryOpen(link) {
    if (!link) return 'no_link';
    try {
      await meet.open(link);
      return 'ok';
    } catch (e) {
      if (!(e instanceof GoogleError)) throw e;
      return googleCode(e);
    }
  }

  /** Хөтчийн өгсөн id → ЗӨВХӨН энэ бүртгэлд байгаа туршилтын урилгын мөр (дурын id-аар календарийн өөр тэмдэглэлд хүрэхгүй) */
  async function ownTest(body) {
    if (!isEventId(body.id)) return { res: fail(400, 'bad_request') };
    const row = (await loadTests()).events.find((e) => e.id === body.id);
    return row ? { row } : { res: fail(404, 'not_found') };
  }

  async function testCheck(body) {
    const { row, res } = await ownTest(body);
    if (res) return res;
    const r = await calendar.read(row.id);
    if (!r.found) return missing(row);
    // Google талд цуцлагдсан бол манай бүртгэлд ч цуцалсан гэж тэмдэглэнэ
    const patch = { state: r.meet.state, meet: r.meet.link, ...(r.cancelled && !row.cancelledAt ? { cancelledAt: now() } : {}) };
    await patchEvent(row.id, patch);
    return json({ ok: true, test: { ...row, ...patch } });
  }

  async function testCancel(body) {
    const { row, res } = await ownTest(body);
    if (res) return res;
    const id = row.id;
    if (row.cancelledAt) return json({ ok: true, already: true });
    const r = await calendar.cancel(id);
    // Google-д ийм тэмдэглэл (одоохондоо) алга: «цуцалсан» гэж тэмдэглэхгүй — хожуу үүсвэл цуцлах боломж үлдэнэ
    if (r.missing) return missing(row);
    await patchEvent(id, { cancelledAt: now() });
    return json({ ok: true, gone: r.gone });
  }

  return async function POST(request) {
    const startedAt = now();
    if ((request.headers.get('origin') ?? '') !== origin) return fail(403, 'origin');
    if (!/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) return fail(415, 'content_type');
    const m = /^Bearer ([A-Za-z0-9._-]+)$/.exec(request.headers.get('authorization') ?? '');
    let admin;
    try {
      admin = await verify(m ? m[1] : '');
    } catch (e) {
      const code = e instanceof AuthError ? e.code : 'auth_error';
      // Google-ийн түлхүүр татагдаагүй = манай тал (503) — «нэвтрэлт буруу» гэж үзэхгүй
      if (code === 'certs_unavailable') return fail(503, 'auth_unavailable');
      log(`[consult] admin: нэвтрэлт татгалзсан (${code})`);
      return FORBIDDEN.has(code) ? fail(403, 'forbidden') : fail(401, 'unauthorized');
    }
    if (Number(request.headers.get('content-length') ?? '0') > CONSULT_ADMIN_MAX_BODY) return fail(413, 'too_large');
    let raw;
    try {
      raw = await request.text();
    } catch {
      return fail(400, 'bad_json');
    }
    if (Buffer.byteLength(raw, 'utf8') > CONSULT_ADMIN_MAX_BODY) return fail(413, 'too_large');
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return fail(400, 'bad_json');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(400, 'bad_json');
    try {
      switch (body.action) {
        case 'state':
          return await state();
        case 'preview':
          return await preview();
        case 'preview-send':
          return await previewSend(body, admin);
        case 'signin-mail':
          return await signinSend(body);
        case 'google-start':
          return await googleStart(body, admin);
        case 'google-disconnect': {
          const r = await google.disconnect();
          return json({ ok: true, removed: r.removed, revoked: r.revoked });
        }
        case 'test-invite':
          return await testInvite(body);
        case 'test-check':
          return await testCheck(body);
        case 'test-cancel':
          return await testCancel(body);
        default: {
          if (!VISIT_ACTIONS.includes(body.action)) return fail(400, 'bad_request');
          const r = await visits.handle(body, admin, startedAt);
          return json(r.body, r.status);
        }
      }
    } catch (e) {
      return failure(e);
    }
  };
}
