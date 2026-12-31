/* ==========================================================================
   SKIN AID admin — Онлайн үзлэг: цэвэр хэсэг (I/O-гүй, импортгүй — tools/test/consult-admin.test.mjs шууд ачаална).
   Серверийн кодуудыг монгол тайлбар болгоно. Тайлбар бүр эзэмшигчид (хөгжүүлэгч биш) ойлгомжтой байх ёстой.
   ========================================================================== */
/** Жагсаалтын ӨӨРИЙН түлхүүр л («constructor», «toString» зэрэг өвлөгдсөн шинж чанар руу орохгүй) */
const own = (map, key) => (typeof key === 'string' && Object.prototype.hasOwnProperty.call(map, key) ? map[key] : '');

/** Серверийн алдааны код → тайлбар */
export const ERR = {
  unauthorized: 'Нэвтрэлт дууссан байна. Хуудсыг дахин ачаалаад нэвтэрнэ үү.',
  forbidden: 'Энэ бүртгэлд удирдлагын эрх байхгүй.',
  auth_unavailable: 'Нэвтрэлтийг шалгаж чадсангүй. Түр хүлээгээд дахин оролдоно уу.',
  not_configured: 'Vercel дээрх тохиргоо дутуу байна — «1. Бэлтгэл» хэсгийг үзнэ үү.',
  not_connected: 'Google холбогдоогүй байна. Эхлээд «Google холбох» дарна уу.',
  reconnect: 'Google-ийн зөвшөөрөл хүчингүй болсон байна. «Дахин холбох» дарна уу.',
  google_unreachable: 'Google-тэй холбогдож чадсангүй. Түр хүлээгээд дахин оролдоно уу.',
  google_error: 'Google хүсэлтийг хүлээж авсангүй.',
  store_error: 'Мэдээллийн сантай холбогдож чадсангүй. Түр хүлээгээд дахин оролдоно уу.',
  too_many: 'Нэг цагт илгээх захидал, туршилтын тоо дууссан. Нэг цагийн дараа дахин оролдоно уу.',
  bad_emails: 'И-мэйл хаягаа шалгана уу (жишээ: ner@gmail.com).',
  not_found: 'Энэ бүртгэл алга — устсан байж болзошгүй. «Дахин ачаалах» дарж жагсаалтыг шинэчилнэ үү.',
  conflict: 'Тохиргоо таныг уншсанаас хойш өөрчлөгдсөн байна (өөр цонхноос, өөр хүн, эсвэл таны өмнөх хадгалалт хариу ирээгүй ч хадгалагдсан) — энэ удаагийнх хадгалагдсангүй. «Дахин ачаалах» дарж одоогийн утгыг хараад, шаардлагатай бол дахин засна уу.',
  not_open: 'Бүх үйлчлүүлэгчид нээхэд дутуу зүйл байна.',
  not_ready: 'Зургийн хадгалах сан холбогдоогүй тул асуумж ажиллахгүй байна — «1. Бэлтгэл» хэсгийг үзнэ үү.',
  bad_settings: 'Тохиргооны утга буруу байна. Тэмдэглэсэн талбарыг шалгана уу.',
  bad_email: 'И-мэйл хаяг буруу байна (жишээ: ner@gmail.com).',
  sender_email: 'Энэ бол урилга ИЛГЭЭДЭГ хаяг. Эмчийн өөрийнх нь Google хаягийг бичнэ үү.',
  dup_email: 'Энэ хаягийг өөр эмчид бичсэн байна. Эмч бүрд өөрийнх нь хаягийг бичнэ үү.',
  doctor_changed: 'Захидал илгээгээгүй: энэ эмчийн хаяг өөрчлөгдсөн, эсвэл эмч аль хэдийн нэвтэрсэн байна. «Дахин ачаалах» дарж шалгана уу.',
  closed: 'Энэ үзлэг цуцлагдсан, төлөгдөөгүй эсвэл цаг нь өнгөрсөн тул энэ үйлдлийг хийх боломжгүй.',
  changed: 'Энэ хооронд тохиргоо өөрчлөгдсөн байна. «Дахин ачаалах» дарж дахин оролдоно уу.',
  busy: 'Энэ үзлэг дээр өөр ажил явж байна. Түр хүлээгээд (2 минут хүртэл) дахин оролдоно уу.',
  too_soon: 'Урилгыг дөнгөж сая дахин илгээсэн. Нэг минутын дараа оролдоно уу.',
  no_server: 'Энэ хаяг дээр сервер ажиллахгүй байна (www.skinaid.mn/admin дээр нээнэ үү).',
  server_error: 'Серверийн алдаа гарлаа. Түр хүлээгээд дахин оролдоно уу.',
  network: 'Сүлжээний алдаа. Интернэт холболтоо шалгана уу.',
  client_timeout: 'Хариу ирсэнгүй. Түр хүлээгээд дахин оролдоно уу.',
};
/** Google-ийн алдааны богино код → юу хийх вэ */
export const GOOGLE_REASON = {
  accessNotConfigured: 'Google Cloud төсөлд Calendar эсвэл Gmail API идэвхжээгүй байна — идэвхжүүлээд дахин оролдоно уу.',
  insufficientPermissions: 'Зөвшөөрөл дутуу байна — «Дахин холбох» дарж хоёр зөвшөөрлийг хоёуланг нь чагтална уу.',
  authError: 'Google зөвшөөрлийг хүлээж авсангүй — «Дахин холбох» дарж хоёр зөвшөөрлийг хоёуланг нь чагтална уу.',
  PERMISSION_DENIED: 'Google зөвшөөрсөнгүй. Google Cloud төсөлд Calendar, Gmail API идэвхжсэн эсэхийг шалгаад, «Дахин холбох» дарж хоёр зөвшөөрлийг хоёуланг нь чагтална уу.',
  invalid: 'Google энэ хаягаар Meet холбоостой урилга үүсгэхийг хүлээж авсангүй. Энэ үр дүнг хөгжүүлэгчид мэдэгдэнэ үү.',
  invalid_client: 'Google-ийн client ID эсвэл client secret буруу байна (Vercel-ийн утгыг шалгана уу).',
  backendError: 'Google-ийн талд түр алдаа гарлаа. Түр хүлээгээд дахин оролдоно уу.',
  internalError: 'Google-ийн талд түр алдаа гарлаа. Түр хүлээгээд дахин оролдоно уу.',
  rateLimitExceeded: 'Google-ийн хязгаарт хүрлээ. Түр хүлээгээд дахин оролдоно уу.',
  userRateLimitExceeded: 'Google-ийн хязгаарт хүрлээ. Түр хүлээгээд дахин оролдоно уу.',
  quotaExceeded: 'Google-ийн өдрийн хязгаарт хүрлээ. Маргааш дахин оролдоно уу.',
  dailyLimitExceeded: 'Google-ийн өдрийн хязгаарт хүрлээ. Маргааш дахин оролдоно уу.',
};
/** Google-ээс буцаж ирэхэд хаягт ирэх `?google=<код>` (api/_lib/consult/google-callback.js CALLBACK_RESULTS) → тайлбар */
export const GOOGLE_RESULT = {
  ok: 'Google холбогдлоо. Одоо туршилтын урилга илгээж шалгана уу.',
  denied: 'Зөвшөөрөл өгөөгүй тул холбогдсонгүй.',
  google: 'Google алдаа буцаалаа. Дахин оролдоно уу.',
  not_configured: 'Vercel дээрх тохиргоо дутуу байна — «1. Бэлтгэл» хэсгийг үзнэ үү.',
  bad_state: 'Холболтын хүсэлт хүчингүй байна. Холбох товчийг дахин дарна уу.',
  expired: 'Холболтын хүсэлтийн хугацаа (10 минут) дууссан. Холбох товчийг дахин дарна уу.',
  browser: 'Холболтыг эхлүүлсэн хөтөч дээрээ дуусгана. Холбох товчийг дахин дарна уу.',
  bad_code: 'Google-ээс ирсэн хариу буруу байна. Холбох товчийг дахин дарна уу.',
  used: 'Энэ холболтын хүсэлтийг аль хэдийн ашигласан. Холбох товчийг дахин дарна уу.',
  store: 'Мэдээллийн санд хадгалж чадсангүй. Дахин оролдоно уу.',
  client: 'Google-ийн client ID эсвэл client secret буруу байна (Vercel-ийн утгыг шалгана уу).',
  exchange: 'Google-ээс зөвшөөрлийг авч чадсангүй. Дахин оролдоно уу.',
  identity: 'Холбосон хаягийг таньж чадсангүй. Дахин оролдоно уу.',
  wrong_account: 'Өөр Google хаягаар зөвшөөрөл өгсөн байна. Зөвхөн sales.skinaid@gmail.com хаягаар холбоно — дахин оролдож, энэ хаягаа сонгоно уу.',
  no_refresh: 'Google урт хугацааны зөвшөөрөл олгосонгүй. Дахин оролдоно уу.',
  scopes: 'Хоёр зөвшөөрлийн аль нэгийг чагтлаагүй байна. Дахин холбож, хоёуланг нь чагтална уу.',
  error: 'Алдаа гарлаа. Дахин оролдоно уу.',
};
/** «1. Бэлтгэл»-ийн мөрүүд: [серверийн түлхүүр, нэр, дутуу үед хэлэх тайлбар, энэгүйгээр урилга явдаг эсэх] */
export const CONFIG_ROWS = [
  ['clientId', 'Google-ийн client ID', 'дутуу: GOOGLE_OAUTH_CLIENT_ID'],
  ['clientSecret', 'Google-ийн client secret', 'дутуу: GOOGLE_OAUTH_CLIENT_SECRET'],
  ['tokenKey', 'Нууцлалын түлхүүр (санамсаргүй 32+ тэмдэгт)', 'дутуу: CONSULT_TOKEN_KEY'],
  ['serverAuth', 'Серверийн мэдээллийн сангийн эрх', 'дутуу — Messenger AI-д ашигладаг серверийн эрх; хөгжүүлэгчид хэлнэ үү'],
  ['photos', 'Зургийн хадгалах сан', 'дутуу: CONSULT_BLOB_STORE_ID — асуумж, зураг ажиллахгүй, урилга хэвийн', true],
];
/** Урилга илгээхэд хэрэгтэй тохиргоо бүрэн үү (мөр бүр яг `true`). data = `state`-ийн хариу эсвэл null */
export const configOk = (data) => !!data && !!data.config && typeof data.config === 'object' && CONFIG_ROWS.every(([key, , , extra]) => extra || data.config[key] === true);
/** «1. Бэлтгэл»-ийн жагсаалт: [{ ok, label, note }]. Төлөв УНШААГҮЙ (data = null) бол хоосон — «дутуу» гэж таахгүй */
export function configRows(data) {
  if (!data) return [];
  const c = data.config && typeof data.config === 'object' ? data.config : {};
  return CONFIG_ROWS.map(([key, label, miss]) => ({ ok: c[key] === true, label, note: c[key] === true ? 'оруулсан' : miss }));
}

