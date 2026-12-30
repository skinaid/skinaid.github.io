// «Онлайн үзлэг» — админы талаас асуумж: «Туршилтын асуумж», жагсаалт / дэлгэрэнгүй дэх байдал, УСТГАХ (зөвхөн хариулт, зураг эсвэл бүх
// бичлэг), сайтын баталгаажсан дэлгэцэнд очих холбоос; зэрэг ирсэн зураг, унасан зургийн сантай. Хугацаагаар устах нь =
// consult-forms.test.mjs. Сүлжээгүй. Бүх нэр, хаяг ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FORM_VERSION } from '../../assets/js/consult-form-schema.js';
import { KEEP_CLOSED_MS } from '../../api/_lib/consult/flow.js';
import { STATUS_FRESH_MS } from '../../api/_lib/consult/public-api.js';
import { MAX_SAMPLES } from '../../api/_lib/consult/visits-admin.js';
import { FORM_PAGE, readFormToken } from '../../api/_lib/consult/tokens.js';
import { ANSWERS, bid, consultEnv, DAY, DOC1_MAIL, GUEST, HOUR, MIN, photoOf, SENDER, T0, TOKEN_KEY } from './_consult-env.mjs';

const ID = bid(1);
const act = (e, action, more = {}) => e.admin.handle({ action, ...more }, { email: 'hello@skinaid.mn' }, e.clock.t);
async function booked(o = {}) {
  const e = await consultEnv({ photos: true, ...o });
  e.token = await e.register(ID);
  e.fub.pay(ID);
  await e.pass(5 * MIN);
  return e;
}
/** Бүх бичлэг нь устсаны дараа шалгагч үлдэгдлийн тэмдгийг ч арилгасан эсэх */
const vanished = async (e, id = ID) => { e.clock.t += 5 * MIN; await e.sweep(); return [e.doc(id), e.formDoc(id), e.photos.of(id).length, e.live().length]; };
/** Хувийн мэдээлэлгүй үлдэгдлийн тэмдэг: зөвхөн эдгээр талбартай */
const bare = (e, id = ID) => { const d = e.doc(id); assert.deepEqual([Object.keys(d).sort(), Object.keys(d.inv), Object.keys(d.form)], [['form', 'gone', 'inv', 'left', 'nextAt', 'v'], ['gen'], ['used']]); return d; };
async function fill(e, id = ID) {
  for (let i = 0; i < 2; i += 1) assert.equal((await e.upload(id, photoOf())).status, 200);
  assert.equal((await e.ask('submit', id, { v: FORM_VERSION, answers: ANSWERS })).json.form.state, 'sent');
}

test('баталгаажсан дэлгэц: төлөгдмөгц хувийн холбоос, бөглөсний дараа зөвхөн «ирсэн» гэдэг; төлөөгүй, өөр хүнд холбоосгүй', async () => {
  const e = await consultEnv({ photos: true });
  const token = await e.register(ID);
  let r = (await e.status(ID, token)).visit;
  assert.deepEqual([r.form, r.formUrl], ['', '']);
  e.fub.pay(ID);
  await e.pass(5 * MIN);
  r = (await e.status(ID, token)).visit;
  assert.equal(r.form, 'open');
  const [page, rest] = r.formUrl.split('#');
  assert.deepEqual([page, rest.split('.')[0], readFormToken(TOKEN_KEY, ID, rest.slice(ID.length + 1))], [FORM_PAGE, ID, 1]);
  assert.equal((await e.ask('open', ID, {}, { token: rest.slice(ID.length + 1) })).json.form.state, 'open');
  assert.deepEqual((await e.post({ action: 'status', id: ID, token: 'x' })).json, { ok: false, error: 'bad_token' });
  await fill(e);
  e.clock.t += STATUS_FRESH_MS;
  r = (await e.status(ID, token)).visit;
  assert.deepEqual([r.form, r.formUrl], ['sent', '']);
  const off = await booked({ photos: false });
  r = (await off.status(ID, off.token)).visit;
  assert.deepEqual([r.form, r.formUrl], ['', '']);
});

