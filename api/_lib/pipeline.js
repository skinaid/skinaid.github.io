/**
 * Messenger AI — нэг ярианы event-үүдийг дараалан боловсруулна (webhook-ийн waitUntil болон өдөр бүрийн cron).
 *
 *   lockThread (optimistic, 120 с; авч чадаагүй бол 2 с тутам ≤ 3 удаа хүлээнэ) → pending event-үүд → echo загварын hash
 *   → planBatch (conversation-logic.js) → мессеж + thread-ийн төлөв → agent: ноорог | зураг: LLM-гүй ноорог | юу ч үгүй
 *   → event-ийн эцсийн төлөв НООРОГТОЙ НЭГ commit-д → түгжээ тайлах → pending үлдсэн бол дахин (хугацааны төсөв дотор).
 *
 * Хугацааны төсөв (Vercel Hobby, maxDuration 60 с): `deadline`-аас 30 с-ээс бага үлдвэл Claude-ийг дуудахгүй — event
 * pending үлдэж дараагийн webhook / cron нөхнө. Функц агентын явцад тасарвал event pending хэвээр (ноорог алдагдахгүй).
 * Нэг ярианд өдөрт ≤ THREAD_DAILY_AGENT_MAX удаа Claude (нэг хэрэглэгч сарын таг, Spark квотыг дуусгахаас сэргийлнэ).
 *
 * Илгээлт («Автомат» горим): яриа «АМЬД» (`isLive`: горим auto, зогсоолтгүй, үзэгчид таарсан) үед л —
 *   · echo-г `strict` бодлогоор ангилна (тодорхойгүй echo = ажилтан → бот чимээгүй);
 *   · агентын буцаасан `send` саналыг outbound.js `sendGuarded`-аар илгээнэ (илгээх ЦОР ГАНЦ зам; бүх хамгаалалт тэнд);
 *   · ажилтанд шилжүүлсэн (handoff, зураг) бол яриаг `human` болгоно — бот 12 цаг (ажилтан хариулбал түүнээс хойш) чимээгүй.
 * Бусад бүх ярианд сүүдэр хэвээр: ноорог л, юу ч илгээхгүй. `recipient` (PSID) зөвхөн webhook-оос санах ойгоор ирнэ —
 * хадгалахгүй, логлохгүй; cron / гацсан event-ийн нөхөлтөд байхгүй тул тэнд хэзээ ч илгээхгүй.
 *
 * Чатаар цаг захиалах (`deps.booking` — booking/engine.js; байхгүй = унтраалттай): амьд ярианд захиалгын товч (`BK:`) дарсан
 * эсвэл урсгал идэвхтэй бол агентын салааны ЭХЭНД (Claude-ийн тоо, хугацааны шалгалтаас өмнө) engine шийднэ — LLM-гүй
 * ноорог (agent.flowDraft) → sendGuarded (kind 'booking'). Дараагийн алхмын төлөв ЗӨВХӨН илгээгдсэн үед бичигдэнэ
 * (`threadFieldsOnSent`). Утас (`livePhones`: event id → дугаар) PSID-тэй адил зөвхөн санах ойгоор, хариулж буй event-ийнх л.
 * Ажилтан оролцсон / ажилтанд шилжүүлсэн бол урсгал цуцлагдана.
 */
import { FirestoreError } from './firestore.js';
import { describeError } from './errors.js';
import { MAX_ATTEMPTS, ubDay } from './store.js';
import { AUTOMATION_TEMPLATE_MIN_CONVERSATIONS, echoFingerprint, planBatch } from './social/conversation-logic.js';
import { isLive } from './social/settings-logic.js';
import { holdLive as bookingHoldLive, isActive as bookingActive } from './booking/flow.js';

