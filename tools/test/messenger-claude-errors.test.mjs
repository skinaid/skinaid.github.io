// Messenger AI — Claude (Anthropic API)-ийн алдааны ШАЛТГААН admin-д харагдана (2026-11-30-ны «api_400 / кредит дууссан»
// тохиолдол): ангилал (claude-errors.js) → ai_runs / lastError / автомат зогсолт → admin-ий тайлбар; Anthropic-ийн алдааны
// мессеж Firestore, admin-ий хариунд ХЭЗЭЭ Ч орохгүй. Мөн өдрийн cron-ын пэйжийн token шалгалт (`GET /me?fields=id`).
// Firestore = санах ойн хуурамч REST, Claude = хуурамч SDK клиент, Meta = хуурамч fetch. Сүлжээгүй, жинхэнэ API дуудахгүй.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createFakeFirestore } from './_fake-firestore.mjs';
import { createFirestore, encodeFields } from '../../api/_lib/firestore.js';
import { createStore } from '../../api/_lib/store.js';
import { createKnowledge } from '../../api/_lib/knowledge.js';
import { createAgent, isRetryable as agentIsRetryable } from '../../api/_lib/agent.js';
import { createClaudeCaller, MESSENGER_MODEL } from '../../api/_lib/claude.js';
import { CLAUDE_ERROR_REASONS, claudeErrorReason, codeKey, errorKeys, isClaudeCode, isRetryable, reasonKey } from '../../api/_lib/claude-errors.js';
import { CRISIS, CRISIS_REASONS, createCrisisGuard } from '../../api/_lib/crisis.js';
import { ADMIN_ORIGIN, createAdminHandler } from '../../api/_lib/admin-api.js';
import { createCronHandler } from '../../api/_lib/cron.js';
import { checkPageToken, createMetaClient, GRAPH_BASE, MetaApiError, PAGE_TOKEN_STATES } from '../../api/_lib/social/meta-client.js';
import * as A from '../../admin/messenger-lib.js';

const NOW = new Date('2026-11-30T05:12:00Z');   // УБ 13:12
const HASH = 'a'.repeat(64);
const PAGE = '104729382716453';
const ENV = { ANTHROPIC_API_KEY: 'sk-ant-test-not-real', CRON_SECRET: 'cron-secret-test-0123456789' };
const SITE = { hours: 'Өдөр бүр 09:00-19:00', phone: '7600-0505', bookingEnabled: true };
const CATALOG = { services: [{ id: 'exam-1', c: 'exam', n: 'Арьсны үзлэг, оношлогоо', d: 'Цогц оношлогоо', t: '1 цаг', p: '₮50,000' }], packages: [] };
/** Алдааны мессежид давтагдсан «үйлчлүүлэгчийн текст» — хаана ч хадгалагдах ёсгүй */
const MARK = 'Ботокс хэд вэ 99112233';
const CREDIT_MSG = `Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits. Echo: ${MARK}`;

/** SDK-ийн APIError хэлбэр: `status` + `error` = хариуны бие ({ type: 'error', error: { type, message, details? } }) */
const apiError = (status, type, message, details) => Object.assign(new Error(`${status} ${message}`), {
  name: 'APIError', status,
  error: { type: 'error', error: { type, message, ...(details ? { details } : {}) }, request_id: 'req_test' },
});
const CASES = [
  ['credit_low', apiError(400, 'invalid_request_error', CREDIT_MSG)],
  ['spend_limit', apiError(400, 'invalid_request_error', 'You have reached your specified API usage limits. You will regain access on 2026-12-01 at 00:00 UTC.')],
  ['spend_limit', apiError(400, 'invalid_request_error', 'You have reached your specified workspace API usage limits. You will regain access on 2026-12-01 at 00:00 UTC.')],
  ['spend_cap', apiError(429, 'rate_limit_error', "You have reached your API usage limits: your organization has crossed its monthly API usage threshold, set based on your organization's API tier. You will regain access on 2026-12-01 at 00:00 UTC.", { error_code: 'enforced_spend_limit_reached' })],
  ['spend_cap', apiError(429, 'rate_limit_error', 'x', { error_code: 'enforced_spend_limit_reached' })],
  ['org_disabled', apiError(400, 'invalid_request_error', 'This organization has been disabled.')],
  ['org_disabled', apiError(403, 'permission_error', 'x', { error_code: 'organization_on_hold' })],
  ['beta_header', apiError(400, 'invalid_request_error', 'Unexpected value(s) `server-side-fallback-2026-07-01` for the `anthropic-beta` header.')],
  ['auth', apiError(401, 'authentication_error', 'invalid x-api-key')],
  ['billing', apiError(402, 'billing_error', 'Payment required')],
  ['permission', apiError(403, 'permission_error', 'Your API key does not have permission to use the specified resource.')],
  ['model', apiError(404, 'not_found_error', 'model: claude-opus-5-5')],
  ['too_large', apiError(413, 'request_too_large', 'Request exceeds the maximum allowed number of bytes.')],
  ['bad_request', apiError(400, 'invalid_request_error', 'messages: roles must alternate between "user" and "assistant"')],
  ['temporary', apiError(429, 'rate_limit_error', 'This request would exceed your organization rate limit of 4,000 requests per minute')],
  ['temporary', apiError(429, 'rate_limit_error', 'ramp', { error_code: 'ramp_limit_exceeded' })],
  ['temporary', apiError(529, 'overloaded_error', 'Overloaded')],
  ['temporary', apiError(500, 'api_error', 'Internal server error')],
  ['temporary', Object.assign(new Error('Request timed out.'), { name: 'APIConnectionTimeoutError' })],
  ['temporary', new Error('fetch failed')],
  ['other', apiError(422, 'unprocessable_entity', 'x')],
];
/** Хуурамч SDK клиент: `client.beta.messages.create` алдаа шиднэ / хариу буцаана */
const fakeClient = (next) => ({ beta: { messages: { create: async () => { const r = next(); if (r instanceof Error) throw r; return r; } } } });
const okMessage = () => ({
  stop_reason: 'end_turn', model: MESSENGER_MODEL, usage: { input_tokens: 100, output_tokens: 50 },
  content: [{ type: 'text', text: JSON.stringify({ intent: 'greeting', confidence: 0.95, needs_human: false, reply: 'Сайн байна уу! Танд юугаар туслах вэ?', source_ids: [], quick_replies: [], reason: 'Мэндчилгээ' }) }],
});
const allDocsJson = (fake) => JSON.stringify(fake.list('').map((p) => fake.read(p)));

