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
  too_many: 'Нэг цагт илгээх туршилтын тоо дууссан. Нэг цагийн дараа дахин оролдоно уу.',
  bad_emails: 'И-мэйл хаягаа шалгана уу (жишээ: ner@gmail.com).',
  not_found: 'Энэ туршилтын урилга бүртгэлд алга.',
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
/** «1. Бэлтгэл»-ийн мөрүүд: [серверийн түлхүүр, нэр, дутуу үед хэлэх тайлбар] */
export const CONFIG_ROWS = [
  ['clientId', 'Google-ийн client ID', 'дутуу: GOOGLE_OAUTH_CLIENT_ID'],
  ['clientSecret', 'Google-ийн client secret', 'дутуу: GOOGLE_OAUTH_CLIENT_SECRET'],
  ['tokenKey', 'Нууцлалын түлхүүр (санамсаргүй 32+ тэмдэгт)', 'дутуу: CONSULT_TOKEN_KEY'],
  ['serverAuth', 'Серверийн мэдээллийн сангийн эрх', 'дутуу — Messenger AI-д ашигладаг серверийн эрх; хөгжүүлэгчид хэлнэ үү'],
];
/** Vercel-ийн тохиргоо бүрэн үү (мөр бүр яг `true`). data = `state`-ийн хариу эсвэл null */
export const configOk = (data) => !!data && !!data.config && typeof data.config === 'object' && CONFIG_ROWS.every(([key]) => data.config[key] === true);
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
};
/** Google руу шилжихийн өмнө: хөтчийн «Гарах уу?» асуултад «Үлдэх» гэвэл цэс түгжигддэг тул эхлээд хадгалуулна */
export const LEAVE_FIRST = 'Өөр цэсэнд хадгалаагүй өөрчлөлт эсвэл дуусаагүй ажил байна. Эхлээд хадгалаад (эсвэл дуусгаад) дараа нь дахин дарна уу.';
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
/** Google хугацаатай зөвшөөрөл олгосон уу (`state.google.expiresAt` = дуусах цаг; хугацаагүй бол null) */
export const expiring = (g) => !!g && typeof g === 'object' && g.connected === true && !g.broken && typeof g.expiresAt === 'string' && Number.isFinite(Date.parse(g.expiresAt));
/** Хугацаатай зөвшөөрлийн анхааруулга (ихэвчлэн Google Cloud төсөл «Testing» горимд: 7 хоног) */
export const expiryNote = (date) => `АНХААР: Google энэ зөвшөөрлийг ${date ? `${date} хүртэл л` : 'хугацаатай'} олгосон — дараа нь холболт тасарна. Ихэвчлэн Google Cloud төсөл «Testing» горимд байгаагаас болдог: Google Cloud → Google Auth Platform → Audience → «Publish app» дарж «In production» болгоод, энд «Дахин холбох» дарна уу.`;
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
    return expiring(g) ? [`${base}. ${expiryNote(when(g.expiresAt))}`, 'err'] : [base, ''];
  }
  return ['Одоогоор холбоогүй.', ''];
}
export const TEST_STATE = {
  ready: 'Meet холбоос үүссэн',
  pending: 'Meet холбоос хүлээгдэж байна',
  failed: 'Meet холбоос ҮҮСЭЭГҮЙ',
  none: 'Meet холбоос ҮҮСЭЭГҮЙ',
  sending: 'Илгээсэн эсэх тодорхойгүй',
  error: 'Илгээгдээгүй',
};
/** Бүртгэлийн мөрийн төлөв → шошго (танихгүй төлөв = «үүсээгүй») */
export const testLabel = (state) => own(TEST_STATE, state) || TEST_STATE.none;
/**
 * Илгээх хүсэлт алдаа буцаасан ч урилга / захидал ЯВСАН байж болзошгүй юу. Серверийн refusedByGoogle()-ийн толин тусгал:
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
};

/** Алдааны тайлбар: Google-ийн кодтой бол тодорхой зөвлөмж, үгүй бол ерөнхий. e = { apiCode, body? } */
export function errMsg(e) {
  const code = e && e.apiCode;
  const reason = e && e.body && typeof e.body.reason === 'string' ? e.body.reason : '';
  if (code === 'google_error') return own(GOOGLE_REASON, reason) || `${ERR.google_error}${reason ? ` (${reason})` : ''}`;
  return own(ERR, code) || ERR.server_error;
}

