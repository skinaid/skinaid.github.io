// Сайтын маягт — POST /api/consult (api/_lib/consult/public-api.js): нэвтрэлтгүй тул хамгаалалтын дараалал (Origin → JSON → хэмжээ → үйлдэл →
// түлхүүр), түлхүүргүй хүн серверээр нэг ч гадны хүсэлт хийлгэж чадахгүй, бүртгэхдээ UB Beauty-тэй тулгана (утас, үйлчилгээ, төлөв),
// өөр хүний захиалгыг харах / засах боломжгүй, хариунд хувийн мэдээлэл ил гарахгүй. Сүлжээгүй. Бүх нэр, утас, хаяг ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clientIp, createBudget, createLimiter, DAY_MS } from '../../api/_lib/consult/limit.js';
import {
  CONSULT_MAX_BODY, CONSULT_ORIGIN, createConsultPublicHandler, DAY_READS, HEALTH_MS, OPEN_CACHE, POLLS_MAX, READS_MAX, START_DAY_MAX, START_MAX, START_WINDOW_MS, STATUS_FRESH_MS,
} from '../../api/_lib/consult/public-api.js';
import { FAULT_MS, SWEEP_DEAD_MS } from '../../api/_lib/consult/settings.js';
import { NOTICE_REFUND, NOTICE_RESCHEDULE } from '../../api/_lib/consult/texts.js';
import { customerToken } from '../../api/_lib/consult/tokens.js';
import { bid, consultEnv, DAY, DOC1, DOC1_MAIL, DOC2, GUEST, HOUR, MIN, SENDER, T0, TOKEN_KEY } from './_consult-env.mjs';

const ID = bid(1);
const OTHER = bid(2);
const outside = (e) => e.ffs.calls.length + e.fub.calls.length + e.g.calls.length;
/** «Нээлттэй», урилга хүргэх бүх зүйл бэлэн */
async function openEnv(o = {}) {
  const e = await consultEnv({ photos: true, ...o, settings: { mode: 'on', ...o.settings } });
  await e.sweep();
  return e;
}
/** Гараар угсарсан handler (бусад нь env-ийнх) */
const handlerOf = (e, o) => createConsultPublicHandler({ store: e.store, runner: e.runner, google: e.google, tokenKey: TOKEN_KEY, ready: () => true, formsReady: () => true, now: e.now, log: () => {}, ...o });
const get = async (e, handler = e.site) => {
  const res = await handler(new Request('https://www.skinaid.mn/api/consult'));
  return [res.status, res.headers.get('cache-control'), await res.json()];
};

test('хамгаалалт: Origin → Content-Type → хэмжээ → JSON → үйлдэл; хариу бүр no-store; эдгээрт сан, UB Beauty, Google-д хүрэхгүй', async () => {
  const e = await consultEnv();
  assert.equal(CONSULT_ORIGIN, 'https://www.skinaid.mn');
  const expect = async (o, status, error, body = { action: 'config', key: e.key }) => {
    const r = await e.post(body, o);
    assert.deepEqual([r.status, r.json], [status, { ok: false, error }], JSON.stringify(o).slice(0, 80));
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('access-control-allow-origin'), null, 'өөр сайтаас уншуулахгүй');
  };
  for (const origin of [null, 'https://skinaid.mn', 'http://www.skinaid.mn', 'https://www.skinaid.mn.evil.example', 'null']) await expect({ origin }, 403, 'origin');
  for (const contentType of [null, 'text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data']) await expect({ contentType }, 415, 'content_type');
  await expect({ raw: JSON.stringify({ action: 'config', pad: 'x'.repeat(CONSULT_MAX_BODY) }) }, 413, 'too_large');
  await expect({ raw: JSON.stringify({ action: 'config', pad: 'я'.repeat(CONSULT_MAX_BODY / 2) }) }, 413, 'too_large');
  for (const raw of ['', '{', 'null', '[]', '"config"', '7']) await expect({ raw }, 400, 'bad_json');
  for (const body of [{}, { action: 'nope' }, { action: ['config'] }, { action: 'constructor' }, { action: 'settings-get' }, { action: 'visits' }]) await expect({}, 400, 'bad_request', body);
  assert.equal(outside(e), 0);
});

