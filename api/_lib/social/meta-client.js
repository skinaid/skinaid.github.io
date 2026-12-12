/**
 * Meta Graph API клиент — хувилбар БЭХЭЛСЭН (`GRAPH_VERSION`). Runtime import-гүй (fetch-ийг тарьж болно).
 * Эх сурвалж: skinaid/ubbeauty@1a43c95c src/lib/social/meta-client.ts.
 *
 * Энэ файл: ЗӨВХӨН уншдаг/бүртгэлийн дуудлага — `getSelf` + `checkPageToken` (cron-ын token шалгалт), `subscribeApp`
 * (пэйжийг webhook-д бүртгэх) + алдааны ангилал. Үйлчлүүлэгч рүү мессеж илгээх нь ./meta-send.js (зөвхөн ../outbound.js дуудна).
 * senderAction (mark_seen/typing), pass/take/release thread control хаана ч БАЙХГҮЙ —
 * tools/test/messenger-architecture.test.mjs шалгана.
 *
 * Нууц: Page token-ийг `Authorization: Bearer` толгойд л — URL, лог, алдааны мессежид ХЭЗЭЭ Ч үгүй.
 */

export const GRAPH_VERSION = 'v27.0';
export const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;

/** Webhook-д бүртгүүлэх талбар */
export const SUBSCRIBED_FIELDS = Object.freeze([
  'messages',
  'messaging_postbacks',
  'message_echoes',
  'messaging_handovers',
  'standby',
  'messaging_referrals',
]);

/** @typedef {'token_invalid'|'permission'|'thread_owned'|'window_closed'|'rate_limit'|'invalid'|'network'|'unknown'} MetaErrorKind */

export class MetaApiError extends Error {
  /** @param {MetaErrorKind} kind @param {number} status @param {number|null} code @param {number|null} subcode @param {string} message */
  constructor(kind, status, code, subcode, message) {
    super(message);
    this.name = 'MetaApiError';
    this.kind = kind;
    this.status = status;
    this.code = code;
    this.subcode = subcode;
  }
}

/**
 * Graph-ийн алдааг ангилна. 190 = token хүчингүй/хугацаа дууссан; 10 + 2018300 = яриаг өөр апп (Page Inbox)
 * эзэмшиж байна (Conversation Routing); 10 + 2018278 / 551 = 24 цагийн цонхноос гадуур; 4/17/32/613 = хязгаар.
 * @returns {{ kind: MetaErrorKind, code: number|null, subcode: number|null }}
 */
export function classifyMetaError(status, body) {
  const err = body && typeof body === 'object' ? body.error : undefined;
  const code = Number.isFinite(Number(err?.code)) ? Number(err?.code) : null;
  const subcode = Number.isFinite(Number(err?.error_subcode)) ? Number(err?.error_subcode) : null;
  /** @type {MetaErrorKind} */
  let kind = 'unknown';
  if (code === 190 || status === 401) kind = 'token_invalid';
  else if (code === 10 && subcode === 2018300) kind = 'thread_owned';
  else if ((code === 10 && subcode === 2018278) || code === 551) kind = 'window_closed';
  else if (code === 4 || code === 17 || code === 32 || code === 613 || status === 429) kind = 'rate_limit';
  else if (code === 10 || code === 200 || code === 299 || status === 403) kind = 'permission';
  else if (code === 100 || status === 400) kind = 'invalid';
  return { kind, code, subcode };
}

/** Ажилтанд харагдах тайлбар (token, fbtrace-гүй) */
export const META_ERROR_TEXT = Object.freeze({
  token_invalid: 'Пэйжийн token хүчингүй эсвэл хугацаа нь дууссан — шинэ token хадгална уу.',
  permission: 'Пэйж эсвэл апп-д шаардлагатай зөвшөөрөл алга.',
  thread_owned: 'Яриаг өөр апп (Page Inbox) эзэмшиж байна.',
  window_closed: '24 цагийн хариулах хугацаа дууссан.',
  rate_limit: 'Meta-ийн хүсэлтийн хязгаарт хүрсэн — түр хүлээгээд дахин оролдоно уу.',
  invalid: 'Meta хүсэлтийг хүлээж авсангүй (буруу id эсвэл параметр).',
  network: 'Meta-тай холбогдож чадсангүй.',
  unknown: 'Meta-ийн тодорхойгүй алдаа.',
});

const ID_RE = /^[0-9]{5,30}$/;

/**
 * @param {{ pageToken: string, fetchImpl?: typeof fetch, timeoutMs?: number }} opts
 * @returns {{ getSelf(): Promise<{id: string}>, subscribeApp(pageId: string): Promise<boolean> }}
 */
