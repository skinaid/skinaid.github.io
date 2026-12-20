/**
 * Messenger AI — бодлогын хөдөлгүүр. ЦЭВЭР модуль (import: ../guardrails.js, ./intents.js, ./latin-catalog.js).
 * Эх сурвалж: skinaid/ubbeauty@1a43c95c src/lib/social/policy.ts.
 * SkinAid-д өөрчилсөн: moneyMentions/percentMentions нь ../guardrails.js-ээс (₮ угтвар хэлбэрийг уншдаг);
 * allowedHosts-ийн анхдагч = www.skinaid.mn.
 *
 * LLM-ийн гаралт = САНАЛ. Илгээх, ноорог үлдээх, хүнд шилжүүлэх эсэхийг ЭНД код шийднэ:
 *   1. Ажилтан ярианд хариулж байвал (state human/paused) бот чимээгүй.
 *   2. Сэдэв (LLM эсвэл кодын дохио) эрсдэлтэй → хүнд. Кодын дохио LLM-ийн ангиллыг ДАРНА.
 *   2а. «Автомат» горимд код уншиж чадахгүй бичвэр (латин галиг, англи, бусад бичиг, кирилл үгэнд холилдсон латин үсэг) → хүнд:
 *       кодын дохио (2) зөвхөн кирилл үг таньдаг (scriptCheck). Хуучнаар: бүхэлдээ кирилл, аюулгүй мэнд; кирилл өгүүлбэр + ГАНЦ
 *       каталогийн мөрийн бүтэн латин нэр — кирилл үг бүр хаалттай жагсаалтаас, AI зөвхөн тэр мөрийг иш татсан бол
 *       (latin-catalog.js Б зам). ЦОР ГАНЦ латин үл хамаарал (latin-catalog.js А зам, decideReplyWithCatalog): бүхэлдээ латин,
 *       каталогийн ГАНЦ үйлчилгээг бүтэн нэрээр нь нэрлэсэн, код бүрэн ойлгосон үнэ / байгаа эсэхийн асуулт — хариу нь AI-ийн текст
 *       БИШ, каталогийн нэр + үнээс КОД бүтээсэн загвар. Доорх 3–6-ийн шалгалт AI-ийн хариунд ч, загварт ч хэвээр.
 *   3. AI итгэл бага, хариу хоосон, мэдлэгт байхгүй ₮/% дүн, валютгүй дүн («25,000-аар», «50 мянгаар»), мэдлэгт
 *      байхгүй хөнгөлөлт/үнэгүй/бэлэг/хувь → хүнд (үнэ, санал ЗӨВХӨН мэдлэгээс; SkinAid аудит 2026-11-25).
 *      `facts` өгвөл (агент үргэлж өгнө): дүн, хувь, хөнгөлөлтийн үг ЗӨВХӨН ИШ ТАТСАН (source_ids) баримтаас; үгүйсгэсэн
 *      өгүүлбэр («хөнгөлөлт байхгүй») хөнгөлөлтийг зөвшөөрөхгүй (аудит 2026-11-27: өөр баримтын дүн/үг бүх хариунд хүчинтэй
 *      байсан).
 *   4. Блоклох lint (баталгаа, эмчилгээний амлалт, PII, хувьсагч, 2000 тэмдэгт) → ноорог.
 *   5. Мэдээллийн сэдэвт мэдлэгийн иш байхгүй / мэдэгдэхгүй иш; иш шаардахгүй сэдэвт (мэнд, цаг захиалах) хэт урт
 *      хариу → ноорог.
 *   6. Prompt injection-ий оролдлого → ноорог (автомат хэзээ ч үгүй).
 *   7. Бусад → auto_candidate («автомат горимд явах байсан»).
 * Хүргэлт (`delivery`): «Автомат» горимд auto_candidate (AI-ийн хариу) ба handoff (тогтмол текст) = "send", бусад = "none".
 * Энэ нь зөвхөн БОДЛОГЫН зөвшөөрөл — жинхэнэ илгээлтийг ../outbound.js sendGuarded л шийднэ (үзэгчид, зогсоолт, 24 цаг…).
 */