test('«Туршилтын асуумж»: захиалга, төлбөр, захидалгүй; холбоос нь ажиллана; зөвхөн админд; 24 цагийн дараа зурагтайгаа устна; хязгаартай', async () => {
  const off = await consultEnv();
  assert.deepEqual(await act(off, 'form-sample'), { status: 503, body: { ok: false, error: 'not_ready' } });
  const e = await consultEnv({ photos: true });
  const { visit } = (await act(e, 'form-sample')).body;
  assert.deepEqual([visit.sample, visit.state, visit.name, visit.email, visit.phone, visit.erase, visit.flags], [true, 'booked', 'Туршилт Асуумж', '', '', 'all', []]);
  assert.ok(visit.startMs >= T0 + 15 * MIN && visit.startMs < T0 + 21 * MIN && visit.startMs % (5 * MIN) === 0);
  const [id, ...token] = visit.formUrl.split('#')[1].split('.');
  assert.equal(id, visit.id);
  const opened = await e.ask('open', id, {}, { token: token.join('.') });
  assert.deepEqual([opened.json.form.state, opened.json.form.sample], ['open', true]);
  await fill(e, id);
  assert.deepEqual((await e.see(DOC1_MAIL, 'list')).json.ahead, []);
  assert.equal((await e.see('hello@skinaid.mn', 'visit', { id })).json.visit.photos.length, 2);
  assert.equal((await e.see('hello@skinaid.mn', 'done', { id, on: true })).json.visit.doneAt, e.clock.t, 'бүх алхмыг шууд үзэж болно');
  assert.equal((await act(e, 'visits', { when: 'ahead' })).body.visits[0].form.photos, 2);
  // Жинхэнэ үзлэгийн үйлдлүүд туршилтад үйлчлэхгүй
  assert.equal((await act(e, 'visit-email', { id, email: 'a@example.com' })).body.error, 'closed');
  assert.equal((await act(e, 'visit-resend', { id })).body.error, 'closed');
  assert.equal((await act(e, 'visit-check', { id })).body.visit.sample, true);
  assert.deepEqual([e.g.mails.length, e.g.changes.length, e.fub.calls.length], [0, 0, 0]);
  for (let i = 1; i < MAX_SAMPLES; i += 1) assert.equal((await act(e, 'form-sample')).status, 200);
  assert.deepEqual(await act(e, 'form-sample'), { status: 429, body: { ok: false, error: 'too_many' } });
  await e.pass(23 * HOUR, HOUR);
  assert.equal(e.photos.files.size, 2);
  await e.pass(2 * HOUR, 30 * MIN);
  assert.deepEqual([e.photos.files.size, e.doc(id), e.formDoc(id), e.ffs.read(`consult_access_log/${id}`)], [0, null, null, null]);
  assert.deepEqual([e.g.mails.length, e.g.calls.filter((x) => /gmail|calendar/.test(x.url)).length, e.fub.calls.length], [0, 0, 0], 'устгахдаа ч Google, UB Beauty-д хүрэхгүй');
  assert.equal((await act(e, 'form-sample')).status, 200);
});

test('устгах, ирээдүйн үзлэг: зөвхөн хариулт, зураг; урилга, цаг, хаяг хэвээр; үйлчлүүлэгч дахин бөглөж болно', async () => {
  const e = await booked();
  let v = (await act(e, 'visit', { id: ID })).body.visit;
  assert.deepEqual([v.erase, v.form, v.wipedAt, v.formUrl], ['', null, 0, ''], 'устгах зүйлгүй; жинхэнэ үзлэгийн хувийн холбоос админд ч гарахгүй');
  await e.upload(ID, photoOf());
  assert.equal((await act(e, 'visit', { id: ID })).body.visit.erase, 'form', 'илгээгээгүй зураг ч устгагдана');
  await e.ask('remove', ID, { photo: e.formDoc(ID).photos[0].id });
  await fill(e);
  await e.see(DOC1_MAIL, 'visit', { id: ID });
  const { inv, letterCustomer } = e.doc(ID);
  const mails = e.g.mails.length;
  const r = await act(e, 'visit-erase', { id: ID, how: 'form' });
  v = r.body.visit;
  assert.deepEqual([r.status, r.body.how, r.body.left, v.form, v.wipedAt, v.erase], [200, 'form', [], null, e.clock.t, '']);
  assert.deepEqual([e.photos.files.size, e.formDoc(ID), e.doc(ID).email], [0, null, GUEST.email]);
  assert.deepEqual([e.doc(ID).inv, e.doc(ID).letterCustomer, e.g.mails.length, e.live().length], [inv, letterCustomer, mails, 1]);
  const again = (await e.ask('open', ID)).json.form;
  assert.deepEqual([again.state, again.photos, again.room.skin], ['open', [], 10]);
  await fill(e);
  assert.equal((await e.see(DOC1_MAIL, 'visit', { id: ID })).json.visit.photos.length, 2);
});

