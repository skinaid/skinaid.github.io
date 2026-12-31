// «Онлайн үзлэг» — захиалга → төлбөр → урилга (api/_lib/consult/flow.js, store.js, runner.js, sweep.js) ЖИНХЭНЭ кодоор, хуурамч сан,
// Google, UB Beauty-тэй: хөтчөө хаасан, хожуу төлсөн, зэрэг ирсэн, хариу нь алдагдсан, цаг шилжсэн, эмч / и-мэйл солигдсон, цуцлагдсан,
// Google тасарсан, UB Beauty ажиллахгүй, Meet холбоос хойшилсон, хадгалах хугацаа дууссан. Гол шалгуур: нэг үзлэгт НЭГ календарийн
// тэмдэглэл (`e.g.changes` = түүний зочдын жагсаалтын өөрчлөлт бүр). Хүнд очсон захидал = consult-letters.test.mjs.
// Сүлжээгүй. Бүх нэр, утас, хаяг ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  decide, eventId, isOver, KEEP_CLOSED_MS, KEEP_UNPAID_MS, KEEP_UNSURE_MS, KEEP_VISIT_MS, LEASE_MS, planInvite, purgeAt, readConsult, retryDelay, schedule, SETTLE_MS, wantedInvite,
} from '../../api/_lib/consult/flow.js';
import { readSettings } from '../../api/_lib/consult/settings.js';
import { createConsultStore } from '../../api/_lib/consult/store.js';
import { createConsultCron, GOOGLE_CHECK_MS, JOBS_UNTIL_MS, PARK_MS, RETRY_MS, START_UNTIL_MS } from '../../api/_lib/consult/sweep.js';
import { createConsultRuntime } from '../../api/_lib/consult/wiring.js';
import { CONSULT_SERVICE_ID } from '../../assets/js/consult-rules.js';
import { bid, consultEnv, CRON_SECRET, DAY, DOC1, DOC1_MAIL, DOC2, DOC2_MAIL, GUEST, HOUR, MIN, SENDER, T0, TOKEN_KEY, UB_KEY } from './_consult-env.mjs';
import { SCOPES } from './_fake-google.mjs';

const ID = bid(1);
const VISIT_AT = T0 + 2 * DAY;
/** Календарь, шуудан руу хийсэн хүсэлтүүд (өдөрт нэг удаагийн холболтын шалгалт = oauth2 — үүнд орохгүй) */
const guestCalls = (e) => e.g.calls.filter((x) => !x.url.startsWith('https://oauth2.')).map((x) => `${x.method} ${x.url}`);
const inviteTo = (e, kind) => e.g.changes.filter((x) => x.kind === kind).flatMap((x) => x.to).sort();
const mailed = (e, from = 0) => e.g.mails.slice(from).map((m) => m.to).sort();
const BOTH = [GUEST.email, DOC1_MAIL].sort();

// ── Үндсэн урсгал ────────────────────────────────────────────────────────────

