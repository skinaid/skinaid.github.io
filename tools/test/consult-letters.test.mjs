// «Онлайн үзлэг» — загвартай урилга ХЭЗЭЭ, ХЭНД, ХЭДЭН УДАА очих вэ (flow.js planLetter, runner.js post / record / resend): төлбөр
// баталгаажмагц үйлчлүүлэгч, эмч хоёрт нэг нэг; цаг, эмч, хаяг өөрчлөгдвөл зөвхөн хамаатай хүнд; Google татгалзвал дахин оролдоно, хариу
// ирээгүй эсвэл 5xx бол (явсан байж болно) түрээс дуусмагц ГАНЦ удаа давтана (урилгагүй үлдэхээс давхар захидал дээр), тэр нь ч тодорхойгүй бол
// админд; нэгнийх нь саатал нөгөөг, календарийн урилгыг зогсоохгүй. Захидлын бичвэр = consult-invite-mail.test.mjs.
// Сүлжээгүй. Бүх нэр, утас, хаяг ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { claimLetter, flagsOf, LEASE_MS, LETTERS, letterState, letterView, planLetter, readConsult, resendPlan, wantedLetter, willRepeat } from '../../api/_lib/consult/flow.js';
import { encodeFields } from '../../api/_lib/firestore.js';
import { bid, consultEnv, DAY, DOC1, DOC1_MAIL, DOC2, DOC2_MAIL, GUEST, HOUR, MIN, SENDER, T0 } from './_consult-env.mjs';
import { SCOPES } from './_fake-google.mjs';

const ID = bid(1);
const NEW_MAIL = 'shine@example.org';
const isMail = (u) => u.includes('gmail');
/** Gmail-ийн дараагийн захидлыг (`to` өгвөл тэр хаягийнхыг) бүтэлгүйтүүлнэ */
const failMail = (e, how, to = '') => e.g.failNext.push({ match: (u, init) => isMail(u) && (!to || mimeOf(init).includes(`To: <${to}>`)), ...how });
const mimeOf = (init) => Buffer.from(JSON.parse(init.body).raw, 'base64url').toString('utf8');
const refused = { status: 429, body: { error: { code: 429, status: 'RESOURCE_EXHAUSTED', errors: [{ reason: 'rateLimitExceeded' }] } } };
const lost = () => ({ throw: Object.assign(new Error('t'), { name: 'TimeoutError' }) });
/** Gmail дараагийн захидлыг ИЛГЭЭСЭН мөртлөө 5xx гэж хариулна (`to` өгвөл тэр хаягийнхыг) */
function ranBut5xx(e, status = 503, to = '') {
  const real = e.g.fetchImpl;
  e.g.fetchImpl = async (url, init) => {
    const res = await real(url, init);
    if (!isMail(String(url)) || (to && !mimeOf(init).includes(`To: <${to}>`))) return res;
    e.g.fetchImpl = real;
    return new Response('{}', { status });
  };
}
/** Явсан захидлууд: [хаяг, гарчгийн эхний хэсэг] */
const letters = (e, from = 0) => e.g.mails.slice(from).map((m) => [m.to, e.g.mailParts(m.mime).subject.split(':')[0]]);
const last = (e) => e.g.mailParts(e.g.mails.at(-1).mime);
const attempts = (e) => e.g.calls.filter((c) => isMail(c.url)).length;
const flags = async (e, id = ID) => flagsOf(readConsult(id, e.doc(id)), await e.store.settings(true), e.clock.t);
/** Админы хуудас яг одоо «Урилга дахин илгээх» цонхонд нэрлэх хүмүүс */
const named = async (e, id = ID) => resendPlan(readConsult(id, e.doc(id)), await e.store.settings(true), e.clock.t).who;
const count = (e, to) => e.g.mails.filter((m) => m.to === to).length;
async function booked(e, id = ID, over = {}, booking = {}) {
  const token = await e.register(id, over, booking);
  e.fub.pay(id);
  await e.pass(5 * MIN);
  return token;
}
const FIRST = [[GUEST.email, 'Онлайн үзлэгийн урилга'], [DOC1_MAIL, 'Онлайн үзлэг товлогдлоо']];
/** Үзлэгээс 26 цагийн өмнөх сануулга: үйлчлүүлэгчид нэг удаа (consult-notices.test.mjs) */
const DAY_BEFORE = [GUEST.email, 'Онлайн үзлэг маргааш'];

test('төлбөр баталгаажмагц: календарийн урилгатай хамт үйлчлүүлэгч, эмч хоёрт НЭГ НЭГ захидал — ижил Meet холбоос, sales хаягаас; дараа нь давтагдахгүй', async () => {
  const e = await consultEnv();
  const token = await e.register(ID);
  await e.pass(10 * MIN);
  assert.equal(e.g.mails.length, 0, 'төлөөгүй бол захидалгүй');
  e.fub.pay(ID);
  await e.pass(5 * MIN);
  assert.deepEqual(letters(e), FIRST, 'нэг шалгалтад бүгд');
  assert.equal(e.g.invitations.length, 1);
  const { meet } = e.doc(ID).inv;
  for (const m of e.g.mails) {
    assert.equal(m.from, SENDER);
    const p = e.g.mailParts(m.mime);
    assert.ok(p['text/plain'].includes(`\n${meet}\n`) && p['text/html'].includes(`<a href="${meet}"`));
    assert.ok(p['text/plain'].includes('Товлосон цаг: 1-р сарын 12, Мягмар гараг, 10:00–10:20'), 'T0 + 2 өдөр');
    assert.match(m.mime, /Content-ID: <logo@skinaid\.mn>/);
  }
  const [forGuest, forDoctor] = e.g.mails.map((m) => e.g.mailParts(m.mime)['text/plain']);
  assert.ok(forGuest.includes('Сайн байна уу, Болд?') && forGuest.includes('Төлбөр тань баталгаажлаа') && forGuest.includes(`Эмч ${DOC1.name}`));
  assert.ok(forDoctor.includes('Үйлчлүүлэгч: Бат Болд') && !forDoctor.includes(GUEST.email) && !forDoctor.includes(GUEST.phone), 'эмчид үйлчлүүлэгчийн хаяг, утас очихгүй');
  assert.ok(!forGuest.includes(DOC1_MAIL));
  // Хөтөч дахин дахин асуухад, шалгагч хоногоор ажиллахад дахин явахгүй
  for (let i = 0; i < 5; i += 1) { e.clock.t += 5_000; await e.status(ID, token); }
  await e.pass(DAY - 3 * HOUR, 15 * MIN);
  assert.equal(attempts(e), 2);
  // Санд эмчийн хаяг, захидлын бичвэр хадгалагдахгүй; логт хаяг алга
  assert.ok(!JSON.stringify(e.doc(ID)).includes(DOC1_MAIL));
  assert.deepEqual([e.doc(ID).letterCustomer.state, e.doc(ID).letterDoctor.state], ['sent', 'sent']);
  assert.deepEqual(e.logs, []);
});