/** Календарийн жагсаалтын өөрчлөлтүүд (Google хэнд ч бичээгүй: `sendUpdates=none`-гүй хүсэлтийг хуурамч Google буцаадаг) */
const changes = (e, from = 0) => e.g.changes.slice(from).map((x) => x.kind);

test('устгах, өнгөрсөн үзлэг: манай бүх бичлэг, календарийн тэмдэглэл (мэдэгдэлгүй), зураг; UB Beauty-д юу ч бичихгүй', async () => {
  const e = await booked();
  await fill(e);
  await e.pass(3 * DAY, HOUR);
  await e.see(DOC1_MAIL, 'visit', { id: ID });
  assert.equal(e.ffs.read(`consult_access_log/${ID}`).log.length, 1);
  const mails = e.g.mails.length;
  const before = e.g.changes.length;
  assert.equal((await act(e, 'visit', { id: ID })).body.visit.erase, 'all');
  assert.deepEqual(await act(e, 'visit-erase', { id: ID, how: 'all' }), { status: 200, body: { ok: true, how: 'all', left: [] } });
  // Нэр, хаяг, хариулт, нээсэн бүртгэл тэр дороо алга; хэдэн минут зөвхөн хувийн мэдээлэлгүй тэмдэг үлдэнэ
  bare(e);
  assert.deepEqual([e.formDoc(ID), e.ffs.read(`consult_access_log/${ID}`), e.photos.files.size, e.live().length], [null, null, 0, 0]);
  assert.deepEqual([e.g.mails.length, changes(e, before)], [mails, ['cancel']], 'хэнд ч мэдэгдэхгүй');
  assert.ok(e.fub.calls.every((c) => c.method === 'GET'));
  for (const r of [await act(e, 'visit-erase', { id: ID, how: 'all' }), await act(e, 'visit', { id: ID }), await act(e, 'visit-check', { id: ID })]) assert.deepEqual(r, { status: 404, body: { ok: false, error: 'not_found' } });
  assert.deepEqual([(await e.ask('open', ID)).status, (await e.see('hello@skinaid.mn', 'visit', { id: ID })).status, (await e.status(ID, e.token)).ok], [404, 404, false]);
  assert.deepEqual([(await act(e, 'visits', { when: 'past' })).body.visits, (await e.see('hello@skinaid.mn', 'list')).json.past], [[], []]);
  assert.deepEqual(await vanished(e), [null, null, 0, 0]);
  assert.deepEqual([e.g.mails.length, changes(e, before)], [mails, ['cancel']]);
  for (const bad of [{ id: 'x', how: 'all' }, { id: ID }, { id: ID, how: 'бүгд' }]) assert.equal((await act(e, 'visit-erase', bad)).status, 400);
});

test('устгах, цуцлагдсан үзлэг: урилга авсан хүн бүр мэдсэн бол бүгд; хэн нэгэнд нь хэлж амжаагүй бол зөвхөн хариулт, зураг', async () => {
  const refuse = (e, match, n) => e.g.failNext.push(...Array.from({ length: n }, () => ({ match, status: 403, body: { error: { code: 403, status: 'PERMISSION_DENIED' } } })));
  const toDoctor = (u, init) => u.includes('gmail') && Buffer.from(JSON.parse(init.body).raw, 'base64url').toString('utf8').includes(`To: <${DOC1_MAIL}>`);
  const e = await booked();
  await fill(e);
  await e.pass(20 * MIN);                                                       // эмчид асуумжийн мэдэгдэл нь очсон
  e.fub.set(ID, { status: 'cancelled' });
  refuse(e, toDoctor, 4);
  await e.pass(20 * MIN);
  assert.deepEqual([e.doc(ID).letterCustomer.gone, e.doc(ID).letterDoctor.gone, (await act(e, 'visit', { id: ID })).body.visit.erase], [true, false, 'form']);
  assert.deepEqual([(await act(e, 'visit-erase', { id: ID, how: 'all' })).body.how, (await act(e, 'visit-erase', { id: ID, how: 'form' })).body.how], ['changed', 'form']);
  assert.ok(e.doc(ID), 'эмч цуцлагдсаныг мэдээгүй: хэнд юу хэлэхийг мэддэг бичлэг үлдэнэ');
  await e.pass(3 * HOUR);
  assert.deepEqual([e.doc(ID).inv.state, e.doc(ID).letterDoctor.gone], ['cancelled', true]);
  assert.equal((await act(e, 'visit-erase', { id: ID, how: 'all' })).body.how, 'all');
  bare(e);
  assert.deepEqual(await vanished(e), [null, null, 0, 0]);
  // Хүн бүр мэдсэн ч календарийн тэмдэглэл нь хараахан устаагүй: бичлэгийг хүлээлгүй устгаж, тэмдэглэлийг шалгагч гүйцээнэ
  const w = await booked();
  w.fub.set(ID, { status: 'cancelled' });
  refuse(w, (u, init) => u.includes('calendar') && init.method === 'DELETE', 99);
  await w.pass(20 * MIN);
  assert.deepEqual([w.g.mails.length, w.live().length], [4, 1]);
  assert.deepEqual((await act(w, 'visit-erase', { id: ID, how: 'all' })).body, { ok: true, how: 'all', left: ['calendar'] });
  bare(w);
  await w.pass(2 * HOUR, 5 * MIN);
  assert.deepEqual([w.live().length, (await act(w, 'settings-get')).body.stuck], [1, 1]);
  w.g.failNext.length = 0;
  await w.pass(2 * HOUR, 5 * MIN);
  assert.deepEqual([w.doc(ID), w.live().length, w.g.mails.length], [null, 0, 4]);
});

