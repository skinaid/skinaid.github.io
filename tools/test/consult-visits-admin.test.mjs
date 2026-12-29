// Admin «Онлайн үзлэг» → «Захиалгууд», «Тохиргоо» (api/_lib/consult/visits-admin.js): тохиргоо зэрэг өөрчлөгдөхөд дарж бичихгүй, «Нээлттэй»
// горимыг бүх зүйл бэлэн үед л хүлээж авна, эмчийн жагсаалт UB Beauty-ээс, утас санд биш тэр дор нь уншигдана, «Дахин илгээх» хязгаартай, admin-api.js-ээр
// нэвтрэлтийн АРД ажиллана. Сүлжээгүй. Бүх нэр, утас, хаяг ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createConsultAdminHandler } from '../../api/_lib/consult/admin-api.js';
import { deleteWrite } from '../../api/_lib/firestore.js';
import { MAX_MAILS } from '../../api/_lib/consult/runner.js';
import { SWEEP_LATE_MS } from '../../api/_lib/consult/settings.js';
import { SETTINGS_DOC } from '../../api/_lib/consult/store.js';
import { NOTICE_REFUND, NOTICE_RESCHEDULE } from '../../api/_lib/consult/texts.js';
import { VISIT_ACTIONS } from '../../api/_lib/consult/visits-admin.js';
import { bid, consultEnv, DAY, DOC1, DOC1_MAIL, DOC2, GUEST, MIN, SENDER, T0, TOKEN_KEY } from './_consult-env.mjs';
import { SCOPES } from './_fake-google.mjs';

const ID = bid(1);
const ADMIN = { email: 'hello@skinaid.mn' };
const act = async (e, body) => e.admin.handle(body, ADMIN, e.now());
async function booked(e, id = ID, over = {}, booking = {}) {
  const token = await e.register(id, over, booking);
  e.fub.pay(id);
  await e.pass(5 * MIN);
  return token;
}

test('settings-get: тохиргоо + UB Beauty-ийн эмч нар + туршилтын холбоос + шалгагчийн байдал; UB Beauty унтарсан ч хадгалсан хаяг алга болохгүй', async () => {
  const e = await consultEnv({ settings: { doctors: [{ ...DOC1, email: DOC1_MAIL }] } });
  await e.sweep();
  const r = (await act(e, { action: 'settings-get' })).body;
  assert.deepEqual(r.settings, { mode: 'test', minNoticeH: 3, openMeet: false, alertEmail: '', notices: { refund: NOTICE_REFUND, reschedule: NOTICE_RESCHEDULE }, updatedAt: 0, by: '' });
  assert.deepEqual(r.doctors, [{ ...DOC1, email: DOC1_MAIL, ok: true, gone: false, mailedAt: 0 }, { ...DOC2, email: '', ok: false, gone: false, mailedAt: 0 }]);
  assert.equal(r.testLink, `https://www.skinaid.mn/#onlain-uzleg=${e.key}`);
  assert.ok(!r.testLink.includes(TOKEN_KEY));
  assert.deepEqual([r.ready, r.doctorsError, r.sweep, r.stuck], [{ ub: true, cron: true, forms: false }, '', { at: T0, failed: 0 }, 0]);
  assert.deepEqual(r.limits, { minNoticeH: 72, notice: { min: 20, max: 400 } });
  // Эмч UB Beauty-ийн жагсаалтаас гарсан: хаяг нь харагдсаар
  e.fub.state.doctors = [DOC2];
  assert.deepEqual((await act(e, { action: 'settings-get' })).body.doctors, [{ ...DOC2, email: '', ok: false, gone: false, mailedAt: 0 }, { ...DOC1, email: DOC1_MAIL, ok: true, gone: true, mailedAt: 0 }]);
  e.fub.state.fail = { status: 500, body: '{}' };
  const down = (await act(e, { action: 'settings-get' })).body;
  assert.deepEqual([down.doctorsError, down.doctors], ['ub', [{ ...DOC1, email: DOC1_MAIL, ok: true, gone: false, mailedAt: 0 }]]);
});