test('Meet холбоос хойшилсон: холбоосгүй захидал явахгүй, холбоос ирмэгц хоёуланд нь очно', async () => {
  const e = await consultEnv();
  Object.assign(e.g.opts, { meet: 'pending', pendingReads: 99 });
  await booked(e);
  assert.deepEqual([e.g.invitations.length, e.doc(ID).inv.state, e.doc(ID).inv.meet, e.g.mails.length], [1, 'sent', '', 0]);
  await e.pass(10 * MIN);
  assert.equal(attempts(e), 0);
  e.g.opts.pendingReads = 1;
  await e.pass(5 * MIN);
  assert.ok(e.doc(ID).inv.meet);
  assert.deepEqual(letters(e), FIRST);
});

test('цаг шилжсэн: хоёуланд нь «Цаг өөрчлөгдлөө» — хуучин цаг дарж зурсан, холбоос хэвээр; буцааж зөөвөл мөн мэдэгдэнэ', async () => {
  const e = await consultEnv();
  await booked(e);
  const { startMs } = e.fub.rows.get(ID);
  const { meet } = e.doc(ID).inv;
  const to = startMs + DAY + HOUR;
  e.fub.set(ID, { startMs: to, endMs: to + 20 * MIN });
  await e.pass(20 * MIN);
  assert.deepEqual(letters(e, 2), [[GUEST.email, 'Цаг өөрчлөгдлөө'], [DOC1_MAIL, 'Цаг өөрчлөгдлөө']]);
  const t = last(e)['text/plain'];
  assert.ok(t.includes('Өмнөх цаг (хүчингүй): 1-р сарын 12, Мягмар 10:00\nШинэ цаг: 1-р сарын 13, Лхагва гараг, 11:00–11:20') && t.includes(meet));
  e.fub.set(ID, { startMs, endMs: startMs + 20 * MIN });
  await e.pass(20 * MIN);
  assert.equal(e.g.mails.length, 6);
  assert.ok(last(e)['text/plain'].includes('Өмнөх цаг (хүчингүй): 1-р сарын 13, Лхагва 11:00\nШинэ цаг: 1-р сарын 12, Мягмар гараг, 10:00–10:20'));
});

test('эмч солигдсон: үйлчлүүлэгчид «Эмч өөрчлөгдлөө», шинэ эмчид шинэ урилга; хуучин эмчид манай захидал явахгүй (Google өөрөө цуцална); цагтай хамт солигдвол нэг захидалд', async () => {
  const e = await consultEnv();
  await booked(e);
  e.fub.set(ID, { doctor: DOC2 });
  await e.pass(20 * MIN);
  assert.deepEqual(letters(e, 2), [[GUEST.email, 'Эмч өөрчлөгдлөө'], [DOC2_MAIL, 'Онлайн үзлэг товлогдлоо']]);
  assert.deepEqual(e.g.invitations.slice(1).map((i) => [i.kind, i.to]), [['cancel', [DOC1_MAIL]], ['invite', [DOC2_MAIL]]]);
  const { startMs } = e.fub.rows.get(ID);
  e.fub.set(ID, { doctor: DOC1, startMs: startMs + HOUR, endMs: startMs + HOUR + 20 * MIN });
  await e.pass(20 * MIN);
  assert.deepEqual(letters(e, 4), [[GUEST.email, 'Цаг өөрчлөгдлөө'], [DOC1_MAIL, 'Онлайн үзлэг товлогдлоо']]);
  assert.ok(e.g.mailParts(e.g.mails[4].mime)['text/plain'].includes('Эмч мөн өөрчлөгдсөн.'));
});

test('и-мэйл зассан: шинэ хаягт шинэ урилга, эмчид дахин бичихгүй; ижил хаяг бол юу ч явахгүй', async () => {
  const e = await consultEnv();
  const token = await booked(e);
  assert.equal((await e.post({ action: 'fix-email', id: ID, token, email: NEW_MAIL })).json.ok, true);
  assert.deepEqual(letters(e, 2), [[NEW_MAIL, 'Онлайн үзлэгийн урилга']]);
  await e.post({ action: 'fix-email', id: ID, token, email: NEW_MAIL });
  await e.pass(HOUR);
  assert.equal(attempts(e), 3);
});

test('хаягаа сольж байгаад буцааж зассан, энэ хооронд Google тасарсан байсан: ижил хаягт ч шинэ холбоостой захидал очно (өмнөхөд нь байгаа асуумжийн холбоос хүчингүй)', async () => {
  const e = await consultEnv({ photos: true });
  await booked(e);
  assert.ok(last(e) && e.g.mailParts(e.g.mails[0].mime)['text/plain'].includes(e.link(ID, 1)));
  e.g.revokeAll(SENDER);
  e.clock.t += 2 * HOUR;
  for (const mail of [NEW_MAIL, GUEST.email]) await e.runner.fixEmail(ID, mail, { admin: true });
  assert.equal(e.g.mails.length, 2);
  await e.connect();
  await e.pass(15 * MIN);
  assert.deepEqual(letters(e, 2), [[GUEST.email, 'Шинэчилсэн урилга']], 'эмчид, буруу хаягт юу ч явахгүй');
  assert.ok(last(e)['text/plain'].includes(e.link(ID, 3)));
  const open = async (ver) => { const r = await e.ask('open', ID, {}, { token: e.link(ID, ver) }); return r.json.error ?? r.json.form.state; };
  assert.deepEqual([await open(1), await open(2), await open(3)], ['old_link', 'old_link', 'open']);
});

test('эмчийн хаяг: тохируулаагүй бол үйлчлүүлэгчийнх саатахгүй, нэмэхэд эмчид л очно; үйлчлүүлэгчтэй ижил хаяг бол нэг захидал', async () => {
  const e = await consultEnv({ settings: { doctors: [] } });
  await booked(e);
  assert.deepEqual(letters(e), [FIRST[0]]);
  e.setSettings({});
  await e.pass(20 * MIN);
  assert.deepEqual(letters(e, 1), [FIRST[1]]);
  const same = await consultEnv({ settings: { doctors: [{ ...DOC1, email: GUEST.email }] } });
  await booked(same);
  assert.deepEqual(letters(same), [FIRST[0]]);
});

