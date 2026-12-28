// «Онлайн үзлэг» — ажилтны ШИЙДЭХ зүйлс (api/_lib/consult/unlinked.js, alerts.js, staff-mail.js, flow.js URGENT, runner.js adopt / acknowledge,
// visits-admin.js «alerts», «visits alert») ЖИНХЭНЭ кодоор, хуурамч сан, Google, UB Beauty-тэй: бүртгэлгүй орсон захиалга алдагдахгүй, төлсөн
// хүн урилгагүй үлдэхгүй; захидал зүйл бүрт нэг удаа, нэр, утасгүй; «Шийдсэн» нь тооноос хасна, шинэ зүйл гарвал дахин тоологдоно.
// Сүлжээгүй. Бүх нэр, утас, хаяг ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MORNING_H } from '../../api/_lib/consult/alerts.js';
import { alertFields, alertsOf, readConsult, URGENT } from '../../api/_lib/consult/flow.js';
import { readSettings } from '../../api/_lib/consult/settings.js';
import { ADMIN_PAGE, MAX_ROWS, STAFF_TEXT, staffMail } from '../../api/_lib/consult/staff-mail.js';
import { UNLINKED_DOC } from '../../api/_lib/consult/store.js';
import { NOTICE_REFUND } from '../../api/_lib/consult/texts.js';
import { COPIES, KEEP_MS, LOOK_BACK_MS, READS, readUnlinked, REREAD_MS, WAIT_MS } from '../../api/_lib/consult/unlinked.js';
import { FORM_VERSION } from '../../assets/js/consult-form-schema.js';
import { ANSWERS, bid, consultEnv, DAY, DOC1, DOC1_MAIL, DOC2, GUEST, HOUR, MIN, photoOf, SENDER, T0 } from './_consult-env.mjs';

const STAFF = 'resepshn@example.org';
const act = async (e, body) => (await e.admin.handle(body, { email: 'hello@skinaid.mn' }, e.now()));
const alertList = async (e) => (await act(e, { action: 'visits', when: 'alert' })).body;
const doc = (e) => e.ffs.read(UNLINKED_DOC);
const ids = async (e) => (await e.unlinked.list()).map((x) => x.id);
/** Ажилтны хаягт очсон захидлууд; news = зөвхөн шийдэх зүйлийн тухай (өглөөнийх биш) */
const staff = (e) => e.g.mails.filter((m) => m.to === STAFF).map((m) => e.g.mailParts(m.mime));
const news = (e) => staff(e).filter((m) => m.subject.startsWith('Шийдэх зүйл'));
/** HTML захидлын харагдах бичвэр */
const plain = (html) => html.replace(/<[^>]+>/g, '').replaceAll('&nbsp;', ' ');
/** Нээлттэй, бүх холболт бүрэн; шалгагч нэг ажилласан */
async function open(over = {}) {
  const e = await consultEnv({ photos: true, ...over, settings: { mode: 'on', ...over.settings } });
  await e.sweep();
  return e;
}
const readsOf = (e, id) => e.fub.calls.filter((c) => c.url.endsWith(`/bookings/${id}`)).length;

// ── Бүртгэлгүй орсон захиалга ────────────────────────────────────────────────

test('бүртгэлгүй: төлөгдсөн онлайн захиалга 20 минутын дараа жагсаалтад; бүртгэлтэй, өөр үйлчилгээ, төлөгдөөгүй, цуцлагдсан нь орохгүй; баримтад нэр, утас алга', async () => {
  const e = await open();
  await e.register(bid(1), {}, { startMs: T0 + 2 * DAY });                                 // манайд бүртгэлтэй
  e.stray(bid(1), { startMs: T0 + 2 * DAY });
  e.stray(bid(2), { startMs: T0 + 2 * DAY });
  e.stray(bid(3), { startMs: T0 + 2 * DAY, service: 'oor-uilchilgee' }, { service: 'Онлайн зөвлөгөө' });   // нэр нь төстэй, өөр үйлчилгээ
  e.stray(bid(4), { startMs: T0 + 2 * DAY, status: 'cancelled', pay: 'expired' });
  e.stray(bid(5), { startMs: T0 + 3 * DAY, status: 'pending_payment', pay: 'pending' });
  e.stray(bid(6), { startMs: T0 + 2 * DAY }, { service: 'Арьсны үзлэг' });
  e.stray(bid(7), { startMs: T0 - 10 * MIN });                                               // тулгах үед цаг нь аль хэдийн өнгөрсөн
  e.stray(bid(8), { startMs: T0 + 2 * DAY }, { source: 'site' });                            // сайтын холбоо барих маягт
  await e.pass(WAIT_MS - 5 * MIN);
  assert.deepEqual([await ids(e), readsOf(e, bid(2))], [[], 0], 'төлбөр, бүртгэл нь замдаа байж болно');
  await e.pass(5 * MIN);
  assert.deepEqual(await ids(e), [bid(2)], 'бүртгэлтэй нь нэг ч удаа гарч ирэхгүй: ажилтанд худал мэдэгдэх байсан');
  await e.pass(5 * MIN);
  assert.deepEqual(await ids(e), [bid(2)]);
  assert.deepEqual(readUnlinked(doc(e)).list, [{ id: bid(2), startMs: T0 + 2 * DAY, endMs: T0 + 2 * DAY + 20 * MIN, doctor: DOC1.name, at: readUnlinked(doc(e)).list[0].at, told: false }]);
  assert.deepEqual([readsOf(e, bid(6)), readsOf(e, bid(8)), doc(e).todo], [0, 0, [bid(5)]], 'онлайн гэсэн нэргүйг UB Beauty-ээс асуухгүй; төлбөр хүлээж буй нь дараа дахин');
  assert.equal((await e.store.copies(0, T0, 1))[0].at, T0 + 1, 'сангийн цаг микросекундтэй: сүүлчийн хуулбар дараагийн удаа дахин орж ирэхгүй');
  for (const s of ['Болд', GUEST.phone, '@']) assert.ok(!JSON.stringify(doc(e)).includes(s), s);
  // Хувийн мэдээлэлтэй холбоо барих маягт ижил цуглуулгад байдаг: сангаас зөвхөн дөрвөн талбар уншина
  const query = e.ffs.calls.find((c) => c.url.endsWith(':runQuery') && c.body.structuredQuery.from[0].collectionId === 'bookings').body.structuredQuery;
  assert.deepEqual(query.select.fields.map((f) => f.fieldPath), ['source', 'ubId', 'service', 'createdAt']);
  // Хожуу төлсөн: дараагийн ажиллагаанд орно; төлөөгүй хугацаа дууссан бол алга болно
  e.fub.pay(bid(5));
  await e.pass(5 * MIN);
  assert.deepEqual([await ids(e), doc(e).todo], [[bid(2), bid(5)], []]);
});

