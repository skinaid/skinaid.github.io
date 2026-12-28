/**
 * Сайтын захиалгын маягт (assets/js/booking-consult.js) — POST https://www.skinaid.mn/api/consult. НЭВТРЭЛТГҮЙ, тиймээс хамгаалалт:
 *   Origin = https://www.skinaid.mn → Content-Type JSON → бие ≤ 4 KB → JSON → үйлдэл. Сан, UB Beauty руу хандахаас ӨМНӨ түлхүүр
 *   (tokens.js) гарын үсгээр шалгагдана — түлхүүргүй хүн серверээр нэг ч гадны хүсэлт хийлгэж чадахгүй.
 *
 * Үйлдлүүд — хариу бүр `Cache-Control: no-store`; алдаа = `{ ok:false, error:<код> }`:
 *   · config    { key } — маягтад хэрэгтэй тохиргоо: мэдэгдлийн 2 бичвэр ба хувилбар, хэдэн цагийн өмнө захиалах.
 *   · start     { key, id, phone, lastName, firstName, email, rev, agree } — UB Beauty-д дөнгөж үүссэн захиалгыг ТӨЛӨХИЙН ӨМНӨ бүртгэнэ.
 *                 Сервер захиалгыг UB Beauty-ээс өөрөө уншиж тулгана (байгаа, онлайн үзлэг, утас таарсан, цуцлагдаагүй). Хариу:
 *                 тухайн захиалгын түлхүүр `token`. Утас зөвхөн тулгахад — ХАДГАЛАХГҮЙ.
 *   · status    { id, token } — одоогийн байдал. Төлбөр баталгаажсан байвал урилга ЭНД илгээгдэнэ (хөтөч хаагдсан бол 5 минутын
 *                 шалгагч — sweep.js — ижил ажлыг хийнэ). Баталгаажсан бол асуумжийн хувийн холбоосыг мөн өгнө (`formUrl`).
 *   · fix-email { id, token, email } — үйлчлүүлэгч и-мэйлээ засна (үзлэг эхлэхээс өмнө, хязгаартай тоогоор).
 * Хариунд и-мэйл далдлагдсан; утас, овог нэр, алдааны дэлгэрэнгүй байхгүй. Лог = тогтмол мессеж + код.
 *
 * Горим (settings.js): «Туршилт» — зөвхөн туршилтын холбоостой зочинд (`key`). Бүх зочинд нээх (`on`) шат ирэхэд `start`-д IP бүрийн
 * хязгаар нэмнэ: одоо түлхүүргүй хүсэлт энд хүрэхгүй.
 */
import { cleanEmail, cleanName, cleanPhone } from '../../../assets/js/consult-rules.js';
import { publicView } from './flow.js';
import { noticeRev } from './settings.js';
import { CONSULT_MINUTES } from './texts.js';
import { customerToken, formUrl, readCustomerToken, testKeyOk } from './tokens.js';
import { isBookingId } from './ub-consult.js';

export const CONSULT_ORIGIN = 'https://www.skinaid.mn';
export const CONSULT_MAX_BODY = 4096;

const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
});
const fail = (status, error) => json({ ok: false, error }, status);
/** Гүйцэтгэгчийн (runner.js) татгалзал → HTTP төлөв */
const STATUS = { reload: 409, busy: 503, not_found: 404, not_consult: 409, gone: 409, closed: 409, too_many: 429 };
const refuse = (error) => fail(STATUS[error] ?? 400, error);

/**
 * @param {{ store: { settings(): Promise<any> }, runner: any, tokenKey: string, ready: () => boolean, formsReady?: () => boolean,
 *   now?: () => number, log?: (m: string) => void, origin?: string }} deps
 *   ready = сервер төлбөрийг шалгах, бүртгэх боломжтой юу (UB Beauty-ийн түлхүүр, сангийн эрх, CONSULT_TOKEN_KEY)
 *   formsReady = асуумж, зураг хүлээж авах боломжтой юу (зургийн сан холбогдсон): үгүй бол асуумжийн тухай юу ч гарахгүй
 */
