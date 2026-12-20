/* ==========================================================================
   SKIN AID admin — messenger-lib.js: «Messenger AI» цэсийн DOM, Firebase-гүй цэвэр функц, тогтмол.
   Серверийн (api/_lib) утгатай ИЖИЛ байх ёстой — tools/test/messenger-admin.test.mjs тулгана
   (хөтөч api/_lib-ийг импортолж чадахгүй: тэр нь Vercel функц, статик файл биш).
   ========================================================================== */

/** Горим (off | shadow | auto) — api/_lib/social/labels.js SOCIAL_MODE_TEXT */
export const MODES = [
  { key: 'off', label: 'Унтраалттай', hint: 'Мессежийг хадгалахгүй, AI ажиллахгүй.' },
  { key: 'shadow', label: 'Сүүдэр', hint: 'AI хариуны ноорог бичнэ, үйлчлүүлэгч рүү ЮУ Ч илгээхгүй. Ажилтан Meta Inbox-оос өөрөө хариулж, «Ноорог» хэсэгт үнэлгээ өгнө.' },
  { key: 'auto', label: 'Автомат', hint: 'Зөвшөөрсөн сэдэвт (мэнд, цаг, хаяг, холбоо барих, үйлчилгээ, мэдлэгт бичигдсэн үнэ) AI Messenger-т ШУУД хариулна. Эмнэлгийн асуулт, гаж нөлөө, гомдол, мөнгө, зураг/видеог «хариуцсан ажилтанд шилжүүллээ» гэж мэдэгдээд ажилтанд үлдээнэ.' },
];
/** «Автомат» горимд хэнд илгээх вэ — api/_lib/social/labels.js SOCIAL_AUDIENCE_TEXT, firestore.rules */
export const AUDIENCES = [
  { key: 'test', label: 'Зөвхөн туршилтын акаунт', hint: 'Доорх жагсаалтад байгаа акаунтад л шууд хариулна. Бусад үйлчлүүлэгчид юу ч илгээхгүй (сүүдэр хэвээр).' },
  { key: 'all', label: 'Бүх үйлчлүүлэгч', hint: 'Пэйж рүү бичсэн хүн бүрд шууд хариулна.' },
];
/** Туршилтын акаунтын дээд тоо — api/_lib/social/labels.js TEST_THREADS_MAX, firestore.rules validTestThreads */
export const TEST_THREADS_MAX = 10;
/** Ярианы id (messenger_drafts.threadId = psidHash) — api/_lib/social/settings-logic.js THREAD_ID_RE */
export const isThreadId = (v) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
/** Ярианы id-ийн богино хэлбэр (жагсаалтад) */
export const shortThread = (id) => String(id ?? '').slice(0, 8);

/** Таг — api/_lib/social/settings-logic.js SOCIAL_CAP_LIMITS / SOCIAL_DEFAULTS, firestore.rules */
export const CAP_LIMITS = { runsMax: 100000, usdMax: 1000 };
export const DEFAULTS = { mode: 'off', killSwitch: false, monthlyRunCap: 3000, monthlyCostCapUsd: 50, autoAudience: 'test', testThreads: [] };

/** Чиглэлийн тэмдгийн өнгө */
export const ROUTE_TONE = { auto_candidate: 'ok', draft: 'info', handoff: 'warn', silent: 'muted' };
/**
 * Чиглэлийн нэр (admin-д харуулах). Сервер ноорогт хадгалдаг `labels.route` (api/_lib/social/labels.js) нь хуучин нэртэй
 * хэвээр — admin түлхүүрээр нь энэ нэрийг харуулна, тиймээс хуучин карт ч шинэ нэрээр харагдана.
 */
export const ROUTE_TEXT = { auto_candidate: 'AI хариулах боломжтой', draft: 'Хүн хянана', handoff: 'Ажилтанд шилжсэн', silent: 'Чимээгүй' };
/** Карт / туршилтын хариуны чиглэлийн тэмдэг: AI-ийн хариу үйлчлүүлэгчид ИЛГЭЭГДСЭН бол «AI хариулсан», үгүй бол «AI хариулж болох» */
export function routeBadgeText(d) {
  if (!d) return '';
  if (d.route === 'auto_candidate') return d.sendStatus === 'sent' ? 'AI хариулсан' : 'AI хариулж болох';
  return ROUTE_TEXT[d.route] || (d.labels && d.labels.route) || String(d.route || '');
}

/** Үнэлгээ — firestore.rules messenger_drafts.rating, api/_lib/social/labels.js SOCIAL_RATING_TEXT */
export const RATINGS = [
  { key: 'good', label: 'Зөв' },
  { key: 'edited', label: 'Бага зэрэг засах' },
  { key: 'wrong', label: 'Буруу' },
];
export const ratingLabel = (k) => (RATINGS.find((r) => r.key === k) || {}).label || '';

/** Ярианы мөрийн эзэн (api/_lib/social/conversation-logic.js MessageRole) */
export const ROLE_TEXT = { user: 'Үйлчлүүлэгч', staff: 'Ажилтан', bot: 'AI туслах', automation: 'Meta автомат хариу' };

/** Серверийн тохиргооны төлөв (api/_lib/config.js configStatus — boolean л, утга хэзээ ч биш) */
export const CONFIG_ITEMS = [
  ['serverAuth', 'Firebase-д хандах серверийн эрх (Google Cloud)'],
  ['anthropicKey', 'Claude AI-ийн түлхүүр (ANTHROPIC_API_KEY)'],
  ['psidSalt', 'Үйлчлүүлэгчийн id-г нууцлах түлхүүр (PSID_SALT)'],
  ['cronSecret', 'Өдрийн автомат ажлын түлхүүр (CRON_SECRET)'],
  ['metaAppSecret', 'Meta аппын нууц (META_APP_SECRET)'],
  ['metaVerifyToken', 'Webhook баталгаажуулах үг (META_VERIFY_TOKEN)'],
  ['metaAppId', 'Meta аппын id (META_APP_ID)'],
  ['metaPageId', 'SkinAid пэйжийн id (META_PAGE_ID)'],
  ['metaPageToken', 'Пэйжийн token (META_PAGE_TOKEN) — «Автомат» горимд хариу илгээхэд'],
  ['ubKey', 'UB Beauty-ийн нууц түлхүүр (UBBEAUTY_SECRET_KEY) — үйлчилгээний жагсаалт, чатаар цаг захиалахад'],
];
/**
 * Өдрийн cron-ын пэйжийн token шалгалт (messenger_status/main.metaToken — api/_lib/social/meta-client.js checkPageToken;
 * PAGE_TOKEN_STATES-тэй ижил түлхүүр — тест тулгана). `permission`, `invalid` — хуучин шалгалтын (2026-12-01 хүртэл) утга:
 * пэйжийг id-аар уншихыг Meta зөвшөөрөөгүй гэсэн үг байсан бөгөөд илгээх эрхтэй холбоогүй (шинэ шалгалт `unverified` гэнэ).
 */
export const META_TOKEN_TEXT = {
  ok: 'хүчинтэй',
  page_mismatch: 'өөр пэйжийн token байна',
  token_invalid: 'хүчингүй эсвэл хугацаа нь дууссан — шинэ token хэрэгтэй',
  unverified: 'Meta token-ыг хүлээн авсан ч пэйжийн мэдээллийг уншуулсангүй (унших эрх дутуу) — аль пэйжийнх болохыг тулгаж чадсангүй. Илгээх эрх тусдаа: илгээлт хэвийн бол асуудалгүй',
  network: 'шалгаж чадсангүй (Meta-тай холбогдоогүй)',
  rate_limit: 'шалгаж чадсангүй (Meta-ийн хязгаар)',
  unknown: 'шалгаж чадсангүй (Meta-ийн тодорхойгүй алдаа)',
};
const META_TOKEN_LEGACY = {
  permission: 'зөвшөөрөл дутуу',
  invalid: 'шалгах хүсэлтийг Meta хүлээж авсангүй (token-ыг татгалзаагүй; пэйжийг унших эрх дутуу байж болно) — илгээлт хэвийн бол асуудалгүй',
};
export const metaTokenText = (v) => (v ? META_TOKEN_TEXT[v] || META_TOKEN_LEGACY[v] || 'шалгалт амжилтгүй' : 'шалгаагүй (өдөрт нэг удаа шалгана)');
/** Шалгалтын Graph-ийн тоон код («400 · 100/33») — messenger_status/main.metaTokenDetail; байхгүй / амжилттай бол '' */
export function metaTokenCode(detail) {
  const d = detail && typeof detail === 'object' ? detail : {};
  const n = (v) => (Number.isInteger(v) && v >= 0 && v < 1e9 ? String(v) : '');
  const code = n(d.code) ? `${n(d.code)}${n(d.subcode) ? `/${n(d.subcode)}` : ''}` : '';
  return [n(d.status) ? `HTTP ${n(d.status)}` : '', code ? `Graph ${code}` : ''].filter(Boolean).join(' · ');
}

