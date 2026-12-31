/**
 * «Онлайн үзлэг» — төлөв шилжилтийн ДҮРЭМ (цэвэр функцүүд: сүлжээ, сан, цаг байхгүй — бүгдийг дуудагч өгнө).
 * Гүйцэтгэгч = runner.js. Баримт = `consults/{UB Beauty-ийн захиалгын id}` (store.js).
 *
 * Төлөв (`state`):
 *   awaiting  — бүртгэгдсэн, төлбөр хүлээж буй
 *   booked    — UB Beauty «баталгаажсан» гэсэн (төлөгдсөн) → урилга хэрэгтэй
 *   lapsed    — төлөгдөлгүй цуцлагдсан (хугацаа дууссан)
 *   cancelled — баталгаажсаны / төлсний ДАРАА цуцлагдсан → урилга авсан хүн бүрд «цуцлагдлаа» гэж бичнэ
 * Хоёр төрлийн ажил:
 *   · `inv` = Google Calendar-ийн тэмдэглэл: Meet өрөө, түүнд орох хүмүүс. none · sending (бичиж буй / үр дүн нь тодорхойгүй) · sent (Google-д
 *     бичигдсэн) · failed · cancelled. Google энэ тухай ХЭНД Ч захидал илгээдэггүй (calendar.js).
 *   · Захидал: хүн юу мэдэхийг ЗӨВХӨН энэ шийднэ. Тэмдэглэл, Meet холбоос нь бэлэн болмогц урилга (invite-mail.js) үйлчлүүлэгч, эмч хоёрт тус
 *     тусдаа; цаг, эмч нь өөрчлөгдвөл дахин; үзлэг нь болохоо больсон хүнд «цуцлагдлаа», «өөр эмчид шилжлээ» (notice-mail.js). Нэг хүнд НЭГ
 *     талбар (PEOPLE) = хамгийн сүүлд авсан захидал нь: none · sending · sent · unsure (хариу ирээгүй: очсон байж болно); Google татгалзсан
 *     оролдлого тусдаа — `fail`. Сануулга, мэдэгдэл (NOTES) ижил хөдөлгүүрээр явна.
 * Асуумж, зургийн дүрэм = forms.js (`form` талбар).
 *
 * Гол зарчим:
 *   · Үнэний эх = UB Beauty. Хөтөч юу гэж хэлснээс үл хамаарна.
 *   · ЗӨВХӨН тодорхой хариугаар урагшилна: уншиж чадаагүй, захиалга олдоогүй (404) бол төлөвийг ӨӨРЧЛӨХГҮЙ — түлхүүр солигдох,
 *     түр саатал бүх үйлчлүүлэгчид «цуцлагдлаа» гэсэн захидал явуулах шалтгаан болох ёсгүй.
 *   · Тэмдэглэл, захидал шинэчлэх эсэхийг `sig` (цаг, эмч, хаяг) шийднэ: бичвэрийн загвар өөрчлөгдсөнөөс болж хуучин урилгууд дахин
 *     илгээгдэхгүй. Захидалд хүлээн авагч тус бүрийн `sig`: нэгийнх нь өөрчлөлт нөгөөд нь захидал болохгүй.
 *   · Google захидлын давхардлыг таньдаггүй: очсон эсэх нь тодорхойгүй (`unsure`) захидлыг түрээс нь дуусмагц ГАНЦ удаа давтана (`again`) —
 *     хоёр ижил захидал огт захидалгүй үлдэхээс дээр. Тэр нь ч тодорхойгүй бол админд тэмдэглэнэ. Тодорхой татгалзсаныг дахин оролдоно.
 *   · Анхны урилга ТӨЛБӨР ОРСНЫ дараа л явна (`onHold`): UB Beauty төлбөргүйгээр баталгаажуулсан бол ажилтан зөвшөөрөх хүртэл хүлээнэ — эс бөгөөс
 *     хэн ч эмнэлгийн нэрээр дурын хаяг руу үнэгүй захидал илгээлгэх байсан.
 */
import { cleanEmail, isConsultService, maskEmail } from '../../../assets/js/consult-rules.js';
import { sha256hex } from './crypto.js';
import { ASK_LATE_MS, asked, DONE_EARLY_MS, eraseAt, formOpen, held, hushed, KEEP_SAMPLE_MS, MAX_ROUNDS, readForm, takesSkin } from './forms.js';
import { doctorEmail } from './settings.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Хадгалах хугацаа (эзэмшигчийн баталсан: төлөөгүй 24 цаг, хийгдсэн үзлэг 12 сар); цуцлагдсан / буцаалттай — маргаан шийдэх 90 хоног */
export const KEEP_UNPAID_MS = DAY;
export const KEEP_VISIT_MS = 365 * DAY;
export const KEEP_CLOSED_MS = 90 * DAY;
/** Хийж буй ажлын «түрээс»: энэ хугацаанд өөр ажил тэр тэмдэглэл, захидалд хүрэхгүй. Функцийн дээд хугацаанаас (60 с) хангалттай урт. */
export const LEASE_MS = 2 * MIN;
/**
 * Цэвэрлэгээ эхлэх мөчид ажиллаж байсан хүсэлт ийм хугацаанд гарцаагүй дууссан байна (зураг хүлээн авах функц 100 с, түрээс 2 мин): зураг,
 * календарийн тэмдэглэл үүнээс хойш хожуу нэмэгдэхгүй → дахин нэг цэвэрлээд л «дууссан» гэнэ (runner.js clean, finish).
 */
export const SETTLE_MS = 3 * MIN;
/** Үйлчлүүлэгч өөрөө и-мэйлээ засах дээд тоо */
export const MAX_EMAIL_FIXES = 3;
/** Үзлэгийн дараа хэр удаан UB Beauty-г ажиглах вэ: ирээгүй хүний ИЖИЛ захиалгыг ресепшн хожим өөр өдөр рүү зөөж болно → шинэ цагийн урилга */
export const WATCH_AFTER_MS = 30 * DAY;
/** Төлсөн эсэх нь ТОДОРХОЙГҮЙ хэвээр үлдсэн бүртгэлийг үзлэгийн өдрөөс хойш хадгалах хугацаа */
export const KEEP_UNSURE_MS = 3 * DAY;
/** Meet холбоос хүлээх / нээлттэй болгохыг оролдох дээд тоо; холбоосыг Google-ээс ШИНЭЭР хүсэх дээд тоо */
export const MAX_CHECKS = 8;
export const MAX_MEET_ASKS = 2;
/** Очсон эсэх нь тодорхойгүй захидлыг автоматаар давтах дээд тоо */
const MAX_REPEATS = 1;

const STATES = ['awaiting', 'booked', 'lapsed', 'cancelled'];
const INVITE = ['none', 'sending', 'sent', 'failed', 'cancelled'];
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
const codes = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && /^[a-z_]{1,30}$/.test(x)).slice(0, 40) : []);

/** Үзлэгт урих хоёр хүн → баримтын талбар. Дараалал = илгээх дараалал */
export const LETTERS = Object.freeze({ customer: 'letterCustomer', doctor: 'letterDoctor' });
/** Захидал авсан байж болох хүн бүр: дээрх хоёр ба үзлэгийг нь өөр эмчид шилжүүлсэн ӨМНӨХ эмч (`passOn`) */
const PEOPLE = Object.freeze({ ...LETTERS, former: 'letterFormer' });
/**
 * Богино захидлууд (notice-mail.js): эмчид асуумж, нэмэлт зураг ирснийг · үйлчлүүлэгчид зураг дахин авах хүсэлт, өмнөх өдрийн сануулга,
 * асуумжаа бөглөөгүй бол дахин нэг сануулга. Урилгын захидалтай ижил түрээс, тэмдэгтэй: нэг мэдээ нэг л удаа явна.
 */