/** Агент + хямралын шалгагч + admin handler — ЖИНХЭНЭ createClaudeCaller, хуурамч SDK клиенттэй */
function setup({ next, settings = { mode: 'shadow', killSwitch: false, monthlyRunCap: 3000, monthlyCostCapUsd: 50, updatedBy: 'hello@skinaid.mn', updatedAt: new Date(NOW.getTime() - 48 * 3600_000), lastAuditId: 'a_x' } } = {}) {
  const fake = createFakeFirestore();
  const clock = () => NOW;
  const fs = createFirestore({ projectId: 'skinaid-mn', getAccessToken: async () => 'tok', fetchImpl: fake.fetchImpl });
  const store = createStore(fs, { now: clock });
  fake.seed('messenger_settings/main', settings, encodeFields);
  fake.seed('settings/site', SITE, encodeFields);
  fake.seed('settings/catalog', CATALOG, encodeFields);
  const logs = [];
  const log = (m) => logs.push(m);
  const state = { next: next ?? (() => okMessage()), calls: 0 };
  const callClaude = createClaudeCaller({ client: fakeClient(() => { state.calls++; return state.next(); }), log });
  const knowledge = createKnowledge(store, { now: () => NOW.getTime() });
  const guard = createCrisisGuard({ store, now: clock, log });
  const agent = createAgent({ store, knowledge, callClaude, env: ENV, now: clock, log, guard });
  const handler = createAdminHandler({
    getRuntime: () => ({ store, knowledge, agent, guard }), env: ENV, now: clock, log, warmupMs: 5,
    verifyIdToken: async () => ({ email: 'hello@skinaid.mn', uid: 'u' }),
  });
  const call = (body) => handler(new Request('https://www.skinaid.mn/api/admin', {
    method: 'POST', body: JSON.stringify(body), headers: { origin: ADMIN_ORIGIN, 'content-type': 'application/json', authorization: 'Bearer good' },
  }));
  const reply = (i) => agent.replyDraft({ psidHash: HASH, replyToEventId: `e_${String(i).padStart(40, '0')}`, thread: {} });
  return { fake, store, agent, guard, logs, state, call, reply };
}

// ── Ангилал ───────────────────────────────────────────────────────────────

test('ангилал: SDK-ийн алдаа бүр тогтмол түлхүүрт; түлхүүр бүр дор хаяж нэг жишээтэй; мессеж биш ТҮЛХҮҮР л буцна', async () => {
  const seen = new Set();
  for (const [want, e] of CASES) {
    const logs = [];
    const r = await createClaudeCaller({ client: fakeClient(() => e), log: (m) => logs.push(m) })({ system: [], user: 'x' });
    assert.equal(r.status, 'error');
    assert.equal(r.reason, want, `${e.status ?? e.name}: ${e.message.slice(0, 60)}`);
    assert.ok(CLAUDE_ERROR_REASONS.includes(r.reason));
    assert.deepEqual(Object.keys(r).sort(), ['code', 'model', 'reason', 'status', 'usage'], 'алдааны мессеж / detail талбар алга');
    assert.ok(!JSON.stringify(r).includes('credit balance') && !JSON.stringify(r).includes(MARK));
    assert.equal(logs.length, 1, 'Vercel-ийн лог мөр хэвээр (нэг мөр)');
    assert.match(logs[0], /^\[messenger\] Claude алдаа (?:api_\d{3}|timeout|network): /);
    seen.add(r.reason);
  }
  assert.deepEqual([...seen].sort(), [...CLAUDE_ERROR_REASONS].sort(), 'жагсаалтын түлхүүр бүр шалгагдсан');
  // Бүтэцлэгдсэн код мессежээс давуу; `e.message` (SDK-ийн нийлмэл мөр) ашиглагдахгүй — зөвхөн хариуны бие
  assert.equal(claudeErrorReason(Object.assign(new Error('Your credit balance is too low'), { status: 400 }), 'api_400'), 'bad_request');
  assert.equal(claudeErrorReason(apiError(400, 'invalid_request_error', 'x', { error_code: 'enforced_spend_limit_reached' }), 'api_400'), 'spend_cap');
  // SDK-ийн `error` нь биеийн дотор тал ({ type, message }) байсан ч, `.type` талбараар ч ажиллана
  assert.equal(claudeErrorReason({ status: 400, error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } }, 'api_400'), 'credit_low');
  assert.equal(claudeErrorReason({ type: 'authentication_error' }, 'api_401'), 'auth');
  for (const junk of [null, undefined, 'x', 42, {}, { error: 'str' }, { error: { error: null } }]) assert.equal(claudeErrorReason(junk, 'weird'), 'other');
  // max_tokens (алдаа биш, таслагдсан хариу) — `other`, кодоороо харагдана
  const cut = await createClaudeCaller({ client: fakeClient(() => ({ stop_reason: 'max_tokens', model: 'm', usage: {}, content: [] })), log: () => {} })({ system: [], user: 'x' });
  assert.deepEqual([cut.code, cut.reason], ['max_tokens', 'other']);
});

