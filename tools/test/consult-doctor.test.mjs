// «Онлайн үзлэг»-ийн ЭМЧИЙН ХААГ (api/_lib/consult/doctor-api.js): хариулт, зураг гардаг ганц газар. Хэн юу харах, нээснийг нь ӨМНӨ нь
// бүртгэх, зураг дахин хүсэх, «Үзлэг хийсэн», хамгаалалтын дараалал. Нэвтрэлт = тест RSA түлхүүрээр гарын үсэг зурсан жинхэнэ шалгалт.
// Сүлжээгүй. Бүх нэр, хаяг, хариулт ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { FORM_VERSION } from '../../assets/js/consult-form-schema.js';
import { ADMIN_EMAILS, createTokenVerifier } from '../../api/_lib/admin-auth.js';
import { createDoctorHandler, DOCTOR_LIST_LIMIT, DOCTOR_MAX_BODY } from '../../api/_lib/consult/doctor-api.js';
import { ASK_AGAIN_MS, readConsult } from '../../api/_lib/consult/flow.js';
import { ASK_NOTE_MAX, MAX_ROUNDS } from '../../api/_lib/consult/forms.js';
import { ANSWERS, bid, consultEnv, DAY, DOC1, DOC1_MAIL, DOC2, DOC2_MAIL, GUEST, HOUR, MIN, photoOf, T0 } from './_consult-env.mjs';

const [ID, ID2] = [bid(1), bid(2)];
const ADMIN = ADMIN_EMAILS[0];
const URGENT = { ...ANSWERS, signs: ['swelling'] };
const brief = (r) => [r.status, r.json.error ?? 'ok'];
/** Зургийн санд хадгалсан файлын нэр */
const fileOf = (e, photo) => e.formDoc(ID).photos.find((p) => p.id === photo).file;

/** Асуумж нь ирсэн үзлэг: ID = эмч Нэг */
async function sent(o = {}) {
  const e = await consultEnv({ photos: true, ...o });
  await e.register(ID);
  e.fub.pay(ID);
  await e.pass(5 * MIN);
  const ids = [];
  for (const kind of ['skin', 'skin', 'label']) ids.push((await e.upload(ID, photoOf({ fill: 64 + ids.length }), { kind })).json.photo);
  assert.equal((await e.ask('submit', ID, { v: FORM_VERSION, answers: URGENT })).json.form.state, 'sent');
  return Object.assign(e, { ids });
}

test('эмч зөвхөн өөрийнхөө үзлэгийг харна: өөр эмчийнх «алга»-тай ижил; админ бүгдийг; төлөөгүй, цуцлагдсан нь жагсаалтад гарахгүй', async () => {
  const e = await sent();
  await e.register(ID2, { firstName: 'Сараа' }, { doctor: DOC2 });
  await e.register(bid(3));
  let r = await e.see(DOC1_MAIL, 'list');
  assert.deepEqual([r.json.who, r.json.ahead.map((v) => v.id), r.json.past], [{ email: DOC1_MAIL, admin: false }, [ID], []]);
  const { startMs, endMs } = e.fub.rows.get(ID);
  assert.deepEqual(r.json.ahead[0], {
    id: ID, state: 'booked', name: 'Бат Болд', startMs, endMs, doctor: DOC1.name, meet: e.doc(ID).inv.meet, sample: false, doneAt: 0, quiet: false, noForm: false, form: { at: e.clock.t, photos: 3, urgent: true, asked: false, other: false, child: false, oldLink: false },
  });
  assert.deepEqual((await e.see(DOC2_MAIL, 'list')).json.ahead, [], 'төлөгдөөгүй');
  e.fub.pay(ID2);
  await e.pass(5 * MIN);
  assert.deepEqual((await e.see(DOC2_MAIL, 'list')).json.ahead.map((v) => [v.id, v.form]), [[ID2, null]]);
  assert.deepEqual((await e.see(ADMIN, 'list')).json.ahead.map((v) => v.id).sort(), [ID, ID2]);
  // Өөр эмчийн, байхгүй, буруу дугаартай үзлэг: ялгагдахгүй ижил хариу
  for (const id of [ID, bid(9), 'x', undefined, null, { $ne: 1 }]) {
    for (const [action, more] of [['visit', {}], ['photo', { photo: e.ids[0] }], ['ask', { note: 'x' }], ['done', { on: true }]]) {
      assert.deepEqual(brief(await e.see(DOC2_MAIL, action, { id, ...more })), [404, 'not_found'], `${action} ${id}`);
    }
  }
  assert.deepEqual([e.doc(ID).doneAt, e.doc(ID).form.ask], [0, 0]);
  e.fub.set(ID, { status: 'cancelled' });
  await e.pass(20 * MIN);
  assert.deepEqual((await e.see(DOC1_MAIL, 'list')).json.ahead, []);
  e.clock.t = endMs + 10 * MIN;
  r = await e.see(ADMIN, 'list');
  assert.deepEqual(r.json.past.map((v) => v.id), [ID2]);
});

