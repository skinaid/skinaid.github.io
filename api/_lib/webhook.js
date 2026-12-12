/**
 * Messenger webhook-ийн логик (api/messenger.js нь жинхэнэ deps-ээр холбоно; тест хуурамч deps тарина).
 *
 * GET  — subscribe verify: hub.verify_token = META_VERIFY_TOKEN (timing-safe) → hub.challenge, эс бөгөөс 403.
 * POST — 1) ТҮҮХИЙ body байт дээр X-Hub-Signature-256 (META_APP_SECRET; байхгүй = 503, буруу = 401) — JSON.parse-аас ӨМНӨ.
 *        2) parseWebhook: текстийг нууцлах, PSID-г hash (PSID_SALT), хавсралтын төрөл л. META_PAGE_ID-ээс бусдыг хаяна.
 *        3) Тохиргоо off → юу ч хадгалахгүй, 200. Яаралтай зогсоолт (kill switch; горим off биш) → мессежийн АГУУЛГЫГ
 *           хадгалахгүй; «хэн, хэзээ» тэмдгийг л (үйлчлүүлэгч бичсэн мөч, пэйжийн echo, handover) бүртгэж ярианы төлвийг
 *           шинэчилнэ (AI ажиллахгүй, юу ч илгээхгүй).
 *        4) `messenger_events/{id}` create (exists=false) — Meta-ийн давтан илгээлт нэг л мөр.
 *        5) 200 шууд (Meta 20 секундэд хариу хүлээдэг) → waitUntil: шинэ event-тэй яриа + гацсан event (≤ 2 яриа).
 *           Шинэ event-тэй ярианы PSID-г (хариу илгээх хүлээн авагч) pipeline-д САНАХ ОЙГООР дамжуулна — «Автомат» горимд
 *           хариуг ЗӨВХӨН энэ хүсэлтийн дотор илгээнэ; гацсан event-ийн нөхөлт (sweepStale, cron) PSID-гүй тул илгээхгүй.
 * Серверийн эрх (GCP) тохируулаагүй бол 200 (Meta дахин дахин илгээж subscription-ыг унтраахаас сэргийлнэ) + лог.
 * Firestore-ийн ТҮР зуурын алдаа (UNAVAILABLE, 5xx, сүлжээ) = 503 (Meta дахин илгээнэ); удаан үргэлжлэх алдаа (Spark
 * квот RESOURCE_EXHAUSTED, IAM/WIF-ийн эрх) = 200 + лог + статус — сүүдэр горимд event алдах нь Meta webhook-ийг
 * унтраахаас дээр. Body, толгой, PSID-г ХЭЗЭЭ Ч логлохгүй.
 */
import { metaConfig } from './social/meta-config.js';
import { verifyMetaSignature, verifyWebhookChallenge } from './social/meta-signature.js';
import { parseWebhook, psidHash } from './social/meta-events.js';
import { configStatus } from './config.js';
import { FirestoreError } from './firestore.js';
import { eventDocId } from './store.js';
import { WEBHOOK_BUDGET_MS } from './pipeline.js';
import { describeError } from './errors.js';

export const MAX_BODY_BYTES = 1_000_000;
const HEARTBEAT_MS = 10 * 60_000;

/** Body-г байт тоолж уншина (Content-Length байхгүй/худал, chunked үед ч MAX_BODY_BYTES-ээс хэтрэхгүй). Хэтэрвэл null. */
export async function readBody(request, max = MAX_BODY_BYTES) {
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.byteLength; }
  return out;
}

const text = (body, status, extra = {}) => new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...extra } });

/**
 * @param {{ env?: Record<string, string|undefined>, getRuntime: () => ({ store: any, pipeline: any } | null),
 *   now?: () => Date, log?: (m: string) => void }} deps
 *   getRuntime — серверийн эрх тохируулаагүй бол null
 */