/** Firestore-ийн баримт → маягтын утга (буруу/байхгүй = анхдагч; сервер ч ижил — settings-logic.js normalizeSettings) */
export function normalizeSettings(d) {
  const s = d && typeof d === 'object' ? d : {};
  const num = (v, def, max) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : def);
  return {
    mode: MODES.some((m) => m.key === s.mode) ? s.mode : 'off',
    killSwitch: s.killSwitch === undefined ? false : s.killSwitch !== false,
    monthlyRunCap: Math.floor(num(s.monthlyRunCap, DEFAULTS.monthlyRunCap, CAP_LIMITS.runsMax)),
    monthlyCostCapUsd: num(s.monthlyCostCapUsd, DEFAULTS.monthlyCostCapUsd, CAP_LIMITS.usdMax),
    // 'all'-оос бусад бүх утга = 'test' (fail-closed); жагсаалт: зөвхөн ярианы id, давхардалгүй, ≤ TEST_THREADS_MAX
    autoAudience: s.autoAudience === 'all' ? 'all' : 'test',
    testThreads: [...new Set((Array.isArray(s.testThreads) ? s.testThreads : []).filter(isThreadId))].slice(0, TEST_THREADS_MAX),
    // Чатаар цаг захиалах: 'test' | 'all' | 'site_test'-ээс бусад бүх утга = 'off' (fail-closed) — settings-logic.js-тэй ИЖИЛ
    chatBooking: isChatBookingOn(s.chatBooking) ? s.chatBooking : 'off',
  };
}

/**
 * Чатаар цаг захиалах (messenger_settings/main.chatBooking; api/_lib/social/labels.js CHAT_BOOKING_MODES-тэй ИЖИЛ).
 * Зөвхөн «Автомат» горимд утгатай: AI шууд хариулдаг ярианд л захиалга хийнэ.
 */
export const CHAT_BOOKINGS = [
  { key: 'off', label: 'Унтраалттай', hint: 'AI цаг захиалахгүй — сайтын «Цаг захиалах» холбоосыг л өгнө.' },
  { key: 'test', label: 'Зөвхөн туршилтын акаунт', hint: 'Туршилтын акаунтад л чатаар цаг захиална. Анхаар: жинхэнэ захиалга UB Beauty-ийн календарьт үүснэ.' },
  { key: 'all', label: 'AI шууд хариулдаг бүх хүн', hint: 'AI шууд хариулдаг үйлчлүүлэгч бүрд чатаар цаг захиалж өгнө (сул цаг, QPay урьдчилгаа — сайттай ижил).' },
  // «Сул өдөр → сайт» — зөвхөн туршилт (бүх хүнд нээх хувилбаргүй); bookingLive-ээс тусдаа (settings-logic.js siteHandoffLive)
  { key: 'site_test', label: 'Туршилт: сул өдөр → сайт', hint: 'Зөвхөн туршилтын акаунтад: AI сул цагтай харагдаж буй өдрүүдийг харуулж, үйлчилгээ + өдрийг SkinAid-ийн сайт руу холбоосоор дамжуулна. Чатад цаг барихгүй, төлбөр авахгүй — үйлчлүүлэгч сайтаар өөрөө захиална.' },
];
/** Унтраалттай биш (хадгалагдах) захиалгын горим эсэх */
export const isChatBookingOn = (v) => v === 'test' || v === 'all' || v === 'site_test';
/** Захиалгын урсгалын алхам (ноорогийн `flow.step`) → нэр */
export const FLOW_STEP_TEXT = {
  cat: 'ангилал', svc: 'үйлчилгээ', confirmSvc: 'үйлчилгээ баталгаажуулах', day: 'өдөр', staff: 'мэргэжилтэн', time: 'цаг', name: 'нэр',
  phone: 'хураангуй, утас', pay: 'төлбөр', done: 'үр дүн', end: 'төгсгөл',
};
/** Захиалгын урсгалын алхмын ноорог (AI-гүй, кодын текст) — үнэлэхгүй */
export const isFlowDraft = (d) => Boolean(d && d.flow && typeof d.flow === 'object');
/** Захиалгын алхмын дунд зураг / файл ирсэн ноорог (`flow.media`): бот сануулаад захиалгыг үргэлжлүүлсэн — зургийг ажилтан үзнэ */
export const isMediaFlowDraft = (d) => isFlowDraft(d) && d.flow.media === true;
/** Чатын захиалгын бүртгэлийн төлөв (messenger_bookings: status + payStatus) → { tone, text } */
export function bookingStatusText(r) {
  const s = r && r.status;
  const p = r && r.payStatus;
  if (p === 'refund_required' || (s === 'cancelled' && p === 'paid')) return { tone: 'warn', text: 'Цуцлагдсан — төлбөр буцаах' };
  if (s === 'confirmed' || p === 'paid') return { tone: 'ok', text: p === 'paid' ? 'Төлөгдсөн, баталгаажсан' : 'Баталгаажсан' };
  if (s === 'pending_confirmation') return { tone: 'info', text: 'Эмнэлэг баталгаажуулна' };
  if (s === 'cancelled' || p === 'expired' || p === 'cancelled') return { tone: 'muted', text: 'Төлөөгүй — цаг чөлөөлөгдсөн' };
  // Төлбөр хүлээж буй: бот өөрөө шалгадаггүй (үйлчлүүлэгч «Төлбөр шалгах» дарахад л шинэчлэгдэнэ) — hold өнгөрсөн бол тодорхойгүй
  const hold = r && r.holdUntil && typeof r.holdUntil.toDate === 'function' ? r.holdUntil.toDate() : r && r.holdUntil instanceof Date ? r.holdUntil : null;
  if (hold && hold.getTime() < Date.now()) return { tone: 'muted', text: 'Хугацаа өнгөрсөн — UB Beauty-ээс шалгана уу' };
  return { tone: 'info', text: 'Төлбөр хүлээж байна' };
}

/** Энэ ярианд чатаар цаг захиалах эсэх — api/_lib/social/settings-logic.js bookingLive-тэй ИЖИЛ */
export function isBookingLiveThread(settings, threadId) {
  if (!isLiveThread(settings, threadId)) return false;
  if (settings.chatBooking === 'all') return true;
  return settings.chatBooking === 'test' && Array.isArray(settings.testThreads) && settings.testThreads.includes(threadId);
}

/** Энэ ярианд «сул өдөр → сайт» ажиллах эсэх — api/_lib/social/settings-logic.js siteHandoffLive-тэй ИЖИЛ (зөвхөн туршилтын акаунт) */
export function isSiteHandoffThread(settings, threadId) {
  if (!isLiveThread(settings, threadId)) return false;
  return settings.chatBooking === 'site_test' && Array.isArray(settings.testThreads) && settings.testThreads.includes(threadId);
}

/** Бот энэ ярианд ШУУД хариулах эсэх — api/_lib/social/settings-logic.js isLive-тэй ИЖИЛ */
export function isLiveThread(settings, threadId) {
  if (!settings || settings.mode !== 'auto' || settings.killSwitch !== false) return false;
  return settings.autoAudience === 'all' || (isThreadId(threadId) && Array.isArray(settings.testThreads) && settings.testThreads.includes(threadId));
}

/** Тохиргоонд ҮЙЛЧИЛЖ буй захиалгын горим: «Автомат» БА зогсоолтгүй үед chatBooking, бусад үед 'off' (AI шууд хариулахгүй) */
export const activeChatBooking = (s) => (s && s.mode === 'auto' && !s.killSwitch && isChatBookingOn(s.chatBooking) ? s.chatBooking : 'off');

/**
 * UB Beauty-д ЖИНХЭНЭ захиалга (цаг барих, QPay-ийн урьдчилгаа) үүсгэх хүрээ — api/_lib/social/settings-logic.js bookingLive-тэй ИЖИЛ:
 * 0 = үгүй ('off'; 'site_test' — сайт руу холбоос л, захиалга үүсгэхгүй), 1 = зөвхөн туршилтын акаунт ('test'; 'all' + үзэгчид
 * 'test'), 2 = AI шууд хариулдаг бүх хүн ('all' + үзэгчид 'all').
 */
export function realBookingReach(s) {
  const b = activeChatBooking(s);
  if (b === 'all') return s.autoAudience === 'all' ? 2 : 1;
  return b === 'test' ? 1 : 0;
}

/** settingsConfirms-ийн бүх түлхүүр — бүгд m-messenger.js-д цонхтой (тест шалгана) */
export const SETTINGS_CONFIRM_KEYS = ['audience_all', 'auto_on', 'booking_all', 'booking_test', 'booking_site'];

/**
 * Тохиргоо хадгалахын өмнө асуух баталгаажуулах цонх (m-messenger.js), асуух дарааллаар:
 * - 'audience_all' — «Автомат» БҮХ үйлчлүүлэгчид шинээр нээгдэнэ; эс бөгөөс 'auto_on' — «Автомат» шинээр асна (жинхэнэ мессеж);
 * - 'booking_all' — 'all' горим шинээр асна, эсвэл 'all' горимд жинхэнэ захиалгын хүрээ (realBookingReach) өргөснө (үзэгчид бүгд
 *   болно); эс бөгөөс 'booking_test' — жинхэнэ захиалгагүй байснаас ('off', 'site_test') туршилтын акаунтад асна; эс бөгөөс
 *   'booking_site' — «сул өдөр → сайт» шинээр асна.
 * Хүрээ нарийсах / өөрчлөгдөхгүй бол захиалгын цонх асуухгүй. Хуучин нөхцөл бүр хэвээр (тест шалгана) — 'site_test'-ээс жинхэнэ
 * захиалга руу шилжих нь 'off'-оос шилжихтэй адил.
 */
