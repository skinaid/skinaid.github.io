// «Онлайн үзлэг»-ийн АСУУМЖИЙН ХУУДАС (online-uzleg/asuumj + assets/js/consult-form.js, consult-draft.js): хөтчийн ЖИНХЭНЭ код (JSDOM),
// СЕРВЕРИЙН жинхэнэ код (form-api.js), хуурамч сан, зураг. Гол шалгуур: хариулт, зураг алдагдахгүй, давхар орохгүй; харагдаж байгаа зураг л
// илгээгдэнэ; түлхүүр хаягийн мөрөнд үлдэхгүй; илгээсэн хариулт дахин харагдахгүй. Сүлжээгүй. Бүх нэр, хариулт ЗОХИОМОЛ.
// Зургийг багасгах, шалгах код (consult-photo.js), хуудасны CSP: consult-photo-page.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { JSDOM } from 'jsdom';
import { FORM_VERSION, NO_PRIVATE } from '../../assets/js/consult-form-schema.js';
import { bid, consultEnv, DAY, DOC1, DOC1_MAIL, GUEST, HOUR, MIN, photoOf } from './_consult-env.mjs';

const read = (path) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const HTML = read('online-uzleg/asuumj/index.html');
const plain = (path) => read(path).replace(/^import .+;$/gm, '').replace(/^export /gm, '');
const FORM = read('assets/js/consult-form.js');
const NAMES = /^import \{ ([^}]+) \} from '\.\/consult-form-schema\.js/m.exec(FORM)[1];
const CODE = `(() => {
  const { openDraft } = (() => { ${plain('assets/js/consult-draft.js')}\nreturn { openDraft }; })();
  const { ${NAMES} } = (() => { ${plain('assets/js/consult-form-schema.js')}\nreturn { ${NAMES} }; })();
  const preparePhoto = (file) => window.__prepare(file);
  ${plain('assets/js/consult-form.js').replaceAll('location.reload()', 'window.__reload()')}
})()`;
const ID = bid(1);
const DOWN = new TypeError('Failed to fetch');

/** Төлбөр нь орсон үзлэг (асуумж нээлттэй) */
async function booked(o = {}, booking = {}, id = ID) {
  const e = await consultEnv({ photos: true, ...o });
  await e.register(id, {}, booking);
  e.fub.pay(id);
  await e.pass(5 * MIN);
  return e;
}

/**
 * Хуудсыг нээнэ. `e` = серверийн орчин (_consult-env.mjs).
 * @param {{ hash?: string, tab?: object, disk?: object, noStorage?: string[], prepare?: Function, wait?: number, seen?: (w: any) => void, code?: string }} [o]
 *   tab, disk = өмнөх хуудаснаас үлдсэн sessionStorage, localStorage; noStorage = хөтөч эдгээрт хадгалахыг хориглосон; wait = богино хүлээлтийн мс;
 *   code = хуудасны өөр (өмнөх хувилбарын) код
 */
