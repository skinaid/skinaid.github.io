// Захиалгын маягтын «Онлайн үзлэг» (assets/js/booking.js + booking-consult.js) — хөтчийн ЖИНХЭНЭ код (JSDOM), СЕРВЕРИЙН жинхэнэ код
// (public-api.js → runner.js), хуурамч UB Beauty, Google, сан. Гол шалгуур: ердийн зочинд юу ч өөрчлөгдөхгүй (/api/consult дуудагдахгүй,
// модуль ачаалагдахгүй); бүртгэгдээгүй захиалгад QR харагдахгүй; буруу хаягт урилга явахгүйд тусална. Сүлжээгүй, өгөгдөл ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { FORM_VERSION } from '../../assets/js/consult-form-schema.js';
import { CONSULT_SERVICE_ID } from '../../assets/js/consult-rules.js';
import { UB_LINKS } from '../../assets/js/ub-catalog.js';
import { ANSWERS, bid, consultEnv, DAY, DOC1, DOC1_MAIL, DOC2, GUEST, HOUR, MIN, photoOf, T0 } from './_consult-env.mjs';

const read = (path) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const html = read('index.html');
const plain = (path) => read(path).replace(/^import .+;$/gm, '').replace(/^export /gm, '');
const IMPORT = /import\('\.\/booking-consult\.js(?:\?v=[0-9a-f]+)?'\)/g;
const raw = plain('assets/js/booking.js');
const widget = raw.replace(IMPORT, 'window.__loadConsult()');
const staff = plain('assets/js/booking-staff.js');
const module = `(() => { ${plain('assets/js/consult-rules.js')}\n${plain('assets/js/booking-consult.js')}\nreturn { createConsult }; })()`;
const flush = async (n = 40) => { for (let i = 0; i < n; i += 1) await new Promise((r) => setImmediate(r)); };
const OTHER = '11111111-1111-4111-8111-111111111111';
const iso = (t) => new Date(t).toISOString();
const ubDate = (t) => iso(t + 8 * HOUR).slice(0, 10);
const label = (t) => iso(t + 8 * HOUR).slice(11, 16);

/**
 * Хуудсыг нээнэ. `e` = серверийн орчин (_consult-env.mjs). Хөтчийн UB Beauty = e.fub-ийн жагсаалт дээрх нийтийн (pk_) API.
 * @param {{ hash?: string, storage?: Record<string,string>, moduleFails?: boolean, mode?: string, unlisted?: boolean, ubDown?: number,
 *   consultFail?: (b: object) => any, siteFail?: () => any, hold?: (b: object) => Promise<void>|null, onReady?: (p: object) => void }} [o]
 *   unlisted = UB Beauty-д онлайн үзлэг нээлттэй биш; ubDown = эхний N удаа /services амжилтгүй; hold = /api/consult-ийн хариуг барих;
 *   siteFail = GET /api/consult («бүх зочинд нээлттэй юу») амжилтгүй / саатах; onReady = хуудасны код ажиллахын өмнө;
 *   far = маягт дэлгэцээс хол (p.near() = гүйлгэж ойртсон)
 */
async function page(t, e, o = {}) {
  const dom = new JSDOM(html, { url: `https://www.skinaid.mn/${o.hash ?? ''}`, runScripts: 'outside-only', pretendToBeVisual: true });
  t.after(() => dom.window.close());
  const w = dom.window;
  const d = w.document;
  for (const [k, v] of Object.entries(o.storage ?? {})) w.sessionStorage.setItem(k, v);
  w.Date.now = () => e.clock.t;
  w.matchMedia = () => ({ matches: !o.desktop });
  if (o.desktop) w.innerWidth = 1280;
  const scrolls = [];                                     // хуудсыг хаана аваачсан: ['ub-done', 'start']
  w.HTMLElement.prototype.scrollIntoView = function scroll(at) { scrolls.push([this.id, at?.block]); };
  w.HTMLFormElement.prototype.reportValidity = w.HTMLFormElement.prototype.checkValidity;
  const intervals = new Map();
  w.setInterval = (fn, ms) => { intervals.set(ms, fn); return ms; };
  w.clearInterval = (id) => intervals.delete(id);
  const waits = [];                                       // setTimeout: гараар ажиллуулна
  let waitId = 0;
  w.setTimeout = (fn, ms) => { waits.push({ id: (waitId += 1), fn, ms }); return waitId; };
  w.clearTimeout = (id) => { const i = waits.findIndex((x) => x.id === id); if (i >= 0) waits.splice(i, 1); };
  const watched = [];
  if (o.far) w.IntersectionObserver = class { constructor(cb) { this.cb = cb; watched.push(this); } observe() {} disconnect() { watched.splice(watched.indexOf(this), 1); } };
  const p = { w, d, e, scrolls, posts: [], consultCalls: [], asked: [], loads: 0, ubPost: null, ubGet: null, consultFail: o.consultFail ?? null, siteFail: o.siteFail ?? null, hold: o.hold ?? null, nextId: 1 };
  let down = o.ubDown ?? 0;
  const reply = (data, status = 200) => ({ ok: status < 400, status, json: async () => data, headers: new Headers() });
  const view = (r) => ({
    id: r.id, status: r.status, start: iso(r.startMs), end: iso(r.endMs), label: label(r.startMs), date: ubDate(r.startMs), service: { id: r.service, name: r.service === CONSULT_SERVICE_ID ? 'Онлайн үзлэг' : 'Арьсны үзлэг' },
    doctor: r.doctor, sms_sent: false, payment: r.pay ? { provider: 'qpay', status: r.pay, amount: 30000, hold_expires_at: iso(r.hold), qr_text: 'x', qr_image: 'QUJD', short_url: o.shortUrl ?? null, deeplinks: o.banks ?? [] } : null,
  });
  w.fetch = async (u, init) => {
    if (/^\/api\/consult(\?|$)/.test(u) && init.method === undefined) {
      p.asked.push(u);
      assert.equal(init.credentials, 'omit');
      if (p.siteFail) { const f = await p.siteFail(); if (f instanceof Error) throw f; if (f) return reply(f.body, f.status); }
      const res = await e.site(new Request(`https://www.skinaid.mn${u}`));
      return reply(await res.json(), res.status);
    }
    if (u === '/api/consult') {
      const body = JSON.parse(init.body);
      p.consultCalls.push(body);
      assert.equal(init.credentials, 'omit');
      if (p.consultFail) { const f = p.consultFail(body); if (f instanceof Error) throw f; if (f) return reply(f.body, f.status); }
      if (p.hold) await p.hold(body);
      const r = await e.post(body);
      return reply(r.json, r.status);
    }
    const url = new URL(u);
    const path = url.pathname.replace('/web', '');
    if (path === '/clinic') return reply({ channel: { horizon_days: 30, new_booking_status: o.mode ?? 'pending_payment', prepay: { ready: true, amount: null } } });
    if (path === '/services') {
      if (down > 0) { down -= 1; return reply({ error: { code: 'INTERNAL' } }, 500); }
      return reply({ services: [{ id: OTHER, name: 'Арьсны үзлэг', duration_min: 30, price: 50000 }, ...(o.unlisted ? [] : [{ id: CONSULT_SERVICE_ID, name: 'Онлайн үзлэг', duration_min: 20, price: 30000 }])] });
    }
    if (path === '/doctors') return reply({ doctor_required: true, doctors: [DOC1, DOC2].map((x) => ({ ...x, staff_role: 'doctor' })) });
    if (path === '/availability') {
      const days = new Map();
      for (const s of p.slots) { const at = ubDate(s); if (!days.has(at)) days.set(at, []); days.get(at).push({ start: iso(s), end: iso(s + 20 * MIN), label: label(s) }); }
      return reply({ days: [...days].map(([date, slots]) => ({ date, slots })) });
    }
    if (path === '/bookings' && init.method === 'POST') {
      const body = JSON.parse(init.body);
      p.posts.push({ body, key: init.headers['Idempotency-Key'] });
      if (p.ubPost) { const f = await p.ubPost(body); if (f) return reply(f.body, f.status); }
      const id = bid(p.nextId);
      p.nextId += 1;
      const mode = o.mode ?? 'pending_payment';
      e.fub.book(id, { startMs: Date.parse(body.start), doctor: [DOC1, DOC2].find((x) => x.id === body.doctor_id), phone: body.customer.phone, service: body.service_id, status: mode, pay: mode === 'pending_payment' ? 'pending' : null });
      e.fub.rows.get(id).hold = e.clock.t + 15 * MIN;
      return reply({ booking: view(e.fub.rows.get(id)) }, 201);
    }
    if (p.ubGet) { const f = await p.ubGet(); if (f instanceof Error) throw f; if (f) return reply(f.body, f.status); }
    const r = e.fub.rows.get(path.split('/')[2]);
    return r ? reply({ booking: view(r) }) : reply({ error: { code: 'NOT_FOUND' } }, 404);
  };
  p.slots = o.slots ?? [T0 + HOUR, T0 + 2 * HOUR, T0 + 3 * HOUR, T0 + 4 * HOUR];
  w.__loadConsult = async () => { p.loads += 1; if (o.moduleFails) throw new TypeError('Failed to fetch dynamically imported module'); return w.eval(module); };
  o.onReady?.(p);
  w.eval(`const API_BASE='https://ub.example.test/web', PUBLISHABLE_KEY='pk_test_widget';\n${staff}\n${widget}`);
  await flush();
  p.$ = (sel) => d.querySelector(sel);
  p.text = (sel) => (p.$(sel)?.textContent ?? '').replace(/\s+/g, ' ').trim();
  p.click = async (sel) => { const b = typeof sel === 'string' ? p.$(sel) : sel; assert.ok(b, `${sel} алга`); b.click(); await flush(); };
  p.type = (sel, v) => { const f = p.$(sel); f.value = v; f.dispatchEvent(new w.Event('input', { bubbles: true })); f.dispatchEvent(new w.Event('change', { bubbles: true })); };
  p.pick = async (id) => { p.type('#ub-service', id); await flush(); };
  p.slotLabels = () => [...d.querySelectorAll('.ub__slot')].map((x) => x.textContent.trim());
  p.choose = async (i = 0) => { [...d.querySelectorAll('input[name="ub-slot"]')][i].click(); await flush(); };
  p.fill = (over = {}) => {
    const v = { ...GUEST, ...over };
    p.type('#ub-last-name', v.lastName); p.type('#ub-name', v.firstName); p.type('#ub-phone', v.phone);
    if (p.$('#ub-email')) p.type('#ub-email', v.email);
  };
  p.submit = () => p.$('#ubForm button[type="submit"]');
  p.send = async () => { p.$('#ubForm').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); await flush(); };
  p.agree = async () => { p.$('#ub-agree').click(); await flush(); };
  /** Хүлээж буй setTimeout-уудаас `ms`-тэйг ажиллуулна */
  p.wait = async (ms) => { const i = waits.findIndex((x) => x.ms === ms); assert.ok(i >= 0, `${ms} мс-ийн хүлээлт алга: ${waits.map((x) => x.ms)}`); const [x] = waits.splice(i, 1); e.clock.t += ms; x.fn(); await flush(); };
  p.waits = () => waits.map((x) => x.ms);
  p.poll = async () => { e.clock.t += 4000; await intervals.get(4000)(); await flush(); };
  p.done = () => p.text('#ub-done');
  p.near = async () => { for (const x of [...watched]) x.cb([{ isIntersecting: true }]); await flush(); };
  p.saved = () => JSON.parse(w.sessionStorage.getItem('skinaid:ub-pay'));
  return p;
}
const link = (e) => `#onlain-uzleg=${e.key}`;
/** Туршилтын холбоосоор орж, төлбөрийн дэлгэц хүртэл */
/** «Нээлттэй» горим, урилга хүргэх бүх зүйл бэлэн */
async function openEnv(o = {}) {
  const e = await consultEnv({ photos: true, ...o, settings: { mode: 'on' } });
  await e.sweep();
  return e;
}
/**
 * Захиалга уншигдсангүй: маягтын доод талын мэдэгдэл утсан дээр харагддаггүй тул самбарт, дэлгэцийн дээр. «Захиалга тань хэвээр» гэж
 * баталж хэлэхгүй (энэ хооронд цуцлагдсан байж болно), дахин төлөхгүйг л сануулна
 */
function lostPanel(p, name) {
  assert.match(p.done(), /^Таны захиалгыг ачаалж чадсангүй\. Төлбөрөө төлсөн бол дахин бүү төлөөрэй\..*«Дахин ачаалах» дарна уу.*7600-0505/, name);
  assert.ok(!/хэвээр байгаа/.test(p.done()), name);
  assert.deepEqual([p.$('#ubForm').classList.contains('is-sent'), p.$('#ub-alert').hidden, p.scrolls.at(-1)], [true, true, ['ub-done', 'start']], name);
  assert.ok(p.$('#ub-done [data-ub-reopen]') && p.$('#ub-done a[href^="tel:"]') && p.$('#ub-done [data-ub-new]'), name);
}
async function booked(t, e, over, o) {
  const p = await page(t, e, { hash: link(e), ...o });
  await p.click('[data-cs-pick]');
  await p.choose();
  p.fill(over);
  await p.agree();
  await p.send();
  return p;
}

