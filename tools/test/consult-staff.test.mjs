// «Онлайн үзлэг» — ажилтны ШИЙДЭХ зүйлс (api/_lib/consult/unlinked.js, alerts.js, staff-mail.js, flow.js URGENT, runner.js adopt / acknowledge,
// visits-admin.js «alerts», «visits alert») ЖИНХЭНЭ кодоор, хуурамч сан, Google, UB Beauty-тэй: бүртгэлгүй орсон захиалга алдагдахгүй, төлсөн
// хүн урилгагүй үлдэхгүй; захидал зүйл бүрт нэг удаа, нэр, утасгүй; «Шийдсэн» нь тооноос хасна, шинэ зүйл гарвал дахин тоологдоно.
// Сүлжээгүй. Бүх нэр, утас, хаяг ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MORNING_H, PAUSE_MS } from '../../api/_lib/consult/alerts.js';
import { alertFields, alertsOf, claimLetter, letterSent, readConsult, URGENT, wantedInvite, wantedLetter } from '../../api/_lib/consult/flow.js';
import { readSettings } from '../../api/_lib/consult/settings.js';
import { ADMIN_PAGE, MAX_ROWS, STAFF_TEXT, staffMail } from '../../api/_lib/consult/staff-mail.js';
import { UNLINKED_DOC } from '../../api/_lib/consult/store.js';
import { NOTICE_REFUND } from '../../api/_lib/consult/texts.js';
import { COPIES, KEEP_MS, LATE_PAY_MS, LOOK_BACK_MS, READS, readUnlinked, REREAD_MS, ROOM, WAIT_MS } from '../../api/_lib/consult/unlinked.js';
import { encodeFields } from '../../api/_lib/firestore.js';
import { FORM_VERSION } from '../../assets/js/consult-form-schema.js';
import { ANSWERS, bid, consultEnv, DAY, DOC1, DOC1_MAIL, DOC2, DOC2_MAIL, GUEST, HOUR, MIN, photoOf, SENDER, T0 } from './_consult-env.mjs';

const STAFF = 'resepshn@example.org';
const act = async (e, body) => (await e.admin.handle(body, { email: 'hello@skinaid.mn' }, e.now()));
const alertList = async (e) => (await act(e, { action: 'visits', when: 'alert' })).body;
const doc = (e) => e.ffs.read(UNLINKED_DOC);
const ids = async (e) => (await e.unlinked.list()).map((x) => x.id);
/** UB Beauty-ээс хараахан батлаагүй */
const todo = (e) => doc(e).todo.map((x) => x.id);
/** Ажилтны хаягт очсон захидлууд; news = зөвхөн шийдэх зүйлийн тухай (өглөөнийх биш) */
const staff = (e) => e.g.mails.filter((m) => m.to === STAFF).map((m) => e.g.mailParts(m.mime));
const news = (e) => staff(e).filter((m) => m.subject.startsWith('Шийдэх зүйл'));
/** Ажилтны хаяг руу явах захидал уу (хуурамч Google-ийн `failNext`-д) */
const toStaff = (u, init) => u.includes('gmail') && Buffer.from(JSON.parse(init.body).raw, 'base64url').toString('utf8').includes(`To: <${STAFF}>`);
const TIMEOUT = { throw: Object.assign(new Error('t'), { name: 'TimeoutError' }) };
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

test('бүртгэлгүй: төлөгдсөн онлайн захиалга 20 минутын дараа жагсаалтад; бүртгэлтэй, өөр үйлчилгээ, төлөгдөөгүй, нээхээс өмнө дууссан нь орохгүй; баримтад нэр, утас алга', async () => {
  const e = await open();
  await e.register(bid(1), {}, { startMs: T0 + 2 * DAY });                                 // манайд бүртгэлтэй
  e.stray(bid(1), { startMs: T0 + 2 * DAY });
  e.stray(bid(2), { startMs: T0 + 2 * DAY });
  e.stray(bid(3), { startMs: T0 + 2 * DAY, service: 'oor-uilchilgee' }, { service: 'Онлайн зөвлөгөө' });   // нэр нь төстэй, өөр үйлчилгээ
  e.stray(bid(4), { startMs: T0 + 2 * DAY, status: 'cancelled', pay: 'expired' });
  e.stray(bid(5), { startMs: T0 + 3 * DAY, status: 'pending_payment', pay: 'pending' });
  e.stray(bid(6), { startMs: T0 + 2 * DAY }, { service: 'Арьсны үзлэг' });
  e.stray(bid(7), { startMs: T0 - 30 * MIN });                                               // модулийг нээхээс өмнө дууссан: эмнэлэг өөрөө шийдсэн
  e.stray(bid(8), { startMs: T0 + 2 * DAY }, { source: 'site' });                            // сайтын холбоо барих маягт
  await e.pass(WAIT_MS - 5 * MIN);
  assert.deepEqual([await ids(e), readsOf(e, bid(2))], [[], 0], 'төлбөр, бүртгэл нь замдаа байж болно');
  await e.pass(5 * MIN);
  assert.deepEqual(await ids(e), [bid(2)], 'бүртгэлтэй нь нэг ч удаа гарч ирэхгүй: ажилтанд худал мэдэгдэх байсан');
  await e.pass(5 * MIN);
  assert.deepEqual(await ids(e), [bid(2)]);
  assert.deepEqual(readUnlinked(doc(e)).list, [{ id: bid(2), startMs: T0 + 2 * DAY, endMs: T0 + 2 * DAY + 20 * MIN, doctor: DOC1.name, why: '', told: false, next: T0 + WAIT_MS + REREAD_MS }]);
  assert.deepEqual([readsOf(e, bid(6)), readsOf(e, bid(8)), todo(e)], [0, 0, [bid(4), bid(5)]], 'онлайн гэсэн нэргүйг UB Beauty-ээс асуухгүй; төлбөр хүлээж буй, хожуу төлж болох нь дараа дахин');
  assert.equal((await e.store.copies(0, T0, 1))[0].at, T0 + 1, 'сангийн цаг микросекундтэй: сүүлчийн хуулбар дараагийн удаа дахин орж ирэхгүй');
  for (const s of ['Болд', GUEST.phone, '@']) assert.ok(!JSON.stringify(doc(e)).includes(s), s);
  // Хувийн мэдээлэлтэй холбоо барих маягт ижил цуглуулгад байдаг: сангаас зөвхөн дөрвөн талбар уншина
  const query = e.ffs.calls.find((c) => c.url.endsWith(':runQuery') && c.body.structuredQuery.from[0].collectionId === 'bookings').body.structuredQuery;
  assert.deepEqual(query.select.fields.map((f) => f.fieldPath), ['source', 'ubId', 'service', 'createdAt']);
  // Хожуу төлсөн: дараагийн ажиллагаанд орно; төлөөгүй хугацаа дууссан бол алга болно
  e.fub.pay(bid(5));
  await e.pass(5 * MIN);
  assert.deepEqual([await ids(e), todo(e)], [[bid(2), bid(5)], [bid(4)]]);
  await e.pass(LATE_PAY_MS);
  assert.deepEqual([await ids(e), todo(e)], [[bid(2), bid(5)], []]);
});