async function page(t, e, o = {}) {
  const dom = new JSDOM(HTML, { url: `https://www.skinaid.mn/online-uzleg/asuumj${o.hash ?? `#${ID}.${e.link(ID)}`}`, runScripts: 'outside-only', pretendToBeVisual: true });
  t.after(async () => { await p.rest(); dom.window.close(); });             // түүхээр буцах нь дараагийн мөчид болдог
  const w = dom.window;
  const d = w.document;
  for (const [k, v] of Object.entries(o.tab ?? {})) w.sessionStorage.setItem(k, v);
  for (const [k, v] of Object.entries(o.disk ?? {})) w.localStorage.setItem(k, v);
  for (const k of o.noStorage ?? []) Object.defineProperty(w, k, { get() { throw new w.DOMException('хориотой', 'SecurityError'); } });
  Object.defineProperty(w, 'crypto', { value: webcrypto });
  Object.assign(w, { TextEncoder, TextDecoder, CSS: { supports: () => true }, scrollTo() {}, matchMedia: () => ({ matches: true }) });
  w.HTMLElement.prototype.scrollIntoView = function scroll() { p.scrolled = this; };
  w.Date.now = () => e.clock.t;
  // Дахин оролдох, ноорог хадгалах богино хүлээлтийг алгасна; хариугүй хүсэлтийн урт хугацаа тестийг барихгүй
  w.setTimeout = (fn, ms) => (ms >= 8000 ? setTimeout(fn, ms).unref() : setTimeout(fn, o.wait ?? 0));
  w.clearTimeout = clearTimeout;
  w.__prepare = o.prepare ?? (async (f) => ({ blob: photoOf({ fill: 64 + f.size }), thumb: `data:image/jpeg;base64,${btoa(f.name)}`, warn: '' }));
  const p = { w, d, e, calls: [], reloads: 0, before: null, after: null, scrolled: null };
  w.__reload = () => { p.reloads += 1; };
  w.fetch = async (url, init) => {
    assert.deepEqual([url, init.method, init.credentials, init.cache], ['/api/consult-form', 'POST', 'omit', 'no-store']);
    const json = init.headers['Content-Type'] === 'application/json' ? JSON.parse(init.body) : null;
    const name = json ? json.action : 'photo';
    p.calls.push({ name, json, photo: init.headers['X-Consult-Photo'] });
    const stopped = new Promise((_, no) => { init.signal.addEventListener('abort', () => no(new w.DOMException('зогссон', 'AbortError'))); });
    const work = (async () => {
      const early = await p.before?.(name, json);
      if (early) return early;
      const res = await e.form(new Request(`https://www.skinaid.mn${url}`, { method: 'POST', headers: { Origin: 'https://www.skinaid.mn', ...init.headers }, body: init.body }));
      const body = await res.json();
      await p.after?.(name, json);
      return { ok: res.ok, status: res.status, json: async () => body };
    })();
    return Promise.race([work, stopped]);
  };
  p.$ = (sel) => d.querySelector(sel);
  p.$$ = (sel) => [...d.querySelectorAll(sel)];
  p.text = (sel = 'main') => (p.$(sel)?.textContent ?? '').replace(/\s+/g, ' ').trim();
  p.names = () => p.calls.map((c) => c.name).join(' ');
  /** Нөхцөл биелтэл хүлээнэ; дэлгэц бүр цэвэр бичвэртэй байна */
  p.until = async (ok, what = String(ok)) => {
    for (let i = 0; i < 600; i += 1) { if (await ok()) { assert.doesNotMatch(p.text(), /undefined|null|NaN|\[object/); return; } await new Promise((r) => { setTimeout(r, 2); }); }
    assert.fail(`${what} — болсонгүй. Дэлгэц: ${p.text().slice(0, 300)}`);
  };
  p.h1 = (title) => p.until(() => p.text('h1') === title, title);
  p.rest = async () => { for (let i = 0; i < 8; i += 1) await new Promise((r) => { setTimeout(r, 2); }); };
  p.tick = (q, code) => p.$(code ? `[data-q="${q}"] input[value="${code}"]` : `#q-${q}`).click();
  p.type = (q, v) => { const f = p.$(`#q-${q}`); f.value = v; f.dispatchEvent(new w.Event('input', { bubbles: true })); };
  p.write = (q, v) => { p.type(q, v); p.$(`#q-${q}`).dispatchEvent(new w.Event('change', { bubbles: true })); };
  /** Зурагны хэсэг доторх мэдээ */
  p.err = (kind = 'skin') => p.text(`.photos[data-kind="${kind}"] .err`);
  p.next = () => p.$('button[type=submit]').click();
  p.pick = (names, kind = 'skin') => {
    const input = p.$$(`.photos[data-kind="${kind}"] input[type=file]`).at(-1);
    Object.defineProperty(input, 'files', { configurable: true, value: [].concat(names).map((n) => (typeof n === 'string' ? new w.File(['x'.repeat(n.length)], n, { type: 'image/jpeg', lastModified: 1 }) : n)) });
    input.dispatchEvent(new w.Event('change', { bubbles: true }));
  };
  p.in = (n, kind = 'skin') => p.until(() => p.$$(`.photos[data-kind="${kind}"] .ph__i--ok`).length === n && p.$$('.ph__i').length === p.$$('.ph__i--ok').length, `${n} зураг орсон`);
  p.kept = () => ({ tab: { ...w.sessionStorage }, disk: { ...w.localStorage } });
  /** Хуудсаа дахин ачаалах: түлхүүр хаягийн мөрөнд байхгүй, энэ табын санах ойд бий */
  p.again = (more = {}) => page(t, e, { hash: '', ...p.kept(), ...more });
  o.seen?.(w);
  w.eval(o.code ?? CODE);
  await p.until(() => p.$('h1'), 'эхний дэлгэц');
  return p;
}
/** Зургийн алхам хүртэл бөглөнө (тууралттай эрэгтэй) */
async function fill(p, { complaint = 'rash', where = 'arm', signs = 'none' } = {}) {
  p.tick('terms'); p.tick('consent'); p.next();
  await p.h1('Үзлэгт орох хүн');
  p.tick('who', 'self'); p.write('age', ' 34 '); p.tick('sex', 'male'); p.next();
  await p.h1('Юу зовоож байна вэ?');
  for (const s of [].concat(signs)) p.tick('signs', s);
  p.tick('complaint', complaint); p.write('story', 'Гарт улаан тууралт гарсан.'); for (const x of [].concat(where)) p.tick('where', x); p.tick('since', 'week'); p.tick('symptoms', 'itch'); p.next();
  await p.h1('Эмчилгээ, эм, харшил');
  for (const q of ['treated', 'meds', 'allergy', 'illness']) p.tick(q, 'no');
  p.next();
  await p.h1(complaint === 'acne' ? 'Батганы тухай' : 'Зураг');
}
const SENT = 'Асуумжийг хүлээн авлаа';
/** Асуумжаа илгээсэн хуудас */
async function sent(t, e) {
  const p = await page(t, e);
  await fill(p);
  p.pick(['a.jpg', 'bb.jpg']);
  await p.in(2);
  p.next();
  await p.h1(SENT);
  return p;
}

test('бүтэн зам: нээх → бөглөх → зураг → илгээх; хариулт серверт, дэлгэц дээр үлдэхгүй, төхөөрөмжөөс устна', async (t) => {
  const e = await booked();
  const p = await page(t, e);
  assert.deepEqual([p.w.location.hash, p.w.sessionStorage.getItem('cs-form')], ['', `${ID}.${e.link(ID)}`], 'түлхүүр хаягийн мөрөнд үлдэхгүй');
  assert.match(p.text(), /1-р сарын 12, Мягмар гараг 10:00–10:20 Улаанбаатарын цагаар.*Эмч Зохиомол эмч Нэг/);
  assert.equal(p.$('.warn--red a').getAttribute('href'), 'tel:103');
  assert.equal(p.text('.count'), '1 / 5');
  await fill(p);
  assert.deepEqual([p.text('.count'), p.d.title, p.d.activeElement.tagName], ['5 / 5', 'Зураг | SkinAid', 'H1']);
  assert.match(p.text('.photos .hint'), /^Доод тал нь 2, дээд тал нь 10 зураг/);
  p.pick(['a.jpg', 'bb.jpg']);
  await p.in(2);
  p.pick('ccc.jpg', 'label');
  await p.in(1, 'label');
  assert.equal(p.text('.photos[data-kind=skin] .ph__note'), '2 зураг орсон.');
  assert.deepEqual(p.$$('.ph img').map((x) => x.alt), ['Зураг 1', 'Зураг 2', 'Шошгоны зураг 1']);
  await p.until(() => Object.keys(p.kept().disk).length === 1);
  p.next();
  await p.h1(SENT);
  const { photos, answers } = e.formDoc(ID);
  assert.deepEqual([answers.age, answers.story, answers.where], [34, 'Гарт улаан тууралт гарсан.', ['arm']]);
  assert.deepEqual(photos.map((x) => [x.kind, x.round]), [['skin', 1], ['skin', 1], ['label', 1]]);
  assert.deepEqual([e.doc(ID).form.state, e.doc(ID).form.photos], ['sent', 3]);
  assert.doesNotMatch(p.d.documentElement.outerHTML.replace(/\?v=[0-9a-f]+/g, ''), /тууралт|34/i);
  await p.until(() => Object.keys(p.kept().disk).length === 0);
  assert.equal(p.names(), 'open photo photo photo submit');
  // Дахин нээхэд: зөвхөн «ирсэн»
  const q = await p.again();
  await q.h1(SENT);
  assert.match(q.text(), /1-р сарын 10-нд 10:05 цагт ирсэн/);
  assert.doesNotMatch(q.d.documentElement.outerHTML, /тууралт/i);
  assert.deepEqual(e.logs, []);
});

test('дутуу хариулт: асуулт бүрийн доор алдаа, эхнийх рүү нь аваачна, засмагц арилна; дараагийн алхам руу орохгүй', async (t) => {
  const p = await page(t, await booked());
  p.next();
  assert.deepEqual([p.text('h1'), p.$$('.q--bad').map((x) => x.dataset.q), p.text('.sum')], ['Эхлэхийн өмнө', ['terms', 'consent'], 'Улаанаар тэмдэглэсэн 2 хэсгийг бөглөнө үү.']);
  assert.deepEqual([p.d.activeElement.id, p.scrolled.dataset.q, p.$('#q-terms').getAttribute('aria-invalid')], ['q-terms', 'terms', 'true']);
  const err = p.$('[data-q=terms] .err');
  assert.deepEqual([err.hidden, err.textContent, p.$('#q-terms').getAttribute('aria-describedby').split(' ').includes(err.id)], [false, 'Үргэлжлүүлэхийн тулд чагтална уу.', true]);
  p.tick('terms');
  assert.deepEqual([err.hidden, p.$('#q-terms').hasAttribute('aria-invalid'), p.$$('.q--bad').length], [true, false, 1]);
  p.tick('consent');
  assert.equal(p.text('.sum'), '', 'бүгдийг зассан бол нийт алдаа ч арилна');
  p.next();
  await p.h1('Үзлэгт орох хүн');
  p.next();
  assert.deepEqual(p.$$('.q--bad').map((x) => x.dataset.q), ['who', 'age', 'sex']);
  p.write('age', 'арав'); p.next();
  assert.match(p.text('[data-q=age] .err'), /бүхэл тоогоор/);
  // Заавал биш асуулт тэмдэгтэй
  p.tick('who', 'self'); p.write('age', '30'); p.tick('sex', 'female');
  assert.deepEqual(p.$$('.q').map((x) => x.dataset.q), ['who', 'age', 'sex', 'pregnant', 'nursing', 'planning']);
  assert.deepEqual(p.$$('.q .free').map((x) => x.closest('.q').dataset.q), ['planning']);
});

test('хамаарах асуулт л гарна: хүүхэд → эцэг эх, батга → нэмэлт алхам; яаралтай шинжид анхааруулга шууд гарч, илгээсний дараа ч харагдана', async (t) => {
  const e = await booked();
  const p = await page(t, e);
  p.tick('terms'); p.tick('consent'); p.next();
  await p.h1('Үзлэгт орох хүн');
  p.tick('who', 'other'); p.write('age', '7');
  assert.deepEqual(p.$$('.q').map((x) => x.dataset.q), ['who', 'whoName', 'age', 'guardian', 'relation', 'guardianOk', 'sex']);
  p.write('whoName', 'Зохиомол Хүүхэд'); p.write('guardian', 'Зохиомол Эцэг'); p.tick('relation', 'father'); p.tick('guardianOk'); p.tick('sex', 'female'); p.next();
  await p.h1('Юу зовоож байна вэ?');
  p.tick('signs', 'none');
  assert.equal(p.$('[data-q=signs] .warn'), null);
  p.tick('signs', 'fever');
  assert.equal(p.$('[data-q=signs] input[value=none]').checked, false, '«Аль нь ч үгүй» шинжтэй хамт үлдэхгүй');
  assert.deepEqual([p.$('[data-q=signs] .alerts').getAttribute('role'), p.$('[data-q=signs] .warn a').getAttribute('href')], ['alert', 'tel:103']);
  p.tick('signs', 'mole');
  assert.equal(p.$$('[data-q=signs] .warn').length, 2);
  p.tick('complaint', 'acne');
  assert.equal(p.text('.count'), '3 / 6');
  p.write('story', 'Батга гарсан.'); p.tick('where', 'face'); p.tick('since', 'month'); p.tick('symptoms', 'pain'); p.next();
  await p.h1('Эмчилгээ, эм, харшил');
  p.tick('treated', 'yes'); p.tick('meds', 'no'); p.tick('allergy', 'unknown'); p.tick('illness', 'no'); p.next();
  assert.deepEqual(p.$$('.q--bad').map((x) => x.dataset.q), ['treatedHow']);
  p.write('treatedHow', 'Тос түрхсэн.'); p.next();
  await p.h1('Батганы тухай');
  p.tick('acneSevere', 'no'); p.tick('acneMarks', 'no'); p.write('careMorning', 'үгүй'); p.write('careEvening', 'үгүй'); p.next();
  await p.h1('Зураг');
  assert.match(p.text(), /урдаас, зүүн талаас, баруун талаас 3 зураг/);
  p.pick(['a.jpg', 'bb.jpg']); await p.in(2); p.next();
  await p.h1(SENT);
  assert.deepEqual(p.$$('.alerts .warn--red a').map((x) => x.getAttribute('href')), ['tel:103', 'tel:+97676000505']);
  assert.deepEqual([e.doc(ID).form.urgent, e.formDoc(ID).answers.guardian], [true, 'Зохиомол Эцэг']);
});

test('ноорог: дахин ачаалах, өөр табд, хаягаа зассаны дараах шинэ холбоосоор ч үргэлжилнэ; шифрлэгдсэн; хүчингүй холбоос, өөр үзлэгт нээгдэхгүй; хугацаа нь дуусвал устна', async (t) => {
  const e = await booked();
  await e.register(bid(2));
  e.fub.pay(bid(2));
  await e.pass(5 * MIN);
  const p = await page(t, e);
  await fill(p);
  p.pick(['a.jpg', 'bb.jpg']); await p.in(2);
  await p.until(async () => { const q = await p.again(); return q.text('h1') === 'Зураг' && q.$$('.ph img').length === 2; }, 'ноорог зурагтайгаа хадгалагдсан');
  const [[name, value]] = Object.entries(p.kept().disk);
  assert.match(name, /^cs-form:/);
  assert.ok(!/тууралт|story|age/.test(value) && !name.includes(ID) && !value.includes(e.link(ID)));
  assert.equal(Number(value.split('.')[0]), e.fub.rows.get(ID).endMs + DAY);
  // Буцаад харахад бичсэн нь хэвээр
  const q = await p.again();
  q.$('.back').click();
  await q.h1('Эмчилгээ, эм, харшил');
  assert.equal(q.$('[data-q=meds] input[value=no]').checked, true);
  // Өмнөх алхмын хариултаа арилгаад утасны «буцах»-аар урагш гарсан: дараагийн удаа дутуу алхам дээр нь нээгдэнэ
  q.$('.back').click();
  await q.h1('Юу зовоож байна вэ?');
  q.tick('where', 'arm');
  await q.rest();
  const had = q.kept().disk[name];
  q.w.history.back();
  await q.h1('Эмчилгээ, эм, харшил');
  await q.until(() => q.kept().disk[name] !== had, 'шинэ алхамтайгаа хадгалагдсан');
  assert.equal((await q.again()).text('h1'), 'Юу зовоож байна вэ?');
  // Өөр үзлэгийн холбоос: энэ ноорог нээгдэхгүй
  const other = await page(t, e, { disk: p.kept().disk, hash: `#${bid(2)}.${e.link(bid(2))}` });
  assert.deepEqual([other.text('h1'), other.$('#q-terms').checked], ['Эхлэхийн өмнө', false]);
  const key = { ...e, form: async (req) => Response.json({ ...await (await e.form(req)).json(), draft: 'өөр' }) };
  assert.equal((await page(t, key, { disk: p.kept().disk })).text('h1'), 'Эхлэхийн өмнө', 'зөвхөн серверийн өгсөн түлхүүрээр тайлагдана');
  // Эвдэрсэн, хугацаа дууссан ноорог
  const bad = await page(t, e, { disk: { [name]: value.replace(/.{9}$/, 'AAAAAAAAA') } });
  assert.equal(bad.text('h1'), 'Эхлэхийн өмнө');
  const late = await page(t, e, { disk: { [name]: `${e.clock.t}.${value.split('.').slice(1).join('.')}`, 'cs-form:other': '1.x.y', busad: '1' } });
  assert.deepEqual([late.text('h1'), Object.keys(late.kept().disk)], ['Эхлэхийн өмнө', ['busad']]);
  // Буруу бичсэн хаягаа зассан: хуучин холбоос юу ч нээхгүй, шинэ холбоосоор бичсэн газраасаа үргэлжилнэ
  await e.runner.fixEmail(ID, 'shine@example.org', { admin: true });
  const old = await page(t, e, { disk: p.kept().disk, hash: `#${ID}.${e.link(ID)}` });
  assert.deepEqual([old.text('h1'), old.kept().disk[name]], ['Энэ холбоос хүчингүй болсон', p.kept().disk[name]]);
  const fixed = await page(t, e, { disk: p.kept().disk, hash: `#${ID}.${e.link(ID, 2)}` });
  assert.deepEqual([fixed.text('h1'), fixed.$$('.ph img').length], ['Зураг', 2]);
});

test('хөтөч хадгалахыг зөвшөөрөхгүй: үнэнээр нь хэлнэ, ноороггүй ч бөглөж, илгээж болно; түлхүүр хаягийн мөрөнд үлдэж, дахин ачаалахад ажиллана', async (t) => {
  const e = await booked();
  assert.match((await page(t, e)).text('.kept'), /^Бичсэн зүйл тань энэ төхөөрөмжид түр хадгалагдана/);
  const p = await page(t, e, { noStorage: ['localStorage', 'sessionStorage'] });
  assert.equal(p.w.location.hash, `#${ID}.${e.link(ID)}`);
  assert.match(p.text('.kept'), /^Энэ хөтөч бичсэн зүйлийг хадгалахгүй байна/);
  await fill(p);
  p.pick(['a.jpg', 'bb.jpg']); await p.in(2); p.next();
  await p.h1(SENT);
  assert.equal(e.doc(ID).form.photos, 2);
});

test('утасны «буцах»: алхам алхмаар буцна; хуудасны «Буцах» түүхийг давхарлахгүй; илгээсний дараа асуумж руу буцахгүй', async (t) => {
  const e = await booked();
  const p = await page(t, e);
  await fill(p);
  const deep = p.w.history.length;
  p.w.history.back();
  await p.h1('Эмчилгээ, эм, харшил');
  p.$('.back').click();
  await p.h1('Юу зовоож байна вэ?');
  assert.equal(p.w.history.length, deep);
  // Дутуу алхмыг хөтчийн «урагш» товчоор алгассан: илгээхийн оронд тэр алхам руу нь аваачна
  p.tick('where', 'arm');
  p.w.history.go(2); await p.h1('Зураг');
  p.pick(['a.jpg', 'bb.jpg']); await p.in(2); p.next();
  await p.h1('Юу зовоож байна вэ?');
  assert.deepEqual([p.$$('.q--bad').map((x) => x.dataset.q), p.names()], [['where'], 'open photo photo']);
  p.tick('where', 'arm');
  p.next(); await p.h1('Эмчилгээ, эм, харшил');
  p.next(); await p.h1('Зураг');
  p.next();
  await p.h1(SENT);
  await p.rest();
  assert.equal(p.w.history.state.n ?? 0, 0, 'түүхийн эхэнд: дараагийн «буцах» хуудаснаас гарна');
  p.w.history.forward(); await p.rest();
  assert.equal(p.text('h1'), SENT);
});

test('зураг: сүлжээ тасарвал ижил дугаараар дахин оролдоно, хариу нь алдагдсан ч давхар орохгүй; бүтэлгүйтвэл товчоор; ороогүй зурагтай илгээхгүй', async (t) => {
  const e = await booked();
  const p = await page(t, e);
  await fill(p);
  let lose = 1;
  p.after = async (name) => { if (name === 'photo' && lose) { lose -= 1; throw DOWN; } };
  p.pick('a.jpg');
  await p.in(1);
  assert.deepEqual([p.names(), new Set(p.calls.filter((c) => c.photo).map((c) => c.photo)).size, e.formDoc(ID).photos.length], ['open photo photo', 1, 1]);
  p.before = async (name) => { if (name === 'photo') throw DOWN; };
  p.pick('bb.jpg');
  await p.until(() => p.$('.ph__i--fail'));
  assert.deepEqual([p.calls.filter((c) => c.photo).length, p.text('.ph__i--fail .ph__text')], [5, 'Орсонгүй. Интернэтээ шалгаад дахин оролдоно уу.']);
  p.next();
  assert.deepEqual([p.err(), p.scrolled.className], ['Ороогүй зураг байна. Дахин оролдох эсвэл хасна уу.', 'err']);
  p.pick('ccc.jpg');
  assert.equal(p.err(), '', 'шинэ зураг сонгоход хуучин мэдээ арилна');
  await p.until(() => p.$$('.ph__i--fail').length === 2);
  p.$('.ph__i--fail .mini:last-child').click();
  await p.until(() => p.$$('.ph__i').length === 2);
  p.next();
  assert.ok(/Ороогүй зураг байна/.test(p.err()) && !p.names().includes('submit'));
  // «Дахин оролдох» нь ороогүй бүгдийг
  p.pick('dddd.jpg');
  await p.until(() => p.$$('.ph__i--fail').length === 2);
  p.before = null;
  p.$('.ph__i--fail .mini').click();
  await p.in(3);
  // Интернэт сэргэхэд өөрөө; сервер завгүй байсан бол интернэтийг буруутгахгүй
  p.before = async (name) => (name === 'photo' ? { ok: false, status: 503, json: async () => ({ ok: false, error: 'busy' }) } : null);
  p.pick('eeeee.jpg');
  await p.until(() => p.$('.ph__i--fail'));
  assert.equal(p.text('.ph__i--fail .ph__text'), 'Орсонгүй. Хэсэг хүлээгээд дахин оролдоно уу.');
  p.before = null;
  p.w.dispatchEvent(new p.w.Event('online'));
  await p.in(4);
  p.next();
  await p.h1(SENT);
  assert.equal(e.doc(ID).form.photos, 4);
});

test('зураг: хасах хүсэлтийн хариу нь алдагдвал шинэ дугаараар орно; бусад зураг орох үед гарын байрлал алдагдахгүй', async (t) => {
  const e = await booked();
  const p = await page(t, e);
  await fill(p);
  p.before = async (name) => { if (name === 'photo') throw DOWN; };
  p.pick('a.jpg');
  await p.until(() => p.$('.ph__i--fail'));
  p.before = null;
  p.after = async (name) => { if (name === 'remove') throw DOWN; };
  p.$('.ph__i--fail .mini:last-child').click();
  await p.until(() => /Зургийг хасаж чадсангүй. Интернэтээ шалгаад дахин оролдоно уу/.test(p.err()));
  p.after = null;
  const [first] = p.calls.filter((c) => c.photo).map((c) => c.photo);
  assert.deepEqual(e.formDoc(ID).dropped, [first], 'сервер хассан гэж тэмдэглэсэн');
  p.$('.ph__i--fail .mini').click();
  await p.in(1);
  assert.notEqual(e.formDoc(ID).photos[0].id, first);
  // Эхний зургийн «Хасах» дээр зогсож байхад дараагийн зургууд орно
  const at = p.$('.ph__i--ok .mini');
  at.focus();
  p.pick(['bb.jpg', 'ccc.jpg']);
  await p.in(3);
  assert.equal(p.d.activeElement, at);
  // Орж байгаа зургийнхаа «Хасах» дээр зогсож байхад тэр нь орж дуусна
  let release;
  p.before = (name) => (name === 'photo' ? new Promise((r) => { release = r; }) : null);
  p.pick('dddd.jpg');
  await p.until(() => release);
  p.$('.ph__i--send .mini').focus();
  release();
  await p.in(4);
  assert.equal(p.d.activeElement, p.$$('.ph__i--ok .mini').at(-1));
});

test('зураг хасах: замдаа яваа нь зогсоно, орсон нь серверээс устна; хасаж чадаагүй бол жагсаалтад үлдэнэ — харагдаж байгаа нь л очно', async (t) => {
  const e = await booked();
  const p = await page(t, e);
  await fill(p);
  p.pick(['a.jpg', 'bb.jpg']); await p.in(2);
  // Сервер зургийг хүлээж аваад удаж байхад хасна
  let release;
  p.after = (name) => (name === 'photo' ? new Promise((r) => { release = r; }) : null);
  p.pick('ccc.jpg');
  await p.until(() => release);
  p.$('.ph__i--send .mini').focus();
  p.$('.ph__i--send .mini').click();
  await p.in(2);
  release(); p.after = null;
  await p.until(() => e.formDoc(ID).photos.length === 2);
  assert.equal(p.d.activeElement.id, 'ph-skin');
  // Интернэтгүй үед хасах
  p.before = async (name) => { if (name === 'remove') throw DOWN; };
  p.$('.ph__i--ok .mini').click();
  await p.until(() => /хасаж чадсангүй/.test(p.err()));
  assert.equal(p.$$('.ph__i--ok').length, 2);
  p.before = null;
  p.$('.ph__i--ok .mini').click();
  await p.in(1);
  assert.deepEqual([p.err(), e.formDoc(ID).photos.length, e.photos.of(ID).length], ['', 1, 1]);
  p.next();
  assert.equal(p.err(), 'Арьсны зураг доод тал нь 2 байх ёстой. Одоо 1 байна.');
  p.pick('dddd.jpg'); await p.in(2); p.next();
  await p.h1(SENT);
  assert.deepEqual(p.calls.at(-1).json.photos, e.formDoc(ID).photos.map((x) => x.id));
});

test('зураг: нээгдэхгүй, жижиг, нарийн, давхардсан, хэт олон; бүдэг бол анхааруулна, хориглохгүй', async (t) => {
  const e = await booked();
  const bad = { 'open.heic': 'open', 'small.jpg': 'small', 'pano.jpg': 'narrow' };
  const p = await page(t, e, { prepare: async (f) => { if (bad[f.name]) throw Object.assign(new Error(), { code: bad[f.name] }); return { blob: photoOf(), thumb: 'data:,x', warn: f.name.startsWith('blur') ? 'blur' : '' }; } });
  await fill(p);
  p.pick(['open.heic', 'small.jpg', 'pano.jpg', 'blur.jpg']);
  await p.until(() => p.$$('.ph__i--fail').length === 3 && p.$$('.ph__i--ok').length === 1);
  assert.deepEqual(p.$$('.ph__text').map((x) => x.textContent.split('.')[0]), ['Энэ файлыг нээж чадсангүй', 'Зураг хэт жижиг байна', 'Зураг хэт урт, нарийн байна', 'Бүдэг гарсан байж магадгүй']);
  assert.deepEqual(p.$$('.ph__i--fail').map((x) => x.querySelectorAll('.mini').length), [1, 1, 1], 'дахин оролдоод нэмэргүй');
  for (const x of p.$$('.ph__i--fail .mini')) { void x; p.$('.ph__i--fail .mini').click(); await p.rest(); }
  await p.in(1);
  p.pick('blur.jpg');
  assert.match(p.err(), /аль хэдийн оруулсан/);
  // Хоосон ажилласны дараа ч дараагийн зураг орно
  p.pick(Array.from({ length: 12 }, (_, i) => `${'n'.repeat(i + 1)}.jpg`));
  assert.match(p.err(), /3 зургийг авсангүй/);
  await p.in(10);
  assert.equal(p.text('.photos[data-kind=skin] .ph__note'), '10 зураг орсон. Нэмэх боломжгүй: зургийн тоо дүүрсэн.');
  assert.ok(p.$$('.photos[data-kind=skin] input[type=file]').every((x) => x.disabled) && p.$$('.photos[data-kind=label] input[type=file]').every((x) => !x.disabled));
  p.$('.ph__i--ok .mini').click(); await p.in(9);
  assert.ok(p.$$('.photos[data-kind=skin] input[type=file]').every((x) => !x.disabled));
});

test('нууц эрхтэн орчим л бол арьсны зургийг огт асуухгүй, өмнө оруулснаа ч илгээхгүй; илгээсний дараа ч нэхэхгүй', async (t) => {
  const e = await booked();
  const p = await page(t, e);
  await fill(p);
  p.pick(['a.jpg', 'bb.jpg']); await p.in(2);
  p.$('.back').click(); await p.h1('Эмчилгээ, эм, харшил');
  p.$('.back').click(); await p.h1('Юу зовоож байна вэ?');
  p.tick('where', 'arm'); p.tick('where', 'private'); p.next();
  await p.h1('Эмчилгээ, эм, харшил'); p.next();
  await p.h1('Зураг');
  assert.deepEqual(p.$$('.photos').map((x) => x.dataset.kind), ['label']);
  assert.ok(!p.$('.shots') && !p.$('.guide') && !p.$('[data-q=noPhoto]'), 'зураг авах заавар, чагтлах нүд ч алга');
  assert.match(p.text('.step > .alerts'), new RegExp(`^${NO_PRIVATE} Энэ хэсгийн асуудлыг эмчтэйгээ видео дуудлагаар ярилцана`));
  assert.match(p.text('.lead'), /^Арьсны зураг шаардлагагүй/);
  p.next();
  await p.h1(SENT);
  assert.deepEqual(p.calls.at(-1).json.photos, []);
  assert.deepEqual([e.doc(ID).form.state, e.doc(ID).form.photos, e.formDoc(ID).photos.map((x) => x.round)], ['sent', 0, [0, 0]], 'өмнө оруулсан нь эмчид очоогүй');
  for (const q of [p, await p.again()]) {
    assert.ok(!q.$('.more') && !q.$('.photos'));
    assert.match(q.text('.lead'), /Эмч үзлэгийн өмнө хариултыг тань үзнэ/);
    assert.doesNotMatch(q.text(), /зураг|зургийг/i);
  }
});

test('нууц эрхтэн орчим ба өөр хэсэг: анхааруулга дээрээ ил; зургаа оруулах эсвэл чагтлах хоёрын аль нэг; зураг авах газар бүрт хориг ил харагдана', async (t) => {
  const e = await booked();
  const p = await page(t, e);
  await fill(p, { where: ['arm', 'private'] });
  assert.match(p.text('.step > .alerts'), new RegExp(`^${NO_PRIVATE}`));
  assert.match(p.text('.photos[data-kind=skin]'), new RegExp(`Биеийн өөр хэсгийн зураг: доод тал нь 2, дээд тал нь 10 зураг\\.${NO_PRIVATE}`));
  p.next();
  const err = () => p.text('[data-q=noPhoto] .err');
  assert.deepEqual([err(), p.d.activeElement.id, p.err()], ['Биеийнхээ өөр хэсгийн зургийг оруулна уу (доод тал нь 2). Оруулахгүй бол дээрх нүдийг чагтална уу.', 'q-noPhoto', '']);
  p.tick('noPhoto');
  assert.deepEqual([err(), p.text('.sum')], ['', '']);
  assert.match(p.text('.photos .hint'), /Зураг шаардлагагүй/);
  p.tick('noPhoto');
  p.pick('a.jpg'); await p.in(1);
  p.next();
  assert.match(err(), /^Биеийн өөр хэсгийн зураг доод тал нь 2 байх ёстой. Одоо 1 байна/);
  p.pick('bb.jpg'); await p.in(2);
  assert.deepEqual([err(), p.text('.sum')], ['', ''], 'зургаа оруулахад алдаа нь өөрөө арилна');
  p.next();
  await p.h1(SENT);
  assert.ok(p.text('.more .photos[data-kind=skin]').includes(NO_PRIVATE));
  e.clock.t += MIN;
  await e.see(DOC1_MAIL, 'ask', { id: ID, note: '' });
  assert.ok((await p.again()).text('.photos[data-kind=skin]').includes(NO_PRIVATE), 'эмч зураг хүссэн дэлгэцэд ч');
  // Чагтласан: зураггүй илгээнэ
  const e2 = await booked();
  const q = await page(t, e2);
  await fill(q, { where: ['arm', 'private'] });
  q.tick('noPhoto'); q.next();
  await q.h1(SENT);
  assert.deepEqual([e2.doc(ID).form.photos, q.$('.more')], [0, null]);
});

test('анхааруулга: төрүүлсэн сонголтынхоо яг доор, дэлгэцэд харагдахаар; байрандаа үлдэнэ, арилахад нь алга болно', async (t) => {
  const p = await page(t, await booked());
  p.tick('terms'); p.tick('consent'); p.next();
  await p.h1('Үзлэгт орох хүн');
  p.tick('who', 'self'); p.write('age', '30'); p.tick('sex', 'male'); p.next();
  await p.h1('Юу зовоож байна вэ?');
  const before = (q) => p.$$(`[data-q=${q}] .alerts`).map((x) => [x.previousElementSibling.querySelector('input').value, x.getAttribute('role'), x.dataset.key]);
  p.tick('signs', 'peeling');
  const box = p.$('[data-q=signs] .alerts');
  assert.deepEqual([before('signs'), p.scrolled], [[['peeling', 'alert', 'emergency']], box]);
  p.scrolled = null;
  p.tick('signs', 'swelling');
  assert.deepEqual([p.$('[data-q=signs] .alerts'), p.scrolled], [box, null], 'ижил анхааруулга дахин гарахгүй, үсрэхгүй');
  p.tick('signs', 'peeling');
  assert.deepEqual(before('signs'), [['swelling', 'alert', 'emergency']]);
  p.tick('signs', 'mole'); p.tick('where', 'private');
  assert.deepEqual([before('signs').length, before('where')], [2, [['private', 'alert', 'private']]]);
  p.tick('signs', 'none');
  assert.deepEqual(before('signs'), []);
  // Нэг мөрөн дэх «Тийм / Үгүй»-г салгахгүй
  p.tick('complaint', 'acne'); p.write('story', 'Батга.'); p.tick('since', 'week'); p.tick('symptoms', 'itch'); p.next();
  await p.h1('Эмчилгээ, эм, харшил');
  for (const q of ['treated', 'meds', 'allergy', 'illness']) p.tick(q, 'no');
  p.next(); await p.h1('Батганы тухай');
  p.tick('acneSevere', 'yes');
  assert.deepEqual(before('acneSevere'), [['no', 'alert', 'acne']]);
});

test('мэнгээр хандсан хүн «Цус гарна», «Тархаж байна» гэвэл тэр дор нь анхааруулна; хуудсанд нэг л удаа; зовиураа өөрчилбөл арилна', async (t) => {
  const p = await page(t, await booked());
  p.tick('terms'); p.tick('consent'); p.next();
  await p.h1('Үзлэгт орох хүн');
  p.tick('who', 'self'); p.write('age', '30'); p.tick('sex', 'male'); p.next();
  await p.h1('Юу зовоож байна вэ?');
  const boxes = () => p.$$('.qs .alerts').map((x) => [x.closest('[data-q]').dataset.q, x.previousElementSibling.querySelector('input').value, x.dataset.key]);
  p.tick('signs', 'none'); p.tick('symptoms', 'bleed'); p.tick('trend', 'worse');
  assert.deepEqual(boxes(), [], 'зовиур нь мэнгэ биш');
  // Дээрх асуултын хариултаа өөрчлөхөд доорх асуултад гарсан анхааруулга руу хуудас үсрэхгүй: хариулж байсан газраа үлдэнэ
  p.scrolled = null;
  p.tick('complaint', 'mole');
  assert.deepEqual([boxes(), p.scrolled], [[['symptoms', 'bleed', 'mole']], null]);
  assert.match(p.text('.qs .alerts'), /эмнэлэгт биечлэн үзүүлэх нь зүйтэй.*7600-0505/);
  p.tick('symptoms', 'bleed'); p.tick('symptoms', 'itch');
  assert.deepEqual([boxes(), p.scrolled], [[['trend', 'worse', 'mole']], null]);
  p.tick('trend', 'worse'); p.tick('trend', 'same'); p.tick('symptoms', 'bleed');
  assert.equal(p.scrolled, p.$('[data-q=symptoms] .alerts'), 'хариулсан асуултад нь гарсан бол харагдуулна');
  p.tick('symptoms', 'bleed'); p.tick('trend', 'worse');
  // Яаралтай шинжийн асуулт алхмын төгсгөлд: дээр аль хэдийн гарсан анхааруулга доор давтагдахгүй, дээрх нь арилбал л энд гарна
  p.tick('signs', 'mole');
  assert.deepEqual(boxes(), [['trend', 'worse', 'mole']]);
  p.tick('trend', 'same');
  assert.deepEqual(boxes(), [['signs', 'mole', 'mole']]);
  p.tick('signs', 'none');
  assert.deepEqual(boxes(), []);
  // Хоёр зовиурын нэг нь мэнгэ байхад ч анхааруулна; мэнгийг болиулмагц арилна
  p.tick('trend', 'worse'); p.tick('complaint', 'pigment');
  assert.deepEqual(boxes(), [['trend', 'worse', 'mole']]);
  p.tick('complaint', 'mole');
  assert.deepEqual(boxes(), []);
});

test('гол зовиур: хоёр хүртэл сонгоно, хоёр болмогц үлдсэн нь идэвхгүй болж яаж солихыг хэлнэ; «Бусад» гэвэл бичих талбар гарч, эмчид хоёулаа очно', async (t) => {
  const e = await booked();
  const p = await page(t, e);
  p.tick('terms'); p.tick('consent'); p.next();
  await p.h1('Үзлэгт орох хүн');
  p.tick('who', 'self'); p.write('age', '30'); p.tick('sex', 'male'); p.next();
  await p.h1('Юу зовоож байна вэ?');
  const all = () => p.$$('[data-q=complaint] input');
  const picked = () => all().filter((x) => x.checked).map((x) => x.value);
  const off = () => all().filter((x) => x.disabled).map((x) => x.value);
  const note = () => p.text('[data-q=complaint] .full');
  assert.deepEqual([all().map((x) => x.type).join(' '), p.text('[data-q=complaint] .hint')], [Array(9).fill('checkbox').join(' '), 'Хоёр хүртэлийг сонгож болно.']);
  p.scrolled = null;
  p.tick('complaint', 'acne');
  assert.deepEqual([p.text('.count'), off(), note(), p.scrolled], ['3 / 6', [], '', null]);
  p.tick('complaint', 'scar');
  assert.deepEqual([off(), p.$$('[data-q=complaint] .opt.is-off').length, note(), p.$('[data-q=complaint] .full').getAttribute('role')],
    [['pigment', 'rash', 'itch', 'mole', 'hair', 'nail', 'other'], 7, 'Хоёрыг сонголоо. Солих бол сонгосныхоо нэгийг дахин дарж арилгана.', 'status']);
  assert.equal(p.scrolled, p.$('[data-q=complaint] .full'), 'шинээр гарсан мөр дэлгэцээс гадуур үлдэхгүй');
  // Гурав дахь нь дарагдахгүй (идэвхгүйг тойрсон ч), өмнөх хоёр нь хэвээр
  p.tick('complaint', 'pigment');
  assert.deepEqual(picked(), ['acne', 'scar']);
  all()[1].disabled = false; p.tick('complaint', 'pigment');
  assert.deepEqual([picked(), off().length], [['acne', 'scar'], 7]);
  // Нэгийг нь болиулмагц бусад нь дахин сонгогдоно; батга биш болсон тул батганы алхам хасагдана
  p.tick('complaint', 'acne');
  assert.deepEqual([picked(), off(), p.$$('[data-q=complaint] .opt.is-off').length, note(), p.text('.count')], [['scar'], [], 0, '', '3 / 5']);
  // «Бусад»: бичих талбар зовиурын яг доор гарч, заавал; болиулбал алга болно
  assert.equal(p.$('[data-q=complaintOther]'), null);
  p.scrolled = null;
  p.tick('complaint', 'other');
  assert.deepEqual([p.$('[data-q=complaint]').nextElementSibling.dataset.q, p.text('[data-q=complaintOther] .q__label'), p.$('#q-complaintOther').tagName],
    ['complaintOther', 'Бусад зовиураа бичнэ үү', 'TEXTAREA']);
  assert.deepEqual([p.scrolled, p.d.activeElement.id], [p.$('[data-q=complaintOther]'), ''], 'шинээр гарсан талбар дэлгэцэнд орно; гар (keyboard) өөрөө нээгдэхгүй');
  p.scrolled = null;
  p.tick('complaint', 'other');
  assert.deepEqual([p.$('[data-q=complaintOther]'), p.scrolled], [null, null], 'арилахад хуудас хөдлөхгүй');
  p.tick('complaint', 'other');
  p.write('story', 'Хөлийн уланд хатуурсан зүйл гарсан.'); p.tick('where', 'leg'); p.tick('since', 'month'); p.tick('symptoms', 'pain'); p.tick('signs', 'none'); p.next();
  assert.deepEqual([p.text('h1'), p.$$('.q--bad').map((x) => x.dataset.q), p.d.activeElement.id], ['Юу зовоож байна вэ?', ['complaintOther'], 'q-complaintOther']);
  p.write('complaintOther', ' Үү '); p.next();
  await p.h1('Эмчилгээ, эм, харшил');
  // Буцаж ирэхэд: сонгосон хоёр, идэвхгүй долоо, бичсэн нь хэвээр
  p.$('.back').click();
  await p.h1('Юу зовоож байна вэ?');
  assert.deepEqual([picked(), off().length, note().length > 0, p.$('#q-complaintOther').value], [['scar', 'other'], 7, true, ' Үү ']);
  p.next();
  await p.h1('Эмчилгээ, эм, харшил');
  for (const q of ['treated', 'meds', 'allergy', 'illness']) p.tick(q, 'no');
  p.next();
  await p.h1('Зураг');
  p.pick(['a.jpg', 'bb.jpg']); await p.in(2); p.next();
  await p.h1(SENT);
  const { answers, rows } = e.formDoc(ID);
  assert.deepEqual([answers.complaint, answers.complaintOther], [['scar', 'other'], 'Үү']);
  assert.deepEqual(rows.find((s) => s.title === 'Юу зовоож байна вэ?').rows.slice(0, 2).map((r) => [r.q, r.a]),
    [['Гол зовиур аль нь вэ?', ['Сорви', 'Бусад']], ['Бусад зовиураа бичнэ үү', ['Үү']]]);
});

test('өмнөх хувилбарт нэгийг сонгосон гол зовиур ноорогт үлдсэн бол шинэ хуудсанд сонгогдсон хэвээр нээгдэнэ', async (t) => {
  // Өмнөх хувилбарын хуудас: гол зовиурт нэгийг л сонгодог, хариулт нь нэг мөр
  const OLD = CODE.replace("id: 'complaint', type: 'many', most: 2,", "id: 'complaint', type: 'one',");
  assert.notEqual(OLD, CODE);
  const p = await page(t, await booked(), { code: OLD });
  p.tick('terms'); p.tick('consent'); p.next();
  await p.h1('Үзлэгт орох хүн');
  p.tick('who', 'self'); p.write('age', '30'); p.tick('sex', 'male'); p.next();
  await p.h1('Юу зовоож байна вэ?');
  assert.equal(p.$('[data-q=complaint] input[value=acne]').type, 'radio');
  p.tick('complaint', 'acne');
  let q = null;
  await p.until(async () => { q = await p.again(); return q.text('h1') === 'Юу зовоож байна вэ?' && q.$('[data-q=complaint] input[value=acne]').checked; }, 'ноорогийн зовиур шинэ хуудсанд сонгогдсон');
  const box = q.$('[data-q=complaint] input[value=acne]');
  assert.deepEqual([box.type, q.$$('[data-q=complaint] input:checked').length, q.text('.count')], ['checkbox', 1, '3 / 6'], 'батганы алхам ч хэвээр');
  q.tick('complaint', 'scar');
  assert.deepEqual(q.$$('[data-q=complaint] input:checked').map((x) => x.value), ['acne', 'scar']);
});

test('арьсны асуудлаа бичих асуулт заавал биш: тэмдэгтэй, хоосон орхиод үргэлжлүүлж, илгээж болно; эмчид «хариулаагүй» мөр болж очно', async (t) => {
  const e = await booked();
  const p = await page(t, e);
  p.tick('terms'); p.tick('consent'); p.next();
  await p.h1('Үзлэгт орох хүн');
  p.tick('who', 'self'); p.write('age', '34'); p.tick('sex', 'male'); p.next();
  await p.h1('Юу зовоож байна вэ?');
  assert.equal(p.text('[data-q=story] .q__label'), 'Арьсны асуудлынхаа талаар дэлгэрэнгүй бичнэ үү заавал биш');
  assert.deepEqual([p.text('[data-q=story] .free'), p.$('#q-story').required, p.$('#q-story').rows], ['заавал биш', false, 4]);
  assert.match(p.text('[data-q=story] .hint'), /^Анх юу гарсан, хэрхэн өөрчлөгдсөн/);
  // Заавал асуултууд хэвээр: тэдгээрийг бөглөөгүй бол энэ алхмаас гарахгүй, харин бичих талбар улаанаар тэмдэглэгдэхгүй
  p.next();
  await p.rest();
  const bad = p.$$('.q--bad').map((x) => x.dataset.q);
  assert.deepEqual([p.text('h1'), bad.includes('complaint'), bad.includes('story')], ['Юу зовоож байна вэ?', true, false]);
  // Юу ч бичээгүй (зай л дарсан): алдаагүй, дараагийн алхам руу гарна
  p.tick('complaint', 'rash'); p.tick('where', 'arm'); p.tick('since', 'week'); p.tick('symptoms', 'itch'); p.tick('signs', 'none');
  p.write('story', '   '); p.next();
  await p.h1('Эмчилгээ, эм, харшил');
  for (const q of ['treated', 'meds', 'allergy', 'illness']) p.tick(q, 'no');
  p.next();
  await p.h1('Зураг');
  p.pick(['a.jpg', 'bb.jpg']); await p.in(2); p.next();
  await p.h1(SENT);
  const { answers, rows } = e.formDoc(ID);
  assert.equal('story' in answers, false);
  assert.deepEqual(rows.find((s) => s.title === 'Юу зовоож байна вэ?').rows.find((r) => r.q === 'Арьсны асуудлынхаа талаар дэлгэрэнгүй бичнэ үү'), { q: 'Арьсны асуудлынхаа талаар дэлгэрэнгүй бичнэ үү', a: [], mark: false });
});

test('«Юу зовоож байна вэ?» хуудас арьсны энгийн асуултаар эхэлж, яаралтай шинжийн асуулт тайлбартайгаа төгсгөлд нь байна', async (t) => {
  const p = await page(t, await booked());
  p.tick('terms'); p.tick('consent'); p.next();
  await p.h1('Үзлэгт орох хүн');
  p.tick('who', 'self'); p.write('age', '30'); p.tick('sex', 'male'); p.next();
  await p.h1('Юу зовоож байна вэ?');
  const order = p.$$('.qs [data-q]').map((n) => n.dataset.q);
  assert.deepEqual([order[0], order[1], order.at(-1)], ['complaint', 'symptoms', 'signs']);
  assert.match(p.text('[data-q=signs] .hint'), /Ховор тохиолддог хүнд шинжүүд\. Байхгүй бол «Аль нь ч үгүй»-г сонгоно\./);
  assert.equal(p.$$('[data-q=signs] input').length, 5, 'мөр нэмэгдээгүй');
  // Төгсгөлд байсан ч яаралтай шинж сонгомогц 103-ын анхааруулга тэр дор нь гарна
  p.tick('signs', 'swelling');
  assert.match(p.text('[data-q=signs] .alerts'), /103 руу залгах/);
});

test('хоёр товшилт: шинэ дэлгэцийн яг тэнд байгаа зүйлийг дарахгүй; гар, дэлгэц уншигчийн даралт хэвээр', async (t) => {
  const p = await page(t, await booked());
  let now = 0;
  p.w.performance.now = () => now;
  const tap = (sel) => p.$(sel).dispatchEvent(new p.w.MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
  now = 10_000;
  tap('#q-terms'); tap('#q-consent'); tap('button[type=submit]');
  await p.h1('Үзлэгт орох хүн');
  now += 200;
  tap('[data-q=who] input[value=other]');
  assert.equal(p.$('[data-q=who] input:checked'), null);
  p.tick('who', 'other');
  assert.equal(p.$('[data-q=who] input:checked').value, 'other');
  now += 400;
  tap('[data-q=who] input[value=self]');
  assert.equal(p.$('[data-q=who] input:checked').value, 'self');
});

test('нас: «34»-ийн «3» дээр хүүхдийн асуулт үсэрч гарахгүй; нэг оронтой нас бол түр зогсоход, эсвэл өөр зүйл рүү шилжихэд гарна', async (t) => {
  const p = await page(t, await booked(), { wait: 60 });
  p.tick('terms'); p.tick('consent'); p.next();
  await p.h1('Үзлэгт орох хүн');
  const child = () => Boolean(p.$('[data-q=guardian]'));
  p.type('age', '3');
  assert.equal(child(), false);
  p.type('age', '34');
  await new Promise((r) => { setTimeout(r, 90); });
  assert.equal(child(), false);
  p.type('age', '7');
  assert.equal(child(), false);
  await p.until(child, 'түр зогсоход гарна');
  p.type('age', '34');
  assert.equal(child(), false);
  p.type('age', '5'); p.$('#q-age').dispatchEvent(new p.w.Event('change', { bubbles: true }));
  assert.equal(child(), true);
  p.type('age', '12');
  assert.equal(child(), true);
});

test('урт бичвэр: чимээгүй таслахгүй, хэдэн тэмдэгт болсныг хэлнэ; өмнөх алхмын алдаа дараагийн алхамд тоологдохгүй', async (t) => {
  const p = await page(t, await booked());
  p.tick('terms'); p.tick('consent'); p.next();
  await p.h1('Үзлэгт орох хүн');
  p.tick('who', 'self'); p.write('age', '30'); p.tick('sex', 'male'); p.next();
  await p.h1('Юу зовоож байна вэ?');
  assert.ok(p.$$('textarea').every((x) => !x.hasAttribute('maxlength')));
  p.write('story', 'а'.repeat(1720)); p.next();
  assert.equal(p.text('[data-q=story] .err'), 'Хариулт хэт урт байна (1720 тэмдэгт). 1500 тэмдэгтэд багтаана уу.');
  p.$('.back').click();
  await p.h1('Үзлэгт орох хүн');
  assert.equal(p.text('.sum'), '');
  p.tick('who', 'other'); p.next();
  assert.equal(p.text('.sum'), 'Улаанаар тэмдэглэсэн хэсгийг бөглөнө үү.');
});

test('илгээх: сүлжээ тасарвал бичсэн нь хэвээр, дахин дарна; хариу нь алдагдсан бол очсоныг нь асууж мэднэ; хоёр дарахад нэг хүсэлт', async (t) => {
  const e = await booked();
  const p = await page(t, e);
  await fill(p);
  p.pick(['a.jpg', 'bb.jpg']); await p.in(2);
  let cut;
  p.before = (name) => (name === 'submit' ? new Promise((_, no) => { cut = () => no(DOWN); }) : null);
  p.next();
  p.next();
  p.$('form').dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true }));   // «Enter»
  await p.until(() => p.$('button[type=submit]').disabled && cut);
  p.$('form').dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true }));   // товч идэвхгүй ч
  cut();
  await p.until(() => /^Илгээж чадсангүй. Оруулсан зүйл тань хэвээр байгаа. Интернэтээ шалгаад дахин оролдоно уу/.test(p.text('.sum')));
  assert.equal(p.names(), 'open photo photo submit open');
  assert.deepEqual([p.$('button[type=submit]').disabled, p.text('button[type=submit]'), p.$$('.ph__i--ok').length, p.$$('[inert]').length], [false, 'Асуумж илгээх', 2, 0]);
  p.before = null;
  p.after = async (name) => { if (name === 'submit') throw DOWN; };
  p.next();
  await p.h1(SENT);
  assert.deepEqual([p.names(), e.doc(ID).form.round], ['open photo photo submit open submit open', 1]);
  assert.equal(p.$('.note'), null, 'яг ижил асуумж хоёр оролдсон: өмнөх нь очсон ч ялгаагүй');
});

