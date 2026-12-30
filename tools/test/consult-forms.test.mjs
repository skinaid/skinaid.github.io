// «Онлайн үзлэг»-ийн АСУУМЖ, зураг хүлээж авах тал (api/_lib/consult/form-api.js, forms.js, store.js): хувийн холбоосын эрх, зургийн зам,
// илгээлт, нэмэлт зураг, зэрэг ирсэн хүсэлтүүд, хязгаар, устгах хугацаа. Сервер бүхэлдээ жинхэнэ код (_consult-env.mjs), сан, зургийн сан
// хуурамч. Сүлжээгүй. Бүх нэр, хариулт ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { FORM_VERSION, PHOTO, PRIVACY, TEXT_MAX, QUESTIONS } from '../../assets/js/consult-form-schema.js';
import { encodeFields } from '../../api/_lib/firestore.js';
import { ASK_AGAIN_MS, canAsk, KEEP_CLOSED_MS, KEEP_UNPAID_MS, KEEP_UNSURE_MS, KEEP_VISIT_MS, readConsult } from '../../api/_lib/consult/flow.js';
import { createFormHandler, FORM_DAY_MAX, FORM_MAX_BODY } from '../../api/_lib/consult/form-api.js';
import {
  ASK_LATE_MS, canFinish, eraseAt, erased, fileName, formOpen, held, hushed, keeps, KEEP_CANCELLED_MS, KEEP_DRAFT_MS, MAX_DROPPED, MAX_PHOTOS, MAX_ROUNDS, MAX_UPLOADS, onlySpare, OPEN_AFTER_MS,
  OPEN_ASKED_MS, readForm, readFormDoc, room,
} from '../../api/_lib/consult/forms.js';
import { customerToken, draftKey, formToken, readFormToken } from '../../api/_lib/consult/tokens.js';
import { ANSWERS, bid, consultEnv, DAY, DOC1, DOC1_MAIL, GUEST, HOUR, MIN, photoOf, T0, TOKEN_KEY } from './_consult-env.mjs';

const ID = bid(1);
/** Төлбөр нь орж, урилга явсан үзлэг (асуумж нээлттэй) */
async function booked(o = {}, booking = {}) {
  const e = await consultEnv({ photos: true, ...o });
  const token = await e.register(ID, {}, booking);
  e.fub.pay(ID);
  await e.pass(5 * MIN);
  return Object.assign(e, { token });
}
const twoPhotos = async (e) => { const a = await e.upload(ID, photoOf()); const b = await e.upload(ID, photoOf({ w: 900, h: 1200 })); return [a.json.photo, b.json.photo]; };
const submit = (e, answers = ANSWERS, o) => e.ask('submit', ID, { v: FORM_VERSION, answers }, o);
const brief = (r) => [r.status, r.json.error ?? 'ok'];
/** Зургийн дугаарууд → файлын нэрс (зургийн санд юу байгааг тулгахад) */
const files = (e, ...ids) => ids.map((id) => e.formDoc(ID).photos.find((p) => p.id === id).file).sort();
/** Хоёр хүсэлтийг бодитоор давхцуулна: эхнийх нь санд бичихийн яг өмнө `other()` ажиллана */
function during(e, other) {
  const real = e.store.putForm;
  let once = false;
  e.store.putForm = async (...a) => { if (!once) { once = true; await other(); } return real(...a); };
}

test('бүтэн зам: нээх → хоёр зураг → илгээх; хариулт эмчийн баримтад, үзлэгт зөвхөн товч байдал; дараа нь хариулт, зургийг буцааж өгөхгүй', async () => {
  const e = await booked();
  let r = await e.ask('open', ID);
  const { startMs, endMs } = e.fub.rows.get(ID);
  assert.deepEqual(r.json, {
    ok: true, version: FORM_VERSION, draft: draftKey(TOKEN_KEY, ID),
    form: { state: 'open', open: true, why: '', startMs, endMs, passed: false, doctor: DOC1.name, sample: false, photos: [], room: { skin: 10, label: 4 }, sent: null, ask: null },
  });
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const dirty = photoOf({ meta: [Buffer.concat([Buffer.from([0xff, 0xe1, 0, 14]), Buffer.from('Exif\0\0GPS123')])] });
  const [a, b] = [await e.upload(ID, dirty), await e.upload(ID, photoOf({ w: 700, h: 2400 }))];
  assert.match(a.json.photo, /^[0-9a-f]{32}$/);
  assert.deepEqual([a.status, a.json.room, b.json.room], [200, { skin: 9, label: 4 }, { skin: 8, label: 4 }]);
  const [file] = files(e, a.json.photo);
  assert.match(file, /^0-[0-9a-f]{32}$/);
  assert.ok(!file.includes(a.json.photo), 'хуудасны мэддэг дугаараас файлын нэрийг таахгүй');
  assert.ok(!e.photos.files.get(`${ID}/${file}`).includes(Buffer.from('GPS123')), 'байршлын мэдээлэл санд орохгүй');
  assert.deepEqual([e.doc(ID).form.state, e.doc(ID).form.used], ['draft', true]);
  r = await e.ask('open', ID);
  assert.deepEqual(r.json.form.photos, [{ id: a.json.photo, kind: 'skin' }, { id: b.json.photo, kind: 'skin' }], 'хуудсаа дахин нээхэд оруулсан зургаа тоолно');
  e.clock.t += MIN;
  const at = e.clock.t;
  r = await submit(e);
  assert.deepEqual([r.json.form.state, r.json.form.sent, r.json.form.photos], ['sent', { at, photos: 2 }, []]);
  const doc = e.formDoc(ID);
  assert.deepEqual([doc.version, doc.sentAt, doc.answers.age, doc.photos.map((p) => [p.round, p.w, p.h])], [FORM_VERSION, at, 34, [[1, 1200, 900], [1, 700, 2400]]]);
  assert.deepEqual(doc.rows.flatMap((s) => s.rows).find((x) => x.q === 'Үзлэгт хэн орох вэ?'), { q: 'Үзлэгт хэн орох вэ?', a: ['Цаг захиалсан хүн өөрөө'], mark: false });
  const brief0 = e.doc(ID).form;
  assert.deepEqual(brief0, { ...brief0, state: 'sent', at, urgent: false, photos: 2, round: 1, roundAt: at, ask: 0, ver: 1, used: true });
  // Үзлэгийн баримтад эрүүл мэндийн мэдээлэл алга
  assert.ok(!JSON.stringify(e.doc(ID)).includes('тууралт'));
  for (const res of [r, await e.ask('open', ID), await submit(e, { ...ANSWERS, story: 'өөр' })]) {
    const text = JSON.stringify(res.json);
    for (const s of ['тууралт', 'улаан', GUEST.email, GUEST.firstName, GUEST.phone, a.json.photo, file, 'answers', 'rows', 'urgent', 'meet']) assert.ok(!text.includes(s), s);
  }
  assert.equal(e.formDoc(ID).answers.story, ANSWERS.story, 'хоёр дахь илгээлт эхнийхийг дарахгүй');
  assert.deepEqual(e.logs, []);
});

