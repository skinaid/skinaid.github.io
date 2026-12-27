/* ==========================================================================
   SKIN AID admin — Онлайн үзлэг → «Захиалгууд»: ирэх / өнгөрсөн үзлэг, урилгын байдал, анхаарах зүйлс, дэлгэрэнгүй.
   Уншилт, үйлдэл бүр серверээр (consult-api.js) — Firestore-д хөтчөөс хүрэхгүй. Утасны дугаарыг сервер UB Beauty-ээс тухайн
   мөчид уншиж өгдөг: ЗӨВХӨН дэлгэцэнд, хаана ч хадгалахгүй. Дэлгэцэнд гарах бүх утга = textContent (XSS хамгаалалт).
   Цаг шилжүүлэх, цуцлах = UB Beauty OS; урилгыг сервер өөрөө тааруулна.
   ========================================================================== */
import { $, $$, session, setStatus } from './core.js?v=2c361933';
import { announce, dialog } from './ui.js?v=c5fa361e';
import { api, copyText, EMAIL_RE, meetLink, refocus, row, say, when } from './consult-api.js?v=0300c666';
import {
  addresses, dayMark, ERR, errMsg, flagRows, googleCodeMsg, letterText, payText, resendResult, VISIT_WHY, visitActions, visitBadges, visitCheckResult, visitErrMsg, visitsMeta,
} from './consult-lib.js?v=c784f241';
import { telHref } from './lib.js?v=380592c0';

const OS_BOOKINGS = 'https://os.ubbeauty.mn/clinic/bookings';
/** Цэс рүү буцаж ороход жагсаалт үүнээс хуучин бол дахин уншина */
const STALE_MS = 60_000;

const el = { list: $('#csVisits'), meta: $('#csVisitsMeta'), tabs: $$('[data-cs-when]'), title: $('#csVisitsH') };

