/* ==========================================================================
   SKIN AID admin — Онлайн үзлэг → «Захиалгууд»: ирэх, өнгөрсөн, шийдэх зүйлтэй үзлэг; урилга ба асуумжийн байдал, дэлгэрэнгүй.
   Уншилт, үйлдэл бүр серверээр (consult-api.js) — Firestore-д хөтчөөс хүрэхгүй. Утасны дугаарыг сервер UB Beauty-ээс тухайн
   мөчид уншиж өгдөг: ЗӨВХӨН дэлгэцэнд, хаана ч хадгалахгүй. Дэлгэцэнд гарах бүх утга = textContent (XSS хамгаалалт).
   Асуумжийн хариулт, зураг эмчийн хуудсанд л (DOCTOR_PAGE): хэн нээснийг бүртгэдэг.
   Цаг шилжүүлэх, цуцлах = UB Beauty OS; урилгыг сервер өөрөө тааруулна.
   «Шийдэх» жагсаалтад бүртгэлгүй орсон захиалга мөн гарна (`lost`): манай санд үзлэг нь байхгүй, зөвхөн UB Beauty-д бий.
   «Туршилт» горимд «Ирэх» жагсаалтын эхэнд хуучин журмаар захиалсан үзлэгүүд гарна (`lost` + `pilot`): шийдэх зүйл биш, хүсвэл
   и-мэйлийг нь бичиж бүртгээд урилга явуулна (асуумж явахгүй).
   Жагсаалт бүр шийдэх зүйлийн тоотой ирнэ → m-consult.js (`consult-sum`); үйлдлийн дараа дахин тоолуулна (`consult-recount`).
   ========================================================================== */
import { $, $$, session, setStatus } from './core.js?v=2c361933';
import { announce, dialog } from './ui.js?v=c5fa361e';
import { api, say } from './consult-api.js?v=ee2d04c4';
import { copyText, EMAIL_RE, meetLink, refocus, row, tabLink, when } from './consult-tools.js?v=fee8ad50';
import {
  ackResult, addresses, adoptDialog, adoptResult, dayMark, doctorMail, dropDialog, eraseErrMsg, eraseResult, ERR, errMsg, flagRows, formText, googleCodeMsg, letterLines, lostErrMsg, lostHint,
  noteLines, onHold, openedText, openFlags, payText, pilotBlind, pilotDoctor, resendResult, VISIT_WHY, visitActions, visitBadges, visitCheckResult, visitErrMsg, visitsMeta,
} from './consult-lib.js?v=982a09c5';
import { telHref } from './lib.js?v=ed36d419';
import { emailHint } from '../assets/js/consult-rules.js?v=6385fbb0';

const OS_BOOKINGS = 'https://os.ubbeauty.mn/clinic/bookings';
/** Эмчийн хуудас (online.js): `#`-ийн дараа үзлэгийн дугаар */
const DOCTOR_PAGE = '/admin/online#';
export const FORM_PREFIX = 'https://www.skinaid.mn/online-uzleg/asuumj#';
/** Устгах үйлдэл (серверийн `erase`): товч, цонхны бичвэр, дууссаны дараах өгүүлбэр */
const ERASE = {
  form: {
    button: 'Хариулт, зургийг устгах', title: 'Асуумжийн хариулт, зургийг устгах уу?', done: 'Асуумжийн хариулт, зургийг устгалаа.',
    body: ['Хариулт, зураг бүрмөсөн устаж, эмч цаашид харах боломжгүй болно. Буцааж болохгүй.', 'Захиалга, урилга, Google Meet холбоос хэвээр үлдэнэ.'],
  },
  all: {
    button: 'Мэдээллийг устгах', title: 'Энэ үзлэгийн бүх мэдээллийг устгах уу?', done: 'Үзлэгийн мэдээллийг устгалаа.',
    body: ['Нэр, и-мэйл, асуумжийн хариулт, зураг, календарийн тэмдэглэл бүрмөсөн устана. Буцааж болохгүй.', 'UB Beauty дахь захиалга, төлбөр, мөн аль хэдийн илгээсэн захидлууд үлдэнэ.', 'Үйлчлүүлэгч мэдээллээ устгуулахыг хүссэн бол захидлыг нь sales.skinaid хаягийн «Илгээсэн» хавтас, эмчийн шуудангаас гараар устгана уу.'],
  },
  sample: { button: 'Устгах', title: 'Туршилтын асуумжийг устгах уу?', done: 'Туршилтын асуумжийг устгалаа.', body: 'Бичсэн хариулт, оруулсан зураг бүрмөсөн устана. Буцааж болохгүй.' },
};
const eraseOf = (v) => (v.erase === 'all' && v.sample ? ERASE.sample : v.erase === 'all' || v.erase === 'form' ? ERASE[v.erase] : null);
/** Цэс рүү буцаж ороход жагсаалт үүнээс хуучин бол дахин уншина */
const STALE_MS = 60_000;

