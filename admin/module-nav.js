// Хажуугийн цэс — os.ubbeauty.mn-ийн sidebar-ын бүтэц, ажиллагаа (эх: UB Beauty-ийн sidebar.tsx, nav-list.tsx, mobile-tab-bar.tsx).
// Модуль бүр нэг мөр; тухайн модулийн хэсэг, шүүлт, таб нь доор нь задарна (нэг л бүлэг нээлттэй). Хаалттай бүлэг дээр хулгана
// аваачихад хэсгүүд нь хажууд картаар гарна. Утсан дээр (768px-ээс доош): доод табын мөр (эхний 4 модуль) + «Цэс» цонх.
//
// ШИНЭ МОДУЛЬ НЭМЭХ — зөвхөн index.html, энд код бичих шаардлагагүй:
//   1. #moduleRail дотор:  <a href="#/x" data-nav="x"><span class="nav__ic" data-icon="дүрс"></span><span class="nav__label">Нэр</span>
//                          <span class="nav__short" aria-hidden="true">Товч нэр</span><span class="nav__dirty sr-only"></span></a>
//   2. (заавал биш) #moduleMenu дотор:  <nav data-sections="x" aria-label="…"> … </nav> — дотор нь
//      <a href="#/x/…" data-ic="дүрс">Нэр</a> эсвэл <button type="button" data-jump="гарчгийнId" data-ic="дүрс">Нэр</button>.
//   Дүрсний нэрс: nav-icons.js (data-ic заагаагүй бол анхдагч дүрс). Мөр, сум, хажуугийн карт, утасны таб/цэс эндээс автоматаар үүснэ.
//   Хуудсан дээрх өөрийн шүүлт/табыг цэсэнд гаргах бол доорх TOOLS-д нэмнэ (жишээ: «Захиалга»-ын шүүлт).
import { $, $$ } from './core.js?v=2c361933';
import { navIcon, hasNavIcon, ICON_ALIAS } from './nav-icons.js?v=c069ba30';

const shell = $('#shell');
const side = $('.side');
const rail = $('#moduleRail');
const store = $('#moduleMenu');
const account = $('#workspaceAccount');
const toggle = $('#sideToggle');
const phone = matchMedia('(max-width: 767.98px)');
const still = matchMedia('(prefers-reduced-motion: reduce)');
// Хуудсан дээрх хэрэгсэл: модулийн бүлэг нээлттэй үед цэс рүү зөөгдөнө, хаалттай/хураасан/утсан дээр хуудсандаа буцна.
const TOOLS = { desk: '#deskNav', bookings: '#bkChips', messenger: '#msTabs' };
const STORE_KEY = 'skinaid.sidebar.collapsed';
const ON = '[aria-current], [aria-selected="true"], [aria-pressed="true"]';
const FOLD_MS = 300;   // дэд жагсаалтын хураагдах хөдөлгөөн (admin.css .nav-sub)
const HOLD_MS = 8000;  // хэсэг рүү үсэрсний дараа гарчгийг байранд нь барих дээд хугацаа (holdAt)
const HOLD_ENDS = ['pointerdown', 'wheel', 'keydown', 'touchstart'];   // хэрэглэгч өөрөө гүйлгэх, дарах → барихаа болино

const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const readCollapsed = () => { try { return localStorage.getItem(STORE_KEY) === '1'; } catch { return false; } };

const mods = new Map();        // модулийн нэр → { name, label, link, sec, list, tool, slot, sub, box, fly, timer }
let moduleName = '';           // одоо үзэж буй модуль
let folded = false;            // одоогийн модулийн бүлгийг гараар хураасан (модуль солигдоход цуцлагдана)
let collapsed = readCollapsed();
let focusMenuOnRoute = false;
let pending = null;            // { name, i } — өөр модулийн хэсэг дээр дарсан: чиглүүлэгч модулийг солисны дараа гүйцээнэ

