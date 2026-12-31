// «Онлайн үзлэг» — «Туршилт» горимын ГАРААР БҮРТГЭЛ (api/_lib/consult/unlinked.js `pilot`, visits-admin.js trial / adopt, forms.js `off`,
// admin/consult-lib.js) ЖИНХЭНЭ кодоор, хуурамч сан, Google, UB Beauty-тэй. Модуль нээгдээгүй байхад сайтаас хуучин журмаар захиалж төлсөн
// үзлэгийг ажилтан и-мэйлийг нь асууж бүртгэвэл ЗӨВХӨН урилга явна: асуумжийг эмч, хуульч хянаж дуусаагүй тул зургийн сан бэлэн байсан ч
// холбоос, сануулга, «бөглөөгүй» гэх тэмдэг аль нь ч гарахгүй. Энэ жагсаалт үүрэг биш: тоо, ажилтны захидалд орохгүй, нээлттэй үеийн
// «бүртгэлгүй» жагсаалтыг хөндөхгүй. Сүлжээгүй. Бүх нэр, утас, хаяг ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { adoptDialog, dropDialog, flagRows, FLAGS, formText, lostHint, pilotBlind, pilotDoctor, URGENT, visitBadges } from '../../admin/consult-lib.js';
import { rowOf, tags } from '../../admin/online-lib.js';
import { flagsOf, readConsult, wantedNote } from '../../api/_lib/consult/flow.js';
import { erased, formOpen, readForm } from '../../api/_lib/consult/forms.js';
import { PILOT_DOC, UNLINKED_DOC } from '../../api/_lib/consult/store.js';
import { PILOT_KEEP_MS, readUnlinked, REREAD_MS, WAIT_MS } from '../../api/_lib/consult/unlinked.js';
import { bid, consultEnv, DAY, DOC1, DOC1_MAIL, DOC2, DOC2_MAIL, HOUR, MIN, photoOf, T0 } from './_consult-env.mjs';

const STAFF = 'resepshn@example.org';
const GUEST_MAIL = 'shine@example.org';
const act = async (e, body) => (await e.admin.handle(body, { email: 'hello@skinaid.mn' }, e.now()));
const ahead = async (e) => (await act(e, { action: 'visits', when: 'ahead' })).body;
const adopt = (e, n, email = GUEST_MAIL) => act(e, { action: 'unlinked-adopt', id: bid(n), email });
/** «Туршилт»-ын жагсаалтын баримт, түүнд байгаа захиалгууд */
const pilotDoc = (e) => e.ffs.read(PILOT_DOC);
const listed = async (e) => (await e.pilot.list()).map((x) => x.id);
/** Тухайн хаягт очсон захидлууд */
const mailsTo = (e, to) => e.g.mails.filter((m) => m.to === to).map((m) => e.g.mailParts(m.mime));
const plain = (html) => html.replace(/<[^>]+>/g, ' ').replaceAll('&nbsp;', ' ');
const whole = (m) => `${m.subject}\n${m['text/plain']}\n${plain(m['text/html'])}`;
const ASKS = /асуумж/i;
const FORM_LINK = '/online-uzleg/asuumj';
/** «Туршилт» горим, бүх холболт бүрэн (зургийн сан ч холбогдсон: асуумж ажиллах БОЛОМЖТОЙ) */
const trial = (over = {}) => consultEnv({ photos: true, ...over, settings: { alertEmail: STAFF, ...over.settings } });