test('бүртгэлгүй: шалгагч зогссон хооронд цаг нь өнгөрсөн, цаг нь чөлөөлөгдсөний ДАРАА төлсөн, төлсний дараа цуцлагдсан, төлсөн ч эмнэлэг баталгаажуулаагүй — бүгд жагсаалт, тоо, захидалд', async () => {
  const e = await open({ settings: { alertEmail: STAFF } });
  e.stray(bid(1), { startMs: T0 + 2 * HOUR });
  e.stray(bid(2), { startMs: T0 + 3 * DAY, status: 'cancelled', pay: 'refund_required' });
  e.stray(bid(3), { startMs: T0 + 4 * DAY, status: 'pending_confirmation', pay: 'paid' });
  e.stray(bid(4), { startMs: T0 + 5 * DAY, status: 'cancelled', pay: 'expired' });
  e.stray(bid(5), { startMs: T0 + 5 * DAY, status: 'pending_confirmation', pay: null });
  e.stray(bid(6), { startMs: T0 + 6 * DAY, status: 'cancelled', pay: 'paid' });
  e.stray(bid(7), { startMs: T0 + 6 * DAY, status: 'cancelled', pay: 'refunded' });
  e.clock.t += DAY;                                                                          // энэ хугацаанд шалгагч нэг ч удаа ажиллаагүй
  await e.sweep();
  assert.deepEqual((await e.unlinked.list()).map((x) => [x.id, x.why]), [[bid(1), ''], [bid(2), 'refund'], [bid(3), ''], [bid(6), 'paid_cancelled']]);
  const j = await alertList(e);
  assert.deepEqual([j.count, j.unlinked.map((x) => [x.id, x.over, x.why])], [4, [[bid(1), true, ''], [bid(2), false, 'refund'], [bid(3), false, ''], [bid(6), false, 'paid_cancelled']]]);
  assert.equal(news(e).length, 1);
  for (const code of ['never_invited', 'refund', 'unlinked', 'paid_cancelled']) assert.ok(news(e)[0]['text/plain'].includes(STAFF_TEXT[code]), code);
  const adopt = async (n) => (await act(e, { action: 'unlinked-adopt', id: bid(n), email: 'shine@example.org' })).body;
  for (const n of [2, 6]) assert.equal((await adopt(n)).error, 'closed', 'цаг нь чөлөөлөгдсөн: урилга явахгүй');
  // Баталгаажаагүй байхад бүртгэсэн: урилга нь UB Beauty-д баталгаажмагц
  assert.deepEqual([(await adopt(3)).visit.state, e.g.changes.length], ['awaiting', 0]);
  e.fub.set(bid(3), { status: 'confirmed' });
  await e.pass(35 * MIN);
  assert.deepEqual([e.doc(bid(3)).state, e.g.changes.length], ['booked', 1]);
  // Буцаалтыг UB Beauty-д шийдсэн
  for (const n of [2, 6]) e.fub.set(bid(n), { pay: 'refunded' });
  await e.pass(REREAD_MS);
  assert.deepEqual(await ids(e), [bid(1)]);
});

test('бүртгэлгүй: хугацаа дууссанаас хойш төлбөр орсон; жагсаалтад байсан нь цуцлагдаж, буцаалт болж хувирсан — тус бүр шинэ зүйл гэж мэдэгдэнэ', async () => {
  const e = await open({ settings: { alertEmail: STAFF } });
  e.stray(bid(1), { startMs: T0 + 2 * DAY, status: 'cancelled', pay: 'expired' });
  e.stray(bid(2), { startMs: T0 + 3 * DAY });
  await e.pass(HOUR);
  assert.deepEqual([await ids(e), news(e).length], [[bid(2)], 1]);
  e.fub.set(bid(1), { pay: 'refund_required' });
  e.fub.set(bid(2), { status: 'cancelled' });
  await e.pass(REREAD_MS + 5 * MIN);
  assert.deepEqual((await e.unlinked.list()).map((x) => [x.id, x.why, x.told]), [[bid(1), 'refund', true], [bid(2), 'paid_cancelled', true]]);
  e.fub.set(bid(2), { pay: 'refund_required' });
  await e.pass(REREAD_MS + 5 * MIN);
  assert.deepEqual((await e.unlinked.list()).map((x) => [x.id, x.why, x.told]), [[bid(1), 'refund', true], [bid(2), 'refund', true]]);
  const later = news(e).slice(1).map((m) => m['text/plain']);
  assert.deepEqual([STAFF_TEXT.refund, STAFF_TEXT.paid_cancelled].map((s) => later.join().split(s).length - 1), [2, 1]);
  assert.ok(!later.join().includes(STAFF_TEXT.unlinked));
  // Ажилтан жагсаалтыг нээх агшинд UB Beauty-д шийдэгдсэн: шууд хасагдана
  e.fub.set(bid(1), { pay: 'refunded' });
  assert.deepEqual([(await alertList(e)).unlinked.map((x) => x.id), await ids(e)], [[bid(2)], [bid(2)]]);
});

test('бүртгэлгүй: UB Beauty бүх захиалгыг «алга» гэсэн (түлхүүр түр буруу солигдсон) ч жагсаалт хоосрохгүй, ажилтан нээхэд ч; шинийг нь дахин асууна. Түлхүүр ажиллаж байгаа нь батлагдсан үед зохиомол хуулбар шууд хаягдана', async () => {
  const e = await open();
  e.stray(bid(1), { startMs: T0 + 5 * DAY });
  await e.pass(30 * MIN);
  e.stray(bid(2), { startMs: T0 + 6 * DAY });
  const rows = [...e.fub.rows];
  e.fub.rows.clear();
  e.fub.state.doctors = [];                                                                   // өөр эмнэлгийн түлхүүр: манай үйлчилгээний эмч ч алга
  await e.pass(3 * DAY, 30 * MIN);
  assert.deepEqual([(await alertList(e)).unlinked.map((x) => [x.id, x.name, x.phone]), await ids(e), todo(e)], [[[bid(1), '', '']], [bid(1)], [bid(2)]]);
  for (const [k, v] of rows) e.fub.rows.set(k, v);
  e.fub.state.doctors = [DOC1, DOC2];
  await e.pass(REREAD_MS + 5 * MIN);
  assert.deepEqual([await ids(e), todo(e)], [[bid(1), bid(2)], []]);
  // Хуулбарыг сайтын зочны хөтөч бичдэг: олон зохиомол нь жинхэнийг халхлахгүй, дахин дахин уншигдахгүй
  const fakes = Array.from({ length: 2 * READS }, (_, i) => bid(700 + i));
  for (const [i, id] of fakes.entries()) e.fub.rows.delete(e.stray(id, {}, { at: e.now() + i }));
  e.stray(bid(3), { startMs: T0 + 9 * DAY }, { at: e.now() + fakes.length });
  await e.pass(WAIT_MS + 15 * MIN);
  assert.deepEqual([await ids(e), todo(e)], [[bid(1), bid(2), bid(3)], []]);
  assert.deepEqual([...new Set(fakes.map((id) => readsOf(e, id)))], [1]);
});

