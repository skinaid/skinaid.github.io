/* ==========================================================================
   SKIN AID admin — lib.js: DOM, Firebase-гүй цэвэр функцүүд (node --test-ээр шалгагдана: tools/test/admin-lib.test.mjs)
   Цаг бүсийг Asia/Ulaanbaatar-аар тооцно (эмнэлгийн цаг; хөтчийн цагийн бүсээс үл хамаарна).
   ========================================================================== */
const TZ = 'Asia/Ulaanbaatar';

// Intl.DateTimeFormat үүсгэх нь үнэтэй — нэг удаа (900 мөрт render бүрт олон мянгаар дуудагдана)
const DAY_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const HM_FMT = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
/** ms → 'YYYY-MM-DD' (Улаанбаатарын цагаар) */
export function dayKey(ms) { return DAY_FMT.format(new Date(ms)); }
const dayIndex = (key) => Math.round(Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10)) / 864e5);
const hhmm = (ms) => HM_FMT.format(new Date(ms));

/**
 * Захиалгын жагсаалтын бүлэг: today | yesterday | week (сүүлийн 7 хоног) | older.
 * @returns {{ key: string, label: string }}
 */
export function dayGroup(ms, now = Date.now()) {
  const d = dayIndex(dayKey(now)) - dayIndex(dayKey(ms));
  if (d <= 0) return { key: 'today', label: 'Өнөөдөр' };
  if (d === 1) return { key: 'yesterday', label: 'Өчигдөр' };
  if (d < 7) return { key: 'week', label: 'Сүүлийн 7 хоногт' };
  return { key: 'older', label: 'Өмнөх' };
}
export const GROUP_ORDER = ['today', 'yesterday', 'week', 'older'];

/** «дөнгөж сая», «5 мин өмнө», «3 цагийн өмнө», «өчигдөр 14:05», «11-20 14:05», «2025-12-31» */
export function relTime(ms, now = Date.now()) {
  if (!ms) return '—';
  const s = Math.round((now - ms) / 1000);
  if (s < 60) return 'дөнгөж сая';
  if (s < 3600) return `${Math.floor(s / 60)} мин өмнө`;
  const d = dayIndex(dayKey(now)) - dayIndex(dayKey(ms));
  if (d === 0) return `${Math.floor(s / 3600)} цагийн өмнө`;
  if (d === 1) return `өчигдөр ${hhmm(ms)}`;
  const key = dayKey(ms);
  return key.slice(0, 4) === dayKey(now).slice(0, 4) ? `${key.slice(5)} ${hhmm(ms)}` : key;
}

/** Хайлтад: жижиг үсэг, ё→е, ү→у, ө→о (бичихэд андуурагддаг), зай/зураас/цэг хасна */
export function normSearch(s) {
  return String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/ү/g, 'у').replace(/ө/g, 'о').replace(/[\s\-.·,()+]/g, '');
}
/**
 * Захиалга хайлттай таарах эсэх: нэр, утас, үйлчилгээ, мессеж, тэмдэглэл.
 * Талбаруудыг «|»-ээр холбоно — нэг талбарын төгсгөл, дараагийнх эхлэлээр хуурамч таарахгүй.
 * Зөвхөн цифр (зай, зураас, +)-тэй хайлтыг утасны цифрүүдтэй тулгана («9911 2233» = «9911-2233»).
 */
export function matchBooking(b, q) {
  const nq = normSearch(q);
  if (!nq) return true;
  // Онлайн мөр: мэргэжилтэн, цаг авсан огноо/цаг ч хайгдана (нэр, утас = withLive()-ээр нийлүүлсэн амьд утга)
  const extra = isOnline(b) ? [b.doctor, b.date, b.time] : [];
  const hay = [b.name, b.phone, b.service, b.message, b.note, ...extra].map(normSearch).join('|');
  if (hay.includes(nq)) return true;
  if (!/^[\d\s+\-().]+$/.test(String(q).trim())) return false;
  const dq = String(q).replace(/\D/g, '');
  return dq.length >= 3 && String(b.phone || '').replace(/\D/g, '').includes(dq);
}

