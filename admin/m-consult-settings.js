/* ==========================================================================
   SKIN AID admin — Онлайн үзлэг → «Тохиргоо»: горим, эмч нарын и-мэйл, мэдэгдэл авах хаяг, 2 мэдэгдэл, хэдэн цагийн өмнө, Meet-ийн
   нэвтрэх дүрэм. Эмчийн хаяг эмч өөрөө эмчийн хуудсанд нэг удаа нэвтэрсний дараа л хүчинтэй: байдлыг нь талбар бүрийн доор хэлж, нэвтрэх
   товчтой захидлыг ХАДГАЛСАН хаяг руу нь илгээнэ (`signin-mail`).
   Серверээр уншиж, хадгална (consult-api.js; api/_lib/consult/settings.js утга бүрийг дахин шалгана). `stamp` = уншсан хувилбар:
   энэ хооронд өөр хүн өөрчилсөн бол сервер хадгалахгүй («conflict») — хэн нэгний засварыг чимээгүй дарахгүй.
   ========================================================================== */
import { $, $$, fmtDate, session, setStatus } from './core.js?v=2c361933';
import { attachCounters, captureFocus, clearErrors, clearFieldError, dialog, refreshCounters, refreshDirty, registerForm, showErrors } from './ui.js?v=c5fa361e';
import { api, say } from './consult-api.js?v=ee2d04c4';
import { copyText, EMAIL_RE, row, when } from './consult-tools.js?v=fee8ad50';
import {
  doctorsNote, doctorState, errMsg, letterErrMsg, MODE_NOW, modeDialog, modeNote, openGaps, openMeetNote, readyRows, settingsErrMsg, settingsErrors, settingsField, signinDialog, signinLabel,
} from './consult-lib.js?v=716f18a8';
import { emailHint } from '../assets/js/consult-rules.js?v=6385fbb0';

const form = $('#csSettingsForm');
const el = {
  body: $('#csSetBody'), err: $('#csSetErr'), status: $('#csSetStatus'), save: $('#csSetSave'), load: $('#csSetLoad'), loadMsg: $('#csSetLoadMsg'),
  ready: $('#csReady'), link: $('#csTestLink'), linkBox: $('#csTestLinkBox'), linkNote: $('#csTestLinkNote'), doctors: $('#csDoctors'), doctorsNote: $('#csDoctorsNote'),
  hours: $('#cs-notice-h'), refund: $('#cs-refund'), reschedule: $('#cs-reschedule'), openMeet: $('#cs-openmeet'), openNote: $('#csOpenMeetNote'), modeNote: $('#csModeNote'),
  alertEmail: $('#cs-alert-email'), now: $('#csNow'),
};

// Сүүлд уншсан `settings-get`-ийн хариу; null = уншаагүй → хадгалахгүй. `now` = серверийн уншсан мөч: шалгагчийн насыг түүгээр тооцно,
// эс бөгөөс хуудас хагас цаг нээлттэй байхад (эсвэл компьютерийн цаг зөрүүтэй бол) «ажиллаагүй» болж харагдана
let server = null;
let saved = null;     // маягтын хадгалсан утга
let saving = false;
let gen = 0;          // хуучин / гарсны дараах хариуг хаяна
let google = null;    // m-consult.js-ийн уншсан холболтын төлөв

const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const modeOf = () => ($('input[name="cs-mode"]:checked', form) || {}).value || 'off';
const read = () => ({
  mode: modeOf(),
  minNoticeH: el.hours.value.trim() === '' ? -1 : Number(el.hours.value),
  openMeet: el.openMeet.checked,
  alertEmail: el.alertEmail.value.trim(),
  notices: { refund: oneLine(el.refund.value), reschedule: oneLine(el.reschedule.value) },
  doctors: $$('input[data-doc]', el.doctors).map((i) => ({ id: i.dataset.doc, name: i.dataset.name, email: i.value.trim() })),
});
export const isDirty = () => !!server && !!saved && JSON.stringify(read()) !== JSON.stringify(saved);
const lock = (on) => { el.body.inert = on; form.classList.toggle('is-locked', on); el.save.disabled = on; };

