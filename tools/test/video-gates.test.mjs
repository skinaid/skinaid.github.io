// Админаас оруулсан (хадгалах сан дахь) бичлэг: сайтын гурван шалгуур нэг дүрэмтэй, хадгалах хэлбэр нь кодыг буцаахад аюулгүй.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import * as now from '../../assets/js/site-content.js';
import * as old from './fixtures/site-content-d1ec4da.js';

const { VIDEO_KEY, VIDEO_EXTRA_KEY, MAX_VIDEOS, hostedVideo, hostedVideoId, validVideos, validVideoList, videoList, videosToMemory, videosToStored,
  videoCardsHTML, videoItems, videoPoster, renderPublicContent, restoreContent, parseContent, VIDEO_SRC_PATTERNS } = now;

const read = (path) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const homeHtml = read('index.html');
const privacyHtml = read('privacy/index.html');
const parse = (html) => new JSDOM(html).window.document;
const statics = videoItems(parse(homeHtml));

// Манай цорын ганц сан (skinaid-video): хост нь гурван шалгуурт тогтмол
const STORE = '5zpkqq2ikwuk26te';
const HOST = `https://${STORE}.public.blob.vercel-storage.com`;
const hex = (n) => String(n).padStart(32, '0');
const H = (n) => `${HOST}/video/${hex(n)}.mp4`;
const yt = (id) => 'https://youtu.be/' + id;
const item = (url, title = '', hidden = false) => ({ url, title, hidden });
const cardUrls = (doc) => [...doc.querySelectorAll('#videos [data-videos] > a.video')].map((a) => a.dataset.videoSrc || a.dataset.videoId);
const other = (store) => `https://${store}.public.blob.vercel-storage.com/video/${hex(1)}.mp4`;

const ACCEPT = [
  H(1),
  `${HOST}/video/0123456789abcdef0123456789abcdef.mp4`,
  `${HOST}/video/${'f'.repeat(32)}.mp4`,
  `${HOST}/video/${hex(7)}.mp4`,
];
const REJECT = [
  // Өөр сан (хэлбэр нь зөв ч манайх биш) — хост тогтмол
  other('abcd1234efgh5678'), other('abcd'), other('a1'.repeat(31) + 'z'), other('5zpkqq2ikwuk26tf'), other('5zpkqq2ikwuk26t'),
  other('5zpkqq2ikwuk26tee'), other('x5zpkqq2ikwuk26te'), other('5ZPKQQ2IKWUK26TE'), other('5zpkqq2ikwuk26te.evil'),
  H(1).replace('https:', 'http:'),
  'https://abc.public.blob.vercel-storage.com/video/' + hex(1) + '.mp4',
  'https://' + 'a'.repeat(64) + '.public.blob.vercel-storage.com/video/' + hex(1) + '.mp4',
  'https://ab-cd.public.blob.vercel-storage.com/video/' + hex(1) + '.mp4',
  `https://evil.${STORE}.public.blob.vercel-storage.com/video/${hex(1)}.mp4`,
  `https://${STORE}.private.blob.vercel-storage.com/video/${hex(1)}.mp4`,
  `https://${STORE}.blob.vercel-storage.com/video/${hex(1)}.mp4`,
  `https://${STORE}.public.blob.vercel-storage.com.evil.example/video/${hex(1)}.mp4`,
  `https://evil.example/${STORE}.public.blob.vercel-storage.com/video/${hex(1)}.mp4`,
  `https://user@${STORE}.public.blob.vercel-storage.com/video/${hex(1)}.mp4`,
  `https://${STORE}.public.blob.vercel-storage.com:443/video/${hex(1)}.mp4`,
  `https://${STORE}.public.blob.vercel-storage.com//video/${hex(1)}.mp4`,
  `${HOST}/video/../video/${hex(1)}.mp4`,
  `${HOST}/videos/${hex(1)}.mp4`,
  `${HOST}/${hex(1)}.mp4`,
  `${HOST}/video/sub/${hex(1)}.mp4`,
  `${HOST}/video/${hex(1).slice(1)}.mp4`,                 // 31 тэмдэгт
  `${HOST}/video/${hex(1)}0.mp4`,                         // 33 тэмдэгт
  `${HOST}/video/${'A'.repeat(32)}.mp4`,                  // том үсэг
  `${HOST}/video/${'g'.repeat(32)}.mp4`,                  // hex биш
  `${HOST}/video/${hex(1)}-AbCd12.mp4`,                   // сангийн санамсаргүй дагавар
  `${HOST}/video/${hex(1)}.mov`,
  `${HOST}/video/${hex(1)}.MP4`,
  `${HOST}/video/${hex(1)}.jpg`,
  `${HOST}/video/${hex(1)}.mp4?download=1`,
  `${HOST}/video/${hex(1)}.mp4#t=1`,
  `${HOST}/video/${hex(1)}.mp4/`,
  `${HOST}/video/${hex(1)}.mp4" onerror="1`,
  ' ' + H(1), H(1) + ' ', H(1) + '\n', '\n' + H(1),
  `//${STORE}.public.blob.vercel-storage.com/video/${hex(1)}.mp4`,
  'javascript:' + H(1), 'data:video/mp4;base64,AAAA', 'blob:' + H(1), '', null, undefined, 42, {}, [H(1)],
];

