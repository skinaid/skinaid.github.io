/* ==========================================================================
   SKIN AID admin — Модуль: Онлайн үзлэг. Энэ файл: Google-ийн холболт, туршилтын урилга / захидал, модулийн ачаалалт.
   Захиалгууд = m-consult-visits.js, тохиргоо = m-consult-settings.js, серверийн дуудлага = consult-api.js.
   Firestore-д хөтчөөс ХҮРЭХГҮЙ (үйлчлүүлэгчийн мэдээлэл, холболтын эрх зөвхөн серверийн баримтад).
   Дэлгэцэнд гарах бүх утгыг textContent-ээр л тавина (XSS хамгаалалт).
   ========================================================================== */
import { $, session, setStatus } from './core.js?v=2c361933';
import { anyDirty, busyText, dialog } from './ui.js?v=c5fa361e';
import { api, codeErr, copyText, EMAIL_RE, meetLink, refocus, row, say, when } from './consult-api.js?v=0300c666';
import {
  barText, cancelResult, checkResult, configRows, ERR, errMsg, expiring, gates, googleInfo, googleResult, inviteResult, LEAVE_FIRST, NAV_STUCK, openResult, resultKind,
  sendErrMsg, testLabel,
} from './consult-lib.js?v=7ab16a6e';
import * as settings from './m-consult-settings.js?v=387620ad';
import * as visits from './m-consult-visits.js?v=1f0cf302';

/** Зөвшөөрлийн хаяг ЗӨВХӨН Google-ийнх байвал л шилжинэ (серверийн хариунд итгэж дурын хаяг руу явахгүй) */
const GOOGLE_AUTH_PREFIX = 'https://accounts.google.com/o/oauth2/';
/** Google руу шилжилт энэ хугацаанд эхлээгүй бол (хөтөч зогсоосон г.м.) түгжээг тайлна */
const NAV_WAIT_MS = 15_000;

const el = {
  load: $('#csLoad'), loadMsg: $('#csLoadMsg'), bar: $('#csBar'), config: $('#csConfig'), redirect: $('#csRedirect'),
  sender: $('#csSender'), badge: $('#csGoogleBadge'), info: $('#csGoogleInfo'), connect: $('#csConnect'), disconnect: $('#csDisconnect'),
  googleStatus: $('#csGoogleStatus'), inviteForm: $('#csInviteForm'), inviteSend: $('#csInviteSend'), inviteStatus: $('#csInviteStatus'),
  mail1: $('#cs-mail1'), mail2: $('#cs-mail2'), mail3: $('#cs-mail3'), mailForm: $('#csMailForm'), mailSend: $('#csMailSend'),
  mailStatus: $('#csMailStatus'), tests: $('#csTests'), testsMeta: $('#csTestsMeta'), previewTitle: $('#csPreviewTitle'),
  previewBody: $('#csPreviewBody'), inviteHint: $('#csInviteHint'), mailHint: $('#csMailHint'), connectHint: $('#csConnectHint'),
  testsH: $('#csTestsH'), openTest: $('#cs-open'), meetConnect: $('#csMeetConnect'), reload: $('#csReload'),
};

let data = null;      // сүүлд уншсан төлөв (action: state)
let loaded = false;
let busy = false;     // нэг удаад нэг үйлдэл
let gen = 0;          // гарсны дараа ирсэн хариуг үл тооно
let returned = '';    // Google-ээс буцаж ирсэн код (?google=…) — «ok»-г серверийн төлөв батлах хүртэл харуулахгүй
let started = false;  // энэ нэвтрэлтэд цэс рүү орсон (захиалга, тохиргоог анх ороход л уншина)
let leaving = 0;      // Google руу шилжих оролдлогын дугаар (хуучин оролдлогын цаг хэмжигч шинэ үйлдлийг тайлахгүй)

/* ---------- Зурах ---------- */
const connected = () => gates(data).canSend;

