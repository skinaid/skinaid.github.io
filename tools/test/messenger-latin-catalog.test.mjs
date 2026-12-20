// Messenger AI — латин бичвэрийн хил (2026-12-20): latin-catalog.js (А: бүхэлдээ латин → каталогийн загвар хариу; Б: холимог →
// ГАНЦ мөр + хаалттай жагсаалт + иш тулгалт), policy.js scriptCheck / decideReplyWithCatalog, agent.js (илгээх текст = шалгагдсан
// санал). СИНТЕТИК өгөгдөл л (жинхэнэ чат, хувийн мэдээлэл БАЙХГҮЙ). Firestore = санах ойн хуурамч сервер, Claude ба Meta = хуурамч
// дуудлага. Сүлжээгүй.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createFakeFirestore } from './_fake-firestore.mjs';
import { createFirestore, encodeFields } from '../../api/_lib/firestore.js';
import { createStore } from '../../api/_lib/store.js';
import { buildKnowledge, createKnowledge } from '../../api/_lib/knowledge.js';
import { createAgent } from '../../api/_lib/agent.js';
import { createPipeline } from '../../api/_lib/pipeline.js';
import { createWebhookHandlers } from '../../api/_lib/webhook.js';
import { createOutbound } from '../../api/_lib/outbound.js';
import { MESSENGER_MODEL } from '../../api/_lib/claude.js';
import { psidHash } from '../../api/_lib/social/meta-events.js';
import { aiIntro, HANDOFF_REPLY, urgentReply } from '../../api/_lib/social/disclosure.js';
import { detectRiskSignals, isForeignScript } from '../../api/_lib/social/intents.js';
import { decideReply, decideReplyWithCatalog, readableScript, scriptCheck } from '../../api/_lib/social/policy.js';
import { hasBlocking, lintDraft } from '../../api/_lib/guardrails.js';
import {
  LATIN_CATALOG_VOCAB, LATIN_MAX_CHARS, latinCatalogAnswer, latinCatalogCandidate, latinCatalogMatch, latinCatalogPrice, latinCatalogReply,
  latinSignature, latinSoundKey, mixedCatalogSources, mixedCatalogText,
} from '../../api/_lib/social/latin-catalog.js';

// ── Синтетик каталог ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const SITE = { hours: 'Өдөр бүр 09:00-19:00', phone: '7600-0505', promoEnabled: true, bookingEnabled: true };
/** settings/catalog хэлбэр: тайлбарт эмнэлзүйн амлалт (загварт хэзээ ч орохгүй), «-с» үнэ, үнэгүй, хувилбартай, нуусан мөр,
 *  ижил латин үгтэй / ойролцоо нэртэй мөрүүд */
const CATALOG = {
  services: [
    { id: 'tca', n: 'TCA Peel', d: '100% үр дүнтэй, өвдөлтгүй, нэг удаад л арилна', t: '40 мин', p: '₮120,000' },
    { id: 'aha', n: 'AHA Peel', p: '₮80,000' },
    { id: 'pink', n: 'Pink тарилга', d: 'Гэрэлтүүлэх тарилга', p: '₮250,000' },
    { id: 'chanel', n: 'Chanel тарилга', p: '₮280,000' },
    { id: 'botox1', n: 'Botox 1 тун', p: '₮35,000' },
    { id: 'botoks', n: 'Ботокс', p: '₮350,000' },
    { id: 'glut1200', n: 'Glutathione 1200 дусал', p: '462,000₮' },
    { id: 'glut600', n: 'Glutathione 600 дусал', p: '₮300,000' },
    { id: 'cbglow', n: 'Cellbooster Glow', p: '₮300,000-с' },
    { id: 'bikini', n: 'Diode лазер - Bikini', p: '₮150,000' },
    { id: 'face', n: 'Diode лазер - Нүүр', p: '₮100,000' },
    { id: 'mono', n: 'Mono Thread', d: '10 эсвэл 20 ширхэг', p: '₮400,000', v: [{ n: '10 ширхэг', p: '₮400,000', d: 'Өвдөлтгүй' }, { n: '20 ширхэг', p: '₮700,000' }] },
    { id: 'vivace', n: 'VIVACE Needle RF', p: 'Үнийг эмч хэлнэ' },
    { id: 'juvelook', n: 'Juvelook Pro', p: '₮500,000', hidden: true },
  ],
  packages: [{ id: 'glow', name: 'Glow багц', price: '₮500,000' }],
};
/** «Botox» бүтэн нэртэй каталог — нэр таарсан ч кирилл үлдэгдэл (шинж) ажилтанд очихыг шалгана */
const CATALOG_BOTOX = { services: [{ id: 'botox', n: 'Ботокс (Botox) тарилга', p: '₮350,000' }, { id: 'tca', n: 'TCA Peel', p: '₮120,000' }], packages: [] };
/** Латин үгстэй синтетик FAQ — мэдлэгт байгаа нь «ойлгосон» гэсэн үг БИШ (хуучин хил эдгээрийг «танигдсан» гэдэг байв) */
const KB_LATIN = { title: 'Latin FAQ', body: 'swelling allergy PDRN refund pregnant havdsan haluun thread mono', status: 'published', updatedBy: 'test' };
const know = (catalog = CATALOG) => buildKnowledge({ site: SITE, catalog, kb: [{ id: 'kb_latin', data: KB_LATIN }] }, { pages: [] }).catalog;
const C = know();
const CB = know(CATALOG_BOTOX);
const ROWS = C.catalogRows;
const K = C.knowledgeText;
const TCA = 'Манайд «TCA Peel» үйлчилгээний үнэ ₮120,000.';
const TCA_EXISTS = 'Тийм, манайд «TCA Peel» үйлчилгээ байгаа.';
const TCA_AI = 'TCA Peel-ийн үнэ ₮120,000.';

const prop = (over = {}) => ({ intent: 'price', confidence: 0.9, needs_human: false, reply: TCA_AI, source_ids: ['service:tca'], quick_replies: [], reason: '', ...over });
/** agent.js-ийн decideReplyWithCatalog-д өгдөг оролттой ижил хэлбэр («Автомат», бот ярьж буй) */
const input = (userText, p = {}, over = {}, cat = C) => ({
  mode: 'auto', conversationState: 'bot', userText, proposal: prop(p), knownSourceIds: cat.facts.map((f) => f.id), allowedAmounts: cat.allowedAmounts,
  allowedPercents: cat.allowedPercents, knowledgeText: cat.knowledgeText, facts: cat.facts, catalogRows: cat.catalogRows, ...over,
});
const match = (text, rows = ROWS) => latinCatalogMatch({ text, rows });

// ── А зам: тааруулалт ─────────────────────────────────────────────────────────────────────────────────────────────────────────

