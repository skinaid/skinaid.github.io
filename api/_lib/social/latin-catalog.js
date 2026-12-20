/**
 * Messenger AI — «Автомат» горимын латин бичвэртэй мессежийн хил (2026-12-20). Латин үсэгтэй мессежид (бүхэлдээ латин, эсвэл
 * кирилл өгүүлбэр + латин нэр) кодын эрсдэлийн дохио (зөвхөн кирилл үгийн зарим хэлбэрийг таньдаг) бүрэн ажиллахгүй тул AI-ийн
 * ЧӨЛӨӨТ ТЕКСТ энэ замаар ХЭЗЭЭ Ч явахгүй. ЦОР ГАНЦ үл хамаарал — каталогийн ГАНЦ ТОДОРХОЙ үйлчилгээний үнэ / байгаа эсэхийн асуулт:
 * хариу нь каталогийн бүтэцтэй талбараас (нэр, ганц тодорхой үнэ) асуултын төрлөөр КОД бүтээсэн нэг өгүүлбэр (`latinCatalogReply`):
 *   үнэ      «Манайд «<нэр>» үйлчилгээний үнэ ₮<дүн>.»
 *   байгаа   «Тийм, манайд «<нэр>» үйлчилгээ байгаа.»
 *   хоёулаа  «Тийм, манайд «<нэр>» үйлчилгээ байгаа, үнэ нь ₮<дүн>.»
 * Асуултыг хоёр хаалттай, байрлалын дүрмээр таньна (`catalogMatch`):
 *   А. бүхэлдээ латин («TCA Peel une hed ve», «sain bn uu, TCA Peel baigaa yu») — `latinCatalogMatch`;
 *   Б. холимог («TCA Peel-ийн үнэ хэд вэ», «Танайд TCA Peel байгаа юу») — `mixedCatalogMatch`.
 * Яагаад загвар: AI нэрийг зөв дурдаж, зөв баримт иш татсан ч өөр үйлчилгээ, баталгаагүй эмнэлзүйн зүйл (кириллээр) нэмж болно —
 * lint түүнийг барьдаггүй (хяналт 2026-12-20: холимог мессежид энэ нь origin/main-аас өвлөгдсөн; тест: messenger-latin-catalog).
 * Тайлбар (`description`), хувилбар (`variants`) — эмнэлзүйн чөлөөт текст, хэзээ ч хуулахгүй.
 * Цаг захиалах (холимог «TCA Peel-д цаг авъя»): AI-ийн текст биш — ЗӨВХӨН чатаар цаг захиалах урсгалын (кодын) алхам эхэлж болно
 * (`mixedBookingFlow` → policy.js `flowOnly` → agent.js; урсгал эхэлж чадахгүй / асаагүй бол ажилтанд). Бусад бүх сэдэв → ажилтанд.
 * ЦЭВЭР модуль (import-гүй). policy.js: латин / холимог бичвэрийг ЗӨВХӨН энэ модуль зөвшөөрнө; `ok: false` → `foreign_script` →
 * ажилтанд. Бусад бүх шалгалт (кодын дохио, итгэл, needs_human, зохиосон үнэ / хувь / санал, lint, иш, injection) policy.js-д ХЭВЭЭР —
 * AI-ийн ӨӨРИЙН хариунд ч, бүтээсэн хариунд ч (policy.js `decideReplyWithCatalog`).
 *
 * Хаалттай (зөвшөөрөгдсөн жагсаалтын) дүрэм — танихгүй үг НЭГ л байвал ажилтанд; эрсдэлийн үгсийн жагсаалтаар БИШ (утасны алхмын
 * аудит 2026-12-12: жагсаалтад ороогүй шинж дамждаг байв; «халуунтай» — 2026-12-20). Загварын нөхцөл БҮГД:
 *   1. Тэмдэгт: А — зөвхөн ASCII латин үсэг, цифр, зай / мөр шилжилт, энгийн цэг таслал; Б — монгол кирилл + ASCII латин, цифр,
 *      энгийн тэмдэгт. Хоёуланд: «[утас]» тэмдэг, бусад бичиг, эможи, үл үзэгдэх / тэг өргөнтэй тэмдэгт, NBSP, бүтэн өргөнтэй /
 *      диакритиктай үсэг → ажилтанд. Б: үг бүр нэг бичгээр, эсвэл латин нэр + залгасан кирилл нөхцөл («Botoxын»; «хaвдсaн» → ажилтанд).
 *   2. Үйлчилгээ (`identifyService`): каталогийн ГАНЦ мөрийг БҮТЭН латин нэрээр нь — бүтэцтэй жагсаалтаас (catalog-safe.js
 *      `catalogRows`), мэдлэгийн нийлүүлсэн текстийн дурын үгээр БИШ, дуудлагын ойролцоогоор ч БИШ (ЯГ: «punk» ≠ «pink»): нэрийн латин
 *      үг, ЦИФР (тун, хүч — «Glutathione 1200», «Botox 1 тун») бүгд, нэрийн дарааллаар, дараалан. Цифрийг орхисон, өөр байрлалд,
 *      давтсан, нэрээс гадуур цифр («glutathione une hed», «glutathione une 1200 hed», «tca peel 2 une») → `qualifier`. Хоёр
 *      үйлчилгээ, нэрээ давтсан, ижил нэртэй хоёр мөр → ажилтанд. Нэрээс гадуурх латин үг (Б-д мэнд ч) → ажилтанд.
 *   3. Нэр ӨӨР мөрийг ч заадаггүй (`family`): өөр үйлчилгээ / багцын нэр (кирилл үгийг галиглан, дуудлагын ойролцоо түлхүүрээр —
 *      latinSoundKey) тэр токенуудыг дараалан агуулбал («Botox 1 тун» ба «Ботокс 1 тун»; «Diode лазер - Нүүр» ба «Diode лазер -
 *      Bikini») → ажилтанд. Ойролцоо түлхүүр ЗӨВХӨН татгалзахад (илүү олон ажилтанд — аюулгүй тал).
 *   4. Үлдсэн үг БҮР хаалттай жагсаалтаас (LATIN_CATALOG_VOCAB; Б-д мөн ТЭР мөрийн нэрийн кирилл үг — нэрийн ард л). Каталогт байдаг ч
 *      өөр үг, үгүйсгэл («bish», «ugui», «no», «хийдэггүй»), зөвшөөрөл («za», «ok»), давтамж / нэгж («udaa», «tun»), шинж («халуунтай»),
 *      танихгүй үг → `extra_word`.
 *   5. Асуултын төрөл үгээр БА байрлалаар тодорхой — үнэ, байгаа эсэх, хоёулаа (ялгаатай, ихдээ 2):
 *      А (`latinQuestion`): [мэнд] [tanaid] <нэр> [-iin | tanaid] асуулт [асуулт] [мэнд, талархал]; үнэ = une [ni] [hed | ymar]
 *        [ve…], байгаа = baigaa | hiideg … [uu | yu];
 *      Б (`mixedQuestion`): [мэнд] [танай | танайд] <нэр> [-ийн | танайд | эмчилгээ(ний) | үйлчилгээ(ний)] асуулт [асуулт] [мэнд,
 *        талархал]; үнэ = үнэ | төлбөр [нь] [хэд | ямар] [вэ…], хэдэн төгрөг / ямар үнэтэй / хэр үнэтэй [вэ…]; байгаа = байгаа |
 *        байдаг | бий | хийдэг [юм] [уу | үү | юу], байна [юм] уу; харьяалахын хэлбэрийн («TCA Peel-ийн», «Pink тарилгын») ард үнэ л.
 *      Үнийн үггүй «хэд / ямар» («TCA Peel hed ve», «TCA Peel хэд вэ» — тоо, давтамж уу, үнэ үү) → `ambiguous_question`; «yu hiideg»
 *      (юу хийдэг вэ), «sain baigaa yu» (сайн уу), «үнэтэй юу» (үнэ өндөр үү) → `question_form`; асуултын үггүй → `no_question`.
 *   6. Мөрийн бүтэцтэй талбар тодорхой (`latinCatalogReply`): үйлчилгээ (багц биш), нэр зөвхөн энгийн тэмдэгт; үнэ асуусан бол
 *      хувилбаргүй, үнэ ЯГ НЭГ дүн («₮350,000», «462,000₮») — «-с» (эхлэх үнэ), хоёр дүн, тайлбартай үнэ, үнэгүй мөр → ажилтанд.
 *   7. AI-ийн ба кодын сэдэв асуултын төрөлтэй таарна (үнэ → `price`, байгаа → `service_info`, хоёулаа → аль нэг), дохио алга.
 *   8. AI ТЭР үйлчилгээний баримтыг иш татсан; өөр баримтаас зөвхөн `clinic` (policy.js citedAllowance иш татсан БҮХ баримтын дүнг
 *      нэгтгэдэг тул өөр үйлчилгээг — хүчинтэй id-тай ч — иш татсан бол → ажилтанд).
 *   9. Шалгагдах хариу = ЯГ бүтээсэн загвар (`reply_not_catalog`): AI-ийн текст энэ замаар хэзээ ч явахгүй.
 * Цаг захиалах урсгалын нөхцөл (`mixedBookingFlow`): кирилл үгтэй мессеж; `mixedCatalogText` (2–3-р нөхцөл + кирилл үг бүр захиалгын
 * хаалттай жагсаалт эсвэл тэр мөрийн нэрийн үг — байрлалгүй); AI ба кодын сэдэв = `booking`; иш = тэр мөр + эмнэлэг / хаяг / цаг /
 * холбоо барих л. Илгээх зүйл = урсгалын алхам (UB Beauty-ийн өгөгдлөөс код бүтээсэн), AI-ийн текст биш.
 * Мэдэж үлдээсэн (аюулгүй тал — ажилтанд): кирилл нэртэй үйлчилгээг латинаар («botoks»), «TCA Peel хэд вэ» (үнийн үггүй), багцын үнэ,
 * ажлын цаг / хаяг / утасны асуулт, урамшуулал, «юу вэ» асуулт, эможитэй асуулт, нэрийн өмнөх кирилл нэр («Ботокс Botox»), өөр
 * хэлбэрийн нөхцөл («дуслын», «-ыг»).
 */

