/**
 * Өдөр бүрийн cron (vercel.json → /api/cron/daily, УБ 04:00). Vercel нь `Authorization: Bearer <CRON_SECRET>`
 * толгойг автоматаар илгээнэ. Хийх ажил (хугацааны төсөв ~55 с, maxDuration 60):
 *   1. Гацсан event-тэй яриа (retryAt өнгөрсөн) — webhook-ийн waitUntil тасарсан бол нөхнө
 *   2. Хадгалах хугацаа: event 30, ноорог 180, илгээсэн мессежийн бүртгэл 180, ai_runs 400, echo загвар 90, өдрийн тоологч 90,
 *      орхисон eval 7 хоног; мессеж 180; чатаар хийсэн захиалгын бүртгэл 180 (нэр, утасгүй); орхигдсон захиалгын
 *      урсгалын төлөв (нэр, сонголт) — хугацаа (30 мин; төлбөр хүлээж буй бол hold + 24 цаг) дуусмагц;
 *      ноорогоос үүссэн жишээ (`x_`) сүүлд засснаас хойш 180 хоног (200-аар хуудаслан, хугацаа дуустал)
 *   1б. UB Beauty → settings/catalog үнэ, хугацаа (ub-catalog-sync.js; UBBEAUTY_SECRET_KEY-гүй бол алгасна)
 *   3. messenger_status/main: lastCronAt, env «тохируулсан эсэх» (boolean), Meta token-ийн шалгалт (байвал): `metaToken`
 *      (төлөв) + `metaTokenDetail` (Graph-ийн тоон код; амжилттай бол null)
 *   4. Нүүр хуудасны видеоны хадгалалт (Vercel Blob): хаана ч холбогдоогүй үлдсэн файлыг арилгана (video-sweep.js;
 *      store холбоогүй бол алгасна). Бусад бүх ажлын ДАРАА (статус бичихийн өмнө): удаан хариулах store нь хувийн
 *      мэдээллийн цэвэрлэгээ, хямралын шалгалтын хугацааг идэхгүй. Store-ийг `deps.videoStore`-оор авна — энэ файл
 *      Blob-ийн SDK-г ачаалахгүй
 * Хариунд зөвхөн тоо (хувийн мэдээлэлгүй).
 */
import { configStatus, cronSecret } from './config.js';
import { safeEqual } from './social/meta-signature.js';
import { checkPageToken, createMetaClient } from './social/meta-client.js';
import { metaConfig } from './social/meta-config.js';
import { COL } from './store.js';
import { describeError } from './errors.js';
import { syncUbCatalog } from './ub-catalog-sync.js';
import { runSweep } from './video-sweep.js';

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

/**
 * @param {{ env?: Record<string, string|undefined>, getRuntime: () => any, fetchImpl?: typeof fetch, now?: () => Date, budgetMs?: number,
 *   log?: (m: string) => void, videoStore?: { configured(): boolean, list(): Promise<any[]>, removeObjects(pathnames: string[]): Promise<void> } }} deps
 */
