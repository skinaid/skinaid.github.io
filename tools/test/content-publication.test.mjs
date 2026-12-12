import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import vm from 'node:vm';
import { bake, lastmodKeys } from '../../deployment/build.mjs';
import { contentFields, renderPublicContent, restoreContent, cardLists, validCards, FAQ_KEY, faqItems } from '../../assets/js/site-content.js';
import { reviewDraft } from '../../admin/clinical-content.js';
import { renderHub } from '../lib/pages.mjs';
import { site } from '../../content/site.mjs';
import { hub } from '../../content/hub.mjs';

const home = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const browser = {};
for (const name of ['catalog-defaults', 'catalog-render']) vm.runInNewContext(readFileSync(new URL(`../../assets/js/${name}.js`, import.meta.url), 'utf8'), { window: browser });
const defaults = JSON.parse(JSON.stringify(browser.SKINAID_DEFAULTS));
const parse = html => new JSDOM(html).window.document;
const fields = contentFields(parse(home), '/');
const field = label => fields.find(item => item.label === label).id;
const bakeHome = values => bake(home, '/', new Map([['public_content/home', { data: { values: JSON.stringify(values) } }]]));

test('both selected photos are visible with JS disabled and independently resettable', () => {
  const examples = [
    ['Эмчийн үзлэг, оношлогооны зураг · Зураг', '.svc--featured img', '/assets/img/photos/about-sub.jpg'],
    ['Бидний тухай · Жижиг зураг · Зураг', '.about__img-sub img', '/assets/img/photos/feat-exam.jpg'],
  ];
  const changes = Object.fromEntries(examples.map(([name, , photo]) => [field(name), photo]));
  const doc = parse(bakeHome(changes));
  examples.forEach(([, selector, photo]) => assert.equal(doc.querySelector(selector).getAttribute('src'), photo));
  restoreContent(doc);
  delete changes[field(examples[0][0])];
  renderPublicContent(doc, '/', changes, {});
  assert.equal(doc.querySelector(examples[0][1]).getAttribute('src'), parse(home).querySelector(examples[0][1]).getAttribute('src'));
  assert.equal(doc.querySelector(examples[1][1]).getAttribute('src'), examples[1][2]);
});

test('SEO strings are still plain text when Vercel serializes and the browser reparses HTML', () => {
  const title = 'SkinAid <хуудас> & шинэ';
  const doc = parse(bakeHome({ [field('Хуудасны гарчиг')]: title }));
  assert.equal(doc.title, title);
  assert.ok(doc.querySelector('script[data-content-snapshot]'));
});

test('a cleared text node can be restored after HTML serialization', () => {
  const doc = parse(bakeHome({ [field('Хуудасны гарчиг')]: '' }));
  assert.equal(doc.title, '');
  restoreContent(doc);
  assert.equal(doc.title, parse(home).title);
});

test('card positions, hidden reviews, FAQ reset and the trust panel survive a snapshot round trip', () => {
  const service = { title: 'Жишээ', text: 'Тайлбар', url: '#contact', cta: 'Цаг захиалах', image: '', alt: '', hidden: false, position: 1 };
  const review = { title: 'Сэдэв', text: 'Санал', author: 'Нэр', source: '', hidden: false, position: 2 };
  const values = { [cardLists[0].key]: [service], [cardLists[1].key]: [review, { ...review, hidden: true }], [FAQ_KEY]: [] };
  const doc = parse(bakeHome(values));
  assert.equal(doc.querySelector('.bento > :first-child h3').textContent, service.title);
  assert.equal(doc.querySelector('.testi-grid > :nth-child(2) p').textContent, review.text);
  assert.ok(doc.querySelector('.testi-grid > :last-child').matches('.trust'));
  assert.equal(faqItems(doc).length, 0);
  restoreContent(doc);
  assert.equal(doc.querySelectorAll('[data-added-card]').length, 0);
  assert.deepEqual(faqItems(doc), faqItems(parse(home)));
  assert.equal(validCards(cardLists[0], [{ ...service, url: '' }]), false);
});

