/**
 * «Онлайн үзлэг» — модулийн ТОХИРГОО (цэвэр функцүүд, I/O-гүй). Баримт = store.js SETTINGS_DOC; админы «Тохиргоо»-гоос
 * (visits-admin.js) өөрчилнө, нийтийн API (public-api.js), шалгагч (runner.js) уншина.
 *
 * Горим:
 *   off  — ЗАРАХГҮЙ: сайтаас онлайн үзлэг захиалж болохгүй (утас харуулна). Аль хэдийн бүртгэгдсэн үзлэгүүд үргэлжилнэ.
 *   test — шинэ маягт ЗӨВХӨН туршилтын холбоостой зочинд (tokens.js testKey); бусад зочин хуучин журмаар (и-мэйл, урилгагүй) захиална.
 *   on   — бүх зочинд. Анх нээхэд бүх холболт бэлэн (openingGaps хоосон) байх ёстой: visits-admin.js settingsSave. Нээлттэй байхад урилга
 *          хүргэх боломжгүй болвол (холболт тасарсан, шалгагч зогссон) public-api.js захиалга авахаа өөрөө зогсооно.
 *
 * Эмчийн хаяг эмч өөрөө энэ Google хаягаараа `/admin/online`-д НЭГ УДАА нэвтэрч байж хүчинтэй болно (`ok`; store.js confirmDoctor): нэг үсэг
 * буруу бичсэн хаяг өөр хүнийх байж болно — тэр хүнд үйлчлүүлэгчийн нэр, хариулт, зураг хүрэх ёсгүй.
 *
 * Мэдэгдлийн бичвэр өөрчлөгдвөл `rev` (бичвэрийн хэш) өөрчлөгдөнө: үйлчлүүлэгч ЯГ АЛЬ хувилбарыг уншиж чагталсныг захиалга бүрт
 * хадгална. Маягт бөглөж байх хооронд өөрчилсөн бол зочин өөрийн УНШСАН хувилбараа зөвшөөрсөн хэвээр (`noticeLog`), гэхдээ зөвхөн
 * дараагийн 24 цаг: хэд хоног нээлттэй байсан таб шинэ бичвэрийг уншуулж байж үргэлжилнэ.
 */
import { cleanEmail } from '../../../assets/js/consult-rules.js';
import { ADMIN_EMAILS } from '../admin-auth.js';
import { sha256hex } from './crypto.js';
import { CONSULT_SENDER_EMAIL, NOTICE_REFUND, NOTICE_RESCHEDULE, oneLine } from './texts.js';

export const MODES = Object.freeze(['off', 'test', 'on']);
export const DEFAULT_MIN_NOTICE_H = 3;
export const MAX_MIN_NOTICE_H = 72;
export const MAX_DOCTORS = 20;
export const NOTICE_LIMITS = Object.freeze({ min: 20, max: 400 });
export const NOTICE_LOG = 10;
/** Сольсон бичвэрийг өмнө нь уншсан зочноос хүлээн авсаар байх хугацаа */
export const NOTICE_GRACE_MS = 86_400_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const notice = (v) => {
  const s = oneLine(v, NOTICE_LIMITS.max + 1);
  return s.length >= NOTICE_LIMITS.min && s.length <= NOTICE_LIMITS.max && !/[<>]/.test(s) ? s : '';
};

/** Мэдэгдлийн хоёр бичвэрийн хувилбар */
export const noticeRev = (n) => sha256hex(`${n.refund}\n${n.reschedule}`).slice(0, 12);

/** Gmail хаягийг цэгтэй, цэггүй, «+»-тай бичсэн нь нэг л хаяг: админ эмчийн хаягийг өөрөөр бичсэн ч эмч өөрийнхөөрөө нэвтэрнэ */
export const account = (email) => email.toLowerCase().replace(/^([^@+]+)(?:\+[^@]*)?@(?:gmail|googlemail)\.com$/, (_, name) => `${name.replaceAll('.', '')}@gmail.com`);

