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
 *   · ажилтанд шилжүүлсэн (handoff, зураг) бол яриаг `human` болгоно — бот 12 цаг (ажилтан хариулбал түүнээс хойш) чимээгүй;
 *   · echo хүлээх (2026-12-12): ботыг дуугүй болгох гэж буй ШИНЭ пэйжийн echo («ажилтан» — мессежээс > 8 с, эсвэл өмнөх мессеж
 *     тодорхойгүй) ирсэн ч цаана нь үйлчлүүлэгчийн мессеж алга бол багцыг ХАДГАЛАЛГҮЙ echo-гийн мөчөөс ECHO_WAIT_MS (15 с)
 *     хүлээгээд дахин уншина: Meta-ийн автомат хариу (2–4 с) мессежээсээ ТҮРҮҮЛЖ ирсэн бол хоцорсон мессежтэй нь хамт зөв
 *     дарааллаар ангилагдана (автомат — бот хариулна). Мессеж ирээгүй бол ажилтан хэвээр. Ганц ярианы webhook-т, нэг дуудлагад
 *     нэг удаа; хүлээх хооронд түгжээ тайлагдсан (хоцорсон мессежийн webhook өөрөө боловсруулна). Хүлээлт ангиллын дүрмийг
 *     өөрчлөхгүй — echo-г ирэх ёстой дарааллаар нь ангилна; ажилтны хариу хүлээгдэж буй хооронд pending тул илгээхийн өмнөх
 *     шалгалт (outbound.js 5б) түүнийг хэвээр харна.
 * Бусад бүх ярианд сүүдэр хэвээр: ноорог л, юу ч илгээхгүй. `recipient` (PSID) зөвхөн webhook-оос санах ойгоор ирнэ —
 * хадгалахгүй, логлохгүй; cron / гацсан event-ийн нөхөлтөд байхгүй тул тэнд хэзээ ч илгээхгүй.
 *
 * Чатаар цаг захиалах (`deps.booking` — booking/engine.js; байхгүй = унтраалттай): амьд ярианд захиалгын товч (`BK:`) дарсан
 * эсвэл урсгал идэвхтэй бол агентын салааны ЭХЭНД (Claude-ийн тоо, хугацааны шалгалтаас өмнө) engine шийднэ — LLM-гүй
 * ноорог (agent.flowDraft) → sendGuarded (kind 'booking'). Дараагийн алхмын төлөв ЗӨВХӨН илгээгдсэн үед бичигдэнэ
 * (`threadFieldsOnSent`). Утас (`livePhones`: event id → дугаар) PSID-тэй адил зөвхөн санах ойгоор, хариулж буй event-ийнх л.
 * Ажилтан оролцсон / ажилтанд шилжүүлсэн бол урсгал цуцлагдана — ТӨЛБӨР ХҮЛЭЭЖ БУЙ төлөвөөс бусад (flow.js cancelFields:
 * захиалга, hold UB Beauty-д аль хэдийн үүссэн).
 *
 * Урсгал тасрахгүй байх (2026-12-07):
 *   · Идэвхтэй урсгалын дунд ЗӨВХӨН хавсралт (зураг, бичлэг, дуут мессеж, файл) ирвэл — ажилтанд шилжүүлэхийн өмнө НЭГ удаа
 *     engine.media(): «хараахан хэн ч үзээгүй» сануулга + одоогийн алхам (төлбөрийн алхамд: төлбөрийн төлөв). Ноорогт
 *     `flow.media` тэмдэг (ажилтан зургийг үзэх ёстойг admin харуулна). Сануулга ИЛГЭЭГДЭЭГҮЙ бол хуучин аюулгүй зам: яриа
 *     ажилтанд. Хоёр дахь удаад хуучнаар ажилтанд (+ захиалгын тухай нэг мөр). Хооронд нь өөр юу ч (бичвэр, товч, стикер)
 *     илгээгээгүй, 60 с дотор дараалсан зургууд = нэг удаа (`thread.bkMediaAt` цуваа; үйлчлүүлэгчийн өөр мессеж хаана). Урсгал
 *     дууссаны дараах зураг — ердийн зураг (ажилтанд).
 *   · Яриа ажилтных (`human_active`) үед бот дуугүй хэвээр; ганц үл хамаарах зүйл — engine.payStatus(): чатаар авсан
 *     захиалгын ТӨЛБӨРИЙН ТӨЛӨВ («Төлбөр шалгах» товч; ажилтан хараахан хариулаагүй бол «төлчихлөө»). Илгээх төрөл 'pay' —
 *     ярианы төлөв, 12 цагийн тооллыг хөндөхгүй; AI дуудагдахгүй, захиалга үүсэхгүй. «Төлчихлөө» гэсэн БИЧВЭРИЙН зам
 *     `thread.payTextOff` (хамгийн сүүлийн хаах шалтгааны МӨЧ) байвал хаалттай. Зарчим: ярианд хэн ч уншаагүй (эмнэлгийн
 *     агуулгатай байж болзошгүй) зүйл байвал бот бичвэрт дуугүй. Хаах шалтгаан: эрсдэлийн дохиотой мессеж; зураг / файл
 *     (ярианы ямар ч төлөвт); ажилтных ярианд ирсэн, төлбөрийн тухай БИШ бичвэр; шилжсэнээс хойш пэйжээс гарсан мессеж
 *     (ажилтан / автомат); яаралтай зогсоолтын үеийн мессеж; яриа ботын «гэмгүй» шилжүүлэлтгүйгээр ажилтных болсон (ажилтан
 *     өөрөө бичсэн, Page Inbox авсан, thread_owned, гэмгүй нь батлагдаагүй шилжүүлэлт — агентын `payTextOk` байхгүй).
 *     Хаалт НААЛДАМХАЙ: ботын ямар ч хариу арилгахгүй — зөвхөн дараагийн «гэмгүй» шилжүүлэлтийн үед, хамгийн сүүлийн
 *     шалтгаанаас ХОЙШ ажилтан хариулсан байвал (deliver). Товч хэвээр хариулна.
 *   · Нууцлал: нэр / утасны алхамд (эсвэл тэр алхамд тасарснаас хойших цонхонд) бичсэн нэр, дугаартай мөрийг салаа бүрийн
 *     ӨМНӨ хадгалалтад «[нэр]» / «[утас]» болгоно (flow.js privateMasks) — ажилтанд шилжсэн, зураг ирсэн, cron замд ч.
 */
