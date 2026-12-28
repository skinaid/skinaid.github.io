/* ==========================================================================
   SKIN AID admin — bk-dash-lib.js: «Захиалга» хэсгийн тоймын тооцоо (DOM, Firebase-гүй цэвэр функц;
   node --test-ээр шалгагдана: tools/test/bk-dash.test.mjs). Зураглал нь bk-dash.js.
   Өгөгдөл = «Захиалга»-д ачаалсан мөрүүд (Firestore bookings) + онлайн мөрийн амьд төлөв (UB Beauty, санах ойд).
   Нэр, утас энд хэрэглэгдэхгүй. Өдрийг Улаанбаатарын цагаар тооцно (lib.js dayKey).
   ========================================================================== */
import { dayKey, isOnline } from './lib.js?v=ed36d419';

/** Тоймын төлөв (ubBadge-ийн нарийн төлвийг 5 бүлэгт нэгтгэнэ). expired = төлбөр ОРООГҮЙ тул цуцлагдсан — жинхэнэ
 *  цуцлалтаас тусад нь тоолно. UB Beauty үүнийг хоёр янзаар буцаадаг: payStatus 'expired' (бөөн цуцлалт) ба 'cancelled'
 *  (15 минут дуусахад нэхэмжлэлийг хаасан — ихэнх нь). Мөнгө орсон бол paid / refund_required / refunded байдаг. */
export const DASH_STATES = { confirmed: 'Баталгаажсан', pending: 'Хүлээгдэж буй', expired: 'Төлбөр төлөөгүй', cancelled: 'Цуцалсан', unknown: 'Төлөв уншаагүй' };
export const DASH_PERIODS = [7, 30, 90];
const WEEKDAYS = ['Ням', 'Даваа', 'Мягмар', 'Лхагва', 'Пүрэв', 'Баасан', 'Бямба'];
const UB_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const dayIdx = (key) => Math.round(Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10)) / 864e5);
const keyOf = (idx) => new Date(idx * 864e5).toISOString().slice(0, 10);
/** 'YYYY-MM-DD' + n хоног */
export const addDays = (key, n) => keyOf(dayIdx(key) + n);
/** '2026-12-11' → 'Баасан' */
export const weekday = (key) => WEEKDAYS[new Date(dayIdx(key) * 864e5).getUTCDay()];
const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

/**
 * Мөрийн тоймын төлөв. Онлайн мөр: зөвхөн UB Beauty-ээс уншсан (found) амьд утгаар; уншаагүй, олдоогүй = unknown.
 * Нөөц маягтын хүсэлт: Шинэ/Холбогдсон = хүлээгдэж буй.
 */
export function dashState(b, live) {
  if (isOnline(b)) {
    if (!live || live.found !== true) return 'unknown';
    if (live.status === 'confirmed') return 'confirmed';
    if (live.status === 'pending_payment' || live.status === 'pending_confirmation') return 'pending';
    if (live.status === 'cancelled') return live.payStatus === 'expired' || live.payStatus === 'cancelled' ? 'expired' : 'cancelled';
    return 'unknown';
  }
  if (b.status === 'new' || b.status === 'contacted') return 'pending';
  if (b.status === 'confirmed' || b.status === 'cancelled') return b.status;
  return 'unknown';
}

/**
 * Firestore мөр + амьд утга → тоймын мөр.
 * @param {object[]} bookings
 * @param {(ubId: string) => object|undefined} getLive
 * @param {(ts: any) => number|null} msOf  Firestore Timestamp → ms (core.js msOf)
 */
export function dashRows(bookings, getLive = () => undefined, msOf = () => null) {
  return bookings.map((b) => {
    const online = isOnline(b);
    const l = online ? getLive(b.ubId) : undefined;
    const found = Boolean(l) && l.found === true;
    const created = msOf(b.createdAt) || 0;
    return {
      id: b.id,
      ubId: online && typeof b.ubId === 'string' ? b.ubId : '',
      online,
      created,
      createdDay: created ? dayKey(created) : '',
      // Цаг UB Beauty-д өөрчлөгдсөн бол амьд утга давуу (lib.js withLive-тэй ижил)
      date: String((found && l.date) || b.date || ''),
      service: String(b.service || (found && l.service) || '').trim(),
      doctor: String((found && l.doctor) || b.doctor || '').trim(),
      state: dashState(b, l),
      missing: online && Boolean(l) && l.found === false,   // UB Beauty-д олдоогүй (дахин уншуулахгүй)
      payStatus: found && typeof l.payStatus === 'string' ? l.payStatus : '',
      amount: found && typeof l.amount === 'number' && Number.isFinite(l.amount) && l.amount >= 0 ? l.amount : 0,
    };
  });
}

