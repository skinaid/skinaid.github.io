/**
 * «Онлайн үзлэг» — төлөв шилжилтийн ДҮРЭМ (цэвэр функцүүд: сүлжээ, сан, цаг байхгүй — бүгдийг дуудагч өгнө).
 * Гүйцэтгэгч = runner.js. Баримт = `consults/{UB Beauty-ийн захиалгын id}` (store.js).
 *
 * Төлөв (`state`):
 *   awaiting  — бүртгэгдсэн, төлбөр хүлээж буй
 *   booked    — UB Beauty «баталгаажсан» гэсэн (төлөгдсөн) → урилга хэрэгтэй
 *   lapsed    — төлөгдөлгүй цуцлагдсан (хугацаа дууссан)
 *   cancelled — баталгаажсаны / төлсний ДАРАА цуцлагдсан → урилгыг цуцална
 * Урилгын төлөв (`inv.state`): none · sending (илгээж буй / үр дүн нь тодорхойгүй) · sent · failed · cancelled.
 *
 * Гол зарчим:
 *   · Үнэний эх = UB Beauty. Хөтөч юу гэж хэлснээс үл хамаарна.
 *   · ЗӨВХӨН тодорхой хариугаар урагшилна: уншиж чадаагүй, захиалга олдоогүй (404) бол төлөвийг ӨӨРЧЛӨХГҮЙ — түлхүүр солигдох,
 *     түр саатал бүх үйлчлүүлэгчид «цуцлагдлаа» гэсэн захидал явуулах шалтгаан болох ёсгүй.
 *   · Урилга хэрэгтэй эсэхийг `sig` (цаг, эмч, хоёр хаяг) шийднэ: бичвэрийн загвар өөрчлөгдсөнөөс болж хуучин урилгууд дахин
 *     илгээгдэхгүй; цаг, эмч, хаяг өөрчлөгдвөл л шинэчилнэ.
 */
import { cleanEmail, isConsultService, maskEmail } from '../../../assets/js/consult-rules.js';
import { sha256hex } from './crypto.js';
import { doctorEmail } from './settings.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Хадгалах хугацаа (эзэмшигчийн баталсан: төлөөгүй 24 цаг, хийгдсэн үзлэг 12 сар); цуцлагдсан / буцаалттай — маргаан шийдэх 90 хоног */
export const KEEP_UNPAID_MS = DAY;
export const KEEP_VISIT_MS = 365 * DAY;
export const KEEP_CLOSED_MS = 90 * DAY;
/** Илгээж буй ажлын «түрээс»: энэ хугацаанд өөр ажил урилгад хүрэхгүй. Функцийн дээд хугацаанаас (60 с) хангалттай урт. */
export const LEASE_MS = 2 * MIN;
/** Үйлчлүүлэгч өөрөө и-мэйлээ засах дээд тоо */
export const MAX_EMAIL_FIXES = 3;
/** Үзлэгийн дараа хэр удаан UB Beauty-г ажиглах вэ: ирээгүй хүний ИЖИЛ захиалгыг ресепшн хожим өөр өдөр рүү зөөж болно → шинэ цагийн урилга */
export const WATCH_AFTER_MS = 30 * DAY;
/** Төлсөн эсэх нь ТОДОРХОЙГҮЙ хэвээр үлдсэн бүртгэлийг үзлэгийн өдрөөс хойш хадгалах хугацаа */
export const KEEP_UNSURE_MS = 3 * DAY;
/** Meet холбоос хүлээх / нээлттэй болгохыг оролдох дээд тоо */
export const MAX_CHECKS = 8;

const STATES = ['awaiting', 'booked', 'lapsed', 'cancelled'];
const INVITE = ['none', 'sending', 'sent', 'failed', 'cancelled'];
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);

export const NO_INVITE = Object.freeze({
  state: 'none', gen: 0, sig: '', at: 0, meet: '', sentAt: 0, tries: 0, err: '', nextTry: 0, leaseUntil: 0, checks: 0, access: '', accessErr: '',
});