/** Идэвхгүй товчны хажууд хэлэх шалтгаан */
export const HINT = {
  config: 'Эхлээд дээрх «1. Бэлтгэл»-ийн дутуу утгыг оруулна уу — дараа нь энэ товч идэвхжинэ.',
  unknown: 'Холболтын төлөвийг уншиж чадсангүй — хуудасны дээд талын «Дахин ачаалах» дарна уу.',
  needConfig: 'Эхлээд дээрх «1. Бэлтгэл», «2. Google холболт» хоёрыг дуусгана уу — дараа нь илгээх товч идэвхжинэ.',
  needGoogle: 'Эхлээд дээрх «2. Google холболт» хэсэгт Google-ээ холбоно уу — дараа нь илгээх товч идэвхжинэ.',
  broken: 'Google холболт тасарсан байна — дээрх «2. Google холболт» хэсэгт «Дахин холбох» дарна уу.',
  photos: 'Эхлээд дээрх «1. Бэлтгэл»-ийн «Зургийн хадгалах сан»-г холбоно уу — дараа нь энэ товч идэвхжинэ.',
};
/** Google руу шилжихийн өмнө: хөтчийн «Гарах уу?» асуултад «Үлдэх» гэвэл цэс түгжигддэг тул эхлээд хадгалуулна */
export const LEAVE_FIRST = 'Хадгалаагүй өөрчлөлт эсвэл дуусаагүй ажил байна. Эхлээд хадгалаад (эсвэл дуусгаад) дараа нь дахин дарна уу.';
export const NAV_STUCK = 'Google-ийн хуудас нээгдсэнгүй. Дахин оролдоно уу.';
/**
 * Товчнууд идэвхтэй эсэх + идэвхгүйн шалтгаан. data = `state`-ийн хариу эсвэл null (уншаагүй → бүгд идэвхгүй, юу ч хэлэхгүй).
 * `google: null` = сервер холболтын төлөвийг уншиж чадаагүй — «холбогдоогүй» гэж ҮЗЭХГҮЙ.
 */
export function gates(data) {
  if (!data) return { canConnect: false, canSend: false, connectHint: '', sendHint: '' };
  const cfg = configOk(data);
  const g = data.google && typeof data.google === 'object' ? data.google : null;
  const on = !!g && g.connected === true && !g.broken;
  return {
    canConnect: cfg && !!g,
    canSend: cfg && on,
    connectHint: !cfg ? HINT.config : !g ? HINT.unknown : '',
    sendHint: !cfg ? HINT.needConfig : !g ? HINT.unknown : g.broken ? HINT.broken : !on ? HINT.needGoogle : '',
  };
}
/** «Туршилтын асуумж» үүсгэж болох эсэх (Google хэрэггүй) + болохгүйн шалтгаан */
export function sampleGate(data) {
  if (!data) return { can: false, hint: '' };
  const hint = !configOk(data) ? HINT.config : data.config.photos !== true ? HINT.photos : '';
  return { can: !hint, hint };
}
/** Google хугацаатай зөвшөөрөл олгосон уу (`state.google.expiresAt` = дуусах цаг; хугацаагүй бол null) */
export const expiring = (g) => !!g && typeof g === 'object' && g.connected === true && !g.broken && typeof g.expiresAt === 'string' && Number.isFinite(Date.parse(g.expiresAt));
/** Хугацаатай зөвшөөрлийн анхааруулга. Төсөл «Personal» горимд (README) тул хэвийн үед гарахгүй — гарвал дахин холбоод, давтагдвал хэлнэ */
export const expiryNote = (date) => `АНХААР: Google энэ зөвшөөрлийг ${date ? `${date} хүртэл л` : 'хугацаатай'} олгосон — дараа нь холболт тасарна. «Дахин холбох» дарна уу; анхааруулга дахин гарвал хөгжүүлэгчид хэлнэ үү.`;
/** «2. Google холболт»-ын төлөвийн мөр: [текст, төрөл]. g = `state.google`; when = огноо форматлагч */
export function googleInfo(g, when = () => '') {
  if (!g || typeof g !== 'object') return ['', ''];
  if (g.broken) {
    const d = when(g.brokenAt);
    const why = g.brokenReason === 'bad_seal' ? 'нууцлалын түлхүүр (CONSULT_TOKEN_KEY) солигдсон' : 'зөвшөөрөл цуцлагдсан, нууц үг солигдсон эсвэл хугацаа нь дууссан';
    return [`Холболт тасарсан${d ? ` (${d})` : ''}: ${why}. «Дахин холбох» дарна уу.`, 'err'];
  }
  if (g.connected === true) {
    const d = when(g.connectedAt);
    const base = `Холбосон хаяг: ${typeof g.email === 'string' ? g.email : ''}${d ? ` · ${d}` : ''}`;
    if (g.fault) return [`${base}. ОДООГООР АЖИЛЛАХГҮЙ БАЙНА: ${googleCodeMsg(g.fault)}`, 'err'];
    return expiring(g) ? [`${base}. ${expiryNote(when(g.expiresAt))}`, 'err'] : [base, ''];
  }
  return ['Одоогоор холбоогүй.', ''];
}
export const TEST_STATE = {
  ready: 'Meet холбоос үүссэн',
  pending: 'Meet холбоос хүлээгдэж байна',
  failed: 'Meet холбоос ҮҮСЭЭГҮЙ',
  none: 'Meet холбоос ҮҮСЭЭГҮЙ',
  sending: 'Meet холбоос: тодорхойгүй',
  error: 'Илгээгдээгүй',
};
/** Бүртгэлийн мөрийн төлөв → шошго (танихгүй төлөв = «үүсээгүй») */
export const testLabel = (state) => own(TEST_STATE, state) || TEST_STATE.none;
/**
 * Хүсэлт алдаа буцаасан ч ХИЙГДСЭН (захидал явсан) байж болзошгүй юу. Серверийн refusedByGoogle()-ийн толин тусгал:
 * Google 4xx-ээр ТОДОРХОЙ татгалзсан, эсвэл хүсэлт Google руу гараагүй (эрх, хязгаар, хадгалалт) бол үгүй; хариу ирээгүй /
 * ойлгомжгүй (сүлжээ, хугацаа, 5xx, уншигдахгүй хариу, дотоод алдаа) бол тийм. e = { apiCode, body? }
 */
export function maybeSent(e) {
  const code = e && e.apiCode;
  if (code === 'google_error') { const st = Number(e.body && e.body.status); return !(st >= 400 && st < 500); }
  return ['google_unreachable', 'server_error', 'network', 'client_timeout'].includes(code);
}
const CAUSE = {
  network: 'Сүлжээний алдаа гарлаа.',
  client_timeout: 'Серверээс хариу ирсэнгүй.',
  google_unreachable: 'Google-ээс хариу ирсэнгүй.',
  google_error: 'Google-ээс ойлгомжгүй хариу ирлээ.',
  google_5xx: 'Google талд түр алдаа гарлаа.',
  server_error: 'Серверийн алдаа гарлаа.',
  store_error: 'Мэдээллийн сан хариу өгсөнгүй.',
};

/** Google 5xx = Google талын түр алдаа; төлөвгүй (0) = хариу нь уншигдаагүй */
const sendCause = (e) => (e.apiCode === 'google_error' && Number(e.body && e.body.status) >= 500 ? CAUSE.google_5xx : own(CAUSE, e.apiCode) || CAUSE.server_error);

/** Алдааны тайлбар: Google-ийн кодтой бол тодорхой зөвлөмж, үгүй бол ерөнхий. e = { apiCode, body? } */
export function errMsg(e) {
  const code = e && e.apiCode;
  const reason = e && e.body && typeof e.body.reason === 'string' ? e.body.reason : '';
  if (code === 'google_error') return own(GOOGLE_REASON, reason) || `${ERR.google_error}${reason ? ` (${reason})` : ''}`;
  return own(ERR, code) || ERR.server_error;
}

/**
 * Туршилтын урилга илгээх алдааны тайлбар. Урилга календарийн тэмдэглэл (Meet холбоос) үүссэний ДАРАА л явдаг: алдааг Google өгсөн бол түүнд
 * хүрээгүй. Манай серверээс хариу ирээгүй бол явсан байж болзошгүй: «дахин» гэхийн өмнө шуудангаа шалгуулна.
 */
export function sendErrMsg(e) {
  if (!maybeSent(e)) return errMsg(e);
  if (e.apiCode === 'google_unreachable' || e.apiCode === 'google_error') return `${sendCause(e)} Урилга ЯВААГҮЙ. Түр хүлээгээд дахин илгээнэ үү.`;
  return `${sendCause(e)} Урилга явсан эсэх тодорхойгүй. Шуудангаа (Spam хавтсыг ч) шалгаад, ирээгүй бол дахин илгээнэ үү.`;
}

/** Ганц захидал (загварыг өөртөө, эмчид нэвтрэх захидал) илгээх алдаа. check = явсан эсэх нь тодорхойгүй бол юу хийх вэ */
export const letterErrMsg = (e, check) => (maybeSent(e) ? `${sendCause(e)} Захидал илгээгдсэн эсэх тодорхойгүй. ${check}` : errMsg(e));

/**
 * Туршилтын урилгын үр дүн → эзэмшигчид хэлэх өгүүлбэр. letters = `test-invite`-ийн хариу: { customer, doctor? }, хүн бүрд 'ok' эсвэл Google-ийн
 * богино код; null = Meet холбоосгүй тул хэнд ч яваагүй (state = холбоосны төлөв)
 */