/* ---------- Зурах ---------- */
function doctorField(d) {
  const box = row('div', 'field');
  const id = `cs-doc-${d.id}`;
  const label = row('label', '', d.name || 'Нэргүй эмч');
  label.htmlFor = id;
  if (d.gone) label.append(' ', row('small', '', '(UB Beauty-д онлайн үзлэг авахаа больсон)'));
  const input = row('input');
  Object.assign(input, { id, type: 'email', inputMode: 'email', maxLength: 254, autocomplete: 'off', spellcheck: false, placeholder: 'ner@gmail.com', value: d.email || '' });
  input.setAttribute('autocapitalize', 'none');
  input.dataset.doc = d.id;
  input.dataset.name = d.name || '';
  const state = row('p', 'hint cs-doc');
  state.id = `${id}-state`;
  input.setAttribute('aria-describedby', state.id);
  const button = row('button', 'btn btn--outline btn--sm cs-drop');
  button.type = 'button';
  if (d.gone) {
    button.textContent = 'Хаягийг хасах';
    button.dataset.drop = id;
    button.setAttribute('aria-label', `${d.name || 'Эмч'}: хаягийг хасах`);
  } else {                                 // нэр, харагдах эсэх нь paintDoctor-т
    button.id = `${id}-signin`;
    button.dataset.signin = d.id;
  }
  box.append(label, input, state, button);
  return box;
}
/** Эмч бүр маягт дээрх хаягтайгаа. ok = эмч өөрөө нэвтэрч баталгаажуулсан хаяг нь хэвээрээ */
const doctorsNow = (v) => (server.doctors || []).map((d) => {
  const email = (v.doctors.find((x) => x.id === d.id) || d).email.toLowerCase();
  return { ...d, email, ok: d.ok === true && email === d.email };
});
function paintDoctor(d, was) {
  const hint = emailHint(d.email);
  const [text, kind] = hint ? [`${hint} биш үү? Хаягийг дахин шалгана уу.`, 'wait'] : doctorState(was, d.email, when);
  const state = document.getElementById(`cs-doc-${d.id}-state`);
  if (!state) return;
  state.textContent = text;
  state.hidden = !text;
  state.dataset.state = kind;
  const drop = $('[data-drop]', state.parentElement);
  if (drop) drop.hidden = !d.email;
  const send = $('[data-signin]', state.parentElement);
  if (!send) return;
  const label = hint ? '' : signinLabel(was, d.email);
  send.hidden = !label;
  send.textContent = label;
  send.setAttribute('aria-label', `${d.name || 'Эмч'}: ${label}`);
}
/** Хадгалахгүй, зөвхөн харуулах хэсгүүд (маягтын бичиж буй утгаас хамаарна) */
function paintNotes() {
  const mode = modeOf();
  const v = server ? read() : null;
  const [text, warn] = v ? openMeetNote(v.openMeet, google) : ['', false];
  el.openNote.textContent = text;
  el.openNote.classList.toggle('is-err', warn);
  el.openNote.hidden = !text;
  const doctors = v ? doctorsNow(v) : [];
  doctors.forEach((d, i) => paintDoctor(d, server.doctors[i]));
  const [state, stop] = v ? modeNote(mode, saved.mode, google && openGaps(server, google, doctors, server.now, v.alertEmail)) : ['', false];
  if (el.modeNote.textContent !== state) el.modeNote.textContent = state;
  el.modeNote.classList.toggle('is-err', stop);
  el.modeNote.hidden = !state;
  const miss = v ? doctorsNote(doctors) : '';
  el.doctorsNote.textContent = server && server.doctorsError ? 'UB Beauty-ээс эмч нарын жагсаалтыг одоогоор уншиж чадсангүй — өмнө хадгалсан хаягууд л харагдаж байна.' : miss;
  el.doctorsNote.hidden = !el.doctorsNote.textContent;
  el.linkBox.hidden = !(server && server.testLink) || mode === 'on';
  el.linkNote.textContent = saved && saved.mode === 'test' && mode === 'test' ? 'Энэ холбоосоор орсон хүнд л шинэ маягт харагдана. Захиалга, төлбөр ЖИНХЭНЭ — зөвхөн туршилт хийх хүндээ өгнө үү.'
    : 'Холбоос зөвхөн «Туршилт» горимыг сонгож ХАДГАЛСНЫ дараа ажиллана.';
}
function paint() {
  el.ready.replaceChildren(...readyRows(server, server && server.now, when).map(({ ok, label, note }) => {
    const li = row('li', ok ? 'is-ok' : 'is-miss');
    li.append(row('span', '', ok ? '✓ ' : '— '), `${label} `, row('small', '', `(${note})`));
    return li;
  }));
  el.link.textContent = (server && server.testLink) || '';
  el.now.textContent = saved ? MODE_NOW[saved.mode] : '';
  paintNotes();
}
/** Серверийн хариуг маягтад буулгана */
function accept(j) {
  server = j;
  el.doctors.replaceChildren(...(Array.isArray(j.doctors) ? j.doctors : []).map(doctorField));
  saved = {
    mode: j.settings.mode, minNoticeH: j.settings.minNoticeH, openMeet: j.settings.openMeet === true, alertEmail: j.settings.alertEmail || '',
    notices: { refund: j.settings.notices.refund, reschedule: j.settings.notices.reschedule },
    doctors: (j.doctors || []).map((d) => ({ id: d.id, name: d.name || '', email: d.email || '' })),
  };
  fill();
}
function fill() {
  for (const r of $$('input[name="cs-mode"]', form)) r.checked = r.value === saved.mode;
  el.hours.value = String(saved.minNoticeH);
  el.openMeet.checked = saved.openMeet;
  el.alertEmail.value = saved.alertEmail;
  el.refund.value = saved.notices.refund;
  el.reschedule.value = saved.notices.reschedule;
  for (const i of $$('input[data-doc]', el.doctors)) i.value = (saved.doctors.find((d) => d.id === i.dataset.doc) || {}).email || '';
  refreshCounters(form);
  paint();
}
const savedText = () => (server.settings.updatedAt ? `Сүүлд хадгалсан: ${fmtDate(new Date(server.settings.updatedAt))}${server.settings.by ? ` · ${server.settings.by}` : ''}` : 'Хараахан хадгалаагүй — анхны утгаараа, унтраалттай байна.');