test('бүртгэх → төлөх → урилга: үйлчлүүлэгч, эмч хоёрт НЭГ урилга, sales хаягаас; санд утас алга, урилгад захиалгын дугаар алга', async () => {
  const e = await consultEnv();
  const token = await e.register(ID);
  let d = e.doc(ID);
  assert.equal(d.state, 'awaiting');
  assert.deepEqual([d.lastName, d.firstName, d.email, d.doctorId, d.startMs, d.test], ['Бат', 'Болд', GUEST.email, DOC1.id, VISIT_AT, true]);
  assert.equal(d.consent.rev, e.rev);
  assert.match(d.consent.refund, /^Төлсөн төлбөрийг буцаан олгохгүй/);
  // Төлөөгүй: хэдэн ч удаа асуусан урилга явахгүй
  for (let i = 0; i < 3; i += 1) {
    e.clock.t += 5_000;
    const r = await e.status(ID, token);
    assert.deepEqual([r.visit.state, r.visit.invite, r.visit.email, r.visit.fixesLeft], ['awaiting', { state: 'none', meet: '' }, 'b•••@example.com', 3]);
  }
  assert.equal(e.g.calls.length, 0, 'төлөхөөс өмнө Google рүү юу ч явахгүй');
  // Төлөв өөрчлөгдөөгүй асуулт бүр санд бичихгүй
  assert.equal(e.ffs.calls.filter((c) => c.url.endsWith(':commit')).length, 1, 'зөвхөн бүртгэх үеийн бичилт');

  e.fub.pay(ID);
  e.clock.t += 5_000;
  const r = await e.status(ID, token);
  assert.equal(r.visit.state, 'booked');
  assert.equal(r.visit.invite.state, 'sent');
  assert.match(r.visit.invite.meet, /^https:\/\/meet\.google\.com\//);
  assert.equal(r.visit.doctor, DOC1.name);
  assert.deepEqual(e.g.changes, [{ id: eventId(ID, 1), kind: 'invite', from: SENDER, to: [GUEST.email, DOC1_MAIL] }]);
  const [ev] = e.live();
  assert.equal(ev.summary, 'SkinAid — Онлайн үзлэг');
  assert.equal(ev.start.dateTime, new Date(VISIT_AT).toISOString());
  assert.ok(ev.description.includes('Үйлчлүүлэгч: Бат Болд') && ev.description.includes(`Эмч: ${DOC1.name}`));
  assert.ok(ev.description.includes(`• ${d.consent.refund}`) && ev.description.includes(`• ${d.consent.reschedule}`), 'чагталсан бичвэр урилгад');
  assert.ok(!ev.description.includes('асуумж') && !ev.description.includes('ҮЗЛЭГИЙН ӨМНӨ'), 'асуумжийн шат хараахан байхгүй — амлахгүй');
  assert.ok(!JSON.stringify(ev).includes(ID), 'захиалгын дугаар урилгад орохгүй');
  // Дараагийн асуултууд, шалгагч дахин илгээхгүй
  for (let i = 0; i < 4; i += 1) { e.clock.t += 5_000; await e.status(ID, token); }
  await e.pass(2 * HOUR);
  assert.deepEqual([e.g.changes.length, mailed(e)], [1, BOTH]);
  assert.equal(e.live().length, 1);
  d = e.doc(ID);
  assert.deepEqual([d.inv.state, d.inv.gen, d.inv.tries, d.ub.status, d.ub.pay], ['sent', 1, 0, 'confirmed', 'paid']);
  // Утасны дугаар санд, Google-д, лог-д хаана ч байхгүй
  assert.ok(!JSON.stringify(e.ffs.calls).includes(GUEST.phone));
  assert.ok(!JSON.stringify(e.g.calls).includes(GUEST.phone));
  assert.deepEqual(e.logs, []);
});

test('хөтчөө шууд хаасан: төлбөр орсныг шалгагч 5 минутын дотор мэдэж урилга илгээнэ; дараа нээсэн хөтөч «илгээсэн» гэж харна', async () => {
  const e = await consultEnv();
  const token = await e.register(ID);
  e.fub.pay(ID);
  await e.pass(5 * MIN);
  assert.deepEqual(inviteTo(e, 'invite'), [GUEST.email, DOC1_MAIL].sort());
  assert.equal(e.doc(ID).state, 'booked');
  // Өөр instance (кэшгүй), өөр төхөөрөмж
  const r = await e.status(ID, token, { handler: e.instance().site });
  assert.equal(r.visit.invite.state, 'sent');
  assert.equal(e.g.changes.length, 1);
});

test('төлөөгүй: 15 минутын дараа цуцлагдана → урилга явахгүй, 24 цагийн дотор нэр, хаяг устна', async () => {
  const e = await consultEnv();
  const token = await e.register(ID);
  await e.pass(20 * MIN);
  e.fub.set(ID, { status: 'cancelled', pay: 'expired' });
  await e.pass(10 * MIN);
  assert.equal(e.doc(ID).state, 'lapsed');
  assert.equal((await e.status(ID, token)).visit.state, 'lapsed');
  await e.pass(KEEP_UNPAID_MS, 30 * MIN);
  assert.equal(e.doc(ID), null, '24 цагийн дараа баримт алга');
  assert.deepEqual(await e.status(ID, token), { ok: false, error: 'not_found' });
  assert.deepEqual(guestCalls(e), [], 'календарь, захидлын нэг ч хүсэлт явсангүй');
  // Төлөөгүй нь тодорхой болсны дараа UB Beauty уншигдахгүй (түлхүүр алга) болсон ч устгал нэг өдрөөс илүү хойшлохгүй
  await e.register(bid(2));
  e.fub.set(bid(2), { status: 'cancelled', pay: 'expired' });
  await e.pass(30 * MIN);
  e.fub.state.fail = { status: 401, body: { error: { code: 'INVALID_KEY' } } };
  await e.pass(KEEP_UNPAID_MS + DAY + HOUR, 30 * MIN);
  assert.equal(e.doc(bid(2)), null);
});

test('төлсөн байж болзошгүй (UB Beauty хоногоор уншигдаагүй / «олдсонгүй» / эмнэлгийн баталгаа хүлээсэн): 24 цагт УСТАХГҮЙ, админд тэмдэгтэй; тодорхой болмогц урилга явна', async () => {
  for (const [fail, flag] of [[{ status: 401, body: { error: { code: 'INVALID_KEY' } } }, 'ub_error'], [new TypeError('fetch failed'), 'ub_error'], [{ status: 404, body: { error: { code: 'NOT_FOUND' } } }, 'missing']]) {
    const e = await consultEnv();
    await e.register(ID, {}, { startMs: T0 + 6 * DAY });
    e.fub.pay(ID);
    e.fub.state.fail = fail;
    await e.pass(3 * DAY, 30 * MIN);
    const [v] = (await e.admin.handle({ action: 'visits' }, { email: 'x' }, e.now())).body.visits;
    assert.deepEqual([v.state, v.flags], ['awaiting', [flag, 'stuck']]);
    e.fub.state.fail = null;
    await e.pass(40 * MIN);
    assert.deepEqual(inviteTo(e, 'invite'), [GUEST.email, DOC1_MAIL].sort());
  }
  // Хэзээ ч тодорхой болоогүй ч үүрд үлдэхгүй: үзлэгийн өдрөөс хойш
  const e = await consultEnv();
  await e.register(ID, {}, { startMs: T0 + 6 * DAY });
  e.fub.state.fail = new TypeError('fetch failed');
  e.clock.t = T0 + 9 * DAY;
  await e.sweep();
  assert.ok(e.doc(ID));
  e.clock.t = T0 + 10 * DAY + HOUR;
  await e.sweep();
  assert.equal(e.doc(ID), null);
  // Эмнэлэг цагийг гараар баталгаажуулдаг горим: хоногийн дараа баталгаажуулсан ч урилга явна
  const r = await consultEnv();
  await r.register(ID, {}, { startMs: T0 + 6 * DAY, status: 'pending_confirmation', pay: '' });
  await r.pass(26 * HOUR, 30 * MIN);
  r.fub.set(ID, { status: 'confirmed', pay: 'paid' });
  await r.pass(40 * MIN);
  assert.equal(r.g.changes.length, 1);
});

test('хугацаа дууссаны дараа төлсөн (refund_required): урилга явахгүй, админд тэмдэглэгдэж, маргаан шийдэх 90 хоног хадгална', async () => {
  const e = await consultEnv();
  const token = await e.register(ID);
  e.fub.set(ID, { status: 'cancelled', pay: 'expired' });
  await e.pass(30 * MIN);
  e.fub.set(ID, { pay: 'refund_required' });
  await e.pass(2 * HOUR);
  const d = e.doc(ID);
  assert.deepEqual([d.state, d.refund], ['lapsed', true]);
  const v = (await e.status(ID, token)).visit;
  assert.deepEqual([v.state, v.refund, v.invite.state], ['lapsed', true, 'none']);
  const list = await e.admin.handle({ action: 'visits', when: 'ahead' }, { email: 'x' }, e.now());
  assert.deepEqual(list.body.visits[0].flags, ['refund']);
  await e.pass(3 * DAY, HOUR);
  assert.ok(e.doc(ID), '24 цагийн дараа ч үлдэнэ');
  assert.deepEqual(guestCalls(e), []);
  assert.ok(purgeAt(readConsult(ID, d), e.now()) >= d.createdAt + KEEP_CLOSED_MS);
});

test('хожуу төлбөр UB Beauty-д БАТАЛГААЖСАН бол (хугацаа дуусах агшинд төлсөн): «төлөөгүй» гэж тэмдэглэснээс буцаж урилга явна', async () => {
  const e = await consultEnv();
  await e.register(ID);
  e.fub.set(ID, { status: 'cancelled', pay: 'expired' });
  await e.pass(30 * MIN);
  assert.equal(e.doc(ID).state, 'lapsed');
  e.fub.pay(ID);
  await e.pass(HOUR + 5 * MIN);
  assert.equal(e.doc(ID).state, 'booked');
  assert.equal(e.g.changes.length, 1);
});

// ── Давхар илгээлтгүй ───────────────────────────────────────────────────────

test('зэрэг ирсэн ажлууд (хөтөч × 3, шалгагч, өөр instance) → урилга яг НЭГ', async () => {
  const e = await consultEnv();
  const token = await e.register(ID);
  e.fub.pay(ID);
  e.clock.t += 5 * MIN;
  const others = [e.instance(), e.instance(), e.instance()];
  await Promise.all([
    e.status(ID, token), e.sweep(others[0].cron), e.status(ID, token, { handler: others[1].site }), e.sweep(others[2].cron), e.status(ID, token),
    others[1].runner.advance(ID), others[2].runner.advance(ID, { force: true }),
  ]);
  await e.pass(30 * MIN);
  assert.equal(e.g.changes.length, 1);
  assert.equal(e.live().length, 1);
  assert.equal(e.doc(ID).inv.state, 'sent');
});

test('Google тэмдэглэлийг үүсгэсэн боловч хариу нь алдагдсан: түрээс дуустал дахин оролдохгүй, дараа нь уншаад «бичсэн» гэж мэднэ — давхар урилгагүй', async () => {
  for (const lost of [Object.assign(new Error('t'), { name: 'TimeoutError' }), new TypeError('fetch failed')]) {
    const e = await consultEnv();
    const token = await e.register(ID);
    e.fub.pay(ID);
    // Google тэмдэглэлийг ҮҮСГЭСЭН, зөвхөн хариу нь ирээгүй
    e.hooks.beforeGoogle = async (url, init) => {
      if (init.method !== 'POST' || !url.includes('/events')) return;
      e.hooks.beforeGoogle = null;
      await e.g.fetchImpl(url, init);
      throw lost;
    };
    e.clock.t += 5_000;
    const r = await e.status(ID, token);
    assert.equal(r.visit.invite.state, 'sending');
    assert.equal(e.doc(ID).inv.state, 'sending');
    e.clock.t += 30_000;
    await e.status(ID, token);
    assert.equal(e.g.changes.length, 1, 'түрээс дуусаагүй байхад дахин оролдохгүй');
    await e.pass(10 * MIN);
    assert.equal(e.doc(ID).inv.state, 'sent');
    assert.match(e.doc(ID).inv.meet, /^https:\/\/meet/);
    assert.deepEqual([e.g.changes.length, mailed(e)], [1, BOTH], 'давхар урилга явсангүй');
    assert.equal(e.live().length, 1);
  }
});

test('Meet-ийг нээлттэй болгож БАЙХ агшинд и-мэйл зассан: хөнгөн алхмын үр дүн өөр ажлын «илгээж байна» тэмдэг, түрээсийг дарахгүй', async () => {
  const e = await consultEnv({ settings: { openMeet: true }, scopes: [SCOPES.calendar, SCOPES.gmail, SCOPES.meet] });
  const token = await e.register(ID);
  e.fub.pay(ID);
  const other = e.instance();
  e.hooks.beforeGoogle = async (url) => {
    if (!url.startsWith('https://meet.googleapis.com')) return;
    // Өөр instance: шинэ хаягтай урилга Google-д БИЕЛСЭН ч хариу нь алдагдсан
    e.hooks.beforeGoogle = async (u, init) => {
      if (init.method !== 'PATCH' || !u.includes('/events/')) return;
      e.hooks.beforeGoogle = null;
      await e.g.fetchImpl(u, init);
      throw new TypeError('fetch failed');
    };
    await e.post({ action: 'fix-email', id: ID, token, email: 'shine@example.com' }, { handler: other.site });
  };
  e.clock.t += 5_000;
  await e.status(ID, token);
  assert.deepEqual([e.doc(ID).inv.state, e.doc(ID).inv.leaseUntil], ['sending', e.now() + LEASE_MS]);
  await e.pass(10 * MIN);
  assert.deepEqual([e.doc(ID).inv.state, e.doc(ID).inv.access], ['sent', 'open']);
  assert.deepEqual(e.g.changes.map((x) => [x.kind, x.to]), [['invite', [GUEST.email, DOC1_MAIL]], ['cancel', [GUEST.email]], ['invite', ['shine@example.com']]]);
});

test('хүсэлт Google-д огт хүрээгүй (сүлжээ тасарсан): түрээс дууссаны дараа уншиж «алга» гэдгийг мэдээд НЭГ удаа илгээнэ', async () => {
  const e = await consultEnv();
  await e.register(ID);
  e.fub.pay(ID);
  e.g.failNext.push({ match: (u, i) => i.method === 'POST' && u.includes('/events'), throw: new TypeError('fetch failed') });
  await e.pass(5 * MIN);
  assert.equal(e.g.changes.length, 0);
  assert.deepEqual([e.doc(ID).inv.state, e.doc(ID).inv.err], ['sending', 'network']);
  await e.pass(5 * MIN);
  assert.equal(e.g.changes.length, 1);
  assert.equal(e.doc(ID).inv.state, 'sent');
  assert.deepEqual(e.logs, ['[consult] урилга: sync амжилтгүй (network)']);
});

test('функц ажлынхаа дундуур унтарсан (түрээс авсан, үр дүн бичээгүй): дараагийн шалгагч үргэлжлүүлнэ', async () => {
  const e = await consultEnv();
  await e.register(ID);
  e.fub.pay(ID);
  // Google хариулсны дараа санд бичих боломжгүй болсон (функц унтарсантай адил)
  let writes = 0;
  e.ffs.failNext.push({ match: (u) => u.endsWith(':commit') && (writes += 1) === 2, status: 500, body: { error: { code: 500, status: 'INTERNAL' } } });
  e.clock.t += 5 * MIN;
  await e.sweep();
  assert.equal(e.g.changes.length, 1);
  assert.equal(e.doc(ID).inv.state, 'sending');
  await e.pass(HOUR);
  assert.equal(e.doc(ID).inv.state, 'sent');
  assert.equal(e.g.changes.length, 1);
});

// ── Өөрчлөлт ────────────────────────────────────────────────────────────────

test('ресепшн UB Beauty-д цагийг шилжүүлсэн: тэмдэглэл шинэчлэгдэж хоёуланд нь захидал очно, Meet холбоос хэвээр, шинэ тэмдэглэл үүсэхгүй', async () => {
  const e = await consultEnv();
  const token = await e.register(ID);
  e.fub.pay(ID);
  await e.pass(5 * MIN);
  const meet = e.doc(ID).inv.meet;
  const moved = VISIT_AT + DAY;
  e.fub.set(ID, { startMs: moved, endMs: moved + 20 * MIN });
  await e.pass(20 * MIN);
  assert.deepEqual(inviteTo(e, 'update'), [GUEST.email, DOC1_MAIL].sort());
  assert.equal(e.live().length, 1);
  assert.equal(e.live()[0].start.dateTime, new Date(moved).toISOString());
  assert.equal(e.doc(ID).inv.meet, meet);
  assert.equal(inviteTo(e, 'cancel').length, 0);
  const v = (await e.status(ID, token)).visit;
  assert.deepEqual([v.startMs, v.invite.state, v.invite.meet], [moved, 'sent', meet]);
  await e.pass(2 * HOUR);
  assert.deepEqual([e.g.changes.filter((x) => x.kind === 'update').length, mailed(e, 2)], [1, BOTH], 'нэг өөрчлөлтөд нэг мэдэгдэл');
});

test('цаг зөөсний дараа зэрэг ирсэн хоёр асуулт (хоёр таб): UB Beauty-ээс уншсан нь бичнэ; уншаагүй нь түрүүлж хуваарь бичээд өөрчлөлтийг дарахгүй', async () => {
  const e = await consultEnv();
  const token = await e.register(ID);
  e.fub.pay(ID);
  e.clock.t += 5_000;
  await e.status(ID, token);
  assert.equal(e.doc(ID).inv.state, 'sent');
  for (const [n, wait] of [[1, HOUR], [2, 5 * HOUR]]) {      // дараагийн шалгалтын хугацаа нь аль хэдийн болсон үе
    e.clock.t += wait;
    const moved = VISIT_AT + n * DAY;
    e.fub.set(ID, { startMs: moved, endMs: moved + 20 * MIN });
    const reads = e.fub.calls.length;
    await Promise.all([e.status(ID, token), e.status(ID, token)]);
    assert.equal(e.fub.calls.length, reads + 1, 'нэг л удаа уншина');
    assert.deepEqual([e.doc(ID).startMs, e.live()[0].start.dateTime], [moved, new Date(moved).toISOString()]);
    assert.equal(e.g.changes.filter((x) => x.kind === 'update').length, n);
  }
});

test('cron минутынхаа дотор хэдэн ч секундэд эхэлдэг: цаг шилжсэнийг гурав дахь ажиллагаа (15 минут) мэднэ, ээлж алгасахгүй', async () => {
  const e = await consultEnv();
  await e.register(ID, {}, { startMs: T0 + 2 * DAY });
  e.fub.pay(ID);
  // T0-ээс 5 минут тутам, секундийн зөрүү ээлж бүрд багасна (хамгийн муу тохиолдол)
  const tick = async (n, sec) => { e.clock.t = T0 + n * 5 * MIN + sec * 1000; await e.sweep(); };
  await tick(1, 59);
  assert.equal(e.g.changes.length, 1);
  e.fub.set(ID, { startMs: T0 + 3 * DAY, endMs: T0 + 3 * DAY + 20 * MIN });
  await tick(2, 40);
  await tick(3, 20);
  assert.equal(e.g.changes.length, 1);
  await tick(4, 0);
  assert.deepEqual(e.g.changes.map((x) => x.kind), ['invite', 'update']);
});

test('холын үзлэгийг ойрын цаг руу, ирээгүй хүнийг ТЭР ӨДРИЙН өөр цаг руу зөөсөн, андуурч цуцалснаа сэргээсэн: хоёулаа үзлэгээс ӨМНӨ мэднэ', async () => {
  /** Ресепшний өөрчлөлтөөс хойш үйлчлүүлэгч, эмч хоёуланд нь захидал очтол өнгөрсөн хугацаа (5 минутын шалгагчаар) */
  const told = async (e, patch) => {
    const n = e.g.mails.length;
    const from = e.now();
    e.fub.set(ID, patch);
    while (e.g.mails.length === n && e.now() - from < DAY) await e.pass(5 * MIN);
    assert.deepEqual(mailed(e, n), BOTH);
    return e.now() - from;
  };
  const at = (startMs) => ({ startMs, endMs: startMs + 20 * MIN });
  const far = await consultEnv();
  await far.register(ID, {}, { startMs: T0 + 10 * DAY });
  far.fub.pay(ID);
  await far.pass(10 * MIN);
  assert.ok(await told(far, at(far.now() + HOUR)) <= 35 * MIN, '10 хоногийн дараах үзлэгийг 1 цагийн дараа болгосон');
  const late = await consultEnv();
  await late.register(ID, {}, { startMs: T0 + 3 * HOUR });
  late.fub.pay(ID);
  await late.pass(3 * HOUR + 50 * MIN);
  assert.ok(await told(late, at(late.now() + HOUR)) <= 20 * MIN, 'ирээгүй хүнийг тэр өдрийн 1 цагийн дараах цаг руу');
  const undo = await consultEnv();
  await undo.register(ID, {}, { startMs: T0 + 5 * HOUR });
  undo.fub.pay(ID);
  await undo.pass(10 * MIN);
  assert.ok(await told(undo, { service: '11111111-1111-4111-8111-111111111111' }) <= 20 * MIN);
  await undo.pass(HOUR);
  assert.ok(await told(undo, { service: CONSULT_SERVICE_ID }) <= 20 * MIN, 'андуурч сольсон үйлчилгээг буцаасан');
  assert.deepEqual(undo.g.changes.map((x) => x.kind), ['invite', 'cancel', 'invite']);
  assert.equal(undo.live().length, 1);
});

test('ирээгүй хүний ИЖИЛ захиалгыг хэд хоногийн дараа зөөсөн: шалгагч нэг өдрийн дотор мэднэ; аль эрт дууссан үзлэгийг админ «Одоо шалгах» уншина; буцаалт тэмдэглэгдмэгц анхааруулга арилна', async () => {
  const at = (startMs) => ({ startMs, endMs: startMs + 20 * MIN });
  const flags = async (e) => (await e.admin.handle({ action: 'visits', when: 'past' }, { email: 'x' }, e.now())).body.visits[0].flags;
  const e = await consultEnv();
  await e.register(ID);
  e.fub.pay(ID);
  await e.pass(5 * MIN);
  await e.pass(12 * DAY, HOUR);
  const next = e.now() + 5 * DAY;
  e.fub.set(ID, at(next));
  await e.pass(DAY + 5 * MIN, HOUR);
  assert.deepEqual(e.live().map((x) => Date.parse(x.start.dateTime)), [next]);
  assert.deepEqual(inviteTo(e, 'update'), [GUEST.email, DOC1_MAIL].sort());
  // Ажиглалт дууссаны дараа: автомат шалгагч уншихгүй, гараар дарахад шууд
  await e.pass(40 * DAY, 12 * HOUR);
  const reads = e.fub.calls.length;
  const later = e.now() + 3 * DAY;
  e.fub.set(ID, at(later));
  await e.pass(DAY, HOUR);
  assert.equal(e.fub.calls.length, reads);
  const r = await e.admin.handle({ action: 'visit-check', id: ID }, { email: 'x' }, e.now());
  assert.deepEqual([r.body.visit.startMs, r.body.visit.invite, r.body.visit.flags], [later, 'sent', []]);
  assert.deepEqual(e.live().map((x) => Date.parse(x.start.dateTime)), [later]);
  // Төлсөн үзлэгийг эмнэлэг цуцалсан; буцаалтыг UB Beauty-д үзлэгийн өдрөөс хойш тэмдэглэсэн
  const c = await consultEnv();
  await c.register(ID);
  c.fub.pay(ID);
  await c.pass(5 * MIN);
  c.fub.set(ID, { status: 'cancelled', pay: 'refund_required' });
  await c.pass(8 * DAY, HOUR);
  assert.deepEqual(await flags(c), ['refund']);
  c.fub.set(ID, { pay: 'cancelled' });
  await c.pass(DAY + 5 * MIN, HOUR);
  assert.deepEqual(await flags(c), []);
});

test('өнгөрсөн цаг руу зөөснийг дараа нь мэдсэн: календарьт, урилганд үлдсэн ирээдүйн хуучин цаг цуцлагдана; дахин ирээдүйд зөөвөл шинэ урилга; ердийн дууссан үзлэгт юу ч явахгүй', async () => {
  const e = await consultEnv();
  await e.register(ID, {}, { startMs: T0 + 10 * DAY });
  e.fub.pay(ID);
  await e.pass(5 * MIN);
  const past = e.now() - HOUR;
  e.fub.set(ID, { startMs: past, endMs: past + 20 * MIN });
  await e.pass(HOUR);
  assert.equal(e.live().length, 0);
  assert.deepEqual([e.doc(ID).state, e.doc(ID).inv.state], ['booked', 'cancelled']);
  assert.deepEqual(inviteTo(e, 'cancel'), [GUEST.email, DOC1_MAIL].sort());
  const next = e.now() + 2 * DAY;
  e.fub.set(ID, { startMs: next, endMs: next + 20 * MIN });
  await e.pass(HOUR);
  assert.deepEqual(e.live().map((x) => Date.parse(x.start.dateTime)), [next]);
  const n = e.g.changes.length;
  await e.pass(4 * DAY, 15 * MIN);
  assert.equal(e.g.changes.length, n, 'цагтаа болж дууссан үзлэгийн урилга хэвээр');
  assert.equal(e.live().length, 1);
  // Ойрын цаг руу зөөгөөд, тэр цаг нь өнгөрсний ДАРАА цуцалсан — завсарт нь нэг ч удаа шалгаагүй
  const f = await consultEnv();
  await f.register(ID, {}, { startMs: T0 + 10 * DAY });
  f.fub.pay(ID);
  await f.pass(5 * MIN);
  const soon = f.now() + 5 * MIN;
  f.fub.set(ID, { startMs: soon, endMs: soon + 20 * MIN, status: 'cancelled', pay: 'paid' });
  f.clock.t += 30 * MIN;
  await f.sweep();
  assert.equal(f.live().length, 0);
  assert.deepEqual(inviteTo(f, 'cancel'), [GUEST.email, DOC1_MAIL].sort());
  // Google тасарсан үед ойрын цаг руу зөөсөн, дахин холбоход тэр цаг нь өнгөрсөн: зочдод ХУУЧИН (ирээдүйн) цаг л очсон хэвээр байгаа
  const h = await consultEnv();
  await h.register(ID, {}, { startMs: T0 + 10 * DAY });
  h.fub.pay(ID);
  await h.pass(5 * MIN);
  h.g.revokeAll(SENDER);
  h.clock.t += HOUR;                                 // хуучин нэвтрэх эрхийн хугацаа дуусна
  const near = h.now() + HOUR;
  h.fub.set(ID, { startMs: near, endMs: near + 20 * MIN });
  await h.pass(2 * HOUR);
  assert.deepEqual(h.live().map((x) => Date.parse(x.start.dateTime)), [T0 + 10 * DAY]);
  await h.connect();
  await h.pass(HOUR);
  assert.equal(h.live().length, 0);
  assert.deepEqual(inviteTo(h, 'cancel'), [GUEST.email, DOC1_MAIL].sort());
});

test('эмчийн хаягийг дөнгөж сольсон: тохиргооны хуучин хуулбартай өөр instance урилгыг буцааж СОЛИХГҮЙ', async () => {
  const e = await consultEnv({ seen: [DOC1_MAIL, 'shine.emch@example.org'] });
  const token = await e.register(ID);
  e.fub.pay(ID);
  await e.pass(5 * MIN);
  const old = e.instance();
  await e.status(ID, token, { handler: old.site });
  e.g.changes.length = 0;
  e.setSettings({ doctors: [{ ...DOC1, email: 'shine.emch@example.org' }] });
  e.clock.t += 5_000;
  await e.instance().admin.handle({ action: 'visit-check', id: ID }, { email: 'x' }, e.now());
  const once = [['cancel', [DOC1_MAIL]], ['invite', ['shine.emch@example.org']]];
  assert.deepEqual(e.g.changes.map((x) => [x.kind, x.to]), once);
  e.clock.t += 4_000;
  await e.status(ID, token, { handler: old.site });
  assert.deepEqual(e.g.changes.map((x) => [x.kind, x.to]), once);
});

test('эмч солигдсон: жагсаалтад хуучин эмчийн оронд шинэ нь орж, гурвууланд нь захидал очно; үйлчлүүлэгчийн «ирнэ» гэсэн хариу, холбоос хэвээр', async () => {
  const e = await consultEnv();
  await e.register(ID);
  e.fub.pay(ID);
  await e.pass(5 * MIN);
  // Үйлчлүүлэгч «ирнэ» гэж хариулсан — өөрчлөлтийн дараа ч алга болохгүй
  e.live()[0].attendees.find((a) => a.email === GUEST.email).responseStatus = 'accepted';
  e.g.changes.length = 0;
  e.fub.set(ID, { doctor: DOC2 });
  await e.pass(20 * MIN);
  assert.deepEqual(e.g.changes.map((x) => [x.kind, x.to]), [['cancel', [DOC1_MAIL]], ['invite', [DOC2_MAIL]]]);
  assert.deepEqual(mailed(e, 2), [GUEST.email, DOC1_MAIL, DOC2_MAIL].sort());
  const [ev] = e.live();
  assert.deepEqual(ev.attendees.map((a) => [a.email, a.responseStatus]), [[GUEST.email, 'accepted'], [DOC2_MAIL, 'needsAction']]);
  assert.ok(ev.description.includes(`Эмч: ${DOC2.name}`) && !ev.description.includes(DOC1.name));
});

test('эмчийн и-мэйл тохируулаагүй: үйлчлүүлэгчийн урилга саатахгүй, админд тэмдэглэнэ; хаягийг нэмэхэд эмчид л шинэ урилга очно', async () => {
  const e = await consultEnv({ settings: { doctors: [] } });
  await e.register(ID);
  e.fub.pay(ID);
  await e.pass(5 * MIN);
  assert.deepEqual(e.g.changes.map((x) => x.to), [[GUEST.email]]);
  const list = async () => (await e.admin.handle({ action: 'visits' }, { email: 'x' }, e.now())).body.visits[0].flags;
  assert.deepEqual(await list(), ['doctor_email']);
  e.setSettings({});
  await e.pass(20 * MIN);
  assert.deepEqual(e.g.changes.map((x) => [x.kind, x.to]), [['invite', [GUEST.email]], ['invite', [DOC1_MAIL]]]);
  assert.deepEqual(await list(), []);
});

test('и-мэйл засах: төлөхөөс өмнө → шинэ хаягт л урилга; урилга явсны дараа → хуучин нь жагсаалтаас хасагдаж (юу ч бичихгүй), шинэд урилга; 3 удаа; үзлэг эхэлсэн бол үгүй', async () => {
  const e = await consultEnv();
  const token = await e.register(ID);
  const fix = async (email) => (await e.post({ action: 'fix-email', id: ID, token, email })).json;
  assert.equal((await fix('shine@example.com')).visit.email, 's•••@example.com');
  e.fub.pay(ID);
  await e.pass(5 * MIN);
  assert.deepEqual([inviteTo(e, 'invite'), mailed(e)], [[DOC1_MAIL, 'shine@example.com'].sort(), [DOC1_MAIL, 'shine@example.com'].sort()]);
  e.g.changes.length = 0;
  e.clock.t += 10_000;
  const r = await fix('Zuv.Hayag@example.com');
  assert.deepEqual([r.visit.invite.state, r.visit.email, r.visit.fixesLeft], ['sent', 'z•••@example.com', 1]);
  assert.deepEqual(e.g.changes.map((x) => [x.kind, x.to]), [['cancel', ['shine@example.com']], ['invite', ['zuv.hayag@example.com']]]);
  assert.deepEqual(mailed(e, 2), ['zuv.hayag@example.com'], 'эмчид давтан мэдэгдэхгүй; хуучин хаяг танихгүй хүнийх байж болно');
  // Ижил хаягийг дахин илгээвэл тоолохгүй, юу ч явахгүй
  assert.equal((await fix('zuv.hayag@example.com')).visit.fixesLeft, 1);
  assert.equal(e.g.changes.length, 2);
  assert.equal((await fix('gurav@example.com')).visit.fixesLeft, 0);
  assert.deepEqual(await fix('duruv@example.com'), { ok: false, error: 'too_many' });
  assert.deepEqual(await fix('буруу хаяг'), { ok: false, error: 'bad_email' });
  // Ресепшн (админ) хязгааргүй засна
  const a = await e.admin.handle({ action: 'visit-email', id: ID, email: 'admin.zassan@example.com' }, { email: 'x' }, e.now());
  assert.equal(a.body.visit.email, 'admin.zassan@example.com');
  assert.equal(a.body.visit.fixes, 3);
  // «Урилга ирсэнгүй» гэж үзлэгийн цаг болоход залгадаг: ДУУСТАЛ засаж болно
  const late = await consultEnv();
  const key = await late.register(ID);
  late.fub.pay(ID);
  await late.pass(5 * MIN);
  late.g.changes.length = 0;
  const at = (t, email) => { late.clock.t = t; return late.post({ action: 'fix-email', id: ID, token: key, email }); };
  assert.equal((await at(VISIT_AT + 5 * MIN, 'orood.baina@example.com')).json.visit.invite.state, 'sent');
  assert.deepEqual(inviteTo(late, 'invite'), ['orood.baina@example.com']);
  assert.deepEqual((await at(VISIT_AT + 20 * MIN, 'hojuu@example.com')).json, { ok: false, error: 'closed' });
  assert.equal((await late.admin.handle({ action: 'visit-email', id: ID, email: 'hojuu@example.com' }, { email: 'x' }, late.now())).body.error, 'closed');
});

test('и-мэйлийг урилга илгээж БАЙХ агшинд зассан: хуучин хаягт явсан урилга шууд шинэ хаяг руу шилжинэ, өөрчлөлт алдагдахгүй', async () => {
  const e = await consultEnv();
  const token = await e.register(ID);
  e.fub.pay(ID);
  const other = e.instance();
  e.hooks.beforeGoogle = async (url, init) => {
    if (init.method !== 'POST' || !url.includes('/events')) return;
    e.hooks.beforeGoogle = null;
    const r = await e.post({ action: 'fix-email', id: ID, token, email: 'shine@example.com' }, { handler: other.site });
    assert.equal(r.json.visit.invite.state, 'sending');
  };
  e.clock.t += 5_000;
  await e.status(ID, token);
  assert.deepEqual([e.doc(ID).email, e.doc(ID).inv.state], ['shine@example.com', 'sent']);
  await e.pass(5 * MIN);
  assert.equal(e.live().length, 1);
  assert.deepEqual(e.live()[0].attendees.map((a) => a.email).sort(), [DOC1_MAIL, 'shine@example.com'].sort());
  assert.deepEqual(inviteTo(e, 'cancel'), [GUEST.email]);
});

// ── Цуцлах ─────────────────────────────────────────────────────────────────

test('эмнэлэг цуцалсан: тэмдэглэл устаж хоёуланд нь захидал очно (нэг удаа), «төлсөн атлаа цуцлагдсан» тэмдэгтэй; дахин баталгаажвал ШИНЭ тэмдэглэл, урилга', async () => {
  const e = await consultEnv();
  const token = await e.register(ID);
  e.fub.pay(ID);
  await e.pass(5 * MIN);
  e.fub.set(ID, { status: 'cancelled' });
  await e.pass(20 * MIN);
  assert.deepEqual(inviteTo(e, 'cancel'), [GUEST.email, DOC1_MAIL].sort());
  assert.equal(e.live().length, 0);
  let d = e.doc(ID);
  assert.deepEqual([d.state, d.why, d.inv.state], ['cancelled', 'clinic', 'cancelled']);
  const v = (await e.status(ID, token)).visit;
  assert.deepEqual([v.state, v.invite], ['cancelled', { state: 'none', meet: '' }]);
  const [row] = (await e.admin.handle({ action: 'visits' }, { email: 'x' }, e.now())).body.visits;
  assert.deepEqual([row.invite, row.flags], ['end_sent', ['paid_cancelled']]);
  await e.pass(DAY, 30 * MIN);
  assert.deepEqual([e.g.changes.filter((x) => x.kind === 'cancel').length, mailed(e, 2)], [1, BOTH]);
  // Ресепшн сэргээсэн
  e.fub.set(ID, { status: 'confirmed' });
  await e.pass(6 * HOUR + 10 * MIN, 30 * MIN);
  d = e.doc(ID);
  assert.deepEqual([d.state, d.inv.state, d.inv.gen], ['booked', 'sent', 2]);
  assert.deepEqual(e.live().map((x) => x.id), [eventId(ID, 2)]);
  assert.deepEqual([e.g.changes.filter((x) => x.kind === 'invite').length, mailed(e, 4)], [2, BOTH]);
});

test('урилга явахаас ӨМНӨ цуцлагдсан: Google рүү юу ч явахгүй; ресепшн өөр үйлчилгээ болгосон бол мөн цуцална', async () => {
  const e = await consultEnv({ connected: false });
  await e.register(ID);
  e.fub.pay(ID);
  await e.pass(5 * MIN);
  assert.equal(e.doc(ID).inv.state, 'failed');
  e.fub.set(ID, { status: 'cancelled' });
  await e.connect();
  e.g.calls.length = 0;
  await e.pass(30 * MIN);
  assert.equal(e.doc(ID).state, 'cancelled');
  assert.deepEqual([e.g.changes, e.g.mails], [[], []], 'урилга аваагүй хүнд «цуцлагдлаа» гэж бичихгүй');

  const s = await consultEnv();
  await s.register(ID);
  s.fub.pay(ID);
  await s.pass(5 * MIN);
  s.fub.set(ID, { service: '11111111-2222-4333-8444-555555555555' });
  await s.pass(20 * MIN);
  assert.deepEqual([s.doc(ID).state, s.doc(ID).why, s.doc(ID).inv.state], ['cancelled', 'service', 'cancelled']);
});

// ── Гадны систем ажиллахгүй ─────────────────────────────────────────────────

test('Google холбогдоогүй / тасарсан: урилга дараалалд хүлээж, админд тэмдэглэгдэнэ; дахин холбоход хуримтлагдсан бүгд нэг удаа явна', async () => {
  const e = await consultEnv();
  e.g.revokeAll(SENDER);
  e.clock.t += 2 * HOUR;
  const ids = [bid(1), bid(2), bid(3)];
  for (const id of ids) { await e.register(id, { email: `zochin${id.slice(-1)}@example.com` }); e.fub.pay(id); }
  await e.pass(30 * MIN);
  for (const id of ids) assert.equal(e.doc(id).inv.state, 'failed');
  assert.ok(e.doc(ids[0]).inv.err.startsWith('reconnect'));
  assert.equal(e.g.changes.length, 0);
  const token = (await e.post({ action: 'start', key: e.key, id: ids[0], rev: e.rev, agree: true, ...GUEST, email: 'zochin1@example.com' })).json.token;
  assert.equal((await e.status(ids[0], token)).visit.invite.state, 'sending', 'үйлчлүүлэгчид алдаа харагдахгүй');
  const rows = (await e.admin.handle({ action: 'visits' }, { email: 'x' }, e.now())).body.visits;
  assert.deepEqual(rows.map((v) => [v.invite, v.flags]), ids.map(() => ['failed', ['invite_failed']]), 'админд харин «илгээж байна» гэхгүй');
  await e.connect();
  await e.pass(10 * MIN);
  for (const id of ids) assert.equal(e.doc(id).inv.state, 'sent');
  assert.deepEqual([e.g.changes.length, mailed(e)], [3, ['zochin1@example.com', 'zochin2@example.com', 'zochin3@example.com', DOC1_MAIL, DOC1_MAIL, DOC1_MAIL].sort()]);
  assert.ok(e.logs.every((l) => /^\[consult\] урилга: sync амжилтгүй \(reconnect/.test(l)), e.logs[0]);
});

test('Google тасарсан үед цаг шилжсэн: админд «урилга яваагүй» биш «өөрчлөлт очоогүй» гэж тэмдэглэнэ; дахин холбоход шинэ цаг нь хоёр талд очно', async () => {
  const e = await consultEnv();
  await e.register(ID);
  e.fub.pay(ID);
  await e.pass(5 * MIN);
  const flags = async () => (await e.admin.handle({ action: 'visits' }, { email: 'x' }, e.now())).body.visits[0].flags;
  assert.deepEqual(await flags(), []);
  e.g.revokeAll(SENDER);
  e.fub.set(ID, { startMs: VISIT_AT + DAY, endMs: VISIT_AT + DAY + 20 * MIN });
  await e.pass(2 * HOUR);
  assert.equal(e.doc(ID).inv.state, 'failed');
  assert.deepEqual(await flags(), ['update_failed'], 'зочдод өмнөх урилга нь байгаа');
  await e.connect();
  await e.pass(10 * MIN);
  assert.deepEqual(await flags(), []);
  assert.deepEqual([inviteTo(e, 'update'), mailed(e, 2)], [BOTH, BOTH]);
});

test('Google татгалзсан (хязгаар 403, буруу хүсэлт 400): завсарлаж дахин оролдоно, урилга нэг; үйлчлүүлэгчийн асуулт завсрыг тойрохгүй', async () => {
  const e = await consultEnv();
  const token = await e.register(ID);
  e.fub.pay(ID);
  const refuse = () => e.g.failNext.push({ match: (u, i) => i.method === 'POST' && u.includes('/events'), status: 403, body: { error: { errors: [{ reason: 'quotaExceeded' }] } } });
  refuse();
  e.clock.t += 5_000;
  await e.status(ID, token);
  assert.deepEqual([e.doc(ID).inv.state, e.doc(ID).inv.err, e.doc(ID).inv.tries], ['failed', 'http_403_quotaExceeded', 1]);
  const n = e.g.calls.length;
  for (let i = 0; i < 5; i += 1) { e.clock.t += 5_000; await e.status(ID, token); }
  assert.equal(e.g.calls.length, n, 'завсар дуустал Google рүү хандахгүй');
  await e.pass(5 * MIN);
  assert.equal(e.doc(ID).inv.state, 'sent');
  assert.equal(e.g.changes.length, 1);
  assert.deepEqual([retryDelay(1, false), retryDelay(4, false), retryDelay(20, false), retryDelay(21, false), retryDelay(99, true)], [MIN, 5 * MIN, 15 * MIN, HOUR, 5 * MIN]);
});

test('UB Beauty ажиллахгүй / түлхүүр солигдсон / «олдсонгүй»: төлөв ӨӨРЧЛӨГДӨХГҮЙ, хэнд ч цуцалсан захидал явахгүй; сэргэхэд үргэлжилнэ', async () => {
  const e = await consultEnv();
  await e.register(ID);
  e.fub.pay(ID);
  await e.pass(5 * MIN);
  await e.register(bid(2), { email: 'hoyor@example.com' });
  for (const fail of [{ status: 401, body: { error: { code: 'INVALID_KEY' } } }, { status: 500, body: '<html>' }, { status: 404, body: '<html>404</html>' }, new TypeError('fetch failed')]) {
    e.fub.state.fail = fail;
    await e.pass(HOUR);
    assert.deepEqual([e.doc(ID).state, e.doc(bid(2)).state], ['booked', 'awaiting'], JSON.stringify(fail));
  }
  e.fub.state.fail = { status: 401, body: { error: { code: 'INVALID_KEY' } } };
  await e.pass(HOUR);
  const flags = (await e.admin.handle({ action: 'visits' }, { email: 'x' }, e.now())).body.visits.map((v) => v.flags);
  assert.ok(flags.every((f) => f.includes('ub_error')), JSON.stringify(flags));
  e.fub.state.fail = null;
  // UB Beauty «ийм захиалга алга» гэж тодорхой хэлсэн ч цуцлахгүй — админд л тэмдэглэнэ
  e.fub.rows.delete(ID);
  await e.pass(HOUR);
  assert.deepEqual([e.doc(ID).state, e.doc(ID).missing], ['booked', true]);
  assert.equal(inviteTo(e, 'cancel').length, 0);
  assert.deepEqual([e.live().length, mailed(e)], [1, BOTH]);
  e.fub.pay(bid(2));
  await e.pass(40 * MIN);
  assert.equal(e.doc(bid(2)).inv.state, 'sent');
});

test('UB Beauty захиалгыг түр «олдсонгүй» гэх үед и-мэйлээ зассан: урилга хараахан шинэчлэгдээгүй тул «илгээлээ» гэж ХЭЛЭХГҮЙ; олдмогц шинэ хаягт очно', async () => {
  const e = await consultEnv();
  const token = await e.register(ID);
  e.fub.pay(ID);
  await e.pass(5 * MIN);
  const row = e.fub.rows.get(ID);
  e.fub.rows.delete(ID);
  e.clock.t += 10_000;
  assert.equal((await e.status(ID, token)).visit.invite.state, 'sent', 'өмнөх хаягт очсон нь хэвээр');
  e.clock.t += 10_000;
  const r = (await e.post({ action: 'fix-email', id: ID, token, email: 'shine@example.com' })).json;
  assert.deepEqual([r.visit.email, r.visit.invite.state], ['s•••@example.com', 'sending']);
  const [v] = (await e.admin.handle({ action: 'visits' }, { email: 'x' }, e.now())).body.visits;
  assert.deepEqual([v.invite, v.flags], ['sending', ['missing']]);
  assert.equal(inviteTo(e, 'cancel').length, 0);
  e.fub.rows.set(ID, row);
  await e.pass(40 * MIN);
  assert.equal((await e.status(ID, token)).visit.invite.state, 'sent');
  assert.deepEqual(inviteTo(e, 'cancel'), [GUEST.email]);
  assert.deepEqual(e.live().map((x) => x.attendees.map((y) => y.email).sort()), [[DOC1_MAIL, 'shine@example.com'].sort()]);
});

test('админы анхааруулга үнэн байна: UB Beauty цагаас удаан уншигдаагүй бол л; «цуцалж чадсангүй» гэдэг нь зочдод урилга очсон үед л', async () => {
  const flags = async (e) => (await e.admin.handle({ action: 'visits' }, { email: 'x' }, e.now())).body.visits[0].flags;
  const e = await consultEnv();
  await e.register(ID);
  e.fub.pay(ID);
  await e.pass(5 * MIN);
  e.fub.state.fail = { status: 500, body: '{}' };
  await e.pass(40 * MIN);
  assert.deepEqual(await flags(e), [], 'түр тасалдал');
  await e.pass(HOUR);
  assert.deepEqual(await flags(e), ['ub_error']);
  e.fub.state.fail = null;
  await e.pass(20 * MIN);
  assert.deepEqual(await flags(e), []);
  // Урилга очсон → Google тасарсан → цуцлагдсан: зочид хуучин урилгатай үлдсэн
  e.g.revokeAll(SENDER);
  e.fub.set(ID, { status: 'cancelled', pay: 'paid' });
  await e.pass(HOUR);
  assert.deepEqual(await flags(e), ['paid_cancelled', 'cancel_failed']);
  // Google холбогдоогүй байсан тул урилга ОГТ яваагүй
  const f = await consultEnv({ connected: false });
  await f.register(ID);
  f.fub.pay(ID);
  await f.pass(HOUR);
  assert.deepEqual(await flags(f), ['invite_failed']);
  f.fub.set(ID, { status: 'cancelled', pay: 'paid' });
  await f.pass(HOUR);
  assert.deepEqual(await flags(f), ['paid_cancelled']);
});

test('төлбөргүй баталгаажсан (ресепшн гараар): урилга явахгүй, ажилтны шийдвэрийг хүлээнэ; «Дахин илгээх» = зөвшөөрсөн, төлөгдвөл өөрөө явна; нэгэнт урилга очсон үзлэгт хамаарахгүй', async () => {
  const flags = async (e) => (await e.admin.handle({ action: 'visits' }, { email: 'x' }, e.now())).body.visits[0].flags;
  const hold = async () => {
    const e = await consultEnv();
    const token = await e.register(ID, {}, { status: 'confirmed', pay: '' });
    await e.pass(HOUR);
    assert.deepEqual([e.g.changes.length, await flags(e), e.doc(ID).alert], [0, ['on_hold'], 1]);
    assert.deepEqual((await e.status(ID, token)).visit.invite, { state: 'held', meet: '' }, 'үйлчлүүлэгчид «илгээж байна» гэж худал хэлэхгүй');
    return e;
  };
  const a = await hold();
  const r = await a.admin.handle({ action: 'visit-resend', id: ID, to: ['customer', 'doctor'] }, { email: 'x' }, a.now());
  assert.equal(r.status, 200);
  assert.deepEqual([inviteTo(a, 'invite'), await flags(a), a.doc(ID).allow], [[GUEST.email, DOC1_MAIL].sort(), ['unpaid'], true]);
  // Цаг нь шилжихэд дахин зөвшөөрөл хүлээхгүй
  a.g.changes.length = 0;
  a.fub.set(ID, { startMs: VISIT_AT + HOUR, endMs: VISIT_AT + HOUR + 20 * MIN });
  await a.pass(20 * MIN);
  assert.deepEqual(inviteTo(a, 'update'), [GUEST.email, DOC1_MAIL].sort());
  a.fub.set(ID, { pay: 'paid' });
  await a.pass(20 * MIN);
  assert.deepEqual(await flags(a), []);
  const b = await hold();
  b.fub.set(ID, { pay: 'paid' });
  await b.pass(20 * MIN);
  assert.deepEqual([b.g.changes.length, await flags(b), b.doc(ID).alert], [1, [], 0]);
  // Төлөөд урилгаа авсны ДАРАА төлбөрийн тэмдэг нь өөрчлөгдсөн: урилгыг нь буцаахгүй
  b.fub.set(ID, { pay: '' });
  b.g.changes.length = 0;
  await b.pass(20 * MIN);
  assert.deepEqual([b.g.changes, await flags(b)], [[], ['unpaid']]);
});

test('Meet холбоос хойшилсон: урилга холбоосоо хүлээнэ («илгээж байна»), ирмэгц нь өөрөө очно — тэмдэглэл ганц', async () => {
  const e = await consultEnv();
  const token = await e.register(ID);
  Object.assign(e.g.opts, { meet: 'pending', pendingReads: 99 });
  e.fub.pay(ID);
  e.clock.t += 5_000;
  const r = await e.status(ID, token);
  assert.deepEqual(r.visit.invite, { state: 'sending', meet: '' });
  await e.pass(5 * MIN);
  assert.equal(e.g.mails.length, 0);
  e.g.opts.pendingReads = 1;
  await e.pass(10 * MIN);
  assert.match(e.doc(ID).inv.meet, /^https:\/\/meet/);
  assert.deepEqual([e.g.changes.length, mailed(e), (await e.status(ID, token)).visit.invite], [1, BOTH, { state: 'sent', meet: e.doc(ID).inv.meet }]);
  // Огт үүсээгүй бол админд тэмдэглэнэ, хязгааргүй асуухгүй
  const f = await consultEnv();
  await f.register(ID);
  f.g.opts.meet = 'failure';
  f.fub.pay(ID);
  await f.pass(2 * HOUR);
  assert.deepEqual((await f.admin.handle({ action: 'visits' }, { email: 'x' }, f.now())).body.visits[0].flags, ['no_meet']);
  const n = guestCalls(f).length;
  await f.pass(3 * HOUR);
  assert.equal(guestCalls(f).length, n);
  assert.deepEqual([f.g.changes.length, f.g.mails], [1, []]);
  // Google эхэнд нь үүсгэж чадаагүй ч дахин хүсэхэд үүссэн: шинэ тэмдэглэл үүсэхгүй, холбоос нь захидалд орно
  const g = await consultEnv();
  await g.register(ID);
  g.g.opts.meet = 'failure';
  g.fub.pay(ID);
  await g.pass(5 * MIN);
  assert.equal(g.doc(ID).inv.meet, '');
  g.g.opts.meet = 'ready';
  await g.pass(30 * MIN);
  assert.match(g.doc(ID).inv.meet, /^https:\/\/meet/);
  assert.deepEqual([g.g.changes.length, g.live().length, mailed(g)], [1, 1, BOTH]);
});

test('«Холбоостой хүн шууд орно» асаалттай: уулзалт нээлттэй болно; зөвшөөрөлгүй бол урилга хэвээр, админд тэмдэглэнэ; унтраалттай бол Meet API-д хүрэхгүй', async () => {
  const on = await consultEnv({ settings: { openMeet: true }, scopes: [SCOPES.calendar, SCOPES.gmail, SCOPES.meet] });
  await on.register(ID);
  on.fub.pay(ID);
  await on.pass(5 * MIN);
  assert.equal(on.doc(ID).inv.access, 'open');
  assert.deepEqual([...on.g.spaces.values()].map((s) => s.accessType), ['OPEN']);
  const no = await consultEnv({ settings: { openMeet: true } });
  await no.register(ID);
  no.fub.pay(ID);
  await no.pass(5 * MIN);
  assert.deepEqual([no.doc(ID).inv.state, no.doc(ID).inv.access, no.doc(ID).inv.accessErr], ['sent', '', 'http_403_ACCESS_TOKEN_SCOPE_INSUFFICIENT']);
  assert.deepEqual((await no.admin.handle({ action: 'visits' }, { email: 'x' }, no.now())).body.visits[0].flags, ['meet_closed']);
  await no.pass(3 * HOUR);
  const n = no.g.calls.filter((c) => c.url.includes('meet.googleapis')).length;
  assert.ok(n <= 9, `Meet API-г хязгааргүй оролдохгүй: ${n}`);
  assert.equal(no.g.changes.length, 1);
  const off = await consultEnv();
  await off.register(ID);
  off.fub.pay(ID);
  await off.pass(HOUR);
  assert.equal(off.g.calls.filter((c) => c.url.includes('meet.googleapis')).length, 0);
});

test('«Холбоостой хүн шууд орно» үед хаягаа зассан: буруу хаягт очсон холбоосоор хэн ч орохгүй — хуучныг цуцалж, ШИНЭ өрөөтэй урилга; хаалттай горимд, эсвэл үзлэг эхлэх дөхсөн бол өрөө хэвээр', async () => {
  const start = async (settings) => {
    const e = await consultEnv({ settings, scopes: [SCOPES.calendar, SCOPES.gmail, SCOPES.meet] });
    const token = await e.register(ID);
    e.fub.pay(ID);
    await e.pass(5 * MIN);
    e.room = e.doc(ID).inv.meet;
    e.g.changes.length = 0;
    e.g.mails.length = 0;
    e.clock.t += 20_000;
    e.fix = async (email) => (await e.post({ action: 'fix-email', id: ID, token, email })).json.visit;
    return e;
  };
  const sent = (e) => e.g.changes.map((x) => [x.kind, x.to]);
  const a = await start({ openMeet: true });
  assert.equal(a.doc(ID).inv.access, 'open');
  assert.equal((await a.fix('zuv@example.com')).invite.state, 'sent');
  const { inv } = a.doc(ID);
  assert.deepEqual([inv.gen, inv.access, inv.meet === a.room, a.live().length], [2, 'open', false, 1]);
  assert.deepEqual(sent(a), [['cancel', [GUEST.email, DOC1_MAIL]], ['invite', ['zuv@example.com', DOC1_MAIL]]], 'эмч ч шинэ өрөөний урилгатай');
  assert.deepEqual(mailed(a), [DOC1_MAIL, 'zuv@example.com'].sort());
  for (const m of a.g.mails) { const text = a.g.mailParts(m.mime)['text/plain']; assert.ok(text.includes(inv.meet) && !text.includes(a.room), m.to); }
  await a.pass(2 * HOUR);
  assert.deepEqual([a.g.changes.length, a.g.mails.length, a.doc(ID).inv.gen], [2, 2, 2], 'нэг засварт нэг удаа');
  a.fub.set(ID, { startMs: VISIT_AT + DAY, endMs: VISIT_AT + DAY + 20 * MIN });
  await a.pass(20 * MIN);
  assert.deepEqual([a.doc(ID).startMs, a.doc(ID).inv.gen, a.doc(ID).inv.meet], [VISIT_AT + DAY, 2, inv.meet], 'дараа нь цаг шилжихэд өрөө дахин солигдохгүй');
  // Хуучныг цуцалсны дараа Google хариу өгөөгүй: түрээс дуусмагц үргэлжилнэ, урилга давхардахгүй
  const b = await start({ openMeet: true });
  b.g.failNext.push({ match: (u, init) => init.method === 'POST' && u.includes('/events'), throw: Object.assign(new Error('t'), { name: 'TimeoutError' }) });
  await b.fix('zuv@example.com');
  await b.pass(15 * MIN);
  assert.deepEqual([sent(b).map(([kind]) => kind), b.live().length, b.doc(ID).inv.state, b.doc(ID).inv.meet === b.room], [['cancel', 'invite'], 1, 'sent', false]);
  // Нээлттэй өрөөтэй урилга явсны дараа тохиргоог унтраасан: хуучин холбоос нээлттэй хэвээр тул мөн солино
  const c = await start({ openMeet: true });
  c.setSettings({});
  c.clock.t += 20_000;
  await c.fix('zuv@example.com');
  assert.deepEqual([c.doc(ID).inv.gen, c.doc(ID).inv.access, c.doc(ID).inv.meet === c.room], [2, '', false]);
  // Хаалттай горим; үзлэг эхлэхэд 20 минут үлдсэн (эмч өрөөндөө орсон байж болно): зөвхөн үйлчлүүлэгчийн урилга солигдоно
  const same = [['cancel', [GUEST.email]], ['invite', ['zuv@example.com']]];
  const shut = await start({});
  await shut.fix('zuv@example.com');
  assert.deepEqual([sent(shut), shut.doc(ID).inv.gen, shut.doc(ID).inv.meet === shut.room], [same, 1, true]);
  const near = await start({ openMeet: true });
  near.clock.t = VISIT_AT - 20 * MIN;
  await near.fix('zuv@example.com');
  assert.deepEqual([sent(near), near.doc(ID).inv.gen, near.doc(ID).inv.meet === near.room], [same, 1, true]);
});

test('тэмдэглэлийг календариас ГАРААР устгасан: автоматаар сэргээхгүй; админ «Одоо шалгах» дарахад шинэ өрөөтэй урилга очно', async () => {
  const e = await consultEnv();
  await e.register(ID);
  e.fub.pay(ID);
  await e.pass(5 * MIN);
  e.g.dropByHand(eventId(ID, 1));
  await e.pass(2 * HOUR);
  assert.equal(e.live().length, 0);
  const r = await e.admin.handle({ action: 'visit-check', id: ID }, { email: 'x' }, e.now());
  assert.equal(r.body.visit.invite, 'sent');
  assert.deepEqual([e.live().map((x) => x.id), mailed(e, 2)], [[eventId(ID, 2)], BOTH]);
  // Байгаа тэмдэглэл дээр дахин шалгахад юу ч явахгүй
  const n = e.g.changes.length;
  e.clock.t += MIN;
  await e.admin.handle({ action: 'visit-check', id: ID }, { email: 'x' }, e.now());
  assert.deepEqual([e.g.changes.length, e.g.mails.length], [n, 4]);
});

// ── Хадгалах хугацаа, шалгагч ────────────────────────────────────────────────

test('хадгалах хугацаа: хийгдсэн үзлэг 12 сарын дараа календарийн тэмдэглэлтэйгээ устна, хэнд ч юу ч очихгүй; Google тасарсан ч манай бичлэг ХҮЛЭЭХГҮЙ, тэмдэглэл нь холбогдмогц арилна', async () => {
  const e = await consultEnv();
  await e.register(ID);
  e.fub.pay(ID);
  await e.pass(5 * MIN);
  e.clock.t = VISIT_AT + 31 * DAY;
  await e.sweep();
  await e.sweep();
  const calls = e.fub.calls.length;
  assert.equal(e.doc(ID).nextAt, VISIT_AT + 20 * MIN + KEEP_VISIT_MS, 'дууссан үзлэгийн дараагийн ажил = устгах өдөр');
  e.clock.t = VISIT_AT + 300 * DAY;
  await e.sweep();
  assert.equal(e.fub.calls.length, calls, 'дууссан үзлэгийг UB Beauty-ээс дахин уншихгүй');
  e.clock.t = VISIT_AT + 20 * MIN + KEEP_VISIT_MS + MIN;
  await e.sweep();
  assert.equal(await e.store.get(ID), null);
  assert.equal(e.live().length, 0);
  await e.pass(10 * MIN);
  assert.equal(e.doc(ID), null, 'тэмдэг нь ч үлдэхгүй');
  assert.deepEqual([e.g.changes.map((x) => x.kind), mailed(e)], [['invite', 'cancel'], BOTH], 'хуучин үзлэгийг цэвэрлэхэд хэнд ч захидал явахгүй');

  const b = await consultEnv();
  await b.register(ID);
  b.fub.pay(ID);
  await b.pass(5 * MIN);
  b.g.revokeAll(SENDER);
  b.clock.t = VISIT_AT + 20 * MIN + KEEP_VISIT_MS + MIN;
  await b.sweep();
  const kept = { v: 1, gone: b.clock.t, left: b.clock.t, nextAt: b.clock.t + SETTLE_MS, inv: { gen: 1 }, form: { used: false } };
  assert.deepEqual([b.doc(ID), b.live().length], [kept, 1], 'хувийн мэдээлэл тэр дороо устна, арилгах тэмдэглэлийн дугаар л үлдэнэ');
  assert.ok(!JSON.stringify(b.ffs.read(`consults/${ID}`)).includes(GUEST.email));
  await b.pass(15 * DAY, 6 * HOUR);
  assert.deepEqual([b.live().length, b.doc(ID).left], [1, kept.gone]);
  await b.connect();
  await b.pass(DAY + HOUR, HOUR);
  assert.deepEqual([b.live().length, b.doc(ID), mailed(b)], [0, null, BOTH]);
});

test('шалгагч: CRON_SECRET-гүй бол 401, тохиргоогүй бол 503; нэг үзлэгийн алдаа бусдыг зогсоохгүй; бүртгэлд тоо, цаг л; Google-ийг цагт нэг удаа шалгана', async () => {
  const e = await consultEnv();
  for (const h of [{}, { Authorization: 'Bearer буруу' }, { Authorization: CRON_SECRET }, { Authorization: `Bearer ${CRON_SECRET}x` }]) {
    const headers = new Headers();
    for (const [k, v] of Object.entries(h)) headers.set(k, encodeURI(v));
    assert.equal((await e.cron(new Request('https://www.skinaid.mn/api/cron/consult', { headers }))).status, 401);
  }
  assert.equal(e.ffs.calls.length, 0);
  for (let i = 1; i <= 6; i += 1) { await e.register(bid(i), { email: `z${i}@example.com` }); e.fub.pay(bid(i)); }
  e.clock.t += 5 * MIN;
  // Нэг үзлэгийн уншилт байнга алдаа өгдөг
  const bad = `/consults/${bid(3)}`;
  for (let i = 0; i < 3; i += 1) e.ffs.failNext.push({ match: (u, init) => init.method === 'GET' && u.endsWith(bad), status: 500, body: { error: { code: 500, status: 'INTERNAL' } } });
  const r = await e.sweep();
  assert.deepEqual([r.status, r.json], [200, { ok: true, due: 6, done: 5, failed: 1, left: 0 }]);
  assert.equal(e.g.changes.length, 5);
  const w = e.ffs.read('consult_settings/sweep');
  assert.deepEqual(Object.keys(w).sort(), ['at', 'done', 'due', 'failed', 'google', 'googleAt', 'googleBad', 'left', 'ub', 'ubBad']);
  assert.deepEqual([w.google, w.ub, w.ubBad], ['ok', 'ok', 0]);
  assert.deepEqual(e.logs, ['[consult] шалгагч: нэг үзлэг амжилтгүй (firestore_INTERNAL)']);
  e.ffs.failNext.length = 0;
  await e.pass(35 * MIN);
  assert.equal(e.g.changes.length, 6, 'түр хойшлуулсан үзлэг дараа нь хийгдэнэ');
  const tokens = () => e.g.calls.filter((c) => c.url.includes('oauth2')).length;
  const n = tokens();
  e.clock.t += 5 * MIN;
  await e.sweep();
  assert.equal(tokens(), n, 'цагт нэг л удаа шинэ token авч шалгана');
  e.clock.t += GOOGLE_CHECK_MS;
  await e.sweep();
  assert.equal(tokens(), n + 1);
  // Сан ажиллахгүй бол 500, дэлгэрэнгүйгүй
  e.ffs.failNext.push({ match: (u) => u.endsWith(':runQuery'), status: 503, body: { error: { code: 503, status: 'UNAVAILABLE' } } });
  e.ffs.failNext.push({ match: (u) => u.endsWith(':runQuery'), status: 503, body: { error: { code: 503, status: 'UNAVAILABLE' } } });
  e.ffs.failNext.push({ match: (u) => u.endsWith(':runQuery'), status: 503, body: { error: { code: 503, status: 'UNAVAILABLE' } } });
  const down = await e.sweep();
  assert.equal(down.status, 500);
  assert.equal(down.json.ok, false);
});

test('нэг үзлэг байнга алдаа өгвөл: эхний хоёр удаад дараагийн ажиллагаанд, гурав дахиасаа хагас цагийн дараа дахин; амжилт тоог тэглэнэ', async () => {
  const e = await consultEnv();
  await e.register(ID);
  for (const [fails, wait] of [[1, RETRY_MS], [2, RETRY_MS], [3, PARK_MS], [4, PARK_MS]]) {
    e.ffs.failNext.push({ match: (u, init) => init.method === 'GET' && u.endsWith(`/consults/${ID}`), status: 500, body: { error: { code: 500, status: 'INTERNAL' } } });
    e.clock.t = Math.max(e.clock.t, e.doc(ID).nextAt);
    const at = e.clock.t;
    assert.equal((await e.sweep()).json.failed, 1);
    assert.deepEqual([e.doc(ID).fails, e.doc(ID).nextAt - at], [fails, wait]);
  }
  e.fub.pay(ID);
  e.clock.t = e.doc(ID).nextAt;
  assert.equal((await e.sweep()).json.done, 1);
  assert.deepEqual([e.doc(ID).fails, e.g.changes.length], [0, 1]);
});

test('шалгагчийн нэмэлт ажлууд: нэгнийх нь алдаа нөгөөг, тоон бүртгэлийг зогсоохгүй; хугацаа тулбал үлдсэнийг дараагийн ажиллагаанд', async () => {
  let t = T0;
  const [ran, logs, saved] = [[], [], []];
  const cron = (jobs) => createConsultCron({
    store: { due: async () => [], sweepInfo: async () => ({ day: 5 }), saveSweep: async (x) => { saved.push(x); }, park: async () => {} },
    runner: { advance: async () => {} }, google: { configured: () => false }, ub: { configured: () => false }, secret: CRON_SECRET, ready: () => true, now: () => t, log: (m) => logs.push(m), jobs,
  })(new Request('https://www.skinaid.mn/api/cron/consult', { headers: { Authorization: `Bearer ${CRON_SECRET}` } }));
  const r = await cron({ one: async () => { ran.push('one'); throw new TypeError('нууц'); }, two: async (info) => { ran.push(info); } });
  const checks = { googleAt: 0, google: '', googleBad: 0, ub: 'key', ubBad: T0 };
  assert.deepEqual([r.status, ran, saved.length, logs], [200, ['one', { day: 5, ...checks }], 1, ['[consult] шалгагч: one амжилтгүй (TypeError)']], 'ажлууд ЭНЭ ажиллагааны шалгалтын дүнг авна');
  await cron({ slow: async () => { ran.push('slow'); t += JOBS_UNTIL_MS; }, later: async () => { ran.push('later'); } });
  assert.equal(ran.at(-1), 'slow');
});

test('шалгагч: хугацаа тулбал шинэ үзлэг эхлүүлэхгүй (функц дундуураа тасрахгүй), үлдсэн тоо бүртгэлд', async () => {
  let t = T0;
  const saved = [];
  const step = START_UNTIL_MS / 10;
  const res = await createConsultCron({
    store: { due: async (limit) => Array.from({ length: limit }, (_, i) => bid(i + 1)), sweepInfo: async () => ({}), saveSweep: async (x) => { saved.push(x); }, park: async () => {} },
    runner: { advance: async () => { t += step; } }, google: { configured: () => false }, ub: { configured: () => false }, secret: CRON_SECRET, ready: () => true, now: () => t, log: () => {},
  })(new Request('https://www.skinaid.mn/api/cron/consult', { headers: { Authorization: `Bearer ${CRON_SECRET}` } }));
  assert.deepEqual([await res.json(), saved[0].left], [{ ok: true, due: 40, done: 10, failed: 0, left: 30 }, 30]);
});

test('Google-ийн холболт тасарсныг шалгагч цаг тутам ШИНЭ token авч мэднэ: санах ойд хүчинтэй token байсан ч', async () => {
  const e = await consultEnv();
  await e.sweep();
  e.clock.t += GOOGLE_CHECK_MS - 5 * MIN;
  await e.google.getAccessToken({ fresh: true });
  e.g.revokeAll(SENDER);
  e.clock.t += 5 * MIN;
  await e.sweep();
  assert.equal(e.ffs.read('consult_settings/sweep').google, 'reconnect_invalid_grant');
});

test('жинхэнэ холболт: UB Beauty-ийн түлхүүр эсвэл CONSULT_TOKEN_KEY алга болсон ч автомат шалгагч (устгал, анхааруулга) ажиллана; сангийн эрхгүй бол үгүй', async () => {
  const ready = (env) => { const rt = createConsultRuntime(env); return [rt.ready(), rt.sweepReady()]; };
  const all = { FIREBASE_SERVICE_ACCOUNT: '{"client_email":"a"}', CONSULT_TOKEN_KEY: TOKEN_KEY, UBBEAUTY_SECRET_KEY: UB_KEY };
  assert.deepEqual(ready(all), [true, true]);
  assert.deepEqual(ready({ ...all, UBBEAUTY_SECRET_KEY: '' }), [false, true]);
  assert.deepEqual(ready({ ...all, CONSULT_TOKEN_KEY: '' }), [false, true]);
  assert.deepEqual(ready({ ...all, FIREBASE_SERVICE_ACCOUNT: '' }), [false, false]);
  assert.deepEqual(ready({}), [false, false]);
  // Асуумж: зургийн сан мөн хэрэгтэй (UB Beauty-ийн түлхүүр биш)
  const forms = (env) => createConsultRuntime(env).formsReady();
  const store = { CONSULT_BLOB_STORE_ID: 'store_Zohiomol0Private' };
  assert.deepEqual([forms(all), forms({ ...all, ...store }), forms({ ...all, ...store, UBBEAUTY_SECRET_KEY: '' })], [false, true, true]);
  for (const key of ['CONSULT_TOKEN_KEY', 'FIREBASE_SERVICE_ACCOUNT']) assert.equal(forms({ ...all, ...store, [key]: '' }), false, key);
  assert.equal(forms({ ...all, ...store, BLOB_STORE_ID: store.CONSULT_BLOB_STORE_ID }), false, 'нийтийн видеоны санг андуурч заасан');
  // Шалгагчийн runner ч мөн адил: түлхүүргүй бол захидалд холбоос хийх гэж оролдохгүй (захидал нь дундаа тасарч «тодорхойгүй» болно)
  const inRunner = async (env) => {
    const rt = createConsultRuntime(env);
    rt.store.settings = async () => readSettings({});
    rt.store.get = async () => ({ c: readConsult(ID, { state: 'booked', startMs: Date.now() + HOUR, endMs: Date.now() + 2 * HOUR }), updateTime: 'x' });
    return (await rt.runner.erase(ID, 'all')).settings.forms;
  };
  assert.deepEqual([await inRunner({ ...all, ...store }), await inRunner({ ...all, ...store, CONSULT_TOKEN_KEY: '' }), await inRunner(all)], [true, false, false]);
});

test('жинхэнэ холболт: оролтын файл, wiring.js логик бүрийн шаарддаг хамаарлыг БҮГДИЙГ өгдөг (тест хуурамч орчинд ажилладаг тул мартсан нь сайтад гарч байж л мэдэгдэнэ)', () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  /** Логикийн заавал хэрэглэдэг хамаарлууд: орлох утгатай (`??`, `=`) нь орохгүй */
  const needs = (src, name) => {
    const body = src.slice(src.indexOf(`export function ${name}(`));
    const names = (list) => list.split(',').map((x) => x.trim()).filter((x) => x && !x.includes('=')).map((x) => x.split(':')[0].trim());
    const inline = /^export function \w+\(\{([^}]*)\}\)/.exec(body);
    return new Set([...(inline ? names(inline[1]) : []), ...[...body.matchAll(/const \{([^}]*)\} = deps;/g)].flatMap((m) => names(m[1])),
      ...[...body.matchAll(/\bdeps\.(\w+)\b(?!\s*\?\?)/g)].map((m) => m[1]).filter((x) => x !== 'fetchImpl')]);
  };
  /** `name({ … })` дуудлагын хамаарлууд, жинхэнэ утгаар нь */
  const given = (src, name, scope) => {
    const from = src.indexOf(`${name}({`) + name.length;
    let depth = 0;
    let to = from;
    do { depth += '({['.includes(src[to]) ? 1 : ')}]'.includes(src[to]) ? -1 : 0; to += 1; } while (depth);
    return new Function('scope', `with (scope) return (${src.slice(from + 1, to - 1)});`)(scope);
  };
  const env = { FIREBASE_SERVICE_ACCOUNT: '{"client_email":"a"}', CONSULT_TOKEN_KEY: TOKEN_KEY, UBBEAUTY_SECRET_KEY: UB_KEY, CRON_SECRET };
  const check = (file, src, scope) => {
    const calls = [...src.matchAll(/^import \{ (create\w+) \} from '(\.[^']+)';$/gm)].filter(([, name, path]) => /consult\/|^\.\//.test(path) && src.includes(`${name}({`));
    for (const [, name, path] of calls) {
      const has = given(src, name, scope);
      for (const key of needs(read(new URL(path, `file:///${file}`).pathname.slice(1)), name)) assert.notEqual(has[key], undefined, `${file}: ${name}({ ${key} })`);
    }
    return calls.length;
  };
  const rt = createConsultRuntime(env);
  const files = { 'api/consult.js': 1, 'api/consult-form.js': 1, 'api/consult-doctor.js': 1, 'api/consult-admin.js': 2, 'api/consult-google.js': 1, 'api/cron/consult.js': 1 };
  for (const [file, n] of Object.entries(files)) assert.equal(check(file, read(file), { rt, visits: {}, createConsultRuntime: () => rt, consultStatus: () => ({}) }), n, file);
  // Шалгагчийн нэмэлт ажлууд заавал биш хамаарал тул дээрхэд баригдахгүй: мартвал бүртгэлгүй үзлэг, ажилтны захидал чимээгүй зогсоно
  assert.equal(given(read('api/cron/consult.js'), 'createConsultCron', { rt }).jobs, rt.jobs);
  assert.deepEqual(Object.entries(rt.jobs).map(([k, v]) => [k, typeof v]), [['unlinked', 'function'], ['alerts', 'function'], ['pilot', 'function']], 'ажилтны мэдэгдэл «Туршилт»-ын жагсаалтаас түрүүлнэ');
  // wiring.js дотор: түрүүлж үүсгэснийг нь дараагийнх нь авна → нэр бүр байгаа эсэх
  const any = new Proxy(function f() {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 'x' : any), apply: () => any });
  assert.equal(check('api/_lib/consult/wiring.js', read('api/_lib/consult/wiring.js'), new Proxy({}, { has: (_, k) => typeof k === 'string', get: (_, k) => (k === Symbol.unscopables ? undefined : any) })), 10);
});

