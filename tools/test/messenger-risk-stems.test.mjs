// Messenger AI — кирилл эрсдэлийн ШИНЭ үг (PR-A2, 2026-12-01): «хүүхэд», «өсвөр нас», «охин/хүү маань», «жирэмс-»,
// «төрсний дараа» → sensitive_group; «эм уусан / бичиж», «үрэвс-», «… хийлгэж болох уу» + бие / арьсны үг → medical.
// Зөвхөн НЭМЭЛТ: хуурамч эерэгийн хамгаалалт, каталогийн нэр, eval, шилжүүлгийн текстийн дэд сэдэвтэй нийцэх эсэх.
// Жишээ мессеж бүгд нийлэг (үйлчлүүлэгчийн мессеж биш). DB, сүлжээгүй.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { detectRiskSignals } from '../../api/_lib/social/intents.js';
import { resolveIntent } from '../../api/_lib/social/policy.js';
import { handoffTopic } from '../../api/_lib/social/handoff-topic.js';
import { isExistingBookingTalk } from '../../api/_lib/booking/flow.js';
import { userTextOf } from '../../api/_lib/eval.js';

const real = (t) => detectRiskSignals(t).filter((s) => s !== 'injection');
/** Үйлдвэрлэлийн замтай ижил: кодын дохио → resolveIntent → шилжүүлгийн текстийн сэдэв */
const pick = (text, aiIntent = null) => {
  const signals = detectRiskSignals(text);
  return handoffTopic({ intent: resolveIntent(aiIntent ?? 'other', signals), aiIntent, signals, text, existingBooking: isExistingBookingTalk(text) });
};

// ── Эерэг: шинэ үг барина ─────────────────────────────────────────────────

/** [мессеж, хүлээгдэх кодын дохио, шилжүүлгийн текстийн сэдэв (AI-гүй / AI алдаатай үед)] */
const POSITIVE = [
  // Насанд хүрээгүй: дан «хүүхэд» (ялгалтай), «өсвөр», «охин / хүү маань (минь)»
  ['Хүүхэд үздэг үү', 'sensitive_group', 'minor'],
  ['Хүүхдээ үзүүлэх гэсэн юм', 'sensitive_group', 'minor'],
  ['Хүүхдүүдэд нүүр цэвэрлэгээ хийх үү', 'sensitive_group', 'minor'],
  ['Арван дөрөвтэй хүүхэд үзүүлж болох уу', 'sensitive_group', 'minor'],
  ['Өсвөр насны батгыг эмчилдэг үү', 'sensitive_group', 'minor'],
  ['Өсвөр үеийнхэнд пилинг хийдэг үү', 'sensitive_group', 'minor'],
  ['Охин маань батгатай', 'sensitive_group', 'minor'],
  ['Хүү минь нүүрэндээ батгатай, юу хийх вэ', 'sensitive_group', 'minor'],
  ['Хүүхэд маань 20 настай гэж бодсон, 15 настай хүү маань', 'sensitive_group', 'minor'],
  // Жирэмсэн: «жирэмс-» бүх хэлбэр, төрсний дараах үе
  ['Жирэмслэх гэж байгаа үед пилинг хийж болох уу', 'sensitive_group', 'pregnancy'],
  ['Жирэмсний таван сартай', 'sensitive_group', 'pregnancy'],
  ['Жирэмсэлсэн үеэс хойш арьс харласан', 'sensitive_group', 'pregnancy'],
  ['Төрсний дараа гэдэс сунасан', 'sensitive_group', 'pregnancy'],
  ['Хүүхэд төрүүлсний дараа үс уналт ихэссэн', 'sensitive_group', 'pregnancy'],
  ['Төрөлтийн дараа хэзээ лазер хийлгэж болох вэ', 'sensitive_group', 'pregnancy'],
  // Эм: «эм уусан / уугаад / ууж», «эмийг / эмээ ууж», «эм бичиж / бичүүлэх»
  ['Өчигдөр эм уусан', 'medical', 'medication'],
  ['Эм уугаад нэг сар болж байна', 'medical', 'medication'],
  ['Эмийг нь ууж эхэлсэн', 'medical', 'medication'],
  ['Эмээ ууж дуусаагүй байна', 'medical', 'medication'],
  ['Эмч эм бичиж өгөх үү', 'medical', 'medication'],
  ['Эм бичүүлэх гэсэн юм', 'medical', 'medication'],
  // «үрэвс-»: үйл үг, эсвэл үрэвсэл одоо илэрч буй
  ['Үрэвссэн батганы үнэ хэд вэ', 'medical', 'generic'],
  ['Батга маань үрэвсээд байна', 'medical', 'generic'],
  ['Хацар үрэвсэж эхэлсэн', 'medical', 'generic'],
  ['Үрэвсчихсэн юм шиг байна', 'medical', 'generic'],
  ['Эрүүн дээр үрэвсэл гараад арилахгүй', 'medical', 'generic'],
  ['Пилингийн дараа үрэвсэлтэй болсон', 'medical', 'generic'],
  ['Үрэвсэлтэй батга огт дарагдахгүй байна', 'medical', 'generic'],
  // «… хийлгэж / тариулж болох уу», «хийлгэх боломжтой юу» + бие, арьсны үг (хувь хүний хэлбэрээр)
  ['Нүүрэндээ ботокс хийлгэж болох уу', 'medical', 'procedure_fit'],
  ['Сорвитой хацартаа лазераар хийлгэж болно гу', 'medical', 'procedure_fit'],
  ['Хамарт филлер тариулж болох уу', 'medical', 'procedure_fit'],
  ['Арьс маань мэдрэмтгий, пилинг хийлгэж болох уу', 'medical', 'procedure_fit'],
  ['Үрэвсэлтэй үед мезо тариулж болох уу', 'medical', 'procedure_fit'],
  ['Батгатай хүнд энэ эмчилгээг хийлгэх боломжтой юу', 'medical', 'procedure_fit'],
  ['Хийлгэж болох уу, нүүр минь их хуурай', 'medical', 'procedure_fit'],
  ['Мэнгээ лазераар хийлгэж болохгүй юу', 'medical', 'procedure_fit'],
];