test('үзлэгт өөр хүн, хүүхэд орох; хаяг засахаас өмнөх холбоосоор ирсэн асуумж: эмч, админд нээхээс нь ӨМНӨ тэмдэгтэй, нэр нь үзлэгийн баримтад орохгүй', async () => {
  const CHILD = { ...ANSWERS, who: 'other', whoName: 'Дорж Сараа', age: '7', guardian: 'Дорж Болд', relation: 'father', guardianOk: true };
  const e = await consultEnv({ photos: true });
  const token = {};
  for (const id of [ID, ID2]) { token[id] = await e.register(id); e.fub.pay(id); }
  await e.pass(5 * MIN);
  const fix = (id) => e.post({ action: 'fix-email', id, token: token[id], email: 'zuv@example.org' });
  const fill = async (id, answers, ver) => {
    for (let i = 0; i < 2; i += 1) await e.upload(id, photoOf(), { token: e.link(id, ver) });
    assert.equal((await e.ask('submit', id, { v: FORM_VERSION, answers }, { token: e.link(id, ver) })).json.form.state, 'sent');
  };
  const marks = async (id) => { const { form } = (await e.see(DOC1_MAIL, 'list')).json.ahead.find((v) => v.id === id); return [form.other, form.child, form.oldLink]; };
  const admin = async (id) => (await e.admin.handle({ action: 'visit', id }, { email: ADMIN }, e.now())).body.visit.form.oldLink;
  await fill(ID, CHILD, 1);
  assert.deepEqual([await marks(ID), await admin(ID)], [[true, true, false], false]);
  assert.ok(!JSON.stringify(e.doc(ID)).includes('Сараа') && !JSON.stringify(e.doc(ID)).includes('Дорж'));
  await fix(ID);
  assert.deepEqual([await marks(ID), await admin(ID)], [[true, true, true], true], 'асуумжийг хуучин хаягийн эзэн бөглөсөн байж болно');
  // Хаягаа засаад, шинэ холбоосоор бөглөсөн; 18 хүрсэн өөр хүн
  await fix(ID2);
  await fill(ID2, { ...ANSWERS, who: 'other', whoName: 'Дорж Сараа' }, 2);
  assert.deepEqual([await marks(ID2), await admin(ID2)], [[true, false, false], false]);
});