test('шүүлтүүр: reasonKey / codeKey / errorKeys чөлөөт текст нэвтрүүлэхгүй; isRetryable агентынхтай ижил', () => {
  assert.equal(reasonKey('credit_low'), 'credit_low');
  for (const bad of ['Your credit balance is too low', 'CREDIT_LOW', '', null, undefined, 5, {}, ['credit_low']]) assert.equal(reasonKey(bad), null);
  assert.equal(codeKey('api_400'), 'api_400');
  assert.equal(codeKey('api 400: <script> Ботокс'), 'api400script');
  assert.equal(codeKey('x'.repeat(100)).length, 40);
  assert.equal(codeKey(''), null);
  assert.deepEqual(errorKeys({ reason: 'auth', code: 'api_401' }), { reason: 'auth', code: 'api_401' });
  assert.deepEqual(errorKeys({ reason: CREDIT_MSG, code: 'api_400' }, { reason: 'errorReason', code: 'errorCode' }), { errorCode: 'api_400' });
  assert.deepEqual(errorKeys(null), {});
  assert.equal(agentIsRetryable, isRetryable);
  assert.ok(isClaudeCode('api_400') && isClaudeCode('timeout') && isClaudeCode('max_tokens'));
  assert.ok(!isClaudeCode('firestore_UNAVAILABLE') && !isClaudeCode('cron_AUTH') && !isClaudeCode(undefined));
});

// ── Хадгалалт: ai_runs, lastError, автомат зогсолт ─────────────────────────

test('кредит дууссан (2026-11-30): 5 амьд хариу унахад автомат зогсолт ШАЛТГААНТАЙГАА; Firestore-д зөвхөн түлхүүр + код', async () => {
  const s = setup({ next: () => apiError(400, 'invalid_request_error', CREDIT_MSG) });
  for (let i = 0; i < CRISIS.errorStreak; i++) {
    const r = await s.reply(i);
    assert.deepEqual([r.error, r.reason, r.retry, r.finalized], ['api_400', 'credit_low', false, true]);
  }
  assert.equal(s.state.calls, CRISIS.errorStreak, 'засагдахгүй алдааг дахин оролдохгүй');
  // ai_runs: код + шалтгааны түлхүүр
  const runs = s.fake.list('ai_runs/').map((p) => s.fake.read(p));
  assert.equal(runs.length, CRISIS.errorStreak);
  for (const r of runs) assert.deepEqual([r.status, r.errorCode, r.errorReason, r.retryable, r.billable], ['error', 'api_400', 'credit_low', false, false]);
  // Статус: сүүлийн алдаа + зогсолтын шалтгаан
  const st = s.fake.read('messenger_status/main');
  assert.deepEqual([st.lastError.code, st.lastError.reason], ['api_400', 'credit_low']);
  assert.deepEqual(Object.keys(st.lastError).sort(), ['at', 'code', 'reason']);
  assert.equal(st.autoStop.reason, 'error_streak');
  assert.deepEqual(st.autoStop.detail, { errorStreak: 5, errorReason: 'credit_low', errorCode: 'api_400' });
  assert.equal(st.errorStreak, 0);
  // Тохиргоо + audit (нэг commit)
  const set = s.fake.read('messenger_settings/main');
  assert.deepEqual([set.killSwitch, set.updatedBy, set.mode], [true, 'system', 'shadow']);
  assert.deepEqual(s.fake.read(`messenger_audit/${set.lastAuditId}`).detail, { reason: 'error_streak', errorStreak: 5, errorReason: 'credit_low', errorCode: 'api_400' });
  // Anthropic-ийн мессеж (ба түүнд давтагдсан үйлчлүүлэгчийн текст) Firestore-д ХААНА Ч алга
  const dump = allDocsJson(s.fake);
  for (const leak of ['credit balance', 'Plans & Billing', MARK, '99112233', 'req_test']) assert.ok(!dump.includes(leak), `Firestore-д «${leak}»`);
  // Лог: Vercel-ийн мөр хэвээр (англи шалтгаан, кирилл текст «…» болсон) + зогсолтын мөр шалтгааны түлхүүртэй
  assert.equal(s.logs.filter((l) => /^\[messenger\] Claude алдаа api_400: invalid_request_error: Your credit balance is too low/.test(l)).length, 5);
  assert.ok(!s.logs.join('\n').includes(MARK));
  assert.ok(s.logs.includes('[messenger] АВТОМАТ ЗОГСОЛТ: error_streak (credit_low)'));
  // Зогссоны дараа: AI дуудагдахгүй
  assert.deepEqual(await s.reply(9), { skipped: 'inactive', finalized: false });
  assert.equal(s.state.calls, CRISIS.errorStreak);
  // Admin-ий текст (тууз): яагаад + хаана засах
  const banner = A.autoStopBanner(st.autoStop, '2026.11.30 16:11');
  assert.match(banner, /^AI-Г СИСТЕМ АВТОМАТААР ЗОГСООСОН \(2026\.11\.30 16:11\): Claude дараалан 5 удаа засагдахгүй алдаа гаргасан — Anthropic-ийн урьдчилж төлсөн кредит дууссан\./);
  assert.match(banner, /platform\.claude\.com\/settings\/billing/);
  assert.match(banner, /\(код api_400\)\. Зассаны дараа «Тохиргоо»-оос яаралтай зогсоолтыг унтрааж хадгална уу\.$/);
});

