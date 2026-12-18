/**
 * Нүүр хуудасны «Видео бичлэг»-ийн файлын хадгалалт — Vercel Blob-ийн НЭГ нийтийн (public) store.
 *
 * `@vercel/blob`-ийг ЗӨВХӨН энэ файл импортолно (tools/test/messenger-architecture.test.mjs), lazy `import()`-оор:
 * тестүүд npm install-гүй ажиллана; нэр нь тогтмол тул Vercel-ийн bundler (nft) функцийн багцад оруулна.
 *
 * Объект: бичлэг бүр ХОЁР файл — `video/<32 hex>.mp4` ба `video/<ижил 32 hex>.jpg` (нүүр зураг). Нэрийг сервер л өгнө
 * (admin-video-api.js). Файл серверээр ДАМЖИХГҮЙ: хөтөч богино хугацааны (30 мин) presigned PUT холбоосоор Vercel Blob
 * руу шууд илгээнэ. Холбоос бүр ганц зам, ганц төрөл (video/mp4 | image/jpeg), дээд хэмжээтэй; байгаа файлыг дарж
 * бичихгүй, нэрэнд санамсаргүй дагавар нэмэхгүй.
 *
 * Нэвтрэлт: `BLOB_READ_WRITE_TOKEN` байвал ТҮҮГЭЭР, үгүй бол `BLOB_STORE_ID` + Vercel OIDC (SDK богино хугацааны token-ийг
 * өөрөө авна — урт хугацааны нууцгүй). Хоёулаа байвал token давуу. Яагаад: эзэмшигч store-ийг анхдагчаар read-write
 * token-ГҮЙ холбоно (зөвхөн `BLOB_STORE_ID` → OIDC). Token нь OIDC татгалзсан үед эзэмшигч нэмэх тохирсон нөөц зам бөгөөд
 * тэр үед код өөрчлөхгүйгээр ажиллах ёстой. SDK өөрөө тэгж буцдаггүй: OIDC token ОЛДСОН ч Blob API түүнийг татгалзвал
 * SDK token руу шилждэггүй (resolveBlobAuth: ил `token` > OIDC + storeId > env-ийн token) — тиймээс token-ийг ИЛ өгнө.
 * Аль нь ч байхгүй бол `configured()` = false.
 *
 * Хугацааны хязгаар: SDK-ийн сүлжээний дуудлага бүр ≤ 10 с. Энд `AbortSignal.timeout`-ыг ЗОРИУД хэрэглээгүй: түүний
 * шалтгаан (TimeoutError)-ыг SDK 2.9.0 «дахин оролдох алдаа» гэж үзээд аль хэдийн тасарсан signal-тай 10 хүртэл удаа,
 * 1 с-ээс хоёр дахин өсөх завсартай давтдаг (нутгийн хуурамч серверээр туршсан). `AbortController.abort()` (AbortError)
 * бол SDK тэр даруй зогсоно. SDK давталтын завсарт унтаж байвал энд хүлээлгүй `VideoStoreTimeout` шиднэ.
 *
 * Лог: энэ файл юу ч логлохгүй. Дуудагч зөвхөн алдааны АНГИЙН нэрийг (`errorKind`) логлоно — SDK-ийн алдааны мессежид
 * зам, URL орж болзошгүй.
 */
import { blobConfig } from './config.js';