test('бүртгэлгүй: эмнэлгийн баталгаа хүлээж буй олон захиалга ард нь байгаа төлсөн хүнийг хаахгүй; баримт дүүрсэн ч хуучин нь хаягдахгүй, шинийг дараа уншина', async () => {
  const e = await open();
  const waiting = Array.from({ length: READS + 4 }, (_, i) => e.stray(bid(500 + i), { startMs: T0 + 3 * DAY, status: 'pending_confirmation', pay: null }, { at: T0 - DAY + i }));
  e.stray(bid(1), { startMs: T0 + 2 * DAY });
  await e.pass(WAIT_MS + 5 * MIN);
  assert.deepEqual([await ids(e), new Set(todo(e))], [[bid(1)], new Set(waiting)]);
  await e.pass(3 * DAY + HOUR, 30 * MIN);
  assert.deepEqual([await ids(e), todo(e)], [[bid(1)], []], 'төлөөгүй, цаг нь өнгөрсөн: шийдэх зүйлгүй');

  const f = await open();
  const full = Array.from({ length: ROOM - 1 }, (_, i) => ({ id: bid(3_000 + i), startMs: T0 + 9 * DAY, endMs: T0 + 9 * DAY + 20 * MIN, doctor: 'А', why: '', told: true, next: T0 + 8 * DAY }));
  f.ffs.seed(UNLINKED_DOC, { v: 1, since: T0, seen: T0, todo: [], list: full }, encodeFields);
  for (const n of [1, 2, 3]) f.stray(bid(n), { startMs: T0 + n * DAY }, { at: T0 + n * 1_000 });
  await f.pass(WAIT_MS + 10 * MIN);
  assert.deepEqual([(await ids(f)).length, (await ids(f))[0]], [ROOM, bid(1)]);
  await f.unlinked.drop(full.slice(0, 5).map((x) => x.id));
  await f.pass(10 * MIN);
  assert.deepEqual([(await ids(f)).length, (await ids(f)).slice(0, 3)], [ROOM - 5 + 2, [bid(1), bid(2), bid(3)]]);
  const known = f.ffs.calls.filter((c) => c.url.endsWith(':batchGet')).map((c) => c.body.documents.length);
  assert.ok(Math.max(...known) <= 30 + READS, `ажиллагаа бүрд бүх жагсаалтыг уншвал сангийн үнэгүй хязгаар дуусна: ${Math.max(...known)}`);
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
  e.fub.set(bid(2), { status: 'cancelled', pay: 'refunded' });
  e.fub.set(bid(3), { service: 'oor-uilchilgee' });
  e.fub.rows.delete(bid(4));
  await e.pass(REREAD_MS + 5 * MIN);
  assert.deepEqual((await e.unlinked.list()).map((x) => [x.id, x.startMs, x.doctor]), [[bid(4), T0 + 4 * DAY, DOC1.name], [bid(5), T0 + 5 * DAY, DOC1.name], [bid(1), T0 + 9 * DAY, DOC2.name]],
    '«алга» гэсэн нь үлдэнэ: ажилтан өөрөө хасна');
  await e.unlinked.drop([bid(4)]);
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
  assert.deepEqual([await ids(e), readsOf(e, good[0]), todo(e).length], [[], 0, READS + 2], `нэг ажиллагаанд UB Beauty-ээс ≤ ${READS} уншина`);
  await e.pass(5 * MIN);
  assert.deepEqual([await ids(e), new Set(todo(e))], [good, new Set(bad)]);
  e.hooks.beforeUb = null;
  await e.pass(10 * MIN);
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
  // Захиалгыг нь УНШИЖ байх агшинд (жагсаалтаа аль хэдийн уншсан): ажиллагааны эхний UB Beauty хүсэлт нь түлхүүрийн шалгалт (checkUb)
  e.hooks.beforeUb = async (url) => { if (!url.includes('/bookings/')) return; e.hooks.beforeUb = null; await e.unlinked.drop([bid(1)]); };
  await e.pass(5 * MIN);
  assert.equal(e.hooks.beforeUb, null);
  assert.deepEqual([await ids(e), writes(), e.logs], [[bid(2), bid(3), bid(4)], n + 2, []], 'шалгагчийн бичилт хүчингүй болж, дараагийн ажиллагаанд үлдэнэ — алдаа биш');
  await Promise.all([e.unlinked.drop([bid(2)]), e.unlinked.drop([bid(3)])]);
  assert.deepEqual(await ids(e), [bid(4)]);
  await e.pass(HOUR);
  assert.deepEqual(await ids(e), [bid(4)]);
});

test('бүртгэлгүй: «Туршилт» горимд ажиллахгүй (ердийн зочид хуучин журмаар захиалдаг); нээхэд өмнөх, цаг нь болоогүй захиалгууд гарч ирнэ, дууссан нь үгүй; юу ч байхгүй үед санд бичихгүй', async () => {
  const e = await consultEnv({ photos: true });
  e.stray(bid(1), { startMs: T0 + 4 * DAY });
  e.stray(bid(2), { startMs: T0 + 10 * MIN });
  await e.pass(HOUR);
  assert.equal(doc(e), null);
  e.setSettings({ mode: 'on' });
  await e.pass(10 * MIN);
  assert.deepEqual(await ids(e), [bid(1)]);
  await e.unlinked.drop([bid(1)]);
  // Хааж, туршилт руу буцаагаад дахин нээсэн: завсарт хуучин журмаар болж өнгөрснийг эмнэлэг өөрөө шийдсэн
  e.setSettings({ mode: 'test' });
  await e.pass(10 * MIN);
  e.stray(bid(3), { startMs: e.now() + 20 * MIN });
  e.stray(bid(4), { startMs: e.now() + 5 * DAY });
  await e.pass(2 * HOUR);
  assert.deepEqual(await ids(e), []);
  e.setSettings({ mode: 'on' });
  await e.pass(10 * MIN);
  assert.deepEqual([await ids(e), todo(e)], [[bid(4)], []]);
  const idle = await open();
  await idle.pass(HOUR);
  const writes = () => idle.ffs.calls.filter((c) => c.url.endsWith(':commit') && JSON.stringify(c.body).includes(UNLINKED_DOC)).length;
  assert.deepEqual([doc(idle).since, writes()], [T0, 1], 'ажиглаж эхэлсэн цагийг л нэг удаа');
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
  assert.deepEqual(e.g.changes.map((x) => x.kind), ['invite']);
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
  assert.deepEqual([e.doc(bid(2)), e.doc(bid(3)), e.doc(bid(4)), e.g.changes.length], [null, null, null, 1]);
});

