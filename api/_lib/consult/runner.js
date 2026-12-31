/**
 * «Онлайн үзлэг» — ГҮЙЦЭТГЭГЧ: үзлэгийг бүртгэж, UB Beauty-ээс төлөвийг шалгаж, Google Calendar-ийн тэмдэглэлийг үүсгэх / өөрчлөх / устгах,
 * захидлуудыг илгээх. Дүрэм нь flow.js-д (цэвэр), энд зөвхөн дараалал. Гурван дуудагч ижил замаар орно: үйлчлүүлэгчийн хөтөч
 * (public-api.js), 5 минутын шалгагч (sweep.js), админ (visits-admin.js) — тиймээс хөтчөө хаасан хүний урилга ч явна.
 *
 * Нэг үзлэгт НЭГ тэмдэглэл (нэг Meet өрөө) байхыг юу баталдаг вэ:
 *   1. Бичихийн ӨМНӨ «түрээс» авна (уншсан хувилбар хэвээр бол л `inv.state = sending`) — зэрэг ирсэн хоёр дахь ажил бичихгүй.
 *   2. Тэмдэглэлийн id = захиалгаас тооцсон, тогтмол — давтсан хүсэлт шинэ тэмдэглэл үүсгэхгүй.
 *   3. Урьд нэг ч удаа оролдсон бол ЭХЛЭЭД Google-ээс уншина: тэмдэглэл хүссэн баримттай (`sig`) таарвал юу ч бичихгүй.
 *   4. Үр дүн нь тодорхойгүй (хариу ирээгүй) бол түрээс дуустал хүлээгээд 3-р алхмаар үргэлжилнэ.
 * ЗАХИДАЛ (flow.js planLetter; урилга, цуцлалт, эмчид өгөх мэдэгдэл, сануулга бүгд нэг замаар) мөн түрээстэй, гэхдээ явсан эсэхийг нь
 * Google-ээс асуух боломжгүй (зөвшөөрөл = зөвхөн илгээх) тул тодорхойгүй үлдсэнийг ганц л удаа давтана.
 *
 * Хариулт, зургийг УСТГАХ нь мөн энд. ЭХЛЭЭД манай бичлэг (нэр, хариулт — нэг бичилтээр), ДАРАА нь гадны үлдэгдэл (зургийн файл, календарийн
 * тэмдэглэл): зургийн сан, Google тасарсан нь хувийн мэдээллийг үлдээхгүй. Амжаагүй үлдэгдлийн тэмдэг (`left`; бүх бичлэг нь устсан үзлэгт
 * `gone` — хувийн мэдээлэлгүй) үлдэж, шалгагч дуустал нь давтана.
 *
 * Лог = тогтмол мессеж + код. Нэр, хаяг, утас, холбоос, захиалгын дугаар логлохгүй.
 */
import { cleanName, isConsultService } from '../../../assets/js/consult-rules.js';
import { buildConsultChange, buildConsultEvent } from './calendar.js';
import {
  alertFields, alertsOf, canFix, canRemove, claimLetter, cleanAt, cleanDue, decide, eventId, isOver, LEASE_MS, letterRefused, LETTERS, letterSent, letterUnsure, letterView, MAX_EMAIL_FIXES, MAX_MEET_ASKS,
  NO_INVITE, onHold, planNext, purgeAt, readConsult, resendPlan, retryDelay, schedule, SETTLE_MS, slotOf, SLOTS, unsettle, wantedInvite, wantedLetter,
} from './flow.js';
import { asked, eraseAt, erased, formOpen, hushed, keeps, onlySpare, sentPhotos } from './forms.js';
import { GoogleError, googleCode, notSent, refusedByGoogle } from './google-http.js';
import { inviteMail } from './invite-mail.js';
import { noticeMail } from './notice-mail.js';
import { doctorEmail, doctorName, noticesByRev } from './settings.js';
import { inviteDescription, inviteTitle } from './texts.js';
import { DOCTOR_PAGE, MAX_VERSION } from './tokens.js';

/** UB Beauty-ээс саяхан (энэ хугацаанд) уншсан бол дахин уншихгүй: хөтөч төлөвөө хэдэн секунд тутам асуудаг */
export const UB_FRESH_MS = 3_000;
/** Админ нэг үзлэгийн урилгын захидлыг дахин илгээх дээд тоо, завсар */
export const MAX_MAILS = 5;
export const MAIL_GAP_MS = 60_000;
const DAY = 86_400_000;
/** Үзлэг эхлэхэд үүнээс бага үлдсэн бол Meet өрөөг солихгүй (fixEmail) */
const KEEP_ROOM_MS = 30 * 60_000;
/**
 * Тэмдэглэл бичигдсэний дараа НЭГ хүсэлтэд үргэлжлүүлэн хийж болох алхмууд: Meet холбоос, захидлууд, нээлттэй болгох. Хүсэлт эхэлснээс хойш энэ
 * хугацаанаас хэтэрсэн бол дараагийн удаа үлдээнэ: Google-ийн нэг хүсэлт 12 с хүртэл үргэлжилж болох бөгөөд үйлчлүүлэгчийн хөтөч Meet
 * холбоосоо 25 с л хүлээдэг (функцийн хугацаа 30 с).
 */
const LIGHT = new Set(['meet', 'letter', 'access']);
const LIGHT_BUDGET_MS = 11_000;
const MAX_STEPS = 6;
/** Устгах үед өөр ажил зэрэг өөрчилсөн бол дахин оролдох тоо */
const TRIES = 4;

/** Өөр ажил энэ хооронд өөрчилсөн, эсвэл баримтыг устгасан */
const conflict = (e) => Boolean(e && (e.isPrecondition || e.isNotFound));
/** Зургийн сангийн алдаа: зөвхөн ангийн нэр (мессежид нь зам орж болно) */
const kindOf = (e) => String((e && e.constructor && e.constructor.name) || 'Error').replace(/\W/g, '').slice(0, 40);
const LINKLESS = new Set(['not_configured', 'not_connected', 'reconnect']);

