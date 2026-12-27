// Админы хажуугийн цэс (os.ubbeauty.mn загвар): index.html ↔ module-nav.js ↔ nav-icons.js ↔ admin.css-ийн гэрээ.
// module-nav.js-ийг энд ачаалах боломжгүй (core.js нь Firebase-ийг сүлжээнээс импортолдог), тиймээс файлуудыг уншиж тулгана.
// Зорилго: буруу нийлүүлэлт (merge) build, --check хоёрыг давсан хэрнээ админ эхлэхгүй, эсвэл цэс загваргүй болохыг барих.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hasNavIcon, navIcon, ICON_ALIAS } from '../../admin/nav-icons.js';

const read = (file) => readFileSync(new URL('../../' + file, import.meta.url), 'utf8');
const HTML = read('admin/index.html');
const CSS = read('admin/admin.css');
const NAV = read('admin/module-nav.js');
const ADMIN = read('admin/admin.js');
const count = (text, part) => text.split(part).length - 1;

const RAIL = HTML.match(/<nav class="menu" id="moduleRail"[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? '';
const STORE = HTML.match(/<aside id="moduleMenu"[^>]*>([\s\S]*?)<\/aside>/)?.[1] ?? '';
const LINKS = [...RAIL.matchAll(/<a href="#\/([a-z-]+)" data-nav="([a-z-]+)"[^>]*>([\s\S]*?)<\/a>/g)].map(([, href, name, body]) => ({ href, name, body }));
const NAMES = LINKS.map((l) => l.name);

test('module-nav.js-ийн ачаалахдаа хайдаг элемент бүр index.html-д яг нэг бий (нэг нь дутвал админ эхлэхгүй)', () => {
  const ids = [...NAV.matchAll(/\$\('#([A-Za-z][\w-]*)'/g)].map((m) => m[1]);
  for (const need of ['shell', 'sideToggle', 'moduleRail', 'moduleMenu']) assert.ok(ids.includes(need), `module-nav.js #${need}-г хайхаа больсон бол энэ тестийг шинэчилнэ`);
  const tools = NAV.match(/const TOOLS = \{([^}]*)\}/)?.[1] ?? '';
  const toolIds = [...tools.matchAll(/'#([A-Za-z][\w-]*)'/g)].map((m) => m[1]);
  assert.ok(toolIds.length >= 3, 'TOOLS жагсаалт уншигдсангүй');
  for (const id of new Set([...ids, ...toolIds])) assert.equal(count(HTML, `id="${id}"`), 1, `index.html: id="${id}"`);
  assert.match(HTML, /<aside class="side">\s*<button class="side__toggle" id="sideToggle" type="button" aria-controls="moduleRail" aria-expanded="true"/);
});

test('модулийн мөр бүр: хаяг = нэр, бүтэн ба богино нэр, дүрс санд бий, хуудас ба VIEWS-д бүртгэлтэй', () => {
  for (const need of ['desk', 'bookings', 'messenger', 'home', 'catalog', 'pages', 'settings']) assert.ok(NAMES.includes(need), `цэсэнд «${need}» алга`);
  assert.equal(new Set(NAMES).size, NAMES.length, 'data-nav давхардсан');
  assert.equal(count(RAIL, '<a '), LINKS.length, 'цэсний холбоос бүр <a href="#/x" data-nav="x"> хэлбэртэй байна');
  const views = (ADMIN.match(/const VIEWS = \[([^\]]*)\]/)?.[1] ?? '').match(/[a-z-]+/g) ?? [];
  for (const view of views) assert.ok(NAMES.includes(view), `admin.js VIEWS-ийн «${view}» цэсэнд мөргүй (хүрэх замгүй хуудас)`);
  const UI = read('admin/ui.js');
  for (const { href, name, body } of LINKS) {
    assert.equal(href, name, `#/${href} ↔ data-nav="${name}"`);
    assert.ok(views.includes(name), `admin.js VIEWS-д «${name}» алга`);
    assert.equal(count(HTML, `id="view-${name}"`), 1, `id="view-${name}"`);
    const icon = body.match(/^<span class="nav__ic" data-icon="([a-z-]+)"><\/span>/)?.[1];
    assert.ok(icon, `«${name}»: мөр <span class="nav__ic" data-icon="…">-ээр эхэлнэ`);
    // nav-icons.js-ийн нэр, хуучин нэр (ICON_ALIAS), эсвэл ui.js-ийн ICON (admin.js зурна)
    assert.ok(hasNavIcon(icon) || hasNavIcon(ICON_ALIAS[icon]) || new RegExp(`^\\s*${icon}: svg\\(`, 'm').test(UI), `«${name}»: дүрс «${icon}» хаана ч алга`);
    assert.match(body, /<span class="nav__label">[^<]+<\/span>/, `«${name}»: бүтэн нэр`);
    assert.match(body, /<span class="nav__short" aria-hidden="true">[^<]+<\/span>/, `«${name}»: утасны табын богино нэр`);
    assert.match(body, /<span class="nav__dirty sr-only"><\/span>/, `«${name}»: хадгалаагүй өөрчлөлтийн тэмдэг`);
  }
});

test('дэд жагсаалт бүр модультай; холбоос нь тэр модулийн хаяг; үсрэх зорилт бүр хуудсанд яг нэг бий', () => {
  const lists = [...STORE.matchAll(/<nav data-sections="([a-z-]+)"[^>]*>([\s\S]*?)<\/nav>/g)];
  assert.ok(lists.length >= 4, 'дэд жагсаалтууд уншигдсангүй');
  for (const [, name, body] of lists) {
    assert.ok(NAMES.includes(name), `data-sections="${name}"-д тохирох модулийн мөр алга`);
    const items = [...body.matchAll(/<(a|button)\b([^>]*)>([^<]*)</g)];
    assert.ok(items.length > 0, `«${name}»: хоосон жагсаалт`);
    for (const [, tag, attrs, text] of items) {
      assert.ok(text.trim(), `«${name}»: нэргүй зүйл`);
      if (tag === 'a') assert.match(attrs, new RegExp(`href="#/${name}(/[a-z-]+)?"`), `«${name}»: холбоос өөр модуль руу заасан`);
      else {
        const id = attrs.match(/data-jump="([A-Za-z][\w-]*)"/)?.[1];
        assert.ok(id, `«${name}» / «${text.trim()}»: data-jump алга`);
        assert.equal(count(HTML, `id="${id}"`), 1, `үсрэх зорилт id="${id}"`);
      }
    }
  }
});

test('дүрсний нэр бүр nav-icons.js-д бий; олдоогүй нэр анхдагч дүрсээр гарна', () => {
  const used = new Set([...HTML.matchAll(/data-ic="([^"]*)"/g)].map((m) => m[1]));
  const chips = read('admin/m-bookings.js').match(/const CHIP_IC = \{([^}]*)\}/)?.[1] ?? '';
  const chipIcons = [...chips.matchAll(/: '([a-z-]+)'/g)].map((m) => m[1]);
  assert.equal(chipIcons.length, 6, 'захиалгын шүүлтүүр бүр дүрстэй');
  for (const name of [...used, ...chipIcons, ...Object.values(ICON_ALIAS)]) assert.ok(hasNavIcon(name), `nav-icons.js-д «${name}» алга (анхдагч дүрсээр чимээгүй солигдоно)`);
  assert.match(navIcon('house'), /^<svg class="ic" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"/);
  assert.notEqual(navIcon('house'), navIcon('sparkles'));
  assert.equal(navIcon('ийм-дүрс-байхгүй'), navIcon('sparkles'));
});

test('admin.css: шинэ цэсний дүрмүүд бий, өнгө бүр нэртэй, утасны зааг JS-тэй ижил, хуучин цэсний үлдэгдэл алга', () => {
  for (const part of ['.side__toggle', '.nav-sub', '.nav-fly', '.tabbar', '.navsheet']) assert.ok(CSS.includes(part), `admin.css: ${part}`);
  const query = NAV.match(/const phone = matchMedia\('(\([^']+\))'\)/)?.[1];
  assert.ok(query, 'module-nav.js: утасны зааг');
  assert.ok(CSS.includes(`@media ${query}`), `admin.css: @media ${query} (module-nav.js-тэй ижил зааг)`);
  // Саарал дэвсгэрийн өнгө бүр .side дахь нэг жагсаалтад (--sb-*): хэрэглэсэн нэр бүр зарлагдсан
  const declared = new Set([...CSS.matchAll(/(--sb-[a-z0-9-]+):/g)].map((m) => m[1]));
  const usedColors = new Set([...CSS.matchAll(/var\((--sb-[a-z0-9-]+)/g)].map((m) => m[1]));
  assert.ok(declared.size >= 20, '--sb-* жагсаалт уншигдсангүй');
  for (const name of usedColors) assert.ok(declared.has(name), `admin.css: ${name} зарлагдаагүй`);
  assert.match(CSS, /font-family: Onest, /);
  assert.match(HTML, /fonts\.googleapis\.com\/css2\?[^"]*family=Onest:wght@400;500;600/);
  // Хуучин rail + цагаан самбар: дүрэм, хувьсагч, элемент нь үлдсэн бол нийлүүлэлт буруу хийгдсэн
  for (const old of ['module-menu', '--rail-w', '--panel-w', 'rail-names', '.menu { grid-auto-flow', 'clamp(8.5px']) assert.equal(CSS.includes(old), false, `admin.css-д хуучин цэсний үлдэгдэл: ${old}`);
  for (const old of ['moduleClose', 'moduleTitle', 'moduleTools', 'rail-names', 'module-menu']) assert.equal(HTML.includes(old), false, `index.html-д хуучин цэсний үлдэгдэл: ${old}`);
});

test('утасны «Цэс» цонх: хуруу, хулганаар нээхэд эхний фокус нь гарчиг (товч биш, хүрээгүй) — Safari ✕ дээр хүрээ зурахгүй', () => {
  assert.match(NAV, /<p class="navsheet__title">Цэс<\/p><button class="navsheet__close"/, 'гарчигт байнгын tabindex өгөхгүй: өгвөл гараар нээхэд ч хөтөч ✕-ийн оронд гарчгийг фокуслана');
  assert.match(NAV, /^function openSheet\(e\) \{$/m, 'openSheet нь click үйл явдлыг авна');
  assert.match(NAV, /^moreTab\?\.addEventListener\('click', openSheet\);$/m, '«Цэс» табын click шууд openSheet рүү очно');
  assert.match(NAV, /\n  const title = \$\('\.navsheet__title', sheet\);\n  if \(e\?\.detail\) title\.tabIndex = -1; else title\.removeAttribute\('tabindex'\);\n  sheet\.showModal\(\);\n  if \(e\?\.detail\) title\.focus\(\{ preventScroll: true \}\);\n/, 'хуруу / хулганаар нээсэн бол (e.detail > 0) гарчгийг фокуслана; гараар нээсэн бол хөтчийн анхдагч — ✕');
  assert.match(CSS, /\.navsheet__title:focus-visible \{ outline: none; box-shadow: none; \}/, 'гарчиг дээр фокусын хүрээ зурахгүй');
  const ring = CSS.indexOf('.navsheet :focus-visible'), own = CSS.indexOf('.navsheet__title:focus-visible');
  assert.ok(ring >= 0 && own > ring, 'гарчгийн дүрэм ерөнхий фокусын дүрмийн дараа байж түүнийг дарна');
});

test('admin.js цэсийг холбосон: хаяг солигдоход showModuleMenu, гарахад resetModuleMenu', () => {
  assert.match(NAV, /^export function showModuleMenu\(name\)/m);
  assert.match(NAV, /^export function resetModuleMenu\(\)/m);
  assert.match(NAV, /^import \{ navIcon, hasNavIcon, ICON_ALIAS \} from '\.\/nav-icons\.js(\?v=[0-9a-f]{8})?';$/m);
  assert.match(ADMIN, /^import \{ showModuleMenu, resetModuleMenu \} from '\.\/module-nav\.js(\?v=[0-9a-f]{8})?';$/m);
  assert.match(ADMIN, /^\s*showModuleMenu\(navView\);$/m);
  assert.match(ADMIN, /^\s*resetModuleMenu\(\);$/m);
});