test('каталогийн мөр: бүтэцтэй нэр, үнэ, хувилбарын тоо; нуусан мөр байхгүй; LLM-ийн баримттай ижил id', () => {
  const byId = Object.fromEntries(ROWS.map((r) => [r.id, r]));
  assert.deepEqual(byId['service:tca'], { id: 'service:tca', name: 'TCA Peel', price: '₮120,000', variants: 0 });
  assert.equal(byId['service:mono'].variants, 2);
  assert.equal(byId['service:vivace'].price, '', 'дүнгүй үнэ → хоосон');
  assert.equal(byId['service:cbglow'].price, '₮300,000-с');
  assert.ok(!byId['service:juvelook'], 'нуусан мөр');
  assert.deepEqual(byId['package:glow'], { id: 'package:glow', name: 'Glow багц', price: '₮500,000', variants: 0 });
  const factIds = new Set(C.facts.map((f) => f.id));
  for (const r of ROWS) assert.ok(factIds.has(r.id), r.id);
});

test('дуудлагын түлхүүр алдагдалтай (punk = pink) — ЗӨВХӨН татгалзахад; тааруулалт ЯГ нэрээр, ойролцоо бичлэг → ажилтанд', () => {
  assert.equal(latinSoundKey('punk'), latinSoundKey('pink'));
  assert.equal(latinSoundKey('botox'), latinSoundKey('ботокс'));
  assert.equal(latinSoundKey('Дусал'), 'tsl');
  assert.equal(latinSoundKey('ß'), null);
  assert.deepEqual(latinSignature('Glutathione 1200 дусал'), { tokens: ['glutathione', '1200'], words: ['glutathione'] });
  assert.deepEqual(latinSignature('Ботокс (Botox) тарилга'), { tokens: ['botox'], words: ['botox'] });
  assert.deepEqual(latinSignature('Ботокс'), { tokens: [], words: [] });
  assert.deepEqual(latinSignature('Froïka Glow'), { tokens: ['froika', 'glow'], words: ['froika', 'glow'] });
  assert.deepEqual(latinSignature('Straße'), { tokens: [], words: [] }, 'ASCII-д буухгүй үсэг → тааруулахгүй');
  for (const t of ['punk une hed ve', 'pank une hed ve', 'ponk une hed ve', 'pinky une hed ve', 'pin une hed ve', 'botax une hed ve', 'botoks une hed ve',
    'tca pil une hed ve', 'tcapeel une hed ve', 'peel une hed ve']) {
    assert.equal(match(t).why, 'no_service', t);
  }
});

test('А зам: ойлгосон асуулт → асуултын төрлөөр загвар (үнэ / байгаа / хоёулаа), каталогийн нэр + ганц тодорхой үнэ', () => {
  const both = 'Тийм, манайд «TCA Peel» үйлчилгээ байгаа, үнэ нь ₮120,000.';
  for (const [text, question, reply] of [
    ['TCA Peel une hed ve', 'price', TCA],
    ['tca peel une hed ve?', 'price', TCA],
    ['Sain bn uu. TCA Peel une hed ve? Bayarlalaa', 'price', TCA],
    ['TCA Peel-iin une ni hed ve', 'price', TCA],
    ['TCA Peel\nune hed ve', 'price', TCA],
    ['tanaid TCA Peel baigaa yu', 'exists', TCA_EXISTS],
    ['TCA Peel tanaid hiideg uu', 'exists', TCA_EXISTS],
    ['TCA Peel bga uu, une ni hed ve', 'both', both],
    ['TCA Peel une hed ve, baigaa yu', 'both', both],
    ['AHA Peel une ymar ve', 'price', 'Манайд «AHA Peel» үйлчилгээний үнэ ₮80,000.'],
    ['Glutathione 1200 une hed ve', 'price', 'Манайд «Glutathione 1200 дусал» үйлчилгээний үнэ ₮462,000.'],
    ['glutathione 600 une hed ve', 'price', 'Манайд «Glutathione 600 дусал» үйлчилгээний үнэ ₮300,000.'],
    ['Botox 1 une hed ve', 'price', 'Манайд «Botox 1 тун» үйлчилгээний үнэ ₮35,000.'],
    ['diode bikini une hed ve', 'price', 'Манайд «Diode лазер - Bikini» үйлчилгээний үнэ ₮150,000.'],
    ['Mono Thread baigaa yu', 'exists', 'Тийм, манайд «Mono Thread» үйлчилгээ байгаа.'],
  ]) {
    const c = latinCatalogCandidate({ text, rows: ROWS });
    assert.equal(c.ok, true, `${text}: ${c.why}`);
    assert.equal(c.question, question, text);
    assert.equal(c.reply, reply, text);
  }
});

test('А зам: «хэд» дангаараа, давтамж / нэгж, асуултын хэлбэр — үнэ гэж таамаглахгүй, ажилтанд (шалтгаантай)', () => {
  for (const [text, why] of [
    ['TCA Peel hed ve', 'ambiguous_question'],
    ['TCA Peel heden ve', 'ambiguous_question'],
    ['TCA Peel hed baigaa ve', 'ambiguous_question'],
    ['TCA Peel ymar baigaa ve', 'ambiguous_question'],
    ['TCA Peel ymar hiideg ve', 'ambiguous_question'],
    ['TCA Peel hed udaa hiilgeh ve', 'extra_word'],
    ['TCA Peel heden udaa ve', 'extra_word'],
    ['TCA Peel hed minut ve', 'extra_word'],
    ['TCA Peel hed tun ve', 'extra_word'],
    ['TCA Peel unetei yu', 'extra_word'],
    ['TCA Peel gej yu ve', 'extra_word'],
    ['TCA Peel medeelel', 'extra_word'],
    ['TCA Peel yu hiideg ve', 'question_form'],
    ['TCA Peel sain baigaa yu', 'question_form'],
    ['TCA Peel hiideg yu ve', 'question_form'],
    ['TCA Peel une yu', 'question_form'],
    ['une hed ve TCA Peel', 'question_form'],
    ['TCA Peel-iin baigaa yu', 'question_form'],
    ['TCA Peel une hed ve une hed ve', 'question_form'],
    ['TCA Peel baigaa yu baigaa yu', 'question_form'],
    ['TCA Peel ve', 'no_question'],
    ['TCA Peel yu ve', 'no_question'],
    ['TCA Peel', 'no_question'],
    ['une hed ve', 'no_service'],
  ]) {
    assert.equal(match(text).why, why, text);
  }
});

