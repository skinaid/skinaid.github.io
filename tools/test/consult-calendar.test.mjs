// «Онлайн үзлэг» — Google Calendar-ийн тэмдэглэл (api/_lib/consult/calendar.js) ба Google-ийн REST давхарга (google-http.js):
// тэмдэглэлийн бие (зочид бие биеэ харахгүй, урьж / засаж чадахгүй, Meet хүсэлттэй), Google өөрөө хэнд ч захидал илгээхгүй, давхар
// тэмдэглэлгүй (ижил id → 409 → байгааг унших), Meet холбоос хойшлох / үүсэхгүй байх, цуцлах, хуучирсан token-д нэг удаа дахин оролдох,
// алдаанд Google-ийн МЕССЕЖ орохгүй.
// Google = санах ойн хуурамч (_fake-google.mjs). Сүлжээгүй. Бүх хаяг ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildConsultChange, buildConsultEvent, CALENDAR_EVENTS_URL, createCalendar, EVENT_ID, INSERT_BUDGET_MS, isEventId, MEET_POLL_MS, MEET_POLL_TIMEOUT_MS, MEET_POLLS, meetOf, sigOf,
} from '../../api/_lib/consult/calendar.js';
import { bearerJson, GOOGLE_TIMEOUT_MS, GoogleError, googleFetch, reasonOf, withToken } from '../../api/_lib/consult/google-http.js';
import { createFakeGoogle } from './_fake-google.mjs';

const START = Date.parse('2027-01-12T06:00:00Z');
const END = START + 20 * 60_000;
const SENDER = 'sales.skinaid@gmail.com';
const BOTH = ['https://www.googleapis.com/auth/calendar.events', 'https://www.googleapis.com/auth/gmail.send'];
const ev = (over = {}) => buildConsultEvent({ id: 't0123456789abcdef', requestId: 't0123456789abcdef', title: 'ТУРШИЛТ — SkinAid — Онлайн үзлэг', description: 'тайлбар', startMs: START, endMs: END, guests: ['zochin@example.com', 'emch@example.org'], kind: 'test', ...over });
const kindOf = async (p) => { try { await p; } catch (e) { return e instanceof GoogleError ? `${e.kind}${e.status ? `:${e.status}` : ''}${e.reason ? `:${e.reason}` : ''}` : `other:${e.name}`; } return 'ok'; };

/** Хуурамч Google + хүчинтэй token олгогч (google-oauth.js-ийн оронд) */
function env({ scopes = BOTH } = {}) {
  const g = createFakeGoogle({ now: () => START - 86_400_000 });
  let n = 0;
  const issued = [];
  const getAccessToken = async (opts = {}) => {
    const token = `ya29.test-${++n}`;
    g.access.set(token, { email: SENDER, scopes, exp: START });
    issued.push({ token, fresh: Boolean(opts.fresh) });
    return token;
  };
  const sleeps = [];
  const calendar = createCalendar({ getAccessToken, fetchImpl: g.fetchImpl, sleep: async (ms) => { sleeps.push(ms); } });
  return { g, calendar, issued, sleeps };
}

test('buildConsultEvent: цаг (UTC + УБ бүс), зочид, зочдын эрх хаалттай, хувийн, Meet хүсэлт; буруу оролтыг хүлээж авахгүй', () => {
  const e = ev();
  assert.deepEqual(e, {
    id: 't0123456789abcdef',
    summary: 'ТУРШИЛТ — SkinAid — Онлайн үзлэг',
    description: 'тайлбар',
    start: { dateTime: '2027-01-12T06:00:00.000Z', timeZone: 'Asia/Ulaanbaatar' },
    end: { dateTime: '2027-01-12T06:20:00.000Z', timeZone: 'Asia/Ulaanbaatar' },
    attendees: [{ email: 'zochin@example.com', optional: false }, { email: 'emch@example.org', optional: false }],
    guestsCanInviteOthers: false,
    guestsCanSeeOtherGuests: false,
    guestsCanModify: false,
    visibility: 'private',
    extendedProperties: { private: { skinaidConsult: 'test' } },
    conferenceData: { createRequest: { requestId: 't0123456789abcdef', conferenceSolutionKey: { type: 'hangoutsMeet' } } },
  });
  assert.equal(ev({ kind: undefined }).extendedProperties.private.skinaidConsult, 'visit');
  // Гарын үсэг (ямар баримтаар үүссэн) далд талбарт; буруу хэлбэртэй бол илгээхгүй
  assert.deepEqual(ev({ kind: 'visit', sig: 'ab12cd34ef' }).extendedProperties.private, { skinaidConsult: 'visit', skinaidSig: 'ab12cd34ef' });
  for (const sig of ['', 'XYZ', 'abc', 'a'.repeat(65), 12345678, null]) assert.throws(() => ev({ sig }), TypeError, String(sig));
  assert.equal(sigOf(ev({ sig: 'ab12cd34ef' })), 'ab12cd34ef');
  for (const x of [undefined, null, {}, { extendedProperties: {} }, { extendedProperties: { private: { skinaidSig: 'БУРУУ' } } }, { extendedProperties: { private: { skinaidSig: 7 } } }]) assert.equal(sigOf(x), '');
  for (const bad of [{ id: 'Буруу' }, { id: 'abc' }, { id: 'has/slash1' }, { id: 'UPPERCASE1' }, { id: 'wxyz12345' }, { endMs: START }, { startMs: NaN }, { guests: [] }, { guests: 'a@b.mn' }, { guests: ['1@x.mn', '2@x.mn', '3@x.mn', '4@x.mn', '5@x.mn'] }]) {
    assert.throws(() => ev(bad), TypeError, JSON.stringify(bad));
  }
  assert.ok(EVENT_ID.test('t' + 'a0'.repeat(15)) && !EVENT_ID.test('abcd') && !EVENT_ID.test('a'.repeat(65)));
  // Мөр биш утга: regex «undefined» гэдэг МӨРИЙГ тааруулчихдаг — isEventId төрлийг шалгана
  assert.equal(EVENT_ID.test(undefined), true);
  for (const v of [undefined, null, 12345, ['abcde'], {}]) assert.equal(isEventId(v), false, String(v));
  assert.equal(isEventId('abcde'), true);
  assert.throws(() => ev({ id: undefined }), TypeError);
  assert.throws(() => ev({ requestId: undefined }), TypeError);
  assert.throws(() => ev({ requestId: 'has space' }), TypeError);
});

