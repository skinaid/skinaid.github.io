// «Онлайн үзлэг» — БОГИНО ЗАХИДЛУУД (flow.js wantedNote, notice-mail.js): эмчид асуумж, нэмэлт зураг ирснийг; үйлчлүүлэгчид өмнөх өдрийн
// болон 3 цагийн өмнөх сануулга. Мэдээ бүр НЭГ удаа, зөв хүнд, зөв цагт; эрүүл мэндийн мэдээлэл захидалд орохгүй. Эмчийн «зураг дахин авах»
// хүсэлт = consult-doctor.test.mjs. Сүлжээгүй. Бүх нэр, хаяг ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { FORM_VERSION } from '../../assets/js/consult-form-schema.js';
import { flagsOf, LEASE_MS, readConsult, wantedNote } from '../../api/_lib/consult/flow.js';
import { noticeMail } from '../../api/_lib/consult/notice-mail.js';
import { OPEN_ASKED_MS } from '../../api/_lib/consult/forms.js';
import { DOCTOR_PAGE, FORM_PAGE } from '../../api/_lib/consult/tokens.js';
import { ANSWERS, bid, consultEnv, DAY, DOC1, DOC1_MAIL, DOC2, DOC2_MAIL, GUEST, HOUR, MIN, photoOf, T0 } from './_consult-env.mjs';

const ID = bid(1);
const isMail = (u) => u.includes('gmail');
const all = (e, from = 0) => e.g.mails.slice(from).map((m) => ({ to: m.to, ...e.g.mailParts(m.mime) }));
/** Урилга, түүний цуцлалт, шилжилтээс (consult-letters.test.mjs) бусад захидал: [хаяг, гарчгийн эхний хэсэг, хэзээ биш] */
const notes = (e) => all(e).map((m) => [m.to, m.subject.split(':')[0]]).filter(([, s]) => !/урилга|товлогдлоо|өөрчлөгдлөө|солигдлоо|шинэчлэгдлээ|цуцлагдлаа|шилжлээ/.test(s));
async function booked(o = {}, booking = {}) {
  const e = await consultEnv({ photos: true, ...o });
  await e.register(ID, {}, booking);
  e.fub.pay(ID);
  await e.pass(5 * MIN);
  return e;
}
async function fill(e, answers = ANSWERS) {
  for (let i = 0; i < 2; i += 1) assert.equal((await e.upload(ID, photoOf())).status, 200);
  assert.equal((await e.ask('submit', ID, { v: FORM_VERSION, answers })).json.form.state, 'sent');
}
const start = (e) => e.fub.rows.get(ID).startMs;
/** Үзлэг эхлэхээс `ms` өмнөх мөч хүртэл 5 минут тутмын шалгагчтай урагшлуулна */
const until = (e, ms, step = 5 * MIN) => e.pass(start(e) - ms - e.clock.t, step);
const flags = async (e) => flagsOf(readConsult(ID, e.doc(ID)), { ...(await e.store.settings(true)), forms: e.photos.state.on }, e.clock.t);

test('асуумж ирмэгц эмчид НЭГ захидал: 5 минутын дотор, нэр, хариултгүй, зөвхөн нэвтрэлттэй хуудасны холбоостой; дараа нь давтагдахгүй', async () => {
  const e = await booked();
  await fill(e);
  assert.deepEqual(notes(e), []);
  await e.pass(5 * MIN);
  assert.deepEqual(notes(e), [[DOC1_MAIL, 'Асуумж ирлээ']]);
  const m = all(e).at(-1);
  for (const part of [m['text/plain'], m['text/html'], m.subject]) for (const s of [GUEST.firstName, GUEST.lastName, GUEST.email, GUEST.phone, 'тууралт', 'Гарт', e.link(ID), 'asuumj']) assert.ok(!part.includes(s), s);
  assert.ok(m['text/plain'].includes(`${DOCTOR_PAGE}#${ID}`) && !m.subject.includes('Анхаар'));
  await e.pass(12 * HOUR, 15 * MIN);
  assert.equal(notes(e).length, 1);
  assert.deepEqual(await flags(e), []);
});

test('яаралтай шинжтэй асуумж: гарчиг «Анхаар», аль шинж болохыг захидалд хэлэхгүй; админд тэмдэг — «Үзлэг хийсэн» болтол', async () => {
  const e = await booked();
  await fill(e, { ...ANSWERS, signs: ['swelling'] });
  await e.pass(5 * MIN);
  const m = all(e).at(-1);
  assert.ok(m.subject.startsWith('Анхаар. Асуумж ирлээ') && m['text/plain'].includes('Анхаар: яаралтай байж болзошгүй шинж'));
  assert.match(m['text/plain'], /шаардлагатай бол үйлчлүүлэгч рүү залгана уу\. Дугаар нь ресепшнд бий: 7600-0505\./, 'утасны дугаар нь биш, хаанаас авах нь');
  assert.ok(!/хавагн|амьсгал/i.test(m['text/plain']));
  assert.deepEqual(await flags(e), ['urgent']);
  await until(e, 0, 30 * MIN);
  await e.see(DOC1_MAIL, 'done', { id: ID, on: true });
  assert.deepEqual(await flags(e), []);
});