/* ---------- Угсрах: HTML-ийн холбоос, жагсаалтаас бүлгүүдийг үүсгэнэ ---------- */
function paintIcon(span) {
  const name = span.dataset.ic || ICON_ALIAS[span.dataset.icon] || span.dataset.icon;
  if (!hasNavIcon(name)) return false;   // сангийн бус нэр: admin.js өөрийн ICON-оос зурна
  span.innerHTML = navIcon(name);
  span.removeAttribute('data-icon');
  return true;
}
const partEls = (mod) => [mod.tool, mod.list].filter(Boolean).flatMap((box) => $$('a, button', box));
const textOf = (item) => ($('.nav__text', item) || item).textContent.trim();
/** Хэсгийн мөрүүдэд дүрс, нэрийн хайрцаг нэмнэ (нэг удаа). Хуудсан дээр буцахад дүрс нь CSS-ээр нуугдана. */
function decorate(mod) {
  for (const item of partEls(mod)) {
    if (item.classList.contains('nav-item')) continue;
    item.classList.add('nav-item');
    for (const node of [...item.childNodes]) {
      if (node.nodeType !== 3 || !node.textContent.trim()) continue;
      const text = el('<span class="nav__text"></span>');
      text.textContent = node.textContent.trim();
      node.replaceWith(text);
    }
    item.prepend(el(`<span class="nav__ic">${navIcon(item.dataset.ic)}</span>`));
  }
}

for (const link of $$('a[data-nav]', rail)) {
  const name = link.dataset.nav;
  const mod = { name, label: $('.nav__label', link).textContent.trim(), link, sec: el('<div class="nav-sec"></div>'),
    list: $(`nav[data-sections="${name}"]`, store), tool: TOOLS[name] ? $(TOOLS[name]) : null, slot: null, sub: null, box: null, fly: null, timer: 0 };
  mod.sec.dataset.sec = name;
  // Хуучин бүлгийн гарчиг («Вэбсайт», «Удирдлага») = хураасан үед дээр нь нимгэн зураас
  if (mods.size && link.previousElementSibling?.classList.contains('nav__group')) mod.sec.classList.add('nav-sec--cut');
  link.before(mod.sec);
  mod.sec.append(link);
  link.classList.add('nav-row');
  paintIcon($('.nav__ic', link));
  if (mod.list || mod.tool) {
    const id = `navSub-${name}`;
    link.insertBefore(el(`<span class="nav__chev" aria-hidden="true">${navIcon('chevron-down')}</span>`), $('.nav__dirty', link));
    link.setAttribute('aria-controls', id);
    link.setAttribute('aria-expanded', 'false');
    // Хажуугийн карт: хулганаар хүрэх хуулбар — гар, дэлгэц уншигч бүлгийн мөрөөр бүтнээр нь хүрдэг тул a11y модноос хасна
    mod.fly = el('<div class="nav-fly" aria-hidden="true"><div class="nav-fly__card"><p class="nav-fly__title"></p><div class="nav-fly__list"></div></div></div>');
    $('.nav-fly__title', mod.fly).textContent = mod.label;
    mod.sub = el(`<div class="nav-sub" id="${id}"><div class="nav-sub__in"></div></div>`);
    mod.box = mod.sub.firstElementChild;
    mod.sec.append(mod.fly, mod.sub);
    if (mod.list) { mod.box.append(mod.list); mod.list.hidden = false; decorate(mod); }
    if (mod.tool) { mod.slot = document.createComment(mod.tool.id); mod.tool.before(mod.slot); }
    mod.sec.addEventListener('pointerenter', () => { if (!mod.sec.classList.contains('is-open')) fillFly(mod); });
  }
  mods.set(name, mod);
}

/* ---------- Хуулбар мөр (хажуугийн карт, утасны «Цэс») ---------- */
function copies(mod, cls, hiddenTree) {
  if (mod.tool) decorate(mod);
  return partEls(mod).map((orig, i) => {
    const href = orig.matches('a[href]') ? orig.getAttribute('href') : '';
    const c = el(href ? '<a></a>' : '<button type="button"></button>');
    if (href) c.setAttribute('href', href);
    c.className = cls;
    c.dataset.mod = mod.name;
    c.dataset.part = String(i);
    if (mod.name === moduleName && orig.matches(ON)) { c.classList.add('is-active'); if (!hiddenTree) c.setAttribute('aria-current', 'true'); }
    if (hiddenTree) c.tabIndex = -1;
    c.append(el(`<span class="nav__ic">${navIcon(orig.dataset.ic)}</span>`), el('<span class="nav__text"></span>'));
    c.children[1].textContent = c.title = textOf(orig);
    const n = $('[data-n]', orig)?.textContent.trim();
    if (n) { const num = el(`<span class="${orig.hasAttribute('data-badge') ? 'nav__badge' : 'nav__num'}"></span>`); num.textContent = orig.hasAttribute('data-badge') ? n : `(${n})`; c.append(num); }
    return c;
  });
}
function fillFly(mod) { $('.nav-fly__list', mod.fly).replaceChildren(...copies(mod, 'nav-item', true)); }