test('хуурамч Google тэмдэглэлийн хэлбэрийг ХАТУУ шалгана — манай buildConsultEvent-ийн гаргасан бие л давна (id, цаг, зочин, Meet хүсэлт, JSON толгой, query)', async () => {
  const e = env();
  e.g.access.set('ya29.raw', { email: SENDER, scopes: BOTH, exp: START });
  const post = (body, { headers = { 'Content-Type': 'application/json; charset=utf-8' }, query = 'conferenceDataVersion=1&sendUpdates=none' } = {}) => e.g.fetchImpl(`${CALENDAR_EVENTS_URL}?${query}`, { method: 'POST', headers: { Authorization: 'Bearer ya29.raw', ...headers }, body: JSON.stringify(body) });
  const good = ev();
  for (const [name, bad] of Object.entries({
    'том үсэгтэй id': { ...good, id: 'T0123456789ABCDEF' }, 'w үсэгтэй id': { ...good, id: 'w0123456789' }, 'богино id': { ...good, id: 't012' }, 'id-гүй': { ...good, id: undefined },
    'эхлэх цаггүй': { ...good, start: undefined }, 'дуусах = эхлэх': { ...good, end: good.start }, 'огноо буруу': { ...good, start: { dateTime: 'маргааш' } },
    'хоёр хаяг нэг зочинд': { ...good, attendees: [{ email: 'a@b.mn, c@d.mn' }] }, 'зочид массив биш': { ...good, attendees: 'a@b.mn' },
    'Meet-ийн төрөлгүй': { ...good, conferenceData: { createRequest: { requestId: good.id } } }, 'requestId-гүй': { ...good, conferenceData: { createRequest: { conferenceSolutionKey: { type: 'hangoutsMeet' } } } },
    'өөр төрлийн уулзалт': { ...good, conferenceData: { createRequest: { requestId: good.id, conferenceSolutionKey: { type: 'eventHangout' } } } },
  })) assert.equal((await post(bad)).status, 400, name);
  assert.equal((await post(good, { headers: {} })).status, 400, 'JSON толгойгүй');
  // Google зочдод өөрийн захидлаа илгээх хүсэлт: параметр дутуу бол ч жинхэнэ Google илгээдэг
  for (const q of ['', '&sendUpdates=all', '&sendUpdates=externalOnly', '&sendUpdates=yes']) assert.equal((await post(good, { query: `conferenceDataVersion=1${q}` })).status, 400, `sendUpdates: ${q}`);
  assert.equal((await post(good, { query: 'conferenceDataVersion=2&sendUpdates=none' })).status, 400, 'буруу conferenceDataVersion');
  assert.equal(e.g.events.size, 0);
  assert.equal(e.g.changes.length, 0);
  assert.equal((await post(good)).status, 200);
  assert.equal(e.g.events.size, 1);
});

test('meetOf: холбоос (hangoutLink / entryPoints) → ready; pending / failure / алга; meet.google.com биш холбоосыг хүлээж авахгүй', () => {
  assert.deepEqual(meetOf({ hangoutLink: 'https://meet.google.com/abc-defg-hij' }), { link: 'https://meet.google.com/abc-defg-hij', state: 'ready' });
  assert.deepEqual(meetOf({ conferenceData: { entryPoints: [{ entryPointType: 'phone', uri: 'tel:+1' }, { entryPointType: 'video', uri: 'https://meet.google.com/xyz-abcd-efg' }] } }), { link: 'https://meet.google.com/xyz-abcd-efg', state: 'ready' });
  assert.deepEqual(meetOf({ conferenceData: { createRequest: { status: { statusCode: 'pending' } } } }), { link: '', state: 'pending' });
  assert.deepEqual(meetOf({ conferenceData: { createRequest: { status: { statusCode: 'failure' } } } }), { link: '', state: 'failed' });
  for (const none of [{}, null, undefined, 'x', { conferenceData: {} }, { conferenceData: 'x' }, { conferenceData: { createRequest: {} } }]) assert.deepEqual(meetOf(none), { link: '', state: 'none' });
  for (const evil of ['http://meet.google.com/abc-defg-hij', 'https://meet.google.com.evil.example/abc-defg-hij', 'https://evil.example/meet.google.com/abc', 'https://meet.google.com/abc-defg-hij?x=<script>', 'javascript:alert(1)', 'https://meet.google.com/']) {
    assert.equal(meetOf({ hangoutLink: evil }).link, '', evil);
    assert.equal(meetOf({ hangoutLink: evil }).state, 'none');
  }
});