test('цуцлагдсан: манай захидал явахгүй (Google өөрөө мэдэгдэнэ); дахин баталгаажвал шинэ холбоостой урилга', async () => {
  const e = await consultEnv();
  await booked(e);
  e.fub.set(ID, { status: 'cancelled' });
  await e.pass(20 * MIN);
  assert.deepEqual([e.g.mails.length, e.g.invitations.at(-1).kind], [2, 'cancel']);
  const before = e.doc(ID).letterCustomer;
  e.fub.pay(ID);
  await e.pass(20 * MIN);
  assert.deepEqual(letters(e, 2), [[GUEST.email, 'Шинэчилсэн урилга'], [DOC1_MAIL, 'Шинэчилсэн урилга']]);
  assert.notEqual(e.doc(ID).letterCustomer.sig, before.sig);
  assert.ok(last(e)['text/plain'].includes(e.doc(ID).inv.meet));
});

test('Google татгалзсан (429, 403): завсарлаад дахин оролдоно, нэгнийх нь саатал нөгөөг зогсоохгүй; админд хоёр дахь удаагаас тэмдэг; явмагц арилна', async () => {
  for (const how of [refused, { status: 403, body: { error: { code: 403, errors: [{ reason: 'quotaExceeded' }] } } }]) {
    const e = await consultEnv();
    for (let i = 0; i < 2; i += 1) failMail(e, how, GUEST.email);
    await booked(e);
    assert.deepEqual(letters(e), [FIRST[1]], 'эмчийнх саатаагүй');
    assert.deepEqual([e.doc(ID).letterCustomer.state, e.doc(ID).letterCustomer.fail.tries, await flags(e)], ['none', 1, []], 'нэг удаагийн татгалзалд түгшээхгүй');
    await e.pass(5 * MIN);
    assert.deepEqual([e.doc(ID).letterCustomer.fail.tries, await flags(e)], [2, ['letter_failed']]);
    await e.pass(10 * MIN);
    assert.deepEqual(letters(e), [FIRST[1], FIRST[0]]);
    assert.deepEqual([e.doc(ID).letterCustomer.state, e.doc(ID).letterCustomer.fail.tries, await flags(e)], ['sent', 0, []]);
    await e.pass(3 * HOUR);
    assert.equal(attempts(e), 4);
    assert.ok(e.logs.length === 2 && e.logs.every((x) => /^\[consult\] захидал: амжилтгүй \(http_\d+(?:_\w+)?\)$/.test(x)), e.logs.join('|'));
  }
});

test('цаг шилжсэнийг мэдэгдэх захидал татгалзагдсан: өмнөх урилга хүчинтэй хэвээр тооцогдож, дахин оролдохдоо ЗӨВ хуучин цагтай', async () => {
  const e = await consultEnv();
  await booked(e);
  failMail(e, refused, GUEST.email);
  const { startMs } = e.fub.rows.get(ID);
  e.fub.set(ID, { startMs: startMs + HOUR, endMs: startMs + HOUR + 20 * MIN });
  await e.pass(20 * MIN);
  assert.deepEqual(letters(e, 2), [[DOC1_MAIL, 'Цаг өөрчлөгдлөө'], [GUEST.email, 'Цаг өөрчлөгдлөө']]);
  assert.ok(last(e)['text/plain'].includes('Өмнөх цаг (хүчингүй): 1-р сарын 12, Мягмар 10:00'));
});

test('хариу ирээгүй (очсон байж болно): түрээс дуусмагц ганц удаа өөрөө давтана; тэр нь ч тодорхойгүй бол зогсоод админд тэмдэглэнэ; админ дахин илгээхэд тэмдэг арилна; цаг шилжвэл шинэ захидал хэвийн', async () => {
  const one = await consultEnv();
  failMail(one, lost(), GUEST.email);
  await booked(one);
  assert.deepEqual([letters(one), await flags(one)], [[FIRST[1]], []], 'эмчийнх тэр дороо явсан; админд хараахан тэмдэггүй');
  one.clock.t += LEASE_MS - 1_000;
  await one.runner.advance(ID, { force: true });
  assert.equal(one.g.mails.length, 1, 'хожуу явж болох хугацаанд давтахгүй');
  await one.pass(5 * MIN);
  assert.deepEqual([letters(one), one.doc(ID).letterCustomer.state, await flags(one)], [[FIRST[1], FIRST[0]], 'sent', []]);
  assert.ok(!last(one)['text/plain'].includes('дахин илгээж байна'), 'эхнийх нь очоогүй байж болно: анхны урилгатай яг ижил');

  const e = await consultEnv();
  for (let i = 0; i < 2; i += 1) failMail(e, lost(), GUEST.email);
  await booked(e);
  let r = await e.runner.resend(ID);
  assert.deepEqual([r.how, r.who, e.g.mails.length], ['none', [], 1], 'хожуу явж болох хугацаанд админ ч давхар илгээхгүй');
  await e.pass(DAY - 3 * HOUR, 15 * MIN);
  assert.equal(e.g.mails.length, 1, 'үйлчлүүлэгчийнх гурав дахь удаа явсангүй');
  assert.equal(attempts(e), 3);
  assert.deepEqual([e.doc(ID).letterCustomer.state, await flags(e)], ['unsure', ['letter_unsure']]);
  r = await e.runner.resend(ID);
  assert.equal(r.how, 'mail');
  assert.deepEqual([letters(e, 1), await flags(e)], [[[GUEST.email, 'Онлайн үзлэгийн урилга']], []]);
  assert.ok(last(e)['text/plain'].includes('Урилгыг танд дахин илгээж байна.'));

  const m = await consultEnv();
  for (let i = 0; i < 2; i += 1) failMail(m, lost(), GUEST.email);
  await booked(m);
  await m.pass(10 * MIN);
  const { startMs } = m.fub.rows.get(ID);
  m.fub.set(ID, { startMs: startMs + HOUR, endMs: startMs + HOUR + 20 * MIN });
  await m.pass(20 * MIN);
  assert.deepEqual(letters(m, 1), [[GUEST.email, 'Цаг өөрчлөгдлөө'], [DOC1_MAIL, 'Цаг өөрчлөгдлөө']]);
  assert.deepEqual(await flags(m), []);
});