test('бүртгэлгүйг бүртгэх: ресепшний нэрэнд бичсэн утас, тайлбар урилга, захидалд орохгүй; нэр нь ойлгомжгүй бол нэргүй — хоосон мөр үлдэхгүй', async () => {
  for (const [name, last, first] of [
    ['Бат Болд', 'Бат', 'Болд'], ['Болд 99112233', '', 'Болд'], ['Болд (ээж нь 88112233)', '', 'Болд'], ['Бат Болд, дахин залгах', 'Бат Болд дахин', 'залгах'], ['Ө. Энх-Амгалан', '', 'Энх-Амгалан'],
    ['', '', ''], ['😀', '', ''], ['99112233', '', ''], ['<b>', '', ''],
  ]) {
    const e = await open();
    e.stray(bid(1), { startMs: T0 + 3 * DAY, name });
    await e.pass(25 * MIN);
    assert.equal((await act(e, { action: 'unlinked-adopt', id: bid(1), email: 'shine@example.org' })).body.visit?.invite, 'sent', name);
    const c = e.doc(bid(1));
    assert.deepEqual([c.lastName, c.firstName], [last, first], name);
    const text = `${e.live()[0].description}\n${e.g.mails.map((m) => Object.values(e.g.mailParts(m.mime)).join('\n')).join('\n')}`;
    assert.ok(!/99112233|88112233|ээж нь|<b>\n|undefined|null/.test(text), name);
    assert.equal(e.live()[0].description.includes('Үйлчлүүлэгч: '), Boolean(first), `${name}\n${e.live()[0].description}`);
    assert.ok(!/Сайн байна уу,\s*[?!.]/.test(text), 'нэргүй мэндчилгээ эвгүй таслалгүй');
  }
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
  const ack = { action: 'visit-ack', id: bid(1), codes: ['paid_cancelled'] };
  assert.deepEqual(await act(e, ack), { status: 409, body: { ok: false, error: 'busy' } });
  assert.deepEqual([e.doc(bid(1)).ack, e.doc(bid(1)).alert], [[], 1]);
  clash = 1;
  assert.deepEqual((await act(e, ack)).body.visit.acked, ['paid_cancelled']);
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
  const r = await act(e, { action: 'visit-ack', id: bid(1), codes: ['missing'] });
  assert.deepEqual([r.body.visit.flags, r.body.visit.acked], [['missing'], ['missing']]);
  assert.deepEqual([await count(), e.doc(bid(1)).alert, (await alertList(e)).visits], [0, 0, []]);
  await e.pass(HOUR);
  assert.equal(await count(), 0, 'дараагийн шалгалт буцааж тоолохгүй');
  // UB Beauty дахин олсон, харин цуцлагдсан: ӨӨР зүйл
  e.fub.book(bid(1), { startMs: T0 + 5 * DAY, status: 'cancelled', pay: 'paid' });
  await e.pass(35 * MIN);
  assert.deepEqual([await count(), e.doc(bid(1)).ack], [1, []]);
  await act(e, { action: 'visit-ack', id: bid(1), codes: ['paid_cancelled'] });
  e.fub.rows.delete(bid(1));
  await e.pass(35 * MIN);
  assert.deepEqual([await count(), e.doc(bid(1)).ack], [1, ['paid_cancelled']], 'арилаад дахин «олдсонгүй» болсон');
  assert.equal((await act(e, { action: 'visit-ack', id: bid(9), codes: ['missing'] })).status, 404);
});

test('«Шийдсэн» нь ажилтны ХАРСАН зүйлд л: хуудсыг нь уншсанаас хойш нэмэгдсэн төлсөн-цуцлагдсан, яаралтай шинж нь тоо, захидалд хэвээр', async () => {
  const e = await open({ settings: { alertEmail: STAFF } });
  const count = async () => (await act(e, { action: 'alerts' })).body.count;
  await e.register(bid(1), {}, { startMs: T0 + 5 * DAY });
  e.fub.pay(bid(1));
  await e.pass(5 * MIN);
  e.fub.rows.delete(bid(1));
  await e.pass(20 * MIN);
  assert.deepEqual((await act(e, { action: 'visit', id: bid(1) })).body.visit.flags, ['missing']);
  // Ажилтан дэлгэцээ харж байх хооронд үйлчлүүлэгч асуумждаа яаралтай шинж тэмдэглэсэн
  const { c, updateTime } = await e.store.get(bid(1));
  await e.store.put(bid(1), { form: { ...c.form, state: 'sent', at: e.now(), urgent: true } }, updateTime);
  const seen = await act(e, { action: 'visit-ack', id: bid(1), codes: ['missing'] });
  assert.deepEqual([seen.body.visit.flags, seen.body.visit.acked, await count(), e.doc(bid(1)).alert], [['missing', 'urgent'], ['missing'], 1, 1]);
  await e.pass(35 * MIN);
  assert.ok(staff(e).some((m) => m['text/plain'].includes(STAFF_TEXT.urgent)), 'хараагүй зүйл нь захидлаар ч очно');
  // Харж байсан зүйл нь энэ хооронд арилсан: оронд нь гарсныг тэмдэглэхгүй
  e.fub.book(bid(1), { startMs: T0 + 5 * DAY, status: 'cancelled', pay: 'paid' });
  await e.pass(35 * MIN);
  assert.deepEqual((await act(e, { action: 'visit-ack', id: bid(1), codes: ['missing'] })).body.visit.acked, []);
  assert.equal(await count(), 1);
  // Юуг шийдсэнийг хэлээгүй, танихгүй код: юу ч тэмдэглэхгүй
  for (const codes of [undefined, null, [], 'missing', ['paid_cancelled', 'unpaid'], ['toString'], [7]]) {
    assert.deepEqual(await act(e, { action: 'visit-ack', id: bid(1), codes }), { status: 400, body: { ok: false, error: 'bad_request' } }, JSON.stringify(codes));
  }
  assert.deepEqual(e.doc(bid(1)).ack, []);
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
  assert.deepEqual(j.unlinked[0], { id: bid(5), startMs: T0 + 3 * DAY, endMs: T0 + 3 * DAY + 20 * MIN, doctor: DOC1.name, name: 'Б.Болд', phone: '77001122', over: false, why: '' });
  // «alerts» (цэсний тоо) нь ижил тоо, хувийн мэдээлэлгүй
  assert.deepEqual((await act(e, { action: 'alerts' })).body, { ok: true, count: 5, stopped: [] });
  for (const when of ['ahead', 'past']) { const v = (await act(e, { action: 'visits', when })).body; assert.deepEqual([v.count, v.stopped, v.unlinked], [5, [], undefined], when); }
  // Бүртгэлгүйг UB Beauty-д дөнгөж цуцалсан: мөнгө нь эмнэлэгт байгаа бол шалтгаан нь солигдоно, буцаасан бол шууд хасагдана
  e.fub.set(bid(6), { status: 'cancelled' });
  const u = await alertList(e);
  assert.deepEqual([u.unlinked.map((x) => [x.id, x.why]), u.count], [[[bid(5), ''], [bid(6), 'paid_cancelled']], 5]);
  e.fub.set(bid(6), { pay: 'refunded' });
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
  e.clock.t += 31_000;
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
  await act(e, { action: 'visit-ack', id: bid(1), codes: ['paid_cancelled'] });
  e.setSettings({ mode: 'on', alertEmail: STAFF });
  await e.pass(10 * MIN);
  assert.deepEqual(news(e).map((m) => m.subject), ['Шийдэх зүйл: онлайн үзлэг, 1-р сарын 15, 10:00']);
  // Хаягаа нэмсэн өдөр нь тоймыг мөн нэг удаа авна (хаяг ажиллаж байгаа нь харагдана)
  assert.deepEqual(staff(e).filter((m) => !news(e).some((x) => x.subject === m.subject)).map((m) => m.subject), ['1-р сарын 10: онлайн үзлэг 0, шийдээгүй 1']);
});

