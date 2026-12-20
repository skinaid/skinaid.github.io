// Messenger «Сул өдөр → сайт» (chatBooking 'site_test'): чат сул өдрүүдийг харуулж, ЗӨВХӨН үйлчилгээ + өдрийг SkinAid-ийн сайт руу
// холбоосоор дамжуулна. Чатад захиалга үүсгэхгүй, цаг барихгүй, төлбөр авахгүй. Гол баталгаа: анхдагчаар унтраалттай, зөвхөн туршилтын
// акаунт; outbound-ийн бүх хаалт хэвээр; чатын захиалга (bookingLive) нээгдэхгүй; төлбөр хүлээж буй төлөв хөндөгдөхгүй; эргэлзээтэй,
// дутуу, хуучирсан сул цагийн мэдээлэл → ажилтанд (сул өдөр таахгүй); холбоос хувийн мэдээлэлгүй.
// Firestore, Claude, Meta, UB Beauty = хуурамч. Сүлжээгүй (npm test → _no-network.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createFakeFirestore } from './_fake-firestore.mjs';
import { createFakeUb, DOC, FAKE_UB_BASE, FAKE_UB_KEY, SVC } from './_fake-ub.mjs';
import { createFirestore, encodeFields } from '../../api/_lib/firestore.js';
import { createStore } from '../../api/_lib/store.js';
import { createKnowledge } from '../../api/_lib/knowledge.js';
import { createAgent } from '../../api/_lib/agent.js';
import { createPipeline } from '../../api/_lib/pipeline.js';
import { createWebhookHandlers } from '../../api/_lib/webhook.js';
import { createOutbound, DAILY_SEND_MAX, MAX_REPLY_AGE_MS, THREAD_DAILY_SEND_MAX } from '../../api/_lib/outbound.js';
import { MESSENGER_MODEL } from '../../api/_lib/claude.js';
import { PAGE_INBOX_APP_ID, psidHash } from '../../api/_lib/social/meta-events.js';
import { MetaApiError } from '../../api/_lib/social/meta-client.js';
import { HUMAN_QUICK_REPLY } from '../../api/_lib/social/disclosure.js';
import { unansweredUserText } from '../../api/_lib/social/conversation-logic.js';
import { detectRiskSignals } from '../../api/_lib/social/intents.js';
import { CHAT_BOOKING_MODES } from '../../api/_lib/social/labels.js';
import { bookingLive, isLive, normalizeSettings, siteHandoffLive } from '../../api/_lib/social/settings-logic.js';
import { bookingDayUrl, isCalendarDay } from '../../api/_lib/booking-link.js';
import { CLINIC } from '../../api/_lib/clinic-facts.js';
import { createUbClient } from '../../api/_lib/booking/ub-client.js';
import { createBookingEngine } from '../../api/_lib/booking/engine.js';
import * as F from '../../api/_lib/booking/flow.js';
import * as A from '../../admin/messenger-lib.js';

const PAGE = '104729382716453';
const PSID = '6789012345678901';
const APP = '1122334455667788';
const SECRET = 'test-app-secret-not-real-0001';
const TOKEN = 'page-token-for-tests-only-not-real-0001';
const SALT = 'psid-salt-for-tests-only-0123456789abcdef';
const ENV = {
  META_APP_SECRET: SECRET, META_VERIFY_TOKEN: 'verify-token-test-0001', META_APP_ID: APP, META_PAGE_ID: PAGE, META_PAGE_TOKEN: TOKEN,
  PSID_SALT: SALT, ANTHROPIC_API_KEY: 'sk-ant-test-not-real', CRON_SECRET: 'cron-secret-test-0123456789',
  UBBEAUTY_SECRET_KEY: FAKE_UB_KEY, UBBEAUTY_API_BASE: FAKE_UB_BASE,
};
const T0 = Date.parse('2026-12-01T02:00:00Z'); // УБ 10:00, Мягмар
const TODAY = '2026-12-01';
const HASH = psidHash(PAGE, PSID, SALT);
const OTHER = 'f'.repeat(64);
const PHONE = '99112233';
const NAME = 'Бат Болд';
const SITE = { hours: 'Өдөр бүр 09:00-19:00', phone: '7600-0505', promoEnabled: true, bookingEnabled: true };
const CATALOG = { services: [{ id: 'ub-aaaaaaaa', c: 'exam', n: 'Арьсны үзлэг, оношлогоо', d: 'Цогц оношлогоо', t: '30 мин', p: '₮50,000', ub: [SVC.exam] }], packages: [] };
const AUTO = { mode: 'auto', killSwitch: false, monthlyRunCap: 3000, monthlyCostCapUsd: 50, autoAudience: 'test', testThreads: [HASH] };
const SITE_ON = { ...AUTO, chatBooking: 'site_test' };
const TEST_ON = { ...AUTO, chatBooking: 'test' };
const SYMPTOM = 'Тарилга хийлгээд нүүр хавдчихлаа';
const UNKNOWN = 'Энэ үйлчилгээ хэр удаан үргэлжлэх вэ?';

const proposal = (over = {}) => JSON.stringify({
  intent: 'booking', confidence: 0.92, needs_human: false, reply: 'Мэдээж, цаг захиалахад тусалъя.', source_ids: [], quick_replies: [], reason: 'Цаг захиалах', ...over,
});
const claudeOk = (over) => ({ status: 'ok', text: proposal(over), model: MESSENGER_MODEL, usage: { input_tokens: 120, output_tokens: 60 } });
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function setup({ settings = SITE_ON, ub: ubOpt = {}, catalog = CATALOG } = {}) {
  const fake = createFakeFirestore();
  let now = T0;
  const clock = () => new Date(now);
  const fs = createFirestore({ projectId: 'skinaid-mn', getAccessToken: async () => 'test-access-token', fetchImpl: fake.fetchImpl });
  const store = createStore(fs, { now: clock });
  if (settings) fake.seed('messenger_settings/main', settings, encodeFields);
  fake.seed('settings/site', SITE, encodeFields);
  fake.seed('settings/catalog', catalog, encodeFields);
  const s = { claude: null, avail: null, metaSend: null, beforeSend: null, ubHook: null };
  const claudeCalls = [];
  const callClaude = async (req) => { claudeCalls.push(req); return s.claude ? s.claude(req) : claudeOk(); };
  const logs = [];
  const log = (m) => logs.push(m);
  const sends = [];
  const send = async (input) => { sends.push(input); if (s.metaSend) return s.metaSend(input); return { mid: `m_bot_${sends.length}` }; };
  const fakeUb = createFakeUb({ now: clock, ...ubOpt });
  /** UB руу явсан бүх хүсэлт (хуурамч) — «METHOD /зам?query» */
  const ubReqs = [];
  const fetchImpl = async (url, init) => {
    const u = new URL(url);
    ubReqs.push(`${init?.method ?? 'GET'} ${u.pathname.replace(/^\/api\/v1\/web/, '')}${u.search}`);
    if (s.ubHook) {
      const r = await s.ubHook(u);
      if (r) return r;
    }
    if (s.avail && u.pathname.endsWith('/availability')) {
      const r = await s.avail(u, () => fakeUb.fetchImpl(url, init));
      if (r) return r;
    }
    return fakeUb.fetchImpl(url, init);
  };
  const ub = createUbClient({ env: ENV, fetchImpl, now: clock });
  const booking = createBookingEngine({ ub, store, now: clock, log });
  const knowledge = createKnowledge(store, { now: () => now });
  const agent = createAgent({ store, knowledge, callClaude, env: ENV, now: clock, log });
  // `beforeSend` — илгээлтийн хамгаалалт (gate / lateGate) ажиллахаас ӨМНӨ: «AI бодож байх хооронд» ирсэн ажилтны echo, өдрийн таг г.м.
  const outboundRaw = createOutbound({ store, env: ENV, send, now: clock, log });
  const outbound = { ...outboundRaw, sendGuarded: async (input) => { if (s.beforeSend) await s.beforeSend(input); return outboundRaw.sendGuarded(input); } };
  const pipeline = createPipeline({ store, agent, outbound, booking, ownAppId: APP, now: clock, log, sleep: async () => {} });
  const rt = { store, pipeline };
  const pending = [];
  const webhook = createWebhookHandlers({ env: ENV, getRuntime: () => rt, now: clock, log });
  const post = async (bodyObj) => {
    const raw = JSON.stringify(bodyObj);
    const signature = `sha256=${createHmac('sha256', SECRET).update(raw).digest('hex')}`;
    const res = await webhook.POST(new Request('https://www.skinaid.mn/api/messenger', { method: 'POST', body: raw, headers: { 'x-hub-signature-256': signature, 'content-type': 'application/json' } }), (p) => pending.push(p));
    await Promise.all(pending.splice(0));
    return res;
  };
  return Object.assign(s, {
    fake, store, outbound, booking, post, claudeCalls, sends, logs, ub: fakeUb, ubReqs, clock,
    advance: (ms) => { now += ms; },
    settings: (v) => fake.seed('messenger_settings/main', v, encodeFields),
    thread: () => fake.read(`messenger_threads/${HASH}`),
    drafts: () => fake.list('messenger_drafts/').map((p) => ({ id: p.split('/')[1], ...fake.read(p) })).sort((a, b) => a.createdAt - b.createdAt),
    records: () => fake.list('messenger_bookings/').map((p) => ({ id: p.split('/')[1], ...fake.read(p) })),
    messages: () => fake.list(`messenger_threads/${HASH}/messages/`).map((p) => fake.read(p)),
    sent: () => fake.read(`messenger_usage/${TODAY}`)?.sent ?? {},
    availReqs: () => ubReqs.filter((r) => r.startsWith('GET /availability')),
    dump: () => JSON.stringify(fake.list('').map((p) => [p, fake.read(p)])),
  });
}