test('өдрийн хязгаар: нэг холбоосоор өдөрт FORM_DAY_MAX хүсэлт — өдөржин асууж сангийн үнэгүй уншилтыг дуусгахгүй; хуучин холбоостой хүн шинэ холбоосын эзнийг хаахгүй; маргааш нь сэргэнэ', async () => {
  const e = await booked();
  const refused = async () => { const n = e.ffs.calls.length; const all = [brief(await e.ask('open', ID)), brief(await submit(e)), brief(await e.upload(ID, photoOf()))]; return [all, e.ffs.calls.length - n]; };
  let ok = 0;
  while (ok <= FORM_DAY_MAX && (await e.ask('open', ID)).status === 200) ok += 1;
  assert.equal(ok, FORM_DAY_MAX);
  assert.deepEqual(await refused(), [[[429, 'busy'], [429, 'busy'], [429, 'busy']], 0]);
  // Буруу түлхүүр тоологдохгүй: холбоосгүй хүн бусдыг хааж чадахгүй
  await e.register(bid(2), { email: 'hoyor@example.com' });
  e.fub.pay(bid(2));
  await e.pass(5 * MIN);
  for (let i = 0; i < FORM_DAY_MAX + 5; i += 1) assert.equal((await e.ask('open', bid(2), {}, { token: 'x' })).status, 403);
  assert.equal((await e.ask('open', bid(2))).status, 200);
  // Хаягаа зассан хүн шинэ холбоосоор орно
  assert.equal((await e.post({ action: 'fix-email', id: ID, token: e.token, email: 'shine@example.com' })).json.ok, true);
  const { ver } = e.doc(ID).form;
  assert.deepEqual([ver, (await e.ask('open', ID, {}, { token: e.link(ID, ver) })).status], [2, 200]);
  e.clock.t += DAY;
  assert.deepEqual(brief(await e.ask('open', ID)), [403, 'old_link'], 'хуучин холбоос');
  assert.equal((await e.ask('open', ID, {}, { token: e.link(ID, ver) })).status, 200);
});

test('эрх: зөвхөн энэ үзлэгийн асуумжийн түлхүүр; өөр үзлэг, захиалгын түлхүүр, хуучин хувилбар, гадны сайт, буруу төрөл — сан руу хүрэхээс ӨМНӨ татгалзана', async () => {
  const e = await booked();
  e.ffs.calls.length = 0;
  const bad = [undefined, null, '', 7, {}, 'x', e.link(bid(2)), formToken('z'.repeat(40), ID, 1), customerToken(TOKEN_KEY, ID, 1), `${e.link(ID)}x`, `2${e.link(ID).slice(1)}`];
  for (const token of bad) {
    // undefined = түлхүүргүй хүсэлт
    const r = await e.ask('open', ID, { token }, { token: null });
    assert.deepEqual(brief(r), [403, 'bad_token'], String(token));
  }
  for (const token of ['', 'x', e.link(bid(2))]) assert.deepEqual(brief(await e.upload(ID, photoOf(), { token })), [403, 'bad_token']);
  assert.deepEqual(brief(await e.ask('open', 'x', {}, { token: e.link(ID) })), [403, 'bad_token']);
  assert.deepEqual(brief(await e.ask('open', ID, {}, { headers: { Origin: 'https://evil.example' } })), [403, 'origin']);
  assert.deepEqual(brief(await e.ask('open', ID, {}, { headers: { 'Content-Type': 'text/plain' } })), [415, 'content_type']);
  assert.deepEqual(brief(await e.upload(ID, photoOf(), { headers: { 'Content-Type': 'image/png' } })), [415, 'content_type']);
  assert.deepEqual(brief(await e.ask('open', ID, { x: 'a'.repeat(FORM_MAX_BODY) })), [413, 'too_large']);
  assert.deepEqual(brief(await e.ask('drop', ID)), [400, 'bad_request']);
  assert.deepEqual(brief(await e.upload(ID, photoOf(), { kind: 'face' })), [400, 'bad_request']);
  for (const photo of ['', '1', 'A'.repeat(32), `${'a'.repeat(32)}/..`]) assert.deepEqual(brief(await e.upload(ID, photoOf(), { photo })), [400, 'bad_request'], photo);
  assert.equal(e.ffs.calls.length + e.photos.calls.length, 0, 'сан, зургийн санд нэг ч хүсэлт яваагүй');
  // Байхгүй үзлэг (гарын үсэг зөв ч)
  assert.deepEqual(brief(await e.ask('open', bid(9))), [404, 'not_found']);
  // Зургийн сан холбоогүй бол асуумж бүхэлдээ хаалттай
  e.photos.state.on = false;
  assert.deepEqual(brief(await e.ask('open', ID)), [503, 'not_ready']);
  assert.equal(readFormToken(TOKEN_KEY, ID, e.link(ID, 9999)), 9999);
});

test('и-мэйлээ зассан: буруу хаягт очсон хуучин холбоос тэр дороо хүчингүй, шинэ нь ажиллана; оруулсан зураг хэвээр', async () => {
  const e = await booked();
  await twoPhotos(e);
  await e.post({ action: 'fix-email', id: ID, token: e.token, email: 'zov@example.com' });
  assert.equal(e.doc(ID).form.ver, 2);
  assert.deepEqual(brief(await e.ask('open', ID)), [403, 'old_link']);
  assert.deepEqual(brief(await submit(e)), [403, 'old_link']);
  assert.deepEqual(brief(await e.upload(ID, photoOf())), [403, 'old_link']);
  const link = e.link(ID, 2);
  assert.equal((await e.ask('open', ID, {}, { token: link })).json.form.photos.length, 2);
  assert.equal((await submit(e, ANSWERS, { token: link })).json.form.state, 'sent');
});

test('зураг: том, жижиг, зураг биш, хэт олон, буруу үед авахгүй; татгалзсан, бүртгэгдээгүй файл санд үлдэхгүй', async () => {
  const e = await booked();
  assert.deepEqual(brief(await e.upload(ID, Buffer.from('<html>'))), [400, 'bad_photo']);
  assert.deepEqual(brief(await e.upload(ID, photoOf({ w: PHOTO.minSide - 1, h: 900 }))), [400, 'bad_photo']);
  assert.deepEqual(brief(await e.upload(ID, photoOf({ w: PHOTO.side + 1, h: 900 }))), [400, 'bad_photo']);
  assert.deepEqual(brief(await e.upload(ID, photoOf({ fill: PHOTO.bytes }))), [413, 'too_large']);
  assert.deepEqual(brief(await e.upload(ID, Buffer.alloc(0))), [400, 'bad_photo']);
  assert.equal(e.photos.files.size, 0);
  assert.equal(e.doc(ID).form.used, true, 'санд юм орж болзошгүйг файлыг уншихаас ӨМНӨ тэмдэглэсэн');
  for (let i = 0; i < PHOTO.max.label; i += 1) assert.equal((await e.upload(ID, photoOf(), { kind: 'label' })).status, 200);
  assert.deepEqual(brief(await e.upload(ID, photoOf(), { kind: 'label' })), [429, 'too_many']);
  assert.equal((await e.upload(ID, photoOf())).json.room.skin, 9, 'шошгоны хязгаар арьсны зургийг хаахгүй');
  assert.equal(e.photos.files.size, 5);
  // Сан унасан: 500, бүртгэлгүй; дахин оролдоход хэвийн
  e.photos.state.fail = new Error('visits/нууц зам');
  assert.deepEqual(brief(await e.upload(ID, photoOf())), [500, 'server_error']);
  e.photos.state.fail = null;
  assert.equal(e.formDoc(ID).photos.length, 5);
  assert.deepEqual(e.logs, ['[consult] асуумж: хүсэлт амжилтгүй (Error)'], 'логт зам, дугаар алга');
  // Хадгалсны дараа үзлэг цуцлагдсан: файлыг буцааж устгана
  const put = e.photos.put;
  e.photos.put = async (...a) => { await put(...a); const got = await e.store.get(ID); await e.store.put(ID, { state: 'cancelled', cancelledAt: e.clock.t }, got.updateTime); };
  assert.deepEqual(brief(await e.upload(ID, photoOf())), [409, 'closed']);
  assert.equal(e.photos.files.size, 5);
});