export function inviteResult(letters, state) {
  if (!letters || typeof letters !== 'object') {
    return state === 'pending' ? 'Google Meet холбоос хараахан үүсээгүй тул урилга ЯВААГҮЙ. Нэг минутын дараа дахин илгээнэ үү.'
      : 'Google Meet холбоос ҮҮСЭЭГҮЙ тул урилга ЯВААГҮЙ. Энэ үр дүнг хөгжүүлэгчид мэдэгдэнэ үү.';
  }
  const whose = (who) => (who === 'doctor' ? 'Эмчийн' : 'Үйлчлүүлэгчийн');
  const [good, bad] = [true, false].map((ok) => Object.keys(letters).filter((who) => (letters[who] === 'ok') === ok));
  if (!bad.length) return 'Туршилтын урилга илгээгдлээ. Шуудангаа (Spam хавтсыг ч) шалгана уу.';
  const same = bad.length > 1 && letters[bad[0]] === letters[bad[1]];
  return [...good.map((who) => `${whose(who)} хаяг руу урилга илгээгдлээ.`), ...(same ? [bad[0]] : bad).map((who) => {
    const code = String(letters[who]);
    const to = `${same ? 'Хоёр' : whose(who)} хаяг руу урилга`;
    return NO_ANSWER.test(code) ? `${to} очсон эсэх тодорхойгүй (${code}). Шуудангаа шалгана уу.` : `${to} яваагүй. ${refusalMsg(code)}`;
  })].join(' ');
}
/**
 * «Дахин шалгах»-ын үр дүн (`test-check`-ийн `test`: { state, cancelledAt }) → өгүүлбэр.
 * early = илгээснээс хойш удаагүй, Google-д хараахан харагдаагүй (сервер «илгээгдээгүй» гэж яарч дүгнээгүй).
 */
export function checkResult(test, early = false) {
  const t = test && typeof test === 'object' ? test : {};
  if (t.cancelledAt) return 'Энэ туршилтыг цуцалсан байна.';
  if (early) return 'Google-ийн календарьт одоохондоо харагдахгүй байна. Нэг-хоёр минутын дараа дахин шалгана уу.';
  if (t.state === 'ready') return 'Meet холбоос үүссэн байна. Урилга ирээгүй бол дахин илгээнэ үү.';
  if (t.state === 'pending') return 'Meet холбоос хараахан үүсээгүй байна. Хэдэн секундийн дараа дахин шалгана уу.';
  if (t.state === 'error' || t.state === 'sending') return 'Google-ийн календарьт алга: урилга илгээгдээгүй. Дахин илгээж үзнэ үү.';
  return 'Meet холбоос ҮҮСЭЭГҮЙ тул урилга ЯВААГҮЙ. Энэ үр дүнг хөгжүүлэгчид мэдэгдэнэ үү.';
}
/** Үр дүнгийн өнгө: 'ok' (ногоон) | 'err' (улаан) | '' (саармаг). Meet үүсээгүй = энэ шатны гол сөрөг үр дүн → улаан */
export function resultKind(test, early = false) {
  const t = test && typeof test === 'object' ? test : {};
  if (t.cancelledAt || early) return '';
  return t.state === 'ready' || t.state === 'pending' ? 'ok' : 'err';
}

/**
 * «Урилгыг цуцлах»-ын үр дүн (`test-cancel`-ийн хариу) → [өгүүлбэр, өнгө]. `test` талбартай хариу = Google-д ийм тэмдэглэл алга
 * (сервер «цуцалсан» гэж ТЭМДЭГЛЭЭГҮЙ): early бол «одоохондоо харагдахгүй», үгүй бол «илгээгдээгүй».
 */
export function cancelResult(j) {
  const r = j && typeof j === 'object' ? j : {};
  if (r.test) {
    if (r.early === true) return ['Энэ урилга Google-ийн календарьт одоохондоо харагдахгүй байна — цуцлагдаагүй. Нэг-хоёр минутын дараа дахин оролдоно уу.', ''];
    return [checkResult(r.test), resultKind(r.test)];
  }
  if (r.already === true) return ['Энэ урилга аль хэдийн цуцлагдсан байна.', ''];
  if (r.gone === true) return ['Энэ урилга Google-ийн календариас аль хэдийн устсан байжээ — цуцалсан гэж тэмдэглэлээ.', ''];
  // «Цуцаллаа» гэж ЗӨВХӨН сервер тодорхой хэлсэн үед (gone: false) хэлнэ; ойлгомжгүй хариуг амжилт гэж таахгүй
  if (r.ok === true && r.gone === false) return ['Туршилтын урилгыг цуцаллаа.', 'ok'];
  return ['Цуцлалтын хариу ойлгомжгүй байна. «Дахин ачаалах» дарж жагсаалтаас төлөвийг шалгана уу.', 'err'];
}

/** Холбогдсон боловч зөвшөөрөл хугацаатай үеийн мэдэгдэл (ногоон биш) */
export const CONNECTED_EXPIRING = 'Google холбогдлоо, гэхдээ зөвшөөрөл ХУГАЦААТАЙ байна — «2. Google холболт» хэсгийн улаан анхааруулгыг уншина уу.';
/**
 * `?google=<код>` → { ok, warn, text } (танихгүй код = ерөнхий алдаа). g = `state.google`: холбогдсон боловч зөвшөөрөл хугацаатай
 * бол «амжилттай» гэж ногооноор хэлэхгүй — анхааруулга (warn).
 */
export function googleResult(code, g) {
  if (code === 'ok' && expiring(g)) return { ok: false, warn: true, text: CONNECTED_EXPIRING };
  return { ok: code === 'ok', warn: false, text: own(GOOGLE_RESULT, code) || GOOGLE_RESULT.error };
}

/** Нээлттэй үед сайт захиалга авахаа өөрөө түр зогсоосон шалтгаан (серверийн settings.js blockers) → юу хийх вэ */
export const STOP = {
  google: 'Google холболт ажиллахгүй байна, шалтгаан, засах арга нь «Google холболт» хэсэгт бий',
  ub: 'онлайн үзлэгийн эмч нарыг UB Beauty-ээс уншиж чадахгүй байна, UB Beauty хэвийн бол хөгжүүлэгчид хэлнэ үү',
  forms: 'асуумж, зургийн хадгалах сан холбогдоогүй, хөгжүүлэгчид хэлнэ үү',
  checker: 'автомат шалгагч ажиллахгүй байна, хөгжүүлэгчид хэлнэ үү',
};
/** '' = хэвийн */
export function stopText(codes) {
  const why = (Array.isArray(codes) ? codes : []).map((c) => own(STOP, c)).filter(Boolean);
  return why.length ? `Сайт онлайн үзлэгийн захиалгыг ТҮР ЗОГСООСОН: ${why.join('; ')}. Засагдмагц өөрөө үргэлжилнэ.` : '';
}
/** Холболтын төлөвийн мөр: [текст, асаалттай эсэх]. data = `state` үйлдлийн хариу (эсвэл null) */
export function barText(data) {
  if (!data) return ['', false];
  const stop = stopText(data.stopped);
  if (stop) return [stop, false];
  if (!configOk(data)) return ['Бэлтгэл дутуу: Vercel дээр оруулах утгууд бүрэн биш байна.', false];
  const g = data.google;
  if (!g) return ['Холболтын төлөвийг уншиж чадсангүй. «Дахин ачаалах» дарна уу.', false];
  if (g.broken) return ['Google холболт ТАСАРСАН — урилга, захидал илгээгдэхгүй. «Дахин холбох» дарна уу.', false];
  if (!g.connected) return ['Google холбогдоогүй байна — «Google холбох» дарж зөвшөөрөл өгнө үү.', false];
  if (g.fault) return ['Google холболт АЖИЛЛАХГҮЙ БАЙНА — урилга, захидал илгээгдэхгүй. Шалтгаан нь «2. Google холболт» хэсэгт бий.', false];
  if (expiring(g)) return [`Google холбогдсон: ${g.email}. АНХААР: зөвшөөрөл хугацаатай — «2. Google холболт» хэсгийн анхааруулгыг үзнэ үү.`, false];
  return [`Google холбогдсон: ${g.email}. Урилга, захидал илгээхэд бэлэн.`, true];
}

/* ---------- Meet-ийг «холбоостой хүн шууд орно» болгох (заавал биш боломж — api/_lib/consult/meet.js) ---------- */
/** Google-ээс хариу ирээгүй / ойлгомжгүй ирсэн код: үйлдэл нь хийгдсэн байж болзошгүй */
const NO_ANSWER = /^(timeout|network|http_5|bad_response)/;
/** Google-ийн тодорхой татгалзлын богино код («http_403_SERVICE_DISABLED», «reconnect_invalid_grant») → юу хийх вэ */
function refusalMsg(c) {
  if (/^(not_connected|reconnect)/.test(c)) return 'Google холболт тасарсан — «Google холболт» хэсэгт «Дахин холбох» дарна уу.';
  if (/SERVICE_DISABLED|accessNotConfigured/.test(c)) return 'Google Cloud-д энэ үйлчилгээ идэвхжээгүй байна — хөгжүүлэгчид хэлнэ үү.';
  return own(GOOGLE_REASON, c.split('_').slice(2).join('_')) || `Google татгалзсан (${c}).`;
}
/** Үзлэгийн урилгын алдаа. Систем өөрөө дахин оролддог: «та дахин оролдоно уу» гэдэг нь гараар илгээх туршилтын урилгад л хамаарна */
export function googleCodeMsg(code) {
  const c = typeof code === 'string' ? code : '';
  if (!c) return '';
  if (NO_ANSWER.test(c)) return 'Google-ээс хариу ирээгүй эсвэл ойлгомжгүй ирсэн — систем өөрөө дахин оролдоно.';
  return refusalMsg(c).replace(/ (Түр хүлээгээд|Маргааш) дахин оролдоно уу\.$/, ' Систем өөрөө дахин оролдоно.');
}
/** Туршилтын урилгын `open` үр дүн → нэмэлт өгүүлбэр ('' = хүсээгүй) */
export function openResult(open) {
  if (open === undefined || open === null || open === '') return '';
  if (open === 'ok') return ' Уулзалтыг «холбоостой хүн шууд орно» болголоо — нэвтрээгүй (эсвэл өөр хаягаар нэвтэрсэн) хөтчөөс орж шалгана уу.';
  if (open === 'no_link') return ' Meet холбоос хараахан үүсээгүй тул «холбоостой хүн шууд орно» болгож амжсангүй.';
  if (/insufficient|PERMISSION_DENIED|SCOPE/i.test(String(open)) || String(open).startsWith('http_403')) return ` Уулзалтыг нээлттэй болгож ЧАДСАНГҮЙ: Google зөвшөөрсөнгүй (${open}). Энэ үр дүнг хөгжүүлэгчид хэлнэ үү — урилга өөрөө хэвийн.`;
  return ` Уулзалтыг нээлттэй болгож ЧАДСАНГҮЙ (${open}) — урилга өөрөө хэвийн.`;
}
/** Тохиргооны «Холбоостой хүн шууд орно» унтраалгын доорх тайлбар: [текст, анхааруулга эсэх]. g = `state.google` (null = уншаагүй) */
export function openMeetNote(on, g) {
  if (!on) return ['', false];
  if (!g) return ['', false];
  if (g.connected !== true || g.broken) return ['Google холбогдоогүй тул одоогоор ажиллахгүй.', true];
  if (g.meetScope !== true) return ['Нэмэлт зөвшөөрөл дутуу: «Google холболт» хэсэгт «Meet-ийн нэмэлт зөвшөөрөл өгөх» дарна уу. Түүнээс нааш урилга өмнөх журмаараа явна.', true];
  return ['Нэмэлт зөвшөөрөл өгсөн. Эхлээд «Туршилтын урилга»-аар шалгаарай.', false];
}