test('хариулт, зураг: бүрэн мөрүүд, зөвхөн илгээсэн зураг; үйлчлүүлэгчийн и-мэйл, утас эмчид гарахгүй; нээснийг бүртгэнэ', async () => {
  const e = await sent();
  const draft = (await e.upload(ID, photoOf())).json.photo;
  const r = await e.see(DOC1_MAIL, 'visit', { id: ID });
  const { visit } = r.json;
  assert.deepEqual(visit.photos.map((p) => [p.id, p.kind, p.round]), [[e.ids[0], 'skin', 1], [e.ids[1], 'skin', 1], [e.ids[2], 'label', 1]]);
  assert.deepEqual([visit.sentAt, visit.state, visit.ask, visit.can], [e.clock.t, 'booked', null, { ask: true, done: false }]);
  const rows = visit.rows.flatMap((s) => s.rows);
  assert.deepEqual(rows.find((x) => x.q === 'Арьсны асуудлынхаа талаар дэлгэрэнгүй бичнэ үү').a, ['Гарт улаан тууралт гарсан.']);
  assert.deepEqual(rows.filter((x) => x.mark).length, 1);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  for (const s of [GUEST.email, GUEST.phone, DOC1_MAIL, draft, fileOf(e, e.ids[0]), 'log', 'token']) assert.ok(!JSON.stringify(r.json).includes(s), s);
  // Файл: өөрөө л, жинхэнэ байтаараа; илгээгээгүй, өөр үзлэгийн, байхгүй нь 404
  const p = await e.see(DOC1_MAIL, 'photo', { id: ID, photo: e.ids[1] });
  assert.deepEqual([p.status, p.headers.get('content-type'), p.headers.get('cache-control'), p.headers.get('x-content-type-options')], [200, 'image/jpeg', 'private, no-store', 'nosniff']);
  assert.ok(p.bytes.equals(e.photos.files.get(`${ID}/${fileOf(e, e.ids[1])}`)) && p.bytes.equals(photoOf({ fill: 65 })));
  for (const photo of [draft, 'c'.repeat(32), '../x', undefined, { id: e.ids[0] }]) assert.deepEqual(brief(await e.see(DOC1_MAIL, 'photo', { id: ID, photo })), [404, 'not_found']);
  await e.photos.remove(ID, fileOf(e, e.ids[0]));
  assert.deepEqual(brief(await e.see(DOC1_MAIL, 'photo', { id: ID, photo: e.ids[0] })), [404, 'photo_gone']);
  // Бүртгэл: нэг минутад нэг хүн нэг мөр; зөвхөн админд харагдана
  await e.see(DOC1_MAIL, 'visit', { id: ID });
  e.clock.t += 3 * MIN;
  const admin = await e.see(ADMIN, 'visit', { id: ID });
  assert.deepEqual(admin.json.visit.log.map((x) => x.who), [ADMIN, DOC1_MAIL]);
  assert.equal(admin.json.visit.log[0].at, e.clock.t);
});

test('нээснийг бүртгэж чадахгүй бол хариултыг ГАРГАХГҮЙ; асуумж ирээгүй үзлэгт бүртгэл үүсгэхгүй', async () => {
  const e = await sent();
  const real = e.store.logAccess;
  e.store.logAccess = async () => { throw new Error('сан унасан'); };
  const r = await e.see(DOC1_MAIL, 'visit', { id: ID });
  assert.deepEqual([r.status, r.json], [500, { ok: false, error: 'server_error' }]);
  e.store.logAccess = real;
  const w = await consultEnv({ photos: true });
  await w.register(ID);
  w.fub.pay(ID);
  await w.pass(5 * MIN);
  await w.upload(ID, photoOf());
  const { visit } = (await w.see(DOC1_MAIL, 'visit', { id: ID })).json;
  assert.deepEqual([visit.form, visit.rows, visit.photos, visit.can.ask], [null, [], [], false], 'илгээгээгүй зураг, хариулт гарахгүй');
  assert.equal(w.ffs.read(`consult_access_log/${ID}`), null);
});

test('эмч солигдвол: өмнөх эмч тэр дороо харахаа болино, шинэ эмч харна; хаяггүй эмчийн үзлэг хэнд ч нээгдэхгүй', async () => {
  const e = await sent();
  e.fub.set(ID, { doctor: DOC2 });
  await e.pass(20 * MIN);
  assert.deepEqual(brief(await e.see(DOC1_MAIL, 'visit', { id: ID })), [404, 'not_found']);
  assert.equal((await e.see(DOC2_MAIL, 'visit', { id: ID })).json.visit.photos.length, 3);
  e.setSettings({ doctors: [{ ...DOC1, email: DOC1_MAIL }, { ...DOC2, email: '' }] });
  e.clock.t += MIN;
  assert.deepEqual(brief(await e.see(DOC2_MAIL, 'visit', { id: ID })), [403, 'forbidden']);
  assert.deepEqual(brief(await e.see(DOC1_MAIL, 'visit', { id: ID })), [404, 'not_found']);
  assert.equal((await e.see(ADMIN, 'visit', { id: ID })).status, 200);
});