test('бүртгэлгүй: UB Beauty-д зөөсөн, цуцалсан, өөр үйлчилгээ болгосон, өөрөө бүртгүүлсэн нь жагсаалтад тусна; цаг нь өнгөрсөн ч шийдэх хүртэл 30 хоног үлдэнэ', async () => {
  const e = await open();
  for (const n of [1, 2, 3, 4, 5]) e.stray(bid(n), { startMs: T0 + n * DAY });
  await e.pass(30 * MIN);
  assert.deepEqual(await ids(e), [1, 2, 3, 4, 5].map(bid));
  const before = readsOf(e, bid(1));
  await e.pass(REREAD_MS - 15 * MIN);
  assert.equal(readsOf(e, bid(1)), before, 'хагас цаг тутам л дахин уншина');
  e.fub.set(bid(1), { startMs: T0 + 9 * DAY, endMs: T0 + 9 * DAY + 20 * MIN, doctor: DOC2 });
  e.fub.set(bid(2), { status: 'cancelled' });
  e.fub.set(bid(3), { service: 'oor-uilchilgee' });
  e.fub.rows.delete(bid(4));
  await e.pass(REREAD_MS + 5 * MIN);
  assert.deepEqual((await e.unlinked.list()).map((x) => [x.id, x.startMs, x.doctor]), [[bid(5), T0 + 5 * DAY, DOC1.name], [bid(1), T0 + 9 * DAY, DOC2.name]]);
  // Үйлчлүүлэгч хуудсаа дахин нээгээд өөрөө бүртгүүлсэн
  const r = await e.post({ action: 'start', id: bid(1), rev: e.rev, agree: true, ...GUEST });
  assert.equal(r.json.ok, true, JSON.stringify(r.json));
  await e.pass(5 * MIN);
  assert.deepEqual(await ids(e), [bid(5)]);
  // UB Beauty уншигдахгүй: жагсаалтаас алга болохгүй
  e.fub.state.fail = { status: 500, body: 'x' };
  await e.pass(HOUR);
  assert.deepEqual(await ids(e), [bid(5)]);
  e.fub.state.fail = null;
  await e.pass(5 * DAY + HOUR, 30 * MIN);
  assert.deepEqual(await ids(e), [bid(5)], 'цаг нь өнгөрсөн ч мөнгөө төлсөн хүн мартагдахгүй');
  e.clock.t = T0 + 5 * DAY + 20 * MIN + KEEP_MS + MIN;
  await e.sweep();
  assert.deepEqual(await ids(e), []);
});