test('hosted video: only the store-issued name on OUR public Blob store is accepted', () => {
  for (const url of ACCEPT) assert.equal(hostedVideo(url), url, url);
  for (const url of REJECT) assert.equal(hostedVideo(url), null, JSON.stringify(url));
  assert.equal(hostedVideoId(H(5)), hex(5));
  assert.equal(hostedVideoId(yt('dQw4w9WgXcQ')), null);
  assert.equal(videoPoster(H(5)), `${HOST}/video/${hex(5)}.jpg`, 'cover image sits next to the video, same name');
});

test('the player (main.js) carries the very same two patterns as the validator', () => {
  const main = read('assets/js/main.js');
  const literal = (name) => {
    const found = main.match(new RegExp('const ' + name + ' = /(.+)/;'));
    assert.ok(found, name + ' literal in main.js');
    return found[1];
  };
  const [local, hosted] = VIDEO_SRC_PATTERNS;
  assert.equal(literal('VIDEO_LOCAL'), local.source);
  assert.equal(literal('VIDEO_HOSTED'), hosted.source);
  assert.equal(local.flags + hosted.flags, '');
  // Тоглуулагчид өөр зөвшөөрлийн хэв үлдээгүй
  assert.equal((main.match(/\\\.mp4/g) || []).length, 2, 'exactly two .mp4 patterns in main.js');
  const again = new RegExp(literal('VIDEO_HOSTED'));
  for (const url of ACCEPT) assert.ok(again.test(url), url);
  for (const url of REJECT) assert.equal(typeof url === 'string' && again.test(url), false, JSON.stringify(url));
});

