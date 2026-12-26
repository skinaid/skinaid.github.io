/**
 * «Онлайн үзлэг» — үйлчлүүлэгч, эмчид очих БИЧВЭР (цэвэр функц, I/O-гүй, импортгүй).
 *
 * Эзэмшигчийн 2026-12-26-нд баталсан төлөвлөгөөний төсөл: урилгын гарчиг, тайлбар, «Асуумж бөглөх» захидал, QPay алхмын
 * хоёр мэдэгдэл. Эмнэлгийн агуулгатай мөр (яаралтай шинж тэмдэг) нь ТӨСӨЛ — эмнэлгийн эмч хянаж батална.
 * Урилга, захидалд өвчин, зовиурын мэдээлэл ХЭЗЭЭ Ч орохгүй (и-мэйл, календарьт үүрд үлддэг).
 *
 * Урилгын тайлбар = энгийн текст (HTML биш): мөр бүр нэг догол мөр — утсан дээр гараар таслаагүй мөр зөв эвхэгдэнэ.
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

/** QPay алхмын 2 мэдэгдэл — эзэмшигчийн сонгосон хувилбар (2026-12-26). Урилгын тайлбарт мөн орно. */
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

/** Календарийн тайлбарт орох нэр: Google тайлбарыг HTML гэж уншдаг тул шошго үүсгэх `<`, `>`-ыг хасна (нэрэнд байх ёсгүй тэмдэгт) */
const plainName = (v) => oneLine(String(v ?? '').replace(/[<>]/g, ' '));

const TEST_MARK = 'ТУРШИЛТ';

/** Календарийн тэмдэглэлийн гарчиг */
export function inviteTitle({ test = false } = {}) {
  return `${test ? `${TEST_MARK} — ` : ''}SkinAid — Онлайн үзлэг`;
}

/**
 * Календарийн тэмдэглэлийн тайлбар (урилгын захидалд мөн гарна). Өвчний мэдээлэлгүй.
 * @param {{ customerName: string, doctorName: string, startMs: number, endMs: number, test?: boolean }} v
 */
export function inviteDescription(v) {
  const w = whenLabels(v.startMs, v.endMs);
  const lines = [
    ...(v.test ? [`ЭНЭ БОЛ ${TEST_MARK}ЫН УРИЛГА — жинхэнэ үзлэг биш. Урилга хэрхэн харагдахыг шалгах зорилготой.`, ''] : []),
    'SkinAid арьсны эмнэлгийн онлайн үзлэг',
    '',
    `Үйлчлүүлэгч: ${plainName(v.customerName)}`,
    `Эмч: ${plainName(v.doctorName)}`,
    `Хугацаа: ${w.long} (Улаанбаатарын цагаар)`,
    'Хэлбэр: Google Meet видео дуудлага',
    '',
    'ХЭРХЭН ОРОХ ВЭ',
    '1. Товлосон цагаас 5 минутын өмнө энэ урилгын «Google Meet-ээр нэгдэх» товчийг дарна.',
    '2. Урилга хүлээн авсан энэ (Google) хаягаараа нэвтэрсэн байвал хүлээлгүй шууд орно.',
    '3. Камер, микрофон нь ажилладаг утас эсвэл компьютер, тогтвортой интернэт, гэрэлтэй, нам гүм, ганцаараа байх өрөө бэлдээрэй.',
    '',
    'ҮЗЛЭГИЙН ӨМНӨ',
    'Танд тусад нь «Асуумж бөглөх» захидал илгээсэн. Тэр холбоосоор орж асуумжаа бөглөн, арьсныхаа тод зургийг оруулна уу. Эмч үзлэгээс өмнө танилцана.',
    '',
    'ЦАГ ӨӨРЧЛӨХ, ТӨЛБӨР',
    `• ${NOTICE_RESCHEDULE}`,
    `• ${NOTICE_REFUND}`,
    '',
    'АНХААРАХ ЗҮЙЛ',
    '• Онлайн үзлэг нь яаралтай тусламж биш. Амьсгал давчдах, нүүр, уруул, хоолой хавагнах, өндөр халуурах зэрэг яаралтай үед 103 руу залгана уу.',
    '• Эмч шаардлагатай гэж үзвэл эмнэлэгт биечлэн үзүүлэхийг зөвлөж болно.',
    '• Үзлэгийн дуу, дүрсийг хоёр тал зөвшөөрөлгүйгээр бичихгүй.',
    '',
    `SkinAid арьсны эмнэлэг · Утас: ${CLINIC_PHONE} · ${CLINIC_SITE}`,
  ];
  return lines.join('\n');
}

const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

/**
 * «Асуумж бөглөх» захидал (зөвхөн үйлчлүүлэгчид). `link` = https холбоос (дуудагч шалгана). Өвчний мэдээлэлгүй.
 * @param {{ firstName: string, doctorName: string, startMs: number, endMs: number, link: string, test?: boolean }} v
 * @returns {{ subject: string, text: string, html: string }}
 */
export function formMail(v) {
  const w = whenLabels(v.startMs, v.endMs);
  const name = oneLine(v.firstName, 60);
  const doctor = oneLine(v.doctorName, 80);
  const link = String(v.link);
  if (!/^https:\/\/[^\s<>"']+$/.test(link)) throw new TypeError('consult: буруу холбоос');
  const testLine = v.test ? `ЭНЭ БОЛ ${TEST_MARK}ЫН ЗАХИДАЛ — асуумжийн хуудас хараахан бэлэн болоогүй тул товч сайтын нүүр хуудсыг нээнэ.` : '';
  const subject = `${v.test ? `${TEST_MARK}: ` : ''}SkinAid: Онлайн үзлэгийн асуумжаа бөглөнө үү (${w.short})`;
  const hello = `Сайн байна уу${name ? `, ${name}` : ''}?`;
  const p1 = `Таны онлайн үзлэгийн төлбөр баталгаажлаа. Үзлэг: ${w.long}, эмч ${doctor}.`;
  const p2 = 'Google Meet-ийн урилгыг танд тусад нь илгээсэн.';
  const p3 = 'Үзлэгээс өмнө доорх холбоосоор орж асуумжаа бөглөн, арьсныхаа зургийг оруулна уу (5–10 минут):';
  const p4 = 'Энэ холбоос зөвхөн танд зориулагдсан — бусдад бүү дамжуулаарай.';
  const p5 = `Асуух зүйл байвал ${CLINIC_PHONE}.`;
  const text = [...(testLine ? [testLine, ''] : []), hello, '', p1, p2, '', p3, link, '', p4, p5, '', CONSULT_SENDER_NAME].join('\n');
  const para = (s) => `<p style="margin:0 0 14px">${escHtml(s)}</p>`;
  const html = [
    '<!DOCTYPE html><html lang="mn"><body style="margin:0;padding:24px;background:#f7f3fb;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#1e1726">',
    '<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;padding:28px">',
    testLine ? `<p style="margin:0 0 14px;padding:10px 12px;background:#f3e9d6;border-radius:8px;font-weight:bold">${escHtml(testLine)}</p>` : '',
    para(hello), para(p1), para(p2), para(p3),
    `<p style="margin:0 0 20px"><a href="${escHtml(link)}" style="display:inline-block;background:#654186;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px">Асуумж бөглөх</a></p>`,
    para(p4), para(p5),
    `<p style="margin:18px 0 0;color:#6e6679">${escHtml(CONSULT_SENDER_NAME)} · ${escHtml(CLINIC_SITE)}</p>`,
    '</div></body></html>',
  ].join('');
  return { subject, text, html };
}