/**
 * Хадгалсан баримт → бүрэн тохиргоо (дутуу, буруу утга = анхны утга). Горим анхнаасаа УНТРААЛТТАЙ.
 * @param {unknown} data @param {unknown} [seen] эмчийн хуудсанд нэвтэрч байсан хаягууд (`account` хэлбэрээр)
 */
export function readSettings(data, seen) {
  const d = obj(data);
  const known = new Set([...(Array.isArray(seen) ? seen : []), ...ADMIN_EMAILS]);
  const n = obj(d.notices);
  const notices = { refund: notice(n.refund) || NOTICE_REFUND, reschedule: notice(n.reschedule) || NOTICE_RESCHEDULE };
  const doctors = [];
  for (const x of Array.isArray(d.doctors) ? d.doctors : []) {
    const id = typeof obj(x).id === 'string' ? x.id.toLowerCase() : '';
    if (!UUID.test(id) || doctors.some((y) => y.id === id) || doctors.length >= MAX_DOCTORS) continue;
    const email = cleanEmail(x.email);
    doctors.push({ id, name: oneLine(x.name, 80), email, ok: Boolean(email) && known.has(account(email)) });
  }
  const log = (Array.isArray(d.noticeLog) ? d.noticeLog : []).map(obj)
    .filter((x) => notice(x.refund) && notice(x.reschedule))
    .map((x) => ({ refund: x.refund, reschedule: x.reschedule, at: Number.isSafeInteger(x.at) ? x.at : 0 }));
  return {
    mode: MODES.includes(d.mode) ? d.mode : 'off',
    minNoticeH: Number.isInteger(d.minNoticeH) && d.minNoticeH >= 0 && d.minNoticeH <= MAX_MIN_NOTICE_H ? d.minNoticeH : DEFAULT_MIN_NOTICE_H,
    openMeet: d.openMeet === true,
    alertEmail: cleanEmail(d.alertEmail),   // ажилтанд очих мэдэгдэл (staff-mail.js); '' = явуулахгүй
    doctors,
    notices,
    noticeLog: log.slice(-NOTICE_LOG),
    updatedAt: Number.isSafeInteger(d.updatedAt) ? d.updatedAt : 0,
    by: typeof d.by === 'string' ? d.by.slice(0, 254) : '',
  };
}

/** Автомат шалгагч (5 минут тутам) ийм хугацаанд ажиллаагүй бол зогссон гэж үзнэ (admin/consult-lib.js-тэй ижил) */
export const SWEEP_LATE_MS = 20 * 60_000;
/** …ийм хугацаанд ажиллаагүй бол сайт шинэ захиалга авахаа түр зогсооно */
export const SWEEP_DEAD_MS = 30 * 60_000;
/** Google token өгөхгүй, эсвэл UB Beauty манай түлхүүрээр хариулахгүй нь ийм удвал (5 минут тутмын хоёроос доошгүй оролдлого) түр саатал биш */
export const FAULT_MS = 9 * 60_000;
/**
 * Шалгагчийн баримт (store.js sweepInfo) → сүүлд ажилласан цаг ба Google яагаад token өгөхгүй, UB Beauty яагаад хариулахгүй байгаагийн код
 * ('' = хэвийн). Google-ийнх нь зөвшөөрөл цуцлагдсанаас өөр: client secret солигдсон, Google-ийн төсөл хаагдсан г.м. үед `connected` хэвээр
 * үлддэг. UB Beauty уншигдахгүй бол төлбөр орсныг мэдэхгүй — урилга явахгүй.
 * @param {any} google холболтын төлөв (google-oauth.js status): дахин холбохоос ӨМНӨХ шалгалтын дүн хүчингүй
 * @returns {{ sweepAt: number, googleFault: string, ubFault: string }}
 */
