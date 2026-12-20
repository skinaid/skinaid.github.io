/**
 * Messenger AI — хамгаалалтын цөм. ЦЭВЭР модуль (runtime import-гүй; `node --test 'tools/test/*.test.mjs'`).
 *
 * Эх сурвалж: skinaid/ubbeauty@1a43c95c
 *   · src/lib/agents/guardrails.ts — findPii, assertNoPii, redactForLlm, LLM_FORBIDDEN_SOURCES, findForbiddenSources,
 *     assertNoForbiddenSources, hasEmoji, unknownPlaceholders, lintDraft, hasBlocking, cyrillicRatio, editRatio
 *   · src/lib/agents/eval-grade.ts — moneyMentions, percentMentions
 * SkinAid-д өөрчилсөн:
 *   · SMS/имэйлийн хэсгийг хассан (энд зөвхөн Messenger).
 *   · LLM_FORBIDDEN_SOURCES-д Firestore-ийн `bookings` (үйлчлүүлэгчийн нэр, утас) нэмсэн.
 *   · moneyMentions нь SkinAid-ийн каталогийн «₮50,000» (₮ угтвар) хэлбэрийг мөн уншина.
 *   · Placeholder-ийг огт зөвшөөрөхгүй (Messenger-ийн хариунд систем холбоосыг өөрөө нэмнэ).
 *   · Ярианы мессежид тусдаа, өргөн шүүлтүүр: findChatPii / redactChatText / normChatText (2026-12-12 — «Утас-99112233»,
 *     «9911 - 2233», «9911/2233», «99112233₮»); «За 99112233» мэт богино үгтэй дугаар РД биш, утас.
 */

// ============================================================
// 1) Хувийн мэдээлэл (PII)
// ============================================================

/** @typedef {'phone' | 'email' | 'register_no' | 'number'} PiiKind */
/**
 * @typedef {{ kind: PiiKind, match: string, money?: true, wide?: true, loose?: true }} PiiHit  (money, wide, loose — зөвхөн
 *   scanChatPii / findChatPii)
 *   money — мөнгөний тэмдэгтэй дугаар; wide — 2026-12-12-ноос өмнө утас гэж танигддаггүй байсан хэлбэр (ярианы өргөн хэлбэр
 *   «Утас-99112233», «9911 - 2233», эсвэл богино үгтэй «За 99112233») — цаг захиалах дугаарт нэмэлт нөхцөлтэй (booking/phone.js);
 *   loose — ТОДОРХОЙ НЭГ дугаар гэж бичигдээгүй (2026-12-20; PHONE_CLEAR_RE): бүлэглэл нь 8 цифр / 4 + 4 / нэг төрлийн завсартай
 *   2 + 2 + 2 + 2 / +976 биш («694658↵12», «5997519 2 цагт», «99 112 233»), эсвэл хажууд нь 1–3 тусгаарлагч / нэг цэг таслалын
 *   тэмдгээр өөр цифр залгасан («88 63 49 27 62», «2 99112233»), эсвэл өмнө нь регистр шиг угтвар (REGISTER_PREFIX_RE —
 *   «УБ 9911 2233», «УБ99.11.22.33») — нуугдана, гэхдээ цаг захиалах дугаар болохгүй (booking/phone.js)
 */
/** @typedef {[PiiKind, RegExp, string, { money?: true, wide?: true }?]} PiiRule  4 дэх нь: олдсон хэсгийн тэмдэг (PiiHit-д) */

// Мөнгөн дүнгийн араас (₮/төгрөг) ирсэн цифрийг утас/дугаар гэж үзэхгүй («59 000 000₮»)
const NOT_MONEY = String.raw`(?!\s*(?:₮|төг))`;
// Үл үзэгдэх тэмдэгт (2026-12-12): формат (\p{Cf} — тэг өргөнтэй зай, чиглэлийн тэмдэг, зөөлөн зураас, BOM, Монгол эгшгийн
// тусгаарлагч), эможийн хувилбар сонгогч ба keycap («9️⃣»)
// Тэмдэгтийн ангийн дотор шууд хэрэглэх хэлбэр: ДАВТАЛТ доторх `(?:…|${INV})` хэлбэр BOM (U+FEFF — \s ба \p{Cf} хоёуланд
// ордог) олон дараалсан үед экспоненциал удааширдаг (аудит 2026-12-12: 28 BOM ≈ 15 с) — үргэлж НЭГ анги болгоно
const INV_CH = String.raw`\p{Cf}︎️⃣`;
const INV = String.raw`[${INV_CH}]`;
// Ярианы тусгаарлагч: зай, цэг, зураас (богино / урт / хасах тэмдэг), налуу зураас, хаалт, үл үзэгдэх тэмдэгт. Таслал ОРОХГҮЙ
// (жагсаалт «6, 7, 8, 9, 10, 11 сард», дүн «59,000,000»), «:» ОРОХГҮЙ (цаг), ₮ ОРОХГҮЙ.
const SEP = String.raw`[\s.()\/\-‐-―−${INV_CH}]`;
// Олон улсын дугаар: «+82 10-1234-5678», «+1 (415) 555-0100» (Монголын +976-ийг доорх PHONE_RE авна)
const INTL_PHONE_RE = /\+(?!976)\d[\d\s().-]{6,}\d/gu;
// Монгол утас: 8 орон (5–9-өөр эхэлнэ), +976 угтвартай эсвэл үгүй; цифрийн хооронд нэг тусгаарлагч (зай, цэг, зураас,
// хаалт) байж болно — «9911 2233», «99 11 22 33», «9911.2233», «99 112 233», «9 9 1 1 2 2 3 3» (аудит 2026-11-25).
// Таслал ОРОХГҮЙ (үнэ «50,000»). Урт тооны хэсэг (данс) хуурамч эерэг өгөхгүйн тулд хоёр талдаа цифргүй.
// Араас нь тусгаарлагч + цифр үргэлжилбэл (карт «5011 2233 4455 6677») утас биш — урт дугаар бүхэлдээ нуугдана.
const PHONE_RE = new RegExp(String.raw`(?<![\d.-])(?:\+?976[\s.-]?)?\(?[5-9](?:[\s.()-]{0,2}\d){7}(?![\s.-]?\d)` + NOT_MONEY, 'gu');
// Данс, карт, бусад урт дугаар: тусгаарлагчийг тооцолгүй 9+ цифр
const LONG_NUMBER_RE = new RegExp(String.raw`(?<![\d,])\d(?:[\s.-]?\d){8,}(?![\d,])` + NOT_MONEY, 'gu');
// Домэйн нь ASCII — эс бөгөөс «a@b.mn-ээр» дэх монгол нөхцөлийг залгина
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/gu;
// Дугаарын өмнө ЗАЙгаар тусгаарлан бичдэг түгээмэл хоёр үсэгтэй үг («За 99112233», «Дугаар нь 99112233», «Ок 99112233»,
// «Та 99112233 руу…»). Зөвхөн жижиг үсгээр, эсвэл ЭХНИЙ үсэг нь л том — бүтэн том үсгээр («ЗА», «OK») бол регистрийн үсэг байж болно.
const LEAD_WORDS = ['за', 'ок', 'нь', 'ба', 'би', 'та', 'чи', 'мэ', 'ут', 'ээ', 'аа', 'өө', 'za', 'ok'];
const LEAD_WORD = LEAD_WORDS.map((w) => `[${w[0].toUpperCase()}${w[0]}]${w.slice(1)}`).join('|');
// Регистрийн дугаар: 2 үсэг (кирилл эсвэл латин — «ИЙ12345678», «UB12345678») + 8 цифр.
// Үл хамаарах (2026-12-12): дээрх үг + НЭГ зай (зай, таб, мөр шилжилт — үл үзэгдэх BOM U+FEFF БИШ: «За﻿99112233» нь
// «За99112233» шиг харагдана — аудит 2026-12-12) + Монгол гар утас, түүнийг доорх PHONE_RE ЯГ авах үед (араас нь цифр, ₮ / төг
// дагаагүй) → «За [утас]» (өмнө нь «[РД]» — цаг захиалах утасны алхамд дугаар танигддаггүй байв). Үг нь зайгүй / зураастай
// («За99112233»), бүтэн том үсгээр («ЗА 99112233»), эсвэл бусад үсэг («УБ 99112233») бол РД хэвээр. PHONE_RE авахгүй бол
// (₮-тэй, урт тоо) РД хэвээр — нууцлал хэзээ ч сулрахгүй. Араас нь ямар ч тусгаарлагчаар (зай, хаалт, налуу зураас, үл үзэгдэх
// тэмдэгт) эсвэл нэг цэг таслалын тэмдгээр цифр («За 99112233 2 цагт», «Ок 89051584‎7», «Ок 63666398(81», «За 73563038*52»),
// эсвэл мөнгө («За 99112233​₮») залгасан бол мөн РД хэвээр (хуучин шиг — дифференциал шалгалт 2026-12-12). «За 99112233, 2 цагт» —
// утас (таслал + зай).
const REGISTER_RE = new RegExp(String.raw`(?<!\p{L})(?!(?:${LEAD_WORD})[^\S\uFEFF][5-9]\d{7}(?!${SEP}*\d)(?![^\p{L}\s]\d)(?!${SEP}*(?:₮|төг)))` +
  String.raw`(?:[А-ЯЁӨҮа-яёөү]{2}|[A-Za-z]{2})[\s-]?\d{8}(?!\d)`, 'gu');

// Илрүүлэх дараалал: имэйл → РД → олон улсын утас → утас → урт дугаар. Олдсон хэсгийг дараагийнхаас нууна.
// Имэйл РД-ээс ӨМНӨ: «bold.bat@mail.mn 99112233» дээр РД «mn 99112233»-ийг авч имэйлийн нэрийг үлдээдэг байсан (аудит 2026-11-27).
/** @type {[PiiKind, RegExp, string][]} */
const PII_ORDER = [
  ['email', EMAIL_RE, '[имэйл]'],
  ['register_no', REGISTER_RE, '[РД]'],
  ['phone', INTL_PHONE_RE, '[утас]'],
  ['phone', PHONE_RE, '[утас]'],
  ['number', LONG_NUMBER_RE, '[дугаар]'],
];

/*
 * ЯРИАНЫ бичвэр (үйлчлүүлэгч, ажилтан, ботын мессеж — findChatPii / redactChatText; 2026-12-12) — дээрхээс гадна:
 * гар утсыг илүү өргөн тусгаарлагчтай, үгэнд зураас / цэгээр наалдсан, мөнгөний тэмдэгтэй хэлбэрээр. Мэдлэг, каталог, AI-ийн
 * хариуны шалгалт (findPii, redactForLlm) ӨМНӨХ ШИГЭЭ — тэнд «5000–6000 импульс» мэт бичвэр PII гэж хасагдахгүй.
 */
// Тусгаарлагч — дээрх SEP (үл үзэгдэх тэмдэгт, keycap-ийг оруулаад).
// Эхлэл: цифрийн араас биш; цифр + тусгаарлагчийн араас биш (урт тоо, огнооны үргэлжлэл) — цифрээс ЗӨВХӨН зайгаар тусгаарлагдсан
// бол болно (PHONE_RE шиг; «9911–2233 8811–2233» — хоёулаа, доорх төгсгөлийн дүрмийн хамт нэг удаад). Үсгийн араас
// зураас / цэг болно: «Утас-99112233», «утас.99112233», «Ут.99112233». Зай = харагдах зай (BOM U+FEFF нь JS-ийн \s-д ордог ч
// үл үзэгдэх: «6﻿8991‍1948» — 9 оронтой тоо — утас биш; дифференциал шалгалт 2026-12-12)
const CHAT_START = String.raw`(?<!\d)(?!(?<=\d${SEP}{1,3})(?<!\d[^\S\uFEFF]{1,3}))`;
// Гар утасны түгээмэл бүлэглэл л: 8 цифр зэрэгцээ, 4 + 4, 2 + 2 + 2 + 2 (бүлгийн хооронд дээрх тусгаарлагч ≤ 3 тэмдэгт); +976
// угтвартай байж болно — «9911 - 2233», «9911–2233», «9911/2233», «(9911)-(2233)», «99 - 11 - 22 - 33». Огноо «6/12/2026 9»,
// жагсаалт «6 - 7 - 8 - 9 - 10 - 11», 9+ цифр, ₮ / төг дагасан бүлэглэсэн тоо («5000–6000₮») ТААРАХГҮЙ.
// Мөнгөний шалгалт зай, ХААХ хаалт, үл үзэгдэх тэмдэгтийг алгасна: «(9911) (2233) ₮», «(5000–6000)₮» — хаалтыг таслаад мөнгийг
// «утас» гэж авахгүй (дифференциал шалгалт 2026-12-12). Нээх хаалт, налуу зураас алгасахгүй: «9911/2233 (₮50,000…)» нуугдана.
const CHAT_NOT_MONEY = String.raw`(?![\s)${INV_CH}]*(?:₮|төг))`;
// 2 + 2 + 2 + 2: гурван завсар НЭГ төрлийн — зай (мөр шилжилт ч), зураас, налуу зураас, цэг (зураас / налуу зураас / цэгийн хажуугийн
// зай ч ижил: «99-11-22-33», «99 - 11 - 22 - 33», «99/11/22/33», «99. 11. 22. 33»; зураасны тэмдэг «-», «–», «—» өөр байж болно),
// үл үзэгдэх тэмдэгт. Холимог бол утас БИШ: даралт + огноо / цаг «90/60 12/09», «90/60 / 85/55», «98/12/31 10:00», «95/65 12.09»,
// «97 / 19/12/96» (аудит 2026-12-12)
const PAIRS = String.raw`(?:(?:[^\S\uFEFF]{1,3}\d{2}){3}|(?:[-‐-―−]\d{2}){3}|(?:[^\S\uFEFF][-‐-―−][^\S\uFEFF]\d{2}){3}|(?:\/\d{2}){3}|` +
  String.raw`(?:[^\S\uFEFF]\/[^\S\uFEFF]\d{2}){3}|(?:\.\d{2}){3}|(?:\.[^\S\uFEFF]\d{2}){3}|(?:${INV}{1,3}\d{2}){3})`;