import { FirestoreError } from './firestore.js';
import { describeError } from './errors.js';
import { MAX_ATTEMPTS, ubDay } from './store.js';
import { AUTOMATION_TEMPLATE_MIN_CONVERSATIONS, ECHO_WAIT_MS, STRICT_AUTOMATION_ECHO_MS, echoFingerprint, planBatch } from './social/conversation-logic.js';
import { detectRiskSignals } from './social/intents.js';
import { isLive } from './social/settings-logic.js';
import { MEDIA_BURST_MS, cancelFields, holdLive as bookingHoldLive, isActive as bookingActive, isPayTalkOnly, isSiteState, privateMasks } from './booking/flow.js';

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
/** Ажилтан энэ хугацаанаас хойш (шилжсэн мөчөөс тооцож) хариулсан бол «ажилтан оролцож байна» — шилжүүлэлттэй зэрэг ирсэн хариуг ч тооцно */
const STAFF_ENGAGED_SLACK_MS = 2 * 60_000;
/** Echo хүлээсний дараа (түгжих, ангилах, хадгалах) үлдэх ёстой хугацаа — хүрэлцэхгүй бол хүлээхгүй (хуучнаар ангилна) */
export const ECHO_WAIT_SPARE_MS = 10_000;

/** Алдааны код (мессежийн агуулга, текстийг логлохгүй) */
function errorCode(e) {
  if (e instanceof FirestoreError) return `firestore_${e.status || e.httpStatus}`;
  return String((e && e.message) || 'error').split(/[:\s]/)[0].slice(0, 60) || 'error';
}
const asDate = (v) => (v instanceof Date && !Number.isNaN(v.getTime()) ? v : null);
/** Хамгийн сүүлийн мөч (хоосон / буруу утгыг алгасна) */
const latestOf = (list) => list.reduce((m, v) => { const d = asDate(v); return d && (!m || d.getTime() > m.getTime()) ? d : m; }, /** @type {Date|null} */ (null));
/**
 * «Төлчихлөө» бичвэрийн хаалтын (thread.payTextOff — хамгийн сүүлийн хаах шалтгааны мөч) шалтгаан ШИЙДЭГДСЭН эсэх: тэр мөчөөс
 * хойш (яг тэр мөчид ч) ажилтан энэ ярианд хариулсан. AI-ийн хариу, ботын бусад мессеж шийдэхгүй — уншаагүй зураг, зогсоолтын
 * үеийн мессеж, ажилтан шаардсан агуулгыг ХҮН үзсэн байх ёстой.
 */