test('нэмэлт зураг: шинэ захидал «Нэмэлт зураг ирлээ»; шинээр хариуцсан эмчид харин «Асуумж ирлээ», өмнөх эмчид зөвхөн «шилжлээ»', async () => {
  const e = await booked();
  await fill(e);
  await e.pass(5 * MIN);
  await e.upload(ID, photoOf());
  await e.pass(5 * MIN);
  assert.equal(notes(e).length, 1, 'илгээгээгүй зураг эмчид мэдэгдэхгүй');
  await e.ask('add', ID);
  await e.pass(5 * MIN);
  assert.deepEqual(notes(e).at(-1), [DOC1_MAIL, 'Нэмэлт зураг ирлээ']);
  e.fub.set(ID, { doctor: DOC2 });
  const before = e.g.mails.length;
  await e.pass(20 * MIN);
  assert.deepEqual(notes(e).slice(2), [[DOC2_MAIL, 'Асуумж ирлээ']]);
  assert.deepEqual(all(e, before).filter((m) => m.to === DOC1_MAIL).map((m) => m.subject.split(':')[0]), ['Үзлэг өөр эмчид шилжлээ']);
  // Цаг шилжсэн нь асуумжийн мэдэгдлийг дахин явуулахгүй
  e.fub.set(ID, { startMs: T0 + 3 * DAY, endMs: T0 + 3 * DAY + 20 * MIN });
  await e.pass(20 * MIN);
  assert.equal(notes(e).length, 3);
});

test('эмчийн хаяг дутуу: асуумж хүлээнэ, хаягийг нэмэнгүүт очно (үзлэг дуустал); дууссан, хийсэн үзлэгийнх хаяг өөрчлөгдөхөд дахин явахгүй', async () => {
  const bare = { doctors: [{ ...DOC1, email: '' }] };
  const e = await booked({ settings: bare }, { startMs: T0 + 20 * DAY });
  await fill(e);
  await e.pass(HOUR, 15 * MIN);
  assert.deepEqual(notes(e), []);
  assert.deepEqual(await flags(e), ['doctor_email']);
  e.setSettings();
  await e.pass(HOUR, 15 * MIN);
  assert.deepEqual(notes(e), [[DOC1_MAIL, 'Асуумж ирлээ']]);
  // 12 хоногийн дараа ч үзлэг нь болоогүй бол эмч мэдэх ёстой
  const late = await booked({ settings: bare }, { startMs: T0 + 20 * DAY });
  await fill(late);
  await late.pass(12 * DAY, 6 * HOUR);
  late.setSettings();
  await late.pass(HOUR, 15 * MIN);
  assert.deepEqual(notes(late), [[DOC1_MAIL, 'Асуумж ирлээ']]);
  // Үзлэг дууссан: эмчийн хаягийг солиход хуучин үзлэг бүрийн мэдэгдэл шинэ хаягт цувахгүй
  const other = { doctors: [{ ...DOC1, email: 'shine.hayag@example.org' }] };
  const over = await booked();
  await fill(over);
  await until(over, -HOUR, 30 * MIN);
  const n = notes(over).length;
  over.setSettings(other);
  await over.pass(3 * DAY, HOUR);
  assert.equal(notes(over).length, n);
  // …дууссаны ДАРАА ирсэн асуумж 1 өдөр, эрт хийсэн үзлэгийнх огт
  const [end, W] = [start(over) + 20 * MIN, { forms: true, doctors: [{ ...DOC1, email: DOC1_MAIL, ok: true }] }];
  const c = readConsult(ID, over.doc(ID));
  const at = (roundAt, t, more = {}) => Boolean(wantedNote({ ...c, ...more, form: { ...c.form, roundAt } }, W, 'form', t));
  assert.deepEqual([at(end - DAY / 2, end + DAY / 2), at(end - DAY / 2, end + DAY / 2 + 1), at(end - 3 * DAY, end), at(end - 3 * DAY, end + 1)], [true, false, true, false]);
  assert.deepEqual([at(end + 1, end + 1 + 7 * DAY), at(end + 1, end + 2 + 7 * DAY)], [true, false], 'үзлэгийн дараах нэмэлт зураг: 7 хоног');
  assert.deepEqual([at(end - 2 * DAY, end - DAY, { doneAt: end - DAY }), at(end + HOUR, end + HOUR, { doneAt: end })], [false, true], '«Үзлэг хийсэн»-ээс өмнөх асуумжийг эмч үзчихсэн');
});