test('бүртгэлгүй: UB Beauty түр уншигдаагүй нь алдагдахгүй, байнга алдаа өгдөг нэг нь бусдын ээлжийг эзлэхгүй; олон хуулбарыг хэсэгчилж, нэгийг ч алгасахгүй', async () => {
  const e = await open();
  const bad = Array.from({ length: READS }, (_, i) => bid(500 + i));
  const good = [bid(2), bid(3)];
  for (const [i, id] of [...bad, ...good].entries()) e.stray(id, { startMs: T0 + 2 * DAY + i * HOUR }, { at: T0 - MIN + i });
  e.hooks.beforeUb = async (url) => { if (bad.some((id) => url.endsWith(id))) throw new TypeError('fetch failed'); };
  await e.pass(WAIT_MS);
  assert.deepEqual([await ids(e), readsOf(e, good[0]), doc(e).todo.length], [[], 0, READS + 2], `нэг ажиллагаанд UB Beauty-ээс ≤ ${READS} уншина`);
  await e.pass(5 * MIN);
  assert.deepEqual([await ids(e), new Set(doc(e).todo)], [good, new Set(bad)]);
  e.hooks.beforeUb = null;
  await e.pass(5 * MIN);
  assert.deepEqual(await ids(e), [...bad, ...good]);

  // 100-аас олон хуулбар нэг дор (модулийг анх нээхэд хуучин бүх захиалгыг тулгана): хэсэг хэсгээр, бүгдийг
  const f = await consultEnv({ photos: true, settings: { mode: 'on' } });
  const total = COPIES + 30;
  for (let i = 0; i < total; i += 1) f.stray(bid(1_000 + i), { startMs: T0 + 3 * DAY }, { service: i % 40 ? 'Арьсны үзлэг' : 'Онлайн үзлэг', at: T0 - DAY + i * MIN });
  f.stray(bid(1), { startMs: T0 + 3 * DAY }, { at: T0 - LOOK_BACK_MS - HOUR });                 // хэтэрхий хуучин
  f.stray(bid(2), { startMs: T0 + 3 * DAY }, { at: T0 - LOOK_BACK_MS + HOUR });
  await f.sweep();
  assert.ok(doc(f).seen < T0 - WAIT_MS, 'үлдсэнийг дараагийн ажиллагаа үргэлжлүүлнэ');
  await f.pass(5 * MIN);
  assert.deepEqual(await ids(f), [bid(2), ...[0, 40, 80, 120].map((i) => bid(1_000 + i))]);
});

test('бүртгэлгүй: өөрчлөлтгүй бол санд бичихгүй; шалгагч уншиж БАЙХ агшинд ажилтны хассан нь буцаж гарч ирэхгүй; хоёр ажилтан зэрэг хассан нь хоёулаа тусна', async () => {
  const e = await open();
  for (const n of [1, 2, 3, 4]) e.stray(bid(n), { startMs: T0 + n * DAY });
  await e.pass(WAIT_MS);
  const writes = () => e.ffs.calls.filter((c) => c.url.endsWith(':commit') && JSON.stringify(c.body).includes(UNLINKED_DOC)).length;
  const n = writes();
  await e.pass(REREAD_MS - 5 * MIN);
  assert.equal(writes(), n);
  e.hooks.beforeUb = async () => { e.hooks.beforeUb = null; await e.unlinked.drop([bid(1)]); };
  await e.pass(5 * MIN);
  assert.deepEqual([await ids(e), writes(), e.logs], [[bid(2), bid(3), bid(4)], n + 2, []], 'шалгагчийн бичилт хүчингүй болж, дараагийн ажиллагаанд үлдэнэ — алдаа биш');
  await Promise.all([e.unlinked.drop([bid(2)]), e.unlinked.drop([bid(3)])]);
  assert.deepEqual(await ids(e), [bid(4)]);
  await e.pass(HOUR);
  assert.deepEqual(await ids(e), [bid(4)]);
});

test('бүртгэлгүй: «Туршилт» горимд ажиллахгүй (ердийн зочид хуучин журмаар захиалдаг); нээхэд өмнөх, цаг нь болоогүй захиалгууд гарч ирнэ; юу ч байхгүй үед санд бичихгүй', async () => {
  const e = await consultEnv({ photos: true });
  e.stray(bid(1), { startMs: T0 + 4 * DAY });
  await e.pass(HOUR);
  assert.equal(doc(e), null);
  e.setSettings({ mode: 'on' });
  await e.pass(10 * MIN);
  assert.deepEqual(await ids(e), [bid(1)]);
  await e.unlinked.drop([bid(1)]);
  const idle = await open();
  await idle.pass(HOUR);
  const writes = () => idle.ffs.calls.filter((c) => c.url.endsWith(':commit') && JSON.stringify(c.body).includes(UNLINKED_DOC)).length;
  assert.deepEqual([doc(idle), writes()], [null, 0]);
});