const offResolved = (thread) => {
  const off = asDate(thread?.payTextOff);
  const staff = asDate(thread?.lastStaffAt);
  return Boolean(off) && Boolean(staff) && staff.getTime() >= off.getTime();
};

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
   * `replyToEventId` / `standby` — анхдагч нь төлөвлөгөөний үйлдлийнх; яриа ажилтных үед (үйлдэл «юу ч үгүй») дуудагч өгнө.
   * `keepState` — ярианы төлөвийг хөндөхгүй (ажилтных ярианд явсан төлбөрийн төлөв). `result.sent` — мессеж хүрсэн эсэх.
   */
  async function deliver({ psidHash, recipient, r, plan, nextThread, events, actions, replyToEventId = plan.action.replyToEventId, standby = plan.action.standby === true, keepState = false, result = null, unreadAt = null }) {
    const fields = {};
    const t = now();
    // Энэ дуудлагаар тавих «төлчихлөө» бичвэрийн хаалтын мөч (байхгүй = хөндөхгүй). `unreadAt` — захиалгын урсгал энэ багцын
    // бичвэрийг УНШИЛГҮЙ залгисан (engine `unread`: латин / танигдаагүй бичвэрт алхмыг дахин харуулсан — AI ч, ажилтан ч үзээгүй)
    let off = asDate(unreadAt) ? latestOf([nextThread.payTextOff, unreadAt]) : null;
    // Яриаг ажилтанд шилжүүлж буй хариу эсэх; шалтгаан «гэмгүй» гэдгийг агент батлаагүй бол (`payTextOk`) «төлчихлөө» бичвэрийн
    // зам хаагдана — хаалтыг мэдэгдэл хүрсэн бол илгээлтийн бүртгэлтэй НЭГ бичилтээр (түгжээ тайлах бичилт унасан ч алдагдахгүй)
    const handing = r.route === 'handoff' && !r.quiet && !keepState;
    const closing = handing && r.payTextOk !== true;
    if (r.send) {
      const replyTo = events.find((e) => e.id === replyToEventId);
      const onSent = { ...(r.send.onSent ?? {}), ...(closing ? { payTextOff: latestOf([nextThread.payTextOff, off, t]) } : off ? { payTextOff: off } : {}) };
      let res;
      try {
        res = await outbound.sendGuarded({
          psidHash, recipient, eventId: replyToEventId, draftId: r.draftId, kind: r.send.kind, text: r.send.text,
          quickReplies: r.send.quickReplies, thread: nextThread, standby, answeredAt: replyTo?.eventTime ?? null,
          // Захиалгын алхам: товч, хадгалагдах хувилбар (нэргүй), зөвхөн илгээгдсэн үед бичих дараагийн төлөв
          ...(r.send.buttons ? { buttons: r.send.buttons } : {}),
          ...(r.send.storeText ? { storeText: r.send.storeText } : {}),
          ...(Object.keys(onSent).length ? { threadFieldsOnSent: onSent } : {}),
          // Зөвхөн энэ багцад хариулсан мөр (захиалгын товчны / зургийн хариу; агент шийднэ) — өмнөх хариулаагүй мессеж нуугдахгүй.
          // Хоосон жагсаалт ч дамжина (урсгал уншилгүй залгисан бичвэр — тунгалаг мөр, юунд ч хариулаагүй)
          ...(Array.isArray(r.send.readIds) ? { readIds: r.send.readIds } : {}),
        });
      } catch (e) {
        log(`[messenger] илгээх замын алдаа: ${describeError(e)}`);
        res = { sent: false, reason: 'error', threadFields: {} };
      }
      actions.push(res.sent ? `sent_${r.send.kind}` : `nosend_${res.reason}`);
      Object.assign(fields, res.threadFields);
      // Илгээлт өөрөө хаалт тавьсан (thread_owned — яриаг Page Inbox авсан): доорх «гэмгүй шилжүүлэлт» түүнийг арилгахгүй
      off = latestOf([off, res.threadFields?.payTextOff]);
      if (result) result.sent = res.sent === true;
    }
    // Ажилтанд шилжүүлсэн (эрсдэлтэй сэдэв, зураг, таг, AI татгалзсан/алдаа): мэдэгдэл хүрсэн эсэхээс үл хамааран бот энэ
    // ярианд чимээгүй болно — ажилтан хариулах хүртэл (эсвэл 12 цаг). Зөвхөн стикер (quiet) бол шилжүүлэхгүй.
    // Захиалгын урсгал байсан бол цуцлагдана (ажилтан үргэлжлүүлнэ) — төлбөр хүлээж буй төлөв хэвээр (cancelFields)
    if (handing) {
      Object.assign(fields, toHuman(nextThread));
      // Шилжүүлсэн шалтгаан «гэмгүй» гэдгийг агент БАТАЛСАН үед л (`payTextOk`: үйлчлүүлэгч өөрөө ажилтан хүссэн, эсвэл AI асуултыг
      // итгэлтэй уншаад эрсдэлгүй гэсэн) «төлчихлөө» бичвэрийн зам нээлттэй байж болно. Бусад бүх шилжилт (эрсдэлийн дохио —
      // түүхийн хариулаагүй хэсэгт байсан ч; AI «эрсдэл» гэсэн / эргэлзсэн / уншиж чадаагүй; латин бичвэр; зураг / файл; таг,
      // алдаа; урсгалын өөрийн шилжүүлэлт) замыг хаана — хариулаагүй эмнэлгийн агуулгатай байж болзошгүй мессежийн ард бот ярихгүй.
      // Гэмгүй шилжүүлэлт өмнөх хаалтыг ЗӨВХӨН шалтгаан нь шийдэгдсэн (түүнээс хойш ажилтан хариулсан) бол арилгана — эс бөгөөс
      // хаалт хэвээр (уншаагүй зураг, хариулаагүй эрсдэлтэй мессеж ярианд үлдсэн). Ботын ямар ч хариу хаалтыг арилгахгүй:
      // хариу бүр түүхийг уншдаггүй (захиалгын алхам, төлбөрийн төлөв) — 4-р шалгалт
      if (closing) off = latestOf([off, nextThread.payTextOff, t]);
      else if (offResolved(nextThread)) fields.payTextOff = null;
    }
    // Энэ дуудлагын хаалт (урсгал залгисан бичвэр, илгээлтийн thread_owned, гэмгүй биш шилжүүлэлт) дээрх арилгалтыг ДАВНА. `off`-ийн
    // эх бүр өмнөх хаалтын мөчөөс эрт биш — хаалтын мөч ухрахгүй (дээрх latestOf, outbound-ийн thread_owned)
    if (off) fields.payTextOff = off;
    return fields;
  }
  /** Яриаг ажилтанд шилжүүлэх талбарууд (+ захиалгын урсгалын төлөвт юу болох — flow.js cancelFields) */
  const toHuman = (thread) => ({ state: 'human', humanSince: now(), lastBotSentAt: null, ...cancelFields(thread?.booking, now()) });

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
    // Echo хүлээх (conversation-logic.js planBatch `echoWaitMs`): ЗӨВХӨН амьд ярианд, хүлээн авагчтай (webhook) — тэр webhook ганц
    // ярианых бол (`round.canWait`: олон ярианы webhook-т бусдынх нь хариуг саатуулахгүй), нэг дуудлагад НЭГ удаа
    const echoWait = live && Boolean(recipient) && round.canWait === true && !round.waited;
    const plan = planBatch(conv, events, { mode, ownAppId: deps.ownAppId, now: now(), automationHashes, knownEchoes, echoPolicy: liveIfOn ? 'strict' : 'shadow', stateOnly: paused, ...(echoWait ? { echoWaitMs: ECHO_WAIT_MS } : {}) });
    if (plan.wait) {
      // Шинэ пэйжийн echo «ажилтан» болж ботыг дуугүй болгох гэж байна, цаана нь үйлчлүүлэгчийн мессеж хараахан ирээгүй: Meta-ийн
      // автомат хариу мессежээсээ ТҮРҮҮЛЖ ирсэн байж болно. Юу ч БИЧИХГҮЙ (event pending хэвээр — дараа нь ирсэн мессежийн webhook,
      // эсвэл хүлээсний дараах тойрог багцыг бүхэлд нь, зөв дарааллаар ангилна). Хугацаа хүрэхгүй бол хүлээхгүй — хуучнаар.
      const ms = Math.min(plan.wait.getTime() - now().getTime(), ECHO_WAIT_MS);
      if (ms > 0 && clock() + ms <= deadline - ECHO_WAIT_SPARE_MS) {
        actions.push('echo_wait');
        return { release: {}, wait: ms };
      }
    }
    /** Багцын хэрэглэгчийн бүх мессеж (текст, хавсралт, товч) — цагийн дарааллаар */
    const users = events.filter((e) => e.kind === 'message' || e.kind === 'attachment' || e.kind === 'postback').sort((a, b) => a.eventTime.getTime() - b.eventTime.getTime());
    const codeOf = (e) => e.payload.quick_reply || e.payload.postback || null;
    const asInput = (e) => ({ id: e.id, text: String(e.payload.text ?? ''), code: codeOf(e), at: e.eventTime });
    // Нууцлал — САЛАА БҮРИЙН ӨМНӨ (агент, зураг, ажилтных яриа, сүүдэр, cron), мөрийг АНХ бичихээс ч өмнө: нэр / утасны алхамд,
    // эсвэл тэр алхамд тасарснаас хойших цонхонд бичсэн нэр, дугаартай мөр хадгалалтад «[нэр]» / «[утас]» болно (flow.js
    // privateMasks — багцын ЭХНИЙ төлөв, мессеж ирсэн мөчөөр). Эрсдэлийн дохиотой мөрийг ХЭЗЭЭ Ч үгүй
    const masks = mode !== 'off' && !paused ? privateMasks(thread.booking, users.map(asInput), now(), asDate(thread.bkMaskUntil)) : [];
    const maskOf = new Map(masks.map((m) => [m.id, m.mask]));
    // Ярианы мөрийг нууцалсан хэлбэрээр нь БИЧНЭ (доорх event-ийн маск унасан ч мөрөнд түүхий текст үлдэхгүй)
    const toSave = masks.length ? { ...plan, messages: plan.messages.map((m) => (m.role === 'user' && maskOf.has(m.eventId) ? { ...m, text: maskOf.get(m.eventId), textHash: null } : m)) } : plan;
    // Ботын «сүүлд илгээсэн» мөчийг арилгах багц (дараагийн ботын мессеж танилцуулгын мөртэй явна): яриа ажилтных болсон,
    // ажилтан хариулсан, эсвэл яриа ажилтнаас бот руу буцсан. Ажилтных ярианд зөвхөн үйлчлүүлэгч бичсэн багц арилгахгүй —
    // тэнд төлбөрийн төлөвийн хариу (`pay`) явсан байж болох бөгөөд товч дарах бүрд танилцуулга давтагдах ёсгүй
    const returned = conv.state !== 'bot' && plan.conversation.state === 'bot';
    const staffSpoke = (asDate(plan.conversation.lastStaffAt)?.getTime() ?? 0) !== (conv.lastStaffAt?.getTime() ?? 0);
    const reintroduce = returned || staffSpoke || (conv.state === 'bot' && plan.conversation.state !== 'bot');
    // Ажилтных ярианд «төлчихлөө» гэсэн БИЧВЭРТ төлбөрийн төлөвөөр хариулах зам (engine.payStatus (б)) хаалттай эсэх —
    // `thread.payTextOff` = хамгийн сүүлийн хаах шалтгааны МӨЧ (мессежийн өөрийн мөч; байхгүй = нээлттэй). Зарчим: ярианд хэн ч
    // уншаагүй, эмнэлгийн агуулгатай байж болзошгүй зүйл байвал бот бичвэрт дуугүй (ботын хариу ажилтны ирсэн хайрцагт яриаг
    // «хариулсан» мэт харагдуулна). Хаах шалтгаан:
    //   · эрсдэлийн дохиотой мессеж (гаж нөлөө, гомдол, буцаалт… — «ажилтантай ярих» хүсэлтээс бусад) — ярианы ямар ч төлөвт;
    //   · зураг / бичлэг / дуут мессеж / файл (стикер биш) — ярианы ямар ч төлөвт: агуулгыг нь AI ч, код ч уншдаггүй;
    //   · ажилтных ярианд ирсэн, төлбөрийн тухай БИШ бичвэр (flow.js isPayTalkOnly-д таараагүй — латин ч, богино ч): ажилтанд
    //     хандсан мессеж, кодын дохио танихгүй эмнэлгийн агуулга («Нүд харахгүй болчихлоо») байж болно (4-р шалгалт). Товч биш;
    //   · шилжсэнээс хойш пэйжээс гарсан ЯМАР Ч мессеж — ажилтан, эсвэл Meta-ийн автомат гэж ангилагдсан (хэрэглэгчийн
    //     мессежээс ≤ 8 с-ийн дараах хурдан хариуг хатуу бодлого автомат гэдэг) хариу. Манай ботын өөрийн echo биш;
    //   · яаралтай зогсоолтын үед ирсэн үйлчлүүлэгчийн мессеж — агуулгыг нь хадгалдаггүй (webhook) тул эрсдэлтэй эсэхийг мэдэхгүй;
    //   · яриа ботын шилжүүлэлтГҮЙГЭЭР ажилтных болсон (ажилтан өөрөө бичсэн, яриаг Page Inbox авсан) — шалтгааныг нь мэдэхгүй;
    //   · яриаг ажилтанд шилжүүлсэн шалтгаан «гэмгүй» гэдэг нь тодорхой биш (deliver — агентын `payTextOk`), thread_owned (outbound).
    // НААЛДАМХАЙ: яриа ботод буцсан ч, бот хариулсан ч хэвээр. Арилах цорын ганц зам — дараагийн «гэмгүй» шилжүүлэлтийн үед
    // хамгийн сүүлийн шалтгаанаас хойш ажилтан хариулсан байх (deliver, offResolved). «Төлбөр шалгах» ТОВЧ-ид хамаагүй.
    const humanNow = plan.conversation.state !== 'bot';
    const humanSince = asDate(plan.conversation.humanSince);
    const sentAtOf = (e) => asDate(e.eventTime) ?? now();
    // Үйлчлүүлэгчийн мессежээс үүдсэн шалтгааны мөч = мессежийн мөч + 8 с (STRICT_AUTOMATION_ECHO_MS): түүнээс ≤ 8 с-ийн дараах
    // пэйжийн мессеж хүний хариу байж чадахгүй (ангилагч ч автомат гэдэг) — дараалал алдагдаж, тийм автомат хариу мессежээсээ ӨМНӨ
    // боловсруулагдан «ажилтан» гэж ангилагдсан ч шалтгааныг «шийдсэн» болгохгүй (offResolved; 5-р шалгалт)
    const causeAt = (e) => new Date(sentAtOf(e).getTime() + STRICT_AUTOMATION_ECHO_MS);
    const causes = [];
    if (detectRiskSignals(users.map((e) => String(e.payload.text ?? '')).join('\n')).some((k) => k !== 'human_request')) causes.push(latestOf(users.map(causeAt)));
    for (const e of users) {
      const file = (e.payload.attachments ?? []).some((a) => a !== 'sticker');
      const text = String(e.payload.text ?? '').trim();
      if (file || (humanNow && !codeOf(e) && Boolean(text) && !isPayTalkOnly(text))) causes.push(causeAt(e));
    }
    for (const m of plan.messages) {
      if (humanNow && (m.role === 'staff' || m.role === 'automation') && (!humanSince || !asDate(m.sentAt) || m.sentAt.getTime() >= humanSince.getTime())) causes.push(asDate(m.sentAt) ?? now());
    }
    if (paused && users.length > 0) causes.push(latestOf(users.map(causeAt)));
    if (conv.state === 'bot' && humanNow) causes.push(humanSince ?? now());
    const offWas = asDate(thread.payTextOff);
    const offAt = latestOf([offWas, ...causes]);
    // Ярианы төлөвтэй НЭГ бичилтээр хадгалах талбарууд: багц дунд тасарч дахин оролдоход (тэр үед төлөв аль хэдийн шинэ тул
    // дээрх харьцуулалт давтагдахгүй) танилцуулгын мөр, хаалт алдагдахгүй
    const atomic = {};
    if (reintroduce && thread.lastBotSentAt) atomic.lastBotSentAt = null;
    if ((offAt?.getTime() ?? null) !== (offWas?.getTime() ?? null)) atomic.payTextOff = offAt;
    // Зургийн цуваа (engine.media; `thread.bkMediaAt` = сануулга авсан зургийн мөч): үйлчлүүлэгч ЗУРГААС ӨӨР юм (бичвэр, товч,
    // стикер) илгээмэгц цуваа дуусна — дараагийн зураг 60 с дотор ч «хоёр дахь удаа» (ажилтанд; PR 80-ийн шалгалтын F3).
    // Нээлттэй цуваанд нэг багц доторх дарааллыг ялгахгүй: зурагтай хамт ирсэн стикер ч цувааг хаана (аюулгүй тал — ажилтан
    // харна). Сануулга авах багцад зургийн ДАРАА стикер ирсэн бол цуваа нээгдэхгүй (доорх `openRun`)
    const fileOnly = (e) => Boolean(e) && e.kind === 'attachment' && (e.payload.attachments ?? []).some((a) => a !== 'sticker');
    const runEnds = Boolean(asDate(thread.bkMediaAt)) && users.some((e) => !fileOnly(e));
    if (runEnds) atomic.bkMediaAt = null;
    // Зогсоолтын үед мессежийн мөр БИЧИХГҮЙ (текстгүй тэмдэг л ирдэг — ботын урьдчилан бичсэн мөрийг хоосноор дарахгүй)
    await store.saveBatch(psidHash, paused ? { ...plan, messages: [] } : toSave, thread, atomic);
    // Event баримтын текст (webhook аль хэдийн хадгалсан) — мөн маск; унавал багц дахин оролдогдоно
    for (const m of masks) await store.maskUserMessage(psidHash, m.id, m.mask);
    const nextThread = { ...thread, ...plan.conversation, ...(reintroduce ? { lastBotSentAt: null } : {}), payTextOff: offAt, ...(runEnds ? { bkMediaAt: null } : {}) };
    const base = {};
    // Нууцлалын цонх (flow.js cancelFields) дууссан бол талбарыг арилгана
    if (asDate(thread.bkMaskUntil) && thread.bkMaskUntil.getTime() <= now().getTime()) base.bkMaskUntil = null;
    // Зургийн цувааны тэмдэг (engine.media) хуучирсан бол арилгана — engine-тэй ИЖИЛ мессежийн мөчөөр (багцын сүүлийн мессеж
    // тэмдгээс 60 с-ээс хойш илгээгдсэн): удаан боловсруулагдсан (түгжээ, дахин оролдлого) цувааны зургийг серверийн цагаар
    // таслахгүй. Хэрэглэгчийн мессежгүй багцад (echo л) серверийн цагаар
    const batchLastAt = asDate(users.at(-1)?.eventTime) ?? now();
    if (asDate(thread.bkMediaAt) && batchLastAt.getTime() - thread.bkMediaAt.getTime() > MEDIA_BURST_MS) base.bkMediaAt = null;
    // Ажилтан энэ ярианд оролцсон — захиалгын урсгал цуцлагдана (ажилтан үргэлжлүүлнэ); төлбөр хүлээж буй төлөв хэвээр
    if (plan.conversation.state !== 'bot' && thread.booking) Object.assign(base, cancelFields(thread.booking, now()));
    // Энэ багцын ХАРИУЛААГҮЙ хэрэглэгчийн мессежүүд — эрсдэлийн дохионы оролтод заавал орно (дараалал алдагдсан ч);
    // ажилтны аль хэдийн хариулсан мессеж орохгүй. `rawTexts` — engine-д (эрсдэлийн шалгалт, нэр / утасны оролт) ӨӨРЧЛӨӨГҮЙ
    // хэлбэрээр; `batchText` — агент, ноорогт очих хувилбар (нэр, дугаартай мөрийг нууцалсан)
    const rawTexts = plan.unanswered ?? [];
    let batchText = rawTexts;
    if (masks.length) {
      const hidden = new Map(masks.map((m) => [users.find((e) => e.id === m.id)?.payload.text, m.mask]));
      batchText = rawTexts.map((x) => hidden.get(x) ?? x);
    }
    const ctx = { psidHash, recipient, plan, nextThread, events, actions, batchText };
    // «Ажилтанд дамжууллаа» нөөц хариу ЗӨВХӨН хүлээн авагчтай (webhook) үед: мэдэгдлийг үйлчлүүлэгчид хүргэж чадахгүй
    // нөхөлтөд (cron) яриаг хүнд шилжүүлээд ботыг 12 цаг дуугүй болгохгүй — хуучнаар дахин оролдоно
    const canFallback = live && Boolean(recipient);

    if (plan.action.type === 'agent') {
      // --- Чатаар цаг захиалах: Claude-ийн тоо, хугацааны шалгалтаас ӨМНӨ (алхам хурдан, LLM-гүй) ---
      const replyTo = events.find((e) => e.id === plan.action.replyToEventId) ?? null;
      const bookingOn = Boolean(booking) && live && Boolean(recipient) && Boolean(replyTo) && plan.action.standby !== true && booking.enabled(settings, psidHash);
      // «Сул өдөр → сайт» (chatBooking 'site_test' — settings-logic.js siteHandoffLive): чатын захиалгатай хэзээ ч зэрэг биш
      // (bookingLive энэ горимд үргэлж худал). Ижил урьдчилсан нөхцөл; илгээлт бүр outbound-ийн БҮХ хаалтаар ('site' төрөл)
      const siteOn = !bookingOn && typeof booking?.siteEnabled === 'function' && live && Boolean(recipient) && Boolean(replyTo) && plan.action.standby !== true
        && booking.siteEnabled(settings, psidHash);
      /** Агентад өгөх hook — ЭНЭ дуудлагын closure (агент engine-ийг эзэмшихгүй; admin-ийн туршилтад хэзээ ч очихгүй) */
      let flow = null;
      if (bookingOn) {
        if (booking.engaged(nextThread, replyTo, now())) {
          // Багцын хэрэглэгчийн бүх мессеж (хавсралт ч — асуулт + зураг хамт ирвэл урсгал биш, AI зам шийднэ). Текст —
          // НУУЦЛААГҮЙ хэлбэрээр: эрсдэлийн шалгалт («99112233 нүүр хавдаад байна») нууцалсан текст дээр хийгдэхгүй
          const fr = await booking.handle({
            psidHash, thread: nextThread, event: replyTo, deadline,
            batch: { texts: rawTexts, codes: users.map(codeOf), events: users.map(asInput) },
            // Утас — ЗӨВХӨН хариулж буй мессежийнх (өөр мессежийн дугаартай хэзээ ч хослуулахгүй)
            livePhone: livePhones?.get(replyTo.id) ?? null,
            preflight: () => outbound.preflight({ psidHash, recipient, kind: 'booking', thread: nextThread, standby: false, answeredAt: replyTo.eventTime }),
          });
          // Engine «нэр мөн үү?» гэж асуусан үг (эрсдэлийн язгууртай нэр — privateMasks эрсдэлтэй мөрийг нууцалдаггүй тул энд):
          // хадгалсан текстийг «[нэр]» болгоно; агентад өгөх багцын текстээс ч арилгана (ноорогийн userText-д нэр үлдэхгүй)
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
            // Хариу яваагүй ч урсгал уншилгүй залгисан бичвэр (`fr.unread`) хаах шалтгаан хэвээр (доорх 'reply'-тай ижил мөч)
            const off = fr.unread === true ? { payTextOff: latestOf([nextThread.payTextOff, causeAt(replyTo)]) } : {};
            return { release: { ...base, ...fr.always, ...off } };
          }
          if (fr.type === 'reply') {
            // batchIds — энэ багцын хариулах мессежүүд: алхмын хариу ЗӨВХӨН тэдэнд хариулсан (агент — `readIds`). `fr.unread` — урсгал
            // хариулж буй бичвэрийг (багцын сүүлийнх; өмнөх нь зөвхөн товч) уншилгүй залгисан: тэр мөр «хариулсан»-д орохгүй — дараагийн
            // AI-ийн хариуны эрсдэлийн шалгалт уншина (аудит 12-12)
            const r = await agent.flowDraft({ psidHash, replyToEventId: plan.action.replyToEventId, eventStatus: plan.eventStatus, thread: nextThread, flow: fr, batchIds: plan.answerIds, unreadIds: fr.unread === true ? [replyTo.id] : [] });
            actions.push(`flow_${fr.step}`);
            // `fr.unread` — урсгал бичвэрийг уншилгүй залгисан: хаах шалтгаан (мөч = тэр мессежийнх; дээрх `causeAt`-тай ижил)
            return { release: { ...base, ...fr.always, ...(await deliver({ ...ctx, r, unreadAt: fr.unread === true ? causeAt(replyTo) : null })) } };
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
      if (siteOn) {
        // Чатад захиалга үүсгэхгүй, төлбөр авахгүй: ангилал → үйлчилгээ → сул өдрүүд (сайтын холбоос). Чатын захиалгын төлөв —
        // ялангуяа төлбөр хүлээж буй — энд хөндөгдөхгүй (engine site*; «унтраалттай» үеийнх шиг ердийн AI зам)
        if (booking.siteEngaged(nextThread, replyTo, now())) {
          const fr = await booking.siteHandle({ psidHash, thread: nextThread, event: replyTo, deadline, batch: { texts: rawTexts, codes: users.map(codeOf) } });
          if (fr.type === 'defer') {
            actions.push('deadline');
            return { release: { ...base }, stop: true };
          }
          if (fr.type === 'reply') {
            // `unreadAll` — эргэлзээтэй олон мессежтэй багц ажилтанд: аль ч мөрийг «хариулсан» гэж тэмдэглэхгүй (бүгд ажилтанд харагдана)
            const unreadIds = fr.unreadAll === true ? [...(plan.answerIds ?? [])] : fr.unread === true ? [replyTo.id] : [];
            const r = await agent.flowDraft({ psidHash, replyToEventId: plan.action.replyToEventId, eventStatus: plan.eventStatus, thread: nextThread, flow: fr, batchIds: plan.answerIds, unreadIds });
            actions.push(`site_${fr.unreadAll === true ? 'ambiguous' : fr.step}`);
            return { release: { ...base, ...fr.always, ...(await deliver({ ...ctx, r, unreadAt: fr.unread === true || fr.unreadAll === true ? causeAt(replyTo) : null })) } };
          }
          // 'pass' — ердийн AI зам
          Object.assign(base, fr.always);
        }
        const th = { ...nextThread, ...base };
        const siteActive = bookingActive(th.booking, now()) && isSiteState(th.booking);
        // Чатын захиалгын төлбөр хүлээж буй (горим солигдохоос өмнө эхэлсэн) ярианд hook ӨГӨХГҮЙ — «унтраалттай» үеийнхтэй яг ижил AI
        // хариу (энэ горимын урсгал тэнд эхлэхгүй тул «Цаг захиалах» товч / «товчийг дарна уу» заавар мухардана)
        const payHeld = bookingActive(th.booking, now()) && th.booking.step === 'pay';
        flow = payHeld ? null : {
          active: siteActive,
        site: true,
          step: siteActive ? String(th.booking.step) : null,
          holdLive: false,
          start: (ubServiceId) => booking.siteStart({ thread: th, ubServiceId, deadline }),
          resume: () => booking.siteResume({ thread: th, deadline }),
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
      const replyTo = events.find((e) => e.id === plan.action.replyToEventId) ?? null;
      const stickerOnly = plan.action.stickerOnly === true;
      // --- Чатаар цаг захиалах урсгалын дундуур зөвхөн хавсралт ирсэн: захиалгыг таслахгүй (нэг удаа) ---
      // Урсгал идэвхтэй үед л. Урсгал дууссан бол (эхний зургийн хариугаар ч) дараагийн зураг ердийн зураг — ажилтанд (F3)
      const flowState = bookingActive(nextThread.booking, now()) ? nextThread.booking : null;
      const inFlow = Boolean(booking) && live && Boolean(recipient) && Boolean(replyTo) && plan.action.standby !== true && !stickerOnly
        && booking.enabled(settings, psidHash) && Boolean(flowState);
      // «Сул өдөр → сайт»-ын урсгалын дундуур (ЗӨВХӨН энэ горимын ИДЭВХТЭЙ төлөв) — ижил дүрэм (F3 ч: урсгал дууссан бол дараагийн
      // зураг ердийн зураг — ажилтанд), илгээх төрөл 'site'
      const siteFlow = !inFlow && typeof booking?.siteEnabled === 'function' && live && Boolean(recipient) && Boolean(replyTo) && plan.action.standby !== true
        && !stickerOnly && booking.siteEnabled(settings, psidHash) && Boolean(flowState) && isSiteState(flowState);
      /** Ажилтанд шилжүүлэх загвар хариуны доор нэмэх мөр (захиалга чимээгүй алга болохгүй) */
      let note = null;
      if (inFlow || siteFlow) {
        const kind = inFlow ? 'booking' : 'site';
        const fr = await booking[inFlow ? 'media' : 'siteMedia']({
          psidHash, thread: nextThread, event: replyTo, deadline, openRun: fileOnly(users.at(-1)),
          preflight: () => outbound.preflight({ psidHash, recipient, kind, thread: nextThread, standby: false, answeredAt: replyTo.eventTime }),
        });
        if (fr?.type === 'quiet') {
          // Зургийн цуваа (хооронд өөр мессежгүй, 60 с дотор) — эхнийхэд нь аль хэдийн хариулсан: дахин хариулахгүй, шилжүүлэхгүй
          await store.finishEvents(plan.eventStatus);
          actions.push('media_burst');
          return { release: { ...base } };
        }
        if (fr) {
          const r = await agent.flowDraft({ psidHash, replyToEventId: plan.action.replyToEventId, eventStatus: plan.eventStatus, thread: nextThread, flow: fr, media: true, batchIds: plan.answerIds });
          actions.push(`flow_media_${fr.step}`);
          const result = { sent: false };
          const fields = await deliver({ ...ctx, r, result });
          // Сануулга ХҮРЭЭГҮЙ (таг, цонх, хуучирсан мессеж, давхар боловсруулалт, алдаа): «хэн ч үзээгүй, ажилтанд үзүүлэх бол…»
          // гэдгийг үйлчлүүлэгч аваагүй — хуучин аюулгүй зам: яриа ажилтанд (зураг ирснийг ажилтан харна)
          if (!result.sent) Object.assign(fields, toHuman(nextThread));
          return { release: { ...base, ...fr.always, ...fields } };
        }
        // Хоёр дахь удаа (эсвэл сануулгыг илгээх боломжгүй / хугацаа бага): хуучнаар ажилтанд + захиалгын тухай нэг мөр.
        // Цаг хадгалах хугацаа (hold) дууссан бол «захиалга хэвээр» гэж амлахгүй — төлөвийг товчоор шалгуулна
        // («Сул өдөр → сайт»: зөвхөн энэ горимын төлөвт — чатын захиалгын хуучин төлөвийн тухай мөр нэмэхгүй)
        const noteState = inFlow || isSiteState(flowState) ? flowState : null;
        note = !noteState ? null : noteState.step !== 'pay' ? 'unfinished' : bookingHoldLive(noteState, now()) ? 'pay' : 'pay_late';
      }
      const r = await agent.mediaDraft({ psidHash, replyToEventId: plan.action.replyToEventId, eventStatus: plan.eventStatus, thread: nextThread, live, stickerOnly, note, batchIds: plan.answerIds });
      actions.push('media');
      const release = { ...base };
      if (live) Object.assign(release, await deliver({ ...ctx, r }));
      return { release };
    }
    // --- Яриа ажилтных: бот дуугүй. Ганц үл хамаарах зүйл — чатаар авсан захиалгын ТӨЛБӨРИЙН ТӨЛӨВ (engine.payStatus) ---
    const waiting = plan.waiting ?? null;
    if (waiting && !waiting.standby && Boolean(booking) && live && Boolean(recipient) && booking.enabled(settings, psidHash)) {
      const replyTo = events.find((e) => e.id === waiting.replyToEventId) ?? null;
      const since = asDate(nextThread.humanSince);
      const staffAt = asDate(nextThread.lastStaffAt);
      let fr = null;
      try {
        fr = replyTo ? await booking.payStatus({
          psidHash, thread: nextThread, deadline,
          events: users.filter((e) => waiting.eventIds.includes(e.id)).map(asInput),
          // Ажилтан энэ шилжилтээс хойш хариулсан эсэх («төлчихлөө» гэсэн бичвэрт зөвхөн ажилтан хариулаагүй үед)
          staffEngaged: Boolean(staffAt) && (!since || staffAt.getTime() >= since.getTime() - STAFF_ENGAGED_SLACK_MS),
          // Бичвэрийн зам хаалттай (ярианд хэн ч уншаагүй зүйл байж болзошгүй — дээрх шалтгаанууд)
          textOff: Boolean(asDate(nextThread.payTextOff)),
          preflight: () => outbound.preflight({ psidHash, recipient, kind: 'pay', thread: nextThread, standby: false, answeredAt: replyTo.eventTime }),
        }) : null;
      } catch (e) {
        // Төлбөрийн шалгалт унасан — ажилтных яриаг дахин боловсруулж саатуулахгүй: дуугүй (ажилтан хариулна)
        log(`[messenger] ажилтных ярианд төлбөрийн төлөвийг шалгаж чадсангүй: ${describeError(e)}`);
        fr = null;
      }
      if (fr?.type === 'defer') {
        actions.push('deadline');
        return { release: { ...base }, stop: true };
      }
      if (fr) {
        const r = await agent.flowDraft({ psidHash, replyToEventId: waiting.replyToEventId, eventStatus: plan.eventStatus, thread: nextThread, flow: fr, kind: 'pay' });
        actions.push('flow_pay_human');
        return { release: { ...base, ...fr.always, ...(await deliver({ ...ctx, r, replyToEventId: waiting.replyToEventId, standby: false, keepState: true })) } };
      }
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
   * @param {{ deadline?: number, recipient?: string|null, livePhones?: Map<string, string>|null, echoWait?: boolean }} [opt]
   *   deadline = clock()-ийн дээд хязгаар (мс); recipient = энэ ярианы PSID (ЗӨВХӨН webhook-оос, санах ойд — хадгалахгүй,
   *   логлохгүй; байхгүй бол илгээхгүй); echoWait — пэйжийн шинэ echo-г хүлээж болно (webhook: ганц ярианы хүсэлт; handle)
   * @returns {Promise<{ rounds: number, locked?: boolean, actions: string[] }>}
   */
  async function processThread(psidHash, opt = {}) {
    const deadline = opt.deadline ?? clock() + WEBHOOK_BUDGET_MS;
    const actions = [];
    const recipient = opt.recipient ?? null;
    /** event id → тэр мессежийн утас (чатаар цаг захиалах) — зөвхөн webhook-оос, санах ойд; хадгалахгүй, логлохгүй */
    const livePhones = opt.livePhones ?? null;
    /** Энэ дуудлагын дотор хийсэн шууд дахин оролдлого (Claude-ийн түр алдаа ЭСВЭЛ боловсруулалтын алдаа) — НИЙТ ≤ 1:
     *  нэг мессежид нэг webhook-т Claude ≤ 2 удаа дуудагдана. `canWait` / `waited` — echo хүлээх (≤ 1 удаа) */
    const state = { again: 0, canWait: opt.echoWait === true, waited: false };
    for (let round = 0; round < ROUNDS_MAX; round++) {
      const lock = await acquire(psidHash, deadline, recipient ? LOCK_POLLS_RECIPIENT : LOCK_POLLS);
      if (!lock.ok) return { rounds: round, locked: true, actions };
      const thread = lock.thread || {};
      let release = {};
      let events = [];
      let stop = null;
      let wait = 0;
      try {
        events = await store.pendingEvents(psidHash);
        if (!events.length) stop = { rounds: round, actions };
        else {
          const r = await handle(psidHash, thread, events, actions, deadline, recipient, state, livePhones);
          release = r.release;
          if (r.stop) stop = { rounds: round + 1, actions };
          else if (r.wait > 0) wait = r.wait;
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
      if (wait) {
        // Түгжээ ТАЙЛСАН үед хүлээнэ: хоцорсон мессежийн webhook энэ хугацаанд яриаг өөрөө боловсруулж хариулж чадна (энэ дуудлага
        // дараагийн тойрогт pending хоосон бол зогсоно); ирээгүй бол дараагийн тойрог echo-г хүлээлгүйгээр (ажилтан) ангилна
        state.waited = true;
        await sleep(wait);
      }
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