test('тодорхойгүй захидлын ДАВТАЛТ татгалзагдсан: анхных нь «тодорхойгүй» хэвээр, дахин оролдоно; Google ээлжлэн алдаа өгсөн ч очсон байж болох захидал ХОЁРООС хэтрэхгүй', async () => {
  const e = await consultEnv();
  for (const how of [lost(), refused]) failMail(e, how, GUEST.email);
  await booked(e);
  await e.pass(5 * MIN);
  const { letterCustomer: l } = e.doc(ID);
  assert.deepEqual([l.state, l.again, l.fail.tries, letters(e)], ['unsure', 0, 1, [FIRST[1]]]);
  await e.pass(10 * MIN);
  assert.deepEqual([letters(e), e.doc(ID).letterCustomer.state, await flags(e)], [[FIRST[1], FIRST[0]], 'sent', []]);
  const m = await consultEnv();
  for (const how of [lost(), refused, lost(), refused]) failMail(m, how, GUEST.email);
  await booked(m);
  await m.pass(DAY - 3 * HOUR, 15 * MIN);
  assert.deepEqual([letters(m), attempts(m), m.g.failNext.length, await flags(m)], [[FIRST[1]], 4, 1, ['letter_unsure']], 'хоёр дахь тодорхойгүйгээс хойш өөрөө илгээхгүй');
});

test('очсон захидлыг админ дахин илгээж байх зуур функц унтарсан: өмнөх нь очсон хэвээр тул өөрөө ДАХИН илгээхгүй, тэмдэггүй', async () => {
  const e = await consultEnv();
  await booked(e);
  const S = await e.store.settings(true);
  const c = readConsult(ID, e.doc(ID));
  const claimed = claimLetter(c.letterCustomer, c, wantedLetter(c, S, 'customer', e.now()), e.now());
  const later = e.now() + LEASE_MS + 1;
  assert.deepEqual([letterState(claimed, e.now()), letterState(claimed, later), willRepeat(claimed, later), planLetter({ ...c, letterCustomer: claimed }, S, later).op], ['sending', 'sent', false, 'none']);
  assert.deepEqual(flagsOf({ ...c, letterCustomer: claimed }, S, later), []);
  // Анхных нь тодорхойгүй байсан бол давтана
  const first = claimLetter(readConsult(ID, {}).letterCustomer, c, wantedLetter(c, S, 'customer', e.now()), e.now());
  assert.deepEqual([letterState(first, later), willRepeat(first, later), planLetter({ ...c, letterCustomer: first }, S, later).op], ['unsure', true, 'letter']);
});

test('5xx = явсан байж болно (Gmail илгээчихээд алдаа хариулж болно): ганц удаа давтана, түрээс үлдэнэ — хуучин цагтай нь шинээс хойно очихгүй', async () => {
  for (const status of [500, 502, 503]) {
    const e = await consultEnv();
    ranBut5xx(e, status, GUEST.email);
    await booked(e);
    await e.pass(DAY, 15 * MIN);
    assert.deepEqual(letters(e), [...FIRST, FIRST[0], DAY_BEFORE], 'эхнийх нь үнэндээ очсон байсан: хоёр ижил урилга, түүнээс олон биш');
    assert.deepEqual([e.doc(ID).letterCustomer.state, await flags(e)], ['sent', []]);
  }
  // Хоёулаа 5xx, тасралтгүй: 25 цагт захидал бүрийг ХОЁР удаа
  const all = await consultEnv();
  const real = all.g.fetchImpl;
  all.g.fetchImpl = async (url, init) => { const res = await real(url, init); return isMail(String(url)) ? new Response('{}', { status: 503 }) : res; };
  await booked(all);
  await all.pass(25 * HOUR, 15 * MIN);
  assert.deepEqual([letters(all), await flags(all)], [[...FIRST, ...FIRST, DAY_BEFORE, DAY_BEFORE], ['letter_unsure']]);
  // 5xx-ийн дараа шууд цаг шилжсэн: түрээс дуустал шинэ захидал хүлээнэ
  const m = await consultEnv();
  ranBut5xx(m, 503, GUEST.email);
  await booked(m);
  const { startMs } = m.fub.rows.get(ID);
  m.fub.set(ID, { startMs: startMs + HOUR, endMs: startMs + HOUR + 20 * MIN });
  m.clock.t += 10_000;
  await m.runner.advance(ID, { force: true });
  assert.equal(letters(m).filter(([to]) => to === GUEST.email).length, 1);
  await m.pass(5 * MIN);
  assert.deepEqual(letters(m).filter(([to]) => to === GUEST.email).at(-1), [GUEST.email, 'Цаг өөрчлөгдлөө']);
});

test('захидлын хүсэлт ГАРАХААС ӨМНӨХ саатал (Google token, сан): яваагүй нь тодорхой тул өөрөө дахин оролдоно — «тодорхойгүй» болж гацахгүй', async () => {
  for (const how of ['token-timeout', 'token-503', 'store']) {
    const e = await consultEnv();
    for (const to of [GUEST.email, DOC1_MAIL]) failMail(e, refused, to);
    await booked(e);
    assert.equal(e.g.mails.length, 0);
    // Дараагийн оролдлого шинэ instance дээр: зөвхөн захидал үлдсэн, token-ийг эхнээс нь авна
    const cold = e.instance();
    if (how === 'store') {
      const get = e.fs.get;
      let left = 1;
      e.fs.get = async (path, ...rest) => { if (path === 'consult_google/oauth' && left) { left -= 1; throw new TypeError('fetch failed'); } return get(path, ...rest); };
    } else e.g.failNext.push({ match: (u) => u.includes('oauth2'), ...(how === 'token-503' ? { status: 503, body: {} } : lost()) });
    e.clock.t += 5 * MIN;
    await cold.runner.advance(ID);
    const { letterCustomer: l } = e.doc(ID);
    assert.deepEqual([l.state, l.fail.tries], ['none', 2], how);
    await e.pass(30 * MIN);
    assert.deepEqual(letters(e).sort(), [...FIRST].sort(), how);
    assert.deepEqual(await flags(e), [], how);
  }
});

