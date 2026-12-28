/* ==========================================================================
   SKIN AID — admin.js (ES module, backoffice-ийн эхлэл)
   Google нэвтрэлт (allowlist) → модулиуд: Захиалга (realtime), Тохиргоо, Нүүр хуудас, Үйлчилгээ/Багц, Эмчилгээний хуудас,
   Messenger AI, Онлайн үзлэг.
   Hash routing (#/bookings …), утсан дээр доод navigation bar, хадгалаагүй өөрчлөлтийн хамгаалалт (ui.js).
   Модулиуд: core.js (Firebase, туслах), ui.js (dialog, snackbar, save bar, алдааны хураангуй), lib.js (цэвэр функц),
   m-bookings.js, m-settings.js, m-home.js, m-catalog.js, m-pages.js, m-messenger.js (+ messenger-lib.js),
   m-consult.js (+ consult-lib.js; цэс рүү ороход л ачаална).
   ========================================================================== */
import { GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut } from 'https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js';
import { auth, ADMIN_EMAILS, $, $$, errText, session, updateTitle } from './core.js?v=2c361933';
import { ICON, clearNotices, dialog, setCurrentView, anyDirty, busyText, leaveBusy, refreshDirty, resetForms } from './ui.js?v=c5fa361e';
import * as contentEditor from './m-content.js?v=0b4d5173';
import * as bookings from './m-bookings.js?v=b3e3c16a';
import * as settings from './m-settings.js?v=ca20a7a2';
import * as home from './m-home.js?v=0226cd38';
import * as catalog from './m-catalog.js?v=35abbd22';
import { renderPages } from './m-pages.js?v=26a525a2';
import * as messenger from './m-messenger.js?v=155f4f45';
import * as consult from './m-consult.js?v=cf16973f';

import { showModuleMenu, resetModuleMenu } from './module-nav.js?v=c3638063';
import * as desk from './m-desk.js?v=2904fec6';

const splash = $('#splash'), gate = $('#gate'), shell = $('#shell'), gateErr = $('#gateErr'), btnLogin = $('#btnLogin');
let gateMessage = '';
let signingIn = false;   // нэвтрэлтийг энэ цонхноос эхлүүлсэн

// Дүрс (inline SVG) — HTML-д data-icon="…"
$$('[data-icon]').forEach((el) => { el.innerHTML = ICON[el.dataset.icon] || ''; });

/* ---------- Нэвтрэлт ---------- */
const showGate = () => {
  splash.hidden = true; shell.hidden = true; gate.hidden = false;
  gateErr.hidden = !gateMessage; gateErr.textContent = gateMessage;
  btnLogin.disabled = false;
};
const isAdminUser = (u) => !!u && !!u.email && u.emailVerified && ADMIN_EMAILS.includes(u.email.toLowerCase());
const refuse = (u) => { gateMessage = `«${u.email || 'энэ бүртгэл'}» хаягт удирдлагын эрх байхгүй. Эрхтэй Google бүртгэлээр нэвтэрнэ үү.`; };

btnLogin.addEventListener('click', async () => {
  gateMessage = ''; gateErr.hidden = true; btnLogin.disabled = true;
  signingIn = true;
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const { user } = await signInWithPopup(auth, provider);
    // Аль хэдийн нэвтэрсэн (эрхгүй) хаягаа дахин сонгов: хэрэглэгч солигдоогүй тул onAuthStateChanged дуудагдахгүй — товч идэвхгүй гацахгүй
    if (signingIn && !isAdminUser(user)) { signingIn = false; refuse(user); showGate(); }
  } catch (e) {
    signingIn = false;
    gateMessage = errText(e); showGate();
  }
});
$$('[data-logout]').forEach((b) => b.addEventListener('click', async () => {
  if (anyDirty() && !(await dialog({ title: 'Хадгалаагүй өөрчлөлт байна', body: 'Гарвал хадгалаагүй өөрчлөлт алга болно.', confirm: 'Хадгалалгүй гарах', cancel: 'Үлдэх', danger: true }))) return;
  const busy = busyText();
  if (busy) {
    if (!(await dialog({ title: 'Ажил дуусаагүй байна', body: busy, confirm: 'Зогсоогоод гарах', cancel: 'Үлдэх', danger: true }))) return;
    await leaveBusy();
  }
  signOut(auth);
}));

