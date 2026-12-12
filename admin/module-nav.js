// Модулийн цэс дэлгэгдэхэд тухайн хэсгийн өөрийн холбоос, шүүлт эсвэл табыг харуулна.
import { $, $$ } from './core.js?v=2c361933';

const panel = $('#moduleMenu');
const toolsBox = $('#moduleTools');
const rail = $('.menu');
const account = $('#workspaceAccount');
const compact = matchMedia('(max-width: 600px)');
const links = $$('[data-nav]', rail);
const tools = { desk: $('#deskNav'), bookings: $('#bkChips'), messenger: $('#msTabs') };
const slots = new Map();
for (const control of Object.values(tools)) {
  const slot = document.createComment(control.id);
  control.before(slot);
  slots.set(control, slot);
}
for (const link of links) {
  link.setAttribute('aria-controls', panel.id);
}
// Дүрсний нэрсийг түр дэлгэх нь модулийг сонгох, дэд цэсийг нээхээс тусдаа.
const side = $('.side');
const namesButton = $('.rail-names', side);
let overRail = false;
let touchNames = false;
let namesDismissed = false;

function paintNames() {
  const open = !compact.matches && !namesDismissed &&
    (overRail || touchNames || !!side.querySelector(':focus-visible'));
  side.classList.toggle('shows-names', open);
  namesButton.setAttribute('aria-expanded', String(open));
}
function dismissNames() {
  touchNames = false;
  namesDismissed = true;
  paintNames();
}
function enterRail(e) {
  if (e.pointerType !== 'mouse') return;
  overRail = true;
  namesDismissed = false;
  paintNames();
}
side.addEventListener('pointerenter', enterRail);
for (const link of links) link.addEventListener('pointerenter', enterRail);
side.addEventListener('pointerleave', () => {
  overRail = false;
  paintNames();
});
side.addEventListener('focusin', e => {
  if (e.target.matches(':focus-visible')) namesDismissed = false;
  paintNames();
});
side.addEventListener('focusout', () => queueMicrotask(paintNames));
namesButton.addEventListener('click', () => {
  touchNames = !touchNames;
  namesDismissed = !touchNames;
  paintNames();
});
document.addEventListener('pointerdown', e => {
  if (touchNames && !side.contains(e.target)) dismissNames();
});
let moduleName = '';
let expanded = false;
let focusMenuOnRoute = false;
const preferenceKey = () => 'skinaid.module-menu.' + (compact.matches ? 'compact' : 'wide');
function readPreference() {
  try {
    const stored = sessionStorage.getItem(preferenceKey());
    if (stored !== null) return stored === 'open';
  } catch { /* Цэс хадгалах сангүй үед ч ажиллана. */ }
  return !compact.matches;
}
function paint() {
  const control = expanded && tools[moduleName];
  const old = toolsBox.firstElementChild;
  if (old && old !== control) {
    slots.get(old).after(old);
    old.removeAttribute('aria-orientation');
  }
  if (control && old !== control) {
    toolsBox.append(control);
    if (control.getAttribute('role') === 'tablist') control.setAttribute('aria-orientation', 'vertical');
  }
  panel.hidden = !expanded;
  document.body.classList.toggle('module-menu-open', expanded);
  for (const link of links) {
    const active = link.dataset.nav === moduleName;
    link.setAttribute('aria-expanded', String(active && expanded));
    if (active) $('#moduleTitle').textContent = $('.nav__label', link).textContent;
  }
  for (const group of $$('[data-sections]', panel)) group.hidden = group.dataset.sections !== moduleName;
  for (const a of $$('[data-sections="home"] a', panel)) {
    const current = location.hash === '#/home/hero' ? '#/home/hero' : '#/home';
    if (a.hash === current) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  }
}
function remember(open) {
  expanded = open;
  try { sessionStorage.setItem(preferenceKey(), open ? 'open' : 'closed'); } catch { /* Хадгалах сангүй үед одоогийн сонголт хүчинтэй. */ }
}
function toggle(open) {
  remember(open);
  paint();
}
function focusFirstItem() {
  const group = toolsBox.firstElementChild || $('[data-sections]:not([hidden])', panel);
  const item = $('[aria-current], [aria-selected="true"], [aria-pressed="true"]', group) || $('a, button', group);
  item?.focus();
}
function closeToModule() {
  toggle(false);
  links.find(link => link.dataset.nav === moduleName)?.focus({ preventScroll: true });
}
export function showModuleMenu(name) {
  if (!moduleName) expanded = readPreference();
  if (moduleName !== name) {
    for (const item of $$('[data-jump][aria-current]', panel)) item.removeAttribute('aria-current');
  }
  moduleName = name;
  paint();
  if (focusMenuOnRoute && expanded) focusFirstItem();
  focusMenuOnRoute = false;
}
export function resetModuleMenu() {
  expanded = false;
  moduleName = '';
  account.open = false;
  overRail = false;
  dismissNames();
  focusMenuOnRoute = false;
  $('#whoEmail').textContent = '';
  paint();
}
rail.addEventListener('click', e => {
  const link = e.target.closest('[data-nav]');
  if (!link || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  dismissNames();
  if (link.dataset.nav === moduleName) {
    e.preventDefault();
    toggle(!expanded);
    if (expanded && e.detail === 0) focusFirstItem();
    if (expanded && compact.matches) window.scrollTo({ top: 0, behavior: 'instant' });
  } else {
    focusMenuOnRoute = e.detail === 0;
    remember(true); // router нь шинэ модулийн хэрэгслийг байрлуулна
  }
});
$('#moduleClose').addEventListener('click', closeToModule);
panel.addEventListener('click', e => {
  const item = e.target.closest('[data-jump], a, button');
  if (!item || item.id === 'moduleClose' || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  if (compact.matches) toggle(false);
  if (item.dataset.jump) {
    for (const other of $$('[data-jump][aria-current]', panel)) other.removeAttribute('aria-current');
    item.setAttribute('aria-current','location');
    const target = document.getElementById(item.dataset.jump);
    if (target.tagName === 'DETAILS') target.open = true;
    const heading = target.tagName === 'DETAILS' ? $('summary', target) : target;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'start' });
  } else if (compact.matches) {
    // Цэс хумигдахад фокус нь нуусан холбоос дээр үлдэхгүй.
    const target = item.isConnected && item.getClientRects().length ? item : $('.view:not([hidden]) h1');
    if (target.matches('h1')) target.tabIndex = -1;
    target.focus({ preventScroll: true });
  }
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (account.open) { account.open = false; $('summary', account).focus(); }
  else if (side.classList.contains('shows-names')) dismissNames();
  else if (expanded && (panel.contains(e.target) || rail.contains(e.target))) closeToModule();
});
document.addEventListener('click', e => {
  if (account.open && !account.contains(e.target)) account.open = false;
});
compact.addEventListener('change', () => {
  touchNames = false;
  paintNames();
  if (!moduleName) return;
  expanded = readPreference();
  paint();
});
