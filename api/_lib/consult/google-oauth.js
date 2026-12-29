/**
 * «Онлайн үзлэг» — урилга илгээх Google хаягийн ХОЛБОЛТ (OAuth 2.0 «web server» урсгал, гадны сангүй).
 *
 * Яагаад хэрэглэгчийн OAuth вэ: урилга ҮРГЭЛЖ эмнэлгийн нэг Google хаягаас (texts.js CONSULT_SENDER_EMAIL) явах ёстой.
 * Service account нь Google Workspace-гүйгээр зочин урьж, тэр хаягийн нэрээр захидал илгээж чадахгүй. Тиймээс эзэмшигч тэр
 * хаягаараа НЭГ удаа зөвшөөрөл өгч, сервер refresh token-ийг хадгална.
 *
 * Урсгал:
 *   start()  — admin (Firebase ID token-оор баталгаажсан) дуудна: нэг удаагийн nonce-ийг серверт (PENDING_DOC, hash-аар),
 *              хөтчид cookie тавиад, гарын үсэгтэй `state`-тэй Google-ийн зөвшөөрлийн хаягийг буцаана.
 *   finish() — Google буцаж ирэхэд (api/consult-google.js): `state`-ийн гарын үсэг, хугацаа (10 мин), хөтчийн cookie, нэг
 *              удаагийн nonce → кодыг token-оор солино → ХОЁР зөвшөөрөл хоёулаа олгогдсон эсэх → холбосон хаяг нь яг
 *              илгээх хаяг мөн, баталгаажсан эсэх → refresh token-ийг ШИФРЛЭЖ (crypto.js) OAUTH_DOC-д хадгална.
 *   getAccessToken() — refresh token-оор богино хугацааны token авна (санах ойд кэшлэнэ; минут тутам хадгалсан холболттой
 *              тулгана — өөр instance салгасан бол хуучин token-оор үргэлжлүүлэхгүй). Google «invalid_grant» гэвэл
 *              (зөвшөөрөл цуцлагдсан, нууц үг солигдсон г.м.) баримтыг «тасарсан» гэж тэмдэглэнэ → admin-д улаан анхааруулга.
 *   disconnect() — Google талд зөвшөөрлийг цуцалж (revoke), баримтыг устгана.
 *
 * Хамгаалалт:
 *   · Өөр хаягийг ХЭЗЭЭ Ч холбохгүй (буруу хаягийн token-ийг шууд цуцална) — халдагч өөрийн Google хаягийг «холбуулж»
 *     үйлчлүүлэгчийн нэр, и-мэйлийг өөрийн календарь руу татах боломжгүй.
 *   · `state` = HMAC гарын үсэгтэй, 10 минут, нэг удаагийн (PENDING_DOC), эхлүүлсэн хөтөчтэй cookie-гээр уягдсан (RFC 6749 §10.12).
 *   · Зөв хаягийн дутуу (нэг зөвшөөрлийг чагтлаагүй) token-ийг ЦУЦЛАХГҮЙ, зүгээр л хадгалахгүй: Google-ийн revoke нь тэр
 *     хаягийн ЭНЭ апп-д өгсөн зөвшөөрлийг бүхэлд нь цуцалдаг тул ажиллаж буй өмнөх холболтыг тасална.
 *   · Дахин холбоход хуучин refresh token-ийг цуцлахгүй (дээрх шалтгаанаар шинийг нь мөн унтраана). Алдагдсан гэж сэжиглэвэл
 *     «Салгах» (бүгдийг цуцална) → дахин холбоно.
 *   · Token, код, `state`, нууц түлхүүрийг логлохгүй, алдааны мессежид оруулахгүй (тогтмол код л).
 *
 * ID token-ий гарын үсгийг шалгахгүй: түүнийг Google-ийн token endpoint-оос TLS-ээр, манай client secret-ээр ШУУД авдаг
 * (OpenID Connect Core §3.1.3.7 — ийм үед TLS-ийн баталгаажуулалт гарын үсгийн шалгалтыг орлоно); `aud`, `iss`, `exp`-ийг шалгана.
 */
