// /emchilgee (hub)-ийн жагсаалт (deployment/hub-list.mjs) — jsdom-гүй. Deploy-ийн bake: content-publication.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { hubListHTML, HUB_LIST_ID } from '../../deployment/hub-list.mjs';
import { priceListHTML, catalogGroups, OTHER } from '../../deployment/price-list.mjs';

const browser = {};
for (const m of ['catalog-defaults', 'catalog-render']) {
  vm.runInNewContext(readFileSync(new URL(`../../assets/js/${m}.js`, import.meta.url), 'utf8'), { window: browser });
}
const R = browser.SKINAID_RENDER;
const defaults = JSON.parse(JSON.stringify(browser.SKINAID_DEFAULTS));   // vm-ийн realm-ээс энгийн объект болгож
const cats = { exam: 'Үзлэг', acne: 'Батга', iv: 'Дусал' };
const rowFor = (c, pages) => (t) => R.row(t, c, { pages, book: '/#contact' });
const sectionIds = (html) => [...html.matchAll(/<section id="([^"]+)"/g)].map((m) => m[1]);
const tocIds = (html) => [...html.matchAll(/<li><a href="#([^"]+)">/g)].map((m) => m[1]);
const rowIds = (html) => [...html.matchAll(/ id="t-([^"]+)"/g)].map((m) => m[1]);

test('sections follow the category order; a category without rows leaves no section and no contents entry', () => {
  const html = hubListHTML(cats, [
    { id: 'a', c: 'acne', n: 'Батганы эмчилгээ', d: 'Тайлбар', t: '30 мин', p: '₮79,000' },
    { id: 'b', c: 'exam', n: 'Арьсны үзлэг', d: 'Тайлбар', p: '₮50,000' },
    { id: 'c', c: 'acne', n: 'TCA Peel', d: '', p: '₮80,000-с' },
  ], { row: rowFor(cats) });
  assert.deepEqual(sectionIds(html), ['exam', 'acne'], 'catalog order, not row order; «iv» has no rows');
  assert.deepEqual(tocIds(html), ['exam', 'acne'], 'the contents list matches the sections');
  assert.deepEqual(rowIds(html), ['b', 'a', 'c'], 'rows keep the catalog order inside their category');
  assert.ok(!html.includes('Дусал'), 'no heading for the empty category');
  assert.equal((html.match(/<div class="list">/g) || []).length, 2);
  assert.ok(html.includes('<span>₮80,000-с</span>'), 'the price is printed as the catalog has it');
  assert.equal(hubListHTML(cats, [], { row: rowFor(cats) }), '');
  assert.equal(hubListHTML(cats, null, { row: rowFor(cats) }), '');
});

test('labels are escaped, nameless rows are dropped and a row of an unknown category is shown last', () => {
  const odd = { 'a"b': '<i>Нэр</i> & "x"' };
  const html = hubListHTML(odd, [
    { id: 'x', c: 'a"b', n: '<b>Үзлэг</b>', d: '<script>', p: '₮1' },
    { id: 'y', c: 'a"b', n: '   ' }, null,
    { id: 'z', c: 'gone', n: 'Шинэ ангиллын үйлчилгээ', p: '₮10,000' },
  ], { row: rowFor(odd) });
  assert.ok(!/<b>|<i>|<script>/.test(html));
  assert.ok(html.includes('<section id="a&quot;b" aria-labelledby="h-a&quot;b">'));
  assert.ok(html.includes('<h2 id="h-a&quot;b">&lt;i&gt;Нэр&lt;/i&gt; &amp; &quot;x&quot;</h2>'));
  assert.deepEqual(rowIds(html), ['x', 'z'], 'the nameless and the null rows are dropped');
  assert.deepEqual(sectionIds(html).at(-1), OTHER.key, 'an unknown category is not lost');
  assert.ok(html.includes(`<h2 id="h-${OTHER.key}">${OTHER.label}</h2>`));
});