let seq = 0;
const body = (messaging, standby = false) => ({ object: 'page', entry: [{ id: PAGE, time: T0, [standby ? 'standby' : 'messaging']: messaging }] });
const item = (s, text, opt = {}) => {
  const ts = opt.ts ?? s.clock().getTime() - 1000;
  const mid = opt.mid ?? `m_u${++seq}`;
  return { sender: { id: PSID }, recipient: { id: PAGE }, timestamp: ts, message: { mid, text, ...(opt.qr ? { quick_reply: { payload: opt.qr } } : {}) } };
};
const fileItem = (s, opt = {}) => ({
  sender: { id: PSID }, recipient: { id: PAGE }, timestamp: opt.ts ?? s.clock().getTime() - 1000,
  message: { mid: `m_f${++seq}`, attachments: [{ type: opt.type ?? 'image', payload: { url: 'https://example.test/x.jpg' } }] },
});
async function say(s, text, opt = {}) {
  s.advance(3000);
  const before = s.sends.length;
  await s.post(body([item(s, text, opt)], opt.standby));
  return s.sends.length > before ? s.sends.at(-1) : undefined;
}
const titles = (m) => (m?.quickReplies ?? []).map((q) => q.title ?? '(утас)');
const qr = (s, title) => {
  const q = (s.sends.at(-1)?.quickReplies ?? []).find((x) => x.title === title);
  assert.ok(q, `«${title}» товч алга: ${titles(s.sends.at(-1)).join(' | ')}`);
  return q.payload;
};
const tap = (s, title) => say(s, title, { qr: qr(s, title) });
/** Нэг webhook-д хэд хэдэн мессеж (багц) — `parts` = [текст, { qr? , ts? }] мессежийн мөчийн дарааллаар */
async function batch(s, parts, { reverse = false } = {}) {
  s.advance(5000);
  const before = s.sends.length;
  const base = s.clock().getTime() - 3000;
  const items = parts.map(([text, o = {}], i) => item(s, text, { ...o, ts: base + i * 500 }));
  await s.post(body(reverse ? items.reverse() : items));
  return s.sends.slice(before);
}
const linkDays = (m) => (m?.buttons ?? []).filter((b) => b.type === 'web_url').map((b) => new URL(b.url).searchParams.get('day'));
const anyLinks = (s) => s.sends.some((m) => (m.buttons ?? []).some((b) => b.type === 'web_url'));
/** «цаг авъя» → ангилал 1 → үйлчилгээ 1 → сул өдрүүд */
async function toDays(s) {
  const cats = await say(s, 'цаг авъя');
  assert.ok(cats, 'ангиллын мессеж алга');
  await tap(s, '1');
  return tap(s, '1');
}
/** Хариуны сул цагийг өөрчлөх (UB-ийн бодит хариуг авч, синтетик өөрчлөлт) */
const mutate = (s, fn) => { s.avail = async (u, real) => { const j = await (await real()).json(); fn(j, u); return json(200, j); }; };
const ubSlot = (ymd, label, dur = 30) => {
  const start = new Date(Date.parse(`${ymd}T${label}:00+08:00`)).toISOString();
  return { start, end: new Date(Date.parse(start) + dur * 60_000).toISOString(), label };
};
/** Ажилтанд шилжсэн (сул өдөр таахгүй): ярианы төлөв, сүүлийн мессеж, холбоосгүй, урсгалын төлөвгүй */
function assertFailClosed(s, label) {
  const last = s.sends.at(-1);
  assert.equal(s.thread().state, 'human', `${label}: ажилтанд шилжээгүй`);
  assert.match(last.text, /Сул өдрийг одоогоор шалгаж чадсангүй/, label);
  assert.match(last.text, /хариуцсан ажилтанд шилжүүллээ/, label);
  assert.equal(anyLinks(s), false, `${label}: сайтын холбоос явсан`);
  assert.equal(s.thread().booking ?? null, null, label);
  assert.equal(s.ub.posts().length, 0, label);
  assert.equal(s.records().length, 0, label);
}

// ── Цэвэр хэсэг ─────────────────────────────────────────────────────────

test('тохиргоо: site_test — зөвхөн туршилтын акаунт, «Автомат», зогсоолтгүй; bookingLive үргэлж худал; бүх хүнд нээх хувилбаргүй', () => {
  assert.deepEqual([...CHAT_BOOKING_MODES], ['off', 'test', 'all', 'site_test']);
  for (const v of ['site_all', 'SITE_TEST', 'site', ' site_test', 1, null, undefined]) assert.equal(normalizeSettings({ ...AUTO, chatBooking: v }).chatBooking, 'off', String(v));
  const n = (over) => normalizeSettings({ ...SITE_ON, ...over });
  assert.equal(siteHandoffLive(n({}), HASH), true);
  assert.equal(bookingLive(n({}), HASH), false);
  assert.equal(siteHandoffLive(n({}), OTHER), false);
  assert.equal(siteHandoffLive(n({ autoAudience: 'all' }), OTHER), false, 'бүх хүнд нээсэн ч зөвхөн туршилтын акаунт');
  assert.equal(isLive(n({ autoAudience: 'all' }), OTHER), true);
  assert.equal(siteHandoffLive(n({ mode: 'shadow' }), HASH), false);
  assert.equal(siteHandoffLive(n({ killSwitch: true }), HASH), false);
  assert.equal(siteHandoffLive(n({ testThreads: [] }), HASH), false);
  for (const mode of ['off', 'test', 'all']) assert.equal(siteHandoffLive(n({ chatBooking: mode }), HASH), false, mode);
  assert.equal(siteHandoffLive(normalizeSettings({ ...AUTO }), HASH), false, 'анхдагч (талбаргүй) = унтраалттай');
  // Admin: ижил дүрэм, ижил сонголтууд, хадгалах баримт
  assert.deepEqual(A.CHAT_BOOKINGS.map((b) => b.key), [...CHAT_BOOKING_MODES]);
  assert.equal(A.normalizeSettings({ ...SITE_ON }).chatBooking, 'site_test');
  assert.equal(A.normalizeSettings({ ...AUTO, chatBooking: 'site_all' }).chatBooking, 'off');
  assert.equal(A.settingsDoc(A.normalizeSettings({ ...SITE_ON })).chatBooking, 'site_test');
  assert.equal('chatBooking' in A.settingsDoc(A.normalizeSettings({ ...AUTO })), false);
  for (const [over, th] of [[{}, HASH], [{}, OTHER], [{ autoAudience: 'all' }, OTHER], [{ killSwitch: true }, HASH], [{ mode: 'shadow' }, HASH], [{ chatBooking: 'test' }, HASH]]) {
    const v = normalizeSettings({ ...SITE_ON, ...over });
    assert.equal(A.isSiteHandoffThread(A.normalizeSettings({ ...SITE_ON, ...over }), th), siteHandoffLive(v, th), JSON.stringify(over));
    assert.equal(A.isBookingLiveThread(A.normalizeSettings({ ...SITE_ON, ...over }), th), bookingLive(v, th), JSON.stringify(over));
  }
  assert.match(A.CHAT_BOOKINGS.find((b) => b.key === 'site_test').hint, /цаг барихгүй, төлбөр авахгүй/);
  assert.ok(A.SEND_KIND_TEXT.site && A.SEND_REASON_TEXT.site_off);
});

test('сайтын холбоос: зөвхөн үйлчилгээ + өдөр (+ эх сурвалжийн тэмдэг), хувийн мэдээлэлгүй; буруу оролт → null', () => {
  const url = bookingDayUrl(SVC.exam.toUpperCase(), '2026-12-02');
  const u = new URL(url);
  assert.equal(u.origin, new URL(CLINIC.origin).origin);
  assert.equal(u.pathname, '/');
  assert.deepEqual([...u.searchParams.keys()].sort(), ['day', 'ub_service', 'utm_source']);
  assert.equal(u.searchParams.get('ub_service'), SVC.exam);
  assert.equal(u.searchParams.get('day'), '2026-12-02');
  assert.equal(u.searchParams.get('utm_source'), 'messenger');
  assert.equal(u.hash, '#contact');
  for (const secret of [PSID, HASH, PHONE, NAME, PAGE]) assert.ok(!url.includes(secret) && !decodeURIComponent(url).includes(secret));
  for (const [sid, day] of [['nope', '2026-12-02'], [SVC.exam, '2026-02-30'], [SVC.exam, '2026-13-01'], [SVC.exam, '12/02'], [SVC.exam, '2026-12-02T10:00'], [`${SVC.exam}x`, '2026-12-02'], [null, '2026-12-02'], [SVC.exam, null]]) {
    assert.equal(bookingDayUrl(sid, day), null, `${sid} ${day}`);
  }
  assert.equal(isCalendarDay('2024-02-29'), true);
  assert.equal(isCalendarDay('2025-02-29'), false);
});

test('UB хатуу шалгалт (зөвхөн «сул өдөр → сайт»): гэрээний таних талбар, өдөр бүр, start/end/duration/label; ердийн уншилт хэвээр', async () => {
  const SID = SVC.exam;
  const ok = (over = {}) => ({
    service_id: SID, doctor_id: null, duration_min: 30, timezone: 'Asia/Ulaanbaatar',
    days: [{ date: '2026-12-02', slots: [ubSlot('2026-12-02', '10:00'), ubSlot('2026-12-02', '14:30')] }, { date: '2026-12-03', slots: [] }], ...over,
  });
  const client = (respond) => createUbClient({ env: ENV, now: () => new Date(T0), fetchImpl: async () => respond() });
  const strict = (bodyObj, doctorId = null) => client(() => json(200, bodyObj)).availability({ serviceId: SID, doctorId, from: '2026-12-02', to: '2026-12-03', strict: true });
  const lenient = (bodyObj, doctorId = null) => client(() => json(200, bodyObj)).availability({ serviceId: SID, doctorId, from: '2026-12-02', to: '2026-12-03' });
  assert.deepEqual(await strict(ok()), [{ date: '2026-12-02', slots: [{ start: '2026-12-02T02:00:00.000Z', label: '10:00' }, { start: '2026-12-02T06:30:00.000Z', label: '14:30' }] }, { date: '2026-12-03', slots: [] }]);
  // Шүүлттэй хүсэлт: ижил id (том жижиг үсэг хамаагүй); шүүлтгүй: ЯГ null
  assert.equal((await strict(ok({ doctor_id: DOC.bat.toUpperCase() }), DOC.bat)).length, 2);
  const drop = (k) => { const b = ok(); delete b[k]; return b; };
  const day0 = (fn) => { const b = ok(); fn(b.days[0]); return b; };
  const bad = {
    'service_id алга': drop('service_id'), 'service_id өөр': ok({ service_id: SVC.laser }), 'service_id uuid биш': ok({ service_id: 'exam' }),
    'doctor_id алга': drop('doctor_id'), 'шүүлтгүйд doctor_id бий': ok({ doctor_id: DOC.bat }), 'doctor_id undefined биш хоосон мөр': ok({ doctor_id: '' }),
    'timezone алга': drop('timezone'), 'timezone өөр': ok({ timezone: 'UTC' }),
    'duration алга': drop('duration_min'), 'duration 0': ok({ duration_min: 0 }), 'duration бутархай': ok({ duration_min: 30.5 }), 'duration мөр': ok({ duration_min: '30' }),
    'өдөр дутуу (тасарсан)': ok({ days: ok().days.slice(0, 1) }), 'өдөр илүү': ok({ days: [...ok().days, { date: '2026-12-04', slots: [] }] }),
    'өдөр давхардсан': ok({ days: [ok().days[0], ok().days[0]] }), 'өдрийн дараалал холилдсон': ok({ days: [...ok().days].reverse() }), 'days алга': drop('days'),
    'slots алга': day0((d) => { delete d.slots; }), 'end алга': day0((d) => { delete d.slots[0].end; }), 'end = start': day0((d) => { d.slots[0].end = d.slots[0].start; }),
    'label зөрсөн': day0((d) => { d.slots[0].label = '10:30'; }), 'өөр өдрийн цаг': day0((d) => { d.slots[0] = ubSlot('2026-12-03', '10:00'); }),
    'оффсетгүй start': day0((d) => { d.slots[0].start = '2026-12-02T02:00:00'; }), 'бодит бус огноо': day0((d) => { d.slots[0].start = '2026-02-30T02:00:00.000Z'; }),
    'цаг эрэмбэгүй': day0((d) => { d.slots.reverse(); }), 'цаг давхардсан': day0((d) => { d.slots[1] = { ...d.slots[0] }; }), 'объект биш': [],
  };
  for (const [label, b] of Object.entries(bad)) {
    await assert.rejects(strict(b, label === 'шүүлтгүйд doctor_id бий' ? null : undefined), (e) => e.code === 'INTERNAL', label);
  }
  // Шүүлттэй хүсэлтэд null / өөр эмч
  await assert.rejects(strict(ok({ doctor_id: null }), DOC.bat), (e) => e.code === 'INTERNAL');
  await assert.rejects(strict(ok({ doctor_id: DOC.saraa }), DOC.bat), (e) => e.code === 'INTERNAL');
  // Ердийн уншилт (чатын захиалга, сайттай адил) — ижил оролтод алдаа ӨГӨХГҮЙ (өмнөхөөрөө)
  assert.deepEqual((await lenient(bad['өдөр дутуу (тасарсан)'])).map((d) => d.date), ['2026-12-02']);
  assert.equal((await lenient(bad['doctor_id алга'])).length, 2);
  assert.equal((await lenient(bad['end алга']))[0].slots.length, 2);
});

