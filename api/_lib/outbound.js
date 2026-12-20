/**
 * Messenger AI — үйлчлүүлэгч рүү ИЛГЭЭХ ЦОР ГАНЦ ЗАМ: `sendGuarded()`.
 *
 * Архитектурын дүрэм (tools/test/messenger-architecture.test.mjs):
 *   · Meta-ийн Send API-г зөвхөн social/meta-send.js дуудна; meta-send.js-ийг ЗӨВХӨН энэ файл импортолно.
 *   · Энэ файлыг ЗӨВХӨН runtime.js (холболт) импортолж, ЗӨВХӨН pipeline-д өгнө; `sendGuarded`-ийг ЗӨВХӨН pipeline.js
 *     (webhook-ийн боловсруулалт) дуудна. Агент (agent.js), admin-ийн туршилт/eval (admin-api.js), cron хэзээ ч илгээхгүй.
 *
 * Илгээх нөхцөл — БҮГД биелсэн үед л (аль нэг нь үгүй = илгээхгүй, шалтгааны кодтой; fail-closed):
 *   1. `recipient` (PSID) байгаа — зөвхөн webhook-ийн санах ойгоос; хаана ч хадгалагдахгүй, логлогдохгүй. Cron / гацсан
 *      event-ийн дахин оролдлогод байхгүй → илгээхгүй (хоцорсон хариу явуулснаас ажилтан хариулсан нь дээр).
 *   2. Серверт пэйжийн token ба аппын id тохируулсан (app id-гүй бол өөрийн echo-г «ажилтан» гэж андуурна).
 *   3. Тохиргоог ИЛГЭЭХИЙН ӨМНӨ ДАХИН уншина: горим «Автомат», яаралтай зогсоолт унтраалттай, үзэгчид таарсан
 *      (`isLive`: бүгд, эсвэл туршилтын акаунт) — Claude бодож байх хооронд эзэмшигч зогсоосон бол явахгүй.
 *   4. Яриаг манай апп эзэмшиж байгаа (standby биш), ярианы төлөв `bot` (ажилтан хариулж байвал чимээгүй). Ганц үл хамаарах
 *      зүйл: төрөл `pay` (чатаар авсан захиалгын ТӨЛБӨРИЙН ТӨЛӨВ — «Төлбөр шалгах» товчны хариу) ажилтных (`human`) ярианд ч
 *      явна: захиалга UB Beauty-д аль хэдийн үүссэн, үйлчлүүлэгч төлсөн байж болзошгүй — 12 цаг хариугүй орхихгүй. Тэр
 *      илгээлт ярианы төлвийг (`human`, шилжсэн мөч) ӨӨРЧЛӨХГҮЙ; яаралтай зогсоолт (`paused`), 5б (ажилтан яг одоо хариулж
 *      байна), бусад бүх нөхцөл хэвээр үйлчилнэ.
 *   5. Хэрэглэгчийн сүүлийн мессежээс ≤ 23.5 цаг (Meta-ийн 24 цагийн цонх; `messaging_type: RESPONSE`).
 *   5а. Хариулж буй мессеж ШИНЭ: ≤ MAX_REPLY_AGE_MS (Meta хуучин webhook-ийг хэдэн цагийн дараа дахин хүргэж болно), мөн
 *      ботын өмнө нь хариулсан мессежээс ХОЙШ бичигдсэн (дараалал алдагдаж ирсэн хуучин мессежид хариулахгүй) — үгүй бол 'stale'.
 *   5б. ИЛГЭЭХИЙН ӨМНӨ ярианы хүлээгдэж буй event-ийг дахин шалгана: Claude бодож байх хооронд ажилтан Page Inbox-оос
 *      хариулсан (echo түгжээ хүлээгээд pending үлдсэн), эсвэл яриаг өөр апп авсан бол → 'human_active' (ажилтны дээгүүр
 *      хариулахгүй). Meta-ийн автомат хариу (≤ 8 с), манай ботын өөрийн echo саад биш.
 *   6. Таг: ярианд УБ өдөрт ≤ THREAD_DAILY_SEND_MAX; нийт өдөрт ≤ DAILY_SEND_MAX (гогцоо, халдлагын таслуур).
 *   7. Текст хоосон биш, ≤ 2000, `{хувьсагч}`-гүй; төрөл reply | handoff | media | booking | pay | site («сул өдөр → сайт»-ын алхам —
 *      нэмж `siteHandoffLive`; үгүй бол 'site_off'; чатын захиалгын хаалтаас тусдаа) (чатаар цаг захиалах алхам,
 *      төлбөрийн төлөв — нэмж `bookingLive`: захиалга асаалттай, үзэгчид таарсан; үгүй бол 'booking_off'). Мессежийн ХЭЛБЭР (quick reply ≤ 13,
 *      гарчиг ≤ 20, товчтой загварын текст ≤ 640, ≤ 3 товч — meta-send.js buildMessage) эзэмшихээс ӨМНӨ шалгагдана: буруу
 *      хэлбэр event-ийн ганц хариуг «идэхгүй».
 *   8. Энэ event-д өмнө илгээгээгүй: `messenger_outbound/o_<event>`-ийг exists=false-оор эзэмшинэ (давтан webhook, retry,
 *      зэрэг инстанс → 'duplicate'). Эзэмшсэний дараа функц тасарвал ДАХИН ИЛГЭЭХГҮЙ — хамгийн ихдээ нэг удаа.
 * Graph-ийн алдаа (token, цонх, thread эзэмшил, хязгаар, сүлжээ) = failed, дахин оролдохгүй. `thread_owned` → яриаг хүнд.
 *
 * `preflight()` — 1–6-р нөхцөлийг (эзэмшилт, илгээлт, БИЧИЛТГҮЙ) урьдчилан шалгана: чатаар цаг захиалахад UB Beauty руу
 * захиалга үүсгэхээс ӨМНӨ pipeline дуудна — зогсоолт асаалттай, ажилтан оролцсон, хуучирсан мессеж дээр үйлчлүүлэгчид
 * хэзээ ч хүрэхгүй hold үүсгэхгүй. sendGuarded-тэй НЭГ шалгалтын функц хуваалцана (зөрөхгүй).
 *
 * `storeText` — хадгалагдах хувилбар (үйлчлүүлэгчийн нэрийг «[нэр]» болгосон): бүртгэл, ярианы түүхэнд `text`-ийн оронд
 * бичигдэнэ; үйлчлүүлэгч `text`-ийг авна. `threadFieldsOnSent` — ЗӨВХӨН амжилттай илгээсэн үед thread-д бичих талбар
 * (захиалгын дараагийн алхмын төлөв): илгээгээгүй бол төлөв урагшлахгүй — үйлчлүүлэгчийн харсантай үргэлж таарна.
 *
 * Ярианы төлөв (`threadFields`: сүүлд илгээсэн мөч, өдрийн тоо, хамгийн сүүлд хариулсан мессежийн мөч; ажилтанд шилжүүлсэн
 * мэдэгдэл бол `human`) үр дүнгийн commit-д thread-д бичигдэнэ (store.finishOutbound — pipeline-ий түгжээ тайлах бичилт
 * унасан ч алдагдахгүй) ба pipeline-д буцна. Амжилттай илгээсэн мессежийг thread-д ботын мөрөөр шууд бичнэ — echo-г хүлээхгүй.
 */