test('зураг дахин хүсэх: тайлбар цэвэрлэгдэж хадгалагдана, захидал ШУУД явна, тайлбар нь захидалд орохгүй; хариулах хүртэл дахин хүсэхгүй', async () => {
  const e = await sent();
  await e.pass(5 * MIN);
  const n = e.g.mails.length;
  e.clock.t += MIN;
  let r = await e.see(DOC1_MAIL, 'ask', { id: ID, note: '  Гэрэл\u202e муу\u0000  байна.\r\n\n\nӨдрийн гэрэлд,   ойроос авна уу. ' });
  assert.deepEqual([r.json.visit.ask, r.json.visit.can.ask, r.json.visit.form.asked], [{ at: e.clock.t, note: 'Гэрэл муу байна.\nӨдрийн гэрэлд, ойроос авна уу.', open: true, mail: 'sent' }, false, true]);
  assert.equal(e.formDoc(ID).ask.by, DOC1_MAIL);
  const mails = e.g.mails.slice(n);
  assert.deepEqual(mails.map((m) => m.to), [GUEST.email]);
  const mail = e.g.mailParts(mails[0].mime);
  assert.ok(mail.subject.startsWith('Зургаа дахин авч илгээнэ үү') && !mail['text/plain'].includes('Гэрэл муу') && !mail['text/html'].includes('Гэрэл муу'));
  assert.ok(mail['text/plain'].includes(`asuumj#${ID}.${e.link(ID)}`));
  assert.deepEqual(brief(await e.see(DOC1_MAIL, 'ask', { id: ID, note: 'дахин' })), [409, 'closed']);
  assert.deepEqual(brief(await e.see(DOC1_MAIL, 'ask', { id: ID, note: 'ө'.repeat(ASK_NOTE_MAX + 1) })), [400, 'too_long']);
  // Үйлчлүүлэгч илгээмэгц дахин хүсэж болно (тайлбаргүй ч)
  e.clock.t += MIN;
  await e.upload(ID, photoOf());
  await e.ask('add', ID);
  r = await e.see(DOC1_MAIL, 'visit', { id: ID });
  assert.deepEqual([r.json.visit.ask.open, r.json.visit.can.ask, r.json.visit.photos.at(-1).round], [false, true, 2]);
  e.clock.t += MIN;
  r = await e.see(DOC1_MAIL, 'ask', { id: ID });
  assert.deepEqual([r.json.visit.ask.note, r.json.visit.ask.open], ['', true]);
  assert.equal(e.g.mails.filter((m) => e.g.mailParts(m.mime).subject.startsWith('Зургаа дахин')).length, 2);
  // Хязгаар
  const got = await e.store.form(ID);
  await e.store.put(ID, { form: { ...got.c.form, round: MAX_ROUNDS, roundAt: e.clock.t + 1 } }, got.updateTime);
  assert.deepEqual(brief(await e.see(DOC1_MAIL, 'ask', { id: ID })), [409, 'closed']);
});

test('зураг дахин хүсэх: Google татгалзсан ч хүсэлт хадгалагдаж, шалгагч захидлыг дараа нь явуулна; зэрэг ирсэн өөрчлөлт алдагдахгүй', async () => {
  const e = await sent();
  await e.pass(5 * MIN);
  const n = e.g.mails.length;
  e.g.failNext.push({ match: (u) => u.includes('gmail'), status: 429, body: { error: { code: 429, status: 'RESOURCE_EXHAUSTED' } } });
  const { visit } = (await e.see(DOC1_MAIL, 'ask', { id: ID, note: 'ойроос' })).json;
  assert.deepEqual([visit.ask.open, visit.ask.mail, visit.can.ask], [true, 'waiting', false], 'захидал нь хараахан яваагүйг эмч мэднэ');
  assert.equal(e.g.mails.length, n);
  await e.pass(5 * MIN);
  assert.equal(e.g.mails.length, n + 1);
  assert.equal((await e.see(DOC1_MAIL, 'visit', { id: ID })).json.visit.ask.mail, 'sent');
  // Эмч дарах мөчид үйлчлүүлэгч зураг нэмсэн
  const m = await sent();
  const real = m.store.putForm;
  let once = false;
  m.store.putForm = async (...a) => { if (!once) { once = true; await m.upload(ID, photoOf()); await m.ask('add', ID); } return real(...a); };
  m.clock.t += MIN;
  await m.see(DOC1_MAIL, 'ask', { id: ID, note: 'ойроос' });
  assert.deepEqual([m.formDoc(ID).photos.length, m.doc(ID).form.round, m.doc(ID).form.photos], [4, 2, 4]);
  m.store.putForm = async () => { throw Object.assign(new Error('x'), { isPrecondition: true }); };
  await m.upload(ID, photoOf(), { handler: m.instance().form });
  assert.ok([409, 503].includes((await m.see(DOC1_MAIL, 'ask', { id: ID })).status));
});