export const ROUNDS_MAX = 6;
/** Claude-ийг дуудахад шаардлагатай үлдэгдэл хугацаа (Claude timeout 25 с + Firestore) */
export const AGENT_MIN_MS = 30_000;
/** Амьд ярианд (Claude-ийн дараа илгээлт: Graph ≤ 8 с + хэд хэдэн Firestore бичилт) илүү нөөц — функц 60 с-т багтана */
export const AGENT_MIN_LIVE_MS = 35_000;
export const LOCK_POLL_MS = 2000;
export const LOCK_POLLS = 3;
/** Хүлээн авагчтай (webhook-ийн) боловсруулалт түгжээг удаан хүлээнэ — хариуг зөвхөн энэ хүсэлт л илгээж чадна */
export const LOCK_POLLS_RECIPIENT = 10;
/** Түгжээ тайлах бичилтийн оролдлого (ярианы төлөв — «ажилтанд шилжүүлсэн» — алдагдахгүй байх) */
export const RELEASE_ATTEMPTS = 3;
/** Түгжээ тайлах дахин оролдлогод зарцуулах дээд хугацаа (бодит цаг — Firestore timeout функцийн хугацааг идэхгүй) */
const RELEASE_RETRY_BUDGET_MS = 6000;
/** Claude-ийн түр алдааны дараа шууд дахин оролдохын өмнөх завсар */
export const RETRY_PAUSE_MS = 1000;
export const THREAD_DAILY_AGENT_MAX = 40;
/** Webhook-ийн waitUntil-ийн төсөв (maxDuration 60 с) */
export const WEBHOOK_BUDGET_MS = 50_000;
/** Захиалгын урсгал цуцлагдахад thread-ээс арилгах талбар */
const BOOKING_CLEAR = Object.freeze({ booking: null, bkExpireAt: null });

/** Алдааны код (мессежийн агуулга, текстийг логлохгүй) */
function errorCode(e) {
  if (e instanceof FirestoreError) return `firestore_${e.status || e.httpStatus}`;
  return String((e && e.message) || 'error').split(/[:\s]/)[0].slice(0, 60) || 'error';
}
const asDate = (v) => (v instanceof Date && !Number.isNaN(v.getTime()) ? v : null);

/**
 * @param {{ store: ReturnType<import('./store.js').createStore>, agent: ReturnType<import('./agent.js').createAgent>,
 *   outbound?: ReturnType<import('./outbound.js').createOutbound> | null,
 *   booking?: ReturnType<import('./booking/engine.js').createBookingEngine> | null,
 *   ownAppId: string|null, now?: () => Date, log?: (m: string) => void, sleep?: (ms: number) => Promise<void>,
 *   clock?: () => number }} deps   clock — хугацааны төсөвт (тест тарьна); outbound байхгүй = хэзээ ч илгээхгүй (сүүдэр)
 */