export function createMetaClient(opts) {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const token = String(opts.pageToken ?? '').trim();

  async function call(method, path, body) {
    if (!token) throw new MetaApiError('token_invalid', 0, null, null, META_ERROR_TEXT.token_invalid);
    let res;
    try {
      res = await fetchImpl(`${GRAPH_BASE}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
        cache: 'no-store',
      });
    } catch {
      throw new MetaApiError('network', 0, null, null, META_ERROR_TEXT.network);
    }
    let json = null;
    try {
      json = await res.json();
    } catch {
      json = null;
    }
    if (!res.ok || (json && typeof json === 'object' && 'error' in json)) {
      const c = classifyMetaError(res.status, json);
      throw new MetaApiError(c.kind, res.status, c.code, c.subcode, META_ERROR_TEXT[c.kind]);
    }
    return json && typeof json === 'object' ? json : {};
  }

  return {
    /**
     * Token ХЭНИЙХ вэ: `GET /me?fields=id` — пэйжийн token-д `me` = тэр пэйж. Зөвхөн id (нэр, бусад талбар хүсэхгүй).
     * Хуучин шалгалт `GET /<META_PAGE_ID>?fields=id,name` байсан: (1) амжилттай бол буцах id нь ҮРГЭЛЖ асуусан id тул «өөр
     * пэйжийн token»-ыг хэзээ ч илрүүлж чадахгүй; (2) пэйжийг id-аар унших нь `pages_read_engagement` шаарддаг — Messenger-ийн
     * «Generate token»-оор авсан (`pages_messaging`) token-д тэр эрх байхгүй байж болох тул илгээлт ажиллаж байхад шалгалт
     * Graph #100-аар унадаг байв (production 2026-11-30: `metaToken: 'invalid'`, жинхэнэ илгээлт амжилттай).
     */
    async getSelf() {
      const r = await call('GET', '/me?fields=id');
      return { id: String(r.id ?? '') };
    },
    async subscribeApp(pageId) {
      if (!ID_RE.test(pageId)) throw new MetaApiError('invalid', 0, null, null, META_ERROR_TEXT.invalid);
      const r = await call('POST', `/${pageId}/subscribed_apps`, { subscribed_fields: [...SUBSCRIBED_FIELDS] });
      return r.success === true;
    },
  };
}

/** Cron-ын шалгалтын төлөв (messenger_status/main.metaToken) — admin/messenger-lib.js META_TOKEN_TEXT-тэй ижил түлхүүр (тест тулгана) */
export const PAGE_TOKEN_STATES = Object.freeze(['ok', 'page_mismatch', 'token_invalid', 'unverified', 'network', 'rate_limit', 'unknown']);

/**
 * Пэйжийн token-ийн өдрийн шалгалт (cron): token манай пэйжийнх мөн үү.
 *   · ok / page_mismatch — Meta token-ыг хүлээн авч id буцаасан; манай META_PAGE_ID-тай тулгана
 *   · token_invalid — Graph 190 / HTTP 401: token хүчингүй эсвэл хугацаа дууссан (илгээлт ч ажиллахгүй)
 *   · unverified — Meta ХАРИУЛСАН, token-ыг татгалзаагүй (190 биш) боловч унших хүсэлтийг зөвшөөрөөгүй (Graph #100 / #10 /
 *     #200…): token-ийн унших эрх дутуу гэсэн үг — ИЛГЭЭХ эрх (`pages_messaging`) тусдаа тул «илгээж чадахгүй» гэж дүгнэхгүй.
 *     Жинхэнэ илгээлтийн алдаа messenger_status/main.lastSendError-т тусдаа бичигддэг.
 *   · network / rate_limit / unknown — шалгаж чадаагүй
 * `status`, `code`, `subcode` — Graph-ийн тоон код (token, мессеж, fbtrace-гүй): admin-д шалтгааныг шууд харуулна.
 * @param {{ getSelf(): Promise<{ id: string }> }} client
 * @param {string} pageId
 * @returns {Promise<{ state: typeof PAGE_TOKEN_STATES[number], status?: number, code?: number|null, subcode?: number|null }>}
 */
export async function checkPageToken(client, pageId) {
  try {
    const me = await client.getSelf();
    return { state: me.id === pageId ? 'ok' : 'page_mismatch' };
  } catch (e) {
    if (!(e instanceof MetaApiError)) return { state: 'unknown' };
    const state = e.kind === 'invalid' || e.kind === 'permission' ? 'unverified'
      : e.kind === 'token_invalid' || e.kind === 'network' || e.kind === 'rate_limit' ? e.kind : 'unknown';
    return { state, ...(e.status ? { status: e.status, code: e.code, subcode: e.subcode } : {}) };
  }
}