function readInvite(v) {
  const d = obj(v);
  return {
    state: INVITE.includes(d.state) ? d.state : 'none',
    gen: num(d.gen),                 // календарийн тэмдэглэлийн дугаар (устгагдсаныг дахин үүсгэхэд +1); 0 = хэзээ ч оролдоогүй
    sig: str(d.sig, 64),             // зочдод хамгийн сүүлд ОЧСОН урилгын баримт
    at: num(d.at),                   // тэр урилгын эхлэх цаг (илгээж буй үед: очсон байж болох хамгийн хожуу нь)
    meet: str(d.meet, 120),
    sentAt: num(d.sentAt),
    tries: num(d.tries),
    err: str(d.err, 80),
    nextTry: num(d.nextTry),
    leaseUntil: num(d.leaseUntil),
    checks: num(d.checks),
    access: d.access === 'open' ? 'open' : '',
    accessErr: str(d.accessErr, 80),
  };
}

/** Сангийн баримт → бүрэн, цэвэр хэлбэр (дутуу / буруу талбар = аюулгүй анхны утга) */
export function readConsult(id, data) {
  const d = obj(data);
  const c = obj(d.consent);
  const u = obj(d.ub);
  return {
    id,
    test: d.test === true,
    state: STATES.includes(d.state) ? d.state : 'awaiting',
    why: str(d.why, 20),
    refund: d.refund === true,
    missing: d.missing === true,
    lastName: str(d.lastName, 60),
    firstName: str(d.firstName, 60),
    email: cleanEmail(d.email),
    doctorId: str(d.doctorId, 36),
    doctorName: str(d.doctorName, 80),
    startMs: num(d.startMs),
    endMs: num(d.endMs),
    consent: { at: num(c.at), rev: str(c.rev, 20), refund: str(c.refund, 500), reschedule: str(c.reschedule, 500) },
    token: num(d.token) || 1,
    fixes: num(d.fixes),
    mails: num(d.mails),
    mailAt: num(d.mailAt),
    // at = сүүлд АМЖИЛТТАЙ уншсан; err, since = сүүлийн уншилт амжилтгүй болсон шалтгаан, хэзээнээс хойш тасралтгүй
    ub: { status: str(u.status, 30), pay: str(u.pay, 30), at: num(u.at), err: str(u.err, 20), since: num(u.since) },
    inv: readInvite(d.inv),
    createdAt: num(d.createdAt),
    bookedAt: num(d.bookedAt),
    cancelledAt: num(d.cancelledAt),
    nextAt: num(d.nextAt),
    purgeAt: num(d.purgeAt),
  };
}

/** UB Beauty-ийн уншилтаар төлөвийг шинэчилнэ (`c`-г өөрчлөхгүй, шинэ объект буцаана) */
export function decide(c, ub, nowMs) {
  if (ub.error) return { ...c, ub: { ...c.ub, err: ub.error, since: (c.ub.err && c.ub.since) || nowMs } };
  if (!ub.found) return { ...c, missing: true, ub: { ...c.ub, at: nowMs, err: '', since: 0 } };
  const out = {
    ...c, missing: false, refund: ub.pay === 'refund_required', startMs: ub.startMs, endMs: ub.endMs, doctorId: ub.doctorId, doctorName: ub.doctorName,
    ub: { status: ub.status, pay: ub.pay, at: nowMs, err: '', since: 0 },
  };
  // Баталгаажсан / төлсөн байсан уу — тийм бол «төлөөгүй» биш, «цуцлагдсан»
  const was = c.state === 'booked' || c.state === 'cancelled' || c.bookedAt > 0;
  const close = (why) => (was || ub.pay === 'paid'
    ? { ...out, state: 'cancelled', why, cancelledAt: c.state === 'cancelled' && c.cancelledAt ? c.cancelledAt : nowMs }
    : { ...out, state: 'lapsed', why });
  // Ресепшн өөр үйлчилгээ болгосон: онлайн үзлэг байхаа больсон
  if (!isConsultService(ub.serviceId)) return close('service');
  if (ub.status === 'cancelled') return close(was || ub.pay === 'paid' ? 'clinic' : 'unpaid');
  if (ub.status === 'confirmed') return { ...out, state: 'booked', why: '', bookedAt: c.bookedAt || nowMs, cancelledAt: 0 };
  // Төлбөр / баталгаа хүлээж буй. Нэг баталгаажсан үзлэг өөрөө «хүлээж буй» болохгүй — төлөвийг хэвээр барина
  return was ? { ...out, state: c.state, why: c.why } : { ...out, state: 'awaiting', why: '' };
}