test('the static part of a section (intro, page cards) is printed under its heading, only where the category is shown', () => {
  const extras = { exam: '<p>Чиглүүлэх текст</p>\n<div class="hub-cards">\n  <a class="hub-card" href="/emchilgee/x">X</a>\n</div>', iv: '<p>Дуслын текст</p>', acne: 42 };
  const html = hubListHTML(cats, [{ id: 'b', c: 'exam', n: 'Үзлэг' }, { id: 'a', c: 'acne', n: 'Батга' }], { row: rowFor(cats), extras });
  assert.match(html, /<h2 id="h-exam">Үзлэг<\/h2>\n  <p>Чиглүүлэх текст<\/p>\n  <div class="hub-cards">\n    <a class="hub-card" href="\/emchilgee\/x">X<\/a>\n  <\/div>\n  <div class="list">/);
  assert.ok(!html.includes('Дуслын текст'), 'the intro of a category without rows is not printed');
  assert.match(html, /<h2 id="h-acne">Батга<\/h2>\n  <div class="list">/, 'a non-text extra is ignored');
});

test('a row links to its published page when the mapping has one, otherwise to booking', () => {
  const pages = { a: '/emchilgee/batga', b: 'https://example.org/x', c: '/emchilgee/Буруу' };
  const html = hubListHTML(cats, [{ id: 'a', c: 'acne', n: 'A' }, { id: 'b', c: 'acne', n: 'B' }, { id: 'c', c: 'acne', n: 'C' }], { row: rowFor(cats, pages) });
  assert.deepEqual([...html.matchAll(/<a class="row" href="([^"]+)"/g)].map((m) => m[1]), ['/emchilgee/batga', '/#contact', '/#contact']);
});

test('the default catalog: every service once, and the built page is this renderer\'s output', () => {
  const page = readFileSync(new URL('../../emchilgee/index.html', import.meta.url), 'utf8');
  assert.equal(page.split(`id="${HUB_LIST_ID}"`).length, 2, 'the hub page has exactly one bake target');
  // Once treatment pages are published the build links their rows through data-pages — render with the same mapping
  const attr = (page.match(new RegExp(`id="${HUB_LIST_ID}" data-pages="([^"]*)"`)) || [])[1];
  const pages = attr ? JSON.parse(attr.replaceAll('&quot;', '"').replaceAll('&amp;', '&')) : {};
  const html = hubListHTML(defaults.cats, defaults.treatments, { row: rowFor(defaults.cats, pages) });
  assert.deepEqual(rowIds(html).sort(), defaults.treatments.map((t) => t.id).sort());
  assert.ok(!html.includes(OTHER.label), 'every default service has a known category');
  assert.deepEqual(sectionIds(page), sectionIds(html));
  assert.deepEqual(rowIds(page), rowIds(html));
  for (const line of html.split('\n').filter((l) => l.includes(' id="t-'))) assert.ok(page.includes(line.trim()), line.slice(0, 80));
});

test('whatever the catalog, every /une link into the hub has its section there', () => {
  const hide = (fn) => defaults.treatments.filter((t) => !fn(t));
  const lastCat = Object.keys(defaults.cats).at(-1);
  const catalogs = [
    defaults.treatments,
    hide((t) => t.id === defaults.treatments[0].id),
    hide((t) => t.c === lastCat),
    hide((t) => t.c !== lastCat),
    [...defaults.treatments, { id: 'new', c: 'unknown-cat', n: 'Шинэ', p: '₮1' }],
    [],
  ];
  for (const rows of catalogs) {
    const hub = hubListHTML(defaults.cats, rows, { row: rowFor(defaults.cats) });
    const prices = priceListHTML(defaults.cats, rows, { variants: R.variants, hub: true });
    const links = [...prices.matchAll(/href="\/emchilgee#([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(sectionIds(hub), catalogGroups(defaults.cats, rows).map((g) => g.key));
    assert.deepEqual(sectionIds(hub), sectionIds(prices), 'both pages show the same categories');
    for (const key of links) assert.ok(sectionIds(hub).includes(key), key);
    assert.equal(links.length, catalogGroups(defaults.cats, rows).filter((g) => g.known).length);
  }
});