test('устгах: илгээгээгүй зургаа файлтай нь; өөрийнх биш, байхгүй, илгээсэн зурагт хүрэхгүй', async () => {
  const e = await booked();
  const [a, b] = await twoPhotos(e);
  let r = await e.ask('remove', ID, { photo: a });
  assert.deepEqual([r.json.ok, r.json.room.skin, e.photos.of(ID)], [true, 9, files(e, b)]);
  r = await e.ask('remove', ID, { photo: a });
  assert.deepEqual([r.json.ok, r.json.room.skin], [true, 9], 'хариу нь алдагдсан давталт');
  for (const photo of ['x', undefined, { id: b }]) assert.deepEqual(brief(await e.ask('remove', ID, { photo })), [400, 'bad_request']);
  assert.equal((await e.ask('remove', ID, { photo: 'c'.repeat(32) })).json.ok, true);
  assert.deepEqual(e.photos.of(ID), files(e, b));
  await e.upload(ID, photoOf());
  assert.equal((await submit(e)).json.form.state, 'sent');
  await e.ask('remove', ID, { photo: b });
  assert.deepEqual([e.photos.of(ID).length, e.formDoc(ID).dropped.includes(b)], [2, false], 'эмчид очсон зургийг холбоосоор устгаж болохгүй');
  // Бүртгэлийн сан унасан: юу ч хасагдаагүй, файл нь хэвээр — хуудас зургийг буцааж харуулна, илгээвэл бүтэн очно
  const c = (await e.upload(ID, photoOf())).json.photo;
  const real = e.store.putForm;
  e.store.putForm = async () => { e.store.putForm = real; throw new Error('сан унасан'); };
  assert.equal((await e.ask('remove', ID, { photo: c })).status, 500);
  assert.deepEqual([e.formDoc(ID).photos.length, e.photos.of(ID).length], [3, 3]);
  // Зургийн сан унасан: жагсаалтаас хасагдсан тул эмчид очихгүй; файл нь үзлэгийн дараах цэвэрлэгээнд устна
  e.logs.length = 0;
  e.photos.state.fail = new Error('visits/нууц зам');
  assert.deepEqual(brief(await e.ask('remove', ID, { photo: c })), [200, 'ok']);
  e.photos.state.fail = null;
  assert.deepEqual([e.formDoc(ID).photos.length, e.photos.of(ID).length, e.logs], [2, 3, ['[consult] зураг устгаж чадсангүй (Error)']]);
  await e.pass(e.fub.rows.get(ID).endMs + 4 * DAY - e.clock.t, 6 * HOUR);
  assert.deepEqual(e.photos.of(ID), e.listed(ID));
});

test('оруулж байхдаа хассан зураг хожуу ирсэн ч орохгүй: жагсаалт, санд ч үгүй; дугаарыг нь санасан тэмдэг хязгаартай', async () => {
  const e = await booked();
  // Асуумжийн баримт хараахан алга байхад, замдаа байгаа зургийг хассан
  const x = '1'.repeat(32);
  assert.deepEqual((await e.ask('remove', ID, { photo: x })).json, { ok: true, room: { skin: 10, label: 4 } });
  assert.deepEqual([e.formDoc(ID).dropped, e.doc(ID).form.state, e.doc(ID).form.used], [[x], '', false], 'үзлэгийн товч байдал хөндөгдөөгүй');
  assert.deepEqual([brief(await e.upload(ID, photoOf(), { photo: x })), e.photos.calls.length], [[409, 'dropped'], 0], 'файлыг нь уншихаас өмнө');
  // Файл нь хадгалагдаж байх зуур хассан
  const y = '2'.repeat(32);
  during(e, async () => { assert.equal((await e.ask('remove', ID, { photo: y })).status, 200); });
  assert.deepEqual([brief(await e.upload(ID, photoOf(), { photo: y })), e.photos.files.size, e.formDoc(ID).photos], [[409, 'dropped'], 0, []]);
  // Орсны дараа хассан, өмнөх оролдлого нь хожуу ирсэн
  const z = (await e.upload(ID, photoOf())).json.photo;
  await e.ask('remove', ID, { photo: z });
  assert.deepEqual([brief(await e.upload(ID, photoOf(), { photo: z })), e.photos.files.size], [[409, 'dropped'], 0]);
  await twoPhotos(e);
  for (let i = 0; i < MAX_DROPPED + 5; i += 1) await e.ask('remove', ID, { photo: String(i).padStart(32, '0') });
  assert.deepEqual([e.formDoc(ID).dropped.length, e.formDoc(ID).dropped.includes(x), e.formDoc(ID).dropped.at(-1)], [MAX_DROPPED, false, String(MAX_DROPPED + 4).padStart(32, '0')]);
  assert.equal((await submit(e)).json.form.sent.photos, 2);
  // Хаагдсан үзлэгт юу ч бичихгүй
  const c = await consultEnv({ photos: true });
  await c.register(ID);
  assert.deepEqual([brief(await c.ask('remove', ID, { photo: x })), c.formDoc(ID)], [[200, 'ok'], null]);
});

test('сүлжээ тасарч дахин илгээсэн зураг нэг л удаа бүртгэгдэнэ: дараалсан, зэрэг ирсэн, файл нь хадгалагдаад бүртгэгдээгүй үлдсэн', async () => {
  const e = await booked();
  const photo = 'a'.repeat(32);
  const first = await e.upload(ID, photoOf(), { photo });
  assert.deepEqual(first.json, { ok: true, photo, room: { skin: 9, label: 4 } });
  const puts = () => e.photos.calls.filter((c) => c.name === 'put').length;
  assert.deepEqual([(await e.upload(ID, photoOf(), { photo })).json, puts()], [first.json, 1], 'аль хэдийн орсон зургийг дахин хадгалахгүй');
  assert.deepEqual([e.formDoc(ID).photos.length, e.formDoc(ID).uploads], [1, 1]);
  // Эхний хүсэлт нь бүртгэж байх зуур хуудас дахин илгээсэн: хоёул «орсон» гэнэ, файл нь үлдэнэ
  const twin = 'b'.repeat(32);
  let other;
  during(e, async () => { other = await e.upload(ID, photoOf(), { photo: twin }); });
  const r = await e.upload(ID, photoOf(), { photo: twin });
  assert.deepEqual([r.status, other.status, e.formDoc(ID).photos.map((p) => p.id), e.photos.files.size], [200, 200, [photo, twin], 2]);
  assert.deepEqual(e.photos.of(ID), e.listed(ID), 'хоёр оролдлогын илүү файл үлдээгүй, бүртгэгдсэн нь байгаа');
  // Өөр хүсэлт нь бүртгэсэн зургийн файлыг бүтэлгүйтсэн хүсэлт устгахгүй
  const third = 'c'.repeat(32);
  const real = e.store.putForm;
  e.store.putForm = async (...a) => { e.store.putForm = real; await e.upload(ID, photoOf(), { photo: third }); throw new Error('сан унасан'); };
  assert.equal((await e.upload(ID, photoOf(), { photo: third })).status, 500);
  assert.ok(files(e, third).every((f) => e.photos.of(ID).includes(f)));
  // Бүртгэл нь орсон ч хариу нь тасарсан: файл нь үлдэнэ, дахин илгээхэд «орсон» гэнэ
  const cut = 'e'.repeat(32);
  e.store.putForm = async (...a) => { e.store.putForm = real; await real(...a); throw new Error('хариу тасарсан'); };
  assert.equal((await e.upload(ID, photoOf(), { photo: cut })).status, 500);
  const n = puts();
  assert.deepEqual([(await e.upload(ID, photoOf(), { photo: cut })).status, puts()], [200, n]);
  assert.ok(files(e, cut).every((f) => e.photos.of(ID).includes(f)));
  // Үйлчлүүлэгч хооронд нь зургаа сольсон ч (өөр файл) нэг дугаарт нэг л зураг: түрүүлж бүртгэгдсэн нь, файл нь өөрийнхөөрөө
  const same = 'd'.repeat(32);
  during(e, async () => { await e.upload(ID, photoOf({ fill: 500 }), { photo: same }); });
  assert.equal((await e.upload(ID, photoOf({ fill: 90 }), { photo: same })).status, 200);
  assert.equal(e.photos.files.get(`${ID}/${files(e, same)[0]}`).length, photoOf({ fill: 500 }).length);
});

