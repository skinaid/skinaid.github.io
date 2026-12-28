/**
 * «Онлайн үзлэг» — модулийн ТОХИРГОО (цэвэр функцүүд, I/O-гүй). Баримт = store.js SETTINGS_DOC; админы «Тохиргоо»-гоос
 * (visits-admin.js) өөрчилнө, нийтийн API (public-api.js), шалгагч (runner.js) уншина.
 *
 * Горим:
 *   off  — шинэ бүртгэл авахгүй (сайт өмнөх хэвээр). Аль хэдийн бүртгэгдсэн үзлэгүүд үргэлжилнэ.
 *   test — ЗӨВХӨН туршилтын холбоостой зочинд (tokens.js testKey).
 *   on   — бүх зочинд. Анх нээхэд бүх холболт бэлэн (openingGaps хоосон) байх ёстой: visits-admin.js settingsSave.
 *
 * Мэдэгдлийн бичвэр өөрчлөгдвөл `rev` (бичвэрийн хэш) өөрчлөгдөнө: үйлчлүүлэгч ЯГ АЛЬ хувилбарыг уншиж чагталсныг захиалга бүрт
 * хадгална. Маягт бөглөж байх хооронд өөрчилсөн бол зочин өөрийн УНШСАН хувилбараа зөвшөөрсөн хэвээр (`noticeLog`), гэхдээ зөвхөн
 * дараагийн 24 цаг: хэд хоног нээлттэй байсан таб шинэ бичвэрийг уншуулж байж үргэлжилнэ.
 */
import { cleanEmail } from '../../../assets/js/consult-rules.js';
import { sha256hex } from './crypto.js';
import { NOTICE_REFUND, NOTICE_RESCHEDULE, oneLine } from './texts.js';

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

/** Хадгалсан баримт → бүрэн тохиргоо (дутуу, буруу утга = анхны утга). Горим анхнаасаа УНТРААЛТТАЙ. */
export function readSettings(data) {
  const d = obj(data);
  const n = obj(d.notices);
  const notices = { refund: notice(n.refund) || NOTICE_REFUND, reschedule: notice(n.reschedule) || NOTICE_RESCHEDULE };
  const doctors = [];
  for (const x of Array.isArray(d.doctors) ? d.doctors : []) {
    const id = typeof obj(x).id === 'string' ? x.id.toLowerCase() : '';
    if (!UUID.test(id) || doctors.some((y) => y.id === id) || doctors.length >= MAX_DOCTORS) continue;
    doctors.push({ id, name: oneLine(x.name, 80), email: cleanEmail(x.email) });
  }
  const log = (Array.isArray(d.noticeLog) ? d.noticeLog : []).map(obj)
    .filter((x) => notice(x.refund) && notice(x.reschedule))
    .map((x) => ({ refund: x.refund, reschedule: x.reschedule, at: Number.isSafeInteger(x.at) ? x.at : 0 }));
  return {
    mode: MODES.includes(d.mode) ? d.mode : 'off',
    minNoticeH: Number.isInteger(d.minNoticeH) && d.minNoticeH >= 0 && d.minNoticeH <= MAX_MIN_NOTICE_H ? d.minNoticeH : DEFAULT_MIN_NOTICE_H,
    openMeet: d.openMeet === true,
    doctors,
    notices,
    noticeLog: log.slice(-NOTICE_LOG),
    updatedAt: Number.isSafeInteger(d.updatedAt) ? d.updatedAt : 0,
    by: typeof d.by === 'string' ? d.by.slice(0, 254) : '',
  };
}

/** Автомат шалгагч (5 минут тутам) ийм хугацаанд ажиллаагүй бол зогссон гэж үзнэ (admin/consult-lib.js-тэй ижил) */
export const SWEEP_LATE_MS = 20 * 60_000;
/**
 * «Нээлттэй» болгоход дутуу зүйлс ([] = бэлэн). Аль нэг нь дутуу бол төлсөн үйлчлүүлэгч урилга, асуумжгүй, эсвэл эмч нь мэдээгүй үлдэнэ.
 * @param {{ ub: boolean, forms: boolean, google: any, sweepAt: number, doctors: { id: string, name: string, email: string }[]|null }} s
 *   doctors = UB Beauty-д онлайн үзлэг авдаг эмч нар, ХАДГАЛАХ хаягтайгаа (null = жагсаалт уншигдсангүй)
 * @returns {('ub'|'forms'|'google'|'checker'|'doctors')[]}
 */
export function openingGaps(s, nowMs) {
  const gaps = [];
  if (!s.ub || !s.doctors) gaps.push('ub');
  if (!s.google || s.google.connected !== true) gaps.push('google');
  if (!s.forms) gaps.push('forms');
  if (!(nowMs - s.sweepAt <= SWEEP_LATE_MS)) gaps.push('checker');
  if (s.doctors && (!s.doctors.length || s.doctors.some((d) => !d.email))) gaps.push('doctors');
  return gaps;
}

/** Эмчийн урилга очих хаяг ('' = тохируулаагүй) */
export function doctorEmail(settings, doctorId) {
  const d = settings.doctors.find((x) => x.id === String(doctorId || '').toLowerCase());
  return d ? d.email : '';
}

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
    // Хаяггүй эмчийг хадгалахгүй: жагсаалт UB Beauty-ээс ирдэг, энд зөвхөн хаяг нь хэрэгтэй
    if (email) doctors.push({ id, name: oneLine(x.name, 80), email });
  }
  const notices = { refund, reschedule };
  const changed = noticeRev(notices) !== noticeRev(prev.notices);
  return {
    data: {
      v: 1, mode: v.mode, minNoticeH: v.minNoticeH, openMeet: v.openMeet, doctors, notices,
      noticeLog: (changed ? [...prev.noticeLog, { ...prev.notices, at: meta.nowMs }] : prev.noticeLog).slice(-NOTICE_LOG),
      updatedAt: meta.nowMs, by: String(meta.by || '').slice(0, 254),
    },
  };
}
