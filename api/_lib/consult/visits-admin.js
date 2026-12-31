/**
 * Admin «Онлайн үзлэг» → «Захиалгууд», «Тохиргоо» (admin-api.js хамгаалалт, нэвтрэлтийг шалгасны ДАРАА дуудна; HTTP-гүй:
 * `{ status, body }` буцаана). Үйлдлүүд:
 *   · settings-get   — тохиргоо, хувилбар (`stamp`), UB Beauty дахь эмч нар (`mailedAt` = энэ хаяг руу нэвтрэх захидал илгээсэн цаг),
 *                      туршилтын холбоос, автомат шалгагчийн сүүлийн ажиллагаа, арилгаж чадаагүй үлдэгдлийн тоо (`stuck`).
 *   · settings-save  — `{ settings, stamp }`: уншсан хувилбар хэвээр бол л хадгална, үгүй бол `conflict`. «Нээлттэй» болгоход холболт, эмчийн
 *                      хаягийг ТЭР ДОР НЬ шалгана: дутуу бол юу ч хадгалахгүй, `not_open` + `missing` (settings.js openingGaps).
 *   · alerts         — `{ count, stopped }` (цэсний тоо): шийдэх зүйлтэй үзлэг, бүртгэлгүй орсон захиалга. `stopped` = нээлттэй атлаа сайт захиалга
 *                      авахаа түр зогсоосон шалтгаан (settings.js blockers): энэ нь өөрөө нэг шийдэх зүйл.
 *   · visits         — `{ when, before? }`: жагсаалт (и-мэйл, утасгүй), дээрх хоёр тоотой. ahead = ирэх · past = өнгөрсөн (`before`-оос өмнөх хэсэг;
 *                      `next`-ийг буцааж өгнө) · alert = шийдэх зүйлтэй нь, хэзээнийх нь ч хамаагүй, мөн бүртгэлгүй орсон захиалгууд (`unlinked`,
 *                      unlinked.js): нэр, утсыг нь UB Beauty-ээс тэр дор нь уншина. «Туршилт» горимд `ahead` нь хуучин журмаар захиалсан,
 *                      гараар бүртгэж болох үзлэгүүдийг мөн өгнө (`pilot`): шийдэх зүйл биш, тоонд орохгүй.
 *   · visit          — нэг үзлэг: и-мэйл, чагталсан бичвэр, хэнд ямар захидал очсон (`letters`: үйлчлүүлэгч, эмч, өмнөх эмч). УТАСНЫ ДУГААР манай
 *                      санд байхгүй тул UB Beauty-ээс ТЭР ДОР НЬ уншиж харуулна (уншигдахгүй бол хоосон).
 *   · visit-check    — UB Beauty, Google-ийг яг одоо шалгаж, хийх ажил байвал хийнэ (урилга явж болно).
 *   · visit-email    — `{ id, email }`: ресепшн и-мэйлийг засна → шинэ хаягт урилга; хуучинд нь юу ч очихгүй (runner.js fixEmail).
 *   · visit-resend   — `{ id, to }`: урилгыг дахин илгээнэ (runner.js resend) → `how`, `who`: юуг, хэнд. `to` = цонхонд нэрлэсэн хүмүүс
 *                      (дэлгэрэнгүйн `resendTo`-г буцаана): энэ хооронд өөр болсон бол юу ч илгээхгүй, шинэ дэлгэрэнгүй (`how: 'changed'`).
 *   · visit-ack      — `{ id, codes }` «Шийдсэн»: ажилтны харж байсан зүйлс (`codes`) тоо, жагсаалтаас хасагдана (runner.js acknowledge).
 *   · unlinked-adopt — `{ id, email, plain? }`: бүртгэлгүй орсон захиалгыг бүртгэнэ → урилга, асуумж явна (runner.js adopt). «Туршилт» горимд (аль ч
 *                      жагсаалтаас) ЗӨВХӨН урилга: асуумжийг эмч, хуульч хянаж дуустал жинхэнэ үйлчлүүлэгчид явуулахгүй.
 *   · unlinked-done  — `{ id, pilot? }`: бүртгэлгүйгээр шийдсэн, жагсаалтаас хасна («Туршилт»-ын үед хоёр жагсаалтаас хоёулангаас). `pilot` =
 *                      зөвхөн «Туршилт»-ын жагсаалтаас (хариу нь «Ирэх»).
 *   · visit-erase    — үйлчлүүлэгчийн мэдээллийг устгана (runner.js erase). `how` = дэлгэрэнгүйн `erase`: form = хариулт, зураг · all = үзлэгийн бүх
 *                      бичлэг. Энэ хооронд өөр болсон бол юу ч устгахгүй, шинэ дэлгэрэнгүй (`how: 'changed'`). `left` = бичлэг нь устсан ч
 *                      зургийн сан / Google-ээс хараахан арилгаж чадаагүй нь (шалгагч өөрөө дуусгана).
 *   · form-sample    — «Туршилтын асуумж»: захиалга, төлбөр, захидалгүй зохиомол үзлэг, асуумжийн холбоостойгоо. 24 цагийн дараа устна.
 * Хариулт, зураг ЭНД ГАРАХГҮЙ — зөвхөн ирсэн эсэх, тоо нь. Уншуулах нь doctor-api.js (хэн нээснийг бүртгэдэг).
 */
