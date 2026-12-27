/**
 * «Онлайн үзлэг» — Google Meet уулзалтын НЭВТРЭХ ДҮРЭМ (Meet REST API v2). Заавал биш боломж: админы «Тохиргоо»-нд асаасан, эзэмшигч
 * нэмэлт зөвшөөрөл (SCOPE_MEET_SETTINGS) өгсөн үед л ажиллана.
 *
 * Яагаад: урилга авсан Google хаягаараа НЭВТРЭЭГҮЙ хүн Meet-д «орох хүсэлт» илгээдэг бөгөөд түүнийг зөвхөн зохион байгуулагч (илгээх
 * хаяг) зөвшөөрнө. Эмнэлгийн илгээх хаяг уулзалтад ордоггүй тул тэр хүн хүлээсээр үлдэнэ (2026-12-27-ны туршилт). «Нээлттэй»
 * болговол холбоостой хүн хүлээлгүй орно — холбоосыг зөвхөн үйлчлүүлэгч, эмч хоёр авдаг.
 *
 * АНХААР: Google-ийн баримт бичигт энэ API хувийн (@gmail.com) хаягт ажиллах эсэхийг бичээгүй. Тиймээс алдаа = урилгад нөлөөлөхгүй,
 * админд анхааруулга л гарна; урилга өмнөх журмаараа («урилгатай хаяг шууд орно») хүчинтэй хэвээр.
 */
import { bearerJson, GoogleError, googleFetch, withToken } from './google-http.js';

export const MEET_SPACES_URL = 'https://meet.googleapis.com/v2/spaces';
export const MEET_TIMEOUT_MS = 6_000;
const LINK = /^https:\/\/meet\.google\.com\/([a-z0-9-]{6,40})$/;
const SPACE = /^spaces\/[A-Za-z0-9_-]{4,128}$/;

/** Meet холбоосоос уулзалтын код (буруу хэлбэртэй бол '') */
export const meetCode = (link) => (typeof link === 'string' && LINK.exec(link) ? LINK.exec(link)[1] : '');

/** @param {{ getAccessToken: (opts?: { fresh?: boolean }) => Promise<string>, fetchImpl?: typeof fetch }} deps */
export function createMeet(deps) {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const call = async (url, method, body) => (await withToken(deps.getAccessToken, (token) => googleFetch(fetchImpl, url, { method, timeoutMs: MEET_TIMEOUT_MS, ...bearerJson(token, body) }))).json;
  return {
    /**
     * Уулзалтыг «холбоостой хүн шууд орно» болгоно (аль хэдийн тийм бол өөрчлөхгүй). Давтахад аюулгүй.
     * @param {string} link https://meet.google.com/xxx-xxxx-xxx
     * @returns {Promise<{ changed: boolean }>} амжилтгүй бол GoogleError шиднэ
     */
    async open(link) {
      const code = meetCode(link);
      if (!code) throw new TypeError('consult: буруу Meet холбоос');
      const space = await call(`${MEET_SPACES_URL}/${code}`, 'GET');
      if (!space || typeof space.name !== 'string' || !SPACE.test(space.name)) throw new GoogleError('bad_response');
      if (space.config && space.config.accessType === 'OPEN') return { changed: false };
      const saved = await call(`https://meet.googleapis.com/v2/${space.name}?updateMask=config.accessType`, 'PATCH', { config: { accessType: 'OPEN' } });
      if (!saved || !saved.config || saved.config.accessType !== 'OPEN') throw new GoogleError('bad_response');
      return { changed: true };
    },
  };
}