test('А зам: тоон тодотгол нэртэйгээ холбоотой — орхисон, өөр байрлалд, давтсан, нэрээс гадуур цифр → ажилтанд', () => {
  const LONE = [{ id: 'service:g', name: 'Glutathione 1200 дусал', price: '462,000₮', variants: 0 }];
  for (const [text, why] of [
    ['Glutathione une hed', 'qualifier'],
    ['glutathione une hed ve', 'qualifier'],
    ['glutathione une 1200 hed ve', 'qualifier'],
    ['1200 glutathione une hed ve', 'qualifier'],
    ['glutathione 1200 une hed ve 1200', 'qualifier'],
    ['glutathione 1200 1200 une hed ve', 'qualifier'],
    ['glutathione 12000 une hed ve', 'qualifier'],
    ['glutathione 120 une hed ve', 'qualifier'],
    ['glutathione 1200 2 une hed ve', 'qualifier'],
    ['glutathione 1200 glutathione 1200 une hed ve', 'multiple_services'],
  ]) {
    assert.equal(match(text, LONE).why, why, text);
  }
  assert.equal(latinCatalogCandidate({ text: 'glutathione 1200 une hed ve', rows: LONE }).reply, 'Манайд «Glutathione 1200 дусал» үйлчилгээний үнэ ₮462,000.');
  // Хоёр хүч (1200 / 600) — хүчгүй асуулт аль нь гэдэг тодорхойгүй; тун орхисон Botox; нэргүй тоо
  for (const text of ['glutathione une hed ve', 'botox une hed ve', 'TCA Peel 2 une hed ve', 'TCA Peel une hed ve 2 udaa']) assert.equal(match(text).why, 'qualifier', text);
});

test('А зам: хоёр үйлчилгээ, ижил нэртэй мөр, өөр мөрийг ч заадаг нэр (кирилл / багц) → ажилтанд', () => {
  for (const text of ['TCA Peel Pink une hed ve', 'Pink Chanel une hed ve', 'pink chanel baigaa yu', 'TCA Peel une hed ve TCA Peel', 'tca peel aha peel une hed ve']) {
    assert.equal(match(text).why, 'multiple_services', text);
  }
  assert.equal(match('diode une hed ve').why, 'family', 'Diode лазер - Нүүр ба - Bikini');
  const fam = [{ id: 'service:pink', name: 'Pink тарилга', price: '₮250,000', variants: 0 }, { id: 'service:pank', name: 'Панк тарилга', price: '₮90,000', variants: 0 }];
  assert.equal(match('pink une hed ve', fam).why, 'family', 'кирилл нэртэй ойролцоо мөр');
  const bot = [{ id: 'service:b1', name: 'Botox', price: '₮35,000', variants: 0 }, { id: 'package:b', name: 'Ботокс багц', price: '₮300,000', variants: 0 }];
  assert.equal(match('botox une hed ve', bot).why, 'family', 'багц');
  const dup = [{ id: 'service:a', name: 'TCA Peel', price: '₮120,000', variants: 0 }, { id: 'service:b', name: 'TCA Peel', price: '₮150,000', variants: 0 }];
  assert.equal(match('tca peel une hed ve', dup).why, 'ambiguous_service');
});

test('А зам: үгүйсгэл, зөвшөөрөл, нэмсэн эрсдэлтэй / танихгүй / каталогт байдаг ч хамааралгүй үг → ажилтанд', () => {
  for (const text of ['TCA Peel bish une hed ve', 'TCA Peel ugui', 'TCA Peel une hed ve no', 'TCA Peel une hed ve za', 'ok TCA Peel une hed ve',
    'TCA Peel une hed ve havdsan', 'TCA Peel une hed ve swelling', 'TCA Peel une hed ve thread', 'TCA Peel une hed ve mono', 'TCA Peel une hed ve pregnant',
    'TCA Peel une hed ve refund', 'TCA Peel une hed ve kfc', 'TCA Peel une hed ve tarilga', 'TCA Peel hiilgesnees hoish nuur havdaad bn']) {
    assert.equal(match(text).why, 'extra_word', text);
  }
});

test('А зам: үл үзэгдэх / тэг өргөнтэй тэмдэгт, BOM, NBSP, бүтэн өргөн, хуурамч кирилл үсэг, хослох тэмдэг, эможи → ажилтанд', () => {
  for (const text of ['TCA\u200b Peel une hed ve', '\ufeffTCA Peel une hed ve', 'TCA Pe\u00adel une hed ve', 'TCA\u00a0Peel une hed ve', 'ＴＣＡ Peel une hed ve',
    'ТСА Peel une hed ve', 'TCA Pe\u0301el une hed ve', '\u202eTCA Peel une hed ve', 'TCA Peel une hed ve 🙂', 'TCA Peel une hed ve [утас]', 'TCA Peel 价格',
    'TCA Peel une hed ve\u2028', 'TCA Peel une hed vé']) {
    assert.equal(match(text).why, 'characters', JSON.stringify(text));
  }
  assert.equal(match('').why, 'length');
  assert.equal(match('   ').why, 'length');
  assert.equal(match(`TCA Peel une hed ve ${'a'.repeat(LATIN_MAX_CHARS)}`).why, 'length');
  assert.equal(match(`${'sain bn uu '.repeat(6)}TCA Peel une hed ve`).why, 'length', '20-оос олон токен');
  assert.equal(match('TCA Peel une hed ve', []).why, 'no_services');
  assert.equal(latinCatalogMatch({ text: 'TCA Peel une hed ve' }).why, 'no_services', 'мөр өгөөгүй');
  assert.equal(match('TCA Peel une hed ve', [{ id: 'service:x', name: 'Ботокс' }, { id: 'package:tca', name: 'TCA Peel' }]).why, 'no_services', 'латин нэртэй үйлчилгээ алга');
});