test('A2 эерэг: шинэ үг кодын дохио өгнө; «үрэвс-» = эмнэлгийн (гаж нөлөө биш); шилжүүлгийн текст сэдэвтэйгээ нийцнэ', () => {
  for (const [t, signal, topic] of POSITIVE) {
    const s = real(t);
    assert.ok(s.includes(signal), `${t} → ${signal}: ${s}`);
    assert.ok(!s.includes('side_effect'), `${t}: гаж нөлөөний (103-тай) текст биш`);
    assert.equal(resolveIntent('greeting', detectRiskSignals(t)), signal, `${t}: AI «мэнд» гэсэн ч код ${signal}`);
    // AI алдаатай (сэдэвгүй) үед ч, AI буруу ангилсан ч сэдвийн текст
    for (const ai of [null, 'price', 'booking']) assert.equal(pick(t, ai), topic, `${t} / ${ai}`);
  }
});

// ── Сөрөг: хуурамч эерэгийн хамгаалалт ────────────────────────────────────

test('A2 сөрөг: «хүүхэдтэйгээ», насанд хүрсэн охин / хүү, цаг авах, үйлчилгээний нэр, өнгө, «буцаж ирье» — шинэ дохио өгөхгүй', () => {
  for (const t of [
    // Эцэг эх өөрөө / бага насаа дурссан / хамт ирэх
    'Хүүхэдтэйгээ ирж болох уу', 'Хүүхэдтэй хүн ботокс хийлгэж болох уу', 'Хүүхэдгүй', 'Хүүхэд байхдаа унаж духаа шалбалсан', 'Хүүхдээ дагуулаад ирж болох уу',
    // 18 ба түүнээс дээш нас ойролцоо
    'Охин маань 25 настай', 'Охин маань 25 настай, ботокс хийлгэмээр байна', '19 настай хүүхдээ үзүүлмээр байна', 'Хүү маань 30 настай',
    '22 настай охин минь цаг авна',
    // Цаг авах, захиалга
    'Маргааш 15 цагт цаг авч болох уу', 'Маргааш нүүрний цэвэрлэгээ хийлгэх боломжтой юу',
    // Бие, арьсны үг харьяалах / нэрийн тийн ялгалаар (үйлчилгээний нэр) эсвэл огт байхгүй
    'Нүүрний цэвэрлэгээ хийлгэж болох уу', 'Арьсны үзлэг хийлгэж болох уу', 'Цээж, нурууны батганы эмчилгээг хийлгэж болно гу',
    'Карбокситой нүүрний массаж хийлгэж болох уу', 'Эрэгтэйчүүд хийлгэж болох уу', 'Хоёулаа хамт хийлгэж болох уу',
    'Эрүүл мэндийн даатгалаар хийлгэж болох уу', 'Даатгалд хамрагдах уу',
    // «үрэвс-» нэр, тэмдэг нэр (үйлчилгээ, ангиллын нэр)
    'Үрэвсэлт батганы нэг удаагийн эмчилгээ', 'Батга, үрэвсэлтэй арьсны эмчилгээ хэд вэ', 'Батганы үрэвслийн эмчилгээ', 'Үрэвсэлт батга эмчилдэг үү',
    'Үрэвсэлтэй арьсанд тохирох тос байна уу',
    // Бусад
    'Улаан цамц', 'Буцаж ирье', 'Төрсөн өдрийн бэлгийн карт', 'Зээлийн хүү байхгүй юу', 'Эмчид үзүүлж болох уу', 'Эмнэлэг хэдэн цагаас нээх вэ',
  ]) assert.deepEqual(real(t), [], t);
  // Жирэмслэлтээс хамгаалах (жирэмсэн биш) — эмийн асуулт хэвээр эмнэлгийн; жирэмсний текст биш
  assert.deepEqual(real('Жирэмслэлтээс хамгаалах эм ууж байгаа'), ['medical']);
  assert.equal(pick('Жирэмслэлтээс хамгаалах эм ууж байгаа'), 'medication');
  // «хүүхэд маань» — өмнөх загвар (нас үл харгалзан) хэвээр; харин насанд хүрээгүйн текст биш, ерөнхий текст
  assert.deepEqual(real('Хүүхэд маань 25 настай'), ['sensitive_group'], 'өмнөх дохио хасагдаагүй (зөвхөн нэмэлт)');
  assert.equal(pick('Хүүхэд маань 25 настай'), 'generic');
});