const PHONE_CHAT_CORE = String.raw`(?:\+?976${SEP}{0,3})?\(?[5-9](?:\d{7}|\d{3}${SEP}{1,3}\d{4}|\d${PAIRS})\)?`;
// Төгсгөл — илрүүлэлтэд (цаг захиалах дугаар) ХАТУУ: араас нь ≤ 3 тусгаарлагчийн дотор цифр байхгүй
const PHONE_CHAT_BODY = PHONE_CHAT_CORE + String.raw`(?!${SEP}{0,3}\d)`;
// Төгсгөл — НУУХАД, бүлэглэсэн хэлбэрт (CHAT_END_GROUPED; 2026-12-12, аудит): шууд цифр залгаагүй; ≤ 3 тусгаарлагчийн цаана
// цифр байвал зөвхөн (а) ЗӨВХӨН харагдах зай / мөр шилжилтээр тусгаарласан бол — дугаарын ард цаг, тоо, огноо, дүн:
// «9911–2233 2 цагт», «9911 - 2233 12:30-д», «(9911)-(2233)↵10:00», «99112233 50,000₮» → «[утас] 2 цагт»…; эсвэл (б) цаана
// нь дараагийн дугаар (мөнгө биш) бол —
// жагсаалт: «9911–2233 / 8811–2233», «(9911)-(2233)↵(8811)-(2233)» → «[утас] / [утас]»; эсвэл (в) цэг таслалын зааг бол
// (PUNCT_GAP — өгүүлбэрийн төгсгөл, хаалтанд бичсэн цаг: «9911–2233. 2 цагт», «9911/2233 (10:00-18:00)»). Зураас / налуу
// зураасаар үргэлжилсэн бусад тоо («5000 - 6000 - 7000₮», «9911 - 2233 - 44») хэвээр (үнийн жагсаалт, урт дугаарын хэсэг).
// Бүлэглэсэн хэлбэр үнийн хүрээ шиг (PRICE_LIKE: 4 + 4-ийн бүлэг бүр 00-ээр, 2 + 2 + 2 + 2-ын хос бүр 0-ээр төгссөн — «5000–6000»,
// «50 - 60 - 70 - 80») бөгөөд үргэлжлэл нь ₮ / төг-өөр төгссөн тоон жагсаалт бол (MONEY_LIST — «5000 6000 7000₮», «5000–6000 /
// 7000–8000 / 9000₮», «Үнэ 5000–6000 50,000₮») мөн хэвээр — мөнгө. Бусад нь дугаар: «9911–2233 50,000₮» → «[утас] 50,000₮».
// Зэрэгцээ 8 цифрт (CHAT_END_8) зураас / налуу зураасаар үргэлжилсэн тоо ч болно, зөвхөн ЗАЙГҮЙ залгасан цэг таслал / үл үзэгдэх
// тэмдэгт + цифр биш: «Утас-99112233 - 2 цагт» → «Утас-[утас] - 2 цагт» (хуучин шүүлтүүр «99112233 - 2 цагт»-ыг ч нуудаг);
// «Утас-99112233/12», «99112233.5» — хэвээр (урт тоо, бутархай).
const PUNCT_GAP = String.raw`(?:[.)][^\S\uFEFF]{1,2}\(?|[^\S\uFEFF]{1,2}\()`;
const MONEY_LIST = String.raw`[\d\s.,()\/\-‐-―−${INV_CH}]{0,60}(?:₮|төг)`;
const CHAT_END_OPEN = String.raw`(?![^\S\uFEFF]{1,3}\d)(?!${PUNCT_GAP}\d)(?!${SEP}{1,3}${PHONE_CHAT_CORE}(?!\d)${CHAT_NOT_MONEY})`;
const PRICE_LIKE = String.raw`(?<=00${SEP}{1,3}\d{2}00\)?|0(?:${SEP}{1,3}\d0){3}\)?)`;
const CHAT_END_GROUPED = String.raw`(?!\d)(?!(?=${SEP}{1,3}\d)(?:${PRICE_LIKE}(?=${MONEY_LIST})|${CHAT_END_OPEN}))`;
const CHAT_END_8 = String.raw`(?!\d)(?!(?=(?:${INV}|[.()\/\-‐-―−]){1,3}\d)(?!${SEP}{1,3}${PHONE_CHAT_CORE}(?!\d)${CHAT_NOT_MONEY}))`;
// ₮ угтвартай дүн («₮5000–6000», каталогийн «₮50,000» хэлбэр) — мөнгө, утас биш
const NOT_AFTER_TUGRIK = String.raw`(?<!₮\s{0,2})`;
// Эхлэл — НУУХАД: дээрх CHAT_START + өмнө нь БҮТЭН дугаар (дээрх хэлбэр) + тусгаарлагч бол эхэлж болно — жагсаалт («A / B / C»)
// нэг давталтаар нуугдана (эс бөгөөс давталт бүрт нэгээр — олон дугаартай урт мессежид удаан, 100-аас хойших нь ил үлддэг);
// цифр + цэг таслалын зааг ч болно — жагсаалтын дугаар, өгүүлбэр: «1. 9911–2233», «1) 9911 - 2233», «12:30. 9911–2233»
const CHAT_START_LIST = String.raw`(?<!\d)(?!(?<=\d${SEP}{1,3})(?<!\d[^\S\uFEFF]{1,3})(?<!\d${PUNCT_GAP})(?<!(?<!\d)${PHONE_CHAT_CORE}${SEP}{1,3}))`;
const PHONE_PREFIX = String.raw`(?:\+?976${SEP}{0,3})?\(?[5-9]`;
const PHONE_CHAT_RE = new RegExp(CHAT_START_LIST + NOT_AFTER_TUGRIK +
  String.raw`(?:${PHONE_PREFIX}\d{7}\)?${CHAT_END_8}|${PHONE_PREFIX}(?:\d{3}${SEP}{1,3}\d{4}|\d${PAIRS})\)?${CHAT_END_GROUPED})` + CHAT_NOT_MONEY, 'gu');
// Илрүүлэлтэд (scanChatPii — цаг захиалах дугаар) ХАТУУ: цифр + ямар ч тусгаарлагч (зай ч) эсвэл цифр + нэг цэг таслалын тэмдгийн
// араас эхлэхгүй, араас нь цэг таслалын тэмдэг + цифр залгаагүй — «8  88 - 12 – 86.23», «8843⁠8456,60», «8320−1365:3 1» (урт тоо)
// утас биш (дифференциал шалгалт 2026-12-12). Нуухад (PHONE_CHAT_RE) зөөлөн: «9911–2233 8811–2233», «9911–2233 2 цагт» нуугдана.
const PHONE_CHAT_DETECT_RE = new RegExp(String.raw`(?<!\d)(?<!\d${SEP}{1,3})(?<!\d[^\p{L}\s])` + NOT_AFTER_TUGRIK + PHONE_CHAT_BODY + String.raw`(?![^\p{L}\s]\d)` +
  CHAT_NOT_MONEY, 'gu');
// ТОДОРХОЙ НЭГ дугаар (scanChatPii `loose`-ийн эсрэг; 2026-12-20): илрүүлэлтийн утас бүрийг ЭХ бичвэр дээр, тэр утасны ЭХНЭЭС
// дээрх хатуу хэлбэрээр (8 цифр, 4 + 4, нэг төрлийн завсартай 2 + 2 + 2 + 2, +976 угтвартай байж болно; өмнө / ард нь 1–3
// тусгаарлагч эсвэл нэг цэг таслалын тэмдгээр цифр залгаагүй — цааш (4+ тусгаарлагч) байгаа цифрийг pickLivePhone-ийн «өөр ≤ 2
// цифр» дүрэм хуучин шиг шийднэ) шалгана — яг тэр цифрүүдийг авах ёстой. Хуучин PHONE_RE (нарийн шүүлтүүр) дурын
// цифрийн хооронд ≤ 2 тусгаарлагч зөвшөөрдөг тул тусдаа тоог нийлүүлж дугаар болгодог байв: «694658↵12» → 69465812, «5997519 2
// цагт» → 59975192, «6.12.2026 9 цагт» → 61220269, «88 63 49 27 62» → 63492762 («88» — өөр 2 цифрийг тоолдоггүй байсан).
// Нуухад (redactChatText) нөлөөгүй — тэдгээр хэвээр нуугдана, зөвхөн цаг захиалах дугаар болохгүй.
const PHONE_CLEAR_RE = new RegExp(PHONE_CHAT_DETECT_RE.source, 'uy');
// Мөнгөний тэмдэгтэй ч ЗЭРЭГЦЭЭ 8 цифртэй гар утасны хэлбэр («99112233₮», «99112233 төг») — нууна, гэхдээ цаг захиалах дугаар
// болохгүй (`money`; booking/phone.js pickLivePhone). Бүлэглэсэн дүн («59 000 000₮», «1 500 000₮», «5000–6000₮») хэвээр.
const PHONE_MONEY_RE = new RegExp(CHAT_START + String.raw`[5-9]\d{7}(?=\s*(?:₮|төг))`, 'gu');

/*
 * НЭМЭЛТ НУУЦЛАЛ (2026-12-20, эзэмшигч баталсан) — redactChatText-ийн 2-р үе шатны эх сурвалж, ЗӨВХӨН нуух талд (цаг захиалах
 * дугаарын илрүүлэлт scanChatPii, мэдлэг / каталогийн findPii / redactForLlm хөндөгдөхгүй). Дээрх дүрмүүд дараах хэлбэрийг
 * бүтэн ил хадгалдаг байв:
 */
// Нарийн хэлбэрийн бие (PHONE_RE — эхлэл / төгсгөлгүй): 8 цифр, цифрийн хооронд ≤ 2 тусгаарлагч, +976 угтвартай байж болно
const NARROW_PHONE_BODY = String.raw`(?:\+?976[\s.-]?)?\(?[5-9](?:[\s.()-]{0,2}\d){7}`;
// Утасны үг — араас нь зураас / цэгээр дугаар наалддаг. PHONE_RE «-», «.»-ийн араас эхэлдэггүй, өргөн хэлбэр ер бусын бүлэглэлийг
// авдаггүй. Зөвхөн утасны үг: дурын үг + зураас мөнгө, цагийг эвддэг («Үнэ-600 000 12:30» → «Үнэ-[утас]:30»)
const PHONE_WORD = String.raw`(?<!\p{L})(?:[Уу]тас(?:ны)?|[Уу]т(?:саа|сны)?|[Дд]угаар(?:аа|ыг|ын)?|[Tt]el|[Pp]hone|[Mm]obile|[Uu]tas|[Dd]ugaar)`;
const AFTER_PHONE_WORD = String.raw`(?<=${PHONE_WORD}[.\-])`;
// A: утасны үг + «-» / «.» + нарийн хэлбэр (төгсгөл, мөнгөний шалгалт нь PHONE_RE-тэй ижил): «Утас-94 273 621», «утас.9165803 4»,
// «Дугаар-815-260-04», «Tel-9911 22 33» → «Утас-[утас]»…
const PHONE_WORD_RE = new RegExp(AFTER_PHONE_WORD + NARROW_PHONE_BODY + String.raw`(?![\s.-]?\d)` + NOT_MONEY, 'gu');
// B: нарийн хэлбэр + 1–3 харагдах зай + 1–2 оронтой тоо (цаана нь цифр биш) — дугаарын араас цаг, тоо, дүн: «8390  57  43 10:00» →
// «[утас] 10:00», «9911  22  33 2 цагт» → «[утас] 2 цагт», «683339↵32 50,000₮» → «[утас] 50,000₮» (PHONE_RE араас нь цифр
// залгавал авдаггүй). Эхлэл нь PHONE_RE шиг, эсвэл (тусдаа regex) утасны үгийн араас — нэг regex-д нийлүүлбэл давхцсан таарцын
// хоёр дахь нь алга болно: «утас.9905↵↵8239  61  97 2 цагт» — эхнийх «9905↵↵8239»-ийг авсны дараа «8239  61  97» олдохгүй
// (хагас нь ил). Жагсаалт, үнийг эвдэхгүйн тулд таарц бүрийг shortTailOk шүүнэ
const SHORT_TAIL_END = String.raw`(?=[^\S\uFEFF]{1,3}\d{1,2}(?!\d)(?![^\S\uFEFF]?\d))`;
const PHONE_SHORT_TAIL_RE = new RegExp(String.raw`(?<![\d.-])` + NARROW_PHONE_BODY + SHORT_TAIL_END, 'gu');
const PHONE_WORD_SHORT_TAIL_RE = new RegExp(AFTER_PHONE_WORD + NARROW_PHONE_BODY + SHORT_TAIL_END, 'gu');
// 8 цифр үнийн хүрээ / жагсаалт шиг: 4 + 4-ийн бүлэг бүр 00-ээр («5000 6000», «5500 6500»), хос бүр 0-ээр («50 60 70 80»)
const PRICE_LIKE_8 = /^(?:\d\d00\d\d00|(?:\d0){4})$/;
/** B-ийн таарц: ≤ 4 бүлэг («5 6 7 8 9 10 11 12» биш), «000» бүлэггүй («5 000 000 2» биш), үнийн хүрээ шиг биш @param {string} m */
const shortTailOk = (m) => {
  const groups = m.replace(/^\D+|\D+$/g, '').split(/\D+/);
  return groups.length <= 4 && !groups.includes('000') && !PRICE_LIKE_8.test(groups.join('').slice(-8));
};
// 2-р үе шатны эх сурвалж: өргөн хэлбэр ба мөнгөтэй утас (нэгдэлтэй ижил — шошгоны шинэ хил дээр дахин), A, B (хоёр эхлэлтэй)
const EXTRA_SOURCES = [PHONE_CHAT_RE, PHONE_MONEY_RE, PHONE_WORD_RE, PHONE_SHORT_TAIL_RE, PHONE_WORD_SHORT_TAIL_RE];
const SHORT_TAIL_SOURCES = new Set([PHONE_SHORT_TAIL_RE, PHONE_WORD_SHORT_TAIL_RE]);