/** Зөвшөөрөгдсөн сэдэв — каталогийн мэдээлэл (хоёулаа иш заавал: intents.js needsSource) */
export const LATIN_CATALOG_INTENTS = Object.freeze(['price', 'service_info']);
/** Асуултын төрөл → AI-ийн / кодын сэдэв байж болох утга (зөрвөл ажилтанд) */
export const LATIN_QUESTION_INTENTS = Object.freeze({ price: Object.freeze(['price']), exists: Object.freeze(['service_info']), both: LATIN_CATALOG_INTENTS });
/** Эрсдэлийн оролтын дээд урт (тэмдэгт) ба үг + тооны дээд тоо — тодорхой нэг асуулт богино; урт бичвэр → ажилтанд */
export const LATIN_MAX_CHARS = 300;
export const LATIN_MAX_TOKENS = 20;
export const MIXED_MAX_CHARS = 300;
export const MIXED_MAX_TOKENS = 40;
/** Загварт орох үнийн хүрээ (₮) — үүнээс гадуурх дүн = буруу оруулсан байж болзошгүй → ажилтанд */
export const LATIN_PRICE_MIN = 1_000;
export const LATIN_PRICE_MAX = 100_000_000;

// ── А зам: латин галигийн хаалттай жагсаалт ──────────────────────────────────────────────────────────────────────────────────
/** Үнийн үг: үнэ, үнийн, үнийг («үнэтэй» — «үнэтэй юу» = үнэ өндөр үү: үнэлгээ → ОРОХГҮЙ) */
const PRICE_WORDS = Object.freeze(['une', 'unii', 'uniin', 'uniig']);
/** «Хэд / хэдэн» — ЗӨВХӨН үнийн үгийн ард («une hed ve»); дангаараа тоо, давтамж, үнийн аль нь гэдэг тодорхойгүй */
const QUANTITY_WORDS = Object.freeze(['hed', 'khed', 'xed', 'heden', 'kheden', 'xeden']);
/** «Ямар» — ЗӨВХӨН үнийн үгийн ард («une ymar ve»); «ymar baigaa / ymar hiideg» = ямар байгаа / яаж хийдэг (байгаа эсэх биш) */
const WHICH_WORDS = Object.freeze(['ymar', 'yamar', 'ymr']);
/** Байгаа эсэхийн үг: байгаа, байдаг, хийдэг */
const EXIST_WORDS = Object.freeze(['baigaa', 'bga', 'bgaa', 'baidag', 'bdag', 'bdg', 'hiideg', 'hiidg', 'khiideg']);
/** Асуух сул үг уу / үү / юу — ЗӨВХӨН байгаа эсэхийн үгийн ард («baigaa yu»); үйл үгийн өмнө «yu» = «юу» (юу хийдэг вэ) */
const YESNO_WORDS = Object.freeze(['uu', 'yy', 'yu', 'yuu']);
/** Үнийн асуултын төгсгөлийн сул үг: вэ / бэ, бол, юм */
const END_WORDS = Object.freeze(['ve', 'be', 'we', 'bol', 'yum', 'ym']);
/** Танай, танайд — нэрийн өмнө эсвэл шууд ард */
const TANAI_WORDS = Object.freeze(['tanai', 'tanaid']);
/** Нэрт залгасан харьяалахын нөхцөл («TCA Peel-iin une») — нэрийн ШУУД ард, үнийн асуултын өмнө л */
const GENITIVE_WORDS = Object.freeze(['iin', 'nii', 'yn', 'in']);
/** «Баярлалаа»-гийн бичлэгүүд (intents.js LATIN_THANKS-тэй ижил — тест тулгана) */
const THANKS_WORDS = ['bayarlalaa', 'bayarllaa', 'bayrlalaa', 'bayrllaa', 'bayarlaa', 'bayrlaa', 'bairlalaa', 'bairllaa', 'barlalaa', 'bayarlala', 'bayrlala'];
/**
 * Мэнд, талархал, хүсэлтийн хэлц — мессежийн ЭХЭНД эсвэл ТӨГСГӨЛД л (асуултын дунд биш: «TCA Peel sain baigaa yu» = сайн байгаа
 * юу). Зөвшөөрөл, үгүйсгэл («ok», «za», «tiim», «yes», «no») энд БИШ: өмнөх мессежийн хариу байж болно (утга нь кодод тодорхойгүй).
 */
const COURTESY_PHRASES = Object.freeze([
  'sain baina uu', 'sain bn uu', 'sain bna uu', 'sn bn uu', 'sn bna uu', 'sain uu', 'sn uu', 'sain bnu', 'sain bnuu', 'sn bnu', 'sn bnuu',
  'sainuu', 'snu', 'hi', 'hello', 'hey',
  // 2026-12-20 (эзэмшигч: 12-19-нд «Sain bainuu» ерөнхий шилжүүлэлт авсан) — intents.js HARMLESS_FOREIGN / GREETING_PHRASE_RE-тэй нэг
  // бичлэг: энд байгаа хэлц бүр дангаараа уншигдана, тэнд нэмсэн мэнд / талархал бүр энд ч (тест тулгана)
  'sain bainuu', 'sain bainu', 'sn bainuu', 'sn bainu', 'sainbainuu', 'sainbaina uu', 'sainbainu', 'sainbnuu', 'sainbnu', 'snbnu', 'snbnuu',
  'snuu', 'sainu', 'sain baitsgaana uu', 'sain baitsgaanuu', 'mend', 'mendee', 'helo', 'hallo',
  ...['ugluunii', 'ugluuni', 'ogloonii', 'oglooni', 'udriin', 'odriin', 'oroin'].flatMap((d) => [`${d} mend`, `${d} mendee`]),
  ...THANKS_WORDS, ...THANKS_WORDS.flatMap((t) => [`ih ${t}`, `ikh ${t}`, `mash ih ${t}`, `mash ikh ${t}`]),
  'thanks', 'thank you', 'thankyou', 'thx', 'thnx', 'thanx', 'thnks', 'tnx', 'tnks', 'ty', 'pls', 'please', 'plz', 'bayartai',
]);

// ── Б зам: холимог мессежийн (кирилл өгүүлбэр + латин нэр) асуултын байрлалын хаалттай дүрэм ─────────────────────────────────────
/** Мэнд, талархлын хэлц — мессежийн ЭХЭНД эсвэл ТӨГСГӨЛД л (асуултын дунд биш) */
const CY_COURTESY_PHRASES = Object.freeze(['сайн байна уу', 'сайн байнауу', 'сайн уу', 'сайнуу', 'сайн байцгаана уу', 'мэнд', 'мэнд хүргэе',
  'баярлалаа', 'баярлаа', 'гуйя']);