test('Google өөрөө ХЭНД Ч захидал илгээхгүй: үүсгэх, өөрчлөх, холбоосыг дахин хүсэх, устгах хүсэлт бүр `sendUpdates=none`', async () => {
  const e = env();
  const id = 't0123456789abcdef';
  e.g.opts.meet = 'none';
  await e.calendar.insert(ev());
  await e.calendar.patch(id, buildConsultChange({ title: 'т', description: 'т', startMs: START + 60_000, endMs: END + 60_000, guests: ['oor@example.com'], sig: 'ab12cd34ef' }, []));
  e.g.opts.meet = 'ready';
  assert.equal((await e.calendar.askMeet(id, 't0123456789abcdee')).meet.state, 'ready');
  await e.calendar.cancel(id);
  const writes = e.g.calls.filter((c) => c.method !== 'GET');
  assert.deepEqual(writes.map((c) => c.method), ['POST', 'PATCH', 'PATCH', 'DELETE']);
  // Параметр дутуу бол Google өөрийнхөөрөө илгээдэг: хүсэлт бүрд ганц, яг `none`
  assert.deepEqual(writes.map((c) => new URL(c.url).searchParams.getAll('sendUpdates')), writes.map(() => ['none']));
});

test('insert: нэг POST (Meet үүсгэх, зочдын жагсаалттай), token зөвхөн Authorization толгойд; Meet холбоостой буцна', async () => {
  const e = env();
  const r = await e.calendar.insert(ev());
  assert.deepEqual(r, { created: true, cancelled: false, id: 't0123456789abcdef', meet: { link: 'https://meet.google.com/abc-0123-xyz', state: 'ready' }, htmlLink: 'https://www.google.com/calendar/event?eid=t0123456789abcdef', sig: '' });
  assert.equal(e.g.calls.length, 1);
  const c = e.g.calls[0];
  assert.equal(c.method, 'POST');
  assert.equal(c.url, `${CALENDAR_EVENTS_URL}?conferenceDataVersion=1&sendUpdates=none`);
  assert.equal(CALENDAR_EVENTS_URL, 'https://www.googleapis.com/calendar/v3/calendars/primary/events', 'илгээх хаягийн ҮНДСЭН календарь');
  assert.equal(c.headers.Authorization, 'Bearer ya29.test-1');
  assert.ok(!c.url.includes('ya29'), 'token хаягт орохгүй');
  assert.deepEqual(JSON.parse(c.body), ev());
  assert.deepEqual(e.g.changes, [{ id: 't0123456789abcdef', kind: 'invite', from: SENDER, to: ['zochin@example.com', 'emch@example.org'] }]);
  assert.deepEqual(e.sleeps, []);
});

test('insert: ижил id-аар дахин илгээхэд давхар тэмдэглэл үүсэхгүй (409 → байгаа тэмдэглэлийг уншина); цуцлагдсан бол cancelled', async () => {
  const e = env();
  await e.calendar.insert(ev());
  const again = await e.calendar.insert(ev());
  assert.equal(again.created, false);
  assert.equal(again.cancelled, false);
  assert.equal(again.meet.link, 'https://meet.google.com/abc-0123-xyz');
  assert.equal(e.g.changes.length, 1, 'нэг л удаа үүссэн');
  assert.deepEqual(e.g.calls.map((c) => c.method), ['POST', 'POST', 'GET']);
  assert.equal(e.g.calls[2].url, `${CALENDAR_EVENTS_URL}/t0123456789abcdef`);
  await e.calendar.cancel('t0123456789abcdef');
  const third = await e.calendar.insert(ev());
  assert.deepEqual([third.created, third.cancelled], [false, true]);
});

test('insert: Meet холбоос хойшилбол хэдэн удаа дахин уншина; үүсээгүй хэвээр бол pending; бүтэлгүйтвэл failed; Meet-гүй хариу → none', async () => {
  const a = env();
  a.g.opts.meet = 'pending';
  a.g.opts.pendingReads = 2;
  const r = await a.calendar.insert(ev());
  assert.deepEqual(r.meet, { link: 'https://meet.google.com/abc-0123-xyz', state: 'ready' });
  assert.deepEqual(a.sleeps, [1000, 1000]);
  assert.deepEqual(a.g.calls.map((c) => c.method), ['POST', 'GET', 'GET']);

  const b = env();
  b.g.opts.meet = 'pending';
  b.g.opts.pendingReads = 99;
  const rb = await b.calendar.insert(ev());
  assert.deepEqual(rb.meet, { link: '', state: 'pending' });
  assert.equal(b.sleeps.length, MEET_POLLS);
  assert.equal(b.g.changes.length, 1, 'нэг л удаа үүссэн');

  const c = env();
  c.g.opts.meet = 'failure';
  assert.deepEqual((await c.calendar.insert(ev())).meet, { link: '', state: 'failed' });
  assert.deepEqual(c.sleeps, []);

  const d = env();
  d.g.opts.meet = 'none';
  assert.deepEqual((await d.calendar.insert(ev())).meet, { link: '', state: 'none' });
});