function paintBar() {
  const [text, on] = barText(data);
  el.bar.textContent = text;
  el.bar.hidden = !text;
  el.bar.classList.toggle('is-on', on);
  el.bar.classList.toggle('is-off', !on);
}
function paintConfig() {
  // Төлөв уншаагүй үед мөр зурахгүй («дутуу» гэж таахгүй); хаягуудын анхны утга index.html-д бий
  el.config.replaceChildren(...configRows(data).map(({ ok, label, note }) => {
    const li = row('li', ok ? 'is-ok' : 'is-miss');
    li.append(row('span', '', ok ? '✓ ' : '— '), `${label} `, row('small', '', `(${note})`));
    return li;
  }));
  if (data && typeof data.redirectUri === 'string' && data.redirectUri) el.redirect.textContent = data.redirectUri;
  if (data && typeof data.sender === 'string' && data.sender) el.sender.textContent = data.sender;
}
function paintGoogle() {
  const g = data && data.google;
  const gate = gates(data);
  const state = !g ? 'idle' : g.broken ? 'err' : g.connected ? 'ok' : 'wait';
  // Хугацаатай зөвшөөрөл: тэмдэг ногоон «Холбогдсон» биш
  const timed = state === 'ok' && expiring(g);
  el.badge.dataset.ub = timed ? 'wait' : state;
  el.badge.textContent = timed ? 'Хугацаатай' : { idle: '—', err: 'Тасарсан', ok: 'Холбогдсон', wait: 'Холбогдоогүй' }[state];
  const [info, kind] = googleInfo(g, when);
  setStatus(el.info, info, kind);
  el.connect.textContent = g && (g.connected || g.broken) ? 'Дахин холбох' : 'Google холбох';
  // Холбогдсон, хэвийн үед «Дахин холбох» нь гол товч биш (санамсаргүй дарахаас сэргийлнэ); хугацаатай зөвшөөрөл бол гол товч
  const calm = state === 'ok' && !timed;
  el.connect.classList.toggle('btn--primary', !calm);
  el.connect.classList.toggle('btn--outline', calm);
  el.connect.disabled = busy || !gate.canConnect;
  // Товч идэвхгүй байгаагийн шалтгааныг хажууд нь хэлнэ
  el.connectHint.textContent = gate.connectHint;
  el.connectHint.hidden = !gate.connectHint;
  el.disconnect.hidden = !(g && (g.connected || g.broken));
  el.disconnect.disabled = busy;
  // «Холбоостой хүн шууд орно» боломжид хэрэгтэй гурав дахь зөвшөөрөл: холбогдсон боловч өгөөгүй үед л санал болгоно
  el.meetConnect.hidden = !(gate.canSend && g.meetScope !== true);
  el.meetConnect.disabled = busy;
  el.reload.disabled = busy;
}
function paintTests() {
  const t = data && data.tests;
  const gate = gates(data);
  el.inviteSend.disabled = busy || !gate.canSend;
  el.mailSend.disabled = busy || !gate.canSend;
  // Нэмэлт зөвшөөрөлгүй бол «нээлттэй» туршилт утгагүй — сонголтыг харуулахгүй
  const canOpen = gate.canSend && data.google.meetScope === true;
  el.openTest.closest('.ms-check').hidden = !canOpen;
  if (!canOpen) el.openTest.checked = false;
  for (const hint of [el.inviteHint, el.mailHint]) { hint.textContent = gate.sendHint; hint.hidden = !gate.sendHint; }
  el.testsMeta.textContent = !t ? '' : !t.recent.length ? 'Одоогоор туршилтын урилга илгээгээгүй.' : `Энэ цагт үлдсэн туршилт: ${t.left}. Хүлээн авагчийн хаягийг хадгалдаггүй.`;
  el.tests.replaceChildren(...((t && t.recent) || []).map((r) => {
    const box = row('div', 'cs-test');
    const cancelled = r.cancelledAt > 0;
    box.append(row('span', 'cs-test__when', when(r.at) || '—'), row('span', 'cs-test__n', `${r.guests} хаяг`));
    const badge = row('span', 'badge', cancelled ? 'Цуцалсан' : testLabel(r.state));
    badge.dataset.ub = cancelled ? 'off' : r.state === 'ready' ? 'ok' : r.state === 'pending' || r.state === 'sending' ? 'wait' : 'err';
    box.append(badge);
    const link = cancelled ? null : meetLink(r.meet);
    if (link) box.append(link);
    if (!cancelled && (r.state === 'pending' || r.state === 'sending')) {
      const c = row('button', 'btn btn--outline btn--sm', 'Дахин шалгах');
      c.type = 'button'; c.dataset.check = r.id; c.disabled = busy || !connected();
      box.append(c);
    }
    if (!cancelled && r.state !== 'error') {
      const b = row('button', 'btn btn--danger-ghost btn--sm', 'Урилгыг цуцлах');
      b.type = 'button'; b.dataset.cancel = r.id; b.disabled = busy || !connected();
      box.append(b);
    }
    return box;
  }));
}
function paintPreview() {
  el.previewTitle.textContent = (data && data.preview && data.preview.title) || '';
  el.previewBody.textContent = (data && data.preview && data.preview.description) || '';
}
function paint() { paintBar(); paintConfig(); paintGoogle(); paintTests(); paintPreview(); settings.setGoogle(data && data.google); }
function setBusy(on) { busy = on; paintGoogle(); paintTests(); }

