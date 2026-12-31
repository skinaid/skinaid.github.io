/* ==========================================================================
   SKIN AID — Эмчийн хуудас: www.skinaid.mn/admin/online (мэдэгдлийн захидлаас: …/online#<үзлэгийн дугаар>). Эмч зөвхөн өөрийн үзлэгийг,
   админ бүгдийг харна: хэнд юу гаргахыг СЕРВЕР шийдэж, нээх бүрийг бүртгэнэ (POST /api/consult-doctor, api/_lib/consult/doctor-api.js).
   Хариулт, зураг зөвхөн дэлгэцэнд: хөтчид хадгалахгүй, гарах болон өөр үзлэг рүү шилжихэд арилна. Бүх утга = textContent (XSS хамгаалалт).
   Firestore, App Check, админы бусад модуль энд ачаалагдахгүй. Цэвэр хэсэг: online-lib.js.
   ========================================================================== */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.16.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js';
import { firebaseConfig } from '../assets/js/firebase-config.js?v=feaeafa8';
import { caller, copyText, meetLink, refocus, row, when } from './consult-tools.js?v=fee8ad50';
import { actErr, addHint, append, askDone, ASK_HINTS, askText, dayText, groups, marked, ordered, patientText, photoSets, readErr, renew, rowOf, signInErr, stateNote, tags, timeText } from './online-lib.js?v=4bf3a606';

/** Үүнээс хуучирсан бол хуудас руу буцаж ирэхэд өөрөө шинэчилнэ (үзлэг: Meet-ээс буцаж ирэхэд «Үзлэг хийсэн» нүд гарсан байна) */
const LIST_STALE_MS = 60_000;
const VISIT_STALE_MS = 5 * 60_000;
/** Зэрэг татах зураг */
const AT_ONCE = 3;
/** Үзлэг дууссанаас хойш ийм хугацаанд Meet товч үлдэнэ (хоцорч эхэлсэн үзлэг) */
const MEET_LATE_MS = 3 * 3_600_000;
const TITLE = document.title;

/** Хуудасны элементүүд: id="olPhotoSets" → el.photoSets */
const el = Object.fromEntries([...document.querySelectorAll('[id^="ol"]')].map((n) => [n.id[2].toLowerCase() + n.id.slice(3), n]));
const auth = getAuth(initializeApp(firebaseConfig));
const call = caller('/api/consult-doctor', () => user);

let user = null;
let gateNote = '';     // гаргасны дараа нэвтрэх хуудсанд хэлэх шалтгаан
let list = null;       // жагсаалтын хариу; null = уншаагүй
let listAt = 0;
let visitAt = 0;
let id = '';           // нээлттэй үзлэг; '' = жагсаалт
let inside = false;    // жагсаалтаас орсон: «Жагсаалт» = хөтчийн «Буцах»
let visit = null;
let files = [];        // нээлттэй үзлэгийн зураг, харагдах дарааллаар: { id, url, error, gone, on, box }
let loading = null;    // зураг татаж дуусах амлалт
let busy = false;      // нэг удаад нэг үйлдэл
let gen = 0;           // хуудас солигдсоны дараа ирсэн хариуг хаяна
let zoomed = 0;

const put = (n, text) => { n.textContent = text; n.hidden = !text; };
function status(text, kind = '') { el.status.textContent = text; el.status.className = `status no-print${kind ? ` is-${kind}` : ''}`; }
const button = (cls, text) => { const b = row('button', cls, text); b.type = 'button'; return b; };
const chips = (v) => tags(v).map(([text, kind]) => row('span', `tag tag--${kind}`, text));

