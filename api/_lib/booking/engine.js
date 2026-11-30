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
 */
import { cleanStaff, providersFor, roleWords } from '../../../assets/js/booking-staff.js';
import { bookingUrl } from '../booking-link.js';
import { CLINIC } from '../clinic-facts.js';
import { HUMAN_QUICK_REPLY } from '../social/disclosure.js';
import { detectRiskSignals } from '../social/intents.js';
import { bookingLive } from '../social/settings-logic.js';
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
  function showConfirm(state) {
    const s = { ...state, step: 'confirmSvc', token: token(), options: [] };
    return reply(s, F.renderConfirmService(s));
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
  async function showStaff(state) {
    const sf = await staffFor(state.svc.id);
    if (!sf.canPick) return showDays(state);
    const staff = sf.staff.slice(0, F.STAFF_MAX);
    const s = { ...state, step: 'staff', token: token(), options: ['any', ...staff.map((d) => d.id)], page: 0 };
    return reply(s, F.renderStaff(s, staff, roleWords(staff).lower));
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
    const s = { ...state, step: 'name', token: token(), options: [] };
    return reply(s, F.withNotice(F.renderName(s), notice));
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
      case 'confirmSvc': return showConfirm(state);
      case 'day': return showDays(state, notice);
      case 'staff': return showStaff(state);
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
   * `ref`-ийн захиалга (зөвхөн энэ ярианых) → төлөв. explicit = «Төлбөр шалгах» дарсан (QPay-ээс асууна, ≤ 6/мин);
   * үгүй бол зөвхөн UB-ийн бүртгэлийг уншина. Хуучин товч (өөр урсгал эхэлсэн байсан ч) зөв хариулна.
   */
  async function payCheck(psidHash, state, ref, explicit) {
    const c = ctx();
    const mine = Boolean(state && state.ref === ref);
    const rec = ref ? await store.readChatBooking(ref) : null;
    if (!rec || rec.threadId !== psidHash) return out('pay', F.renderEnd('unknown', c), { always: mine ? { ...CLEAR } : {} });
    const info = { serviceName: rec.serviceName, date: rec.date, label: rec.label };
    let view;
    try {
      view = explicit ? await ub.checkPayment(rec.bookingId) : await ub.getBooking(rec.bookingId);
    } catch (e) {
      if (!(e instanceof UbError)) throw e;
      if (e.code !== 'NOT_FOUND') return out('pay', { text: F.messageForError(e.code, { where: 'check', ...c }).text, quickReplies: [] });
      view = { status: 'cancelled', payment: { status: 'cancelled', amount: null, holdUntil: null, url: null } };
    }
    const r = F.renderPayStatus(info, view, { ref, clinicPhone: c.clinicPhone });
    const payStatus = view.payment?.status ?? null;
    if (rec.status !== view.status || rec.payStatus !== payStatus) await store.patchChatBooking(ref, { status: view.status, payStatus }, r.done ? r.outcome : '');
    return out('pay', r, { ...(r.handoff ? { handoff: true } : {}), always: r.done && mine ? { ...CLEAR } : {} });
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

  async function step({ psidHash, thread, event, livePhone, deadline, preflight }) {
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
      if (F.holdLive(state, t) || input?.kind !== 'start') return payCheck(psidHash, state, state.ref, false);
      return startFresh(null);
    }
    if (!input && text) input = F.parseTyped(text);
    if (!state) {
      // Хуучин цэсний «Болих» — шинэ урсгал эхлүүлэхгүй
      if (input?.kind === 'verb' && input.verb === 'x') return end(F.renderEnd('cancelled', ctx()));
      // Урсгалгүй үед: «Цаг захиалах» → эхэл; хуучин товч → хугацаа дууссаныг хэлээд эхнээс нь
      return startFresh(null, input?.kind === 'start' || input?.kind === 'resume' ? undefined : F.NOTICE.expired);
    }
    if (input?.kind === 'start' || input?.kind === 'resume') return rerender(state);
    // Хуучин цэсний товч (token таарахгүй) — утгыг нь одоогийн цэсэнд тайлбарлахгүй
    if (input && 'token' in input && input.token !== state.token) return rerender(state, F.NOTICE.stale);
    if (input?.kind === 'verb' && input.verb === 'x') return end(F.renderEnd('cancelled', ctx()));

    // Бичсэн оролт: нэр, утас, өдөр/цагийн нэр
    if (!input && text) {
      if (state.step === 'name') {
        const name = F.parseName(text);
        if (name) return showSummary({ ...state, name });
        // Нэрийн алхамд бичсэн бусад бичвэр нэр агуулж болзошгүй («миний овог …») — AI руу ЯВУУЛАХГҮЙ, хадгалалтад «[нэр]»
        // (handle нууцална): дахин асууна. Асуулттай бол «Ажилтантай ярих».
        return showName(state, F.NOTICE.nameRetry);
      }
      if (state.step === 'phone') {
        const phone = normalizeMnMobile(livePhone);
        if (phone) return book({ psidHash, thread, state, phone, eventId: event.id, deadline, preflight });
        // Утас шиг бичвэр ирсэн ч дугаар нь санах ойд алга (гадаад / хоёр дугаар / хожимдсон боловсруулалт) — дахин асууна
        if (/\[утас\]|\d{5,}/.test(text)) return showSummary(state, F.NOTICE.phoneRetry);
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
      if (!text || F.isUnreadable(text)) return rerender(state, state.step === 'name' ? F.NOTICE.nameRetry : F.NOTICE.stale);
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
        if (v === 'b') return showTimes({ ...state, page: 0 });
        return showName(state, F.NOTICE.nameRetry);
      case 'phone':
        if (v === 't') return showDays({ ...state, date: null, slot: null });
        if (v === 'b') return showName(state);
        break;
      default:
    }
    return rerender(state, F.NOTICE.stale);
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
      // НЭРИЙН АЛХАМД бичсэн мессеж бүр (энэ багцын бүгд — «Бат», «Болд» гэж хоёр хуваасан, «миний нэр …» гэх мэт) —
      // ҮР ДҮНГЭЭС ҮЛ ХАМААРАН хадгалалтад «[нэр]» болно: UB унасан, хугацаа дууссан урсгал, хойшлуулалт, AI зам ч ялгаагүй
      // (эс бөгөөс нэр мессеж, event, ноорогт үлдэж Claude руу очно — аудит 2026-11-29). Эрсдэлийн дохиотой бичвэр («нүүр
      // хавдаад байна», «ажилтантай ярих») нэр биш — ажилтан уншихын тулд нууцлахгүй.
      const atName = input.thread?.booking?.step === 'name';
      const batchEvents = input.batch?.events ?? [{ id: input.event?.id, text, code }];
      const maskIds = atName ? batchEvents.filter((e) => e && e.id && !e.code && String(e.text ?? '').trim() && !detectRiskSignals(String(e.text)).length).map((e) => e.id) : [];
      const mark = (r) => (maskIds.length ? { ...r, maskEventIds: maskIds } : r);
      const pass = () => mark({ type: /** @type {const} */ ('pass'), always: {} });
      if (input.deadline - clock() < FLOW_MIN_MS.step) return mark({ type: /** @type {const} */ ('defer') });
      const texts = input.batch?.texts ?? [];
      const codes = input.batch?.codes ?? [];
      // Эрсдэлтэй сэдэв (гаж нөлөө, гомдол, «ажилтантай ярих»…) → ердийн AI зам шийднэ (ажилтанд шилжвэл урсгал цуцлагдана)
      if (detectRiskSignals(texts.join('\n')).length) return pass();
      // Багцад товч биш өөр мессеж хамт ирсэн (асуулт + товч) — асуултыг алгасахгүй: AI хариулна
      if (codes.length > 1 && codes.slice(0, -1).some((c) => !String(c ?? '').startsWith('BK:'))) return pass();
      // Текстгүй, товчгүй мессеж (зураг г.м. багцын сүүлд ирсэн) — урсгалын оролт биш
      if (!code && !text) return pass();
      const state = F.isActive(input.thread?.booking, now()) ? input.thread.booking : null;
      try {
        return mark(await step(input));
      } catch (e) {
        return mark(await onError(e, state));
      }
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
  };
}