test('түвшний сарын дээд хязгаар (429 enforced_spend_limit_reached): дахин оролдохгүй, дараалалд тоологдоно; ердийн 429 хуучнаар', async () => {
  const cap = setup({ next: () => CASES.find(([k, e]) => k === 'spend_cap' && e.status === 429)[1] });
  const r = await cap.reply(1);
  assert.deepEqual([r.error, r.reason, r.retry, r.finalized], ['api_429', 'spend_cap', false, true]);
  assert.equal(cap.fake.read('messenger_status/main').errorStreak, 1);
  assert.equal(cap.fake.read(cap.fake.list('ai_runs/')[0]).retryable, false);
  // Ердийн хурдны хязгаар: түр зуурын — дахин оролдогдоно, дараалалд тоологдохгүй
  const rate = setup({ next: () => apiError(429, 'rate_limit_error', 'This request would exceed your organization rate limit') });
  const r2 = await rate.reply(1);
  assert.deepEqual([r2.error, r2.reason, r2.retry, r2.finalized], ['api_429', 'temporary', true, false]);
  assert.equal(rate.fake.read('messenger_status/main').errorStreak, undefined);
  assert.deepEqual([rate.fake.read('messenger_status/main').lastError.code, rate.fake.read('messenger_status/main').lastError.reason], ['api_429', 'temporary']);
  // Шалтгаан хэлдэггүй дуудагч (хуучин хэлбэр): кодоор л — 529 дахин оролдоно, 400 үгүй; errorReason = null
  const mk = (code) => {
    const s = setup();
    const agent = createAgent({ store: s.store, knowledge: createKnowledge(s.store, { now: () => NOW.getTime() }), callClaude: async () => ({ status: 'error', code, model: MESSENGER_MODEL, usage: null }), env: ENV, now: () => NOW, log: () => {} });
    return { s, run: () => agent.replyDraft({ psidHash: HASH, replyToEventId: `e_${'1'.repeat(40)}`, thread: {} }) };
  };
  const old529 = mk('api_529');
  assert.deepEqual([(await old529.run()).retry, old529.s.fake.read(old529.s.fake.list('ai_runs/')[0]).errorReason], [true, null]);
  const old400 = mk('api_400');
  const o = await old400.run();
  assert.deepEqual([o.retry, o.reason], [false, null]);
  assert.deepEqual(Object.keys(old400.s.fake.read('messenger_status/main').lastError).sort(), ['at', 'code'], 'шалтгаангүй бол reason талбар бичигдэхгүй');
});

test('cron / admin-ий шалгалтаар зогсоход: шалтгааныг статусын сүүлийн CLAUDE-ийн алдаанаас; өөр алдаа / буруу түлхүүр шалтгаан болохгүй', async () => {
  const run = async (lastError) => {
    const s = setup();
    s.fake.seed('messenger_status/main', { errorStreak: 5, ...(lastError ? { lastError } : {}) }, encodeFields);
    const r = await s.guard.check({ ratings: false });
    assert.deepEqual([r.trip, r.reason, r.stopped], [true, 'error_streak', true]);
    assert.deepEqual(s.fake.read('messenger_status/main').autoStop.detail, r.detail);
    return r.detail;
  };
  assert.deepEqual(await run({ code: 'api_401', reason: 'auth', at: NOW }), { errorStreak: 5, errorReason: 'auth', errorCode: 'api_401' });
  assert.deepEqual(await run({ code: 'api_400', at: NOW }), { errorStreak: 5, errorCode: 'api_400' }, 'хуучин бичлэг (шалтгаангүй): код л');
  assert.deepEqual(await run({ code: 'firestore_UNAVAILABLE', at: NOW }), { errorStreak: 5 }, 'Firestore-ийн алдаа Claude-ийн шалтгаан биш');
  assert.deepEqual(await run({ code: 'api_400', reason: CREDIT_MSG, at: NOW }), { errorStreak: 5, errorCode: 'api_400' }, 'жагсаалтад байхгүй «шалтгаан» (текст) хадгалагдахгүй');
  assert.deepEqual(await run(null), { errorStreak: 5 });
  // Бусад шалгуурын detail өөрчлөгдөхгүй (зөвхөн тоо)
  const s = setup({ settings: { mode: 'shadow', killSwitch: false, monthlyRunCap: 3000, monthlyCostCapUsd: 50 } });
  s.fake.seed('messenger_status/main', { lastError: { code: 'api_400', reason: 'credit_low', at: NOW } }, encodeFields);
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ulaanbaatar', year: 'numeric', month: '2-digit', day: '2-digit' }).format(NOW);
  s.fake.seed(`messenger_usage/${day}`, { costMicroUsd: 20_000_000 }, encodeFields);
  const d = await s.guard.check({ ratings: false });
  assert.equal(d.reason, 'day_cost');
  assert.deepEqual(Object.keys(d.detail).sort(), ['dayCostMicroUsd', 'limitMicroUsd']);
});

// ── Admin API: «Туршилтын асуулт», eval ───────────────────────────────────