test('илгээх: хариу нь ирээгүйн дараа хариултаа зассан, эсвэл өөр төхөөрөмжөөс илгээсэн бол өмнөх нь очсоныг хэлнэ', async (t) => {
  const e = await booked();
  const p = await page(t, e);
  await fill(p);
  p.pick(['a.jpg', 'bb.jpg']); await p.in(2);
  p.after = async (name) => { if (name === 'submit') throw DOWN; };
  p.before = async (name) => { if (name === 'open') throw DOWN; };
  p.next();
  await p.until(() => /Илгээж чадсангүй/.test(p.text('.sum')) && !p.$('button[type=submit]').disabled);
  assert.equal(e.doc(ID).form.state, 'sent');
  p.before = null; p.after = null;
  p.$('.back').click(); await p.h1('Эмчилгээ, эм, харшил');
  p.write('using', 'Шинэ тос'); p.next();
  await p.h1('Зураг'); p.next();
  await p.h1(SENT);
  assert.match(p.text('.note'), /^Асуумж тань өмнө нь очсон байна. Түүнээс хойш өөрчилсөн зүйл эмчид очоогүй байж болно/);
  assert.deepEqual([e.doc(ID).form.round, e.formDoc(ID).answers.using], [1, undefined]);
  // Утсаараа бөглөж байхад компьютерээсээ илгээсэн
  const e2 = await booked();
  const [phone, desk] = [await page(t, e2), await page(t, e2)];
  await fill(phone); phone.pick(['a.jpg', 'bb.jpg']); await phone.in(2);
  await fill(desk); desk.pick(['c.jpg', 'dd.jpg']); await desk.in(2); desk.next(); await desk.h1(SENT);
  assert.equal(desk.$('.note'), null);
  phone.next(); await phone.h1(SENT);
  assert.match(phone.text('.note'), /өмнө нь очсон байна/);
  assert.equal(phone.$$('.more .ph__i--ok').length, 2, 'очоогүй зургаа эндээс нэмж илгээнэ');
});