test('устгах, өнгөрсөн цаг руу зөөгдсөн үзлэг: хуучин цагаа хүлээж байгаа хүн бүрд хэлтэл бүх бичлэгийг устгахгүй', async () => {
  const e = await booked();
  const erase = async () => (await act(e, 'visit', { id: ID })).body.visit.erase;
  const { startMs, endMs } = e.fub.rows.get(ID);
  e.fub.set(ID, { startMs: startMs - 5 * DAY, endMs: endMs - 5 * DAY });
  e.g.failNext.push(...Array.from({ length: 6 }, () => ({ match: (u) => u.includes('gmail'), status: 403, body: {} })));
  await e.pass(20 * MIN);
  assert.deepEqual([e.doc(ID).endMs < e.clock.t, e.g.mails.length, await erase()], [true, 2, ''], 'өнгөрсөн ч хоёул хуучин урилгатайгаа');
  await e.pass(3 * HOUR);
  assert.deepEqual([e.g.mails.slice(2).map((m) => m.to), await erase()], [[GUEST.email, DOC1_MAIL], 'all']);
});

test('админы баталсан ба одоо устах зүйл өөр болсон (хуудас нь нээлттэй байхад үзлэг дууссан, цуцлалт нь буцсан): юу ч устгахгүй, шинэ дэлгэрэнгүйг буцаана', async () => {
  const e = await booked();
  await fill(e);
  const all = await act(e, 'visit-erase', { id: ID, how: 'all' });
  assert.deepEqual([all.status, all.body.how, all.body.visit.erase], [200, 'changed', 'form'], 'үзлэг болоогүй: бүх бичлэгийг устгахгүй');
  await e.pass(3 * DAY, HOUR);
  const { status, body } = await act(e, 'visit-erase', { id: ID, how: 'form' });
  assert.deepEqual([status, body.how, body.visit.erase], [200, 'changed', 'all'], '«захиалга хэвээр» гэж хэлээд бүх бичлэгийг устгахгүй');
  assert.deepEqual([e.formDoc(ID).photos.length, e.photos.files.size, e.live().length, e.doc(ID).form.state], [2, 2, 1, 'sent']);
});

test('зургийн сан унасан: хариулт, жагсаалт тэр дороо устаж, файлыг шалгагч дараа нь өөрөө арилгана; цагаас удвал админд харагдана', async () => {
  const e = await booked();
  await fill(e);
  e.photos.state.fail = new Error('visits/нууц');
  const { status, body } = await act(e, 'visit-erase', { id: ID, how: 'form' });
  assert.deepEqual([status, body.how, body.left, body.visit.form, body.visit.erase, body.visit.flags], [200, 'form', ['photos'], null, '', []], 'файл нь үлдсэнийг хэлнэ');
  assert.deepEqual([e.formDoc(ID), e.doc(ID).form.state, e.photos.files.size], [null, '', 2]);
  assert.equal((await act(e, 'settings-get')).body.stuck, 0);
  await e.pass(2 * HOUR, 5 * MIN);
  assert.ok((await act(e, 'visit', { id: ID })).body.visit.flags.includes('wipe_late'));
  assert.equal((await act(e, 'settings-get')).body.stuck, 1);
  // Энэ хооронд дахин бөглөсөн: шинэ зураг нь цэвэрлэгээнд хамт устахгүй
  e.photos.state.fail = null;
  await fill(e);
  await e.pass(HOUR);
  assert.deepEqual([e.photos.files.size, e.photos.of(ID), e.doc(ID).left], [2, e.listed(ID), 0]);
  assert.deepEqual([(await act(e, 'visit', { id: ID })).body.visit.flags, (await act(e, 'settings-get')).body.stuck], [[], 0]);
  // Бүх бичлэг: нэр, хаяг мөн адил хүлээлгүй устна
  await e.pass(3 * DAY, HOUR);
  e.photos.state.fail = new Error('visits/нууц');
  assert.deepEqual((await act(e, 'visit-erase', { id: ID, how: 'all' })).body, { ok: true, how: 'all', left: ['photos'] });
  assert.deepEqual([...await e.store.known([ID, bid(9)])], [ID], 'устгасан үзлэгийг «бүртгэлгүй» гэж дахин гаргахгүй');
  bare(e);
  await e.pass(3 * HOUR, 5 * MIN);
  assert.deepEqual([e.photos.files.size, (await act(e, 'settings-get')).body.stuck], [2, 1]);
  assert.ok(e.photos.calls.filter((c) => c.name === 'removeAll').length < 60, 'цаг тутам л оролдоно');
  e.photos.state.fail = null;
  await e.pass(2 * HOUR, 5 * MIN);
  assert.deepEqual([e.doc(ID), e.photos.files.size, (await act(e, 'settings-get')).body.stuck], [null, 0, 0]);
  assert.ok(e.logs.every((m) => m === '[consult] зураг устгаж чадсангүй (Error)'));
});

