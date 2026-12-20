// admin/messenger-lib.js (хөтөч) = api/_lib (сервер) ба firestore.rules-ийн утгууд; цэвэр функцүүд.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as A from '../../admin/messenger-lib.js';
import { SEND_REASON_TEXT, SEND_STATUSES, SOCIAL_AUDIENCE_TEXT, SOCIAL_AUDIENCES, SOCIAL_MODE_TEXT, SOCIAL_MODES, SOCIAL_RATING_TEXT, SOCIAL_RATINGS, SOCIAL_ROUTES, TEST_THREADS_MAX, CHAT_BOOKING_MODES } from '../../api/_lib/social/labels.js';
import { bookingLive, isLive, normalizeSettings as serverNormalize, parseSocialCaps, siteHandoffLive, SOCIAL_CAP_LIMITS, SOCIAL_DEFAULTS } from '../../api/_lib/social/settings-logic.js';
import { SEND_KINDS } from '../../api/_lib/outbound.js';
import { configStatus } from '../../api/_lib/config.js';
import { ubMonth as serverMonth } from '../../api/_lib/store.js';

test('admin ↔ сервер: горим, үнэлгээ, route, таг, анхдагч ижил', () => {
  assert.deepEqual(A.MODES.map((m) => m.key), [...SOCIAL_MODES]);
  for (const m of A.MODES) assert.deepEqual({ label: m.label, hint: m.hint }, SOCIAL_MODE_TEXT[m.key]);
  // «Автомат» горим: үзэгчид, туршилтын акаунтын дээд тоо, илгээлтийн шалтгааны текст = сервер
  assert.deepEqual(A.AUDIENCES.map((a) => a.key), [...SOCIAL_AUDIENCES]);
  for (const a of A.AUDIENCES) assert.deepEqual({ label: a.label, hint: a.hint }, SOCIAL_AUDIENCE_TEXT[a.key]);
  assert.equal(A.TEST_THREADS_MAX, TEST_THREADS_MAX);
  assert.deepEqual(A.SEND_REASON_TEXT, { ...SEND_REASON_TEXT });
  assert.deepEqual(Object.keys(A.SEND_KIND_TEXT).sort(), [...SEND_KINDS].sort());
  assert.deepEqual(A.RATINGS.map((r) => r.key), [...SOCIAL_RATINGS]);
  for (const r of A.RATINGS) assert.equal(r.label, SOCIAL_RATING_TEXT[r.key]);
  assert.deepEqual(Object.keys(A.ROUTE_TONE).sort(), [...SOCIAL_ROUTES].sort());
  assert.deepEqual(Object.keys(A.ROUTE_TEXT).sort(), [...SOCIAL_ROUTES].sort());
  assert.deepEqual(A.CAP_LIMITS, { ...SOCIAL_CAP_LIMITS });
  assert.equal(A.DEFAULTS.monthlyRunCap, SOCIAL_DEFAULTS.runs);
  assert.equal(A.DEFAULTS.monthlyCostCapUsd, SOCIAL_DEFAULTS.usd);
  // Тохиргооны төлөвийн түлхүүр бүр серверийн configStatus-д бий
  const keys = Object.keys(configStatus({}));
  for (const [k] of A.CONFIG_ITEMS) assert.ok(keys.includes(k), k);
});

test('admin: normalizeSettings, parseCaps = серверийнх (ижил оролт → ижил гаралт)', () => {
  const H = 'c'.repeat(64);
  for (const d of [null, {}, { mode: 'shadow' }, { mode: 'shadow', killSwitch: true }, { mode: 'x', killSwitch: 'y', monthlyRunCap: 5.5, monthlyCostCapUsd: 2000 }, { mode: 'shadow', monthlyRunCap: 10, monthlyCostCapUsd: 1.25 },
    { mode: 'auto' }, { mode: 'auto', autoAudience: 'all' }, { mode: 'auto', autoAudience: 'x', testThreads: [H, H, 'bad', 7] }, { mode: 'auto', testThreads: 'x' },
    { mode: 'auto', killSwitch: true, autoAudience: 'all', testThreads: Array.from({ length: 12 }, (_, i) => i.toString(16).padStart(64, '0')) },
    { mode: 'auto', chatBooking: 'test', testThreads: [H] }, { mode: 'auto', autoAudience: 'all', chatBooking: 'all' }, { mode: 'auto', chatBooking: 'x' }, { mode: 'shadow', chatBooking: true }, { mode: 'auto', chatBooking: 'off' }]) {
    const s = serverNormalize(d);
    assert.deepEqual(A.normalizeSettings(d), { mode: s.mode, killSwitch: s.killSwitch, monthlyRunCap: s.monthlyRunCap, monthlyCostCapUsd: s.monthlyCostCapUsd, autoAudience: s.autoAudience, testThreads: s.testThreads, chatBooking: s.chatBooking }, JSON.stringify(d));
    // «Амьд яриа»-ны тодорхойлолт admin ба серверт ИЖИЛ (тууз, картын тэмдэг худал хэлэхгүй)
    for (const t of [H, 'd'.repeat(64), 'bad']) assert.equal(A.isLiveThread(A.normalizeSettings(d), t), isLive(s, t), `${JSON.stringify(d)} ${t.slice(0, 3)}`);
    // «AI хариулсан» шүүлтийн нэр = туршилтын бус ярианд сервер шууд хариулах үе
    assert.equal(A.liveForAll(A.normalizeSettings(d)), isLive(s, 'e'.repeat(64)), JSON.stringify(d));
  }
  for (const [r, u] of [['3000', '12,5'], ['3000', '1,000'], ['', ''], ['1,000', '$12.5'], ['100001', '1'], ['1', '1000.5'], ['-1', '1'], ['abc', '1'], ['0', '0']]) {
    const srv = parseSocialCaps(r, u);
    const adm = A.parseCaps(r, u);
    assert.deepEqual(adm.error ? null : adm, srv, `${r} ${u}`);
  }
});

test('admin («Автомат»): бичих баримт — анхдагч үзэгчид/хоосон жагсаалтыг бичихгүй (rules хуучин байсан ч «Яаралтай зогсоох» хадгалагдана)', () => {
  const H = 'c'.repeat(64);
  const RULES = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
  const block = RULES.slice(RULES.indexOf('match /messenger_settings/{doc}'), RULES.indexOf('match /messenger_audit/{id}'));
  const keys = (re) => [...block.match(re)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const only = keys(/keys\(\)\.hasOnly\(\[([^\]]+)\]\)/);
  const all = keys(/keys\(\)\.hasAll\(\[([^\]]+)\]\)/);
  const audit = RULES.slice(RULES.indexOf('match /messenger_audit/{id}'), RULES.indexOf('match /messenger_kb/{id}'));
  const detailOnly = [...audit.match(/detail\.keys\(\)\.hasOnly\(\[([^\]]+)\]\)/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  // Нийтлэгдсэн ХУУЧИН rules (origin/main, 2026-11-26)-ийн зөвшөөрдөг талбар — шинэ admin түүнд ч таарах ёстой (горим auto-оос бусад үед)
  const OLD = ['mode', 'killSwitch', 'monthlyRunCap', 'monthlyCostCapUsd', 'lastAuditId', 'updatedAt', 'updatedBy'];
  const OLD_DETAIL = ['mode', 'killSwitch', 'monthlyRunCap', 'monthlyCostCapUsd'];
  const META = ['lastAuditId', 'updatedAt', 'updatedBy'];
  for (const d of [null, { mode: 'shadow' }, { mode: 'shadow', killSwitch: true }, { mode: 'off', autoAudience: 'test', testThreads: [] }, { mode: 'auto' }, { mode: 'auto', killSwitch: true },
    { mode: 'auto', autoAudience: 'all' }, { mode: 'auto', testThreads: [H] }, { mode: 'shadow', autoAudience: 'all', testThreads: [H] }]) {
    const n = A.normalizeSettings(d);
    const doc = A.settingsDoc(n);
    const written = [...Object.keys(doc), ...META];
    for (const k of written) assert.ok(only.includes(k), `${k} rules-д зөвшөөрөгдөөгүй`);
    for (const k of all) assert.ok(written.includes(k), `${k} заавал байх ёстой`);
    for (const k of Object.keys(doc)) assert.ok(detailOnly.includes(k), `audit detail: ${k}`);
    // Бичсэн баримтыг сервер/admin буцааж уншихад ИЖИЛ тохиргоо гарна (орхисон талбар = анхдагч)
    assert.deepEqual(A.normalizeSettings(doc), n, JSON.stringify(d));
    const s = serverNormalize(doc);
    assert.deepEqual([s.autoAudience, s.testThreads], [n.autoAudience, n.testThreads]);
    if (n.autoAudience === 'test' && !n.testThreads.length) {
      assert.deepEqual(written.sort(), [...OLD].sort(), `анхдагч үзэгчидтэй баримт = хуучин rules-ийн яг 7 талбар (${JSON.stringify(d)})`);
      assert.deepEqual(Object.keys(doc).sort(), [...OLD_DETAIL].sort());
    }
  }
  assert.equal(A.settingsDoc(A.normalizeSettings({ mode: 'auto', autoAudience: 'all' })).autoAudience, 'all');
  assert.deepEqual(A.settingsDoc(A.normalizeSettings({ mode: 'auto', testThreads: [H] })).testThreads, [H]);
  // Чатаар цаг захиалах: анхдагч ('off') бичигдэхгүй (хуучин rules-тэй зохицно); асаасан үед л бичигдэж, буцааж уншихад ижил
  for (const [v, want] of [['off', undefined], ['x', undefined], ['test', 'test'], ['all', 'all']]) {
    const doc = A.settingsDoc(A.normalizeSettings({ mode: 'auto', testThreads: [H], chatBooking: v }));
    assert.equal(doc.chatBooking, want, v);
    assert.equal(serverNormalize(doc).chatBooking, want ?? 'off');
    for (const k of Object.keys(doc)) assert.ok(only.includes(k) && detailOnly.includes(k), `rules: ${k}`);
  }
});