test('загвар: бүтэцтэй талбар л — «-с», хоёр дүн, тайлбартай, дүнгүй үнэ, хувилбар, хачин нэр, багц → ажилтанд; тайлбар / хувилбар хэзээ ч хуулахгүй', () => {
  const row = (over = {}) => ({ id: 'service:tca', name: 'TCA Peel', price: '₮120,000', variants: 0, ...over });
  assert.deepEqual(latinCatalogReply(row(), 'price'), { ok: true, why: '', reply: TCA });
  for (const [over, question, why] of [
    [{ price: '₮300,000-с' }, 'price', 'price_format'],
    [{ price: '₮120,000 – ₮150,000' }, 'price', 'price_format'],
    [{ price: '₮120,000 (1 удаа)' }, 'price', 'price_format'],
    [{ price: 'Үнийг эмч хэлнэ' }, 'price', 'price_format'],
    [{ price: '₮999' }, 'price', 'price_format'],
    [{ price: '₮1,000,000,000' }, 'price', 'price_format'],
    [{ price: '' }, 'price', 'no_price'],
    [{ price: undefined }, 'both', 'no_price'],
    [{ variants: 2 }, 'price', 'variants'],
    [{ variants: undefined }, 'both', 'variants'],
    [{ name: 'TCA  Peel' }, 'price', 'name_format'],
    [{ name: 'TCA Peel\nМөн 100% баталгаатай' }, 'exists', 'name_format'],
    [{ name: 'TCA Peel 🙂' }, 'exists', 'name_format'],
    [{ name: ' TCA Peel' }, 'exists', 'name_format'],
    [{ name: '12' }, 'exists', 'name_format'],
    [{ id: 'package:glow' }, 'price', 'not_service'],
    [{ id: 'service:' }, 'exists', 'not_service'],
    [{}, 'other', 'question'],
  ]) {
    assert.equal(latinCatalogReply(row(over), question).why, why, JSON.stringify([over, question]));
  }
  // Байгаа эсэхийн хариу үнэ, хувилбарыг хэрэглэхгүй
  assert.equal(latinCatalogReply(row({ price: '', variants: 3 }), 'exists').reply, TCA_EXISTS);
  assert.equal(latinCatalogPrice('462,000₮'), 462000);
  assert.equal(latinCatalogPrice('₮ 120000'), 120000);
  assert.equal(latinCatalogPrice('₮120,000.'), null);
  // Каталогийн мөрөөр: «-с», дүнгүй, хувилбартай (үнэ асуусан), нуусан
  for (const [text, why] of [['cellbooster glow une hed ve', 'price_format'], ['vivace needle rf une hed ve', 'no_price'], ['mono thread une hed ve', 'variants'],
    ['juvelook pro une hed ve', 'no_service'], ['juvelook pro baigaa yu', 'no_service']]) {
    assert.equal(latinCatalogCandidate({ text, rows: ROWS }).why, why, text);
  }
  for (const text of ['TCA Peel une hed ve', 'TCA Peel baigaa yu', 'mono thread baigaa yu', 'TCA Peel bga uu une hed ve']) {
    const c = latinCatalogCandidate({ text, rows: ROWS });
    assert.ok(c.ok, text);
    for (const bad of ['100%', 'өвдөлтгүй', 'Өвдөлтгүй', 'үр дүн', 'арилна', 'ширхэг', '40 мин']) assert.ok(!c.reply.includes(bad), `${text}: ${bad}`);
  }
});

test('хаалттай жагсаалт: үгүйсгэл, зөвшөөрөл, шинж, бие, мөнгө, ажилтан, давтамж, хугацаа, тохирох эсэхийн үг БАЙХГҮЙ; кодын дохиотой зөрчилгүй', () => {
  const v = LATIN_CATALOG_VOCAB;
  const latin = [...v.price, ...v.quantity, ...v.which, ...v.exists, ...v.yesno, ...v.end, ...v.tanai, ...v.genitive, ...v.courtesy.flatMap((p) => p.split(' '))];
  for (const w of latin) assert.match(w, /^[a-z]+$/, w);
  for (const w of ['ok', 'okay', 'za', 'tiim', 'yes', 'no', 'bish', 'ugui', 'udaa', 'tun', 'havdsan', 'haluun', 'butsaa', 'ajiltan', 'gej', 'medeelel', 'unetei', 'hezee',
    'haana', 'boloh', 'bolno', 'hiilgesen']) {
    assert.ok(!latin.includes(w), w);
  }
  const cy = Object.values(v.cyrillic).flat();
  for (const w of cy) assert.match(w, /^[а-яёөү]+$/, w);
  for (const w of ['за', 'тийм', 'үгүй', 'биш', 'халуун', 'халуунтай', 'хавдсан', 'улайсан', 'загатнах', 'өвдөж', 'өвдөлт', 'жирэмсэн', 'хүүхэд', 'буцаах', 'мөнгө',
    'гомдол', 'ажилтан', 'эмч', 'болох', 'болно', 'хийлгэсэн', 'хийлгээд', 'хийлгэж', 'хэзээ', 'хаана', 'удаа', 'дараа', 'харшил', 'тариулсан']) {
    assert.ok(!cy.includes(w), w);
  }
  for (const w of [...latin, ...cy]) assert.deepEqual(detectRiskSignals(w).filter((s) => s !== 'injection'), [], w);
});

test('latinCatalogAnswer: асуултын төрөл ↔ AI / кодын сэдэв, кодын дохио, ТЭР үйлчилгээний иш (өөр нь зөвхөн clinic), ЯГ загвар', () => {
  const ans = (over) => latinCatalogAnswer({ text: 'TCA Peel une hed ve', rows: ROWS, intent: 'price', aiIntent: 'price', signals: [], reply: TCA, sourceIds: ['service:tca'], ...over });
  assert.deepEqual(ans({}), { ok: true, why: '', serviceId: 'service:tca' });
  assert.equal(ans({ sourceIds: ['service:tca', 'clinic'] }).ok, true);
  for (const [over, why] of [
    [{ sourceIds: [] }, 'not_cited'],
    [{ sourceIds: ['service:pink'] }, 'not_cited'],
    [{ sourceIds: ['service:tca', 'service:pink'] }, 'other_source'],
    [{ sourceIds: ['service:tca', 'kb:kb_latin'] }, 'other_source'],
    [{ sourceIds: ['service:tca', 'hours'] }, 'other_source'],
    [{ aiIntent: 'booking' }, 'intent'],
    [{ intent: 'service_info' }, 'intent'],
    [{ signals: ['side_effect'] }, 'signals'],
    [{ reply: TCA_AI }, 'reply_not_catalog'],
    [{ reply: `${TCA} Мөн Pink тарилга хийдэг.` }, 'reply_not_catalog'],
    [{ text: 'TCA Peel hed ve' }, 'ambiguous_question'],
  ]) {
    assert.equal(ans(over).why, why, JSON.stringify(over));
  }
  // Байгаа эсэх → service_info л; хоёулаа → аль нь ч
  const ex = (aiIntent, intent = aiIntent) => latinCatalogAnswer({ text: 'TCA Peel baigaa yu', rows: ROWS, intent, aiIntent, reply: TCA_EXISTS, sourceIds: ['service:tca'] });
  assert.equal(ex('service_info').ok, true);
  assert.equal(ex('price').why, 'intent');
  assert.equal(ex('service_info', 'price').why, 'intent');
  const bothReply = 'Тийм, манайд «TCA Peel» үйлчилгээ байгаа, үнэ нь ₮120,000.';
  for (const i of ['price', 'service_info']) {
    assert.equal(latinCatalogAnswer({ text: 'TCA Peel baigaa yu une hed ve', rows: ROWS, intent: i, aiIntent: i, reply: bothReply, sourceIds: ['service:tca'] }).ok, true, i);
  }
});