test('«Туршилт»-ын жагсаалт: хуучин журмаар захиалж төлсөн, цаг нь болоогүй үзлэг л «Ирэх»-д гарна; шийдэх зүйл биш — тоо, ажилтны захидалгүй; нээлттэй үеийн жагсаалтыг хөндөхгүй; баримтад нэр, утас алга', async () => {
  const e = await trial();
  await e.register(bid(1), {}, { startMs: T0 + 2 * DAY });                                           // туршилтын холбоосоор манайд бүртгүүлсэн
  e.stray(bid(1), { startMs: T0 + 2 * DAY });
  e.stray(bid(2), { startMs: T0 + 2 * DAY, phone: '77001122' });
  e.stray(bid(3), { startMs: T0 + 2 * DAY, service: 'oor-uilchilgee' }, { service: 'Онлайн зөвлөгөө' });
  e.stray(bid(4), { startMs: T0 + 3 * DAY, status: 'pending_payment', pay: 'pending' });
  e.stray(bid(5), { startMs: T0 + 3 * DAY, status: 'cancelled', pay: 'paid' });                      // төлсний дараа цуцалсан: мөнгөний асуудал, урилга биш
  e.stray(bid(6), { startMs: T0 + 3 * DAY, status: 'cancelled', pay: 'refund_required' });           // цаг нь чөлөөлөгдсөний дараа төлсөн
  e.stray(bid(7), { startMs: T0 - 30 * MIN });                                                       // аль хэдийн болж өнгөрсөн
  e.stray(bid(8), { startMs: T0 + 2 * DAY }, { service: 'Арьсны үзлэг' });
  e.stray(bid(9), { startMs: T0 + 3 * DAY, status: 'confirmed', pay: 'pending' });                   // баталгаажсан ч төлбөр нь бүртгэгдээгүй: урилга явахгүй байсан
  await e.pass(WAIT_MS - 5 * MIN);
  assert.deepEqual(await listed(e), [], 'төлбөр нь замдаа байж болно');
  await e.pass(5 * MIN);
  // Цаг нь өнгөрсөн (7) ажиглалтад үлдэнэ (хойшлуулбал буцаж гарна), гэхдээ дэлгэцэд гарахгүй; төлбөр, баталгаа дутуу (4, 9) нь хүлээнэ
  assert.deepEqual(await listed(e), [bid(7), bid(2)]);
  const d = readUnlinked(pilotDoc(e));
  assert.deepEqual([d.since, d.list.find((x) => x.id === bid(2)), d.todo.map((x) => x.id)], [0, { id: bid(2), startMs: T0 + 2 * DAY, endMs: T0 + 2 * DAY + 20 * MIN, doctor: DOC1.name, why: '', told: false, next: T0 + WAIT_MS + REREAD_MS }, [bid(4), bid(9)]]);
  for (const s of ['Болд', '77001122', '@']) assert.ok(!JSON.stringify(pilotDoc(e)).includes(s), s);
  assert.equal(e.ffs.read(UNLINKED_DOC), null, 'нээлттэй үеийн жагсаалт «Туршилт»-д урьдын адил ажиллахгүй');
  // «Ирэх»: нэр, утас UB Beauty-ээс тэр дор нь; урилга эмчид нь очих эсэх
  const j = await ahead(e);
  assert.deepEqual(j.pilot, [{ id: bid(2), startMs: T0 + 2 * DAY, endMs: T0 + 2 * DAY + 20 * MIN, doctor: DOC1.name, name: 'Б.Болд', phone: '77001122', toDoctor: true, doctorSaved: true }]);
  assert.equal(j.pilotMore, undefined);
  assert.deepEqual([j.when, j.visits.map((v) => v.id), j.count, j.stopped], ['ahead', [bid(1)], 0, []]);
  // Шийдэх зүйл биш: цэсний тоо, «Шийдэх» жагсаалт, «Өнгөрсөн», ажилтны захидал
  assert.deepEqual((await act(e, { action: 'alerts' })).body, { ok: true, count: 0, stopped: [] });
  const alert = (await act(e, { action: 'visits', when: 'alert' })).body;
  assert.deepEqual([alert.unlinked, alert.pilot, alert.count], [[], undefined, 0]);
  assert.equal((await act(e, { action: 'visits', when: 'past' })).body.pilot, undefined);
  await e.pass(DAY, 15 * MIN);                                                                       // өглөөний захидлын цагийг дайрна
  assert.deepEqual(mailsTo(e, STAFF), []);
  // Хожуу төлсөн нь дараагийн ажиллагаанд
  e.fub.pay(bid(4));
  await e.pass(REREAD_MS + 5 * MIN);
  assert.deepEqual([await listed(e), readUnlinked(pilotDoc(e)).todo.map((x) => x.id), (await ahead(e)).pilot.map((x) => x.id)], [[bid(7), bid(2), bid(4)], [bid(9)], [bid(2), bid(4)]]);
  // Жагсаалтад орсны дараа төлбөр нь буцсан (UB Beauty-д «төлөөгүй» болсон): харагдахаа болино — бүртгэвэл урилга явахгүй байсан
  e.fub.set(bid(4), { pay: 'pending' });
  assert.deepEqual((await ahead(e)).pilot.map((x) => x.id), [bid(2)]);
});

