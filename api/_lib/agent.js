/**
 * Messenger AI — агент: мэдлэг → prompt → Claude → бодлого → `messenger_drafts` (эсвэл admin-ийн туршилтын хариу).
 * ЭНЭ ФАЙЛ ҮЙЛЧЛҮҮЛЭГЧ РҮҮ ЮУ Ч ИЛГЭЭХГҮЙ — Meta-ийн Send API, outbound.js-ийг импортлохгүй (архитектурын тест).
 * «wouldSend» = «Автомат» горимд явах текст. Амьд ярианд (`live`: горим «Автомат» + үзэгчид таарсан — pipeline.js шийднэ)
 * агент `send: { kind, text, quickReplies }` САНАЛЫГ буцаана; жинхэнэ илгээлтийг pipeline → outbound.js sendGuarded хийнэ.
 * Admin-ийн туршилт/eval (`testDraft`) хэзээ ч `send` буцаахгүй.
 *
 * Fail-safe: тохиргоо/таг/түлхүүр/алдаа гарвал LLM-гүй, хүнд шилжүүлэх ноорог (эсвэл зөвхөн ai_runs-ийн бүртгэл).
 */
import { anthropicConfigured } from './config.js';
import { bookingUrl, slugForSources } from './booking-link.js';
import { PAGES } from './generated/pages-knowledge.js';
import { costMicroUsd, MESSENGER_MODEL } from './claude.js';
import { errorKeys, isRetryable, reasonKey } from './claude-errors.js';
import { CLINIC } from './clinic-facts.js';
import { ubMonth } from './store.js';
import { unansweredTail, unansweredUserText } from './social/conversation-logic.js';
import { composeBotReply, contactLine, handoffMessage, handoffTemplate, HUMAN_QUICK_REPLY, needsDisclosure } from './social/disclosure.js';
import { handoffTopic } from './social/handoff-topic.js';
import { decideReplyWithCatalog, parseProposal, resolveIntent } from './social/policy.js';
import { detectRiskSignals, intentDef, isIntent } from './social/intents.js';
import { buildSocialRequest, SOCIAL_PROMPT_VERSION } from './social/prompt.js';
import { socialIntentText, socialReasonText, socialRouteText } from './social/labels.js';
import { BOOK_QR, RESUME_QR, NOTICE, isExistingBookingTalk, isPaymentTalk, payKeptNote, payLateNote, unfinishedNote, withNotice, withSuffix } from './booking/flow.js';

/** Захиалгын холбоос нэмэх сэдэв */
const LINK_INTENTS = new Set(['booking', 'price', 'service_info', 'promotion']);
/** Эмнэлгийн нийтийн утас/имэйлийг хариуны доор нэмэх сэдэв ба мэдлэгийн баримт — КОД нэмнэ (LLM-д дугаар, хаяг очдоггүй) */
const CONTACT_INTENT = 'contact';
const CONTACT_FACT = 'contact';
/** Ноорогт харуулах контекстын мөр */
const CONTEXT_TURNS = 6;
/** Агентын уншдаг ярианы сүүлийн мөр (Claude-ийн контекст, хариулаагүй сүүл) — цонх дүүрэн, сүүл нээлттэй бол эрсдэлд RISK_TURNS */
const TAIL_TURNS = 10;
/** Захиалгын урсгалын алхмын (LLM-гүй) ноорогийн тэмдэг — AI-ийн prompt-ийн хувилбар БИШ (хямралын үнэлгээнд тооцогдохгүй) */
export const FLOW_PROMPT_VERSION = 'booking-flow-v1';
/**
 * AI-ийн «мэдлэгт хариу алга / итгэл бага» гэснээс ӨӨР шалтгаангүй шилжүүлэлт. Чатаар цаг захиалах асаалттай ярианд ийм
 * «цаг захиалах» хүсэлт («сул цаг байна уу», «маргааш цаг байгаа юу») ажилтанд биш, захиалгын урсгал руу орно — сул цагийг
 * AI мэдэхгүй ч урсгал нь UB Beauty-ээс бодитоор харуулдаг. Нөхцөл (бүгд): кодын эрсдэлийн дохио алга; шалтгаан бүр энэ
 * жагсаалтад (хүний сэдэв, латин бичвэр, зохиосон үнэ → хуучнаар ажилтанд); AI шалтгаанаа ӨӨРӨӨ
 * `human_reason = 'no_availability'` гэж хэлсэн (сэдвийн шошгоос таамаглахгүй — холимог мессежид «цаг захиалах» гэж ангилсан ч
 * эрсдэлтэй асуулт агуулж болно; талбар байхгүй / өөр утга / needs_human=false = хуучнаар); авсан цагийн тухай яриа биш
 * (flow.js isExistingBookingTalk — хоёр дахь шүүлтүүр).
 */
const SOFT_HANDOFF = new Set(['llm_needs_human', 'low_confidence', 'empty_reply']);
/**
 * Ажилтанд шилжүүлсэн шалтгаан «гэмгүй» эсэх — pipeline үүгээр шийднэ: төлбөр хүлээж буй захиалгатай ярианд шилжсэний дараа
 * «төлчихлөө» гэсэн БИЧВЭРТ бот төлбөрийн төлөвөөр хариулж болох уу (`payTextOk`; «Төлбөр шалгах» товч үүнээс үл хамаарна).
 * Гэмгүй = AI мессежийг (түүхийн хариулаагүй хэсэгтэй нь) уншиж ИТГЭЛТЭЙ ангилсан, шалтгаан БҮР доорх жагсаалтад: үйлчлүүлэгч
 * өөрөө ажилтан хүссэн, эсвэл AI эрсдэлгүй асуултад хариулж чадаагүй (мэдлэгт байхгүй, зохиосон үнэ…). Гэмгүй БИШ (жагсаалтад
 * байхгүй бүхэн — шинэ шалтгаан нэмэгдвэл анхдагчаар хаалттай): кодын эрсдэлийн дохио, AI-ийн эрсдэлтэй сэдэв / `human_reason =
 * 'risk'`, AI эргэлзсэн (`low_confidence`), латин бичвэр (`foreign_script` — кодын шалгалт уншдаггүй), AI хариу өгөөгүй (алдаа,
 * татгалзсан, сарын / өдрийн хязгаар).
 * AI-ийн ӨӨРИЙН сэдэв (`aiIntent` — proposal.intent) мөн эрсдэлгүй байх ёстой: «Ажилтантай ярья, нүүр хорсоод байна» мессежид
 * кодын «ажилтан хүссэн» дохио сэдвийг дарж (policy.js resolveIntent), AI-ийн «эмнэлгийн асуулт» гэсэн ангилал шалтгаануудад
 * харагдахгүй үлддэг байв (4-р шалгалт). Танигдаагүй сэдэв = гэмгүй биш.
 */
/** Эрсдэлийн оролтын урт цонх (мөр): ажилтных ярианд өдрийн тагийн хэмжээний төлөвийн хариу + товч дарсан мөрүүдийг давна */
const RISK_TURNS = 120;
/** Эрсдэлийн урт оролтын дээд урт (тэмдэгт): RISK_TURNS мөр × Messenger-ийн мессежийн дээд урт (2000) — практикт таслахгүй (хамгаалалт л) */
const RISK_CHARS = 300_000;
const BENIGN_HANDOFF = new Set(['intent_human:human_request', 'signal:human_request', 'llm_needs_human', 'empty_reply', 'invented_price', 'invented_percent', 'invented_offer']);
const benignIntent = (key) => isIntent(key) && (intentDef(key).risk !== 'human' || key === 'human_request');
const benignHandoff = (f, aiIntent) => f.route === 'handoff' && Array.isArray(f.reasons) && f.reasons.length > 0 && f.reasons.every((r) => BENIGN_HANDOFF.has(r))
  && (f.signals ?? []).every((s) => s === 'human_request') && f.humanReason !== 'risk' && benignIntent(aiIntent);