test('admin («Автомат»): сервер илгээж чадахгүй бол тууз худал хэлэхгүй (sendBlocker); амьд ярианы илгээгээгүй ноорог сүүдрээс ялгарна', () => {
  const ok = { config: { anthropicKey: true, metaPageToken: true, metaAppId: true, metaPageId: true }, metaToken: 'ok' };
  assert.match(A.sendBlocker({ ...ok, config: { ...ok.config, anthropicKey: false } }), /ANTHROPIC_API_KEY/, 'AI-ийн түлхүүргүй бол хариулж чадахгүй');
  assert.equal(A.sendBlocker(ok), '');
  assert.equal(A.sendBlocker({ ...ok, metaToken: null }), '', 'token хараахан шалгагдаагүй (cron өдөрт нэг) — саад биш');
  assert.equal(A.sendBlocker({ ...ok, metaToken: 'network' }), '', 'шалгаж чадаагүй нь token буруу гэсэн үг биш');
  for (const st of [null, undefined, {}, { config: null }, { config: 'x' }]) assert.match(A.sendBlocker(st), /холбогдоогүй/);
  assert.match(A.sendBlocker({ config: { ...ok.config, metaPageToken: false } }), /META_PAGE_TOKEN/);
  assert.match(A.sendBlocker({ config: { anthropicKey: true, metaPageToken: true, metaAppId: true } }), /id/);
  assert.match(A.sendBlocker({ config: { ...ok.config, metaAppId: false } }), /id/);
  for (const t of ['token_invalid', 'page_mismatch', 'permission']) assert.match(A.sendBlocker({ ...ok, metaToken: t }), /пэйжийн token/);
  // Ноорогийн тэмдэг
  assert.equal(A.sendBadge({ mode: 'shadow', sendStatus: null }), null);
  assert.equal(A.sendBadge({ sendStatus: undefined }), null, 'хуучин ноорог (талбаргүй)');
  assert.equal(A.sendBadge(null), null);
  assert.deepEqual(A.sendBadge({ mode: 'auto', sendStatus: null }), { tone: 'muted', text: 'Илгээгээгүй — ажилтан хариулна' });
  assert.match(A.sendBadge({ mode: 'auto', sendStatus: 'sent' }, '14:32').text, /илгээсэн · 14:32/);
  assert.match(A.sendBadge({ mode: 'auto', sendStatus: 'failed', sendReason: 'token_invalid' }).text, /Илгээж чадсангүй: пэйжийн token хүчингүй/);
  assert.match(A.sendBadge({ mode: 'auto', sendStatus: 'skipped', sendReason: 'standby' }).text, /Илгээгээгүй: яриаг өөр апп/);
  assert.match(A.sendBadge({ mode: 'auto', sendStatus: 'skipped', sendReason: 'шинэ_код' }).text, /шинэ_код/, 'танихгүй шалтгаан — кодоороо');
  assert.equal(A.sendBadge({ mode: 'auto', sendStatus: 'weird' }), null);
  // Эзэмшсэн боловч үр дүн бүртгэгдээгүй — «илгээгээгүй» гэж худал хэлэхгүй
  assert.match(A.sendBadge({ mode: 'auto', sendStatus: 'sending' }).text, /Илгээсэн байж магадгүй/);
  for (const st of SEND_STATUSES) assert.ok(A.sendBadge({ mode: 'auto', sendStatus: st, sendReason: 'standby' }), `${st}: тэмдэггүй`);
  // Туршилтын акаунт нэмэх/хасах; түүхий (цэвэрлээгүй) тохиргоонд isLiveThread унахгүй
  const H = 'c'.repeat(64), G = 'd'.repeat(64);
  assert.deepEqual(A.toggleTestThread([], H), [H]);
  assert.deepEqual(A.toggleTestThread([H, G], H), [G]);
  assert.equal(A.toggleTestThread([H], 'x'), null);
  const full = Array.from({ length: A.TEST_THREADS_MAX }, (_, i) => i.toString(16).padStart(64, '0'));
  assert.equal(A.toggleTestThread(full, H), null, 'дүүрсэн');
  assert.equal(A.toggleTestThread(full, full[0]).length, A.TEST_THREADS_MAX - 1, 'дүүрсэн үед хасаж болно');
  assert.equal(A.isLiveThread({ mode: 'auto', killSwitch: false, autoAudience: 'test', testThreads: H }, H), false);
  assert.equal(A.isLiveThread({ mode: 'auto', killSwitch: false, autoAudience: 'test' }, H), false);
});

test('admin: audit id нь rules-ийн хэлбэрт (8–64, ^[A-Za-z0-9_-]+$); сар = серверийн ubMonth', () => {
  for (let i = 0; i < 50; i++) {
    const id = A.auditId();
    assert.match(id, /^[A-Za-z0-9_-]{8,64}$/);
  }
  assert.equal(A.auditId(0, () => 0), 'a_000000000_0000000', 'хамгийн бага утгад ч rules-ийн 8-аас урт');
  assert.match(A.auditId(Date.now(), () => 0.999999), /^a_[0-9a-z]{9}_[0-9a-z]{7}$/);
  const rules = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
  assert.match(rules, /isStr\(incoming\(\)\.lastAuditId, 8, 64\)/);
  const t = Date.parse('2026-11-30T17:30:00Z');   // УБ-аар 12-01
  assert.equal(A.ubMonth(t), serverMonth(new Date(t)));
  assert.equal(A.ubMonth(t), '2026-12');
});

test('admin: ноорогийн шүүлт, зардлын формат', () => {
  const ds = [{ route: 'auto_candidate', rating: null }, { route: 'handoff', rating: 'good' }, { route: 'draft' }];
  assert.equal(ds.filter((d) => A.draftMatches(d, 'all')).length, 3);
  assert.equal(ds.filter((d) => A.draftMatches(d, 'unrated')).length, 2);
  assert.equal(ds.filter((d) => A.draftMatches(d, 'auto')).length, 1);
  assert.equal(ds.filter((d) => A.draftMatches(d, 'handoff')).length, 1);
  assert.equal(A.usd(1_234_567), '$1.23');
  assert.equal(A.usd(null), '$0.00');
  assert.equal(A.ratingLabel('edited'), 'Бага зэрэг засах');
});

test('admin: m-messenger.js — бүх текстийг esc()-ээр; Firestore-д зөвхөн rules-ийн зөвшөөрсөн талбар бичнэ', () => {
  const src = readFileSync(new URL('../../admin/m-messenger.js', import.meta.url), 'utf8');
  // innerHTML-д орох draft-ийн текст талбар бүр esc()-тэй
  for (const f of ['userText', 'reply', 'wouldSend', 'aiReason']) {
    assert.match(src, new RegExp(`esc\\(d\\.${f}\\)`), f);
    assert.ok(!new RegExp(`\\$\\{d\\.${f}\\}`).test(src), `${f} esc-гүй`);
  }
  assert.match(src, /updateDoc\(doc\(db, 'messenger_drafts', id\), \{ rating, note, ratedAt: serverTimestamp\(\), ratedBy: session\.user\.email \}\)/);
  assert.match(src, /lastAuditId: id, updatedAt: serverTimestamp\(\), updatedBy: session\.user\.email/);
  assert.match(src, /action: 'settings', by: session\.user\.email, at: serverTimestamp\(\)/);
  assert.ok(!/messenger_(events|threads|usage|status)'\)[^;]*\b(set|update|delete)/.test(src));
});

// ── 2-р үе шат: «Сургалт» ─────────────────────────────────────────────────

const RULES = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
const ruleBlock = (name) => {
  const at = RULES.indexOf(`match /${name}/{`);
  return RULES.slice(at, RULES.indexOf('\n    }', at));
};

test('сургалт: мэдлэг, жишээний хязгаар ≤ firestore.rules, = серверийн prompt хязгаар; voice/_rev id = сервер; id-ууд rules-ийн хэлбэрт', async () => {
  const kbRule = ruleBlock('messenger_kb');
  assert.match(kbRule, new RegExp(`isStr\\(incoming\\(\\)\\.get\\('title', ''\\), 1, ${A.KB_LIMITS.title}\\)`));
  // Агуулга: rules 4000 хүртэл; admin нь AI-ийн уншдаг хэмжээгээр (1500) хязгаарлана (аудит 2026-11-27)
  const rulesBody = Number(kbRule.match(/isStr\(incoming\(\)\.get\('body', ''\), 1, (\d+)\)/)[1]);
  assert.ok(A.KB_LIMITS.body <= rulesBody);
  const { KB_LIMITS: SRV_KB } = await import('../../api/_lib/social/catalog-safe.js');
  const { EXAMPLE_LIMITS } = await import('../../api/_lib/social/examples.js');
  const { KB_IDS } = await import('../../api/_lib/store.js');
  assert.ok(A.KB_LIMITS.title + 3 + A.KB_LIMITS.body <= SRV_KB.entryChars, 'admin-ий хязгаарт багтсан бичлэг AI-д тасрахгүй');
  assert.ok(A.KB_LIMITS.body <= SRV_KB.voiceChars, 'брэнд дуу хоолой тасрахгүй');
  assert.deepEqual(A.KB_BUDGET, { chars: SRV_KB.totalChars, entries: SRV_KB.entries, entryChars: SRV_KB.entryChars });
  assert.deepEqual(A.EX_BUDGET, { items: EXAMPLE_LIMITS.items, customer: EXAMPLE_LIMITS.customerChars, reply: EXAMPLE_LIMITS.replyChars, why: EXAMPLE_LIMITS.whyChars, total: EXAMPLE_LIMITS.totalChars });
  assert.equal(A.KB_REV_ID, KB_IDS.rev);
  assert.match(A.KB_REV_ID, /^[A-Za-z0-9_-]{1,40}$/, 'тэмдгийн id rules-ийн хэлбэрт');
  assert.match(kbRule, /hasOnly\(\['title', 'body', 'status', 'updatedAt', 'updatedBy'\]\)/);
  assert.deepEqual([...kbRule.match(/get\('status', ''\) in \[([^\]]+)\]/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]), A.KB_STATUS.map((s) => s.key));
  const exRule = ruleBlock('messenger_examples');
  assert.match(exRule, new RegExp(`isStr\\(incoming\\(\\)\\.get\\('userText', ''\\), 1, ${A.EX_LIMITS.userText}\\)`));
  assert.match(exRule, new RegExp(`isStr\\(incoming\\(\\)\\.get\\('reply', ''\\), 0, ${A.EX_LIMITS.reply}\\)`));
  assert.match(exRule, new RegExp(`isStr\\(incoming\\(\\)\\.get\\('note', ''\\), 0, ${A.EX_LIMITS.note}\\)`));
  assert.match(exRule, /hasOnly\(\['userText', 'reply', 'kind', 'note', 'updatedAt', 'updatedBy'\]\)/);
  assert.deepEqual([...exRule.match(/get\('kind', ''\) in \[([^\]]+)\]/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]), A.EX_KINDS.map((k) => k.key));
  const { KB_VOICE_ID } = await import('../../api/_lib/knowledge.js');
  assert.equal(A.KB_VOICE_ID, KB_VOICE_ID);
  const ID = /^[A-Za-z0-9_-]{1,40}$/;
  assert.match(kbRule, /\^\[A-Za-z0-9_-\]\{1,40\}\$/);
  for (let i = 0; i < 30; i++) { assert.match(A.newKbId(), ID); assert.match(A.newExampleId(), ID); }
  assert.match(A.newKbId(0, () => 0.999999), ID);
  for (const d of ['d_' + 'a'.repeat(40), 'd_1', 'd_<x>/..', '', null]) assert.match(A.exampleIdForDraft(d), ID, String(d));
  assert.equal(A.exampleIdForDraft('d_abc'), A.exampleIdForDraft('d_abc'), 'тогтмол — ноорог бүрт нэг жишээ');
  assert.notEqual(A.exampleIdForDraft('d_abc'), A.exampleIdForDraft('d_abd'));
  assert.ok(!A.newKbId().startsWith('x_') && !A.newExampleId().startsWith('x_'), 'гараар үүсгэсэн жишээ ноорогийн id-тай давхцахгүй');
});