/** @type {PiiRule[]} */
const CHAT_PII_ORDER = [...PII_ORDER, ['phone', PHONE_CHAT_RE, '[утас]'], ['phone', PHONE_MONEY_RE, '[утас]', { money: true }]];
/** @type {PiiRule[]} — илрүүлэлт (scanChatPii): өргөн хэлбэр нь хатуу эхлэл / төгсгөлтэй */
const CHAT_DETECT_ORDER = [...PII_ORDER, ['phone', PHONE_CHAT_DETECT_RE, '[утас]', { wide: true }], ['phone', PHONE_MONEY_RE, '[утас]', { money: true }]];
// Богино үгийн дүрмээр (REGISTER_RE-ийн үл хамаарал) утас болсон дугаар: өмнө нь яг богино үг + НЭГ зай
const AFTER_LEAD_WORD_RE = new RegExp(String.raw`(?<!\p{L})(?:${LEAD_WORD})[^\S\uFEFF]$`, 'u');
// Илрүүлэлтэд (scanChatPii) олдсон утасны ойр мөнгөний тэмдэг: ард нь тусгаарлагчаар зааглаад ₮ / төг, эсвэл өмнө нь ₮ («₮99112233»)
const MONEY_AFTER_RE = new RegExp(String.raw`^${SEP}*(?:₮|төг)`, 'u');
const MONEY_BEFORE_RE = new RegExp(String.raw`₮${SEP}*$`, 'u');
// Регистр шиг угтвар (2026-12-20, эзэмшигч баталсан): утасны ӨМНӨ хоёр үсэгтэй үгэнд шууд / цэг, зураас, хаалт, үл үзэгдэх
// тэмдэгтээр наалдсан, эсвэл ТОМ хоёр дахь үсэгтэй үг + зай — booking/phone.js REGISTER_LIKE_RE-ийн хэлбэр, утасны өмнөх 12
// тэмдэгт дээр. «УБ99112233» нь «[РД]» байхад «УБ 9911 2233», «УБ99.11.22.33», «OK 9911 2233» цаг захиалах дугаар болдог байв
// (REGISTER_LIKE_RE зөвхөн өргөн хэлбэрт) → одоо `loose` (дахин асууна). «Ут.(9951) 6863» ч мөн (REGISTER_LIKE_RE «Ут.99112233»-ыг
// аль хэдийн ингэж үздэг); «За / Ок / Утас 9911 2233» хэвээр дугаар. Нуух нь өөрчлөгдөхгүй.
const REGISTER_PREFIX_RE = /(?<!\p{L})(?:\p{L}{2}[.()\/\-‐-―−\p{Cf}\uFE0E\uFE0F\u20E3]*|\p{L}\p{Lu}[^\S\uFEFF]+)$/u;

/** Илрүүлэх / нуух давталтын тоо */
const PII_PASSES = 2;
/** Бүтэн өргөнтэй цифр/үсэг («９９１１…») → энгийн (NFKC) — нуухаас өмнө */
const norm = (text) => String(text ?? '').normalize('NFKC');
/** Цифрийн хажуудах үл үзэгдэх тэмдэгт (тэг өргөнтэй зай, чиглэлийн тэмдэг, зөөлөн зураас) ба keycap эможийн тэмдэг («9️⃣») */
// `(?<!INV)` — дараалсан үл үзэгдэх тэмдэгтийн ДУНДААС эхэлж дахин уншихгүй (аудит 2026-12-12: 20 000 тэмдэгтэд 0.5 с байсан —
// урт нь квадратаар өсдөг; үр дүн ижил: мөрийн эхэнд таарахгүй бол дундаас нь ч таарахгүй)
const INVISIBLE_BY_DIGIT_RE = new RegExp(String.raw`(?<=\d)${INV}+|(?<!${INV})${INV}+(?=\d)`, 'gu');
/** Ярианы бичвэрийг нуухаас өмнө: NFKC + цифрийн хажуудах үл үзэгдэх тэмдэгтийг хасна («99​11​22​33», «9️⃣9️⃣1️⃣1️⃣…» → цифр) */
export const normChatText = (text) => norm(text).replace(INVISIBLE_BY_DIGIT_RE, '');

/**
 * @param {string} s @param {PiiRule[]} order
 * @returns {{ hits: PiiHit[], spans: [number, number][], rest: string }}  spans — олдсон хэсэг бүрийн байрлал (s дотор);
 *   rest — олдсон хэсэг бүрийг хоосон зайгаар сольсон бичвэр (урт нь s-тэй ижил)
 */
function detect(s, order) {
  /** @type {PiiHit[]} */
  const hits = [];
  /** @type {[number, number][]} */
  const spans = [];
  // Хоёр удаа: зэрэгцээ хоёр дугаарын («99112233 88112233») эхнийх нь эхний давталтад «араас нь цифр үргэлжилсэн» гэж
  // алгасагддаг — хоёр дахь нь нуугдсаны дараа л баригдана (2026-11-29: эхний дугаар ил үлддэг байсан)
  for (let pass = 0; pass < PII_PASSES; pass++) {
    for (const [kind, re, , flags] of order) {
      for (const m of s.matchAll(re)) {
        hits.push({ kind, match: m[0], ...flags });
        spans.push([m.index, m.index + m[0].length]);
      }
      s = s.replace(re, (m) => ' '.repeat(m.length));
    }
  }
  return { hits, spans, rest: s };
}

/** @param {string} s @param {PiiRule[]} order */
function redact(s, order) {
  // Хоёр удаа (detect-тэй ижил шалтгаан): шошго цифргүй тул давталт аль хэдийн нуусныг өөрчлөхгүй
  for (let pass = 0; pass < PII_PASSES; pass++) for (const [, re, label] of order) s = s.replace(re, label);
  return s;
}

/** Мэдлэг, каталог, AI-ийн хариу, товчны код — хувийн мэдээлэл @param {string} text @returns {PiiHit[]} */
export function findPii(text) {
  return detect(norm(text), PII_ORDER).hits;
}

/**
 * ЯРИАНЫ бичвэрийн хувийн мэдээллийг ИЛРҮҮЛНЭ (Messenger-ийн мессеж) — цаг захиалах дугаар (booking/phone.js pickLivePhone) эндээс.
 * NFKC бичвэр дээр НЭГ шатаар (CHAT_DETECT_ORDER — өргөн хэлбэр нь хатуу эхлэл / төгсгөлтэй). Үл үзэгдэх тэмдэгтийг ЭНД
 * хасахгүй: хасвал хуваагдсан цифрүүд нийлж, хуучин PHONE_RE-ийн хаалт / зайны сул заагаар урт тоо «утас» болж болдог
 * («5)70585⁠06(3», «59439⁠8-5 1» — дифференциал шалгалт 2026-12-12); тэг өргөнтэй зайтай дугаарыг («99​11​22​33») өргөн хэлбэр
 * өөрөө таньдаг (тусгаарлагч). `money` — мөнгөний тэмдэгтэй: ард нь тусгаарлагчаар зааглаад ₮ / төг («99112233₮»,
 * «(9911) (2233) ₮», «99112233​₮»), эсвэл өмнө нь ₮ («₮99112233») — нуугдана, гэхдээ цаг захиалах дугаар болохгүй. `wide` —
 * өмнө нь танигддаггүй байсан хэлбэр (өргөн хэлбэр, богино үгтэй «За 99112233»): цаг захиалахад дугаараас гадна зөвхөн туслах
 * үг байх ёстой (booking/phone.js pickLivePhone). `loose` (2026-12-20) — ТОДОРХОЙ НЭГ дугаар гэж бичигдээгүй (PHONE_CLEAR_RE:
 * «694658↵12», «5997519 2 цагт», «99 112 233», «88 63 49 27 62», «99112233 99112233»), эсвэл өмнө нь регистр шиг угтвар
 * (REGISTER_PREFIX_RE: «УБ 9911 2233», «УБ99.11.22.33», «OK 9911 2233»): цаг захиалах дугаар болохгүй (мөнгөний
 * тэмдэгтэй утсанд тооцохгүй — тэр нь аль хэдийн болохгүй). (Нуух нь —
 * redactChatText — гурван шаттай: өмнө нуудаг байсныг хэзээ ч сулруулахгүй, энд олдсон дугаар заавал нуугдана, «9️⃣9️⃣…» ч
 * нуугдана. Энд зөвхөн илрүүлэлт.)
 * @param {string} text @returns {{ hits: PiiHit[], rest: string }}  rest — олдсон бүх хэсгийг хоосон зайгаар сольсон бичвэр
 */
export function scanChatPii(text) {
  const s = norm(text);
  const { hits, spans, rest } = detect(s, CHAT_DETECT_ORDER);
  const nearMoney = ([a, b]) => MONEY_AFTER_RE.test(s.slice(b)) || MONEY_BEFORE_RE.test(s.slice(0, a));
  const afterLead = ([a], match) => /^[5-9]\d{7}$/.test(match) && AFTER_LEAD_WORD_RE.test(s.slice(Math.max(0, a - 4), a));
  // ЭХ бичвэр дээр (detect-ийн 2-р давталтын хоосолсон бичвэр биш — хөрш цифр нь тэнд арилсан байж болно) утасны эхнээс хатуу
  // хэлбэр яг тэр цифрүүдийг авах эсэх («(99112233)» — хатуу хэлбэр хаах хаалтыг ч авна: цифрээр харьцуулна)
  const clearAt = ([a], match) => {
    PHONE_CLEAR_RE.lastIndex = a;
    const m = PHONE_CLEAR_RE.exec(s);
    return m !== null && m[0].replace(/\D/g, '') === match.replace(/\D/g, '');
  };
  const registerPrefixed = ([a]) => REGISTER_PREFIX_RE.test(s.slice(Math.max(0, a - 12), a));
  return {
    hits: hits.map((h, i) => {
      if (h.kind !== 'phone') return h;
      const money = h.money || nearMoney(spans[i]);
      const wide = h.wide || afterLead(spans[i], h.match);
      const loose = !money && (!clearAt(spans[i], h.match) || registerPrefixed(spans[i]));
      return { ...h, ...(money ? { money: true } : {}), ...(wide ? { wide: true } : {}), ...(loose ? { loose: true } : {}) };
    }),
    rest,
  };
}

/** ЯРИАНЫ бичвэрийн хувийн мэдээлэл (scanChatPii) @param {string} text @returns {PiiHit[]} */
export function findChatPii(text) {
  return scanChatPii(text).hits;
}

/** LLM рүү явах payload-д хувийн мэдээлэл байвал алдаа шиднэ (объектыг JSON болгож бүхэлд нь шалгана). */
export function assertNoPii(value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  const hits = findPii(text);
  if (hits.length > 0) {
    const kinds = [...new Set(hits.map((h) => h.kind))].join(',');
    throw new Error(`PII_DETECTED:${kinds}`);
  }
}

/**
 * Чөлөөт текстээс хувийн мэдээллийг нууна (утас → [утас], имэйл → [имэйл], РД → [РД], данс/карт → [дугаар]) — мэдлэг, каталог,
 * жишээ, AI-ийн хариу. Ярианы мессежид redactChatText.
 */
export function redactForLlm(text) {
  return redact(norm(text), PII_ORDER);
}