/** Чатаар захиалах боломжтой ярианд үнэ/үйлчилгээний хариуны доор сайтын холбоосын ОРОНД (товч: BOOK_QR) */
export const CHAT_BOOK_HINT = 'Цаг захиалах бол доорх «Цаг захиалах» товчийг дарна уу, эсвэл «цаг авъя» гэж бичнэ үү.';
/** Захиалгын урсгал идэвхтэй үеийн үнэ/үйлчилгээний хариуны доор (товч: RESUME_QR) */
export const CHAT_RESUME_HINT = 'Захиалгаа үргэлжлүүлэх бол доорх «Захиалга руу буцах» товчийг дарна уу.';
export const SITE_RESUME_HINT = 'Чатаар цаг баталгаажаагүй. Сайтаар цаг сонгох бол доорх «Захиалга руу буцах» товчийг дарна уу.';
/** Messenger-ийн quick reply-ийн дээд тоо (meta-send.js SEND_LIMITS; flow.js MSG_LIMITS.quickReplies) */
const QUICK_REPLY_MAX = 13;
/** Товчтой загварын текстийн дээд урт (meta-send.js SEND_LIMITS.buttonText) */
const BUTTON_TEXT_MAX = 640;
/** Хариуны иш татсан ГАНЦ үйлчилгээ → UB Beauty-ийн үйлчилгээний id (захиалгын урсгалд сануулга); үгүй / олон бол null */
function ubIdFor(sourceIds, ubIds) {
  const hit = new Set();
  for (const id of sourceIds || []) {
    const s = String(id);
    if (s.startsWith('service:')) hit.add(s.slice(8));
  }
  const only = hit.size === 1 ? [...hit][0] : null;
  return only && ubIds && typeof ubIds[only] === 'string' ? ubIds[only] : null;
}

/** Түр зуурын Claude алдааны код — дахин оролдож болно (тодорхойлолт: claude-errors.js; хуучин импортод зориулж эндээс ч) */
export { isRetryable };
/**
 * Дахин оролдох эсэх: код түр зуурынх БА шалтгаан нь `temporary` (эсвэл дуудагч шалтгаан өгөөгүй — хуучнаар). Жишээ нь
 * түвшний сарын зарцуулалтын дээд хязгаар HTTP 429-өөр ирдэг ч дахин оролдоод засрахгүй (`spend_cap`): дахин оролдохгүй,
 * «дараалсан алдаа»-нд тоологдож автомат зогсолтод шалтгаанаараа харагдана.
 */
const shouldRetry = (code, reason) => isRetryable(code) && (reason == null || reason === 'temporary');

const roundConf = (n) => Math.round(Math.min(1, Math.max(0, Number(n) || 0)) * 100) / 100;

/** Admin-д харагдах шошго (хөтөч api/_lib-ийг импортолж чадахгүй тул серверт тооцож хадгална) */
const labelsFor = (route, intent, reasons) => ({
  route: socialRouteText(route),
  intent: socialIntentText(intent),
  reasons: reasons.map(socialReasonText),
});
/** saveDraft-ийн өмнө: шошго нэмнэ */
const withLabels = (d) => ({ ...d, labels: labelsFor(d.route, d.intent, d.reasons) });
/** Урсгалын ноорогт нэмэх шалтгааны код (engine `why`) — зөвшөөрөгдсөн тогтмол утгууд л */
const FLOW_WHY = new Set(['name_not_taken', 'text_truncated']);

/** Сарын хязгаарт хүрсэн эсэх (ноорог ба admin-ийн туршилт хуваалцана) */
export const capReached = (usage, settings) => usage.runs >= settings.monthlyRunCap || usage.costMicroUsd >= settings.monthlyCostCapUsd * 1e6;

/**
 * Хүнд шилжих үед бот юу хэлэх байсан (код бичнэ): сэдэв (social/handoff-topic.js) → текст (social/disclosure.js).
 * `aiIntent` — AI-ийн ӨӨРИЙН сэдэв (кодын дохио resolveIntent-д дарсан ч): «гаж нөлөө» гэвэл яаралтай текст.
 * AI хариу өгөөгүй замд (сарын хязгаар, буруу гаралт, алдаа) `intent` = resolveIntent('other', signals) — сэдвийн текст
 * AI-гүй ч ажиллана. Ноорогийн `intent` өөрчлөгдөхгүй; `templateKey` — ажиглалтад.
 * @returns {{ key: string, text: string }}
 */
function templateFor(intent, signals, clinicPhone, userText = '', aiIntent = null) {
  const key = handoffTopic({ intent, aiIntent, signals, text: userText, existingBooking: isExistingBookingTalk(userText) });
  return { key, text: handoffTemplate(key, clinicPhone) };
}

/**
 * @param {{ store: ReturnType<import('./store.js').createStore>, knowledge: ReturnType<import('./knowledge.js').createKnowledge>,
 *   callClaude: ReturnType<import('./claude.js').createClaudeCaller>, env?: Record<string, string|undefined>, now?: () => Date,
 *   log?: (msg: string) => void, pages?: readonly { slug: string, catalogIds?: readonly string[] }[],
 *   guard?: ReturnType<typeof import('./crisis.js').createCrisisGuard> }} deps
 */