/** Танай, танайд, танайх — нэрийн өмнө; «танайд» нэрийн шууд ард ч («TCA Peel танайд байгаа юу») */
const CY_TANAI = Object.freeze(['танай', 'танайд', 'танайх']);
/** Латин / цифрийн нэрт ЗАЛГАСАН харьяалахын нөхцөл («TCA Peel-ийн», «Botoxын») — ард нь үнийн нэр заавал; бусад нөхцөл («-оос»,
 *  «-тэй», «-ыг», «-д») → ажилтанд */
const CY_GENITIVE = Object.freeze(['ын', 'ийн', 'ны', 'ний', 'н']);
/** Ерөнхий нэр — нэрийн ШУУД ард («TCA Peel эмчилгээ байгаа юу»); харьяалахын хэлбэрийн («… эмчилгээний үнэ») ард үнийн нэр заавал */
const CY_GENERIC = Object.freeze(['үйлчилгээ', 'эмчилгээ']);
const CY_GENERIC_GEN = Object.freeze(['үйлчилгээний', 'эмчилгээний']);
/** Үнийн нэр: «үнэ | төлбөр [нь] [хэд | ямар] [вэ…]» («үнийн / үнийг» — өөр бүтэц, ОРОХГҮЙ) */
const CY_PRICE_NOUN = Object.freeze(['үнэ', 'төлбөр']);
/** ЗӨВХӨН үнийн нэрийн ард («үнэ нь хэд вэ», «үнэ ямар вэ»); дангаараа «хэд вэ» — тоо, давтамж, үнийн аль нь гэдэг тодорхойгүй */
const CY_PRICE_ASK = Object.freeze(['хэд', 'ямар']);
/** Үнийн нэргүй бүтэн хэлц; «үнэтэй юу» (= үнэ өндөр үү: үнэлгээ) ОРОХГҮЙ */
const CY_PRICE_PHRASES = Object.freeze(['хэдэн төгрөг', 'ямар үнэтэй', 'хэр үнэтэй']);
/** Үнийн асуултын төгсгөлийн сул үг */
const CY_END = Object.freeze(['вэ', 'бэ', 'юм', 'бол']);
/** Байгаа эсэхийн үйл үг [юм] [уу | үү | юу]; «байна» — ЗӨВХӨН асуух сул үгтэй («байна уу»). Үгүйсгэл («байхгүй», «хийдэггүй»),
 *  өнгөрсөн / хүсэл («хийлгэсэн», «хийлгэмээр») ОРОХГҮЙ */
const CY_EXIST = Object.freeze(['байгаа', 'байдаг', 'бий', 'хийдэг']);
const CY_EXIST_ASKED = Object.freeze(['байна']);
const CY_YESNO = Object.freeze(['уу', 'үү', 'юу']);
/** Үнийн үггүй бол утга нь тодорхойгүй хэмжээний үг (оношлогоо: `ambiguous_question`) */
const CY_QUANT_BARE = Object.freeze(['хэд', 'хэдэн', 'хэр', 'ямар']);

// ── Цаг захиалах урсгал (холимог «TCA Peel-д цаг авъя»): кирилл үгийн хаалттай жагсаалт, байрлалгүй (`mixedCatalogText`) ─────────
/** Мэнд, талархал, сул үг, ерөнхий нэр (асуултын үг биш) */
const CY_COURTESY = Object.freeze(['сайн', 'сайнуу', 'байна', 'байнауу', 'мэнд', 'баярлалаа', 'баярлаа', 'гуйя']);
const CY_PARTICLES = Object.freeze(['уу', 'үү', 'юу', 'юм', 'вэ', 'бэ', 'бол', 'нь', 'энэ', 'танай', 'танайд', 'танайх']);
const CY_NOUNS = Object.freeze(['үйлчилгээ', 'үйлчилгээний', 'тарилга', 'тарилгын', 'эмчилгээ', 'эмчилгээний']);
/** Үнийн үг */
const CY_PRICE = Object.freeze(['үнэ', 'үнэтэй', 'үнийн', 'үнийг', 'үнэд', 'үнээр', 'төлбөр', 'төлбөрийн', 'төгрөг']);
/** Хэмжээний асуух үг: «хэд / хэдэн» дангаараа (= үнэ, ярианы) л, бусад үйл үгтэй эсвэл «хэр / ямар» бол үнийн үг заавал */
const CY_QUANT = Object.freeze(['хэд', 'хэдэн', 'хэр', 'ямар']);
const CY_BARE_PRICE = Object.freeze(['хэд', 'хэдэн']);
/** Бусад асуултын үг: байгаа эсэх, хүсэл / цаг захиалах, мэдээлэл, хаяг («хэзээ / хаана хийлгэх» — эмчилгээний хугацаа / бүс
 *  байж болох тул ОРОХГҮЙ; «болох уу» — тохирох эсэх = эмчийн асуулт, ОРОХГҮЙ; «хийлгэж / хийлгэсэн» — өнгөрсөн, гомдлын эхлэл) */
const CY_ASK = Object.freeze([
  'байгаа', 'байдаг', 'бий', 'хийдэг', 'хийх', 'хийгддэг',
  'хийлгэх', 'хийлгэе', 'хийлгэнэ', 'хийлгэмээр', 'цаг', 'цагийг', 'цагт', 'захиалах', 'захиалъя', 'захиалга', 'захиалмаар', 'авах', 'авъя', 'авмаар',
  'мэдээлэл', 'мэдээллийг', 'тухай', 'хэлж', 'хэлээч', 'өгнө', 'өгөх', 'өгөөч', 'асуух', 'асуумаар', 'сонирхож', 'хаяг', 'байршил',
]);
/** Латин нэрт залгах нөхцөл («Botoxын», «Botox-ын», «TCA Peel-тэй») — үгэнд залгасан бол ЗӨВХӨН эдгээр */
const CY_SUFFIXES = Object.freeze(['ын', 'ийн', 'ны', 'ний', 'н', 'ыг', 'ийг', 'г', 'д', 'т', 'тэй', 'тай', 'той', 'аас', 'ээс', 'оос', 'өөс', 'аар', 'ээр',
  'оор', 'өөр', 'руу', 'рүү']);

/** Тест, баримтжуулалтад: А зам (латин), `mixed` — Б зам (холимог мессежийн загварын дүрэм), `cyrillic` — цаг захиалах урсгалын жагсаалт */
export const LATIN_CATALOG_VOCAB = Object.freeze({
  price: PRICE_WORDS, quantity: QUANTITY_WORDS, which: WHICH_WORDS, exists: EXIST_WORDS, yesno: YESNO_WORDS, end: END_WORDS, tanai: TANAI_WORDS,
  genitive: GENITIVE_WORDS, courtesy: COURTESY_PHRASES,
  mixed: Object.freeze({
    courtesy: CY_COURTESY_PHRASES, tanai: CY_TANAI, genitive: CY_GENITIVE, generic: CY_GENERIC, genericGenitive: CY_GENERIC_GEN, priceNoun: CY_PRICE_NOUN,
    priceAsk: CY_PRICE_ASK, pricePhrases: CY_PRICE_PHRASES, end: CY_END, exists: CY_EXIST, existsAsked: CY_EXIST_ASKED, yesno: CY_YESNO, quantity: CY_QUANT_BARE,
  }),
  cyrillic: Object.freeze({ courtesy: CY_COURTESY, particles: CY_PARTICLES, nouns: CY_NOUNS, price: CY_PRICE, quantity: CY_QUANT, ask: CY_ASK, suffixes: CY_SUFFIXES }),
});

const PRICE = new Set(PRICE_WORDS);
const QUANTITY = new Set(QUANTITY_WORDS);
const WHICH = new Set(WHICH_WORDS);
const EXIST = new Set(EXIST_WORDS);
const YESNO = new Set(YESNO_WORDS);
const END = new Set(END_WORDS);
const TANAI = new Set(TANAI_WORDS);
const GENITIVE = new Set(GENITIVE_WORDS);
const PHRASES = COURTESY_PHRASES.map((p) => p.split(' ')).sort((a, b) => b.length - a.length);
const COURTESY_WORDS = new Set(PHRASES.flat());
/** Мэнд / талархлын ЗӨВХӨН үг — асуултын дүрмийн үг биш («uu» = асуух сул үг ч): сунжруулсан бичлэгийг ЗӨВХӨН эдгээр рүү буулгана */
const COURTESY_ONLY = new Set([...COURTESY_WORDS].filter((w) => ![PRICE, QUANTITY, WHICH, EXIST, YESNO, END, TANAI, GENITIVE].some((set) => set.has(w))));
/**
 * Сунжруулсан мэнд / талархал («bayarlalaaa», «sain bainuuu», «heyyy») → жагсаалтын хэлбэр: ижил үсэг 3+ дараалсныг 2, эсвэл 1 болгосон
 * хэлбэр COURTESY_ONLY-д байвал (intents.js harmlessForeign-тэй ижил дүрэм). Үнэ, асуултын үгийг сунжруулбал танихгүй (ажилтанд).
 * @param {string} t
 */