test('эмчийн захидал: очсон эсэх тодорхойгүй / дахин дахин татгалзагдсан бол мөн тэмдэгтэй; «Дахин илгээх» дутуу байгаа хүнд л явуулна', async () => {
  const e = await consultEnv();
  for (let i = 0; i < 2; i += 1) failMail(e, lost(), DOC1_MAIL);
  await booked(e);
  await e.pass(10 * MIN);
  assert.deepEqual([letters(e), await flags(e)], [[FIRST[0]], ['letter_unsure']]);
  let r = await e.runner.resend(ID);
  assert.deepEqual([r.how, r.who, letters(e, 1), await flags(e)], ['mail', ['doctor'], [[DOC1_MAIL, 'Онлайн үзлэгийн урилга']], []], 'үйлчлүүлэгчид давхар очоогүй');
  assert.ok(last(e)['text/plain'].includes('Сайн байна уу, Зохиомол эмч Нэг эмч ээ?') && last(e)['text/plain'].includes('Үйлчлүүлэгч: Бат Болд'));
  // Дутуу хүн байхгүй болсон: одоо үйлчлүүлэгчид
  e.clock.t += 2 * MIN;
  r = await e.runner.resend(ID);
  assert.deepEqual([r.how, r.who, letters(e, 2)], ['mail', ['customer'], [FIRST[0]]]);

  // Зөвхөн эмчийнх татгалзагдсан: 2 дахь удаагаас тэмдэгтэй; товч түүнийг л явуулна
  const d = await consultEnv();
  for (let i = 0; i < 3; i += 1) failMail(d, refused, DOC1_MAIL);
  await booked(d);
  assert.deepEqual(await flags(d), []);
  await d.pass(5 * MIN);
  assert.deepEqual(await flags(d), ['letter_failed']);
  d.g.failNext.length = 0;
  r = await d.runner.resend(ID);
  assert.deepEqual([r.how, r.who, letters(d), d.doc(ID).mails, await flags(d)], ['invite', ['doctor'], FIRST, 0, []]);

  // Хоёулаа тодорхойгүй: нэг даралтаар хоёуланд нь
  const b = await consultEnv();
  for (const to of [GUEST.email, DOC1_MAIL, GUEST.email, DOC1_MAIL]) failMail(b, lost(), to);
  await booked(b);
  await b.pass(10 * MIN);
  assert.equal(b.g.mails.length, 0);
  r = await b.runner.resend(ID);
  assert.deepEqual([r.how, r.who, letters(b).map(([to]) => to).sort(), b.doc(ID).mails, await flags(b)], ['mail', ['customer', 'doctor'], [GUEST.email, DOC1_MAIL].sort(), 1, []]);
});

test('«Дахин илгээх» × захидлын төлөв × Gmail-ийн хариу: цонхонд нэрлэсэн хүнээс өөр хэнд ч очихгүй, нэг даралтаар бүгдэд нь, `who` = үнэхээр авсан хүмүүс', async () => {
  const TO = { customer: GUEST.email, doctor: DOC1_MAIL };
  // waiting = хариу ирээгүй, шалгагч өөрөө давтах гэж байна; unsure = давталт нь ч тодорхойгүй
  const STATES = ['sent', 'failed', 'waiting', 'unsure'];
  for (const customer of STATES) for (const doctor of STATES) for (const refuse of [[], ['customer'], ['doctor'], ['customer', 'doctor']]) {
    const name = `${customer} / ${doctor} / татгалзах: ${refuse}`;
    const e = await consultEnv();
    const now = { customer, doctor };
    for (const [who, state] of Object.entries(now)) if (state !== 'sent') failMail(e, state === 'failed' ? refused : lost(), TO[who]);
    await booked(e);
    e.clock.t += LEASE_MS + MIN;
    // Давталт нь ч тодорхойгүй: зөвхөн тэр хүнийхийг нэг алхам урагшлуулна (нөгөөгийнх нь товлосон цаг болоогүй)
    if (Object.values(now).includes('unsure')) {
      const doc = readConsult(ID, e.doc(ID));
      const again = {};
      for (const [who, state] of Object.entries(now)) if (state === 'unsure') again[LETTERS[who]] = { ...doc[LETTERS[who]], again: 1 };
      await e.store.putResult(ID, again);
    }
    const settings = await e.store.settings(true);
    assert.deepEqual(Object.keys(TO).map((who) => letterView(readConsult(ID, e.doc(ID)), settings, who, e.clock.t).state), [customer, doctor], name);
    const to = await named(e);
    const missing = Object.keys(TO).filter((who) => ({ customer, doctor })[who] !== 'sent');
    assert.deepEqual(to, missing.length ? missing : ['customer'], name);
    for (const who of refuse) for (let i = 0; i < 5; i += 1) failMail(e, refused, TO[who]);
    const before = e.g.mails.length;
    let r;
    try {
      r = await e.runner.resend(ID, { to });
    } catch (x) {
      assert.equal(x.name, 'GoogleError', name);
      r = { how: 'threw', who: [] };
    }
    const got = Object.keys(TO).filter((who) => e.g.mails.slice(before).some((m) => m.to === TO[who]));
    assert.deepEqual([got, r.who, e.g.mails.length - before], [to.filter((who) => !refuse.includes(who)), got, got.length], name);
    if (!got.length) assert.ok(['none', 'threw'].includes(r.how), `${name}: ${r.how}`);
  }
});

test('«Дахин илгээх», хуучирсан хуудас / зэрэг даралт: нэрлэсэн хүнд аль хэдийн очсон бол юу ч илгээхгүй (`changed`), үйлчлүүлэгчид илүү захидал очихгүй', async () => {
  // Хуудас нээхэд эмчийнх татгалзагдсан байсан; дараа нь шалгагч хүргэсэн
  const e = await consultEnv();
  for (let i = 0; i < 2; i += 1) failMail(e, refused, DOC1_MAIL);
  await booked(e);
  await e.pass(5 * MIN);
  const to = await named(e);
  assert.deepEqual(to, ['doctor']);
  await e.pass(HOUR);
  assert.deepEqual(letters(e), FIRST);
  const r = await e.runner.resend(ID, { to });
  assert.deepEqual([r.how, r.who, e.g.mails.length, e.doc(ID).mails], ['changed', [], 2, 0]);
  // Google эмчийн хаягийг байнга татгалзана: олон дарахад ч үйлчлүүлэгчид юу ч очихгүй, дахин илгээх эрх дуусахгүй
  const f = await consultEnv();
  for (let i = 0; i < 40; i += 1) failMail(f, refused, DOC1_MAIL);
  await booked(f);
  for (let i = 0; i < 6; i += 1) { f.clock.t += 2 * MIN; assert.equal((await f.runner.resend(ID, { to: await named(f) })).how, 'none'); }
  assert.deepEqual([letters(f), f.doc(ID).mails, await flags(f)], [[FIRST[0]], 0, ['letter_failed']]);
  // Хоёр ажилтан зэрэг дарсан (санамсаргүй дараалал): хүн бүрд яг нэг захидал
  for (let k = 0; k < 60; k += 1) {
    const w = await consultEnv();
    failMail(w, refused, DOC1_MAIL);
    await booked(w);
    w.clock.t += 6 * MIN;
    let s = k * 7919 + 1;
    const rnd = () => { s = (s * 1_103_515_245 + 12_345) % 2_147_483_648; return s / 2_147_483_648; };
    w.hooks.beforeGoogle = async () => { for (let i = Math.floor(rnd() * 12); i > 0; i -= 1) await null; if (rnd() < 0.5) await new Promise((x) => { setImmediate(x); }); };
    const late = async () => { for (let i = Math.floor(rnd() * 40); i > 0; i -= 1) await null; return w.instance().runner.resend(ID, { to: ['doctor'] }); };
    const rs = await Promise.all([w.runner.resend(ID, { to: ['doctor'] }), late()]);
    assert.deepEqual([count(w, GUEST.email), count(w, DOC1_MAIL)], [1, 1], `${k}: ${rs.map((x) => x.how ?? x.error)}`);
    assert.ok(rs.every((x) => !(x.who ?? []).includes('customer')), String(k));
  }
});