let rows = null;       // null = уншаагүй
let more = false;
let tab = 'ahead';
let error = '';
let readAt = 0;
let opened = '';       // задалсан үзлэг (нэг л)
let detail = null;     // түүний дэлгэрэнгүй; null = уншиж байна / уншигдаагүй
let detailError = '';
let editing = false;
let draft = '';        // и-мэйл засаж байгаа утга: жагсаалт дахин зурагдахад бичсэн нь алга болохгүй
let note = ['', ''];   // дэлгэрэнгүйн төлөвийн мөр [текст, өнгө]
let busy = false;      // нэг удаад нэг үйлдэл
let loading = false;   // жагсаалт уншиж байна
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
function editForm() {
  const f = row('form', 'cs-edit');
  f.noValidate = true;
  const field = row('div', 'field');
  const label = row('label', '', 'Шинэ и-мэйл хаяг');
  label.htmlFor = 'cs-visit-email';
  const input = row('input');
  Object.assign(input, { id: 'cs-visit-email', type: 'email', inputMode: 'email', maxLength: 254, autocomplete: 'off', spellcheck: false, value: draft, disabled: busy });
  input.setAttribute('autocapitalize', 'none');
  input.setAttribute('aria-describedby', 'csVisitNote');
  input.addEventListener('input', () => { draft = input.value; input.removeAttribute('aria-invalid'); });
  field.append(label, input);
  const save = button('btn--primary', 'Хадгалах', 'email-save', busy);
  save.type = 'submit';
  f.append(field, save, button('btn--ghost', 'Болих', 'email-cancel', busy));
  return f;
}
function detailEl(v) {
  const box = row('div', 'cs-visit__detail');
  box.id = 'csVisitDetail';
  if (!detail) {
    box.append(row('p', 'hint', detailError || 'Ачаалж байна…'));
    if (detailError) box.append(button('btn--outline', 'Дахин оролдох', 'open-again'));
    return box;
  }
  const d = detail;
  const can = visitActions(d, Date.now());
  const dl = row('dl', 'bk__facts');
  fact(dl, 'Утас', phoneLink(d.phone));
  fact(dl, 'И-мэйл', d.email || '—');
  fact(dl, 'Эмч', d.doctor || '—', row('small', 'cs-soft', d.doctorEmail ? ` · ${d.doctorEmail}` : ' · и-мэйл оруулаагүй'));
  fact(dl, 'Төлбөр', payText(d.pay), d.state === 'cancelled' || d.state === 'lapsed' ? row('small', 'cs-soft', ` · ${VISIT_WHY[d.why] || ''}`) : '');
  const link = meetLink(d.meet);
  if (link) {
    const line = row('span', 'cs-meet');
    line.append(link, button('btn--outline', 'Холбоос хуулах', 'copy-meet'));
    if (d.open) line.append(row('small', 'cs-soft', 'холбоостой хүн шууд орно'));
    fact(dl, 'Google Meet', line);
  }
  fact(dl, 'Google Calendar-ийн урилга', d.sentAt ? `${when(d.sentAt)}-д илгээсэн` : d.state === 'booked' ? 'Хараахан яваагүй' : '');
  const why = d.error ? googleCodeMsg(d.error) : '';
  if (why) fact(dl, 'Шалтгаан', why);
  const letters = row('span', 'cs-lines');
  for (const [who, l] of [['Үйлчлүүлэгчид', d.letters?.customer], ['Эмчид', d.letters?.doctor]]) {
    const text = letterText(l, when);
    if (text) letters.append(row('span', '', `${who}: ${text}`));
  }
  fact(dl, 'SkinAid-ийн урилга', letters.childElementCount ? letters : d.state === 'booked' && d.invite === 'sent' && !link ? 'Google Meet холбоос үүсмэгц явна' : '');
  if (d.mails) fact(dl, 'Дахин илгээсэн', `${d.mails} удаа, сүүлд ${when(d.mailAt)}`);
  fact(dl, 'Захиалсан', when(d.createdAt));
  fact(dl, 'Баталгаажсан', when(d.bookedAt));
  fact(dl, 'Цуцлагдсан', when(d.cancelledAt));
  fact(dl, 'Сүүлд шалгасан', when(d.checkedAt));
  fact(dl, 'Мэдээлэл устах', when(d.purgeAt).slice(0, 10));
  box.append(dl);
  if (d.consent && d.consent.at) {
    const c = row('details', 'cs-consent');
    c.append(row('summary', '', `Чагталж зөвшөөрсөн нөхцөл (${when(d.consent.at)})`), row('p', '', d.consent.refund), row('p', '', d.consent.reschedule));
    box.append(c);
  }
  if (editing && can.email) box.append(editForm());
  const acts = row('div', 'actions');
  acts.append(button('btn--outline', 'Одоо шалгах', 'check', busy));
  if (can.email && !editing) acts.append(button('btn--outline', 'И-мэйл засах', 'email', busy));
  if (can.resend) acts.append(button('btn--outline', 'Урилга дахин илгээх', 'resend', busy));
  const status = row('span', 'status');
  status.id = 'csVisitNote';
  status.setAttribute('role', 'status');
  setStatus(status, note[0], note[1]);
  acts.append(status);
  const os = row('a', '', 'UB Beauty OS');
  os.href = OS_BOOKINGS; os.target = '_blank'; os.rel = 'noopener noreferrer';
  const tip = row('p', 'hint');
  tip.append('Цагийг шилжүүлэх, цуцлахыг ', os, ' дээр хийнэ. Урилга 15–30 минутын дотор өөрөө шинэчлэгдэнэ; «Одоо шалгах» дарвал тэр дор нь.');
  box.append(acts, tip);
  return box;
}
function visitEl(v) {
  const box = row('article', 'cs-visit');
  box.dataset.id = v.id;
  const flags = flagRows(v.flags);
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
  who.append(row('strong', '', v.name || 'Нэргүй'), row('small', '', v.doctor || 'Эмч тодорхойгүй'));
  const badges = row('span', 'cs-visit__badges');
  for (const [text, kind] of visitBadges(v)) { const b = row('span', 'badge', text); b.dataset.ub = kind; badges.append(b); }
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
  el.meta.textContent = error || (rows ? visitsMeta(rows, tab === 'past', more) : session.user ? 'Ачаалж байна…' : '');
  el.meta.classList.toggle('is-err', Boolean(error));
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
  rows = (rows || []).map((r) => (r.id === v.id ? { ...r, ...v } : r));
}