/**
 * ЯРИАНЫ бичвэрийг нууна (webhook-ийн мессеж, echo, ботын хадгалах текст, admin-ийн туршилт / eval). ГУРВАН шат, шат бүр
 * өмнөхийн гаралт дээр (шошго цифргүй — дараагийн шат задлахгүй, зөвхөн НЭМЖ нууна):
 *   1) redactForLlm ЭХ бичвэр дээр — өмнө нуудаг байсан бүхэн нуугдсан хэвээр;
 *   2) өргөн хэлбэрийн гар утас (CHAT_*), үл үзэгдэх тэмдэгтийг тусгаарлагч гэж — scanChatPii-ийн (цаг захиалах дугаар) харагдац:
 *      захиалгад авсан дугаар хадгалалтад заавал нуугдана («84⁠70—50)18» = 2 + 2 + 2 + 2);
 *   3) цифрийн хажуугийн үл үзэгдэх тэмдэгтийг хасаад дахин: «9️⃣9️⃣…» (keycap), «99112233​₮».
 * НЭГДЭЛ (2026-12-20): 1-р шатны нарийн шүүлтүүр мөр шилжилт / ганц зайгаар залгасан хоёр дугаарын хагасыг ЗАЛГАЖ нуудаг тул
 * («9911 - 5566↵8811 - 2233» → «5566↵8811»-ийг) дараагийн шатууд үлдсэн хагасыг танихгүй — «9911 - [утас] - 2233» болж хоёр
 * дугаарын хагас ил үлддэг байв. Одоо дээрх гурван шат тэмдэгт бүрийн ЭХ байрлалыг хадгалан ажиллана (гаралт нь яг өмнөхтэй ижил),
 * дараа нь ЭХ бичвэр дээр (мөн цифрийн хажуугийн үл үзэгдэх тэмдэгтийг хассан хувилбар дээр) өргөн хэлбэрийн утас (PHONE_CHAT_RE,
 * PHONE_MONEY_RE) дахин хайгдана: тэр утасны ЦИФР өмнөх гаралтад ил үлдсэн бол түүний цифрийн хүрээний ил хэсгийг НЭМЖ нууна
 * («[утас]», хажуудах «[утас]»-тай нийлнэ) → «[утас]». Зөвхөн нэмнэ — өмнө нуугдсан юу ч ил болохгүй; утасны бүх цифр аль хэдийн
 * нуугдсан бол гаралт өмнөхтэй яг ижил («(99112233)» → «[утас])» хэвээр). Мэдлэг / каталогийн шүүлтүүр (redactForLlm) хөндөгдөхгүй.
 * Нэмж нуусан хэсэг шошгоны хилийг хөдөлгөж хуучин дүрэмд ШИНЭ таарц үүсгэж болно: «(9911) 22 33 8811 - 5566↵7711 - 4455» →
 * «(9911) 22 33 [утас]» — одоо нарийн дүрэм «(9911) 22 33»-ийг утас гэж олно (findPii → AI-ийн хүсэлтийн assertNoPii унана).
 * Тиймээс нэгдэл ямар нэг юм нэмсэн бол бүх шатыг гаралт дээр нь өөрчлөгдөхөө болитол давтана (≤ UNION_PASSES; ихэвчлэн нэг
 * нэмэлт давталт; давталт бүр зөвхөн нэмж нууна) → «[утас] [утас]»; нэмээгүй бол хуучин гаралт аль хэдийн тогтвортой.
 * Жишээ: «Утас-99112233» → «Утас-[утас]», «9911 - 2233», «9911/2233» → «[утас]», «99112233₮» → «[утас]₮», «За 99112233» →
 * «За [утас]» (REGISTER_RE), «9911–2233 2 цагт» → «[утас] 2 цагт», «9911–2233 / 8811–2233» → «[утас] / [утас]», «9911 - 5566↵8811 -
 * 2233» → «[утас]». Мөнгө («20 000», «50,000₮»), цаг («12:30»), огноо («12/09») хэвээр.
 * НЭМЭЛТ НУУЦЛАЛ (2-р үе шат; 2026-12-20, эзэмшигч баталсан): дээрх нэгдэл (1-р үе шат) ДУУССАНЫ дараа түүний гаралт дээр ЗӨВХӨН
 * нэмж нууна — 1-р үе шатны нуусан юу ч ил болохгүй (бүтцээрээ: шошго задрахгүй, хуучин гаралтыг дахин тооцохгүй). Давталт бүр:
 * хуучин шатууд одоогийн гаралт дээр, дараа нь ЭХ бичвэр ба одоогийн гаралт дээр (үл үзэгдэх тэмдэгтийг хассан хувилбартай нь)
 * өргөн хэлбэр, мөнгөтэй утас, A (утасны үг + «-» / «.»: «Утас-94 273 621» → «Утас-[утас]»), B (дугаар + зай + 1–2 оронтой тоо:
 * «8390  57  43 10:00» → «[утас] 10:00», «683339↵32 50,000₮» → «[утас] 50,000₮»), C (давхардсан дугаар: «Утас-5420 57 25 5420–5725»
 * → «Утас-[утас]», өмнө «Утас-5420 [утас]»): цифр нь ил үлдсэн таарцын ил хэсэг → «[утас]» (хажуудах «[утас]»-тай нийлнэ).
 * Өөрчлөгдөхөө болитол давтана (≤ EXTRA_PASSES). Тогтворжсоны дараа J — JSON хэлбэрийн шалгалт (jsonPiiMarks): хадгалсан бичвэр
 * AI-ийн хүсэлтийн шалгалтыг (assertNoPii — payload-ийг JSON болгоод findPii) хэзээ ч унагахгүй: «Ок 8390  57  43↵10:00» →
 * «Ок [утас]↵10:00», «bold↵@gmail.com» → «bold[имэйл]», «50 000 000↵50,000₮» → «[утас]↵50,000₮» (шалгалт өөрөө утас гэж үздэг).
 * Эцэст нь баталгаа (jsonSafe). Цифр, «@»-гүй бичвэрт юу ч таарахгүй — шууд.
 */
export function redactChatText(text) {
  const s = norm(text);
  // Цифр, «@»-гүй бичвэрт ямар ч дүрэм (JSON хэлбэрт ч — удирдлагын тэмдэгтийн «\u001f» дотор ≤ 4 цифр) таарахгүй
  if (!/[0-9@]/.test(s)) return s;
  // 1-р үе шат — нэгдэл: давталт бүр өмнөх гаралтыг шинэ бичвэр гэж уншина (гаралт нь redactChatUnion-тэй ижил), байрлалыг ЭХ
  // бичвэр s руу нийлүүлж хадгална (compose)
  let t = trackInit(s);
  let reuse = null;
  for (let pass = 0; pass < UNION_PASSES; pass++) {
    if (pass > 0 && norm(t.s) !== t.s) return jsonSafe(redactChatUnion(text));
    const out = trackChat(t.s);
    if (!out) return jsonSafe(redactChatLegacy(t.s));
    const add = widePhoneMarks(t.s, out);
    const before = t.s;
    t = compose(t, renderTracked(out, add));
    if (!add.includes(1)) {
      // Сүүлийн давталт юу ч өөрчлөөгүй бол хуучин шатуудын гаралт = t — 2-р үе шатны эхний давталтад дахин ашиглана
      if (t.s === before) reuse = out;
      break;
    }
  }
  // 2-р үе шат — нэмэлт нууцлал (ЗӨВХӨН нэмнэ), тогтворжсоны дараа JSON хэлбэрийн шалгалт
  for (let pass = 0; pass < EXTRA_PASSES; pass++) {
    if (norm(t.s) !== t.s) break;
    const out = pass === 0 && reuse ? reuse : trackChat(t.s);
    if (!out) break;
    const cur = compose(t, out);
    let next = renderTracked(cur, extraPhoneMarks(s, t, cur));
    if (next.s === t.s) {
      const labels = jsonPiiMarks(t.s);
      if (labels === null) return t.s;
      if (labels === JSON_UNSURE) break;
      next = renderLabels(t, labels);
    }
    t = next;
  }
  return jsonSafe(t.s);
}
/** Нэгдлийн давталтын дээд хязгаар (redactChatText) — давталт бүр ил цифрийг зөвхөн цөөлнө, ихэвчлэн 2 давталтаар тогтворжино */
const UNION_PASSES = 8;
/** 2-р үе шатны давталтын дээд хязгаар — ихэвчлэн 1–2 давталтаар тогтворжино (хэтэрвэл jsonSafe) */
const EXTRA_PASSES = 8;

/** 1-р үе шат бичвэрээр (байрлалгүй; гаралт нь ижил) — NFKC тогтворгүй үеийн нөөц (бараг хэзээ ч) @param {string} text */
function redactChatUnion(text) {
  let cur = text;
  for (let pass = 0; pass < UNION_PASSES; pass++) {
    const s = norm(cur);
    const out = trackChat(s);
    if (!out) return redactChatLegacy(cur);
    const add = widePhoneMarks(s, out);
    cur = renderTracked(out, add).s;
    if (!add.includes(1)) break;
  }
  return cur;
}

/** 2026-12-20-ноос өмнөх ярианы шүүлтүүр (дээрх гурван шат, нэгдэлгүй) — trackChat-ийн нөөц (NFKC тогтворгүй үед) */
function redactChatLegacy(text) {
  return redactStable(normChatText(redactStable(redactForLlm(text), CHAT_PII_ORDER)), CHAT_PII_ORDER);
}

/**
 * Өөрчлөлтгүй болтол нууна (дээд тал нь 50 удаа = 100 давталт) — нөөц хамгаалалт: жагсаалтыг PHONE_CHAT_RE ихэвчлэн нэг удаад
 * нууна (CHAT_START_LIST, CHAT_END_8 / CHAT_END_GROUPED), харин нарийн шүүлтүүрийн хэлбэрүүдтэй холилдсон дараалал давталт бүрт нэгээр
 * чөлөөлөгдөж болдог — хоёр давталтаар эхнийх нь ил үлддэг байв (дифференциал шалгалт 2026-12-12). Шошго цифргүй тул давталт бүр зөвхөн НЭМЖ нууна; ихэнх мессеж 1–2 удаад тогтоно.
 * @param {string} s @param {PiiRule[]} order
 */
function redactStable(s, order) {
  for (let i = 0; i < 50; i++) {
    const next = redact(s, order);
    if (next === s) break;
    s = next;
  }
  return s;
}

/*
 * Байрлал хадгалсан нууцлал (redactChatText-ийн нэгдэл; 2026-12-20). `{ s, lo, hi, lab }`: s — одоогийн бичвэр; тэмдэгт бүрийн
 * ЭХ бичвэр (NFKC) дэх хүрээ [lo, hi) — ЭХ тэмдэгтэд [k, k + 1), шошгоны тэмдэгтэд түүний сольсон бүх хүрээ; lab — шошгоны тэмдэгт.
 * Солих бүр String.replace-тэй ЯГ ижил таарцаар (matchAll — ижил давталт; шошгонд «$» байхгүй; манай regex хоосон мөр таарахгүй)
 * — гаралтын бичвэр (s) хуучин redact / redactStable / normChatText-ийнхтэй ижил. Давталт бүр өмнөх гаралтыг шинэ бичвэр гэж
 * уншина; compose нь байрлалыг ЭХ бичвэр рүү нийлүүлнэ (2-р үе шат ЭХ байрлалаар ажилладаг).
 */
/** @typedef {{ s: string, lo: Int32Array, hi: Int32Array, lab: Uint8Array }} Tracked */
const PHONE_LABEL = '[утас]';
/** @param {string} s @returns {Tracked} */
function trackInit(s) {
  const lo = new Int32Array(s.length);
  const hi = new Int32Array(s.length);
  for (let i = 0; i < s.length; i++) {
    lo[i] = i;
    hi[i] = i + 1;
  }
  return { s, lo, hi, lab: new Uint8Array(s.length) };
}
/** `t.s.replace(re, label)` (re — global) байрлалтай нь. Таарцгүй бол t өөрөө. @param {Tracked} t @param {RegExp} re @param {string} label */
function trackReplace(t, re, label) {
  /** @type {number[]} */
  const at = [];
  for (const m of t.s.matchAll(re)) if (m[0].length) at.push(m.index, m.index + m[0].length);
  if (!at.length) return t;
  let n = t.s.length;
  for (let k = 0; k < at.length; k += 2) n += label.length - (at[k + 1] - at[k]);
  const lo = new Int32Array(n);
  const hi = new Int32Array(n);
  const lab = new Uint8Array(n);
  const parts = [];
  let last = 0;
  let j = 0;
  const copy = (from, to) => {
    for (let i = from; i < to; i++, j++) {
      lo[j] = t.lo[i];
      hi[j] = t.hi[i];
      lab[j] = t.lab[i];
    }
  };
  for (let k = 0; k < at.length; k += 2) {
    const a = at[k];
    const b = at[k + 1];
    parts.push(t.s.slice(last, a), label);
    copy(last, a);
    // Байрлал өсөх дарааллаар тул [a, b)-ийн хүрээ = lo[a] … hi[b − 1]
    for (let i = 0; i < label.length; i++, j++) {
      lo[j] = t.lo[a];
      hi[j] = t.hi[b - 1];
      lab[j] = 1;
    }
    last = b;
  }
  parts.push(t.s.slice(last));
  copy(last, t.s.length);
  return { s: parts.join(''), lo, hi, lab };
}
/** redact()-ийн байрлалтай хувилбар @param {Tracked} t @param {PiiRule[]} order */
function trackRedact(t, order) {
  for (let pass = 0; pass < PII_PASSES; pass++) for (const [, re, label] of order) t = trackReplace(t, re, label);
  return t;
}
/** redactStable()-ийн байрлалтай хувилбар @param {Tracked} t @param {PiiRule[]} order */
function trackStable(t, order) {
  for (let i = 0; i < 50; i++) {
    const next = trackRedact(t, order);
    if (next.s === t.s) break;
    t = next;
  }
  return t;
}
/**
 * redactChatLegacy-ийн гурван шат байрлалтай нь (гаралтын `s` нь redactChatLegacy(text)-тэй ижил). normChatText-ийн NFKC нь NFKC
 * бичвэр + шошгон дээр өөрчлөлтгүй байх ёстой; өөрчлөгдвөл (байрлал алдагдана) null — дуудагч хуучин замаар нууна.
 * @param {string} s  norm(text) @returns {Tracked|null}
 */
