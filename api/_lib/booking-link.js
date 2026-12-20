/**
 * Messenger-ийн цаг захиалгын холбоос (v1): сайтын захиалгын хэсэг. `?svc=<slug>` нь эмчилгээний хуудасны slug
 * (assets/js/main.js SKINAID_PAGES.opt) — зөвхөн НИЙТЛЭГДСЭН хуудасны slug-ийг allowlist-ээр дамжуулна (tools/build.mjs →
 * generated/pages-knowledge.js; хуудас нийтлэгдэхэд автоматаар нэмэгдэнэ). `utm_source=messenger` — Messenger-ээс ирсэн
 * захиалгыг ялгах. Холбоосыг КОД нэмнэ, LLM бичихгүй (prompt.js дүрэм 6).
 */
import { CLINIC } from './clinic-facts.js';
import { PAGES } from './generated/pages-knowledge.js';

export const BOOKING_SVC_SLUGS = Object.freeze(PAGES.map((p) => p.slug));

/** @param {string} [slug] @param {readonly string[]} [allowed] */
export function bookingUrl(slug, allowed = BOOKING_SVC_SLUGS) {
  const u = new URL('/', CLINIC.origin);
  if (slug && /^[a-z0-9-]{1,60}$/.test(slug) && allowed.includes(slug)) u.searchParams.set('svc', slug);
  u.searchParams.set('utm_source', 'messenger');
  u.hash = 'contact';
  return u.toString();
}

/** UB Beauty-ийн үйлчилгээний id (ub-client.js-тэй ижил хэлбэр) ба Улаанбаатарын огноо */
const SERVICE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Жинхэнэ хуанлийн өдөр («2026-02-30» биш) */
export function isCalendarDay(v) {
  if (typeof v !== 'string' || !YMD_RE.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v;
}

/**
 * «Сул өдөр → сайт» (chatBooking 'site_test'): чатад харуулсан өдрийн холбоос — сайтын захиалгын хэсэг, ЗӨВХӨН үйлчилгээний id
 * ба өдөр (`?ub_service=<uuid>&day=<YYYY-MM-DD>&utm_source=messenger#contact`). Нэр, утас, ярианы id, захиалгын код — ямар ч
 * хувийн тодорхойлогч ХЭЗЭЭ Ч орохгүй. Сайт (assets/js/booking.js) хоёуланг нь одоогийн жагсаалт, мужаар дахин шалгаж, сул цагийг
 * ШИНЭЭР уншина — холбоос цаг барихгүй, баталгаа биш. Буруу id / огноо → null (дуудагч ажилтанд шилжүүлнэ).
 * @param {string} serviceId @param {string} day
 */
export function bookingDayUrl(serviceId, day) {
  const sid = typeof serviceId === 'string' ? serviceId.toLowerCase() : '';
  if (!SERVICE_ID_RE.test(sid) || !isCalendarDay(day)) return null;
  const u = new URL('/', CLINIC.origin);
  u.searchParams.set('ub_service', sid);
  u.searchParams.set('day', day);
  u.searchParams.set('utm_source', 'messenger');
  u.hash = 'contact';
  return u.toString();
}

/**
 * Хариуны иш → захиалгын маягтад урьдчилан сонгох хуудас: `page:<slug>`, эсвэл хуудастай холбоотой үйлчилгээ
 * `service:<id>` (хуудасны catalogIds). Ганц л хуудас таарвал slug, эс бөгөөс null (олон үйлчилгээ — сонголтыг хэрэглэгчид үлдээнэ).
 * @param {readonly string[]} sourceIds
 * @param {readonly { slug: string, catalogIds?: readonly string[] }[]} [pages]
 */
export function slugForSources(sourceIds, pages = PAGES) {
  const hit = new Set();
  for (const id of sourceIds || []) {
    const s = String(id);
    if (s.startsWith('page:')) {
      const slug = s.slice(5);
      if (pages.some((p) => p.slug === slug)) hit.add(slug);
    } else if (s.startsWith('service:')) {
      const sid = s.slice(8);
      for (const p of pages) if ((p.catalogIds || []).includes(sid)) hit.add(p.slug);
    }
  }
  return hit.size === 1 ? [...hit][0] : null;
}