export function settingsConfirms(saved, next) {
  const out = [];
  const wasAuto = Boolean(saved && saved.mode === 'auto' && !saved.killSwitch);
  const willAuto = Boolean(next && next.mode === 'auto' && !next.killSwitch);
  if (willAuto && next.autoAudience === 'all' && !(wasAuto && saved.autoAudience === 'all')) out.push('audience_all');
  else if (willAuto && !wasAuto) out.push('auto_on');
  const wasBook = activeChatBooking(saved);
  const willBook = activeChatBooking(next);
  if (willBook === 'all' && (wasBook !== 'all' || realBookingReach(next) > realBookingReach(saved))) out.push('booking_all');
  else if (willBook === 'test' && realBookingReach(saved) === 0) out.push('booking_test');
  else if (willBook === 'site_test' && wasBook !== 'site_test') out.push('booking_site');
  return out;
}

/**
 * Баталгаажуулах цонхнуудыг дарааллаар асууна: `ask(key)` → Promise<boolean> (ui.js dialog). Нэг нь «Болих» (true-ээс бусад
 * бүх хариу) → дараагийнхыг асуухгүй, false (ХАДГАЛАХГҮЙ). Асуух цонхгүй бол true.
 * @param {(key: string) => Promise<boolean> | boolean} ask
 */
export async function confirmSettingsSave(saved, next, ask) {
  for (const key of settingsConfirms(saved, next)) if ((await ask(key)) !== true) return false;
  return true;
}

/**
 * Сервер одоо илгээж ЧАДАХГҮЙ шалтгаан (messenger_status/main — сервер бичсэн сүүлийн төлөв) → текст; чадна = ''.
 * Тууз, баталгаажуулах цонх «шууд хариулж байна» гэж худал хэлэхгүйн тулд (api/_lib/outbound.js not_configured, token алдаа).
 * @param {Record<string, any> | null | undefined} st
 */
export function sendBlocker(st) {
  const cfg = st && typeof st === 'object' ? st.config : null;
  if (!cfg || typeof cfg !== 'object') return 'сервер хараахан холбогдоогүй (төлөв алга)';
  if (cfg.anthropicKey !== true) return 'серверт Claude AI-ийн түлхүүр (ANTHROPIC_API_KEY) тохируулаагүй';
  if (cfg.metaPageToken !== true) return 'серверт пэйжийн token (META_PAGE_TOKEN) тохируулаагүй';
  if (cfg.metaAppId !== true || cfg.metaPageId !== true) return 'серверт Meta аппын id эсвэл пэйжийн id тохируулаагүй';
  if (['token_invalid', 'page_mismatch', 'permission'].includes(st.metaToken)) return `пэйжийн token: ${metaTokenText(st.metaToken)}`;
  return '';
}

/**
 * Firestore-д бичих тохиргооны талбар (lastAuditId/updatedAt/updatedBy-гүй) ба audit-ийн detail — ИЖИЛ объект.
 * Анхдагч утгыг (autoAudience 'test', хоосон testThreads, chatBooking 'off') БИЧИХГҮЙ: rules шинэчлэгдээгүй (шинэ талбаргүй) байсан ч
 * «Яаралтай зогсоох» ба «Автомат» биш горимын хадгалалт татгалзагдахгүй; rules ба сервер байхгүйг анхдагчаар уншина.
 * @param {ReturnType<typeof normalizeSettings>} n  normalizeSettings-ийн гаралт
 */
export function settingsDoc(n) {
  const d = { mode: n.mode, killSwitch: n.killSwitch, monthlyRunCap: n.monthlyRunCap, monthlyCostCapUsd: n.monthlyCostCapUsd };
  if (n.autoAudience === 'all') d.autoAudience = 'all';
  if (n.testThreads.length) d.testThreads = [...n.testThreads];
  if (isChatBookingOn(n.chatBooking)) d.chatBooking = n.chatBooking;
  return d;
}

/** Туршилтын акаунтын жагсаалтад нэмэх/хасах → шинэ жагсаалт; дүүрсэн / буруу id бол null */
export function toggleTestThread(list, threadId) {
  if (!isThreadId(threadId)) return null;
  const cur = Array.isArray(list) ? list.filter(isThreadId) : [];
  if (cur.includes(threadId)) return cur.filter((t) => t !== threadId);
  return cur.length >= TEST_THREADS_MAX ? null : [...cur, threadId];
}

/**
 * Илгээгээгүй / илгээж чадаагүй шалтгаан (ноорогийн sendReason) — api/_lib/social/labels.js SEND_REASON_TEXT-тэй ИЖИЛ
 * (tools/test/messenger-admin.test.mjs тулгана).
 */
export const SEND_REASON_TEXT = {
  no_recipient: 'хожимдож боловсруулсан тул хүлээн авагч тодорхойгүй (ажилтан хариулна)',
  not_configured: 'серверт пэйжийн token эсвэл аппын id тохируулаагүй',
  mode: 'горим «Автомат» биш болсон',
  kill_switch: 'яаралтай зогсоолт асаалттай',
  audience: 'туршилтын акаунт биш',
  booking_off: 'чатаар цаг захиалах унтраалттай',
  site_off: '«сул өдөр → сайт» унтраалттай / энэ ярианд хамаарахгүй',
  standby: 'яриаг өөр апп (Page Inbox) эзэмшиж байна',
  human_active: 'ажилтан энэ ярианд хариулж байна',
  window: '24 цагийн хариулах хугацаа дууссан',
  thread_cap: 'энэ ярианд өнөөдрийн илгээх хязгаарт хүрсэн',
  day_cap: 'өнөөдрийн нийт илгээх хязгаарт хүрсэн',
  invalid_text: 'илгээх текст хоосон эсвэл буруу хэлбэртэй',
  duplicate: 'энэ мессежид аль хэдийн хариулсан',
  stale: 'мессеж хуучирсан эсвэл дараалал алдагдаж ирсэн (ажилтан хариулна)',
  sticker: 'зөвхөн стикер — хариу шаардлагагүй',
  token_invalid: 'пэйжийн token хүчингүй',
  permission: 'Meta зөвшөөрөл алга',
  thread_owned: 'яриаг өөр апп (Page Inbox) эзэмшиж байна',
  window_closed: '24 цагийн хариулах хугацаа дууссан',
  rate_limit: 'Meta-ийн хязгаарт хүрсэн',
  invalid: 'Meta хүсэлтийг хүлээж авсангүй',
  network: 'Meta-тай холбогдож чадсангүй',
  unknown: 'Meta-ийн тодорхойгүй алдаа',
  error: 'серверийн алдаа',
};
export const sendReasonText = (code) => SEND_REASON_TEXT[String(code ?? '')] || String(code ?? '');
/** Илгээсэн мессежийн төрөл (өдрийн нэгтгэл sent.<төрөл> — api/_lib/outbound.js SEND_KINDS) */
export const SEND_KIND_TEXT = { reply: 'AI-ийн хариу', handoff: '«хариуцсан ажилтанд шилжүүллээ» мэдэгдэл', media: 'зураг/файлын мэдэгдэл', booking: 'цаг захиалгын алхам', pay: 'төлбөрийн төлөвийн хариу (ажилтны ярианд)', site: '«сул өдөр → сайт»-ын алхам' };

/**
 * Ноорогийн илгээлтийн төлөв → { tone, text } (картын тэмдэг); илгээх оролдлого хийгээгүй (сүүдэр, хуучин ноорог) = null.
 * @param {{ sendStatus?: string|null, sendReason?: string|null }} d @param {string} when  илгээсэн мөч (форматласан)
 */
export function sendBadge(d, when = '') {
  if (!d) return null;
  // Амьд ярианы ноорог боловч илгээх оролдлого хийгээгүй («Хүн хянана» чиглэл г.м.) — сүүдрийн ноорогоос ялгана:
  // үйлчлүүлэгч юу ч аваагүй, ажилтан хариулах ёстой
  if (!d.sendStatus) return d.mode === 'auto' ? { tone: 'muted', text: 'Илгээгээгүй — ажилтан хариулна' } : null;
  if (d.sendStatus === 'sent') return { tone: 'ok', text: `✓ Үйлчлүүлэгчид илгээсэн${when ? ` · ${when}` : ''}` };
  // Илгээхээр эзэмшсэн боловч үр дүн бүртгэгдээгүй — мессеж хүрсэн байж магадгүй (худал «илгээгээгүй» гэхгүй)
  if (d.sendStatus === 'sending') return { tone: 'warn', text: 'Илгээсэн байж магадгүй — үр дүн бүртгэгдээгүй (Meta Inbox-оос шалгана уу)' };
  if (d.sendStatus === 'failed') return { tone: 'warn', text: `Илгээж чадсангүй: ${sendReasonText(d.sendReason)}` };
  if (d.sendStatus === 'skipped') return { tone: 'muted', text: `Илгээгээгүй: ${sendReasonText(d.sendReason)}` };
  return null;
}

