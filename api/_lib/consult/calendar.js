/**
 * «Онлайн үзлэг» — Google Calendar-ийн тэмдэглэл, илгээх хаягийн ҮНДСЭН календарьт: Meet өрөө ба түүнд орох хүмүүсийн жагсаалт.
 *
 * Google ХЭНД Ч ЗАХИДАЛ ИЛГЭЭХГҮЙ (`QUIET`). Эзэмшигчийн шийдвэр (2026-12-29): хүнд зөвхөн манай загвартай захидал очно — урилга
 * (invite-mail.js), цуцлагдсан, өөр эмчид шилжсэн мэдэгдэл (notice-mail.js). Тэмдэглэл өөрөө гурван зүйлд хэрэгтэй:
 *   · Google Meet холбоосыг Google үүсгэнэ (conferenceDataVersion=1);
 *   · жагсаалтад байгаа Google хаяг зөвшөөрөл хүлээлгүй орно. Амьд туршилт (2026-12-29): захидалгүй нэмсэн зочин шууд орсон, жагсаалтаас
 *     хасмагц «Ask to join» болсон;
 *   · бүх үзлэг илгээх хаягийн календарьт нэг дор харагдана.
 * Зочны ӨӨРИЙНХ нь календарьт харагдах эсэхэд найдахгүй: тэр хүний тохиргооноос хамаарна, `none` үед зарим хүнд огт харагдахгүй байж болохыг
 * Google өөрөө анхааруулдаг.
 *
 * Тэмдэглэлийн `id`-г БИД өгнө: ижил id-аар дахин үүсгэхэд Google 409 буцаана → байгаа тэмдэглэлийг уншиж буцаана. АНХААР: Google
 * id-ийн давхцлыг ЗААВАЛ илрүүлнэ гэж баталдаггүй (тархсан систем) — 409 бол нэмэлт хамгаалалт л. Үр дүн нь тодорхойгүй хүсэлтийг
 * дахин оролдохын ӨМНӨ read()-ээр шалгана (admin-api.js → test-check, runner.js).
 *
 * Гарын үсэг (`sig`): тэмдэглэл ямар БАРИМТААР (цаг, эмч, зочид) үүссэнийг тэмдэглэлийн өөрийнх нь далд талбарт (зөвхөн энэ апп
 * уншина) үлдээнэ. Үр дүн нь тодорхойгүй болсон хүсэлтийг дараа уншихад «хүссэнээр болсон уу» гэдгийг үүгээр мэднэ.
 *
 * Зочид бие биеийнхээ хаягийг харахгүй, өөр хүн урьж, тэмдэглэлийг өөрчилж чадахгүй. Тайлбарт өвчний мэдээлэл орохгүй
 * (texts.js). Token-ийг дуудагч (google-oauth.js getAccessToken) өгнө; энд юу ч логлохгүй, юу ч хадгалахгүй.
 */
import { bearerJson, GoogleError, googleFetch, withToken } from './google-http.js';
import { CONSULT_TZ } from './texts.js';

export const CALENDAR_EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
/** Үүсгэх, өөрчлөх, цуцлах хүсэлт БҮРД: Google зочдод захидал илгээхгүй (өгөхгүй бол өөрийнхөөрөө илгээж болно) */
const QUIET = 'sendUpdates=none';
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
 * урьдчилж бүртгэсэн мөр «үүссэн эсэх тодорхойгүй» хэвээр үлдэнэ — аюулгүй тал.
 */
export const INSERT_BUDGET_MS = 15_000;
/** Meet холбоосыг дахин унших НЭГ хүсэлтийн хугацаа (үндсэн хүсэлтийнхээс богино: тэмдэглэл аль хэдийн үүссэн) */
export const MEET_POLL_TIMEOUT_MS = 4_000;
const MEET_LINK = /^https:\/\/meet\.google\.com\/[a-z0-9-]{6,40}$/;

const SIG = /^[0-9a-f]{8,64}$/;
const emailOf = (a) => (a && typeof a.email === 'string' ? a.email.toLowerCase() : '');

/** Үүсгэх, өөрчлөх хоёуланд ижил хэсэг: гарчиг, тайлбар, цаг, тэмдэглэгээ */
function facts(v) {
  if (!Number.isFinite(v.startMs) || !Number.isFinite(v.endMs) || v.endMs <= v.startMs) throw new TypeError('consult: буруу цаг');
  if (!Array.isArray(v.guests) || v.guests.length < 1 || v.guests.length > 4) throw new TypeError('consult: буруу зочид');
  if (v.sig !== undefined && (typeof v.sig !== 'string' || !SIG.test(v.sig))) throw new TypeError('consult: буруу гарын үсэг');
  return {
    summary: v.title,
    description: v.description,
    start: { dateTime: new Date(v.startMs).toISOString(), timeZone: CONSULT_TZ },
    end: { dateTime: new Date(v.endMs).toISOString(), timeZone: CONSULT_TZ },
    extendedProperties: { private: { skinaidConsult: v.kind === 'test' ? 'test' : 'visit', ...(v.sig ? { skinaidSig: v.sig } : {}) } },
  };
}
/** `optional: false` — эс бөгөөс Google зарим зочинд «Таны оролцоо заавал биш» гэж харуулна (2026-12-27-ны туршилт) */
const guest = (email) => ({ email, optional: false });