import { hasBlocking, lintDraft, moneyMentions, numberMentions, offerMentions, percentMentions } from '../guardrails.js';
import { detectRiskSignals, foreignWords, hasCyrillicWord, hasMixedScriptWord, intentDef, isForeignScript, isIntent, SIGNAL_INTENT } from './intents.js';
import { latinCatalogAnswer, latinCatalogCandidate, mixedCatalogSources, mixedCatalogText } from './latin-catalog.js';

/** Үүнээс доош итгэлтэй саналыг хүнд шилжүүлнэ */
export const CONFIDENCE_MIN = 0.7;

/** Хариунд зөвшөөрөгдсөн холбоосын host (захиалгын холбоосыг КОД нэмнэ — booking-link.js) */
export const DEFAULT_ALLOWED_HOSTS = Object.freeze(['www.skinaid.mn', 'skinaid.mn']);
/** Иш шаардахгүй сэдэвт (мэнд, талархал, холбоо барих, цаг захиалах) хариуны дээд урт — урт бол хүн хянана */
export const NO_SOURCE_REPLY_MAX = 400;

/**
 * @typedef {{ intent: string, confidence: number, needs_human: boolean, reply: string, source_ids: string[],
 *   quick_replies: string[], reason: string }} AgentProposal
 * @typedef {{ mode: 'off'|'shadow'|'auto', conversationState: 'bot'|'human'|'paused', userText: string, proposal: AgentProposal,
 *   knownSourceIds: readonly string[], allowedAmounts: readonly number[], allowedPercents: readonly number[],
 *   knownNumbers?: readonly number[], knowledgeText?: string, facts?: readonly { id: string, text: string }[],
 *   bannedPhrases?: readonly string[], allowedHosts?: readonly string[],
 *   catalogRows?: readonly import('./latin-catalog.js').LatinCatalogRow[] }} PolicyInput
 *   knownNumbers — мэдлэгийн текстэд байгаа тоо (үйлчилгээний нэр «Glutathione 1200» г.м.); knowledgeText — мэдлэгийн
 *   бүх текст (хөнгөлөлт/бэлэг гэх үг мэдлэгт байгаа эсэхийг шалгахад); catalogRows — үйлчилгээ / багцын бүтэцтэй мөр
 *   (catalog-safe.js `catalogRows`; байхгүй бол «Автомат» горимд кирилл биш үгтэй мессеж бүр ажилтанд — fail-closed)
 * @typedef {{ route: import('./labels.js').SocialRoute, delivery: 'none'|'send', intent: import('./intents.js').SocialIntent,
 *   signals: import('./intents.js').RiskSignal[], reasons: string[], lint: import('../guardrails.js').LintIssue[],
 *   sourceIds: string[] }} PolicyDecision
 */

const PLACEHOLDER_RE = /\{[^{}\s]{1,30}\}/u;
/** Үгүйсгэсэн өгүүлбэр — доторх хөнгөлөлт/үнэгүй/бэлэг гэх үг санал болохгүй: «биш», «үгүй», «…гүй» (өгөхгүй, өгдөггүй,
 *  хөнгөлөлтгүй, байхгүй г.м.) — «үнэгүй» (= төлбөргүй) үгүйсгэл биш (аудит 2026-11-27) */
const isNegated = (sentence) => (sentence.toLowerCase().match(/\p{L}+/gu) || [])
  .some((w) => w === 'биш' || w === 'үгүй' || (w.endsWith('гүй') && !w.startsWith('үнэгүй')));

/**
 * Иш татсан баримтаас зөвшөөрөгдөх дүн, хувь, санал (хөнгөлөлтийн үг)-ийн текст.
 * @param {readonly { id: string, text: string }[]} facts @param {readonly string[]} sourceIds
 */
export function citedAllowance(facts, sourceIds) {
  const ids = new Set(sourceIds);
  const text = facts.filter((f) => ids.has(f.id)).map((f) => f.text).join('\n');
  const offerText = text.split(/[.!?;\n·]+/u).filter((x) => !isNegated(x)).join('\n').toLowerCase();
  return { amounts: moneyMentions(text), percents: percentMentions(text).map((n) => Math.round(n)), offerText };
}