export const NOTES = Object.freeze({ form: 'noteForm', photos: 'notePhotos', day: 'noteDay', soon: 'noteSoon' });
export const SLOTS = Object.freeze({ ...PEOPLE, ...NOTES });
/** Сануулга: үзлэгээс `from` өмнө явна, `until`-аас хойш оройтсонд тооцно; `calm` — урилга нь түүнээс доод тал нь ийм эрт очсон бол л */
// `day` нь 26 цаг: «1 өдрийн өмнө мэдэгдэнэ» гэсэн хугацаа дуусахаас өмнө, 07:00–17:00-ийн хооронд очно
const REMIND = Object.freeze({ day: { from: 26 * HOUR, until: 6 * HOUR, calm: 6 * HOUR }, soon: { from: 3 * HOUR, until: HOUR, calm: HOUR } });
/** Үзлэгийн ДАРАА ирсэн зургийг эмчид мэдэгдэх боломжгүй байсан бол (хаяг нь дутуу) энэ хугацаанаас хойш оройтсонд тооцно */
const NOTE_LATE_MS = 7 * DAY;
/** Эмчийн зураг хүссэнд хариу ирээгүй бол ийм хугацааны дараа дахин хүсэж болно */
export const ASK_AGAIN_MS = DAY;
/** Асуумжаа бөглөөгүйг үзлэгээс ийм хугацааны өмнөөс админд тэмдэглэнэ: өглөөний үзлэгийнх өмнөх өдрийн ажлын цагт багтана */
const FORM_LATE_MS = 18 * HOUR;
const LETTER = ['none', 'sending', 'sent', 'unsure'];

export const NO_INVITE = Object.freeze({
  state: 'none', gen: 0, sig: '', at: 0, meet: '', sentAt: 0, madeAt: 0, tries: 0, err: '', nextTry: 0, leaseUntil: 0, checks: 0, asks: 0, access: '', accessErr: '',
});

function readInvite(v) {
  const d = obj(v);
  return {
    state: INVITE.includes(d.state) ? d.state : 'none',
    gen: num(d.gen),                 // календарийн тэмдэглэлийн дугаар (устгагдсаныг дахин үүсгэхэд +1); 0 = хэзээ ч оролдоогүй
    sig: str(d.sig, 64),             // Google-д хамгийн сүүлд бичсэн баримт (`wantedInvite`); '' = тэмдэглэл байхгүй байж болно (устгаж эхэлсэн)
    at: num(d.at),                   // тэр тэмдэглэлийн эхлэх цаг (бичиж буй үед: бичигдсэн байж болох хамгийн хожуу нь)
    meet: str(d.meet, 120),
    sentAt: num(d.sentAt),
    madeAt: num(d.madeAt),           // тэмдэглэл (Meet өрөө) үүссэн цаг: `renewAt`-аас өмнөх өрөөг дахин хэрэглэхгүй
    tries: num(d.tries),
    err: str(d.err, 80),
    nextTry: num(d.nextTry),
    leaseUntil: num(d.leaseUntil),
    checks: num(d.checks),
    asks: num(d.asks),               // Meet холбоос үүсээгүй тул Google-ээс дахин хүссэн тоо
    access: d.access === 'open' ? 'open' : '',
    accessErr: str(d.accessErr, 80),
  };
}

/** Хүнд хамгийн сүүлд ОЧСОН (эсвэл очсон байж болох) захидал */
function readLast(v) {
  const d = obj(v);
  return {
    state: LETTER.includes(d.state) ? d.state : 'none',
    sig: str(d.sig, 64),
    start: num(d.start),             // захидалд бичигдсэн эхлэх цаг,
    doc: str(d.doc, 36),             //   эмч,
    to: str(d.to, 24),               //   хаягийн баримт (хаягийг нь давхар хадгалахгүй)
    gone: d.gone === true,           // урилга биш, «энэ үзлэг танд болохгүй» гэсэн захидал: үүнээс хойш тэр хүн юу ч хүлээхгүй
    at: num(d.at),
  };
}
function readLetter(v) {
  const d = obj(v);
  const f = obj(d.fail);
  return {
    ...readLast(d),
    leaseUntil: num(d.leaseUntil),
    again: num(d.again),             // очсон эсэх нь тодорхойгүй тул энэ захидлыг хэд давтсан
    back: readLast(d.back),          // «sending», «unsure» үед: үүнээс ӨМНӨХ захидал — Google татгалзвал түүн рүү буцна
    fail: { sig: str(f.sig, 64), at: num(f.at), tries: num(f.tries), err: str(f.err, 80), next: num(f.next) },   // татгалзсан оролдлого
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
    sample: d.sample === true,       // админы «Туршилтын асуумж»: UB Beauty, Google-д байхгүй, 24 цагийн дараа устна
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
    ...Object.fromEntries(Object.values(SLOTS).map((key) => [key, readLetter(d[key])])),
    form: readForm(d.form),
    allow: d.allow === true,         // төлбөргүй баталгаажсан захиалгад урилга явуулахыг ажилтан зөвшөөрсөн
    renewAt: num(d.renewAt),         // буруу хаягт очсон Meet өрөө нээлттэй байсан: энэ цагаас хойш шинэ өрөө хэрэгтэй
    movedAt: num(d.movedAt),         // UB Beauty-д цаг нь сүүлд өөрчлөгдсөнийг мэдсэн
    doneAt: num(d.doneAt),           // эмч «Үзлэг хийсэн» гэж тэмдэглэсэн
    alert: num(d.alert),             // ажилтны шийдэх зүйлийн тоо (`alertsOf`) — жагсаалт, цэсийн тоо үүгээр шүүнэ
    news: num(d.news),               //   …үүнээс и-мэйлээр хараахан мэдэгдээгүй нь (alerts.js)
    ack: codes(d.ack),               //   ажилтан «Шийдсэн» гэж тэмдэглэсэн
    told: codes(d.told),             //   и-мэйлээр мэдэгдсэн
    fails: num(d.fails),             // шалгалт нь дараалан алдаатай дууссан тоо (store.js park)
    left: num(d.left),               // цэвэрлэгээ эхэлсэн цаг: зургийн санд хуучин файл үлдсэн байж болзошгүй (0 = дууссан)
    leftTry: num(d.leftTry),         //   …сүүлд оролдсон цаг
    createdAt: num(d.createdAt),
    bookedAt: num(d.bookedAt),
    cancelledAt: num(d.cancelledAt),
    nextAt: num(d.nextAt),
    purgeAt: num(d.purgeAt),
  };
}

/**
 * Цаг, эмч, хаяг дахин өөрчлөгдвөл өмнөх өөрчлөлт дээр «Шийдсэн», «мэдэгдсэн» гэж тэмдэглэсэн нь шинэд хамаарахгүй: ажилтан «6-нд орно» гэж
 * утсаар хэлснээс хойш 4-нд зөөсөн бол дахин хэлэх ёстой.
 */