const el = { list: $('#csVisits'), meta: $('#csVisitsMeta'), tabs: $$('[data-cs-when]'), title: $('#csVisitsH'), more: $('#csVisitsMore') };

let rows = null;       // null = уншаагүй
let more = false;      // эхний хэсэг нь л ирсэн, үргэлжлэлийг нь авах боломжгүй
let extra = '';        // «Туршилт»-ын жагсаалтын харуулаагүй үлдэгдэл (өгүүлбэр)
let next = 0;          // өнгөрсөн жагсаалтын үргэлжлэл эхлэх цаг (0 = төгссөн)
let paged = false;     // үргэлжлэлийг нь ачаалсан
let stopped = false;   // сайт захиалга авахаа түр зогсоосон (шалтгаан нь хуудасны дээд мөрөнд: m-consult.js)
let tab = 'ahead';
let error = '';
let readAt = 0;
let opened = '';       // задалсан үзлэг (нэг л)
let detail = null;     // түүний дэлгэрэнгүй; null = уншиж байна / уншигдаагүй
let detailError = '';
let editing = false;
let draft = '';        // бичиж байгаа и-мэйл: жагсаалт дахин зурагдахад алга болохгүй
let note = ['', ''];   // дэлгэрэнгүйн төлөвийн мөр [текст, өнгө]
let busy = false;      // нэг удаад нэг үйлдэл
let loading = '';      // уншиж байна: 'list' = жагсаалт, 'more' = өнгөрсний дараагийн хэсэг
let again = false;     // үйлдлийн дундуур «Дахин ачаалах» дарсан, эсвэл үйлдэл нь явж байсан уншилтыг хаясан → дуусмагц уншина
let gen = 0;           // жагсаалтын хуучин хариуг хаяна
let openGen = 0;       // дэлгэрэнгүйн хуучин хариуг хаяна

/* ---------- Зурах ---------- */
const button = (cls, text, act, off = false) => { const b = row('button', `btn ${cls} btn--sm`, text); b.type = 'button'; b.dataset.act = act; b.disabled = off; return b; };
function fact(dl, name, ...value) {
  const items = value.filter((x) => x !== '' && x !== null && x !== undefined);
  if (!items.length) return;
  const box = row('div');
  const dd = row('dd');
  dd.append(...items);
  box.append(row('dt', '', name), dd);
  dl.append(box);
}
function phoneLink(phone) {
  if (!/^\d{6,15}$/.test(phone)) return row('span', 'cs-soft', 'UB Beauty-ээс уншиж чадсангүй');
  const a = row('a', '', phone);
  a.href = telHref(phone);
  return a;
}
/** И-мэйл бичих мөр: засах, эсвэл бүртгэлгүй үзлэгийг бүртгэх */
function mailForm(text, saveText) {
  const f = row('form', 'cs-edit');
  f.noValidate = true;
  const field = row('div', 'field');
  const label = row('label', '', text);
  label.htmlFor = 'cs-visit-email';
  const input = row('input');
  Object.assign(input, { id: 'cs-visit-email', type: 'email', inputMode: 'email', maxLength: 254, autocomplete: 'off', spellcheck: false, value: draft, disabled: busy });
  input.setAttribute('autocapitalize', 'none');
  input.setAttribute('aria-describedby', 'csVisitNote');
  input.addEventListener('input', () => { draft = input.value; input.removeAttribute('aria-invalid'); });
  field.append(label, input);
  const save = button('btn--primary', saveText, 'email-save', busy);
  save.type = 'submit';
  f.append(field, save);
  if (editing) f.append(button('btn--ghost', 'Болих', 'email-cancel', busy));
  return f;
}
/** Дэлгэрэнгүйн товчнууд, үйлдлийн үр дүнгийн мөр */
function actions(...buttons) {
  const box = row('div', 'actions');
  const status = row('span', 'status');
  status.id = 'csVisitNote';
  status.setAttribute('role', 'status');
  setStatus(status, note[0], note[1]);
  box.append(...buttons, status);
  return box;
}
/**
 * Бүртгэлгүй орсон захиалга: и-мэйлийг нь утсаар асууж бүртгэнэ, эсвэл утсаар шийдээд жагсаалтаас хасна (цаг нь өнгөрсөн, чөлөөлөгдсөний дараа төлсөн).
 * «Туршилт»-ын мөр (`pilot`) мөн адил, зөвхөн үүрэг биш: урилга эмчид нь очих эсэхийг урьдчилж хэлнэ
 */
