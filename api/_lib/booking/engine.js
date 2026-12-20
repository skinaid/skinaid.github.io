/**
 * Чатаар цаг захиалах — engine: нэг ирсэн мессеж → нэг үр дүн (дараагийн алхмын мессеж, эсвэл «AI хариул», «орхи», «хойшлуул»).
 * UB Beauty-ийн дуудлага (ub-client.js), захиалгын бүртгэл (store.js), урсгалын төлөв, текст (flow.js)-ийг холбоно.
 *
 * ЭНЭ ФАЙЛ ЮУ Ч ИЛГЭЭХГҮЙ: хүлээн авагчийг мэдэхгүй, Meta-ийн Send API / илгээх замыг импортлохгүй (архитектурын тест).
 * Илгээлтийг pipeline.js → outbound.js хийнэ; төлөв үйлчлүүлэгчийн ХАРСАНТАЙ таарахын тулд дараагийн алхмын төлөв (`onSent`)
 * ЗӨВХӨН мессеж амжилттай илгээгдсэн үед бичигдэнэ. Захиалга UB Beauty-д үүссэний дараах төлөв (`always`) үргэлж бичигдэнэ.
 *
 * Утас: `livePhone` — ЗӨВХӨН хариулж буй мессежийн авч ирсэн дугаар (webhook-ийн санах ойгоос). Локал хувьсагчаас өөр
 * хаана ч хадгалагдахгүй, логлогдохгүй; UB Beauty руу захиалга үүсгэхэд л явна. Мессежид далдалсан хэлбэрээр (99****33).
 *
 * Гаж нөлөөний өмнө: `preflight()` (outbound.js — горим, зогсоолт, ажилтан оролцсон, хуучирсан мессеж…) давсан үед л
 * UB Beauty руу захиалга үүсгэнэ; өдөр/цагийн таг (`store.reserveBookingPost`) — UB Beauty цагт 20 оролдлого зөвшөөрдөг.
 *
 * Урсгал тасрахгүй байх (2026-12-07): зөвхөн хавсралт (зураг, бичлэг, дуут мессеж, файл) ирэхэд `media()` — сануулга +
 * одоогийн алхам (төлбөрийн алхамд: төлбөрийн төлөв); яриа ажилтанд шилжсэн үед `payStatus()` — зөвхөн төлбөрийн төлөв.
 * Аль аль нь ЗАХИАЛГА ҮҮСГЭХГҮЙ (book() руу хэзээ ч орохгүй), тогтмол текст л буцаана. Хувийн мэдээллийн нууцлалыг (нэр,
 * утас → «[нэр]», «[утас]») pipeline `flow.js privateMasks`-аар салаа бүрийн өмнө хийнэ; энд зөвхөн «нэр мөн үү» гэж
 * асуусан үгийн маск (`maskEventIds`).
 */
import { cleanStaff, providersFor, roleWords } from '../../../assets/js/booking-staff.js';
import { bookingDayUrl, bookingUrl } from '../booking-link.js';
import { CLINIC } from '../clinic-facts.js';
import { isTruncatedText } from '../guardrails.js';
import { HUMAN_QUICK_REPLY } from '../social/disclosure.js';
import { detectRiskSignals, hasStateWord, isStateStatement } from '../social/intents.js';
import { bookingLive, siteHandoffLive } from '../social/settings-logic.js';
import * as F from './flow.js';
import { maskPhone, normalizeMnMobile } from './phone.js';
import { idemKey, nextIdemKey, UbError } from './ub-client.js';

/** Алхамд шаардлагатай үлдэгдэл хугацаа (webhook-ийн төсөв 50 с): step — UB унших + илгээх; post — захиалга үүсгэх (12 с) +
 *  бүртгэл + илгээх; afterAgent — Claude-ийн дараа эхлүүлэх; retry — үхсэн захиалгын дараа шинэ түлхүүрээр дахин */
export const FLOW_MIN_MS = Object.freeze({ step: 20_000, post: 30_000, afterAgent: 15_000, retry: 14_000 });
/** Ресепшнд харагдах тэмдэглэл (UB Beauty-д эх сурвалжийн талбар байхгүй) */
export const BOOKING_NOTE = 'Messenger AI туслахаар захиалсан';

const CLEAR = Object.freeze({ booking: null, bkExpireAt: null });
const ANY = Object.freeze({ mode: 'any', id: null, name: null });
/** Давталтаар буцсан захиалга ашиглах боломжгүй: цуцлагдсан, эсвэл төлбөр нь хүлээгдэж буй биш (hold дууссан).
 *  Төлбөрийн мэдээлэлгүй `pending_payment` (нэхэмжлэх үүсэж дуусаагүй) үхсэн БИШ — тусад нь «дараа дахин» гэж үзнэ. */
const isDead = (v) => v.status === 'cancelled' || (v.status === 'pending_payment' && Boolean(v.payment) && v.payment.status !== 'pending');

/**
 * @param {{ ub: ReturnType<typeof import('./ub-client.js').createUbClient>, store: ReturnType<typeof import('../store.js').createStore>,
 *   now?: () => Date, clock?: () => number, log?: (m: string) => void, newToken?: (len?: number) => string }} deps
 */
