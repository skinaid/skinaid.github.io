// Сайтын маягт — POST /api/consult (api/_lib/consult/public-api.js): нэвтрэлтгүй тул хамгаалалтын дараалал (Origin → JSON → хэмжээ → үйлдэл →
// түлхүүр), түлхүүргүй хүн серверээр нэг ч гадны хүсэлт хийлгэж чадахгүй, бүртгэхдээ UB Beauty-тэй тулгана (утас, үйлчилгээ, төлөв),
// өөр хүний захиалгыг харах / засах боломжгүй, хариунд хувийн мэдээлэл ил гарахгүй. Сүлжээгүй. Бүх нэр, утас, хаяг ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clientIp, createLimiter } from '../../api/_lib/consult/limit.js';
import { CONSULT_MAX_BODY, CONSULT_ORIGIN, createConsultPublicHandler, OPEN_CACHE, START_MAX, START_WINDOW_MS } from '../../api/_lib/consult/public-api.js';
import { NOTICE_REFUND, NOTICE_RESCHEDULE } from '../../api/_lib/consult/texts.js';
import { customerToken } from '../../api/_lib/consult/tokens.js';
import { bid, consultEnv, DAY, DOC1, GUEST, MIN, T0, TOKEN_KEY } from './_consult-env.mjs';

const ID = bid(1);
const OTHER = bid(2);
const outside = (e) => e.ffs.calls.length + e.fub.calls.length + e.g.calls.length;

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
  assert.deepEqual(ok.json, { ok: true, minutes: 20, minNoticeH: 3, notices: { refund: NOTICE_REFUND, reschedule: NOTICE_RESCHEDULE }, rev: e.rev, forms: false, test: true });
  const n = outside(e);
  for (const key of [undefined, null, '', 'x', e.key.slice(1), `${e.key}x`, 7, [e.key], {}]) {
    const r = await e.post({ action: 'config', key });
    assert.deepEqual([r.status, r.json.error], [403, 'closed'], String(key));
  }
  assert.equal(outside(e), n, 'буруу түлхүүр: тохиргоо санах ойгоос, нэг ч гадны хүсэлтгүй');
  const off = await consultEnv({ settings: { mode: 'off' } });
  assert.deepEqual((await off.post({ action: 'config', key: off.key })).json, { ok: false, error: 'closed' });
  // «Нээлттэй»: түлхүүргүй ч ижил тохиргоо, «туршилт» биш
  const on = await consultEnv({ settings: { mode: 'on' }, photos: true });
  for (const key of [undefined, '', 'x', on.key]) {
    const r = await on.post({ action: 'config', key });
    assert.deepEqual(r.json, { ok: true, minutes: 20, minNoticeH: 3, notices: { refund: NOTICE_REFUND, reschedule: NOTICE_RESCHEDULE }, rev: on.rev, forms: true, test: false }, String(key));
  }
  // Сервер бэлэн биш (UB Beauty-ийн түлхүүр, эрх байхгүй): «хаалттай» биш «түр боломжгүй» — маягт хуучин журам руу шилжүүлэхгүй, утас харуулна
  const h = createConsultPublicHandler({ store: e.store, runner: e.runner, tokenKey: TOKEN_KEY, ready: () => false, now: e.now, log: () => {} });
  for (const action of ['config', 'start']) assert.deepEqual([(await e.post({ action, key: e.key }, { handler: h })).status, (await e.post({ action, key: e.key }, { handler: h })).json.error], [503, 'busy'], action);
  const bare = createConsultPublicHandler({ store: e.store, runner: e.runner, tokenKey: '', ready: () => false, now: e.now, log: () => {} });
  for (const [action, want] of [['config', 503], ['start', 503], ['status', 403], ['fix-email', 403]]) assert.equal((await e.post({ action, key: e.key, id: ID, token: '1.x' }, { handler: bare })).status, want, action);
});

test('GET: бүх зочинд нээлттэй юу — CDN 1 минут хадгална; нээлттэй биш үед тохиргоо гарахгүй; алдаа, бэлэн бус үеийнхийг хадгалуулахгүй', async () => {
  const get = async (e, handler = e.site) => {
    const res = await handler(new Request('https://www.skinaid.mn/api/consult'));
    return [res.status, res.headers.get('cache-control'), await res.json()];
  };
  const e = await consultEnv();
  assert.deepEqual(await get(e), [200, OPEN_CACHE, { ok: true, open: false }]);
  assert.match(OPEN_CACHE, /(^|, )max-age=0, s-maxage=60(,|$)/, 'хөтөч өөрөө хадгалахгүй');
  e.setSettings({ mode: 'off' });
  e.clock.t += 16_000;
  assert.deepEqual((await get(e))[2], { ok: true, open: false });
  e.setSettings({ mode: 'on' });
  e.clock.t += 16_000;
  assert.deepEqual((await get(e))[2], { ok: true, open: true, minutes: 20, minNoticeH: 3, notices: { refund: NOTICE_REFUND, reschedule: NOTICE_RESCHEDULE }, rev: e.rev, forms: false, test: false });
  assert.equal(e.fub.calls.length + e.g.calls.length, 0);
  const off = createConsultPublicHandler({ store: e.store, runner: e.runner, tokenKey: TOKEN_KEY, ready: () => false, now: e.now, log: () => {} });
  assert.deepEqual(await get(e, off), [503, 'no-store', { ok: false, error: 'busy' }]);
  const logs = [];
  const broken = createConsultPublicHandler({ store: { settings: async () => { throw new TypeError('hello@skinaid.mn'); } }, runner: e.runner, tokenKey: TOKEN_KEY, ready: () => true, now: e.now, log: (m) => logs.push(m) });
  assert.deepEqual([await get(e, broken), logs], [[500, 'no-store', { ok: false, error: 'server_error' }], ['[consult] сайт: хүсэлт амжилтгүй (TypeError)']]);
});

test('«Нээлттэй»: түлхүүргүй бүртгэнэ, «туршилт» тэмдэггүй; нэг хаягаас хэт олон бүртгэх оролдлого UB Beauty-д хүрэхгүй, өөр хаягийнх хэвээр', async () => {
  const e = await consultEnv({ settings: { mode: 'on' } });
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
  // Горимыг хаасан: түлхүүргүй хүсэлт UB Beauty-д хүрэхгүй
  e.setSettings({ mode: 'test' });
  e.clock.t += 16_000;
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
  const h = createConsultPublicHandler({ store: { settings: async () => { throw new TypeError('bold@example.com 99112233'); } }, runner: e.runner, tokenKey: TOKEN_KEY, ready: () => true, now: e.now, log: (m) => e.logs.push(m) });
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
