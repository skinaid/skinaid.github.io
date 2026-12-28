// «Онлайн үзлэг»-ийн асуумжийн хуудас: зургийг хөтөч дээр бэлтгэх код (assets/js/consult-photo.js) ба хуудасны аюулгүй байдлын дүрмүүд
// (гадны юм ачаалахгүй, CSP, хайлтын системд орохгүй). Сүлжээгүй. Хуудасны ажиллагаа: consult-form-page.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { otherHtml } from '../../content/site.mjs';
import { PUBLIC_FILES } from '../../deployment/public-files.mjs';
import { FORM_PAGE } from '../../api/_lib/consult/tokens.js';
import { PHOTO } from '../../assets/js/consult-form-schema.js';
import { BLUR, DARK, fit, judge, measure, PhotoError, preparePhoto } from '../../assets/js/consult-photo.js';

const read = (path) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const FILE = 'online-uzleg/asuumj/index.html';

/** Зохиомол зураг: цэг бүрийн саарал утгыг `at(x, y)` өгнө */
function pixels(w, h, at) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) { const i = (y * w + x) * 4; data[i] = data[i + 1] = data[i + 2] = at(x, y); data[i + 3] = 255; }
  return { data, width: w, height: h };
}

test('хэмжээ: харьцаагаа хадгалж багасна, томрохгүй, 0 болохгүй', () => {
  assert.deepEqual([fit(4000, 3000, 2400), fit(3000, 4000, 2400), fit(800, 600, 2400), fit(10000, 3, 2400)], [[2400, 1800], [1800, 2400], [800, 600], [2400, 1]]);
});

test('чанар: тод, бүдэг, харанхуй; голдоо тод, ард нь бүдэг зургийг буруутгахгүй; гялалзсан ганц цэг тод болгохгүй', () => {
  const stripes = (x) => (x % 8 < 4 ? 90 : 170);
  assert.equal(judge(measure(pixels(300, 200, stripes))), '');
  assert.equal(judge(measure(pixels(300, 200, () => 150))), 'blur');
  assert.equal(judge(measure(pixels(300, 200, (x) => 100 + x / 4))), 'blur', 'зөөлөн шилжилт');
  assert.equal(judge(measure(pixels(300, 200, (x) => (x % 8 < 4 ? 10 : 40)))), 'dark');
  assert.equal(judge(measure(pixels(300, 200, (x, y) => (x > 100 && x < 200 && y > 60 && y < 140 ? stripes(x) : 150)))), '');
  assert.ok(measure(pixels(300, 200, stripes)).sharp > BLUR && DARK > 0);
  assert.deepEqual(measure(pixels(3, 3, () => 0)), { light: 0, sharp: 0 }, 'хэт жижиг зураг дээр ч шидэхгүй');
});

/** Хөтчийн зургийн хэсгийг дуурайна. `bytes(w, q)` = canvas-аас гарах JPEG-ийн хэмжээ */
function browser(t, { w = 4000, h = 3000, broken = false, bytes = () => 900_000, type = 'image/jpeg', ctx = true, look = (px) => (px % 8 < 4 ? 90 : 170) } = {}) {
  const seen = { canvases: [], tried: [], urls: new Set(), drawn: [] };
  const old = Object.fromEntries(['Image', 'document'].map((k) => [k, globalThis[k]]));
  const { createObjectURL, revokeObjectURL } = URL;
  globalThis.Image = class { set src(_) { queueMicrotask(() => (broken ? this.onerror() : this.onload())); } get naturalWidth() { return w; } get naturalHeight() { return h; } };
  globalThis.document = {
    createElement: () => {
      const c = {
        width: 0, height: 0,
        getContext: () => (ctx ? {
          fillRect(...at) { seen.drawn.push([this.fillStyle, ...at]); },
          drawImage(_, ...at) { seen.drawn.push(['зураг', ...at]); },
          getImageData: (x, y, cw, ch) => pixels(Math.min(cw, 60), Math.min(ch, 60), look),
        } : null),
        toDataURL: () => 'data:image/jpeg;base64,AAAA',
        toBlob(done, asked, q) { seen.tried.push([c.width, q]); done(type === null ? null : { type, size: bytes(c.width, q), asked }); },
      };
      seen.canvases.push(c);
      return c;
    },
  };
  URL.createObjectURL = () => { const u = `blob:${seen.urls.size}`; seen.urls.add(u); return u; };
  URL.revokeObjectURL = (u) => seen.urls.delete(u);
  t.after(() => { Object.assign(globalThis, old); Object.assign(URL, { createObjectURL, revokeObjectURL }); });
  return seen;
}
const file = (type = 'image/jpeg') => ({ type });

test('бэлтгэх: том зургийг багасгаж JPEG болгоно; хэт том гарвал чанар, хэмжээг бууруулна; санах ой, хаягийг чөлөөлнө', async (t) => {
  const seen = browser(t);
  const r = await preparePhoto(file());
  assert.deepEqual([r.blob.type, r.thumb, r.warn], ['image/jpeg', 'data:image/jpeg;base64,AAAA', '']);
  assert.deepEqual(seen.tried, [[PHOTO.side, .86]]);
  // Тунгалаг PNG хар дэвсгэртэй болохгүй: зураг бүрийн доор бүтэн цагаан
  assert.deepEqual(seen.drawn, [[1000, 750], [220, 165], [2400, 1800]].flatMap((size) => [['#fff', 0, 0, ...size], ['зураг', 0, 0, ...size]]));
  assert.ok(seen.canvases.length === 3 && seen.canvases.every((c) => c.width === 0 && c.height === 0));
  assert.equal(seen.urls.size, 0);
  const big = browser(t, { bytes: (w) => (w > 1700 ? PHOTO.bytes + 1 : PHOTO.bytes) });
  assert.equal((await preparePhoto(file(''))).blob.size, PHOTO.bytes, 'төрөл нь тодорхойгүй файлыг ч үзнэ');
  assert.deepEqual(big.tried.map(([w]) => w), [2400, 2400, 2000, 1600]);
  assert.equal(big.urls.size, 0);
  for (const [look, warn] of [[() => 150, 'blur'], [() => 20, 'dark']]) {
    browser(t, { look });
    assert.equal((await preparePhoto(file())).warn, warn, 'анхааруулна, татгалзахгүй');
  }
});