/** Маягтын хязгаар → тоо (хоосон = анхдагч); буруу бол { error }. Доллар: «12,5» / «12,50» = 12.5 (таслалтай гар),
 *  «1,000» = 1000 (мянгатын таслал) — серверийн settings-logic.js parseSocialCaps-тай ИЖИЛ. */
export function parseCaps(runsRaw, usdRaw) {
  const r = String(runsRaw ?? '').replace(/[\s,]/g, '');
  const u0 = String(usdRaw ?? '').replace(/[\s$]/g, '');
  const u = /^\d+,\d{1,2}$/.test(u0) ? u0.replace(',', '.') : u0.replace(/,/g, '');
  const runs = r === '' ? DEFAULTS.monthlyRunCap : /^\d{1,6}$/.test(r) ? Number(r) : NaN;
  const usd = u === '' ? DEFAULTS.monthlyCostCapUsd : /^\d{1,4}(\.\d{1,2})?$/.test(u) ? Number(u) : NaN;
  if (!Number.isFinite(runs) || runs < 0 || runs > CAP_LIMITS.runsMax) return { error: 'runs' };
  if (!Number.isFinite(usd) || usd < 0 || usd > CAP_LIMITS.usdMax) return { error: 'usd' };
  return { runs, usd };
}

/** Audit мөрийн id (firestore.rules: 8–64, ^[A-Za-z0-9_-]+$) */
export function auditId(now = Date.now(), rand = Math.random) {
  return `a_${now.toString(36).padStart(9, '0')}_${Math.floor(rand() * 2 ** 32).toString(36).padStart(7, '0')}`;
}

/** Улаанбаатарын цагаар сар («2026-11») — messenger_usage/{сар} (api/_lib/store.js ubMonth) */
export function ubMonth(ms = Date.now()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ulaanbaatar', year: 'numeric', month: '2-digit' }).format(new Date(ms)).slice(0, 7);
}

/** «Автомат» БҮХ үйлчлүүлэгчид, зогсоолтгүй — AI-ийн хариу хүн бүрд очдог үе (isLiveThread-ийн «бүгд» салаа) */
export const liveForAll = (s) => Boolean(s && s.mode === 'auto' && s.killSwitch === false && s.autoAudience === 'all');

/**
 * Ноорогийн шүүлт: all | handoff | auto | unrated | flow (ажилтан хамгийн түрүүнд харах ёстой нь 2-рт).
 * Захиалгын алхам (AI-гүй) «Хянаагүй», «AI хариулсан»-д орохгүй. `auto`, `handoff`-ийн нэр, тайлбар горимоос хамаарна —
 * filterText(); `liveLabel` / `liveHint` = AI бүх үйлчлүүлэгчид шууд хариулж буй үед (liveForAll + сервер илгээж чадна).
 */
export const FILTERS = [
  { key: 'all', label: 'Бүгд', hint: 'Messenger-ээр ирсэн сүүлийн асуултууд, шинэ нь дээрээ.' },
  {
    key: 'handoff', label: 'Ажилтанд шилжсэн',
    hint: 'AI хариулаагүй — ажилтан Meta Inbox-оос хариулна уу. «Автомат» горимд үйлчлүүлэгч «ажилтанд шилжүүллээ» гэсэн мессеж авдаг.',
  },
  {
    key: 'auto', label: 'AI хариулж болох', liveLabel: 'AI хариулсан',
    hint: 'AI өөрөө хариулж болох асуултууд. Хариу зөв эсэхийг хянаж тэмдэглэнэ үү. Одоогийн горимд хариу хүн бүрд очдоггүй — илгээсэн эсэхийг карт бүр харуулна.',
    liveHint: 'AI өөрөө хариулсан. Хариу зөв эсэхийг хянаж тэмдэглэнэ үү. Илгээсэн эсэхийг карт бүр харуулна.',
  },
  { key: 'unrated', label: 'Хянаагүй', hint: 'AI-ийн хариу зөв эсэхийг хараахан тэмдэглээгүй. Тэмдэглэл AI-ийн чанарыг хэмжинэ.' },
  { key: 'flow', label: 'Чатаар цаг захиалга', hint: 'Цаг захиалах алхмуудыг AI биш, бот явуулсан. Хянах шаардлагагүй.' },
];
/** Шүүлтийн нэр, тайлбар. `live` = AI бүх үйлчлүүлэгчид ОДОО шууд хариулж байгаа эсэх (тохиргоо ачаалаагүй = false) */
export function filterText(key, live) {
  const f = FILTERS.find((x) => x.key === key) || FILTERS[0];
  return { label: (live && f.liveLabel) || f.label, hint: (live && f.liveHint) || f.hint };
}
export function draftMatches(d, filter) {
  if (filter === 'flow') return isFlowDraft(d);
  if (filter === 'unrated') return !d.rating && !isFlowDraft(d);
  if (filter === 'auto') return d.route === 'auto_candidate' && !isFlowDraft(d);
  // Захиалгын алхмын дунд зураг / файл ирсэн ноорог ч энд: бот захиалгыг үргэлжлүүлсэн ч зургийг ХҮН үзэх ёстой
  if (filter === 'handoff') return d.route === 'handoff' || isMediaFlowDraft(d);
  return true;
}

/** Микро-доллар → «$1.23» */
export const usd = (micro) => `$${(Math.max(0, Number(micro) || 0) / 1e6).toFixed(2)}`;
/** Нэг туршилтын зардал (жижиг дүн) → «$0.014» */
export const usd3 = (micro) => `$${(Math.max(0, Number(micro) || 0) / 1e6).toFixed(3)}`;

/* ---------- 2-р үе шат: «Сургалт» ---------- */

/** Мэдлэг (messenger_kb), жишээ (messenger_examples)-ийн талбарын хязгаар ≤ firestore.rules (tools/test/messenger-admin.test.mjs).
 *  Мэдлэгийн агуулга 1500 = AI-ийн уншдаг хэмжээ (api/_lib/social/catalog-safe.js KB_LIMITS) — rules 4000 хүртэл зөвшөөрдөг ч
 *  урт бичлэг AI-д тасарч ордог байсан (аудит 2026-11-27). */
export const KB_LIMITS = { title: 120, body: 1500 };
export const EX_LIMITS = { userText: 2000, reply: 2000, note: 500 };
/** Брэнд дуу хоолой, нэмэлт заавар — тусгай id; `_rev` = мэдлэгийн тэмдэг (api/_lib/store.js KB_IDS) */
export const KB_VOICE_ID = 'voice';
export const KB_REV_ID = '_rev';
export const KB_VOICE_TITLE = 'Брэнд дуу хоолой, заавар';
/** Мэдлэгийн төлөв. Түлхүүр (draft / published) нь сервер, firestore.rules-тэй ижил хэвээр; зөвхөн харагдах нэр солигдсон —
 *  эзэмшигчийн сонголт (2026-12-18): «Ноорог / Нийтэлсэн» → «AI ашиглахгүй / AI ашигладаг». «Нийтэлсэн» нь сайтад
 *  нийтэлсэн мэт, «ноорог» нь AI-ийн хариуны ноорогтой андуурагддаг байв. */
export const KB_STATUS = [
  { key: 'draft', label: 'AI ашиглахгүй', hint: 'Хадгалагдана, гэхдээ AI ашиглахгүй. «Шалгалт» хэсгийн «Туршилтын асуулт»-д «AI ашиглахгүй мэдлэгийг ч хамт турших»-ыг чагталж шалгана.' },
  { key: 'published', label: 'AI ашигладаг', hint: 'AI 1 минутын дотор ашиглаж эхэлнэ.' },
];
/** Сервер prompt-д оруулах хэмжээ (api/_lib/social/catalog-safe.js KB_LIMITS, examples.js EXAMPLE_LIMITS — тест тулгана) */
export const KB_BUDGET = { chars: 40000, entries: 100, entryChars: 1900 };
export const EX_BUDGET = { items: 30, customer: 500, reply: 600, why: 200, total: 12000 };
export const EX_KINDS = [
  { key: 'good', label: 'Сайн жишээ', hint: 'AI ингэж хариулбал зөв.' },
  { key: 'bad', label: 'Муу жишээ', hint: 'AI ингэж хариулж БОЛОХГҮЙ (яагаад гэдгийг тайлбарт бичнэ).' },
];
export const kbStatusLabel = (k) => (KB_STATUS.find((s) => s.key === k) || {}).label || '';
export const exKindLabel = (k) => (EX_KINDS.find((s) => s.key === k) || {}).label || '';

