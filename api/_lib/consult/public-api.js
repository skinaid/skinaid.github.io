/**
 * Сайтын захиалгын маягт (assets/js/booking.js, booking-consult.js) — https://www.skinaid.mn/api/consult. НЭВТРЭЛТГҮЙ.
 *
 * GET — «Онлайн үзлэг»-ийг бүх зочин захиалж болох уу. Ердийн зочин бүр захиалгын хэсэгт хүрэхэд нэг удаа асуудаг тул CDN дээр 1 минут
 *   хадгалагдана (OPEN_CACHE). Хувийн мэдээлэлгүй:
 *   · `{ ok, open: true, …config }`       — шинэ маягтаар
 *   · `{ ok, open: false, closed: true }` — одоогоор ЗАРАХГҮЙ (маягт утас харуулна): унтраалттай, эсвэл урилга хүргэх боломжгүй (blockers)
 *   · `{ ok, open: false }`               — «Туршилт»: ердийн зочин хуучин журмаар
 *
 * POST — хамгаалалт: Origin = https://www.skinaid.mn → Content-Type JSON → бие ≤ 4 KB → JSON → үйлдэл → горим, түлхүүр. «Туршилт» горимд
 *   түлхүүргүй хүн серверээр UB Beauty, Google руу нэг ч хүсэлт хийлгэж чадахгүй; «Нээлттэй» горимд `start` нэг хаягаас START_MAX, нийт
 *   READS_MAX удаа (limit.js). Хариу бүр `Cache-Control: no-store`; алдаа = `{ ok:false, error:<код> }`:
 *   · config    { key } — маягтад хэрэгтэй тохиргоо: мэдэгдлийн 2 бичвэр ба хувилбар, хэдэн цагийн өмнө захиалах, сонгож болох эмч нар
 *                 (`doctors`: урилга авч чадах нь; null = бүгд).
 *   · start     { key, id, phone, lastName, firstName, email, rev, agree } — UB Beauty-д дөнгөж үүссэн захиалгыг ТӨЛӨХИЙН ӨМНӨ бүртгэнэ.
 *                 Сервер захиалгыг UB Beauty-ээс өөрөө уншиж тулгана (байгаа, онлайн үзлэг, утас таарсан, цуцлагдаагүй, эмч нь урилга
 *                 авч чадна). Хариу: тухайн захиалгын түлхүүр `token`. Утас зөвхөн тулгахад — ХАДГАЛАХГҮЙ.
 *   · status    { id, token } — одоогийн байдал. Төлбөр баталгаажсан байвал урилга ЭНД илгээгдэнэ (хөтөч хаагдсан бол 5 минутын
 *                 шалгагч — sweep.js — ижил ажлыг хийнэ). Баталгаажсан бол асуумжийн хувийн холбоосыг мөн өгнө (`formUrl`).
 *                 Нэг захиалгад минутад POLLS_MAX, өдөрт DAY_READS удаа; саяхны хариу нь STATUS_FRESH_MS хүчинтэй. Хязгаар хэтэрвэл
 *                 хуудас өмнөх байдлаа харуулсаар, урилгыг шалгагч илгээнэ.
 *   · fix-email { id, token, email } — үйлчлүүлэгч и-мэйлээ засна (үзлэг дуусахаас өмнө, хязгаартай тоогоор). `status`-тай хамтын хязгаартай.
 * Хариунд и-мэйл далдлагдсан; утас, овог нэр, алдааны дэлгэрэнгүй байхгүй. Лог = тогтмол мессеж + код.
 *
 * Горим (settings.js): «Туршилт» — зөвхөн туршилтын холбоостой зочинд (`key`), «Нээлттэй» — бүгдэд (`key` хамаагүй), урилга хүргэх
 * боломжтой үед л.
 */
import { cleanEmail, cleanName, cleanPhone } from '../../../assets/js/consult-rules.js';
import { publicView } from './flow.js';
import { clientIp, createBudget, createLimiter, DAY_MS } from './limit.js';
import { blockers, noticeRev, sweepHealth } from './settings.js';
import { CONSULT_MINUTES } from './texts.js';
import { customerToken, formUrl, readCustomerToken, testKeyOk } from './tokens.js';
import { isBookingId } from './ub-consult.js';

