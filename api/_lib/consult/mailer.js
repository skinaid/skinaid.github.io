/**
 * «Онлайн үзлэг» — илгээх хаягаас ЗАХИДАЛ илгээх (Gmail API `users.messages.send`, зөвшөөрөл = зөвхөн илгээх: уншихгүй).
 *
 * Захидлыг энд RFC 5322 / MIME хэлбэрээр угсарна: UTF-8 гарчиг (RFC 2047), энгийн текст + HTML (multipart/alternative), бичвэр дотор
 * харагдах зураг (multipart/related, `cid:` — гаднаас татагдахгүй тул «зураг харуулах уу» гэж асуухгүй), бие base64. Хүлээн авагчийн
 * хаягийг ХАТУУ шалгана (cleanEmail) — толгойд мөр таслах тэмдэгт орж өөр хүлээн авагч, толгой нэмэх (header injection) боломжгүй. Нэг
 * захидал = нэг хүлээн авагч. Юу ч логлохгүй, юу ч хадгалахгүй.
 *
 * Хязгаар: энэ зөвшөөрлөөр захидал буцсан (хаяг буруу) эсэхийг систем МЭДЭХГҮЙ — буцсан мэдэгдэл илгээх хаягийн шуудан руу очно.
 */
import { randomBytes } from 'node:crypto';
import { cleanEmail } from '../../../assets/js/consult-rules.js';
import { bearerJson, GoogleError, googleFetch, withToken } from './google-http.js';
import { oneLine } from './texts.js';

export const GMAIL_SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
/** Хаягийн дүрэм нэг газарт (сайтын маягт ч ижлийг ашиглана): assets/js/consult-rules.js */
export { cleanEmail };

/**
 * RFC 2047 «encoded-word»: ASCII биш толгойн утга. Тэмдэгтийн дундуур таслахгүй; үг бүр ≤ 39 байт → толгойн нэртэйгээ
 * («Subject: » г.м.) мөр нь 76 тэмдэгтээс хэтрэхгүй.
 */