test('«Дахин илгээх», хаяг өөрчлөгдсөн: мэдээлэл нь хэвээр хүнийг нэрлэхгүй; хаяггүй эмч рүү солигдвол өмнөх эмчийн захидал тэмдэг үлдээхгүй; зөвхөн календарь явсныг ялгана', async () => {
  const a = await consultEnv({ settings: { doctors: [] } });
  await booked(a);
  a.setSettings({ doctors: [{ ...DOC1, email: DOC1_MAIL }] });
  a.clock.t += MIN;
  assert.deepEqual(await named(a), ['doctor'], 'эмчийн хаяг нэмэгдсэн');
  let r = await a.runner.resend(ID, { to: ['doctor'] });
  assert.deepEqual([r.how, r.who, letters(a, 1)], ['invite', ['doctor'], [FIRST[1]]]);

  const c = await consultEnv();
  await booked(c);
  c.clock.t += 5 * MIN;
  c.g.failNext.push({ match: (u) => u.includes('/calendar/v3/'), status: 429, body: {} });
  await c.runner.fixEmail(ID, NEW_MAIL, { admin: true });
  c.clock.t += 30_000;
  assert.deepEqual(await named(c), ['customer'], 'үйлчлүүлэгчийн хаяг зассан, календарь татгалзсан');
  r = await c.runner.resend(ID, { to: ['customer'] });
  assert.deepEqual([r.how, r.who, letters(c, 2)], ['invite', ['customer'], [[NEW_MAIL, 'Онлайн үзлэгийн урилга']]]);

  for (const how of ['өөр эмч', 'хаяг хассан']) {
    const d = await consultEnv({ settings: { doctors: [{ ...DOC1, email: DOC1_MAIL }] } });
    for (let i = 0; i < 2; i += 1) failMail(d, lost(), DOC1_MAIL);
    await booked(d);
    await d.pass(5 * MIN);
    assert.deepEqual(await flags(d), ['letter_unsure'], how);
    if (how === 'өөр эмч') d.fub.set(ID, { doctor: DOC2 });
    else d.setSettings({ doctors: [] });
    await d.pass(HOUR, 15 * MIN);
    assert.deepEqual([await flags(d), await named(d)], [['doctor_email'], ['customer']], how);
    assert.equal(letterView(readConsult(ID, d.doc(ID)), await d.store.settings(true), 'doctor', d.clock.t).state, 'none', how);
  }

  // Бүгдэд очсон байхад дарсан, гэтэл UB Beauty-д цаг нь шилжсэн байсан: хоёуланд нь шинэ цаг НЭГ удаа, «дахин илгээж байна» нэмж очихгүй
  const m = await consultEnv();
  await booked(m);
  const { startMs } = m.fub.rows.get(ID);
  m.fub.set(ID, { startMs: startMs + HOUR, endMs: startMs + HOUR + 20 * MIN });
  m.clock.t += MIN;
  r = await m.runner.resend(ID, { to: await named(m) });
  assert.deepEqual([r.how, r.who, letters(m, 2), m.doc(ID).mails], ['invite', ['customer', 'doctor'], [[GUEST.email, 'Цаг өөрчлөгдлөө'], [DOC1_MAIL, 'Цаг өөрчлөгдлөө']], 0]);

  // Meet холбоос үүсээгүй үед дарсан: зөвхөн Google-ийн урилга явсан; дараагийн даралтад илгээх зүйл алга
  const p = await consultEnv();
  Object.assign(p.g.opts, { meet: 'pending', pendingReads: 99 });
  p.g.failNext.push({ match: (u) => u.includes('/calendar/v3/'), status: 429, body: {} });
  await booked(p);
  assert.deepEqual([p.g.invitations.length, await named(p)], [0, ['customer', 'doctor']]);
  r = await p.runner.resend(ID, { to: ['customer', 'doctor'] });
  assert.deepEqual([r.how, r.who, p.g.invitations.length, p.g.mails.length], ['calendar', [], 1, 0]);
  assert.equal((await p.runner.resend(ID, { to: await named(p) })).how, 'none');
});

test('нэг шуудантай хоёр эмч: эмч солигдвол шинэ эмчийн нэртэй захидал очно', async () => {
  const e = await consultEnv({ settings: { doctors: [DOC1, DOC2].map((x) => ({ ...x, email: DOC1_MAIL })) } });
  await booked(e);
  e.fub.set(ID, { doctor: DOC2 });
  await e.pass(20 * MIN);
  assert.deepEqual(letters(e, 2), [[GUEST.email, 'Эмч өөрчлөгдлөө'], [DOC1_MAIL, 'Онлайн үзлэг товлогдлоо']]);
  assert.ok(last(e)['text/plain'].includes(`Сайн байна уу, ${DOC2.name} эмч ээ?`));
});

test('тодорхойгүй захидлын ДАРАА шууд цаг шилжсэн: хуучин нь Google талд хожуу явж болох тул түрээс дуустал шинийг явуулахгүй — сүүлд очих нь шинэ цаг', async () => {
  const e = await consultEnv();
  failMail(e, lost(), GUEST.email);
  await booked(e);
  const at = e.clock.t;
  const { startMs } = e.fub.rows.get(ID);
  e.fub.set(ID, { startMs: startMs + HOUR, endMs: startMs + HOUR + 20 * MIN });
  e.clock.t = at + 10_000;
  await e.runner.advance(ID, { force: true });
  assert.ok(!letters(e).some(([to]) => to === GUEST.email), 'түрээс дуусаагүй');
  assert.equal(e.live()[0].start.dateTime, new Date(startMs + HOUR).toISOString(), 'календарийн урилга саатахгүй');
  e.clock.t = at + LEASE_MS + 1_000;
  await e.sweep();
  assert.deepEqual(letters(e).filter(([to]) => to === GUEST.email), [[GUEST.email, 'Цаг өөрчлөгдлөө']]);
});