test('admin «Туршилтын асуулт»: 502 ai_error + код + шалтгааны түлхүүр + retryable; мессеж хариунд ч, Firestore-д ч алга', async () => {
  const s = setup({ next: () => apiError(400, 'invalid_request_error', CREDIT_MSG) });
  const res = await s.call({ action: 'test', text: 'Ботокс хэд вэ?' });
  assert.equal(res.status, 502);
  const raw = await res.text();
  const j = JSON.parse(raw);
  assert.deepEqual([j.ok, j.error, j.code, j.reason, j.retryable], [false, 'ai_error', 'api_400', 'credit_low', false]);
  for (const leak of ['credit balance', MARK, '99112233']) assert.ok(!raw.includes(leak) && !allDocsJson(s.fake).includes(leak), leak);
  assert.equal(s.fake.read(s.fake.list('ai_runs/')[0]).errorReason, 'credit_low');
  // Admin-ий текст: «түр алдаа … дахин оролдоно уу» БИШ
  const text = A.apiErrorText(j.error, j);
  assert.match(text, /^AI хариу өгсөнгүй: Anthropic-ийн урьдчилж төлсөн кредит дууссан\. Засах: Anthropic Console → Settings → Billing \(platform\.claude\.com\/settings\/billing\)/);
  assert.ok(!/түр алдаа|Хэсэг хүлээгээд/.test(text));
  // Түр алдаа (529): retryable — хуучин текст хэвээр
  const t = setup({ next: () => apiError(529, 'overloaded_error', 'Overloaded') });
  const tj = await (await t.call({ action: 'test', text: 'Сайн уу' })).json();
  assert.deepEqual([tj.code, tj.reason, tj.retryable], ['api_529', 'temporary', true]);
  assert.equal(A.apiErrorText(tj.error, tj), 'AI хариу өгсөнгүй (түр алдаа). Хэсэг хүлээгээд дахин оролдоно уу.');
});

test('admin eval: кейс бүрийн алдаанд шалтгааны түлхүүр; бүх кейс нэг шалтгаанаар унавал admin зогсоож шалтгааныг хэлнэ', async () => {
  const s = setup({ next: () => apiError(400, 'invalid_request_error', CREDIT_MSG) });
  const st = await (await s.call({ action: 'eval_start' })).json();
  assert.equal(st.ok, true);
  const raw = await (await s.call({ action: 'eval_chunk', runId: st.runId, from: 0 })).text();
  const chunk = JSON.parse(raw);
  assert.equal(chunk.results.length, st.chunk);
  for (const r of chunk.results) assert.deepEqual([r.pass, r.why, r.error, r.reason], [false, 'error', 'api_400', 'credit_low']);
  assert.ok(!raw.includes('credit balance') && !raw.includes(MARK));
  assert.equal(A.evalBlockedReason(chunk.results), 'credit_low');
  const fin = await (await s.call({ action: 'eval_finish', runId: st.runId })).json();
  assert.equal(fin.discarded, true, 'нэг ч кейс дуусаагүй — түүхэд орохгүй');
  assert.ok(!allDocsJson(s.fake).includes('credit balance') && !allDocsJson(s.fake).includes(MARK));
  // Зогсоох нөхцөл: БҮХ кейс, НЭГ ижил, засагдахгүй шалтгаан
  assert.equal(A.evalBlockedReason([{ error: 'api_529', reason: 'temporary' }, { error: 'api_529', reason: 'temporary' }]), '', 'түр алдаанд зогсохгүй (дахин оролдогдоно)');
  assert.equal(A.evalBlockedReason([{ error: 'api_400', reason: 'credit_low' }, { pass: true }]), '', 'зарим нь амжилттай');
  assert.equal(A.evalBlockedReason([{ error: 'api_400', reason: 'credit_low' }, { error: 'api_401', reason: 'auth' }]), '');
  assert.equal(A.evalBlockedReason([{ error: 'api_400' }]), '', 'хуучин сервер (шалтгаангүй)');
  assert.equal(A.evalBlockedReason([{ error: 'api_400', reason: 'made_up' }]), '');
  assert.equal(A.evalBlockedReason([]), '');
  assert.equal(A.evalBlockedReason(null), '');
  // Хагас дууссан ажиллагааны тайлан: унасан кейсийн шалтгаан failures-д (түлхүүрээр)
  let n = 0;
  const mid = setup({ next: () => (++n <= 6 ? okMessage() : apiError(401, 'authentication_error', 'invalid x-api-key')) });
  const m = await (await mid.call({ action: 'eval_start' })).json();
  await mid.call({ action: 'eval_chunk', runId: m.runId, from: 0 });
  const c2 = await (await mid.call({ action: 'eval_chunk', runId: m.runId, from: m.chunk })).json();
  assert.equal(A.evalBlockedReason(c2.results), 'auth');
  const f2 = await (await mid.call({ action: 'eval_finish', runId: m.runId })).json();
  assert.equal(f2.partial, true);
  const errs = f2.failures.filter((f) => f.error === 'api_401');
  assert.equal(errs.length, m.chunk);
  assert.ok(errs.every((f) => f.errorReason === 'auth'));
  assert.ok(f2.failures.filter((f) => !f.error || f.error !== 'api_401').every((f) => !('errorReason' in f)));
});

// ── Admin-ий текст ────────────────────────────────────────────────────────

