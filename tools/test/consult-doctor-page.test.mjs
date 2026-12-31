// «Онлайн үзлэг»-ийн ЭМЧИЙН ХУУДАС (admin/online + admin/online.js, online-lib.js, consult-tools.js): хөтчийн ЖИНХЭНЭ код (JSDOM),
// СЕРВЕРИЙН жинхэнэ код (doctor-api.js), хуурамч сан, зураг, Firebase нэвтрэлт. Гол шалгуур: эмч зөвхөн өөрийнхөө үзлэгийг харна; эрхээ
// алдсан, гарсан, өөр үзлэг рүү шилжсэн үед хариулт, зураг дэлгэц, санах ойд үлдэхгүй; хариу ирээгүй үйлдлийг «амжилттай» гэж хэлэхгүй.
// Сүлжээгүй. Бүх нэр, хаяг, хариулт ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { otherHtml } from '../../content/site.mjs';
import { ADMIN_EMAILS } from '../../api/_lib/admin-auth.js';
import { deleteWrite } from '../../api/_lib/firestore.js';
import { DOCTOR_LIST_LIMIT } from '../../api/_lib/consult/doctor-api.js';
import { readConsult } from '../../api/_lib/consult/flow.js';
import { ASK_NOTE_MAX } from '../../api/_lib/consult/forms.js';
import { DOCTOR_PAGE } from '../../api/_lib/consult/tokens.js';
import { FORM_VERSION } from '../../assets/js/consult-form-schema.js';
import { ANSWERS, bid, consultEnv, DAY, DOC1, DOC1_MAIL, DOC2, DOC2_MAIL, HOUR, MIN, photoOf, T0 } from './_consult-env.mjs';

const read = (path) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const HTML = read('admin/online/index.html');
const PAGE = read('admin/online.js');
const TOOLS = read('admin/consult-tools.js');
const LIB = read('admin/online-lib.js');
const plain = (code) => code.replace(/^import .+;$/gm, '').replace(/^export /gm, '');
const names = (code, from) => new RegExp(`^import \\{ ([^}]+) \\} from '\\./${from}\\.js`, 'm').exec(code)[1];
const part = (code, from, src, before = '') => `const { ${names(code, from)} } = (() => { ${before} ${plain(src)}\nreturn { ${names(code, from)} }; })();`;
const CODE = `(() => {
  const { initializeApp, getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } = window.__firebase;
  const firebaseConfig = {};
  ${part(PAGE, 'consult-tools', TOOLS)}
  ${part(PAGE, 'online-lib', LIB, part(LIB, 'consult-lib', read('admin/consult-lib.js')))}
  ${plain(PAGE)}
})()`;
const [ID, ID2, ID3] = [bid(1), bid(2), bid(3)];
const ADMIN = ADMIN_EMAILS[0];
const DOWN = new TypeError('Failed to fetch');
const URGENT = { ...ANSWERS, signs: ['swelling'], allergy: 'yes', allergyWhat: 'Пенициллин' };

/** Төлбөр нь орсон үзлэг; answers өгвөл асуумж нь ирсэн (2 арьсны + 1 шошгоны зураг) */
async function add(e, id, { answers, booking = {}, name = {}, shots = ['skin', 'skin', 'label'] } = {}) {
  await e.register(id, name, booking);
  e.fub.pay(id);
  await e.pass(5 * MIN);
  if (!answers) return;
  for (const [i, kind] of shots.entries()) await e.upload(id, photoOf({ fill: 64 + i }), { kind });
  const r = await e.ask('submit', id, { v: FORM_VERSION, answers });
  assert.equal(r.json.form?.state, 'sent', JSON.stringify(r.json));
}
async function env(...visits) {
  const e = await consultEnv({ photos: true });
  for (const [id, o] of visits) await add(e, id, o);
  return e;
}

/** Хуудсыг нээнэ. as = аль хэдийн нэвтэрсэн хаяг ('' = нэвтрээгүй) */
async function page(t, e, { as = DOC1_MAIL, hash = '', touch = false } = {}) {
  const dom = new JSDOM(HTML, { url: `https://www.skinaid.mn/admin/online${hash}`, runScripts: 'outside-only', pretendToBeVisual: true });
  t.after(async () => { await p.rest(); dom.window.close(); });
  const w = dom.window;
  const d = w.document;
  const p = { w, d, calls: [], blobs: new Map(), outs: 0, before: null, after: null, popup: async () => DOC1_MAIL, copied: '', printed: null, now: 0, most: 0 };
  const mk = (email) => (email ? { email, getIdToken: async () => { if (p.token) throw p.token; return email.replace('@', '_at_'); } } : null);
  let user = mk(as);
  let changed = () => {};
  w.__firebase = {
    initializeApp: () => ({}), getAuth: () => ({}),
    GoogleAuthProvider: class { setCustomParameters(v) { p.params = v; } },
    onAuthStateChanged: (_, f) => { changed = f; queueMicrotask(() => f(user)); },
    signInWithPopup: async () => { user = mk(await p.popup()); changed(user); },
    signOut: async () => { p.outs += 1; user = null; queueMicrotask(() => changed(null)); },
  };
  Object.assign(w, { scrollTo() {}, matchMedia: () => ({ matches: touch }), print() { p.printed = d.title; } });
  w.HTMLDialogElement.prototype.showModal = function show() { this.setAttribute('open', ''); };
  // Safari: хаасан цонхон доторх товч дараагийн зурагдалт хүртэл «фокустай» хэвээр харагдана (хуудас түүнийг алдагдсанд тооцох ёстой)
  w.HTMLDialogElement.prototype.close = function close() { this.removeAttribute('open'); this.dispatchEvent(new w.Event('close')); };
  w.URL.createObjectURL = (b) => { const u = `blob:${p.blobs.size}-${b.size}`; p.blobs.set(u, b); return u; };
  w.URL.revokeObjectURL = (u) => p.blobs.delete(u);
  Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async (v) => { if (p.copied === null) throw new Error('хориотой'); p.copied = v; } } });
  w.Date.now = () => e.clock.t;
  w.fetch = async (url, init) => {
    assert.deepEqual([url, init.method, init.cache], ['/api/consult-doctor', 'POST', 'no-store']);
    const json = JSON.parse(init.body);
    p.calls.push(json);
    p.now += 1;
    p.most = Math.max(p.most, p.now);
    try {
      const early = await p.before?.(json);
      if (early) return early;
      const res = await e.doctor(new Request(`https://www.skinaid.mn${url}`, { method: 'POST', headers: { Origin: 'https://www.skinaid.mn', ...init.headers }, body: init.body }));
      await p.after?.(json);
      return res;
    } finally { p.now -= 1; }
  };
  p.$ = (sel) => d.querySelector(sel);
  p.$$ = (sel) => [...d.querySelectorAll(sel)];
  const seen = (n) => { for (let x = n; x && x !== d; x = x.parentElement) if (x.hidden || (x.tagName === 'DIALOG' && !x.hasAttribute('open'))) return false; return true; };
  p.on = (sel) => Boolean(p.$(sel)) && seen(p.$(sel));
  p.text = (sel) => (p.$(sel)?.textContent ?? '').replace(/\s+/g, ' ').trim();
  /** Дэлгэцэнд ҮНЭХЭЭР харагдаж буй бичвэр */
  p.shown = () => { const walk = (n) => (n.nodeType === 3 ? n.data : n.nodeType === 1 && !n.hidden && !(n.tagName === 'DIALOG' && !n.hasAttribute('open')) && n.tagName !== 'NOSCRIPT' ? [...n.childNodes].map(walk).join(' ') : ''); return walk(d.body).replace(/\s+/g, ' ').trim(); };
  p.count = (action) => p.calls.filter((c) => c.action === action).length;
  p.until = async (ok, what = String(ok)) => {
    for (let i = 0; i < 600; i += 1) { if (await ok()) { assert.doesNotMatch(p.shown(), /undefined|null|NaN|\[object/); return; } await new Promise((r) => { setTimeout(r, 2); }); }
    assert.fail(`${what} — болсонгүй. Дэлгэц: ${p.shown().slice(0, 400)}`);
  };
  p.rest = async () => { for (let i = 0; i < 8; i += 1) await new Promise((r) => { setTimeout(r, 2); }); };
  p.click = (sel, detail = 1) => p.$(sel).dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true, detail }));
  p.cards = () => p.$$('#olAhead a.card').map((a) => a.getAttribute('href').slice(1));
  p.listed = () => p.until(() => p.on('#olList') && (p.$('#olAhead a.card') || p.text('#olListMsg') === 'Ирэх онлайн үзлэг алга.'), 'жагсаалт');
  /** Үзлэг бүрэн нээгдсэн: хариулт, бүх зураг */
  p.opened = (n = 3) => p.until(() => p.on('#olBody') && p.$$('.shot img').length === n, `${n} зурагтай үзлэг`);
  p.back = () => { d.dispatchEvent(new w.Event('visibilitychange')); };
  w.eval(CODE);
  await p.until(() => p.on('#olGateBox') || p.on('#olApp'), 'эхний дэлгэц');
  return p;
}
/** Хариулт, зураг, нэр хаа ч үлдээгүй */
function clean(p, what) {
  assert.doesNotMatch(p.d.body.textContent, /Пенициллин|тууралт гарсан|Бат Болд|34 настай/, what);
  assert.deepEqual([p.blobs.size, p.$$('img[src^="blob:"]').length, p.d.title, p.$('#olAskNote').value], [0, 0, 'Онлайн үзлэг | SkinAid', ''], what);
}

