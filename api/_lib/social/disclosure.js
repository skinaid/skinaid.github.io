/**
 * Messenger AI — КОДЫН бичдэг тогтмол текстүүд (LLM бичихгүй, хасаж чадахгүй). ЦЭВЭР модуль.
 * Эх сурвалж: skinaid/ubbeauty@1a43c95c src/lib/social/disclosure.ts. SkinAid-ийн өөрчлөлт: composeBotReply давхар
 * мэндчилгээг хасна (stripLeadingGreeting).
 *
 *   · AI тодруулга — Meta-ийн бодлого: эхний ботын хариу, удаан завсарласны дараа, хүнээс бот руу буцахад.
 *     Сүүдэрт ноорогт «бот илгээх байсан» текст; «Автомат» горимд яг энэ текст илгээгдэнэ (`composeBotReply`,
 *     `handoffMessage`).
 *   · Зураг/видео/дууны загвар хариу — AI зураг харахгүй, онош тавихгүй.
 *   · Шилжүүлгийн текст сэдвээр (`handoffTemplate`; сэдвийг ./handoff-topic.js сонгоно).
 *   · Яаралтай, зураг, онлайн зөвлөгөөний текстэд эмнэлгийн утсыг КОД нэмнэ (LLM утасны дугаар харахгүй — assertNoPii).
 */

/** Сүүлийн ботын хариунаас хойш ийм хугацаа өнгөрвөл тодруулгыг дахин залгана */
export const DISCLOSURE_GAP_HOURS = 24;

/** Тодруулгын эхний өгүүлбэр — бот гэдгээ хэлнэ (Meta-ийн бодлого). Handoff/зургийн загварын өмнө ч энийг л залгана. */
export function aiIntro(clinicName) {
  const name = String(clinicName ?? '').trim().slice(0, 80) || 'Эмнэлгийн';
  return `Сайн байна уу! Би ${name}-ийн AI туслах.`;
}

export function aiDisclosure(clinicName) {
  return (
    `${aiIntro(clinicName)} Ерөнхий мэдээлэл, цаг захиалгад тусална. ` +
    'Эмчийн зөвлөгөө шаардлагатай асуултад манай ажилтан, эмч хариулна. Хүссэн үедээ «Ажилтантай ярих» гэж бичнэ үү.'
  );
}

/** Ботын хариуны доорх КОДЫН тогтмол quick reply — дарвал «Ажилтантай ярих» текст ирж, human_request дохиогоор хүнд шилжинэ */
export const HUMAN_QUICK_REPLY = Object.freeze({ title: 'Ажилтантай ярих', payload: 'HUMAN' });

/** Тодруулга залгах эсэх: энэ ярианд бот анх удаа, эсвэл удаан завсарласан, эсвэл хүнээс буцсан */
export function needsDisclosure({ lastBotAt, now, returnedFromHuman }) {
  if (returnedFromHuman || !lastBotAt) return true;
  return now.getTime() - lastBotAt.getTime() >= DISCLOSURE_GAP_HOURS * 3600_000;
}

/** Хариуны эхний мэндчилгээ (+ араас нь байгаа цэг таслал, зай) */
const LEADING_GREETING = /^(?:сайн\s+байна\s+уу|сайн\s+байцгаана\s+уу|сайн\s+уу|өглөөний\s+мэнд|өдрийн\s+мэнд|оройн\s+мэнд|мэнд\s+хүргэе|hello|hi)(?![\p{L}\p{N}])[\s!?.,…:;-]*/iu;

/**
 * Тодруулга «Сайн байна уу!»-гаар эхэлдэг тул хариуны эхний мэндчилгээг хасна (SkinAid-ийн нэмэлт, 2026-11-26: анхны
 * бодит ноорогт «Сайн байна уу» хоёр удаа давхардсан). Үлдсэн хэсгийн эхний үсгийг томруулна. Хасаад хоосон бол ''.
 * @param {string} body
 */
export function stripLeadingGreeting(body) {
  const rest = String(body ?? '').replace(LEADING_GREETING, '').trim();
  return rest ? rest.charAt(0).toLocaleUpperCase('mn') + rest.slice(1) : '';
}

/** Илгээх текст = (тодруулга) + хариу (тодруулгатай үед хариуны мэндчилгээг давхардуулахгүй); 2000 тэмдэгтэд багтаана */
export function composeBotReply(reply, { clinicName, withDisclosure }) {
  const body = String(reply ?? '').trim();
  if (!withDisclosure) return body.slice(0, 2000);
  const rest = stripLeadingGreeting(body);
  return (rest ? `${aiDisclosure(clinicName)}\n\n${rest}` : aiDisclosure(clinicName)).slice(0, 2000);
}