test('insert: тэмдэглэл үүссэний ДАРАА Meet-ийг дахин уншиж чадаагүй бол алдаа шидэхгүй (тэмдэглэл аль хэдийн үүссэн) — pending буцна', async () => {
  for (const fail of [{ throw: new TypeError('fetch failed') }, { status: 503, body: { error: { code: 503, errors: [{ reason: 'backendError' }] } } }, { status: 200, body: { id: 'someoneelse01234' } }, { status: 200, body: null }]) {
    const a = env();
    a.g.opts.meet = 'pending';
    a.g.opts.pendingReads = 99;
    a.g.failNext.push({ match: (u, init) => (init.method ?? 'GET') === 'GET', ...fail });
    const r = await a.calendar.insert(ev());
    assert.deepEqual([r.created, r.cancelled, r.id, r.meet], [true, false, 't0123456789abcdef', { link: '', state: 'pending' }], JSON.stringify(fail).slice(0, 60));
    assert.equal(a.g.changes.length, 1);
    assert.deepEqual(a.g.calls.map((c) => c.method), ['POST', 'GET'], 'уншилт бүтэлгүйтсэний дараа цааш оролдохгүй');
    // Дараа нь read()-ээр уншихад холбоос үүссэн байж болно
    a.g.opts.pendingReads = 1;
    assert.equal((await a.calendar.read('t0123456789abcdef')).meet.state, 'ready');
  }
  // Харин ҮҮСГЭХ хүсэлт өөрөө хариугүй бол алдаа (үүссэн эсэх тодорхойгүй — дуудагч шийднэ)
  const b = env();
  b.g.failNext.push({ match: (u, init) => init.method === 'POST', throw: new TypeError('fetch failed') });
  assert.equal(await kindOf(b.calendar.insert(ev())), 'network');
});

test('insert: 409-ийн дараа байгаа тэмдэглэлийг уншиж чадаагүй бол «юу ч үүсээгүй» гэж ойлгогдох алдаагаар мэдээлэхгүй — тодорхойгүй', async () => {
  // 409 = тэмдэглэл БИЙ (өмнөх оролдлогоор үүссэн байж болно) → 4xx-ийг дуудагч «юу ч үүсээгүй» гэж ойлгох ёсгүй
  for (const [fail, want] of [
    [{ status: 404, body: { error: { code: 404, errors: [{ reason: 'notFound' }] } } }, 'bad_response:conflict_unread'],
    [{ status: 403, body: { error: { code: 403, errors: [{ reason: 'forbidden' }] } } }, 'bad_response:conflict_unread'],
    [{ throw: new TypeError('fetch failed') }, 'network'],
    [{ status: 503, body: {} }, 'http:503'],
    [{ status: 200, body: { id: 'someoneelse01234' } }, 'bad_response'],   // өөр тэмдэглэлийн хариу = мөн тодорхойгүй
  ]) {
    const e = env();
    await e.calendar.insert(ev());
    e.g.failNext.push({ match: (u, init) => (init.method ?? 'GET') === 'GET', ...fail });
    assert.equal(await kindOf(e.calendar.insert(ev())), want, JSON.stringify(fail).slice(0, 50));
    assert.equal(e.g.changes.length, 1);
  }
  // Унших хүсэлт 401 авч, token-ийг шинээр авах нь бүтэлгүйтсэн (холболт тасарсан / холбогдоогүй / хадгалалтын алдаа): эдгээрийг
  // дуудагч «Google руу хүсэлт гараагүй — юу ч үүсээгүй» гэж ангилдаг (admin-api.js refusedByGoogle) — 409-ийн дараа БОЛОХГҮЙ
  for (const onFresh of [new GoogleError('reconnect', { reason: 'invalid_grant' }), new GoogleError('not_connected'), new GoogleError('not_configured'), Object.assign(new Error('x'), { name: 'FirestoreError' })]) {
    const g = createFakeGoogle({ now: () => START - 86_400_000 });
    let n = 0;
    const calendar = createCalendar({
      fetchImpl: g.fetchImpl, sleep: async () => {},
      getAccessToken: async (opts = {}) => { if (opts.fresh) throw onFresh; const token = `ya29.c-${++n}`; g.access.set(token, { email: SENDER, scopes: BOTH, exp: START }); return token; },
    });
    await calendar.insert(ev());
    g.failNext.push({ match: (u, init) => (init.method ?? 'GET') === 'GET', status: 401, body: { error: { code: 401, errors: [{ reason: 'authError' }] } } });
    assert.equal(await kindOf(calendar.insert(ev())), 'bad_response:conflict_unread', onFresh.kind ?? onFresh.name);
    assert.equal(g.events.get('t0123456789abcdef').status, 'confirmed', 'тэмдэглэл Google-д амьд');
    // Харин ЭХНИЙ (үүсгэх) хүсэлтийн өмнө гарсан ижил алдаа хэвээрээ дамжина — тэр үед юу ч үүсээгүй нь үнэн
    const first = createCalendar({ fetchImpl: g.fetchImpl, getAccessToken: async () => { throw onFresh; } });
    await assert.rejects(first.insert(ev({ id: 't0123456789abcdee', requestId: 't0123456789abcdee' })), (e) => e === onFresh);
  }
});