test('шинэлэг байдал (freshDays): эхэлсэн / яг эхэлж буй цаг → бүхэлд нь итгэхгүй (хүлцэлгүй); 5 минутын дотор эхлэх цаг тоологдохгүй', () => {
  const now = new Date(T0);
  const at = (ms) => new Date(T0 + ms).toISOString();
  const one = (ms) => [{ date: TODAY, slots: [{ start: at(ms), label: 'x' }] }];
  assert.equal(F.freshDays(one(-1000), { now }), null, '1 с-ийн өмнө эхэлсэн');
  assert.equal(F.freshDays(one(0), { now }), null, 'яг одоо эхэлж буй');
  assert.equal(F.freshDays(one(-3 * 3600_000), { now }), null, 'хуучин (зөвхөн өнгөрсөн цагтай) хариу');
  assert.deepEqual(F.freshDays(one(1000), { now })[0].slots, [], '1 с-ийн дараа эхлэх — тоологдохгүй');
  assert.deepEqual(F.freshDays(one(F.SLOT_LEAD_MS), { now })[0].slots, [], '5 минутын ирмэг');
  assert.equal(F.freshDays(one(F.SLOT_LEAD_MS + 1), { now })[0].slots.length, 1);
  // Өнгөрсөн + ирээдүйн холимог — ирээдүйн цагтай ч бүхэлд нь итгэхгүй
  assert.equal(F.freshDays([{ date: TODAY, slots: [{ start: at(-3600_000) }, { start: at(6 * 3600_000) }] }, { date: '2026-12-02', slots: [{ start: at(86_400_000) }] }], { now }), null);
  assert.deepEqual(F.freshDays([], { now }), []);
  assert.equal(F.freshDays([{ date: TODAY, slots: [{ start: 'буруу' }] }], { now }), null);
});

test('мессежийн текст: баталгаа өгөхгүй, «чатаар цаг баригдаагүй»; Messenger-ийн хязгаарт багтана; AI / бот гэж хэлэхгүй', () => {
  const st = { ...F.newFlow(new Date(T0), 'abcdefghijklmnop'), site: true, token: 'abcdefgh', svc: { id: SVC.exam, name: 'Арьсны үзлэг, оношлогоо', dur: 30 } };
  const links = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'].map((day) => ({ day, url: bookingDayUrl(SVC.exam, day) }));
  const m = F.renderSiteDays(st, links, { hasMore: true });
  assert.match(m.text, /чатаар цаг баригдаагүй/);
  assert.match(m.text, /сул цагийг дахин шалгана/);
  assert.doesNotMatch(m.text, /баталгаажлаа|захиалагдлаа|баригдлаа|хадгалагдлаа|таны цаг/i);
  assert.equal(m.buttons.length, F.SITE_DAY_MAX);
  assert.ok(m.buttons.every((b) => b.type === 'web_url' && b.url.startsWith('https://') && b.title.length <= F.MSG_LIMITS.title));
  assert.ok(m.text.length <= F.MSG_LIMITS.buttonText);
  assert.deepEqual(m.quickReplies.map((q) => q.title), ['Дараагийн өдрүүд', 'Буцах', HUMAN_QUICK_REPLY.title]);
  // Мэдэгдэл залгасан ч «баригдаагүй» гэдэг нь тасрахгүй (эхэнд)
  const long = F.withNotice(m, F.mediaNotice('7600-0505'));
  assert.ok(long.text.length <= F.MSG_LIMITS.buttonText && long.text.includes('чатаар цаг баригдаагүй'));
  const empty = F.renderSiteDays(st, [], {});
  assert.match(empty.text, /сул цаг олдсонгүй/);
  assert.equal(empty.buttons, undefined);
  // Үйлчлүүлэгчид харагдах текст (админы тайлбар биш — тэнд «AI» гэж бичдэг)
  const texts = [m.text, empty.text, F.renderSiteFail('7600-0505').text, F.renderSiteHandoff('7600-0505').text, F.NOTICE.siteAvailable, F.NOTICE.siteConflict];
  for (const t of texts) assert.doesNotMatch(t, /(?<![A-Za-z])AI(?![A-Za-z])|(?<!\p{L})бот(?!\p{L})|автомат/iu, t.slice(0, 40));
});

// ── outbound: тусдаа хаалт, бусад бүх хаалт хэвээр ──────────────────────────

test('outbound: «site» ЗӨВХӨН site_test + туршилтын акаунтад; горим, зогсоолт, үзэгчид, standby, ажилтан, цонх, хуучирсан, таг — бүгд хэвээр; энэ горимд booking/pay хаалттай', async () => {
  const bot = () => ({ state: 'bot', lastUserAt: new Date(T0 - 5000) });
  const human = () => ({ ...bot(), state: 'human', humanSince: new Date(T0 - 60_000) });
  const input = (over = {}) => ({ psidHash: HASH, recipient: PSID, kind: 'site', thread: bot(), standby: false, answeredAt: new Date(T0 - 5000), ...over });
  const ok = setup();
  assert.deepEqual(await ok.outbound.preflight(input()), { ok: true });
  const noField = { ...AUTO };
  const cases = [
    ['site_off', noField, {}], ['site_off', { ...AUTO, chatBooking: 'off' }, {}], ['site_off', TEST_ON, {}], ['site_off', { ...AUTO, chatBooking: 'all' }, {}],
    ['site_off', { ...SITE_ON, autoAudience: 'all', testThreads: [] }, {}],
    ['mode', { ...SITE_ON, mode: 'shadow' }, {}], ['mode', { ...SITE_ON, mode: 'off' }, {}], ['kill_switch', { ...SITE_ON, killSwitch: true }, {}],
    ['audience', { ...SITE_ON, testThreads: [] }, {}], ['audience', SITE_ON, { psidHash: OTHER }],
    ['standby', SITE_ON, { standby: true }], ['human_active', SITE_ON, { thread: human() }], ['human_active', SITE_ON, { thread: { ...bot(), state: 'paused' } }],
    ['window', SITE_ON, { thread: { state: 'bot', lastUserAt: new Date(T0 - 25 * 3600_000) } }],
    ['stale', SITE_ON, { answeredAt: new Date(T0 - MAX_REPLY_AGE_MS - 1000) }],
    ['thread_cap', SITE_ON, { thread: { ...bot(), sendDay: TODAY, sendDayCount: THREAD_DAILY_SEND_MAX } }],
    ['day_cap', SITE_ON, {}, (s) => s.fake.seed(`messenger_usage/${TODAY}`, { day: TODAY, sendClaims: DAILY_SEND_MAX }, encodeFields)],
    // Чатын захиалгын төрлүүд энэ горимд нээгдэхгүй (төлбөрийн төлөвийн үл хамаарах зам ч)
    ['booking_off', SITE_ON, { kind: 'booking' }], ['booking_off', SITE_ON, { kind: 'pay', thread: human() }], ['booking_off', SITE_ON, { kind: 'pay' }],
  ];
  for (const [reason, settings, over, prep] of cases) {
    const s = setup({ settings });
    prep?.(s);
    assert.deepEqual(await s.outbound.preflight(input(over)), { ok: false, reason }, `${reason} ${JSON.stringify(settings).slice(-60)} ${JSON.stringify(over).slice(0, 60)}`);
  }
  // Чатын захиалгын горимд (test) өмнөх дүрэм хэвээр: төлбөрийн төлөв ажилтных ярианд явна, 'site' явахгүй
  const t = setup({ settings: TEST_ON });
  assert.deepEqual(await t.outbound.preflight(input({ kind: 'pay', thread: human() })), { ok: true });
  assert.deepEqual(await t.outbound.preflight(input({ kind: 'booking' })), { ok: true });
  assert.deepEqual(await t.outbound.preflight(input()), { ok: false, reason: 'site_off' });
});

// ── Бүтэн урсгал (webhook → pipeline → engine → UB (хуурамч) → sendGuarded) ──