/* ---------- Ачаалах ---------- */
export async function load() {
  if (!session.user || busy) return;
  const mine = ++gen;
  el.load.hidden = true;
  try {
    const j = await api('state');
    if (mine !== gen) return;
    data = j;
    loaded = true;
    paint();
    showReturned();
  } catch (e) {
    if (mine !== gen) return;
    el.loadMsg.textContent = errMsg(e);
    el.load.hidden = false;
  }
}
/** Google-ээс буцаж ирсэн эсэх: `?google=<код>` → тайлбар; хаягийг цэвэрлэнэ (дахин ачаалахад давтагдахгүй) */
function takeGoogleResult() {
  let code = '';
  try { code = new URLSearchParams(location.search).get('google') || ''; } catch (_) { code = ''; }
  if (!code) return;
  // Зөвхөн `google` параметрийг арилгана (бусад параметр, #цэс хэвээр)
  try { const u = new URL(location.href); u.searchParams.delete('google'); history.replaceState(null, '', u.pathname + u.search + u.hash); } catch (_) { /* хаяг хэвээр үлдэнэ */ }
  returned = code;
  showReturned();
}
/**
 * Буцаж ирсэн кодын тайлбарыг харуулна. Хаягт бичсэн «ok»-д ИТГЭХГҮЙ (хуучин / зохиосон холбоос байж болно): серверийн төлөв
 * «холбогдсон» гэж байвал л амжилт гэж хэлнэ; төлөв уншигдаагүй бол хүлээнэ, холбогдоогүй бол юу ч хэлэхгүй (төлөвийн мөр хэлнэ).
 */
function showReturned() {
  if (!returned) return;
  if (returned === 'ok') {
    if (!data) return;
    if (!connected()) { returned = ''; return; }
  }
  const { ok, warn, text } = googleResult(returned, data && data.google);
  returned = '';
  setStatus(el.googleStatus, text, ok ? 'ok' : warn ? '' : 'err');
  say(text, { error: !ok && !warn });
}
/** admin.js: энэ цэс рүү ороход (эхний удаа ачаална) */
export function show() {
  takeGoogleResult();
  if (!loaded) load();
  if (!started) { started = true; settings.load(); visits.load(); } else visits.refresh();
}
export function teardown() {
  gen += 1;
  leaving += 1;
  data = null; loaded = false; busy = false; returned = ''; started = false;
  for (const input of [el.mail1, el.mail2, el.mail3]) { input.value = ''; input.removeAttribute('aria-invalid'); }
  for (const s of [el.googleStatus, el.inviteStatus, el.mailStatus, el.info]) setStatus(s, '', '');
  el.load.hidden = true;
  visits.teardown();   // тохиргооны маягтыг admin.js resetForms() цэвэрлэнэ
  paint();
}