import { deleteWrite, setWrite } from '../firestore.js';
import { deriveKey, open, randomHex, seal, sha256hex, sign, signedOk } from './crypto.js';
import { GoogleError, googleFetch } from './google-http.js';
import { CONSULT_SENDER_EMAIL } from './texts.js';

export const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
/** Google Cloud → OAuth client → «Authorized redirect URIs»-д ЯГ энэ хаягийг бүртгэнэ (README «Онлайн үзлэг») */
export const CONSULT_REDIRECT_URI = 'https://www.skinaid.mn/api/consult-google';
export const SCOPE_CALENDAR_EVENTS = 'https://www.googleapis.com/auth/calendar.events';
export const SCOPE_GMAIL_SEND = 'https://www.googleapis.com/auth/gmail.send';
/** Ажилд хэрэгтэй хоёр зөвшөөрөл («sensitive», «restricted» биш): календарийн тэмдэглэл үүсгэх/засах, захидал ИЛГЭЭХ (унших эрхгүй) */
export const REQUIRED_SCOPES = Object.freeze([SCOPE_CALENDAR_EVENTS, SCOPE_GMAIL_SEND]);
/** `openid email` — холбосон хаягийг таних ID token авахад */
export const CONSULT_SCOPES = Object.freeze(['openid', 'email', ...REQUIRED_SCOPES]);
/**
 * ЗААВАЛ БИШ гурав дахь зөвшөөрөл: Meet уулзалтын нэвтрэх дүрмийг өөрчлөх (meet.js; «sensitive» биш). Зөвхөн админ «Холбоостой хүн
 * шууд орно» боломжийг хүссэн үед (`start({ meet: true })`) хүснэ — ердийн холболт нэмэлт зөвшөөрлөөс болж бүтэлгүйтэх ёсгүй.
 * Олгоогүй (чагтлаагүй) бол холболт хэвийн, зөвхөн тэр боломж ажиллахгүй.
 */
export const SCOPE_MEET_SETTINGS = 'https://www.googleapis.com/auth/meetings.space.settings';

/** Зөвхөн серверийн баримтууд (firestore.rules — «бусад бүх зам: хориотой»; сервер IAM-аар уншиж бичнэ) */
export const OAUTH_DOC = 'consult_google/oauth';
export const PENDING_DOC = 'consult_google/pending';
export const STATE_TTL_MS = 10 * 60_000;
/**
 * Санах ойн token-ийг энэ хугацаанаас удаан хэрэглэхийн өмнө OAUTH_DOC-той тулгана: өөр instance «Салгах» дарсан (Google талд
 * цуцлалт амжилтгүй болсон ч) эсвэл дахин холбосон бол хуучин token-оор үргэлжлүүлэн илгээхгүй.
 */
export const CACHE_RECHECK_MS = 60_000;
/** `__Host-`: зөвхөн HTTPS, зөвхөн энэ хост, Path=/ (хөтөч өөрөө шаарддаг) */
export const STATE_COOKIE = '__Host-consult_oauth';

/** finish()-ийн татгалзал — `code` нь admin-д харуулах тогтмол код (admin/m-consult.js GOOGLE_RESULT) */
export class ConnectError extends Error {
  /** @param {string} code */
  constructor(code) {
    super(code);
    this.name = 'ConnectError';
    this.code = code;
  }
}

const HEX64 = /^[0-9a-f]{64}$/;
const form = (obj) => new URLSearchParams(obj).toString();
const FORM_HEADERS = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' };

/** @param {Buffer} key @param {{ nonce: string, exp: number, cookieHash: string }} v */
export function makeState(key, v) {
  const payload = Buffer.from(JSON.stringify({ n: v.nonce, e: v.exp, c: v.cookieHash }), 'utf8').toString('base64url');
  return `v1.${payload}.${sign(key, `oauth-state.v1.${payload}`)}`;
}