test('config: «Туршилт» горимд зөвхөн туршилтын холбоостой зочинд, «Нээлттэй» бол бүгдэд; буруу түлхүүр UB Beauty, Google-д хүрэхгүй', async () => {
  const e = await consultEnv();
  const ok = await e.post({ action: 'config', key: e.key });
  assert.deepEqual(ok.json, { ok: true, minutes: 20, minNoticeH: 3, notices: { refund: NOTICE_REFUND, reschedule: NOTICE_RESCHEDULE }, rev: e.rev, forms: false, test: true, doctors: null });
  const n = outside(e);
  for (const key of [undefined, null, '', 'x', e.key.slice(1), `${e.key}x`, 7, [e.key], {}]) {
    const r = await e.post({ action: 'config', key });
    assert.deepEqual([r.status, r.json.error], [403, 'closed'], String(key));
  }
  assert.equal(outside(e), n, 'буруу түлхүүр: тохиргоо санах ойгоос, нэг ч гадны хүсэлтгүй');
  const off = await consultEnv({ settings: { mode: 'off' } });
  assert.deepEqual((await off.post({ action: 'config', key: off.key })).json, { ok: false, error: 'closed' });
  // «Нээлттэй»: түлхүүргүй ч ижил тохиргоо, «туршилт» биш
  const on = await openEnv();
  for (const key of [undefined, '', 'x', on.key]) {
    const r = await on.post({ action: 'config', key });
    assert.deepEqual(r.json, { ok: true, minutes: 20, minNoticeH: 3, notices: { refund: NOTICE_REFUND, reschedule: NOTICE_RESCHEDULE }, rev: on.rev, forms: true, test: false, doctors: [DOC1.id, DOC2.id] }, String(key));
  }
  // Сервер бэлэн биш (UB Beauty-ийн түлхүүр, эрх байхгүй): «хаалттай» биш «түр боломжгүй» — маягт хуучин журам руу шилжүүлэхгүй, утас харуулна
  const h = handlerOf(e, { ready: () => false });
  for (const action of ['config', 'start']) assert.deepEqual([(await e.post({ action, key: e.key }, { handler: h })).status, (await e.post({ action, key: e.key }, { handler: h })).json.error], [503, 'busy'], action);
  const bare = handlerOf(e, { tokenKey: '', ready: () => false });
  for (const [action, want] of [['config', 503], ['start', 503], ['status', 403], ['fix-email', 403]]) assert.equal((await e.post({ action, key: e.key, id: ID, token: '1.x' }, { handler: bare })).status, want, action);
});

test('GET: унтраалттай бол ЗАРАХГҮЙ (closed), «Туршилт»-д хуучин журам, нээлттэй бол тохиргоотойгоо — CDN 1 минут хадгална; алдаа, бэлэн бус үеийнхийг хадгалуулахгүй', async () => {
  const e = await consultEnv({ photos: true });
  await e.sweep();
  assert.deepEqual(await get(e), [200, OPEN_CACHE, { ok: true, open: false }]);
  assert.match(OPEN_CACHE, /(^|, )max-age=0, s-maxage=60(,|$)/, 'хөтөч өөрөө хадгалахгүй');
  e.setSettings({ mode: 'off' });
  e.clock.t += 31_000;
  assert.deepEqual((await get(e))[2], { ok: true, open: false, closed: true });
  e.g.calls.length = 0;
  e.setSettings({ mode: 'on' });
  e.clock.t += 31_000;
  assert.deepEqual((await get(e))[2], {
    ok: true, open: true, minutes: 20, minNoticeH: 3, notices: { refund: NOTICE_REFUND, reschedule: NOTICE_RESCHEDULE }, rev: e.rev, forms: true, test: false, doctors: [DOC1.id, DOC2.id],
  });
  assert.equal(e.fub.calls.length + e.g.calls.length, 0);
  assert.deepEqual(await get(e, handlerOf(e, { ready: () => false })), [503, 'no-store', { ok: false, error: 'busy' }]);
  const logs = [];
  const log = (m) => logs.push(m);
  const broken = handlerOf(e, { store: { settings: async () => { throw new TypeError('hello@skinaid.mn'); } }, log });
  assert.deepEqual([await get(e, broken), logs], [[500, 'no-store', { ok: false, error: 'server_error' }], ['[consult] сайт: хүсэлт амжилтгүй (TypeError)']]);
  // Холболтын байдал уншигдахгүй: «нээлттэй» гэж ч, «хуучин журмаар» гэж ч хэлэхгүй
  assert.deepEqual(await get(e, handlerOf(e, { google: { status: async () => { throw new TypeError('x'); } }, log })), [500, 'no-store', { ok: false, error: 'server_error' }]);
});