test('clinical export preserves structured body and invalidates the older review', () => {
  const source = { status: 'published', review: { hash: 'old' }, lastReviewed: '2026-01-01', sections: { what: [{ ul: ['Эхний', 'Хоёр'] }] } };
  const updated = reviewDraft(source, { 'sections/what/0/ul/1': 'Шинэ' });
  assert.equal(updated.status, 'draft');
  assert.equal(updated.review, undefined);
  assert.equal(updated.lastReviewed, undefined);
  assert.deepEqual(updated.sections.what[0].ul, ['Эхний', 'Шинэ']);
  assert.equal(source.status, 'published');
});

test('saved catalog, promo visibility and page metadata agree with the static homepage', () => {
  const services = [{ id: 'qa', c: 'exam', n: 'Үзлэг', d: 'Тайлбар', p: '₮50,000' }];
  const doc = parse(bake(home, '/', new Map([
    ['settings/site', { data: { phone: '99112233', promoEnabled: false } }],
    ['settings/catalog', { data: { services, packages: [] } }],
  ])));
  assert.equal(doc.querySelector('#treatList h3').textContent, 'Үзлэг');
  assert.equal(doc.querySelector('#promo').hidden, true);
  assert.equal(doc.querySelector('[data-site~="tel"]').getAttribute('href'), 'tel:+97699112233');
  const graph = JSON.parse(doc.querySelector('[type="application/ld+json"]').textContent)['@graph'];
  const clinic = graph.find(node => node['@type'] === 'MedicalClinic');
  assert.equal(clinic.hasOfferCatalog.itemListElement[0].itemListElement[0].price, '50000');
  assert.equal(clinic.telephone, '+97699112233');
});

test('homepage sections expose technology, catalog and booking fields without changing saved text IDs', () => {
  const doc = parse(home);
  const known = contentFields(doc, '/');
  assert.ok(known.some(({ group }) => group === 'Технологийн мөр'));
  assert.ok(known.some(({ group }) => group === 'Үйлчилгээний жагсаалт'));
  const intro = known.find(({ label }) => label === 'QPay төлбөрийн тайлбар');
  assert.equal(intro.group, 'Захиалгын маягт');
  const copy = 'Төлбөр төлсний дараа цаг баталгаажна.';
  assert.equal(parse(bakeHome({ [intro.id]: copy })).querySelector('[data-ub-copy="pending_payment"]').textContent, copy);
  doc.querySelectorAll('[data-ub-copy],[data-ub-submit]').forEach(node => node.remove());
  const previous = contentFields(doc, '/');
  assert.deepEqual(known.filter(({ label }) => !/^(Хүсэлтээр захиалах тайлбар|QPay төлбөрийн тайлбар|Хүсэлт илгээх товч|QPay төлөх товч|Шууд захиалах товч)$/.test(label)).map(({ id }) => id),
    previous.map(({ id }) => id));
});

test('the price page follows the saved catalog: hidden services stay hidden and prices are never editable text', () => {
  const page = readFileSync(new URL('../../une/index.html', import.meta.url), 'utf8');
  const services = [
    { id: 'a', c: 'exam', n: 'Үзлэг <b>', d: 'Тайлбар. Үнэ: 1ш тутамд.', t: '30 мин', p: '₮50,000' },
    { id: 'b', c: 'exam', n: 'Нуусан үзлэг', d: '', t: '20 мин', p: '₮30,000', hidden: true },
    { id: 'c', c: 'scar', n: 'TCA Peel', d: '', t: '45 мин', p: '₮80,000-с' },
  ];
  const doc = parse(bake(page, '/une', new Map([
    ['settings/site', { data: { phone: '99112233' } }],
    ['settings/catalog', { data: { services, packages: [] } }],
  ])));
  const list = doc.querySelector('#priceList');
  assert.deepEqual([...list.querySelectorAll('tbody tr')].map(row => [row.querySelector('th').textContent, row.querySelector('td').textContent]),
    [['Үзлэг <b> · 30 мин', '₮50,000 1ш тутамд'], ['TCA Peel · 45 мин', '₮80,000-с']]);
  assert.equal(list.querySelector('b'), null, 'catalog names are text, never HTML');
  assert.ok(!doc.body.textContent.includes('Нуусан үзлэг'));
  assert.deepEqual([...list.querySelectorAll('section')].map(section => section.id), ['exam', 'scar']);
  assert.equal(list.querySelector('section a').getAttribute('href'), '/emchilgee#exam');
  assert.equal(doc.querySelector('.cta__phone').getAttribute('href'), 'tel:+97699112233');
  const graph = JSON.parse(doc.querySelector('[type="application/ld+json"]').textContent)['@graph'];
  const offers = graph.find(node => node['@type'] === 'OfferCatalog').itemListElement.flatMap(group => group.itemListElement);
  assert.deepEqual(offers.map(o => o.itemOffered.name), ['Үзлэг <b>', 'TCA Peel']);
  assert.equal(offers[1].priceSpecification.minPrice, 80000);
  assert.ok(!JSON.stringify(graph).includes('Нуусан үзлэг'));
  assert.equal(graph.find(node => node['@type'] === 'MedicalClinic').telephone, '+97699112233');

  // Without a saved catalog the static table (catalog-defaults.js) stays; price cells are not content fields
  const untouched = parse(bake(page, '/une', new Map([['settings/site', { data: { phone: '99112233' } }]])));
  assert.equal(untouched.querySelector('#priceList').innerHTML, parse(page).querySelector('#priceList').innerHTML);
  const editable = contentFields(parse(page), '/une');
  assert.ok(editable.some(({ el }) => el.matches('h1')));
  assert.ok(editable.every(({ el }) => !el.closest('#priceList')));
});

