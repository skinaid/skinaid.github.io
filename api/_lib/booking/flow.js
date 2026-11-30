/**
 * Чатаар цаг захиалах — урсгалын ЦЭВЭР хэсэг: төлөв, товчны payload, бичсэн оролтын задлал, огноо (Улаанбаатарын цагаар),
 * сул цагийн нэгтгэл, үйлчлүүлэгчид очих БҮХ текст. I/O байхгүй (import: node:crypto, ../social/intents.js,
 * ../social/disclosure.js). UB Beauty-ийн дуудлага, хадгалалт → engine.js; илгээлт → pipeline → outbound.js.
 *
 * Төлөв (`messenger_threads/{h}.booking`, сервер л бичнэ) — УТАС ХЭЗЭЭ Ч БАЙХГҮЙ:
 *   { v: 1, flowId (16 үсэг), step: 'cat'|'svc'|'confirmSvc'|'day'|'staff'|'time'|'name'|'phone'|'pay',
 *     token (8 үсэг — сүүлд ИЛГЭЭСЭН цэсний), options[] (одоогийн цэсний утгууд; дугаар = индекс + 1), page,
 *     cat, svc { id, name, dur }, staff { mode: 'any'|'one', id, name }, win, date, slot { start, label, doctorId, doctorName },
 *     name (захиалга дуустал л), ref (12 үсэг), bookingId, holdUntil, info { serviceName, date, label }, startedAt, updatedAt }
 *
 * Payload (meta-events.js safeCode тоон дараалалтай кодыг PII гэж ХАЯДАГ тул UUID, огноо, цаг ХЭЗЭЭ Ч орохгүй — богино индекс):
 *   BK:start · BK:resume · BK:pay:<ref> · BK:<token>:<n> (n = 1..99) · BK:<token>:<үйлдэл>
 *   үйлдэл: x болих · b буцах · m цааш/дараагийн · s мэргэжилтэн сонгох · y тийм · o өөр үйлчилгээ · t цаг солих
 *
 * Мессежийн хязгаар (social/meta-send.js SEND_LIMITS-тэй ИЖИЛ — тест тулгана): quick reply ≤ 13, гарчиг ≤ 20, товчтой
 * загварын текст ≤ 640, ≤ 3 товч. Жагсаалтыг ТЕКСТЭД дугаарлаж бүтэн нэрээр, товчинд зөвхөн дугаар (нэрс 20 тэмдэгтэд багтдаггүй).
 * Текстэд ISO огноо + цаг («2026-12-02 14:30») бичихгүй — redactForLlm урт дугаар гэж нууна.
 */
import { randomInt } from 'node:crypto';
import { detectRiskSignals } from '../social/intents.js';
import { HUMAN_QUICK_REPLY } from '../social/disclosure.js';

export const FLOW_VERSION = 1;
/** Ийм хугацаанд идэвхгүй бол урсгал дуусна */
export const FLOW_IDLE_MS = 30 * 60_000;
/** Төлбөр хүлээж буй төлвийг hold дууссанаас хойш ийм хугацаанд хадгална («Төлбөр шалгах»-д хариулахын тулд) */
export const PAY_KEEP_MS = 24 * 3600_000;
export const PAGE_SIZE = 8;
export const CAT_PAGE = 10;
export const TIME_PAGE = 10;
export const DAY_PAGE = 9;
export const STAFF_MAX = 10;
export const MSG_LIMITS = Object.freeze({ quickReplies: 13, title: 20, buttonText: 640, text: 2000 });

export const BOOK_QR = Object.freeze({ title: 'Цаг захиалах', payload: 'BK:start' });
export const RESUME_QR = Object.freeze({ title: 'Захиалга руу буцах', payload: 'BK:resume' });
const HUMAN_QR = HUMAN_QUICK_REPLY;
const VERBS = new Set(['x', 'b', 'm', 's', 'y', 'o', 't']);
const PRIVACY_URL = 'https://www.skinaid.mn/privacy#messenger';
const NAME_MASK = '[нэр]';
const PHONE_MASK = '[утас]';

const A = 'abcdefghijklmnopqrstuvwxyz';
/** Зөвхөн жижиг латин үсэг (payload-д цифр оруулахгүй) */
export function newToken(len = 8) {
  let s = '';
  for (let i = 0; i < len; i++) s += A[randomInt(A.length)];
  return s;
}

/** @returns {null | { kind: 'start'|'resume' } | { kind: 'pay', ref: string } | { kind: 'pick', token: string, n: number } | { kind: 'verb', token: string, verb: string }} */
export function parseCode(code) {
  const c = typeof code === 'string' ? code : '';
  if (c === 'BK:start') return { kind: 'start' };
  if (c === 'BK:resume') return { kind: 'resume' };
  let m = /^BK:pay:([a-z]{12})$/.exec(c);
  if (m) return { kind: 'pay', ref: m[1] };
  m = /^BK:([a-z]{8}):([1-9][0-9]?)$/.exec(c);
  if (m) return { kind: 'pick', token: m[1], n: Number(m[2]) };
  m = /^BK:([a-z]{8}):([a-z])$/.exec(c);
  if (m && VERBS.has(m[2])) return { kind: 'verb', token: m[1], verb: m[2] };
  return null;
}

const asDate = (v) => (v instanceof Date && !Number.isNaN(v.getTime()) ? v : null);