export function createPipeline(deps) {
  const { store, agent } = deps;
  const outbound = deps.outbound ?? null;
  /** Чатаар цаг захиалах engine — байхгүй бол бүх зүйл хуучнаар */
  const booking = deps.booking ?? null;
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? ((m) => console.warn(m));
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const clock = deps.clock ?? Date.now;

  /**
   * Амьд ярианд агентын үр дүнг хүргэнэ: `send` санал → sendGuarded; ажилтанд шилжүүлсэн бол яриаг хүнд.
   * Буцаах = thread-д бичих талбар (түгжээ тайлахад). Алдаа гарсан ч event аль хэдийн дууссан — дахин оролдохгүй.
   */
  async function deliver({ psidHash, recipient, r, plan, nextThread, events, actions }) {
    const fields = {};
    if (r.send) {
      const replyTo = events.find((e) => e.id === plan.action.replyToEventId);
      let res;
      try {
        res = await outbound.sendGuarded({
          psidHash, recipient, eventId: plan.action.replyToEventId, draftId: r.draftId, kind: r.send.kind, text: r.send.text,
          quickReplies: r.send.quickReplies, thread: nextThread, standby: plan.action.standby === true, answeredAt: replyTo?.eventTime ?? null,
          // Захиалгын алхам: товч, хадгалагдах хувилбар (нэргүй), зөвхөн илгээгдсэн үед бичих дараагийн төлөв
          ...(r.send.buttons ? { buttons: r.send.buttons } : {}),
          ...(r.send.storeText ? { storeText: r.send.storeText } : {}),
          ...(r.send.onSent ? { threadFieldsOnSent: r.send.onSent } : {}),
        });
      } catch (e) {
        log(`[messenger] илгээх замын алдаа: ${describeError(e)}`);
        res = { sent: false, reason: 'error', threadFields: {} };
      }
      actions.push(res.sent ? `sent_${r.send.kind}` : `nosend_${res.reason}`);
      Object.assign(fields, res.threadFields);
    }
    // Ажилтанд шилжүүлсэн (эрсдэлтэй сэдэв, зураг, таг, AI татгалзсан/алдаа): мэдэгдэл хүрсэн эсэхээс үл хамааран бот энэ
    // ярианд чимээгүй болно — ажилтан хариулах хүртэл (эсвэл 12 цаг). Зөвхөн стикер (quiet) бол шилжүүлэхгүй.
    // Захиалгын урсгал байсан бол цуцлагдана (ажилтан үргэлжлүүлнэ)
    if (r.route === 'handoff' && !r.quiet) Object.assign(fields, { state: 'human', humanSince: now(), lastBotSentAt: null }, nextThread?.booking ? BOOKING_CLEAR : {});
    return fields;
  }

  /** Амьд ярианд AI хариулж чадаагүй (алдаа, хязгаар): LLM-гүй «ажилтанд дамжууллаа» ноорог → хүргэнэ → яриа хүнд */
  async function fallback({ psidHash, recipient, plan, nextThread, events, actions, reason, eventStatus, batchText }) {
    const r = await agent.fallbackDraft({ psidHash, replyToEventId: plan.action.replyToEventId, eventStatus, thread: nextThread, live: true, reason, batchText });
    actions.push(`fallback_${reason}`);
    return deliver({ psidHash, recipient, r, plan, nextThread, events, actions });
  }

  /**
   * Нэг тойрог. Буцаах: { release } — түгжээ тайлахад thread-д бичих нэмэлт талбар; { stop } — энэ удаад зогсох.
   */
  async function handle(psidHash, thread, events, actions, deadline, recipient, round, livePhones) {
    const settings = await store.readSettings();
    // Яаралтай зогсоолт (горим унтраагаагүй): webhook зөвхөн пэйжийн echo / handover-ыг (текстгүй) хадгалдаг — төлвийг л
    // шинэчилнэ (ажилтан хариулсан эсэх), ямар ч үйлдэл хийхгүй. Дахин асаахад бот ажилтны яриа руу орж ирэхгүй (аудит).
    const paused = !settings.active && settings.mode !== 'off';
    const mode = settings.active || paused ? settings.mode : 'off';
    // Амьд яриа: бот шууд хариулж болно (эцсийн шалгалтыг sendGuarded илгээхийн өмнө дахин хийнэ). liveIfOn — зогсоолтыг
    // үл тооцвол амьд (зогсоолтын үед ч echo-г strict-ээр ангилна)
    const liveIfOn = Boolean(outbound) && mode !== 'off' && isLive({ ...settings, killSwitch: false }, psidHash);
    const live = settings.active && liveIfOn;
    // Давтагдсан текстийн бүртгэл (Meta-ийн загвар) — зөвхөн сүүдэр ярианд, манай ботын өөрийн echo-г оруулахгүй (ботын нэг
    // өгүүлбэр 3 ярианд явсны дараа ажилтны ижил өгүүлбэр «автомат» болдог байв — аудит)
    const fps = liveIfOn ? [] : events.filter((e) => e.kind === 'echo' && !(deps.ownAppId && e.payload.app_id === deps.ownAppId)).map((e) => echoFingerprint(e.payload.text));
    const automationHashes = mode === 'off' || !fps.length ? new Set() : await store.automationHashes(psidHash, fps, AUTOMATION_TEMPLATE_MIN_CONVERSATIONS);
    const conv = {
      state: thread.state === 'human' || thread.state === 'paused' ? thread.state : 'bot',
      humanSince: asDate(thread.humanSince),
      lastStaffAt: asDate(thread.lastStaffAt),
      lastUserAt: asDate(thread.lastUserAt),
    };
    // Өмнөх оролдлогоор аль хэдийн хадгалсан echo (дахин боловсруулалт) — ангиллыг нь хэвээр ашиглана (+1 read/echo; echo цөөн)
    const echoIds = mode === 'off' ? [] : events.filter((e) => e.kind === 'echo').map((e) => e.id);
    const knownEchoes = echoIds.length ? await store.readEchoMessages(psidHash, echoIds) : new Map();
    const plan = planBatch(conv, events, { mode, ownAppId: deps.ownAppId, now: now(), automationHashes, knownEchoes, echoPolicy: liveIfOn ? 'strict' : 'shadow', stateOnly: paused });
    // Зогсоолтын үед мессежийн мөр БИЧИХГҮЙ (текстгүй тэмдэг л ирдэг — ботын урьдчилан бичсэн мөрийг хоосноор дарахгүй)
    await store.saveBatch(psidHash, paused ? { ...plan, messages: [] } : plan, thread);
    const nextThread = { ...thread, ...plan.conversation };
    // Ажилтан оролцож байгаа ярианд ботын «сүүлд илгээсэн» мөчийг арилгана — бот буцаж ирэхдээ дахин танилцуулна
    const base = plan.conversation.state !== 'bot' && thread.lastBotSentAt ? { lastBotSentAt: null } : {};
    // Ажилтан энэ ярианд оролцсон — захиалгын урсгал цуцлагдана (ажилтан үргэлжлүүлнэ)
    if (plan.conversation.state !== 'bot' && thread.booking) Object.assign(base, BOOKING_CLEAR);
    // Энэ багцын ХАРИУЛААГҮЙ хэрэглэгчийн мессежүүд — эрсдэлийн дохионы оролтод заавал орно (дараалал алдагдсан ч);
    // ажилтны аль хэдийн хариулсан мессеж орохгүй
    let batchText = plan.unanswered ?? [];
    const ctx = { psidHash, recipient, plan, nextThread, events, actions, batchText };
    // «Ажилтанд дамжууллаа» нөөц хариу ЗӨВХӨН хүлээн авагчтай (webhook) үед: мэдэгдлийг үйлчлүүлэгчид хүргэж чадахгүй
    // нөхөлтөд (cron) яриаг хүнд шилжүүлээд ботыг 12 цаг дуугүй болгохгүй — хуучнаар дахин оролдоно
    const canFallback = live && Boolean(recipient);

    if (plan.action.type === 'agent') {
      // --- Чатаар цаг захиалах: Claude-ийн тоо, хугацааны шалгалтаас ӨМНӨ (алхам хурдан, LLM-гүй) ---
      const replyTo = events.find((e) => e.id === plan.action.replyToEventId) ?? null;
      const bookingOn = Boolean(booking) && live && Boolean(recipient) && Boolean(replyTo) && plan.action.standby !== true && booking.enabled(settings, psidHash);
      /** Агентад өгөх hook — ЭНЭ дуудлагын closure (агент engine-ийг эзэмшихгүй; admin-ийн туршилтад хэзээ ч очихгүй) */
      let flow = null;
      if (bookingOn) {
        if (booking.engaged(nextThread, replyTo, now())) {
          // Багцын хэрэглэгчийн бүх мессеж (хавсралт ч — асуулт + зураг хамт ирвэл урсгал биш, AI зам шийднэ)
          const users = events.filter((e) => e.kind === 'message' || e.kind === 'attachment' || e.kind === 'postback').sort((a, b) => a.eventTime.getTime() - b.eventTime.getTime());
          const fr = await booking.handle({
            psidHash, thread: nextThread, event: replyTo, deadline,
            batch: {
              texts: batchText,
              codes: users.map((e) => e.payload.quick_reply || e.payload.postback || null),
              events: users.map((e) => ({ id: e.id, text: String(e.payload.text ?? ''), code: e.payload.quick_reply || e.payload.postback || null })),
            },
            // Утас — ЗӨВХӨН хариулж буй мессежийнх (өөр мессежийн дугаартай хэзээ ч хослуулахгүй)
            livePhone: livePhones?.get(replyTo.id) ?? null,
            preflight: () => outbound.preflight({ psidHash, recipient, kind: 'booking', thread: nextThread, standby: false, answeredAt: replyTo.eventTime }),
          });
          // Нэрийн алхамд бичсэн мөрүүд — үр дүн ямар ч байсан (алдаа, хойшлуулалт, AI зам) хадгалсан текстийг «[нэр]» болгоно;
          // агентад өгөх багцын текстээс ч арилгана (ноорогийн userText-д нэр үлдэхгүй)
          const maskIds = Array.isArray(fr.maskEventIds) ? fr.maskEventIds : [];
          if (maskIds.length) {
            for (const id of maskIds) await store.maskUserMessage(psidHash, id);
            const hidden = new Set(users.filter((e) => maskIds.includes(e.id)).map((e) => e.payload.text));
            batchText = batchText.map((x) => (hidden.has(x) ? '[нэр]' : x));
            ctx.batchText = batchText;
          }
          if (fr.type === 'defer') {
            actions.push('deadline');
            return { release: { ...base }, stop: true };
          }
          if (fr.type === 'drop') {
            await store.finishEvents(plan.eventStatus);
            actions.push('flow_blocked');
            return { release: { ...base, ...fr.always } };
          }
          if (fr.type === 'reply') {
            const r = await agent.flowDraft({ psidHash, replyToEventId: plan.action.replyToEventId, eventStatus: plan.eventStatus, thread: nextThread, flow: fr });
            actions.push(`flow_${fr.step}`);
            return { release: { ...base, ...fr.always, ...(await deliver({ ...ctx, r })) } };
          }
          // 'pass' — ердийн AI зам хариулна (урсгалын төлөв хэвээр, эсвэл engine арилгасан)
          Object.assign(base, fr.always);
        }
        const th = { ...nextThread, ...base };
        flow = {
          active: bookingActive(th.booking, now()),
          // Идэвхтэй урсгалын одоогийн алхам (агент: төлбөр хүлээж буй үед зөвхөн төлбөрийн ярианд алхмыг дахин харуулна)
          step: bookingActive(th.booking, now()) ? String(th.booking.step ?? '') : null,
          // Төлбөрийн hold амьд эсэх (алхам 'pay' үед): дууссан бол «сул цаг байна уу» дахин захиалга руу хөтөлнө
          holdLive: bookingHoldLive(th.booking, now()),
          start: (ubServiceId) => booking.start({ psidHash, thread: th, ubServiceId, deadline }),
          resume: () => booking.resume({ psidHash, thread: th, deadline }),
        };
      }

      const today = ubDay(now());
      const count = thread.agentDay === today ? Number(thread.agentDayCount) || 0 : 0;
      const minMs = live ? AGENT_MIN_LIVE_MS : AGENT_MIN_MS;
      if (count >= THREAD_DAILY_AGENT_MAX) {
        actions.push('thread_cap');
        // Амьд ярианд чимээгүй орхихгүй: «ажилтанд дамжууллаа» + хүнд (сүүдэрт хуучнаар — event-ийг л дуусгана)
        if (canFallback) return { release: { ...base, ...(await fallback({ ...ctx, reason: 'thread_cap', eventStatus: plan.eventStatus })) } };
        await store.finishEvents(plan.eventStatus);
        return { release: { ...base } };
      }
      if (clock() > deadline - minMs) {
        // Хугацаа хүрэлцэхгүй — event pending үлдэнэ (мессеж, төлөв бичигдсэн; дахин боловсруулахад давхардахгүй)
        actions.push('deadline');
        return { release: { ...base }, stop: true };
      }
      const r = await agent.replyDraft({ psidHash, replyToEventId: plan.action.replyToEventId, thread: nextThread, eventStatus: plan.eventStatus, live, batchText, ...(flow ? { flow } : {}) });
      actions.push(r.route || r.skipped || r.error || 'agent');
      const counted = { ...base, agentDay: today, agentDayCount: count + 1 };
      if (r.retry) {
        // Түр зуурын Claude алдаа. Амьд ярианд хариуг ЗӨВХӨН энэ хүсэлт (хүлээн авагчтай) илгээж чадна: хугацаа байвал нэг
        // удаа шууд дахин оролдоно; үгүй бол «ажилтанд дамжууллаа» (үйлчлүүлэгч чимээгүй орхигдохгүй — аудит). Сүүдэрт
        // хуучнаар: event pending үлдэж дараа нөхөгдөнө.
        if (canFallback) {
          // Дахин оролдвол event «failed» болох (оролдлого дууссан) бол оролдохгүй — чимээгүй алга болгохгүй
          const exhausted = events.some((e) => (Number(e.attempts) || 0) + 1 >= MAX_ATTEMPTS);
          const again = !exhausted && round.again < 1 && clock() + RETRY_PAUSE_MS < deadline - AGENT_MIN_LIVE_MS;
          if (!again) return { release: { ...counted, ...(await fallback({ ...ctx, reason: 'ai_error', eventStatus: plan.eventStatus })) } };
          round.again++;
          await store.failEvents(events, r.error);
          await sleep(RETRY_PAUSE_MS);
          return { release: counted };
        }
        await store.failEvents(events, r.error);
        return { release: counted, stop: true };
      }
      if (!r.finalized) await store.finishEvents(plan.eventStatus);
      const release = r.skipped ? { ...base } : counted;
      // Агент захиалгын урсгалыг эхлүүлсэн үеийн нэмэлт талбар (deliver-ийн өмнө — ажилтанд шилжүүлбэл тэр нь давна)
      if (r.threadFields) Object.assign(release, r.threadFields);
      // Амьд ярианд Claude засагдахгүй алдаа өгсөн / түлхүүр тохируулаагүй (ноорог бичигдээгүй) → «ажилтанд дамжууллаа»
      if (canFallback && (r.error || r.skipped === 'not_configured')) Object.assign(release, await fallback({ ...ctx, reason: 'ai_error', eventStatus: undefined }));
      else if (live) Object.assign(release, await deliver({ ...ctx, r }));
      else if (r.simulatedBot) release.lastShadowBotAt = now();
      return { release };
    }
    if (plan.action.type === 'media_template') {
      const r = await agent.mediaDraft({ psidHash, replyToEventId: plan.action.replyToEventId, eventStatus: plan.eventStatus, thread: nextThread, live, stickerOnly: plan.action.stickerOnly === true });
      actions.push('media');
      const release = { ...base };
      if (live) Object.assign(release, await deliver({ ...ctx, r }));
      return { release };
    }
    await store.finishEvents(plan.eventStatus);
    actions.push(plan.action.reason);
    return { release: { ...base } };
  }

  /**
   * Түгжээг тайлж, ярианы төлвийг (ажилтанд шилжүүлсэн, сүүлд илгээсэн мөч, өдрийн тоо) бичнэ. Бичилт унавал хэд дахин
   * оролдоно — эс бөгөөс «ажилтанд шилжүүлсэн» төлөв алдагдаж бот дараагийн мессежид дахин хариулна (аудит).
   */
  async function release_(psidHash, fields) {
    const started = Date.now();
    for (let i = 1; i <= RELEASE_ATTEMPTS; i++) {
      try {
        await store.releaseThread(psidHash, fields);
        return;
      } catch {
        if (i === RELEASE_ATTEMPTS || Date.now() - started > RELEASE_RETRY_BUDGET_MS) {
          log('[messenger] түгжээ тайлж чадсангүй (120 с-ийн дараа өөрөө тайлагдана)');
          return;
        }
      }
    }
  }

  /** Түгжээ — авч чадаагүй бол (өөр инстанс ажиллаж байна) хугацаа хүрэлцвэл хэд хүлээж дахин оролдоно */
  async function acquire(psidHash, deadline, polls = LOCK_POLLS) {
    let lock = await store.lockThread(psidHash);
    for (let i = 0; !lock.ok && i < polls && clock() + LOCK_POLL_MS < deadline - AGENT_MIN_MS; i++) {
      await sleep(LOCK_POLL_MS);
      lock = await store.lockThread(psidHash);
    }
    return lock;
  }

  /**
   * @param {string} psidHash
   * @param {{ deadline?: number, recipient?: string|null }} [opt]  deadline = clock()-ийн дээд хязгаар (мс); recipient = энэ
   *   ярианы PSID (ЗӨВХӨН webhook-оос, санах ойд — хадгалахгүй, логлохгүй; байхгүй бол илгээхгүй)
   * @returns {Promise<{ rounds: number, locked?: boolean, actions: string[] }>}
   */
  async function processThread(psidHash, opt = {}) {
    const deadline = opt.deadline ?? clock() + WEBHOOK_BUDGET_MS;
    const actions = [];
    const recipient = opt.recipient ?? null;
    /** event id → тэр мессежийн утас (чатаар цаг захиалах) — зөвхөн webhook-оос, санах ойд; хадгалахгүй, логлохгүй */
    const livePhones = opt.livePhones ?? null;
    /** Энэ дуудлагын дотор хийсэн шууд дахин оролдлого (Claude-ийн түр алдаа ЭСВЭЛ боловсруулалтын алдаа) — НИЙТ ≤ 1:
     *  нэг мессежид нэг webhook-т Claude ≤ 2 удаа дуудагдана */
    const state = { again: 0 };
    for (let round = 0; round < ROUNDS_MAX; round++) {
      const lock = await acquire(psidHash, deadline, recipient ? LOCK_POLLS_RECIPIENT : LOCK_POLLS);
      if (!lock.ok) return { rounds: round, locked: true, actions };
      const thread = lock.thread || {};
      let release = {};
      let events = [];
      let stop = null;
      try {
        events = await store.pendingEvents(psidHash);
        if (!events.length) stop = { rounds: round, actions };
        else {
          const r = await handle(psidHash, thread, events, actions, deadline, recipient, state, livePhones);
          release = r.release;
          if (r.stop) stop = { rounds: round + 1, actions };
        }
      } catch (e) {
        // Event-үүдийг дахин оролдох (MAX_ATTEMPTS хүрвэл failed) — алдааны мессеж/текстийг логлохгүй
        const code = errorCode(e);
        log(`[messenger] яриа боловсруулахад алдаа: ${describeError(e)}`);
        if (events.length) await store.failEvents(events, code).catch(() => {});
        await store.patchStatus({ lastError: { code, at: now() } }).catch(() => {});
        release = {};
        actions.push('error');
        // Хүлээн авагчтай (webhook) боловсруулалт: түр зуурын алдаа (Firestore) бол хугацаа байвал НЭГ удаа дахин оролдоно —
        // хариуг зөвхөн энэ хүсэлт илгээж чадна. Давхар илгээлтээс messenger_outbound-ийн эзэмшилт хамгаална.
        if (recipient && state.again < 1 && clock() < deadline - AGENT_MIN_LIVE_MS) state.again++;
        else stop = { rounds: round + 1, actions };
      } finally {
        await release_(psidHash, release);
      }
      if (stop) return stop;
      if (clock() > deadline - 5000) return { rounds: round + 1, actions: [...actions, 'deadline'] };
    }
    return { rounds: ROUNDS_MAX, actions };
  }

  /**
   * Гацсан (retryAt өнгөрсөн) event-тэй яриануудыг боловсруулна.
   * @param {{ maxThreads?: number, deadline?: number, recipients?: ReadonlyMap<string, string> }} [opt]
   *   recipients — ЭНЭ webhook-ийн яриануудын PSID (psidHash → PSID): гацсан яриа нь энэ webhook-ийн өөрийнх нь байвал
   *   (түгжээ завгүй байсан) хариуг илгээж чадна. Бусад яриа, cron — хүлээн авагчгүй (илгээхгүй).
   */
  async function sweepStale(opt = {}) {
    const max = opt.maxThreads ?? 2;
    const deadline = opt.deadline ?? clock() + WEBHOOK_BUDGET_MS;
    const threads = await store.staleThreads(Math.max(max * 5, 10));
    let done = 0;
    for (const h of threads.slice(0, max)) {
      if (clock() > deadline - AGENT_MIN_MS) break;
      const recipient = opt.recipients?.get(h) ?? null;
      if (recipient) await processThread(h, { deadline, recipient, livePhones: opt.livePhones ?? null });
      else await processThread(h, { deadline });
      done++;
    }
    return done;
  }

  return { processThread, sweepStale };
}