test('Google тасарсан: бичлэг тэр дороо устаж, календарийн тэмдэглэл холболт сэргэмэгц мэдэгдэлгүй арилна', async () => {
  const e = await booked();
  await fill(e);
  await e.pass(3 * DAY, HOUR);
  e.g.revokeAll(SENDER);
  assert.deepEqual((await act(e, 'visit-erase', { id: ID, how: 'all' })).body, { ok: true, how: 'all', left: ['calendar'] });
  bare(e);
  assert.deepEqual([e.photos.files.size, e.live().length], [0, 1]);
  await e.pass(3 * DAY, HOUR);
  assert.deepEqual([e.live().length, (await act(e, 'settings-get')).body.stuck], [1, 1]);
  const [mails, before] = [e.g.mails.length, e.g.changes.length];
  await e.connect();
  await e.pass(DAY, HOUR);
  assert.deepEqual([e.doc(ID), e.live().length, e.g.mails.length, changes(e, before), (await act(e, 'settings-get')).body.stuck], [null, 0, mails, ['cancel'], 0]);
});

test('устгах үед функц дундаа тасарсан: нэр, хариулт аль хэдийн алга, үлдсэнийг шалгагч гүйцээнэ', async () => {
  const cut = () => { throw new Error('функц унтарсан'); };
  const w = await booked();
  await fill(w);
  const all = w.photos.removeAll;
  w.photos.removeAll = cut;
  w.store.put = ((put) => (id, f, u) => ('left' in f && !('state' in f) ? cut() : put(id, f, u)))(w.store.put);
  await assert.rejects(act(w, 'visit-erase', { id: ID, how: 'form' }));
  assert.deepEqual([w.formDoc(ID), w.photos.files.size, w.doc(ID).left, w.doc(ID).form.gen], [null, 2, w.clock.t, 1]);
  w.photos.removeAll = all;
  Object.assign(w, w.instance());
  await w.pass(10 * MIN);
  assert.deepEqual([w.photos.files.size, w.doc(ID).left], [0, 0]);
  const e = await booked();
  await fill(e);
  await e.pass(3 * DAY, HOUR);
  e.store.grave = cut;
  await assert.rejects(act(e, 'visit-erase', { id: ID, how: 'all' }));
  bare(e);
  assert.deepEqual([e.photos.files.size, e.live().length], [2, 1]);
  Object.assign(e, e.instance());
  await e.sweep();
  assert.deepEqual([e.photos.files.size, e.live().length], [0, 0]);
  assert.deepEqual(await vanished(e), [null, null, 0, 0]);
});