/* ---------- Онлайн (UB Beauty) захиалга ----------
   Firestore-д зөвхөн нэр-утасгүй хуулбар (`bookings/ub_<дугаар>`: үйлчилгээ, огноо, цаг, мэргэжилтэн — сайтын
   assets/js/booking-record.js). Төлөв, төлбөр, нэр, утас = «амьд» утга: POST /api/admin-bookings-ээр UB Beauty-ээс
   тухайн мөчид уншина (хадгалахгүй). live = тэр хариуны нэг дугаарын мөр, эсвэл { loading: true }, эсвэл undefined. */

/** Онлайн захиалгын хуулбар мөр эсэх (нөөц маягтын хүсэлт = source 'web') */
export const isOnline = (b) => Boolean(b) && b.source === 'ub';

/**
 * Онлайн мөрийн төлөвийн тэмдэг (admin.css → .badge[data-ub]).
 * @returns {{ tone: 'idle'|'loading'|'ok'|'wait'|'off'|'warn'|'err', text: string }}
 */
export function ubBadge(live) {
  if (!live) return { tone: 'idle', text: 'Төлөв уншаагүй' };
  if (live.loading) return { tone: 'loading', text: 'Шалгаж байна…' };
  if (live.error) return { tone: 'err', text: 'Төлөв уншигдсангүй' };
  if (live.found !== true) return { tone: 'warn', text: 'UB Beauty-д олдсонгүй' };
  const pay = live.payStatus;
  if (live.status === 'confirmed') return { tone: 'ok', text: pay === 'paid' ? 'Баталгаажсан · төлсөн' : 'Баталгаажсан' };
  if (live.status === 'pending_payment') return { tone: 'wait', text: 'Төлбөр хүлээж буй' };
  if (live.status === 'pending_confirmation') return { tone: 'wait', text: 'Ресепшн батлаагүй' };
  if (live.status === 'cancelled') {
    // Цуцлагдсаны дараа мөнгө орсон / төлсөн захиалгыг цуцалсан — эмнэлэг анхаарах ёстой
    if (pay === 'refund_required') return { tone: 'warn', text: 'Цуцлагдсан · буцаан олгох' };
    if (pay === 'paid') return { tone: 'warn', text: 'Цуцлагдсан · төлбөр төлсөн' };
    // 'cancelled' = QPay нэхэмжлэл төлөгдөөгүй хаагдсан: UB Beauty 15 минутын хугацаа дуусахад ингэж тэмдэглэдэг
    if (pay === 'expired' || pay === 'cancelled') return { tone: 'off', text: 'Төлөөгүй · цуцлагдсан' };
    return { tone: 'off', text: 'Цуцлагдсан' };
  }
  return { tone: 'idle', text: 'Төлөв тодорхойгүй' };
}

const tugrik = (n) => (typeof n === 'number' && Number.isFinite(n) ? ` ₮${Math.round(n).toLocaleString('en-US')}` : '');
/** Төлбөрийн мөр (урьдчилгаатай горимд л төлбөртэй; үгүй бол '') */
export function ubPayText(live) {
  if (!live || live.found !== true || !live.payStatus) return '';
  const amount = tugrik(live.amount);
  const text = {
    paid: `Төлөгдсөн${amount}`,
    pending: `Хүлээгдэж буй${amount}`,
    expired: 'Хугацаа дууссан — төлөөгүй',
    cancelled: 'Цуцлагдсан — төлөөгүй',
    refund_required: `Буцаан олгох шаардлагатай${amount}`,
    refunded: `Буцаан олгосон${amount}`,
  };
  return Object.hasOwn(text, live.payStatus) ? text[live.payStatus] : '';
}