const PER_CHANGE = ['invite_failed', 'update_failed', 'cancel_failed', 'letter_failed', 'letter_unsure', 'doctor_email'];
export function unsettle(c) {
  const keep = (list) => list.filter((f) => !PER_CHANGE.includes(f));
  return { ack: keep(c.ack), told: keep(c.told) };
}

/**
 * Бүртгэлгүй захиалга (unlinked.js): үзлэггүй болсон ч мөнгө нь эмнэлэгт байгаа шалтгаан — цаг нь чөлөөлөгдсөний ДАРАА төлсөн (`refund`),
 * төлсний дараа цуцалсан (`paid_cancelled`); '' = үгүй. @param {{ status: string, pay: string }} ub
 */
export const OWED = ['refund', 'paid_cancelled'];
export const owed = (ub) => (ub.pay === 'refund_required' ? 'refund' : ub.status === 'cancelled' && ub.pay === 'paid' ? 'paid_cancelled' : '');

/**
 * Эмч солигдсон: захидал нь хүнээ дагана. Өмнөх эмчид «шилжлээ» гэж хэлэх нь түүний өөрийнх нь захидлаас тодорхой болно; буцаж ирсэн эмч юу
 * мэддэгээрээ үргэлжилнэ (аль хэдийн хэлсэн бол шинэ урилга, амжаагүй бол юу ч биш).
 */
function passOn({ letterDoctor: last, letterFormer: former }, doctorId, nowMs) {
  const back = Boolean(former.sig) && former.doc === doctorId;
  const rest = back ? readLetter() : former;
  // Үзлэг нь болохоо больсныг ТОДОРХОЙ мэдсэн хүнд хэлэх зүйл үлдээгүй; хариу нь ирээгүй захидлыг давтах болно
  const done = (l) => !l.sig || (l.gone && letterState(l, nowMs) === 'sent');
  return { letterDoctor: back ? former : readLetter(), letterFormer: done(last) || (last.gone && !done(rest)) ? rest : last };
}