/**
 * Хүнд шилжүүлэх ЕРӨНХИЙ текст («Автомат» горимд илгээнэ — дараа нь бот тэр ярианд чимээгүй). Сэдэв тодорхойгүй, эсвэл
 * дэд сэдвийг найдвартай ялгаж чадаагүй үед (handoff-topic.js) энэ очно.
 */
export const HANDOFF_REPLY =
  'Таны асуултыг манай ажилтанд дамжууллаа. Ажлын цагаар удахгүй хариулна. Түр хүлээнэ үү. Бие тань хүндэрч байвал яаралтай тусламжид хандана уу.';

/**
 * Шилжүүлгийн текстийн сэдэв (ноорогт `templateKey` — ажиглалтад). Сэдвийг handoff-topic.js сонгоно, текстийг энд.
 * Үг: чатын шинжилгээний тайлангийн «Зассан хувилбар» (эмч, эзэмшигч батална). Аль ч цагт зөв уншигдана — цаг таних
 * логикгүй («ажлын цагаар», «ажлын бус цагт» гэж нөхцөлтэй бичсэн).
 */
export const HANDOFF_TOPICS = Object.freeze([
  'urgent', 'pregnancy', 'minor', 'medication', 'diagnosis', 'treatment_fit', 'procedure_fit',
  'complaint', 'refund', 'legal', 'booking_change', 'product', 'photo_consult', 'media', 'generic',
]);
/** Эмнэлгийн утсыг (КОД) текстийн доор нэмдэг сэдэв — «доорх утсаар залгах» */
export const PHONE_TOPICS = Object.freeze(['urgent', 'photo_consult', 'media']);

const cleanPhone = (p) => String(p ?? '').trim();
/** «доорх утсаар залгах» — утас байхгүй бол дугааргүй хэлбэр */
const callBy = (p) => (p ? 'доорх утсаар залгах' : 'эмнэлэг рүү утсаар залгах');
const phoneLine = (p) => (p ? `\nЭмнэлгийн утас: ${p}` : '');
/** Процедурын дараах хүндрэлийн мөр (зураг, онлайн зөвлөгөөний текст) */
const worseLine = (p) => `Процедурын дараа бие тань хүндэрч байвал хариу хүлээлгүй ${callBy(p)}, ажлын бус цагт яаралтай тусламжид хандана уу.`;

/** @type {Record<string, (p: string) => string>} */
const TOPIC_TEXT = {
  urgent: (p) => 'Процедурын дараах таны байдлын талаарх мэдээллийг ажилтанд дамжууллаа. AI туслах энэ талаар зөвлөгөө өгөхгүй. ' +
    'Амьсгал давчдах, хэл, хоолой хавдах шинж илэрвэл цаг үл харгалзан яаралтай тусламжид (103) шууд хандана уу. ' +
    'Хавдар, өвдөлт хурдан нэмэгдэх, арьс цайх эсвэл хөхрөх, хараа бүдгэрэх зэрэг хүнд шинж илэрвэл хариу хүлээлгүй ' +
    `${callBy(p)}, ажлын бус цагт яаралтай тусламжид хандана уу.${phoneLine(p)}`,
  pregnancy: () => 'Жирэмсэн болон хөхүүл үеийн эмчилгээний асуултад зөвхөн эмч хариулна. Асуултыг тань дамжууллаа, манай ажилтан ажлын цагаар холбогдоно.',
  minor: () => 'Насанд хүрээгүй хүний эмчилгээний асуултад манай ажилтан, эмч тусгайлан хариулдаг. Асуултыг тань дамжууллаа.',
  medication: () => 'Эм, тосны хэрэглээний талаар AI туслах зөвлөгөө өгөхгүй. Асуултыг тань эмчид хүргэхээр ажилтанд дамжууллаа.',
  diagnosis: () => 'Таны асуултыг хүлээн авлаа. Арьсны байдлыг эмч биечлэн үзэж тодорхойлдог тул AI туслах дүгнэлт хэлэхгүй. Манай ажилтан эмчийн үзлэгийн цаг товлоход тань тусална.',
  treatment_fit: () => 'Танд аль эмчилгээ тохирохыг эмч арьсыг тань үзсэний дараа санал болгодог. Асуултыг тань ажилтанд дамжууллаа, үзлэгийн цаг товлоход тусална.',
  procedure_fit: () => 'Энэ процедурыг танд хийж болох эсэхийг эмч үзлэгээр шийддэг. Асуултыг тань ажилтанд дамжууллаа, шаардлагатай бол эмч хариулна.',
  complaint: () => 'Санал, гомдлоо бичсэнд баярлалаа. Таны хэлсэн асуудлыг хариуцсан ажилтанд дамжууллаа, тантай холбогдоно.',
  refund: () => 'Төлбөр, буцаалтын асуудлыг хариуцсан ажилтан шийддэг. Таны хүсэлтийг дамжууллаа, тантай холбогдоно.',
  legal: () => 'Таны асуултыг эмнэлгийн удирдлагад дамжууллаа. Хариуцсан хүн тантай холбогдоно.',
  booking_change: () => 'Таны хүсэлтийг ажилтанд дамжууллаа. Ажилтан захиалгыг тань шалгаад боломжит цагийг санал болгоно.',
  product: () => 'Бүтээгдэхүүний талаарх таны асуултыг ажилтанд дамжууллаа.',
  photo_consult: (p) => 'Чатаар илгээсэн зураг, тайлбар дээр үндэслэн бид онош тавих, эмчилгээ сонгохгүй; тохирох эмчилгээг эмч үзлэгээр тогтооно. ' +
    `Таны хүсэлтийг ажилтанд дамжууллаа. ${worseLine(p)}${phoneLine(p)}`,
  // Зураг, видео, дуу, файл ирэхэд (LLM-гүй) — зураг харахгүй, онош тавихгүй
  media: (p) => 'Таны илгээсэн файлыг хүлээн авлаа. AI туслах зураг, бичлэгийг харж дүгнэлт гаргахгүй, зураг эмчийн үзлэгийг орлохгүй. ' +
    `Манай ажилтан ажлын цагаар хариулна. ${worseLine(p)}${phoneLine(p)}`,
  generic: () => HANDOFF_REPLY,
};