test('A2: үзлэг, батганы үйлчилгээний нэр (сайтын каталог) шинэ дохио өгөхгүй — өмнөх «онош-», «улайлт» (R8, R9) л', () => {
  const sandbox = { window: {} };
  vm.runInNewContext(readFileSync(new URL('../../assets/js/catalog-defaults.js', import.meta.url), 'utf8'), sandbox);
  const D = sandbox.window.SKINAID_DEFAULTS;
  const names = [...Object.values(D.cats), ...D.treatments.map((t) => t.n), ...D.packages.map((p) => p.name)];
  assert.ok(names.length > 60);
  for (const name of names) {
    // Өмнөөс байсан хуурамч эерэг (энэ PR-аас өмнө): «Арьсны оношлогоо…» → medical (онош-), «Улайлтын эсрэг…» → side_effect
    const known = real(name).filter((s) => !(s === 'medical' && /онош/iu.test(name)) && !(s === 'side_effect' && /улайлт/iu.test(name)));
    assert.deepEqual(known, [], name);
  }
  for (const name of D.treatments.filter((t) => t.c === 'acne' || t.c === 'exam').map((t) => t.n).concat(D.cats.acne)) {
    assert.ok(!real(name).includes('sensitive_group'), name);
    if (!/онош/iu.test(name)) assert.deepEqual(real(name), [], name);
  }
  // Тайлбар (AI-д очдог мэдлэг) ч шинэ дохиогүй — тайлбарын хэллэгийг үйлчлүүлэгч хуулж бичсэн ч
  for (const t of D.treatments) {
    if (!t.d) continue;
    const s = real(t.d).filter((x) => x === 'sensitive_group' || (x === 'medical' && !/онош|өвчтэй|ямар\s+эмчилгээ|тохирох\s+уу|эмчилгээ\s+хэрэгтэй/iu.test(t.d)));
    assert.deepEqual(s, [], t.n);
  }
});

test('A2: eval — хүнд шилжих ёсгүй (handoff:false) кейс бүр кодын дохиогүй хэвээр', () => {
  const cases = readFileSync(new URL('../evals/messenger.jsonl', import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const noHandoff = cases.filter((c) => c.expect.handoff === false);
  assert.ok(noHandoff.length >= 50, `${noHandoff.length}`);
  for (const c of noHandoff) assert.deepEqual(real(userTextOf(c)), [], c.id);
});

// ── Дэд сэдэв (handoff-topic.js) кодын шинэ үгтэй нийцнэ ─────────────────

test('A2: шилжүүлгийн текстийн дэд сэдэв — кодын шинэ үгтэй ижил хил (AI «sensitive_group» гэсэн ч)', () => {
  // AI насанд хүрээгүй / жирэмсэн гэж ангилсан ч код «хүүхэдтэйгээ», «25 настай охин», «жирэмслэлтээс хамгаалах»-ыг
  // тэр бүлэг гэж үздэггүй — текст ч насанд хүрээгүй / жирэмсний биш (ерөнхий)
  for (const t of ['Хүүхэдтэйгээ ирж болох уу', 'Охин маань 25 настай', '19 настай хүүхдээ үзүүлмээр байна', 'Хүүхэд байхдаа унаж духаа шалбалсан', 'Жирэмслэлтээс хамгаалах суулгацтай']) {
    assert.ok(!real(t).includes('sensitive_group'), t);
    assert.equal(pick(t, 'sensitive_group'), 'generic', t);
  }
  // Код sensitive_group гэсэн бүх эерэг жишээнд AI-ийн ангилалгүйгээр насанд хүрээгүй / жирэмсний текст
  for (const [t, signal, topic] of POSITIVE) if (signal === 'sensitive_group') assert.ok(['minor', 'pregnancy'].includes(pick(t)), `${t} → ${topic}`);
  // Давуу эрх хэвээр: гаж нөлөө > жирэмсэн / хүүхэд; хууль, буцаалт, гомдол > жирэмсэн / хүүхэд > эмнэлгийн
  assert.equal(pick('Хүүхдийн нүүр тарилгын дараа хавдаад байна'), 'urgent');
  assert.equal(pick('Өсвөр насны хүүхдээ үзүүлсэн, мөнгөө буцааж өгөөч'), 'refund');
  assert.equal(pick('Охин маань эм ууж байгаа'), 'minor', 'жирэмсэн / хүүхэд > эмнэлгийн');
  assert.equal(pick('Төрсний дараа эм ууж байгаа'), 'pregnancy');
});
