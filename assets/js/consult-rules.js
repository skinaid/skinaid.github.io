/* ==========================================================================
   SKIN AID — consult-rules.js (ES module, ЦЭВЭР: DOM, сүлжээ, импортгүй)
   «Онлайн үзлэг»-ийн захиалгын НЭГ дүрэм: хөтөч (booking-consult.js) ба сервер (api/_lib/consult/) ижил файлыг ашиглана.
   Яагаад: захиалга UB Beauty-д ҮҮССЭНИЙ дараа манай серверт бүртгэгддэг. Хөтөч хүлээж авсан нэр, и-мэйлийг сервер
   татгалзвал үйлчлүүлэгчийн цаг эзлэгдсэн атлаа төлөх боломжгүй үлдэнэ — тиймээс дүрэм хоёр газарт бичигдэхгүй.
   Тест: tools/test/consult-rules.test.mjs
   ========================================================================== */

/** UB Beauty дахь «Онлайн үзлэг» үйлчилгээ (ub-catalog.js → UB_LINKS['exam-2']-той ижил — тест тулгана) */
export const CONSULT_SERVICE_ID = '5f509da3-4d3e-4c5d-adb5-9346156a5756';
export const isConsultService = (id) => typeof id === 'string' && id.toLowerCase() === CONSULT_SERVICE_ID;

/** Овог, нэр тус бүр (UB Beauty нийлүүлээд 100 тэмдэгт хүртэл авна) */
export const NAME_MAX = 48;
export const EMAIL_MAX = 254;

/** Энгийн, хатуу хэлбэр: латин нэр хэсэг + домэйн (хашилт, зай, тайлбар, IP хаяггүй) */
const EMAIL = /^[A-Za-z0-9](?:[A-Za-z0-9._%+-]{0,62}[A-Za-z0-9_%+-])?@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+(?:[A-Za-z]{2,24}|xn--[A-Za-z0-9-]{2,59})$/;

/** И-мэйл хаяг → жижиг үсгээр, зөв хэлбэртэй бол; үгүй бол '' */
export function cleanEmail(v) {
  if (typeof v !== 'string') return '';
  const s = v.trim().toLowerCase();
  return s.length <= EMAIL_MAX && EMAIL.test(s) && !s.includes('..') ? s : '';
}

const NAME = /^\p{L}[\p{L}\p{M} .'’-]*$/u;
/**
 * Овог эсвэл нэр → цэвэр хэлбэр; буруу бол ''. Үсэг (аль ч бичиг), зай, цэг, зураас, таслалт тэмдэг л: тоо, холбоос, HTML,
 * мөр таслах тэмдэггүй (нэр нь урилга, эмчийн шуудан руу ордог — тэрүүгээр холбоос, сурталчилгаа явуулж болохгүй).
 */
export function cleanName(v) {
  if (typeof v !== 'string') return '';
  const s = v.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (s.length > NAME_MAX || !NAME.test(s)) return '';
  if ((s.match(/\p{L}/gu) || []).length < 2) return '';     // «Б», «Б.» — ганц үсэг овог биш
  if (/\p{L}{2}\.\p{L}/u.test(s)) return '';               // «example.com» маягийн домэйн («Б.Болд» зөвшөөрнө)
  return s;
}

/** Гар утас → 8 орон (UB Beauty-ийн дүрэмтэй ижил: 976 угтварыг хасна); буруу бол '' */
export function cleanPhone(v) {
  let d = String(v ?? '').replace(/\D/g, '');
  if (d.length > 8 && d.startsWith('976')) d = d.slice(3);
  return /^[5-9]\d{7}$/.test(d) ? d : '';
}

/** Сонгож болох цаг уу: эхлэхээс доод тал нь `hours` цагийн өмнө (эмч бэлдэх хугацаа) */
export function enoughNotice(startIso, nowMs, hours) {
  const t = Date.parse(startIso);
  return Number.isFinite(t) && t - nowMs >= Math.max(0, Number(hours) || 0) * 3600000;
}

/* ---------- И-мэйлийн түгээмэл алдаа («gmail.con») — ЗӨВХӨН сануулга, хориглохгүй ---------- */
const COMMON = ['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com', 'live.com'];
/** Түгээмэл домэйнтой төстэй боловч ЖИНХЭНЭ домэйнууд — сануулахгүй */
const REAL = new Set(['ymail.com', 'mail.com', 'email.com', 'gmx.com', 'me.com', 'mac.com', 'msn.com', 'rocketmail.com']);

/** Хоёр мөрийн ялгаа ≤ 1 уу (нэг үсэг дутуу / илүү / өөр, эсвэл зэргэлдээ хоёр үсэг солигдсон) */
function nearlySame(a, b) {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  const x = a.slice(i);
  const y = b.slice(i);
  if (x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1)) return true;
  return x.length > 1 && x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2);
}

/** Буруу бичсэн байж болзошгүй хаягт санал болгох хаяг; саналгүй бол '' */
export function emailHint(v) {
  const s = String(v ?? '').trim().toLowerCase();
  const at = s.lastIndexOf('@');
  if (at < 1) return '';
  const domain = s.slice(at + 1);
  if (!domain || COMMON.includes(domain) || REAL.has(domain)) return '';
  const hit = COMMON.find((d) => nearlySame(domain, d))
    || COMMON.find((d) => domain === d.slice(0, d.indexOf('.')))                              // «bat@gmail»
    || COMMON.find((d) => nearlySame(domain.split('.')[0], d.split('.')[0]) && /\.(?:com|con|cm|co|om|cpm|vom)$/.test(domain));
  return hit ? cleanEmail(`${s.slice(0, at)}@${hit}`) : '';
}

/** Дэлгэц, лавлагаанд: «bat.bold@gmail.com» → «b•••@gmail.com» */
export function maskEmail(v) {
  const s = cleanEmail(v);
  return s ? `${s[0]}•••${s.slice(s.lastIndexOf('@'))}` : '';
}