test('«цаг авъя» → ангилал → үйлчилгээ → сул өдрүүд сайтын холбоосоор; захиалга, төлбөр, нэр, утас БАЙХГҮЙ; илгээх төрөл «site»', async () => {
  const s = setup();
  const cats = await say(s, 'цаг авъя');
  assert.match(cats.text, /Ямар төрлийн үйлчилгээнд/);
  assert.equal(s.claudeCalls.length, 0, 'алхам LLM-гүй');
  await tap(s, '1');
  const days = await tap(s, '1');
  assert.match(days.text, /одоогоор сул цагтай харагдаж буй өдрүүд \(чатаар цаг баригдаагүй\)/);
  // Мэдэгдэх хугацаа 60 мин (хуурамч UB): өнөөдөр 14:00-оос; 3 өдөр, холбоос бүр зөвхөн үйлчилгээ + өдөр
  assert.deepEqual(linkDays(days), ['2026-12-01', '2026-12-02', '2026-12-03']);
  for (const b of days.buttons) {
    const u = new URL(b.url);
    assert.equal(b.url, bookingDayUrl(SVC.exam, u.searchParams.get('day')));
    for (const secret of [PSID, HASH, PHONE, NAME]) assert.ok(!b.url.includes(secret));
  }
  assert.deepEqual(titles(days), ['Дараагийн өдрүүд', 'Буцах', 'Ажилтантай ярих']);
  // Чатад юу ч бариагүй: UB-д POST алга, бүртгэлгүй, хатуу уншилт л
  assert.equal(s.ub.posts().length, 0);
  assert.equal(s.records().length, 0);
  assert.ok(s.availReqs().length >= 1 && s.ubReqs.every((r) => r.startsWith('GET ')));
  const st = s.thread().booking;
  assert.equal(st.site, true);
  assert.equal(st.step, 'day');
  assert.deepEqual(st.options, ['2026-12-01', '2026-12-02', '2026-12-03']);
  assert.deepEqual([st.name, st.ref, st.bookingId, st.slot, st.date], [null, null, null, null, null]);
  assert.equal(s.thread().bkExpireAt.getTime(), st.updatedAt.getTime() + F.FLOW_IDLE_MS);
  assert.equal(s.thread().state, 'bot');
  assert.deepEqual(s.sent(), { site: 3 });
  assert.equal(s.drafts().at(-1).flow.step, 'day');
  // «Дараагийн өдрүүд» → дараагийн 3 өдөр; «Буцах» → үйлчилгээ; «болих» → төлөвгүй
  assert.deepEqual(linkDays(await tap(s, 'Дараагийн өдрүүд')), ['2026-12-04', '2026-12-05', '2026-12-06']);
  assert.match((await tap(s, 'Буцах')).text, /Арьсны үзлэг/);
  assert.match((await say(s, 'болих')).text, /болиулл|цуцал|Болилоо|зогсоо/i);
  assert.equal(s.thread().booking ?? null, null);
  assert.equal(s.ub.posts().length, 0);
});

test('AI «цаг захиалах» гэж ангилсан → энэ горимын урсгал (чатын захиалга биш); «шууд захиална» гэж хэлэхгүй', async () => {
  const s = setup();
  const first = await say(s, 'Цаг захиалмаар байна');
  assert.equal(s.claudeCalls.length, 1);
  assert.match(first.text, /Ямар төрлийн үйлчилгээнд/);
  assert.equal(s.thread().booking.site, true);
  assert.deepEqual(s.sent(), { site: 1 });
  // «сул цаг байна уу» (AI өөрөө «сул цагийн мэдээлэл дутуу» гэсэн) — сайтын горимын танилцуулга
  const t = setup();
  t.claude = () => claudeOk({ needs_human: true, human_reason: 'no_availability', reply: 'Сул цагийг ажилтан шалгаж хэлнэ.' });
  const m = await say(t, 'Маргааш сул цаг байна уу?');
  assert.ok(m, 'хариу алга');
  assert.equal(t.thread().booking?.site, true);
  assert.equal(t.thread().state, 'bot');
  assert.ok(m.text.includes(F.NOTICE.siteAvailable), m.text.slice(0, 120));
  assert.ok(!m.text.includes(F.NOTICE.available));
  assert.deepEqual(t.sent(), { site: 1 });
  // Чатын захиалгын горимд (test) хуучнаараа «шууд захиалах» танилцуулга
  const old = setup({ settings: TEST_ON });
  old.claude = t.claude;
  const om = await say(old, 'Маргааш сул цаг байна уу?');
  assert.ok(om.text.includes(F.NOTICE.available) && !om.text.includes(F.NOTICE.siteAvailable));
  assert.deepEqual(old.sent(), { booking: 1 });
});

test('ажилтанд шилжинэ (сул өдөр таахгүй): нэг мэргэжилтэн унасан, хугацаа хэтэрсэн, таних талбаргүй / өөр, тасарсан, end буруу, мэргэжилтэнгүй', async () => {
  const two = { serviceStaff: { [SVC.exam]: [DOC.bat, DOC.saraa] } };
  const cases = {
    'нэг мэргэжилтний хүсэлт унасан (хэсэгчилсэн)': [two, (s) => { s.avail = async (u) => (u.searchParams.get('doctor_id') === DOC.saraa ? json(500, { error: { code: 'INTERNAL' } }) : null); }],
    'хугацаа хэтэрсэн': [{}, (s) => { s.avail = async () => { throw new DOMException('The operation timed out.', 'TimeoutError'); }; }],
    'doctor_id алга': [{}, (s) => mutate(s, (j) => { delete j.doctor_id; })],
    'service_id өөр': [{}, (s) => mutate(s, (j) => { j.service_id = SVC.laser; })],
    'timezone алга': [{}, (s) => mutate(s, (j) => { delete j.timezone; })],
    'өдөр дутуу (тасарсан)': [{}, (s) => mutate(s, (j) => { j.days.pop(); })],
    'end = start': [{}, (s) => mutate(s, (j) => { const d = j.days.find((x) => x.slots.length); d.slots[0].end = d.slots[0].start; })],
    'мэргэжилтэнгүй': [{ serviceStaff: { [SVC.exam]: [] } }, () => {}],
  };
  for (const [label, [ubOpt, prep]] of Object.entries(cases)) {
    const s = setup({ ub: ubOpt });
    await say(s, 'цаг авъя');
    await tap(s, '1');
    prep(s);
    await tap(s, '1');
    assertFailClosed(s, label);
  }
});

test('хуучирсан сул цаг: зөвхөн өнгөрсөн цагтай хариу, өнгөрсөн + ирээдүй холимог, цаг эхлэхийн өмнө / яг эхлэх / дараа, хариу ирэх хооронд цаг өнгөрсөн → эхэлсэн цагтай бол ажилтанд; 5 минутын дотор эхлэх цаг өдрийг санал болгохгүй', async () => {
  // Зөвхөн өнгөрсөн цаг (гэрээний бусад шалгалтыг давна — зөвхөн шинэлэг байдал унагана)
  const past = setup();
  await say(past, 'цаг авъя'); await tap(past, '1');
  mutate(past, (j) => { for (const d of j.days) d.slots = []; j.days[0].slots = [ubSlot(TODAY, '07:00')]; });
  await tap(past, '1');
  assertFailClosed(past, 'зөвхөн өнгөрсөн');
  assert.ok(past.logs.some((l) => /эхэлсэн цагтай хариу/.test(l)));
  // Холимог: өнгөрсөн 07:00 + ирээдүйн 14:00
  const mixed = setup();
  await say(mixed, 'цаг авъя'); await tap(mixed, '1');
  mutate(mixed, (j) => { j.days[0].slots = [ubSlot(TODAY, '07:00'), ...j.days[0].slots]; });
  await tap(mixed, '1');
  assertFailClosed(mixed, 'холимог');
  // Өнөөдрийн ганц цаг 10:03 (мэдэгдэх хугацаа 0 — UB «≥ одоо» гэж өгсөн); хариу ирэх мөчийг цагийн эхлэлтэй харьцуулна
  const START = Date.parse('2026-12-01T10:03:00+08:00');
  const around = async (offsetMs) => {
    const s = setup({ ub: { minNoticeMin: 0, slotLabels: ['10:03'] } });
    await say(s, 'цаг авъя'); await tap(s, '1');
    s.avail = async (u, real) => { const r = await real(); if (u.searchParams.get('from') === TODAY) s.advance(START + offsetMs - s.clock().getTime()); return r; };
    const m = await tap(s, '1');
    return { s, m };
  };
  // 1 с-ийн өмнө: эхлээгүй ч 5 минутын дотор → өнөөдрийг санал болгохгүй, бусад өдөр хэвээр (ажилтанд шилжихгүй)
  const before = await around(-1000);
  assert.equal(before.s.thread().state, 'bot');
  assert.deepEqual(linkDays(before.m), ['2026-12-02', '2026-12-03', '2026-12-04']);
  // Яг эхлэх мөчид / 1 с-ийн дараа → хариунд эхэлсэн цаг бий → бүхэлд нь итгэхгүй (хүлцэлгүй)
  assertFailClosed((await around(0)).s, 'яг эхлэх мөч');
  assertFailClosed((await around(1000)).s, '1 с-ийн дараа');
  // Хариу 2 минут удаан ирэх хооронд 10:01 эхэлсэн
  const slow = setup({ ub: { minNoticeMin: 0, slotLabels: ['10:01'] } });
  await say(slow, 'цаг авъя'); await tap(slow, '1');
  slow.avail = async (u, real) => { const r = await real(); slow.advance(2 * 60_000); return r; };
  await tap(slow, '1');
  assertFailClosed(slow, 'удаан хариу');
  // Маш удаан (20 мин > MAX_REPLY_AGE_MS): outbound-ийн «хуучирсан» хаалт илгээхгүй — холбоос, өдрийн сонголттой төлөв ҮЛДЭХГҮЙ
  const stale = setup();
  await say(stale, 'цаг авъя'); await tap(stale, '1');
  stale.avail = async (u, real) => { const r = await real(); stale.advance(MAX_REPLY_AGE_MS + 5 * 60_000); return r; };
  const n = stale.sends.length;
  await tap(stale, '1');
  assert.equal(stale.sends.length, n);
  assert.equal(anyLinks(stale), false);
  assert.notEqual(stale.thread().booking?.step, 'day');
  assert.equal(stale.drafts().at(-1).sendReason, 'stale');
  // 5 минутын дотор эхлэх цаг: өнөөдрийн ГАНЦ цаг 10:13, 10:08:09-д шалгав → өнөөдрийг санал болгохгүй
  const lead = setup({ ub: { minNoticeMin: 0, slotLabels: ['10:13'] } });
  await say(lead, 'цаг авъя'); await tap(lead, '1');
  lead.advance(8 * 60_000);
  const m = await tap(lead, '1');
  assert.equal(lead.thread().state, 'bot');
  assert.deepEqual(linkDays(m), ['2026-12-02', '2026-12-03', '2026-12-04']);
  // Шалгалт → илгээлтийн хооронд 60 с өнгөрсөн ч санал болгосон өдөр бүрд илгээх мөчид эхлээгүй цаг байна
  const gap = setup({ ub: { minNoticeMin: 0, slotLabels: ['10:20'] } });
  await say(gap, 'цаг авъя'); await tap(gap, '1');
  gap.metaSend = (input) => {
    if ((input.buttons ?? []).some((b) => b.type === 'web_url')) {
      gap.advance(60_000);
      for (const day of linkDays(input)) assert.ok(Date.parse(`${day}T10:20:00+08:00`) > gap.clock().getTime(), day);
    }
    return { mid: `m_bot_${gap.sends.length}` };
  };
  const g = await tap(gap, '1');
  assert.equal(linkDays(g)[0], TODAY);
  // UB-ийн мэдэгдэх хугацаа / хязгаар эрх мэдэлтэй: 60 мин (анхдагч) → 10:30 санал болгохгүй (UB өгөөгүй), бид дахин шүүхгүй
  const notice = setup({ ub: { slotLabels: ['10:30', '14:00'] } });
  await say(notice, 'цаг авъя'); await tap(notice, '1');
  await tap(notice, '1');
  assert.equal(linkDays(notice.sends.at(-1))[0], TODAY, 'өнөөдрийн 14:00 (UB өгсөн)');
  const todayReq = notice.availReqs().find((r) => r.includes(`from=${TODAY}`));
  assert.ok(todayReq, 'өнөөдрөөс эхэлсэн хүсэлт');
});

