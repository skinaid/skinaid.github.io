/**
 * UB Beauty-ийн вэб сувгийн API — Messenger-ийн чатаар цаг захиалахад ЦОР ГАНЦ дуудагч (серверээс, нууц түлхүүрээр).
 * Сайтын виджет (assets/js/booking.js) ижил эндпойнтыг хөтчөөс нийтийн түлхүүрээр дууддаг.
 *
 * Архитектурын дүрэм (tools/test/messenger-architecture.test.mjs):
 *   · UB Beauty-ийн захиалгын зам (`…/bookings`) api/-д ЗӨВХӨН энэ файлд байна; энэ файл store.js / firestore.js /
 *     outbound.js-ийг импортлохгүй (юу ч хадгалахгүй, юу ч илгээхгүй).
 *   · Түлхүүр ЗӨВХӨН `X-Api-Key` толгойд (`UBBEAUTY_SECRET_KEY`, ub-catalog-sync.js ubSyncConfig) — URL, лог, алдаанд үгүй.
 *     Origin толгой илгээхгүй (нууц түлхүүрт шаардлагагүй).
 *
 * Нууцлал — ХАРИУГ ЗӨВШӨӨРСӨН ТАЛБАРААР Л авна: нууц түлхүүрт UB Beauty захиалгын хариунд үйлчлүүлэгчийн нэр, утсыг
 * (`customer`), үйлчилгээний жагсаалтад нуусан үнийг (`internal_price`) буцаадаг; QR, банкны deeplink — эдгээрийг ЭНД хаяна.
 * Алдаа = `UbError` (код, HTTP статус, талбар) — хариуны `message`-ийг (өөр хүний цагийн мэдээлэл агуулж болно) хэзээ ч авахгүй.
 *
 * Хязгаар (UB Beauty): унших 1200/мин/түлхүүр; захиалга үүсгэх 20/цаг/түлхүүр (оролдлого бүр); төлбөр шалгах 6/мин/захиалга.
 */
import { createHash } from 'node:crypto';
import { ubSyncConfig } from '../ub-catalog-sync.js';

export const UB_TIMEOUT_MS = Object.freeze({ read: 5000, write: 12000 });

const IDEM_RE = /^[A-Za-z0-9_-]{8,64}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const HM_RE = /^\d{2}:\d{2}$/;
/* ---------- Хатуу шалгалт (`availability({ strict: true })` — ЗӨВХӨН «Сул өдөр → сайт», engine.js showSiteDays) ---------- */
// Гэрээ = UB Beauty main 395f7696 (2026-12-18; энэ машин дээрх хуулбараас уншсан, шинээр татаагүй):
// src/app/api/v1/web/availability/route.ts, src/lib/availability.ts getAvailability, src/lib/slots.ts computeSlots —
//   { service_id: <илгээсэн id>, doctor_id: <илгээсэн id, жижиг үсгээр> | null (шүүлтгүй хүсэлт), duration_min: <бүхэл>,
//     timezone: 'Asia/Ulaanbaatar', days: from..to өдөр БҮР (сул цаггүй өдөр ч хоосон slots-тай), өсөх дарааллаар —
//     [{ date, slots: [{ start: UTC ISO (toISOString), end: start + duration_min, label: УБ «HH:mm» }] }] }

/** Оффсеттэй ISO агшин (Z эсвэл ±HH:MM; гэрээ = toISOString «…Z») — огноо, цаг, оффсет бүр бодит утгатай */
const INSTANT_RE = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.\d{1,9})?)?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/;
const UB_PARTS = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ulaanbaatar', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const isCalendarDay = (v) => {
  if (typeof v !== 'string' || !YMD_RE.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v;
};
const nextDay = (ymd) => new Date(Date.parse(`${ymd}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
/** @returns {number|null} агшин (мс) — буруу хэлбэр, бодит бус огноо (2026-02-30) бол null */
const instant = (v) => {
  const m = typeof v === 'string' && v.length <= 40 ? INSTANT_RE.exec(v) : null;
  if (!m || !isCalendarDay(m[1])) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
};
const ubLocal = (t) => {
  const p = Object.fromEntries(UB_PARTS.formatToParts(t).map(({ type, value }) => [type, value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}` };
};

