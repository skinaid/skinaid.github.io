// Админ «Онлайн үзлэг» хуудас ЖИНХЭНЭЭР: admin/index.html, admin.js, module-nav.js, ui.js, consult-*.js-ийг JSDOM дотор ажиллуулж, сервер =
// api/_lib/consult-ийн жинхэнэ код (_consult-env.mjs). Firebase болон бусад цэс = хоосон орлуулагч. Сүлжээгүй. Бүх нэр, хаяг ЗОХИОМОЛ.
// consult-admin.test.mjs нь кодын хэлбэр, бичвэрийг, энэ нь ажилтны харах зүйлийг шалгана.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { createConsultAdminHandler } from '../../api/_lib/consult/admin-api.js';
import { readConsult } from '../../api/_lib/consult/flow.js';
import { PAST_LIMIT } from '../../api/_lib/consult/visits-admin.js';
import { FORM_VERSION } from '../../assets/js/consult-form-schema.js';
import { ANSWERS, bid, consultEnv, DAY, DOC1, DOC1_MAIL, DOC2, DOC2_MAIL, GUEST, HOUR, MIN, photoOf, T0 } from './_consult-env.mjs';

const read = (p) => readFileSync(new URL(`../../admin/${p}`, import.meta.url), 'utf8');
const HTML = read('index.html');
const ADMIN = 'hello@skinaid.mn';
/** ES модуль → функц: импортыг `__m`-ээс авна, экспортыг буцаана (JSDOM модуль ачаалдаггүй) */
function wrap(name, src) {
  const names = [...src.matchAll(/^export (?:async )?(?:function|const|let) ([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]);
  const body = src
    .replace(/^import \* as (\w+) from '\.\/([\w-]+\.js)[^']*';.*$/gm, "const $1 = __m['$2'];")
    .replace(/^import\s*\{([\s\S]*?)\}\s*from '(?:\.\/|\.\.\/assets\/js\/|https:[^']*\/)([\w-]+\.js)[^']*';.*$/gm, (_, list, f) => `const {${list.replace(/ as /g, ': ')}} = __m['${f}'];`)
    .replace(/^export (?=(?:async )?(?:function|const|let) )/gm, '');
  assert.ok(!/^import /m.test(body), `${name}: импорт үлдсэн`);
  return `__m['${name}'] = (() => {${body}\nreturn { ${names.join(', ')} };\n})();`;
}
// core.js-ээс зөвхөн Firebase-ийн холболтыг орлуулна
const core = read('core.js').replace(/^import .*$/gm, '').replace(/^const app = .*$/m, '').replace(/^attachAppCheck.*$/m, '')
  .replace(/^export const (auth|db) = .*$/gm, 'export const $1 = {};').replace(/^export \{ ADMIN_EMAILS \};$/m, `export const ADMIN_EMAILS = ['${ADMIN}'];`);
const FILES = [
  'ui.js', 'lib.js', 'nav-icons.js', 'consult-tools.js', 'consult-api.js', 'consult-lib.js', 'm-consult-settings.js', 'm-consult-visits.js', 'm-consult-preview.js', 'm-consult.js', 'module-nav.js', 'admin.js',
];
const rules = readFileSync(new URL('../../assets/js/consult-rules.js', import.meta.url), 'utf8');
const SCRIPT = `(() => { const __m = window.__m; ${[wrap('core.js', core), wrap('consult-rules.js', rules), ...FILES.map((f) => wrap(f, read(f)))].join('\n')} })();`;
const flush = async (n = 60) => { for (let i = 0; i < n; i += 1) await new Promise((r) => setImmediate(r)); };
/** Тест өөрөө нээх хаалт: серверийн хариуг барихад */
const gate = () => { let open; const wait = new Promise((r) => { open = r; }); return { wait, open }; };

/** Gmail руу явсан захидлын бүтэн текст */
const raw = (init) => Buffer.from(JSON.parse(init.body).raw, 'base64url').toString('utf8');
/** Төлбөр нь орж урилга явсан нэг (bid 1), төлбөр хүлээж буй нэг (bid 2) үзлэгтэй орчин. photos = зургийн сан холбогдсон (асуумж ажиллана) */
async function world(o = {}) {
  const e = await consultEnv(o);
  if (o.settings?.mode === 'on') await e.sweep();                // нээлттэй үед шалгагч ажиллаж байж л захиалга авна
  await e.register(bid(1), {}, { startMs: T0 + 2 * DAY });
  await e.register(bid(2), { firstName: 'Сараа', email: 'saraa@example.com', phone: '88112233' }, { startMs: T0 + 3 * DAY, phone: '88112233', doctor: DOC2 });
  e.fub.pay(bid(1));
  await e.pass(5 * MIN);
  return e;
}
/** Үйлчлүүлэгч асуумжаа 2 зурагтай илгээнэ */
async function fill(e, id, answers = {}) {
  for (const n of [1, 2]) await e.upload(id, photoOf({ fill: 60 + n }));
  const r = await e.ask('submit', id, { v: FORM_VERSION, answers: { ...ANSWERS, ...answers } });
  assert.equal(r.json.form?.state, 'sent', JSON.stringify(r.json));
}
/**
 * Нэвтэрсэн админ. `p.hold(body)` → хүсэлт сервер дээр БИЕЛСНИЙ дараа хариуг нь барих амлалт, эсвэл хариуны оронд гарах алдаа
 * @param {{ rows?: number, hash?: string }} [o] rows = нэвтрэхэд харагдах үзлэг · hash = нээсэн цэс
 */
async function admin(t, e, { rows = 2, hash = '#/consult' } = {}) {
  const p = { calls: [], errors: [], hold: null, outs: 0, popup: null, every: [], skew: 0 };          // skew = компьютерийн цагийн зөрүү
  const vc = new VirtualConsole();
  vc.on('jsdomError', (x) => { const m = String(x?.detail?.message ?? x?.message ?? x); if (!/not implemented/i.test(m)) p.errors.push(m); });
  const dom = new JSDOM(HTML, { url: `https://www.skinaid.mn/admin/${hash}`, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  t.after(() => { dom.window.close(); assert.deepEqual(p.errors, []); });
  const w = dom.window;
  const d = w.document;
  w.Date.now = () => e.clock.t + p.skew;
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  w.scrollTo = () => {};
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.HTMLDialogElement.prototype.showModal = function open() { this.setAttribute('open', ''); };
  w.HTMLDialogElement.prototype.close = function close() { this.removeAttribute('open'); };
  Object.defineProperty(w.HTMLElement.prototype, 'inert', { configurable: true, get() { return this.hasAttribute('inert'); }, set(v) { this.toggleAttribute('inert', !!v); } });
  const waits = new Map();
  let timer = 0;
  w.setTimeout = (fn, ms) => { waits.set(timer += 1, { fn, ms }); return timer; };
  w.clearTimeout = (id) => { waits.delete(id); };
  w.setInterval = (fn, ms) => p.every.push({ fn, ms });
  let shown = 'visible';
  Object.defineProperty(d, 'visibilityState', { configurable: true, get: () => shown });
  const handler = createConsultAdminHandler({
    google: e.google, calendar: e.calendar, mailer: e.mailer, fs: e.fs, meet: e.meet, visits: e.admin, now: e.now, log: () => {},
    settings: () => e.store.settings(true), status: () => ({ clientId: true, clientSecret: true, tokenKey: true, serverAuth: true, photos: e.photos.configured() }), formsReady: () => e.photos.configured(), sweepInfo: () => e.store.sweepInfo(), doctorMailed: (id, email) => e.store.doctorMailed(id, email),
    verifyIdToken: async () => ({ email: ADMIN, uid: 'u1' }),
  });
  w.fetch = async (url, init) => {
    assert.equal(url, '/api/consult-admin');
    const body = JSON.parse(init.body);
    p.calls.push(body);
    const res = await handler(new Request('https://www.skinaid.mn/api/consult-admin', { method: 'POST', headers: { ...init.headers, Origin: 'https://www.skinaid.mn' }, body: init.body }));
    const text = await res.text();
    const held = await (p.hold && p.hold(body));
    if (held instanceof Error) throw held;
    return { ok: res.status < 400, status: res.status, json: async () => JSON.parse(text) };
  };
  const no = () => {};
  /** Жинхэнэ Firebase шиг: хэрэглэгч (uid) солигдсон үед л мэдэгдэнэ */
  let told;
  let changed = null;
  const auth = async (user) => { const uid = user ? user.uid : null; if (uid === told) return; told = uid; await changed(user); };
  w.__m = {
    'firebase-auth.js': {
      GoogleAuthProvider: class { setCustomParameters() {} }, signInWithPopup: async () => { const user = await p.popup(); await auth(user); return { user }; },
      signOut: () => { p.outs += 1; return auth(null); }, onAuthStateChanged: (_, fn) => { changed = fn; },
    },
    'm-content.js': { mount: no }, 'm-bookings.js': { start: no, teardown: no }, 'm-settings.js': { load: no }, 'm-home.js': { load: no }, 'm-catalog.js': { load: no },
    'm-pages.js': { renderPages: no }, 'm-messenger.js': { load: no, teardown: no }, 'm-desk.js': { route: no, reset: no },
  };
  w.eval(SCRIPT);
  p.user = (email) => ({ uid: email, email, emailVerified: true, getIdToken: async () => 'aaa.bbb.ccc' });
  /** Нэвтрэлтийн төлөв солигдов (энэ цонхноос, эсвэл хөтчийн өөр цонхноос) */
  p.signIn = async (email = ADMIN) => { await auth(p.user(email)); await flush(); };
  p.signOut = async () => { await auth(null); await flush(); };
  p.$ = (sel) => d.querySelector(sel);
  p.$$ = (sel) => [...d.querySelectorAll(sel)];
  p.text = (x) => ((typeof x === 'string' ? p.$(x) : x)?.textContent ?? '').replace(/\s+/g, ' ').trim();
  p.click = async (x) => { const b = typeof x === 'string' ? p.$(x) : x; assert.ok(b && !b.disabled, `${x}: товч алга / идэвхгүй`); b.focus(); b.click(); await flush(); };
  p.type = (sel, v) => { const f = p.$(sel); f.focus(); f.value = v; f.dispatchEvent(new w.Event('input', { bubbles: true })); f.dispatchEvent(new w.Event('change', { bubbles: true })); };
  p.submit = async (sel) => { p.$(sel).dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); await flush(); };
  p.row = (n) => p.$(`#csVisits [data-id="${bid(n)}"]`);
  p.badges = (n) => [...p.row(n).querySelectorAll('.badge')].map((x) => x.textContent);
  p.open = (n) => p.click(p.row(n).querySelector('[data-act="open"]'));
  p.opened = () => p.$('#csVisitDetail')?.closest('[data-id]').dataset.id ?? '';
  p.act = (name) => p.click(`#csVisits [data-act="${name}"]`);
  p.fact = (name) => p.text(p.$$('#csVisitDetail dt').find((x) => x.textContent === name)?.nextElementSibling);
  /** «Урилга» мөр: хүн бүр нэг мөр */
  p.letters = () => p.$$('#csVisitDetail .cs-lines > span').map((x) => p.text(x).replace(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/, 'T'));
  p.note = () => [p.text('#csVisitNote'), ['ok', 'err'].find((k) => p.$('#csVisitNote').classList.contains(`is-${k}`)) ?? ''];
  p.dialog = () => (p.$('dialog[open]') ? p.text('#dlgTitle') : '');
  p.answer = (v) => p.click(`dialog[open] [data-v="${v}"]`);
  p.focus = () => d.activeElement?.dataset?.act || d.activeElement?.id || d.activeElement?.tagName;
  p.count = (action) => p.calls.filter((c) => c.action === action).length;
  /** Шийдэх зүйлийн тоо: цэс, таб */
  p.sum = () => { assert.equal(p.$('#csCount').classList.contains('is-on'), p.text('#csCount [data-n]') !== '0'); return [Number(p.text('#csCount [data-n]')), p.text('[data-cs-when="alert"]')]; };
  p.tab = (name) => p.click(`[data-cs-when="${name}"]`);
  p.rows = () => p.$$('#csVisits .cs-visit').map((x) => x.dataset.id);
  p.meta = () => p.text('#csVisitsMeta');
  p.said = () => p.text(p.$$('.snack:not(.is-out)').at(-1));
  p.go = async (h) => { w.location.hash = h; w.dispatchEvent(new w.Event('hashchange')); await flush(); };
  /** Хөтчийн өөр таб руу шилжих / буцаж ирэх */
  p.look = async (yes) => { shown = yes ? 'visible' : 'hidden'; d.dispatchEvent(new w.Event('visibilitychange')); await flush(); };
  /** Цагаар давтагддаг ажлыг нэг удаа */
  p.beat = async () => { for (const x of p.every) x.fn(); await flush(); };
  /** Хүлээж буй цаг хэмжигчдийг (мэдэгдэл унших 60 мс г.м.) ажиллуулна */
  p.tick = async (ms) => { for (const [id, x] of [...waits]) if (x.ms === ms) { waits.delete(id); x.fn(); } await flush(); };
  await p.signIn();
  assert.equal(p.rows().length, rows);
  return p;
}

test('«Одоо шалгах» үнэнийг хэлнэ: UB Beauty, Google хариу өгөөгүй, захиалга олдоогүй үед «шалгалаа» гэсэн ногоон мөр гарахгүй', async (t) => {
  const e = await world();
  const p = await admin(t, e);
  await p.open(2);
  assert.deepEqual([p.fact('Төлбөр'), p.fact('Утас')], ['Хүлээгдэж буй', '88112233']);
  e.fub.pay(bid(2));                                              // үйлчлүүлэгч төлчихсөн, харин UB Beauty яг одоо уншигдахгүй
  for (const [fail, ask] of [
    [{ status: 500, body: 'x' }, /Түр хүлээгээд дахин дарна уу\.$/], [new TypeError('offline'), /Түр хүлээгээд дахин дарна уу\.$/],
    [{ status: 401, body: { error: { code: 'INVALID_KEY' } } }, /Хөгжүүлэгчид хэлнэ үү\.$/],
  ]) {
    e.fub.state.fail = fail;
    e.clock.t += MIN;
    await p.act('check');
    assert.match(p.note()[0], /^UB Beauty-ээс уншиж ЧАДСАНГҮЙ: төлбөр, цаг шинэчлэгдээгүй/);
    assert.match(p.note()[0], ask);
    assert.equal(p.note()[1], 'err');
    assert.deepEqual(p.$$('.snack:not(.is-out)').map(p.text), [p.note()[0]], 'сүүлийн үр дүн л — хуучин алдаа зэрэг харагдахгүй');
    assert.deepEqual([p.badges(2)[0], p.fact('Төлбөр'), p.focus()], ['Төлбөр хүлээж буй', 'Хүлээгдэж буй', 'check']);
  }
  // UB Beauty сэргэсэн ч Google тасарсан
  e.fub.state.fail = null;
  e.g.revokeAll('sales.skinaid@gmail.com');
  e.clock.t += 60 * MIN;
  await p.act('check');
  assert.match(p.note()[0], /^UB Beauty-ээс шалгалаа, харин захидлын ажил Google талд ДУУСААГҮЙ: «Урилга» мөр, /);
  assert.equal(p.note()[1], 'err');
  assert.deepEqual([p.badges(2).slice(0, 2), p.fact('Төлбөр')], [['Баталгаажсан', 'Урилга амжилтгүй'], 'Төлсөн']);
  assert.match(p.fact('Шалтгаан'), /Дахин холбох/);
  await e.connect();
  await p.act('check');
  assert.deepEqual(p.note(), ['UB Beauty, Google-ээс шалгалаа.', 'ok']);
  assert.deepEqual(p.$$('.snack:not(.is-out)').map(p.text), ['UB Beauty, Google-ээс шалгалаа.'], '«ЧАДСАНГҮЙ» гэсэн хуучин мэдэгдэл хажууд нь үлдэхгүй');
  assert.deepEqual(p.badges(2).slice(0, 2), ['Баталгаажсан', 'Урилга илгээсэн']);
  assert.ok(p.$('#csVisitDetail a[href^="https://meet.google.com/"]'));
  e.fub.rows.delete(bid(2));
  e.clock.t += MIN;
  await p.act('check');
  assert.match(p.note()[0], /захиалга тэнд ОЛДСОНГҮЙ/);
  assert.equal(p.note()[1], 'err');
});

test('«Дахин ачаалах»: нээлттэй дэлгэрэнгүй мөртэйгээ хамт шинэчлэгдэнэ; үйлдлийн дундуур дарсныг чимээгүй үл тоохгүй, хуучин жагсаалт үлдэхгүй', async (t) => {
  const e = await world();
  const p = await admin(t, e);
  await p.open(2);
  await p.act('email');
  p.type('#cs-visit-email', 'hagas@bichsen');
  e.fub.pay(bid(2));
  await e.pass(5 * MIN);
  await p.click('#csReload');
  assert.deepEqual([p.badges(2)[0], p.fact('Төлбөр')], ['Баталгаажсан', 'Төлсөн']);
  assert.deepEqual(p.letters(), ['Үйлчлүүлэгчид: T-д илгээсэн', 'Эмчид: T-д илгээсэн']);
  assert.equal(p.$('#cs-visit-email').value, 'hagas@bichsen', 'бичиж байсан хаяг алга болохгүй');
  await p.act('email-cancel');
  // Үйлдэл явж байхад дарсан: дуусмагц уншина
  await e.register(bid(3), { email: 'gurav@example.com', phone: '77001122' }, { startMs: T0 + DAY, phone: '77001122' });
  const slow = gate();
  p.hold = (b) => (b.action === 'visit-check' ? slow.wait : null);
  await p.act('check');
  await p.click('#csReload');
  assert.equal(p.$$('#csVisits .cs-visit').length, 2);
  slow.open();
  await flush();
  assert.equal(p.$$('#csVisits .cs-visit').length, 3);
  assert.deepEqual(p.note(), ['UB Beauty, Google-ээс шалгалаа.', 'ok']);
  // Жагсаалт уншиж байхад үйлдэл эхэлсэн: хаягдсан уншилтыг үйлдлийн дараа дахин хийнэ
  await e.register(bid(4), { email: 'duruv@example.com', phone: '77001133' }, { startMs: T0 + DAY, phone: '77001133' });
  const list = gate();
  let first = true;
  p.hold = (b) => { if (b.action !== 'visits' || !first) return null; first = false; return list.wait; };
  await p.click('#csReload');
  await p.act('check');
  assert.equal(p.$$('#csVisits .cs-visit').length, 4);
  list.open();
  await flush();
  assert.equal(p.$$('#csVisits .cs-visit').length, 4);
});

test('жагсаалт шинэчлэгдсэн ч дэлгэрэнгүй нь уншигдаагүй: хуучин дэлгэрэнгүйг (Meet холбоос, төлөв) үлдээхгүй, дахин уншуулна; бичиж буй хаяг үлдэнэ', async (t) => {
  const e = await world();
  const p = await admin(t, e);
  await p.open(1);
  assert.match(p.fact('Google Meet'), /meet\.google\.com|нэгдэх|нээх/i);
  e.fub.set(bid(1), { status: 'cancelled', pay: 'refunded' });
  await e.pass(20 * MIN);
  let down = true;
  p.hold = (b) => (b.action === 'visit' && down ? new TypeError('offline') : null);
  await p.click('#csReload');
  assert.equal(p.badges(1)[0], 'Цуцлагдсан');
  assert.ok(!/meet\.google\.com|Google Meet|илгээсэн/.test(p.text('#csVisitDetail')), p.text('#csVisitDetail'));
  assert.match(p.text('#csVisitDetail'), /Дахин оролдох$/);
  // Дараагийн уншилтаар өөрөө сэргэнэ
  down = false;
  await p.click('#csReload');
  assert.match(p.fact('Төлбөр'), /Буцаасан/);
  // …эсвэл товчоор
  down = true;
  await p.click('#csReload');
  down = false;
  await p.act('open-again');
  assert.match(p.fact('Төлбөр'), /Буцаасан/);
  // Хаяг бичиж байсан: бичсэн нь алга болохгүй
  await p.open(2);
  await p.act('email');
  p.type('#cs-visit-email', 'hagas@bichsen');
  down = true;
  await p.click('#csReload');
  assert.equal(p.$('#cs-visit-email').value, 'hagas@bichsen');
});

test('бичээд хадгалаагүй и-мэйлийг чимээгүй хаяхгүй; «Болих», «өөрчлөгдөөгүй» үед фокус товч дээрээ үлдэж, мэдэгдэнэ', async (t) => {
  const e = await world();
  const p = await admin(t, e);
  await p.open(1);
  await p.act('email');
  assert.deepEqual([p.focus(), p.$('#cs-visit-email').value], ['cs-visit-email', GUEST.email]);
  // Юу ч өөрчлөөгүй бол асуухгүй
  await p.open(2);
  assert.deepEqual([p.dialog(), p.opened()], ['', bid(2)]);
  await p.open(1);
  await p.act('email');
  p.type('#cs-visit-email', 'shine@example.org');
  for (const leave of [() => p.open(2), () => p.open(1), () => p.click('[data-cs-when="past"]')]) {
    await leave();
    assert.equal(p.dialog(), 'Бичсэн и-мэйл хаягийг хаях уу?');
    await p.answer('cancel');
    assert.deepEqual([p.opened(), p.$('#cs-visit-email').value, p.$('[data-cs-when="ahead"]').getAttribute('aria-pressed')], [bid(1), 'shine@example.org', 'true']);
  }
  await p.open(2);
  await p.answer('ok');
  assert.deepEqual([p.opened(), p.$('#cs-visit-email')], [bid(2), null]);
  assert.equal(e.doc(bid(1)).email, GUEST.email);
  // «Болих» = асуулгүй хаана; фокус мөрийн гарчиг руу үсрэхгүй
  await p.open(1);
  await p.act('email');
  p.type('#cs-visit-email', 'shine@example.org');
  await p.act('email-cancel');
  assert.deepEqual([p.dialog(), p.$('#cs-visit-email'), p.focus()], ['', null, 'email']);
  await p.act('email');
  p.type('#cs-visit-email', ' BOLD@example.com ');
  await p.submit('.cs-edit');
  assert.deepEqual([p.note()[0], p.focus(), p.count('visit-email')], ['Хаяг өөрчлөгдөөгүй.', 'email', 0]);
  await p.tick(60);
  assert.match(p.text('[data-live="polite"]'), /Хаяг өөрчлөгдөөгүй\.$/);
  // Хадгалахад: хуучин хаягт цуцалсан, шинэд урилга
  await p.act('email');
  p.type('#cs-visit-email', 'shine@example.org');
  await p.submit('.cs-edit');
  assert.deepEqual([p.dialog(), [...p.$('#dlgBody').children].map((x) => p.text(x))], ['И-мэйл хаягийг солих уу?', [
    'Урилга shine@example.org хаяг руу очно.', `Хуучин хаяг (${GUEST.email}) дахь урилга хүчингүй болно, тийшээ мэдэгдэл очихгүй.`,
  ]]);
  const sent = e.g.mails.length;
  await p.answer('ok');
  assert.deepEqual(p.note(), ['И-мэйлийг солилоо. Урилгыг shine@example.org хаяг руу илгээлээ.', 'ok']);
  assert.deepEqual([p.fact('И-мэйл'), p.focus(), e.g.mails.slice(sent).map((m) => m.to)], ['shine@example.org', 'email', ['shine@example.org']]);
});

test('гарахад нээлттэй цонх хаагдаж, үйлчлүүлэгчийн нэр, хаяг, утас хуудсанд үлдэхгүй; дараа нь юу ч илгээгдэхгүй; дахин нэвтрэхэд хэвийн', async (t) => {
  const e = await world();
  const p = await admin(t, e);
  const personal = /example\.(?:com|org)|Болд|Сараа|99112233|88112233/;
  const left = () => [...p.$$('body *')].filter((x) => !x.children.length && !['SCRIPT', 'STYLE'].includes(x.tagName)).flatMap((x) => [x.textContent, x.value ?? '']).filter((x) => personal.test(x));
  await p.open(1);
  await p.act('resend');
  await p.answer('ok');
  await p.tick(60);
  assert.equal(p.note()[0], 'Урилгыг bold@example.com хаяг руу дахин илгээлээ.');
  await p.act('email');
  p.type('#cs-visit-email', 'shine@example.org');
  await p.submit('.cs-edit');
  assert.equal(p.dialog(), 'И-мэйл хаягийг солих уу?');
  assert.ok(left().length > 4);
  await p.signOut();                                              // өөр цонхноос гарсан ч ижил
  assert.deepEqual([p.$('#gate').hidden, p.dialog(), left()], [false, '', []]);
  assert.deepEqual([p.count('visit-email'), e.doc(bid(1)).email], [0, GUEST.email]);
  await p.signIn();
  assert.equal(p.$$('#csVisits .cs-visit').length, 2);
  assert.equal(p.opened(), '');
  await p.open(1);
  await p.act('email');
  assert.equal(p.$('#cs-visit-email').value, GUEST.email);
  // Хүсэлт явж байхад гарсан: хожуу ирсэн хариу юу ч зурахгүй
  await p.act('email-cancel');
  const slow = gate();
  p.hold = (b) => (b.action === 'visit-check' ? slow.wait : null);
  await p.act('check');
  await p.signOut();
  slow.open();
  await flush();
  assert.deepEqual(left(), []);
});

test('«Нээлттэй» болгох: дутууг нь тэр дор нь харуулна; бэлэн болоход асууж байж нээнэ; хаахыг, «Туршилт»-д буцаахыг мөн асууна', async (t) => {
  const e = await consultEnv({ photos: true, settings: { doctors: [{ ...DOC1, email: DOC1_MAIL }] } });
  await e.register(bid(1));
  await e.register(bid(2), { email: 'saraa@example.com' });
  await e.sweep();
  const p = await admin(t, e);
  const pick = async (v) => { p.$(`input[name="cs-mode"][value="${v}"]`).click(); await flush(); };
  const mode = async () => (await e.store.settings(true)).mode;
  assert.deepEqual([p.$('#csModeNote').hidden, p.$('#csTestLinkBox').hidden], [true, false]);
  await pick('on');
  assert.match(p.text('#csModeNote'), /^Одоогоор нээх боломжгүй\. Дутуу: эмч нарын зарим нь .*и-мэйлгүй байна; мэдэгдэл авах и-мэйл бичээгүй байна\.$/);
  assert.deepEqual([p.$('#csModeNote').hidden, p.$('#csModeNote').classList.contains('is-err'), p.$('#csTestLinkBox').hidden], [false, true, true]);
  assert.match(p.text('#csNow'), /^Одоо ТУРШИЛТ/, 'хадгалаагүй байхад «нээлттэй» гэхгүй');
  await p.submit('#csSettingsForm');
  assert.equal(p.dialog(), 'Онлайн үзлэгийг бүх үйлчлүүлэгчид нээх үү?');
  await p.answer('ok');
  assert.match(p.text('#csSetStatus'), /дутуу зүйл байна\. Дутуу: эмч нарын/, 'сервер ч татгалзана');
  assert.equal(await mode(), 'test');
  // Эмч өөрөө нэвтэрч баталгаажуулаагүй хаяг хангалтгүй; баталгаажсан нь болно (томоор бичсэн ч)
  p.type('#cs-alert-email', 'meden@example.org');
  p.type(`#cs-doc-${DOC2.id}`, 'hoyor@example.org');
  assert.match(p.text('#csModeNote'), /^Одоогоор нээх боломжгүй\. Дутуу: хаягаа баталгаажуулаагүй эмч байна/);
  await p.submit('#csSettingsForm');
  await p.answer('ok');
  assert.match(p.text('#csSetStatus'), /Дутуу: хаягаа баталгаажуулаагүй эмч байна/);
  // Баталгаажсан хаягийг «Туршилт» дээр хадгалсны дараа л «Нээх» бэлэн болно
  await pick('test');
  p.type(`#cs-doc-${DOC2.id}`, DOC2_MAIL.toUpperCase());
  await p.submit('#csSettingsForm');
  assert.deepEqual([p.dialog(), p.text('#csSetStatus'), p.$(`#cs-doc-${DOC2.id}`).value], ['', 'Хадгалагдлаа.', DOC2_MAIL]);
  await pick('on');
  assert.match(p.text('#csModeNote'), /^Холболт бүрэн\./);
  // Хуудас хагас цаг нээлттэй: шалгагч ажиллаж байгаа тул «ажиллахгүй байна» гэхгүй (насыг нь уншсан мөчөөр тооцно)
  e.clock.t += 30 * MIN;
  p.type('#cs-notice-h', '3');
  assert.match(p.text('#csModeNote'), /^Холболт бүрэн\./);
  assert.match(p.text('#csReady'), /Автомат шалгагч \(ажиллаж байна/);
  await e.sweep();
  const saves = p.count('settings-save');
  await p.submit('#csSettingsForm');
  await p.answer('cancel');
  assert.deepEqual([await mode(), p.count('settings-save') - saves, p.$('input[name="cs-mode"]:checked').value], ['test', 0, 'on'], '«Болих»: юу ч хадгалахгүй, сонгосон нь хэвээр');
  // Асууж байх хооронд тохиргоо дахин уншигдсан: хуучин маягтыг хадгалахгүй. Компьютерийн цаг хоёр цаг түрүүлсэн ч шалгагч «ажиллаж байна»
  await p.submit('#csSettingsForm');
  p.skew = 2 * HOUR;
  p.$('#csSetRetry').click();
  await flush();
  await p.answer('ok');
  assert.deepEqual([await mode(), p.count('settings-save') - saves], ['test', 0]);
  assert.match(p.text('#csReady'), /Автомат шалгагч \(ажиллаж байна/);
  await pick('on');
  assert.match(p.text('#csModeNote'), /^Холболт бүрэн\./);
  p.skew = 0;
  await p.submit('#csSettingsForm');
  await p.answer('ok');
  assert.match(p.text('#csNow'), /НЭЭЛТТЭЙ\.$/);
  assert.deepEqual([await mode(), p.text('#csModeNote'), p.text('#csSetStatus')], ['on', 'Бүх үйлчлүүлэгчид нээлттэй байна.', 'Хадгалагдлаа.']);
  // Нээлттэй үед бичвэр засахад асуухгүй; хаахыг асууна
  p.type('#cs-notice-h', '4');
  await p.submit('#csSettingsForm');
  assert.deepEqual([p.dialog(), (await e.store.settings(true)).minNoticeH], ['', 4]);
  await pick('off');
  assert.match(p.text('#csModeNote'), /^Хадгалсны дараа сайтаас онлайн үзлэг захиалах боломжгүй болно/);
  await p.submit('#csSettingsForm');
  assert.equal(p.dialog(), 'Онлайн үзлэгийн захиалгыг зогсоох уу?');
  await p.answer('cancel');
  await pick('test');
  await p.submit('#csSettingsForm');
  assert.deepEqual([p.dialog(), /ХУУЧИН журмаар захиалж, төлбөрөө төлнө/.test(p.text('#dlgBody'))], ['«Туршилт» горимд шилжих үү?', true]);
  // Цонх нээлттэй байхад гарсан: хадгалахгүй
  await p.signOut();
  assert.deepEqual([await mode(), p.text('#csNow')], ['on', '']);
});

test('эмчийн хаяг: баталгаажсан эсэх нь талбарынхаа доор; өөрчилмөгц, буруу бичмэгц хэлнэ; давхар хаягийг сервер аль талбар болохыг зааж буцаана', async (t) => {
  const e = await world({ seen: [DOC1_MAIL] });
  const p = await admin(t, e);
  const field = (doc) => `#cs-doc-${doc.id}`;
  const state = (doc) => [p.text(`${field(doc)}-state`), p.$(`${field(doc)}-state`).dataset.state];
  assert.deepEqual(state(DOC1), ['✓ Баталгаажсан', 'ok']);
  assert.match(state(DOC2).join('|'), /^Эмчийг хүлээж байна: .*\|wait$/);
  assert.equal(p.$(field(DOC1)).getAttribute('aria-describedby'), `cs-doc-${DOC1.id}-state`);
  // Өөр хаяг бичмэгц ногоон алга; буцааж бичвэл (том үсгээр ч) буцаж ирнэ; буруу бичсэн домэйныг хэлнэ; хоосолбол чимээгүй
  p.type(field(DOC1), 'shine.emch@example.org');
  assert.match(state(DOC1).join('|'), /^Хадгалсны дараа эмч .*баталгаажуулна\.\|wait$/);
  p.type(field(DOC1), ` ${DOC1_MAIL.toUpperCase()} `);
  assert.deepEqual(state(DOC1), ['✓ Баталгаажсан', 'ok']);
  p.type(field(DOC1), 'emch@gmail.con');
  assert.deepEqual(state(DOC1), ['emch@gmail.com биш үү? Хаягийг дахин шалгана уу.', 'wait']);
  p.type(field(DOC1), '');
  assert.deepEqual([state(DOC1)[0], p.$(`${field(DOC1)}-state`).hidden], ['', true]);
  p.type(field(DOC1), DOC1_MAIL);
  // Нэг хаяг хоёр эмчид: нэг нь нөгөөгийнхөө үйлчлүүлэгчийг харна
  p.type(field(DOC2), DOC1_MAIL);
  await p.submit('#csSettingsForm');
  assert.match(p.text('#csSetErr'), /Энэ хаягийг өөр эмчид бичсэн байна/);
  assert.deepEqual([p.$(field(DOC2)).getAttribute('aria-invalid'), p.$(field(DOC1)).getAttribute('aria-invalid')], ['true', null]);
  assert.equal((await e.store.settings(true)).doctors.find((d) => d.id === DOC2.id).email, DOC2_MAIL);
});

test('эмчид нэвтрэх захидал: товч нь зөвхөн хадгалсан, баталгаажаагүй хаягт; хаягийг нэрлэж асуугаад илгээнэ; хадгалаагүй засвар хэвээр; хэзээ илгээснийг хэлнэ', async (t) => {
  const e = await world({ photos: true, seen: [DOC1_MAIL] });
  const p = await admin(t, e);
  const field = (doc) => `#cs-doc-${doc.id}`;
  const button = (doc) => `${field(doc)}-signin`;
  const label = (doc) => (p.$(button(doc)).hidden ? '' : p.text(button(doc)));
  const before = e.g.mails.length;
  const got = () => e.g.mails.slice(before).map((m) => m.to);
  assert.deepEqual([label(DOC1), label(DOC2), p.$(button(DOC2)).getAttribute('aria-label')], ['', 'Нэвтрэх захидал илгээх', `${DOC2.name}: Нэвтрэх захидал илгээх`]);
  // Хадгалаагүй, буруу бичсэн байж болзошгүй, хоосон хаягт товч алга; буцааж бичихэд гарч ирнэ
  for (const v of ['shine.emch@example.org', 'emch@gmail.con', '']) { p.type(field(DOC2), v); assert.equal(label(DOC2), '', v); }
  p.type(field(DOC2), ` ${DOC2_MAIL.toUpperCase()} `);
  assert.equal(label(DOC2), 'Нэвтрэх захидал илгээх');
  e.setSettings({ doctors: [{ ...DOC1, email: DOC1_MAIL }, { ...DOC2, email: 'emch@gmail.con' }] });
  const typo = await admin(t, e);
  assert.deepEqual([typo.text(`${field(DOC2)}-state`), typo.$(button(DOC2)).hidden], ['emch@gmail.com биш үү? Хаягийг дахин шалгана уу.', true]);
  e.setSettings({});
  // Болих → юу ч явахгүй
  await p.click(button(DOC2));
  assert.deepEqual([p.dialog(), p.text('#dlgBody').includes(`${DOC2_MAIL} хаяг руу`)], [`${DOC2.name} эмчид захидал илгээх үү?`, true]);
  for (const where of ['#csPreview summary', '[data-cs-mail="signin"]']) assert.ok(p.text('#dlgBody').includes(`«${p.text(where)}»`), 'загварыг хаанаас үзэхийг хуудсан дээрх нэрээр нь');
  await p.answer('cancel');
  assert.deepEqual([p.count('signin-mail'), got()], [0, []]);
  // Илгээх зуур маягт түгжээтэй, хоёр дахь даралт хүлээж авахгүй; бичээд хадгалаагүй бусад засвар үлдэнэ
  p.type('#cs-notice-h', '5');
  const wait = gate();
  p.hold = (b) => { if (b.action !== 'signin-mail') return null; if (p.$('#csSetBody').inert) p.$(button(DOC2)).blur(); return wait.wait; };   // хөтөч түгжигдсэн хэсгээс фокусыг авдаг
  await p.click(button(DOC2));
  await p.answer('ok');
  assert.deepEqual([p.$('#csSetBody').inert, p.$('#csSetSave').disabled, p.said()], [true, true, 'Захидал илгээж байна…']);
  p.$(button(DOC2)).click();
  await flush();
  assert.equal(p.dialog(), '');
  p.hold = null;
  wait.open();
  await flush();
  assert.deepEqual([got(), p.calls.filter((c) => c.action === 'signin-mail')], [[DOC2_MAIL], [{ action: 'signin-mail', id: DOC2.id, email: DOC2_MAIL }]]);
  assert.deepEqual([p.said(), p.$('#csSetBody').inert, p.$('#cs-notice-h').value, p.focus()], [`${DOC2.name}: захидлыг ${DOC2_MAIL} хаяг руу илгээлээ`, false, '5', button(DOC2).slice(1)]);
  assert.ok(p.$('[data-nav="consult"]').classList.contains('has-dirty'), 'хадгалаагүй засвар хэвээр');
  assert.deepEqual([label(DOC2), /^Захидал илгээсэн: \d{4}-\d{2}-\d{2} \d{2}:\d{2}\. Эмчийг хүлээж байна: /.test(p.text(`${field(DOC2)}-state`))], ['Захидлыг дахин илгээх', true]);
  // Хуудсыг дахин нээхэд ч мэдэгдэнэ; эмч нэвтэрсний дараа товч алга
  const again = await admin(t, e);
  assert.match(again.text(`${field(DOC2)}-state`), /^Захидал илгээсэн: /);
  await e.see(DOC2_MAIL, 'list');
  const done = await admin(t, e);
  assert.deepEqual([done.text(`${field(DOC2)}-state`), done.$(button(DOC2)).hidden], ['✓ Баталгаажсан', true]);
  // Хуучирсан хуудас: эмч аль хэдийн нэвтэрсэн → илгээхгүй, шалтгааныг хэлнэ
  await again.click(button(DOC2));
  await again.answer('ok');
  assert.match(again.said(), /^Захидал илгээгээгүй: .*«Дахин ачаалах» дарж шалгана уу\.$/);
  assert.equal(got().length, 1);
});

test('эмчид нэвтрэх захидал: хариу ирээгүй бол «илгээгдсэн эсэх тодорхойгүй» гэнэ; асууж байхад, илгээж байхад гарсан бол дараагийн хүнд юу ч харагдахгүй', async (t) => {
  const e = await world({ seen: [] });
  const p = await admin(t, e);
  const button = `#cs-doc-${DOC1.id}-signin`;
  p.hold = (b) => (b.action === 'signin-mail' ? new TypeError('offline') : null);
  await p.click(button);
  await p.answer('ok');
  assert.match(p.said(), /Захидал илгээгдсэн эсэх тодорхойгүй\. Эмчээс асуугаад, ирээгүй бол дахин илгээнэ үү\.$/);
  assert.deepEqual([p.$('#csSetBody').inert, p.focus(), p.text(button)], [false, button.slice(1), 'Нэвтрэх захидал илгээх']);
  // Google холбогдоогүй бол шалтгааныг нь
  p.hold = null;
  e.g.failNext.push({ match: (u) => u.includes('oauth2.googleapis.com/token'), status: 400, body: { error: 'invalid_grant' } });
  await p.click(button);
  await p.answer('ok');
  assert.ok(!/тодорхойгүй/.test(p.said()) && /[Хх]олбо/.test(p.said()), p.said());
  // Асууж байх хооронд маягт дахин уншигдсан (хаяг нь өөрчлөгдсөн байж болно), эсвэл гарсан: илгээхгүй
  const n = p.count('signin-mail');
  await e.connect();
  await p.click('#csReload');
  await p.click(button);
  p.$('#csSetRetry').click();
  await flush();
  await p.answer('ok');
  assert.deepEqual([p.count('signin-mail'), p.dialog()], [n, '']);
  await p.click(button);
  await p.signOut();
  assert.deepEqual([p.count('signin-mail'), p.$(button)], [n, null]);
  await p.signIn();
  const wait = gate();
  p.hold = (b) => (b.action === 'signin-mail' ? wait.wait : null);
  await p.click(button);
  await p.answer('ok');
  await p.signOut();
  const said = p.said();
  wait.open();
  await flush();
  assert.deepEqual([p.said(), p.$('#csDoctors').textContent], [said, '']);
});

test('ажлаас гарсан эмч: эрх нь хэвээр байгааг хэлнэ, «Хаягийг хасах» дарж хадгалахад жагсаалтаас ч арилна', async (t) => {
  const e = await world();
  const p = await admin(t, e);
  assert.equal(p.$('[data-drop]'), null);
  e.fub.state.doctors = [DOC1];
  await p.click('#csReload');
  const mail = `#cs-doc-${DOC2.id}`;
  assert.match(p.text(`${mail}-state`), /онлайн үзлэг авахаа больсон ч .*нээх эрхтэй хэвээр/);
  assert.equal(p.$('#csDoctorsNote').hidden, true, 'үлдсэн эмч бүрэн');
  await p.click('[data-drop]');
  assert.deepEqual([p.$(mail).value, p.focus(), p.$('[data-drop]').hidden, p.$('[data-nav="consult"]').classList.contains('has-dirty')], ['', `cs-doc-${DOC2.id}`, true, true]);
  await p.submit('#csSettingsForm');
  assert.deepEqual([p.text('#csSetStatus'), p.$(mail), (await e.store.settings(true)).doctors.map((d) => d.id)], ['Хадгалагдлаа.', null, [DOC1.id]]);
});

test('«Шийдэх»: тоо нь нэвтэрмэгц цэсэнд гарна; таб нь зөвхөн шийдэх зүйлтэйг; «Шийдсэн» гэвэл тооноос хасагдаж мөр нь үлдэнэ; шинэ зүйл гарвал дахин тоологдоно', async (t) => {
  const e = await world();
  e.fub.set(bid(1), { status: 'cancelled' });                    // төлсөн үзлэгийг UB Beauty-д цуцалсан
  await e.pass(20 * MIN);
  const p = await admin(t, e, { rows: 0, hash: '#/bookings' });
  assert.deepEqual([p.sum(), p.calls.map((c) => c.action)], [[1, 'Шийдэх (1)'], ['alerts']], 'цэс рүү ороогүй: зөвхөн тоог уншина');
  await p.go('#/consult');
  assert.deepEqual([p.rows().length, p.sum(), p.count('alerts')], [2, [1, 'Шийдэх (1)'], 1], 'жагсаалт тоотойгоо ирнэ');
  assert.ok(p.$('[data-cs-when="alert"]').classList.contains('has-n'));
  await p.tab('alert');
  assert.deepEqual([p.rows(), p.meta(), p.$('[data-cs-when="alert"]').getAttribute('aria-pressed')], [[bid(1)], '1 үзлэг. Шинэчилсэн 10:25.', 'true']);
  assert.match(p.text(p.row(1).querySelector('.cs-flags .is-urgent')), /^Төлбөрөө төлсөн үзлэг цуцлагдсан/);
  await p.open(1);
  await p.act('ack');
  assert.deepEqual([p.note(), p.focus(), p.sum()], [['Шийдсэн гэж тэмдэглэлээ. Өөр зүйл гарвал дахин мэдэгдэнэ.', 'ok'], 'open', [0, 'Шийдэх']]);
  assert.match(p.text(p.row(1).querySelector('.cs-flags')), /^Шийдсэн\. Төлбөрөө төлсөн үзлэг цуцлагдсан/);
  assert.deepEqual([p.row(1).classList.contains('is-urgent'), p.$('#csVisitDetail [data-act="ack"]'), p.opened()], [false, null, bid(1)]);
  await p.click('#csReload');
  assert.deepEqual([p.rows(), p.opened(), p.meta()], [[], '', 'Шийдэх зүйл алга. Шинэчилсэн 10:25.']);
  // Өөр үзлэгт шинэ зүйл: 5 минут тутмын тоо өөрөө шинэчлэгдэнэ, жагсаалт хөдлөхгүй
  e.fub.rows.delete(bid(2));
  await e.pass(HOUR);
  await p.beat();
  assert.deepEqual([p.sum(), p.rows()], [[1, 'Шийдэх (1)'], []]);
  // Хоцорч ирсэн хуучин тоо шинийг дарахгүй
  let release;
  p.hold = (body) => (body.action === 'alerts' ? new Promise((ok) => { release = ok; }) : null);
  await p.beat();
  p.hold = null;
  await p.click('#csReload');
  await p.open(2);
  await p.act('ack');
  assert.deepEqual(p.sum(), [0, 'Шийдэх']);
  release();
  await flush();
  assert.deepEqual(p.sum(), [0, 'Шийдэх']);
  await p.signOut();
  assert.deepEqual(p.sum(), [0, 'Шийдэх']);
});

test('«Шийдсэн» дарах хооронд өөр зүйл нэмэгдсэн: хараагүй нь тоонд үлдэж, улаанаар гарч, шинэ зүйл байгааг хэлнэ; дахин дарахад тэр нь ч шийдэгдэнэ', async (t) => {
  const e = await world();
  e.fub.rows.delete(bid(1));
  await e.pass(20 * MIN);
  const p = await admin(t, e);
  await p.open(1);
  const red = () => [...p.row(1).querySelectorAll('.cs-flags .is-urgent')].map((x) => p.text(x).slice(0, 28));
  assert.deepEqual([red().length, p.sum()], [1, [1, 'Шийдэх (1)']]);
  e.fub.book(bid(1), { startMs: T0 + 2 * DAY, status: 'cancelled', pay: 'paid' });
  await e.pass(35 * MIN);
  await p.act('ack');
  assert.deepEqual([p.calls.at(-1).codes ?? p.calls.findLast((c) => c.action === 'visit-ack').codes, p.note()[1], p.sum()], [['missing'], 'err', [1, 'Шийдэх (1)']]);
  assert.match(p.note()[0], /ӨӨР зүйл нэмэгдсэн/);
  assert.deepEqual(red(), ['Төлбөрөө төлсөн үзлэг цуцлаг']);
  await p.act('ack');
  assert.deepEqual([p.note()[1], red(), p.sum()], ['ok', [], [0, 'Шийдэх']]);
});

test('бүртгэлгүй орсон үзлэг: «Шийдэх»-д нэр, утастай; и-мэйлээр бүртгэхэд урилга явж ердийн үзлэг болно; хасахад юу ч илгээхгүй; хоёуланг нь асууж байж', async (t) => {
  const e = await world({ photos: true, settings: { mode: 'on' } });
  e.stray(bid(5), { startMs: T0 + 2 * DAY, phone: '77001122' });
  e.stray(bid(6), { startMs: T0 + 5 * HOUR, phone: '77001133', doctor: DOC2 });
  await e.pass(30 * MIN);
  const p = await admin(t, e);
  assert.deepEqual(p.sum(), [2, 'Шийдэх (2)']);
  await p.tab('alert');
  assert.deepEqual([p.rows(), p.badges(5), p.text(p.row(5).querySelector('.cs-visit__who'))], [[bid(6), bid(5)], ['Бүртгэлгүй'], `Б.Болд${DOC1.name}`]);
  assert.match(p.text(p.row(5).querySelector('.cs-flags .is-urgent')), /^БҮРТГЭЛГҮЙ ҮЗЛЭГ/);
  await p.open(5);
  assert.deepEqual([p.count('visit'), p.fact('Утас'), p.$('#csVisitDetail a').getAttribute('href')], [0, '77001122', 'tel:+97677001122']);
  // Буруу хаяг: сервер рүү явахгүй. Түгээмэл алдааг цонхонд асууна. «Болих»: бичсэн нь хэвээр
  p.type('#cs-visit-email', 'buruu');
  await p.submit('.cs-edit');
  assert.deepEqual([p.dialog(), p.note()[1], p.$('#cs-visit-email').getAttribute('aria-invalid')], ['', 'err', 'true']);
  p.type('#cs-visit-email', 'bold@gmail.con');
  await p.submit('.cs-edit');
  assert.deepEqual([p.dialog(), /АНХААР: bold@gmail\.com биш үү\?/.test(p.text('#dlgBody'))], ['Энэ үзлэгийг бүртгэх үү?', true]);
  await p.answer('cancel');
  assert.deepEqual([p.count('unlinked-adopt'), p.$('#cs-visit-email').value], [0, 'bold@gmail.con']);
  // Бичсэн хаягаа хадгалаагүй байхад өөр мөр рүү: асууна
  await p.open(6);
  assert.equal(p.dialog(), 'Бичсэн и-мэйл хаягийг хаях уу?');
  await p.answer('cancel');
  const mails = (to) => e.g.mails.filter((m) => m.to === to).length;
  p.type('#cs-visit-email', 'shine@example.org');
  await p.submit('.cs-edit');
  assert.equal(p.text('#dlgBody'), 'Урилга, асуумж shine@example.org хаяг руу очно.');
  await p.answer('ok');
  assert.deepEqual([p.note(), p.focus()], [['Бүртгэлээ. Урилгыг shine@example.org хаяг руу илгээлээ.', 'ok'], 'check']);
  assert.deepEqual([p.badges(5), p.fact('И-мэйл'), p.sum(), mails('shine@example.org'), p.$('.cs-consent')], [['Баталгаажсан', 'Урилга илгээсэн', 'Асуумж хүлээж буй'], 'shine@example.org', [1, 'Шийдэх (1)'], 1, null]);
  // Хасах
  const all = e.g.mails.length;
  await p.open(6);
  await p.act('lost-done');
  assert.deepEqual([p.dialog(), /урилга, асуумж илгээхгүй/.test(p.text('#dlgBody'))], ['Жагсаалтаас хасах уу?', true]);
  await p.answer('cancel');
  assert.equal(p.count('unlinked-done'), 0);
  await p.act('lost-done');
  await p.answer('ok');
  assert.deepEqual([p.rows(), p.said(), p.focus(), p.sum(), e.g.mails.length, e.doc(bid(6))], [[], 'Жагсаалтаас хаслаа.', 'csVisitsH', [0, 'Шийдэх'], all, null]);
  await e.pass(2 * HOUR);
  assert.deepEqual(await e.unlinked.list(), [], 'дахин гарч ирэхгүй');
});

test('«Туршилт» горим: хуучин журмаар захиалсан үзлэг «Ирэх»-ийн эхэнд — улаан биш, тоонд орохгүй; цонх нь хэнд юу очихыг нэрлэнэ; бүртгэхэд зөвхөн урилга явж ердийн үзлэг болно; хасахад юу ч явахгүй', async (t) => {
  const e = await world({ photos: true, seen: [DOC1_MAIL] });                  // хоёр дахь эмч хаягаа баталгаажуулаагүй
  e.stray(bid(5), { startMs: T0 + 2 * DAY + HOUR, phone: '77001122' });
  e.stray(bid(6), { startMs: T0 + 4 * DAY, phone: '77001133', doctor: DOC2 });
  await e.pass(30 * MIN);
  const p = await admin(t, e, { rows: 4 });
  assert.deepEqual([p.sum(), p.rows(), p.badges(5), p.text(p.row(5).querySelector('.cs-visit__who'))], [[0, 'Шийдэх'], [bid(5), bid(6), bid(1), bid(2)], ['Урилга яваагүй'], `Б.Болд${DOC1.name}`]);
  assert.match(p.text(p.row(5).querySelector('.cs-flags li')), /^Сайтаас захиалж төлсөн онлайн үзлэг\. И-мэйл хаяг нь манайд алга тул урилга яваагүй\./);
  assert.deepEqual([p.row(5).classList.contains('is-urgent'), p.row(5).querySelector('.is-urgent'), p.$('.badge[data-ub="err"]')], [false, null, null]);
  await p.open(5);
  assert.deepEqual([p.count('visit'), p.fact('Утас'), p.fact('Эмч')], [0, '77001122', `${DOC1.name} · урилга эмчид мөн очно`]);
  assert.match(p.text('#csVisitDetail .hint'), /Бүртгэмэгц Google Meet холбоостой урилга өөрөө очно\. Асуумж явахгүй\.$/);
  assert.equal(p.text('#csVisitDetail [data-act="lost-done"]'), 'Жагсаалтаас хасах');
  // Цонх: хэнд юу очихыг нэрлэнэ. «Болих»: юу ч явахгүй
  p.type('#cs-visit-email', 'shine@example.org');
  await p.submit('.cs-edit');
  assert.deepEqual([p.dialog(), p.$$('#dlgBody p').map((x) => p.text(x))], ['Бүртгэж, урилга илгээх үү?', ['Google Meet холбоостой урилга shine@example.org хаяг руу очно. Асуумж явахгүй.', `Эмчид (${DOC1.name}) мөн урилга очно.`]]);
  await p.answer('cancel');
  assert.deepEqual([p.count('unlinked-adopt'), e.g.mails.filter((m) => m.to === 'shine@example.org').length], [0, 0]);
  await p.submit('.cs-edit');
  await p.answer('ok');
  assert.deepEqual([p.note(), p.focus()], [['Бүртгэлээ. Урилгыг shine@example.org хаяг руу илгээлээ.', 'ok'], 'check']);
  assert.deepEqual(p.calls.find((c) => c.action === 'unlinked-adopt'), { action: 'unlinked-adopt', id: bid(5), email: 'shine@example.org', plain: true }, 'цонхонд амласнаа (асуумж явахгүй) хамт илгээнэ');
  // Ердийн үзлэг болсон: асуумжийн тэмдэг, холбоосгүй; жинхэнэ үзлэг тул «Туршилт» гэсэн тэмдэггүй
  assert.deepEqual([p.badges(5), p.fact('И-мэйл'), p.fact('Асуумж'), p.sum()], [['Баталгаажсан', 'Урилга илгээсэн'], 'shine@example.org', 'Явуулаагүй (онлайн үзлэг нээгдээгүй үед гараар бүртгэсэн)', [0, 'Шийдэх']]);
  const sent = e.g.mails.filter((m) => m.to === 'shine@example.org').map((m) => e.g.mailParts(m.mime)['text/plain']);
  assert.deepEqual([sent.length, /асуумж/i.test(sent[0]), sent[0].includes('meet.google.com'), e.g.mails.filter((m) => m.to === DOC1_MAIL).length], [1, false, true, 2]);
  // Эмч нь хаягаа баталгаажуулаагүй: мөр, цонх хоёулаа урьдчилж хэлнэ
  await p.open(6);
  assert.equal(p.fact('Эмч'), `${DOC2.name} · хаягаа баталгаажуулаагүй тул урилга ЭМЧИД ОЧИХГҮЙ`);
  p.type('#cs-visit-email', 'oor@example.org');
  await p.submit('.cs-edit');
  assert.match(p.text(p.$$('#dlgBody p')[1]), /^АНХААР: эмч \(Зохиомол эмч Хоёр\) хаягаа баталгаажуулаагүй тул урилга ЭМЧИД ОЧИХГҮЙ\./);
  await p.answer('cancel');
  // Хасах: асууж байж; хэнд ч юу ч явахгүй, дахин гарч ирэхгүй
  const all = e.g.mails.length;
  await p.act('lost-done');
  assert.deepEqual([p.dialog(), p.$$('#dlgBody p').map((x) => p.text(x))], ['Жагсаалтаас хасах уу?', ['Хасвал энэ үзлэг энд дахин гарахгүй, буцааж гаргах боломжгүй. Систем урилга илгээхгүй.', 'UB Beauty дахь захиалга, төлбөр хэвээр үлдэнэ.']]);
  await p.answer('ok');
  assert.deepEqual(p.calls.find((c) => c.action === 'unlinked-done'), { action: 'unlinked-done', id: bid(6), pilot: true });
  assert.deepEqual([p.rows(), p.said(), p.sum(), e.g.mails.length, e.doc(bid(6))], [[bid(1), bid(5), bid(2)], 'Жагсаалтаас хаслаа.', [0, 'Шийдэх'], all, null]);
  await e.pass(2 * HOUR);
  await p.click('#csReload');
  assert.deepEqual([p.rows(), await e.pilot.list()], [[bid(1), bid(5), bid(2)], []]);
  // UB Beauty уншигдахгүй үеийн мөр: хэн болох нь, урилга хэнд очих нь мэдэгдэхгүй → бүртгэх маягт, хасах товчгүй; уншигдмагц буцаж гарна
  e.stray(bid(8), { startMs: e.now() + 72 * HOUR, phone: '77001188' });
  await e.pass(HOUR);
  e.fub.state.fail = { status: 500, body: 'x' };
  await p.click('#csReload');
  await p.open(8);
  assert.deepEqual([p.badges(8), p.$('#cs-visit-email'), p.$('#csVisitDetail [data-act="lost-done"]'), p.text('#csVisitDetail .hint')],
    [['Урилга яваагүй'], null, null, 'UB Beauty-ээс уншиж чадсангүй. Түр хүлээгээд хуудасны дээд талын «Дахин ачаалах» дарна уу.']);
  e.fub.state.fail = null;
  await p.click('#csReload');
  assert.deepEqual([p.fact('Утас'), Boolean(p.$('#cs-visit-email'))], ['77001188', true]);
  // Горим энэ хооронд солигдсон (өөр цонхноос «Нээлттэй» болгосон): цонхонд «Асуумж явахгүй» гэж амласан тул сервер юу ч бүртгэхгүй
  e.setSettings({ mode: 'on', alertEmail: 'resepshn@example.org' });
  p.type('#cs-visit-email', 'shine2@example.org');
  await p.submit('.cs-edit');
  await p.answer('ok');
  assert.match(p.said(), /^Энэ хооронд «Онлайн үзлэг»-ийн горим өөрчлөгдсөн тул юу ч бүртгээгүй, илгээгээгүй\./);
  assert.deepEqual([e.doc(bid(8)), e.g.mails.filter((m) => m.to === 'shine2@example.org').length], [null, 0]);
});

test('бүртгэлгүй үзлэг: цаг нь өнгөрсөн бол бүртгэх маягтгүй; өөр цонхноос шийдсэн, UB Beauty-д цуцлагдсан, UB Beauty уншигдахгүй үед үнэнээр нь хэлнэ', async (t) => {
  const e = await world({ photos: true, settings: { mode: 'on' } });
  for (const [n, hours] of [[5, 2], [6, 30], [7, 40]]) e.stray(bid(n), { startMs: T0 + hours * HOUR, phone: `7700110${n}` });
  await e.pass(3 * HOUR);
  const p = await admin(t, e);
  await p.tab('alert');
  assert.deepEqual(p.rows(), [bid(5), bid(6), bid(7)]);
  await p.open(5);
  assert.deepEqual([p.$('#cs-visit-email'), /Цаг нь өнгөрсөн тул урилга илгээх боломжгүй/.test(p.text('#csVisitDetail')), p.$$('#csVisitDetail button').length], [null, true, 1]);
  // UB Beauty яг одоо уншигдахгүй: юу ч бүртгэхгүй, бичсэн хаяг үлдэнэ
  await p.open(6);
  p.type('#cs-visit-email', 'shine@example.org');
  e.fub.state.fail = { status: 500, body: 'x' };
  await p.submit('.cs-edit');
  await p.answer('ok');
  assert.match(p.note().join('|'), /^UB Beauty-ээс уншиж чадсангүй\..*\|err$/);
  assert.deepEqual([p.$('#cs-visit-email').value, p.focus(), e.doc(bid(6))], ['shine@example.org', 'cs-visit-email', null]);
  e.fub.state.fail = null;
  // Өөр цонхноос хасчихсан
  await e.unlinked.drop([bid(6)]);
  await p.submit('.cs-edit');
  await p.answer('ok');
  assert.match(p.note()[0], /өөр цонхноос бүртгэсэн эсвэл хассан байж болзошгүй/);
  // Энэ хооронд UB Beauty-д цуцалж, мөнгийг нь буцаасан: жагсаалт, тоо хоёулаа шууд цэвэрлэгдэнэ
  e.fub.set(bid(7), { status: 'cancelled', pay: 'refunded' });
  await p.click('#csReload');
  assert.deepEqual([p.rows(), p.sum(), p.opened()], [[bid(5)], [1, 'Шийдэх (1)'], '']);
});

test('цаг нь чөлөөлөгдсөний дараа төлсөн, бүртгэлгүй: буцаалтын мөр, утас; бүртгэх маягтгүй; хасахын өмнө төлбөрийг шийдсэн эсэхийг асууна', async (t) => {
  const e = await world({ photos: true, settings: { mode: 'on' } });
  e.stray(bid(5), { startMs: T0 + 3 * DAY, status: 'cancelled', pay: 'refund_required', phone: '77001105' });
  e.stray(bid(6), { startMs: T0 + 4 * DAY, status: 'pending_confirmation', pay: 'paid' });
  e.stray(bid(7), { startMs: T0 + 5 * DAY, status: 'cancelled', pay: 'paid', phone: '77001107' });
  await e.pass(30 * MIN);
  const p = await admin(t, e);
  await p.tab('alert');
  assert.deepEqual([p.rows(), p.badges(5), p.badges(6), p.badges(7)], [[bid(5), bid(6), bid(7)], ['Оройтож төлсөн'], ['Бүртгэлгүй'], ['Төлсөн, цуцлагдсан']]);
  // Төлсний дараа эмнэлэг цуцалсан, бүртгэлгүй: мөнгө нь эмнэлэгт байгаа тул алга болохгүй, бүртгэх маягтгүй
  await p.open(7);
  assert.deepEqual([p.fact('Утас'), p.$('#cs-visit-email'), p.$$('#csVisitDetail .hint').length], ['77001107', null, 0]);
  await p.act('lost-done');
  assert.equal(p.text('#dlgBody'), 'Үйлчлүүлэгчтэй холбогдож, төлбөрийг нь шийдсэн бол л хасна уу.');
  await p.answer('ok');
  assert.deepEqual(p.rows(), [bid(5), bid(6)]);
  assert.match(p.text(p.row(5).querySelector('.cs-flags .is-urgent')), /буцаалт/i);
  await p.open(5);
  assert.deepEqual([p.fact('Утас'), p.$('#cs-visit-email'), p.$$('#csVisitDetail .hint').length], ['77001105', null, 0]);
  await p.act('lost-done');
  assert.deepEqual([p.dialog(), p.text('#dlgBody')], ['Жагсаалтаас хасах уу?', 'Үйлчлүүлэгчтэй холбогдож, төлбөрийг нь шийдсэн бол л хасна уу.']);
  await p.answer('ok');
  assert.deepEqual([p.rows(), p.said()], [[bid(6)], 'Жагсаалтаас хаслаа.']);
  // Төлсөн ч UB Beauty-д баталгаажаагүйг бүртгэсэн: урилга яваагүйг, юу хийхийг хэлнэ
  const sent = e.g.changes.length;
  await p.open(6);
  p.type('#cs-visit-email', 'shine@example.org');
  await p.submit('.cs-edit');
  await p.answer('ok');
  assert.deepEqual([p.note(), e.g.changes.length], [['Бүртгэлээ. UB Beauty-д захиалгыг баталгаажуулна уу: түүний дараа урилга өөрөө очно.', ''], sent]);
});

test('төлбөргүй баталгаажсан үзлэг: урилга хүлээгдэж байгааг хэлнэ; «Урилга илгээх» нь төлбөр бүртгэгдээгүйг сануулж асууна', async (t) => {
  const e = await world();
  e.fub.set(bid(2), { status: 'confirmed', pay: null });
  await e.pass(20 * MIN);
  const p = await admin(t, e);
  assert.match(p.text(p.row(2).querySelector('.cs-flags .is-urgent')), /^УРИЛГА ЯВААГҮЙ: цаг баталгаажсан ч төлбөр бүртгэгдээгүй/);
  await p.open(2);
  await p.act('check');
  assert.deepEqual(p.note(), ['UB Beauty-ээс шалгалаа: төлбөр бүртгэгдээгүй хэвээр тул урилга хүлээгдэж байна.', '']);
  assert.equal(p.text('#csVisitDetail [data-act="resend"]'), 'Урилга илгээх');
  await p.act('resend');
  assert.deepEqual([p.dialog(), /Төлбөрийг нь шалгасан, эсвэл төлбөргүй үзэхээр тохирсон бол л/.test(p.text('#dlgBody'))], ['Төлбөр бүртгэгдээгүй ч урилга илгээх үү?', true]);
  assert.equal(e.live().length, 1);
  await p.answer('ok');
  assert.deepEqual([p.note(), e.live().length, p.sum()], [[`Урилгыг saraa@example.com, ${DOC2_MAIL} хаяг руу илгээлээ.`, 'ok'], 2, [0, 'Шийдэх']]);
  assert.equal(p.text('#csVisitDetail [data-act="resend"]'), 'Урилга дахин илгээх');
});

test('өнгөрсөн жагсаалт: 50-аас цааш ачаална, давхардахгүй, фокус шинэ мөрөнд; ачаалсан жагсаалтыг автоматаар хураахгүй; уншигдахгүй бол байгаа нь үлдэнэ', async (t) => {
  const e = await world();
  const total = PAST_LIMIT + 8;
  for (let i = 1; i <= total; i += 1) {
    const startMs = T0 - (i === PAST_LIMIT + 1 ? PAST_LIMIT : i) * HOUR;         // зааг дээрх хоёр нь яг нэг цагт
    const { id, ...data } = readConsult(bid(100 + i), { state: 'booked', lastName: 'Зохиомол', firstName: `Хүн${i}`, email: `hun${i}@example.com`, startMs, endMs: startMs + 20 * MIN, createdAt: T0 - 90 * DAY, bookedAt: T0 - 90 * DAY, doneAt: startMs + 20 * MIN });
    await e.store.create(id, data);
  }
  const p = await admin(t, e);
  assert.equal(p.$('#csVisitsMore').hidden, true);
  await p.tab('past');
  assert.deepEqual([p.rows().length, p.meta(), p.$('#csVisitsMore').hidden], [PAST_LIMIT, `Сүүлийн ${PAST_LIMIT} үзлэг. Шинэчилсэн 10:05.`, false]);
  p.hold = (b) => (b.before ? new TypeError('offline') : null);
  await p.click('#csVisitsMore');
  assert.match(p.meta(), /^Үргэлжлэлийг уншиж чадсангүй\. Сүлжээний алдаа/);
  assert.deepEqual([p.rows().length, p.$('#csVisitsMore').disabled, p.focus()], [PAST_LIMIT, false, 'csVisitsMore']);
  p.hold = null;
  await p.click('#csVisitsMore');
  const rows = p.rows();
  assert.deepEqual([rows.length, new Set(rows).size, p.meta(), p.$('#csVisitsMore').hidden], [total, total, `${total} үзлэг. Шинэчилсэн 10:05.`, true]);
  assert.equal(p.$('#csVisits :focus').closest('[data-id]').dataset.id, rows[PAST_LIMIT]);
  // Буцаж ирэхэд ачаалсан жагсаалт хэвээр; «Дахин ачаалах» эхнээс нь
  e.clock.t += 10 * MIN;
  await p.look(false);
  await p.look(true);
  assert.equal(p.rows().length, total);
  await p.click('#csReload');
  assert.deepEqual([p.rows().length, p.$('#csVisitsMore').hidden], [PAST_LIMIT, false]);
  // Дараагийн хэсгийг уншиж байх хооронд өөр товч дарсан: үр дүн нь харагдаж, нээсэн үзлэг хаагдахгүй
  await p.open(101);
  const g = gate();
  p.hold = (b) => (b.before ? g.wait : null);
  p.$('#csVisitsMore').click();
  await flush();
  await p.act('check');
  p.hold = null;
  g.open();
  await flush();
  assert.deepEqual([p.opened(), p.note()[1] !== '', p.rows().length, p.$('#csVisitsMore').disabled], [bid(101), true, PAST_LIMIT, false]);
  await p.tab('ahead');
  assert.equal(p.$('#csVisitsMore').hidden, true);
});

test('хуудас удаан нээлттэй: буцаж ирэхэд жагсаалт, цагаар нь тоо шинэчлэгдэнэ; далд таб, бичиж байгаа хаяг, гарсны дараа уншихгүй', async (t) => {
  const e = await world();
  const p = await admin(t, e);
  const reads = () => [p.count('visits'), p.count('alerts')];
  const [v, a] = reads();
  assert.deepEqual(p.every.map((x) => x.ms), [5 * MIN]);
  // 1 минут болоогүй: уншихгүй
  await p.look(false);
  await p.beat();
  await p.look(true);
  assert.deepEqual(reads(), [v, a], 'далд байхад ч уншихгүй');
  await p.beat();
  assert.deepEqual(reads(), [v, a + 1]);
  // Далд байх хооронд төлбөр нь орсон
  e.fub.pay(bid(2));
  await p.look(false);
  await e.pass(10 * MIN);
  assert.equal(p.badges(2)[0], 'Төлбөр хүлээж буй');
  await p.look(true);
  assert.deepEqual([p.badges(2)[0], reads()], ['Баталгаажсан', [v + 1, a + 1]], 'жагсаалт тоотойгоо ирсэн тул тоог тусад нь уншихгүй');
  // И-мэйл засаж байхад жагсаалтыг хөндөхгүй, тоог л
  await p.open(2);
  await p.act('email');
  p.type('#cs-visit-email', 'shine@example.org');
  e.clock.t += 10 * MIN;
  await p.look(true);
  assert.deepEqual([reads(), p.$('#cs-visit-email').value], [[v + 1, a + 2], 'shine@example.org']);
  // Өөр цэсэд: зөвхөн тоо
  await p.go('#/bookings');
  e.clock.t += 10 * MIN;
  await p.look(true);
  assert.deepEqual(reads(), [v + 1, a + 3]);
  await p.signOut();
  e.clock.t += 10 * MIN;
  await p.look(true);
  await p.beat();
  assert.deepEqual(reads(), [v + 1, a + 3]);
});

test('нээлттэй атлаа Google тасарсан: сайт захиалга авахаа зогсоосныг дээд мөр, тоо хоёулаа хэлнэ; «Шийдэх зүйл алга» гэхгүй; холбомогц арилна', async (t) => {
  const e = await world({ photos: true, settings: { mode: 'on' } });
  const p = await admin(t, e);
  assert.deepEqual([p.sum(), p.$('#csBar').classList.contains('is-on'), p.$('#csBar').classList.contains('is-err')], [[0, 'Шийдэх'], true, false]);
  e.g.revokeAll('sales.skinaid@gmail.com');
  await e.pass(2 * HOUR);
  await p.beat();
  assert.match(p.text('#csBar'), /^Сайт онлайн үзлэгийн захиалгыг ТҮР ЗОГСООСОН: Google холболт ажиллахгүй байна, .*«Google холболт» хэсэгт бий/);
  assert.match(p.text('#csGoogleInfo'), /^Холболт тасарсан .*«Дахин холбох» дарна уу\.$/);
  assert.deepEqual([p.$('#csBar').classList.contains('is-err'), p.sum()], [true, [1, 'Шийдэх (1)']]);
  await p.tab('alert');
  assert.deepEqual(p.rows(), []);
  assert.match(p.meta(), /^Шийдэх үзлэг алга\. Сайт захиалга авахаа зогсоосон/);
  await e.connect();
  await e.pass(30 * MIN);
  await p.click('#csReload');
  assert.deepEqual([p.sum(), p.$('#csBar').classList.contains('is-err'), p.meta()], [[0, 'Шийдэх'], false, `Шийдэх зүйл алга. Шинэчилсэн ${p.meta().slice(-6)}`]);
  // Дахин тасарсан, энэ удаа холболтын дэлгэрэнгүй нь уншигдсангүй: зогссоныг дээд мөр хэлсэн хэвээр, дахин оролдох товчтой
  e.g.revokeAll('sales.skinaid@gmail.com');
  await e.pass(2 * HOUR);
  p.hold = (b) => (b.action === 'state' ? new TypeError('offline') : null);
  await p.beat();
  assert.match(p.text('#csBar'), /^Сайт онлайн үзлэгийн захиалгыг ТҮР ЗОГСООСОН/);
  assert.deepEqual([p.$('#csBar').classList.contains('is-err'), p.sum(), p.$('#csLoad').hidden], [true, [1, 'Шийдэх (1)'], false]);
});

test('тохиргоо хадгалсны хариу алдагдсан: «хадгалагдсан эсэх тодорхойгүй» гэж хэлнэ, дахин дарахад «өөр хүн» гэж буруутгахгүй', async (t) => {
  const e = await world();
  const p = await admin(t, e);
  p.type('#cs-notice-h', '6');
  p.hold = (b) => (b.action === 'settings-save' ? new TypeError('offline') : null);
  await p.submit('#csSettingsForm');
  assert.equal((await e.store.settings(true)).minNoticeH, 6, 'сервер хадгалсан');
  assert.match(p.text('#csSetStatus'), /^Сүлжээний алдаа гарлаа\. Тохиргоо хадгалагдсан эсэх тодорхойгүй — .*«Дахин ачаалах» дарж шалгана уу/);
  p.hold = null;
  await p.submit('#csSettingsForm');
  assert.match(p.text('#csSetStatus'), /таны өмнөх хадгалалт хариу ирээгүй ч хадгалагдсан.*энэ удаагийнх хадгалагдсангүй/);
  await p.click('#csReload');
  assert.equal(p.dialog(), 'Хадгалаагүй өөрчлөлтийг хаях уу?');
  await p.answer('ok');
  assert.deepEqual([p.$('#cs-notice-h').value, p.$('[data-nav="consult"]').classList.contains('has-dirty')], ['6', false]);
});

test('дэлгэрэнгүй: загвартай урилга яваагүй / очсон эсэх нь тодорхойгүй бол тэр чигээр нь хэлнэ, анхааруулга нь «Урилга дахин илгээх»-ээр арилна', async (t) => {
  const e = await consultEnv();
  await e.register(bid(1));
  await e.register(bid(2), { firstName: 'Сараа', email: 'saraa@example.com', phone: '88112233' }, { phone: '88112233', doctor: DOC2 });
  e.fub.pay(bid(1));
  // Эхний оролдлого, автомат давталт хоёулаа хариугүй
  for (let i = 0; i < 2; i += 1) e.g.failNext.push({ match: (u, init) => u.includes('gmail') && raw(init).includes(`To: <${GUEST.email}>`), throw: Object.assign(new Error('t'), { name: 'TimeoutError' }) });
  await e.pass(15 * MIN);
  const p = await admin(t, e);
  await p.open(2);
  assert.deepEqual([p.fact('Урилга'), p.letters()], ['', []], 'төлөөгүй: мөр гарахгүй');
  await p.open(1);
  assert.deepEqual(p.letters(), ['Үйлчлүүлэгчид: T-д илгээсэн, очсон эсэх тодорхойгүй', 'Эмчид: T-д илгээсэн']);
  assert.match(p.fact('Урилга'), /^Үйлчлүүлэгчид: /);
  assert.match(p.text(p.row(1)), /УРИЛГА ОЧСОН ЭСЭХ ТОДОРХОЙГҮЙ: хэнийх болохыг «Урилга» мөрөөс харна уу\. «Урилга дахин илгээх» дарах эсвэл утсаар лавлана уу\./);
  assert.ok(p.badges(1).includes('Урилга очсон эсэх тодорхойгүй') && !p.badges(1).includes('Урилга илгээсэн'));
  await p.act('resend');
  assert.equal(p.text('#dlgBody'), 'Бат Болд: bold@example.com хаяг руу Google Meet холбоостой урилга очно.');
  await p.answer('ok');
  assert.deepEqual(p.letters(), ['Үйлчлүүлэгчид: T-д илгээсэн', 'Эмчид: T-д илгээсэн']);
  assert.ok(!/тодорхойгүй/.test(p.text(p.row(1))));
  assert.ok(p.badges(1).includes('Урилга илгээсэн'));
});

test('«Урилга дахин илгээх»: зөвхөн ЭМЧИЙН урилга дутуу бол цонх, үр дүн нь эмчийн хаягийг нэрлэнэ, үйлчлүүлэгчид давхар захидал очихгүй', async (t) => {
  const e = await consultEnv();
  await e.register(bid(1));
  await e.register(bid(2), { firstName: 'Сараа', email: 'saraa@example.com', phone: '88112233' }, { phone: '88112233', doctor: DOC2 });
  e.fub.pay(bid(1));
  for (let i = 0; i < 2; i += 1) e.g.failNext.push({ match: (u, init) => u.includes('gmail') && raw(init).includes(`To: <${DOC1_MAIL}>`), throw: Object.assign(new Error('t'), { name: 'TimeoutError' }) });
  await e.pass(15 * MIN);
  const p = await admin(t, e);
  await p.open(1);
  assert.deepEqual(p.letters(), ['Үйлчлүүлэгчид: T-д илгээсэн', 'Эмчид: T-д илгээсэн, очсон эсэх тодорхойгүй']);
  assert.match(p.text(p.row(1)), /УРИЛГА ОЧСОН ЭСЭХ ТОДОРХОЙГҮЙ/);
  assert.ok(p.badges(1).includes('Урилга дутуу') && !p.badges(1).includes('Урилга илгээсэн'), 'үйлчлүүлэгчийнх очсон ч ногоон биш');
  const before = e.g.mails.filter((m) => m.to === GUEST.email).length;
  await p.act('resend');
  assert.equal(p.text('#dlgBody'), `Зохиомол эмч Нэг эмч: ${DOC1_MAIL} хаяг руу Google Meet холбоостой урилга очно.`);
  await p.answer('ok');
  assert.deepEqual(p.note(), [`Урилгыг ${DOC1_MAIL} хаяг руу дахин илгээлээ.`, 'ok']);
  assert.deepEqual([p.letters()[1], p.badges(1).includes('Урилга илгээсэн'), e.g.mails.filter((m) => m.to === GUEST.email).length], ['Эмчид: T-д илгээсэн', true, before]);
});

test('«Урилга дахин илгээх», хуучирсан хуудас: нэрлэсэн эмчид энэ хооронд очсон бол юу ч илгээхгүй, шинэ төлвийг харуулна', async (t) => {
  const e = await consultEnv();
  await e.register(bid(1));
  await e.register(bid(2), { firstName: 'Сараа', email: 'saraa@example.com', phone: '88112233' }, { phone: '88112233', doctor: DOC2 });
  e.fub.pay(bid(1));
  for (let i = 0; i < 2; i += 1) e.g.failNext.push({ match: (u, init) => u.includes('gmail') && raw(init).includes(`To: <${DOC1_MAIL}>`), status: 429, body: {} });
  await e.pass(5 * MIN);
  await e.pass(5 * MIN);
  const p = await admin(t, e);
  await p.open(1);
  assert.match(p.letters()[1], /^Эмчид: яваагүй\. /);
  assert.ok(p.badges(1).includes('Урилга дутуу'));
  await e.pass(30 * MIN);                                         // шалгагч өөрөө хүргэсэн, хуудас хуучин хэвээр
  assert.equal(e.g.mails.length, 2);
  await p.act('resend');
  assert.equal(p.text('#dlgBody'), `Зохиомол эмч Нэг эмч: ${DOC1_MAIL} хаяг руу Google Meet холбоостой урилга очно.`);
  await p.answer('ok');
  assert.deepEqual(p.note(), ['Энэ хооронд төлөв нь өөрчлөгдсөн тул юу ч илгээгээгүй. Дээрх төлвийг шалгаад, шаардлагатай бол дахин дарна уу.', '']);
  assert.deepEqual([p.letters(), p.badges(1).includes('Урилга илгээсэн'), e.g.mails.length], [['Үйлчлүүлэгчид: T-д илгээсэн', 'Эмчид: T-д илгээсэн'], true, 2]);
  // Шинэ төлөв дээр дахин дарвал үйлчлүүлэгчид
  await p.act('resend');
  assert.equal(p.text('#dlgBody'), 'Бат Болд: bold@example.com хаяг руу Google Meet холбоостой урилга очно.');
  await p.answer('ok');
  assert.deepEqual([p.note(), e.g.mails.length], [['Урилгыг bold@example.com хаяг руу дахин илгээлээ.', 'ok'], 3]);
});

test('цуцлагдсан үзлэг: хэнд цуцлалтыг нь мэдэгдсэн, хэнд амжаагүйг «Урилга» мөр хэлнэ; амжаагүй бол улаан, «илгээсэн» гэсэн ногоон үлдэхгүй', async (t) => {
  const e = await consultEnv();
  await e.register(bid(1));
  await e.register(bid(2), { firstName: 'Сараа', email: 'saraa@example.com', phone: '88112233' }, { phone: '88112233', doctor: DOC2 });
  e.fub.pay(bid(1));
  await e.pass(5 * MIN);
  const p = await admin(t, e);
  await p.open(1);
  assert.deepEqual([p.letters(), p.badges(1).includes('Урилга илгээсэн')], [['Үйлчлүүлэгчид: T-д илгээсэн', 'Эмчид: T-д илгээсэн'], true]);
  // Ресепшн UB Beauty-д цуцалсан; эмчийнх рүү захидал явж чадахгүй байна
  e.fub.set(bid(1), { status: 'cancelled', pay: 'refund_required' });
  e.g.failNext.push(...Array.from({ length: 99 }, () => ({ match: (u, init) => u.includes('gmail') && raw(init).includes(`To: <${DOC1_MAIL}>`), status: 429, body: {} })));
  await e.pass(3 * HOUR, 15 * MIN);
  await p.click('#csReload');
  assert.match(p.letters()[0], /^Үйлчлүүлэгчид: цуцлалтын мэдэгдэл T-д илгээсэн$/);
  assert.match(p.letters()[1], /^Эмчид: цуцлалтын мэдэгдэл яваагүй\. /);
  assert.ok(p.badges(1).includes('Цуцлалтыг бүгд мэдээгүй') && !p.badges(1).some((x) => ['Урилга илгээсэн', 'Цуцлалтыг мэдэгдсэн'].includes(x)), p.badges(1).join());
  assert.match(p.text(p.row(1)), /ЦУЦЛАГДСАН, ЭСВЭЛ ӨӨР ЭМЧИД ШИЛЖСЭНИЙГ МЭДЭГДЭЖ ЧАДСАНГҮЙ\. Хэнд нь очоогүйг «Урилга» мөрөөс хараад, утсаар хэлнэ үү\./);
  assert.equal(p.$('#csVisits [data-act="resend"]'), null, 'цуцлагдсан үзлэгийн урилгыг дахин илгээхгүй');
  // Сэргэмэгц өөрөө хүргэнэ, улаан мөр арилна
  e.g.failNext.length = 0;
  await e.pass(3 * HOUR, 15 * MIN);
  await p.click('#csReload');
  assert.deepEqual(p.letters(), ['Үйлчлүүлэгчид: цуцлалтын мэдэгдэл T-д илгээсэн', 'Эмчид: цуцлалтын мэдэгдэл T-д илгээсэн']);
  assert.ok(p.badges(1).includes('Цуцлалтыг мэдэгдсэн') && !/ЧАДСАНГҮЙ/.test(p.text(p.row(1))));
  assert.deepEqual(e.g.mails.map((m) => m.to), [GUEST.email, DOC1_MAIL, GUEST.email, DOC1_MAIL]);
});

test('өмнөх эмчид шилжсэнийг хэлэх хаяг алга: «Урилга» мөр хэн болох, юуг мэдээгүйг нь нэрлэнэ; «Одоо шалгах» ногоон болохгүй; «Урилга дахин илгээх» түүнийг амлахгүй', async (t) => {
  const e = await world();
  e.setSettings({ doctors: [{ ...DOC1, email: '' }, { ...DOC2, email: DOC2_MAIL }] });
  e.fub.set(bid(1), { doctor: DOC2 });
  await e.pass(20 * MIN);
  const p = await admin(t, e);
  await p.open(1);
  const row = ['Үйлчлүүлэгчид: T-д илгээсэн', 'Эмчид: T-д илгээсэн', 'Өмнөх эмчид (Зохиомол эмч Нэг): урилга T-д илгээсэн. Баталгаажсан хаяггүй тул өөр эмчид шилжсэнийг МЭДЭГДЭЭГҮЙ'];
  assert.deepEqual(p.letters(), row);
  assert.match(p.text(p.row(1)), /ЦУЦЛАГДСАН, ЭСВЭЛ ӨӨР ЭМЧИД ШИЛЖСЭНИЙГ МЭДЭГДЭЖ ЧАДСАНГҮЙ/);
  assert.ok(!/УРИЛГА (?:БҮРЭН ОЧООГҮЙ|ОЧСОН ЭСЭХ)/.test(p.text(p.row(1))), 'дахин илгээхийг зөвлөхгүй');
  await p.act('check');
  assert.deepEqual([p.note(), p.letters()], [['UB Beauty, Google-ээс шалгалаа. Мэдэгдэх хаяггүй хүн байна: «Урилга» мөрийг хараад утсаар хэлнэ үү.', 'err'], row]);
  await p.act('resend');
  assert.equal(p.text('#dlgBody'), 'Бат Болд: bold@example.com хаяг руу Google Meet холбоостой урилга очно.');
  await p.answer('cancel');
  // Хаягийг нь оруулмагц өөрөө очно
  e.setSettings({});
  await e.pass(20 * MIN);
  await p.act('check');
  assert.deepEqual([p.note(), p.letters().at(-1)], [['UB Beauty, Google-ээс шалгалаа.', 'ok'], 'Өмнөх эмчид (Зохиомол эмч Нэг): мэдэгдэл T-д илгээсэн']);
  assert.ok(!/ЧАДСАНГҮЙ/.test(p.text(p.row(1))));
});

test('Google Meet холбоос хараахан үүсээгүй: урилга хэзээ явахыг хэлнэ; «Урилга дахин илгээх» нь алдаа биш, хүлээлгэнэ', async (t) => {
  const e = await consultEnv();
  await e.register(bid(1));
  await e.register(bid(2), { firstName: 'Сараа', email: 'saraa@example.com', phone: '88112233' }, { phone: '88112233', doctor: DOC2 });
  Object.assign(e.g.opts, { meet: 'pending', pendingReads: 99 });
  e.fub.pay(bid(1));
  await e.pass(5 * MIN);
  const p = await admin(t, e);
  await p.open(1);
  assert.deepEqual([p.letters(), e.g.mails.length], [['Үйлчлүүлэгчид: удахгүй явна', 'Эмчид: удахгүй явна'], 0]);
  await p.act('resend');
  await p.answer('ok');
  assert.deepEqual(p.note(), ['Google Meet холбоос хараахан үүсээгүй тул урилга яваагүй байна. Холбоос үүсмэгц систем өөрөө илгээнэ.', '']);
  assert.equal(e.g.mails.length, 0);
  // Холбоос үүсмэгц өөрөө явна
  e.g.opts.pendingReads = 1;
  await e.pass(5 * MIN);
  await e.pass(5 * MIN);
  await p.act('check');
  assert.deepEqual([p.letters(), e.g.mails.length], [['Үйлчлүүлэгчид: T-д илгээсэн', 'Эмчид: T-д илгээсэн'], 2]);
});

test('«Туршилтын урилга»: хаяг бүрд нэг захидал; цуцлахад хэнд ч юу ч очихгүй, тэгж ч хэлнэ', async (t) => {
  const e = await world();
  const p = await admin(t, e);
  const before = e.g.mails.length;
  p.type('#cs-mail1', 'neg@example.com');
  p.type('#cs-mail2', 'khoyor@example.org');
  await p.submit('#csInviteForm');
  assert.equal(p.text('#csInviteStatus'), 'Туршилтын урилга илгээгдлээ. Шуудангаа (Spam хавтсыг ч) шалгана уу.');
  assert.deepEqual(e.g.mails.slice(before).map((m) => m.to).sort(), ['khoyor@example.org', 'neg@example.com']);
  const live = e.live().length;
  await p.click('#csTests [data-cancel]');
  assert.deepEqual([p.dialog(), p.text('#dlgBody')], ['Туршилтын урилгыг цуцлах уу?', 'Google Calendar дахь тэмдэглэл устана. Урилга авсан хаягууд руу захидал очихгүй.']);
  await p.answer('ok');
  assert.deepEqual([e.live().length, e.g.mails.length], [live - 1, before + 2]);
});

test('«Туршилтын асуумж»: зургийн сангүй бол товч нь идэвхгүй, шалтгаантай; үүсгэхэд холбоос гарч, жагсаалтад орно; захиалга, урилгын мөр, товчгүй; захидал явахгүй; устгахад холбоос нь ч арилна', async (t) => {
  const off = await admin(t, await world());
  assert.deepEqual([off.$('#csSampleNew').disabled, off.text('#csSampleHint'), off.$('#csSampleOut').hidden], [true, 'Эхлээд дээрх «1. Бэлтгэл»-ийн «Зургийн хадгалах сан»-г холбоно уу — дараа нь энэ товч идэвхжинэ.', true]);
  assert.match(off.text('#csConfig'), /— Зургийн хадгалах сан \(дутуу: CONSULT_BLOB_STORE_ID — асуумж, зураг ажиллахгүй, урилга хэвийн\)/);
  assert.match(off.text('#csReady'), /— Асуумж, зураг \(идэвхгүй/);
  assert.ok(off.$('#csBar').classList.contains('is-on'), 'урилга хэвийн тул төлөвийн мөр ногоон');
  assert.ok(!/[Аа]суумж/.test(off.text('#csVisits')), 'асуумжийн тухай юу ч хэлэхгүй');

  const e = await world({ photos: true });
  const p = await admin(t, e);
  const [mails, events] = [e.g.mails.length, e.live().length];
  assert.deepEqual([p.$('#csSampleNew').disabled, p.$('#csSampleHint').hidden, p.badges(1)], [false, true, ['Баталгаажсан', 'Урилга илгээсэн', 'Асуумж хүлээж буй', 'Туршилт']]);
  // Хариу ирээгүй: «болсонгүй» гэхгүй. Давхар даралт нэг л үүсгэнэ
  p.hold = (b) => (b.action === 'form-sample' ? new TypeError('offline') : null);
  await p.click('#csSampleNew');
  assert.match(p.text('#csSampleStatus'), /үүссэн эсэх тодорхойгүй — «Дахин ачаалах»/);
  const slow = gate();
  // Хөтөч идэвхгүй болсон товчноос фокусыг авдаг, jsdom авдаггүй (бас түүнийг blur() хийж чаддаггүй): өөр элементээр дамжуулж арилгана
  p.hold = (b) => { if (b.action !== 'form-sample') return null; p.$('#csSampleH').focus(); p.$('#csSampleH').blur(); return slow.wait; };
  await p.click('#csSampleNew');
  assert.deepEqual([p.text('#csSampleStatus'), p.$('#csSampleNew').disabled, p.$('#csInviteSend').disabled], ['Үүсгэж байна…', true, true]);
  slow.open();
  await flush();
  p.hold = null;
  assert.match(p.text('#csSampleStatus'), /^Үүслээ\. «Асуумж нээх» дарж/);
  const url = p.$('#csSampleOut a').href;
  const id = p.$$('#csVisits [data-id]').map((x) => x.dataset.id).find((x) => url.includes(x));
  assert.ok(id && url.startsWith('https://www.skinaid.mn/online-uzleg/asuumj#'), url);
  assert.equal(p.$('#csSampleOut a'), p.$('#csSampleOut a:focus'), 'дараагийн алхам руу фокус');
  const row = () => p.$(`#csVisits [data-id="${id}"]`);
  const badges = () => [...row().querySelectorAll('.badge')].map((x) => x.textContent);
  assert.deepEqual([p.$$('#csVisits .cs-visit').length, badges(), p.text(row().querySelector('.cs-visit__who'))], [4, ['Асуумж хүлээж буй', 'Туршилтын асуумж'], 'Туршилт АсуумжЗохиомол үзлэг']);
  await p.click(row().querySelector('[data-act="open"]'));
  assert.deepEqual([p.$('#csVisitDetail a').href, p.fact('Асуумж'), p.fact('Мэдээлэл устах')], [url, 'Хараахан ирээгүй', '2027-01-11 10:05']);
  for (const name of ['Утас', 'И-мэйл', 'Эмч', 'Төлбөр', 'Урилга', 'Захиалсан', 'Баталгаажсан']) assert.equal(p.fact(name), '', name);
  assert.deepEqual(p.$$('#csVisitDetail .actions button').map((b) => b.textContent), ['Устгах']);
  assert.ok(!p.text('#csVisitDetail').includes('UB Beauty'));

  await fill(e, id);
  await p.click('#csReload');
  assert.deepEqual([badges(), p.fact('Асуумж')], [['Асуумж ирсэн', 'Туршилтын асуумж'], '2027-01-10 10:05-д ирсэн, 2 зурагтайХариулт, зураг харах']);
  assert.equal(p.$$('#csVisitDetail a').find((a) => a.textContent === 'Хариулт, зураг харах').getAttribute('href'), `/admin/online#${id}`);
  await e.pass(20 * MIN);
  assert.deepEqual([e.g.mails.length, e.live().length], [mails, events], 'захидал, календарийн тэмдэглэл үүсээгүй');

  await p.act('erase');
  assert.match(p.dialog(), /^Туршилтын асуумжийг устгах уу\?$/);
  await p.answer('ok');
  assert.deepEqual([row(), p.opened(), await e.store.get(id), e.formDoc(id), p.$('#csSampleOut').hidden, p.text('#csSampleStatus')], [null, '', null, null, true, '']);
  assert.equal(p.focus(), 'csVisitsH');

  // Дээд тоо: юу хийхийг хэлнэ
  for (let i = 0; i < 6; i += 1) await p.click('#csSampleNew');
  assert.match(p.text('#csSampleStatus'), /хэт олон байна.*«Ирэх» жагсаалтаас хуучныг нь устгаад дахин дарна уу/);
  assert.ok(p.$('#csSampleStatus').classList.contains('is-err'));
  await p.signOut();
  assert.deepEqual([p.$('#csSampleOut').hidden, p.$('#csSampleOut').childElementCount, p.text('#csSampleStatus'), p.$('#csSampleNew').disabled], [true, 0, '', true]);
});

test('асуумж ирсэн үзлэг: тоо, цаг, эмчийн хуудасны холбоос; хариулт нь админы цэсэнд гарахгүй; «Хариулт, зургийг устгах» захиалга, урилгыг хөндөхгүй; өнгөрсөн үзлэгийг бүтнээр устгана', async (t) => {
  const e = await world({ photos: true });
  await fill(e, bid(1), { signs: ['swelling'] });
  await e.pass(5 * MIN);
  const p = await admin(t, e);
  assert.deepEqual(p.badges(1), ['Баталгаажсан', 'Урилга илгээсэн', 'Яаралтай шинж', 'Туршилт']);
  assert.ok(p.row(1).classList.contains('is-urgent'));
  assert.match(p.text(p.row(1).querySelector('.cs-flags .is-urgent')), /ЯАРАЛТАЙ байж болзошгүй шинж/);
  await p.open(1);
  assert.equal(p.fact('Асуумж'), '2027-01-10 10:05-д ирсэн, 2 зурагтайХариулт, зураг харах');
  const link = p.$$('#csVisitDetail a').find((a) => a.textContent === 'Хариулт, зураг харах');
  assert.deepEqual([link.getAttribute('href'), link.target, link.rel], [`/admin/online#${bid(1)}`, '_blank', 'noopener noreferrer']);
  assert.match(p.fact('Сануулга, мэдэгдэл'), /^Эмчид очсон мэдэгдэл: 2027-01-10 10:\d\d-д илгээсэн$/);
  assert.doesNotMatch(p.$('#view-consult').textContent, /тууралт|34/, 'хариулт админд ирдэггүй');

  // Болих → юу ч болохгүй; хариу ирээгүй → «устгасан» ч, «болсонгүй» ч гэхгүй
  await p.act('erase');
  assert.deepEqual([p.dialog(), p.text('#dlgBody').includes('Захиалга, урилга, Google Meet холбоос хэвээр үлдэнэ.')], ['Асуумжийн хариулт, зургийг устгах уу?', true]);
  await p.answer('cancel');
  assert.deepEqual([p.count('visit-erase'), Boolean(e.formDoc(bid(1)))], [0, true]);
  // Асууж байх хооронд өөр үзлэг нээгдсэн: юу ч устгахгүй
  await p.act('erase');
  await p.open(2);
  await p.answer('ok');
  assert.deepEqual([p.count('visit-erase'), p.opened(), Boolean(e.formDoc(bid(1)))], [0, bid(2), true]);
  await p.open(1);
  p.hold = (b) => (b.action === 'visit-erase' ? new TypeError('offline') : null);
  await p.act('erase');
  await p.answer('ok');
  p.hold = null;
  assert.match(p.note()[0], /^Сүлжээний алдаа гарлаа\. Устгасан эсэх тодорхойгүй — .*«Дахин ачаалах»/);
  assert.equal(p.note()[1], 'err');
  await p.click('#csReload');
  assert.deepEqual([p.fact('Асуумж'), p.badges(1)], ['2027-01-10 10:10-д хариулт, зургийг устгасан', ['Баталгаажсан', 'Урилга илгээсэн', 'Асуумж устгасан', 'Туршилт']]);
  assert.deepEqual([e.formDoc(bid(1)), e.doc(bid(1)).email, e.live().length, p.$('[data-act="erase"]')], [null, GUEST.email, 1, null], 'захиалга, урилга хэвээр; устгах зүйл үлдээгүй');

  // Дахин бөглөв → товчоор устгасны дараах мөр, фокус
  await fill(e, bid(1));
  await p.click('#csReload');
  await p.act('erase');
  await p.answer('ok');
  assert.deepEqual([p.note(), p.focus()], [['Асуумжийн хариулт, зургийг устгалаа.', 'ok'], 'open']);

  // Хуудас нээлттэй байх хооронд үзлэг дууссан: цонхонд «захиалга хэвээр» гэсэн тул юу ч устгахгүй, дахин дарахад юу устахыг шинээр асууна
  await fill(e, bid(1));
  await p.click('#csReload');
  await e.pass(3 * DAY, 30 * MIN);
  await p.act('erase');
  assert.equal(p.dialog(), 'Асуумжийн хариулт, зургийг устгах уу?');
  await p.answer('ok');
  assert.deepEqual([/юу ч устгаагүй/.test(p.note()[0]), p.note()[1], Boolean(e.formDoc(bid(1))), p.$('[data-act="erase"]').textContent], [true, '', true, 'Мэдээллийг устгах']);

  // Өнгөрсөн үзлэг: бүх бичлэг, календарийн тэмдэглэл; жагсаалтаас арилна
  await p.click('[data-cs-when="past"]');
  await p.open(1);
  await p.act('erase');
  assert.deepEqual([p.dialog(), /UB Beauty дахь захиалга, төлбөр/.test(p.text('#dlgBody'))], ['Энэ үзлэгийн бүх мэдээллийг устгах уу?', true]);
  await p.answer('ok');
  assert.deepEqual([p.row(1), await e.store.get(bid(1)), e.live().length, p.focus()], [null, null, 0, 'csVisitsH']);
});

test('устгах үед зургийн сан, Google хариу өгөөгүй: мэдээлэл устсан, үлдэгдлийг нь систем дараа арилгана гэж үнэнээр нь хэлнэ; удвал «Бэлэн эсэх»-д гарна', async (t) => {
  const e = await world({ photos: true });
  await fill(e, bid(1));
  const p = await admin(t, e);
  const said = () => p.text(p.$$('.snack__text').at(-1));
  await p.open(1);
  e.photos.state.fail = Object.assign(new Error('x'), { code: 'timeout' });
  await p.act('erase');
  await p.answer('ok');
  assert.deepEqual([p.note(), e.formDoc(bid(1)), e.photos.of(bid(1)).length], [['Асуумжийн хариулт, зургийг устгалаа. Харин зургийн файлыг хадгалах сангаас арилгаж амжсангүй: систем өөрөө дахин оролдож дуусгана.', ''], null, 2]);
  assert.equal(p.row(1).querySelector('.cs-flags'), null, 'дөнгөж устгасан: түгшээхгүй');
  assert.equal(p.$$('#csReady li').length, 3);
  await e.pass(2 * 60 * MIN, 10 * MIN);
  await p.click('#csReload');
  assert.match(p.text(p.row(1).querySelector('.cs-flags')), /^Устгасан асуумжийн зургийн файлыг .* арилгаж чадаагүй байна/);
  assert.match(p.text(p.$$('#csReady li').at(-1)), /^— Устгал \(1 үзлэгийн устгасан зураг/);
  // Сан сэргэмэгц өөрөө арилна
  e.photos.state.fail = null;
  await e.pass(2 * 60 * MIN, 10 * MIN);
  await p.click('#csReload');
  assert.deepEqual([e.photos.of(bid(1)).length, p.row(1).querySelector('.cs-flags'), p.$$('#csReady li').length], [0, null, 3]);
  // Google холболт тасарсан үед бүтнээр нь устгасан: нэр, хаяг тэр дороо устаж, календарийн тэмдэглэл холболт сэргэмэгц арилна
  await e.pass(3 * DAY, 60 * MIN);
  await p.click('[data-cs-when="past"]');
  await p.open(1);
  e.hooks.beforeGoogle = () => { throw new TypeError('fetch failed'); };
  await p.act('erase');
  await p.answer('ok');
  assert.equal(said(), 'Үзлэгийн мэдээллийг устгалаа. Харин календарийн тэмдэглэлийг Google-ээс арилгаж амжсангүй: систем өөрөө дахин оролдож дуусгана.');
  assert.deepEqual([p.row(1), await e.store.get(bid(1)), JSON.stringify(e.doc(bid(1))).includes(GUEST.email), e.live().length], [null, null, false, 1]);
});

test('эмчийн нэвтрэлт: өөр цонхонд эмчийн хуудсаа нээсэн хүнийг админы цонх ГАРГАХГҮЙ; энэ цонхноос эрхгүй хаягаар нэвтэрвэл гаргана', async (t) => {
  const e = await world();
  const p = await admin(t, e);
  await p.open(1);
  await p.signIn('emch@example.org');                            // хөтчийн өөр цонхонд эмч нэвтэрлээ
  assert.deepEqual([p.outs, p.$('#gate').hidden, p.$('#shell').hidden, p.$$('#csVisits .cs-visit').length], [0, false, true, 0]);
  assert.match(p.text('#gateErr'), /^«emch@example\.org» хаягт удирдлагын эрх байхгүй/);
  assert.ok(!p.$('body').textContent.includes(GUEST.email), 'өмнөх админы нээсэн мэдээлэл үлдэхгүй');
  assert.equal(p.$('#gate a[href="/admin/online"]').textContent, 'Эмчийн хуудас');
  p.popup = async () => p.user('hun@example.com');               // энэ цонхонд буруу хаяг сонгов
  await p.click('#btnLogin');
  assert.deepEqual([p.outs, p.$('#gate').hidden, /«hun@example\.com»/.test(p.text('#gateErr')), p.$('#btnLogin').disabled], [1, false, true, false]);
  // Нэвтэрсэн байгаа эрхгүй хаягаа дахин сонгов: Firebase «хэрэглэгч солигдсон» гэж мэдэгддэггүй — товч идэвхгүй гацахгүй, шалтгааныг хэлнэ
  await p.signIn('emch@example.org');
  p.popup = async () => p.user('emch@example.org');
  await p.click('#btnLogin');
  assert.deepEqual([p.outs, p.$('#gate').hidden, /«emch@example\.org»/.test(p.text('#gateErr')), p.$('#btnLogin').disabled], [1, false, true, false]);
  p.popup = async () => { throw Object.assign(new Error('x'), { code: 'auth/popup-closed-by-user' }); };
  await p.click('#btnLogin');
  await p.signIn('emch@example.org');
  assert.equal(p.outs, 1, 'хаагдсан цонхны дараа өөр цонхны эмч нэвтэрсэн: гаргахгүй');
  p.popup = async () => p.user(ADMIN);
  await p.click('#btnLogin');
  assert.deepEqual([p.outs, p.$('#shell').hidden, p.$$('#csVisits .cs-visit').length], [1, false, 2]);
});

test('«Захидлын загвар»: асуумж ажиллахгүй бол түүний захидлын товч ч гарахгүй; сануулга, мэдэгдэлд календарийн бичвэр хамаагүй', async (t) => {
  const open = async (p) => { const box = p.$('#csPreview'); const fired = new Promise((r) => box.addEventListener('toggle', r, { once: true })); box.open = true; await fired; await flush(); };
  const chips = (p) => p.$$('[data-cs-mail]').filter((b) => !b.hidden).map((b) => b.dataset.csMail);
  const off = await admin(t, await world());
  await open(off);
  assert.deepEqual(chips(off), ['customer', 'doctor', 'moved', 'cancelled', 'cancelled-doctor', 'passed', 'day', 'signin']);
  const p = await admin(t, await world({ photos: true }));
  await open(p);
  assert.deepEqual(chips(p), ['customer', 'doctor', 'moved', 'cancelled', 'cancelled-doctor', 'passed', 'day', 'soon', 'photos', 'form', 'signin']);
  for (const [key, subject, calendar] of [['day', /^Онлайн үзлэг маргааш: /, false], ['soon', /^Асуумжаа бөглөнө үү: /, false], ['photos', /^Зургаа дахин авч илгээнэ үү: /, false], ['form', /^Анхаар\. Асуумж ирлээ: /, false], ['signin', /эмчийн хуудсандаа нэвтэрнэ үү$/, false], ['doctor', /^Онлайн үзлэг товлогдлоо: /, true]]) {
    await p.click(`[data-cs-mail="${key}"]`);
    assert.match(p.text('#csPreviewSubject'), subject);
    assert.equal(!p.$('#csPreviewCalendar').hidden, calendar, key);
  }
});

test('«Захидлын загвар» → «Өөртөө илгээж үзэх»: харж буй загвар нэвтэрсэн хүний өөрийнх нь хаягт; үр дүн нь загвараа нэрлэнэ; гарсны дараа бичигдэхгүй', async (t) => {
  const open = async (p) => { const box = p.$('#csPreview'); const fired = new Promise((r) => box.addEventListener('toggle', r, { once: true })); box.open = true; await fired; await flush(); };
  const e = await world({ photos: true });
  const p = await admin(t, e);
  await open(p);
  const sent = () => [p.text('#csPreviewSent'), ['ok', 'err'].find((k) => p.$('#csPreviewSent').classList.contains(`is-${k}`)) ?? ''];
  const last = () => { const m = e.g.mails.at(-1); return [m.to, e.g.mailParts(m.mime).subject]; };
  const before = e.g.mails.length;
  await p.click('[data-cs-mail="signin"]');
  await p.click('#csPreviewSend');
  assert.deepEqual([sent(), last(), p.focus()], [[`«Эмчид: анх нэвтрэх» загварыг ${ADMIN} хаяг руу илгээлээ.`, 'ok'], [ADMIN, p.text('#csPreviewSubject')], 'csPreviewSend']);
  // Өөр загвар сонгоход хуучин үр дүн арилна; ижлийг нь дахин дарахад үлдэнэ
  await p.click('[data-cs-mail="signin"]');
  assert.equal(sent()[1], 'ok');
  await p.click('[data-cs-mail="day"]');
  assert.deepEqual(sent(), ['', '']);
  // Хүлээж байх зуур өөр загвар руу шилжсэн: товч түгжээтэй, үр дүн нь ИЛГЭЭСЭН загвараа нэрлэнэ
  const wait = gate();
  p.hold = (b) => (b.action === 'preview-send' ? wait.wait : null);
  await p.click('#csPreviewSend');
  await p.click('[data-cs-mail="form"]');
  assert.deepEqual([sent(), p.$('#csPreviewSend').disabled], [['Илгээж байна…', ''], true]);
  wait.open();
  await flush();
  assert.deepEqual([sent(), p.$('#csPreviewSend').disabled], [[`«Өмнөх өдрийн сануулга» загварыг ${ADMIN} хаяг руу илгээлээ.`, 'ok'], false]);
  assert.match(last()[1], /^ЖИШЭЭ: Онлайн үзлэг маргааш: /);
  assert.equal(e.g.mails.length, before + 2);
  // Алдаа: тодорхойг нь тодорхой, тодорхойгүйг нь тодорхойгүй гэж хэлнэ
  p.hold = (b) => (b.action === 'preview-send' ? new TypeError('offline') : null);
  await p.click('#csPreviewSend');
  assert.match(sent().join('|'), /Захидал илгээгдсэн эсэх тодорхойгүй\. Шуудангаа шалгаад, ирээгүй бол дахин дарна уу\.\|err$/);
  const late = gate();
  p.hold = (b) => (b.action === 'preview-send' ? late.wait : null);
  await p.click('#csPreviewSend');
  await p.signOut();
  late.open();
  await flush();
  assert.deepEqual([sent(), p.$('#csPreviewSend').disabled, p.$('#csPreviewBody').hidden], [['', ''], false, true]);
});

test('«Захидлын загвар»: нээхэд л уншина; гурван захидал, календарийн бичвэр; хадгалсан мэдэгдэл шууд орно; уншигдахгүй бол хэлж дахин оролдуулна; гарахад цэвэр', async (t) => {
  const e = await world();
  const p = await admin(t, e);
  const box = p.$('#csPreview');
  // jsdom `toggle` үйл явдлыг хожуу (таймераар) өгдөг: flush дангаараа заримдаа түрүүлдэг
  const toggle = async (open) => { const fired = new Promise((r) => box.addEventListener('toggle', r, { once: true })); box.open = open; await fired; await flush(); };
  const mail = () => p.$('#csPreviewMail').getAttribute('srcdoc') ?? '';
  assert.deepEqual([p.count('preview'), mail(), p.$('#csPreviewBody').hidden], [0, '', true]);
  await toggle(true);
  assert.deepEqual([p.count('preview'), p.$('#csPreviewBody').hidden, p.text('#csPreviewMsg')], [1, false, '']);
  assert.match(p.text('#csPreviewSubject'), /^Онлайн үзлэгийн урилга: 1-р сарын 11, 14:00$/);
  assert.ok(mail().includes('Сайн байна уу,&nbsp;Сараа?') && mail().includes('data:image/png;base64,') && !/ТУРШИЛТ|cid:/.test(mail()));
  assert.equal(p.text('#csPreviewTitle'), 'SkinAid — Онлайн үзлэг');
  assert.match(p.text('#csPreviewText'), /Үйлчлүүлэгч: Жишээ Сараа/);
  for (const [key, subject] of [['doctor', /^Онлайн үзлэг товлогдлоо: /], ['moved', /^Цаг өөрчлөгдлөө: /], ['customer', /^Онлайн үзлэгийн урилга: /]]) {
    await p.click(`[data-cs-mail="${key}"]`);
    assert.match(p.text('#csPreviewSubject'), subject);
    assert.deepEqual(p.$$('[data-cs-mail][aria-pressed="true"]').map((b) => b.dataset.csMail), [key]);
  }
  await p.click('[data-cs-device="desktop"]');
  assert.deepEqual([p.$('#csPreviewMail').classList.contains('is-phone'), p.$('[data-cs-device="desktop"]').getAttribute('aria-pressed')], [false, 'true']);
  await p.click('[data-cs-device="phone"]');
  assert.ok(p.$('#csPreviewMail').classList.contains('is-phone'));
  assert.equal(p.count('preview'), 1, 'сонголт солиход дахин уншихгүй');
  // Тохиргоонд хадгалсан мэдэгдэл загварт шууд харагдана
  p.type('#cs-refund', 'Төлбөрийг зөвхөн эмнэлгийн шалтгаанаар буцаана, өөр тохиолдолд буцаахгүй.');
  await p.submit('#csSettingsForm');
  assert.equal(p.text('#csSetStatus'), 'Хадгалагдлаа.');
  assert.ok(mail().includes('Төлбөрийг зөвхөн эмнэлгийн шалтгаанаар буцаана'));
  // Уншигдахгүй бол: шалтгаан, «Дахин оролдох»; хуучин загвар үлдэхгүй
  p.hold = (b) => (b.action === 'preview' ? new TypeError('offline') : null);
  await p.click('#csReload');
  assert.deepEqual([p.$('#csPreviewLoad').hidden, p.$('#csPreviewBody').hidden, mail()], [false, true, '']);
  assert.match(p.text('#csPreviewLoadMsg'), /^Загварыг уншиж чадсангүй\. Сүлжээний алдаа/);
  // Товч нь алга болсон ч гарын фокус эхэлсэн газраа үлдэнэ: дахин амжилтгүй бол товч руугаа, амжилттай бол эхний сонголт руу
  const blurHidden = () => { if (p.$('#csPreviewLoad').hidden) p.$('#csPreviewRetry').blur(); };   // jsdom далдалсан товчноос фокусыг авдаггүй
  p.hold = () => { blurHidden(); return new TypeError('offline'); };
  await p.click('#csPreviewRetry');
  assert.deepEqual([p.$('#csPreviewLoad').hidden, p.focus()], [false, 'csPreviewRetry']);
  p.hold = blurHidden;
  await p.click('#csPreviewRetry');
  p.hold = null;
  assert.deepEqual([p.$('#csPreviewLoad').hidden, p.$('#csPreviewBody').hidden, p.$('[data-cs-mail="customer"]').matches(':focus')], [true, false, true]);
  // Хаалттай үед «Дахин ачаалах» уншихгүй; хүсэлт явж байхад гарсан бол хожуу хариу зурахгүй
  await toggle(false);
  const n = p.count('preview');
  await p.click('#csReload');
  assert.equal(p.count('preview'), n);
  const slow = gate();
  p.hold = (b) => (b.action === 'preview' ? slow.wait : null);
  await toggle(true);
  await p.signOut();
  slow.open();
  await flush();
  assert.deepEqual([box.open, mail(), p.text('#csPreviewSubject'), p.text('#csPreviewText'), p.$('#csPreviewBody').hidden], [false, '', '', '', true]);
  assert.equal(e.g.mails.length, 2, 'загвар харах нь юу ч илгээхгүй (хоёр нь захиалгынх)');
});
