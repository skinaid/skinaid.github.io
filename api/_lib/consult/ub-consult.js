/**
 * «Онлайн үзлэг» — UB Beauty-ийн захиалгыг УНШИГЧ (төлбөр төлөгдсөн эсэх, цаг, эмч). Урилга илгээх шийдвэрийг хөтчийн хэлснээр БИШ,
 * энэ уншилтаар гаргана.
 *
 * Хил хязгаар (tools/test/messenger-architecture.test.mjs):
 *   · ЗӨВХӨН GET: `/bookings/{id}` ба `/doctors?service_id=`. Захиалга үүсгэхгүй, өөрчлөхгүй, төлбөр шалгуулахгүй.
 *     (UB Beauty 15 минутын хугацаа дууссаны дараах уншилт дээр QPay-ээс өөрөө нэг удаа лавлаж баталгаажуулна эсвэл цуцална.)
 *   · Юу ч логлохгүй, хадгалахгүй. Утасны дугаарыг дуудагч зөвхөн тулгах / админд харуулахад хэрэглэнэ — манай санд БИЧИГДЭХГҮЙ.
 *   · Түлхүүр зөвхөн `X-Api-Key` толгойд (`UBBEAUTY_SECRET_KEY` — ub-catalog-sync.js ubSyncConfig).
 *   · Хариунаас ЗӨВШӨӨРСӨН талбарыг л авна; алдааны мессежийг хэзээ ч авахгүй (тогтмол код).
 */
import { ubSyncConfig } from '../ub-catalog-sync.js';

export const UB_TIMEOUT_MS = 5_000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isBookingId = (v) => typeof v === 'string' && UUID_RE.test(v);
const STATUS = new Set(['confirmed', 'pending_confirmation', 'pending_payment', 'cancelled']);
const PAY = new Set(['pending', 'paid', 'expired', 'cancelled', 'refund_required', 'refunded']);
const ERROR_BY_CODE = { INVALID_KEY: 'key', CHANNEL_PAUSED: 'paused', CLINIC_UNAVAILABLE: 'paused', RATE_LIMITED: 'rate', MIGRATION_PENDING: 'ub' };

const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const line = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const uuid = (v) => { const s = typeof v === 'string' ? v.toLowerCase() : ''; return UUID_RE.test(s) ? s : ''; };

/**
 * @typedef {{ found: true, status: string, pay: string, startMs: number, endMs: number, serviceId: string, doctorId: string,
 *   doctorName: string, name: string, phone: string }} UbBooking
 */

/** UB Beauty-ийн `booking` → зөвшөөрсөн талбар; хэлбэр таарахгүй бол null. @returns {UbBooking|null} */
function view(b, id) {
  const o = obj(b);
  if (!o || uuid(o.id) !== id || !STATUS.has(o.status)) return null;
  const startMs = Date.parse(String(o.start ?? ''));
  const endMs = Date.parse(String(o.end ?? ''));
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return null;
  const pay = obj(o.payment);
  const guest = obj(o.customer);
  return {
    found: true,
    status: o.status,
    pay: pay && PAY.has(pay.status) ? pay.status : '',
    startMs,
    endMs,
    serviceId: uuid(obj(o.service)?.id),
    doctorId: uuid(obj(o.doctor)?.id),
    doctorName: line(obj(o.doctor)?.name, 80),
    name: line(guest?.name, 100),
    phone: line(guest?.phone, 20).replace(/\D/g, ''),
  };
}

/** @param {{ env?: Record<string, string|undefined>, fetchImpl?: typeof fetch, timeoutMs?: number }} [deps] */
export function createUbConsult(deps = {}) {
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const timeoutMs = deps.timeoutMs ?? UB_TIMEOUT_MS;

  /** @returns {Promise<{ status: number, json: any } | { error: string }>} */
  async function get(path) {
    const cfg = ubSyncConfig(env);
    if (!cfg.key) return { error: 'key' };
    let res;
    try {
      res = await fetchImpl(`${cfg.apiBase}${path}`, {
        method: 'GET', headers: { 'X-Api-Key': cfg.key, Accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      return { error: 'network' };
    }
    let json = null;
    try {
      json = await res.json();
    } catch {
      json = null;
    }
    if (res.ok || res.status === 404) return { status: res.status, json };
    const code = obj(obj(json)?.error)?.code;
    return { error: (typeof code === 'string' && Object.hasOwn(ERROR_BY_CODE, code) && ERROR_BY_CODE[code]) || 'ub' };
  }

  return {
    /** Нууц түлхүүр Vercel-д тохируулагдсан эсэх */
    configured: () => Boolean(ubSyncConfig(env).key),

    /**
     * Нэг захиалга. Алдаа шидэхгүй: олдсон → UbBooking; UB Beauty «ийм захиалга алга» гэж ТОДОРХОЙ хэлсэн → `{ found: false }`;
     * уншиж чадаагүй / ойлгомжгүй хариу → `{ error }` (`network` | `key` | `paused` | `rate` | `ub`).
     * @param {string} id жижиг үсгээр бичсэн UUID
     * @returns {Promise<UbBooking | { found: false } | { error: string }>}
     */
    async read(id) {
      if (!isBookingId(id)) return { found: false };
      const r = await get(`/bookings/${id}`);
      if (r.error) return { error: r.error };
      // 404-ийг зөвхөн UB Beauty-ийн өөрийнх нь кодтой үед «алга» гэнэ (дундын сервер, буруу хаягийн 404 = тодорхойгүй)
      if (r.status === 404) return obj(obj(r.json)?.error)?.code === 'NOT_FOUND' ? { found: false } : { error: 'ub' };
      return view(obj(r.json)?.booking, id) ?? { error: 'ub' };
    },

    /**
     * Энэ үйлчилгээг онлайнаар авдаг эмч нар (админы «Тохиргоо»-нд хаяг оноох жагсаалт).
     * @returns {Promise<{ doctors: { id: string, name: string }[] } | { error: string }>}
     */
    async doctors(serviceId) {
      if (!isBookingId(serviceId)) return { error: 'ub' };
      const r = await get(`/doctors?service_id=${serviceId}`);
      if (r.error) return { error: r.error };
      const list = obj(r.json)?.doctors;
      if (r.status === 404 || !Array.isArray(list)) return { error: 'ub' };
      return { doctors: list.map((d) => ({ id: uuid(obj(d)?.id), name: line(obj(d)?.name, 80) })).filter((d) => d.id) };
    },
  };
}