test('«Туршилт»-ын жагсаалт: цаг нь хойшилсныг дагана, цуцлагдсан, цаг нь болсон нь тэр дороо алга болж, баримтаас ч гарна; UB Beauty уншигдахгүй бол мөр нь нэр, утасгүй үлдэнэ', async () => {
  const e = await trial();
  for (const [n, hours] of [[2, 5], [3, 30], [4, 50]]) e.stray(bid(n), { startMs: T0 + hours * HOUR, phone: `7700110${n}` });
  await e.pass(WAIT_MS + 5 * MIN);
  assert.deepEqual((await ahead(e)).pilot.map((x) => x.id), [bid(2), bid(3), bid(4)]);
  // Ресепшн UB Beauty-д цагийг нь хойшлуулсан: жагсаалт шинэ цагийг тэр дор нь харуулна, хуучин цаг нь өнгөрөхөд алга болохгүй
  e.fub.set(bid(2), { startMs: T0 + 4 * DAY, endMs: T0 + 4 * DAY + 20 * MIN });
  assert.deepEqual((await ahead(e)).pilot.map((x) => [x.id, x.startMs]), [[bid(3), T0 + 30 * HOUR], [bid(4), T0 + 50 * HOUR], [bid(2), T0 + 4 * DAY]], 'шинэ цагаараа эрэмбэлэгдэнэ');
  await e.pass(8 * HOUR, 10 * MIN);
  assert.deepEqual(readUnlinked(pilotDoc(e)).list.find((x) => x.id === bid(2)).startMs, T0 + 4 * DAY);
  // Цуцлагдсан: уншмагц харагдахаа болино, дараагийн уншилтаар баримтаас гарна
  e.fub.set(bid(3), { status: 'cancelled', pay: 'refunded' });
  assert.deepEqual((await ahead(e)).pilot.map((x) => x.id), [bid(4), bid(2)]);
  await e.pass(REREAD_MS + 5 * MIN);
  assert.deepEqual(await listed(e), [bid(4), bid(2)]);
  // UB Beauty уншигдахгүй: мөр нь үлдэнэ (баримтын цаг, эмчээр), нэр, утас хоосон, эмчид очих эсэх тодорхойгүй
  e.fub.state.fail = { status: 500, body: 'x' };
  assert.deepEqual((await ahead(e)).pilot[0], { id: bid(4), startMs: T0 + 50 * HOUR, endMs: T0 + 50 * HOUR + 20 * MIN, doctor: DOC1.name, name: '', phone: '', toDoctor: null, doctorSaved: false });
  e.fub.state.fail = null;
  // Цаг нь болж өнгөрсөн: хуучин журмаар болсон үзлэг — жагсаалтаас тэр дороо, баримтаас удалгүй гарна; хэн ч юу ч авахгүй
  e.clock.t = T0 + 50 * HOUR + 21 * MIN;
  assert.deepEqual((await ahead(e)).pilot.map((x) => x.id), [bid(2)]);
  await e.pass(REREAD_MS + 10 * MIN);
  assert.deepEqual([await listed(e), e.g.mails.length, e.doc(bid(4))], [[bid(4), bid(2)], 0, null], 'өнгөрсөн нь ажиглалтад үлдэнэ');
  // Ирээгүй хүний цагийг хойшлуулсан: дараагийн уншилтаар жагсаалтад буцаж гарна; буцааж өнгөрсөн болговол тэр дороо алга болно
  e.fub.set(bid(4), { startMs: T0 + 6 * DAY, endMs: T0 + 6 * DAY + 20 * MIN });
  await e.pass(REREAD_MS + 10 * MIN);
  assert.deepEqual((await ahead(e)).pilot.map((x) => x.id), [bid(2), bid(4)]);
  e.fub.set(bid(4), { startMs: T0 + 50 * HOUR, endMs: T0 + 50 * HOUR + 20 * MIN });
  assert.deepEqual((await ahead(e)).pilot.map((x) => x.id), [bid(2)]);
  // Бүртгэх боломжгүй болсон нь (runner.js adopt татгалзана) харагдахгүй: UB Beauty-д өөр үйлчилгээ болгосон, устгасан
  const { service } = e.fub.rows.get(bid(2));
  e.fub.set(bid(2), { service: 'oor-uilchilgee' });
  assert.deepEqual((await ahead(e)).pilot, []);
  e.fub.set(bid(2), { service });
  assert.deepEqual((await ahead(e)).pilot.map((x) => x.id), [bid(2)]);
  e.fub.rows.delete(bid(2));
  assert.deepEqual([(await ahead(e)).pilot, (await adopt(e, 2)).status], [[], 404]);
  // Хойшлуулаагүй бол PILOT_KEEP_MS-ийн дараа баримтаас гарна (UB Beauty «алга» гэсэн нь — түлхүүр түр буруу байж болох тул — цаг нь хүртэл үлдэнэ)
  await e.pass(PILOT_KEEP_MS + HOUR, HOUR);
  assert.deepEqual(await listed(e), [bid(2)]);
});