test('илгээж байх хооронд: зураг, хариулт, алхам өөрчлөгдөхгүй; «буцах» дарсан ч энэ дэлгэцдээ үлдэнэ', async (t) => {
  const e = await booked();
  const p = await page(t, e);
  await fill(p);
  p.pick(['a.jpg', 'bb.jpg']); await p.in(2);
  let release;
  p.before = (name) => (name === 'submit' ? new Promise((r) => { release = r; }) : null);
  p.next();
  await p.until(() => release);
  assert.deepEqual(p.$$('[inert]').map((x) => x.className), ['back', 'qs', 'photos', 'photos']);
  p.pick('ccc.jpg');
  p.$('.ph__i--ok .mini').click();
  p.w.history.back();
  await p.rest();
  assert.deepEqual([p.text('h1'), p.$$('.ph__i').length, p.names(), p.w.history.state.step], ['Зураг', 2, 'open photo photo submit', 'photos']);
  release();
  await p.h1(SENT);
  await p.rest();
  assert.deepEqual([e.doc(ID).form.photos, p.w.history.state.n ?? 0], [2, 0]);
});

test('зураг орж дуусаагүй байхад «Илгээх»: хүлээгээд бүгдийг нь илгээнэ; санд алга болсон зургийг хуудас мэдэж, жагсаалтаа засна', async (t) => {
  const e = await booked();
  const p = await page(t, e);
  await fill(p);
  let release;
  p.before = (name) => (name === 'photo' ? new Promise((r) => { release = r; }) : null);
  p.pick(['a.jpg', 'bb.jpg']);
  await p.until(() => release);
  p.next();
  assert.match(p.text('button[type=submit]'), /Зураг орж дуусахыг хүлээж байна/);
  // Хүлээж байхдаа буцаж болно: илгээгдэхгүй; дахин дарахад илгээнэ
  p.$('.back').click();
  await p.h1('Эмчилгээ, эм, харшил');
  p.before = null; release();
  await p.until(() => e.formDoc(ID)?.photos.length === 2);
  await p.rest();
  assert.ok(!p.names().includes('submit') && p.text('h1') === 'Эмчилгээ, эм, харшил');
  p.next(); await p.h1('Зураг');
  p.before = (name) => (name === 'photo' ? new Promise((r) => { release = r; }) : null);
  release = null;
  p.pick(['ccc.jpg', 'dddd.jpg']);
  await p.until(() => release);
  p.next();
  p.$$('.ph__i--wait .mini').at(-1).click();                                       // хүлээж байхдаа нэгийг нь хасав
  p.before = null; release();
  await p.h1(SENT);
  assert.equal(e.doc(ID).form.photos, 3);
  // Хүлээж байхад нэг нь орж чадаагүй, эсвэл хасаад хоёроос цөөрсөн: илгээхгүй, шалтгааныг нь хэлнэ
  const w = await page(t, await booked());
  await fill(w);
  w.pick(['a.jpg', 'bb.jpg']); await w.in(2);
  const hold = async (name) => { release = null; w.before = (x) => (x === 'photo' ? new Promise((r, no) => { release = no; }) : null); w.pick(name); await w.until(() => release); w.next(); };
  await hold('ccc.jpg');
  w.before = async (name) => { if (name === 'photo') throw DOWN; };
  release(DOWN);
  await w.until(() => /^Ороогүй зураг байна/.test(w.err()));
  for (const x of ['.ph__i--fail', '.ph__i--ok']) { const n = w.$$('.ph__i').length; w.$(`${x} .mini:last-child`).click(); await w.until(() => w.$$('.ph__i').length === n - 1); }
  await hold('dddd.jpg');
  w.$('.ph__i--send .mini').click();
  await w.until(() => w.err() === 'Арьсны зураг доод тал нь 2 байх ёстой. Одоо 1 байна.');
  await w.rest();
  assert.ok(!w.names().includes('submit') && !w.$('button[type=submit]').disabled);
  // Өөр табд хассан зураг
  const e2 = await booked();
  const q = await page(t, e2);
  await fill(q);
  q.pick(['a.jpg', 'bb.jpg', 'ccc.jpg']); await q.in(3);
  await e2.ask('remove', ID, { photo: e2.formDoc(ID).photos[0].id });
  q.next();
  await q.until(() => /Зарим зураг хадгалагдаагүй/.test(q.err()));
  await q.in(2);
  q.next();
  await q.h1(SENT);
});