/** Урсгал идэвхтэй эсэх: 30 минутын дотор хөдөлсөн; төлбөр хүлээж буй бол hold + 24 цаг */
export function isActive(state, now) {
  if (!state || typeof state !== 'object' || state.v !== FLOW_VERSION || typeof state.step !== 'string') return false;
  const t = now.getTime();
  if (state.step === 'pay') {
    const hold = asDate(state.holdUntil);
    return Boolean(hold) && t < hold.getTime() + PAY_KEEP_MS;
  }
  const u = asDate(state.updatedAt);
  return Boolean(u) && t - u.getTime() < FLOW_IDLE_MS;
}

/** Төлөв хэзээ хуучрах вэ (thread.bkExpireAt — cron орхигдсон төлвийг арилгана) */
export function expiryOf(state, now) {
  const hold = asDate(state?.holdUntil);
  return state?.step === 'pay' && hold ? new Date(hold.getTime() + PAY_KEEP_MS) : new Date(now.getTime() + FLOW_IDLE_MS);
}

/** Hold хүчинтэй (төлбөр хүлээж байгаа) эсэх */
export const holdLive = (state, now) => Boolean(state && state.step === 'pay' && asDate(state.holdUntil) && state.holdUntil.getTime() > now.getTime());

export function newFlow(now, flowId = newToken(16)) {
  return { v: FLOW_VERSION, flowId, step: 'cat', token: '', options: [], page: 0, cat: null, svc: null, staff: { mode: 'any', id: null, name: null }, win: null, date: null, slot: null, name: null, ref: null, bookingId: null, holdUntil: null, info: null, startedAt: now, updatedAt: now };
}

const fold = (text) => String(text ?? '').normalize('NFKC').toLowerCase().replace(/[.!…]+$/u, '').replace(/\s+/g, ' ').trim();
const TYPED = new Map([
  ...['буцах', 'буцъя', 'butsah', 'butsaya', 'bucah', 'back'].map((w) => [w, 'b']),
  ...['болих', 'болиё', 'болилоо', 'цуцлах', 'цуцал', 'цуцлая', 'зогсоох', 'зогсоо', 'bolih', 'boliyo', 'boli', 'tsutslah', 'tsutsal', 'cancel', 'stop'].map((w) => [w, 'x']),
  ...['цааш', 'дараагийн', 'дараах', 'tsaash', 'daraagiin', 'next'].map((w) => [w, 'm']),
  ...['тийм', 'тиймээ', 'за', 'tiim', 'tiimee', 'za', 'yes', 'ok'].map((w) => [w, 'y']),
]);

const START_TYPED = new Set(['цаг авъя', 'цаг авья', 'цаг авах', 'цаг захиалах', 'цаг захиалъя', 'цаг захиалья']);

/**
 * Гараар бичсэн оролт → товчны дарагдалтай ижил утга. Дугаар (1–99), «буцах/болих/цааш/тийм» (кирилл ба латин галиг).
 * @returns {null | { kind: 'pick', n: number } | { kind: 'verb', verb: string } | { kind: 'resume' } | { kind: 'start' }}
 */
export function parseTyped(text) {
  const s = fold(text);
  if (/^[1-9][0-9]?$/.test(s)) return { kind: 'pick', n: Number(s) };
  const v = TYPED.get(s);
  if (v) return { kind: 'verb', verb: v };
  if (s === 'үргэлжлүүлэх' || s === 'үргэлжлүүлье' || s === fold(RESUME_QR.title)) return { kind: 'resume' };
  // «цаг авъя» гэж БҮТЭН мессежээр бичсэн = «Цаг захиалах» товч (agent.js CHAT_BOOK_HINT ингэж бичихийг зааж өгдөг)
  if (START_TYPED.has(s)) return { kind: 'start' };
  return null;
}

/** Өдөр («12/02», «12/02 Мя») эсвэл цаг («14:30», «14.30») бичсэн бол тохирох сонголтын дугаар (1-ээс); үгүй бол 0 */
export function matchLabel(text, labels) {
  const s = fold(text).replace(/(\d)\.(\d)/g, '$1:$2');
  if (!s) return 0;
  const i = labels.findIndex((l) => {
    const f = fold(l);
    return f === s || f.split(' ')[0] === s;
  });
  return i + 1;
}

/** Нэр биш үг: мэндчилгээ, асуулт, хариулт, тушаал (жижиг үсгээр, үг тус бүрээр) */
const NOT_NAME = new Set(['сайн', 'байна', 'уу', 'үү', 'вэ', 'бэ', 'юу', 'юм', 'хэд', 'хэдэн', 'хэзээ', 'яаж', 'яах', 'хаана', 'хэн', 'ямар', 'яагаад',
  'болох', 'болно', 'болохгүй', 'тийм', 'үгүй', 'за', 'баярлалаа', 'мэдэхгүй', 'цаг', 'захиалах', 'захиална', 'захиалъя', 'авах', 'авъя', 'өөр', 'бас',
  'буцах', 'болих', 'цуцлах', 'цааш', 'төлбөр', 'шалгах', 'үнэ', 'хаяг', 'утас', 'дугаар', 'нэр', 'ажилтан', 'эмч', 'маргааш', 'өнөөдөр',
  'hi', 'hello', 'yes', 'no', 'ok', 'sain', 'baina', 'uu', 'tiim', 'ugui', 'za', 'bayarlalaa', 'tsag', 'zahialah', 'avah', 'une', 'utas']);

/**
 * Бичсэн текст → захиалгад бичих нэр (2–60 тэмдэгт, ≤ 4 үг, үсэг/зай/цэг/зураас; кирилл эсвэл латин) эсвэл null:
 * цифр, асуултын тэмдэг, «[утас]», мэндчилгээ/асуух үг, эрсдэлийн дохиотой текст — нэр БИШ (ердийн AI замд очно).
 */