test('сул өдөр олдсонгүй → үнэн текст, холбоосгүй, ажилтанд шилжихгүй (дараагийн өдрүүд / ажилтантай ярих)', async () => {
  const s = setup({ ub: { slotLabels: [] } });
  await say(s, 'цаг авъя'); await tap(s, '1');
  const m = await tap(s, '1');
  assert.match(m.text, /онлайнаар захиалах сул цаг олдсонгүй/);
  assert.equal(anyLinks(s), false);
  assert.ok(titles(m).includes('Ажилтантай ярих') && titles(m).includes('Буцах'));
  assert.equal(s.thread().state, 'bot');
  assert.deepEqual(s.thread().booking.options, []);
});

test('зураг энэ горимын урсгалын дунд: эхний удаа сануулга + алхам ДАХИН ШАЛГАСАН сул өдрөөр; хоёр дахь удаа ажилтанд («дуусаагүй» мөртэй, холбоосгүй); дахин шалгалт унавал ажилтанд', async () => {
  const s = setup();
  await toDays(s);
  const reads = s.availReqs().length;
  s.advance(3000);
  await s.post(body([fileItem(s)]));
  const m = s.sends.at(-1);
  assert.ok(m.text.startsWith(F.mediaNotice('7600-0505')), m.text.slice(0, 80));
  assert.match(m.text, /чатаар цаг баригдаагүй/);
  assert.deepEqual(linkDays(m), ['2026-12-01', '2026-12-02', '2026-12-03']);
  assert.ok(s.availReqs().length > reads, 'өдрийг дахин шалгаагүй');
  assert.equal(s.thread().state, 'bot');
  assert.equal(s.thread().booking.media, 1);
  assert.deepEqual(s.drafts().at(-1).flow, { step: 'day', media: true });
  assert.equal(s.sent().site, 4);
  // Нэг дор дараалсан зураг (1 минутын дотор) — дахин хариулахгүй
  const n = s.sends.length;
  s.advance(2000);
  await s.post(body([fileItem(s)]));
  assert.equal(s.sends.length, n);
  // Хоёр дахь удаа → ажилтанд, «дуусаагүй» мөр, холбоосгүй, энэ горимын төлөв арилна
  s.advance(F.MEDIA_BURST_MS + 1000);
  await s.post(body([fileItem(s)]));
  const h = s.sends.at(-1);
  assert.equal(s.thread().state, 'human');
  assert.match(h.text, /Цаг захиалга тань дуусаагүй үлдлээ/);
  assert.equal((h.buttons ?? []).length, 0);
  assert.equal(s.thread().booking ?? null, null);
  assert.equal(s.ub.posts().length, 0);
  // Дахин шалгалт унасан (зургийн дараа) → ажилтанд, сануулгатай, холбоосгүй
  const f = setup();
  await toDays(f);
  const linksBefore = f.sends.length;
  f.avail = async () => json(500, { error: { code: 'INTERNAL' } });
  f.advance(3000);
  await f.post(body([fileItem(f)]));
  const fm = f.sends.at(-1);
  assert.equal(f.thread().state, 'human');
  assert.match(fm.text, /Сул өдрийг одоогоор шалгаж чадсангүй/);
  assert.ok(f.sends.slice(linksBefore).every((x) => !(x.buttons ?? []).some((b) => b.type === 'web_url')));
  // Энэ горимд, гэхдээ урсгалгүй ярианд зураг → хуучнаар ажилтанд («дуусаагүй» мөргүй)
  const plain = setup();
  plain.advance(3000);
  await plain.post(body([fileItem(plain)]));
  assert.equal(plain.thread().state, 'human');
  assert.doesNotMatch(plain.sends.at(-1).text, /дуусаагүй/);
  assert.equal(plain.availReqs().length, 0);
});

// ── Олон мессежтэй багц (нэг webhook) ─────────────────────────────────────

test('багц: эрсдэлтэй бичвэр + сонголт (товч / бичсэн «1»), хоёр дарааллаар → урсгал ахихгүй, ердийн эрсдэлийн замаар ажилтанд; бичвэр алга болохгүй', async () => {
  assert.ok(detectRiskSignals(SYMPTOM).length > 0, 'шалгуурын бичвэр эрсдэлтэй байх ёстой');
  for (const order of ['symptom_first', 'selection_first']) {
    for (const typed of [false, true]) {
      const s = setup();
      await say(s, 'цаг авъя');
      const pick = typed ? ['1'] : ['1', { qr: qr(s, '1') }];
      const out = await batch(s, order === 'symptom_first' ? [[SYMPTOM], pick] : [pick, [SYMPTOM]]);
      const label = `${order} ${typed ? 'бичсэн' : 'товч'}`;
      assert.equal(s.thread().state, 'human', label);
      assert.notEqual(s.thread().booking?.step, 'svc', `${label}: урсгал ахисан`);
      assert.equal(anyLinks(s), false, label);
      assert.ok(out.length <= 1, label);
      // Бичвэр хадгалагдсан, ажилтны ноорог / шилжүүлгийн шалтгаанд харагдана
      assert.ok(s.messages().some((m) => m.role === 'user' && m.text === SYMPTOM), label);
      const d = s.drafts().at(-1);
      assert.equal(d.route, 'handoff', label);
      assert.ok(JSON.stringify(d).includes(SYMPTOM), `${label}: ноорогт бичвэр алга`);
    }
  }
});

test('багц: дохиогүй танихгүй бичвэр + сонголт (товч / бичсэн «1»), хоёр дарааллаар → урсгал ахихгүй, ажилтанд; БҮХ мессеж хариулаагүй хэвээр ажилтанд харагдана', async () => {
  assert.deepEqual(detectRiskSignals(UNKNOWN), []);
  for (const order of ['text_first', 'selection_first']) {
    for (const typed of [false, true]) {
      const s = setup();
      await say(s, 'цаг авъя');
      const tok = s.thread().booking.token;
      const pick = typed ? ['1'] : ['1', { qr: qr(s, '1') }];
      const claudeBefore = s.claudeCalls.length;
      const out = await batch(s, order === 'text_first' ? [[UNKNOWN], pick] : [pick, [UNKNOWN]]);
      const label = `${order} ${typed ? 'бичсэн' : 'товч'}`;
      assert.equal(out.length, 1, label);
      assert.match(out[0].text, /хариуцсан ажилтанд шилжүүллээ/, label);
      assert.deepEqual(out[0].quickReplies ?? [], [], label);
      assert.equal(s.thread().state, 'human', label);
      assert.equal(s.thread().booking ?? null, null, `${label}: урсгал цуцлагдах ёстой (ахихгүй)`);
      assert.equal(anyLinks(s), false, label);
      assert.equal(s.claudeCalls.length, claudeBefore, `${label}: AI хариулах гэж оролдсон`);
      assert.ok(!s.sends.some((m) => /Арьсны үзлэг/.test(m.text)), `${label}: үйлчилгээний жагсаалт руу ахисан (token ${tok})`);
      // Ажилтанд бүтэн агуулга: хоёр мессеж бүтнээрээ хадгалагдсан, ботын мөр юунд ч «хариулаагүй», хариулаагүй сүүлд хоёулаа
      const users = s.messages().filter((m) => m.role === 'user').map((m) => m.text);
      assert.ok(users.includes(UNKNOWN) && users.includes('1'), label);
      const botRow = s.messages().filter((m) => m.role === 'bot').at(-1);
      assert.deepEqual(botRow.readIds, [], `${label}: мөрүүд «хариулсан» болсон`);
      // Өргөн уншилт (дараагийн AI / ажилтны «хариулаагүй» — readIds-тэй мөрийг давна)
      const tail = unansweredUserText(await s.store.recentTurns(HASH, 20), { pastStatus: true });
      assert.ok(tail.includes(UNKNOWN) && /(^|\n)1($|\n)/.test(tail), `${label}: хариулаагүй сүүл: ${tail}`);
      const d = s.drafts().at(-1);
      assert.equal(d.route, 'handoff', label);
      assert.ok(JSON.stringify(d.context ?? []).includes(UNKNOWN), `${label}: ноорогийн контекст`);
    }
  }
});

test('багц: хоёр ӨӨР товч (хоёр дарааллаар) → аль нэгийг нь сонгохгүй, алхмыг дахин асууна; ижил товч давтагдвал нэг сонголт; мессежийн мөчөөр эрэмбэлнэ; давтан хүргэлт нөлөөгүй', async () => {
  for (const order of [['1', '2'], ['2', '1']]) {
    const s = setup();
    await say(s, 'цаг авъя');
    const tok = s.thread().booking.token;
    const out = await batch(s, order.map((n) => [n, { qr: qr(s, n) }]));
    assert.equal(out.length, 1, order.join());
    assert.ok(out[0].text.startsWith(F.NOTICE.siteConflict), out[0].text);
    assert.match(out[0].text, /Ямар төрлийн үйлчилгээнд/);
    const st = s.thread().booking;
    assert.equal(st.step, 'cat', order.join());
    assert.notEqual(st.token, tok, 'шинэ товчнууд');
    assert.equal(s.thread().state, 'bot');
    assert.equal(anyLinks(s), false);
    assert.equal(s.availReqs().length, 0, 'сул цаг уншаагүй');
  }
  // Өдрийн алхамд «Дараагийн өдрүүд» + «Буцах» зэрэг → өдөр / холбоос чимээгүй сонгогдохгүй (алхам дахин, ижил мужаар)
  const d = setup();
  const days = await toDays(d);
  const out = await batch(d, [['Буцах', { qr: qr(d, 'Буцах') }], ['Дараагийн өдрүүд', { qr: qr(d, 'Дараагийн өдрүүд') }]]);
  assert.ok(out[0].text.startsWith(F.NOTICE.siteConflict));
  assert.deepEqual(linkDays(out[0]), linkDays(days));
  // Ижил товч хоёр удаа (өөр mid) → нэг сонголт, нэг хариу
  const dup = setup();
  await say(dup, 'цаг авъя');
  const p = qr(dup, '1');
  const o2 = await batch(dup, [['1', { qr: p }], ['1', { qr: p }]]);
  assert.equal(o2.length, 1);
  assert.equal(dup.thread().booking.step, 'svc');
  // Мессежийн мөчөөр эрэмбэлнэ: webhook-д урвуу дарааллаар ирсэн [товч (хожуу), бичвэр (эрт)] = [бичвэр, товч] → ажилтанд
  const ord = setup();
  await say(ord, 'цаг авъя');
  await batch(ord, [[UNKNOWN], ['1', { qr: qr(ord, '1') }]], { reverse: true });
  assert.equal(ord.thread().state, 'human');
  const users = ord.messages().filter((m) => m.role === 'user').sort((a, b) => a.at - b.at).map((m) => m.text);
  assert.deepEqual(users.slice(-2), [UNKNOWN, '1']);
  // Давтан хүргэлт (ижил mid) — хоёр дахь нь юу ч өөрчлөхгүй
  const re = setup();
  await say(re, 'цаг авъя');
  re.advance(3000);
  const again = body([item(re, '1', { qr: qr(re, '1'), mid: 'm_same_1' })]);
  await re.post(again);
  const n = re.sends.length;
  const st = JSON.stringify(re.thread().booking);
  re.advance(3000);
  await re.post(again);
  assert.equal(re.sends.length, n);
  assert.equal(JSON.stringify(re.thread().booking), st);
});

