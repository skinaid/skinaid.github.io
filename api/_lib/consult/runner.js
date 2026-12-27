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
 *
 * Лог = тогтмол мессеж + код. Нэр, хаяг, утас, холбоос, захиалгын дугаар логлохгүй.
 */
import { isConsultService } from '../../../assets/js/consult-rules.js';
import { buildConsultChange, buildConsultEvent } from './calendar.js';
import {
  canFix, decide, eventId, isOver, LEASE_MS, MAX_EMAIL_FIXES, NO_INVITE, planInvite, purgeAt, readConsult, retryDelay, schedule, wantedInvite,
} from './flow.js';
import { GoogleError, googleCode, refusedByGoogle } from './google-http.js';
import { noticesByRev } from './settings.js';
import { inviteDescription, inviteTitle, visitMail } from './texts.js';

/** UB Beauty-ээс саяхан (энэ хугацаанд) уншсан бол дахин уншихгүй: хөтөч төлөвөө хэдэн секунд тутам асуудаг */
export const UB_FRESH_MS = 3_000;
/** Хуучин тэмдэглэлийг календариас арилгаж чадахгүй бол энэ хугацаанд өдөр бүр оролдоод, дараа нь манай санг ямар ч байсан устгана */
export const PURGE_GRACE_MS = 14 * 86_400_000;
/** Админаас нэг үзлэгт илгээх холбоосын захидлын дээд тоо, завсар */
export const MAX_MAILS = 5;
export const MAIL_GAP_MS = 60_000;
const DAY = 86_400_000;
/** Захидал явуулдаггүй алхмууд; хүсэлт эхэлснээс хойш энэ хугацаанаас хэтэрсэн бол дараагийн удаа үлдээнэ (функцийн хугацаа 30 с) */
const LIGHT = new Set(['meet', 'access']);
const LIGHT_BUDGET_MS = 15_000;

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
  const eventFacts = (c, want) => ({
    title: inviteTitle(),
    description: inviteDescription({
      customerName: `${c.lastName} ${c.firstName}`, doctorName: c.doctorName, startMs: c.startMs, endMs: c.endMs,
      // Үйлчлүүлэгчийн ЧАГТАЛСАН бичвэр (дараа нь тохиргоонд өөрчилсөн ч энэ үзлэгт хэвээр)
      notices: c.consent.refund && c.consent.reschedule ? { refund: c.consent.refund, reschedule: c.consent.reschedule } : undefined,
    }),
    startMs: c.startMs, endMs: c.endMs, guests: want.guests, sig: want.sig,
  });
  /** «Илгээж байна» тэмдэг. Үр дүн нь тодорхойгүй болбол зочдод хуучин, шинэ хоёр цагийн аль нь ч очсон байж болно → хожуу нь `at` */
  const claim = ({ inv, startMs }, op) => ({
    ...inv, state: 'sending', gen: inv.gen || 1, tries: inv.tries + 1, leaseUntil: now() + LEASE_MS, nextTry: 0, at: op === 'sync' ? Math.max(inv.at, startMs) : inv.at,
  });

  /** Урилгыг хүссэн байдалд хүргэнэ: байхгүй бол үүсгэнэ, өөр бол өөрчилнө, таарч байвал юу ч илгээхгүй */
  async function sync(c, want, first, startedAt) {
    let inv = c.inv;
    const facts = eventFacts(c, want);
    const next = async () => { inv = { ...inv, gen: inv.gen + 1 }; await store.putInvite(c.id, inv); };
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
      const broken = e instanceof GoogleError && (LINKLESS.has(e.kind) || e.status === 401);
      return { ...last, state: 'failed', err: code, leaseUntil: 0, nextTry: now() + retryDelay(last.tries, broken) };
    }
  }

  /**
   * Урилгын үр дүнг бичиж, дараагийн алхмыг төлөвлөнө — баримтыг ДАХИН уншиж: илгээж байх хооронд үйлчлүүлэгч и-мэйлээ зассан,
   * цаг шилжсэн байж болно (тэгвэл дараагийн ажил шууд товлогдоно).
   * @param {object|null} light түрээсгүй хөнгөн алхмын (meet, access) эхэлсэн үеийн урилга: энэ хооронд өөр ажил урилгад гар хүрсэн
   *   бол үр дүнг ХАЯНА — түүний «илгээж байна» тэмдгийг дарвал гурав дахь ажил давхар илгээнэ
   * @returns {Promise<{ c: object, then: ReturnType<typeof planInvite> } | null>} null = баримт устсан
   */
  async function record(id, inv, settings, light) {
    for (let i = 0; ; i += 1) {
      const cur = await store.get(id);
      if (!cur) return null;
      if (light && (cur.c.inv.state !== 'sent' || cur.c.inv.gen !== light.gen || cur.c.inv.sig !== light.sig)) return { c: cur.c, then: { op: 'none' } };
      const after = { ...cur.c, inv };
      const then = planInvite(after, settings, now());
      const base = schedule(after, now()).nextAt;
      after.nextAt = then.op === 'none' ? base : Math.min(base, then.op === 'wait' ? then.at : now());
      try {
        await store.put(id, { inv, nextAt: after.nextAt }, cur.updateTime);
        return { c: after, then };
      } catch (e) {
        if (e && e.isNotFound) return null;
        if (!conflict(e)) throw e;
        // Байнга өөрчлөгдөж байвал (бараг боломжгүй) үр дүнг ямар ч байсан бичээд, шалгагчид шууд дахин өгнө
        if (i >= 4) { await store.putInvite(id, inv, { nextAt: now() }); return { c: after, then: { op: 'none' } }; }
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
   *           БИШ), урилга календарьт байгаа эсэхийг мөн тулгана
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
      next = { ...next, inv: { ...next.inv, nextTry: 0, checks: 0 } };
      // Хүн календариас гараар устгасан урилгыг (манай санд «илгээсэн» хэвээр) дахин илгээнэ
      if (next.inv.state === 'sent' && wantedInvite(next, settings, now()) && await lost(next)) next.inv = { ...next.inv, sig: '' };
    }
    let plan = planInvite(next, settings, now());
    if (plan.op === 'sync') {
      // Илгээхийн өмнө тохиргоог ШИНЭЭР уншина: өөр instance-ийн 15 секундын хуучин хуулбар дөнгөж сольсон эмчийн хаягийг буцааж болохгүй
      settings = await store.settings(true);
      plan = planInvite(next, settings, now());
    }
    const send = plan.op === 'sync' || plan.op === 'cancel';
    const first = next.inv.gen === 0;
    if (send) next = { ...next, inv: claim(next, plan.op) };
    next = { ...next, ...schedule(next, now()) };
    // Ажил дундаа тасарвал (функц унтарсан) түрээс дуусмагц шалгагч үргэлжлүүлнэ
    const soon = send ? next.inv.leaseUntil : plan.op === 'wait' ? plan.at : 0;
    if (soon) next.nextAt = Math.min(next.nextAt, soon);

    if (send || opts.force || c.nextAt <= now() || facts(next) !== facts(c)) {
      try {
        await store.put(id, { ...stateFields(next), ...(send || opts.force ? { inv: next.inv } : {}) }, updateTime);
      } catch (e) {
        if (!conflict(e)) throw e;
        // Өөр ажил түрүүлж өөрчилсөн: түүнийг нь гүйцээг, одоогийн байдлыг л буцаана
        const cur = await store.get(id);
        return cur ? { c: cur.c, settings } : null;
      }
    }
    let op = plan;
    for (let step = 0; op.op !== 'none' && op.op !== 'wait'; step += 1) {
      const done = await record(id, await act(next, op, first, startedAt), settings, LIGHT.has(op.op) ? next.inv : null);
      if (!done) return null;
      next = done.c;
      // Урилга явсны дараах хөнгөн алхмуудыг (Meet холбоос, нээлттэй болгох) хугацаа байвал шууд хийнэ; шинэ илгээлт = шинэ түрээс → дараагийн удаа
      if (step >= 2 || !LIGHT.has(done.then.op) || now() - startedAt > LIGHT_BUDGET_MS) break;
      op = done.then;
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
   * Админ «Дахин илгээх»: урилга хараахан яваагүй / хуучирсан бол түүнийг илгээнэ (`how: 'invite'`); явсан бол Google ижил урилгыг
   * дахин илгээдэггүй тул Meet холбоостой өөрийн захидлыг үйлчлүүлэгчид явуулна (`how: 'mail'`).
   */
  async function resend(id, opts = {}) {
    const before = await store.get(id);
    if (!before) return { error: 'not_found' };
    if (before.c.state !== 'booked' || before.c.endMs <= now()) return { error: 'closed' };
    const r = await advance(id, { startedAt: opts.startedAt, force: true });
    if (!r) return { error: 'not_found' };
    if (r.c.inv.sentAt > before.c.inv.sentAt) return { ...r, how: 'invite' };
    if (r.c.state !== 'booked' || r.c.inv.state !== 'sent' || !r.c.inv.meet) return { ...r, how: 'none' };
    const got = await store.get(id);
    if (!got) return { error: 'not_found' };
    const { c } = got;
    if (c.mails >= MAX_MAILS) return { error: 'too_many' };
    if (now() - c.mailAt < MAIL_GAP_MS) return { error: 'too_soon' };
    // Захидлыг давхардахаас хамгаалах тэмдэг Google-д байхгүй: илгээхийн ӨМНӨ тоолно, автоматаар ДАХИН ОРОЛДОХГҮЙ
    try {
      await store.put(id, { mails: c.mails + 1, mailAt: now() }, got.updateTime);
    } catch (e) {
      if (!conflict(e)) throw e;
      return { error: 'busy' };
    }
    await mailer.send({ to: c.email, ...visitMail({ firstName: c.firstName, doctorName: c.doctorName, startMs: c.startMs, endMs: c.endMs, link: c.inv.meet }) });
    return { c: { ...c, mails: c.mails + 1, mailAt: now() }, settings: r.settings, how: 'mail' };
  }

  return { advance, start, fixEmail, resend };
}
