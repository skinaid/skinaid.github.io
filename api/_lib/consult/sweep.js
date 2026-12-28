/**
 * «Онлайн үзлэг» — автомат шалгагч (api/cron/consult.js, vercel.json: 5 минут тутам). Хөтчөө хаасан үйлчлүүлэгчийн төлбөр орсныг
 * мэдэж урилга илгээх, бүтэлгүйтсэн илгээлтийг дахин оролдох, UB Beauty-д цаг шилжсэн / цуцлагдсан / эмч солигдсоныг урилгад тусгах,
 * хадгалах хугацаа дууссаныг устгах — бүгд runner.js advance()-аар, үзлэг тус бүрийн `nextAt` болсон үед. Дараа нь нэмэлт ажлууд (`jobs`):
 * бүртгэлгүй орсон үзлэгийг олох (unlinked.js), ажилтанд мэдэгдэх (alerts.js). Google, UB Beauty ажиллаж байгаа эсэхийг мөн тэмдэглэнэ:
 * удаан ажиллахгүй бол сайт захиалга авахаа зогсооно (settings.js blockers).
 *
 * `Authorization: Bearer <CRON_SECRET>` (Vercel автоматаар илгээнэ) байхгүй бол 401. Нэг ажиллагаанд ≤ DUE_LIMIT үзлэг, WORKERS зэрэг,
 * START_UNTIL_MS-ээс хойш шинийг эхлүүлэхгүй (функцийн хугацаа 60 с) — үлдсэнийг дараагийн ажиллагаа авна (хамгийн удаан
 * хүлээснээс нь). Нэг үзлэгийн алдаа бусдыг зогсоохгүй. Хариу, бүртгэл = зөвхөн тоо, цаг, код.
 */
import { CONSULT_SERVICE_ID } from '../../../assets/js/consult-rules.js';
import { sameText } from './crypto.js';
import { GoogleError, googleCode } from './google-http.js';

export const DUE_LIMIT = 40;
export const WORKERS = 4;
export const START_UNTIL_MS = 30_000;
export const JOBS_UNTIL_MS = 40_000;
/**
 * Алдаа гарсан үзлэгийг дараагийн ажиллагаанд дахин (ихэвчлэн түр саатал); гурав дахиасаа урт завсартай: байнга алдаа өгдөг нэг баримт
 * бусдын ээлжийг эзлэхгүй
 */
export const RETRY_MS = 4 * 60_000;
export const PARK_MS = 30 * 60_000;
/**
 * Google-ийн холболтыг цаг тутам шинэ token авч шалгана: тасарсан бол дараагийн захиалгаас өмнө сайт зарахаа зогсоож (settings.js blockers),
 * админд харагдана. Бүтэлгүйтсэн бол сэргэтэл нь ажиллагаа бүрд дахин (`googleBad` = хэзээнээс хойш). Удаан (6 сар) ашиглаагүй зөвшөөрлийг
 * Google өөрөө хүчингүй болгодог — энэ шалгалт түүнээс мөн сэргийлнэ.
 */
export const GOOGLE_CHECK_MS = 3_600_000;

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const kindOf = (e) => (e && e.name === 'FirestoreError' ? `firestore_${e.status || e.httpStatus}` : String((e && e.name) || 'Error').replace(/[^\w]/g, '').slice(0, 40));

const time = (v) => (Number.isSafeInteger(v) ? v : 0);

/**
 * @param {{ store: any, runner: { advance(id: string, opts?: object): Promise<any> }, google: { configured(): boolean, getAccessToken(o?: object): Promise<string> },
 *   ub: { configured(): boolean, doctors(serviceId: string): Promise<{ doctors: any[] } | { error: string }> }, secret: string, ready: () => boolean, jobs?: Record<string, (info: object) => Promise<any>>, now?: () => number, log?: (m: string) => void }} deps
 */
export function createConsultCron(deps) {
  const { store, runner, google, ub, secret } = deps;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((m) => console.warn(m));

  /** @returns {Promise<{ googleAt: number, google: string, googleBad: number }>} */
  async function checkGoogle(last) {
    const bad = time(last.googleBad);
    if (!google.configured() || (!bad && now() - time(last.googleAt) < GOOGLE_CHECK_MS)) {
      return { googleAt: time(last.googleAt), google: typeof last.google === 'string' ? last.google : '', googleBad: bad };
    }
    try {
      await google.getAccessToken({ fresh: true });
      return { googleAt: now(), google: 'ok', googleBad: 0 };
    } catch (e) {
      return { googleAt: now(), google: e instanceof GoogleError ? googleCode(e) : kindOf(e), googleBad: bad || now() };
    }
  }

  /**
   * UB Beauty манай түлхүүрээр онлайн үзлэгийн эмч нарыг хэлж байна уу (`ubBad` = хэзээнээс хойш үгүй). Түлхүүр нь солигдсон, суваг
   * хаагдсан бол үзлэг бүр ээлжээ хүлээлгүй энд баригдана; «ok» үед л «ийм захиалга алга» гэсэнд нь итгэнэ (unlinked.js)
   */
  async function checkUb(last) {
    const r = ub.configured() ? await ub.doctors(CONSULT_SERVICE_ID) : { error: 'key' };
    const code = r.error || (r.doctors.length ? 'ok' : 'no_doctors');
    return { ub: code, ubBad: code === 'ok' ? 0 : time(last.ubBad) || now() };
  }

  return async function GET(request) {
    if (!secret || !sameText(request.headers.get('authorization') ?? '', `Bearer ${secret}`)) return json({ ok: false }, 401);
    if (!deps.ready()) return json({ ok: false, reason: 'not_configured' }, 503);
    const startedAt = now();
    const out = { due: 0, done: 0, failed: 0, left: 0 };
    try {
      const ids = await store.due(DUE_LIMIT);
      out.due = ids.length;
      const queue = [...ids];
      const work = async () => {
        while (queue.length && now() - startedAt < START_UNTIL_MS) {
          const id = queue.shift();
          try {
            await runner.advance(id, { startedAt: now() });
            out.done += 1;
          } catch (e) {
            out.failed += 1;
            log(`[consult] шалгагч: нэг үзлэг амжилтгүй (${kindOf(e)})`);
            await store.park(id, RETRY_MS, PARK_MS).catch(() => {});
          }
        }
      };
      await Promise.all(Array.from({ length: WORKERS }, work));
      out.left = queue.length;
      const info = await store.sweepInfo();
      const checks = Object.assign({}, ...(await Promise.all([checkGoogle(info), checkUb(info)])));
      await store.saveSweep({ at: now(), ...out, ...checks });
      for (const [name, job] of Object.entries(deps.jobs ?? {})) {
        if (now() - startedAt >= JOBS_UNTIL_MS) break;
        await job({ ...info, ...checks }).catch((e) => log(`[consult] шалгагч: ${name} амжилтгүй (${kindOf(e)})`));
      }
      return json({ ok: true, ...out });
    } catch (e) {
      log(`[consult] шалгагч: алдаа (${kindOf(e)})`);
      return json({ ok: false, ...out }, 500);
    }
  };
}