export function createWebhookHandlers(deps) {
  const env = deps.env ?? process.env;
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? ((m) => console.warn(m));
  let lastHeartbeat = 0;

  async function GET(request) {
    const { verifyToken } = metaConfig(env);
    const challenge = verifyWebhookChallenge(new URL(request.url).searchParams, verifyToken);
    if (!challenge) return text('Forbidden', 403);
    return text(challenge, 200);
  }

  /**
   * @param {Request} request
   * @param {(p: Promise<unknown>) => void} waitUntil
   */
  async function POST(request, waitUntil) {
    const cfg = metaConfig(env);
    if (!cfg.appSecret || !cfg.psidKey) {
      log('[messenger] webhook: META_APP_SECRET эсвэл PSID_SALT тохируулаагүй');
      return text('Unavailable', 503);
    }
    const declared = Number(request.headers.get('content-length') ?? '0');
    if (declared > MAX_BODY_BYTES) return text('Too large', 413);
    const raw = await readBody(request);
    if (!raw) return text('Too large', 413);
    if (!verifyMetaSignature(raw, request.headers.get('x-hub-signature-256'), cfg.appSecret)) {
      log('[messenger] webhook: гарын үсэг таарсангүй');
      return text('Invalid signature', 401);
    }
    let body;
    try {
      body = JSON.parse(new TextDecoder().decode(raw));
    } catch {
      return text('Bad request', 400);
    }
    // phones — мессежийн авч яваа утас (чатаар цаг захиалах): ЗӨВХӨН энэ хүсэлтийн санах ойд, хадгалахгүй, логлохгүй
    const { events, phones } = parseWebhook(body);
    const ours = cfg.pageId ? events.filter((e) => e.pageId === cfg.pageId) : [];
    if (events.length && !cfg.pageId) log('[messenger] webhook: META_PAGE_ID тохируулаагүй — event хадгалсангүй');
    if (!ours.length) return text('OK', 200);

    const rt = deps.getRuntime();
    if (!rt) {
      log('[messenger] webhook: серверийн эрх (GCP) тохируулаагүй — event хадгалсангүй');
      return text('OK', 200);
    }

    const started = Date.now();
    // Давхардсан event-тэй яриаг ч боловсруулна: Meta хэсэгчилсэн 503-ийн дараа дахин илгээхэд өмнө нь үүссэн event
    // pending хэвээр байж болно (аудит 2026-11-25)
    /** psidHash → PSID (зөвхөн энэ хүсэлтийн санах ойд; Firestore, лог руу хэзээ ч үгүй) */
    const threads = new Map();
    /** event id → тэр мессежийн утас (зөвхөн энэ хүсэлтийн санах ойд; Firestore, лог руу хэзээ ч үгүй) */
    const livePhones = new Map();
    try {
      const settings = await rt.store.readSettings();
      // Яаралтай зогсоолт (горим унтраагаагүй): мессежийн АГУУЛГЫГ ХАДГАЛАХГҮЙ (текст, хавсралт, referral — үйлчлүүлэгчийнх ч,
      // пэйжийнх ч). Зөвхөн «хэн, хэзээ» гэсэн тэмдгийг бүртгэнэ: үйлчлүүлэгч бичсэн мөч, пэйжийн хариу (echo: аппын id),
      // яриа шилжүүлэлт (handover) — «ажилтан энэ ярианд хариулсан» гэдгийг мэдэхийн тулд (дахин асаахад бот ажилтны яриа руу
      // орж ирэхгүй; Meta-ийн автомат хариуг хэрэглэгчийн мессежээс ≤ 8 с гэдгээр нь ялгана). AI ажиллахгүй, юу ч илгээхгүй.
      const paused = !settings.active && settings.mode !== 'off';
      if (!settings.active && !paused) return text('OK', 200);
      for (const ev of ours) {
        const h = psidHash(ev.pageId, ev.psid, cfg.psidKey);
        if (paused) {
          const p = ev.payload || {};
          const marker = ev.kind === 'echo' || ev.kind === 'handover'
            ? { ...(p.app_id ? { app_id: p.app_id } : {}), ...(p.handover ? { handover: p.handover } : {}), ...(p.standby ? { standby: true } : {}) }
            : {};
          await rt.store.createEvent({ ...ev, payload: marker }, h);
          threads.set(h, null);
          continue;
        }
        // Манай апп-ын ӨӨРИЙН илгээсэн мессежийн echo: текстийг хадгалахгүй. Илгээсэн мессежийг outbound.js аль хэдийн
        // ХАДГАЛАГДАХ хувилбараар (захиалгын хураангуйд үйлчлүүлэгчийн нэрийн оронд «[нэр]») бичсэн; Meta-ийн echo бүтэн
        // текстийг (нэртэй) буцааж авчирдаг — түүнийг event-д үлдээвэл нэр 30 хоног хадгалагдана (аудит 2026-11-29).
        // Ангилалд app_id л хэрэгтэй (conversation-logic.js own_app).
        const ownEcho = ev.kind === 'echo' && Boolean(cfg.appId) && ev.payload?.app_id === cfg.appId;
        const { text: _echoText, ...echoPayload } = ev.payload ?? {};
        await rt.store.createEvent(ownEcho ? { ...ev, payload: echoPayload } : ev, h);
        threads.set(h, ev.psid);
        const phone = phones.get(ev.eventKey);
        if (phone) livePhones.set(eventDocId(ev.pageId, ev.eventKey), phone);
      }
      if (!threads.size) return text('OK', 200);
    } catch (e) {
      const code = e instanceof FirestoreError ? `firestore_${e.status || e.httpStatus}` : 'error';
      log(`[messenger] webhook: Firestore алдаа ${describeError(e)}`);
      if (e instanceof FirestoreError && e.isTransient) return text('Unavailable', 503);
      await rt.store.patchStatus({ lastError: { code: code.slice(0, 40), at: now() } }).catch(() => {});
      return text('OK', 200);
    }

    const t = now().getTime();
    const heartbeat = t - lastHeartbeat > HEARTBEAT_MS;
    if (heartbeat) lastHeartbeat = t;
    waitUntil((async () => {
      try {
        const deadline = started + WEBHOOK_BUDGET_MS;
        if (heartbeat) await rt.store.patchStatus({ lastWebhookAt: now(), config: configStatus(env) });
        // Пэйжийн шинэ echo-г хүлээх (pipeline.js handle — Meta-ийн автомат хариу мессежээсээ түрүүлж ирсэн байж болно) ЗӨВХӨН ганц
        // ярианы хүсэлтэд: яриануудыг дараалан боловсруулдаг тул хүлээлт бусад үйлчлүүлэгчийн хариуг саатуулж, хугацааг идэхгүй
        const echoWait = threads.size === 1;
        for (const [h, recipient] of threads) await rt.pipeline.processThread(h, { deadline, recipient, livePhones, echoWait });
        // Гацсан яриа энэ webhook-ийн өөрийнх нь байвал (түгжээ завгүй байсан) хүлээн авагчтай нь нөхнө
        await rt.pipeline.sweepStale({ maxThreads: 2, deadline, recipients: new Map([...threads].filter(([, p]) => p)), livePhones });
      } catch (e) {
        log(`[messenger] webhook дараах боловсруулалт: ${describeError(e)}`);
      }
    })());
    return text('OK', 200);
  }

  return { GET, POST };
}