/**
 * Сул цагийн хариуг гэрээгээр ХАТУУ шалгана: аль нэг нь зөрвөл бүхэлд нь UbError('INTERNAL') — дуудагч хариуцсан ажилтанд
 * шилжүүлнэ (дутуу, тасарсан, эргэлзээтэй хариугаар сул өдөр ХАРУУЛАХГҮЙ). Ердийн (strict-гүй) уншилт хэвээр (буруу мөрийг алгасна).
 *   · `service_id` = асуусан id; `doctor_id` талбар ЗААВАЛ — асуусан id, мэргэжилтэнгүй (шүүлтгүй) хүсэлтэд ЯГ null;
 *     `timezone` = 'Asia/Ulaanbaatar'; `duration_min` = эерэг бүхэл тоо (≤ 24 цаг);
 *   · `days` = from..to өдөр БҮР, яг энэ дарааллаар (дутуу / илүү / давхардсан / холилдсон = тасарсан хариу);
 *   · цаг бүр: `start`, `end` (оффсеттэй ISO), `label` (HH:MM); end − start = duration_min минут; `start`-ийн Улаанбаатарын өдөр =
 *     тэр өдөр, цаг = `label`; өдөр доторх цагууд хатуу өсөх дарааллаар.
 * @returns {{ date: string, slots: { start: string, label: string }[] }[]}  (ердийн уншилттай ижил хэлбэр)
 */
function strictAvailability(json, { serviceId, doctorId, from, to }) {
  const bad = () => new UbError('INTERNAL', 200);
  const sameId = (v, want) => typeof v === 'string' && UUID_RE.test(v) && v.toLowerCase() === String(want).toLowerCase();
  if (!obj(json)) throw bad();
  if (!sameId(json.service_id, serviceId)) throw bad();
  if (!Object.hasOwn(json, 'doctor_id') || (doctorId ? !sameId(json.doctor_id, doctorId) : json.doctor_id !== null)) throw bad();
  if (json.timezone !== 'Asia/Ulaanbaatar') throw bad();
  const dur = json.duration_min;
  if (!Number.isInteger(dur) || dur <= 0 || dur > 24 * 60) throw bad();
  if (!isCalendarDay(from) || !isCalendarDay(to) || to < from) throw bad();
  const want = [];
  for (let d = from; d <= to; d = nextDay(d)) {
    want.push(d);
    if (want.length > 31) throw bad();
  }
  if (!Array.isArray(json.days) || json.days.length !== want.length) throw bad();
  return json.days.map((d, i) => {
    const o = obj(d);
    if (!o || o.date !== want[i] || !Array.isArray(o.slots)) throw bad();
    let prev = -Infinity;
    const slots = o.slots.map((s) => {
      const x = obj(s);
      const t = instant(x?.start);
      const e = instant(x?.end);
      if (t === null || e === null || typeof x.label !== 'string' || !HM_RE.test(x.label)) throw bad();
      if (e - t !== dur * 60_000 || t <= prev) throw bad();
      prev = t;
      const local = ubLocal(t);
      if (local.date !== o.date || local.hm !== x.label) throw bad();
      return { start: x.start, label: x.label };
    });
    return { date: o.date, slots };
  });
}
const CODE_RE = /^[A-Z_]{2,40}$/;
const PAY_STATUS = new Set(['pending', 'paid', 'expired', 'cancelled', 'refund_required']);

const str = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);

/** Алдаа: message === код (хариуны бие, URL, үйлчлүүлэгчийн мэдээлэл ХЭЗЭЭ Ч үгүй) */
export class UbError extends Error {
  /** @param {string} code @param {number} [status] @param {{ field?: unknown, retryAfter?: unknown }} [extra] */
  constructor(code, status = 0, extra = {}) {
    super(code);
    this.name = 'UbError';
    this.code = code;
    this.status = status;
    /** @type {string|null} */
    this.field = typeof extra.field === 'string' && /^[A-Za-z0-9_.-]{1,60}$/.test(extra.field) ? extra.field : null;
    /** @type {number|null} */
    this.retryAfter = Number.isFinite(extra.retryAfter) && Number(extra.retryAfter) > 0 ? Number(extra.retryAfter) : null;
  }
}

