/**
 * Admin «Нүүр хуудас» → «Видео бичлэг»: бичлэгийг шууд оруулах — POST https://www.skinaid.mn/api/admin-video (admin UI
 * дуудна). api/admin-video.js жинхэнэ deps-ээр холбоно; тест хуурамч deps тарина.
 *
 * Файл СЕРВЕРЭЭР ДАМЖИХГҮЙ: энэ route зөвхөн богино хугацааны (30 мин) presigned PUT холбоос олгож, хөтөч Vercel Blob руу
 * шууд илгээнэ (video-store.js). Нэр (`video/<32 hex>.mp4` | `.jpg`), төрөл, дээд хэмжээг СЕРВЕР тогтооно — `start` нь
 * хөтчийн илгээсэн id / нэр / төрөл / хэмжээг огт уншихгүй.
 *
 * Хамгаалалт (дарааллаар): Origin = https://www.skinaid.mn → Content-Type JSON → Firebase ID token (admin-auth.js: гарын
 * үсэг, aud/iss/exp, email_verified, allowlist = firestore.rules) → бие ≤ 4 KB → JSON → store холбосон эсэх → үйлдэл.
 * Token шалгахаас ӨМНӨ биеийг уншихгүй. Token, id, URL-ийг ХЭЗЭЭ Ч логлохгүй: логийн мөр = тогтмол мессеж + код
 * (нэвтрэлт) эсвэл алдааны ангийн нэр (store).
 *
 * Үйлдлүүд — хариу бүр `Cache-Control: no-store`; алдаа = `{ ok:false, error:<код> }`:
 *   · status — `{ limits }`: хөтөч жижигрүүлэхдээ баримтлах дээд хэмжээ (байт), үргэлжлэх хугацаа (с)
 *   · start  — сервер шинэ id үүсгэж ХОЁР presigned PUT холбоос (mp4 + нүүр зураг) буцаана: `{ id, video: { url,
 *              headers }, poster: { url, headers }, expiresAt (ms) }`. `headers` = хөтөч PUT-тэйгээ хамт илгээх
 *              толгойнууд (Content-Type-аас гадна). Өмнө нь тоолно: store-ийн объект + файл нь хараахан ирээгүй,
 *              хугацаа нь дуусаагүй зөвшөөрөл бүрд 2 (PERMITS_DOC). MAX_VIDEO_OBJECTS-оос их бол цэвэрлэгээг
 *              (video-sweep.js) НЭГ удаа ажиллуулж дахин тоолно; хэвээр бол 409 `store_full`. Олгох зөвшөөрлөө
 *              холбоосоос ӨМНӨ бүртгэнэ (уншсан хувилбар хэвээр бол л — зэрэг хүсэлт бие биенээ дарахгүй)
 *   · verify — id бүрийн ХОЁР файл store-д байгаа эсэх: байвал `{ url, bytes }` (store-ийн буцаасан нийтийн URL — сайтын
 *              зөвшөөрдөг HOSTED_VIDEO хэлбэртэй биш бол 502 `store_url`), аль нэг нь алга бол null
 *   · delete — нийтэлсэн агуулга (`public_content/home` → `values`)-д id нь байгаа бичлэгийг ҮЛДЭЭЖ (`kept`), бусдын хоёр
 *              файлыг устгана (`deleted`). Агуулга уншигдаагүй бол юу ч устгахгүй (503 `content_unavailable`). Баримт
 *              огт байхгүй (нүүр хуудсыг admin-аас хараахан хадгалаагүй) бол холбоосгүй гэж үзнэ — ГЭХДЭЭ зөвхөн
 *              `settings/site` баримт уншигдаж байвал: Firestore-ийн клиент аливаа 404-ийг «баримт алга» (null) болгодог
 *              тул буруу төсөл / сан руу заасан сервер нийтэлсэн бичлэгийг «холбоосгүй» гэж харж устгах ёсгүй.
 *              Устгасан бичлэгийн зөвшөөрлийг бүртгэлээс хасна (чадахгүй бол хугацаа нь өөрөө дуусна)
 * Store-ийн (Vercel Blob) болон зөвшөөрлийн бүртгэлийн (Firestore) алдаа = 502 `store_error`.
 */