test('«Нээлттэй» ч урилга хүргэх боломжгүй бол ЗАРАХГҮЙ: Google салсан, зургийн сан салсан, шалгагч зогссон; засагдмагц өөрөө нээгдэнэ; бүртгэгдсэн үзлэг үргэлжилнэ', async () => {
  const e = await openEnv();
  const SHUT = { ok: true, open: false, closed: true };
  const start = async (id) => { e.fub.book(id); return (await e.post({ action: 'start', id, rev: e.rev, agree: true, ...GUEST })).json; };
  const now = async () => (await get(e))[2];
  assert.equal((await now()).open, true);
  const first = await start(ID);
  assert.equal(first.ok, true);
  // Google: зөвшөөрлийг цуцалсан. Шалгагч цаг тутам шинэ token авч мэднэ
  e.g.revokeAll(SENDER);
  e.clock.t += 61 * MIN;
  await e.sweep();
  assert.deepEqual(await now(), SHUT);
  assert.deepEqual([await start(OTHER), e.doc(OTHER)], [{ ok: false, error: 'closed' }, null]);
  assert.deepEqual((await e.post({ action: 'config' })).json, { ok: false, error: 'closed' });
  assert.equal((await e.status(ID, first.token)).visit.state, 'awaiting', 'аль хэдийн бүртгэгдсэн хүн төлбөрөө төлж дуусгана');
  await e.connect();
  assert.deepEqual(await now(), SHUT, 'байдлыг HEALTH_MS тутам л дахин уншина');
  e.clock.t += HEALTH_MS;
  assert.equal((await now()).open, true);
  e.photos.state.on = false;
  e.clock.t += HEALTH_MS;
  assert.deepEqual(await now(), SHUT);
  e.photos.state.on = true;
  await e.sweep();
  e.clock.t += SWEEP_DEAD_MS;
  assert.equal((await now()).open, true);
  e.clock.t += HEALTH_MS;
  assert.deepEqual(await now(), SHUT, 'шалгагч 30 минутаас удаан ажиллаагүй');
  // Туршилтын холбоос холболтоос үл хамаарна
  e.setSettings({ mode: 'test' });
  e.clock.t += 31_000;
  assert.equal((await e.post({ action: 'config', key: e.key })).json.ok, true);
});

test('«Нээлттэй»: зөвхөн урилга авч чадах эмчийг санал болгоно; баталгаажаагүй эмчийн захиалгыг төлөхөөс ӨМНӨ татгалзана', async () => {
  const e = await openEnv({ seen: [DOC1_MAIL] });
  assert.deepEqual((await get(e))[2].doctors, [DOC1.id]);
  e.fub.book(ID, { doctor: DOC2 });
  const r = await e.post({ action: 'start', id: ID, rev: e.rev, agree: true, ...GUEST });
  assert.deepEqual([r.status, r.json, e.doc(ID)], [409, { ok: false, error: 'no_doctor' }, null]);
  // Эмч өөрөө нэг удаа нэвтэрмэгц
  await e.see('emch.hoyor@example.org', 'list');
  e.clock.t += 31_000;
  assert.deepEqual((await get(e))[2].doctors, [DOC1.id, DOC2.id]);
  assert.equal((await e.post({ action: 'start', id: ID, rev: e.rev, agree: true, ...GUEST })).json.ok, true);
  // «Туршилт»: эмч нар нэвтрээгүй ч үзэж болно
  const t = await consultEnv({ seen: [] });
  await t.register(ID);
  assert.equal(t.doc(ID).state, 'awaiting');
});