export function sweepHealth(sweep, google, nowMs) {
  const d = obj(sweep);
  const time = (v) => (Number.isSafeInteger(v) && v > 0 ? v : 0);
  const fault = (since, code) => (since && nowMs - since >= FAULT_MS ? String(code || 'unknown').slice(0, 80) : '');
  const valid = time(d.googleAt) > (Date.parse(obj(google).connectedAt) || 0);
  return { sweepAt: time(d.at), googleFault: valid ? fault(time(d.googleBad), d.google) : '', ubFault: fault(time(d.ubBad), d.ub) };
}
const googleOk = (s) => Boolean(s.google) && s.google.connected === true && !s.googleFault;
/**
 * «Нээлттэй» үед сайт захиалга авахаа түр зогсоох шалтгаанууд ([] = хэвийн): урилга, асуумж хүргэх боломжгүй байхад төлбөр авахгүй.
 * Шалтгаан арилмагц өөрөө үргэлжилнэ (public-api.js); админы дээд мөрөнд гарна (admin-api.js state).
 * @param {{ google: { connected: boolean }|null, googleFault?: string, ubFault?: string, forms: boolean, sweepAt: number }} s
 * @returns {('google'|'ub'|'forms'|'checker')[]}
 */
export function blockers(s, nowMs) {
  const out = [];
  if (!googleOk(s)) out.push('google');
  if (s.ubFault) out.push('ub');
  if (!s.forms) out.push('forms');
  if (!(nowMs - s.sweepAt <= SWEEP_DEAD_MS)) out.push('checker');
  return out;
}
/**
 * «Нээлттэй» болгоход дутуу зүйлс ([] = бэлэн). Аль нэг нь дутуу бол төлсөн үйлчлүүлэгч урилга, асуумжгүй, эсвэл эмч, ажилтан нь мэдээгүй
 * үлдэнэ.
 * @param {{ ub: boolean, forms: boolean, google: any, googleFault?: string, sweepAt: number, alertEmail: string,
 *   doctors: { id: string, name: string, email: string, ok: boolean }[]|null }} s
 *   doctors = UB Beauty-д онлайн үзлэг авдаг эмч нар, ХАДГАЛАХ хаягтайгаа (null = жагсаалт уншигдсангүй); ok = эмч нэвтэрч баталгаажуулсан
 * @returns {('ub'|'forms'|'google'|'checker'|'doctors'|'signin'|'alert')[]}
 */
export function openingGaps(s, nowMs) {
  const gaps = [];
  if (!s.ub || !s.doctors) gaps.push('ub');
  if (!googleOk(s)) gaps.push('google');
  if (!s.forms) gaps.push('forms');
  if (!(nowMs - s.sweepAt <= SWEEP_LATE_MS)) gaps.push('checker');
  if (s.doctors && (!s.doctors.length || s.doctors.some((d) => !d.email))) gaps.push('doctors');
  if (s.doctors && s.doctors.some((d) => d.email && !d.ok)) gaps.push('signin');
  if (!s.alertEmail) gaps.push('alert');
  return gaps;
}

const doctorOf = (settings, doctorId) => settings.doctors.find((x) => x.id === String(doctorId || '').toLowerCase());
/** Эмчийн урилга, мэдэгдэл очих, хуудсандаа нэвтрэх хаяг ('' = тохируулаагүй, эсвэл эмч хараахан нэвтэрч баталгаажуулаагүй) */
export function doctorEmail(settings, doctorId) {
  const d = doctorOf(settings, doctorId);
  return d && d.ok ? d.email : '';
}
/** Тохиргоонд хадгалсан нэр нь ('' = тохиргоонд алга) */
export const doctorName = (settings, doctorId) => doctorOf(settings, doctorId)?.name ?? '';
/** Бичсэн хаяг нь, баталгаажсан эсэхээс үл хамааран (админы «Тохиргоо»-нд) */
export const savedDoctor = (settings, doctorId) => { const d = doctorOf(settings, doctorId); return { email: d ? d.email : '', ok: Boolean(d && d.ok) }; };