test('the server (video-store.js) refuses every address the site would refuse: same pattern, same names', async () => {
  const text = read('api/_lib/video-store.js');
  const literal = (name) => {
    const found = text.match(new RegExp('^export const ' + name + ' = /(.+)/;$', 'm'));
    assert.ok(found, name + ' literal in video-store.js');
    return found[1];
  };
  const [, hosted] = VIDEO_SRC_PATTERNS;
  assert.equal(literal('HOSTED_VIDEO'), hosted.source);
  // Модулийг ачаалж (SDK-г импортлохгүй — lazy) экспортыг нь ижил матрицаар шалгана
  const store = await import('../../api/_lib/video-store.js');
  assert.equal(store.HOSTED_VIDEO.source, hosted.source);
  assert.equal(store.HOSTED_VIDEO.flags, '');
  for (const url of ACCEPT) assert.ok(store.HOSTED_VIDEO.test(url), url);
  for (const url of REJECT) assert.equal(typeof url === 'string' && store.HOSTED_VIDEO.test(url), false, JSON.stringify(url));
  // Объектын нэр: сайтын хаягийн сүүлийн хэсэг яг серверийн өгдөг нэр (`video/<32 hex>.mp4` | `.jpg`)
  assert.equal(literal('VIDEO_OBJECT'), '^video\\/[0-9a-f]{32}\\.(mp4|jpg)$');
  for (const url of ACCEPT) {
    const name = new URL(url).pathname.slice(1);
    assert.ok(store.VIDEO_OBJECT.test(name), name);
    assert.ok(store.VIDEO_OBJECT.test(new URL(videoPoster(url)).pathname.slice(1)), 'cover of ' + name);
    assert.ok(store.VIDEO_ID.test(hostedVideoId(url)), 'id of ' + name);
  }
  for (const name of ['video/' + hex(1) + '.mov', 'video/' + hex(1), 'videos/' + hex(1) + '.mp4', 'video/' + hex(1) + '.mp4 ', 'video/' + hex(1).toUpperCase().replace(/0/g, 'A') + '.mp4', 'video/x/' + hex(1) + '.mp4', hex(1) + '.mp4']) {
    assert.equal(store.VIDEO_OBJECT.test(name), false, name);
  }
});

test('stored video-items keeps the old rule; the full list also takes hosted videos', () => {
  const mixed = [item(H(1), 'Шинэ'), item(yt('dQw4w9WgXcQ')), item('/assets/video/ipl.mp4', '', true)];
  assert.equal(validVideos(mixed), false, 'the stored key never holds a hosted video');
  assert.ok(validVideoList(mixed));
  assert.ok(validVideoList([]));
  assert.equal(validVideoList([item('https://example.org/x.mp4')]), false);
  assert.equal(validVideoList([{ url: H(1), title: '' }]), false);
  assert.equal(validVideoList([item(H(1), 'x'.repeat(121))]), false);
  assert.ok(validVideoList(Array.from({ length: MAX_VIDEOS }, (_, i) => item(H(i)))));
  assert.equal(validVideoList(Array.from({ length: MAX_VIDEOS + 1 }, (_, i) => item(H(i)))), false);
});

test('a hosted video renders as the same card as a site video; unknown items render nothing', () => {
  const html = videoCardsHTML([item(H(3), '<b>Шинэ</b> "x"')]);
  const doc = parse('<div id="g">' + html + '</div>');
  const card = doc.querySelector('#g > a');
  assert.equal(card.className, 'video video--short');
  assert.equal(card.dataset.videoSrc, H(3));
  assert.equal(card.getAttribute('href'), H(3));
  assert.equal(card.querySelector('.video__media img').getAttribute('src'), `${HOST}/video/${hex(3)}.jpg`);
  assert.equal(card.querySelector('.video__title').textContent, '<b>Шинэ</b> "x"');
  assert.equal(card.querySelector('b'), null);
  assert.equal(card.target, '', 'opens in place, not a new tab');
  const legacy = [item('/assets/video/ipl.mp4', 'IPL'), item(yt('dQw4w9WgXcQ'), 'YT'), item('https://www.youtube.com/shorts/dQw4w9WgXcQ')];
  assert.equal(videoCardsHTML(legacy), old.videoCardsHTML(legacy), 'cards of the old kinds are byte-identical');
  assert.equal(videoCardsHTML([item('https://example.org/x.mp4', 'x')]), '', 'never a YouTube card with v=null');
});