export function createBookingEngine(deps) {
  const { ub, store } = deps;
  const now = deps.now ?? (() => new Date());
  const clock = deps.clock ?? Date.now;
  const log = deps.log ?? ((m) => console.warn(m));
  const token = deps.newToken ?? F.newToken;
  const ctx = () => ({ link: bookingUrl(), clinicPhone: CLINIC.phoneDisplay });

  /** Дараагийн төлөв (илгээгдсэн үед л бичигдэнэ) */
  const persist = (state) => {
    const t = now();
    const s = { ...state, updatedAt: t };
    return { booking: s, bkExpireAt: F.expiryOf(s, t) };
  };
  const out = (step, m, extra = {}) => ({
    type: /** @type {const} */ ('reply'), step, text: m.text, ...(m.storeText ? { storeText: m.storeText } : {}),
    quickReplies: m.quickReplies ?? [], ...(m.buttons ? { buttons: m.buttons } : {}), onSent: {}, always: {}, ...extra,
  });
  const reply = (state, m) => out(state.step, m, { onSent: persist(state) });
  /** Урсгал дуусна — төлөв мессеж хүрсэн эсэхээс үл хамааран арилна */
  const end = (m, extra = {}) => out('end', m, { always: { ...CLEAR }, ...extra });
  /** Хариуцсан ажилтанд (сэдвийн текст); төлбөрийн алхамд захиалга, hold, «Төлбөр шалгах» хэвээр (латин бичвэрийн шилжүүлэлттэй ижил) */
  /** `why` — ноорогийн нэмэлт шалтгааны код (agent.js flowDraft; labels.js) — тогтмол код л, бичвэр биш */
  const handoffKeepPay = (state, text, why = null) => (state?.step === 'pay'
    ? out('pay', F.withSuffix(F.renderHandoff(text, ctx().clinicPhone), F.holdLive(state, now()) ? F.payKeptNote : F.payLateNote), { handoff: true, unread: true, ...(why ? { why } : {}) })
    : end(F.renderHandoff(text, ctx().clinicPhone), { handoff: true, unread: true, ...(why ? { why } : {}) }));
  /** Эзэмшигчид харагдах сүүлийн алдаа (код л) — суваг хаалттай, түлхүүр хүчингүй г.м. */
  const alert = (code) => store.patchStatus({ lastBookingError: { code: String(code).slice(0, 40), at: now() } }).catch(() => {});

  /* ---------- UB Beauty-ийн өгөгдөл ---------- */

  /** Үйлчилгээний мэргэжилтнүүд (сайтын дүрмээр — booking-staff.js); ажилтангүй эмнэлэгт эмч шаардахгүй */
  async function staffFor(serviceId) {
    const [clinic, list, all] = await Promise.all([ub.clinic(), ub.doctors(serviceId), ub.doctors()]);
    const everyone = cleanStaff(all);
    if (!everyone.length) return { clinic, staff: [], required: false, canPick: false };
    const { staff } = providersFor(cleanStaff(list), everyone);
    return { clinic, staff, required: true, canPick: clinic.showDoctorNames && staff.length > 1 && staff.every((d) => d.name) };
  }
  const targetsOf = (state, sf) => {
    if (!sf.required) return [{ id: null, name: null }];
    const one = state.staff?.mode === 'one' ? sf.staff.find((d) => d.id === state.staff.id) : null;
    return one ? [one] : sf.staff;
  };
  /** Мэргэжилтэн бүрийн сул цагийг зэрэг авч нэгтгэнэ; нэг нь унасан бол алгасна, бүгд унасан бол алдаа */
  async function merged(serviceId, targets, from, to) {
    const res = await Promise.allSettled(targets.map((d) => ub.availability({ serviceId, doctorId: d.id, from, to })));
    const ok = [];
    let firstErr = null;
    res.forEach((r, i) => {
      if (r.status === 'fulfilled') ok.push({ doctor: { id: targets[i].id, name: targets[i].name ?? null }, days: r.value });
      else firstErr ??= r.reason;
    });
    if (!ok.length && firstErr) throw firstErr;
    return F.mergeAvailability(ok);
  }

  /* ---------- Алхам бүрийн мессеж ---------- */

  async function showCategories(state, notice) {
    const cats = F.categoriesOf(await ub.services());
    if (!cats.length) throw new UbError('CHANNEL_PAUSED');
    if (cats.length === 1) return showServices({ ...state, cat: cats[0], page: 0 }, notice);
    const s = { ...state, step: 'cat', token: token(), options: cats, cat: null, svc: null };
    return reply(s, F.withNotice(F.renderCategories(s, cats), notice));
  }
  async function showServices(state, notice) {
    const all = await ub.services();
    const list = all.filter((x) => F.categoryOf(x) === state.cat);
    // Ангилал алга болсон (UB-д өөрчлөгдсөн) — ганц ангилалтай бол тэрийгээ, эс бөгөөс ангиллын жагсаалт
    if (!list.length) {
      if (F.categoriesOf(all).length > 1) return showCategories({ ...state, page: 0 }, notice);
      throw new UbError('CHANNEL_PAUSED');
    }
    const s = { ...state, step: 'svc', token: token(), options: list.map((x) => x.id), svc: null };
    return reply(s, F.withNotice(F.renderServices(s, list), notice));
  }
  function showConfirm(state, notice) {
    const s = { ...state, step: 'confirmSvc', token: token(), options: [] };
    return reply(s, F.withNotice(F.renderConfirmService(s), notice));
  }
  async function showDays(state, notice) {
    const sf = await staffFor(state.svc.id);
    const targets = targetsOf(state, sf);
    if (!targets.length) return showCategories({ ...state, page: 0 }, F.messageForError('SERVICE_UNAVAILABLE').text);
    const staff = sf.required && targets.length === 1 && state.staff?.mode === 'one' && targets[0].id === state.staff.id ? state.staff : { ...ANY };
    const today = F.ubToday(now());
    const last = F.addDays(today, sf.clinic.horizonDays);
    let win = state.win && state.win >= today ? state.win : today;
    let note = notice;
    if (win > last) {
      win = today;
      note ??= F.NOTICE.noMoreDays;
    }
    let days = [];
    let to = win;
    // Хоосон цонх тааралдвал нэг удаа урагшилна (≤ 14 хоног / дуудлага — API-ийн хязгаар)
    for (let i = 0; i < 2; i++) {
      to = F.addDays(win, 13) < last ? F.addDays(win, 13) : last;
      days = (await merged(state.svc.id, targets, win, to)).filter((d) => d.slots.length);
      if (days.length || to >= last) break;
      win = F.addDays(to, 1);
    }
    const shown = days.slice(0, F.DAY_PAGE).map((d) => d.date);
    const s = {
      ...state, step: 'day', token: token(), staff, win, options: shown, page: 0, date: null, slot: null,
      // «Дараагийн өдрүүд» дарвал эндээс үргэлжилнэ
      next: F.addDays(days.length > shown.length ? shown[shown.length - 1] : to, 1),
    };
    return reply(s, F.withNotice(F.renderDays(s, shown, { canPickStaff: sf.canPick, hasMore: days.length > shown.length || to < last }), note));
  }
  async function showStaff(state, notice) {
    const sf = await staffFor(state.svc.id);
    if (!sf.canPick) return showDays(state, notice);
    const staff = sf.staff.slice(0, F.STAFF_MAX);
    const s = { ...state, step: 'staff', token: token(), options: ['any', ...staff.map((d) => d.id)], page: 0 };
    return reply(s, F.withNotice(F.renderStaff(s, staff, roleWords(staff).lower), notice));
  }
  async function showTimes(state, notice) {
    const sf = await staffFor(state.svc.id);
    const day = (await merged(state.svc.id, targetsOf(state, sf), state.date, state.date)).find((d) => d.date === state.date);
    const slots = day?.slots ?? [];
    if (!slots.length) return showDays({ ...state, date: null, slot: null }, notice ?? F.NOTICE.noSlotsDay);
    const pages = Math.ceil(slots.length / F.TIME_PAGE);
    const page = (Number(state.page) || 0) % pages;
    const shown = slots.slice(page * F.TIME_PAGE, (page + 1) * F.TIME_PAGE);
    const s = { ...state, step: 'time', token: token(), page, options: shown, slot: null };
    return reply(s, F.withNotice(F.renderTimes(s, shown, { hasMore: pages > 1 }), notice));
  }
  function showName(state, notice) {
    const s = { ...state, step: 'name', token: token(), options: [], ask: null };
    return reply(s, F.withNotice(F.renderName(s), notice));
  }
  /** «“…” — таны нэр мөн үү?» (flow.js nameCandidate): асуусан үг `ask`-д — нэртэй (`name`) ижил газар, ижил хугацаанд */
  function showNameAsk(state, cand) {
    const s = { ...state, step: 'name', token: token(), options: [], ask: cand };
    return reply(s, F.renderNameAsk(s, cand));
  }
  async function showSummary(state, notice) {
    const clinic = await ub.clinic();
    const s = { ...state, step: 'phone', token: token(), options: [] };
    return reply(s, F.withNotice(F.renderSummary(s, { mode: clinic.mode }), notice));
  }
  /** Одоогийн алхмыг шинэ token-оор дахин харуулна (хуучирсан товч, танигдаагүй бичвэр, «Захиалга руу буцах») */
  function rerender(state, notice) {
    switch (state.step) {
      case 'cat': return showCategories(state, notice);
      case 'svc': return showServices(state, notice);
      case 'confirmSvc': return showConfirm(state, notice);
      case 'day': return showDays(state, notice);
      case 'staff': return showStaff(state, notice);
      case 'time': return showTimes(state, notice);
      case 'name': return showName(state, notice);
      case 'phone': return showSummary(state, notice);
      default: return showCategories(F.newFlow(now(), token(16)), notice);
    }
  }
  /** Шинэ урсгал: AI ганц үйлчилгээ иш татсан бол түүнийг баталгаажуулж, эс бөгөөс ангиллаас */
  async function startFresh(ubServiceId, notice) {
    const clinic = await ub.clinic();
    if (!clinic.prepayReady) throw new UbError('PAYMENT_UNAVAILABLE');
    const base = F.newFlow(now(), token(16));
    const svc = ubServiceId ? (await ub.services()).find((x) => x.id === ubServiceId) : null;
    if (svc) return showConfirm({ ...base, cat: F.categoryOf(svc), svc: { id: svc.id, name: svc.name, dur: svc.duration } });
    return showCategories(base, notice);
  }

  /* ---------- Төлбөр шалгах ---------- */

  /**
   * `ref`-ийн захиалга (зөвхөн энэ ярианых) → төлөв. explicit = «Төлбөр шалгах» дарсан / үйлчлүүлэгч төлсөн гэсэн (QPay-ээс
   * асууна, ≤ 6/мин); үгүй бол зөвхөн UB-ийн бүртгэлийг уншина. Хуучин товч (өөр урсгал эхэлсэн байсан ч) зөв хариулна.
   * ЗАХИАЛГА ҮҮСГЭХГҮЙ — зөвхөн уншина. opts.human — яриа ажилтанд шилжсэн үеийн хувилбар (ботын quick reply-гүй);
   * opts.pending — төлбөр ХҮЛЭЭГДЭЖ БУЙ / шалгаж чадаагүй үед л (илгээгдсэн бол) бичих төлөв (зургийн тэмдэг): дууссан
   * (төлөгдсөн, хугацаа дууссан) үед `always: CLEAR`-ийг дарж төлвийг сэргээхгүй.
   */
  async function payCheck(psidHash, state, ref, explicit, opts = {}) {
    const c = ctx();
    const mine = Boolean(state && state.ref === ref);
    const human = opts.human === true;
    const keep = mine && opts.pending ? { onSent: persist(opts.pending) } : {};
    const rec = ref ? await store.readChatBooking(ref) : null;
    if (!rec || rec.threadId !== psidHash) {
      const m = F.renderEnd('unknown', c);
      return out('pay', human ? { ...m, quickReplies: [] } : m, { always: mine ? { ...CLEAR } : {} });
    }
    const info = { serviceName: rec.serviceName, date: rec.date, label: rec.label };
    let view;
    try {
      view = explicit ? await ub.checkPayment(rec.bookingId) : await ub.getBooking(rec.bookingId);
    } catch (e) {
      if (!(e instanceof UbError)) throw e;
      if (e.code !== 'NOT_FOUND') {
        // Захиалга, hold хэвээр — «сайтаар захиална уу» гэхгүй (төлсөн хүн дахин төлөх ёсгүй); товчоор дахин шалгана
        const m = F.messageForError(e.code, { where: 'check', ...c });
        if (m.alert) await alert(e.code);
        return out('pay', { text: m.text, quickReplies: [], buttons: F.checkButtons(ref) }, keep);
      }
      view = { status: 'cancelled', payment: { status: 'cancelled', amount: null, holdUntil: null, url: null } };
    }
    const r = F.renderPayStatus(info, view, { ref, clinicPhone: c.clinicPhone, human });
    const payStatus = view.payment?.status ?? null;
    if (rec.status !== view.status || rec.payStatus !== payStatus) await store.patchChatBooking(ref, { status: view.status, payStatus }, r.done ? r.outcome : '');
    return out('pay', r, { ...(r.handoff ? { handoff: true } : {}), ...(r.done ? {} : keep), always: r.done && mine ? { ...CLEAR } : {} });
  }

  /* ---------- Захиалга үүсгэх ---------- */

  async function afterPostError(e, state) {
    const m = F.messageForError(e.code, { where: 'post', field: e.field, ...ctx() });
    if (m.alert) await alert(e.code);
    switch (m.next) {
      case 'time': return showTimes({ ...state, page: 0, slot: null }, m.text);
      case 'day': return showDays({ ...state, win: null, date: null, slot: null }, m.text);
      case 'staff': return showDays({ ...state, staff: { ...ANY }, win: null, date: null, slot: null }, m.text);
      case 'cat': return showCategories({ ...state, page: 0, date: null, slot: null }, m.text);
      case 'name': return showName(state, m.text);
      case 'phone': return showSummary(state, m.text);
      default: return end({ text: m.text, quickReplies: [HUMAN_QUICK_REPLY] });
    }
  }

  async function book({ psidHash, thread, state, phone, eventId, deadline, preflight }) {
    const c = ctx();
    // Хугацаа хүрэлцэхгүй: хойшлуулбал утас (зөвхөн энэ хүсэлтийн санах ойд) алдагдана — захиалга үүсгэлгүй дахин асууна
    if (deadline - clock() < FLOW_MIN_MS.post) return showSummary(state, F.NOTICE.phoneRetry);
    // Илгээх боломжгүй (зогсоолт, ажилтан оролцсон, хуучирсан мессеж…) бол UB Beauty руу юу ч явуулахгүй
    const pf = await preflight();
    // Шалгалт өөрөө унасан (Firestore түр алдаа) — мессежийг хаяхгүй: pipeline event-ийг дахин оролдоно
    if (pf && pf.ok !== true && pf.reason === 'error') throw new Error('preflight_error');
    if (!pf || pf.ok !== true) return { type: /** @type {const} */ ('drop'), always: {} };
    const clinic = await ub.clinic();
    if (!clinic.prepayReady) throw new UbError('PAYMENT_UNAVAILABLE');
    const reserved = await store.reserveBookingPost({ psidHash, thread, eventId });
    if (!reserved.ok) return end({ text: F.messageForError('LOCAL_CAP', c).text, quickReplies: [HUMAN_QUICK_REPLY] });
    const counted = reserved.threadFields;
    const withCount = (o) => ({ ...o, always: { ...o.always, ...counted } });

    const args = { serviceId: state.svc.id, doctorId: state.slot.doctorId ?? null, start: state.slot.start, name: state.name, phone, note: BOOKING_NOTE };
    let key = idemKey({ flowId: state.flowId, serviceId: args.serviceId, doctorId: args.doctorId, start: args.start, phone });
    let view;
    try {
      view = await ub.createBooking({ key, ...args });
      // Ижил түлхүүрийн хуучин (үхсэн) захиалга буцсан — гинжин шинэ түлхүүрээр нэг удаа
      if (!view.created && isDead(view) && deadline - clock() >= FLOW_MIN_MS.retry) {
        // Хоёр дахь POST ч UB Beauty-ийн цагийн тагт тоологдоно — цагийн тоонд нэмж, таг хүрсэн бол дараа дахин
        const again = await store.reserveBookingPost({ psidHash, thread, hourOnly: true });
        if (!again.ok) throw new UbError('NETWORK');
        key = nextIdemKey(key, view.id);
        view = await ub.createBooking({ key, ...args });
      }
      // Үхсэн хэвээр, эсвэл төлбөрийн мэдээлэлгүй `pending_payment` (UB Beauty нэхэмжлэхээ үүсгэж дуусаагүй байхад давталт
      // ирсэн) — шинэ түлхүүр рүү ҮСРЭХГҮЙ (өөрийн hold-той давхардана): ижил түлхүүрээр дараа дахин
      if (isDead(view) || (view.status === 'pending_payment' && !view.payment)) throw new UbError('NETWORK');
    } catch (e) {
      if (!(e instanceof UbError)) throw e;
      return withCount(await afterPostError(e, state));
    }

    const ref = token(12);
    // Hold дуусах мөч: UB Beauty өгөөгүй бол 15 минут (бүртгэл ба төлөв хоёуланд ижил — admin «хугацаа өнгөрсөн»-ийг зөв харуулна)
    const hold = view.payment ? (view.payment.holdUntil ?? new Date(now().getTime() + 15 * 60_000)) : null;
    const info = { serviceName: view.serviceName || state.svc.name, date: view.date || state.date, label: view.label || state.slot.label };
    const record = {
      bookingId: view.id, serviceId: state.svc.id, serviceName: info.serviceName, doctorId: view.doctorId ?? state.slot.doctorId ?? null,
      doctorName: view.doctorName ?? state.slot.doctorName ?? null, date: info.date, label: info.label, start: view.start || state.slot.start,
      mode: clinic.mode, status: view.status, payStatus: view.payment?.status ?? null, amount: view.payment?.amount ?? null, holdUntil: hold,
    };
    const maskedPhone = maskPhone(phone);
    if (view.status === 'pending_payment' && view.payment) {
      const t = now();
      // Төлбөр хүлээх төлөв — НЭРГҮЙ (нэр зөвхөн захиалга үүстэл); мессеж хүрээгүй ч «Төлбөр шалгах» хариулж чадна
      const next = {
        v: F.FLOW_VERSION, flowId: state.flowId, step: 'pay', token: token(), options: [], page: 0, ref, bookingId: view.id,
        holdUntil: hold, info, startedAt: state.startedAt ?? t, updatedAt: t,
      };
      const bkExpireAt = F.expiryOf(next, t);
      await store.saveChatBooking({ psidHash, ref, record, threadBooking: next, bkExpireAt });
      return out('pay', F.renderPayment(info, view.payment, { ref, maskedPhone, clinicPhone: c.clinicPhone }), { always: { booking: next, bkExpireAt, ...counted } });
    }
    await store.saveChatBooking({ psidHash, ref, record, threadBooking: null, bkExpireAt: null });
    return withCount(end(F.renderResult(info, view.status, { maskedPhone, clinicPhone: c.clinicPhone }), { step: 'done' }));
  }

  /* ---------- Алдаа ---------- */

  /** Унших үеийн UB алдаа → мэдэгдэл; боломжтой бол өмнөх алхам руу */
  async function onError(e, state) {
    if (!(e instanceof UbError)) throw e;
    const m = F.messageForError(e.code, { where: 'read', field: e.field, ...ctx() });
    if (m.alert) await alert(e.code);
    try {
      if (state?.svc && m.next === 'staff') return await showDays({ ...state, staff: { ...ANY }, win: null, date: null, slot: null }, m.text);
      if (state?.svc && (m.next === 'day' || m.next === 'time')) return await showDays({ ...state, win: null, date: null, slot: null }, m.text);
      if (state && m.next === 'cat') return await showCategories({ ...state, page: 0, svc: null, date: null, slot: null }, m.text);
    } catch (e2) {
      if (!(e2 instanceof UbError)) throw e2;
    }
    // Түр зуурын алдаа: төлөв хэвээр — үйлчлүүлэгч дараа «Захиалга руу буцах» дарж үргэлжлүүлнэ
    if (m.next === 'stay' && state) return out(state.step, { text: m.text, quickReplies: [F.RESUME_QR, HUMAN_QUICK_REPLY] });
    return end({ text: m.text, quickReplies: [HUMAN_QUICK_REPLY] });
  }

  /* ---------- Нэг мессеж → үр дүн ---------- */

  /**
   * `note.unread` — урсгал энэ чөлөөт бичвэрийг УНШИЛГҮЙ залгисан (латин / үсэггүй бичвэрт алхмыг дахин харуулсан; нэрийн алхамд
   * нэр ч биш, тийм / үгүй ч биш бичвэрт нэрийг дахин асуусан; утасны алхамд дугаар + өөр агуулга — зөв дугаараар захиалга үүссэн
   * ч; утасны алхамд хэлбэрээр нь л «нэр» гэж тааварлаад хаясан — өгсөн нэртэй таараагүй — бичвэр (дан, эсвэл дугаарын хажууд);
   * хугацаа нь дууссан нэрийн алхамд ирсэн бичвэр): AI руу ч яваагүй, ажилтан ч үзээгүй — эмнэлгийн агуулгатай байж болзошгүй.
   * `handle` үр дүнд `unread: true` болгож дамжуулна (pipeline: «төлчихлөө» бичвэрийн зам хаагдана). Танигдсан оролт (товч, дугаар, сонголтын тоо / нэр, нэр гэж авсан бичвэр, тийм / үгүй) тэмдэглэгдэхгүй.
   */
  async function step({ psidHash, thread, event, livePhone, deadline, preflight, batch }, note = {}) {
    const t = now();
    const state = F.isActive(thread?.booking, t) ? thread.booking : null;
    const code = event?.payload?.quick_reply || event?.payload?.postback || '';
    const text = String(event?.payload?.text ?? '').trim();
    let input = F.parseCode(code);

    // «Төлбөр шалгах» — урсгалын төлөвөөс үл хамаарна (хуучин товч ч ажиллана)
    if (input?.kind === 'pay') return payCheck(psidHash, state, input.ref, true);
    // Төлбөр хүлээж байх үед: асуулт (кирилл чөлөөт бичвэр) → AI хариулна (хариуны доор «Захиалга руу буцах»); бусад бүх
    // оролт → одоогийн захиалгын төлөв (өөрийн hold-той мөргөлдөх шинэ захиалга эхлүүлэхгүй)
    if (state?.step === 'pay') {
      if (!input && text && !F.parseTyped(text) && !F.isUnreadable(text)) return { type: /** @type {const} */ ('pass'), always: {} };
      // 2026-12-12 (эзэмшигчийн шийдвэр, PR 80-ийн шалгалтын MAJOR 1): ЛАТИН үсэгтэй, төлбөрийн яриа гэж танигдаагүй бичвэр
      // («nuur havdaad bn», «tulchihluu», «bayrlalaa») → хариуцсан ажилтанд: сэдвийн текст (хүнд шинж — 103-тай) + «Захиалга тань
      // хэвээр…». Захиалга, hold, «Төлбөр шалгах» товч хэвээр (out — төлөв өөрчлөхгүй; pipeline toHuman → cancelFields төлбөрийн
      // төлвийг үлдээнэ). Өмнө нь төлөвийг л дахин харуулж, бичвэрийг хэн ч уншдаггүй байв — ажилтанд шилжээд 12 цагийн дараа
      // ботод буцсан ярианд ч. Үсэггүй бичвэр («👍», «?», цифр) хуучнаар. `note.unread` — бичвэрийг ажилтан хараахан уншаагүй:
      // «төлчихлөө» бичвэрийн хаалтын мөч = мессеж + 8 с (pipeline causeAt — дараалал алдагдсан автомат хариу шалтгааныг шийдэхгүй)
      // Товч (хуучин, танигдаагүй код — гарчиг нь бичвэр биш) хамаарахгүй. «ok / za»-гийн бичлэгийн хувилбар («okay», «zaa», «za
      // za» — isAckOnly) «ok» шиг төлөв авна (PR B-ийн бие даасан шалгалт 2026-12-12)
      const ack = !input && F.isAckOnly(text);
      if (!input && !code && text && !ack && !F.parseTyped(text) && !F.isPayTalkOnly(text) && /\p{L}/u.test(text)) {
        note.unread = true;
        return out('pay', F.withSuffix(F.renderHandoff(text, ctx().clinicPhone), F.holdLive(state, t) ? F.payKeptNote : F.payLateNote), { handoff: true });
      }
      // Уншигдахгүй (үсэггүй) чөлөөт бичвэр: төлөвийг дахин харуулна — гэхдээ бичвэрийг хэн ч уншаагүй. Цэвэр төлбөрийн яриа
      // («QPay-ээр төлсөн» — латин үсэгтэй ч зөвшөөрөгдсөн үгс л) танигдсан оролт: төлөв нь яг түүний хариу
      if (!input && text && !ack && !F.parseTyped(text) && !F.isPayTalkOnly(text)) note.unread = true;
      if (F.holdLive(state, t) || input?.kind !== 'start') return payCheck(psidHash, state, state.ref, false);
      return startFresh(null);
    }
    if (!input && text) input = F.parseTyped(text);
    if (!state) {
      // Хуучин цэсний «Болих» — шинэ урсгал эхлүүлэхгүй
      if (input?.kind === 'verb' && input.verb === 'x') return end(F.renderEnd('cancelled', ctx()));
      // Чөлөөт бичвэр энд зөвхөн engaged-ийн 4-р нөхцөлөөр ирнэ (хугацаа нь дууссан нэрийн алхамд нэр шиг бичвэр): нэр болгож авахгүй,
      // «[нэр]» болгож хаяна — хэн ч уншаагүй
      if (!input && text) note.unread = true;
      // Урсгалгүй үед: «Цаг захиалах» → эхэл; хуучин товч → хугацаа дууссаныг хэлээд эхнээс нь
      return startFresh(null, input?.kind === 'start' || input?.kind === 'resume' ? undefined : F.NOTICE.expired);
    }
    if (input?.kind === 'start' || input?.kind === 'resume') return rerender(state);
    // Хуучин цэсний товч (token таарахгүй) — утгыг нь одоогийн цэсэнд тайлбарлахгүй
    if (input && 'token' in input && input.token !== state.token) return rerender(state, F.NOTICE.stale);
    if (input?.kind === 'verb' && input.verb === 'x') return end(F.renderEnd('cancelled', ctx()));

    // Бичсэн оролт: нэр, утас, өдөр/цагийн нэр
    if (!input && text) {
      // 2026-12-20 (994304c-ийн шалгалт): танигдаагүй код (товч / postback) — текст нь товчны гарчиг, бичсэн нэр биш: нэр, «тийм /
      // үгүй» гэж авахгүй, нэрийн алхмыг дахин харуулна (өмнө нь «Би халуунтай» + танигдаагүй код → нэр «халуунтай»)
      if (code && state.step === 'name') return rerender(state, F.NOTICE.stale);
      if (state.step === 'name') {
        // «“…” — таны нэр мөн үү?» асуултад ГАРААР бичсэн хариу («Мөн», «Зөв» / «Биш», «Үгүй») — хариу нь өөрөө нэр БИШ.
        // «Биш»: асуусан бичвэр нэр биш байсан (насны бүлгийн язгууртай — «нялх…», «өсвөр…») → хариуцсан ажилтанд, урсгал дуусна.
        // Тийм / үгүй гэж танигдаагүй хариуг («Миний хүү», «Аан», өөр нэр) нэр гэж ТААХГҮЙ — нэрийг шинээр асууна (тэр асуултад
        // бичсэн нь л нэр болно; асуулттай бол «Ажилтантай ярих»)
        if (state.ask) {
          const ans = F.parseAskAnswer(text);
          if (ans === 'y') return showSummary({ ...state, name: state.ask, ask: null });
          if (ans === 'n') return end(F.renderAskNo(), { handoff: true });
          note.unread = true;
          return showName(state, F.NOTICE.nameRetry);
        }
        // «Bold bn», «Bold baina» → «Bold» (латин туслах үгийг хасна; өмнө нь «Bold bn»-ийг нэр болгож, «Bold baina»-д нэрийг дахин
        // асуусаар байв — дахин аудит 2026-12-12). Өгүүлбэр («Havdsan bn») энд хүрэхгүй — handle ажилтанд шилжүүлнэ
        const name = F.parseName(F.latinIntroName(text) ?? text);
        if (name) return showSummary({ ...state, name, ask: null });
        // Нэрийн алхамд бичсэн бусад бичвэр нэр агуулж болзошгүй («миний овог …») — AI руу ЯВУУЛАХГҮЙ, хадгалалтад «[нэр]»
        // (handle нууцална): дахин асууна. Асуулттай бол «Ажилтантай ярих».
        note.unread = true;
        return showName(state, F.NOTICE.nameRetry);
      }
      if (state.step === 'phone') {
        const phone = normalizeMnMobile(livePhone);
        // Хадгалалтын маск (pipeline → flow.js privateMasks)-тай ИЖИЛ ангилал — хариу, хадгалалт зөрөхгүй:
        const c = F.classifyPrivate(text, { knownName: state.name, fragments: true });
        // «Тааварласан нэр»: хэлбэрээр нь л нэр гэж авсан (өгсөн нэртэй таараагүй — «Болдоо», өөр нэр) — тэр хэсэг хаягдана (нэр
        // болохгүй, «[нэр]» / «[утас]» болж нуугдана); өгүүлбэр ч байж болох тул хэн ч уншаагүйд тооцно (өгүүлбэрийн шинжтэй бол
        // — «Нүүр Хорсоод», «… гэдэг» — доорх дүрмээр ажилтанд)
        const guess = F.isNameGuess(text, state.name);
        // 2026-12-12 (эзэмшигчийн шийдвэр, PR 80-ийн шалгалтын MAJOR 2): ӨГҮҮЛБЭР (нэрийн алхмын дүрмээр — «Нүүр Хорсоод»,
        // «99112233 нүүр хорсоод байна», «nuur havdaad bn»; дугаар өгөх ердийн «99112233 bn», «… руу залгаарай» биш) → захиалга
        // ҮҮСГЭХГҮЙ (дугаартай ч), хариуцсан ажилтанд (сэдвийн текст). Өмнө нь нэр гэж таагдаж «[нэр]» болж, эсвэл дугаартай бол
        // захиалга үүсэж үлдсэн бичвэрийг хэн ч уншдаггүй байв. AI замд очдог бичвэр (дугааргүй, нэрийн хэлбэргүй кирилл — «нүүр
        // хорсоод байна») хуучнаар AI замаар. `note.unread` — хаалтын мөч = мессеж + 8 с (төлбөрийн алхмын салаатай ижил)
        // `!code` — хуучин / танигдаагүй товчны гарчиг үйлчлүүлэгчийн бичвэр биш (хамгаалалт: одоогийн товчны гарчиг өгүүлбэр биш)
        const toAi = !phone && c?.kind !== 'phone' && c?.kind !== 'name' && !F.isUnreadable(text);
        // Хүчинтэй дугаартай бол (захиалга үүсэх гэж буй) латин үгийг зөвшөөрөгдсөн жагсаалтаар — сул үг / нэрээс бусад нь
        // өгүүлбэр; өгсөн нэрийн үгийг жижиг үсгээр давтвал («99112233 bold») өгүүлбэр биш (эцсийн аудит 2026-12-12)
        if (!toAi && !code && F.isPhoneStepSentence(text, { knownName: state.name, booking: Boolean(phone) })) {
          note.unread = true;
          return end(F.renderHandoff(text, ctx().clinicPhone), { handoff: true });
        }
        if (phone) {
          // 2026-12-20 (FAIL-CLOSED, нийлэг шалгалт — эзэмшигч батлаагүй): зөв дугаартай хамт ТАНИГДААГҮЙ үлдэгдэл (сул үг,
          // туслах үг, өгсөн нэрийн үгээс бусад — flow.js phoneStepLeftover: «99112233 халуунтай байна», «Миний нэр Хялбар, утас
          // 99112233», «Бат Болд 99112233 маргааш», таамагласан өөр нэр «Нэр Дорж Сүрэн 99112233») → захиалга ҮҮСГЭХГҮЙ, хариуцсан
          // ажилтанд (сэдвийн текст — өгүүлбэрийн салаатай ижил). Өмнө нь захиалга үүсэж, үлдэгдлийг хэн ч уншдаггүй байв.
          // Таамагласан нэр захиалгыг ЗӨВШӨӨРӨХГҮЙ. Хадгалалтын маск (classifyPrivate) өөрчлөгдөөгүй.
          // Код + дугаар (энд хүрсэн код = танигдаагүй / буруу хэлбэр — танигдсан товч дээр шийдэгдсэн) ч, багцын ӨӨР мессеж (товч —
          // «Цаг солих» дарсан ч, танигдаагүй үлдэгдэлтэй бичвэр ч) ч мөн: аль утгаар нь гэдэг нь тодорхойгүй — захиалгагүй ажилтанд
          const others = (batch?.events ?? []).filter((e) => e && e.id !== event?.id);
          if (code || F.phoneStepLeftover(text, state.name).length
            || others.some((e) => Boolean(e.code) || F.phoneStepLeftover(e.text ?? '', state.name).length > 0)) {
            note.unread = true;
            return end(F.renderHandoff([...others.map((e) => e.text ?? ''), text].join('\n'), ctx().clinicPhone), { handoff: true });
          }
          // Үлдэгдэл бүгд танигдсан ч AI уншаагүй хэлбэр («99112233 bn» — 'mixed') — захиалга үүснэ, уншаагүйд тооцно (хуучнаар)
          if (c?.kind === 'mixed' || guess) note.unread = true;
          return book({ psidHash, thread, state, phone, eventId: event.id, deadline, preflight });
        }
        // «Нэр засах» гэж гараар бичсэн = хураангуйн товч
        if (F.isNameFixTyped(text)) return showName(state);
        // Дугаар л ирсэн ч санах ойд алга (гадаад / хоёр дугаар / «За 99112233» / 9 орон / «9911 - 2233» / хуваасан хэсэг /
        // хожимдсон боловсруулалт) — AI руу явуулахгүй, дахин асууна (хадгалалтад «[утас]»). Дугаар + латин бичвэр ч мөн
        // (AI зам foreign_script-ээр урсгалыг таслана)
        if (c?.kind === 'phone' || (c?.kind === 'mixed' && F.isUnreadable(text))) {
          if (c.kind === 'mixed' || guess) note.unread = true;
          return showSummary(state, F.NOTICE.phoneRetry);
        }
        // ТОДОРХОЙ нэр (өгсөн нэртэйгээ таарсан, «Б. Дорж», «миний нэр …», том үсгээр эхэлсэн хоёр үг) — AI руу явуулахгүй
        // (хадгалалтад «[нэр]»): нэрийг ЭНД солихгүй — «Нэр засах» товч руу заана. Нэрийн хэлбэртэй бусад богино бичвэр
        // («Нүүр хорсоод байна») нэр БИШ байж болзошгүй тул доор хуучнаар AI замд (эмнэлгийн агуулгыг AI ажилтанд шилжүүлнэ);
        // дугаар + өөр агуулга ('mixed') мөн AI замд — түүнд очих текстэд дугаарын оронд «[утас]»
        // Тэр бичвэр хаягдана (нэр болохгүй, хураангуйд харагдахгүй) — тааварласан нэр бол «хэн ч уншаагүй» гэж тэмдэглэнэ
        if (c?.kind === 'name') {
          if (guess) note.unread = true;
          return showSummary(state, F.NOTICE.nameFix);
        }
      }
      if (state.step === 'day') {
        const n = F.matchLabel(text, (state.options ?? []).map((d) => F.dayLabel(d)));
        if (n) input = { kind: 'pick', n };
      } else if (state.step === 'time') {
        const n = F.matchLabel(text, (state.options ?? []).map((s) => String(s?.label ?? '')));
        if (n) input = { kind: 'pick', n };
      }
    }
    if (!input) {
      // Латин / үсэггүй бичвэр AI замд foreign_script-ээр ажилтанд шилжиж урсгалыг таслана — оронд нь дахин асууна.
      // Кирилл чөлөөт текст (асуулт) → AI хариулна, урсгал хадгалагдана
      if (!text || F.isUnreadable(text)) {
        note.unread = true;
        return rerender(state, state.step === 'name' ? F.NOTICE.nameRetry : F.NOTICE.stale);
      }
      return { type: /** @type {const} */ ('pass'), always: {} };
    }

    const opt = input.kind === 'pick' ? state.options?.[input.n - 1] : undefined;
    const v = input.kind === 'verb' ? input.verb : '';
    const page = Number(state.page) || 0;
    switch (state.step) {
      case 'cat':
        if (typeof opt === 'string') return showServices({ ...state, cat: opt, page: 0 });
        if (v === 'm') return showCategories({ ...state, page: page + 1 });
        if (v === 'b') return showCategories({ ...state, page: Math.max(0, page - 1) });
        break;
      case 'svc':
        if (typeof opt === 'string') {
          const svc = (await ub.services()).find((x) => x.id === opt);
          if (!svc) return showServices(state, F.messageForError('SERVICE_UNAVAILABLE').text);
          return showDays({ ...state, svc: { id: svc.id, name: svc.name, dur: svc.duration }, staff: { ...ANY }, win: null, page: 0 });
        }
        if (v === 'm') return showServices({ ...state, page: page + 1 });
        if (v === 'b') return page > 0 ? showServices({ ...state, page: page - 1 }) : showCategories({ ...state, page: 0 });
        break;
      case 'confirmSvc':
        if (v === 'y') return showDays({ ...state, staff: { ...ANY }, win: null });
        if (v === 'o') return showCategories({ ...state, svc: null, page: 0 });
        break;
      case 'day':
        if (typeof opt === 'string') return showTimes({ ...state, date: opt, page: 0 });
        if (v === 'm') return showDays({ ...state, win: state.next ?? null });
        if (v === 's') return showStaff(state);
        if (v === 'b') return showServices({ ...state, page: 0 });
        break;
      case 'staff':
        if (opt === 'any') return showDays({ ...state, staff: { ...ANY }, win: null });
        if (typeof opt === 'string') {
          const d = (await staffFor(state.svc.id)).staff.find((x) => x.id === opt);
          return showDays({ ...state, staff: d ? { mode: 'one', id: d.id, name: d.name ?? null } : { ...ANY }, win: null });
        }
        if (v === 'b') return showDays(state);
        break;
      case 'time':
        if (opt && typeof opt === 'object' && typeof opt.start === 'string') {
          const s = { ...state, slot: { start: opt.start, label: String(opt.label ?? ''), doctorId: opt.doctorId ?? null, doctorName: opt.doctorName ?? null } };
          return state.name ? showSummary(s) : showName(s);
        }
        if (v === 'm') return showTimes({ ...state, page: page + 1 });
        if (v === 'b') return showDays({ ...state, date: null, slot: null });
        break;
      case 'name':
        // «“…” — таны нэр мөн үү?» → «Тийм»: асуусан үг нэр болно
        if (v === 'y' && state.ask) return showSummary({ ...state, name: state.ask, ask: null });
        if (v === 'b') return showTimes({ ...state, page: 0, ask: null });
        return showName(state, F.NOTICE.nameRetry);
      case 'phone':
        if (v === 't') return showDays({ ...state, date: null, slot: null });
        if (v === 'b') return showName(state);
        break;
      default:
    }
    return rerender(state, F.NOTICE.stale);
  }

  /* ---------- «Сул өдөр → сайт» (chatBooking 'site_test' — settings-logic.js siteHandoffLive) ---------- */
  // ЧАТАД ЗАХИАЛГА ҮҮСГЭХГҮЙ, ЦАГ БАРИХГҮЙ, ТӨЛБӨР АВАХГҮЙ: эндээс book(), showTimes / showName / showSummary, payCheck руу ХЭЗЭЭ Ч
  // орохгүй. Үйлчилгээ → сул өдрүүд (хатуу шалгалт) → өдөр бүр сайтын холбоос (үйлчилгээ + өдөр л — booking-link.js bookingDayUrl).
  // Зөвхөн энэ горимын төлөвтэй (flow.js isSiteState) ажиллана. Чатын захиалгын төлөв — ялангуяа төлбөр хүлээж буй — энд ХӨНДӨГДӨХГҮЙ:
  // «Унтраалттай» үеийнх шиг ердийн AI замд үлдэнэ (нууцлал — pipeline privateMasks, хугацаа — bkExpireAt хэвээр). Алхмын мессежийн
  // илгээх төрөл 'site' (outbound.js: siteHandoffLive + бусад бүх хаалт); ажилтанд шилжүүлэх мессеж 'handoff' хэвээр.

  const siteState = (thread, t) => (F.isActive(thread?.booking, t) && F.isSiteState(thread.booking) ? thread.booking : null);
  /** Идэвхтэй төлбөрийн төлөв (hold + 24 цаг) — энэ горим түүнийг ХЭЗЭЭ Ч дарж бичихгүй, хариулахгүй */
  const payHeld = (thread, t) => F.isActive(thread?.booking, t) && thread.booking.step === 'pay';
  const asSite = (r) => (r && r.type === 'reply' && !r.handoff ? { ...r, sendKind: /** @type {const} */ ('site') } : r);
  /**
   * Энэ горимын урсгал дуусна. Арилгах нь ЗӨВХӨН энэ горимын төлөв (эсвэл хуучирсан төлөв): чатын захиалгын идэвхтэй төлөв (горим
   * солигдохоос өмнө эхэлсэн) байвал flow.js cancelFields-ийн дүрмээр — төлбөр хүлээж буй бол ХӨНДӨХГҮЙ, нэр / утасны алхам бол
   * нууцлалын цонх (bkMaskUntil) үргэлжилнэ
   */
  const siteEnd = (old, m, extra = {}) => {
    const r = end(m, extra);
    return old && typeof old === 'object' && !F.isSiteState(old) ? { ...r, always: F.cancelFields(old, now()) } : r;
  };
  /** Сул өдрийг найдвартай шалгаж чадсангүй (UB алдаа, дутуу / буруу хариу, мэргэжилтэнгүй) → хариуцсан ажилтанд; сул өдөр таахгүй */
  const siteFail = (old = null) => siteEnd(old, F.renderSiteFail(ctx().clinicPhone), { handoff: true });
  /** Чатын захиалгын нэр / утасны алхмыг энэ горимын урсгал орлоход нууцлалын цонх үргэлжилнэ (flow.js cancelFields-ийн дүрмээр) */
  const carryMask = (r, old) => {
    const until = old && !F.isSiteState(old) ? F.cancelFields(old, now()).bkMaskUntil : null;
    return until && r?.type === 'reply' ? { ...r, always: { ...r.always, bkMaskUntil: until } } : r;
  };

  /** Мэргэжилтэн бүрийн сул цагийг ХАТУУ шалгалтаар (ub-client strict) — бүгд амжилттай, зөв хэлбэртэй үед л; аль нэг нь унасан,
   *  хугацаа хэтэрсэн, буруу бол алдаа (дуудагч ажилтанд шилжүүлнэ): хэсэгчилсэн мэдээллээр сул өдөр ХАРУУЛАХГҮЙ */
  async function siteMerged(serviceId, targets, from, to) {
    const res = await Promise.allSettled(targets.map((d) => ub.availability({ serviceId, doctorId: d.id, from, to, strict: true })));
    const failed = res.find((r) => r.status === 'rejected');
    if (failed) throw failed.reason;
    return F.mergeAvailability(res.map((r, i) => ({ doctor: { id: targets[i].id, name: null }, days: /** @type {any} */ (r).value })));
  }
  async function showSiteDays(state, notice, old = null) {
    const sf = await staffFor(state.svc.id);
    // Холбоос мэргэжилтэн дамжуулахгүй — «аль ч мэргэжилтэн»-ий сул өдөр (сайт өөрөө сонгуулна); хэн ч үгүй бол таахгүй
    const targets = sf.required ? sf.staff : [{ id: null, name: null }];
    if (!targets.length) return siteFail(old);
    const today = F.ubToday(now());
    const last = F.addDays(today, sf.clinic.horizonDays);
    let win = state.win && state.win >= today ? state.win : today;
    let note = notice;
    if (win > last) {
      win = today;
      note ??= F.NOTICE.noMoreDays;
    }
    let days = [];
    let to = win;
    for (let i = 0; i < 2; i++) {
      to = F.addDays(win, 13) < last ? F.addDays(win, 13) : last;
      // Шинэлэг байдал (flow.js freshDays) — хариу ирсний ДАРААХ мөчөөр: эхэлсэн цагтай хариу (хуучирсан / цаг зөрсөн) → ажилтанд;
      // 5 минутын дотор эхлэх цаг өдрийг санал болгоход тооцогдохгүй. Мэдэгдэх / хамгийн хол хугацааг UB шийднэ
      const fresh = F.freshDays(await siteMerged(state.svc.id, targets, win, to), { now: now() });
      if (!fresh) {
        log('[messenger] «сул өдөр → сайт»: эхэлсэн цагтай хариу (хуучирсан / цаг зөрсөн) — ажилтанд');
        return siteFail(old);
      }
      days = fresh.filter((d) => d.slots.length);
      if (days.length || to >= last) break;
      win = F.addDays(to, 1);
    }
    const shown = days.slice(0, F.SITE_DAY_MAX).map((d) => d.date);
    const links = shown.map((day) => ({ day, url: bookingDayUrl(state.svc.id, day) }));
    if (links.some((l) => !l.url)) return siteFail(old);
    const s = {
      ...state, site: true, step: 'day', token: token(), staff: { ...ANY }, win, options: shown, page: 0, date: null, slot: null,
      next: F.addDays(days.length > shown.length ? shown[shown.length - 1] : to, 1),
    };
    return reply(s, F.withNotice(F.renderSiteDays(s, links, { hasMore: days.length > shown.length || to < last }), note));
  }
  function siteRerender(state, notice) {
    switch (state.step) {
      case 'cat': return showCategories(state, notice);
      case 'svc': return showServices(state, notice);
      case 'confirmSvc': return showConfirm(state, notice);
      case 'day': return showSiteDays(state, notice);
      default: return siteStartFresh(null, notice, null);
    }
  }
  /** Шинэ урсгал (prepayReady шалгахгүй — чатад төлбөр авахгүй; сайт өөрөө шалгана). AI ганц үйлчилгээ иш татсан бол баталгаажуулна */
  async function siteStartFresh(ubServiceId, notice, old) {
    const base = { ...F.newFlow(now(), token(16)), site: true };
    const svc = ubServiceId ? (await ub.services()).find((x) => x.id === ubServiceId) : null;
    const r = svc ? showConfirm({ ...base, cat: F.categoryOf(svc), svc: { id: svc.id, name: svc.name, dur: svc.duration } }) : await showCategories(base, notice);
    return carryMask(r, old);
  }
  async function siteError(e, old = null) {
    if (!(e instanceof UbError)) throw e;
    if (F.messageForError(e.code).alert) await alert(e.code);
    return siteFail(old);
  }
  async function siteStep({ thread, event }, note = {}) {
    const t = now();
    const pass = () => ({ type: /** @type {const} */ ('pass'), always: {} });
    if (payHeld(thread, t)) return pass();
    const state = siteState(thread, t);
    const code = event?.payload?.quick_reply || event?.payload?.postback || '';
    const text = String(event?.payload?.text ?? '').trim();
    let input = F.parseCode(code);
    if (input?.kind === 'pay') return pass();
    if (!input && text) input = F.parseTyped(text);
    if (!state) {
      if (input?.kind === 'verb' && input.verb === 'x') return siteEnd(thread?.booking ?? null, F.renderEnd('cancelled', ctx()));
      return siteStartFresh(null, input?.kind === 'start' || input?.kind === 'resume' ? undefined : F.NOTICE.expired, thread?.booking ?? null);
    }
    if (input?.kind === 'start' || input?.kind === 'resume') return siteRerender(state);
    if (input && 'token' in input && input.token !== state.token) return siteRerender(state, F.NOTICE.stale);
    if (input?.kind === 'verb' && input.verb === 'x') return end(F.renderEnd('cancelled', ctx()));
    if (!input) {
      // Латин / үсэггүй бичвэр — AI замд foreign_script-ээр урсгал тасарна: алхмыг дахин харуулна (бичвэрийг хэн ч уншаагүй)
      if (!text || F.isUnreadable(text)) {
        note.unread = true;
        return siteRerender(state, F.NOTICE.stale);
      }
      return pass();
    }
    const opt = input.kind === 'pick' ? state.options?.[input.n - 1] : undefined;
    const v = input.kind === 'verb' ? input.verb : '';
    const page = Number(state.page) || 0;
    switch (state.step) {
      case 'cat':
        if (typeof opt === 'string') return showServices({ ...state, cat: opt, page: 0 });
        if (v === 'm') return showCategories({ ...state, page: page + 1 });
        if (v === 'b') return showCategories({ ...state, page: Math.max(0, page - 1) });
        break;
      case 'svc':
        if (typeof opt === 'string') {
          const svc = (await ub.services()).find((x) => x.id === opt);
          if (!svc) return showServices(state, F.messageForError('SERVICE_UNAVAILABLE').text);
          return showSiteDays({ ...state, svc: { id: svc.id, name: svc.name, dur: svc.duration }, win: null, page: 0 });
        }
        if (v === 'm') return showServices({ ...state, page: page + 1 });
        if (v === 'b') return page > 0 ? showServices({ ...state, page: page - 1 }) : showCategories({ ...state, page: 0 });
        break;
      case 'confirmSvc':
        if (v === 'y') return showSiteDays({ ...state, win: null });
        if (v === 'o') return showCategories({ ...state, svc: null, page: 0 });
        break;
      case 'day':
        if (v === 'm') return showSiteDays({ ...state, win: state.next ?? null });
        if (v === 'b') return showServices({ ...state, page: 0 });
        break;
      default:
    }
    return siteRerender(state, F.NOTICE.stale);
  }

  return {
    /** Энэ ярианд чатаар цаг захиалж болох эсэх (түлхүүр тохируулсан + тохиргоо зөвшөөрсөн) */
    enabled: (settings, psidHash) => ub.configured() && bookingLive(settings, psidHash),

    /**
     * Мессежийг урсгал авах эсэх: захиалгын товч (`BK:`) дарсан, эсвэл урсгал идэвхтэй. Мөн: хугацаа нь дууссан урсгал
     * НЭРИЙН алхамд үлдсэн байхад нэр шиг бичвэр ирвэл (үйлчлүүлэгч 30 минутын дараа нэрээ бичсэн) — нэрийг нууцалж,
     * «хугацаа дууссан» гэж эхнээс нь эхлүүлнэ (эс бөгөөс нэр ердийн текст болж хадгалагдана).
     */
    engaged(thread, event, at = now()) {
      const code = event?.payload?.quick_reply || event?.payload?.postback || '';
      if (typeof code === 'string' && code.startsWith('BK:')) return true;
      if (F.isActive(thread?.booking, at)) return true;
      const text = String(event?.payload?.text ?? '').trim();
      // «цаг авъя» гэж бүтэн мессежээр бичсэн = «Цаг захиалах» товч (AI-гүй, тогтмол эхэлнэ)
      if (!code && F.parseTyped(text)?.kind === 'start') return true;
      return thread?.booking?.step === 'name' && !code && Boolean(F.parseName(text));
    },

    /**
     * @param {{ psidHash: string, thread: Record<string, any>, event: { id: string, payload: Record<string, any> },
     *   batch?: { texts: string[], codes: (string|null)[], events?: { id: string, text: string, code: string|null }[] }, livePhone?: string|null, deadline: number,
     *   preflight: () => Promise<{ ok: boolean, reason?: string }> }} input
     *   batch — энэ багцын БҮХ хариулаагүй хэрэглэгчийн мессеж (сүүлийнх = event); livePhone — ЗӨВХӨН event-ийн авч ирсэн утас
     */
    async handle(input) {
      const code = input.event?.payload?.quick_reply || input.event?.payload?.postback || '';
      const text = String(input.event?.payload?.text ?? '').trim();
      const pass = () => ({ type: /** @type {const} */ ('pass'), always: {} });
      if (input.deadline - clock() < FLOW_MIN_MS.step) return { type: /** @type {const} */ ('defer') };
      const texts = input.batch?.texts ?? [];
      const codes = input.batch?.codes ?? [];
      const state = F.isActive(input.thread?.booking, now()) ? input.thread.booking : null;
      // 2026-12-20: webhook хэт урт мессежийг таслав (guardrails.js TRUNCATED_MARK) — таслагдсан хэсгийг (эрсдэлийн үг байж болзошгүй)
      // хэн ч шалгаагүй: нэр, утас, захиалга гэж авахгүй, ажилтанд (төлбөрийн алхамд захиалга, hold хэвээр)
      if (state && [...texts, text].some(isTruncatedText)) return handoffKeepPay(state, texts.join('\n'), 'text_truncated');
      // Нэрийн алхамд эрсдэлийн язгууртай НЭР байж болзошгүй ганц үг («Нялхмаа», «Өсвөрбаяр») — эрсдэлийн шалгалтаас ӨМНӨ:
      // ажилтанд шилжүүлж урсгалыг таслахын оронд «нэр мөн үү?» гэж асууна (асуулт л — хариулт биш; «Ажилтантай ярих» товчтой).
      // Тэр үг хадгалалтад «[нэр]» болно (`maskEventIds` — pipeline). Багцад өөр мессеж хамт ирсэн бол хуучнаар.
      const batchEvents = input.batch?.events ?? [{ id: input.event?.id, text, code }];
      // 2026-12-20 (994304c-ийн шалгалт): нэрийн алхамд «X-тай» үгтэй бичвэр (товчтой ч — Meta дээр товчны текст нь ботын гарчиг,
      // энд нийлэг) нэр биш: «нэр мөн үү?» гэж асуухгүй, давталт гэж авахгүй — эрсдэлтэй бол доорх AI зам, үгүй бол ажилтанд
      const nameShape = input.thread?.booking?.step === 'name' && batchEvents.some((e) => hasStateWord(e?.text ?? ''));
      const cand = nameShape ? null : F.askName(state, batchEvents, now());
      if (cand) return { ...showNameAsk(state, cand), maskEventIds: [input.event.id] };
      // «“Нялхмаа” — таны нэр мөн үү?» асуултад асуусан үгээ ДАВТАЖ хариулсан ганц бичвэр («Тийм, Нялхмаа», «Нялхмаа мөн», «Нялхмаа
      // биш») — мөн эрсдэлийн шалгалтаас ӨМНӨ: давтсан үг эрсдэлийн язгууртай тул доорх шалгалт хариуг ажилтанд шилжүүлж, нэрийг
      // нууцлалгүй AI руу илгээдэг байв (4-р шалгалт). Үлдэгдэл нь тийм / үгүй, өөр дохиогүй үед л (flow.js parseAskEcho);
      // бичвэр хадгалалтад «[нэр]» болно. Тийм → асуусан үг нэр болно; үгүй → хариуцсан ажилтанд (товчтой ижил)
      if (state?.step === 'name' && state.ask && batchEvents.length === 1 && !code && !nameShape) {
        const ans = F.parseAskEcho(state.ask, text);
        if (ans) {
          let r;
          try {
            r = ans === 'y' ? await showSummary({ ...state, name: state.ask, ask: null }) : end(F.renderAskNo(), { handoff: true });
          } catch (e) {
            r = await onError(e, state);
          }
          return { ...r, maskEventIds: [input.event.id] };
        }
      }
      // Эрсдэлтэй сэдэв (гаж нөлөө, гомдол, «ажилтантай ярих»…) → ердийн AI зам шийднэ (ажилтанд шилжвэл урсгал цуцлагдана)
      if (detectRiskSignals(texts.join('\n')).length) return pass();
      // Нэрийн алхамд (идэвхтэй, эсвэл хугацаа нь дууссан — engaged-ийн 4-р нөхцөл) бичсэн ӨГҮҮЛБЭР («Нүүр хорсоод байна», «nuur
      // havdaad bn» — flow.js isSentenceLike; эзэмшигчийн шийдвэр 2026-12-12): нэр болгож авахгүй, дахин ч асуухгүй — хариуцсан
      // ажилтанд, урсгал дуусна. Эс бөгөөс тэр бичвэр нэр болох, эсвэл «[нэр]» болж нуугдаад (privateMasks) хэн ч уншдаггүй байв.
      // Хадгалалт хэвээр «[нэр]» — ажилтан эх бичвэрийг Page Inbox-оос уншина. Багцын товч биш БҮХ бичвэр (хоёр мессежтэй багц AI
      // замд нууцлагдсан хэлбэрээрээ очдог тул энд). Эрсдэлийн шалгалтын ДАРАА: эрсдэлтэй бичвэр AI замаар сэдвийн (103-тай) текст авна
      // Текст: сэдвээр (хүнд шинж — латинаар ч — 103-тай яаралтай текст; бусад нь ерөнхий) — аудит 2026-12-12. `unread` — бичвэрийг
      // ажилтан хараахан уншаагүй: «төлчихлөө» бичвэрийн хаалтын мөч = мессеж + 8 с (pipeline causeAt — дараалал алдагдсан автомат
      // хариу шалтгааныг шийдэхгүй; өмнө нь нэрийг дахин асуухад ч ийм байв), боловсруулсан «одоо» биш (утас, төлбөрийн
      // алхмын шилжүүлэлттэй ижил)
      // 2026-12-20 (нийлэг шалгалт): «Би халуунтай» нэр «халуунтай» болж урсгал үргэлжилдэг байв — «X-тай» байдлын мэдэгдлийн хэлбэр
      // (intents.js isStateStatement; шинж таамаглахгүй) ч мөн өгүүлбэр. «-тай»-гаар төгссөн нэр («Жаргалтай») ч ажилтанд — эзэмшигч хянана
      if (input.thread?.booking?.step === 'name' && (nameShape || batchEvents.some((e) => !e?.code && F.isSentenceLike(e?.text)))) return end(F.renderHandoff(texts.join('\n'), ctx().clinicPhone), { handoff: true, unread: true, why: 'name_not_taken' });
      // 2026-12-20 (994304c-ийн шалгалт): товч / кодтой мессежийн текст «X-тай» хэлбэртэй (хуучин товч + «[утас] халуунтай») — урсгал
      // товчийг дахин харуулж, бичвэрийг хэн ч уншдаггүй байв (AI-д ч очдоггүй). Meta дээр товчны текст нь ботын гарчиг тул нийлэг;
      // fail-closed: ажилтанд, төлбөрийн алхамд захиалга, hold, «Төлбөр шалгах» хэвээр (латин бичвэрийн шилжүүлэлттэй ижил)
      if (state && batchEvents.some((e) => e?.code && isStateStatement(e?.text ?? ''))) return handoffKeepPay(state, texts.join('\n'));
      // Багцад товч биш өөр мессеж хамт ирсэн (асуулт + товч) — асуултыг алгасахгүй: AI хариулна
      if (codes.length > 1 && codes.slice(0, -1).some((c) => !String(c ?? '').startsWith('BK:'))) return pass();
      // Текстгүй, товчгүй мессеж (зураг г.м. багцын сүүлд ирсэн) — урсгалын оролт биш
      if (!code && !text) return pass();
      const note = { unread: false };
      let r;
      try {
        r = await step(input, note);
      } catch (e) {
        r = await onError(e, state);
      }
      // Урсгал энэ бичвэрийг уншилгүй залгисан (step-ийн `note`) — үсэгтэй, ГАРААР бичсэн бичвэр л (дан тоо, тэмдэгт агуулга биш;
      // товч дарсан мессежийн текст нь товчны гарчиг — танигдаагүй хуучин код байсан ч бичвэр биш); AI замд шилжсэн ('pass') бол AI
      // уншина. Илгээх боломжгүйгээс хариугүй хаягдсан ('drop' — `book`-ийн preflight) мессеж ч мөн: түүнийг хэн ч уншаагүй хэвээр
      return note.unread && !code && (r?.type === 'reply' || r?.type === 'drop') && /\p{L}/u.test(text) ? { ...r, unread: true } : r;
    },

    /**
     * Идэвхтэй урсгалын дунд ЗӨВХӨН хавсралт (зураг, бичлэг, дуут мессеж, файл) ирсэн. Урсгалыг таслахгүй: «хараахан хэн ч
     * үзээгүй» сануулга + одоогийн алхам; төлбөр хүлээж буй алхамд — төлбөрийн төлөв (гүйлгээний баримт илгээсэн хүн хариу
     * авна; QPay-ээс асууна). Зургийг ХАРАХГҮЙ, агуулгад нь ХАРИУЛАХГҮЙ, ЗАХИАЛГА ҮҮСГЭХГҮЙ — тогтмол текст л.
     * Нэг урсгалд (төлбөрийн алхамд тусдаа) НЭГ удаа: дараагийн удаад null → дуудагч хуучнаар ажилтанд шилжүүлнэ. ЗУРГИЙН
     * ЦУВАА = сануулга авсан зургаас хойш MEDIA_BURST_MS дотор, ХООРОНД нь үйлчлүүлэгчээс өөр юу ч (бичвэр, товч, стикер)
     * ирээгүй дараалсан зургууд → 'quiet' (дахин хариулахгүй, шилжүүлэхгүй). Цувааны тэмдэг = `thread.bkMediaAt` (сануулга
     * авсан зургийн мөч, зөвхөн огноо): урсгал ҮРГЭЛЖИЛЖ буй хариутай НЭГ бичилтээр (зөвхөн илгээгдсэн үед) бичигдэнэ,
     * `openRun` (pipeline: багцын СҮҮЛИЙН мессеж зураг — сануулгын багцад зургийн дараа стикер ирсэн бол үгүй) үед л;
     * үйлчлүүлэгчийн өөр мессеж ирмэгц pipeline арилгана (тэр багцын хадгалалттай нэг бичилтээр), хуучирвал мөн.
     * Эхний зургийн хариу урсгалыг ДУУСГАСАН бол («төлөгдөж баталгаажлаа», хугацаа дууссан, цагийн систем унасан) тэмдэг
     * бичигдэхгүй: урсгалгүй ярианд дараагийн зураг энд ирэхгүй — ердийн зураг (загвар хариу + ажилтанд). 2026-12-20 (PR 80-ийн
     * шалгалтын F3, эзэмшигч): өмнө нь тэмдэг урсгалын төлөвт (`mediaAt`) байж, урсгал дууссаны дараа ч 60 с дуугүй байсан тул
     * алхам солигдсон / урсгал дууссаны дараах зургийг хэн ч уншдаггүй байв. Хуучин төлөвийн `mediaAt`-ийг уншихгүй (ажилтанд).
     * `preflight` (pipeline-ийн closure) — сануулгыг илгээж чадахгүй (зогсоолт, цонх, хуучирсан мессеж, ажилтан яг одоо
     * хариулж байна…) бол юу ч хийхгүй (UB Beauty-г ч дуудахгүй): null → дуудагч хуучнаар ажилтанд шилжүүлнэ. Хугацааны төсөв
     * хүрэлцэхгүй бол мөн null (хойшлуулахгүй: хүлээн авагчгүй нөхөлт юу ч илгээж чадахгүй — хуучин загвар хариу тэр дороо очно).
     * @param {{ psidHash: string, thread: Record<string, any>, event: { id: string, eventTime?: Date }, deadline: number,
     *   preflight: () => Promise<{ ok: boolean, reason?: string }>, openRun?: boolean }} input
     * @returns {Promise<null | { type: 'quiet' } | ReturnType<typeof out>>}
     */
    async media({ psidHash, thread, event, deadline, preflight, openRun = false }) {
      const t = now();
      const state = F.isActive(thread?.booking, t) ? thread.booking : null;
      // Урсгалгүй (хэзээ ч байгаагүй, эсвэл дууссан — эхний зургийн хариугаар ч): дуудагч хуучнаар ажилтанд шилжүүлнэ
      if (!state) return null;
      const at = event?.eventTime instanceof Date ? event.eventTime : t;
      const run = thread?.bkMediaAt instanceof Date && !Number.isNaN(thread.bkMediaAt.getTime()) ? thread.bkMediaAt : null;
      // Энэ урсгалд сануулга аль хэдийн очсон: нээлттэй цувааны зураг л дуугүй, бусад нь хоёр дахь удаа (ажилтанд)
      if (state.media) return run && Math.abs(at.getTime() - run.getTime()) <= F.MEDIA_BURST_MS ? { type: /** @type {const} */ ('quiet') } : null;
      if (deadline - clock() < FLOW_MIN_MS.step) return null;
      const pf = await preflight();
      if (!pf || pf.ok !== true) return null;
      const next = { ...state, media: 1 };
      /** Урсгал ҮРГЭЛЖИЛЖ буй хариунд, багцын сүүлийн мессеж зураг бол л цуваа нээнэ (тэмдэг төлөвтэй НЭГ бичилтээр, зөвхөн
       *  илгээгдсэн үед); урсгал дууссан, эсвэл зургийн дараа стикер ирсэн бол үгүй — дараагийн зураг хоёр дахь удаа (ажилтанд) */
      const mark = (r) => (openRun === true && r.onSent?.booking && !('booking' in (r.always ?? {})) ? { ...r, onSent: { ...r.onSent, bkMediaAt: at } } : r);
      try {
        if (state.step === 'pay') return mark(F.withNotice(await payCheck(psidHash, state, state.ref, true, { pending: next }), F.mediaPayNotice()));
        const notice = F.mediaNotice(ctx().clinicPhone);
        const r = await rerender(next, notice);
        // Алхмыг харуулах явцад мэдэгдэл өөрөөр солигдсон (үйлчилгээ одоогоор захиалга авахгүй → ангиллын жагсаалт) —
        // «хараахан хэн ч үзээгүй» сануулга ЗААВАЛ үлдэнэ
        return mark(r.text.startsWith(notice) ? r : F.withNotice(r, F.mediaNotice(ctx().clinicPhone, { go: false })));
      } catch (e) {
        // Цагийн систем унасан ч «хараахан хэн ч үзээгүй» сануулга заавал очно (алдааны мэдэгдлийн өмнө). Зургийн тэмдэг энэ
        // замд ч бичигдэнэ (төлөв хэвээр үлдсэн «түр алдаа»-нд ч) — дараагийн удаад сануулга давтагдахгүй, ажилтанд шилжинэ
        const r = await onError(e, next);
        const moved = 'booking' in (r.onSent ?? {}) || 'booking' in (r.always ?? {});
        return mark(F.withNotice(moved ? r : { ...r, onSent: persist(next) }, F.mediaNotice(ctx().clinicPhone, { go: false })));
      }
    },

    /**
     * Яриа АЖИЛТАНД шилжсэн үед (бот дуугүй) зөвхөн төлбөрийн төлөвийг хэлнэ — `payCheck`-ийн тогтмол текст: захиалга
     * үүсгэхгүй, AI дуудахгүй, өөр юунд ч хариулахгүй. null = хариулахгүй (ажилтных).
     *   (а) «Төлбөр шалгах» товч (`BK:pay:<ref>`) — ажилтан хариулсан байсан ч;
     *   (б) ажилтан хараахан хариулаагүй + төлбөр хүлээж буй төлөв идэвхтэй + багцад ГАНЦ мессеж, тэр нь зөвхөн төлбөрийн
     *       тухай богино бичвэр («төлчихлөө», «төлбөрөө шалгаад өгөөч» — flow.js isPayTalkOnly; энд AI-ийн хориг байхгүй тул
     *       нарийн; хажууд нь зураг, стикер, өөр бичвэр ирсэн бол үгүй). `textOff` (pipeline — thread.payTextOff, наалдамхай) бол
     *       (б) ХААЛТТАЙ: ярианд хэн ч уншаагүй зүйл байж болзошгүй — эрсдэлийн дохиотой мессеж, зураг / файл, ажилтных ярианд
     *       ирсэн төлбөрийн тухай биш бичвэр, пэйжийн мессеж (ажилтан / автомат), яаралтай зогсоолтын үеийн мессеж, эсвэл яриа
     *       «гэмгүй» шилжүүлэлтгүйгээр ажилтных болсон (pipeline.js handle / deliver, agent.js benignHandoff).
     * Багцын аль нэг бичвэрт эрсдэлийн дохио байвал аль нь ч үгүй (эмнэлгийн агуулгатай мессежийн хажууд бот ярихгүй).
     * Хугацааны төсөв хүрэлцэхгүй бол 'defer' (товчийг дараагийн webhook нөхнө; хүлээн авагчгүй нөхөлт хариулахгүй).
     * `preflight` (pipeline-ийн closure) — илгээж чадахгүй (зогсоолт, цонх, ажилтан яг одоо хариулж байна…) бол UB Beauty-г дуудахгүй.
     * @param {{ psidHash: string, thread: Record<string, any>, events: { id: string, text: string, code: string|null }[],
     *   staffEngaged: boolean, textOff?: boolean, deadline: number, preflight: () => Promise<{ ok: boolean, reason?: string }> }} input
     */
    async payStatus({ psidHash, thread, events, staffEngaged, textOff = false, deadline, preflight }) {
      const list = (Array.isArray(events) ? events : []).filter(Boolean);
      if (detectRiskSignals(list.map((e) => String(e.text ?? '')).join('\n')).length) return null;
      const t = now();
      const state = F.isActive(thread?.booking, t) && thread.booking.step === 'pay' ? thread.booking : null;
      const tapped = [...list].reverse().map((e) => F.parseCode(e.code)).find((c) => c?.kind === 'pay');
      let ref = tapped ? tapped.ref : null;
      // (б) — багцад ГАНЦ мессеж (текстгүй мессеж = зураг / стикер хажууд нь ирсэн бол үгүй)
      if (!ref && !staffEngaged && !textOff && state && list.length === 1 && !list[0].code && F.isPayTalkOnly(String(list[0].text ?? '').trim())) ref = state.ref;
      if (!ref) return null;
      if (deadline - clock() < FLOW_MIN_MS.step) return { type: /** @type {const} */ ('defer') };
      const pf = await preflight();
      if (!pf || pf.ok !== true) return null;
      return payCheck(psidHash, state, ref, true, { human: true });
    },

    /** Агентын hook: AI «цаг захиалах» гэж ангилсан — урсгалыг эхлүүлэх мессеж; болохгүй бол null (хуучнаар хариу + холбоос) */
    async start({ psidHash, thread, ubServiceId = null, deadline }) {
      try {
        if (deadline - clock() < FLOW_MIN_MS.afterAgent) return null;
        const t = now();
        const state = F.isActive(thread?.booking, t) ? thread.booking : null;
        if (state && F.holdLive(state, t)) return await payCheck(psidHash, state, state.ref, false);
        return await startFresh(ubServiceId);
      } catch (e) {
        if (e instanceof UbError && F.messageForError(e.code).alert) await alert(e.code);
        log(`[messenger] чатаар захиалга эхлүүлж чадсангүй: ${e instanceof UbError ? e.code : 'error'}`);
        return null;
      }
    },

    /** Агентын hook: урсгал идэвхтэй үед AI «цаг захиалах» гэж ангилсан — одоогийн алхмыг дахин харуулна */
    async resume({ psidHash, thread, deadline }) {
      try {
        if (deadline - clock() < FLOW_MIN_MS.afterAgent) return null;
        const t = now();
        const state = F.isActive(thread?.booking, t) ? thread.booking : null;
        if (!state) return null;
        if (state.step === 'pay') return await payCheck(psidHash, state, state.ref, false);
        return await rerender(state);
      } catch (e) {
        log(`[messenger] захиалгын алхмыг дахин харуулж чадсангүй: ${e instanceof UbError ? e.code : 'error'}`);
        return null;
      }
    },

    /* ----- «Сул өдөр → сайт» (chatBooking 'site_test'): чатын захиалгын дээрх замуудаас ТУСДАА ----- */

    /** Энэ ярианд «сул өдөр → сайт» ажиллах эсэх (түлхүүр тохируулсан + siteHandoffLive). bookingLive-тэй хэзээ ч зэрэг үнэн биш */
    siteEnabled: (settings, psidHash) => ub.configured() && siteHandoffLive(settings, psidHash),

    /**
     * Мессежийг энэ горимын урсгал авах эсэх: захиалгын товч (`BK:`, «Төлбөр шалгах»-аас бусад), энэ горимын идэвхтэй төлөв, эсвэл
     * «цаг авъя» гэж бичсэн. Идэвхтэй төлбөрийн төлөвтэй ярианд ХЭЗЭЭ Ч үгүй (тэр төлөв хөндөгдөхгүй — ердийн AI зам).
     */
    siteEngaged(thread, event, at = now()) {
      if (payHeld(thread, at)) return false;
      const code = event?.payload?.quick_reply || event?.payload?.postback || '';
      if (typeof code === 'string' && code.startsWith('BK:')) return !code.startsWith('BK:pay:');
      if (siteState(thread, at)) return true;
      return !code && F.parseTyped(String(event?.payload?.text ?? '').trim())?.kind === 'start';
    },

    /**
     * Нэг мессеж → үр дүн (handle-ийн хэлбэр: reply | pass | defer). Эрсдэлтэй сэдэв, асуулт + товч хамт → AI зам (pass).
     * @param {{ psidHash: string, thread: Record<string, any>, event: { id: string, payload: Record<string, any> },
     *   batch?: { texts: string[], codes: (string|null)[] }, deadline: number }} input
     */
    async siteHandle(input) {
      const code = input.event?.payload?.quick_reply || input.event?.payload?.postback || '';
      const text = String(input.event?.payload?.text ?? '').trim();
      const pass = () => ({ type: /** @type {const} */ ('pass'), always: {} });
      if (input.deadline - clock() < FLOW_MIN_MS.step) return { type: /** @type {const} */ ('defer') };
      if (payHeld(input.thread, now())) return pass();
      const texts = input.batch?.texts ?? [];
      const codes = input.batch?.codes ?? [];
      // Эрсдэлийн дохио (аль ч мессежид) → ердийн AI зам: тэр нь сэдвийн аюулгүй загвараар (яаралтай тусламж г.м.) ажилтанд шилжүүлнэ
      if (detectRiskSignals(texts.join('\n')).length) return pass();
      const isBk = (c) => String(c ?? '').startsWith('BK:');
      if (codes.length > 1) {
        // Олон мессежтэй багц, дарааллаас үл хамааран (pipeline — мессежийн мөчөөр эрэмбэлсэн):
        //   · товчноос гадна бичвэр / хавсралт байвал → урсгал АХИХГҮЙ, бүх мессежийг хариуцсан ажилтан уншина (аль нэгийг ч
        //     «хариулсан» гэж тэмдэглэхгүй — `unreadAll`). Сонголтыг хэрэгжүүлж өмнөх / дараах агуулгыг залгихгүй;
        //   · хоёр ӨӨР товч → аль нэгийг нь чимээгүй сонгохгүй (өдөр / холбоос ч үгүй): алхмыг дахин асууна;
        //   · ижил товч давтагдсан (хоёр дарсан) → нэг сонголт.
        if (codes.some((c) => !isBk(c))) return { ...siteEnd(input.thread?.booking ?? null, F.renderSiteHandoff(ctx().clinicPhone), { handoff: true }), unreadAll: true };
        if (new Set(codes).size > 1) {
          try {
            const state = siteState(input.thread, now());
            return asSite(state ? await siteRerender(state, F.NOTICE.siteConflict) : await siteStartFresh(null, F.NOTICE.siteConflict, input.thread?.booking ?? null));
          } catch (e) {
            return siteError(e, input.thread?.booking ?? null);
          }
        }
      }
      if (!code && !text) return pass();
      const note = { unread: false };
      let r;
      try {
        r = await siteStep(input, note);
      } catch (e) {
        r = await siteError(e, input.thread?.booking ?? null);
      }
      return asSite(note.unread && !code && r?.type === 'reply' && /\p{L}/u.test(text) ? { ...r, unread: true } : r);
    },

    /** Агентын hook (start-тай ижил): идэвхтэй төлбөрийн төлөвтэй бол null — тэр захиалгыг дарахгүй (AI-ийн хариу + сайтын холбоос) */
    async siteStart({ thread, ubServiceId = null, deadline }) {
      try {
        if (deadline - clock() < FLOW_MIN_MS.afterAgent) return null;
        if (payHeld(thread, now())) return null;
        return asSite(await siteStartFresh(ubServiceId, undefined, thread?.booking ?? null));
      } catch (e) {
        if (e instanceof UbError && F.messageForError(e.code).alert) await alert(e.code);
        log(`[messenger] «сул өдөр → сайт» эхлүүлж чадсангүй: ${e instanceof UbError ? e.code : 'error'}`);
        return null;
      }
    },

    /** Агентын hook (resume-тэй ижил): энэ горимын идэвхтэй төлөвийн алхмыг дахин харуулна; болохгүй бол null */
    async siteResume({ thread, deadline }) {
      try {
        if (deadline - clock() < FLOW_MIN_MS.afterAgent) return null;
        const state = siteState(thread, now());
        return state ? asSite(await siteRerender(state)) : null;
      } catch (e) {
        log(`[messenger] «сул өдөр → сайт»-ын алхмыг дахин харуулж чадсангүй: ${e instanceof UbError ? e.code : 'error'}`);
        return null;
      }
    },

    /**
     * Энэ горимын урсгалын дунд ЗӨВХӨН хавсралт — media()-тэй ИЖИЛ дүрэм (2026-12-20-ны F3 ч): нэг урсгалд нэг удаа сануулга +
     * алхам, дараагийн удаад null → дуудагч ажилтанд. Зургийн цуваа (сануулга авсан зургаас ≤ MEDIA_BURST_MS, хооронд нь
     * үйлчлүүлэгчээс өөр юу ч ирээгүй — `thread.bkMediaAt`, pipeline арилгана) = 'quiet'. Энэ горимын идэвхтэй төлөвгүй бол
     * (хэзээ ч байгаагүй, дууссан) null — ердийн зураг, ажилтанд. Цувааны тэмдэг урсгал ҮРГЭЛЖИЛЖ буй хариутай нэг бичилтээр,
     * `openRun` (багцын сүүлийн мессеж зураг) үед л. Зургийг харахгүй, захиалга үүсгэхгүй. Алхмыг харуулж чадахгүй бол ажилтанд.
     * @param {{ psidHash: string, thread: Record<string, any>, event: { id: string, eventTime?: Date }, deadline: number,
     *   preflight: () => Promise<{ ok: boolean, reason?: string }>, openRun?: boolean }} input
     */
    async siteMedia({ thread, event, deadline, preflight, openRun = false }) {
      const t = now();
      const state = siteState(thread, t);
      if (!state) return null;
      const at = event?.eventTime instanceof Date ? event.eventTime : t;
      const run = thread?.bkMediaAt instanceof Date && !Number.isNaN(thread.bkMediaAt.getTime()) ? thread.bkMediaAt : null;
      if (state.media) return run && Math.abs(at.getTime() - run.getTime()) <= F.MEDIA_BURST_MS ? { type: /** @type {const} */ ('quiet') } : null;
      if (deadline - clock() < FLOW_MIN_MS.step) return null;
      const pf = await preflight();
      if (!pf || pf.ok !== true) return null;
      const next = { ...state, media: 1 };
      const mark = (r) => (openRun === true && r.onSent?.booking && !('booking' in (r.always ?? {})) ? { ...r, onSent: { ...r.onSent, bkMediaAt: at } } : r);
      const notice = F.mediaNotice(ctx().clinicPhone);
      try {
        const r = await siteRerender(next, notice);
        return asSite(mark(r.text.startsWith(notice) ? r : F.withNotice(r, F.mediaNotice(ctx().clinicPhone, { go: false }))));
      } catch (e) {
        return mark(F.withNotice(await siteError(e), F.mediaNotice(ctx().clinicPhone, { go: false })));
      }
    },
  };
}