function lostEl(v, box) {
  const dl = row('dl', 'bk__facts');
  fact(dl, 'Утас', phoneLink(v.phone));
  // Бүртгэж болох мөрд л (цаг нь өнгөрсөн, мөнгөний маргаантайд урилга явахгүй). Урилга эмчид ОЧИХГҮЙ бол бүдэг биш, тод
  if (v.plain && !v.over && !v.why && (v.pilot || pilotDoctor(v))) fact(dl, 'Эмч', v.doctor || '—', pilotDoctor(v) ? row(v.toDoctor ? 'small' : 'strong', v.toDoctor ? 'cs-soft' : '', ` · ${pilotDoctor(v)}`) : '');
  box.append(dl);
  if (!v.why) box.append(row('p', 'hint', lostHint(v)));
  if (pilotBlind(v)) return box;                                               // хэн болох нь мэдэгдэхгүй: бүртгүүлэхгүй, хасуулахгүй
  if (!v.over && !v.why) box.append(mailForm('Үйлчлүүлэгчийн и-мэйл хаяг', 'Бүртгэх'));
  box.append(actions(button('btn--outline', v.pilot ? 'Жагсаалтаас хасах' : 'Шийдсэн, жагсаалтаас хасах', 'lost-done', busy)));
  return box;
}
function detailEl(v) {
  const box = row('div', 'cs-visit__detail');
  box.id = 'csVisitDetail';
  if (!detail) {
    box.append(row('p', 'hint', detailError || 'Ачаалж байна…'));
    if (detailError) box.append(button('btn--outline', 'Дахин оролдох', 'open-again'));
    return box;
  }
  if (detail.lost) return lostEl(detail, box);
  const d = detail;
  const can = visitActions(d, Date.now());
  const dl = row('dl', 'bk__facts');
  if (!d.sample) {
    fact(dl, 'Утас', phoneLink(d.phone));
    fact(dl, 'И-мэйл', d.email || '—');
    fact(dl, 'Эмч', d.doctor || '—', row('small', 'cs-soft', ` · ${doctorMail(d)}`));
    fact(dl, 'Төлбөр', payText(d.pay), d.state === 'cancelled' || d.state === 'lapsed' ? row('small', 'cs-soft', ` · ${VISIT_WHY[d.why] || ''}`) : '');
  }
  const paper = tabLink(d.formUrl, FORM_PREFIX, 'Асуумж нээх');
  if (paper) {
    const line = row('span', 'cs-meet');
    line.append(paper, button('btn--outline', 'Холбоос хуулах', 'copy-form'));
    fact(dl, 'Үйлчлүүлэгчийн хуудас', line);
  }
  const answers = formText(d, Date.now(), when);
  if (answers) {
    const line = row('span', 'cs-meet');
    line.append(row('span', '', answers));
    if (d.form) line.append(tabLink(DOCTOR_PAGE + d.id, DOCTOR_PAGE, 'Хариулт, зураг харах'));
    fact(dl, 'Асуумж', line);
  }
  fact(dl, 'Эмч уншсан эсэх', openedText(d, when));
  const link = meetLink(d.meet);
  if (link) {
    const line = row('span', 'cs-meet');
    line.append(link, button('btn--outline', 'Холбоос хуулах', 'copy-meet'));
    if (d.open) line.append(row('small', 'cs-soft', 'холбоостой хүн шууд орно'));
    fact(dl, 'Google Meet', line);
  }
  const lines = (texts) => { const box = row('span', 'cs-lines'); box.append(...texts.map((text) => row('span', '', text))); return box; };
  const letters = letterLines(d, when);
  fact(dl, 'Урилга', letters.length ? lines(letters) : d.state === 'booked' && !d.sample ? 'Хараахан яваагүй' : '');
  const why = d.error ? googleCodeMsg(d.error) : '';
  if (why) fact(dl, 'Шалтгаан', why);
  if (d.mails) fact(dl, 'Дахин илгээсэн', `${d.mails} удаа, сүүлд ${when(d.mailAt)}`);
  const notes = noteLines(d.notes, when);
  if (notes.length) fact(dl, 'Сануулга, мэдэгдэл', lines(notes));
  fact(dl, d.sample ? 'Үүсгэсэн' : 'Захиалсан', when(d.createdAt));
  if (!d.sample) fact(dl, 'Баталгаажсан', when(d.bookedAt));
  fact(dl, 'Үзлэг хийсэн', when(d.doneAt));
  fact(dl, 'Цуцлагдсан', when(d.cancelledAt));
  fact(dl, 'Сүүлд шалгасан', when(d.checkedAt));
  fact(dl, 'Мэдээлэл устах', d.sample ? when(d.purgeAt) : when(d.purgeAt).slice(0, 10));
  box.append(dl);
  if (d.consent && d.consent.at) {
    const c = row('details', 'cs-consent');
    c.append(row('summary', '', `Чагталж зөвшөөрсөн нөхцөл (${when(d.consent.at)})`), row('p', '', d.consent.refund), row('p', '', d.consent.reschedule));
    box.append(c);
  }
  if (editing && can.email) box.append(mailForm('Шинэ и-мэйл хаяг', 'Хадгалах'));
  box.append(actions(...[
    can.ack && button('btn--outline', 'Шийдсэн гэж тэмдэглэх', 'ack', busy),
    can.check && button('btn--outline', 'Одоо шалгах', 'check', busy),
    can.email && !editing && button('btn--outline', 'И-мэйл засах', 'email', busy),
    can.resend && button('btn--outline', onHold(d) ? 'Урилга илгээх' : 'Урилга дахин илгээх', 'resend', busy),
    eraseOf(d) && button('btn--danger-ghost', eraseOf(d).button, 'erase', busy),
  ].filter(Boolean)));
  if (d.sample) return box;
  const tip = row('p', 'hint');
  tip.append('Цаг өөрчлөх, цуцлахыг ', tabLink(OS_BOOKINGS, OS_BOOKINGS, 'UB Beauty OS', ''),
    ' дээр хийнэ. Цагийг өөрчлөхдөө энэ захиалгыг ЗӨӨНӨ үү: цуцлаад шинээр захиалбал урилга, асуумж очихгүй. Шинэ цагийн урилга, эсвэл «цуцлагдлаа» гэсэн захидал үйлчлүүлэгч, эмчид 15–30 минутын дотор (өнгөрсөн үзлэгийнх 3 цагийн дотор) өөрөө очно; «Одоо шалгах» дарвал тэр дор нь.');
  box.append(tip);
  return box;
}
function visitEl(v) {
  const box = row('article', 'cs-visit');
  box.dataset.id = v.id;
  const flags = flagRows(v.flags, v.acked);
  if (flags.some((f) => f.urgent)) box.classList.add('is-urgent');
  const isOpen = v.id === opened;
  const sum = row('button', 'cs-visit__sum');
  sum.type = 'button';
  sum.dataset.act = 'open';
  sum.setAttribute('aria-expanded', String(isOpen));
  if (isOpen) sum.setAttribute('aria-controls', 'csVisitDetail');
  const time = row('span', 'cs-visit__when', when(v.startMs) || '—');
  const mark = dayMark(v.startMs, Date.now());
  if (mark) time.append(row('small', '', mark));
  const who = row('span', 'cs-visit__who');
  who.append(row('strong', '', v.name || 'Нэргүй'), row('small', '', v.sample ? 'Зохиомол үзлэг' : v.doctor || 'Эмч тодорхойгүй'));
  const badges = row('span', 'cs-visit__badges');
  for (const [text, kind] of visitBadges(v, Date.now())) { const b = row('span', 'badge', text); b.dataset.ub = kind; badges.append(b); }
  sum.append(time, who, badges);
  box.append(sum);
  if (flags.length) {
    const ul = row('ul', 'cs-flags');
    ul.append(...flags.map((f) => row('li', f.urgent ? 'is-urgent' : '', f.text)));
    box.append(ul);
  }
  if (isOpen) box.append(detailEl(v));
  return box;
}
function paint() {
  // Дахин зурахад фокус алга болохгүй: ижил үзлэгийн ижил товч руу буцна
  const a = document.activeElement;
  const mine = a && el.list.contains(a) ? { id: a.closest('[data-id]')?.dataset.id, act: a.dataset.act, input: a.id === 'cs-visit-email' } : null;
  for (const t of el.tabs) { const on = t.dataset.csWhen === tab; t.classList.toggle('is-active', on); t.setAttribute('aria-pressed', String(on)); }
  el.meta.textContent = error || (rows ? `${visitsMeta(rows, tab, more || next > 0, stopped)}${extra} Шинэчилсэн ${when(readAt).slice(11)}.` : session.user ? 'Ачаалж байна…' : '');
  el.meta.classList.toggle('is-err', Boolean(error));
  el.more.hidden = !next;
  el.more.disabled = busy || Boolean(loading);
  el.list.replaceChildren(...(rows || []).map(visitEl));
  if (!mine) return;
  const box = $$('[data-id]', el.list).find((x) => x.dataset.id === mine.id);
  const back = box && ((mine.input && $('#cs-visit-email', box)) || (mine.act && $(`[data-act="${mine.act}"]:not([disabled])`, box)) || $('[data-act="open"]', box));
  (back || el.title).focus({ preventScroll: true });
}
/** Үйлдлийн хариунд ирсэн шинэ байдлыг мөр, дэлгэрэнгүйд тусгана */
function accept(v) {
  if (!v || typeof v !== 'object' || v.id !== opened) return;
  detail = v;
  rows = (rows || []).map((r) => (r.id === v.id ? v : r));
}
function close() { opened = ''; detail = null; editing = false; draft = ''; }
/** Жагсаалтын хариу → мөрүүд. Нээсэн үзлэг нь жагсаалтаас гарсан бол хаагдана */
function take(j) {
  rows = [
    // «Туршилт»-ын жагсаалт («Ирэх»-д): бүртгэвэл зөвхөн урилга явна
    ...(Array.isArray(j.pilot) ? j.pilot : []).map((x) => ({ ...x, lost: true, pilot: true, plain: true, flags: ['pilot'] })),
    ...(Array.isArray(j.unlinked) ? j.unlinked : []).map((x) => ({ ...x, lost: true, flags: [x.why || 'unlinked'] })),
    ...(Array.isArray(j.visits) ? j.visits : []),
  ];
  more = j.more === true;
  next = Number(j.next) || 0;
  extra = Number(j.pilotMore) > 0 ? ` Урилга яваагүй өөр ${Number(j.pilotMore)} үзлэг бий: дээрхийг бүртгэж эсвэл хасмагц гарна.` : '';
  paged = false;
  told(j);
  const still = rows.find((r) => r.id === opened);
  if (!still || (detail && detail.lost && !still.lost)) close(); else if (still.lost) detail = still;
}
/** Уншсан цаг, шийдэх зүйлийн тоо (цэс, «Шийдэх» таб: m-consult.js) */
function told(j) {
  error = '';
  readAt = Date.now();
  stopped = Array.isArray(j.stopped) && j.stopped.length > 0;
  window.dispatchEvent(new CustomEvent('consult-sum', { detail: j }));
}