test('функц захидал илгээж БАЙХДАА унтарсан: түрээс дуусмагц өөр ажил ганц удаа давтана, хүн урилгагүй үлдэхгүй', async () => {
  const e = await consultEnv();
  await e.register(ID);
  e.fub.pay(ID);
  e.clock.t += 5 * MIN;
  let died;
  const dead = new Promise((r) => { died = r; });
  e.hooks.beforeGoogle = (url) => { if (!isMail(url)) return undefined; e.hooks.beforeGoogle = null; died(); return new Promise(() => {}); };
  const job = e.sweep();
  await Promise.race([job, dead]);
  assert.equal(e.doc(ID).letterCustomer.state, 'sending', 'илгээхийн ӨМНӨ тэмдэглэсэн');
  const other = e.instance();
  await e.sweep(other.cron);
  assert.equal(attempts(e), 0);
  e.clock.t += LEASE_MS + 1_000;
  await e.sweep(other.cron);
  assert.deepEqual([letters(e), await flags(e)], [FIRST, []]);
  await e.pass(DAY - 3 * HOUR, 15 * MIN);
  assert.equal(attempts(e), 2);
  // Давтаж байхдаа мөн унтарсан: дахин явуулахгүй, админд. Урилга нь очоогүй байж болзошгүй хүнд маргаашийн сануулга (Meet холбоостой) явна
  const w = await consultEnv();
  await w.register(ID);
  w.fub.pay(ID);
  for (let i = 0; i < 2; i += 1) {
    w.clock.t += 5 * MIN;
    const hung = new Promise((r) => { w.hooks.beforeGoogle = (url) => { if (!isMail(url)) return undefined; w.hooks.beforeGoogle = null; r(); return new Promise(() => {}); }; });
    await Promise.race([w.sweep(w.instance().cron), hung]);
  }
  await w.pass(DAY - 3 * HOUR, 15 * MIN);
  assert.deepEqual([letters(w), await flags(w)], [[FIRST[1]], ['letter_unsure']]);
  await w.pass(3 * HOUR, 15 * MIN);
  assert.deepEqual(letters(w), [FIRST[1], DAY_BEFORE]);
});

test('зэрэг ирсэн ажлууд (хөтөч × 3, шалгагч × 2, админ, өөр instance) → хүн бүрд яг нэг захидал', async () => {
  const e = await consultEnv();
  const token = await e.register(ID);
  e.fub.pay(ID);
  e.clock.t += 5 * MIN;
  const [b, c] = [e.instance(), e.instance()];
  const all = () => Promise.all([e.status(ID, token), e.status(ID, token, { handler: b.site }), e.status(ID, token, { handler: c.site }), e.sweep(), e.sweep(b.cron), c.runner.advance(ID, { force: true })]);
  await all();
  for (let i = 0; i < 6; i += 1) { e.clock.t += 4_000; await all(); }
  await e.pass(20 * MIN);
  assert.deepEqual(letters(e).sort(), [...FIRST].sort());
  assert.equal(attempts(e), 2);
});

test('захидал илгээж БАЙХ агшинд и-мэйл зассан: хуучин хаягт явсныг тэмдэглээд шинэ хаягт шинээр илгээнэ — аль нь ч алдагдахгүй', async () => {
  const e = await consultEnv();
  const token = await e.register(ID);
  e.fub.pay(ID);
  e.clock.t += 5 * MIN;
  let fixed;
  e.hooks.beforeGoogle = async (url) => {
    if (!isMail(url)) return;
    e.hooks.beforeGoogle = null;
    fixed = await e.post({ action: 'fix-email', id: ID, token, email: NEW_MAIL }, { handler: e.instance().site });
  };
  await e.sweep();
  assert.equal(fixed.json.ok, true);
  await e.pass(10 * MIN);
  const to = letters(e).map(([x]) => x);
  assert.deepEqual([to.filter((x) => x === GUEST.email).length, to.filter((x) => x === NEW_MAIL).length, to.filter((x) => x === DOC1_MAIL).length], [1, 1, 1]);
  assert.deepEqual([e.doc(ID).letterCustomer.state, await flags(e)], ['sent', []]);
});

test('нэг хүсэлтийн хугацаа: Google удаан хариулбал үлдсэн захидлыг дараагийн шалгалтад үлдээнэ (функц хугацаандаа багтана), бүгд нэг удаа явна', async () => {
  const e = await consultEnv();
  await e.register(ID);
  e.fub.pay(ID);
  e.clock.t += 5 * MIN;
  const started = e.clock.t;
  let latest = 0;
  e.hooks.beforeGoogle = () => { latest = e.clock.t - started; e.clock.t += 9_000; };
  await e.sweep();
  assert.ok(latest <= 27_000, `сүүлийн хүсэлт ${latest} мс-д эхэлсэн`);
  assert.ok(e.g.mails.length < 2);
  e.hooks.beforeGoogle = null;
  await e.pass(10 * MIN);
  assert.deepEqual(letters(e), FIRST);
});

test('Gmail гацсан (хариугүй 12 с): үйлчлүүлэгчийн хөтөч 25 секундэд багтаж хариугаа авна; админы товч хугацаа хэтэрсэн бол илгээхгүй', async () => {
  const e = await consultEnv();
  const token = await e.register(ID);
  e.fub.pay(ID);
  e.clock.t += 5 * MIN;
  e.hooks.beforeGoogle = (url) => { e.clock.t += isMail(url) ? 12_000 : 500; if (isMail(url)) throw lost().throw; };
  let at = e.clock.t;
  const seen = await e.status(ID, token);
  assert.ok(e.clock.t - at < 25_000, `${e.clock.t - at} мс`);
  assert.deepEqual([seen.visit.invite.state, Boolean(seen.visit.invite.meet)], ['sent', true], 'Meet холбоос эхний хариунд');
  e.hooks.beforeGoogle = null;
  await e.pass(20 * MIN);
  assert.deepEqual(letters(e), FIRST, 'хариу ирээгүй, хугацаандаа багтаагүй нь дараагийн шалгалтад');

  const slow = await consultEnv();
  await booked(slow);
  slow.clock.t += 10 * MIN;
  slow.hooks.beforeGoogle = () => { slow.clock.t += 11_500; };
  at = slow.clock.t;
  assert.equal((await slow.runner.resend(ID)).error, 'busy');
  assert.ok(slow.clock.t - at < 30_000);
  assert.equal(slow.g.mails.length, 2);
});