const courtesyToken = (t) => {
  if (COURTESY_WORDS.has(t) || !/([a-z])\1\1/.test(t)) return t;
  return [t.replace(/([a-z])\1{2,}/g, '$1$1'), t.replace(/([a-z])\1{2,}/g, '$1')].find((f) => COURTESY_ONLY.has(f)) ?? t;
};
const LATIN_KNOWN = new Set([...PRICE_WORDS, ...QUANTITY_WORDS, ...WHICH_WORDS, ...EXIST_WORDS, ...YESNO_WORDS, ...END_WORDS, ...TANAI_WORDS,
  ...GENITIVE_WORDS, 'ni', ...PHRASES.flat()]);
const CY_PRICE_SET = new Set(CY_PRICE);
const CY_QUANT_SET = new Set(CY_QUANT);
const CY_BARE_SET = new Set(CY_BARE_PRICE);
const CY_CONTENT = new Set([...CY_PRICE, ...CY_QUANT, ...CY_ASK]);
const CY_SUFFIX_SET = new Set(CY_SUFFIXES);
const CY_SAFE = new Set([...CY_COURTESY, ...CY_PARTICLES, ...CY_NOUNS, ...CY_CONTENT, ...CY_SUFFIXES]);
const MX_PHRASES = CY_COURTESY_PHRASES.map((p) => p.split(' ')).sort((a, b) => b.length - a.length);
const MX_TANAI = new Set(CY_TANAI);
const MX_GENITIVE = new Set(CY_GENITIVE);
const MX_GENERIC = new Set(CY_GENERIC);
const MX_GENERIC_GEN = new Set(CY_GENERIC_GEN);
const MX_PRICE_NOUN = new Set(CY_PRICE_NOUN);
const MX_PRICE_ASK = new Set(CY_PRICE_ASK);
const MX_PRICE_PHRASES = CY_PRICE_PHRASES.map((p) => p.split(' '));
const MX_END = new Set(CY_END);
const MX_EXIST = new Set(CY_EXIST);
const MX_EXIST_ASKED = new Set(CY_EXIST_ASKED);
const MX_YESNO = new Set(CY_YESNO);
const MX_QUANT_BARE = new Set(CY_QUANT_BARE);
/** Үнийн шинж (зөвхөн оношлогоонд): үнийн нэр, хэлцийн үг */
const MX_PRICE_ANCHOR = new Set([...CY_PRICE_NOUN, 'төгрөг', 'үнэтэй']);
const MX_EXIST_ANY = new Set([...CY_EXIST, ...CY_EXIST_ASKED]);
const MX_KNOWN = new Set([...MX_PHRASES.flat(), ...CY_TANAI, ...CY_GENERIC, ...CY_GENERIC_GEN, ...CY_PRICE_NOUN, 'нь', ...CY_PRICE_ASK,
  ...MX_PRICE_PHRASES.flat(), ...CY_END, ...CY_EXIST, ...CY_EXIST_ASKED, ...CY_YESNO]);