/**
 * @param {{ store: any, ub: { read(id: string): Promise<any> }, calendar: any, meet: { open(link: string): Promise<any> },
 *   mailer: { send(m: object): Promise<any> }, photos: { configured(): boolean, removeAll(id: string, keep?: (file: string) => boolean): Promise<void> },
 *   formUrl: ((c: object) => string) | null, now?: () => number, log?: (m: string) => void }} deps
 *   formUrl = үйлчлүүлэгчийн асуумжийн хувийн холбоос. Зургийн сан холбоогүй бол асуумжийн тухай юу ч (холбоос, сануулга) явахгүй
 */
export function createRunner(deps) {
  const { store, ub, calendar, meet, mailer, photos } = deps;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((m) => console.warn(m));

  /** Асуумж ажиллах боломжтой юу: зургийн сан, холбоосын түлхүүр хоёулаа байна */
  const forms = () => photos.configured() && Boolean(deps.formUrl);
  /** Тохиргоо + `forms` */
  const rules = async (fresh) => ({ ...(await store.settings(fresh)), forms: forms() });
  /** Бөглөөгүй асуумжийн холбоос; бөглөсөн, хаагдсан бол '' */
  const toFill = (c) => (forms() && c.form.state !== 'sent' && formOpen(c, now()) ? deps.formUrl(c) : '');
  /** Сануулга, мэдэгдэлд: эмч зураг дахин хүссэн бол түүнийг оруулах холбоос; хариултаа устгуулсан хүнд бөглөхийг бүү сануул */
  const toRemind = (c) => (asked(c.form) ? (forms() ? deps.formUrl(c) : '') : hushed(c.form) ? '' : toFill(c));

  /** id → энэ instance UB Beauty-ээс сүүлд уншсан цаг: өөрчлөлтгүй уншилтыг санд бичдэггүй тул давтамжийг мөн эндээс барина */
  const seen = new Map();
  const readUb = (id) => {
    if (seen.size > 500) seen.clear();
    seen.set(id, now());
    return ub.read(id);
  };

  const stateFields = (c) => ({
    state: c.state, why: c.why, refund: c.refund, missing: c.missing, startMs: c.startMs, endMs: c.endMs, doctorId: c.doctorId, doctorName: c.doctorName,
    ub: c.ub, doneAt: c.doneAt, bookedAt: c.bookedAt, cancelledAt: c.cancelledAt, movedAt: c.movedAt, fails: c.fails, alert: c.alert, news: c.news, ack: c.ack,
    told: c.told, nextAt: c.nextAt, purgeAt: c.purgeAt, letterDoctor: c.letterDoctor, letterFormer: c.letterFormer,       // эмч солигдвол захидал нь хүнээ дагана
  });
  /** Зөвхөн «хэзээ шалгасан» ялгаатай юу — тэгвэл бичихгүй (хөтөч төлбөр хүлээхдээ хэдэн секунд тутам асуудаг) */
  const facts = (c) => JSON.stringify({ ...stateFields(c), ub: { ...c.ub, at: 0 }, nextAt: 0, purgeAt: 0 });
  /** Үйлчлүүлэгчийн ЧАГТАЛСАН (утсаар бүртгэсэн бол тэр үед хүчинтэй байсан) бичвэр: дараа нь тохиргоонд өөрчилсөн ч энэ үзлэгт хэвээр */
  const agreed = (c) => (c.consent.refund && c.consent.reschedule ? { refund: c.consent.refund, reschedule: c.consent.reschedule } : undefined);
  const eventFacts = (c, want) => ({
    title: inviteTitle(),
    description: inviteDescription({ customerName: `${c.lastName} ${c.firstName}`.trim(), doctorName: c.doctorName, startMs: c.startMs, endMs: c.endMs, notices: agreed(c) }),
    startMs: c.startMs, endMs: c.endMs, guests: want.guests, sig: want.sig,
  });
  /** Google-ийн холболт өөрөө тасарсан (эзэмшигч дахин холбох ёстой) — тэр хүртэл ойр ойрхон оролдоно */
  const broken = (e) => e instanceof GoogleError && (LINKLESS.has(e.kind) || e.status === 401);
  /**
   * «Бичиж байна» тэмдэг. Үр дүн нь тодорхойгүй болбол Google-д хуучин, шинэ хоёр цагийн аль нь ч байж болно → хожуу нь `at`; устгаж байгаа
   * бол тэмдэглэл байхгүй ч байж болно → `sig` хоосон
   */
  const claim = ({ inv, startMs }, op) => ({
    ...inv, state: 'sending', gen: inv.gen || 1, tries: inv.tries + 1, leaseUntil: now() + LEASE_MS, nextTry: 0,
    ...(op === 'sync' ? { at: Math.max(inv.at, startMs) } : { sig: '' }),
  });

  /** Тэмдэглэлийг хүссэн байдалд хүргэнэ: байхгүй бол үүсгэнэ, өөр бол өөрчилнө, таарч байвал юу ч бичихгүй */
  async function sync(c, want, first, startedAt) {
    let inv = c.inv;
    const facts = eventFacts(c, want);
    const next = async () => { inv = { ...inv, gen: inv.gen + 1, madeAt: now() }; await store.putResult(c.id, { inv }); };
    const insert = () => { const id = eventId(c.id, inv.gen); return calendar.insert(buildConsultEvent({ id, requestId: id, kind: 'visit', ...facts }), { startedAt }); };
    /** Google-д байгаа тэмдэглэл → Meet (хэрэгтэй бол өөрчилнө); байхгүй / цуцлагдсан бол null */
    const settle = async () => {
      const cur = await calendar.read(eventId(c.id, inv.gen));
      if (!cur.found) return null;
      // Урьд цуцлагдсан (эсвэл хүн календариас устгасан) тэмдэглэлийг сэргээхгүй — шинэ дугаараар үүсгэнэ
      if (cur.cancelled) { await next(); return null; }
      return cur.sig === want.sig ? cur.meet : (await calendar.patch(eventId(c.id, inv.gen), buildConsultChange(facts, cur.attendees))).meet;
    };
    // Буруу хаягт очсон өрөө рүү холбоостой хүн шууд орж чаддаг байсан: хуучныг нь цуцалж, ШИНЭ өрөөтэй тэмдэглэл үүсгэнэ
    const renew = !first && c.renewAt > inv.madeAt;
    if (renew) { await calendar.cancel(eventId(c.id, inv.gen)); await next(); }
    let got = first || renew ? null : await settle();
    if (!got) {
      const r = await insert();
      if (r.created && !r.cancelled) got = r.meet;
      else {
        // Ижил id-тай тэмдэглэл аль хэдийн байсан: таарч байвал тэр нь, өөр бол өөрчилнө, цуцлагдсан бол дараагийн дугаар
        got = await settle();
        if (!got) {
          const again = await insert();
          if (!again.created || again.cancelled) throw new GoogleError('bad_response', { reason: 'conflict' });
          got = again.meet;
        }
      }
    }
    const same = !first && inv.gen === c.inv.gen;
    return { ...NO_INVITE, state: 'sent', gen: inv.gen, sig: want.sig, at: c.startMs, sentAt: now(), madeAt: first ? now() : inv.madeAt, meet: got.link || (same ? c.inv.meet : ''), access: same ? c.inv.access : '' };
  }

  /** Төлөвлөсөн ажлыг хийж, тэмдэглэлийн шинэ төлвийг буцаана. Google-ийн алдаа шидэхгүй (төлөвт бичнэ). */
  async function act(c, plan, first, startedAt) {
    const { inv } = c;
    try {
      if (plan.op === 'sync') return await sync(c, plan.want, first, startedAt);
      if (plan.op === 'cancel') {
        // Байхгүй (404) = хэзээ ч үүсээгүй: түрээс дууссаны дараа л энд ирдэг тул хожуу үүсэх илгээлт үлдээгүй
        await calendar.cancel(eventId(c.id, inv.gen));
        return { ...NO_INVITE, state: 'cancelled', gen: inv.gen, sentAt: inv.sentAt };
      }
      if (plan.op === 'meet') {
        const cur = await calendar.read(eventId(c.id, inv.gen));
        const live = cur.found && !cur.cancelled;
        let { link } = cur.meet;
        let { asks } = inv;
        // Google холбоос үүсгэж чадаагүй / удаж байна: ижил тэмдэглэлд дахин хүснэ
        if (live && !link && asks < MAX_MEET_ASKS && (cur.meet.state !== 'pending' || inv.checks >= 3)) {
          asks += 1;
          const id = eventId(c.id, inv.gen);
          ({ link } = (await calendar.askMeet(id, `${id}r${asks}`)).meet);
        }
        if (live && link) return { ...inv, meet: link, checks: 0, asks: 0, nextTry: 0 };
        return { ...inv, checks: inv.checks + 1, asks, nextTry: now() + (inv.checks < 3 ? 15_000 : 300_000) };
      }
      await meet.open(inv.meet);
      return { ...inv, access: 'open', accessErr: '', checks: 0, nextTry: 0 };
    } catch (e) {
      if (!(e instanceof GoogleError) && !(e instanceof TypeError)) throw e;      // сангийн алдаа: бичих ч боломжгүй — түрээс дуусмагц дахин
      const code = e instanceof GoogleError ? googleCode(e) : 'internal';
      log(`[consult] урилга: ${plan.op} амжилтгүй (${code})`);
      if (plan.op === 'access') return { ...inv, accessErr: code, checks: inv.checks + 1, nextTry: now() + 300_000 };
      if (plan.op === 'meet') return { ...inv, checks: inv.checks + 1, nextTry: now() + 300_000 };
      // Дугаар нь (gen) дундаа нэмэгдсэн байж болно — сан дахь хамгийн сүүлийнхээр
      const cur = await store.get(c.id);
      const last = cur ? cur.c.inv : inv;
      if (e instanceof GoogleError && !refusedByGoogle(e)) return { ...last, state: 'sending', err: code, nextTry: last.leaseUntil };
      return { ...last, state: 'failed', err: code, leaseUntil: 0, nextTry: now() + retryDelay(last.tries, broken(e)) };
    }
  }

  /**
   * Түрээслэсэн (claimLetter) захидлыг илгээж, шинэ төлвийг нь буцаана. Google-ийн алдаа шидэхгүй.
   * @param {{ who: string, want: { to: string, end?: string, start?: number, doc?: string }, kind?: string, was?: number, newDoctor?: boolean }} op who = flow.js SLOTS
   * @returns {Promise<{ letter: object, error?: Error }>}
   */
  async function post(c, op, settings) {
    const claimed = c[SLOTS[op.who]];
    try {
      const visit = { lastName: c.lastName, firstName: c.firstName, doctorName: c.doctorName, startMs: c.startMs, endMs: c.endMs, meet: c.inv.meet };
      const page = `${DOCTOR_PAGE}#${c.id}`;
      const { end, start, doc, to } = op.want;
      const mail = () => {
        // Үзлэг нь болохоо больсон хүнд ӨӨРИЙНХ НЬ захидалд байсан цаг, эмчийг хэлнэ (одоогийнх нь өөр байж болно)
        if (end) {
          return noticeMail({
            kind: end, to: op.who === 'customer' ? 'customer' : 'doctor', lastName: c.lastName, firstName: c.firstName,
            doctorName: doc === c.doctorId ? c.doctorName : doctorName(settings, doc), startMs: start, nowMs: now(),
          });
        }
        if (Object.hasOwn(LETTERS, op.who)) {
          return inviteMail({
            ...visit, to: op.who, kind: op.kind, was: op.was, newDoctor: op.newDoctor, paid: c.ub.pay === 'paid', notices: agreed(c),
            // Үйлчлүүлэгчийн хувийн холбоос эмчийн захидалд ХЭЗЭЭ Ч орохгүй
            form: toFill(c) && (op.who === 'doctor' ? page : toFill(c)),
          });
        }
        return noticeMail({
          // Шинээр хариуцсан эмчид асуумж өөрөө шинэ: «нэмэлт зураг» гэж хэлэхгүй
          ...visit, kind: op.who, nowMs: now(), more: c.form.round > 1 && claimed.back.doc === c.doctorId, urgent: c.form.urgent,
          link: op.who === 'form' ? page : toRemind(c), retake: asked(c.form),
        });
      };
      await mailer.send({ to, ...mail() });
      return { letter: letterSent(claimed, now()) };
    } catch (e) {
      if (!(e instanceof GoogleError) && !notSent(e)) throw e;
      const code = e instanceof GoogleError ? googleCode(e) : 'internal';
      log(`[consult] захидал: амжилтгүй (${code})`);
      return { letter: notSent(e) ? letterRefused(claimed, code, broken(e), now()) : letterUnsure(claimed), error: e };
    }
  }

  /** Илгээсэн захидлын үр дүнг хүнийхээ талбарт бичнэ: илгээж байх хооронд үзлэг өөр эмчид шилжсэн бол тэр захидал өмнөх эмчийнх болсон */
  const landed = (cur, who, sig, letter) => { const key = slotOf(cur, who, sig); return key ? { [key]: letter } : {}; };

  /**
   * Алхмын үр дүнг бичиж, дараагийнхыг төлөвлөнө — баримтыг ДАХИН уншиж: илгээж байх хооронд үйлчлүүлэгч и-мэйлээ зассан, цаг шилжсэн
   * байж болно (тэгвэл дараагийн ажил шууд товлогдоно).
   * @param {string} id @param {(c: object) => object} patch уншсан хувилбар → бичих талбарууд (тэмдэглэл эсвэл захидал)
   * @param {{ light: object|null, more: boolean }} o
   *   light = түрээсгүй хөнгөн алхмын (meet, access) эхэлсэн үеийн урилга: энэ хооронд өөр ажил урилгад гар хүрсэн бол үр дүнг ХАЯНА —
   *           түүний «илгээж байна» тэмдгийг дарвал гурав дахь ажил давхар илгээнэ
   *   more  = энэ хүсэлтэд дараагийн хөнгөн алхмыг үргэлжлүүлэх хугацаа байгаа; захидал бол түрээсийг нь ЭНЭ бичилтээр авна
   * @returns {Promise<{ c: object, go: ReturnType<typeof planNext> | null } | null>} go = шууд үргэлжлүүлэх алхам; null = баримт устсан
   */
  async function record(id, patch, settings, { light, more }) {
    for (let i = 0; ; i += 1) {
      const cur = await store.get(id);
      if (!cur) return null;
      if (light && (cur.c.inv.state !== 'sent' || cur.c.inv.gen !== light.gen || cur.c.inv.sig !== light.sig)) return { c: cur.c, go: null };
      const result = patch(cur.c);
      const fields = { ...result };
      let after = { ...cur.c, ...result };
      const then = planNext(after, settings, now());
      const go = more && LIGHT.has(then.op) ? then : null;
      let at = then.op === 'wait' ? then.at : now();
      if (go && go.op === 'letter') {
        const key = SLOTS[go.who];
        fields[key] = claimLetter(after[key], after, go.want, now());
        at = fields[key].leaseUntil;
      }
      const base = schedule(after, now()).nextAt;
      fields.nextAt = then.op === 'none' ? base : Math.min(base, at);
      after = { ...after, ...fields };
      Object.assign(fields, alertFields(after, settings, now()));
      after = { ...after, ...fields };
      try {
        await store.put(id, fields, cur.updateTime);
        return { c: after, go };
      } catch (e) {
        if (e && e.isNotFound) return null;
        if (!conflict(e)) throw e;
        // Байнга өөрчлөгдөж байвал (бараг боломжгүй) үр дүнг ямар ч байсан бичээд, шалгагчид шууд дахин өгнө
        if (i >= 4) { await store.putResult(id, { ...result, nextAt: now() }); return { c: { ...cur.c, ...result }, go: null }; }
      }
    }
  }

  /** Бичсэн тэмдэглэл календарьт байхгүй / цуцлагдсан нь ТОДОРХОЙ юу (уншиж чадаагүй бол үгүй) */
  async function lost(c) {
    try {
      const cur = await calendar.read(eventId(c.id, c.inv.gen));
      return !cur.found || cur.cancelled;
    } catch (e) {
      if (!(e instanceof GoogleError)) throw e;
      return false;
    }
  }

  /** Үзлэгийн зургийн файлуудыг (`keep`-ээс бусдыг) сангаас нь устгана; чадаагүй бол false */
  async function clear(id, keep) {
    try {
      await photos.removeAll(id, keep);
      return true;
    } catch (e) {
      log(`[consult] зураг устгаж чадсангүй (${kindOf(e)})`);
      return false;
    }
  }
  /**
   * Үзлэгийн бүх бичлэгийг устгана: нэр, хаяг, хариулт НЭГ бичилтээр, тэр дороо; дараа нь гадны үлдэгдэл (`finish`).
   * @param {string} id @param {(c: object) => boolean} when уншсан хувилбар бүрт дахин шалгах нөхцөл
   * @returns {Promise<string[] | null>} арилгаж амжаагүй үлдэгдэл (`finish`); null = устгаагүй (энэ хооронд өөрчлөгдсөн)
   */
  async function bury(id, when) {
    for (let i = 0; i < TRIES; i += 1) {
      const got = await store.form(id);
      if (got && !when(got.c)) return null;
      try {
        if (got) await store.bury(id, got);
        return await finish(id, true);
      } catch (e) {
        if (!conflict(e)) throw e;
      }
    }
    return null;
  }
  /**
   * Бичлэг нь устсан үзлэгийн үлдэгдэл: календарийн тэмдэглэл, зургийн файлууд. Устгах мөчид ажиллаж байсан хүсэлт хожуу нэмсэн байж
   * болох тул SETTLE_MS-ийн дараа дахин нэг цэвэрлэж байж тэмдгийг нь арилгана.
   * @param {boolean} [force] товлосон цагийг нь хүлээхгүй
   * @returns {Promise<('calendar'|'photos')[]>} арилгаж чадаагүй нь (шалгагч дахин оролдоно)
   */
  async function finish(id, force = false) {
    const got = await store.grave(id);
    if (!got || (!force && got.c.nextAt > now())) return [];
    const { c, gone } = got;
    const left = [];
    if (c.inv.gen > 0) {
      try {
        await calendar.cancel(eventId(id, c.inv.gen));
      } catch (e) {
        if (!(e instanceof GoogleError)) throw e;
        log(`[consult] хуучин тэмдэглэл арилгаж чадсангүй (${googleCode(e)})`);
        left.push('calendar');
      }
    }
    if (c.form.used && !(await clear(id))) left.push('photos');
    try {
      if (!left.length && now() - gone >= SETTLE_MS) await store.forget(id, got.updateTime);
      else await store.put(id, { left: left.length ? gone : 0, nextAt: cleanAt(gone, now()) }, got.updateTime);
    } catch (e) {
      if (!conflict(e)) throw e;                                                 // өөр ажил зэрэг цэвэрлэсэн: дараагийн шалгалтаар
    }
    return left;
  }
  /**
   * Зөвхөн хариулт, зургийг устгана: үзлэг, урилга хэвээр. Илгээсэн асуумжийн хугацаа нь болсон цэвэрлэгээнд зөвхөн илүү файл (`onlySpare`).
   * @param {string} id
   * @param {{ byRequest?: boolean, when: (c: object) => boolean }} o byRequest = үйлчлүүлэгч өөрөө хүссэн · when = уншсан хувилбар бүрт
   * @returns {ReturnType<typeof clean>} null = устгаагүй (энэ хооронд өөрчлөгдсөн) / үзлэг алга
   */
  async function wipe(id, { byRequest = false, when }) {
    for (let i = 0; i < TRIES; i += 1) {
      const got = await store.form(id);
      if (!got || !when(got.c)) return null;
      const { c, doc } = got;
      const t = now();
      const left = c.form.used ? t : c.left;
      const mark = { left, nextAt: left ? Math.min(c.nextAt, cleanAt(left, 0)) : c.nextAt };
      try {
        if (!byRequest && onlySpare(c)) await store.putForm(id, got, { photos: sentPhotos(doc) }, { ...mark, form: { ...c.form, gen: c.form.gen + 1, tidy: true } });
        else await store.removeForm(id, got, { ...mark, form: erased(c, t, byRequest) });
        return await clean(id);
      } catch (e) {
        if (!conflict(e)) throw e;
      }
    }
    return null;
  }
  /**
   * Хуучин үеийн файлуудыг арилгана (`left` тэмдэгтэй үзлэг). Тэмдэглэх мөчид ирж байсан зураг хожуу хадгалагдсан байж болох тул SETTLE_MS-ийн
   * дараа дахин нэг цэвэрлэж байж тэмдгийг авна.
   * @returns {Promise<{ c: object, updateTime: string, clean: boolean } | null>} clean = одоогоор илүү файлгүй; null = үзлэг алга
   */
  async function clean(id) {
    let last = null;
    for (let i = 0; i < TRIES; i += 1) {
      const got = await store.form(id);
      if (!got) return null;
      const { c, updateTime } = got;
      if (!c.left) return { c, updateTime, clean: true };
      const ok = await clear(id, keeps(c, got.doc));
      const t = now();
      const next = { ...c, left: ok && t - c.left >= SETTLE_MS ? 0 : c.left, leftTry: t };
      const fields = { left: next.left, leftTry: t, nextAt: Math.min(c.nextAt > t ? c.nextAt : Infinity, schedule(next, t).nextAt) };
      last = { c: { ...next, ...fields }, updateTime, clean: ok };
      try {
        return { ...last, updateTime: await store.put(id, fields, updateTime) };
      } catch (e) {
        if (!conflict(e)) throw e;
      }
    }
    return last;
  }

  /**
   * Нэг үзлэгийг нэг алхам урагшлуулна.
   * @param {string} id
   * @param {{ startedAt?: number, force?: boolean, ver?: number }} [opts]
   *   force = админ «Одоо шалгах»: UB Beauty-ээс заавал уншина (аль эрт дууссан үзлэгийг ч), дахин оролдох завсрыг үл тооно (түрээсийг
   *           БИШ; урилга, захидал хоёуланд), урилга календарьт байгаа эсэхийг мөн тулгана
   *   ver   = үйлчлүүлэгчийн түлхүүрийн хувилбар: баримтынхтай зөрвөл «бүртгэл алга»
   * @returns {Promise<{ c: ReturnType<typeof readConsult>, settings: any } | null>} null = бүртгэл алга
   */
  async function advance(id, opts = {}) {
    const startedAt = opts.startedAt ?? now();
    let settings = await rules();
    const got = await store.get(id);
    if (!got && !opts.ver) await finish(id);                                // бичлэг нь устсан: үлдэгдлийг нь цэвэрлэнэ
    if (!got || (opts.ver && got.c.token !== opts.ver)) return null;
    let { c, updateTime } = got;
    const dead = (x) => x.state !== 'awaiting' && x.state !== 'lapsed' && x.endMs > 0 && purgeAt(x, now()) <= now();
    if (dead(c)) { await bury(id, dead); return null; }
    const dirty = cleanDue(c, now());
    if (c.sample) return { c: ((dirty && await clean(id)) || got).c, settings };   // UB Beauty, Google-д байхгүй: өөр ажилгүй

    const read = opts.force === true || (!isOver(c, now()) && now() - Math.max(c.ub.at, seen.get(id) ?? 0) >= UB_FRESH_MS);
    const answer = read ? await readUb(id) : null;
    const settle = (x) => (answer ? decide(x, answer, now()) : x);
    // Хариулт, зургийг устгах хугацаа. UB Beauty-г уншсаны ДАРАА: цуцалсныг нь сэргээсэн, цагийг нь зөөсөн үзлэгийнх үлдэнэ; уншигдахгүй
    // бол дээд тал нь нэг өдөр хойшлуулна
    const expired = (x) => { const s = settle(x); const at = eraseAt(s); return at > 0 && at <= now() && (!s.ub.err || now() - at > DAY); };
    const swept = expired(c) ? await wipe(id, { when: expired }) : dirty ? await clean(id) : null;
    if (swept) ({ c, updateTime } = swept);
    let next = settle(c);
    // Төлөөгүй захиалгыг устгахын өмнө сүүлийн удаа шалгасан байна (дээр); UB Beauty уншигдахгүй бол дээд тал нь нэг өдөр хойшлуулна
    if ((next.state === 'awaiting' || next.state === 'lapsed') && purgeAt(next, now()) <= now() && (!next.ub.err || now() - purgeAt(next, now()) > DAY)) {
      await store.remove(id);
      return null;
    }
    if (opts.force) {
      const retry = (key) => [key, { ...next[key], fail: { ...next[key].fail, next: 0 } }];
      next = { ...next, inv: { ...next.inv, nextTry: 0, checks: 0, asks: 0 }, ...Object.fromEntries(Object.values(SLOTS).map(retry)) };
      // Хүн календариас гараар устгасан тэмдэглэлийг (манай санд «бичсэн» хэвээр) дахин үүсгэнэ: шинэ өрөө, шинэ урилга
      if (next.inv.state === 'sent' && wantedInvite(next, settings, now()) && await lost(next)) next.inv = { ...next.inv, sig: '' };
    }
    let plan = planNext(next, settings, now());
    if (plan.op !== 'none' && plan.op !== 'wait') {
      // Ажлын өмнө тохиргоог ШИНЭЭР уншина: instance-ийн хуучин хуулбар дөнгөж сольсон эмчийн хаягийг буцааж болохгүй
      settings = await rules(true);
      plan = planNext(next, settings, now());
    }
    const first = next.inv.gen === 0;
    // Хүнд хүрэх ажил бүрийн түрээс
    let lease = 0;
    const claimed = {};
    if (plan.op === 'sync' || plan.op === 'cancel') {
      claimed.inv = claim(next, plan.op);
      lease = claimed.inv.leaseUntil;
    } else if (plan.op === 'letter') {
      const key = SLOTS[plan.who];
      claimed[key] = claimLetter(next[key], next, plan.want, now());
      lease = claimed[key].leaseUntil;
    }
    next = { ...next, ...claimed, fails: 0 };
    next = { ...next, ...alertFields(next, settings, now()), ...schedule(next, now()) };
    // Ажил дундаа тасарвал (функц унтарсан) түрээс дуусмагц шалгагч үргэлжлүүлнэ
    const soon = lease || (plan.op === 'wait' ? plan.at : 0);
    if (soon) next.nextAt = Math.min(next.nextAt, soon);

    // Яг одоо өөр хүсэлт уншиж байна (хоёр таб): ирсэн хугацааг нь түүнд үлдээнэ. Уншаагүй нь түрүүлж бичвэл уншсан нь бичиж чадахгүй,
    // зөөсөн, цуцалсан нь дараагийн шалгалт хүртэл мэдэгдэхгүй үлдэнэ
    const due = c.nextAt <= now() && (read || isOver(c, now()));
    if (lease || opts.force || due || facts(next) !== facts(c)) {
      const all = Object.fromEntries(['inv', ...Object.values(SLOTS)].map((key) => [key, next[key]]));
      try {
        await store.put(id, { ...stateFields(next), ...(opts.force ? all : claimed) }, updateTime);
      } catch (e) {
        if (!conflict(e)) throw e;
        // Өөр ажил түрүүлж өөрчилсөн: түүнийг нь гүйцээг, одоогийн байдлыг л буцаана
        const cur = await store.get(id);
        return cur ? { c: cur.c, settings } : null;
      }
    }
    let op = plan.op === 'none' || plan.op === 'wait' ? null : plan;
    for (let step = 1; op; step += 1) {
      const { who, want } = op;
      const did = op.op === 'letter' ? (await post(next, op, settings)).letter : await act(next, op, first, startedAt);
      const patch = op.op === 'letter' ? (cur) => landed(cur, who, want.sig, did) : () => ({ inv: did });
      // Тэмдэглэл дахин өөрчлөгдөх (шинэ цаг, хаяг) бол шинэ түрээс хэрэгтэй → дараагийн удаа
      const done = await record(id, patch, settings, {
        light: op.op === 'meet' || op.op === 'access' ? next.inv : null, more: step < MAX_STEPS && now() - startedAt <= LIGHT_BUDGET_MS,
      });
      if (!done) return null;
      next = done.c;
      op = done.go;
    }
    return { c: next, settings };
  }

  /**
   * Захиалга UB Beauty-д үүссэний дараа, ТӨЛӨХИЙН ӨМНӨ бүртгэнэ (public-api.js шалгасан утгууд).
   * @param {{ id: string, phone: string, lastName: string, firstName: string, email: string, rev: string, test: boolean, strict?: boolean }} v
   *   strict = эмч нь хаягтай (урилга авч чадна) байх ёстой: бүх зочинд нээлттэй үед
   * @returns {Promise<{ token: number } | { error: 'reload'|'busy'|'not_found'|'not_consult'|'gone'|'no_doctor' }>}
   */
  async function start(v) {
    const settings = await store.settings();
    const notices = noticesByRev(settings, v.rev, now());
    if (!notices) return { error: 'reload' };
    const b = await readUb(v.id);
    if (b.error) return { error: 'busy' };
    // Утас таарахгүйг «алга»-тай ижил хариулна: дугаар мэдсэн хүн захиалга байгаа эсэхийг тандаж чадахгүй
    if (!b.found || !b.phone || b.phone !== v.phone) return { error: 'not_found' };
    if (!isConsultService(b.serviceId)) return { error: 'not_consult' };
    if (b.status === 'cancelled') return { error: 'gone' };
    if (v.strict && !doctorEmail(settings, b.doctorId)) return { error: 'no_doctor' };
    const t = now();
    const person = { lastName: v.lastName, firstName: v.firstName, email: v.email, consent: { at: t, rev: v.rev, ...notices } };
    const c = decide(readConsult(v.id, { ...person, test: v.test === true, token: 1, createdAt: t }), b, t);
    const { id, ...data } = { ...c, ...schedule(c, t) };
    if (data.state === 'booked') data.nextAt = t;
    try {
      await store.create(id, data);
      return { token: 1 };
    } catch (e) {
      if (!conflict(e)) throw e;
    }
    // Аль хэдийн бүртгэсэн (хариу нь алдагдсан давталт): төлөхөөс өмнө бол шинээр бичсэн нэр, хаягийг авна
    const got = await store.get(v.id);
    if (!got) return { error: 'busy' };
    if (got.c.state === 'awaiting') {
      try {
        await store.put(v.id, person, got.updateTime);
      } catch (e) {
        if (!conflict(e)) throw e;
        return { error: 'busy' };
      }
    }
    return { token: got.c.token };
  }

  /**
   * Манайд бүртгэлгүй орсон захиалгыг (unlinked.js) ажилтан утсаар асуусан и-мэйлээр нь бүртгэнэ: урилга, асуумж ердийнхөөрөө явна. Нэр нь
   * UB Beauty-д бичигдсэнээрээ; мэдэгдлийг чагтлаагүй тул `consent.at` хоосон.
   * @param {string} id @param {string} email цэвэрлэсэн хаяг @param {{ startedAt?: number, plain?: boolean }} [opts]
   *   plain = асуумжгүй (forms.js `off`): зөвхөн урилга, өмнөх өдрийн сануулга явна — «Туршилт»-ын үед бүртгэсэн үзлэгт (visits-admin.js)
   */
  async function adopt(id, email, opts = {}) {
    const [b, settings] = await Promise.all([readUb(id), store.settings()]);
    if (b.error) return { error: 'busy' };
    if (!b.found || !isConsultService(b.serviceId)) return { error: 'not_found' };
    const t = now();
    if (b.status === 'cancelled' || b.endMs <= t) return { error: 'closed' };
    // Ресепшний бичсэн нэрэнд утас, тайлбар орсон байж болно («Болд 99112233», «Болд (ээж нь)»): урилгад нэрийг нь л
    const words = b.name.replace(/\([^)]*\)/g, ' ').replace(/[^\p{L}\p{M} .'’-]/gu, ' ').trim().split(/\s+/);
    const person = { firstName: cleanName(words.pop()), lastName: cleanName(words.join(' ')), email, consent: { at: 0, ...settings.notices } };
    const c = decide(readConsult(id, { ...person, token: 1, createdAt: t, ...(opts.plain ? { form: { off: true } } : {}) }), b, t);
    const { id: _, ...data } = { ...c, ...schedule(c, t), nextAt: t };
    try {
      await store.create(id, data);
    } catch (e) {
      if (!conflict(e)) throw e;
      return { error: 'exists' };
    }
    return (await advance(id, { startedAt: opts.startedAt })) ?? { error: 'not_found' };
  }

  /**
   * Ажилтан «Шийдсэн» гэж тэмдэглэнэ: дэлгэцэнд нь БАЙСАН зүйлс (`codes`) цэсийн тоо, «Шийдэх» жагсаалтаас хасагдана (анхааруулга өөрөө үзлэг
   * дээрээ үлдэнэ). Хуудсыг нь уншсанаас хойш нэмэгдсэн, хараагүй зүйл шийдээгүй хэвээр. Өөр төрлийнх гарвал, эсвэл арилаад дахин гарвал
   * шинээр мэдэгдэнэ.
   */
  async function acknowledge(id, codes) {
    const settings = await rules();
    for (let i = 0; i < TRIES; i += 1) {
      const got = await store.get(id);
      if (!got) return { error: 'not_found' };
      const c = { ...got.c, ack: [...got.c.ack, ...alertsOf(got.c, settings, now()).filter((f) => codes.includes(f))] };
      const fields = alertFields(c, settings, now());
      try {
        await store.put(id, fields, got.updateTime);
        return { c: { ...c, ...fields }, settings };
      } catch (e) {
        if (!conflict(e)) throw e;
      }
    }
    return { error: 'busy' };
  }

  /**
   * И-мэйл засах: шинэ хаягт урилга очно (advance → sync). Хуучин хаяг нь буруу, танихгүй хүнийх байж болох тул тийш юу ч бичихгүй: жагсаалтаас
   * хасагдаж, Meet-д зөвшөөрөлгүй орж чадахаа болино. Уулзалт «холбоостой хүн шууд орно» горимд бол жагсаалт хамгаалахгүй тул шинэ өрөөтэй
   * урилга үүснэ (`renewAt`). Үзлэг эхлэх дөхсөн, явж байгаа бол үгүй: эмч тэр өрөөндөө орчихсон, шинэ холбоосоо харахгүй хүлээж суух байсан.
   * @param {string} id @param {string} email цэвэрлэсэн хаяг @param {{ admin?: boolean, startedAt?: number, ver?: number }} [opts]
   */
  async function fixEmail(id, email, opts = {}) {
    for (let i = 0; ; i += 1) {
      const got = await store.get(id);
      if (!got || (opts.ver && got.c.token !== opts.ver)) return { error: 'not_found' };
      const { c, updateTime } = got;
      if (c.sample || !canFix(c, now())) return { error: 'closed' };
      if (c.email === email) break;
      if (!opts.admin && c.fixes >= MAX_EMAIL_FIXES) return { error: 'too_many' };
      try {
        // Хаяг буруугаас болж татгалзсан байж болно: шинэ хаягаар завсар хүлээхгүй, шууд оролдоно
        const retry = c.inv.state === 'failed' ? { inv: { ...c.inv, tries: 0, nextTry: 0 } } : {};
        // Өмнөх хаягт очсон асуумжийн холбоос хүчингүй болно: шинэ захидалд шинэ холбоос явна
        const form = { ...c.form, ver: Math.min(c.form.ver + 1, MAX_VERSION) };
        const renew = c.inv.gen > 0 && now() < c.startMs - KEEP_ROOM_MS && (c.inv.access === 'open' || (await store.settings()).openMeet) ? { renewAt: now() } : {};
        await store.put(id, { email, fixes: c.fixes + (opts.admin ? 0 : 1), nextAt: Math.min(c.nextAt, now()), form, ...unsettle(c), ...retry, ...renew }, updateTime);
        break;
      } catch (e) {
        if (!conflict(e)) throw e;
        if (i >= 2) return { error: 'busy' };
      }
    }
    return (await advance(id, { startedAt: opts.startedAt })) ?? { error: 'not_found' };
  }

  /**
   * Админ «Дахин илгээх»: хараахан яваагүй / хуучирсан урилгыг илгээж, очсон эсэх нь тодорхойгүй хүнд дахин явуулна. Бүгдэд очсон бол
   * үйлчлүүлэгчид дахин.
   *   who — энэ удаад захидал очсон хүмүүс
   *   how — invite: дутууг нь илгээв · mail: өмнөхийг нь дахин илгээв · soon: Meet холбоос үүсмэгц өөрөө явна · ended: үзлэг нь болохоо больсныг
   *         ЭНЭ шалгалтаар мэдсэн, явсан нь урилга биш, тэр тухай мэдэгдэл · changed, none: юу ч яваагүй
   * Дахин илгээхэд хэнд ч очоогүй бол Google-ийн алдааг шиднэ.
   * @param {string} id
   * @param {{ startedAt?: number, to?: string[] }} [opts] to = цонхонд нэрлэсэн хүмүүс. Энэ хооронд өөр болсон бол (хуудас хуучирсан, өөр ажилтан
   *   түрүүлсэн) юу ч хийхгүй (`changed`): нэрлээгүй хүнд захидал очуулахгүй
   */
  async function resend(id, opts = {}) {
    const startedAt = opts.startedAt ?? now();
    const before = await store.get(id);
    if (!before) return { error: 'not_found' };
    if (before.c.sample || before.c.state !== 'booked' || before.c.endMs <= now()) return { error: 'closed' };
    const current = await rules(true);
    const plan = resendPlan(before.c, current, now());
    if (opts.to && String(opts.to) !== String(plan.who)) return { c: before.c, settings: current, how: 'changed', who: [] };
    // Төлбөргүй баталгаажсан захиалга: ажилтан мэдээд зөвшөөрлөө
    if (onHold(before.c)) {
      try {
        await store.put(id, { allow: true }, before.updateTime);
      } catch (e) {
        if (!conflict(e)) throw e;
        return { error: 'busy' };
      }
    }
    const r = await advance(id, { startedAt, force: true });
    const got = r && await store.get(id);
    if (!got) return { error: 'not_found' };
    const { c } = got;
    const { settings } = r;
    if (c.state !== 'booked' || c.endMs <= now()) return { c, settings, how: 'ended', who: [] };
    const people = Object.keys(LETTERS);
    const letter = (who) => c[LETTERS[who]];
    const state = (who) => letterView(c, settings, who, now()).state;
    const leased = (who) => letter(who).leaseUntil > now();
    const went = people.filter((who) => letter(who).state === 'sent' && letter(who).at > before.c[LETTERS[who]].at);
    /** Энэ удаад явсан зүйл байвал түүнийг хэлнэ: үлдсэн нь дэлгэрэнгүйд дутуу гэж харагдана */
    const end = (other) => (went.length ? { c, settings, how: 'invite', who: went } : other);
    const want = Object.fromEntries(people.map((who) => [who, wantedLetter(c, settings, who, now())]));
    const unsure = people.filter((who) => want[who] && state(who) === 'unsure');
    // Хариу нь ирээгүй захидал түрээс дуустал хожуу явж болно: одоо давтвал хоёр очно → хүлээнэ
    const to = unsure.length ? unsure.filter((who) => !leased(who)) : plan.again && want.customer && !went.length ? ['customer'] : [];
    if (!to.length) return end(plan.who.some((who) => state(who) === 'sending') ? { error: 'busy' } : { c, settings, how: c.inv.state === 'sent' && !c.inv.meet ? 'soon' : 'none', who: [] });
    if (c.mails >= MAX_MAILS) return end({ error: 'too_many' });
    if (now() - c.mailAt < MAIL_GAP_MS) return end({ error: 'too_soon' });
    // Өөр ажил илгээж байна, эсвэл дээрх шалгалт удаж, илгээх хугацаа үлдээгүй
    if (to.some(leased) || now() - startedAt > LIGHT_BUDGET_MS) return end({ error: 'busy' });
    // Илгээхийн ӨМНӨ тоолно: давхардахаас хамгаалах тэмдэг Google-д байхгүй
    const claimed = { mails: c.mails + 1, mailAt: now(), ...Object.fromEntries(to.map((who) => [LETTERS[who], claimLetter(letter(who), c, want[who], now())])) };
    try {
      await store.put(id, claimed, got.updateTime);
    } catch (e) {
      if (!conflict(e)) throw e;
      return end({ error: 'busy' });
    }
    const after = { ...c, ...claimed };
    const posts = await Promise.all(to.map((who) => post(after, { who, want: want[who], kind: 'again' }, settings)));
    const done = await record(id, (cur) => Object.assign({}, ...to.map((who, i) => landed(cur, who, want[who].sig, posts[i].letter))), settings, { light: null, more: false });
    const reached = people.filter((who) => went.includes(who) || (to.includes(who) && !posts[to.indexOf(who)].error));
    if (!reached.length) throw posts[0].error;
    return done ? { c: done.c, settings, how: went.length ? 'invite' : 'mail', who: reached } : { error: 'not_found' };
  }

  /**
   * Админ «Устгах» (үйлчлүүлэгч мэдээллээ устгуулахыг хүссэн). Ирээдүйн үзлэгт — зөвхөн хариулт, зураг: урилга, цаг хэвээр, асуумжаа дахин
   * бөглөж болно. Өнгөрсөн, эсвэл цуцалсныг нь урилга авсан хүн бүрд хэлсэн үзлэг — манай бүх бичлэг.
   * @param {string} id @param {'form'|'all'} how админ юу устгахыг БАТАЛСАН: хуудсаа нээснээс хойш үзлэг дуусаж, цуцлагдвал өөр болно → юу ч устгахгүй (`changed`)
   * @returns {Promise<{ how: 'all', left: string[] } | { how: 'form', left: string[], c: object, settings: object } | { how: 'changed', c: object, settings: object } | { error: string }>}
   *   left = бичлэг нь устсан ч зургийн сан / Google-ээс хараахан арилгаж чадаагүй нь (`finish`): шалгагч өөрөө дуусгана
   */
  async function erase(id, how) {
    const got = await store.get(id);
    if (!got) return { error: 'not_found' };
    const all = (c) => canRemove(c, now());
    if (all(got.c) !== (how === 'all')) return { how: 'changed', c: got.c, settings: await rules() };
    if (how === 'all') {
      const left = await bury(id, all);
      return left ? { how, left } : { error: 'busy' };
    }
    const done = await wipe(id, { byRequest: true, when: (c) => !all(c) });
    return done ? { how, left: done.clean ? [] : ['photos'], c: done.c, settings: await rules() } : { error: 'busy' };
  }

  return { advance, start, adopt, acknowledge, fixEmail, resend, erase };
}