/* ---------- Захиалгууд (api/_lib/consult/visits-admin.js) ---------- */
/** Үзлэгийн төлөв → [шошго, өнгө (.badge data-ub)] */
export const VISIT_STATE = {
  awaiting: ['Төлбөр хүлээж буй', 'wait'],
  booked: ['Баталгаажсан', 'ok'],
  lapsed: ['Төлөөгүй', 'off'],
  cancelled: ['Цуцлагдсан', 'off'],
};
/** Үйлчлүүлэгчийн захидлын байдал (серверийн flow.js inviteState) → [шошго, өнгө]. `end_` = цуцлагдсаныг хэлэх захидал */
export const INVITE_STATE = {
  none: ['Урилга яваагүй', 'off'],
  sending: ['Урилга илгээж байна', 'wait'],
  sent: ['Урилга илгээсэн', 'ok'],
  unsure: ['Урилга очсон эсэх тодорхойгүй', 'err'],
  failed: ['Урилга амжилтгүй', 'err'],
  end_sending: ['Цуцлалт мэдэгдэж байна', 'wait'],
  end_sent: ['Цуцлалтыг мэдэгдсэн', 'off'],
  end_unsure: ['Цуцлалт очсон эсэх тодорхойгүй', 'err'],
  end_failed: ['Цуцлалт мэдэгдээгүй', 'err'],
};
/** Яагаад дууссан */
export const VISIT_WHY = {
  unpaid: 'Хугацаанд нь төлөөгүй тул цаг чөлөөлөгдсөн.',
  clinic: 'UB Beauty-д цуцалсан.',
  service: 'UB Beauty-д өөр үйлчилгээ болгож өөрчилсөн.',
};
/** Анхаарах зүйлс (серверийн flagsOf + `unlinked` = бүртгэлгүй орсон захиалга) → ажилтанд хэлэх өгүүлбэр. Утгаараа: юу болсон + юу хийх вэ */
export const FLAGS = {
  refund: 'БУЦААЛТ ШААРДЛАГАТАЙ: цаг цуцлагдсаны дараа төлбөр орсон. Үйлчлүүлэгчтэй холбогдож, төлбөрийг UB Beauty-ээс шийднэ үү.',
  paid_cancelled: 'Төлбөрөө төлсөн үзлэг цуцлагдсан. Үйлчлүүлэгч рүү залгаж, өөр цаг эсвэл буцаалтыг шийднэ үү.',
  unpaid: 'UB Beauty-д цаг баталгаажсан ч ТӨЛБӨР БҮРТГЭГДЭЭГҮЙ байна. Үзлэгээс өмнө төлбөрийг шалгана уу.',
  on_hold: 'УРИЛГА ЯВААГҮЙ: цаг баталгаажсан ч төлбөр бүртгэгдээгүй. Төлбөрийг шалгаад, үзлэгийг нээж «Урилга илгээх» дарна уу.',
  never_invited: 'ТӨЛСӨН Ч УРИЛГА (эсвэл цаг шилжсэн мэдэгдэл) ОЧООГҮЙ, эсвэл очсон нь тодорхойгүй байхад үзлэгийн цаг өнгөрсөн. Үйлчлүүлэгч рүү залгаж, үзлэг болсон эсэхийг лавлаад, болоогүй бол өөр цаг эсвэл буцаалтыг шийднэ үү. Өөр цаг авбал UB Beauty-д зөөнө: урилга өөрөө очно.',
  unlinked: 'БҮРТГЭЛГҮЙ ҮЗЛЭГ: и-мэйл нь манайд алга тул урилга, асуумж очоогүй.',
  // «Туршилт»-ын жагсаалтын мөр (серверийн `pilot`): шийдэх зүйл биш тул улаан биш
  pilot: 'Сайтаас захиалж төлсөн онлайн үзлэг. И-мэйл хаяг нь манайд алга тул урилга яваагүй. Мөрийг нээж, и-мэйлийг нь бичвэл урилга явна.',
  paid_waiting: 'ТӨЛСӨН Ч БАТАЛГААЖААГҮЙ: UB Beauty-д захиалгыг баталгаажуулна уу, түүний дараа урилга өөрөө очно. Үзлэг хийх боломжгүй бол үйлчлүүлэгч рүү залгаж, буцаалтыг шийднэ.',
  missing: 'UB Beauty-д энэ захиалга олдсонгүй. Урилгыг автоматаар цуцлаагүй — UB Beauty-ээс шалгана уу.',
  ub_error: 'UB Beauty-ээс уншиж чадахгүй байна: төлбөр, цагийн өөрчлөлт энд тусахгүй. Хөгжүүлэгчид хэлнэ үү.',
  stuck: 'Нэг цагаас удаан төлбөр хүлээж байна. UB Beauty-ээс шалгана уу.',
  invite_failed: 'УРИЛГА ЯВААГҮЙ БАЙНА. Систем өөрөө дахин оролдож байгаа; үзлэг ойртсон бол үйлчлүүлэгч рүү утасдана уу.',
  update_failed: 'ӨӨРЧЛӨЛТ ОЧООГҮЙ: үйлчлүүлэгч, эмчид өмнөх урилга нь л байна (цаг, эмч эсвэл хаяг өөрчлөгдсөн). Систем өөрөө дахин оролдож байгаа; үзлэг ойртсон бол утсаар мэдэгдэнэ үү.',
  doctor_email: 'ЭМЧ ЭНЭ ҮЗЛЭГИЙГ МЭДЭХГҮЙ байна: баталгаажсан и-мэйл нь алга. Эмч рүү залгаж цагийг нь хэлээд, «Тохиргоо» хэсэгт хаягийг нь шалгана уу.',
  no_meet: 'УРИЛГА ЯВААГҮЙ: Google Meet холбоос нь үүсээгүй байна. «Одоо шалгах» дарна уу; дахин гарвал хөгжүүлэгчид хэлнэ үү.',
  meet_closed: 'Уулзалтыг «холбоостой хүн шууд орно» болгож чадсангүй: үйлчлүүлэгч урилга авсан Google хаягаараа нэвтэрч орно.',
  cancel_failed: 'ЦУЦЛАГДСАН, ЭСВЭЛ ӨӨР ЭМЧИД ШИЛЖСЭНИЙГ МЭДЭГДЭЖ ЧАДСАНГҮЙ. Хэнд нь очоогүйг «Урилга» мөрөөс хараад, утсаар хэлнэ үү.',
  letter_failed: 'УРИЛГА БҮРЭН ОЧООГҮЙ: хэнд нь яваагүйг «Урилга» мөрөөс харна уу. Систем өөрөө дахин оролдож байгаа; үзлэг ойртсон бол утсаар мэдэгдэнэ үү.',
  letter_unsure: 'УРИЛГА ОЧСОН ЭСЭХ ТОДОРХОЙГҮЙ: хэнийх болохыг «Урилга» мөрөөс харна уу. «Урилга дахин илгээх» дарах эсвэл утсаар лавлана уу.',
  no_form: 'Үзлэг ойртсон ч асуумж ирээгүй байна. Үйлчлүүлэгч рүү утасдаж, и-мэйлдээ ирсэн «Асуумж бөглөх» товчоор орохыг сануулна уу.',
  urgent: 'Үйлчлүүлэгч асуумждаа ЯАРАЛТАЙ байж болзошгүй шинж тэмдэглэсэн. Эмчид даруй мэдэгдэж, үйлчлүүлэгч рүү утасдана уу.',
  note_failed: 'Асуумж ирсэн тухай мэдэгдэл эмчид очоогүй байж болзошгүй. Эмчид утсаар хэлнэ үү — хариулт, зураг нь эмчийн хуудсанд бий.',
  ask_failed: 'Эмч зураг дахин хүссэн ч захидал нь үйлчлүүлэгчид очоогүй байж болзошгүй. Утасдаж, урилгынх нь «Асуумж бөглөх» товчоор орж зургаа нэмэхийг хэлнэ үү.',
  wipe_late: 'Устгасан асуумжийн зургийн файлыг хадгалах сангаас хараахан арилгаж чадаагүй байна. Систем өөрөө дахин оролдож байгаа; нэг өдрөөс удвал хөгжүүлэгчид хэлнэ үү.',
};
/** Ажилтан заавал шийдэх (улаан) тэмдэглэгээ: цэсний тоо, «Шийдэх» жагсаалт. Серверийн flow.js URGENT + `unlinked` */
export const URGENT = [
  'refund', 'paid_cancelled', 'paid_waiting', 'missing', 'ub_error', 'invite_failed', 'never_invited', 'update_failed', 'cancel_failed', 'letter_failed', 'letter_unsure', 'no_meet', 'doctor_email',
  'on_hold', 'urgent', 'unlinked',
];
/** Шийдээгүй улаан тэмдгүүдийн код */
export const openFlags = (v) => (Array.isArray(v && v.flags) ? v.flags : []).filter((f) => URGENT.includes(f) && !(Array.isArray(v.acked) && v.acked.includes(f)));
/** `flags` → [{ text, urgent }] (танихгүй кодыг ч нуухгүй). acked = «Шийдсэн» гэж тэмдэглэсэн нь: үлдэх ч улаан биш */
export function flagRows(flags, acked) {
  return (Array.isArray(flags) ? flags : []).map((f) => {
    const text = own(FLAGS, f) || `Анхаарах зүйл: ${String(f)}`;
    const done = Array.isArray(acked) && acked.includes(f);
    return { text: done ? `Шийдсэн. ${text}` : text, urgent: !done && URGENT.includes(f) };
  });
}
const pair = (map, key, other) => own(map, key) || [other, 'idle'];
/** Хийгдсэн үзлэг — хийснийх нь дараа захиалгыг нь цуцалсан (төлбөр буцаасан) байсан ч */
const finished = (v) => v.doneAt > 0 && (v.state === 'booked' || v.state === 'cancelled');
/** Асуумжийн тэмдэг; хамаагүй бол null (`forms` = зургийн сан холбогдсон: үгүй бол асуумж хэнээс ч ирэхгүй) */
function formBadge(v, nowMs) {
  const f = v.form;
  if ((v.state !== 'booked' && !finished(v)) || (!f && v.forms !== true)) return null;
  if (!f && v.quiet) return ['Асуумж устгасан', 'off'];   // үйлчлүүлэгч устгуулсан: дахин бөглөхийг хүлээхгүй
  if (!f) return !v.doneAt && Number(v.endMs) > nowMs ? ['Асуумж хүлээж буй', 'wait'] : ['Асуумжгүй', 'off'];
  if (f.urgent && !v.doneAt) return ['Яаралтай шинж', 'err'];
  return f.asked ? ['Зураг дахин хүссэн', 'wait'] : ['Асуумж ирсэн', 'ok'];
}
/** Бүртгэлгүй орсон үзлэг: цуцлагдсан ч мөнгө нь эмнэлэгт байгаа шалтгаан (серверийн unlinked.js `owed`) → шошго */
const LOST_WHY = { refund: 'Оройтож төлсөн', paid_cancelled: 'Төлсөн, цуцлагдсан' };
/** Мөрийн тэмдгүүд: [[шошго, өнгө], …]. Урилгыг төлбөр хүлээж буй / төлөөгүй / дууссан үед харуулахгүй (хэрэггүй нь ойлгомжтой) */
export function visitBadges(v, nowMs = 0) {
  if (!v) return [pair(VISIT_STATE, '', 'Тодорхойгүй')];
  if (v.lost) return [v.pilot ? ['Урилга яваагүй', 'wait'] : [own(LOST_WHY, v.why) || 'Бүртгэлгүй', 'err']];
  const flags = Array.isArray(v.flags) ? v.flags : [];
  const sample = v.sample === true;   // зохиомол үзлэг: урилгагүй, «Баталгаажсан» гэвэл жинхэнэ үзлэг шиг харагдана
  const done = finished(v);
  const out = [];
  if (done) out.push(['Үзлэг хийсэн', 'ok'], ...(v.state === 'cancelled' ? [VISIT_STATE.cancelled] : []));
  // Цаг чөлөөлөгдсөний ДАРАА төлбөр нь орсон: «Төлөөгүй» гэвэл буцаалтын сануулгатай зөрчилдөнө
  else if (!sample) out.push(v.state === 'lapsed' && flags.includes('refund') ? ['Оройтож төлсөн', 'err'] : pair(VISIT_STATE, v.state, 'Тодорхойгүй'));
  // Үйлчлүүлэгчийнх очсон ч эмчийнх дутуу бол «илгээсэн», «мэдэгдсэн» гэхгүй (доорх анхааруулгатайгаа зөрчилдөнө)
  const partly = v.invite === 'sent' && flags.some((f) => f === 'letter_failed' || f === 'letter_unsure') ? 'Урилга дутуу'
    : v.invite === 'end_sent' && flags.includes('cancel_failed') ? 'Цуцлалтыг бүгд мэдээгүй' : '';
  // Цуцлагдсан үзлэгт урилга нь хамаагүй болсон: зөвхөн цуцлагдсаныг нь хэлсэн эсэх
  if (!sample && !done && (v.state === 'booked' || (v.state === 'cancelled' && String(v.invite).startsWith('end_')))) out.push(partly ? [partly, 'err'] : pair(INVITE_STATE, v.invite, 'Урилга: тодорхойгүй'));
  const form = formBadge(v, nowMs);
  if (form) out.push(form);
  if (sample) out.push(['Туршилтын асуумж', 'idle']);
  else if (v.test === true) out.push(['Туршилт', 'idle']);
  return out;
}
/** Эмч хариултыг нээсэн үү ('' = асуумж ирээгүй, эсвэл зохиомол үзлэг). v = дэлгэрэнгүй */
export const openedText = (v, when) => (!v.form || v.sample ? '' : v.openedAt ? `${when(v.openedAt)}-д нээсэн` : 'Хараахан нээгээгүй');
/** Дэлгэрэнгүйн «Эмч» мөрийн хаяг: урилга энэ хаягт очдог; хоосон бол яагаад */
export const doctorMail = (v) => v.doctorEmail || (v.doctorWaits ? 'хаягаа баталгаажуулаагүй: www.skinaid.mn/admin/online-д нэг удаа нэвтэрнэ' : 'и-мэйл оруулаагүй');
/** Дэлгэрэнгүйн «Асуумж» мөр ('' = хамаагүй). Хариулт нь админд гарахгүй — эмчийн хуудсанд. when = огноо форматлагч */
export function formText(v, nowMs, when) {
  const f = v.form;
  if (f) return `${when(f.at)}-д ирсэн, ${f.photos > 0 ? `${f.photos} зурагтай` : 'зураггүй'}${f.asked ? '. Эмч зураг дахин хүссэн' : ''}${f.oldLink ? '. Хаяг засахаас ӨМНӨХ холбоосоор ирсэн: өөр хүн бөглөсөн байж болзошгүй' : ''}`;
  if (v.wipedAt) return `${when(v.wipedAt)}-д хариулт, зургийг устгасан`;
  if (v.noForm && v.state === 'booked') return 'Явуулаагүй (онлайн үзлэг нээгдээгүй үед гараар бүртгэсэн)';
  if (v.state !== 'booked' || v.forms !== true) return '';
  return Number(v.endMs) > nowMs ? 'Хараахан ирээгүй' : 'Ирээгүй';
}
/** Асуумжтай холбоотой захидлууд (серверийн flow.js NOTES) → мөрийн нэр */
export const NOTE = {
  day: 'Өмнөх өдрийн сануулга', soon: 'Асуумж бөглөх сануулга', photos: 'Зураг дахин хүссэн захидал', form: 'Эмчид очсон мэдэгдэл',
};
/** Явсан (эсвэл явсан байж болзошгүй) захидал бүр нэг мөр */
export const noteLines = (notes, when) => Object.keys(NOTE).map((k) => [NOTE[k], letterText(notes && notes[k], when)]).filter(([, text]) => text).map(([name, text]) => `${name}: ${text}`);
/** UB Beauty дахь төлбөрийн төлөв */
export const PAY = {
  pending: 'Хүлээгдэж буй', paid: 'Төлсөн', expired: 'Хугацаа дууссан', cancelled: 'Цуцлагдсан', refund_required: 'Буцаалт шаардлагатай', refunded: 'Буцаасан',
};
export const payText = (v) => own(PAY, v) || '—';
/** Төлбөргүй баталгаажсан: анхны урилга ажилтныг хүлээж байна */
export const onHold = (v) => !!v && Array.isArray(v.flags) && v.flags.includes('on_hold');
/** Ямар үйлдэл боломжтой вэ. Туршилтын асуумжид захиалга, урилга, хаяг байхгүй */
export function visitActions(v, nowMs) {
  const real = !!v && v.sample !== true;
  const ahead = real && Number(v.endMs) > nowMs;
  return {
    check: real,
    email: ahead && (v.state === 'awaiting' || v.state === 'booked'),
    resend: ahead && v.state === 'booked',
    ack: real && openFlags(v).length > 0,
  };
}
/** «Шийдсэн»-ий үр дүн: дэлгэрэнгүйг уншсанаас хойш өөр зүйл нэмэгдсэн бол тэр нь шийдээгүй хэвээр. v = шинэ дэлгэрэнгүй */
export const ackResult = (v) => (openFlags(v).length
  ? ['Тэмдэглэлээ. Харин энэ хооронд ӨӨР зүйл нэмэгдсэн байна: дээрх улаан мөрийг уншина уу.', 'err']
  : ['Шийдсэн гэж тэмдэглэлээ. Өөр зүйл гарвал дахин мэдэгдэнэ.', 'ok']);