test('insert: нийт хугацааны хязгаар — POST удсан бол Meet-ийг хүлээж дахин уншихгүй (pending буцна); дахин унших хүсэлт богино хугацаатай', async () => {
  assert.ok(MEET_POLL_TIMEOUT_MS < GOOGLE_TIMEOUT_MS);
  // Үүсгэх хүсэлт + Meet хүлээлт нийлээд 20 секундээс бага. (Бүтэн хүсэлтийн баталгаа БИШ: өмнөх token авалт 12 с хүртэл, 401-ийн
  // давталт зэрэг нэмэгдэж болно — тэр үед дуудагчийн урьдчилж бүртгэсэн мөр «тодорхойгүй» хэвээр үлдэнэ.)
  assert.ok(GOOGLE_TIMEOUT_MS + MEET_POLL_MS + MEET_POLL_TIMEOUT_MS < 20_000 && INSERT_BUDGET_MS + MEET_POLL_TIMEOUT_MS < 20_000);
  /** POST-д `postMs` зарцуулдаг (хуурамч цагаар) Google */
  const slow = (postMs) => {
    const clock = { t: 1_000_000 };
    const g = createFakeGoogle({ now: () => START - 86_400_000 });
    g.access.set('ya29.slow', { email: SENDER, scopes: BOTH, exp: START });
    g.opts.meet = 'pending';
    g.opts.pendingReads = 99;
    const sleeps = [];
    const fetchImpl = async (url, init) => { const r = await g.fetchImpl(url, init); if (init.method === 'POST') clock.t += postMs; return r; };
    const calendar = createCalendar({ getAccessToken: async () => 'ya29.slow', fetchImpl, sleep: async (ms) => { sleeps.push(ms); clock.t += ms; }, now: () => clock.t });
    return { g, calendar, sleeps, clock };
  };
  // POST 14.5 с → нэг ч уншилтгүй
  const a = slow(14_500);
  const ra = await a.calendar.insert(ev());
  assert.deepEqual([ra.created, ra.meet.state], [true, 'pending']);
  assert.deepEqual([a.g.calls.map((c) => c.method), a.sleeps], [['POST'], []]);
  assert.equal(a.g.changes.length, 1);
  // POST 12 с → 15 секундэд багтах 2 уншилт л (13 с, 14 с)
  const b = slow(12_000);
  await b.calendar.insert(ev());
  assert.deepEqual(b.g.calls.map((c) => c.method), ['POST', 'GET', 'GET']);
  // POST хурдан → ердийн MEET_POLLS уншилт
  const c = slow(300);
  await c.calendar.insert(ev());
  assert.equal(c.g.calls.length, 1 + MEET_POLLS);
  // Дуудагч хүсэлтийнхээ эхлэлийг өгвөл (startedAt) төсвийг ТЭРНЭЭС тоолно: өмнө нь (token авах, бүртгэх) 14 с зарцуулсан бол
  // POST хурдан байсан ч хүлээхгүй; 12 с зарцуулсан бол 2 уншилт; буруу утга = өөрийн эхлэлээс
  const d = slow(300);
  const rd = await d.calendar.insert(ev(), { startedAt: d.clock.t - 14_000 });
  assert.deepEqual([rd.meet.state, d.g.calls.map((x) => x.method)], ['pending', ['POST']]);
  const f = slow(300);
  await f.calendar.insert(ev(), { startedAt: f.clock.t - 12_000 });
  assert.deepEqual(f.g.calls.map((x) => x.method), ['POST', 'GET', 'GET']);
  for (const bad of [NaN, undefined, '5', null]) {
    const x = slow(300);
    await x.calendar.insert(ev(), { startedAt: bad });
    assert.equal(x.g.calls.length, 1 + MEET_POLLS, String(bad));
  }
  // Дахин унших хүсэлт гацвал ӨӨРИЙН богино хугацаагаар тасарна (үндсэн 12 с биш) → pending
  const g = createFakeGoogle({ now: () => START - 86_400_000 });
  g.access.set('ya29.hang', { email: SENDER, scopes: BOTH, exp: START });
  g.opts.meet = 'pending';
  const hang = (url, init) => (init.method === 'POST' ? g.fetchImpl(url, init) : new Promise((_, reject) => { init.signal.addEventListener('abort', () => reject(init.signal.reason)); }));
  const t = Date.now();
  const r = await createCalendar({ getAccessToken: async () => 'ya29.hang', fetchImpl: hang, sleep: async () => {}, pollTimeoutMs: 20 }).insert(ev());
  assert.equal(r.meet.state, 'pending');
  assert.ok(Date.now() - t < 3000);
});

test('insert: Google татгалзвал GoogleError (код л — мессеж, хаяг орохгүй); буруу хариу → bad_response', async () => {
  const a = env();
  a.g.opts.meet = 'refused';   // энэ хаягаар Meet үүсгэхийг зөвшөөрөөгүй
  const err = await a.calendar.insert(ev()).catch((x) => x);
  assert.ok(err instanceof GoogleError);
  assert.deepEqual([err.kind, err.status, err.reason], ['http', 400, 'invalid']);
  assert.equal(err.message, 'GOOGLE_http_400_invalid');
  assert.ok(!/example|fake|@/.test(err.message + JSON.stringify(err)), 'Google-ийн мессеж (дотор нь хаяг байж болно) алдаанд орохгүй');
  assert.equal(await kindOf(env({ scopes: ['https://www.googleapis.com/auth/gmail.send'] }).calendar.insert(ev())), 'http:403:insufficientPermissions');
  const b = env();
  b.g.failNext.push({ match: (u) => u.startsWith(CALENDAR_EVENTS_URL), status: 200, body: { id: 'someone-elses-event' } });
  assert.equal(await kindOf(b.calendar.insert(ev())), 'bad_response');
  const c = env();
  c.g.failNext.push({ match: (u) => u.startsWith(CALENDAR_EVENTS_URL), status: 200, body: 'not json' });
  assert.equal(await kindOf(c.calendar.insert(ev())), 'bad_response');
  const d = env();
  d.g.failNext.push({ match: () => true, throw: new TypeError('fetch failed') });
  assert.equal(await kindOf(d.calendar.insert(ev())), 'network');
  const t = env();
  t.g.failNext.push({ match: () => true, status: 429, body: { error: { code: 429, message: 'Rate Limit Exceeded for zochin@example.com', errors: [{ reason: 'rateLimitExceeded' }] } } });
  assert.equal(await kindOf(t.calendar.insert(ev())), 'http:429:rateLimitExceeded');
});