test('нэвтрэлт: Google-ийн цонхоор; бүртгэлгүй хаягийг гаргаж, аль хаяг болохыг хэлнэ; цонх нээгдэхгүй бол юу хийхийг хэлнэ', async (t) => {
  const e = await env([ID, { answers: URGENT }]);
  const p = await page(t, e, { as: '', hash: `#${ID}` });
  assert.deepEqual([p.on('#olGateBox'), p.on('#olApp'), p.on('#olWait'), p.calls.length, p.text('#olLogin')], [true, false, false, 0, 'Google-ээр нэвтрэх']);
  const fail = async (code) => { p.popup = async () => { throw Object.assign(new Error('x'), { code }); }; p.click('#olLogin'); await p.rest(); return p.on('#olGateErr') ? p.text('#olGateErr') : ''; };
  assert.equal(await fail('auth/popup-closed-by-user'), 'Нэвтрэх цонх хаагдлаа. Дахин оролдоно уу.');
  assert.match(await fail('auth/network-request-failed'), /^Сүлжээний алдаа/);
  assert.match(await fail('auth/popup-blocked'), /Safari эсвэл Chrome дээр нээгээд.*\(auth\/popup-blocked\)\.$/);
  assert.equal(await fail('auth/cancelled-popup-request'), '', 'товчийг дахин дарсан: шинэ цонх нь нээлттэй');
  p.click('#olCopy');
  await p.until(() => p.text('#olCopy') === 'Хууллаа');
  assert.equal(p.copied, `${DOCTOR_PAGE}#${ID}`, 'үзлэгийн дугаартай нь хуулна');
  // Бүртгэлгүй хаяг
  p.popup = async () => 'hun@example.com';
  p.click('#olLogin');
  await p.until(() => p.on('#olGateErr'));
  assert.match(p.text('#olGateErr'), /^«hun@example\.com» хаяг эмчийн жагсаалтад алга/);
  assert.deepEqual([p.params.prompt, p.outs, p.on('#olApp'), p.text('#olLogin')], ['select_account', 1, false, 'Дахин нэвтрэх']);
  clean(p, 'бүртгэлгүй');
  // Зөв хаяг: захидлын холбоосоор ирсэн үзлэг нь шууд нээгдэнэ
  p.popup = async () => DOC1_MAIL;
  p.click('#olLogin');
  await p.opened();
  assert.deepEqual([p.text('#olWho'), p.on('#olGate'), p.text('#olGateErr'), p.calls.at(-1).id], [DOC1_MAIL, false, '', ID]);
  // Нэвтрэлт дуусвал шалтгааныг нь хэлнэ; сүлжээний саатлыг «нэвтрэлт дууссан» гэж хэлэхгүй
  p.token = Object.assign(new Error('x'), { code: 'auth/network-request-failed' });
  p.click('#olReload');
  await p.until(() => p.on('#olErr'));
  assert.match(p.text('#olErrText'), /^Сүлжээний алдаа/);
  assert.equal(p.on('#olBody'), true, 'өмнө уншсан нь харагдсаар байна');
  p.token = Object.assign(new Error('x'), { code: 'auth/user-token-expired' });
  p.click('#olReload');
  await p.until(() => p.on('#olGateErr'));
  assert.match(p.text('#olGateErr'), /^Нэвтрэлтийн хугацаа дууссан/);
  clean(p, 'нэвтрэлт дууссан');
});