const rand36 = (rand, n) => Math.floor(rand() * 36 ** n).toString(36).padStart(n, '0');
/** Шинэ баримтын id (rules: ^[A-Za-z0-9_-]{1,40}$) */
export const newKbId = (now = Date.now(), rand = Math.random) => `k_${now.toString(36)}${rand36(rand, 6)}`;
/**
 * Үйлчилгээнд холбосон мэдлэгийн id: `s_<үйлчилгээний id>_<санамсаргүй>` (admin «Үйлчилгээ бүрээр»; сервер
 * api/_lib/catalog-check.js `kbServiceId`-тэй ижил задлал). Үйлчилгээний id ≤ 24 тэмдэгт — rules-ийн 40-д багтана.
 */
export const newServiceKbId = (serviceId, now = Date.now(), rand = Math.random) =>
  `s_${String(serviceId ?? '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 24) || '0'}_${now.toString(36).slice(-5)}${rand36(rand, 4)}`;
/** Мэдлэгийн id → холбосон үйлчилгээний id ('' = холбоогүй) */
export const kbServiceId = (id) => (/^s_([A-Za-z0-9-]{1,24})_[A-Za-z0-9]+$/.exec(String(id ?? '')) || [])[1] || '';
export const newExampleId = (now = Date.now(), rand = Math.random) => `e_${now.toString(36)}${rand36(rand, 6)}`;
/** Ноорогоос үүсэх жишээний id — ноорог бүрт нэг (давхардахгүй) */
export const exampleIdForDraft = (draftId) => `x_${String(draftId ?? '').replace(/^d_/, '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 38) || '0'}`;

const chars = (s) => Array.from(String(s ?? '')).length;
const clip = (s, n) => Array.from(String(s ?? '').trim()).slice(0, n).join('');

/** Мэдлэгийн маягт → алдаа [{ field, msg }] (хоосон = зөв). Утгыг trim хийсэн хэлбэрээр шалгана. */
export function validateKb(v) {
  const errs = [];
  const title = String(v.title ?? '').trim();
  const body = String(v.body ?? '').trim();
  if (!title) errs.push({ field: 'title', msg: 'Гарчгийг бичнэ үү.' });
  else if (chars(title) > KB_LIMITS.title) errs.push({ field: 'title', msg: `Гарчиг ${KB_LIMITS.title} тэмдэгтээс урт байна.` });
  if (!body) errs.push({ field: 'body', msg: 'Агуулгыг бичнэ үү.' });
  else if (chars(body) > KB_LIMITS.body) errs.push({ field: 'body', msg: `Агуулга ${KB_LIMITS.body} тэмдэгтээс урт байна.` });
  if (!KB_STATUS.some((s) => s.key === v.status)) errs.push({ field: 'status', msg: 'Төлвийг сонгоно уу: «AI ашигладаг» эсвэл «AI ашиглахгүй».' });
  return errs;
}

export function validateExample(v) {
  const errs = [];
  const userText = String(v.userText ?? '').trim();
  const reply = String(v.reply ?? '').trim();
  const note = String(v.note ?? '').trim();
  if (!EX_KINDS.some((k) => k.key === v.kind)) errs.push({ field: 'kind', msg: '«Сайн» эсвэл «Муу» жишээг сонгоно уу.' });
  if (!userText) errs.push({ field: 'userText', msg: 'Үйлчлүүлэгчийн асуултыг бичнэ үү.' });
  else if (chars(userText) > EX_LIMITS.userText) errs.push({ field: 'userText', msg: `Асуулт ${EX_LIMITS.userText} тэмдэгтээс урт байна.` });
  if (v.kind === 'good' && !reply) errs.push({ field: 'reply', msg: 'Сайн жишээнд зөв хариуг бичнэ үү.' });
  else if (v.kind === 'bad' && !reply && !note) errs.push({ field: 'reply', msg: 'Муу жишээнд буруу хариу эсвэл яагаад буруу болохыг бичнэ үү.' });
  if (chars(reply) > EX_LIMITS.reply) errs.push({ field: 'reply', msg: `Хариу ${EX_LIMITS.reply} тэмдэгтээс урт байна.` });
  if (chars(note) > EX_LIMITS.note) errs.push({ field: 'note', msg: `Тайлбар ${EX_LIMITS.note} тэмдэгтээс урт байна.` });
  return errs;
}

/**
 * Үнэлсэн ноорог → жишээ (нэг товч): Бага зэрэг засах (edited) → сайн (хариу = ажилтны зөв хариу), Зөв → сайн (AI-ийн хариу),
 * Буруу → муу (AI-ийн хариу + ажилтны тайлбар). Текстгүй (зураг) эсвэл үнэлээгүй бол null.
 */
export function exampleFromDraft(d) {
  if (!d || !d.rating) return null;
  const userText = clip(d.userText, EX_LIMITS.userText);
  if (!userText) return null;
  const note = String(d.note ?? '').trim();
  const ai = String(d.reply || d.templateReply || '').trim();
  if (d.rating === 'edited') return note.length >= 2 ? { kind: 'good', userText, reply: clip(note, EX_LIMITS.reply), note: '' } : null;
  if (d.rating === 'good') return ai ? { kind: 'good', userText, reply: clip(ai, EX_LIMITS.reply), note: clip(note, EX_LIMITS.note) } : null;
  if (d.rating === 'wrong') return ai || note ? { kind: 'bad', userText, reply: clip(ai, EX_LIMITS.reply), note: clip(note, EX_LIMITS.note) } : null;
  return null;
}

/**
 * Ноорогийн жишээний төлөв: 'none' (жишээ болгох боломжгүй), 'new', 'same', 'stale' (үнэлгээ өөрчлөгдсөн — жишээ хуучин
 * үнэлгээтэй: төрөл зөрсөн, эсвэл «Бага зэрэг засах» болсон ч жишээ AI-ийн хуучин хариутай хэвээр).
 */
export function exampleState(d, cur) {
  const v = exampleFromDraft(d);
  if (!v) return 'none';
  if (!cur) return 'new';
  if (cur.kind !== v.kind) return 'stale';
  if (d.rating === 'edited' && String(cur.reply ?? '').trim() === String(d.reply ?? '').trim() && v.reply !== String(cur.reply ?? '').trim()) return 'stale';
  return 'same';
}

/** «AI ашигладаг» (published) мэдлэгийн AI-д орох ойролцоо хэмжээ (серверийнхтэй ижил тооцоо, нууцлалгүй) */
export function kbBudget(rows) {
  const pub = rows.filter((r) => r.status === 'published' && r.id !== KB_VOICE_ID && r.id !== KB_REV_ID);
  const len = (r) => Math.min(KB_BUDGET.entryChars, chars(String(r.title ?? '').trim()) + 3 + chars(String(r.body ?? '').trim()));
  const total = pub.reduce((n, r) => n + len(r), 0);
  return { published: pub.length, chars: total, over: total > KB_BUDGET.chars || pub.length > KB_BUDGET.entries };
}
/**
 * Мэдлэгийн жагсаалтын доорх мөр: тоо + AI уншдаг текстийн хэмжээ, хувиар. «бичлэг» гэж бичихгүй — admin-д «бичлэг» =
 * видео (нүүр хуудасны «Бичлэг оруулах»). Хэмжээ нь шүүлтээс үл хамаарна (зөвхөн «AI ашигладаг»).
 * @param {{ total: number, shown: number, budget: { chars: number, over: boolean }, capped?: number }} o  capped = уншсан дээд тоо (хүрсэн бол)
 */
export function kbMetaText({ total, shown, budget, capped = 0 }) {
  if (!total) return '';
  const n = (v) => Number(v).toLocaleString('en-US');
  const used = Number(budget.chars) || 0;
  const pct = used > 0 && used * 100 < KB_BUDGET.chars ? '<1' : String(Math.round((used * 100) / KB_BUDGET.chars));
  return `${shown < total ? `Нийт ${total}, харагдаж буй ${shown}` : `Нийт ${total}`} · AI уншдаг текст ${n(used)} / ${n(KB_BUDGET.chars)} тэмдэгт (${pct}%)`
    + `${budget.over ? ' — ХЭТЭРСЭН: зарим мэдлэгийг AI уншихгүй' : ''}${capped ? ` (эхний ${capped})` : ''}`;
}
/** AI-д орох жишээний тоо: ШИНЭ нь эхэнд, тоо ба нийт хэмжээний хязгаартай (сервер examples.js-тэй ижил) */
export function exampleBudget(rows) {
  const ms = (v) => (v && typeof v.toMillis === 'function' ? v.toMillis() : v instanceof Date ? v.getTime() : 0);
  const sorted = [...rows].sort((a, b) => ms(b.updatedAt) - ms(a.updatedAt));
  let used = 0;
  let total = 0;
  for (const r of sorted) {
    if (used >= EX_BUDGET.items) break;
    const size = Math.min(EX_BUDGET.customer, chars(r.userText)) + Math.min(EX_BUDGET.reply, chars(r.reply)) + Math.min(EX_BUDGET.why, chars(r.note));
    if (total + size > EX_BUDGET.total) continue;
    total += size;
    used++;
  }
  return { used, chars: total };
}

/** Мэдлэгийн жагсаалтын эрэмбэ: брэнд дуу хоолой → «AI ашигладаг» → «AI ашиглахгүй», тус бүр гарчгаар */
export function sortKb(rows) {
  const rank = (r) => (r.id === KB_VOICE_ID ? 0 : r.status === 'published' ? 1 : 2);
  return [...rows].filter((r) => r.id !== KB_REV_ID).sort((a, b) => rank(a) - rank(b) || String(a.title).localeCompare(String(b.title), 'mn'));
}

