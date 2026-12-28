/**
 * UB Beauty-ийн НЭГ захиалгыг дугаараар нь УНШИГЧ — admin «Захиалга» жагсаалтын «амьд төлөв»-д (api/admin-bookings.js →
 * admin-bookings-api.js). Сайтын онлайн маягтаар (assets/js/booking.js, нийтийн түлхүүр) үүссэн захиалгын төлөв, төлбөр,
 * цаг, үйлчлүүлэгчийн нэр, утсыг эмнэлгийн admin-д ХАРУУЛАХ зорилготой.
 *
 * Хил хязгаар (tools/test/messenger-architecture.test.mjs, admin-bookings-api.test.mjs):
 *   · ЗӨВХӨН `GET /bookings/{id}` ба `GET /attendance?date=|month=` (ирцийн ТОО, нэр-утасгүй) — захиалга үүсгэхгүй, өөрчлөхгүй, төлбөр шалгахгүй (QPay руу хүсэлт явуулахгүй).
 *   · Юу ч ХАДГАЛАХГҮЙ, юу ч ЛОГЛОХГҮЙ: store.js / firestore-ийн бичилт / outbound-ийг импортлохгүй. Нэр, утас зөвхөн
 *     admin-ий хөтөч рүү буцах хариунд (no-store) — эзэмшигчийн шийдвэр 2026-12-03: «хадгалахгүй, UB Beauty-ээс уншина».
 *   · Энэ файлыг ЗӨВХӨН api/admin-bookings.js импортолно. Messenger AI-ийн зам (webhook, pipeline, агент, engine,
 *     ub-client.js, admin-api.js, cron) үүнд хүрэхгүй — тэд үйлчлүүлэгчийн нэр, утсыг UB Beauty-ээс уншдаггүй хэвээр.
 *   · Түлхүүр ЗӨВХӨН `X-Api-Key` толгойд (`UBBEAUTY_SECRET_KEY`, ub-catalog-sync.js ubSyncConfig) — URL, алдаа, хариунд үгүй.
 *   · Хариуг ЗӨВШӨӨРСӨН талбараар л авна: QR, банкны холбоос, үнэ, бусад бүх талбар хаягдана.
 *
 * Сайтын (pk) ба серверийн (sk) түлхүүр UB Beauty-д НЭГ сувагт харьяалагддаг тул сайтаар үүссэн захиалга уншигдана;
 * өөр сувгийн / байхгүй дугаар = 404 → `{ found: false }`.
 */
import { ubSyncConfig } from './ub-catalog-sync.js';

/** Нэг уншилтын дээд хугацаа (25 дугаар × зэрэг 5 → хамгийн муудаа ~20 с; функцийн maxDuration 30 с) */
export const UB_READ_TIMEOUT_MS = 4000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const HM_RE = /^\d{2}:\d{2}$/;
const STATUS = new Set(['confirmed', 'pending_confirmation', 'pending_payment', 'cancelled']);
const PAY_STATUS = new Set(['pending', 'paid', 'expired', 'cancelled', 'refund_required', 'refunded']);
/** UB Beauty-ийн алдааны код → admin-д харуулах тогтмол шалтгаан (хариуны `message`-ийг хэзээ ч авахгүй) */
const ERROR_BY_CODE = { INVALID_KEY: 'key', CHANNEL_PAUSED: 'paused', CLINIC_UNAVAILABLE: 'paused', RATE_LIMITED: 'rate' };

const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
/** Өдрийн ирцийн тоо (UB Beauty docs/API-WEB-CHANNEL.md §2.4) — бүх талбар бүхэл тоо байх ёстой */
const DAY_KEYS = ['waiting', 'scheduled', 'checked_in', 'in_progress', 'completed', 'no_show', 'cancelled', 'unpaid'];
const counts = (v) => {
  const o = obj(v);
  if (!o || !DAY_KEYS.every((k) => Number.isInteger(o[k]) && o[k] >= 0)) return null;
  return Object.fromEntries(DAY_KEYS.map((k) => [k, o[k]]));
};
const line = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/**
 * @typedef {{ found: true, status: string, date: string, time: string, service: string, doctor: string,
 *   payStatus: string|null, amount: number|null, name: string, phone: string }} LiveBooking
 */