test('хүсэлтийн хязгаар: нэг захиалгын байдлыг ойр ойрхон асуухад сан, UB Beauty-д хүрэхгүй; олон хаягаас таамаглах оролдлого UB Beauty-ийн хамтын хязгаарыг дуусгахгүй', async () => {
  const e = await openEnv();
  const token = await e.register(ID, { key: undefined });
  await e.status(ID, token);
  const n = outside(e);
  for (let i = 0; i < 20; i += 1) assert.equal((await e.status(ID, token)).ok, true);
  assert.equal(outside(e), n, `${STATUS_FRESH_MS} мс-ийн дотор сүүлийн хариу`);
  let refused = 0;
  for (let i = 0; i < POLLS_MAX + 5; i += 1) {
    e.clock.t += STATUS_FRESH_MS / 4;                                    // 4 асуулт тутмын 1 нь шинэ уншилт
    const r = await e.post({ action: 'status', id: ID, token });
    if (r.status === 429) refused += 1;
  }
  assert.equal(refused, 0, 'хэвийн асуудаг хуудас хязгаарт хүрэхгүй');
  // Зэрэг олон хүсэлт: хариу ирэхээс өмнө бүгд гараад явчихгүй
  e.clock.t += MIN;
  const burst = await Promise.all(Array.from({ length: POLLS_MAX + 10 }, () => e.post({ action: 'status', id: ID, token })));
  assert.equal(burst.filter((r) => r.status === 429).length, 10);
  // И-мэйлээ засмагц шинэ байдал шууд харагдана
  e.clock.t += MIN;
  await e.status(ID, token);
  assert.match((await e.post({ action: 'fix-email', id: ID, token, email: 'dorj@example.com' })).json.visit.email, /^d/);
  assert.match((await e.status(ID, token)).visit.email, /^d/);
  // Хаяг бүрээс цөөн оролдлого ч нийт нь хязгаартай
  e.clock.t += MIN;
  const before = e.fub.calls.length;
  const codes = [];
  for (let i = 0; i < READS_MAX + 5; i += 1) codes.push((await e.post({ action: 'start', id: bid(100 + i), rev: e.rev, agree: true, ...GUEST }, { ip: `198.51.100.${i}` })).status);
  assert.deepEqual([codes.filter((c) => c === 404).length, codes.filter((c) => c === 503).length, e.fub.calls.length - before], [READS_MAX, 5, READS_MAX]);
});

test('fix-email нь `status`-тай хамтын хязгаартай: дахин дахин дуудаад санг уншуулахгүй; буруу хаяг хязгаараас хасагдахгүй', async () => {
  const e = await openEnv();
  const token = await e.register(ID, { key: undefined });
  const fix = async (email) => (await e.post({ action: 'fix-email', id: ID, token, email })).status;
  for (let i = 0; i < POLLS_MAX + 5; i += 1) assert.equal(await fix('буруу'), 400);
  const codes = [];
  for (let i = 0; i < POLLS_MAX; i += 1) codes.push(await fix(GUEST.email));
  const n = outside(e);
  for (let i = 0; i < 20; i += 1) codes.push(await fix(GUEST.email));
  assert.deepEqual([codes.filter((c) => c === 429).length, outside(e)], [20, n]);
  assert.equal((await e.post({ action: 'status', id: ID, token })).status, 429, 'нэг тоолуур');
  e.clock.t += MIN;
  assert.equal(await fix('dorj@example.com'), 200);
});

test('өдрийн хязгаар: нэг захиалга, нэг хаяг өдөржин асуугаад сангийн үнэгүй уншилтыг дуусгахгүй; татгалзсан нь бусдын замыг хаахгүй; маргааш нь сэргэнэ', async () => {
  const e = await openEnv();
  const token = await e.register(ID, { key: undefined });
  const ask = async (id, ip, tok = customerToken(TOKEN_KEY, id, 1)) => { e.clock.t += STATUS_FRESH_MS; return (await e.post({ action: 'status', id, token: tok }, { ip })).status; };
  const A = '203.0.113.7';
  let ok = 0;
  while (await ask(ID, A, token) === 200) { ok += 1; assert.ok(ok <= DAY_READS.perKey); }
  assert.equal(ok, DAY_READS.perKey);
  const n = outside(e);
  for (let i = 0; i < 50; i += 1) { e.clock.t += MIN; assert.equal(await ask(ID, A), 429); }
  assert.deepEqual([outside(e), await ask(ID, '198.51.100.4')], [n, 429], 'өөр хаягнаас ч: захиалга өөрөө хязгаартай');
  assert.equal((await e.post({ action: 'fix-email', id: ID, token, email: 'dorj@example.com' }, { ip: A })).status, 429);
  // Нэг хаягнаас олон захиалга (өөрийн олон захиалгын холбоосыг ээлжлүүлсэн)
  const B = '198.51.100.9';
  let used = 0;
  for (let s = 0; s !== 429 && used < DAY_READS.perIp + 5; used += 1) s = await ask(bid(10 + (used % 6)), B);
  assert.equal(used, DAY_READS.perIp + 1);
  const m = outside(e);
  assert.deepEqual([await ask(bid(20), B), outside(e)], [429, m]);
  assert.equal(await ask(bid(20), '192.0.2.44'), 404, 'бусад хүн хэвээр');
  e.clock.t += DAY_MS;
  assert.equal(await ask(ID, A), 200);

  // Цэвэр: татгалзсан хүсэлт нийт тооноос хасагдахгүй
  let t = 0;
  const b = createBudget({ perKey: 2, perIp: 3, total: 5, now: () => t });
  assert.deepEqual([b.take('k', 'a'), b.take('k', 'a'), b.take('k', 'a'), b.take('k2', 'a')], [true, true, false, false]);
  for (let i = 0; i < 50; i += 1) assert.equal(b.take('k', `z${i}`), false);
  assert.deepEqual([b.take('x', 'b'), b.take('y', 'b'), b.take('z', 'c'), b.take('w', 'd')], [true, true, true, false], 'нийт 5');
  t = DAY_MS;
  assert.equal(b.take('w', 'd'), true);
});

