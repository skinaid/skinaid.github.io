// /une-ийн үнийн хүснэгт (deployment/price-list.mjs) ба түүний JSON-LD (deployment/offers.mjs) — jsdom-гүй.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { priceListHTML, unitNote, NO_PRICE, OTHER } from '../../deployment/price-list.mjs';
import { offerGroups, nameAndPrice } from '../../deployment/offers.mjs';
import { PUBLIC_FILES } from '../../deployment/public-files.mjs';
import { pricesGraph, contactGraph } from '../lib/schema.mjs';
import { findClaims } from '../lib/claims.mjs';
import { plain } from '../lib/render.mjs';
import { site, corePages } from '../../content/site.mjs';
import { staticPages } from '../../content/static-pages.mjs';

const browser = {};
for (const m of ['catalog-defaults', 'catalog-render']) {
  vm.runInNewContext(readFileSync(new URL(`../../assets/js/${m}.js`, import.meta.url), 'utf8'), { window: browser });
}
const { SKINAID_DEFAULTS: defaults, SKINAID_RENDER: R } = browser;
const cats = { exam: 'Үзлэг', acne: 'Батга' };
const rowsOf = (html) => [...html.matchAll(/<tr><th scope="row">([\s\S]*?)<\/th><td>([\s\S]*?)<\/td><\/tr>/g)].map((m) => [m[1], m[2]]);

test('prices are printed exactly as the catalog has them, grouped in category order', () => {
  const html = priceListHTML(cats, [
    { id: 'a', c: 'acne', n: 'Батганы эмчилгээ', t: '30 мин', p: '₮79,000' },
    { id: 'b', c: 'exam', n: 'Арьсны үзлэг', t: '', p: '₮50,000' },
    { id: 'c', c: 'acne', n: 'TCA Peel', t: '45 мин', p: '₮80,000-с' },
    { id: 'd', c: 'acne', n: 'Үнэгүй мөр', p: '' },
  ]);
  assert.deepEqual([...html.matchAll(/<h2 id="h-(\w+)">([^<]+)</g)].map((m) => m[1]), ['exam', 'acne'], 'catalog order, not row order');
  assert.deepEqual(rowsOf(html), [
    ['Арьсны үзлэг', '₮50,000'],
    ['Батганы эмчилгээ <span class="meta">· 30 мин</span>', '₮79,000'],
    ['TCA Peel <span class="meta">· 45 мин</span>', '₮80,000-с'],
    ['Үнэгүй мөр', NO_PRICE],
  ]);
  assert.deepEqual([...html.matchAll(/<li><a href="#(\w+)">/g)].map((m) => m[1]), ['exam', 'acne'], 'the contents list matches the sections');
  assert.ok(!html.includes('/emchilgee'), 'no hub links unless asked');
  assert.match(priceListHTML(cats, [{ c: 'acne', n: 'X', p: '₮1' }], { hub: true }), /href="\/emchilgee#acne"/);
});

test('catalog text is escaped and rows without a name or with an unknown category are handled', () => {
  const html = priceListHTML(cats, [
    { c: 'exam', n: '<b>Үзлэг</b> & "x"', t: '<i>', p: '<script>' },
    { c: 'exam', n: '   ' }, null,
    { c: 'gone', n: 'Шинэ ангиллын үйлчилгээ', p: '₮10,000' },
  ]);
  assert.ok(!/<b>|<i>|<script>/.test(html));
  assert.ok(html.includes('&lt;b&gt;Үзлэг&lt;/b&gt; &amp; &quot;x&quot;'));
  assert.equal(rowsOf(html).length, 2, 'the nameless and null rows are dropped');
  assert.ok(html.includes(`<h2 id="h-${OTHER.key}">${OTHER.label}</h2>`), 'a row of an unknown category is shown, not lost');
  assert.equal(priceListHTML(cats, []), '');
  assert.equal(priceListHTML(cats, null), '');
});

test('a per-unit price carries its unit, and nothing else is taken from the description', () => {
  assert.equal(unitNote('Утасны тоог эмч тогтооно. Үнэ: 1 утас тутамд.'), '1 утас тутамд');
  assert.equal(unitNote('Үнэ: 1ш тутамд.'), '1ш тутамд');
  for (const d of ['Арьсыг гэрэлтүүлнэ. Үйлчилгээнд багтана: маск.', 'Үнэ: 350,000₮ тутамд.', 'Үнэ: эмчийн үзлэгээр.', 'Эмчилгээний үнийг эмч тогтооно.', '', null, 42]) {
    assert.equal(unitNote(d), '', String(d));
  }
  const html = priceListHTML(cats, [{ c: 'acne', n: 'Утас', p: '₮15,000', d: 'Арьсыг чангална. Үнэ: 1 утас тутамд.' }]);
  assert.deepEqual(rowsOf(html), [['Утас', '₮15,000 <span class="meta">1 утас тутамд</span>']]);
  assert.ok(!html.includes('чангална'), 'the description itself never appears');
});