test('«Туршилт»-ын үед бүртгэх: загвартай урилга үйлчлүүлэгч, эмч хоёрт очно; асуумж бэлэн байсан ч ЯВАХГҮЙ — холбоос, сануулга, «бөглөөгүй» тэмдэг, асуумжийн хуудас бүгд хаалттай', async () => {
  const e = await trial();
  e.stray(bid(2), { startMs: T0 + 2 * DAY, phone: '77001122' });
  await e.pass(WAIT_MS + 5 * MIN);
  assert.deepEqual([(await adopt(e, 9)).status, (await adopt(e, 2, 'буруу')).body.error], [404, 'bad_email'], 'жагсаалтад байхгүй захиалгыг бүртгэхгүй');
  const r = await adopt(e, 2);
  const v = r.body.visit;
  assert.deepEqual([r.status, v.invite, v.email, v.forms, v.noForm, v.test, v.sample, v.flags], [200, 'sent', GUEST_MAIL, false, true, false, false, []]);
  const c = e.doc(bid(2));
  assert.deepEqual([c.state, c.test, c.form.off, c.consent.at, c.firstName], ['booked', false, true, 0, 'Б.Болд'], 'жинхэнэ үзлэг; мэдэгдлийг чагтлаагүй');
  // Захидал: хүн бүрд нэг, Meet холбоостой, асуумжийн тухай нэг ч үггүй; календарийн тэмдэглэлд ч мөн
  const [toGuest, toDoctor] = [mailsTo(e, GUEST_MAIL), mailsTo(e, DOC1_MAIL)];
  assert.deepEqual([toGuest.length, toDoctor.length, e.g.changes.map((x) => x.kind)], [1, 1, ['invite']]);
  assert.match(toGuest[0].subject, /^Онлайн үзлэгийн урилга: /);
  for (const m of [...toGuest, ...toDoctor]) {
    assert.ok(whole(m).includes(c.inv.meet) && !whole(m).includes(FORM_LINK) && !ASKS.test(whole(m)), whole(m));
    assert.ok(!/ТУРШИЛТ|ЖИШЭЭ/.test(whole(m)), 'жинхэнэ үйлчлүүлэгчид «туршилт» гэсэн тэмдэггүй');
  }
  assert.ok(!ASKS.test(e.live()[0].description) && !e.live()[0].description.includes(FORM_LINK));
  // Жагсаалтаас гарч, ердийн үзлэг болсон; дахин бүртгэх боломжгүй
  const j = await ahead(e);
  assert.deepEqual([j.pilot, j.visits.map((x) => [x.id, x.forms, x.noForm]), await listed(e), (await adopt(e, 2)).status], [[], [[bid(2), false, true]], [], 404]);
  // Асуумжийн хуудас: холбоосыг нь хэн нэг нь олж авсан ч хаалттай
  const open = await e.ask('open', bid(2));
  assert.deepEqual([open.json.form.state, open.json.form.open, (await e.upload(bid(2), photoOf())).json.error, (await e.ask('submit', bid(2), { answers: {} })).json.error], ['closed', false, 'closed', 'closed']);
  // Эмчийн хуудас: хүлээх асуумжгүй гэдгийг мэднэ
  const seen = (await e.see(DOC1_MAIL, 'list')).json.ahead[0];
  assert.deepEqual([seen.id, seen.noForm, seen.form, tags(rowOf(seen))], [bid(2), true, null, [['Асуумжгүй', 'off']]]);
  // Өмнөх өдрийн сануулга явна (Meet холбоостой, асуумжгүй); «асуумжаа бөглөнө үү» сануулга, «асуумж ирээгүй» тэмдэг үзлэг эхэлтэл гарахгүй
  await e.pass(2 * DAY - HOUR - e.now() + T0, 10 * MIN);
  const all = mailsTo(e, GUEST_MAIL);
  assert.deepEqual(all.map((m) => m.subject.replace(/:.*/, '')), ['Онлайн үзлэгийн урилга', 'Онлайн үзлэг маргааш']);
  assert.ok(whole(all[1]).includes(c.inv.meet) && !whole(all[1]).includes(FORM_LINK) && !ASKS.test(whole(all[1])), whole(all[1]));
  const near = (await ahead(e)).visits[0];
  assert.deepEqual([near.flags, near.forms, mailsTo(e, DOC1_MAIL).length], [[], false, 1]);
  // Ажилтны өглөөний захидал энэ үзлэгийг «асуумж ирээгүй» гэж тэмдэглэхгүй
  const morning = mailsTo(e, STAFF);
  assert.ok(morning.length >= 1 && morning.every((m) => !ASKS.test(whole(m))), morning.map(whole).join('\n---\n'));
});

test('эмч хаягаа баталгаажуулаагүй: жагсаалт урьдчилж хэлнэ; урилга зөвхөн үйлчлүүлэгчид очиж, үзлэг улаанаар тэмдэглэгдэн ажилтанд мэдэгдэнэ; эмч нэвтэрмэгц урилга нь өөрөө очно', async () => {
  const e = await trial({ seen: [DOC2_MAIL] });
  e.stray(bid(2), { startMs: T0 + 2 * DAY });
  e.stray(bid(3), { startMs: T0 + 3 * DAY, doctor: DOC2 });
  await e.pass(WAIT_MS + 5 * MIN);
  assert.deepEqual((await ahead(e)).pilot.map((x) => [x.id, x.doctor, x.toDoctor]), [[bid(2), DOC1.name, false], [bid(3), DOC2.name, true]]);
  const v = (await adopt(e, 2)).body.visit;
  assert.deepEqual([v.invite, v.flags, v.doctorEmail, v.doctorWaits, mailsTo(e, GUEST_MAIL).length, mailsTo(e, DOC1_MAIL).length], ['sent', ['doctor_email'], '', true, 1, 0]);
  await e.pass(10 * MIN);
  assert.deepEqual([(await act(e, { action: 'alerts' })).body.count, mailsTo(e, STAFF).map((m) => m.subject.slice(0, 11))], [1, ['Шийдэх зүйл']], 'жинхэнэ үзлэгийн асуудал: ажилтан мэднэ');
  // Эмч www.skinaid.mn/admin/online-д нэг удаа нэвтэрсэн
  e.setSeen([DOC1_MAIL, DOC2_MAIL]);
  await e.pass(HOUR);
  const toDoctor = mailsTo(e, DOC1_MAIL);
  assert.deepEqual([toDoctor.length, ASKS.test(whole(toDoctor[0] ?? { subject: '', 'text/plain': 'асуумж', 'text/html': '' })), (await ahead(e)).visits[0].flags], [1, false, []]);
});