/** Зочдод очсон байх ёстой урилга; хэрэггүй бол null */
export function wantedInvite(c, settings, nowMs) {
  if (c.state !== 'booked' || c.missing || !c.email || c.endMs <= nowMs || c.endMs <= c.startMs) return null;
  const doctor = doctorEmail(settings, c.doctorId);
  const sig = sha256hex(JSON.stringify(['consult-invite.v1', c.startMs, c.endMs, c.doctorId, c.email, doctor])).slice(0, 24);
  return { sig, guests: doctor && doctor !== c.email ? [c.email, doctor] : [c.email], doctor };
}

/** Календарийн тэмдэглэлийн id: захиалга + дугаараас (давтахад ижил); UB Beauty-ийн захиалгын id-г урилгад ил гаргахгүй */
export const eventId = (id, gen) => `c${sha256hex(`consult-event.v1.${id}.${gen}`).slice(0, 40)}`;

/**
 * Урилгатай холбоотой ДАРААГИЙН ажил.
 *   wait   — өөр ажил хийж байна / дараа дахин оролдоно (`at`)
 *   sync   — илгээнэ эсвэл шинэчилнэ (`want`)
 *   cancel — цуцална: үзлэг цуцлагдсан; эсвэл өнгөрсөн цаг руу зөөгдсөнийг оройтож мэдсэн (зочдын календарьт хуучин, ирээдүйн цаг үлдсэн)
 *   meet   — илгээсэн, Meet холбоос хараахан ирээгүй: дахин уншина
 *   access — уулзалтыг нээлттэй болгоно (settings.openMeet)
 *   none   — хийх зүйлгүй
 */
export function planInvite(c, settings, nowMs) {
  const inv = c.inv;
  const want = wantedInvite(c, settings, nowMs);
  const gone = c.state === 'cancelled' || (c.state === 'booked' && !c.missing && c.endMs <= nowMs);
  const cancel = !want && gone && inv.gen > 0 && inv.state !== 'cancelled' && (inv.at > nowMs || (c.state === 'cancelled' && c.endMs > nowMs));
  if (!want && !cancel) return { op: 'none' };
  if (inv.state === 'sending' && inv.leaseUntil > nowMs) return { op: 'wait', at: inv.leaseUntil };
  if (inv.nextTry > nowMs) return { op: 'wait', at: inv.nextTry };
  if (cancel) return { op: 'cancel' };
  if (inv.state !== 'sent' || inv.sig !== want.sig) return { op: 'sync', want };
  if (inv.checks >= MAX_CHECKS) return { op: 'none' };
  if (!inv.meet) return { op: 'meet' };
  if (settings.openMeet && inv.access !== 'open') return { op: 'access' };
  return { op: 'none' };
}

/** Google татгалзсаны дараах завсар. Холболт тасарсан бол 5 минут тутам (эзэмшигч дахин холбомогц хуримтлагдсан урилга явна). */
export function retryDelay(tries, connection) {
  if (connection) return 5 * MIN;
  if (tries <= 1) return MIN;
  if (tries <= 4) return 5 * MIN;
  return tries <= 20 ? 15 * MIN : HOUR;
}