test('UB Beauty манай түлхүүрээр удаан хариулахгүй бол (солигдсон, суваг хаагдсан, эмч алга) төлбөр орсныг мэдэхгүй: зарахаа зогсооно, админд шалтгаан нь; түр саатал зогсоохгүй; сэргэмэгц үргэлжилнэ', async () => {
  const alerts = async (e) => (await e.admin.handle({ action: 'alerts' }, { email: 'hello@skinaid.mn' }, e.now())).body;
  const isOpen = async (e) => { e.clock.t += HEALTH_MS; return (await get(e))[2].open; };
  for (const [code, set, back] of [
    ['key', (e) => { e.fub.state.fail = { status: 401, body: { error: { code: 'INVALID_KEY' } } }; }, (e) => { e.fub.state.fail = null; }],
    ['network', (e) => { e.fub.state.fail = new TypeError('fetch failed'); }, (e) => { e.fub.state.fail = null; }],
    ['no_doctors', (e) => { e.fub.state.doctors = []; }, (e) => { e.fub.state.doctors = [DOC1, DOC2]; }],
  ]) {
    const e = await openEnv();
    set(e);
    await e.pass(5 * MIN);
    assert.deepEqual([e.ffs.read('consult_settings/sweep').ub, await isOpen(e)], [code, true], 'нэг удаагийн саатал');
    await e.pass(FAULT_MS + 5 * MIN);
    assert.deepEqual([await isOpen(e), await alerts(e)], [false, { ok: true, count: 1, stopped: ['ub'] }], code);
    e.fub.book(OTHER);
    assert.deepEqual([(await e.post({ action: 'start', id: OTHER, rev: e.rev, agree: true, ...GUEST })).json.error, e.doc(OTHER)], ['closed', null], code);
    back(e);
    await e.pass(5 * MIN);
    assert.deepEqual([await isOpen(e), (await alerts(e)).count, e.ffs.read('consult_settings/sweep').ubBad], [true, 0, 0], code);
  }
});

test('Google-ийн зөвшөөрөл хэвээр ч token өгөхөө больсон (client secret солигдсон г.м.): түр саатал зогсоохгүй, хоёр дахь шалгалтаас сайт зарахгүй; сэргэмэгц, дахин холбомогц үргэлжилнэ', async () => {
  let down = false;
  const e = await openEnv({ settings: { alertEmail: 'resepshn@example.org' }, wrap: { google: (f) => async (url, init) => (down && String(url).startsWith('https://oauth2.')
    ? new Response(JSON.stringify({ error: 'invalid_client', error_description: 'x' }), { status: 401 }) : f(url, init)) } });
  const isOpen = async () => { e.clock.t += HEALTH_MS; return (await get(e))[2].open; };
  const alerts = async () => (await e.admin.handle({ action: 'alerts' }, { email: 'hello@skinaid.mn' }, e.now())).body;
  assert.equal(await isOpen(), true);
  // Нэг л удаагийн саатал
  down = true;
  await e.pass(65 * MIN - (e.clock.t - T0), 65 * MIN);
  assert.equal(e.ffs.read('consult_settings/sweep').google, 'http_401_invalid_client');
  down = false;
  assert.equal(await isOpen(), true);
  await e.pass(5 * MIN);
  assert.deepEqual([e.ffs.read('consult_settings/sweep').google, e.ffs.read('consult_settings/sweep').googleBad, await isOpen()], ['ok', 0, true], 'алдаатай үед цаг хүлээхгүй, дараагийн ажиллагаанд дахин шалгана');
  // Байнгын
  down = true;
  await e.pass(2 * HOUR);
  assert.equal((await e.google.status()).connected, true, 'зөвшөөрөл өөрөө хүчинтэй хэвээр');
  assert.equal(await isOpen(), false);
  assert.deepEqual(await alerts(), { ok: true, count: 1, stopped: ['google'] });
  // Шинээр нээх боломжгүй
  e.setSettings({ mode: 'test', alertEmail: 'resepshn@example.org' });
  e.clock.t += 31_000;
  const { body: s } = await e.admin.handle({ action: 'settings-get' }, { email: 'hello@skinaid.mn' }, e.now());
  const save = await e.admin.handle({ action: 'settings-save', stamp: s.stamp, settings: { ...s.settings, mode: 'on', doctors: s.doctors.map(({ id, name, email }) => ({ id, name, email })) } }, { email: 'hello@skinaid.mn' }, e.now());
  assert.deepEqual([save.body.error, save.body.missing], ['not_open', ['google']]);
  e.setSettings({ mode: 'on', alertEmail: 'resepshn@example.org' });
  e.clock.t += 31_000;
  // Дахин холбосон: хуучин шалгалтын дүнг хүлээлгүй нээгдэнэ
  down = false;
  await e.connect();
  assert.deepEqual([await isOpen(), (await alerts()).count], [true, 0]);
  await e.pass(5 * MIN);
  assert.equal(e.ffs.read('consult_settings/sweep').googleBad, 0);
});