/**
 * Илгээх үйлдлийн (what = 'invite' | 'mail') алдааны тайлбар. Илгээгдсэн байж болзошгүй бол «дахин оролдоно уу» гэж ХЭЛЭХГҮЙ
 * (давхар урилга явна) — эхлээд шалгуулна. Илгээхээс ӨМНӨ сервер бүртгэдэг тул жагсаалтад шинэ мөр алга = юу ч илгээгдээгүй.
 */
export function sendErrMsg(e, what) {
  if (!maybeSent(e)) return errMsg(e);
  // Google 5xx = Google талын түр алдаа; төлөвгүй (0) = хариу нь уншигдаагүй
  const cause = e.apiCode === 'google_error' && Number(e.body && e.body.status) >= 500 ? CAUSE.google_5xx : own(CAUSE, e.apiCode) || CAUSE.server_error;
  if (what === 'mail') return `${cause} Захидал илгээгдсэн эсэх тодорхойгүй. Шуудангаа (Spam хавтсыг ч) шалгаад, ирээгүй бол дахин илгээнэ үү.`;
  return `${cause} Урилга илгээгдсэн эсэх тодорхойгүй. Дахин илгээхээсээ өмнө доорх жагсаалтыг шалгана уу («Дахин ачаалах» дарж шинэчилнэ): «Илгээсэн эсэх тодорхойгүй» гэсэн мөр гарвал «Дахин шалгах» дарна уу; шинэ мөр гараагүй бол илгээгдээгүй.`;
}

/** Туршилтын урилга илгээсний үр дүн (`test-invite`-ийн `test.state`) → эзэмшигчид хэлэх өгүүлбэр */
export function inviteResult(state) {
  if (state === 'ready') return 'Туршилтын урилга илгээгдлээ — Meet холбоос үүссэн. Шуудангаа шалгана уу.';
  if (state === 'pending') return 'Урилга илгээгдлээ. Meet холбоос хараахан үүсээгүй байна — хэдэн секундийн дараа «Дахин шалгах» дарна уу.';
  return 'Урилга илгээгдсэн боловч Meet холбоос ҮҮСЭЭГҮЙ. Энэ үр дүнг хөгжүүлэгчид мэдэгдэнэ үү.';
}
/**
 * «Дахин шалгах»-ын үр дүн (`test-check`-ийн `test`: { state, cancelledAt }) → өгүүлбэр.
 * early = илгээснээс хойш удаагүй, Google-д хараахан харагдаагүй (сервер «илгээгдээгүй» гэж яарч дүгнээгүй).
 */
export function checkResult(test, early = false) {
  const t = test && typeof test === 'object' ? test : {};
  if (t.cancelledAt) return 'Энэ урилга цуцлагдсан байна.';
  if (early) return 'Google-ийн календарьт одоохондоо харагдахгүй байна. Нэг-хоёр минутын дараа дахин шалгана уу.';
  if (t.state === 'ready') return 'Meet холбоос үүссэн байна.';
  if (t.state === 'pending') return 'Meet холбоос хараахан үүсээгүй байна. Хэдэн секундийн дараа дахин шалгана уу.';
  if (t.state === 'error' || t.state === 'sending') return 'Энэ урилга Google-ийн календарьт алга — илгээгдээгүй. Дахин илгээж үзнэ үү.';
  return 'Урилга илгээгдсэн боловч Meet холбоос ҮҮСЭЭГҮЙ. Энэ үр дүнг хөгжүүлэгчид мэдэгдэнэ үү.';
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

/** Холболтын төлөвийн мөр: [текст, асаалттай эсэх]. data = `state` үйлдлийн хариу (эсвэл null) */
export function barText(data) {
  if (!data) return ['', false];
  if (!configOk(data)) return ['Бэлтгэл дутуу: Vercel дээр оруулах утгууд бүрэн биш байна.', false];
  const g = data.google;
  if (!g) return ['Холболтын төлөвийг уншиж чадсангүй. «Дахин ачаалах» дарна уу.', false];
  if (g.broken) return ['Google холболт ТАСАРСАН — урилга, захидал илгээгдэхгүй. «Дахин холбох» дарна уу.', false];
  if (!g.connected) return ['Google холбогдоогүй байна — «Google холбох» дарж зөвшөөрөл өгнө үү.', false];
  if (expiring(g)) return [`Google холбогдсон: ${g.email}. АНХААР: зөвшөөрөл хугацаатай — «2. Google холболт» хэсгийн анхааруулгыг үзнэ үү.`, false];
  return [`Google холбогдсон: ${g.email}. Туршилтын урилгаар шалгахад бэлэн.`, true];
}