test('settings-save «Нээлттэй»: бүх холболт, эмч бүрийн хаяг бэлэн үед л; дутууг нэрлэнэ, юу ч хадгалахгүй; нээлттэй үед бичвэр засахад саадгүй', async () => {
  const e = await consultEnv({ photos: true, seen: [DOC1_MAIL] });
  const save = async (over) => {
    const g = (await act(e, { action: 'settings-get' })).body;
    return act(e, { action: 'settings-save', stamp: g.stamp, settings: { ...g.settings, alertEmail: 'resepshn@example.org', doctors: g.doctors, ...over } });
  };
  const refused = async (missing, over = {}) => {
    const r = await save({ mode: 'on', ...over });
    assert.deepEqual([r.status, r.body.error, r.body.field, r.body.missing], [409, 'not_open', 'mode', missing]);
    assert.equal(e.ffs.read(SETTINGS_DOC).mode, 'test');
  };
  await refused(['checker', 'signin']);
  await e.sweep();
  await refused(['doctors'], { doctors: [{ ...DOC1, email: DOC1_MAIL }] });
  await refused(['signin']);
  await e.see('emch.hoyor@example.org', 'list');                      // эмч өөрөө нэг удаа нэвтэрлээ
  await refused(['alert'], { alertEmail: '' });
  e.photos.state.on = false;
  await refused(['forms']);
  e.photos.state.on = true;
  e.fub.state.fail = { status: 500, body: '{}' };
  await refused(['ub']);
  e.fub.state.fail = null;
  e.clock.t += SWEEP_LATE_MS + 1;
  await refused(['checker']);
  await e.sweep();
  assert.equal((await save({ mode: 'on' })).status, 200);
  assert.equal(e.ffs.read(SETTINGS_DOC).mode, 'on');
  // Нээлттэй болсны дараа: шалгагч хоцорсон, UB Beauty уншигдахгүй ч бичвэрээ засна, хаана
  e.clock.t += 60 * MIN;
  e.fub.state.fail = { status: 500, body: '{}' };
  assert.equal((await save({ minNoticeH: 6 })).body.settings.minNoticeH, 6);
  const mute = await save({ alertEmail: '' });
  assert.deepEqual([mute.status, mute.body.error, mute.body.missing], [409, 'not_open', ['alert']], 'нээлттэй байхад мэдэгдэл авах хүнгүй үлдээхгүй');
  assert.equal((await save({ mode: 'off' })).body.settings.mode, 'off');
  await refusedOff();
  async function refusedOff() { const r = await save({ mode: 'on' }); assert.deepEqual([r.status, r.body.missing], [409, ['ub', 'checker']]); }
  // Google холбогдоогүй
  const f = await consultEnv({ photos: true, connected: false });
  await f.sweep();
  const g = (await act(f, { action: 'settings-get' })).body;
  assert.deepEqual((await act(f, { action: 'settings-save', stamp: g.stamp, settings: { ...g.settings, mode: 'on', alertEmail: 'resepshn@example.org', doctors: g.doctors } })).body.missing, ['google']);
});

test('settings-save: уншсан хувилбар хэвээр бол л; зэрэг өөрчилсөн бол conflict; анхны хадгалалт', async () => {
  const e = await consultEnv();
  const g1 = (await act(e, { action: 'settings-get' })).body;
  const settings = { mode: 'test', minNoticeH: 5, openMeet: false, notices: { refund: NOTICE_REFUND, reschedule: NOTICE_RESCHEDULE }, doctors: [{ id: DOC1.id, name: DOC1.name, email: 'shine.emch@example.org' }] };
  const r = await act(e, { action: 'settings-save', settings, stamp: g1.stamp });
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.settings.minNoticeH, r.body.settings.by, r.body.settings.updatedAt], [5, ADMIN.email, T0]);
  assert.deepEqual(r.body.doctors.map((d) => d.email), ['shine.emch@example.org', '']);
  assert.notEqual(r.body.stamp, g1.stamp);
  // Хуучин хувилбартай админ
  const old = await act(e, { action: 'settings-save', settings: { ...settings, minNoticeH: 9 }, stamp: g1.stamp });
  assert.deepEqual([old.status, old.body.error], [409, 'conflict']);
  assert.equal(e.ffs.read('consult_settings/main').minNoticeH, 5);
  for (const [body, status, error, field] of [
    [{ settings: { ...settings, mode: 'open' }, stamp: r.body.stamp }, 400, 'bad_settings', 'mode'], [{ settings: { ...settings, minNoticeH: 100 }, stamp: r.body.stamp }, 400, 'bad_settings', 'minNoticeH'],
    [{ settings: { ...settings, doctors: [{ id: DOC1.id, email: 'x' }] }, stamp: r.body.stamp }, 400, 'bad_email', DOC1.id], [{ settings }, 400, 'bad_request', undefined],
  ]) { const x = await act(e, { action: 'settings-save', ...body }); assert.deepEqual([x.status, x.body.error, x.body.field], [status, error, field]); }
  // Хараахан хадгалаагүй (баримтгүй) үеийн эхний хадгалалт
  const f = await consultEnv();
  await f.fs.commit([deleteWrite(SETTINGS_DOC)]);
  const g2 = (await act(f, { action: 'settings-get' })).body;
  assert.deepEqual([g2.stamp, g2.settings.mode], ['', 'off']);
  assert.equal((await act(f, { action: 'settings-save', settings, stamp: '' })).status, 200);
  assert.equal((await act(f, { action: 'settings-save', settings, stamp: '' })).body.error, 'conflict');
});