/** Онлайн төлбөрийн бүлэг (UB Beauty-ийн вэб сувгаар төлсөн/төлөх дүн). Эрэмбэ = харуулах дараалал. */
export const PAY_KINDS = {
  paid: 'Төлсөн',
  refund: 'Төлсөн боловч цуцлагдсан',
  refunded: 'Буцаан олгосон',
  waiting: 'Төлбөр хүлээж буй',
  expired: 'Төлбөр төлөөгүй (хугацаа дууссан)',
  unpaid: 'Онлайн төлбөргүй, цуцалсан',
  free: 'Урьдчилгаагүй баталгаажсан',
};
/** Тоймын мөрийн төлбөрийн бүлэг; хүсэлт, төлөв уншаагүй онлайн мөр = '' */
export function payKind(r) {
  if (!r.online || r.state === 'unknown') return '';
  const p = r.payStatus;
  if (p === 'refunded') return 'refunded';
  if (p === 'refund_required') return 'refund';
  if (p === 'paid') return r.state === 'cancelled' || r.state === 'expired' ? 'refund' : 'paid';
  if (p === 'expired' || r.state === 'expired') return 'expired';
  if (p === 'pending' || r.state === 'pending') return 'waiting';
  if (r.state === 'cancelled') return 'unpaid';
  return 'free';
}

/** Төлбөрийн дүнгийн бүлэг, захиалга хийсэн цагийн бүлэг — төлөлтийн хувийг харьцуулна */
export const PAY_BANDS = [
  { key: 'low', label: '50,000₮ хүртэл', test: (a) => a <= 50000 },
  { key: 'mid', label: '50,001–100,000₮', test: (a) => a > 50000 && a <= 100000 },
  { key: 'high', label: '100,000₮-өөс дээш', test: (a) => a > 100000 },
];
export const PAY_HOURS = [
  { key: 'day', label: 'Өдөр 07–19 цаг', test: (h) => h >= 7 && h < 19 },
  { key: 'eve', label: 'Орой 19–22 цаг', test: (h) => h >= 19 && h < 22 },
  { key: 'night', label: 'Шөнө 22–07 цаг', test: (h) => h >= 22 || h < 7 },
];
const ubHour = (ms) => new Date(ms + 8 * 36e5).getUTCHours();

/**
 * Онлайн төлбөрийн зам ХҮНЭЭР: нэг хүн төлж чадалгүй 2–4 удаа захиалдаг тул захиалгын тоо асуудлыг хэтрүүлж харуулна.
 * Ижил утас = нэг хүн (утас зөвхөн энэ функц дотор түлхүүр болно — буцаах утганд нэр, утас ОРОХГҮЙ).
 *   direct — төлөлгүй алдсан оролдлогогүй; recovered — төлөөгүй оролдлогынхоо дараа захиалгаа баталгаажуулсан;
 *   waiting — яг одоо төлбөр хүлээж буй; lost — төлөөгүй, дараа нь ч баталгаажуулаагүй (эргэн холбогдох хүн).
 * @param {{ from: string, to: string }} range захиалга ҮҮССЭН өдөр (УБ), хоёр талдаа орно
 */