/** Илгээж болох чиглэл: AI-ийн шалгагдсан хариу, эсвэл «ажилтанд дамжууллаа» тогтмол текст. draft/silent хэзээ ч үгүй. */
export const SENDABLE_ROUTES = Object.freeze(['auto_candidate', 'handoff']);

/** Хүргэлт — зөвхөн «Автомат» горимд, зөвхөн илгээж болох чиглэлд "send"; бусад бүх тохиолдолд "none" (fail-closed) */
export function deliveryFor(mode, route) {
  return mode === 'auto' && SENDABLE_ROUTES.includes(route) ? 'send' : 'none';
}

/** Кодын дохио LLM-ийн ангиллыг дарна (эрсдэлтэй дохио байвал тэр сэдэв). Дараалал intents.js PATTERNS-ийнх. */
export function resolveIntent(llmIntent, signals) {
  for (const s of signals) {
    if (s !== 'injection') return SIGNAL_INTENT[s];
  }
  return isIntent(llmIntent) ? llmIntent : 'other';
}

/**
 * Мессежийн бичвэрийг код уншиж чадах эсэх («Автомат» горимын хил, 2а). `readable` = үнэн (хуучнаар — AI-ийн хариу + бусад шалгалт):
 *   · кирилл биш үг огт алга, кирилл үгэнд латин үсэг холилдоогүй — бүхэлдээ кирилл, эсвэл аюулгүй мэнд / талархал («sain bn uu»,
 *     «ok», «hi» — HARMLESS_FOREIGN); `serviceId` = null;
 *   · холимог: кирилл үг бий БӨГӨӨД мессеж latin-catalog.js `mixedCatalogText`-ийн хаалттай дүрэмд багтана — латин токенууд нийлээд
 *     ГАНЦ үйлчилгээ / багцын бүтэн нэр (мөр хооронд үг холихгүй; мэдлэгийн нийлүүлсэн текстийн дурын үг БИШ), кирилл үг бүр
 *     хаалттай жагсаалт эсвэл тэр мөрийн нэрийн үг («Botox халуунтай байна» → худал: кодын дохио «халуунтай»-г барьдаггүй);
 *     хуучин шалгалтыг (isForeignScript) ч давна — энэ хил түүнээс ЗӨВХӨН хатуу. `serviceId` = тэр мөр (decideReply AI-ийн ишийг
 *     түүнтэй тулгана — mixedCatalogSources).
 * `readable` худал бол латин каталогийн үл хамаарал (latin-catalog.js А зам) л — эс бөгөөс `foreign_script` (хяналт 2026-12-20:
 * мэдлэгт байдаг латин үгсээс бүтсэн бүхэлдээ латин / холимог мессеж өмнө нь шалгалтыг бүхэлд нь алгасдаг байв).
 * @param {{ userText: string, knowledgeText?: string, catalogRows?: PolicyInput['catalogRows'] }} input
 * @returns {{ readable: boolean, serviceId: string|null, why: string }}  why — оношлогоо (latin | mixedCatalogText-ийнх | foreign)
 */
export function scriptCheck({ userText, knowledgeText, catalogRows }) {
  const foreign = foreignWords(userText);
  if (!foreign.length && !hasMixedScriptWord(userText)) return { readable: true, serviceId: null, why: '' };
  if (!hasCyrillicWord(userText)) return { readable: false, serviceId: null, why: 'latin' };
  const m = mixedCatalogText({ text: userText, rows: catalogRows });
  if (!m.ok || !m.serviceId) return { readable: false, serviceId: null, why: m.why };
  if (isForeignScript(userText, knowledgeText)) return { readable: false, serviceId: null, why: 'foreign' };
  return { readable: true, serviceId: m.serviceId, why: '' };
}
/** scriptCheck-ийн `readable` (тест, оношлогоо) @param {Parameters<typeof scriptCheck>[0]} input */
export const readableScript = (input) => scriptCheck(input).readable;