import { randomBytes } from 'node:crypto';
import { AuthError, createTokenVerifier } from './admin-auth.js';
import { setWrite } from './firestore.js';
import { errorKind, HOSTED_VIDEO, UPLOAD_TTL_MS, VIDEO_ID, VIDEO_LIMITS, VIDEO_PREFIX } from './video-store.js';
import { CONTENT_DOC, runSweep } from './video-sweep.js';

/** Агуулгын баримт алга үед «энэ бол admin-ий бичдэг сан мөн» гэдгийг нотлох баримт (admin «Тохиргоо» хадгалдаг; deploy-ийн
 *  bake мөн уншдаг). Энэ ч алга бол сервер өөр газар уншиж байж магадгүй → юу ч устгахгүй. */
export const CONTENT_PROBE_DOC = 'settings/site';

/** admin-api.js → ADMIN_ORIGIN-тэй ижил (tools/test/admin-video-api.test.mjs тулгана) */
export const ADMIN_VIDEO_ORIGIN = 'https://www.skinaid.mn';
export const ADMIN_VIDEO_MAX_BODY = 4096;
/** Нэг хүсэлтэд шалгах / устгах бичлэгийн дээд тоо */
export const ADMIN_VIDEO_MAX_IDS = 20;
/** verify: store руу зэрэг шалгах бичлэгийн тоо (бичлэг бүр 2 уншилт; 20 id = 2 ээлж — функцийн 30 с-т багтана) */
export const ADMIN_VIDEO_CONCURRENCY = 10;
/** Store дахь `video/` объектын дээд тоо (бичлэг бүр 2 объект) — үүнээс их бол шинэ бичлэг эхлүүлэхгүй */
export const MAX_VIDEO_OBJECTS = 80;
/** Олгосон upload-ын зөвшөөрлүүд: `{ permits: { <id>: <дуусах хугацаа, ms> } }`. Зөвхөн серверийн баримт (firestore.rules —
 *  «бусад бүх зам: хориотой»; сервер IAM-аар бичнэ). Файл нь хараахан ирээгүй зөвшөөрөл бүр store-ийн дээд тоонд 2 объект
 *  болж тооцогдоно: хулгайлсан admin token-оор олон зөвшөөрөл зэрэг авч санг дүүргэхээс сэргийлнэ. Бичих бүрд хугацаа нь
 *  дууссаныг хасна (баримт ~40-өөс олон мөртэй болохгүй). */
export const PERMITS_DOC = 'video_permits/open';
/** Зөвшөөрлийн бүртгэлийн хугацаа = presigned холбоосын хугацаа (UPLOAD_TTL_MS) + цагийн зөрүүний нөөц */
export const PERMIT_MARGIN_MS = 60_000;
/** Эрхийн алдаа (401 биш 403): нэвтэрсэн ч admin биш */
const FORBIDDEN = new Set(['not_admin', 'email_not_verified', 'bad_provider']);

const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
});
const fail = (status, error) => json({ ok: false, error }, status);

/** ids → 1–20 давхардалгүй `<32 hex>` id; өөр бүхэн null */
export function cleanVideoIds(v) {
  if (!Array.isArray(v) || v.length < 1 || v.length > ADMIN_VIDEO_MAX_IDS) return null;
  const out = [];
  for (const x of v) {
    if (typeof x !== 'string' || !VIDEO_ID.test(x)) return null;
    if (!out.includes(x)) out.push(x);
  }
  return out;
}

/** Баримтын `permits` → хугацаа нь дуусаагүй, зөв хэлбэрийн зөвшөөрлүүд `{ id: until }` (I/O-гүй) */
export function openPermits(data, t) {
  const out = {};
  const m = data && data.permits;
  if (m && typeof m === 'object' && !Array.isArray(m)) {
    for (const [id, until] of Object.entries(m)) if (VIDEO_ID.test(id) && Number.isSafeInteger(until) && until > t) out[id] = until;
  }
  return out;
}

/** Store-ийн буцаасан URL-ууд яг энэ бичлэгийнх, сайтын зөвшөөрдөг хэлбэртэй эсэх (нүүр зураг = ижил зам, `.jpg`) */
function hostedPair(id, file) {
  return typeof file.url === 'string' && HOSTED_VIDEO.test(file.url) && file.url.endsWith(`/video/${id}.mp4`)
    && file.posterUrl === `${file.url.slice(0, -4)}.jpg`;
}