export function payJourney(bookings, getLive, msOf, { from, to }) {
  const people = new Map();
  let unread = 0;
  for (const b of bookings) {
    if (!isOnline(b)) continue;
    const l = getLive(b.ubId);
    const ms = msOf(b.createdAt) || 0;
    if (!ms) continue;
    const day = dayKey(ms);
    if (day < from) continue;
    const state = dashState(b, l);
    if (state === 'unknown') { if (day <= to) unread++; continue; }
    const phone = String(l.phone || '').replace(/\D/g, '').slice(-8);
    const key = phone.length === 8 ? phone : `id:${b.id}`;
    if (!people.has(key)) people.set(key, []);
    people.get(key).push({
      id: b.id, ubId: b.ubId, ms, state, inRange: day <= to,
      service: String(b.service || l.service || '').trim(),
      slot: `${b.date || l.date} ${b.time || l.time}`,   // анх сонгосон цаг (хуулбараас) — дараа нь зөөсөн ч харьцуулагдана
      amount: typeof l.amount === 'number' && l.amount > 0 ? l.amount : 0,
    });
  }
  const out = { attempts: 0, people: 0, unpaid: 0, pending: 0, cancelled: 0, direct: 0, recovered: 0, waiting: 0, lost: 0, sameSlot: 0, lostSum: 0, unread, cases: [],
    bands: PAY_BANDS.map(({ key, label }) => ({ key, label, n: 0, paid: 0 })), hours: PAY_HOURS.map(({ key, label }) => ({ key, label, n: 0, paid: 0 })) };
  for (const list of people.values()) {
    const mine = list.filter((x) => x.inRange);
    if (!mine.length) continue;
    list.sort((a, b) => a.ms - b.ms);
    out.people++;
    out.attempts += mine.length;
    for (const x of mine) {
      if (x.state === 'pending' || x.state === 'cancelled') out[x.state]++;
      const paid = x.state === 'confirmed' ? 1 : 0;
      // Төлсөн эсвэл төлөөгүй нь тодорхой захиалга л харьцуулалтад орно
      if ((paid || x.state === 'expired') && x.amount) { const i = PAY_BANDS.findIndex((p) => p.test(x.amount)); out.bands[i].n++; out.bands[i].paid += paid; }
      if (paid || x.state === 'expired') { const i = PAY_HOURS.findIndex((p) => p.test(ubHour(x.ms))); out.hours[i].n++; out.hours[i].paid += paid; }
    }
    const failed = mine.filter((x) => x.state === 'expired');
    if (!failed.length) { out.direct++; continue; }
    out.unpaid += failed.length;
    const after = list.filter((x) => x.ms > failed[0].ms);
    // Яг ижил үйлчилгээ, цагийг дахин авсан = бодлоо өөрчлөөгүй, төлж амжаагүй шинж
    if (failed.some((f) => list.some((x) => x.ms > f.ms && x.slot === f.slot && x.service === f.service))) out.sameSlot++;
    if (after.some((x) => x.state === 'confirmed')) { out.recovered++; continue; }
    if (after.some((x) => x.state === 'pending')) { out.waiting++; continue; }
    const last = failed.at(-1);
    out.lost++;
    out.lostSum += last.amount;
    out.cases.push({ id: last.id, ubId: last.ubId, tries: failed.length, ms: last.ms, service: last.service, slot: last.slot, amount: last.amount });
  }
  out.cases.sort((a, b) => b.ms - a.ms);
  return out;
}

/** Ангиллаар тоолж, эхний `top`-ыг үлдээгээд үлдсэнийг «Бусад»-д нийлүүлнэ */
export function ranked(rows, field, top = 6) {
  const m = new Map();
  for (const r of rows) {
    const k = r[field];
    if (k) m.set(k, (m.get(k) || 0) + 1);
  }
  const all = [...m.entries()].map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  if (all.length <= top + 1) return all;
  const rest = all.slice(top);
  return [...all.slice(0, top), { label: `Бусад (${rest.length})`, count: rest.reduce((s, x) => s + x.count, 0), other: true }];
}

/**
 * Тоймын бүх тоо.
 * @param {ReturnType<typeof dashRows>} rows
 * @param {{ days?: number, now?: number, capped?: boolean }} opt
 *   capped: ачаалсан мөр хязгаартаа хүрсэн (хуучин захиалга ачаалаагүй байж болно)
 */
/** 'YYYY-MM' ± n сар */
export function addMonths(month, n) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}
export const monthEnd = (month) => addDays(`${addMonths(month, 1)}-01`, -1);
export const monthName = (month) => `${Number(month.slice(5))}-р сар`;

/**
 * `month` ('YYYY-MM') өгвөл хуанлийн тэр сар (дуусаагүй бол өнөөдөр хүртэл), үгүй бол сүүлийн `days` хоног.
 * Сарын өмнөх хугацаа = өмнөх сар; сар дуусаагүй бол өмнөх сарын мөн тооны эхний өдрүүд.
 */