/** m-consult.js: холболтын төлөв шинэчлэгдэх бүрд */
export function setGoogle(g) { google = g || null; paintNotes(); }

/* ---------- Унших, хадгалах ---------- */
export async function load() {
  if (!session.user || saving) return;
  const mine = ++gen;
  const fromRetry = el.load.contains(document.activeElement);
  lock(true);
  if (fromRetry) $('#csSettingsH').focus({ preventScroll: true });
  el.load.hidden = true;
  setStatus(el.status, 'Ачаалж байна…', '');
  try {
    const j = await api('settings-get');
    if (mine !== gen) return;
    accept(j);
    clearErrors(form);
    lock(false);
    setStatus(el.status, savedText(), '');
  } catch (e) {
    if (mine !== gen) return;
    server = null; saved = null;
    setStatus(el.status, '', '');
    el.loadMsg.textContent = `Тохиргоог уншиж чадсангүй. ${errMsg(e)}`;
    el.load.hidden = false;
    paint();
  }
  refreshDirty();
}
async function save() {
  if (!session.user || saving) return;
  if (!server) { say('Тохиргоо ачаалагдаагүй тул хадгалах боломжгүй.', { error: true }); return; }
  const v = read();
  const fieldEl = (f) => document.getElementById(settingsField(f)) || null;
  const errs = settingsErrors(v, server.limits, EMAIL_RE).map((x) => ({ msg: x.msg, el: fieldEl(x.field) }));
  if (errs.length) { showErrors(el.err, errs, form); setStatus(el.status, '', ''); return; }
  clearErrors(form);
  const ask = modeDialog(v.mode, saved.mode);
  if (ask) {
    const at = gen;
    if (!(await dialog(ask)) || at !== gen || saving || !server) return;   // цонх нээлттэй байхад гарсан, дахин ачаалсан бол хадгалахгүй
  }
  const restore = captureFocus(form);
  const mine = ++gen;
  saving = true;
  lock(true);
  setStatus(el.status, 'Хадгалж байна…', '');
  let shown = false;
  try {
    const j = await api('settings-save', { settings: v, stamp: server.stamp });
    if (mine !== gen) return;
    accept(j);
    window.dispatchEvent(new Event('consult-settings'));   // захидлын загвар (m-consult-preview.js), шийдэх зүйлийн тоо (m-consult.js)
    setStatus(el.status, 'Хадгалагдлаа.', 'ok');
    say('Онлайн үзлэгийн тохиргоо хадгалагдлаа');
  } catch (e) {
    if (mine !== gen) return;
    const at = e && e.body ? fieldEl(e.body.field) : null;
    const msg = settingsErrMsg(e);
    if (at) { lock(false); showErrors(el.err, [{ msg, el: at }], form); shown = true; }
    setStatus(el.status, at ? '' : msg, 'err');
    say(msg, { error: true });
  } finally {
    if (mine === gen) { saving = false; lock(false); refreshDirty(); if (!shown) restore(el.save); }
  }
}