test('сануулга: өмнөх өдөр ба 3 цагийн өмнө — бөглөөгүй бол холбоостой хоёр захидал; бөглөсөн бол зөвхөн цагийг нь сануулна', async () => {
  const e = await booked();
  await until(e, 26 * HOUR + MIN);
  assert.deepEqual(notes(e), []);
  await e.pass(16 * MIN);
  assert.deepEqual(notes(e), [[GUEST.email, 'Онлайн үзлэг маргааш']], 'үзлэг бүрийг 15 минут тутам шалгадаг');
  let m = all(e).at(-1);
  assert.ok(m['text/plain'].includes(`${FORM_PAGE}#${ID}.${e.link(ID)}`) && m['text/plain'].includes('хараахан бөглөөгүй') && m['text/plain'].includes(e.doc(ID).inv.meet));
  await until(e, 3 * HOUR + MIN);
  assert.equal(notes(e).length, 1);
  assert.deepEqual(await flags(e), ['no_form'], '18 цагаас бага үлдсэн ч асуумжгүй');
  await e.pass(16 * MIN);
  assert.deepEqual(notes(e)[1], [GUEST.email, 'Асуумжаа бөглөнө үү']);
  await until(e, 0);
  assert.equal(notes(e).length, 2);

  const f = await booked();
  await fill(f);
  await until(f, 0, 15 * MIN);
  assert.deepEqual(notes(f), [[DOC1_MAIL, 'Асуумж ирлээ'], [GUEST.email, 'Онлайн үзлэг маргааш']]);
  m = all(f).at(-1);
  assert.ok(!m['text/plain'].includes('asuumj') && m['text/plain'].includes(f.doc(ID).inv.meet));
});

test('сануулгын хугацаа: урилгаа дөнгөж авсан хүнд бүү сануул; өнөөдрийн үзлэгт «өнөөдөр»; цаг шилжвэл шинэ өдрийнх нь; цуцлагдвал явахгүй', async () => {
  // 25 цагийн дараах үзлэг: урилга нь сануулахаас 1 цагийн өмнө очсон → өмнөх өдрийнх явахгүй, 3 цагийн өмнөх нь явна
  const near = await booked({}, { startMs: T0 + 25 * HOUR });
  await until(near, 0, 10 * MIN);
  assert.deepEqual(notes(near).map((x) => x[1]), ['Асуумжаа бөглөнө үү']);
  // 3.5 цагийн дараах үзлэг: аль нь ч биш
  const soon = await booked({}, { startMs: T0 + 3.5 * HOUR });
  await until(soon, 0);
  assert.deepEqual(notes(soon), []);
  // Шалгагч 20 цаг ажиллаагүй бол өглөө нь «өнөөдөр» гэж
  const gap = await booked({}, { startMs: T0 + 2 * DAY + 10 * HOUR });
  gap.clock.t = start(gap) - 8 * HOUR;
  await gap.sweep();
  await gap.sweep();
  assert.deepEqual(notes(gap).map((x) => x[1]), ['Онлайн үзлэг өнөөдөр']);
  // Шилжсэн: сануулга авсны дараа 5 хоногоор хойшлогдсон → шинэ цагийн сануулга дахин
  const moved = await booked();
  await until(moved, 20 * HOUR, 15 * MIN);
  assert.equal(notes(moved).length, 1);
  const to = start(moved) + 5 * DAY;
  moved.fub.set(ID, { startMs: to, endMs: to + 20 * MIN });
  await until(moved, 20 * HOUR, 30 * MIN);
  assert.deepEqual(notes(moved).map((x) => x[1]), ['Онлайн үзлэг маргааш', 'Онлайн үзлэг маргааш']);
  moved.fub.set(ID, { status: 'cancelled' });
  await moved.pass(DAY, 30 * MIN);
  assert.equal(notes(moved).length, 2);
});

test('сануулга: UB Beauty цагаас удаан уншигдахгүй бол явахгүй (цаг нь шилжсэн, цуцлагдсан байж болно); илгээж байгаад тасарсан урилга гацаахгүй', async () => {
  const e = await booked();
  await until(e, 28 * HOUR, 30 * MIN);
  e.fub.state.fail = { status: 503, body: 'x' };
  await e.pass(4 * HOUR);
  assert.deepEqual(notes(e), []);
  e.fub.state.fail = null;
  await e.pass(20 * MIN);
  assert.deepEqual(notes(e), [[GUEST.email, 'Онлайн үзлэг маргааш']]);
  // Түр саатал (1 цагаас бага) сануулгыг зогсоохгүй
  const b = await booked();
  await until(b, 26 * HOUR + 20 * MIN);
  b.fub.state.fail = { status: 503, body: 'x' };
  await b.pass(40 * MIN);
  assert.equal(notes(b).length, 1);
  // Урилгын захидал «илгээж байна» хэвээр функц нь унтарсан: түрээс нь дууссан бол «явсан байж болно»
  const c = readConsult(ID, b.doc(ID));
  const s = { ...(await b.store.settings(true)), forms: true };
  const day = (l, t = c.startMs - 20 * HOUR) => Boolean(wantedNote({ ...c, ub: { ...c.ub, err: '' }, letterCustomer: { ...c.letterCustomer, ...l } }, s, 'day', t));
  const t = c.startMs - 20 * HOUR;
  assert.deepEqual([day({ state: 'sending', leaseUntil: t }), day({ state: 'sending', leaseUntil: t + 1 }), day({ state: 'unsure' }), day({ state: 'sent' })], [true, false, true, true]);
});