/**
 * Сэдвийн шилжүүлгийн текст. Танихгүй сэдэв → ерөнхий текст. Утсыг (PHONE_TOPICS) зөвхөн КОД нэмнэ.
 * @param {string} topic @param {string|null} [clinicPhone]
 */
export function handoffTemplate(topic, clinicPhone) {
  const fn = Object.hasOwn(TOPIC_TEXT, topic) ? TOPIC_TEXT[topic] : TOPIC_TEXT.generic;
  return fn(cleanPhone(clinicPhone));
}

/** Бүх шилжүүлгийн текст (тест, PR-ийн хүснэгт) @returns {{ key: string, text: string }[]} */
export function allHandoffTemplates(clinicPhone) {
  return HANDOFF_TOPICS.map((key) => ({ key, text: handoffTemplate(key, clinicPhone) }));
}

/** Зураг, видео, дуу, файл ирэхэд (LLM-гүй) — утсыг код нэмнэ */
export const mediaReply = (clinicPhone) => handoffTemplate('media', clinicPhone);

/**
 * Загвар хариу (handoff, зураг, яаралтай) — энэ ярианд ботын АНХНЫ мессеж бол (эсвэл удаан завсарласан / хүнээс буцсан)
 * өмнө нь «Би …-ийн AI туслах» гэж танилцуулна: хэрэглэгч автомат хариу авч байгаагаа мэднэ. 2000 тэмдэгтэд багтаана.
 * @param {string} template @param {{ clinicName?: string, withDisclosure?: boolean }} o
 */
export function handoffMessage(template, { clinicName, withDisclosure } = {}) {
  const body = String(template ?? '').trim();
  return (withDisclosure && body ? `${aiIntro(clinicName)} ${body}` : body).slice(0, 2000);
}

/**
 * «Холбоо барих» мөр — утас/имэйл асуусан хариуны доор КОД нэмнэ (LLM-д дугаар, хаяг очдоггүй, LLM бичдэггүй).
 * Анхны бодит eval (2026-11-26): утас/имэйлийн асуулт бүр ажилтанд шилждэг байв — prompt «систем нэмнэ» гэдэг ч код нэмдэггүй байсан.
 * @param {{ phone?: string|null, email?: string|null }} c
 * @returns {string} хоосон = нэмэх зүйл алга
 */
export function contactLine(c) {
  const phone = String(c?.phone ?? '').trim();
  const email = String(c?.email ?? '').trim();
  const parts = [phone ? `утас ${phone}` : '', email ? `имэйл ${email}` : ''].filter(Boolean);
  return parts.length ? `Холбоо барих: ${parts.join(' · ')}` : '';
}

/** Яаралтай (гаж нөлөө) — утсыг код нэмнэ */
export const urgentReply = (clinicPhone) => handoffTemplate('urgent', clinicPhone);