test('жагсаалт: өдрөөр нь, асуумжийн төлөвтэй; эмч зөвхөн өөрийнхөө, админ бүгдийг эмчийн нэртэй нь; өнгөрсөн нь тусдаа', async (t) => {
  const e = await env(
    [ID, { answers: URGENT, booking: { startMs: Date.parse('2027-01-10T08:00:00Z') } }],
    [ID2, { booking: { startMs: Date.parse('2027-01-11T02:30:00Z') }, name: { firstName: 'Сараа' } }],
    [ID3, { answers: ANSWERS, booking: { startMs: Date.parse('2027-01-13T02:30:00Z'), doctor: DOC2 }, name: { firstName: 'Дорж' } }],
  );
  const p = await page(t, e);
  await p.listed();
  assert.deepEqual(p.cards(), [ID, ID2]);
  assert.deepEqual(p.$$('.day h2').map((n) => n.textContent), ['Өнөөдөр · 1-р сарын 10, Ням', 'Маргааш · 1-р сарын 11, Даваа']);
  assert.deepEqual(p.$$('a.card').map((a) => [...a.children].map((n) => [...n.children].map((x) => x.textContent).join('|') || n.textContent)), [
    ['16:00', 'Бат Болд', 'Яаралтай шинж|Асуумж ирсэн · 3 зураг'], ['10:30', 'Бат Сараа', 'Асуумж ирээгүй'],
  ]);
  assert.deepEqual(p.$$('a.card').map((a) => a.classList.contains('card--red')), [true, false]);
  assert.equal(p.on('#olPastBox'), false);
  assert.doesNotMatch(p.shown(), /Пенициллин|тууралт/, 'жагсаалтад хариулт гарахгүй');
  // Админ
  const a = await page(t, e, { as: ADMIN });
  await a.listed();
  assert.deepEqual([a.cards(), a.$$('.card__who small').map((n) => n.textContent)], [[ID, ID2, ID3], [`Эмч: ${DOC1.name}`, `Эмч: ${DOC1.name}`, `Эмч: ${DOC2.name}`]]);
  // Уншиж чадаагүй: өмнөх жагсаалт үлдэж, дахин оролдох товч гарна
  p.before = () => { throw DOWN; };
  p.click('#olListReload');
  await p.until(() => p.on('#olListErr'));
  assert.match(p.text('#olListErrText'), /^Жагсаалтыг уншиж чадсангүй\. Сүлжээний алдаа/);
  assert.deepEqual(p.cards(), [ID, ID2]);
  p.before = null;
  e.clock.t = Date.parse('2027-01-10T09:00:00Z');
  p.click('#olListRetry');
  await p.until(() => !p.on('#olListErr') && p.on('#olPastBox'));
  assert.deepEqual([p.cards(), p.text('#olPastH'), p.text('#olPast .day h2')], [[ID2], 'Өнгөрсөн үзлэг (1)', 'Өнөөдөр · 1-р сарын 10, Ням']);
  // Уншиж дуусахад фокус товчин дээрээ; энэ хооронд өөр товч руу шилжсэн бол булаахгүй
  assert.equal(p.d.activeElement.id, 'olListReload');
  let go;
  p.before = () => new Promise((r) => { go = r; });
  p.click('#olListReload');
  await p.until(() => go);
  p.$('#olLogout').focus();
  p.before = null; go();
  await p.until(() => !p.$('#olListReload').disabled);
  await p.rest();
  assert.equal(p.d.activeElement.id, 'olLogout');
  // Табдаа буцаж ирэхэд: минутаас хуучин бол л дахин уншина
  const n = p.count('list');
  p.back();
  await p.rest();
  assert.equal(p.count('list'), n);
  e.clock.t += 2 * MIN;
  p.back();
  await p.until(() => p.count('list') === n + 1);
  // Хоосон
  const none = await page(t, await env(), { as: DOC2_MAIL });
  await none.listed();
  assert.deepEqual([none.text('#olListMsg'), none.on('#olPastBox')], ['Ирэх онлайн үзлэг алга.', false]);
});

test('өнгөрсөн үзлэг олон: «Өмнөх үзлэгүүд» нь энэ эмчийн үзлэггүй хуудсыг алгасаж, байгааг нь нэмнэ; «Шинэчлэх»-эд алга болохгүй; бүтэлгүйтвэл хэлнэ', async (t) => {
  const e = await consultEnv({ photos: true });
  const total = 2 * DOCTOR_LIST_LIMIT + 20;
  // Энэ эмчийнх: хамгийн сүүлийн 3, хамгийн эртний 2; завсрынх нь бүгд өөр эмчийнх
  for (let n = 1; n <= total; n += 1) {
    const { id, ...data } = readConsult(bid(n), { state: 'booked', lastName: 'Бат', firstName: String(n), doctorId: n <= 3 || n > total - 2 ? DOC1.id : DOC2.id, startMs: T0 - n * HOUR, endMs: T0 - n * HOUR + 20 * MIN });
    await e.store.create(id, data);
  }
  const p = await page(t, e);
  await p.listed();
  const past = () => p.$$('#olPast a.card').map((a) => a.getAttribute('href').slice(1));
  assert.deepEqual([past(), p.text('#olPastH'), p.text('#olMore')], [[1, 2, 3].map(bid), 'Өнгөрсөн үзлэг (3+)', 'Өмнөх үзлэгүүд']);
  p.before = () => { throw DOWN; };
  p.$('#olMore').focus();
  p.click('#olMore');
  await p.until(() => p.on('#olMoreErr'));
  assert.match(p.text('#olMoreErr'), /^Уншиж чадсангүй\. Сүлжээний алдаа/);
  assert.deepEqual([past().length, p.$('#olMore').disabled, p.text('#olMore'), p.d.activeElement.id], [3, false, 'Өмнөх үзлэгүүд', 'olMore']);
  p.before = null;
  const n = p.count('list');
  p.click('#olMore');
  await p.until(() => past().length === 5);
  assert.deepEqual([past(), p.count('list') - n, p.text('#olPastH'), p.on('#olMore'), p.on('#olMoreErr')], [[1, 2, 3, total - 1, total].map(bid), 2, 'Өнгөрсөн үзлэг (5)', false, false]);
  assert.equal(p.d.activeElement.getAttribute('href'), `#${bid(total - 1)}`, 'шинээр нэмэгдсэн эхний мөр дээр');
  p.click('#olListReload');
  await p.until(() => !p.$('#olListReload').disabled);
  assert.deepEqual([past().length, p.on('#olMore')], [5, false], 'дахин уншихад нээсэн хуудсууд хэвээр');
  // Админ бүх эмчийнхийг: хоёр хуудасны зааг дээрх үзлэг давхардахгүй
  const a = await page(t, e, { as: ADMIN });
  await a.listed();
  const all = () => a.$$('#olPast a.card').map((x) => x.getAttribute('href').slice(1));
  a.click('#olMore');
  await a.until(() => all().length > DOCTOR_LIST_LIMIT);
  assert.deepEqual([all().length, new Set(all()).size], [2 * DOCTOR_LIST_LIMIT - 1, 2 * DOCTOR_LIST_LIMIT - 1]);
  // Дараагийн хуудасны хариу ирэхээс өмнө гарч, өөр эмч нэвтэрсэн: түүний жагсаалтад нэмэгдэхгүй
  let go;
  const slow = new Promise((r) => { go = r; });
  const nth = a.calls.length;
  a.after = (c) => (c === a.calls[nth] ? slow : null);
  a.click('#olMore');
  await a.until(() => a.calls.length > nth);
  a.popup = async () => DOC1_MAIL;
  a.click('#olLogout');
  await a.until(() => a.on('#olGateBox'));
  a.click('#olLogin');
  await a.until(() => a.text('#olPastH') === 'Өнгөрсөн үзлэг (3+)');
  go();
  await a.rest();
  assert.deepEqual([a.calls[nth].before > 0, all()], [true, [1, 2, 3].map(bid)]);
  // Сүүлийн үзлэгүүд нь бүгд өөр эмчийнх: хэсэг нь далдлагдахгүй, тоо нь худал «0» гэхгүй
  await e.fs.commit([1, 2, 3].map((k) => deleteWrite(`consults/${bid(k)}`)));
  const q = await page(t, e);
  await q.listed();
  assert.deepEqual([q.on('#olPastBox'), q.text('#olPastH'), q.on('#olMore'), q.$$('#olPast a.card').length], [true, 'Өнгөрсөн үзлэг', true, 0]);
});