/* ---------- Унших ---------- */
/** Жагсаалт + нээлттэй байгаа дэлгэрэнгүй (мөр нь «Баталгаажсан», дэлгэрэнгүй нь «Төлбөр хүлээж буй» гэж зөрөхгүй) */
export async function load() {
  if (!session.user) return;
  if (busy) { again = true; return; }
  const mine = ++gen;
  const id = opened && (detail ? !detail.lost : detailError) ? opened : '';   // өмнө нь уншигдаагүй дэлгэрэнгүйг ч дахин уншина
  loading = 'list';
  if (!rows) paint(); else el.more.disabled = true;
  try {
    const [j, d] = await Promise.all([api('visits', { when: tab }), id ? api('visit', { id }).catch((e) => ({ failed: errMsg(e) })) : null]);
    if (mine !== gen) return;
    take(j);
    if (d && d.failed) {
      // Мөр нь шинэ, дэлгэрэнгүй нь хуучин байвал зөрчилдөнө (жишээ нь «Цуцлагдсан» мөрийн доор Meet холбоос). Бичиж буй хаягийг хөндөхгүй
      if (id === opened && !unsaved()) { detail = null; editing = false; detailError = d.failed; }
    } else if (d) { detailError = ''; accept(d.visit); }
  } catch (e) {
    if (mine !== gen) return;
    error = `Захиалгуудыг уншиж чадсангүй. ${errMsg(e)}`;
  }
  loading = '';
  paint();
}
/** Өнгөрсөн жагсаалтын үргэлжлэл */
async function loadMore() {
  if (!session.user || busy || loading || !next) return;
  const mine = ++gen;
  loading = 'more';
  el.more.disabled = true;
  let first = null;     // шинээр нэмэгдсэн эхний үзлэг
  try {
    const j = await api('visits', { when: 'past', before: next });
    if (mine !== gen) return;
    const fresh = (Array.isArray(j.visits) ? j.visits : []).filter((v) => !rows.some((r) => r.id === v.id));   // зааг дээрх нь хоёуланд нь ирдэг
    rows = [...rows, ...fresh];
    next = Number(j.next) || 0;
    paged = true;
    told(j);
    first = fresh[0] || null;
  } catch (e) {
    if (mine !== gen) return;
    error = `Үргэлжлэлийг уншиж чадсангүй. ${errMsg(e)}`;
  }
  loading = '';
  paint();
  refocus(el.more.hidden && first ? $(`[data-id="${first.id}"] [data-act="open"]`, el.list) : el.more);
}
/** Хадгалаагүй бичсэн и-мэйл байна уу */
const unsaved = () => Boolean(detail) && (detail.lost ? draft.trim() !== '' : editing && draft.trim().toLowerCase() !== detail.email);
/**
 * Цэс рүү, хөтчийн таб руу буцаж ирэхэд: хуучирсан жагсаалтыг дахин уншина. Бичиж байгаа, цааш ачаалсан жагсаалтыг хөндөхгүй.
 * @returns {boolean} уншиж эхэлсэн эсэх
 */