import { cleanEmail, CONSULT_SERVICE_ID, isConsultService } from '../../../assets/js/consult-rules.js';
import { uuid } from './crypto.js';
import { alertsOf, canRemove, flagsOf, inviteState, LETTERS, letterView, NOTES, noteView, owed, readConsult, resendPlan, schedule, URGENT } from './flow.js';
import { asked, holds, hushed } from './forms.js';
import { account, blockers, cleanSettings, doctorEmail, doctorName, MAX_MIN_NOTICE_H, NOTICE_LIMITS, openingGaps, readSettings, savedDoctor, sweepHealth } from './settings.js';
import { CONSULT_MINUTES } from './texts.js';
import { formUrl, testKey } from './tokens.js';
import { isBookingId } from './ub-consult.js';

export const VISIT_ACTIONS = Object.freeze([
  'settings-get', 'settings-save', 'alerts', 'visits', 'visit', 'visit-check', 'visit-email', 'visit-resend', 'visit-ack', 'visit-erase',
  'unlinked-adopt', 'unlinked-done', 'form-sample',
]);
export const AHEAD_LIMIT = 100;
export const PAST_LIMIT = 50;
export const ALERT_LIMIT = 50;
/** Бүртгэлгүй орсноос хэдийнх нь нэр, утсыг нэг дор уншиж харуулах вэ */
const UNLINKED_READS = 12;
/** Хариултыг нээсэн бүртгэлээс хэдэн мөрөөр эмч нээснийг хайх вэ */
const LOG_ROWS = 200;
/** Зэрэг байж болох туршилтын асуумж; эхлэх цаг нь ойр (эмчийн «Үзлэг хийсэн» хүртэлх бүх алхмыг үзэж болно) */
export const MAX_SAMPLES = 5;
const SAMPLE_START_MS = 15 * 60_000;
/** Үлдэгдлийг арилгах ажил ийм хугацаанаас удвал «Тохиргоо»-нд харуулна; тоолох дээд хязгаар */
const STUCK_MS = 60 * 60_000;
const STUCK_LIMIT = 20;
/** Туршилтын холбоос: `#`-ийн дараах хэсэг сервер, статистик руу явдаггүй. Хөтчид: assets/js/booking.js */
export const TEST_LINK = 'https://www.skinaid.mn/#onlain-uzleg=';

const STATUS = { not_found: 404, closed: 409, busy: 409, changed: 409, not_open: 409, too_many: 429, too_soon: 429, not_ready: 503 };
const ok = (body) => ({ status: 200, body: { ok: true, ...body } });
const no = (error, more = {}, status = STATUS[error] ?? 400) => ({ status, body: { ok: false, error, ...more } });