test('эмч зураг дахин хүссэн: өмнөх өдрийн сануулга «бөглөөгүй» гэхгүй, зураг оруулах холбоостой; хүсэлтийн захидал бүтэлгүйтвэл админд тэмдэглэнэ', async () => {
  const e = await booked();
  await fill(e);
  await e.pass(10 * MIN);
  const busy = { match: (u) => isMail(u), status: 429, body: { error: { code: 429, status: 'RESOURCE_EXHAUSTED' } } };
  e.g.failNext.push({ ...busy }, { ...busy });
  await e.see(DOC1_MAIL, 'ask', { id: ID, note: 'ойроос' });
  assert.deepEqual(await flags(e), []);
  await e.pass(5 * MIN);
  assert.deepEqual(await flags(e), ['ask_failed']);
  await until(e, 20 * HOUR, 15 * MIN);
  assert.deepEqual([notes(e).slice(1), await flags(e)], [[[GUEST.email, 'Зургаа дахин авч илгээнэ үү'], [GUEST.email, 'Онлайн үзлэг маргааш']], []]);
  const text = all(e).at(-1)['text/plain'];
  assert.ok(!text.includes('бөглөөгүй') && text.includes('дахин авахыг хүссэн') && text.includes(`${FORM_PAGE}#${ID}.${e.link(ID)}`) && !text.includes('ойроос'));
});

test('асуумж ажиллахгүй (зургийн сан холбоогүй): зөвхөн өмнөх өдрийн, асуумжгүй сануулга; хариултаа устгуулсан хүнд дахин бөглөхийг бүү сануул', async () => {
  const e = await booked({ photos: false });
  await until(e, 0, 15 * MIN);
  assert.deepEqual(notes(e), [[GUEST.email, 'Онлайн үзлэг маргааш']]);
  assert.ok(!/[Аа]суумж|asuumj/.test(all(e).at(-1)['text/plain']));
  assert.deepEqual(await flags(e), []);
  const w = await booked();
  await fill(w);
  const erase = (e, how) => e.admin.handle({ action: 'visit-erase', id: ID, how }, { email: 'hello@skinaid.mn' }, e.clock.t);
  assert.equal((await erase(w, 'form')).body.how, 'form');
  await until(w, 0, 15 * MIN);
  assert.deepEqual(notes(w).map((x) => x[1]), ['Онлайн үзлэг маргааш'], 'эмчид ч устгасан асуумжийн тухай юу ч явахгүй');
  const text = all(w).at(-1)['text/plain'];
  assert.ok(!/[Аа]суумж|asuumj/.test(text) && text.includes('meet.google.com'), 'хариултаа өөрөө устгуулсан хүнд «бөглөөгүй байна» гэхгүй');
  assert.deepEqual([w.doc(ID).noteSoon.fail.tries, await flags(w)], [0, []], '3 цагийн өмнөх сануулгыг оролдох ч үгүй, ажилтан руу ч анхааруулга гарахгүй');
  // Дахин бөглөж эхэлсэн бол сануулна
  const x = await booked();
  await fill(x);
  await erase(x, 'form');
  await x.upload(ID, photoOf());
  await until(x, 0, 15 * MIN);
  assert.deepEqual(notes(x).map((n) => n[1]), ['Онлайн үзлэг маргааш', 'Асуумжаа бөглөнө үү']);
  assert.ok(all(x).at(-2)['text/plain'].includes(x.link(ID)));
});

test('ирээгүй хүний ноорог 3 хоногийн дараа өөрөө устсан, дараа нь цаг нь шилжсэн: энэ нь «устгуулсан» биш тул ердийнхөөрөө сануулна', async () => {
  const e = await booked();
  await e.upload(ID, photoOf());
  await until(e, -4 * DAY, HOUR);
  assert.deepEqual([e.formDoc(ID), e.doc(ID).form.wiped > 0, e.doc(ID).form.quiet], [null, true, false]);
  const startMs = e.clock.t + 3 * DAY;
  e.fub.set(ID, { startMs, endMs: startMs + 20 * MIN });
  await e.admin.handle({ action: 'visit-check', id: ID }, { email: 'hello@skinaid.mn' }, e.clock.t);
  const before = notes(e).length;
  await e.pass(3 * DAY - HOUR, 15 * MIN);
  assert.deepEqual(notes(e).slice(before).map((x) => x[1]), ['Онлайн үзлэг маргааш', 'Асуумжаа бөглөнө үү']);
});

