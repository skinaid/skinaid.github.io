/**
 * Нүүр хуудасны видеоны хадгалалтын цэвэрлэгээ — хаана ч холбогдоогүй үлдсэн файл (admin оруулчихаад хадгалаагүй; мөрийг
 * хассан ч устгах хүсэлт нь хүрээгүй). Өдөр бүрийн cron (cron.js) дуудна; admin шинэ бичлэг эхлүүлэхэд store дүүрсэн бол
 * (admin-video-api.js) мөн нэг удаа.
 *
 * Устгах дүрэм — БҮГД зэрэг биелсэн объект л:
 *   · нэр нь яг манай хэлбэр: `video/<32 hex>.mp4` | `.jpg` (VIDEO_OBJECT) — өөр юуг ч хөндөхгүй
 *   · оруулснаас хойш 48 цагаас ИЛҮҮ өнгөрсөн (admin оруулчихаад хадгалаагүй байж болно)
 *   · id нь нийтэлсэн агуулга (`public_content/home` → `values` мөр)-д ХААНА Ч байхгүй
 *   · нэг удаад ≤ 10 объект (буруу дүгнэлтийн хохирлыг хязгаарлана; үлдсэн нь дараагийн шөнө)
 * Агуулгын баримт уншигдаагүй, ОЛДООГҮЙ эсвэл `values` нь мөр биш бол ЮУ Ч УСТГАХГҮЙ: Firestore-ийн клиент аливаа 404-ийг
 * «баримт алга» (null) гэж буцаадаг — тэр үед «холбоос алга» гэж дүгнэвэл store бүхэлдээ устана.
 */
import { errorKind, VIDEO_OBJECT, VIDEO_PREFIX } from './video-store.js';
import { describeError } from './errors.js';

/** Нүүр хуудасны нийтэлсэн агуулга (admin/m-content.js бичнэ): `values` = JSON мөр */
export const CONTENT_DOC = 'public_content/home';
export const SWEEP_GRACE_MS = 48 * 3_600_000;
export const SWEEP_MAX = 10;

/**
 * Устгах объектын нэрс — хуучнаас нь эхлэн (I/O-гүй).
 * @param {{ blobs: { pathname: string, uploadedAt: number }[], values: unknown, now: number|Date, graceMs?: number, max?: number }} a
 * @returns {string[]}
 */
export function planSweep({ blobs, values, now, graceMs = SWEEP_GRACE_MS, max = SWEEP_MAX }) {
  if (typeof values !== 'string' || !Array.isArray(blobs)) return [];
  const t = Number(now);
  if (!Number.isFinite(t) || !Number.isFinite(graceMs) || !(max > 0)) return [];
  const idOf = (pathname) => pathname.slice(VIDEO_PREFIX.length, VIDEO_PREFIX.length + 32);
  const old = blobs
    .filter((b) => b && typeof b.pathname === 'string' && VIDEO_OBJECT.test(b.pathname)
      && Number.isFinite(b.uploadedAt) && t - b.uploadedAt > graceMs
      && !values.includes(idOf(b.pathname)))
    .sort((a, b) => a.uploadedAt - b.uploadedAt || (a.pathname < b.pathname ? -1 : a.pathname > b.pathname ? 1 : 0));
  return [...new Set(old.map((b) => b.pathname))].slice(0, Math.trunc(max));
}

/**
 * @param {{ store: { configured(): boolean, list(): Promise<{ pathname: string, uploadedAt: number }[]>, removeObjects(pathnames: string[]): Promise<void> },
 *   fs: { get(path: string): Promise<any> }, now?: () => Date|number, log?: (m: string) => void }} deps
 * @returns {Promise<{ status: string, deleted: number }>} status: 'ok' | 'skipped:<шалтгаан>'; deleted = устгасан объектын тоо
 */
export async function runSweep({ store, fs, now = () => new Date(), log = () => {} }) {
  const skip = (reason) => ({ status: `skipped:${reason}`, deleted: 0 });
  if (!store || !store.configured()) return skip('not_configured');
  let blobs;
  try {
    blobs = await store.list();
  } catch (e) {
    const kind = errorKind(e);
    log(`[video] цэвэрлэгээ: store уншигдсангүй (${kind})`);
    return skip('store_error');
  }
  // Агуулгыг жагсаалтын ДАРАА, устгахын яг өмнө уншина — admin тэр завсарт хадгалсан бол шинэ холбоос нь харагдана
  let record;
  try {
    record = await fs.get(CONTENT_DOC);
  } catch (e) {
    const reason = describeError(e);
    log(`[video] цэвэрлэгээ: агуулга уншигдсангүй (${reason})`);
    return skip('read_error');
  }
  if (!record) return skip('no_document');
  const values = record.data ? record.data.values : undefined;
  if (typeof values !== 'string') return skip('bad_values');
  const doomed = planSweep({ blobs, values, now: now() });
  if (!doomed.length) return { status: 'ok', deleted: 0 };
  try {
    await store.removeObjects(doomed);
  } catch (e) {
    const kind = errorKind(e);
    log(`[video] цэвэрлэгээ: устгаж чадсангүй (${kind})`);
    return skip('store_error');
  }
  return { status: 'ok', deleted: doomed.length };
}