test('устгах мөчид зураг орж ирвэл: файл, бүртгэл хоёр үргэлж тохирно — эзэнгүй файл үлдэхгүй', async () => {
  // (а) зураг бүртгэгдэхийн яг өмнө устгасан
  const e = await booked();
  await fill(e);
  const real = e.store.putForm;
  let once = false;
  e.store.putForm = async (...a) => { if (!once) { once = true; await act(e, 'visit-erase', { id: ID, how: 'form' }); } return real(...a); };
  assert.deepEqual([(await e.upload(ID, photoOf())).json.error, e.photos.files.size, e.formDoc(ID)], ['busy', 0, null], 'файл нь устгагдсан зургийг «орсон» гэхгүй');
  assert.equal((await e.upload(ID, photoOf())).status, 200, 'хуудас дахин илгээхэд орно');
  assert.deepEqual([e.photos.of(ID), e.photos.files.size], [e.listed(ID), 1]);
  // Хоёр дахь удаа устгахад (хариулт хараахан байхгүй ч) ижил
  e.clock.t += MIN;
  await e.ask('remove', ID, { photo: e.formDoc(ID).photos[0].id });
  once = false;
  assert.deepEqual([(await e.upload(ID, photoOf())).json.error, e.photos.files.size], ['busy', 0]);
  // (б) устгал эхэлсний дараа, бичлэгийг устгахын өмнө шинэ зураг орсон
  const w = await booked();
  await fill(w);
  const wipe = w.store.removeForm;
  let first = true;
  w.store.removeForm = async (...a) => { if (first) { first = false; assert.equal((await w.upload(ID, photoOf())).status, 200); } return wipe(...a); };
  assert.equal((await act(w, 'visit-erase', { id: ID, how: 'form' })).body.how, 'form');
  assert.deepEqual([w.photos.files.size, w.formDoc(ID)], [0, null]);
  // Ижил, гэхдээ үзлэгийн бичлэг өөрчлөгдөөгүй (илгээгээгүй асуумжид дараагийн зураг орсон): асуумжийнх нь хувилбар илчилнэ
  const d = await booked();
  for (let i = 0; i < 2; i += 1) await d.upload(ID, photoOf());
  const cut = d.store.removeForm;
  const before = JSON.stringify(d.doc(ID));
  let tries = 0;
  d.store.removeForm = async (...a) => { tries += 1; if (tries === 1) { assert.equal((await d.upload(ID, photoOf())).status, 200); assert.equal(JSON.stringify(d.doc(ID)), before); } return cut(...a); };
  assert.equal((await act(d, 'visit-erase', { id: ID, how: 'form' })).body.how, 'form');
  assert.deepEqual([tries, d.photos.files.size, d.formDoc(ID)], [2, 0, null]);
  // (в) хариулт нь устсаны дараа, файлыг нь цэвэрлэж байхад дахин бөглөж эхэлсэн: шинэ зураг нь үлдэнэ
  const n = await booked();
  await fill(n);
  const sweepAll = n.photos.removeAll;
  let fresh = 0;
  n.photos.removeAll = async (...a) => { if (!fresh) { fresh = 1; assert.equal((await n.upload(ID, photoOf())).status, 200); } return sweepAll(...a); };
  assert.deepEqual((await act(n, 'visit-erase', { id: ID, how: 'form' })).body.left, []);
  await n.pass(10 * MIN);
  assert.deepEqual([n.photos.of(ID), n.photos.files.size, n.doc(ID).left], [n.listed(ID), 1, 0]);
  // (г) файл нь хадгалагдаад, бүртгэхийн өмнө функц нь унтарсан; тэр хооронд устгасан: хуучин үеийн файл дараагийн цэвэрлэгээнд арилна
  const k = await booked();
  await fill(k);
  const put = k.photos.put;
  k.photos.put = async (...a) => { await act(k, 'visit-erase', { id: ID, how: 'form' }); await put(...a); throw Object.assign(new Error('унтарсан'), { dead: true }); };
  k.photos.remove = async () => { throw new Error('унтарсан'); };
  assert.equal((await k.upload(ID, photoOf())).status, 500);
  assert.equal(k.photos.files.size, 1);
  await k.pass(10 * MIN);
  assert.deepEqual([k.photos.files.size, k.doc(ID).left], [0, 0]);
  // (д) байнга өөрчлөгдвөл «завгүй»
  const b = await booked();
  await fill(b);
  b.store.removeForm = async () => { throw Object.assign(new Error('x'), { isPrecondition: true }); };
  assert.equal((await act(b, 'visit-erase', { id: ID, how: 'form' })).body.error, 'busy');
  assert.deepEqual([b.photos.files.size, b.formDoc(ID).photos.length], [2, 2], 'бичлэг нь хэвээр бол файлд хүрэхгүй');
});