/** @param {PolicyInput} input @returns {PolicyDecision} */
export function decideReply(input) {
  const signals = detectRiskSignals(input.userText);
  const p = input.proposal;
  const intent = resolveIntent(p.intent, signals);
  const reply = String(p.reply ?? '').trim();
  const known = new Set(input.knownSourceIds);
  const sourceIds = [...new Set((p.source_ids ?? []).filter((id) => known.has(id)))];
  const lint = reply
    ? lintDraft(reply, { allowedHosts: [...(input.allowedHosts ?? DEFAULT_ALLOWED_HOSTS)], bannedPhrases: [...(input.bannedPhrases ?? [])] })
    : [];
  const common = { intent, signals, lint, sourceIds };
  /** @param {import('./labels.js').SocialRoute} route @param {string[]} reasons */
  const out = (route, reasons) => ({ ...common, delivery: deliveryFor(input.mode, route), route, reasons });

  if (input.conversationState !== 'bot') {
    return out('silent', ['human_active']);
  }

  // 2–3: хүнд
  const human = [];
  const llmDef = intentDef(p.intent);
  if (intentDef(intent).risk === 'human') human.push(`intent_human:${intent}`);
  else if (isIntent(p.intent) && llmDef.risk === 'human') human.push(`intent_human:${llmDef.key}`);
  for (const s of signals) if (s !== 'injection') human.push(`signal:${s}`);
  // «Автомат» горим: кирилл биш (латин галиг, англи…) мессежид кодын эрсдэлийн дохио ажилладаггүй — AI-ийн ангилалд дан
  // найдаж шууд хариулахгүй, ажилтанд (аудит 2026-11-26). Сүүдэрт ноорог хэвээр (үнэлгээ, eval өөрчлөгдөхгүй).
  // Кирилл өгүүлбэр доторх ГАНЦ каталогийн мөрийн бүтэн латин нэр (брэнд) саад биш — кирилл үг бүр хаалттай жагсаалтаас, AI-ийн иш
  // зөвхөн тэр мөр (scriptCheck, mixedCatalogSources: өөр үйлчилгээний хүчинтэй ишээр «нэг үйлчилгээ» гэж хариулахгүй).
  // Үл хамаарал (2026-12-20): каталогийн ГАНЦ үйлчилгээний код бүрэн ойлгосон латин асуулт + хариу = каталогаас КОД бүтээсэн
  // загвар (latin-catalog.js; загварыг decideReplyWithCatalog тавина) — бусад шалгалт (доор) хэвээр; нөхцөл нэг л биелэхгүй бол ажилтанд.
  if (input.mode === 'auto') {
    const script = scriptCheck(input);
    const ok = script.readable
      ? !script.serviceId || mixedCatalogSources({ serviceId: script.serviceId, intent, aiIntent: p.intent, sourceIds }).ok
      : latinCatalogAnswer({ text: input.userText, rows: input.catalogRows, intent, aiIntent: p.intent, signals, reply, sourceIds }).ok;
    if (!ok) human.push('foreign_script');
  }
  if (p.needs_human) human.push('llm_needs_human');
  if (!(Number(p.confidence) >= CONFIDENCE_MIN)) human.push('low_confidence');
  if (!reply) human.push('empty_reply');
  const cited = input.facts ? citedAllowance(input.facts, sourceIds) : null;
  const amounts = new Set((cited ? cited.amounts : input.allowedAmounts).map((n) => Math.round(n)));
  if (moneyMentions(reply).some((n) => !amounts.has(n))) human.push('invented_price');
  const percents = new Set((cited ? cited.percents : input.allowedPercents).map((n) => Math.round(n)));
  if (percentMentions(reply).some((n) => !percents.has(Math.round(n)))) human.push('invented_percent');
  const numbers = new Set([...amounts, ...(input.knownNumbers ?? []).map((n) => Math.round(n))]);
  if (!human.includes('invented_price') && numberMentions(reply).some((n) => !numbers.has(Math.round(n)))) human.push('invented_price');
  const knowledge = cited ? cited.offerText : String(input.knowledgeText ?? '').toLowerCase();
  if (offerMentions(reply).some((w) => !knowledge.includes(w))) human.push('invented_offer');
  if (human.length) return out('handoff', [...new Set(human)]);

  // 4–6: ноорог
  const draft = [];
  if (hasBlocking(lint)) draft.push('lint_block');
  if (PLACEHOLDER_RE.test(reply)) draft.push('placeholder');
  if ((p.source_ids ?? []).some((id) => !known.has(id))) draft.push('unknown_source');
  if (intentDef(intent).needsSource && sourceIds.length === 0) draft.push('no_source');
  if (!intentDef(intent).needsSource && reply.length > NO_SOURCE_REPLY_MAX) draft.push('long_reply');
  if (signals.includes('injection')) draft.push('injection');
  if (draft.length) return out('draft', draft);

  return out('auto_candidate', []);
}