/**
 * «Одоо шалгах»-ын үр дүн → [өгүүлбэр, өнгө]. Хүсэлт амжилттай ч UB Beauty эсвэл Google хариу өгөөгүй байж болно: тэр үед «шалгалаа»
 * гэвэл ажилтан хуучин төлбөр, цагт итгэнэ. v = шинэ дэлгэрэнгүй.
 */
export function visitCheckResult(v, nowMs) {
  if (!v || v.ubError) {
    const ask = v && ['key', 'paused'].includes(v.ubError) ? 'Хөгжүүлэгчид хэлнэ үү.' : 'Түр хүлээгээд дахин дарна уу.';
    return [`UB Beauty-ээс уншиж ЧАДСАНГҮЙ: төлбөр, цаг шинэчлэгдээгүй — энд өмнөх уншилт харагдаж байна. ${ask}`, 'err'];
  }
  if (Array.isArray(v.flags) && v.flags.includes('missing')) return ['UB Beauty-ээс шалгалаа: энэ захиалга тэнд ОЛДСОНГҮЙ — дээрх мэдээлэл өмнөх уншилт.', 'err'];
  if (onHold(v)) return ['UB Beauty-ээс шалгалаа: төлбөр бүртгэгдээгүй хэвээр тул урилга хүлээгдэж байна.', ''];
  // Хэн нэгэнд нь очих ёстой захидал (урилга, эсвэл цуцлагдсаныг хэлэх нь) дуусаагүй. Өнгөрсөн үзлэгийн урилга хамаагүй болсон
  const states = Object.values(v.letters || {}).filter((l) => l && (l.gone || Number(v.endMs) > nowMs)).map((l) => l.state);
  const moving = states.includes('waiting') || states.includes('sending');
  if (states.includes('failed') || (moving && v.error)) return ['UB Beauty-ээс шалгалаа, харин захидлын ажил Google талд ДУУСААГҮЙ: «Урилга» мөр, анхааруулгыг харна уу. Систем өөрөө дахин оролдоно.', 'err'];
  if (moving) return ['UB Beauty-ээс шалгалаа. Захидал явж байна: хоёр минутын дараа дахин шалгана уу.', ''];
  if (states.includes('unsure')) return ['UB Beauty-ээс шалгалаа. Захидал очсон эсэх нь тодорхойгүй: «Урилга» мөрийг хараад утсаар лавлана уу.', 'err'];
  if (Object.values(v.letters || {}).some((l) => l && l.untold)) return ['UB Beauty, Google-ээс шалгалаа. Мэдэгдэх хаяггүй хүн байна: «Урилга» мөрийг хараад утсаар хэлнэ үү.', 'err'];
  return ['UB Beauty, Google-ээс шалгалаа.', 'ok'];
}
/** Нэг захидлын байдал (серверийн letterView, noteView) → «Үйлчлүүлэгчид: …» гэсэн мөрийн үргэлжлэл ('' = явах ёсгүй). when = огноо форматлагч */
export function letterText(l, when) {
  const at = l && l.at ? when(l.at) : '';
  switch (l && l.state) {
    case 'sent': return `${at}-д илгээсэн`;
    case 'sending': return 'илгээж байна';
    case 'unsure': return `${at}-д илгээсэн, очсон эсэх тодорхойгүй`;
    case 'waiting': return 'удахгүй явна';
    case 'failed': return `яваагүй. ${googleCodeMsg(l.err)}`;
    default: return '';
  }
}
const WHOM = { customer: 'Үйлчлүүлэгчид', doctor: 'Эмчид', former: 'Өмнөх эмчид' };
/** Урилга нь очсон ч үзлэг нь болохоо больсныг хэлэх хаяг нь алга (`untold`) */
const UNTOLD = { cancelled: 'цуцлагдсаныг', passed: 'өөр эмчид шилжсэнийг' };
/**
 * Дэлгэрэнгүйн «Урилга» мөр: хэнд ямар захидал очсон. `gone` = урилга биш, үзлэг нь цуцлагдсан / өөр эмчид шилжсэнийг хэлэх захидал. Өмнөх эмчийг
 * нэрлэнэ: мэдэгдэл нь очоогүй бол ажилтан хэн рүү залгахаа эндээс мэднэ.
 */