test('хуудсанд харагдаж байгаа зураг л илгээгдэнэ: хассан боловч замдаа байсан зураг эмчид очихгүй, хугацаандаа устна; санд алга болсон зургийг хуудас мэднэ', async () => {
  const e = await booked();
  const [a, b] = await twoPhotos(e);
  const hidden = (await e.upload(ID, photoOf())).json.photo;
  const send = (photos) => e.ask('submit', ID, { v: FORM_VERSION, answers: ANSWERS, photos });
  // Нэрлээгүй зураг тоонд орохгүй
  for (const photos of [undefined, null, 'x', [], [a], [a, a]]) assert.deepEqual(brief(await send(photos)), [422, 'photos'], String(photos));
  // Хуудас санд байхгүй зургийг харуулж байвал: одоогийн байдлыг нь өгнө
  const gone = await send([a, b, 'f'.repeat(32)]);
  assert.deepEqual([gone.status, gone.json.text.includes('хадгалагдаагүй'), gone.json.form.photos.map((p) => p.id)], [422, true, [a, b, hidden]]);
  assert.equal(e.doc(ID).form.state, 'draft');
  const r = await send([a, b]);
  assert.deepEqual([r.json.form.state, r.json.form.sent.photos, r.json.form.photos], ['sent', 2, [{ id: hidden, kind: 'skin' }]]);
  assert.deepEqual([e.doc(ID).form.photos, e.doc(ID).form.tidy], [2, false]);
  const seen = (await e.see(DOC1_MAIL, 'visit', { id: ID })).json.visit;
  assert.deepEqual(seen.photos.map((p) => p.id), [a, b], 'илгээгээгүй зураг эмчид харагдахгүй');
  assert.equal((await e.see(DOC1_MAIL, 'photo', { id: ID, photo: hidden })).status, 404);
  // Нэмэлт: хариу нь алдагдсан давталт, нэрлээгүй зураг
  const c = (await e.upload(ID, photoOf())).json.photo;
  assert.equal((await e.ask('add', ID, { photos: [c] })).json.form.sent.photos, 3);
  const round = e.doc(ID).form;
  assert.equal((await e.ask('add', ID, { photos: [c] })).json.form.sent.photos, 3);
  assert.deepEqual(e.doc(ID).form, round, 'давталт шинэ илгээлт болохгүй');
  assert.deepEqual(brief(await e.ask('add', ID, { photos: ['f'.repeat(32)] })), [422, 'photos']);
  // Үзлэгээс 3 хоногийн дараа илгээгээгүй нь л устна
  const { endMs } = e.fub.rows.get(ID);
  await e.pass(endMs + KEEP_DRAFT_MS - e.clock.t - 2 * HOUR, 6 * HOUR);
  assert.equal(e.photos.files.size, 4);
  e.photos.state.fail = new Error('x');
  const tries = () => e.photos.calls.filter((x) => x.name === 'removeAll').length;
  await e.pass(20 * HOUR, 5 * MIN);
  assert.deepEqual([e.photos.files.size, e.formDoc(ID).photos.map((p) => p.id), e.doc(ID).form.tidy, e.doc(ID).left > 0], [4, [a, b, c], true, true], 'жагсаалтаас нь тэр дороо хасна');
  assert.ok(tries() > 10 && tries() <= 20, `цагаас олон удаа оролдохгүй (${tries()})`);
  await e.pass(4 * DAY, HOUR);
  assert.ok(tries() <= 32, `нэг хоногоос хойш өдөрт нэг удаа: сан удаан тасарсан ч шалгагчийн ээлжийг эзлэхгүй (${tries()})`);
  assert.deepEqual((await e.admin.handle({ action: 'visit', id: ID }, {}, e.clock.t)).body.visit.flags, ['wipe_late']);
  e.photos.state.fail = null;
  await e.pass(DAY + HOUR, 5 * MIN);
  assert.deepEqual([e.photos.of(ID), e.listed(ID).length, e.doc(ID).form.tidy, e.doc(ID).form.state, e.doc(ID).left], [e.listed(ID), 3, true, 'sent', 0]);
  const done = tries();
  await e.pass(30 * DAY, 12 * HOUR);
  assert.equal(tries(), done, 'дууссаны дараа дахин цэвэрлэхгүй');
  assert.equal(e.formDoc(ID).answers.story, ANSWERS.story);
});

test('илгээх: дутуу хариулт, зураггүй, хуучин хувилбартай хуудас — алдааг нь хэлнэ, юу ч хадгалагдахгүй; яаралтай шинж тэмдэглэгдэнэ', async () => {
  const e = await booked();
  let r = await submit(e, { ...ANSWERS, age: '', complaint: ['other'], complaintOther: ' ' });
  assert.deepEqual([r.status, r.json.error, r.json.errors.map((x) => x.id)], [422, 'answers', ['age', 'complaintOther']]);
  assert.ok(r.json.errors.every((x) => x.text && x.step));
  for (const answers of [undefined, null, 'x', [], {}]) assert.equal((await submit(e, answers)).status, 422);
  r = await submit(e);
  assert.deepEqual([r.status, r.json.error], [422, 'photos']);
  assert.match(r.json.text, /зургийг оруулна уу \(доод тал нь 2\)/);
  await e.upload(ID, photoOf());
  assert.equal((await submit(e)).json.error, 'photos', 'нэг зураг хүрэлцэхгүй');
  await e.upload(ID, photoOf(), { kind: 'label' });
  assert.equal((await submit(e)).json.error, 'photos', 'шошгоны зураг арьсны зургийг орлохгүй');
  await e.upload(ID, photoOf());
  assert.deepEqual((await e.ask('submit', ID, { v: '2020-01-01a', answers: ANSWERS })).json, { ok: false, error: 'reload', version: FORM_VERSION });
  assert.equal(e.doc(ID).form.state, 'draft');
  assert.equal((await submit(e, { ...ANSWERS, signs: ['swelling'] })).json.form.state, 'sent');
  assert.equal(e.doc(ID).form.urgent, true);
  assert.equal(e.formDoc(ID).rows.flatMap((s) => s.rows).filter((x) => x.mark).length, 1, 'яаралтай хариулт эмчид тэмдэгтэй');
  // Хариу нь алдагдсан давталт, хоёр дахь таб: «илгээсэн» гэж хариулна, анхны хариулт хэвээр
  const [form, doc] = [e.doc(ID).form, e.formDoc(ID)];
  e.clock.t += MIN;
  for (const answers of [{ ...ANSWERS, signs: ['swelling'] }, { ...ANSWERS, story: 'Өөр табд бичсэн өөр хариулт.' }, {}]) {
    r = await submit(e, answers);
    assert.deepEqual([r.status, r.json.form.state, r.json.form.sent.photos], [200, 'sent', 3]);
  }
  assert.deepEqual([e.doc(ID).form, e.formDoc(ID)], [form, doc]);
});

test('асуудал зөвхөн нууц эрхтэн орчимд: арьсны зураггүй илгээнэ, өмнө оруулсан нь ч эмчид очихгүй, хуудсанд ч гарахгүй, хугацаандаа устна; дараа нь ч авахгүй, эмч ч хүсэхгүй', async () => {
  const e = await booked();
  const skin = await twoPhotos(e);
  const label = (await e.upload(ID, photoOf(), { kind: 'label' })).json.photo;
  const kept = files(e, label);
  const r = await submit(e, { ...ANSWERS, where: ['private'] });
  assert.deepEqual([r.status, r.json.form.sent.photos, r.json.form.photos, r.json.form.room], [200, 1, [], { skin: 0, label: 4 }]);
  assert.deepEqual(e.formDoc(ID).photos.map((p) => [p.id, p.round]), [[skin[0], 0], [skin[1], 0], [label, 1]]);
  e.clock.t += MIN;
  assert.deepEqual(brief(await e.upload(ID, photoOf())), [429, 'too_many']);
  // Хуучин хуудас, өөрчилсөн хүсэлтээр «нэмэлт зураг» болгож ч явуулахгүй
  assert.equal((await e.ask('add', ID, { photos: skin })).status, 200);
  assert.deepEqual([e.doc(ID).form.round, e.formDoc(ID).photos.filter((p) => p.round).length], [1, 1]);
  const { visit } = (await e.see(DOC1_MAIL, 'visit', { id: ID })).json;
  assert.deepEqual([visit.photos.map((p) => p.id), visit.can.ask], [[label], false]);
  for (const photo of skin) assert.equal((await e.see(DOC1_MAIL, 'photo', { id: ID, photo })).status, 404);
  await e.pass(e.fub.rows.get(ID).endMs + KEEP_DRAFT_MS + HOUR - e.clock.t, 6 * HOUR);
  assert.deepEqual(e.photos.of(ID), kept);

  // Өөр хэсэгтэй хамт: чагтлаагүй бол зураг нэхнэ; чагтлаад илгээвэл дараа нь ч арьсны зураг авахгүй; зургаа оруулбал ердийнхөөрөө
  const both = { ...ANSWERS, where: ['arm', 'private'] };
  const m = await booked();
  assert.deepEqual(brief(await submit(m, both)), [422, 'photos']);
  assert.deepEqual((await submit(m, { ...both, noPhoto: true })).json.form.room, { skin: 0, label: 4 });
  const p = await booked();
  await twoPhotos(p);
  assert.deepEqual((await submit(p, both)).json.form.room, { skin: 10, label: 4 });
  assert.equal((await p.see(DOC1_MAIL, 'visit', { id: ID })).json.visit.photos.length, 2);
});