test('«Жагсаалтаас хасах»: дахин гарч ирэхгүй, хэнд ч юу ч явахгүй; модулийг нээхэд ердийн ажиглалт шинээр эхэлж, цаг нь болоогүй нь үүрэг болно; нээлттэй үед «Туршилт»-ын жагсаалт ажиллахгүй, бүртгэвэл асуумжтай', async () => {
  const e = await trial();
  e.stray(bid(2), { startMs: T0 + 2 * DAY });
  e.stray(bid(3), { startMs: T0 + 3 * DAY });
  await e.pass(WAIT_MS + 5 * MIN);
  const r = await act(e, { action: 'unlinked-done', id: bid(2), pilot: true });
  assert.deepEqual([r.status, r.body.when, r.body.pilot.map((x) => x.id), r.body.count], [200, 'ahead', [bid(3)], 0]);
  await e.pass(2 * HOUR);
  assert.deepEqual([await listed(e), e.g.mails.length, e.doc(bid(2)), (await adopt(e, 2)).status], [[bid(3)], 0, null, 404]);
  // Нээсэн: «Туршилт»-ын жагсаалтаар бүртгэхгүй — шалгагч ердийн жагсаалтыг гаргах хүртэл «алга»
  e.setSettings({ mode: 'on', alertEmail: STAFF });
  e.clock.t += 31_000;
  assert.deepEqual([(await adopt(e, 3)).status, (await ahead(e)).pilot], [404, undefined]);
  const frozen = JSON.stringify(pilotDoc(e));
  e.stray(bid(4), { startMs: T0 + 4 * DAY });
  await e.pass(WAIT_MS + 10 * MIN);
  assert.deepEqual([(await e.unlinked.list()).map((x) => x.id), JSON.stringify(pilotDoc(e)), (await act(e, { action: 'alerts' })).body.count], [[bid(2), bid(3), bid(4)], frozen, 3]);
  assert.equal(mailsTo(e, STAFF).filter((m) => m.subject.startsWith('Шийдэх зүйл')).length >= 1, true, 'нээлттэй үед бүртгэлгүй үзлэг бол ажилтны үүрэг');
  const alert = (await act(e, { action: 'visits', when: 'alert' })).body;
  assert.deepEqual([alert.unlinked.map((x) => x.id), alert.unlinked.some((x) => 'plain' in x)], [[bid(2), bid(3), bid(4)], false]);
  // Нээлттэй үед бүртгэсэн: ердийнхөөрөө, асуумжийн холбоостой
  const v = (await adopt(e, 3)).body.visit;
  assert.deepEqual([v.forms, v.noForm, e.doc(bid(3)).form.off, whole(mailsTo(e, GUEST_MAIL)[0]).includes(FORM_LINK)], [true, false, false, true]);
});

test('нээлттэй байгаад «Туршилт» руу буцаасан: өмнөх бүртгэлгүй үзлэг «Шийдэх»-дээ үлдэнэ (тоо, мөр), гэхдээ одоо бүртгэвэл асуумж явахгүй гэдгийг мөр нь хэлнэ; бүртгэхэд хоёр жагсаалтаас хоёулангаас гарна', async () => {
  const e = await trial({ settings: { mode: 'on' } });
  await e.sweep();
  e.stray(bid(2), { startMs: T0 + 2 * DAY });
  await e.pass(WAIT_MS + 10 * MIN);
  assert.deepEqual((await e.unlinked.list()).map((x) => x.id), [bid(2)]);
  e.setSettings({ mode: 'test', alertEmail: STAFF });
  await e.pass(WAIT_MS + 10 * MIN);
  e.stray(bid(3), { startMs: T0 + 3 * DAY });
  e.stray(bid(4), { startMs: T0 + 4 * DAY });
  await e.pass(WAIT_MS + 10 * MIN);
  // «Шийдэх»-д байгаа нь «Ирэх»-д давхар гарахгүй (баримтад нь байсан ч); «Туршилт»-ын үед орж ирсэн нь зөвхөн «Ирэх»-д
  const alert = (await act(e, { action: 'visits', when: 'alert' })).body;
  assert.deepEqual([alert.unlinked.map((x) => [x.id, x.plain]), alert.count, (await ahead(e)).pilot.map((x) => x.id), await listed(e)], [[[bid(2), true]], 1, [bid(3), bid(4)], [bid(2), bid(3), bid(4)]]);
  const v = (await adopt(e, 2)).body.visit;
  assert.deepEqual([v.noForm, e.doc(bid(2)).form.off, await listed(e), await e.unlinked.list(), whole(mailsTo(e, GUEST_MAIL)[0]).includes(FORM_LINK)], [true, true, [bid(3), bid(4)], [], false]);
  assert.equal((await act(e, { action: 'alerts' })).body.count, 0);
  // «Шийдэх»-ийн «Шийдсэн, жагсаалтаас хасах» (хуучирсан хуудаснаас ч): аль ч жагсаалтад дахин гарахгүй
  const done = await act(e, { action: 'unlinked-done', id: bid(3) });
  assert.deepEqual([done.body.when, await listed(e), (await ahead(e)).pilot.map((x) => x.id)], ['alert', [bid(4)], [bid(4)]]);
});