test('ердийн зочин, модуль нээлттэй биш үед: нэг л удаа асууж, модуль ачаалагдахгүй; «Онлайн үзлэг» ч гэсэн хуучин хэвээр (и-мэйлгүй, чагтгүй, цаг шүүхгүй)', async (t) => {
  assert.equal(raw.match(IMPORT)?.length, 1, 'модулийг ганц газраас, динамикаар');
  assert.ok(!/from '\.\/(?:booking-consult|consult-rules)/.test(read('assets/js/booking.js')), 'ердийн зочинд татагдахгүй');
  assert.ok(!html.includes('booking-consult') && !html.includes('consult-rules'));
  const e = await consultEnv();
  const p = await page(t, e, { hash: '#contact' });
  await p.pick(CONSULT_SERVICE_ID);
  assert.equal(p.slotLabels().length, 4, '3 цагийн шүүлт зөвхөн шинэ маягтад');
  for (const sel of ['#ub-email', '#ub-agree', '.ub__online']) assert.equal(p.$(sel), null, sel);
  assert.equal(p.$('#ub-last-name').required, false);
  assert.equal(p.submit().disabled, false);
  await p.choose();
  p.type('#ub-name', 'Болд');
  p.type('#ub-phone', '99112233');
  await p.send();
  assert.deepEqual(p.posts[0].body.customer, { name: 'Болд', phone: '99112233' });
  assert.match(p.done(), /Цаг тань хадгалагдаж байна.*Төлөх дүн: ₮30,000/);
  e.fub.pay(bid(1));
  await p.poll();
  assert.match(p.done(), /Төлбөр төлөгдөж, таны цаг .* баталгаажлаа.*Таныг хүлээж байна!.*Хаяг: Тэнгис/);
  assert.deepEqual(p.scrolls, [['ubForm', 'center'], ['ubForm', 'center']], 'хуудасны байрлал хуучин хэвээр');
  assert.deepEqual(p.saved(), { id: bid(1), until: e.clock.t + 15 * MIN, name: 'Болд', phone: '99112233', done: true });
  assert.deepEqual([p.loads, p.consultCalls.length], [0, 0]);
  // Маягт нээгдэхэд CDN-ээс, хуучин журмаар илгээхийн өмнө серверээс шууд
  assert.deepEqual(p.asked.map((u) => u.replace(/\d+$/, 'N')), ['/api/consult', '/api/consult?t=N']);
  const q = await page(t, e, { hash: '#contact' });
  await q.pick(OTHER);
  await q.choose();
  q.fill();
  await q.send();
  assert.deepEqual([q.posts.length, q.asked.length, q.loads], [1, 1, 0], 'бусад үйлчилгээнд дахин асуухгүй');
});

test('«Нээлттэй» горим: туршилтын холбоосгүй зочин бүр шинэ маягтаар; «Туршилт» гэсэн тэмдэггүй; бүртгэл жинхэнэ', async (t) => {
  const e = await openEnv();
  const p = await page(t, e);
  assert.equal(p.loads, 1);
  assert.match(p.text('.ub__online'), /^Онлайн үзлэг/);
  assert.deepEqual([...p.d.querySelectorAll('[data-cs-test]')].map((x) => x.hidden), [true, true]);
  await p.click('[data-cs-pick]');
  assert.ok(p.$('#ub-email') && p.$('#ub-agree'));
  assert.deepEqual(p.slotLabels(), ['13:00', '14:00'], '3 цагийн шүүлт');
  await p.choose();
  p.fill();
  await p.agree();
  await p.send();
  assert.ok(p.$('.ub__qr-img'));
  assert.equal(e.doc(bid(1)).test, false);
  assert.deepEqual([p.asked.length, p.consultCalls.map((c) => c.action)], [1, ['start']], 'тохиргоог дахин асуухгүй');
  e.fub.pay(bid(1));
  await p.poll();
  assert.match(p.done(), /онлайн үзлэг .*баталгаажлаа.*илгээлээ/);
  // Бусад үйлчилгээ хэвээр
  const q = await page(t, e, { onReady: (x) => { x.nextId = 2; } });
  await q.pick(OTHER);
  assert.deepEqual([q.$('#ub-email'), q.$('#ub-agree'), q.slotLabels().length], [null, null, 4]);
  await q.choose();
  q.fill();
  await q.send();
  assert.ok(q.$('.ub__qr-img'));
  assert.equal(e.doc(bid(2)), null);
  // Хуучин туршилтын холбоостой зочин ч ижил; UB Beauty-д үйлчилгээ нь хаалттай бол ердийн зочинд юу ч хэлэхгүй
  const k = await page(t, e, { hash: link(e) });
  assert.ok(k.$('.ub__online'));
  assert.equal(k.$('[data-cs-test]').hidden, true);
  const u = await page(t, e, { unlisted: true });
  assert.deepEqual([u.$('.ub__online'), u.$('#ub-alert').hidden, u.d.querySelectorAll('.ub__alert[role="status"]').length], [null, true, 0]);
});

test('ердийн зочин, нээлттэй эсэх нь мэдэгдэхгүй: ЗӨВХӨН онлайн үзлэг хаалттай; сонгоход дахин оролдож, сэргэвэл өөрөө нээгдэнэ', async (t) => {
  const e = await openEnv();
  const p = await page(t, e, { siteFail: () => new TypeError('offline') });
  assert.deepEqual([p.loads, p.$('.ub__online')], [0, null]);
  await p.pick(OTHER);
  assert.equal(p.slotLabels().length, 4);
  await p.pick(CONSULT_SERVICE_ID);
  assert.match(p.text('#ub-slots'), /Онлайн үзлэгийн захиалга түр ажиллахгүй байна.*7600-0505/);
  assert.deepEqual([p.slotLabels().length, p.asked.length], [0, 2]);
  await p.send();
  assert.equal(p.posts.length, 0);
  p.siteFail = null;
  await p.pick(OTHER);
  await p.pick(CONSULT_SERVICE_ID);
  assert.ok(p.$('#ub-email') && p.$('.ub__online'));
  assert.deepEqual(p.slotLabels(), ['13:00', '14:00']);
  // Удаан: бусад үйлчилгээний маягт огт хүлээхгүй; онлайн үзлэг хариу иртэл хаалттай, ирмэгц (хэдий хожуу ч) өөрөө нээгдэнэ
  let go;
  const q = await page(t, e, { siteFail: () => new Promise((r) => { go = r; }) });
  await q.pick(OTHER);
  assert.equal(q.slotLabels().length, 4);
  await q.pick(CONSULT_SERVICE_ID);
  assert.match(q.text('#ub-slots'), /захиалгыг ачаалж байна/);
  await q.send();
  assert.equal(q.posts.length, 0);
  while (q.waits().includes(10000)) await q.wait(10000);
  assert.match(q.text('#ub-slots'), /Онлайн үзлэгийн захиалга түр ажиллахгүй байна/);
  go();
  await flush();
  assert.ok(q.$('#ub-email') && q.$('.ub__online'));
  assert.deepEqual(q.slotLabels(), ['14:00'], 'хүлээсэн хооронд 13:00 нь 3 цаг хүрэхгүй болсон');
});

test('хожуу бэлэн болсон хайрцаг бөглөж эхэлсэн маягтыг доош түлхэхгүй; онлайн үзлэгийг сонгоход гарна', async (t) => {
  const e = await openEnv();
  const slow = async () => { let go; const p = await page(t, e, { siteFail: () => new Promise((r) => { go = r; }) }); return { p, go: async () => { go(); await flush(); } }; };
  const a = await slow();
  await a.go();
  assert.equal(a.p.$('.ub__body').firstElementChild, a.p.$('.ub__online'), 'хараахан юу ч хийгээгүй: дээр нь гарна');
  const b = await slow();
  await b.p.pick(OTHER);
  await b.go();
  assert.equal(b.p.$('.ub__online'), null);
  await b.p.pick(CONSULT_SERVICE_ID);
  assert.equal(b.p.$('.ub__body').firstElementChild, b.p.$('.ub__online'));
  assert.match(b.p.text('.ub__online'), /103/);
  const c = await slow();
  c.p.$('#ub-service').focus();
  await c.go();
  assert.equal(c.p.$('.ub__online'), null);
});

test('эмнэлэг онлайн үзлэгийг сайтаас зарахгүй байх үед (унтраалттай, Google / шалгагч / зургийн сан ажиллахгүй): хуучин журмаар ч захиалагдахгүй; бусад үйлчилгээ хэвээр', async (t) => {
  const broken = async (name) => {
    const e = name === 'off' ? await consultEnv({ settings: { mode: 'off' } }) : await openEnv(name === 'google' ? { connected: false } : name === 'photos' ? { photos: false } : {});
    if (name === 'checker') e.clock.t += HOUR;
    return e;
  };
  for (const name of ['off', 'google', 'photos', 'checker']) {
    const e = await broken(name);
    const p = await page(t, e, { slots: [e.clock.t + 5 * HOUR] });
    await p.pick(CONSULT_SERVICE_ID);
    assert.match(p.text('#ub-slots'), /Онлайн үзлэгийг одоогоор сайтаас захиалах боломжгүй байна\. Утсаар эсвэл Messenger-ээр холбогдоно уу\. 7600-0505/, name);
    assert.deepEqual([p.slotLabels().length, p.$('#ub-email'), p.$('.ub__online'), p.loads], [0, null, null, 0], name);
    await p.send();
    assert.equal(p.posts.length, 0, name);
    await p.pick(OTHER);
    assert.equal(p.slotLabels().length, 1, name);
  }
});

test('«нээлттэй юу» гэсэн хариу эвдэрсэн, дутуу: «хуучин журмаар» гэж ойлгохгүй — онлайн үзлэг л хаалттай', async (t) => {
  const e = await consultEnv();
  const bodies = [{ ok: true }, { ok: true, open: 'false' }, { ok: true, open: null }, { ok: false, open: false }, { open: false }, null, [], 'x', { ok: true, open: true }, { ok: true, open: true, notices: { refund: 'x' }, rev: 'x' }];
  for (const body of bodies) {
    const p = await page(t, e, { siteFail: () => ({ status: 200, body }) });
    await p.pick(CONSULT_SERVICE_ID);
    assert.match(p.text('#ub-slots'), /түр ажиллахгүй байна/, JSON.stringify(body));
    assert.deepEqual([p.slotLabels().length, p.$('#ub-email'), p.$('.ub__online')], [0, null, null], JSON.stringify(body));
    await p.send();
    assert.equal(p.posts.length, 0);
    await p.pick(OTHER);
    assert.equal(p.slotLabels().length, 4);
  }
});

test('урилга авч чадахгүй эмчийн цаг зарагдахгүй: нэр, цаг нь гарахгүй; сонгож байх хооронд хасагдсан бол QR-гүй, шинэ жагсаалттай буцна', async (t) => {
  const e = await openEnv();
  e.setSeen([DOC1_MAIL]);
  e.clock.t += 31_000;
  const p = await page(t, e);
  await p.pick(CONSULT_SERVICE_ID);
  assert.equal(p.text('#ub-doctors'), `Энэ үйлчилгээг ${DOC1.name} хийнэ.`);
  await p.pick(OTHER);
  assert.match(p.text('#ub-doctors'), new RegExp(DOC2.name), 'бусад үйлчилгээнд хэвээр');
  await p.pick(CONSULT_SERVICE_ID);
  await p.choose();
  p.fill();
  await p.agree();
  await p.send();
  assert.equal(p.posts[0].body.doctor_id, DOC1.id);
  assert.ok(p.$('.ub__qr-img'));
  // Хуудас нээлттэй байх хооронд
  e.setSeen([DOC1_MAIL, 'emch.hoyor@example.org']);
  e.clock.t += 31_000;
  const q = await page(t, e, { onReady: (x) => { x.nextId = 2; } });
  await q.pick(CONSULT_SERVICE_ID);
  await q.click(`input[name="ub-doctor"][value="${DOC2.id}"]`);
  await q.choose();
  q.fill();
  await q.agree();
  e.setSeen([DOC1_MAIL]);
  e.clock.t += 31_000;
  await q.send();
  assert.match(q.done(), /Сонгосон эмч одоогоор онлайн үзлэг авахгүй байна\. ?Төлбөр төлөгдөөгүй\. Өөр эмч, цаг сонгоно уу/);
  assert.deepEqual([Boolean(q.$('.ub__qr-img')), e.doc(bid(2))], [false, null]);
  await q.click('[data-cs-answer="yes"]');
  assert.equal(q.$('#ubForm').classList.contains('is-sent'), false);
  assert.match(q.text('#ub-doctors'), new RegExp(`^${DOC2.name} энэ үйлчилгээг одоогоор хийхгүй байна\\..*Энэ үйлчилгээг ${DOC1.name} хийнэ\\.$`));
  assert.equal(q.$('#ub-email').value, GUEST.email);
  // Нэг ч эмч алга
  e.setSeen([]);
  e.clock.t += 31_000;
  const n = await page(t, e);
  await n.pick(CONSULT_SERVICE_ID);
  assert.match(n.text('#ub-slots'), /одоогоор онлайнаар захиалах боломжгүй байна/);
  assert.equal(n.slotLabels().length, 0);
});

test('хуудас нээлттэй байх хооронд эмнэлэг бүх зочинд нээсэн: хуучин маягтаар (и-мэйлгүй) захиалга үүсэхгүй, шинэ маягт гарна', async (t) => {
  const e = await consultEnv({ photos: true });
  await e.sweep();
  const start = async () => {
    const p = await page(t, e);
    await p.pick(CONSULT_SERVICE_ID);
    await p.choose(3);
    p.fill();
    return p;
  };
  const p = await start();
  assert.equal(p.$('#ub-email'), null);
  const down = await start();
  down.siteFail = () => new TypeError('offline');
  await down.send();
  assert.equal(down.posts.length, 0);
  assert.match(down.text('#ub-alert'), /түр ажиллахгүй байна/);
  // …эсвэл огт хаасан
  const shut = await start();
  e.setSettings({ mode: 'off' });
  e.clock.t += 31_000;
  await shut.send();
  assert.equal(shut.posts.length, 0);
  assert.match(shut.text('#ub-alert'), /сайтаас захиалах боломжгүй байна/);
  e.setSettings({ mode: 'on' });
  e.clock.t += 31_000;
  await p.send();
  assert.equal(p.posts.length, 0);
  assert.match(p.text('#ub-alert'), /Онлайн үзлэгийн маягт шинэчлэгдлээ\. И-мэйл хаягаа нэмж бичээд, цагаа дахин сонгоно уу/);
  assert.ok(p.$('#ub-email') && p.$('#ub-agree') && p.$('.ub__online'));
  await p.choose();
  p.type('#ub-email', GUEST.email);
  await p.agree();
  await p.send();
  assert.ok(p.$('.ub__qr-img'));
  assert.equal(e.doc(bid(1)).email, GUEST.email);
});

test('бүтэн урсгал: холбоос → товч → овог, и-мэйл, чагт → бүртгэл → QR → төлбөр → урилга, Meet холбоос', async (t) => {
  assert.equal(UB_LINKS['exam-2'][0], CONSULT_SERVICE_ID);
  assert.ok(read('assets/js/booking.js').includes(`const CONSULT_SID = '${CONSULT_SERVICE_ID}';`), 'booking.js дахь дугаар consult-rules.js-тэй ижил');
  const e = await consultEnv();
  const p = await page(t, e, { hash: link(e) });
  assert.equal(p.w.location.href, 'https://www.skinaid.mn/#contact', 'түлхүүр хаягийн мөрөөс арилна');
  assert.equal(p.w.sessionStorage.getItem('skinaid:consult-key'), e.key);
  assert.match(p.text('.ub__online'), /Онлайн үзлэг.*Туршилт.*Google Meet.*Төлбөр жинхэнэ/);
  await p.click('[data-cs-pick]');
  assert.equal(p.$('#ub-service').value, CONSULT_SERVICE_ID);
  assert.equal(p.$('[data-cs-pick]').hidden, true);
  assert.match(p.text('.ub__online'), /20 минут.*И-мэйл хаяг шаардлагатай, доод тал нь 3 цагийн өмнө.*Яаралтай тусламж биш.*103/);
  assert.ok(!/асуумж|зураг/i.test(p.text('#ubForm').replace('Арьсны асуудал', '')), 'зургийн сан холбогдоогүй: асуумжийн тухай юу ч гарахгүй');
  assert.deepEqual(p.slotLabels(), ['13:00', '14:00'], '3 цагаас ойрын цагийг санал болгохгүй');
  // Овог заавал, товч чагтлах хүртэл идэвхгүй
  assert.equal(p.$('#ub-last-name').required, true);
  assert.equal(p.$('label[for="ub-last-name"] .ub__opt').hidden, true);
  assert.match(p.text('.ub__terms'), /Төлсөн төлбөрийг буцаан олгохгүй\. Эмнэлгийн шалтгаанаар.*1-ээс доошгүй өдрийн өмнө 7600-0505/);
  assert.equal(p.submit().disabled, true);
  assert.equal(p.submit().getAttribute('aria-describedby'), 'ub-agree-why');
  await p.choose();
  p.fill();
  await p.send();
  assert.equal(p.posts.length, 0, 'чагтлаагүй бол илгээхгүй');
  await p.agree();
  assert.equal(p.submit().disabled, false);
  assert.equal(p.$('#ub-agree-why').hidden, true);
  await p.send();
  assert.deepEqual(p.posts[0].body.customer, { name: 'Бат Болд', phone: '99112233', email: 'bold@example.com' });
  const start = p.consultCalls.find((c) => c.action === 'start');
  assert.deepEqual([start.id, start.lastName, start.firstName, start.email, start.agree, start.rev], [bid(1), 'Бат', 'Болд', 'bold@example.com', true, e.rev]);
  // QR-ийн дэлгэц: нөхцөл дахин, урилга очих хаяг бүтнээрээ
  assert.match(p.done(), /Төлөх дүн: ₮30,000.*Төлсөн төлбөрийг буцаан олгохгүй.*7600-0505.*урилга bold@example\.com хаягаар очно/);
  assert.ok(p.$('.ub__qr-img'));
  assert.deepEqual(p.scrolls.at(-1), ['ub-done', 'start'], 'утсан дээр нөхцөл, дүн, тоолуур дээшээ нуугдахгүй');
  assert.equal(p.saved().consult.email, 'bold@example.com');
  assert.equal(e.g.changes.length, 0);
  e.fub.pay(bid(1));
  await p.poll();
  assert.match(p.done(), /Төлбөр төлөгдөж, таны онлайн үзлэг 1-р сарын 10 \(Ням\) 13:00-д баталгаажлаа\./);
  assert.match(p.done(), /Урилгыг bold@example\.com хаяг руу илгээлээ\. sales\.skinaid@gmail\.com хаягаас ирнэ\. Олдохгүй бол Spam/);
  assert.deepEqual(e.g.mails.map((m) => m.to), [GUEST.email, DOC1_MAIL], 'хүн бүрд ганц захидал');
  assert.ok(!/Хаяг: Тэнгис|Таныг хүлээж байна/.test(p.done()), 'эмнэлгийн байрны хаяг онлайн үзлэгт хэрэггүй');
  const a = p.$('#ub-done a[target="_blank"]');
  assert.match(a.href, /^https:\/\/meet\.google\.com\//);
  assert.equal(a.rel, 'noopener');
  assert.equal(a.textContent, 'Google Meet-ээр нэгдэх', 'урилгын товчтой ижил нэр');
  assert.match(p.done(), /5 минутын өмнө энэ товчоор эсвэл урилгаараа орно уу\. Урилга очсон Google хаягаараа нэвтэрсэн байгаарай\./);
  assert.ok(!/асуумж/i.test(p.done()));
  assert.deepEqual(e.g.changes.map((x) => x.to), [[GUEST.email, DOC1_MAIL]]);
  assert.deepEqual(p.waits(), [], 'урилга, холбоос бэлэн — дахин асуухгүй');
  // Хуудас дахин ачаалсан ч (энэ таб) байдал, холбоос харагдана; туршилтын түлхүүргүй болсон ч
  const again = await page(t, e, { storage: { 'skinaid:ub-pay': JSON.stringify(p.saved()) } });
  assert.match(again.done(), /онлайн үзлэг 1-р сарын 10 \(Ням\) 13:00-д баталгаажлаа.*илгээлээ/);
  assert.equal(again.loads, 1);
  assert.deepEqual(again.consultCalls.map((c) => c.action), ['status']);
  assert.equal(e.g.changes.length, 1);
  await again.click('[data-ub-new]');
  assert.equal(again.w.sessionStorage.length, 0);
  assert.equal(again.$('#ubForm').classList.contains('is-sent'), false);
});

test('бусад үйлчилгээ рүү шилжихэд нэмэлт талбар алга болж, хуучин журмаар захиална (овог заавал биш, и-мэйл дамжуулахгүй, бүртгэхгүй)', async (t) => {
  const e = await consultEnv();
  const p = await page(t, e, { hash: link(e) });
  await p.click('[data-cs-pick]');
  p.fill({ lastName: '123' });
  await p.agree();
  await p.choose();
  await p.send();
  assert.equal(p.posts.length, 0, 'буруу овог');
  assert.match(p.$('#ub-last-name').validationMessage, /Овгоо бүтнээр/);
  await p.pick(OTHER);
  for (const sel of ['#ub-email', '#ub-agree']) assert.equal(p.$(sel), null, sel);
  assert.deepEqual([p.$('#ub-last-name').required, p.$('#ub-last-name').validationMessage, p.$('label[for="ub-last-name"] .ub__opt').hidden], [false, '', false]);
  assert.equal(p.submit().getAttribute('aria-describedby'), null);
  assert.equal(p.$('[data-cs-pick]').hidden, false);
  assert.equal(p.slotLabels().length, 4);
  p.type('#ub-last-name', '');
  await p.choose();
  assert.equal(p.submit().disabled, false);
  await p.send();
  assert.deepEqual(p.posts[0].body.customer, { name: 'Болд', phone: '99112233' });
  assert.match(p.done(), /Цаг тань хадгалагдаж байна/);
  assert.ok(!/Google Meet|буцаан олгохгүй/.test(p.done()));
  assert.equal(p.saved().consult, undefined);
  assert.deepEqual(p.consultCalls.map((c) => c.action), ['config']);
  e.fub.pay(bid(1));
  await p.poll();
  assert.match(p.done(), /Хаяг: Тэнгис/);
  // Буцаад сонгоход бичсэн и-мэйл хэвээр, чагт захиалга бүрд шинээр
  await p.click('[data-ub-new]');
  await p.pick(CONSULT_SERVICE_ID);
  assert.deepEqual([p.$('#ub-email').value, p.$('#ub-agree').checked, p.submit().disabled], ['bold@example.com', false, true]);
});

test('и-мэйлийн алдаа: буруу хэлбэр илгээгдэхгүй; «gmail.con»-ыг нэг удаа лавлана — засах / хэвээр үлдээх хоёулаа болно', async (t) => {
  const e = await consultEnv();
  const p = await page(t, e, { hash: link(e) });
  await p.click('[data-cs-pick]');
  await p.choose();
  await p.agree();
  for (const email of ['', 'болд@gmail.com', 'bold@gmail', 'bold gmail.com']) { p.fill({ email }); await p.send(); assert.equal(p.posts.length, 0, email); assert.notEqual(p.$('#ub-email').validationMessage, ''); }
  p.fill({ email: 'bold@gmail.con' });
  assert.equal(p.$('[data-cs-tip]').hidden, true, 'талбараас гарах даралтыг тасалдуулахгүй');
  await p.wait(300);
  assert.match(p.text('[data-cs-tip]'), /Та bold@gmail\.com гэж бичих гэсэн үү\?/);
  await p.send();
  assert.equal(p.posts.length, 0, 'хариулах хүртэл илгээхгүй');
  assert.equal(p.d.activeElement, p.$('[data-cs-take]'));
  assert.deepEqual(p.scrolls.at(-1), ['', 'center'], 'сануулга дэлгэцийн голд');
  await p.click('[data-cs-take]');
  assert.equal(p.$('#ub-email').value, 'bold@gmail.com');
  assert.equal(p.$('[data-cs-tip]').hidden, true);
  p.fill({ email: 'bold@gmial.com' });
  await p.click('[data-cs-keep]');
  await p.send();
  assert.equal(p.posts[0].body.customer.email, 'bold@gmial.com');
  assert.equal(e.doc(bid(1)).email, 'bold@gmial.com');
  // UB Beauty и-мэйлийг татгалзвал талбар дээр нь хэлнэ
  const q = await page(t, e, { hash: link(e) });
  q.ubPost = () => ({ status: 400, body: { error: { code: 'VALIDATION', field: 'customer.email' } } });
  await q.click('[data-cs-pick]');
  await q.choose();
  await q.agree();
  q.fill();
  await q.send();
  assert.match(q.$('#ub-email').validationMessage, /хүлээн авсангүй/);
  assert.equal(q.$('#ubForm').classList.contains('is-sent'), false);
});

test('бүртгэгдээгүй бол QR ХАРАГДАХГҮЙ: түр алдаанд автоматаар, дараа нь товчоор давтана; «Болих»; хугацаа дууссан; хаагдсан', async (t) => {
  const e = await consultEnv();
  const p = await page(t, e, { hash: link(e) });
  let down = 0;
  p.consultFail = (b) => { if (b.action !== 'start') return null; down += 1; return down % 2 ? new TypeError('offline') : { status: 503, body: { ok: false, error: 'busy' } }; };
  await p.click('[data-cs-pick]');
  await p.choose();
  p.fill();
  await p.agree();
  await p.send();
  assert.equal(p.submit().textContent, 'Илгээж байна…');
  await p.wait(1500);
  await p.wait(4000);
  assert.equal(down, 3);
  assert.match(p.done(), /Захиалгыг бүртгэж чадсангүй\. ?Төлбөр төлөгдөөгүй, цаг тань түр хадгалагдаж байна.*Дахин оролдох.*7600-0505.*Болих/);
  assert.ok(!p.$('.ub__qr-img') && !/₮/.test(p.done()));
  assert.deepEqual(p.saved().consult.person, { lastName: GUEST.lastName, firstName: GUEST.firstName, email: GUEST.email }, 'дахин ачаалбал үргэлжлүүлнэ');
  p.consultFail = null;
  await p.click('[data-cs-answer="yes"]');
  assert.ok(p.$('.ub__qr-img'), 'бүртгэгдмэгц QR');
  assert.equal(p.posts.length, 1, 'захиалга дахин үүсэхгүй');
  // Болих: маягт руу буцна, чагт арилна
  const q = await page(t, e, { hash: link(e) });
  q.consultFail = (b) => (b.action === 'start' ? { status: 403, body: { ok: false, error: 'closed' } } : null);
  await q.click('[data-cs-pick]');
  await q.choose();
  q.fill();
  await q.agree();
  await q.send();
  assert.match(q.done(), /Онлайн үзлэгийг бүртгэж чадсангүй\. ?Төлбөр төлөгдөөгүй\. Утсаар/);
  assert.equal(q.$('[data-cs-answer="yes"]'), null);
  await q.click('[data-cs-answer="no"]');
  assert.equal(q.$('#ubForm').classList.contains('is-sent'), false);
  // Эмнэлэг горимоо унтраасан: дахин захиалга үүсгүүлж цаг эзлүүлэхгүй — энэ үйлчилгээг хаана, бусад нь хэвээр
  assert.match(q.text('#ub-slots'), /Онлайн үзлэгийг одоогоор сайтаас захиалах боломжгүй байна/);
  assert.deepEqual([q.slotLabels().length, q.$('#ub-email'), q.$('#ub-agree'), q.submit().disabled], [0, null, null, false]);
  await q.send();
  assert.equal(q.posts.length, 1);
  await q.pick(OTHER);
  assert.equal(q.slotLabels().length > 0, true);
  // Дөнгөж үүссэн захиалга серверийн уншилтад хараахан харагдаагүй: өөрөө дахин оролдоно
  const m = await page(t, e, { hash: link(e), onReady: (x) => { x.nextId = 7; } });
  let miss = 0;
  m.consultFail = (b) => (b.action === 'start' && (miss += 1) <= 2 ? { status: 404, body: { ok: false, error: 'not_found' } } : null);
  await m.click('[data-cs-pick]');
  await m.choose();
  m.fill();
  await m.agree();
  await m.send();
  await m.wait(1500);
  await m.wait(4000);
  assert.deepEqual([miss, Boolean(m.$('.ub__qr-img'))], [3, true]);
  // Сүлжээний алдааны дараа «Болих»: маягт хэвээр, чагт арилна
  const n = await page(t, e, { hash: link(e), onReady: (x) => { x.nextId = 8; } });
  n.consultFail = (b) => (b.action === 'start' ? new TypeError('offline') : null);
  await n.click('[data-cs-pick]');
  await n.choose();
  n.fill();
  await n.agree();
  await n.send();
  await n.wait(1500);
  await n.wait(4000);
  await n.click('[data-cs-answer="no"]');
  assert.deepEqual([n.$('#ubForm').classList.contains('is-sent'), n.$('#ub-agree').checked, n.submit().disabled, n.$('#ub-email').value], [false, false, true, GUEST.email]);
  // Бүртгэж чадахгүй байх хооронд 15 минут өнгөрсөн
  const g = await page(t, e, { hash: link(e) });
  g.consultFail = (b) => (b.action === 'start' ? { status: 409, body: { ok: false, error: 'gone' } } : null);
  await g.click('[data-cs-pick]');
  await g.choose();
  g.fill();
  await g.agree();
  await g.send();
  assert.match(g.done(), /хугацаа дууслаа — цаг чөлөөлөгдлөө/);
  assert.equal(g.saved(), null);
  assert.deepEqual([g.$('#ubForm').classList.contains('is-sent'), g.$('#ub-done').ownerDocument.activeElement.id], [true, 'ub-done'], 'илгээх товч алга болоход фокус мэдэгдэл рүү очно');
});

test('бүртгэж амжаагүй байхад хуудсаа дахин ачаалсан: цаг нь өөрөөс нь хаагдахгүй, бүртгүүлээд QR руу үргэлжилнэ', async (t) => {
  const e = await consultEnv();
  const stuck = async (id = 1) => {
    const p = await page(t, e, { hash: link(e), consultFail: (b) => (b.action === 'start' ? new TypeError('offline') : null), onReady: (x) => { x.nextId = id; } });
    await p.click('[data-cs-pick]');
    await p.choose();
    p.fill();
    await p.agree();
    await p.send();
    assert.equal(e.doc(bid(id)), null);
    return { 'skinaid:ub-pay': JSON.stringify(p.saved()), 'skinaid:consult-key': e.key };
  };
  const storage = await stuck();
  const q = await page(t, e, { storage });
  assert.match(q.done(), /Төлөх дүн: ₮30,000.*буцаан олгохгүй.*урилга bold@example\.com хаягаар очно/);
  assert.deepEqual([q.posts.length, e.doc(bid(1)).lastName, e.doc(bid(1)).firstName, e.doc(bid(1)).email], [0, GUEST.lastName, GUEST.firstName, GUEST.email]);
  assert.equal(typeof q.saved().consult.token, 'string');
  e.fub.pay(bid(1));
  await q.poll();
  assert.match(q.done(), /баталгаажлаа.*илгээлээ/);
  // Сүлжээ хэвээр муу: хадгалсан нь үлдэнэ, самбар дээр «Дахин оролдох»
  const again = await stuck(2);
  const r = await page(t, e, { storage: again, consultFail: (b) => (b.action === 'start' ? new TypeError('offline') : null) });
  assert.match(r.done(), /үргэлжлүүлж байна/);
  await r.wait(1500);
  await r.wait(4000);
  assert.match(r.done(), /Захиалгыг бүртгэж чадсангүй.*Дахин оролдох/);
  assert.ok(!r.$('.ub__qr-img'));
  r.consultFail = null;
  await r.click('[data-cs-answer="yes"]');
  assert.ok(r.$('.ub__qr-img'));
  // UB Beauty, тохиргоо уншигдсангүй: мартахгүй
  const third = await stuck(3);
  for (const o of [{ onReady: (x) => { x.ubGet = () => new TypeError('offline'); } }, { consultFail: () => new TypeError('offline') }, { moduleFails: true }]) {
    const x = await page(t, e, { storage: third, ...o });
    lostPanel(x);
    assert.deepEqual([JSON.stringify(x.saved()), Boolean(x.$('.ub__qr-img'))], [third['skinaid:ub-pay'], false]);
  }
  // Нөхцөл энэ хооронд өөрчлөгдсөн: уншсан хувилбар нь хүчинтэй хэвээр (24 ц) биш бол шинийг зөвшөөрүүлнэ
  e.setSettings({ notices: { refund: 'Шинэ нөхцөл: төлбөрийг буцаан олгохгүй.', reschedule: 'Цагаа шилжүүлэх бол 2 өдрийн өмнө 7600-0505 руу залгана уу.' } });
  e.clock.t += 31_000;
  const x = await page(t, e, { storage: third, consultFail: null });
  assert.match(x.done(), /Нөхцөл шинэчлэгдсэн байна.*Шинэ нөхцөл/);
  assert.equal(e.doc(bid(3)), null);
  await x.click('[data-cs-answer="yes"]');
  assert.match(e.doc(bid(3)).consent.refund, /^Шинэ нөхцөл/);
  // Хугацаа дууссан, цуцлагдсан, горим унтраасан: хэлээд шинэ маягт руу, хадгалсан нь цэвэрлэгдэнэ
  const fourth = await stuck(4);
  e.fub.set(bid(4), { status: 'cancelled', pay: 'expired' });
  const gone = await page(t, e, { storage: fourth });
  assert.match(gone.done(), /хугацаа дууслаа/);
  assert.deepEqual([gone.saved(), e.doc(bid(4))], [null, null]);
  await gone.click('[data-ub-new]');
  assert.equal(gone.$('#ubForm').classList.contains('is-sent'), false);
  // Цаг нь чөлөөлөгдөөд удсан: хуучин захиалгын тухай ярихгүй, ердийн захиалгынх шиг шууд маягт
  const at = e.clock.t;
  e.clock.t += 2 * HOUR;
  const late = await page(t, e, { storage: fourth });
  assert.deepEqual([late.$('#ubForm').classList.contains('is-sent'), late.saved(), late.consultCalls.filter((b) => b.action === 'start').length], [false, null, 0]);
  e.clock.t = at;
  const fifth = await stuck(5);
  e.setSettings({ mode: 'off' });
  e.clock.t += 31_000;
  const off = await page(t, e, { storage: fifth });
  assert.deepEqual([off.$('#ubForm').classList.contains('is-sent'), off.saved(), e.doc(bid(5)), Boolean(off.$('.ub__qr-img'))], [true, null, null, false]);
  assert.match(off.text('#ubForm'), /туршилтын холбоос идэвхгүй/);
  assert.match(off.done(), /^Онлайн үзлэгийг одоогоор сайтаас захиалах боломжгүй байна.*Сонгосон цаг тань бүртгэгдээгүй, төлбөр төлөгдөөгүй.*7600-0505/);
  assert.equal(off.$('#ub-done [data-ub-reopen]'), null, 'дахин ачаалаад нэмэргүй');
  await off.click('[data-ub-new]');
  assert.equal(off.$('#ubForm').classList.contains('is-sent'), false);
  // Хугацаа нь дуусаад удсан: хуучин захиалгын тухай ярихгүй, маягт шууд
  e.clock.t += 2 * HOUR;
  const old = await page(t, e, { storage: fifth });
  assert.deepEqual([old.$('#ubForm').classList.contains('is-sent'), old.done(), old.saved()], [false, '', null]);
});

test('…«Нээлттэй» горимд ч адил (холбоосын түлхүүргүй)', async (t) => {
  const e = await openEnv();
  const all = await page(t, e, { consultFail: () => new TypeError('offline') });
  await all.click('[data-cs-pick]');
  await all.choose();
  all.fill();
  await all.agree();
  await all.send();
  const storage = { 'skinaid:ub-pay': JSON.stringify(all.saved()) };
  const lost = await page(t, e, { storage, siteFail: () => new TypeError('offline') });
  lostPanel(lost);
  const back = await page(t, e, { storage });
  assert.ok(back.$('.ub__qr-img'));
  assert.equal(e.doc(bid(1)).test, false);
  // Бүртгэж амжаагүй байхад эмнэлэг «Туршилт» руу буцаасан: хоосон маягт биш, юу болсныг хэлнэ
  const p = await page(t, e, { consultFail: () => new TypeError('offline'), onReady: (x) => { x.nextId = 2; } });
  await p.click('[data-cs-pick]');
  await p.choose();
  p.fill();
  await p.agree();
  await p.send();
  e.setSettings({ mode: 'test' });
  e.clock.t += 2 * MIN;
  const test = await page(t, e, { storage: { 'skinaid:ub-pay': JSON.stringify(p.saved()) } });
  assert.match(test.done(), /^Сонгосон цаг тань бүртгэгдсэнгүй\. Төлбөр төлөгдөөгүй\. Цагаа дахин сонгох эсвэл 7600-0505/);
  assert.deepEqual([test.saved(), e.doc(bid(2)), test.$('#ub-done [data-ub-reopen]')], [null, null, null]);
  await test.click('[data-ub-new]');
  assert.equal(test.$('#ubForm').classList.contains('is-sent'), false);
});

test('хугацаа дуусахын өмнөхөн, эсвэл хожуу төлөөд хуудсаа дахин нээсэн: захиалгаа уншиж байж мартана', async (t) => {
  const e = await consultEnv();
  /** Төлбөрийн дэлгэц дээр орхисон захиалга; `ms`-ийн дараа `state` болсон байхад хуудсаа дахин нээнэ */
  const later = async (n, service, ms, state) => {
    const p = await page(t, e, { hash: service === CONSULT_SERVICE_ID ? link(e) : '', onReady: (x) => { x.nextId = n; }, slots: [e.clock.t + 30 * HOUR] });
    await p.pick(service);
    await p.choose();
    p.fill();
    if (service === CONSULT_SERVICE_ID) await p.agree();
    await p.send();
    assert.ok(p.$('.ub__qr-img'));
    const storage = { 'skinaid:ub-pay': JSON.stringify(p.saved()) };
    e.fub.set(bid(n), state);
    e.clock.t += ms;
    return page(t, e, { storage, far: true, slots: [e.clock.t + 30 * HOUR] });
  };
  const PAID = { status: 'confirmed', pay: 'paid' };
  const LAPSED = { status: 'cancelled', pay: 'expired' };
  const REFUND = { status: 'cancelled', pay: 'refund_required' };
  const HAND = { status: 'confirmed', pay: 'expired' };
  let n = 0;
  for (const service of [CONSULT_SERVICE_ID, OTHER]) {
    const paid = await later(n += 1, service, 25 * MIN, PAID);
    assert.match(paid.done(), service === OTHER ? /Төлбөр төлөгдөж, таны цаг .*баталгаажлаа/ : /Төлбөр төлөгдөж, таны онлайн үзлэг .*баталгаажлаа.*илгээлээ/);
    // Эмнэлэг цагийг нь өөрөө баталгаажуулсан, QPay-ийн нэхэмжлэл л дууссан: хүчинтэй цагийг «чөлөөлөгдлөө» гэхгүй, төлсөн ч гэхгүй
    const hand = await later(n += 1, service, 25 * MIN, HAND);
    assert.match(hand.done(), service === OTHER ? /^Таны цаг .*-д баталгаажлаа\./ : /^Таны онлайн үзлэг .*-д баталгаажлаа\./);
    const refund = await later(n += 1, service, 20 * HOUR, REFUND);
    assert.match(refund.done(), /төлбөр орсон байна\. Буцаан олголтын талаар 7600-0505/);
    const lapsed = await later(n += 1, service, 20 * MIN, LAPSED);
    assert.match(lapsed.done(), /хугацаа дууслаа.*Төлсөн бол дахин бүү төлөөрэй, 7600-0505 дугаарт залгана уу\. Төлөөгүй бол цагаа дахин сонгоно уу/);
    assert.deepEqual([lapsed.scrolls, lapsed.saved()], [[], null], 'хуудсыг өөрөө гүйлгэхгүй, нэг л удаа');
    await lapsed.click('[data-ub-new]');
    assert.equal(lapsed.$('#ubForm').classList.contains('is-sent'), false);
    const old = await later(n += 1, service, 3 * HOUR, LAPSED);
    assert.deepEqual([old.$('#ubForm').classList.contains('is-sent'), old.saved()], [false, null]);
    const dead = await later(n += 1, service, 26 * HOUR, PAID);
    assert.deepEqual([dead.asked.length, dead.done()], [0, ''], 'хоногоос хойш');
  }
});

test('«Болих» дараа ижил үйлчилгээг дахин захиалсан: төлөөгүй цагийг «хэвээр» гэж хэлэхгүй — төлбөр рүү нь буцаана', async (t) => {
  const e = await consultEnv();
  const dup = (status) => ({ status: 409, body: { error: { code: 'DUPLICATE_BOOKING', message: 'Та цаг захиалсан байна.', duplicate: { date: ubDate(T0 + 3 * HOUR), label: '13:00', weekday: 'Ня', status, service: { id: 'x', name: 'x' } } } } });
  for (const [n, service] of [[1, OTHER], [2, CONSULT_SERVICE_ID]]) {
    const p = await page(t, e, { hash: link(e), slots: [T0 + 3 * HOUR, T0 + 4 * HOUR], onReady: (x) => { x.nextId = n; } });
    const send = async () => {
      if (p.$('#ub-agree')) await p.agree();
      await p.send();
    };
    await p.pick(service);
    await p.choose();
    p.fill();
    await send();
    assert.ok(p.$('.ub__qr-img'));
    const qr = p.done().replace(/\d+:\d+ /, '');
    await p.click('[data-ub-new]');
    assert.equal(p.saved(), null);
    p.ubPost = () => dup('pending_payment');
    await p.choose(1);
    await send();
    assert.match(p.text('#ub-alert'), /Танд энэ үйлчилгээний төлбөр нь төлөгдөөгүй цаг бий\. Та цаг захиалсан байна\..*Өмнөх цагаа төлөх.*Тийм, дахин захиалах/);
    await p.click('[data-ub-dup-keep]');
    assert.equal(p.done().replace(/\d+:\d+ /, ''), qr, 'ижил захиалгын QR');
    assert.equal(p.saved().id, bid(n));
    if (service === CONSULT_SERVICE_ID) assert.match(p.done(), /урилга bold@example\.com хаягаар очно/);
    // Хугацаа нь энэ хооронд дууссан
    await p.click('[data-ub-new]');
    await p.choose(1);
    await send();
    e.fub.set(bid(n), { status: 'cancelled', pay: 'expired' });
    await p.click('[data-ub-dup-keep]');
    assert.match(p.done(), /хугацаа дууслаа/);
    assert.deepEqual(p.scrolls.at(-1), ['ub-done', 'start']);
  }
  // Өөр төхөөрөмж дээр эхлүүлсэн төлөөгүй цаг, төлсөн цаг
  const other = async (status) => {
    const p = await page(t, e);
    await p.pick(OTHER);
    await p.choose();
    p.fill();
    p.ubPost = () => dup(status);
    await p.send();
    assert.match(p.text('[data-ub-dup-keep]'), /Өмнөх цагаа хадгалах/);
    await p.click('[data-ub-dup-keep]');
    return p.text('#ub-alert');
  };
  assert.match(await other('pending_payment'), /төлбөр хараахан төлөгдөөгүй байна: төлөгдөхгүй бол тэр цаг 15 минутын дотор чөлөөлөгдөнө.*7600-0505/);
  assert.match(await other('confirmed'), /^Өмнөх цаг тань хэвээр байна\. Цагаа өөрчлөх бол утсаар/);
});

test('хариу нь алдагдсан захиалгыг хожуу дахин илгээсэн: аль хэдийн цуцлагдсан бол «баталгаажлаа» гэхгүй', async (t) => {
  const e = await consultEnv();
  for (const service of [OTHER, CONSULT_SERVICE_ID]) {
    const p = await page(t, e, { hash: link(e) });
    await p.pick(service);
    await p.choose();
    p.fill();
    if (p.$('#ub-agree')) await p.agree();
    p.ubPost = () => ({ status: 200, body: { booking: { id: bid(9), status: 'cancelled', start: iso(T0 + 3 * HOUR), end: iso(T0 + 4 * HOUR), date: ubDate(T0 + 3 * HOUR), label: '13:00', payment: { status: 'expired', amount: 1 } } } });
    await p.send();
    assert.match(p.done(), /хугацаа дууслаа — цаг чөлөөлөгдлөө/);
    assert.ok(!/баталгаажлаа/.test(p.done()));
    assert.deepEqual([p.saved(), p.consultCalls.filter((c) => c.action === 'start').length], [null, 0]);
  }
});

test('утсан дээр төлбөрийн самбар дэлгэцэд багтахгүй бол дээрээсээ нээгдэнэ (дүн, тоолуур нуугдахгүй)', async (t) => {
  const e = await consultEnv();
  for (const [height, want] of [[900, ['ub-done', 'start']], [300, ['ubForm', 'center']]]) {
    const p = await page(t, e);
    Object.defineProperty(p.$('#ub-done'), 'offsetHeight', { value: height });
    p.w.innerHeight = 700;
    await p.pick(OTHER);
    await p.choose();
    p.fill();
    await p.send();
    assert.deepEqual(p.scrolls.at(-1), want);
  }
});

test('ердийн захиалга: төлбөр хүлээж байхад дахин ачаалахад сүлжээ тасарсан ч QR мартагдахгүй', async (t) => {
  const e = await consultEnv();
  const p = await page(t, e);
  await p.pick(OTHER);
  await p.choose();
  p.fill();
  await p.send();
  assert.ok(p.$('.ub__qr-img'));
  const storage = { 'skinaid:ub-pay': JSON.stringify(p.saved()) };
  const q = await page(t, e, { storage, onReady: (x) => { x.ubGet = () => new TypeError('offline'); } });
  lostPanel(q);
  assert.equal(JSON.stringify(q.saved()), storage['skinaid:ub-pay']);
  q.ubGet = null;
  const r = await page(t, e, { storage });
  assert.ok(r.$('.ub__qr-img'));
  assert.deepEqual([r.loads, r.consultCalls.length, r.posts.length], [0, 0, 0]);
  // Устсан захиалга: шинэ маягт
  e.fub.rows.delete(bid(1));
  const s = await page(t, e, { storage });
  assert.deepEqual([s.$('#ubForm').classList.contains('is-sent'), s.saved(), s.$('#ub-alert').hidden], [false, null, true]);
});

test('төлж байхад дахин ачаалсан, хуудас маягтаас ХОЛ сэргэсэн (iPhone): гүйлгэхийг хүлээлгүй төлбөрийн самбар гарна; төлсний дараа хуудсыг өөрөө гүйлгэхгүй', async (t) => {
  const e = await consultEnv();
  const idle = await page(t, e, { far: true });
  assert.deepEqual([idle.asked.length, idle.$('#ub-service').options.length], [0, 1], 'захиалгагүй зочинд маягт ойртохоос өмнө юу ч ачаалахгүй');
  const keep = (p) => ({ 'skinaid:ub-pay': p.w.sessionStorage.getItem('skinaid:ub-pay') });
  // Ердийн үйлчилгээ
  const p = await page(t, e, { hash: '#contact' });
  await p.pick(OTHER);
  await p.choose();
  p.fill();
  await p.send();
  const q = await page(t, e, { far: true, storage: keep(p) });
  assert.match(q.done(), /Цаг тань хадгалагдаж байна.*Төлөх дүн: ₮30,000/);
  assert.equal(q.scrolls.length, 1);
  // Онлайн үзлэг: бүртгэж амжаагүй → үргэлжилнэ
  let stop = null;
  const a = await booked(t, e, {}, { hold: (b) => (b.action === 'start' ? new Promise((r) => { stop = r; }) : null) });
  a.nextId = 2;
  assert.ok(stop);
  assert.ok(a.saved().consult.person);
  const b = await page(t, e, { far: true, hash: link(e), storage: { ...keep(a) } });
  assert.match(b.done(), /Төлөх дүн: ₮30,000/);
  // Төлөгдсөн: нүүр хуудсыг нээх бүрд самбар руу үсрэхгүй, маягт ойртоход л гарна
  e.fub.pay(b.saved().id);
  await b.poll();
  assert.equal(b.saved().done, true);
  const c = await page(t, e, { far: true, storage: { ...keep(b) } });
  assert.deepEqual([c.scrolls, c.asked.length, c.done()], [[], 0, '']);
  await c.near();
  assert.match(c.done(), /баталгаажлаа/);
  // Төлбөрийн хугацаа хоногийн өмнө дууссан: ачаалахгүй
  const old = await page(t, e, { far: true, storage: { 'skinaid:ub-pay': JSON.stringify({ id: bid(1), until: e.clock.t - DAY - MIN }) } });
  assert.deepEqual([old.scrolls, old.asked.length], [[], 0]);
});

test('маягт бөглөж байх хооронд нөхцөл өөрчлөгдсөн: ШИНЭ бичвэрийг уншуулж зөвшөөрүүлсний дараа л бүртгэнэ', async (t) => {
  const e = await consultEnv();
  const p = await page(t, e, { hash: link(e) });
  await p.click('[data-cs-pick]');
  await p.choose();
  p.fill();
  await p.agree();
  const fresh = 'Шинэ нөхцөл: төлбөрийг зөвхөн эмнэлгийн шалтгаанаар буцаана.';
  e.setSettings({ notices: { refund: fresh, reschedule: 'Цагаа шилжүүлэх бол 2 өдрийн өмнө 7600-0505 руу залгана уу.' } });
  e.clock.t += 31_000;
  await p.send();
  assert.match(p.done(), /Нөхцөл шинэчлэгдсэн байна.*Шинэ нөхцөл: төлбөрийг зөвхөн.*2 өдрийн өмнө/);
  assert.equal(e.doc(bid(1)), null);
  await p.click('[data-cs-answer="yes"]');
  assert.ok(p.$('.ub__qr-img'));
  assert.equal(e.doc(bid(1)).consent.refund, fresh);
  assert.match(p.done(), /Шинэ нөхцөл/);
  // Админаас хадгалсан өөрчлөлт: маягтаа бөглөж байсан зочин УНШСАН бичвэрээрээ үргэлжилнэ; хоногоос удаан нээлттэй таб шинийг уншина
  const f = await consultEnv();
  const save = async (refund) => {
    const g = (await f.admin.handle({ action: 'settings-get' }, { email: 'hello@skinaid.mn' }, f.now())).body;
    const r = await f.admin.handle({ action: 'settings-save', stamp: g.stamp, settings: { ...g.settings, notices: { ...g.settings.notices, refund }, doctors: g.doctors } }, { email: 'hello@skinaid.mn' }, f.now());
    assert.equal(r.status, 200);
  };
  const open = async () => { const x = await page(t, f, { hash: link(f), slots: [f.now() + 2 * DAY] }); await x.click('[data-cs-pick]'); await x.choose(); x.fill(); await x.agree(); return x; };
  const q = await open();
  await save(fresh);
  await q.send();
  assert.match(q.done(), /Төлөх дүн.*Төлсөн төлбөрийг буцаан олгохгүй/);
  assert.match(f.doc(bid(1)).consent.refund, /^Төлсөн төлбөрийг буцаан олгохгүй/);
  const late = await open();
  late.nextId = 2;
  assert.match(late.text('.ub__terms'), /Шинэ нөхцөл/);
  await save('Хамгийн шинэ нөхцөл: төлбөрийг буцаан олгохгүй.');
  f.clock.t += 25 * HOUR;
  await late.send();
  assert.match(late.done(), /Нөхцөл шинэчлэгдсэн байна.*Хамгийн шинэ нөхцөл/);
  await late.click('[data-cs-answer="yes"]');
  assert.match(f.doc(bid(2)).consent.refund, /^Хамгийн шинэ нөхцөл/);
});

test('асуумж: төлсний дараа «Асуумж бөглөх» товч (тусдаа таб); бөглөөд буцаж ирэхэд «хүлээн авлаа» болж, Meet-ийн товч үндсэн болно; өөр хаяг руу товч гарахгүй', async (t) => {
  const e = await consultEnv({ photos: true });
  const p = await page(t, e, { hash: link(e) });
  await p.click('[data-cs-pick]');
  assert.match(p.text('.ub__online'), /Төлсний дараа асуумж бөглөж, арьсныхаа зургийг оруулна\. Яаралтай тусламж биш/);
  await p.choose();
  p.fill();
  await p.agree();
  await p.send();
  assert.ok(!/асуумж/i.test(p.done()), 'төлөхөөс өмнө асуумж нээгдэхгүй');
  e.fub.pay(bid(1));
  await p.poll();
  const buttons = () => [...p.d.querySelectorAll('#ub-done a[target="_blank"]')].map((a) => [a.textContent, a.className.includes('btn--primary'), a.rel]);
  assert.match(p.done(), /Одоо асуумжаа бөглөнө үү\. 5–10 минут орно, төгсгөлд нь арьсныхаа зургийг оруулна\. Дараа бөглөх бол урилга дахь «Асуумж бөглөх» товчоор орно\. Асуумж бөглөх.*илгээлээ\./, 'дараагийн ажил нь урилгын тайлбараас өмнө (утсан дээр гүйлгэлгүй харагдана)');
  assert.deepEqual(buttons(), [['Асуумж бөглөх', true, 'noopener'], ['Google Meet-ээр нэгдэх', false, 'noopener']], 'дараагийн ажил нь ганц үндсэн товч');
  assert.equal(p.$('#ub-done a[target="_blank"]').href, `https://www.skinaid.mn/online-uzleg/asuumj#${bid(1)}.${e.link(bid(1))}`);
  assert.deepEqual(p.waits(), []);
  // Өөр табд бөглөөд буцаж ирэв
  await e.upload(bid(1), photoOf());
  await e.upload(bid(1), photoOf({ w: 900, h: 1200 }));
  assert.equal((await e.ask('submit', bid(1), { v: FORM_VERSION, answers: ANSWERS })).json.form.state, 'sent');
  const back = async () => { p.d.dispatchEvent(new p.w.Event('visibilitychange')); await flush(); };
  e.clock.t += MIN;                                        // асуумж хүлээж байгаа бол хэдий удсаныг харгалзахгүй асууна
  await back();
  assert.match(p.done(), /Асуумжийг тань хүлээн авлаа\. Эмч үзлэгийн өмнө хариулт, зургийг тань үзнэ\./);
  assert.deepEqual(buttons(), [['Google Meet-ээр нэгдэх', true, 'noopener']]);
  const n = p.consultCalls.length;
  await back();
  assert.equal(p.consultCalls.length, n, 'бүх зүйл болсон: таб солиход дахин асуухгүй');
  // Серверээс ирсэн хаяг манай асуумжийн хуудас биш бол товч гарахгүй
  for (const formUrl of ['javascript:alert(1)', 'https://example.com/online-uzleg/asuumj#x', 'https://www.skinaid.mn/online-uzleg/asuumj#"><img src=x>', undefined]) {
    p.consultFail = () => ({ status: 200, body: { ok: true, visit: { state: 'booked', refund: false, startMs: 1, endMs: 2, doctor: 'x', email: 'x', fixesLeft: 0, invite: { state: 'sending', meet: '' }, form: 'open', formUrl } } });
    const q = await page(t, e, { storage: { 'skinaid:ub-pay': JSON.stringify(p.saved()) }, consultFail: p.consultFail });
    assert.match(q.done(), /илгээж байна/);
    assert.equal(q.$('#ub-done a[target="_blank"]'), null, String(formUrl));
    assert.equal(q.$('#ub-done img[src="x"]'), null);
  }
});

test('асуумж: урилга саатсан ч асуумжаа бөглөж болно', async (t) => {
  const e = await consultEnv({ photos: true, connected: false });
  const p = await booked(t, e);
  e.fub.pay(bid(1));
  await p.poll();
  assert.match(p.done(), /Одоо асуумжаа бөглөнө үү.*урилгыг bold@example\.com хаяг руу илгээж байна…/);
  assert.equal(p.$('#ub-done a[target="_blank"]').textContent, 'Асуумж бөглөх');
  const link0 = p.$('#ub-done a[target="_blank"]');
  while (p.waits().includes(5000)) await p.wait(5000);
  assert.match(p.done(), /Одоо асуумжаа бөглөнө үү.*15 минутын дотор ирэхгүй бол 7600-0505/);
  assert.ok(link0.href);
});

test('урилга саатсан: «илгээж байна» → 2 минутын дараа утсаар лавлах мөр; Google сэргэхэд дэлгэц өөрөө шинэчлэгдэнэ; 15 минутын дараа асуухаа болино', async (t) => {
  const e = await consultEnv();
  const p = await booked(t, e);
  e.g.revokeAll('sales.skinaid@gmail.com');
  e.clock.t += HOUR;                                // хуучин нэвтрэх эрхийн хугацаа дуусна
  e.fub.set(bid(1), { startMs: e.clock.t + DAY, endMs: e.clock.t + DAY + 20 * MIN });
  e.fub.pay(bid(1));
  await p.poll();
  assert.match(p.done(), /урилгыг bold@example\.com хаяг руу илгээж байна/);
  while (p.waits().includes(5000)) await p.wait(5000);
  assert.match(p.done(), /урилга удахгүй bold@example\.com хаягаар очно\. 15 минутын дотор ирэхгүй бол 7600-0505/);
  assert.deepEqual(p.waits(), [20000]);
  await e.connect();
  await e.sweep();
  e.clock.t += 5 * MIN;
  await e.sweep();
  assert.equal(e.g.changes.length, 1);
  await p.wait(20000);
  assert.match(p.done(), /хаяг руу илгээлээ/);
  assert.deepEqual(p.waits(), []);
  // Огт амжилтгүй бол 15 минутын дараа зогсоно; таб руу буцаж ирэхэд дахин асууна
  const f = await consultEnv();
  const q = await booked(t, f);
  q.consultFail = (b) => (b.action === 'status' ? new TypeError('offline') : null);
  f.fub.pay(bid(1));
  await q.poll();
  for (let i = 0; q.waits().length && i < 200; i += 1) await q.wait(q.waits()[0]);
  assert.deepEqual(q.waits(), []);
  const n = q.consultCalls.length;
  q.consultFail = null;
  q.d.dispatchEvent(new q.w.Event('visibilitychange'));
  await flush();
  assert.ok(q.consultCalls.length > n);
  assert.match(q.done(), /илгээлээ/);
});

test('Meet холбоос захидлаас түрүүлж бэлэн болсон: «илгээлээ» гэж яарахгүй, орох товч нь аль хэдийн байна; захидал явмагц мөр нь өөрөө солигдоно', async (t) => {
  const e = await consultEnv();
  const p = await booked(t, e);
  // Google захидлыг түр татгалзана (календарь нь ажиллаж байна)
  e.g.failNext.push(...Array.from({ length: 2 }, () => ({ match: (u) => u.includes('gmail'), status: 429, body: {} })));
  e.fub.pay(bid(1));
  await p.poll();
  assert.match(p.done(), /урилгыг bold@example\.com хаяг руу илгээж байна/);
  assert.ok(!/илгээлээ/.test(p.done()));
  const join = () => p.$('#ub-done a[href^="https://meet.google.com/"]');
  assert.equal(join().textContent, 'Google Meet-ээр нэгдэх');
  assert.equal(e.g.mails.length, 0);
  const { href } = join();
  await e.pass(15 * MIN);
  assert.deepEqual(e.g.mails.map((m) => m.to).sort(), [GUEST.email, DOC1_MAIL].sort());
  await p.wait(p.waits()[0]);
  assert.match(p.done(), /Урилгыг bold@example\.com хаяг руу илгээлээ/);
  assert.equal(join().href, href, 'захидалд нь байгаатай ижил холбоос');
  assert.ok(e.g.mailParts(e.g.mails.find((m) => m.to === GUEST.email).mime)['text/plain'].includes(href));
});

test('«И-мэйл засах»: төлөхөөс өмнө ч, дараа ч; Enter = хадгалах (дахин захиалга үүсэхгүй); 3 удаагийн хязгаар; буруу хаяг, сүлжээний алдаа', async (t) => {
  const e = await consultEnv();
  const p = await booked(t, e);
  await p.click('[data-cs-edit]');
  assert.equal(p.$('#cs-email').value, 'bold@example.com');
  const enter = async () => { const ev = new p.w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }); p.$('#cs-email').dispatchEvent(ev); await flush(); return ev.defaultPrevented; };
  p.$('#cs-email').value = 'буруу';
  await p.click('[data-cs-save]');
  assert.match(p.text('[data-cs-note]'), /зөв бичнэ үү/);
  p.$('#cs-email').value = 'shine@example.org';
  assert.equal(await enter(), true);
  await p.send();                                   // Enter-ээр маягт дахин илгээгдсэн ч
  assert.equal(p.posts.length, 1, 'хоёр дахь захиалга үүсэхгүй');
  assert.match(p.done(), /урилга shine@example\.org хаягаар очно/);
  assert.equal(p.saved().consult.email, 'shine@example.org');
  assert.equal(p.d.activeElement, p.$('[data-cs-edit]'));
  e.fub.pay(bid(1));
  await p.poll();
  assert.deepEqual(e.g.changes.map((x) => x.to), [['shine@example.org', DOC1_MAIL]]);
  // Урилга явсны дараа зассан
  await p.click('[data-cs-edit]');
  p.$('#cs-email').value = 'zuv@gmail.con';
  await p.click('[data-cs-save]');
  assert.match(p.text('[data-cs-note]'), /zuv@gmail\.com гэж бичих гэсэн үү/);
  p.$('#cs-email').value = 'zuv@gmail.com';
  await p.click('[data-cs-save]');
  assert.match(p.done(), /Урилгыг zuv@gmail\.com хаяг руу илгээлээ/);
  assert.deepEqual(e.g.changes.slice(1).map((x) => [x.kind, x.to]), [['cancel', ['shine@example.org']], ['invite', ['zuv@gmail.com']]]);
  await p.click('[data-cs-edit]');
  p.$('#cs-email').value = 'gurav@example.org';
  p.consultFail = () => new TypeError('offline');
  await p.click('[data-cs-save]');
  assert.match(p.text('[data-cs-note]'), /Хадгалж чадсангүй/);
  assert.equal(p.$('[data-cs-save]').disabled, false);
  p.consultFail = null;
  await p.click('[data-cs-save]');
  assert.match(p.done(), /gurav@example\.org хаяг руу илгээлээ/);
  assert.equal(p.$('[data-cs-edit]'), null, '3 удаа зассаны дараа товчгүй');
});