export function dashStats(rows, { days: want = 30, month = '', now = Date.now(), capped = false } = {}) {
  const today = dayKey(now);
  const partial = Boolean(month) && today < monthEnd(month);
  const start = month ? `${month}-01` : addDays(today, -(want - 1));
  const end = month && !partial ? monthEnd(month) : today;
  const days = month ? Number(end.slice(8)) : want;
  const prevMonth = month ? addMonths(month, -1) : '';
  const prevStart = month ? `${prevMonth}-01` : addDays(start, -days);
  const prevLast = month ? monthEnd(prevMonth) : addDays(start, -1);
  const prevEnd = partial && addDays(prevStart, days - 1) < prevLast ? addDays(prevStart, days - 1) : prevLast;
  const dated = rows.filter((r) => r.createdDay);
  const oldest = dated.reduce((m, r) => (r.createdDay < m ? r.createdDay : m), today);
  // Хязгаарт хүрсэн бол ачаалсан хамгийн хуучин өдөр (тэр өдөр ч дутуу байж болно) хугацааны эхнээс хойш байвал дутуу
  const covers = (from) => !capped || oldest < from;
  const period = dated.filter((r) => r.createdDay >= start && r.createdDay <= end);
  const prev = dated.filter((r) => r.createdDay >= prevStart && r.createdDay <= prevEnd);

  // Ирсэн захиалга: ≤ 31 хоногт өдрөөр, түүнээс урт бол 7 хоногоор (сүүлийнх нь өнөөдрөөр дуусна)
  const step = days > 31 ? 7 : 1;
  const buckets = [];
  for (let to = end; to >= start; to = addDays(to, -step)) {
    const from = step === 1 ? to : (addDays(to, -(step - 1)) < start ? start : addDays(to, -(step - 1)));
    buckets.unshift({ from, to, online: 0, web: 0 });
  }
  for (const r of period) {
    const bk = buckets.find((x) => r.createdDay >= x.from && r.createdDay <= x.to);
    if (bk) bk[r.online ? 'online' : 'web']++;
  }

  const status = { confirmed: 0, pending: 0, expired: 0, cancelled: 0, unknown: 0 };
  for (const r of period) status[r.state]++;
  const known = status.confirmed + status.pending + status.expired + status.cancelled;
  const unknownIds = [...new Set(period.filter((r) => r.online && r.state === 'unknown' && !r.missing && UB_ID_RE.test(r.ubId)).map((r) => r.ubId))];

  // Ирэх 14 хоногийн цаг (ачаалсан бүх мөрөөс, хугацааны шүүлтээс үл хамаарна); цуцлагдсан, төлөөгүйг тоолохгүй
  const upcoming = Array.from({ length: 14 }, (_, i) => ({ day: addDays(today, i), count: 0 }));
  for (const r of rows) {
    if (!isDay(r.date) || r.state === 'cancelled' || r.state === 'expired') continue;
    const u = upcoming.find((x) => x.day === r.date);
    if (u) u.count++;
  }

  const withDoctor = period.filter((r) => r.doctor);
  const pay = Object.fromEntries(Object.keys(PAY_KINDS).map((k) => [k, { n: 0, sum: 0 }]));
  for (const r of period) {
    const k = payKind(r);
    if (k) { pay[k].n++; pay[k].sum += r.amount; }
  }
  const confirmed = status.confirmed;
  return {
    today, start, end, days, step, month,
    // Хугацааны нэр: «30 хоногт» / «12-р сард»; өмнөх нь «өмнөх 30 хоногт» / «11-р сарын эхний 28 хоногт»
    per: month ? `${monthName(month)}д` : `${days} хоногт`,
    prevPer: month ? (partial ? `${monthName(prevMonth)}ын эхний ${days} хоногт` : `${monthName(prevMonth)}д`) : `өмнөх ${days} хоногт`,
    complete: covers(start),
    total: period.length,
    online: period.filter((r) => r.online).length,
    web: period.filter((r) => !r.online).length,
    prev: covers(prevStart) ? prev.length : null,
    buckets,
    status, known,
    cancelRate: known ? status.cancelled / known : null,
    expiredRate: known ? status.expired / known : null,
    unknownIds,
    upcoming,
    next7: upcoming.slice(0, 7).reduce((s, x) => s + x.count, 0),
    services: ranked(period, 'service'),
    doctors: ranked(withDoctor, 'doctor'),
    noDoctor: period.length - withDoctor.length,
    confirmed,
    pay,
    // Орсон мөнгө = төлсөн + төлсөн ч цуцлагдсан (буцаан олгоогүй); захиалсан нийт = бүх онлайн мөрийн дүн
    received: pay.paid.sum + pay.refund.sum,
    receivedN: pay.paid.n + pay.refund.n,
    booked: Object.values(pay).reduce((a, x) => a + x.sum, 0),
  };
}

/** Тоо ширхгийн тэнхлэг: бүхэл алхам 1·2·5×10ⁿ, ≤ 5 шугам */
export function niceScale(max) {
  if (!(max > 0)) return { max: 4, step: 1 };
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw);
  return { max: Math.ceil(max / step) * step, step };
}
