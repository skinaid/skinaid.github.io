/**
 * «Онлайн үзлэг» — эмнэлгийн мэдээлэл, цагийн бичвэр, QPay алхмын хоёр мэдэгдэл (анхны утга — админы «Тохиргоо»-гоос өөрчилнө,
 * settings.js), Google Calendar-ийн тэмдэглэлийн гарчиг, тайлбар. Цэвэр функц, импортгүй. Урилгын захидал = invite-mail.js.
 *
 * Эзэмшигчийн 2026-12-26-нд баталсан төлөвлөгөөний төсөл. Эмнэлгийн агуулгатай мөр (яаралтай шинж тэмдэг) нь ТӨСӨЛ — эмнэлгийн эмч
 * хянаж батална. Урилга, захидалд өвчин, зовиурын мэдээлэл ХЭЗЭЭ Ч орохгүй (и-мэйл, календарьт үүрд үлддэг).
 */

/** Урилга, захидал ҮРГЭЛЖ энэ хаягаас явна (эзэмшигчийн шаардлага). Google-ийг холбоход өөр хаягийг хүлээн авахгүй. */
export const CONSULT_SENDER_EMAIL = 'sales.skinaid@gmail.com';
export const CONSULT_SENDER_NAME = 'SkinAid арьсны эмнэлэг';
/** content/site.mjs → site.phone.display-тэй ИЖИЛ (tools/test/consult-texts.test.mjs тулгана) */
export const CLINIC_PHONE = '7600-0505';
export const CLINIC_SITE = 'www.skinaid.mn';
export const CONSULT_TZ = 'Asia/Ulaanbaatar';
/** Онлайн үзлэгийн үргэлжлэх хугацаа (UB Beauty-ийн үйлчилгээний тохиргоо; туршилтын урилгад) */
export const CONSULT_MINUTES = 20;

/** QPay алхмын 2 мэдэгдэл — эзэмшигчийн сонгосон хувилбар (2026-12-26). Урилга, календарийн тайлбарт мөн орно. */
export const NOTICE_REFUND = 'Төлсөн төлбөрийг буцаан олгохгүй. Эмнэлгийн шалтгаанаар үзлэг хийгдээгүй тохиолдолд цагийг шилжүүлэх буюу төлбөрийг буцаана.';
export const NOTICE_RESCHEDULE = `Өдөр, цагаа шилжүүлэх бол үзлэгээс 1-ээс доошгүй өдрийн өмнө ${CLINIC_PHONE} дугаарт холбогдож мэдэгдэнэ үү.`;

const WEEKDAYS = ['Ням', 'Даваа', 'Мягмар', 'Лхагва', 'Пүрэв', 'Баасан', 'Бямба'];
const pad = (n) => String(n).padStart(2, '0');

/** Улаанбаатарын цагаар задална (Монгол Улс зуны цаггүй, UTC+8 — гэхдээ Intl-ээр тооцно: дүрэм өөрчлөгдвөл дагана) */
function ubParts(ms) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: CONSULT_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short',
  }).formatToParts(new Date(ms));
  const get = (type) => parts.find((p) => p.type === type)?.value ?? '';
  const weekday = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[get('weekday')];
  return { y: get('year'), m: get('month'), d: get('day'), hh: get('hour'), mm: get('minute'), weekday };
}

/**
 * Үзлэгийн цагийн бичвэрүүд.
 * @param {number} startMs @param {number} endMs
 * @returns {{ date: string, weekday: string, from: string, to: string, long: string, short: string }}
 *   long = «2027-01-12, Даваа 14:00–14:20», short = «01/12 14:00»
 */
export function whenLabels(startMs, endMs) {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) throw new TypeError('consult: буруу цаг');
  const a = ubParts(startMs);
  const b = ubParts(endMs);
  const date = `${a.y}-${a.m}-${a.d}`;
  const from = `${a.hh}:${a.mm}`;
  const to = `${b.hh}:${b.mm}`;
  return { date, weekday: WEEKDAYS[a.weekday] ?? '', from, to, long: `${date}, ${WEEKDAYS[a.weekday] ?? ''} ${from}–${to}`, short: `${pad(a.m)}/${pad(a.d)} ${from}` };
}