// ── Хаалт ба төлөв: унтраалттай / хамааралгүй үед юу ч өөрчлөгдөхгүй ─────────

test('анхдагч / унтраалттай / чатын захиалга / туршилтын бус акаунт / сүүдэр / зогсоолт / standby / ажилтных: энэ горимын төлөв, UB уншилт, «site» илгээлт БАЙХГҮЙ', async () => {
  const noSite = (s, label) => {
    assert.equal(s.thread()?.booking?.site, undefined, `${label}: энэ горимын төлөв үүссэн`);
    assert.equal(s.sent().site, undefined, `${label}: «site» илгээгдсэн`);
    assert.equal(anyLinks(s) && s.sends.some((m) => (m.buttons ?? []).some((b) => /ub_service=/.test(b.url ?? ''))), false, `${label}: өдрийн холбоос`);
    assert.equal(s.ub.posts().length, 0, label);
  };
  for (const [label, settings] of [['талбаргүй (анхдагч)', { ...AUTO }], ['off', { ...AUTO, chatBooking: 'off' }], ['туршилтын бус акаунт', { ...SITE_ON, autoAudience: 'all', testThreads: [] }]]) {
    const s = setup({ settings });
    await say(s, 'цаг авъя');
    await say(s, 'Цаг захиалмаар байна');
    noSite(s, label);
    assert.equal(s.availReqs().length, 0, label);
    assert.equal(s.thread().booking ?? null, null, label);
  }
  // Чатын захиалгын горим (test) хуучнаараа: «booking» төрөл, сайтын холбоосгүй
  const t = setup({ settings: TEST_ON });
  await say(t, 'цаг авъя');
  noSite(t, 'test');
  assert.equal(t.sent().booking, 1);
  // Сүүдэр, зогсоолт: юу ч илгээхгүй, UB уншихгүй
  for (const [label, settings] of [['сүүдэр', { ...SITE_ON, mode: 'shadow' }], ['зогсоолт', { ...SITE_ON, killSwitch: true }]]) {
    const s = setup({ settings });
    await say(s, 'цаг авъя');
    assert.equal(s.sends.length, 0, label);
    assert.equal(s.availReqs().length, 0, label);
    assert.equal(s.thread()?.booking ?? null, null, label);
  }
  // standby (яриаг Page Inbox эзэмшиж байна) — алхам явахгүй
  const sb = setup();
  await say(sb, 'цаг авъя', { standby: true });
  noSite(sb, 'standby');
  assert.equal(sb.availReqs().length, 0);
  // Ажилтных ярианд «цаг авъя» / хуучин товч — бот дуугүй, төлөв хөндөгдөхгүй
  const h = setup();
  await say(h, 'цаг авъя');
  const tok = qr(h, '1');
  await say(h, 'Ажилтантай ярих', { qr: HUMAN_QUICK_REPLY.payload });
  assert.equal(h.thread().state, 'human');
  const before = JSON.stringify(h.thread().booking ?? null);
  const n = h.sends.length;
  await say(h, 'цаг авъя');
  await say(h, '1', { qr: tok });
  assert.equal(h.sends.length, n, 'ажилтных ярианд илгээсэн');
  assert.equal(JSON.stringify(h.thread().booking ?? null), before);
  assert.equal(h.availReqs().length, 0);
});

test('зураг энэ горимд, F3 (нэгтгэл 2026-12-20 — PR 88-ийн дүрэм, media()-тэй ижил): сануулгын дараа өөр мессеж (товч) ирвэл 60 с дотор ч дараагийн зураг ажилтанд; цуваа зөвхөн хооронд юу ч ирээгүй үед', async () => {
  const s = setup();
  await toDays(s);
  s.advance(3000);
  await s.post(body([fileItem(s)]));
  assert.ok(s.sends.at(-1).text.startsWith(F.mediaNotice('7600-0505')));
  assert.ok(s.thread().bkMediaAt instanceof Date, 'цуваа нээгдээгүй');
  assert.equal(s.thread().booking.mediaAt ?? null, null, 'хуучин mediaAt бичигдэхгүй');
  // Хооронд товч (урсгал үргэлжилнэ) → цуваа хаагдана
  assert.equal((await tap(s, 'Дараагийн өдрүүд')).buttons.some((b) => b.type === 'web_url'), true);
  assert.equal(s.thread().bkMediaAt ?? null, null);
  assert.deepEqual([s.thread().booking.step, s.thread().booking.media], ['day', 1]);
  // 60 с дотор дахин зураг → хоёр дахь удаа: ажилтанд, «дуусаагүй» мөр, холбоосгүй
  s.advance(2000);
  const before = s.sends.length;
  await s.post(body([fileItem(s)]));
  assert.equal(s.sends.length, before + 1, 'хариугүй өнгөрсөн');
  assert.equal(s.thread().state, 'human');
  assert.match(s.sends.at(-1).text, /Цаг захиалга тань дуусаагүй үлдлээ/);
  assert.equal((s.sends.at(-1).buttons ?? []).length, 0);
  assert.equal(s.ub.posts().length, 0);
});

test('төлбөр хүлээж буй төлөв (чатын захиалгаар эхэлсэн) энэ горимд ХӨНДӨГДӨХГҮЙ: товч, «цаг авъя», зураг, ажилтанд шилжилт; горимыг буцаахад төлбөрийн хариу хэвээр', async () => {
  const s = setup({ settings: TEST_ON });
  await say(s, 'Цаг захиалмаар байна');
  await tap(s, '1'); await tap(s, '1'); await tap(s, '12/01 Мя'); await tap(s, '14:00');
  await say(s, NAME);
  const m7 = await say(s, PHONE);
  assert.match(m7.text, /^Цаг түр хадгалагдлаа/);
  const ref = s.records()[0].id.slice(3);
  const pay = JSON.stringify(s.thread().booking);
  assert.equal(s.thread().booking.step, 'pay');
  s.settings(SITE_ON);
  const ubBefore = s.ubReqs.length;
  const availBefore = s.availReqs().length;
  // (а) «Төлбөр шалгах» товч — энэ горимд шалгахгүй (UB уншихгүй), төлөв ижил
  await say(s, 'Төлбөр шалгах', { qr: `BK:pay:${ref}` });
  assert.equal(JSON.stringify(s.thread().booking), pay);
  assert.equal(s.ubReqs.slice(ubBefore).filter((r) => r.includes('/bookings')).length, 0);
  // (б) «цаг авъя» / AI «цаг захиалах» — шинэ урсгал эхлүүлж төлөвийг дарахгүй
  await say(s, 'цаг авъя');
  s.claude = () => claudeOk();
  await say(s, 'Өөр цаг захиалмаар байна');
  assert.equal(JSON.stringify(s.thread().booking), pay);
  assert.equal(s.sent().site, undefined);
  assert.equal(s.availReqs().length, availBefore, 'горим солигдсоны дараа сул цаг уншсан');
  // (в) «Ажилтантай ярих» → ажилтных; төлөв хэвээр (cancelFields — идэвхтэй төлбөр); «төлчихлөө» → энэ горимд бот дуугүй
  await say(s, 'Ажилтантай ярих', { qr: HUMAN_QUICK_REPLY.payload });
  assert.equal(s.thread().state, 'human');
  assert.equal(JSON.stringify(s.thread().booking), pay);
  const n = s.sends.length;
  await say(s, 'Төлчихлөө');
  await say(s, 'Төлбөр шалгах', { qr: `BK:pay:${ref}` });
  assert.equal(s.sends.length, n, 'site_test горимд төлбөрийн үл хамаарах зам нээгдэх ёсгүй');
  assert.equal(JSON.stringify(s.thread().booking), pay);
  // (г) Горимыг чатын захиалга руу буцаахад төлбөрийн үл хамаарах зам өмнөхөөрөө ажиллана (өөрчлөгдөөгүй)
  s.settings(TEST_ON);
  const back = await say(s, 'Төлбөр шалгах', { qr: `BK:pay:${ref}` });
  assert.ok(back, 'test горимд төлбөрийн төлөв хариулах ёстой');
  assert.equal(s.sent().pay, 1);
});

