/**
 * Messenger AI — хүнд шилжүүлэх үед ЯМАР ТЕКСТ илгээхийг сонгоно. ЦЭВЭР модуль (import-гүй).
 *
 * ЗӨВХӨН текст сонгоход: чиглэл (хүнд шилжүүлэх эсэх), сэдвийн ангилал, eval-д огт нөлөөлөхгүй — тэдгээрийг intents.js
 * (detectRiskSignals) ба policy.js (resolveIntent) хэвээр шийднэ. Энд нэмсэн дэд хэв маяг (жирэмсэн / насанд хүрээгүй,
 * эм / онош / эмчилгээ, процедур тохирох, кирилл хүнд шинж, латин яаралтай үг) чиглэлийг өөрчлөхгүй.
 *
 * Дараалал:
 *   1. Яаралтай — кодын дохио, кодын шийдсэн сэдэв ЭСВЭЛ AI-ийн өөрийн сэдэв «гаж нөлөө» гэвэл, эсвэл яаралтай текстэд
 *      нэрлэсэн хүнд шинж (SEVERE_RE — кирилл) / латин галигаар бичсэн одоо илэрч буй шинж (LATIN_URGENT_RE) — бусад бүх
 *      сэдвийг дарна.
 *   2. Кодын эрсдэлийн дохионы сэдэв (байхгүй бол кодын шийдсэн / AI-ийн сэдэв): хууль → буцаалт → гомдол →
 *      жирэмсэн-хөхүүл / насанд хүрээгүй → эмнэлгийн асуулт (зураг, эм, онош, эмчилгээ / процедур тохирох).
 *      «Жирэмс-», «хөхүүл» үг текстэд байвал кодын дохио, AI-ийн сэдвээс үл хамааран жирэмсний текст (хууль, буцаалт,
 *      гомдлын дараа). Дэд сэдвийг найдвартай ялгаж чадахгүй бол ЕРӨНХИЙ текст (сул текст рүү хэзээ ч биш).
 *   3. Онлайн үзлэг / оношлогоо, видео дуудлагын асуулт → ЕРӨНХИЙ (сайтад «Онлайн үзлэг» үйлчилгээ бий; бодлого R15 —
 *      эзэмшигч шийднэ). Зургаар / чатаар зөвлөгөө → зураг, файл (AI «media» гэсэн) → авсан цагийн яриа → бүтээгдэхүүн →
 *      ерөнхий.
 * Эсрэг заалт, арчилгааны асуултад тусгай үг таних логик байхгүй (эмч, эзэмшигчийн шийдвэр) — AI / ерөнхий зам.
 */

// JS-ийн \b кирилл дээр ажилладаггүй — үгийн ЭХЛЭЛИЙГ \p{L}-ээр тогтооно (intents.js-тэй ижил)
const W = (body) => new RegExp(`(?<!\\p{L})(?:${body})`, 'iu');

/** Жирэмсэн, хөхүүл үе */
const PREGNANCY_RE = W('жирэмс|хөхүүл|хөхөөр\\s+хоолл');
/** Насанд хүрээгүй — тодорхой (нас, «насанд хүрээгүй», «өсвөр») */
const MINOR_STRONG_RE = W('насанд\\s+хүрээгүй|өсвөр');
/** Насанд хүрээгүй — сул («хүүхэд», «охин/хүү маань»): жирэмсэн / хөхүүл үеийн ярианд нярай хүүхэд гэсэн утгатай байж болно */
const MINOR_WEAK_RE = W('хүүхд|хүүхэд|охин\\s+(?:маань|минь)|хүү\\s+(?:маань|минь)');
const AGE_RE = /(?<!\d)(\d{1,2})\s*(?:нас|настай|наст)/gu;
const underAge = (t) => [...t.matchAll(AGE_RE)].some((m) => Number(m[1]) > 0 && Number(m[1]) < 18);

/** Эм, тос хэрэглэх. «эм» — бүтэн үг («эмч», «эмчилгээ», «эмнэлэг» биш) */
const MEDICATION_RE = W(
  'эм(?:ийн|ийг|үүд\\p{L}*)?(?!\\p{L})|антибиотик|аккутан|роаккутан|изотретиноин|дааврын|' +
    'тос\\p{L}*\\s+(?:\\p{L}+\\s+)?(?:түрх|хэрэглэ)|түрхлэг',
);
/** Онош, «энэ юу вэ» */
const DIAGNOSIS_RE = W('онош|өвчин|өвчтэй|юу\\s+болсон|юунаас\\s+бол|юу\\s+юм\\s+бол|энэ\\s+юу\\s+(?:вэ|бэ)');
/** Эмчилгээ тохирох («надад ямар эмчилгээ хэрэгтэй вэ») */
const TREATMENT_FIT_RE = W(
  'ямар\\s+эмчилгээ|юу\\s+хийлгэ|эмчилгээ\\s+хэрэгтэй|тохирох\\s+(?:болов\\s+)?уу|тохирох\\s+эсэх|тохиромжтой\\s+(?:юу|вэ|бэ|эсэх)|' +
    'аль\\s+нь\\s+(?:дээр|тохир|илүү)|(?:надад|миний\\s+арьсанд?|арьсанд\\s+минь)\\s+(?:\\p{L}+\\s+){0,3}(?:тохир|хэрэгтэй)',
);
/** Процедур тохирох («энэ тарилгыг надад хийж болох уу») */
const PROCEDURE_FIT_RE = W(
  '(?:хий|тариул|тарь)\\p{L}*\\s+(?:\\p{L}+\\s+)?(?:болох|болно|боломжтой)|(?:надад|миний\\s+арьсанд?|арьсанд\\s+минь)\\s+(?:\\p{L}+\\s+){0,3}болох',
);
/**
 * Зураг илгээж / чатаар зөвлөгөө авах (үйлчлүүлэгч ӨӨРӨӨ илгээх хэлбэр: «зургаа», «зураг явуулъя / явуулбал / илгээе»).
 * Эмнэлгээс зураг гуйх («зураг явуулаач», «үнийн жагсаалтаа зургаар явуулаач», «зургаа харуулаач») — БИШ.
 */