/** Гарын үсэг зөв, хэлбэр зөв бол агуулга; үгүй бол null (хугацааг дуудагч шалгана) */
export function readState(key, state) {
  if (typeof state !== 'string' || state.length > 600) return null;
  const m = /^v1\.([A-Za-z0-9_-]{20,400})\.([A-Za-z0-9_-]{20,100})$/.exec(state);
  if (!m || !signedOk(key, `oauth-state.v1.${m[1]}`, m[2])) return null;
  let p;
  try {
    p = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  const hex = (v) => typeof v === 'string' && HEX64.test(v);
  if (!p || typeof p !== 'object' || !hex(p.n) || !Number.isSafeInteger(p.e) || !hex(p.c)) return null;
  return { nonce: p.n, exp: p.e, cookieHash: p.c };
}

/** Token endpoint-ийн хариу (RFC 6749 §5.1 — талбарын нэр нь стандартынх) */
function tokenFields(json) {
  const j = json && typeof json === 'object' ? json : {};
  const str = (v) => (typeof v === 'string' ? v : '');
  return {
    accessToken: str(j.access_token),
    refreshToken: str(j.refresh_token),
    idToken: str(j.id_token),
    expiresIn: Number.isFinite(j.expires_in) && j.expires_in > 0 ? j.expires_in : 0,
    // Refresh token-ий үлдсэн хугацаа (сек). Google зөвхөн ХУГАЦААТАЙ зөвшөөрөлд өгнө (жишээ нь Google Cloud төсөл «Testing» горимд: 7 хоног)
    refreshExpiresIn: Number.isFinite(j.refresh_token_expires_in) && j.refresh_token_expires_in > 0 ? j.refresh_token_expires_in : 0,
    scopes: str(j.scope).split(/\s+/).filter(Boolean),
  };
}

/**
 * Token endpoint-оос ШУУД авсан ID token-ий агуулга (гарын үсэг шалгахгүй — файлын толгойн тайлбар).
 * @returns {{ email: string, verified: boolean } | null}
 */
export function readIdToken(idToken, clientId, nowMs) {
  const parts = typeof idToken === 'string' ? idToken.split('.') : [];
  if (parts.length !== 3 || !parts.every((p) => /^[A-Za-z0-9_-]+$/.test(p))) return null;
  let c;
  try {
    c = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!c || typeof c !== 'object') return null;
  if (c.aud !== clientId) return null;
  if (c.iss !== 'https://accounts.google.com' && c.iss !== 'accounts.google.com') return null;
  if (!Number.isFinite(c.exp) || c.exp * 1000 <= nowMs - 60_000) return null;
  if (typeof c.email !== 'string' || !c.email || c.email.length > 254) return null;
  return { email: c.email.toLowerCase(), verified: c.email_verified === true };
}

/**
 * @param {{
 *   fs: { get(path: string): Promise<any>, commit(writes: object[]): Promise<any> },
 *   config: { clientId: string, clientSecret: string, tokenKey: string },
 *   fetchImpl?: typeof fetch, now?: () => number, redirectUri?: string, sender?: string, authUrl?: string,
 * }} deps
 */
export function createGoogleConnection(deps) {
  const fs = deps.fs;
  const cfg = deps.config;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? Date.now;
  const redirectUri = deps.redirectUri ?? CONSULT_REDIRECT_URI;
  const sender = (deps.sender ?? CONSULT_SENDER_EMAIL).toLowerCase();
  const authUrl = deps.authUrl ?? GOOGLE_AUTH_URL;
  const ready = () => Boolean(cfg.clientId && cfg.clientSecret && cfg.tokenKey);
  const stateKey = () => deriveKey(cfg.tokenKey, 'oauth-state');
  const sealKey = () => deriveKey(cfg.tokenKey, 'oauth-refresh');
  /**
   * Богино хугацааны token — зөвхөн санах ойд. `doc` = token авсан үеийн OAUTH_DOC-ийн хувилбар (updateTime), `seen` = баримттай
   * сүүлд тулгасан цаг (CACHE_RECHECK_MS).
   */
  const NO_CACHE = Object.freeze({ token: '', exp: 0, doc: '', seen: 0 });
  let cache = NO_CACHE;

  const tokenRequest = async (params) => tokenFields((await googleFetch(fetchImpl, GOOGLE_TOKEN_URL, { method: 'POST', headers: FORM_HEADERS, body: form(params) })).json);
  /** Google талд цуцална. Амжилтгүй бол false (дуудагч шийднэ) — алдаа шидэхгүй */
  async function revoke(token) {
    if (!token) return false;
    try {
      await googleFetch(fetchImpl, GOOGLE_REVOKE_URL, { method: 'POST', headers: FORM_HEADERS, body: form({ token }) });
      return true;
    } catch (e) {
      // 400 invalid_token = аль хэдийн цуцлагдсан / хугацаа нь дууссан → Google талд зөвшөөрөл үлдээгүй
      return e instanceof GoogleError && e.kind === 'http' && e.status === 400 && e.reason === 'invalid_token';
    }
  }
  /** «Тасарсан» тэмдэг — уншсан хувилбар хэвээр бол л (зэрэг дахин холболтыг дарж бичихгүй); амжилтгүй бол орхино */
  async function markBroken(doc, reason) {
    try {
      await fs.commit([setWrite(OAUTH_DOC, { broken: true, brokenAt: new Date(now()), brokenReason: reason }, { mask: ['broken', 'brokenAt', 'brokenReason'], updateTime: doc.updateTime })]);
    } catch {
      // тэмдэглэж чадаагүй ч дуудагч «дахин холбох» алдааг авна
    }
  }

  return {
    sender,
    redirectUri,
    configured: ready,

    /** Admin-д харуулах төлөв (token-гүй) */
    async status() {
      const doc = await fs.get(OAUTH_DOC);
      const d = doc && doc.data && typeof doc.data.enc === 'string' && doc.data.enc ? doc.data : null;
      if (!d) return { connected: false, broken: false, brokenReason: '', email: '', connectedAt: null, brokenAt: null, expiresAt: null, meetScope: false };
      const iso = (v) => (v instanceof Date && !Number.isNaN(v.getTime()) ? v.toISOString() : null);
      return {
        // Vercel дээрх утгууд дутуу бол зөвшөөрөл нь байсан ч нэг ч урилга явахгүй
        connected: ready() && d.broken !== true,
        broken: d.broken === true,
        brokenReason: d.broken === true && typeof d.brokenReason === 'string' ? d.brokenReason : '',
        email: typeof d.email === 'string' ? d.email : '',
        connectedAt: iso(d.connectedAt),
        brokenAt: d.broken === true ? iso(d.brokenAt) : null,
        // Google ХУГАЦААТАЙ зөвшөөрөл олгосон бол дуусах цаг (admin анхааруулна); хугацаагүй = null
        expiresAt: d.broken === true ? null : iso(d.refreshExpiresAt),
        meetScope: Array.isArray(d.scopes) && d.scopes.includes(SCOPE_MEET_SETTINGS),
      };
    },

    /**
     * Зөвшөөрлийн урсгалыг эхлүүлнэ (admin баталгаажсаны ДАРАА л дуудна).
     * @param {{ by: string, meet?: boolean }} v by = эхлүүлсэн admin-ий хаяг (бүртгэлд); meet = SCOPE_MEET_SETTINGS-ийг мөн хүснэ
     * @returns {Promise<{ url: string, cookie: string, maxAgeS: number }>}
     */
    async start(v) {
      if (!ready()) throw new GoogleError('not_configured');
      const t = now();
      const nonce = randomHex(32);
      const cookie = randomHex(32);
      const exp = t + STATE_TTL_MS;
      await fs.commit([setWrite(PENDING_DOC, { nonceHash: sha256hex(nonce), exp, by: String(v.by ?? '').slice(0, 254), at: new Date(t) })]);
      const state = makeState(stateKey(), { nonce, exp, cookieHash: sha256hex(cookie) });
      const q = form({
        client_id: cfg.clientId, redirect_uri: redirectUri, response_type: 'code', scope: [...CONSULT_SCOPES, ...(v.meet === true ? [SCOPE_MEET_SETTINGS] : [])].join(' '),
        access_type: 'offline', prompt: 'consent', state, login_hint: sender,
      });
      return { url: `${authUrl}?${q}`, cookie, maxAgeS: STATE_TTL_MS / 1000 };
    },

    /**
     * Google-ээс буцаж ирсэн хүсэлтийг дуусгана. Татгалзвал ConnectError(code).
     * @param {{ state: unknown, code: unknown, cookie: unknown }} v
     * @returns {Promise<{ email: string }>}
     */
    async finish(v) {
      if (!ready()) throw new ConnectError('not_configured');
      const st = readState(stateKey(), v.state);
      if (!st) throw new ConnectError('bad_state');
      if (st.exp <= now()) throw new ConnectError('expired');
      if (typeof v.cookie !== 'string' || !HEX64.test(v.cookie) || sha256hex(v.cookie) !== st.cookieHash) throw new ConnectError('browser');
      if (typeof v.code !== 'string' || !/^[\x21-\x7e]{8,2048}$/.test(v.code)) throw new ConnectError('bad_code');

      // Нэг удаагийн nonce: уншсан хувилбар хэвээр бол л «хэрэглэсэн» болгоно — зэрэг ирсэн хоёр дахь хүсэлт энд унана
      let by = '';
      try {
        const pending = await fs.get(PENDING_DOC);
        const p = pending && pending.data;
        if (!p || p.nonceHash !== sha256hex(st.nonce) || !(Number(p.exp) > now())) throw new ConnectError('used');
        by = typeof p.by === 'string' ? p.by : '';
        await fs.commit([setWrite(PENDING_DOC, { usedAt: new Date(now()) }, { updateTime: pending.updateTime })]);
      } catch (e) {
        if (e instanceof ConnectError) throw e;
        throw new ConnectError(e && e.isPrecondition ? 'used' : 'store');
      }

      let tok;
      try {
        tok = await tokenRequest({ code: v.code, client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' });
      } catch (e) {
        throw new ConnectError(e instanceof GoogleError && e.reason === 'invalid_client' ? 'client' : 'exchange');
      }
      const id = readIdToken(tok.idToken, cfg.clientId, now());
      if (!id) throw new ConnectError('identity');
      if (id.email !== sender) {
        // Илгээх хаяг БИШ нь тодорхой → тэр хаягийн зөвшөөрлийг үлдээхгүй (манай илгээх хаягийн зөвшөөрөлд нөлөөлөхгүй)
        await revoke(tok.refreshToken || tok.accessToken);
        throw new ConnectError('wrong_account');
      }
      // Эндээс доош = зөв хаяг: цуцлахгүй (өмнөх ажиллаж буй холболтыг тасалчихгүйн тулд), зүгээр л хадгалахгүй
      if (!id.verified) throw new ConnectError('identity');
      if (!tok.refreshToken) throw new ConnectError('no_refresh');
      if (!REQUIRED_SCOPES.every((s) => tok.scopes.includes(s))) throw new ConnectError('scopes');
      try {
        await fs.commit([setWrite(OAUTH_DOC, {
          v: 1, enc: seal(sealKey(), tok.refreshToken, OAUTH_DOC), email: id.email, scopes: [...REQUIRED_SCOPES, SCOPE_MEET_SETTINGS].filter((s) => tok.scopes.includes(s)),
          connectedAt: new Date(now()), by, broken: false,
          refreshExpiresAt: tok.refreshExpiresIn ? new Date(now() + tok.refreshExpiresIn * 1000) : null,
        })]);
      } catch {
        throw new ConnectError('store');
      }
      // Кодоор авсан token-ийг санахгүй: эхний илгээлт ХАДГАЛСАН refresh token-оор шинийг авна (хадгалсан нь ажиллаж байгааг батална)
      cache = NO_CACHE;
      return { email: id.email };
    },

    /**
     * Calendar / Gmail-д хэрэглэх богино хугацааны token. Холбоогүй → GoogleError('not_connected'); тасарсан → 'reconnect'.
     * @param {{ fresh?: boolean }} [opts] fresh = санах ойн token-ийг алгасаж шинээр авна (google-http.js withToken, 401-ийн дараа)
     */
    async getAccessToken(opts = {}) {
      let doc = null;
      // `seen` = баримтыг УНШИЖ ЭХЭЛСЭН цаг (дууссан биш): удаан token хүсэлтийн хугацаа «шалгасан» хугацаанд тоологдохгүй
      let readAt = now();
      if (!opts.fresh && cache.token && cache.exp - 120_000 > now()) {
        if (now() - cache.seen < CACHE_RECHECK_MS) return cache.token;
        // Хадгалсан холболт ХЭВЭЭР эсэхийг тулгана (Google рүү хүсэлтгүй) — файлын толгой дахь CACHE_RECHECK_MS
        doc = await fs.get(OAUTH_DOC);
        if (doc && doc.updateTime && doc.updateTime === cache.doc) {
          cache = { ...cache, seen: readAt };
          return cache.token;
        }
      }
      cache = NO_CACHE;
      if (!ready()) throw new GoogleError('not_configured');
      if (!doc) {
        readAt = now();
        doc = await fs.get(OAUTH_DOC);
      }
      if (!doc || !doc.data || typeof doc.data.enc !== 'string' || !doc.data.enc) throw new GoogleError('not_connected');
      let refreshToken;
      try {
        refreshToken = open(sealKey(), doc.data.enc, OAUTH_DOC);
      } catch {
        // CONSULT_TOKEN_KEY солигдсон эсвэл баримт гэмтсэн — хуучин шифрийг задлах боломжгүй
        await markBroken(doc, 'bad_seal');
        throw new GoogleError('reconnect', { reason: 'bad_seal' });
      }
      let tok;
      try {
        tok = await tokenRequest({ client_id: cfg.clientId, client_secret: cfg.clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' });
      } catch (e) {
        if (e instanceof GoogleError && e.kind === 'http' && e.reason === 'invalid_grant') {
          await markBroken(doc, 'invalid_grant');
          throw new GoogleError('reconnect', { reason: 'invalid_grant' });
        }
        throw e;
      }
      if (!tok.accessToken) throw new GoogleError('bad_response');
      let docTime = doc.updateTime || '';
      if (doc.data.broken === true) {
        try {
          const res = await fs.commit([setWrite(OAUTH_DOC, { broken: false }, { mask: ['broken', 'brokenAt', 'brokenReason'], updateTime: doc.updateTime })]);
          docTime = (res && Array.isArray(res.writeResults) && res.writeResults[0] && res.writeResults[0].updateTime) || '';
        } catch {
          // тэмдгийг арилгаж чадаагүй — дараагийн амжилттай дуудлага дахин оролдоно (хувилбар тодорхойгүй → дараа дахин тулгана)
          docTime = '';
        }
      }
      cache = { token: tok.accessToken, exp: now() + Math.max(60, tok.expiresIn || 3600) * 1000, doc: docTime, seen: readAt };
      return cache.token;
    },

    /**
     * Холболтыг салгана: Google талд цуцалж, баримтыг устгана.
     * @returns {Promise<{ removed: boolean, revoked: boolean }>} revoked=false → Google талд зөвшөөрөл үлдсэн байж болно
     */
    async disconnect() {
      cache = NO_CACHE;
      const doc = await fs.get(OAUTH_DOC);
      if (!doc) return { removed: false, revoked: false };
      let revoked = false;
      try {
        revoked = await revoke(open(sealKey(), doc.data.enc, OAUTH_DOC));
      } catch {
        revoked = false; // түлхүүр алга / шифр задрахгүй — цуцлах боломжгүй, баримтыг л устгана
      }
      await fs.commit([deleteWrite(OAUTH_DOC)]);
      // Цуцлах хүсэлтийн явцад зэрэг ирсэн getAccessToken санах ойг дахин дүүргэсэн байж болно
      cache = NO_CACHE;
      return { removed: true, revoked };
    },
  };
}