const sha = (s) => createHash('sha256').update(s).digest('hex');

/**
 * Idempotency-Key — сонгосон цаг + утаснаас ТОГТМОЛ: хариу алдагдсан үед ижил утсаар дахин илгээхэд UB Beauty ижил
 * захиалгыг буцаана (давхар захиалга үүсэхгүй). `flowId` — урсгал бүрд санамсаргүй. Түлхүүрийг ХАДГАЛАХГҮЙ, логлохгүй.
 * @param {{ flowId: string, serviceId: string, doctorId?: string|null, start: string, phone: string }} p
 */
export function idemKey({ flowId, serviceId, doctorId, start, phone }) {
  return `mb-${sha([flowId, serviceId, doctorId ?? '', start, phone].join('|')).slice(0, 40)}`;
}

/** Өмнөх түлхүүрийн захиалга «үхсэн» (цуцлагдсан, hold дууссан) бол дараагийн түлхүүр — мөн тогтмол */
export function nextIdemKey(prevKey, deadBookingId) {
  return `mb-${sha(`${prevKey}|${deadBookingId}`).slice(0, 40)}`;
}

/**
 * @typedef {{ id: string, status: string, start: string, date: string, label: string, serviceName: string,
 *   doctorId: string|null, doctorName: string|null,
 *   payment: null | { status: string, amount: number|null, holdUntil: Date|null, url: string|null } }} BookingView
 */

/** UB Beauty-ийн `booking` → зөвшөөрсөн талбар л (customer, qr_text, qr_image, deeplinks ХАЯГДАНА) @returns {BookingView} */
function bookingView(b, status) {
  const o = obj(b);
  if (!o || typeof o.id !== 'string' || !UUID_RE.test(o.id)) throw new UbError('INTERNAL', status);
  const p = obj(o.payment);
  const hold = p ? new Date(str(p.hold_expires_at, 40)) : null;
  const url = p && typeof p.short_url === 'string' && p.short_url.length <= 2000 && /^https:\/\/[^\s]+$/.test(p.short_url) ? p.short_url : null;
  return {
    id: o.id.toLowerCase(),
    status: str(o.status, 40),
    start: str(o.start, 40),
    date: YMD_RE.test(str(o.date, 10)) ? str(o.date, 10) : '',
    label: HM_RE.test(str(o.label, 5)) ? str(o.label, 5) : '',
    serviceName: str(obj(o.service)?.name),
    doctorId: str(obj(o.doctor)?.id, 40).toLowerCase() || null,
    doctorName: str(obj(o.doctor)?.name) || null,
    payment: p
      ? {
        status: PAY_STATUS.has(p.status) ? p.status : 'pending',
        amount: typeof p.amount === 'number' && Number.isFinite(p.amount) && p.amount >= 0 ? p.amount : null,
        holdUntil: hold && !Number.isNaN(hold.getTime()) ? hold : null,
        // Холбоосыг зөвхөн хүлээгдэж буй төлбөрт (UB Beauty ч тэгж буцаадаг) — товчинд л орно, хадгалагдахгүй
        url: p.status === 'pending' ? url : null,
      }
      : null,
  };
}

/**
 * @param {{ env?: Record<string, string|undefined>, fetchImpl?: typeof fetch, now?: () => Date, cacheMs?: number }} [deps]
 */