/** UB Beauty-ийн уншилтаар төлөвийг шинэчилнэ (`c`-г өөрчлөхгүй, шинэ объект буцаана) */
export function decide(c, ub, nowMs) {
  if (ub.error) return { ...c, ub: { ...c.ub, err: ub.error, since: (c.ub.err && c.ub.since) || nowMs } };
  if (!ub.found) return { ...c, missing: true, ub: { ...c.ub, at: nowMs, err: '', since: 0 } };
  const moved = c.startMs > 0 && ub.startMs !== c.startMs;
  const passed = ub.doctorId !== c.doctorId;
  const out = {
    ...c, ...(moved || passed ? unsettle(c) : {}), ...(passed ? passOn(c, ub.doctorId, nowMs) : {}),
    missing: false, refund: ub.pay === 'refund_required', startMs: ub.startMs, endMs: ub.endMs, doctorId: ub.doctorId, doctorName: ub.doctorName,
    movedAt: moved ? nowMs : c.movedAt,
    // «Хийсэн» гэж тэмдэглэснээс хойш шинэ цаг руу зөөсөн: тэр үзлэг хараахан болоогүй
    doneAt: ub.startMs - DONE_EARLY_MS > c.doneAt ? 0 : c.doneAt,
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

/** Анхны урилга төлбөр хүлээж байна уу: баталгаажсан ч төлөгдөөгүй, ажилтан зөвшөөрөөгүй. Нэгэнт урилга явсан үзлэгт хамаарахгүй */
export const onHold = (c) => c.state === 'booked' && !c.sample && c.inv.gen === 0 && c.ub.pay !== 'paid' && !c.allow;

/** Google-д бичигдсэн байх ёстой тэмдэглэл: баримт нь, зочид нь; хэрэггүй бол null */
export function wantedInvite(c, settings, nowMs) {
  if (c.state !== 'booked' || c.missing || !c.email || c.endMs <= nowMs || c.endMs <= c.startMs || onHold(c)) return null;
  const doctor = doctorEmail(settings, c.doctorId);
  const sig = sha256hex(JSON.stringify(['consult-invite.v1', c.startMs, c.endMs, c.doctorId, c.email, doctor])).slice(0, 24);
  return { sig, guests: doctor && doctor !== c.email ? [c.email, doctor] : [c.email], doctor };
}
/** Урилга авах хаяг; эмч нь баталгаажсан хаяггүй бол '' */
const guestOf = ({ guests }, who) => guests[who === 'doctor' ? 1 : 0] ?? '';

/** Календарийн тэмдэглэлийн id: захиалга + дугаараас (давтахад ижил); UB Beauty-ийн захиалгын id-г урилгад ил гаргахгүй */
export const eventId = (id, gen) => `c${sha256hex(`consult-event.v1.${id}.${gen}`).slice(0, 40)}`;

/**
 * Тэмдэглэлтэй холбоотой ДАРААГИЙН ажил.
 *   wait   — өөр ажил хийж байна / дараа дахин оролдоно (`at`)
 *   sync   — үүсгэнэ эсвэл шинэчилнэ (`want`)
 *   cancel — устгана: үзлэг цуцлагдсан; эсвэл өнгөрсөн цаг руу зөөгдсөнийг оройтож мэдсэн (календарьт хуучин, ирээдүйн цаг үлдсэн)
 *   meet   — бичигдсэн, Meet холбоос хараахан ирээгүй: дахин уншина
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

const mark = (v) => sha256hex(JSON.stringify(['consult-letter.v1', ...v])).slice(0, 24);
/** Тэмдэглэл Google-д ЯГ одоогийн цаг, эмч, хаягтай бичигдсэн */
const synced = (c, want) => c.inv.state === 'sent' && c.inv.sig === want.sig;
/** Урилгын захидлын баримт. Хаягаа сольж байгаад буцааж зассан бол ижил хаягт очсон асуумжийн холбоос хүчингүй болсон: шинэ холбоостойг явуулна */
const inviteSig = (c, who, to) => mark([who, c.startMs, c.endMs, c.doctorId, to, c.inv.meet, ...(who === 'customer' && c.form.ver > 1 ? [c.form.ver] : [])]);
/** Энэ хүн захидалд нь бичигдсэн цагийг хүлээж байгаа юу */
const waits = (c, l, nowMs) => Boolean(l.sig) && l.start + c.endMs - c.startMs > nowMs;
/**
 * Урилга авсан хүний үзлэг болохоо больсон уу: `cancelled` — цуцлагдсан, эсвэл өнгөрсөн цаг руу зөөгдсөн; `passed` — өөр эмчид шилжсэн; '' = үгүй.
 * Хүнийг ӨӨРИЙНХ НЬ авсан захидлаар шүүнэ: тэнд бичигдсэн цаг нь аль хэдийн өнгөрсөн бол хэлэх зүйлгүй. Хэлсэн хүнд ч (`gone`) хэвээр гарна.
 * UB Beauty эмчийг нь нэрлээгүй (`doctorId` хоосон) бол «өөр эмч хийнэ» гэж хэлэхгүй: хэн хийх нь тодорхойгүй.
 */
function ending(c, who, nowMs) {
  const l = c[PEOPLE[who]];
  if (!waits(c, l, nowMs) || c.doneAt) return '';
  if (c.state === 'cancelled') return 'cancelled';
  if (c.state !== 'booked' || c.missing) return '';
  return c.endMs <= nowMs ? 'cancelled' : who === 'former' && c.doctorId && l.doc !== c.doctorId ? 'passed' : '';
}
/** Түүнийг хэлэх хаяг; '' = эмч нь баталгаажсан хаяггүй */
const endMail = (c, settings, who) => (who === 'customer' ? c.email : doctorEmail(settings, c[PEOPLE[who]].doc));
/** Хоёр эмч нэг хаягтай: ЯГ тэр цагийн тухай одоогийн эмчийнх нь захидал («товлогдлоо», «цуцлагдлаа») тэр хаягт өөрөө очно */
const covered = (c, settings, end, to) => to === doctorEmail(settings, c.doctorId)
  && c.letterFormer.start === (end === 'passed' ? c.startMs : c.letterDoctor.sig && c.letterDoctor.start);
/** …түүнийг хэлэх захидал. Шалтгаан нь дараа нь өөр болсон ч (шилжсэн → цуцлагдсан) нэг үзлэгийн тухай НЭГ л удаа хэлнэ: `sig`-д орохгүй */
function wantedEnd(c, settings, who, nowMs) {
  const end = ending(c, who, nowMs);
  if (!end) return null;
  const l = c[PEOPLE[who]];
  const to = endMail(c, settings, who);
  if (!to || (who === 'former' && covered(c, settings, end, to))) return null;
  const addr = mark(['addr', to]);
  // Хаягаа солихоос нь өмнө хэлсэн; тэр захидал нь очсон эсэх тодорхойгүй бол шинэ хаягт нь дахин
  if (l.gone && l.to !== addr && letterState(l, nowMs) === 'sent') return null;
  return { to, addr, sig: mark(['end', who === 'customer' ? who : 'doctor', l.start, l.doc, addr]), end, start: l.start, doc: l.doc };
}
/**
 * Хүнд очсон байх ёстой захидал: урилга, эсвэл үзлэг нь болохоо больсныг хэлэх нь (`end`). Урилгад тэмдэглэл нь ЯГ одоогийн мэдээлэлтэй, Meet
 * холбоостойгоо бэлэн болсон байх ёстой, үгүй бол null.
 */
export function wantedLetter(c, settings, who, nowMs) {
  const end = wantedEnd(c, settings, who, nowMs);
  if (end || who === 'former') return end;
  const want = wantedInvite(c, settings, nowMs);
  const to = want ? guestOf(want, who) : '';
  return to && c.inv.meet && synced(c, want) ? { to, addr: mark(['addr', to]), sig: inviteSig(c, who, to) } : null;
}
/**
 * Одоо явсан байх ёстой мэдэгдэл / сануулга; хэрэггүй бол null. `sig` нь захидалд бичигдэх бүх зүйлээс хамаарна: цаг шилжвэл шинэ өдрийнх нь
 * сануулга, эмч солигдвол шинэ эмчид нь мэдэгдэл дахин явна.
 */
export function wantedNote(c, settings, what, nowMs) {
  const f = c.form;
  const to = what === 'form' ? doctorEmail(settings, c.doctorId) : c.email;
  if (c.state !== 'booked' || c.sample || !to) return null;
  const note = (...v) => ({ to, addr: mark(['addr', to]), sig: mark([`note-${what}`, to, ...v]) });
  // Үзлэг дуустал хүчинтэй (эмч солигдвол шинэ эмчид нь очно). Дууссан үзлэгийнхийг эмчийн хаяг өөрчлөгдсөнөөс болж дахин явуулахгүй
  const last = f.roundAt > c.endMs ? f.roundAt + NOTE_LATE_MS : Math.max(c.endMs, f.roundAt + DAY);
  if (what === 'form') return f.state === 'sent' && f.roundAt > c.doneAt && nowMs <= last ? note(c.doctorId, f.roundAt) : null;
  if ((!settings.forms || f.off) && what !== 'day') return null;
  if (what === 'photos') return asked(f) && formOpen(c, nowMs) ? note(f.ask, f.ver) : null;
  // Бөглөсөн хүнд, эсвэл хариултаа устгуулсан хүнд дахин бүү сануул
  if (what === 'soon' && (f.state === 'sent' || hushed(f))) return null;
  // UB Beauty цагаас удаан уншигдаагүй: цаг нь шилжсэн, цуцлагдсан байж болно
  if (c.ub.err && nowMs - c.ub.at > HOUR) return null;
  const { from, until, calm } = REMIND[what];
  const due = c.startMs - from;
  if (nowMs < due || nowMs > c.startMs - until) return null;
  // Яг одоогийн мэдээлэлтэй урилга нь аль эрт очсон хүнд л: дөнгөж захиалсан, цаг нь дөнгөж шилжсэн хүн захидлаа саяхан авсан
  const invite = wantedLetter(c, settings, 'customer', nowMs);
  const l = c.letterCustomer;
  return invite && l.sig === invite.sig && letterState(l, nowMs) !== 'sending' && l.at <= due - calm ? note(c.startMs, f.ver) : null;
}
/** Яг энэ захидал өмнө нь ТОДОРХОЙ очсон байсан уу (админ дахин илгээсэн) */
const reached = (l) => l.back.state === 'sent' && l.back.sig === l.sig;
/** Сүүлчийн захидлын төлөв. Түрээс нь дууссан «sending» = ажил дундаа тасарсан: захидал явсан байж болно */
export const letterState = (l, nowMs) => (l.state !== 'sending' || l.leaseUntil > nowMs ? l.state : reached(l) ? 'sent' : 'unsure');

/** Очсон эсэх нь тодорхойгүй, шалгагч удахгүй өөрөө давтах гэж байна (хэрэгтэй хэвээр бол) */
export const willRepeat = (l, nowMs) => letterState(l, nowMs) === 'unsure' && l.again < MAX_REPEATS;
const repeats = (l, want, nowMs) => l.sig === want.sig && willRepeat(l, nowMs);
/**
 * Захидлын хувилбар (notice-mail.js; invite-mail.js MAIL_KINDS): тэр хүний ӨМНӨ авсан захидалтай (`l`) харьцуулна. Өөр хаяг, нэг хаягтай өөр эмч,
 * «болохгүй» гэж хэлүүлсэн хүн = шинэ урилга
 */
function letterKind(c, who, want, l) {
  if (want.end) return { kind: want.end };
  const newDoctor = l.doc !== c.doctorId;
  if (!l.sig || l.gone || l.to !== want.addr || (who === 'doctor' && newDoctor)) return { kind: 'new' };
  if (l.start !== c.startMs) return { kind: 'moved', was: l.start, newDoctor };
  return { kind: newDoctor ? 'doctor' : 'updated' };
}

/** Очсон эсэх нь тодорхойгүй ҮЛДСЭН (автомат давталт нь ч) */
const inDoubt = (l, want, nowMs) => l.sig === want.sig && letterState(l, nowMs) === 'unsure' && !repeats(l, want, nowMs);
/**
 * Дахин дахин татгалзсан, ЯВААГҮЙ хэвээр: шалгагч оролдсоор байна. Дараагийн оролдлогын үед ч унтрахгүй (тэмдэг нь анивчвал ажилтанд нэг зүйлийн
 * тухай олон захидал очно). Аль хэдийн очсоныг админ дахин илгээхэд татгалзсан нь, эцсийн оролдлого нь тодорхойгүй үлдсэн нь энд орохгүй
 */
const refusedOften = (l, want, nowMs) => l.fail.sig === want.sig && l.fail.tries > 1
  && (l.sig !== want.sig || !(reached(l) || letterState(l, nowMs) === 'sent' || inDoubt(l, want, nowMs)));
const stuck = (l, want, nowMs) => refusedOften(l, want, nowMs) || inDoubt(l, want, nowMs);
function noteStuck(c, settings, what, nowMs) {
  const note = wantedNote(c, settings, what, nowMs);
  return Boolean(note) && stuck(c[NOTES[what]], note, nowMs);
}
/**
 * Үзлэг нь болохоо больсныг (цуцлагдсан, өөр эмчид шилжсэн) мэдээгүй үлдсэн хүн: захидал нь гацсан, эсвэл явуулах хаяг нь алга болсон (эмчийнхийг
 * тохиргооноос хассан, шинэ хаягаа хараахан баталгаажуулаагүй).
 */
function uninformed(c, settings, who, nowMs) {
  if (!ending(c, who, nowMs)) return false;
  const l = c[PEOPLE[who]];
  const want = wantedEnd(c, settings, who, nowMs);
  return want ? stuck(l, want, nowMs) : !endMail(c, settings, who) && !(l.gone && letterState(l, nowMs) !== 'unsure');
}
/** Мэдэгдлийн байдал админд */
export function noteView(c, settings, what, nowMs) {
  const note = wantedNote(c, settings, what, nowMs);
  const l = c[NOTES[what]];
  return { state: note && repeats(l, note, nowMs) ? 'sending' : letterState(l, nowMs), at: l.at };
}
/**
 * Эмч зураг дахин авахыг хүсэж болох уу. Арьсны зураггүй асуумж, эсвэл асуудал нь ЗӨВХӨН нууц эрхтэн орчимд бол хэзээ ч хүсэхгүй (`takesSkin`).
 * Хариу хүлээж байгаа бол дахин хүсэхгүй — захидал нь очсон эсэх тодорхойгүй, эсвэл хүсэлт нь хуучирсан (`ASK_AGAIN_MS`) бол болно.
 */
export function canAsk(c, doc, nowMs) {
  const f = c.form;
  if (c.state !== 'booked' || f.state !== 'sent' || f.round >= MAX_ROUNDS || nowMs > c.endMs + ASK_LATE_MS || !takesSkin(doc)) return false;
  const unsure = c.notePhotos.at >= f.ask && letterState(c.notePhotos, nowMs) === 'unsure' && !willRepeat(c.notePhotos, nowMs);
  return !asked(f) || nowMs - f.ask >= ASK_AGAIN_MS || unsure;
}

/**
 * Захидалтай холбоотой ДАРААГИЙН ажил: `letter` (`who`, `want`, хувилбар нь) — явуулна · wait — өөр ажил явуулж байна / дараа дахин
 * оролдоно (`at`) · none. Нэг хүний захидал бүтэлгүйтсэн нь нөгөөгийнхийг саатуулахгүй. Урилга, цуцлалт сануулгаас түрүүлнэ.
 */
export function planLetter(c, settings, nowMs) {
  let at = 0;
  const wait = (t) => { at = at ? Math.min(at, t) : t; };
  for (const who of Object.keys(SLOTS)) {
    const note = Object.hasOwn(NOTES, who);
    const want = (note ? wantedNote : wantedLetter)(c, settings, who, nowMs);
    const l = c[SLOTS[who]];
    // Давтах уу: түрээс нь дуусаагүй байхад ч «давтана» гэж товлоно
    const again = Boolean(want) && repeats({ ...l, leaseUntil: 0 }, want, nowMs);
    if (!want || (l.sig === want.sig && l.state !== 'sending' && !again)) continue;           // хэрэггүй / энэ захидал аль хэдийн явсан
    // Түрээс: өөр ажил илгээж байна; эсвэл өмнөх захидал Google талд ХОЖУУ явж болно — шинэ нь түүнээс түрүүлж очихгүй
    if (l.leaseUntil > nowMs) wait(l.leaseUntil);
    else if (l.sig === want.sig && !again) continue;
    else if (l.fail.sig === want.sig && l.fail.next > nowMs) wait(l.fail.next);
    // Давталт нь анхныхтайгаа ижил хувилбар: түүнээс ӨМНӨХ захидалтай харьцуулна
    else return { op: 'letter', who, want, ...(note ? {} : letterKind(c, who, want, again ? l.back : l)) };
  }
  return at ? { op: 'wait', at } : { op: 'none' };
}

/** Илгээхийн ӨМНӨХ тэмдэг. Энэ мөчөөс захидал «очсон байж болох»-д тооцогдоно: ажил дундаа тасарвал ганц л удаа давтана */
export function claimLetter(l, c, want, nowMs) {
  const was = letterState({ ...l, leaseUntil: 0 }, nowMs);
  // Тодорхойгүй үлдсэн ЯГ энэ захидлыг давтаж байна (автоматаар эсвэл админ): түүнээс өмнөхийг нь хэвээр санана
  const again = l.sig === want.sig && was === 'unsure';
  return {
    state: 'sending', sig: want.sig, start: want.start ?? c.startMs, doc: want.doc ?? c.doctorId, to: want.addr, gone: Boolean(want.end), at: nowMs,
    leaseUntil: nowMs + LEASE_MS, again: again ? l.again + 1 : 0, back: again ? l.back : { ...readLast(l), state: was }, fail: l.fail,
  };
}
/** Google хүлээж авсан */
export const letterSent = (l, nowMs) => readLetter({ ...readLast(l), state: 'sent', at: nowMs });
/**
 * Явсан эсэх нь тодорхойгүй (хариу ирээгүй, 5xx). Яг энэ захидал өмнө нь ТОДОРХОЙ очсон байсан бол (админ дахин илгээсэн) тэр нь хүчинтэй
 * хэвээр. Түрээс аль ч тохиолдолд үлдэнэ: захидал Google талд хожуу явж болох тул энэ хооронд цаг шилжвэл шинэ захидал түүнээс хойно
 * очих ёстой.
 */
export const letterUnsure = (l) => readLetter({
  ...(reached(l) ? l.back : { ...readLast(l), state: 'unsure', back: l.back, again: l.again }), leaseUntil: l.leaseUntil,
});
/**
 * Яваагүй нь тодорхой (google-http.js notSent): өмнөх захидал хүчинтэй хэвээр, завсарлаад дахин оролдоно. Давталт нь татгалзагдсан бол анхных нь
 * «тодорхойгүй» хэвээр: тоог нь тэглэвэл Google ээлжлэн алдаа өгөхөд ижил захидал олон удаа очих байсан.
 */
export function letterRefused(l, err, connection, nowMs) {
  const tries = (l.fail.sig === l.sig ? l.fail.tries : 0) + 1;
  const before = l.again ? { ...readLast(l), state: 'unsure', back: l.back, again: l.again - 1 } : l.back;
  return readLetter({ ...before, fail: { sig: l.sig, at: nowMs, tries, err, next: nowMs + retryDelay(tries, connection) } });
}
/** Илгээж байсан захидал одоо аль талбарт байна: тэр хооронд эмч нь солигдсон байж болно (`passOn`); '' = хамаагүй болсон */
export const slotOf = (c, who, sig) => [SLOTS[who], ...Object.values(PEOPLE)].find((key) => c[key].state === 'sending' && c[key].sig === sig) ?? '';
/** Үйлчлүүлэгч одоогийн хаягтаа урилгатай (цаг, эмч нь хуучин байж болно) */
const knows = (c, l = c.letterCustomer) => Boolean(l.sig) && !l.gone && l.to === mark(['addr', c.email]);
/**
 * Өнгөрсөн үзлэг: үйлчлүүлэгч цагаа ТОДОРХОЙ мэдэж байсан уу. Сүүлчийн захидал нь очсон эсэх тодорхойгүй бол түүнээс ӨМНӨХӨӨР нь шүүнэ (яг одоо
 * илгээж байгааг очно гэж үзнэ: тэмдэг анивчихгүй). Мэддэг цаг нь, эсвэл шинэ цаг нь болохоос ӨМНӨ зөөчхөөд хэлж чадаагүй бол мэдээгүй;
 * үзлэгийн дараа UB Beauty-д цагийг нь зассан нь үүнд хамаарахгүй.
 */
function knewTime(c, nowMs) {
  const l = c.letterCustomer;
  const sure = ['sent', 'sending'].includes(letterState(l, nowMs)) ? l : l.back.state === 'sent' ? l.back : null;
  if (!sure || !knows(c, sure)) return false;
  return !c.movedAt || sure.start === c.startMs || c.movedAt >= Math.max(c.endMs, sure.start + c.endMs - c.startMs);
}
/**
 * Нэг хүний захидал админд. `gone` = урилга биш, «цуцлагдсан / шилжсэн» мэдэгдлийнх нь байдал. `failed`, `waiting` = одоогийн мэдээлэлтэй
 * захидал хараахан яваагүй (өмнөх нь очсон байж болно), эсвэл автоматаар давтагдах гэж байна. `untold` = урилга нь очсон ч үзлэг нь болохоо
 * больсныг хэлэх хаяг алга: юу болсныг нь (`ending`) ажилтан утсаар хэлнэ.
 */
export function letterView(c, settings, who, nowMs) {
  const l = c[PEOPLE[who]];
  const want = wantedLetter(c, settings, who, nowMs);
  const gone = want ? Boolean(want.end) : l.gone;
  const again = Boolean(want) && repeats(l, want, nowMs);
  if (want && l.fail.sig === want.sig && (again || l.sig !== want.sig)) return { state: 'failed', at: l.fail.at, err: l.fail.err, tries: l.fail.tries, gone };
  if (want && (again || l.sig !== want.sig)) return { state: 'waiting', at: again ? l.at : 0, err: '', gone };
  const none = { state: 'none', at: 0, err: '', gone: false };
  // UB Beauty захиалгыг түр олохгүй байхад (`missing`) юу ч явдаггүй ч засагдсан хаягт «илгээсэн» гэж хэлэхгүй
  const invite = want || who === 'former' ? null : wantedInvite({ ...c, missing: false }, settings, nowMs);
  const to = invite ? guestOf(invite, who) : '';
  const untold = !want && !gone && uninformed(c, settings, who, nowMs);
  // Хаяггүй эмчид юу ч явахгүй; өмнөх эмчид хэлэх зүйлгүй
  if (invite ? !to : who === 'former' && !gone && !untold) return none;
  // Тэмдэглэл, Meet холбоос нь хараахан бэлэн биш (устсан бол шинэ холбоостой болно): хуучин мэдээлэлтэй захидлыг «илгээсэн» гэхгүй
  if (invite && !(c.inv.sig && l.sig === inviteSig(c, who, to))) return { ...none, state: 'waiting' };
  return { state: letterState(l, nowMs), at: l.at, err: '', gone, ...(untold ? { untold: ending(c, who, nowMs) } : {}) };
}
/** Үйлчлүүлэгчийн захидал админы жагсаалтад: none · sending · sent · unsure · failed; `end_`-тэй нь урилга биш, цуцлагдсаныг хэлэх захидал */
export function inviteState(c, settings, nowMs) {
  const { state, gone } = letterView(c, settings, 'customer', nowMs);
  if (gone) return `end_${state === 'waiting' ? 'sending' : state}`;
  return state !== 'waiting' ? state : c.inv.state === 'failed' ? 'failed' : 'sending';
}

/**
 * Дараагийн НЭГ алхам: урилга, Meet холбоос → захидлууд → уулзалтыг нээлттэй болгох. Нэгнийх нь хүлээлт (дахин оролдох завсар)
 * нөгөөг саатуулахгүй.
 */
export function planNext(c, settings, nowMs) {
  const invite = planInvite(c, settings, nowMs);
  if (invite.op === 'sync' || invite.op === 'cancel' || invite.op === 'meet') return invite;
  const letter = planLetter(c, settings, nowMs);
  if (letter.op === 'letter' || invite.op === 'none') return letter;
  return letter.op === 'wait' && invite.op === 'wait' && letter.at < invite.at ? letter : invite;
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
 * UB Beauty уншигдахгүй, олдохгүй, эмнэлгийн баталгаа хүлээж буй) бол төлсөн хүн байж болно — үзлэгийн өдрийг өнгөртөл хадгална; төлсөн
 * нь мэдэгдэж байвал маргаан шийдэх хугацаагаар.
 */
export function purgeAt(c, nowMs) {
  if (c.sample) return c.createdAt + KEEP_SAMPLE_MS;
  // `movedAt`: ресепшн огноог андуурч (жишээ нь өнгөрсөн жил рүү) бичсэн бол тэр дороо устахгүй — засах хугацаа үлдэнэ
  if (held(c)) return Math.max(c.endMs + KEEP_VISIT_MS, c.cancelledAt + KEEP_CLOSED_MS, c.movedAt + KEEP_CLOSED_MS);
  if (c.state === 'cancelled') return (c.cancelledAt || nowMs) + KEEP_CLOSED_MS;
  if (c.state === 'awaiting') return Math.max(c.createdAt + KEEP_UNPAID_MS, c.endMs + (c.ub.pay === 'paid' ? KEEP_CLOSED_MS : KEEP_UNSURE_MS));
  return c.createdAt + (c.refund ? KEEP_CLOSED_MS : KEEP_UNPAID_MS);
}

/** Дуусаагүй цэвэрлэгээг (`left` = эхэлсэн, `tried` = сүүлд оролдсон цаг) дахин оролдох цаг: цаг тутам, өдрөөс хойш өдөр тутам */
export const cleanAt = (left, tried) => (tried - left < SETTLE_MS ? left + SETTLE_MS : tried + (tried - left < DAY ? HOUR : DAY));
/** Үзлэгийг өөр шалтгаанаар олон шалгадаг ч цэвэрлэгээг ээлжид нь л оролдоно: зургийн сан удаан тасарсан ч шалгагчийн хугацааг эзлэхгүй */
export const cleanDue = (c, nowMs) => c.left > 0 && cleanAt(c.left, c.leftTry) <= nowMs;

/** Vercel cron товлосон минутынхаа дотор хэдэн ч секундэд эхэлж болно: завсрыг ингэж богиносгохгүй бол «15 минут» нь ээлж алгасаад 20 болно */
const TICK_SLACK_MS = MIN;
/** Дараагийн шалгалтын цаг ба устгах цаг (автомат шалгагч 5 минут тутам `nextAt` болсныг авна) */
export function schedule(c, nowMs) {
  const purge = purgeAt(c, nowMs);
  const again = c.left ? cleanAt(c.left, c.leftTry) : Infinity;
  if (c.sample) return { nextAt: Math.min(purge, again), purgeAt: purge };
  // Хариулт, зургийг үзлэгээс нь өмнө устгах бол тэр цаг; хугацаа нь болсон ч хийгээгүй бол (UB Beauty уншигдсангүй) цагийн дараа дахин
  const wipe = eraseAt(c);
  const end = Math.min(purge, again, wipe ? Math.max(wipe, nowMs + HOUR) : Infinity);
  if (isOver(c, nowMs)) return { nextAt: end, purgeAt: purge };                             // дараагийн ажил = устгах өдөр
  const ahead = c.startMs - nowMs;
  // ≥ 0 = үзлэгийн цаг өнгөрсөн; өнгөрсөн цаг руу ДӨНГӨЖ зөөгдсөн бол тэр үеэс нь (андуурсныг ресепшн удалгүй засна)
  const past = nowMs - (c.endMs <= nowMs ? Math.max(c.endMs, c.movedAt) : c.endMs);
  let every;
  if (c.ub.err) every = c.state === 'awaiting' ? 5 * MIN : 15 * MIN;                       // UB Beauty уншигдсангүй
  else if (c.state === 'awaiting') every = c.missing || nowMs - c.createdAt > HOUR ? 30 * MIN : 5 * MIN;
  // Хожуу төлбөр орж ирсэн эсэх: дөнгөж дууссан бол банкны гүйлгээ замдаа байж болно
  else if (c.state === 'lapsed') every = c.refund ? 6 * HOUR : nowMs - c.createdAt < 45 * MIN ? 5 * MIN : HOUR;
  // Ирээгүй хүнийг ихэвчлэн ТЭР ӨДРИЙН өөр цаг руу, хааяа хэд хоногийн дараа зөөнө («хийсэн» гэж тэмдэглээгүй үзлэг); буцаалт тэмдэглэх нь ховор
  else if (past >= 3 * DAY) every = c.state === 'booked' && !c.doneAt ? 3 * HOUR : DAY;
  // Цуцалсныг сэргээж, цагийг нь хойшлуулж болно: тэр өдөртөө бол хэдхэн цагийн дараах үзлэг болно
  else if (past >= 0) every = past < 12 * HOUR ? 15 * MIN : c.state === 'cancelled' ? 3 * HOUR : 2 * HOUR;
  // Андуурч цуцалсан / үйлчилгээг нь сольсныг ресепшн удалгүй сэргээж болно → шинэ урилга
  else if (c.state === 'cancelled') every = ahead <= 2 * DAY || nowMs - c.cancelledAt < 2 * HOUR ? 15 * MIN : 2 * HOUR;
  // Цаг шилжсэн, цуцлагдсан, эмч солигдсон эсэх: холын үзлэгийг ч ойрын цаг руу зөөж болох тул завсар урт байж болохгүй
  else every = ahead <= 7 * DAY ? 15 * MIN : 30 * MIN;
  return { nextAt: Math.min(end, nowMs + every - TICK_SLACK_MS), purgeAt: purge };
}
/** Дууссан: UB Beauty-ээс дахин уншихгүй (админ «Одоо шалгах» дарвал уншина) */
export const isOver = (c, nowMs) => (c.state === 'booked' || c.state === 'cancelled') && Math.max(c.endMs, c.movedAt) + WATCH_AFTER_MS <= nowMs;

/** Админд тэмдэглэх зүйлс (тогтмол код — admin/consult-lib.js FLAGS) */
export function flagsOf(c, settings, nowMs) {
  const f = [];
  const ahead = c.endMs > nowMs;
  if (c.refund) f.push('refund');
  if (c.state === 'cancelled' && c.ub.pay === 'paid') f.push('paid_cancelled');
  if (c.missing) f.push('missing');
  // Түр тасалдлыг тэмдэглэхгүй: түлхүүр / суваг хаагдсан, эсвэл цагаас удаан уншигдахгүй байгаа (энд харагдаж буй цаг, төлбөр хуучирсан)
  if (!isOver(c, nowMs) && (c.ub.err === 'key' || c.ub.err === 'paused' || (c.ub.err && nowMs - c.ub.since > HOUR))) f.push('ub_error');
  // Төлсөн ч UB Beauty-д баталгаажаагүй (эмнэлэг гараар баталгаажуулах горим г.м.): цаг нь өнгөрсөн ч мартагдах ёсгүй
  const paidWaits = c.state === 'awaiting' && c.ub.pay === 'paid' && nowMs - c.createdAt > 20 * MIN;
  if (paidWaits) f.push('paid_waiting');
  else if (c.state === 'awaiting' && nowMs - c.createdAt > HOUR) f.push('stuck');
  if (ahead && c.state === 'booked' && !c.sample) {
    // UB Beauty төлбөргүйгээр баталгаажуулсан (ресепшн гараар, эсвэл урьдчилсан төлбөргүй горим): урилга ажилтны зөвшөөрлийг хүлээнэ
    if (onHold(c)) f.push('on_hold');
    else if (c.ub.pay !== 'paid') f.push('unpaid');
    const want = wantedInvite(c, settings, nowMs);
    const ready = Boolean(want) && synced(c, want);
    const { inv, letterCustomer: l } = c;
    // Урилга нь замдаа: тэмдэглэлийг нь бичиж байна, Meet холбоосыг нь хүлээж байна (`no_meet`), захидлыг нь оролдсон (`letter_failed`)
    const going = Boolean(l.sig || l.fail.sig) || (inv.state === 'sending' && inv.leaseUntil > nowMs) || (ready && !inv.meet);
    const idle = !going && nowMs - Math.max(c.bookedAt, inv.sentAt) > 20 * MIN;
    // Тэмдэглэл нь дахин дахин бүтэлгүйтсэн (захидал түүнийг хүлээдэг), эсвэл баталгаажаад 20 минут болоход урилга хөдлөөгүй
    if (want && (idle || (!ready && (inv.state === 'failed' || inv.tries > 1)))) f.push(knows(c) ? 'update_failed' : 'invite_failed');
    if (!doctorEmail(settings, c.doctorId)) f.push('doctor_email');
    if (ready && !inv.meet && nowMs - inv.sentAt > 10 * MIN) f.push('no_meet');
    if (ready && settings.openMeet && inv.access !== 'open' && inv.accessErr) f.push('meet_closed');
    // Урьсан хоёрын хэн нэгэнд нь захидал очоогүй / очсон эсэх нь тодорхойгүй: өөр замаар мэдэгдэл очдоггүй тул ажилтан дахин илгээнэ, утсаар
    // хэлнэ. Өмнөх эмчийнх нь `cancel_failed`-д: «Урилга дахин илгээх» түүнд очдоггүй
    const letters = Object.keys(LETTERS).map((who) => ({ l: c[PEOPLE[who]], want: wantedLetter(c, settings, who, nowMs) })).filter((x) => x.want);
    if (letters.some((x) => refusedOften(x.l, x.want, nowMs))) f.push('letter_failed');
    if (letters.some((x) => inDoubt(x.l, x.want, nowMs))) f.push('letter_unsure');
    if (settings.forms && !c.form.off && c.form.state !== 'sent' && !hushed(c.form) && c.startMs - nowMs <= FORM_LATE_MS) f.push('no_form');
  }
  // Төлсөн атлаа урилга, эсвэл цаг нь шилжсэнийг хэлэх захидал очоогүй (очсон нь тодорхойгүй) байхад цаг нь өнгөрсөн: хэн нэгэн залгаж, цаг эсвэл
  // буцаалтыг шийдэх хүртэл мартагдах ёсгүй
  if (!ahead && c.state === 'booked' && !c.sample && !c.doneAt && c.ub.pay === 'paid' && !knewTime(c, nowMs)) f.push('never_invited');
  if (c.state === 'booked' && !c.doneAt) {
    if (c.form.urgent) f.push('urgent');
    if (noteStuck(c, settings, 'form', nowMs)) f.push('note_failed');
  }
  if (noteStuck(c, settings, 'photos', nowMs)) f.push('ask_failed');
  if (Object.keys(PEOPLE).some((who) => uninformed(c, settings, who, nowMs))) f.push('cancel_failed');
  if (c.left && nowMs - c.left > HOUR) f.push('wipe_late');
  return f;
}
/**
 * Ажилтан ЗААВАЛ мэдэх (улаан) тэмдгүүд: үйлчлүүлэгч мөнгөө төлсөн атлаа үзлэггүй / буцаалтгүй үлдэх, эсвэл яаралтай шинжтэй байж болзошгүй.
 * Цэсийн тоо, «Шийдэх» жагсаалт, ажилтанд очих захидал (alerts.js) бүгд үүгээр. admin/consult-lib.js URGENT-тэй ижил (тест тулгана).
 */
export const URGENT = Object.freeze([
  'refund', 'paid_cancelled', 'paid_waiting', 'missing', 'ub_error', 'invite_failed', 'never_invited', 'update_failed', 'cancel_failed', 'letter_failed', 'letter_unsure', 'no_meet', 'doctor_email',
  'on_hold', 'urgent',
]);
/** Ажилтан хараахан «Шийдсэн» гэж тэмдэглээгүй улаан тэмдгүүд */
export const alertsOf = (c, settings, nowMs) => (c.sample ? [] : flagsOf(c, settings, nowMs).filter((f) => URGENT.includes(f) && !c.ack.includes(f)));
/** Унаж, сэргэдэг гэмтэл: нэг үзлэгийн тухай НЭГ л удаа бичнэ, тасалдах бүрт биш. Дахин гарсныг цэсийн тоо, өглөөний захидал хэлнэ */
const ONCE = ['ub_error', 'missing'];
/**
 * Тэмдгүүдтэй холбоотой талбарууд: арилсан тэмдгийн «Шийдсэн», «мэдэгдсэн» бүртгэл арилна — дахин гарвал шинээр мэдэгдэнэ.
 * @returns {{ alert: number, news: number, ack: string[], told: string[] }}
 */
export function alertFields(c, settings, nowMs) {
  const now = flagsOf(c, settings, nowMs);
  const live = (list) => list.filter((f) => now.includes(f));
  const open = alertsOf(c, settings, nowMs);
  return { alert: open.length, news: open.filter((f) => !c.told.includes(f)).length, ack: live(c.ack), told: c.told.filter((f) => now.includes(f) || ONCE.includes(f)) };
}

/**
 * Үйлчлүүлэгчид ЯГ одоогийн цаг, эмч, хаягтай урилга очсон уу (үзлэг өнгөрсөн бол илгээсэн нь л хангалттай). UB Beauty захиалгыг түр
 * олохгүй байх (`missing`) нь үүнийг өөрчлөхгүй: тэр үед урилгыг шинэчилдэггүй тул зассан хаягт «илгээлээ» гэж хэлж болохгүй.
 */
export function inviteCurrent(c, settings, nowMs) {
  const l = c.letterCustomer;
  if (!wantedInvite({ ...c, missing: false }, settings, nowMs)) return knows(c);
  // Цуцлагдаад сэргэсэн: захидал нь очсон ч тэмдэглэл, Meet өрөө нь устсан байж болно
  if (!c.inv.sig) return false;
  // Хариу нь ирээгүй захидлыг автоматаар давтаж дуустал «илгээж байна»; админ дахин илгээж байгаа бол өмнөх нь очсон хэвээр
  return l.sig === inviteSig(c, 'customer', c.email) && (reached(l) || (letterState(l, nowMs) !== 'sending' && !willRepeat(l, nowMs)));
}

/**
 * Админ «Урилга дахин илгээх» хэнд очих вэ: одоогийн мэдээлэлтэй захидал нь хараахан очоогүй / очсон эсэх нь тодорхойгүй хүнд (`who`);
 * бүгдэд очсон бол үйлчлүүлэгчид дахин (`again`). Админы цонх энэ нэрсийг харуулна (visits-admin.js `resendTo`), дарсны дараа runner.js
 * дахин тулгана.
 * @returns {{ who: ('customer'|'doctor')[], again: boolean }}
 */
export function resendPlan(c, settings, nowMs) {
  const want = wantedInvite({ ...c, missing: false, allow: true }, settings, nowMs);
  const guests = Object.keys(LETTERS).slice(0, want ? want.guests.length : 1);
  if (!want || !c.inv.meet) return { who: guests, again: false };
  // Тэмдэглэл нь хуучирсан ч мэдээлэл нь өөрчлөгдөөгүй хүнд захидал очихгүй (жишээ нь зөвхөн эмчийн хаяг нэмэгдсэн): letterView хүн бүрээр тулгана
  const missing = guests.filter((who) => ['waiting', 'failed', 'unsure'].includes(letterView(c, settings, who, nowMs).state));
  return missing.length ? { who: missing, again: false } : { who: ['customer'], again: true };
}

/** Үйлчлүүлэгчийн хөтөчид: зөвхөн өөрийнх нь мэдэх зүйл, и-мэйлийг далдалж */
export function publicView(c, settings, nowMs) {
  const current = inviteCurrent(c, settings, nowMs);
  const want = wantedInvite({ ...c, missing: false }, settings, nowMs);
  // Өрөөний холбоос захидлаас түрүүлж харагдана; хаягаа зассанаас хойш шинэ өрөө үүсэх хүртэл хуучныг нь өгөхгүй
  const meet = current || !want || synced(c, want) ? c.inv.meet : '';
  return {
    state: c.state,
    refund: c.refund,
    startMs: c.startMs,
    endMs: c.endMs,
    doctor: c.doctorName,
    email: maskEmail(c.email),
    fixesLeft: canFix(c, nowMs) ? Math.max(0, MAX_EMAIL_FIXES - c.fixes) : 0,
    // Алдааг үйлчлүүлэгчид харуулахгүй («илгээж байна» хэвээр) — дэлгэрэнгүйг админ харна. held = төлбөргүй баталгаажсан, ажилтан шалгана
    invite: c.state === 'booked' ? { state: current ? 'sent' : onHold(c) ? 'held' : 'sending', meet } : { state: 'none', meet: '' },
    // open = бөглөх холбоосыг нь public-api.js нэмнэ
    form: !settings.forms ? '' : c.form.state === 'sent' ? 'sent' : formOpen(c, nowMs) ? 'open' : '',
  };
}
/** Үзлэгийн бичлэгийг бүхэлд нь устгаж болох уу: өнгөрсөн, цуцлагдсан нь. Хүлээж байгаа хүнд нь болохоо больсныг хараахан хэлээгүй бол үгүй */
export const canRemove = (c, nowMs) => c.sample
  || ((c.endMs <= nowMs || c.state === 'cancelled') && !Object.keys(PEOPLE).some((who) => ending(c, who, nowMs) && !c[PEOPLE[who]].gone));
/** И-мэйлийг засаж болох үе: төлбөр хүлээж буй эсвэл баталгаажсан, үзлэг ДУУСААГҮЙ («урилга ирсэнгүй» гэж цаг нь болоход залгадаг) */
export const canFix = (c, nowMs) => (c.state === 'awaiting' || c.state === 'booked') && c.endMs > nowMs;