/* ---------- Унших ---------- */
/** Жагсаалт + нээлттэй байгаа дэлгэрэнгүй (мөр нь «Баталгаажсан», дэлгэрэнгүй нь «Төлбөр хүлээж буй» гэж зөрөхгүй) */
export async function load() {
  if (!session.user) return;
  if (busy) { again = true; return; }
  const mine = ++gen;
  const id = detail ? opened : '';
  loading = true;
  if (!rows) paint();
  try {
    const [j, d] = await Promise.all([api('visits', { when: tab }), id ? api('visit', { id }).catch(() => null) : null]);
    if (mine !== gen) return;
    rows = Array.isArray(j.visits) ? j.visits : [];
    more = j.more === true;
    error = '';
    readAt = Date.now();
    if (!rows.some((r) => r.id === opened)) { opened = ''; detail = null; editing = false; } else if (d) accept(d.visit);
  } catch (e) {
    if (mine !== gen) return;
    error = `Захиалгуудыг уншиж чадсангүй. ${errMsg(e)}`;
  }
  loading = false;
  paint();
}
/** admin цэс рүү буцаж ороход */
export function refresh() { if (Date.now() - readAt > STALE_MS) load(); }
async function open(id) {
  const mine = ++openGen;
  opened = id;
  detail = null; detailError = ''; editing = false; note = ['', ''];
  paint();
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
  rows = null; more = false; tab = 'ahead'; error = ''; readAt = 0; opened = ''; detail = null; detailError = ''; editing = false; draft = ''; note = ['', ''];
  busy = false; loading = false; again = false;
  paint();
}

/* ---------- Үйлдлүүд ---------- */
/**
 * @param {string} startText @param {() => Promise<[string, string]>} fn хийгээд [өгүүлбэр, өнгө] буцаана
 * @param {string} back дууссаны дараа фокус буцах товч (data-act)
 */
async function run(startText, fn, back) {
  if (busy || !session.user) return;
  if (loading) { again = true; loading = false; }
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
  if (again) { again = false; load(); }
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
  if (!editing || !detail || draft.trim().toLowerCase() === detail.email) return true;
  const mine = openGen;
  const yes = await dialog({ title: 'Бичсэн и-мэйл хаягийг хаях уу?', body: 'Шинэ хаягийг бичсэн боловч хадгалаагүй байна.', confirm: 'Хаях', cancel: 'Үргэлжлүүлэн засах', danger: true });
  return yes && mine === openGen && !busy;
}
async function resend(v) {
  const yes = await dialog({ title: 'Урилгыг дахин илгээх үү?', body: `${addresses(v, v.resendTo, true)} хаяг руу Google Meet холбоостой урилга очно.`, confirm: 'Илгээх', cancel: 'Болих' });
  if (!yes || opened !== v.id) return;
  run('Илгээж байна…', async () => { const j = await api('visit-resend', { id: v.id, to: v.resendTo }); accept(j.visit); return resendResult(j.how, addresses(j.visit, j.who), j.visit); }, 'resend');
}
async function saveEmail(v) {
  const input = $('#cs-visit-email', el.list);
  const email = input.value.trim();
  if (!EMAIL_RE.test(email)) { input.setAttribute('aria-invalid', 'true'); note = [ERR.bad_email, 'err']; setStatus($('#csVisitNote', el.list), note[0], note[1]); input.focus(); return; }
  if (email.toLowerCase() === v.email) { closeEdit('Хаяг өөрчлөгдөөгүй.'); return; }
  const body = v.state !== 'booked' ? `Төлбөр баталгаажмагц урилга ${email} хаяг руу очно.`
    : [`Урилга ${email} хаяг руу очно.`, v.sentAt ? `Хуучин хаяг (${v.email}) руу «цуцлагдлаа» гэсэн мэдэгдэл очно.` : ''];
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
el.list.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  const id = b.closest('[data-id]').dataset.id;
  const act = b.dataset.act;
  if (act === 'open') {
    if (busy || !(await mayLeave())) return;
    if (opened === id) { openGen += 1; opened = ''; detail = null; editing = false; paint(); } else open(id);
    return;
  }
  if (act === 'open-again') { open(id); return; }
  if (!detail || busy) return;
  if (act === 'copy-meet') { if (await copyText(detail.meet)) say('Meet холбоосыг хууллаа'); else say('Хуулж чадсангүй.', { error: true }); return; }
  if (act === 'check') run('Шалгаж байна…', async () => { const j = await api('visit-check', { id }); accept(j.visit); return visitCheckResult(j.visit, Date.now()); }, 'check');
  else if (act === 'resend') resend(detail);
  else if (act === 'email') { editing = true; draft = detail.email; note = ['', '']; paint(); $('#cs-visit-email', el.list)?.focus(); }
  else if (act === 'email-cancel') closeEdit();
});
el.list.addEventListener('submit', (e) => { e.preventDefault(); if (detail && !busy) saveEmail(detail); });
for (const t of el.tabs) {
  t.addEventListener('click', async () => {
    if (busy || t.dataset.csWhen === tab || !(await mayLeave())) return;
    tab = t.dataset.csWhen;
    openGen += 1;
    rows = null; opened = ''; detail = null; editing = false; error = '';
    load();
  });
}