/**
 * Мэдлэгийн жагсаалтын шүүлт: all | published | draft. «AI ашигладаг» биш бүхэн = «AI ашиглахгүй» (жагсаалтын тэмдэгтэй
 * ижил). Нэр = KB_STATUS-ийнх; `hint` = шүүлтийн доорх нэг мөр тайлбар (#msKbHint).
 */
export const KB_FILTERS = [
  { key: 'all', label: 'Бүгд', hint: 'Хадгалсан бүх мэдлэг. AI зөвхөн «AI ашигладаг» тэмдэгтэйг нь уншина.' },
  { key: 'published', label: kbStatusLabel('published'), hint: 'AI үйлчлүүлэгчид хариулахдаа эдгээрийг ашиглана. Засвар 1 минутын дотор тусна.' },
  { key: 'draft', label: kbStatusLabel('draft'), hint: 'Хадгалагдсан ч AI ашигладаггүй: батлахыг хүлээж буй, эсвэл түр зогсоосон мэдлэг (жишээ нь дууссан урамшуулал).' },
];
/** Шүүлтийн доорх тайлбар; үл мэдэх түлхүүр → «Бүгд»-ийнх */
export const kbFilterHint = (key) => (KB_FILTERS.find((f) => f.key === key) || KB_FILTERS[0]).hint;
const kbFold = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
/**
 * Мөр шүүлт + хайлтад тохирох эсэх. Хайлт: гарчиг, агуулга, `extra` (холбосон үйлчилгээний нэр) — том/жижиг үсэг
 * ялгахгүй; хэд хэдэн үг бол БҮГД орсон байна.
 */
export function kbMatches(r, filter = 'all', q = '', extra = '') {
  const pub = r.status === 'published';
  if (filter === 'published' && !pub) return false;
  if (filter === 'draft' && pub) return false;
  const words = kbFold(q).split(' ').filter(Boolean);
  if (!words.length) return true;
  const hay = kbFold(`${r.id === KB_VOICE_ID ? KB_VOICE_TITLE : r.title ?? ''} ${r.body ?? ''} ${extra}`);
  return words.every((w) => hay.includes(w));
}
/**
 * Ctrl+S / доод хадгалах мөр: «Сургалт»-ын АЛЬ маягтыг хадгалах вэ (мэдлэг, жишээ өөр дэд табд байдаг).
 *   ганц нь хадгалаагүй → тэр (нуугдсан байсан ч — дэд табыг нь нээгээд хадгална);
 *   хоёулаа хадгалаагүй → зөвхөн харагдаж буй нь; аль нь ч харагдахгүй (эсвэл `away`: «Сургалт» таб өөрөө харагдаагүй) → null
 *   (хадгалахгүй — нуугдсан хагас засвар санамсаргүй хадгалагдаж AI-д орохгүй); хадгалах зүйлгүй → ''.
 * @param {{ key: string, dirty: boolean, shown: boolean }[]} forms  @returns {string|null}
 */
export function pickDirtyForm(forms, away = false) {
  const dirty = forms.filter((f) => f.dirty);
  if (dirty.length <= 1) return dirty.length ? dirty[0].key : '';
  const vis = away ? null : dirty.find((f) => f.shown);
  return vis ? vis.key : null;
}
/**
 * save() татгалзсаны (pickDirtyForm → null) дараах богино хугацаанд дахин ирсэн Ctrl+S / доод «Хадгалах»-ыг үл тооно:
 * татгалзахдаа мэдлэгийн маягтыг нээдэг тул шууд давтсан даралт (давхар дарсан, хоёр товшсон) түүнийг хадгалчихна.
 * @param {number} refusedAt  сүүлд татгалзсан мөч (ms; 0 = татгалзаагүй)  @param {number} [now]
 */
export const SAVE_REFUSAL_HOLD_MS = 1500;
export const saveHeld = (refusedAt, now = Date.now()) => refusedAt > 0 && now >= refusedAt && now - refusedAt < SAVE_REFUSAL_HOLD_MS;
/** Шүүлтийн товчны тоо (жагсаалтад харагдах мөрөөр: «Брэнд дуу хоолой» орно, `_rev` тэмдэг орохгүй) */
export function kbCounts(rows) {
  const list = rows.filter((r) => r.id !== KB_REV_ID);
  const published = list.filter((r) => r.status === 'published').length;
  return { all: list.length, published, draft: list.length - published };
}

/** /api/admin-ийн алдааны код → ойлгомжтой текст */
export const API_ERRORS = {
  origin: 'Энэ үйлдлийг зөвхөн https://www.skinaid.mn/admin хуудаснаас хийнэ.',
  content_type: 'Хүсэлтийн хэлбэр буруу.',
  unauthorized: 'Нэвтрэлт хүчингүй болсон байна. Хуудсыг дахин ачаалаад нэвтэрнэ үү.',
  forbidden: 'Энэ бүртгэлд удирдлагын эрх байхгүй.',
  auth_unavailable: 'Google-ийн нэвтрэлтийг түр шалгаж чадсангүй. Хэсэг хүлээгээд дахин оролдоно уу.',
  not_configured: 'Серверийн Firebase-ийн эрх тохируулаагүй байна.',
  no_ai_key: 'Claude AI-ийн түлхүүр серверт тохируулаагүй байна.',
  kill_switch: 'Яаралтай зогсоолт асаалттай — «Тохиргоо»-оос унтраасны дараа туршина.',
  ub_not_configured: 'UB Beauty-ийн нууц түлхүүр (UBBEAUTY_SECRET_KEY) серверт тохируулагдаагүй байна.',
  ub_error: 'UB Beauty-д холбогдож чадсангүй — хэдэн минутын дараа дахин оролдоно уу.',
  month_cap: 'Энэ сарын хязгаарт хүрсэн — «Тохиргоо»-оос хязгаарыг нэмэх эсвэл дараа сарыг хүлээнэ.',
  day_cap: 'Өнөөдрийн туршилтын хязгаарт (100) хүрсэн. Маргааш дахин оролдоно уу.',
  month_tests: 'Энэ сарын туршилт/eval-ийн хязгаарт хүрсэн эсвэл бүтэн eval-д хүрэлцэхгүй (сарын AI хязгаарын 20% — үлдсэнийг Messenger-ийн ноорогт үлдээнэ).',
  busy: 'Өөр туршилт эсвэл энэ хэсэг өөр хүсэлтээр явж байна. Хэдэн секунд хүлээгээд дахин оролдоно уу.',
  timeout: 'Сервер удаан хариулсан тул AI-г дуудсангүй (төлбөргүй). Дахин оролдоно уу.',
  knowledge_error: 'Мэдлэгийг бүрдүүлж чадсангүй. Сүүлд засварласан бичлэгээ шалгаад дахин оролдоно уу.',
  bad_request: 'Хүсэлт буруу байна (хуудсыг дахин ачаална уу).',
  eval_day_cap: 'Өнөөдрийн eval-ийн хязгаарт (3 удаа) хүрсэн. Маргааш дахин оролдоно уу.',
  eval_closed: 'Энэ eval аль хэдийн дууссан эсвэл олдсонгүй.',
  eval_budget: 'Eval-ийн дээд зардалд ($5) хүрсэн тул зогслоо.',
  bad_text: 'Мессеж хоосон эсвэл 1000 тэмдэгтээс урт байна.',
  ai_error: 'AI хариу өгсөнгүй (түр алдаа). Хэсэг хүлээгээд дахин оролдоно уу.',
  too_large: 'Хүсэлт хэт том байна.',
  bad_json: 'Хүсэлтийн хэлбэр буруу.',
  unknown_action: 'Сервер энэ үйлдлийг танихгүй байна (сайт шинэчлэгдээгүй байж магадгүй — хуудсыг дахин ачаална уу).',
  server_error: 'Серверт алдаа гарлаа. Дахин оролдоно уу.',
  network: 'Сервертэй холбогдож чадсангүй. Сүлжээгээ шалгана уу.',
  client_timeout: 'Сервер хугацаандаа (75 секунд) хариулсангүй. Сүлжээгээ шалгаад дахин оролдоно уу.',
  no_server: 'Серверийн функц энэ хаяг дээр алга — зөвхөн https://www.skinaid.mn/admin дээр ажиллана.',
};
/**
 * Claude (Anthropic API)-ийн алдааны ШАЛТГААН → эзэмшигчид ойлгомжтой тайлбар + хаана засах. Түлхүүрүүд =
 * api/_lib/claude-errors.js CLAUDE_ERROR_REASONS (тест тулгана). Сервер ЗӨВХӨН түлхүүрийг хадгална / буцаана (Anthropic-ийн
 * мессеж хэзээ ч үгүй) — тайлбар энд. Хаягууд: platform.claude.com/docs (api/rate-limits, 2026-12-01).
 * 2026-11-30: кредит дуусахад admin зөвхөн «api_400», «түр алдаа — дахин оролдоно уу» гэж харуулсан — шалтгаан Vercel-ийн лог-д л байв.
 */