test('үзлэг: хэн орох, анхаарах хариулт, бүх хариулт, зураг; HTML мэт бичвэр бичвэрээрээ; хариулаагүй нь хураангуй; буцахад мөр дээрээ', async (t) => {
  const answers = { ...URGENT, who: 'other', whoName: 'Бат Сараа', age: '7', guardian: 'Дорж Болормаа', relation: 'mother', guardianOk: true, story: '<img src=x onerror=alert(1)>\nХоёр дахь мөр', where: ['arm', 'leg'] };
  const e = await env([ID, { answers }], [ID2, { answers: ANSWERS, booking: { startMs: Date.parse('2027-01-13T02:30:00Z') } }]);
  const p = await page(t, e);
  await p.listed();
  p.click(`a.card[href="#${ID}"]`);
  await p.until(() => p.on('#olVisit'));
  assert.equal(p.text('#olName'), 'Бат Болд', 'жагсаалтаас мэдэгдэж байгаа нь шууд гарна');
  await p.opened();
  assert.deepEqual(['#olTime', '#olPatient', '#olDoctor'].map(p.text), ['1-р сарын 12, Мягмар · 10:00–10:20', 'Үзлэгт орох: Бат Сараа, 7 настай, эрэгтэй', `Эмч: ${DOC1.name}`]);
  const meet = p.$('#olActs a');
  assert.deepEqual([meet.href, meet.target, meet.rel, meet.textContent], [e.doc(ID).inv.meet, '_blank', 'noopener noreferrer', 'Google Meet нээх']);
  assert.deepEqual([p.text('#olMarksH'), p.$('#olMarks').classList.contains('box--red')], ['Яаралтай шинж тэмдэглэсэн', true]);
  assert.ok(p.on('#olCall'));
  assert.match(p.text('#olCall'), /үзлэгийн цагийг хүлээлгүй үйлчлүүлэгч рүү залгаарай\. Дугаар нь ресепшнд бий: 7600-0505$/);
  assert.equal(p.text('#olTags'), 'Яаралтай шинжХүүхэдАсуумж ирсэн · 3 зураг');
  assert.equal(p.on('#olNote'), false);
  // PDF-ийн нэр: үзлэгт орсон хүн
  p.click('#olPrint');
  await p.until(() => p.printed);
  assert.equal(p.printed, 'Онлайн үзлэг Бат Сараа 2027-01-12');
  assert.deepEqual(p.$$('#olMarkList strong').map((n) => n.textContent), ['Уруул, нүүр, хэл, хоолой хавагнах эсвэл амьсгалахад хэцүү', 'Тийм', 'Пенициллин']);
  // Хариулт: анхны асуултын бичвэрээр; олон сонголт тус тусдаа мөр; зөвшөөрөл хамгийн сүүлд
  const answer = (q) => { const dt = p.$$('.qa dt').find((n) => n.textContent === q); return dt && [...(dt.nextSibling.querySelector('ul')?.children ?? [dt.nextSibling])].map((n) => n.textContent); };
  assert.deepEqual([answer('Биеийн аль хэсэгт вэ?'), answer('Арьсны асуудлынхаа талаар дэлгэрэнгүй бичнэ үү')], [['Гар', 'Хөл'], ['<img src=x onerror=alert(1)>\nХоёр дахь мөр']]);
  assert.equal(p.$$('#olAnswers img').length, 0);
  assert.deepEqual([p.$$('#olAnswers h2').at(0).textContent, p.$$('#olAnswers h2').at(-1).textContent], ['Үзлэгт орох хүн', 'Эхлэхийн өмнө']);
  assert.match(p.text('.skipped'), /^Хариулаагүй: Юунаас болж эхэлсэн/);
  assert.equal(answer('Юунаас болж эхэлсэн, ямар үед сэдэрдэг гэж боддог вэ?'), undefined);
  // Зураг: шошго тусдаа бүлэгт; Blob нь серверийнхтэй ижил
  assert.deepEqual([p.text('#olPhotosH'), p.$$('#olPhotoSets h3').map((n) => n.textContent), p.$$('.shots').map((n) => n.children.length)], ['Зураг (3)', ['Эм, тосны шошго'], [2, 1]]);
  assert.deepEqual([...p.blobs.values()].map((b) => b.type), Array(3).fill('image/jpeg'));
  assert.deepEqual(p.$$('.shot img').map((n) => n.alt), [1, 2, 3].map((n) => `${n}-р зураг, дарж томруулна`));
  assert.equal(p.on('#olLog'), false, 'хэн нээснийг зөвхөн админ харна');
  assert.deepEqual([e.see === undefined, p.count('visit')], [false, 1]);
  // Буцах: түүхээр, үзэж байсан мөр дээрээ; үзлэгийнхээс юу ч үлдэхгүй
  p.click('#olBack');
  await p.until(() => p.on('#olList') && p.d.activeElement.getAttribute('href') === `#${ID}`);
  assert.deepEqual([p.w.location.hash, p.blobs.size, p.$('#olAnswers').children.length, p.text('#olPatient')], ['', 0, 0, '']);
  // Энгийн асуумж: улаангүй; яаралтай шинжгүй
  p.click(`a.card[href="#${ID2}"]`);
  await p.opened();
  assert.deepEqual([p.text('#olPatient'), p.on('#olMarks'), p.on('#olCall'), p.text('#olTags')], ['34 настай, эрэгтэй', false, false, 'Асуумж ирсэн · 3 зураг']);
  // Админ: нээсэн хүмүүс, шинээсээ
  e.clock.t += MIN;
  const a = await page(t, e, { as: ADMIN, hash: `#${ID}` });
  await a.opened();
  assert.deepEqual([a.on('#olLog'), a.$$('#olLogList li').map((n) => n.textContent.split(' · ')[1])], [true, [ADMIN, DOC1_MAIL]]);
  // Захидлаас шууд ирсэн: «Жагсаалт» нь өмнөх сайт руу биш, жагсаалт руу
  a.click('#olBack');
  await a.listed();
  assert.equal(a.w.location.href, DOCTOR_PAGE);
});

