/**
 * «Онлайн үзлэг» — Google-ийн REST хүсэлтийн нимгэн давхарга (google-oauth.js, calendar.js, meet.js, mailer.js хуваалцана).
 * Гадны сангүй: `fetch`-ийг тарьж өгнө (тест хуурамч Google-тэй, сүлжээгүй ажиллана).
 *
 * Алдаа = `GoogleError`: `kind` (тогтмол ангилал) + `status` (HTTP) + `reason` (Google-ийн богино КОД — invalid_grant,
 * rateLimitExceeded г.м.). Google-ийн алдааны МЕССЕЖИЙГ хэзээ ч авахгүй: дотор нь и-мэйл хаяг (буруу зочин г.м.) орж болно —
 * лог, хариу, Firestore-д зөвхөн код явна. Token, хүсэлтийн биеийг логлохгүй.
 */

export const GOOGLE_TIMEOUT_MS = 12_000;

export class GoogleError extends Error {
  /**
   * @param {'network'|'timeout'|'http'|'bad_response'|'not_configured'|'not_connected'|'reconnect'} kind
   * @param {{ status?: number, reason?: string }} [info]
   */
  constructor(kind, info = {}) {
    super(`GOOGLE_${kind}${info.status ? `_${info.status}` : ''}${info.reason ? `_${info.reason}` : ''}`);
    this.name = 'GoogleError';
    this.kind = kind;
    this.status = info.status ?? 0;
    this.reason = info.reason ?? '';
  }
}

/**
 * Google хүсэлтийг ТОДОРХОЙ хүлээж аваагүй юу — тэгвэл юу ч үүсээгүй, өөрчлөгдөөгүй, юу ч илгээгдээгүй. Бусад (timeout, network,
 * 5xx, ойлгомжгүй хариу) = ТОДОРХОЙГҮЙ: хүсэлт биелсэн байж болно, тиймээс эхлээд уншиж шалгана.
 */
export const refusedByGoogle = (e) => e instanceof GoogleError
  && (['not_configured', 'not_connected', 'reconnect'].includes(e.kind) || (e.kind === 'http' && e.status >= 400 && e.status < 500));

/**
 * ЗАХИДАЛ (Gmail) яваагүй нь тодорхой юу: хүсэлт гараагүй (буруу өгөгдөл; token авч чадсангүй = `unsent`, доорх withToken) эсвэл Google
 * татгалзсан (4xx). Үгүй бол явсан БАЙЖ БОЛНО: календариас ялгаатай нь үүнийг уншиж шалгах, давхардлаас хамгаалах арга Gmail-д байхгүй.
 */
export const notSent = (e) => e instanceof TypeError || Boolean(e && e.unsent) || refusedByGoogle(e);

/** Алдааны богино код (лог, админ, хадгалалтад): `http_403_quotaExceeded`, `reconnect_invalid_grant`, `timeout` … — мессежгүй */
export const googleCode = (e) => `${e.kind}${e.status ? `_${e.status}` : ''}${e.reason ? `_${e.reason}` : ''}`;

const CODE = /^[A-Za-z][A-Za-z0-9_.]{1,60}$/;

/**
 * Google-ийн алдааны хариунаас богино код (OAuth: `{ error: 'invalid_grant' }`; Calendar, Gmail: `{ error: { errors: [{ reason }] } }`;
 * шинэ API-ууд — Meet: `{ error: { status, details: [{ reason: 'SERVICE_DISABLED' }] } }`)
 */
export function reasonOf(json) {
  const e = json && typeof json === 'object' ? json.error : null;
  const first = (list) => (Array.isArray(list) ? list.map((x) => x && x.reason).find((r) => typeof r === 'string' && r) : '');
  const pick = typeof e === 'string' ? e
    : e && typeof e === 'object' ? first(e.errors) || first(e.details) || e.status || ''
      : '';
  return typeof pick === 'string' && CODE.test(pick) ? pick : '';
}

/**
 * Нэг хүсэлт. 2xx → `{ status, json }` (биегүй / JSON биш бол json = null). Бусад → GoogleError('http').
 * @param {typeof fetch} fetchImpl
 * @param {string} url
 * @param {{ method?: string, headers?: Record<string, string>, body?: string, timeoutMs?: number }} [init]
 */
export async function googleFetch(fetchImpl, url, init = {}) {
  let res;
  try {
    res = await fetchImpl(url, {
      method: init.method ?? 'GET',
      headers: init.headers,
      body: init.body,
      redirect: 'error',
      signal: AbortSignal.timeout(init.timeoutMs ?? GOOGLE_TIMEOUT_MS),
    });
  } catch (e) {
    throw new GoogleError(e && (e.name === 'TimeoutError' || e.name === 'AbortError') ? 'timeout' : 'network');
  }
  let json = null;
  try {
    const text = await res.text();
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) throw new GoogleError('http', { status: res.status, reason: reasonOf(json) });
  return { status: res.status, json };
}

/**
 * Bearer token-той дуудлага (Calendar, Meet, Gmail). 401 = token хүчингүй (жишээ нь өөр instance холболтыг салгаад дахин холбосон,
 * энэ instance-ийн санах ойд хуучин token үлдсэн) → ШИНЭ token аваад НЭГ удаа давтана. 401 дээр Google хүсэлтийг гүйцэтгээгүй
 * тул давтахад давхар урилга / захидал явахгүй. Token авах үеийн алдаа (Google, сан) `unsent` тэмдэгтэй гарна: хүсэлт өөрөө гараагүй.
 * @template T
 * @param {(opts?: { fresh?: boolean }) => Promise<string>} getAccessToken
 * @param {(token: string) => Promise<T>} call
 * @returns {Promise<T>}
 */
export async function withToken(getAccessToken, call) {
  const token = async (opts) => {
    try {
      return await getAccessToken(opts);
    } catch (e) {
      throw Object.assign(e instanceof Error ? e : new Error('token'), { unsent: true });
    }
  };
  const first = await token();
  try {
    return await call(first);
  } catch (e) {
    if (!(e instanceof GoogleError && e.kind === 'http' && e.status === 401)) throw e;
    return call(await token({ fresh: true }));
  }
}

/** Bearer толгойтой JSON хүсэлт (Calendar, Meet, Gmail) */
export function bearerJson(token, body) {
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json; charset=utf-8';
  return { headers, body: body === undefined ? undefined : JSON.stringify(body) };
}