test('хуучирсан token (401): ШИНЭ token аваад НЭГ удаа давтана — давхар тэмдэглэлгүй; хоёр дахь нь ч 401 бол алдаа', async () => {
  const e = env();
  e.g.failNext.push({ match: (u) => u.startsWith(CALENDAR_EVENTS_URL), status: 401, body: { error: { code: 401, status: 'UNAUTHENTICATED', errors: [{ reason: 'authError' }] } } });
  const r = await e.calendar.insert(ev());
  assert.equal(r.created, true);
  assert.deepEqual(e.issued.map((x) => x.fresh), [false, true]);
  assert.deepEqual(e.g.calls.map((c) => c.headers.Authorization), ['Bearer ya29.test-1', 'Bearer ya29.test-2']);
  assert.equal(e.g.changes.length, 1);
  const twice = env();
  for (let i = 0; i < 2; i += 1) twice.g.failNext.push({ match: (u) => u.startsWith(CALENDAR_EVENTS_URL), status: 401, body: { error: { errors: [{ reason: 'authError' }] } } });
  assert.equal(await kindOf(twice.calendar.insert(ev())), 'http:401:authError');
  assert.equal(twice.g.calls.length, 2, 'хоёроос олон оролдохгүй');
  assert.equal(twice.g.changes.length, 0);
  // 401 биш алдаанд давтахгүй
  const other = env();
  other.g.failNext.push({ match: () => true, status: 500, body: {} });
  assert.equal(await kindOf(other.calendar.insert(ev())), 'http:500');
  assert.equal(other.g.calls.length, 1);
});

test('read: одоогийн Meet-ийн байдал; байхгүй → found:false; цуцлагдсан → cancelled', async () => {
  const e = env();
  e.g.opts.meet = 'pending';
  e.g.opts.pendingReads = 99;
  await e.calendar.insert(ev());
  const attendees = [{ email: 'zochin@example.com', responseStatus: 'needsAction' }, { email: 'emch@example.org', responseStatus: 'needsAction' }];
  assert.deepEqual(await e.calendar.read('t0123456789abcdef'), { found: true, cancelled: false, meet: { link: '', state: 'pending' }, sig: '', attendees });
  e.g.opts.pendingReads = 1;
  assert.deepEqual(await e.calendar.read('t0123456789abcdef'), { found: true, cancelled: false, meet: { link: 'https://meet.google.com/abc-0123-xyz', state: 'ready' }, sig: '', attendees });
  assert.deepEqual(await e.calendar.read('tffffffffffffffff'), { found: false, cancelled: false, meet: { link: '', state: 'none' }, sig: '', attendees: [] });
  await e.calendar.cancel('t0123456789abcdef');
  assert.equal((await e.calendar.read('t0123456789abcdef')).cancelled, true);
  const down = env();
  down.g.failNext.push({ match: () => true, status: 503, body: {} });
  assert.equal(await kindOf(down.calendar.read('t0123456789abcdef')), 'http:503');
  // 2xx боловч бие нь уншигдаагүй / өөр тэмдэглэл: «Meet үүсээгүй» гэж ДҮГНЭХГҮЙ — bad_response (дуудагч дахин оролдоно)
  for (const body of [undefined, {}, { id: 'someoneelse01234' }, 'x', []]) {
    const odd = env();
    await odd.calendar.insert(ev());
    odd.g.failNext.push({ match: (u, init) => (init.method ?? 'GET') === 'GET', status: 200, body });
    assert.equal(await kindOf(odd.calendar.read('t0123456789abcdef')), 'bad_response', JSON.stringify(body));
  }
});

test('cancel: тэмдэглэлийг устгана; аль хэдийн устсан (410) → gone; Google-д ийм тэмдэглэл алга (404) → missing (цуцалсан гэж үзэхгүй); id-ийн хэлбэр буруу бол Google рүү юу ч явахгүй', async () => {
  const e = env();
  await e.calendar.insert(ev());
  assert.deepEqual(await e.calendar.cancel('t0123456789abcdef'), { gone: false, missing: false });
  const del = e.g.calls.at(-1);
  assert.equal(del.method, 'DELETE');
  assert.equal(del.url, `${CALENDAR_EVENTS_URL}/t0123456789abcdef?sendUpdates=none`);
  assert.deepEqual(e.g.changes.at(-1), { id: 't0123456789abcdef', kind: 'cancel', from: SENDER, to: ['zochin@example.com', 'emch@example.org'] });
  assert.deepEqual(await e.calendar.cancel('t0123456789abcdef'), { gone: true, missing: false }, '410');
  // 404 = хэзээ ч үүсээгүй ЭСВЭЛ хараахан харагдаагүй (хугацаа хэтэрсэн илгээлт хожуу биелж болно) — «устсан» биш
  assert.deepEqual(await e.calendar.cancel('tffffffffffffffff'), { gone: false, missing: true }, '404');
  assert.equal(e.g.changes.length, 2);
  const n = e.g.calls.length;
  // Замд тарилт хийх оролдлого (өөр календарь, өөр endpoint) — хэлбэрийн шалгалтаар унана
  for (const bad of ['../../../users/me/settings', 'a/b', 'abc?sendUpdates=all', '', 'ABCDEF', 'x'.repeat(70), undefined, null]) {
    await assert.rejects(e.calendar.cancel(bad), TypeError, String(bad));
    await assert.rejects(e.calendar.read(bad), TypeError);
    await assert.rejects(e.calendar.get(bad), TypeError);
  }
  assert.equal(e.g.calls.length, n);
  const down = env();
  down.g.failNext.push({ match: () => true, status: 500, body: {} });
  assert.equal(await kindOf(down.calendar.cancel('t0123456789abcdef')), 'http:500');
});