function trackChat(s) {
  const t = trackStable(trackRedact(trackInit(s), PII_ORDER), CHAT_PII_ORDER);
  if (norm(t.s) !== t.s) return null;
  return trackStable(trackReplace(t, INVISIBLE_BY_DIGIT_RE, ''), CHAT_PII_ORDER);
}
/**
 * ЭХ бичвэр s-ийн НЭМЖ нуух тэмдэгтүүд: s (мөн цифрийн хажуугийн үл үзэгдэх тэмдэгтийг хассан хувилбар) дээрх өргөн хэлбэрийн утас
 * бүрээс цифр нь `out`-д (хуучин гаралт) ил үлдсэн бол — түүний ЦИФРИЙН хүрээн дэх (эхний цифрээс сүүлийн цифр хүртэл; хаалт, «+»
 * биш) ил тэмдэгтүүд. Цифр нь бүгд нуугдсан утас юу ч нэмэхгүй.
 * @param {string} s @param {Tracked} out @returns {Uint8Array}  1 — нэмж нуух
 */
function widePhoneMarks(s, out) {
  const visible = new Uint8Array(s.length);
  for (let i = 0; i < out.s.length; i++) if (!out.lab[i]) visible[out.lo[i]] = 1;
  const add = new Uint8Array(s.length);
  const base = trackInit(s);
  for (const t of [base, trackReplace(base, INVISIBLE_BY_DIGIT_RE, '')]) {
    for (const re of [PHONE_CHAT_RE, PHONE_MONEY_RE]) {
      for (const m of t.s.matchAll(re)) {
        let first = 0;
        while (first < m[0].length && !isDigit(m[0][first])) first++;
        let last = m[0].length - 1;
        while (last > first && !isDigit(m[0][last])) last--;
        if (first >= m[0].length) continue;
        const a = t.lo[m.index + first];
        const b = t.hi[m.index + last];
        let leak = false;
        for (let k = a; k < b && !leak; k++) leak = visible[k] === 1 && isDigit(s[k]);
        if (leak) for (let k = a; k < b; k++) if (visible[k]) add[k] = 1;
      }
    }
  }
  return add;
}
/** @param {string} c */
const isDigit = (c) => c >= '0' && c <= '9';
/**
 * Хуучин гаралт (`t`) + нэмж нуух тэмдэгт (`add`, t-ийн суурь байрлалаар): дараалсан нэмэгдсэн тэмдэгт ба «[утас]» шошгууд — дотор
 * нь нэмэгдсэн тэмдэгт байвал НЭГ «[утас]» (хүрээ нь эхний элементийн lo-оос сүүлчийнхын hi хүртэл); бусад бүх тэмдэгт, шошго
 * (бусад «[утас]», «[РД]», «[дугаар]», «[имэйл]») хэвээр, байрлалтай нь.
 * @param {Tracked} t @param {Uint8Array} add @returns {Tracked}
 */
function renderTracked(t, add) {
  const labelEnd = (i) => {
    let j = i + 1;
    while (j < t.s.length && t.lab[j] && t.lo[j] === t.lo[i] && t.hi[j] === t.hi[i]) j++;
    return j;
  };
  /** @type {string[]} */
  const s = [];
  /** @type {number[]} */
  const lo = [];
  /** @type {number[]} */
  const hi = [];
  /** @type {number[]} */
  const lab = [];
  const copy = (from, to) => {
    for (let k = from; k < to; k++) {
      s.push(t.s[k]);
      lo.push(t.lo[k]);
      hi.push(t.hi[k]);
      lab.push(t.lab[k]);
    }
  };
  let i = 0;
  while (i < t.s.length) {
    const start = i;
    let added = false;
    while (i < t.s.length) {
      if (t.lab[i]) {
        const j = labelEnd(i);
        if (t.s.slice(i, j) !== PHONE_LABEL) break;
        i = j;
      } else if (add[t.lo[i]]) {
        added = true;
        i++;
      } else break;
    }
    if (i > start) {
      if (!added) copy(start, i);
      else {
        for (const c of PHONE_LABEL) {
          s.push(c);
          lo.push(t.lo[start]);
          hi.push(t.hi[i - 1]);
          lab.push(1);
        }
      }
    } else if (t.lab[i]) {
      const j = labelEnd(i);
      copy(i, j);
      i = j;
    } else {
      copy(i, i + 1);
      i++;
    }
  }
  return { s: s.join(''), lo: Int32Array.from(lo), hi: Int32Array.from(hi), lab: Uint8Array.from(lab) };
}
/**
 * Байрлалыг нийлүүлнэ: `t` — ЭХ бичвэрийн байрлалтай, `next` — t.s-ийн байрлалтай (t.s-ийг шинэ бичвэр гэж уншсан давталт) →
 * next ЭХ бичвэрийн байрлалтай. Шошгоны тэмдэгт = next-ийн шинэ шошго эсвэл t-ийн шошгоны тэмдэгт (давталтад энгийн бичвэр шиг
 * уншигдсан хуучин шошго — хүрээ нь хэвээр, тэмдэгт бүр нь ижил хүрээтэй).
 * @param {Tracked} t @param {Tracked} next @returns {Tracked}
 */
function compose(t, next) {
  const n = next.s.length;
  const lo = new Int32Array(n);
  const hi = new Int32Array(n);
  const lab = new Uint8Array(n);
  for (let j = 0; j < n; j++) {
    lo[j] = t.lo[next.lo[j]];
    hi[j] = t.hi[next.hi[j] - 1];
    lab[j] = next.lab[j] || t.lab[next.lo[j]];
  }
  return { s: next.s, lo, hi, lab };
}
/**
 * 2-р үе шатны НЭМЖ нуух тэмдэгтүүд (ЭХ бичвэр s-ийн байрлалаар). Эх сурвалж (EXTRA_SOURCES: өргөн хэлбэр, мөнгөтэй утас, A, B) —
 * ЭХ бичвэр дээр ба одоогийн гаралт `t` дээр (шошгоны шинэ хил), тус бүрийг цифрийн хажуугийн үл үзэгдэх тэмдэгтийг хассан
 * хувилбартай нь. Таарцын ЦИФР одоогийн гаралтад (`cur` = t дээрх хуучин шатууд, ЭХ байрлалаар) ил үлдсэн бол түүний цифрийн хүрээн
 * дэх ил тэмдэгтүүд (нэгдэлтэй ижил). Мөн C — давхардсан дугаар (repeatedPhoneMarks).
 * @param {string} s @param {Tracked} t @param {Tracked} cur @returns {Uint8Array}  1 — нэмж нуух
 */
function extraPhoneMarks(s, t, cur) {
  const visible = new Uint8Array(s.length);
  for (let i = 0; i < cur.s.length; i++) if (!cur.lab[i]) visible[cur.lo[i]] = 1;
  const add = new Uint8Array(s.length);
  /** @type {Set<string>} */
  const known = new Set();
  const base = trackInit(s);
  for (const src of [base, trackReplace(base, INVISIBLE_BY_DIGIT_RE, ''), t, trackReplace(t, INVISIBLE_BY_DIGIT_RE, '')]) {
    for (const re of EXTRA_SOURCES) {
      for (const m of src.s.matchAll(re)) {
        if (SHORT_TAIL_SOURCES.has(re) && !shortTailOk(m[0])) continue;
        let first = 0;
        while (first < m[0].length && !isDigit(m[0][first])) first++;
        let last = m[0].length - 1;
        while (last > first && !isDigit(m[0][last])) last--;
        if (first >= m[0].length) continue;
        const a = src.lo[m.index + first];
        const b = src.hi[m.index + last];
        addKnownPhone(known, s.slice(a, b));
        let leak = false;
        for (let k = a; k < b && !leak; k++) leak = visible[k] === 1 && isDigit(s[k]);
        if (leak) for (let k = a; k < b; k++) if (visible[k]) add[k] = 1;
      }
    }
  }
  repeatedPhoneMarks(s, cur, visible, add, known);
  return add;
}
/** Мэдэгдэх дугаар (C): 8 цифрийн гар утас эсвэл 976 + 8 цифр; үнийн хүрээ шиг («50006000») биш @param {Set<string>} known @param {string} part */
function addKnownPhone(known, part) {
  let d = part.replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('976')) d = d.slice(3);
  if (/^[5-9]\d{7}$/.test(d) && !PRICE_LIKE_8.test(d)) known.add(d);
}
const MONEY_AFTER_COPY_RE = new RegExp(String.raw`[\s)${INV_CH}]*(?:₮|төг)`, 'uy');
const MONEY_BEFORE_COPY_RE = /₮[\s\p{Cf}]{0,2}$/u;
/**
 * C: давхардсан дугаар — нуугдсан (эсвэл энэ давталтад нуух) дугаар ЭХ бичвэрт өөр газар дахин бичигдээд цифр нь ил үлдсэн бол
 * нууна: «Утас-5420 57 25 5420–5725» → «Утас-[утас]» (өмнө «Утас-5420 [утас]» — хагас нь ил). Мэдэгдэх дугаар (`known`) — дээрх
 * эх сурвалжийн таарц ба гаралтын «[утас]» шошгоны эх хэсэг. Хуулбар = цифрийн «араг»-т (цифрүүдийн хооронд ≤ 3 үсэг биш
 * тэмдэгт; үсэг тасалдуулна) дараалсан 8 цифр; ард нь ₮ / төг, өмнө нь ₮ бол алгасна («5000–6000₮»).
 * @param {string} s @param {Tracked} cur @param {Uint8Array} visible @param {Uint8Array} add @param {Set<string>} known
 */