test('full list = base + extras at their positions; stored ⇄ working form round-trips', () => {
  const base = [item(yt('aaaaaaaaaaa'), 'A'), item('/assets/video/ipl.mp4', 'B', true), item(yt('ccccccccccc'), 'C')];
  const cases = {
    'defaults, nothing stored': {},
    'defaults + other keys': { 'x1': 'текст' },
    'edited base, no uploads': { [VIDEO_KEY]: base },
    'empty list': { [VIDEO_KEY]: [] },
    'static base + upload on top': { [VIDEO_KEY]: [item(H(1), 'Шинэ'), ...statics] },
    'static base + uploads inside and at the end': { [VIDEO_KEY]: [statics[0], item(H(1)), ...statics.slice(1), item(H(2), 'Сүүлд', true)] },
    'edited base + uploads': { [VIDEO_KEY]: [item(H(1)), base[0], item(H(2), '', true), base[1], base[2], item(H(3))] },
    'uploads only': { [VIDEO_KEY]: [item(H(1)), item(H(2))] },
  };
  for (const [name, memory] of Object.entries(cases)) {
    const stored = videosToStored(memory, statics);
    if (Object.hasOwn(stored, VIDEO_KEY)) assert.ok(validVideos(stored[VIDEO_KEY]), name + ': stored base passes the old rule');
    for (const extra of stored[VIDEO_EXTRA_KEY] || []) {
      assert.deepEqual(Object.keys(extra).sort(), ['at', 'hidden', 'title', 'url'], name);
      assert.ok(hostedVideo(extra.url) && Number.isSafeInteger(extra.at) && extra.at >= 0, name);
    }
    assert.deepEqual(videosToMemory(JSON.parse(JSON.stringify(stored)), statics), memory, name + ': round trip');
    const full = videoList(stored, statics);
    assert.deepEqual(full, Object.hasOwn(memory, VIDEO_KEY) ? memory[VIDEO_KEY] : null, name + ': site list = editor list');
  }
  // Оруулсан бичлэггүй бол хадгалах хэлбэр яг хуучнаараа (нэг ч тэмдэгт зөрөхгүй)
  for (const legacy of [{}, { a: 1 }, { [VIDEO_KEY]: base }, { [VIDEO_KEY]: [] }, { [VIDEO_KEY]: statics }]) {
    assert.equal(videosToStored(legacy, statics), legacy);
    assert.equal(videosToMemory(legacy, statics), legacy);
  }
  // Суурь нь анхдагчтай ижил бол түлхүүр бичихгүй: «анхны бичлэгүүд» шинэчлэгдэхэд дагаж шинэчлэгдэнэ
  const top = videosToStored({ [VIDEO_KEY]: [item(H(1), 'Шинэ'), ...statics] }, statics);
  assert.deepEqual(top, { [VIDEO_EXTRA_KEY]: [{ url: H(1), title: 'Шинэ', hidden: false, at: 0 }] });
  const edited = videosToStored({ [VIDEO_KEY]: [base[0], item(H(1)), base[1]] }, statics);
  assert.deepEqual(edited, { [VIDEO_KEY]: [base[0], base[1]], [VIDEO_EXTRA_KEY]: [{ url: H(1), title: '', hidden: false, at: 1 }] });
  const none = videosToStored({ [VIDEO_KEY]: [item(H(1))] }, statics);
  assert.deepEqual(none[VIDEO_KEY], [], 'only uploads: the base is stored as an explicit empty list');
});