/* ---------- Нэвтрэлт ---------- */
function gate(note = '') {
  el.app.hidden = true;
  el.gate.hidden = false;
  el.wait.hidden = true;
  el.gateBox.hidden = false;
  put(el.gateErr, note);
  el.loginText.textContent = note ? 'Дахин нэвтрэх' : 'Google-ээр нэвтрэх';
}
el.login.addEventListener('click', async () => {
  put(el.gateErr, '');
  const google = new GoogleAuthProvider();
  google.setCustomParameters({ prompt: 'select_account' });
  try { await signInWithPopup(auth, google); } catch (e) {
    // Товчийг дахин дарсан: өмнөх цонх нь хаагдаж, шинэ нь нээлттэй байна
    if (!user && e?.code !== 'auth/cancelled-popup-request') gate(signInErr(e?.code));
  }
});
el.logout.addEventListener('click', () => signOut(auth));
el.copy.addEventListener('click', async () => { el.copy.textContent = (await copyText(location.href)) ? 'Хууллаа' : location.origin + location.pathname; });
onAuthStateChanged(auth, (u) => {
  clear();
  user = u;
  if (!u) { gate(gateNote); gateNote = ''; return; }
  el.gate.hidden = true;
  el.app.hidden = false;
  el.who.textContent = u.email || '';
  route(true);
});
/** Нэвтрэлт, эрхийн алдаа бол гаргаж, шалтгааныг нэвтрэх хуудсанд хэлнэ */
function denied(e) {
  const code = e && e.apiCode;
  if (code !== 'forbidden' && code !== 'unauthorized') return false;
  gateNote = code === 'unauthorized' ? 'Нэвтрэлтийн хугацаа дууссан байна. Дахин нэвтэрнэ үү.'
    : `«${user.email}» хаяг эмчийн жагсаалтад алга. Бүртгүүлсэн хаягаараа нэвтрэх эсвэл эмнэлгийн админд энэ хаягаа нэмүүлнэ үү.`;
  signOut(auth);
  return true;
}