test('холбоосын түлхүүр (CONSULT_TOKEN_KEY) түр алга: асуумжийн холбоосгүй захидал явна, «илгээсэн эсэх нь тодорхойгүй» болж гацахгүй', async () => {
  const e = await consultEnv({ photos: true });
  const { createRunner } = await import('../../api/_lib/consult/runner.js');
  const bare = createRunner({ store: e.store, ub: e.ub, calendar: e.calendar, meet: e.meet, mailer: e.mailer, photos: e.photos, formUrl: null, now: () => e.clock.t, log: () => {} });
  await e.register(ID);
  e.fub.pay(ID);
  for (let i = 0; i < 4; i += 1) { await bare.advance(ID, { force: true }); e.clock.t += MIN; }
  assert.equal(e.doc(ID).letterCustomer.state, 'sent');
  assert.ok(!/asuumj/.test(all(e).find((m) => m.to === GUEST.email)['text/plain']));
});

test('и-мэйлээ зассан: шинэ хаягт шинэ холбоостой сануулга; хуучин хаягт юу ч', async () => {
  const e = await booked();
  await e.runner.fixEmail(ID, 'zov@example.com', { admin: true });
  await until(e, 20 * HOUR, 15 * MIN);
  assert.deepEqual(notes(e), [['zov@example.com', 'Онлайн үзлэг маргааш']]);
  const text = all(e).at(-1)['text/plain'];
  assert.ok(text.includes(e.link(ID, 2)) && !text.includes(e.link(ID, 1)));
});

test('Google татгалзвал дахин оролдоно; хариу ирээгүй (явсан байж болно) бол ганц удаа давтаад админд тэмдэглэнэ; хоёр шалгагч зэрэг ажиллахад нэг л захидал', async () => {
  const e = await booked();
  await fill(e);
  const busy = { match: (u) => isMail(u), status: 429, body: { error: { code: 429, status: 'RESOURCE_EXHAUSTED' } } };
  e.g.failNext.push({ ...busy }, { ...busy });
  await e.pass(10 * MIN);
  assert.deepEqual([notes(e).length, await flags(e)], [0, ['note_failed']]);
  await e.pass(15 * MIN);
  assert.deepEqual([notes(e).length, await flags(e)], [1, []]);

  for (const [times, want] of [[1, [1, []]], [2, [0, ['note_failed']]]]) {
    const u = await booked();
    await fill(u);
    for (let i = 0; i < times; i += 1) u.g.failNext.push({ match: (x) => isMail(x), throw: Object.assign(new Error('t'), { name: 'TimeoutError' }) });
    await u.pass(5 * MIN);
    assert.deepEqual([notes(u).length, await flags(u)], [0, []], 'давтагдах гэж байгааг админд тэмдэглэхгүй');
    await u.pass(LEASE_MS + 6 * HOUR, 15 * MIN);
    assert.deepEqual([notes(u).length, await flags(u)], want);
  }

  const two = await booked();
  await fill(two);
  two.clock.t += 5 * MIN;
  await Promise.all([two.sweep(), two.sweep(two.instance().cron)]);
  await two.pass(HOUR, 15 * MIN);
  assert.equal(notes(two).length, 1);
});

test('туршилтын асуумж хэнд ч захидал явуулахгүй; wantedNote цэвэр: төлөөгүй, хаяггүйд null', async () => {
  const e = await consultEnv({ photos: true });
  const r = await e.admin.handle({ action: 'form-sample' }, { email: 'hello@skinaid.mn' }, e.clock.t);
  const { id } = r.body.visit;
  for (let i = 0; i < 2; i += 1) await e.upload(id, photoOf());
  await e.ask('submit', id, { v: FORM_VERSION, answers: { ...ANSWERS, signs: ['fever'] } });
  await e.pass(20 * HOUR, 30 * MIN);
  assert.deepEqual([e.g.mails.length, e.g.calls.filter((x) => /gmail|calendar/.test(x.url)).length, e.fub.calls.length], [0, 0, 0]);
  const c = readConsult(ID, { state: 'booked', email: GUEST.email, doctorId: DOC1.id, startMs: T0 + 2 * HOUR, endMs: T0 + 3 * HOUR, form: { state: 'sent', roundAt: T0 } });
  const s = { forms: true, doctors: [{ ...DOC1, email: DOC1_MAIL, ok: true }] };
  assert.equal(wantedNote(c, s, 'form', T0).to, DOC1_MAIL);
  assert.equal(wantedNote(c, { ...s, doctors: [{ ...DOC1, email: DOC1_MAIL, ok: false }] }, 'form', T0), null, 'эмч хараахан нэвтэрч баталгаажаагүй хаяг');
  for (const x of [{ ...c, state: 'awaiting' }, { ...c, state: 'cancelled' }, { ...c, sample: true }]) assert.equal(wantedNote(x, s, 'form', T0), null);
  assert.equal(wantedNote(c, { ...s, doctors: [] }, 'form', T0), null);
  assert.equal(wantedNote(c, s, 'day', T0), null, 'урилга нь очоогүй хүнд сануулахгүй');
});

