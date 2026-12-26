/**
 * «Онлайн үзлэг» — Google Calendar-ийн урилга (илгээх хаягийн ҮНДСЭН календарьт; өөр календарь бол «хэнээс» өөрчлөгдөнө).
 *
 * `events.insert` (conferenceDataVersion=1 → Google Meet холбоосыг Google өөрөө үүсгэнэ; sendUpdates=all → зочин бүрт
 * урилгын захидлыг Google өөрөө илгээнэ). Тэмдэглэлийн `id`-г БИД өгнө: ижил id-аар дахин илгээхэд Google 409 буцаана →
 * байгаа тэмдэглэлийг уншиж буцаана. АНХААР: Google id-ийн давхцлыг ЗААВАЛ илрүүлнэ гэж баталдаггүй (тархсан систем) — 409 бол
 * нэмэлт хамгаалалт л. Үр дүн нь тодорхойгүй илгээлтийг дахин оролдохын ӨМНӨ read()-ээр шалгана (admin-api.js → test-check).
 *
 * Зочид бие биеийнхээ хаягийг харахгүй, өөр хүн урьж, тэмдэглэлийг өөрчилж чадахгүй. Тайлбарт өвчний мэдээлэл орохгүй
 * (texts.js). Token-ийг дуудагч (google-oauth.js getAccessToken) өгнө; энд юу ч логлохгүй, юу ч хадгалахгүй.
 */
import { bearerJson, GoogleError, googleFetch, withToken } from './google-http.js';
import { CONSULT_TZ } from './texts.js';

export const CALENDAR_EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
/** Google-ийн шаардлага: base32hex (a–v, 0–9), 5–1024 тэмдэгт. Бид 5–64-т барина */
export const EVENT_ID = /^[a-v0-9]{5,64}$/;
/** Мөр биш утгыг (undefined → «undefined» гэх мэт) regex өөрөө мөр болгож тааруулчихдаг тул төрлийг эхэлж шалгана */
export const isEventId = (v) => typeof v === 'string' && EVENT_ID.test(v);
/** Meet холбоос үүсэх нь хааяа хойшилдог («pending») — ийм үед хэдэн удаа дахин уншина */
export const MEET_POLLS = 3;
export const MEET_POLL_MS = 1000;
/**
 * insert(): эхэлснээс (дуудагч `startedAt`-аар хүсэлтийнхээ эхлэлийг өгвөл тэрнээс) хойш энэ хугацаа өнгөрвөл Meet холбоосыг
 * хүлээж дахин УНШИХГҮЙ — «pending» гэж буцааж, дуудагч дараа read()-ээр уншина. Зорилго: функцийн 30 секундэд ИХЭВЧЛЭН багтах.
 * Бүрэн баталгаа биш (token авах, үүсгэх хүсэлт тус бүр 12 с хүртэл хүлээж болно): багтаагүй бол функц тасарч, дуудагчийн
 * урьдчилж бүртгэсэн мөр «илгээсэн эсэх тодорхойгүй» хэвээр үлдэнэ — аюулгүй тал.
 */
export const INSERT_BUDGET_MS = 15_000;
/** Meet холбоосыг дахин унших НЭГ хүсэлтийн хугацаа (үндсэн хүсэлтийнхээс богино: урилга аль хэдийн явсан) */
export const MEET_POLL_TIMEOUT_MS = 4_000;
const MEET_LINK = /^https:\/\/meet\.google\.com\/[a-z0-9-]{6,40}$/;

/**
 * Календарийн тэмдэглэлийн бие (цэвэр функц).
 * @param {{ id: string, requestId: string, title: string, description: string, startMs: number, endMs: number,
 *   guests: string[], kind?: 'visit'|'test' }} v
 */
export function buildConsultEvent(v) {
  if (!isEventId(v.id) || !isEventId(v.requestId)) throw new TypeError('consult: буруу тэмдэглэлийн id');
  if (!Number.isFinite(v.startMs) || !Number.isFinite(v.endMs) || v.endMs <= v.startMs) throw new TypeError('consult: буруу цаг');
  if (!Array.isArray(v.guests) || v.guests.length < 1 || v.guests.length > 4) throw new TypeError('consult: буруу зочид');
  return {
    id: v.id,
    summary: v.title,
    description: v.description,
    start: { dateTime: new Date(v.startMs).toISOString(), timeZone: CONSULT_TZ },
    end: { dateTime: new Date(v.endMs).toISOString(), timeZone: CONSULT_TZ },
    attendees: v.guests.map((email) => ({ email })),
    guestsCanInviteOthers: false,
    guestsCanSeeOtherGuests: false,
    guestsCanModify: false,
    // Илгээх хаягийн календарийг өөр хүнтэй хуваалцсан байсан ч дэлгэрэнгүйг (үйлчлүүлэгчийн нэр) харуулахгүй
    visibility: 'private',
    extendedProperties: { private: { skinaidConsult: v.kind === 'test' ? 'test' : 'visit' } },
    conferenceData: { createRequest: { requestId: v.requestId, conferenceSolutionKey: { type: 'hangoutsMeet' } } },
  };
}