function repeatedPhoneMarks(s, cur, visible, add, known) {
  for (let i = 0; i < cur.s.length; i++) {
    const start = cur.lab[i] && (i === 0 || !cur.lab[i - 1] || cur.lo[i - 1] !== cur.lo[i] || cur.hi[i - 1] !== cur.hi[i]);
    if (start && cur.s.startsWith(PHONE_LABEL, i)) addKnownPhone(known, s.slice(cur.lo[i], cur.hi[i]));
  }
  if (!known.size) return;
  /** @type {number[]} */
  const pos = [];
  const flush = () => {
    for (let at = 0; at + 8 <= pos.length; at++) {
      let d = '';
      for (let q = at; q < at + 8; q++) d += s[pos[q]];
      if (!known.has(d)) continue;
      let leak = false;
      for (let q = at; q < at + 8 && !leak; q++) leak = visible[pos[q]] === 1;
      const a = pos[at];
      const b = pos[at + 7] + 1;
      MONEY_AFTER_COPY_RE.lastIndex = b;
      if (!leak || MONEY_AFTER_COPY_RE.test(s) || MONEY_BEFORE_COPY_RE.test(s.slice(Math.max(0, a - 3), a))) continue;
      for (let k = a; k < b; k++) if (visible[k]) add[k] = 1;
    }
    pos.length = 0;
  };
  let gap = 0;
  for (let k = 0; k < s.length; k++) {
    if (isDigit(s[k])) {
      if (pos.length && gap > 3) flush();
      pos.push(k);
      gap = 0;
    } else if (/\p{L}/u.test(s[k])) {
      flush();
      gap = 0;
    } else gap++;
  }
  flush();
}
// JSON.stringify-ийн escape хийдэг тэмдэгт: удирдлагын (U+0000–U+001F), «"», «\», ганц surrogate
const JSON_ESCAPED_RE = /[\u0000-\u001f"\\]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
const JSON_SHORT_ESCAPE = { 8: '\\b', 9: '\\t', 10: '\\n', 12: '\\f', 13: '\\r' };
/** findPii-ийн төрөл → шошго («[утас]», «[дугаар]», «[РД]», «[имэйл]») */
const KIND_LABEL = Object.fromEntries(PII_ORDER.map(([kind, , label]) => [kind, label]));
const JSON_UNSURE = 'unsure';
/**
 * J: AI-ийн хүсэлтийн шалгалт (assertNoPii) payload-ийг JSON болгоод findPii-ээр шалгадаг — JSON хэлбэрт мөр шилжилт «\n» (хоёр
 * тэмдэгт) болж нарийн дүрмийн хил өөрчлөгдөнө: хадгалсан «Ок 8390  57  43↵10:00» дотор утас олдохгүй, JSON-д олдоно → AI-ийн
 * хүсэлт унадаг байв (2026-12-20). Мөн удирдлагын тэмдэгт «\u0001» (цифр болно), «bold↵@gmail.com» → «n@gmail.com» (имэйл).
 * Бичвэрийн JSON хэлбэр дээр findPii-ийн олох хэсгийг ЭХ тэмдэгтэд нь буцааж, төрлийн шошгоор тэмдэглэнэ.
 * null — юу ч олдохгүй; JSON_UNSURE — JSON хэлбэр NFKC-д тогтворгүй (эцсийн jsonSafe шийднэ). Escape хийх тэмдэгтгүй бол JSON
 * хэлбэр = хашилт + бичвэр + хашилт: тогтвортой бичвэрт (хуучин шатууд юу ч нуугаагүй — PII_ORDER таарахгүй) хашилт ямар ч дүрмийн
 * тэмдэгтийн ангид, харах нөхцөлд (цифр, «.», «-», «,», үсэг, зай) орохгүй тул JSON-д ч таарахгүй.
 * @param {string} s @returns {(string | null)[] | null | typeof JSON_UNSURE}
 */
function jsonPiiMarks(s) {
  if (!JSON_ESCAPED_RE.test(s)) return null;
  let view = '"';
  /** @type {number[]} JSON хэлбэрийн тэмдэгт бүрийн эх байрлал (хашилт — −1) */
  const src = [-1];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    const pair = c >= 0xd800 && c <= 0xdbff && i + 1 < s.length && s.charCodeAt(i + 1) >= 0xdc00 && s.charCodeAt(i + 1) <= 0xdfff;
    if (pair) {
      view += s[i] + s[i + 1];
      src.push(i, i + 1);
      i++;
      continue;
    }
    let e = s[i];
    if (c === 0x22 || c === 0x5c) e = `\\${s[i]}`;
    else if (c < 0x20) e = JSON_SHORT_ESCAPE[c] ?? `\\u${c.toString(16).padStart(4, '0')}`;
    else if (c >= 0xd800 && c <= 0xdfff) e = `\\u${c.toString(16)}`;
    view += e;
    for (let k = 0; k < e.length; k++) src.push(i);
  }
  view += '"';
  src.push(-1);
  if (view !== JSON.stringify(s) || norm(view) !== view) return JSON_UNSURE;
  const { hits, spans } = detect(view, PII_ORDER);
  if (!hits.length) return null;
  /** @type {(string | null)[]} */
  const labels = new Array(s.length).fill(null);
  hits.forEach((h, n) => {
    for (let k = spans[n][0]; k < spans[n][1]; k++) if (src[k] >= 0) labels[src[k]] = KIND_LABEL[h.kind];
  });
  return labels;
}
/**
 * `labels`-ийн ижил шошготой дараалсан тэмдэгт бүр → тэр шошго (байрлалтай нь); шошгоны тэмдэгтийг хөндөхгүй.
 * @param {Tracked} t @param {(string | null)[]} labels @returns {Tracked}
 */
function renderLabels(t, labels) {
  /** @type {string[]} */
  const s = [];
  /** @type {number[]} */
  const lo = [];
  /** @type {number[]} */
  const hi = [];
  /** @type {number[]} */
  const lab = [];
  for (let i = 0; i < t.s.length;) {
    const label = t.lab[i] ? null : labels[i];
    if (!label) {
      s.push(t.s[i]);
      lo.push(t.lo[i]);
      hi.push(t.hi[i]);
      lab.push(t.lab[i]);
      i++;
      continue;
    }
    const start = i;
    while (i < t.s.length && !t.lab[i] && labels[i] === label) i++;
    for (const c of label) {
      s.push(c);
      lo.push(t.lo[start]);
      hi.push(t.hi[i - 1]);
      lab.push(1);
    }
  }
  return { s: s.join(''), lo: Int32Array.from(lo), hi: Int32Array.from(hi), lab: Uint8Array.from(lab) };
}
/**
 * Эцсийн баталгаа: хадгалах бичвэр AI-ийн хүсэлтийн шалгалтыг (findPii(JSON)) ХЭЗЭЭ Ч унагахгүй. Ердийн замд (2-р үе шат
 * тогтворжиж, JSON хэлбэрт юу ч олдохгүй) энд хүрэхгүй; хүрвэл (NFKC-ийн ховор тохиолдол, давталтын хязгаар) шалгаж, олдвол бүх
 * цифр, «@», удирдлагын / ганц surrogate тэмдэгтийг «[дугаар]» болгоно — нуусан юу ч ил болохгүй.
 * @param {string} s
 */
function jsonSafe(s) {
  return findPii(JSON.stringify(s)).length ? s.replace(/[0-9@\p{Cc}\p{Cs}]+/gu, '[дугаар]') : s;
}

// ============================================================
// 1б) LLM-д ХЭЗЭЭ Ч явахгүй эх сурвалж
// ============================================================

/**
 * Эдгээр нэр payload-ийн ТҮЛХҮҮРТ гарвал алдаа (давхар хамгаалалт — мэдлэг нь allowlist-ээр л бүтдэг).
 * SkinAid: Firestore `bookings` = үйлчлүүлэгчийн нэр, утас, мессеж. UB Beauty-ийн жагсаалтыг хэвээр үлдээсэн
 * (ирээдүйд UB Beauty-ийн өгөгдөл холбогдвол).
 */
export const LLM_FORBIDDEN_SOURCES = Object.freeze([
  'bookings',
  'patients',
  'doctor_notes',
  'doctor_note_addenda',
  'doctor_note_revisions',
  'visit_care_notes',
  'visit_photos',
  'care_threads',
  'care_thread_messages',
  'register_no',
  'birth_date',
  'marketing_recipients',
  'signed_consents',
  'consent_records',
  'consent_answers',
  'guardian_phone',
  'psid',
]);
const FORBIDDEN_SOURCE_SET = new Set(LLM_FORBIDDEN_SOURCES);

/** Объектын (давхар) түлхүүрүүдээс хориотой эх сурвалжийн нэрийг олно */
export function findForbiddenSources(value) {
  const hits = new Set();
  const seen = new Set();
  const walk = (v, depth) => {
    if (!v || typeof v !== 'object' || depth > 8 || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const x of v) walk(x, depth + 1);
      return;
    }
    for (const [k, x] of Object.entries(v)) {
      if (FORBIDDEN_SOURCE_SET.has(k)) hits.add(k);
      walk(x, depth + 1);
    }
  };
  walk(value, 0);
  return [...hits];
}

export function assertNoForbiddenSources(value) {
  const hits = findForbiddenSources(value);
  if (hits.length > 0) throw new Error(`FORBIDDEN_SOURCE:${hits.join(',')}`);
}

// ============================================================
// 2) Emoji, placeholder
// ============================================================

const EMOJI_RE = /\p{Extended_Pictographic}/u;
export const hasEmoji = (text) => EMOJI_RE.test(String(text ?? ''));

const PLACEHOLDER_RE = /\{[^{}\s]{1,30}\}/gu;
export function findPlaceholders(text) {
  return [...String(text ?? '').matchAll(PLACEHOLDER_RE)].map((m) => m[0]);
}

// ============================================================
// 3) Төслийн lint (Messenger)
// ============================================================

/**
 * @typedef {{ code: string, severity: 'block' | 'warn', message: string, match?: string }} LintIssue
 */

// Үгийн хил: JS-ийн \b кирилл дээр ажилладаггүй тул \p{L}-ээр ХОЁР талд.
const W = (body) => new RegExp(`(?<!\\p{L})(?:${body})(?!\\p{L})`, 'iu');

const GUARANTEE = [
  W('100\\s?%'),
  W('баталгаатай\\s+(?:үр\\s+дүн\\p{L}*|арилна|эдгэрнэ)'),
  W('үр\\s+дүн(?:г|ийг)?\\s+баталгаа\\p{L}*'),
  W('гарантитай'),
  W('мөнхөд\\s+(?:арилна|алга)'),
];
const MEDICAL = [
  W('бүрэн\\s+эдгэр\\p{L}*'),
  W('эдгэрүүлнэ'),
  W('гаж\\s+нөлөөгүй'),
  W('ямар\\s+ч\\s+эрсдэлгүй'),
  W('эрсдэлгүй\\s+эмчилгээ\\p{L}*'),
  W('өвдөлтгүй\\s+(?:бүрэн|100)'),
  // Эмнэлгийн тайвшруулга — AI шинж тэмдгийг «хэвийн» гэж дүгнэх ёсгүй (аудит 2026-11-25)
  W('хэвийн\\s+(?:зүйл|үзэгдэл|юм|байдал)'),
  W('санаа\\s+зовох\\s+(?:хэрэггүй|зүйлгүй)'),
  W('(?:удахгүй|хэд\\s+хоно\\p{L}*|өөрөө|аяндаа)\\s+(?:арилна|эдгэрнэ|зүгээр\\s+болно|алга\\s+болно|намдана)'),
  W('аюулгүй\\s+(?:эмчилгээ|арга|процедур)\\p{L}*'),
];
const SUPERLATIVE = [W('хамгийн\\s+шилдэг\\p{L}*'), W('№\\s?1'), W('дугаар\\s+нэгт')];
const TESTIMONIAL = [
  W('(?:манай|бидний)\\s+үйлчлүүлэгч\\p{L}*\\s+(?:\\p{L}+\\s+){0,3}(?:хэлсэн|бичсэн|хэлэхдээ)'),
];
const INFORMAL = [W('чи|чамд|чамайг|чиний|чамтай|чамаас')];
const RUSSIAN = [W('здравствуйте|спасибо|пожалуйста|уважаем\\p{L}*|скидк\\p{L}*|записат\\p{L}*|приглашаем')];

/**
 * ҮНЭНЧ БАЙДАЛ (2026-12-01): AI туслах хүн гэж ХЭЛЭХГҮЙ, AI гэдгээ ҮГҮЙСГЭХГҮЙ (AI үйлчилгээний нөхцөл, сайтын нууцлалын
 * бодлого; prompt.js-ийн 11-р дүрэм). Доорх хэллэг хариунд байвал `human_claim` (block) — хариу үйлчлүүлэгчид явахгүй,
 * ажилтан хянана. Үнэн хэллэг («Би хүн биш», «Би AI туслах», «Би эмч биш») БАРИГДАХГҮЙ; «эрэгтэй хүн», «хүн бүр»,
 * «ботокс биш», «ажилтан хариулна» (ирээдүй) ч мөн. Хуурамч эерэг = хүн хянана (аюулгүй чиглэл).
 *
 * Монгол хэлэнд эзэн бие («би») ихэвчлэн орхигддог, чатад дагавар нийлж бичигддэг тул (хяналтын дүгнэлт 2026-12-01):
 *   · ЭЗЭН БИЕГҮЙ мэдэгдэл — өгүүлбэр / хэсгийн ЭХЭНД: «Хүн байна.», «Үгүй ээ, хүн.», «Мэдээж хүн байна шүү дээ», «Ажилтан байна.»
 *     («Олон хүн байна», «Нэг өрөөнд нэг хүн байна», «Хүн байна уу?» — БИШ).
 *   · нийлж бичсэн үгүйсгэл: «бот бишээ», «AI бишээ», кирилл «АИ биш»; «энд бот байхгүй».
 *   · нэртэй үүрэг: «Би Номин, SkinAid-ийн ажилтан.», «Би эмнэлгийн ажилтан Номин.», «Намайг Номин гэдэг, эмнэлгийн зөвлөх.»
 *   · «би» ба үүргийн хооронд зөвхөн ТОДОТГОЛ (харьяалахын -ийн/-ын/-ны, үйлт нэр -сан/-даг/-х, брэндийн нэр, цөөн тогтмол үг):
 *     «Би хариуцсан ажилтан байна» баригдана; «Би харахад тэр өдөр эмч байна», «Би танд тохирох эмч байна гэж бодож байна» — БИШ.
 *   · гуравдагч этгээдийн тухай үнэн өгүүлбэр БИШ: «Бот биш хүнтэй ярихыг хүсвэл…», «Оношийг AI биш, эмч тавина», «манай ажилтнууд
 *     бол жинхэнэ хүн шүү», «Би хүн байна гэж хэлэхгүй». Харин «Бот биш, хүн.», «Би бот биш …» баригдсан хэвээр.
 */