test('сургалт: ноорог → жишээ (Бага зэрэг засах → сайн/зөв хариу, Зөв → сайн/AI хариу, Буруу → муу), текстгүй/үнэлээгүй → null', () => {
  const d = { id: 'd_1', userText: 'Үзлэг хэд вэ?', reply: 'Үзлэг ₮45,000', templateReply: null };
  assert.deepEqual(A.exampleFromDraft({ ...d, rating: 'edited', note: 'Арьсны үзлэг ₮50,000.' }), { kind: 'good', userText: 'Үзлэг хэд вэ?', reply: 'Арьсны үзлэг ₮50,000.', note: '' });
  assert.deepEqual(A.exampleFromDraft({ ...d, rating: 'good', note: '' }), { kind: 'good', userText: 'Үзлэг хэд вэ?', reply: 'Үзлэг ₮45,000', note: '' });
  assert.deepEqual(A.exampleFromDraft({ ...d, rating: 'wrong', note: 'Үнэ буруу' }), { kind: 'bad', userText: 'Үзлэг хэд вэ?', reply: 'Үзлэг ₮45,000', note: 'Үнэ буруу' });
  assert.deepEqual(A.exampleFromDraft({ ...d, reply: '', templateReply: 'Ажилтанд дамжууллаа.', rating: 'wrong', note: '' }).reply, 'Ажилтанд дамжууллаа.');
  assert.equal(A.exampleFromDraft({ ...d, rating: 'edited', note: '' }), null);
  assert.equal(A.exampleFromDraft({ ...d, rating: null }), null);
  assert.equal(A.exampleFromDraft({ ...d, userText: '', rating: 'good' }), null, 'зураг/текстгүй');
  const long = A.exampleFromDraft({ ...d, rating: 'wrong', note: 'н'.repeat(900), reply: 'х'.repeat(3000) });
  assert.equal(long.note.length, A.EX_LIMITS.note);
  assert.equal(long.reply.length, A.EX_LIMITS.reply);
  // Үүссэн жишээ шалгалтад тэнцэнэ
  assert.deepEqual(A.validateExample(A.exampleFromDraft({ ...d, rating: 'wrong', note: 'Үнэ буруу' })), []);
});