test('visits, visit: жагсаалтад и-мэйл, утас алга; дэлгэрэнгүйд утас UB Beauty-ээс тэр дор нь; өнгөрсөн / ирэх тусдаа, ойрынхоос нь', async () => {
  const e = await consultEnv();
  await booked(e, bid(1), {}, { startMs: T0 + 3 * DAY });
  await booked(e, bid(2), { email: 'hoyor@example.com', firstName: 'Дорж' }, { startMs: T0 + DAY });
  await e.register(bid(3), { email: 'gurav@example.com' }, { startMs: T0 + 2 * DAY });
  const list = (await act(e, { action: 'visits', when: 'ahead' })).body;
  assert.deepEqual(list.visits.map((v) => [v.id, v.state, v.invite]), [[bid(2), 'booked', 'sent'], [bid(3), 'awaiting', 'none'], [bid(1), 'booked', 'sent']]);
  assert.deepEqual([list.when, list.more], ['ahead', false]);
  assert.equal(list.visits[0].name, 'Бат Дорж');
  for (const s of ['example.com', GUEST.phone, 'meet.google.com']) assert.ok(!JSON.stringify(list).includes(s), s);
  const d = (await act(e, { action: 'visit', id: bid(2) })).body.visit;
  assert.deepEqual([d.email, d.doctorEmail, d.phone, d.pay, d.open, d.error], ['hoyor@example.com', DOC1_MAIL, GUEST.phone, 'paid', false, '']);
  assert.match(d.meet, /^https:\/\/meet/);
  assert.match(d.consent.refund, /буцаан олгохгүй/);
  e.fub.state.fail = new TypeError('fetch failed');
  assert.equal((await act(e, { action: 'visit', id: bid(2) })).body.visit.phone, '', 'UB Beauty уншигдахгүй бол хоосон');
  e.fub.state.fail = null;
  e.clock.t = T0 + 2 * DAY + 30 * MIN;
  assert.deepEqual((await act(e, { action: 'visits', when: 'past' })).body.visits.map((v) => v.id), [bid(3), bid(2)]);
  assert.deepEqual((await act(e, { action: 'visits', when: 'x' })).body.visits.map((v) => v.id), [bid(1)]);
  for (const id of ['x', undefined, '../x', [ID]]) assert.deepEqual([(await act(e, { action: 'visit', id })).status, (await act(e, { action: 'visit', id })).body.error], [400, 'bad_request']);
  for (const action of ['visit', 'visit-check', 'visit-resend']) assert.deepEqual((await act(e, { action, id: bid(9) })).body, { ok: false, error: 'not_found' }, action);
  assert.equal((await act(e, { action: 'visit-email', id: bid(9), email: 'a@b.mn' })).body.error, 'not_found');
  assert.equal((await act(e, { action: 'visit-email', id: bid(1), email: 'буруу' })).body.error, 'bad_email');
});