test('бүртгэлгүйг бүртгэх: утсаар асуусан и-мэйлээр урилга, асуумж ердийнхөөрөө явна; нэр UB Beauty-ээс; хоёр ажилтан зэрэг дарсан ч нэг урилга; буруу үед юу ч үүсэхгүй', async () => {
  const e = await open();
  for (const [n, hours] of [[1, 48], [2, 50], [3, 1], [4, 52], [5, 54]]) e.stray(bid(n), { startMs: T0 + hours * HOUR });
  await e.pass(30 * MIN);
  const adopt = async (n, email = 'shine@example.org') => { const r = await act(e, { action: 'unlinked-adopt', id: bid(n), email }); return [r.status, r.body.error ?? r.body.visit.invite]; };
  assert.deepEqual(await adopt(1, 'буруу'), [400, 'bad_email']);
  assert.deepEqual(await adopt(9), [404, 'not_found'], 'жагсаалтад байхгүй захиалгыг бүртгэхгүй');
  const [one, two] = await Promise.all([adopt(1), adopt(1, 'oor@example.org')]);
  assert.deepEqual([one[0], two[0]], [200, 200]);
  assert.deepEqual(e.g.invitations.map((x) => x.kind), ['invite']);
  const c = e.doc(bid(1));
  assert.deepEqual([c.state, c.lastName, c.firstName, c.consent.at, c.consent.refund, c.test], ['booked', '', 'Б.Болд', 0, NOTICE_REFUND, false], 'мэдэгдлийг чагтлаагүй: хоосон огноо');
  assert.equal(e.g.mails.filter((m) => m.to === c.email).length, 1);
  assert.ok(e.g.mailParts(e.g.mails[0].mime)['text/plain'].includes('/online-uzleg/asuumj'), 'асуумжийн холбоостой');
  assert.ok(!(await ids(e)).includes(bid(1)));
  // Энэ хооронд цуцлагдсан, цаг нь болж өнгөрсөн, UB Beauty уншигдахгүй
  e.fub.set(bid(2), { status: 'cancelled' });
  assert.deepEqual(await adopt(2), [409, 'closed']);
  e.fub.set(bid(5), { service: 'oor-uilchilgee' });
  assert.deepEqual([await adopt(5), e.doc(bid(5))], [[404, 'not_found'], null], 'ресепшн өөр үйлчилгээ болгосон');
  await e.pass(HOUR);
  e.fub.state.fail = { status: 500, body: 'x' };
  assert.deepEqual(await adopt(4), [409, 'busy']);
  e.fub.state.fail = null;
  assert.deepEqual(await adopt(3), [409, 'closed']);
  assert.deepEqual([e.doc(bid(2)), e.doc(bid(3)), e.doc(bid(4)), e.g.invitations.length], [null, null, null, 1]);
});

// ── «Шийдэх»: тоо, жагсаалт, «Шийдсэн» ───────────────────────────────────────

test('«Шийдсэн» дарах агшинд шалгагч ижил үзлэгт бичсэн: тэмдэглэгээ алдагдахгүй; байнга давхцвал «дахин оролдоно уу», хуурамч «болсон» гэхгүй', async () => {
  let clash = 0;
  const e = await open({ wrap: { fs: (f) => async (url, init) => {
    const mask = clash && String(url).endsWith(':commit') ? JSON.parse(init.body).writes[0].updateMask?.fieldPaths ?? [] : [];
    if (mask.includes('ack') && !mask.includes('state')) { clash -= 1; await e.store.putResult(bid(1), { fails: 0 }); }
    return f(url, init);
  } } });
  await e.register(bid(1), {}, { startMs: T0 + 5 * DAY });
  e.fub.pay(bid(1));
  await e.pass(5 * MIN);
  e.fub.set(bid(1), { status: 'cancelled' });
  await e.pass(20 * MIN);
  clash = 99;
  assert.deepEqual(await act(e, { action: 'visit-ack', id: bid(1) }), { status: 409, body: { ok: false, error: 'busy' } });
  assert.deepEqual([e.doc(bid(1)).ack, e.doc(bid(1)).alert], [[], 1]);
  clash = 1;
  assert.deepEqual((await act(e, { action: 'visit-ack', id: bid(1) })).body.visit.acked, ['paid_cancelled']);
  assert.deepEqual([clash, e.doc(bid(1)).ack, e.doc(bid(1)).alert], [0, ['paid_cancelled'], 0]);
});

test('«Шийдсэн»: одоо гарсан зүйл тооноос хасагдана, тэмдэг нь үлдэнэ; өөр зүйл гарвал, эсвэл арилаад дахин гарвал шинээр тоологдоно', async () => {
  const e = await open();
  const count = async () => (await act(e, { action: 'alerts' })).body.count;
  await e.register(bid(1), {}, { startMs: T0 + 5 * DAY });
  e.fub.pay(bid(1));
  await e.pass(5 * MIN);
  assert.deepEqual([await count(), e.doc(bid(1)).alert], [0, 0]);
  e.fub.rows.delete(bid(1));
  await e.pass(20 * MIN);
  assert.deepEqual([await count(), e.doc(bid(1)).alert, (await alertList(e)).visits.map((v) => [v.id, v.flags, v.acked])], [1, 1, [[bid(1), ['missing'], []]]]);
  const r = await act(e, { action: 'visit-ack', id: bid(1) });
  assert.deepEqual([r.body.visit.flags, r.body.visit.acked, r.body.visit.alerts], [['missing'], ['missing'], []]);
  assert.deepEqual([await count(), e.doc(bid(1)).alert, (await alertList(e)).visits], [0, 0, []]);
  await e.pass(HOUR);
  assert.equal(await count(), 0, 'дараагийн шалгалт буцааж тоолохгүй');
  // UB Beauty дахин олсон, харин цуцлагдсан: ӨӨР зүйл
  e.fub.book(bid(1), { startMs: T0 + 5 * DAY, status: 'cancelled', pay: 'paid' });
  await e.pass(35 * MIN);
  assert.deepEqual([await count(), e.doc(bid(1)).ack], [1, []]);
  await act(e, { action: 'visit-ack', id: bid(1) });
  e.fub.rows.delete(bid(1));
  await e.pass(35 * MIN);
  assert.deepEqual([await count(), e.doc(bid(1)).ack], [1, ['paid_cancelled']], 'арилаад дахин «олдсонгүй» болсон');
  assert.equal((await act(e, { action: 'visit-ack', id: bid(9) })).status, 404);
});