// ── Цэвэр дүрэм ─────────────────────────────────────────────────────────────

test('flow: гэмтсэн баримт аюулгүй уншигдана; хуваарь, устгах өдөр, урилгын гарын үсэг зөвхөн баримтаас (бичвэрээс биш)', () => {
  const S = readSettings({ doctors: [{ ...DOC1, email: DOC1_MAIL }] }, [DOC1_MAIL]);
  const c0 = readConsult(ID, { state: 'хачин', email: 'буруу', inv: 'x', ub: null, startMs: 'x' });
  assert.deepEqual([c0.state, c0.email, c0.inv.state, c0.inv.gen, c0.startMs, c0.token], ['awaiting', '', 'none', 0, 0, 1]);
  assert.equal(planInvite({ ...c0, state: 'booked', startMs: VISIT_AT, endMs: VISIT_AT + 20 * MIN }, S, T0).op, 'none', 'хаяггүй бол илгээхгүй');
  const base = readConsult(ID, { state: 'booked', email: GUEST.email, doctorId: DOC1.id, startMs: VISIT_AT, endMs: VISIT_AT + 20 * MIN, createdAt: T0, bookedAt: T0, ub: { pay: 'paid' } });
  const sig = wantedInvite(base, S, T0).sig;
  assert.equal(wantedInvite({ ...base, doctorName: 'Өөр бичлэг', firstName: 'Өөр' }, S, T0).sig, sig, 'нэрийн бичлэг засах нь дахин илгээх шалтгаан биш');
  for (const over of [{ startMs: VISIT_AT + MIN }, { endMs: VISIT_AT + 30 * MIN }, { doctorId: DOC2.id }, { email: 'x@example.com' }]) assert.notEqual(wantedInvite({ ...base, ...over }, S, T0).sig, sig, JSON.stringify(over));
  assert.notEqual(wantedInvite(base, readSettings({ doctors: [{ ...DOC1, email: 'oor@example.org' }] }, ['oor@example.org']), T0).sig, sig, 'эмчийн хаяг солигдсон');
  assert.deepEqual(wantedInvite({ ...base, email: DOC1_MAIL }, S, T0).guests, [DOC1_MAIL], 'эмч өөрөө захиалсан бол нэг л зочин');
  assert.equal(wantedInvite(base, S, VISIT_AT + 20 * MIN), null, 'дууссан үзлэгт урилга хэрэггүй');
  assert.equal(wantedInvite({ ...base, missing: true }, S, T0), null);
  assert.match(eventId(ID, 1), /^c[0-9a-f]{40}$/);
  assert.notEqual(eventId(ID, 1), eventId(ID, 2));
  // Хуваарь: ойрын үзлэгийг ойр ойрхон, холынхыг цөөн (завсраас нэг минут бага: cron минутынхаа дотор хэдэн ч секундэд эхэлнэ)
  const every = (c, t = T0) => schedule(c, t).nextAt - t + MIN;
  assert.equal(every(base), 15 * MIN);
  assert.equal(every({ ...base, startMs: T0 + 5 * DAY, endMs: T0 + 5 * DAY + 20 * MIN }), 15 * MIN);
  assert.equal(every({ ...base, startMs: T0 + 20 * DAY, endMs: T0 + 20 * DAY + 20 * MIN }), 30 * MIN);
  assert.deepEqual([every(base, VISIT_AT + HOUR), every(base, VISIT_AT + DAY), every(base, VISIT_AT + 4 * DAY)], [15 * MIN, 2 * HOUR, 3 * HOUR], 'дууссан үзлэг: ирээгүй хүнийг хожим зөөж болно');
  assert.equal(every({ ...base, doneAt: VISIT_AT + HOUR }, VISIT_AT + 4 * DAY), DAY, 'эмч «хийсэн» гэсэн');
  assert.deepEqual([isOver(base, VISIT_AT + 30 * DAY), isOver(base, VISIT_AT + 31 * DAY)], [false, true]);
  const off = { ...base, state: 'cancelled', cancelledAt: T0, startMs: T0 + 9 * DAY, endMs: T0 + 9 * DAY + 20 * MIN };
  assert.deepEqual([every(off), every(off, T0 + DAY), every(off, T0 + 8 * DAY)], [15 * MIN, 2 * HOUR, 15 * MIN], 'цуцлагдсан');
  assert.deepEqual([every(off, T0 + 9 * DAY + 11 * HOUR), every(off, T0 + 10 * DAY), every(off, T0 + 13 * DAY)], [15 * MIN, 3 * HOUR, DAY], 'цаг нь өнгөрсөн ч сэргээж, тэр өдрийнх нь орой руу зөөж болно');
  assert.equal(every({ ...base, state: 'awaiting' }), 5 * MIN);
  assert.equal(every({ ...base, state: 'awaiting', createdAt: T0 - 2 * HOUR }), 30 * MIN);
  assert.equal(schedule({ ...base, state: 'lapsed', createdAt: T0 - KEEP_UNPAID_MS + MIN }, T0).nextAt, T0 + MIN, 'устгах цаг ойр бол түүгээр');
  assert.equal(purgeAt({ ...base, state: 'awaiting', ub: { ...base.ub, pay: 'pending' } }, T0), VISIT_AT + 20 * MIN + KEEP_UNSURE_MS, 'төлөөгүй нь тодорхойгүй бол үзлэгийн өдрийг өнгөртөл');
  assert.equal(purgeAt({ ...base, state: 'awaiting' }, T0), VISIT_AT + 20 * MIN + KEEP_CLOSED_MS, 'төлсөн нь мэдэгдэж байгаа, баталгаажаагүй: маргаан шийдэх хугацаагаар');
  assert.ok(LEASE_MS >= 60_000, 'түрээс функцийн дээд хугацаанаас урт');
  // decide: оролтыг өөрчлөхгүй
  const frozen = Object.freeze({ ...base, ub: Object.freeze(base.ub) });
  const b = { found: true, status: 'cancelled', pay: 'paid', startMs: VISIT_AT, endMs: VISIT_AT + 20 * MIN, serviceId: CONSULT_SERVICE_ID, doctorId: DOC1.id, doctorName: 'x', name: '', phone: '' };
  assert.equal(decide(frozen, b, T0).state, 'cancelled');
  // Төлөгдсөн үзлэг түр «хүлээж буй» гэж уншигдсан ч урилга хэвээр
  assert.equal(decide(frozen, { ...b, status: 'pending_confirmation' }, T0).state, 'booked');
});