/** Үйлчлүүлэгчийн чагталсан хувилбар → бичвэр (одоогийн, эсвэл 24 цагийн дотор солигдсон); бусад тохиолдолд null (шинийг уншуулна) */
export function noticesByRev(settings, rev, nowMs) {
  if (rev === noticeRev(settings.notices)) return { ...settings.notices };
  const old = settings.noticeLog.find((x) => noticeRev(x) === rev && nowMs - x.at <= NOTICE_GRACE_MS);
  return old ? { refund: old.refund, reschedule: old.reschedule } : null;
}

/**
 * Админы илгээсэн тохиргоо → хадгалах баримт. Буруу бол `{ error: <код>, field }` (юу ч хадгалахгүй).
 * @param {unknown} input @param {ReturnType<typeof readSettings>} prev @param {{ nowMs: number, by: string }} meta
 */
export function cleanSettings(input, prev, meta) {
  const v = obj(input);
  if (!MODES.includes(v.mode)) return { error: 'bad_settings', field: 'mode' };
  if (!Number.isInteger(v.minNoticeH) || v.minNoticeH < 0 || v.minNoticeH > MAX_MIN_NOTICE_H) return { error: 'bad_settings', field: 'minNoticeH' };
  if (typeof v.openMeet !== 'boolean') return { error: 'bad_settings', field: 'openMeet' };
  // Шинэчлэгдэхээс өмнө нээсэн админы хуудас энэ талбарыг илгээдэггүй: хадгалсан хаяг нь хэвээр
  const alertRaw = typeof v.alertEmail === 'string' ? v.alertEmail.trim() : prev.alertEmail;
  const alertEmail = cleanEmail(alertRaw);
  if (alertRaw && !alertEmail) return { error: 'bad_email', field: 'alertEmail' };
  const refund = notice(obj(v.notices).refund);
  const reschedule = notice(obj(v.notices).reschedule);
  if (!refund) return { error: 'bad_settings', field: 'refund' };
  if (!reschedule) return { error: 'bad_settings', field: 'reschedule' };
  if (!Array.isArray(v.doctors) || v.doctors.length > MAX_DOCTORS) return { error: 'bad_settings', field: 'doctors' };
  const doctors = [];
  for (const x of v.doctors) {
    const id = typeof obj(x).id === 'string' ? x.id.toLowerCase() : '';
    if (!UUID.test(id) || doctors.some((y) => y.id === id)) return { error: 'bad_settings', field: 'doctors' };
    const raw = typeof x.email === 'string' ? x.email.trim() : '';
    const email = cleanEmail(raw);
    if (raw && !email) return { error: 'bad_email', field: id };
    // Урилга илгээгч өөрөө зочин болж чадахгүй; нэг хаягийг хоёр эмчид хуулчихвал нэг нь нөгөөгийнхөө үйлчлүүлэгчийг харна
    if (email && account(email) === account(CONSULT_SENDER_EMAIL)) return { error: 'sender_email', field: id };
    if (email && !ADMIN_EMAILS.includes(email) && doctors.some((y) => account(y.email) === account(email))) return { error: 'dup_email', field: id };
    // Хаяггүй эмчийг хадгалахгүй: жагсаалт UB Beauty-ээс ирдэг, энд зөвхөн хаяг нь хэрэгтэй
    if (email) doctors.push({ id, name: oneLine(x.name, 80), email });
  }
  const notices = { refund, reschedule };
  const changed = noticeRev(notices) !== noticeRev(prev.notices);
  return {
    data: {
      v: 1, mode: v.mode, minNoticeH: v.minNoticeH, openMeet: v.openMeet, alertEmail, doctors, notices,
      noticeLog: (changed ? [...prev.noticeLog, { ...prev.notices, at: meta.nowMs }] : prev.noticeLog).slice(-NOTICE_LOG),
      updatedAt: meta.nowMs, by: String(meta.by || '').slice(0, 254),
    },
  };
}