test('нэмэлт зураг: илгээсний дараа нэг мөрөнд нуугдмал; оруулаад «илгээх» дарна; эмч хүссэн бол тайлбартай, шууд нээлттэй', async (t) => {
  const e = await booked();
  const p = await sent(t, e);
  assert.deepEqual([p.$('.more').tagName, p.$('.more').open, p.$('.more .btn--main').hidden], ['DETAILS', false, true]);
  p.pick(['ccc.jpg', 'dddd.jpg']);
  await p.in(2);
  assert.equal(p.text('.more .btn--main'), '2 зургийг эмчид илгээх');
  assert.equal(p.text('.photos[data-kind=skin] .ph__note'), '2 зураг орсон. Одоо эмчид илгээнэ үү.');
  // «Илгээх» нь сая оруулсан зургийн яг доор; шошгоны зураг нэмбэл түүний доор
  const order = () => p.$$('.more .photos, .more .send').map((n) => n.dataset.kind ?? 'send').join(' ');
  assert.equal(order(), 'skin send label');
  p.pick('shoshgo.jpg', 'label');
  await p.in(1, 'label');
  assert.equal(order(), 'skin label send');
  p.$('.photos[data-kind=label] .ph__acts .mini:last-child').click();
  await p.until(() => !p.$('.photos[data-kind=label] .ph__i'));
  assert.equal(order(), 'skin send label');
  // Илгээлгүй дахин ачаалсан: илгээгээгүй зураг нь нээлттэй харагдана
  const back = await p.again();
  assert.deepEqual([back.$('.more').open, back.$$('.ph__i--ok').length], [true, 2]);
  p.$('.more .btn--main').click();
  await p.until(() => /Нэмэлт зургийг эмчид илгээлээ/.test(p.text()));
  assert.deepEqual([e.doc(ID).form.photos, e.formDoc(ID).photos.every((x) => x.round), p.$$('.ph__i').length], [4, true, 0]);
  // Нөгөө табд хуучин жагсаалтаараа дарсан: давхар илгээхгүй
  back.$('.more .btn--main').click();
  await back.until(() => /Нэмэлт зургийг эмчид илгээлээ/.test(back.text()));
  assert.equal(e.doc(ID).form.round, 2);
  e.clock.t += MIN;
  await e.see(DOC1_MAIL, 'ask', { id: ID, note: 'Тохойн дотор талыг\n<b>ойроос</b>' });
  const q = await p.again();
  assert.deepEqual([q.text('h1'), q.$('.quote').textContent, q.$('.more')], ['Эмч зургийг дахин авахыг хүсэж байна', 'Тохойн дотор талыг\n<b>ойроос</b>', null]);
  q.pick('eeeee.jpg'); await q.in(1);
  assert.equal(q.text('.end ~ section .btn--main'), 'Зургийг эмчид илгээх');
  q.$('.btn--main').click();
  await q.h1(SENT);
  assert.equal(e.formDoc(ID).photos.at(-1).round, 3);
  // Хүсэлт хүрээгүй: зураг нь хэвээр. Хүрсэн ч хариу нь алдагдсан: очсоныг нь асууж мэднэ; хоёр дарсан ч нэг хүсэлт
  q.before = async (name) => { if (name === 'add') throw DOWN; };
  q.pick('ffffff.jpg'); await q.in(1);
  q.$('.more .btn--main').click();
  await q.until(() => /^Илгээж чадсангүй/.test(q.text('.sum')));
  assert.deepEqual([q.$$('.ph__i--ok').length, e.doc(ID).form.round], [1, 3]);
  q.before = null;
  q.after = async (name) => { if (name === 'add') throw DOWN; };
  q.$('.more .btn--main').click();
  q.$('.more .btn--main').click();
  await q.until(() => !q.$('.ph__i'));
  assert.deepEqual([q.names(), e.doc(ID).form.round], ['open photo add photo add open add open', 4]);
});