test('амласнаас өөр зүйл явахгүй: горим солигдсон бол татгалзана; «Унтраалттай» үед ч асуумжгүй; өөр цонх түрүүлснийг хэлнэ; олон мөрийн үлдэгдлийг тоогоор', async () => {
  const e = await trial();
  for (const n of [2, 3, 4]) e.stray(bid(n), { startMs: T0 + n * DAY, phone: `7700110${n}` });
  await e.pass(WAIT_MS + 10 * MIN);
  // Хуучирсан хуудас: «Нээлттэй» гэж бодоод (асуумжтай) бүртгэх гэсэн → юу ч бүртгэхгүй; зөв амлалттай нь бүртгэгдэнэ
  const stale = await act(e, { action: 'unlinked-adopt', id: bid(2), email: GUEST_MAIL, plain: false });
  assert.deepEqual([stale.status, stale.body.error, e.doc(bid(2)), e.g.mails.length, await listed(e)], [409, 'changed', null, 0, [bid(2), bid(3), bid(4)]]);
  const fine = await act(e, { action: 'unlinked-adopt', id: bid(2), email: GUEST_MAIL, plain: true });
  assert.deepEqual([fine.status, fine.body.already, e.doc(bid(2)).form.off], [200, undefined, true]);
  // Өөр цонх түрүүлсэн (жагсаалтад нь дахин орсон гэж үзье): шинэ хаяг руу юу ч явахгүй, хариу нь үүнийг хэлнэ
  const cur = await e.store.unlinked(true);
  await e.store.saveUnlinked({ ...cur.data, list: [...cur.data.list, { id: bid(2), startMs: T0 + 2 * DAY, endMs: T0 + 2 * DAY + 20 * MIN, doctor: DOC1.name, why: '', told: false, next: 0 }] }, cur.stamp, true);
  const late = await act(e, { action: 'unlinked-adopt', id: bid(2), email: 'oor@example.org', plain: true });
  assert.deepEqual([late.status, late.body.already, late.body.visit.email, mailsTo(e, 'oor@example.org').length], [200, true, GUEST_MAIL, 0]);
  // Нээлттэй болсон: «Туршилт»-ын мөрөөс «Асуумж явахгүй» гэж амлаад бүртгэхгүй (ердийн жагсаалтад орсны дараа ч)
  e.setSettings({ mode: 'on', alertEmail: STAFF });
  await e.pass(WAIT_MS + 10 * MIN);
  const opened = await act(e, { action: 'unlinked-adopt', id: bid(3), email: GUEST_MAIL, plain: true });
  assert.deepEqual([opened.status, opened.body.error, e.doc(bid(3)), (await act(e, { action: 'visits', when: 'alert' })).body.unlinked.map((x) => [x.id, x.plain, x.toDoctor])], [409, 'changed', null, [[bid(3), undefined, undefined], [bid(4), undefined, undefined]]]);
  // «Унтраалттай»: «Шийдэх»-ийн мөр асуумжгүйгээр бүртгэгдэнэ (асуумж зөвхөн нээлттэй үед), цонх нь эмчид очих эсэхийг мэднэ
  e.setSettings({ mode: 'off', alertEmail: STAFF });
  await e.pass(MIN);                                                                                 // жагсаалтын уншилт тохиргоог 30 с санадаг (бүртгэх нь сангаас шууд)
  const off = (await act(e, { action: 'visits', when: 'alert' })).body.unlinked;
  assert.deepEqual(off.map((x) => [x.id, x.plain, x.toDoctor, x.doctorSaved]), [[bid(3), true, true, true], [bid(4), true, true, true]]);
  const quiet = await act(e, { action: 'unlinked-adopt', id: bid(3), email: 'gurav@example.org', plain: true });
  assert.deepEqual([quiet.status, e.doc(bid(3)).form.off, mailsTo(e, 'gurav@example.org').map((m) => ASKS.test(whole(m)))], [200, true, [false]]);
});