export function parseName(text) {
  // «Миний нэр Бат Болд», «Намайг Бат гэдэг», «Бат Болд байна» → «Бат Болд»
  const s = String(text ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim()
    .replace(/^(?:миний\s+нэр(?:ийг)?|нэр(?:ийг)?\s*[:-]?|намайг|би)\s+/iu, '')
    .replace(/\s+(?:гэдэг|гэнэ|байна|шүү)$/iu, '')
    .trim();
  if (s.length < 2 || s.length > 60) return null;
  if (!/^\p{L}[\p{L} .-]*$/u.test(s)) return null;
  const words = s.split(' ');
  if (words.length > 4 || !words.some((w) => w.replace(/[.-]/g, '').length >= 2)) return null;
  if (words.some((w) => NOT_NAME.has(w.toLowerCase().replace(/[.-]/g, '')))) return null;
  if (detectRiskSignals(s).length) return null;
  return s;
}

/** Латин үсэгтэй эсвэл үсэггүй бичвэр — AI зам руу явуулбал foreign_script-ээр ажилтанд шилжиж урсгал тасарна: дахин асууна */
export const isUnreadable = (text) => /[A-Za-z]/.test(String(text ?? '')) || !/\p{L}/u.test(String(text ?? ''));

/**
 * АВСАН цагийн тухай яриа (цуцлах, өөрчлөх, хойшлуулах, «цагаа», «захиалга маань», «очих боломжгүй», «хоцорно») — ШИНЭ
 * захиалга биш. AI «ажилтан хэрэгтэй» гэсэн «цаг захиалах» хүсэлтийг урсгал руу оруулахын өмнөх ХОЁР ДАХЬ шүүлтүүр
 * (agent.js softBooking; эхнийх нь AI-ийн өөрийнх нь хэлсэн шалтгаан `human_reason`): таарвал урсгал эхлэхгүй, хуучнаар ажилтанд.
 * Илүү таньсан хэллэг → ажилтанд (өмнөх зан төлөв) тул өргөн байх нь аюулгүй. Монгол үйл үгийн эгшиг гээгдсэн / гээгдээгүй
 * хоёр хэлбэрийг («цуцл-/цуцал-», «өөрчл-/өөрчил-») хоёуланг нь барина. «цагаа» — зөвхөн бүтэн үг («цагаан», «цагаас» биш).
 */
const EXISTING_BOOKING_RE = new RegExp(`(?<!\\p{L})(?:${[
  'цуцл', 'цуцал', 'болиул', 'бол(?:их|иё|ьё|ъё|имоор|ичих|илоо)', 'больсон', 'больё',
  'өөрчл', 'өөрчил', 'хойшл', 'хойшил', 'урагшл', 'урагшил', 'шилжүүл',
  'сольё', 'солих', 'солиул', 'сольж', 'солиж', 'солим',
  'захиалсан', 'захиалчихсан', 'бүртгүүлсэн',
  'цаг\\s+авсан', 'авсан\\s+цаг', 'авчихсан', 'авчихлаа',
  // «цагаа» — бүтэн үг; ард нь ЗӨВХӨН шинэ захиалгын хэлбэр («авъя / авах / авмаар / авч болох уу / захиалъя») байвал БИШ;
  // бусад бүх хэлбэр («авсан / авлаа / аваад / авахад») = авсан цагийн яриа
  'цагаа(?!\\p{L})(?!\\s+(?:урьдчил\\p{L}*\\s+)?(?:ав(?:ъя|ья|я(?!\\p{L})|ах(?!\\p{L})|маар|ч\\s+(?:бол|өг))|захиал(?:ъя|ья|я(?!\\p{L})|ах(?!\\p{L})|маар|ж\\s+(?:бол|өг))))', 'цаг\\s*(?:маань|минь)', 'миний\\s+цаг', 'цаг\\s+авлаа',
  // «захиалгаа / захиалгыг» — бүтэн үг («захиалгаар», «захиалгаас» биш); ард нь ЗӨВХӨН шинэ захиалгын хэлбэр («өгье / өгөх /
  // хийе / хийх / хиймээр», «үргэлжлүүлэх», «төлөх») байвал БИШ; «хийлээ / өгөөд / хийхдээ» = авсан цагийн яриа
  'захиалга\\p{L}*\\s+(?:маань|минь)', 'миний\\s+захиалга', 'захиалга\\s+(?:хийсэн|өгсөн|орсон)',
  'захиалг(?:аа|ыг)(?!\\p{L})(?!\\s+(?:яаж\\s+)?(?:үргэлжл|төл|өг(?:ье|ъе|өх(?!\\p{L})|мөөр|ч\\s+бол)|хий(?:е(?!\\p{L})|х(?!\\p{L})|мээр|ж\\s+бол)))',
  // «…болгож / болгоно / болгоё» (өөр өдөр, цаг болгох); «өдөр болгон» (өдөр бүр) биш
  '(?:цаг|өдр|өдөр|захиалг)\\p{L}*\\s+(?:\\p{L}+\\s+|\\d{1,2}[:.]\\d{2}\\s+){0,3}болго(?!н(?!\\p{L}))',
  'баталгааж',
  '(?:очиж|ирж)\\s+чадахгүй', '(?:очих|ирэх)\\s+(?:боломжгүй|аргагүй)', '(?:оч|ир)ихоо\\s+боли', 'очихгүй', 'ирэхгүй', 'амжих(?:гүй|ааргүй)',
  'хоцор', 'хоцр', 'хожимд', 'оройт', 'буруу\\s+(?:цаг|өдөр)',
].join('|')})`, 'iu');
export const isExistingBookingTalk = (text) => EXISTING_BOOKING_RE.test(String(text ?? ''));

/**
 * Төлбөр ХИЙСЭН / шалгуулах тухай яриа («төлчихлөө», «шилжүүлсэн», «шалгаад өгөөч», «баталгаажсан уу») — төлбөр хүлээж буй алхамд
 * ажилтанд биш, төлбөрийг шалгаж хариулна (agent.js softBooking). Нүцгэн язгуураар биш, дууссан / шалгуулах хэлбэрээр таарна
 * («төлөхөө больё», «төлбөр хэд вэ», «шалгалттай» биш). Цуцлах, өөр өдөр / цаг болгох, үгүйсгэл («чадахгүй», «нээгдэхгүй»,
 * «боломжгүй») орсон бол төлбөрийн яриа БИШ — ажилтанд.
 */
const PAY_TALK_RE = new RegExp(`(?<!\\p{L})(?:${[
  'төл(?:сөн|лөө|члөө|чи?х(?:сөн|лөө|ээд|чихсөн)|өөд(?!\\s+оч))', 'төлөгд(?:сөн|лөө|чи?х)',
  'шилжүүл(?:сэн|лээ|ээд|чи?х(?:сэн|лээ|ээд))',
  '(?:төлбөр|мөнг|урьдчилгаа|шилжүүлэг|гүйлгээ)\\p{L}*\\s+(?:\\p{L}+\\s+)?(?:хий|ор)(?:сон|сэн|лоо|лээ|чи?х(?:сон|сэн|лоо|лээ))',
  'шалга(?:ж|ад|арай|ач|на|я|х(?!\\p{L}))', 'баталгааж(?:с|лаа|ив|чи?х)',
].join('|')})`, 'iu');
const PAY_VETO_RE = /(?<!\p{L})(?:цуцл|цуцал|болиул|бол(?:их|иё|ьё|ъё|имоор|ичих|илоо)|больё|больсон|хойшл|хойшил|урагшл|урагшил|өөрчл|өөрчил|сольё|солих|солиул|сольж|солиж|солим|өөр\s+(?:өдөр|цаг)|(?:цаг|өдр|өдөр|захиалг)\p{L}*\s+(?:(?!төлбөр|мөнг|урьдчилгаа)\p{L}+\s+|\d{1,2}[:.]\d{2}\s+){0,3}(?:болго|шилжүүл))|\p{L}хгүй|\p{L}с[аэоө]нгүй|\p{L}[аэоө]{2}гүй|амжилтгүй|боломжгүй|аргагүй/iu;
export const isPaymentTalk = (text) => { const t = String(text ?? ''); return PAY_TALK_RE.test(t) && !PAY_VETO_RE.test(t); };

/* ---------- Огноо (Asia/Ulaanbaatar = UTC+8, зуны цаггүй) ---------- */

const UB_OFFSET_MS = 8 * 3600_000;
const WD_SHORT = ['Ня', 'Да', 'Мя', 'Лх', 'Пү', 'Ба', 'Бя'];
const WD_LONG = ['Ням', 'Даваа', 'Мягмар', 'Лхагва', 'Пүрэв', 'Баасан', 'Бямба'];
const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export const ubToday = (now) => new Date(now.getTime() + UB_OFFSET_MS).toISOString().slice(0, 10);
export const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const weekday = (ymd) => new Date(Date.parse(`${ymd}T00:00:00Z`)).getUTCDay();
/** «12/02 Мя» */
export function dayLabel(ymd) {
  const m = YMD_RE.exec(String(ymd));
  return m ? `${m[2]}/${m[3]} ${WD_SHORT[weekday(ymd)]}` : '';
}
/** «12-р сарын 2 (Мягмар)» */
export function dateLong(ymd) {
  const m = YMD_RE.exec(String(ymd));
  return m ? `${Number(m[2])}-р сарын ${Number(m[3])} (${WD_LONG[weekday(ymd)]})` : '';
}
/** Date → «HH:MM» Улаанбаатарын цагаар */
export const hhmmUb = (date) => (asDate(date) ? new Date(date.getTime() + UB_OFFSET_MS).toISOString().slice(11, 16) : '');
/** 45 → «45 мин», 60 → «1 цаг», 90 → «1 цаг 30 мин» */
export function durText(min) {
  const n = Number(min);
  if (!Number.isFinite(n) || n <= 0) return '';
  const h = Math.floor(n / 60);
  const m = Math.round(n % 60);
  return [h ? `${h} цаг` : '', m ? `${m} мин` : ''].filter(Boolean).join(' ');
}
export const money = (n) => (typeof n === 'number' && Number.isFinite(n) ? `₮${Math.round(n).toLocaleString('en-US')}` : '');

/**
 * Олон мэргэжилтний сул цагийг нэгтгэнэ (сайтын «сул цагтай мэргэжилтэн»-тэй ижил): өдөр бүрд эхлэх цагаар нэгтгэж, ижил
 * цагт өгөгдсөн дарааллын ЭХНИЙ мэргэжилтэн авна. @param {{ doctor: { id: string|null, name: string|null }, days: { date: string, slots: { start: string, label: string }[] }[] }[]} perDoctor
 * @returns {{ date: string, slots: { start: string, label: string, doctorId: string|null, doctorName: string|null }[] }[]}
 */
export function mergeAvailability(perDoctor) {
  /** @type {Map<string, Map<string, any>>} */
  const byDate = new Map();
  for (const p of Array.isArray(perDoctor) ? perDoctor : []) {
    for (const d of Array.isArray(p?.days) ? p.days : []) {
      if (!YMD_RE.test(String(d?.date))) continue;
      const day = byDate.get(d.date) ?? new Map();
      byDate.set(d.date, day);
      for (const s of Array.isArray(d.slots) ? d.slots : []) {
        if (!s || typeof s.start !== 'string' || !s.start || day.has(s.start)) continue;
        day.set(s.start, { start: s.start, label: String(s.label ?? ''), doctorId: p.doctor?.id ?? null, doctorName: p.doctor?.name ?? null });
      }
    }
  }
  return [...byDate.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, m]) => ({ date, slots: [...m.values()].sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || (a.label < b.label ? -1 : 1)) }));
}