test('сургалт: маягтын шалгалт (мэдлэг, жишээ), жагсаалтын эрэмбэ, серверийн алдааны код бүр тайлбартай', () => {
  assert.deepEqual(A.validateKb({ title: 'Зогсоол', body: 'Бий', status: 'published' }), []);
  assert.deepEqual(A.validateKb({ title: ' ', body: '', status: 'x' }).map((e) => e.field), ['title', 'body', 'status']);
  assert.deepEqual(A.validateKb({ title: 'а'.repeat(121), body: 'б'.repeat(4001), status: 'draft' }).map((e) => e.field), ['title', 'body']);
  assert.deepEqual(A.validateExample({ kind: 'good', userText: 'a', reply: 'b', note: '' }), []);
  assert.deepEqual(A.validateExample({ kind: 'good', userText: 'a', reply: '', note: 'x' }).map((e) => e.field), ['reply']);
  assert.deepEqual(A.validateExample({ kind: 'bad', userText: 'a', reply: '', note: 'яагаад' }), []);
  assert.deepEqual(A.validateExample({ kind: '', userText: '', reply: '', note: 'н'.repeat(501) }).map((e) => e.field), ['kind', 'userText', 'note']);
  assert.deepEqual(A.sortKb([{ id: 'k_2', title: 'Б', status: 'draft' }, { id: 'k_1', title: 'В', status: 'published' }, { id: 'voice', title: 'x', status: 'draft' }, { id: 'k_3', title: 'А', status: 'published' }]).map((r) => r.id), ['voice', 'k_3', 'k_1', 'k_2']);
  const api = readFileSync(new URL('../../api/_lib/admin-api.js', import.meta.url), 'utf8');
  const codes = new Set([...api.matchAll(/fail\(\d+, '([a-z_]+)'/g)].map((m) => m[1]));
  assert.ok(codes.size >= 10);
  for (const c of codes) assert.ok(A.API_ERRORS[c], `admin-lib API_ERRORS: ${c}`);
  for (const r of ['draft', 'pii', 'empty', 'invalid', 'limit', 'total_limit', 'human_claim']) assert.ok(A.EXCLUDE_TEXT[r], r);
});

test('сургалт: m-messenger-train.js — текстийг esc()-ээр; Firestore-д rules-ийн талбар л; /api/admin-д token Authorization толгойд', () => {
  const src = readFileSync(new URL('../../admin/m-messenger-train.js', import.meta.url), 'utf8');
  for (const f of ['r.userText', 'r.reply', 'r.note', 'r.body', 'r.aiReason']) {
    assert.ok(!src.includes(`\${${f}}`), `${f} esc-гүй`);
  }
  assert.match(src, /const data = \{ title: v\.title\.slice\(0, KB_LIMITS\.title\), body: v\.body, status: v\.status, updatedAt: serverTimestamp\(\), updatedBy: session\.user\.email \};/);
  assert.match(src, /const data = \{ userText: v\.userText, reply: v\.reply, kind: v\.kind, note: v\.note, updatedAt: serverTimestamp\(\), updatedBy: session\.user\.email \};/);
  // Бичилт бүр мэдлэгийн тэмдэгтэй НЭГ batch-д; тэмдэг = rules-ийн мэдлэгийн талбарууд (ноорог — AI-д орохгүй)
  assert.match(src, /const revData = \(\) => \(\{ title: '[^']+', body: new Date\(\)\.toISOString\(\), status: 'draft', updatedAt: serverTimestamp\(\), updatedBy: session\.user\.email \}\);/);
  assert.equal((src.match(/commitWithRev\(/g) || []).length, 5, 'тодорхойлолт + мэдлэг/жишээ хадгалах, устгах');
  assert.ok(!/\bsetDoc\(|\bdeleteDoc\(/.test(src), 'тэмдэггүй шууд бичилт алга');
  // Ноорогоос жишээ ШУУД хадгалагдахгүй — урьдчилан бөглөсөн засварлагч (хувийн мэдээллийг арилгуулна)
  const fromDraft = src.slice(src.indexOf('export async function exampleFromDraftAction'), src.indexOf('export function editExample'));
  assert.ok(/openEx\(/.test(fromDraft) && !/commitWithRev/.test(fromDraft));
  const apiSrc = readFileSync(new URL('../../admin/messenger-api.js', import.meta.url), 'utf8');
  assert.match(apiSrc, /Authorization: `Bearer \$\{token\}`/);
  assert.match(apiSrc, /fetch\('\/api\/admin'/);
  assert.ok(!/localStorage|sessionStorage/.test(src + apiSrc), 'token хадгалахгүй');
  const ms = readFileSync(new URL('../../admin/m-messenger.js', import.meta.url), 'utf8');
  assert.match(ms, /training\.exampleFromDraftAction\(d, x\)/);
});

test('сургалт (аудит 2026-11-27): ноорогийн жишээний төлөв — үнэлгээ өөрчлөгдвөл «stale»; мэдлэг/жишээний AI-д орох хэмжээ; жижиг зардал', () => {
  const d = { id: 'd_1', userText: 'Үзлэг хэд вэ?', reply: 'Үзлэг ₮45,000', rating: 'good', note: '' };
  assert.equal(A.exampleState({ ...d, reply: '', rating: 'good' }), 'none', 'AI-ийн хариугүй «Зөв» — товч гарахгүй');
  assert.equal(A.exampleState(d, null), 'new');
  const cur = { kind: 'good', reply: 'Үзлэг ₮45,000' };
  assert.equal(A.exampleState(d, cur), 'same');
  assert.equal(A.exampleState({ ...d, rating: 'wrong', note: 'Буруу үнэ' }, cur), 'stale', 'Зөв → Буруу');
  assert.equal(A.exampleState({ ...d, rating: 'edited', note: 'Арьсны үзлэг ₮50,000.' }, cur), 'stale', 'Зөв → Бага зэрэг засах (жишээ AI-ийн хуучин хариутай)');
  assert.equal(A.exampleState({ ...d, rating: 'edited', note: 'Арьсны үзлэг ₮50,000.' }, { kind: 'good', reply: 'Арьсны үзлэг ₮50,000 (нэргүй болгосон).' }), 'same', 'ажилтан зассан жишээ — хуучирсан биш');
  const kb = A.kbBudget([
    { id: 'k_1', title: 'а'.repeat(10), body: 'б'.repeat(100), status: 'published' },
    { id: 'k_2', title: 'x', body: 'y', status: 'draft' },
    { id: 'voice', title: 'v', body: 'v'.repeat(1000), status: 'published' },
    { id: '_rev', title: 't', body: 'r', status: 'draft' },
  ]);
  assert.deepEqual(kb, { published: 1, chars: 113, over: false });
  assert.equal(A.kbBudget(Array.from({ length: 30 }, (_, i) => ({ id: `k_${i}`, title: 'Т', body: 'б'.repeat(1500), status: 'published' }))).over, true);
  assert.equal(A.kbBudget(Array.from({ length: 101 }, (_, i) => ({ id: `k_${i}`, title: 'Т', body: 'б', status: 'published' }))).over, true, 'тооны хязгаар 100');
  const sid = A.newServiceKbId('ub-cdce1283');
  assert.match(sid, /^[A-Za-z0-9_-]{1,40}$/, 'rules-ийн id');
  assert.equal(A.kbServiceId(sid), 'ub-cdce1283');
  assert.equal(A.kbServiceId(A.newServiceKbId('exam-1')), 'exam-1');
  assert.equal(A.kbServiceId(A.newKbId()), '', 'энгийн мэдлэг холбоогүй');
  assert.equal(A.kbServiceId('voice'), '');
  const rows = Array.from({ length: 35 }, (_, i) => ({ userText: 'а', reply: 'б', note: '', updatedAt: new Date(i * 1000) }));
  assert.equal(A.exampleBudget(rows).used, 30, 'тооны хязгаар');
  assert.equal(A.exampleBudget(Array.from({ length: 25 }, () => ({ userText: 'а'.repeat(500), reply: 'б'.repeat(600), note: '' }))).used, 10, 'нийт 12,000 тэмдэгт');
  assert.equal(A.usd3(14_200), '$0.014');
  assert.equal(A.sortKb([{ id: '_rev', title: 'z', status: 'draft' }, { id: 'k_1', title: 'a', status: 'draft' }]).length, 1, 'тэмдэг жагсаалтад харагдахгүй');
});

test('eval (admin): унасан шалтгааны текст — серверийн бодлогын шалтгаан бүрт; gradeCase-ийн код бүрт', async () => {
  const { SOCIAL_REASON_TEXT } = await import('../../api/_lib/social/labels.js');
  for (const k of Object.keys(A.EVAL_REASON)) assert.ok(SOCIAL_REASON_TEXT[k], k);
  for (const k of ['no_source', 'invented_price', 'invented_offer', 'low_confidence', 'long_reply', 'llm_needs_human']) assert.ok(A.EVAL_REASON[k], k);
  const evalSrc = readFileSync(new URL('../../api/_lib/eval.js', import.meta.url), 'utf8');
  for (const code of ['not_handoff', 'handoff', 'intent', 'lint', 'must_not', 'must']) {
    assert.ok(evalSrc.includes(`'${code}'`), code);
    assert.ok(A.EVAL_WHY[code], code);
  }
  assert.equal(A.evalWhyText('reason:no_source'), 'Бодлого: мэдлэгээс иш заагаагүй');
  assert.equal(A.evalWhyText('reason:xyz'), 'Бодлого: xyz');
  const train = readFileSync(new URL('../../admin/m-messenger-train.js', import.meta.url), 'utf8');
  assert.ok(!/\$\{f\.(id|reply|why|error)\}/.test(train) && !/\$\{r\.(by|promptVersion|runId)\}/.test(train), 'eval-ийн текст esc()-тэй');
  assert.ok(A.EVAL_WHY.fallback && evalSrc.includes("'fallback'"), 'нөөц шилжүүлэлт');
});

test('eval (admin, аудит): төлбөртэй ажиллагааны баталгаажуулалт «Болих» дээр; явж байхад гарах/ачаалах/хаахад анхааруулна; түр алдаанд дахин оролдоно; fetch хугацаатай', () => {
  const src = (f) => readFileSync(new URL(`../../admin/${f}`, import.meta.url), 'utf8');
  const train = src('m-messenger-train.js');
  assert.match(train, /title: 'Бодит AI-тай eval ажиллуулах уу\?'[^\n]*safe: true/, 'Enter давхар дарахад эхлэхгүй');
  assert.match(train, /export const busyText/);
  assert.match(train, /export async function abandonEval/);
  assert.match(src('messenger-api.js'), /new AbortController\(\)/);
  assert.match(train, /RETRY_CODES = new Set\(\[[^\]]*'network'[^\]]*'busy'/);
  assert.match(train, /Алдаагаар тасарсан ажиллагааны тайлан/);
  // Баталгаажуулалт: «busy»-д серверийн хэлсэн хугацааг хүлээнэ; хүлээлтийн үеэр «Зогсоох» дарвал дахин илгээхгүй; ISO огноо
  assert.match(train, /retryAfterMs/);
  assert.match(train, /await sleep\(wait\);\s*\n[^\n]*\n\s*if \(!alive\(g\) \|\| \(stoppable && evalStop\)\) throw e;/);
  assert.match(train, /typeof cmp\.at === 'string' \? new Date\(cmp\.at\)/);
  assert.match(train, /e\.apiCode === 'eval_closed'/);
  const msg = src('m-messenger.js');
  assert.match(msg, /busy: \(\) => training\.busyText\(\)/);
  assert.match(msg, /training\.abandonEval\(\)/);
  const admin = src('admin.js');
  assert.match(admin, /beforeunload[^\n]*busyText\(\)/);
  assert.match(admin, /leaveBusy\(\)/);
  assert.ok(A.API_ERRORS.client_timeout);
  assert.ok(!src('index.html').includes('ОДООГИЙН мэдлэгтэй'), 'eval нь нийтэлсэн мэдлэгтэй');
});

test('тойм: өдрийн нэгтгэл, үнэлгээний нарийвчлал (бага засвар = editRatio < 0.3), гейт; editRatio = серверийнх; текст esc()-ээр', async () => {
  const { editRatio: srv } = await import('../../api/_lib/guardrails.js');
  for (const [a, b] of [['', ''], ['abc', 'abd'], ['Үзлэг ₮50,000', 'Арьсны үзлэг ₮50,000.'], ['x', ''], ['Сайн байна уу', 'Сайн уу']]) assert.equal(A.editRatio(a, b), srv(a, b));
  const days = A.lastDays(3, Date.parse('2026-11-27T05:00:00Z'));
  assert.deepEqual(days, ['2026-11-25', '2026-11-26', '2026-11-27']);
  assert.deepEqual(A.lastDays(1, Date.parse('2026-11-27T17:30:00Z')), ['2026-11-28'], 'УБ-ын өдөр');
  const agg = A.aggregateDays({
    '2026-11-25': { drafts: 2, routes: { handoff: 2 }, runs: { ok: 1, error: 1 }, costMicroUsd: 100, cacheReadTokens: 900, inputTokens: 100, echo: { staff_default: 1 } },
    '2026-11-27': { drafts: 1, routes: { auto_candidate: 1 }, runs: { refusal: 1 }, adminCostMicroUsd: 50 },
  }, days);
  assert.equal(agg.totals.drafts, 3);
  assert.deepEqual(agg.totals.routes, { handoff: 2, auto_candidate: 1 });
  assert.equal(agg.totals.aiErrors, 2);
  assert.equal(agg.totals.cacheHit, 0.9);
  assert.deepEqual(agg.series.map((x) => x.drafts), [2, 0, 1]);
  const r = A.ratingStats([
    { rating: 'good', route: 'auto_candidate' },
    { rating: 'edited', route: 'auto_candidate', reply: 'Арьсны үзлэг ₮50,000', note: 'Арьсны үзлэг ₮50,000.' },
    { rating: 'edited', route: 'auto_candidate', reply: 'Тийм', note: 'Үгүй, ажилтан Тантай холбогдоно.' },
    { rating: 'wrong', route: 'handoff' },
    { rating: null, route: 'draft' },
  ]);
  assert.deepEqual([r.rated, r.good, r.edited, r.wrong, r.small], [4, 1, 2, 1, 1]);
  assert.deepEqual(r.auto, { rated: 3, good: 1, small: 1 });
  assert.equal(Math.round(r.gate.share * 100), 67);
  assert.equal(r.gate.met, false);
  assert.equal(r.gate.enough, false, '< 50 үнэлгээ');
  const { CRISIS_REASONS } = await import('../../api/_lib/crisis.js');
  assert.deepEqual(Object.keys(A.AUTO_STOP_TEXT).sort(), [...CRISIS_REASONS].sort());
  const ov = readFileSync(new URL('../../admin/m-messenger-overview.js', import.meta.url), 'utf8');
  assert.ok(!/\$\{(?:k|s\.day|r\.\w+)\}/.test(ov.replace(/\$\{Number\([^)]*\)\}/g, '')), 'текст esc()/Number()-ээр');
  assert.match(ov, /where\(documentId\(\), '>=', ids\[0\]\)/, 'өдрийн баримт documentId-ийн мужаар (composite index-гүй)');
});

test('тохиргоо/тойм (аудит, PR В): хуучин маягт автомат зогсолтыг дарахгүй (transaction + lastAuditId); хямралын шалгалт хоцорвол дахин; 4 таб 320px-д багтана; хавтанд dl-д p үгүй', () => {
  const src = (f) => readFileSync(new URL(`../../admin/${f}`, import.meta.url), 'utf8');
  const msg = src('m-messenger.js');
  assert.match(msg, /runTransaction\(db, async \(tx\) =>/);
  assert.match(msg, /changed = curAudit !== savedAuditId/);
  // Баталгаажуулалт: «Яаралтай зогсоох» хуучирсан байсан ч татгалзахгүй — одоогийн утган дээр killSwitch = true
  assert.match(msg, /if \(stop\) written = \{ \.\.\.normalizeSettings\(changed \? curData : next\), killSwitch: true \};/);
  assert.match(msg, /persist\(\{ \.\.\.saved, killSwitch: true \}, \{ stop: true \}\)/);
  assert.ok(!/batch\.set\(doc\(db, 'messenger_settings'/.test(msg), 'тохиргоог шалгалтгүй batch-аар бичихгүй');
  assert.match(msg, /r\.throttled/);
  assert.match(msg, /retryAfterMs/);
  assert.match(msg, /visibilitychange/);
  assert.match(msg, /'систем \(автомат зогсолт\)'/);
  const ov = src('m-messenger-overview.js');
  assert.ok(!/<\/dd><p>/.test(ov), 'dl > div дотор зөвхөн dt/dd');
  assert.match(ov, /RUN_STATUS_TEXT\[k\]/);
  assert.match(ov, /T00:00:00\+08:00/, 'үнэлгээний цонх = өдрийн цонх');
  assert.match(src('admin.css'), /@media \(max-width: 360px\) \{ \.ms-tabs/);
  assert.match(src('index.html'), /id="msPanelOverview"[^>]*>\s*<h2 class="sr-only">/);
  for (const k of ['ok', 'error', 'refusal', 'cap']) assert.ok(A.RUN_STATUS_TEXT[k], k);
});

test('eval (admin): унасан кейсийн шилжүүлсэн шалтгаан — код → текст (давхардалгүй), тоогоор эрэмбэлсэн; тайланд esc()-ээр', () => {
  assert.equal(A.evalReasonsText(['llm_needs_human', 'low_confidence']), 'AI өөрөө ажилтанд даатгасан; AI итгэл бага');
  assert.equal(A.evalReasonsText(['signal:refund', 'signal:discount', 'invented_price']), 'эрсдэлийн дохио; мэдлэгт байхгүй үнэ');
  assert.equal(A.evalReasonsText(['xyz']), 'xyz');
  assert.equal(A.evalReasonsText(undefined), '', 'хуучин тайлан — шалтгаангүй');
  assert.deepEqual(A.evalHandoffReasons({ low_confidence: 3, llm_needs_human: 9, zzz: 0 }), [['AI өөрөө ажилтанд даатгасан', 9], ['AI итгэл бага', 3]]);
  assert.deepEqual(A.evalHandoffReasons(undefined), []);
  const train = readFileSync(new URL('../../admin/m-messenger-train.js', import.meta.url), 'utf8');
  assert.match(train, /esc\(extra\)/);
  assert.match(train, /hr\.map\(\(\[t, n\]\) => `\$\{esc\(t\)\} \$\{Number\(n\)\}`\)/);
  assert.ok(!/\$\{f\.reasons/.test(train) && !/\$\{evalReasonsText\(/.test(train), 'шалтгааны текст шууд биш, esc()-ээр');
});

test('холбоо барих (admin): «contact» ишийн нэр; код нэмэх мөр «Хүн хянана» ноорогт ил, esc()-ээр', () => {
  const src = (f) => readFileSync(new URL(`../../admin/${f}`, import.meta.url), 'utf8');
  const train = src('m-messenger-train.js');
  assert.match(train, /if \(id === 'contact'\) return 'Холбоо барих';/);
  assert.match(train, /r\.wouldSend \? '' : block\('Систем хариуны доор нэмэх мөр[^']*', r\.contact\)/);
  const msg = src('m-messenger.js');
  assert.match(msg, /!d\.wouldSend && d\.contact \?[^\n]*\$\{esc\(d\.contact\)\}/);
  assert.ok(!/\$\{d\.contact\}|\$\{r\.contact\}/.test(msg + train), 'мөр esc()-ээр');
});

test('admin (чатаар цаг захиалах): сонголт = сервер; «захиалга амьд» тодорхойлолт ижил; алхмын ноорог үнэлгээнд орохгүй; «Тойм»-ын тоо, бүртгэлийн төлөв', () => {
  assert.deepEqual(A.CHAT_BOOKINGS.map((b) => b.key), [...CHAT_BOOKING_MODES]);
  const H = 'c'.repeat(64);
  const other = 'd'.repeat(64);
  for (const d of [{ mode: 'auto', testThreads: [H], chatBooking: 'test' }, { mode: 'auto', autoAudience: 'all', chatBooking: 'test', testThreads: [H] }, { mode: 'auto', autoAudience: 'all', chatBooking: 'all' },
    { mode: 'auto', testThreads: [H], chatBooking: 'all' }, { mode: 'auto', testThreads: [H] }, { mode: 'shadow', chatBooking: 'all' }, { mode: 'auto', killSwitch: true, autoAudience: 'all', chatBooking: 'all' }, null]) {
    for (const t of [H, other, 'bad']) assert.equal(A.isBookingLiveThread(A.normalizeSettings(d), t), bookingLive(serverNormalize(d), t), `${JSON.stringify(d)} ${t.slice(0, 3)}`);
  }
  // Ноорогийн шүүлт: алхмын ноорог (flow) «Хянаагүй», «AI хариулсан»-д орохгүй; өөрийн шүүлттэй
  const ds = [{ route: 'auto_candidate', rating: null }, { route: 'auto_candidate', rating: null, flow: { step: 'day' } }, { route: 'handoff', rating: null, flow: { step: 'pay' } }, { route: 'auto_candidate', flowStart: true }];
  assert.deepEqual(['all', 'unrated', 'auto', 'handoff', 'flow'].map((f) => ds.filter((d) => A.draftMatches(d, f)).length), [4, 2, 2, 1, 2]);
  assert.ok(A.FILTERS.some((f) => f.key === 'flow'));
  assert.equal(A.isFlowDraft({ flow: 'x' }), false);
  // Алхмын дунд зураг / файл ирсэн ноорог (`flow.media`): бот захиалгыг үргэлжлүүлсэн ч «Ажилтанд шилжсэн» шүүлтэд харагдана
  // (зургийг хүн үзэх ёстой); «AI хариулсан», «Хянаагүй»-д орохгүй хэвээр
  const media = { route: 'auto_candidate', rating: null, flow: { step: 'name', media: true } };
  assert.deepEqual(['all', 'unrated', 'auto', 'handoff', 'flow'].map((f) => A.draftMatches(media, f)), [true, false, false, true, true]);
  assert.deepEqual([A.isMediaFlowDraft(media), A.isMediaFlowDraft({ flow: { step: 'name' } }), A.isMediaFlowDraft({ flow: { step: 'name', media: 'yes' } }), A.isMediaFlowDraft({ media: true }), A.isMediaFlowDraft(null)], [true, false, false, false, false]);
  const card = readFileSync(new URL('../../admin/m-messenger.js', import.meta.url), 'utf8');
  assert.match(card, /isMediaFlowDraft\(d\)/);
  assert.match(card, /Зураг \/ файл ирсэн/);
  assert.ok(A.SEND_KIND_TEXT.pay.includes('төлбөрийн төлөв'));
  for (const step of ['cat', 'svc', 'confirmSvc', 'day', 'staff', 'time', 'name', 'phone', 'pay', 'done', 'end']) assert.ok(A.FLOW_STEP_TEXT[step], step);
  // Өдрийн нэгтгэл: захиалгын тоо, алхмын мессеж
  const agg = A.aggregateDays({ '2026-12-01': { drafts: 2, flowSteps: 9, booking: { created: 1, paid: 1 } }, '2026-12-02': { flowSteps: 3, booking: { created: 2, expired: 1 } } }, ['2026-12-01', '2026-12-02']);
  assert.deepEqual([agg.totals.flowSteps, agg.totals.booking, agg.totals.drafts], [12, { created: 3, paid: 1, expired: 1 }, 2]);
  assert.deepEqual(A.aggregateDays({}, ['2026-12-01']).totals.booking, {});
  // Бүртгэлийн төлөв
  const st = (r) => A.bookingStatusText(r).text;
  const future = new Date(Date.now() + 600_000);
  const past = new Date(Date.now() - 600_000);
  assert.equal(st({ status: 'pending_payment', payStatus: 'pending', holdUntil: future }), 'Төлбөр хүлээж байна');
  assert.equal(st({ status: 'pending_payment', payStatus: 'pending', holdUntil: { toDate: () => past } }), 'Хугацаа өнгөрсөн — UB Beauty-ээс шалгана уу');
  assert.equal(st({ status: 'confirmed', payStatus: 'paid' }), 'Төлөгдсөн, баталгаажсан');
  assert.equal(st({ status: 'confirmed', payStatus: null }), 'Баталгаажсан');
  assert.equal(st({ status: 'pending_confirmation', payStatus: null }), 'Эмнэлэг баталгаажуулна');
  assert.equal(st({ status: 'cancelled', payStatus: 'cancelled' }), 'Төлөөгүй — цаг чөлөөлөгдсөн');
  assert.equal(st({ status: 'cancelled', payStatus: 'paid' }), 'Цуцлагдсан — төлбөр буцаах');
  assert.equal(st({ status: 'cancelled', payStatus: 'refund_required' }), 'Цуцлагдсан — төлбөр буцаах');
  assert.equal(st(null), 'Төлбөр хүлээж байна');
  // Admin-ий маягт тохиргоог БҮТНЭЭР нь дахин бичдэг — chatBooking-ийг орхивол хадгалах бүрд унтарна
  const ui = readFileSync(new URL('../../admin/m-messenger.js', import.meta.url), 'utf8');
  assert.equal((ui.match(/testThreads: saved \? \[\.\.\.saved\.testThreads\] : \[\], chatBooking: v\.booking \}/g) || []).length, 2, 'asSettings ба save хоёулаа chatBooking-тэй');
  assert.match(ui, /input\[name="ms-book"\]/);
});

test('admin (баталгаажуулах цонх, хяналт 2026-12-20): жинхэнэ захиалга руу өргөсөх шилжилт бүр цонхтой (site_test → test / all ч); хуучин нөхцөл бүр хэвээр; «Болих» → хадгалахгүй', async () => {
  const H = 'c'.repeat(64);
  const U = 'd'.repeat(64);
  const raw = (mode, chatBooking, autoAudience = 'test', killSwitch = false) => ({ mode, killSwitch, autoAudience, testThreads: [H], chatBooking });
  const st = (...a) => A.normalizeSettings(raw(...a));
  // m-messenger.js save()-ийн `next` хэлбэр (маягтын утга)
  const nx = (s) => ({ mode: s.mode, killSwitch: s.killSwitch, monthlyRunCap: s.monthlyRunCap, monthlyCostCapUsd: s.monthlyCostCapUsd, autoAudience: s.autoAudience, testThreads: [...s.testThreads], chatBooking: s.chatBooking });
  const C = (a, b) => A.settingsConfirms(a, nx(b));
  // Хяналтын олдвор: 'site_test' (жинхэнэ захиалгагүй) → 'test' урьд нь цонхгүй байсан (нөхцөл нь wasBook === 'off')
  assert.deepEqual(C(st('auto', 'site_test'), st('auto', 'test')), ['booking_test']);
  assert.deepEqual(C(st('auto', 'site_test', 'all'), st('auto', 'test', 'all')), ['booking_test']);
  assert.deepEqual(C(st('auto', 'site_test'), st('auto', 'all')), ['booking_all']);
  assert.deepEqual(C(st('auto', 'site_test', 'all'), st('auto', 'all', 'all')), ['booking_all']);
  assert.deepEqual(C(st('auto', 'site_test'), st('auto', 'all', 'all')), ['audience_all', 'booking_all']);
  assert.deepEqual(C(st('shadow', 'site_test'), st('auto', 'test')), ['auto_on', 'booking_test']);
  assert.deepEqual(C(st('auto', 'site_test', 'test', true), st('auto', 'test')), ['auto_on', 'booking_test']);
  // 'all' горимд үзэгчид бүгд болох = жинхэнэ захиалга бүгдэд (урьд нь зөвхөн «бүгдэд хариулах» цонх)
  assert.deepEqual(C(st('auto', 'all'), st('auto', 'all', 'all')), ['audience_all', 'booking_all']);
  // Хуучин цонхнууд
  assert.deepEqual(C(st('auto', 'off'), st('auto', 'test')), ['booking_test']);
  assert.deepEqual(C(st('auto', 'off'), st('auto', 'all')), ['booking_all']);
  assert.deepEqual(C(st('auto', 'test'), st('auto', 'all')), ['booking_all']);
  for (const from of ['off', 'test', 'all']) assert.deepEqual(C(st('auto', from), st('auto', 'site_test')), ['booking_site'], from);
  // Нарийсах / өөрчлөгдөхгүй / AI шууд хариулахгүй → захиалгын цонхгүй
  for (const [a, b] of [[st('auto', 'all'), st('auto', 'test')], [st('auto', 'all', 'all'), st('auto', 'test', 'all')], [st('auto', 'all', 'all'), st('auto', 'all')],
    [st('auto', 'test'), st('auto', 'test')], [st('auto', 'site_test'), st('auto', 'site_test')], [st('auto', 'test'), st('auto', 'off')], [st('auto', 'site_test'), st('auto', 'off')],
    [st('auto', 'all'), st('auto', 'off')], [st('auto', 'site_test'), st('shadow', 'test')], [st('auto', 'site_test'), st('auto', 'all', 'test', true)], [st('auto', 'test', 'all'), st('auto', 'test', 'all')]]) {
    assert.deepEqual(C(a, b).filter((k) => k.startsWith('booking_')), [], `${JSON.stringify(a)} → ${JSON.stringify(b)}`);
  }

  // Бүх хослол (горим × зогсоолт × үзэгчид × захиалга, хадгалаагүй ч): хуучин нөхцөл бүр хэвээр (шинэ нь зөвхөн НЭМНЭ, хоёр
  // тодорхой тохиолдолд); жинхэнэ захиалгын хүрээ өргөсөх бүрд захиалгын цонх; хүрээ = серверийн bookingLive / siteHandoffLive
  const oldRule = (saved, next) => {
    const out = [];
    const wasAuto = Boolean(saved && saved.mode === 'auto' && !saved.killSwitch);
    const wasAll = wasAuto && saved.autoAudience === 'all';
    const willAuto = next.mode === 'auto' && !next.killSwitch;
    if (willAuto && next.autoAudience === 'all' && !wasAll) out.push('audience_all');
    else if (willAuto && !wasAuto) out.push('auto_on');
    const wasBook = saved && saved.mode === 'auto' && !saved.killSwitch ? saved.chatBooking : 'off';
    const willBook = willAuto ? next.chatBooking : 'off';
    if (willBook === 'all' && wasBook !== 'all') out.push('booking_all');
    else if (willBook === 'site_test' && wasBook !== 'site_test') out.push('booking_site');
    else if (willBook === 'test' && wasBook === 'off') out.push('booking_test');
    return out;
  };
  const raws = [];
  for (const mode of ['off', 'shadow', 'auto']) for (const kill of [false, true]) for (const aud of ['test', 'all']) for (const b of ['off', 'test', 'all', 'site_test']) raws.push(raw(mode, b, aud, kill));
  let extras = 0;
  for (const r of raws) {
    const s = A.normalizeSettings(r);
    const srv = serverNormalize(r);
    const reach = A.realBookingReach(s);
    assert.equal(reach, bookingLive(srv, U) ? 2 : bookingLive(srv, H) ? 1 : 0, JSON.stringify(r));
    if (reach < 2) assert.equal(bookingLive(srv, U), false);
    assert.equal(A.activeChatBooking(s) === 'site_test', siteHandoffLive(srv, H), JSON.stringify(r));
    assert.equal(siteHandoffLive(srv, U), false);
  }
  for (const a of [null, ...raws.map((r) => A.normalizeSettings(r))]) {
    for (const r of raws) {
      const b = nx(A.normalizeSettings(r));
      const got = A.settingsConfirms(a, b);
      const old = oldRule(a, b);
      const label = `${JSON.stringify(a)} → ${JSON.stringify(b)}: ${got} / ${old}`;
      for (const k of old) assert.ok(got.includes(k), `хуучин цонх алга — ${label}`);
      assert.deepEqual(got.filter((k) => old.includes(k)), old, label);
      for (const k of got.filter((x) => !old.includes(x))) {
        extras++;
        const wasB = A.activeChatBooking(a);
        const willB = A.activeChatBooking(b);
        assert.ok((k === 'booking_test' && wasB === 'site_test' && willB === 'test')
          || (k === 'booking_all' && wasB === 'all' && willB === 'all' && A.realBookingReach(b) > A.realBookingReach(a)), `шинэ цонх — ${label}`);
      }
      assert.ok(got.filter((k) => k.startsWith('booking_')).length <= 1, label);
      assert.ok(got.filter((k) => k === 'audience_all' || k === 'auto_on').length <= 1, label);
      for (const k of got) assert.ok(A.SETTINGS_CONFIRM_KEYS.includes(k), label);
      const wr = A.realBookingReach(a);
      const nr = A.realBookingReach(b);
      if (nr > wr) assert.ok(got.includes('booking_all') || got.includes('booking_test'), `өргөссөн ч цонхгүй — ${label}`);
      if (nr === 2 && wr < 2) assert.ok(got.includes('booking_all'), label);
      if (A.activeChatBooking(b) === 'site_test' && A.activeChatBooking(a) !== 'site_test') assert.ok(got.includes('booking_site'), label);
      if (nr <= wr && !(A.activeChatBooking(b) === 'site_test' && A.activeChatBooking(a) !== 'site_test')) assert.ok(!got.some((k) => k.startsWith('booking_')) || (got.includes('booking_all') && A.activeChatBooking(a) !== 'all'), label);
    }
  }
  assert.ok(extras > 0);

  // «Болих» / «Асаах»: дарааллаар асууна, нэг нь «Болих» → дараагийнхыг асуухгүй, хадгалахгүй
  const run = async (a, b, answers) => {
    const asked = [];
    const ok = await A.confirmSettingsSave(a, b, async (k) => { asked.push(k); return answers.shift(); });
    return { ok, asked };
  };
  assert.deepEqual(await run(st('auto', 'site_test'), nx(st('auto', 'test')), [false]), { ok: false, asked: ['booking_test'] });
  assert.deepEqual(await run(st('auto', 'site_test'), nx(st('auto', 'test')), [true]), { ok: true, asked: ['booking_test'] });
  assert.deepEqual(await run(st('auto', 'site_test'), nx(st('auto', 'all')), [false]), { ok: false, asked: ['booking_all'] });
  assert.deepEqual(await run(st('auto', 'site_test'), nx(st('auto', 'all')), [true]), { ok: true, asked: ['booking_all'] });
  assert.deepEqual(await run(st('shadow', 'site_test'), nx(st('auto', 'all', 'all')), [false, true]), { ok: false, asked: ['audience_all'] });
  assert.deepEqual(await run(st('shadow', 'site_test'), nx(st('auto', 'all', 'all')), [true, false]), { ok: false, asked: ['audience_all', 'booking_all'] });
  assert.deepEqual(await run(st('shadow', 'site_test'), nx(st('auto', 'all', 'all')), [true, true]), { ok: true, asked: ['audience_all', 'booking_all'] });
  assert.deepEqual(await run(st('auto', 'all'), nx(st('auto', 'test')), []), { ok: true, asked: [] });
  // true-ээс бусад хариу = «Болих» (ui.js dialog зөвхөн true / false буцаана)
  for (const v of [undefined, null, 'ok', 1, {}]) assert.deepEqual(await run(st('auto', 'site_test'), nx(st('auto', 'test')), [v]), { ok: false, asked: ['booking_test'] }, String(v));
  await assert.rejects(A.confirmSettingsSave(st('auto', 'site_test'), nx(st('auto', 'test')), () => { throw new Error('цонх'); }), /цонх/);

  // m-messenger.js: save() бүх цонхыг confirmSettingsSave-ээр асууна (өөр шууд dialog() дуудлагагүй), «Болих» → Firestore-д бичихээс
  // ӨМНӨ буцна; түлхүүр бүр цонхтой; цонхны текст хэвээр (зөвхөн нөхцөл өөрчлөгдсөн)
  const ui = readFileSync(new URL('../../admin/m-messenger.js', import.meta.url), 'utf8');
  const from = ui.indexOf('async function save() {');
  const saveFn = ui.slice(from, ui.indexOf('\n}\n', from));
  assert.equal((saveFn.match(/\bdialog\(/g) || []).length, 1);
  assert.match(saveFn, /if \(!\(await confirmSettingsSave\(saved, next, \(key\) => \{ const spec = confirmSpec\(key\); return spec \? dialog\(spec\) : false; \}\)\)\) return;/);
  assert.ok(saveFn.indexOf('confirmSettingsSave(') > 0 && saveFn.indexOf('confirmSettingsSave(') < saveFn.indexOf('persist(next)'));
  for (const k of A.SETTINGS_CONFIRM_KEYS) assert.equal((saveFn.match(new RegExp(`case '${k}':`, 'g')) || []).length, 1, k);
  assert.doesNotMatch(saveFn, /wasBook === 'off'|willBook/);
  for (const t of ['БҮХ үйлчлүүлэгчид шууд хариулах уу?', '«Автомат» горимыг асаах уу?', 'Чатаар цаг захиалахыг AI шууд хариулдаг бүх хүнд нээх үү?', '«Сул өдөр → сайт» туршилтыг асаах уу?', 'Чатаар цаг захиалахыг туршилтын акаунтад асаах уу?']) {
    assert.equal(saveFn.split(`title: '${t}'`).length - 1, 1, t);
  }
});

test('сургалт (дэд таб, 2026-12-03): 4 дэд таб = 4 хэсэг, id хэвээр; мэдлэгийн шүүлт, хайлт; маягт руу аваачихын өмнө дэд табыг нээнэ', () => {
  const src = (f) => readFileSync(new URL(`../../admin/${f}`, import.meta.url), 'utf8');
  const html = src('index.html');
  const train = html.slice(html.indexOf('id="msPanelTrain"'), html.indexOf('id="msPanelSettings"'));
  // Таб ↔ хэсэг: data-sub = data-sub-panel, aria-controls / aria-labelledby хос, эхнийх («Мэдлэг») сонгогдсон
  const tabs = [...train.matchAll(/<button type="button" role="tab" id="(\w+)" data-sub="(\w+)" aria-controls="(\w+)" aria-selected="(true|false)"( tabindex="-1")?>([^<]+)</g)]
    .map((m) => ({ id: m[1], sub: m[2], panel: m[3], selected: m[4] === 'true', out: Boolean(m[5]), label: m[6] }));
  assert.deepEqual(tabs.map((t) => [t.sub, t.label]), [['kb', 'Мэдлэг'], ['svc', 'Үйлчилгээ'], ['ex', 'Жишээ'], ['check', 'Шалгалт']]);
  assert.deepEqual(tabs.map((t) => [t.selected, t.out]), [[true, false], [false, true], [false, true], [false, true]]);
  const want = { kb: ['msKbH'], svc: ['msSvcH'], ex: ['msExH'], check: ['msTryH', 'msKnowH', 'msEvalH'] };
  for (const t of tabs) {
    const open = `<div id="${t.panel}" role="tabpanel" aria-labelledby="${t.id}" data-sub-panel="${t.sub}"${t.selected ? '' : ' hidden'}>`;
    const at = train.indexOf(open);
    assert.ok(at > 0, `${t.sub}: хэсгийн нээх таг`);
    const next = train.indexOf('data-sub-panel="', at + open.length);
    const body = train.slice(at, next < 0 ? train.length : next);
    for (const h of Object.values(want).flat()) assert.equal(body.includes(`id="${h}"`), want[t.sub].includes(h), `${h} ∈ ${t.sub}`);
  }
  // Өөр session-ууд id-аар ажилладаг — хэсэг, маягт, жагсаалт, товчны id хэвээр
  for (const id of ['msTrLoad', 'btnMsTrRetry', 'msTryForm', 'ms-try', 'ms-try-drafts', 'btnMsTry', 'msTryStatus', 'msTryOut', 'btnMsSvcReload', 'msSvcSum', 'msSvcSearch', 'msSvcCat',
    'msSvcIssues', 'msSvcMeta', 'msSvcOut', 'btnMsVoice', 'btnMsKbNew', 'msKbForm', 'msKbFormH', 'msKbErr', 'ms-kb-title', 'ms-kb-body', 'msKbStatus', 'msKbActions', 'btnMsKbSave',
    'btnMsKbCancel', 'msKbSaveStatus', 'msKbMeta', 'msKbList', 'btnMsExNew', 'msExForm', 'msExErr', 'msExPrivacy', 'msExKinds', 'ms-ex-user', 'ms-ex-reply', 'ms-ex-note', 'msExActions',
    'btnMsExSave', 'btnMsExCancel', 'msExMeta', 'msExList', 'btnMsKnow', 'ms-know-drafts', 'msKnowStatus', 'msKnowOut', 'btnMsEval', 'btnMsEvalStop', 'msEvalStatus', 'msEvalProg',
    'msEvalOut', 'msEvalHist', 'msKbChips', 'msKbSearch']) assert.equal(train.split(`id="${id}"`).length, 2, `#${id} «Сургалт»-д нэг удаа`);
  // Eval явж буй мөр: «Сургалт»-ын ГАДНА (үндсэн табуудын дээр) — аль ч табаас харагдана
  assert.ok(html.indexOf('id="msEvalBar"') > 0 && html.indexOf('id="msEvalBar"') < html.indexOf('id="msTabs"'));
  assert.equal(train.includes('id="msEvalBar"'), false);

  // Мэдлэгийн шүүлт: төлөв + хайлт (том/жижиг үсэг ялгахгүй, үг бүр орсон байх; холбосон үйлчилгээний нэрээр ч)
  assert.deepEqual(A.KB_FILTERS.map((f) => f.key), ['all', 'published', 'draft']);
  const pub = { id: 'k_1', title: 'Зогсоол бий юу?', body: 'Барилгын урд талд зогсоол бий.', status: 'published' };
  const dr = { id: 's_exam-1_ab', title: 'Түгээмэл асуулт', body: 'А: Хэр удаан вэ?\nХ: 30 минут.', status: 'draft' };
  const voice = { id: 'voice', title: 'x', body: 'Найрсаг, товч.', status: 'draft' };
  assert.deepEqual(['all', 'published', 'draft'].map((f) => [pub, dr, voice].filter((r) => A.kbMatches(r, f)).length), [3, 1, 2]);
  assert.equal(A.kbMatches({ ...pub, status: 'archived' }, 'draft'), true, '«Нийтэлсэн» биш бүхэн = ноорог (жагсаалтын тэмдэгтэй ижил)');
  assert.equal(A.kbMatches(pub, 'all', 'ЗОГСООЛ'), true);
  assert.equal(A.kbMatches(pub, 'all', '  урд   зогсоол '), true, 'үгсийн дараалал хамаагүй');
  assert.equal(A.kbMatches(pub, 'all', 'зогсоол төлбөр'), false, 'үг бүр орсон байх');
  assert.equal(A.kbMatches(pub, 'draft', 'зогсоол'), false, 'шүүлт + хайлт хамт');
  assert.equal(A.kbMatches(dr, 'all', 'арьсны үзлэг'), false);
  assert.equal(A.kbMatches(dr, 'all', 'арьсны үзлэг', 'Арьсны үзлэг'), true, 'холбосон үйлчилгээний нэр');
  assert.equal(A.kbMatches(voice, 'all', 'дуу хоолой'), true, '«Брэнд дуу хоолой»-г тогтмол нэрээр нь');
  assert.deepEqual(A.kbCounts([pub, dr, voice, { id: '_rev', title: 't', body: 'r', status: 'draft' }]), { all: 3, published: 1, draft: 2 });

  const js = src('m-messenger-train.js');
  // Өөр дэд табын маягт/товч руу аваачихын ӨМНӨ тэр табыг нээнэ (нуугдсан хэсэгт фокус, гүйлгэлт ажиллахгүй)
  assert.match(js, /showSubOf\(kbForm\);[^\n]*\n\s*kbForm\.scrollIntoView/);
  assert.match(js, /deps\.selectTab\('train'\);\n\s*showSubOf\(exForm\);/);
  assert.match(js, /showSubOf\(tryForm\);[^\n]*\n\s*tryForm\.scrollIntoView/);
  // Доод хадгалах мөр / Ctrl+S: аль маягтыг хадгалахыг pickDirtyForm шийднэ, дараа нь дэд табыг нээгээд хадгална
  const save = js.slice(js.indexOf('export async function save('), js.indexOf('export function discard('));
  assert.match(save, /const key = pickDirtyForm\(\[\n\s*\{ key: 'kb', dirty: kbDirty\(\), shown: kbForm\.offsetParent !== null \},\n\s*\{ key: 'ex', dirty: exDirty\(\), shown: exForm\.offsetParent !== null \},\n\s*\], away\);/);
  assert.match(save, /if \(key === null\) \{\n(?:[^\n]*\n){4}\s*snack\([^\n]*\n\s*return;\n\s*\}\n\s*showSubOf\(forms\[key\]\.el\);\n\s*await forms\[key\]\.run\(\);/, 'хоёулаа хадгалаагүй, аль нь ч харагдахгүй → хадгалахгүй');
  assert.ok(!/saveKb\(\)|saveEx\(\)/.test(save), 'save() маягтыг шууд, тогтмол дарааллаар хадгалахгүй');
  assert.match(src('m-messenger.js'), /else if \(training\.isDirty\(\)\) \{ selectTab\('train'\); await training\.save\(\{ away: true \}\); \}/);
  // Дэд таб солиход юу ч хаагдахгүй, зогсохгүй: selectSub зөвхөн `hidden`-ийг сольдог
  const selectSub = js.slice(js.indexOf('function selectSub('), js.indexOf('subList.addEventListener('));
  assert.ok(selectSub.includes('.hidden = !on') && !/closeKb|closeEx|evalStop|teardown|innerHTML/.test(selectSub));
  // Eval дуусахад дэд табыг хүчээр солихгүй; явж байхад мөр + тэмдэг
  assert.match(js, /evalBar\.hidden = !evaling;/);
  assert.match(js, /check: evaling \? 'busy' : ''/);
  assert.ok(!/localStorage|sessionStorage/.test(js), 'дэд табыг хөтөчид хадгалахгүй (үндсэн таб шиг)');
  // Хуудасны «Дахин ачаалах» дэд табыг хэвээр үлдээнэ; гарахад анхдагч («Мэдлэг») руу
  assert.match(js, /if \(!keepSub\) selectSub\(SUB_DEFAULT\);/);
  assert.match(src('m-messenger.js'), /training\.teardown\(\{ keepSub: true \}\)/);
  assert.equal((src('m-messenger.js').match(/training\.teardown\(\)/g) || []).length, 1, 'гарах үед — анхдагч дэд таб');
  // Дэд таб нарийн дэлгэцэнд багтана; утсан дээр шүүлтийн товч таслагдахгүй
  const css = src('admin.css');
  assert.match(css, /@media \(max-width: 400px\) \{ \.ms-tabs--sub \[role="tab"\] \{ padding-inline: 9px; \} \}\n@media \(max-width: 356px\) \{ \.ms-tabs--sub \[role="tab"\] \{ padding-inline: 6px; font-size: 13px; \} \}/);
  assert.match(css, /@media \(max-width: 860px\) \{ \.ms-kbtools \.chips \{ flex-wrap: wrap;/);
});

test('сургалт (хяналтын засвар, PR #68): хоёр маягт хадгалаагүй бол харагдаж буйг нь л хадгална; eval-ийн төгсгөл бүр мэдэгдэнэ', () => {
  // Ctrl+S / доод хадгалах мөр — аль маягт вэ ('' = хадгалах зүйлгүй, null = хадгалахгүй)
  const f = (kbDirty, kbShown, exDirty, exShown) => [{ key: 'kb', dirty: kbDirty, shown: kbShown }, { key: 'ex', dirty: exDirty, shown: exShown }];
  assert.equal(A.pickDirtyForm(f(false, true, false, false)), '');
  assert.equal(A.pickDirtyForm(f(true, false, false, true)), 'kb', 'ганц маягт — нуугдсан байсан ч (дэд табыг нь нээгээд хадгална)');
  assert.equal(A.pickDirtyForm(f(false, true, true, false)), 'ex');
  assert.equal(A.pickDirtyForm(f(true, false, false, false), true), 'kb', 'өөр үндсэн табаас — ганц маягт хэвээр хадгалагдана');
  assert.equal(A.pickDirtyForm(f(true, false, true, true)), 'ex', 'хоёулаа: «Жишээ»-г харж байна → нуугдсан мэдлэгийн хагас засвар хадгалагдахгүй');
  assert.equal(A.pickDirtyForm(f(true, true, true, false)), 'kb', 'хоёулаа: «Мэдлэг»-ийг харж байна');
  assert.equal(A.pickDirtyForm(f(true, false, true, false)), null, 'хоёулаа, аль нь ч харагдахгүй («Үйлчилгээ», «Шалгалт» дэд таб) → хадгалахгүй');
  assert.equal(A.pickDirtyForm(f(true, false, true, true), true), null, 'хоёулаа, «Сургалт» таб өөрөө харагдаагүй байсан → хадгалахгүй');

  // Eval: дээрх мөр хүнийг өөр таб руу шилжихийг урьдаг — ТӨГСГӨЛ БҮР (эхлэхээс татгалзсан, нэг ч кейс дуусаагүй, тайлан
  // гараагүй г.м.) endWith-ээр төлөвийг бичиж, finally-д төлөв харагдахгүй бол ижил текстээр мэдэгдэнэ.
  const js = readFileSync(new URL('../../admin/m-messenger-train.js', import.meta.url), 'utf8');
  const run = js.slice(js.indexOf('async function runEval()'), js.indexOf("evalBtn.addEventListener('click', runEval);"));
  assert.ok(run.length > 500);
  assert.match(run, /const endWith = \(msg, kind, note = `Eval: \$\{msg\}`\) => \{ end = \{ note, kind \}; setStatus\(evalStatus, msg, kind\); \};/);
  // runEval доторх шууд setStatus = зөвхөн явц («Эхлүүлж байна…», «N / M кейс») + endWith-ийн өөрийнх нь; алдааны төлөв шууд бичигдэхгүй
  const direct = [...run.matchAll(/setStatus\(evalStatus,([^\n]*)/g)].map((m) => m[1]);
  assert.equal(direct.length, 3, 'явцын 2 мөр + endWith');
  assert.ok(direct.every((d) => !/'err'|'ok'/.test(d)), 'эцсийн (ok/err) төлөв зөвхөн endWith-ээр');
  const ends = [...run.matchAll(/endWith\(([^\n]*)/g)].map((m) => m[1]);
  assert.equal(ends.length, 7, 'бүх хэсэг унасан (blocked), eval_start/eval_chunk алдаа, тайлангүй (discarded), хагас тайлан, дууссан/зогссон, eval_closed, тайлан гараагүй');
  for (const text of ['Нэг ч кейс дуусаагүй тул тайлан хадгалаагүй', 'Хагас тайлан', 'Тайлан хадгалагдсан', 'Тайлан гаргаж чадсангүй']) assert.ok(ends.some((e) => e.includes(text)), text);
  assert.equal(ends.filter((e) => /^apiMsg\((e|failErr)\), 'err'\);/.test(e)).length, 2, 'серверийн татгалзсан шалтгаан (өдрийн/сарын хязгаар, зогсоолт, кредит) тэр чигээр');
  const fin = run.slice(run.lastIndexOf('} finally {'));
  // Хэрэглэгч өөрөө орхисон ажиллагаанд (abandonEval) мэдэгдэхгүй; алдааны мэдэгдэл хаах хүртэл үлддэг тул timeout дамжуулахгүй
  assert.match(fin, /if \(end && !evalAbandoned && evalStatus\.offsetParent === null\) snack\(end\.note, end\.kind === 'err' \? \{ error: true \} : undefined\);/);
  assert.match(readFileSync(new URL('../../admin/ui.js', import.meta.url), 'utf8'), /const sync = \(\) => \{\n\s*if \(error \|\| gone\) return;/, 'алдааны snack өөрөө хаагдахгүй');
  assert.match(js, /export async function abandonEval\(\) \{\n\s*if \(!evaling\) return;\n\s*evalStop = true;\n\s*evalAbandoned = true;/);
  assert.ok(fin.indexOf('syncEvalBar();') < fin.indexOf('snack(end.note'), 'цэвэрлэгээ хэвээр: мөр, цэг арилсны дараа мэдэгдэнэ');
  assert.equal((run.match(/snack\(/g) || []).length, 1, 'нэг ажиллагаанд нэг л мэдэгдэл (давхардахгүй)');
});

test('сургалт (хяналтын 2-р засвар, PR #68): татгалзсаны дараах харалган Ctrl+S-ийг үл тооно; автомат давталт; фокус гарчиг дээр', () => {
  // Цэвэр дүрэм: татгалзсан мөчөөс 1.5 с дотор ирсэн save()-ийг үл тооно
  const t = 1_800_000_000_000;
  assert.equal(A.SAVE_REFUSAL_HOLD_MS, 1500);
  assert.equal(A.saveHeld(0, t), false, 'татгалзаагүй');
  assert.equal(A.saveHeld(t, t), true, 'яг тэр мөчид (давхар дарсан)');
  assert.equal(A.saveHeld(t, t + 1499), true);
  assert.equal(A.saveHeld(t, t + 1500), false, 'хугацаа өнгөрсөн — зориуд дарсан хадгалалт ажиллана');
  assert.equal(A.saveHeld(t, t - 1), false, 'цаг ухарсан бол хаахгүй');
  const src = (f) => readFileSync(new URL(`../../admin/${f}`, import.meta.url), 'utf8');
  const js = src('m-messenger-train.js');
  const save = js.slice(js.indexOf('export async function save('), js.indexOf('export function discard('));
  // save(): хамгаалалт ЭХЭНД (pickDirtyForm-оос өмнө), мөчийг зөвхөн татгалзсан салаанд тэмдэглэнэ; `now` гаднаас өгч болно
  assert.match(save, /^export async function save\(\{ away = false, now = Date\.now\(\) \} = \{\}\) \{\n(?:\s*\/\/[^\n]*\n)*\s*if \(saveHeld\(saveRefusedAt, now\)\) return;\n/);
  assert.ok(save.indexOf('saveHeld(saveRefusedAt, now)') < save.indexOf('pickDirtyForm('));
  assert.match(save, /if \(key === null\) \{\n\s*saveRefusedAt = now;\n/);
  assert.equal((save.match(/saveRefusedAt = /g) || []).length, 1, 'амжилттай хадгалалт дараагийн Ctrl+S-ийг хаахгүй');
  // Маягтын өөрийн «Хадгалах» (submit → saveKb / saveEx) хамгаалалтад ОРОХГҮЙ: хувьсагч зөвхөн тодорхойлолт, save(), teardown-д
  assert.equal((js.match(/saveRefusedAt/g) || []).length, 4);
  assert.equal((js.match(/saveHeld\(saveRefusedAt/g) || []).length, 1, 'зөвхөн save() дотор');
  assert.match(js, /kbForm\.addEventListener\('submit', \(e\) => \{ e\.preventDefault\(\); saveKb\(\); \}\);/);
  assert.match(js, /exForm\.addEventListener\('submit', \(e\) => \{ e\.preventDefault\(\); saveEx\(\); \}\);/);
  assert.match(js, /\n  saveRefusedAt = 0;\n/, 'гарах / дахин ачаалахад цэвэрлэгдэнэ');
  // Татгалзахад фокус body руу унахгүй — нээгдсэн маягтын гарчиг (tabindex="-1")
  assert.match(save, /kbForm\.scrollIntoView\(\{ block: 'start' \}\);\n\s*\$\('#msKbFormH'\)\.focus\(\{ preventScroll: true \}\);/);
  assert.match(src('index.html'), /<h3 id="msKbFormH" class="ms-editor__title" tabindex="-1">/);
  // Ctrl+S: дарагдсан хэвээр байгаа товчны автомат давталт хадгалалтыг давтахгүй (preventDefault хэвээр — хөтчийн «хуудас хадгалах» гарахгүй)
  assert.match(src('ui.js'), /if \(!f \|\| !f\.save \|\| !session\.user\) return;\n\s*e\.preventDefault\(\);\n\s*if \(e\.repeat\) return;[^\n]*\n\s*if \(f\.isDirty\(\) && !document\.querySelector\('dialog\[open\]'\)\) f\.save\(\);/);
});

test('admin «Асуултууд»: шүүлтийн нэр, дараалал, тайлбар горимоос хамаарна; картын чиглэлийн нэр түлхүүрээр', () => {
  // Эзэмшигч 2026-12-18 баталсан үг: ажилтан хамгийн түрүүнд харах «Ажилтанд шилжсэн» 2-рт
  assert.deepEqual(A.FILTERS.map((f) => f.key), ['all', 'handoff', 'auto', 'unrated', 'flow']);
  const shadow = A.normalizeSettings({ mode: 'shadow' });
  const autoTest = A.normalizeSettings({ mode: 'auto', testThreads: ['c'.repeat(64)] });
  const autoAll = A.normalizeSettings({ mode: 'auto', autoAudience: 'all' });
  const stopped = A.normalizeSettings({ mode: 'auto', autoAudience: 'all', killSwitch: true });
  const live = (s) => A.liveForAll(s);
  const labels = (s) => A.FILTERS.map((f) => A.filterText(f.key, live(s)).label);
  assert.deepEqual(labels(autoAll), ['Бүгд', 'Ажилтанд шилжсэн', 'AI хариулсан', 'Хянаагүй', 'Чатаар цаг захиалга']);
  // Бүгдэд шууд хариулахгүй үед (сүүдэр, зөвхөн туршилт, зогсоосон, тохиргоо ачаалаагүй) «AI хариулсан» гэж худал хэлэхгүй
  for (const s of [shadow, autoTest, stopped, null]) assert.equal(A.filterText('auto', live(s)).label, 'AI хариулж болох', JSON.stringify(s));
  assert.match(A.filterText('auto', live(autoAll)).hint, /^AI өөрөө хариулсан\./u);
  for (const s of [shadow, autoTest, stopped, null]) assert.doesNotMatch(A.filterText('auto', live(s)).hint, /хариулсан\./u);
  // Тайлбар бүр нэг мөр, хоосон биш; үл мэдэх түлхүүр → «Бүгд»
  for (const f of A.FILTERS) for (const l of [false, true]) assert.ok(A.filterText(f.key, l).hint.length > 20 && !A.filterText(f.key, l).hint.includes('\n'), f.key);
  assert.equal(A.filterText('nope', true).label, 'Бүгд');
  assert.equal(A.filterText('unrated', true).hint, 'AI-ийн хариу зөв эсэхийг хараахан тэмдэглээгүй. Тэмдэглэл AI-ийн чанарыг хэмжинэ.');
  // Картын тэмдэг: сервер хадгалсан хуучин `labels.route` биш, түлхүүрээр; илгээсэн бол «AI хариулсан»
  const old = { auto_candidate: 'Автомат боломжтой', handoff: 'Ажилтанд шилжүүлнэ', draft: 'Хүн хянана', silent: 'Чимээгүй' };
  const badge = (route, sendStatus) => A.routeBadgeText({ route, sendStatus, labels: { route: old[route] } });
  assert.deepEqual([badge('auto_candidate', 'sent'), badge('auto_candidate', null), badge('auto_candidate', 'failed'), badge('auto_candidate', 'skipped')],
    ['AI хариулсан', 'AI хариулж болох', 'AI хариулж болох', 'AI хариулж болох']);
  assert.deepEqual([badge('handoff', 'sent'), badge('draft'), badge('silent')], ['Ажилтанд шилжсэн', 'Хүн хянана', 'Чимээгүй']);
  assert.equal(A.routeBadgeText({ route: 'future_route', labels: { route: 'Шинэ' } }), 'Шинэ', 'үл мэдэх чиглэл → серверийн шошго');
  assert.equal(A.routeBadgeText({ route: 'future_route' }), 'future_route');
  assert.equal(A.routeBadgeText(null), '');
  assert.deepEqual(A.RATINGS.map((r) => r.label), ['Зөв', 'Бага зэрэг засах', 'Буруу']);
  // Хуудсууд хуучин шошгыг (l.route) биш шинэ нэрийг харуулна; хуучин үг admin-ий харагдах текстэд үлдээгүй
  const src = ['m-messenger.js', 'm-messenger-train.js', 'm-messenger-overview.js', 'messenger-lib.js', 'index.html']
    .map((n) => [n, readFileSync(new URL(`../../admin/${n}`, import.meta.url), 'utf8')]);
  const strip = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/<!--[\s\S]*?-->/g, '');
  for (const [n, t] of src) {
    assert.doesNotMatch(t, /l\.route \|\|/, n);
    for (const w of ['Автомат боломжтой', 'Ажилтанд шилжүүлнэ', 'Засвартай', 'Үнэлээгүй', 'үнэлээгүй', 'Цаг захиалгын алхам', 'Үнэлгээ хадгалах', 'ноорог ачаалсан']) {
      assert.ok(!strip(t).includes(w), `${n}: «${w}»`);
    }
  }
  const html = src.find(([n]) => n === 'index.html')[1];
  assert.match(html, /id="msTabDrafts"[^>]*>Асуултууд</);
  assert.match(html, /id="msFilterHint"/);
  // «AI хариулсан» = туузтай ижил нөхцөл (сервер илгээж чадахгүй бол «AI хариулж болох» хэвээр)
  const page = src.find(([n]) => n === 'm-messenger.js')[1];
  assert.match(page, /liveForAll\(saved\) && !sendBlocker\(lastState\)/);
});

test('admin «Мэдлэг»: төлөв «AI ашигладаг / AI ашиглахгүй», шүүлтийн тайлбар, доорх мөр (эзэмшигч 2026-12-18)', () => {
  // Түлхүүр хэвээр (сервер, rules — дээрх тест), зөвхөн харагдах нэр солигдсон
  assert.deepEqual(A.KB_STATUS.map((s) => [s.key, s.label]), [['draft', 'AI ашиглахгүй'], ['published', 'AI ашигладаг']]);
  assert.deepEqual(A.KB_FILTERS.map((f) => [f.key, f.label]), [['all', 'Бүгд'], ['published', 'AI ашигладаг'], ['draft', 'AI ашиглахгүй']]);
  for (const f of A.KB_FILTERS) assert.ok(f.hint.length > 20 && !f.hint.includes('\n'), f.key);
  assert.equal(A.kbFilterHint('published'), 'AI үйлчлүүлэгчид хариулахдаа эдгээрийг ашиглана. Засвар 1 минутын дотор тусна.');
  assert.match(A.kbFilterHint('draft'), /^Хадгалагдсан ч AI ашигладаггүй: .*урамшуулал\)\.$/u);
  assert.equal(A.kbFilterHint('nope'), A.kbFilterHint('all'));
  assert.equal(A.kbStatusLabel('archived'), '');
  assert.doesNotMatch(A.EXCLUDE_TEXT.draft, /ноорог|нийтл/u);
  assert.deepEqual(A.validateKb({ title: 'Т', body: 'А', status: 'x' }).map((e) => e.msg), ['Төлвийг сонгоно уу: «AI ашигладаг» эсвэл «AI ашиглахгүй».']);
  // Доорх мөр: «бичлэг» гэж бичихгүй (admin-д = видео), хэмжээ хувиар
  const b = (chars, over = false) => ({ chars, over });
  assert.equal(A.kbMetaText({ total: 38, shown: 38, budget: b(7615) }), 'Нийт 38 · AI уншдаг текст 7,615 / 40,000 тэмдэгт (19%)');
  assert.equal(A.kbMetaText({ total: 38, shown: 20, budget: b(7615) }), 'Нийт 38, харагдаж буй 20 · AI уншдаг текст 7,615 / 40,000 тэмдэгт (19%)');
  assert.equal(A.kbMetaText({ total: 3, shown: 3, budget: b(120) }), 'Нийт 3 · AI уншдаг текст 120 / 40,000 тэмдэгт (<1%)');
  assert.equal(A.kbMetaText({ total: 1, shown: 0, budget: b(0) }), 'Нийт 1, харагдаж буй 0 · AI уншдаг текст 0 / 40,000 тэмдэгт (0%)');
  assert.equal(A.kbMetaText({ total: 100, shown: 100, budget: b(41000, true), capped: 100 }),
    'Нийт 100 · AI уншдаг текст 41,000 / 40,000 тэмдэгт (103%) — ХЭТЭРСЭН: зарим мэдлэгийг AI уншихгүй (эхний 100)');
  assert.equal(A.kbMetaText({ total: 0, shown: 0, budget: b(0) }), '');
  // Хуучин нэр Messenger AI-ийн харагдах текстэд үлдээгүй («ноорог» = зөвхөн AI-ийн хариуны ноорог, жишээ нь «Сүүдэр (ноорог л)»)
  const read = (n) => readFileSync(new URL(`../../admin/${n}`, import.meta.url), 'utf8');
  const index = read('index.html');
  const view = index.slice(index.indexOf('id="view-messenger"'), index.indexOf('id="view-catalog"'));
  assert.ok(view.length > 1000 && view.includes('id="msKbHint"'));
  const strip = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/<!--[\s\S]*?-->/g, '');
  for (const [n, t] of [['index.html#view-messenger', view], ['m-messenger-train.js', read('m-messenger-train.js')], ['messenger-lib.js', read('messenger-lib.js')]]) {
    for (const w of ['Нийтэлсэн', 'нийтэлсэн', 'нийтлэгдлээ', 'нийтлээгүй', 'Ноорог мэдлэг', 'ноорог хэлбэрээр', '(ноорог)', '(ноорог $', 'бичлэгээс']) {
      assert.ok(!strip(t).includes(w), `${n}: «${w}»`);
    }
  }
  const train = read('m-messenger-train.js');
  assert.match(train, /if \(kbHint\) setText\(kbHint, kbFilterHint\(kbFilter\)\);/);
  assert.match(train, /setText\(kbMeta, kbMetaText\(\{ total: all\.length, shown: rows\.length, budget: b,/);
});
test('admin: test account confirmation names real booking hold risk', () => {
  const src = readFileSync(new URL('../../admin/m-messenger.js', import.meta.url), 'utf8');
  const start = src.indexOf('async function changeTestThread(');
  const end = src.indexOf('async function ', start + 1);
  assert.ok(start >= 0 && end > start);
  const fn = src.slice(start, end);
  const dialog = fn.indexOf('await dialog(');
  const risk = fn.indexOf('Хэрэв чатаар захиалгын туршилт энэ аккаунтад нээлттэй бол туршилтын захиалга ч UB Beauty-ийн жинхэнэ календарьд үүсэж, цагийг 15 минут барина');
  const persist = fn.indexOf('await persist(');
  assert.ok(dialog >= 0 && risk > dialog && persist > risk);
});