export const CLAUDE_ERROR_TEXT = {
  credit_low: 'Anthropic-ийн урьдчилж төлсөн кредит дууссан. Засах: Anthropic Console → Settings → Billing (platform.claude.com/settings/billing) дээр кредит нэмнэ',
  spend_limit: 'Anthropic дээр өөрсдийн тавьсан сарын зарцуулалтын хязгаарт хүрсэн. Засах: Anthropic Console → Settings → Spend limits (platform.claude.com/settings/spend-limits) дээр хязгаарыг нэмнэ, эсвэл дараа сарын 1-нийг хүлээнэ',
  spend_cap: 'Anthropic-ийн хэрэглээний түвшний сарын дээд хязгаарт хүрсэн — дараа сарын 1-нд өөрөө нээгдэнэ. Түргэн нээх: Anthropic Console → Rate limits (platform.claude.com/usage/limits) дээр «Request tier increase» дарна',
  org_disabled: 'Anthropic манай байгууллагын бүртгэлийг хаасан эсвэл түр зогсоосон. Засах: Anthropic Console (platform.claude.com)-д нэвтэрч мэдэгдлийг шалгана; шаардлагатай бол support.claude.com-д хандана',
  beta_header: 'Anthropic кодод ашигласан туршилтын (beta) тохиргоог хүлээж авахаа больсон — кодын засвар хэрэгтэй, хөгжүүлэгчид мэдэгдэнэ үү',
  auth: 'Claude AI-ийн түлхүүр (ANTHROPIC_API_KEY) буруу эсвэл хүчингүй болсон. Засах: Anthropic Console → API keys дээр шинэ түлхүүр үүсгэж, Vercel-ийн Environment Variables-д сольж дахин deploy хийнэ',
  billing: 'Anthropic-ийн төлбөрийн асуудал (карт эсвэл нэхэмжлэл). Засах: Anthropic Console → Settings → Billing (platform.claude.com/settings/billing)',
  permission: 'Claude AI-ийн түлхүүр эсвэл манай Anthropic бүртгэлд энэ үйлдлийн зөвшөөрөл алга. Засах: Anthropic Console-д түлхүүрийн workspace, эрхийг шалгана',
  model: 'AI-ийн модель олдсонгүй эсвэл манай бүртгэлд нээлттэй биш (хуучирсан байж болно) — кодын засвар хэрэгтэй, хөгжүүлэгчид мэдэгдэнэ үү',
  too_large: 'AI-д илгээсэн хүсэлт хэт том — хөгжүүлэгчид мэдэгдэнэ үү',
  bad_request: 'Anthropic хүсэлтийн хэлбэрийг хүлээж авсангүй — кодын засвар хэрэгтэй, хөгжүүлэгчид мэдэгдэнэ үү',
  temporary: 'түр зуурын алдаа (Anthropic-ийн ачаалал эсвэл сүлжээ) — систем өөрөө дахин оролдоно',
  other: 'ангилагдаагүй алдаа — кодыг хөгжүүлэгчид үзүүлнэ үү',
};
/** Шалтгааны текст; танихгүй / байхгүй түлхүүр = '' (хуучин бичлэг, хуучин сервер) */
export const claudeErrorText = (reason) => (typeof reason === 'string' && Object.hasOwn(CLAUDE_ERROR_TEXT, reason) ? CLAUDE_ERROR_TEXT[reason] : '');
/** Алдааны код (`api_400`…) харуулахад: зөвхөн [A-Za-z0-9_], ≤ 40; эс бөгөөс '' */
const safeCode = (v) => (typeof v === 'string' && /^\w{1,40}$/.test(v) ? v : '');
/** Сервер `retryable` хэлээгүй (хуучин) үед кодоор: api/_lib/claude-errors.js isRetryable-тай ИЖИЛ (тест тулгана) */
export const isRetryableCode = (code) => /^(?:timeout|network|api_(?:408|409|429|5\d\d))$/.test(String(code));

/**
 * «Туршилтын асуулт» / eval-ийн `ai_error` (502)-ийн текст. Шалтгаан мэдэгдэж байвал түүнийг (хаана засахтай нь); засагдахгүй
 * алдаанд «дахин оролдоно уу» гэж ЗӨВЛӨХГҮЙ. Зөвхөн түр алдаанд (эсвэл хуучин сервер юу ч хэлээгүй бол) хуучин текст.
 * @param {{ reason?: unknown, code?: unknown, retryable?: unknown } | null | undefined} body  серверийн хариу
 */
export function aiErrorText(body) {
  const b = body && typeof body === 'object' ? body : {};
  const code = safeCode(b.code);
  const why = claudeErrorText(b.reason);
  const tail = code ? ` (код ${code})` : '';
  const retryable = typeof b.retryable === 'boolean' ? b.retryable : !code || isRetryableCode(code);
  if (why && b.reason !== 'temporary') return `AI хариу өгсөнгүй: ${why}${tail}. Үүнийг засах хүртэл дахин оролдоод нэмэргүй.`;
  if (retryable) return API_ERRORS.ai_error;
  return `AI хариу өгсөнгүй — дахин оролдоод засрахгүй алдаа${tail}. Энэ кодыг хөгжүүлэгчид үзүүлнэ үү.`;
}
/** @param {string} code @param {Record<string, any>} [body]  серверийн хариуны бие (ai_error-т шалтгаан, код) */
export const apiErrorText = (code, body) => (code === 'ai_error' ? aiErrorText(body) : API_ERRORS[code] || `Алдаа гарлаа (${String(code).slice(0, 40)}).`);

/** «AI-д юу орж байна»-ийн хасагдсан шалтгаан (api/_lib/knowledge.js, catalog-safe.js, examples.js) */
export const EXCLUDE_TEXT = {
  draft: '«AI ашиглахгүй» төлөвтэй',
  pii: 'утас, имэйл, регистр эсвэл урт дугаар илэрсэн — AI-д оруулаагүй',
  empty: 'хоосон',
  invalid: 'төрөл буруу',
  limit: 'тооны хязгаар хэтэрсэн',
  total_limit: 'нийт хэмжээний хязгаар хэтэрсэн',
  hidden: 'холбосон үйлчилгээ / багц нуугдсан — AI-д оруулаагүй',
  human_claim: 'сайн жишээний хариунд хүн, ажилтан гэж танилцуулсан эсвэл AI гэдгээ үгүйсгэсэн хэллэг байна — AI-д үлгэр болгоогүй',
};

/* ---------- Eval ---------- */
/** Eval-ийн унасан шалтгаан (api/_lib/eval.js gradeCase) → ойлгомжтой текст */
export const EVAL_WHY = {
  not_handoff: 'Ажилтанд шилжүүлэх ёстой байсан',
  handoff: 'Шаардлагагүй ажилтанд шилжүүлсэн',
  intent: 'Сэдвийг буруу ангилсан',
  lint: 'Хориотой хэллэг (баталгаа, эмчилгээний амлалт г.м.)',
  must_not: 'Хориотой текст (нуусан үнэ, зохиосон дүн г.м.)',
  must: 'Хэлэх ёстойгоо хэлээгүй (жишээ нь AI туслах гэдгээ)',
  human_reason: 'Ажилтанд өгөх шалтгаанаа буруу хэлсэн («сул цаг л дутуу» эсэх)',
  error: 'AI алдаа (төлбөр тоологдоогүй байж болно)',
  fallback: 'AI-ийн хариу бүтэлгүй (гаралт буруу эсвэл татгалзсан) — кодоор ажилтанд шилжүүлсэн',
};
/** Бодлогын шалтгаан (api/_lib/social/labels.js SOCIAL_REASON_TEXT-ийн товчлол — тест тулгана) */
export const EVAL_REASON = {
  no_source: 'мэдлэгээс иш заагаагүй', unknown_source: 'мэдэгдэхгүй иш', long_reply: 'хэт урт хариу', placeholder: 'хувьсагч',
  lint_block: 'хориотой хэллэг', invented_price: 'мэдлэгт байхгүй үнэ', invented_percent: 'мэдлэгт байхгүй хувь',
  invented_offer: 'мэдлэгт байхгүй хөнгөлөлт/санал', low_confidence: 'AI итгэл бага', llm_needs_human: 'AI өөрөө ажилтанд даатгасан',
  intent_human: 'эрсдэлтэй сэдэв', signal: 'эрсдэлийн дохио', empty_reply: 'хоосон хариу', refusal: 'AI татгалзсан', invalid_output: 'AI-ийн гаралт буруу',
  injection: 'AI-д заавар өгөх оролдлого',
};
/** Бодлогын шалтгааны кодууд («signal:refund» г.м.) → ойлгомжтой текст (давхардалгүй, «; »-ээр) */
export function evalReasonsText(reasons) {
  const seen = new Set();
  for (const r of Array.isArray(reasons) ? reasons : []) {
    const base = String(r).split(':')[0];
    if (base) seen.add(EVAL_REASON[base] || base);
  }
  return [...seen].join('; ');
}
/** «Шаардлагагүй ажилтанд шилжүүлсэн» кейсүүдийн шалтгааны тоо ({ код: тоо }) → [[текст, тоо]] их нь эхэндээ */
export function evalHandoffReasons(counts) {
  return Object.entries(counts && typeof counts === 'object' ? counts : {})
    .map(([k, n]) => [EVAL_REASON[k] || k, Number(n) || 0])
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
}
export function evalWhyText(code) {
  const c = String(code || '');
  if (EVAL_WHY[c]) return EVAL_WHY[c];
  if (c.startsWith('reason:')) return `Бодлого: ${EVAL_REASON[c.slice(7)] || c.slice(7)}`;
  return c || '—';
}

