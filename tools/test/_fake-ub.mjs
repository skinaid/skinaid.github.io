/**
 * UB Beauty-ийн вэб сувгийн API-ийн хуурамч хувилбар (процесс дотор, сүлжээгүй) — чатаар цаг захиалах тестэд.
 * Жинхэнэ API-ийн ДАРААЛАЛ, дүрмийг дуурайна (skinaid/ubbeauty origin/main, 2026-11-27):
 *   · түлхүүр: `X-Api-Key` (нууц түлхүүрт Origin шаардлагагүй)                      src/lib/web-channel-api.ts
 *   · POST /bookings: түлхүүрийн цагийн таг (20/цаг, оролдлого бүр) → Idempotency-Key, оролтын шалгалт → ДАВТАЛТ (хуучин
 *     мөрийг ЯМАР ч төлөвтэй нь буцаана; fingerprint = үйлчилгээ, эмч, ISO цаг, утас — зөрвөл IDEMPOTENCY_MISMATCH) → цаг
 *     (SLOT_PAST / OUTSIDE_HORIZON, урьдчилан мэдэгдэх хугацаа ч) → урьдчилгаа бэлэн биш (PAYMENT_UNAVAILABLE) → үйлчилгээ,
 *     эмч (DOCTOR_REQUIRED зөвхөн ажилтантай үед) → давхардал (DUPLICATE_BOOKING — мессеж нь НӨГӨӨ захиалгын огноо, цаг,
 *     үйлчилгээг агуулна) → утасны таг (PHONE_LIMIT, ≥ 3) → сул цаг (SLOT_TAKEN) → үүсгэх    src/app/api/v1/web/bookings/route.ts
 *   · төлбөрийн төлөв: paid | pending | expired (hold дууссан ч цуцлагдаагүй — давталтад) | cancelled (GET / check hold
 *     дууссаныг цуцална) | refund_required (цуцлагдсаны дараа төлбөр орсон)            src/lib/booking-channel-logic.ts
 *   · GET /bookings/{id}, POST …/payment/check: нууц түлхүүрт `customer{name,phone}` буцаана; шалгалт ≤ 6/мин/захиалга
 *   · /services: нуусан үнэтэй мөрд нууц түлхүүрт `internal_price`                     src/lib/price-visibility.ts
 * Тест `calls` (дуудлагын бүртгэл), `bookings`, `pay(id)`, `payLate(id)`, `failNext(...)`-оор удирдана.
 */
import './_no-network.mjs';
export const FAKE_UB_KEY = `sk_live_${'A'.repeat(43)}`;
export const FAKE_UB_BASE = 'https://ub.test/api/v1/web';