test('олон мөр: эхний хэдийг л UB Beauty-ээс уншиж харуулна, үлдсэнийг тоогоор; хүлээгдэж буйг хасахад дахин гарахгүй', async () => {
  const e = await trial();
  for (let n = 1; n <= 14; n += 1) e.stray(bid(n), { startMs: T0 + DAY + n * HOUR });
  e.stray(bid(20), { startMs: T0 + 5 * DAY, status: 'pending_payment', pay: 'pending' });
  await e.pass(WAIT_MS + 10 * MIN);
  const j = await ahead(e);
  assert.deepEqual([j.pilot.length, j.pilot[0].id, j.pilotMore, j.pilot.every((x) => x.name && x.toDoctor !== null)], [12, bid(1), 2, true]);
  // Харуулах боломжгүй болсон мөрүүд (төлбөр нь буцсан) дараагийнхаа байрыг эзлэхгүй
  for (let n = 1; n <= 12; n += 1) e.fub.set(bid(n), { pay: 'pending' });
  const k = await ahead(e);
  assert.deepEqual([k.pilot.map((x) => x.id), k.pilotMore], [[bid(13), bid(14)], undefined]);
  for (let n = 1; n <= 12; n += 1) e.fub.set(bid(n), { pay: 'paid' });
  // Төлбөр хүлээж буй (жагсаалтад ороогүй) захиалгыг «Шийдэх»-ээс биш, шууд хассан ч дараа төлөгдөхөд дахин гарахгүй
  assert.deepEqual(readUnlinked(pilotDoc(e)).todo.map((x) => x.id), [bid(20)]);
  await e.pilot.drop([bid(20)]);
  e.fub.pay(bid(20));
  await e.pass(HOUR, 10 * MIN);
  assert.deepEqual([readUnlinked(pilotDoc(e)).todo, (await listed(e)).includes(bid(20))], [[], false]);
});

test('цэвэр: асуумжгүй үзлэгийн тэмдэг (`form.off`) уншигдаж, хадгалагдана — устгасны дараа ч; түүнд асуумж хэзээ ч нээгдэхгүй, сануулга, «бөглөөгүй» тэмдэг гарахгүй', () => {
  assert.deepEqual([readForm({}).off, readForm({ off: true }).off, readForm({ off: 'true' }).off], [false, true, false]);
  const base = { state: 'booked', startMs: T0 + 2 * HOUR, endMs: T0 + 2 * HOUR + 20 * MIN, email: GUEST_MAIL, doctorId: DOC1.id, bookedAt: T0 - DAY, ub: { status: 'confirmed', pay: 'paid', at: T0 } };
  const [off, on] = [readConsult(bid(1), { ...base, form: { off: true } }), readConsult(bid(1), base)];
  assert.deepEqual([formOpen(off, T0), formOpen(on, T0)], [false, true]);
  assert.deepEqual([erased(off, T0, true).off, erased(off, T0).off, erased(on, T0, true).off], [true, true, false], 'мэдээллийг нь устгасан ч асуумж нээгдэхгүй хэвээр');
  const settings = { forms: true, doctors: [{ id: DOC1.id, name: DOC1.name, email: DOC1_MAIL, ok: true }], openMeet: false };
  assert.deepEqual([flagsOf(off, settings, T0).includes('no_form'), flagsOf(on, settings, T0).includes('no_form')], [false, true]);
  assert.deepEqual([wantedNote(off, settings, 'soon', T0), wantedNote(off, settings, 'photos', T0)], [null, null]);
});