test('бүх асуултыг дээд хэмжээгээр бөглөсөн хариулт ч хязгаарт багтана', () => {
  const most = Object.fromEntries(QUESTIONS.map((q) => [q.id, q.type === 'many' ? q.opts.map((o) => o[0]) : q.type === 'one' ? q.opts[0][0] : q.type === 'check' ? true : 'ө'.repeat(TEXT_MAX)]));
  const size = Buffer.byteLength(JSON.stringify({ action: 'submit', id: ID, token: 'x'.repeat(50), v: FORM_VERSION, answers: most }));
  assert.ok(size < FORM_MAX_BODY, String(size));
});

test('нэмэлт зураг: илгээснийхээ дараа нэмж болно, «Илгээх» дармагц л эмчид очно; эмч дахин хүссэн үед тайлбар нь харагдаж, илгээмэгц хаагдана', async () => {
  const e = await booked();
  await twoPhotos(e);
  assert.deepEqual(brief(await e.ask('add', ID)), [409, 'closed'], 'асуумжаа илгээгээгүй бол');
  await submit(e);
  const c = (await e.upload(ID, photoOf())).json.photo;
  let r = await e.ask('open', ID);
  assert.deepEqual([r.json.form.state, r.json.form.open, r.json.form.photos], ['sent', true, [{ id: c, kind: 'skin' }]]);
  assert.equal(e.doc(ID).form.photos, 2, 'илгээгээгүй нэмэлт зураг тоонд орохгүй');
  e.clock.t += MIN;
  r = await e.ask('add', ID);
  assert.deepEqual([r.json.form.sent.photos, r.json.form.photos], [3, []]);
  assert.deepEqual([e.doc(ID).form.round, e.doc(ID).form.roundAt, e.formDoc(ID).photos.map((p) => p.round)], [2, e.clock.t, [1, 1, 2]]);
  const before = e.doc(ID).form;
  assert.equal((await e.ask('add', ID)).status, 200);
  assert.deepEqual(e.doc(ID).form, before, 'нэмсэн зураггүй бол шинэ илгээлт болохгүй');
  // Эмчийн хүсэлт
  const got = await e.store.form(ID);
  await e.store.putForm(ID, got, { ask: { at: e.clock.t + 1, note: 'Ойроос, өдрийн гэрэлд', by: 'x' } }, { form: { ...got.c.form, ask: e.clock.t + 1 } });
  e.clock.t += MIN;
  assert.deepEqual((await e.ask('open', ID)).json.form.ask, { note: 'Ойроос, өдрийн гэрэлд' });
  await e.upload(ID, photoOf());
  assert.equal((await e.ask('add', ID)).json.form.ask, null);
});

test('зэрэг ирсэн хүсэлтүүд: хоёр зураг хоёулаа бүртгэгдэнэ; хоёр таб илгээхэд нэг л хариулт; илгээх зуур орсон зураг илгээгдээгүй хэвээр үлдэнэ; дундуур нь и-мэйл солигдвол зогсоно', async () => {
  const e = await booked();
  during(e, async () => { assert.equal((await e.upload(ID, photoOf())).status, 200); });
  assert.equal((await e.upload(ID, photoOf())).status, 200);
  assert.equal(e.formDoc(ID).photos.length, 2);
  during(e, async () => { assert.equal((await submit(e, { ...ANSWERS, story: 'нэгдүгээр таб' })).status, 200); });
  assert.equal((await submit(e, { ...ANSWERS, story: 'хоёрдугаар таб' })).json.form.state, 'sent');
  assert.deepEqual([e.formDoc(ID).answers.story, e.doc(ID).form.round], ['нэгдүгээр таб', 1]);

  const m = await booked();
  await twoPhotos(m);
  let late;
  during(m, async () => { late = (await m.upload(ID, photoOf())).json.photo; });
  const sent = (await submit(m)).json.form;
  assert.deepEqual([m.doc(ID).form.photos, m.formDoc(ID).photos.map((p) => p.round)], [2, [1, 1, 0]]);
  assert.deepEqual(sent.photos, [{ id: late, kind: 'skin' }], 'хуудсанд «нэмэлт зураг» болж харагдана');

  const f = await booked();
  await twoPhotos(f);
  during(f, async () => { await f.post({ action: 'fix-email', id: ID, token: f.token, email: 'zov@example.com' }); });
  assert.deepEqual(brief(await submit(f)), [403, 'old_link']);
  assert.deepEqual([f.formDoc(ID).answers, f.doc(ID).form.state], [undefined, 'draft'], 'хагас бичлэг үлдэхгүй');
  // Дахин дахин мөргөлдвөл эцсийн хариу «завгүй», 500 биш
  const b = await booked();
  b.store.putForm = async () => { throw Object.assign(new Error('x'), { isPrecondition: true }); };
  assert.deepEqual(brief(await b.upload(ID, photoOf())), [503, 'busy']);
  assert.equal(b.photos.files.size, 0);
});

test('хэзээ нээлттэй: төлөгдсөнөөс үзлэгийн дараах 24 цаг хүртэл; эмч хүссэн бол түүнээс 7 хоног; төлөөгүй, цуцлагдсанд хаалттай', async () => {
  const e = await consultEnv({ photos: true });
  await e.register(ID);
  const untouched = e.doc(ID).form;
  const first = (await e.ask('open', ID)).json;
  assert.deepEqual([first.form.state, first.form.why, first.draft], ['closed', 'unpaid', '']);
  assert.deepEqual(brief(await e.upload(ID, photoOf())), [409, 'closed']);
  assert.deepEqual(e.doc(ID).form, untouched, 'хаалттай үед юу ч бичихгүй');
  e.fub.pay(ID);
  await e.pass(5 * MIN);
  await twoPhotos(e);
  const { endMs } = e.fub.rows.get(ID);
  e.clock.t = endMs + OPEN_AFTER_MS;
  const open = (await e.ask('open', ID)).json;
  assert.deepEqual([open.form.open, open.draft], [true, draftKey(TOKEN_KEY, ID)]);
  e.clock.t += 1;
  const { form: late, draft } = (await e.ask('open', ID)).json;
  assert.deepEqual([late.state, late.why, late.photos, late.room], ['closed', 'over', [], { skin: 0, label: 0 }]);
  assert.equal(draft, '', 'төхөөрөмж дээр үлдсэн ноорог цаашид тайлагдахгүй (нууцлалын бодлого)');
  for (const r of [await submit(e), await e.upload(ID, photoOf()), await e.ask('add', ID)]) assert.deepEqual(brief(r), [409, 'closed']);
  const sent = { state: 'booked', endMs, form: readForm({ state: 'sent', roundAt: 5, ask: endMs + 10 * DAY }) };
  assert.deepEqual([formOpen(sent, endMs + 10 * DAY + OPEN_ASKED_MS), formOpen(sent, endMs + 10 * DAY + OPEN_ASKED_MS + 1)], [true, false]);
  const c = await booked();
  await twoPhotos(c);
  c.fub.set(ID, { status: 'cancelled' });
  await c.pass(20 * MIN);
  const gone = (await c.ask('open', ID)).json;
  assert.deepEqual([gone.form.state, gone.form.why, gone.form.photos, gone.draft], ['closed', 'cancelled', [], '']);
});