import { redactChatText } from './guardrails.js';
import { describeError } from './errors.js';
import { eventDocId, ubDay } from './store.js';
import { classifyEchoWhy, echoFingerprint } from './social/conversation-logic.js';
import { MetaApiError } from './social/meta-client.js';
import { metaConfig } from './social/meta-config.js';
import { buildMessage, createMetaSender } from './social/meta-send.js';
import { bookingLive, isLive, isThreadId, siteHandoffLive } from './social/settings-logic.js';

/** Meta-ийн 24 цагийн цонхноос 30 минутын нөөцтэй */
export const SEND_WINDOW_MS = 23.5 * 3600_000;
/** Нэг ярианд УБ өдөрт илгээх дээд тоо */
export const THREAD_DAILY_SEND_MAX = 40;
/** Нийт өдөрт илгээх оролдлогын дээд тоо (таслуур) */
export const DAILY_SEND_MAX = 500;
export const SEND_KINDS = Object.freeze(['reply', 'handoff', 'media', 'booking', 'pay', 'site']);
/** Чатаар цаг захиалахын төрлүүд — «Чатаар цаг захиалах» асаалттай, энэ ярианд зөвшөөрөгдсөн үед л */
const BOOKING_KINDS = new Set(['booking', 'pay']);
export const SEND_TEXT_MAX = 2000;
/** Хариулж буй хэрэглэгчийн мессеж үүнээс хуучин бол илгээхгүй (хожимдсон хариу төөрөгдүүлнэ — ажилтан хариулна) */
export const MAX_REPLY_AGE_MS = 15 * 60_000;
/** Үр дүнгийн бүртгэлийг бичих оролдлогын тоо (мессеж аль хэдийн явсан — бүртгэл, ярианы төлөв алдагдахгүй байх) */
export const FINISH_ATTEMPTS = 3;
/** Үр дүнг дахин бичих оролдлогод зарцуулах дээд хугацаа (бодит цаг) */
const FINISH_RETRY_BUDGET_MS = 6000;
/** Ажилтанд шилжүүлсэн мэдэгдэл (handoff, зураг) — илгээсний дараа яриа хүнд */
const HUMAN_KINDS = new Set(['handoff', 'media']);
/** Ботын мөрийн «зөвхөн эдгээрт хариулсан» хэрэглэгчийн мөрийн id-ийн дээд тоо (илүү бол үлдсэн нь «хариулаагүй» — аюулгүй тал) */
export const READ_IDS_MAX = 20;
const EVENT_ID_RE = /^e_[0-9a-f]{40}$/;