test('мэдэгдэл: Google татгалзвал (яваагүй нь тодорхой) дараагийн ажиллагаанд, цаашид завсартай дахин; хариу ирээгүй бол НЭГ удаа давтана; холболт тасарсан бол юу ч «мэдэгдсэн» болохгүй, сэргэмэгц очно', async () => {
  const tries = new Map();
  const fail = (e, ...how) => e.g.failNext.push(...how.map((x) => ({ match: (u, init) => { const hit = toStaff(u, init); if (hit) tries.set(e, [...tries.get(e) ?? [], e.now()]); return hit; }, ...x })));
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
  assert.deepEqual(a.ffs.read('consult_settings/sweep').mail, { fails: 0, next: 0, unsure: 0 });

  // Удаан татгалзана (хаяг буруу, хязгаар дууссан г.м.): тэмдэглэж, буцаах бичилтээр сангийн өдрийн хязгаарыг дуусгахгүй; эцэст нь очно
  const d = await make();
  d.fub.set(bid(1), { status: 'cancelled' });
  fail(d, ...Array.from({ length: 5 }, () => ({ status: 400, body: {} })));
  await d.pass(3 * HOUR);
  assert.deepEqual(tries.get(d).slice(1).map((t, i) => t - tries.get(d)[i]), [5 * MIN, PAUSE_MS, PAUSE_MS, PAUSE_MS]);
  assert.deepEqual([staff(d).length, d.doc(bid(1)).told], [1, ['paid_cancelled']]);

  const b = await make();
  b.fub.set(bid(1), { status: 'cancelled' });
  fail(b, TIMEOUT);
  await b.pass(2 * HOUR);
  assert.deepEqual([staff(b).length, tries.get(b).length, b.doc(bid(1)).told], [1, 1, ['paid_cancelled']], 'төлсөн хүний тухай мэдээ нэг саатлаас болж алга болохгүй');
  // Хоёр удаа дараалан хариугүй: очсон гэж үзнэ (Google захидлыг явуулаад хариу нь тасардаг бол дуусашгүй давталт болно), админы тоо хэвээр
  const h = await make();
  h.fub.set(bid(1), { status: 'cancelled' });
  fail(h, TIMEOUT, { status: 503, body: {} });
  await h.pass(2 * HOUR);
  assert.deepEqual([staff(h).length, tries.get(h).length, h.doc(bid(1)).told], [0, 2, ['paid_cancelled']]);
  assert.equal((await act(h, { action: 'alerts' })).body.count, 2);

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
  for (const x of [a, b, c, d, h]) for (const line of x.logs) assert.ok(!/@|9911|Болд/.test(line), line);
});

/** «Мэдэгдсэн» гэж тэмдэглэх бичилт мөн үү */
const marks = (init, id) => { const w = JSON.parse(init.body).writes?.[0]; return String(w?.updateMask?.fieldPaths) === 'told,news' && w.update.name.endsWith(id); };
for (const [status, code, logged] of [[503, 'UNAVAILABLE', false], [429, 'RESOURCE_EXHAUSTED', true]]) test(`мэдэгдэл: сан дундаа алдаа өгсөн ч (${code}) «мэдэгдсэн» гэж тэмдэглэж амжсан нь тэр захидалд, үлдсэн нь дараагийн ажиллагаанд — нэг нь ч алга болохгүй`, async () => {
  let down = '';
  const e = await open({ settings: { alertEmail: STAFF }, wrap: { fs: (f) => async (url, init) => (down && String(url).endsWith(':commit') && marks(init, down)
    ? new Response(JSON.stringify({ error: { code: status, status: code } }), { status }) : f(url, init)) } });
  for (const n of [1, 2]) { await e.register(bid(n), { email: `z${n}@example.com` }, { startMs: T0 + (4 + n) * DAY }); e.fub.pay(bid(n)); }
  e.stray(bid(3), { startMs: T0 + 8 * DAY });
  await e.pass(5 * MIN);
  for (const n of [1, 2]) e.fub.set(bid(n), { status: 'cancelled' });
  down = bid(2);
  await e.pass(20 * MIN);
  const said = () => news(e).map((m) => ['1-р сарын 15', '1-р сарын 16', '1-р сарын 18'].filter((d) => m['text/plain'].includes(d)));
  const before = said().flat();
  assert.ok(before.includes('1-р сарын 15') && !before.includes('1-р сарын 16') && e.doc(bid(1)).told.length === 1 && e.doc(bid(2)).told.length === 0, JSON.stringify(said()));
  assert.equal(e.logs.some((x) => x.includes('alerts амжилтгүй')), logged, e.logs.join());
  down = '';
  await e.pass(10 * MIN);
  assert.deepEqual(said().flat().sort(), ['1-р сарын 15', '1-р сарын 16', '1-р сарын 18'], 'тус бүр яг нэг удаа');
});

test('мэдэгдэл: Google татгалзаад, «мэдэгдсэн» тэмдгийг БУЦААХ бичилт нь ч нэг удаа саатсан: мэдээ алга болохгүй, дараагийн ажиллагаанд очно', async () => {
  const late = { told: 0, list: 0 };
  let refused = false;
  const e = await open({ settings: { alertEmail: STAFF }, wrap: { fs: (f) => async (url, init) => {
    if (refused && String(url).endsWith(':commit')) {
      const w = JSON.parse(init.body).writes[0];
      const kind = marks(init, bid(1)) ? 'told' : w.update?.name.endsWith(UNLINKED_DOC) ? 'list' : '';
      if (kind && !late[kind]) { late[kind] += 1; return new Response(JSON.stringify({ error: { code: 503, status: 'UNAVAILABLE' } }), { status: 503 }); }
    }
    return f(url, init);
  } } });
  await e.register(bid(1), {}, { startMs: T0 + 3 * DAY });
  e.fub.pay(bid(1));
  await e.pass(10 * MIN);
  e.fub.set(bid(1), { status: 'cancelled' });
  e.stray(bid(2), { startMs: T0 + 4 * DAY }, { at: T0 - 10 * MIN });                          // цуцлалттай нэг ажиллагаанд илэрнэ
  e.g.failNext.push({ match: (u, init) => { const hit = toStaff(u, init); if (hit) refused = true; return hit; }, status: 429, body: {} });
  for (let i = 0; i < 12 && !refused; i += 1) await e.pass(5 * MIN);
  assert.deepEqual([refused, staff(e).length], [true, 0]);
  refused = false;
  await e.pass(40 * MIN);
  const text = news(e).map((m) => m['text/plain']).join();
  assert.deepEqual([STAFF_TEXT.paid_cancelled, STAFF_TEXT.unlinked].map((s) => text.split(s).length - 1), [1, 1], JSON.stringify(late));
  assert.ok(late.told + late.list > 0, 'буцаах бичилт саатсан нь үнэхээр шалгагдсан');
});

