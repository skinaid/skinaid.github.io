// Messenger AI — яаралтай («urgent») шилжүүлгийн текст процедур хийлгэсэн гэж ТААМАГЛАХГҮЙ (2026-12-20). Зөвхөн НИЙЛЭГ жишээ
// мессеж (бодит чат, үйлчлүүлэгчийн мессеж, захиалга, тохиргоо биш). DB, сүлжээгүй. Эмнэлгийн үгийг эмч хараахан батлаагүй —
// энэ тест кодын зан төлөвийг л (сэдэв сонголт, текст, аюулгүй байдлын хэсэг хэвээр) шалгана, эмнэлгийн зөв эсэхийг биш.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HANDOFF_REPLY, handoffMessage, handoffTemplate, mediaReply, urgentReply } from '../../api/_lib/social/disclosure.js';
import { handoffTopic } from '../../api/_lib/social/handoff-topic.js';
import { detectRiskSignals } from '../../api/_lib/social/intents.js';
import { resolveIntent } from '../../api/_lib/social/policy.js';
import { isExistingBookingTalk, renderHandoff } from '../../api/_lib/booking/flow.js';
import { buildKnowledge } from '../../api/_lib/knowledge.js';
import { createAgent } from '../../api/_lib/agent.js';
import { CLINIC } from '../../api/_lib/clinic-facts.js';

const PHONE = '7600-0505';
const PROC_RE = /процедур/iu;
const count = (s, sub) => s.split(sub).length - 1;

/** Яаралтай текстийн 2 дахь өгүүлбэрээс хойших хэсэг — 8f8060a-тай үг үсгээр ижил (аюулгүй байдлын хэсэг өөрчлөгдөөгүй) */
const REST = (p) => 'Ажилтан таны мессежийг хараахан уншаагүй байна. Энэ талаар чатаар зөвлөгөө өгөх боломжгүй. ' +
  'Амьсгал давчдах, хэл, хоолой хавдах шинж илэрвэл цаг үл харгалзан яаралтай тусламжид (103) шууд хандана уу. ' +
  'Хавдар, өвдөлт хурдан нэмэгдэх, арьс цайх эсвэл хөхрөх, хараа бүдгэрэх зэрэг хүнд шинж илэрвэл хариу хүлээлгүй ' +
  (p ? `доорх утсаар залгах, ажлын бус цагт яаралтай тусламжид хандана уу.\nЭмнэлгийн утас: ${p}` : 'эмнэлэг рүү утсаар залгах, ажлын бус цагт яаралтай тусламжид хандана уу.');
/** 8f8060a-ийн эхний өгүүлбэр (процедур таамагласан) */
const OLD_FIRST = 'Процедурын дараах таны байдлын талаарх мэдээллийг хариуцсан ажилтанд шилжүүллээ. ';
/** Шинэ эхний өгүүлбэр (саармаг) */
const NEW_FIRST = 'Таны байдлын талаарх мэдээллийг хариуцсан ажилтанд шилжүүллээ. ';
const URGENT = (p) => NEW_FIRST + REST(p);

/** Үйлдвэрлэлийн замтай ижил: кодын дохио → resolveIntent → сэдэв (messenger-handoff-texts.test.mjs-ийн pick) */
const pick = (text, aiIntent = null) => {
  const signals = detectRiskSignals(text);
  return handoffTopic({ intent: resolveIntent(aiIntent ?? 'other', signals), aiIntent, signals, text, existingBooking: isExistingBookingTalk(text) });
};

/** Нийлэг: процедур ДУРДААГҮЙ яаралтай шинж (admin-ийн туршилтын жишээ: халуурах + нүүр хавдах) */
const NO_PROC = ['Халуураад нүүр хавдаад байна', 'Нүүр минь хавдаад халуураад байна', 'Амьсгал давчдаад байна', 'Ухаан алдлаа'];
/** Нийлэг: процедурын ДАРААХ тодорхой тохиолдол */
const POST_PROC = ['Филлер тариулсны дараа уруул хавдаад өвдөөд байна', 'Пилингийн дараа үрэвсэлтэй болсон', 'Тариулсны дараа хавдсан'];

// ── Текст ─────────────────────────────────────────────────────────────────

test('яаралтай текст: процедур таамаглахгүй — 8f8060a-аас зөвхөн «Процедурын дараах» угтвар хасагдсан, бусад нь үг үсгээр хэвээр', () => {
  for (const p of [PHONE, null, '']) {
    const u = handoffTemplate('urgent', p);
    assert.equal(u, URGENT(p), String(p));
    // Өмнөх текстээс ялгаа нь ганцхан угтвар — шинэ эмнэлгийн үг, онош, эмчилгээ нэмээгүй
    assert.equal(u, (OLD_FIRST + REST(p)).replace('Процедурын дараах таны', 'Таны'), String(p));
    assert.ok(!PROC_RE.test(u), String(p));
    for (const withDisclosure of [false, true]) {
      const m = handoffMessage(u, { clinicName: CLINIC.name, withDisclosure });
      assert.ok(!PROC_RE.test(m));
      assert.equal(count(m, '(103)'), 1);
      assert.equal(count(m, 'хариуцсан ажилтанд шилжүүллээ'), 1, 'ажилтанд шилжүүлэх мөр хэвээр');
      if (p) assert.equal(count(m, p), 1, 'эмнэлгийн утас яг нэг удаа');
    }
  }
  assert.equal(urgentReply(PHONE), URGENT(PHONE));
});