/**
 * Календарийн тэмдэглэлийн бие (цэвэр функц).
 * @param {{ id: string, requestId: string, title: string, description: string, startMs: number, endMs: number,
 *   guests: string[], kind?: 'visit'|'test', sig?: string }} v
 */
export function buildConsultEvent(v) {
  if (!isEventId(v.id) || !isEventId(v.requestId)) throw new TypeError('consult: буруу тэмдэглэлийн id');
  return {
    id: v.id,
    ...facts(v),
    attendees: v.guests.map(guest),
    guestsCanInviteOthers: false,
    guestsCanSeeOtherGuests: false,
    guestsCanModify: false,
    // Илгээх хаягийн календарийг өөр хүнтэй хуваалцсан байсан ч дэлгэрэнгүйг (үйлчлүүлэгчийн нэр) харуулахгүй
    visibility: 'private',
    conferenceData: { createRequest: { requestId: v.requestId, conferenceSolutionKey: { type: 'hangoutsMeet' } } },
  };
}

/**
 * Байгаа тэмдэглэлийг өөрчлөх бие (цаг шилжсэн, эмч / хаяг солигдсон). Meet холбоос ХЭВЭЭР үлдэнэ (conferenceData өгөхгүй).
 * Google зочдын жагсаалтыг БҮТНЭЭР нь сольдог тул одоогийнхоос нь: хэвээр үлдэх зочин = байгаа бичлэгээрээ («ирнэ» гэсэн хариу нь
 * алга болохгүй). Хасагдсан хүн уулзалтад зөвшөөрөлгүй орж чадахаа болино.
 * @param {{ title: string, description: string, startMs: number, endMs: number, guests: string[], sig: string }} v
 * @param {object[]} attendees тэмдэглэл дэх одоогийн зочид (read() → attendees)
 */
export function buildConsultChange(v, attendees) {
  const now = Array.isArray(attendees) ? attendees.filter((a) => emailOf(a)) : [];
  const want = v.guests.map((e) => e.toLowerCase());
  return {
    ...facts(v),
    attendees: [
      ...now.filter((a) => a.organizer === true || a.self === true || want.includes(emailOf(a))),
      ...v.guests.filter((e) => !now.some((a) => emailOf(a) === e.toLowerCase())).map(guest),
    ],
  };
}