export function encodeHeader(value) {
  const s = oneLine(value, 400);
  // ASCII ч гэсэн «=?» агуулсан бол кодчилно: эс бөгөөс хүлээн авагчийн програм түүнийг encoded-word гэж тайлж, бичсэнээс ӨӨР
  // текст харуулна (гарчиг / нэрийг хуурах)
  if (/^[\x20-\x7e]*$/.test(s) && !s.includes('=?')) return s;
  const words = [];
  let chunk = '';
  for (const ch of s) {
    if (Buffer.byteLength(chunk + ch, 'utf8') > 39) {
      words.push(chunk);
      chunk = '';
    }
    chunk += ch;
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w, 'utf8').toString('base64')}?=`).join('\r\n ');
}

/** «Хэнээс» мөрийн харагдах нэр: ASCII бол хашилтад (таслал, цэг зэрэг тусгай тэмдэгт аюулгүй), бусад нь encoded-word */
const displayName = (name) => {
  const s = oneLine(name, 120);
  if (!/^[\x20-\x7e]*$/.test(s)) return encodeHeader(s);
  // Хашилт, налуу зураасыг ЭХЭЛЖ хасна: хассаны дараа «=?» үүсч болно (`="?UTF-8?…`) — тэгвэл кодчилно
  const plain = s.replace(/["\\]/g, '');
  return plain.includes('=?') ? encodeHeader(plain) : `"${plain}"`;
};

/** RFC 5322 §3.3-ын огноо, UTC: «Sat, 26 Dec 2026 02:10:00 +0000» */
export function mailDate(ms) {
  const d = new Date(Number.isFinite(ms) ? ms : NaN);
  if (Number.isNaN(d.getTime())) throw new TypeError('consult: буруу огноо');
  return d.toUTCString().replace('GMT', '+0000');
}

const wrap76 = (b64) => b64.replace(/.{76}/g, '$&\r\n').replace(/\r\n$/, '');
const part = (boundary, type, body) => [
  `--${boundary}`, `Content-Type: ${type}; charset=UTF-8`, 'Content-Transfer-Encoding: base64', '', wrap76(Buffer.from(body, 'utf8').toString('base64')),
].join('\r\n');
const picture = (boundary, i) => {
  if (!/^image\/(?:png|jpeg)$/.test(i.type) || !/^[\w.@-]{1,60}$/.test(i.cid) || !/^[\w.-]{1,40}$/.test(i.name) || !/^[A-Za-z0-9+/]+=*$/.test(i.base64)) throw new TypeError('consult: буруу зураг');
  return [
    `--${boundary}`, `Content-Type: ${i.type}; name="${i.name}"`, 'Content-Transfer-Encoding: base64', `Content-ID: <${i.cid}>`,
    `Content-Disposition: inline; filename="${i.name}"`, '', wrap76(i.base64),
  ].join('\r\n');
};

/**
 * @param {{ fromName: string, fromEmail: string, to: string, subject: string, text: string, html: string, boundary?: string,
 *   images?: { cid: string, type: string, name: string, base64: string }[], dateMs?: number }} m
 * @returns {string} RFC 5322 захидал (CRLF)
 */
export function buildMime(m) {
  const to = cleanEmail(m.to);
  const from = cleanEmail(m.fromEmail);
  if (!to || !from) throw new TypeError('consult: буруу и-мэйл хаяг');
  if (typeof m.text !== 'string' || !m.text || typeof m.html !== 'string' || !m.html) throw new TypeError('consult: хоосон захидал');
  const boundary = m.boundary ?? `skinaid_${randomBytes(12).toString('hex')}`;
  const images = m.images ?? [];
  // Гадна, дотно заагийн аль нь ч нөгөөгийнхөө ЭХЛЭЛ биш байх ёстой: уншигч мөрийг эхнээс нь л тулгадаг (RFC 2046 §5.1.1)
  const inner = images.length ? `alt_${boundary}` : boundary;
  // Параметрийн өмнө эвхэнэ: санамсаргүй заагтай мөр 78 тэмдэгтээс хэтрэхгүй (RFC 5322 §2.1.1)
  const alternative = [
    `Content-Type: multipart/alternative;\r\n boundary="${inner}"`, '', part(inner, 'text/plain', m.text), part(inner, 'text/html', m.html), `--${inner}--`, '',
  ];
  return [
    // RFC 5322 §3.6: огноо (Date) заавал байх толгой — байхгүй захидлыг зарим шүүлтүүр сэжигтэй гэж үздэг
    `Date: ${mailDate(m.dateMs ?? Date.now())}`,
    // Нэрийн дараа мөр эвхэнэ: encoded-word агуулсан мөр 76 тэмдэгтээс хэтрэхгүй (RFC 2047 §2)
    `From: ${displayName(m.fromName)}\r\n <${from}>`,
    `To: <${to}>`,
    `Subject: ${encodeHeader(m.subject)}`,
    'MIME-Version: 1.0',
    ...(images.length ? [
      `Content-Type: multipart/related; type="multipart/alternative";\r\n boundary="${boundary}"`, '', `--${boundary}`, ...alternative,
      ...images.map((i) => picture(boundary, i)), `--${boundary}--`, '',
    ] : alternative),
  ].join('\r\n');
}

/**
 * @param {{ getAccessToken: (opts?: { fresh?: boolean }) => Promise<string>, fetchImpl?: typeof fetch, fromName: string,
 *   fromEmail: string, now?: () => number }} deps
 */
export function createMailer(deps) {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? (() => Date.now());
  return {
    /**
     * @param {{ to: string, subject: string, text: string, html: string, images?: object[] }} m
     * @returns {Promise<{ id: string }>} Gmail-ийн захидлын id
     */
    async send(m) {
      const mime = buildMime({ to: m.to, subject: m.subject, text: m.text, html: m.html, images: m.images, fromName: deps.fromName, fromEmail: deps.fromEmail, dateMs: now() });
      const raw = Buffer.from(mime, 'utf8').toString('base64url');
      const { json } = await withToken(deps.getAccessToken, (token) => googleFetch(fetchImpl, GMAIL_SEND_URL, { method: 'POST', ...bearerJson(token, { raw }) }));
      if (!json || typeof json.id !== 'string' || !json.id) throw new GoogleError('bad_response');
      return { id: json.id };
    },
  };
}