/** Сайтад зөвшөөрөх байршуулсан бичлэгийн URL — assets/js/site-content.js дахь хуулбартай ИЖИЛ (тест тулгана) */
export const HOSTED_VIDEO = /^https:\/\/5zpkqq2ikwuk26te\.public\.blob\.vercel-storage\.com\/video\/[0-9a-f]{32}\.mp4$/;
/** Store дахь манай объектын нэр — цэвэрлэгээ (video-sweep.js) зөвхөн ийм нэртэйг устгана */
export const VIDEO_OBJECT = /^video\/[0-9a-f]{32}\.(mp4|jpg)$/;
/** Бичлэгийн id — сервер үүсгэнэ (randomBytes(16) → hex) */
export const VIDEO_ID = /^[0-9a-f]{32}$/;
export const VIDEO_PREFIX = 'video/';
/** Хөтөч дээр жижигрүүлсний дараах дээд хэмжээ (байт) ба үргэлжлэх хугацаа (с) — admin `status`-аар авна */
export const VIDEO_LIMITS = Object.freeze({ videoBytes: 41943040, posterBytes: 409600, maxSeconds: 180 });
/** Presigned PUT холбоосын хүчинтэй хугацаа */
export const UPLOAD_TTL_MS = 30 * 60_000;
/** Нийтийн URL-ийн кэш (секунд) */
export const VIDEO_CACHE_MAX_AGE_S = 86_400;
/** SDK-ийн нэг дуудлагын дээд хугацаа */
export const STORE_TIMEOUT_MS = 10_000;
/** list(): ийм олон объектоос цааш уншихгүй */
export const LIST_HARD_STOP = 1000;
const LIST_MAX_PAGES = 20;
/**
 * Blob API-ийн хувилбар — SDK хүсэлт бүрдээ `x-api-version` толгойгоор илгээдэг утга (2.9.0-д 13; SDK гадагш гаргадаггүй
 * тул энд давхар бичсэн, tools/test/video-store-sdk.test.mjs суулгасан SDK-тай тулгана). Хөтчийн PUT-д дамжуулна.
 */
export const BLOB_API_VERSION = '13';

export class VideoStoreError extends Error {
  /** @param {string} message тогтмол код (зам, URL, id орохгүй) */
  constructor(message) {
    super(message);
    this.name = new.target.name;
  }
}
/** SDK хугацаандаа хариулаагүй */
export class VideoStoreTimeout extends VideoStoreError {
  constructor() {
    super('VIDEO_STORE_TIMEOUT');
  }
}
/** SDK-ийн хариу хүлээсэн хэлбэргүй */
export class VideoStoreBadResponse extends VideoStoreError {
  constructor() {
    super('VIDEO_STORE_BAD_RESPONSE');
  }
}
/** Store холбоогүй үед дуудсан (дуудагч эхлээд `configured()`-ийг шалгана) */
export class VideoStoreNotConfigured extends VideoStoreError {
  constructor() {
    super('VIDEO_STORE_NOT_CONFIGURED');
  }
}

/**
 * Лог-д бичих цорын ганц зүйл: алдааны АНГИЙН нэр (BlobAccessError, VideoStoreTimeout г.м.). Мессежийг хэзээ ч логлохгүй.
 * @param {unknown} e
 */
export function errorKind(e) {
  const name = e && typeof e === 'object' && e.constructor ? e.constructor.name : '';
  return String(name || 'Error').replace(/\W/g, '').slice(0, 40) || 'Error';
}

// Vercel-ийн bundler (@vercel/nft) функцийн багцад ЗӨВХӨН тогтмол нэртэй `import('…')`-ийг оруулдаг (gcp-auth.js-ийг үз)
const LIBS = {
  '@vercel/blob': () => import('@vercel/blob'),
};
/** @param {string} name */
const defaultImporter = (name) => LIBS[/** @type {keyof typeof LIBS} */ (name)]();

const videoPath = (id) => `${VIDEO_PREFIX}${id}.mp4`;
const posterPath = (id) => `${VIDEO_PREFIX}${id}.jpg`;
function assertId(id) {
  if (typeof id !== 'string' || !VIDEO_ID.test(id)) throw new TypeError('video-store: буруу id');
}
/** Presigned холбоос яг энэ замд зориулагдсан эсэх */
function targets(url, pathname) {
  try {
    return new URL(url).searchParams.get('pathname') === pathname;
  } catch {
    return false;
  }
}

/**
 * @param {{ env?: Record<string, string|undefined>, importer?: (name: string) => Promise<any>, now?: () => number,
 *   timeoutMs?: number }} [opts]
 */