test('дүрэм (цэвэр): өрөө, эмчийн хүсэлт, «Үзлэг хийсэн», устгах цаг', () => {
  const c = (form = {}, over = {}) => ({ state: 'booked', startMs: T0, endMs: T0 + 20 * MIN, cancelledAt: 0, form: readForm(form), ...over });
  const hex = (i) => String(i).padStart(32, '0');
  const doc = (n, round = 1, uploads = n, more = {}) => readFormDoc({ uploads, photos: Array.from({ length: n }, (_, i) => ({ id: hex(i), file: fileName(0, hex(i)), kind: 'skin', round })), ...more });
  assert.deepEqual(room(c(), doc(0)), { skin: 10, label: 4 });
  assert.deepEqual(room(c({ state: 'sent', round: 1 }), doc(MAX_PHOTOS - 2)), { skin: 2, label: 2 }, 'нийт тооны хязгаар');
  assert.deepEqual(room(c(), doc(0, 0, MAX_UPLOADS)), { skin: 0, label: 0 }, 'оруулж, устгаж сунжруулахгүй');
  assert.deepEqual(room(c({ state: 'sent', round: MAX_ROUNDS }), doc(3)), { skin: 0, label: 0 });
  const label = readFormDoc({ photos: [{ id: hex(1), file: fileName(0, hex(1)), kind: 'label', round: 1 }] });
  assert.deepEqual([room(c({ state: 'sent', round: 1 }), label), room(c({ state: 'sent', round: 1 }), doc(0)), room(c(), label)], [{ skin: 0, label: 4 }, { skin: 0, label: 4 }, { skin: 10, label: 4 }], 'арьсны зураггүй илгээсэн: дараа нь ч арьсны зураг авахгүй');
  const sent = { state: 'sent', round: 1, roundAt: T0 - DAY, photos: 2 };
  // Бүрэн үзлэгээр (захидлын төлөв нь хамаатай)
  const v = (form = sent, over = {}) => readConsult(ID, { state: 'booked', startMs: T0, endMs: T0 + 20 * MIN, form, ...over });
  const ask = (d, form, over, t = T0) => canAsk(v(form, over), d, t);
  assert.deepEqual([ask(doc(2)), ask(doc(0)), ask(label), ask(doc(2, 0))], [true, false, false, false], 'арьсны зураггүй илгээсэн бол онлайнаар хүсэхгүй');
  assert.deepEqual([['private'], ['private', 'arm'], ['arm'], []].map((where) => ask(doc(2, 1, 2, { answers: { where } }))), [false, true, true, true], 'асуудал нь зөвхөн нууц эрхтэн орчимд бол хэзээ ч хүсэхгүй');
  assert.deepEqual([ask(doc(2), {}), ask(doc(2), { ...sent, round: MAX_ROUNDS }), ask(doc(2), sent, { state: 'cancelled', doneAt: 5 })], [false, false, false]);
  assert.deepEqual([0, 1].map((ms) => ask(doc(2), sent, {}, T0 + 20 * MIN + ASK_LATE_MS + ms)), [true, false]);
  // Хариу хүлээж байгаа бол хүсэхгүй; өдрийн дараа, эсвэл захидал нь (автомат давталтын дараа ч) очсон эсэх тодорхойгүй бол болно
  const open = { ...sent, ask: T0 - HOUR };
  const note = (state, more = {}) => ({ notePhotos: { state, at: T0 - HOUR, ...more } });
  assert.deepEqual([ask(doc(2), { ...sent, ask: sent.roundAt - 1 }), ask(doc(2), open), ask(doc(2), open, note('sent')), ask(doc(2), open, note('unsure', { again: 1 })), ask(doc(2), open, note('sending', { again: 1, leaseUntil: T0 - 1 })), ask(doc(2), open, note('sending', { again: 1, leaseUntil: T0 + 1 }))], [true, false, false, true, true, false]);
  assert.deepEqual([ask(doc(2), open, note('unsure')), ask(doc(2), open, note('sending', { leaseUntil: T0 - 1 }))], [false, false], 'удахгүй өөрөө давтагдах захидал');
  assert.equal(ask(doc(2), open, note('unsure', { again: 1, at: T0 - 2 * HOUR })), false, 'өмнөх хүсэлтийн захидал');
  assert.deepEqual([-1, 0].map((ms) => ask(doc(2), open, note('sent'), open.ask + ASK_AGAIN_MS + ms)), [false, true]);
  assert.deepEqual([canFinish(c(), T0 - 30 * MIN), canFinish(c(), T0 - 30 * MIN - 1), canFinish(c({}, { state: 'cancelled' }), T0)], [true, false, false]);
  // Хэзээ устгах
  const end = T0 + 20 * MIN;
  assert.deepEqual([eraseAt(c()), eraseAt(c(sent)), eraseAt(c({ state: 'draft' })), eraseAt(c({ used: true }))], [0, 0, end + KEEP_DRAFT_MS, end + KEEP_DRAFT_MS]);
  // Илгээсэн асуумжид илгээгээгүй зураг үлдсэн: эмч сүүлд хүссэн бол үйлчлүүлэгч оруулж байх хугацааг хүлээнэ
  assert.deepEqual([eraseAt(c({ ...sent, used: true })), eraseAt(c({ ...sent, used: true, ask: T0 + 9 * DAY })), eraseAt(c({ ...sent, used: true, tidy: true }))], [end + KEEP_DRAFT_MS, T0 + 9 * DAY + OPEN_ASKED_MS, 0]);
  assert.deepEqual([onlySpare(c(sent)), onlySpare(c({ state: 'draft' })), onlySpare(c(sent, { state: 'cancelled' }))], [true, false, false]);
  for (const f of [sent, { state: 'draft' }, { used: true }]) assert.equal(eraseAt(c(f, { state: 'cancelled', cancelledAt: T0 - DAY })), T0 - DAY + KEEP_CANCELLED_MS);
  assert.equal(eraseAt(c({}, { state: 'cancelled', cancelledAt: T0 })), 0);
  assert.equal(eraseAt(c({ used: true }, { state: 'awaiting' })), end, 'баталгаажаагүй үзлэгт зураг үлдвэл цаг нь дуусмагц');
  // Хийснийх нь дараа захиалгыг нь цуцалсан (төлбөр буцаасан) үзлэг = хийсэн үзлэг: 7 хоногийн дараа устахгүй
  const refunded = { state: 'cancelled', cancelledAt: T0 + DAY, doneAt: T0 };
  assert.deepEqual([held(c({}, refunded)), held(c({}, { state: 'cancelled', doneAt: 0 })), held(c({}, { state: 'awaiting', doneAt: 5 }))], [true, false, false]);
  assert.deepEqual([eraseAt(c(sent, refunded)), eraseAt(c({ ...sent, used: true }, refunded)), onlySpare(c(sent, refunded)), eraseAt(c({ state: 'draft' }, refunded))], [0, end + KEEP_DRAFT_MS, true, end + KEEP_DRAFT_MS]);
  // Зургийн санд үлдэх файл: бүртгэгдсэн, эсвэл одоогийн үеийнх
  const keep = keeps(c({ gen: 2 }), readFormDoc({ photos: [{ id: hex(1), file: `0-${hex(1)}`, kind: 'skin', round: 1 }] }));
  assert.deepEqual([`0-${hex(1)}`, `0-${hex(2)}`, `1-${hex(1)}`, `2-${hex(9)}`, `22-${hex(9)}`, hex(1)].map(keep), [true, false, false, true, false, false]);
  const blank = readForm({});
  assert.deepEqual(erased(c({ ...sent, used: true, ver: 3, urgent: true, photos: 4, gen: 6 }), T0), { ...blank, ver: 3, used: true, tidy: true, gen: 7, wiped: T0 });
  assert.deepEqual(erased(c({ ...sent, ver: 3 }, { state: 'cancelled' }), T0), { ...blank, ver: 3, tidy: true, gen: 1, wiped: T0 });
  assert.deepEqual([erased(c(sent), T0, true).quiet, erased(c({ quiet: true }), T0 + 9 * DAY).quiet, erased(c(sent), T0).quiet], [true, true, false], 'өөрөө устгуулсан тэмдэг дараагийн цэвэрлэгээнд хэвээр');
  assert.deepEqual([hushed(readForm({ quiet: true })), hushed(readForm({ quiet: true, state: 'draft' })), hushed(blank)], [true, false, false]);
  assert.deepEqual(erased(c({ used: true, wiped: 5 }), T0 + 9 * DAY), { ...blank, used: true, tidy: true, gen: 1, wiped: 5 }, 'үлдэгдлийг цэвэрлэсэн нь «устгасан» огноог өөрчлөхгүй');
  // Гэмтсэн баримт
  for (const junk of [undefined, null, 'x', 7, [], { state: 'weird', photos: 'x', ver: -1, used: 'yes' }]) assert.deepEqual(readForm(junk), blank);
  const ok = { id: 'a'.repeat(32), file: `0-${'b'.repeat(32)}`, kind: 'skin' };
  const junk = readFormDoc({ photos: [{ ...ok, id: '../x' }, { ...ok, kind: 'face' }, { ...ok, file: '../x' }, { ...ok, file: undefined }, null, 'x', ok], dropped: ['x', null, ok.id], rows: [null, { title: 5, rows: [{ q: 'а', a: ['б', 5] }] }], answers: [] });
  assert.deepEqual([junk.photos.map((p) => p.file), junk.dropped, junk.answers], [[ok.file], [ok.id], {}]);
});