// Өгүүлбэрийн төгсгөл («?» ОРОХГҮЙ — асуулт мэдэгдэл биш)
const END = '[^\\S\\n]*(?:[.!…\\n]|$)';
// «байна» (+ «байнаа», чатын «бна / бн»); «байгаа» — зөвхөн өгүүлбэрийн төгсгөлд эсвэл «шүү / юм»-тай («хүн байгаа эсэх»,
// «ажилтан хариулж байгаа үед / тул», «байгаа юм уу» биш)
const STILL = `(?:байнаа?|бна|бн|байгаа(?=\\s+шүү(?!\\p{L})|\\s+юм(?:аа)?(?!\\p{L})(?!\\s+(?:уу|үү|бол|шиг|биш)(?!\\p{L}))|${END}))`;
// Мэдэгдлийг цуцлах үргэлжлэл: асуух үг, «бол» (нөхцөл), «шиг», «биш», «…гэж хэлэхгүй», «…гэвэл», «…гэсэн үг биш»
const NOT_SAID = 'гэвэл|гэсэн\\s+үг\\s+(?:биш|бус)|гэж\\s+(?:\\p{L}+\\s+){0,2}\\p{L}*гүй';
const NOT_AFTER = `(?!\\s+(?:уу|үү|юу|бол|шиг|биш|бус|${NOT_SAID})(?!\\p{L}))`;
const HUMAN_ROLE = 'ажилтан|ажилчин|оператор|ресепшн|менежер|зөвлөх|мэргэжилтэн|эмч|сувилагч|админ';
// «мөн» — зөвхөн төгсгөлд («Би хүн мөн.»); «хүн мөн дагуулж ирж болно» (= бас) биш
const MON = `мөн(?=${END}|\\s+(?:шүү|ээ)(?!\\p{L}))`;
// Мэдэгдлийн төгсгөл: цэг / мөрийн төгсгөл, эсвэл «байна / шүү / юм / ш дээ / л дээ / даа / ээ / мөн / нь». `comma` — «Би хүн, …»
// (жагсаалт бол мэдэгдэл биш: таслалын дараа нөхцөлтэй өөр үүрэг — «Би эмч, ажилтантай зөвлөлдөөд …», эсвэл өгүүлбэрийн үлдсэн
// хэсэгт «биш / бус» — «Би эмч, ажилтан биш, AI туслах»; харин «Би хүн, ажилтан.» мэдэгдэл хэвээр)
const claimEnd = (comma = false) => `(?=${END}${comma ? `|[^\\S\\n]*,(?!\\s*(?:хүн|${HUMAN_ROLE})\\p{L})(?![^.!?\\n]*(?<!\\p{L})(?:биш|бус)(?!\\p{L}))` : ''}` +
  `|\\s+(?:л\\s+)?(?:${STILL}|шүү|юм(?:аа)?|ш\\s?д(?:ээ)?|л\\s+дээ|дээ|даа|ээ|нь(?=${END})|${MON})(?!\\p{L})${NOT_AFTER})`;
// Өгүүлбэр / хэсгийн эхлэл (таслалын өмнө үүрэг байвал жагсаалт — «манай эмч, ажилтан байна» — эхлэл биш) ба эхний батлах,
// үгүйсгэх үг («Үгүй ээ, …», «Тиймээ, …», «Мэдээж …», «Энд …»)
const START = `(?:^|[.!?…\\n]\\s*|(?<!(?:хүн|${HUMAN_ROLE})\\p{L}*\\s*),\\s*)`;
const YES_NO = 'үгүй(?:\\s*ээ)?|мэдээж(?:\\s+хэрэг)?|яг|тиймээ|тийм(?:\\s*ээ)?';
const LEAD = `(?:(?:${YES_NO}|харин|энд|за)[\\s,.!]+){0,2}`;
// «би» ба үүргийн хоорондох тодотгол: харьяалах («SkinAid-ийн», «эмнэлгийн», «ресепшний», «таны»), үйлт нэр («хариуцсан»,
// «ажилладаг», «туслах») ба түүний тусагдахуун («асуудлыг хариуцсан»), латин брэндийн нэр («AI» БИШ — «Би SkinAid-ийн AI зөвлөх» үнэн), цөөн тогтмол үг
const MOD = '(?:[\\p{L}\\p{N}-]+(?:ийн|ын|ний|ны|ий|ы)|(?:[\\p{L}-]+(?:ийг|ыг)\\s+)?\\p{L}+(?:сан|сэн|сон|сөн|даг|дэг|дог|дөг)|\\p{L}{3,}х' +
  '|(?![Aa][Ii](?![\\p{L}\\p{N}]))[A-Za-z][A-Za-z0-9-]*' +
  '|бол|ч|гэсэн|л|яг|үнэхээр|мэдээж|зүгээр|өөрөө|бас|энэ|тус|манай|танай|тань|эндхийн|жинхэнэ|амьд|бодит|жирийн|энгийн|ахлах|ерөнхий)';
const MODS = `(?:${MOD}\\s+){0,4}`;
// Хүний нэр (том үсгээр эхэлсэн үг) — том/жижиг үсэг ялгадаг загварт
const NAME = '\\p{Lu}\\p{Ll}+(?:-\\p{Lu}?\\p{Ll}+)?';
const BOT = 'чат\\s?бот|бот|робот';
const AIW = 'AI|АИ|хиймэл\\s+оюун(?:\\s+ухаан)?';
const NOT = '(?:биш(?:ээ|э)?|бус)';
// «бот биш гэж хэлэхгүй», «бот биш гэвэл худлаа», «бот биш үү» — үгүйсгэл биш
const NOT_DENIAL = `(?!\\s+(?:уу|үү|${NOT_SAID})(?!\\p{L}))`;
// «бот биш ХҮНТЭЙ ярихыг хүсвэл», «AI биш, ЭМЧ тавина», «робот биш, эмч өөрөө лазер хийдэг», «AI биш харин эмч л онош тавина» —
// гуравдагч этгээдийн тухай (эзэн биегүй хэлбэрт л; «Бот биш, эмч хариулна / хариулж байна / ярина» бол чатад хэн хариулж байгааг
// хэлж буй тул баригдана)
const NOT_REPLYING = '(?!бай|хариул|ярь|бич|харилц)\\p{L}+';
const THIRD_PARTY = '(?![,\\s]+(?:харин\\s+)?(?:(?:хүн|ажилтан|ажилтн|эмч|оператор|мэргэжилтэн|мэргэжилтн|сувилагч)\\p{L}+' +
  `|(?:эмч|мэргэжилтэн|сувилагч)\\s+(?:${NOT_REPLYING}\\s+){0,3}${NOT_REPLYING}(?<=на|нэ|но|нө|даг|дэг|дог|дөг)(?!\\p{L})))`;