/* ---------- Хэсэг рүү үсрэх ---------- */
// Үсэрсний дараа хуудас өгөгдлөө ачаалж дуусвал (өөр модулиас сонгосон хэсэг, эсвэл өгөгдлөө анх ороход л уншдаг модуль)
// агуулга нь нэмэгдэж, зорьсон гарчиг гулсдаг — заримдаа дэлгэцээс гардаг. Тиймээс хуудасны өндөр өөрчлөгдөх бүрд гарчгийг
// дахин байрлуулна. Хэрэглэгч өөрөө гүйлгэх, дарах, товч дарах, өөр хэсэг / модуль сонгох, эсвэл HOLD_MS өнгөрөхөд зогсоно.
let dropHold = null;
function releaseHold() {
  if (!dropHold) return;
  dropHold();
  dropHold = null;
}
function holdAt(heading) {
  releaseHold();
  if (typeof ResizeObserver !== 'function') return;
  const box = heading.closest('.view') || document.body;
  let height = box.getBoundingClientRect().height;   // суурь өндрийг одоо авна: ажиглагчийн эхний мэдэгдлээс өмнөх өөрчлөлт ч баригдана
  const watcher = new ResizeObserver(() => {
    const now = box.getBoundingClientRect().height;
    if (Math.abs(now - height) < 1) return;
    height = now;
    if (heading.getClientRects().length) heading.scrollIntoView({ block: 'start' }); else releaseHold();   // хуудас нь нуугдсан
  });
  watcher.observe(box);
  const timer = setTimeout(releaseHold, HOLD_MS);
  const opts = { capture: true, passive: true };
  for (const type of HOLD_ENDS) document.addEventListener(type, releaseHold, opts);
  dropHold = () => {
    watcher.disconnect();
    clearTimeout(timer);
    for (const type of HOLD_ENDS) document.removeEventListener(type, releaseHold, opts);
  };
}
function jump(item) {
  for (const other of $$('[data-jump][aria-current]', rail)) other.removeAttribute('aria-current');
  item.setAttribute('aria-current', 'location');
  const target = document.getElementById(item.dataset.jump);
  if (!target) return;
  if (target.tagName === 'DETAILS') target.open = true;
  const heading = target.tagName === 'DETAILS' ? $('summary', target) : target;
  heading.focus({ preventScroll: true });
  heading.scrollIntoView({ block: 'start' });
  holdAt(heading);
}
/** Хуулбар дээр дарсныг жинхэнэ хэсэг дээр гүйцээнэ */
function runPart(mod, i) {
  const orig = partEls(mod)[i];
  if (!orig) return;
  if (orig.dataset.jump) { jump(orig); return; }
  orig.click();
  if (!orig.getClientRects().length) { mod.link.focus({ preventScroll: true }); return; }
  orig.focus({ preventScroll: true });
  // Хуудсан дээрээ байгаа шүүлт (утас, хураасан цэс) дэлгэцээс гарсан эсвэл доод хагаст үлдсэн бол жагсаалттай нь хамт дээш авчирна
  if (rail.contains(orig)) return;
  const top = orig.getBoundingClientRect().top;
  if (top < ($('.workspace-bar')?.offsetHeight || 0) || top > innerHeight / 2) orig.scrollIntoView({ block: 'start' });
}
function activate(copy, e) {
  if (copy.tagName === 'A') return;   // жинхэнэ холбоос: хөтөч өөрөө шилжинэ
  e.preventDefault();
  const mod = mods.get(copy.dataset.mod);
  const i = Number(copy.dataset.part);
  if (mod.name === moduleName) runPart(mod, i);
  else if (location.hash === mod.link.hash) runPart(mod, i);
  else { pending = { name: mod.name, i }; location.hash = mod.link.hash; }
}