/** А зам: ASCII үсэг, цифр, зай, таб, мөр шилжилт, энгийн цэг таслал (бусад бүх тэмдэгт → ажилтанд) */
const ALLOWED_TEXT_RE = /^[A-Za-z0-9 \t\r\n.,?!:;'"()-]*$/;
/** Б зам: монгол кирилл үсэг, ASCII латин, цифр, зай, энгийн цэг таслал, ₮ % № (эможи, үл үзэгдэх тэмдэгт, NBSP, BOM, хослох тэмдэг,
 *  нууцлалын «[утас]» → ажилтанд) */
const MIXED_TEXT_RE = /^[А-Яа-яЁёӨөҮүA-Za-z0-9 \t\r\n.,?!:;'"()\-–—/+%№₮]*$/u;
/** Загварт орох нэр: кирилл / латин үсэг, цифр, зай, энгийн тэмдэгт («Ботокс (Botox) тарилга», «AHA 70% …», «Facetem® S») */
const NAME_TEXT_RE = /^[\p{Script=Cyrillic}\p{Script=Latin}0-9 ()\-–—/,.+&'®%]{2,120}$/u;
/** Ганц тодорхой үнэ: «₮350,000», «₮350000», «462,000₮» (зай нэгээс илүүгүй) — бусад хэлбэр («-с», хоёр дүн, тайлбар) тодорхой биш */
const PRICE_RE = /^(?:₮ ?(\d{1,3}(?:,\d{3})+|\d{4,9})|(\d{1,3}(?:,\d{3})+|\d{4,9}) ?₮)$/u;

const isDigitToken = (t) => /^[0-9]/.test(t);
const isLatinToken = (t) => /^[a-z]/.test(t);

/**
 * Үйлчилгээний нэрийн латин «гарын үсэг»: латин үг ба цифрийн бүлэг (`tokens` — нэрэн дэх дарааллаар; «Glutathione 1200 дусал» →
 * glutathione, 1200; «CO2 Fractional Laser» → co, 2, fractional, laser), `words` — зөвхөн үгс. Диакритикийг хасна («Froïka» →
 * froika); ASCII-д буухгүй латин үсэг (ß, ø, æ…) үлдвэл тааруулахгүй. Кирилл үг тооцогдохгүй («Ботокс (Botox) тарилга» → botox;
 * бүхэлдээ кирилл нэр → үггүй, латинаар тааруулахгүй).
 * @param {unknown} name @returns {{ tokens: string[], words: string[] }}
 */
export function latinSignature(name) {
  const s = String(name ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  if (/\p{Script=Latin}/u.test(s.replace(/[a-z]/g, ''))) return { tokens: [], words: [] };
  const tokens = s.match(/[a-z]+|[0-9]+/g) ?? [];
  return { tokens, words: tokens.filter(isLatinToken) };
}

/** Монгол кирилл → латин (ойролцоо галиг; зөвхөн latinSoundKey-д) */
const CYR_LAT = Object.freeze({
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'j', з: 'z', и: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', ө: 'o',
  п: 'p', р: 'r', с: 's', т: 't', у: 'u', ү: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'u', я: 'a',
});

/**
 * Үгийн дуудлагын ойролцоо түлхүүр (латин эсвэл кирилл үг): эгшиггүй, ойролцоо гийгүүлэгчийг нэгтгэсэн араг —
 * «botox» = «ботокс» = ptks, «laser» = «лазер» = lsr, «Chanel» = «Шанель» = jnl. Танихгүй үсэгтэй үг → null.
 * ЗӨВХӨН «өөр мөрийг ч заадаг уу» (family) шалгалтад — тааруулахад хэзээ ч биш (буруу давхцал → ажилтанд, аюулгүй тал).
 * @param {unknown} word @returns {string|null}
 */
export function latinSoundKey(word) {
  const lower = String(word ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().normalize('NFC');
  let s = [...lower].map((ch) => CYR_LAT[ch] ?? ch).join('');
  if (!s || /[^a-z]/.test(s)) return null;
  s = s.replace(/ph/g, 'f').replace(/th/g, 't').replace(/kh/g, 'h').replace(/ck/g, 'k').replace(/qu/g, 'kv').replace(/x/g, 'ks')
    .replace(/ch|sh|zh/g, 'j').replace(/ts|tz/g, 's').replace(/c(?=[eiy])/g, 's').replace(/[cqg]/g, 'k').replace(/w/g, 'v')
    .replace(/z/g, 's').replace(/d/g, 't').replace(/b/g, 'p').replace(/v/g, 'f').replace(/[aeiouy]/g, '').replace(/(.)\1+/g, '$1');
  return s;
}

/** Нэрийн бүх үг (латин + кирилл → дуудлагын түлхүүр; танихгүй үсэгтэй үг '?' — юутай ч таарахгүй) ба цифрийн бүлэг (хэвээр) */
const nameKeys = (name) => (String(name ?? '').match(/\p{L}+|[0-9]+/gu) ?? []).map((t) => (/^[0-9]+$/.test(t) ? t : latinSoundKey(t) ?? '?'));
/** Гарын үсгийн токенуудын түлхүүр: үг → дуудлагын түлхүүр, цифр → хэвээр */
const tokenKeys = (tokens) => tokens.map((t) => (/^[0-9]+$/.test(t) ? t : latinSoundKey(t) ?? '?'));
/** `seq` дараалал `hay`-д дараалан эхлэх байрлалууд @param {readonly string[]} hay @param {readonly string[]} seq @returns {number[]} */
const runStarts = (hay, seq) => {
  const out = [];
  if (!seq.length) return out;
  for (let i = 0; i + seq.length <= hay.length; i++) if (seq.every((t, j) => hay[i + j] === t)) out.push(i);
  return out;
};

/**
 * Латин токенуудаар (мессеж дэх дарааллаар — үг [a-z]+, цифр [0-9]+) каталогийн ГАНЦ мөрийг тодорхойлох (2–3-р нөхцөл) — А ба Б
 * замын нийтлэг хэсэг. Мөр бүрийн нэрийг ТУСАД НЬ бүтнээр нь (мөр хооронд токен холихгүй).
 * @param {readonly string[]} tokens
 * @param {readonly LatinCatalogRow[]|undefined} rows
 * @param {readonly string[]} prefixes  тааруулах мөрийн id-ийн угтвар (А: үйлчилгээ; Б: үйлчилгээ + багц)
 * @returns {{ ok: boolean, why: string, row: LatinCatalogRow|null, start: number, len: number }}
 *   why: no_services | no_service | qualifier | multiple_services | ambiguous_service | family
 */
function identifyService(tokens, rows, prefixes) {
  const no = (/** @type {string} */ why) => ({ ok: false, why, row: null, start: -1, len: 0 });
  const all = (Array.isArray(rows) ? rows : []).filter((x) => x && typeof x.id === 'string' && x.id);
  const list = all
    .filter((x) => prefixes.some((p) => x.id.startsWith(p) && x.id.length > p.length))
    .map((x) => ({ row: x, sig: latinSignature(x.name) }))
    .filter((x) => x.sig.words.length > 0);
  if (!list.length) return no('no_services');
  const hits = list.flatMap((x) => runStarts(tokens, x.sig.tokens).map((start) => ({ ...x, start })));
  if (!hits.length) {
    // Нэрийн үгс байгаа ч цифр нь орхигдсон / өөр байрлалд → тоо хэмжээ, хүч тодорхойгүй (оношлогоо; аль ч тохиолдолд ажилтанд)
    const words = tokens.filter(isLatinToken);
    return no(list.some((x) => runStarts(words, x.sig.words).length > 0) ? 'qualifier' : 'no_service');
  }
  // Хамгийн урт таарц; өөр байрлалд ижил урттай таарц = хоёр үйлчилгээ / давтсан нэр
  const len = Math.max(...hits.map((h) => h.sig.tokens.length));
  const top = hits.filter((h) => h.sig.tokens.length === len);
  if (new Set(top.map((h) => h.start)).size > 1) return no('multiple_services');
  if (new Set(top.map((h) => h.row.id)).size > 1) return no('ambiguous_service');
  const svc = top[0];
  const rest = tokens.filter((_, i) => i < svc.start || i >= svc.start + len);
  // Нэрээс гадуурх цифр (тоо ширхэг, давтсан хүч, өөр тоо) — утга нь тодорхойгүй
  if (rest.some(isDigitToken)) return no('qualifier');
  // Үлдсэн хэсэгт өөр (богино нэртэй) мөрийн бүтэн нэр — хоёр үйлчилгээ («tca peel pink»)
  if (list.some((x) => x.row.id !== svc.row.id && runStarts(rest, x.sig.tokens).length > 0)) return no('multiple_services');
  // Нэр өөр мөрийг (үйлчилгээ, багц; кирилл нэртэйг ч) заадаггүй — дуудлагын ойролцоо түлхүүрээр (ЗӨВХӨН татгалзахад), цифр хэвээр
  const seq = tokenKeys(svc.sig.tokens);
  if (all.some((x) => x.id !== svc.row.id && runStarts(nameKeys(x.name), seq).length > 0)) return no('family');
  return { ok: true, why: '', row: svc.row, start: svc.start, len };
}

/**
 * Мөрийн үнийн текст ЯГ НЭГ тодорхой дүн бол тэр дүн, эс бөгөөс null (хоосон, «-с», хоёр дүн, тайлбартай, хүрээнээс гадуур).
 * @param {unknown} text @returns {number|null}
 */
export function latinCatalogPrice(text) {
  const m = PRICE_RE.exec(typeof text === 'string' ? text : '');
  if (!m) return null;
  const n = Number((m[1] ?? m[2]).replace(/,/g, ''));
  return Number.isSafeInteger(n) && n >= LATIN_PRICE_MIN && n <= LATIN_PRICE_MAX ? n : null;
}

/** 350000 → «350,000» */
const groupThousands = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/**
 * @typedef {{ id: string, name: string, price?: string, variants?: number }} LatinCatalogRow  catalog-safe.js `catalogRows`:
 *   нэр, үнэ = LLM-ийн баримттай ИЖИЛ цэвэрлэсэн (clean) утга; price — ₮ дүнтэй үнийн текст, эс бөгөөс ''; variants — хувилбарын тоо
 */
/** @typedef {'price'|'exists'|'both'} LatinQuestion  асуултын төрөл (мессежийн үг, байрлалаар) */

/**
 * Каталогийн мөрийн бүтэцтэй талбараас асуултын төрлөөр КОД бүтээх хариу (6-р нөхцөл). Тайлбар, хувилбар, ангилал, хугацааг ХЭЗЭЭ Ч
 * хуулахгүй. Байгаа эсэхийн хариу үнэгүй (мөр каталогт ил = үйлчилгээ байгаа); үнийн хариу ганц тодорхой дүнтэй.
 * @param {LatinCatalogRow|null|undefined} row @param {LatinQuestion} question
 * @returns {{ ok: boolean, why: string, reply: string }}  why: question | not_service | name_format | variants | no_price | price_format
 */
export function latinCatalogReply(row, question) {
  const no = (/** @type {string} */ why) => ({ ok: false, why, reply: '' });
  if (!Object.hasOwn(LATIN_QUESTION_INTENTS, String(question))) return no('question');
  if (!row || typeof row.id !== 'string' || !row.id.startsWith('service:') || row.id.length <= 'service:'.length) return no('not_service');
  const name = typeof row.name === 'string' ? row.name : '';
  if (!NAME_TEXT_RE.test(name) || !/\p{L}/u.test(name) || name !== name.trim() || /\s{2}/.test(name)) return no('name_format');
  if (question === 'exists') return { ok: true, why: '', reply: `Тийм, манайд «${name}» үйлчилгээ байгаа.` };
  // Хувилбартай мөр (бүс, тун…) — үнэ аль хувилбарынх нь тодорхойгүй. Тоо өгөөгүй бол ч тодорхойгүй (fail-closed)
  if (row.variants !== 0) return no('variants');
  const amount = latinCatalogPrice(row.price);
  if (amount === null) return no(typeof row.price === 'string' && row.price.trim() ? 'price_format' : 'no_price');
  const price = `₮${groupThousands(amount)}`;
  return { ok: true, why: '', reply: question === 'price' ? `Манайд «${name}» үйлчилгээний үнэ ${price}.` : `Тийм, манайд «${name}» үйлчилгээ байгаа, үнэ нь ${price}.` };
}

/** `tokens`-ийн `from` байрлалаас мэнд / талархлын хэлц(үүд)-ийг алгасаад дараагийн байрлал (А: латин, Б: кирилл хэлц) */
const skipCourtesy = (tokens, from, phrases = PHRASES) => {
  let i = from;
  for (;;) {
    const p = phrases.find((ph) => ph.every((w, j) => tokens[i + j] === w));
    if (!p) return i;
    i += p.length;
  }
};

/**
 * А зам, 5-р нөхцөл: нэрийн өмнөх (`pre`) ба ардах (`post`) токенууд асуултын зөвшөөрөгдсөн хэлбэрт ЯГ багтах эсэх:
 *   pre  = [мэнд…] [tanai | tanaid]
 *   post = [-iin | tanaid] асуулт [асуулт] [мэнд / талархал…];  үнэ = une [ni] [hed | ymar] [ve | be | bol | yum…];
 *          байгаа = baigaa | bga | hiideg… [uu | yy | yu | yuu]  (нөхцөлийн «-iin»-ий ард эхний асуулт үнэ л)
 * @param {readonly string[]} pre @param {readonly string[]} post
 * @returns {{ ok: boolean, why: string, question: LatinQuestion|null }}
 */
function latinQuestion(pre, post) {
  const no = (/** @type {string} */ why) => ({ ok: false, why, question: null });
  let i = skipCourtesy(pre, 0);
  if (i < pre.length && TANAI.has(pre[i])) i++;
  if (i !== pre.length) return no('question_form');
  let j = 0;
  const gen = GENITIVE.has(post[j]);
  if (gen) j++;
  else if (TANAI.has(post[j])) j++;
  /** @type {('price'|'exists')[]} */
  const kinds = [];
  while (kinds.length < 2) {
    if (PRICE.has(post[j]) && !kinds.includes('price')) {
      j++;
      if (post[j] === 'ni') j++;
      if (QUANTITY.has(post[j]) || WHICH.has(post[j])) j++;
      while (END.has(post[j])) j++;
      kinds.push('price');
    } else if (EXIST.has(post[j]) && !kinds.includes('exists') && !(gen && !kinds.length)) {
      j++;
      if (YESNO.has(post[j])) j++;
      kinds.push('exists');
    } else break;
  }
  if (!kinds.length || skipCourtesy(post, j) !== post.length) return no('question_form');
  return { ok: true, why: '', question: kinds.length === 2 ? 'both' : kinds[0] };
}

/**
 * Латин мессежийг код БҮРЭН ойлгосон эсэх (1–5-р нөхцөл): ганц тодорхой үйлчилгээ + асуултын хаалттай хэлбэр.
 * @param {{ text: string, rows?: readonly LatinCatalogRow[] }} input  text — эрсдэлийн оролт (хариулаагүй бүх мессеж, нууцалсан)
 * @returns {{ ok: boolean, why: string, row: LatinCatalogRow|null, question: LatinQuestion|null }}
 *   why: length | characters | no_services | no_service | qualifier | multiple_services | ambiguous_service | family | extra_word |
 *   ambiguous_question | no_question | question_form
 */
export function latinCatalogMatch({ text, rows }) {
  const no = (/** @type {string} */ why) => ({ ok: false, why, row: null, question: null });
  const s = String(text ?? '');
  // 1. Богино, зөвхөн ASCII латин (урт шалгалт эхэлж — урт бичвэрт RegExp ажиллуулахгүй)
  if (!s.trim() || s.length > LATIN_MAX_CHARS) return no('length');
  if (!ALLOWED_TEXT_RE.test(s)) return no('characters');
  const tokens = s.toLowerCase().match(/[a-z]+|[0-9]+/g) ?? [];
  if (tokens.length > LATIN_MAX_TOKENS) return no('length');
  if (!tokens.some(isLatinToken)) return no('no_service');
  // 2–3. Ганц тодорхой үйлчилгээ (цифр нэрэндээ холбогдсон)
  const id = identifyService(tokens, rows, ['service:']);
  if (!id.ok || !id.row) return no(id.why);
  // Нэрээс гадуурх токен: сунжруулсан мэнд / талархлыг жагсаалтын хэлбэрт («bayarlalaaa» → bayarlalaa; бусад үг хэвээр)
  const pre = tokens.slice(0, id.start).map(courtesyToken);
  const post = tokens.slice(id.start + id.len).map(courtesyToken);
  const rest = [...pre, ...post];
  // 4. Үлдсэн үг бүр хаалттай жагсаалтаас
  if (rest.some((w) => !LATIN_KNOWN.has(w))) return no('extra_word');
  // 5. Асуултын төрөл: үнийн үггүй «hed / ymar» = тоо / давтамж / үнийн аль нь гэдэг тодорхойгүй; дараа нь байрлал
  const price = rest.some((w) => PRICE.has(w));
  if (!price && rest.some((w) => QUANTITY.has(w) || WHICH.has(w))) return no('ambiguous_question');
  if (!price && !rest.some((w) => EXIST.has(w))) return no('no_question');
  const q = latinQuestion(pre, post);
  if (!q.ok || !q.question) return no(q.why);
  return { ok: true, why: '', row: id.row, question: q.question };
}

/** Үг бүр нэг бичгээр, эсвэл латин + залгасан кирилл нөхцөл («Botoxын») биш бол — «хaвдсaн» (латин «a»), «okей» → true */
const hasBadMixedWord = (lower) => (lower.match(/[a-zа-яёөү]+/g) ?? []).some((w) => {
  const runs = w.match(/[a-z]+|[а-яёөү]+/g) ?? [];
  return runs.length > 1 && !(runs.length === 2 && isLatinToken(runs[0]) && CY_SUFFIX_SET.has(runs[1]));
});

/**
 * Холимог мессежийн токенууд (жижиг үсгээр, дарааллаар): латин үг, цифрийн бүлэг, кирилл үг. `att` — кирилл токен латин / цифрийн
 * токенд ШУУД (зайгүй, эсвэл ганц зураасаар) залгасан («peel-ийн», «botoxын», «1200-ийн»); бусад тэмдэгт = үг хооронд.
 * @param {string} lower @returns {{ v: string, kind: 'lat'|'num'|'cyr', att: boolean }[]}
 */
function mixedTokens(lower) {
  /** @type {{ v: string, kind: 'lat'|'num'|'cyr', att: boolean }[]} */
  const out = [];
  let end = 0;
  for (const m of lower.matchAll(/[a-z]+|[а-яёөү]+|[0-9]+/g)) {
    const v = m[0];
    const kind = isLatinToken(v) ? 'lat' : isDigitToken(v) ? 'num' : 'cyr';
    const prev = out.at(-1);
    const gap = lower.slice(end, m.index);
    out.push({ v, kind, att: kind === 'cyr' && Boolean(prev) && prev.kind !== 'cyr' && (gap === '' || gap === '-') });
    end = (m.index ?? 0) + v.length;
  }
  return out;
}

/** Мөрийн нэрийн кирилл үгийн харьяалахын ойролцоо хэлбэрүүд («тарилга» → «тарилгын», «лазер» → «лазерын»; «дусал» → «дуслын» БИШ —
 *  танихгүй хэлбэр → ажилтанд) @param {string} w @returns {Set<string>} */
const genitiveForms = (w) => {
  const stem = /[аэоөуүыи]$/.test(w) ? w.slice(0, -1) : w;
  return new Set([`${w}ын`, `${w}ийн`, `${w}ны`, `${w}ний`, `${w}гийн`, `${stem}ын`, `${stem}ийн`]);
};

/** `tokens`-ийн `j` байрлалаас байгаа эсэхийн асуултын урт (0 = биш): байгаа | байдаг | бий | хийдэг [юм уу | уу…], байна [юм] уу */
const existLen = (tokens, j) => {
  const ask = MX_YESNO.has(tokens[j + 1]) ? 2 : tokens[j + 1] === 'юм' && MX_YESNO.has(tokens[j + 2]) ? 3 : 0;
  if (MX_EXIST.has(tokens[j])) return ask || 1;
  return MX_EXIST_ASKED.has(tokens[j]) ? ask : 0;
};

/**
 * Б зам, 5-р нөхцөл: нэрийн өмнөх (`pre`) ба ардах (`post`) кирилл токенууд асуултын зөвшөөрөгдсөн хэлбэрт ЯГ багтах эсэх:
 *   pre  = [мэнд…] [танай | танайд | танайх]
 *   post = [танайд] [үйлчилгээ | эмчилгээ | …ний] асуулт [асуулт] [мэнд / талархал…]
 *          үнэ    = үнэ | төлбөр [нь] [хэд | ямар] [вэ | бэ | юм | бол…]  эсвэл  хэдэн төгрөг | ямар үнэтэй | хэр үнэтэй [вэ…]
 *          байгаа = байгаа | байдаг | бий | хийдэг [юм] [уу | үү | юу],  байна [юм] уу | үү | юу
 *   `gen` — нэр харьяалахын хэлбэрээр төгссөн («TCA Peel-ийн», «Pink тарилгын», «… эмчилгээний»): ард нь эхний асуулт үнийн нэр л.
 * @param {readonly string[]} pre @param {readonly string[]} post @param {boolean} gen
 * @returns {{ ok: boolean, why: string, question: LatinQuestion|null }}
 */
function mixedQuestion(pre, post, gen) {
  const no = (/** @type {string} */ why) => ({ ok: false, why, question: null });
  let i = skipCourtesy(pre, 0, MX_PHRASES);
  if (i < pre.length && MX_TANAI.has(pre[i])) i++;
  if (i !== pre.length) return no('question_form');
  let j = 0;
  let afterGen = gen;
  if (!afterGen) {
    if (post[j] === 'танайд') j++;
    if (MX_GENERIC.has(post[j])) j++;
    else if (MX_GENERIC_GEN.has(post[j])) {
      j++;
      afterGen = true;
    }
  }
  /** @type {('price'|'exists')[]} */
  const kinds = [];
  while (kinds.length < 2) {
    const phrase = MX_PRICE_PHRASES.find((ph) => ph.every((w, k) => post[j + k] === w));
    if (!kinds.includes('price') && MX_PRICE_NOUN.has(post[j])) {
      j++;
      if (post[j] === 'нь') j++;
      if (MX_PRICE_ASK.has(post[j])) j++;
      while (MX_END.has(post[j])) j++;
      kinds.push('price');
    } else if (afterGen && !kinds.length) {
      break;
    } else if (!kinds.includes('price') && phrase) {
      j += phrase.length;
      while (MX_END.has(post[j])) j++;
      kinds.push('price');
    } else if (!kinds.includes('exists') && existLen(post, j) > 0) {
      j += existLen(post, j);
      kinds.push('exists');
    } else break;
  }
  if (!kinds.length || skipCourtesy(post, j, MX_PHRASES) !== post.length) return no('question_form');
  return { ok: true, why: '', question: kinds.length === 2 ? 'both' : kinds[0] };
}

/**
 * Б зам: холимог мессежийг (кирилл өгүүлбэр + латин нэр) код БҮРЭН ойлгосон эсэх (1–5-р нөхцөл): ганц тодорхой мөр + асуултын
 * байрлалын хаалттай хэлбэр. Нэр = мөрийн латин токенууд (+ цифр) дараалан; дунд нь, ард нь ЗӨВХӨН тэр мөрийн нэрийн кирилл үг
 * («Diode лазер Bikini», «Pink тарилга»), сүүлийнх нь харьяалахын хэлбэрээр байж болно («Pink тарилгын үнэ»); латин нэрт залгасан
 * кирилл нь харьяалахын нөхцөл л («-ийн»). Нэрийн өмнөх / ардах кирилл үг бүр Б замын жагсаалтаас (LATIN_CATALOG_VOCAB.mixed).
 * @param {{ text: string, rows?: readonly LatinCatalogRow[] }} input  text — эрсдэлийн оролт (хариулаагүй бүх мессеж, нууцалсан)
 * @returns {{ ok: boolean, why: string, row: LatinCatalogRow|null, question: LatinQuestion|null }}
 *   why: length | characters | mixed_word | no_question | identifyService-ийнх | extra_word | question_form | ambiguous_question
 */
export function mixedCatalogMatch({ text, rows }) {
  const no = (/** @type {string} */ why) => ({ ok: false, why, row: null, question: null });
  const s = String(text ?? '');
  if (!s.trim() || s.length > MIXED_MAX_CHARS) return no('length');
  if (!MIXED_TEXT_RE.test(s)) return no('characters');
  const lower = s.toLowerCase();
  if (hasBadMixedWord(lower)) return no('mixed_word');
  const toks = mixedTokens(lower);
  if (toks.length > MIXED_MAX_TOKENS) return no('length');
  if (!toks.some((t) => t.kind === 'cyr')) return no('no_question');
  // 2–3. Латин токенууд (+ цифр) нийлээд ГАНЦ мөрийн бүтэн нэр; нэрээс гадуурх латин үг (мэнд ч) → ажилтанд
  const lat = toks.flatMap((t, i) => (t.kind === 'cyr' ? [] : [i]));
  const id = identifyService(lat.map((i) => toks[i].v), rows, ['service:', 'package:']);
  if (!id.ok || !id.row) return no(id.why);
  if (id.len !== lat.length) return no('extra_word');
  const a = lat[id.start];
  const b = lat[id.start + id.len - 1];
  const own = new Set(String(id.row.name ?? '').toLowerCase().match(/[а-яёөү]+/g) ?? []);
  // Нэрийн латин токенуудын ДУНД: зөвхөн тэр мөрийн нэрийн кирилл үг («Diode лазер Bikini»)
  for (let i = a + 1; i < b; i++) {
    if (toks[i].kind !== 'cyr') continue;
    if (toks[i].att) return no('question_form');
    if (!own.has(toks[i].v)) return no('extra_word');
  }
  // Нэрийн ард: залгасан харьяалахын нөхцөл («-ийн»), эсвэл мөрийн нэрийн кирилл үг(үүд) — сүүлийнх нь харьяалахын хэлбэрээр байж болно
  let e = b;
  let gen = false;
  if (toks[e + 1]?.att) {
    if (!MX_GENITIVE.has(toks[e + 1].v)) return no('question_form');
    gen = true;
    e++;
  } else {
    const used = new Set();
    while (toks[e + 1]?.kind === 'cyr' && own.has(toks[e + 1].v) && !used.has(toks[e + 1].v)) used.add(toks[++e].v);
    const nx = toks[e + 1];
    if (nx?.kind === 'cyr' && !MX_KNOWN.has(nx.v) && [...own].some((w) => genitiveForms(w).has(nx.v))) {
      gen = true;
      e++;
    }
  }
  const pre = toks.slice(0, a).map((t) => t.v);
  const post = toks.slice(e + 1).map((t) => t.v);
  // 4. Нэрээс гадуурх кирилл үг бүр Б замын хаалттай жагсаалтаас (тэр мөрийн нэрийн үг ч нэрийн ард л)
  if ([...pre, ...post].some((w) => !MX_KNOWN.has(w))) return no('extra_word');
  // 5. Асуултын байрлал; таарахгүй бол оношлогоо (үнийн үггүй «хэд / ямар» = тодорхойгүй)
  const q = mixedQuestion(pre, post, gen);
  if (q.ok && q.question) return { ok: true, why: '', row: id.row, question: q.question };
  const words = [...pre.slice(skipCourtesy(pre, 0, MX_PHRASES)), ...post];
  const price = words.some((w) => MX_PRICE_ANCHOR.has(w));
  if (!price && words.some((w) => MX_QUANT_BARE.has(w))) return no('ambiguous_question');
  if (!price && !words.some((w) => MX_EXIST_ANY.has(w))) return no('no_question');
  return no('question_form');
}

/**
 * Латин үсэгтэй мессежийн асуултыг таних (1–5-р нөхцөл): кирилл үсэгтэй бол Б зам (`mixedCatalogMatch`), эс бөгөөс А зам
 * (`latinCatalogMatch`).
 * @param {{ text: string, rows?: readonly LatinCatalogRow[] }} input
 * @returns {{ ok: boolean, why: string, row: LatinCatalogRow|null, question: LatinQuestion|null }}
 */
export function catalogMatch({ text, rows }) {
  return /\p{Script=Cyrillic}/u.test(String(text ?? '')) ? mixedCatalogMatch({ text, rows }) : latinCatalogMatch({ text, rows });
}

/**
 * Латин үсэгтэй мессежийн (А: бүхэлдээ латин, Б: холимог) каталогийн асуултын загвар хариу (1–6-р нөхцөл; AI-аас хамааралгүй
 * хэсэг) — policy.js `decideReplyWithCatalog`.
 * @param {{ text: string, rows?: readonly LatinCatalogRow[] }} input
 * @returns {{ ok: boolean, why: string, reply: string, serviceId: string|null, question: LatinQuestion|null }}
 */
export function latinCatalogCandidate({ text, rows }) {
  const no = (/** @type {string} */ why) => ({ ok: false, why, reply: '', serviceId: null, question: null });
  const m = catalogMatch({ text, rows });
  if (!m.ok || !m.row || !m.question) return no(m.why);
  const r = latinCatalogReply(m.row, m.question);
  return r.ok ? { ok: true, why: '', reply: r.reply, serviceId: m.row.id, question: m.question } : no(r.why);
}

/**
 * @typedef {{ ok: boolean, why: string, serviceId: string|null }} LatinCatalogResult
 *   why — татгалзсан шалтгааны код ('' = зөвшөөрсөн): latinCatalogMatch, latinCatalogReply-ийнх | intent | signals | not_cited |
 *   other_source | reply_not_catalog
 */

/**
 * Латин үсэгтэй мессежийн (А / Б) хариу `foreign_script`-ээс чөлөөлөгдөх эсэх (1–9-р нөхцөл бүгд) — policy.js decideReply.
 * @param {{ text: string, rows?: readonly LatinCatalogRow[], intent?: string, aiIntent?: string, signals?: readonly string[],
 *   reply?: string, sourceIds?: readonly string[] }} input
 *   text — эрсдэлийн оролт; rows — каталогийн мөрүүд (catalog-safe.js `catalogRows`); intent — кодын шийдсэн сэдэв (policy.js
 *   resolveIntent); aiIntent — AI-ийн сэдэв; signals — кодын дохио; reply — шалгагдах хариу; sourceIds — AI-ийн иш татсан, мэдлэгт
 *   БАЙГАА баримтын id
 * @returns {LatinCatalogResult}
 */
export function latinCatalogAnswer({ text, rows, intent, aiIntent, signals = [], reply = '', sourceIds = [] }) {
  const no = (/** @type {string} */ why) => ({ ok: false, why, serviceId: null });
  const c = latinCatalogCandidate({ text, rows });
  if (!c.ok || !c.serviceId || !c.question) return no(c.why);
  // 7. Сэдэв асуултын төрөлтэй таарна (AI ба код хоёулаа), кодын дохио алга
  const allowed = LATIN_QUESTION_INTENTS[c.question];
  if (!allowed.includes(String(aiIntent)) || !allowed.includes(String(intent))) return no('intent');
  if ((Array.isArray(signals) ? signals : []).length > 0) return no('signals');
  // 8. Тэр үйлчилгээний баримтыг иш татсан, өөр баримтаас зөвхөн `clinic`
  const cited = new Set(Array.isArray(sourceIds) ? sourceIds : []);
  if (!cited.has(c.serviceId)) return no('not_cited');
  if ([...cited].some((id) => id !== c.serviceId && id !== 'clinic')) return no('other_source');
  // 9. Шалгагдах хариу = ЯГ бүтээсэн загвар (AI-ийн чөлөөт текст биш)
  if (reply !== c.reply) return no('reply_not_catalog');
  return { ok: true, why: '', serviceId: c.serviceId };
}

/**
 * Цаг захиалах урсгал: холимог мессеж (кирилл + латин) бүхэлдээ код уншиж чадах үгсээс бүтэж, каталогийн ГАНЦ мөрийг заасан эсэх —
 * `mixedBookingFlow` (байрлалгүй: урсгалын алхам AI-ийн текст биш, асуултын утгаар хариулдаггүй). Хариуны ЗӨВШӨӨРӨЛ БИШ — холимог
 * мессежийн хариу = `mixedCatalogMatch`-ийн загвар л. Кодын эрсдэлийн дохио кирилл үгийн зарим хэлбэрийг л таньдаг («халуунтай» —
 * үгүй) тул брэндтэй мессежийн кирилл үлдэгдлийг эрсдэлийн жагсаалтаар БИШ, хаалттай жагсаалтаар шалгана.
 * Нэрээс гадуурх латин үг — ЗӨВХӨН мэнд / талархлын үг (COURTESY_PHRASES: «sain», «bayarlalaa», «hi»…); зөвшөөрөл, үгүйсгэл («ok»,
 * «za», «yes», «no», «tiim») — өмнөх мессежийн хариу эсвэл «тэр биш» байж болох тул → ажилтанд.
 * @param {{ text: string, rows?: readonly LatinCatalogRow[] }} input
 * @returns {{ ok: boolean, why: string, serviceId: string|null }}
 *   why: length | characters | mixed_word | identifyService-ийнх | extra_word | no_question | ambiguous_question
 */
export function mixedCatalogText({ text, rows }) {
  const no = (/** @type {string} */ why) => ({ ok: false, why, serviceId: null });
  const s = String(text ?? '');
  if (!s.trim() || s.length > MIXED_MAX_CHARS) return no('length');
  if (!MIXED_TEXT_RE.test(s)) return no('characters');
  const lower = s.toLowerCase();
  // Үг бүр нэг бичгээр, эсвэл латин + залгасан кирилл нөхцөл («Botoxын»); бусад холимог үг («хaвдсaн» — латин «a») → ажилтанд
  if (hasBadMixedWord(lower)) return no('mixed_word');
  const tokens = lower.match(/[a-z]+|[а-яёөү]+|[0-9]+/g) ?? [];
  if (tokens.length > MIXED_MAX_TOKENS) return no('length');
  // Латин токенууд (+ цифр) нийлээд ГАНЦ мөрийн бүтэн нэр — мөр хооронд үг холихгүй (identifyService)
  const latin = tokens.filter((t) => isLatinToken(t) || isDigitToken(t));
  const id = identifyService(latin, rows, ['service:', 'package:']);
  if (!id.ok || !id.row) return no(id.why);
  if (latin.some((w, i) => (i < id.start || i >= id.start + id.len) && !COURTESY_WORDS.has(courtesyToken(w)))) return no('extra_word');
  // Кирилл үг бүр хаалттай жагсаалт эсвэл ТЭР мөрийн нэрийн үг (өөр мөрийн кирилл нэр → ажилтанд)
  const own = new Set(String(id.row.name ?? '').toLowerCase().match(/[а-яёөү]+/g) ?? []);
  const cyr = tokens.filter((t) => /^[а-яёөү]/.test(t));
  if (cyr.some((w) => !CY_SAFE.has(w) && !own.has(w))) return no('extra_word');
  // Асуултын үг заавал; «хэд / хэдэн» дангаараа л, бусад тохиолдолд хэмжээний үгэнд үнийн үг заавал
  const content = cyr.filter((w) => CY_CONTENT.has(w));
  if (!content.length) return no('no_question');
  if (content.some((w) => CY_QUANT_SET.has(w)) && !content.some((w) => CY_PRICE_SET.has(w)) && !content.every((w) => CY_BARE_SET.has(w))) {
    return no('ambiguous_question');
  }
  return { ok: true, why: '', serviceId: id.row.id };
}

/** Цаг захиалах урсгалд: AI-ийн иш татаж болох үнэгүй баримт (эмнэлэг, хаяг, ажлын цаг, холбоо барих) */
const NEUTRAL_SOURCES = new Set(['clinic', 'address', 'hours', 'contact']);

/**
 * Цаг захиалах урсгал: AI-ийн иш татсан баримт мессежийн заасан мөртэй таарах эсэх. policy.js citedAllowance иш татсан БҮХ баримтын дүнг нэгтгэдэг
 * тул өөр үйлчилгээ / багц / хуудас / мэдлэгийг (хүчинтэй id-тай ч) иш татсан бол → ажилтанд; үнэ, мэдээллийн сэдэвт тэр мөр заавал.
 * @param {{ serviceId: string|null, intent?: string, aiIntent?: string, sourceIds?: readonly string[] }} input
 * @returns {{ ok: boolean, why: string }}  why: no_service | other_source | not_cited
 */
export function mixedCatalogSources({ serviceId, intent, aiIntent, sourceIds = [] }) {
  const no = (/** @type {string} */ why) => ({ ok: false, why });
  if (typeof serviceId !== 'string' || !serviceId) return no('no_service');
  const cited = new Set(Array.isArray(sourceIds) ? sourceIds : []);
  if ([...cited].some((id) => id !== serviceId && !NEUTRAL_SOURCES.has(id))) return no('other_source');
  if ([intent, aiIntent].some((x) => LATIN_CATALOG_INTENTS.includes(String(x))) && !cited.has(serviceId)) return no('not_cited');
  return { ok: true, why: '' };
}

/**
 * Холимог «цаг захиалах» хүсэлт («TCA Peel-д цаг авъя») — AI-ийн текстийн ОРОНД ЗӨВХӨН чатаар цаг захиалах урсгалын (кодын) алхам
 * эхэлж / үргэлжилж болох эсэх: policy.js decideReplyWithCatalog `flowOnly` → agent.js (урсгал эхэлж чадахгүй, захиалга асаагүй бол
 * шийдвэр хэвээр — ажилтанд). Нөхцөл: кирилл үгтэй мессеж (бүхэлдээ латин хүсэлт хуучнаар ажилтанд); `mixedCatalogText`; AI БА кодын
 * сэдэв = `booking`; иш = тэр мөр + эмнэлэг / хаяг / цаг / холбоо барих л (`mixedCatalogSources`).
 * @param {{ text: string, rows?: readonly LatinCatalogRow[], intent?: string, aiIntent?: string, sourceIds?: readonly string[] }} input
 * @returns {LatinCatalogResult}  why: intent | latin | mixedCatalogText-ийнх | mixedCatalogSources-ийнх
 */
export function mixedBookingFlow({ text, rows, intent, aiIntent, sourceIds = [] }) {
  const no = (/** @type {string} */ why) => ({ ok: false, why, serviceId: null });
  if (intent !== 'booking' || aiIntent !== 'booking') return no('intent');
  if (!/\p{Script=Cyrillic}/u.test(String(text ?? ''))) return no('latin');
  const m = mixedCatalogText({ text, rows });
  if (!m.ok || !m.serviceId) return no(m.why);
  const src = mixedCatalogSources({ serviceId: m.serviceId, intent, aiIntent, sourceIds });
  return src.ok ? { ok: true, why: '', serviceId: m.serviceId } : no(src.why);
}
