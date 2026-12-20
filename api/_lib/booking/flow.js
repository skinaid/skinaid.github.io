/**
 * Чатаар цаг захиалах — урсгалын ЦЭВЭР хэсэг: төлөв, товчны payload, бичсэн оролтын задлал, огноо (Улаанбаатарын цагаар),
 * сул цагийн нэгтгэл, үйлчлүүлэгчид очих БҮХ текст. I/O байхгүй (import: node:crypto, ../social/intents.js,
 * ../social/disclosure.js). UB Beauty-ийн дуудлага, хадгалалт → engine.js; илгээлт → pipeline → outbound.js.
 *
 * Төлөв (`messenger_threads/{h}.booking`, сервер л бичнэ) — УТАС ХЭЗЭЭ Ч БАЙХГҮЙ:
 *   { v: 1, flowId (16 үсэг), step: 'cat'|'svc'|'confirmSvc'|'day'|'staff'|'time'|'name'|'phone'|'pay',
 *     token (8 үсэг — сүүлд ИЛГЭЭСЭН цэсний), options[] (одоогийн цэсний утгууд; дугаар = индекс + 1), page,
 *     cat, svc { id, name, dur }, staff { mode: 'any'|'one', id, name }, win, date, slot { start, label, doctorId, doctorName },
 *     name (захиалга дуустал л), ask (нэр мөн эсэхийг асуусан үг — name-тэй ижил хугацаанд), media (энэ урсгалд зургийн
 *     сануулга очсон эсэх; 2026-12-20-оос өмнөх төлөвийн `mediaAt` уншигдахгүй), ref (12 үсэг), bookingId, holdUntil,
 *     info { serviceName, date, label }, startedAt, updatedAt }
 *   `messenger_threads/{h}.bkMaskUntil` — урсгал нэр / утасны алхамд ажилтанд шилжиж тасарсан бол (cancelFields) энэ мөч хүртэл
 *   ирсэн нэр / дугаар шиг бичвэрийг нууцална (privateMasks). Зөвхөн огноо — хувийн мэдээлэл биш.
 *   `messenger_threads/{h}.bkMediaAt` — нээлттэй ЗУРГИЙН ЦУВАА: урсгалын дунд сануулга авсан зургийн мөч (урсгал үргэлжилсэн
 *   хариутай нэг бичилтээр). Араас нь MEDIA_BURST_MS дотор, хооронд өөр мессежгүй ирсэн зураг мөн л «нэг удаа» (engine.media).
 *   Үйлчлүүлэгчийн өөр мессеж (бичвэр, товч, стикер) ирмэгц, хуучирмагц pipeline арилгана. Урсгалыг дуусгасан хариу тэмдэг
 *   үлдээхгүй (F3, 2026-12-20). Зөвхөн огноо.
 *   `messenger_threads/{h}.payTextOff` (мөч | байхгүй) — ажилтных ярианд «төлчихлөө» гэсэн бичвэрт төлбөрийн төлөвөөр
 *   хариулах зам хаалттай: хамгийн сүүлийн хаах шалтгааны мөч (pipeline.js тооцно — шалтгаануудыг тэндээс үзнэ үү).
 *
 * Payload (meta-events.js safeCode тоон дараалалтай кодыг PII гэж ХАЯДАГ тул UUID, огноо, цаг ХЭЗЭЭ Ч орохгүй — богино индекс):
 *   BK:start · BK:resume · BK:pay:<ref> · BK:<token>:<n> (n = 1..99) · BK:<token>:<үйлдэл>
 *   үйлдэл: x болих · b буцах · m цааш/дараагийн · s мэргэжилтэн сонгох · y тийм · o өөр үйлчилгээ · t цаг солих
 *
 * Мессежийн хязгаар (social/meta-send.js SEND_LIMITS-тэй ИЖИЛ — тест тулгана): quick reply ≤ 13, гарчиг ≤ 20, товчтой
 * загварын текст ≤ 640, ≤ 3 товч. Жагсаалтыг ТЕКСТЭД дугаарлаж бүтэн нэрээр, товчинд зөвхөн дугаар (нэрс 20 тэмдэгтэд багтдаггүй).
 * Текстэд ISO огноо + цаг («2026-12-02 14:30») бичихгүй — redactForLlm урт дугаар гэж нууна.
 */
import { randomInt } from 'node:crypto';
import { isTruncatedText } from '../guardrails.js';
import { detectRiskSignals, hasStateWord } from '../social/intents.js';
import { HUMAN_QUICK_REPLY, handoffTemplate } from '../social/disclosure.js';
import { handoffTopic } from '../social/handoff-topic.js';

export const FLOW_VERSION = 1;
/** Ийм хугацаанд идэвхгүй бол урсгал дуусна */
export const FLOW_IDLE_MS = 30 * 60_000;
/** Төлбөр хүлээж буй төлвийг hold дууссанаас хойш ийм хугацаанд хадгална («Төлбөр шалгах»-д хариулахын тулд) */
export const PAY_KEEP_MS = 24 * 3600_000;
export const PAGE_SIZE = 8;
export const CAT_PAGE = 10;
export const TIME_PAGE = 10;
export const DAY_PAGE = 9;
export const STAFF_MAX = 10;
export const MSG_LIMITS = Object.freeze({ quickReplies: 13, title: 20, buttonText: 640, text: 2000 });

export const BOOK_QR = Object.freeze({ title: 'Цаг захиалах', payload: 'BK:start' });
export const RESUME_QR = Object.freeze({ title: 'Захиалга руу буцах', payload: 'BK:resume' });
const HUMAN_QR = HUMAN_QUICK_REPLY;
const VERBS = new Set(['x', 'b', 'm', 's', 'y', 'o', 't']);
const PRIVACY_URL = 'https://www.skinaid.mn/privacy#messenger';
const NAME_MASK = '[нэр]';
/**
 * Нэрийн алхамд НЭР ГЭЖ АВААГҮЙ бичвэр (өгүүлбэр — isSentenceLike, «-тай» үг — hasStateWord, таслагдсан — isTruncatedText; engine
 * түүнийг ажилтанд шилжүүлдэг) — хадгалалтад «[нэр]»-ийн оронд ТОГТМОЛ шошго (2026-12-20, a821453-ийн шалгалт): admin-ий картад
 * «[нэр]» гэж харагдаад «нэрээ өгөөд захиалга дууссан» мэт уншигддаг байв. Эх бичвэр ХАДГАЛАГДАХГҮЙ хэвээр (нэр агуулж болзошгүй) —
 * ажилтан Messenger-ээс уншина. Шинж, онош, мэдэгдэл гэсэн утгагүй.
 */
export const NOT_NAME_MASK = '[нэр гэж аваагүй бичвэр]';
/** @param {unknown} text */
export const isNotNameText = (text) => isSentenceLike(text) || hasStateWord(String(text ?? '')) || isTruncatedText(text);
const PHONE_MASK = '[утас]';

const A = 'abcdefghijklmnopqrstuvwxyz';
/** Зөвхөн жижиг латин үсэг (payload-д цифр оруулахгүй) */
export function newToken(len = 8) {
  let s = '';
  for (let i = 0; i < len; i++) s += A[randomInt(A.length)];
  return s;
}

/** @returns {null | { kind: 'start'|'resume' } | { kind: 'pay', ref: string } | { kind: 'pick', token: string, n: number } | { kind: 'verb', token: string, verb: string }} */
export function parseCode(code) {
  const c = typeof code === 'string' ? code : '';
  if (c === 'BK:start') return { kind: 'start' };
  if (c === 'BK:resume') return { kind: 'resume' };
  let m = /^BK:pay:([a-z]{12})$/.exec(c);
  if (m) return { kind: 'pay', ref: m[1] };
  m = /^BK:([a-z]{8}):([1-9][0-9]?)$/.exec(c);
  if (m) return { kind: 'pick', token: m[1], n: Number(m[2]) };
  m = /^BK:([a-z]{8}):([a-z])$/.exec(c);
  if (m && VERBS.has(m[2])) return { kind: 'verb', token: m[1], verb: m[2] };
  return null;
}

const asDate = (v) => (v instanceof Date && !Number.isNaN(v.getTime()) ? v : null);

/** Урсгал идэвхтэй эсэх: 30 минутын дотор хөдөлсөн; төлбөр хүлээж буй бол hold + 24 цаг */
export function isActive(state, now) {
  if (!state || typeof state !== 'object' || state.v !== FLOW_VERSION || typeof state.step !== 'string') return false;
  const t = now.getTime();
  if (state.step === 'pay') {
    const hold = asDate(state.holdUntil);
    return Boolean(hold) && t < hold.getTime() + PAY_KEEP_MS;
  }
  const u = asDate(state.updatedAt);
  return Boolean(u) && t - u.getTime() < FLOW_IDLE_MS;
}

/** Төлөв хэзээ хуучрах вэ (thread.bkExpireAt — cron орхигдсон төлвийг арилгана) */
export function expiryOf(state, now) {
  const hold = asDate(state?.holdUntil);
  return state?.step === 'pay' && hold ? new Date(hold.getTime() + PAY_KEEP_MS) : new Date(now.getTime() + FLOW_IDLE_MS);
}

/** Hold хүчинтэй (төлбөр хүлээж байгаа) эсэх */
export const holdLive = (state, now) => Boolean(state && state.step === 'pay' && asDate(state.holdUntil) && state.holdUntil.getTime() > now.getTime());

const CLEARED = Object.freeze({ booking: null, bkExpireAt: null });
/** Нэр / утас асуудаг алхам — эдгээрт тасарсан урсгалын дараа ч үйлчлүүлэгч нэр, дугаараа бичиж болзошгүй */
const PRIVATE_STEPS = new Set(['name', 'phone']);
const within = (at, now, ms) => { const d = asDate(at); return Boolean(d) && now.getTime() - d.getTime() < ms; };
/** Зургийн цуваа (мессеж тус бүр тусдаа ирдэг) — сануулга авсан зургаас ийм хугацаанд, хооронд өөр мессежгүй ирсэн нь «нэг удаа» */
export const MEDIA_BURST_MS = 60_000;

/**
 * Яриа ажилтанд шилжих үед (бот шилжүүлсэн, эсвэл ажилтан хариулсан) урсгалын төлөвт юу бичих вэ — thread-д бичих талбар:
 *   · төлбөр хүлээж буй (`pay`, идэвхтэй) → {} : төлөв ХЭВЭЭР. UB Beauty-д захиалга, hold аль хэдийн үүссэн — «Төлбөр шалгах»
 *     товч ажилтанд шилжсэн ярианд ч хариулсаар байна (engine.payStatus);
 *   · нэр / утас асууж байсан → төлөв арилна (нэр, сонголт), `bkMaskUntil` = одоо + 30 минут: урсгал дууссан ч энэ хугацаанд
 *     ирсэн дугаар / тодорхой нэр бүхий бичвэрийг нууцална (privateMasks). Зөвхөн САЯХАН хөдөлсөн урсгалд (идэвхтэй, эсвэл
 *     хугацаа нь дуусаад 30 минут өнгөрөөгүй) — хэдэн цагийн өмнө орхигдсон төлөв (cron арилгах хүртэл үлддэг) цонх нээхгүй;
 *   · бусад алхам, хугацаа нь дууссан төлбөрийн төлөв → арилна.
 */
export function cancelFields(state, now) {
  if (!state || typeof state !== 'object') return {};
  if (state.step === 'pay' && isActive(state, now)) return {};
  if (state.v === FLOW_VERSION && PRIVATE_STEPS.has(state.step) && within(state.updatedAt, now, 2 * FLOW_IDLE_MS)) return { ...CLEARED, bkMaskUntil: new Date(now.getTime() + FLOW_IDLE_MS) };
  return { ...CLEARED };
}

export function newFlow(now, flowId = newToken(16)) {
  return { v: FLOW_VERSION, flowId, step: 'cat', token: '', options: [], page: 0, cat: null, svc: null, staff: { mode: 'any', id: null, name: null }, win: null, date: null, slot: null, name: null, ref: null, bookingId: null, holdUntil: null, info: null, startedAt: now, updatedAt: now };
}

const fold = (text) => String(text ?? '').normalize('NFKC').toLowerCase().replace(/[.!…]+$/u, '').replace(/\s+/g, ' ').trim();
const TYPED = new Map([
  ...['буцах', 'буцъя', 'butsah', 'butsaya', 'bucah', 'back'].map((w) => [w, 'b']),
  ...['болих', 'болиё', 'болилоо', 'цуцлах', 'цуцал', 'цуцлая', 'зогсоох', 'зогсоо', 'bolih', 'boliyo', 'boli', 'tsutslah', 'tsutsal', 'cancel', 'stop'].map((w) => [w, 'x']),
  ...['цааш', 'дараагийн', 'дараах', 'tsaash', 'daraagiin', 'next'].map((w) => [w, 'm']),
  ...['тийм', 'тиймээ', 'за', 'tiim', 'tiimee', 'za', 'yes', 'ok'].map((w) => [w, 'y']),
]);

const START_TYPED = new Set(['цаг авъя', 'цаг авья', 'цаг авах', 'цаг захиалах', 'цаг захиалъя', 'цаг захиалья']);

/**
 * Гараар бичсэн оролт → товчны дарагдалтай ижил утга. Дугаар (1–99), «буцах/болих/цааш/тийм» (кирилл ба латин галиг).
 * @returns {null | { kind: 'pick', n: number } | { kind: 'verb', verb: string } | { kind: 'resume' } | { kind: 'start' }}
 */
export function parseTyped(text) {
  const s = fold(text);
  if (/^[1-9][0-9]?$/.test(s)) return { kind: 'pick', n: Number(s) };
  const v = TYPED.get(s);
  if (v) return { kind: 'verb', verb: v };
  if (s === 'үргэлжлүүлэх' || s === 'үргэлжлүүлье' || s === fold(RESUME_QR.title)) return { kind: 'resume' };
  // «цаг авъя» гэж БҮТЭН мессежээр бичсэн = «Цаг захиалах» товч (agent.js CHAT_BOOK_HINT ингэж бичихийг зааж өгдөг)
  if (START_TYPED.has(s)) return { kind: 'start' };
  return null;
}

/**
 * «“…” — захиалгад бичих таны нэр мөн үү?» асуултад ГАРААР бичсэн хариу (товч дарахын оронд): 'y' — мөн («Мөн», «Зөв», «Тийм ээ»,
 * «За», «Ок»); 'n' — биш («Үгүй», «Биш», «Буруу», «Тийм биш», «Үгүй ээ, асуулт байна»); бусад → null.
 * Харьцуулахдаа гар утсан дээрх түгээмэл бичлэгийг нэг хэлбэрт оруулна: «ү → у», «ө → о», «й → и» («Угуй», «Мон», «Зов», «Тиим»),
 * төгсгөлийн сул үг («ээ», «шүү», «байна»), латин галиг («ugui», «bish», «buruu», «tiim», «mun», «zuv», «ok»). «Мөн» — БҮТЭН
 * мессеж тийм хариу байх ёстой (нарийн); «биш» — ЭХНИЙ үг нь л хангалттай (өргөн: буруу таарвал ажилтанд шилжинэ — аюулгүй тал).
 * Эдгээр хариу хэзээ ч НЭР болохгүй (parseName мөн шалгана; аудит 2026-12-07: «Угуй» нэрээр захиалга үүсэж байв).
 * Тийм гэж ТООЦОХГҮЙ (4-р шалгалт): асуултын тэмдэгтэй бичвэр («Мөн?», «Тийм үү?» — хариулт биш, эргүүлж асуусан), тийм гэсэн үггүй
 * дан «Нэр», «Миний нэр» (өгүүлбэр дуусаагүй). Эдгээрт нэрийг шинээр асууна.
 */