test('buildConsultChange: үлдэх зочны бичлэг («ирнэ» гэсэн хариу) хэвээр, шинэ зочин нэмэгдэж, хасагдсан нь алга болно; Meet, id-д хүрэхгүй; буруу оролт → TypeError', () => {
  const v = { title: 'SkinAid — Онлайн үзлэг', description: 'шинэ тайлбар', startMs: START + 3_600_000, endMs: END + 3_600_000, guests: ['zochin@example.com', 'emch.hoyor@example.org'], sig: 'ab12cd34ef' };
  const now = [
    { email: SENDER, organizer: true, self: true, responseStatus: 'accepted' },
    { email: 'Zochin@Example.com', responseStatus: 'accepted', comment: 'ирнэ' },
    { email: 'emch.neg@example.org', responseStatus: 'declined' },
    { responseStatus: 'needsAction' }, null,
  ];
  const c = buildConsultChange(v, now);
  assert.deepEqual(c.attendees, [now[0], now[1], { email: 'emch.hoyor@example.org', optional: false }], 'зохион байгуулагч, үлдэх зочин байгаа бичлэгээрээ; хуучин эмч алга');
  assert.deepEqual(Object.keys(c).sort(), ['attendees', 'description', 'end', 'extendedProperties', 'start', 'summary'], 'Meet (conferenceData), id, зочдын эрх өөрчлөгдөхгүй');
  assert.deepEqual(c.start, { dateTime: '2027-01-12T07:00:00.000Z', timeZone: 'Asia/Ulaanbaatar' });
  assert.deepEqual(c.extendedProperties.private, { skinaidConsult: 'visit', skinaidSig: 'ab12cd34ef' });
  // Зочдын жагсаалт уншигдаагүй бол хүссэн зочид бүгд шинэ
  for (const none of [undefined, null, [], 'x', {}]) assert.deepEqual(buildConsultChange(v, none).attendees, [{ email: 'zochin@example.com', optional: false }, { email: 'emch.hoyor@example.org', optional: false }]);
  for (const bad of [{ endMs: START }, { startMs: NaN }, { guests: [] }, { guests: undefined }, { sig: 'XYZ' }]) assert.throws(() => buildConsultChange({ ...v, ...bad }, now), TypeError, JSON.stringify(bad));
});

test('patch: цаг шилжүүлэх, эмч солих — НЭГ PATCH; хуучин эмч хасагдаж, шинэ нь нэмэгдэнэ; Meet холбоос хэвээр', async () => {
  const e = env();
  const first = await e.calendar.insert(ev({ kind: 'visit', sig: 'aaaaaaaa01' }));
  const at = await e.calendar.read('t0123456789abcdef');
  const v = { title: 'SkinAid — Онлайн үзлэг', description: 'тайлбар', startMs: START + 3_600_000, endMs: END + 3_600_000, guests: ['zochin@example.com', 'emch.hoyor@example.org'], sig: 'bbbbbbbb02' };
  e.g.calls.length = 0;
  assert.deepEqual(await e.calendar.patch('t0123456789abcdef', buildConsultChange(v, at.attendees)), { meet: first.meet }, 'холбоос солигдохгүй');
  assert.deepEqual(e.g.calls.map((c) => [c.method, c.url]), [['PATCH', `${CALENDAR_EVENTS_URL}/t0123456789abcdef?sendUpdates=none`]]);
  assert.match(e.g.calls[0].headers.Authorization, /^Bearer ya29\.test-/);
  assert.deepEqual(e.g.changes.slice(1).map((x) => [x.kind, x.to]), [['cancel', ['emch@example.org']], ['invite', ['emch.hoyor@example.org']], ['update', ['zochin@example.com']]]);
  const after = await e.calendar.read('t0123456789abcdef');
  assert.equal(after.sig, 'bbbbbbbb02');
  assert.deepEqual(after.attendees.map((a) => a.email), ['zochin@example.com', 'emch.hoyor@example.org']);
  assert.equal(e.g.events.size, 1, 'шинэ тэмдэглэл үүсэхгүй');
});