test('store: үзлэгийн id-ийн хэлбэр шалгагдана; хувилбаргүй бичилт хийхгүй; устсан баримтыг сэргээхгүй', async () => {
  const e = await consultEnv();
  for (const id of ['x', '../video_permits/open', `${ID}/x`, '', undefined]) {
    await assert.rejects(() => e.store.get(id), TypeError);
    await assert.rejects(() => e.store.remove(id), TypeError);
  }
  await assert.rejects(() => e.store.put(ID, { email: 'x' }, ''), TypeError);
  await e.store.park(ID, 5, 6);
  assert.equal(e.doc(ID), null, 'park байхгүй баримт үүсгэхгүй');
  await assert.rejects(() => e.store.putResult(ID, { inv: {} }), (x) => x.isNotFound === true);
  // Өглөөний захидлын өдрийг НЭГ ажил л авна; бусад талбар хэвээр
  assert.deepEqual([await e.store.takeDay(5), await e.store.takeDay(5), await e.store.takeDay(6)], [true, false, true]);
  await e.store.saveSweep({ at: 7 });
  assert.deepEqual((await Promise.all([e.store.takeDay(8), e.instance().store.takeDay(8), e.instance().store.takeDay(8)])).filter(Boolean), [true]);
  assert.deepEqual(e.ffs.read('consult_settings/sweep'), { day: 8, at: 7 });
  // Тохиргооны кэш: 30 секунд, шинэ instance шууд шинийг уншина
  assert.equal((await e.store.settings()).mode, 'test');
  e.setSettings({ mode: 'off' });
  assert.equal((await e.store.settings()).mode, 'test');
  assert.equal((await createConsultStore({ fs: e.fs, now: e.now }).settings()).mode, 'off');
  e.clock.t += 31_000;
  assert.equal((await e.store.settings()).mode, 'off');
});