test('«Нээлттэй»: түлхүүргүй бүртгэнэ, «туршилт» тэмдэггүй; нэг хаягаас хэт олон бүртгэх оролдлого UB Beauty-д хүрэхгүй, өөр хаягийнх хэвээр', async () => {
  const e = await openEnv();
  const start = (id, ip) => e.post({ action: 'start', id, rev: e.rev, agree: true, ...GUEST }, { ip });
  e.fub.book(ID);
  assert.equal((await start(ID, '203.0.113.7')).json.ok, true);
  assert.equal(e.doc(ID).test, false);
  // Таамагласан дугаарууд
  for (let i = 1; i < START_MAX; i += 1) assert.deepEqual([(await start(bid(500 + i), '203.0.113.7')).json.error], ['not_found']);
  const n = e.fub.calls.length;
  const stop = await start(bid(999), '203.0.113.7');
  assert.deepEqual([stop.status, stop.json, e.fub.calls.length], [429, { ok: false, error: 'busy' }, n]);
  e.fub.book(OTHER);
  assert.equal((await start(OTHER, '198.51.100.4')).json.ok, true);
  assert.equal((await start(ID, '203.0.113.7')).status, 429);
  e.clock.t += START_WINDOW_MS;
  assert.equal((await start(ID, '203.0.113.7')).json.ok, true, 'хугацаа өнгөрөхөд сэргэнэ');
  // Өдөржин үргэлжлүүлсэн ч нийт тоо нь хязгаартай
  let more = START_MAX + 1;
  for (; more <= START_DAY_MAX; more += 1) { await e.pass(START_WINDOW_MS / START_MAX + 1); if ((await start(bid(2_000 + more), '203.0.113.7')).status === 429) break; }
  assert.equal(more, START_DAY_MAX);
  await e.pass(START_WINDOW_MS);
  assert.equal((await start(ID, '203.0.113.7')).status, 429);
  assert.equal((await start(OTHER, '198.51.100.4')).json.ok, true);
  // Горимыг хаасан: түлхүүргүй хүсэлт UB Beauty-д хүрэхгүй
  e.setSettings({ mode: 'test' });
  e.clock.t += 31_000;
  const before = e.fub.calls.length;
  assert.deepEqual([(await start(bid(3), '192.0.2.9')).json.error, e.fub.calls.length], ['closed', before]);
});

test('хязгаарлагч: хаягийн тоо хэтэрвэл хуучнаас нь мартана, санах ой өсөхгүй', () => {
  let t = 0;
  const l = createLimiter({ max: 2, windowMs: 1000, now: () => t, keys: 3 });
  assert.deepEqual([l.take('a'), l.take('a'), l.take('a')], [true, true, false]);
  t = 999;
  assert.equal(l.take('a'), false);
  t = 1000;
  assert.equal(l.take('a'), true);
  for (const k of ['b', 'c', 'd']) assert.equal(l.take(k), true);
  assert.deepEqual([l.take('d'), l.take('d'), l.take('a'), l.take('a'), l.take('a')], [true, false, true, true, false], '«a» мартагдаж шинээр тоологдсон');
  const from = (h) => clientIp(new Request('https://x.example', { headers: h }));
  assert.deepEqual([from({ 'x-real-ip': ' 203.0.113.7 ' }), from({ 'x-forwarded-for': '198.51.100.4, 10.0.0.1' }), from({})], ['203.0.113.7', '198.51.100.4', '-']);
});