test('admin текст: түлхүүр бүр тайлбартай (серверийн жагсаалттай ижил); кредит / хязгаарт хаана засах; танихгүй түлхүүр хоосон', () => {
  assert.deepEqual(Object.keys(A.CLAUDE_ERROR_TEXT).sort(), [...CLAUDE_ERROR_REASONS].sort());
  for (const k of CLAUDE_ERROR_REASONS) {
    assert.ok(A.CLAUDE_ERROR_TEXT[k].length > 20, k);
    assert.ok(!/[.!?]$/.test(A.CLAUDE_ERROR_TEXT[k]), `${k}: өгүүлбэрийн төгсгөлийг хэрэглэгч тал тавина`);
  }
  assert.match(A.CLAUDE_ERROR_TEXT.credit_low, /кредит дууссан.*Settings → Billing \(platform\.claude\.com\/settings\/billing\)/);
  assert.match(A.CLAUDE_ERROR_TEXT.spend_limit, /Settings → Spend limits \(platform\.claude\.com\/settings\/spend-limits\)/);
  assert.match(A.CLAUDE_ERROR_TEXT.spend_cap, /platform\.claude\.com\/usage\/limits/);
  assert.match(A.CLAUDE_ERROR_TEXT.auth, /ANTHROPIC_API_KEY/);
  for (const bad of ['nope', '', null, undefined, 'toString', '__proto__', 'constructor', 5]) assert.equal(A.claudeErrorText(bad), '');
  // Дахин оролдох кодын дүрэм сервертэй ижил
  for (const c of ['timeout', 'network', 'api_408', 'api_409', 'api_429', 'api_500', 'api_529', 'api_400', 'api_401', 'api_404', 'max_tokens', '', 'api_4290']) {
    assert.equal(A.isRetryableCode(c), isRetryable(c), c);
  }
});

test('admin текст: «Туршилтын асуулт»-ын алдаа — шалтгаантай / шалтгаангүй засагдахгүй / түр / хуучин сервер', () => {
  const E = (b) => A.aiErrorText(b);
  for (const k of CLAUDE_ERROR_REASONS.filter((x) => x !== 'temporary')) {
    const t = E({ reason: k, code: 'api_400', retryable: false });
    assert.ok(t.startsWith(`AI хариу өгсөнгүй: ${A.CLAUDE_ERROR_TEXT[k]} (код api_400).`), k);
    assert.ok(!/түр алдаа|Хэсэг хүлээгээд дахин оролдоно уу/.test(t), k);
  }
  // Сервер 429 гэсэн ч шалтгаан нь сарын дээд хязгаар бол «дахин оролдоно уу» гэхгүй
  assert.match(E({ reason: 'spend_cap', code: 'api_429', retryable: false }), /дараа сарын 1-нд өөрөө нээгдэнэ/);
  const OLD = 'AI хариу өгсөнгүй (түр алдаа). Хэсэг хүлээгээд дахин оролдоно уу.';
  assert.equal(E({ reason: 'temporary', code: 'api_529', retryable: true }), OLD);
  assert.equal(E({ code: 'timeout' }), OLD, 'хуучин сервер: кодоор (түр)');
  assert.equal(E({}), OLD);
  assert.equal(E(undefined), OLD);
  assert.equal(A.apiErrorText('ai_error'), OLD);
  // Шалтгаан мэдэгдээгүй засагдахгүй алдаа: «дахин оролдоно уу» биш, кодтой
  assert.equal(E({ code: 'api_400' }), 'AI хариу өгсөнгүй — дахин оролдоод засрахгүй алдаа (код api_400). Энэ кодыг хөгжүүлэгчид үзүүлнэ үү.');
  assert.equal(E({ code: 'api_400', reason: 'made_up', retryable: false }), E({ code: 'api_400' }));
  // Кодын талбарт текст ирсэн ч харуулахгүй
  assert.ok(!E({ code: '<img src=x>', reason: 'credit_low' }).includes('<img'));
  // Бусад кодын текст хэвээр
  assert.equal(A.apiErrorText('kill_switch'), A.API_ERRORS.kill_switch);
  assert.equal(A.apiErrorText('whatever'), 'Алдаа гарлаа (whatever).');
  const api = readFileSync(new URL('../../admin/messenger-api.js', import.meta.url), 'utf8');
  assert.match(api, /apiErrorText\(e\.apiCode, e\.body\)/, 'apiMsg серверийн хариуны биеийг (шалтгаан, код) дамжуулна');
});