test('бүх бичлэгийг устгах мөчид зураг орж ирвэл (асуумж үзлэгээс хойш 1 хоног нээлттэй): файл эзэнгүй үлдэхгүй', async () => {
  const gone = (e) => { bare(e); return [e.photos.files.size, e.formDoc(ID)]; };
  for (const [name, before] of [['илгээсэн асуумж', fill], ['ноорогтой', (e) => e.upload(ID, photoOf())], ['огт бөглөөгүй', async () => {}]]) {
    const e = await booked();
    await before(e);
    e.clock.t = e.fub.rows.get(ID).endMs + MIN;
    // Уншсаны дараа, бичлэгийг устгахын өмнө
    const real = e.store.bury;
    let tries = 0;
    e.store.bury = async (...a) => { tries += 1; if (tries === 1) assert.equal((await e.upload(ID, photoOf())).status, 200, name); return real(...a); };
    assert.equal((await act(e, 'visit-erase', { id: ID, how: 'all' })).body.how, 'all', name);
    assert.deepEqual([tries, ...gone(e)], [2, 0, null], name);
    assert.deepEqual(await vanished(e), [null, null, 0, 0], name);
  }
  // Хараахан асуумжийн баримтгүй үзлэгт ирээгүй зургийг хассан тэмдэг: устсан үзлэгийн дараа эзэнгүй баримт үүсгэхгүй
  const o = await booked();
  o.clock.t = o.fub.rows.get(ID).endMs + MIN;
  const drop = o.store.putForm;
  o.store.putForm = async (...a) => { o.store.putForm = drop; await act(o, 'visit-erase', { id: ID, how: 'all' }); return drop(...a); };
  assert.equal((await o.ask('remove', ID, { photo: 'a'.repeat(32) })).status, 404);
  assert.equal(o.formDoc(ID), null);
  // Устгах мөчид эмч нээсэн: бүртгэл нь хожуу бичигдсэн ч үлдэхгүй
  const s = await booked();
  await fill(s);
  s.clock.t = s.fub.rows.get(ID).endMs + MIN;
  await s.sweep();
  const write = s.store.logAccess;
  s.store.logAccess = async (...a) => { await act(s, 'visit-erase', { id: ID, how: 'all' }); return write(...a); };
  await s.see(DOC1_MAIL, 'visit', { id: ID });
  assert.ok(s.ffs.read(`consult_access_log/${ID}`));
  assert.deepEqual([await vanished(s), s.ffs.read(`consult_access_log/${ID}`)], [[null, null, 0, 0], null]);
  // Бичлэг нь устсаны дараа хадгалагдаж дууссан зураг: хүсэлт нь өөрөө цэвэрлэнэ, чадахгүй бол үлдэгдлийн цэвэрлэгээ
  const e = await booked();
  e.clock.t = e.fub.rows.get(ID).endMs + MIN;
  const put = e.photos.put;
  e.photos.put = async (...a) => { await act(e, 'visit-erase', { id: ID, how: 'all' }); return put(...a); };
  assert.equal((await e.upload(ID, photoOf())).status, 404);
  assert.deepEqual(gone(e), [0, null]);
  const x = await booked();
  x.clock.t = x.fub.rows.get(ID).endMs + MIN;
  const keep = x.photos.put;
  x.photos.put = async (...a) => { await act(x, 'visit-erase', { id: ID, how: 'all' }); return keep(...a); };
  x.photos.remove = async () => { throw new Error('унтарсан'); };
  assert.equal((await x.upload(ID, photoOf())).status, 404);
  assert.deepEqual(gone(x), [1, null]);
  assert.deepEqual(await vanished(x), [null, null, 0, 0]);
  // Байнга өөрчлөгдвөл «устгалаа» гэхгүй, бичлэг үлдэнэ
  const b = await booked();
  b.clock.t = b.fub.rows.get(ID).endMs + MIN;
  b.store.bury = async () => { throw Object.assign(new Error('x'), { isPrecondition: true }); };
  assert.deepEqual((await act(b, 'visit-erase', { id: ID, how: 'all' })).body, { ok: false, error: 'busy' });
  assert.equal(b.doc(ID).email, GUEST.email);
});