test('start: UB Beauty-тэй тулгаж бүртгэнэ; буруу өгөгдөл, өөр утас, өөр үйлчилгээ, цуцлагдсан, байхгүй захиалга, чагтлаагүй, хуучин мэдэгдэлд татгалзана', async () => {
  const e = await consultEnv();
  e.fub.book(ID);
  const body = { action: 'start', key: e.key, id: ID, rev: e.rev, agree: true, ...GUEST };
  const err = async (over) => { const r = await e.post({ ...body, ...over }); return [r.status, r.json.error]; };
  for (const [over, want] of [
    [{ key: 'x' }, [403, 'closed']], [{ id: 'x' }, [400, 'bad_request']], [{ id: undefined }, [400, 'bad_request']], [{ phone: '123' }, [400, 'bad_request']], [{ phone: undefined }, [400, 'bad_request']],
    [{ agree: false }, [400, 'bad_request']], [{ agree: 'true' }, [400, 'bad_request']], [{ agree: undefined }, [400, 'bad_request']], [{ rev: undefined }, [400, 'bad_request']],
    [{ lastName: '' }, [400, 'bad_name']], [{ lastName: 'Б' }, [400, 'bad_name']], [{ firstName: 'x.example.com' }, [400, 'bad_name']], [{ firstName: { a: 1 } }, [400, 'bad_name']],
    [{ email: '' }, [400, 'bad_email']], [{ email: 'bold@example' }, [400, 'bad_email']], [{ email: ['a@b.mn'] }, [400, 'bad_email']],
  ]) assert.deepEqual(await err(over), want, JSON.stringify(over));
  assert.equal(e.fub.calls.length, 0, 'буруу өгөгдөлд UB Beauty рүү хандахгүй');
  assert.deepEqual(await err({ rev: 'хуучин' }), [409, 'reload']);
  assert.deepEqual(await err({ phone: '88112233' }), [404, 'not_found'], 'өөр хүний захиалга');
  assert.deepEqual(await err({ id: OTHER }), [404, 'not_found'], 'байхгүй захиалга — утас таараагүйтэй ижил хариу');
  e.fub.book(OTHER, { service: '11111111-2222-4333-8444-555555555555' });
  assert.deepEqual(await err({ id: OTHER }), [409, 'not_consult']);
  e.fub.book(OTHER, { status: 'cancelled', pay: 'expired' });
  assert.deepEqual(await err({ id: OTHER }), [409, 'gone']);
  e.fub.state.fail = { status: 500, body: '{}' };
  assert.deepEqual(await err({}), [503, 'busy']);
  e.fub.state.fail = null;
  assert.equal(e.doc(ID), null, 'татгалзсан үед санд юу ч үлдэхгүй');
  assert.equal(e.doc(OTHER), null);
  const r = await e.post(body);
  assert.deepEqual([r.status, Object.keys(r.json).sort()], [200, ['ok', 'token']]);
  assert.equal(r.json.token, customerToken(TOKEN_KEY, ID, 1));
  assert.equal(e.doc(ID).state, 'awaiting');
  assert.deepEqual(e.logs, []);
});

test('start давтагдах: хариу нь алдагдсан бол ижил түлхүүр; төлөхөөс ӨМНӨ бол шинэ нэр, хаягийг авна; төлсний дараа бүртгэлийг дарж бичихгүй', async () => {
  const e = await consultEnv();
  const first = await e.register(ID);
  const again = await e.post({ action: 'start', key: e.key, id: ID, rev: e.rev, agree: true, ...GUEST, firstName: 'Дорж', email: 'dorj@example.com' });
  assert.equal(again.json.token, first);
  assert.deepEqual([e.doc(ID).firstName, e.doc(ID).email, e.doc(ID).fixes], ['Дорж', 'dorj@example.com', 0]);
  e.fub.pay(ID);
  e.clock.t += 5_000;
  await e.status(ID, first);
  const late = await e.post({ action: 'start', key: e.key, id: ID, rev: e.rev, agree: true, ...GUEST, email: 'uur@example.com' });
  assert.equal(late.json.token, first);
  assert.equal(e.doc(ID).email, 'dorj@example.com', 'урилга явсны дараа start-аар хаяг солигдохгүй');
  // Зэрэг хоёр бүртгэл: хоёулаа амжилттай, баримт нэг
  e.fub.book(OTHER);
  const two = await Promise.all([0, 1].map(() => e.post({ action: 'start', key: e.key, id: OTHER, rev: e.rev, agree: true, ...GUEST })));
  assert.ok(two.every((r) => r.json.ok || r.json.error === 'busy'), JSON.stringify(two.map((r) => r.json)));
  assert.ok(two.some((r) => r.json.ok));
  assert.equal(e.ffs.list('consults/').length, 2);
});