/**
 * decideReply + латин каталогийн загвар хариу («Автомат» горим). AI-ийн хариу ЗӨВХӨН `foreign_script`-ээр ажилтанд очих байсан,
 * мессеж нь каталогийн ГАНЦ үйлчилгээний код бүрэн ойлгосон латин асуулт бол (latin-catalog.js) AI-ийн чөлөөт текстийн ОРОНД
 * каталогийн нэр + үнээс КОД бүтээсэн загварыг шалгана. Нөхцөл:
 *   · AI-ийн ӨӨРИЙН хариу foreign_script-ээс бусад БҮХ шалгалтыг давна (сүүдрийн дүрмээр — дохио, итгэл, needs_human, зохиосон
 *     үнэ / хувь / санал, lint, иш, injection): AI эргэлзсэн / буруу бичсэн шинж = эргэлзээ → ажилтанд;
 *   · загвар хариу «Автомат» горимын БҮХ шалгалтыг давна (латин нөхцөл, иш, дүн, lint…).
 * Аль нэг нь биелэхгүй бол анхны шийдвэр (ажилтанд). Буцаах `proposal` = шалгагдсан (илгээгдэх) санал — дуудагч ЗӨВХӨН түүний
 * `reply`-г илгээнэ (agent.js); AI-ийн текст энэ замаар хэзээ ч явахгүй.
 * @param {PolicyInput} input @returns {{ decision: PolicyDecision, proposal: AgentProposal, constrained: boolean }}
 */
export function decideReplyWithCatalog(input) {
  const decision = decideReply(input);
  const keep = { decision, proposal: input.proposal, constrained: false };
  if (input.mode !== 'auto' || decision.route !== 'handoff' || !decision.reasons.includes('foreign_script')) return keep;
  const c = latinCatalogCandidate({ text: input.userText, rows: input.catalogRows });
  if (!c.ok) return keep;
  if (decideReply({ ...input, mode: 'shadow' }).route !== 'auto_candidate') return keep;
  const proposal = { ...input.proposal, reply: c.reply };
  const constrained = decideReply({ ...input, proposal });
  return constrained.route === 'auto_candidate' ? { decision: constrained, proposal, constrained: true } : keep;
}

const HUMAN_REASON_SET = new Set(['none', 'no_availability', 'risk', 'other']);

/** LLM-ийн JSON-ийг төрөл, хязгаараар цэвэрлэнэ (буруу хэлбэр = null) @returns {AgentProposal | null} */
export function parseProposal(raw) {
  let v = raw;
  if (typeof raw === 'string') {
    try {
      v = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v;
  if (typeof o.reply !== 'string' || typeof o.intent !== 'string') return null;
  const strs = (x, max, len) =>
    (Array.isArray(x) ? x : [])
      .filter((s) => typeof s === 'string')
      .map((s) => s.trim().slice(0, len))
      .filter(Boolean)
      .slice(0, max);
  const conf = Number(o.confidence);
  return {
    intent: o.intent.trim().slice(0, 40),
    confidence: Number.isFinite(conf) ? Math.min(1, Math.max(0, conf)) : 0,
    needs_human: o.needs_human === true,
    // AI-ийн хэлсэн шалтгаан; танигдаагүй / байхгүй бол 'other' (fail-closed: захиалгын урсгал эхлэхгүй)
    human_reason: o.needs_human !== true ? 'none' : (HUMAN_REASON_SET.has(o.human_reason) && o.human_reason !== 'none' ? o.human_reason : 'other'),
    reply: o.reply.trim().slice(0, 2000),
    source_ids: strs(o.source_ids, 20, 80),
    // Messenger quick reply-ийн гарчиг ≤ 20 тэмдэгт
    quick_replies: strs(o.quick_replies, 3, 20),
    reason: typeof o.reason === 'string' ? o.reason.trim().slice(0, 200) : '',
  };
}