/* ---------- Утас: доод табын мөр + «Цэс» цонх ---------- */
const all = [...mods.values()];
const primary = all.length <= 5 ? all : all.slice(0, 4);   // UB: 5 хүртэл бол бүгд таб, олон бол эхний 4 + «Цэс»
const tabbar = el('<nav class="tabbar" aria-label="Үндсэн цэс"><div class="tabbar__in"></div></nav>');
const tabOf = new Map();
for (const mod of primary) {
  const src = $('.nav__ic', mod.link);
  const tab = el('<a class="tab"><span class="tab__ic"><span class="tab__badge" aria-hidden="true" hidden></span></span><span class="sr-only"></span>' +
    '<span class="tab__label" aria-hidden="true"></span><span class="tab__n sr-only"></span><span class="nav__dirty sr-only"></span></a>');
  tab.setAttribute('href', mod.link.getAttribute('href'));
  tab.dataset.nav = mod.name;
  if (mod.link.dataset.navAlso) tab.dataset.navAlso = mod.link.dataset.navAlso;
  const ic = el('<span class="tab__glyph"></span>');
  if (src.dataset.icon) ic.dataset.icon = src.dataset.icon; else ic.innerHTML = src.innerHTML;   // data-icon-ыг admin.js дүүргэнэ
  $('.tab__ic', tab).prepend(ic);
  tab.children[1].textContent = mod.label;
  $('.tab__label', tab).textContent = ($('.nav__short', mod.link)?.textContent || mod.label).trim();
  tabOf.set(mod.name, tab);
  tabbar.firstElementChild.append(tab);
}
const moreTab = all.length > primary.length
  ? el(`<button class="tab" type="button" aria-haspopup="dialog" aria-expanded="false"><span class="tab__ic">${navIcon('menu')}<span class="tab__dot" aria-hidden="true" hidden></span></span><span class="tab__label">Цэс</span><span class="tab__n sr-only"></span></button>`)
  : null;
if (moreTab) tabbar.firstElementChild.append(moreTab);
const sheet = el(`<dialog class="navsheet" aria-label="Бүх цэс"><div class="navsheet__backdrop" data-close></div><div class="navsheet__panel">
  <div class="navsheet__head"><p class="navsheet__title">Цэс</p><button class="navsheet__close" type="button" aria-label="Цэсийг хаах" data-close>${navIcon('x')}</button></div>
  <div class="navsheet__body"></div></div></dialog>`);
shell.append(tabbar, sheet);

const countOf = (mod) => { const c = $('.count', mod.link); return c && c.classList.contains('is-on') ? Number($('[data-n]', c)?.textContent) || 0 : 0; };
/** Табын тоо, «Цэс»-ийн цэг (табд ороогүй модулийн шинэ зүйл, хадгалаагүй өөрчлөлт) */
function paintTabs() {
  for (const mod of primary) {
    const tab = tabOf.get(mod.name);
    const n = countOf(mod);
    const badge = $('.tab__badge', tab);
    badge.hidden = !n;
    badge.textContent = n > 99 ? '99+' : String(n);
    $('.tab__n', tab).textContent = n ? `, шинэ: ${n}` : '';
  }
  if (!moreTab) return;
  const rest = all.filter((mod) => !primary.includes(mod));
  const n = rest.reduce((sum, mod) => sum + countOf(mod), 0);
  const dirty = rest.some((mod) => mod.link.classList.contains('has-dirty'));
  $('.tab__dot', moreTab).hidden = !n && !dirty;
  $('.tab__n', moreTab).textContent = (n ? `, шинэ: ${n}` : '') + (dirty ? ' (хадгалаагүй өөрчлөлттэй)' : '');
  moreTab.classList.toggle('is-on', rest.some((mod) => mod.name === moduleName));
}
// Тоо (m-bookings.js → #newCount), хадгалаагүй тэмдэг (ui.js → .has-dirty) өөрчлөгдөх бүрд табын мөрийг шинэчилнэ
const watch = new MutationObserver(paintTabs);
for (const mod of all) watch.observe(mod.link, { attributes: true, attributeFilter: ['class'], childList: true, characterData: true, subtree: true });