test('the treatment hub follows the saved catalog: hidden services and emptied categories disappear', () => {
  const page = readFileSync(new URL('../../emchilgee/index.html', import.meta.url), 'utf8');
  const before = parse(page);
  const catalog = services => new Map([['settings/catalog', { data: { services, packages: [] } }]]);
  const rows = doc => [...doc.querySelectorAll('#hubList > section > .list > .row')];
  const sections = doc => [...doc.querySelectorAll('#hubList > section')].map(section => section.id);
  const contents = doc => [...doc.querySelectorAll('#hubList > .toc a')].map(a => a.getAttribute('href').slice(1));
  const markup = doc => doc.querySelector('#hubList').innerHTML.replace(/>\s+</g, '><').trim();
  assert.equal(rows(before).length, defaults.treatments.length);

  // Nothing saved: the file is served as built. Settings without a catalog: the static list stays as it is.
  assert.equal(bake(page, '/emchilgee', new Map()), page);
  const untouched = parse(bake(page, '/emchilgee', new Map([['settings/site', { data: { phone: '99112233' } }]])));
  assert.equal(untouched.querySelector('#hubList').innerHTML, before.querySelector('#hubList').innerHTML);
  assert.equal(untouched.querySelector('.cta__phone').getAttribute('href'), 'tel:+97699112233');

  // A saved catalog equal to the repo defaults is drawn exactly like the static build (one renderer)
  assert.equal(markup(parse(bake(page, '/emchilgee', catalog(defaults.treatments)))), markup(before));

  // One service hidden in admin: its row is gone, everything else stays where it was
  const gone = defaults.treatments.find(t => defaults.treatments.filter(other => other.c === t.c).length > 1);
  const doc = parse(bake(page, '/emchilgee', catalog(defaults.treatments.map(t => t.id === gone.id ? { ...t, hidden: true } : t))));
  assert.ok(before.getElementById('t-' + gone.id));
  assert.equal(doc.getElementById('t-' + gone.id), null);
  assert.deepEqual(rows(doc).map(row => row.id), rows(before).map(row => row.id).filter(id => id !== 't-' + gone.id));
  assert.deepEqual(sections(doc), sections(before));
  assert.deepEqual(contents(doc), sections(before));
  assert.equal(doc.querySelector('.disclaimer').textContent, before.querySelector('.disclaimer').textContent);

  // Every service of a category hidden: no empty section, no dead entry in the contents list, and /une stops linking to it
  const empty = sections(before).at(-1);
  const records = catalog(defaults.treatments.map(t => t.c === empty ? { ...t, hidden: true } : t));
  const without = parse(bake(page, '/emchilgee', records));
  assert.deepEqual(sections(without), sections(before).slice(0, -1));
  assert.deepEqual(contents(without), sections(without));
  assert.equal(without.getElementById(empty), null);
  const prices = parse(bake(readFileSync(new URL('../../une/index.html', import.meta.url), 'utf8'), '/une', records));
  const links = [...prices.querySelectorAll('#priceList a[href^="/emchilgee#"]')].map(a => a.getAttribute('href').split('#')[1]);
  assert.deepEqual(links, sections(without), 'every hub link of the price page has its section on the hub');
});