export function createVideoStore(opts = {}) {
  const cfg = blobConfig(opts.env ?? process.env);
  const importer = opts.importer ?? defaultImporter;
  const now = opts.now ?? Date.now;
  const timeoutMs = opts.timeoutMs ?? STORE_TIMEOUT_MS;
  const ready = Boolean(cfg.storeId || cfg.token);
  // Нэвтрэлтийг SDK-д ИЛ дамжуулна: read-write token байвал түүгээр (SDK OIDC хайхгүй — дээрх тайлбар); үгүй бол store-ийн
  // ID-г өгч, SDK Vercel OIDC token-оо функцийн орчноос өөрөө авна
  const auth = cfg.token ? { token: cfg.token } : { storeId: cfg.storeId };
  /** @type {Promise<any> | null} */
  let lib = null;
  function sdk() {
    if (!lib) {
      lib = Promise.resolve().then(() => importer('@vercel/blob')).catch((e) => {
        lib = null;
        throw e;
      });
    }
    return lib;
  }

  /**
   * SDK-ийн НЭГ сүлжээний дуудлага: нэвтрэлт + хугацааны хязгаар. Хугацаа дуусвал хүсэлтийг тасалж (AbortError — SDK
   * дахин оролдохгүй) тэр даруй `VideoStoreTimeout` шиднэ.
   * @param {(mod: any, o: Record<string, unknown>) => Promise<any>} run
   */
  async function call(run) {
    if (!ready) throw new VideoStoreNotConfigured();
    const mod = await sdk();
    const ctl = new AbortController();
    let timer;
    const expired = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new VideoStoreTimeout());
        ctl.abort();
      }, timeoutMs);
    });
    try {
      return await Promise.race([run(mod, { ...auth, abortSignal: ctl.signal }), expired]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Нэг файлд presigned PUT холбоос + хөтчийн илгээх толгойнууд */
  async function issueOne(pathname, contentType, maximumSizeInBytes, validUntil) {
    const scope = { pathname, validUntil, maximumSizeInBytes, allowedContentTypes: [contentType] };
    const issued = await call((mod, o) => mod.issueSignedToken({ ...o, ...scope, operations: ['put'] }));
    if (!issued || typeof issued.delegationToken !== 'string' || typeof issued.clientSigningToken !== 'string') throw new VideoStoreBadResponse();
    const mod = await sdk();
    // Гарын үсэг (HMAC) — сүлжээгүй, нутагт
    const signed = await mod.presignUrl(
      { delegationToken: issued.delegationToken, clientSigningToken: issued.clientSigningToken },
      { ...scope, operation: 'put', access: 'public', addRandomSuffix: false, allowOverwrite: false, cacheControlMaxAge: VIDEO_CACHE_MAX_AGE_S },
    );
    const url = signed ? signed.presignedUrl : null;
    if (typeof url !== 'string' || !targets(url, pathname)) throw new VideoStoreBadResponse();
    const storeId = mod.parseStoreIdFromDelegationToken(issued.delegationToken);
    if (typeof storeId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(storeId)) throw new VideoStoreBadResponse();
    return {
      url,
      // SDK-ийн хөтчийн `uploadPresigned` (client.js) presigned PUT-тэй хамт илгээдэг толгойнууд — хөтөч яг ижлийг илгээнэ
      headers: {
        'x-api-version': BLOB_API_VERSION,
        'x-vercel-blob-access': 'public',
        'x-vercel-blob-store-id': storeId,
        'x-content-type': contentType,
      },
      until: Number.isFinite(issued.validUntil) ? Math.min(validUntil, issued.validUntil) : validUntil,
    };
  }

  /** Нэг объектын мэдээлэл; байхгүй бол null */
  async function headOne(pathname) {
    const r = await call((mod, o) => mod.head(pathname, o).catch((e) => {
      if (typeof mod.BlobNotFoundError === 'function' && e instanceof mod.BlobNotFoundError) return null;
      throw e;
    }));
    if (r === null) return null;
    if (!r || typeof r.url !== 'string' || !Number.isSafeInteger(r.size) || r.size < 0) throw new VideoStoreBadResponse();
    return { url: r.url, bytes: r.size };
  }

  /** Яг эдгээр объектыг устгана — зөвхөн манай нэрийн хэлбэртэй (VIDEO_OBJECT) замыг хүлээж авна */
  async function removeObjects(pathnames) {
    if (!Array.isArray(pathnames) || pathnames.some((p) => typeof p !== 'string' || !VIDEO_OBJECT.test(p))) throw new TypeError('video-store: буруу зам');
    if (!pathnames.length) return;
    await call((mod, o) => mod.del(pathnames, o));
  }

  return {
    /** Store төсөлд холбогдсон эсэх (env) — сүлжээгүй */
    configured: () => ready,

    /**
     * Нэг бичлэгийн хоёр файлд (mp4 + нүүр зураг) presigned PUT холбоос. Зам, төрөл, дээд хэмжээг ЭНД тогтооно —
     * дуудагч зөвхөн id өгнө.
     * @param {string} id
     * @returns {Promise<{ video: { url: string, headers: Record<string, string> }, poster: { url: string, headers: Record<string, string> }, expiresAt: number }>}
     */
    async issue(id) {
      assertId(id);
      const validUntil = Math.trunc(now()) + UPLOAD_TTL_MS;
      const [video, poster] = await Promise.all([
        issueOne(videoPath(id), 'video/mp4', VIDEO_LIMITS.videoBytes, validUntil),
        issueOne(posterPath(id), 'image/jpeg', VIDEO_LIMITS.posterBytes, validUntil),
      ]);
      return {
        video: { url: video.url, headers: video.headers },
        poster: { url: poster.url, headers: poster.headers },
        expiresAt: Math.min(video.until, poster.until),
      };
    },

    /**
     * Хоёр файл ХОЁУЛАА байвал store-ийн буцаасан нийтийн URL + хэмжээ; аль нэг нь алга бол null.
     * @param {string} id
     * @returns {Promise<{ url: string, bytes: number, posterUrl: string, posterBytes: number } | null>}
     */
    async head(id) {
      assertId(id);
      const [video, poster] = await Promise.all([headOne(videoPath(id)), headOne(posterPath(id))]);
      if (!video || !poster) return null;
      return { url: video.url, bytes: video.bytes, posterUrl: poster.url, posterBytes: poster.bytes };
    },

    /**
     * Бичлэг бүрийн ХОЁР файлыг нэг `del` дуудлагаар устгана. Хагас очсон бичлэгийн (нэг файл нь алга) үед Blob API байхгүй
     * замыг алгасдаг гэж ҮЗСЭН (жинхэнэ store дээр шалгаагүй); алдаа өгвөл дуудагч `store_error` авч, үлдсэнийг шөнийн
     * цэвэрлэгээ (video-sweep.js) арилгана.
     * @param {string[]} ids
     */
    async remove(ids) {
      if (!Array.isArray(ids)) throw new TypeError('video-store: буруу id');
      for (const id of ids) assertId(id);
      await removeObjects(ids.flatMap((id) => [videoPath(id), posterPath(id)]));
    },

    removeObjects,

    /**
     * `video/` доорх объектууд (хуудаслан; LIST_HARD_STOP-оос цааш уншихгүй). Хуудас дуусахгүй бол (эвдэрсэн хариу) хагас
     * жагсаалт буцаахгүй — алдаа шиднэ (дуудагч хагас тоогоор «зай байна» гэж дүгнэхгүй).
     * @returns {Promise<{ pathname: string, uploadedAt: number, size: number }[]>}
     */
    async list() {
      const out = [];
      let cursor = '';
      for (let page = 0; page < LIST_MAX_PAGES; page++) {
        const r = await call((mod, o) => mod.list({ ...o, prefix: VIDEO_PREFIX, limit: LIST_HARD_STOP, ...(cursor ? { cursor } : {}) }));
        if (!r || !Array.isArray(r.blobs)) throw new VideoStoreBadResponse();
        for (const b of r.blobs) {
          if (!b || typeof b.pathname !== 'string') throw new VideoStoreBadResponse();
          if (!b.pathname.startsWith(VIDEO_PREFIX)) continue;
          // Огноо алга / 0 / null бол NaN (new Date(null) = 1970 → «48 цагаас хуучин» гэж уншигдана): цэвэрлэгээ NaN-ыг хөндөхгүй
          const at = b.uploadedAt == null ? NaN : new Date(b.uploadedAt).getTime();
          out.push({ pathname: b.pathname, uploadedAt: at > 0 ? at : NaN, size: Number(b.size) });
          if (out.length >= LIST_HARD_STOP) return out;
        }
        if (!r.hasMore || typeof r.cursor !== 'string' || !r.cursor) return out;
        cursor = r.cursor;
      }
      throw new VideoStoreBadResponse();
    },
  };
}