test('асуумж ирээгүй, зураггүй, цуцлагдсан үзлэг: шалтгаан нь бичигдэнэ; өөр эмчийн, байхгүй үзлэг нээгдэхгүй', async (t) => {
  const priv = { ...ANSWERS, where: ['private'], noPhoto: true };
  const e = await env([ID, {}], [ID2, { answers: priv, shots: [] }], [ID3, { booking: { doctor: DOC2 } }]);
  const p = await page(t, e, { hash: `#${ID}` });
  await p.until(() => p.on('#olNote'));
  assert.equal(p.text('#olNote'), 'Асуумж хараахан ирээгүй байна. Ирмэгц эмчид и-мэйлээр мэдэгдэнэ.');
  assert.deepEqual([p.on('#olBody'), p.on('#olPrint'), p.on('#olActs a')], [false, false, true]);
  p.w.location.hash = `#${ID2}`;
  await p.until(() => p.on('#olBody'));
  assert.deepEqual([p.text('#olPhotosH'), p.on('#olAskOpen')], ['Зураг', false], 'ийм зургийг дахин хүсэх товчгүй');
  assert.match(p.text('#olPhotoSets'), /^Зураг оруулаагүй: асуудал нь нууц эрхтэн орчимд гэж тэмдэглэсэн\. Ийм зургийг онлайнаар авдаггүй/);
  assert.deepEqual([(await e.see(DOC1_MAIL, 'ask', { id: ID2 })).json.error, e.doc(ID2).form.ask ?? 0], ['closed', 0]);
  for (const id of [ID3, bid(9)]) {
    p.w.location.hash = `#${id}`;
    await p.until(() => p.on('#olErr'));
    assert.match(p.text('#olErrText'), /^Энэ үзлэг танд харагдахгүй байна/);
    assert.deepEqual([p.text('#olName'), p.text('#olTime'), p.on('#olBody'), p.on('#olNote')], ['Онлайн үзлэг', '', false, false]);
  }
  // Үйлчлүүлэгч хариултаа устгуулсан: эмч «хараахан ирээгүй» гэж хүлээхгүй
  await e.admin.handle({ action: 'visit-erase', id: ID2, how: 'form' }, { email: ADMIN }, e.clock.t);
  p.w.location.hash = `#${ID2}`;
  await p.until(() => p.on('#olNote'));
  assert.deepEqual([p.text('#olNote'), p.on('#olBody'), p.text('#olTags')], ['Үйлчлүүлэгчийн хариулт, зургийг устгасан байна.', false, 'Асуумж устгасан']);
  e.fub.set(ID, { status: 'cancelled' });
  await e.pass(20 * MIN);
  p.w.location.hash = `#${ID}`;
  await p.until(() => /цуцлагдсан/.test(p.text('#olNote')));
  assert.deepEqual([p.text('#olNote'), p.on('#olActs a')], ['Энэ үзлэг цуцлагдсан.', false]);
  p.w.location.hash = '#junk';
  await p.listed();
});

test('яаралтай шинжтэй үзлэгийг хийсэн бол «залгаарай» гэхгүй; өөр насанд хүрсэн хүн орох бол тэмдэгтэй; и-мэйл засагдахаас өмнөх холбоосоор ирсэн асуумжид сануулга', async (t) => {
  const e = await env([ID, { answers: { ...URGENT, who: 'other', whoName: 'Дорж Сараа' } }], [ID2, { answers: ANSWERS, booking: { startMs: T0 + 3 * DAY, endMs: T0 + 3 * DAY + 20 * MIN } }]);
  await e.runner.fixEmail(ID2, 'zassan@example.org', { admin: true });
  const p = await page(t, e);
  await p.listed();
  assert.deepEqual(p.$$('#olAhead a.card .tags').map((n) => n.textContent), ['Яаралтай шинжӨөр хүн орноАсуумж ирсэн · 3 зураг', 'Асуумж ирсэн · 3 зураг']);
  p.click(`a.card[href="#${ID2}"]`);
  await p.opened();
  assert.ok(p.on('#olNote'));
  assert.match(p.text('#olNote'), /и-мэйл хаяг засагдахаас өмнөх холбоосоор ирсэн: өөр хүн бөглөсөн байж болзошгүй/);
  p.click('#olBack');
  await p.listed();
  e.clock.t = T0 + 2 * DAY;
  p.click(`a.card[href="#${ID}"]`);
  await p.opened();
  assert.deepEqual([p.on('#olCall'), p.on('#olNote')], [true, false]);
  p.click('#olDone');
  await p.until(() => p.text('#olStatus') === 'Үзлэг хийсэн гэж тэмдэглэлээ.');
  assert.deepEqual([p.on('#olMarks'), p.on('#olCall')], [true, false]);
});

test('нээлттэй байх хооронд хариулт нь устсан, захиалга нь цуцлагдсан: дэлгэц, санах ойд үлдэхгүй; хийсэн үзлэгийнх үлдэж, шалтгаан нь бичигдэнэ', async (t) => {
  const e = await env([ID, { answers: URGENT }], [ID2, { answers: ANSWERS, booking: { startMs: Date.parse('2027-01-13T02:30:00Z') } }]);
  const p = await page(t, e);
  await p.listed();
  p.click(`a.card[href="#${ID}"]`);
  await p.opened();
  p.click('#olAskOpen');
  p.$('#olAskNote').value = 'Зүүн хацраа.';
  await e.admin.handle({ action: 'visit-erase', id: ID, how: 'form' }, { email: ADMIN }, e.clock.t);
  p.click('#olReload');
  await p.until(() => p.on('#olNote'));
  assert.deepEqual([p.text('#olNote'), p.on('#olBody'), p.on('#olAsk'), p.text('#olName')], ['Үйлчлүүлэгчийн хариулт, зургийг устгасан байна.', false, false, 'Бат Болд']);
  assert.doesNotMatch(p.d.body.textContent, /Пенициллин|34 настай/);
  assert.deepEqual([p.blobs.size, p.$('#olAskNote').value, ...['#olAnswers', '#olMarkList', '#olPhotoSets'].map((x) => p.$(x).children.length)], [0, '', 0, 0, 0]);
  p.click('#olBack');
  await p.until(() => p.on('#olList'));
  assert.equal(p.text(`a.card[href="#${ID}"] .tags`), 'Асуумж устгасан', 'жагсаалт дахин уншилгүй зөв');
  // Хийсэн үзлэгийн захиалгыг дараа нь цуцалсан
  e.clock.t = e.fub.rows.get(ID2).endMs;
  await e.see(DOC1_MAIL, 'done', { id: ID2, on: true });
  e.fub.set(ID2, { status: 'cancelled', pay: 'refunded' });
  await e.pass(HOUR, 20 * MIN);
  p.w.location.hash = `#${ID2}`;
  await p.opened();
  assert.deepEqual([p.text('#olNote'), p.$$('#olTags .tag').map((n) => n.textContent), p.on('#olActs a'), p.$('#olDone'), p.on('#olAskOpen')], ['Үзлэг хийсний дараа захиалгыг нь цуцалсан.', ['Үзлэг хийсэн', 'Цуцлагдсан'], false, null, false]);
});