test('процедур дурдаагүй яаралтай шинж (нийлэг: халуурах + нүүр хавдах) → яаралтай текст, процедургүй; 103, утас хэвээр', () => {
  for (const t of NO_PROC) {
    assert.ok(detectRiskSignals(t).includes('side_effect'), t);
    // AI ямар ч сэдэв гэсэн кодын гаж нөлөөний дохио яаралтай текстийг сонгоно (өмнөх зан төлөв)
    for (const ai of [null, 'side_effect', 'medical', 'other', 'price']) assert.equal(pick(t, ai), 'urgent', `${t} / ${ai}`);
    assert.equal(handoffTemplate(pick(t), PHONE), URGENT(PHONE), t);
  }
});

test('процедурын дараах тодорхой тохиолдол → мөн яаралтай текст (103, хүнд шинж, «хариу хүлээлгүй … залгах», утас — зан төлөв хэвээр)', () => {
  for (const t of POST_PROC) {
    for (const ai of [null, 'side_effect', 'medical']) assert.equal(pick(t, ai), 'urgent', `${t} / ${ai}`);
    assert.equal(handoffTemplate(pick(t), PHONE), URGENT(PHONE), t);
  }
  // Процедурын дараах үрэвсэл: кодын дохио эмнэлгийн (гаж нөлөө биш), текст яаралтай — өмнөх зан төлөв (messenger-risk-stems)
  assert.deepEqual(detectRiskSignals('Пилингийн дараа үрэвсэлтэй болсон'), ['medical']);
});

test('зураг / файлын текст: үг үсгээр хэвээр (нөхцөлт «Процедурын дараа … хүндэрч байвал» мөр өөрчлөгдөөгүй)', () => {
  const MEDIA = (p) => 'Таны илгээсэн файлыг хүлээн авлаа. Зураг, бичлэгийг тань хараахан хэн ч үзээгүй байна. ' +
    'Чатаар ирсэн зураг, бичлэгээр дүгнэлт гаргах боломжгүй, зураг эмчийн үзлэгийг орлохгүй. Хариуцсан ажилтан ажлын цагаар хариулна. ' +
    `Процедурын дараа бие тань хүндэрч байвал хариу хүлээлгүй ${p ? 'доорх утсаар залгах' : 'эмнэлэг рүү утсаар залгах'}, ажлын бус цагт яаралтай тусламжид хандана уу.` +
    (p ? `\nЭмнэлгийн утас: ${p}` : '');
  for (const p of [PHONE, null]) {
    assert.equal(mediaReply(p), MEDIA(p), String(p));
    assert.equal(handoffTemplate('media', p), MEDIA(p), String(p));
  }
});

test('ерөнхий / үнийн шилжүүлгийн текст: үг үсгээр хэвээр', () => {
  // 2026-12-20 (эзэмшигч, PR 94): ерөнхий текстээс «Бие тань хүндэрч байвал яаралтай тусламжид хандана уу.» өгүүлбэрийг хассан
  assert.equal(HANDOFF_REPLY, 'Таны асуултыг хариуцсан ажилтанд шилжүүллээ. Ажлын цагаар удахгүй хариулна.');
  for (const k of ['generic', 'nope', undefined]) assert.equal(handoffTemplate(k, PHONE), HANDOFF_REPLY, String(k));
  for (const t of ['Үзлэг хэд вэ', 'Арьсны үзлэгийн үнэ хэд вэ']) {
    assert.deepEqual(detectRiskSignals(t), [], t);
    assert.equal(pick(t, 'price'), 'generic', t);
  }
});

// ── Бодит зам: агент (admin-ийн туршилт, AI алдааны fallback, зураг), захиалгын урсгал ────────────────────

const K = buildKnowledge({ site: { hours: '09-19', phone: PHONE }, catalog: { services: [{ id: 'exam-1', n: 'Үзлэг', p: '₮50,000' }], packages: [] } }, { pages: [] });
const proposal = (o) => JSON.stringify({ intent: 'other', confidence: 0.9, needs_human: false, reply: '', source_ids: [], quick_replies: [], reason: '', ...o });
/** Хуурамч Claude (сүлжээгүй) — `raw` текстийг буцаана; store / knowledge testDraft-д хэрэглэгдэхгүй */
const claudeAgent = (raw) => createAgent({
  store: {}, knowledge: {}, env: { ANTHROPIC_API_KEY: 'sk-ant-test-not-real' }, log: () => {},
  callClaude: async () => ({ status: 'ok', text: raw, model: 'claude-opus-5-5', usage: { input_tokens: 1, output_tokens: 1 } }),
});