test('admin текст: автомат зогсолтын тууз, «Сүүлийн алдаа» — шалтгаантай / хуучин бичлэг / бусад шалгуур', () => {
  assert.deepEqual(Object.keys(A.AUTO_STOP_TEXT).sort(), [...CRISIS_REASONS].sort());
  // Хуучин зогсолт (detail-д шалтгаангүй — 2026-11-30-ны бичлэг): өмнөх текст хэвээр
  assert.equal(A.autoStopText({ reason: 'error_streak', detail: { errorStreak: 5 } }), A.AUTO_STOP_TEXT.error_streak);
  assert.equal(A.autoStopText({ reason: 'error_streak' }), A.AUTO_STOP_TEXT.error_streak);
  assert.equal(A.autoStopText({ reason: 'error_streak', detail: { errorCode: 'api_400' } }), `${A.AUTO_STOP_TEXT.error_streak} (код api_400)`);
  assert.equal(A.autoStopText({ reason: 'error_streak', detail: { errorReason: 'spend_limit', errorCode: 'api_400' } }), `Claude дараалан 5 удаа засагдахгүй алдаа гаргасан — ${A.CLAUDE_ERROR_TEXT.spend_limit} (код api_400)`);
  assert.equal(A.autoStopText({ reason: 'error_streak', detail: { errorReason: 'x<y', errorCode: 'a b' } }), A.AUTO_STOP_TEXT.error_streak, 'буруу утга харагдахгүй');
  assert.equal(A.autoStopText({ reason: 'day_cost', detail: { errorReason: 'credit_low' } }), A.AUTO_STOP_TEXT.day_cost, 'өөр шалгуурт алдааны шалтгаан залгахгүй');
  assert.equal(A.autoStopText({ reason: 'wrong_ratings' }), A.AUTO_STOP_TEXT.wrong_ratings);
  for (const junk of [null, undefined, {}, { reason: 'nope' }, { reason: 'constructor' }]) assert.equal(A.autoStopText(junk), 'хямралын шалгуур');
  assert.equal(A.autoStopBanner({ reason: 'day_cost', at: new Date() }, '2026.12.01 09:00'),
    'AI-Г СИСТЕМ АВТОМАТААР ЗОГСООСОН (2026.12.01 09:00): өнөөдрийн зардал сарын хязгаарын 20%-иас хэтэрсэн. Шалгаад «Тохиргоо»-оос яаралтай зогсоолтыг унтрааж хадгална уу.');
  assert.equal(A.autoStopBanner({}), 'AI-Г СИСТЕМ АВТОМАТААР ЗОГСООСОН: хямралын шалгуур. Шалгаад «Тохиргоо»-оос яаралтай зогсоолтыг унтрааж хадгална уу.');
  // «Сүүлийн алдаа»: шалтгаантай бол тайлбар, үгүй бол хоосон (код л харагдана)
  assert.equal(A.lastErrorText({ code: 'api_400', reason: 'credit_low' }), A.CLAUDE_ERROR_TEXT.credit_low);
  for (const le of [{ code: 'api_400' }, { code: 'firestore_UNAVAILABLE' }, { code: 'x', reason: 'made_up' }, null, undefined, 'x']) assert.equal(A.lastErrorText(le), '');
  // m-messenger.js эдгээр функцийг ашиглана; текстийг esc()-ээр
  const msg = readFileSync(new URL('../../admin/m-messenger.js', import.meta.url), 'utf8');
  assert.match(msg, /autoStopBanner\(auto, auto\.at \? fmtDate\(auto\.at\) : ''\)/);
  assert.match(msg, /autoStopText\(\{ reason: r\.reason, detail: r\.detail \}\)/);
  assert.match(msg, /Сүүлийн алдаа: \$\{leWhy \? `\$\{esc\(leWhy\)\} ` : ''\}<code>\$\{esc\(st\.lastError\.code\)\}<\/code>/);
  assert.ok(!/AUTO_STOP_TEXT\[/.test(msg), 'туузны текст нэг газар (messenger-lib.js)');
  const train = readFileSync(new URL('../../admin/m-messenger-train.js', import.meta.url), 'utf8');
  assert.match(train, /const blocked = evalBlockedReason\(r\.results\);/);
  assert.match(train, /errWhy\.map\(esc\)/);
});

// ── Пэйжийн token-ийн өдрийн шалгалт ───────────────────────────────────────

function mockFetch(responses) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url: String(url), init });
    const r = responses.shift();
    if (!r) throw new Error('unexpected fetch');
    if (r instanceof Error) throw r;
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  };
  return { fn, calls };
}
const READ_DENIED = { status: 400, body: { error: { message: "(#100) Object does not exist, cannot be loaded due to missing permission or reviewable feature, or does not support this operation. This endpoint requires the 'pages_read_engagement' permission", type: 'OAuthException', code: 100, error_subcode: 33, fbtrace_id: 'Atrace' } } };

test('token шалгалт: `GET /me?fields=id` — манай пэйж = ok, өөр = page_mismatch, 190 = хүчингүй, унших эрхгүй (#100 / #10) = unverified', async () => {
  const token = 'EAAtest-page-token-not-real';
  const run = async (resp) => {
    const m = mockFetch([resp]);
    const r = await checkPageToken(createMetaClient({ pageToken: token, fetchImpl: m.fn }), PAGE);
    return { r, m };
  };
  const ok = await run({ body: { id: PAGE } });
  assert.deepEqual(ok.r, { state: 'ok' });
  assert.equal(ok.m.calls[0].url, `${GRAPH_BASE}/me?fields=id`);
  assert.equal(ok.m.calls[0].init.method, 'GET');
  assert.equal(ok.m.calls[0].init.headers.Authorization, `Bearer ${token}`);
  assert.ok(!ok.m.calls[0].url.includes(token) && !ok.m.calls[0].url.includes(PAGE), 'URL-д token, пэйжийн id алга');
  // Хуучин шалгалт (`/<pageId>?fields=id,name`) үүнийг хэзээ ч илрүүлж чадахгүй байсан: буцах id үргэлж асуусан id
  assert.deepEqual((await run({ body: { id: '999999999999999' } })).r, { state: 'page_mismatch' });
  assert.deepEqual((await run({ body: {} })).r, { state: 'page_mismatch' }, 'id-гүй хариу = баталгаажаагүй');
  assert.deepEqual((await run({ status: 400, body: { error: { code: 190, error_subcode: 463, message: `Error validating access token ${token}` } } })).r, { state: 'token_invalid', status: 400, code: 190, subcode: 463 });
  assert.deepEqual((await run({ status: 401, body: {} })).r, { state: 'token_invalid', status: 401, code: null, subcode: null });
  // Production 2026-11-30: илгээлт амжилттай, шалгалт Graph #100 — token-ыг татгалзаагүй, унших эрх л дутуу
  assert.deepEqual((await run(READ_DENIED)).r, { state: 'unverified', status: 400, code: 100, subcode: 33 });
  assert.deepEqual((await run({ status: 400, body: { error: { code: 10, message: "(#10) This endpoint requires the 'pages_read_engagement' permission" } } })).r, { state: 'unverified', status: 400, code: 10, subcode: null });
  assert.deepEqual((await run({ status: 403, body: { error: { code: 200 } } })).r, { state: 'unverified', status: 403, code: 200, subcode: null });
  assert.deepEqual((await run({ status: 400, body: { error: { code: 4 } } })).r, { state: 'rate_limit', status: 400, code: 4, subcode: null });
  assert.deepEqual((await run(new Error('ECONNRESET'))).r, { state: 'network' });
  assert.deepEqual((await run({ status: 500, body: { error: { code: 2 } } })).r, { state: 'unknown', status: 500, code: 2, subcode: null });
  assert.deepEqual(await checkPageToken({ getSelf: async () => { throw new TypeError('boom'); } }, PAGE), { state: 'unknown' });
  assert.deepEqual(await checkPageToken(createMetaClient({ pageToken: '', fetchImpl: async () => { throw new Error('unreachable'); } }), PAGE), { state: 'token_invalid' });
  // Төлөв бүр жагсаалтад, admin-д тайлбартай; үр дүнд token / мессеж / fbtrace алга
  assert.deepEqual(Object.keys(A.META_TOKEN_TEXT).sort(), [...PAGE_TOKEN_STATES].sort());
  const denied = JSON.stringify((await run(READ_DENIED)).r);
  assert.ok(!/Atrace|pages_read_engagement|EAAtest/.test(denied));
  assert.ok(new MetaApiError('invalid', 400, 100, 33, 'x') instanceof Error);
});