test('төлбөр хүлээж буй төлөвтэй ярианд site_test = «унтраалттай» (off): ижил хариу, ижил төлөв, ижил UB уншилт — энэ горим төлбөрийн замыг өөрчлөхгүй', async () => {
  const run = async (after) => {
    const s = setup({ settings: TEST_ON });
    await say(s, 'Цаг захиалмаар байна');
    await tap(s, '1'); await tap(s, '1'); await tap(s, '12/01 Мя'); await tap(s, '14:00');
    await say(s, NAME);
    await say(s, PHONE);
    const ref = s.records()[0].id.slice(3);
    s.settings(after);
    const before = JSON.stringify(s.thread().booking);
    const from = s.sends.length;
    const ubFrom = s.ubReqs.length;
    await say(s, 'Төлбөр шалгах', { qr: `BK:pay:${ref}` });
    await say(s, 'цаг авъя');
    await say(s, 'Төлчихлөө');
    s.advance(3000);
    await s.post(body([fileItem(s)]));
    s.advance(F.MEDIA_BURST_MS + 1000);
    await s.post(body([fileItem(s)]));
    await say(s, 'Ажилтантай ярих', { qr: HUMAN_QUICK_REPLY.payload });
    await say(s, 'Төлчихлөө');
    await say(s, 'Төлбөр шалгах', { qr: `BK:pay:${ref}` });
    // Санамсаргүй id-гүй (flowId, ref, token — ярилцлага бүрд өөр); төлөв горим солигдохоос өмнөхтэй ижил эсэхийг тусад нь
    const { flowId, token, ref: r2, ...booking } = s.thread().booking ?? {};
    assert.ok(flowId && token && r2 === ref, 'төлбөрийн төлөвийн id');
    return {
      sends: s.sends.slice(from).map((m) => [m.text, (m.buttons ?? []).map((b) => b.type), (m.quickReplies ?? []).map((q) => q.title)]),
      state: s.thread().state, booking, sameState: JSON.stringify(s.thread().booking) === before, sent: s.sent(), ub: s.ubReqs.slice(ubFrom),
      reasons: s.drafts().map((d) => [d.route, d.reasons, d.sendStatus, d.sendReason ?? null]),
    };
  };
  const site = await run(SITE_ON);
  const off = await run({ ...AUTO, chatBooking: 'off' });
  assert.deepEqual(site, off);
  assert.equal(site.booking.step, 'pay', 'төлбөр хүлээж буй төлөв хэвээр');
  assert.equal(site.sameState, true, 'төлбөрийн төлөв өөрчлөгдсөн');
  assert.ok(!site.sends.some(([, , qrs]) => qrs.includes('Цаг захиалах')), 'мухардах «Цаг захиалах» товч');
  assert.equal(site.ub.length, 0, 'горим солигдсоны дараа UB уншаагүй');
  assert.equal(site.sent.site, undefined);
});

test('чатын захиалгын нэр / утасны алхмын дунд горим солигдсон: «унтраалттай» үеийнхтэй ИЖИЛ (AI → ажилтанд, нууцлалын цонх 30 мин); нэр, дугаар хадгалалт / AI руу явахгүй; UB-д захиалга үүсэхгүй', async () => {
  const toNameStep = async (s) => {
    await say(s, 'Цаг захиалмаар байна');
    await tap(s, '1'); await tap(s, '1'); await tap(s, '12/01 Мя');
    const m = await tap(s, '14:00');
    assert.equal(s.thread().booking.step, 'name');
    return (m.quickReplies ?? []).find((q) => /^BK:/.test(q.payload ?? ''))?.payload;
  };
  const run = async (after) => {
    const s = setup({ settings: TEST_ON });
    const staleTok = await toNameStep(s);
    s.settings(after);
    s.claude = () => claudeOk({ intent: 'other', reply: 'Ойлголоо.' });
    await say(s, NAME);
    await say(s, PHONE);
    await say(s, `Утас ${PHONE}`);
    const n = s.sends.length;
    await say(s, 'Буцах', { qr: staleTok });
    return { s, staleTok, silentTap: s.sends.length === n };
  };
  const site = await run(SITE_ON);
  const off = await run({ ...AUTO, chatBooking: 'off' });
  for (const [label, { s, silentTap }] of [['site_test', site], ['off', off]]) {
    assert.equal(s.ub.posts().length, 0, label);
    const dump = s.dump();
    assert.ok(!dump.includes(NAME) && !dump.includes(PHONE), `${label}: нэр / дугаар хадгалагдсан`);
    assert.ok(!JSON.stringify(s.claudeCalls).includes(NAME) && !JSON.stringify(s.claudeCalls).includes(PHONE), `${label}: AI руу явсан`);
    assert.equal(s.thread().state, 'human', label);
    assert.ok(silentTap, `${label}: ажилтных ярианд хуучин товч хариулсан`);
    assert.equal(s.sent().site, undefined, label);
  }
  // Хоёр горимд ярианы төлөв ижил (захиалгын төлөв, нууцлалын цонх, ажилтанд шилжсэн шалтгаан)
  const pick = (s) => ({ state: s.thread().state, booking: s.thread().booking ?? null, maskUntil: s.thread().bkMaskUntil?.getTime() ?? null, reasons: s.drafts().map((d) => d.reasons), stored: s.messages().filter((m) => m.role === 'user').map((m) => m.text) });
  assert.deepEqual(pick(site.s), pick(off.s));
  assert.ok(pick(site.s).maskUntil > T0, 'нууцлалын цонх алга');
});

test('чатын захиалгын нэрийн алхмын хуучин товч энэ горимд → «хугацаа дууссан» + энэ горимын шинэ урсгал; нууцлалын цонх үргэлжилнэ (дараа бичсэн дугаар, нэр нууцлагдана); 30 минутын дараа энгийн', async () => {
  const s = setup({ settings: TEST_ON });
  await say(s, 'Цаг захиалмаар байна');
  await tap(s, '1'); await tap(s, '1'); await tap(s, '12/01 Мя');
  const nameStep = await tap(s, '14:00');
  const staleTok = (nameStep.quickReplies ?? []).find((q) => /^BK:/.test(q.payload ?? ''))?.payload;
  assert.ok(staleTok, 'нэрийн алхмын товч');
  s.settings(SITE_ON);
  const m = await say(s, 'Буцах', { qr: staleTok });
  assert.ok(m.text.startsWith(F.NOTICE.expired), m.text.slice(0, 80));
  assert.match(m.text, /Ямар төрлийн үйлчилгээнд/);
  assert.equal(s.thread().booking.site, true);
  assert.equal(s.thread().booking.step, 'cat');
  const until = s.thread().bkMaskUntil?.getTime();
  assert.ok(until > s.clock().getTime() && until <= T0 + 60_000 + F.FLOW_IDLE_MS, 'нууцлалын цонх үргэлжлээгүй');
  // Цонхны дотор: дугаар → «[утас]», нэр → «[нэр]» (AI-д ч)
  s.claude = () => claudeOk({ intent: 'other', reply: 'Ойлголоо.' });
  await say(s, `Утас ${PHONE}`);
  await say(s, NAME);
  assert.ok(!s.dump().includes(PHONE) && !s.dump().includes(NAME));
  assert.ok(!JSON.stringify(s.claudeCalls).includes(PHONE) && !JSON.stringify(s.claudeCalls).includes(NAME));
  assert.equal(s.ub.posts().length, 0);
  // Цонх дууссаны дараа шинэ ярианд хуучин дүрэм (маскгүй — энэ горим нууцлалын хугацааг сунгахгүй)
  const t = setup({ settings: TEST_ON });
  await say(t, 'Цаг захиалмаар байна');
  await tap(t, '1'); await tap(t, '1'); await tap(t, '12/01 Мя');
  const ns = await tap(t, '14:00');
  t.settings(SITE_ON);
  await say(t, 'Буцах', { qr: (ns.quickReplies ?? []).find((q) => /^BK:/.test(q.payload ?? '')).payload });
  const u = t.thread().bkMaskUntil.getTime();
  t.advance(u - t.clock().getTime() + 1000);
  t.claude = () => claudeOk({ intent: 'other', reply: 'Ойлголоо.' });
  await say(t, NAME);
  assert.ok(t.messages().some((x) => x.role === 'user' && x.text === NAME), 'цонх дууссаны дараа ч нууцалсан (хугацаа сунгасан)');
});

