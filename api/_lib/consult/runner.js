/**
 * «Онлайн үзлэг» — ГҮЙЦЭТГЭГЧ: үзлэгийг бүртгэж, UB Beauty-ээс төлөвийг шалгаж, урилгыг илгээх / шинэчлэх / цуцлах. Дүрэм нь flow.js-д
 * (цэвэр), энд зөвхөн дараалал. Гурван дуудагч ижил замаар орно: үйлчлүүлэгчийн хөтөч (public-api.js), 5 минутын шалгагч
 * (sweep.js), админ (visits-admin.js) — тиймээс хөтчөө хаасан хүний урилга ч явна.
 *
 * Нэг үзлэгт НЭГ урилга явахыг юу баталдаг вэ:
 *   1. Илгээхийн ӨМНӨ «түрээс» авна (уншсан хувилбар хэвээр бол л `inv.state = sending`) — зэрэг ирсэн хоёр дахь ажил илгээхгүй.
 *   2. Календарийн тэмдэглэлийн id = захиалгаас тооцсон, тогтмол — давтсан илгээлт шинэ тэмдэглэл үүсгэхгүй.
 *   3. Урьд нэг ч удаа оролдсон бол ЭХЛЭЭД Google-ээс уншина: тэмдэглэл хүссэн баримттай (`sig`) таарвал юу ч илгээхгүй.
 *   4. Үр дүн нь тодорхойгүй (хариу ирээгүй) бол түрээс дуустал хүлээгээд 3-р алхмаар үргэлжилнэ.
 * Урилгын ЗАХИДАЛ (flow.js planLetter) мөн түрээстэй, гэхдээ явсан эсэхийг нь Google-ээс асуух боломжгүй (зөвшөөрөл = зөвхөн илгээх) тул
 * тодорхойгүй үлдсэнийг дахин явуулахгүй.
 *
 * Лог = тогтмол мессеж + код. Нэр, хаяг, утас, холбоос, захиалгын дугаар логлохгүй.
 */
import { isConsultService } from '../../../assets/js/consult-rules.js';
import { buildConsultChange, buildConsultEvent } from './calendar.js';
import {
  canFix, claimLetter, decide, eventId, isOver, LEASE_MS, letterRefused, LETTERS, letterSent, letterUnsure, letterView, MAX_EMAIL_FIXES, NO_INVITE, planNext, purgeAt,
  readConsult, resendPlan, retryDelay, schedule, wantedInvite, wantedLetter,
} from './flow.js';
import { GoogleError, googleCode, notSent, refusedByGoogle } from './google-http.js';
import { inviteMail } from './invite-mail.js';
import { noticesByRev } from './settings.js';
import { inviteDescription, inviteTitle } from './texts.js';

/** UB Beauty-ээс саяхан (энэ хугацаанд) уншсан бол дахин уншихгүй: хөтөч төлөвөө хэдэн секунд тутам асуудаг */
export const UB_FRESH_MS = 3_000;
/** Хуучин тэмдэглэлийг календариас арилгаж чадахгүй бол энэ хугацаанд өдөр бүр оролдоод, дараа нь манай санг ямар ч байсан устгана */
export const PURGE_GRACE_MS = 14 * 86_400_000;
/** Админ нэг үзлэгийн урилгын захидлыг дахин илгээх дээд тоо, завсар */
export const MAX_MAILS = 5;
export const MAIL_GAP_MS = 60_000;
const DAY = 86_400_000;
/**
 * Урилга явсны дараа НЭГ хүсэлтэд үргэлжлүүлэн хийж болох алхмууд: Meet холбоос, хоёр захидал, нээлттэй болгох. Хүсэлт эхэлснээс хойш энэ
 * хугацаанаас хэтэрсэн бол дараагийн удаа үлдээнэ: Google-ийн нэг хүсэлт 12 с хүртэл үргэлжилж болох бөгөөд үйлчлүүлэгчийн хөтөч Meet
 * холбоосоо 25 с л хүлээдэг (функцийн хугацаа 30 с).
 */
const LIGHT = new Set(['meet', 'letter', 'access']);
const LIGHT_BUDGET_MS = 11_000;
const MAX_STEPS = 6;

const conflict = (e) => Boolean(e && e.isPrecondition);
const LINKLESS = new Set(['not_configured', 'not_connected', 'reconnect']);