const uuid = (n, kind = '0') => `${kind.repeat(8)}-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const SVC = { exam: uuid(1, 'a'), botox: uuid(2, 'a'), laser: uuid(3, 'a') };
export const DOC = { bat: uuid(1, 'd'), saraa: uuid(2, 'd'), desk: uuid(3, 'd') };

const DEFAULT_SERVICES = [
  { id: SVC.exam, name: 'Арьсны үзлэг, оношлогоо', category: '1. Арьсны оношлогоо, эмчийн үзлэг', duration_min: 30, price: 50000, hidden: false },
  { id: SVC.botox, name: 'Ботокс тариа', category: '2. Тарилгын эмчилгээ', duration_min: 45, price: 450000, hidden: true },
  { id: SVC.laser, name: 'Лазер эмчилгээ', category: '3. Лазер, гэрлийн эмчилгээ', duration_min: 60, price: 15000, hidden: false },
];
const DEFAULT_DOCTORS = [
  { id: DOC.bat, name: 'Б.Бат', title: 'Арьсны эмч', staff_role: 'doctor' },
  { id: DOC.saraa, name: 'Д.Сараа', title: 'Гоо засалч', staff_role: 'cosmetologist' },
  { id: DOC.desk, name: 'Ресепшн', title: '', staff_role: 'receptionist' },
];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const WD = ['Ням', 'Даваа', 'Мягмар', 'Лхагва', 'Пүрэв', 'Баасан', 'Бямба'];
const normPhone = (raw) => {
  let d = String(raw ?? '').replace(/\D/g, '');
  if (d.length > 8 && d.startsWith('976')) d = d.slice(3);
  return /^[5-9]\d{7}$/.test(d) ? d : null;
};
const ubYmd = (ms) => new Date(ms + 8 * 3600_000).toISOString().slice(0, 10);
const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const slotStart = (ymd, label) => new Date(Date.parse(`${ymd}T${label}:00+08:00`)).toISOString();

/**
 * @param {{ now?: () => Date, mode?: 'prepay'|'request'|'auto_confirm', prepayAmount?: number|null, prepayReady?: boolean, services?: any[],
 *   doctors?: any[], serviceStaff?: Record<string, string[]>, slotLabels?: string[], horizonDays?: number, minNoticeMin?: number,
 *   showDoctorNames?: boolean, key?: string }} [opt]
 */
export function createFakeUb(opt = {}) {
  const now = opt.now ?? (() => new Date());
  const st = {
    key: opt.key ?? FAKE_UB_KEY,
    mode: opt.mode ?? 'prepay',
    prepayAmount: opt.prepayAmount === undefined ? 20000 : opt.prepayAmount,
    prepayReady: opt.prepayReady ?? true,
    horizonDays: opt.horizonDays ?? 30,
    minNoticeMin: opt.minNoticeMin ?? 60,
    showDoctorNames: opt.showDoctorNames ?? true,
    paused: false,
    services: opt.services ?? DEFAULT_SERVICES,
    doctors: opt.doctors ?? DEFAULT_DOCTORS,
    /** үйлчилгээ → зөвшөөрсөн ажилтан (тохируулаагүй = бүгд, жинхэнэ API-тай адил) */
    serviceStaff: opt.serviceStaff ?? {},
    slotLabels: opt.slotLabels ?? ['10:00', '10:30', '14:00', '14:30'],
  };
  /** @type {Map<string, any>} */
  const bookings = new Map();
  /** @type {Map<string, { fp: string, id: string }>} */
  const idem = new Map();
  /** @type {{ method: string, path: string, headers: Record<string, string>, body: any }[]} */
  const calls = [];
  const fails = [];
  let bookHits = [];
  const checkHits = new Map();
  let seq = 0;

  const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
  const fail = (status, code, extra = {}, headers = {}) => json(status, { error: { code, message: extra.message ?? `${code} (fake)`, ...extra } }, headers);

  const eligible = (serviceId) => {
    const map = st.serviceStaff[serviceId];
    return map ? st.doctors.filter((d) => map.includes(d.id)) : st.doctors;
  };
  const holdPassed = (b) => b.payment && b.payment.holdUntil <= now().getTime();
  const active = (b) => b.status === 'confirmed' || b.status === 'pending_confirmation' || (b.status === 'pending_payment' && !holdPassed(b));
  const taken = (doctorId, start) => [...bookings.values()].some((b) => b.doctorId === doctorId && b.start === start && active(b));
  const slotsFor = (doctorId, ymd) => st.slotLabels
    .map((label) => ({ start: slotStart(ymd, label), label }))
    // Урьдчилан мэдэгдэх хугацаа ба хамгийн хол хугацаа — ЯГ мөчөөр (now + horizon × 24 цаг; availability.ts)
    .filter((s) => Date.parse(s.start) - now().getTime() >= st.minNoticeMin * 60_000 && Date.parse(s.start) - now().getTime() <= st.horizonDays * 86_400_000 && !taken(doctorId, s.start));

  const payStatus = (b) => {
    if (!b.payment) return null;
    if (b.payment.paid && b.status === 'cancelled') return b.keptPaid ? 'paid' : 'refund_required';
    if (b.payment.paid) return 'paid';
    if (b.status === 'cancelled') return 'cancelled';
    return holdPassed(b) ? 'expired' : 'pending';
  };
  const view = (b, { created = false, withCustomer = false } = {}) => {
    const svc = st.services.find((s) => s.id === b.serviceId);
    const doc = st.doctors.find((d) => d.id === b.doctorId);
    const ps = payStatus(b);
    const pending = ps === 'pending';
    // Нэхэмжлэх үүсэж дуусаагүй байхад ирсэн давталт: `pending_payment` + payment null (bookings/route.ts — захиалга
    // эхлээд commit болж, QPay-ийн нэхэмжлэх дараа нь үүсдэг)
    if (b.invoicePending) return { id: b.id, status: b.status, start: b.start, end: b.start, label: b.label, date: b.date, service: { id: svc.id, name: svc.name, duration_min: svc.duration_min, price: null, price_hidden: svc.hidden }, doctor: doc ? { id: doc.id, name: doc.name } : null, created, sms_sent: false, payment: null };
    return {
      id: b.id, status: b.status, start: b.start, end: new Date(Date.parse(b.start) + svc.duration_min * 60_000).toISOString(),
      label: b.label, date: b.date,
      service: { id: svc.id, name: svc.name, duration_min: svc.duration_min, price: svc.hidden ? null : svc.price, price_hidden: svc.hidden },
      doctor: doc ? { id: doc.id, name: st.showDoctorNames ? doc.name : null } : null,
      created, sms_sent: b.status !== 'pending_payment',
      payment: b.payment ? {
        provider: 'qpay', status: ps, amount: b.payment.amount, hold_expires_at: new Date(b.payment.holdUntil).toISOString(),
        qr_text: pending ? `0002010102121531${b.n}fakeqrtext` : null,
        qr_image: pending ? 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk' : null,
        short_url: pending ? `https://s.qpay.mn/fake${b.n}` : null,
        deeplinks: pending ? [{ name: 'Khan bank', description: 'Хаан банк', logo: 'https://qpay.mn/q/logo/khanbank.png', link: `khanbank://q?qPay_QRcode=fake${b.n}` }] : [],
      } : null,
      // Нууц түлхүүрт л: үйлчлүүлэгчийн нэр, утас (клиент ХАЯХ ёстой)
      ...(withCustomer ? { customer: { name: b.name, phone: b.phone } } : {}),
    };
  };
  /** GET / check: hold дууссан бол цуцална (жинхэнэ API-ийн «lazy» цуцлалт) */
  const expireIfDue = (b) => {
    if (b.status === 'pending_payment' && holdPassed(b) && !b.payment.paid) b.status = 'cancelled';
  };

  async function fetchImpl(url, init = {}) {
    const u = new URL(String(url));
    const method = String(init.method ?? 'GET').toUpperCase();
    const path = u.pathname.replace(new URL(FAKE_UB_BASE).pathname, '') || '/';
    const headers = Object.fromEntries(Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
    let body = null;
    try {
      body = init.body ? JSON.parse(String(init.body)) : null;
    } catch {
      body = undefined;
    }
    calls.push({ method, path: path + u.search, headers, body });
    const f = fails.findIndex((x) => x.match(method, path));
    if (f >= 0) {
      const [x] = fails.splice(f, 1);
      if (x.throw) throw x.throw;
      // «Үр дүн тодорхойгүй»: серверт боловсруулагдсан боловч хариу хүрээгүй
      if (x.after) {
        await handle(method, path, u, headers, body);
        throw new TypeError('fetch failed');
      }
      return typeof x.body === 'string' ? new Response(x.body, { status: x.status }) : json(x.status, x.body ?? {}, x.headers ?? {});
    }
    return handle(method, path, u, headers, body);
  }

  async function handle(method, path, u, headers, body) {
    if (headers['x-api-key'] !== st.key) return fail(401, 'INVALID_KEY');
    if (st.paused) return fail(403, 'CHANNEL_PAUSED');
    const t = now().getTime();
    const today = ubYmd(t);

    if (method === 'GET' && path === '/clinic') {
      return json(200, {
        clinic: { id: uuid(9, 'c'), name: 'SkinAid', slug: 'skinaid', phone: '76000505', address: 'Улаанбаатар', district: '', brand_color: null, logo_url: null },
        channel: {
          booking_mode: st.mode,
          new_booking_status: st.mode === 'prepay' ? 'pending_payment' : st.mode === 'request' ? 'pending_confirmation' : 'confirmed',
          horizon_days: st.horizonDays, min_notice_min: st.minNoticeMin, show_doctor_names: st.showDoctorNames, timezone: 'Asia/Ulaanbaatar',
          prepay: st.mode === 'prepay' ? { amount: st.prepayAmount, hold_min: 15, provider: 'qpay', ready: st.prepayReady } : null,
        },
      });
    }
    if (method === 'GET' && path === '/services') {
      return json(200, {
        services: st.services.map((s) => ({
          id: s.id, name: s.name, name_en: null, category: s.category, description: 'Тайлбар', duration_min: s.duration_min,
          price: s.hidden ? null : s.price, price_max: null, price_hidden: s.hidden,
          ...(s.hidden ? { internal_price: s.price, internal_price_max: null } : {}),
        })),
      });
    }
    if (method === 'GET' && path === '/doctors') {
      const sid = u.searchParams.get('service_id');
      if (sid && !UUID_RE.test(sid)) return fail(400, 'VALIDATION', { field: 'service_id' });
      if (sid && !st.services.some((s) => s.id === sid)) return fail(422, 'SERVICE_UNAVAILABLE');
      const list = sid ? eligible(sid) : st.doctors;
      return json(200, {
        doctors: list.map((d) => ({ id: d.id, name: st.showDoctorNames ? d.name : null, title: st.showDoctorNames ? d.title : null, photo_url: null, staff_role: d.staff_role })),
        doctor_required: st.doctors.length > 0, service_id: sid ?? null,
      });
    }
    if (method === 'GET' && path === '/availability') {
      const sid = u.searchParams.get('service_id') ?? '';
      const from = u.searchParams.get('from') ?? '';
      const to = u.searchParams.get('to') ?? from;
      const did = u.searchParams.get('doctor_id');
      if (!UUID_RE.test(sid)) return fail(400, 'VALIDATION', { field: 'service_id' });
      if (!YMD_RE.test(from) || !YMD_RE.test(to) || to < from) return fail(400, 'VALIDATION', { field: 'from' });
      if ((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1 > 14) return fail(400, 'VALIDATION', { field: 'from' });
      if (to < today || to > addDays(today, st.horizonDays)) return fail(422, 'OUTSIDE_HORIZON');
      const svc = st.services.find((s) => s.id === sid);
      if (!svc) return fail(422, 'SERVICE_UNAVAILABLE');
      if (st.doctors.length && !did) return fail(422, 'DOCTOR_REQUIRED');
      if (did && !eligible(sid).some((d) => d.id === did)) return fail(422, 'DOCTOR_UNAVAILABLE');
      const days = [];
      // Гэрээ (UB Beauty route.ts): end = start + duration_min (хатуу шалгалт — ub-client strictAvailability — тулгана)
      for (let d = from; d <= to; d = addDays(d, 1)) if (d >= today) days.push({ date: d, slots: slotsFor(did, d).map((s) => ({ ...s, end: new Date(Date.parse(s.start) + svc.duration_min * 60_000).toISOString() })) });
      return json(200, { service_id: sid, doctor_id: did, duration_min: svc.duration_min, timezone: 'Asia/Ulaanbaatar', days });
    }

    if (method === 'POST' && path === '/bookings') {
      // 1) Түлхүүрийн цагийн таг — оролдлого бүр тоологдоно (шалгалт, давталтаас ӨМНӨ)
      bookHits = bookHits.filter((x) => t - x < 3600_000);
      if (bookHits.length >= 20) return fail(429, 'RATE_LIMITED', {}, { 'Retry-After': '3600' });
      bookHits.push(t);
      // 2) Оролт
      const key = headers['idempotency-key'] ?? '';
      if (!/^[A-Za-z0-9_-]{8,64}$/.test(key)) return fail(400, 'VALIDATION', { field: 'Idempotency-Key' });
      const sid = String(body?.service_id ?? '').toLowerCase();
      const did = body?.doctor_id ? String(body.doctor_id).toLowerCase() : null;
      const startMs = Date.parse(String(body?.start ?? ''));
      const name = String(body?.customer?.name ?? '').trim();
      const phone = normPhone(body?.customer?.phone);
      if (!UUID_RE.test(sid)) return fail(400, 'VALIDATION', { field: 'service_id' });
      if (Number.isNaN(startMs)) return fail(400, 'VALIDATION', { field: 'start' });
      if (!name || name.length > 100) return fail(400, 'VALIDATION', { field: 'customer.name' });
      if (!phone) return fail(400, 'VALIDATION', { field: 'customer.phone' });
      if (String(body?.note ?? '').length > 500) return fail(400, 'VALIDATION', { field: 'note' });
      const start = new Date(startMs).toISOString();
      // 3) Давталт — хуучин мөрийг ЯМАР ч төлөвтэй нь (цуцлагдсан ч) буцаана
      const fp = [sid, did ?? '', start, phone].join('|');
      const seen = idem.get(key);
      if (seen) {
        if (seen.fp !== fp) return fail(409, 'IDEMPOTENCY_MISMATCH');
        return json(200, { booking: view(bookings.get(seen.id), { created: false }) });
      }
      // 4) Цаг
      if (startMs - t <= 0) return fail(422, 'SLOT_PAST');
      if (startMs - t < st.minNoticeMin * 60_000 || startMs - t > st.horizonDays * 86_400_000) return fail(422, 'OUTSIDE_HORIZON');
      // 5) Урьдчилгаа бэлэн биш
      if (st.mode === 'prepay' && !st.prepayReady) return fail(503, 'PAYMENT_UNAVAILABLE');
      // 6) Үйлчилгээ, эмч
      const svc = st.services.find((s) => s.id === sid);
      if (!svc) return fail(422, 'SERVICE_UNAVAILABLE');
      if (st.doctors.length && !did) return fail(422, 'DOCTOR_REQUIRED');
      if (did && !eligible(sid).some((d) => d.id === did)) return fail(422, 'DOCTOR_UNAVAILABLE');
      // 7) Давхардал: ижил утас + ижил үйлчилгээ + ирээдүйн идэвхтэй захиалга
      const mine = [...bookings.values()].filter((b) => b.phone === phone && Date.parse(b.start) > t);
      const dup = mine.find((b) => b.serviceId === sid && active(b));
      if (dup && body?.allow_duplicate !== true) {
        const wd = WD[new Date(Date.parse(dup.start) + 8 * 3600_000).getUTCDay()];
        return fail(409, 'DUPLICATE_BOOKING', {
          message: `Та ${dup.date.replace(/-/g, '.')} (${wd}) ${dup.label} цагт «${svc.name}» үйлчилгээнд цаг авсан байна.`,
          duplicate: { date: dup.date, label: dup.label, weekday: wd, status: dup.status, service: { id: svc.id, name: svc.name } },
        });
      }
      // 8) Сул цаг (жинхэнэ API: getSlots — RPC-ээс ӨМНӨ)
      const date = ubYmd(startMs);
      const slot = slotsFor(did, date).find((s) => s.start === start);
      if (!slot) return fail(409, 'SLOT_TAKEN');
      // 9) Утасны таг (RPC дотор): цуцлагдаагүй ирээдүйн захиалга ≥ 3
      if (mine.filter((b) => b.status !== 'cancelled').length >= 3) return fail(429, 'PHONE_LIMIT');
      // 10) Үүсгэх
      const n = ++seq;
      const b = {
        id: uuid(n, 'b'), n, serviceId: sid, doctorId: did, start, date, label: slot.label, name, phone, note: String(body?.note ?? ''),
        status: st.mode === 'prepay' ? 'pending_payment' : st.mode === 'request' ? 'pending_confirmation' : 'confirmed',
        payment: st.mode === 'prepay' ? { amount: Math.min(svc.price, st.prepayAmount ?? svc.price), holdUntil: t + 15 * 60_000, paid: false } : null,
      };
      bookings.set(b.id, b);
      idem.set(key, { fp, id: b.id });
      return json(201, { booking: view(b, { created: true }) });
    }

    const m = /^\/bookings\/([^/]+)(\/payment\/check)?$/.exec(path);
    if (m && ((method === 'GET' && !m[2]) || (method === 'POST' && m[2]))) {
      const b = UUID_RE.test(m[1]) ? bookings.get(m[1].toLowerCase()) : null;
      if (!b) return fail(404, 'NOT_FOUND', { message: 'Захиалга олдсонгүй.' });
      if (m[2]) {
        const hits = (checkHits.get(b.id) ?? []).filter((x) => t - x < 60_000);
        if (hits.length >= 6) return fail(429, 'RATE_LIMITED', {}, { 'Retry-After': '60' });
        hits.push(t);
        checkHits.set(b.id, hits);
        expireIfDue(b);
        // QPay-ээс асууна: төлөгдсөн бол баталгаажна
        if (b.status === 'pending_payment' && b.payment.paid) b.status = 'confirmed';
      } else {
        expireIfDue(b);
      }
      return json(200, { booking: view(b, { withCustomer: true }) });
    }
    return fail(404, 'NOT_FOUND');
  }

  return {
    fetchImpl,
    calls,
    bookings,
    state: st,
    /** Үйлчлүүлэгч QPay-ээр төлсөн (QPay callback: hold дотор бол шууд баталгаажна) */
    pay(id) {
      const b = bookings.get(id);
      b.payment.paid = true;
      if (b.status === 'pending_payment' && !holdPassed(b)) b.status = 'confirmed';
    },
    /** Нэхэмжлэх үүсэж дуусаагүй төлөв (давталтад payment null) — асаах / унтраах */
    holdInvoice(id, on = true) {
      bookings.get(id).invoicePending = on;
    },
    /** Эмнэлэг төлөгдсөн захиалгыг цуцалсан (төлбөрийн мөр «paid» хэвээр) */
    cancelPaid(id) {
      const b = bookings.get(id);
      b.payment.paid = true;
      b.status = 'cancelled';
      b.keptPaid = true;
    },
    /** Цуцлагдсаны (hold дууссан) ДАРАА төлбөр орсон → refund_required */
    payLate(id) {
      const b = bookings.get(id);
      b.status = 'cancelled';
      b.payment.paid = true;
    },
    /**
     * Дараагийн таарах дуудлагыг унагана: { match(method, path), status, body, headers } | { throw } | { after: true }
     * (`after` — сервер боловсруулсан ч хариу хүрээгүй: «үр дүн тодорхойгүй»).
     */
    failNext(x) {
      fails.push(x);
    },
    posts: () => calls.filter((c) => c.method === 'POST' && c.path === '/bookings'),
  };
}