test('бэлтгэх: зураг биш, эвдэрсэн, нарийн, хэзээ ч багтахгүй бол шалтгаантай татгалзана', async (t) => {
  const refused = async (o, f = file()) => { const seen = browser(t, o); const e = await preparePhoto(f).then(() => null, (x) => x); assert.ok(e instanceof PhotoError, String(e)); assert.equal(seen.urls.size, 0); return e.code; };
  for (const type of ['application/pdf', 'video/mp4', 'image/svg+xml', 'text/html']) assert.equal(await refused({}, file(type)), 'open', type);
  assert.equal(await refused({ broken: true }), 'open');
  assert.equal(await refused({ ctx: false }), 'open');
  assert.equal(await refused({ w: 599, h: 900 }), 'small');
  assert.equal(await refused({ w: 9000, h: 1200 }), 'narrow', 'том панорам: багасгахад хэт нарийсна');
  assert.equal(await refused({ bytes: () => PHOTO.bytes + 1 }), 'open');
  assert.equal(await refused({ type: 'image/png' }), 'open', 'JPEG гаргаж чаддаггүй хөтөч');
  assert.equal(await refused({ type: null }), 'open');
});

test('хуудас: захидлын холбоосын хаяг дээр байрлана, сайттай хамт хуулагдана, хайлтын системд орохгүй', () => {
  assert.equal(new URL(FORM_PAGE).pathname, `/${FILE.replace('/index.html', '')}`);
  assert.ok(PUBLIC_FILES.includes(FILE.split('/')[0]) && otherHtml.includes(FILE));
  assert.ok(!read('sitemap.xml').includes('online-uzleg'));
  assert.match(read(FILE), /<meta name="robots" content="noindex, nofollow">/);
});

test('хуудас: гадны юм, бичмэл скрипт, загвар байхгүй — CSP түүнийг бүрэн зөвшөөрнө; хаяг бусад сайт руу дамжихгүй', () => {
  const { headers } = JSON.parse(read('vercel.json'));
  const rule = headers.find((x) => x.source === '/online-uzleg/(.*)');
  assert.ok(headers.indexOf(rule) > headers.findIndex((x) => x.source === '/(.*)'), 'ерөнхий дүрмийн дараа: давхцсан толгойд сүүлийнх нь хүчинтэй');
  const h = Object.fromEntries(rule.headers.map((x) => [x.key.toLowerCase(), x.value]));
  assert.deepEqual([h['x-robots-tag'], h['cache-control'], h['referrer-policy']], ['noindex, nofollow', 'no-store', 'same-origin']);
  const csp = Object.fromEntries(h['content-security-policy'].split(';').map((x) => { const [k, ...v] = x.trim().split(' '); return [k, v.join(' ')]; }));
  assert.deepEqual(csp, {
    'default-src': "'none'", 'script-src': "'self'", 'style-src': "'self'", 'font-src': "'self'", 'img-src': "'self' blob: data:", 'connect-src': "'self'", 'form-action': "'none'", 'base-uri': "'none'", 'frame-ancestors': "'none'",
  });
  const { document: d } = new JSDOM(read(FILE)).window;
  assert.deepEqual([...d.querySelectorAll('script')].map((s) => [s.type, s.textContent, s.getAttribute('src').replace(/\?v=[0-9a-f]+$/, '')]), [['module', '', '/assets/js/consult-form.js']]);
  assert.equal(d.querySelectorAll('style, iframe, object, form').length, 0);
  for (const n of d.querySelectorAll('*')) for (const a of n.attributes) {
    assert.ok(a.name !== 'style' && !a.name.startsWith('on'), `${n.tagName} ${a.name}`);
    if (a.name === 'src' || a.name === 'href') assert.match(a.value, /^(?:\/(?!\/)|tel:)/, a.value);
  }
  for (const css of [read('assets/css/consult-form.css')]) assert.ok(!/@import|url\(/.test(css));
});

test('код: зөвхөн өөрийн файлууд, /api/consult-form; бичвэр HTML болж орохгүй; хариулт, түлхүүр хаана ч бичигдэхгүй', () => {
  const files = ['consult-form.js', 'consult-draft.js', 'consult-photo.js', 'consult-form-schema.js'];
  for (const f of files) {
    const src = read(`assets/js/${f}`).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/ .*$/gm, '');
    for (const [, from] of src.matchAll(/from '([^']+)'/g)) assert.ok(files.includes(from.replace(/^\.\//, '').replace(/\?v=.*/, '')), `${f} → ${from}`);
    assert.doesNotMatch(src, /https?:\/\/|console\.|\beval\b|new Function|document\.write|insertAdjacentHTML|outerHTML|sendBeacon|XMLHttpRequest|WebSocket|document\.cookie/, f);
    assert.equal((src.match(/innerHTML/g) ?? []).length, f === 'consult-form.js' ? 1 : 0, `${f}: зөвхөн энэ файл доторх тогтмол SVG`);
    assert.equal((src.match(/\bfetch\(/g) ?? []).length, f === 'consult-form.js' ? 1 : 0, f);
  }
  assert.match(read('assets/js/consult-form.js'), /const API = '\/api\/consult-form';/);
});