test('зураг дахин хүсэх: хариу ирээгүй бол өдрийн дараа, захидал нь очсон эсэх тодорхойгүй бол шууд дахин хүсэж болно; асуудал нь зөвхөн нууц эрхтэн орчимд бол хэзээ ч', async () => {
  const e = await sent();
  await e.pass(5 * MIN);
  const letters = () => e.g.mails.filter((m) => e.g.mailParts(m.mime).subject.startsWith('Зургаа дахин')).length;
  await e.see(DOC1_MAIL, 'ask', { id: ID, note: 'нэг' });
  const at = e.clock.t;
  await e.pass(ASK_AGAIN_MS - MIN, 30 * MIN);
  assert.deepEqual([brief(await e.see(DOC1_MAIL, 'ask', { id: ID, note: 'хоёр' })), letters()], [[409, 'closed'], 1]);
  e.clock.t = at + ASK_AGAIN_MS;
  const r = await e.see(DOC1_MAIL, 'ask', { id: ID, note: 'хоёр' });
  assert.deepEqual([r.json.visit.ask, letters()], [{ at: e.clock.t, note: 'хоёр', open: true, mail: 'sent' }, 2]);

  const u = await sent();
  await u.pass(5 * MIN);
  for (let i = 0; i < 2; i += 1) u.g.failNext.push({ match: (x) => x.includes('gmail'), throw: Object.assign(new Error('t'), { name: 'TimeoutError' }) });
  let v = (await u.see(DOC1_MAIL, 'ask', { id: ID, note: 'нэг' })).json.visit;
  const note = async () => { const { visit } = (await u.admin.handle({ action: 'visit', id: ID }, {}, u.clock.t)).body; return [visit.flags, visit.notes.photos.state]; };
  assert.deepEqual([v.ask.mail, v.can.ask, ...(await note())], ['sending', false, ['urgent'], 'sending'], 'шалгагч ганц удаа өөрөө давтана');
  await u.pass(20 * MIN);
  assert.equal(u.g.mails.filter((m) => u.g.mailParts(m.mime).subject.startsWith('Зургаа дахин')).length, 0, 'түүнээс олон давтахгүй');
  v = (await u.see(DOC1_MAIL, 'visit', { id: ID })).json.visit;
  assert.deepEqual([v.ask.mail, v.can.ask, ...(await note())], ['unsure', true, ['urgent', 'ask_failed'], 'unsure']);
  v = (await u.see(DOC1_MAIL, 'ask', { id: ID, note: 'хоёр' })).json.visit;
  assert.deepEqual([v.ask.mail, v.can.ask], ['sent', false]);

  // Үйлчлүүлэгч тэмдэглэгээгээ өөрчилж зурагтай илгээсэн ч: зөвхөн нууц эрхтэн орчимд бол онлайнаар зураг хүсэхгүй
  const p = await sent();
  const got = await p.store.form(ID);
  await p.store.putForm(ID, got, { answers: { ...got.doc.answers, where: ['private'] } });
  assert.equal((await p.see(DOC1_MAIL, 'visit', { id: ID })).json.visit.can.ask, false);
  assert.deepEqual(brief(await p.see(DOC1_MAIL, 'ask', { id: ID })), [409, 'closed']);
  assert.equal(p.doc(ID).form.ask, 0);
});