export function refresh() {
  if (Date.now() - readAt <= STALE_MS || (rows && (paged || editing || unsaved()))) return false;
  load();
  return true;
}
/** Тохиргоо (горим) хадгалагдсан: мөрүүдийн амлалт (асуумж явах эсэх) хуучирсан байж болно → дахин уншина (бичиж буйг хөндөхгүй) */
export function recheck() {
  if (!rows) return false;
  readAt = 0;
  return refresh();
}
async function open(id) {
  const mine = ++openGen;
  close();
  opened = id;
  detailError = ''; note = ['', ''];
  detail = rows.find((r) => r.id === id && r.lost) || null;
  paint();
  if (detail) return;
  try {
    const j = await api('visit', { id });
    if (mine !== openGen) return;
    accept(j.visit);
  } catch (e) {
    if (mine !== openGen) return;
    detailError = errMsg(e);
  }
  paint();
}
export function teardown() {
  gen += 1; openGen += 1;
  rows = null; more = false; extra = ''; next = 0; paged = false; stopped = false; tab = 'ahead'; error = ''; readAt = 0; detailError = ''; note = ['', ''];
  busy = false; loading = ''; again = false;
  close();
  paint();
}

/* ---------- Үйлдлүүд ---------- */
/**
 * @param {string} startText @param {() => Promise<[string, string]>} fn хийгээд [өгүүлбэр, өнгө] буцаана
 * @param {string} back дууссаны дараа фокус буцах товч (data-act)
 */