export function letterLines(v, when) {
  return Object.keys(WHOM).map((who) => {
    const l = v.letters && v.letters[who];
    const text = letterText(l, when);
    if (!text) return '';
    const name = who === 'former' && v.formerDoctor ? `${WHOM[who]} (${v.formerDoctor})` : WHOM[who];
    const what = l.gone ? (who === 'former' ? 'мэдэгдэл ' : 'цуцлалтын мэдэгдэл ') : l.untold ? 'урилга ' : '';
    return `${name}: ${what}${text}${l.untold ? `. Баталгаажсан хаяггүй тул ${own(UNTOLD, l.untold) || UNTOLD.cancelled} МЭДЭГДЭЭГҮЙ` : ''}`;
  }).filter(Boolean);
}
/** `resendTo`, `who` дахь хүмүүсийн хаяг: «a@b.mn, c@d.mn»; names = нэртэй нь. v = дэлгэрэнгүй */
export const addresses = (v, who, names = false) => (Array.isArray(who) ? who : [])
  .map((w) => (w === 'doctor' ? [`${v.doctor} эмч`, v.doctorEmail] : [v.name, v.email])).map(([name, email]) => (names ? `${name}: ${email}` : email)).join(', ');
/**
 * «Урилга дахин илгээх»-ийн үр дүн → [өгүүлбэр, өнгө]. how = серверийн runner.js resend; to = хэнд очсон (addresses); v = шинэ дэлгэрэнгүй.
 * Нэг нь очоод нөгөө нь дутуу үлдсэн бол ногоон болгож дуусгахгүй.
 */
export function resendResult(how, to, v) {
  const states = Object.values((v && v.letters) || {}).map((l) => l && l.state);
  const left = states.some((s) => ['waiting', 'failed', 'unsure'].includes(s));
  if (how === 'changed') return ['Энэ хооронд төлөв нь өөрчлөгдсөн тул юу ч илгээгээгүй. Дээрх төлвийг шалгаад, шаардлагатай бол дахин дарна уу.', ''];
  if (how === 'invite' || how === 'mail') {
    const text = `Урилгыг ${to} хаяг руу ${how === 'mail' ? 'дахин ' : ''}илгээлээ.`;
    return left ? [`${text} Нөгөө захидал дутуу хэвээр, «Урилга» мөрийг харна уу.`, ''] : [text, 'ok'];
  }
  if (how === 'ended') return ['Үзлэг цуцлагдсан, эсвэл цаг нь өнгөрсөн байна: урилга илгээгээгүй. Хэнд юу очсоныг «Урилга» мөрөөс харна уу.', 'err'];
  if (how === 'soon') return ['Google Meet холбоос хараахан үүсээгүй тул урилга яваагүй байна. Холбоос үүсмэгц систем өөрөө илгээнэ.', ''];
  if (states.includes('unsure')) return ['Google хариу өгөөгүй тул урилга очсон эсэх тодорхойгүй. 2 минут хүлээгээд дахин дарна уу.', 'err'];
  return ['Одоогоор илгээж чадсангүй. Дээрх төлөв, анхааруулгыг харна уу. Систем өөрөө дахин оролдоно.', 'err'];
}
/** Үзлэг дээрх үйлдлийн алдаа. Хариу ирээгүй бол үйлдэл хийгдсэн БАЙЖ БОЛЗОШГҮЙ — «дахин оролд» гэхийн оронд эхлээд төлвийг шалгуулна */
export function visitErrMsg(e) {
  if (e && e.apiCode === 'too_many') return 'Энэ үзлэгийн урилгыг хамгийн олон удаа (5) дахин илгээсэн байна — үйлчлүүлэгч рүү утасдана уу.';
  // Сан нь захидал явсны ДАРАА ч (үр дүнг бичих үед) хариу өгөөгүй байж болно
  if (!maybeSent(e) && !(e && e.apiCode === 'store_error')) return errMsg(e);
  return `${own(CAUSE, e.apiCode) || CAUSE.server_error} Үйлдэл хийгдсэн эсэх тодорхойгүй — «Одоо шалгах» дарж төлвийг шинэчилнэ үү.`;
}
/** Мэдээлэл устгах үеийн алдаа */
export function eraseErrMsg(e) {
  if (!maybeSent(e)) return errMsg(e);
  return `${own(CAUSE, e.apiCode) || CAUSE.server_error} Устгасан эсэх тодорхойгүй — хуудасны дээд талын «Дахин ачаалах» дарж шалгана уу.`;
}
/** Устгасны дараах өгүүлбэр → [өгүүлбэр, өнгө]. left = бичлэг нь устсан ч гаднаас хараахан арилаагүй нь (серверийн runner.js erase) */
export function eraseResult(done, left) {
  const has = (x) => Array.isArray(left) && left.includes(x);
  const rest = [has('photos') && 'зургийн файлыг хадгалах сангаас', has('calendar') && 'календарийн тэмдэглэлийг Google-ээс'].filter(Boolean);
  return rest.length ? [`${done} Харин ${rest.join(', ')} арилгаж амжсангүй: систем өөрөө дахин оролдож дуусгана.`, ''] : [done, 'ok'];
}
/** Бүртгэлгүй үзлэгийг бүртгэх, жагсаалтаас хасах үеийн алдаа */
export function lostErrMsg(e) {
  if (e && e.apiCode === 'not_found') return 'Энэ үзлэг жагсаалтад алга: өөр цонхноос бүртгэсэн эсвэл хассан байж болзошгүй. «Дахин ачаалах» дарж шалгана уу.';
  if (e && e.apiCode === 'busy') return 'UB Beauty-ээс уншиж чадсангүй. Түр хүлээгээд дахин оролдоно уу.';
  if (e && e.apiCode === 'changed') return 'Энэ хооронд «Онлайн үзлэг»-ийн горим өөрчлөгдсөн тул юу ч бүртгээгүй, илгээгээгүй. Жагсаалтыг шинэчиллээ: мөрийг дахин нээж оролдоно уу.';
  if (!maybeSent(e)) return errMsg(e);
  return `${own(CAUSE, e.apiCode) || CAUSE.server_error} Үйлдэл хийгдсэн эсэх тодорхойгүй — хуудасны дээд талын «Дахин ачаалах» дарж шалгана уу.`;
}
/**
 * Бүртгэлгүй үзлэгийн (`lost`) дэлгэрэнгүйн тайлбар. v.plain = одоо бүртгэвэл асуумж явахгүй (модуль нээлттэй биш: серверийн visits-admin.js adopt)
 * — «Туршилт»-ын жагсаалтын мөр (`pilot`) үргэлж тийм
 */
export function lostHint(v) {
  if (v.over) return 'Цаг нь өнгөрсөн тул урилга илгээх боломжгүй. Үйлчлүүлэгч рүү залгаж, өөр цаг эсвэл буцаалтыг шийднэ үү.';
  if (pilotBlind(v)) return 'UB Beauty-ээс уншиж чадсангүй. Түр хүлээгээд хуудасны дээд талын «Дахин ачаалах» дарна уу.';
  return `Үйлчлүүлэгч рүү залгаж, и-мэйлийг нь асуугаад энд бичнэ үү. Бүртгэмэгц ${v.plain ? 'Google Meet холбоостой урилга өөрөө очно. Асуумж явахгүй.' : 'урилга, асуумж өөрөө очно.'}`;
}
/** «Туршилт»-ын мөр: UB Beauty уншигдаагүй (нэр, утасгүй; урилга хэнд очих нь мэдэгдэхгүй) → бүртгүүлэхгүй, дахин ачаалуулна */
export const pilotBlind = (v) => v.pilot === true && v.toDoctor !== true && v.toDoctor !== false;
/**
 * «Эмч» мөрийн тайлбар: урилга эмчид нь очих уу (серверийн `toDoctor`; null = UB Beauty уншигдаагүй → ''). `doctorSaved` = хаяг нь
 * «Тохиргоо»-нд бий, гэхдээ эмч нэвтэрч баталгаажуулаагүй
 */
export const pilotDoctor = (v) => (v.toDoctor === true ? 'урилга эмчид мөн очно'
  : v.toDoctor !== false ? '' : v.doctorSaved ? 'хаягаа баталгаажуулаагүй тул урилга ЭМЧИД ОЧИХГҮЙ' : 'и-мэйл хаяг нь бүртгэлгүй тул урилга ЭМЧИД ОЧИХГҮЙ');