test('extras are checked one by one: a bad one is skipped, unknown ones survive a save untouched', () => {
  const base = [item(yt('aaaaaaaaaaa'), 'A'), item(yt('bbbbbbbbbbb'), 'B')];
  const future = { url: 'https://cdn.example/clip.m3u8', title: 'Ирээдүйн төрөл', hidden: false, at: 1, kind: 'hls' };
  const junk = [null, 7, 'x', { url: H(9), title: '', hidden: false }, { url: H(9), title: '', hidden: false, at: -1 }, { url: H(9), title: '', hidden: false, at: 1.5 },
    { url: H(9), title: '', hidden: false, at: '0' }, { url: H(9), title: 5, hidden: false, at: 0 }, { url: H(9), title: '', hidden: 'no', at: 0 }, future];
  const stored = { [VIDEO_KEY]: base, [VIDEO_EXTRA_KEY]: [{ url: H(2), title: 'Хоёр', hidden: false, at: 99 }, ...junk, { url: H(1), title: 'Нэг', hidden: true, at: 0 }] };
  assert.deepEqual(videoList(stored, statics), [item(H(1), 'Нэг', true), ...base, item(H(2), 'Хоёр')], 'sorted by position, out-of-range goes last');
  const memory = videosToMemory(stored, statics);
  assert.deepEqual(memory[VIDEO_KEY], [item(H(1), 'Нэг', true), ...base, item(H(2), 'Хоёр')]);
  assert.deepEqual(memory[VIDEO_EXTRA_KEY], junk, 'what this code cannot read stays aside, untouched');
  const back = videosToStored(memory, statics);
  assert.deepEqual(back[VIDEO_KEY], base);
  assert.deepEqual(back[VIDEO_EXTRA_KEY], [{ url: H(1), title: 'Нэг', hidden: true, at: 0 }, { url: H(2), title: 'Хоёр', hidden: false, at: 3 }, ...junk]);
  // Нэг ч хүчинтэй мөргүй бол юу ч өөрчлөгдөхгүй; массив биш утгыг хөндөхгүй
  for (const extra of [junk, 'garbage', null, { at: 0 }]) {
    const odd = { [VIDEO_KEY]: base, [VIDEO_EXTRA_KEY]: extra };
    assert.deepEqual(videoList(odd, statics), base);
    assert.equal(videosToMemory(odd, statics), odd);
    assert.deepEqual(videosToStored(odd, statics), odd);
  }
  assert.equal(videoList({ [VIDEO_EXTRA_KEY]: junk }, statics), null, 'nothing usable stored → static cards stay');
  // Суурь хүчингүй бол өмнөх шиг хэсэг нуугдана; оруулсан бичлэг алдагдахгүй (хадгалсан хэлбэртээ үлдэнэ)
  const broken = { [VIDEO_KEY]: [item('https://example.org/')], [VIDEO_EXTRA_KEY]: [{ url: H(1), title: '', hidden: false, at: 0 }] };
  assert.deepEqual(videoList(broken, statics), []);
  assert.equal(videosToMemory(broken, statics), broken);
  assert.equal(videoList({ [VIDEO_EXTRA_KEY]: broken[VIDEO_EXTRA_KEY] }, undefined), null, 'unknown base → nothing to merge into');
});