/** Тэмдэглэлийн далд талбар дахь гарын үсэг (байхгүй / буруу хэлбэртэй = '') */
export function sigOf(event) {
  const s = event && event.extendedProperties && event.extendedProperties.private ? event.extendedProperties.private.skinaidSig : '';
  return typeof s === 'string' && SIG.test(s) ? s : '';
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
     * Тэмдэглэлийн одоогийн байдал (Meet холбоос хожуу үүссэн эсэх, өмнөх хүсэлт биелсэн эсэх). Байхгүй (404) бол `found: false`.
     * @returns {Promise<{ found: boolean, cancelled: boolean, meet: { link: string, state: string }, sig: string, attendees: object[] }>}
     */
    async read(id) {
      let saved;
      try {
        saved = await get(id);
      } catch (e) {
        if (e instanceof GoogleError && e.kind === 'http' && e.status === 404) return { found: false, cancelled: false, meet: { link: '', state: 'none' }, sig: '', attendees: [] };
        throw e;
      }
      // 2xx боловч бие нь уншигдаагүй / өөр тэмдэглэл: «Meet үүсээгүй» гэж ДҮГНЭХГҮЙ — тодорхойгүй (дуудагч дахин оролдоно)
      if (!saved || typeof saved !== 'object' || saved.id !== id) throw new GoogleError('bad_response');
      return { found: true, cancelled: saved.status === 'cancelled', meet: meetOf(saved), sig: sigOf(saved), attendees: Array.isArray(saved.attendees) ? saved.attendees : [] };
    },

    /**
     * Байгаа тэмдэглэлийг өөрчилнө (buildConsultChange) — Meet холбоос хэвээр.
     * Алдааны утга insert()-тэй ижил: 4xx = өөрчлөгдөөгүй нь тодорхой, бусад = тодорхойгүй (дуудагч read()-ээр шалгана).
     * @returns {Promise<{ meet: { link: string, state: string } }>}
     */
    async patch(id, change) {
      const saved = (await call(`${one(id)}?${QUIET}`, 'PATCH', change)).json;
      if (!saved || typeof saved !== 'object' || saved.id !== id || saved.status === 'cancelled') throw new GoogleError('bad_response');
      return { meet: meetOf(saved) };
    },

    /**
     * Meet холбоосгүй үлдсэн тэмдэглэлд холбоосыг Google-ээс ДАХИН хүснэ. `requestId` нь өмнөхөөс өөр байх ёстой: ижил дугаартай
     * хүсэлтийг Google үл тооно.
     * @returns {Promise<{ meet: { link: string, state: string } }>}
     */
    async askMeet(id, requestId) {
      if (!isEventId(requestId)) throw new TypeError('consult: буруу хүсэлтийн дугаар');
      const change = { conferenceData: { createRequest: { requestId, conferenceSolutionKey: { type: 'hangoutsMeet' } } } };
      const saved = (await call(`${one(id)}?conferenceDataVersion=1&${QUIET}`, 'PATCH', change)).json;
      if (!saved || typeof saved !== 'object' || saved.id !== id || saved.status === 'cancelled') throw new GoogleError('bad_response');
      return { meet: meetOf(saved) };
    },

    /**
     * Тэмдэглэл үүсгэнэ. Ижил id байвал (409) байгааг нь буцаана — `created: false`.
     * Meet холбоос «pending» бол хэдэн удаа дахин уншина (уншилт бүтэлгүйтвэл «pending» хэвээр буцна — алдаа шидэхгүй;
     * эхэлснээс INSERT_BUDGET_MS өнгөрсөн бол уншихгүй).
     * Алдаа шидсэн бол: GoogleError http 4xx, not_configured / not_connected / reconnect = юу ч ҮҮСЭЭГҮЙ нь тодорхой (Google
     * татгалзсан эсвэл хүсэлт гараагүй); бусад (timeout, network, 5xx, bad_response) = үүссэн эсэх ТОДОРХОЙГҮЙ — дуудагч
     * ЭХЛЭЭД read()-ээр шалгана (шууд дахин үүсгэхгүй: 409 баталгаа биш). 409-ийн дараах уншилтын алдаа ҮРГЭЛЖ «тодорхойгүй».
     * @param {ReturnType<typeof buildConsultEvent>} event
     * @param {{ startedAt?: number }} [opts] startedAt = дуудагчийн хүсэлт эхэлсэн цаг (мс) — хугацааны төсвийг тэрнээс тоолно
     * @returns {Promise<{ created: boolean, cancelled: boolean, id: string, meet: { link: string, state: string }, htmlLink: string, sig: string }>}
     *   cancelled = ижил id-тай тэмдэглэл урьд нь цуцлагдсан (Google id-г дахин ашиглуулахгүй) — дуудагч шийднэ
     *   sig = Google-д байгаа тэмдэглэлийн гарын үсэг (`created: false` үед өмнөх оролдлогынх — хүссэнээс өөр байж болно)
     */
    async insert(event, opts = {}) {
      const startedAt = Number.isFinite(opts.startedAt) ? opts.startedAt : now();
      let created = true;
      let saved;
      try {
        saved = (await call(`${CALENDAR_EVENTS_URL}?conferenceDataVersion=1&${QUIET}`, 'POST', event)).json;
      } catch (e) {
        if (!(e instanceof GoogleError && e.kind === 'http' && e.status === 409)) throw e;
        created = false;
        try {
          saved = await get(event.id);
        } catch (e2) {
          // 409 = тэмдэглэл БИЙ (өмнөх оролдлогоор үүссэн байж болно). Түүнийг уншиж чадаагүйг «юу ч үүсээгүй» гэж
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
          // Тэмдэглэл аль хэдийн үүссэн — дахин уншиж чадаагүйг «үүсээгүй» гэж ХЭЗЭЭ Ч мэдээлэхгүй.
          // Meet холбоос «pending» хэвээр буцна; дуудагч дараа read()-ээр дахин уншина.
          break;
        }
        if (!again || typeof again !== 'object' || again.id !== event.id) break;
        saved = again;
        meet = meetOf(saved);
      }
      return { created, cancelled: saved.status === 'cancelled', id: event.id, meet, htmlLink: typeof saved.htmlLink === 'string' && /^https:\/\/www\.google\.com\/calendar\//.test(saved.htmlLink) ? saved.htmlLink : '', sig: sigOf(saved) };
    },

    /**
     * Тэмдэглэлийг устгана: зочдын календариас ч алга болно (хүнд хэлэх нь манай захидлын үүрэг).
     *   · `gone` (410) = аль хэдийн устсан — цуцлагдсан гэж үзнэ.
     *   · `missing` (404) = Google-д ийм тэмдэглэл АЛГА: хэзээ ч үүсээгүй ЭСВЭЛ хараахан харагдаагүй (хугацаа нь хэтэрсэн
     *     хүсэлт Google талд хожуу биелж болно). Дуудагч «цуцалсан» гэж БҮҮ тэмдэглэ — хожуу үүссэн тэмдэглэлийг цуцлах зам хаагдана.
     * @param {string} id
     * @returns {Promise<{ gone: boolean, missing: boolean }>}
     */
    async cancel(id) {
      try {
        await call(`${one(id)}?${QUIET}`, 'DELETE');
        return { gone: false, missing: false };
      } catch (e) {
        if (e instanceof GoogleError && e.kind === 'http' && e.status === 410) return { gone: true, missing: false };
        if (e instanceof GoogleError && e.kind === 'http' && e.status === 404) return { gone: false, missing: true };
        throw e;
      }
    },
  };
}
