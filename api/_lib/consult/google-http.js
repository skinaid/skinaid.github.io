/**
 * «Онлайн үзлэг» — Google-ийн REST хүсэлтийн нимгэн давхарга (google-oauth.js, calendar.js, mailer.js хуваалцана).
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

const CODE = /^[A-Za-z][A-Za-z0-9_.]{1,60}$/;

/** Google-ийн алдааны хариунаас богино код (OAuth: `{ error: 'invalid_grant' }`; API: `{ error: { errors: [{ reason }], status } }`) */
export function reasonOf(json) {
  const e = json && typeof json === 'object' ? json.error : null;
  const pick = typeof e === 'string' ? e
    : e && typeof e === 'object' ? (Array.isArray(e.errors) && e.errors[0] && e.errors[0].reason) || e.status || ''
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
 * Bearer token-той дуудлага (Calendar, Gmail). 401 = token хүчингүй (жишээ нь өөр instance холболтыг салгаад дахин холбосон,
 * энэ instance-ийн санах ойд хуучин token үлдсэн) → ШИНЭ token аваад НЭГ удаа давтана. 401 дээр Google хүсэлтийг гүйцэтгээгүй
 * тул давтахад давхар урилга / захидал явахгүй.
 * @template T
 * @param {(opts?: { fresh?: boolean }) => Promise<string>} getAccessToken
 * @param {(token: string) => Promise<T>} call
 * @returns {Promise<T>}
 */
export async function withToken(getAccessToken, call) {
  const token = await getAccessToken();
  try {
    return await call(token);
  } catch (e) {
    if (!(e instanceof GoogleError && e.kind === 'http' && e.status === 401)) throw e;
    return call(await getAccessToken({ fresh: true }));
  }
}

/** Bearer толгойтой JSON хүсэлт (Calendar, Gmail) */
export function bearerJson(token, body) {
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json; charset=utf-8';
  return { headers, body: body === undefined ? undefined : JSON.stringify(body) };
}