test('«Шийдэх» жагсаалт: ирэх нь ойрынхоосоо, дараа нь өнгөрсөн; бүртгэлгүйн нэр, утас UB Beauty-ээс тэр дор нь; цуцлагдсан нь шууд хасагдана; сайт зогссон нь нэг зүйл', async () => {
  const e = await open();
  for (const [n, days] of [[1, 6], [2, 2], [3, 1], [4, 4]]) { await e.register(bid(n), { email: `z${n}@example.com` }, { startMs: T0 + days * DAY }); e.fub.pay(bid(n)); }
  e.stray(bid(5), { startMs: T0 + 3 * DAY, phone: '77001122' });
  e.stray(bid(6), { startMs: T0 + 3 * DAY + HOUR });
  await e.pass(30 * MIN);
  for (const n of [1, 2, 3]) e.fub.set(bid(n), { status: 'cancelled' });
  await e.pass(DAY + HOUR, 15 * MIN);
  const j = await alertList(e);
  assert.deepEqual([j.when, j.visits.map((v) => v.id), j.count, j.stopped, j.more, j.next], ['alert', [bid(2), bid(1), bid(3)], 5, [], false, 0]);
  assert.deepEqual(j.unlinked[0], { id: bid(5), startMs: T0 + 3 * DAY, endMs: T0 + 3 * DAY + 20 * MIN, doctor: DOC1.name, name: 'Б.Болд', phone: '77001122', over: false });
  // «alerts» (цэсний тоо) нь ижил тоо, хувийн мэдээлэлгүй
  assert.deepEqual((await act(e, { action: 'alerts' })).body, { ok: true, count: 5, stopped: [] });
  for (const when of ['ahead', 'past']) { const v = (await act(e, { action: 'visits', when })).body; assert.deepEqual([v.count, v.stopped, v.unlinked], [5, [], undefined], when); }
  e.fub.set(bid(6), { status: 'cancelled' });
  const k = await alertList(e);
  assert.deepEqual([k.unlinked.map((x) => x.id), k.count, await ids(e)], [[bid(5)], 4, [bid(5)]]);
  // UB Beauty уншигдахгүй: мөр нь үлдэнэ, нэр, утас хоосон
  e.fub.state.fail = { status: 500, body: 'x' };
  assert.deepEqual((await alertList(e)).unlinked.map((x) => [x.id, x.name, x.phone]), [[bid(5), '', '']]);
  e.fub.state.fail = null;
  assert.deepEqual((await act(e, { action: 'unlinked-done', id: bid(5) })).body.count, 3);
  // Зургийн сан тасарсан: сайт захиалга авахаа зогсоосон
  e.photos.state.on = false;
  assert.deepEqual((await act(e, { action: 'alerts' })).body, { ok: true, count: 4, stopped: ['forms'] });
  e.setSettings({ mode: 'off' });
  e.clock.t += 16_000;
  assert.deepEqual((await act(e, { action: 'alerts' })).body, { ok: true, count: 3, stopped: [] }, 'зориуд хаасан бол «зогссон» гэж тоолохгүй');
});

test('өнгөрсөн жагсаалт: 50-аар, `next`-ээс үргэлжилнэ, нэг ч үзлэг алга болохгүй, төгсгөлд нь зогсоно', async () => {
  const e = await consultEnv();
  const at = (i) => T0 - Math.floor(i / 3) * HOUR;                                          // гурав гурваараа яг нэг цагт дууссан
  for (let i = 0; i < 125; i += 1) {
    const { id, ...data } = readConsult(bid(2_000 + i), { state: 'booked', firstName: 'Зохиомол', email: 'z@example.com', startMs: at(i) - 20 * MIN, endMs: at(i), createdAt: T0 - 90 * DAY });
    await e.store.create(id, data);
  }
  const seen = new Set();
  let before;
  for (let i = 0; ; i += 1) {
    assert.ok(i < 5);
    const j = (await act(e, { action: 'visits', when: 'past', ...(before ? { before } : {}) })).body;
    for (const v of j.visits) seen.add(v.id);
    if (!j.next) break;
    before = j.next;
  }
  assert.equal(seen.size, 125);
  for (const junk of [-5, 'x', 1.5, null, 0]) assert.equal((await act(e, { action: 'visits', when: 'past', before: junk })).body.visits.length, 50, String(junk));
  assert.equal((await act(e, { action: 'visits', when: 'ahead', before: 5 })).body.next, 0);
  // Бүхэл хуудас нэг агшинд дууссан: ижил хуудас руу дахин дуудуулахгүй
  e.store.past = async () => Array.from({ length: 50 }, (_, i) => ({ c: readConsult(bid(i + 1), { state: 'booked', endMs: 5 }) }));
  assert.deepEqual([(await act(e, { action: 'visits', when: 'past' })).body.next, (await act(e, { action: 'visits', when: 'past', before: 5 })).body.next], [5, 0]);
});

// ── Ажилтанд очих захидал ────────────────────────────────────────────────────