test('home page: uploads merge into the static cards, hide, restore; more than 20 shows the first 20', () => {
  const doc = parse(homeHtml);
  const section = doc.querySelector('#videos');
  const links = [...doc.querySelectorAll('[data-videos-link]')];
  const staticUrls = statics.map((v) => v.url);
  assert.ok(staticUrls.length >= 2, 'the site ships static videos');

  renderPublicContent(doc, '/', { [VIDEO_EXTRA_KEY]: [{ url: H(1), title: 'Шинэ бичлэг', hidden: false, at: 0 }, { url: H(2), title: '', hidden: true, at: 1 },
    { url: H(3), title: '', hidden: false, at: 3 }] }, {}, true);
  assert.deepEqual(cardUrls(doc), [H(1), staticUrls[0], H(3), ...staticUrls.slice(1)], 'hidden upload is not rendered, positions are kept');
  assert.equal(section.querySelector('a.video .video__title').textContent, 'Шинэ бичлэг');
  assert.equal(section.hidden, false);
  restoreContent(doc);
  assert.deepEqual(cardUrls(doc), staticUrls, 'restore → static cards');

  // Суурийг админ зассан + оруулсан бичлэг
  const base = [item(yt('aaaaaaaaaaa'), 'A'), item(staticUrls[0], 'B')];
  renderPublicContent(doc, '/', { [VIDEO_KEY]: base, [VIDEO_EXTRA_KEY]: [{ url: H(1), title: '', hidden: false, at: 1 }] }, {}, true);
  assert.deepEqual(cardUrls(doc), ['aaaaaaaaaaa', H(1), staticUrls[0]]);
  restoreContent(doc);

  // Бүгд нуугдсан → хэсэг, цэсний холбоос нуугдана
  renderPublicContent(doc, '/', { [VIDEO_KEY]: [], [VIDEO_EXTRA_KEY]: [{ url: H(1), title: '', hidden: true, at: 0 }] }, {}, true);
  assert.ok(section.hidden && links.every((el) => el.hidden));
  restoreContent(doc);
  assert.equal(section.hidden, false);

  // Зөвхөн оруулсан бичлэг
  renderPublicContent(doc, '/', { [VIDEO_KEY]: [], [VIDEO_EXTRA_KEY]: [{ url: H(1), title: '', hidden: false, at: 0 }] }, {}, true);
  assert.deepEqual(cardUrls(doc), [H(1)]);
  assert.ok(!section.hidden && links.every((el) => !el.hidden));
  restoreContent(doc);

  // 20-оос их (хуучин кодоор суурийг дүүргэсэн бол): эхний 20 нь зурагдана, хэсэг хоосрохгүй
  const twenty = Array.from({ length: MAX_VIDEOS }, (_, i) => item(yt('v' + String(i).padStart(10, '0'))));
  const over = { [VIDEO_KEY]: twenty, [VIDEO_EXTRA_KEY]: [{ url: H(1), title: '', hidden: false, at: 0 }, { url: H(2), title: '', hidden: false, at: 21 }] };
  assert.equal(videoList(over, statics).length, MAX_VIDEOS + 2);
  renderPublicContent(doc, '/', over, {}, true);
  assert.equal(cardUrls(doc).length, MAX_VIDEOS);
  assert.equal(cardUrls(doc)[0], H(1));
  assert.ok(!cardUrls(doc).includes(H(2)));
});

test('sub pages: the menu link follows the merged list', () => {
  const fresh = () => parse(privacyHtml);
  const hiddenNow = (doc) => [...doc.querySelectorAll('[data-videos-link]')].map((el) => el.hidden);
  const before = hiddenNow(fresh());
  assert.equal(before.length, 3);
  let doc = fresh();
  renderPublicContent(doc, '/privacy', {}, { [VIDEO_EXTRA_KEY]: [{ url: H(1), title: '', hidden: true, at: 0 }] }, true);
  assert.deepEqual(hiddenNow(doc), before, 'no stored base and no visible upload → static state');
  doc = fresh();
  renderPublicContent(doc, '/privacy', {}, { [VIDEO_KEY]: [], [VIDEO_EXTRA_KEY]: [{ url: H(1), title: '', hidden: false, at: 0 }] }, true);
  assert.deepEqual(hiddenNow(doc), [false, false, false], 'only uploads → link visible');
  restoreContent(doc);
  assert.deepEqual(hiddenNow(doc), before);
  doc = fresh();
  renderPublicContent(doc, '/privacy', {}, { [VIDEO_KEY]: [item(yt('aaaaaaaaaaa'), '', true)], [VIDEO_EXTRA_KEY]: [{ url: H(1), title: '', hidden: true, at: 0 }] });
  assert.deepEqual(hiddenNow(doc), [true, true, true], 'everything hidden → link hidden');
  doc = fresh();
  renderPublicContent(doc, '/privacy', {}, { [VIDEO_EXTRA_KEY]: [{ url: H(1), title: '', hidden: false, at: 0 }] });
  assert.deepEqual(hiddenNow(doc), [false, false, false]);
});