/** Ангиллын нэрс — анх тааралдсан дарааллаар, давхардалгүй (ангилалгүй = «Бусад») */
export function categoriesOf(services) {
  const out = [];
  for (const s of Array.isArray(services) ? services : []) {
    const c = clean(s?.category) || 'Бусад';
    if (!out.includes(c)) out.push(c);
  }
  return out;
}
export const categoryOf = (svc) => clean(svc?.category) || 'Бусад';

/* ---------- Мессеж ---------- */

/** Гаднаас ирсэн нэр (үйлчилгээ, ангилал, мэргэжилтэн) — `{…}` (outbound-ийн хувьсагчийн шалгалт), хяналтын тэмдэгтгүй, богиносгосон */
export function clean(v, max = 80) {
  const s = String(v ?? '').replace(/[{}<>\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  // Таслалын тэмдэг = ASCII «...» («…» нь NFKC-д (redactForLlm) өөрчлөгдөж хадгалсан текст илгээснээс зөрнө)
  return s.length > max ? `${s.slice(0, max - 3)}...` : s;
}
const title = (t) => (t.length > MSG_LIMITS.title ? `${t.slice(0, MSG_LIMITS.title - 3)}...` : t);
const pick = (state, n, t = String(n)) => ({ title: title(t), payload: `BK:${state.token}:${n}` });
const verb = (state, v, t) => ({ title: title(t), payload: `BK:${state.token}:${v}` });
const cap = (text, max = MSG_LIMITS.text) => (text.length > max ? `${text.slice(0, max - 3)}...` : text);
const msg = (text, quickReplies = [], extra = {}) => ({ text: cap(text), quickReplies: quickReplies.slice(0, MSG_LIMITS.quickReplies), ...extra });

/** Мэдэгдлийг мессежийн өмнө залгана (хуучирсан товч, алдаа г.м.) */
export function withNotice(m, notice) {
  if (!notice) return m;
  const max = m.buttons ? MSG_LIMITS.buttonText : MSG_LIMITS.text;
  return { ...m, text: cap(`${notice}\n\n${m.text}`, max), ...(m.storeText ? { storeText: cap(`${notice}\n\n${m.storeText}`, max) } : {}) };
}

/** Мөрийг мессежийн ТӨГСГӨЛД залгана; хязгаарт багтахгүй бол нэмэхгүй (үндсэн текстийг хэзээ ч таслахгүй) */
export function withSuffix(m, suffix) {
  if (!suffix) return m;
  const max = m.buttons ? MSG_LIMITS.buttonText : MSG_LIMITS.text;
  const add = (t) => (`${t}\n\n${suffix}`.length <= max ? `${t}\n\n${suffix}` : t);
  return { ...m, text: add(m.text), ...(m.storeText ? { storeText: add(m.storeText) } : {}) };
}

/** Дугаарласан жагсаалтын нэг хуудас: текстэд «N. нэр», товчинд дугаар (дугаар = бүх жагсаалт дахь байр) */
function numbered(state, intro, labels, pageSize, controls) {
  const pages = Math.max(1, Math.ceil(labels.length / pageSize));
  const page = Math.min(Math.max(0, Number(state.page) || 0), pages - 1);
  const from = page * pageSize;
  const shown = labels.slice(from, from + pageSize);
  const lines = shown.map((l, i) => `${from + i + 1}. ${l}`);
  const more = page < pages - 1;
  const qr = [...shown.map((_, i) => pick(state, from + i + 1)), ...(more ? [verb(state, 'm', 'Цааш')] : []), ...controls];
  return msg(`${intro}\n\n${lines.join('\n')}`, qr);
}

export function renderCategories(state, categories) {
  return numbered(state, 'Ямар төрлийн үйлчилгээнд цаг захиалах вэ? Дугаарыг нь дарна уу.', categories.map((c) => clean(c)), CAT_PAGE,
    [...(state.page > 0 ? [verb(state, 'b', 'Буцах')] : []), verb(state, 'x', 'Болих')]);
}

/** @param {{ name: string, duration?: number }[]} services  state.cat ангиллын үйлчилгээнүүд (state.options-той ижил дараалал) */
export function renderServices(state, services) {
  const labels = services.map((s) => { const d = durText(s.duration); return `${clean(s.name)}${d ? ` (${d})` : ''}`; });
  return numbered(state, `“${clean(state.cat)}” — аль үйлчилгээ вэ? Дугаарыг нь дарна уу.`, labels, PAGE_SIZE, [verb(state, 'b', 'Буцах'), verb(state, 'x', 'Болих')]);
}

export function renderConfirmService(state) {
  return msg(`“${clean(state.svc?.name)}” үйлчилгээнд цаг захиалах уу?`, [verb(state, 'y', 'Тийм'), verb(state, 'o', 'Өөр үйлчилгээ'), verb(state, 'x', 'Болих')]);
}

/** @param {string[]} dates  харуулах өдрүүд (≤ DAY_PAGE; state.options-той ижил) */
export function renderDays(state, dates, { canPickStaff = false, hasMore = false } = {}) {
  const shown = dates.slice(0, DAY_PAGE);
  const who = state.staff?.mode === 'one' && state.staff.name ? `\nМэргэжилтэн: ${clean(state.staff.name)}` : '';
  const head = `“${clean(state.svc?.name)}” — аль өдөр ирэх вэ?${who}`;
  const text = shown.length ? head : `${head}\n\nОйрын өдрүүдэд сул цаг алга.`;
  return msg(text, [
    ...shown.map((d, i) => pick(state, i + 1, dayLabel(d))),
    ...(hasMore ? [verb(state, 'm', 'Дараагийн өдрүүд')] : []),
    ...(canPickStaff ? [verb(state, 's', 'Мэргэжилтэн сонгох')] : []),
    verb(state, 'b', 'Буцах'),
  ]);
}

/** @param {{ name: string|null, title?: string|null }[]} staff  (≤ STAFF_MAX) @param {string} roleLower  «эмч», «гоо засалч», «мэргэжилтэн» */
export function renderStaff(state, staff, roleLower = 'мэргэжилтэн') {
  const labels = [`Сул цагтай аль ч ${roleLower}`, ...staff.slice(0, STAFF_MAX).map((d) => [clean(d.name, 40), clean(d.title, 30)].filter(Boolean).join(' — '))];
  return numbered({ ...state, page: 0 }, 'Мэргэжилтнээ сонгоно уу. Дугаарыг нь дарна уу.', labels, STAFF_MAX + 1, [verb(state, 'b', 'Буцах')]);
}

/** @param {{ label: string }[]} slots  энэ хуудасны цагууд (≤ TIME_PAGE; state.options-той ижил) */
export function renderTimes(state, slots, { hasMore = false } = {}) {
  const shown = slots.slice(0, TIME_PAGE);
  return msg(`${dateLong(state.date)} — аль цагт вэ?`, [
    ...shown.map((s, i) => pick(state, i + 1, String(s.label))),
    ...(hasMore ? [verb(state, 'm', 'Өөр цаг')] : []),
    verb(state, 'b', 'Буцах'),
  ]);
}

export function renderName(state) {
  return msg(`Захиалгад бичих овог нэрээ бичнэ үү.\n\nНэр, утсыг зөвхөн цаг бүртгэхэд ашиглана: ${PRIVACY_URL}`, [verb(state, 'b', 'Буцах'), verb(state, 'x', 'Болих')]);
}

/** Хураангуй + утас асуух. `storeText` — нэрийг «[нэр]» болгосон (хадгалагдах хувилбар). mode: prepay | request | auto_confirm */
export function renderSummary(state, { mode = 'prepay' } = {}) {
  const lines = (name) => [
    'Захиалгын мэдээлэл:',
    `• Үйлчилгээ: ${clean(state.svc?.name)}`,
    ...(state.slot?.doctorName ? [`• Мэргэжилтэн: ${clean(state.slot.doctorName, 40)}`] : []),
    `• Цаг: ${dateLong(state.date)} ${String(state.slot?.label ?? '')}`,
    `• Нэр: ${name}`,
    '',
    `Зөв бол 8 оронтой гар утасны дугаараа илгээнэ үү (доорх товчоор эсвэл бичиж). ${mode === 'prepay'
      ? 'Илгээмэгц цаг 15 минут хадгалагдаж, төлбөрийн холбоос ирнэ.'
      : mode === 'request' ? 'Илгээмэгц хүсэлт бүртгэгдэж, эмнэлэг баталгаажуулна.' : 'Илгээмэгц цаг захиалагдана.'}`,
  ].join('\n');
  return msg(lines(clean(state.name, 60)), [{ type: 'phone' }, verb(state, 't', 'Цаг солих'), verb(state, 'x', 'Болих')], { storeText: cap(lines(NAME_MASK)) });
}

const when = (info) => `${clean(info?.serviceName)}, ${dateLong(info?.date)} ${String(info?.label ?? '')}`.trim();
const payButtons = (ref, url) => [
  ...(url ? [{ type: 'web_url', title: 'QPay-ээр төлөх', url }] : []),
  { type: 'postback', title: 'Төлбөр шалгах', payload: `BK:pay:${ref}` },
];

/**
 * Захиалга үүссэн, төлбөр хүлээж байна — товчтой мессеж (QPay холбоос ЗӨВХӨН товчинд: текст, Firestore-д орохгүй).
 * @param {{ serviceName: string, date: string, label: string }} info @param {{ amount: number|null, holdUntil: Date|null, url: string|null }} pay
 * @param {{ ref: string, maskedPhone?: string, clinicPhone?: string }} ctx
 */
export function renderPayment(info, pay, { ref, maskedPhone = '', clinicPhone = '' }) {
  const until = hhmmUb(pay?.holdUntil);
  const text = [
    `Цаг түр хадгалагдлаа: ${when(info)}.`,
    `${pay?.amount !== null && pay?.amount !== undefined ? `Урьдчилгаа: ${money(pay.amount)}. ` : ''}${until ? `${until} хүртэл` : '15 минутын дотор'} төлнө үү — төлөхгүй бол цаг чөлөөлөгдөнө.`,
    ...(maskedPhone ? [`Утас: ${maskedPhone}`] : []),
    pay?.url ? 'Төлсний дараа «Төлбөр шалгах»-ыг дарна уу.' : `Төлбөрийн холбоос үүссэнгүй — эмнэлэгтэй холбогдоно уу: ${clinicPhone}`,
  ].join('\n');
  // Хадгалагдах хувилбарт далдалсан дугаар ч үлдэхгүй («Утас: [утас]») — утас хаана ч хадгалагдахгүй гэсэн амлалт
  const sent = cap(text, MSG_LIMITS.buttonText);
  return { text: sent, ...(maskedPhone ? { storeText: sent.split(maskedPhone).join(PHONE_MASK) } : {}), quickReplies: [], buttons: payButtons(ref, pay?.url ?? null) };
}

/** Урьдчилгаагүй горимын үр дүн: баталгаажсан / хүсэлт бүртгэгдсэн */
export function renderResult(info, status, { maskedPhone = '', clinicPhone = '' } = {}) {
  const phone = maskedPhone ? ` Утас: ${maskedPhone}.` : '';
  const text = status === 'pending_confirmation'
    ? `Хүсэлтийг хүлээн авлаа: ${when(info)}.${phone} Эмнэлгийн ажилтан баталгаажуулж тантай холбогдоно.`
    : `Таны цаг баталгаажлаа: ${when(info)}.${phone} Өөрчлөх, цуцлах бол эмнэлэгтэй холбогдоно уу: ${clinicPhone}.`;
  return msg(text, [HUMAN_QR], maskedPhone ? { storeText: cap(text).split(maskedPhone).join(PHONE_MASK) } : {});
}

/**
 * «Төлбөр шалгах»-ын хариу. @param {{ status: string, payment: null | { status: string, amount: number|null, holdUntil: Date|null, url: string|null } }} view
 * @returns {{ text: string, quickReplies: object[], buttons?: object[], done: boolean, handoff?: true, outcome: 'paid'|'pending'|'expired'|'refund' }}
 */
export function renderPayStatus(info, view, { ref, clinicPhone = '' }) {
  const ps = view?.payment?.status ?? (view?.status === 'confirmed' ? 'paid' : view?.status === 'cancelled' ? 'cancelled' : 'pending');
  // Захиалга цуцлагдсан боловч төлбөр төлөгдсөн / буцаан олгох төлөвт (эмнэлэг цуцалсан, эсвэл hold дууссаны дараа төлсөн)
  // — «баталгаажлаа» гэж ХЭЛЭХГҮЙ: ажилтан шийднэ
  if (ps === 'refund_required' || (view?.status === 'cancelled' && ps === 'paid')) {
    return { ...msg('Төлбөр хугацаа дууссаны дараа орсон байна. Эмнэлгийн ажилтан тантай холбогдоно.'), done: true, handoff: true, outcome: 'refund' };
  }
  if (ps === 'paid' || view?.status === 'confirmed') {
    return { ...msg(`Төлбөр төлөгдөж, таны цаг баталгаажлаа: ${when(info)}. Өөрчлөх, цуцлах бол эмнэлэгтэй холбогдоно уу: ${clinicPhone}.`, [HUMAN_QR]), done: true, outcome: 'paid' };
  }
  if (ps === 'expired' || ps === 'cancelled' || view?.status === 'cancelled') {
    return { ...msg(`Төлбөрийн хугацаа дууссан тул цаг чөлөөлөгдлөө. Хэрэв та төлсөн бол эмнэлэгтэй холбогдоно уу: ${clinicPhone}. Дахин захиалах бол «Цаг захиалах»-ыг дарна уу.`, [BOOK_QR, HUMAN_QR]), done: true, outcome: 'expired' };
  }
  const until = hhmmUb(view?.payment?.holdUntil);
  const text = `Төлбөр хараахан бүртгэгдээгүй байна: ${when(info)}. ${until ? `${until} хүртэл` : 'Хугацаандаа'} төлөөд «Төлбөр шалгах»-ыг дахин дарна уу.`;
  return { text: cap(text, MSG_LIMITS.buttonText), quickReplies: [], buttons: payButtons(ref, view?.payment?.url ?? null), done: false, outcome: 'pending' };
}

/** Тогтмол мэдэгдлүүд */
export const NOTICE = Object.freeze({
  stale: 'Доорх товчноос сонгоно уу.',
  expired: 'Өмнөх захиалгын алхмын хугацаа дууссан тул эхнээс нь эхэлье.',
  phoneRetry: 'Дугаарыг хүлээж авч чадсангүй. Монголын 8 оронтой гар утасны дугаараа дахин илгээнэ үү.',
  noSlotsDay: 'Энэ өдрийн сул цаг дууслаа. Өөр өдөр сонгоно уу.',
  noMoreDays: 'Үүнээс хойших өдрүүдэд онлайнаар захиалах боломжгүй. Доорх өдрүүдээс сонгоно уу.',
  nameRetry: 'Нэрээ үсгээр бичнэ үү (жишээ нь: Бат Болд). Асуух зүйл байвал «Ажилтантай ярих» гэж бичнэ үү.',
  // «сул цаг байна уу» гэх мэт асуултад урсгал эхлэхэд (agent.js softBooking) — асуултын хариу болж уншигдана
  available: 'Сул цагийг эндээс харж, шууд захиалах боломжтой.',
  // Буруу таарсан үеийн гарц (шүүлтүүр хэзээ ч бүрэн биш): шинээр эхэлсэн мессежийн төгсгөлд
  existingHelp: 'Авсан цагаа өөрчлөх, цуцлах бол «Ажилтантай ярих» гэж бичнэ үү.',
  // Идэвхтэй урсгалын алхмыг дахин харуулахад (AI хүн хэрэгтэй гэсэн асуултыг чимээгүй залгихгүй)
  askStaff: 'Өөр асуулт байвал «Ажилтантай ярих» гэж бичнэ үү.',
});

/** Урсгалыг хаадаг мэдэгдэл (төлөв арилна) */
export function renderEnd(kind, { link = '', clinicPhone = '' } = {}) {
  switch (kind) {
    case 'cancelled':
      return msg('Захиалгыг зогсоолоо. Дахин эхлэх бол «Цаг захиалах»-ыг дарна уу.', [BOOK_QR, HUMAN_QR]);
    case 'unknown':
      return msg(`Энэ захиалгын мэдээлэл олдсонгүй. Эмнэлэгтэй холбогдоно уу: ${clinicPhone}.`, [BOOK_QR, HUMAN_QR]);
    case 'wait':
      return msg('Төлбөрийг дөнгөж шалгалаа. Нэг минутын дараа «Төлбөр шалгах»-ыг дахин дарна уу.');
    default:
      return msg(`Чатаар цаг захиалах түр боломжгүй байна. Сайтаар захиална уу: ${link}`, [HUMAN_QR]);
  }
}

/**
 * UB Beauty-ийн алдааны код → үйлчлүүлэгчид хэлэх текст + дараагийн алхам. API-ийн `message`-ийг ХЭЗЭЭ Ч дамжуулахгүй
 * (давхардлын мессеж өөр хүний цагийг задална). `where`: 'post' (захиалга үүсгэх) | 'read' (жагсаалт, сул цаг) | 'check'.
 * next: 'time' | 'day' | 'staff' | 'cat' | 'phone' | 'name' | 'stay' (төлөв хэвээр, дараа дахин) | 'end' (урсгал дуусна)
 * @returns {{ text: string, next: string, alert?: true }}
 */
export function messageForError(code, { where = 'read', field = null, link = '', clinicPhone = '' } = {}) {
  const site = `Сайтаар захиална уу: ${link}`;
  switch (code) {
    case 'SLOT_TAKEN':
      return { text: 'Энэ цаг дөнгөж авагдлаа. Өөр цаг сонгоно уу.', next: 'time' };
    case 'SLOT_PAST':
    case 'OUTSIDE_HORIZON':
      return { text: 'Сонгосон цаг захиалах боломжгүй боллоо. Өөр өдөр сонгоно уу.', next: 'day' };
    case 'DOCTOR_UNAVAILABLE':
    case 'DOCTOR_REQUIRED':
      return { text: 'Сонгосон мэргэжилтэн энэ үйлчилгээнд цаг авахгүй байна. Дахин сонгоно уу.', next: 'staff' };
    case 'SERVICE_UNAVAILABLE':
      return { text: 'Энэ үйлчилгээг одоогоор онлайнаар захиалах боломжгүй байна. Өөр үйлчилгээ сонгоно уу.', next: 'cat' };
    case 'DUPLICATE_BOOKING':
      return { text: `Энэ дугаараар энэ үйлчилгээнд идэвхтэй цаг бүртгэлтэй байна. Дэлгэрэнгүйг эмнэлгээс лавлана уу: ${clinicPhone}.`, next: 'end' };
    case 'PHONE_LIMIT':
      return { text: `Энэ дугаарт идэвхтэй захиалга олон байна. Эмнэлэгтэй холбогдоно уу: ${clinicPhone}.`, next: 'end' };
    case 'VALIDATION':
      if (field === 'customer.phone') return { text: NOTICE.phoneRetry, next: 'phone' };
      if (field === 'customer.name') return { text: NOTICE.nameRetry, next: 'name' };
      return where === 'post' ? { text: `Захиалга амжилтгүй боллоо. ${site}`, next: 'end' } : { text: `Цагийн системтэй холбогдож чадсангүй. ${site}`, next: 'end' };
    case 'RATE_LIMITED':
      if (where === 'check') return { text: 'Төлбөрийг дөнгөж шалгалаа. Нэг минутын дараа «Төлбөр шалгах»-ыг дахин дарна уу.', next: 'stay' };
      return where === 'post' ? { text: `Одоогоор чатаар захиалах боломжгүй байна. ${site}`, next: 'end' } : { text: `Цагийн систем түр завгүй байна. Түр хүлээгээд дахин оролдоно уу, эсвэл ${site.toLowerCase()}`, next: 'stay' };
    case 'LOCAL_CAP':
      return { text: `Одоогоор чатаар захиалах боломжгүй байна. ${site}`, next: 'end' };
    case 'NETWORK':
    case 'INTERNAL':
    case 'MIGRATION_PENDING':
    case 'UNKNOWN':
      return where === 'post'
        ? { text: 'Холболтын алдаа гарлаа. Утасны дугаараа дахин илгээнэ үү — давхар захиалга үүсэхгүй.', next: 'phone' }
        : { text: `Цагийн системтэй холбогдож чадсангүй. Түр хүлээгээд дахин оролдоно уу, эсвэл ${site.toLowerCase()}`, next: 'stay' };
    case 'IDEMPOTENCY_MISMATCH':
      return { text: 'Холболтын алдаа гарлаа. Утасны дугаараа дахин илгээнэ үү.', next: 'phone' };
    case 'NOT_FOUND':
      return { text: `Энэ захиалгын мэдээлэл олдсонгүй. Эмнэлэгтэй холбогдоно уу: ${clinicPhone}.`, next: 'end' };
    // Суваг хаалттай, түлхүүр хүчингүй, QPay холбогдоогүй, тохируулаагүй — эзэмшигчид мэдэгдэх ёстой төлөв
    case 'PAYMENT_UNAVAILABLE':
    case 'CHANNEL_PAUSED':
    case 'CLINIC_UNAVAILABLE':
    case 'INVALID_KEY':
    case 'ORIGIN_NOT_ALLOWED':
    case 'NOT_CONFIGURED':
    default:
      return { text: `Чатаар цаг захиалах түр боломжгүй байна. ${site}`, next: 'end', alert: true };
  }
}