/**
 * Хэзээ устгах вэ. «Төлөөгүй бол 24 цаг» = UB Beauty цуцлагдсан гэж ХЭЛСЭН захиалгад л. Хариу нь тодорхойгүй хэвээр (`awaiting`:
 * UB Beauty уншигдахгүй, олдохгүй, эмнэлгийн баталгаа хүлээж буй) бол төлсөн хүн байж болно — үзлэгийн өдрийг өнгөртөл хадгална.
 */
export function purgeAt(c, nowMs) {
  if (c.state === 'booked') return c.endMs + KEEP_VISIT_MS;
  if (c.state === 'cancelled') return Math.max(c.cancelledAt || nowMs, c.endMs) + KEEP_CLOSED_MS;
  if (c.state === 'awaiting') return Math.max(c.createdAt + KEEP_UNPAID_MS, c.endMs + KEEP_UNSURE_MS);
  return c.createdAt + (c.refund ? KEEP_CLOSED_MS : KEEP_UNPAID_MS);
}

/** Vercel cron товлосон минутынхаа дотор хэдэн ч секундэд эхэлж болно: завсрыг ингэж богиносгохгүй бол «15 минут» нь ээлж алгасаад 20 болно */
const TICK_SLACK_MS = MIN;
/** Дараагийн шалгалтын цаг ба устгах цаг (автомат шалгагч 5 минут тутам `nextAt` болсныг авна) */
export function schedule(c, nowMs) {
  const purge = purgeAt(c, nowMs);
  if (isOver(c, nowMs)) return { nextAt: purge, purgeAt: purge };                           // дараагийн ажил = устгах өдөр
  const ahead = c.startMs - nowMs;
  const past = nowMs - c.endMs;                                                             // ≥ 0 = үзлэгийн цаг өнгөрсөн
  let every;
  if (c.ub.err) every = c.state === 'awaiting' ? 5 * MIN : 15 * MIN;                       // UB Beauty уншигдсангүй
  else if (c.state === 'awaiting') every = c.missing || nowMs - c.createdAt > HOUR ? 30 * MIN : 5 * MIN;
  else if (c.state === 'lapsed') every = c.refund ? 6 * HOUR : HOUR;                       // хожуу төлбөр орж ирсэн эсэх
  // Ирээгүй хүнийг ихэвчлэн ТЭР ӨДРИЙН өөр цаг руу зөөнө; хэд хоногийн дараа зөөх, буцаалт тэмдэглэх нь ховор
  else if (past >= 3 * DAY) every = DAY;
  else if (past >= 0) every = c.state === 'cancelled' ? 6 * HOUR : past < 12 * HOUR ? 15 * MIN : 2 * HOUR;
  // Андуурч цуцалсан / үйлчилгээг нь сольсныг ресепшн удалгүй сэргээж болно → шинэ урилга
  else if (c.state === 'cancelled') every = ahead <= 2 * DAY || nowMs - c.cancelledAt < 2 * HOUR ? 15 * MIN : 2 * HOUR;
  // Цаг шилжсэн, цуцлагдсан, эмч солигдсон эсэх: холын үзлэгийг ч ойрын цаг руу зөөж болох тул завсар урт байж болохгүй
  else every = ahead <= 7 * DAY ? 15 * MIN : 30 * MIN;
  return { nextAt: Math.min(purge, nowMs + every - TICK_SLACK_MS), purgeAt: purge };
}
/** Дууссан: UB Beauty-ээс дахин уншихгүй (админ «Одоо шалгах» дарвал уншина) */
export const isOver = (c, nowMs) => (c.state === 'booked' || c.state === 'cancelled') && c.endMs + WATCH_AFTER_MS <= nowMs;