test('нээгдэхгүй үеүд: дутуу, буруу, хуучин холбоос; төлөөгүй, цуцлагдсан, өнгөрсөн; зургийн сан унтарсан; интернэтгүй → дахин оролдоно', async (t) => {
  const e = await booked();
  const first = async (o) => { const p = await page(t, e, o); return p.text('h1'); };
  for (const hash of ['', '#', '#x', `#${ID}`, `#${ID}.1.${'a'.repeat(43)}`, `#${ID}.${e.link(ID)}x`, '#%E0%A4%A']) assert.equal(await first({ hash }), 'Холбоос дутуу байна', hash);
  // Дутуу холбоос өмнөх үзлэгийн асуумжийг нээхгүй
  assert.equal(await first({ hash: '#x', tab: { 'cs-form': `${ID}.${e.link(ID)}` } }), 'Холбоос дутуу байна');
  const p = await page(t, e, { hash: '', tab: { 'cs-form': `${ID}.${e.link(ID)}` } });
  assert.equal(p.text('h1'), 'Эхлэхийн өмнө');
  // Интернэтгүй
  const off = await page(t, { ...e, form: async () => { throw DOWN; } });
  assert.deepEqual([off.text('h1'), off.$$('.acts .btn').length], ['Холбогдож чадсангүй', 2]);
  off.e.form = e.form;
  off.$('.acts button').click();
  assert.deepEqual([off.$('.acts button').disabled, off.text('.acts button')], [true, 'Шалгаж байна…']);
  await off.h1('Эхлэхийн өмнө');
  e.photos.state.on = false;
  assert.equal(await first(), 'Асуумж түр ажиллахгүй байна');
  e.photos.state.on = true;
  await e.register(bid(2));
  assert.equal(await first({ hash: `#${bid(2)}.${e.link(bid(2))}` }), 'Төлбөр баталгаажаагүй байна');
  // И-мэйлээ зассан → хуучин холбоос; үзлэг өнгөрсөн; цуцлагдсан
  const { c, updateTime } = await e.store.get(ID);
  await e.store.put(ID, { form: { ...c.form, ver: 2 } }, updateTime);
  assert.equal(await first(), 'Энэ холбоос хүчингүй болсон');
  const hash = `#${ID}.${e.link(ID, 2)}`;
  assert.equal(await first({ hash }), 'Эхлэхийн өмнө');
  const t0 = e.clock.t;
  e.clock.t = e.fub.rows.get(ID).endMs + 25 * HOUR;
  assert.equal(await first({ hash }), 'Асуумж хаагдсан');
  e.clock.t = t0;
  e.fub.set(ID, { status: 'cancelled' });
  await e.pass(HOUR);
  assert.equal(await first({ hash }), 'Онлайн үзлэг цуцлагдсан');
});