test('устгал: илгээгээгүй зураг үзлэгээс 3 хоногийн дараа, цуцлагдсаных 7 хоногийн дараа; илгээсэн нь 12 сар; зургийн сан унасан ч бичлэг нь хугацаандаа устна', async () => {
  const e = await booked();
  await twoPhotos(e);
  const { endMs } = e.fub.rows.get(ID);
  await e.pass(endMs + KEEP_DRAFT_MS - e.clock.t - 2 * HOUR, 6 * HOUR);
  assert.equal(e.photos.files.size, 2);
  e.photos.state.fail = new Error('x');
  await e.pass(6 * HOUR, HOUR);
  assert.deepEqual([e.photos.files.size, e.formDoc(ID), e.doc(ID).form.state, e.doc(ID).left > 0], [2, null, '', true]);
  assert.ok(e.logs.every((x) => x === '[consult] зураг устгаж чадсангүй (Error)') && e.logs.length >= 2);
  e.photos.state.fail = null;
  await e.pass(3 * HOUR, HOUR);
  assert.deepEqual([e.photos.files.size, e.formDoc(ID), e.doc(ID).form.state, e.doc(ID).form.tidy, e.doc(ID).left], [0, null, '', true, 0]);
  assert.ok(e.doc(ID).form.wiped > 0 && e.doc(ID).email === GUEST.email, 'үзлэгийн бичлэг хэвээр');

  const c = await booked();
  await twoPhotos(c);
  await submit(c);
  c.fub.set(ID, { status: 'cancelled' });
  await c.pass(20 * MIN);
  await c.pass(6 * DAY, 6 * HOUR);
  assert.equal(c.photos.files.size, 2, 'андуурч цуцалсныг сэргээж болно');
  await c.pass(2 * DAY, 6 * HOUR);
  assert.deepEqual([c.photos.files.size, c.formDoc(ID)], [0, null]);

  // Үзлэг ХИЙСНИЙ дараа төлбөрийг нь буцааж, захиалгыг нь цуцалсан: хариулт, зураг нь хийсэн үзлэгийнх хэвээр — 12 сар
  const d = await booked();
  await twoPhotos(d);
  await submit(d);
  const { endMs: over } = d.fub.rows.get(ID);
  d.clock.t = over - 5 * MIN;
  assert.equal((await d.see(DOC1_MAIL, 'done', { id: ID, on: true })).status, 200);
  await d.pass(HOUR);
  d.fub.set(ID, { status: 'cancelled', pay: 'refund_required' });
  await d.pass(20 * DAY, 6 * HOUR);
  assert.deepEqual([d.doc(ID).state, d.formDoc(ID).answers.story, d.photos.files.size], ['cancelled', ANSWERS.story, 2]);
  assert.deepEqual((await d.see(DOC1_MAIL, 'list')).json.past.map((x) => [x.id, x.state]), [[ID, 'cancelled']]);
  assert.equal((await d.see(DOC1_MAIL, 'visit', { id: ID })).json.visit.photos.length, 2);
  await d.pass(100 * DAY, DAY);
  assert.deepEqual([d.formDoc(ID)?.answers.story, d.photos.files.size], [ANSWERS.story, 2], 'цуцалсан бичлэгийн 90 хоногоор устахгүй');
  await d.pass(over + 366 * DAY - d.clock.t, 12 * HOUR);
  assert.deepEqual([d.doc(ID), d.formDoc(ID), d.photos.files.size], [null, null, 0]);

  const k = await booked();
  await twoPhotos(k);
  await submit(k);
  const end = k.fub.rows.get(ID).endMs;
  await k.pass(end + 364 * DAY - k.clock.t, 12 * HOUR);
  assert.equal(k.photos.files.size, 2);
  await k.pass(2 * DAY, 12 * HOUR);
  assert.deepEqual([k.photos.files.size, k.formDoc(ID), k.doc(ID)], [0, null, null], '12 сарын дараа бүгд');
});

test('хагас үлдсэн файл (хадгалсан ч бүртгэж амжаагүй) хугацаандаа цэвэрлэгдэнэ', async () => {
  const e = await booked();
  // Файл хадгалагдсаны дараа функц унтарсан: бүртгэл ч, устгал ч амжаагүй
  const real = e.photos.put;
  e.photos.put = async (...a) => { await real(...a); e.photos.state.fail = new Error('killed'); throw e.photos.state.fail; };
  await e.upload(ID, photoOf());
  e.photos.put = real;
  e.photos.state.fail = null;
  assert.deepEqual([e.photos.files.size, e.formDoc(ID), e.doc(ID).form.used, e.doc(ID).form.state], [1, null, true, '']);
  await e.pass(e.fub.rows.get(ID).endMs + 4 * DAY - e.clock.t, 6 * HOUR);
  assert.equal(e.photos.files.size, 0);
});

test('цуцлагдсан үзлэгийг ресепшн яг устгах хугацаанд нь сэргээсэн, цагийг нь зөөсөн: устгахаас ӨМНӨ UB Beauty-г уншдаг тул хариулт, зураг үлдэнэ; уншигдахгүй бол дээд тал нь нэг өдөр хүлээнэ', async () => {
  const cancelled = async () => {
    const e = await booked({}, { startMs: T0 + 20 * DAY });
    await twoPhotos(e);
    await submit(e);
    e.fub.set(ID, { status: 'cancelled' });
    await e.pass(20 * MIN);
    e.clock.t = e.doc(ID).cancelledAt + KEEP_CANCELLED_MS + MIN;
    return e;
  };
  const e = await cancelled();
  e.fub.set(ID, { status: 'confirmed' });
  await e.sweep();
  assert.deepEqual([e.doc(ID).state, e.formDoc(ID).answers.story, e.photos.files.size], ['booked', ANSWERS.story, 2]);
  const u = await cancelled();
  u.fub.state.fail = { status: 503, body: 'x' };
  await u.pass(20 * HOUR, HOUR);
  assert.equal(u.photos.files.size, 2);
  await u.pass(6 * HOUR, HOUR);
  assert.deepEqual([u.formDoc(ID), u.photos.files.size], [null, 0]);
  // Ирээгүй хүний ноорог: 3 хоногийн дараа устгах мөчид цаг нь хойшилсон
  const n = await booked();
  await twoPhotos(n);
  n.clock.t = n.fub.rows.get(ID).endMs + KEEP_DRAFT_MS + MIN;
  n.fub.set(ID, { startMs: n.clock.t + 2 * DAY, endMs: n.clock.t + 2 * DAY + 20 * MIN });
  await n.sweep();
  assert.deepEqual([n.photos.files.size, n.formDoc(ID).photos.length], [2, 2]);
});