test('a visitor who is watching a video keeps the player when newer content arrives', () => {
  const doc = parse(homeHtml);
  const grid = doc.querySelector('#videos [data-videos]');
  renderPublicContent(doc, '/', { [VIDEO_EXTRA_KEY]: [{ url: H(1), title: '', hidden: false, at: 0 }] }, {}, true);   // build-ийн snapshot
  // main.js: дарсан картыг тоглуулагчаар солино
  const card = grid.querySelector('a.video');
  const box = doc.createElement('div');
  box.className = card.className;
  box.innerHTML = '<span class="video__media"><video></video></span>';
  card.replaceWith(box);
  const snapshot = grid.innerHTML;
  restoreContent(doc);                                                                                            // амьд өгөгдөл ирэв
  renderPublicContent(doc, '/', { [VIDEO_KEY]: [item(yt('aaaaaaaaaaa'))] }, {});
  assert.equal(grid.innerHTML, snapshot, 'the grid under an open player is left alone');
  assert.ok(grid.contains(box));
  // YouTube тоглуулагч (iframe) ч мөн адил
  const other = parse(homeHtml);
  const first = other.querySelector('#videos [data-videos] > a.video');
  first.outerHTML = '<div class="video"><iframe></iframe></div>';
  const kept = other.querySelector('#videos [data-videos]').innerHTML;
  renderPublicContent(other, '/', { [VIDEO_KEY]: [] }, {});
  assert.equal(other.querySelector('#videos [data-videos]').innerHTML, kept);
  assert.equal(other.querySelector('#videos').hidden, false);
});

// ---------- Буцаалтын аюулгүй байдал: d1ec4da-ийн site-content.js-ийг ШИНЭ өгөгдөл дээр ажиллуулна ----------
// d1ec4da = энэ өөрчлөлтийг нийлүүлэхийн өмнөх main (2026-12-12). Код буцаавал сайт яг тэр файл руу буцна. main дахин урагшилж
// site-content.js өөрчлөгдвөл хуулбарыг шинэчилнэ: git show <main>:assets/js/site-content.js > fixtures/site-content-<main>.js

test('the frozen copy of the old module is the real one', () => {
  const path = fileURLToPath(new URL('./fixtures/site-content-d1ec4da.js', import.meta.url));
  const bytes = readFileSync(path);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), '5800e21b3b712d228062894964dfc2183031f78a77a18b10b2b0cf7594826f73');
  let original = null;
  try { original = execFileSync('git', ['show', 'd1ec4da:assets/js/site-content.js'], { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 22 }); } catch { /* git эсвэл түүх алга (хуулбар) — sha256 хангалттай */ }
  if (original) assert.ok(original.equals(bytes), 'fixture equals git show d1ec4da:assets/js/site-content.js');
});

test('old data renders byte-identically with the old and the new module', () => {
  const legacy = [item(yt('aaaaaaaaaaa'), 'A <b>'), item(statics[0].url, 'B'), item('https://www.youtube.com/shorts/ccccccccccc', '', true)];
  const records = [{}, { [VIDEO_KEY]: legacy }, { [VIDEO_KEY]: [] }, { [VIDEO_KEY]: legacy.map((v) => ({ ...v, hidden: true })) },
    { [VIDEO_KEY]: [item('https://example.org/')] }, { [VIDEO_KEY]: 'x' }, { [VIDEO_KEY]: statics }];
  for (const values of records) {
    for (const [html, path, args] of [[homeHtml, '/', [values, {}]], [privacyHtml, '/privacy', [{}, values]]]) {
      const a = parse(html);
      const b = parse(html);
      old.renderPublicContent(a, path, ...args, true);
      renderPublicContent(b, path, ...args, true);
      assert.equal(b.documentElement.outerHTML, a.documentElement.outerHTML, path + ' ' + JSON.stringify(values).slice(0, 60));
      old.restoreContent(a);
      restoreContent(b);
      assert.equal(b.documentElement.outerHTML, a.documentElement.outerHTML, 'restore ' + path);
    }
  }
});