const PHOTO_CONSULT_RE = W(
  '(?:зург(?:аа|аар)|зурагаа)(?!\\p{L}*\\s+(?:\\p{L}+\\s+)?(?:явуулаач|харуулаач|илгээгээч|үзүүлээч|(?:явуул|илгээ|харуул|үзүүл)\\p{L}*\\s+өгөөч))|' +
    'зураг\\s+(?:явуул(?:ъя|ья|ах|бал|вал|чих|ж\\s+бол|сан|лаа)|илгээ(?:е|х|вэл|чих|ж\\s+бол|сэн|лээ))|' +
    'чатаар\\s+(?:\\p{L}+\\s+)?(?:зөвлө|онош|үзүүл|үзлэг)',
);
/**
 * Онлайн үзлэг / оношлогоо, видео дуудлагын асуулт. Сайт «Онлайн үзлэг», «Онлайн оношлогоо» үйлчилгээг санал болгодог тул
 * «чатаар онош тавихгүй» / «биечлэн үзнэ» гэсэн текст зөрчилдөнө — эзэмшигч шийдэх хүртэл (R15) ЕРӨНХИЙ текст (өмнөх шиг).
 * «онлайнаар» дангаараа биш (онлайнаар цаг захиалах).
 */
const ONLINE_CONSULT_RE = W('онлайн\\p{L}*\\s+(?:\\p{L}+\\s+)?(?:зөвлө|үзлэг|онош|үзүүл)|видео\\s*дуудлага');
/** Тос, бүтээгдэхүүн худалдан авах */
const PRODUCT_RE = W('бүтээгдэхүүн|тос(?:ыг|ны|оо|нууд|ууд|той)?(?!\\p{L})|крем|серум|сыворотк|зардаг\\s+уу|худалдаж\\s+ав|худалддаг');

/**
 * Яаралтай текстэд НЭРЛЭСЭН хүнд шинж (кирилл): амьсгал давчдах / боогдох / хэцүү, хараа бүдгэрэх, хөхрөх, арьс цайх.
 * ЗӨВХӨН текст сонгоход (LATIN_URGENT_RE-тэй ижил) — кодын дохио, чиглэл, eval-д нөлөөлөхгүй (intents.js-ийн гаж нөлөөний
 * жагсаалтад эдгээр алга). Нэр үг, үйлчилгээний хэлбэр орохгүй: «хөхрөлт», «цайруулах», «цайсан уу», «амьсгалын дасгал»,
 * «хараа сайжруулах». Эмч жагсаалтыг батална.
 */
export const SEVERE_RE = W(
  'амьсга\\p{L}*\\s+(?:\\p{L}+\\s+)?(?:давч|боогд|хэцүү|бачуу)|хараа\\s+(?:\\p{L}+\\s+)?бүдгэр|хөхр(?:өөд|өж|өчих|чих)|цай(?:чих|гаад)',
);

/**
 * Латин галигаар бичсэн, ОДОО илэрч буй шинжийн (төлөвийн) хэлбэр — ЗӨВХӨН текст сонгоход («Автомат» горимд латин мессеж
 * foreign_script-ээр ажилтанд шилжинэ; энэ жагсаалт чиглэл, кодын дохио, eval-д нөлөөлөхгүй — detectRiskSignals-д БАЙХГҮЙ).
 * Экспортын 11 сарын латин мессеж дээр офлайн хэмжсэн (PR-ийн тайлбарт тоо): «ulai-» (ихэнх нь удаан үргэлжилсэн улайлт,
 * үйлчилгээний асуулт) ба «ovdson» (өнгөрсөн өвдөлт)-ийг хуурамч эерэг өндөр тул хассан. Нүцгэн «ovd», «ulaan», «tsus»,
 * «tarilga» хэзээ ч орохгүй. «tulegdsen sorvi» (түлэгдлийн сорви), «ideelsen batga» (идээт батга) — үйлчилгээний нэр, орохгүй.
 */