test('visit-resend: урилга яваагүй бол урилгыг, явсан бол загвартай урилгыг ЗӨВХӨН үйлчлүүлэгчид; завсар, дээд тоо; төлөөгүй / өнгөрсөнд үгүй', async () => {
  const e = await consultEnv();
  await e.register(ID);
  assert.deepEqual((await act(e, { action: 'visit-resend', id: ID })).body, { ok: false, error: 'closed' }, 'төлөөгүй');
  e.g.revokeAll(SENDER);
  e.clock.t += 2 * 60 * MIN;
  e.fub.pay(ID);
  await e.sweep();
  assert.equal(e.doc(ID).inv.state, 'failed');
  await e.connect();
  e.clock.t += 1_000;
  let r = (await act(e, { action: 'visit-resend', id: ID })).body;
  assert.deepEqual([r.how, r.visit.invite], ['invite', 'sent'], 'завсар хүлээхгүй шууд илгээнэ');
  assert.deepEqual([e.g.changes.length, e.g.mails.map((m) => m.to)], [1, [GUEST.email, DOC1_MAIL]]);
  const letter = (state, at) => ({ state, at, err: '', gone: false });
  assert.deepEqual(r.visit.letters, { customer: letter('sent', e.clock.t), doctor: letter('sent', e.clock.t), former: letter('none', 0) });
  e.clock.t += 5_000;
  r = (await act(e, { action: 'visit-resend', id: ID })).body;
  assert.deepEqual([r.how, r.visit.mails], ['mail', 1]);
  assert.equal(e.g.changes.length, 1, 'Google-ийн урилга давтагдахгүй');
  assert.deepEqual(e.g.mails.slice(2).map((m) => m.to), [GUEST.email]);
  const parts = e.g.mailParts(e.g.mails[2].mime);
  assert.match(parts.subject, /^Онлайн үзлэгийн урилга: /);
  assert.ok(parts['text/plain'].includes('Урилгыг танд дахин илгээж байна.'));
  assert.ok(parts['text/plain'].includes(e.doc(ID).inv.meet) && parts['text/html'].includes(e.doc(ID).inv.meet));
  assert.equal((await act(e, { action: 'visit-resend', id: ID })).body.error, 'too_soon');
  // Цонхонд нэрлэсэн хүмүүсийг (`resendTo`) буцааж илгээнэ: одоогийнхтой зөрвөл юу ч хийхгүй, шинэ дэлгэрэнгүй буцаана
  assert.deepEqual((await act(e, { action: 'visit', id: ID })).body.visit.resendTo, ['customer']);
  for (const to of ['customer', [], ['x'], ['__proto__'], [['customer']], null, { 0: 'customer', length: 1 }]) assert.deepEqual((await act(e, { action: 'visit-resend', id: ID, to })).body, { ok: false, error: 'bad_request' }, JSON.stringify(to));
  r = await act(e, { action: 'visit-resend', id: ID, to: ['doctor'] });
  assert.deepEqual([r.status, r.body.ok, r.body.how, r.body.who, r.body.visit.id, e.g.mails.length], [200, true, 'changed', [], ID, 3]);
  for (let i = 1; i < MAX_MAILS; i += 1) { e.clock.t += 2 * MIN; assert.equal((await act(e, { action: 'visit-resend', id: ID, to: ['customer'] })).body.how, 'mail'); }
  e.clock.t += 2 * MIN;
  assert.deepEqual([(await act(e, { action: 'visit-resend', id: ID })).status, e.g.mails.length], [429, 2 + MAX_MAILS]);
  // Захидал Google-д татгалзагдвал тоологдсон хэвээр (давхар явуулахгүй), алдаа дээш гарна
  const f = await consultEnv();
  await booked(f);
  f.clock.t += MIN;
  f.g.failNext.push({ match: (u) => u.includes('gmail'), status: 500, body: {} });
  await assert.rejects(() => act(f, { action: 'visit-resend', id: ID }), (x) => x.name === 'GoogleError');
  assert.deepEqual([f.doc(ID).mails, f.g.mails.length, f.doc(ID).letterCustomer.state], [1, 2, 'sent']);
  f.clock.t = T0 + 3 * DAY;
  assert.equal((await act(f, { action: 'visit-resend', id: ID })).body.error, 'closed', 'өнгөрсөн үзлэг');
});