export function createAgent(deps) {
  const env = deps.env ?? process.env;
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? ((m) => console.warn(m));
  const { store, knowledge, callClaude } = deps;
  /** Хямралын автомат зогсолт (crisis.js) — заавал биш (тест) */
  const guard = deps.guard ?? null;
  const afterRun = async (run) => {
    if (!guard) return;
    try {
      await guard.afterRun(run);
    } catch (e) {
      log(`[messenger] хямралын шалгалт амжилтгүй: ${String(e?.name || 'error')}`);
    }
  };
  /** Нийтлэгдсэн эмчилгээний хуудас (захиалгын холбоосын ?svc=) — тест тарьна */
  const pages = deps.pages ?? PAGES;
  /** Эмнэлгийн утас (мэдлэгээс; уншиж чадаагүй бол тогтмол — шилжүүлгийн текст утасгүй үлдэхгүй, ноорог унахгүй) */
  const clinicPhoneOrDefault = async () => {
    try {
      const k = await knowledge.load();
      return k.phone || CLINIC.phoneDisplay;
    } catch {
      return CLINIC.phoneDisplay;
    }
  };

  /**
   * Нийтлэг ноорогийн талбар. mode: 'auto' = амьд яриа (илгээх оролдлоготой), 'shadow' = ноорог л.
   * `batchText` — ЭНЭ багцын хэрэглэгчийн мессежүүд (pipeline өгнө): ярианы түүхийн сүүл (unansweredUserText) дээр НЭМЖ
   * эрсдэлийн дохионы оролт болгоно. Дараалал алдагдаж / хоцорч ирсэн мессеж түүхэнд ботын хариуны ӨМНӨ байрлаж сүүлд
   * орохгүй байж болно — түүнийг шалгалгүй (хоосон текстээр) хариулж болохгүй (аудит 2026-11-26).
   */
  function baseDraft(psidHash, replyToEventId, turns, live = false, batchText = []) {
    const ctx = turns.slice(-CONTEXT_TURNS).map((t) => ({ role: t.role, text: String(t.text || '').slice(0, 1000), attachments: t.attachments || [] }));
    const tail = unansweredUserText(turns);
    const extra = (Array.isArray(batchText) ? batchText : []).filter((x) => typeof x === 'string' && x && !tail.includes(x));
    const userText = [...extra, tail].filter(Boolean).join('\n').slice(0, 2000);
    return { threadId: psidHash, replyToEventId, userText, context: ctx, mode: live ? 'auto' : 'shadow' };
  }

  /**
   * Эрсдэлийн дохио / бодлогын шалгалтын оролт = `userText` + хариулаагүй мессежүүдийн БҮТЭН текст (таслалтгүй шахам — RISK_CHARS):
   * `riskTurns`-ийн өргөн хариулаагүй сүүл (unansweredTail `wide`: ажилтных ярианд явсан төлбөрийн төлөвийн мөр (`statusOnly`),
   * зөвхөн өөрийн багцад хариулсан захиалгын товчны / зургийн хариу (`readIds`) — тэдгээрийн ӨМНӨ үлдсэн мессежүүд ч; цонх дүүрэн бол
   * урт цонхоор — riskWindow), `turns`-ийн нарийн сүүл, энэ багцын мессежүүд ч (`batchText`). Бүтэн текст `userText`-тэй ижил
   * (ердийн богино яриа) бол `userText` хэвээр. ЗӨВХӨН кодын шалгалтад (дохио, бодлогын шалгалт — policy.js decideReply, латин бичвэр
   * `foreign_script` г.м., шилжүүлгийн текстийн сэдэв) — Claude-ийн оролт (buildSocialRequest), ноорогийн `userText`, зардал
   * өөрчлөгдөхгүй.
   */
  const riskInput = (userText, turns, riskTurns = turns, batchText = []) => {
    // Таслалтгүй шахам (RISK_CHARS): анхдагч «эхний 2000 тэмдэгт» таслалт урт цонхтой хамт хуучин урт мессежүүдийн ард бичсэн
    // эрсдэлтэй мессежийг гээдэг байв (6-р шалгалт) — цонхонд багтсан хариулаагүй мессеж БҮР эрсдэлийн шалгалтад орно.
    // 2026-12-12 (эзэмшигчийн шийдвэр): ердийн ярианд ч — нэг удаад 2000 тэмдэгтээс урт бичсэн бол (урт мессеж, олон мессеж)
    // `userText`-ийн тасалсан хэсэгт (ихэвчлэн сүүлийн хэсэгт) бичсэн «нүүр хавдаад байна» шалгалтгүй үлддэг байв
    const narrow = unansweredUserText(turns, { max: RISK_CHARS });
    const wide = unansweredTail(riskTurns, { wide: true }).texts.join('\n').slice(0, RISK_CHARS);
    const tail = wide.length > narrow.length ? wide : narrow;
    // Түүхийн сүүлд ороогүй багцын мессеж (дараалал алдагдаж хоцорч ирсэн — baseDraft-тай ижил дүрэм)
    const extra = (Array.isArray(batchText) ? batchText : []).filter((x) => typeof x === 'string' && x && !tail.includes(x));
    const full = [...extra, tail].filter(Boolean).join('\n');
    // `userText` (энэ багц) + БҮТЭН текст байгаа дарааллаараа — зөвхөн НЭМЭГДЭНЭ (давхардал дохио хайхад саадгүй; таслалтаар хуваагдсан
    // үг ч, төлөвийн мөрийн хоёр талд хуваагдсан өгүүлбэр ч бүтнээрээ үлдэнэ): өмнө шилжүүлдэг байсан мессеж одоо ч шилжинэ
    return full === userText ? userText : [userText, full].filter(Boolean).join('\n');
  };
  /**
   * Эрсдэлийн шалгалтын мөрүүд: TAIL_TURNS-ийн цонх дүүрэн БӨГӨӨД өргөн хариулаагүй сүүл цонхны эхэнд хүртэл үргэлжилсэн (ажилтан /
   * ботын бүтэн хариуд хүрээгүй) бол урт цонх (RISK_TURNS) — 10-аас олон хариулаагүй мессеж, товч дарсан / төлбөрийн төлөвийн мөрүүд
   * цонхыг дүүргэж өмнөх хариулаагүй мессежийг гаргадаг байв (5-р шалгалт). Сүүл цонх дотор хаагдсан бол урт цонх ижил үр дүн өгнө —
   * нэмэлт уншилтгүй (ердийн хариу). ЗӨВХӨН амьд ярианд: сүүдэр ярианд ботын мөр бичигддэггүй тул сүүл ажилтны хариу хүртэл үргэлж
   * нээлттэй — урт уншилт ноорог бүрд (+110 read) явж, сүүдрийн шилжүүлэлтийн тоог амьд горимд байхгүй шалтгаанаар өсгөдөг (аудит 12-12)
   */
  const riskWindow = async (psidHash, turns, live) => (live === true && turns.length >= TAIL_TURNS && unansweredTail(turns, { wide: true }).open ? store.recentTurns(psidHash, RISK_TURNS) : turns);
  /**
   * Захиалгын товчны / зургийн хариу (LLM-гүй) — ЗӨВХӨН энэ багцын мессежүүдэд (`batchIds`) хариулсан. Түүнээс ӨМНӨ хариулаагүй мессеж
   * байвал (эсвэл цонх дүүрэн, сүүл нээлттэй — цонхны цаана байж болзошгүй) ботын мөрт `readIds` тэмдэглүүлнэ (outbound.js): дараагийн
   * AI-ийн хариу тэр мессежүүдийг эрсдэлийн шалгалтад заавал уншина. Эс бөгөөс (өмнөх бүгд хариулагдсан) — бүтэн хариу (хуучнаар).
   * `unreadIds` — урсгал УНШИЛГҮЙ залгисан бичвэр (engine `unread`): «хариулсан»-д орохгүй, мөр заавал тунгалаг (хоосон `readIds` ч —
   * эс бөгөөс бүтэн хариу болж тэр бичвэрийг нууна; аудит 12-12)
   * @returns {string[]|null}
   */
  const readsFor = (turns, batchIds, unreadIds = []) => {
    const all = (Array.isArray(batchIds) ? batchIds : []).filter((x) => typeof x === 'string' && x);
    const unread = new Set(Array.isArray(unreadIds) ? unreadIds : []);
    const ids = all.filter((x) => !unread.has(x));
    if (ids.length < all.length) return ids;
    if (!ids.length) return null;
    const before = unansweredTail(turns, { wide: true, handled: ids });
    return before.texts.length > 0 || (before.open && turns.length >= TAIL_TURNS) ? ids : null;
  };

  const dateOf = (v) => (v instanceof Date && !Number.isNaN(v.getTime()) ? v : null);
  /**
   * AI тодруулга залгах эсэх. Амьд ярианд — бот энэ ярианд сүүлд ЖИНХЭНЭЭР илгээсэн мөчөөс (thread.lastBotSentAt; ажилтан
   * оролцсон бол pipeline түүнийг арилгадаг → хүнээс буцахад дахин танилцуулна). Сүүдэрт — загварчилсан мөчөөс (хуучнаар).
   */
  const disclose = (thread, live) => needsDisclosure({ lastBotAt: dateOf(live ? thread?.lastBotSentAt : thread?.lastShadowBotAt), now: now(), returnedFromHuman: false });
  /** Загвар (handoff, яаралтай, зураг) текст: амьд ярианд ботын анхны мессеж бол «Би … AI туслах» гэж танилцуулна */
  const templateText = (tpl, thread, live) => (live ? handoffMessage(tpl, { clinicName: CLINIC.name, withDisclosure: disclose(thread, true) }) : tpl);
  /** Илгээх санал (зөвхөн амьд ярианд, зөвхөн илгээж болох чиглэлд) — pipeline → outbound.js */
  const sendFor = (live, route, text, kind = route === 'handoff' ? 'handoff' : 'reply', userText = '', extraQuick = []) => {
    if (!live || !text || (route !== 'auto_candidate' && route !== 'handoff')) return null;
    // AI-ийн хариуг эрсдэлийн шалгалт хийгдээгүй (хоосон) хэрэглэгчийн текст дээр хэзээ ч илгээхгүй
    if (kind === 'reply' && !String(userText).trim()) return null;
    // extraQuick — чатаар цаг захиалах товч («Цаг захиалах» / «Захиалга руу буцах»); зөвхөн AI-ийн хариунд
    return { kind, text, quickReplies: kind === 'reply' ? [...extraQuick.map((q) => ({ ...q })), { ...HUMAN_QUICK_REPLY }] : [] };
  };
  /**
   * Захиалгын алхмын мессежийн quick reply-ийн СҮҮЛД «Ажилтантай ярих» товч нэмнэ. Нэмэхгүй (мессеж хэвээр): ажилтанд
   * шилжүүлэх мессеж, товчтой загвар (төлбөрийн холбоос), Meta-ийн дээд тоонд (13) хүрсэн цэс, товч аль хэдийн байгаа
   * (давхардуулахгүй) — энэ нэмэлтээс болж мессеж хэзээ ч буруу хэлбэртэй болохгүй (meta-send.js buildMessage).
   */
  const withHumanQuick = (flow) => {
    const qr = flow.quickReplies ?? [];
    if (flow.handoff || flow.buttons || qr.length >= QUICK_REPLY_MAX || qr.some((q) => q?.payload === HUMAN_QUICK_REPLY.payload)) return flow;
    return { ...flow, quickReplies: [...qr, { ...HUMAN_QUICK_REPLY }] };
  };
  /**
   * Захиалгын алхмын текст: илгээх (`text`) ба хадгалагдах (`stored` — үйлчлүүлэгчийн нэргүй) хувилбар, ердийн тодруулгын
   * дүрмээр. Товчтой загварт тодруулга багтахгүй бол (≤ 640) тодруулгагүй — буруу хэлбэр мессежийг бүхэлд нь унагана.
   * `quickReplies` — ИЛГЭЭГДЭХ товчнууд: танилцуулгын мөртэй явах мессежид (ярианы эхний ботын мессеж, 24 цагийн завсар,
   * ажилтнаас буцсан) «Ажилтантай ярих» товч нэмэгдэнэ (withHumanQuick). Танилцуулга нэг мөр болсноос хойш (2026-12-01)
   * «Цаг захиалмаар байна» гэж эхэлсэн ярианы эхний мессежид ажилтанд хүрэх зам заасан үг ч, товч ч үлдээгүй байсан
   * (эзэмшигч 2026-12-01). Танилцуулгагүй алхмын мессеж хэвээр — зөвхөн өөрийн товчнууд.
   * `plain` — яриа ажилтных үеийн төлбөрийн төлөвийн хариу: «Ажилтантай ярих» товч нэмэхгүй (ажилтан аль хэдийн энэ ярианд).
   */
  const flowTexts = (flow, thread, plain = false) => {
    let withDisclosure = disclose(thread, true);
    const compose = (body) => composeBotReply(body, { clinicName: CLINIC.name, withDisclosure });
    if (withDisclosure && flow.buttons && compose(flow.text).length > BUTTON_TEXT_MAX) withDisclosure = false;
    return { text: compose(flow.text), stored: compose(flow.storeText ?? flow.text), quickReplies: (withDisclosure && !plain ? withHumanQuick(flow) : flow).quickReplies ?? [] };
  };
  /** `kind` — илгээх төрлийг дуудагч заасан (ажилтных ярианд: 'pay' — буцаан олголтын мэдэгдэл ч ярианы төлвийг хөндөхгүй) */
  // «Сул өдөр → сайт»-ын алхам (engine site* — `sendKind: 'site'`) өөрийн хаалттай төрлөөр (outbound.js siteHandoffLive) — чатын
  // захиалгын 'booking' болж хэзээ ч явахгүй (тэр нь энэ горимд 'booking_off')
  const flowSend = (flow, t, kind = null) => ({
    kind: kind ?? (flow.handoff ? 'handoff' : flow.sendKind === 'site' ? 'site' : 'booking'), text: t.text, ...(t.stored !== t.text ? { storeText: t.stored } : {}),
    quickReplies: t.quickReplies, ...(flow.buttons ? { buttons: flow.buttons } : {}), onSent: flow.onSent ?? {},
  });
  /** Ноорогт бичих товчны гарчгууд = ИЛГЭЭГДЭХ товчнууд (утасны товч гарчиггүй — Meta өөрөө тавина) */
  const flowQuickTitles = (t) => t.quickReplies.map((q) => String(q?.title ?? 'Утасны дугаараа илгээх')).slice(0, QUICK_REPLY_MAX);

  /**
   * Мэдлэг + яриа → Claude → бодлого → ноорогийн талбарууд (replyDraft ба testDraft хуваалцана).
   * `benign` — ажилтанд шилжүүлсэн шалтгаан гэмгүй эсэх (benignHandoff; AI-ийн өөрийн сэдвийг ноорогт хадгалахгүй тул талбараас гадуур).
   * @returns {Promise<{ status: 'error', code: string, reason: string|null, retry: boolean, run: object }
   *   | { status: 'ok'|'fallback', fields: Record<string, any>, run: object, benign?: boolean }>}
   */
  async function generate({ k, turns, userText, thread, mode, runBase, t0 = Date.now(), live = false }) {
    const signals = detectRiskSignals(userText);
    const req = buildSocialRequest({ catalog: k.catalog, examples: k.examples, turns });
    const result = await callClaude(req);
    const u = result.usage || {};
    const run = {
      ...runBase,
      model: result.model,
      status: result.status === 'ok' ? 'ok' : result.status,
      errorCode: result.status === 'error' ? result.code : null,
      // Шалтгааны ТҮЛХҮҮР (claude-errors.js: credit_low, spend_limit, auth…) — admin-д ойлгомжтой тайлбар болно; мессеж биш
      errorReason: result.status === 'error' ? reasonKey(result.reason) : null,
      refusalCategory: result.status === 'refusal' ? result.category ?? null : null,
      inputTokens: Number(u.input_tokens) || 0,
      outputTokens: Number(u.output_tokens) || 0,
      cacheReadTokens: Number(u.cache_read_input_tokens) || 0,
      cacheWriteTokens: Number(u.cache_creation_input_tokens) || 0,
      costMicroUsd: costMicroUsd(result.model, result.usage),
      billable: Boolean(result.usage),
      durationMs: Date.now() - t0,
      context: req.context,
    };
    if (result.status === 'error') return { status: 'error', code: result.code, reason: run.errorReason, retry: shouldRetry(result.code, run.errorReason), run };

    const proposal = result.status === 'ok' ? parseProposal(result.text) : null;
    if (!proposal) {
      const reason = result.status === 'refusal' ? 'refusal' : 'invalid_output';
      const tpl = templateFor(resolveIntent('other', signals), signals, k.phone, userText);
      return {
        status: 'fallback',
        run,
        fields: { route: 'handoff', intent: 'other', signals, reasons: [reason], lint: [], sourceIds: [], reply: '', templateReply: tpl.text, templateKey: tpl.key, wouldSend: templateText(tpl.text, thread, live), link: null, contact: null, quickReplies: [], confidence: null, aiReason: '', model: result.model, promptVersion: SOCIAL_PROMPT_VERSION },
      };
    }

    const { catalog } = k;
    // Латин үсэгтэй каталогийн асуулт («TCA Peel une hed ve», «TCA Peel-ийн үнэ хэд вэ»): AI-ийн текстийн ОРОНД каталогаас КОД бүтээсэн
    // загвар (policy.js decideReplyWithCatalog) — `sent` = шалгагдсан санал; доор ЗӨВХӨН түүний хариуг илгээнэ / хадгална.
    // `flowOnly` — холимог «цаг захиалах» хүсэлт: шийдвэр ажилтанд хэвээр, replyDraft ЗӨВХӨН захиалгын урсгалын алхмаар орлуулж болно
    const { decision, proposal: sent, constrained, flowOnly } = decideReplyWithCatalog({
      mode,
      conversationState: thread?.state === 'human' || thread?.state === 'paused' ? thread.state : 'bot',
      userText,
      proposal,
      knownSourceIds: catalog.facts.map((f) => f.id),
      allowedAmounts: catalog.allowedAmounts,
      allowedPercents: catalog.allowedPercents,
      knownNumbers: catalog.knownNumbers,
      knowledgeText: catalog.knowledgeText,
      // Дүн, хувь, хөнгөлөлт — ЗӨВХӨН иш татсан баримтаас (policy.js citedAllowance)
      facts: catalog.facts,
      // Үйлчилгээ / багцын бүтэцтэй мөр — латин бичвэрийн хил, каталогийн загвар хариу (policy.js scriptCheck, latin-catalog.js)
      catalogRows: catalog.catalogRows,
    });
    const sendable = decision.route === 'auto_candidate' || decision.route === 'draft';
    const slug = slugForSources(decision.sourceIds, pages);
    const link = sendable && LINK_INTENTS.has(decision.intent) ? bookingUrl(slug ?? undefined, pages.map((p) => p.slug)) : null;
    // Утас/имэйл асуусан бол «Холбоо барих» мөр (prompt-ийн 6-р дүрэм: LLM бичихгүй, систем нэмнэ)
    // Сэдэв нь contact, ЭСВЭЛ хариу «contact» баримтыг иш татсан («Хаяг, утсаа хэлээч» → location + contact): баримт нь
    // «систем доор нэмнэ» гэж амладаг тул амласан бол заавал нэмнэ (шалгалт: зөвхөн сэдвээр шалгахад хоосон амлалт үлддэг байв)
    const wantsContact = decision.intent === CONTACT_INTENT || decision.sourceIds.includes(CONTACT_FACT);
    const contact = sendable && wantsContact ? contactLine({ phone: k.phone, email: k.email }) : '';
    const tpl = decision.route === 'handoff' ? templateFor(decision.intent, decision.signals, k.phone, userText, proposal.intent) : null;
    const templateReply = tpl ? tpl.text : null;
    let wouldSend = null;
    if (decision.route === 'auto_candidate') {
      const body = [sent.reply, contact, link ? `Цаг захиалах: ${link}` : ''].filter(Boolean).join('\n\n');
      wouldSend = composeBotReply(body, { clinicName: CLINIC.name, withDisclosure: disclose(thread, live) });
    } else if (decision.route === 'handoff') {
      wouldSend = templateText(templateReply, thread, live);
    }
    const fields = {
        route: decision.route,
        intent: decision.intent,
        signals: decision.signals,
        reasons: decision.reasons,
        lint: decision.lint.map((l) => ({ code: l.code, severity: l.severity, match: String(l.match ?? '').slice(0, 80) })),
        sourceIds: decision.sourceIds,
        reply: sent.reply,
        // Каталогийн загвар хариу явсан бол: тэмдэг + AI-ийн анхны (ИЛГЭЭГДЭЭГҮЙ) текст — admin-д хянахад
        ...(constrained ? { replySource: 'latin_catalog', aiReply: proposal.reply } : {}),
        templateReply,
        templateKey: tpl ? tpl.key : null,
        wouldSend,
        link,
        // Код нэмсэн «Холбоо барих» мөр (үгүй бол null) — admin-д ил: LLM биш, систем бичсэн
        contact: contact || null,
        humanReason: proposal.human_reason,
        quickReplies: proposal.quick_replies,
        confidence: roundConf(proposal.confidence),
        aiReason: proposal.reason,
        model: result.model,
        promptVersion: SOCIAL_PROMPT_VERSION,
    };
    return { status: 'ok', run, fields, benign: benignHandoff(fields, proposal.intent), ...(flowOnly ? { flowOnly: true } : {}) };
  }

  return {
    /**
     * Зураг/видео/дуу л ирсэн — LLM-гүй загвар ноорог. Амьд ярианд `send` (зургийн загвар хариу) буцаана; зөвхөн стикер
     * (👍) бол илгээхгүй, ажилтанд шилжүүлэхгүй (`quiet`). Текстэд эмнэлгийн утас (мэдлэгээс; уншиж чадаагүй бол сайтын тогтмол).
     * Зураг + текст нэг багцад ирвэл энд биш — AI-ийн замаар (текстийн дохио, сэдвээр).
     * `note` — чатаар цаг захиалах урсгалын дундуур ирсэн (хоёр дахь) файл: загвар текстийн ДООР захиалгын тухай нэг мөр
     * ('pay' = захиалга, «Төлбөр шалгах» товч хэвээр; 'unfinished' = захиалга дуусаагүй үлдлээ) — захиалга чимээгүй алга болохгүй.
     * `batchIds` — энэ багцын хариулах мессежүүд (pipeline): загвар хариу ЗӨВХӨН тэдэнд хариулсан (readsFor → `send.readIds`).
     * @param {{ psidHash: string, replyToEventId: string, eventStatus?: Record<string, string>, thread?: Record<string, any>|null,
     *   live?: boolean, stickerOnly?: boolean, note?: 'pay'|'pay_late'|'unfinished'|null, batchIds?: string[] }} input   pay_late — цаг хадгалах хугацаа дууссан
     */
    async mediaDraft({ psidHash, replyToEventId, eventStatus, thread = null, live = false, stickerOnly = false, note = null, batchIds = [] }) {
      const [turns, clinicPhone] = await Promise.all([store.recentTurns(psidHash, TAIL_TURNS), clinicPhoneOrDefault()]);
      const quiet = Boolean(live && stickerOnly);
      const tpl = handoffTemplate('media', clinicPhone);
      const extra = !live || quiet ? '' : note === 'pay' ? payKeptNote : note === 'pay_late' ? payLateNote : note === 'unfinished' ? unfinishedNote(bookingUrl()) : '';
      const wouldSend = [templateText(tpl, thread, live), extra].filter(Boolean).join('\n\n');
      const saved = await store.saveDraftEx({
        replyToEventId,
        eventStatus,
        draft: withLabels({
          ...baseDraft(psidHash, replyToEventId, turns, live),
          route: 'handoff', intent: 'media', signals: [], reasons: ['media'], lint: [], sourceIds: [],
          reply: '', templateReply: tpl, templateKey: 'media', wouldSend, link: null, contact: null, quickReplies: [],
          confidence: null, aiReason: '', model: null, promptVersion: SOCIAL_PROMPT_VERSION,
          ...(quiet ? { sendStatus: 'skipped', sendReason: 'sticker' } : {}),
        }),
        run: null,
      });
      // (`payTextOk` ҮГҮЙ: зураг / файлыг хэн ч үзээгүй — түүний ард «төлчихлөө» бичвэрт бот хариулахгүй; «Төлбөр шалгах» товч хэвээр)
      const send = saved.created && !quiet ? sendFor(live, 'handoff', wouldSend, 'media') : null;
      const readIds = send ? readsFor(turns, batchIds) : null;
      return { route: 'handoff', finalized: true, draftId: saved.draftId, quiet, send: send && readIds ? { ...send, readIds } : send };
    },

    /**
     * Чатаар цаг захиалах алхам (booking/engine.js-ийн үр дүн `flow`) — LLM-гүй ноорог. Илгээх санал = `send` (kind
     * 'booking'; буцаан олголт г.м. ажилтанд шилжих бол 'handoff'); жинхэнэ илгээлт pipeline → sendGuarded.
     * Ноорогт ХАДГАЛАГДАХ хувилбар (нэрийг «[нэр]» болгосон) бичигдэнэ; AI-ийн ноорогийн тоо, үнэлгээнд тооцогдохгүй.
     * Танилцуулгын мөртэй явах мессежид «Ажилтантай ярих» товч нэмэгдэнэ (flowTexts) — ноорогийн `quickReplies` = илгээгдэх товчнууд.
     * `media` — алхмын дунд зураг / файл ирсэн (сануулга + алхам): ноорогт тэмдэглэнэ (`flow.media`, шалтгаан «media») — admin-ий
     * «Ажилтанд шилжүүлэх» шүүлтэд харагдана (зургийг хүн үзэх ёстой). `kind: 'pay'` — яриа ажилтных үеийн төлбөрийн төлөвийн
     * хариу: илгээх төрөл 'pay' (outbound.js зөвхөн энэ төрлийг ажилтных ярианд зөвшөөрнө), «Ажилтантай ярих» товчгүй.
     * `batchIds` — энэ багцын хариулах мессежүүд (pipeline): алхмын хариу ЗӨВХӨН тэдэнд хариулсан — engine зөвхөн тэдний эрсдэлийг
     * шалгасан (readsFor → `send.readIds`; 'pay'-д үгүй — тэр мөр аль хэдийн statusOnly). `unreadIds` — урсгал уншилгүй залгисан
     * бичвэр (engine `unread`): хариулсанд тооцогдохгүй, мөр тунгалаг.
     * @param {{ psidHash: string, replyToEventId: string, eventStatus?: Record<string, string>, thread?: Record<string, any>|null,
     *   flow: { step: string, text: string, storeText?: string, quickReplies?: object[], buttons?: object[], handoff?: boolean,
     *     onSent?: Record<string, any>, maskEventIds?: string[], why?: string }, media?: boolean, kind?: 'pay'|null, batchIds?: string[],
     *   unreadIds?: string[] }} input
     */
    async flowDraft({ psidHash, replyToEventId, eventStatus, thread = null, flow, media = false, kind = null, batchIds = [], unreadIds = [] }) {
      const turns = await store.recentTurns(psidHash, TAIL_TURNS);
      const base = baseDraft(psidHash, replyToEventId, turns, true);
      // Зураг / файлын сануулга «Ажилтантай ярих» гэж бичихийг заадаг — нэг товшилтоор хүрэх товчийг ч нэмнэ (багтвал;
      // товчтой загвар, ажилтанд шилжүүлэх мессежид үгүй — withHumanQuick)
      const shown = media ? withHumanQuick(flow) : flow;
      const t = flowTexts(shown, thread, kind === 'pay');
      const route = flow.handoff ? 'handoff' : 'auto_candidate';
      const saved = await store.saveDraftEx({
        replyToEventId,
        eventStatus,
        draft: withLabels({
          ...base,
          // Нэрээ бичсэн мөр: ноорогт ч нэр үлдэхгүй (pipeline мессежийн мөрийг аль хэдийн нууцалсан — давхар хамгаалалт)
          ...(flow.maskEventIds?.length ? { userText: '[нэр]', context: base.context.map((c, i, a) => (i === a.length - 1 && c.role === 'user' ? { ...c, text: '[нэр]' } : c)) } : {}),
          // `flow.why` — урсгалын ажилтанд шилжүүлсэн шалтгаан (тогтмол код: name_not_taken, text_truncated), бичвэр биш
          route, intent: 'booking', signals: [], reasons: ['booking_flow', ...(media ? ['media'] : []), ...(FLOW_WHY.has(flow.why) ? [flow.why] : [])], lint: [], sourceIds: [],
          reply: '', templateReply: null, templateKey: null, wouldSend: t.stored, link: null, contact: null,
          quickReplies: flowQuickTitles(t),
          confidence: null, aiReason: '', model: null, promptVersion: FLOW_PROMPT_VERSION, flow: { step: String(flow.step), ...(media ? { media: true } : {}) },
        }),
        run: null,
      });
      const readIds = saved.created && kind !== 'pay' ? readsFor(turns, batchIds, unreadIds) : null;
      return { route, finalized: true, draftId: saved.draftId, send: saved.created ? { ...flowSend(shown, t, kind), ...(readIds ? { readIds } : {}) } : null };
    },

    /**
     * Хэрэглэгчийн текстэд ноорог бичнэ. eventStatus-ийг ноорогтой НЭГ commit-д дуусгана (finalized: true).
     * Түр зуурын Claude алдаа (timeout, 429, 5xx) → { retry: true } — pipeline event-ийг дахин оролдоно.
     * `live` (амьд яриа) үед буцаах `send` = илгээх санал (auto_candidate → AI-ийн хариу; handoff → загвар текст; бусад → null).
     * Ноорог энэ дуудлагаар ШИНЭЭР үүсээгүй бол `send` = null (хадгалсан ноорогоос өөр текст явахгүй).
     * @param {{ psidHash: string, replyToEventId: string, thread: Record<string, any>, eventStatus?: Record<string, string>,
     *   live?: boolean, batchText?: string[] }} input   batchText — энэ багцын хэрэглэгчийн мессежүүд (эрсдэлийн шалгалтад)
     */
    // flow — чатаар цаг захиалах hook ({ active, start(ubServiceId), resume() }; pipeline өгнө, зөвхөн захиалга асаалттай амьд
    // ярианд): AI «цаг захиалах» гэж ангилсан аюулгүй хариуны ОРОНД урсгалын алхам илгээнэ. Байхгүй бол бүх зүйл хуучнаар.
    async replyDraft({ psidHash, replyToEventId, thread, eventStatus, live = false, batchText = [], flow = null }) {
      const settings = await store.readSettings();
      if (!settings.active) return { skipped: 'inactive', finalized: false };
      const t0 = Date.now();
      const month = ubMonth(now());
      const runBase = { kind: 'messenger_reply', model: MESSENGER_MODEL, promptVersion: SOCIAL_PROMPT_VERSION, threadId: psidHash };

      if (!anthropicConfigured(env)) {
        await store.saveDraft({ draft: null, run: { ...runBase, status: 'not_configured', billable: false, durationMs: 0 }, month, eventStatus });
        return { skipped: 'not_configured', finalized: true };
      }

      const [turns, k, usage] = await Promise.all([
        store.recentTurns(psidHash, TAIL_TURNS),
        knowledge.load(),
        store.readUsage(month),
      ]);
      const base = baseDraft(psidHash, replyToEventId, turns, live, batchText);
      // Эрсдэлийн шалгалтын оролт: ажилтных ярианд явсан төлбөрийн төлөвийн мөр (`statusOnly`), өөрийн багцад л хариулсан захиалгын
      // товчны / зургийн хариу (`readIds`) — тэдгээрийн ӨМНӨХ хариулаагүй мессежүүд ч орно; хариулаагүй мессежүүд БҮТНЭЭРЭЭ (2000
      // тэмдэгтийн таслалтгүй — ноорогийн `userText`, төлбөрийн ярианы шалгалт хуучнаар). Хариулаагүй сүүл 10 мөрийн цонхны эхэнд
      // хүртэл үргэлжилсэн бол урт цонх (riskWindow)
      const riskTurns = await riskWindow(psidHash, turns, live);
      const riskText = riskInput(base.userText, turns, riskTurns, batchText);
      const signals = detectRiskSignals(riskText);

      // Сарын хязгаар: LLM-гүй, ажилтанд
      if (capReached(usage, settings)) {
        const tpl = templateFor(resolveIntent('other', signals), signals, k.phone, riskText);
        const wouldSend = templateText(tpl.text, thread, live);
        const saved = await store.saveDraftEx({
          draft: withLabels({ ...base, route: 'handoff', intent: 'other', signals, reasons: ['cap_reached'], lint: [], sourceIds: [], reply: '', templateReply: tpl.text, templateKey: tpl.key, wouldSend, link: null, contact: null, quickReplies: [], confidence: null, aiReason: '', model: null, promptVersion: SOCIAL_PROMPT_VERSION }),
          run: { ...runBase, status: 'cap', billable: false, durationMs: 0 },
          month,
          replyToEventId,
          eventStatus,
        });
        return { route: 'handoff', reason: 'cap_reached', finalized: true, draftId: saved.draftId, send: saved.created ? sendFor(live, 'handoff', wouldSend) : null };
      }

      const g = await generate({ k, turns, userText: riskText, thread, mode: settings.mode, runBase, t0, live });
      if (g.status === 'error') {
        // Ноорог бичихгүй — бүртгэл + статус. Түр зуурын алдаа бол event pending үлдэж дахин оролдоно (MAX_ATTEMPTS).
        // retryable — хямралын «дараалсан алдаа»-нд тоологдохгүй (crisis.js)
        const run = { ...g.run, retryable: Boolean(g.retry) };
        await store.saveDraft({ draft: null, run, month, eventStatus: g.retry ? null : eventStatus });
        await store.patchStatus({ lastError: { code: String(g.code).slice(0, 40), ...errorKeys({ reason: g.reason }), at: now() } }).catch(() => {});
        log(`[messenger] Claude алдаа: ${g.code}`);
        await afterRun(run);
        return { error: g.code, reason: g.reason, retry: g.retry, finalized: !g.retry };
      }
      // Чатаар цаг захиалах: AI-ийн АЮУЛГҮЙ (auto_candidate) «цаг захиалах» хариуны оронд урсгалын алхам — шинээр эхлүүлэх
      // (иш татсан ганц үйлчилгээг сануулгаар) эсвэл идэвхтэй урсгалын одоогийн алхам. Болохгүй бол (UB унасан, хугацаа бага)
      // хуучнаар: AI-ийн хариу + сайтын холбоос.
      const asked = Boolean(String(base.userText).trim());
      const bookingReply = Boolean(flow) && live && g.status === 'ok' && g.fields.route === 'auto_candidate';
      // Холимог «цаг захиалах» хүсэлт («TCA Peel-д цаг авъя» — policy.js decideReplyWithCatalog `flowOnly`): шийдвэр = ажилтанд
      // (`foreign_script`); ЗӨВХӨН урсгалын (кодын) алхам эхэлж / үргэлжилбэл түүнийг илгээнэ — AI-ийн текст, сайтын холбоос, заавар
      // хэзээ ч биш (bookingReply-гийн hint / товч энд хамаарахгүй). Урсгал эхэлж чадахгүй бол ажилтанд хэвээр. «Сул өдөр → сайт» горимд
      // энэ нь тэр горимын урсгалын өөрийн «site» алхам (кодын өдрийн холбоостой — flowSend 'site', outbound siteHandoffLive).
      const scriptFlow = Boolean(flow) && live && g.status === 'ok' && g.flowOnly === true && g.fields.route === 'handoff';
      // «сул цаг байна уу»: AI сул цагийг мэдэхгүй тул ажилтанд өгөх гэсэн (SOFT_HANDOFF-ийн тайлбар) — урсгал өөрөө харуулна.
      // Урсгал эхэлж / үргэлжилж чадахгүй бол хуучнаар ажилтанд.
      const soft = Boolean(flow) && live && asked && g.status === 'ok' && g.fields.route === 'handoff' && g.fields.intent === 'booking'
        && g.fields.signals.length === 0 && g.fields.reasons.length > 0 && g.fields.reasons.every((r) => SOFT_HANDOFF.has(r));
      // AI шалтгаанаа ӨӨРӨӨ «сул цагийн мэдээлэл л дутуу» гэж хэлсэн (needs_human=true + human_reason) БА авсан цагийн яриа биш
      const availOnly = g.fields.humanReason === 'no_availability' && !isExistingBookingTalk(base.userText);
      // Төлбөр хүлээж буй алхамд (hold амьд): зөвхөн төлбөр хийсэн / шалгуулах яриа («төлчихлөө», «баталгаажсан уу») → төлбөрийг
      // шалгаж хариулна — AI «эрсдэл» гэсэн бол үгүй; бусад асуулт ажилтанд (алхмыг давтаж «төл» гэхгүй). Hold дууссан бол
      // (төлөв 24 цаг хадгалагддаг) «сул цаг байна уу» → «цаг чөлөөлөгдлөө, дахин захиална уу» гэсэн урсгалын хариу.
      const softBooking = soft && (flow.active && flow.step === 'pay'
        ? (isPaymentTalk(base.userText) && g.fields.humanReason !== 'risk') || (flow.holdLive === false && availOnly)
        : availOnly);
      let fs = null;
      if ((bookingReply || softBooking || scriptFlow) && g.fields.intent === 'booking' && asked) {
        fs = flow.active ? await flow.resume() : await flow.start(ubIdFor(g.fields.sourceIds, k.ubIds));
        if (fs && (fs.type !== 'reply' || fs.handoff)) fs = null;
        if (fs && softBooking) {
          // Шинээр эхэлсэн: асуултын хариу болж уншигдах танилцуулга + буруу таарсан үеийн гарц. Идэвхтэй урсгал: алхмыг
          // чимээгүй давтахгүй — ажилтанд хүрэх замыг нэрлэнэ (төлөгдсөн / дууссан төлбөрийн хариунд хэрэггүй: товчгүй, «Ажилтантай ярих»-тай)
          // («Сул өдөр → сайт»-ын алхамд «шууд захиалах» гэж хэлэхгүй — чатаар цаг барихгүй)
          if (!flow.active) fs = withSuffix(withNotice(fs, fs.sendKind === 'site' ? NOTICE.siteAvailable : NOTICE.available), NOTICE.existingHelp);
          else if (fs.buttons || flow.step !== 'pay') fs = withSuffix(fs, NOTICE.askStaff);
          // «Ажилтантай ярих» товч — танилцуулгын мөргүй мессежид ч (танилцуулгатайд flowTexts нэмдэг; давхардахгүй)
          fs = withHumanQuick(fs);
        }
      }
      const ft = fs ? flowTexts(fs, thread) : null;
      // Чатаар захиалах боломжтой ярианд үнэ / үйлчилгээний хариуны доор сайтын холбоос БИШ — чат доторх товч руу заана
      // (холбоос хоёр өөр зам санал болгож, үйлчлүүлэгчийг чатаас гаргадаг байв): урсгал идэвхгүй бол «Цаг захиалах», идэвхтэй
      // бол «Захиалга руу буцах». «цаг захиалах» сэдэв энд орохгүй: тэнд урсгал эхэлж ЧАДААГҮЙ тул сайтын холбоос хэвээр.
      // AI-ийн хариу өөрөө «доорх холбоосоор» гэж дурдсан бол (prompt-ийн 6-р дүрэм: «систем холбоос нэмнэ») холбоосыг хэвээр үлдээнэ
      const hint = !fs && bookingReply && Boolean(g.fields.link) && g.fields.intent !== 'booking' && !/холбоос|линк/iu.test(String(g.fields.reply))
        ? (flow.active ? (flow.site ? SITE_RESUME_HINT : CHAT_RESUME_HINT) : CHAT_BOOK_HINT) : '';
      const fields = fs
        // quickReplies — AI-ийн санал болгосон шошго БИШ, илгээгдэх алхмын товчнууд (flowDraft-тай ижил: ноорог = явсан мессеж)
        ? { ...g.fields, route: 'auto_candidate', templateReply: null, templateKey: null, wouldSend: ft.stored, link: null, quickReplies: flowQuickTitles(ft), flowStart: true,
          ...(softBooking ? { reasons: ['booking_flow'], softStart: true } : scriptFlow ? { reasons: ['booking_flow'], scriptFlow: true } : {}) }
        : hint
          ? { ...g.fields, link: null, wouldSend: composeBotReply([g.fields.reply, g.fields.contact, hint].filter(Boolean).join('\n\n'), { clinicName: CLINIC.name, withDisclosure: disclose(thread, live) }) }
          : g.fields;
      const saved = await store.saveDraftEx({ draft: withLabels({ ...base, ...fields }), run: g.run, month, replyToEventId, eventStatus });
      await afterRun(g.run);
      if (fs) {
        return { route: fields.route, finalized: true, draftId: saved.draftId, send: saved.created ? flowSend(fs, ft) : null, threadFields: fs.always ?? {} };
      }
      // Ердийн хариуны доор: идэвхтэй урсгал руу буцах, эсвэл үнэ/үйлчилгээний хариунд «Цаг захиалах» товч
      const extraQuick = bookingReply ? (flow.active ? [RESUME_QR] : LINK_INTENTS.has(g.fields.intent) ? [BOOK_QR] : []) : [];
      const send = saved.created ? sendFor(live, fields.route, fields.wouldSend, undefined, base.userText, extraQuick) : null;
      if (g.status === 'fallback') return { route: 'handoff', reason: g.fields.reasons[0], finalized: true, draftId: saved.draftId, send };
      return { route: g.fields.route, simulatedBot: g.fields.route === 'auto_candidate', finalized: true, draftId: saved.draftId, send, ...(g.benign === true ? { payTextOk: true } : {}) };
    },

    /**
     * LLM-гүй «ажилтанд шилжүүлэх» ноорог — АМЬД ярианд AI хариулж чадаагүй үед (Claude-ийн алдаа, ярианы өдрийн хязгаар):
     * үйлчлүүлэгч чимээгүй орхигдохгүй, «ажилтанд дамжууллаа» мэдэгдэл авна (pipeline → sendGuarded), яриа хүнд шилжинэ.
     * Текстийг кодын дохиогоор сэдвээр сонгоно (жирэмсэн, гаж нөлөө…); мэдлэг (утас) уншиж чадаагүй бол сайтын тогтмол утас.
     * Ноорог аль хэдийн байсан бол `send` = null.
     * @param {{ psidHash: string, replyToEventId: string, eventStatus?: Record<string, string>, thread?: Record<string, any>|null,
     *   live?: boolean, reason: 'ai_error'|'thread_cap', batchText?: string[] }} input
     */
    async fallbackDraft({ psidHash, replyToEventId, eventStatus, thread = null, live = false, reason, batchText = [] }) {
      const turns = await store.recentTurns(psidHash, TAIL_TURNS);
      const base = baseDraft(psidHash, replyToEventId, turns, live, batchText);
      // Текстийг AI-ийн замтай ИЖИЛ эрсдэлийн оролтоор сонгоно (төлөвийн / товчны хариуны цаана, 10 мөрөөс цааш үлдсэн хариулаагүй
      // мессеж ч, 2000 тэмдэгтийн цаана бичсэн нь ч): яаралтай асуудалд «яаралтай» (103-тай) текст. Ноорогийн `userText` хуучнаар
      const riskText = riskInput(base.userText, turns, await riskWindow(psidHash, turns, live), batchText);
      const signals = detectRiskSignals(riskText);
      const tpl = templateFor(resolveIntent('other', signals), signals, await clinicPhoneOrDefault(), riskText);
      const wouldSend = templateText(tpl.text, thread, live);
      const saved = await store.saveDraftEx({
        draft: withLabels({ ...base, route: 'handoff', intent: 'other', signals, reasons: [reason], lint: [], sourceIds: [], reply: '', templateReply: tpl.text, templateKey: tpl.key, wouldSend, link: null, contact: null, quickReplies: [], confidence: null, aiReason: '', model: null, promptVersion: SOCIAL_PROMPT_VERSION }),
        run: null,
        replyToEventId,
        eventStatus,
      });
      return { route: 'handoff', reason, finalized: true, draftId: saved.draftId, send: saved.created ? sendFor(live, 'handoff', wouldSend) : null };
    },

    /**
     * Admin-ийн «Туршилтын асуулт» (api/_lib/admin-api.js): үйлдвэрлэлийн ИЖИЛ мэдлэг, prompt, Claude, бодлого — ноорог
     * бичихгүй, хэнд ч илгээхгүй. Хязгаар, тоологчийг дуудагч шалгаж бичнэ (store.saveAdminRun).
     * @param {{ k: Awaited<ReturnType<ReturnType<typeof import('./knowledge.js').createKnowledge>['load']>>, text?: string,
     *   turns?: { role: string, text: string }[], mode?: string, kind?: string }} input
     *   text — нэг мессеж; turns — олон мөрт яриа (eval). Аль аль нь НУУЦАЛСАН (redactChatText — ярианы мессежийнх шиг) байна.
     */
    async testDraft({ k, text, turns: given, mode = 'shadow', kind = 'admin_test' }) {
      const turns = given ? given.map((t) => ({ role: t.role, text: t.text, attachments: [] })) : [{ role: 'user', text, attachments: [] }];
      const userText = unansweredUserText(turns);
      const runBase = { kind, model: MESSENGER_MODEL, promptVersion: SOCIAL_PROMPT_VERSION, threadId: null };
      const g = await generate({ k, turns, userText, thread: null, mode, runBase });
      return g.status === 'error'
        ? { status: 'error', code: g.code, reason: g.reason, retryable: g.retry, run: g.run }
        : { status: g.status, draft: withLabels({ userText, ...g.fields }), run: g.run };
    },
  };
}