/** UB Beauty-ийн `booking` → зөвшөөрсөн талбар. Хэлбэр таарахгүй бол null. @returns {LiveBooking|null} */
function liveView(b, id) {
  const o = obj(b);
  if (!o || typeof o.id !== 'string' || o.id.toLowerCase() !== id) return null;
  const pay = obj(o.payment);
  const guest = obj(o.customer);
  const date = line(o.date, 10);
  const time = line(o.label, 5);
  return {
    found: true,
    status: STATUS.has(o.status) ? o.status : 'unknown',
    date: YMD_RE.test(date) ? date : '',
    time: HM_RE.test(time) ? time : '',
    service: line(obj(o.service)?.name, 120),
    doctor: line(obj(o.doctor)?.name, 80),
    payStatus: pay && PAY_STATUS.has(pay.status) ? pay.status : null,
    amount: pay && typeof pay.amount === 'number' && Number.isFinite(pay.amount) && pay.amount >= 0 ? pay.amount : null,
    name: line(guest?.name, 100),
    phone: line(guest?.phone, 20).replace(/[^0-9+ -]/g, ''),
  };
}

/**
 * @param {{ env?: Record<string, string|undefined>, fetchImpl?: typeof fetch, timeoutMs?: number }} [deps]
 */
export function createUbBookingReader(deps = {}) {
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const timeoutMs = deps.timeoutMs ?? UB_READ_TIMEOUT_MS;

  /** Нэг GET: `{ status, json }` эсвэл тогтмол алдааны код `{ error }` (404-ийг дуудагч өөрөө тайлна) */
  async function get(path, ms = timeoutMs) {
    const cfg = ubSyncConfig(env);
    if (!cfg.key) return { error: 'key' };
    let res;
    try {
      res = await fetchImpl(`${cfg.apiBase}${path}`, {
        method: 'GET',
        headers: { 'X-Api-Key': cfg.key, Accept: 'application/json' },
        cache: 'no-store',
        signal: AbortSignal.timeout(ms),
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
    if (!res.ok && res.status !== 404) {
      const code = obj(obj(json)?.error)?.code;
      return { error: (typeof code === 'string' && Object.hasOwn(ERROR_BY_CODE, code) && ERROR_BY_CODE[code]) || 'ub' };
    }
    return { status: res.status, json };
  }

  return {
    /** Нууц түлхүүр Vercel-д тохируулагдсан эсэх */
    configured: () => Boolean(ubSyncConfig(env).key),

    /**
     * Нэг захиалга. Алдаа шидэхгүй — үр дүн бүр тогтмол хэлбэртэй:
     * олдсон → LiveBooking; байхгүй / өөр сувгийнх → `{ found: false }`; уншиж чадаагүй → `{ error }`
     * (`network` | `key` | `paused` | `rate` | `ub`).
     * @param {string} id жижиг үсгээр бичсэн UUID
     * @returns {Promise<LiveBooking | { found: false } | { error: string }>}
     */
    async read(id) {
      if (typeof id !== 'string' || !UUID_RE.test(id)) return { found: false };
      const r = await get(`/bookings/${id}`);
      if (r.error) return { error: r.error };
      if (r.status === 404) return { found: false };
      return liveView(obj(r.json)?.booking, id) ?? { error: 'ub' };
    },

    /**
     * Нэг өдрийн (УБ) ирцийн тоо: сайтаас ирсэн `web`, бусад `other`. UB Beauty-д энэ endpoint хараахан гараагүй бол
     * 404 → `{ error: 'not_supported' }`.
     * @param {string} day YYYY-MM-DD
     */
    async readDay(day) {
      if (typeof day !== 'string' || !YMD_RE.test(day)) return { error: 'ub' };
      const r = await get(`/attendance?date=${day}`);
      if (r.error) return { error: r.error };
      if (r.status === 404) return { error: 'not_supported' };
      const web = counts(obj(r.json)?.web);
      const other = counts(obj(r.json)?.other);
      return web && other && obj(r.json).date === day ? { web, other } : { error: 'ub' };
    },

    /**
     * Сарын ирц: нийт `web`, `other` ба `days` (өдөр → { web, other }). Нэг хүсэлт — өдөр бүр дуудахгүй.
     * @param {string} month YYYY-MM
     */
    async readMonth(month) {
      if (typeof month !== 'string' || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) return { error: 'ub' };
      const r = await get(`/attendance?month=${month}`, timeoutMs * 2);
      if (r.error) return { error: r.error };
      if (r.status === 404) return { error: 'not_supported' };
      const j = obj(r.json);
      const web = counts(j?.web);
      const other = counts(j?.other);
      if (!web || !other || j.month !== month || !Array.isArray(j.days) || j.days.length > 31) return { error: 'ub' };
      const days = {};
      for (const x of j.days) {
        const d = { web: counts(obj(x)?.web), other: counts(obj(x)?.other) };
        if (!d.web || !d.other || typeof x.date !== 'string' || !YMD_RE.test(x.date) || !x.date.startsWith(month)) return { error: 'ub' };
        days[x.date] = d;
      }
      return { web, other, days };
    },
  };
}