/* ---------- Хуудас солих ---------- */
/** Хариулт, зургийг дэлгэц, санах ойгоос арилгана */
function wipeAnswers() {
  for (const f of files) if (f.url) URL.revokeObjectURL(f.url);
  files = [];
  for (const d of [el.ask, el.zoom]) if (d.open) d.close();
  el.zoomImg.removeAttribute('src');
  el.askNote.value = '';
  el.log.open = false;
  el.paper.textContent = '';
  for (const n of [el.markList, el.photoSets, el.answers, el.logList]) n.replaceChildren();
}
/** …үзлэгийн бусад мэдээллийг ч */
function wipe() {
  visit = null;
  wipeAnswers();
  document.title = TITLE;
  for (const n of [el.name, el.time, el.patient, el.doctor, el.asked]) n.textContent = '';
  for (const n of [el.tags, el.acts]) n.replaceChildren();
}
function leave() { gen += 1; busy = false; wipe(); status(''); }
function clear() {
  leave();
  id = ''; inside = false; list = null; listAt = 0;
  for (const n of [el.ahead, el.past]) n.replaceChildren();
  el.pastBox.open = false;
  el.who.textContent = '';
}
function route(first = false) {
  const from = id;
  leave();
  id = (/^#([0-9a-f-]{36})$/i.exec(location.hash) || [])[1] || '';
  el.list.hidden = Boolean(id);
  el.visit.hidden = !id;
  if (!first) window.scrollTo(0, 0);
  if (id) {
    readVisit();
    if (!first) el.name.focus({ preventScroll: true });
    return;
  }
  inside = false;
  paintList();
  if (!list || Date.now() - listAt > LIST_STALE_MS) readList();
  // Буцаж ирэхэд үзэж байсан мөр дээрээ
  if (!first) (cardOf(`#${from}`) || el.listH).focus();
}
window.addEventListener('hashchange', () => { if (user) route(); });
function fresh() {
  if (!user || document.hidden || busy) return;
  if (!id) { if (Date.now() - listAt > LIST_STALE_MS) readList(); } else if (visit && Date.now() - visitAt > VISIT_STALE_MS) readVisit();
}
document.addEventListener('visibilitychange', fresh);
window.addEventListener('pageshow', (e) => { if (e.persisted) fresh(); });

/* ---------- Жагсаалт ---------- */
const cardOf = (href) => [...el.list.querySelectorAll('a.card')].find((a) => a.getAttribute('href') === href);
function cardEl(v) {
  const a = row('a', `card${v.form && v.form.urgent && !v.doneAt ? ' card--red' : ''}`);
  a.href = `#${v.id}`;
  const who = row('span', 'card__who');
  who.append(row('strong', '', v.name || 'Нэргүй'));
  if (list.who.admin && v.doctor) who.append(row('small', '', `Эмч: ${v.doctor}`));
  const marks = row('span', 'tags');
  marks.append(...chips(v));
  a.append(row('span', 'card__time', timeText(v.startMs)), who, marks);
  return a;
}
const daysEl = (rows) => groups(rows, Date.now()).map((g) => { const s = row('section', 'day'); s.append(row('h2', '', g.title), ...g.rows.map(cardEl)); return s; });
function paintList(error = '') {
  const held = document.activeElement && el.list.contains(document.activeElement) ? document.activeElement.getAttribute('href') : '';
  el.listErr.hidden = !error;
  el.listErrText.textContent = error;
  put(el.listMsg, list ? (list.ahead.length ? '' : 'Ирэх онлайн үзлэг алга.') : error ? '' : 'Ачаалж байна…');
  el.ahead.replaceChildren(...(list ? daysEl(list.ahead) : []));
  el.past.replaceChildren(...(list ? daysEl(list.past) : []));
  el.pastBox.hidden = !(list && (list.past.length || list.next));
  el.pastH.textContent = `Өнгөрсөн үзлэг${list && list.past.length ? ` (${list.past.length}${list.next ? '+' : ''})` : ''}`;
  el.more.hidden = !(list && list.next);
  put(el.moreErr, '');
  if (held) (cardOf(held) || el.listH).focus({ preventScroll: true });
}
async function readList() {
  const mine = ++gen;
  el.listReload.disabled = true;
  let error = '';
  try {
    const j = await call('list');
    if (mine === gen) { list = renew(list, j); listAt = Date.now(); }
  } catch (e) {
    if (mine !== gen || denied(e)) return;
    error = `Жагсаалтыг уншиж чадсангүй. ${readErr(e)}`;
  } finally { el.listReload.disabled = false; }
  if (mine === gen) paintList(error);
}
/** «Өмнөх үзлэгүүд»: өнгөрсөн жагсаалтын дараагийн хуудас. Энэ эмчийн үзлэггүй хуудсыг алгасна (сервер бүх эмчийнхээс шүүдэг) */
el.more.addEventListener('click', async () => {
  const mine = gen;
  const n = list.past.length;
  let error = '';
  el.more.disabled = true;
  el.more.textContent = 'Ачаалж байна…';
  try {
    do {
      const j = await call('list', { before: list.next });
      if (mine !== gen) return;
      list = { ...list, past: append(list.past, j.past), next: j.next };
    } while (list.past.length === n && list.next);
  } catch (e) {
    if (mine !== gen || denied(e)) return;
    error = `Уншиж чадсангүй. ${readErr(e)}`;
  } finally { el.more.disabled = false; el.more.textContent = 'Өмнөх үзлэгүүд'; }
  paintList();
  put(el.moreErr, error);
  // Шинээр нэмэгдсэн эхний мөр дээр; нэмэгдээгүй, товч нь ч арилсан бол жагсаалтын гарчиг дээр
  refocus(list.past[n] ? cardOf(`#${list.past[n].id}`) : list.next ? el.more : el.pastH);
});
el.listReload.addEventListener('click', async () => { await readList(); refocus(el.listReload); });
el.listRetry.addEventListener('click', async () => { await readList(); refocus(el.listErr.hidden ? el.listH : el.listRetry); });
el.list.addEventListener('click', (e) => { if (e.target.closest('a.card') && !e.metaKey && !e.ctrlKey && !e.shiftKey) inside = true; });

/* ---------- Нэг үзлэг ---------- */
/** Нээхэд болон «Шинэчлэх»-эд: шинэ хариу ирэх хүртэл өмнөх нь харагдсаар байна */
async function readVisit() {
  const mine = ++gen;
  busy = false;
  status(visit ? 'Шинэчилж байна…' : '');
  paintVisit();
  let error = '';
  try {
    const j = await call('visit', { id });
    if (mine !== gen) return;
    accept(j.visit);
  } catch (e) {
    if (mine !== gen || denied(e)) return;
    error = failed(e, readErr);
  }
  status('');
  paintVisit(error);
  load();
}
/** Алдааны бичвэр. Энэ хооронд эрхээ алдсан бол (эмч солигдсон, устсан) хариулт, зургийг дэлгэцэнд үлдээхгүй */
function failed(e, text) {
  if (e && e.apiCode === 'not_found') {
    wipe();
    if (list) { for (const k of ['ahead', 'past']) list[k] = list[k].filter((r) => r.id !== id); paintList(); }
    listAt = 0;
  }
  return text(e);
}
/** Серверийн шинэ байдал: татсан зургаа дахин татахгүй; жагсаалтын мөрийг мөн шинэчилнэ */
function accept(v) {
  const had = new Map(files.map((f) => [f.id, f]));
  visit = v;
  visitAt = Date.now();
  files = photoSets(v.photos, when).flatMap((s) => s.photos).map((p) => had.get(p.id) || { id: p.id, url: '', error: '', gone: false, on: false, box: null });
  for (const f of had.values()) if (f.url && !files.includes(f)) URL.revokeObjectURL(f.url);
  if (list) for (const k of ['ahead', 'past']) list[k] = list[k].map((r) => (r.id === v.id ? rowOf(v) : r));
}
function paintVisit(error = '') {
  const v = visit;
  const brief = v || (list && [...list.ahead, ...list.past].find((r) => r.id === id));
  el.name.textContent = brief ? brief.name || 'Нэргүй' : 'Онлайн үзлэг';
  el.time.textContent = brief ? `${dayText(brief.startMs)} · ${timeText(brief.startMs)}–${timeText(brief.endMs)}` : error ? '' : 'Ачаалж байна…';
  el.patient.textContent = v ? patientText(v.patient) : '';
  el.doctor.textContent = brief && brief.doctor ? `Эмч: ${brief.doctor}` : '';
  el.tags.replaceChildren(...(brief ? chips(brief) : []));
  el.err.hidden = !error;
  el.errText.textContent = error;
  const got = Boolean(v && v.form);
  el.print.hidden = !got;
  el.body.hidden = !got;
  put(el.note, !v ? '' : stateNote(v) || (got ? '' : v.quiet ? 'Үйлчлүүлэгчийн хариулт, зургийг устгасан байна.' : v.noForm ? 'Энэ үзлэгт асуумж явуулаагүй.' : v.endMs < Date.now() ? 'Энэ үзлэгт асуумж ирээгүй.' : `Асуумж хараахан ирээгүй байна.${v.sample ? '' : ' Ирмэгц эмчид и-мэйлээр мэдэгдэнэ.'}`));
  el.log.hidden = !(got && v.log && v.log.length);
  paintActs();
  if (!got) { wipeAnswers(); return; }   // хариулт нь энэ хооронд устсан: далдлахын оронд арилгана
  el.paper.textContent = `Үзлэг: ${when(v.startMs)}. Асуумж ирсэн: ${when(v.form.at)}.`;
  const hits = marked(v.rows);
  el.marks.hidden = !hits.length;
  el.marks.classList.toggle('box--red', v.form.urgent);
  el.marksH.textContent = v.form.urgent ? 'Яаралтай шинж тэмдэглэсэн' : 'Анхаарах хариулт';
  el.call.hidden = !v.form.urgent || Boolean(v.doneAt);
  el.markList.replaceChildren(...hits.map((r) => { const li = row('li'); li.append(row('small', '', r.q), row('strong', '', r.a.join('; '))); return li; }));
  paintPhotos();
  el.answers.replaceChildren(...ordered(v.rows).map(stepEl));
  el.logList.replaceChildren(...(v.log || []).map((x) => row('li', '', `${when(x.at)} · ${x.who}`)));
}
/** Товчнууд, зураг дахин хүссэн байдал: үйлдлийн явцад дангаараа шинэчлэгдэнэ */
function paintActs() {
  const v = visit;
  const kids = [];
  const meet = v && v.state === 'booked' && v.endMs + MEET_LATE_MS > Date.now() ? meetLink(v.meet, 'Google Meet нээх', 'btn btn--main') : null;
  if (meet) kids.push(meet);
  if (v && (v.can.done || (v.doneAt && v.state === 'booked'))) {
    const box = row('label', 'check');
    const input = row('input');
    Object.assign(input, { type: 'checkbox', id: 'olDone', checked: Boolean(v.doneAt), disabled: busy });
    input.addEventListener('change', () => act('done', { on: input.checked }, (x) => (x.doneAt ? 'Үзлэг хийсэн гэж тэмдэглэлээ.' : 'Тэмдэглэгээг арилгалаа.'), () => document.getElementById('olDone')));
    box.append(input, 'Үзлэг хийсэн');
    kids.push(box);
  }
  el.acts.replaceChildren(...kids);
  el.askOpen.hidden = !(v && v.can.ask);
  el.askOpen.disabled = busy;
  put(el.asked, askText(v && v.ask, when));
}
function stepEl(s) {
  const box = row('section', 'box');
  const dl = row('dl', 'qa');
  for (const r of s.rows.filter((x) => x.a.length)) {
    const line = row('div', r.mark ? 'is-mark' : '');
    const dd = row('dd', '', r.a.length > 1 ? undefined : r.a[0]);
    if (r.a.length > 1) { const ul = row('ul'); ul.append(...r.a.map((x) => row('li', '', x))); dd.append(ul); }
    line.append(row('dt', '', r.q), dd);
    dl.append(line);
  }
  box.append(row('h2', '', s.title), dl);
  // Заавал биш асуултыг алгассан нь эмчид харагдана, гэхдээ хариултуудаа бүрхэхгүй
  const skipped = s.rows.filter((x) => !x.a.length).map((x) => x.q);
  if (skipped.length) box.append(row('p', 'skipped', `Хариулаагүй: ${skipped.join(' ')}`));
  return box;
}
/** «Үзлэг хийсэн», «Зураг дахин хүсэх» → амжилттай эсэх. done = шинэ байдлаас амжилтын өгүүлбэр гаргана */
async function act(action, more, done, back) {
  if (busy) return false;
  const mine = gen;
  busy = true;
  status('Хадгалж байна…');
  paintActs();
  let error = '';
  try {
    const j = await call(action, { id, ...more });
    if (mine !== gen) return false;
    accept(j.visit);
  } catch (e) {
    if (mine !== gen || denied(e)) return false;
    error = failed(e, actErr);
  }
  busy = false;
  status(visit ? error || done(visit) : '', error ? 'err' : 'ok');
  paintVisit(visit ? '' : error);
  load();
  refocus(back);
  return !error;
}
el.back.addEventListener('click', () => {
  if (inside) { history.back(); return; }
  history.replaceState(null, '', location.pathname);
  route();
});
for (const b of [el.reload, el.retry]) b.addEventListener('click', async () => { await readVisit(); refocus(el.err.hidden ? el.reload : el.retry); });

/* ---------- Зураг ---------- */
function paintPhotos() {
  const byId = new Map(files.map((f) => [f.id, f]));
  el.photosH.textContent = files.length ? `Зураг (${files.length})` : 'Зураг';
  el.photoSets.replaceChildren(...(files.length ? photoSets(visit.photos, when).flatMap((s) => {
    const grid = row('div', 'shots');
    grid.append(...s.photos.map((p) => shotEl(byId.get(p.id))));
    return s.title ? [row('h3', '', s.title), grid] : [grid];
  }) : [row('p', 'hint', 'Зураг оруулаагүй: асуудал нь нууц эрхтэн орчимд гэж тэмдэглэсэн. Ийм зургийг онлайнаар авдаггүй — видео дуудлагаар ярилцаж, шаардлагатай бол эмнэлэгт үзнэ.')]));
}
/** Зураг бүр нэг товч: дарахад томорно; татагдаагүй бол дахин татна */
function shotEl(f) {
  f.box = button('shot', '');
  f.box.addEventListener('click', (e) => {
    if (f.url) zoom(files.indexOf(f), e.detail > 0);
    else if (f.error && !f.gone) { f.error = ''; loading = Promise.all([loading, loadOne(f)]); }
  });
  paintShot(f);
  return f.box;
}
function paintShot(f) {
  f.box.className = `shot${f.url ? '' : f.gone ? ' is-gone' : f.error ? ' is-bad' : ' is-wait'}`;
  if (!f.url) { f.box.replaceChildren(row('span', '', f.error || 'Ачаалж байна…')); return; }
  const img = row('img');
  img.alt = `${files.indexOf(f) + 1}-р зураг, дарж томруулна`;
  img.addEventListener('error', () => {
    if (!files.includes(f)) return;
    URL.revokeObjectURL(f.url);
    Object.assign(f, { url: '', error: 'Зураг нээгдсэнгүй. Дахин ачаалах' });
    paintShot(f);
  }, { once: true });
  img.src = f.url;
  f.box.replaceChildren(img);
}
async function loadOne(f) {
  f.on = true;
  paintShot(f);
  try {
    const blob = await call('photo', { id, photo: f.id }, true);
    if (!files.includes(f)) return;
    f.url = URL.createObjectURL(blob);
  } catch (e) {
    if (!files.includes(f) || denied(e)) return;
    f.gone = e.apiCode === 'photo_gone';
    f.error = f.gone ? readErr(e) : 'Ачаалагдсангүй. Дахин ачаалах';
  } finally { f.on = false; }
  paintShot(f);
  if (el.zoom.open && files[zoomed] === f) paintZoom();
}
/** Татагдаагүй зургуудыг цөөхнөөр нь зэрэг татна */
function load() {
  const mine = gen;
  const wait = files.filter((f) => !f.url && !f.error && !f.on);
  loading = Promise.all([loading, ...Array.from({ length: AT_ONCE }, async () => { while (wait.length && mine === gen) await loadOne(wait.shift()); })]);
}

/* ---------- Томоор үзэх ---------- */
function paintZoom() {
  const f = files[zoomed];
  el.zoomView.classList.remove('is-full');
  el.zoomN.textContent = `Зураг ${zoomed + 1} / ${files.length}`;
  if (f.url) el.zoomImg.src = f.url; else el.zoomImg.removeAttribute('src');
  el.zoomImg.alt = f.url ? `${zoomed + 1}-р зураг` : 'Энэ зураг татагдаагүй байна';
  for (const b of [el.zoomPrev, el.zoomNext]) b.hidden = files.length < 2;
}
/** Хуруу, хулганаар нээхэд Safari эхний товчийг хүрээлдэг: фокусыг дугаар дээр тавина. Гараар нээхэд хөтчийнхөөрөө */
function zoom(n, tapped) { zoomed = n; paintZoom(); el.zoom.showModal(); if (tapped) el.zoomN.focus(); }
const turn = (step) => { zoomed = (zoomed + step + files.length) % files.length; paintZoom(); };
el.zoomPrev.addEventListener('click', () => turn(-1));
el.zoomNext.addEventListener('click', () => turn(1));
el.zoomClose.addEventListener('click', () => el.zoom.close());
el.zoom.addEventListener('close', () => el.zoomImg.removeAttribute('src'));
el.zoom.addEventListener('keydown', (e) => { if (files.length > 1 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); turn(e.key === 'ArrowLeft' ? -1 : 1); } });
// Дарахад жинхэнэ хэмжээгээр нь, дарсан цэг нь голд; дахин дарахад багтаана
el.zoomImg.addEventListener('click', (e) => {
  const [img, box] = [el.zoomImg, el.zoomView];
  const r = img.getBoundingClientRect();
  const [x, y] = [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  if (box.classList.toggle('is-full')) box.scrollTo(x * img.offsetWidth - box.clientWidth / 2, y * img.offsetHeight - box.clientHeight / 2);
});
let touch = null;
el.zoomView.addEventListener('touchstart', (e) => { touch = e.touches.length === 1 ? [e.touches[0].clientX, e.touches[0].clientY] : null; }, { passive: true });
el.zoomView.addEventListener('touchend', (e) => {
  const one = touch && e.changedTouches[0];
  const [dx, dy] = one ? [one.clientX - touch[0], one.clientY - touch[1]] : [0, 0];
  touch = null;
  // Томруулсан үед хуруугаар зөөж байгаа нь дараагийн зураг руу шилжүүлэхгүй
  if (files.length > 1 && Math.abs(dx) > 60 && Math.abs(dy) < 60 && !el.zoomView.classList.contains('is-full') && (window.visualViewport?.scale ?? 1) < 1.05) turn(dx > 0 ? -1 : 1);
}, { passive: true });

/* ---------- Зураг дахин хүсэх ---------- */
el.askHints.append(...ASK_HINTS.map((text) => { const b = button('hint-btn', text); b.addEventListener('click', () => { el.askNote.value = addHint(el.askNote.value, text, el.askNote.maxLength); }); return b; }));
el.askOpen.addEventListener('click', () => {
  el.askHow.textContent = `${visit.sample ? 'Туршилтын үзлэгт захидал явахгүй.' : 'Үйлчлүүлэгчид захидал очно.'} Тайлбар нь ${visit.sample ? '' : 'захидалд биш, '}асуумжийн хуудсанд нь харагдана.`;
  el.ask.showModal();
  // Утсан дээр гар нь шууд гарч ирэхгүй
  (window.matchMedia('(pointer: coarse)').matches ? el.askH : el.askNote).focus();
});
el.askCancel.addEventListener('click', () => el.ask.close());
el.askForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const note = el.askNote.value;
  el.ask.close();
  // Бүтэлгүйтвэл бичсэн тайлбар нь цонхондоо үлдэнэ
  if (await act('ask', { note }, askDone, () => (el.askOpen.hidden ? el.photosH : el.askOpen))) el.askNote.value = '';
});

/* ---------- Хэвлэх ---------- */
el.print.addEventListener('click', async () => {
  const mine = gen;
  el.print.disabled = true;
  status('Зургуудыг бэлдэж байна…');
  await loading;
  await Promise.all([...el.photoSets.querySelectorAll('img')].map((n) => n.decode?.().catch(() => {})));
  el.print.disabled = false;
  if (mine !== gen) return;
  const missing = files.filter((f) => !f.url).length;
  status(missing ? `${missing} зураг татагдаагүй тул хэвлэсэн хуудсанд орохгүй.` : '', 'err');
  // PDF-ийн нэр = хуудасны гарчиг; хэвлэж дуусмагц үйлчлүүлэгчийн нэрийг гарчгаас авна
  window.addEventListener('afterprint', () => { document.title = TITLE; }, { once: true });
  document.title = `Онлайн үзлэг ${visit.patient?.name || visit.name} ${when(visit.startMs).slice(0, 10)}`;
  window.print();
});