test('patch: цуцлагдсан / байхгүй тэмдэглэл, Google-ийн татгалзал → алдаа; уншигдаагүй хариу → bad_response (тодорхойгүй); буруу id-д хүсэлт явахгүй', async () => {
  const change = buildConsultChange({ title: 'т', description: 'т', startMs: START, endMs: END, guests: ['zochin@example.com'], sig: 'ab12cd34ef' }, []);
  const e = env();
  assert.equal(await kindOf(e.calendar.patch('tffffffffffffffff', change)), 'http:404:notFound');
  await e.calendar.insert(ev());
  await e.calendar.cancel('t0123456789abcdef');
  assert.equal(await kindOf(e.calendar.patch('t0123456789abcdef', change)), 'http:400:invalid');
  const n = e.g.calls.length;
  for (const bad of ['a/b', '../x', '', undefined]) await assert.rejects(e.calendar.patch(bad, change), TypeError, String(bad));
  assert.equal(e.g.calls.length, n);
  // «Амжилттай» боловч тэр тэмдэглэл биш / цуцлагдсан / хоосон бие: өөрчлөгдсөн гэж ДҮГНЭХГҮЙ
  for (const body of [undefined, {}, { id: 'someoneelse01234' }, { id: 't0123456789abcdef', status: 'cancelled' }]) {
    const odd = env();
    await odd.calendar.insert(ev());
    odd.g.failNext.push({ match: (u, init) => init.method === 'PATCH', status: 200, body });
    assert.equal(await kindOf(odd.calendar.patch('t0123456789abcdef', change)), 'bad_response', JSON.stringify(body));
  }
  // Хуучирсан token (401): шинэ token-оор НЭГ удаа давтана
  const old = env();
  await old.calendar.insert(ev());
  old.g.failNext.push({ match: (u, init) => init.method === 'PATCH', status: 401, body: {} });
  const sent = old.g.changes.length;
  await old.calendar.patch('t0123456789abcdef', change);
  assert.deepEqual([old.g.calls.filter((c) => c.method === 'PATCH').length, old.issued.at(-1).fresh, old.g.changes.length - sent], [2, true, 1]);
});

// ── google-http.js ────────────────────────────────────────────────────────

test('google-http: reasonOf зөвхөн богино КОД (мессеж биш); googleFetch — redirect дагахгүй, хугацааны хязгаартай, алдааны ангилал', async () => {
  assert.equal(reasonOf({ error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }), 'invalid_grant');
  assert.equal(reasonOf({ error: { code: 403, message: 'x', status: 'PERMISSION_DENIED', errors: [{ reason: 'insufficientPermissions', message: 'y' }] } }), 'insufficientPermissions');
  assert.equal(reasonOf({ error: { code: 404, status: 'NOT_FOUND' } }), 'NOT_FOUND');
  for (const junk of [null, undefined, 'x', 7, {}, { error: null }, { error: 5 }, { error: {} }, { error: 'Invalid attendee email zochin@example.com' }, { error: { errors: [{ reason: 'has space' }] } }, { error: { errors: [{ reason: 'x'.repeat(80) }] } }, { error: '<script>' }]) {
    assert.equal(reasonOf(junk), '', JSON.stringify(junk));
  }
  assert.equal(GOOGLE_TIMEOUT_MS, 12_000);
  let seen;
  const ok = await googleFetch(async (url, init) => { seen = { url, init }; return new Response('{"a":1}', { status: 200 }); }, 'https://www.googleapis.com/x', { method: 'POST', headers: { A: 'b' }, body: 'c' });
  assert.deepEqual(ok, { status: 200, json: { a: 1 } });
  assert.equal(seen.init.redirect, 'error', 'token-той хүсэлт өөр хост руу чиглүүлэгдэхгүй');
  assert.ok(seen.init.signal instanceof AbortSignal);
  assert.deepEqual([seen.init.method, seen.init.headers, seen.init.body], ['POST', { A: 'b' }, 'c']);
  assert.deepEqual(await googleFetch(async () => new Response(null, { status: 204 }), 'https://x.example/'), { status: 204, json: null });
  assert.deepEqual(await googleFetch(async () => new Response('<html>', { status: 200 }), 'https://x.example/'), { status: 200, json: null });
  assert.equal(await kindOf(googleFetch(async () => { throw new TypeError('fetch failed'); }, 'https://x.example/')), 'network');
  assert.equal(await kindOf(googleFetch(async () => { throw Object.assign(new Error('x'), { name: 'AbortError' }); }, 'https://x.example/')), 'timeout');
  assert.equal(await kindOf(googleFetch(async () => new Response('<html>Bad Gateway</html>', { status: 502 }), 'https://x.example/')), 'http:502');
  // Хугацааны хязгаар бодитоор ажиллана (хариу өгөхгүй сервер)
  const hang = (url, init) => new Promise((_, reject) => { init.signal.addEventListener('abort', () => reject(init.signal.reason)); });
  assert.equal(await kindOf(googleFetch(hang, 'https://x.example/', { timeoutMs: 20 })), 'timeout');
});

test('google-http: bearerJson, withToken (401-д л шинэ token-оор нэг удаа)', async () => {
  assert.deepEqual(bearerJson('tok'), { headers: { Authorization: 'Bearer tok', Accept: 'application/json' }, body: undefined });
  assert.deepEqual(bearerJson('tok', { a: 'я' }), { headers: { Authorization: 'Bearer tok', Accept: 'application/json', 'Content-Type': 'application/json; charset=utf-8' }, body: '{"a":"я"}' });
  const asked = [];
  const get = async (o = {}) => { asked.push(Boolean(o.fresh)); return `t${asked.length}`; };
  assert.equal(await withToken(get, async (t) => `ok:${t}`), 'ok:t1');
  let n = 0;
  assert.equal(await withToken(get, async (t) => { n += 1; if (n === 1) throw new GoogleError('http', { status: 401 }); return `ok:${t}`; }), 'ok:t3');
  assert.deepEqual(asked, [false, false, true]);
  await assert.rejects(withToken(get, async () => { throw new GoogleError('http', { status: 403, reason: 'x' }); }), (e) => e.status === 403);
  await assert.rejects(withToken(get, async () => { throw new TypeError('bug'); }), TypeError);
  await assert.rejects(withToken(async () => { throw new GoogleError('not_connected'); }, async () => 'never'), (e) => e.kind === 'not_connected');
});