test('хийсэн үзлэгийн захиалгыг дараа нь цуцалсан (төлбөр буцаасан): эмч хариулт, зургийг харсаар; «хийсэн» тэмдгийг авч, зураг хүсэж болохгүй', async () => {
  const e = await sent();
  const { endMs } = e.fub.rows.get(ID);
  e.clock.t = endMs;
  await e.see(DOC1_MAIL, 'done', { id: ID, on: true });
  e.fub.set(ID, { status: 'cancelled', pay: 'refunded' });
  await e.pass(DAY, 30 * MIN);
  const { past } = (await e.see(DOC1_MAIL, 'list')).json;
  assert.deepEqual(past.map((v) => [v.id, v.state, v.doneAt > 0]), [[ID, 'cancelled', true]]);
  const { visit } = (await e.see(DOC1_MAIL, 'visit', { id: ID })).json;
  assert.deepEqual([visit.photos.length, visit.can], [3, { ask: false, done: false }]);
  assert.equal((await e.see(DOC1_MAIL, 'photo', { id: ID, photo: e.ids[0] })).status, 200);
  for (const [action, more] of [['done', { on: false }], ['done', { on: true }], ['ask', { note: 'x' }]]) assert.deepEqual(brief(await e.see(DOC1_MAIL, action, { id: ID, ...more })), [409, 'closed'], action);
  assert.ok(e.doc(ID).doneAt > 0);
});

test('өнгөрсөн үзлэг олон бол хуудсаар: «дараагийн» заагаар ижил цагтай үзлэг алдагдахгүй; буруу зааг = эхний хуудас', async () => {
  const e = await consultEnv({ photos: true });
  const count = DOCTOR_LIST_LIMIT + 7;
  // Хоёр хоёроороо ижил цагт (хоёр эмч зэрэг)
  for (let n = 1; n <= count; n += 1) {
    const { id, ...data } = readConsult(bid(n), { state: 'booked', lastName: 'А', firstName: String(n), doctorId: DOC1.id, startMs: T0 - (n >> 1) * DAY - 20 * MIN, endMs: T0 - (n >> 1) * DAY });
    await e.store.create(id, data);
  }
  // Ирэх үзлэг: зөвхөн эхний хуудсанд. Туршилтын үзлэг эмчийн нэр дээр байсан ч админд л
  for (const [n, sample] of [[count + 1, false], [count + 2, true]]) {
    const { id, ...data } = readConsult(bid(n), { state: 'booked', lastName: 'А', firstName: String(n), doctorId: DOC1.id, startMs: T0 + DAY, endMs: T0 + DAY + 20 * MIN, sample });
    await e.store.create(id, data);
  }
  const first = (await e.see(ADMIN, 'list')).json;
  assert.deepEqual([first.ahead.length, first.past.length, first.next], [2, DOCTOR_LIST_LIMIT, first.past.at(-1).endMs]);
  assert.deepEqual((await e.see(DOC1_MAIL, 'list')).json.ahead.map((v) => v.id), [bid(count + 1)]);
  assert.deepEqual(brief(await e.see(DOC1_MAIL, 'visit', { id: bid(count + 2) })), [404, 'not_found']);
  const second = (await e.see(ADMIN, 'list', { before: first.next })).json;
  assert.deepEqual([second.ahead, second.next, new Set([...first.past, ...second.past].map((v) => v.id)).size], [[], 0, count]);
  assert.ok(second.past.length <= 9 && second.past.every((v) => v.endMs <= first.next));
  for (const before of [-1, 0, '5', 1.5, null, NaN, {}]) assert.equal((await e.see(ADMIN, 'list', { before })).json.past.length, DOCTOR_LIST_LIMIT, String(before));
  assert.deepEqual((await e.see(ADMIN, 'list', { before: 1 })).json.past, []);
  // Бүхэл хуудас нэг цагт таарсан: ижил хуудас руу дахин дуудуулахгүй
  e.store.past = async () => Array.from({ length: DOCTOR_LIST_LIMIT }, (_, n) => ({ c: readConsult(bid(n + 1), { state: 'booked', endMs: 5 }) }));
  assert.deepEqual([(await e.see(ADMIN, 'list')).json.next, (await e.see(ADMIN, 'list', { before: 5 })).json.next], [5, 0]);
});