/** Нэг мөрийн утга: мөр таслах, удирдах тэмдэгтгүй, хязгаартай урттай (нэр — календарь, захидлын толгойд орно) */
export function oneLine(v, max = 120) {
  return String(v ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Календарийн тайлбарт орох утга: Google тайлбарыг HTML гэж уншдаг тул шошго үүсгэх `<`, `>`-ыг хасна */
const plainText = (v) => oneLine(String(v ?? '').replace(/[<>]/g, ' '), 500);
const plainName = (v) => plainText(v).slice(0, 120);

const TEST_MARK = 'ТУРШИЛТ';

/** Календарийн тэмдэглэлийн гарчиг */
export function inviteTitle({ test = false } = {}) {
  return `${test ? `${TEST_MARK} — ` : ''}SkinAid — Онлайн үзлэг`;
}

/**
 * Календарийн тэмдэглэлийн тайлбар: илгээх хаягийн календарьт, үзлэг нь өөрийнх нь Google Calendar-т орсон зочинд харагдана (захидлаар
 * очихгүй). Google өөрийн хэлбэрээр, энгийн бичвэрээр харуулдаг тул БОГИНО: цаг, хэн, хэрхэн орох, чагталсан хоёр нөхцөл, яаралтай үеийн
 * анхааруулга. Бүтэн заавар нь урилгын захидалд (invite-mail.js).
 * Мөр бүр нэг догол мөр — утсан дээр гараар таслаагүй мөр зөв эвхэгдэнэ.
 * @param {{ customerName: string, doctorName: string, startMs: number, endMs: number, test?: boolean, notices?: { refund: string, reschedule: string } }} v
 *   notices = үйлчлүүлэгчийн чагталсан бичвэр (өгөөгүй бол анхны утга)
 */
export function inviteDescription(v) {
  const w = whenLabels(v.startMs, v.endMs);
  return [
    ...(v.test ? [`ЭНЭ БОЛ ${TEST_MARK}ЫН УРИЛГА — жинхэнэ үзлэг биш. Урилга хэрхэн харагдахыг шалгах зорилготой.`, ''] : []),
    'SkinAid арьсны эмнэлгийн онлайн үзлэг',
    ...(plainName(v.customerName) ? [`Үйлчлүүлэгч: ${plainName(v.customerName)}`] : []),   // бүртгэлгүй орсон захиалгад нэр нь дутуу байж болно
    ...(plainName(v.doctorName) ? [`Эмч: ${plainName(v.doctorName)}`] : []),      // UB Beauty эмчийн нэрийг нуусан байж болно
    `Хугацаа: ${w.long} (Улаанбаатарын цагаар)`,
    '',
    'Товлосон цагаас 5 минутын өмнө «Google Meet-ээр нэгдэх» товчоор орно уу. Урилга ирсэн Google хаягаараа нэвтэрч орно уу.',
    `Дэлгэрэнгүй заавар нь ${CONSULT_SENDER_EMAIL} хаягаас очсон урилгын захидалд бий.`,
    '',
    // Google тайлбарыг HTML гэж уншдаг: бичвэрт шошго үүсгэх тэмдэгт орохгүй (settings.js мөн шалгадаг)
    `• ${plainText(v.notices?.reschedule) || NOTICE_RESCHEDULE}`,
    `• ${plainText(v.notices?.refund) || NOTICE_REFUND}`,
    '• Онлайн үзлэг нь яаралтай тусламж биш. Амьсгал давчдах, нүүр, уруул, хоолой хавагнах, өндөр халуурах зэрэг яаралтай үед 103 руу залгана уу.',
    '',
    `Утас: ${CLINIC_PHONE} · ${CLINIC_SITE}`,
  ].join('\n');
}