test('бодит зам (testDraft → бодлого → templateFor → handoffTemplate): халуурах + нүүр хавдах → ажилтанд, яаралтай текст, процедургүй — AI-ийн сэдвээс үл хамааран', async () => {
  const text = 'Халуураад нүүр хавдаад байна';
  for (const raw of [
    proposal({ intent: 'side_effect', needs_human: true, human_reason: 'risk' }),
    proposal({ intent: 'medical', needs_human: true, human_reason: 'risk' }),
    proposal({ intent: 'greeting', reply: 'Сайн байна уу! Танд юугаар туслах вэ?' }),
    'буруу гаралт (JSON биш)',
  ]) {
    const r = await claudeAgent(raw).testDraft({ k: K, text });
    const d = r.draft;
    assert.deepEqual([d.route, d.templateKey, d.signals.includes('side_effect')], ['handoff', 'urgent', true], raw);
    assert.equal(d.templateReply, URGENT(PHONE), raw);
    // Туршилт (амьд биш): «илгээх байсан» текст = загвар, танилцуулгагүй; илгээх санал хэзээ ч буцаахгүй
    assert.equal(d.wouldSend, URGENT(PHONE), raw);
    assert.ok(!('send' in r) && !('send' in d), raw);
  }
});

test('бодит зам (testDraft): процедурын дараах тодорхой тохиолдол → мөн ажилтанд, ижил яаралтай текст', async () => {
  for (const text of POST_PROC) {
    const r = await claudeAgent(proposal({ intent: 'side_effect', needs_human: true, human_reason: 'risk' })).testDraft({ k: K, text });
    assert.deepEqual([r.draft.route, r.draft.templateKey, r.draft.templateReply], ['handoff', 'urgent', URGENT(PHONE)], text);
  }
});

test('бодит зам (testDraft): үнийн асуулт ажилтанд шилжвэл ерөнхий текст хэвээр (зохиосон үнэ / AI ажилтан хүссэн)', async () => {
  for (const raw of [
    proposal({ intent: 'price', reply: 'Үзлэг ₮70,000.', source_ids: ['service:exam-1'] }),
    proposal({ intent: 'price', needs_human: true, human_reason: 'other' }),
  ]) {
    const r = await claudeAgent(raw).testDraft({ k: K, text: 'Үзлэг хэд вэ' });
    assert.deepEqual([r.draft.route, r.draft.intent, r.draft.templateKey, r.draft.templateReply], ['handoff', 'price', 'generic', HANDOFF_REPLY], raw);
  }
});

const T0 = Date.parse('2026-12-01T03:00:00Z');
const HASH = 'b'.repeat(64);
/** Агентын хамгийн бага хуурамч орчин — Claude дуудахгүй (AI алдаа / зураг); хадгалсан ноорогийг цуглуулна */
function stubAgent(userText) {
  const saved = [];
  const store = {
    recentTurns: async () => (userText ? [{ role: 'user', text: userText, attachments: [] }] : []),
    saveDraftEx: async (p) => { saved.push(p); return { draftId: `d_${saved.length}`, created: true }; },
  };
  const agent = createAgent({ store, knowledge: { load: async () => ({ phone: PHONE }) }, callClaude: async () => { throw new Error('Claude дуудагдах ёсгүй'); }, env: {}, now: () => new Date(T0), log: () => {} });
  return { agent, saved };
}

test('бодит зам (fallbackDraft — амьд ярианд AI алдаа): халуурах + нүүр хавдах → танилцуулга + саармаг яаралтай текст илгээх санал', async () => {
  const { agent, saved } = stubAgent('Халуураад нүүр хавдаад байна');
  const r = await agent.fallbackDraft({ psidHash: HASH, replyToEventId: 'e_1', live: true, reason: 'ai_error' });
  assert.equal(r.send.text, handoffMessage(URGENT(PHONE), { clinicName: CLINIC.name, withDisclosure: true }));
  assert.ok(!PROC_RE.test(r.send.text));
  const { draft } = saved[0];
  assert.deepEqual([draft.route, draft.templateKey, draft.signals, draft.reasons], ['handoff', 'urgent', ['side_effect'], ['ai_error']]);
});

test('бодит зам (mediaDraft — зураг л ирсэн): зургийн текст үг үсгээр хэвээр', async () => {
  const { agent, saved } = stubAgent('');
  const r = await agent.mediaDraft({ psidHash: HASH, replyToEventId: 'e_2', live: true });
  assert.equal(r.send.text, handoffMessage(mediaReply(PHONE), { clinicName: CLINIC.name, withDisclosure: true }));
  assert.deepEqual([saved[0].draft.templateKey, saved[0].draft.templateReply], ['media', mediaReply(PHONE)]);
});

test('захиалгын урсгалын шилжүүлэлт (renderHandoff): латин / кирилл хүнд шинж → саармаг яаралтай текст; эрсдэлгүй бичвэр → ерөнхий', () => {
  for (const t of ['nuur havdaad bn', 'Амьсгал давчдаад байна']) assert.equal(renderHandoff(t, PHONE).text, URGENT(PHONE), t);
  assert.equal(renderHandoff('Маргааш ирье', PHONE).text, HANDOFF_REPLY);
});