/**
 * @param {{ store: any, runner: any, unlinked: { list(): Promise<any[]>, drop(ids: string[]): Promise<void> },
 *   pilot: { list(): Promise<any[]>, drop(ids: string[]): Promise<void> },
 *   ub: { configured(): boolean, read(id: string): Promise<any>, doctors(serviceId: string): Promise<any> }, google: { status(): Promise<any> },
 *   tokenKey: string, cronReady: () => boolean, formsReady: () => boolean, now?: () => number }} deps
 */
export function createVisitsAdmin(deps) {
  const { store, runner, ub, unlinked, pilot, tokenKey } = deps;
  const now = deps.now ?? Date.now;
  const rules = async () => ({ ...(await store.settings()), forms: deps.formsReady() });

  /** Жагсаалтын мөр */
  function row(c, settings) {
    return {
      id: c.id, test: c.test, state: c.state, why: c.why, name: `${c.lastName} ${c.firstName}`.trim(), doctor: c.doctorName, startMs: c.startMs, endMs: c.endMs,
      invite: inviteState(c, settings, now()), flags: flagsOf(c, settings, now()), acked: c.ack,
      sample: c.sample, doneAt: c.doneAt, forms: settings.forms && !c.form.off, noForm: c.form.off, quiet: hushed(c.form),
      form: c.form.state === 'sent' ? { at: c.form.at, photos: c.form.photos, urgent: c.form.urgent, asked: asked(c.form), oldLink: c.form.via > 0 && c.form.via < c.form.ver } : null,
    };
  }
  const readLive = (id) => (ub.configured() ? ub.read(id) : { error: 'key' });
  /** Хариуцсан эмч хариултыг сүүлд нээсэн цаг (0 = нээгээгүй) */
  async function openedAt(c, doctor) {
    if (c.form.state !== 'sent' || !doctor) return 0;
    return (await store.accessLog(c.id, LOG_ROWS)).find((x) => account(x.who) === account(doctor))?.at ?? 0;
  }
  /** Дэлгэрэнгүй */
  async function detail(c, settings, more = {}) {
    const doctor = doctorEmail(settings, c.doctorId);
    const [b, opened] = await Promise.all([c.sample ? { found: false } : readLive(c.id), openedAt(c, doctor)]);
    return ok({
      visit: {
        ...row(c, settings), email: c.email, doctorEmail: doctor, phone: b.found ? b.phone : '',
        // Хаягийг нь бичсэн ч эмч хараахан нэвтэрч баталгаажуулаагүй; эмч хариултыг нээсэн цаг
        doctorWaits: !doctor && Boolean(savedDoctor(settings, c.doctorId).email), openedAt: opened,
        consent: c.consent, createdAt: c.createdAt, bookedAt: c.bookedAt, cancelledAt: c.cancelledAt, checkedAt: c.ub.at, pay: c.ub.pay, ubError: c.ub.err,
        meet: c.inv.meet, open: c.inv.access === 'open', error: c.inv.err || c.inv.accessErr, fixes: c.fixes, mails: c.mails, mailAt: c.mailAt, purgeAt: c.purgeAt,
        letters: Object.fromEntries(['customer', 'doctor', 'former'].map((who) => [who, letterView(c, settings, who, now())])),
        formerDoctor: doctorName(settings, c.letterFormer.doc),
        resendTo: resendPlan(c, settings, now()).who,
        notes: Object.fromEntries(Object.keys(NOTES).map((what) => [what, noteView(c, settings, what, now())])),
        wipedAt: c.form.wiped,
        erase: canRemove(c, now()) ? 'all' : holds(c.form) ? 'form' : '',
        formUrl: c.sample ? formUrl(tokenKey, c.id, c.form.ver) : '',
      },
      ...more,
    });
  }
  const found = (r) => (!r ? no('not_found') : r.error ? no(r.error) : null);

  async function settingsGet() {
    const [{ settings, mailed, stamp }, sweep, list, stuck] = await Promise.all([
      store.settingsDoc(), store.sweepInfo(), ub.configured() ? ub.doctors(CONSULT_SERVICE_ID) : { error: 'key' }, store.stuck(STUCK_MS, STUCK_LIMIT),
    ]);
    // UB Beauty-ийн жагсаалт + хаяг хадгалсан боловч жагсаалтад байхгүй болсон эмч (`gone`) — хаяг нь чимээгүй алга болохгүй
    const live = Array.isArray(list.doctors) ? list.doctors : [];
    const doctors = [
      ...live.map((d) => ({ ...d, ...savedDoctor(settings, d.id), gone: false })),
      ...settings.doctors.filter((d) => !live.some((x) => x.id === d.id)).map((d) => ({ ...d, gone: !list.error })),
    ].map((d) => ({ ...d, mailedAt: mailed.find((m) => m.id === d.id && m.to === account(d.email))?.at ?? 0 }));
    return ok({
      settings: { mode: settings.mode, minNoticeH: settings.minNoticeH, openMeet: settings.openMeet, alertEmail: settings.alertEmail, notices: settings.notices, updatedAt: settings.updatedAt, by: settings.by },
      stamp, doctors, doctorsError: list.error || '', testLink: tokenKey ? `${TEST_LINK}${testKey(tokenKey)}` : '',
      ready: { ub: ub.configured(), cron: deps.cronReady(), forms: deps.formsReady() },
      sweep: { at: Number.isSafeInteger(sweep.at) ? sweep.at : 0, failed: Number.isSafeInteger(sweep.failed) ? sweep.failed : 0 }, now: now(), stuck,
      limits: { minNoticeH: MAX_MIN_NOTICE_H, notice: NOTICE_LIMITS },
    });
  }

  /** Урилга, асуумж хүргэхэд хэрэгтэй гурав: Google, зургийн сан, шалгагч */
  async function health() {
    const [sweep, google] = await Promise.all([store.sweepInfo(), deps.google.status()]);
    return { forms: deps.formsReady(), google, ...sweepHealth(sweep, google, now()) };
  }
  /** Энэ тохиргоогоор бүх үйлчлүүлэгчид нээхэд юу дутуу вэ */
  async function gaps(settings) {
    const [ready, list] = await Promise.all([health(), ub.configured() ? ub.doctors(CONSULT_SERVICE_ID) : { error: 'key' }]);
    return openingGaps({
      ...ready, ub: ub.configured(), alertEmail: settings.alertEmail,
      doctors: Array.isArray(list.doctors) ? list.doctors.map((d) => ({ ...d, ...savedDoctor(settings, d.id) })) : null,
    }, now());
  }

  async function settingsSave(body, admin) {
    if (typeof body.stamp !== 'string') return no('bad_request');
    const cur = await store.settingsDoc();
    if (cur.stamp !== body.stamp) return no('conflict', {}, 409);
    const r = cleanSettings(body.settings, cur.settings, { nowMs: now(), by: admin.email });
    if (r.error) return no(r.error, { field: r.field });
    if (r.data.mode === 'on') {
      const next = readSettings(r.data, cur.seen);
      // Аль хэдийн нээлттэй бол бусдыг шалгахгүй: Google түр тасарсан үед ч бичвэр, хаягийг засах боломжтой байх ёстой
      const missing = cur.settings.mode !== 'on' ? await gaps(next) : next.alertEmail ? [] : ['alert'];
      if (missing.length) return no('not_open', { field: 'mode', missing });
    }
    try {
      await store.saveSettings(r.data, cur.stamp);
    } catch (e) {
      if (e && e.isPrecondition) return no('conflict', {}, 409);
      throw e;
    }
    return settingsGet();
  }

  /** Захиалга, UB Beauty, Google-гүй зохиомол үзлэг: асуумж, эмчийн хуудсыг жинхэнэ сайт дээр үзэхэд */
  async function sample() {
    if (!deps.formsReady()) return no('not_ready');
    const settings = await rules();
    if ((await store.ahead(AHEAD_LIMIT)).filter((r) => r.c.sample).length >= MAX_SAMPLES) return no('too_many');
    const t = now();
    const startMs = Math.ceil((t + SAMPLE_START_MS) / 300_000) * 300_000;
    const c = readConsult(uuid(), {
      sample: true, test: true, state: 'booked', lastName: 'Туршилт', firstName: 'Асуумж', startMs, endMs: startMs + CONSULT_MINUTES * 60_000, createdAt: t, bookedAt: t,
    });
    const { id, ...data } = { ...c, ...schedule(c, t) };
    await store.create(id, data);
    return detail(c, settings);
  }

  /** Шийдэх зүйлтэй үзлэгүүд. Сангийн тоо хуучирсан байж болно (эмч дөнгөж нэвтэрсэн г.м.): энд дахин тооцно */
  async function toSettle(settings) {
    const [rows, missing, ready] = await Promise.all([store.alerts(ALERT_LIMIT), unlinked.list(), settings.mode === 'on' ? health() : null]);
    const list = rows.map((r) => r.c).filter((c) => alertsOf(c, settings, now()).length);
    const stopped = ready ? blockers(ready, now()) : [];
    return { list, missing, more: rows.length === ALERT_LIMIT, sum: { count: list.length + missing.length + (stopped.length ? 1 : 0), stopped } };
  }
  /** Урилга эмчид нь очих уу (хаягаа баталгаажуулсан), хаяг нь «Тохиргоо»-нд бий юу. b = UB Beauty-ийн шинэ уншилт (байхгүй бол мэдэгдэхгүй: null) */
  const reach = (settings, b) => (b && b.found
    ? { toDoctor: Boolean(doctorEmail(settings, b.doctorId)), doctorSaved: Boolean(savedDoctor(settings, b.doctorId).email) } : { toDoctor: null, doctorSaved: false });
  async function alertList(settings) {
    const { list, missing, more, sum } = await toSettle(settings);
    const t = now();
    const ahead = list.filter((c) => c.endMs > t).sort((a, b) => a.startMs - b.startMs);
    const past = list.filter((c) => c.endMs <= t).sort((a, b) => b.startMs - a.startMs);
    // Нэр, утас санд хадгалагдахгүй. Энэ хооронд цуцлагдсан бол шийдэх зүйлгүй: шалгагчийг хүлээлгүй хасна — тоо нь жагсаалттайгаа таарна.
    // UB Beauty «алга» гэснийг хасахгүй (unlinked.js): ажилтан өөрөө «Шийдсэн» дарна
    const live = await Promise.all(missing.slice(0, UNLINKED_READS).map((x) => readLive(x.id)));
    const why = (x, i) => (live[i]?.found ? owed(live[i]) : x.why);
    const gone = missing.filter((x, i) => live[i]?.status === 'cancelled' && !why(x, i)).map((x) => x.id);
    if (gone.length) await unlinked.drop(gone);
    return ok({
      when: 'alert', visits: [...ahead, ...past].map((c) => row(c, settings)), more, next: 0, ...sum, count: sum.count - gone.length,
      // `plain` = одоо бүртгэвэл асуумж явахгүй (нээлттэй биш үед: adopt); тэр үед цонх нь урилга эмчид очих эсэхийг ч нэрлэнэ (`reach`)
      unlinked: missing.map((x, i) => ({
        id: x.id, startMs: x.startMs, endMs: x.endMs, doctor: x.doctor, name: live[i]?.name ?? '', phone: live[i]?.phone ?? '', over: x.endMs <= t, why: why(x, i),
        ...(settings.mode !== 'on' ? { plain: true, ...reach(settings, live[i]) } : {}),
      })).filter((x) => !gone.includes(x.id)),
    });
  }

  /**
   * «Туршилт»-ын үед: сайтаас ХУУЧИН журмаар захиалж төлсөн, цаг нь болоогүй үзлэгүүд (unlinked.js `pilot`). Шийдэх зүйл биш: ажилтан хүсвэл
   * и-мэйлийг нь асууж бүртгэнэ → урилга явна. Нэр, утас санд байхгүй — UB Beauty-ээс тэр дор нь; бүртгэх боломжгүй болсныг (runner.js adopt
   * татгалзах нь: цуцлагдсан, дууссан, устсан, өөр үйлчилгээ болсон, мөнгөний маргаантай) харуулахгүй — шалгагч удахгүй баримтаас хасна.
   * Зөвхөн UB Beauty-д БАТАЛГААЖСАН, ТӨЛСӨН нь: бүртгэмэгц урилга шууд явах нь л (цонхонд амласан нь биелнэ). `reach` = урилга эмчид нь очих уу.
   * UB Beauty уншигдаагүй мөр нэр, утасгүй, `toDoctor: null`-тэй гарна (клиент бүртгүүлэхгүй). UNLINKED_READS мөр гартал (эртнээс нь, дээд тал
   * нь 3 хэсэг) уншина: уншаагүй үлдсэн нь `pilotMore` тоогоор.
   */
  async function trial(settings) {
    if (settings.mode !== 'test') return {};
    const t = now();
    const all = (await pilot.list()).filter((x) => x.endMs > t);
    const fits = (b) => b.found && isConsultService(b.serviceId) && b.status === 'confirmed' && b.pay === 'paid' && !owed(b) && b.endMs > t;
    const shown = [];
    let read = 0;
    // Харуулах боломжгүй болсон мөр (төлбөр нь буцсан г.м.) дараагийнхаа байрыг эзлэхгүй: дутвал дараагийн хэсгийг уншина (дээд тал нь 3 хэсэг)
    while (read < all.length && shown.length < UNLINKED_READS && read < 3 * UNLINKED_READS) {
      const rows = all.slice(read, read + UNLINKED_READS);
      read += rows.length;
      const live = await Promise.all(rows.map((x) => readLive(x.id)));
      shown.push(...rows.map((x, i) => ({ x, r: live[i] })).filter(({ r }) => r.error || fits(r)).map(({ x, r }) => {
        const b = r.error ? null : r;
        return { id: x.id, startMs: (b ?? x).startMs, endMs: (b ?? x).endMs, doctor: b ? b.doctorName : x.doctor, name: b ? b.name : '', phone: b ? b.phone : '', ...reach(settings, b) };
      }));
    }
    return { pilot: shown.sort((a, b) => a.startMs - b.startMs), ...(all.length > read ? { pilotMore: all.length - read } : {}) };
  }

  async function visits(body) {
    const settings = await rules();
    if (body.when === 'alert') return alertList(settings);
    const past = body.when === 'past';
    const before = past && Number.isSafeInteger(body.before) && body.before > 0 ? body.before : 0;
    const [rows, { sum, missing }, extra] = await Promise.all([past ? store.past(PAST_LIMIT, before || undefined) : store.ahead(AHEAD_LIMIT), toSettle(settings), past ? {} : trial(settings)]);
    const last = past && rows.length === PAST_LIMIT ? rows.at(-1).c.endMs : 0;
    // Нээлттэй үеэс «Шийдэх»-д үлдсэн бүртгэлгүй үзлэгийг энд давхар харуулахгүй: тэндээсээ бүртгэнэ
    const also = extra.pilot ? { ...extra, pilot: extra.pilot.filter((x) => !missing.some((m) => m.id === x.id)) } : {};
    return ok({ when: past ? 'past' : 'ahead', visits: rows.map((r) => row(r.c, settings)), more: !past && rows.length === AHEAD_LIMIT, next: last === before ? 0 : last, ...sum, ...also });
  }

  /**
   * Бүртгэлгүй орсон захиалга: зөвхөн жагсаалтад байгаа нь. «Туршилт» горимд «Туршилт»-ын жагсаалтаас ч болно. Модуль НЭЭЛТТЭЙ биш үед аль ч
   * жагсаалтаас бүртгэсэнд асуумж явахгүй (`plain`): асуумжийг эмч, хуульч хянаж дуусаагүй байхад жинхэнэ үйлчлүүлэгчээс эрүүл мэндийн мэдээлэл
   * авахгүй. Горимыг кэшээс биш, сангаас уншина (дөнгөж солигдсон байж болно). Ажилтны цонх юу амласныг (`body.plain`) хамт илгээдэг: тэр нь
   * одоогийнхоос зөрвөл юу ч бүртгэхгүй (`changed`) — хуучирсан хуудаснаас «Асуумж явахгүй» гэж уншаад асуумжтай бүртгэхгүй.
   */
  async function adopt(body, startedAt) {
    const email = cleanEmail(body.email);
    if (!email) return no('bad_email');
    const { mode } = await store.settings(true);
    const plain = mode !== 'on';
    if (typeof body.plain === 'boolean' && body.plain !== plain) return no('changed');
    const lists = mode === 'test' ? [unlinked, pilot] : [unlinked];
    const has = await Promise.all(lists.map(async (l) => (await l.list()).some((x) => x.id === body.id)));
    if (!has.includes(true)) return no('not_found');
    const r = await runner.adopt(body.id, email, { startedAt, plain });
    if (r.error && r.error !== 'exists') return no(r.error);
    await Promise.all(lists.filter((_, i) => has[i]).map((l) => l.drop([body.id])));
    const got = r.error ? await store.get(body.id) : r;                          // өөр ажилтан түрүүлсэн: түүний бүртгэл
    return got ? detail(got.c, r.settings ?? await rules(), r.error ? { already: true } : {}) : no('not_found');   // already = энэ дуудлага юу ч илгээгээгүй
  }

  return {
    /**
     * @param {Record<string, unknown>} body @param {{ email: string }} admin @param {number} startedAt
     * @returns {Promise<{ status: number, body: object }>}
     */
    async handle(body, admin, startedAt) {
      switch (body.action) {
        case 'settings-get':
          return settingsGet();
        case 'settings-save':
          return settingsSave(body, admin);
        case 'alerts':
          return ok((await toSettle(await rules())).sum);
        case 'visits':
          return visits(body);
        case 'form-sample':
          return sample();
        default:
      }
      if (!isBookingId(body.id)) return no('bad_request');
      if (body.action === 'visit') {
        const got = await store.get(body.id);
        return got ? detail(got.c, await rules()) : no('not_found');
      }
      if (body.action === 'unlinked-adopt') return adopt(body, startedAt);
      if (body.action === 'unlinked-done') {
        if (body.pilot === true) {
          await pilot.drop([body.id]);
          return visits({ when: 'ahead' });
        }
        const settings = await rules();
        // «Туршилт»-ын үед: тэр жагсаалтад нь ч байвал хамт хасна (эс бөгөөс «Ирэх»-д шар мөрөөр дахин гарна). Нээлттэй үед хөндөхгүй
        await Promise.all([unlinked.drop([body.id]), ...(settings.mode === 'test' ? [pilot.drop([body.id])] : [])]);
        return alertList(settings);
      }
      if (body.action === 'visit-erase') {
        if (body.how !== 'form' && body.how !== 'all') return no('bad_request');
        const done = await runner.erase(body.id, body.how);
        return found(done) ?? (done.c ? detail(done.c, done.settings, { how: done.how, left: done.left }) : ok({ how: done.how, left: done.left }));
      }
      let r;
      if (body.action === 'visit-check') r = await runner.advance(body.id, { startedAt, force: true });
      else if (body.action === 'visit-ack') {
        if (!Array.isArray(body.codes) || !body.codes.length || !body.codes.every((f) => URGENT.includes(f))) return no('bad_request');
        r = await runner.acknowledge(body.id, body.codes);
      }
      else if (body.action === 'visit-resend') {
        const { to } = body;
        if (to !== undefined && !(Array.isArray(to) && to.length && to.every((who) => typeof who === 'string' && Object.hasOwn(LETTERS, who)))) return no('bad_request');
        r = await runner.resend(body.id, { startedAt, to });
      }
      else {
        const email = cleanEmail(body.email);
        if (!email) return no('bad_email');
        r = await runner.fixEmail(body.id, email, { startedAt, admin: true });
      }
      return found(r) ?? detail(r.c, r.settings, r.how ? { how: r.how, who: r.who } : {});
    },
  };
}