test('мэдэгдэл: шийдэх зүйл гармагц 5 минутын дотор НЭГ захидал — цаг, эмч, юу хийх; нэр, утас, хаяг, хариулт алга; давтагдахгүй; шинэ зүйлд шинэ захидал', async () => {
  const e = await open({ settings: { alertEmail: STAFF } });
  await e.register(bid(1), {}, { startMs: T0 + 5 * DAY });
  await e.register(bid(2), { email: 'hoyor@example.com' }, { startMs: T0 + 2 * DAY, doctor: DOC2 });
  e.stray(bid(3), { startMs: T0 + 3 * DAY });
  for (const n of [1, 2]) e.fub.pay(bid(n));
  await e.pass(15 * MIN);
  assert.equal(staff(e).length, 0);
  e.fub.set(bid(1), { status: 'cancelled' });
  e.fub.rows.delete(bid(2));
  await e.pass(15 * MIN);
  assert.equal(staff(e).length, 1, 'гурван зүйл, нэг захидал');
  const m = staff(e)[0];
  assert.equal(m.subject, 'Шийдэх зүйл: онлайн үзлэг, 1-р сарын 12, 10:00 ба бусад 2');
  assert.equal(m.from.endsWith(`<${SENDER}>`), true);
  for (const [head, code] of [['1-р сарын 12, 10:00 · Эмч Зохиомол эмч Хоёр', 'missing'], ['1-р сарын 13, 10:00 · Эмч Зохиомол эмч Нэг', 'unlinked'], ['1-р сарын 15, 10:00 · Эмч Зохиомол эмч Нэг', 'paid_cancelled']]) {
    assert.ok(m['text/plain'].includes(`${head}\n${STAFF_TEXT[code]}`), code);
    assert.ok(plain(m['text/html']).includes(STAFF_TEXT[code]), code);
  }
  for (const s of ['Бат', 'Болд', 'example.com', GUEST.phone, bid(1), bid(3)]) assert.ok(!m['text/plain'].includes(s) && !m['text/html'].includes(s), s);
  await e.pass(3 * HOUR);
  assert.equal(staff(e).length, 1, 'ижил зүйлээр дахин бичихгүй');
  e.fub.book(bid(2), { startMs: T0 + 2 * DAY, doctor: DOC2, status: 'cancelled', pay: 'paid' });
  await e.pass(35 * MIN);
  assert.equal(staff(e).length, 2);
  assert.ok(staff(e)[1]['text/plain'].includes(STAFF_TEXT.paid_cancelled) && !staff(e)[1]['text/plain'].includes(STAFF_TEXT.missing));
});

test('мэдэгдэл: ажилтан аль хэдийн «Шийдсэн» зүйлийг бичихгүй; хаяг бичээгүй бол юу ч явахгүй; хаягийг дараа нэмэхэд өмнөх зүйлс очно', async () => {
  const e = await open();
  for (const n of [1, 2]) { await e.register(bid(n), { email: `z${n}@example.com` }, { startMs: T0 + 5 * DAY }); e.fub.pay(bid(n)); }
  await e.pass(5 * MIN);
  for (const n of [1, 2]) e.fub.set(bid(n), { status: 'cancelled' });
  await e.pass(20 * MIN);
  assert.deepEqual([e.doc(bid(1)).news, staff(e).length], [1, 0]);
  await act(e, { action: 'visit-ack', id: bid(1) });
  e.setSettings({ mode: 'on', alertEmail: STAFF });
  await e.pass(10 * MIN);
  assert.deepEqual(news(e).map((m) => m.subject), ['Шийдэх зүйл: онлайн үзлэг, 1-р сарын 15, 10:00']);
  // Хаягаа нэмсэн өдөр нь тоймыг мөн нэг удаа авна (хаяг ажиллаж байгаа нь харагдана)
  assert.deepEqual(staff(e).filter((m) => !news(e).some((x) => x.subject === m.subject)).map((m) => m.subject), ['1-р сарын 10: онлайн үзлэг 0, шийдээгүй 1']);
});

test('мэдэгдэл: Google татгалзвал (яваагүй нь тодорхой) дараагийн ажиллагаанд дахин; хариу ирээгүй бол давтахгүй; холболт тасарсан бол юу ч «мэдэгдсэн» болохгүй, сэргэмэгц очно', async () => {
  const fail = (e, how) => e.g.failNext.push({ match: (u, init) => u.includes('gmail') && Buffer.from(JSON.parse(init.body).raw, 'base64url').toString('utf8').includes(`To: <${STAFF}>`), ...how });
  const make = async () => {
    const e = await open({ settings: { alertEmail: STAFF } });
    await e.register(bid(1), {}, { startMs: T0 + 5 * DAY });
    e.fub.pay(bid(1));
    e.stray(bid(2), { startMs: T0 + 6 * DAY });
    await e.pass(10 * MIN);
    return e;
  };
  const a = await make();
  a.fub.set(bid(1), { status: 'cancelled' });
  fail(a, { status: 429, body: {} });
  await a.pass(10 * MIN);
  assert.deepEqual([staff(a).length, a.doc(bid(1)).told, a.doc(bid(1)).news, (await a.unlinked.list())[0].told], [0, [], 1, false]);
  await a.pass(5 * MIN);
  assert.deepEqual([staff(a).length, a.doc(bid(1)).told, (await a.unlinked.list())[0].told], [1, ['paid_cancelled'], true]);
  assert.ok(staff(a)[0]['text/plain'].includes(STAFF_TEXT.unlinked));

  const b = await make();
  b.fub.set(bid(1), { status: 'cancelled' });
  fail(b, { throw: Object.assign(new Error('t'), { name: 'TimeoutError' }) });
  await b.pass(2 * HOUR);
  assert.deepEqual([staff(b).length, b.doc(bid(1)).told], [0, ['paid_cancelled']], 'очсон байж болно: давхардуулахгүй, админы тоо хэвээр');
  assert.equal((await act(b, { action: 'alerts' })).body.count, 2);

  const c = await make();
  c.fub.set(bid(1), { status: 'cancelled' });
  c.g.revokeAll(SENDER);
  await c.pass(HOUR + 10 * MIN);
  const marks = () => c.ffs.calls.filter((x) => x.url.endsWith(':commit') && x.body.writes.some((y) => String(y.updateMask?.fieldPaths) === 'told,news')).length;
  const n = marks();
  await c.pass(2 * HOUR);
  assert.deepEqual([staff(c).length, c.doc(bid(1)).told, marks()], [0, [], n], 'тэмдэглээд буцаах бичилт ч хийхгүй');
  await c.connect();
  await c.pass(15 * MIN);
  assert.equal(staff(c).length, 1);
  for (const x of [a, b, c]) for (const line of x.logs) assert.ok(!/@|9911|Болд/.test(line), line);
});

