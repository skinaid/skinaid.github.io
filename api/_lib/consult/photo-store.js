/**
 * «Онлайн үзлэг»-ийн ЗУРГИЙН хадгалалт — Vercel Blob-ийн тусдаа, ХУВИЙН (private) сан. Сайтын видеоны нийтийн сан (video-store.js)-тай
 * ямар ч холбоогүй: өөр сан, өөр тохиргоо (config.js consultPhotoConfig).
 *
 * Хувийн санд зургийн нийтийн холбоос гэж байхгүй: файлыг зөвхөн манай сервер, өөрийн эрхээр уншина (doctor-api.js нэвтрэлт, үзэх эрхийг
 * шалгасны дараа). Файл бүр `visits/<үзлэг>/<үе>-<санамсаргүй 32 hex>.jpg` (form-api.js upload) — үзлэгийг устгахад хавтсыг нь бүхлээр нь.
 *
 * SDK-ийн хоёр урхи:
 *   · Нэвтрэлтийг (`token` эсвэл `storeId` + `oidcToken`) дуудлага бүрт ИЛ дамжуулна. Аль нэг нь дутвал SDK чимээгүйхэн орчны хувьсагч руу
 *     шилжиж, НИЙТИЙН видеоны санг ашигладаг — `storeId`-г өгсөн ч Vercel-ийн token олдоогүй бол мөн адил. Тиймээс token-ийг өөрсдөө
 *     авч, байхгүй бол хүсэлт явуулахгүй.
 *   · `AbortSignal.timeout` хэрэглэхгүй (video-store.js-ийн тайлбар): SDK түүнийг дахин оролдох алдаа гэж үздэг.
 * Хадгалсны дараа буцаж ирсэн хаяг нь ЯГ манай хувийн санд байгааг тулгана; үгүй бол файлыг устгаж, алдаа өгнө.
 *
 * Лог бичихгүй. Дуудагч зөвхөн алдааны ангийн нэрийг логлоно (мессежид нь зам, хаяг орж болно).
 */
import { consultPhotoConfig } from '../config.js';

/** SDK-ийн нэг дуудлагын дээд хугацаа */
export const PHOTO_TIMEOUT_MS = 10_000;
/** Уншихад зөвшөөрөх дээд хэмжээ: илгээхэд ≤ 3 MB байсан */
const READ_MAX = 4_000_000;
const LIST_PAGES = 20;

const VISIT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const FILE = /^\d{1,9}-[0-9a-f]{32}$/;
const folder = (visit) => {
  if (typeof visit !== 'string' || !VISIT.test(visit)) throw new TypeError('photo-store: буруу үзлэг');
  return `visits/${visit}/`;
};
const path = (visit, file) => {
  if (typeof file !== 'string' || !FILE.test(file)) throw new TypeError('photo-store: буруу зураг');
  return `${folder(visit)}${file}.jpg`;
};

export class PhotoStoreError extends Error {
  /** @param {'not_configured'|'no_identity'|'timeout'|'bad_response'|'not_private'} code тогтмол код */
  constructor(code) {
    super(code);
    this.name = 'PhotoStoreError';
    this.code = code;
  }
}

// Vercel-ийн bundler (@vercel/nft) функцийн багцад ЗӨВХӨН тогтмол нэртэй `import('…')`-ийг оруулдаг
const defaultImporter = () => import('@vercel/blob');
const vercelIdentity = async () => (await import('@vercel/oidc')).getVercelOidcToken();

async function readAll(stream) {
  const parts = [];
  let size = 0;
  for await (const part of stream) {
    size += part.length;
    if (size > READ_MAX) throw new PhotoStoreError('bad_response');
    parts.push(part);
  }
  return Buffer.concat(parts);
}