test('«Дахин илгээх»: хараахан яваагүй захидал байвал түүнийг (`invite`), бүгд явсан бол үйлчлүүлэгчид дахин (`mail`); илгээх алдаа дээш гарна, төлөв үнэн', async () => {
  const e = await consultEnv();
  failMail(e, refused, GUEST.email);
  await booked(e);
  assert.equal(e.doc(ID).letterCustomer.fail.tries, 1);
  let r = await e.runner.resend(ID);
  assert.deepEqual([r.how, e.doc(ID).mails, letters(e, 1)], ['invite', 0, [FIRST[0]]], 'завсар хүлээхгүй, дахин илгээлтийн тоонд орохгүй');
  // Дахин илгээх үед Google татгалзсан: өмнөх нь очсон хэвээр, алдаа нуугдахгүй
  failMail(e, refused);
  await assert.rejects(() => e.runner.resend(ID), (x) => x.name === 'GoogleError' && x.status === 429);
  assert.deepEqual([e.doc(ID).letterCustomer.state, e.doc(ID).mails, await flags(e)], ['sent', 1, []]);
  // Хариу ирээгүй: өмнөх нь ТОДОРХОЙ очсон тул түгшээхгүй
  e.clock.t += 2 * MIN;
  failMail(e, lost());
  await assert.rejects(() => e.runner.resend(ID), (x) => x.kind === 'timeout');
  assert.deepEqual([e.doc(ID).letterCustomer.state, await flags(e)], ['sent', []]);
  e.clock.t += 2 * MIN;
  r = await e.runner.resend(ID);
  assert.deepEqual([r.how, letters(e).at(-1)], ['mail', FIRST[0]]);
  // Meet холбоос хараахан байхгүй бол илгээх зүйлгүй
  const p = await consultEnv();
  Object.assign(p.g.opts, { meet: 'pending', pendingReads: 99 });
  await booked(p);
  assert.equal((await p.runner.resend(ID)).how, 'none');
  assert.equal(p.g.mails.length, 0);
});

test('Google тасарсан: урилга, захидал хуримтлагдаж, дахин холбоход хүн бүрд нэг удаа; «холбоостой хүн шууд орно» захидлыг саатуулахгүй', async () => {
  const e = await consultEnv({ settings: { openMeet: true }, scopes: [SCOPES.calendar, SCOPES.gmail, SCOPES.meet] });
  e.g.opts.meetApi = false;
  await booked(e);
  assert.deepEqual(letters(e), FIRST, 'нээлттэй болгож чадаагүй ч захидал явсан');
  await e.register(bid(2), { email: 'hoyor@example.com', phone: '88112233' }, { phone: '88112233', doctor: DOC2, startMs: T0 + 3 * DAY });
  e.g.revokeAll(SENDER);
  e.clock.t += 2 * HOUR;
  e.fub.pay(bid(2));
  await e.pass(30 * MIN);
  assert.equal(e.g.mails.length, 2);
  await e.connect();
  await e.pass(15 * MIN);
  assert.deepEqual(letters(e, 2), [['hoyor@example.com', 'Онлайн үзлэгийн урилга'], [DOC2_MAIL, 'Онлайн үзлэг товлогдлоо']]);
});

test('календарийн шинэ урилга хараахан яваагүй бол шинэ хаяг, шинэ цагтай захидал түүнээс түрүүлэхгүй', async () => {
  // «Нээлттэй болгох» бүтэлгүйтээд завсарлаж байх үед («sent» төлөвт nextTry) хаяг солигдсон
  const e = await consultEnv({ settings: { openMeet: true }, scopes: [SCOPES.calendar, SCOPES.gmail, SCOPES.meet] });
  e.g.opts.meetApi = false;
  const token = await booked(e);
  assert.ok(e.doc(ID).inv.state === 'sent' && e.doc(ID).inv.nextTry > e.clock.t);
  await e.post({ action: 'fix-email', id: ID, token, email: NEW_MAIL });
  const order = () => [e.g.invitations.some((i) => i.to.includes(NEW_MAIL)), e.g.mails.some((m) => m.to === NEW_MAIL)];
  assert.equal(order()[1], order()[0], 'захидал дангаараа явахгүй');
  await e.pass(10 * MIN);
  assert.deepEqual(order(), [true, true]);
});

test('хуучин баримт (энэ боломжоос өмнө урилга нь явсан): удахгүй болох үзлэгт хүн бүрд НЭГ захидал, календарийн урилга давхардахгүй; өнгөрсөн, цуцлагдсанд явахгүй', async () => {
  const e = await consultEnv();
  /** Захидлын талбаргүй хуучин баримт болгоно */
  const old = (id) => { const d = { ...e.doc(id) }; delete d.letterCustomer; delete d.letterDoctor; e.ffs.seed(`consults/${id}`, d, encodeFields); };
  await booked(e);
  await booked(e, bid(2), { email: 'hoyor@example.com', phone: '88112233' }, { phone: '88112233', startMs: T0 + 4 * HOUR });
  await booked(e, bid(3), { email: 'gurav@example.com', phone: '80112233' }, { phone: '80112233', startMs: T0 + 5 * DAY });
  e.fub.set(bid(3), { status: 'cancelled' });
  await e.pass(20 * MIN);
  await e.pass(5 * HOUR, 15 * MIN);              // хоёр дахь үзлэг өнгөрсөн
  for (const n of [1, 2, 3]) old(bid(n));
  const before = [e.g.mails.length, e.g.invitations.length];
  await e.pass(DAY, 15 * MIN);
  for (const n of [2, 3]) await e.runner.advance(bid(n), { force: true });
  assert.deepEqual(letters(e, before[0]), [...FIRST, DAY_BEFORE], 'дутуу байсан урилга, өмнөх өдөр нь сануулга');
  assert.equal(e.g.invitations.length, before[1]);
});

test('гэмтсэн захидлын талбар аюулгүй уншигдана', () => {
  const none = { state: 'none', sig: '', start: 0, doc: '', to: '', at: 0 };
  for (const junk of [undefined, null, 'x', 7, [], {}, { state: 'weird', sig: 5, back: 'x', fail: [] }]) {
    assert.deepEqual(readConsult(ID, { letterCustomer: junk }).letterCustomer, { ...none, leaseUntil: 0, again: 0, back: none, fail: { sig: '', at: 0, tries: 0, err: '', next: 0 } });
  }
});