// ── Б зам: холимог мессеж ─────────────────────────────────────────────────────────────────────────────────────────────────────

test('Б зам: кирилл өгүүлбэр + ГАНЦ мөрийн бүтэн латин нэр, хаалттай жагсаалт — энгийн аюулгүй асуулт хэвээр', () => {
  for (const [text, serviceId] of [
    ['TCA Peel хэд вэ', 'service:tca'],
    ['TCA Peel-ийн үнэ хэд вэ', 'service:tca'],
    ['TCA Peelийн үнэ хэд вэ', 'service:tca'],
    ['Сайн байна уу, TCA Peel байгаа юу', 'service:tca'],
    ['TCA Peel хэр үнэтэй вэ', 'service:tca'],
    ['sain bn uu TCA Peel хэд вэ', 'service:tca'],
    ['TCA Peel цаг захиалъя', 'service:tca'],
    ['Pink тарилгын үнэ хэд вэ', 'service:pink'],
    ['Glutathione 1200 дусал хэд вэ', 'service:glut1200'],
    ['Diode лазер Bikini үнэ хэд вэ', 'service:bikini'],
    ['Botox 1 тун хэд вэ', 'service:botox1'],
  ]) {
    assert.deepEqual(mixedCatalogText({ text, rows: ROWS }), { ok: true, why: '', serviceId }, text);
  }
});

test('Б зам: хэсэгчилсэн нэр, хоёр үйлчилгээ, мөр хооронд үг холих, өөр мөрийн кирилл нэр, тодорхойгүй сэдэв → ажилтанд (шалтгаантай)', () => {
  for (const [text, why] of [
    ['Peel хэд вэ', 'no_service'],
    ['TCA хэд вэ', 'no_service'],
    ['TCA Pink хэд вэ', 'extra_word'],
    ['Pink, Chanel хэд вэ', 'multiple_services'],
    ['Pink болон Chanel тарилга хэд вэ', 'multiple_services'],
    ['TCA Peel, AHA Peel хоёрын үнэ', 'multiple_services'],
    ['TCA Peel ботокс хэд вэ', 'extra_word'],
    ['TCA Peel Пинк хэд вэ', 'extra_word'],
    ['Glutathione хэд вэ', 'qualifier'],
    ['Glutathione 1200 дусал 2 хэд вэ', 'qualifier'],
    ['Botox хэд вэ', 'qualifier'],
    ['Diode хэд вэ', 'family'],
    ['Glow багц хэд вэ', 'family'],
    ['TCA Peel хaвдсaн', 'mixed_word'],
    ['okей TCA Peel', 'mixed_word'],
    ['TCA Peel тарилга', 'no_question'],
    ['Сайн байна уу TCA Peel', 'no_question'],
    ['TCA Peel хэд хийлгэх вэ', 'ambiguous_question'],
    ['TCA Peel хэр вэ', 'ambiguous_question'],
    ['TCA Peel ямар вэ', 'ambiguous_question'],
    ['TCA Peel байгаа юу, хэд вэ', 'ambiguous_question'],
    ['TCA Peel хийлгэж болох уу', 'extra_word'],
    ['TCA Peel хэзээ хийлгэх вэ', 'extra_word'],
    ['TCA Peel no хэд вэ', 'extra_word'],
    ['ok TCA Peel хэд вэ', 'extra_word'],
    ['TCA Peel swelling хэд вэ', 'extra_word'],
    ['TCA Peel 🙂 хэд вэ', 'characters'],
    ['TCA Peel хэд вэ [утас]', 'characters'],
    ['TCA\u200b Peel хэд вэ', 'characters'],
    ['TCA Peel хэд вэ\u00a0', 'characters'],
  ]) {
    assert.equal(mixedCatalogText({ text, rows: ROWS }).why, why, text);
  }
  assert.equal(mixedCatalogText({ text: 'TCA Peel хэд вэ' }).why, 'no_services', 'мөр өгөөгүй → fail-closed');
  assert.equal(mixedCatalogText({ text: 'Botox халуунтай байна', rows: CB.catalogRows }).why, 'extra_word', 'нэр бүтэн таарсан ч «халуунтай»');
});

test('Б зам, хуучинтай харьцуулалт: нэр таарсан холимог мессежийн шинж / танихгүй үлдэгдэл — хуучин хил (isForeignScript + дохио) ДАВУУЛДАГ, одоо ажилтанд', () => {
  const botoxAi = { reply: 'Ботокс (Botox) тарилгын үнэ ₮350,000.', source_ids: ['service:botox'] };
  for (const [text, p, cat] of [
    ['Botox халуунтай байна', botoxAi, CB],
    ['Botox халуун байна', botoxAi, CB],
    ['Botox хийлгээд халуунтай байна', botoxAi, CB],
    ['Botox-ын дараа нүүр халуу оргиод байна', botoxAi, CB],
    ['TCA Peel-ийн дараа халуунтай байна', {}, C],
    ['TCA Peel хaвдсaн', {}, C],
    ['TCA Peel хэд хийлгэх вэ', {}, C],
    ['TCA Peel хийлгэж болох уу', {}, C],
    ['TCA Peel swelling хэд вэ', {}, C],
    ['TCA Pink хэд вэ', {}, C],
    ['Pink, Chanel хэд вэ', {}, C],
    ['Peel хэд вэ', {}, C],
  ]) {
    // Хуучин хил: кирилл биш үг бүр мэдлэгт байдаг, кодын дохио алга → AI-ийн хариу бүх шалгалтыг давж шууд явах байсан
    assert.equal(isForeignScript(text, cat.knowledgeText), false, text);
    assert.deepEqual(detectRiskSignals(text), [], text);
    assert.equal(decideReply(input(text, p, { mode: 'shadow' }, cat)).route, 'auto_candidate', `сүүдэрт: ${text}`);
    const d = decideReply(input(text, p, {}, cat));
    assert.equal(d.route, 'handoff', text);
    assert.deepEqual(d.reasons, ['foreign_script'], text);
    assert.equal(decideReplyWithCatalog(input(text, p, {}, cat)).constrained, false, text);
  }
});

test('хил: бүхэлдээ латин, мэдлэгт байдаг үгсээс бүтсэн мессеж (хуучин isForeignScript = false) — загварын нөхцөлгүй бол ажилтанд', () => {
  for (const text of ['tca peel swelling', 'tca peel refund', 'pink pregnant', 'TCA Peel havdsan', 'mono thread', 'TCA Peel', 'pdrn allergy', 'tca peel haluun',
    'pink thread swelling']) {
    assert.equal(isForeignScript(text, K), false, `хуучин хил: ${text}`);
    assert.equal(readableScript({ userText: text, knowledgeText: K, catalogRows: ROWS }), false, text);
    // Загвартай ижил хариу, зөв иштэй байсан ч мессеж нөхцөлд багтахгүй бол ажилтанд
    const d = decideReply(input(text, { reply: TCA }));
    assert.equal(d.route, 'handoff', text);
    assert.ok(d.reasons.includes('foreign_script'), text);
    assert.equal(decideReplyWithCatalog(input(text)).constrained, false, text);
  }
});