const foldAnswer = (text) => String(text ?? '').normalize('NFKC').toLowerCase().replace(/ү/g, 'у').replace(/ө/g, 'о').replace(/й/g, 'и')
  .replace(/[^\p{L}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
// Төгсгөлийн «э»-гийн цуваа — нэг л янзаар («э+», цуваа бүтнээрээ): өмнө нь «ээ|э» хоёрдмол хуваалт урт цуваанд ЭКСПОНЕНЦИАЛ удаан
// байв («Тиймээ» + 36 «э» + « шүү дээ» → 5.7 с, ≈ 45 «э» → функцийн хугацаа хэтэрнэ; бие даасан аудит 2026-12-12 — нэрийн / утасны
// алхмын бичвэр бүр энд ордог). Таних хэлбэр өөрчлөгдөөгүй («ээ», «э»-гээр ямар ч урттай цуваа бүтдэг байсан)
const ANSWER_TAIL = '(?:шуу|шу|баина|бна|э+(?!э)|оо|аа|shuu|baina|bn|ee|oo|aa)*';
const NO_WORD = '(?:угуи|биш|буруу|ugui|ugu|ugvi|bish|buruu|no|nope)';
const YES_RE = new RegExp(`^(?:(?:минии)?нэр)?(?:мон|зов|тиим|заа?|ок|океи|ok|okay|okey|yes|tiim|zaa?|mun|mon|zuv|zov)(?:мон|зов|тиим)?${ANSWER_TAIL}$`, 'u');
const NO_RE = new RegExp(`^(?:(?:минии)?нэр)?(?:тиим|мон|зов)?${NO_WORD}${ANSWER_TAIL}$`, 'u');
const NO_FIRST_RE = new RegExp(`^${NO_WORD}(?:ээ|оо|аа|э|ee|oo)?$`, 'u');
/** Бүхэлдээ үгүйсгэл (≤ 4 үг; үг бүр «үгүй / биш / буруу», эсвэл «тийм / мөн / зөв» + үгүйсгэл, төгсгөлийн сул үг, «миний нэр») */
const NO_SIDE_RE = /^(?:тиим|мон|зов|минии|нэр|шуу|шу|баина|бна|ээ|оо|аа|э|shuu|baina|bn|ee|oo|aa)$/u;
const pureNo = (text) => {
  const words = foldAnswer(text).split(' ').filter(Boolean);
  return words.length > 0 && words.length <= 4 && words.some((w) => NO_FIRST_RE.test(w)) && words.every((w) => NO_FIRST_RE.test(w) || NO_SIDE_RE.test(w));
};
/** Асуултын тэмдэгтэй бичвэр — хариулт биш, эргүүлж асуусан */
const asksBack = (text) => /[?¿؟]/u.test(String(text ?? '').normalize('NFKC'));
export function parseAskAnswer(text) {
  const s = foldAnswer(text);
  if (!s) return null;
  const words = s.split(' ');
  const joined = words.join('');
  if (NO_FIRST_RE.test(words[0]) || (words.length <= 4 && NO_RE.test(joined))) return 'n';
  return words.length <= 4 && !asksBack(text) && YES_RE.test(joined) ? 'y' : null;
}
/**
 * «“Нялхмаа” — таны нэр мөн үү?» асуултад асуусан үгээ ДАВТАЖ хариулсан бичвэр («Тийм, Нялхмаа», «Нялхмаа мөн», «Нялхмаа биш ээ»)
 * → 'y' | 'n'; бусад → null. Давтсан үг эрсдэлийн язгууртай тул эрсдэлийн шалгалт уг хариуг ажилтанд шилжүүлж, нэрийг нууцлалгүй
 * AI руу илгээдэг байв (4-р шалгалт). Нөхцөл: асуусан үг (үгс) бичвэрт яг тэр хэлбэрээрээ, дараалан орсон; түүнийг хассан
 * ҮЛДЭГДЭЛ нь тийм / үгүй гэсэн хариу (parseAskAnswer) бөгөөд ямар ч эрсдэлийн дохиогүй. Үлдэгдэлгүй (нэрээ л давтсан), өөр үгтэй
 * («Нялхмаа гэдэг», «Нялхмаа хавдсан») бол null — хуучнаар.
 * @param {string|null|undefined} ask  асуусан үг (төлөвийн `ask`)  @param {string} text
 */
export function parseAskEcho(ask, text) {
  const tokens = (v) => String(v ?? '').normalize('NFKC').toLowerCase().match(/\p{L}+/gu) ?? [];
  const asked = tokens(ask);
  const words = tokens(text);
  if (!asked.length || words.length <= asked.length) return null;
  let at = -1;
  for (let i = 0; i + asked.length <= words.length && at < 0; i++) if (asked.every((w, j) => words[i + j] === w)) at = i;
  if (at < 0) return null;
  const rest = [...words.slice(0, at), ...words.slice(at + asked.length)].join(' ');
  if (detectRiskSignals(rest).length) return null;
  const ans = parseAskAnswer(rest);
  if (ans === 'y') return asksBack(text) ? null : 'y';
  // «Үгүй» — ЭНД нарийн (parseAskAnswer-ийн «эхний үг л хангалттай» биш): үлдэгдэл БҮХЭЛДЭЭ үгүйсгэл байх ёстой. Ард нь өөр агуулгатай
  // бичвэрийг («Нялхмаа биш нүд харахгүй болчихлоо») энд таавал бүхэлдээ «[нэр]» болж нуугдана — хуучнаар: эрсдэлийн зам,
  // нууцлалгүй, AI уншина (5-р шалгалт)
  return ans === 'n' && pureNo(rest) ? 'n' : null;
}

/** «Нэр засах» гэж гараар бичсэн (хураангуйн товчны нэр; «нэрээ засъя», «нэр солих») */
export const isNameFixTyped = (text) => /^нэр(?:ээ|ийг)? (?:засах|засъя|засья|засна|солих|сольё|солино)$/u.test(fold(text));

/** Өдөр («12/02», «12/02 Мя») эсвэл цаг («14:30», «14.30») бичсэн бол тохирох сонголтын дугаар (1-ээс); үгүй бол 0 */
export function matchLabel(text, labels) {
  const s = fold(text).replace(/(\d)\.(\d)/g, '$1:$2');
  if (!s) return 0;
  const i = labels.findIndex((l) => {
    const f = fold(l);
    return f === s || f.split(' ')[0] === s;
  });
  return i + 1;
}

/** Нэр биш үг: мэндчилгээ, асуулт, хариулт, тушаал (жижиг үсгээр, үг тус бүрээр) */
const NOT_NAME = new Set(['сайн', 'байна', 'уу', 'үү', 'вэ', 'бэ', 'юу', 'юм', 'хэд', 'хэдэн', 'хэзээ', 'яаж', 'яах', 'хаана', 'хэн', 'ямар', 'яагаад',
  'болох', 'болно', 'болохгүй', 'тийм', 'үгүй', 'за', 'баярлалаа', 'мэдэхгүй', 'цаг', 'захиалах', 'захиална', 'захиалъя', 'авах', 'авъя', 'өөр', 'бас',
  'буцах', 'болих', 'цуцлах', 'цааш', 'төлбөр', 'шалгах', 'үнэ', 'хаяг', 'утас', 'дугаар', 'нэр', 'ажилтан', 'эмч', 'маргааш', 'өнөөдөр',
  // «“…” — таны нэр мөн үү?» асуултад бичдэг хариу («Мөн», «Зөв», «Биш», «Буруу») — нэр биш (аудит 2026-12-07: «Мөн» нэрээр захиалга үүсэж байв)
  'мөн', 'мөнөө', 'зөв', 'биш', 'буруу',
  'hi', 'hello', 'yes', 'no', 'ok', 'sain', 'baina', 'uu', 'tiim', 'ugui', 'za', 'bayarlalaa', 'tsag', 'zahialah', 'avah', 'une', 'utas']);

/**
 * Бичсэн текст → захиалгад бичих нэр (2–60 тэмдэгт, ≤ 4 үг, үсэг/зай/цэг/зураас; кирилл эсвэл латин) эсвэл null:
 * цифр, асуултын тэмдэг, «[утас]», мэндчилгээ/асуух үг, эрсдэлийн дохиотой текст — нэр БИШ (ердийн AI замд очно).
 */
// «Миний нэр Бат Болд», «Намайг Бат гэдэг», «Бат Болд байна» → «Бат Болд»
const nameCore = (text) => String(text ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim()
  .replace(/^(?:миний\s+нэр(?:ийг)?|нэр(?:ийг)?\s*[:-]?|намайг|би)\s+/iu, '')
  .replace(/\s+(?:гэдэг|гэнэ|байна|шүү)$/iu, '')
  .trim();

/**
 * Тийм / үгүй гэсэн хариуны хажуугийн сул үг — foldAnswer-ын хэлбэрээр («ү → у», «ө → о», «й → и»: «шүү» = «шуу», «байна» =
 * «баина»), нийлүүлж бичсэн «шүүдээ», латин галиг ч («shvv» — «ү»-гийн оронд «v») — answerOnly-д
 */
const ANSWER_PARTICLES = new Set(['шуу', 'шу', 'ш', 'шуудээ', 'дээ', 'дэ', 'даа', 'доо', 'шдээ', 'шдэ', 'шд', 'ээ', 'аа', 'оо', 'баина', 'бна', 'л',
  'shuu', 'shu', 'shvv', 'shuudee', 'shvvdee', 'dee', 'de', 'daa', 'doo', 'shde', 'shd', 'sd', 'ee', 'aa', 'oo', 'baina', 'bna', 'bn']);
/**
 * Үг бүр нь тийм / үгүй гэсэн хариу (parseAskAnswer) эсвэл сул үг, дор хаяж нэг нь хариу: «Тиймээ шүү дээ», «Тиймээ шуу дээ»,
 * «Тиймээ шүүдээ», «Тиймээ л дээ», «Заа шүү дээ», «Тиймээ тиймээ», «Tiimee shuu dee» — нэр БИШ (2026-12-20: нэр болж хадгалагддаг
 * байв; «Тийм шүү дээ» зөвхөн NOT_NAME-ийн «тийм»-ээр хасагддаг байв). Хариу биш үг нэг ч байвал («Тиймээ Бат») хуучнаар. Нэр
 * агуулаагүй тул нууцлалын маскаас хасагдах нь аюулгүй. «Нэр мөн үү» асуултын хариуг (parseAskAnswer) ӨӨРЧЛӨХГҮЙ
 * @param {string[]} words
 */
const answerOnly = (words) => {
  const plain = words.map((w) => foldAnswer(w).replace(/\s+/g, ''));
  return plain.some((w) => !ANSWER_PARTICLES.has(w) && parseAskAnswer(w) !== null)
    && plain.every((w) => ANSWER_PARTICLES.has(w) || parseAskAnswer(w) !== null);
};

export function parseName(text) {
  const s = nameCore(text);
  if (s.length < 2 || s.length > 60) return null;
  if (!/^\p{L}[\p{L} .-]*$/u.test(s)) return null;
  const words = s.split(' ');
  if (words.length > 4 || !words.some((w) => w.replace(/[.-]/g, '').length >= 2)) return null;
  if (words.some((w) => NOT_NAME.has(w.toLowerCase().replace(/[.-]/g, '')))) return null;
  // «Мөн», «Угуй», «Бишээ», «Ок», «Bish» — тийм / үгүй гэсэн хариу нэр БИШ (ямар ч алхамд)
  if (parseAskAnswer(s) || answerOnly(words)) return null;
  if (detectRiskSignals(s).length) return null;
  return s;
}

/**
 * Эрсдэлийн дохионы язгуураар («нялх», «нярай», «өсвөр» — насны бүлгийн дохио) эхэлдэг НЭР байж болзошгүй бичвэр: «Нялхмаа»,
 * «Нярайхүү», «Өсвөрбаяр», «Б. Нялхмаа». parseName эдгээрийг эрсдэлтэй гэж буцаадаг тул нэрийн алхамд захиалга
 * тасарч ажилтанд шилждэг байв — оронд нь «нэр мөн үү?» гэж асууна (renderNameAsk). Нөхцөл (бүгд):
 *   · нэрийн хэлбэр — үсэг, ≤ 3 үг, асуух / мэндлэх / хариулах үггүй;
 *   · язгууртай үг бүр = язгуур + НЭРИЙН ТҮГЭЭМЭЛ ТӨГСГӨЛ (`NAME_TAILS` — зөвшөөрөгдсөн жагсаалт). Монгол хэлний залгавар,
 *     үүсмэл үг хязгааргүй («нярайгийн», «нярайлсан», «нялхсууд», «өсвөрөөс», «нялхарсан», «нярайгүй», «нялхдаа»…) тул
 *     хориглох жагсаалт БИШ: жагсаалтад байхгүй төгсгөл бүхэн ердийн үг гэж тооцогдож хуучнаар эрсдэлийн замаар (ажилтанд)
 *     явна — жагсаалтад ороогүй ховор нэр ч мөн (аюулгүй тал; аудит 2026-12-07: «Нярайгийн арьс»-ыг нэр гэж асууж байв);
 *   · олон үгтэй бол бусад үг нь нэр шиг: том үсгээр ЭХЭЛЖ жижгээр үргэлжилсэн («Дорж Нялхмаа», «Доржийн Нялхмаа») эсвэл нэг
 *     үсгийн товчлол («Б. Нялхмаа»). Жижиг үсгээр эхэлсэн ердийн үг («Нярайхүү арьс», «нялхаа авчирна»), БҮХЭЛДЭЭ том үсгээр
 *     бичсэн үг («НЯЛХАА ҮЗҮҮЛЬЕ») хажууд нь байвал нэр БИШ;
 *   · язгууртай үг ӨӨРӨӨ нөхцөлгүй: овгийн (харьяалахын) нөхцөлтэй хэлбэр («Нялхаагийн Арьс», «Нялхмаагийн Сарнай») нь
 *     «нялх хүүхдийн …» гэсэн утгатай байж болох тул нэр БИШ (4-р шалгалт) — ажилтанд; зураастай хэлбэр («Нярай-хүү») мөн;
 *   · «Нялхаа» (нялх + «аа» — товчилсон нэр, мөн «нялх хүүхдээ» гэсэн ердийн үг) — ЗӨВХӨН ганцаараа бичсэн үед;
 *   · язгуурыг саармагжуулахад ӨӨР эрсдэлийн дохио үлдэхгүй («Нялхмаа хавдсан» = нэр биш).
 * Хуулийн язгуур («шүүх», «цагдаа») ЭНД ОРОХГҮЙ — гомдолд «нэр мөн үү» гэж асуухгүй. Буруу таарсан ч зөвхөн асуулт асууна
 * (хариулт биш), хажууд нь «Ажилтантай ярих» товчтой.
 */
/** Нэр эхэлж болох язгуурууд (насны бүлгийн дохио) — доорх хоёр шалгалтын НЭГ эх сурвалж. Хуулийн язгуур энд орохгүй */
const NAME_STEMS = 'нялх|нярай|өсвөр';
const STEM_WORD_RE = new RegExp(`^(${NAME_STEMS})(\\p{L}*)$`, 'iu');
const STEM_NEUTRAL_RE = new RegExp(`(?<!\\p{L})(?:${NAME_STEMS})(?=[\\p{L}-])`, 'giu');
/** Язгуурын ард залгагдаж нэр үүсгэдэг хэсгүүд (жижиг үсгээр). Ердийн үг үүсгэж болох богино хэсэг («нар», «сар», «од», «хан») ОРООГҮЙ */
const NAME_TAILS = new Set(['маа', 'хүү', 'жав', 'сүрэн', 'баяр', 'бямба', 'пүрэв', 'даваа', 'лхагва', 'мягмар', 'баасан', 'дорж', 'цэрэн', 'гарав',
  'очир', 'бат', 'баатар', 'болд', 'жаргал', 'цэцэг', 'гэрэл', 'эрдэнэ', 'мөнх', 'чимэг', 'дулам', 'хорол', 'зул', 'түмэн', 'сүх', 'тогтох', 'буян',
  'өлзий', 'хишиг', 'билэг', 'оюун', 'наран', 'саран', 'зориг', 'зоригт', 'хуяг', 'цог', 'цогт', 'төмөр', 'чулуун', 'амгалан', 'дэлгэр', 'төгс',
  'тулга', 'гомбо', 'дамба', 'дагва', 'цэвэг', 'лувсан', 'намжил', 'ринчин', 'заяа', 'насан', 'сувд', 'туяа', 'самбуу', 'цэнд', 'жамц', 'дэмбэрэл']);
/** Язгууртай үг нэр мөн үү: язгуур + зөвшөөрөгдсөн төгсгөл (нөхцөлгүй). «Нялх|аа» — зөвхөн энэ язгуурт, зөвхөн ганцаараа бичсэн үед */
const stemNameWord = (stem, tail, alone) => NAME_TAILS.has(tail) || (alone && stem === 'нялх' && tail === 'аа');
/** Нэрийн хажуугийн үг: том үсгээр эхэлж жижгээр үргэлжилсэн («Дорж», «Доржийн») эсвэл нэг үсгийн товчлол («Б.», «Б») */
const NAME_SIDE_RE = /^(?:\p{Lu}\p{Ll}+\.?|\p{L}\.?)$/u;
export function nameCandidate(text) {
  // «Б.Нялхмаа» (товчлолын ард зайгүй) → «Б. Нялхмаа»
  const s = nameCore(text).replace(/(^|\s)(\p{L})\.(?=\p{L})/gu, '$1$2. ');
  if (s.length < 2 || s.length > 60 || !/^\p{L}[\p{L} .-]*$/u.test(s)) return null;
  const words = s.split(' ');
  if (words.length > 3 || words.some((w) => NOT_NAME.has(w.toLowerCase().replace(/[.-]/g, '')))) return null;
  let stems = 0;
  for (const w of words) {
    // Зураасыг язгууртай үгнээс ХАСАХГҮЙ: «Нярай-хүү» = «нярай хүү» (нэр биш) — язгуурын шалгалтад таарахгүй (төгсгөлийн цэг л хасна)
    const m = STEM_WORD_RE.exec(w.replace(/\.+$/u, ''));
    if (m) {
      if (!stemNameWord(m[1].toLowerCase(), m[2].toLowerCase(), words.length === 1)) return null;
      stems++;
    } else if (!NAME_SIDE_RE.test(w)) return null;   // жижиг үсгээр эхэлсэн / бүхэлдээ том үсгээр / зураастай үг — нэр биш
  }
  if (!stems) return null;
  // Язгуурыг үсгээр орлуулна (үгийн хэлбэр хэвээр) — үлдсэн хэсэгт өөр дохио байвал нэр биш
  if (detectRiskSignals(s.replace(STEM_NEUTRAL_RE, 'ннн')).length) return null;
  return s;
}

/**
 * Нэрийн алхамд бичсэн бичвэр нэр биш, ӨГҮҮЛБЭР мөн үү (эзэмшигчийн шийдвэр 2026-12-12): тийм бол engine нэр болгож авахгүй,
 * дахин ч асуухгүй — хариуцсан ажилтанд шилжүүлнэ (захиалга зогсоно; ажилтан Page Inbox-оос эх бичвэрийг уншина). Учир нь
 * «Нүүр хорсоод байна», «Арьс хуурайшаад байна», «nuur havdaad bn» мэт бичвэр нэрийн хэлбэртэй (үсэг, ≤ 4 үг) тул нэр болж,
 * эсвэл «[нэр]» болж нуугдаад хэн ч уншдаггүй байв. Шинж (аль нэг нь):
 *   · үйл үгийн хэлбэр (≥ 5 үсэгтэй үгийн төгсгөл): «…чихлаа / …чихсан», «…хгүй», «…аад / …ээд / …оод / …өөд», «…маар / …мээр»,
 *     «…аарай / …ээрэй», «…аач / …ээч», «…ж / …ч байна» («Хорсож байна», «Хагарч байна» — «Дорж байна», «Банзрагч байна»,
 *     «Серж байна», «Петрович байна» биш), «…сан / …сэн байна» («Гэмтсэн байна»; язгуур ≥ 3 үсэг — «Хасан байна» биш).
 *     Дан «-лаа / -лээ», «-сан / -сэн» ОРОХГҮЙ — нэрэнд түгээмэл («Жаргалаа», «Гэрлээ», «Хасан»);
 *   · бие, арьсны үг (үгийн эхлэлээс): нүүр, нүд, арьс, батга, толбо, хамар, уруул, хацар, шарх, сорви, хоолой, толгой, гэдэс,
 *     цээж, хүзүү, нуруу, хумс, зовхи, дух; шинж: өвдөх, хавдах / хаван, улайх, загатнах, тууралт, хорсох, хагарах, гуужих, идээ,
 *     ухаан, амьсгал, цус, гэмтэх, хуурайших, ширүүсэх, түлэгдэх, шатах, хүнд («Их өвдлөө» — «-лөө» төгсгөлтэй тул үйл үгээр
 *     баригддаггүй); бие, муу, эвгүй, хэцүү, халуун, хөндүүр, дорой, хатуу, товойх, яр, «хөх / хар болсон»; «хэрэгтэй /
 *     хэрэггүй» («Тусламж хэрэгтэй»);
 *   · латин галиг: «bn», «bna», «baina», үйл үгийн төгсгөл («havdaad», «ulaigaad», «hgui» — ЖИЖИГ үсгээр эхэлсэн үг: «Mahmood»,
 *     «Saeed» нэр), бие, арьсны үг, шинж («nuur», «batga», «uhaan», «amisgal»; «Aris», «Arsaa» — нэр байж болох тул биш);
 *     «Bold bn», «Bat-Erdene baina» (том үсэгтэй нэр + туслах үг) — нэр; харин нэрийн хэсэг нь шинжийн үйл үг бол («Havdsan bn»,
 *     «Havdaj baina», «Ovdoj bn», «Tuurlaa bn» — LATIN_INTRO_VERB_RE) — өгүүлбэр.
 * Товчны үг («болих», «цуцлах», дугаар) хэзээ ч өгүүлбэр биш.
 * «… гэж / гээд бичээрэй / бичээд өгөөрэй / оруулаарай / бичнэ үү» (нэрээ хэлж буй) төгсгөлийг тооцохгүй. Цэвэр «тийм» хариу («Tiim bn», «Mun baina» —
 * parseAskAnswer 'y') өгүүлбэр биш: «нэр мөн үү» асуултын хариу — step уншиж, асуусан үгийг нэр болгоно (асуултгүй үед хуучнаар).
 * Нийлэг нэрсийн ≈ 1150 хэлбэр (латин ч, жижиг үсгээр ч) дээр хуурамч эерэг 0 (офлайн хэмжсэн). parseName-ийг ӨӨРЧЛӨХГҮЙ —
 * нууцлалын маск (privateMasks, isClearlyName) түүнээс хамаардаг.
 */
const SENTENCE_VERB_RE = /(?<!\p{L})\p{L}{2,}(?:чих(?:лаа|лоо|лөө|лээ|сан|сон|сэн|сөн|аад|оод|ээд|өөд|ав|ов|эв|өв)|хгүй|аад|ээд|оод|өөд|маар|мээр|моор|мөөр|аарай|ээрэй|оорой|өөрэй|аач|ээч|ооч|өөч)(?!\p{L})/iu;
// «…ж / …ч байна / байгаа / байсан» (одоо үргэлжилж буй: «Хорсож байна», «Хагарч байна»); «-дорж» нэр («Дорж байна», «Батдорж байна») биш
// «-гч» (нэр, үйлдэгч нэр: «Банзрагч байна»), орос нэр «Серж», «…вич» («Петрович байна») биш
const CONVERB_RE = /(?<!\p{L})\p{L}{2,}(?<!дор)(?<!г)(?<!ер)(?<!ви)[жч]\s+(?:байна|байгаа|байсан|байх|байн|бна|бн)(?!\p{L})/iu;
// «…сан / …сэн байна» (болсон байдал: «Гэмтсэн байна», «Хуурайшсан байна») — язгуур ≥ 3 үсэг («Хасан байна» нэр биш); «Лувсан»,
// «Баасан» (нэр) биш — дахин аудит 2026-12-12; «-насан» гийгүүлэгчийн ард («Энхнасан», «Батнасан» — нэр; «Унасан байна» — өгүүлбэр
// хэвээр) биш — эцсийн аудит 2026-12-12
const PERFECT_RE = /(?<!\p{L})\p{L}{3,}(?<!лув|луб|баа|[бвгджзйклмнпрстфхцчшщ]на)(?:сан|сэн|сон|сөн)\s+(?:байна|байгаа|бна|бн)(?!\p{L})/iu;
// «хамр-» зөвхөн «хамраа / хамрыг / хамрын» — «хамрагдах» (даатгалд хамрагдах) биш
const SENTENCE_BODY_RE = new RegExp(
  String.raw`(?<!\p{L})(?:нүүр|нүд|арьс|батга|батгу|батгы|толбо|толбы|хамар|хамр(?:аа|ыг|ын)(?!\p{L})|уруул|хацар|хацр|шарх|сорв|хоолой|толгой|гэдэс|гэдс|` +
    String.raw`цээж|хүзүү|нуруу|хумс|зовх|дух|` +
    // шинж (эрсдэлийн шалгалт баригдаагүй хэлбэр: «Их өвдлөө», «Хаван суугаад», «Хагарсан байна»)
    // («Ухаант», «Цусмаа», «Идээбаяр» мэт нэр биш — «ухаан», «цус», «идээ» зөвхөн дагавартай бүтэн үг)
    String.raw`өвд|өвч|хавд|хаван|хавагн|улай|загатн|тууралт|хорс|хагар|гууж|амьсга|гэмт|хуурайш|ширүүс|түлэгд|шат(?:сан|чих|аад)|` +
    String.raw`(?:ухаан(?:аа|ы|ыг|д|гүй)?|цус(?:аа|ан|ны|ыг)?|идээ(?:л\p{L}*|ш\p{L}*|тэй)?|хүнд)(?!\p{L})|` +
    // «Бие муу байна», «Дотор муу / эвгүй байна», «Хэцүү байна», «Халуун байна», «Хөндүүр байна», «Сул дорой байна», «Тарьсан
    // газар хатуурсан», «Товойсон», «Яр гарсан», «Хөх болсон» (нэр болж байв — дахин аудит 2026-12-12; «Хөхөө», «Хараа» нэр — тул
    // «хөх / хар» зөвхөн «бол-»-той; ганц «Дотор» — нэрийн жагсаалтын шалгалтад)
    String.raw`(?:бие|биеэ|муу|эвгүй|хэцүү|халуун|хөндүүр|дорой|яр|хатуу)(?!\p{L})|хатуур|товой|чинэр|хатгуул|гүвдр|цайр(?:сан|чих|аад|лаа|ч)|(?:хөх|хар)\s+бол(?:сон|чих|лоо|оод)|` +
    // «Хүндэрсэн», «Муудсан», «Муудлаа», «Цайрлаа» (эцсийн аудит 2026-12-12: нэр болж / утасны алхамд захиалга үүсгэж байв)
    String.raw`хүнд(?:эр|р)|мууд|` +
    String.raw`хэрэг(?:тэй|гүй)(?!\p{L}))`,
  'iu',
);
const LATIN_SENTENCE_WORDS = new Set(['bn', 'bna', 'bnaa', 'bnu', 'bnuu', 'baina', 'bainaa', 'uhaan', 'ukhaan', 'amisgal', 'amisgaa', 'zurh', 'zurkh', 'tsus',
  // «Aris», «Arsaa» — нэр байж болно (дахин аудит 2026-12-12): «арьс»-ыг бусад үг (үйл үг, «bn», «nuur») илрүүлнэ
  'nuur', 'nuuree', 'nuurend', 'nuurendee', 'nud', 'nude', 'nuduu', 'nuduud', 'ars', 'arisaa', 'batga', 'batgaa', 'tolbo', 'tolboo',
  'uruul', 'uruulaa', 'hamar', 'khamar', 'hamraa', 'hooloi', 'khooloi', 'tolgoi', 'tolgoigoo', 'sharh', 'sharx',
  // «Muu bn», «Haluun bn» (бие муу, халуурсан) — нэр биш (дахин аудит 2026-12-12)
  'muu', 'bie', 'hetsuu', 'khetsuu', 'haluun', 'khaluun', 'hunduur', 'khunduur', 'hatuu', 'khatuu',
  // «Ulaan Bolson», «Hoh Bolloo» (өнгө өөрчлөгдсөн), «Emch heregtei», «Tuslamj» — нэр биш (эцсийн аудит 2026-12-12)
  'bolson', 'bolloo', 'bolchihson', 'bolchihloo', 'bolchson', 'bolchloo', 'emch', 'emchid', 'heregtei', 'kheregtei', 'xeregtei']);
const LATIN_VERB_RE = /^[a-z]{2,}(?:aad|eed|ood|uud|hgui|xgui|khgui|chihlee|chihlaa|chihloo|chlaa|chlee|chloo|maar|meer|moor)$/;
/** Латин туслах үг «байна» — утасны алхамд дугаартай хамт ганцаараа / сул үгтэй / латин нэртэй бол өгүүлбэрийн шинж БИШ («99112233 bn») */
const LATIN_COPULA = new Set(['bn', 'bna', 'bnaa', 'bnu', 'bnuu', 'baina', 'bainaa']);
/**
 * Утасны алхамд дугаартай хамт бичдэг латин сул үг («utas 99112233», «Ene 99112233 dugaar shuu», «Minii utas bol 99112233 bn»,
 * «99112233 eej mini», «My number is 99112233», «Bayarlalaa 99112233») — isPhoneStepSentence-ийн ЗӨВШӨӨРӨГДСӨН жагсаалт: үүнээс
 * өөр латин үг (том үсгээр эхэлсэн нэрээс бусад) өгүүлбэр
 */
const PHONE_FILLER_LATIN = new Set([
  'utas', 'utasnii', 'utsaa', 'utasaa', 'dugaar', 'dugaaraa', 'dugaaraar', 'dugaart', 'dugaariin', 'dugaariig', 'minii', 'mini', 'minih', 'manai', 'maani',
  'mani', 'mine', 'minee', 'mni', 'tanii', 'tani', 'ene', 'end', 'ter', 'bol', 'bolno', 'bolnoo', 'shuu', 'shu', 'dee', 'de', 'daa', 'yum', 'ym', 'ruu',
  'luu', 'ru', 'lu', 'deer', 'uu', 'yu', 'viber', 'vaiber', 'whatsapp', 'telegram', 'wechat',
  // хэзээ залгах («99112233 oroi zalgaarai», «ajliin tsagaar») — үйл үг биш
  'ajliin', 'tsagaar', 'tsagt', 'oroi', 'oroin', 'ugluu', 'ugluunii', 'udur', 'udriin', 'margaash', 'unuudur', 'umnu', 'umnuh',
  // хэний дугаар («99112233 eej mini», «nuhriin dugaar») — эцсийн аудит 2026-12-12
  'eej', 'eejiin', 'eejin', 'aav', 'aavin', 'aaviin', 'egch', 'egchiin', 'ah', 'ahiin', 'akh', 'duu', 'duugiin', 'nuhur', 'nuhriin', 'nukhur', 'nukhriin',
  'ehner', 'ehneriin', 'ekhner', 'huu', 'huugiin', 'khuu', 'ohin', 'ohinii', 'okhin', 'naiz', 'naizin',
  // хариу, талархал
  'za', 'zaa', 'ok', 'okay', 'oki', 'okey', 'okei', 'okie', 'okk', 'kk', 'tiim', 'tiimee', 'mun', 'zuv', 'yes', 'bayarlalaa', 'bayrlalaa', 'bayarllaa',
  'bayrllaa', 'barlalaa', 'bayrlaa', 'bayarlaa', 'bayartai', 'bayrtai', 'hairtai', 'thanks', 'thank', 'you', 'thx', 'ty',
  // англи
  'my', 'is', 'number', 'num', 'no', 'phone', 'mobile', 'tel', 'call', 'me', 'please', 'pls', 'plz', 'the', 'this', 'it', 'its', 'here', 'am']);
const DICTATION_TAIL_RE = /\s+(?:гэж|гээд)\s+(?:бич|оруул|тэмдэглэ)\p{L}*(?:\s+(?:өгөөрэй|өгнө\s+үү|өгөөч|үү))?[.!]*$/iu;
/**
 * Нэрээ хэлсэн латин хэлбэр: том үсгээр эхэлсэн ≤ 3 үг (эсвэл «Б.» эхний үсэг) + латин туслах үг «bn / baina» — «Bold bn»,
 * «Bat-Erdene baina», «Б.Болд bn» (кирилл «Бат Болд байна» шиг нэр; бие даасан дахин аудит 2026-12-12). Нэрийн хэсэгт латин
 * өгүүлбэрийн үг байвал («Havdaad bn», «Nuur Havdaad bn», «Mahmood bn» — сүүлийнх нь ховор, аюулгүй тал) өгүүлбэр хэвээр
 */
// Хоёр эхний үсэг («B. B. Bold bn»), туслах үгийн том үсэг («Bold BN») — эцсийн аудит 2026-12-12. БҮХЭЛДЭЭ том үсгээр бичсэн нэр
// («BOLD BN») — ажилтанд хэвээр: жагсаалтад ороогүй том үсэгтэй шинж («OVCHTEI BN», «UHAANGUI BN») нэр болж байв (дахин шалгалт
// 2026-12-12). Жижиг үсгээр бичсэн нэр («bold bn») — ажилтанд хэвээр (нэр эсвэл өгүүлбэр гэдгийг ялгах шинж алга)
const LATIN_NAME_WORD = String.raw`\p{Lu}\p{Ll}+`;
const LATIN_NAME_INTRO_RE = new RegExp(String.raw`^((?:\p{Lu}\.\s?){0,2}${LATIN_NAME_WORD}(?:[\s-]${LATIN_NAME_WORD}){0,2})\s+` +
  String.raw`(?:bn|bna|baina|bainaa|Bn|Bna|Baina|Bainaa|BN|BNA|BAINA|BAINAA)[.!]*$`, 'u');
/**
 * Латин галигаар бичсэн шинжийн үйл үг (том үсгээр эхэлсэн ч): «…san / …sen bn» (болсон байдал — «Havdsan bn», «Gemtsen bn»),
 * «…j / …ch bn» (одоо — «Havdaj baina», «Ulaij baina», «Ovdoj bn»), шинжийн язгуур + «-laa / -lee» («Tuurlaa bn»). Кирилл
 * PERFECT_RE / CONVERB_RE-тэй ижил үл хамаарах нэр: «Luvsan», «Baasan», «Hasan» (язгуур < 3), «Dorj», «Batdorj», «Banzragch»;
 * «Jargalaa», «Gerlee» (язгуур шинжийн биш) — нэр. Дахин аудит 2026-12-12: эдгээр нэр болж (эсвэл нэрийг дахин асуусаар) байв
 */
// «Khasan», «Hassan», «Enkhnasan», «Batnasan» (нэр) — «-san»-ий өмнөх «kha / has», гийгүүлэгч + «na» биш («Unasan» — өгүүлбэр хэвээр;
// эцсийн аудит 2026-12-12)
const LATIN_INTRO_VERB_RE = /^(?:[a-z]{3,}(?<!luv|lub|baa|kha|has|[bcdfghjklmnpqrstvwxz]na)s[aeiou]n|[a-z]{2,}(?<!dor)(?<!g)(?<!er)(?<!vi)(?:j|ch)|(?:k?h[ao]vd|ula[iy]|[ou]vd|zagatn|k?hoors|tuur|gemt|k?hagar|guuj|shat|idee|yar)[a-z]*l(?:aa|ee|oo))$/;
/**
 * Латин галигийн ШИНЖИЙН язгуур — том үсгээр эхэлсэн ч («Havdsan», «Havantai», «Harshlaa», «Tsairlaa», «Yaaraltai baina»), англи
 * үг («Swelling», «Emergency», «Help»). Эцсийн аудит 2026-12-12: эдгээр нэрийн алхамд нэр болж (эсвэл «Havantai baina» → «Havantai»),
 * утасны алхамд дугаартай хамт захиалга үүсгэж байв. Нэрэнд түгээмэл эхлэлтэй давхцахгүй язгуур л («Idee-», «Tsus-» — «Идээбаяр»,
 * «Цусмаа» нэр тул зөвхөн дагавартай; «Tuul», «Khaliun», «Ulaanaa», «Khorloo» — нэр хэвээр; 4500+ нэрийн хэлбэрээр шалгасан).
 * Дахин шалгалт (2026-12-12): «-тай / -тэй / -той» тэмдэг нэр («Ovchtei», «Batgatai», «Tolbotoi», «Sharhtai» — язгуур ≥ 3 үсэг:
 * «Altai» нэр), «-гүй» («Uhaangui» — язгуур ≥ 4: «Nergui» нэр), «өвч», «хүнд», «дордсон», «чинэрсэн», «ширүүссэн», англи
 * sore / acne / nausea / red / hot / dry / headache…; англи богино үг БҮТЭН үгээр л («hurt» — «Hurtsbaatar» нэр биш; «Red baina»
 * main дээр нэрийг дахин асуудаг байсан — «Bold bn» → «Bold» дүрмээс хойш нэр болж байв)
 */
const LATIN_SYMPTOM_RE = new RegExp('^(?:(?:k?h|x)(?:avd|avan|avagn|arsh|oors|ors[oj]|agar|o(?:k?h|x)or|aluur|aluun|uurai|und(?:e?r|$)|atuur)|' +
  'ulai|ulay|zagatn|tuur|[ou]vd|[ou]vch|gemt|guuj|muud|tsair|dord(?:l|s|oo|ch)|ya{1,2}ral|tulegd|tovoi|chiner|shir[uv][uv]s|' +
  'shat(?:aad|san|sen|chih|laa|j$)|idee(?:tei|l|sh)|tsus(?:tai|ar|ra)|tusla|temperatur|[a-z]{3,}(?:tai|tei|toi)$|[a-z]{4,}gui$|' +
  'swell(?:s|ed|ing)?$|swollen$|allerg|rash(?:es)?$|itch(?:y|ing|es)?$|pain(?:s|ful)?$|hurts?$|hurting$|burn(?:s|ed|ing|t)?$|' +
  'bleed(?:s|ing)?$|blood(?:y)?$|breath(?:e|es|ing|less)?$|emergenc|urgent|help$|sos$|infect|fever|dizz|faint|sick$|injur|wound|' +
  'bruis|numb$|sore$|aches?$|aching$|acne$|pimples?$|pus$|hives$|blisters?$|nause|vomit|unwell$|irritat|inflam|red(?:ness)?$|hot$|warm$|' +
  'dry$|ill$|scars?$|bumps?$|lumps?$|sting(?:s|ing)?$|tender(?:ness)?$|puff(?:y|ed|iness)$|swole$|peel(?:s|ed|ing)?$|tingl|headaches?$|' +
  'discharge$|ooz(?:e|es|ing)$|crust(?:y|s)?$|crack(?:ed|s)?$|emergens)');
const isLatinSentenceWord = (/** @type {string} */ w) => {
  const x = w.toLowerCase();
  return LATIN_SENTENCE_WORDS.has(x) || LATIN_VERB_RE.test(x) || LATIN_INTRO_VERB_RE.test(x) || LATIN_SYMPTOM_RE.test(x);
};
/** «Bold bn» → «Bold» (нэрийн хэсэг); нэрийн хэсэгт латин өгүүлбэрийн / шинжийн үг байвал («Havdaad bn», «Havdsan bn») null */
const latinIntro = (/** @type {string} */ s0) => {
  const m = LATIN_NAME_INTRO_RE.exec(s0);
  return m && !(m[1].match(/[A-Za-z]+/g) ?? []).some(isLatinSentenceWord) ? m[1] : null;
};
const sentenceText = (text) => String(text ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().replace(DICTATION_TAIL_RE, '');
/**
 * Нэрийн алхамд «Bold bn», «Bat-Erdene baina» → «Bold», «Bat-Erdene» (engine нэрийг үүгээр авна: өмнө нь «Bold bn» гэж хадгалж,
 * «Bold baina»-д нэрийг дахин асуусаар байв — дахин аудит 2026-12-12); ийм хэлбэр биш бол null. parseName өөрчлөгдөхгүй
 */
export const latinIntroName = (text) => latinIntro(sentenceText(text));
export function isSentenceLike(text) {
  const s0 = sentenceText(text);
  // «Bold bn» — нэр + туслах үг: туслах үгийг хасна (нэрийн хэсэгт латин өгүүлбэрийн үг байвал — «Havdaad bn» — хасахгүй)
  const s = latinIntro(s0) ?? s0;
  // Товчны үг («болих», «цуцлах», «1») ба цэвэр «тийм» — өгүүлбэр биш (step өөрөө уншина)
  if (!s || parseAskAnswer(s) === 'y' || parseTyped(s)) return false;
  if (SENTENCE_VERB_RE.test(s) || CONVERB_RE.test(s) || PERFECT_RE.test(s) || SENTENCE_BODY_RE.test(s)) return true;
  // Латин үйл үгийн төгсгөл — ЖИЖИГ үсгээр эхэлсэн үгэнд л («Mahmood», «Saeed» нэр биш); шинжийн язгуур — том үсгээр ч
  return (s.match(/[A-Za-z]+/g) ?? []).some((w) => LATIN_SENTENCE_WORDS.has(w.toLowerCase()) || LATIN_SYMPTOM_RE.test(w.toLowerCase()) ||
    (/^[a-z]/.test(w) && LATIN_VERB_RE.test(w)));
}

/**
 * Утасны алхамд дугаартай хамт бичдэг холбогдох / захиалах хэллэг — өгүүлбэрийн шинжид ТООЦОХГҮЙ (хасаад шалгана): «… руу
 * залгаарай / залгаад өгөөрэй / залгаад өгнө үү», «… дээр холбогдоорой / холбогдож өгөөрэй», «… дугаараар захиалаарай / захиалъя»,
 * «… бүртгээрэй / оруулаарай / тэмдэглээрэй», «… руу мессеж / смс бичээрэй / явуулаарай / илгээгээрэй», «… цаг авмаар байна /
 * аваарай»; латин хос нь («ruu zalgaarai», «zalgaad ugnu uu», «zahialmaar bn», «tsag avmaar bn», «sms bichiarai»). PR B-ийн бие
 * даасан шалгалт (2026-12-12, MINOR): эдгээр дугаар өгөх ердийн хэлбэр ажилтанд шилжиж байв. Зөвхөн эдгээр үгийг хасна — бусад
 * үг хуучнаар шалгагдана («99112233 залгаарай, нүүр хавдаад байна» — өгүүлбэр)
 */
const CONTACT_PHRASE_RE = new RegExp(String.raw`(?<!\p{L})(?:(?:залга|холбогд|захиал|бүртгэ|оруул|тэмдэглэ)\p{L}*|(?:мессеж|мсж|смс|sms|msg|msj|мэдээлэл)\s+(?:бич|явуул|илгээ)\p{L}*|` +
  String.raw`цаг\s+ав\p{L}*)(?:\s+өг\p{L}*)?(?!\p{L})`, 'giu');
const LATIN_CONTACT_RE = /(?<![a-z])(?:(?:zalga|holbog|kholbog|zahial|zakhial|burtge|oruul|temdegle|yari)[a-z]*|(?:msj|msg|sms|mesej|messej|message|medeelel)\s+(?:bich|yavuul|ilgee)[a-z]*|(?:tsag|tsg)\s+av[a-z]*)(?:\s+ug[a-z]*)?(?![a-z])/gi;
/**
 * Утасны алхамд бичсэн бичвэр ӨГҮҮЛБЭР мөн үү (эзэмшигчийн шийдвэр 2026-12-12, PR 80-ийн шалгалтын MAJOR 2) — тийм бол engine
 * захиалга ҮҮСГЭХГҮЙ (дугаартай ч), ажилтанд. Кирилл — нэрийн алхмын дүрэм (isSentenceLike-ийн үйл үг, бие / шинжийн үг). Латин:
 *  - `booking: true` (хүчинтэй дугаартай — захиалга үүсэх гэж буй) — ЗӨВШӨӨРӨГДСӨН жагсаалт: латин үг бүр дараахын нэг байх ёстой,
 *    үгүй бол өгүүлбэр: туслах үг «bn / baina», дугаар өгөх сул үг (PHONE_FILLER_LATIN: «utas», «dugaar», «minii», «eej»,
 *    «bayarlalaa», «my number is»…), ганц үсэг («B. Bold»), том үсгээр эхэлсэн НЭР — шинжийн үг биш («Bold», «Batdorj», «Khasan»,
 *    «Enkhnasan»; «Havantai», «Harshlaa», «Swelling», «Mahmood» биш — isLatinSentenceWord), өгсөн нэрийн үг (`knownName` —
 *    «99112233 bold», «99112233 BOLD», нэр нь «Bold» бол). Бүхэлдээ том үсэгтэй бусад үг («99112233 OVCHTEI BN») — өгүүлбэр
 *    (дахин шалгалт 2026-12-12: жагсаалтад ороогүй том үсэгтэй шинж захиалга үүсгэж байв). Эцсийн аудит (2026-12-12, MAJOR): өмнө нь латин шинжийн
 *    ЖАГСААЛТААР шалгадаг байсан тул жагсаалтад ороогүй шинж («99112233 havdana», «… harshlaa», «… tuuralttai», «… yaaraltai»,
 *    «… my face is swollen», «Swelling 99112233») захиалга үүсгэж байв;
 *  - `booking: false` (хүчинтэй дугааргүй — захиалга үүсэхгүй; хуучнаар дахин асууна / AI зам) — латин өгүүлбэрийн / шинжийн үг
 *    (isLatinSentenceWord) байвал л өгүүлбэр; туслах үг «bn» — бусад үг бүгд сул / нэр биш бол («991122334 gehdee Bold» — дахин асууна).
 * Холбогдох / захиалах хэллэгийг («ruu zalgaarai», «zahialmaar bn», «мэдээлэл явуулаарай») өмнө нь хасна.
 * Мэдэж үлдээсэн (аюулгүй тал — ажилтанд, захиалгагүй): «99112233 margaash irne», «99112233 bat» мэт бусад латин үг, «99112233 bolj
 * bn», «99112233 болж байна уу» («хар болж байна» мэт шинжийг алгасахгүйн тулд)
 */
export const isPhoneStepSentence = (text, { knownName = null, booking = true } = {}) => {
  const s = sentenceText(String(text ?? '').replace(CONTACT_PHRASE_RE, ' ').replace(LATIN_CONTACT_RE, ' '));
  if (!s || parseAskAnswer(s) === 'y' || parseTyped(s)) return false;
  if (SENTENCE_VERB_RE.test(s) || CONVERB_RE.test(s) || PERFECT_RE.test(s) || SENTENCE_BODY_RE.test(s)) return true;
  const known = new Set(String(knownName ?? '').normalize('NFKC').toLowerCase().match(/[a-z]+/g) ?? []);
  const words = s.match(/[A-Za-z]+/g) ?? [];
  const neutral = (/** @type {string} */ w) => {
    const l = w.toLowerCase();
    return w.length === 1 || LATIN_COPULA.has(l) || PHONE_FILLER_LATIN.has(l) || known.has(l) ||
      (/^[A-Z][a-z]+$/.test(w) && !isLatinSentenceWord(w));
  };
  if (booking) return !words.every(neutral);
  const copulaFree = words.every(neutral);
  return words.some((w) => (LATIN_COPULA.has(w.toLowerCase()) ? !copulaFree : isLatinSentenceWord(w)));
};

/**
 * Урсгалын өөрийн шилжүүлэлтийн текст (нэрийн алхамд өгүүлбэр г.м.) — сэдвийг бичвэрээр нь сонгоно: AI замын кодын дохиогүй
 * үеийн дүрэмтэй ижил (social/handoff-topic.js): хүнд шинж — латин галигаар ч («uruul havdaad bn») — 103-тай яаралтай текст,
 * жирэмсэн, бүтээгдэхүүн…, бусад нь ерөнхий «хариуцсан ажилтанд шилжүүллээ».
 */
export const renderHandoff = (text, clinicPhone = '') => msg(handoffTemplate(handoffTopic({ text: String(text ?? '') }), clinicPhone), []);

/* ---------- Нууцлах бичвэрийн ангилал (утасны алхам, урсгал тасарсны дараах цонх) ---------- */

/** NFKC (бүтэн өргөнтэй / дугуйлсан цифр → энгийн), үл үзэгдэх тэмдэгт (тэг өргөнтэй зай, чиглэлийн тэмдэг)-ийг хасаж, зайг нэгтгэнэ */
const tidy = (text) => String(text ?? '').normalize('NFKC').replace(/\p{Cf}/gu, '').replace(/\s+/g, ' ').trim();
/** Нууцлалын тэмдэг — redactForLlm «За 99112233»-ыг РД, 9 оронтой тоог урт дугаар гэж тэмдэглэдэг; утасны алхамд бүгд = дугаар */
const PII_TOKEN = String.raw`\[(?:утас|РД|дугаар)\]`;
/**
 * Дугаар байж болзошгүй цифрийн бөөгнөрөл: ≥ 7 цифр; цифрүүдийн хооронд үсэг, цифр, «:» БИШ ≤ 3 тэмдэгт — зай, цэг, зураас
 * (урт зураас ч), таслал, налуу зураас, хаалт, тэмдэгт («9911 - 2233», «9911–2233», «9911/2233», «9911,2233», «99.11.22.33»).
 * Үсэг / «:» бөөгнөрлийг таслана: «12 сарын 9», «10:00», «50000 төгрөг» (5 цифр) таарахгүй.
 */
const DIGIT_RUN = String.raw`\+?\p{Nd}(?:[^\p{L}\p{N}:]{0,3}\p{Nd}){6,}`;
const PHONE_PARTS_RE = new RegExp(`${PII_TOKEN}|${DIGIT_RUN}`, 'gu');
/** Мянгатын таслалтай дүн («1,500,000») — дугаар биш (цифрүүд нь гар утасны дугаар болж байвал — «99,112,233» — дугаар хэвээр) */
const MONEY_RE = /^\p{Nd}{1,3}(?:,\p{Nd}{3})+$/u;
/** Мянгатаар бүлэглэсэн тоо («1 500 000», «59,000,000») — араас нь «₮ / төг» дагавал мөнгөн дүн */
const GROUPED_RE = /^\p{Nd}{1,3}(?:[ ,]\p{Nd}{3})+$/u;
const MONEY_AFTER_RE = /^\s?(?:₮|төг)/iu;
/** Монгол гар утасны хэлбэр (8 орон, 5–9-өөр эхэлнэ; 976 угтвартай байж болно) — «99112233 төг» дугаар хэвээр */
const MOBILE_DIGITS_RE = /^(?:976)?[5-9]\p{Nd}{7}$/u;
const YMD = String.raw`(?:19|20)\p{Nd}{2}[./-](?:0?[1-9]|1[0-2])[./-](?:0?[1-9]|[12]\p{Nd}|3[01])`;
const MONTH_DAY = String.raw`(?:0?[1-9]|1[0-2])\/(?:0?[1-9]|[12]\p{Nd}|3[01])`;
const HOUR = String.raw`(?:[01]?\p{Nd}|2[0-3])`;
const CLOCK = `${HOUR}:[0-5]\\p{Nd}`;
/** Цифрийн цуваа нь он-сар-өдөр («2026.12.09», «2026-12-09 10» — араас нь «:00» цаг дагасан) — дугаар биш */
const YMD_RUN_RE = new RegExp(`^${YMD}(?:\\P{Nd}{1,3}\\p{Nd}{1,2})?$`, 'u');
/** БҮТЭН бичвэр нь огноо / цаг («2026.12.09 10:00», «12/09», «12/09 14:30», «14:30») эсвэл мөнгөн дүн («59,000,000», «50000₮») —
 *  утасны алхамд ч хуваан бичсэн дугаарын хэсэг БИШ. Нарийн (4-р шалгалт): цаг — зөвхөн «:»-тай, сар/өдөр — зөвхөн «/»-тай
 *  («22.33», «12.30», «99.11» цэгтэй хос нь дугаарын хэсэг байж болно); цифрүүд нь гар утасны дугаар болж байвал («99,112,233»)
 *  мөнгөн дүн гэж ҮЗЭХГҮЙ */
const DATE_TIME_RE = new RegExp(`^(?:(?:${YMD}|${MONTH_DAY})(?:\\s(?:${CLOCK}|${HOUR}))?|${CLOCK})$`, 'u');
const AMOUNT_ONLY_RE = /^(?:\p{Nd}{1,3}(?:,\p{Nd}{3})+\s?₮?|[\p{Nd} ,.]+\s?₮)$/u;
const notNumberPiece = (s) => DATE_TIME_RE.test(s) || (AMOUNT_ONLY_RE.test(s) && (s.includes('₮') || !MOBILE_DIGITS_RE.test(s.replace(/\P{Nd}/gu, ''))));
/** @param {string} s  tidy() хийсэн текст  @returns {{ start: number, end: number, raw: boolean }[]}  raw — түүхий цифр (тэмдэг биш) */
function phoneParts(s) {
  const out = [];
  for (const m of s.matchAll(PHONE_PARTS_RE)) {
    const raw = !m[0].startsWith('[');
    const end = m.index + m[0].length;
    if (raw) {
      const mobile = MOBILE_DIGITS_RE.test(m[0].replace(/\P{Nd}/gu, ''));
      if ((MONEY_RE.test(m[0]) && !mobile) || YMD_RUN_RE.test(m[0])) continue;
      if (MONEY_AFTER_RE.test(s.slice(end)) && (GROUPED_RE.test(m[0]) || !mobile)) continue;
    }
    out.push({ start: m.index, end, raw });
  }
  return out;
}
/** Дугаарын хэсэг бүрийг «[утас]» болгоно (бусад үг, тэмдэгт хэвээр) */
function maskParts(s, parts) {
  let out = s;
  for (let i = parts.length - 1; i >= 0; i--) out = `${out.slice(0, parts[i].start)}${PHONE_MASK}${out.slice(parts[i].end)}`;
  return out;
}
/**
 * Бичвэр дэх ТҮҮХИЙ цифрийн бөөгнөрлийг л «[утас]» болгосон хувилбар — үг, утга хэвээр (эрсдэлийн дохиотой бичвэрт: агуулгыг
 * нуухгүй, зөвхөн ерөнхий шүүлтүүрийн алдсан дугаарыг). Түүхий бөөгнөрөл байхгүй бол null.
 */
export function redactPhoneParts(text) {
  const s = tidy(text);
  const parts = phoneParts(s);
  return parts.some((p) => p.raw) ? maskParts(s, parts) : null;
}
/**
 * Утасны дугаар агуулж болзошгүй бичвэр: нууцлалын тэмдэг («[утас]», «[РД]», «[дугаар]»), эсвэл ≥ 7 цифрийн бөөгнөрөл
 * (ерөнхий шүүлтүүр redactForLlm нууцалдаггүй хэлбэрүүд ч: «Утас-99112233», «99112233 төг», «9911 - 2233», «9911/2233»).
 */
export const isPhoneLike = (text) => phoneParts(tidy(text)).length > 0;

/** Дугаарын хажууд ирдэг, өөр утга нэмдэггүй үгс («Утас: 99112233», «За 99112233 шүү», «Миний дугаар 99112233 байна») */
const PHONE_FILLER = new Set(['за', 'заа', 'утас', 'утасны', 'утсаа', 'утсны', 'дугаар', 'дугаараа', 'дугаарыг', 'миний', 'маань', 'минь', 'нь', 'энэ', 'бол',
  'шүү', 'шдээ', 'шд', 'байна', 'гэсэн', 'гар', 'холбоо', 'барих', 'холбогдох', 'utas', 'dugaar', 'za', 'tel', 'phone', 'mobile', 'number']);
/** Гар утасны хэлбэртэй дугаарын ард ирсэн мөнгөний үг («99112233 төг») — дугаартай үед л туслах үг */
const MONEY_WORDS = new Set(['төг', 'төгрөг']);
/** Нэрээ хэлж буйг заасан үгс (дугаарын хажууд: «Нэр Дорж, утас 99112233») */
const NAME_WORDS = new Set(['нэр', 'нэрийг', 'нэрээ', 'овог', 'намайг', 'гэдэг']);
/** «Миний нэр …», «Нэр: …», «… гэдэг» — нэрээ хэлж буй нь тодорхой */
const NAME_MARKER_RE = /^(?:миний\s+нэр(?:ийг)?\s|нэр(?:ийг)?\s*[:-]\s*\p{L})|\sгэдэг$/iu;

/** Нэг үсгийн зөрөө (солих / нэмэх / хасах) */
function oneEdit(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return short.slice(i) === long.slice(i + 1);
}
/** Бичсэн үг захиалгад өгсөн нэрийн үгтэй таарах эсэх: ижил, нэг нь нөгөөгийнхөө эхлэл («Доржоо» ~ «Дорж»), нэг үсгийн зөрөө */
function nearKnown(w, k) {
  if (w === k) return true;
  const [short, long] = w.length <= k.length ? [w, k] : [k, w];
  if (short.length >= 3 && long.startsWith(short)) return true;
  return short.length >= 4 && oneEdit(w, k);
}
/** Бичсэн үгс захиалгад аль хэдийн өгсөн нэртэй таарах эсэх (үг бүр таарсан, эсвэл нэг үсгийн товчлол) */
function matchesKnown(words, knownName) {
  const plain = words.map((w) => w.toLowerCase().replace(/[.-]/g, '')).filter(Boolean);
  const known = String(knownName ?? '').toLowerCase().split(/[\s.-]+/u).filter((k) => k.length >= 2);
  return known.length > 0 && plain.some((w) => w.length > 1) && plain.every((w) => w.length === 1 || known.some((k) => nearKnown(w, k)));
}
/**
 * Бичсэн үгс өгсөн нэрийн үгстэй ЯГ таарах эсэх (том / жижиг үсэг хамаагүй; зураас / цэгээр хуваана; нэг үсгийн товчлол болно).
 * `matchesKnown` шиг ойролцоо БИШ: «Батгатай», «батга болдоггүй» нь «Бат Болд»-той ойролцоо боловч өгсөн нэр биш — тийм бичвэрийг
 * «танигдсан оролт» гэж үзвэл уншаагүй агуулга тэмдэглэгдэхгүй үлдэнэ (7-р шалгалт). Зөвхөн `isNameGuess`-д; маскийн дүрэм хэвээр.
 */
function exactKnown(words, knownName) {
  const plain = words.flatMap((w) => w.toLowerCase().split(/[.-]+/u)).filter(Boolean);
  const known = new Set(String(knownName ?? '').toLowerCase().split(/[\s.-]+/u).filter((k) => k.length >= 2));
  return known.size > 0 && plain.some((w) => w.length > 1) && plain.every((w) => w.length === 1 || known.has(w));
}
/**
 * Үгс нь ТОДОРХОЙ нэр мөн үү (нэрийн хэлбэрийг parseName шалгасны дараа). Богино өгүүлбэр («Нүүр хорсоод байна», «Арьс
 * хуурайшаад», «Цуцлаарай») нэрийн хэлбэртэй ч нэр БИШ — тэдгээрийг нууцалж, AI-гүй хариулбал эмнэлгийн агуулга алдагдана. Иймээс
 * зөвхөн: нэрээ хэлж буйг заасан (`marked`); захиалгад өгсөн нэртэйгээ таарсан (`knownName`); товчлолтой («Б. Дорж», «Б.Дорж»,
 * «Дорж Б.»); эсвэл нэг мөрөнд ≥ 2 үг БҮГД том үсгээр эхэлсэн («Дорж Сүрэн», «Дорж Б» — `titledOk`: мөр шилжсэн, өгүүлбэрийн
 * цэгтэй бичвэрт гар утасны гар өөрөө том үсэг тавьдаг тул тэнд ҮГҮЙ). Бусад нь нэр гэж ТООЦОГДОХГҮЙ (хуучнаар AI замд).
 * @param {string[]} words @param {string|null|undefined} knownName @param {boolean} marked @param {boolean} titledOk
 */
function nameShape(words, knownName, marked, titledOk) {
  if (!words.length) return false;
  if (marked) return true;
  if (matchesKnown(words, knownName)) return true;
  // Товчлол: «Б.Дорж» (нэг үг), «Б. Дорж», «Дорж Б.»
  if (words.length === 1) return /^\p{L}\.\p{L}{2,}$/u.test(words[0]);
  if (words.some((w) => /^\p{L}\.$/u.test(w)) && words.every((w) => /^\p{L}\.$/u.test(w) || w.replace(/[.-]/g, '').length >= 2)) return true;
  return titledOk && words.every((w) => /^\p{Lu}(?:[\p{L}-]*|\.)$/u.test(w));
}
/** Нэг мөр (мөр шилжээгүй) бичвэр эсэх — «том үсгээр эхэлсэн үгс = нэр» дүрмийн нөхцөл */
const oneLine = (text) => !/[\n\r\u2028\u2029]/u.test(String(text ?? '').trim());
/**
 * Бичвэр БҮХЭЛДЭЭ тодорхой нэр мөн үү — утасны алхамд / тасарсны дараах цонхонд «[нэр]» болгох цорын ганц нөхцөл (нэрийн
 * алхам өөр: тэнд бичсэн бүх бичвэр нэрийн оролдлого). @param {string|null} [knownName] захиалгад аль хэдийн өгсөн нэр
 */
export function isClearlyName(text, knownName = null) {
  const s = tidy(text);
  const core = parseName(s);
  return Boolean(core) && nameShape(core.split(' '), knownName, NAME_MARKER_RE.test(s), oneLine(text));
}

/**
 * Нэг бичвэрийг нууцлалын үүднээс ангилна (engine-ийн утасны алхам ба privateMasks ИЖИЛ дүрмээр — хадгалалт, хариу зөрөхгүй):
 *   · 'phone' — дугаар л (дан, эсвэл «утас / миний дугаар / за / шүү» мэт үгтэй, эсвэл хажууд нь тодорхой нэртэй):
 *     БҮТЭН мессеж «[утас]»; engine дугаарыг дахин асууна. `fragments` (идэвхтэй утасны алхам): үсэггүй ≥ 3 цифр («9911»,
 *     «991122») ч мөн — хуваан бичсэн дугаарын хэсэг (огноо / цаг «14:30», «12/09», мөнгөн дүн «50,000», «50000₮» биш);
 *   · 'mixed' — дугаар + ӨӨР агуулга («99112233 гэхдээ маргааш очиж болох уу»): зөвхөн цифрийн бөөгнөрөл «[утас]» болно,
 *     үлдсэн нь хэвээр — AI хариулна (эмнэлгийн агуулга нуугдахгүй);
 *   · 'name' — дугааргүй, тодорхой нэр (isClearlyName): «[нэр]»; engine «Нэр засах» товч руу заана;
 *   · null — бусад бүх бичвэр: нууцлахгүй, хуучнаар AI замд.
 * Эрсдэлийн дохиог ЭНД шалгахгүй — дуудагч (privateMasks, engine.handle) өмнө нь шалгана.
 * @param {{ knownName?: string|null, fragments?: boolean }} [opt]
 * @returns {null | { kind: 'phone'|'mixed'|'name', mask: string, raw?: boolean }}  raw ('mixed') — түүхий цифр сольсон эсэх
 */
export function classifyPrivate(text, opt = {}) {
  const c = classify(text, opt);
  if (!c) return null;
  const { guess: _guess, ...rest } = c;
  return rest;
}
/**
 * Утасны алхамд `classifyPrivate` «нэр» гэж авсан хэсэг (дан нэр, эсвэл дугаарын хажуугийн нэр) нь захиалгад аль хэдийн өгсөн
 * нэртэй ЯГ ТААРААГҮЙ юу — хэлбэрээр нь (том үсгээр эхэлсэн үгс, «… гэдэг», «миний нэр …», «Б. Дорж») эсвэл өгсөн нэртэй
 * ойролцоогоор нь («Батгатай» ~ «Бат») л нэр гэж ТААСАН. Тийм бичвэр
 * хаягддаг (нэр болохгүй, «[нэр]» / «[утас]» болж нуугдана) — «Нүүр Хорсоод», «нүүр хорсоод гэдэг» мэт өгүүлбэр ч энд ордог тул
 * engine түүнийг «хэн ч уншаагүй» гэж тэмдэглэнэ. Өгсөн нэрээ давтсан («Бат Болд», «Миний нэр Бат Болд») бол танигдсан оролт.
 */
export const isNameGuess = (text, knownName = null) => classify(text, { knownName, fragments: true })?.guess === true;
/**
 * Утасны алхамд ХҮЧИНТЭЙ дугаартай хамт ирсэн, ТАНИГДААГҮЙ үлдэгдэл (2026-12-20, нийлэг шалгалт) — хоосон бол л engine захиалга
 * үүсгэнэ; үгүй бол захиалгагүй, хариуцсан ажилтанд (FAIL-CLOSED). Өмнө нь энд ЗӨВХӨН хориглосон хэлбэрийг (өгүүлбэр, шинжийн үг —
 * isPhoneStepSentence) хайдаг байсан тул жагсаалтад ороогүй бичвэр («99112233 халуунтай байна», үсгийн алдаатай, кирилл-латин
 * холимог үг), нэрийн тэмдэгтэй дурын үг («Миний нэр Хялбар, утас 99112233»), өгсөн нэр + өөр үг («Бат Болд 99112233 маргааш»),
 * таамагласан өөр нэр («Нэр Дорж Сүрэн 99112233», «99112233 Hurtsbaatar») захиалга үүсгэж, бичвэрийг хэн ч уншдаггүй байв.
 * Танигдсан = ЗӨВШӨӨРӨГДСӨН жагсаалт (шинж, онош таамаглахгүй — үгийн утгыг тайлбарлахгүй): дугаар өгөх сул үг (PHONE_FILLER,
 * PHONE_FILLER_LATIN), туслах үг «bn / baina», нэрийг заасан үг («нэр», «гэдэг»), мөнгөний үг, холбогдох / захиалах хэллэг
 * (CONTACT_PHRASE_RE, LATIN_CONTACT_RE), латин жагсаалтын кирилл хос (талархал, «руу / дээр»), ганц үсэг (эхний үсэг — «Б.Болд»),
 * захиалгад аль хэдийн ӨГСӨН нэрийн үг (жижиг / том үсгээр ч; галиг — «Bat Bold» ≠ «Бат Болд» — танигдаагүй). Дугаарын хэсэгт
 * (phoneParts) ороогүй цифр — танигдаагүй. Эможи, цэг таслал — тооцохгүй.
 * @returns {string[]}  танигдаагүй үгс (жижиг үсгээр)
 */
export function phoneStepLeftover(text, knownName = null) {
  const s = tidy(text);
  const parts = phoneParts(s);
  let rest = s;
  for (let i = parts.length - 1; i >= 0; i--) rest = `${rest.slice(0, parts[i].start)} ${rest.slice(parts[i].end)}`;
  rest = rest.replace(CONTACT_PHRASE_RE, ' ').replace(LATIN_CONTACT_RE, ' ');
  const known = new Set(String(knownName ?? '').normalize('NFKC').toLowerCase().split(/[^\p{L}]+/u).filter(Boolean));
  return (rest.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !(/^\p{L}$/u.test(w) || PHONE_STEP_WORDS.has(w) || known.has(w)));
}
/** phoneStepLeftover-ийн танигдсан үгс (дугаар өгөх, туслах, нэрийг заасан, мөнгөний үг + латин жагсаалтын кирилл хос) */
const PHONE_STEP_WORDS = new Set([...PHONE_FILLER, ...PHONE_FILLER_LATIN, ...LATIN_COPULA, ...NAME_WORDS, ...MONEY_WORDS,
  'баярлалаа', 'баярлаа', 'баярллаа', 'баяртай', 'ок', 'тийм', 'зөв', 'дээ', 'даа', 'юм', 'руу', 'рүү', 'луу', 'лүү', 'дээр',
  'дугаарт', 'дугаараар', 'дугаарын', 'утсаар', 'утсанд']);
/** classifyPrivate-ийн цөм — нэмэлт `guess` (нэр гэж авсан хэсэг өгсөн нэртэй яг таараагүй — таасан) талбартай */
function classify(text, opt = {}) {
  const s = tidy(text);
  if (!s) return null;
  const parts = phoneParts(s);
  let rest = s;
  for (let i = parts.length - 1; i >= 0; i--) rest = `${rest.slice(0, parts[i].start)} ${rest.slice(parts[i].end)}`;
  const words = rest.match(/\p{L}[\p{L}.-]*/gu) ?? [];
  const plain = (w) => w.toLowerCase().replace(/[.-]+$/u, '');
  const extra = words.filter((w) => !PHONE_FILLER.has(plain(w)) && !(parts.length && MONEY_WORDS.has(plain(w))));
  // Нэрийн хэлбэр: null (нэр биш) | { guess } — guess: өгсөн нэртэй ЯГ таараагүй (хэлбэрээр / ойролцоогоор нь л нэр гэж авсан)
  const shaped = (core, marked) => {
    const w = core ? core.split(' ') : [];
    if (!w.length || !nameShape(w, opt.knownName, marked, oneLine(text))) return null;
    return { guess: !exactKnown(w, opt.knownName) };
  };
  if (parts.length) {
    const named = extra.filter((w) => !NAME_WORDS.has(plain(w)));
    const sh = named.length ? shaped(parseName(named.join(' ')), named.length < extra.length) : null;
    if (!named.length || sh) return { kind: 'phone', mask: PHONE_MASK, guess: sh?.guess === true };
    return { kind: 'mixed', mask: maskParts(s, parts), raw: parts.some((p) => p.raw), guess: false };
  }
  // (огноо / цаг / мөнгөн дүнгийн шалгалт — туслах үгсийг хассан хэсэг дээр: «За 14:30», «14:30 байна» дугаарын хэсэг биш)
  if (opt.fragments && !extra.length && (rest.match(/\p{Nd}/gu) ?? []).length >= 3
    && !notNumberPiece(s.replace(/\p{L}[\p{L}.-]*/gu, ' ').replace(/\s+/g, ' ').trim())) return { kind: 'phone', mask: PHONE_MASK, guess: false };
  // (isClearlyName-тай ижил нөхцөл)
  const sh = shaped(parseName(s), NAME_MARKER_RE.test(s));
  return sh ? { kind: 'name', mask: NAME_MASK, guess: sh.guess } : null;
}

/**
 * Нэрийн алхамд ГАНЦ бичвэр ирсэн бөгөөд тэр нь эрсдэлийн язгууртай нэр байж болзошгүй → асуух үг (үгүй бол null).
 * Багцад өөр мессеж (зураг, хоёр дахь бичвэр) хамт ирсэн бол хуучнаар — эрсдэлийн шалгалт шийднэ.
 * @param {{ id?: string, text?: string, code?: string|null }[]} events  энэ багцын хариулаагүй хэрэглэгчийн мессежүүд
 */
export function askName(state, events, now) {
  if (!isActive(state, now) || state.step !== 'name') return null;
  const list = Array.isArray(events) ? events : [];
  if (list.length !== 1 || list[0]?.code) return null;
  return nameCandidate(list[0]?.text);
}

/**
 * Хадгалалтад нууцлах хэрэглэгчийн мессежүүд — урсгалын төлөвөөр (багцын ЭХНИЙ төлөв), ярианы төлөв / салаанаас ҮЛ ХАМААРНА
 * (ажилтанд шилжсэн, зураг ирсэн, сүүдэр, cron — pipeline салаа бүрийн өмнө, мөрийг АНХ бичихээс өмнө хэрэглэнэ). Амлалт: «Нэр,
 * утсыг зөвхөн цаг бүртгэхэд ашиглана» — ярианы бүртгэлд «[нэр]», «[утас]» л үлдэнэ, AI руу явахгүй.
 *   · нэрийн алхам ИДЭВХТЭЙ — бичсэн БҮХ бичвэр → «[нэр]» («Бат», «Болд» гэж хоёр хуваасан, «миний овог …», нэр + дугаар хамт);
 *     engine нэрийг авна эсвэл дахин асууна — AI руу явахгүй;
 *   · утасны алхам идэвхтэй, эсвэл урсгал ажилтанд шилжиж тасарсны дараах цонх (`maskUntil` = thread.bkMaskUntil) —
 *     classifyPrivate: дугаар л бол БҮТЭН мессеж «[утас]»; дугаар + өөр агуулга бол зөвхөн цифрийн бөөгнөрөл «[утас]»;
 *     ТОДОРХОЙ нэр (isClearlyName) → «[нэр]». Нэрийн хэлбэртэй богино өгүүлбэрийг («Нүүр хорсоод байна») НУУЦЛАХГҮЙ;
 *   · хугацаа нь дууссан төлөв (cron арилгах хүртэл үлддэг): хугацаа дууссанаас хойш 30 минутад дугаартай бичвэр; нэрийн
 *     алхамд үлдсэн бол нэрийн хэлбэртэй бичвэр (engine «хугацаа дууссан» гэж эхнээс нь эхлүүлдэг — хуучин дүрэм).
 * Шийдвэр — мессеж ИРСЭН мөчөөр (`events[].at`): хожимдсон боловсруулалтад (алдаа, cron) ч тухайн үеийн алхмын дүрэм үйлчилнэ.
 * Нэрийн алхмын өргөн дүрэм (бүх бичвэр) зөвхөн одоо ч идэвхтэй үед — хугацаа дууссан бол engine хариулахгүй, AI-д «[нэр]» очно.
 * ЭРСДЭЛИЙН ДОХИОТОЙ бичвэрийн АГУУЛГЫГ ХЭЗЭЭ Ч нуухгүй («99112233 нүүр хавдаад байна», «ажилтантай ярих») — ажилтан уншина,
 * engine-ийн эрсдэлийн шалгалт түүнийг харж захиалга үүсгэхгүй; зөвхөн ерөнхий шүүлтүүрийн алдсан дугаарын цифр «[утас]» болно
 * («Утас-99112233 нүүр хавдаад байна» → «Утас-[утас] нүүр хавдаад байна»). Товч (кодтой), хоосон, аль хэдийн маск болсон
 * бичвэр орохгүй.
 * @param {{ id?: string, text?: string, code?: string|null, at?: Date|null }[]} events  @param {Date|null} [maskUntil]
 * @returns {{ id: string, mask: string }[]}  mask — хадгалах БҮТЭН текст
 */
export function privateMasks(state, events, now, maskUntil = null) {
  const st = state && typeof state === 'object' && state.v === FLOW_VERSION && PRIVATE_STEPS.has(state.step) ? state : null;
  const until = asDate(maskUntil);
  if (!st && !until) return [];
  const activeNow = Boolean(st) && isActive(st, now);
  const out = [];
  for (const e of Array.isArray(events) ? events : []) {
    const text = String(e?.text ?? '').trim();
    if (!e?.id || e.code || !text) continue;
    const sent = asDate(e.at);
    const at = sent && sent.getTime() < now.getTime() ? sent : now;
    const active = Boolean(st) && isActive(st, at);
    const open = Boolean(until) && at.getTime() < until.getTime();
    const late = Boolean(st) && !active && within(st.updatedAt, at, 2 * FLOW_IDLE_MS);
    let mask = null;
    if (detectRiskSignals(text).length) {
      if (active || open || late) mask = redactPhoneParts(text);
    } else if (active && activeNow && st.step === 'name') mask = isNotNameText(text) ? NOT_NAME_MASK : NAME_MASK;
    else {
      const c = active || open || late ? classifyPrivate(text, { knownName: active ? st.name : null, fragments: active && st.step === 'phone' }) : null;
      if (c && (c.kind !== 'name' || active || open)) mask = c.kind === 'mixed' && !c.raw ? null : c.mask;
      else if (st?.step === 'name' && parseName(text)) mask = NAME_MASK;
    }
    if (mask && text !== mask) out.push({ id: e.id, mask });
  }
  return out;
}

/** Латин үсэгтэй эсвэл үсэггүй бичвэр — AI зам руу явуулбал foreign_script-ээр ажилтанд шилжиж урсгал тасарна: дахин асууна */
export const isUnreadable = (text) => /[A-Za-z]/.test(String(text ?? '')) || !/\p{L}/u.test(String(text ?? ''));

/**
 * АВСАН цагийн тухай яриа (цуцлах, өөрчлөх, хойшлуулах, «цагаа», «захиалга маань», «очих боломжгүй», «хоцорно») — ШИНЭ
 * захиалга биш. AI «ажилтан хэрэгтэй» гэсэн «цаг захиалах» хүсэлтийг урсгал руу оруулахын өмнөх ХОЁР ДАХЬ шүүлтүүр
 * (agent.js softBooking; эхнийх нь AI-ийн өөрийнх нь хэлсэн шалтгаан `human_reason`): таарвал урсгал эхлэхгүй, хуучнаар ажилтанд.
 * Илүү таньсан хэллэг → ажилтанд (өмнөх зан төлөв) тул өргөн байх нь аюулгүй. Монгол үйл үгийн эгшиг гээгдсэн / гээгдээгүй
 * хоёр хэлбэрийг («цуцл-/цуцал-», «өөрчл-/өөрчил-») хоёуланг нь барина. «цагаа» — зөвхөн бүтэн үг («цагаан», «цагаас» биш).
 */
const EXISTING_BOOKING_RE = new RegExp(`(?<!\\p{L})(?:${[
  'цуцл', 'цуцал', 'болиул', 'бол(?:их|иё|ьё|ъё|имоор|ичих|илоо)', 'больсон', 'больё',
  'өөрчл', 'өөрчил', 'хойшл', 'хойшил', 'урагшл', 'урагшил', 'шилжүүл',
  'сольё', 'солих', 'солиул', 'сольж', 'солиж', 'солим',
  'захиалсан', 'захиалчихсан', 'бүртгүүлсэн',
  'цаг\\s+авсан', 'авсан\\s+цаг', 'авчихсан', 'авчихлаа',
  // «цагаа» — бүтэн үг; ард нь ЗӨВХӨН шинэ захиалгын хэлбэр («авъя / авах / авмаар / авч болох уу / захиалъя») байвал БИШ;
  // бусад бүх хэлбэр («авсан / авлаа / аваад / авахад») = авсан цагийн яриа
  'цагаа(?!\\p{L})(?!\\s+(?:урьдчил\\p{L}*\\s+)?(?:ав(?:ъя|ья|я(?!\\p{L})|ах(?!\\p{L})|маар|ч\\s+(?:бол|өг))|захиал(?:ъя|ья|я(?!\\p{L})|ах(?!\\p{L})|маар|ж\\s+(?:бол|өг))))', 'цаг\\s*(?:маань|минь)', 'миний\\s+цаг', 'цаг\\s+авлаа',
  // «захиалгаа / захиалгыг» — бүтэн үг («захиалгаар», «захиалгаас» биш); ард нь ЗӨВХӨН шинэ захиалгын хэлбэр («өгье / өгөх /
  // хийе / хийх / хиймээр», «үргэлжлүүлэх», «төлөх») байвал БИШ; «хийлээ / өгөөд / хийхдээ» = авсан цагийн яриа
  'захиалга\\p{L}*\\s+(?:маань|минь)', 'миний\\s+захиалга', 'захиалга\\s+(?:хийсэн|өгсөн|орсон)',
  'захиалг(?:аа|ыг)(?!\\p{L})(?!\\s+(?:яаж\\s+)?(?:үргэлжл|төл|өг(?:ье|ъе|өх(?!\\p{L})|мөөр|ч\\s+бол)|хий(?:е(?!\\p{L})|х(?!\\p{L})|мээр|ж\\s+бол)))',
  // «…болгож / болгоно / болгоё» (өөр өдөр, цаг болгох); «өдөр болгон» (өдөр бүр) биш
  '(?:цаг|өдр|өдөр|захиалг)\\p{L}*\\s+(?:\\p{L}+\\s+|\\d{1,2}[:.]\\d{2}\\s+){0,3}болго(?!н(?!\\p{L}))',
  'баталгааж',
  '(?:очиж|ирж)\\s+чадахгүй', '(?:очих|ирэх)\\s+(?:боломжгүй|аргагүй)', '(?:оч|ир)ихоо\\s+боли', 'очихгүй', 'ирэхгүй', 'амжих(?:гүй|ааргүй)',
  'хоцор', 'хоцр', 'хожимд', 'оройт', 'буруу\\s+(?:цаг|өдөр)',
].join('|')})`, 'iu');
export const isExistingBookingTalk = (text) => EXISTING_BOOKING_RE.test(String(text ?? ''));

/**
 * Төлбөр ХИЙСЭН / шалгуулах тухай яриа («төлчихлөө», «шилжүүлсэн», «шалгаад өгөөч», «баталгаажсан уу») — төлбөр хүлээж буй алхамд
 * ажилтанд биш, төлбөрийг шалгаж хариулна (agent.js softBooking). Нүцгэн язгуураар биш, дууссан / шалгуулах хэлбэрээр таарна
 * («төлөхөө больё», «төлбөр хэд вэ», «шалгалттай» биш). Цуцлах, өөр өдөр / цаг болгох, үгүйсгэл («чадахгүй», «нээгдэхгүй»,
 * «боломжгүй») орсон бол төлбөрийн яриа БИШ — ажилтанд.
 */
const PAY_TALK_RE = new RegExp(`(?<!\\p{L})(?:${[
  'төл(?:сөн|лөө|члөө|чи?х(?:сөн|лөө|ээд|чихсөн)|өөд(?!\\s+оч))', 'төлөгд(?:сөн|лөө|чи?х)',
  'шилжүүл(?:сэн|лээ|ээд|чи?х(?:сэн|лээ|ээд))',
  '(?:төлбөр|мөнг|урьдчилгаа|шилжүүлэг|гүйлгээ)\\p{L}*\\s+(?:\\p{L}+\\s+)?(?:хий|ор)(?:сон|сэн|лоо|лээ|чи?х(?:сон|сэн|лоо|лээ))',
  'шалга(?:ж|ад|арай|ач|на|я|х(?!\\p{L}))', 'баталгааж(?:с|лаа|ив|чи?х)',
].join('|')})`, 'iu');
const PAY_VETO_RE = /(?<!\p{L})(?:цуцл|цуцал|болиул|бол(?:их|иё|ьё|ъё|имоор|ичих|илоо)|больё|больсон|хойшл|хойшил|урагшл|урагшил|өөрчл|өөрчил|сольё|солих|солиул|сольж|солиж|солим|өөр\s+(?:өдөр|цаг)|(?:цаг|өдр|өдөр|захиалг)\p{L}*\s+(?:(?!төлбөр|мөнг|урьдчилгаа)\p{L}+\s+|\d{1,2}[:.]\d{2}\s+){0,3}(?:болго|шилжүүл))|\p{L}хгүй|\p{L}с[аэоө]нгүй|\p{L}[аэоө]{2}гүй|амжилтгүй|боломжгүй|аргагүй/iu;
export const isPaymentTalk = (text) => { const t = String(text ?? ''); return PAY_TALK_RE.test(t) && !PAY_VETO_RE.test(t); };
/**
 * ЗӨВХӨН төлбөрийн тухай богино мессеж («төлчихлөө», «төлбөрөө шалгаад өгөөч», «мөнгө шилжүүллээ») — ажилтанд шилжсэн ярианд
 * AI-ГҮЙ төлбөрийг шалгах нөхцөл (engine.payStatus). Тэнд AI-ийн «эрсдэлтэй» гэсэн хориг байхгүй тул НАРИЙН — зөвшөөрөгдсөн үгийн
 * жагсаалтаар: ≤ 6 үг, ≤ 60 тэмдэгт, цифргүй, эрсдэлийн дохиогүй, үг БҮР төлбөрийн үгсийн санд (төлөх / шилжүүлэх / орох /
 * шалгах / баталгаажих үйл үгийн ДУУССАН хэлбэр, «төлбөр / мөнгө / урьдчилгаа / гүйлгээ», «за / би / сая / шүү / уу» мэт
 * туслах үг, «QPay»). Өөр ямар ч үг орсон бол ТААРАХГҮЙ — «Буруу төлчихлөө», «Хоёр удаа төлчихлөө», «Төлсөн мөнгөө авъя»,
 * «Төлчихлөө, гэхдээ маргааш эмч байх уу», «Зургийг шалгаад өгөөч», «Мөнгөө шилжүүлээд өгөөч» зэрэг нь төлөвийн хариу биш,
 * ажилтны анхаарал шаардана (бот дуугүй). Мөн таарахгүй:
 *   · ТӨЛБӨРИЙН ҮГГҮЙ бичвэр («Шалгаад өгөөч», «Шалгаарай», «Орсон уу», «Баталгаажсан уу») — юуг шалгуулах гээд байгаа нь
 *     тодорхойгүй (өмнөх асуулт, зураг байж болно): төлөх / шилжүүлэх үйл үг эсвэл «төлбөр / мөнгө / урьдчилгаа / шилжүүлэг /
 *     гүйлгээ / QPay» гэсэн үг ЗААВАЛ байна («Төлбөрөө шалгаад өгөөч», «Мөнгө орсон уу», «Төлчихлөө, шалгаарай») (4-р шалгалт);
 *   · ажилтнаас асуусан асуулт («Мөнгөө шилжүүлсэн үү», «Мөнгөө шилжүүлсэн?», «Шалгах уу»), өөрийнхөө хийх зүйл («Би шалгая»,
 *     «Би шалгана»), тушаал («Төлсөн мөнгөө шилжүүлчих» — буцаалтын хүсэлт), дуусаагүй өгүүлбэр («Төлсөн мөнгөө», «Төлсөн
 *     мөнгөө шалгаад»). Асуух «уу / үү» зөвхөн төлбөр ОРСОН / ТӨЛӨГДСӨН / БАТАЛГААЖСАН эсэх, эсвэл шалгахыг хүссэн хэлбэрийн ард
 *     («Мөнгө орсон уу», «Төлбөр баталгаажсан уу», «Төлбөрөө шалгана уу», «… шалгаж өгнө үү»); асуултын тэмдэг зөвхөн тэр
 *     «уу / үү»-гийн ард; «шалгаад / шалгаж»-ийн ард заавал «өгөөч / өгнө үү…»; «шалгана» зөвхөн «уу»-гийн өмнө; «шалгах»
 *     зөвхөн төлбөрийн нэр үгийн ард («Төлбөр шалгах» — товчны нэр).
 */
const PAY_DONE = [
  'төл(?:сөн|лөө|члөө|чи?х(?:сөн|лөө|чихсөн))', 'төлөгд(?:сөн|лөө|чи?х(?:сөн|лөө))', 'шилжүүл(?:сэн|лээ|чи?х(?:сэн|лээ))',
];
const PAY_WORD_RE = new RegExp(`^(?:${[
  ...PAY_DONE, 'хий(?:сэн|лээ|чи?х(?:сэн|лээ))', 'ор(?:сон|лоо|чи?х(?:сон|лоо))',
  'шалга(?:арай|ач)', 'баталгааж(?:сан|лаа|ив|чи?х(?:сан|лаа))',
  'төлбөр(?:өө|ийг|ийн)?', 'мөнг(?:ө|өө|ийг)', 'урьдчилгаа(?:гаа|г|ны)?', 'шилжүүлэг(?:ээ|ийг)?', 'гүйлгээ(?:гээ|г|ний)?',
  'за', 'заа', 'би', 'сая', 'саяхан', 'одоо', 'дөнгөж', 'шүү', 'шдээ', 'шд', 'даа', 'дээ',
  'байна', 'сайн', 'qpay', 'кюпэй',
].join('|')})$`, 'iu');
/** Төлбөрийг НЭРЛЭСЭН үг — дор хаяж нэг нь заавал байна: төлөх / шилжүүлэх үйл үгийн дууссан хэлбэр, төлбөрийн нэр үг, «QPay» */
const PAY_ANCHOR_RE = new RegExp(`^(?:${[...PAY_DONE, '(?:төлбөр|мөнг|урьдчилгаа|шилжүүлэг|гүйлгээ)\\p{L}*', 'qpay', 'кюпэй'].join('|')})$`, 'iu');
/** «…өгөөч / үзээч» — ЗӨВХӨН «шалгаад / шалгаж»-ийн ард («шалгаад өгөөч»). «Мөнгөө шилжүүлээд өгөөч», «төлөөд өгөөч» (миний өмнөөс
 *  шилжүүл / төл = буцаалт, өөр хүсэлт) таарахгүй */
const PAY_ASK_RE = /^(?:өг|өгөөч|өгөөрэй|өгнө|үзээч|үзээрэй)$/iu;
const PAY_CHECK_CONVERB_RE = /^шалга(?:ж|ад)$/iu;
/** Асуух сул үг ба түүний ӨМНӨ байж болох үг (хооронд нь «байна» байж болно: «Төлбөр орсон байна уу») */
const PAY_Q_RE = /^(?:уу|үү)$/iu;
const PAY_Q_BEFORE_RE = /^(?:ор(?:сон|лоо|чи?х(?:сон|лоо))|төлөгд(?:сөн|лөө|чи?х(?:сөн|лөө))|баталгааж(?:сан|лаа|ив|чи?х(?:сан|лаа))|шалгана|өгнө)$/iu;
/** Төлбөрийн нэр үг — сүүлийнх нь АРДАА өгүүлэхүүнтэй (PAY_PREDICATE_RE) байх ёстой: «Төлсөн мөнгөө», «Төлсөн мөнгөө одоо», «Шилжүүлсэн
 *  мөнгөө сая» = дуусаагүй өгүүлбэр («…буцааж авъя» гэх мэт хүсэлт дагаж болзошгүй; 5-р шалгалт). «Төлбөрөө шалгаад өгөөч», «Мөнгө
 *  орсон уу», «Мөнгөө төлчихлөө шүү» — нэр үгийн ард өгүүлэхүүнтэй */
const PAY_NOUN_RE = /^(?:төлбөр|мөнг|урьдчилгаа|шилжүүлэг|гүйлгээ)\p{L}*$/iu;
const PAY_PREDICATE_RE = new RegExp(`^(?:${[...PAY_DONE, 'хий(?:сэн|лээ|чи?х(?:сэн|лээ))', 'ор(?:сон|лоо|чи?х(?:сон|лоо))', 'шалга(?:арай|ач|ж|ад|на|х)', 'баталгааж(?:сан|лаа|ив|чи?х(?:сан|лаа))'].join('|')})$`, 'iu');
/**
 * Латин «ok / za»-гийн бичлэгийн хувилбар, давталт («okay», «okey», «oki», «k», «zaa», «za za», «ok ok», «Tiim shuu», «okeyy»,
 * «za za za za», «Ok tegii», «zaa daa») — товчны «тийм» («ok», «za» — parseTyped) шиг танигдсан хариу: төлбөрийн алхамд төлөвийг
 * харуулна, ажилтанд шилжүүлэхгүй (PR B-ийн бие даасан шалгалт 2026-12-12, NIT; эцсийн аудит: ≤ 5 үг, үгийн сүүлийн давтагдсан
 * үсэг, «daa / dee / shuu» сул үг жинхэнэ хариутай хамт, «tegii / tegye»). Талархал, мэндчилгээ («thanks», «bayrlalaa»), «tulsun» —
 * хамаарахгүй (ажилтанд)
 */
const ACK_EXTRA = new Set(['oki', 'okk', 'okkk', 'okie', 'okei', 'okey', 'k', 'kk', 'tegii', 'tegi', 'tegiy', 'tegye', 'tegey', 'tegie']);
const ACK_PARTICLE = new Set(['daa', 'dee', 'shuu', 'shu', 'da', 'de', 'l']);
export const isAckOnly = (text) => {
  if (parseAskAnswer(text) === 'y') return true;
  const words = String(text ?? '').normalize('NFKC').toLowerCase().split(/[\s,.!]+/u).filter(Boolean);
  if (!words.length || words.length > 5) return false;
  // Үгийн сүүлийн давтагдсан үсгийг 1 ба 2 болгосон хэлбэр («okkk» → «ok», «okk»; «zaaaa» → «za», «zaa»). Гогцоогоор — шугаман:
  // өмнөх `/(\p{L})\1+$/u` нэг үсгийн урт давталтад квадрат удаан байв (300 000 тэмдэгт > 20 с; дахин шалгалт 2026-12-12)
  const forms = (/** @type {string} */ w) => {
    const c = [...w];
    let i = c.length - 1;
    if (i < 1 || c[i - 1] !== c[i] || !/\p{L}/u.test(c[i])) return [w];
    while (i > 0 && c[i - 1] === c[i]) i -= 1;
    const base = c.slice(0, i + 1).join('');
    return [w, base, base + c[i]];
  };
  const ack = (/** @type {string} */ w) => forms(w).some((x) => parseAskAnswer(x) === 'y' || ACK_EXTRA.has(x));
  const particle = (/** @type {string} */ w) => forms(w).some((x) => ACK_PARTICLE.has(x));
  return words.some(ack) && words.every((w) => ack(w) || particle(w));
};

export function isPayTalkOnly(text) {
  const t = String(text ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (!t || t.length > 60 || !isPaymentTalk(t) || detectRiskSignals(t).length) return false;
  // Асуултын тэмдэг — зөвхөн зөвшөөрөгдсөн асуух «уу / үү»-гийн ард («Мөнгө орсон уу?»); «Мөнгөө шилжүүлсэн?», «Төлчихлөө?» = асуулт → ажилтанд
  if (/[?¿؟]/u.test(t.replace(/(?<!\p{L})(?:уу|үү)\s*\?+/giu, ' '))) return false;
  // Үг: үсгийн дараалал; «QPay-ээр», «төлбөр-ийг» мэт зураастай нөхцөлийг үндсээс нь салгана
  const words = t.match(/\p{L}+/gu) ?? [];
  if (!words.length || words.length > 6 || /\p{Nd}/u.test(t)) return false;
  const last = words.length - 1;
  if (!words.some((w) => PAY_ANCHOR_RE.test(w))) return false;
  const noun = words.map((w) => PAY_NOUN_RE.test(w)).lastIndexOf(true);
  if (noun >= 0 && !words.slice(noun + 1).some((w) => PAY_PREDICATE_RE.test(w))) return false;
  return words.every((w, i) => {
    if (PAY_ASK_RE.test(w)) return i > 0 && PAY_CHECK_CONVERB_RE.test(words[i - 1]);
    if (PAY_Q_RE.test(w)) return i > 0 && PAY_Q_BEFORE_RE.test(/^байна$/iu.test(words[i - 1]) && i > 1 ? words[i - 2] : words[i - 1]);
    // «шалгаад / шалгаж» — ард нь заавал «өгөөч / өгнө…» (дангаараа дуусаагүй өгүүлбэр); «шалгана» — зөвхөн «уу»-гийн өмнө
    // («Би шалгана» биш); «шалгах» — зөвхөн төлбөрийн нэр үгийн ард («Төлбөр шалгах»)
    if (PAY_CHECK_CONVERB_RE.test(w)) return i < last && PAY_ASK_RE.test(words[i + 1]);
    if (/^шалгана$/iu.test(w)) return i < last && PAY_Q_RE.test(words[i + 1]);
    if (/^шалгах$/iu.test(w)) return i > 0 && PAY_NOUN_RE.test(words[i - 1]);
    return PAY_WORD_RE.test(w) || (i > 0 && /^qpay$/iu.test(words[i - 1]) && /^(?:ээр|р|аар)$/iu.test(w));
  });
}

/* ---------- Огноо (Asia/Ulaanbaatar = UTC+8, зуны цаггүй) ---------- */

const UB_OFFSET_MS = 8 * 3600_000;
const WD_SHORT = ['Ня', 'Да', 'Мя', 'Лх', 'Пү', 'Ба', 'Бя'];
const WD_LONG = ['Ням', 'Даваа', 'Мягмар', 'Лхагва', 'Пүрэв', 'Баасан', 'Бямба'];
const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export const ubToday = (now) => new Date(now.getTime() + UB_OFFSET_MS).toISOString().slice(0, 10);
export const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const weekday = (ymd) => new Date(Date.parse(`${ymd}T00:00:00Z`)).getUTCDay();
/** «12/02 Мя» */
export function dayLabel(ymd) {
  const m = YMD_RE.exec(String(ymd));
  return m ? `${m[2]}/${m[3]} ${WD_SHORT[weekday(ymd)]}` : '';
}
/** «12-р сарын 2 (Мягмар)» */
export function dateLong(ymd) {
  const m = YMD_RE.exec(String(ymd));
  return m ? `${Number(m[2])}-р сарын ${Number(m[3])} (${WD_LONG[weekday(ymd)]})` : '';
}
/** Date → «HH:MM» Улаанбаатарын цагаар */
export const hhmmUb = (date) => (asDate(date) ? new Date(date.getTime() + UB_OFFSET_MS).toISOString().slice(11, 16) : '');
/** 45 → «45 мин», 60 → «1 цаг», 90 → «1 цаг 30 мин» */
export function durText(min) {
  const n = Number(min);
  if (!Number.isFinite(n) || n <= 0) return '';
  const h = Math.floor(n / 60);
  const m = Math.round(n % 60);
  return [h ? `${h} цаг` : '', m ? `${m} мин` : ''].filter(Boolean).join(' ');
}
export const money = (n) => (typeof n === 'number' && Number.isFinite(n) ? `₮${Math.round(n).toLocaleString('en-US')}` : '');

/**
 * Олон мэргэжилтний сул цагийг нэгтгэнэ (сайтын «сул цагтай мэргэжилтэн»-тэй ижил): өдөр бүрд эхлэх цагаар нэгтгэж, ижил
 * цагт өгөгдсөн дарааллын ЭХНИЙ мэргэжилтэн авна. @param {{ doctor: { id: string|null, name: string|null }, days: { date: string, slots: { start: string, label: string }[] }[] }[]} perDoctor
 * @returns {{ date: string, slots: { start: string, label: string, doctorId: string|null, doctorName: string|null }[] }[]}
 */
export function mergeAvailability(perDoctor) {
  /** @type {Map<string, Map<string, any>>} */
  const byDate = new Map();
  for (const p of Array.isArray(perDoctor) ? perDoctor : []) {
    for (const d of Array.isArray(p?.days) ? p.days : []) {
      if (!YMD_RE.test(String(d?.date))) continue;
      const day = byDate.get(d.date) ?? new Map();
      byDate.set(d.date, day);
      for (const s of Array.isArray(d.slots) ? d.slots : []) {
        if (!s || typeof s.start !== 'string' || !s.start || day.has(s.start)) continue;
        day.set(s.start, { start: s.start, label: String(s.label ?? ''), doctorId: p.doctor?.id ?? null, doctorName: p.doctor?.name ?? null });
      }
    }
  }
  return [...byDate.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, m]) => ({ date, slots: [...m.values()].sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || (a.label < b.label ? -1 : 1)) }));
}

/** Ангиллын нэрс — анх тааралдсан дарааллаар, давхардалгүй (ангилалгүй = «Бусад») */
export function categoriesOf(services) {
  const out = [];
  for (const s of Array.isArray(services) ? services : []) {
    const c = clean(s?.category) || 'Бусад';
    if (!out.includes(c)) out.push(c);
  }
  return out;
}
export const categoryOf = (svc) => clean(svc?.category) || 'Бусад';

/* ---------- Мессеж ---------- */

/** Гаднаас ирсэн нэр (үйлчилгээ, ангилал, мэргэжилтэн) — `{…}` (outbound-ийн хувьсагчийн шалгалт), хяналтын тэмдэгтгүй, богиносгосон */
export function clean(v, max = 80) {
  const s = String(v ?? '').replace(/[{}<>\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  // Таслалын тэмдэг = ASCII «...» («…» нь NFKC-д (redactForLlm) өөрчлөгдөж хадгалсан текст илгээснээс зөрнө)
  return s.length > max ? `${s.slice(0, max - 3)}...` : s;
}
const title = (t) => (t.length > MSG_LIMITS.title ? `${t.slice(0, MSG_LIMITS.title - 3)}...` : t);
const pick = (state, n, t = String(n)) => ({ title: title(t), payload: `BK:${state.token}:${n}` });
const verb = (state, v, t) => ({ title: title(t), payload: `BK:${state.token}:${v}` });
const cap = (text, max = MSG_LIMITS.text) => (text.length > max ? `${text.slice(0, max - 3)}...` : text);
const msg = (text, quickReplies = [], extra = {}) => ({ text: cap(text), quickReplies: quickReplies.slice(0, MSG_LIMITS.quickReplies), ...extra });

/** Мэдэгдлийг мессежийн өмнө залгана (хуучирсан товч, алдаа г.м.) */
export function withNotice(m, notice) {
  if (!notice) return m;
  const max = m.buttons ? MSG_LIMITS.buttonText : MSG_LIMITS.text;
  return { ...m, text: cap(`${notice}\n\n${m.text}`, max), ...(m.storeText ? { storeText: cap(`${notice}\n\n${m.storeText}`, max) } : {}) };
}

/** Мөрийг мессежийн ТӨГСГӨЛД залгана; хязгаарт багтахгүй бол нэмэхгүй (үндсэн текстийг хэзээ ч таслахгүй) */
export function withSuffix(m, suffix) {
  if (!suffix) return m;
  const max = m.buttons ? MSG_LIMITS.buttonText : MSG_LIMITS.text;
  const add = (t) => (`${t}\n\n${suffix}`.length <= max ? `${t}\n\n${suffix}` : t);
  return { ...m, text: add(m.text), ...(m.storeText ? { storeText: add(m.storeText) } : {}) };
}

/** Дугаарласан жагсаалтын нэг хуудас: текстэд «N. нэр», товчинд дугаар (дугаар = бүх жагсаалт дахь байр) */
function numbered(state, intro, labels, pageSize, controls) {
  const pages = Math.max(1, Math.ceil(labels.length / pageSize));
  const page = Math.min(Math.max(0, Number(state.page) || 0), pages - 1);
  const from = page * pageSize;
  const shown = labels.slice(from, from + pageSize);
  const lines = shown.map((l, i) => `${from + i + 1}. ${l}`);
  const more = page < pages - 1;
  const qr = [...shown.map((_, i) => pick(state, from + i + 1)), ...(more ? [verb(state, 'm', 'Цааш')] : []), ...controls];
  return msg(`${intro}\n\n${lines.join('\n')}`, qr);
}

export function renderCategories(state, categories) {
  return numbered(state, 'Ямар төрлийн үйлчилгээнд цаг захиалах вэ? Дугаарыг нь дарна уу.', categories.map((c) => clean(c)), CAT_PAGE,
    [...(state.page > 0 ? [verb(state, 'b', 'Буцах')] : []), verb(state, 'x', 'Болих')]);
}

/** @param {{ name: string, duration?: number }[]} services  state.cat ангиллын үйлчилгээнүүд (state.options-той ижил дараалал) */
export function renderServices(state, services) {
  const labels = services.map((s) => { const d = durText(s.duration); return `${clean(s.name)}${d ? ` (${d})` : ''}`; });
  return numbered(state, `“${clean(state.cat)}” — аль үйлчилгээ вэ? Дугаарыг нь дарна уу.`, labels, PAGE_SIZE, [verb(state, 'b', 'Буцах'), verb(state, 'x', 'Болих')]);
}

export function renderConfirmService(state) {
  return msg(`“${clean(state.svc?.name)}” үйлчилгээнд цаг захиалах уу?`, [verb(state, 'y', 'Тийм'), verb(state, 'o', 'Өөр үйлчилгээ'), verb(state, 'x', 'Болих')]);
}

/** @param {string[]} dates  харуулах өдрүүд (≤ DAY_PAGE; state.options-той ижил) */
export function renderDays(state, dates, { canPickStaff = false, hasMore = false } = {}) {
  const shown = dates.slice(0, DAY_PAGE);
  const who = state.staff?.mode === 'one' && state.staff.name ? `\nМэргэжилтэн: ${clean(state.staff.name)}` : '';
  const head = `“${clean(state.svc?.name)}” — аль өдөр ирэх вэ?${who}`;
  const text = shown.length ? head : `${head}\n\nОйрын өдрүүдэд сул цаг алга.`;
  return msg(text, [
    ...shown.map((d, i) => pick(state, i + 1, dayLabel(d))),
    ...(hasMore ? [verb(state, 'm', 'Дараагийн өдрүүд')] : []),
    ...(canPickStaff ? [verb(state, 's', 'Мэргэжилтэн сонгох')] : []),
    verb(state, 'b', 'Буцах'),
  ]);
}

/* ---------- «Сул өдөр → сайт» (chatBooking 'site_test' — engine.js site*) ---------- */

/** Нэг мессежид харуулах өдрийн тоо (Messenger-ийн товчтой загвар ≤ 3 товч) */
export const SITE_DAY_MAX = 3;
/**
 * Энэ горимын урсгалын төлөв (`site: true` БА алхам SITE_STEPS-ийн нэг — ангилал → үйлчилгээ → [баталгаажуулах] → өдрийн холбоос).
 * Нэр, утас, цаг, төлбөрийн алхам ХЭЗЭЭ Ч үгүй. Тэмдэгтэй ч өөр алхамтай төлөв (горим солигдож чатын захиалга үргэлжилсэн — ялангуяа
 * төлбөр хүлээж буй) энэ горимын төлөв БИШ: түүнийг хөндөхгүй.
 */
export const SITE_STEPS = Object.freeze(['cat', 'svc', 'confirmSvc', 'day']);
export const isSiteState = (state) => Boolean(state && typeof state === 'object' && state.site === true && SITE_STEPS.includes(state.step));

/**
 * Сул өдрүүдийг САЙТЫН холбоос (web_url) болгож харуулна — чатад цаг барихгүй, захиалга үүсгэхгүй, төлбөр авахгүй. Текст нь
 * баталгаа ӨГӨХГҮЙ: «одоогоор сул цагтай харагдаж буй» өдөр, цагийг сайт дахин шалгана, цаг баригдаагүй гэдгийг хэлнэ.
 * Холбоосгүй (сул өдөр олдоогүй) бол сул өдөр ТААХГҮЙ — дараагийн өдрүүд / буцах / ажилтантай ярих.
 * @param {{ day: string, url: string }[]} links  (≤ SITE_DAY_MAX; state.options-той ижил дараалал)
 */
export function renderSiteDays(state, links, { hasMore = false } = {}) {
  const shown = (Array.isArray(links) ? links : []).slice(0, SITE_DAY_MAX);
  const svc = clean(state.svc?.name);
  const controls = [...(hasMore ? [verb(state, 'm', 'Дараагийн өдрүүд')] : []), verb(state, 'b', 'Буцах'), HUMAN_QR];
  if (!shown.length) return msg(`“${svc}” — ойрын өдрүүдэд онлайнаар захиалах сул цаг олдсонгүй. Асуух зүйл байвал «Ажилтантай ярих»-ыг дарна уу.`, controls);
  // Баталгаа биш гэдэг нь ЭХЭНДЭЭ (өмнө нь залгасан мэдэгдэлтэй хамт ≤ 640-д таслагдсан ч алга болохгүй)
  const text = `“${svc}” — одоогоор сул цагтай харагдаж буй өдрүүд (чатаар цаг баригдаагүй). Өдрөө сонговол SkinAid-ийн сайт нээгдэж сул цагийг дахин шалгана — цагаа тэндээс сонгоод захиалгаа баталгаажуулна.`;
  return msg(text, controls, { buttons: shown.map((l) => ({ type: 'web_url', title: title(dayLabel(l.day)), url: l.url })) });
}
/**
 * Сул цагийн хариуны ШИНЭЛЭГ БАЙДАЛ («Сул өдөр → сайт» — engine.js showSiteDays, хатуу шалгалтын дараа).
 * UB Beauty-ийн гэрээ (src/lib/availability.ts getAvailability + slots.ts computeSlots): хариу гаргах мөч t₀-д цаг бүр
 * t₀ + min_notice_min ≤ эхлэх ≤ t₀ + horizon_days × 24 ц — мэдэгдэх хугацаа, хамгийн хол хугацааг UB ӨӨРӨӨ шийднэ (энд кэшлэсэн
 * тохиргоогоор дахин шүүхгүй; огнооны мужийг хатуу шалгалт — өдөр бүр асуусан from..to дотор — хянана). Энд:
 *   · эхлэх ≤ одоо (эхэлсэн / яг эхэлж буй) цаг БАЙВАЛ → null: шинэ хариунд ийм цаг байх ёсгүй — хариу хуучирсан эсвэл цаг зөрсөн.
 *     Хүлцэл БАЙХГҮЙ (эхэлсэн цагийг хэзээ ч «сул» гэж харуулахгүй) — дуудагч бүхэлд нь итгэхгүй, ажилтанд;
 *   · эхлэх ≤ одоо + `leadMs` (5 мин) цаг → тоолохгүй: шалгалт → илгээлт → үйлчлүүлэгч дарах хооронд өнгөрч болзошгүй цагаар өдрийг
 *     «сул» гэж санал болгохгүй (UB-ийн шийдвэрийг үгүйсгэхгүй — зөвхөн танилцуулгад тооцохгүй).
 * Сайт өдрийг нээхдээ сул цагийг ДАХИН татна (assets/js/booking.js) — энэ шүүлт баталгаа биш.
 * @param {{ date: string, slots: { start: string }[] }[]} days
 * @param {{ now: Date, leadMs?: number }} o
 * @returns {{ date: string, slots: any[] }[] | null}
 */
export const SLOT_LEAD_MS = 5 * 60_000;
export function freshDays(days, { now, leadMs = SLOT_LEAD_MS }) {
  const t0 = now.getTime();
  const out = [];
  for (const d of Array.isArray(days) ? days : []) {
    const slots = [];
    for (const s of Array.isArray(d?.slots) ? d.slots : []) {
      const t = Date.parse(String(s?.start ?? ''));
      if (!Number.isFinite(t) || t <= t0) return null;
      if (t > t0 + leadMs) slots.push(s);
    }
    out.push({ ...d, slots });
  }
  return out;
}

/** «Сул өдөр → сайт»: сул өдрийг найдвартай шалгаж чадсангүй (UB алдаа, дутуу / эргэлзээтэй хариу, мэргэжилтэнгүй) — сул өдөр
 *  ТААХГҮЙ, хариуцсан ажилтанд шилжүүлнэ (дуудагч `handoff: true`) */
export const renderSiteFail = (clinicPhone = '') => msg(`Сул өдрийг одоогоор шалгаж чадсангүй.\n\n${handoffTemplate('generic', clinicPhone)}`, []);
/** «Сул өдөр → сайт»: олон мессежтэй багцад товч / сонголтоос гадна бичвэр, хавсралт ирсэн (эрсдэлийн дохиогүй) — эргэлзээтэй тул
 *  урсгал ахихгүй, бүх мессежийг хариуцсан ажилтан уншина (дуудагч `handoff: true`, мөрүүдийг «хариулсан» гэж тэмдэглэхгүй) */
export const renderSiteHandoff = (clinicPhone = '') => msg(handoffTemplate('generic', clinicPhone), []);

/** @param {{ name: string|null, title?: string|null }[]} staff  (≤ STAFF_MAX) @param {string} roleLower  «эмч», «гоо засалч», «мэргэжилтэн» */
export function renderStaff(state, staff, roleLower = 'мэргэжилтэн') {
  const labels = [`Сул цагтай аль ч ${roleLower}`, ...staff.slice(0, STAFF_MAX).map((d) => [clean(d.name, 40), clean(d.title, 30)].filter(Boolean).join(' — '))];
  return numbered({ ...state, page: 0 }, 'Мэргэжилтнээ сонгоно уу. Дугаарыг нь дарна уу.', labels, STAFF_MAX + 1, [verb(state, 'b', 'Буцах')]);
}

/** @param {{ label: string }[]} slots  энэ хуудасны цагууд (≤ TIME_PAGE; state.options-той ижил) */
export function renderTimes(state, slots, { hasMore = false } = {}) {
  const shown = slots.slice(0, TIME_PAGE);
  return msg(`${dateLong(state.date)} — аль цагт вэ?`, [
    ...shown.map((s, i) => pick(state, i + 1, String(s.label))),
    ...(hasMore ? [verb(state, 'm', 'Өөр цаг')] : []),
    verb(state, 'b', 'Буцах'),
  ]);
}

export function renderName(state) {
  return msg(`Захиалгад бичих овог нэрээ бичнэ үү.\n\nНэр, утсыг зөвхөн цаг бүртгэхэд ашиглана: ${PRIVACY_URL}`, [verb(state, 'b', 'Буцах'), verb(state, 'x', 'Болих')]);
}

/**
 * Нэрийн алхамд эрсдэлийн язгууртай нэр шиг үг ирсэн (nameCandidate) — ажилтанд шилжүүлэхийн оронд нэр мөн эсэхийг асууна.
 * «Тийм» → тэр үг нэр болно; нэр биш бол «Ажилтантай ярих» (ажилтанд шилжинэ). `storeText` — үгийг «[нэр]» болгосон.
 */
export function renderNameAsk(state, cand) {
  const line = (name) => `“${name}” — захиалгад бичих таны нэр мөн үү? Нэр биш бол «Ажилтантай ярих»-ыг дарна уу.`;
  return msg(line(clean(cand, 60)), [verb(state, 'y', 'Тийм'), HUMAN_QR, verb(state, 'b', 'Буцах'), verb(state, 'x', 'Болих')], { storeText: cap(line(NAME_MASK)) });
}

/** Хураангуй + утас асуух. `storeText` — нэрийг «[нэр]» болгосон (хадгалагдах хувилбар). mode: prepay | request | auto_confirm */
export function renderSummary(state, { mode = 'prepay' } = {}) {
  const lines = (name) => [
    'Захиалгын мэдээлэл:',
    `• Үйлчилгээ: ${clean(state.svc?.name)}`,
    ...(state.slot?.doctorName ? [`• Мэргэжилтэн: ${clean(state.slot.doctorName, 40)}`] : []),
    `• Цаг: ${dateLong(state.date)} ${String(state.slot?.label ?? '')}`,
    `• Нэр: ${name}`,
    '',
    `Зөв бол 8 оронтой гар утасны дугаараа илгээнэ үү (доорх товчоор эсвэл бичиж). ${mode === 'prepay'
      ? 'Илгээмэгц цаг 15 минут хадгалагдаж, төлбөрийн холбоос ирнэ.'
      : mode === 'request' ? 'Илгээмэгц хүсэлт бүртгэгдэж, эмнэлэг баталгаажуулна.' : 'Илгээмэгц цаг захиалагдана.'}`,
  ].join('\n');
  return msg(lines(clean(state.name, 60)), [{ type: 'phone' }, verb(state, 'b', 'Нэр засах'), verb(state, 't', 'Цаг солих'), verb(state, 'x', 'Болих')], { storeText: cap(lines(NAME_MASK)) });
}

const when = (info) => `${clean(info?.serviceName)}, ${dateLong(info?.date)} ${String(info?.label ?? '')}`.trim();
const payButtons = (ref, url) => [
  ...(url ? [{ type: 'web_url', title: 'QPay-ээр төлөх', url }] : []),
  { type: 'postback', title: 'Төлбөр шалгах', payload: `BK:pay:${ref}` },
];
/** Зөвхөн «Төлбөр шалгах» товч — шалгалт түр унасан үед дахин дарах боломж */
export const checkButtons = (ref) => payButtons(ref, null);

/**
 * Захиалга үүссэн, төлбөр хүлээж байна — товчтой мессеж (QPay холбоос ЗӨВХӨН товчинд: текст, Firestore-д орохгүй).
 * @param {{ serviceName: string, date: string, label: string }} info @param {{ amount: number|null, holdUntil: Date|null, url: string|null }} pay
 * @param {{ ref: string, maskedPhone?: string, clinicPhone?: string }} ctx
 */
export function renderPayment(info, pay, { ref, maskedPhone = '', clinicPhone = '' }) {
  const until = hhmmUb(pay?.holdUntil);
  const text = [
    `Цаг түр хадгалагдлаа: ${when(info)}.`,
    `${pay?.amount !== null && pay?.amount !== undefined ? `Урьдчилгаа: ${money(pay.amount)}. ` : ''}${until ? `${until} хүртэл` : '15 минутын дотор'} төлнө үү — төлөхгүй бол цаг чөлөөлөгдөнө.`,
    ...(maskedPhone ? [`Утас: ${maskedPhone}`] : []),
    pay?.url ? 'Төлсний дараа «Төлбөр шалгах»-ыг дарна уу.' : `Төлбөрийн холбоос үүссэнгүй — эмнэлэгтэй холбогдоно уу: ${clinicPhone}`,
  ].join('\n');
  // Хадгалагдах хувилбарт далдалсан дугаар ч үлдэхгүй («Утас: [утас]») — утас хаана ч хадгалагдахгүй гэсэн амлалт
  const sent = cap(text, MSG_LIMITS.buttonText);
  return { text: sent, ...(maskedPhone ? { storeText: sent.split(maskedPhone).join(PHONE_MASK) } : {}), quickReplies: [], buttons: payButtons(ref, pay?.url ?? null) };
}

/** Урьдчилгаагүй горимын үр дүн: баталгаажсан / хүсэлт бүртгэгдсэн */
export function renderResult(info, status, { maskedPhone = '', clinicPhone = '' } = {}) {
  const phone = maskedPhone ? ` Утас: ${maskedPhone}.` : '';
  const text = status === 'pending_confirmation'
    ? `Хүсэлтийг хүлээн авлаа: ${when(info)}.${phone} Эмнэлгийн ажилтан баталгаажуулж тантай холбогдоно.`
    : `Таны цаг баталгаажлаа: ${when(info)}.${phone} Өөрчлөх, цуцлах бол эмнэлэгтэй холбогдоно уу: ${clinicPhone}.`;
  return msg(text, [HUMAN_QR], maskedPhone ? { storeText: cap(text).split(maskedPhone).join(PHONE_MASK) } : {});
}

/**
 * «Төлбөр шалгах»-ын хариу. @param {{ status: string, payment: null | { status: string, amount: number|null, holdUntil: Date|null, url: string|null } }} view
 * `human` — яриа ажилтанд шилжсэн үеийн хувилбар: ботын товч («Цаг захиалах», «Ажилтантай ярих») ажиллахгүй тул quick
 * reply-гүй, «Цаг захиалах»-ыг дарна уу гэж хэлэхгүй (төлбөрийн «Төлбөр шалгах» товч хэвээр — тэр ажилтны ярианд ч хариулна).
 * @returns {{ text: string, quickReplies: object[], buttons?: object[], done: boolean, handoff?: true, outcome: 'paid'|'pending'|'expired'|'refund' }}
 */
export function renderPayStatus(info, view, { ref, clinicPhone = '', human = false }) {
  const ps = view?.payment?.status ?? (view?.status === 'confirmed' ? 'paid' : view?.status === 'cancelled' ? 'cancelled' : 'pending');
  // Захиалга цуцлагдсан боловч төлбөр төлөгдсөн / буцаан олгох төлөвт (эмнэлэг цуцалсан, эсвэл hold дууссаны дараа төлсөн)
  // — «баталгаажлаа» гэж ХЭЛЭХГҮЙ: ажилтан шийднэ
  if (ps === 'refund_required' || (view?.status === 'cancelled' && ps === 'paid')) {
    return { ...msg('Төлбөр хугацаа дууссаны дараа орсон байна. Эмнэлгийн ажилтан тантай холбогдоно.'), done: true, handoff: true, outcome: 'refund' };
  }
  if (ps === 'paid' || view?.status === 'confirmed') {
    return { ...msg(`Төлбөр төлөгдөж, таны цаг баталгаажлаа: ${when(info)}. Өөрчлөх, цуцлах бол эмнэлэгтэй холбогдоно уу: ${clinicPhone}.`, human ? [] : [HUMAN_QR]), done: true, outcome: 'paid' };
  }
  if (ps === 'expired' || ps === 'cancelled' || view?.status === 'cancelled') {
    if (human) return { ...msg(`Төлбөрийн хугацаа дууссан тул цаг чөлөөлөгдлөө. Хэрэв та төлсөн бол эмнэлэгтэй холбогдоно уу: ${clinicPhone}. Хариуцсан ажилтан ажлын цагаар тусална.`), done: true, outcome: 'expired' };
    return { ...msg(`Төлбөрийн хугацаа дууссан тул цаг чөлөөлөгдлөө. Хэрэв та төлсөн бол эмнэлэгтэй холбогдоно уу: ${clinicPhone}. Дахин захиалах бол «Цаг захиалах»-ыг дарна уу.`, [BOOK_QR, HUMAN_QR]), done: true, outcome: 'expired' };
  }
  const until = hhmmUb(view?.payment?.holdUntil);
  // 2026-12-12 (эзэмшигч, PR 80-ийн шалгалтын F2): төлчихөөд «бүртгэгдээгүй» гэж харсан хүн ДАХИН төлөхгүй (QPay товч хэвээр)
  const text = `Төлбөр хараахан бүртгэгдээгүй байна: ${when(info)}. ${until ? `${until} хүртэл` : 'Хугацаандаа'} төлөөд «Төлбөр шалгах»-ыг дахин дарна уу. ${PAY_TWICE_NOTE}`;
  return { text: cap(text, MSG_LIMITS.buttonText), quickReplies: [], buttons: payButtons(ref, view?.payment?.url ?? null), done: false, outcome: 'pending' };
}

/** Төлөгдөөгүй төлөвийн хариуны сүүлийн мөр — гүйлгээ QPay / UB Beauty-д хэдэн минут хоцорч бүртгэгдэж болно */
export const PAY_TWICE_NOTE = 'Төлсөн бол дахин төлөх шаардлагагүй — гүйлгээ бүртгэгдэхэд хэдэн минут болж магадгүй, хэсэг хүлээгээд дахин шалгана уу.';

/** Тогтмол мэдэгдлүүд */
export const NOTICE = Object.freeze({
  stale: 'Доорх товчноос сонгоно уу.',
  expired: 'Өмнөх захиалгын алхмын хугацаа дууссан тул эхнээс нь эхэлье.',
  phoneRetry: 'Дугаарыг хүлээж авч чадсангүй. Монголын 8 оронтой гар утасны дугаараа дахин илгээнэ үү.',
  noSlotsDay: 'Энэ өдрийн сул цаг дууслаа. Өөр өдөр сонгоно уу.',
  noMoreDays: 'Үүнээс хойших өдрүүдэд онлайнаар захиалах боломжгүй. Доорх өдрүүдээс сонгоно уу.',
  nameRetry: 'Нэрээ үсгээр бичнэ үү (жишээ нь: Бат Болд). Асуух зүйл байвал «Ажилтантай ярих» гэж бичнэ үү.',
  // «сул цаг байна уу» гэх мэт асуултад урсгал эхлэхэд (agent.js softBooking) — асуултын хариу болж уншигдана
  available: 'Сул цагийг эндээс харж, шууд захиалах боломжтой.',
  // «Сул өдөр → сайт» горимд (available-ийн оронд — чатаар захиалахгүй, баталгаа өгөхгүй)
  siteAvailable: 'Сул өдрүүдийг эндээс харж, захиалгаа SkinAid-ийн сайтаар хийх боломжтой.',
  // «Сул өдөр → сайт»: нэг багцад хоёр ӨӨР товч ирсэн — аль нэгийг нь чимээгүй сонгохгүй, алхмыг дахин асууна
  siteConflict: 'Хоёр өөр сонголт зэрэг ирлээ. Аль нэгийг нь дахин сонгоно уу.',
  // Буруу таарсан үеийн гарц (шүүлтүүр хэзээ ч бүрэн биш): шинээр эхэлсэн мессежийн төгсгөлд
  existingHelp: 'Авсан цагаа өөрчлөх, цуцлах бол «Ажилтантай ярих» гэж бичнэ үү.',
  // Идэвхтэй урсгалын алхмыг дахин харуулахад (AI хүн хэрэгтэй гэсэн асуултыг чимээгүй залгихгүй)
  askStaff: 'Өөр асуулт байвал «Ажилтантай ярих» гэж бичнэ үү.',
  // Утасны алхамд дугаар биш, нэр шиг богино бичвэр ирсэн (нэрээ дахин бичсэн, эсвэл «утасгүй» мэт богино хариу) — AI руу
  // явуулахгүй (нэр байж болзошгүй). Нэр гэж ТААМАГЛАХГҮЙ: дугаараа яаж илгээх, нэрээ яаж засах, ажилтанд яаж хүрэхийг хэлнэ
  nameFix: 'Утасны дугаараа тоогоор илгээнэ үү. Нэрээ засах бол доорх «Нэр засах» товчийг дарна уу. Асуух зүйл байвал «Ажилтантай ярих» гэж бичнэ үү.',
});

/**
 * Захиалгын алхмын дунд зураг / бичлэг / дуут мессеж / файл ирэхэд — алхмын мессежийн ӨМНӨ залгана (withNotice); захиалга
 * тасрахгүй. Зураг харахгүй, онош тавихгүй — social/disclosure.js-ийн зургийн загвартай ИЖИЛ зарчим: «хараахан хэн ч үзээгүй»
 * гэдгийг ҮГЭЭР хэлнэ, хүндэрвэл хариу хүлээлгүй залгахыг сануулна; ажилтанд хүрэх замыг нэрлэнэ.
 */
export const mediaNotice = (clinicPhone = '', { go = true } = {}) => 'Таны илгээсэн файлыг хүлээн авлаа. Зураг, бичлэгийг тань хараахан хэн ч үзээгүй байна — чатаар ирсэн зураг, бичлэгээр дүгнэлт гаргах боломжгүй. '
  + 'Ажилтанд үзүүлэх бол «Ажилтантай ярих» гэж бичнэ үү. Бие тань хүндэрч байвал хариу хүлээлгүй эмнэлэг рүү залгах, ажлын бус цагт яаралтай тусламжид хандана уу.'
  // go: алхмыг дахин харуулж чадсан үед л «үргэлжлүүлье» (цагийн систем унасан мэдэгдлийн өмнө хэлэхгүй)
  + `${clinicPhone ? `\nЭмнэлгийн утас: ${clinicPhone}` : ''}${go ? '\n\nЗахиалгаа үргэлжлүүлье.' : ''}`;
/** Төлбөр хүлээж буй алхамд файл (ихэвчлэн гүйлгээний баримт) ирэхэд — төлбөрийн төлөвийн (эсвэл «шалгаж чадсангүй»-ийн) ӨМНӨ.
 *  Шалгалтын үр дүнг ЭНД амлахгүй (дараагийн мөр хэлнэ). Богино: товчтой загвар ≤ 640 */
export const mediaPayNotice = () => 'Таны илгээсэн файлыг хүлээн авлаа. Зураг, бичлэгийг тань хараахан хэн ч үзээгүй байна — ажилтанд үзүүлэх бол «Ажилтантай ярих» гэж бичнэ үү.';
/** Зураг ХОЁР дахь удаа ирж яриа ажилтанд шилжих үед зургийн загвар хариуны доор: захиалга дуусаагүй үлдсэнийг чимээгүй өнгөрөөхгүй */
export const unfinishedNote = (link = '') => `Цаг захиалга тань дуусаагүй үлдлээ — хариуцсан ажилтан ажлын цагаар тусална.${link ? ` Сайтаар өөрөө захиалах бол: ${link}` : ''}`;
/** Мөн адил, төлбөр хүлээж буй алхамд: захиалга, hold хэвээр — товч ажилтны ярианд ч хариулна */
export const payKeptNote = 'Захиалга тань хэвээр байгаа. Төлбөрөө төлсөн бол дээрх «Төлбөр шалгах» товчийг дарж шалгана уу.';
/** Мөн адил, цаг хадгалах хугацаа (hold) ДУУССАН бол: «хэвээр байгаа» гэж амлахгүй — төлөвийг товчоор шалгуулна */
export const payLateNote = 'Захиалгынхаа төлөвийг дээрх «Төлбөр шалгах» товчийг дарж шалгана уу.';
/** «…таны нэр мөн үү?» → «Биш / Үгүй» гэж бичсэн: асуусан бичвэр нэр биш байсан — хариуцсан ажилтанд (урсгал дуусна) */
export const renderAskNo = () => msg(handoffTemplate('generic'), []);

/** Урсгалыг хаадаг мэдэгдэл (төлөв арилна) */
export function renderEnd(kind, { link = '', clinicPhone = '' } = {}) {
  switch (kind) {
    case 'cancelled':
      return msg('Захиалгыг зогсоолоо. Дахин эхлэх бол «Цаг захиалах»-ыг дарна уу.', [BOOK_QR, HUMAN_QR]);
    case 'unknown':
      return msg(`Энэ захиалгын мэдээлэл олдсонгүй. Эмнэлэгтэй холбогдоно уу: ${clinicPhone}.`, [BOOK_QR, HUMAN_QR]);
    case 'wait':
      return msg('Төлбөрийг дөнгөж шалгалаа. Нэг минутын дараа «Төлбөр шалгах»-ыг дахин дарна уу.');
    default:
      return msg(`Чатаар цаг захиалах түр боломжгүй байна. Сайтаар захиална уу: ${link}`, [HUMAN_QR]);
  }
}

/**
 * UB Beauty-ийн алдааны код → үйлчлүүлэгчид хэлэх текст + дараагийн алхам. API-ийн `message`-ийг ХЭЗЭЭ Ч дамжуулахгүй
 * (давхардлын мессеж өөр хүний цагийг задална). `where`: 'post' (захиалга үүсгэх) | 'read' (жагсаалт, сул цаг) | 'check'.
 * next: 'time' | 'day' | 'staff' | 'cat' | 'phone' | 'name' | 'stay' (төлөв хэвээр, дараа дахин) | 'end' (урсгал дуусна)
 * @returns {{ text: string, next: string, alert?: true }}
 */
export function messageForError(code, opts = {}) {
  const m = errorMessage(code, opts);
  // Төлбөр шалгах үед захиалга АЛЬ ХЭДИЙН үүссэн (hold, магадгүй төлбөр ч орсон): «сайтаар захиална уу» гэж ХЭЛЭХГҮЙ — төлсөн
  // хүн дахин захиалж, дахин төлөх ёсгүй. «Дөнгөж шалгалаа» (RATE_LIMITED), «олдсонгүй» (NOT_FOUND) өөрийн текстээр.
  if (opts.where === 'check' && code !== 'RATE_LIMITED' && code !== 'NOT_FOUND') {
    return {
      text: `Төлбөрийг одоогоор шалгаж чадсангүй. Хэдэн минутын дараа «Төлбөр шалгах»-ыг дахин дарна уу. Төлсөн бол дахин төлөх шаардлагагүй. Яаралтай бол эмнэлэгтэй холбогдоно уу: ${opts.clinicPhone ?? ''}.`,
      // `next` — кодын ангилал хэвээр (шалгах үед хэрэглэгдэхгүй: төлөв хөдлөхгүй, engine.payCheck зөвхөн текст, alert-ийг авна)
      next: m.next, ...(m.alert ? { alert: /** @type {const} */ (true) } : {}),
    };
  }
  return m;
}
function errorMessage(code, { where = 'read', field = null, link = '', clinicPhone = '' } = {}) {
  const site = `Сайтаар захиална уу: ${link}`;
  switch (code) {
    case 'SLOT_TAKEN':
      return { text: 'Энэ цаг дөнгөж авагдлаа. Өөр цаг сонгоно уу.', next: 'time' };
    case 'SLOT_PAST':
    case 'OUTSIDE_HORIZON':
      return { text: 'Сонгосон цаг захиалах боломжгүй боллоо. Өөр өдөр сонгоно уу.', next: 'day' };
    case 'DOCTOR_UNAVAILABLE':
    case 'DOCTOR_REQUIRED':
      return { text: 'Сонгосон мэргэжилтэн энэ үйлчилгээнд цаг авахгүй байна. Дахин сонгоно уу.', next: 'staff' };
    case 'SERVICE_UNAVAILABLE':
      return { text: 'Энэ үйлчилгээг одоогоор онлайнаар захиалах боломжгүй байна. Өөр үйлчилгээ сонгоно уу.', next: 'cat' };
    case 'DUPLICATE_BOOKING':
      return { text: `Энэ дугаараар энэ үйлчилгээнд идэвхтэй цаг бүртгэлтэй байна. Дэлгэрэнгүйг эмнэлгээс лавлана уу: ${clinicPhone}.`, next: 'end' };
    case 'PHONE_LIMIT':
      return { text: `Энэ дугаарт идэвхтэй захиалга олон байна. Эмнэлэгтэй холбогдоно уу: ${clinicPhone}.`, next: 'end' };
    case 'VALIDATION':
      if (field === 'customer.phone') return { text: NOTICE.phoneRetry, next: 'phone' };
      if (field === 'customer.name') return { text: NOTICE.nameRetry, next: 'name' };
      return where === 'post' ? { text: `Захиалга амжилтгүй боллоо. ${site}`, next: 'end' } : { text: `Цагийн системтэй холбогдож чадсангүй. ${site}`, next: 'end' };
    case 'RATE_LIMITED':
      if (where === 'check') return { text: 'Төлбөрийг дөнгөж шалгалаа. Нэг минутын дараа «Төлбөр шалгах»-ыг дахин дарна уу.', next: 'stay' };
      return where === 'post' ? { text: `Одоогоор чатаар захиалах боломжгүй байна. ${site}`, next: 'end' } : { text: `Цагийн систем түр завгүй байна. Түр хүлээгээд дахин оролдоно уу, эсвэл ${site.toLowerCase()}`, next: 'stay' };
    case 'LOCAL_CAP':
      return { text: `Одоогоор чатаар захиалах боломжгүй байна. ${site}`, next: 'end' };
    case 'NETWORK':
    case 'INTERNAL':
    case 'MIGRATION_PENDING':
    case 'UNKNOWN':
      return where === 'post'
        ? { text: 'Холболтын алдаа гарлаа. Утасны дугаараа дахин илгээнэ үү — давхар захиалга үүсэхгүй.', next: 'phone' }
        : { text: `Цагийн системтэй холбогдож чадсангүй. Түр хүлээгээд дахин оролдоно уу, эсвэл ${site.toLowerCase()}`, next: 'stay' };
    case 'IDEMPOTENCY_MISMATCH':
      return { text: 'Холболтын алдаа гарлаа. Утасны дугаараа дахин илгээнэ үү.', next: 'phone' };
    case 'NOT_FOUND':
      return { text: `Энэ захиалгын мэдээлэл олдсонгүй. Эмнэлэгтэй холбогдоно уу: ${clinicPhone}.`, next: 'end' };
    // Суваг хаалттай, түлхүүр хүчингүй, QPay холбогдоогүй, тохируулаагүй — эзэмшигчид мэдэгдэх ёстой төлөв
    case 'PAYMENT_UNAVAILABLE':
    case 'CHANNEL_PAUSED':
    case 'CLINIC_UNAVAILABLE':
    case 'INVALID_KEY':
    case 'ORIGIN_NOT_ALLOWED':
    case 'NOT_CONFIGURED':
    default:
      return { text: `Чатаар цаг захиалах түр боломжгүй байна. ${site}`, next: 'end', alert: true };
  }
}