test('хуучин хувилбартай хуудас: НЭГ удаа дахин ачаална, бичсэн нь үлдэж, юу болсныг хэлнэ; дараа нь ч зөрвөл гацахгүй', async (t) => {
  const e = await booked();
  const p = await page(t, e);
  await fill(p);
  p.pick(['a.jpg', 'bb.jpg']); await p.in(2);
  const old = async (name) => (name === 'submit' ? { ok: false, status: 409, json: async () => ({ ok: false, error: 'reload', version: 'шинэ' }) } : null);
  p.before = old;
  p.next();
  await p.until(() => p.reloads === 1);
  const q = await p.again();
  assert.equal(q.text('h1'), 'Зураг', 'дахин ачаалахаас өмнө хадгалсан');
  assert.match(q.text('.note[role=status]'), /^Асуумж шинэчлэгдсэн тул хуудсыг дахин ачааллаа. Бичсэн зүйл тань хэвээр байгаа. Асуумж хараахан илгээгдээгүй/);
  assert.equal((await q.again()).$('.note'), null, 'нэг л удаа хэлнэ');
  q.before = old;
  await q.in(2);
  q.next();
  await q.until(() => /шинэ хувилбар гарсан тул илгээгдсэнгүй. Хуудсаа дахин ачаалаад/.test(q.text('.sum')));
  assert.equal(q.reloads, 0);
  q.before = null; q.next();
  await q.h1(SENT);
  // Нээхэд нь сервер шинэ хувилбартай
  const fresh = { ...e, form: async (req) => { const r = await (await e.form(req)).json(); return Response.json({ ...r, version: 'шинэ' }); } };
  await e.register(bid(3)); e.fub.pay(bid(3)); await e.pass(5 * MIN);
  const hash = `#${bid(3)}.${e.link(bid(3))}`;
  const r = page(t, fresh, { hash }).catch((x) => x);
  assert.match(String(await r), /эхний дэлгэц — болсонгүй/, 'дахин ачаалахыг хүлээнэ');
  const s = await page(t, fresh, { hash, tab: { 'cs-form-v': 'шинэ' } });
  assert.equal(s.text('h1'), 'Эхлэхийн өмнө');
  // Хадгалахгүй хөтөч: өөрөө дахин ачаалбал бичсэн нь алга болно
  const n = await page(t, e, { hash, noStorage: ['localStorage'] });
  await fill(n);
  n.pick(['a.jpg', 'bb.jpg']); await n.in(2);
  n.before = old;
  n.next();
  await n.until(() => /шинэ хувилбар гарсан/.test(n.text('.sum')));
  assert.equal(n.reloads, 0);
});