test('мэдэгдэл: нэг үзлэгт дараа нь ӨӨР зүйл нэмэгдвэл захидалд зөвхөн шинэ нь бичигдэнэ', async () => {
  const e = await open({ settings: { alertEmail: STAFF } });
  await e.register(bid(1), {}, { startMs: T0 + 3 * DAY });
  e.fub.pay(bid(1));
  await e.pass(10 * MIN);
  e.setSettings({ mode: 'on', alertEmail: STAFF, doctors: [{ ...DOC1, email: '' }, { ...DOC2, email: DOC2_MAIL }] });
  await e.pass(HOUR);
  assert.deepEqual([news(e).length, e.doc(bid(1)).told], [1, ['doctor_email']]);
  for (let i = 0; i < 2; i += 1) await e.upload(bid(1), photoOf({ fill: 60 + i }));
  assert.equal((await e.ask('submit', bid(1), { v: FORM_VERSION, answers: { ...ANSWERS, signs: ['swelling'] } })).json.ok, true);
  await e.pass(HOUR);
  assert.deepEqual([news(e).length, e.doc(bid(1)).told], [2, ['doctor_email', 'urgent']]);
  const last = news(e)[1]['text/plain'];
  assert.deepEqual([last.includes(STAFF_TEXT.urgent), last.includes(STAFF_TEXT.doctor_email)], [true, false], last);
});

test('мэдэгдэл: «мэдэгдсэн» гэсэн бичилт нь орсон ч ХАРИУ нь тасарсан: захидал алга болохгүй, давхардахгүй — бүртгэлтэй, бүртгэлгүй, өглөөний захидал', async () => {
  const lost = { told: 0, list: 0, day: 0 };
  let armed = false;
  const e = await open({ settings: { alertEmail: STAFF }, wrap: { fs: (f) => async (url, init) => {
    const r = await f(url, init);
    if (!armed || !String(url).endsWith(':commit')) return r;
    const w = JSON.parse(init.body).writes[0];
    const kind = marks(init, bid(1)) ? 'told' : String(w.updateMask?.fieldPaths) === 'day' ? 'day' : w.update?.name.endsWith(UNLINKED_DOC) && JSON.stringify(w.update.fields).includes('"told":{"booleanValue":true}') ? 'list' : '';
    if (!kind || lost[kind]) return r;
    lost[kind] += 1;
    throw new TypeError('fetch failed');
  } } });
  await e.register(bid(1), {}, { startMs: T0 + 3 * DAY });
  e.fub.pay(bid(1));
  await e.pass(10 * MIN);
  armed = true;
  e.fub.set(bid(1), { status: 'cancelled' });
  e.stray(bid(2), { startMs: T0 + 4 * DAY });
  await e.pass(DAY, 15 * MIN);
  assert.deepEqual(lost, { told: 1, list: 1, day: 1 });
  const text = news(e).map((m) => m['text/plain']).join();
  assert.deepEqual([STAFF_TEXT.paid_cancelled, STAFF_TEXT.unlinked].map((s) => text.split(s).length - 1), [1, 1]);
  assert.deepEqual(staff(e).filter((m) => m.subject.includes('шийдээгүй')).map((m) => m.subject), ['1-р сарын 11: онлайн үзлэг 0, шийдээгүй 2']);
});

test('мэдэгдэл: Vercel нэг товлолыг ХОЁР удаа зэрэг ажиллуулсан ч захидал бүр нэг — өглөөний, бүртгэлтэй, бүртгэлгүй', async () => {
  const e = await open({ settings: { alertEmail: '' } });
  for (const n of [1, 2]) { await e.register(bid(n), { email: `z${n}@example.com` }, { startMs: T0 + 2 * DAY + n * HOUR }); e.fub.pay(bid(n)); }
  await e.pass(10 * MIN);
  e.fub.set(bid(1), { status: 'cancelled' });
  e.stray(bid(3), { startMs: T0 + 3 * DAY });
  await e.pass(30 * MIN);
  e.setSettings({ mode: 'on', alertEmail: STAFF });
  const twice = async () => { e.clock.t += 5 * MIN; const [a, b] = [e.instance(), e.instance()]; await Promise.all([e.sweep(a.cron), e.sweep(b.cron)]); };
  await twice();
  assert.deepEqual(staff(e).map((m) => m.subject).sort(), ['1-р сарын 10: онлайн үзлэг 0, шийдээгүй 2', 'Шийдэх зүйл: онлайн үзлэг, 1-р сарын 12, 11:00 ба бусад 1']);
  await twice();
  assert.equal(staff(e).length, 2);
});

test('мэдэгдэл: UB Beauty унаж, сэргэсээр байвал үзлэг бүрт нэг л захидал (тасалдах бүрт биш); цэсний тоо бодит байдлаар', async () => {
  const e = await open({ settings: { alertEmail: STAFF } });
  const count = async () => (await act(e, { action: 'alerts' })).body.count;
  for (const n of [1, 2, 3]) { await e.register(bid(n), { email: `z${n}@example.com` }, { startMs: T0 + 3 * DAY + n * HOUR }); e.fub.pay(bid(n)); }
  await e.pass(15 * MIN);
  const rows = [...e.fub.rows];
  for (let i = 0; i < 6; i += 1) {
    e.fub.rows.clear();
    await e.pass(40 * MIN);
    assert.equal(await count(), 3);
    for (const [k, v] of rows) e.fub.rows.set(k, v);
    await e.pass(40 * MIN);
    assert.equal(await count(), 0);
  }
  const text = news(e).map((m) => m['text/plain']).join();
  assert.equal(text.split(STAFF_TEXT.missing).length - 1, 3, `${news(e).length} захидал`);
});

test('мэдэгдэл: Google цагаар татгалзаж байхад тэмдэг нь анивчихгүй — оролдлого бүрийн дундуур ч улаан хэвээр, ажилтанд НЭГ л захидал; сэргэмэгц арилна', async () => {
  const insert = (u, init) => /\/events(?:\?|$)/.test(u) && init.method === 'POST';
  const patch = (u, init) => u.includes('/events/') && init.method === 'PATCH';
  const mail = (to) => (u, init) => u.includes('gmail') && Buffer.from(JSON.parse(init.body).raw, 'base64url').toString('utf8').includes(`To: <${to}>`);
  const move = (e) => e.fub.set(bid(1), { startMs: T0 + 6 * DAY, endMs: T0 + 6 * DAY + 20 * MIN });
  const cancel = (e) => e.fub.set(bid(1), { status: 'cancelled', pay: 'cancelled' });
  const BUSY = { status: 429, body: {} };
  await Promise.all([
    ['invite_failed', insert, null, BUSY], ['invite_failed', insert, null, TIMEOUT], ['update_failed', patch, move, BUSY], ['update_failed', patch, move, TIMEOUT],
    ['letter_failed', mail(GUEST.email), null, BUSY], ['letter_failed', mail(DOC1_MAIL), move, BUSY], ['letter_unsure', mail(GUEST.email), null, TIMEOUT],
    ['cancel_failed', mail(GUEST.email), cancel, BUSY], ['cancel_failed', mail(DOC1_MAIL), cancel, TIMEOUT],
  ].map(async ([code, match, change, how], n) => {
    const about = `${n}: ${code}`;
    const e = await open({ settings: { alertEmail: STAFF } });
    const red = async () => (await alertList(e)).visits.flatMap((v) => v.flags.filter((f) => URGENT.includes(f)));
    const block = () => e.g.failNext.push(...Array.from({ length: 999 }, () => ({ match, ...how })));
    await e.register(bid(1), {}, { startMs: T0 + 5 * DAY });
    if (!change) block();
    e.fub.pay(bid(1));
    if (change) {
      await e.pass(10 * MIN);
      assert.deepEqual([await red(), e.g.mails.length], [[], 2], about);
      block();
      change(e);
    }
    let on = 0;
    for (let i = 0; i < 72; i += 1) {                                                       // 6 цаг: өглөөний захидлаас өмнө дуусна
      await e.pass(5 * MIN);
      const now = await red();
      if (now.length) on += 1;
      assert.deepEqual(now, on ? [code] : [], `${about}, ${(i + 1) * 5} минут`);
    }
    assert.ok(on > 60, `${about}: ${on}`);
    assert.deepEqual([news(e).length, news(e)[0]['text/plain'].split(STAFF_TEXT[code]).length], [1, 2], about);
    e.g.failNext.length = 0;
    await e.pass(90 * MIN);
    // Очсон эсэх нь тодорхойгүй захидлыг дахин дахин илгээхгүй: ажилтан шийднэ
    const doubt = how === TIMEOUT && match !== insert && match !== patch;
    assert.deepEqual([await red(), news(e).length], [doubt ? [code] : [], 1], `${about}: сэргэсэн`);
  }));
});