/** Амьд төлөв уншигдаагүй шалтгаан (серверийн тогтмол код эсвэл хөтчийн талын код) */
export function liveErrorText(code) {
  const text = {
    network: 'UB Beauty-тэй холбогдож чадсангүй. Дахин оролдоно уу.',
    client_timeout: 'Хариу удлаа. Дахин оролдоно уу.',
    key: 'UB Beauty-ийн нууц түлхүүр серверт тохируулаагүй эсвэл хүчингүй болсон.',
    not_configured: 'UB Beauty-ийн нууц түлхүүр серверт тохируулаагүй байна.',
    paused: 'UB Beauty-ийн вэб суваг түр зогссон байна.',
    rate: 'Хэт олон хүсэлт илгээгдлээ. Хэсэг хүлээгээд дахин оролдоно уу.',
    not_supported: 'UB Beauty-ийн ирцийн тоо хараахан нээгдээгүй байна (UB Beauty талын шинэчлэл нийтлэгдсэний дараа гарна).',
    no_server: 'Энэ хаяг дээр серверийн функц алга — www.skinaid.mn/admin дээр л уншигдана.',
    unauthorized: 'Нэвтрэлтийн хугацаа дууссан. Хуудсаа дахин ачаална уу.',
    forbidden: 'Энэ бүртгэлд эрх алга.',
    auth_unavailable: 'Нэвтрэлтийг шалгаж чадсангүй. Дахин оролдоно уу.',
  };
  // hasOwn: 'constructor' зэрэг Object.prototype-ийн нэр код биш
  return typeof code === 'string' && Object.hasOwn(text, code) ? text[code] : 'UB Beauty-ээс уншиж чадсангүй. Дахин оролдоно уу.';
}

/**
 * Хуулбар + амьд утга → харуулах мөр. Нэр, утас ЗӨВХӨН амьд утгаас (Firestore-д байхгүй); цаг/мэргэжилтэн UB Beauty-д
 * өөрчлөгдсөн бол амьд утга давуу, `moved` = цаг авсан үеийнхээс өөр болсон.
 */
export function withLive(b, live) {
  const l = live && live.found === true ? live : null;
  const date = (l && l.date) || b.date || '';
  const time = (l && l.time) || b.time || '';
  return {
    ...b,
    name: (l && l.name) || '',
    phone: (l && l.phone) || '',
    service: b.service || (l && l.service) || '',
    doctor: (l && l.doctor) || b.doctor || '',
    date,
    time,
    moved: Boolean(l) && (date !== (b.date || '') || time !== (b.time || '')),
  };
}

/** Цаг авсан өдөр, цаг: энэ жилийнх бол «12-05 10:00», бусад жил «2027-01-05 10:00» */
export function apptText(date, time, now = Date.now()) {
  const d = String(date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return String(time || '');
  return `${d.slice(0, 4) === dayKey(now).slice(0, 4) ? d.slice(5) : d} ${time || ''}`.trim();
}

/**
 * Амьд төлөвийг АВТОМАТААР унших онлайн мөрүүдийн UB дугаар: цаг нь өчигдрөөс хойш (ирэх + саяхны), жагсаалтын
 * дарааллаар (шинэ нь эхэнд), ≤ max. Хуучин мөрийг нээх үед л уншина — UB Beauty-ийн уншилтын хязгаарыг хэмнэнэ.
 */
export function liveTargets(rows, now = Date.now(), max = 50) {
  const from = dayKey(now - 864e5);
  const out = [];
  for (const b of rows) {
    if (out.length >= max) break;
    if (isOnline(b) && typeof b.ubId === 'string' && b.ubId && String(b.date || '') >= from && !out.includes(b.ubId)) out.push(b.ubId);
  }
  return out;
}

/** Утасны href: «7600-0505» → tel:+97676000505 (сайтын main.js-тэй ижил дүрэм) */
export function telHref(phone) {
  const d = String(phone || '').replace(/[^0-9+]/g, '');
  if (d.startsWith('+')) return 'tel:' + d;
  if (d.startsWith('976') && d.length === 11) return 'tel:+' + d;
  return 'tel:+976' + d;
}