test('UB Beauty variants are listed under their service with the shared sanitiser', () => {
  const row = { c: 'acne', n: 'Diode лазер', t: '15 мин', p: '₮22,000-с', v: [{ n: 'Суга', t: '15 мин', p: '₮44,000' }, { n: '  ' }, 'x', { n: 'Шилбэ', p: '₮77,000' }] };
  assert.deepEqual(rowsOf(priceListHTML(cats, [row], { variants: R.variants })), [
    ['Diode лазер <span class="meta">· 15 мин</span>', '₮22,000-с'],
    ['Diode лазер — Суга <span class="meta">· 15 мин</span>', '₮44,000'],
    ['Diode лазер — Шилбэ', '₮77,000'],
  ]);
  assert.equal(rowsOf(priceListHTML(cats, [row])).length, 1, 'without the sanitiser variants are not guessed');
});

test('the default catalog renders every service once and the page copy makes no claims', () => {
  const html = priceListHTML(defaults.cats, defaults.treatments, { variants: R.variants, hub: true });
  assert.equal(rowsOf(html).length, defaults.treatments.length);
  for (const t of defaults.treatments) assert.ok(html.includes('<td>' + R.esc(t.p)), `${t.id}: ${t.p}`);
  assert.ok(!html.includes(OTHER.label), 'every default service has a known category');
  for (const [key, copy] of Object.entries(staticPages)) assert.deepEqual(findClaims(plain(copy)), [], key);
});

test('structured data: offers reuse the homepage shape, without descriptions, ratings or a second clinic record', () => {
  const groups = offerGroups(cats, [{ c: 'acne', n: 'A', d: 'Тайлбар', p: '₮80,000-с' }, { c: 'exam', n: 'B', d: 'Тайлбар', p: '₮50,000' }], nameAndPrice);
  assert.deepEqual(groups, [
    { '@type': 'OfferCatalog', name: 'Үзлэг', itemListElement: [{ '@type': 'Offer', itemOffered: { '@type': 'Service', name: 'B', description: undefined }, price: '50000', priceCurrency: 'MNT' }] },
    { '@type': 'OfferCatalog', name: 'Батга', itemListElement: [{ '@type': 'Offer', itemOffered: { '@type': 'Service', name: 'A', description: undefined }, priceSpecification: { '@type': 'PriceSpecification', minPrice: 80000, priceCurrency: 'MNT' } }] },
  ]);
  const ctx = (path) => ({ url: site.origin + path, title: 'T', description: 'D', crumbs: [{ name: 'Нүүр', path: '/' }, { name: 'X', path }] });
  const prices = pricesGraph(site, defaults, { ...ctx('/une'), name: 'Үнэ' });
  const contact = contactGraph(site, ctx('/holboo-barih'));
  for (const graph of [prices, contact]) {
    const json = JSON.stringify(graph);
    assert.ok(!/AggregateRating|"review"|"Review"|"Rating"|"description":"[^"]*Үйлчилгээнд/.test(json));
    const clinic = graph['@graph'].filter((n) => n['@type'] === 'MedicalClinic');
    assert.equal(clinic.length, 1);
    assert.equal(clinic[0]['@id'], site.origin + '/#clinic');
    assert.ok(!clinic[0].hasOfferCatalog && !clinic[0].openingHoursSpecification, 'a short reference, not the full homepage record');
    assert.ok(graph['@graph'].some((n) => n['@type'] === 'BreadcrumbList'));
  }
  assert.equal(contact['@graph'].find((n) => n['@type'] === 'ContactPage').mainEntity['@id'], site.origin + '/#clinic');
  const page = prices['@graph'].find((n) => n['@type'] === 'WebPage');
  const catalog = prices['@graph'].find((n) => n['@type'] === 'OfferCatalog');
  assert.equal(page.mainEntity['@id'], catalog['@id']);
  assert.equal(catalog.itemListElement.flatMap((g) => g.itemListElement).length, defaults.treatments.length);
});

test('every permanent page is copied to the Vercel output', () => {
  for (const pg of corePages) assert.ok(PUBLIC_FILES.includes(pg.file.split('/')[0]), pg.file);
});