export const CONSULT_ORIGIN = 'https://www.skinaid.mn';
export const CONSULT_MAX_BODY = 4096;
/** Зөвхөн CDN хадгална (хөтөч биш). Хуучирсан хариу аюулгүй: илгээхийн өмнө маягт дахин асууна, сервер `start` дээр горимыг өөрөө шалгана */
export const OPEN_CACHE = 'public, max-age=0, s-maxage=60, stale-while-revalidate=300';
/** Нэг хаягаас `start`: 10 минутад, өдөрт (захиалга бүрд сангийн хэдэн үйлдэл) */
export const START_MAX = 30;
export const START_WINDOW_MS = 10 * 60_000;
export const START_DAY_MAX = 150;
/**
 * Энэ instance UB Beauty-ийн нууц түлхүүрээр минутад хийх `start`-ын уншилт. Түлхүүр нь минутад 1200 (Messenger, каталог, шалгагчтай
 * хамтын). Бага тавивал хоёр, гурван хаягнаас л бусдын захиалгыг зогсоож болно
 */
export const READS_MAX = 240;
export const POLLS_MAX = 60;
export const STATUS_FRESH_MS = 2_000;
/** `status`, `fix-email` өдөрт (createBudget). Баталгаажсан хуудас нэг нээгдэхдээ ~60 удаа асуудаг */
export const DAY_READS = Object.freeze({ perKey: 400, perIp: 1_500, total: 6_000 });
/** Холболт, шалгагчийн байдлыг дахин унших завсар */
export const HEALTH_MS = 60_000;
const MINUTE = 60_000;

const json = (obj, status = 200, cache = 'no-store') => new Response(JSON.stringify(obj), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff' },
});
const fail = (status, error) => json({ ok: false, error }, status);
/** Гүйцэтгэгчийн (runner.js) татгалзал → HTTP төлөв */
const STATUS = { reload: 409, busy: 503, not_found: 404, not_consult: 409, no_doctor: 409, gone: 409, closed: 409, too_many: 429 };
const refuse = (error) => fail(STATUS[error] ?? 400, error);

/**
 * @param {{ store: { settings(): Promise<any>, sweepInfo(): Promise<any> }, runner: any, google: { status(): Promise<{ connected: boolean }> },
 *   tokenKey: string, ready: () => boolean, formsReady: () => boolean, now?: () => number, log?: (m: string) => void, origin?: string }} deps
 *   ready = сервер төлбөрийг шалгах, бүртгэх боломжтой юу (UB Beauty-ийн түлхүүр, сангийн эрх, CONSULT_TOKEN_KEY)
 *   formsReady = асуумж, зураг хүлээж авах боломжтой юу (зургийн сан холбогдсон): үгүй бол асуумжийн тухай юу ч гарахгүй
 */