test('«Үзлэг хийсэн»: эхлэхээс 30 минутын өмнөөс; буцааж болно; давтан дарахад анхны цаг хэвээр', async () => {
  const e = await sent();
  assert.deepEqual(brief(await e.see(DOC1_MAIL, 'done', { id: ID, on: true })), [409, 'closed']);
  e.clock.t = e.fub.rows.get(ID).startMs - 30 * MIN;
  let r = await e.see(DOC1_MAIL, 'done', { id: ID, on: true });
  const at = e.clock.t;
  assert.deepEqual([r.json.visit.doneAt, r.json.visit.can.done], [at, true]);
  e.clock.t += HOUR;
  r = await e.see(ADMIN, 'done', { id: ID, on: true });
  assert.equal(r.json.visit.doneAt, at);
  r = await e.see(DOC1_MAIL, 'done', { id: ID, on: false });
  assert.equal(r.json.visit.doneAt, 0);
  // «Хийсэн» гэж тэмдэглэсний дараа UB Beauty-д өөр өдөр рүү зөөсөн: шинэ цагийн үзлэг хараахан болоогүй
  await e.see(DOC1_MAIL, 'done', { id: ID, on: true });
  const { startMs } = e.fub.rows.get(ID);
  const move = async (ms) => { e.fub.set(ID, { startMs: startMs + ms, endMs: startMs + ms + 20 * MIN }); await e.pass(30 * MIN); return e.doc(ID).doneAt > 0; };
  assert.deepEqual([await move(10 * MIN), await move(48 * HOUR)], [true, false]);
});

// ── Нэвтрэлт: жинхэнэ шалгагч (deps.verifyIdToken өгөөгүй) ───────────────────

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = publicKey.export({ type: 'spki', format: 'pem' });
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function jwt(email, over = {}, at = T0) {
  const t = Math.floor(at / 1000);
  const p = `${b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' })}.${b64({
    aud: 'skinaid-mn', iss: 'https://securetoken.google.com/skinaid-mn', sub: 'uid-1', iat: t - 60, exp: t + 3000, auth_time: t - 600, email, email_verified: true,
    firebase: { sign_in_provider: 'google.com' }, ...over,
  })}`;
  return `${p}.${sign('RSA-SHA256', Buffer.from(p), privateKey).toString('base64url')}`;
}
/** Жинхэнэ шалгагчтай хаяг: сертификатыг хуурамч fetch-ээр өгнө */
function real(e, { certsFail = false } = {}) {
  const fetchImpl = async () => (certsFail ? new Response('no', { status: 500 }) : new Response(JSON.stringify({ k1: PEM }), { status: 200, headers: { 'Cache-Control': 'public, max-age=3600' } }));
  const handler = createDoctorHandler({ store: e.store, runner: e.runner, photos: e.photos, ready: () => true, fetchImpl, now: e.now, log: (m) => e.logs.push(m) });
  return async (token, body, over = {}) => {
    const res = await handler(new Request('https://www.skinaid.mn/api/consult-doctor', {
      method: 'POST', headers: { Origin: 'https://www.skinaid.mn', 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...over.headers }, body: over.raw ?? JSON.stringify(body),
    }));
    return { status: res.status, json: await res.json() };
  };
}

test('нэвтрэлт: бүртгэсэн эмч ба админ л; Gmail-ийн цэг, «+», том үсэг ялгаагүй; баталгаажаагүй, өөр хүн, хуурамч, хугацаа дууссан token татгалзана', async () => {
  const e = await sent({ settings: { doctors: [{ ...DOC1, email: 'emch.neg@gmail.com' }, { ...DOC2, email: DOC2_MAIL }] } });
  const see = real(e);
  const ids = async (email, over) => { const r = await see(jwt(email, over, e.clock.t), { action: 'list' }); return r.json.ok ? r.json.ahead.map((v) => v.id) : [r.status, r.json.error]; };
  for (const email of ['emch.neg@gmail.com', 'emchneg@gmail.com', 'e.m.c.h.neg@googlemail.com', 'Emch.Neg@gmail.com', 'emchneg+meet@gmail.com']) assert.deepEqual(await ids(email), [ID], email);
  assert.deepEqual(await ids(ADMIN), [ID]);
  assert.deepEqual(await ids(DOC2_MAIL), []);
  // Цэгийн дүрэм зөвхөн Gmail-д: өөр үйлчилгээнд цэгтэй, цэггүй нь өөр хүн
  for (const email of ['emchhoyor@example.org', 'emch.neg@example.org', 'emchneg@gmail.com.evil.example', 'hun@example.com', `${ADMIN}.evil.example`, '']) assert.deepEqual(await ids(email), [403, 'forbidden'], email);
  assert.deepEqual(await ids('emch.neg@gmail.com', { email_verified: false }), [403, 'forbidden']);
  assert.deepEqual(await ids('emch.neg@gmail.com', { firebase: { sign_in_provider: 'password' } }), [403, 'forbidden']);
  for (const over of [{ aud: 'other' }, { exp: Math.floor(e.clock.t / 1000) - 600 }, { iss: 'https://securetoken.google.com/other' }]) assert.deepEqual(await ids('emch.neg@gmail.com', over), [401, 'unauthorized']);
  for (const token of ['', 'x.y.z', `${jwt(ADMIN, {}, e.clock.t).slice(0, -6)}AAAAAA`]) assert.deepEqual(brief(await see(token, { action: 'list' })), [401, 'unauthorized']);
  // Сертификат татагдсангүй: «эрхгүй» биш, манай талын саатал
  assert.deepEqual(brief(await real(e, { certsFail: true })(jwt(ADMIN, {}, e.clock.t), { action: 'list' })), [503, 'auth_unavailable']);
  // Логт хаяг алга
  assert.ok(e.logs.length > 5 && e.logs.every((m) => /^\[consult\] эмч: нэвтрэлт татгалзсан \([a-z_]+\)$/.test(m)), e.logs.join('\n'));
  // Админы бусад хаягийн шалгагч өөрчлөгдөөгүй: `allow` өгөөгүй бол зөвхөн ADMIN_EMAILS
  const strict = createTokenVerifier({ fetchImpl: async () => new Response(JSON.stringify({ k1: PEM }), { status: 200 }), now: e.now });
  assert.equal((await strict(jwt(ADMIN, {}, e.clock.t))).email, ADMIN);
  await assert.rejects(strict(jwt('emch.neg@gmail.com', {}, e.clock.t)), (x) => x.code === 'not_admin');
});