function openSheet(e) {
  const body = $('.navsheet__body', sheet);
  body.replaceChildren(...all.map((mod) => {
    const sec = el('<section class="navsheet__sec"></section>');
    sec.classList.toggle('is-current', mod.name === moduleName);
    const dirty = mod.link.classList.contains('has-dirty');
    if (!mod.sub) {   // хэсэггүй модуль: өөрөө нэг мөр (UB: ганц зүйлтэй бүлэг)
      const a = el(`<a class="navsheet__item"><span class="nav__ic">${$('.nav__ic', mod.link).innerHTML}</span><span class="nav__text"></span></a>`);
      a.setAttribute('href', mod.link.getAttribute('href'));
      a.children[1].textContent = mod.label + (dirty ? ' (хадгалаагүй өөрчлөлттэй)' : '');
      if (mod.name === moduleName) { a.classList.add('is-active'); a.setAttribute('aria-current', 'page'); }
      sec.append(a);
      return sec;
    }
    const cap = el(`<p class="navsheet__cap">${$('.nav__ic', mod.link).innerHTML}<span></span></p>`);
    cap.lastElementChild.textContent = mod.label;
    if (dirty) cap.append(el('<span class="navsheet__dirty" aria-hidden="true"></span>'), el('<span class="sr-only"> (хадгалаагүй өөрчлөлттэй)</span>'));
    sec.append(cap, ...copies(mod, 'navsheet__item', false));
    return sec;
  }));
  // Цонх нээгдэхэд хөтөч фокус авч чадах эхний зүйлийг фокуслодог — ердийн үед ✕ товч. Гараар (Enter / Space) нээсэн бол
  // тэр хэвээр: фокус хаана байгаа нь харагдах ёстой. Хуруу, хулганаар нээсэн бол (e.detail > 0) Safari / iPhone тэр товч
  // дээр фокусын хүрээ зурдаг тул эхний фокусыг гарчиг дээр тавина (товч биш, хүрээгүй; tabindex-ийг зөвхөн тэр үед өгнө).
  const title = $('.navsheet__title', sheet);
  if (e?.detail) title.tabIndex = -1; else title.removeAttribute('tabindex');
  sheet.showModal();
  if (e?.detail) title.focus({ preventScroll: true });
  body.scrollTop = 0;
  document.documentElement.classList.add('navsheet-open');   // арын хуудас гүйлгэгдэхгүй
  moreTab.setAttribute('aria-expanded', 'true');
  const here = $('.is-active', body);
  if (here) here.scrollIntoView({ block: 'nearest' });
}
// Хөтөч `close` үйл явдлыг дараагийн зургийн мөчлөгт илгээдэг: хаагаад тэр дороо дахин нээвэл хоцорсон
// `close` нь нээлттэй цонхны түгжээг авчихдаг байсан тул нээлттэй эсэхийг шалгаж, хаахдаа шууд цэвэрлэнэ.
function sheetClosed() {
  if (sheet.open) return;
  document.documentElement.classList.remove('navsheet-open');
  moreTab?.setAttribute('aria-expanded', 'false');
}
function closeSheet() { if (sheet.open) sheet.close(); sheetClosed(); }
sheet.addEventListener('close', sheetClosed);
sheet.addEventListener('cancel', () => setTimeout(sheetClosed));   // Esc: цонх хаагдсаны дараа
sheet.addEventListener('click', (e) => {
  if (e.target.closest('[data-close]')) { closeSheet(); return; }
  const item = e.target.closest('.navsheet__item');
  if (!item) return;
  closeSheet();
  if (item.dataset.part) activate(item, e);
});
moreTab?.addEventListener('click', openSheet);