/**
 * Тэмдэглэлээс Meet-ийн мэдээлэл.
 * @returns {{ link: string, state: 'ready'|'pending'|'failed'|'none' }}
 */
export function meetOf(event) {
  const e = event && typeof event === 'object' ? event : {};
  const cd = e.conferenceData && typeof e.conferenceData === 'object' ? e.conferenceData : null;
  const video = cd && Array.isArray(cd.entryPoints) ? cd.entryPoints.find((p) => p && p.entryPointType === 'video') : null;
  const raw = typeof e.hangoutLink === 'string' && e.hangoutLink ? e.hangoutLink : video && typeof video.uri === 'string' ? video.uri : '';
  const link = MEET_LINK.test(raw) ? raw : '';
  if (link) return { link, state: 'ready' };
  const code = cd && cd.createRequest && cd.createRequest.status ? cd.createRequest.status.statusCode : '';
  return { link: '', state: code === 'pending' ? 'pending' : code === 'failure' ? 'failed' : 'none' };
}

/**
 * @param {{ getAccessToken: (opts?: { fresh?: boolean }) => Promise<string>, fetchImpl?: typeof fetch,
 *   sleep?: (ms: number) => Promise<void>, now?: () => number, pollTimeoutMs?: number }} deps
 */
export function createCalendar(deps) {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const now = deps.now ?? Date.now;
  const pollTimeoutMs = deps.pollTimeoutMs ?? MEET_POLL_TIMEOUT_MS;
  const one = (id) => {
    if (!isEventId(id)) throw new TypeError('consult: буруу тэмдэглэлийн id');
    return `${CALENDAR_EVENTS_URL}/${id}`;
  };

  const call = (url, method, body, timeoutMs) => withToken(deps.getAccessToken, (token) => googleFetch(fetchImpl, url, { method, timeoutMs, ...bearerJson(token, body) }));
  const get = async (id, timeoutMs) => (await call(one(id), 'GET', undefined, timeoutMs)).json;

  return {
    get,

    /**
     * Тэмдэглэлийн одоогийн байдал (Meet холбоос хожуу үүссэн эсэхийг шалгахад). Байхгүй (404) бол `found: false`.
     * @returns {Promise<{ found: boolean, cancelled: boolean, meet: { link: string, state: string } }>}
     */
    async read(id) {
      let saved;
      try {
        saved = await get(id);
      } catch (e) {
        if (e instanceof GoogleError && e.kind === 'http' && e.status === 404) return { found: false, cancelled: false, meet: { link: '', state: 'none' } };
        throw e;
      }
      // 2xx боловч бие нь уншигдаагүй / өөр тэмдэглэл: «Meet үүсээгүй» гэж ДҮГНЭХГҮЙ — тодорхойгүй (дуудагч дахин оролдоно)
      if (!saved || typeof saved !== 'object' || saved.id !== id) throw new GoogleError('bad_response');
      return { found: true, cancelled: saved.status === 'cancelled', meet: meetOf(saved) };
    },

    /**
     * Тэмдэглэл үүсгэж, зочдод урилга илгээнэ. Ижил id байвал (409) байгааг нь буцаана — `created: false`.
     * Meet холбоос «pending» бол хэдэн удаа дахин уншина (уншилт бүтэлгүйтвэл «pending» хэвээр буцна — алдаа шидэхгүй;
     * эхэлснээс INSERT_BUDGET_MS өнгөрсөн бол уншихгүй).
     * Алдаа шидсэн бол: GoogleError http 4xx, not_configured / not_connected / reconnect = юу ч ИЛГЭЭГДЭЭГҮЙ нь тодорхой (Google
     * татгалзсан эсвэл хүсэлт гараагүй); бусад (timeout, network, 5xx, bad_response) = илгээгдсэн эсэх ТОДОРХОЙГҮЙ — дуудагч
     * ЭХЛЭЭД read()-ээр шалгана (шууд дахин илгээхгүй: 409 баталгаа биш). 409-ийн дараах уншилтын алдаа ҮРГЭЛЖ «тодорхойгүй».
     * @param {ReturnType<typeof buildConsultEvent>} event
     * @param {{ startedAt?: number }} [opts] startedAt = дуудагчийн хүсэлт эхэлсэн цаг (мс) — хугацааны төсвийг тэрнээс тоолно
     * @returns {Promise<{ created: boolean, cancelled: boolean, id: string, meet: { link: string, state: string }, htmlLink: string }>}
     *   cancelled = ижил id-тай тэмдэглэл урьд нь цуцлагдсан (Google id-г дахин ашиглуулахгүй) — дуудагч шийднэ
     */
    async insert(event, opts = {}) {
      const startedAt = Number.isFinite(opts.startedAt) ? opts.startedAt : now();
      let created = true;
      let saved;
      try {
        saved = (await call(`${CALENDAR_EVENTS_URL}?conferenceDataVersion=1&sendUpdates=all`, 'POST', event)).json;
      } catch (e) {
        if (!(e instanceof GoogleError && e.kind === 'http' && e.status === 409)) throw e;
        created = false;
        try {
          saved = await get(event.id);
        } catch (e2) {
          // 409 = тэмдэглэл БИЙ (урилга өмнөх оролдлогоор явсан байж болно). Түүнийг уншиж чадаагүйг «юу ч илгээгдээгүй» гэж
          // ойлгогдох алдаагаар (4xx, холболт тасарсан / холбогдоогүй, өөр төрлийн алдаа) мэдээлж болохгүй → «тодорхойгүй»
          const unsure = e2 instanceof GoogleError
            && (e2.kind === 'timeout' || e2.kind === 'network' || e2.kind === 'bad_response' || (e2.kind === 'http' && e2.status >= 500));
          if (unsure) throw e2;
          throw new GoogleError('bad_response', { reason: 'conflict_unread' });
        }
      }
      if (!saved || typeof saved !== 'object' || saved.id !== event.id) throw new GoogleError('bad_response');
      let meet = meetOf(saved);
      for (let i = 0; i < MEET_POLLS && meet.state === 'pending' && now() - startedAt + MEET_POLL_MS < INSERT_BUDGET_MS; i += 1) {
        await sleep(MEET_POLL_MS);
        let again;
        try {
          again = await get(event.id, pollTimeoutMs);
        } catch {
          // Тэмдэглэл аль хэдийн үүсэж, урилга явсан — дахин уншиж чадаагүйг «илгээгдээгүй» гэж ХЭЗЭЭ Ч мэдээлэхгүй.
          // Meet холбоос «pending» хэвээр буцна; дуудагч дараа read()-ээр дахин уншина.
          break;
        }
        if (!again || typeof again !== 'object' || again.id !== event.id) break;
        saved = again;
        meet = meetOf(saved);
      }
      return { created, cancelled: saved.status === 'cancelled', id: event.id, meet, htmlLink: typeof saved.htmlLink === 'string' && /^https:\/\/www\.google\.com\/calendar\//.test(saved.htmlLink) ? saved.htmlLink : '' };
    },

    /**
     * Тэмдэглэлийг цуцална (зочдод цуцалсан мэдэгдэл очно).
     *   · `gone` (410) = аль хэдийн устсан — цуцлагдсан гэж үзнэ.
     *   · `missing` (404) = Google-д ийм тэмдэглэл АЛГА: хэзээ ч үүсээгүй ЭСВЭЛ хараахан харагдаагүй (хугацаа нь хэтэрсэн
     *     илгээлт Google талд хожуу биелж болно). Дуудагч «цуцалсан» гэж БҮҮ тэмдэглэ — хожуу үүссэн урилгыг цуцлах зам хаагдана.
     * @returns {Promise<{ gone: boolean, missing: boolean }>}
     */
    async cancel(id) {
      try {
        await call(`${one(id)}?sendUpdates=all`, 'DELETE');
        return { gone: false, missing: false };
      } catch (e) {
        if (e instanceof GoogleError && e.kind === 'http' && e.status === 410) return { gone: true, missing: false };
        if (e instanceof GoogleError && e.kind === 'http' && e.status === 404) return { gone: false, missing: true };
        throw e;
      }
    },
  };
}