test('устгахын яг өмнө үзлэг өөрчлөгдсөн (цаг нь хойшилсон, сэргээсэн, дууссан): юу ч устгахгүй', async () => {
  /** Устгах ажил бичлэгийг дахин уншихын яг өмнө `fields` бичигдэнэ */
  const shift = (e, fields) => {
    const real = e.store.form;
    e.store.form = async (id) => { e.store.form = real; const got = await e.store.get(id); await e.store.put(id, fields(got.c), got.updateTime); return real(id); };
  };
  const whole = (e) => [e.doc(ID).email, e.formDoc(ID).answers.story, e.photos.files.size];
  const kept = [GUEST.email, ANSWERS.story, 2];
  // Админ: өнгөрсөн үзлэгийн бүх бичлэг ↔ цаг нь хойшилсон
  const e = await booked();
  await fill(e);
  await e.pass(3 * DAY, HOUR);
  shift(e, () => ({ startMs: e.clock.t + DAY, endMs: e.clock.t + DAY + 20 * MIN }));
  assert.deepEqual([(await act(e, 'visit-erase', { id: ID, how: 'all' })).body.error, whole(e)], ['busy', kept]);
  // Админ: ирээдүйн үзлэгийн хариулт ↔ үзлэг нь дууссан («захиалга хэвээр» гэж хэлсэн)
  const w = await booked();
  await fill(w);
  shift(w, (c) => { w.clock.t = c.endMs + MIN; return { nextAt: c.nextAt }; });
  assert.deepEqual([(await act(w, 'visit-erase', { id: ID, how: 'form' })).body.error, whole(w)], ['busy', kept]);
  // Шалгагч: цуцлагдсанаас 7 хоног ↔ сэргээсэн
  const c = await booked();
  await fill(c);
  c.fub.set(ID, { status: 'cancelled' });
  await c.pass(20 * MIN);
  c.clock.t = c.doc(ID).cancelledAt + 7 * DAY + MIN;
  shift(c, () => ({ state: 'booked', cancelledAt: 0 }));
  await c.sweep();
  assert.deepEqual(whole(c), kept);
});

test('ресепшн огноог андуурч өнгөрсөн жил рүү зөөсөн: бүртгэл, хариулт, зураг тэр дороо УСТАХГҮЙ; засмагц хэвэндээ орно, засаагүй бол 90 хоногийн дараа устна', async () => {
  const e = await booked();
  await fill(e);
  const { startMs, endMs } = e.fub.rows.get(ID);
  const there = () => [e.doc(ID).state, e.doc(ID).form.state, e.formDoc(ID).photos.length, e.photos.of(ID).length];
  const wrong = { startMs: startMs - 370 * DAY, endMs: endMs - 370 * DAY };
  e.fub.set(ID, wrong);
  await e.pass(HOUR);
  assert.deepEqual([there(), e.live().length], [['booked', 'sent', 2, 2], 0], 'зочдын календарьт байсан цаг нь цуцлагдана');
  e.fub.set(ID, { startMs, endMs });
  await e.pass(HOUR);
  assert.deepEqual([there(), e.live().map((x) => Date.parse(x.start.dateTime))], [['booked', 'sent', 2, 2], [startMs]]);
  e.fub.set(ID, wrong);
  await e.pass(HOUR);
  const { movedAt } = e.doc(ID);
  e.clock.t = movedAt + KEEP_CLOSED_MS - MIN;
  await e.sweep();
  assert.deepEqual(there(), ['booked', 'sent', 2, 2]);
  e.clock.t += 2 * MIN;
  await e.sweep();
  assert.deepEqual(await vanished(e), [null, null, 0, 0]);
});

test('төлөөгүй бүртгэлийг устгахад гурван баримт нь хамт алга болно', async () => {
  const e = await consultEnv({ photos: true });
  await e.register(ID);
  await e.store.logAccess(ID, DOC1_MAIL);
  await e.store.putForm(ID, await e.store.form(ID), { photos: [] });
  assert.ok(e.doc(ID) && e.formDoc(ID) && e.ffs.read(`consult_access_log/${ID}`));
  await e.store.remove(ID);
  assert.deepEqual([e.doc(ID), e.formDoc(ID), e.ffs.read(`consult_access_log/${ID}`)], [null, null, null]);
});

test('жагсаалт, дэлгэрэнгүй: асуумжийн байдал тоогоор; хариулт, зургийн дугаар админы хаягаар гарахгүй; мэдэгдлүүдийн байдал', async () => {
  const e = await booked();
  await fill(e);
  await e.pass(5 * MIN);
  const list = (await act(e, 'visits', { when: 'ahead' })).body.visits;
  assert.deepEqual([list[0].forms, list[0].form, list[0].doneAt, list[0].sample], [true, { at: e.doc(ID).form.at, photos: 2, urgent: false, asked: false, oldLink: false }, 0, false]);
  const { visit } = (await act(e, 'visit', { id: ID })).body;
  assert.deepEqual([visit.notes.form.state, visit.notes.photos.state, visit.notes.day.state, visit.notes.soon.state], ['sent', 'none', 'none', 'none']);
  for (const s of ['тууралт', e.photos.of(ID)[0], e.formDoc(ID).photos[0].id, 'answers', 'rows']) assert.ok(!JSON.stringify(visit).includes(s), s);
});