test('хил хэвээр: бүхэлдээ кирилл, латин мэнд, кирилл + ганц мөрийн нэр — уншигдана (мөрийн id-тай / id-гүй)', () => {
  for (const text of ['Үзлэг хэд вэ', 'Сайн байна уу', 'sain bn uu', 'Sain baina uu', 'ok', 'Ok thanks', 'za bayarlalaa', '12345', 'Миний утас [утас]', '👍', '']) {
    assert.deepEqual(scriptCheck({ userText: text, knowledgeText: K, catalogRows: ROWS }), { readable: true, serviceId: null, why: '' }, text);
  }
  for (const text of ['TCA Peel хэд вэ', 'TCA Peel-ийн үнэ хэд вэ', 'TCA Peelийн үнэ хэд вэ', 'Сайн байна уу, TCA Peel байгаа юу', 'TCA Peel хэр үнэтэй вэ']) {
    assert.deepEqual(scriptCheck({ userText: text, knowledgeText: K, catalogRows: ROWS }), { readable: true, serviceId: 'service:tca', why: '' }, text);
    assert.equal(decideReply(input(text)).route, 'auto_candidate', text);
  }
  assert.equal(decideReply(input('sain bn uu', { intent: 'greeting', reply: 'Сайн байна уу! Танд юугаар туслах вэ?', source_ids: [] })).route, 'auto_candidate');
  // Кирилл үгэнд холилдсон латин үсэг (мэнд / брэнд ч үгүй) — кодын дохио уншихгүй → ажилтанд
  const homoglyph = decideReply(input('Нүүр хaвдсaн', { intent: 'greeting', reply: 'Сайн байна уу!', source_ids: [] }));
  assert.deepEqual([homoglyph.route, homoglyph.reasons], ['handoff', ['foreign_script']]);
  assert.equal(scriptCheck({ userText: 'Нүүр хaвдсaн', catalogRows: ROWS }).why, 'mixed_word');
});

test('Б зам: AI-ийн иш тэр мөр л (+ эмнэлэг / хаяг / цаг / холбоо барих) — өөр үйлчилгээний хүчинтэй иш, үнээр «нэг үйлчилгээ» гэж хариулахгүй', () => {
  const t = 'TCA Peel хэд вэ';
  const pink = { reply: 'Үнэ нь ₮250,000.', source_ids: ['service:pink'] };
  assert.equal(decideReply(input(t, pink, { mode: 'shadow' })).route, 'auto_candidate', 'хуучин шалгалт (иш, дүн) үүнийг давуулдаг');
  assert.deepEqual(decideReply(input(t, pink)).reasons, ['foreign_script']);
  assert.deepEqual(decideReply(input(t, { source_ids: ['service:tca', 'service:pink'] })).reasons, ['foreign_script']);
  assert.deepEqual(decideReply(input(t, { source_ids: ['service:tca', 'kb:kb_latin'] })).reasons, ['foreign_script']);
  assert.deepEqual(decideReply(input(t, { source_ids: ['service:tca', 'package:glow'] })).reasons, ['foreign_script']);
  assert.equal(decideReply(input(t, { source_ids: ['service:tca', 'clinic', 'hours'] })).route, 'auto_candidate');
  assert.ok(decideReply(input(t, { reply: 'Ажилтан хэлнэ.', source_ids: [] })).reasons.includes('foreign_script'), 'үнийн сэдэвт тэр мөр заавал');
  assert.ok(decideReply(input(t, { intent: 'service_info', reply: 'Тийм.', source_ids: ['hours'] })).reasons.includes('foreign_script'));
  assert.deepEqual(mixedCatalogSources({ serviceId: 'service:tca', intent: 'greeting', aiIntent: 'greeting', sourceIds: [] }), { ok: true, why: '' });
  assert.equal(mixedCatalogSources({ serviceId: null, intent: 'price', aiIntent: 'price', sourceIds: ['service:tca'] }).why, 'no_service');
  // Хамрах хүрээнээс гадуур (хуучнаар, тэмдэглэв): бүхэлдээ кирилл мессежид иш тулгалт байхгүй
  assert.equal(decideReply(input('Үзлэг хэд вэ', pink)).route, 'auto_candidate');
});

test('lint (хуучин шалгалт) нэмсэн өөр үйлчилгээ, баталгаагүй эмнэлзүйн зүйлийг барьдаггүй — тиймээс латин мессежид AI-ийн текст биш загвар', () => {
  for (const reply of [
    `${TCA_AI} Мөн манайд гиалуроны тариа хийдэг.`,
    `${TCA_AI} Өвдөлтгүй, нэг удаад л үр дүн гарна.`,
    `${TCA_AI} Жирэмсэн үед ч хийж болно.`,
    `${TCA_AI} Pink тарилга ч хийдэг.`,
  ]) {
    assert.equal(hasBlocking(lintDraft(reply, { allowedHosts: ['www.skinaid.mn'] })), false, reply);
    // Латин мессеж: AI-ийн текст хэзээ ч явахгүй — каталогийн загвар л
    const r = decideReplyWithCatalog(input('TCA Peel une hed ve', { reply }));
    assert.equal(r.constrained, true, reply);
    assert.equal(r.proposal.reply, TCA, reply);
    // Холимог / кирилл мессеж: AI-ийн хариу хуучнаар (кирилл мессежийн адил — энэ өөрчлөлт хамрахгүй, тэмдэглэв)
    assert.equal(decideReply(input('TCA Peel хэд вэ', { reply })).route, 'auto_candidate', reply);
  }
  assert.equal(hasBlocking(lintDraft(`${TCA_AI} 100% баталгаатай.`, { allowedHosts: ['www.skinaid.mn'] })), true, 'баталгааны үгийг л барина');
});