/**
 * @param {{ store: any, ub: { read(id: string): Promise<any> }, calendar: any, meet: { open(link: string): Promise<any> },
 *   mailer: { send(m: object): Promise<any> }, now?: () => number, log?: (m: string) => void }} deps
 */
export function createRunner(deps) {
  const { store, ub, calendar, meet, mailer } = deps;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((m) => console.warn(m));

  /** id → энэ instance UB Beauty-ээс сүүлд уншсан цаг: өөрчлөлтгүй уншилтыг санд бичдэггүй тул давтамжийг мөн эндээс барина */
  const seen = new Map();
  const readUb = (id) => {
    if (seen.size > 500) seen.clear();
    seen.set(id, now());
    return ub.read(id);
  };

  const stateFields = (c) => ({
    state: c.state, why: c.why, refund: c.refund, missing: c.missing, startMs: c.startMs, endMs: c.endMs, doctorId: c.doctorId, doctorName: c.doctorName,
    ub: c.ub, bookedAt: c.bookedAt, cancelledAt: c.cancelledAt, nextAt: c.nextAt, purgeAt: c.purgeAt,
  });
  /** Зөвхөн «хэзээ шалгасан» ялгаатай юу — тэгвэл бичихгүй (хөтөч төлбөр хүлээхдээ хэдэн секунд тутам асуудаг) */
  const facts = (c) => JSON.stringify({ ...stateFields(c), ub: { ...c.ub, at: 0 }, nextAt: 0, purgeAt: 0 });
  /** Үйлчлүүлэгчийн ЧАГТАЛСАН бичвэр (дараа нь тохиргоонд өөрчилсөн ч энэ үзлэгт хэвээр) */
  const agreed = (c) => (c.consent.refund && c.consent.reschedule ? { refund: c.consent.refund, reschedule: c.consent.reschedule } : undefined);
  const eventFacts = (c, want) => ({
    title: inviteTitle(),
    description: inviteDescription({ customerName: `${c.lastName} ${c.firstName}`, doctorName: c.doctorName, startMs: c.startMs, endMs: c.endMs, notices: agreed(c) }),
    startMs: c.startMs, endMs: c.endMs, guests: want.guests, sig: want.sig,
  });
  /** Google-ийн холболт өөрөө тасарсан (эзэмшигч дахин холбох ёстой) — тэр хүртэл ойр ойрхон оролдоно */
  const broken = (e) => e instanceof GoogleError && (LINKLESS.has(e.kind) || e.status === 401);
  /** «Илгээж байна» тэмдэг. Үр дүн нь тодорхойгүй болбол зочдод хуучин, шинэ хоёр цагийн аль нь ч очсон байж болно → хожуу нь `at` */
  const claim = ({ inv, startMs }, op) => ({
    ...inv, state: 'sending', gen: inv.gen || 1, tries: inv.tries + 1, leaseUntil: now() + LEASE_MS, nextTry: 0, at: op === 'sync' ? Math.max(inv.at, startMs) : inv.at,
  });

  /** Урилгыг хүссэн байдалд хүргэнэ: байхгүй бол үүсгэнэ, өөр бол өөрчилнө, таарч байвал юу ч илгээхгүй */
  async function sync(c, want, first, startedAt) {
    let inv = c.inv;
    const facts = eventFacts(c, want);
    const next = async () => { inv = { ...inv, gen: inv.gen + 1 }; await store.putResult(c.id, { inv }); };
    const insert = () => { const id = eventId(c.id, inv.gen); return calendar.insert(buildConsultEvent({ id, requestId: id, kind: 'visit', ...facts }), { startedAt }); };
    /** Google-д байгаа тэмдэглэл → Meet (хэрэгтэй бол өөрчилнө); байхгүй / цуцлагдсан бол null */
    const settle = async () => {
      const cur = await calendar.read(eventId(c.id, inv.gen));
      if (!cur.found) return null;
      // Урьд цуцлагдсан (эсвэл хүн календариас устгасан) тэмдэглэлийг сэргээхгүй — шинэ дугаараар үүсгэнэ
      if (cur.cancelled) { await next(); return null; }
      return cur.sig === want.sig ? cur.meet : (await calendar.patch(eventId(c.id, inv.gen), buildConsultChange(facts, cur.attendees))).meet;
    };
    let got = first ? null : await settle();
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
    return { ...NO_INVITE, state: 'sent', gen: inv.gen, sig: want.sig, at: c.startMs, sentAt: now(), meet: got.link || (same ? c.inv.meet : ''), access: same ? c.inv.access : '' };
  }

  /** Төлөвлөсөн ажлыг хийж, урилгын шинэ төлвийг буцаана. Google-ийн алдаа шидэхгүй (төлөвт бичнэ). */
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
        if (cur.found && !cur.cancelled && cur.meet.link) return { ...inv, meet: cur.meet.link, checks: 0, nextTry: 0 };
        return { ...inv, checks: inv.checks + 1, nextTry: now() + (inv.checks < 3 ? 15_000 : 300_000) };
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
   * @param {{ who: 'customer'|'doctor', want: { to: string }, kind: string, was?: number, newDoctor?: boolean }} op
   * @returns {Promise<{ letter: object, error?: Error }>}
   */
  async function post(c, op) {
    const claimed = c[LETTERS[op.who]];
    try {
      const mail = inviteMail({
        to: op.who, kind: op.kind, was: op.was, newDoctor: op.newDoctor, lastName: c.lastName, firstName: c.firstName, doctorName: c.doctorName,
        startMs: c.startMs, endMs: c.endMs, meet: c.inv.meet, paid: c.ub.pay === 'paid', notices: agreed(c),
      });
      await mailer.send({ to: op.want.to, ...mail });
      return { letter: letterSent(claimed, now()) };
    } catch (e) {
      if (!(e instanceof GoogleError) && !notSent(e)) throw e;
      const code = e instanceof GoogleError ? googleCode(e) : 'internal';
      log(`[consult] захидал: амжилтгүй (${code})`);
      return { letter: notSent(e) ? letterRefused(claimed, code, broken(e), now()) : letterUnsure(claimed), error: e };
    }
  }

  /**
   * Алхмын үр дүнг (`patch` = урилга эсвэл нэг захидлын талбар) бичиж, дараагийнхыг төлөвлөнө — баримтыг ДАХИН уншиж: илгээж байх
   * хооронд үйлчлүүлэгч и-мэйлээ зассан, цаг шилжсэн байж болно (тэгвэл дараагийн ажил шууд товлогдоно).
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
      const fields = { ...patch };
      let after = { ...cur.c, ...patch };
      const then = planNext(after, settings, now());
      const go = more && LIGHT.has(then.op) ? then : null;
      let at = then.op === 'wait' ? then.at : now();
      if (go && go.op === 'letter') {
        const key = LETTERS[go.who];
        fields[key] = claimLetter(after[key], after, go.want, now());
        at = fields[key].leaseUntil;
      }
      const base = schedule(after, now()).nextAt;
      fields.nextAt = then.op === 'none' ? base : Math.min(base, at);
      after = { ...after, ...fields };
      try {
        await store.put(id, fields, cur.updateTime);
        return { c: after, go };
      } catch (e) {
        if (e && e.isNotFound) return null;
        if (!conflict(e)) throw e;
        // Байнга өөрчлөгдөж байвал (бараг боломжгүй) үр дүнг ямар ч байсан бичээд, шалгагчид шууд дахин өгнө
        if (i >= 4) { await store.putResult(id, { ...patch, nextAt: now() }); return { c: { ...cur.c, ...patch }, go: null }; }
      }
    }
  }

  /** Илгээсэн урилга календарьт байхгүй / цуцлагдсан нь ТОДОРХОЙ юу (уншиж чадаагүй бол үгүй) */
  async function lost(c) {
    try {
      const cur = await calendar.read(eventId(c.id, c.inv.gen));
      return !cur.found || cur.cancelled;
    } catch (e) {
      if (!(e instanceof GoogleError)) throw e;
      return false;
    }
  }

  /** Хадгалах хугацаа дууссан үзлэг: календарийн тэмдэглэл (мэдэгдэлгүй), дараа нь манай баримт */
  async function purge(c) {
    if (c.inv.gen > 0 && c.inv.state !== 'cancelled') {
      try {
        await calendar.cancel(eventId(c.id, c.inv.gen), { silent: true });
      } catch (e) {
        if (!(e instanceof GoogleError)) throw e;
        if (now() - purgeAt(c, now()) < PURGE_GRACE_MS) {
          log(`[consult] хуучин тэмдэглэл арилгаж чадсангүй (${googleCode(e)})`);
          await store.touch(c.id, now() + DAY);
          return;
        }
      }
    }
    await store.remove(c.id);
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
    let settings = await store.settings();
    const got = await store.get(id);
    if (!got || (opts.ver && got.c.token !== opts.ver)) return null;
    const { c, updateTime } = got;
    const unpaid = c.state === 'awaiting' || c.state === 'lapsed';
    if (!unpaid && c.endMs > 0 && purgeAt(c, now()) <= now()) { await purge(c); return null; }

    const read = opts.force === true || (!isOver(c, now()) && now() - Math.max(c.ub.at, seen.get(id) ?? 0) >= UB_FRESH_MS);
    let next = read ? decide(c, await readUb(id), now()) : c;
    // Төлөөгүй захиалгыг устгахын өмнө сүүлийн удаа шалгасан байна (дээр); UB Beauty уншигдахгүй бол дээд тал нь нэг өдөр хойшлуулна
    if ((next.state === 'awaiting' || next.state === 'lapsed') && purgeAt(next, now()) <= now() && (!next.ub.err || now() - purgeAt(next, now()) > DAY)) {
      await store.remove(id);
      return null;
    }
    if (opts.force) {
      const retry = (l) => ({ ...l, fail: { ...l.fail, next: 0 } });
      next = { ...next, inv: { ...next.inv, nextTry: 0, checks: 0 }, letterCustomer: retry(next.letterCustomer), letterDoctor: retry(next.letterDoctor) };
      // Хүн календариас гараар устгасан урилгыг (манай санд «илгээсэн» хэвээр) дахин илгээнэ
      if (next.inv.state === 'sent' && wantedInvite(next, settings, now()) && await lost(next)) next.inv = { ...next.inv, sig: '' };
    }
    let plan = planNext(next, settings, now());
    if (plan.op !== 'none' && plan.op !== 'wait') {
      // Ажлын өмнө тохиргоог ШИНЭЭР уншина: өөр instance-ийн 15 секундын хуучин хуулбар дөнгөж сольсон эмчийн хаягийг буцааж болохгүй
      settings = await store.settings(true);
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
      const key = LETTERS[plan.who];
      claimed[key] = claimLetter(next[key], next, plan.want, now());
      lease = claimed[key].leaseUntil;
    }
    next = { ...next, ...claimed };
    next = { ...next, ...schedule(next, now()) };
    // Ажил дундаа тасарвал (функц унтарсан) түрээс дуусмагц шалгагч үргэлжлүүлнэ
    const soon = lease || (plan.op === 'wait' ? plan.at : 0);
    if (soon) next.nextAt = Math.min(next.nextAt, soon);

    if (lease || opts.force || c.nextAt <= now() || facts(next) !== facts(c)) {
      const all = { inv: next.inv, letterCustomer: next.letterCustomer, letterDoctor: next.letterDoctor };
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
      const patch = op.op === 'letter' ? { [LETTERS[op.who]]: (await post(next, op)).letter } : { inv: await act(next, op, first, startedAt) };
      // Урилга дахин өөрчлөгдөх (шинэ цаг, хаяг) бол шинэ түрээс хэрэгтэй → дараагийн удаа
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
   * @param {{ id: string, phone: string, lastName: string, firstName: string, email: string, rev: string, test: boolean }} v
   * @returns {Promise<{ token: number } | { error: 'reload'|'busy'|'not_found'|'not_consult'|'gone' }>}
   */
  async function start(v) {
    const notices = noticesByRev(await store.settings(), v.rev, now());
    if (!notices) return { error: 'reload' };
    const b = await readUb(v.id);
    if (b.error) return { error: 'busy' };
    // Утас таарахгүйг «алга»-тай ижил хариулна: дугаар мэдсэн хүн захиалга байгаа эсэхийг тандаж чадахгүй
    if (!b.found || !b.phone || b.phone !== v.phone) return { error: 'not_found' };
    if (!isConsultService(b.serviceId)) return { error: 'not_consult' };
    if (b.status === 'cancelled') return { error: 'gone' };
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
   * И-мэйл засах. Урилга явсан байсан бол хуучин хаягт цуцалсан, шинэ хаягт урилга очно (advance → sync).
   * @param {string} id @param {string} email цэвэрлэсэн хаяг @param {{ admin?: boolean, startedAt?: number, ver?: number }} [opts]
   */
  async function fixEmail(id, email, opts = {}) {
    for (let i = 0; ; i += 1) {
      const got = await store.get(id);
      if (!got || (opts.ver && got.c.token !== opts.ver)) return { error: 'not_found' };
      const { c, updateTime } = got;
      if (!canFix(c, now())) return { error: 'closed' };
      if (c.email === email) break;
      if (!opts.admin && c.fixes >= MAX_EMAIL_FIXES) return { error: 'too_many' };
      try {
        // Хаяг буруугаас болж татгалзсан байж болно: шинэ хаягаар завсар хүлээхгүй, шууд оролдоно
        const retry = c.inv.state === 'failed' ? { inv: { ...c.inv, tries: 0, nextTry: 0 } } : {};
        await store.put(id, { email, fixes: c.fixes + (opts.admin ? 0 : 1), nextAt: Math.min(c.nextAt, now()), ...retry }, updateTime);
        break;
      } catch (e) {
        if (!conflict(e)) throw e;
        if (i >= 2) return { error: 'busy' };
      }
    }
    return (await advance(id, { startedAt: opts.startedAt })) ?? { error: 'not_found' };
  }

  /**
   * Админ «Дахин илгээх»: хараахан яваагүй / хуучирсан урилга, захидлыг илгээж, очсон эсэх нь тодорхойгүй хүнд захидлыг нь дахин явуулна.
   * Бүгдэд очсон бол Google ижил урилгыг дахин илгээдэггүй тул үйлчлүүлэгчид захидлыг нь дахин.
   *   who — энэ удаад захидал очсон хүмүүс
   *   how — invite: дутууг нь илгээв · mail: өмнөхийг нь дахин илгээв · calendar: зөвхөн Google-ийн урилга явав · changed, none: юу ч яваагүй
   * Захидлыг дахин илгээхэд хэнд ч очоогүй бол Google-ийн алдааг шиднэ.
   * @param {string} id
   * @param {{ startedAt?: number, to?: string[] }} [opts] to = цонхонд нэрлэсэн хүмүүс. Энэ хооронд өөр болсон бол (хуудас хуучирсан, өөр ажилтан
   *   түрүүлсэн) юу ч хийхгүй (`changed`): нэрлээгүй хүнд захидал очуулахгүй
   */
  async function resend(id, opts = {}) {
    const startedAt = opts.startedAt ?? now();
    const before = await store.get(id);
    if (!before) return { error: 'not_found' };
    if (before.c.state !== 'booked' || before.c.endMs <= now()) return { error: 'closed' };
    const current = await store.settings(true);
    const plan = resendPlan(before.c, current, now());
    if (opts.to && String(opts.to) !== String(plan.who)) return { c: before.c, settings: current, how: 'changed', who: [] };
    const r = await advance(id, { startedAt, force: true });
    const got = r && await store.get(id);
    if (!got) return { error: 'not_found' };
    const { c } = got;
    const { settings } = r;
    const people = Object.keys(LETTERS);
    const letter = (who) => c[LETTERS[who]];
    const state = (who) => letterView(c, settings, who, now()).state;
    const leased = (who) => letter(who).leaseUntil > now();
    const went = people.filter((who) => letter(who).state === 'sent' && letter(who).at > before.c[LETTERS[who]].at);
    const synced = c.inv.sentAt > before.c.inv.sentAt;
    /** Энэ удаад явсан зүйл байвал түүнийг хэлнэ: үлдсэн нь дэлгэрэнгүйд дутуу гэж харагдана */
    const end = (other) => (went.length || synced ? { c, settings, how: went.length ? 'invite' : 'calendar', who: went } : other);
    const want = Object.fromEntries(people.map((who) => [who, wantedLetter(c, settings, who, now())]));
    const unsure = people.filter((who) => want[who] && state(who) === 'unsure');
    // Хариу нь ирээгүй захидал түрээс дуустал хожуу явж болно: одоо давтвал хоёр очно → хүлээнэ
    const to = unsure.length ? unsure.filter((who) => !leased(who)) : plan.again && want.customer && !went.length ? ['customer'] : [];
    if (!to.length) return end(plan.who.some((who) => state(who) === 'sending') ? { error: 'busy' } : { c, settings, how: 'none', who: [] });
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
    const posts = await Promise.all(to.map((who) => post(after, { who, want: want[who], kind: 'again' })));
    const result = Object.fromEntries(to.map((who, i) => [LETTERS[who], posts[i].letter]));
    await store.putResult(id, result);
    const reached = people.filter((who) => went.includes(who) || (to.includes(who) && !posts[to.indexOf(who)].error));
    if (!reached.length && !synced) throw posts[0].error;
    return { c: { ...after, ...result }, settings, how: went.length ? 'invite' : reached.length ? 'mail' : 'calendar', who: reached };
  }

  return { advance, start, fixEmail, resend };
}