test('wantedNote цэвэр: сануулгын цонхноос өмнө, хойно, холбоос хаагдсаны дараа, асуумж бэлэн биш үед хэрэггүй; холбоос, эмч солигдвол шинэ мэдээ', async () => {
  const e = await booked();
  const c = readConsult(ID, e.doc(ID));
  const s = { ...(await e.store.settings(true)), forms: true };
  const at = (what, t, more = {}, set = s) => Boolean(wantedNote({ ...c, ...more }, set, what, t));
  assert.deepEqual([26.1, 26, 6, 5.9].map((h) => at('day', c.startMs - h * HOUR)), [false, true, true, false]);
  assert.deepEqual([3.1, 3, 1, .9].map((h) => at('soon', c.startMs - h * HOUR)), [false, true, true, false]);
  assert.deepEqual(['day', 'soon'].map((what) => at(what, c.startMs - (what === 'day' ? 20 : 2) * HOUR, {}, { ...s, forms: false })), [true, false], 'холбоосгүй «Асуумжаа бөглөнө үү» явахгүй');
  // Эмчийн хүсэлт: холбоос нь хаагдсан бол захидал ч хэрэггүй
  const form = { ...c.form, state: 'sent', photos: 2, round: 1, roundAt: c.endMs, ask: c.endMs + HOUR };
  assert.deepEqual([form.ask, form.ask + OPEN_ASKED_MS, form.ask + OPEN_ASKED_MS + 1].map((t) => at('photos', t, { form })), [true, true, false]);
  const sig = (what, more, set = s) => wantedNote({ ...c, form, ...more }, set, what, form.ask).sig;
  assert.notEqual(sig('photos', {}), sig('photos', { form: { ...form, ver: 3 } }), 'хаягаа буцааж зассан: өмнөх захидлын холбоос хүчингүй');
  const shared = { ...s, doctors: [DOC1, DOC2].map((d) => ({ ...d, email: DOC1_MAIL, ok: true })) };
  assert.notEqual(sig('form', {}, shared), sig('form', { doctorId: DOC2.id }, shared), 'нэг шуудантай хоёр эмч');
});

// ── Бичвэр ───────────────────────────────────────────────────────────────

const START = Date.parse('2027-01-12T06:00:00Z');   // УБ 14:00, Мягмар
const MEET = 'https://meet.google.com/abc-defg-hij';
const FORM = `${FORM_PAGE}#${ID}.1.abc`;
const V = { firstName: 'Сараа', doctorName: 'Б.Зохиомол', startMs: START, endMs: START + 20 * MIN, nowMs: START - DAY, meet: MEET, link: FORM };
const flat = (s) => s.replace(/[\s\u00a0]+/g, ' ').trim();
function read(m) {
  const d = new JSDOM(m.html).window.document;
  const first = d.body.querySelector('div[style*="display:none"]');
  first.remove();
  for (const br of d.querySelectorAll('br')) br.replaceWith(' ');
  for (const x of d.querySelectorAll('p,div,h1,h2,td,tr,a')) x.append(' ');
  return { d, pre: flat(first.textContent), body: flat(d.body.textContent), links: [...d.querySelectorAll('a')].map((a) => a.getAttribute('href')) };
}