test('visit-check: завсрыг тойрч шууд оролдоно; ГЭХДЭЭ илгээж буй ажлын түрээсийг тойрохгүй (давхар урилгагүй)', async () => {
  const e = await consultEnv();
  await e.register(ID);
  e.fub.pay(ID);
  e.hooks.beforeGoogle = async (url, init) => {
    if (init.method !== 'POST' || !url.includes('/events')) return;
    e.hooks.beforeGoogle = null;
    const r = await e.instance().admin.handle({ action: 'visit-check', id: ID }, ADMIN, e.now());
    assert.equal(r.body.visit.invite, 'sending');
  };
  e.clock.t += 5 * MIN;
  await e.sweep();
  await e.pass(20 * MIN);
  assert.equal(e.g.changes.length, 1);
  assert.equal(e.doc(ID).inv.state, 'sent');
});

test('admin-api: үйлдлүүд нэвтрэлтийн АРД; танигдаагүй үйлдэл bad_request; туршилтын урилга open:true үед Meet-ийг нээж үр дүнг хэлнэ', async () => {
  const e = await consultEnv({ scopes: [SCOPES.calendar, SCOPES.gmail, SCOPES.meet] });
  const seen = [];
  let allow = true;
  const handler = createConsultAdminHandler({
    google: e.google, calendar: e.calendar, meet: e.meet, mailer: e.mailer, fs: e.fs, now: e.now, log: () => {}, status: () => ({}), formsReady: () => false, settings: () => e.store.settings(true),
    visits: { handle: async (body, admin, startedAt) => { seen.push([body.action, admin.email, startedAt]); return { status: 418, body: { ok: false, error: 'x' } }; } },
    verifyIdToken: async () => { if (!allow) throw new Error('no'); return { email: ADMIN.email, uid: 'u' }; },
  });
  const post = async (body) => { const r = await handler(new Request('https://www.skinaid.mn/api/consult-admin', { method: 'POST', headers: { Origin: 'https://www.skinaid.mn', 'Content-Type': 'application/json', Authorization: 'Bearer a.b.c' }, body: JSON.stringify(body) })); return { status: r.status, json: await r.json() }; };
  for (const action of VISIT_ACTIONS) assert.deepEqual(await post({ action }), { status: 418, json: { ok: false, error: 'x' } }, action);
  assert.deepEqual(seen, VISIT_ACTIONS.map((a) => [a, ADMIN.email, T0]));
  for (const action of ['visit-delete', 'VISITS', '__proto__', ['visits']]) assert.equal((await post({ action })).json.error, 'bad_request', String(action));
  assert.equal(seen.length, VISIT_ACTIONS.length);
  allow = false;
  for (const action of VISIT_ACTIONS) assert.equal((await post({ action })).status, 401, action);
  assert.equal(seen.length, VISIT_ACTIONS.length);
  allow = true;
  const ok = (await post({ action: 'test-invite', emails: ['zochin@example.com'], open: true })).json;
  assert.deepEqual([ok.ok, ok.open], [true, 'ok']);
  assert.deepEqual([...e.g.spaces.values()].map((s) => s.accessType), ['OPEN']);
  e.g.opts.meetApi = false;
  const no = (await post({ action: 'test-invite', emails: ['zochin@example.com'], open: true })).json;
  assert.deepEqual([no.ok, no.open], [true, 'http_403_SERVICE_DISABLED'], 'урилга явсан хэвээр');
  assert.equal((await post({ action: 'test-invite', emails: ['zochin@example.com'] })).json.open, undefined);
  e.g.opts.meet = 'pending';
  e.g.opts.pendingReads = 99;
  assert.equal((await post({ action: 'test-invite', emails: ['zochin@example.com'], open: true })).json.open, 'no_link');
  assert.equal(e.g.changes.length, 4);
  // google-start: нэмэлт зөвшөөрлийг зөвхөн meet: true үед
  const scope = async (body) => new URL((await post({ action: 'google-start', ...body })).json.url).searchParams.get('scope').includes('meetings.space.settings');
  assert.deepEqual([await scope({}), await scope({ meet: false }), await scope({ meet: true })], [false, false, true]);
});