export function createConsultPublicHandler(deps) {
  const { store, runner, tokenKey } = deps;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((m) => console.warn(m));
  const origin = deps.origin ?? CONSULT_ORIGIN;
  const starts = createLimiter({ max: START_MAX, windowMs: START_WINDOW_MS, now });
  const reads = createLimiter({ max: READS_MAX, windowMs: MINUTE, now });
  const startsDay = createLimiter({ max: START_DAY_MAX, windowMs: DAY_MS, now });
  const polls = createLimiter({ max: POLLS_MAX, windowMs: MINUTE, now });
  const daily = createBudget({ ...DAY_READS, now });
  /** «захиалга:хувилбар» → { at, body } сүүлийн `status` хариу */
  const answers = new Map();

  let health = null;                                         // { at, ok }
  /** Урилга, асуумж хүргэх боломжтой юу (settings.js blockers). Уншиж чадаагүй бол алдаа: маягт «мэдэхгүй» гэж үзээд утас харуулна */
  async function deliverable() {
    if (health && now() - health.at < HEALTH_MS && now() >= health.at) return health.ok;
    const [google, sweep] = await Promise.all([deps.google.status(), store.sweepInfo()]);
    health = { at: now(), ok: !blockers({ google, forms: deps.formsReady(), ...sweepHealth(sweep, google, now()) }, now()).length };
    return health.ok;
  }

  /** Маягт энэ зочинд нээлттэй бол тохиргоо, үгүй бол null */
  async function open(key) {
    const settings = await store.settings();
    return (settings.mode === 'test' ? testKeyOk(tokenKey, key) : settings.mode === 'on' && await deliverable()) ? settings : null;
  }
  const formConfig = (s) => ({
    minutes: CONSULT_MINUTES, minNoticeH: s.minNoticeH, notices: s.notices, rev: noticeRev(s.notices), forms: deps.formsReady(), test: s.mode === 'test',
    // Урилга авч чадахгүй эмчийн цагийг зарахгүй. Туршилтад эмч нар нэвтрээгүй байж болно: бүгд
    doctors: s.mode === 'on' ? s.doctors.filter((d) => d.ok).map((d) => d.id) : null,
  });

  /** Бүх зочинд (GET) */
  async function site() {
    const s = await open('');
    const old = !s && (await store.settings()).mode === 'test';
    return json({ ok: true, open: Boolean(s), ...(s ? formConfig(s) : old ? {} : { closed: true }) }, 200, OPEN_CACHE);
  }

  async function config(body) {
    const s = await open(body.key);
    return s ? json({ ok: true, ...formConfig(s) }) : fail(403, 'closed');
  }

  async function start(body, ip) {
    const s = await open(body.key);
    if (!s) return fail(403, 'closed');
    const phone = cleanPhone(body.phone);
    if (!isBookingId(body.id) || !phone || body.agree !== true || typeof body.rev !== 'string') return fail(400, 'bad_request');
    const lastName = cleanName(body.lastName);
    const firstName = cleanName(body.firstName);
    if (!lastName || !firstName) return fail(400, 'bad_name');
    const email = cleanEmail(body.email);
    if (!email) return fail(400, 'bad_email');
    if (!starts.take(ip) || !startsDay.take(ip)) return fail(429, 'busy');
    if (!reads.take('')) return fail(503, 'busy');
    const r = await runner.start({ id: body.id, phone, lastName, firstName, email, rev: body.rev, test: s.mode === 'test', strict: s.mode === 'on' });
    return r.error ? refuse(r.error) : json({ ok: true, token: customerToken(tokenKey, body.id, r.token) });
  }

  /** Захиалгын түлхүүр зөв бол түүний хувилбар, үгүй бол 0 */
  const allowed = (body) => (tokenKey && isBookingId(body.id) ? readCustomerToken(tokenKey, body.id, body.token) : 0);
  function visit(r) {
    const v = publicView(r.c, r.settings, now());
    return { ok: true, visit: { ...v, formUrl: v.form === 'open' ? formUrl(tokenKey, r.c.id, r.c.form.ver) : '' } };
  }

  async function status(body, startedAt, ip) {
    const ver = allowed(body);
    if (!ver) return fail(403, 'bad_token');
    const key = `${body.id}:${ver}`;
    const last = answers.get(key);
    if (last && now() - last.at < STATUS_FRESH_MS && now() >= last.at) return json(last.body);
    if (!polls.take(key) || !daily.take(key, ip)) return fail(429, 'busy');
    const r = await runner.advance(body.id, { startedAt, ver });
    if (!r) return refuse('not_found');
    if (answers.size >= 500) answers.clear();
    answers.set(key, { at: now(), body: visit(r) });
    return json(answers.get(key).body);
  }

  async function fixEmail(body, startedAt, ip) {
    const ver = allowed(body);
    if (!ver) return fail(403, 'bad_token');
    const email = cleanEmail(body.email);
    if (!email) return fail(400, 'bad_email');
    const key = `${body.id}:${ver}`;
    if (!polls.take(key) || !daily.take(key, ip)) return fail(429, 'busy');
    const r = await runner.fixEmail(body.id, email, { startedAt, ver });
    answers.delete(key);
    return r.error ? refuse(r.error) : json(visit(r));
  }

  const crashed = (e) => {
    const kind = e && e.name === 'FirestoreError' ? `firestore_${e.status || e.httpStatus}` : String((e && e.name) || 'Error').replace(/[^\w]/g, '').slice(0, 40);
    log(`[consult] сайт: хүсэлт амжилтгүй (${kind})`);
    return fail(500, 'server_error');
  };

  return async function handle(request) {
    const startedAt = now();
    if (request.method === 'GET') {
      // Сервер бэлэн биш бол «хаалттай» биш, «мэдэхгүй»: маягт онлайн үзлэгийг хааж, утас харуулна (урилгагүй төлбөр авахгүй)
      if (!deps.ready()) return fail(503, 'busy');
      return site().catch(crashed);
    }
    if ((request.headers.get('origin') ?? '') !== origin) return fail(403, 'origin');
    if (!/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) return fail(415, 'content_type');
    if (Number(request.headers.get('content-length') ?? '0') > CONSULT_MAX_BODY) return fail(413, 'too_large');
    let raw;
    try {
      raw = await request.text();
    } catch {
      return fail(400, 'bad_json');
    }
    if (Buffer.byteLength(raw, 'utf8') > CONSULT_MAX_BODY) return fail(413, 'too_large');
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return fail(400, 'bad_json');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(400, 'bad_json');
    if ((body.action === 'config' || body.action === 'start') && !deps.ready()) return fail(503, 'busy');
    try {
      switch (body.action) {
        case 'config':
          return await config(body);
        case 'start':
          return await start(body, clientIp(request));
        case 'status':
          return await status(body, startedAt, clientIp(request));
        case 'fix-email':
          return await fixEmail(body, startedAt, clientIp(request));
        default:
          return fail(400, 'bad_request');
      }
    } catch (e) {
      return crashed(e);
    }
  };
}