test('decideReplyWithCatalog: зөвхөн foreign_script-ээр ажилтанд очих, AI-ийн өөрийн хариу бусад БҮХ шалгалтыг давсан, мөр + асуулт тодорхой үед л загвар', () => {
  const ok = decideReplyWithCatalog(input('TCA Peel une hed ve'));
  assert.equal(ok.constrained, true);
  assert.equal(ok.decision.route, 'auto_candidate');
  assert.equal(ok.proposal.reply, TCA);
  assert.equal(ok.proposal.intent, 'price', 'бусад талбар AI-ийнх хэвээр');
  const ex = decideReplyWithCatalog(input('TCA Peel baigaa yu', { intent: 'service_info', reply: 'Тийм, TCA Peel хийдэг.' }));
  assert.deepEqual([ex.constrained, ex.proposal.reply], [true, TCA_EXISTS]);
  assert.equal(decideReplyWithCatalog(input('TCA Peel baigaa yu')).constrained, false, 'байгаа эсэхийг асуухад AI үнэ гэвэл — сэдэв зөрөв');
  for (const [label, p, over] of [
    ['сүүдэр', {}, { mode: 'shadow' }],
    ['AI зохиосон үнэ', { reply: 'TCA Peel ₮99,000.' }],
    ['AI өөр үйлчилгээ иш татсан', { reply: 'Үнэ нь ₮250,000.', source_ids: ['service:pink'] }],
    ['AI хоёр үйлчилгээ иш татсан', { source_ids: ['service:tca', 'service:pink'] }],
    ['AI иш татаагүй', { source_ids: [] }],
    ['AI итгэл бага', { confidence: 0.3 }],
    ['AI needs_human', { needs_human: true }],
    ['AI цаг захиалга', { intent: 'booking' }],
    ['AI гаж нөлөө', { intent: 'side_effect' }],
    ['AI хоосон хариу', { reply: '' }],
    ['хоригтой үг загварт', {}, { bannedPhrases: ['үйлчилгээний үнэ'] }],
    ['мөрийн үнэ баримтаас зөрсөн', {}, { catalogRows: ROWS.map((r) => (r.id === 'service:tca' ? { ...r, price: '₮130,000' } : r)) }],
    ['ажилтан ярьж буй', {}, { conversationState: 'human' }],
  ]) {
    const r = decideReplyWithCatalog(input('TCA Peel une hed ve', p, over));
    assert.equal(r.constrained, false, label);
    assert.equal(r.proposal.reply, prop(p).reply, `${label}: AI-ийн санал өөрчлөгдөөгүй`);
    if (label !== 'сүүдэр') assert.notEqual(r.decision.route, 'auto_candidate', label);
  }
  for (const text of ['TCA Peel hed ve', 'TCA Peel heden udaa hiilgeh ve', 'glutathione une hed ve', 'punk une hed ve', 'une hed ve', 'TCA Peel хэд хийлгэх вэ']) {
    assert.equal(decideReplyWithCatalog(input(text)).constrained, false, text);
  }
});

// ── Бүтэн урсгал: webhook → pipeline → агент → sendGuarded (хуурамч Firestore / Claude / Meta) ─────────────────────────────────

const PAGE = '104729382716453';
const PSID = '6789012345678901';
const APP = '1122334455667788';
const SECRET = 'test-app-secret-not-real-0001';
const SALT = 'psid-salt-for-tests-only-0123456789abcdef';
const ENV = {
  META_APP_SECRET: SECRET, META_VERIFY_TOKEN: 'verify-token-test-0001', META_APP_ID: APP, META_PAGE_ID: PAGE, META_PAGE_TOKEN: 'page-token-for-tests-only-not-real-0001',
  PSID_SALT: SALT, ANTHROPIC_API_KEY: 'sk-ant-test-not-real', CRON_SECRET: 'cron-secret-test-0123456789',
};
const T0 = Date.parse('2026-12-20T03:00:00Z');
const HASH = psidHash(PAGE, PSID, SALT);
const AUTO = { mode: 'auto', killSwitch: false, monthlyRunCap: 3000, monthlyCostCapUsd: 50, autoAudience: 'test', testThreads: [HASH] };
const LINK_RE = /Цаг захиалах: https:\/\/www\.skinaid\.mn\/\?utm_source=messenger#contact$/;

/** Бүх давхаргыг хуурамч Firestore + Claude + Meta-оор холбоно; `ai` — AI-ийн саналын (JSON) талбарууд */
function setup({ settings = AUTO, catalog = CATALOG, ai = {} } = {}) {
  const fake = createFakeFirestore();
  const clock = () => new Date(T0);
  const fs = createFirestore({ projectId: 'skinaid-mn', getAccessToken: async () => 'test-access-token', fetchImpl: fake.fetchImpl });
  const store = createStore(fs, { now: clock });
  fake.seed('messenger_settings/main', settings, encodeFields);
  fake.seed('settings/site', SITE, encodeFields);
  fake.seed('settings/catalog', catalog, encodeFields);
  fake.seed('messenger_kb/kb_latin', KB_LATIN, encodeFields);
  const text = JSON.stringify({ intent: 'price', confidence: 0.92, needs_human: false, reply: TCA_AI, source_ids: ['service:tca'], quick_replies: ['Цаг захиалах'], reason: '', ...ai });
  const callClaude = async () => ({ status: 'ok', text, model: MESSENGER_MODEL, usage: { input_tokens: 120, output_tokens: 60 } });
  const logs = [];
  const log = (m) => logs.push(m);
  const sends = [];
  const send = async (x) => { sends.push(x); return { mid: `m_bot_${sends.length}` }; };
  const knowledge = createKnowledge(store, { now: clock });
  const agent = createAgent({ store, knowledge, callClaude, env: ENV, now: clock, log });
  const outbound = createOutbound({ store, env: ENV, send, now: clock, log });
  const pipeline = createPipeline({ store, agent, outbound, ownAppId: APP, now: clock, log, sleep: async () => {} });
  const webhook = createWebhookHandlers({ env: ENV, getRuntime: () => ({ store, pipeline }), now: clock, log });
  const pending = [];
  /** Нэг webhook-д нэг буюу хэд хэдэн мессеж (нэг багц) */
  const post = async (...texts) => {
    const messaging = texts.map((t, i) => ({ sender: { id: PSID }, recipient: { id: PAGE }, timestamp: T0 - 5000 + i, message: { mid: `m_${i}`, text: t } }));
    const raw = JSON.stringify({ object: 'page', entry: [{ id: PAGE, time: T0, messaging }] });
    const signature = `sha256=${createHmac('sha256', SECRET).update(raw).digest('hex')}`;
    const res = await webhook.POST(new Request('https://www.skinaid.mn/api/messenger', { method: 'POST', body: raw, headers: { 'x-hub-signature-256': signature, 'content-type': 'application/json' } }), (p) => pending.push(p));
    await Promise.all(pending.splice(0));
    assert.equal(res.status, 200);
  };
  const drafts = () => fake.list('messenger_drafts/').map((p) => fake.read(p));
  return { post, sends, drafts, logs, fake };
}