/** Эмчид нэвтрэх захидал: асууж байж, ХАДГАЛСАН хаяг руу нь. Маягтын хадгалаагүй өөрчлөлт хэвээр үлдэнэ */
async function sendSignin(id) {
  const d = server && server.doctors.find((x) => x.id === id);
  if (!d || saving) return;
  const mine = gen;
  if (!(await dialog(signinDialog(d))) || mine !== gen || saving) return;
  const restore = captureFocus(form);
  saving = true;
  lock(true);
  say('Захидал илгээж байна…');
  try {
    const j = await api('signin-mail', { id, email: d.email });
    if (mine !== gen) return;
    d.mailedAt = j.at;
    say(`${d.name || 'Эмч'}: захидлыг ${d.email} хаяг руу илгээлээ`);
  } catch (e) {
    if (mine === gen) say(letterErrMsg(e, 'Эмчээс асуугаад, ирээгүй бол дахин илгээнэ үү.'), { error: true });
  } finally {
    if (mine === gen) { saving = false; lock(false); paintNotes(); restore(); }
  }
}

attachCounters(form);
lock(true);
form.addEventListener('submit', (e) => { e.preventDefault(); save(); });
form.addEventListener('input', (e) => { clearFieldError(e.target); paintNotes(); refreshDirty(); });
form.addEventListener('change', () => { paintNotes(); refreshDirty(); });
// Онлайн үзлэг авахаа больсон эмчийн хаяг: хоослоход хангалттай (хадгалахад эрх нь хаагдана)
el.doctors.addEventListener('click', (e) => {
  const send = e.target.closest('[data-signin]');
  if (send) { sendSignin(send.dataset.signin); return; }
  const b = e.target.closest('[data-drop]');
  if (!b) return;
  const input = document.getElementById(b.dataset.drop);
  input.value = '';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.focus();
});
$('#csSetRetry').addEventListener('click', load);
$('#csTestCopy').addEventListener('click', async () => {
  if (await copyText(el.link.textContent)) say('Туршилтын холбоосыг хууллаа'); else say('Хуулж чадсангүй — холбоосыг гараар сонгож хуулна уу.', { error: true });
});
registerForm('consult', {
  isDirty, save,
  discard: () => { if (saving || !saved) return false; fill(); clearErrors(form); refreshDirty(); return true; },
  reset: () => {
    gen += 1;
    server = null; saved = null; saving = false; google = null;
    lock(true);
    clearErrors(form);
    form.reset();
    el.doctors.replaceChildren();
    el.load.hidden = true;
    setStatus(el.status, '', '');
    paint();
  },
  anchor: $('#csSetActions'),
});