/* ---------- Үйлдлүүд ---------- */
/** Жагсаалтын тухайн мөрийн товч (алга болсон бол жагсаалтын гарчиг) */
const rowButton = (id) => [...el.tests.querySelectorAll('[data-check], [data-cancel]')].find((n) => n.dataset.check === id || n.dataset.cancel === id) || el.testsH;
const markInvalid = (input, bad) => { if (bad) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid'); };
for (const input of [el.mail1, el.mail2, el.mail3]) input.addEventListener('input', () => input.removeAttribute('aria-invalid'));

/**
 * @param {HTMLElement} statusEl үр дүн бичих мөр
 * @param {string} startText явцын үг
 * @param {() => Promise<string | { text: string, kind: string }>} fn өгүүлбэр (амжилт) эсвэл { text, kind: 'ok' | 'err' | '' }; алдаанд e.text байвал түүнийг харуулна
 * @param {HTMLElement | (() => HTMLElement)} [back] дууссаны дараа фокус буцах газар
 */
async function run(statusEl, startText, fn, back) {
  if (busy || !session.user) return;
  const mine = gen;
  setBusy(true);
  setStatus(statusEl, startText, '');
  try {
    const done = await fn();
    if (mine !== gen) return;
    const text = typeof done === 'string' ? done : done.text;
    const kind = typeof done === 'string' ? 'ok' : done.kind;
    setStatus(statusEl, text, kind);
    say(text, { error: kind === 'err' });
  } catch (e) {
    if (mine !== gen) return;
    const msg = (e && typeof e.text === 'string' && e.text) || errMsg(e);
    setStatus(statusEl, msg, 'err');
    say(msg, { error: true });
  } finally {
    if (mine === gen) { busy = false; await load(); paint(); refocus(back); }
  }
}

/** Google-ийн зөвшөөрлийн хуудас руу шилжүүлнэ. meet = гурав дахь (Meet-ийн нэвтрэх дүрэм) зөвшөөрлийг мөн хүснэ */
async function connect(button, meet) {
  if (busy || !session.user) return;
  // Google руу шилжихэд хуудас солигдоно: хадгалаагүй өөрчлөлт / дуусаагүй ажил байвал хөтөч «Гарах уу?» гэж асууж, «Үлдэх»
  // гэвэл энэ цэс «шилжиж байна» хэвээр түгжигддэг — эхлээд хадгалуулна
  if (anyDirty() || busyText()) { setStatus(el.googleStatus, LEAVE_FIRST, 'err'); return; }
  const mine = gen;
  const attempt = ++leaving;
  setBusy(true);
  setStatus(el.googleStatus, 'Google руу шилжиж байна…', '');
  try {
    const j = await api('google-start', { meet });
    if (mine !== gen) return;
    if (typeof j.url !== 'string' || !j.url.startsWith(GOOGLE_AUTH_PREFIX)) throw codeErr('server_error');
    location.assign(j.url);   // Google-ийн зөвшөөрлийн дэлгэц → буцаж /admin/?google=…#/consult
    // Шилжилт эхлээгүй бол (хөтөч зогсоосон г.м.) цэсийг түгжээтэй орхихгүй
    setTimeout(() => {
      if (attempt !== leaving || mine !== gen || !busy) return;
      busy = false;
      setStatus(el.googleStatus, NAV_STUCK, 'err');
      paint();
      refocus(button);
    }, NAV_WAIT_MS);
  } catch (e) {
    if (mine !== gen) return;
    busy = false;
    setStatus(el.googleStatus, errMsg(e), 'err');
    paint();
    refocus(button);
  }
}
// Нэмэлт зөвшөөрөл өгсөн байсан бол дахин холбоход түүнийг мөн хүснэ — үгүй бол тэр боломж чимээгүй зогсоно
el.connect.addEventListener('click', () => connect(el.connect, !!(data && data.google && data.google.meetScope === true)));
el.meetConnect.addEventListener('click', () => connect(el.meetConnect, true));
el.disconnect.addEventListener('click', async () => {
  if (busy) return;
  if (!(await dialog({ title: 'Google холболтыг салгах уу?', body: 'Салгасны дараа урилга, захидал илгээгдэхгүй — дахин холбох хүртэл. Google талд өгсөн зөвшөөрөл мөн цуцлагдана.', confirm: 'Салгах', cancel: 'Болих', danger: true }))) return;
  run(el.googleStatus, 'Салгаж байна…', async () => {
    const j = await api('google-disconnect');
    return j.revoked || !j.removed ? 'Google холболтыг салгалаа.' : 'Холболтыг салгалаа. Google талд зөвшөөрөл үлдсэн байж болзошгүй — Google бүртгэлийн «Security → Third-party access»-ээс шалгана уу.';
  }, el.connect);
});
el.inviteForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const fields = [el.mail1, el.mail2];
  const values = fields.map((f) => f.value.trim());
  // 1-р хаяг заавал; 2-р хаягийг бичсэн бол зөв байх ёстой. Алдаатай ЭХНИЙ талбарт фокус тавина
  const bad = fields.filter((f, i) => (i === 0 || values[i]) && !EMAIL_RE.test(values[i]));
  for (const f of fields) markInvalid(f, bad.includes(f));
  if (bad.length) { setStatus(el.inviteStatus, ERR.bad_emails, 'err'); bad[0].focus(); return; }
  const emails = values.filter(Boolean);
  run(el.inviteStatus, 'Урилга илгээж байна…', async () => {
    let j;
    try {
      j = await api('test-invite', { emails, open: el.openTest.checked });
    } catch (err) {
      // Хариу ирээгүй / ойлгомжгүй алдаа: урилга явсан байж болзошгүй — «дахин оролд» гэхийн оронд эхлээд шалгуулна
      err.text = sendErrMsg(err, 'invite');
      throw err;
    }
    const opened = j.open === undefined || j.open === 'ok';
    return { text: inviteResult(j.test && j.test.state) + openResult(j.open), kind: opened ? resultKind(j.test) : 'err' };
  }, el.inviteSend);
});
el.mailForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const email = el.mail3.value.trim();
  markInvalid(el.mail3, !EMAIL_RE.test(email));
  if (!EMAIL_RE.test(email)) { setStatus(el.mailStatus, ERR.bad_emails, 'err'); el.mail3.focus(); return; }
  run(el.mailStatus, 'Захидал илгээж байна…', async () => {
    try {
      await api('test-mail', { email });
    } catch (err) {
      err.text = sendErrMsg(err, 'mail');
      throw err;
    }
    return 'Туршилтын захидал илгээгдлээ. Шуудангаа (Spam хавтсыг ч) шалгана уу.';
  }, el.mailSend);
});
el.tests.addEventListener('click', async (e) => {
  const c = e.target.closest('[data-check]');
  if (c && !busy) {
    const id = c.dataset.check;
    run(el.inviteStatus, 'Шалгаж байна…', async () => { const j = await api('test-check', { id }); return { text: checkResult(j.test, j.early === true), kind: resultKind(j.test, j.early === true) }; }, () => rowButton(id));
    return;
  }
  const b = e.target.closest('[data-cancel]');
  if (!b || busy) return;
  const id = b.dataset.cancel;
  if (!(await dialog({ title: 'Туршилтын урилгыг цуцлах уу?', body: 'Календарийн тэмдэглэл устаж, урилга авсан хаягууд руу «цуцлагдлаа» гэсэн мэдэгдэл очно.', confirm: 'Урилгыг цуцлах', cancel: 'Үлдээх', danger: true }))) return;
  run(el.inviteStatus, 'Цуцалж байна…', async () => { const [text, kind] = cancelResult(await api('test-cancel', { id })); return { text, kind }; }, () => rowButton(id));
});
$('#csCopy').addEventListener('click', async () => {
  const text = el.redirect.textContent;
  if (!text) return;
  if (await copyText(text)) say('Хаягийг хууллаа'); else say('Хуулж чадсангүй — хаягийг гараар сонгож хуулна уу.', { error: true });
});
el.reload.addEventListener('click', async () => {
  if (busy) return;
  if (settings.isDirty() && !(await dialog({ title: 'Хадгалаагүй өөрчлөлтийг хаях уу?', body: '«Тохиргоо» хэсэгт хадгалаагүй өөрчлөлт байна. Дахин ачаалбал алга болж, сүүлд хадгалсан утга гарна.', confirm: 'Хаяад ачаалах', cancel: 'Үргэлжлүүлэн засах', danger: true }))) return;
  loaded = false;
  load(); settings.load(); visits.load();
});
// Google-ийн дэлгэцээс «Буцах» товчоор буцвал хөтөч хуудсыг хадгалсан төлөвөөс нь сэргээдэг — «шилжиж байна» түгжээг тайлна
window.addEventListener('pageshow', (e) => { if (e.persisted && busy) { leaving += 1; busy = false; setStatus(el.googleStatus, '', ''); paint(); } });
$('#csRetry').addEventListener('click', () => load());