/** Админд тэмдэглэх зүйлс (тогтмол код — admin/consult-lib.js FLAGS) */
export function flagsOf(c, settings, nowMs) {
  const f = [];
  const ahead = c.endMs > nowMs;
  if (c.refund) f.push('refund');
  if (c.state === 'cancelled' && c.ub.pay === 'paid') f.push('paid_cancelled');
  if (c.missing) f.push('missing');
  // Түр тасалдлыг тэмдэглэхгүй: түлхүүр / суваг хаагдсан, эсвэл цагаас удаан уншигдахгүй байгаа (энд харагдаж буй цаг, төлбөр хуучирсан)
  if (!isOver(c, nowMs) && (c.ub.err === 'key' || c.ub.err === 'paused' || (c.ub.err && nowMs - c.ub.since > HOUR))) f.push('ub_error');
  if (c.state === 'awaiting' && nowMs - c.createdAt > HOUR) f.push('stuck');
  if (ahead && c.state === 'booked') {
    // UB Beauty төлбөргүйгээр баталгаажуулсан (ресепшн гараар, эсвэл урьдчилсан төлбөргүй горим): урилга явна, гэхдээ ажилтан мэдэх ёстой
    if (c.ub.pay !== 'paid') f.push('unpaid');
    const want = wantedInvite(c, settings, nowMs);
    const current = want && c.inv.state === 'sent' && c.inv.sig === want.sig;
    // Дахин дахин бүтэлгүйтсэн, эсвэл баталгаажаад 20 минут болоход нэг ч урилга яваагүй. `sig` = зочдод ӨМНӨХ урилга нь байгаа
    if (want && !current && (c.inv.state === 'failed' || c.inv.tries > 1 || (!c.inv.sentAt && nowMs - c.bookedAt > 20 * MIN))) {
      if (c.inv.sig) f.push('update_failed');
      else f.push('invite_failed');
    }
    if (want && !want.doctor) f.push('doctor_email');
    if (current && !c.inv.meet && nowMs - c.inv.sentAt > 10 * MIN) f.push('no_meet');
    if (current && settings.openMeet && c.inv.access !== 'open' && c.inv.accessErr) f.push('meet_closed');
  }
  // Зочдод урилга очсон (`sig`) эсвэл очсон байж болзошгүй (`sending`) бол л: огт яваагүй урилгыг «цуцалж чадсангүй» гэхгүй
  if (ahead && c.state === 'cancelled' && (c.inv.sig || c.inv.state === 'sending') && c.inv.state !== 'cancelled' && c.inv.tries > 1) f.push('cancel_failed');
  return f;
}

/**
 * Зочдод ЯГ одоогийн цаг, эмч, хаягтай урилга очсон уу (үзлэг өнгөрсөн бол илгээсэн нь л хангалттай). UB Beauty захиалгыг түр
 * олохгүй байх (`missing`) нь үүнийг өөрчлөхгүй: тэр үед урилгыг шинэчилдэггүй тул зассан хаягт «илгээлээ» гэж хэлж болохгүй.
 */
export function inviteCurrent(c, settings, nowMs) {
  const want = wantedInvite({ ...c, missing: false }, settings, nowMs);
  return want ? c.inv.state === 'sent' && c.inv.sig === want.sig : Boolean(c.inv.sig);
}

/** Үйлчлүүлэгчийн хөтөчид: зөвхөн өөрийнх нь мэдэх зүйл, и-мэйлийг далдалж */
export function publicView(c, settings, nowMs) {
  const current = inviteCurrent(c, settings, nowMs);
  return {
    state: c.state,
    refund: c.refund,
    startMs: c.startMs,
    endMs: c.endMs,
    doctor: c.doctorName,
    email: maskEmail(c.email),
    fixesLeft: canFix(c, nowMs) ? Math.max(0, MAX_EMAIL_FIXES - c.fixes) : 0,
    // Алдааг үйлчлүүлэгчид харуулахгүй («илгээж байна» хэвээр) — дэлгэрэнгүйг админ харна
    invite: c.state === 'booked' ? { state: current ? 'sent' : 'sending', meet: c.inv.meet } : { state: c.inv.state === 'cancelled' ? 'cancelled' : 'none', meet: '' },
  };
}
/** Үйлчлүүлэгч и-мэйлээ засаж болох үе: төлбөр хүлээж буй эсвэл баталгаажсан, үзлэг эхлээгүй */
export const canFix = (c, nowMs) => (c.state === 'awaiting' || c.state === 'booked') && c.startMs > nowMs;