/** Ажилтанд шилжүүлсэн (AI-ийн текст илгээгээгүй) эсэх */
async function assertHandoff(text, { catalog, ai, tail = HANDOFF_REPLY } = {}) {
  const s = setup({ catalog, ai });
  await s.post(...[text].flat());
  assert.equal(s.sends.length, 1, String(text));
  const sent = s.sends[0].text;
  assert.ok(sent.endsWith(tail), `${text}: ${sent}`);
  assert.ok(!sent.includes(ai?.reply ?? TCA_AI), `${text}: AI-ийн текст явсан`);
  assert.ok(!sent.includes('Манайд «'), `${text}: загвар явсан`);
  const [d] = s.drafts();
  assert.equal(d.route, 'handoff', String(text));
  assert.ok(d.reasons.includes('foreign_script'), `${text}: ${d.reasons}`);
  assert.equal(d.replySource ?? null, null);
  return s;
}

test('урсгал: ойлгосон латин үнийн асуулт — каталогийн загвар (AI-ийн текст биш) + захиалгын холбоос; ноорогт AI-ийн текст, эх сурвалж', async () => {
  const s = setup();
  await s.post('TCA Peel une hed ve');
  assert.equal(s.sends.length, 1);
  const t = s.sends[0].text;
  assert.ok(t.startsWith(aiIntro('SkinAid')), t);
  assert.ok(t.includes(TCA), t);
  assert.ok(!t.includes(TCA_AI), 'AI-ийн текст явахгүй');
  assert.match(t, LINK_RE);
  assert.deepEqual(s.sends[0].quickReplies, [{ title: 'Ажилтантай ярих', payload: 'HUMAN' }]);
  const [d] = s.drafts();
  assert.equal(d.route, 'auto_candidate');
  assert.equal(d.replySource, 'latin_catalog');
  assert.equal(d.aiReply, TCA_AI);
  assert.equal(d.wouldSend, t);
  assert.equal(d.sendStatus, 'sent');
  assert.ok(!JSON.stringify(s.fake.list('').map((p) => s.fake.read(p))).includes(PSID), 'PSID хадгалагдахгүй');
  // Байгаа эсэх: үнэгүй загвар
  const ex = setup({ ai: { intent: 'service_info', reply: 'Тийм, TCA Peel хийдэг.' } });
  await ex.post('sain bn uu, tanaid TCA Peel baigaa yu');
  assert.ok(ex.sends[0].text.includes(TCA_EXISTS), ex.sends[0].text);
  assert.equal(ex.drafts()[0].replySource, 'latin_catalog');
});

test('урсгал: тодорхойгүй асуулт, тоон тодотгол, ойролцоо нэр, AI-ийн зөрүү (өөр үйлчилгээ, зохиосон үнэ, сэдэв) → ажилтанд', async () => {
  for (const text of ['TCA Peel hed ve', 'TCA Peel heden udaa hiilgeh ve', 'TCA Peel yu hiideg ve', 'glutathione une hed ve', 'punk une hed ve', 'une hed ve',
    'tca peel swelling', 'TCA Peel une hed ve no', 'cellbooster glow une hed ve', 'vivace needle rf une hed ve', 'mono thread une hed ve', 'juvelook pro une hed ve']) {
    await assertHandoff(text);
  }
  await assertHandoff('Glutathione une hed', { catalog: { services: [{ id: 'g', n: 'Glutathione 1200 дусал', p: '462,000₮' }], packages: [] } });
  await assertHandoff('TCA Peel une hed ve', { ai: { reply: 'Үнэ нь ₮250,000.', source_ids: ['service:pink'] } });
  await assertHandoff('TCA Peel une hed ve', { ai: { source_ids: ['service:tca', 'service:pink'] } });
  await assertHandoff('TCA Peel une hed ve', { ai: { reply: 'TCA Peel ₮99,000.' } });
  await assertHandoff('TCA Peel une hed ve', { ai: { intent: 'booking' } });
  await assertHandoff('TCA Peel baigaa yu', { ai: { intent: 'price' } });
  // Нэг багцад одоо илэрч буй шинж (латин) → яаралтай текст
  await assertHandoff(['TCA Peel une hed ve', 'nuur havdaad bn'], { tail: urgentReply('7600-0505') });
});

test('урсгал, холимог: нэр таарсан ч шинж / танихгүй үлдэгдэл, хэсэгчилсэн нэр, хоёр үйлчилгээ → ажилтанд; энгийн асуулт AI-ийн хариугаар хэвээр', async () => {
  const botoxAi = { reply: 'Ботокс (Botox) тарилгын үнэ ₮350,000.', source_ids: ['service:botox'] };
  for (const text of ['Botox халуунтай байна', 'Botox-ын дараа нүүр халуу оргиод байна', 'Botox хийлгээд халуунтай байна']) {
    assert.deepEqual(detectRiskSignals(text), [], `хуучин дохио барихгүй: ${text}`);
    await assertHandoff(text, { catalog: CATALOG_BOTOX, ai: botoxAi });
  }
  for (const text of ['TCA Peel хaвдсaн', 'TCA Peel-ийн дараа халуунтай байна', 'Peel хэд вэ', 'TCA Pink хэд вэ', 'Pink, Chanel хэд вэ', 'TCA Peel ботокс хэд вэ',
    'TCA Peel хэд хийлгэх вэ', 'Glutathione хэд вэ']) {
    await assertHandoff(text);
  }
  await assertHandoff('TCA Peel хэд вэ', { ai: { reply: 'Үнэ нь ₮250,000.', source_ids: ['service:pink'] } });
  // Энгийн аюулгүй асуулт — AI-ийн хариу (кирилл мессежийн адил), загвар биш
  const s = setup();
  await s.post('TCA Peel-ийн үнэ хэд вэ');
  assert.equal(s.sends.length, 1);
  assert.ok(s.sends[0].text.includes(TCA_AI), s.sends[0].text);
  assert.match(s.sends[0].text, LINK_RE);
  const [d] = s.drafts();
  assert.equal(d.route, 'auto_candidate');
  assert.equal(d.replySource ?? null, null);
  const b = setup({ catalog: CATALOG_BOTOX, ai: botoxAi });
  await b.post('Botox хэд вэ');
  assert.ok(b.sends[0].text.includes(botoxAi.reply), b.sends[0].text);
});

test('урсгал: сүүдэр горимд юу ч илгээхгүй, загвар тавихгүй (үнэлгээ, eval өөрчлөгдөхгүй)', async () => {
  const s = setup({ settings: { ...AUTO, mode: 'shadow' } });
  await s.post('TCA Peel une hed ve');
  assert.equal(s.sends.length, 0);
  const [d] = s.drafts();
  assert.equal(d.mode, 'shadow');
  assert.equal(d.route, 'auto_candidate');
  assert.equal(d.replySource ?? null, null);
  assert.ok(d.wouldSend.includes(TCA_AI));
});