test('хамгаалалтын дараалал: гадны сайт → төрөл → бэлэн эсэх → нэвтрэлт → хэмжээ → JSON; татгалзсан хүсэлт сан руу хүрэхгүй', async () => {
  const e = await sent();
  e.ffs.calls.length = 0;
  e.photos.calls.length = 0;
  const see = real(e);
  assert.deepEqual(brief(await see('', {}, { headers: { Origin: 'https://evil.example', 'Content-Type': 'x/y' } })), [403, 'origin']);
  assert.deepEqual(brief(await see('', {}, { headers: { 'Content-Type': 'text/plain' } })), [415, 'content_type']);
  assert.deepEqual(brief(await see('', {}, { raw: 'x'.repeat(DOCTOR_MAX_BODY + 1) })), [401, 'unauthorized'], 'бие нь нэвтрэлтээс ХОЙШ уншигдана');
  assert.equal(e.ffs.calls.length + e.photos.calls.length, 0);
  const token = jwt(ADMIN, {}, e.clock.t);
  assert.deepEqual(brief(await see(token, {}, { raw: 'x'.repeat(DOCTOR_MAX_BODY + 1) })), [413, 'too_large']);
  assert.deepEqual(brief(await see(token, {}, { raw: '{' })), [400, 'bad_json']);
  assert.deepEqual(brief(await see(token, { action: 'erase' })), [400, 'bad_request']);
  e.photos.state.on = false;
  assert.deepEqual(brief(await e.see(ADMIN, 'list')), [503, 'not_ready']);
  e.photos.state.on = true;
  // Дотоод алдаа: тогтмол бичвэр, код
  e.photos.state.fail = new Error(`visits/${ID}/нууц`);
  e.logs.length = 0;
  assert.deepEqual(brief(await e.see(DOC1_MAIL, 'photo', { id: ID, photo: e.ids[0] })), [500, 'server_error']);
  assert.deepEqual(e.logs, ['[consult] эмч: хүсэлт амжилтгүй (Error)']);
});

test('устгасны дараа: эмч хуучин хариулт, зургийг харахгүй', async () => {
  const e = await sent();
  await e.admin.handle({ action: 'visit-erase', id: ID, how: 'form' }, { email: ADMIN }, e.clock.t);
  const { visit } = (await e.see(DOC1_MAIL, 'visit', { id: ID })).json;
  assert.deepEqual([visit.form, visit.rows, visit.photos], [null, [], []]);
  assert.deepEqual(brief(await e.see(DOC1_MAIL, 'photo', { id: ID, photo: e.ids[0] })), [404, 'not_found']);
  await e.pass(2 * DAY + HOUR, 6 * HOUR);
});