const PSID_RE = /^[0-9]{5,30}$/;
const PLACEHOLDER_RE = /\{[^{}\s]{1,30}\}/u;
const asDate = (v) => (v instanceof Date && !Number.isNaN(v.getTime()) ? v : null);

/**
 * @param {{ store: ReturnType<import('./store.js').createStore>, env?: Record<string, string|undefined>,
 *   send?: (input: { recipientId: string, text: string, quickReplies?: object[], buttons?: object[] }) => Promise<{ mid: string|null }>,
 *   now?: () => Date, log?: (m: string) => void }} deps   send — тест тарина; анхдагч = META_PAGE_TOKEN-оор meta-send.js
 */
export function createOutbound(deps) {
  const { store } = deps;
  const env = deps.env ?? process.env;
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? ((m) => console.warn(m));
  let sender = null;
  const send = deps.send ?? ((input) => {
    sender ??= createMetaSender({ pageToken: metaConfig(env).pageToken });
    return sender.send(input);
  });

  /**
   * Ярианд хүлээгдэж буй (pending) event дотор АЖИЛТНЫ хариу эсвэл яриаг өөр апп авсан (take_thread_control) байгаа эсэх.
   * Энэ багцын event-үүд ноорогтой хамт аль хэдийн `done` болсон тул pending = багц уншигдсанаас ХОЙШ ирсэн event.
   * Манай апп-ын echo, урьдчилан бичсэн ботын мөртэй (own) echo, Meta-ийн автомат хариу (хэрэглэгчээс ≤ 8 с) = ажилтан биш.
   */
  async function staffStepped(psidHash, ownAppId, lastUserAt) {
    const pending = await store.pendingEvents(psidHash);
    if (pending.some((e) => e.kind === 'handover' && e.payload.handover === 'take')) return true;
    const echoes = pending.filter((e) => e.kind === 'echo' && e.payload.app_id !== ownAppId);
    if (!echoes.length) return false;
    const known = await store.readEchoMessages(psidHash, echoes.map((e) => e.id));
    return echoes.some((e) => known.get(e.id)?.role !== 'bot'
      && classifyEchoWhy(e, { ownAppId, lastUserAt, userWrote: true, policy: 'strict' }).source === 'staff');
  }

  /**
   * 1–6-р нөхцөл (хүлээн авагч, тохиргоо, горим/зогсоолт/үзэгчид, эзэмшил, төлөв, цонх, шинэ эсэх, ярианы таг) — БИЧИЛТГҮЙ.
   * sendGuarded ба preflight хуваалцана.
   * @returns {Promise<{ ok: false, reason: string } | { ok: true, recipient: string, cfg: ReturnType<typeof metaConfig>,
   *   lastUserAt: Date|null, answeredAt: Date, today: string, threadCount: number }>}
   */
  async function gate(input, t) {
    const no = (reason) => ({ ok: /** @type {const} */ (false), reason });
    const recipient = typeof input.recipient === 'string' ? input.recipient : '';
    if (!PSID_RE.test(recipient)) return no('no_recipient');
    const cfg = metaConfig(env);
    if (!deps.send && !cfg.pageToken) return no('not_configured');
    if (!cfg.appId || !cfg.pageId) return no('not_configured');

    const settings = await store.readSettings();
    if (settings.mode !== 'auto') return no('mode');
    if (settings.killSwitch !== false) return no('kill_switch');
    if (!isThreadId(input.psidHash) || !isLive(settings, input.psidHash)) return no('audience');
    // Захиалгын алхам: «Чатаар цаг захиалах» асаалттай, энэ ярианд зөвшөөрөгдсөн үед л (Claude/UB бодож байх хооронд унтраасан бол явахгүй)
    if (BOOKING_KINDS.has(input.kind) && !bookingLive(settings, input.psidHash)) return no('booking_off');
    // «Сул өдөр → сайт»-ын алхам ('site'): ЗӨВХӨН siteHandoffLive (chatBooking 'site_test' + туршилтын акаунт). Чатын захиалгын
    // (`booking`, `pay`) хаалтаас тусдаа — энэ горим тэдгээрийг нээхгүй; доорх бүх нөхцөл (standby, ажилтных / зогсоолт, цонх, хуучирсан
    // мессеж, таг, 5б) адилхан үйлчилнэ. Ажилтных ярианд явах үл хамаарах зам зөвхөн `pay`-д — 'site' хэзээ ч үгүй
    if (input.kind === 'site' && !siteHandoffLive(settings, input.psidHash)) return no('site_off');

    if (input.standby === true) return no('standby');
    const thread = input.thread && typeof input.thread === 'object' ? input.thread : {};
    // Ажилтных ярианд ЗӨВХӨН төлбөрийн төлөв (`pay`) — бусад бүх төрөл чимээгүй. `paused` төлөвт юу ч явахгүй
    if (thread.state !== 'bot' && !(input.kind === 'pay' && thread.state === 'human')) return no('human_active');
    const lastUserAt = asDate(thread.lastUserAt);
    const age = lastUserAt ? t.getTime() - lastUserAt.getTime() : Infinity;
    if (!(age >= -5 * 60_000 && age < SEND_WINDOW_MS)) return no('window');

    // Хариулж буй мессеж шинэ эсэх: хуучин (дахин хүргэсэн webhook), эсвэл ботын аль хэдийн хариулснаас ӨМНӨХ мессеж биш
    const answeredAt = asDate(input.answeredAt) ?? lastUserAt;
    const answeredAge = t.getTime() - answeredAt.getTime();
    const lastAnsweredAt = asDate(thread.lastAnsweredAt);
    if (answeredAge > MAX_REPLY_AGE_MS || (lastAnsweredAt && answeredAt.getTime() < lastAnsweredAt.getTime())) return no('stale');

    const today = ubDay(t);
    const threadCount = thread.sendDay === today ? Number(thread.sendDayCount) || 0 : 0;
    if (threadCount >= THREAD_DAILY_SEND_MAX) return no('thread_cap');
    return { ok: /** @type {const} */ (true), recipient, cfg, lastUserAt, answeredAt, today, threadCount };
  }

  /** Ажилтан оролцсон эсэх (5б) + нийт өдрийн таг (6) — БИЧИЛТГҮЙ; gate-ийн дараа */
  async function lateGate(input, g, t) {
    // Claude бодож байх хооронд ажилтан хариулсан / яриаг өөр апп авсан эсэх (тэдний event түгжээ хүлээгээд pending үлдсэн)
    if (await staffStepped(input.psidHash, g.cfg.appId, g.lastUserAt)) return 'human_active';
    if ((await store.readDaySendClaims(t)) >= DAILY_SEND_MAX) return 'day_cap';
    return null;
  }

  /**
   * Илгээхийн өмнөх бүх нөхцөлийг (текст, эзэмшилтээс бусад) урьдчилан шалгана — юу ч бичихгүй, юу ч илгээхгүй.
   * @param {{ psidHash: string, recipient?: string|null, kind: string, thread?: Record<string, any>|null, standby?: boolean,
   *   answeredAt?: Date|null }} input
   * @returns {Promise<{ ok: true } | { ok: false, reason: string }>}
   */
  async function preflight(input) {
    try {
      if (!SEND_KINDS.includes(input.kind)) return { ok: false, reason: 'invalid_text' };
      const t = now();
      const g = await gate(input, t);
      if (!g.ok) return { ok: false, reason: g.reason };
      const late = await lateGate(input, g, t);
      return late ? { ok: false, reason: late } : { ok: true };
    } catch (e) {
      log(`[messenger] илгээхийн өмнөх шалгалтын алдаа: ${describeError(e)}`);
      return { ok: false, reason: 'error' };
    }
  }

  /**
   * @param {{ psidHash: string, recipient?: string|null, eventId: string, draftId: string, kind: string, text: string,
   *   storeText?: string|null, quickReplies?: object[], buttons?: object[]|null, thread?: Record<string, any>|null,
   *   standby?: boolean, answeredAt?: Date|null, threadFieldsOnSent?: Record<string, any>|null, readIds?: string[]|null }} input
   *   thread — planBatch-ийн дараах төлөв (state, lastUserAt, sendDay, sendDayCount); answeredAt — хариулж буй хэрэглэгчийн
   *   мессежийн мөч (ботын мөрийн логик байрлал); quickReplies — { title, payload } | { type: 'phone' };
   *   storeText — хадгалагдах хувилбар; threadFieldsOnSent — зөвхөн амжилттай илгээсэн үед thread-д бичих талбар;
   *   readIds — энэ мессеж ЗӨВХӨН эдгээр хэрэглэгчийн мөрт хариулсан (ботын мөрт тэмдэглэнэ; 'pay'-д үгүй — тэр нь statusOnly;
   *   хоосон жагсаалт = юунд ч хариулаагүй тунгалаг мөр — урсгал бичвэрийг уншилгүй залгисан)
   * @returns {Promise<{ sent: true, threadFields: Record<string, any> }
   *   | { sent: false, reason: string, threadFields: Record<string, any> }>}
   */
  async function sendGuarded(input) {
    const { psidHash, draftId, eventId, kind } = input;
    const t = now();
    const skip = async (reason) => {
      // Шалтгааныг ноорогт тэмдэглэнэ (ажилтан «яагаад илгээгээгүй»-г харна) — бичиж чадаагүй ч илгээхгүй хэвээр
      if (draftId) await store.markSendSkipped({ draftId, reason }).catch(() => log(`[messenger] илгээгээгүй шалтгааныг тэмдэглэж чадсангүй: ${reason}`));
      return { sent: /** @type {const} */ (false), reason, threadFields: {} };
    };
    try {
      const g = await gate(input, t);
      if (!g.ok) return await skip(g.reason);
      const { recipient, cfg, answeredAt, today, threadCount } = g;

      const text = typeof input.text === 'string' ? input.text.trim() : '';
      if (!SEND_KINDS.includes(kind) || !text || text.length > SEND_TEXT_MAX || PLACEHOLDER_RE.test(text)) return await skip('invalid_text');
      // Мессежийн хэлбэр — эзэмшихээс ӨМНӨ: буруу хэлбэр Graph руу явахгүй ч эзэмшилтийг (event-ийн ганц хариу) идэх ёсгүй
      const quickReplies = input.quickReplies ?? [];
      const buttons = Array.isArray(input.buttons) && input.buttons.length ? input.buttons : null;
      if (!buildMessage({ text, quickReplies, ...(buttons ? { buttons } : {}) })) return await skip('invalid_text');
      // Хадгалагдах хувилбар (үйлчлүүлэгчийн нэргүй) — байхгүй бол илгээсэн текст
      const stored = typeof input.storeText === 'string' && input.storeText.trim() ? input.storeText.trim().slice(0, SEND_TEXT_MAX) : text;

      const late = await lateGate(input, g, t);
      if (late) return await skip(late);

      const claim = await store.claimOutbound({ eventId, psidHash, draftId, kind, text: stored });
      // Аль хэдийн эзэмшсэн — өмнөх оролдлогын төлөвийг (sent / sending) ДАРАХГҮЙ: ноорогт юу ч бичихгүй
      if (!claim.ok) return { sent: false, reason: 'duplicate', threadFields: {} };

      let mid = null;
      /** @type {{ kind: string, code?: number|null, subcode?: number|null } | null} */
      let error = null;
      try {
        ({ mid } = await send({ recipientId: recipient, text, quickReplies, ...(buttons ? { buttons } : {}) }));
      } catch (e) {
        error = e instanceof MetaApiError ? { kind: e.kind, code: e.code, subcode: e.subcode } : { kind: 'error' };
        log(`[messenger] илгээлт амжилтгүй: ${error.kind}${error.code ? ` (${error.code}${error.subcode ? `/${error.subcode}` : ''})` : ''}`);
      }
      const ok = !error;
      // Meta-ийн mid-г хадгалахгүй — зөвхөн ботын мөрийн id (hash; echo-гийн event id-тай ижил). Meta mid буцаагаагүй бол
      // (ховор) бүртгэлийн id-аас: ярианы түүхэнд ботын хариу заавал үлдэнэ (эс бөгөөс дараагийн хариу хуучин асуултыг давтана)
      // Зөвхөн энэ багцад хариулсан мөр (захиалгын товчны / зургийн хариу — agent.js): хэрэглэгчийн аль мөрүүдэд хариулсныг (id)
      // тэмдэглэнэ — өмнөх хариулаагүй мессеж түүний ард «хариулсан» болж нуугдахгүй (conversation-logic.js unansweredTail)
      // Хоосон жагсаалт ч хадгалагдана (тунгалаг мөр — юунд ч хариулаагүй); жагсаалтгүй = бүтэн хариу (хуучнаар)
      const readIds = kind !== 'pay' && Array.isArray(input.readIds) ? [...new Set(input.readIds.filter((x) => typeof x === 'string' && EVENT_ID_RE.test(x)))].slice(0, READ_IDS_MAX) : null;
      const botMessage = ok
        ? { id: mid ? eventDocId(cfg.pageId, mid) : `b_${claim.id}`, text: redactChatText(stored).slice(0, SEND_TEXT_MAX), textHash: echoFingerprint(redactChatText(stored)), at: new Date(answeredAt.getTime() + 1),
          // Ажилтных ярианд явсан төлбөрийн төлөв: өмнөх мессежүүдэд «хариулт» БИШ мөр (conversation-logic.js unansweredUserText)
          ...(kind === 'pay' ? { statusOnly: true } : {}),
          ...(readIds ? { readIds } : {}) }
        : null;
      /** Ярианы төлөв: амжилттай → тоолуур, хариулсан мөч, дуудагчийн `threadFieldsOnSent` (захиалгын дараагийн алхам)
       *  (+ ажилтанд шилжүүлсэн мэдэгдэл бол хүнд — үргэлж давна); thread_owned → хүнд */
      const onSent = input.threadFieldsOnSent && typeof input.threadFieldsOnSent === 'object' ? input.threadFieldsOnSent : {};
      // Ажилтных ярианд явсан төлбөрийн төлөв (`pay`): ярианы төлөв, шилжсэн мөчийг хөндөхгүй (12 цагийн тооллыг шинээр эхлүүлэхгүй)
      const staffThread = input.thread?.state === 'human';
      const offWas = asDate(input.thread?.payTextOff);
      const threadFields = ok
        ? { lastBotSentAt: t, sendDay: today, sendDayCount: threadCount + 1, lastAnsweredAt: answeredAt, ...onSent, ...(HUMAN_KINDS.has(kind) ? { state: 'human', humanSince: t, lastBotSentAt: null } : {}) }
        // (lastBotSentAt: null — ажилтных болсон ярианд дараа нь явах ботын мессеж (төлбөрийн төлөв) танилцуулгын мөртэй байна)
        // thread_owned: яриа ажилтных болно — ботын «гэмгүй» шилжүүлэлт биш тул «төлчихлөө» бичвэрийн зам хаалттай (payTextOff = мөч)
        // — өмнөх хаалтын мөч хожуу бол тэр нь: хаалтын мөч ухрахгүй)
        : error.kind === 'thread_owned' && !staffThread ? { state: 'human', humanSince: t, lastBotSentAt: null, payTextOff: offWas && offWas.getTime() > t.getTime() ? offWas : t } : {};
      const started = Date.now();
      for (let i = 1; i <= FINISH_ATTEMPTS; i++) {
        try {
          await store.finishOutbound({ id: claim.id, draftId, psidHash, kind, ok, error, botMessage, threadFields });
          break;
        } catch (e) {
          // Мессеж аль хэдийн явсан (эсвэл Meta татгалзсан) — бүртгэл бичигдэхгүй бол `sending` үлдэнэ; ДАХИН ИЛГЭЭХГҮЙ
          log(`[messenger] илгээлтийн бүртгэл бичигдсэнгүй (${i}/${FINISH_ATTEMPTS}): ${describeError(e)}`);
          // Удаан унаж байвал (Firestore timeout) функцийн хугацааг идэхгүй — pipeline-ий түгжээ тайлах бичилт төлвийг авч явна
          if (Date.now() - started > FINISH_RETRY_BUDGET_MS) break;
        }
      }
      if (ok) return { sent: true, threadFields };
      // thread_owned: яриаг өөр апп (Page Inbox) эзэмшиж байна — ажилтан хариулж байгаа гэж үзнэ
      return { sent: false, reason: error.kind, threadFields };
    } catch (e) {
      // Firestore-ийн алдаа г.м. — илгээсэн эсэх тодорхойгүй үед ч дахин оролдохгүй (event аль хэдийн дууссан)
      log(`[messenger] илгээх замын алдаа: ${describeError(e)}`);
      return { sent: false, reason: 'error', threadFields: {} };
    }
  }

  return { sendGuarded, preflight };
}
