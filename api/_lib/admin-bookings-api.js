/**
 * Admin «Захиалга» — онлайн (UB Beauty) захиалгын АМЬД төлөв: POST https://www.skinaid.mn/api/admin-bookings
 * (admin/m-bookings.js дуудна). api/admin-bookings.js жинхэнэ deps-ээр холбоно; тест хуурамч deps тарина.
 *
 * Юу хийдэг: admin-ий хөтөч Firestore-оос (`bookings/ub_<дугаар>`, нэр-утасгүй хуулбар) уншсан дугааруудаа илгээнэ →
 * дугаар бүрийг UB Beauty-ээс нууц түлхүүрээр УНШИЖ (ub-booking-reader.js) төлөв, төлбөр, цаг, нэр, утсыг буцаана.
 * Юу ч хадгалахгүй, юу ч бичихгүй, Firestore-д хүрэхгүй, Messenger AI-ийн runtime-ыг ашиглахгүй.
 *
 * Хамгаалалт (дарааллаар — api/_lib/admin-api.js-тэй ижил): Origin = https://www.skinaid.mn → Content-Type JSON →
 * Firebase ID token (admin-auth.js: гарын үсэг, aud/iss/exp, email_verified, allowlist = firestore.rules) → body ≤ 4 KB →
 * `ids`: 1–25 UUID, эсвэл `day`: YYYY-MM-DD / `month`: YYYY-MM (ирцийн ТОО — нэр, утасгүй). Token, дугаар, нэр, утсыг ХЭЗЭЭ Ч логлохгүй (тогтмол код л). Хариу `Cache-Control: no-store`.
 */
import { AuthError, createTokenVerifier } from './admin-auth.js';

/** admin-api.js → ADMIN_ORIGIN-тэй ИЖИЛ (tools/test/admin-bookings-api.test.mjs тулгана) */
export const ADMIN_BOOKINGS_ORIGIN = 'https://www.skinaid.mn';
export const ADMIN_BOOKINGS_MAX_BODY = 4096;
/** Нэг хүсэлтэд уншуулах дугаарын дээд тоо (UB Beauty: унших 1 200/мин/түлхүүр — Messenger-ийн чат захиалгатай хуваалцана) */
export const ADMIN_BOOKINGS_MAX_IDS = 25;
/** UB Beauty руу зэрэг явах уншилт */
export const ADMIN_BOOKINGS_CONCURRENCY = 5;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Эрхийн алдаа (401 биш 403): нэвтэрсэн ч admin биш */
const FORBIDDEN = new Set(['not_admin', 'email_not_verified', 'bad_provider']);

const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
});
const fail = (status, error) => json({ ok: false, error }, status);

/** `ids` → давхардалгүй, жижиг үсгээр бичсэн UUID-ууд; хэлбэр буруу бол null */
export function cleanIds(v) {
  if (!Array.isArray(v) || v.length < 1 || v.length > ADMIN_BOOKINGS_MAX_IDS) return null;
  const out = new Set();
  for (const x of v) {
    const id = typeof x === 'string' ? x.toLowerCase() : '';
    if (!UUID_RE.test(id)) return null;
    out.add(id);
  }
  return [...out];
}

/** `day` → бодит огноо (YYYY-MM-DD) эсэх */
export function cleanDay(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : null;
}

/**
 * @param {{ reader: { configured(): boolean, read(id: string): Promise<Record<string, any>>, readDay?(day: string): Promise<Record<string, any>>, readMonth?(month: string): Promise<Record<string, any>> },
 *   verifyIdToken?: (t: unknown) => Promise<{ email: string, uid: string }>, log?: (m: string) => void, origin?: string }} deps
 */
export function createAdminBookingsHandler(deps) {
  const reader = deps.reader;
  const verify = deps.verifyIdToken ?? createTokenVerifier();
  const log = deps.log ?? ((m) => console.warn(m));
  const origin = deps.origin ?? ADMIN_BOOKINGS_ORIGIN;

  /** @param {Request} request */
  return async function POST(request) {
    if ((request.headers.get('origin') ?? '') !== origin) return fail(403, 'origin');
    if (!/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) return fail(415, 'content_type');
    const m = /^Bearer ([A-Za-z0-9._-]+)$/.exec(request.headers.get('authorization') ?? '');
    try {
      await verify(m ? m[1] : '');
    } catch (e) {
      const code = e instanceof AuthError ? e.code : 'auth_error';
      if (code === 'certs_unavailable') return fail(503, 'auth_unavailable');
      log(`[bookings] admin: нэвтрэлт татгалзсан (${code})`);
      return FORBIDDEN.has(code) ? fail(403, 'forbidden') : fail(401, 'unauthorized');
    }
    if (Number(request.headers.get('content-length') ?? '0') > ADMIN_BOOKINGS_MAX_BODY) return fail(413, 'too_large');
    let raw;
    try {
      raw = await request.text();
    } catch {
      return fail(400, 'bad_json');
    }
    if (raw.length > ADMIN_BOOKINGS_MAX_BODY) return fail(413, 'too_large');
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return fail(400, 'bad_json');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(400, 'bad_json');
    if (body.day !== undefined || body.month !== undefined) {
      const kind = body.day !== undefined ? 'day' : 'month';
      const value = kind === 'day' ? cleanDay(body.day) : cleanDay(`${body.month}-01`)?.slice(0, 7);
      if (!value) return fail(400, `bad_${kind}`);
      if (!reader.configured()) return fail(503, 'not_configured');
      let stats;
      try {
        stats = await (kind === 'day' ? reader.readDay(value) : reader.readMonth(value));
      } catch {
        stats = { error: 'ub' };
      }
      return json({ ok: true, [kind]: value, stats });
    }
    const ids = cleanIds(body.ids);
    if (!ids) return fail(400, 'bad_ids');
    if (!reader.configured()) return fail(503, 'not_configured');

    /** @type {Record<string, Record<string, any>>} */
    const bookings = {};
    let next = 0;
    const worker = async () => {
      while (next < ids.length) {
        const id = ids[next++];
        try {
          bookings[id] = await reader.read(id);
        } catch {
          // reader.read алдаа шиддэггүй; шидвэл ч шалтгааныг (үйлчлүүлэгчийн мэдээлэл агуулж болно) гаргахгүй
          bookings[id] = { error: 'ub' };
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(ADMIN_BOOKINGS_CONCURRENCY, ids.length) }, worker));
    return json({ ok: true, bookings });
  };
}