test('rollback: the old site, bake and admin keep working on data saved by the new admin', () => {
  const base = [item(yt('aaaaaaaaaaa'), 'A'), item(statics[0].url, 'B', true), item(yt('ccccccccccc'), 'C')];
  const memories = [
    { 'x1': 'текст', [VIDEO_KEY]: [item(H(1), 'Шинэ'), ...statics] },                  // анхдагч суурь + оруулсан
    { [VIDEO_KEY]: [item(H(1)), base[0], item(H(2), '', true), base[1], base[2]] },   // зассан суурь + оруулсан
    { [VIDEO_KEY]: [item(H(1)), item(H(2))] },                                         // зөвхөн оруулсан
  ];
  for (const memory of memories) {
    const stored = videosToStored(memory, statics);
    const raw = JSON.stringify(stored);
    const seen = old.parseContent(raw);
    assert.deepEqual(seen, stored, 'the old parser reads the record');
    // Хуучин админы ачаалах шалгуур: мэдэх түлхүүр бүр хүчинтэй байх ёстой, үл мэдэх түлхүүрийг тоохгүй
    if (Object.hasOwn(seen, old.VIDEO_KEY)) assert.ok(old.validVideos(seen[old.VIDEO_KEY]), 'old admin opens the page');
    for (const list of old.cardLists) assert.equal(seen[list.key], undefined);
    // Хуучин сайт / bake: оруулсан бичлэггүй өгөгдөлтэй яг ижил зурна — хэсэг хоосрохгүй
    const { [VIDEO_EXTRA_KEY]: dropped, ...withoutExtras } = seen;
    assert.ok(dropped.length);
    for (const [html, path, args, plain] of [[homeHtml, '/', [seen, {}], [withoutExtras, {}]], [privacyHtml, '/privacy', [{}, seen], [{}, withoutExtras]]]) {
      const a = parse(html);
      const b = parse(html);
      old.renderPublicContent(a, path, ...args, true);
      old.renderPublicContent(b, path, ...plain, true);
      assert.equal(a.documentElement.outerHTML, b.documentElement.outerHTML, 'old code ignores the new key on ' + path);
    }
    const doc = parse(homeHtml);
    old.renderPublicContent(doc, '/', seen, {}, true);
    const expected = (Object.hasOwn(seen, VIDEO_KEY) ? seen[VIDEO_KEY] : statics).filter((v) => !v.hidden)
      .map((v) => now.localVideo(v.url) || now.youtubeId(v.url));
    assert.deepEqual(cardUrls(doc), expected, 'every video of the old kinds is still shown');
    assert.ok(!doc.documentElement.outerHTML.includes('blob.vercel-storage.com'), 'the old site never links an uploaded file');
  }
  // Хуучин админаар зассаны дараа (үл мэдэх түлхүүрийг хэвээр хадгалдаг) шинэ код руу буцахад оруулсан бичлэг эргэн гарна
  const stored = videosToStored(memories[1], statics);
  const afterOldEdit = { ...stored, [VIDEO_KEY]: [base[2]] };                          // хуучин админ: 2 бичлэг хасав
  assert.ok(old.validVideos(afterOldEdit[VIDEO_KEY]));
  assert.deepEqual(videoList(afterOldEdit, statics), [item(H(1)), base[2], item(H(2), '', true)], 'positions clamp to the shorter list');
  const reopened = videosToMemory(afterOldEdit, statics);
  assert.deepEqual(videosToMemory(JSON.parse(JSON.stringify(videosToStored(reopened, statics))), statics), reopened);
  const oldDefault = { ...videosToStored(memories[0], statics) };                      // хуучин админ «анхны» руу буцаасан = түлхүүргүй
  assert.deepEqual(videoList(oldDefault, statics), memories[0][VIDEO_KEY]);
});

test('parseContent of the new module reads its own records', () => {
  const stored = videosToStored({ [VIDEO_KEY]: [item(H(1), 'Шинэ'), ...statics] }, statics);
  assert.deepEqual(parseContent(JSON.stringify(stored)), stored);
});