test('hub rows are catalog text with the build-time page links; intros and page cards survive the bake and stay editable', () => {
  const built = readFileSync(new URL('../../emchilgee/index.html', import.meta.url), 'utf8');
  const mapping = { a: '/emchilgee/arisnii-uzleg', c: 'https://example.org/x', missing: '/emchilgee/none' };
  // A hub as the build writes it once treatment pages are published: page mapping, an intro and a page card
  const extra = '<p class="t-intro">Чиглүүлэх текст</p><div class="hub-cards t-cards"><a class="hub-card" href="/emchilgee/arisnii-uzleg"><h3>Арьсны үзлэг</h3><p>Товч</p></a></div>';
  const page = built.replace(/id="hubList"(?: data-pages="[^"]*")?/, () => `id="hubList" data-pages="${JSON.stringify(mapping).replaceAll('"', '&quot;')}"`)
    .replace(/(<section id="acne"[^>]*>\s*<h2[^>]*>[^<]*<\/h2>)/, (_, head) => head + extra);
  const before = parse(page);
  assert.ok(before.querySelector('#acne > .t-cards') && before.querySelector('#hubList').dataset.pages);
  const services = [
    { id: 'a', c: 'acne', n: 'Үзлэг <b>', d: 'Тайлбар & "ишлэл"', t: '30 мин', p: '₮50,000' },
    { id: 'b', c: 'acne', n: 'Нуусан үзлэг', d: '', p: '₮30,000', hidden: true },
    { id: 'c', c: 'exam', n: 'TCA Peel', d: '', t: '45 мин', p: '₮80,000-с' },
    { id: 'd', c: 'iv', n: 'Нуусан дусал', p: '₮1', hidden: true },
    { id: 'e', c: 'no-such-category', n: 'Шинэ ангиллын үйлчилгээ', p: '₮10,000' },
    { id: 'f', c: 'exam', n: '   ', p: '₮1' },
  ];
  const intro = contentFields(before, '/emchilgee').find(({ el }) => el.matches('.t-intro'));
  const doc = parse(bake(page, '/emchilgee', new Map([
    ['public_content/emchilgee', { data: { values: JSON.stringify({ [intro.id]: 'Засварласан текст' }) } }],
    ['settings/catalog', { data: { services, packages: [] } }],
  ])));
  const list = doc.querySelector('#hubList');
  assert.deepEqual([...list.querySelectorAll(':scope > section')].map(section => section.id), ['exam', 'acne', 'busad']);
  assert.deepEqual([...list.querySelectorAll('.toc a')].map(a => a.getAttribute('href')), ['#exam', '#acne', '#busad']);
  assert.deepEqual([...list.querySelectorAll('.row h3')].map(h => h.textContent), ['TCA Peel', 'Үзлэг <b>', 'Шинэ ангиллын үйлчилгээ']);
  assert.equal(list.querySelector('.row b'), null, 'catalog names are text, never HTML');
  assert.ok(!list.textContent.includes('Нуусан'));
  assert.equal(doc.querySelector('#t-a p').textContent, 'Тайлбар & "ишлэл"');
  assert.ok(doc.querySelector('#t-a .row__meta').textContent.includes('₮50,000'));
  // Links: a published page from the build-time mapping, booking otherwise; a foreign address is never used
  assert.equal(doc.getElementById('t-a').getAttribute('href'), '/emchilgee/arisnii-uzleg');
  assert.ok(doc.getElementById('t-a').textContent.includes('Дэлгэрэнгүй'));
  assert.equal(doc.getElementById('t-c').getAttribute('href'), '/#contact');
  assert.equal(doc.getElementById('t-e').getAttribute('href'), '/#contact');
  // The static part of the section: kept under its heading, with the saved text edit, and still restorable
  const acne = doc.getElementById('acne');
  assert.ok(acne.firstElementChild.matches('h2') && acne.lastElementChild.matches('.list'), 'heading first, rows last');
  assert.deepEqual([...acne.children].filter(el => el.matches('.t-intro, .t-cards')).map(el => el.className), ['t-intro', 'hub-cards t-cards']);
  assert.equal(acne.querySelector('.t-cards .hub-card').getAttribute('href'), '/emchilgee/arisnii-uzleg');
  assert.equal(acne.querySelector('.t-intro').textContent, 'Засварласан текст');
  restoreContent(doc);
  assert.equal(acne.querySelector('.t-intro').textContent, 'Чиглүүлэх текст');
  assert.equal(doc.querySelector('[data-content-original]'), null);

  // The text editor: catalog rows, category headings and the contents list are never fields; the rest keeps its IDs
  const editable = contentFields(before, '/emchilgee');
  assert.ok(editable.some(({ el }) => el.matches('h1')));
  assert.ok(editable.some(({ el }) => el.matches('.t-cards h3')));
  assert.ok(editable.every(({ el }) => !el.closest('#hubList .list, #hubList .toc') && !el.matches('#hubList h2')));
  assert.ok(editable.length < 60, 'the hub is a short page for the editor, not one field per catalog cell: ' + editable.length);
  const ids = fields => fields.map(({ id }) => id);
  const kept = contentFields(doc, '/emchilgee').filter(({ el }) => !el.closest('#hubList') || el.closest('#acne'));
  assert.deepEqual(ids(kept), ids(editable.filter(({ el }) => !el.closest('#hubList') || el.closest('#acne'))), 'a catalog change does not move field IDs');
  const plain = contentFields(parse(built), '/emchilgee');
  assert.ok(plain.every(({ el }) => !el.closest('.row')) && plain.some(({ el }) => el.matches('.lead')));
});

test('the hub as the build writes it with published pages survives the bake: page links, cards, and one renderer', () => {
  const R = browser.SKINAID_RENDER;
  const linked = defaults.treatments.find(t => t.c === 'acne');
  const ctx = { site, catalog: defaults, R, pageUrl: () => null, preview: false, linkOk: () => true, ldJson: '{}' };
  const html = renderHub(hub, { ...ctx, byId: { [linked.id]: '/emchilgee/batga' },
    pages: [{ slug: 'batga', name: 'Батганы эмчилгээ', summary: 'Товч тайлбар', category: 'acne' }] });
  const check = doc => {
    assert.equal(doc.querySelector('#acne > .hub-cards > a.hub-card').getAttribute('href'), '/emchilgee/batga');
    assert.equal(doc.getElementById('t-' + linked.id).getAttribute('href'), '/emchilgee/batga');
    assert.ok([...doc.querySelectorAll('#hubList .row')].filter(row => row.id !== 't-' + linked.id).every(row => row.getAttribute('href') === '/#contact'));
  };
  const built = parse(html);
  assert.deepEqual(JSON.parse(built.querySelector('#hubList').dataset.pages), { [linked.id]: '/emchilgee/batga' });
  check(built);
  const baked = parse(bake(html, '/emchilgee', new Map([['settings/catalog', { data: { services: defaults.treatments, packages: [] } }]])));
  check(baked);
  const markup = doc => doc.querySelector('#hubList').innerHTML.replace(/>\s+</g, '><').trim();
  assert.equal(markup(baked), markup(built));
  assert.ok(!renderHub(hub, { ...ctx, byId: {}, pages: [] }).includes('data-pages'), 'no mapping attribute while no page is published');
});

test('hub edge cases: a broken page mapping, an empty catalog and a service with variants', () => {
  const built = readFileSync(new URL('../../emchilgee/index.html', import.meta.url), 'utf8');
  const services = [
    { id: 'a', c: 'exam', n: 'Үзлэг', d: 'Тайлбар', p: '₮50,000' },
    { id: 'b', c: 'laser', n: 'Diode лазер', d: '', t: '15 мин', p: '₮22,000-с', v: [{ n: 'Суга', t: '15 мин', p: '₮44,000' }, { n: '  ' }, { n: 'Шилбэ', p: '₮77,000' }] },
  ];
  const records = list => new Map([['settings/catalog', { data: { services: list, packages: [] } }]]);
  // A mapping the bake cannot read never stops the deploy: every row falls back to booking
  for (const bad of ['{not json', 'null', '[1]', '&quot;text&quot;']) {
    const doc = parse(bake(built.replace(/id="hubList"(?: data-pages="[^"]*")?/, () => `id="hubList" data-pages="${bad}"`), '/emchilgee', records(services)));
    assert.equal(doc.getElementById('t-a').getAttribute('href'), '/#contact', bad);
  }
  // Variants (UB Beauty) are listed inside their row, as on the home page
  const doc = parse(bake(built, '/emchilgee', records(services)));
  const multi = doc.getElementById('t-b');
  assert.ok(multi.matches('div.row.row--multi'));
  assert.deepEqual([...multi.querySelectorAll('.row__vars li strong')].map(el => el.textContent), ['Суга', 'Шилбэ']);
  assert.equal(multi.querySelector('.row__link').getAttribute('href'), '/#contact');
  // A saved catalog with nothing visible empties the list — the same rule as the home list and the price page
  const price = readFileSync(new URL('../../une/index.html', import.meta.url), 'utf8');
  for (const none of [[], [{ id: 'a', c: 'exam', n: 'Үзлэг', hidden: true }]]) {
    const empty = parse(bake(built, '/emchilgee', records(none)));
    assert.equal(empty.querySelector('#hubList').children.length, 0);
    assert.equal(parse(bake(price, '/une', records(none))).querySelector('#priceList').children.length, 0);
    assert.ok(empty.querySelector('h1') && empty.querySelector('.disclaimer'));
  }
});

test('hub field IDs do not depend on which other categories the catalog shows', () => {
  const built = readFileSync(new URL('../../emchilgee/index.html', import.meta.url), 'utf8');
  // Two categories whose intros share a sentence — the usual way a value-based field ID collides
  const same = '<p class="t-same">Эмчид хандаж <a href="/#contact">цаг захиалаарай</a>.</p>';
  const page = ['acne', 'glow'].reduce((html, key) => html.replace(new RegExp(`(<section id="${key}"[^>]*>\\s*<h2[^>]*>[^<]*</h2>)`), (_, head) => head + same), built);
  const link = (doc, key) => contentFields(doc, '/emchilgee').find(({ el, kind }) => kind === 'text' && el.matches(`#${key} .t-same a`));
  const hidden = defaults.treatments.map(t => t.c === 'acne' ? { ...t, hidden: true } : t);
  const records = values => new Map([
    ['public_content/emchilgee', { data: { values: JSON.stringify(values) } }],
    ['settings/catalog', { data: { services: hidden, packages: [] } }],
  ]);
  // What the editor and the live page see: the baked page, where the «acne» section is gone
  const live = parse(bake(page, '/emchilgee', records({})));
  assert.equal(live.getElementById('acne'), null);
  const glow = link(live, 'glow');
  const source = parse(page);
  assert.equal(link(source, 'glow').id, glow.id, 'the same field has the same ID before and after the bake');
  assert.notEqual(link(source, 'acne').id, glow.id);
  // An edit saved for the «glow» link lands on it; an old edit of the hidden «acne» link never moves over to it
  assert.equal(parse(bake(page, '/emchilgee', records({ [glow.id]: 'цаг аваарай' }))).querySelector('#glow .t-same a').textContent, 'цаг аваарай');
  assert.equal(parse(bake(page, '/emchilgee', records({ [link(source, 'acne').id]: 'өөр текст' }))).querySelector('#glow .t-same a').textContent, 'цаг захиалаарай');
  // Every field that is on both pages keeps its ID
  const ids = doc => new Map(contentFields(doc, '/emchilgee').map(({ id, el, kind }) => [id, kind + ' ' + el.tagName + ' ' + (el.closest('section[id]')?.id || '')]));
  const after = ids(live);
  for (const [id, where] of ids(source)) if (!where.endsWith(' acne')) assert.equal(after.get(id), where, id);
  assert.equal(after.size, [...ids(source).values()].filter(where => !where.endsWith(' acne')).length);
});

test('a catalog change moves the sitemap date of the pages that print catalog rows, and only of those', () => {
  assert.deepEqual(lastmodKeys('/emchilgee'), ['public_content/emchilgee', 'settings/site', 'settings/catalog']);
  assert.deepEqual(lastmodKeys('/une'), ['public_content/une', 'settings/site', 'settings/catalog']);
  assert.deepEqual(lastmodKeys('/'), ['public_content/home', 'settings/site', 'settings/home', 'settings/catalog']);
  for (const path of ['/privacy', '/holboo-barih', '/emchilgee/batga']) assert.ok(!lastmodKeys(path).includes('settings/catalog'), path);
});

test('the contact page takes phone, e-mail and hours from the saved settings and keeps its page name in sync', () => {
  const page = readFileSync(new URL('../../holboo-barih/index.html', import.meta.url), 'utf8');
  const before = parse(page);
  const title = contentFields(before, '/holboo-barih').find(({ label }) => label === 'Хуудасны гарчиг');
  const doc = parse(bake(page, '/holboo-barih', new Map([
    ['public_content/holboo-barih', { data: { values: JSON.stringify({ [title.id]: 'Холбоо барих | SkinAid' }) } }],
    ['settings/site', { data: { phone: '99112233', email: 'hello@example.org', hours: 'Даваа–Баасан 10:00–18:00' } }],
  ])));
  const info = doc.querySelector('#hayag .info');
  assert.equal(info.querySelector('[data-site~="hours"]').textContent, 'Даваа–Баасан 10:00–18:00');
  assert.equal(info.querySelector('[data-site~="tel"]').getAttribute('href'), 'tel:+97699112233');
  assert.equal(info.querySelector('[data-site~="mailto"]').getAttribute('href'), 'mailto:hello@example.org');
  assert.equal(doc.querySelector('.map iframe').getAttribute('src'), before.querySelector('.map iframe').getAttribute('src'));
  const graph = JSON.parse(doc.querySelector('[type="application/ld+json"]').textContent)['@graph'];
  assert.equal(graph.find(node => node['@type'] === 'ContactPage').name, 'Холбоо барих | SkinAid');
});

test('an uploaded video is baked into the home page, the menu link of sub pages follows, and the live pass agrees', async () => {
  const { videoItems, videosToStored, VIDEO_KEY } = await import('../../assets/js/site-content.js');
  const url = 'https://abcd1234efgh5678.public.blob.vercel-storage.com/video/0123456789abcdef0123456789abcdef.mp4';
  const statics = videoItems(parse(home));
  const stored = videosToStored({ [VIDEO_KEY]: [{ url, title: 'Шинэ <бичлэг>', hidden: false }, ...statics] }, statics);
  const html = bakeHome(stored);
  const doc = parse(html);
  const cards = [...doc.querySelectorAll('#videos [data-videos] > a.video')];
  assert.equal(cards.length, statics.length + 1);
  assert.equal(cards[0].dataset.videoSrc, url);
  assert.equal(cards[0].querySelector('img').getAttribute('src'), url.replace(/\.mp4$/, '.jpg'));
  assert.equal(cards[0].querySelector('.video__title').textContent, 'Шинэ <бичлэг>');
  assert.deepEqual(cards.slice(1).map(a => a.dataset.videoSrc), statics.map(v => v.url), 'static videos keep their order after it');
  assert.ok(doc.querySelector('script[data-content-snapshot]'));
  // Хөтөч дээрх амьд дамжлага (site-content-live.js): сэргээгээд ижил өгөгдлөөр дахин зурахад ижил картууд
  const before = doc.querySelector('#videos [data-videos]').innerHTML;
  restoreContent(doc);
  assert.deepEqual(videoItems(doc).map(v => v.url), statics.map(v => v.url));
  renderPublicContent(doc, '/', JSON.parse(JSON.stringify(stored)), {});
  assert.equal(doc.querySelector('#videos [data-videos]').innerHTML, before);
  // Дэд хуудас: нүүрний бичлэгийг common-оор авна
  const privacy = readFileSync(new URL('../../privacy/index.html', import.meta.url), 'utf8');
  const only = { [VIDEO_KEY]: [], 'video-extra': [{ url, title: '', hidden: false, at: 0 }] };
  const sub = parse(bake(privacy, '/privacy', new Map([['public_content/home', { data: { values: JSON.stringify(only) } }]])));
  assert.ok([...sub.querySelectorAll('[data-videos-link]')].every(el => !el.hidden));
  assert.equal(sub.querySelector('[data-video-src], a.video'), null, 'sub pages carry no video card (only the snapshot names the file)');
});