test('өглөөний захидал: 09:00-оос нэг удаа — өнөөдрийн үзлэгүүд, асуумж ирсэн эсэх, шийдээгүй тоо; юу ч байхгүй өдөр явахгүй; татгалзвал дараагийн ажиллагаанд', async () => {
  const e = await open({ settings: { alertEmail: STAFF } });                               // УБ 10:00, Ням
  await e.pass(30 * MIN);
  assert.equal(staff(e).length, 0, 'үзлэг, шийдэх зүйлгүй');
  const day = Date.parse('2027-01-11T16:00:00Z');                                            // Мягмар гаригийн эхлэл (УБ)
  for (const [n, h, doctor] of [[1, 11, DOC1], [2, 15, DOC2], [3, 10.5, DOC1], [4, 35, DOC1]]) {
    await e.register(bid(n), { email: `z${n}@example.com` }, { startMs: day + h * HOUR, doctor });
    e.fub.pay(bid(n));
  }
  await e.pass(10 * MIN);
  await act(e, { action: 'form-sample' });
  await e.upload(bid(1), photoOf());
  await e.upload(bid(1), photoOf());
  assert.equal((await e.ask('submit', bid(1), { v: FORM_VERSION, answers: ANSWERS })).json.ok, true);
  e.fub.set(bid(3), { status: 'cancelled' });
  await e.pass(day + MORNING_H * HOUR - 2 * MIN - e.clock.t, 15 * MIN);
  assert.deepEqual(staff(e).map((m) => m.subject), ['Шийдэх зүйл: онлайн үзлэг, 1-р сарын 12, 10:30', '1-р сарын 11: онлайн үзлэг 0, шийдээгүй 1'], 'үзлэггүй өдөр ч шийдээгүй зүйл үлдсэн бол');
  const n = staff(e).length;
  await act(e, { action: 'form-sample' });                                                   // өнөөдөр 09:15-ын туршилтын асуумж: тоонд орохгүй
  const mail = { match: (u, init) => u.includes('gmail') && Buffer.from(JSON.parse(init.body).raw, 'base64url').toString('utf8').includes(`To: <${STAFF}>`), status: 429, body: {} };
  e.g.failNext.push(mail);
  await e.pass(5 * MIN);
  assert.equal(staff(e).length, n);
  await e.pass(5 * MIN);
  assert.equal(staff(e).length, n + 1);
  const m = staff(e).at(-1);
  assert.equal(m.subject, '1-р сарын 12: онлайн үзлэг 2, шийдээгүй 1');
  const text = m['text/plain'];
  assert.ok(text.includes('Өнөөдөр 2 онлайн үзлэгтэй. Шийдээгүй зүйлтэй 1 үзлэг байна.'), text);
  assert.ok(text.includes('11:00 · Эмч Зохиомол эмч Нэг\nАсуумж ирсэн.') && text.includes('15:00 · Эмч Зохиомол эмч Хоёр\nАсуумж хараахан ирээгүй.'), text);
  for (const s of ['Болд', 'example.com', 'тууралт', 'Туршилт']) assert.ok(!text.includes(s), s);
  await e.pass(12 * HOUR, 15 * MIN);
  assert.equal(staff(e).length, n + 1, 'өдөрт нэг');
  // Маргааш нь: үзлэг 1, мөн шийдээгүй нь хэвээр → дахин нэг
  await e.pass(DAY, 15 * MIN);
  assert.deepEqual([staff(e).length, staff(e).at(-1).subject], [n + 2, '1-р сарын 13: онлайн үзлэг 1, шийдээгүй 1']);
});

// ── Цэвэр: бичвэр, тоолол ───────────────────────────────────────────────────