export function createConsultPublicHandler(deps) {
  const { store, runner, tokenKey } = deps;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((m) => console.warn(m));
  const origin = deps.origin ?? CONSULT_ORIGIN;

  /** Маягт энэ зочинд нээлттэй юу; үгүй бол null */
  async function open(key) {
    if (!deps.ready() || !testKeyOk(tokenKey, key)) return null;
    const settings = await store.settings();
    return settings.mode === 'test' ? settings : null;
  }

  async function config(body) {
    const s = await open(body.key);
    if (!s) return fail(403, 'closed');
    return json({ ok: true, minutes: CONSULT_MINUTES, minNoticeH: s.minNoticeH, notices: s.notices, rev: noticeRev(s.notices), forms: deps.formsReady?.() === true });
  }

  async function start(body) {
    if (!(await open(body.key))) return fail(403, 'closed');
    const phone = cleanPhone(body.phone);
    if (!isBookingId(body.id) || !phone || body.agree !== true || typeof body.rev !== 'string') return fail(400, 'bad_request');
    const lastName = cleanName(body.lastName);
    const firstName = cleanName(body.firstName);
    if (!lastName || !firstName) return fail(400, 'bad_name');
    const email = cleanEmail(body.email);
    if (!email) return fail(400, 'bad_email');
    const r = await runner.start({ id: body.id, phone, lastName, firstName, email, rev: body.rev, test: true });
    return r.error ? refuse(r.error) : json({ ok: true, token: customerToken(tokenKey, body.id, r.token) });
  }

  /** Захиалгын түлхүүр зөв бол түүний хувилбар, үгүй бол 0 */
  const allowed = (body) => (tokenKey && isBookingId(body.id) ? readCustomerToken(tokenKey, body.id, body.token) : 0);
  function visit(r) {
    const v = publicView(r.c, r.settings, now());
    return json({ ok: true, visit: { ...v, formUrl: v.form === 'open' ? formUrl(tokenKey, r.c.id, r.c.form.ver) : '' } });
  }

  async function status(body, startedAt) {
    const ver = allowed(body);
    if (!ver) return fail(403, 'bad_token');
    const r = await runner.advance(body.id, { startedAt, ver });
    return r ? visit(r) : refuse('not_found');
  }

  async function fixEmail(body, startedAt) {
    const ver = allowed(body);
    if (!ver) return fail(403, 'bad_token');
    const email = cleanEmail(body.email);
    if (!email) return fail(400, 'bad_email');
    const r = await runner.fixEmail(body.id, email, { startedAt, ver });
    return r.error ? refuse(r.error) : visit(r);
  }

  return async function POST(request) {
    const startedAt = now();
    if ((request.headers.get('origin') ?? '') !== origin) return fail(403, 'origin');
    if (!/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) return fail(415, 'content_type');
    if (Number(request.headers.get('content-length') ?? '0') > CONSULT_MAX_BODY) return fail(413, 'too_large');
    let raw;
    try {
      raw = await request.text();
    } catch {
      return fail(400, 'bad_json');
    }
    if (Buffer.byteLength(raw, 'utf8') > CONSULT_MAX_BODY) return fail(413, 'too_large');
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return fail(400, 'bad_json');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(400, 'bad_json');
    try {
      switch (body.action) {
        case 'config':
          return await config(body);
        case 'start':
          return await start(body);
        case 'status':
          return await status(body, startedAt);
        case 'fix-email':
          return await fixEmail(body, startedAt);
        default:
          return fail(400, 'bad_request');
      }
    } catch (e) {
      const kind = e && e.name === 'FirestoreError' ? `firestore_${e.status || e.httpStatus}` : String((e && e.name) || 'Error').replace(/[^\w]/g, '').slice(0, 40);
      log(`[consult] сайт: хүсэлт амжилтгүй (${kind})`);
      return fail(500, 'server_error');
    }
  };
}