/** Бүртгэхийн өмнө асуух цонх: хэнд юу очихыг нэрлэнэ. doubt = хаягийн тухай анхааруулга ('' = үгүй) */
export function adoptDialog(v, email, doubt = '') {
  if (!v.plain) return { title: 'Энэ үзлэгийг бүртгэх үү?', body: [`Урилга, асуумж ${email} хаяг руу очно.`, doubt], confirm: 'Бүртгэх', cancel: 'Болих' };
  const who = v.doctor ? ` (${v.doctor})` : '';
  const doctor = v.toDoctor === true ? `Эмчид${who} мөн урилга очно.`
    : v.toDoctor !== false ? 'Урилга эмчид очих эсэхийг одоо мэдэх боломжгүй (UB Beauty уншигдсангүй): бүртгэсний дараа «Эмч» мөрийг шалгана уу.'
      : v.doctorSaved ? `АНХААР: эмч${who} хаягаа баталгаажуулаагүй тул урилга ЭМЧИД ОЧИХГҮЙ. Цагийг нь эмчид утсаар хэлнэ үү. «Тохиргоо» хэсгээс нэвтрэх захидал илгээж, эмч нэг удаа нэвтэрмэгц урилга нь өөрөө очно.`
        : `АНХААР: эмчийн${who} и-мэйл хаяг «Тохиргоо»-нд алга тул урилга ЭМЧИД ОЧИХГҮЙ. Цагийг нь эмчид утсаар хэлнэ үү. Хаягийг нь «Тохиргоо»-нд хадгалж, эмч нэг удаа нэвтэрмэгц урилга нь өөрөө очно.`;
  return { title: 'Бүртгэж, урилга илгээх үү?', body: [`Google Meet холбоостой урилга ${email} хаяг руу очно. Асуумж явахгүй.`, doctor, doubt], confirm: 'Бүртгэж илгээх', cancel: 'Болих' };
}
/** Жагсаалтаас хасахын өмнө асуух цонх */
export function dropDialog(v) {
  const body = v.pilot ? ['Хасвал энэ үзлэг энд дахин гарахгүй, буцааж гаргах боломжгүй. Систем урилга илгээхгүй.', 'UB Beauty дахь захиалга, төлбөр хэвээр үлдэнэ.']
    : v.why ? ['Үйлчлүүлэгчтэй холбогдож, төлбөрийг нь шийдсэн бол л хасна уу.']
      : ['Энэ үзлэгт систем урилга, асуумж илгээхгүй.', 'Үйлчлүүлэгч, эмчтэй утсаар тохирсон бол л хасна уу.'];
  return { title: 'Жагсаалтаас хасах уу?', body, confirm: 'Хасах', cancel: 'Болих' };
}
/**
 * Бүртгэсний дараа → [өгүүлбэр, өнгө]. v = шинэ дэлгэрэнгүй; already = өөр цонх түрүүлж бүртгэсэн (энэ дуудлага юу ч илгээгээгүй), typed = энд бичсэн хаяг.
 * Амжилт (ногоон) гэж зөвхөн урилга үйлчлүүлэгч, эмч хоёрт хоёуланд нь хүрсэн үед хэлнэ
 */
export function adoptResult(v, already = false, typed = '') {
  if (already && v && v.email !== String(typed).trim().toLowerCase()) return [`Энэ үзлэгийг өөр цонхноос ${v.email} хаягаар аль хэдийн бүртгэсэн байна. Таны бичсэн хаяг руу юу ч очоогүй.`, ''];
  if (onHold(v)) return ['Бүртгэлээ. Төлбөр бүртгэгдээгүй тул урилга хүлээгдэж байна: төлбөрийг шалгаад «Урилга илгээх» дарна уу.', ''];
  if (v && v.state === 'awaiting') return ['Бүртгэлээ. UB Beauty-д захиалгыг баталгаажуулна уу: түүний дараа урилга өөрөө очно.', ''];
  if (v && v.invite === 'failed') return ['Бүртгэлээ. Харин урилга ЯВСАНГҮЙ: шалтгааныг доорх улаан мөрөөс харна уу. Систем өөрөө дахин оролдоно.', 'err'];
  if (v && v.invite === 'unsure') return ['Бүртгэлээ. Урилга очсон эсэх тодорхойгүй: «Урилга» мөрийг харна уу.', ''];
  if (!v || v.invite !== 'sent') return ['Бүртгэлээ. Урилга удахгүй очно.', ''];
  if ((v.flags || []).includes('doctor_email')) return [`Бүртгэлээ. Урилгыг ${v.email} хаяг руу илгээлээ. ЭМЧИД ОЧООГҮЙ: цагийг нь эмчид утсаар хэлнэ үү.`, ''];
  // Эмчийн хаяг баталгаатай ч захидал нь хараахан яваагүй (Google түр алдаа өгсөн г.м.): шалгагч дахин илгээнэ
  const doctor = v.letters && v.letters.doctor ? v.letters.doctor.state : '';
  if (doctor === 'waiting' || doctor === 'failed') return [`Бүртгэлээ. Урилгыг ${v.email} хаяг руу илгээлээ. Эмчид хараахан очоогүй: систем өөрөө дахин илгээнэ, «Урилга» мөрийг харна уу.`, ''];
  return [`Бүртгэлээ. Урилгыг ${v.email} хаяг руу илгээлээ.`, 'ok'];
}
/** «Туршилтын асуумж үүсгэх» үеийн алдаа */
export function sampleErrMsg(e) {
  if (e && e.apiCode === 'too_many') return 'Туршилтын асуумж хэт олон байна (дээд тал нь 5). «Захиалгууд»-ын «Ирэх» жагсаалтаас хуучныг нь устгаад дахин дарна уу.';
  if (!maybeSent(e)) return errMsg(e);
  return `${own(CAUSE, e.apiCode) || CAUSE.server_error} Асуумж үүссэн эсэх тодорхойгүй — «Дахин ачаалах» дарж «Захиалгууд» жагсаалтаас шалгана уу.`;
}
/** Тохиргоо хадгалах үеийн алдаа. Хариу ирээгүй бол хадгалагдсан БАЙЖ БОЛЗОШГҮЙ: шууд дахин дарвал «өөрчлөгдсөн байна» гэж гарна */
export function settingsErrMsg(e) {
  if (e && e.apiCode === 'not_open') return `${ERR.not_open} ${gapsText(e.body && e.body.missing)}`.trim();
  if (!maybeSent(e)) return errMsg(e);
  return `${own(CAUSE, e.apiCode) || CAUSE.server_error} Тохиргоо хадгалагдсан эсэх тодорхойгүй — хуудасны дээд талын «Дахин ачаалах» дарж шалгана уу.`;
}
const DAY_KEY = (ms) => new Date(ms + 8 * 3_600_000).toISOString().slice(0, 10);   // Улаанбаатар = UTC+8, зуны цаггүй
/** «Өнөөдөр» / «Маргааш» ('' = өөр өдөр) */
export function dayMark(ms, nowMs) {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  return DAY_KEY(ms) === DAY_KEY(nowMs) ? 'Өнөөдөр' : DAY_KEY(ms) === DAY_KEY(nowMs + 86_400_000) ? 'Маргааш' : '';
}
const NOTHING = { ahead: 'Ирэх онлайн үзлэг алга.', past: 'Өнгөрсөн онлайн үзлэг алга.', alert: 'Шийдэх зүйл алга.' };
/**
 * Жагсаалтын дээрх мөр. more = үргэлжлэл байгаа (өнгөрсөнд доорх товчоор, бусдад зөвхөн эхнийх нь); stopped = сайт захиалга авахаа түр
 * зогсоосон: «Шийдэх»-ийн тоонд орсон ч үзлэг биш
 */
export function visitsMeta(list, tab, more, stopped) {
  if (!Array.isArray(list)) return '';
  if (!list.length) return tab === 'alert' && stopped ? 'Шийдэх үзлэг алга. Сайт захиалга авахаа зогсоосон шалтгааныг хуудасны дээд талын улаан мөрөөс харна уу.' : NOTHING[tab];
  return more ? (tab === 'past' ? `Сүүлийн ${list.length} үзлэг.` : `Эхний ${list.length} үзлэгийг харуулж байна.`) : `${list.length} үзлэг.`;
}

/* ---------- Тохиргоо ---------- */
/** Автомат шалгагч (5 минут тутам) энэ хугацаанаас удаан ажиллаагүй бол анхааруулна */
export const SWEEP_LATE_MS = 20 * 60_000;
/** «Бэлэн эсэх» мөрүүд: [{ ok, label, note }]. s = `settings-get`-ийн хариу; when = огноо форматлагч */
export function readyRows(s, nowMs, when = () => '') {
  if (!s) return [];
  const ub = !!s.ready && s.ready.ub === true;
  const cron = !!s.ready && s.ready.cron === true;
  const forms = !!s.ready && s.ready.forms === true;
  const at = s.sweep && Number(s.sweep.at) > 0 ? Number(s.sweep.at) : 0;
  const late = nowMs - at > SWEEP_LATE_MS;
  const failed = (s.sweep && Number(s.sweep.failed)) || 0;
  const checker = !cron ? 'тохируулаагүй — хөгжүүлэгчид хэлнэ үү'
    : !at ? 'хараахан ажиллаагүй — 5 минут тутам өөрөө ажиллана'
      : late ? `${when(at)}-с хойш АЖИЛЛААГҮЙ — хөгжүүлэгчид хэлнэ үү`
        : `ажиллаж байна, сүүлд ${when(at)}${failed ? ` (${failed} үзлэг дээр алдаа гарсан)` : ''}`;
  const stuck = Number(s.stuck) || 0;
  return [
    { ok: ub && !s.doctorsError, label: 'UB Beauty', note: !ub ? 'холбогдоогүй — хөгжүүлэгчид хэлнэ үү' : s.doctorsError ? 'одоогоор уншиж чадсангүй' : 'холбогдсон' },
    { ok: cron && at > 0 && !late && !failed, label: 'Автомат шалгагч', note: checker },
    { ok: forms, label: 'Асуумж, зураг', note: forms ? 'ажиллаж байна' : 'идэвхгүй: зургийн хадгалах сан холбоогүй' },
    ...(stuck > 0 ? [{ ok: false, label: 'Устгал', note: `${stuck} үзлэгийн устгасан зураг эсвэл календарийн тэмдэглэл хараахан арилаагүй — систем дахин оролдож байгаа; нэг өдрөөс удвал хөгжүүлэгчид хэлнэ үү` }] : []),
  ];
}
/** «Нээлттэй» болгоход дутуу зүйл бүр → юу хийх вэ */
export const GAP = {
  ub: 'UB Beauty холбогдоогүй эсвэл одоогоор уншигдахгүй байна',
  google: 'Google холбогдоогүй эсвэл ажиллахгүй байна («Google холболт» хэсгийг үзнэ)',
  forms: 'асуумж, зургийн хадгалах сан холбогдоогүй («1. Бэлтгэл» хэсгийг үзнэ)',
  checker: 'автомат шалгагч ажиллахгүй байна',
  doctors: 'эмч нарын зарим нь (эсвэл бүгд) и-мэйлгүй байна',
  signin: 'хаягаа баталгаажуулаагүй эмч байна (хадгалсны дараа тэр эмч www.skinaid.mn/admin/online-д нэг удаа нэвтэрнэ)',
  alert: 'мэдэгдэл авах и-мэйл бичээгүй байна',
};
export function gapsText(codes) {
  const list = (Array.isArray(codes) ? codes : []).filter((c) => own(GAP, c)).map((c) => GAP[c]);
  return list.length ? `Дутуу: ${list.join('; ')}.` : '';
}
/**
 * Сервер (settings.js openingGaps) хадгалах үед яг ийм дүрмээр шалгана; энд хадгалахаас өмнө харуулна.
 * @param s `settings-get`-ийн хариу  @param g Google-ийн төлөв (null = уншаагүй)  @param doctors маягт дээрх хаягтайгаа { email, ok, gone }
 * @param alertEmail маягт дээрх мэдэгдэл авах хаяг
 */