test('status, fix-email: ЗӨВХӨН тухайн захиалгын түлхүүрээр; буруу түлхүүрт сан, UB Beauty-д хүрэхгүй; түлхүүрийн хувилбар хүчингүй болсон бол «алга»', async () => {
  const e = await consultEnv();
  const token = await e.register(ID);
  const otherToken = await e.register(OTHER, { email: 'uur.hun@example.com' });
  const n = outside(e);
  for (const t of [undefined, null, '', 'x', otherToken, e.key, `1.${e.key}`, token.slice(0, -1), `2${token.slice(1)}`]) {
    for (const action of ['status', 'fix-email']) {
      const r = await e.post({ action, id: ID, token: t, email: 'huluur@example.com' });
      assert.deepEqual([r.status, r.json], [403, { ok: false, error: 'bad_token' }], `${action} ${String(t).slice(0, 12)}`);
    }
  }
  assert.equal(outside(e), n);
  for (const id of ['x', '../x', undefined, [ID]]) assert.equal((await e.post({ action: 'status', id, token })).status, 403);
  // Туршилтын холбоосын түлхүүргүй ч өөрийн захиалгаа үргэлжлүүлнэ: горим унтарсан ч төлсөн хүн урилгаа авна
  e.setSettings({ mode: 'off' });
  e.clock.t += MIN;
  e.fub.pay(ID);
  assert.equal((await e.status(ID, token)).visit.invite.state, 'sent');
  // Баримт дахь хувилбарыг өсгөвөл хуучин түлхүүр ажиллахгүй
  const got = await e.store.get(ID);
  await e.store.put(ID, { token: 2 }, got.updateTime);
  e.clock.t += STATUS_FRESH_MS;
  assert.deepEqual(await e.status(ID, token), { ok: false, error: 'not_found' });
  assert.equal((await e.post({ action: 'fix-email', id: ID, token, email: 'huluur@example.com' })).json.error, 'not_found');
  assert.equal((await e.status(ID, customerToken(TOKEN_KEY, ID, 2))).ok, true);
});

test('хариунд хувийн мэдээлэл ил гарахгүй: и-мэйл далдалсан; нэр, утас, эмчийн хаяг, алдааны код байхгүй; дотоод алдаанд 500, лог-д код л', async () => {
  const e = await consultEnv();
  const token = await e.register(ID);
  e.g.revokeAll('sales.skinaid@gmail.com');
  e.fub.pay(ID);
  e.clock.t += 2 * 60 * MIN;
  const raw = JSON.stringify(await e.status(ID, token));
  for (const s of [GUEST.email, GUEST.phone, GUEST.lastName, GUEST.firstName, 'emch.neg', 'reconnect', ID, 'purge', 'consent']) assert.ok(!raw.includes(s), s);
  assert.deepEqual(Object.keys(JSON.parse(raw).visit).sort(), ['doctor', 'email', 'endMs', 'fixesLeft', 'form', 'formUrl', 'invite', 'refund', 'startMs', 'state']);
  assert.ok(raw.includes(DOC1.name));
  const h = handlerOf(e, { store: { settings: async () => { throw new TypeError('bold@example.com 99112233'); } }, log: (m) => e.logs.push(m) });
  e.logs.length = 0;
  const r = await e.post({ action: 'config', key: e.key }, { handler: h });
  assert.deepEqual([r.status, r.json], [500, { ok: false, error: 'server_error' }]);
  assert.deepEqual(e.logs, ['[consult] сайт: хүсэлт амжилтгүй (TypeError)']);
});

test('3-аас бага цагийн дотор захиалсан, өнгөрсөн цагт бүртгүүлэх: сервер захиалгыг хаяхгүй (UB Beauty цагийг аль хэдийн өгсөн), и-мэйл засах нь хаалттай', async () => {
  const e = await consultEnv();
  const token = await e.register(ID, {}, { startMs: T0 + 90 * MIN });
  e.fub.pay(ID);
  e.clock.t += 5_000;
  assert.equal((await e.status(ID, token)).visit.invite.state, 'sent');
  e.clock.t = T0 + 2 * DAY;
  const v = (await e.status(ID, token)).visit;
  assert.deepEqual([v.state, v.fixesLeft, v.invite.state], ['booked', 0, 'sent'], 'үзлэг өнгөрсөн');
  assert.equal((await e.post({ action: 'fix-email', id: ID, token, email: 'x@example.com' })).json.error, 'closed');
});