/**
 * @param {{
 *   store: { configured(): boolean, issue(id: string): Promise<any>, head(id: string): Promise<any>, remove(ids: string[]): Promise<void>,
 *     removeObjects(pathnames: string[]): Promise<void>, list(): Promise<{ pathname: string, uploadedAt: number }[]> },
 *   fs: { get(path: string): Promise<any>, commit(writes: object[]): Promise<any> },
 *   verifyIdToken?: (token: unknown) => Promise<unknown>, log?: (m: string) => void, origin?: string,
 *   now?: () => Date, newId?: () => string,
 * }} deps
 */
export function createAdminVideoHandler(deps) {
  const store = deps.store;
  const fs = deps.fs;
  const verify = deps.verifyIdToken ?? createTokenVerifier();
  const log = deps.log ?? ((m) => console.warn(m));
  const origin = deps.origin ?? ADMIN_VIDEO_ORIGIN;
  const now = deps.now ?? (() => new Date());
  const newId = deps.newId ?? (() => randomBytes(16).toString('hex'));

  /** Зөвшөөрлийн бүртгэл → { doc (precondition-д), open: хүчинтэй зөвшөөрлүүд } */
  async function readPermits(t) {
    const doc = await fs.get(PERMITS_DOC);
    return { doc, open: openPermits(doc && doc.data, t) };
  }
  /** Бүртгэлийг бүтнээр нь солино — уншсан хувилбар хэвээр бол л (өөр хүсэлт энэ хооронд бичсэн бол isPrecondition алдаа) */
  function writePermits(doc, open) {
    return fs.commit([setWrite(PERMITS_DOC, { permits: open }, doc ? { updateTime: doc.updateTime } : { exists: false })]);
  }

  /** start: store дүүрсэн эсэх (дүүрсэн бол цэвэрлэгээ НЭГ удаа) → зөвшөөрлийг бүртгэнэ → presigned PUT холбоосууд.
   *  Хүсэлтийн биеийг авахгүй. */
  async function start() {
    const t = now().getTime();
    let objects = await store.list();
    let permits = await readPermits(t);
    // Объект + файл нь хараахан ирээгүй зөвшөөрөл бүрд 2 (файл нь ирсэн бол объект нь аль хэдийн тоологдсон)
    const used = () => {
      const stored = new Set(objects.map((o) => String(o.pathname).slice(VIDEO_PREFIX.length, VIDEO_PREFIX.length + 32)));
      return objects.length + 2 * Object.keys(permits.open).filter((one) => !stored.has(one)).length;
    };
    if (used() > MAX_VIDEO_OBJECTS) {
      await runSweep({ store, fs, now });
      objects = await store.list();
    }
    if (used() > MAX_VIDEO_OBJECTS) return fail(409, 'store_full');
    const id = newId();
    const until = t + UPLOAD_TTL_MS + PERMIT_MARGIN_MS;
    try {
      await writePermits(permits.doc, { ...permits.open, [id]: until });
    } catch (e) {
      if (!(e && e.isPrecondition)) throw e;
      // Өөр зөвшөөрөл яг энэ хооронд бүртгэгдсэн: дахин уншиж, тоолж, НЭГ удаа дахин оролдоно (дахин зөрвөл store_error)
      permits = await readPermits(t);
      if (used() > MAX_VIDEO_OBJECTS) return fail(409, 'store_full');
      await writePermits(permits.doc, { ...permits.open, [id]: until });
    }
    const links = await store.issue(id);
    return json({
      ok: true,
      id,
      video: { url: links.video.url, headers: links.video.headers },
      poster: { url: links.poster.url, headers: links.poster.headers },
      expiresAt: links.expiresAt,
    });
  }

  /** verify: id бүрийн хоёр файл байгаа эсэх (зэрэг ≤ ADMIN_VIDEO_CONCURRENCY) */
  async function verifyFiles(ids) {
    const found = new Map();
    let next = 0;
    let foreign = false;
    const worker = async () => {
      while (next < ids.length) {
        const id = ids[next++];
        let file;
        try {
          file = await store.head(id);
        } catch (e) {
          next = ids.length; // нэг уншилт унавал үлдсэнийг эхлүүлэхгүй (хүсэлт бүхэлдээ store_error)
          throw e;
        }
        if (!file) found.set(id, null);
        else if (!hostedPair(id, file)) foreign = true;
        else found.set(id, { url: file.url, bytes: file.bytes });
      }
    };
    await Promise.all(Array.from({ length: Math.min(ADMIN_VIDEO_CONCURRENCY, ids.length) }, worker));
    if (foreign) return fail(502, 'store_url');
    return json({ ok: true, files: Object.fromEntries(ids.map((id) => [id, found.get(id)])) });
  }

  /** delete: нийтэлсэн агуулгад байгаа id-г үлдээж, бусдын хоёр файлыг устгана */
  async function removeFiles(ids) {
    let record;
    try {
      record = await fs.get(CONTENT_DOC);
    } catch {
      return fail(503, 'content_unavailable');
    }
    if (!record) {
      // Баримт огт алга = холбоосгүй — зөвхөн энэ сан admin-ий бичдэг сан мөн нь нотлогдвол (CONTENT_PROBE_DOC уншигдана)
      let probe;
      try {
        probe = await fs.get(CONTENT_PROBE_DOC);
      } catch {
        return fail(503, 'content_unavailable');
      }
      if (!probe) return fail(503, 'content_unavailable');
    }
    // Баримт байгаа ч `values` мөр биш = мэдэхгүй → юу ч устгахгүй
    const values = record ? (record.data ? record.data.values : undefined) : '';
    if (typeof values !== 'string') return fail(503, 'content_unavailable');
    const kept = ids.filter((id) => values.includes(id));
    const deleted = ids.filter((id) => !values.includes(id));
    if (deleted.length) {
      await store.remove(deleted);
      await dropPermits(deleted);
    }
    return json({ ok: true, deleted, kept });
  }

  /** Устгасан бичлэгийн зөвшөөрлийг бүртгэлээс хасна: болиулсан / бүтэлгүйтсэн оруулалт тоолуурт 30 минут үлдэхгүй.
   *  Чадахгүй бол (Firestore-ийн алдаа, зэрэг бичилт) юу ч хийхгүй — бүртгэл нь хугацаагаараа хүчингүй болно; устгалын
   *  хариу үүнээс хамаарахгүй. */
  async function dropPermits(ids) {
    try {
      const { doc, open } = await readPermits(now().getTime());
      if (!doc || !ids.some((one) => Object.hasOwn(open, one))) return;
      for (const one of ids) delete open[one];
      await writePermits(doc, open);
    } catch { /* хугацаа нь өөрөө дуусна */ }
  }

  return async function POST(request) {
    if ((request.headers.get('origin') ?? '') !== origin) return fail(403, 'origin');
    if (!/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) return fail(415, 'content_type');
    const m = /^Bearer ([A-Za-z0-9._-]+)$/.exec(request.headers.get('authorization') ?? '');
    try {
      await verify(m ? m[1] : '');
    } catch (e) {
      const code = e instanceof AuthError ? e.code : 'auth_error';
      // Google-ийн түлхүүр татагдаагүй = манай тал (503) — «нэвтрэлт буруу» гэж үзэхгүй
      if (code === 'certs_unavailable') return fail(503, 'auth_unavailable');
      log(`[video] admin: нэвтрэлт татгалзсан (${code})`);
      return FORBIDDEN.has(code) ? fail(403, 'forbidden') : fail(401, 'unauthorized');
    }
    if (Number(request.headers.get('content-length') ?? '0') > ADMIN_VIDEO_MAX_BODY) return fail(413, 'too_large');
    let raw;
    try {
      raw = await request.text();
    } catch {
      return fail(400, 'bad_json');
    }
    if (Buffer.byteLength(raw, 'utf8') > ADMIN_VIDEO_MAX_BODY) return fail(413, 'too_large');
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return fail(400, 'bad_json');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(400, 'bad_json');
    if (!store.configured()) return fail(503, 'not_configured');
    try {
      switch (body.action) {
        case 'status':
          return json({ ok: true, limits: VIDEO_LIMITS });
        case 'start':
          return await start();
        case 'verify':
        case 'delete': {
          const ids = cleanVideoIds(body.ids);
          if (!ids) return fail(400, 'bad_request');
          return await (body.action === 'verify' ? verifyFiles(ids) : removeFiles(ids));
        }
        default:
          return fail(400, 'bad_request');
      }
    } catch (e) {
      const kind = errorKind(e);
      log(`[video] admin: хадгалалтын алдаа (${kind})`);
      return fail(502, 'store_error');
    }
  };
}