export function openGaps(s, g, doctors, nowMs, alertEmail) {
  const live = (Array.isArray(doctors) ? doctors : []).filter((d) => d && !d.gone);
  const known = Boolean(s.ready && s.ready.ub === true && !s.doctorsError);
  return [
    ...(known ? [] : ['ub']),
    ...(g && g.connected === true && !g.fault ? [] : ['google']),
    ...(s.ready && s.ready.forms === true ? [] : ['forms']),
    ...(nowMs - Number((s.sweep && s.sweep.at) || 0) <= SWEEP_LATE_MS ? [] : ['checker']),
    ...(known && (!live.length || live.some((d) => !d.email)) ? ['doctors'] : []),
    ...(known && live.some((d) => d.email && !d.ok) ? ['signin'] : []),
    ...(alertEmail ? [] : ['alert']),
  ];
}
/** Хуудасны дээрх тайлбар: одоо сайт дээр юу болж байна вэ (хадгалсан горимоор) */
export const MODE_NOW = {
  off: 'Одоо УНТРААЛТТАЙ: сайтаас онлайн үзлэг захиалах боломжгүй.',
  test: 'Одоо ТУРШИЛТ: шинэ маягт зөвхөн туршилтын холбоосоор гарна, бусад хүн хуучин журмаар захиална.',
  on: 'Одоо бүх үйлчлүүлэгчид НЭЭЛТТЭЙ.',
};
/** Горимын доорх мөр → [бичвэр, анхааруулга уу]. gaps = openGaps (Google-ийн төлөв уншигдаагүй бол null) */
export function modeNote(mode, savedMode, gaps) {
  if (mode === 'on') {
    if (savedMode === 'on') return ['Бүх үйлчлүүлэгчид нээлттэй байна.', false];
    if (!gaps) return ['', false];
    return gaps.length ? [`Одоогоор нээх боломжгүй. ${gapsText(gaps)}`, true] : ['Холболт бүрэн. «Хадгалах» дарж, асуултад «Нээх» гэж хариулснаар сайтад гарна.', false];
  }
  if (mode === savedMode) return ['', false];
  return mode === 'off' ? ['Хадгалсны дараа сайтаас онлайн үзлэг захиалах боломжгүй болно. Бүртгэгдсэн үзлэгүүд хэвээр үргэлжилнэ.', true]
    : ['Хадгалсны дараа энгийн үйлчлүүлэгч онлайн үзлэгийг и-мэйл, урилга, асуумжгүй ХУУЧИН журмаар захиална. Захиалга огт авахгүй бол «Унтраалттай»-г сонгоно.', true];
}
/** Горим солих бүрд асуух цонх (null = солиогүй): аль ч шилжилт сайт дээр ЮУ зарагдахыг өөрчилнө */
export function modeDialog(mode, savedMode) {
  if (mode === savedMode) return null;
  if (mode === 'on') {
    return {
      title: 'Онлайн үзлэгийг бүх үйлчлүүлэгчид нээх үү?',
      body: 'Сайтад орсон хүн бүр шинэ маягтаар захиалж, төлбөрөө төлнө. Жинхэнэ үйлчлүүлэгчийн асуумж, зураг ирж эхэлнэ. Асуумжид эмчийн засвар орсон, хуульчийн хариу ирсэн эсэхийг эхлээд шалгаарай.',
      confirm: 'Нээх', cancel: 'Болих',
    };
  }
  if (mode === 'off') {
    return {
      title: 'Онлайн үзлэгийн захиалгыг зогсоох уу?',
      body: 'Сайтаас онлайн үзлэг захиалах боломжгүй болж, оронд нь утасны дугаар харагдана. Бүртгэгдсэн үзлэг, урилга, асуумж хэвээр үргэлжилнэ.',
      confirm: 'Зогсоох', cancel: 'Болих', danger: true,
    };
  }
  return {
    title: '«Туршилт» горимд шилжих үү?',
    body: 'Шинэ маягт зөвхөн туршилтын холбоосоор гарна. Бусад үйлчлүүлэгч онлайн үзлэгийг и-мэйл, урилга, асуумжгүй ХУУЧИН журмаар захиалж, төлбөрөө төлнө. Захиалга огт авахгүй бол «Унтраалттай»-г сонгоно.',
    confirm: 'Шилжих', cancel: 'Болих', danger: true,
  };
}
/**
 * Нэг эмчийн хаягийн доорх мөр → [бичвэр, төрөл ('ok' | 'wait' | 'gone' | '')]. d = хадгалсан { email, ok, gone, mailedAt }, email = маягт
 * дээрх, when = огноо форматлагч. Хаяг эмч өөрөө нэвтэрч байж хүчинтэй болдог (settings.js doctorEmail).
 */
export function doctorState(d, email, when) {
  if (!email) return ['', ''];
  if (d.gone) return ['Энэ эмч онлайн үзлэг авахаа больсон ч хуучин үзлэгүүдийнхээ хариулт, зургийг нээх эрхтэй хэвээр. Ажлаас гарсан бол хаягийг нь хасна уу. Товлосон үзлэг нь байвал UB Beauty-д өөр эмч рүү зөөнө үү.', 'gone'];
  if (email !== d.email) return ['Хадгалсны дараа эмч www.skinaid.mn/admin/online хаягаар нэг удаа нэвтэрч баталгаажуулна.', 'wait'];
  return d.ok ? ['✓ Баталгаажсан', 'ok'] : [`${d.mailedAt ? `Захидал илгээсэн: ${when(d.mailedAt)}. ` : ''}Эмчийг хүлээж байна: www.skinaid.mn/admin/online хаягаар энэ Google хаягаараа нэг удаа нэвтэрнэ. Түүнээс нааш эмчид урилга, үйлчлүүлэгчийн мэдээлэл очихгүй.`, 'wait'];
}
/** Эмчид нэвтрэх захидал илгээх товчны нэр ('' = товчгүй): зөвхөн хадгалсан, хараахан баталгаажаагүй хаягт */
export const signinLabel = (d, email) => (!email || d.gone || d.ok || email !== d.email ? '' : d.mailedAt ? 'Захидлыг дахин илгээх' : 'Нэвтрэх захидал илгээх');
export const signinDialog = (d) => ({
  title: `${d.name ? `${d.name} эмчид` : 'Эмчид'} захидал илгээх үү?`,
  body: [`${d.email} хаяг руу эмчийн хуудсанд нэвтрэх товчтой захидал очно.`, 'Захидал ямар харагдахыг «5. Захидлын загвар» хэсгийн «Эмчид: анх нэвтрэх»-ээс үзэж болно.'],
  confirm: 'Илгээх',
});
/** Эмч нарын хаягийн тойм ('' = бүгд бүрэн) */
export function doctorsNote(doctors) {
  const list = (Array.isArray(doctors) ? doctors : []).filter((d) => d && !d.gone);
  const miss = list.filter((d) => !d.email);
  if (!list.length || !miss.length) return '';
  return `${miss.length === list.length ? 'Нэг ч эмчийн' : `${miss.map((d) => d.name).join(', ')} — ${miss.length} эмчийн`} и-мэйл оруулаагүй байна: тэдэнд урилга ОЧИХГҮЙ, «Нээлттэй» үед сайт тэдний цагийг санал болгохгүй.`;
}
/** Маягтын алдааны талбар (серверийн `field`) → элементийн id; эмчийн хаяг бол `cs-doc-<id>` */
export function settingsField(field) {
  const known = { minNoticeH: 'cs-notice-h', refund: 'cs-refund', reschedule: 'cs-reschedule', openMeet: 'cs-openmeet', alertEmail: 'cs-alert-email' };
  if (own(known, field)) return known[field];
  return /^[0-9a-f-]{36}$/.test(String(field || '')) ? `cs-doc-${field}` : '';
}
/**
 * Хадгалахын өмнөх шалгалт (сервер мөн шалгана): [{ field, msg }]
 * @param {{ minNoticeH: number, alertEmail: string, notices: { refund: string, reschedule: string }, doctors: { id: string, name: string, email: string }[] }} v
 * @param {{ minNoticeH: number, notice: { min: number, max: number } }} limits @param {RegExp} emailRe
 */
export function settingsErrors(v, limits, emailRe) {
  const errs = [];
  for (const d of v.doctors) if (d.email && !emailRe.test(d.email)) errs.push({ field: d.id, msg: `${d.name}: и-мэйл хаяг буруу байна (жишээ: ner@gmail.com).` });
  if (v.alertEmail && !emailRe.test(v.alertEmail)) errs.push({ field: 'alertEmail', msg: 'Мэдэгдэл авах и-мэйл буруу байна (жишээ: ner@gmail.com).' });
  if (!Number.isInteger(v.minNoticeH) || v.minNoticeH < 0 || v.minNoticeH > limits.minNoticeH) errs.push({ field: 'minNoticeH', msg: `Хэдэн цагийн өмнө: 0-ээс ${limits.minNoticeH} хүртэлх бүхэл тоо бичнэ үү.` });
  for (const [field, name] of [['refund', '1-р мэдэгдэл'], ['reschedule', '2-р мэдэгдэл']]) {
    const t = v.notices[field];
    if (t.length < limits.notice.min || t.length > limits.notice.max) errs.push({ field, msg: `${name}: ${limits.notice.min}-аас ${limits.notice.max} тэмдэгт байна.` });
    else if (/[<>]/.test(t)) errs.push({ field, msg: `${name}: «<», «>» тэмдэгт хэрэглэхгүй.` });
  }
  return errs;
}