test('зураг: гурваар нь зэрэг татна; татагдаагүй нь дахин ачаалагдана; томоор үзэхэд сум, товчоор солигдоно', async (t) => {
  const e = await env([ID, { answers: ANSWERS, shots: Array(7).fill('skin') }]);
  const p = await page(t, e);
  await p.listed();
  let bad = 1;
  p.before = async (c) => { if (c.action !== 'photo') return null; await p.rest(); if (bad) { bad -= 1; throw DOWN; } return null; };
  p.most = 0;
  p.click('a.card');
  await p.until(() => p.$$('.shot img').length === 6 && p.$$('.shot.is-bad').length === 1);
  assert.deepEqual([p.most, p.count('photo'), p.text('.is-bad')], [3, 7, 'Ачаалагдсангүй. Дахин ачаалах']);
  p.click('#olPrint');
  await p.until(() => p.printed);
  assert.deepEqual([p.text('#olStatus'), p.$('#olStatus').classList.contains('is-err')], ['1 зураг татагдаагүй тул хэвлэсэн хуудсанд орохгүй.', true]);
  p.w.dispatchEvent(new p.w.Event('afterprint'));
  p.click('.shot.is-bad');
  await p.opened(7);
  assert.equal(p.count('photo'), 8);
  // Томоор: хуруугаар нээхэд фокус дугаар дээр (Safari товчийг хүрээлэхгүй), гараар нээхэд хөтчийнхөөрөө
  p.click('.shot');
  assert.deepEqual([p.on('#olZoom'), p.text('#olZoomN'), p.d.activeElement.id], [true, 'Зураг 1 / 7', 'olZoomN']);
  const src = () => p.$('#olZoomImg').getAttribute('src');
  const first = src();
  assert.equal(first, p.$('.shot img').getAttribute('src'));
  const key = (k) => p.$('#olZoom').dispatchEvent(new p.w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  key('ArrowLeft');
  assert.equal(p.text('#olZoomN'), 'Зураг 7 / 7');
  key('ArrowRight');
  p.click('#olZoomNext');
  assert.deepEqual([p.text('#olZoomN'), src() === first, p.$('#olZoomImg').alt], ['Зураг 2 / 7', false, '2-р зураг']);
  p.click('#olZoomPrev');
  p.click('#olZoomClose');
  assert.deepEqual([p.on('#olZoom'), src()], [false, null]);
  // «Шинэчлэх»: татсан зургаа дахин татахгүй
  p.click('#olReload');
  await p.until(() => p.count('visit') === 2 && p.text('#olStatus') === '');
  await p.opened(7);
  assert.deepEqual([p.count('photo'), p.blobs.size], [8, 7]);
  // Сангаас устсан зураг: дахин оролдох нь утгагүй
  const [gone] = e.photos.of(ID);
  await e.photos.remove(ID, gone);
  const q = await page(t, e, { hash: `#${ID}` });
  await q.until(() => q.$$('.shot img').length === 6 && q.$('.is-gone'));
  assert.equal(q.text('.is-gone'), 'Энэ зураг устгагдсан байна.');
  const n = q.count('photo');
  q.click('.is-gone');
  await q.rest();
  assert.equal(q.count('photo'), n);
});

test('зураг дахин хүсэх: бэлэн тайлбар нэмэгдэнэ; илгээсний дараа төлөв нь гарна; бүтэлгүйтвэл бичсэн нь үлдэнэ; хариу алдагдвал «тодорхойгүй»', async (t) => {
  const e = await env([ID, { answers: ANSWERS }]);
  const p = await page(t, e, { hash: `#${ID}` });
  await p.opened();
  p.click('#olAskOpen');
  assert.deepEqual([p.on('#olAsk'), p.d.activeElement.id], [true, 'olAskNote']);
  assert.match(p.text('#olAsk'), /захидалд биш, асуумжийн хуудсанд/);
  const note = p.$('#olAskNote');
  p.click('.hint-btn');
  p.click('.hint-btn');
  assert.equal(note.value, 'Илүү ойроос, тод авна уу.', 'давхардахгүй');
  note.value = '  Зүүн хацраа.';
  p.$$('.hint-btn')[1].click();
  assert.equal(note.value, 'Зүүн хацраа. Өдрийн гэрэлд дахин авна уу.');
  const submit = () => p.$('#olAskForm').dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true }));
  // Хүсэлт хүрээгүй
  p.before = () => { throw DOWN; };
  submit();
  await p.until(() => p.$('#olStatus').classList.contains('is-err'));
  assert.equal(p.text('#olStatus'), 'Хариу ирсэнгүй: хийгдсэн эсэх тодорхойгүй. «Шинэчлэх» дарж шалгана уу.');
  assert.deepEqual([p.on('#olAsk'), note.value, p.on('#olAskOpen'), p.on('#olAsked'), e.doc(ID).form.ask], [false, 'Зүүн хацраа. Өдрийн гэрэлд дахин авна уу.', true, false, 0]);
  p.before = null;
  const mails = () => e.g.mails.filter((m) => m.to === 'bold@example.com').length;
  const had = mails();
  e.clock.t += MIN;
  submit();
  submit();
  await p.until(() => p.on('#olAsked'));
  assert.deepEqual([p.count('ask'), mails() - had], [2, 1], 'давхар дарахад нэг л хүсэлт, нэг захидал');
  assert.deepEqual([p.text('#olStatus'), p.on('#olAskOpen'), note.value, p.d.activeElement.id], ['Хүсэлтийг илгээлээ. Үйлчлүүлэгчид захидал очно.', false, '', 'olPhotosH']);
  assert.match(p.text('#olAsked'), /^Зураг дахин хүссэн: 2027-01-10 10:06\. Үйлчлүүлэгч хараахан илгээгээгүй\. Тайлбар: Зүүн хацраа\. Өдрийн гэрэлд дахин авна уу\.$/);
  assert.deepEqual(p.$$('#olTags .tag').map((n) => n.textContent), ['Зураг дахин хүссэн']);
  // Үйлчлүүлэгч шинэ зураг нэмсэн: шинэ багц нь эхэнд, огноотой; зөвхөн шинийг татна
  const got = p.count('photo');
  e.clock.t += HOUR;
  await e.upload(ID, photoOf({ fill: 90 }));
  await e.ask('add', ID);
  p.click('#olReload');
  await p.opened(4);
  assert.deepEqual([p.$$('#olPhotoSets h3').map((n) => n.textContent), p.count('photo') - got, p.on('#olAskOpen')], [['Нэмж илгээсэн, 2027-01-10 11:06', 'Асуумжтай хамт илгээсэн', 'Эм, тосны шошго'], 1, true]);
  // Сервер хийсэн ч хариу нь алдагдсан
  p.after = () => { throw DOWN; };
  e.clock.t += MIN;
  p.click('#olAskOpen');
  submit();
  await p.until(() => p.$('#olStatus').classList.contains('is-err'));
  p.after = null;
  p.click('#olReload');
  await p.until(() => p.on('#olAsked'));
  assert.equal(p.on('#olAskOpen'), false);
});