/* ---------- Төлөв зурах ---------- */
function placeTool(mod, open) {
  const tool = mod.tool;
  if (!tool) return;
  clearTimeout(mod.timer);
  const inMenu = tool.parentNode === mod.box;
  if (open && !inMenu) {
    decorate(mod);
    mod.box.prepend(tool);
    if (tool.getAttribute('role') === 'tablist') tool.setAttribute('aria-orientation', 'vertical');
  } else if (!open && inMenu) {
    const back = () => { mod.slot.after(tool); tool.removeAttribute('aria-orientation'); };
    // Хураагдах хөдөлгөөн дуустал цэсэндээ үлдэнэ (хоосон жагсаалт огцом алга болохгүй)
    if (collapsed || phone.matches || still.matches || !moduleName) back(); else mod.timer = setTimeout(back, FOLD_MS);
  }
}
function paint() {
  const wide = !phone.matches;
  side.toggleAttribute('data-collapsed', collapsed);
  document.body.classList.toggle('side-collapsed', collapsed);
  const label = collapsed ? 'Цэсийг дэлгэх' : 'Цэсийг хураах';
  if (toggle.title !== label) {
    toggle.innerHTML = navIcon(collapsed ? 'chevron-right' : 'chevron-left');
    toggle.title = label;
    toggle.setAttribute('aria-label', label);
    toggle.setAttribute('aria-expanded', String(!collapsed));
  }
  for (const mod of all) {
    const current = mod.name === moduleName;
    const open = current && wide && !collapsed && !folded && !!mod.sub;
    mod.sec.classList.toggle('is-current', current);
    mod.sec.classList.toggle('is-open', open);
    if (mod.sub) mod.link.setAttribute('aria-expanded', String(open));
    // Хураасан үед нэр нуугдана: хажуугийн карт нь нэрээ харуулдаг; картгүй мөрөнд хулганы тайлбар
    if (collapsed && !mod.sub) mod.link.title = mod.label; else mod.link.removeAttribute('title');
    placeTool(mod, open);
  }
  for (const mod of all) {
    if (!mod.list) continue;
    const links = $$('a[href^="#/"]', mod.list);
    const here = mod.name === moduleName && (links.find((a) => a.hash === location.hash) || links.find((a) => a.hash === mod.link.hash));
    for (const a of links) { if (a === here) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  }
  paintTabs();
}
function focusFirst(mod) {
  ($(ON, mod.box) || $('a, button', mod.box))?.focus();
}

export function showModuleMenu(name) {
  if (!moduleName) {   // нэвтэрсний дараах эхний зураг: бүлэг хөдөлгөөнгүйгээр нээлттэй гарна
    side.classList.add('is-still');
    requestAnimationFrame(() => requestAnimationFrame(() => side.classList.remove('is-still')));
  }
  if (name !== moduleName) {
    folded = false;
    for (const item of $$('[data-jump][aria-current]', rail)) item.removeAttribute('aria-current');
  }
  moduleName = name;
  releaseHold();   // хаяг солигдсон: өмнөх үсрэлтийн гарчгийг барихаа болино (хүлээгдэж буй үсрэлт шинээр эхлүүлнэ)
  closeSheet();
  paint();
  const mod = mods.get(name);
  if (pending && mod && pending.name === name) runPart(mod, pending.i);
  else if (focusMenuOnRoute && mod?.sec.classList.contains('is-open')) focusFirst(mod);
  pending = null;
  focusMenuOnRoute = false;
}
export function resetModuleMenu() {
  moduleName = '';
  folded = false;
  pending = null;
  focusMenuOnRoute = false;
  releaseHold();
  account.open = false;
  $('#whoEmail').textContent = '';
  closeSheet();
  paint();
}

/* ---------- Үйлдлүүд ---------- */
function setCollapsed(next) {
  collapsed = next;
  try { localStorage.setItem(STORE_KEY, next ? '1' : '0'); } catch { /* хадгалах сангүй үед одоогийн сонголт хүчинтэй */ }
}
toggle.addEventListener('click', () => { setCollapsed(!collapsed); paint(); });
rail.addEventListener('click', (e) => {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const copy = e.target.closest('.nav-fly .nav-item');
  if (copy) { activate(copy, e); return; }
  const link = e.target.closest('a[data-nav]');
  if (link) {
    const mod = mods.get(link.dataset.nav);
    if (mod.name !== moduleName) { focusMenuOnRoute = e.detail === 0; return; }   // чиглүүлэгч модулийг солино, бүлэг нь өөрөө нээгдэнэ
    e.preventDefault();   // одоогийн модуль: бүлгээ хураах / дэлгэх
    if (!mod.sub) return;
    if (collapsed) { setCollapsed(false); folded = false; } else folded = !folded;
    paint();
    if (!folded && e.detail === 0) focusFirst(mod);
    return;
  }
  const item = e.target.closest('.nav-sub [data-jump]');
  if (item) jump(item);
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (account.open) { account.open = false; $('summary', account).focus(); return; }
  const mod = mods.get(moduleName);
  if (mod?.sec.classList.contains('is-open') && mod.sec.contains(e.target)) {
    folded = true;
    mod.link.focus({ preventScroll: true });
    paint();
  }
});
document.addEventListener('click', (e) => {
  if (account.open && !account.contains(e.target)) account.open = false;
});
phone.addEventListener('change', () => { closeSheet(); paint(); });
paint();