export function createCronHandler(deps) {
  const env = deps.env ?? process.env;
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? ((m) => console.error(m));
  return async function GET(request) {
    const secret = cronSecret(env);
    const auth = request.headers.get('authorization') ?? '';
    if (!secret || !safeEqual(auth, `Bearer ${secret}`)) return json({ ok: false }, 401);
    const rt = deps.getRuntime();
    if (!rt) return json({ ok: false, reason: 'not_configured' }, 503);

    const start = Date.now();
    // maxDuration 60 с: гацсан event (Claude-ийг ≤ start+15 с хүртэл эхлүүлнэ — pipeline AGENT_MIN_MS) → ≤ 45 с, дараа нь
    // хадгалах хугацааны цэвэрлэгээ өөрийн төсөвтэй (≤ 55 с)
    const deadline = start + (deps.budgetMs ?? 55_000);
    const sweepUntil = deadline - 10_000;
    const out = { ok: true, sweptThreads: 0, purged: {}, metaToken: null };
    try {
      out.sweptThreads = await rt.pipeline.sweepStale({ maxThreads: 20, deadline: sweepUntil });
      // UB Beauty → «Онцлох эмчилгээ»-ний үнэ, хугацаа (УБ 04:00; content-refresh build 04:17-д уншина). Цэвэрлэгээний
      // давталтаас ӨМНӨ (тэд хугацаа дуустал үргэлжилж болно); алдаа нь бусад ажлыг зогсоохгүй.
      // Хугацааны төсөв: Firestore get + UB fetch + commit (тус бүр ≤10 с) — 30 с-ээс бага үлдсэн бол алгасна (маргааш)
      out.ubCatalog = Date.now() < deadline - 30_000
        ? await syncUbCatalog({ fs: rt.store.fs, env, fetchImpl: deps.fetchImpl, now })
          .then((r) => r.status + (r.reason ? `:${r.reason}` : r.changed ? `:${r.changed}` : ''))
          .catch((e) => { log(`[ub-catalog] алдаа: ${describeError(e)}`); return 'error'; })
        : 'skipped:time';
      // Орхигдсон захиалгын урсгалын төлөв (нэр, сонгосон үйлчилгээ) — хугацаа дууссаныг арилгана. Урт цэвэрлэгээнээс ӨМНӨ,
      // хуудаслан (нэр «ихэвчлэн нэг хоногийн дотор» устах амлалт хоцрогдолд идэгдэхгүй)
      let cleared = 0;
      for (let page = 50, guard = 0; page === 50 && guard < 40 && Date.now() < deadline - 3000; guard++) {
        page = await rt.store.purgeBookingState(50);
        cleared += page;
      }
      out.purged.bookingState = cleared;
      // Хуудаслан устгана (өдрийн хязгааргүй — хоцрогдол хуримтлагдахгүй), хугацаа дуустал
      for (const c of [COL.events, COL.drafts, COL.runs, COL.echo, COL.usage, COL.status, COL.outbound, COL.chatBookings]) {
        let n = 0;
        for (let page = 200; page === 200 && Date.now() < deadline - 3000;) {
          page = await rt.store.purgeExpired(c, 200);
          n += page;
        }
        out.purged[c] = n;
      }
      let msgs = 0;
      for (let r = { threads: 20 }; r.threads === 20 && Date.now() < deadline - 3000;) {
        r = await rt.store.purgeThreadMessages(20);
        msgs += r.deleted;
      }
      out.purged.messages = msgs;
      if (Date.now() < deadline - 3000) out.purged.draftExamples = await rt.store.purgeDraftExamples(500);

      // Хямралын автомат зогсолт (үнэлгээ, алдааны дараалал, өдрийн зардал) — өдөрт нэг удаа ч шалгана
      if (rt.guard && Date.now() < deadline - 3000) {
        const c = await rt.guard.check({ ratings: true }).catch(() => null);
        out.crisis = c ? (c.trip ? c.reason : 'ok') : 'error';
      }
      // Пэйжийн token манай пэйжийнх, хүчинтэй эсэх (meta-client.js checkPageToken: `GET /me?fields=id`). Төлөв + Graph-ийн
      // ТООН код л хадгалагдана (token, мессежгүй) — admin «Серверийн төлөв»-д харуулна.
      const m = metaConfig(env);
      let metaTokenDetail = null;
      if (m.pageToken && m.pageId && Date.now() < deadline) {
        const { state, ...detail } = await checkPageToken(createMetaClient({ pageToken: m.pageToken, fetchImpl: deps.fetchImpl }), m.pageId);
        out.metaToken = state;
        if (Object.keys(detail).length) metaTokenDetail = detail;
      }
      // Нүүр хуудасны видеоны хадгалалт: 48 цагаас хуучин, нийтэлсэн агуулгад байхгүй файл (нэг удаад ≤ 10 — video-sweep.js).
      // Store өгөөгүй / холбоогүй бол алгасна; алдаа нь бусад ажлыг зогсоохгүй. СҮҮЛД ажиллана: хувийн мэдээллийн
      // цэвэрлэгээ, хямралын шалгалтын хугацааг идэхгүй. Хугацааны төсөв: жагсаалт + Firestore get + устгах (тус бүр
      // ≤ 10 с, ердийн үед < 1 с) — 30 с-ээс бага үлдсэн бол алгасна (маргааш)
      out.videos = !deps.videoStore ? 'skipped:not_configured'
        : Date.now() < deadline - 30_000
          ? await runSweep({ store: deps.videoStore, fs: rt.store.fs, now, log })
            .then((r) => (r.status === 'ok' ? `ok:${r.deleted}` : r.status))
            .catch(() => 'error')
          : 'skipped:time';
      await rt.store.patchStatus({ lastCronAt: now(), config: configStatus(env), metaToken: out.metaToken, metaTokenDetail });
    } catch (e) {
      log(`[messenger] cron алдаа: ${describeError(e)}`);
      await rt.store.patchStatus({ lastError: { code: `cron_${e?.status || e?.name || 'error'}`.slice(0, 40), at: now() } }).catch(() => {});
      return json({ ...out, ok: false }, 500);
    }
    return json(out);
  };
}