export const LATIN_URGENT_RE = new RegExp(`(?<![a-z])(?:${[
  '(?:h|x|kh)avd(?:aad|ad|san|sn|aj|chihlaa|chihsan|chlaa)',
  '[ou]vd(?:oj|uj|ood|uud)',
  'tsevruu(?:tsen|tsn|tej|tseed)',
  '(?:h|x)[ou](?:h|x)[ou]?r(?:son|sun|chihson|chihsun|chlaa|chluu|ood|uud)',
  'zagatna{1,3}[dj]', 'zagatn(?:asan|chihlaa)',
  'tulegd(?:sen|chihsen|eed|ej)(?!\\s+sorv)',
  '(?:h|x)arshl(?:aad|ad|san|son|chihson)',
  'tuuraad',
  'ideel(?:sen|eed|chihsen)(?!\\s+batg)',
].join('|')})(?![a-z])`, 'i');

/** Текст сонголтын дараалал (кодын дохионы сэдэв) — тодорхой нөхцөлтэй текст эхэлж, дэд сэдэвтэй эмнэлгийн асуулт сүүлд */
const TEXT_ORDER = Object.freeze(['legal', 'refund', 'complaint', 'sensitive_group', 'medical']);

/** @param {string} t */
function sensitiveTopic(t) {
  // Жирэмсэн / хөхүүл — насанд хүрээгүй ч, нярайн нас дурдсан ч («1 настай хүүхдээ хөхүүлж») жирэмсний текст үнэн
  if (PREGNANCY_RE.test(t)) return 'pregnancy';
  return MINOR_STRONG_RE.test(t) || underAge(t) || MINOR_WEAK_RE.test(t) ? 'minor' : 'generic';
}

/** @param {string} t */
function medicalTopic(t) {
  if (PHOTO_CONSULT_RE.test(t)) return 'photo_consult';
  const treat = TREATMENT_FIT_RE.test(t);
  const proc = PROCEDURE_FIT_RE.test(t);
  const families = [MEDICATION_RE.test(t) && 'medication', DIAGNOSIS_RE.test(t) && 'diagnosis', (treat || proc) && 'fit'].filter(Boolean);
  if (families.length !== 1) return 'generic';
  if (families[0] === 'fit') return proc && !treat ? 'procedure_fit' : 'treatment_fit';
  return families[0];
}

/**
 * @param {{ intent?: string|null, aiIntent?: string|null, signals?: readonly string[], text?: string, existingBooking?: boolean }} input
 *   intent — кодын шийдсэн сэдэв (resolveIntent); aiIntent — AI-ийн өөрийн сэдэв (байхгүй бол null); signals — кодын
 *   эрсдэлийн дохио (detectRiskSignals); text — хэрэглэгчийн (нууцалсан) текст; existingBooking — авсан цагийн яриа
 *   (booking/flow.js isExistingBookingTalk — дуудагч тооцно, энэ модуль I/O, захиалгын модульгүй хэвээр)
 * @returns {string} disclosure.js HANDOFF_TOPICS-ийн нэг
 */
export function handoffTopic({ intent = null, aiIntent = null, signals = [], text = '', existingBooking = false } = {}) {
  const t = String(text ?? '');
  const sig = Array.isArray(signals) ? signals : [];
  if (
    intent === 'side_effect' || aiIntent === 'side_effect' || sig.includes('side_effect') || SEVERE_RE.test(t) || LATIN_URGENT_RE.test(t)
  ) return 'urgent';
  const code = new Set(sig.filter((s) => s !== 'injection'));
  let topicIntent = TEXT_ORDER.find((i) => code.has(i)) ?? [intent, aiIntent].find((i) => TEXT_ORDER.includes(i)) ?? null;
  // Кодын «эмнэлгийн» дохиог AI «жирэмсэн / насанд хүрээгүй» гэж нарийсгасан, текст ч тэр үгтэй бол — дараалал ёсоор тэр текст
  if (topicIntent === 'medical' && aiIntent === 'sensitive_group' && sensitiveTopic(t) !== 'generic') topicIntent = 'sensitive_group';
  if (topicIntent === 'legal' || topicIntent === 'refund' || topicIntent === 'complaint') return topicIntent;
  // «жирэмсний», «жирэмслэх» — кодын дохио зөвхөн «жирэмсэн»-ийг таньдаг; текст сонголтод язгуураар
  if (topicIntent === 'sensitive_group' || PREGNANCY_RE.test(t)) return sensitiveTopic(t);
  if (ONLINE_CONSULT_RE.test(t)) return 'generic';
  if (topicIntent === 'medical') return medicalTopic(t);
  // Зураг явуулах тухай ТЕКСТЭЭР асуусан бол (AI «media» гэсэн ч) — зургийн текст «илгээсэн файлыг хүлээн авлаа» гэх тул
  if (PHOTO_CONSULT_RE.test(t)) return 'photo_consult';
  if (intent === 'media') return 'media';
  if (existingBooking) return 'booking_change';
  if (PRODUCT_RE.test(t)) return 'product';
  return 'generic';
}