test('хаягаа бичиж БАЙХАД төлбөр орсон, урилга явсан: бичсэн нь, талбар, фокус хэвээр, байдал нь харагдана; хадгалахад шинэ хаягт урилга', async (t) => {
  const e = await consultEnv();
  const p = await booked(t, e);
  await p.click('[data-cs-edit]');
  p.type('#cs-email', 'shine@exam');
  e.fub.pay(bid(1));
  await p.poll();
  assert.match(p.done(), /онлайн үзлэг .* баталгаажлаа.*Урилгыг bold@example\.com хаяг руу илгээлээ/);
  assert.equal(p.$('#cs-email').value, 'shine@exam');
  p.type('#cs-email', 'shine@example.org');
  // Хадгалж байх агшинд: давхар дарахад нэг л хүсэлт, талбар түгжигдэнэ
  let go;
  p.hold = (b) => (b.action === 'fix-email' ? new Promise((r) => { go = r; }) : null);
  await p.click('[data-cs-save]');
  assert.deepEqual([p.text('[data-cs-note]'), p.$('#cs-email').readOnly, p.$('[data-cs-save]').disabled], ['Хадгалж байна…', true, true]);
  p.$('#cs-email').dispatchEvent(new p.w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  await flush();
  assert.equal(p.consultCalls.filter((c) => c.action === 'fix-email').length, 1);
  go();
  await flush();
  assert.match(p.done(), /Урилгыг shine@example\.org хаяг руу илгээлээ/);
  assert.equal(p.$('#cs-email'), null);
  assert.equal(p.d.activeElement, p.$('[data-cs-edit]'));
  assert.deepEqual(e.g.changes.map((x) => [x.kind, x.to[0]]), [['invite', GUEST.email], ['cancel', GUEST.email], ['invite', 'shine@example.org']]);
  // Хадгалж байх агшинд төлбөр орж дэлгэц солигдсон: шинэ дэлгэц дээр ч «Хадгалж байна…», дараа нь шинэ хаяг
  const f = await consultEnv();
  const q = await booked(t, f);
  await q.click('[data-cs-edit]');
  q.type('#cs-email', 'shine@example.org');
  q.hold = (b) => (b.action === 'fix-email' ? new Promise((r) => { go = r; }) : null);
  await q.click('[data-cs-save]');
  f.fub.pay(bid(1));
  await q.poll();
  assert.match(q.done(), /баталгаажлаа.*Хадгалж байна…/);
  assert.equal(q.$('[data-cs-save]').disabled, true);
  go();
  await flush();
  assert.match(q.done(), /Урилгыг shine@example\.org хаяг руу илгээлээ/);
  // Байдал нь шинэчлэгдэхэд бичиж буй талбар дахин зурагдахгүй (утсан дээр гар хаагдахгүй)
  const g = await consultEnv();
  const r = await booked(t, g);
  g.g.revokeAll('sales.skinaid@gmail.com');
  g.clock.t += HOUR;
  g.fub.set(bid(1), { startMs: g.clock.t + DAY, endMs: g.clock.t + DAY + 20 * MIN });
  g.fub.pay(bid(1));
  await r.poll();
  await r.click('[data-cs-edit]');
  const field = r.$('#cs-email');
  r.type('#cs-email', 'hagas');
  assert.match(r.text('[data-cs-status]'), /илгээж байна/);
  while (r.waits().includes(5000)) await r.wait(5000);
  assert.match(r.text('[data-cs-status]'), /15 минутын дотор ирэхгүй бол/);
  assert.deepEqual([r.$('#cs-email') === field, field.value, r.d.activeElement === field], [true, 'hagas', true]);
  // «Болих»: бичсэн нь арилна; дараагийн удаа одоогийн хаягаас эхэлнэ
  await r.click('[data-cs-cancel]');
  assert.equal(r.d.activeElement, r.$('[data-cs-edit]'));
  await r.click('[data-cs-edit]');
  assert.equal(r.$('#cs-email').value, GUEST.email);
});

test('хариу хүлээж байхад маягтын талбарыг өөрчилсөн: ИЛГЭЭСЭН нэр, хаягаар бүртгэнэ (UB Beauty-д очсонтой зөрөхгүй)', async (t) => {
  const e = await consultEnv();
  const p = await page(t, e, { hash: link(e) });
  await p.click('[data-cs-pick]');
  await p.choose();
  p.fill();
  await p.agree();
  p.ubPost = async () => { p.fill({ lastName: 'Өөр', firstName: 'Хүн', email: 'buruu' }); await flush(3); return null; };
  await p.send();
  assert.deepEqual(p.posts[0].body.customer, { name: 'Бат Болд', phone: '99112233', email: GUEST.email });
  const c = e.doc(bid(1));
  assert.deepEqual([c.lastName, c.firstName, c.email], [GUEST.lastName, GUEST.firstName, GUEST.email]);
  assert.match(p.done(), /урилга bold@example\.com хаягаар очно/);
});

test('манай сервер хариу өгөхгүй гацсан: маягт хүлээхгүй, бусад үйлчилгээ ажиллана, онлайн үзлэг л хаалттай; хожуу бэлэн болмогц өөрөө нээгдэнэ', async (t) => {
  const e = await consultEnv();
  let go;
  const p = await page(t, e, { hash: link(e), hold: (b) => (b.action === 'config' ? new Promise((r) => { go = r; }) : null) });
  assert.deepEqual([...p.waits()].sort((a, b) => a - b), [8000, 10000]);
  await p.pick(OTHER);
  assert.equal(p.slotLabels().length, 4);
  await p.pick(CONSULT_SERVICE_ID);
  assert.match(p.text('#ub-slots'), /захиалгыг ачаалж байна/);
  while (p.waits().includes(10000)) await p.wait(10000);
  assert.match(p.text('#ub-slots'), /түр ажиллахгүй байна/);
  assert.equal(p.slotLabels().length, 0);
  go();
  await flush();
  assert.ok(p.$('.ub__online') && p.$('#ub-agree') && p.$('#ub-email'), 'хожуу ч гэсэн өөрөө нээгдэнэ');
  assert.deepEqual(p.slotLabels(), ['14:00'], '3 цагийн шүүлт ч ажиллана');
});

test('UB Beauty эхний удаа унасан → «дахин ачаалах»: модуль, хайрцаг, товчны үйлдэл давхардахгүй; үйлчилгээ нь нээлттэй биш бол шалтгааныг хэлнэ', async (t) => {
  const e = await consultEnv();
  const p = await page(t, e, { hash: link(e), ubDown: 1 });
  assert.equal(p.$('#ubForm').hidden, true);
  await p.click('[data-ub-retry]');
  assert.equal(p.$('#ubForm').hidden, false);
  assert.equal(p.d.querySelectorAll('.ub__online').length, 1);
  await p.click('[data-cs-pick]');
  await p.choose();
  p.fill();
  await p.agree();
  await p.send();
  assert.equal(p.consultCalls.filter((c) => c.action === 'start').length, 1);
  await p.click('[data-cs-edit]');
  assert.equal(p.d.querySelectorAll('#cs-email').length, 1);
  const u = await page(t, e, { hash: link(e), unlisted: true });
  assert.match(u.text('#ubForm'), /UB Beauty-д «Онлайн үзлэг» үйлчилгээ одоогоор онлайн захиалгад нээлттэй биш байна/);
  assert.equal(u.$('.ub__online'), null);
});

test('төлсний дараа хуудсаа сүлжээ муутай үед дахин ачаалсан: захиалгыг МАРТАХГҮЙ, самбарт хэлнэ; дараагийн ачаалалтад байдал, холбоос гарна', async (t) => {
  const e = await consultEnv();
  const p = await booked(t, e);
  e.fub.pay(bid(1));
  await p.poll();
  const saved = JSON.stringify(p.saved());
  for (const [name, o, before] of [
    ['UB Beauty уншигдсангүй', {}, (q) => { q.ubGet = () => new TypeError('offline'); }],
    ['модуль ачаалагдсангүй', { moduleFails: true }, () => {}],
  ]) {
    const storage = { 'skinaid:ub-pay': saved };
    const q = await page(t, e, { storage, ...o, onReady: before });
    lostPanel(q, name);
    assert.ok(!/Хаяг: Тэнгис/.test(q.done()), 'онлайн үзлэгт эмнэлэгт ирэхийг хэлэхгүй');
    assert.equal(JSON.stringify(q.saved()), saved, name);
  }
  const again = await page(t, e, { storage: { 'skinaid:ub-pay': saved } });
  assert.match(again.done(), /илгээлээ/);
  assert.ok(again.$('#ub-done a[target="_blank"]'));
});

/** Маягт дээр онлайн захиалга хийж төлбөрийн дэлгэц хүртэл; `slot` = захиалгын цаг */
async function ordered(t, e, service, o) {
  const p = await page(t, e, { hash: service === CONSULT_SERVICE_ID ? link(e) : '', slots: [e.clock.t + 30 * HOUR], ...o });
  await p.pick(service);
  await p.choose();
  p.fill();
  if (service === CONSULT_SERVICE_ID) await p.agree();
  await p.send();
  assert.ok(p.$('.ub__qr-img'));
  return p;
}
const keepOf = (p) => ({ 'skinaid:ub-pay': JSON.stringify(p.saved()) });

test('QR нээлттэй байхад нэхэмжлэлийн хугацаа дууссан, UB Beauty захиалгыг хараахан цуцлаагүй: төлж болохгүй QR-ийг үлдээхгүй', async (t) => {
  for (const service of [OTHER, CONSULT_SERVICE_ID]) {
    for (const pay of ['expired', 'cancelled']) {
      const e = await consultEnv();
      const p = await ordered(t, e, service);
      e.fub.set(bid(1), { pay });
      await p.poll();
      assert.match(p.done(), /^Төлбөрийн хугацаа дууслаа/, `${service} ${pay}`);
      assert.deepEqual([p.$('.ub__qr-img'), p.saved()], [null, null]);
    }
  }
});

test('эмнэлэг төлсөн захиалгыг цуцалсан: «баталгаажлаа» ч, «хугацаа дууслаа» ч гэхгүй — цуцлагдсаныг хэлж утсаар холбоно', async (t) => {
  const OFF = /^Энэ захиалга цуцлагдсан байна\. Цаг, төлбөрийнхөө талаар 7600-0505 утсаар холбогдоно уу\./;
  for (const service of [OTHER, CONSULT_SERVICE_ID]) {
    for (const pay of ['paid', 'refunded']) {
      // QR нээлттэй байхад
      const e = await consultEnv();
      const p = await ordered(t, e, service);
      const waiting = keepOf(p);
      e.fub.set(bid(1), { status: 'cancelled', pay });
      await p.poll();
      assert.match(p.done(), OFF, `${service} ${pay}`);
      assert.equal(p.saved(), null);
      // Утас табыг хаасан, 30 минутын дараа дахин нээсэн
      e.clock.t += 30 * MIN;
      const q = await page(t, e, { storage: waiting, slots: [e.clock.t + 30 * HOUR] });
      assert.match(q.done(), OFF, `${service} ${pay}`);
      assert.deepEqual([q.saved(), q.scrolls.at(-1)], [null, ['ub-done', 'start']]);
    }
  }
  // Баталгаажсаныг нь үйлчлүүлэгч харсан үзлэг: төлбөр ямар төлөвтэй цуцлагдсан ч «төлбөрийн хугацаа», «дараа төлсөн» гэхгүй
  for (const pay of ['paid', 'refund_required', 'refunded', 'expired', null]) {
    const e = await consultEnv();
    const p = await ordered(t, e, CONSULT_SERVICE_ID);
    e.fub.pay(bid(1));
    await p.poll();
    assert.match(p.done(), /баталгаажлаа/);
    e.clock.t += 5 * HOUR;
    e.fub.set(bid(1), { status: 'cancelled', pay });
    const q = await page(t, e, { storage: keepOf(p), slots: [e.clock.t + 30 * HOUR] });
    assert.match(q.done(), OFF, String(pay));
    assert.equal(q.saved(), null);
    await q.click('[data-ub-new]');
    assert.equal(q.$('#ubForm').classList.contains('is-sent'), false);
  }
});

test('эмнэлэг гараар баталгаажуулах горим: онлайн үзлэгийн хүсэлт хуудсаа дахин ачаалсан ч «хүлээн авлаа» хэвээр', async (t) => {
  const e = await consultEnv();
  const manual = { mode: 'pending_confirmation', slots: [e.clock.t + 30 * HOUR] };
  const p = await page(t, e, { hash: link(e), ...manual });
  await p.pick(CONSULT_SERVICE_ID);
  await p.choose();
  p.fill();
  await p.agree();
  await p.send();
  assert.match(p.done(), /^Хүсэлтийг хүлээн авлаа\./);
  const WAITING = /^Хүсэлтийг хүлээн авлаа\..*Цаг баталгаажмагц онлайн үзлэгийн урилга bold@example\.com хаягаар очно/;
  const q = await page(t, e, { storage: keepOf(p), ...manual });
  assert.match(q.done(), WAITING);
  assert.equal(q.saved().done, true);
  // Энэ хооронд урьдчилж төлдөг горимд шилжсэн
  const r = await page(t, e, { storage: keepOf(q), slots: manual.slots });
  assert.match(r.done(), WAITING);
  // Эмнэлэг төлбөргүйгээр баталгаажуулсан: «Төлбөр төлөгдөж» гэж худал хэлэхгүй. Дараа нь цагийг нь зөөсөн ч мөн адил
  e.fub.set(bid(1), { status: 'confirmed' });
  const s = await page(t, e, { storage: keepOf(r), slots: manual.slots });
  assert.match(s.done(), /^Таны онлайн үзлэг .*-д баталгаажлаа\./);
  e.fub.set(bid(1), { startMs: e.clock.t + 54 * HOUR, endMs: e.clock.t + 54 * HOUR + 20 * MIN });
  await s.wait(5000);
  assert.match(s.done(), new RegExp(`^Таны онлайн үзлэг .*${label(e.clock.t - 5000 + 54 * HOUR)}-д баталгаажлаа\\.`));
  assert.ok(!/Төлбөр төлөгдөж/.test(s.done()));
  // Ердийн үйлчилгээний хүсэлт: хадгалахгүй, дахин ачаалахад маягт (өмнөх шигээ)
  const o = await page(t, e, manual);
  await o.pick(OTHER);
  await o.choose();
  o.fill();
  await o.send();
  assert.match(o.done(), /^Хүсэлтийг хүлээн авлаа\./);
  assert.equal(o.saved(), null);
});

test('ердийн үйлчилгээ төлөгдсөн: хуудсаа дахин ачаалахад 15 минутын турш «баталгаажлаа» хэвээр (хоосон маягт гарвал дахин захиалж, хоёр төлнө); хугацаа нь сунахгүй', async (t) => {
  const e = await consultEnv();
  const p = await ordered(t, e, OTHER);
  const waiting = keepOf(p);
  // Банкны апп нээлттэй байхад утас табыг хаасан: буцаж ирэхэд төлөгдсөн
  e.fub.pay(bid(1));
  e.clock.t += 2 * MIN;
  const a = await page(t, e, { storage: waiting });
  const DONE = /^Төлбөр төлөгдөж, таны цаг .*-д баталгаажлаа\..*Нэр, утас ?Бат Болд, 99112233.*Хаяг: Тэнгис/;
  assert.match(a.done(), DONE);
  const until = a.saved().until;
  assert.deepEqual([a.saved().done, until, 'consult' in a.saved()], [true, e.clock.t + 15 * MIN, false]);
  e.clock.t += 10 * MIN;
  const b = await page(t, e, { storage: keepOf(a) });
  assert.match(b.done(), DONE);
  assert.deepEqual([b.saved().until, b.loads, b.consultCalls.length], [until, 0, 0]);
  // Энэ хооронд өөр үйлчилгээний хуудаснаас, Messenger-ийн өдрийн холбоосоор цаг авахаар ирсэн: маягт шууд, сонголттой
  const svc = await page(t, e, { storage: keepOf(b), onReady: (x) => { x.d.getElementById('ubForm').dataset.svc = 'arisnii-uzleg'; x.w.SKINAID_PAGES = { ub: { 'arisnii-uzleg': OTHER } }; } });
  assert.deepEqual([svc.$('#ubForm').classList.contains('is-sent'), svc.$('#ub-service').value], [false, OTHER]);
  const day = ubDate(T0 + 3 * HOUR);
  const msg = await page(t, e, { storage: keepOf(b), hash: `?ub_service=${OTHER}&day=${day}` });
  assert.deepEqual([msg.$('#ubForm').classList.contains('is-sent'), msg.$('#ub-service').value], [false, OTHER]);
  // Энэ хооронд эмнэлэг цуцалсан
  e.fub.set(bid(1), { status: 'cancelled', pay: 'refund_required' });
  assert.match((await page(t, e, { storage: keepOf(b) })).done(), /^Энэ захиалга цуцлагдсан байна/);
  e.fub.set(bid(1), { status: 'confirmed', pay: 'paid' });
  // 15 минут өнгөрсөн: шинэ маягт
  e.clock.t = until + 61_000;
  const c = await page(t, e, { storage: keepOf(b) });
  assert.deepEqual([c.$('#ubForm').classList.contains('is-sent'), c.saved()], [false, null]);
});

test('захиалга уншигдахгүй байхад: саяхных бол самбарт, удсан эсвэл өөр үйлчилгээнд ирсэн бол маягт шууд — захиалгыг мартахгүй', async (t) => {
  const e = await consultEnv();
  for (const service of [OTHER, CONSULT_SERVICE_ID]) {
    const p = await ordered(t, e, service, { onReady: (x) => { x.nextId = service === OTHER ? 1 : 2; } });
    const storage = keepOf(p);
    const at = e.clock.t;
    const down = { storage, slots: [e.clock.t + 30 * HOUR] };
    const open = (ms, o) => { e.clock.t = at + ms; return page(t, e, { ...down, ...o, onReady: (x) => { x.ubGet = () => new TypeError('offline'); o?.onReady?.(x); } }); };
    lostPanel(await open(MIN));
    // Хугацаа нь дуусаад удаагүй: хэлнэ, гэхдээ хуудсыг өөрөө гүйлгэхгүй
    const soon = await open(40 * MIN);
    assert.match(soon.done(), /^Таны захиалгыг ачаалж чадсангүй/);
    assert.equal(soon.scrolls.length, 0);
    const svc = (x) => { x.d.getElementById('ubForm').dataset.svc = 'a'; x.w.SKINAID_PAGES = { ub: { a: OTHER } }; };
    for (const [ms, o] of [[2 * HOUR, {}], [40 * MIN, { onReady: svc }]]) {
      const q = await open(ms, o);
      assert.deepEqual([q.$('#ubForm').classList.contains('is-sent'), q.done(), JSON.stringify(q.saved())], [false, '', storage['skinaid:ub-pay']]);
      if (o.onReady) assert.equal(q.$('#ub-service').value, OTHER);
    }
    // Самбараас шинэ захиалга руу
    e.clock.t = at;
    const n = await open(MIN);
    await n.click('[data-ub-new]');
    assert.deepEqual([n.$('#ubForm').classList.contains('is-sent'), n.saved()], [false, null]);
  }
});

test('хуучин журмаар илгээхийн өмнөх шалгалтыг хүлээж байхад сонголтоо өөрчилсөн: өөр үйлчилгээ, цаг чимээгүй захиалагдахгүй', async (t) => {
  const e = await consultEnv({ photos: true });
  await e.sweep();
  const CHANGED = /^Мэдээлэл тань өөрчлөгдсөн тул илгээгээгүй байна\. Шалгаад дахин илгээнэ үү\.$/;
  /** «Илгээх» дарсан, `/api/consult` хариу өгөөгүй байгаа хуудас */
  const waiting = async () => {
    const p = await page(t, e, { slots: [T0 + 4 * HOUR, T0 + 5 * HOUR, T0 + 6 * HOUR] });
    await p.pick(CONSULT_SERVICE_ID);
    await p.choose();
    p.fill();
    let go;
    p.siteFail = () => new Promise((r) => { go = r; });
    await p.send();
    assert.equal(p.posts.length, 0);
    return { p, go: async () => { p.siteFail = null; go(); await flush(); } };
  };
  const changes = {
    'үйлчилгээ, цаг': async (p) => { await p.pick(OTHER); await p.choose(1); },
    үйлчилгээ: (p) => p.pick(OTHER),
    цаг: (p) => p.choose(2),
    нэр: (p) => p.type('#ub-name', 'Өөр'),
    утас: (p) => p.type('#ub-phone', '88112233'),
    тэмдэглэл: (p) => p.type('#ub-note', 'Асуулт'),
  };
  for (const [name, change] of Object.entries(changes)) {
    const { p, go } = await waiting();
    await change(p);
    await go();
    assert.deepEqual([p.posts.length, p.$('#ubForm').classList.contains('is-sent')], [0, false], name);
    assert.match(p.text('#ub-alert'), CHANGED, name);
    assert.equal(p.submit().disabled, false, name);
  }
  // Дахин илгээхэд сүүлийн сонголтоор
  const again = await waiting();
  await changes['үйлчилгээ, цаг'](again.p);
  await again.go();
  await again.p.send();
  assert.deepEqual(again.p.posts.map((x) => [x.body.service_id, x.body.start]), [[OTHER, iso(T0 + 5 * HOUR)]]);
  // Юу ч өөрчлөөгүй: хэвийн
  const same = await waiting();
  await same.go();
  assert.deepEqual(same.p.posts.map((x) => [x.body.service_id, x.body.start]), [[CONSULT_SERVICE_ID, iso(T0 + 4 * HOUR)]]);
  // Хүлээж байх хооронд өөр үйлчилгээ сонгосон, эмнэлэг онлайн үзлэгийг бүх зочинд нээсэн: сонгосон цаг нь хэвээр, «маягт шинэчлэгдлээ» гэхгүй
  const { p, go } = await waiting();
  await changes['үйлчилгээ, цаг'](p);
  e.setSettings({ mode: 'on' });
  e.clock.t += 31_000;
  await go();
  assert.match(p.text('#ub-alert'), CHANGED);
  assert.deepEqual([p.posts.length, p.$('#ub-service').value, p.$('input[name="ub-slot"]:checked')?.value ?? '', p.$('#ub-email')], [0, OTHER, p.d.querySelectorAll('input[name="ub-slot"]')[1].value, null]);
  await p.send();
  assert.deepEqual(p.posts.map((x) => [x.body.service_id, x.body.start]), [[OTHER, iso(T0 + 5 * HOUR)]]);
});

test('алдааны мэдэгдэл товчныхоо дээр: өндөр нөхцөлийн цаана дэлгэцээс гарахгүй', async (t) => {
  const e = await consultEnv();
  const p = await page(t, e, { hash: link(e) });
  const order = () => [...p.d.querySelectorAll('#ubForm .ub__terms, #ub-alert, #ubForm .form__foot')].map((x) => x.id || x.className.split(' ')[0]);
  await p.click('[data-cs-pick]');
  assert.deepEqual(order(), ['ub__terms', 'ub-alert', 'form__foot']);
  await p.pick(OTHER);
  assert.deepEqual(order(), ['ub-alert', 'form__foot']);
  await p.pick(CONSULT_SERVICE_ID);
  assert.deepEqual(order(), ['ub__terms', 'ub-alert', 'form__foot']);
});

test('төлбөрийн дэлгэцэд үйлчлүүлэгчийн УНШИЖ ЗӨВШӨӨРСӨН нөхцөл гарна: бүртгэж амжаагүй байхад эмнэлэг өөрчилсөн, хуудас дахин ачаалагдсан ч', async (t) => {
  const e = await consultEnv();
  const NEW = 'Шинэ нөхцөл: төлбөрийг буцаан олгохгүй.';
  const save = async (refund) => {
    const g = (await e.admin.handle({ action: 'settings-get' }, { email: 'hello@skinaid.mn' }, e.now())).body;
    const r = await e.admin.handle({ action: 'settings-save', stamp: g.stamp, settings: { ...g.settings, notices: { ...g.settings.notices, refund }, doctors: g.doctors } }, { email: 'hello@skinaid.mn' }, e.now());
    assert.equal(r.status, 200);
  };
  const p = await page(t, e, { hash: link(e), consultFail: (b) => (b.action === 'start' ? new TypeError('offline') : null), slots: [T0 + 30 * HOUR] });
  await p.click('[data-cs-pick]');
  await p.choose();
  p.fill();
  await p.agree();
  await p.send();
  assert.deepEqual(Object.keys(p.saved().consult).sort(), ['notices', 'person', 'rev']);
  await save(NEW);
  e.clock.t += 31_000;
  const q = await page(t, e, { storage: { ...keepOf(p), 'skinaid:consult-key': e.key }, slots: [T0 + 30 * HOUR] });
  const consent = e.doc(bid(1)).consent.refund;
  assert.match(consent, /^Төлсөн төлбөрийг буцаан олгохгүй\./);
  assert.match(q.done(), /Төлөх дүн.*Төлсөн төлбөрийг буцаан олгохгүй\. Эмнэлгийн шалтгаанаар/);
  assert.ok(!q.done().includes(NEW));
  assert.equal(q.saved().consult.notices.refund, consent);
  // Хадгалсан нь гэмтсэн: серверийн одоогийн бичвэрээр
  for (const notices of [null, 'x', { refund: 5, reschedule: 'x' }]) {
    const saved = p.saved();
    saved.consult.notices = notices;
    const x = await page(t, e, { storage: { 'skinaid:ub-pay': JSON.stringify(saved), 'skinaid:consult-key': e.key }, slots: [T0 + 30 * HOUR] });
    assert.ok(x.$('.ub__qr-img'));
    assert.match(x.done(), /Шинэ нөхцөл/);
  }
});

test('баталгаажсан дэлгэцтэй таб руу хожим буцаж ирэхэд: зөөсөн цаг, шинэ урилга гарна; цуцалсныг хэлнэ; өөрчлөлтгүй бол дэлгэц хөдлөхгүй', async (t) => {
  const opened = async () => {
    const e = await consultEnv();
    const p = await ordered(t, e, CONSULT_SERVICE_ID);
    e.fub.pay(bid(1));
    await p.poll();
    assert.match(p.done(), /баталгаажлаа.*илгээлээ/);
    const back = async () => { p.d.dispatchEvent(new p.w.Event('visibilitychange')); await flush(); };
    const asked = () => [p.consultCalls.filter((c) => c.action === 'status').length, e.fub.calls.length];
    return { e, p, back, asked };
  };
  const when = (t0) => new RegExp(`${ubDate(t0).slice(8, 10).replace(/^0/, '')}.*${label(t0)}-д баталгаажлаа`);
  // Өөрчлөлтгүй
  const a = await opened();
  const n = a.asked();
  const node = a.p.$('#ub-done strong');
  a.e.clock.t += 2 * MIN;
  await a.back();
  assert.deepEqual(a.asked(), n, '3 минутын дотор дахин асуухгүй');
  a.e.clock.t += 2 * MIN;
  const scrolls = a.p.scrolls.length;
  await a.back();
  assert.equal(a.asked()[0], n[0] + 1);
  assert.deepEqual([a.p.$('#ub-done strong') === node, a.p.scrolls.length], [true, scrolls], 'дахин зурахгүй, гүйлгэхгүй');
  await a.back();
  assert.equal(a.asked()[0], n[0] + 1);
  // Зөөсөн
  const b = await opened();
  const was = b.e.fub.rows.get(bid(1)).startMs;
  assert.match(b.p.done(), when(was));
  b.e.clock.t += 5 * HOUR;
  b.e.fub.set(bid(1), { startMs: was + DAY + HOUR, endMs: was + DAY + HOUR + 20 * MIN });
  await b.back();
  assert.match(b.p.done(), when(was + DAY + HOUR));
  assert.match(b.p.done(), /Урилгыг bold@example\.com хаяг руу илгээлээ/);
  assert.equal(b.p.saved().until, was + DAY + HOUR + 20 * MIN);
  assert.equal(b.e.g.changes.at(-1).kind, 'update');
  // Цуцалсан
  const c = await opened();
  c.e.clock.t += 5 * HOUR;
  c.e.fub.set(bid(1), { status: 'cancelled', pay: 'paid' });
  await c.back();
  assert.match(c.p.done(), /^Энэ захиалга цуцлагдсан байна\./);
  assert.ok(!/баталгаажлаа|Google Meet/.test(c.p.done()));
  assert.equal(c.p.saved(), null);
  const calls = c.p.consultCalls.length;
  c.e.clock.t += HOUR;
  await c.back();
  assert.equal(c.p.consultCalls.length, calls, 'цуцалсныг дахин асуухгүй');
  // UB Beauty уншигдсангүй: дэлгэц хэвээр, дараа нь шинэчлэгдэнэ
  const d = await opened();
  d.e.clock.t += 5 * HOUR;
  d.e.fub.set(bid(1), { status: 'cancelled', pay: 'paid' });
  d.p.ubGet = () => new TypeError('offline');
  d.p.consultFail = () => new TypeError('offline');
  await d.back();
  assert.match(d.p.done(), /баталгаажлаа.*Урилгыг/);
  d.p.ubGet = null;
  d.p.consultFail = null;
  d.e.clock.t += 4 * MIN;
  await d.back();
  assert.match(d.p.done(), /^Энэ захиалга цуцлагдсан байна/);
  // Эмнэлэг хаягийг зассан: UB Beauty-д өөрчлөлтгүй ч шинэ хаяг гарна
  const f = await opened();
  f.e.clock.t += HOUR;
  await f.e.runner.fixEmail(bid(1), 'zassan@example.org', { admin: true });
  await f.back();
  assert.match(f.p.done(), /Урилгыг z•••@example\.org хаяг руу илгээлээ/);
  // Эмч нь солигдсон
  const h = await opened();
  assert.match(h.p.done(), new RegExp(DOC1.name));
  h.e.clock.t += HOUR;
  h.e.fub.set(bid(1), { doctor: DOC2 });
  await h.back();
  assert.match(h.p.done(), new RegExp(`баталгаажлаа.*${DOC2.name}`));
  // Ресепшн биечилсэн үйлчилгээ болгосон: ирэх хаягийг хэлнэ, Meet-ийн товч үлдэхгүй
  const s = await opened();
  s.e.clock.t += HOUR;
  s.e.fub.set(bid(1), { service: OTHER });
  await s.back();
  assert.match(s.p.done(), /таны цаг .*-д баталгаажлаа\..*Хаяг: Тэнгис/);
  assert.ok(!/онлайн|Google Meet|цуцлагдсан/.test(s.p.done()));
  // Шинэ захиалга эхэлсэн: өмнөхийг дахин уншихгүй
  const g = await opened();
  await g.p.click('[data-ub-new]');
  const k = g.p.consultCalls.length;
  g.e.clock.t += HOUR;
  await g.back();
  assert.deepEqual([g.p.consultCalls.length, g.p.$('#ubForm').classList.contains('is-sent')], [k, false]);
});

test('таб нээлттэй хэвээр байхад сервер «цуцлагдсан», «өөр цагтай» гэж хэлсэн: гарчиг, цаг нь зөрчилдөж үлдэхгүй', async (t) => {
  const e = await consultEnv({ connected: false });
  const p = await ordered(t, e, CONSULT_SERVICE_ID);
  e.fub.pay(bid(1));
  await p.poll();
  assert.match(p.done(), /баталгаажлаа.*илгээж байна/);
  e.clock.t += 2 * MIN;
  const was = e.fub.rows.get(bid(1)).startMs;
  e.fub.set(bid(1), { startMs: was + 2 * HOUR, endMs: was + 2 * HOUR + 20 * MIN });
  await p.wait(5000);
  assert.match(p.done(), new RegExp(`${label(was + 2 * HOUR)}-д баталгаажлаа`));
  e.clock.t += 2 * MIN;
  e.fub.set(bid(1), { status: 'cancelled', pay: 'refunded' });
  await p.wait(5000);
  assert.match(p.done(), /^Энэ захиалга цуцлагдсан байна/);
  assert.deepEqual(p.waits(), []);
});

test('манай сервер эмчийн нэрийг өөрөөр хэлдэг (UB Beauty нэрийг нуусан г.м.): захиалгыг минутад нэгээс олон дахин уншихгүй, дэлгэц хөдлөхгүй', async (t) => {
  const e = await consultEnv({ connected: false });
  const p = await ordered(t, e, CONSULT_SERVICE_ID);
  e.fub.pay(bid(1));
  await p.poll();
  const visit = { state: 'booked', refund: false, startMs: e.fub.rows.get(bid(1)).startMs, endMs: e.fub.rows.get(bid(1)).endMs, doctor: 'Өөр Бичлэг', email: 'b•••@example.com', fixesLeft: 3, invite: { state: 'sending', meet: '' }, form: '' };
  p.consultFail = (b) => (b.action === 'status' ? { status: 200, body: { ok: true, visit } } : null);
  const reads = [];
  p.ubGet = () => { reads.push(e.clock.t); return null; };
  const node = p.$('#ub-done strong');
  const asked = p.consultCalls.length;
  for (let i = 0; i < 20; i += 1) await p.wait(5000);
  assert.equal(p.consultCalls.length - asked, 20);
  assert.equal(reads.length, 2, 'анх зөрсөн үед, дараа нь минутын дараа');
  assert.ok(reads[1] - reads[0] >= MIN);
  assert.equal(p.$('#ub-done strong'), node, 'UB Beauty-д юу ч өөрчлөгдөөгүй бол дахин зурахгүй');
});

test('зөөсөн цагийг уншиж байх хооронд «Шинэ захиалга» дарсан: хуучин үзлэгийн дэлгэц маягтын оронд буцаж гарахгүй', async (t) => {
  const e = await consultEnv({ connected: false });
  const p = await ordered(t, e, CONSULT_SERVICE_ID);
  e.fub.pay(bid(1));
  await p.poll();
  const was = e.fub.rows.get(bid(1)).startMs;
  e.fub.set(bid(1), { startMs: was + 2 * HOUR, endMs: was + 2 * HOUR + 20 * MIN });
  let answer;
  p.ubGet = () => new Promise((done) => { answer = () => done(null); });
  await p.wait(5000);
  assert.ok(answer, 'UB Beauty-ээс уншиж эхэлсэн');
  await p.click('[data-ub-new]');
  answer();
  await flush();
  assert.deepEqual([p.$('#ubForm').classList.contains('is-sent'), p.saved(), p.waits().includes(5000)], [false, null, false]);
});

test('байдал асуух давталт нэг л байна: таб солих бүрд нэмэгдэхгүй, «15 минутын дотор…» гэсэн мөр «илгээж байна» руу буцахгүй; эмнэлэг хаягийг зассан бол шинийг нь (далдалж) харуулна', async (t) => {
  const e = await consultEnv();
  const p = await booked(t, e);
  e.g.revokeAll('sales.skinaid@gmail.com');
  e.clock.t += HOUR;
  e.fub.set(bid(1), { startMs: e.clock.t + DAY, endMs: e.clock.t + DAY + 20 * MIN });
  e.fub.pay(bid(1));
  await p.poll();
  // Асуулт явж байх агшинд таб руу хэд хэдэн удаа буцаж ирсэн
  const back = () => p.d.dispatchEvent(new p.w.Event('visibilitychange'));
  back(); back(); back();
  await flush();
  assert.deepEqual(p.waits(), [5000]);
  while (p.waits().includes(5000)) await p.wait(5000);
  assert.match(p.done(), /15 минутын дотор ирэхгүй бол/);
  back();
  await flush();
  assert.match(p.done(), /15 минутын дотор ирэхгүй бол/);
  assert.deepEqual(p.waits(), [20000]);
  await e.connect();
  await e.runner.fixEmail(bid(1), 'zassan@example.org', { admin: true });
  await p.wait(20000);
  assert.match(p.done(), /Урилгыг z•••@example\.org хаяг руу илгээлээ/);
  await p.click('[data-cs-edit]');
  assert.equal(p.$('#cs-email').value, '', 'далдалсан хаягийг засварлуулахгүй');
  // Анх бичсэн хаягаа буцааж тавих нь жинхэнэ өөрчлөлт
  p.type('#cs-email', GUEST.email);
  await p.click('[data-cs-save]');
  assert.match(p.done(), /Урилгыг bold@example\.com хаяг руу илгээлээ/);
  assert.equal(e.doc(bid(1)).email, GUEST.email);
});

test('төлбөр хүлээж байхад дахин ачаалсан: QR, нөхцөл, хаяг хэвээр; хугацаа дууссан, цуцлагдсан бол маягт', async (t) => {
  const e = await consultEnv();
  const p = await booked(t, e);
  const saved = JSON.stringify(p.saved());
  const again = await page(t, e, { storage: { 'skinaid:ub-pay': saved, 'skinaid:consult-key': e.key } });
  assert.match(again.done(), /Төлөх дүн: ₮30,000.*буцаан олгохгүй.*урилга bold@example\.com хаягаар очно/);
  e.fub.set(bid(1), { status: 'cancelled', pay: 'refund_required' });
  await again.poll();
  assert.match(again.done(), /Захиалга цуцлагдсаны дараа төлбөр орсон байна\. Буцаан олголтын талаар 7600-0505/);
  // Төлсний дараа хуудсаа дахин ачаалсан ч буцаалтын тайлбар харагдана; «Дахин захиалах» → маягт
  const third = await page(t, e, { storage: { 'skinaid:ub-pay': saved, 'skinaid:consult-key': e.key } });
  assert.match(third.done(), /Буцаан олголтын талаар 7600-0505/);
  assert.deepEqual(third.scrolls.at(-1), ['ub-done', 'start']);
  await third.click('[data-ub-new]');
  assert.equal(third.$('#ubForm').classList.contains('is-sent'), false);
  assert.equal(third.w.sessionStorage.getItem('skinaid:ub-pay'), null);
  // Төлөөгүй цуцлагдсан бол хэлээд, товчоор маягт руу
  e.fub.set(bid(1), { status: 'cancelled', pay: 'expired' });
  const fourth = await page(t, e, { storage: { 'skinaid:ub-pay': saved, 'skinaid:consult-key': e.key } });
  assert.match(fourth.done(), /хугацаа дууслаа/);
  assert.equal(fourth.w.sessionStorage.getItem('skinaid:ub-pay'), null);
  await fourth.click('[data-ub-new]');
  assert.equal(fourth.$('#ubForm').classList.contains('is-sent'), false);
  // Гэмтсэн / хэн нэгний зассан хадгалалт урсгалыг эвдэхгүй
  for (const consult of [{}, { token: 5 }, { token: 'x', email: 'bad' }, 'x']) {
    e.fub.set(bid(1), { status: 'pending_payment', pay: 'pending' });
    const b = await page(t, e, { storage: { 'skinaid:ub-pay': JSON.stringify({ ...JSON.parse(saved), consult }) } });
    assert.match(b.done(), /Төлөх дүн/);
    assert.equal(b.$('[data-cs-visit]'), null);
  }
});

test('горим унтраалттай / хуурамч түлхүүр: тайлбар гарч, ердийн маягт хэвээр; тохиргоо, модуль ачаалагдаагүй бол ЗӨВХӨН онлайн үзлэг хаалттай', async (t) => {
  const e = await consultEnv({ settings: { mode: 'off' } });
  const p = await page(t, e, { hash: link(e) });
  assert.match(p.text('#ubForm'), /туршилтын холбоос идэвхгүй байна\. Админ → Онлайн үзлэг → Тохиргоо/);
  assert.equal(p.w.sessionStorage.getItem('skinaid:consult-key'), null);
  await p.pick(CONSULT_SERVICE_ID);
  assert.match(p.text('#ub-slots'), /сайтаас захиалах боломжгүй байна/, 'бусад зочинтой адил');
  assert.deepEqual([p.slotLabels().length, p.$('#ub-email')], [0, null]);
  // «Туршилт» горимд хүчингүй холбоостой: ердийн зочин шиг хуучин журмаар; «Нээлттэй» бол шинэ маягтаар
  const fake = `#onlain-uzleg=${'x'.repeat(43)}`;
  const k = await page(t, await consultEnv(), { hash: fake });
  assert.match(k.text('#ubForm'), /туршилтын холбоос идэвхгүй/);
  await k.pick(CONSULT_SERVICE_ID);
  assert.deepEqual([k.slotLabels().length, k.$('#ub-email')], [4, null]);
  const all = await page(t, await openEnv(), { hash: fake });
  await all.pick(CONSULT_SERVICE_ID);
  assert.ok(all.$('#ub-email') && all.$('.ub__online'));
  for (const o of [{ moduleFails: true }, { down: true }]) {
    const s = await consultEnv();
    const q = await page(t, s, { hash: link(s), moduleFails: o.moduleFails, storage: {} });
    if (o.down) { q.w.close(); }
    const { post } = s;
    if (o.down) s.post = async () => ({ status: 500, json: { ok: false, error: 'server_error' } });
    const r = o.down ? await page(t, s, { hash: link(s) }) : q;
    await r.pick(CONSULT_SERVICE_ID);
    assert.match(r.text('#ub-slots'), /Онлайн үзлэгийн захиалга түр ажиллахгүй байна/, JSON.stringify(o));
    assert.equal(r.slotLabels().length, 0);
    await r.send();
    assert.equal(r.posts.length, 0);
    await r.pick(OTHER);
    assert.equal(r.slotLabels().length, 4, 'бусад үйлчилгээ хэвээр');
    if (!o.down) continue;
    s.post = post;
    await r.pick(CONSULT_SERVICE_ID);
    assert.ok(r.$('#ub-email'), 'сервер сэргэсэн: дахин сонгоход өөрөө нээгдэнэ');
  }
});

test('эмнэлэг цагийг гараар баталгаажуулдаг горимд: хүсэлт → баталгаажмагц урилга; honeypot онлайн самбар харуулахгүй', async (t) => {
  const e = await consultEnv();
  const p = await booked(t, e, {}, { mode: 'pending_confirmation' });
  assert.match(p.done(), /Хүсэлтийг хүлээн авлаа\..*Цаг баталгаажмагц онлайн үзлэгийн урилга bold@example\.com хаягаар очно/);
  // Төлбөргүй баталгаажсан: урилгыг ажилтан шалгаж байж явуулна
  e.fub.set(bid(1), { status: 'confirmed' });
  await p.wait(5000);
  assert.match(p.done(), /Онлайн үзлэгийн урилгыг эмнэлэг захиалгыг тань шалгасны дараа bold@example\.com хаягаар илгээнэ\. Асуух зүйл байвал 7600-0505/);
  assert.ok(!/илгээлээ|илгээж байна|асуумж/i.test(p.done()));
  await e.runner.resend(bid(1), {});
  await p.wait(5000);
  assert.match(p.done(), /Урилгыг bold@example\.com хаяг руу илгээлээ/);
  const b = await page(t, e, { hash: link(e) });
  await b.click('[data-cs-pick]');
  await b.choose();
  b.fill();
  await b.agree();
  b.$('#ub-website').value = 'http://spam.example';
  await b.send();
  assert.equal(b.posts.length, 0);
  assert.equal(b.$('[data-cs-visit]'), null);
});

test('нэр, хаягт HTML / скрипт орсон ч хуудсанд кодоор гарахгүй; серверийн Meet холбоос зөвхөн meet.google.com', async (t) => {
  const e = await consultEnv();
  const evil = '"><img src=x onerror=alert(1)>';
  e.setSettings({ notices: { refund: `Төлсөн төлбөрийг буцаан олгохгүй ${evil}`, reschedule: 'Цагаа шилжүүлэх бол 1 өдрийн өмнө 7600-0505 руу залгана.' } });
  const p = await page(t, e, { hash: link(e) });
  await p.click('[data-cs-pick]');
  assert.equal(p.$('.ub__terms img'), null);
  await p.choose();
  p.fill();
  await p.agree();
  await p.send();
  if (p.$('[data-cs-answer="yes"]')) await p.click('[data-cs-answer="yes"]');
  assert.equal(p.$('#ub-done img[src="x"]'), null);
  p.consultFail = (b) => (b.action === 'status' ? { status: 200, body: { ok: true, visit: { state: 'booked', refund: false, startMs: 1, endMs: 2, doctor: 'x', email: 'x', fixesLeft: 0, invite: { state: 'sent', meet: 'javascript:alert(1)' } } } } : null);
  e.fub.pay(bid(1));
  await p.poll();
  assert.match(p.done(), /илгээлээ/);
  assert.equal(p.$('#ub-done a[target="_blank"]'), null);
});

test('Төлбөрийн дэлгэц: утсан дээр банкны апп → баримт → нугалсан QR; компьютер дээр QR ил; холбоосгүй бол QR ил', async (t) => {
  const banks = [{ name: 'Khan bank', description: 'Хаан банк', link: 'khanbank://q?qPay_QRcode=x' }];
  const open = async (o) => {
    const p = await page(t, await consultEnv(), o);
    await p.pick(OTHER);
    await p.choose();
    p.fill();
    await p.send();
    return p;
  };
  const before = (p, a, b) => Boolean(p.$(a).compareDocumentPosition(p.$(b)) & p.w.Node.DOCUMENT_POSITION_FOLLOWING);
  const phone = await open({ banks, shortUrl: 'https://s.qpay.mn/x' });
  assert.equal(phone.$('.ub__bank').getAttribute('href'), banks[0].link);
  assert.ok(before(phone, '.ub__bank', '.ub__receipt') && before(phone, '.ub__receipt', '.ub__qr-img'));
  assert.equal(phone.$('.ub__qr-img').closest('details').open, false);
  assert.deepEqual(phone.scrolls.at(-1), ['ub-done', 'start']);
  const desk = await open({ banks, shortUrl: 'https://s.qpay.mn/x', desktop: true });
  assert.equal(desk.$('.ub__qr-img').closest('details'), null);
  assert.ok(desk.$('.ub__bank').closest('details') && before(desk, '.ub__receipt', '.ub__qr-img'));
  const bare = await open({});
  assert.equal(bare.$('.ub__qr-img').closest('details'), null, 'QR цорын ганц зам үед нуухгүй');
});