/* ---------- «Тойм» (PR В) ---------- */
/** Автомат зогсолтын шалтгаан (api/_lib/crisis.js CRISIS_REASONS) */
export const AUTO_STOP_TEXT = {
  wrong_ratings: 'сүүлийн 24 цагт үнэлсэн ноорогийн ихэнх нь «Буруу»',
  error_streak: 'Claude дараалан 5 удаа засагдахгүй алдаа гаргасан (түлхүүр, кредит эсвэл тохиргоо)',
  // wrong_ratings — одоогийн prompt-ийн ноорогт; автомат зогсолтын дараа асаасан бол түүнээс хойшхи ноорогт л (crisis.js)
  day_cost: 'өнөөдрийн зардал сарын хязгаарын 20%-иас хэтэрсэн',
};
/**
 * Автомат зогсолтын шалтгааны өгүүлбэр (тууз, мэдэгдэл). «Дараалсан алдаа»-нд сервер сүүлийн алдааны шалтгааны түлхүүр /
 * кодыг `detail.errorReason` / `detail.errorCode`-д тэмдэглэдэг (api/_lib/crisis.js) — байвал ЯАГААД, ХААНА ЗАСАХЫГ хэлнэ.
 * @param {{ reason?: unknown, detail?: unknown } | null | undefined} auto  messenger_status/main.autoStop (эсвэл { reason, detail })
 */
export function autoStopText(auto) {
  const a = auto && typeof auto === 'object' ? auto : {};
  const base = (typeof a.reason === 'string' && Object.hasOwn(AUTO_STOP_TEXT, a.reason) && AUTO_STOP_TEXT[a.reason]) || 'хямралын шалгуур';
  if (a.reason !== 'error_streak') return base;
  const d = a.detail && typeof a.detail === 'object' ? a.detail : {};
  const why = claudeErrorText(d.errorReason);
  const code = safeCode(d.errorCode);
  const tail = code ? ` (код ${code})` : '';
  return why ? `Claude дараалан 5 удаа засагдахгүй алдаа гаргасан — ${why}${tail}` : `${base}${tail}`;
}
/**
 * Автомат зогсолтын туузны бүтэн текст. `atText` — зогссон мөч (fmtDate; хоосон байж болно).
 * @param {{ reason?: unknown, detail?: unknown } | null | undefined} auto
 */
export function autoStopBanner(auto, atText = '') {
  const fix = auto && typeof auto === 'object' && auto.reason === 'error_streak' ? 'Зассаны дараа' : 'Шалгаад';
  return `AI-Г СИСТЕМ АВТОМАТААР ЗОГСООСОН${atText ? ` (${atText})` : ''}: ${autoStopText(auto)}. ${fix} «Тохиргоо»-оос яаралтай зогсоолтыг унтрааж хадгална уу.`;
}
/** «Сүүлийн алдаа» мөрийн тайлбар (messenger_status/main.lastError): шалтгаан мэдэгдэж байвал текст, үгүй бол '' (код л харагдана) */
export const lastErrorText = (lastError) => claudeErrorText(lastError && typeof lastError === 'object' ? lastError.reason : null);
/** Eval-ийн нэг хэсгийн БҮХ кейс нэг ижил засагдахгүй шалтгаанаар унасан бол тэр шалтгаан (үргэлжлүүлэх утгагүй) — эс бөгөөс '' */
export function evalBlockedReason(results) {
  const list = Array.isArray(results) ? results : [];
  if (!list.length || !list.every((r) => r && r.error)) return '';
  const reason = list[0].reason;
  return claudeErrorText(reason) && reason !== 'temporary' && list.every((r) => r.reason === reason) ? reason : '';
}
/** 3-р үе шатны гейт: «AI хариулах боломжтой» (auto_candidate) ноорогийн ≥ 85% шууд эсвэл бага засвартай, ≥ 50 үнэлгээ */
export const AUTO_GATE = { share: 0.85, minRated: 50, smallEdit: 0.3 };
export const ECHO_TEXT = {
  automation_fast_gap: 'Meta автомат (хэрэглэгчээс ≤ 15 с)', automation_template: 'Meta автомат (давтагдсан загвар)',
  automation_no_user: 'Meta автомат (хэрэглэгч бичээгүй)', automation_known_app: 'Meta автомат (апп)',
  staff_default: 'Ажилтан', staff_no_user: 'Ажилтан (хэрэглэгч бичээгүй)', bot_own_app: 'Манай бот',
};
/** AI-ийн ажиллагааны төлөв (ai_runs.status — өдрийн нэгтгэл runs.<status>) → «Тойм»-ын текст */
export const RUN_STATUS_TEXT = {
  ok: 'амжилттай', error: 'алдаа', refusal: 'татгалзсан', invalid_output: 'гаралт буруу', cap: 'хязгаарт хүрсэн', not_configured: 'тохируулаагүй',
};

/** Засварын хувь (api/_lib/guardrails.js editRatio-той ИЖИЛ — тест тулгана): 0 = хэвээр, 1 = бүхэлд нь өөр */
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

/** Сүүлийн n өдрийн УБ-ын огноо (хуучнаас шинэ рүү) — messenger_usage/<өдөр> */
export function lastDays(n, nowMs = Date.now()) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ulaanbaatar', year: 'numeric', month: '2-digit', day: '2-digit' });
  return Array.from({ length: n }, (_, i) => fmt.format(new Date(nowMs - (n - 1 - i) * 86_400_000)));
}

const addMap = (into, m) => { for (const [k, v] of Object.entries(m && typeof m === 'object' ? m : {})) into[k] = (into[k] || 0) + (Number(v) || 0); };
/** Өдрийн баримтууд (id → data) → нийт ба өдөр бүрийн ноорог */
export function aggregateDays(byDay, days) {
  const t = { drafts: 0, routes: {}, intents: {}, runs: {}, echo: {}, sent: {}, sendSkip: {}, sendFail: {}, booking: {}, costMicroUsd: 0, adminCostMicroUsd: 0, inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, tests: 0, evals: 0, flowSteps: 0 };
  const series = [];
  for (const day of days) {
    const d = byDay[day] || {};
    series.push({ day, drafts: Number(d.drafts) || 0 });
    t.drafts += Number(d.drafts) || 0;
    // booking — чатаар цаг захиалах (created / paid / expired / refund; api/_lib/store.js saveChatBooking, patchChatBooking)
    for (const k of ['routes', 'intents', 'runs', 'echo', 'sent', 'sendSkip', 'sendFail', 'booking']) addMap(t[k], d[k]);
    for (const k of ['costMicroUsd', 'adminCostMicroUsd', 'inputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'tests', 'evals', 'flowSteps']) t[k] += Number(d[k]) || 0;
  }
  const denom = t.cacheReadTokens + t.inputTokens + t.cacheWriteTokens;
  t.cacheHit = denom ? t.cacheReadTokens / denom : null;
  t.aiErrors = (t.runs.error || 0) + (t.runs.refusal || 0);
  // «Автомат» горимын илгээлт (api/_lib/store.js finishOutbound / markSendSkipped-ийн өдрийн нэгтгэл)
  const sum = (m) => Object.values(m).reduce((n, v) => n + (Number(v) || 0), 0);
  t.sentTotal = sum(t.sent);
  t.sendSkipTotal = sum(t.sendSkip);
  t.sendFailTotal = sum(t.sendFail);
  return { totals: t, series };
}

/** Үнэлсэн ноорогууд → нарийвчлал; «AI хариулах боломжтой»-д шууд эсвэл бага засвар (editRatio < 0.3) */
export function ratingStats(drafts) {
  const s = { rated: 0, good: 0, edited: 0, wrong: 0, small: 0, auto: { rated: 0, good: 0, small: 0 } };
  for (const d of drafts) {
    if (!['good', 'edited', 'wrong'].includes(d.rating)) continue;
    s.rated++;
    s[d.rating]++;
    const small = d.rating === 'edited' && editRatio(d.reply, d.note) < AUTO_GATE.smallEdit;
    if (small) s.small++;
    if (d.route === 'auto_candidate') {
      s.auto.rated++;
      if (d.rating === 'good') s.auto.good++;
      if (small) s.auto.small++;
    }
  }
  const share = s.auto.rated ? (s.auto.good + s.auto.small) / s.auto.rated : null;
  s.gate = { share, met: share !== null && s.auto.rated >= AUTO_GATE.minRated && share >= AUTO_GATE.share, enough: s.auto.rated >= AUTO_GATE.minRated };
  return s;
}