test('сангийн хариу тасарсан зургийн файл: тэр даруй, болохгүй бол үзлэгээс 3 хоногийн дараа устна; илгээсэн зураг, хариулт хөндөгдөхгүй', async () => {
  /** Файл нь хадгалагдсан ч хариу нь ирээгүй; `down` = сан унасан хэвээр, буцааж устгаж ч чадаагүй */
  const lose = async (e, photo, down = true) => {
    const real = e.photos.put;
    const had = e.photos.of(ID);
    e.photos.put = async (...a) => { await real(...a); if (down) e.photos.state.fail = new Error('down'); throw new Error('timeout'); };
    assert.equal((await e.upload(ID, photoOf(), { photo })).status, 500);
    e.photos.put = real;
    e.photos.state.fail = null;
    return e.photos.of(ID).filter((x) => !had.includes(x));
  };
  const e = await booked();
  const [a, b] = await twoPhotos(e);
  const [x, y, z] = ['1', '2', '3'].map((n) => n.repeat(32));
  assert.deepEqual([await lose(e, x, false), e.photos.of(ID)], [[], files(e, a, b)]);
  const [spare] = await lose(e, y);
  assert.deepEqual(brief(await e.ask('remove', ID, { photo: y })), [200, 'ok']);
  assert.equal((await e.ask('submit', ID, { v: FORM_VERSION, answers: ANSWERS, photos: [a, b] })).json.form.state, 'sent');
  assert.deepEqual(e.photos.of(ID), [...files(e, a, b), spare].sort());
  const { endMs } = e.fub.rows.get(ID);
  await e.pass(endMs + 4 * DAY - e.clock.t, 6 * HOUR);
  assert.deepEqual([e.photos.of(ID), e.doc(ID).form.tidy, e.formDoc(ID).answers.story], [files(e, a, b), true, ANSWERS.story]);
  // Цэвэрлэсний дараа эмч зураг дахин хүссэн, шинэ зургийн хариу мөн тасарсан: дахин цэвэрлэгдэнэ
  assert.equal((await e.see(DOC1_MAIL, 'ask', { id: ID })).status, 200);
  const askedAt = e.clock.t;
  await lose(e, z);
  assert.deepEqual([e.doc(ID).form.tidy, e.doc(ID).nextAt <= askedAt + OPEN_ASKED_MS], [false, true]);
  await e.pass(OPEN_ASKED_MS + DAY, 6 * HOUR);
  assert.deepEqual([e.photos.of(ID), e.doc(ID).form.tidy], [files(e, a, b), true]);
});

test('сар шахмын дараа эмч зураг дахин хүссэн, үйлчлүүлэгч оруулаад илгээгээгүй: хүсэлтээс 7 хоногийн дараа тэр зураг л устна', async () => {
  const e = await booked();
  await twoPhotos(e);
  await submit(e);
  const { endMs } = e.fub.rows.get(ID);
  await e.pass(endMs + 29 * DAY - e.clock.t, 6 * HOUR);
  const had = e.photos.of(ID);
  assert.deepEqual([had.length, e.doc(ID).form.tidy], [2, true]);
  assert.equal((await e.see(DOC1_MAIL, 'ask', { id: ID })).status, 200);
  // Үзлэгээс 30 хоног өнгөрсөн: шалгагч энэ үзлэгийг өөр ажлаар дахин авахгүй, устгах цагийг зураг өөрөө товлоно
  await e.pass(3 * DAY, 6 * HOUR);
  assert.equal((await e.upload(ID, photoOf())).status, 200);
  assert.equal(e.photos.files.size, 3);
  await e.pass(5 * DAY, 6 * HOUR);
  assert.deepEqual([e.photos.of(ID), e.formDoc(ID).answers.story, e.formDoc(ID).photos.length, e.doc(ID).form.tidy], [had, ANSWERS.story, 2, true]);
});

test('хуучин үзлэг (асуумжийн талбаргүй баримт) хэвийн нээгдэнэ; дотоод алдаанд 500, логт код л', async () => {
  const e = await booked();
  const d = { ...e.doc(ID) };
  delete d.form;
  e.ffs.seed(`consults/${ID}`, d, encodeFields);
  assert.equal((await e.ask('open', ID)).json.form.state, 'open');
  assert.equal((await e.upload(ID, photoOf())).status, 200);
  const h = createFormHandler({ store: { form: async () => { throw new TypeError(`${GUEST.email} ${ID}`); } }, photos: e.photos, tokenKey: TOKEN_KEY, ready: () => true, now: e.now, log: (m) => e.logs.push(m) });
  const r = await e.ask('open', ID, {}, { handler: h });
  assert.deepEqual([r.status, r.json, e.logs], [500, { ok: false, error: 'server_error' }, ['[consult] асуумж: хүсэлт амжилтгүй (TypeError)']]);
});

test('нууцлалын бодлого, асуумжийн зөвшөөрөл: бичсэн хугацаа, байршил нь кодтой ижил; хуудаснаас холбоос нь зөв хэсэг рүү', () => {
  const read = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
  const doc = new JSDOM(read('privacy/index.html')).window.document;
  const from = doc.getElementById('online-uzleg');
  assert.match(from.textContent, /^5\. Онлайн үзлэг$/);
  const list = from.nextElementSibling.nextElementSibling;
  const say = (name) => [...list.children].find((li) => li.firstElementChild.textContent.startsWith(name)).textContent;
  const keep = say('Хэр удаан');
  for (const [ms, days, words] of [
    [KEEP_VISIT_MS, 365, /Үзлэгийн бүртгэл, хариулт, зураг үзлэгээс хойш 12 сарын дараа автоматаар устана/],
    [KEEP_UNPAID_MS, 1, /Төлөөгүй захиалгын овог, нэр, и-мэйл 24 цагийн дараа/],
    [KEEP_UNSURE_MS, 3, /тодорхойгүй бол товлосон цагаас хойш 3 хоног хүртэл/],
    [KEEP_CANCELLED_MS, 7, /Цуцлагдсан үзлэгийн хариулт, зураг 7 хоног/],
    [KEEP_CLOSED_MS, 90, /бүртгэл нь 90 хоногийн дараа/],
    [KEEP_CLOSED_MS, 90, /хугацаа нь дууссаны дараа төлсөн бол буцаалтыг шийдвэрлэхийн тулд 90 хоног хүртэл/],
    [KEEP_DRAFT_MS, 3, /илгээгээгүй зураг үзлэгээс хойш 3 хоног/],
    [OPEN_ASKED_MS, 7, /дахин хүссэн бол хүсэлтээс хойш 7 хоног/],
  ]) {
    assert.equal(ms, days * DAY);
    assert.match(keep, words);
  }
  assert.match(PRIVACY.lines.find(([k]) => k === 'Хадгалах хугацаа')[1], /үзлэгээс хойш 12 сар/);
  assert.match(keep, /эмчийн шуудан, календарьт үлдэнэ: автоматаар устдаггүй/);
  assert.match(say('Хаана'), /Японд/);
  assert.match(PRIVACY.lines.find(([k]) => k === 'Хаана хадгалах вэ')[1], /Япон/);
  assert.ok(read('online-uzleg/asuumj/index.html').includes('href="/privacy#online-uzleg"'));
  assert.deepEqual([...doc.querySelectorAll('.prose > h2')].map((h) => Number(h.textContent.split('.')[0])), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
});