test('зураг дахин хүсэх: захидал нь явсан эсэхийг үнэнээр нь хэлнэ — очсон эсэх тодорхойгүй бол дахин хүсэж болно; туршилтын үзлэгт захидал явахгүй', async (t) => {
  const e = await env([ID, { answers: ANSWERS }]);
  const p = await page(t, e, { hash: `#${ID}` });
  await p.opened();
  const submit = () => p.$('#olAskForm').dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true }));
  e.clock.t += MIN;
  const toGuest = (url, init) => url.includes('gmail') && Buffer.from(JSON.parse(init.body).raw, 'base64url').toString('utf8').includes('To: <bold@example.com>');
  for (let i = 0; i < 2; i += 1) e.g.failNext.push({ match: toGuest, throw: Object.assign(new Error('t'), { name: 'TimeoutError' }) });
  p.click('#olAskOpen');
  assert.match(p.text('#olAsk'), /Үйлчлүүлэгчид захидал очно\. Тайлбар нь захидалд биш, асуумжийн хуудсанд нь харагдана\. Нууц эрхтэн орчмын зургийг онлайнаар хүсэхгүй\./);
  submit();
  await p.until(() => p.on('#olAsked'));
  assert.equal(p.text('#olStatus'), 'Хүсэлтийг хадгаллаа. Захидлынх нь байдлыг зургийн дээр харна уу.');
  assert.match(p.text('#olAsked'), /Үйлчлүүлэгч хараахан илгээгээгүй\. Захидал нь явж байна\.$/);
  assert.equal(p.on('#olAskOpen'), false, 'хариу ирээгүй захидлыг шалгагч ганц удаа өөрөө давтана');
  await e.pass(10 * MIN);
  p.click('#olReload');
  await p.until(() => /тодорхойгүй/.test(p.text('#olAsked')));
  assert.match(p.text('#olAsked'), /Үйлчлүүлэгч хараахан илгээгээгүй\. Захидал нь очсон эсэх тодорхойгүй: дахин хүсэж болно\.$/);
  assert.equal(p.on('#olAskOpen'), true);
  // Google татгалзсан: захидал нь дараагийн шалгалтаар явна
  e.clock.t += 5 * MIN;
  e.g.failNext.push({ match: toGuest, status: 429, body: {} });
  p.click('#olAskOpen');
  submit();
  await p.until(() => p.count('ask') === 2 && !/Хадгалж/.test(p.text('#olStatus')));
  assert.equal(p.text('#olStatus'), 'Хүсэлтийг хадгаллаа. Захидлынх нь байдлыг зургийн дээр харна уу.');
  assert.match(p.text('#olAsked'), /хараахан илгээгээгүй\. Захидал нь удахгүй явна\.$/);
  await e.pass(20 * MIN);
  p.click('#olReload');
  await p.until(() => /илгээгээгүй\.$/.test(p.text('#olAsked')));
  assert.equal(p.on('#olAskOpen'), false, 'захидал нь очсон: давтан хүсэхгүй');
  // Туршилтын үзлэг
  const { visit } = (await e.admin.handle({ action: 'form-sample' }, { email: ADMIN }, e.clock.t)).body;
  for (const n of [1, 2]) await e.upload(visit.id, photoOf({ fill: 70 + n }));
  await e.ask('submit', visit.id, { v: FORM_VERSION, answers: ANSWERS });
  e.clock.t += MIN;
  const a = await page(t, e, { as: ADMIN, hash: `#${visit.id}` });
  await a.opened(2);
  a.click('#olAskOpen');
  assert.match(a.text('#olAsk'), /Туршилтын үзлэгт захидал явахгүй\. Тайлбар нь асуумжийн хуудсанд нь харагдана\./);
  const mails = e.g.mails.length;
  a.$('#olAskForm').dispatchEvent(new a.w.Event('submit', { bubbles: true, cancelable: true }));
  await a.until(() => a.on('#olAsked'));
  assert.deepEqual([a.text('#olStatus'), e.g.mails.length - mails], ['Хүсэлтийг хадгаллаа. Туршилтын үзлэгт захидал явдаггүй.', 0]);
  assert.match(a.text('#olAsked'), /хараахан илгээгээгүй\.$/);
});

test('«Үзлэг хийсэн»: цаг ойртмогц гарна (Meet-ээс буцаж ирэхэд өөрөө); буцааж болно; бүтэлгүйтвэл нүд өмнөхдөө', async (t) => {
  const e = await env([ID, { answers: ANSWERS }]);
  const p = await page(t, e);
  await p.listed();
  p.click('a.card');
  await p.opened();
  assert.equal(p.$('#olDone'), null);
  e.clock.t = e.fub.rows.get(ID).endMs;
  p.back();
  await p.until(() => p.$('#olDone'));
  const tick = () => { p.$('#olDone').focus(); p.$('#olDone').click(); };
  p.before = () => { throw DOWN; };
  tick();
  await p.until(() => p.$('#olStatus').classList.contains('is-err'));
  assert.deepEqual([p.$('#olDone').checked, p.$('#olDone').disabled], [false, false]);
  p.before = null;
  tick();
  assert.equal(p.$('#olDone').disabled, true);
  await p.until(() => p.text('#olStatus') === 'Үзлэг хийсэн гэж тэмдэглэлээ.');
  assert.deepEqual([e.doc(ID).doneAt, p.$('#olDone').checked, p.d.activeElement.id], [e.clock.t, true, 'olDone']);
  assert.deepEqual(p.$$('#olTags .tag').map((n) => n.textContent), ['Үзлэг хийсэн']);
  p.click('#olBack');
  await p.until(() => p.on('#olList'));
  assert.equal(p.text('a.card .tags'), 'Үзлэг хийсэн', 'жагсаалт дахин уншилгүй шинэчлэгдэнэ');
  p.click('a.card');
  await p.opened();
  tick();
  await p.until(() => e.doc(ID).doneAt === 0 && !p.$('#olDone').checked);
  // Дууссанаас 3 цагийн дараа Meet товч алга
  e.clock.t += 3 * HOUR + MIN;
  p.click('#olReload');
  await p.until(() => !p.on('#olActs a'));
});

test('эрхээ алдсан эмч: дараагийн уншилт, үйлдэл дээр хариулт, зураг дэлгэцээс арилна', async (t) => {
  for (const act of ['#olReload', 'ask']) {
    const e = await env([ID, { answers: URGENT }]);
    const p = await page(t, e);
    await p.listed();
    p.click('a.card');
    await p.opened();
    e.fub.set(ID, { doctor: DOC2 });
    await e.pass(20 * MIN);
    if (act === 'ask') { p.click('#olAskOpen'); p.$('#olAskForm').dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true })); } else p.click(act);
    await p.until(() => p.on('#olErr'));
    assert.match(p.text('#olErrText'), /^Энэ үзлэг танд харагдахгүй байна/);
    assert.deepEqual([p.on('#olBody'), p.on('#olAsk'), p.$('#olAnswers').children.length], [false, false, 0]);
    clean(p, act);
    p.click('#olBack');
    await p.listed();
    assert.deepEqual(p.cards(), []);
  }
});