test('горим солигдсоны дараа чатын захиалгын нэр / утасны алхмын төлөв + энэ горимын төгсгөл / шилжүүлэлт / шинэ урсгал — илгээлт хаагдсан (ажилтан хариулсан — late gate, өдрийн таг) эсвэл Meta алдсан (алдаа, thread_owned): нууцлалын цонх хэвээр, төлөв зөвхөн хүлээгдсэнээр өөрчлөгдөнө', async () => {
  // Ажилтны echo «AI бодож байх хооронд» ирсэн (pending; хэрэглэгчийн мессежээс 25 с хойш — автомат хариу биш)
  const staffEcho = (s) => s.store.createEvent({ pageId: PAGE, psid: PSID, kind: 'echo', mid: `m_staff_${++seq}`, eventKey: `m_staff_${seq}`, eventTime: new Date(s.clock().getTime() - 5000), payload: { text: 'Сайн байна уу, ажилтан байна', app_id: PAGE_INBOX_APP_ID } }, HASH);
  const blocks = {
    none: () => {},
    late_staff: (s) => { s.beforeSend = async () => { s.beforeSend = null; await staffEcho(s); }; },
    day_cap: (s) => { s.beforeSend = async () => { s.beforeSend = null; s.fake.seed(`messenger_usage/${TODAY}`, { day: TODAY, sendClaims: DAILY_SEND_MAX }, encodeFields); }; },
    meta_error: (s) => { s.metaSend = () => { throw new MetaApiError('unknown', 500, 1, null, 'synthetic'); }; },
    thread_owned: (s) => { s.metaSend = () => { throw new MetaApiError('thread_owned', 400, 10, 2018300, 'synthetic'); }; },
  };
  const AGO = 30_000;
  // Мессеж AGO-ийн өмнө ирсэн (өмнөх хариулсан мессежээс ХОЙШ — «хуучирсан» биш): ажилтны echo түүнээс 25 с хойш
  const post1 = async (s, text, qrPayload) => { s.advance(AGO + 5000); await s.post(body([item(s, text, { qr: qrPayload, ts: s.clock().getTime() - AGO })])); };
  const scenarios = {
    // Хуучин урсгалын «Болих» → siteEnd (цуцлалт)
    cancel: { step: 'name', run: (s, tok) => post1(s, 'Болих', `BK:${tok}:x`) },
    // Хуучин товч + танихгүй бичвэр нэг багцад → siteEnd (ажилтанд, бүгд уншаагүй)
    mixed: { step: 'phone', run: async (s, tok) => {
      s.advance(AGO + 5000);
      const t0 = s.clock().getTime() - AGO;
      await s.post(body([item(s, UNKNOWN, { ts: t0 }), item(s, 'Буцах', { qr: `BK:${tok}:b`, ts: t0 + 500 })]));
    } },
    // Хуучин товч, UB унасан → siteFail (ажилтанд). UB-ийн кэш (5 мин) дууссаны дараа
    fail: { step: 'name', run: async (s, tok) => {
      s.advance(6 * 60_000);
      s.ubHook = async (u) => (u.pathname.endsWith('/services') ? json(500, { error: { code: 'INTERNAL' } }) : null);
      await post1(s, 'Буцах', `BK:${tok}:b`);
    } },
    // Хуучин товч → энэ горимын шинэ урсгал (carryMask): хариу явахгүй бол шинэ төлөв бичигдэхгүй
    carry: { step: 'name', run: (s, tok) => post1(s, 'Буцах', `BK:${tok}:b`) },
  };
  for (const [sname, sc] of Object.entries(scenarios)) {
    for (const [bname, block] of Object.entries(blocks)) {
      const label = `${sname}/${bname}`;
      const s = setup({ settings: TEST_ON });
      await say(s, 'Цаг захиалмаар байна');
      await tap(s, '1'); await tap(s, '1'); await tap(s, '12/01 Мя'); await tap(s, '14:00');
      if (sc.step === 'phone') await say(s, NAME);
      const legacy = s.thread().booking;
      assert.equal(legacy.step, sc.step, label);
      s.settings(SITE_ON);
      s.claude = () => claudeOk({ intent: 'other', reply: 'Ойлголоо.' });
      const sendsBefore = s.sends.length;
      block(s);
      await sc.run(s, legacy.token);
      const th = s.thread();
      const t = s.clock().getTime();
      // Хүрсэн эсэх — ноорогийн илгээлтийн төлөв (хуурамч Meta алдаа шидэхээсээ өмнө оролдлогыг тэмдэглэдэг)
      const draft = s.drafts().at(-1);
      const delivered = bname === 'none';
      assert.equal(draft.sendStatus === 'sent', delivered, `${label}: илгээлт (${JSON.stringify([draft.route, draft.reasons, draft.sendStatus, draft.sendReason])})`);
      if (bname === 'late_staff') assert.equal(draft.sendReason, 'human_active', label);
      if (bname === 'day_cap') assert.equal(draft.sendReason, 'day_cap', label);
      if (bname === 'meta_error' || bname === 'thread_owned') assert.equal(draft.sendStatus, 'failed', label);
      if (bname === 'late_staff' || bname === 'day_cap') assert.equal(s.sends.length, sendsBefore, `${label}: Meta руу оролдсон`);
      // Нууцлалын цонх ҮРГЭЛЖ (илгээлтээс үл хамааран)
      assert.ok(th.bkMaskUntil instanceof Date && th.bkMaskUntil.getTime() > t, `${label}: нууцлалын цонх алга (${th.bkMaskUntil})`);
      assert.ok(th.bkMaskUntil.getTime() <= t + F.FLOW_IDLE_MS, label);
      // Төлөв
      const human = th.state === 'human';
      if (sname === 'cancel') {
        assert.equal(th.booking ?? null, null, `${label}: цуцалсан урсгал (үйлчлүүлэгчийн хүсэлт) — мессеж хүрээгүй ч арилна`);
        assert.equal(human, bname === 'late_staff' || bname === 'thread_owned', `${label}: ярианы төлөв ${th.state}`);
      } else if (sname === 'mixed' || sname === 'fail') {
        assert.equal(th.booking ?? null, null, label);
        assert.ok(human, `${label}: ажилтанд шилжих ёстой (мэдэгдэл хүрээгүй ч — handing)`);
      } else {
        // carry: хариу явсан бол энэ горимын шинэ төлөв; эс бөгөөс шинэ төлөв БИЧИГДЭХГҮЙ — хуучин төлөв хэвээр (ажилтан аваагүй бол)
        if (delivered) {
          assert.equal(th.booking.site, true, label);
        } else if (bname === 'late_staff') {
          assert.ok(human, label);
          assert.equal(th.booking ?? null, null, `${label}: ажилтан авсан — cancelFields`);
        } else {
          assert.deepEqual(th.booking, legacy, `${label}: хуучин төлөв алдагдсан / өөрчлөгдсөн`);
          assert.equal(human, bname === 'thread_owned', label);
        }
      }
      // Бичвэр алга болоогүй: хадгалагдсан; хариу хүрээгүй бол «хариулаагүй» хэвээр (ажилтан Page Inbox-оос хариулсан late_staff-д
      // ажилтны мөр араас нь орсон — тэр ажилтан бүх яриаг харсан)
      if (sname === 'mixed') assert.ok(s.messages().some((m) => m.role === 'user' && m.text === UNKNOWN), `${label}: бичвэр хадгалагдаагүй`);
      if (sname === 'mixed' && !delivered && bname !== 'late_staff') {
        const tail = unansweredUserText(await s.store.recentTurns(HASH, 30), { pastStatus: true });
        assert.ok(tail.includes(UNKNOWN), `${label}: хариулаагүй сүүл: ${tail}`);
      }
      assert.equal(s.ub.posts().length, 0, label);
      assert.equal(s.records().length, 0, label);
      assert.ok(!s.sends.slice(sendsBefore).some((m) => (m.buttons ?? []).some((b) => /ub_service=/.test(b.url ?? ''))), label);
      // Дараа нь (цонхны дотор) бичсэн нэр, дугаар — хадгалалт / AI-д нууцлагдана
      s.metaSend = null;
      s.beforeSend = null;
      s.ubHook = null;
      s.advance(60_000);
      await say(s, `Утас ${PHONE}`);
      await say(s, NAME);
      const dump = s.dump();
      assert.ok(!dump.includes(PHONE) && !dump.includes(NAME), `${label}: нэр / дугаар хадгалагдсан`);
      assert.ok(!JSON.stringify(s.claudeCalls).includes(PHONE) && !JSON.stringify(s.claudeCalls).includes(NAME), `${label}: AI руу явсан`);
      // Хяналт (шалгалт мэдрэмжтэй эсэх): дугаарыг webhook-ийн ерөнхий шүүлтүүр ҮРГЭЛЖ нуудаг тул нэр л цонхноос хамаарна — урсгалын
      // төлөвгүй ярианд цонх дууссаны дараа бичсэн нэр хадгалагдана (дээрх нууцлал = цонх)
      if ((s.thread().booking ?? null) === null) {
        s.advance(F.FLOW_IDLE_MS);
        await say(s, NAME);
        assert.ok(s.messages().some((m) => m.role === 'user' && m.text === NAME), `${label}: цонх дууссан ч нууцалсан (хяналт)`);
      }
    }
  }
});

test('хугацаа: энэ горимын төлөв 30 мин идэвхгүй бол дуусна (хуучин товч → «хугацаа дууссан» + шинэ урсгал); bkExpireAt-тай', async () => {
  const s = setup();
  await say(s, 'цаг авъя');
  const tok = qr(s, '1');
  const exp = s.thread().bkExpireAt.getTime();
  assert.equal(exp, s.thread().booking.updatedAt.getTime() + F.FLOW_IDLE_MS);
  s.advance(F.FLOW_IDLE_MS + 60_000);
  const m = await say(s, '1', { qr: tok });
  assert.ok(m.text.startsWith(F.NOTICE.expired));
  assert.equal(s.thread().booking.step, 'cat');
  assert.equal(s.availReqs().length, 0);
});

test('site flow price reply states chat did not confirm a time', async () => {
  const s = setup();
  await say(s, 'Цаг авъя');
  assert.equal(s.thread().booking.site, true);
  s.claude = () => claudeOk({ intent: 'price', source_ids: [`service:${CATALOG.services[0].id}`], reply: 'Арьсны үзлэгийн үнэ 50,000₮.' });
  const price = await say(s, 'Үнэ хэд вэ?');
  assert.match(price.text, /Чатаар цаг баталгаажаагүй/);
  assert.deepEqual(price.quickReplies, [{ ...F.RESUME_QR }, { ...HUMAN_QUICK_REPLY }]);
  assert.equal(s.thread().booking.site, true);
  assert.equal(s.records().length, 0);
});

test('латин холимог «цаг авъя» (нэгтгэл 2026-12-20, policy.js decideReplyWithCatalog `flowOnly`): энэ горимд ЗӨВХӨН урсгалын (кодын) алхам «site» төрлөөр — AI-ийн текст биш, чатын захиалга биш, UB-д POST алга; унтраалттай бол ажилтанд; сүүдэрт юу ч илгээхгүй', async () => {
  const LT = { id: 'ub-bbbbbbbb', c: 'laser', n: 'Laser Toning', d: 'Пигментийн лазер', t: '60 мин', p: '₮15,000', ub: [SVC.laser] };
  const catalog = { services: [...CATALOG.services, LT], packages: [] };
  const AI_TEXT = 'Laser Toning-д цаг захиалъя. Өвдөлтгүй, нэг удаад л арилна.';
  const ai = () => claudeOk({ source_ids: ['service:ub-bbbbbbbb'], reply: AI_TEXT });
  const s = setup({ catalog });
  s.claude = ai;
  const m = await say(s, 'Laser Toning-д цаг авъя');
  assert.ok(m.text.endsWith('“Лазер эмчилгээ” үйлчилгээнд цаг захиалах уу?') && !m.text.includes('Өвдөлтгүй') && !/https?:/.test(m.text), m.text);
  assert.deepEqual(titles(m).slice(0, 3), ['Тийм', 'Өөр үйлчилгээ', 'Болих']);
  assert.deepEqual(s.sent(), { site: 1 });
  const [d] = s.drafts();
  assert.deepEqual([d.route, d.flowStart, d.scriptFlow, d.reasons, d.reply, d.wouldSend.includes(AI_TEXT)], ['auto_candidate', true, true, ['booking_flow'], AI_TEXT, false]);
  assert.deepEqual([s.thread().state, s.thread().booking.site, s.thread().booking.step], ['bot', true, 'confirmSvc']);
  const days = await tap(s, 'Тийм');
  assert.ok(linkDays(days).length > 0, days.text);
  for (const b of days.buttons.filter((x) => x.type === 'web_url')) assert.equal(b.url, bookingDayUrl(SVC.laser, new URL(b.url).searchParams.get('day')));
  assert.deepEqual(s.sent(), { site: 2 });
  assert.deepEqual([s.ub.posts().length, s.records().length], [0, 0]);
  // «Чатаар цаг захиалах» унтраалттай: урсгал эхлэхгүй → ажилтанд (AI-ийн текст, холбоос биш)
  const off = setup({ catalog, settings: AUTO });
  off.claude = ai;
  const h = await say(off, 'Laser Toning-д цаг авъя');
  assert.ok(!h.text.includes('Өвдөлтгүй') && !/https?:/.test(h.text), h.text);
  assert.deepEqual([off.thread().state, off.thread().booking ?? null, off.drafts()[0].route, off.drafts()[0].scriptFlow ?? null], ['human', null, 'handoff', null]);
  assert.ok(off.drafts()[0].reasons.includes('foreign_script'));
  // Сүүдэр: юу ч илгээхгүй, урсгал эхлэхгүй (ноорог AI-ийн хариугаар — үнэлгээ хуучнаар)
  const sh = setup({ catalog, settings: { ...SITE_ON, mode: 'shadow' } });
  sh.claude = ai;
  assert.equal(await say(sh, 'Laser Toning-д цаг авъя'), undefined);
  assert.deepEqual([sh.sent(), sh.thread()?.booking ?? null, sh.drafts()[0].scriptFlow ?? null], [{}, null, null]);
});