test('админы бичвэр: «Туршилт»-ын мөр улаан биш, юу хийхийг хэлнэ; цонх нь хэнд юу очихыг нэрлэнэ — эмчид очихгүй бол анхааруулна; асуумж явахгүйг нуухгүй', () => {
  const row = { id: bid(2), lost: true, pilot: true, plain: true, flags: ['pilot'], doctor: DOC1.name, toDoctor: true };
  assert.deepEqual([visitBadges(row), flagRows(row.flags, []).map((f) => f.urgent), URGENT.includes('pilot')], [[['Урилга яваагүй', 'wait']], [false], false]);
  assert.match(FLAGS.pilot, /^Сайтаас захиалж төлсөн онлайн үзлэг\. И-мэйл хаяг нь манайд алга тул урилга яваагүй\./);
  assert.deepEqual(visitBadges({ lost: true, why: '' }), [['Бүртгэлгүй', 'err']], 'нээлттэй үеийн мөр хэвээр');
  // Дэлгэрэнгүйн тайлбар
  assert.equal(lostHint(row), 'Үйлчлүүлэгч рүү залгаж, и-мэйлийг нь асуугаад энд бичнэ үү. Бүртгэмэгц Google Meet холбоостой урилга өөрөө очно. Асуумж явахгүй.');
  assert.equal(lostHint({ lost: true }), 'Үйлчлүүлэгч рүү залгаж, и-мэйлийг нь асуугаад энд бичнэ үү. Бүртгэмэгц урилга, асуумж өөрөө очно.');
  assert.equal(lostHint({ lost: true, plain: true }), lostHint(row), '«Шийдэх»-ийн мөрийг «Туршилт»-ын үед бүртгэхэд ч мөн адил');
  assert.match(lostHint({ lost: true, pilot: true, over: true }), /^Цаг нь өнгөрсөн тул урилга илгээх боломжгүй/);
  assert.deepEqual([pilotDoctor(row), pilotDoctor({ toDoctor: false, doctorSaved: true }), pilotDoctor({ toDoctor: false, doctorSaved: false }), pilotDoctor({ toDoctor: null }), pilotDoctor({})],
    ['урилга эмчид мөн очно', 'хаягаа баталгаажуулаагүй тул урилга ЭМЧИД ОЧИХГҮЙ', 'и-мэйл хаяг нь бүртгэлгүй тул урилга ЭМЧИД ОЧИХГҮЙ', '', '']);
  // UB Beauty уншигдаагүй мөр: хэн болох нь мэдэгдэхгүй тул бүртгүүлэхгүй — дахин ачаалуулна
  assert.deepEqual([pilotBlind({ ...row, toDoctor: null }), pilotBlind(row), pilotBlind({ lost: true, plain: true, toDoctor: null })], [true, false, false]);
  assert.equal(lostHint({ ...row, toDoctor: null }), 'UB Beauty-ээс уншиж чадсангүй. Түр хүлээгээд хуудасны дээд талын «Дахин ачаалах» дарна уу.');
  // Бүртгэхийн өмнөх цонх
  const yes = adoptDialog(row, GUEST_MAIL, '');
  assert.deepEqual([yes.title, yes.confirm, yes.body.filter(Boolean)], ['Бүртгэж, урилга илгээх үү?', 'Бүртгэж илгээх', [`Google Meet холбоостой урилга ${GUEST_MAIL} хаяг руу очно. Асуумж явахгүй.`, `Эмчид (${DOC1.name}) мөн урилга очно.`]]);
  const no = adoptDialog({ ...row, toDoctor: false, doctorSaved: true }, GUEST_MAIL, 'АНХААР: x биш үү?');
  assert.match(no.body[1], /^АНХААР: эмч \(Зохиомол эмч Нэг\) хаягаа баталгаажуулаагүй тул урилга ЭМЧИД ОЧИХГҮЙ\. Цагийг нь эмчид утсаар хэлнэ үү\./);
  assert.equal(no.body[2], 'АНХААР: x биш үү?');
  assert.match(adoptDialog({ ...row, toDoctor: false, doctorSaved: false }, GUEST_MAIL).body[1], /^АНХААР: эмчийн \(Зохиомол эмч Нэг\) и-мэйл хаяг «Тохиргоо»-нд алга тул урилга ЭМЧИД ОЧИХГҮЙ\./);
  assert.match(adoptDialog({ lost: true, plain: true, toDoctor: null, doctor: '' }, GUEST_MAIL).body[1], /^Урилга эмчид очих эсэхийг одоо мэдэх боломжгүй/, 'мэдэхгүй бол мэдэхгүй гэдгээ хэлнэ');
  assert.deepEqual(adoptDialog({ lost: true }, GUEST_MAIL, ''), { title: 'Энэ үзлэгийг бүртгэх үү?', body: [`Урилга, асуумж ${GUEST_MAIL} хаяг руу очно.`, ''], confirm: 'Бүртгэх', cancel: 'Болих' });
  // Хасахын өмнөх цонх
  assert.deepEqual(dropDialog(row).body, ['Хасвал энэ үзлэг энд дахин гарахгүй, буцааж гаргах боломжгүй. Систем урилга илгээхгүй.', 'UB Beauty дахь захиалга, төлбөр хэвээр үлдэнэ.']);
  assert.deepEqual([dropDialog({ lost: true, why: 'refund' }).body.length, dropDialog({ lost: true }).body.length], [1, 2]);
  // Бүртгэсний дараах дэлгэрэнгүй, эмчийн хуудас
  const when = () => 'T';
  assert.equal(formText({ state: 'booked', noForm: true, forms: false, endMs: T0 }, T0 - 1, when), 'Явуулаагүй (онлайн үзлэг нээгдээгүй үед гараар бүртгэсэн)');
  assert.deepEqual([formText({ state: 'cancelled', noForm: true }, T0, when), formText({ state: 'booked', forms: true, endMs: T0 }, T0 - 1, when)], ['', 'Хараахан ирээгүй']);
  assert.deepEqual([tags({ noForm: true }), tags({ quiet: true, noForm: true }), tags({})], [[['Асуумжгүй', 'off']], [['Асуумж устгасан', 'off']], [['Асуумж ирээгүй', 'wait']]]);
  assert.equal(rowOf({ id: 'x', noForm: true, extra: 1 }).noForm, true);
});