async function run(startText, fn, back) {
  if (busy || !session.user) return;
  // Дараагийн хэсгийг уншиж байсан бол эхнээс нь дахин уншихгүй: ачаалсан жагсаалт, нээсэн үзлэг хаагдана («Цааш ачаалах»-ыг дахин дарна)
  if (loading) { again = loading === 'list'; loading = ''; }
  gen += 1;                      // явж буй жагсаалтын уншилт энэ үйлдлийн үр дүнг дарахгүй
  const mine = openGen;
  busy = true;
  note = [startText, ''];
  paint();
  let done;
  try {
    done = await fn();
  } catch (e) {
    done = [visitErrMsg(e), 'err'];
  }
  if (mine !== openGen) return;   // гарсан: teardown() бүгдийг цэвэрлэсэн (ажил явж байхад өөр үзлэг, таб нээгдэхгүй)
  busy = false;
  note = done;
  paint();
  say(done[0], { error: done[1] === 'err' });
  // Ажлын турш товчнууд идэвхгүй байсан тул фокус мөрийн гарчигт очсон: дарсан товч руу нь буцаана. Хүн өөр газар шилжсэн бол булаахгүй
  const box = $(`[data-id="${opened}"]`, el.list);
  const target = (box && ($(`[data-act="${back}"]`, box) || $('#cs-visit-email', box) || $('[data-act="open"]', box))) || el.title;
  if (box && box.contains(document.activeElement)) target.focus({ preventScroll: true }); else refocus(target);
  if (again) { again = false; load(); } else window.dispatchEvent(new Event('consult-recount'));
}
/** И-мэйл засах хэсгийг хаагаад фокусыг «И-мэйл засах» товч руу (мөрийн гарчиг руу үсрэхгүй) */
function closeEdit(text = '') {
  editing = false;
  note = [text, ''];
  paint();
  $('[data-act="email"]', el.list)?.focus({ preventScroll: true });
  if (text) announce(text);
}
/** Бичээд хадгалаагүй и-мэйл байвал хаяхын өмнө асууна → үргэлжлүүлж болох эсэх */
async function mayLeave() {
  if (!unsaved()) return true;
  const mine = openGen;
  const yes = await dialog({ title: 'Бичсэн и-мэйл хаягийг хаях уу?', body: 'Шинэ хаягийг бичсэн боловч хадгалаагүй байна.', confirm: 'Хаях', cancel: 'Үргэлжлүүлэн засах', danger: true });
  return yes && mine === openGen && !busy;
}
async function resend(v) {
  const held = onHold(v);
  const yes = await dialog({
    title: held ? 'Төлбөр бүртгэгдээгүй ч урилга илгээх үү?' : 'Урилгыг дахин илгээх үү?',
    body: [`${addresses(v, v.resendTo, true)} хаяг руу Google Meet холбоостой урилга очно.`, held ? 'Төлбөрийг нь шалгасан, эсвэл төлбөргүй үзэхээр тохирсон бол л илгээнэ үү.' : ''],
    confirm: 'Илгээх', cancel: 'Болих',
  });
  if (!yes || opened !== v.id) return;
  run('Илгээж байна…', async () => { const j = await api('visit-resend', { id: v.id, to: v.resendTo }); accept(j.visit); return resendResult(j.how, addresses(j.visit, j.who), j.visit); }, 'resend');
}
/** Бичсэн хаяг; буруу бол талбарыг тэмдэглээд '' */
function typed() {
  const input = $('#cs-visit-email', el.list);
  const email = input.value.trim();
  if (EMAIL_RE.test(email)) return email;
  input.setAttribute('aria-invalid', 'true');
  note = [ERR.bad_email, 'err'];
  setStatus($('#csVisitNote', el.list), note[0], note[1]);
  input.focus();
  return '';
}
/** Түгээмэл алдаатай хаяг («gmail.con»): цонхонд нэмж асууна */
const doubt = (email) => { const hint = emailHint(email); return hint ? `АНХААР: ${hint} биш үү? Хаягийг дахин шалгана уу.` : ''; };
async function saveEmail(v) {
  const email = typed();
  if (!email) return;
  if (email.toLowerCase() === v.email) { closeEdit('Хаяг өөрчлөгдөөгүй.'); return; }
  const body = v.state !== 'booked' ? [`Төлбөр баталгаажмагц урилга ${email} хаяг руу очно.`, doubt(email)]
    : [`Урилга ${email} хаяг руу очно.`, v.letters?.customer?.at ? `Хуучин хаяг (${v.email}) дахь урилга хүчингүй болно, тийшээ мэдэгдэл очихгүй.` : '', doubt(email)];
  const yes = await dialog({ title: 'И-мэйл хаягийг солих уу?', body, confirm: 'Солих', cancel: 'Болих' });
  if (!yes || opened !== v.id || !editing) return;
  draft = email;
  run('Хадгалж байна…', async () => {
    const j = await api('visit-email', { id: v.id, email });
    accept(j.visit);
    editing = false;
    const sent = j.visit.invite === 'sent';
    return [`И-мэйлийг солилоо.${j.visit.state !== 'booked' ? '' : sent ? ` Урилгыг ${j.visit.email} хаяг руу илгээлээ.` : ' Урилга удахгүй очно.'}`, 'ok'];
  }, 'email');
}
/** Бүртгэлгүй үзлэгийг бүртгэнэ: мөр нь ердийн үзлэг болно */
async function adopt(v) {
  const email = typed();
  if (!email) return;
  const yes = await dialog(adoptDialog(v, email, doubt(email)));
  if (!yes || opened !== v.id) return;
  draft = email;
  run('Бүртгэж байна…', async () => {
    let j;
    // plain = цонхонд амласан нь (асуумж явах эсэх): сервер одоогийн горимтой тулгана. Зөрвөл (горим солигдсон) жагсаалтыг дахин уншина
    try { j = await api('unlinked-adopt', { id: v.id, email, plain: v.plain === true }); } catch (e) {
      if (e && e.apiCode === 'changed') again = true;
      return [lostErrMsg(e), 'err'];
    }
    draft = '';
    accept(j.visit);
    return adoptResult(j.visit, j.already === true, email);
  }, 'check');
}
async function drop(v) {
  const yes = await dialog(dropDialog(v));
  if (!yes || opened !== v.id) return;
  run('Хасаж байна…', async () => {
    try { take(await api('unlinked-done', { id: v.id, ...(v.pilot ? { pilot: true } : {}) })); } catch (e) { return [lostErrMsg(e), 'err']; }
    return ['Жагсаалтаас хаслаа.', 'ok'];
  }, 'lost-done');
}
/** Юу устахыг нэрлэж асууна. Манай бичлэг тэр дороо устана; зургийн сан, Google хариу өгөөгүй бол үлдэгдлийг нь сервер дараа гүйцээнэ */
async function erase(v) {
  const o = eraseOf(v);
  if (!o || !(await dialog({ title: o.title, body: o.body, confirm: 'Устгах', cancel: 'Болих', danger: true })) || opened !== v.id) return;
  run('Устгаж байна…', async () => {
    let j;
    try { j = await api('visit-erase', { id: v.id, how: v.erase }); } catch (e) { return [eraseErrMsg(e), 'err']; }
    if (j.how === 'changed') { accept(j.visit); return ['Энэ хооронд үзлэгийн төлөв өөрчлөгдсөн тул юу ч устгаагүй. Дахин дарж, юу устахыг уншаад баталгаажуулна уу.', '']; }
    if (j.how !== 'all') { accept(j.visit); return eraseResult(o.done, j.left); }
    rows = (rows || []).filter((r) => r.id !== v.id);
    close();
    window.dispatchEvent(new CustomEvent('consult-erased', { detail: v.id }));   // m-consult.js: устсан туршилтын асуумжийн холбоос үлдэхгүй
    return eraseResult(o.done, j.left);
  }, 'erase');
}
el.list.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  const id = b.closest('[data-id]').dataset.id;
  const act = b.dataset.act;
  if (act === 'open') {
    if (busy || !(await mayLeave())) return;
    if (opened === id) { openGen += 1; close(); paint(); } else open(id);
    return;
  }
  if (act === 'open-again') { open(id); return; }
  if (!detail || busy) return;
  if (act === 'copy-meet' || act === 'copy-form') { if (await copyText(act === 'copy-meet' ? detail.meet : detail.formUrl)) say('Холбоосыг хууллаа'); else say('Хуулж чадсангүй.', { error: true }); return; }
  if (act === 'check') run('Шалгаж байна…', async () => { const j = await api('visit-check', { id }); accept(j.visit); return visitCheckResult(j.visit, Date.now()); }, 'check');
  else if (act === 'ack') run('Тэмдэглэж байна…', async () => { const j = await api('visit-ack', { id, codes: openFlags(detail) }); accept(j.visit); return ackResult(j.visit); }, 'ack');
  else if (act === 'lost-done') drop(detail);
  else if (act === 'resend') resend(detail);
  else if (act === 'erase') erase(detail);
  else if (act === 'email') { editing = true; draft = detail.email; note = ['', '']; paint(); $('#cs-visit-email', el.list)?.focus(); }
  else if (act === 'email-cancel') closeEdit();
});
el.list.addEventListener('submit', (e) => { e.preventDefault(); if (detail && !busy) (detail.lost ? adopt : saveEmail)(detail); });
el.more.addEventListener('click', loadMore);
for (const t of el.tabs) {
  t.addEventListener('click', async () => {
    if (busy || t.dataset.csWhen === tab || !(await mayLeave())) return;
    tab = t.dataset.csWhen;
    openGen += 1;
    rows = null; next = 0; error = '';
    close();
    load();
  });
}