test('цуцлагдсан, өөр эмчид шилжсэн захидал: бичвэр нь ЯГ энэ; цаг нь дарж зурсан, дуусах цаг, Meet холбоос, асуумжгүй; эмчид очихдоо хэнийх нь болохтой, төлбөр, утасны дугааргүй', () => {
  const foot = ['', 'SkinAid арьсны эмнэлэг · www.skinaid.mn', 'Энэ захидал зөвхөн танд зориулагдсан.'];
  const time = '1-р сарын 12, Мягмар гараг, 14:00 (Улаанбаатарын цагаар)';
  const stands = 'Энэ цагт өөр урилга авсан бол тэр нь хүчинтэй хэвээр.';
  const OFF = 'Онлайн үзлэг цуцлагдлаа';
  const PASSED = 'Үзлэг өөр эмчид шилжлээ';
  // Сүүлийнх нь: утасны жагсаалтад гарчгийн хажууд харагдах мөр — эмчид хэнийх нь болох нь эхэнд
  for (const [over, title, text, tel, listed] of [
    [{ kind: 'cancelled', to: 'customer' }, OFF, [
      'Сайн байна уу, Сараа?', 'Энэ цагийн онлайн үзлэг тань цуцлагдсан. Өмнө илгээсэн урилга хүчингүй болсон. Дахин цаг захиалсан бол шинэ урилга тань хүчинтэй.', '',
      `Цуцлагдсан цаг: ${time}`, 'Эмч Б.Зохиомол', '',
      'Шинэ цаг, төлбөр', 'Шинэ цаг товлох, төлбөрийн талаар асуух бол доорх дугаарт залгаарай.', '7600-0505',
    ], ['tel:+97676000505'], 'Мягмар гараг, 14:00. Өмнө илгээсэн урилга хүчингүй болсон. Дахин цаг захиалсан бол шинэ урилга тань хүчинтэй.'],
    [{ kind: 'cancelled', to: 'doctor' }, OFF, [
      'Сайн байна уу, Б.Зохиомол эмч ээ?', `Энэ онлайн үзлэг цуцлагдсан тул та орох шаардлагагүй. ${stands}`, '', `Цуцлагдсан үзлэг: ${time}`, 'Үйлчлүүлэгч: Дорж Сараа',
    ], [], `Үйлчлүүлэгч: Дорж Сараа. Мягмар гараг, 14:00. ${stands}`],
    // Тохиргоонд нэр нь алга эмч, нэр нь бичигдээгүй үйлчлүүлэгч: хоосон мөр, «undefined» үлдэхгүй
    [{ kind: 'passed', to: 'doctor', doctorName: '', lastName: undefined, firstName: '' }, PASSED, [
      'Сайн байна уу?', `Энэ онлайн үзлэгийг өөр эмч хийхээр болсон тул та орох шаардлагагүй. ${stands}`, '', `Шилжсэн үзлэг: ${time}`,
    ], [], `Мягмар гараг, 14:00. ${stands}`],
  ]) {
    const name = `${over.kind}, ${over.to}`;
    const m = noticeMail({ ...V, lastName: 'Дорж', endMs: 0, ...over });
    assert.deepEqual([m.subject, m.text.split('\n')], [`${title}: 1-р сарын 12, 14:00`, [title, '', ...text, ...foot]], name);
    const { d, pre, body, links } = read(m);
    assert.equal(pre, listed, name);
    assert.deepEqual(links, [...tel, 'https://www.skinaid.mn/'], name);
    // Утасны холбоос шинэ цонх нээхгүй (Safari-д хоосон таб үлддэг); сайтынх нээнэ
    assert.deepEqual([...d.querySelectorAll('a')].map((a) => a.getAttribute('target')), [...tel.map(() => null), '_blank'], name);
    const cut = d.querySelector('.time s');
    assert.deepEqual([cut?.textContent.trim(), /line-through/.test(cut?.getAttribute('style'))], ['14:00', true], name);
    for (const t of [title, ...text.filter((x) => x && !x.includes(': ') && x !== '7600-0505')]) assert.ok(body.includes(t), `${name}: ${t}`);
    assert.ok(!/14:20|минут|NaN|undefined|Холбоосыг бусдад/.test(body + m.text) && !(m.html + m.text).includes('meet.google.com') && !(m.html + m.text).includes('asuumj'), name);
    if (over.to === 'doctor') assert.ok(!/төлбөр|7600/iu.test(body + m.text) && !m.subject.includes('Сараа'), name);
  }
});