test('«Шийдсэн» нь ТЭР өөрчлөлтөд л: цаг, эмч, хаяг дахин өөрчлөгдвөл ижил төрлийн зүйл шинээр тоологдож, захидал очно', async () => {
  const e = await open({ settings: { alertEmail: STAFF } });
  const count = async () => (await act(e, { action: 'alerts' })).body.count;
  const said = (code) => news(e).map((m) => m['text/plain']).join().split(STAFF_TEXT[code]).length - 1;
  const token = await e.register(bid(1), {}, { startMs: T0 + 5 * DAY });
  e.fub.pay(bid(1));
  await e.pass(15 * MIN);
  // Календарийн өөрчлөлтийг Google байнга татгалзана
  e.g.failNext.push(...Array.from({ length: 400 }, () => ({ match: (u, init) => u.includes('/events/') && init.method === 'PATCH', status: 403, body: { error: { errors: [{ reason: 'forbiddenForNonOrganizer' }] } } })));
  const move = (days) => e.fub.set(bid(1), { startMs: T0 + days * DAY, endMs: T0 + days * DAY + 20 * MIN });
  const settle = (code) => act(e, { action: 'visit-ack', id: bid(1), codes: [code] });
  move(6);
  await e.pass(2 * HOUR);
  assert.deepEqual([await count(), said('update_failed')], [1, 1]);
  await settle('update_failed');                                                            // ажилтан залгаж «6-нд» гэж хэлсэн
  await e.pass(HOUR);
  assert.deepEqual([await count(), said('update_failed')], [0, 1]);
  move(4);
  await e.pass(2 * HOUR);
  assert.deepEqual([await count(), said('update_failed'), e.doc(bid(1)).ack], [1, 2, []], 'дахин зөөсөн: үйлчлүүлэгч «6-нд» гэж бодсоор байна');
  await settle('update_failed');
  assert.equal(await count(), 0);
  // Үйлчлүүлэгч өөрөө хаягаа зассан: шинэ хаягт урилга очоогүй нь шинэ зүйл
  assert.equal((await e.post({ action: 'fix-email', id: bid(1), token, email: 'shine@example.com' })).json.ok, true);
  await e.pass(HOUR);
  assert.equal(await count(), 1);
  // Хаяггүй эмчээс өөр хаяггүй эмч рүү
  const f = await open({ settings: { alertEmail: STAFF, doctors: [{ ...DOC1, email: DOC1_MAIL }] } });
  await f.register(bid(1), {}, { startMs: T0 + 5 * DAY });
  f.fub.pay(bid(1));
  await f.pass(15 * MIN);
  f.fub.set(bid(1), { doctor: DOC2 });
  await f.pass(30 * MIN);
  await act(f, { action: 'visit-ack', id: bid(1), codes: ['doctor_email'] });
  assert.deepEqual(f.doc(bid(1)).ack, ['doctor_email']);
  f.fub.set(bid(1), { doctor: { id: '11111111-2222-4333-8444-555555555555', name: 'Зохиомол эмч Гурав' } });
  await f.pass(30 * MIN);
  assert.deepEqual([f.doc(bid(1)).ack, (await act(f, { action: 'alerts' })).body.count], [[], 1]);
});

test('төлсөн үзлэгийг ОЙРТУУЛЖ зөөсөн ч Google тасарсан тул хэнд ч мэдэгдээгүй, шинэ цаг нь өнгөрсөн: алга болохгүй, шийдэх зүйл хэвээр', async () => {
  const e = await open({ settings: { alertEmail: STAFF } });
  const flags = async () => (await alertList(e)).visits.map((v) => v.flags.filter((f) => URGENT.includes(f)));
  await e.register(bid(1), {}, { startMs: T0 + 5 * DAY });
  e.fub.pay(bid(1));
  await e.pass(10 * MIN);
  e.g.revokeAll(SENDER);
  e.fub.set(bid(1), { startMs: T0 + DAY, endMs: T0 + DAY + 20 * MIN });
  await e.pass(6 * HOUR);
  assert.deepEqual(await flags(), [['update_failed']]);
  await e.pass(DAY);
  assert.deepEqual(await flags(), [['never_invited', 'cancel_failed']], 'үйлчлүүлэгч, эмч хоёул болохгүй цагийн урилгатай хэвээр');
  const before = e.g.mails.length;
  await e.connect();
  await e.pass(2 * HOUR);
  assert.deepEqual([await flags(), news(e).length], [[['never_invited']], 1], 'холболт сэргэмэгц захидал нь очно');
  const told = e.g.mails.slice(before).filter((m) => m.to !== STAFF).map((m) => [m.to, e.g.mailParts(m.mime).subject]);
  assert.deepEqual(told, [GUEST.email, DOC1_MAIL].map((to) => [to, 'Онлайн үзлэг цуцлагдлаа: 1-р сарын 15, 10:00']), 'урилгад нь байсан цаг хүчингүй болсныг хэлнэ');
  assert.ok(news(e)[0]['text/plain'].includes(STAFF_TEXT.never_invited));
  await act(e, { action: 'visit-ack', id: bid(1), codes: ['never_invited'] });
  assert.deepEqual(await flags(), []);
});