test('шинэ хувилбар гарсан байхад нээсэн хуудас өмнөх ноорогийг дарахгүй', async (t) => {
  const e = await booked();
  const p = await page(t, e);
  await fill(p);
  await p.until(() => Object.keys(p.kept().disk).length === 1);
  await p.rest();
  const kept = p.kept();
  const fresh = { ...e, form: async (req) => Response.json({ ...await (await e.form(req)).json(), version: 'шинэ' }) };
  const disk = { ...kept.disk };
  let w = null;
  await assert.rejects(page(t, fresh, { hash: '', ...kept, seen: (x) => { w = x; } }), /эхний дэлгэц — болсонгүй/, 'дахин ачаалахыг хүлээнэ');
  assert.deepEqual({ ...w.localStorage }, disk);
});

test('илгээгдсэн асуумжийн хариулт төхөөрөмжид үлдэхгүй: өөр төхөөрөмжөөс илгээсэн, хаагдсан үед ноорог арилна; илгээгээгүй зургийн жижиг хувилбар л үлдэнэ', async (t) => {
  const e = await booked();
  const [p, desk] = [await page(t, e), await page(t, e)];
  await fill(p);
  p.pick(['a.jpg', 'bb.jpg']); await p.in(2);
  await p.until(async () => (await p.again()).$$('.ph img').length === 2);
  const kept = p.kept();
  const [name] = Object.keys(kept.disk);
  await fill(desk); desk.pick(['ccc.jpg', 'dddd.jpg']); await desk.in(2); desk.next(); await desk.h1(SENT);
  const q = await page(t, e, { hash: '', ...kept });
  assert.deepEqual([q.text('h1'), q.$$('.more .ph img').length], [SENT, 2]);
  await q.until(() => q.kept().disk[name] !== kept.disk[name]);
  assert.ok(q.kept().disk[name].length < kept.disk[name].length, 'хариултгүй');
  assert.equal((await q.again()).$$('.more .ph img').length, 2);
  // Илгээж амжаагүй байхад үзлэг нь цуцлагдсан
  const e2 = await booked();
  const r = await page(t, e2);
  await fill(r);
  await r.until(() => Object.keys(r.kept().disk).length === 1);
  e2.fub.set(ID, { status: 'cancelled' });
  await e2.pass(HOUR);
  const off = await r.again();
  assert.equal(off.text('h1'), 'Онлайн үзлэг цуцлагдсан');
  await off.until(() => Object.keys(off.kept().disk).length === 0);
});

test('дахин ачаалахаас өмнө орж амжаагүй зургийг мартахгүй; өөр табд бичсэнийг хуучин таб дарахгүй', async (t) => {
  const e = await booked();
  const p = await page(t, e);
  await fill(p);
  p.before = (name) => (name === 'photo' ? new Promise(() => {}) : null);
  p.pick(['a.jpg', 'bb.jpg']); p.pick('ccc.jpg', 'label');
  await p.until(() => p.$('.ph__i--send'));
  await p.rest();
  const q = await p.again();
  assert.deepEqual([q.err(), q.$$('.ph__i').length], ['Өмнө сонгосон 3 зураг орж амжаагүй. Дахин сонгоно уу.', 0]);
  await q.rest();
  assert.equal((await q.again()).err(), '', 'нэг л удаа хэлнэ');
  // Далд орсон таб: өөрчлөлтгүй бол юу ч бичихгүй
  const hide = async (x) => { Object.defineProperty(x.d, 'visibilityState', { configurable: true, value: 'hidden' }); x.d.dispatchEvent(new x.w.Event('visibilitychange')); await x.rest(); };
  const [name] = Object.keys(q.kept().disk);
  q.w.localStorage.setItem(name, 'өөр таб');
  await hide(q);
  assert.equal(q.kept().disk[name], 'өөр таб');
  const slow = await page(t, e, { hash: '', ...q.kept(), wait: 5000 });
  slow.tick('terms');
  assert.equal(slow.kept().disk[name], undefined);
  await hide(slow);
  assert.match(slow.kept().disk[name] ?? '', /^\d+\../, 'бичсэн нь 0.4 секунд хүлээлгүй хадгалагдана');
});

test('илгээсний дараах дэлгэц: үзлэг өнгөрсөн, цуцлагдсан бол «үзлэгийн өмнө», Meet-ийн тухай бичихгүй', async (t) => {
  const e = await booked();
  const p = await sent(t, e);
  assert.match(p.text(), /Баярлалаа. Эмч үзлэгийн өмнө хариулт, зургийг тань үзнэ.*Google Meet-ийн холбоос/);
  e.clock.t = e.fub.rows.get(ID).endMs + MIN;
  const past = await p.again();
  assert.equal(past.text('.lead'), '1-р сарын 10-нд 10:05 цагт ирсэн.');
  assert.doesNotMatch(past.text(), /Meet|өмнө/);
  const e2 = await booked();
  const q = await sent(t, e2);
  e2.fub.set(ID, { status: 'cancelled' });
  await e2.pass(HOUR);
  const off = await q.again();
  assert.equal(off.text('.lead'), '1-р сарын 10-нд 10:05 цагт ирсэн. Энэ үзлэг цуцлагдсан.');
  assert.ok(!/Meet|өмнө/.test(off.text()) && !off.$('.more'));
});

test('сервер хариултыг өөрөөр үзвэл тухайн алхам руу нь буцаана; дундуур нь хаагдвал, хаяг солигдвол байдлыг нь хэлнэ', async (t) => {
  const e = await booked();
  const p = await page(t, e);
  await fill(p);
  p.pick(['a.jpg', 'bb.jpg']); await p.in(2);
  const say = (status, body) => { p.before = async (name) => (name === 'submit' ? { ok: false, status, json: async () => ({ ok: false, ...body }) } : null); };
  say(422, { error: 'answers', errors: [{ id: 'story', step: 'skin', text: 'Хэт урт.' }] });
  p.next();
  await p.h1('Юу зовоож байна вэ?');
  assert.match(p.text('.sum'), /Энэ хэсгийн хариултаа шалгаад дахин илгээнэ үү/);
  p.next(); await p.h1('Эмчилгээ, эм, харшил'); p.next(); await p.h1('Зураг');
  assert.equal(p.$$('.ph__i--ok').length, 2);
  say(422, { error: 'answers', errors: [{ id: 'x', step: 'x', text: 'x' }] });
  p.next(); await p.until(() => /Илгээж чадсангүй/.test(p.text('.sum')));
  say(403, { error: 'old_link' });
  p.next(); await p.h1('Энэ холбоос хүчингүй болсон');
  const q = await p.again();
  q.before = async (name) => { if (name === 'submit') e.clock.t = e.fub.rows.get(ID).endMs + 25 * HOUR; };
  await q.in(2); q.next();
  await q.h1('Асуумж хаагдсан');
  assert.equal(e.doc(ID).form.state, 'draft');
});

test('туршилтын асуумж: тэмдэгтэй, захидалгүй', async (t) => {
  const e = await consultEnv({ photos: true });
  const r = await e.admin.handle({ action: 'form-sample' }, { email: 'hello@skinaid.mn' }, 0);
  const { visit } = r.data ?? r.body ?? r;
  const p = await page(t, e, { hash: `#${visit.formUrl.split('#')[1]}` });
  assert.match(p.text('.sample'), /Туршилтын асуумж/);
  await fill(p); p.pick(['a.jpg', 'bb.jpg']); await p.in(2); p.next();
  await p.h1(SENT);
  assert.equal(p.text('.visit').includes(DOC1.name), false);
  assert.equal(GUEST.email.length > 0 && e.g.calls.filter((c) => /gmail|calendar/.test(c.url)).length, 0);
  assert.equal(p.calls.at(-1).json.v, FORM_VERSION);
});