export function createUbClient(deps = {}) {
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? (() => new Date());
  const cacheMs = deps.cacheMs ?? 300_000;
  /** @type {Map<string, { at: number, value: any }>} */
  const cache = new Map();

  /** @returns {Promise<{ json: Record<string, any>, status: number }>} */
  async function call(method, path, { body, key, timeoutMs } = {}) {
    const cfg = ubSyncConfig(env);
    if (!cfg.key) throw new UbError('NOT_CONFIGURED');
    let res;
    try {
      res = await fetchImpl(`${cfg.apiBase}${path}`, {
        method,
        headers: {
          'X-Api-Key': cfg.key,
          Accept: 'application/json',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(key ? { 'Idempotency-Key': key } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs ?? UB_TIMEOUT_MS.read),
      });
    } catch {
      // Хугацаа дууссан / сүлжээ: үр дүн тодорхойгүй (захиалга үүссэн байж болно) — дуудагч ижил түлхүүрээр дахин оролдоно
      throw new UbError('NETWORK');
    }
    let json = null;
    try {
      json = await res.json();
    } catch {
      json = null;
    }
    if (!res.ok) {
      const e = obj(obj(json)?.error);
      const code = e && typeof e.code === 'string' && CODE_RE.test(e.code) ? e.code : res.status >= 500 ? 'INTERNAL' : 'UNKNOWN';
      throw new UbError(code, res.status, { field: e?.field, retryAfter: Number(res.headers?.get?.('retry-after')) });
    }
    const o = obj(json);
    if (!o) throw new UbError('INTERNAL', res.status);
    return { json: o, status: res.status };
  }

  /** Санах ойн кэш (инстанс бүрд; алдааг кэшлэхгүй) — жагсаалтууд ховор өөрчлөгддөг, алхам бүр хурдан байх ёстой */
  async function memo(name, load) {
    const t = now().getTime();
    const hit = cache.get(name);
    if (hit && t - hit.at < cacheMs) return hit.value;
    const value = await load();
    cache.set(name, { at: t, value });
    return value;
  }

  const staffRow = (d) => {
    const o = obj(d);
    return o && typeof o.id === 'string' && UUID_RE.test(o.id)
      ? { id: o.id.toLowerCase(), name: str(o.name) || null, title: str(o.title) || null, staff_role: str(o.staff_role, 40) }
      : null;
  };

  return {
    configured: () => Boolean(ubSyncConfig(env).key),

    /** Сувгийн тохиргоо: горим, урьдчилгаа бэлэн эсэх, хэдэн хоногийн өмнөөс, эмчийн нэр харуулах эсэх */
    clinic: () => memo('clinic', async () => {
      const { json } = await call('GET', '/clinic');
      const ch = obj(json.channel) ?? {};
      const mode = str(ch.booking_mode, 40);
      const horizon = Number(ch.horizon_days);
      const notice = Number(ch.min_notice_min);
      return {
        mode,
        newStatus: str(ch.new_booking_status, 40),
        horizonDays: Number.isFinite(horizon) ? Math.min(90, Math.max(1, Math.floor(horizon))) : 30,
        minNoticeMin: Number.isFinite(notice) && notice >= 0 ? Math.floor(notice) : 0,
        showDoctorNames: ch.show_doctor_names !== false,
        // Урьдчилгаатай горимд QPay холбогдоогүй бол захиалга үүсгэхгүй (сайтын виджеттэй ижил)
        prepayReady: mode !== 'prepay' || obj(ch.prepay)?.ready === true,
      };
    }),

    /** Онлайнаар захиалах боломжтой үйлчилгээ: id, нэр, ангилал, хугацаа — ҮНИЙН ТАЛБАРГҮЙ (нуусан үнэ задрахгүй) */
    services: () => memo('services', async () => {
      const { json } = await call('GET', '/services');
      const out = [];
      for (const r of Array.isArray(json.services) ? json.services : []) {
        const o = obj(r);
        if (!o || typeof o.id !== 'string' || !UUID_RE.test(o.id) || !str(o.name).trim()) continue;
        const dur = Number(o.duration_min);
        out.push({
          id: o.id.toLowerCase(),
          name: str(o.name).trim(),
          category: str(o.category).replace(/^\s*\d+[.)]\s*/, '').trim(),
          duration: Number.isFinite(dur) && dur > 0 ? Math.round(dur) : 0,
        });
      }
      return out;
    }),

    /** Захиалга авдаг ажилтан (үйлчилгээгээр шүүсэн эсвэл бүгд). Нэр нуусан суваг → name null. */
    doctors: (serviceId) => {
      const sid = typeof serviceId === 'string' && UUID_RE.test(serviceId) ? serviceId.toLowerCase() : '';
      return memo(`doctors:${sid}`, async () => {
        const { json } = await call('GET', sid ? `/doctors?service_id=${sid}` : '/doctors');
        return (Array.isArray(json.doctors) ? json.doctors : []).map(staffRow).filter(Boolean);
      });
    },

    /** Нэг ажилтны сул цаг (≤ 14 хоног). Кэшлэхгүй — цаг минут тутам өөрчлөгдөнө. `strict` — хатуу шалгалт (strictAvailability;
     *  зөвхөн «Сул өдөр → сайт»); анхдагч уншилт өмнөхөөрөө (буруу мөрийг чимээгүй алгасна). */
    async availability({ serviceId, doctorId, from, to, strict = false }) {
      if (!UUID_RE.test(String(serviceId)) || !YMD_RE.test(String(from)) || !YMD_RE.test(String(to ?? from))) throw new UbError('VALIDATION', 0);
      const q = new URLSearchParams({ service_id: String(serviceId).toLowerCase(), from: String(from), to: String(to ?? from) });
      if (doctorId && UUID_RE.test(String(doctorId))) q.set('doctor_id', String(doctorId).toLowerCase());
      const { json } = await call('GET', `/availability?${q}`);
      if (strict === true) return strictAvailability(json, { serviceId, doctorId: doctorId && UUID_RE.test(String(doctorId)) ? doctorId : null, from: String(from), to: String(to ?? from) });
      const days = [];
      for (const d of Array.isArray(json.days) ? json.days : []) {
        const o = obj(d);
        if (!o || !YMD_RE.test(str(o.date, 10))) continue;
        const slots = (Array.isArray(o.slots) ? o.slots : [])
          .map((s) => ({ start: str(obj(s)?.start, 40), label: str(obj(s)?.label, 5) }))
          .filter((s) => s.start && HM_RE.test(s.label));
        days.push({ date: o.date, slots });
      }
      return days;
    },

    /**
     * Захиалга үүсгэх. `created: false` = ижил түлхүүрийн давталт (UB Beauty хуучин мөрийг ЯМАР ч төлөвтэй нь буцаана —
     * цуцлагдсан байж болно; дуудагч шалгана).
     * @param {{ key: string, serviceId: string, doctorId?: string|null, start: string, name: string, phone: string, note?: string }} p
     * @returns {Promise<BookingView & { created: boolean }>}
     */
    async createBooking({ key, serviceId, doctorId, start, name, phone, note }) {
      if (!IDEM_RE.test(String(key)) || !UUID_RE.test(String(serviceId))) throw new UbError('VALIDATION', 0);
      const body = {
        service_id: String(serviceId).toLowerCase(),
        ...(doctorId && UUID_RE.test(String(doctorId)) ? { doctor_id: String(doctorId).toLowerCase() } : {}),
        start: String(start),
        customer: { name: String(name), phone: String(phone) },
        note: str(note, 500),
        marketing_opt_in: false,
      };
      const { json, status } = await call('POST', '/bookings', { body, key, timeoutMs: UB_TIMEOUT_MS.write });
      return { ...bookingView(json.booking, status), created: obj(json.booking)?.created === true };
    },

    /** Захиалгын төлөв (зөвхөн өгөгдлийн сан — хямд) */
    async getBooking(id) {
      if (!UUID_RE.test(String(id))) throw new UbError('NOT_FOUND', 404);
      const { json, status } = await call('GET', `/bookings/${String(id).toLowerCase()}`);
      return bookingView(json.booking, status);
    },

    /** Төлбөрийг QPay-ээс шалгана (≤ 6/мин/захиалга) */
    async checkPayment(id) {
      if (!UUID_RE.test(String(id))) throw new UbError('NOT_FOUND', 404);
      const { json, status } = await call('POST', `/bookings/${String(id).toLowerCase()}/payment/check`, { timeoutMs: UB_TIMEOUT_MS.write });
      return bookingView(json.booking, status);
    },
  };
}