/** @param {{ env?: Record<string, string|undefined>, importer?: () => Promise<any>, identity?: () => Promise<string>, timeoutMs?: number }} [opts] */
export function createPhotoStore(opts = {}) {
  const cfg = consultPhotoConfig(opts.env ?? process.env);
  const importer = opts.importer ?? defaultImporter;
  const identity = opts.identity ?? vercelIdentity;
  const timeoutMs = opts.timeoutMs ?? PHOTO_TIMEOUT_MS;
  const host = `${cfg.id.toLowerCase()}.private.blob.vercel-storage.com`;
  let lib = null;
  const sdk = () => {
    lib ??= Promise.resolve().then(importer).catch((e) => { lib = null; throw e; });
    return lib;
  };

  async function auth() {
    if (cfg.token) return { token: cfg.token };
    const oidcToken = await identity();
    if (typeof oidcToken !== 'string' || !oidcToken.trim()) throw new PhotoStoreError('no_identity');
    return { storeId: cfg.storeId, oidcToken };
  }
  /** SDK-ийн ажлыг нэвтрэлт, хугацааны хязгаартай нь гүйцэтгэнэ (бие уншихыг оролцуулаад) */
  async function call(run) {
    if (!cfg.id) throw new PhotoStoreError('not_configured');
    const mod = await sdk();
    const ctl = new AbortController();
    let timer;
    const expired = new Promise((_, reject) => {
      timer = setTimeout(() => { reject(new PhotoStoreError('timeout')); ctl.abort(); }, timeoutMs);
    });
    try {
      return await Promise.race([auth().then((who) => run(mod, { ...who, abortSignal: ctl.signal })), expired]);
    } finally {
      clearTimeout(timer);
    }
  }
  const isOurs = (url) => {
    try {
      return new URL(url).hostname === host;
    } catch {
      return false;
    }
  };

  return {
    configured: () => Boolean(cfg.id),
    /**
     * `allowOverwrite`: SDK хариу нь тасарсан хүсэлтээ өөрөө давтдаг. Файлын нэр оролдлого бүрт өөр тул өөр зургийг дарахгүй.
     * @param {string} visit @param {string} file @param {Buffer} bytes цэвэрлэсэн JPEG
     */
    async put(visit, file, bytes) {
      const to = path(visit, file);
      const res = await call((mod, o) => mod.put(to, bytes, { ...o, access: 'private', contentType: 'image/jpeg', addRandomSuffix: false, allowOverwrite: true }));
      if (res && res.pathname === to && isOurs(res.url)) return;
      await call((mod, o) => mod.del([to], o)).catch(() => {});
      throw new PhotoStoreError('not_private');
    },
    /** @returns {Promise<Buffer|null>} null = ийм зураг алга */
    get: (visit, file) => call(async (mod, o) => {
      const res = await mod.get(path(visit, file), { ...o, access: 'private', useCache: false });
      if (!res) return null;
      if (res.statusCode !== 200 || !res.stream) throw new PhotoStoreError('bad_response');
      return readAll(res.stream);
    }),
    /** Байхгүй файлыг устгах нь алдаа биш */
    remove: (visit, file) => call((mod, o) => mod.del([path(visit, file)], o)),
    /**
     * Үзлэгийн бүх файл (`keep`-ээс бусад): бүртгэгдэж амжаагүй үлдсэнийг ч оролцуулна. Илүү нэг ч файл үлдээгүй үед л буцна.
     * @param {string} visit @param {(file: string) => boolean} [keep] үлдээх үү
     */
    async removeAll(visit, keep = () => false) {
      const prefix = folder(visit);
      const stays = (p) => p.endsWith('.jpg') && keep(p.slice(prefix.length, -4));
      let cursor;
      for (let page = 0; page < LIST_PAGES; page += 1) {
        const res = await call((mod, o) => mod.list({ ...o, prefix, limit: 100, ...(cursor ? { cursor } : {}) }));
        if (!res || !Array.isArray(res.blobs)) throw new PhotoStoreError('bad_response');
        const found = res.blobs.map((x) => x.pathname);
        if (!found.every((p) => typeof p === 'string' && p.startsWith(prefix))) throw new PhotoStoreError('bad_response');
        const extra = found.filter((p) => !stays(p));
        // Устгасны дараа жагсаалтыг эхнээс нь дахин уншиж шалгана; энэ хуудсанд илүү файлгүй бол дараагийнх руу
        if (extra.length) await call((mod, o) => mod.del(extra, o));
        else if (!res.hasMore) return;
        cursor = extra.length ? undefined : res.cursor;
      }
      throw new PhotoStoreError('bad_response');
    },
  };
}