test('cron: token-ийн төлөв + Graph-ийн тоон код статуст; admin «илгээж чадахгүй» гэж худал дохио өгөхгүй', async () => {
  const run = async (resp) => {
    const s = setup();
    const m = mockFetch([resp]);
    const env = { ...ENV, META_PAGE_TOKEN: 'EAAtest-page-token-not-real', META_PAGE_ID: PAGE, META_APP_ID: '1122334455667788' };
    const rt = { store: s.store, pipeline: { sweepStale: async () => 0 } };
    const cron = createCronHandler({ env, getRuntime: () => rt, fetchImpl: m.fn, now: () => NOW, log: () => {} });
    const res = await cron(new Request('https://x/api/cron/daily', { headers: { authorization: `Bearer ${ENV.CRON_SECRET}` } }));
    assert.equal(res.status, 200);
    return { out: await res.json(), st: s.fake.read('messenger_status/main'), dump: allDocsJson(s.fake), m };
  };
  const denied = await run(READ_DENIED);
  assert.equal(denied.out.metaToken, 'unverified');
  assert.equal(denied.st.metaToken, 'unverified');
  assert.deepEqual(denied.st.metaTokenDetail, { status: 400, code: 100, subcode: 33 });
  assert.equal(denied.m.calls.length, 1);
  assert.equal(denied.m.calls[0].url, `${GRAPH_BASE}/me?fields=id`);
  assert.ok(!/EAAtest|Atrace|pages_read_engagement/.test(denied.dump), 'token, Meta-ийн мессеж Firestore-д алга');
  const ok = await run({ body: { id: PAGE } });
  assert.deepEqual([ok.st.metaToken, ok.st.metaTokenDetail], ['ok', null]);
  const bad = await run({ status: 400, body: { error: { code: 190 } } });
  assert.deepEqual([bad.st.metaToken, bad.st.metaTokenDetail], ['token_invalid', { status: 400, code: 190, subcode: null }]);
  // Admin: унших эрх дутуу нь «Автомат» горимын саад БИШ (илгээх эрх тусдаа); хүчингүй token / өөр пэйж саад хэвээр
  const cfg = { anthropicKey: true, metaPageToken: true, metaAppId: true, metaPageId: true };
  assert.equal(A.sendBlocker({ config: cfg, metaToken: 'unverified' }), '');
  assert.equal(A.sendBlocker({ config: cfg, metaToken: 'invalid' }), '', 'хуучин шалгалтын утга (дараагийн cron хүртэл статуст үлдэнэ)');
  assert.match(A.sendBlocker({ config: cfg, metaToken: 'token_invalid' }), /пэйжийн token/);
  assert.match(A.sendBlocker({ config: cfg, metaToken: 'page_mismatch' }), /пэйжийн token/);
  assert.match(A.metaTokenText('unverified'), /Илгээх эрх тусдаа: илгээлт хэвийн бол асуудалгүй$/);
  assert.match(A.metaTokenText('invalid'), /token-ыг татгалзаагүй/);
  assert.notEqual(A.metaTokenText('invalid'), 'шалгалт амжилтгүй');
  assert.equal(A.metaTokenText('ok'), 'хүчинтэй');
  assert.equal(A.metaTokenText('something_new'), 'шалгалт амжилтгүй');
  assert.equal(A.metaTokenText(null), 'шалгаагүй (өдөрт нэг удаа шалгана)');
  assert.equal(A.metaTokenCode({ status: 400, code: 100, subcode: 33 }), 'HTTP 400 · Graph 100/33');
  assert.equal(A.metaTokenCode({ status: 400, code: 190, subcode: null }), 'HTTP 400 · Graph 190');
  assert.equal(A.metaTokenCode({ status: 401, code: null }), 'HTTP 401');
  for (const junk of [null, undefined, {}, 'x', { status: '<b>', code: 'x' }, { code: -1 }]) assert.equal(A.metaTokenCode(junk), '');
  const msg = readFileSync(new URL('../../admin/m-messenger.js', import.meta.url), 'utf8');
  assert.match(msg, /esc\(metaTokenCode\(st\.metaTokenDetail\)\)/);
});