test('төлсөн ч UB Beauty-д баталгаажаагүй: 20 минутын дараа улаан сануулга, ажилтанд захидал; цаг нь өнгөрсөн ч алга болохгүй; баталгаажмагц урилга явж, сануулга арилна', async () => {
  const e = await open({ settings: { alertEmail: STAFF } });
  const count = async () => (await act(e, { action: 'alerts' })).body.count;
  for (const n of [1, 2]) await e.register(bid(n), { email: `z${n}@example.com` }, { startMs: T0 + (1 + n) * DAY, status: 'pending_confirmation' });
  for (const n of [1, 2]) e.fub.set(bid(n), { pay: 'paid' });
  await e.pass(15 * MIN);
  assert.deepEqual([await count(), news(e).length], [0, 0], 'UB Beauty төлбөрийг дөнгөж бүртгэсэн байж болно');
  await e.pass(10 * MIN);
  assert.deepEqual([(await alertList(e)).visits.map((v) => [v.id, v.state, v.flags]), news(e).length], [[[bid(1), 'awaiting', ['paid_waiting']], [bid(2), 'awaiting', ['paid_waiting']]], 1]);
  assert.ok(news(e)[0]['text/plain'].includes(STAFF_TEXT.paid_waiting));
  e.fub.set(bid(1), { status: 'confirmed' });
  await e.pass(35 * MIN);
  assert.deepEqual([e.doc(bid(1)).state, e.g.changes.length, await count()], ['booked', 1, 1]);
  await e.pass(20 * DAY, 6 * HOUR);
  assert.deepEqual((await alertList(e)).visits.map((v) => [v.id, v.flags]), [[bid(2), ['paid_waiting']]], 'төлсөн хүн мартагдахгүй');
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
  /** Өнөөдрийн үзлэгүүдийг асуусан тоо: зөвхөн өглөөний захидалд хэрэгтэй */
  const asked = () => e.ffs.calls.filter((c) => c.url.endsWith(':runQuery') && c.body.structuredQuery.from[0].collectionId === 'consults' && JSON.stringify(c.body.structuredQuery.where ?? '').includes('endMs')).length;
  const k = asked();
  assert.ok(k > 0);
  await e.pass(12 * HOUR, 15 * MIN);
  assert.equal(staff(e).length, n + 1, 'өдөрт нэг');
  assert.equal(asked(), k, 'явсан өдрөө ажиллагаа бүрд дахин асуухгүй (сангийн өдрийн хязгаар)');
  // Маргааш нь: үзлэг 1, мөн шийдээгүй нь хэвээр → дахин нэг
  await e.pass(DAY, 15 * MIN);
  assert.deepEqual([staff(e).length, staff(e).at(-1).subject], [n + 2, '1-р сарын 13: онлайн үзлэг 1, шийдээгүй 1']);
});

test('өглөөний захидал: мэдээ нь татгалзагдсан ажиллагаанд тусад нь оролдохгүй (Google-д давхар хүсэлт, завсар хоёр үсэрнэ); дараагийн ажиллагаанд хоёулаа', async () => {
  const e = await open();
  await e.register(bid(1), {}, { startMs: T0 + 3 * DAY });
  e.fub.pay(bid(1));
  await e.pass(10 * MIN);
  e.fub.set(bid(1), { status: 'cancelled' });
  await e.pass(20 * MIN);
  e.setSettings({ mode: 'on', alertEmail: STAFF });                                          // хаяг дөнгөж нэмэгдсэн: мэдээ, өглөөний захидал хоёулаа хүлээж байна
  e.g.failNext.push({ match: toStaff, status: 429, body: {} });
  await e.pass(5 * MIN);
  assert.deepEqual([staff(e).length, e.ffs.read('consult_settings/sweep').mail.fails], [0, 1]);
  await e.pass(5 * MIN);
  assert.deepEqual(staff(e).map((m) => m.subject), ['Шийдэх зүйл: онлайн үзлэг, 1-р сарын 13, 10:00', '1-р сарын 10: онлайн үзлэг 0, шийдээгүй 1']);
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
  // Тэмдэглэл нь бичигдсэн ч (Google хэнд ч мэдэгддэггүй) хүн урилгаа манай захидлаас л мэднэ
  const early = T0 - 30 * MIN;
  const ready = { ...c, inv: { ...c.inv, state: 'sent', gen: 1, at: T0, meet: 'https://meet.google.com/abc-defg-hij', sig: wantedInvite(c, S, early).sig } };
  assert.deepEqual(alertsOf(ready, S, T0 + HOUR), ['never_invited']);
  const letterCustomer = letterSent(claimLetter(c.letterCustomer, ready, wantedLetter(ready, S, 'customer', early), early), early);
  for (const over of [{ doneAt: T0 + MIN }, { ub: { ...c.ub, pay: '' } }, { letterCustomer }, { sample: true }]) assert.deepEqual(alertsOf({ ...c, ...over }, S, T0 + HOUR), [], JSON.stringify(over));
  const form = { ...c.form, urgent: true };
  assert.deepEqual([alertsOf({ ...c, form }, S, T0 + HOUR), alertsOf({ ...c, form, sample: true }, S, T0 + HOUR)], [['never_invited', 'urgent'], []]);
  assert.deepEqual(alertFields({ ...c, ack: ['never_invited', 'missing'], told: ['refund', 'never_invited'] }, S, T0 + HOUR), { alert: 0, news: 0, ack: ['never_invited'], told: ['never_invited'] });
  assert.deepEqual(alertFields({ ...c, told: ['never_invited'] }, S, T0 + HOUR), { alert: 1, news: 0, ack: [], told: ['never_invited'] });
  // Урилга нь очсон, дараа нь зөөсөн: шинэ цагаа захидлаар мэдсэн бол л шийдэгдсэн (тэмдэглэл нь шинэ цагтай болсон нь хангалтгүй)
  const moved = { ...c, letterCustomer: { ...letterCustomer, start: T0 - DAY }, movedAt: T0 - HOUR };
  for (const over of [{}, { inv: ready.inv }]) assert.deepEqual(alertsOf({ ...moved, ...over }, S, T0 + HOUR), ['never_invited']);
  for (const over of [{ letterCustomer }, { movedAt: T0 + HOUR }, { movedAt: 0 }, { doneAt: T0 }]) assert.deepEqual(alertsOf({ ...moved, ...over }, S, T0 + HOUR), [], JSON.stringify(over));
  // Унаж, сэргэдэг гэмтэл: тэмдэг арилсан ч «мэдэгдсэн» нь үлдэнэ
  assert.deepEqual(alertFields({ ...c, sample: true, told: ['ub_error', 'missing', 'refund'], ack: ['missing'] }, S, T0 + HOUR), { alert: 0, news: 0, ack: [], told: ['ub_error', 'missing'] });
  const junk = readConsult(bid(1), { ack: 'x', told: [1, null, 'Буруу', 'ok_code'], alert: -1, news: 'x', fails: 1.5 });
  assert.deepEqual([junk.ack, junk.told, junk.alert, junk.news, junk.fails], [[], ['ok_code'], 0, 0, 0]);
  assert.deepEqual(readUnlinked({ since: -1, seen: 'x', todo: ['x', bid(1), { id: bid(1), at: 5, next: 'x', phone: '1' }, { id: 'x' }, null], list: [{ id: bid(2), startMs: 5, doctor: 7, told: 'x', why: 'toString', phone: '99112233' }, { id: bid(3), why: 'refund' }, { id: 'x' }, null] }),
    { since: 0, seen: 0, todo: [{ id: bid(1), at: 5, next: 0 }], list: [{ id: bid(2), startMs: 5, endMs: 0, doctor: '', why: '', told: false, next: 0 }, { id: bid(3), startMs: 0, endMs: 0, doctor: '', why: 'refund', told: false, next: 0 }] });
  for (const v of [null, undefined, 'x', []]) assert.deepEqual(readUnlinked(v), { since: 0, seen: 0, todo: [], list: [] });
});
