// Админ «Онлайн үзлэг» хуудас ЖИНХЭНЭЭР: admin/index.html, admin.js, module-nav.js, ui.js, consult-*.js-ийг JSDOM дотор ажиллуулж, сервер =
// api/_lib/consult-ийн жинхэнэ код (_consult-env.mjs). Firebase болон бусад цэс = хоосон орлуулагч. Сүлжээгүй. Бүх нэр, хаяг ЗОХИОМОЛ.
// consult-admin.test.mjs нь кодын хэлбэр, бичвэрийг, энэ нь ажилтны харах зүйлийг шалгана.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { createConsultAdminHandler } from '../../api/_lib/consult/admin-api.js';
import { bid, consultEnv, DAY, DOC1_MAIL, DOC2, GUEST, MIN, T0 } from './_consult-env.mjs';

const read = (p) => readFileSync(new URL(`../../admin/${p}`, import.meta.url), 'utf8');
const HTML = read('index.html');
const ADMIN = 'hello@skinaid.mn';
/** ES модуль → функц: импортыг `__m`-ээс авна, экспортыг буцаана (JSDOM модуль ачаалдаггүй) */
function wrap(name, src) {
  const names = [...src.matchAll(/^export (?:async )?(?:function|const|let) ([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]);
  const body = src
    .replace(/^import \* as (\w+) from '\.\/([\w-]+\.js)[^']*';.*$/gm, "const $1 = __m['$2'];")
    .replace(/^import\s*\{([\s\S]*?)\}\s*from '(?:\.\/|https:[^']*\/)([\w-]+\.js)[^']*';.*$/gm, (_, list, f) => `const {${list.replace(/ as /g, ': ')}} = __m['${f}'];`)
    .replace(/^export (?=(?:async )?(?:function|const|let) )/gm, '');
  assert.ok(!/^import /m.test(body), `${name}: импорт үлдсэн`);
  return `__m['${name}'] = (() => {${body}\nreturn { ${names.join(', ')} };\n})();`;
}
// core.js-ээс зөвхөн Firebase-ийн холболтыг орлуулна
const core = read('core.js').replace(/^import .*$/gm, '').replace(/^const app = .*$/m, '').replace(/^attachAppCheck.*$/m, '')
  .replace(/^export const (auth|db) = .*$/gm, 'export const $1 = {};').replace(/^export \{ ADMIN_EMAILS \};$/m, `export const ADMIN_EMAILS = ['${ADMIN}'];`);
const FILES = [
  'ui.js', 'lib.js', 'nav-icons.js', 'consult-api.js', 'consult-lib.js', 'm-consult-settings.js', 'm-consult-visits.js', 'm-consult-preview.js', 'm-consult.js', 'module-nav.js', 'admin.js',
];
const SCRIPT = `(() => { const __m = window.__m; ${[wrap('core.js', core), ...FILES.map((f) => wrap(f, read(f)))].join('\n')} })();`;
const flush = async (n = 60) => { for (let i = 0; i < n; i += 1) await new Promise((r) => setImmediate(r)); };
/** Тест өөрөө нээх хаалт: серверийн хариуг барихад */
const gate = () => { let open; const wait = new Promise((r) => { open = r; }); return { wait, open }; };

/** Төлбөр нь орж урилга явсан нэг (bid 1), төлбөр хүлээж буй нэг (bid 2) үзлэгтэй орчин */
async function world() {
  const e = await consultEnv();
  await e.register(bid(1), {}, { startMs: T0 + 2 * DAY });
  await e.register(bid(2), { firstName: 'Сараа', email: 'saraa@example.com', phone: '88112233' }, { startMs: T0 + 3 * DAY, phone: '88112233', doctor: DOC2 });
  e.fub.pay(bid(1));
  await e.pass(5 * MIN);
  return e;
}
/** Нэвтэрсэн админ. `p.hold(body)` → хүсэлт сервер дээр БИЕЛСНИЙ дараа хариуг нь барих амлалт, эсвэл хариуны оронд гарах алдаа */
async function admin(t, e) {
  const p = { calls: [], errors: [], hold: null };
  const vc = new VirtualConsole();
  vc.on('jsdomError', (x) => { const m = String(x?.detail?.message ?? x?.message ?? x); if (!/not implemented/i.test(m)) p.errors.push(m); });
  const dom = new JSDOM(HTML, { url: 'https://www.skinaid.mn/admin/#/consult', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  t.after(() => { dom.window.close(); assert.deepEqual(p.errors, []); });
  const w = dom.window;
  const d = w.document;
  w.Date.now = () => e.clock.t;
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
  const handler = createConsultAdminHandler({
    google: e.google, calendar: e.calendar, mailer: e.mailer, fs: e.fs, meet: e.meet, visits: e.admin, now: e.now, log: () => {},
    settings: () => e.store.settings(true), status: () => ({ clientId: true, clientSecret: true, tokenKey: true, serverAuth: true }), verifyIdToken: async () => ({ email: ADMIN, uid: 'u1' }),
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
  let auth = null;
  w.__m = {
    'firebase-auth.js': { GoogleAuthProvider: class {}, signInWithPopup: no, signOut: () => auth(null), onAuthStateChanged: (_, fn) => { auth = fn; } },
    'm-content.js': { mount: no }, 'm-bookings.js': { start: no, teardown: no }, 'm-settings.js': { load: no }, 'm-home.js': { load: no }, 'm-catalog.js': { load: no },
    'm-pages.js': { renderPages: no }, 'm-messenger.js': { load: no, teardown: no }, 'm-desk.js': { route: no, reset: no },
  };
  w.eval(SCRIPT);
  p.signIn = async () => { await auth({ email: ADMIN, emailVerified: true, getIdToken: async () => 'aaa.bbb.ccc' }); await flush(); };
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
  /** «SkinAid-ийн урилга» мөр: хүн бүр нэг мөр */
  p.letters = () => p.$$('#csVisitDetail .cs-lines > span').map((x) => p.text(x).replace(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/, 'T'));
  p.note = () => [p.text('#csVisitNote'), ['ok', 'err'].find((k) => p.$('#csVisitNote').classList.contains(`is-${k}`)) ?? ''];
  p.dialog = () => (p.$('dialog[open]') ? p.text('#dlgTitle') : '');
  p.answer = (v) => p.click(`dialog[open] [data-v="${v}"]`);
  p.focus = () => d.activeElement?.dataset?.act || d.activeElement?.id || d.activeElement?.tagName;
  p.count = (action) => p.calls.filter((c) => c.action === action).length;
  /** Хүлээж буй цаг хэмжигчдийг (мэдэгдэл унших 60 мс г.м.) ажиллуулна */
  p.tick = async (ms) => { for (const [id, x] of [...waits]) if (x.ms === ms) { waits.delete(id); x.fn(); } await flush(); };
  await p.signIn();
  assert.equal(p.$$('#csVisits .cs-visit').length, 2);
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
  assert.match(p.note()[0], /^UB Beauty-ээс шалгалаа, харин урилгын ажил Google талд ДУУСААГҮЙ/);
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
  assert.match(p.fact('Google Calendar-ийн урилга'), /-д илгээсэн$/);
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
  await p.answer('ok');
  assert.deepEqual(p.note(), ['И-мэйлийг солилоо. Урилгыг shine@example.org хаяг руу илгээлээ.', 'ok']);
  assert.deepEqual([p.fact('И-мэйл'), p.focus()], ['shine@example.org', 'email']);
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
  assert.equal(p.note()[0], 'SkinAid-ийн урилгыг bold@example.com хаяг руу дахин илгээлээ.');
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
  e.g.failNext.push({ match: (u) => u.includes('gmail'), throw: Object.assign(new Error('t'), { name: 'TimeoutError' }) });
  await e.pass(5 * MIN);
  await e.pass(5 * MIN);
  const p = await admin(t, e);
  await p.open(2);
  assert.deepEqual([p.fact('SkinAid-ийн урилга'), p.letters()], ['', []], 'төлөөгүй: мөр гарахгүй');
  await p.open(1);
  assert.match(p.fact('Google Calendar-ийн урилга'), /-д илгээсэн$/);
  assert.deepEqual(p.letters(), ['Үйлчлүүлэгчид: T-д илгээсэн, очсон эсэх тодорхойгүй', 'Эмчид: T-д илгээсэн']);
  assert.match(p.fact('SkinAid-ийн урилга'), /^Үйлчлүүлэгчид: /);
  assert.match(p.text(p.row(1)), /SkinAid-ийн урилга очсон эсэх тодорхойгүй\. .*«Урилга дахин илгээх» дарна уу\./);
  assert.ok(p.badges(1).includes('Урилга дутуу') && !p.badges(1).includes('Урилга илгээсэн'));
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
  const raw = (init) => Buffer.from(JSON.parse(init.body).raw, 'base64url').toString('utf8');
  e.g.failNext.push({ match: (u, init) => u.includes('gmail') && raw(init).includes(`To: <${DOC1_MAIL}>`), throw: Object.assign(new Error('t'), { name: 'TimeoutError' }) });
  await e.pass(5 * MIN);
  await e.pass(5 * MIN);
  const p = await admin(t, e);
  await p.open(1);
  assert.deepEqual(p.letters(), ['Үйлчлүүлэгчид: T-д илгээсэн', 'Эмчид: T-д илгээсэн, очсон эсэх тодорхойгүй']);
  assert.match(p.text(p.row(1)), /SkinAid-ийн урилга очсон эсэх тодорхойгүй/);
  const before = e.g.mails.filter((m) => m.to === GUEST.email).length;
  await p.act('resend');
  assert.equal(p.text('#dlgBody'), `Зохиомол эмч Нэг эмч: ${DOC1_MAIL} хаяг руу Google Meet холбоостой урилга очно.`);
  await p.answer('ok');
  assert.deepEqual(p.note(), [`SkinAid-ийн урилгыг ${DOC1_MAIL} хаяг руу дахин илгээлээ.`, 'ok']);
  assert.deepEqual([p.letters()[1], p.badges(1).includes('Урилга илгээсэн'), e.g.mails.filter((m) => m.to === GUEST.email).length], ['Эмчид: T-д илгээсэн', true, before]);
});

test('«Урилга дахин илгээх», хуучирсан хуудас: нэрлэсэн эмчид энэ хооронд очсон бол юу ч илгээхгүй, шинэ төлвийг харуулна', async (t) => {
  const e = await consultEnv();
  await e.register(bid(1));
  await e.register(bid(2), { firstName: 'Сараа', email: 'saraa@example.com', phone: '88112233' }, { phone: '88112233', doctor: DOC2 });
  e.fub.pay(bid(1));
  const raw = (init) => Buffer.from(JSON.parse(init.body).raw, 'base64url').toString('utf8');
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
  assert.deepEqual([p.note(), e.g.mails.length], [['SkinAid-ийн урилгыг bold@example.com хаяг руу дахин илгээлээ.', 'ok'], 3]);
});

test('Google Meet холбоос хараахан үүсээгүй: SkinAid-ийн урилга хэзээ явахыг хэлнэ; «Урилга дахин илгээх» нь алдаа биш, хүлээлгэнэ', async (t) => {
  const e = await consultEnv();
  await e.register(bid(1));
  await e.register(bid(2), { firstName: 'Сараа', email: 'saraa@example.com', phone: '88112233' }, { phone: '88112233', doctor: DOC2 });
  Object.assign(e.g.opts, { meet: 'pending', pendingReads: 99 });
  e.fub.pay(bid(1));
  await e.pass(5 * MIN);
  const p = await admin(t, e);
  await p.open(1);
  assert.match(p.fact('Google Calendar-ийн урилга'), /-д илгээсэн$/);
  assert.deepEqual([p.fact('SkinAid-ийн урилга'), p.letters(), e.g.mails.length], ['Google Meet холбоос үүсмэгц явна', [], 0]);
  await p.act('resend');
  await p.answer('ok');
  assert.deepEqual(p.note(), ['Google Meet холбоос хараахан үүсээгүй тул SkinAid-ийн урилга яваагүй байна. Холбоос үүсмэгц систем өөрөө илгээнэ.', '']);
  assert.equal(e.g.mails.length, 0);
  // Холбоос үүсмэгц өөрөө явна
  e.g.opts.pendingReads = 1;
  await e.pass(5 * MIN);
  await e.pass(5 * MIN);
  await p.act('check');
  assert.deepEqual([p.letters(), e.g.mails.length], [['Үйлчлүүлэгчид: T-д илгээсэн', 'Эмчид: T-д илгээсэн'], 2]);
});

test('«Урилгын загвар»: нээхэд л уншина; гурван захидал, календарийн бичвэр; хадгалсан мэдэгдэл шууд орно; уншигдахгүй бол хэлж дахин оролдуулна; гарахад цэвэр', async (t) => {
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