test('бичвэр: хувилбар бүрийн гарчиг, товч; HTML ба энгийн текст ижил мэдээлэлтэй; нэрээр HTML, мөр тарихгүй; гадны эх сурвалж алга', () => {
  const kinds = {
    form: [{ kind: 'form', link: `${DOCTOR_PAGE}#${ID}` }, 'Асуумж ирлээ: 1-р сарын 12, 14:00', ['Сайн байна уу, Б.Зохиомол эмч ээ?', 'Хариулт, зургийг нээх'], [`${DOCTOR_PAGE}#${ID}`]],
    more: [{ kind: 'form', more: true, link: `${DOCTOR_PAGE}#${ID}` }, 'Нэмэлт зураг ирлээ: 1-р сарын 12, 14:00', ['Үйлчлүүлэгч нэмэлт зураг илгээлээ.'], [`${DOCTOR_PAGE}#${ID}`]],
    urgent: [{ kind: 'form', urgent: true, link: `${DOCTOR_PAGE}#${ID}` }, 'Анхаар. Асуумж ирлээ: 1-р сарын 12, 14:00', ['Анхаар: яаралтай байж болзошгүй шинж'], [`${DOCTOR_PAGE}#${ID}`]],
    photos: [{ kind: 'photos' }, 'Зургаа дахин авч илгээнэ үү: 1-р сарын 12, 14:00', ['Сайн байна уу, Сараа?', 'Зураг оруулах', 'Эмч Б.Зохиомол'], [FORM, 'tel:+97676000505']],
    day: [{ kind: 'day' }, 'Онлайн үзлэг маргааш: 1-р сарын 12, 14:00', ['Таны онлайн үзлэг маргааш 14:00 цагт болно.', 'хараахан бөглөөгүй', 'Асуумж бөглөх', 'Google Meet-ээр нэгдэх'], [FORM, MEET, 'tel:+97676000505']],
    dayDone: [{ kind: 'day', link: '' }, 'Онлайн үзлэг маргааш: 1-р сарын 12, 14:00', ['Google Meet-ээр нэгдэх'], [MEET, 'tel:+97676000505']],
    dayAsked: [{ kind: 'day', retake: true }, 'Онлайн үзлэг маргааш: 1-р сарын 12, 14:00', ['Эмч арьсны зургийг тань дахин авахыг хүссэн.', 'Зураг оруулах', 'Google Meet-ээр нэгдэх'], [FORM, MEET, 'tel:+97676000505']],
    soon: [{ kind: 'soon', nowMs: START - 3 * HOUR }, 'Асуумжаа бөглөнө үү: 1-р сарын 12, 14:00', ['Таны онлайн үзлэг өнөөдөр 14:00 цагт эхэлнэ.', 'Асуумж бөглөх'], [FORM, MEET, 'tel:+97676000505']],
  };
  for (const [name, [over, subject, texts, links]] of Object.entries(kinds)) {
    const m = noticeMail({ ...V, lastName: 'Дорж', ...over });
    const { d, body, links: got } = read(m);
    assert.equal(m.subject, subject, name);
    assert.match(d.querySelector('h1').textContent.trim(), /\u00a0\S+$/u, `${name}: гарчгийн сүүлийн хоёр үг салахгүй`);
    for (const t of texts) assert.ok(body.includes(t) && flat(m.text).includes(t.replace('Хариулт, зургийг нээх', 'Хариулт, зураг').replace('Зураг оруулах', 'Зураг нэмж илгээх').replace('Асуумж бөглөх', 'Үзлэгийн өмнөх асуумж').replace('Google Meet-ээр нэгдэх', 'Үзлэгт орох')), `${name}: ${t}`);
    assert.deepEqual([...new Set(got)].sort(), [...links, 'https://www.skinaid.mn/'].sort(), name);
    for (const l of links.filter((x) => x.startsWith('https'))) assert.ok(m.text.includes(`\n${l}\n`), name);
    assert.ok(!/undefined|null|NaN|\[object/.test(m.subject + m.text + m.html), name);
    assert.equal(d.querySelectorAll('script,link,iframe,form,[onclick],[onerror]').length, 0);
    for (const img of d.querySelectorAll('img')) assert.match(img.getAttribute('src'), /^cid:/);
    assert.ok(m.text.split('\n').every((l) => l.length < 990) && body.includes('14:00–14:20 (20 минут), Улаанбаатарын цагаар'), name);
    // Эмчийн захидалд үйлчлүүлэгчийн нэр, холбоос; үйлчлүүлэгчийнхэд эмчийн хуудас орохгүй
    if (over.kind === 'form') assert.ok(!/Дорж|Сараа/.test(m.subject + m.html + m.text) && !(m.html + m.text).includes('asuumj') && !(m.html + m.text).includes('meet.google.com'));
    else assert.ok(!(m.html + m.text).includes(DOCTOR_PAGE));
  }
  const evil = noticeMail({ ...V, kind: 'day', firstName: '<img src=x onerror=1>\r\nBcc: a@b.c', doctorName: '"><script>1</script>' });
  const { d } = read(evil);
  assert.equal(d.querySelectorAll('script, b, img[src="x"]').length, 0);
  assert.ok(!/[\r\n]/.test(evil.subject) && !/\nBcc:/.test(evil.text));
  const off = noticeMail({ ...V, kind: 'cancelled', to: 'doctor', lastName: '<img src=x onerror=1>\r\nBcc: a@b.c', firstName: '</td><script>1</script>' });
  assert.equal(read(off).d.querySelectorAll('script, img[src="x"]').length, 0);
  assert.ok(!/[\r\n]/.test(off.subject) && !/\nBcc:/.test(off.text) && off.text.includes('Үйлчлүүлэгч: <img src=x onerror=1> Bcc: a@b.c'));
  assert.throws(() => noticeMail({ ...V, kind: 'day', link: 'https://www.skinaid.mn/x"><b>' }), TypeError, 'буруу холбоостой захидал огт үүсэхгүй');
  assert.ok(noticeMail({ ...V, kind: 'day', test: true }).subject.startsWith('ЖИШЭЭ: '));
});