test('гарах, өөр үзлэг рүү шилжих: удаан ирсэн хариу шинэ дэлгэцэнд орохгүй; хөтчид юу ч хадгалагдахгүй; хэвлэх үед л нэр гарчигт', async (t) => {
  const e = await env([ID, { answers: URGENT }], [ID2, { answers: ANSWERS, name: { firstName: 'Сараа' }, booking: { startMs: Date.parse('2027-01-13T02:30:00Z') } }]);
  const p = await page(t, e, { hash: `#${ID}` });
  await p.opened();
  // Хэвлэх
  p.click('#olPrint');
  await p.until(() => p.printed);
  assert.deepEqual([p.printed, p.text('#olPaper')], ['Онлайн үзлэг Бат Болд 2027-01-12', 'Үзлэг: 2027-01-12 10:00. Асуумж ирсэн: 2027-01-10 10:05.']);
  p.w.dispatchEvent(new p.w.Event('afterprint'));
  assert.equal(p.d.title, 'Онлайн үзлэг | SkinAid');
  // Удаан хариу
  let go;
  const wait = new Promise((r) => { go = r; });
  p.after = (c) => (c.action === 'visit' && c.id === ID ? wait : null);
  p.click('#olReload');
  await p.rest();
  p.w.location.hash = `#${ID2}`;
  await p.until(() => p.text('#olName') === 'Бат Сараа' && p.$$('.shot img').length === 3);
  go();
  await p.rest();
  assert.equal(p.text('#olName'), 'Бат Сараа');
  assert.doesNotMatch(p.d.body.textContent, /Пенициллин/);
  // Удаан үйлдэл: хариу нь ирэхэд өөр үзлэг нээлттэй байна
  p.w.location.hash = `#${ID}`;
  await p.until(() => p.text('#olName') === 'Бат Болд' && p.$$('.shot img').length === 3);
  const late = new Promise((r) => { go = r; });
  p.after = (c) => (c.action === 'ask' ? late : null);
  p.click('#olAskOpen');
  p.$('#olAskForm').dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true }));
  await p.until(() => e.doc(ID).form.ask > 0);
  p.w.location.hash = `#${ID2}`;
  await p.until(() => p.text('#olName') === 'Бат Сараа' && p.$$('.shot img').length === 3);
  go();
  await p.rest();
  assert.deepEqual([p.text('#olName'), p.text('#olStatus'), p.on('#olAsked'), p.$('#olAskOpen').disabled], ['Бат Сараа', '', false, false]);
  assert.doesNotMatch(p.d.body.textContent, /Пенициллин/);
  p.after = null;
  // Гарах
  p.click('#olLogout');
  await p.until(() => p.on('#olGateBox'));
  assert.deepEqual([p.outs, p.on('#olApp'), p.on('#olGateErr'), p.text('#olWho')], [1, false, false, '']);
  clean(p, 'гарсан');
  assert.deepEqual([p.w.localStorage.length, p.w.sessionStorage.length, p.d.cookie], [0, 0, '']);
  // Гарсны дараа ирсэн жагсаалт: энэ төхөөрөмж дээр дараа нь нэвтэрсэн эмчид харагдахгүй (нэвтрэхээс нь өмнө ч, дараа нь ч ирсэн)
  for (const early of [true, false]) {
    const q = await page(t, e);
    await q.listed();
    const slow = new Promise((r) => { go = r; });
    let open;
    const next = new Promise((r) => { open = r; });
    q.after = (c) => (c === q.calls[1] ? slow : null);
    q.before = (c) => (c === q.calls[2] ? next.then(() => null) : null);
    q.click('#olListReload');
    await q.until(() => q.count('list') === 2);
    q.click('#olLogout');
    await q.until(() => q.on('#olGateBox'));
    if (early) { go(); await q.rest(); }
    q.popup = async () => DOC2_MAIL;
    q.click('#olLogin');
    await q.until(() => q.on('#olList') && q.count('list') === 3);
    assert.deepEqual([q.cards(), q.text('#olListMsg'), q.text('#olWho')], [[], 'Ачаалж байна…', DOC2_MAIL]);
    assert.doesNotMatch(q.d.body.textContent, /Бат/);
    open();
    await q.until(() => q.text('#olListMsg') === 'Ирэх онлайн үзлэг алга.');
    go(); await q.rest();
    // Үзлэг нээж буцахад жагсаалт эхлээд санах ойгоос зурагдана (шинэ уншилт нь хараахан ирээгүй)
    q.before = (c) => (c.action === 'list' ? new Promise(() => {}) : null);
    q.w.location.hash = `#${ID}`;
    await q.until(() => q.on('#olVisit') && q.count('visit') === 1);
    q.w.location.hash = '';
    await q.until(() => q.on('#olList'));
    assert.deepEqual([q.cards(), q.text('#olListMsg')], [[], 'Ирэх онлайн үзлэг алга.']);
  }
});

test('хуудсын аюулгүй байдал: хайлтад орохгүй, гадны юм = зөвхөн Google-ийн нэвтрэлт, CSP; innerHTML, хадгалалт, лог алга', async () => {
  assert.ok(otherHtml.includes('admin/online/index.html'));
  assert.ok(DOCTOR_PAGE.endsWith('/admin/online'));
  assert.match(HTML, /<meta name="robots" content="noindex, nofollow">/);
  assert.doesNotMatch(HTML, /\sstyle=|<style|\son[a-z]+=|https?:\/\/|<script(?![^>]*\ssrc="\/admin\/online\.js)/);
  assert.equal(HTML.match(/<script/g).length, 1);
  const { headers } = JSON.parse(read('vercel.json'));
  const csp = Object.fromEntries(headers.find((h) => h.source === '/admin/online').headers.find((h) => h.key === 'Content-Security-Policy').value.split('; ').map((x) => { const [k, ...v] = x.split(' '); return [k, v.join(' ')]; }));
  assert.deepEqual([csp['default-src'], csp['style-src'], csp['base-uri'], csp['form-action'], csp['frame-ancestors'], csp['img-src']], ["'none'", "'self'", "'none'", "'none'", "'none'", "'self' blob:"]);
  assert.doesNotMatch(Object.values(csp).join(' '), /unsafe|\*|data:|http:/);
  // Импорт: Firebase-ийн app, auth + өөрийн цэвэр файлууд. Firestore, App Check, админы модуль алга
  const from = (code) => [...code.matchAll(/from '([^'?]+)/g)].map((m) => m[1]).sort();
  assert.deepEqual(from(PAGE), ['../assets/js/firebase-config.js', './consult-tools.js', './online-lib.js', 'https://www.gstatic.com/firebasejs/12.16.0/firebase-app.js', 'https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js'].sort());
  assert.deepEqual([from(LIB), from(TOOLS), from(read('admin/consult-lib.js'))], [['./consult-lib.js'], [], []]);
  for (const code of [PAGE, LIB, TOOLS]) assert.doesNotMatch(code.replace(/\/\*[\s\S]*?\*\/|\/\/ .*$/gm, ''), /innerHTML|outerHTML|insertAdjacent|document\.write|localStorage|sessionStorage|indexedDB|cookie|console\.|eval\(/);
  assert.equal((PAGE + LIB + TOOLS).match(/\bfetch\(/g).length, 1);
  // Тайлбарын хязгаар нь серверийнхтэй ижил
  assert.equal(Number(/id="olAskNote"[^>]*maxlength="(\d+)"/.exec(HTML)[1]), ASK_NOTE_MAX);
});
