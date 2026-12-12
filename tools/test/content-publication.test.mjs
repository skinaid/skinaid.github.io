import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { bake } from '../../deployment/build.mjs';
import { contentFields, renderPublicContent, restoreContent, cardLists, validCards, FAQ_KEY, faqItems } from '../../assets/js/site-content.js';
import { reviewDraft } from '../../admin/clinical-content.js';

const home = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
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