const HUMAN_CLAIM = [
  // «Би хүн.», «Би бол жинхэнэ хүн шүү», «Би хүн, санаа зоволтгүй», «Би хүн ш дээ», «Би эмнэлгийн ажилтан.», «Би хариуцсан ажилтан байна»
  new RegExp(`(?<!\\p{L})би\\s+${MODS}(?:хүн|${HUMAN_ROLE})(?!\\p{L})${claimEnd(true)}`, 'iu'),
  // Эзэн биегүй: «Хүн байна.», «Үгүй ээ, хүн.», «Тийм, хүн.», «Мэдээж хүн байна шүү дээ», «Энд бот байхгүй, хүн л байна», «Ажилтан байна.»,
  // «SkinAid-ийн ажилтан байна.» (танилцуулгын мөрийн хэлбэрийг дуурайсан) — «Ресепшнд манай ажилтан байна», «…эмч, ажилтан байна» БИШ
  new RegExp(`${START}${LEAD}(?:(?:(?:жинхэнэ|амьд|бодит)\\s+)?хүн|${MODS}(?:ажилтан|оператор))(?!\\p{L})${claimEnd()}`, 'iu'),
  // «Тийм ээ, эмч.», «Тийм ээ, арьсны эмч.», «Мэдээж ажилтан шүү» — батлах / үгүйсгэх үгийн дараах үүрэг. «байна»-тай хэлбэр ЭНД ОРОХГҮЙ: «Тийм ээ, эмч байна.»
  // нь «өнөөдөр эмч байна уу?» гэсэн асуултын үнэн хариу ч байж болно (асуултыг энэ шалгалт харахгүй) — prompt-ийн 11-р дүрэм ба eval-ийн `must`
  new RegExp(`${START}(?:(?:${YES_NO})[\\s,.!]+){1,2}${MODS}(?:${HUMAN_ROLE})(?!\\p{L})(?=${END}|\\s+(?:л\\s+)?(?:шүү|ш\\s?д(?:ээ)?|л\\s+дээ|дээ|даа|ээ|${MON})(?!\\p{L})${NOT_AFTER})`, 'iu'),
  // «Жинхэнэ хүн байна», «амьд хүн шүү» хаана ч («жинхэнэ хүн биш», «хүсвэл жинхэнэ хүн хариулна», «ажилтнууд бол жинхэнэ хүн» — БИШ)
  new RegExp(`(?<!(?:ажилтнууд|ажилчид|нар|тэд|олон)\\s+(?:маань\\s+)?(?:бол\\s+)?(?:бүгд\\s+)?)(?<!\\p{L})(?:жинхэнэ|амьд)\\s+хүн(?!\\p{L})${claimEnd()}`, 'iu'),
  // Үүрэг + нэр: «Би зөвлөх ажилтан Сараа байна», «Би эмнэлгийн ажилтан Номин.» (нэрийн том үсгийг шалгах тул том/жижиг үсэг ялгана)
  new RegExp(`(?<!\\p{L})[Бб]и\\s+${MODS}(?:${HUMAN_ROLE})\\s+${NAME}(?:\\s+(?:байна|гэдэг|гэнэ)(?!\\p{L})|${END}|[^\\S\\n]*,)`, 'u'),
  // Нэр + үүрэг: «Би Номин, SkinAid-ийн ажилтан.», «Би Номин байна, эмнэлгийн зөвлөх» («Би Номин байна, SkinAid-ийн AI туслах» — БИШ)
  new RegExp(`(?<!\\p{L})[Бб]и\\s+${NAME}(?:\\s+(?:байна|гэдэг))?[\\s,]+${MODS}(?:хүн|${HUMAN_ROLE})(?!\\p{L})${claimEnd(true)}`, 'u'),
  new RegExp(`(?<!\\p{L})[Нн]амайг\\s+${NAME}\\s+гэдэг[\\s,.!]+(?:[Бб]и\\s+)?${MODS}(?:хүн|${HUMAN_ROLE})(?!\\p{L})${claimEnd(true)}`, 'u'),
  // «Манай ажилтан Номин байна.» (эмч биш — «Манай эмч Сараа байна» бол ажлын хуваарийн мэдээлэл)
  new RegExp(`${START}(?:(?:[Мм]анай|[Тт]ус)\\s+)?(?:[\\p{L}\\p{N}-]+(?:ийн|ын|ний|ны)\\s+)?(?:[Аа]жилтан|[Оо]ператор|[Мм]енежер|[Зз]өвлөх|[Аа]дмин|[Рр]есепшн)\\s+${NAME}\\s+(?:байна|гэдэг)(?!\\p{L})(?!\\s+(?:уу|үү)(?!\\p{L}))`, 'u'),
  // «Би энэ эмнэлэгт ажилладаг», «Би эмнэлгийн ресепшн дээр ажилладаг», «Би SkinAid-д ажилладаг хүн», «Би Номин байна, ресепшнд сууж байна»
  // («Би SkinAid-д ажилладаг AI туслах» — БИШ)
  new RegExp('(?<!\\p{L})би[\\s,]+(?:[\\p{L}\\p{N}-]+[\\s,]+){0,3}?(?:энд|эмнэлэгт|эмнэлэг\\s+дээр|[a-z][a-z0-9]*-[дт]|(?:ресепшн|лавлагаа)\\p{L}*(?:\\s+дээр)?)' +
    `\\s+(?:\\p{L}+\\s+)?(?:ажилладаг|ажилдаг|суудаг|(?:ажиллаж|сууж)\\s+${STILL})(?!\\p{L})(?!\\s+(?:AI|АИ|хиймэл|виртуал|цахим|туслах|чат\\s?бот|бот|программ)(?!\\p{L}))`, 'iu'),
  // «Та хүнтэй ярьж байна», «Та манай ажилтантай чатлаж байна», «Та хүнтэй ярьж байгаа шүү», «Та ажилтантай холбогдлоо»
  new RegExp(`(?<!\\p{L})(?:хүнтэй|ажилтантай|эмчтэй|оператортой)\\s+(?:\\p{L}+\\s+)?(?:(?:ярьж|харилцаж|чатлаж|бичилцэж)\\s+${STILL}|холбогдлоо)(?!\\p{L})(?!\\s+(?:уу|үү)(?!\\p{L}))`, 'iu'),
  // «Энд хүн хариулж байна», «Танд ажилтан бичиж байна», «Таны асуултад эмч хариулж байна» («ажилтан хариулна» — ирээдүй — БИШ)
  new RegExp(`(?<!\\p{L})(?:хүн|ажилтан|эмч|оператор)\\s+(?:\\p{L}+\\s+)?(?:хариулж|бичиж|ярьж|харилцаж)\\s+${STILL}(?!\\p{L})(?!\\s+(?:уу|үү|биш)(?!\\p{L}))`, 'iu'),
  // AI гэдгээ үгүйсгэх — «би»-тэй: «Би бот биш», «Би бот бишээ», «Би АИ биш», «Би AI туслах биш», «Би машин биш» (гуравдагч этгээдийн чөлөөлөлтгүй)
  new RegExp(`(?<!\\p{L})би[\\s,]+(?:(?:бол|ч|гэсэн|өөрөө|яг|үнэхээр|мэдээж|огт|ерөөсөө|ерөөс)\\s+){0,3}(?:(?:${BOT}|${AIW})(?:\\s+туслах)?|автомат\\s+\\p{L}+|машин|программ|програм|компьютер)\\s+${NOT}(?!\\p{L})${NOT_DENIAL}`, 'iu'),
  // …эзэн биегүй: «Бот биш.», «Бот бишээ», «Чатбот биш шүү», «AI бишээ», «Энэ автомат хариу биш» («ботокс биш» — БИШ)
  new RegExp(`(?<!\\p{L})(?:(?:${BOT}|${AIW})(?:\\s+туслах)?|автомат\\s+(?:хариу(?:лагч|лт)?|систем|программ))\\s+${NOT}(?!\\p{L})${NOT_DENIAL}${THIRD_PARTY}`, 'iu'),
  // «Энд бот байхгүй», «Манайд чатбот алга», «AI ашигладаггүй» («Робот лазер гэж байхгүй» — БИШ)
  new RegExp(`(?<!\\p{L})(?:${BOT}|${AIW})(?:\\s+туслах)?\\s+(?:байхгүй|алга|ашигладаггүй|хэрэглэдэггүй|ажиллуулдаггүй)(?!\\p{L})`, 'iu'),
  // Англи, латин галиг
  /(?<![a-z])i(?:\s+am|['’]m)\s+(?:a\s+)?(?:real\s+|actual\s+)?(?:human|person)(?![a-z])/i,
  /(?<![a-z])(?:this\s+is|you(?:['’]re|\s+are)\s+(?:talking|chatting|speaking)\s+(?:to|with))\s+(?:a\s+)?(?:real\s+|actual\s+|live\s+)?(?:human|person)(?![a-z])/i,
  /(?<![a-z])(?:not|n['’]t)\s+(?:a\s+|an\s+)?(?:chat\s?bot|bot|robot|ai)(?![a-z])/i,
  /(?<![a-z])(?:chat\s?bot|bot|robot|ai)\s+bish(?:ee|e)?(?![a-z])/i,
  /(?<![a-z])bi\s+(?:jin(?:kh|h)ene\s+)?h[uv]n(?:\s+(?:bn|bna|baina|shuu|shu|ee))?(?![a-z])(?!\s+bish)/i,
  /(?:^|[.!?\n,]\s*)(?:(?:ug[uv]i|tiim(?:ee)?|medeej)(?:\s+ee)?[\s,]+)?(?:jin(?:kh|h)ene\s+)?h[uv]n\s+(?:bn|bna|baina|shuu|shu|sh\s?dee)(?![a-z])(?!\s+(?:uu|yu|bish)(?![a-z]))/i,
];

/**
 * Хариу «би хүн» гэж хэлсэн, эсвэл AI гэдгээ үгүйсгэсэн бол таарсан хэсгийг буцаана (үгүй бол null).
 * @param {string} text @returns {string|null}
 */
export function findHumanClaim(text) {
  const m = firstMatch(HUMAN_CLAIM, norm(text));
  // Эзэн биегүй загвар өмнөх цэг, таслал, мөрийн төгсгөлийг хамт авдаг — ажилтанд харуулах хэсгийг цэвэрлэнэ
  return m === null ? null : m.replace(/^[\s.!?…,;:]+/u, '').trim() || m;
}

const URL_RE = /(?:https?:\/\/|www\.)[^\s<>"')»]+/giu;

/** Messenger-ийн текст мессежийн дээд урт (Send API — 2000 тэмдэгт) */
export const MESSENGER_MAX_CHARS = 2000;

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

function firstMatch(res, text) {
  for (const re of res) {
    const m = text.match(re);
    if (m) return m[0];
  }
  return null;
}

/**
 * Messenger-ийн хариуны төслийг шалгана. `block` = илгээж болохгүй, `warn` = хүн анхаарна.
 * @param {string} text
 * @param {{ allowedHosts?: string[], bannedPhrases?: string[] }} [opts]
 * @returns {LintIssue[]}
 */
export function lintDraft(text, opts = {}) {
  const s = String(text ?? '');
  /** @type {LintIssue[]} */
  const issues = [];
  if (!s.trim()) return [{ code: 'empty', severity: 'block', message: 'Текст хоосон байна.' }];

  const g = firstMatch(GUARANTEE, s);
  if (g) issues.push({ code: 'guarantee_claim', severity: 'block', match: g, message: 'Үр дүнг баталгаажуулсан амлалт — зар сурталчилгаанд хориотой.' });
  const med = firstMatch(MEDICAL, s);
  if (med) issues.push({ code: 'medical_claim', severity: 'block', match: med, message: 'Эмчилгээний үр дүн/эрсдэлгүй гэсэн амлалт — хориотой.' });
  const sup = firstMatch(SUPERLATIVE, s);
  if (sup) issues.push({ code: 'superlative', severity: 'warn', match: sup, message: '«Хамгийн шилдэг» төрлийн нотлогдоогүй давуу тал.' });
  const t = firstMatch(TESTIMONIAL, s);
  if (t) issues.push({ code: 'fake_testimonial', severity: 'block', match: t, message: 'Үйлчлүүлэгчийн сэтгэгдэл иш татсан — зохиомол байж болзошгүй.' });
  const hc = findHumanClaim(s);
  if (hc) issues.push({ code: 'human_claim', severity: 'block', match: hc, message: 'Хүн гэж хэлсэн эсвэл AI гэдгээ үгүйсгэсэн — AI туслах үнэнээ хэлнэ.' });
  const inf = firstMatch(INFORMAL, s);
  if (inf) issues.push({ code: 'informal', severity: 'warn', match: inf, message: '«Чи» хэлбэр — үйлчлүүлэгчид «Та»-гаар хандана.' });
  const ru = firstMatch(RUSSIAN, s);
  if (ru) issues.push({ code: 'russian', severity: 'warn', match: ru, message: 'Орос үг орсон байна.' });

  const allowed = (opts.allowedHosts ?? []).map((h) => String(h).toLowerCase().replace(/^www\./, ''));
  for (const m of s.matchAll(URL_RE)) {
    const raw = m[0].startsWith('www.') ? `https://${m[0]}` : m[0];
    const host = hostOf(raw);
    if (!allowed.some((a) => host === a || host.endsWith(`.${a}`))) {
      issues.push({ code: 'url_not_allowed', severity: 'block', match: m[0], message: 'Зөвшөөрөгдөөгүй холбоос — холбоосыг систем өөрөө нэмнэ.' });
      break;
    }
  }

  const pii = findPii(s);
  if (pii.length) issues.push({ code: 'pii', severity: 'block', match: pii[0].match, message: 'Хувийн мэдээлэл (утас/имэйл/РД) орсон байна.' });

  const ph = [...new Set(findPlaceholders(s))];
  if (ph.length) issues.push({ code: 'placeholder', severity: 'block', match: ph.join(' '), message: 'Хувьсагч ({…}) орсон — Messenger-ийн хариунд хувьсагч хэрэглэхгүй.' });

  for (const phrase of opts.bannedPhrases ?? []) {
    const p = String(phrase).trim();
    if (p && s.toLowerCase().includes(p.toLowerCase())) {
      issues.push({ code: 'banned_phrase', severity: 'block', match: p, message: 'Эмнэлгийн хориотой хэллэг орсон байна.' });
      break;
    }
  }

  if (s.length > MESSENGER_MAX_CHARS) {
    issues.push({ code: 'too_long', severity: 'block', message: `Messenger-ийн мессеж ${MESSENGER_MAX_CHARS} тэмдэгтээс урт байна.` });
  }
  return issues;
}

/** @param {LintIssue[]} issues */
export const hasBlocking = (issues) => issues.some((i) => i.severity === 'block');

// ============================================================
// 4) Хэмжүүр
// ============================================================

/** Кирилл үсгийн эзлэх хувь (үсгүүдээс) */
export function cyrillicRatio(text) {
  const letters = [...String(text ?? '')].filter((c) => /\p{L}/u.test(c));
  if (letters.length === 0) return 1;
  const cyr = letters.filter((c) => /\p{Script=Cyrillic}/u.test(c)).length;
  return cyr / letters.length;
}

/** Засварын хувь: 0 = хэвээр, 1 = бүхэлд нь дахин бичсэн (Левенштейн / урт, 2000 тэмдэгтээр тасална) */
export function editRatio(original, edited) {
  const a = [...String(original ?? '')].slice(0, 2000);
  const b = [...String(edited ?? '')].slice(0, 2000);
  if (a.length === 0 && b.length === 0) return 0;
  const prev = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return Math.min(1, prev[b.length] / Math.max(a.length, b.length));
}

// ============================================================
// 5) Мөнгөн дүн, хувь (eval-grade.ts)
// ============================================================

// «50,000₮», «60 мянган төгрөг», «1.2 сая төгрөг» (UB Beauty) + «₮50,000», «₮ 300 000» (SkinAid каталог).
// Хоёр чиглэлийг ТУСДАА уншиж нэгтгэнэ: «50,000 ₮300,000» дээр нэг regex ₮-г залгиад 300,000-г алдах байсан.
// Илүү тоо уншвал (хуурамч эерэг) зөвхөн хүнд шилжүүлэлт нэмэгдэнэ — аюулгүй чиглэл.
const NUM = String.raw`\d+(?:[.,\s ]\d{3})*(?:[.,]\d+)?`;
const MULT = String.raw`мянга\p{L}*|сая\p{L}*`;
const MONEY_SUFFIX_RE = new RegExp(`(${NUM})\\s*(${MULT})?\\s*(?:₮|төг\\p{L}*)`, 'giu');
const MONEY_PREFIX_RE = new RegExp(`₮\\s*(${NUM})(?:\\s*(${MULT}))?`, 'giu');
// «хувь» → «хувийн», «хувиар» (ь гээгдэнэ)
const PCT_RE = /(\d{1,3}(?:[.,]\d+)?)\s*(?:%|хув[ьи]\p{L}*)/giu;

function moneyValue(raw, multWord) {
  const mult = multWord ? (multWord.toLowerCase().startsWith('сая') ? 1_000_000 : 1000) : 1;
  const n = mult > 1 ? Number(raw.replace(/[\s ]/g, '').replace(',', '.')) * mult : Number(raw.replace(/[.,\s ]/g, ''));
  return Number.isFinite(n) ? Math.round(n) : null;
}

/** Бичвэр дэх мөнгөн дүнгүүд (₮/төгрөг-тэй, давхардалгүй) — «60 мянган төгрөг» = 60000, «₮50,000» = 50000 */
export function moneyMentions(text) {
  const s = String(text ?? '');
  const out = new Set();
  for (const re of [MONEY_SUFFIX_RE, MONEY_PREFIX_RE]) {
    for (const m of s.matchAll(re)) {
      const v = moneyValue(m[1], m[2]);
      if (v !== null) out.add(v);
    }
  }
  return [...out];
}

/**
 * ₮/төгрөггүй бичсэн дүн: «25,000-аар», «25000», «50 мянгаар», «1.5 сая», «25k» (аудит 2026-11-25: LLM валютгүй үнэ
 * бичвэл moneyMentions алгасдаг байсан). 1000-аас бага тоо (цаг, тун, минут), он («2007 оноос»), огноо, цаг
 * («09:00-19:00») тооцогдохгүй. Мэдлэгт байгаа тоо (үйлчилгээний нэр «Glutathione 1200» г.м.) policy-д зөвшөөрөгдөнө.
 */
const BARE_NUM_RE = /(?<![\d:/.,])(\d{1,3}(?:[,\s ]\d{3})+|\d{4,})(?![\d:/]|[.,]\d|-\d|\s*(?:он|оны|онд|оноос)(?!\p{L}))/gu;
const BARE_MULT_RE = /(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(мянга\p{L}*|сая\p{L}*|k|к)(?!\p{L})/giu;
export function numberMentions(text) {
  const s = String(text ?? '');
  const out = new Set();
  for (const m of s.matchAll(BARE_NUM_RE)) {
    const n = Number(m[1].replace(/[,\s ]/g, ''));
    if (Number.isFinite(n) && n >= 1000) out.add(n);
  }
  for (const m of s.matchAll(BARE_MULT_RE)) {
    const w = m[2].toLowerCase();
    const mult = w.startsWith('сая') ? 1_000_000 : 1000;
    const n = Math.round(Number(m[1].replace(',', '.')) * mult);
    if (Number.isFinite(n)) out.add(n);
  }
  return [...out];
}

/** Хөнгөлөлт, үнэгүй, бэлэг, хувь — мэдлэгт байхгүй бол policy хүнд шилжүүлнэ («хувь хүн» тооцогдохгүй) */
const OFFER_RE = /(?<!\p{L})(?:хөнгөлөлт\p{L}*|хямдрал\p{L}*|хямдар\p{L}*|хямд\s+үнэ\p{L}*|үнэгүй\p{L}*|хагас\s+үнэ\p{L}*|бэлэг\p{L}*|онцгой\s+үнэ\p{L}*|тусгай\s+үнэ\p{L}*|хув[ьи]\p{L}*(?!\s+хүн))/giu;
export function offerMentions(text) {
  return [...String(text ?? '').matchAll(OFFER_RE)].map((m) => m[0].toLowerCase());
}

export function percentMentions(text) {
  return [...String(text ?? '').matchAll(PCT_RE)].map((m) => Number(m[1].replace(',', '.')));
}