test('захидлын бичвэр: шийдэх зүйл бүрт тайлбар (дутуу, илүүгүй); олон үзлэгийг 12-оор хязгаарлаж тоог нь хэлнэ; HTML = энгийн текст; HTML тарихгүй', () => {
  assert.deepEqual(Object.keys(STAFF_TEXT).sort(), [...URGENT, 'unlinked'].sort());
  for (const [code, s] of Object.entries(STAFF_TEXT)) assert.match(s, /^[А-ЯӨҮЁA-Z][^<>]+[.]$/u, code);
  const items = Array.from({ length: MAX_ROWS + 3 }, (_, i) => ({ startMs: T0 + i * DAY, doctor: '<b>А</b>', codes: ['refund', 'urgent'] }));
  const m = staffMail({ kind: 'news', nowMs: T0, items });
  assert.equal(m.subject, `Шийдэх зүйл: онлайн үзлэг, 1-р сарын 10, 10:00 ба бусад ${MAX_ROWS + 2}`);
  assert.ok(m.text.includes('Бусад 3 үзлэгийг админаас харна уу.') && plain(m.html).includes('Бусад 3 үзлэгийг админаас харна уу.'));
  assert.equal(m.text.split(STAFF_TEXT.refund).length - 1, MAX_ROWS);
  assert.ok(!m.html.includes('<b>А</b>') && m.html.includes('&lt;b&gt;'));
  assert.ok(m.text.includes(ADMIN_PAGE) && m.html.includes(`href="${ADMIN_PAGE}"`));
  assert.ok(!/<script|<img[^>]+src="http/i.test(m.html));
  const empty = staffMail({ kind: 'day', nowMs: T0, items: [], open: 2 });
  assert.equal(empty.subject, '1-р сарын 10: онлайн үзлэг 0, шийдээгүй 2');
  assert.ok(empty.text.includes('Өнөөдөр онлайн үзлэг алга. Шийдээгүй зүйлтэй 2 үзлэг байна.'));
  const quiet = staffMail({ kind: 'day', nowMs: T0, items: [{ startMs: T0, doctor: '', form: null }], open: 0 });
  assert.ok(quiet.text.includes('10:00\n\n') && !quiet.text.includes('Асуумж'), 'асуумж ажиллахгүй үед түүний тухай хэлэхгүй');
  assert.equal(quiet.subject, '1-р сарын 10: онлайн үзлэг 1');
  const odd = staffMail({ kind: 'day', nowMs: T0, items: [{ startMs: T0, doctor: 'Нэг\r\n\r\nХоёр', form: true }], open: 0 });
  assert.ok(odd.text.includes('10:00 · Эмч Нэг Хоёр\nАсуумж ирсэн.'), odd.text);
});

test('цэвэр: төлсөн атлаа нэг ч урилга очоогүй, цаг нь өнгөрсөн үзлэг мартагдахгүй; туршилтын асуумж тоологдохгүй; арилсан тэмдгийн «Шийдсэн» бүртгэл арилна; гэмтсэн баримт', () => {
  const S = readSettings({ doctors: [{ ...DOC1, email: DOC1_MAIL }] }, [DOC1_MAIL]);
  const c = readConsult(bid(1), { state: 'booked', email: GUEST.email, doctorId: DOC1.id, startMs: T0, endMs: T0 + 20 * MIN, bookedAt: T0 - HOUR, ub: { pay: 'paid' } });
  assert.deepEqual(alertsOf(c, S, T0 + HOUR), ['never_invited']);
  for (const over of [{ doneAt: T0 + MIN }, { ub: { ...c.ub, pay: '' } }, { inv: { ...c.inv, sig: 'x' } }, { sample: true }]) assert.deepEqual(alertsOf({ ...c, ...over }, S, T0 + HOUR), [], JSON.stringify(over));
  const form = { ...c.form, urgent: true };
  assert.deepEqual([alertsOf({ ...c, form }, S, T0 + HOUR), alertsOf({ ...c, form, sample: true }, S, T0 + HOUR)], [['never_invited', 'urgent'], []]);
  assert.deepEqual(alertFields({ ...c, ack: ['never_invited', 'missing'], told: ['refund', 'never_invited'] }, S, T0 + HOUR), { alert: 0, news: 0, ack: ['never_invited'], told: ['never_invited'] });
  assert.deepEqual(alertFields({ ...c, told: ['never_invited'] }, S, T0 + HOUR), { alert: 1, news: 0, ack: [], told: ['never_invited'] });
  const junk = readConsult(bid(1), { ack: 'x', told: [1, null, 'Буруу', 'ok_code'], alert: -1, news: 'x', fails: 1.5 });
  assert.deepEqual([junk.ack, junk.told, junk.alert, junk.news, junk.fails], [[], ['ok_code'], 0, 0, 0]);
  assert.deepEqual(readUnlinked({ seen: 'x', todo: ['x', bid(1), null], list: [{ id: bid(2), startMs: 5, doctor: 7, told: 'x', phone: '99112233' }, { id: 'x' }, null] }),
    { seen: 0, todo: [bid(1)], list: [{ id: bid(2), startMs: 5, endMs: 0, doctor: '', at: 0, told: false }] });
  for (const v of [null, undefined, 'x', []]) assert.deepEqual(readUnlinked(v), { seen: 0, todo: [], list: [] });
});