onAuthStateChanged(auth, async (user) => {
  if (!user) { teardown(); showGate(); return; }
  const mine = signingIn;
  signingIn = false;
  if (!isAdminUser(user)) {
    refuse(user);
    // Нэвтрэлт хөтчийн бүх цонхонд нэг: өөр цонхонд эмчийн хуудсаа (/admin/online) нээсэн эмчийг эндээс ГАРГАХГҮЙ
    if (mine) await signOut(auth);   // onAuthStateChanged(null) → showGate() gateMessage-тэй
    else { teardown(); showGate(); }
    return;
  }
  session.user = user;
  $('#whoEmail').textContent = user.email;
  $$('[data-logout]').forEach((b) => b.setAttribute('title', `Гарах (${user.email})`));

  splash.hidden = true; gate.hidden = true; shell.hidden = false;
  route();
  bookings.start();
  settings.load();
  home.load();
  renderPages(null);
  catalog.load();
  messenger.load();
  consult.start();
});
function teardown() {
  session.user = null;
  resetModuleMenu();
  desk.reset();
  bookings.teardown();
  messenger.teardown();
  consult.teardown();
  resetForms();   // хадгалах мөр нэвтрэх хуудсан дээр үлдэхгүй, дараагийн нэвтрэлт цэвэр эхэлнэ
  clearNotices();
  updateTitle({ view: '', newCount: 0 });
}

/* ---------- Hash routing: #/bookings, #/settings, #/home, #/catalog, #/pages, #/messenger, #/consult ---------- */
const VIEWS = ['desk', 'bookings', 'settings', 'home', 'catalog', 'pages', 'messenger', 'consult'];
let firstRoute = true;
const viewFromHash = () => { if (location.hash === '#/home/hero') return 'home-hero'; if (location.hash === '#/content') return 'home';   // хуучин «Мэдээлэл засах» холбоос
  const v = (location.hash.match(/^#\/([a-z]+)/) || [])[1]; return VIEWS.includes(v) ? v : (v ? 'bookings' : 'desk'); };
let currentRoute = '';
function route() {
  const view = viewFromHash();
  currentRoute = view;
  desk.route(view === 'desk');
  const navView = view === 'home-hero' ? 'home' : view;
  $$('.view').forEach((s) => { s.hidden = s.id !== 'view-' + view; });
  $$('[data-nav]').forEach((a) => { if (a.dataset.nav === navView) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  const h1 = $(`#view-${view} h1`);
  $('#topTitle').textContent = h1 ? h1.textContent : '';
  updateTitle({ view: h1 ? h1.textContent : '' });
  setCurrentView(view === 'home-hero' ? 'home' : view === 'home' ? 'content' : view);
  if (view === 'home') contentEditor.mount();
  if (view === 'consult') consult.show();   // эхний удаа орохдоо л серверээс төлөв уншина
  if (!firstRoute && h1) {   // цэс сольсон: шинэ хэсгийн гарчиг руу фокус (дэлгэц уншигч, гарын хэрэглэгч)
    h1.tabIndex = -1;
    h1.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  showModuleMenu(navView);
  firstRoute = false;
}
// «#/…» эсвэл хоосон hash (Буцах товчоор /admin/ руу) л цэсийг солино; «#main» гэх мэт бусад hash-ийг үл тооно
window.addEventListener('hashchange', () => {
  const h = location.hash;
  if (!shell.hidden && (h === '' || h === '#' || /^#\//.test(h)) && (viewFromHash() !== currentRoute || currentRoute === 'desk')) route();
});
// Skip link: hash-ийг өөрчлөхгүйгээр үндсэн агуулга руу фокус
$('.skip').addEventListener('click', (e) => { e.preventDefault(); const m = $('#main'); m.focus(); m.scrollIntoView({ block: 'start' }); });

window.addEventListener('beforeunload', (e) => { if (session.user && (anyDirty() || busyText())) { e.preventDefault(); e.returnValue = ''; } });
refreshDirty();
